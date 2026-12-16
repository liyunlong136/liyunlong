#!/usr/bin/env node
/**
 * 改 reasoning 前后对比：把当前 dims 备份 → 还原旧的 → 测 → 换回新的 → 测。
 * 用同一批问题、同一套引擎逻辑，两次结果直接可比。
 */
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const dir = path.join(ROOT, 'assets', 'js', 'data');

const QUESTIONS = [
  '我想做一个面向大学生的 AI 求职助手小程序，只有我一个人开发，两周内上线，预算很紧',
  '帮我读完这份 300 页的行业报告，输出 10 页汇报 PPT，明天上午就要讲，预算不限',
  '我的 Python 爬虫在 Windows 上跑十分钟就崩溃，日志只有一行 MemoryError，今天必须修好',
  '我想系统学习大模型原理，三个月后能自己微调一个 7B 模型，只有晚上和周末有时间',
  '把这份 50 页的合同看完，找出所有对我方不利的条款和风险点',
  '给我们的新功能写 20 条小红书文案，语气要像真实用户分享，不要广告腔',
];
const CONSTRAINTS = [
  { time: 'normal', budget: 'mid', tokens: 'normal' },
  { time: 'urgent', budget: 'low', tokens: 'normal' },
  { time: 'relaxed', budget: 'high', tokens: 'ample' },
  { time: 'normal', budget: 'mid', tokens: 'normal', requireVision: true },
];

function measure() {
  const sb = { window: {}, document: { querySelector: () => null }, location: { hash: '' }, console };
  const ctx = vm.createContext(sb);
  const load = (f) => {
    try { vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { timeout: 10000 }); } catch { }
  };
  for (const f of ['models.js', 'models-extra-cn.js', 'models-extra-global.js', 'models-extra-2.js',
    'models-extra-global2.js', 'models-extra-global3.js', 'models-extra-global4.js',
    'models-extra-global5.js', 'models-extra-global6.js', 'tasks.js', 'solutions.js',
    'task-hall.js', 'algorithms.js', 'prompts-extra.js', 'prompts-pack-1.js', 'prompts-pack-2.js',
    'prompts-pack-3.js', 'prompts-pack-4.js', 'prompts-pack-5.js', 'prices.js']) load(f);
  load('../engine.js');
  const engine = sb.window.MPEngine;
  if (!engine) return null;

  const sets = [];
  const details = [];
  for (const q of QUESTIONS) {
    for (const c of CONSTRAINTS) {
      const plan = engine.buildPlan(q, c);
      // buildPlan 返回的键是 subtasks（不是 steps）
      const steps = plan.subtasks || plan.steps || [];
      const names = steps.slice(0, 5).map((s) => {
        const top = s.best || (s.recs || [])[0];
        if (!top) return '?';
        const m = (top.model && typeof top.model === 'object') ? top.model
          : (typeof top.model === 'string' ? { id: top.model } : top);
        return m.name || m.id || '?';
      });
      sets.push(names);
      details.push({ q: q.slice(0, 16), c: `${c.time}/${c.budget}`, names });
    }
  }

  const jac = (a, b) => {
    const A = new Set(a), B = new Set(b);
    let i = 0; A.forEach((x) => { if (B.has(x)) i++; });
    const u = new Set([...A, ...B]).size;
    return u ? i / u : 0;
  };
  let sum = 0, cnt = 0, worst = { j: 0 };
  for (let i = 0; i < sets.length; i++) {
    for (let j = i + 1; j < sets.length; j++) {
      const v = jac(sets[i], sets[j]);
      sum += v; cnt++;
      if (v > worst.j) worst = { j: v, a: sets[i], b: sets[j] };
    }
  }
  // 不同问题（同一约束）之间的重合 —— 这才是「不同问题推不同模型」
  const sameConstraint = [];
  for (let ci = 0; ci < CONSTRAINTS.length; ci++) {
    for (let qi = 0; qi < QUESTIONS.length; qi++) {
      for (let qj = qi + 1; qj < QUESTIONS.length; qj++) {
        sameConstraint.push(jac(sets[ci * QUESTIONS.length + qi], sets[ci * QUESTIONS.length + qj]));
      }
    }
  }
  const avgSame = sameConstraint.reduce((a, b) => a + b, 0) / sameConstraint.length;

  // L5 reasoning 极差
  const l5 = [];
  for (const k of Object.keys(sb.window)) {
    const v = sb.window[k];
    if (Array.isArray(v)) v.forEach((x) => { if (x && x.id && x.tier === 5) l5.push(x); });
  }
  const vals = l5.map((m) => m.dims?.reasoning ?? 0);

  return {
    avgJaccard: sum / cnt,
    worstJaccard: worst.j,
    avgSameConstraint: avgSame,
    l5ReasoningRange: Math.max(...vals) - Math.min(...vals),
    l5Count: l5.length,
    details,
  };
}

