#!/usr/bin/env node
/**
 * 十维 dims 校准：把公开的客观数据映射到站内的人工评分上。
 *
 * 背景（为什么要做）：
 *   站内 227 个模型的十维分是人工设定的，只有 34 个 L5 复核过。
 *   用户最早反馈的「推荐不准」就是这个造成的 ——
 *   引擎按 dims 排序，dims 偏了就推荐偏。
 *
 * 用到的公开数据（都在 datasets/ 里）：
 *   ① Artificial Analysis 智力指数（客观综合能力）
 *   ② OpenRouter 速度榜（真实 tok/s + 价格）
 *   ③ OpenRouter 市场��额（真实请求份额 = 真实使用量）
 *   ④ OpenRouter 任务花费分布（各任务的真实需求占比）
 *
 * 产出：
 *   - 输出每条数据的覆盖情况（能对上多少个站内模型）
 *   - 对能对上的模型，指出 dims 与客观数据明显冲突的地方
 *   - 给出建议值（人工确认后再改）
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'datasets');

// ---------- 读站内模型 ----------
function loadSiteModels() {
  const dir = path.join(ROOT, 'assets', 'js', 'data');
  const models = [];
  for (const f of fs.readdirSync(dir).filter((x) => /^models.*\.js$/.test(x))) {
    const sandbox = { window: {} };
    try {
      vm.createContext(sandbox);
      vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), sandbox, { timeout: 10000 });
    } catch { continue; }
    for (const k of Object.keys(sandbox.window)) {
      const v = sandbox.window[k];
      if (Array.isArray(v)) v.forEach((x) => x && x.id && models.push(x));
    }
  }
  return models;
}

// ---------- 读公开数据 ----------
const rankings = JSON.parse(fs.readFileSync(path.join(DATA, 'raw', 'openrouter-rankings-traffic.json'), 'utf8'));
const prices = JSON.parse(fs.readFileSync(path.join(DATA, 'datasets', 'prices-merged.json'), 'utf8'));

const AA = rankings.artificial_analysis_intelligence_index.rows;      // 智力指数
const FAST = rankings.fastest_models.rows;                            // 速度
const SHARE = rankings.market_share_by_author.rows;                    // 厂商份额
const TASKSPEND = rankings.task_spend_distribution.rows;                // 任务花费

// ---------- 名称匹配 ----------
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/^(openai|anthropic|google|azure|x-ai|meta-llama|mistralai|deepseek|qwen|together_ai|fireworks_ai|bedrock|vertex_ai|palm|cohere|perplexity|nvidia|nous|moonshotai|z-ai|minimax|tencent|baidu|alibaba)\//, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * 严格匹配：AA 的模型名（含版本号）→ 站内模型。
 *
 * ⚠️ 踩过的坑：用「包含若干词」打分会匹配到错误版本 ——
 *    "Claude Opus 5.5" 会匹配到 "Claude Opus 4.5"（因为 opus+5 都命中）。
 *    所以这里必须按「型号名 + 版本号」整体比对，
 *    匹配不上就明确报「站内没有」，不做模糊猜测。
 */
