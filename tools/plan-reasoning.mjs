#!/usr/bin/env node
/**
 * 生成 L5 reasoning 的重新分布方案（先出方案，不直接改文件）。
 *
 * 依据：04-文档/十维评分校准报告.md
 *   · AA 智力指数与站内 reasoning 的排序一致性 ρ=0.851（站内可信）
 *   · 但 L5 的 reasoning 极差只有 1.2（挤在 8.8-10），顶段没有区分度
 *   · 这是「推荐不准」的根因：引擎的相对打分在顶段分不开
 *
 * 做法：只动 L5（34 个），按「AA 指数 + 既有口碑」重新分布到 7.8-10.0。
 *       AA 榜没有的模型，按「厂商内相对位置 + 现有分数」插值。
 */
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'datasets');

function loadSiteModels() {
  const dir = path.join(ROOT, 'assets', 'js', 'data');
  const out = [];
  for (const f of fs.readdirSync(dir).filter((x) => /^models.*\.js$/.test(x))) {
    const sb = { window: {} };
    try {
      vm.createContext(sb);
      vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), sb, { timeout: 10000 });
    } catch { continue; }
    for (const k of Object.keys(sb.window)) {
      const v = sb.window[k];
      if (Array.isArray(v)) v.forEach((x) => { if (x && x.id) out.push(Object.assign({}, x, { _file: f })); });
    }
  }
  return out;
}