// ---- 备份当前（新的）dims ----
const BACKUP = path.join(__dirname, '.dims-backup');
fs.mkdirSync(BACKUP, { recursive: true });
const files = fs.readdirSync(dir).filter((f) => /^models.*\.js$/.test(f));
for (const f of files) fs.copyFileSync(path.join(dir, f), path.join(BACKUP, f));
console.log('已备份当前 dims 到 tools/.dims-backup/\n');

const after = measure();
console.log('===== 现状（已拉开档位）=====');
console.log(`  L5 reasoning 极差: ${after.l5ReasoningRange.toFixed(1)}`);
console.log(`  全部两两平均重合度: ${after.avgJaccard.toFixed(3)}`);
console.log(`  同约束不同问题平均重合度: ${after.avgSameConstraint.toFixed(3)}`);

// ---- 还原旧的 reasoning（从 git 取 HEAD 版本）----
console.log('\n还原旧版 reasoning …');
for (const f of files) {
  const rel = 'assets/js/data/' + f;
  try {
    const old = execFileSync('git', ['show', `HEAD:${rel}`], { cwd: ROOT, maxBuffer: 50 * 1024 * 1024 });
    fs.writeFileSync(path.join(dir, f), old);
  } catch (e) {
    console.log(`  [跳过] ${f}: ${e.message.slice(0, 50)}`);
  }
}

const before = measure();
console.log('\n===== 旧版（档位压扁）=====');
console.log(`  L5 reasoning 极差: ${before.l5ReasoningRange.toFixed(1)}`);
console.log(`  全部两两平均重合度: ${before.avgJaccard.toFixed(3)}`);
console.log(`  同约束不同问题平均重合度: ${before.avgSameConstraint.toFixed(3)}`);

// ---- 换回新的 ----
console.log('\n换回新版 dims …');
for (const f of files) fs.copyFileSync(path.join(BACKUP, f), path.join(dir, f));
fs.rmSync(BACKUP, { recursive: true, force: true });

console.log('\n===== 对比 =====');
console.log('指标'.padEnd(30) + '旧版'.padStart(10) + '新版'.padStart(10) + '   变化');
console.log('-'.repeat(62));
const rows = [
  ['L5 reasoning 极差', before.l5ReasoningRange, after.l5ReasoningRange, (v) => v.toFixed(1)],
  ['全部两两平均重合度', before.avgJaccard, after.avgJaccard, (v) => v.toFixed(3)],
  ['同约束不同问题重合度', before.avgSameConstraint, after.avgSameConstraint, (v) => v.toFixed(3)],
];
for (const [name, b, a, fmt] of rows) {
  const better = name.includes('极差') ? (a > b) : (a < b);
  const arrow = Math.abs(a - b) < 0.005 ? '→' : (better ? '↓ 好' : '↑ 变差');
  console.log(name.padEnd(30) + fmt(b).padStart(10) + fmt(a).padStart(10) + '   ' + arrow);
}

console.log('\n（重合度越低越好 = 推荐越有区分度；极差越大 = 顶段区分度越高）');
console.log('\n推荐明细（新���）：');
after.details.forEach((d) => {
  console.log(`  ${d.q.padEnd(18)} ${d.c.padEnd(14)} ${d.names.join(' | ')}`);
});
