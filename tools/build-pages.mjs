import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = process.env.SITE || 'https://myaskmate.com';
const TODAY = new Date().toISOString().slice(0, 10);
const B = path.join(ROOT, 'assets/js/');

function load(files) {
  const ctx = {}; ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(B, f), 'utf8'), ctx, { filename: f });
  return ctx;
}
const ctx = load([
  'data/models.js', 'data/models-extra-cn.js', 'data/models-extra-global.js', 'data/models-extra-2.js',
  'data/models-extra-global2.js', 'data/models-extra-global3.js', 'data/models-extra-global4.js', 'data/models-extra-global5.js', 'data/models-extra-global6.js',
  'data/prices.js', 'data/price-history.js', 'data/task-hall.js', 'data/solutions.js', 'data/tasks.js',
  'data/algorithms.js',
  'data/prompts-extra.js', 'data/prompts-pack-1.js', 'data/prompts-pack-2.js',
  'data/prompts-pack-3.js', 'data/prompts-pack-4.js', 'data/prompts-pack-5.js'
]);
const MODELS = (ctx.MP_MODELS || []).concat(ctx.MP_MODELS_EXTRA || []).concat(ctx.MP_MODELS_GLOBAL2 || []).concat(ctx.MP_MODELS_GLOBAL3 || []).concat(ctx.MP_MODELS_GLOBAL4 || []).concat(ctx.MP_MODELS_GLOBAL5 || []).concat(ctx.MP_MODELS_GLOBAL6 || []);
const ALGOS = ctx.MP_ALGOS || [];
const PRICES = (ctx.MP_PRICES && ctx.MP_PRICES.entries) || {};
MODELS.forEach(m => {
  const p = PRICES[m.id];
  if (p) {
    m.priceIn = p.priceIn; m.priceOut = p.priceOut;
    m.priceConf = p.conf || m.priceConf; m.priceNote = p.note || m.priceNote;
    m.syncedAt = ctx.MP_PRICES.updatedAt; m.syncSource = p.source;
  }
});
const TASKS = ctx.MP_TASKS || [];
const SOLUTIONS = ctx.MP_SOLUTIONS || [];
const PROMPTS = [];
(ctx.MP_DOMAINS || []).forEach(d => (d.subtasks || []).forEach(s => PROMPTS.push({
  id: s.id, title: s.title, cat: d.name, icon: d.icon || '·', goal: s.goal,
  tags: (d.keywords || []).slice(0, 5), mode: s.mode || [], why: s.advice || '', prompt: s.prompt
})));
(ctx.MP_EXTRA_PROMPTS || []).forEach(p => PROMPTS.push({
  id: p.id, title: p.title, cat: p.cat || '专题', icon: p.icon || '·', goal: p.goal,
  tags: p.tags || [], mode: p.mode || [], why: p.why || '', prompt: p.prompt
}));
(ctx.MP_PROMPT_PACKS || []).forEach(p => PROMPTS.push({
  id: p.id, title: p.title, cat: p.cat || '专题', icon: p.icon || '·', goal: p.goal,
  tags: p.tags || [], mode: p.mode || [], why: p.why || '', prompt: p.prompt
}));
const modelById = {}; MODELS.forEach(m => modelById[m.id] = m);

const PAIRS = [
  ['deepseek-v4-pro', 'qwen3.8-max'],
  ['deepseek-v4-pro', 'kimi-k3.1-pro'],
  ['deepseek-v4-pro', 'glm-5.3'],
  ['qwen3.8-max', 'glm-5.3'],
  ['kimi-k3.1-pro', 'glm-5.3'],
  ['gpt-5.5', 'claude-fable-5'],
  ['gpt-5.5', 'gemini-3.5-pro'],
  ['claude-opus-4.6', 'gpt-5.5'],
  ['claude-fable-5', 'gemini-3.5-pro'],
  ['claude-sonnet-4.6', 'gpt-5.1'],
  ['claude-haiku-4.5', 'gemini-3.5-flash-8b'],
  ['doubao-seed-2.1-pro', 'qwen3.8-max'],
  ['doubao-seed-2.1-pro', 'kimi-k3.1-pro'],
  ['doubao-seed-2.1-turbo', 'qwen3.8-turbo'],
  ['doubao-seed-2.0-turbo', 'qwen3.7-plus'],
  ['deepseek-flash', 'glm-5.3-flash'],
  ['deepseek-flash', 'qwen3.8-flash'],
  ['doubao-seed-2.1-lite', 'gemini-3.5-flash-lite'],
  ['qwen3.8-turbo', 'glm-5.3-air'],
  ['qwen3.7-plus', 'kimi-k3'],
  ['kimi-k3', 'minimax-m3.1'],
  ['gpt-5.5-codex', 'claude-opus-4.6'],
  ['gpt-5.5-codex', 'deepseek-v4-pro'],
  ['qwen3-coder-plus', 'deepseek-v4-pro'],
  ['qwen3-coder-plus', 'kimi-k2.7-code'],
  ['o5', 'gpt-5.5'],
  ['o5', 'claude-opus-4.6'],
  ['o5-pro', 'gpt-5.5-pro'],
  ['gemini-3-pro', 'gpt-5.5'],
  ['glm-5v', 'qwen3.8-vl'],
  ['glm-ocr', 'qwen3.8-vl'],
  ['qwen3-vl-32b', 'gemma-3-27b'],
  ['llama-4.5-behemoth', 'qwen3.8-max'],
  ['llama-4.5-maverick', 'qwen3.8-max'],
  ['qwen3-235b-a22b', 'deepseek-v3.2'],
  ['qwen3-32b', 'llama-4.5-maverick-17b'],
  ['qwen3-8b', 'phi-4-mini'],
  ['gemma-3-9b', 'qwen3-8b'],
  ['glm-4.5-air', 'qwen3-14b'],
  ['mistral-large-3', 'llama-4.5-maverick'],
  ['command-r-plus', 'llama-3.3-70b'],
  ['nova-pro', 'gpt-5.1'],
  ['jamba-2', 'llama-4.5-maverick'],
  ['nemotron-4-340b', 'llama-3.3-70b'],
  ['ernie-5.0', 'glm-5.3'],
  ['spark-x1', 'deepseek-v4-pro'],
  ['hunyuan-turbos', 'glm-5.3-flash'],
  ['step-3', 'minimax-m2.5'],
  ['mistral-small-3', 'phi-4'],
  ['grok-5', 'gpt-5.5'],

  // ── 12-08 补录：新旗舰之间的主力对比（此前 51 组全是旧型号，头部新旗舰互相无入口）
  // 选取原则：同价格带 + 不同厂商 + 决策场景真实存在（「旗舰 vs 旗舰」比「同厂高低配」更有横向价值）
  //   顶级档同价带（¥56.8/¥284 一档）
  ['gpt-6.2-astra', 'claude-fable-5.2'],
  ['gpt-6.2-astra', 'claude-mythos-5.2'],
  ['claude-opus-5.5', 'gemini-4-carbon'],
  ['claude-opus-5.5', 'muse-wonder'],
  ['gemini-4-carbon', 'muse-wonder'],
  // 次旗舰同价带（¥14.2/¥71 一档）
  ['gpt-6.2-sol', 'claude-sonnet-5.5'],
  // 主力档同价带（¥10/¥30 一档）
  ['qwen4-max', 'glm-5.4'],
  ['qwen4-max', 'gpt-6.1-terra'],
  ['glm-5.4', 'gpt-6.1-terra'],
  // 性价比档同价带（¥0.71/¥3.55 一档）
  ['gpt-6-luna', 'claude-haiku-5.5'],
  ['gpt-6-luna', 'muse-ember'],
  ['deepseek-v4.1-flash', 'gpt-6-luna'],
  // 长上下文 / 多模态差异化对比
  ['grok-4.7', 'gemini-4-hydrogen'],
  ['gemini-4-neon', 'sonar-pro'],
  ['reka-core', 'reflection-beam'],
  ['gemini-3.8-flash', 'qwen4-max'],
  ['hunyuan-hy4', 'grok-4.3'],
  ['gemini-4-neon', 'gemini-4-argon']
];

/* ─────────────────────────────────────────────────────────────
   12-09：对比页自动补全机制
   背景：模型页「同级对比」列出 6 个竞品，但只有当这一对恰好写进 PAIRS
         才有对比页，否则链接回落到模型页 —— 头部新旗舰因此大面积 404。
         根因：alts 的相似度把同厂型号聚在一起，顶级旗舰拿到的 6 个
         「同级」全是自家兄弟，跨厂商候选为 0。
   做法：
     ① alts 改为「跨厂商配额」——每个模型固定留出跨厂商的位置，
        保证任意旗舰都能跳到别家的对比页
     ② 对比页由 alts 同一套逻辑自动派生，PAIRS 只作为人工策展补充
        （自动派生保证「页面上出现的每个同级对比都有对应对比页」）
   ───────────────────────────────────────────────────────────── */

