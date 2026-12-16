#!/usr/bin/env node
/**
 * 反馈分流器：把收集到的反馈自动归类 + 排序 + 生成待办。
 *
 * 为什么是规则而不是模型：
 *   「反馈 → 该改哪个文件」这类映射是确定性的（价格不对 → models*.js，
 *   推荐不准 → engine.js），用模型反而会引入不确定性。
 *   需要模型的地方是「推荐不准」这一类的隐性信号，要等有行为数据再说。
 *
 * 用法：
 *   node tools/feedback-triage.mjs                        # 读本地导出的 CSV/JSON
 *   node tools/feedback-triage.mjs --file=反馈导出.csv      # 指定文件
 *   node tools/feedback-triage.mjs --from-db               # 直接查 PostgreSQL
 *
 * 输出：
 *   终端：按「紧急度 × 影响面」排序的待办清单
 *   docs/反馈待办.md：同样的内容，可提交进 git 跟踪
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

// ---------- 分流规则 ----------
// 每一类对应一个「该改哪里」—— 这是分流器最有价值的部分
const RULES = [
  {
    id: 'data-price',
    bucket: '数据',
    target: 'assets/js/data/models*.js',
    action: '改模型价格',
    // 提到具体模型 + 价格相关词
    re: /(价格|多少钱|收费|费用|贵了|便宜|定价|price|pricing|cost|多少钱一个|太贵)/i,
    needModel: true,
    priority: 3,
    hint: '先查 datasets/datasets/prices-merged.json 里该模型的多源核对结果，再定改哪个值',
  },
  {
    id: 'data-context',
    bucket: '数据',
    target: 'assets/js/data/models*.js',
    action: '改上下文/模态',
    re: /(上下文|context|token\s*(上限|限制)|能读多少|多少字|支持多少|图片|看图|视频|音频|模态)/i,
    needModel: true,
    priority: 3,
    hint: '对照 datasets/datasets/prices-merged.json 的 ctx_conflicts 列表',
  },
  {
    id: 'data-missing',
    bucket: '数据',
    target: 'assets/js/data/models*.js',
    action: '补录模型',
    re: /(没有|缺|没收录|不支持吗|有没有.*模型|漏了|加一下.*模型)/i,
    priority: 2,
    hint: '按 04-文档/新旗舰待补录清单.md 的模板补，注意要改 7 处注册',
  },
  {
    id: 'engine-accuracy',
    bucket: '引擎',
    target: 'assets/js/engine.js',
    action: '修推荐逻辑',
    re: /(推荐.*(不准|错|不对)|不推荐|推错|排错|选出来.*不行|为什么推荐|结果不对)/i,
    priority: 3,
    hint: '看该模型的 dims 是不是有问题；十维分只有 34 个 L5 复核过',
  },
  {
    id: 'engine-dims',
    bucket: '引擎',
    target: 'assets/js/data/models*.js (dims)',
    action: '校准能力分',
    re: /(能力|评分|打分|dims|不如|比.*差|水平)/i,
    needModel: true,
    priority: 2,
    hint: '可用 Artificial Analysis 智力指数校准（见 datasets/docs/采集报告.md）',
  },
  {
    id: 'content-prompt',
    bucket: '内容',
    target: 'assets/js/data/prompts-*.js',
    action: '补/改提示词',
    // 提示词相关要先于 ux 判定 —— 「提示词库里找不到」是内容问题不是交互问题
    re: /(提示词|prompt|模板|话术)/i,
    priority: 2,
    hint: '站内提示词 506 条在 assets/js/data/prompts-pack-1~5.js 与 prompts-extra.js',
  },
  {
    id: 'ux',
    bucket: '交互',
    target: 'index.html / assets/js/app.js',
    action: '改界面交互',
    re: /(找不到|加载|卡|闪|错位|按钮|点不动|返回|跳转|排版|手机|移动端|适配|入口|点了)/i,
    priority: 2,
    hint: '先复现：记下是哪个页面（feedback 里有 page 字段）',
  },
  {
    id: 'content',
    bucket: '内容',
    target: 'assets/js/data/*.js / 静态页',
    action: '改文案或补内容',
    re: /(说明|解释|看不懂|写得太|文案|提示词|模板|教程|怎么用)/i,
    priority: 1,
    hint: '静态页要改构建源（methodology/ 等手写页），改完跑 build-pages',
  },
  {
    id: 'feature',
    bucket: '功能',
    target: '待定',
    action: '加功能',
    re: /(希望能|建议加|能不能加|想要|如果有|支持.*就好了|加个)/i,
    priority: 1,
    hint: '先问：这是不是能靠改文案解决？功能要等有真实需求再排期',
  },
];

// ---------- 读数据 ----------
function parseArgs() {
  const args = process.argv.slice(2);
  const out = { file: null, fromDb: false };
  for (const a of args) {
    if (a.startsWith('--file=')) out.file = a.slice(7);
    else if (a === '--from-db') out.fromDb = true;
  }
  return out;
}

/** 从反馈文本里认出是哪个模型 */
function detectModel(text, modelList) {
  if (!modelList.length) return '';
  const t = text.toLowerCase();
  let best = { id: '', len: 0 };
  for (const m of modelList) {
    const aliases = [
      m.id,
      m.name,
      (m.name || '').replace(/[\s-]/g, ''),          // 去掉空格和连字符
      (m.vendor || ''),
    ].filter(Boolean).map((s) => String(s).toLowerCase());
    for (const a of aliases) {
      if (a.length >= 2 && t.includes(a) && a.length > best.len) best = { id: m.id, len: a.length };
    }
  }
  return best.id;
}

