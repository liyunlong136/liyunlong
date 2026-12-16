#!/usr/bin/env node
/**
 * 验证：拉开 L5 的 reasoning 之后，推荐结果的「去同质化」有没有变好。
 *
 * 指标（同一个问题，不同问法，推荐出的模型集合的重合度）：
 *   - 不同问题之间的推荐重合度（越低越好，说明推荐有区分度）
 *   - 同一问题在不同约束下的推荐差异
 *
 * 用站内 engine.js 的真实逻辑跑，不是模拟。
 */
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const dir = path.join(ROOT, 'assets', 'js', 'data');

// 载入所有数据文件 + engine.js
const sb = { window: {}, document: { querySelector: () => null }, location: { hash: '' }, console };
const ctx = vm.createContext(sb);

const load = (f) => {
  const src = fs.readFileSync(path.join(dir, f), 'utf8');
  try { vm.runInContext(src, ctx, { timeout: 10000 }); }
  catch (e) { console.log(`  [跳过] ${f}: ${e.message.slice(0, 60)}`); }
};

// 先加载数据（models/prompts/tasks/solutions），再加载 engine
const DATA_FILES = [
  'models.js', 'models-extra-cn.js', 'models-extra-global.js', 'models-extra-2.js',
  'models-extra-global2.js', 'models-extra-global3.js', 'models-extra-global4.js',
  'models-extra-global5.js', 'models-extra-global6.js',
  'tasks.js', 'solutions.js', 'task-hall.js', 'algorithms.js',
  'prompts-extra.js', 'prompts-pack-1.js', 'prompts-pack-2.js', 'prompts-pack-3.js',
  'prompts-pack-4.js', 'prompts-pack-5.js', 'prices.js',
];
for (const f of DATA_FILES) {
  const p = path.join(dir, f);
  if (fs.existsSync(p)) load(f);
}
load('../engine.js');

const win = sb.window;
console.log('window 上的键:', Object.keys(win).join(', '), '\n');

const engine = win.MPEngine;
if (!engine) {
  console.log('❌ 没找到 window.MPEngine');
  process.exit(1);
}

console.log('engine 可用 API:', Object.keys(engine).join(', '), '\n');

const QUESTIONS = [
  '我想做一个面向大学生的 AI 求职助手小程序，只有我一个人开发，两周内上线，预算很紧',
  '帮我读完这份 300 页的行业报告，输出 10 页汇报 PPT，明天上午就要讲，预算不限',
  '我的 Python 爬虫在 Windows 上跑十分钟就崩溃，日志只有一行 MemoryError，今天必须修好',
  '我想系统学习大模型原理，三个月后能自己微调一个 7B 模型，只有晚上和周末有时间',
  '把这份 50 页的合同看完，找出所有对我方不利的条款和风险点',
  '给我们的新功能写 20 条小红书文案，语气要像真实用户分享，不要广告腔',
];

const CONSTRAINTS = [
  { time: 'normal', budget: 'mid', tokens: 'normal', need: [], region: 'any' },
  { time: 'urgent', budget: 'low', tokens: 'normal', need: [], region: 'any' },
  { time: 'relaxed', budget: 'high', tokens: 'ample', need: [], region: 'any' },
  { time: 'normal', budget: 'mid', tokens: 'normal', need: ['vision'], region: 'any' },
];

function topModels(q, c, n = 5) {
  try {
    const plan = engine.buildPlan(q, c);
    const steps = plan.steps || plan.subtasks || plan.items || [];
    return steps.slice(0, n).map((s) => {
      // buildPlan 返回的每一步：recs = recommend() 的结果数组，best = recs[0]
      const recs = s.recs || s.recommendations || [];
      const top = s.best || recs[0];
      if (!top) return '?';
      const m = top.model || top;
      return m.name || m.id || (typeof m === 'string' ? m : '?');
    });
  } catch (e) {
    return ['ERR:' + e.message];
  }
}

console.log('========== 每个问题 × 每组约束的推荐 ==========');
const allSets = [];
for (const q of QUESTIONS) {
  console.log(`\n「${q.slice(0, 30)}…」`);
  for (const c of CONSTRAINTS) {
    const names = topModels(q, c);
    allSets.push(names);
    const label = `${c.time}/${c.budget}${c.need.length ? '/+' + c.need[0] : ''}`;
    console.log(`  ${label.padEnd(20)} ${names.join(' | ')}`);
  }
}

// 重合度
function jaccard(a, b) {
  const A = new Set(a), B = new Set(b);
  let inter = 0;
  A.forEach((x) => { if (B.has(x)) inter++; });
  const union = new Set([...A, ...B]).size;
  return union ? inter / union : 0;
}

console.log('\n========== 去同质化指标 ==========');
let sum = 0, cnt = 0, worst = { j: 1, a: '', b: '' };
for (let i = 0; i < allSets.length; i++) {
  for (let j = i + 1; j < allSets.length; j++) {
    const jac = jaccard(allSets[i], allSets[j]);
    sum += jac; cnt++;
    if (jac > worst.j) worst = { j: jac, a: allSets[i].join('|'), b: allSets[j].join('|') };
  }
}
const avg = sum / cnt;
console.log(`  两两平均重合度 (Jaccard): ${avg.toFixed(3)}`);
console.log(`  最高重合的一对: ${worst.j.toFixed(3)}`);
console.log(`    ${worst.a}`);
console.log(`    ${worst.b}`);
console.log('');
console.log('  判读：');
console.log('    < 0.25  很好 —— 不同问题推不同模型，有区分度');
console.log('    0.25-0.45 一般');
console.log('    > 0.45   推荐高度同质化（用户会觉得「都差不多」）');