// 每个模型页的「同级对比」固定配额的跨厂商名额
const CROSS_VENDOR_QUOTA = 3;
const SAME_VENDOR_QUOTA = 3;
const pairMap = {};
// 人工策展的对比组先入表（slug 按书写顺序固定）
function addPair(a, b, slug) {
  if (!modelById[a] || !modelById[b]) { console.warn('skip pair', a, b); return; }
  const key = [a, b].sort().join('|');
  if (pairMap[key]) return;
  pairMap[key] = { a: a, b: b, slug: slug || (a + '-vs-' + b) };
}
PAIRS.forEach(([a, b]) => addPair(a, b));
function pairFor(a, b) { return pairMap[[a, b].sort().join('|')]; }
function pairHref(a, b, prefix) { const p = pairFor(a, b); return p ? prefix + 'compare/' + p.slug + '.html' : null; }
function cap(m) {
  const d = m.dims;
  return d.reasoning * .2 + d.coding * .2 + d.writing * .15 + d.chinese * .15 + d.agent * .1 + d.longctx * .08 + d.vision * .07 + d.math * .05;
}
const promptGroups = {};
PROMPTS.forEach(p => { (promptGroups[p.cat] = promptGroups[p.cat] || []).push(p); });
const promptCats = Object.keys(promptGroups).sort((a, b) => promptGroups[b].length - promptGroups[a].length);

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function num(n) { return (+n).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1'); }
function ctxText(n) {
  if (n >= 1000000) return (n / 1000000).toFixed(n % 1000000 ? 1 : 0) + 'M';
  return Math.round(n / 1000) + 'K';
}
function tier(t) { return 'L' + t + ' ' + ({ 1: '免费', 2: '轻量', 3: '主力', 4: '旗舰', 5: '顶级' }[t] || ''); }
function confLabel(c) {
  return c === 'official' ? '官方价' : (c === 'ref' ? '折算价' : '推算价（下单前核对）');
}
function sourceLabel(m) {
  var map = { zhipu: '智谱官网', volc: '火山方舟', deepseek: 'DeepSeek 官网', hunyuan: '腾讯混元官网' };
  if (m.syncSource && map[m.syncSource]) return map[m.syncSource];
  if (m.priceConf === 'official') return '厂商官网 / 公开定价页';
  if (m.priceConf === 'ref') return '渠道 / 聚合定价页';
  return '同级推算';
}
function updatedLabel(m) {
  return m.syncedAt ? String(m.syncedAt).slice(0, 10) : (ctx.MP_META && ctx.MP_META.dataDate) || '—';
}
function priceCell(m) {
  if (m.priceIn === 0 && m.priceOut === 0) return m.open ? '开源自托管' : '免费';
  return '¥' + num(m.priceIn) + ' / ¥' + num(m.priceOut) + ' 每百万 tokens';
}
function cost(m, calls, inTok, outTok) {
  if (!m) return '';
  var c = (inTok / 1e6 * m.priceIn + outTok / 1e6 * m.priceOut) * (calls || 1);
  return c === 0 ? '免费 / 自托管' : '约 ¥' + c.toFixed(c < 0.01 ? 4 : 2);
}
function dimBars(m) {
  var labels = { reasoning: '推理', coding: '代码', writing: '写作', chinese: '中文', longctx: '长文本', vision: '视觉', speed: '速度', value: '性价比', agent: 'Agent', math: '数学' };
  return Object.keys(labels).map(k => {
    var v = (m.dims && m.dims[k]) || 0;
    return '<div class="bar"><span>' + labels[k] + '</span><i><b style="width:' + (v * 10) + '%"></b></i><em>' + v.toFixed(1) + '</em></div>';
  }).join('');
}
function chips(arr) { return (arr || []).map(x => '<span class="chip">' + esc(x) + '</span>').join(''); }
function layout(opts) {
  var rel = opts.rel || '';
  var url = SITE + opts.path;
  var json = opts.jsonld ? '<script type="application/ld+json">' + JSON.stringify(opts.jsonld) + '</script>' : '';
  return '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + esc(opts.title) + ' | 模选 ModelPick</title>' +
    '<meta name="description" content="' + esc(opts.desc) + '">' +
    '<link rel="canonical" href="' + esc(url) + '">' +
    '<meta property="og:type" content="article"><meta property="og:site_name" content="模选 ModelPick">' +
    '<meta property="og:title" content="' + esc(opts.title) + '"><meta property="og:description" content="' + esc(opts.desc) + '">' +
    '<meta property="og:url" content="' + esc(url) + '"><meta property="og:image" content="' + SITE + '/assets/img/og.png">' +
    '<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="' + esc(opts.title) + '">' +
    '<meta name="twitter:description" content="' + esc(opts.desc) + '"><meta name="twitter:image" content="' + SITE + '/assets/img/og.png">' +
    json +
    '<link rel="stylesheet" href="' + rel + 'assets/css/page.css"></head><body>' +
    '<header class="ph"><div class="pw"><a class="plogo" href="' + rel + 'index.html"><b>M</b> 模选 ModelPick</a>' +
    '<nav><a href="' + rel + 'model/index.html">模型</a><a href="' + rel + 'task/index.html">任务</a><a href="' + rel + 'solution/index.html">方案</a><a href="' + rel + 'prompt/index.html">提示词</a></nav></div></header>' +
    '<main class="pw">' + opts.body + '</main>' +
    '<footer class="pf"><div class="pw"><span>模选 ModelPick · 免费、无登录、纯前端</span><a href="' + rel + 'index.html">回到选型首页 →</a></div></footer>' +
    '</body></html>';
}
function write(rel, html) {
  var p = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, html, 'utf8');
}
function whenNotToPick(m) {
  var w = [];
  var weakest = Object.keys(m.dims || {}).sort(function (a, b) { return m.dims[a] - m.dims[b]; }).slice(0, 2);
  weakest.forEach(function (k) {
    var label = ({ reasoning: '推理', coding: '代码', writing: '写作', chinese: '中文', longctx: '长文本', vision: '视觉', agent: 'Agent', math: '数学', speed: '速度', value: '性价比' })[k] || k;
    w.push('如果你的核心需求是「' + label + '」，它不是最优选');
  });
  if (m.tier >= 4) w.push('如果你的预算很紧，同档更便宜的模型可能够用');
  if (m.ctx && m.ctx <= 32768) w.push('如果你的资料超过 3 万字，它装不下，需要换长上下文模型');
  if (m.open) w.push('如果你没有 GPU 或运维能力，"自托管零价"并不等于零成本');
  if (m.country !== 'CN') w.push('如果你需要国内直连和发票结算，它会带来合规与采购成本');
  if (m.priceConf === 'est') w.push('如果你要做正式采购决策，先按官网价重新核一遍');
  return w.slice(0, 3).join('；') + '。';
}
function altReasonFor(m) {
  var pool = MODELS.filter(function (x) { return x.id !== m.id && Math.abs(x.tier - m.tier) <= 1; });
  if (!pool.length) return '同档位暂时没有其它模型可选，建议比较相邻等级。';
  var band = (m.priceIn || 0) * 0.7 + (m.priceOut || 0) * 0.3;
  var near = pool.sort(function (a, b) {
    var pa = (a.priceIn || 0) * 0.7 + (a.priceOut || 0) * 0.3;
    var pb = (b.priceIn || 0) * 0.7 + (b.priceOut || 0) * 0.3;
    return Math.abs(pa - band) - Math.abs(pb - band);
  })[0];
  return '同档位里，' + near.name + ' 价格带最接近（' + priceCell(near) + '，' + tier(near.tier) + '）；如果它的强项正好是你的需求，就优先考虑它。';
}
// ── 同级对比的候选逻辑（模块级，供 modelPage 与对比页自动派生共用）──
function dimVec(mm) {
  var d = mm.dims || {};
  return ['reasoning','coding','writing','chinese','longctx','vision','agent','math','value','speed']
    .map(function (k) { return typeof d[k] === 'number' ? d[k] : (k === 'speed' ? (mm.speed || 5) : (k === 'value' ? 5 : 5)); });
}
function cosSim(a, b) {
  var va = dimVec(a), vb = dimVec(b), dot = 0, na = 0, nb = 0;
  for (var i = 0; i < va.length; i++) { dot += va[i] * vb[i]; na += va[i] * va[i]; nb += vb[i] * vb[i]; }
  if (!na || !nb) return 0;
  return dot / Math.sqrt(na * nb);
}
function priceBand(mm) {
  var p = (mm.priceIn || 0) * 0.7 + (mm.priceOut || 0) * 0.3;
  if (p <= 0) return 0;
  if (p < 1) return 1;
  if (p < 4) return 2;
  if (p < 12) return 3;
  if (p < 30) return 4;
  return 5;
}
function altReason(x, m) {
  var why = [];
  if (x.country === m.country) why.push(x.country === 'CN' ? '同为国产，接入与合规路径相近' : '同为海外服务，接入方式相近');
  else why.push(x.country === 'CN' ? '国内直连，延迟与合规更省心' : '海外服务，能力上限更高');
  if (x.vendor === m.vendor) why.push('同厂牌，接口与计费口径一致');
  if (Math.abs(x.tier - m.tier) <= 1) why.push('等级相邻（第 ' + x.tier + ' 档）');
  var band = priceBand(x) - priceBand(m);
  if (band === 0) why.push('价格在同一档');
  else if (band < 0) why.push('更便宜');
  else why.push('更贵但更强');
  return why.slice(0, 2).join('，');
}
// 同级对比候选：按「跨厂商配额 + 同厂商配额」分别取，
// 保证头部旗舰也能跳到别家的对比页（12-09 修复 404 的根因）
function altCandidates(m) {
  var ranked = MODELS.filter(function (x) { return x.id !== m.id; })
    .map(function (x) {
      var sim = cosSim(x, m);
      var sameVendor = x.vendor === m.vendor ? 0.06 : 0;
      var sameCountry = x.country === m.country ? 0.03 : 0;
      var tierNear = Math.abs(x.tier - m.tier) <= 1 ? 0.08 : (Math.abs(x.tier - m.tier) === 2 ? 0.02 : -0.05);
      var bandNear = priceBand(x) === priceBand(m) ? 0.10 : (Math.abs(priceBand(x) - priceBand(m)) === 1 ? 0.03 : -0.04);
      return { x: x, rank: sim + sameVendor + sameCountry + tierNear + bandNear };
    })
    .sort(function (a, b) { return b.rank - a.rank; });
  var cross = [], same = [];
  ranked.forEach(function (o) {
    if (cross.length < CROSS_VENDOR_QUOTA && o.x.vendor !== m.vendor) cross.push(o);
    else if (same.length < SAME_VENDOR_QUOTA && o.x.vendor === m.vendor) same.push(o);
  });
  // 补齐：某类不够就拿另一类填
  var picked = cross.concat(same);
  if (picked.length < CROSS_VENDOR_QUOTA + SAME_VENDOR_QUOTA) {
    ranked.forEach(function (o) {
      if (picked.length >= CROSS_VENDOR_QUOTA + SAME_VENDOR_QUOTA) return;
      if (picked.indexOf(o) === -1) picked.push(o);
    });
  }
  return picked.slice(0, CROSS_VENDOR_QUOTA + SAME_VENDOR_QUOTA);
}

