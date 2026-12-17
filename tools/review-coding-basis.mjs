#!/usr/bin/env node
/**
 * 复核：Implementation 任务花费份额能不能当 coding 能力的依据？
 *
 * 疑点：花费份额 = 份额高，可能是因为「这个模型贵」，而不是「它更会写代码」。
 *       如果按份额排序 = 按价格排序，那这个依据就是错的。
 *
 * 验证方法：看 Implementation 榜单里的模型，份额排名与价格排名是否高度一致。
 */
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'datasets');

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
  const v = win[k]; if (!Array.isArray(v)) continue;
  for (const m of v) if (m && m.id && !seen.has(m.id)) { seen.add(m.id); models.push(m); }
}
const byId = new Map(models.map((m) => [m.id, m]));

const rankings = JSON.parse(fs.readFileSync(path.join(DATA, 'raw', 'openrouter-rankings-traffic.json'), 'utf8'));
const IMPL = rankings.implementation_task_leaders.rows;

function norm(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}
function vendorOf(n0) {
  const n = n0.toLowerCase();
  if (/claude|fable|opus|sonnet|haiku/.test(n)) return 'Anthropic';
  if (/gpt|astra|sol /.test(n)) return 'OpenAI';
  if (/gemini|neon|carbon|hydrogen/.test(n)) return 'Google';
  if (/deepseek/.test(n)) return 'DeepSeek';
  if (/kimi|moonshot/.test(n)) return '月之暗面';
  if (/glm/.test(n)) return '智谱 AI';
  return '';
}
function exactMatch(aaName, pool) {
  const base = aaName.replace(/\s*\(.*$/, '').trim().replace(/\s+(Max|Xhigh|High)$/i, '').trim();
  const t = norm(base);
  for (const m of pool) if (norm(m.name) === t || norm(m.id) === t) return m;
  return null;
}

const rows = [];
for (const r of IMPL) {
  const v = vendorOf(r.model);
  if (!v) continue;
  const m = exactMatch(r.model, models.filter((x) => x.vendor === v));
  if (!m) continue;
  rows.push({
    name: m.name,
    share: r.share_pct,          // Implementation 任务里的花费份额
    priceIn: m.priceIn,
    priceOut: m.priceOut,
    siteCoding: m.dims?.coding,
    siteReasoning: m.dims?.reasoning,
  });
}

console.log('========== Implementation 榜：份额 vs 价格 vs 站内 coding ==========');
console.log('模型'.padEnd(24) + '份额'.padStart(7) + '¥/M'.padStart(8) + '  站内coding  站内reasoning');
console.log('-'.repeat(70));
rows.sort((a, b) => b.share - a.share).forEach((r) => {
  console.log(
    r.name.padEnd(24) +
    String(r.share + '%').padStart(7) +
    String(r.priceIn).padStart(8) + '  ' +
    String(r.siteCoding).padStart(9) +
    String(r.siteReasoning).padStart(13)
  );
});

// 相关性
function spearman(xs, ys) {
  const rank = (arr) => {
    const idx = arr.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const r = new Array(arr.length); let i = 0;
    while (i < idx.length) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(xs), ry = rank(ys), n = xs.length;
  const d2 = rx.reduce((s, r, i) => s + (r - ry[i]) ** 2, 0);
  return 1 - (6 * d2) / (n * (n * n - 1));
}

const shares = rows.map((r) => r.share);
const prices = rows.map((r) => r.priceIn);
const codings = rows.map((r) => r.siteCoding);

console.log('\n========== 关键判断 ==========');
console.log(`  份额排名 vs 价格排名   ρ = ${spearman(shares, prices).toFixed(3)}`);
console.log(`  份额排名 vs 站内coding  ρ = ${spearman(shares, codings).toFixed(3)}`);
console.log('');
if (Math.abs(spearman(shares, prices)) > 0.7) {
  console.log('  ⚠️ 份额与价格高度相关 —— 说明「份额高」主要是因为「模型贵」，');
  console.log('     不是因为「更会写代码」。这个依据不能直接当 coding 能力用。');
} else {
  console.log('  ✓ 份额与价格不高度相关 —— 份额反映的是「被选来做编程任务的量」，');
  console.log('     混杂了能力与价格，可以作为参考但需谨慎。');
}
console.log('');
console.log('  结论：这个数据是「真实世界的编程需求分布」，');
console.log('  更适合用来判断「站内推荐 coding 任务时该推谁」，');
console.log('  而不是直接当模型的 coding 能力分。');