/** 载入站内模型清单（用于识别反馈里提到的模型） */
function loadSiteModels() {
  const dir = path.join(ROOT, 'assets', 'js', 'data');
  const models = [];
  if (!fs.existsSync(dir)) return models;
  for (const f of fs.readdirSync(dir).filter((x) => /^models.*\.js$/.test(x))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    // 粗提取 id / name / vendor，避免依赖 vm
    const re = /id:\s*'([^']+)'\s*,\s*name:\s*'([^']+)'(?:[^}]*?)vendor:\s*'([^']+)'/g;
    let m;
    while ((m = re.exec(src)) !== null) models.push({ id: m[1], name: m[2], vendor: m[3] });
  }
  return models;
}

/** 读 CSV（兼容引号包裹的逗号） */
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).filter((r) => r.some((x) => x.trim())).map((r) => {
    const o = {};
    head.forEach((h, i) => { o[h] = (r[i] || '').trim(); });
    return o;
  });
}

function loadFeedback(file) {
  const p = path.isAbsolute(file) ? file : path.join(ROOT, file);
  if (!fs.existsSync(p)) {
    console.error('找不到文件：' + p);
    process.exit(1);
  }
  const txt = fs.readFileSync(p, 'utf8');
  if (p.endsWith('.csv')) return parseCsv(txt);
  if (p.endsWith('.json')) {
    const d = JSON.parse(txt);
    return Array.isArray(d) ? d : (d.items || d.data || []);
  }
  if (p.endsWith('.jsonl')) {
    return txt.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  }
  console.error('不支持的文件类型（要 .csv / .json / .jsonl）：' + p);
  process.exit(1);
}

// ---------- 分流 ----------
function triage(feedbacks, modelList) {
  const buckets = {};
  const items = [];

  for (const fb of feedbacks) {
    const text = [fb.text, fb.type, fb.model].filter(Boolean).join(' ');
    const detected = fb.model || detectModel(text, modelList);

    // 命中所有规则
    const hits = RULES.filter((r) => {
      if (!r.re.test(text)) return false;
      if (r.needModel && !detected) return false;
      return true;
    });

    // 优先级最高的规则胜出（同优先级取先定义的）
    hits.sort((a, b) => b.priority - a.priority);
    const rule = hits[0];

    // 紧急度：低评分 + 有联系方式 + 提到具体模型 → 更紧急
    const rating = Number(fb.rating || 0);
    let urgency = 1;
    if (rating > 0 && rating <= 2) urgency += 2;
    if (fb.contact) urgency += 1;
    if (detected) urgency += 1;
    if (fb.type === '数据纠错') urgency += 1;

    const item = {
      id: fb.id || fb.id_ || '(no id)',
      created: fb.ts || fb.created_at || fb.createdAt || '',
      rating,
      contact: fb.contact || '',
      page: fb.page || '',
      model: detected,
      rule: rule ? rule.id : 'unclassified',
      bucket: rule ? rule.bucket : '待人工判断',
      target: rule ? rule.target : '待定',
      action: rule ? rule.action : '人工看',
      hint: rule ? rule.hint : '规则没命中，需要人工判断 —— 这类多了说明规则要补',
      urgency,
      text: (fb.text || '').slice(0, 300),
      feedbackType: fb.type || '',
    };
    items.push(item);
    buckets[item.bucket] = (buckets[item.bucket] || 0) + 1;
  }

  items.sort((a, b) => b.urgency - a.urgency || (b.rating || 0) - (a.rating || 0));
  return { items, buckets };
}