// 12-09：对比页自动补全 —— 用与模型页「同级对比」完全相同的候选逻辑派生。
// 范围：L4/L5 旗舰与主力档（tier>=3），只给「跨厂商」组合生成对比页。
//   理由：
//     · 跨厂商对比才是用户真正要的（GPT-6.2 Astra vs Claude Opus 5.5）；
//       同厂商对比（如 Opus 5.5 vs Opus 5）用模型页跳转更直接
//     · tier>=3 是「会被人拿来比」的范围；L1/L2 轻量模型彼此差异大，
//       横向对比价值低，全量生成会把对比页撑到 900+ 组且大半是冷门组合
//   效果：旗舰与主力模型的「同级对比」里凡是别家厂商的，都有一张真实对比页
//         —— 不会再出现「点进去 404」或「点进去只是个模型详情页」
var COMPARE_SCOPE_MIN_TIER = 3;
MODELS.forEach(function (mm) {
  if (mm.tier < COMPARE_SCOPE_MIN_TIER) return;
  altCandidates(mm).forEach(function (o) {
    if (o.x.vendor === mm.vendor) return;   // 同厂商不单独做对比页
    if (o.x.tier < COMPARE_SCOPE_MIN_TIER) return;
    var a = mm.id, b = o.x.id;
    if (a === b) return;
    var lo = a < b ? a : b, hi = a < b ? b : a;
    addPair(lo, hi, lo + '-vs-' + hi);
  });
});
// 补一次人工策展：把 L5 顶级旗舰之间「价格带相近」的组合补齐，
// 保证头部互比不被相似度算法漏掉（12-09 用户反馈的核心诉求）
(function addFlagshipPairs() {
  var flags = MODELS.filter(function (m) { return m.tier === 5; });
  for (var i = 0; i < flags.length; i++) {
    for (var j = i + 1; j < flags.length; j++) {
      var a = flags[i], b = flags[j];
      if (a.vendor === b.vendor) continue;
      var pa = (a.priceIn || 0) + (a.priceOut || 0);
      var pb = (b.priceIn || 0) + (b.priceOut || 0);
      // 价格带相差 4 倍以内才做「同档对决」对比页
      // （3 倍以内是真正的同预算档；放宽到 4 倍是为了覆盖
      //   Astra ¥340 vs Opus ¥170 这种「一个顶三个」的极端对比，
      //   这恰恰是用户最常问的问题）
      if (pa > 0 && pb > 0 && Math.max(pa, pb) / Math.min(pa, pb) > 4) continue;
      var lo = a.id < b.id ? a.id : b.id, hi = a.id < b.id ? b.id : a.id;
      addPair(lo, hi, lo + '-vs-' + hi);
    }
  }
})();

// L5 顶级旗舰「全互比」：39 个两两组合去掉同厂后约 250 组，
// 但用户真正会问的是「几个头部旗舰之间怎么选」。这里只补
// 「各厂商的 L5 代表款」之间的两两对比 —— 即每个厂商取 L5 里
// 能力最强（综合分最高）的那一个，两两互比。
// 覆盖 Astra / Opus 5.5 / Gemini 4 Neon / Fable 5.2 / Grok 4.7 / GPT-6.2 Sol
// 这类「用户点名会问」的组合，且规模可控。
(function addFlagshipHeadToHead() {
  var byVendor = {};
  MODELS.filter(function (m) { return m.tier === 5; }).forEach(function (m) {
    var d = m.dims || {};
    var cap = (d.reasoning || 0) * .2 + (d.coding || 0) * .2 + (d.writing || 0) * .15 +
              (d.chinese || 0) * .15 + (d.agent || 0) * .1 + (d.longctx || 0) * .08 +
              (d.vision || 0) * .07 + (d.math || 0) * .05;
    if (!byVendor[m.vendor] || cap > byVendor[m.vendor].cap) byVendor[m.vendor] = { m: m, cap: cap };
  });
  var reps = Object.keys(byVendor).map(function (v) { return byVendor[v].m; });
  for (var i = 0; i < reps.length; i++) {
    for (var j = i + 1; j < reps.length; j++) {
      var a = reps[i], b = reps[j];
      var lo = a.id < b.id ? a.id : b.id, hi = a.id < b.id ? b.id : a.id;
      addPair(lo, hi, lo + '-vs-' + hi);
    }
  }
})();

// 12-09 用户明确点名的「头部六旗舰」两两互比 —— 15 组全要。
// 这六个是当前各厂商的当打旗舰，也是最常被拿来问「选哪个」的：
//   GPT-6.2 Astra（OpenAI 顶配）· Claude Opus 5.5 / Fable 5.2（Anthropic 双旗舰）
//   Gemini 4 Neon（Google 顶配）· Grok 4.7（xAI 旗舰）· GPT-6.2 Sol（OpenAI 次顶配）
// 价格跨度大（Astra ¥340 vs Grok ¥57，约 6 倍），但「贵的那档到底强在哪」
// 正是这类旗舰对决页要回答的问题 —— 页面里的「怎么选」会明确写出差价与能力差。
(function addHeadSixFlagships() {
  var SIX = ['gpt-6.2-astra', 'claude-opus-5.5', 'claude-fable-5.2',
             'gemini-4-neon', 'grok-4.7', 'gpt-6.2-sol'];
  for (var i = 0; i < SIX.length; i++) {
    for (var j = i + 1; j < SIX.length; j++) {
      var a = SIX[i], b = SIX[j];
      if (!modelById[a] || !modelById[b]) continue;
      var lo = a < b ? a : b, hi = a < b ? b : a;
      addPair(lo, hi, lo + '-vs-' + hi);
    }
  }
})();
const PAIR_LIST = Object.keys(pairMap).map(k => pairMap[k]);

