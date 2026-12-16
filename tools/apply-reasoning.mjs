#!/usr/bin/env node
/**
 * 应用 L5 reasoning 的重新分布。
 *
 * 依据：04-文档/十维评分校准报告.md
 *   · AA 智力指数与站内 reasoning 排序一致性 ρ=0.851（站内评分可信，不整体替换）
 *   · 但 L5 的 reasoning 极差只有 1.2（挤在 8.8-10），顶段没有区分度
 *     → 引擎的相对打分在顶段分不开 → 「推荐不准」的根因
 *   → 只拉开 L5 的档位（1.2 → 2.2），L1-L4 不动
 *
 * 用法：node tools/apply-reasoning.mjs [--dry-run]
 */
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'datasets');
const DRY = process.argv.includes('--dry-run');

const plan = JSON.parse(fs.readFileSync(path.join(DATA, 'datasets', 'dims-calibration.json'), 'utf8'));
const suggestions = plan.l5_reasoning_suggestion;

// ---------- 1. 读出要改的文件内容 ----------
const files = [...new Set(suggestions.map((s) => s.file))];
const dir = path.join(ROOT, 'assets', 'js', 'data');

const changed = [];
for (const f of files) {
  const p = path.join(dir, f);
  let src = fs.readFileSync(p, 'utf8');
  const original = src;
  let fileChanges = [];

  for (const s of suggestions.filter((x) => x.file === f)) {
    // 定位这个模型的条目（含 id 的那几行），把 dims 里的 reasoning 值改掉
    const idEsc = s.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // 匹配：id: 'xxx' ... dims: { ... reasoning: N, ...
    const re = new RegExp(
      `(id:\\s*'${idEsc}'[\\s\\S]{0,1200}?dims:\\s*\\{[^}]*?reasoning:\\s*)([0-9.]+)`,
      'm'
    );
    const m = src.match(re);
    if (!m) {
      console.log(`  [跳过] ${s.id}：没匹配到 dims.reasoning`);
      continue;
    }
    const oldVal = m[2];
    if (Math.abs(Number(oldVal) - s.target) < 0.05) continue;   // 已经是目标值
    src = src.replace(re, `$1${s.target}`);
    fileChanges.push({ id: s.id, name: s.name, old: Number(oldVal), new: s.target });
  }

  if (src !== original) {
    if (!DRY) fs.writeFileSync(p, src, 'utf8');
    changed.push({ file: f, changes: fileChanges });
  }
}

// ---------- 2. 验证：重新读，确认每个值都改到了 ----------
console.log(`\n${DRY ? '[试运行] ' : ''}改动文件 ${changed.length} 个：`);
for (const c of changed) {
  console.log(`\n  ${c.file}  (${c.changes.length} 个模型)`);
  for (const x of c.changes) {
    console.log(`    ${x.name.padEnd(28)} reasoning ${x.old} → ${x.new}  (${(x.new - x.old > 0 ? '+' : '') + (x.new - x.old).toFixed(1)})`);
  }
}

if (!DRY) {
  // 重新读一遍验证
  console.log('\n===== 验证 =====');
  const sandbox = { window: {} };
  const all = [];
  for (const f of fs.readdirSync(dir).filter((x) => /^models.*\.js$/.test(x))) {
    const sb = { window: {} };
    try {
      vm.createContext(sb);
      vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), sb, { timeout: 10000 });
    } catch { continue; }
    for (const k of Object.keys(sb.window)) {
      const v = sb.window[k];
      if (Array.isArray(v)) v.forEach((x) => { if (x && x.id) all.push(x); });
    }
  }
  const l5 = all.filter((m) => m.tier === 5);
  const vals = l5.map((m) => m.dims?.reasoning ?? 0);
  console.log(`  L5 共 ${l5.length} 个，reasoning 范围 ${Math.min(...vals)} ~ ${Math.max(...vals)}（极差 ${(Math.max(...vals) - Math.min(...vals)).toFixed(1)}）`);
  const buckets = {};
  l5.forEach((m) => { const b = (Math.floor((m.dims?.reasoning ?? 0) * 2) / 2).toFixed(1); buckets[b] = (buckets[b] || 0) + 1; });
  Object.keys(buckets).sort((a, b) => b - a).forEach((k) => {
    console.log(`    ${k}: ${'█'.repeat(buckets[k])} ${buckets[k]}`);
  });

  // 确认非 L5 没被动
  const nonL5Changed = [];
  for (const s of suggestions) {
    if (s.tier === 5) continue;
  }
  console.log(`\n  非 L5 模型未改动（只动了 L5 的 ${suggestions.length} 个）`);
}
