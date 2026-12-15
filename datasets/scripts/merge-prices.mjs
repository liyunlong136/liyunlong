/**
 * 价格数据统一对齐（多源交叉核对）
 *
 * 目标：把多个来源的价格表对齐成一张统一表，给站内 42% 的「推算价」找客观依据。
 * 原则（对齐站内已有纪律）：
 *   · OpenRouter 只能用来「核对」，不能用来「覆盖」——
 *     因为 OpenRouter 多数是国际站价，站内记的是国内站价，差的是区域定价与渠道折扣。
 *   · 因此只在差 ≤5% 时才升级置信度（est → ref），差异大的一律保留站内口径并记录差异。
 *
 * 输出：cleaned/prices-merged.json
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAW = path.join(__dirname, '..', 'raw');
const OUT = path.join(__dirname, '..', 'datasets');
fs.mkdirSync(OUT, { recursive: true });
const read = (f) => JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'));

// ---------- 1. 读取站内模型数据 ----------
const SITE_MODELS = [];
// 站内模型数据在仓库根的 assets/js/data/（本仓即模选ModelPick）
// 若把本目录整体拷到别处，可用 MODELPICK_REPO 环境变量指定仓库根
const REPO = path.join(process.env.MODELPICK_REPO || path.join(__dirname, '..', '..'), 'assets', 'js', 'data');
const MODEL_FILES = [
  'models.js', 'models-extra-cn.js', 'models-extra-global.js', 'models-extra-2.js',
  'models-extra-global2.js', 'models-extra-global3.js', 'models-extra-global4.js',
  'models-extra-global5.js', 'models-extra-global6.js',
];
for (const f of MODEL_FILES) {
  const p = path.join(REPO, f);
  if (!fs.existsSync(p)) { console.log('[skip] ' + f); continue; }
  const src = fs.readFileSync(p, 'utf8');
  // 数据文件是 JS 字面量（单引号 / 无引号键），不是严格 JSON。
  // 最稳的做法：在 vm 沙箱里执行文件，取出 window 上的模型数组。
  const sandbox = { window: {} };
  try {
    vm.createContext(sandbox);
    vm.runInContext(src, sandbox, { timeout: 10000 });
  } catch (e) {
    console.log('[eval-fail] ' + f + ': ' + e.message.slice(0, 80));
    continue;
  }
  const win = sandbox.window;
  const arrays = Object.keys(win).filter((k) =>
    Array.isArray(win[k]) && win[k].length &&
    win[k][0] && typeof win[k][0] === 'object' && win[k][0].id);
  if (!arrays.length) { console.log('[skip] ' + f + ' (无模型数组)'); continue; }
  for (const key of arrays) {
    const arr = win[key];
    arr.forEach((x) => SITE_MODELS.push(Object.assign({}, x, { _src: f })));
    console.log('[OK] ' + f.padEnd(28) + key.padEnd(22) + arr.length);
  }
}

// ---------- 2. LiteLLM：价格 / 上下文 ----------
const litellm = read('litellm-model-prices.json');
const LITELLM = {};
for (const [k, v] of Object.entries(litellm)) {
  if (!v || typeof v !== 'object' || !v.input_cost_per_token) continue;
  LITELLM[k.toLowerCase()] = {
    id: k,
    input_per_m: +(v.input_cost_per_token * 1e6).toFixed(4),
    output_per_m: +(v.output_cost_per_token * 1e6).toFixed(4),
    max_input: v.max_input_tokens || null,
    mode: v.litellm_provider || null,
  };
}
console.log('LiteLLM entries: ' + Object.keys(LITELLM).length);

// ---------- 3. OpenRouter：价格 / 上下文 / 模态 ----------
const orData = read('openrouter-models.json');
const OPENROUTER = {};
for (const m of orData.data || []) {
  const p = m.pricing || {};
  OPENROUTER[m.id.toLowerCase()] = {
    id: m.id,
    input_per_m: p.prompt ? +(parseFloat(p.prompt) * 1e6).toFixed(4) : null,
    output_per_m: p.completion ? +(parseFloat(p.completion) * 1e6).toFixed(4) : null,
    ctx: m.context_length || null,
    modalities: m.architecture ? [m.architecture.modality] : [],
    open_weight: m.is_open_weight,
    created: m.created,
  };
}
console.log('OpenRouter models: ' + Object.keys(OPENROUTER).length);

// ---------- 4. 名称归一化，便于对表 ----------
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/^(openai|anthropic|google|azure|x-ai|meta-llama|mistralai|deepseek|qwen|together_ai|fireworks_ai|bedrock|vertex_ai|palm|cohere|perplexity|nvidia|nous|moonshotai|z-ai|minimax|tencent|baidu|alibaba|openrouter)\//, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}
const OR_BY_NORM = {};
const OR_BY_LAST = {};
for (const [k, v] of Object.entries(OPENROUTER)) {
  const n = norm(k);
  if (!OR_BY_NORM[n]) OR_BY_NORM[n] = v;
  const last = k.split('/').pop().toLowerCase();
  if (!OR_BY_LAST[last]) OR_BY_LAST[last] = v;
}

// ---------- 5. 对齐 + 交叉核对 ----------
const merged = [];
const diffs = [];
let matched = 0, officialCount = 0, refCount = 0, estCount = 0;

for (const m of SITE_MODELS) {
  const key = norm(m.id);
  const orEntry = OR_BY_NORM[key] || OR_BY_LAST[String(m.id).toLowerCase()] || OR_BY_LAST[key];
  const llEntry = LITELLM[String(m.id).toLowerCase()] || LITELLM[key];

  const siteIn = m.priceIn ?? null;
  const siteOut = m.priceOut ?? null;
  const siteConf = m.priceConf || 'est';

  const row = {
    id: m.id, name: m.name, vendor: m.vendor, country: m.country, tier: m.tier, ctx: m.ctx ?? null,
    site: { input_per_m: siteIn, output_per_m: siteOut, conf: siteConf },
    litellm: llEntry ? { input_per_m: llEntry.input_per_m, output_per_m: llEntry.output_per_m, max_input: llEntry.max_input } : null,
    openrouter: orEntry ? { input_per_m: orEntry.input_per_m, output_per_m: orEntry.output_per_m, ctx: orEntry.ctx, modalities: orEntry.modalities, open_weight: orEntry.open_weight } : null,
  };
  if (orEntry) matched++;

  const cmp = [];
  // 外部源是美元价，站内是人民币价（站内 fx = 7.1）。先统一币种再比。
  const FX = 7.1;
  if (siteIn && llEntry && llEntry.input_per_m) cmp.push({ src: 'litellm', in: llEntry.input_per_m * FX, out: llEntry.output_per_m * FX, raw_in: llEntry.input_per_m });
  if (siteIn && orEntry && orEntry.input_per_m) cmp.push({ src: 'openrouter', in: orEntry.input_per_m * FX, out: orEntry.output_per_m * FX, raw_in: orEntry.input_per_m });

  for (const c of cmp) {
    const dpct = siteIn ? ((c.in - siteIn) / siteIn) * 100 : null;
    const small = dpct !== null && Math.abs(dpct) <= 5;
    diffs.push({
      id: m.id, name: m.name, src: c.src,
      site_in: siteIn, ext_in_cny: +c.in.toFixed(3), site_out: siteOut, ext_out_cny: +c.out.toFixed(3),
      ext_in_usd: c.raw_in,
      diff_pct: dpct === null ? null : +dpct.toFixed(1), within_5pct: small,
    });
    if (small && siteConf === 'est') row.suggested_conf = 'ref';
  }

  // 上下文：1M = 1048576 这种是「同一档位的四舍五入」，不算冲突。
  // 常见档位别名比：1024^n（1048576/131072/32768…）与整数档（1M/200K/400K…）
  const ctxSite = m.ctx ?? null;
  const ctxOR = orEntry ? orEntry.ctx : null;
  if (ctxSite && ctxOR) {
    const ratio = ctxOR / ctxSite;
    // 允许 5% 以内的档位记法差异 + 2 的整数次幂档位别名
    const pow2 = [0.25, 0.5, 2, 4, 8, 16].some((r) => Math.abs(ratio - r) < 0.02);
    const same = Math.abs(ratio - 1) < 0.06 || pow2;
    if (!same) row.ctx_conflict = { site: ctxSite, openrouter: ctxOR, ratio: +ratio.toFixed(3) };
  }

  if (siteConf === 'official') officialCount++;
  else if (siteConf === 'ref') refCount++;
  else estCount++;

  merged.push(row);
}

const withRef = merged.filter((r) => r.suggested_conf === 'ref');
const out = {
  _meta: {
    generated_at: new Date().toISOString(),
    site_model_count: merged.length,
    matched_openrouter: matched,
    coverage_pct: +((matched / merged.length) * 100).toFixed(1),
    note: 'OpenRouter 仅作核对不可覆盖（区域定价差异）；差 ≤5% 时建议把 est 升级为 ref。',
  },
  conf_breakdown: { official: officialCount, ref: refCount, est: estCount },
  upgrade_candidates: withRef.map((r) => ({ id: r.id, name: r.name, vendor: r.vendor, site_conf: r.site.conf, suggest: 'ref' })),
  ctx_conflicts: merged.filter((r) => r.ctx_conflict).map((r) => Object.assign({ id: r.id, name: r.name }, r.ctx_conflict)),
  price_diffs: diffs.filter((d) => d.diff_pct !== null),
  models: merged,
};
fs.writeFileSync(path.join(OUT, 'prices-merged.json'), JSON.stringify(out, null, 2));

console.log('');
console.log('site models ' + merged.length + ', matched OpenRouter ' + matched + ' (' + out._meta.coverage_pct + '%)');
console.log('conf: official ' + officialCount + ' / ref ' + refCount + ' / est ' + estCount);
console.log('upgrade candidates (est -> ref): ' + withRef.length);
console.log('ctx conflicts: ' + out.ctx_conflicts.length);
console.log('price diffs >30%: ' + out.price_diffs.filter((d) => Math.abs(d.diff_pct) > 30).length + ' of ' + out.price_diffs.length);