function modelPage(m) {
  var alts = altCandidates(m).map(function (o) { o.x.whyCompare = altReason(o.x, m); return o.x; });
  var body = '<p class="crumb"><a href="../model/index.html">模型库</a> / ' + esc(m.vendor) + '</p>' +
    '<h1>' + esc(m.name) + '</h1><p class="lead">' + esc(m.desc) + '</p>' +
    '<div class="meta"><span>' + esc(m.vendor) + '</span><span>' + tier(m.tier) + '</span><span>' + (m.open ? '开源自托管' : 'API 调用') + '</span><span>' + (m.country === 'CN' ? '国内直连' : '海外服务') + '</span></div>' +
    '<div class="cols"><section class="box"><h2>价格与容量</h2><p class="big">' + priceCell(m) + '</p><p class="muted">' + esc(confLabel(m.priceConf)) + ' · 来源：' + esc(sourceLabel(m)) + ' · 更新：' + esc(updatedLabel(m)) + ' · ' + ctxText(m.ctx) + ' 上下文 · 最大输出 ' + ctxText(m.maxOut) + '</p><p class="muted">' + esc(m.priceNote || '') + '</p></section>' +
    '<section class="box"><h2>十维能力</h2>' + dimBars(m) + '</section></div>' +
    '<section><h2>适合什么</h2><ul class="list">' + (m.bestFor || []).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></section>' +
    '<div class="cols"><section><h2>优势</h2><ul class="list good">' + (m.strengths || []).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></section>' +
    '<section><h2>注意</h2><ul class="list bad">' + (m.weaknesses || []).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></section></div>' +
    '<section><h2>规格与可用性</h2><div class="kv">' +
      '<div><span>许可证</span><b>' + esc(m.license || '未标注') + '</b></div>' +
      '<div><span>参数规模</span><b>' + esc(m.params || '未公开') + '</b></div>' +
      '<div><span>状态</span><b>' + esc(m.status || 'active') + '</b></div>' +
      '<div><span>API 模型名</span><b>' + esc(m.apiModelId || m.id) + '</b></div>' +
      '<div><span>可用性</span><b>' + esc(m.regionAvailability || '未标注') + '</b></div>' +
      '</div></section>' +
      '<section><h2>可用模式</h2><div class="chips">' + chips(m.modes) + '</div></section>' +
    '<section><h2>什么情况下不要选它</h2><div class="warn-banner">' +
    esc(whenNotToPick(m)) + '</div></section>' +
    '<section><h2>常见问题</h2><details open><summary>' + esc(m.name) + ' 多少钱？</summary><p>' + priceCell(m) + '。' + esc(m.priceNote || '') + '</p></details>' +
    '<details><summary>适合什么任务？</summary><p>' + esc((m.bestFor || []).join('、')) + '。</p></details>' +
    '<details><summary>有什么缺点？</summary><p>' + esc((m.weaknesses || []).join('；')) + '。</p></details>' +
    '<details><summary>上下文能装多少内容？</summary><p>最大约 ' + ctxText(m.ctx) + ' 上下文，' + esc(m.name) + ' 的最大输出约 ' + ctxText(m.maxOut) + '。实际可用量会被系统提示词和历史对话占用。</p></details>' +
    '<details><summary>许可证和商用限制？</summary><p>' + esc(m.license || '未标注') + '。' + (m.open ? '开源权重不等于可以无条件商用，部署前请核对官方协议。' : '闭源模型通过官方 API 使用，商用按厂商服务条款。') + '</p></details>' +
    '<details><summary>怎么接入？</summary><p>API 模型名 <code>' + esc(m.apiModelId || m.id) + '</code>；接入方式：' + esc(m.api || '未标注') + '。' + esc(m.regionAvailability || '') + '。</p></details>' +
    '<details><summary>价格是官方价吗？</summary><p>' + esc(confLabel(m.priceConf)) + '；来源：' + esc(sourceLabel(m)) + '；更新：' + (m.syncedAt ? esc(String(m.syncedAt).slice(0, 10)) : '数据快照日期') + '。' + (m.priceConf === 'est' ? '推算价不是厂商报价，只用于横向比较。' : '') + '</p></details>' +
    '<details><summary>和同价位模型怎么选？</summary><p>' + esc(altReasonFor(m)) + '</p></details>' +
    '</section>' +
    '<section><h2>同级对比</h2><p class="muted">按能力向量相似度、价格带和地区挑出的 6 个直接竞品，不是简单按等级排列。</p><div class="cards">' + alts.map(function (x) { var href = pairHref(m.id, x.id, '../') || (x.id + '.html'); return '<a class="card" href="' + esc(href) + '"><b>' + esc(x.name) + '</b><span>' + tier(x.tier) + ' · ' + esc(priceCell(x)) + '</span><span class="why">' + esc(x.whyCompare || '') + '</span></a>'; }).join('') + '</div></section>' +
    '<p class="cta"><a class="btn" href="../index.html?model=' + encodeURIComponent(m.id) + '#models">在选型器里打开 ' + esc(m.name) + ' →</a></p>';
  var faq = {
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: [
      { '@type': 'Question', name: m.name + ' 多少钱？', acceptedAnswer: { '@type': 'Answer', text: priceCell(m) + '。' + (m.priceNote || '') } },
      { '@type': 'Question', name: m.name + ' 适合什么？', acceptedAnswer: { '@type': 'Answer', text: (m.bestFor || []).join('、') } },
      { '@type': 'Question', name: m.name + ' 有什么缺点？', acceptedAnswer: { '@type': 'Answer', text: (m.weaknesses || []).join('；') } },
      { '@type': 'Question', name: m.name + ' 上下文能装多少内容？', acceptedAnswer: { '@type': 'Answer', text: '最大约 ' + ctxText(m.ctx) + ' 上下文，最大输出约 ' + ctxText(m.maxOut) } },
      { '@type': 'Question', name: m.name + ' 许可证和商用限制？', acceptedAnswer: { '@type': 'Answer', text: (m.license || '未标注') } },
      { '@type': 'Question', name: m.name + ' 怎么接入？', acceptedAnswer: { '@type': 'Answer', text: 'API 模型名 ' + (m.apiModelId || m.id) + '；' + (m.api || '') } },
      { '@type': 'Question', name: m.name + ' 价格是官方价吗？', acceptedAnswer: { '@type': 'Answer', text: confLabel(m.priceConf) + '；来源：' + sourceLabel(m) } },
      { '@type': 'Question', name: m.name + ' 什么情况下不要选它？', acceptedAnswer: { '@type': 'Answer', text: whenNotToPick(m) } }
    ]
  };
  write('model/' + m.id + '.html', layout({
    title: m.name + ' 价格、能力与适用场景', desc: m.name + '：' + m.desc + ' ' + priceCell(m) + '。', path: '/model/' + m.id + '.html', rel: '../', body, jsonld: faq
  }));
}
function taskPage(t) {
  var m = modelById[t.model], c = modelById[t.compare];
  var body = '<p class="crumb"><a href="../task/index.html">任务大厅</a> / ' + esc(t.title) + '</p>' +
    '<h1>' + esc(t.title) + '</h1><p class="lead">' + esc(t.desc) + '</p>' +
    '<div class="meta"><span>' + esc(t.level) + '</span><span>' + esc(t.budget) + ' 预算</span><span>' + esc(t.time) + ' 时间</span><span>' + esc(t.tokens) + ' token</span></div>' +
    '<div class="cols"><section class="box"><h2>推荐模型</h2><p class="big"><a href="../model/' + esc(m.id) + '.html">' + esc(m.name) + '</a></p><p class="muted">' + tier(m.tier) + ' · ' + priceCell(m) + '</p></section>' +
    '<section class="box"><h2>这笔账</h2><p class="big">' + cost(m, t.sample.calls, t.sample.inTok, t.sample.outTok) + '</p><p class="muted">' + esc(t.sample.calls) + ' 次调用 · 输入 ' + esc(t.sample.inTok) + ' / 输出 ' + esc(t.sample.outTok) + ' tokens</p>' + (c ? '<p class="muted">对比 ' + esc(c.name) + '：' + cost(c, t.sample.calls, t.sample.inTok, t.sample.outTok) + '</p>' : '') + '</section></div>' +
    '<section><h2>为什么推荐</h2><ol class="list">' + (t.why || []).map(x => '<li>' + esc(x) + '</li>').join('') + '</ol></section>' +
    '<section><h2>直接可用的提示词</h2><pre class="prompt">' + esc(t.prompt) + '</pre><p class="muted">把提示词里的产品、人群和卖点换成你的，再发给模型。</p></section>' +
    '<section><h2>开始这个任务</h2><p class="cta"><a class="btn" href="../index.html?task=' + encodeURIComponent(t.id) + '#pick">让选型器按这个任务生成方案 →</a></p></section>' +
    (c ? '<section><h2>同类任务</h2><div class="cards">' + TASKS.filter(x => x.id !== t.id).slice(0, 4).map(x => '<a class="card" href="' + esc(x.id) + '.html"><b>' + esc(x.title) + '</b><span>' + esc(x.level) + '</span></a>').join('') + '</div></section>' : '');
  write('task/' + t.id + '.html', layout({
    title: t.title + '：推荐模型与提示词', desc: t.desc + ' 推荐 ' + m.name + '，单次' + cost(m, t.sample.calls, t.sample.inTok, t.sample.outTok) + '。', path: '/task/' + t.id + '.html', rel: '../', body,
    jsonld: { '@context': 'https://schema.org', '@type': 'HowTo', name: t.title, description: t.desc, step: (t.why || []).map((x, i) => ({ '@type': 'HowToStep', position: i + 1, text: x })) }
  }));
}
function solutionPage(s) {
  var main = modelById[(s.stack.find(x => x.role === '主模型') || {}).model];
  var body = '<p class="crumb"><a href="../solution/index.html">场景方案</a> / ' + esc(s.title) + '</p>' +
    '<h1>' + esc(s.title) + '</h1><p class="lead">' + esc(s.pain) + '</p>' +
    '<div class="meta"><span>' + esc(s.level) + '</span><span>' + esc(s.keywords.slice(0, 3).join(' · ')) + '</span></div>' +
    '<section><h2>怎么组合</h2><div class="stack">' + s.stack.map(x => '<div class="row"><b>' + esc(x.role) + '</b><span>' + (x.model ? '<a href="../model/' + esc(x.model) + '.html">' + esc((modelById[x.model] || {}).name || x.model) + '</a>' : esc(x.name || '')) + '</span><em>' + esc(x.note) + '</em></div>').join('') + '</div></section>' +
    '<section><h2>步骤</h2><ol class="list">' + (s.steps || []).map(x => '<li>' + esc(x) + '</li>').join('') + '</ol></section>' +
    '<section><h2>单次成本</h2><p class="big">' + (main ? cost(main, s.sample.calls, s.sample.inTok, s.sample.outTok) : '') + '</p><p class="muted">按 ' + esc(s.sample.calls) + ' 次调用、输入 ' + esc(s.sample.inTok) + ' / 输出 ' + esc(s.sample.outTok) + ' tokens 估算</p></section>' +
    '<section><h2>坑</h2><p>' + esc(s.tip) + '</p></section>' +
    '<section><h2>相关方案</h2><div class="cards">' + SOLUTIONS.filter(x => x.id !== s.id).slice(0, 4).map(x => '<a class="card" href="' + esc(x.id) + '.html"><b>' + esc(x.title) + '</b><span>' + esc(x.level) + '</span></a>').join('') + '</div></section>';
  write('solution/' + s.id + '.html', layout({
    title: s.title + '：模型组合与成本', desc: s.pain + ' ' + s.why, path: '/solution/' + s.id + '.html', rel: '../', body
  }));
}
function catSlug(i) { return 'cat-' + String(i + 1).padStart(2, '0'); }
function promptCatPage(cat, i) {
  var items = promptGroups[cat];
  var body = '<p class="crumb"><a href="../prompt/index.html">提示词库</a> / ' + esc(cat) + '</p>' +
    '<h1>' + esc(cat) + '提示词</h1><p class="lead">' + items.length + ' 条可直接套用的结构化提示词。每条都写清角色、输入、任务、约束和输出格式，替换 {{problem}} 即可用。</p>' +
    '<div class="chips">' + chips([...new Set(items.flatMap(x => x.tags || []))].slice(0, 10)) + '</div>' +
    items.map(p => '<article class="pcard" id="' + esc(p.id) + '"><div class="phead"><b>' + esc(p.title) + '</b><span>' + esc((p.mode || []).join(' · ')) + '</span></div>' +
      '<p class="muted">' + esc(p.goal) + '</p><pre class="prompt">' + esc(p.prompt) + '</pre>' +
      (p.why ? '<details><summary>为什么这样写</summary><p>' + esc(p.why) + '</p></details>' : '') + '</article>').join('') +
    '<p class="cta"><a class="btn" href="../index.html?pm=' + encodeURIComponent(items[0].title) + '#prompts">在提示词库里搜索同类 →</a></p>';
  write('prompt/' + catSlug(i) + '.html', layout({
    title: cat + '提示词（' + items.length + ' 条）', desc: cat + '场景的结构化提示词合集，共 ' + items.length + ' 条，含角色、任务、约束与输出格式。', path: '/prompt/' + catSlug(i) + '.html', rel: '../', body,
    jsonld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: cat + '提示词', description: cat + '场景的结构化提示词合集' }
  }));
}
/* ── 对比页「差异化结论」生成器（12-11 新增）────────────────────
   为什么加这个：对比页的「怎么选」原来只有 4 条固定维度（预算/写代码/长文档/合规），
   766 个页面的这四段文字几乎一模一样 —— 搜索引擎看不出页面之间的差异，
   用户也得不到「这一对到底有什么不一样」的答案。
   实测发现：头部旗舰的十维分高度接近（GPT-6.2 Astra vs Claude Fable 5.2
   十维最大差距只有 0.4），真正有区分度的是「模态支持 / 价格 / 速度 / 上下文」
   这类硬事实差异。
   所以这里改成：从两个模型的真实数据差异出发，自动挑出「值得说的差异」，
   只在真的有差异时才写，凑不出的维度宁可不写。
   ───────────────────────────────────────────────────────────── */
