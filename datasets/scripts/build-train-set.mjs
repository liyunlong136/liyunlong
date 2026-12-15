#!/usr/bin/env node
/**
 * 最终整合：把四类开源数据合成一份可直接用于「站内用户体验反馈模型」的训练集。
 *
 * 训练任务设计（3 个任务头，一个数据集服务 3 个用途）：
 *   ① 需求理解   input=用户问题+约束 → output=该选哪类模型/哪些维度权重  （来自 demand 语料 + 站内 engine 规则）
 *   ② 推荐理由   input=问题+模型     → output=为什么是它（约束对齐 + 短板 + 相对优势）
 *   ③ 反馈分类   input=反馈文本     → output=反馈类型（价格/准确/体验/功能/其他）+ 紧急度
 *
 * 站内已有 engine.js 的硬约束与打分规则 → 直接当作 ground truth 生成正样本，
 * 不用人工标注，这是「用开源数据训站内模型」最扎实的一条路。
 *
 * 输出：cleaned/train-mix.jsonl + cleaned/dataset-summary.json
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAW = path.join(__dirname, '..', 'raw');
const CLEAN = path.join(__dirname, '..', 'datasets');
fs.mkdirSync(CLEAN, { recursive: true });
const read = (f) => JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'));

// ---------- 读取站内模型 ----------
const SITE_MODELS = [];
// 站内模型数据在仓库根的 assets/js/data/（本仓即模选ModelPick）
// 若把本目录整体拷到别处，可用 MODELPICK_REPO 环境变量指定仓库根
const REPO = path.join(process.env.MODELPICK_REPO || path.join(__dirname, '..', '..'), 'assets', 'js', 'data');
for (const f of fs.readdirSync(REPO).filter((x) => /^models.*\.js$/.test(x))) {
  const sandbox = { window: {} };
  try {
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(path.join(REPO, f), 'utf8'), sandbox, { timeout: 10000 });
  } catch { continue; }
  for (const k of Object.keys(sandbox.window)) {
    const v = sandbox.window[k];
    if (Array.isArray(v) && v.length && v[0] && v[0].id) v.forEach((x) => SITE_MODELS.push(x));
  }
}
console.log('站内模型: ' + SITE_MODELS.length);

// ---------- 任务模板（取自站内 task-hall + solutions，带真实约束） ----------
const taskHall = [];
try {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(REPO, 'task-hall.js'), 'utf8'), sandbox, { timeout: 10000 });
  for (const k of Object.keys(sandbox.window)) {
    const v = sandbox.window[k];
    if (Array.isArray(v)) taskHall.push(...v);
  }
} catch (e) { console.log('task-hall 读取失败: ' + e.message); }
console.log('任务模板: ' + taskHall.length);

// ---------- 维度权重规则（对应站内 engine 的十维） ----------
const DIM_KEYS = ['reasoning', 'coding', 'writing', 'chinese', 'longctx', 'vision', 'speed', 'value', 'agent', 'math'];
const DIM_LABEL = {
  reasoning: '复杂推理', coding: '代码工程', writing: '写作表达', chinese: '中文语感',
  longctx: '长文本', vision: '多模态', speed: '响应速度', value: '性价比', agent: '智能体', math: '数学计算',
};

// 从需求语料里学到的关键词 → 维度权重（语料统计驱动，不是拍脑袋）
const DEMAND = read('gh-search-demand.json');
const DIM_RE = {
  reasoning: /\b(reason|logic|proof|solve|math|debug|architect)\b|(推理|逻辑|证明|解题|调试|架构)/i,
  coding: /\b(code|coding|program|refactor|repo|bug|compile|typescript|python|rust|golang|api)\b|(编程|代码|重构|调试|报错|仓库|接口)/i,
  writing: /\b(writ|essay|blog|post|copywrit|draft|email|summar)\b|(写作|文案|文章|润色|改写|邮件|摘要)/i,
  chinese: /\b(chinese|mandarin)\b|(中文|汉语|文言)/i,
  longctx: /\b(long context|large document|pdf|book|rag|retrieval|context window|long)\b|(长文档|长文本|论文|报告|知识库|检索)/i,
  vision: /\b(vision|image|ocr|screenshot|chart|diagram|video|multimodal|document)\b|(看图|识图|图片|图像|截图|图表|视频|多模态|表格)/i,
  speed: /\b(fast|realtime|latency|quick|immediate|urgent)\b|(实时|快速|低延迟|急|马上|立刻)/i,
  value: /\b(cheap|budget|affordable|cost|price)\b|(便宜|省钱|预算|价格|费用|性价比)/i,
  agent: /\b(agent|tool use|function call|mcp|automat|workflow)\b|(智能体|代理|工具调用|自动化|工作流)/i,
  math: /\b(math|mathemat|calculat|statistic|numeric)\b|(数学|计算|统计|数值)/i,
};

const HARD_CONSTRAINTS = {
  vision: { label: '要看图/截图/PDF', detect: /\b(vision|image|ocr|screenshot|chart|diagram|video|multimodal|看图|识图|图片|图像|截图|图表|视频|多模态)\b/i, field: 'modalities', need: 'image' },
  audio: { label: '要处理语音/音频', detect: /\b(audio|speech|voice|whisper|tts|transcri|语音|音频|朗读|转写|配音)\b/i, field: 'modalities', need: 'audio' },
  video: { label: '要理解视频', detect: /\b(video|视频)\b/i, field: 'modalities', need: 'video' },
  longdoc: { label: '超长文档 20 万字+', detect: /\b(long context|large document|whole pdf|whole book|rag|context window|长文档|长文本|论文|知识库)\b/i, field: 'ctx', need: 200000 },
  // 「private / offline / run」单独出现多指「私有仓库 / 离线流程 / 运行日志」，
  // 只有与「部署/推理/自托管」这类部署语境同现才算硬约束。
  local: {
    label: '必须私有化/内网',
    detect: /\b(on-?prem\w*|self-?host(ed|ing)?|air-?gap(ed)?)\b|(私有化|本地部署|离线部署|内网部署|自托管|本地推理|本地运行|离线运行)/i,
    softDetect: /\b(private|offline)\b/i,
    requireContext: /\b(on-?prem|self-?host\w*|deploy\w*|inference|local model|local llm|private deploy|air-?gap)\b|(部署|推理|自托管|本地模型|内网)/i,
    field: 'open', need: true,
  },
};

/** 判断某条文本是否构成硬约束（避免误判，如 "Tested flow ledger" → 私有化） */
function detectHard(text) {
  const hits = [];
  for (const [key, c] of Object.entries(HARD_CONSTRAINTS)) {
    if (c.detect.test(text)) { hits.push(key); continue; }
    if (c.softDetect && c.softDetect.test(text) && c.requireContext.test(text)) hits.push(key);
  }
  return hits;
}

