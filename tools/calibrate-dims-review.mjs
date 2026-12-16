#!/usr/bin/env node
/**
 * 复核：AA 智力指数的「偏差」是真的，还是我映射方法的假象？
 *
 * 疑点：上一版把 AA 指数（55-65，绝对分）线性映射成 0-10 相对档，
 *      结果所有模型的「站内分」都偏高 —— 因为 L5 旗舰的站内分本来就是 9.6-10，
 *      而线性映射把 AA 最低的（55）也映射到了 6.5。
 *      这说明「偏差」可能只是两把尺子的量纲不同，不是站内评错了。
 *
 * 换个角度复核：用「同一把尺子」比 —— 看 AA 排名的相对顺序，
 * 跟站内 reasoning 的相对顺序是否一致（Spearman 相关）。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'datasets');

function loadSiteModels() {
  const dir = path.join(ROOT, 'assets', 'js', 'data');
  const models = [];
  for (const f of fs.readdirSync(dir).filter((x) => /^models.*\.js$/.test(x))) {
    const sb = { window: {} };
    try {
      vm.createContext(sb);
      vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), sb, { timeout: 10000 });
    } catch { continue; }
    for (const k of Object.keys(sb.window)) {
      const v = sb.window[k];
      if (Array.isArray(v)) v.forEach((x) => { if (x && x.id) models.push(x); });
    }
  }
  return models;
}

function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

const rankings = JSON.parse(fs.readFileSync(path.join(DATA, 'raw', 'openrouter-rankings-traffic.json'), 'utf8'));
const AA = rankings.artificial_analysis_intelligence_index.rows;
const models = loadSiteModels();

function vendorOf(name) {
  const n = name.toLowerCase();
  if (/claude|fable|opus|sonnet|haiku/.test(n)) return 'Anthropic';
  if (/gpt|astra|sol /.test(n)) return 'OpenAI';
  if (/gemini|neon|carbon/.test(n)) return 'Google';
  return '';
}

function exactMatch(aaName, pool) {
  const base = aaName.replace(/\s*\(.*$/, '').trim().replace(/\s+(Max|Xhigh|High|Medium|Low)$/i, '').trim();
  const target = norm(base);
  for (const m of pool) if (norm(m.name) === target || norm(m.id) === target) return m;
  const compact = target.replace(/-/g, '');
  for (const m of pool) if (norm(m.name).replace(/-/g, '') === compact) return m;
  return null;
}

// 组装配对
const pairs = [];
for (const row of AA) {
  const v = vendorOf(row.model);
  if (!v) continue;
  const m = exactMatch(row.model, models.filter((x) => x.vendor === v));
  if (m) pairs.push({ aaName: row.model, aa: row.index, site: m });
}

console.log(`配对成功 ${pairs.length} / ${AA.length}\n`);

// ---- Spearman 秩相关 ----
function spearman(xs, ys) {
  const rank = (arr) => {
    const idx = arr.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const r = new Array(arr.length);
    let i = 0;
    while (i < idx.length) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(xs), ry = rank(ys);
  const n = xs.length;
  const d2 = rx.reduce((s, r, i) => s + (r - ry[i]) ** 2, 0);
  return 1 - (6 * d2) / (n * (n * n - 1));
}

const aaVals = pairs.map((p) => p.aa);
const siteVals = pairs.map((p) => p.site.dims?.reasoning ?? 0);
const codingVals = pairs.map((p) => p.site.dims?.coding ?? 0);

console.log('========== 排序一致性（Spearman 秩相关）==========');
console.log(`  AA 指数 vs 站内 reasoning: ρ = ${spearman(aaVals, siteVals).toFixed(3)}`);
console.log(`  AA 指数 vs 站内 coding:    ρ = ${spearman(aaVals, codingVals).toFixed(3)}`);
console.log('');
console.log('  ρ > 0.8  → 两把尺子给的是同一个序，站内评分基本可信');
console.log('  ρ < 0.5  → 站内主观分与客观分严重脱节，需要大改');
console.log('');

// ---- 逐个看：AA 排序 vs 站内排序 ----
console.log('========== 逐个对照（按 AA 指数降序）==========');
console.log('AA排名  模型                      AA指数  站内reasoning  站内档位');
console.log('-'.repeat(72));
const sorted = [...pairs].sort((a, b) => b.aa - a.aa);
sorted.forEach((p, i) => {
  const r = p.site.dims?.reasoning ?? 0;
  console.log(
    String(i + 1).padStart(5) + '   ' + p.site.name.padEnd(26) +
    String(p.aa).padStart(6) + '   ' + String(r).padStart(12) + '   L' + p.site.tier
  );
});

// ---- 关键洞察：站内是否把 reasoning 压得太扁 ----
console.log('');
console.log('========== 关键问题：站内 reasoning 是否「压扁」了？==========');
const siteRange = Math.max(...siteVals) - Math.min(...siteVals);
const aaRange = Math.max(...aaVals) - Math.min(...aaVals);
console.log(`  站内 reasoning 极差: ${siteRange.toFixed(1)}（${Math.min(...siteVals)} ~ ${Math.max(...siteVals)}）`);
console.log(`  AA 指数极差:       ${aaRange}（${Math.min(...aaVals)} ~ ${Math.max(...aaVals)}）`);
console.log('');
console.log('  站内把 L5 旗舰的 reasoning 都给到 9.6-10 分 ——');
console.log('  也就是说「顶级 vs 顶级」之间几乎没有区分度，');
console.log('  引擎的相对打分在这种段位上自然分不开（这正是用户说「推荐不准」的原因之一）。');
console.log('');

// 看看 L5 内部的离散度
const l5 = models.filter((m) => m.tier === 5);
const l5r = l5.map((m) => m.dims?.reasoning ?? 0);
console.log(`  全站 L5 共 ${l5.length} 个，reasoning 分布：`);
console.log(`    最小 ${Math.min(...l5r)}  最大 ${Math.max(...l5r)}  极差 ${(Math.max(...l5r) - Math.min(...l5r)).toFixed(1)}`);

const buckets = {};
l5.forEach((m) => {
  const r = m.dims?.reasoning ?? 0;
  const b = (Math.floor(r * 2) / 2).toFixed(1);
  buckets[b] = (buckets[b] || 0) + 1;
});
console.log('    分桶（0.5 一档）：');
Object.keys(buckets).sort((a, b) => b - a).forEach((k) => {
  console.log(`      ${k}: ${'█'.repeat(buckets[k])} ${buckets[k]}`);
});