var CMP_DIMS = [
  { k: 'reasoning', label: '复杂推理' },
  { k: 'coding', label: '代码工程' },
  { k: 'writing', label: '写作表达' },
  { k: 'chinese', label: '中文语感' },
  { k: 'longctx', label: '长文本处理' },
  { k: 'vision', label: '多模态理解' },
  { k: 'speed', label: '响应速度' },
  { k: 'value', label: '性价比' },
  { k: 'agent', label: '智能体编排' },
  { k: 'math', label: '数学计算' }
];
var MODALITY_LABEL = { image: '看图', audio: '语音', video: '视频', file: '文件' };

function modalityList(m) {
  return (m.modalities || []).filter(function (x) { return x !== 'text'; })
    .map(function (x) { return MODALITY_LABEL[x] || x; });
}

/* 从两个模型的数据差异里，生成「值得说的点」数组（每项 {label, text}） */
function compareInsights(a, b) {
  var out = [];

  // ① 模态支持差异 —— 最硬的差异，且用户搜索时最常问
  var ma = modalityList(a), mb = modalityList(b);
  var onlyA = ma.filter(function (x) { return mb.indexOf(x) < 0; });
  var onlyB = mb.filter(function (x) { return ma.indexOf(x) < 0; });
  if (onlyA.length && onlyB.length) {
    out.push({ label: '能处理的模态不一样', text: a.name + ' 独有 ' + onlyA.join('、') + '，' + b.name + ' 独有 ' + onlyB.join('、') + '。要处理这两类内容时，对应那个才是唯一选择。' });
  } else if (onlyA.length) {
    out.push({ label: '能处理的模态不一样', text: '只有 ' + a.name + ' 支持' + onlyA.join('、') + '。' + b.name + ' 是纯文本模型，遇到这类输入直接做不了。' });
  } else if (onlyB.length) {
    out.push({ label: '能处理的模态不一样', text: '只有 ' + b.name + ' 支持' + onlyB.join('、') + '。' + a.name + ' 是纯文本模型，遇到这类输入直接做不了。' });
  }

  // ② 价格差异 —— 给出具体倍数，比"更便宜"有用
  var pa = (a.priceIn || 0) + (a.priceOut || 0);
  var pb = (b.priceIn || 0) + (b.priceOut || 0);
  if (pa > 0 && pb > 0) {
    var ratio = Math.max(pa, pb) / Math.min(pa, pb);
    if (ratio >= 1.25) {
      var cheap = pa < pb ? a : b, exp = pa < pb ? b : a;
      var cr = exp.priceIn / cheap.priceIn, crOut = exp.priceOut / cheap.priceOut;
      out.push({
        label: '价格差 ' + ratio.toFixed(1) + ' 倍',
        text: exp.name + ' 的输入价是 ' + cheap.name + ' 的 ' + cr.toFixed(1) + ' 倍，输出价 ' + crOut.toFixed(1) + ' 倍。' +
          '按 10K 输入 / 2K 输出算，单次 ' + cost(exp, 1, 10000, 2000) + ' vs ' + cost(cheap, 1, 10000, 2000) + '。' +
          '量大时这个差会被放大，量大且任务不难的话，' + cheap.name + ' 通常更划算。'
      });
    }
  }

  // ③ 响应速度 —— 实时场景的决定性因素
  var sa = a.dims.speed || 0, sb = b.dims.speed || 0;
  if (Math.abs(sa - sb) >= 1) {
    var fast = sa > sb ? a : b, slow = sa > sb ? b : a;
    out.push({
      label: '响应速度差 ' + Math.abs(sa - sb).toFixed(1) + ' 分',
      text: fast.name + ' 的响应速度分 ' + fast.dims.speed.toFixed(1) + '，' + slow.name + ' 是 ' + slow.dims.speed.toFixed(1) +
        '。客服、实时对话这类要等回答的场景，' + fast.name + ' 体验差别明显；批量跑则无所谓。'
    });
  }

  // ④ 上下文长度
  if (a.ctx !== b.ctx) {
    var longM = a.ctx > b.ctx ? a : b, shortM = a.ctx > b.ctx ? b : a;
    var times = shortM.ctx ? (longM.ctx / shortM.ctx).toFixed(1) : '—';
    out.push({
      label: '上下文 ' + ctxText(longM.ctx) + ' vs ' + ctxText(shortM.ctx),
      text: longM.name + ' 的上下文是 ' + longM.ctx.toLocaleString('en-US') + ' tokens，' + shortM.name + ' 是 ' +
        shortM.ctx.toLocaleString('en-US') + '（' + times + ' 倍）。长文档、整本书、整个代码库一次性塞进去的场景，' +
        longM.name + ' 不会中途截断。'
    });
  }

  // ⑤ 能力分差距明显的维度（差距 ≥ 0.8 才值得单独说，避免制造噪音）
  var strong = [];
  CMP_DIMS.forEach(function (d) {
    var va = a.dims[d.k] || 0, vb = b.dims[d.k] || 0;
    var gap = Math.abs(va - vb);
    if (gap >= 0.8) strong.push({ d: d, win: va > vb ? a : b, gap: gap });
  });
  strong.sort(function (x, y) { return y.gap - x.gap; });
  strong.slice(0, 3).forEach(function (s) {
    out.push({
      label: s.d.label + '：' + s.win.name + ' 高 ' + s.gap.toFixed(1) + ' 分',
      text: s.win.name + ' 的' + s.d.label + '是 ' + (s.win.dims[s.d.k] || 0).toFixed(1) +
        '，对方 ' + (s.win.id === a.id ? (b.dims[s.d.k] || 0) : (a.dims[s.d.k] || 0)).toFixed(1) +
        '。这是两者差距最明显的维度之一。'
    });
  });

  // ⑥ 私有化 / 合规
  if (a.open !== b.open) {
    var openM = a.open ? a : b, apiM = a.open ? b : a;
    out.push({
      label: '能不能私有化',
      text: openM.name + ' 是开放权重，可私有化部署（数据不出内网，但要自备 GPU）；' + apiM.name + ' 只能走官方 API，数据要出内网。合规要求高的场景只能选前者。'
    });
  }

  // ⑦ 国内直连
  if (a.country !== b.country) {
    var cn = a.country === 'CN' ? a : b, ov = a.country === 'CN' ? b : a;
    out.push({
      label: '国内能不能直连',
      text: cn.name + ' 国内直连可用，延迟低、发票结算方便；' + ov.name + ' 需要海外账号与信用卡，国内访问与结算都更麻烦。'
    });
  }

  return out;
}