// ---------- 输出 ----------
function render(items, buckets) {
  const L = [];
  L.push('# 反馈待办清单');
  L.push('');
  L.push(`> 生成时间：${new Date().toLocaleString('zh-CN')}　·　共 ${items.length} 条`);
  L.push('');
  L.push('## 分桶统计');
  L.push('');
  L.push('| 归属 | 条数 | 该改哪里 |');
  L.push('| --- | ---: | --- |');
  const byBucket = {};
  for (const it of items) {
    if (!byBucket[it.bucket]) byBucket[it.bucket] = { n: 0, targets: new Set() };
    byBucket[it.bucket].n++;
    byBucket[it.bucket].targets.add(it.target);
  }
  for (const [b, v] of Object.entries(byBucket).sort((a, x) => x[1].n - a[1].n)) {
    L.push(`| ${b} | ${v.n} | ${[...v.targets].join('、')} |`);
  }
  L.push('');
  L.push('## 待办清单（按紧急度排序）');
  L.push('');
  for (const it of items) {
    const flags = [];
    if (it.rating > 0 && it.rating <= 2) flags.push(`低评分 ${it.rating}/5`);
    if (it.contact) flags.push('留了联系方式');
    if (it.model) flags.push(`模型 ${it.model}`);
    if (it.page) flags.push(`页面 ${it.page}`);
    L.push(`### [${it.bucket}] ${it.action}`);
    L.push('');
    L.push(`- **改哪里**：\`${it.target}\``);
    L.push(`- **紧急度**：${'★'.repeat(it.urgency)}${'☆'.repeat(Math.max(0, 5 - it.urgency))}${flags.length ? '　（' + flags.join('，') + '）' : ''}`);
    L.push(`- **怎么改**：${it.hint}`);
    L.push(`- **反馈原文**：${it.text.replace(/\n/g, ' ')}`);
    if (it.contact) L.push(`- **联系方式**：${it.contact}`);
    L.push(`- **时间**：${it.created}`);
    L.push('');
  }
  return L.join('\n');
}

function main() {
  const args = parseArgs();
  if (!args.file && !args.fromDb) {
    console.log('用法：node tools/feedback-triage.mjs --file=<导出文件>');
    console.log('     node tools/feedback-triage.mjs --from-db   （需要 DATABASE_URL）');
    console.log('');
    console.log('导出文件支持 .csv / .json / .jsonl，字段：id, ts/created_at, type, rating, text, contact, page, model');
    process.exit(0);
  }

  let feedbacks;
  if (args.fromDb) {
    console.error('--from-db 需要在服务器上运行（node tools/feedback-triage.mjs --from-db），本机暂不支持。');
    console.error('也可以在服务器上执行：docker exec -it mp-db psql -U modelpick -d modelpick -c "\\copy (SELECT * FROM feedback) TO STDOUT CSV HEADER" > 反馈导出.csv');
    process.exit(1);
  }

  feedbacks = loadFeedback(args.file);
  const modelList = loadSiteModels();
  const { items, buckets } = triage(feedbacks, modelList);

  const md = render(items, buckets);
  const out = path.join(ROOT, 'docs', '反馈待办.md');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, md, 'utf8');

  console.log(md);
  console.log('\n→ 已写入 ' + path.relative(ROOT, out));
  console.log(`  共 ${items.length} 条，分 ${Object.keys(buckets).length} 个桶`);
  const un = items.filter((i) => i.rule === 'unclassified').length;
  if (un) console.log(`  ⚠️ ${un} 条规则未命中，需要人工看（也是补规则的信号）`);
}

main();