function norm(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}
function vendorOf(n0) {
  const n = n0.toLowerCase();
  if (/claude|fable|opus|sonnet|haiku/.test(n)) return 'Anthropic';
  if (/gpt|astra|sol /.test(n)) return 'OpenAI';
  if (/gemini|neon|carbon|hydrogen|argon/.test(n)) return 'Google';
  if (/deepseek/.test(n)) return 'DeepSeek';
  if (/kimi|moonshot/.test(n)) return '月之暗面';
  if (/glm/.test(n)) return '智谱 AI';
  if (/qwen/.test(n)) return '阿里云百炼';
  if (/grok/.test(n)) return 'xAI';
  if (/mistral|magistral|devstral/.test(n)) return 'Mistral';
  if (/llama|muse/.test(n)) return 'Meta';
  return '';
}
function exactMatch(aaName, pool) {
  const base = aaName.replace(/\s*\(.*$/, '').trim().replace(/\s+(Max|Xhigh|High|Medium|Low)$/i, '').trim();
  const t = norm(base);
  for (const m of pool) if (norm(m.name) === t || norm(m.id) === t) return m;
  const c = t.replace(/-/g, '');
  for (const m of pool) if (norm(m.name).replace(/-/g, '') === c) return m;
  return null;
}

const rankings = JSON.parse(fs.readFileSync(path.join(DATA, 'raw', 'openrouter-rankings-traffic.json'), 'utf8'));
const AA = rankings.artificial_analysis_intelligence_index.rows;
const models = loadSiteModels();

// ---- 1. 建立 AA 指数 → 站内模型 的映射 ----
const aaMap = new Map();
for (const row of AA) {
  const v = vendorOf(row.model);
  if (!v) continue;
  const m = exactMatch(row.model, models.filter((x) => x.vendor === v));
  if (m) aaMap.set(m.id, row.index);
}

const l5 = models.filter((m) => m.tier === 5);
console.log(`L5 模型 ${l5.length} 个，其中有 AA 指数的 ${aaMap.size} 个\n`);

// ---- 2. 给没有 AA 的模型定「参考分」----
// 规则：同厂商内有 AA 的模型 → 按厂商内位置插值；
//       厂商完全没有 AA 数据 → 用现有 reasoning 排位，在全体 L5 里取对应分位
const byVendor = {};
l5.forEach((m) => { (byVendor[m.vendor] = byVendor[m.vendor] || []).push(m); });

// 全体 L5 的现有 reasoning 排序 → 用来给「无 AA 无同厂参照」的模型定分位
const existingSorted = [...l5].sort((a, b) => (b.dims?.reasoning ?? 0) - (a.dims?.reasoning ?? 0));
const existingRank = new Map(existingSorted.map((m, i) => [m.id, i]));

const refScore = new Map();
for (const m of l5) {
  if (aaMap.has(m.id)) { refScore.set(m.id, aaMap.get(m.id)); continue; }
  const sameVendor = (byVendor[m.vendor] || []).filter((x) => aaMap.has(x.id));
  if (sameVendor.length) {
    // 同厂有 AA 的模型 → 按该厂 reasoning 相对位置插值
    const pool = [...sameVendor].sort((a, b) => (b.dims?.reasoning ?? 0) - (a.dims?.reasoning ?? 0));
    const myIdx = (byVendor[m.vendor] || [])
      .sort((a, b) => (b.dims?.reasoning ?? 0) - (a.dims?.reasoning ?? 0))
      .findIndex((x) => x.id === m.id);
    const lo = pool[Math.max(0, Math.min(pool.length - 1, myIdx - 1))];
    const hi = pool[Math.max(0, Math.min(pool.length - 1, myIdx))];
    const r = (m.dims?.reasoning ?? 0);
    const span = (hi.dims?.reasoning ?? 0) - (lo.dims?.reasoning ?? 0);
    const frac = Math.max(0, Math.min(1, (r - (lo.dims?.reasoning ?? 0)) / (span || 1)));
    refScore.set(m.id, (lo ? aaMap.get(lo.id) : 55) + frac * ((hi ? aaMap.get(hi.id) : 65) - (lo ? aaMap.get(lo.id) : 55)));
  } else {
    // 厂商无 AA → 用全体 L5 的分位，映射到 AA 指数区间
    const idx = existingRank.get(m.id);
    const frac = 1 - idx / Math.max(1, l5.length - 1);   // 1 = 最高
    refScore.set(m.id, 55 + frac * 10);
  }
}

// ---- 3. AA 指数 → 目标 reasoning（拉开到 7.8-10.0）----
const TARGET_TOP = 10.0, TARGET_BOTTOM = 7.8;
const idxs = [...refScore.values()];
const aaMin = Math.min(...idxs), aaMax = Math.max(...idxs);

const suggestion = [];
for (const m of l5) {
  const ref = refScore.get(m.id);
  const t = (ref - aaMin) / (aaMax - aaMin || 1);      // 0..1
  const target = +(TARGET_BOTTOM + t * (TARGET_TOP - TARGET_BOTTOM)).toFixed(1);
  const cur = m.dims?.reasoning ?? 0;
  suggestion.push({
    id: m.id, name: m.name, vendor: m.vendor, file: m._file,
    aa_ref: +ref.toFixed(1), has_aa: aaMap.has(m.id),
    current: cur, target,
    delta: +(target - cur).toFixed(1),
  });
}

suggestion.sort((a, b) => b.target - a.target);

console.log('模型'.padEnd(30) + '厂商'.padEnd(14) + 'AA参照  现有  建议  变化');
console.log('-'.repeat(80));
for (const s of suggestion) {
  const mark = s.has_aa ? ' ' : '~';
  console.log(
    mark + s.name.padEnd(29) +
    s.vendor.padEnd(14) +
    String(s.aa_ref).padStart(5) + '  ' +
    String(s.current).padStart(4) + '  ' +
    String(s.target).padStart(4) + '  ' +
    (s.delta > 0 ? '+' : '') + s.delta
  );
}
console.log('\n（~ = 没有直接 AA 数据，按同厂/全体分位插值）');

const curRange = Math.max(...suggestion.map((s) => s.current)) - Math.min(...suggestion.map((s) => s.current));
const newRange = Math.max(...suggestion.map((s) => s.target)) - Math.min(...suggestion.map((s) => s.target));
console.log(`\n极差：现有 ${curRange.toFixed(1)} → 建议 ${newRange.toFixed(1)}（${(newRange / curRange).toFixed(1)} 倍）`);

const outPath = path.join(DATA, 'datasets', 'dims-calibration.json');
fs.writeFileSync(outPath, JSON.stringify({
  _meta: {
    generated_at: new Date().toISOString(),
    source: 'Artificial Analysis 智力指数（经 OpenRouter 转发）+ 站内现有 dims',
    method: '只调整 L5 的 reasoning；AA 指数线性映射到 7.8-10.0；无 AA 的按同厂/全体分位插值',
    note: '先出方案供人工确认，确认后再改 models*.js',
  },
  l5_reasoning_suggestion: suggestion,
}, null, 2));
console.log(`\n→ 已写入 ${path.relative(ROOT, outPath)}`);