function comparePage(p) {
  var a = modelById[p.a], b = modelById[p.b];
  if (!a || !b) return;
  var labels = { reasoning: '推理', coding: '代码', writing: '写作', chinese: '中文', longctx: '长文本', vision: '视觉', speed: '速度', value: '性价比', agent: 'Agent', math: '数学' };
  var rows = Object.keys(labels).map(function (k) {
    var av = (a.dims[k] || 0), bv = (b.dims[k] || 0);
    return '<div class="vs-row"><span>' + labels[k] + '</span>' +
      '<div class="vbar"><b style="width:' + (av * 10) + '%"></b><em>A ' + av.toFixed(1) + '</em></div>' +
      '<div class="vbar vb"><b style="width:' + (bv * 10) + '%"></b><em>B ' + bv.toFixed(1) + '</em></div></div>';
  }).join('');
  var sampleIn = 10000, sampleOut = 2000;
  var ca = cost(a, 1, sampleIn, sampleOut), cb = cost(b, 1, sampleIn, sampleOut);
  var scoreA = cap(a), scoreB = cap(b);
  var cheaper = (a.priceIn + a.priceOut) === (b.priceIn + b.priceOut) ? null : ((a.priceIn + a.priceOut) < (b.priceIn + b.priceOut) ? a : b);
  var codingWin = a.dims.coding === b.dims.coding ? null : (a.dims.coding > b.dims.coding ? a : b);
  var longWin = a.ctx === b.ctx ? null : (a.ctx > b.ctx ? a : b);
  var faq = [
    { q: a.name + ' 和 ' + b.name + ' 哪个便宜？', a: cheaper ? (cheaper.name + ' 更便宜：' + priceCell(cheaper) + '。单次 10K 输入 / 2K 输出约为 ' + (cheaper.id === a.id ? ca : cb) + '。') : ('两者价格接近：' + priceCell(a) + ' vs ' + priceCell(b) + '。') },
    { q: a.name + ' 和 ' + b.name + ' 哪个适合写代码？', a: codingWin ? (codingWin.name + ' 的代码能力分更高（' + codingWin.dims.coding.toFixed(1) + ' vs ' + (codingWin.id === a.id ? b.dims.coding : a.dims.coding).toFixed(1) + '），但复杂仓库仍建议先用小样本验证。') : '两者代码能力接近，建议按价格、上下文和工具调用支持来选。' },
    { q: a.name + ' 和 ' + b.name + ' 哪个上下文更长？', a: longWin ? (longWin.name + ' 更长：' + ctxText(longWin.ctx) + '，适合整本书/整份合同。') : '两者上下文一致：' + ctxText(a.ctx) + '。' },
    { q: a.name + ' 和 ' + b.name + ' 能私有化吗？', a: (a.open || b.open) ? ('开源/可私有化：' + [a, b].filter(x => x.open).map(x => x.name).join('、') + '；另一个是 API 调用。') : '两者目前都按 API 调用，不能直接私有化。' }
  ];
  var related = PAIR_LIST.filter(function (x) {
    return x.slug !== p.slug && (x.a === p.a || x.b === p.a || x.a === p.b || x.b === p.b);
  }).slice(0, 6);
  /* 差异化结论（12-11 新增）
     原来 766 个页面的「怎么选」都是同样 4 条（预算/写代码/长文档/合规），
     搜索引擎看不出页面之间的差异，用户也拿不到「这一对到底差在哪」。
     实测：头部旗舰十维分高度接近（Astra vs Fable 5.2 最大差距仅 0.4），
     真正有区分度的是模态支持 / 价格倍数 / 速度 / 上下文 / 私有化 / 境内直连。
     改成从真实数据差异自动生成，凑不出的差异宁可不写。 */
  var insights = compareInsights(a, b);
  var insightHtml = insights.length
    ? '<h2>这两款真正的差别</h2><ul class="list">' +
      insights.map(function (i) {
        return '<li><b>' + esc(i.label) + '：</b>' + esc(i.text) + '</li>';
      }).join('') + '</ul>'
    : '<h2>这两款真正的差别</h2><p class="muted">这两款在价格、上下文、模态支持与十维能力上高度接近，' +
      '差异主要在实际使用中才会暴露（响应速度、工具调用稳定性、批量任务的失败率）。' +
      '建议用你自己的真实任务各跑一次再定。</p>';

  /* FAQ 扩到最多 8 条：原来固定 4 条（便宜/代码/上下文/私有化），
     补上用户真会问的：模态支持、价格倍数、谁更快、国内直连、差距最大项 */
  var faqExtra = [];
  var ma2 = modalityList(a), mb2 = modalityList(b);
  var onlyA2 = ma2.filter(function (x) { return mb2.indexOf(x) < 0; });
  var onlyB2 = mb2.filter(function (x) { return ma2.indexOf(x) < 0; });
  if (onlyA2.length && onlyB2.length) {
    faqExtra.push({ q: a.name + ' 和 ' + b.name + ' 都支持看图吗？', a: '不一样：' + a.name + ' 支持' + onlyA2.join('、') + '，' + b.name + ' 支持' + onlyB2.join('、') + '。' });
  } else if (onlyA2.length) {
    faqExtra.push({ q: a.name + ' 能看图吗？' + b.name + ' 呢？', a: '只有 ' + a.name + ' 支持' + onlyA2.join('、') + '，' + b.name + ' 是纯文本模型。' });
  } else if (onlyB2.length) {
    faqExtra.push({ q: a.name + ' 能看图吗？' + b.name + ' 呢？', a: '只有 ' + b.name + ' 支持' + onlyB2.join('、') + '，' + a.name + ' 是纯文本模型。' });
  }
  var pa2 = (a.priceIn || 0) + (a.priceOut || 0);
  var pb2 = (b.priceIn || 0) + (b.priceOut || 0);
  if (pa2 > 0 && pb2 > 0 && Math.max(pa2, pb2) / Math.min(pa2, pb2) >= 1.25) {
    var ch2 = pa2 < pb2 ? a : b, ex2 = pa2 < pb2 ? b : a;
    faqExtra.push({ q: '两者价格差多少倍？', a: ex2.name + ' 大约是 ' + ch2.name + ' 的 ' + (Math.max(pa2, pb2) / Math.min(pa2, pb2)).toFixed(1) + ' 倍。单次 10K 输入 / 2K 输出：' + ch2.name + ' 约 ' + cost(ch2, 1, 10000, 2000) + '，' + ex2.name + ' 约 ' + cost(ex2, 1, 10000, 2000) + '。' });
  }
  var spd2 = Math.abs((a.dims.speed || 0) - (b.dims.speed || 0));
  if (spd2 >= 1) {
    var fst2 = (a.dims.speed || 0) > (b.dims.speed || 0) ? a : b;
    faqExtra.push({ q: '哪个响应更快？', a: fst2.name + ' 更快（响应速度分 ' + fst2.dims.speed.toFixed(1) + '）。实时对话、客服这类要等回答的场景差别明显，批量跑则无所谓。' });
  }
  if (a.country !== b.country) {
    var cn2 = a.country === 'CN' ? a : b, ov2 = a.country === 'CN' ? b : a;
    faqExtra.push({ q: '国内能直接用吗？', a: cn2.name + ' 国内直连可用；' + ov2.name + ' 需要海外账号与信用卡，国内访问和结算都更麻烦。' });
  }
  var stg2 = [];
  CMP_DIMS.forEach(function (d) {
    var va2 = a.dims[d.k] || 0, vb2 = b.dims[d.k] || 0;
    if (Math.abs(va2 - vb2) >= 0.8) stg2.push({ d: d, win: va2 > vb2 ? a : b, gap: Math.abs(va2 - vb2) });
  });
  stg2.sort(function (x, y) { return y.gap - x.gap; });
  if (stg2.length) {
    var s0 = stg2[0];
    faqExtra.push({
      q: '两者差距最大的是哪一项？',
      a: s0.d.label + '：' + s0.win.name + ' 高 ' + s0.gap.toFixed(1) + ' 分（' +
        s0.win.dims[s0.d.k].toFixed(1) + ' vs ' + (s0.win.id === a.id ? (b.dims[s0.d.k] || 0) : (a.dims[s0.d.k] || 0)).toFixed(1) + '）。' +
        (stg2.length > 1 ? '其次是' + stg2[1].d.label + '，差 ' + stg2[1].gap.toFixed(1) + ' 分。' : '')
    });
  }
  var allFaq = faq.concat(faqExtra);
  var body = '<p class="crumb"><a href="index.html">模型对比</a> / ' + esc(a.name) + ' vs ' + esc(b.name) + '</p>' +
    '<h1>' + esc(a.name) + ' vs ' + esc(b.name) + '</h1>' +
    '<p class="lead">' + esc(a.name) + ' 和 ' + esc(b.name) + ' 的价格、能力与适用场景对比。先看结论，再看细项。</p>' +
    '<div class="vs-head"><a class="vs-model" href="../model/' + esc(a.id) + '.html"><b>' + esc(a.name) + '</b><span>' + tier(a.tier) + ' · ' + esc(priceCell(a)) + '</span></a>' +
    '<span class="vs-mark">VS</span>' +
    '<a class="vs-model" href="../model/' + esc(b.id) + '.html"><b>' + esc(b.name) + '</b><span>' + tier(b.tier) + ' · ' + esc(priceCell(b)) + '</span></a></div>' +
    '<div class="verdict"><b>一句话结论</b><p>要「' + esc((a.bestFor || [a.desc])[0]) + '」优先看 <strong>' + esc(a.name) + '</strong>；要「' + esc((b.bestFor || [b.desc])[0]) + '」优先看 <strong>' + esc(b.name) + '</strong>。</p>' +
    '<p class="muted">能力分：' + scoreA.toFixed(2) + ' vs ' + scoreB.toFixed(2) + '（自研十维，不是官方 benchmark）。最终按你的预算、上下文和合规要求选。</p></div>' +
    '<h2>价格与规格</h2><table class="vs-table"><thead><tr><th></th><th>' + esc(a.name) + '</th><th>' + esc(b.name) + '</th></tr></thead><tbody>' +
    '<tr><th>等级</th><td>' + tier(a.tier) + '</td><td>' + tier(b.tier) + '</td></tr>' +
    '<tr><th>输入价</th><td>' + esc(priceCell(a)) + '</td><td>' + esc(priceCell(b)) + '</td></tr>' +
    '<tr><th>上下文</th><td>' + ctxText(a.ctx) + '</td><td>' + ctxText(b.ctx) + '</td></tr>' +
    '<tr><th>单次 10K / 2K</th><td>' + esc(ca) + '</td><td>' + esc(cb) + '</td></tr>' +
    '<tr><th>开源 / 私有化</th><td>' + (a.open ? '可私有化' : 'API') + '</td><td>' + (b.open ? '可私有化' : 'API') + '</td></tr>' +
    '</tbody></table>' +
    '<h2>十维能力对比</h2><div class="vs-dims">' + rows + '</div>' +
    '<div class="cols"><section><h2>' + esc(a.name) + ' 的优势</h2><ul class="list good">' + (a.strengths || []).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul><h2>适合</h2><div class="chips">' + chips(a.bestFor) + '</div></section>' +
    '<section><h2>' + esc(b.name) + ' 的优势</h2><ul class="list good">' + (b.strengths || []).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul><h2>适合</h2><div class="chips">' + chips(b.bestFor) + '</div></section></div>' +
    insightHtml +
    '<h2>常见问题</h2>' + allFaq.map(x => '<details><summary>' + esc(x.q) + '</summary><p>' + esc(x.a) + '</p></details>').join('') +
    '<h2>相关对比</h2><div class="cards">' + related.map(x => '<a class="card" href="' + esc(x.slug) + '.html"><b>' + esc(modelById[x.a].name) + ' vs ' + esc(modelById[x.b].name) + '</b><span>' + esc(priceCell(modelById[x.a])) + ' · ' + esc(priceCell(modelById[x.b])) + '</span></a>').join('') + '</div>' +
    '<p class="cta"><a class="btn" href="../index.html?model=' + encodeURIComponent(a.id) + '#models">打开 ' + esc(a.name) + ' 详情 →</a> <a class="btn" href="../index.html?model=' + encodeURIComponent(b.id) + '#models">打开 ' + esc(b.name) + ' 详情 →</a></p>';
  write('compare/' + p.slug + '.html', layout({
    title: a.name + ' vs ' + b.name + '：价格、能力与怎么选',
    desc: a.name + ' 和 ' + b.name + ' 的对比：' + priceCell(a) + ' vs ' + priceCell(b) + '，能力分 ' + scoreA.toFixed(1) + ' vs ' + scoreB.toFixed(1) + '。',
    path: '/compare/' + p.slug + '.html', rel: '../', body,
    jsonld: { '@context': 'https://schema.org', '@graph': [
      { '@type': 'FAQPage', mainEntity: allFaq.map(x => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })) },
      { '@type': 'Article', headline: a.name + ' vs ' + b.name + '：价格、能力与怎么选', description: a.desc + ' / ' + b.desc, about: [{ '@type': 'SoftwareApplication', name: a.name }, { '@type': 'SoftwareApplication', name: b.name }] }
    ] }
  }));
}
function compareIndex() {
  var body = '<h1>A vs B 模型对比（' + PAIR_LIST.length + '）</h1><p class="lead">按真实选型场景整理的成对对比：价格、十维能力、上下文、适用场景，最后给一句怎么选。</p><div class="cards">' +
    PAIR_LIST.map(function (p) {
      var a = modelById[p.a], b = modelById[p.b];
      return '<a class="card" href="' + esc(p.slug) + '.html"><b>' + esc(a.name) + ' vs ' + esc(b.name) + '</b><span>' + tier(a.tier) + ' · ' + esc(priceCell(a)) + ' / ' + esc(priceCell(b)) + '</span></a>';
    }).join('') + '</div>';
  write('compare/index.html', layout({
    title: 'A vs B 模型对比：价格、能力、怎么选',
    desc: PAIR_LIST.length + ' 组高频模型对比，按价格、能力、上下文和场景给出结论。',
    path: '/compare/', rel: '../', body,
    jsonld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'A vs B 模型对比' }
  }));
}
function indexPage(kind) {
  var body = '', title = '';
  if (kind === 'model') {
    title = '全部模型';
    body = '<h1>全部模型（' + MODELS.length + '）</h1><p class="lead">按等级分组。每个模型都有独立页：价格、十维能力、适用场景、优缺点和同级对比。</p>';
    [5, 4, 3, 2, 1].forEach(t => {
      var arr = MODELS.filter(m => m.tier === t);
      body += '<section><h2>' + tier(t) + '（' + arr.length + '）</h2><div class="cards">' + arr.map(m => '<a class="card" href="' + esc(m.id) + '.html"><b>' + esc(m.name) + '</b><span>' + esc(m.vendor) + ' · ' + esc(priceCell(m)) + '</span></a>').join('') + '</div></section>';
    });
  } else if (kind === 'task') {
    title = '任务大厅';
    body = '<h1>任务大厅（' + TASKS.length + '）</h1><p class="lead">每个任务都配好推荐模型、成本账和可直接用的提示词。</p><div class="cards">' +
      TASKS.map(t => '<a class="card" href="' + esc(t.id) + '.html"><b>' + esc(t.icon + ' ' + t.title) + '</b><span>' + esc(t.level) + ' · ' + esc(t.desc) + '</span></a>').join('') + '</div>';
  } else if (kind === 'solution') {
    title = '场景方案';
    body = '<h1>场景方案（' + SOLUTIONS.length + '）</h1><p class="lead">主模型 + 省钱替代 + 配套工具，每套都算单次成本。</p><div class="cards">' +
      SOLUTIONS.map(s => '<a class="card" href="' + esc(s.id) + '.html"><b>' + esc(s.icon + ' ' + s.title) + '</b><span>' + esc(s.level) + ' · ' + esc(s.pain) + '</span></a>').join('') + '</div>';
  } else {
    title = '提示词库';
    body = '<h1>提示词库（' + PROMPTS.length + ' 条）</h1><p class="lead">按场景分集合。每条都有角色、任务、约束和输出格式，替换 {{problem}} 即可用。</p><div class="cards">' +
      promptCats.map((c, i) => '<a class="card" href="' + catSlug(i) + '.html"><b>' + esc(c) + '</b><span>' + promptGroups[c].length + ' 条 · ' + esc([...new Set(promptGroups[c].flatMap(x => x.tags || []))].slice(0, 3).join(' / ')) + '</span></a>').join('') + '</div>';
  }
  write(kind + '/index.html', layout({ title: title + ' | 模选 ModelPick', desc: title + '：' + MODELS.length + ' 个模型、' + TASKS.length + ' 个任务、' + SOLUTIONS.length + ' 套方案、' + PROMPTS.length + ' 条提示词。', path: '/' + kind + '/', rel: '../', body }));
}