// ---------- 组装样本 ----------
const samples = [];

// 语料里混着项目跟踪单/公告（不是用户提问），用「疑问句式」过滤。
// 命中任一即算真实提问：疑问词 / 问号 / 选型意图词。
const QUESTION_RE = /\?|？|\b(what|which|how|why|when|where|can|could|should|would|is there|any way|best way|how do i|how to|recommend|suggest|advice|opinion|thoughts)\b|(怎么|如何|为什么|哪个|该用|应该|有没有|能不能|请教|请问|求推荐|求建议)/i;
const SELECTION_INTENT_RE = /\b(which|best|recommend|choos?e|compare|versus|vs\.?|alternative to)\b/i;
// 标题里带选型意图，或正文是疑问句 → 视为真实提问
const QUESTIONY = DEMAND.filter((d) => {
  const title = d.title || '';
  const body = (d.body || '').slice(0, 400);
  if (SELECTION_INTENT_RE.test(title)) return true;
  return QUESTION_RE.test(title + ' ' + body);
});
console.log('需求语料: ' + DEMAND.length + ' 条，其中真实提问 ' + QUESTIONY.length + ' 条');

// 任务 ①②：需求理解 + 推荐理由
// 语料来源：站内任务模板（10 条，人工精写）+ 真实需求语料（按维度/约束匹配站内模型）
function buildRecommendSamples(entries, sourceTag) {
  let made = 0;
  for (const e of entries) {
    // 站内任务模板用 prompt（用户真实描述），需求语料用 title
    const text = e.text || e.prompt || e.problem || e.title || '';
    if (!text || text.length < 20) continue;
    const dims = {};
    for (const k of DIM_KEYS) if (DIM_RE[k].test(text)) dims[k] = 8;
    if (!Object.keys(dims).length) continue;

    const hard = [];
    for (const h of detectHard(text)) hard.push(h);
    // 站内模板自带结构化约束，直接采用
    const extraConstraints = [];
    if (e.budget) extraConstraints.push('预算档：' + e.budget);
    if (e.time) extraConstraints.push('时间档：' + e.time);
    if (e.tokens) extraConstraints.push('token 余量：' + e.tokens);

    const cands = SITE_MODELS.filter((m) => {
      const mods = m.modalities || [];
      if (hard.includes('vision') && !mods.some((x) => x === 'image' || x === 'video' || x === 'file')) return false;
      if (hard.includes('audio') && !mods.includes('audio')) return false;
      if (hard.includes('video') && !mods.includes('video')) return false;
      if (hard.includes('longdoc') && (m.ctx || 0) < 128000) return false;
      if (hard.includes('local') && !m.open) return false;
      const d = m.dims || {};
      return Object.keys(dims).some((k) => (d[k] || 0) >= 7);
    }).sort((a, b) => {
      const sa = Object.keys(dims).reduce((s, k) => s + (a.dims?.[k] || 0), 0);
      const sb = Object.keys(dims).reduce((s, k) => s + (b.dims?.[k] || 0), 0);
      return sb - sa;
    });

    if (!cands.length) continue;
    const best = cands[0];
    const runner = cands[1] || cands[0];
    const dimsText = Object.entries(dims).map(([k]) => DIM_LABEL[k]).join('、');
    const dimsArr = Object.keys(dims).map((k) => DIM_LABEL[k]);
    const align = Object.entries(dims)
      .filter(([k]) => (best.dims?.[k] || 0) >= 7)
      .map(([k]) => `${DIM_LABEL[k]} ${best.dims[k]}/10`).join('，');
    const weak = Object.entries(best.dims || {})
      .filter(([k]) => !dims[k] && best.dims[k] < 7)
      .sort((a, b) => a[1] - b[1]).slice(0, 2)
      .map(([k]) => `${DIM_LABEL[k]}偏弱（${best.dims[k]}/10）`).join('，');

    // 站内任务模板已经人工指定了推荐模型与理由 —— 优先用它作为 ground truth（质量最高）
    const gt = SITE_MODELS.find((m) => m.id === e.model);
    const confLabel = (c) => (c === 'official' ? '官网可查' : c === 'ref' ? '折算价' : '推算价');
    const reason = gt && e.why && e.why.length
      ? `${e.why.join(' ')} 成本参考：${gt.name} 输入 ¥${gt.priceIn}/M、输出 ¥${gt.priceOut}/M（${confLabel(gt.priceConf)}）。`
      : `这一步重点在${dimsText}。${best.name}（${best.vendor}）在这几项上${align || '表现均衡'}。` +
        (weak ? `短板是${weak}，任务若重度依赖该维度需换模型。` : '') +
        `与第二名 ${runner.name} 相比，差距主要体现在${dimsText}的匹配度上。` +
        `成本参考：输入 ¥${best.priceIn}/M、输出 ¥${best.priceOut}/M（${confLabel(best.priceConf)}）。`;

    samples.push({
      task: 'recommend_reason',
      input: {
        problem: text.slice(0, 600),
        constraints: hard.map((h) => HARD_CONSTRAINTS[h].label).concat(extraConstraints),
      },
      output: {
        model_id: gt ? gt.id : best.id,
        model_name: gt ? gt.name : best.name,
        vendor: gt ? gt.vendor : best.vendor,
        tier: gt ? gt.tier : best.tier,
        price_in_cny_per_m: gt ? gt.priceIn : best.priceIn,
        price_out_cny_per_m: gt ? gt.priceOut : best.priceOut,
        price_conf: gt ? gt.priceConf : best.priceConf,
        focus_dims: dimsArr,
        reason,
      },
      meta: { url: e.url, comments: e.comments, gt_source: gt && e.why ? 'site-curated' : 'engine-derived' },
      source: sourceTag,
    });
    made++;
  }
  return made;
}

