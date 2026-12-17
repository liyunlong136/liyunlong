#!/usr/bin/env node
/**
 * coding / speed / value 三个维度的校准方案生成器。
 *
 * 依据（都在 datasets/ 里）：
 *   · coding  → OpenRouter 的 Implementation 任务花费份额
 *                （Claude Opus 5.5 18.7% / Kimi K3.1 Pro 12.4% / Gemini 4 Neon 10.9% …）
 *   · speed   → OpenRouter 速度榜（真实 tok/s），但跨 provider 不可比
 *   · value   → 价格 × AA 智力指数（性价比）
 *
 * 只动 L5（34 个），L1-L4 不动 —— 它们区分度本来就够。
 *
 * 用法：
 *   node tools/plan-dims-2.mjs            # 只出方案
 *   node tools/plan-dims-2.mjs --apply    # 出方案并直接改
 */
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'datasets');
const APPLY = process.argv.includes('--apply');

// ---------- 载入站内模型 ----------
const dir = path.join(ROOT, 'assets', 'js', 'data');
const sb = { window: {} };
const ctx = vm.createContext(sb);
for (const f of fs.readdirSync(dir).filter((x) => /^models.*\.js$/.test(x))) {
  try { vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { timeout: 10000 }); } catch { }
}
const win = sb.window;
const models = [];
const seen = new Set();
for (const k of ['MP_MODELS', 'MP_MODELS_EXTRA', 'MP_MODELS_GLOBAL2', 'MP_MODELS_GLOBAL3',
  'MP_MODELS_GLOBAL4', 'MP_MODELS_GLOBAL5', 'MP_MODELS_GLOBAL6']) {
  const v = win[k];
  if (!Array.isArray(v)) continue;
  for (const m of v) if (m && m.id && !seen.has(m.id)) { seen.add(m.id); models.push(m); }
}

// ---------- 载入公开数据 ----------
const rankings = JSON.parse(fs.readFileSync(path.join(DATA, 'raw', 'openrouter-rankings-traffic.json'), 'utf8'));
const AA = rankings.artificial_analysis_intelligence_index.rows;
const FAST = rankings.fastest_models.rows;
const IMPL = rankings.implementation_task_leaders.rows;

// ---------- 匹配 ----------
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
  if (/command/.test(n)) return 'Cohere';
  if (/nemotron/.test(n)) return 'NVIDIA';
  if (/reflection/.test(n)) return 'Reflection AI';
  if (/k2|moonshot/.test(n)) return '月之暗面';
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

const l5 = models.filter((m) => m.tier === 5);
const byVendor = {};
l5.forEach((m) => { (byVendor[m.vendor] = byVendor[m.vendor] || []).push(m); });

// ================= ① coding：Implementation 任务花费份额 =================
console.log('========== ① coding 维度：Implementation 任务花费份额 ==========');
console.log('（这是真实世界里「写代码」这件事，钱花在谁身上）\n');

const implMatched = [];
for (const row of IMPL) {
  const v = vendorOf(row.model);
  if (!v) { console.log(`  ? 厂商不明: ${row.model}`); continue; }
  const m = exactMatch(row.model, models.filter((x) => x.vendor === v));
  if (m) {
    implMatched.push({ ...row, site: m });
    console.log(`  ✓ ${row.model.padEnd(28)} 份额 ${String(row.share_pct + '%').padStart(6)} → ${m.name}  站内 coding=${m.dims?.coding}`);
  } else {
    console.log(`  ✗ ${row.model.padEnd(28)} 份额 ${String(row.share_pct + '%').padStart(6)} → 站内无对应`);
  }
}
console.log(`\n  可对应: ${implMatched.length} / ${IMPL.length}`);

// Implementation 榜只有 10 个，但含多档模型 —— 把它当作「厂商内相对位置」
// 站内同厂商的模型按 coding 现有分排序，插值出该厂其他模型的参考分
const implByVendor = {};
for (const r of implMatched) {
  (implByVendor[r.site.vendor] = implByVendor[r.site.vendor] || []).push(r);
}