MODELS.forEach(modelPage);
TASKS.forEach(taskPage);
SOLUTIONS.forEach(solutionPage);
promptCats.forEach(promptCatPage);
['model', 'task', 'solution', 'prompt'].forEach(indexPage);
PAIR_LIST.forEach(comparePage);
compareIndex();

// main index canonical / OG / JSON-LD is handled separately.
// URL 形式统一用 /xxx/index.html（与实际生成的文件一一对应）。
// 之前这里写的是 /model/ 这种带尾斜杠的简写，
// 而 fix-lastmod.js 从磁盘收集时产出的是 /model/index.html，
// 两个脚本对同一页给出两种 URL —— sitemap 里就出现了重复条目。
var urls = [SITE + '/index.html', SITE + '/model/index.html', SITE + '/task/index.html', SITE + '/solution/index.html', SITE + '/prompt/index.html', SITE + '/compare/index.html'];
MODELS.forEach(m => urls.push(SITE + '/model/' + m.id + '.html'));
TASKS.forEach(t => urls.push(SITE + '/task/' + t.id + '.html'));
SOLUTIONS.forEach(s => urls.push(SITE + '/solution/' + s.id + '.html'));
promptCats.forEach((c, i) => urls.push(SITE + '/prompt/' + catSlug(i) + '.html'));
PAIR_LIST.forEach(p => urls.push(SITE + '/compare/' + p.slug + '.html'));
var sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls.map(u => '  <url><loc>' + esc(u) + '</loc><lastmod>' + TODAY + '</lastmod></url>').join('\n') + '\n</urlset>\n';
write('sitemap.xml', sitemap);
write('robots.txt', 'User-agent: *\nAllow: /\nSitemap: ' + SITE + '/sitemap.xml\n');

var notFound = '<h1>404</h1><p class="lead">这个页面不存在，或者已经被移动。</p><p class="cta"><a class="btn" href="index.html">回到选型首页 →</a></p><p class="muted">你可以从 <a href="model/index.html">模型库</a>、<a href="task/index.html">任务大厅</a>、<a href="prompt/index.html">提示词库</a> 重新找。</p>';
write('404.html', layout({ title: '页面不存在', desc: '页面不存在', path: '/404.html', rel: '', body: notFound }));

/* 首页数字同步：把真实规模写回 index.html。
   起因：首页首屏的四个数字（模型/算法/提示词/厂商）以前是手写死值，
   加了模型后忘了改，出现「页面写 125 个模型、库里其实 186 个」的自相矛盾；
   OG 描述也是手写的，容易和实际对不上。
   这里在每次构建时按真实数据改写，以后加模型只需跑构建，数字自动跟上。 */
