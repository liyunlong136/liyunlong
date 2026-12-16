#!/usr/bin/env node
// 汇总项目当前真实状态（用于写计划书时的数据来源）
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const dir = path.join(ROOT, 'assets', 'js', 'data');

const sb = { window: {} };
const ctx = vm.createContext(sb);
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
  try { vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { timeout: 10000 }); } catch { }
}
const win = sb.window;

const models = [];
const seen = new Set();
// 只认「模型数组」：MP_MODELS* 系列。
// ⚠️ 不能用「数组里有 id 就当模型」—— MP_PRICES / MP_PRICE_HISTORY 也带 id，
//    而且 MP_MODELS_EXTRA 被 3 个文件用 .concat() 累加，会重复。
const MODEL_KEYS = ['MP_MODELS', 'MP_MODELS_EXTRA', 'MP_MODELS_GLOBAL2', 'MP_MODELS_GLOBAL3',
  'MP_MODELS_GLOBAL4', 'MP_MODELS_GLOBAL5', 'MP_MODELS_GLOBAL6'];
for (const k of MODEL_KEYS) {
  const v = win[k];
  if (!Array.isArray(v)) continue;
  for (const m of v) {
    if (m && m.id && !seen.has(m.id)) { seen.add(m.id); models.push(m); }
  }
}
const byTier = {};
const byVendor = {};
const byConf = {};
const byCountry = {};
models.forEach((m) => {
  byTier[m.tier] = (byTier[m.tier] || 0) + 1;
  byVendor[m.vendor] = (byVendor[m.vendor] || 0) + 1;
  byConf[m.priceConf || 'est'] = (byConf[m.priceConf || 'est'] || 0) + 1;
  byCountry[m.country] = (byCountry[m.country] || 0) + 1;
});

const cnt = (a) => Object.values(a).reduce((x, y) => x + y, 0);

console.log('========== 数据规模 ==========');
console.log(`  模型       ${models.length} 个 / ${Object.keys(byVendor).length} 家厂商`);
console.log(`  档位       L1=${byTier[1] || 0} L2=${byTier[2] || 0} L3=${byTier[3] || 0} L4=${byTier[4] || 0} L5=${byTier[5] || 0}`);
console.log(`  国产/海外  ${byCountry.CN || 0} / ${byCountry.US || 0}（其他 ${cnt(byCountry) - (byCountry.CN || 0) - (byCountry.US || 0)}）`);
console.log(`  价格口径   official=${byConf.official || 0} ref=${byConf.ref || 0} est=${byConf.est || 0}`);
console.log(`  提示词     ${(win.MP_PROMPT_PACKS || []).length + (win.MP_EXTRA_PROMPTS || []).length} 条`);
console.log(`  任务       ${(win.MP_TASKS || []).length} 个`);
console.log(`  算法       ${(win.MP_ALGOS || []).length} 条`);
console.log(`  方案       ${(win.MP_SOLUTIONS || []).length} 套`);

const l5 = models.filter((m) => m.tier === 5);
const r5 = l5.map((m) => m.dims?.reasoning ?? 0);
console.log(`\n  L5 ${l5.length} 个，reasoning ${Math.min(...r5)} ~ ${Math.max(...r5)}（极差 ${(Math.max(...r5) - Math.min(...r5)).toFixed(1)}）`);

console.log('\n========== 静态页 ==========');
const pages = {};
for (const d of ['model', 'compare', 'prompt', 'task', 'solution', 'methodology']) {
  const p = path.join(ROOT, d);
  if (fs.existsSync(p)) pages[d] = fs.readdirSync(p).filter((x) => x.endsWith('.html')).length;
}
console.log('  ' + Object.entries(pages).map(([k, v]) => `${k} ${v}`).join('  '));
console.log(`  合计 ${Object.values(pages).reduce((a, b) => a + b, 0)} 个`);

console.log('\n========== 价格覆盖（内部一致性）==========');
const noPrice = models.filter((m) => (m.priceIn || 0) === 0 && !m.open);
console.log(`  有 API 价但标 0 的: ${noPrice.length} 个`);
const noCtx = models.filter((m) => !m.ctx);
console.log(`  缺上下文的: ${noCtx.length} 个`);
const noDims = models.filter((m) => !m.dims || Object.keys(m.dims).length < 10);
console.log(`  dims 不全的: ${noDims.length} 个`);
