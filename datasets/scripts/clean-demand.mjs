#!/usr/bin/env node
/**
 * 需求侧数据清洗：从 GitHub issues 里提取「用户在问什么」
 *
 * 目的：为站内「用户体验反馈模型」提供真实需求语料，
 *      同时找出用户常问的选型问题 → 长尾关键词/选题来源。
 *
 * 处理步骤：
 *   1. 读 8 个仓库的 issues JSON
 *   2. 只保留 issue（排除 PR）
 *   3. 过滤出「选型/比较/推荐/价格」类问题（正则命中）
 *   4. 抽取：标题、正文、标签、评论数、仓库、时间
 *   5. 打需求标签（coding / writing / vision / price / longdoc / agent / 中文 / 私有化 …）
 *   6. 输出 cleaned-demand.json + demand-samples.csv
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAW = path.join(__dirname, '..', 'raw');
const OUT = path.join(__dirname, '..', 'datasets');

// ---------- 选型类问题的判定 ----------
const SELECTION_PATTERNS = [
  /\b(which|what|best|recommend|choos?e|compare|versus|vs\.?)\b.*\b(model|llm|gpt|claude|gemini|llama|mistral|deepseek|qwen)\b/i,
  /\b(model|llm)\b.*\b(best|better|recommend|choos?e|compare|versus|vs\.?)\b/i,
  /(哪个|哪个模型|该用|应该用|推荐|对比|比较|选型|怎么选|如何选|性价比|哪家|哪个好|区别是|vs)/,
  /\b(cheap(est)?|affordable|budget|price|pricing|cost)\b.*\b(model|llm|api)\b/i,
  /\b(best|top)\b.*\b(coding|code|writing|vision|reasoning|math|agent|chatbot)\b/i,
  /(免费|最便宜|便宜|省钱|价格|费用|成本|免费额度)/,
  /(上下文长度|长文档|长文本|token\s*(上限|限制)|context\s*(window|length))/i,
  /(私有化|本地部署|离线|内网|自托管|on-?prem|self-?host)/i,
  /(看图|识图|多模态|vision|图像|图片理解|OCR)/i,
  /(微调|fine-?tun|LoRA|训练|finetune)/i,
];

// ---------- 需求维度标签 ----------
const DIM_TAGS = [
  { tag: 'coding', re: /\b(code|coding|program|debug|refactor|repo|commit|bug|compile|typescript|python|rust|golang)\b|(编程|代码|重构|调试|报错|bug|编译|函数|仓库)/i },
  { tag: 'writing', re: /\b(writ(e|ing)|essay|blog|post|copywrit|draft|email)\b|(写作|文案|文章|润色|改写|邮件|摘要|剧本)/i },
  { tag: 'vision', re: /\b(vision|image|ocr|screenshot|chart|diagram|video|multimodal)\b|(看图|识图|图片|图像|截图|图表|视频|多模态|表格识别)/i },
  { tag: 'audio', re: /\b(audio|speech|voice|whisper|tts|stt|transcri)\b|(语音|音频|朗读|转写|配音)/i },
  { tag: 'longdoc', re: /\b(long context|large document|pdf|book|rAG|retrieval|context window)\b|(长文档|长文本|论文|报告|知识库|检索)/i },
  { tag: 'price', re: /\b(price|pricing|cost|budget|cheap|expensive|token price)\b|(价格|费用|成本|预算|贵|便宜|性价比)/i },
  { tag: 'local', re: /\b(on-?prem|self-?host|local|offline|air-?gap|private)\b|(私有化|本地部署|离线|内网|自托管)/i },
  { tag: 'agent', re: /\b(agent|tool use|function call|mcp|autonom)\b|(智能体|代理|工具调用|自动化|工作流)/i },
  { tag: 'reasoning', re: /\b(reason|math|logic|proof|solve)\b|(推理|数学|逻辑|证明|解题|思维链)/i },
  { tag: 'chinese', re: /\b(chinese|mandarin)\b|(中文|汉语|文言)/i },
  { tag: 'frontend', re: /\b(frontend|react|vue|web|ui|html|css)\b|(前端|网页|界面|样式)/i },
  { tag: 'openweight', re: /\b(open.?weight|open.?source|apache|mit license|self-?host)\b|(开源|开放权重|许可证)/i },
];

const REPOS = [
  'gh-issues-litellm.json', 'gh-issues-opencompass.json', 'gh-issues-langfuse.json',
  'gh-issues-openai-cookbook.json', 'gh-issues-vllm.json', 'gh-issues-open-webui.json',
  'gh-issues-llama-cpp.json', 'gh-issues-hf-tgi.json',
];

function classify(text) {
  const dims = [];
  for (const d of DIM_TAGS) if (d.re.test(text)) dims.push(d.tag);
  return dims;
}

function isSelection(issue) {
  const text = `${issue.title}\n${(issue.body || '').slice(0, 1500)}`;
  let hits = 0;
  for (const p of SELECTION_PATTERNS) if (p.test(text)) hits++;
  return hits >= 1;
}

function cleanBody(body, max = 1200) {
  if (!body) return '';
  return body
    .replace(/```[\s\S]*?```/g, ' [代码块] ')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' [图片] ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\r/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const all = [];
  let totalIssues = 0;

  for (const f of REPOS) {
    const p = path.join(RAW, f);
    if (!fs.existsSync(p)) { console.log(`[跳过] ${f} 不存在`); continue; }
    const arr = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!Array.isArray(arr)) continue;
    let kept = 0;
    for (const it of arr) {
      totalIssues++;
      if (it.pull_request) continue;              // 排除 PR
      if (it.state === 'closed' && (it.comments || 0) < 1) continue;  // 跳过无人关心的关闭 issue
      if (!isSelection(it)) continue;
      const text = `${it.title}\n${it.body || ''}`;
      all.push({
        id: it.number,
        repo: f.replace('gh-issues-', '').replace('.json', ''),
        title: (it.title || '').trim().slice(0, 300),
        body: cleanBody(it.body),
        labels: (it.labels || []).map((l) => (typeof l === 'string' ? l : l.name)),
        state: it.state,
        comments: it.comments || 0,
        created_at: it.created_at,
        url: it.html_url,
        dims: classify(text),
        demand_hits: SELECTION_PATTERNS.filter((p) => p.test(text)).length,
      });
      kept++;
    }
    console.log(`[OK] ${f.padEnd(38)} issues=${String(arr.length).padStart(4)} 选型类=${kept}`);
  }

  // 去重：按 repo+标题
  const seen = new Set();
  const uniq = all.filter((x) => {
    const k = x.repo + '|' + x.title.toLowerCase().slice(0, 80);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // 按讨论热度排序（评论数优先 = 用户真实困扰度）
  uniq.sort((a, b) => b.comments - a.comments);

  // 维度统计
  const dimCount = {};
  for (const x of uniq) for (const d of x.dims) dimCount[d] = (dimCount[d] || 0) + 1;
  const dimStats = Object.entries(dimCount)
    .map(([dim, count]) => ({ dim, count, pct: +(count / uniq.length * 100).toFixed(1) }))
    .sort((a, b) => b.count - a.count);

  const out = {
    _meta: {
      generated_at: new Date().toISOString(),
      sources: REPOS.length,
      total_issues_scanned: totalIssues,
      selection_related: all.length,
      after_dedup: uniq.length,
      note: '真实用户需求语料。用于：(1) 训练站内需求理解/反馈模型；(2) 反推长尾关键词与选题。',
    },
    dimension_stats: dimStats,
    repo_stats: Object.entries(all.reduce((acc, x) => { acc[x.repo] = (acc[x.repo] || 0) + 1; return acc; }, {}))
      .map(([repo, count]) => ({ repo, count })).sort((a, b) => b.count - a.count),
    items: uniq,
  };
  fs.writeFileSync(path.join(OUT, 'cleaned-demand.json'), JSON.stringify(out, null, 2));

  // CSV：只保留标题 + 维度 + 评论数，方便人工过一遍
  const esc = (s) => `"${String(s).replace(/"/g, '""')}"`;
  const csv = ['id,repo,title,dims,comments,created_at,url']
    .concat(uniq.map((x) => [x.id, x.repo, esc(x.title), esc(x.dims.join('|')), x.comments, x.created_at, x.url].join(',')))
    .join('\n');
  fs.writeFileSync(path.join(OUT, 'demand-samples.csv'), '﻿' + csv, 'utf8');

  console.log(`\n扫描 ${totalIssues} issues → 选型类 ${all.length} → 去重后 ${uniq.length}`);
  console.log('维度分布:', dimStats.slice(0, 8).map((d) => `${d.dim} ${d.count}(${d.pct}%)`).join('  '));
}
main();
