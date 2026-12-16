#!/usr/bin/env node
// 找站内适合长文档任务的模型（ctx 大 + 价格合适）
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const dir = path.join(ROOT, 'assets', 'js', 'data');

const sb = { window: {} };
const ctx = vm.createContext(sb);
for (const f of fs.readdirSync(dir).filter((x) => /^models.*\.js$/.test(x))) {
  try { vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { timeout: 10000 }); } catch { }
}
const all = [];
for (const k of Object.keys(sb.window)) {
  const v = sb.window[k];
  if (Array.isArray(v)) v.forEach((x) => { if (x && x.id) all.push(x); });
}

console.log('=== ctx >= 500K 的模型（按价格排）===');
all
  .filter((m) => (m.ctx || 0) >= 500000)
  .sort((a, b) => (a.priceIn || 999) - (b.priceIn || 999))
  .forEach((m) => {
    console.log(
      `  ${m.id.padEnd(26)} L${m.tier}  ctx=${String(m.ctx).padStart(8)}  ` +
      `¥${m.priceIn}/${m.priceOut}  ${m.priceConf.padEnd(8)} ${m.vendor}`
    );
  });

console.log('\n=== 站点已用的 task-hall 模型 id 是否都存在 ===');
const used = ['doubao-seed-2.1-turbo', 'kimi-k3.1-pro', 'glm-5.3', 'deepseek-flash',
  'qwen3.8-max', 'glm-5.3-flash', 'glm-ocr', 'qwen3.7-plus', 'deepseek-v4-pro', 'glm-4.7-flash',
  'gpt-5.5', 'claude-opus-4.6'];
const ids = new Set(all.map((m) => m.id));
for (const u of used) {
  console.log(`  ${u.padEnd(24)} ${ids.has(u) ? '✓ 存在' : '✗ 不存在'}`);
}

console.log('\n=== 适合长文档且价格友好的候选 ===');
all
  .filter((m) => (m.ctx || 0) >= 500000 && (m.priceIn || 99) <= 20 && (m.dims?.longctx || 0) >= 8)
  .sort((a, b) => (a.priceIn || 999) - (b.priceIn || 999))
  .slice(0, 14)
  .forEach((m) => {
    console.log(
      `  ${m.id.padEnd(26)} L${m.tier}  ctx=${String(m.ctx).padStart(8)}  ` +
      `¥${m.priceIn}/${m.priceOut}  longctx=${m.dims?.longctx}  ${m.name}`
    );
  });

console.log('\n=== 价格最便宜的 1M 档 ===');
all
  .filter((m) => (m.ctx || 0) >= 900000)
  .sort((a, b) => (a.priceIn || 999) - (b.priceIn || 999))
  .slice(0, 10)
  .forEach((m) => {
    console.log(`  ${m.id.padEnd(26)} ¥${m.priceIn}/${m.priceOut}  ${m.priceConf.padEnd(8)} longctx=${m.dims?.longctx}  ${m.name}`);
  });
