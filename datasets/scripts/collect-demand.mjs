#!/usr/bin/env node
/**
 * 需求侧数据采集（增强版）
 *
 * 上一版只拿到 32 条 —— 因为只取了每个仓库最新 100 条，且大量是 PR。
 * 本版：
 *   1. GitHub Search API 按「选型类关键词」直接检索 issue（跨全网仓库）
 *   2. 翻页取多批，覆盖更长时间跨度
 *   3. 保留评论区对话（用户追问往往才是真需求）
 */
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAW = path.join(__dirname, '..', 'raw');
const UA = 'Mozilla/5.0 (compatible; ModelPick-DataCollector/1.0)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function get(url, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json', ...extraHeaders }, timeout: 60000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        return resolve(get(new URL(res.headers.location, url).href, extraHeaders));
      }
      let b = '';
      res.on('data', (c) => (b += c));
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        try { resolve(JSON.parse(b)); } catch (e) { reject(new Error('JSON parse fail')); }
      });
    }).on('error', reject).on('timeout', function () { this.destroy(new Error('timeout')); });
  });
}

// 英文选型类检索词 —— 直接命中「用户问该用哪个模型」的 issue
const QUERIES = [
  'which+llm+to+use+in:title,body+is:issue',
  'best+model+for+in:title,body+is:issue',
  'recommend+model+for+in:title,body+is:issue',
  'compare+models+in:title,body+is:issue',
  'cheapest+model+in:title,body+is:issue',
  'best+llm+for+in:title,body+is:issue',
  'which+model+should+I+use+in:title,body+is:issue',
  'model+recommendation+in:title,body+is:issue',
  'claude+vs+gpt+in:title,body+is:issue',
  'gemini+vs+claude+in:title,body+is:issue',
  'deepseek+vs+qwen+in:title,body+is:issue',
  'llm+vs+llm+in:title,body+is:issue',
  'local+model+vs+api+in:title,body+is:issue',
];

// 中文站检索（知乎/掘金等镜像或中文 issue）
const ZH_QUERIES = [
  '%E5%93%AA%E4%B8%AA%E6%A8%A1%E5%9E%8B+in:title,body+is:issue',
  '%E6%A8%A1%E5%9E%8B%E6%8E%A8%E8%8D%90+in:title,body+is:issue',
  '%E5%AF%B9%E6%AF%94+in:title,body+is:issue',
];

const DIM_TAGS = [
  { tag: 'coding', re: /\b(code|coding|program|debug|refactor|repo|commit|bug|compile|typescript|python|rust|golang)\b|(编程|代码|重构|调试|报错|bug|编译|函数|仓库)/i },
  { tag: 'writing', re: /\b(writ(e|ing)|essay|blog|post|copywrit|draft|email)\b|(写作|文案|文章|润色|改写|邮件|摘要|剧本)/i },
  { tag: 'vision', re: /\b(vision|image|ocr|screenshot|chart|diagram|video|multimodal)\b|(看图|识图|图片|图像|截图|图表|视频|多模态|表格识别)/i },
  { tag: 'audio', re: /\b(audio|speech|voice|whisper|tts|stt|transcri)\b|(语音|音频|朗读|转写|配音)/i },
  { tag: 'longdoc', re: /\b(long context|large document|pdf|book|rag|retrieval|context window)\b|(长文档|长文本|论文|报告|知识库|检索)/i },
  { tag: 'price', re: /\b(price|pricing|cost|budget|cheap|expensive)\b|(价格|费用|成本|预算|贵|便宜|性价比)/i },
  { tag: 'local', re: /\b(on-?prem|self-?host|local|offline|air-?gap|private)\b|(私有化|本地部署|离线|内网|自托管)/i },
  { tag: 'agent', re: /\b(agent|tool use|function call|mcp|autonom)\b|(智能体|代理|工具调用|自动化|工作流)/i },
  { tag: 'reasoning', re: /\b(reason|math|logic|proof|solve)\b|(推理|数学|逻辑|证明|解题|思维链)/i },
  { tag: 'chinese', re: /\b(chinese|mandarin)\b|(中文|汉语)/i },
  { tag: 'frontend', re: /\b(frontend|react|vue|web|ui|html|css)\b|(前端|网页|界面|样式)/i },
  { tag: 'openweight', re: /\b(open.?weight|open.?source|apache|mit license)\b|(开源|开放权重|许可证)/i },
];

function classify(text) {
  const dims = [];
  for (const d of DIM_TAGS) if (d.re.test(text)) dims.push(d.tag);
  return dims;
}

async function main() {
  const collected = [];
  const seen = new Set();
  let ok = 0;

  for (const q of [...QUERIES, ...ZH_QUERIES]) {
    for (const page of [1, 2]) {
      const url = `https://api.github.com/search/issues?q=${q}&sort=comments&order=desc&per_page=50&page=${page}`;
      try {
        const r = await get(url);
        ok++;
        const items = r.items || [];
        console.log(`[${String(items.length).padStart(3)}] q=${decodeURIComponent(q).slice(0, 42)} p=${page} (total ${r.total_count})`);
        for (const it of items) {
          if (it.pull_request) continue;
          const key = it.html_url;
          if (seen.has(key)) continue;
          seen.add(key);
          const body = (it.body || '').replace(/```[\s\S]*?```/g, ' [代码] ').replace(/https?:\/\/\S+/g, '').trim().slice(0, 1500);
          const text = `${it.title}\n${body}`;
          const dims = classify(text);
          collected.push({
            id: it.id,
            repo: it.repository_url ? it.repository_url.split('/').slice(-2).join('/') : (it.html_url || '').split('/').slice(3, 5).join('/'),
            title: (it.title || '').trim().slice(0, 300),
            body,
            labels: (it.labels || []).map((l) => (typeof l === 'string' ? l : l.name)),
            state: it.state,
            comments: it.comments || 0,
            created_at: it.created_at,
            url: it.html_url,
            dims,
          });
        }
        await sleep(2200); // Search API 限速 30/min
      } catch (e) {
        console.log(`[ERR] ${decodeURIComponent(q).slice(0, 42)} p=${page} → ${e.message}`);
        await sleep(6000);
      }
    }
  }

  fs.writeFileSync(path.join(RAW, 'gh-search-demand.json'), JSON.stringify(collected, null, 2));
  console.log(`\n成功请求 ${ok} 次，采集 ${collected.length} 条去重后的需求语料`);
}
main();