function exactMatch(aaName, pool) {
  // AA 名形如 "Claude Opus 5.5 (Max, Default Fallback)" → 取括号前的型号名
  const raw = aaName.replace(/\s*\(.*$/, '').trim();
  // 去掉后缀 " Max" / " Xhigh" / " High" 等推理档位标记
  const base = raw.replace(/\s+(Max|Xhigh|High|Medium|Low)$/i, '').trim();

  const target = norm(base);
  // 1) 完全相等（归一化后）
  for (const m of pool) {
    if (norm(m.name) === target || norm(m.id) === target) return m;
  }
  // 2) 型号名相等（忽略中间的空格/连字符差异）
  const compact = target.replace(/-/g, '');
  for (const m of pool) {
    if (norm(m.name).replace(/-/g, '') === compact) return m;
  }
  // 3) 版本号必须一致：站内名里含同样的版本号才认
  const ver = (base.match(/(\d+(?:\.\d+)*)/) || [])[1];
  if (ver) {
    for (const m of pool) {
      const nm = norm(m.name);
      if (nm.includes(norm(base).split('-')[0]) && nm.includes(ver.replace(/\./g, '-')) &&
          nm.includes(ver.split('.')[0])) {
        // 版本号必须整体匹配（避免 5.5 命中 4.5）
        const mver = (m.name.match(/(\d+(?:\.\d+)*)/) || [])[1];
        if (mver === ver) return m;
      }
    }
  }
  return null;
}

/** 从 AA 的模型名里认出厂商 */
function vendorOf(name) {
  const n = name.toLowerCase();
  if (n.includes('claude') || n.includes('fable') || n.includes('opus') || n.includes('sonnet') || n.includes('haiku')) return 'Anthropic';
  if (n.includes('gpt') || n.includes('astra') || n.includes('sol ')) return 'OpenAI';
  if (n.includes('gemini') || n.includes('neon') || n.includes('carbon')) return 'Google';
  if (n.includes('deepseek')) return 'DeepSeek';
  if (n.includes('kimi') || n.includes('moonshot')) return 'Moonshotai';
  if (n.includes('glm') || n.includes('z-ai')) return 'Z.ai';
  if (n.includes('qwen')) return 'Qwen';
  if (n.includes('grok')) return 'xAI';
  if (n.includes('mistral') || n.includes('magistral') || n.includes('devstral')) return 'Mistral';
  if (n.includes('llama') || n.includes('muse')) return 'Meta';
  if (n.includes('nemotron')) return 'NVIDIA';
  if (n.includes('command')) return 'Cohere';
  if (n.includes('sonar') || n.includes('perplexity')) return 'Perplexity';
  return '';
}

// ---------- 主流程 ----------
const models = loadSiteModels();
console.log(`站内模型: ${models.length}\n`);

const byVendor = {};
models.forEach((m) => { (byVendor[m.vendor] = byVendor[m.vendor] || []).push(m); });

// ① 智力指数 → 站内 reasoning / coding 的客观锚点
console.log('========== ① Artificial Analysis 智力指数 → 站内可对上吗 ==========');
const aaMatched = [];
for (const row of AA) {
  const v = vendorOf(row.model);
  if (!v) { console.log(`  ? 无法判断厂商: ${row.model}`); continue; }
  const pool = byVendor[v] || [];
  const best = exactMatch(row.model, pool);
  if (best) {
    aaMatched.push({ ...row, site: best, vendorMatched: v });
    console.log(`  ✓ ${row.model.padEnd(42)} AA=${row.index} → ${best.name} (${best.vendor}) 站内 reasoning=${best.dims?.reasoning} coding=${best.dims?.coding}`);
  } else {
    console.log(`  ✗ ${row.model.padEnd(42)} AA=${row.index} → 站内无对应（厂商 ${v} 有 ${pool.length} 个：${pool.slice(0, 4).map((m) => m.name).join(', ')}…）`);
  }
}

console.log(`\n  可对应: ${aaMatched.length} / ${AA.length}`);

// ② 智力指数 vs 站内 dims 的偏差
console.log('\n========== ② 智力指数 vs 站内 dims 偏差 ==========');
console.log('（AA 指数 55-65 分档 → 站内 reasoning 是 0-10 相对分）');
console.log('做法：把 AA 指数按模型排名映射成 0-10 档，再看站内 reasoning 差多少\n');
console.log('模型'.padEnd(34) + 'AA指数  AA→0-10档  站内reasoning  差值');
console.log('-'.repeat(70));
const aaSorted = [...aaMatched].sort((a, b) => b.index - a.index);
const n = aaSorted.length;
const diffs = [];
aaSorted.forEach((r, i) => {
  // AA 最高的映射到 9.5，最低映射到 6.5（顶端旗舰的合理区间）
  const mapped = n <= 1 ? 8 : 9.5 - (i / (n - 1)) * 3;
  const siteR = r.site.dims?.reasoning ?? 0;
  const d = siteR - mapped;
  diffs.push({ ...r, mapped: +mapped.toFixed(2), siteR, diff: +d.toFixed(2) });
  console.log(r.site.name.padEnd(34) + String(r.index).padStart(5) + '   ' + mapped.toFixed(2).padStart(8) + '   ' + String(siteR).padStart(10) + '  ' + (d > 0 ? '+' : '') + d.toFixed(2));
});

const bigDiff = diffs.filter((d) => Math.abs(d.diff) >= 1.0);
console.log(`\n  偏差 ≥1.0 档的: ${bigDiff.length} / ${diffs.length}`);
if (bigDiff.length) {
  console.log('  这些是「站内主观分与客观分明显不符」的，需要人工确认后调整：');
  bigDiff.forEach((d) => console.log(`    ${d.site.name.padEnd(30)} 站内 ${d.siteR} vs 建议 ${d.mapped}  (${d.diff > 0 ? '偏高' : '偏低'} ${Math.abs(d.diff)})`));
}

// ③ 速度榜 → 站内 speed 维度
console.log('\n========== ③ OpenRouter 速度榜 → 站内 speed 维度 ==========');
const fastMatched = [];
for (const row of FAST) {
  const best = exactMatch(row.model, models);
  if (best) {
    fastMatched.push({ ...row, site: best });
    console.log(`  ✓ ${row.model.padEnd(30)} ${String(row.tok_per_s).padStart(4)} tok/s  $${row.price_per_m}/M → ${best.name} 站内 speed=${best.dims?.speed}`);
  } else {
    console.log(`  ✗ ${row.model.padEnd(30)} ${String(row.tok_per_s).padStart(4)} tok/s → 站内无对应`);
  }
}
console.log(`\n  可对应: ${fastMatched.length} / ${FAST.length}`);

// ④ 厂商份额 → 站内覆盖检查
console.log('\n========== ④ 厂商真实份额 vs 站内模型池 ==========');
console.log('厂商'.padEnd(14) + '真实请求份额  站内模型数  站内 L5 数  覆盖判断');
console.log('-'.repeat(72));
const aaVendorMap = {
  'DeepSeek': 'DeepSeek', 'OpenAI': 'OpenAI', 'Google': 'Google', 'Z.ai': '智谱 AI',
  'Anthropic': 'Anthropic', 'Qwen': '阿里云百炼', 'Meta': 'Meta', 'Mistral': 'Mistral',
  'Moonshotai': '月之暗面',
};
for (const s of SHARE) {
  if (!s.author || s.author.includes('other')) continue;
  const siteVendor = aaVendorMap[s.author];
  const pool = siteVendor ? (byVendor[siteVendor] || []) : [];
  const l5 = pool.filter((m) => m.tier === 5).length;
  const judge = pool.length === 0 ? '✗ 站内无此厂商' : (l5 === 0 ? '△ 有模型但无 L5' : '✓ 有 L5');
  console.log(s.author.padEnd(14) + String(s.share_pct + '%').padStart(10) + String(pool.length).padStart(12) + String(l5).padStart(10) + '  ' + judge);
}

// ⑤ 任务花费 → 站内任务模板覆盖
console.log('\n========== ⑤ 任务真实花费 vs 站内任务模板 ==========');
console.log('OpenRouter 的 8 类任务 与 站内 10 个任务模板的对应情况：\n');
const templateMap = [
  { task: 'Software', note: '修 bug / 爬虫 / 小程序 → 站内有', covered: true },
  { task: 'Data', note: '数据处理类 → 站内缺', covered: false },
  { task: 'Information', note: '长文档/报告/合同 → 站内只有 1 个（财报）', covered: false },
  { task: 'Writing', note: '文案/文章 → 站内有（小红书）', covered: true },
  { task: 'Assistance', note: '日常助手 → 部分', covered: true },
  { task: 'Creative', note: '创意生成 → 部分', covered: true },
  { task: 'Media', note: '图像/视频 → 站内缺（但模型库有模态筛选）', covered: false },
  { task: 'Retrieval', note: '检索类 → 0.1%，可忽略', covered: true },
];
console.log('任务'.padEnd(14) + '花费占比'.padStart(8) + '  站内覆盖情况');
console.log('-'.repeat(64));
for (const t of templateMap) {
  const r = TASKSPEND.find((x) => x.task === t.task);
  console.log(t.task.padEnd(14) + String((r?.share_pct ?? 0) + '%').padStart(8) + '  ' + t.note);
}

// ---------- 输出 JSON 供后续应用 ----------
const out = {
  _meta: { generated_at: new Date().toISOString(), site_model_count: models.length },
  aa_intelligence: {
    matched: aaMatched.length, total: AA.length,
    rows: diffs.map((d) => ({
      id: d.site.id, name: d.site.name, vendor: d.site.vendor,
      aa_index: d.index, suggested_reasoning: d.mapped,
      site_reasoning: d.siteR, diff: d.diff,
      suggest_change: Math.abs(d.diff) >= 1.0,
    })),
  },
  speed: {
    matched: fastMatched.length, total: FAST.length,
    rows: fastMatched.map((f) => ({
      id: f.site.id, name: f.site.name, tok_per_s: f.tok_per_s,
      price_per_m_usd: f.price_per_m, provider: f.provider,
      site_speed: f.site.dims?.speed ?? null,
    })),
  },
  vendor_share: SHARE.filter((s) => s.author && !s.author.includes('other')).map((s) => ({
    author: s.author, share_pct: s.share_pct,
    site_vendor: aaVendorMap[s.author] || null,
    site_models: (byVendor[aaVendorMap[s.author]] || []).length,
    site_l5: (byVendor[aaVendorMap[s.author]] || []).filter((m) => m.tier === 5).length,
  })),
  task_spend: TASKSPEND,
};
const outPath = path.join(DATA, 'datasets', 'dims-calibration.json');
fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log(`\n→ 已写入 ${path.relative(ROOT, outPath)}`);