console.log('\n========== ② coding 方案（L5）==========');
console.log('模型'.padEnd(30) + '现有  建议  变化   依据');
console.log('-'.repeat(78));

const codingPlan = [];
for (const m of l5) {
  const pool = (byVendor[m.vendor] || []).slice().sort((a, b) => (b.dims?.coding ?? 0) - (a.dims?.coding ?? 0));
  const myIdx = pool.findIndex((x) => x.id === m.id);
  const refs = implByVendor[m.vendor];
  let ref = null, basis = '';

  if (refs && refs.length) {
    // 同厂有 Implementation 数据 → 按厂内位置插值
    const sorted = refs.slice().sort((a, b) => b.share_pct - a.share_pct);
    const lo = sorted[Math.max(0, Math.min(sorted.length - 1, myIdx - 1))];
    const hi = sorted[Math.max(0, Math.min(sorted.length - 1, myIdx))];
    const sLo = lo.share_pct, sHi = hi.share_pct;
    const cLo = lo.site.dims?.coding ?? 8, cHi = hi.site.dims?.coding ?? 8;
    const span = cHi - cLo;
    const frac = Math.max(0, Math.min(1, span ? ((m.dims?.coding ?? 0) - cLo) / span : 0.5));
    ref = sLo + frac * (sHi - sLo);
    basis = `同厂 Implementation 插值(${lo.site.name} ${sLo}% ↔ ${hi.site.name} ${sHi}%)`;
  } else {
    // 无同厂数据 → 用全体 L5 的 coding 分位，映射到 Implementation 份额区间
    const allSorted = l5.slice().sort((a, b) => (b.dims?.coding ?? 0) - (a.dims?.coding ?? 0));
    const idx = allSorted.findIndex((x) => x.id === m.id);
    const maxShare = IMPL[0].share_pct, minShare = IMPL[IMPL.length - 1].share_pct;
    const frac = 1 - idx / Math.max(1, l5.length - 1);
    ref = minShare + frac * (maxShare - minShare);
    basis = '全体 L5 分位插值';
  }
  codingPlan.push({ id: m.id, name: m.name, vendor: m.vendor, current: m.dims?.coding ?? 0, ref: +ref.toFixed(1), basis });
}

// 把份额映射成 0-10 档（份额 2.7%~18.7% → 6.8~9.8）
const refs = codingPlan.map((p) => p.ref);
const rMin = Math.min(...refs), rMax = Math.max(...refs);
console.log();
for (const p of codingPlan.sort((a, b) => b.ref - a.ref)) {
  const target = +(6.8 + ((p.ref - rMin) / (rMax - rMin || 1)) * 3.0).toFixed(1);
  p.target = target;
  p.delta = +(target - p.current).toFixed(1);
  console.log(
    p.name.padEnd(30) +
    String(p.current).padStart(4) + '  ' +
    String(target).padStart(4) + '  ' +
    ((p.delta > 0 ? '+' : '') + p.delta).padStart(5) + '   ' + p.basis
  );
}
const cRange0 = Math.max(...codingPlan.map((p) => p.current)) - Math.min(...codingPlan.map((p) => p.current));
const cRange1 = Math.max(...codingPlan.map((p) => p.target)) - Math.min(...codingPlan.map((p) => p.target));
console.log(`\n  coding 极差：${cRange0.toFixed(1)} → ${cRange1.toFixed(1)}`);

// ================= ③ speed：速度榜 =================
console.log('\n========== ③ speed 维度：OpenRouter 速度榜 ==========');
console.log('⚠️ 跨 provider 不可比（Cerebras 的 847 tok/s 是专用硬件），只做同 provider 内参考\n');
const fastMatched = [];
for (const row of FAST) {
  const m = exactMatch(row.model, models);
  if (m) {
    fastMatched.push({ ...row, site: m });
    console.log(`  ✓ ${row.model.padEnd(28)} ${String(row.tok_per_s).padStart(4)} tok/s (${row.provider}) → ${m.name}  站内 speed=${m.dims?.speed}`);
  } else {
    console.log(`  ✗ ${row.model.padEnd(28)} ${String(row.tok_per_s).padStart(4)} tok/s (${row.provider}) → 站内无对应`);
  }
}
console.log(`\n  可对应: ${fastMatched.length} / ${FAST.length}`);