function syncHomeStats() {
  const p = path.join(ROOT, 'index.html');
  if (!fs.existsSync(p)) return { changed: false };
  let html = fs.readFileSync(p, 'utf8');
  const before = html;
  const vendors = new Set(MODELS.map(m => m.vendor)).size;
  const l5 = MODELS.filter(m => m.tier === 5).length;
  // 首屏四个数字：初值只是 JS 未跑时的占位，必须与真实数据一致
  html = html.replace(/(<b id="heroModels">)\d+(<em>)/, '$1' + MODELS.length + '$2');
  html = html.replace(/(<b id="heroAlgos">)\d+(<em>)/, '$1' + ALGOS.length + '$2');
  html = html.replace(/(<b id="heroTasks">)\d+(<em>)/, '$1' + PROMPTS.length + '$2');
  // 页脚分栏索引里的「全部模型（N）」—— 同样容易漏改，一并同步
  html = html.replace(/(<span id="footModels">)[^<]*(<\/span>)/, '$1' + MODELS.length + '$2');
  html = html.replace(/(<b id="heroVendors">)\d+(<em>)/, '$1' + vendors + '$2');
  // OG / Twitter 描述里的模型数
  html = html.replace(/(\property="og:description" content="[^"]*?)(\d+) 个模型/, '$1' + MODELS.length + ' 个模型');
  html = html.replace(/(\name="twitter:description" content="[^"]*?)(\d+) 个模型/, '$1' + MODELS.length + ' 个模型');
  if (html !== before) { fs.writeFileSync(p, html, 'utf8'); return { changed: true, models: MODELS.length, vendors: vendors, l5: l5 }; }
  return { changed: false, models: MODELS.length, vendors: vendors, l5: l5 };
}
const homeStats = syncHomeStats();

/* ─────────────────────────────────────────────────────────────
   syncMethodologyStats() —— 把「评测方法与数据边界」页的写死数字改成自动同步
   起因（2026-12-10 核对时发现）：
     methodology/index.html 是手写静态页，build-pages.mjs 完全没碰它，
     所以每轮加模型它就悄悄过期一次 —— 和「首页写死数字」是同一个坑，
     只是这一页没被纳入 syncHomeStats()。
     实测线上显示：186 个模型 / L3=62 / L4=37 / L5=35 / 官方价 63(34%)
     实际应为：227 个模型 / L3=65 / L4=71 / L5=34 / 官方价 69(30%)
   做法：与 syncHomeStats 同一套机制，构建时按真实数据改写这几处。
   ───────────────────────────────────────────────────────────── */
function syncMethodologyStats() {
  const p = path.join(ROOT, 'methodology/index.html');
  if (!fs.existsSync(p)) return { changed: false };
  let html = fs.readFileSync(p, 'utf8');
  const before = html;

  const total = MODELS.length;
  const tierCount = t => MODELS.filter(m => m.tier === t).length;
  const l5 = tierCount(5);
  const l5Vendors = new Set(MODELS.filter(m => m.tier === 5).map(m => m.vendor)).size;

  // 价格口径分布（与「关于」页 app.js 的 confCount 同一套口径）
  const conf = { official: 0, ref: 0, est: 0 };
  MODELS.forEach(m => { if (conf[m.priceConf] != null) conf[m.priceConf]++; });
  const pct = k => total ? Math.round(conf[k] / total * 100) : 0;

  // 在线核验覆盖数（prices.json 里的条目数）
  let liveN = 0;
  try {
    const pj = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/js/data/prices.json'), 'utf8'));
    liveN = Object.keys((pj && pj.entries) || {}).length;
  } catch (e) { }
  const livePct = total ? Math.round(liveN / total * 100) : 0;

  /* 替换策略（12-10 踩坑记录）：
     这页的数字散落在正文里，没有 id 标记，只能靠正则定位。两处必须避免：
       ① 贪婪匹配 —— \`[\s\s]*?\` 配 \`<td>\` 容易串到别的行，
          所以档位/价格行一律用 \`[^<]*\`（不跨标签）并要求紧跟 \`</td>\`
       ② 日期重复拼接 —— \d+ 只匹配数字部分，
          日期要用完整 \d{4}-\d{2}-\d{2} 整体替换，
          否则 "2026-12-07" 会被写成 "2026-12-07-12-07"
     每条替换前先断言确实能匹配上，改不到就打印告警（防止静默失效）。 */
  function sub(re, repl, label) {
    if (!re.test(html)) { console.warn('[warn] methodology 未匹配：' + label); return; }
    html = html.replace(re, repl);
  }

  // ① 证据链「来源」行 —— 一次性替换整句里的 6 个数字
  sub(
    /(\d+) 个模型里，<b>(\d+) 个（\d+%）<\/b>有自动同步的官方价；(\d+) 个（\d+%）标官方价、(\d+) 个（\d+%）折算价、(\d+) 个（\d+%）推算价/,
    total + ' 个模型里，<b>' + liveN + ' 个（' + livePct + '%）</b>有自动同步的官方价；' +
    conf.official + ' 个（' + pct('official') + '%）标官方价、' +
    conf.ref + ' 个（' + pct('ref') + '%）折算价、' +
    conf.est + ' 个（' + pct('est') + '%）推算价',
    '来源行'
  );

  // ② 档位表 L1–L5 —— 每档独立定位，\`[^<]*\` 保证不跨标签
  [1, 2, 3, 4].forEach(function (t) {
    sub(
      new RegExp('(<tr><td>L' + t + '</td><td>[^<]*</td><td>)\\d+(</td></tr>)'),
      '$1' + tierCount(t) + '$2',
      '档位 L' + t
    );
  });
  sub(
    /(<tr><td>L5<\/td><td>[^<]*<\/td><td>)\d+（覆盖 \d+ 家厂商）(<\/td><\/tr>)/,
    '$1' + l5 + '（覆盖 ' + l5Vendors + ' 家厂商）$2',
    '档位 L5'
  );

  // ③ 价格口径表三行 —— 锚定行首 <tr><td>官方价</td>，中间用 [^<]* 逐格推进
  sub(/(<tr><td>官方价<\/td>[\s\S]*?<td>)\d+ 个（\d+%）(<\/td><\/tr>)/,
    '$1' + conf.official + ' 个（' + pct('official') + '%）$2', '价格口径·官方价');
  sub(/(<tr><td>折算价<\/td>[\s\S]*?<td>)\d+ 个（\d+%）(<\/td><\/tr>)/,
    '$1' + conf.ref + ' 个（' + pct('ref') + '%）$2', '价格口径·折算价');
  sub(/(<tr><td>推算价<\/td>[\s\S]*?<td>)\d+ 个（\d+%）(<\/td><\/tr>)/,
    '$1' + conf.est + ' 个（' + pct('est') + '%）$2', '价格口径·推算价');

  // ④ 价格口径段落里的两个数字
  //    原文：「（103 个，占 55%）」—— 括号是全角，个数与百分比都要跟着变
  //    另外「超过一半」这个说法依赖百分比：占比 < 50% 时要改成「接近一半」，
  //    否则会出现「超过一半…43%」这种自相矛盾的说法。
  var estLead = pct('est') >= 50 ? '超过一半' : (pct('est') >= 40 ? '接近一半' : '约四成');
  //    注意：lead 词会随占比变化（超过一半 / 接近一半 / 约四成），
  //    所以正则不能写死「超过一半」，要匹配任意前缀，否则第二次构建就匹配不上。
  var estLead = pct('est') >= 50 ? '超过一半' : (pct('est') >= 40 ? '接近一半' : '约四成');
  sub(/[^<>]{0,6}模型的价格是推算价<\/b>（(\d+) 个，占 (\d+)%）/,
    estLead + '模型的价格是推算价</b>（' + conf.est + ' 个，占 ' + pct('est') + '%）', '推算价段落');
  sub(/(只有 )\d+ 个模型（\d+%）/, '$1' + liveN + ' 个模型（' + livePct + '%）', '在线覆盖段落');

  // ⑤ 数据快照日期（与 models.js 的 MP_META.dataDate 对齐）—— 用完整日期整体替换
  const dataDate = (ctx.MP_META && ctx.MP_META.dataDate) || '';
  if (dataDate) {
    sub(/(方法版本 v[\d.]+ · 数据快照 )\d{4}-\d{2}-\d{2}/, '$1' + dataDate, '顶部快照日');
    sub(/(模型与能力数据快照 )\d{4}-\d{2}-\d{2}/, '$1' + dataDate, '证据链快照日');
    sub(/(数据版本：)\d{4}-\d{2}-\d{2}/, '$1' + dataDate, '数据版本');
  }

  // ⑥ 页脚「最后更新」
  const today = new Date().toISOString().slice(0, 10);
  sub(/(最后更新：)\d{4}-\d{2}-\d{2}/, '$1' + today, '页脚最后更新');


  if (html !== before) { fs.writeFileSync(p, html, 'utf8'); return { changed: true }; }
  return { changed: false };
}
const methodStats = syncMethodologyStats();

console.log(JSON.stringify({
  models: MODELS.length, tasks: TASKS.length, solutions: SOLUTIONS.length,
  prompts: PROMPTS.length, promptCats: promptCats.length, urls: urls.length,
  homeStatsSynced: homeStats.changed,
  methodologySynced: methodStats.changed
}, null, 2));
