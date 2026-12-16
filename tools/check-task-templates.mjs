#!/usr/bin/env node
// 验证新增的任务模板：模型 id 存在、引擎能正常拆解、ctx 够用
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const dir = path.join(ROOT, 'assets', 'js', 'data');

const sb = { window: {}, document: { querySelector: () => null }, location: { hash: '' }, console };
const ctx = vm.createContext(sb);
const load = (f, base = dir) => {
  try { vm.runInContext(fs.readFileSync(path.join(base, f), 'utf8'), ctx, { timeout: 10000 }); }
  catch (e) { console.log('  [跳过]', f, e.message.slice(0, 60)); }
};
for (const f of ['models.js', 'models-extra-cn.js', 'models-extra-global.js', 'models-extra-2.js',
  'models-extra-global2.js', 'models-extra-global3.js', 'models-extra-global4.js',
  'models-extra-global5.js', 'models-extra-global6.js', 'tasks.js', 'solutions.js',
  'task-hall.js', 'algorithms.js', 'prompts-extra.js', 'prompts-pack-1.js', 'prompts-pack-2.js',
  'prompts-pack-3.js', 'prompts-pack-4.js', 'prompts-pack-5.js', 'prices.js']) load(f);
load('engine.js', path.join(ROOT, 'assets', 'js'));

const win = sb.window;
const models = [];
for (const k of Object.keys(win)) {
  const v = win[k];
  if (Array.isArray(v)) v.forEach((x) => { if (x && x.id) models.push(x); });
}
const byId = new Map(models.map((m) => [m.id, m]));
const tasks = win.MP_TASKS || [];

console.log(`站内模型 ${models.length} 个 · 任务模板 ${tasks.length} 个\n`);

let bad = 0;
console.log('=== 逐个任务模板校验 ===');
for (const t of tasks) {
  const problems = [];
  if (!t.id || !t.title || !t.prompt || !t.model) problems.push('缺字段');
  if (!Array.isArray(t.why) || t.why.length < 2) problems.push('why 少于 2 条');

  const m = byId.get(t.model);
  if (!m) problems.push(`model id 不存在: ${t.model}`);
  const cmp = byId.get(t.compare);
  if (!cmp) problems.push(`compare id 不存在: ${t.compare}`);

  // ctx 够不够：sample.inTok 换算成字符数大致对得上
  if (m && t.sample?.inTok) {
    const chars = t.sample.inTok;       // sample.inTok 就是 token 数
    if ((m.ctx || 0) < chars * 2) {
      problems.push(`ctx 可能不够: 模型 ${m.ctx} vs 需要约 ${chars * 2}`);
    }
  }
  // 价格档与 budget 是否匹配（粗判）
  if (m && t.budget === 'free' && (m.priceIn || 0) > 0 && !m.open) {
    problems.push(`budget=free 但模型有 API 价 ¥${m.priceIn}`);
  }

  const status = problems.length ? '✗' : '✓';
  if (problems.length) bad++;
  console.log(`  ${status} ${t.id.padEnd(16)} ${t.title.padEnd(22)} ${t.model.padEnd(24)} ¥${m ? m.priceIn : '?'}/M  ctx=${m ? m.ctx : '?'}`);
  problems.forEach((p) => console.log(`      ⚠ ${p}`));
}

console.log(`\n结果：${tasks.length - bad}/${tasks.length} 个模板通过校验`);

// 引擎跑一遍新模板
console.log('\n=== 引擎对新增模板的表现 ===');
const engine = win.MPEngine;
if (engine) {
  const NEW = ['paper-review', 'contract-review', 'docs-compare', 'manual-qa', 'report-extract'];
  for (const t of tasks.filter((x) => NEW.includes(x.id))) {
    const plan = engine.buildPlan(t.prompt, {
      budget: t.budget, time: t.time, tokens: t.tokens,
    });
    const steps = plan.subtasks || [];
    const names = steps.slice(0, 3).map((s) => {
      const top = s.best || (s.recs || [])[0];
      const mm = (top && top.model && typeof top.model === 'object') ? top.model : top;
      return (mm && (mm.name || mm.id)) || '?';
    });
    console.log(`  ${t.id.padEnd(16)} 拆成 ${steps.length} 步 → ${names.join(' | ')}`);
  }
}

if (bad) process.exit(1);
