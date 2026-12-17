#!/usr/bin/env node
/**
 * 用 Artificial Analysis 完整榜单校准 speed / value 维度。
 *
 * 数据（datasets/raw/artificial-analysis-leaderboard.json，210 个模型）：
 *   intel              综合智力指数 0-100
 *   cost_per_task_usd  完成一个标准任务的美元成本  → value 的直接依据
 *   time_per_task_min  完成一个标准任务的分钟数    → speed 的直接依据
 *   ttft_seconds       首字延迟                    → speed 的补充
 *
 * 与上一版的区别：
 *   之前用 OpenRouter 的「Implementation 任务花费份额」当 coding 依据，
 *   复核发现它与站内 coding 的相关性只有 ρ=0.088（基本无关），已弃用。
 *   现在改用 AA 的 time_per_task（速度）与 cost_per_task（性价比）——
 *   这两个是「完成同一件事要多久 / 要多少钱」，口径明确、可比。
 *
 * ⚠️ time_per_task 与 provider、推理档位强相关，
 *    所以只用「同档位内」做相对比较，不做跨档位的绝对断言。
 */
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'datasets');
const APPLY = process.argv.includes('--apply');

// ---- 载入站内模型 ----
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
const l5 = models.filter((m) => m.tier === 5);

// ---- 载入 AA 榜单 ----
const aa = JSON.parse(fs.readFileSync(path.join(DATA, 'raw', 'artificial-analysis-leaderboard.json'), 'utf8'));

function norm(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}
function vendorOf(n0) {
  const n = n0.toLowerCase();
  if (/claude|fable|opus|sonnet|haiku/.test(n)) return 'Anthropic';
  if (/gpt|astra|sol |terra|luna/.test(n)) return 'OpenAI';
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
  if (/doubao/.test(n)) return '字节跳动';
  if (/hy|hunyuan/.test(n)) return '腾讯';
  if (/ernie/.test(n)) return '百度';
  if (/jamba/.test(n)) return 'AI21';
  if (/foundation/.test(n)) return 'Apple';
  if (/upstage|solar/.test(n)) return 'Upstage';
  if (/glm/.test(n)) return '智谱 AI';
  return '';
}
/** AA 模型名 → 站内模型（必须按型号名+版本号严格比对） */
function matchAA(aaName, pool) {
  // 去掉推理档位后缀：Max / Xhigh / High / Medium / Low / (persistent) / Default Fallback
  const base = aaName
    .replace(/\s*\(.*$/, '')
    .replace(/,\s*Default Fallback.*$/i, '')
    .replace(/\s+(Max|Xhigh|High|Medium|Low)$/i, '')
    .trim();
  const t = norm(base);
  for (const m of pool) if (norm(m.name) === t || norm(m.id) === t) return m;
  const c = t.replace(/-/g, '');
  for (const m of pool) if (norm(m.name).replace(/-/g, '') === c) return m;
  return null;
}

console.log('========== AA 榜单 → 站内模型 匹配情况 ==========');
const matched = [];
let miss = 0;
for (const row of aa.rows) {
  if (row.intel === null && row.time_per_task_min === null && row.cost_per_task_usd === null) continue;
  const v = vendorOf(row.model);
  if (!v) { miss++; continue; }
  const m = matchAA(row.model, models.filter((x) => x.vendor === v));
  if (m) matched.push({ ...row, site: m });
  else miss++;
}
console.log(`  匹配上 ${matched.length} 个，未匹配 ${miss} 个（含厂商判断不出的）`);
const l5m = matched.filter((x) => x.site.tier === 5);
console.log(`  其中 L5：${l5m.length} 个\n`);

// ================= speed =================
console.log('========== speed 维度校准 ==========');
console.log('依据：AA 的 Time per Task（完成一个标准任务要多少分钟，越少越快）\n');
console.log('模型'.padEnd(28) + 'AA分钟'.padStart(9) + '  站内speed  建议');
console.log('-'.repeat(66));
const withTime = matched.filter((x) => x.time_per_task_min !== null);
const tMin = Math.min(...withTime.map((x) => x.time_per_task_min));
const tMax = Math.max(...withTime.map((x) => x.time_per_task_min));
const speedPlan = [];
for (const x of withTime.sort((a, b) => a.time_per_task_min - b.time_per_task_min)) {
  // 分钟数 → 0-10 档：最快 9.8，最慢 6.5
  const target = +(6.5 + (1 - (x.time_per_task_min - tMin) / (tMax - tMin || 1)) * 3.3).toFixed(1);
  speedPlan.push({ id: x.site.id, name: x.site.name, vendor: x.site.vendor, tier: x.site.tier,
    time_min: x.time_per_task_min, current: x.site.dims?.speed ?? null, target,
    ttft: x.ttft_seconds });
  console.log(
    x.site.name.padEnd(28) +
    String(x.time_per_task_min).padStart(9) + '  ' +
    String(x.site.dims?.speed ?? '-').padStart(9) + '  ' + target
  );
}
console.log(`\n  匹配到 ${speedPlan.length} 个模型（其中 L5 ${speedPlan.filter((p) => p.tier === 5).length} 个）`);

// ================= value =================
console.log('\n========== value 维度校准 ==========');
console.log('依据：AA 的 Cost per Task（完成一个标准任务要多少钱）\n');
console.log('模型'.padEnd(28) + 'AA美元'.padStart(9) + '  站内value  建议');
console.log('-'.repeat(66));
const withCost = matched.filter((x) => x.cost_per_task_usd !== null);
const cMin = Math.min(...withCost.map((x) => x.cost_per_task_usd));
const cMax = Math.max(...withCost.map((x) => x.cost_per_task_usd));
const valuePlan = [];
for (const x of withCost.sort((a, b) => a.cost_per_task_usd - b.cost_per_task_usd)) {
  // 越便宜 value 越高：最便宜 9.8，最贵 6.5
  const target = +(6.5 + (1 - (x.cost_per_task_usd - cMin) / (cMax - cMin || 1)) * 3.3).toFixed(1);
  valuePlan.push({ id: x.site.id, name: x.site.name, vendor: x.site.vendor, tier: x.site.tier,
    cost_usd: x.cost_per_task_usd, current: x.site.dims?.value ?? null, target,
    intel: x.intel });
  console.log(
    x.site.name.padEnd(28) +
    String(x.cost_per_task_usd).padStart(9) + '  ' +
    String(x.site.dims?.value ?? '-').padStart(9) + '  ' + target
  );
}
console.log(`\n  匹配到 ${valuePlan.length} 个模型（其中 L5 ${valuePlan.filter((p) => p.tier === 5).length} 个）`);

// ================= 相关性检查 =================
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
  if (n < 3) return null;
  const d2 = rx.reduce((s, r, i) => s + (r - ry[i]) ** 2, 0);
  return 1 - (6 * d2) / (n * (n * n - 1));
}