// ================= ④ value：价格 × 智力指数 =================
console.log('\n========== ④ value 维度：性价比（价格 × 智力指数）==========');
const aaMap = new Map();
for (const row of AA) {
  const v = vendorOf(row.model);
  if (!v) continue;
  const m = exactMatch(row.model, models.filter((x) => x.vendor === v));
  if (m) aaMap.set(m.id, row.index);
}
const l5v = l5.filter((m) => aaMap.has(m.id)).map((m) => ({
  ...m, aa: aaMap.get(m.id),
  // 性价比 = 智力 / 输入价（每元买到多少智力）
  ratio: aaMap.get(m.id) / Math.max(0.01, m.priceIn || 999),
}));
console.log('模型'.padEnd(30) + '智力  ¥/M   智力每元  站内value');
console.log('-'.repeat(66));
for (const m of l5v.sort((a, b) => b.ratio - a.ratio)) {
  console.log(
    m.name.padEnd(30) + String(m.aa).padStart(4) + '  ' +
    String(m.priceIn).padStart(5) + '  ' +
    m.ratio.toFixed(2).padStart(8) + '   ' + (m.dims?.value ?? '-')
  );
}
console.log('\n  ⚠️ 只有 ' + l5v.length + ' 个 L5 有 AA 指数，比价覆盖不足 ——');
console.log('     value 维度只能局部校准，其余靠「价格与智力同向」的经验规则。');

// ---------- 应用（可选）----------
if (APPLY) {
  console.log('\n========== 应用 coding 建议 ==========');
  const files = [...new Set(codingPlan.map((p) => {
    const f = fs.readdirSync(dir).find((x) => /^models.*\.js$/.test(x) &&
      fs.readFileSync(path.join(dir, x), 'utf8').includes(`id: '${p.id}'`));
    return f;
  }))];
  let n = 0;
  for (const f of files) {
    if (!f) continue;
    const p = path.join(dir, f);
    let src = fs.readFileSync(p, 'utf8');
    for (const s of codingPlan) {
      const idEsc = s.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(id:\\s*'${idEsc}'[\\s\\S]{0,1200}?dims:\\s*\\{[^}]*?coding:\\s*)([0-9.]+)`, 'm');
      const m = src.match(re);
      if (!m) continue;
      if (Math.abs(Number(m[2]) - s.target) < 0.05) continue;
      src = src.replace(re, `$1${s.target}`);
      n++;
      console.log(`  ${s.name.padEnd(28)} coding ${m[2]} → ${s.target}`);
    }
    fs.writeFileSync(p, src, 'utf8');
  }
  console.log(`\n  共改 ${n} 个`);
} else {
  console.log('\n（加 --apply 可直接应用 coding 建议）');
}

// ---------- 输出 JSON ----------
fs.writeFileSync(path.join(DATA, 'datasets', 'dims-calibration-2.json'), JSON.stringify({
  _meta: {
    generated_at: new Date().toISOString(),
    note: 'coding/speed/value 的校准方案。只动 L5。coding 依据 Implementation 任务花费份额。',
  },
  coding_plan: codingPlan,
  speed_matches: fastMatched.map((f) => ({ id: f.site.id, name: f.site.name, tok_per_s: f.tok_per_s, provider: f.provider, site_speed: f.site.dims?.speed ?? null })),
  value_by_intelligence: l5v.map((m) => ({ id: m.id, name: m.name, aa: m.aa, price_in: m.priceIn, intelligence_per_cny: +m.ratio.toFixed(2), site_value: m.dims?.value ?? null })),
}, null, 2));
console.log('\n→ 已写入 datasets/datasets/dims-calibration-2.json');