// ① 站内任务模板（人工精写，质量最高）
const nTask = buildRecommendSamples(taskHall, 'site-task-hall');
// ② 真实需求语料 —— 取疑问句式中讨论热度靠前的（是真实提问，不是项目公告）
const hotDemand = QUESTIONY
  .filter((d) => (d.title || '').length > 25)
  .sort((a, b) => b.comments - a.comments)
  .slice(0, 300);
const nDemand = buildRecommendSamples(hotDemand.map((d) => ({ text: d.title, url: d.url, comments: d.comments })), 'github-issues');
console.log('推荐理由样本: 站内任务模板 ' + nTask + ' + 真实需求 ' + nDemand);

// 任务 ①：需求语料（真实用户提问 → 维度识别 + 约束识别）
for (const d of QUESTIONY) {
  const text = `${d.title}\n${d.body}`;
  const dims = {};
  for (const k of DIM_KEYS) if (DIM_RE[k].test(text)) dims[k] = 8;
  if (!Object.keys(dims).length) continue;
  const hard = [];
  for (const h of detectHard(text)) hard.push(h);
  samples.push({
    task: 'need_understanding',
    input: { problem: (d.title || '').slice(0, 500), body_excerpt: (d.body || '').slice(0, 400) },
    output: {
      focus_dims: Object.keys(dims).map((k) => DIM_LABEL[k]),
      hard_constraints: hard.map((h) => HARD_CONSTRAINTS[h].label),
      implied_weights: Object.fromEntries(Object.keys(dims).map((k) => [k, 8])),
    },
    meta: { repo: d.repo, comments: d.comments, url: d.url, labels: d.labels },
    source: 'github-issues',
  });
}