console.log('\n========== 与站内现有评分的一致性（Spearman）==========');
const sp = speedPlan.filter((p) => p.current !== null);
const vp = valuePlan.filter((p) => p.current !== null);
console.log(`  AA 每任务耗时 vs 站内 speed:  ρ = ${spearman(sp.map((p) => p.time_min), sp.map((p) => p.current))?.toFixed(3)}  (n=${sp.length})`);
console.log(`  AA 每任务成本 vs 站内 value:  ρ = ${spearman(vp.map((p) => p.cost_usd), vp.map((p) => p.current))?.toFixed(3)}  (n=${vp.length})`);
const im = matched.filter((x) => x.intel !== null && x.site.dims?.reasoning !== undefined);
console.log(`  AA 智力指数 vs 站内 reasoning: ρ = ${spearman(im.map((x) => x.intel), im.map((x) => x.site.dims.reasoning))?.toFixed(3)}  (n=${im.length})`);

// ================= 应用 =================
if (APPLY) {
  console.log('\n========== 应用（只改 L5）==========');
  const applyTo = (plan, dim) => {
    const L5 = plan.filter((p) => p.tier === 5);
    let n = 0;
    for (const s of L5) {
      const file = fs.readdirSync(dir).find((f) => /^models.*\.js$/.test(f) &&
        fs.readFileSync(path.join(dir, f), 'utf8').includes(`id: '${s.id}'`));
      if (!file) continue;
      const p = path.join(dir, file);
      let src = fs.readFileSync(p, 'utf8');
      const idEsc = s.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(id:\\s*'${idEsc}'[\\s\\S]{0,1200}?dims:\\s*\\{[^}]*?${dim}:\\s*)([0-9.]+)`, 'm');
      const m = src.match(re);
      if (!m) { console.log(`  [跳过] ${s.name}`); continue; }
      if (Math.abs(Number(m[2]) - s.target) < 0.05) continue;
      src = src.replace(re, `$1${s.target}`);
      fs.writeFileSync(p, src, 'utf8');
      console.log(`  ${s.name.padEnd(26)} ${dim} ${m[2]} → ${s.target}`);
      n++;
    }
    console.log(`  ${dim}: 改了 ${n} 个 L5`);
  };
  applyTo(speedPlan, 'speed');
  applyTo(valuePlan, 'value');
} else {
  console.log('\n（加 --apply 可应用 speed/value 的建议）');
}

fs.writeFileSync(path.join(DATA, 'datasets', 'dims-calibration-aa.json'), JSON.stringify({
  _meta: {
    generated_at: new Date().toISOString(),
    source: 'datasets/raw/artificial-analysis-leaderboard.json',
    note: 'AA 完整榜单（210 模型）校准 speed 与 value。只动 L5。',
    rejected_basis: 'OpenRouter Implementation 任务花费份额 —— 与站内 coding 的 ρ 仅 0.088，已弃用',
  },
  matched_count: matched.length,
  speed_plan: speedPlan,
  value_plan: valuePlan,
}, null, 2));
console.log('\n→ 已写入 datasets/datasets/dims-calibration-aa.json');