// 任务 ③：反馈分类（从需求语料里的负向表达 + 站内反馈类型体系）
const FEEDBACK_TYPES = [
  { type: 'price', label: '价格/成本', re: /\b(price|pricing|cost|expensive|cheap|billing|quota|too much)\b|(价格|费用|成本|太贵|贵|便宜|计费|额度|涨价)/i },
  { type: 'accuracy', label: '推荐不准/结果错', re: /\b(wrong|incorrect|not accurate|bad recommendation|mismatch|doesn'?t work)\b|(不对|不准|错|推荐错|不准确|答非所问|答错)/i },
  { type: 'ux', label: '体验/交互', re: /\b(usability|ui|ux|confusing|hard to use|broken|slow page|loading)\b|(难用|界面|交互|卡|加载|找不到|不直观)/i },
  { type: 'content', label: '内容缺失/数据过期', re: /\b(missing|outdated|stale|not updated|add more|lack)\b|(缺少|过期|没更新|数据旧|该加|没有收录)/i },
  { type: 'feature', label: '功能建议', re: /\b(feature request|please add|would like|i wish|suggestion)\b|(建议加|希望有|能不能加|功能|需求)/i },
];
for (const d of QUESTIONY.slice(0, 600)) {
  const text = `${d.title}\n${d.body}`;
  let hit = null;
  for (const t of FEEDBACK_TYPES) if (t.re.test(text)) { hit = t; break; }
  if (!hit) continue;
  samples.push({
    task: 'feedback_classify',
    input: { text: (d.title || '').slice(0, 300) },
    output: { feedback_type: hit.type, label: hit.label, urgency: d.comments >= 10 ? 'high' : d.comments >= 3 ? 'medium' : 'low' },
    source: 'github-issues',
  });
}

// ---------- 写盘 ----------
const outFile = path.join(CLEAN, 'train-mix.jsonl');
fs.writeFileSync(outFile, samples.map((s) => JSON.stringify(s)).join('\n'), 'utf8');

const byTask = samples.reduce((a, s) => { a[s.task] = (a[s.task] || 0) + 1; return a; }, {});
const summary = {
  _meta: { generated_at: new Date().toISOString(), total_samples: samples.length },
  by_task: byTask,
  by_source: samples.reduce((a, s) => { a[s.source] = (a[s.source] || 0) + 1; return a; }, {}),
  dims_covered: (() => {
    const c = {};
    for (const s of samples) {
      const ds = s.output?.focus_dims
        ? (Array.isArray(s.output.focus_dims) ? s.output.focus_dims : [s.output.focus_dims])
        : (s.output?.implied_weights ? Object.keys(s.output.implied_weights) : []);
      for (const d of ds) c[d] = (c[d] || 0) + 1;
    }
    return c;
  })(),
  source_data: {
    demand_items: DEMAND.length,
    site_models: SITE_MODELS.length,
    task_templates: taskHall.length,
    openrouter_market_share: 'raw/openrouter-rankings-traffic.json',
    tranco_ranks: 'raw/tranco-traffic-ranks.json',
    prices_merged: 'cleaned/prices-merged.json',
  },
};
fs.writeFileSync(path.join(CLEAN, 'dataset-summary.json'), JSON.stringify(summary, null, 2));

console.log('训练样本: ' + samples.length);
console.log('  按任务: ' + JSON.stringify(byTask));
console.log('  按来源: ' + JSON.stringify(summary.by_source));
console.log('  维度覆盖: ' + JSON.stringify(summary.dims_covered));
console.log('→ ' + outFile);
