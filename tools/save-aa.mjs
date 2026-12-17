#!/usr/bin/env node
/**
 * 把 Artificial Analysis 排行榜的完整数据存成本地 JSON。
 *
 * 数据来源：https://artificialanalysis.ai/leaderboards/models（页面渲染后从 DOM 提取）
 * 字段：
 *   model  模型名（含推理档位）
 *   intel  Artificial Analysis Intelligence Index（0-100，综合能力）
 *   cost   Cost per Task USD（完成一个标准任务的美元成本）
 *   time   Time per Task Minutes（完成一个标准任务需要的分钟数 → 速度）
 *   ttft   First Answer Token (s)（首字延迟秒数）
 *   ctx    Context Window
 *
 * 这是本项目拿到的**最客观的一份数据**：210 个模型，
 * 覆盖 intelligence / speed / value 三个维度，比站内的人工打分可靠得多。
 *
 * 用法：先在浏览器里跑 collect-aa.mjs（浏览器侧）拿到 rows，
 *       再用本脚本把 rows 写盘；或直接由浏览器脚本下载。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'datasets', 'raw', 'artificial-analysis-leaderboard.json');

const input = process.argv[2];
if (!input) {
  console.log('用法：node tools/save-aa.mjs <rows.json>');
  console.log('（rows.json 是浏览器侧提取的数组）');
  process.exit(1);
}

const rows = JSON.parse(fs.readFileSync(input, 'utf8'));
if (!Array.isArray(rows) || !rows.length) {
  console.error('输入不是有效数组');
  process.exit(1);
}

// 清洗：把 "65" → 65，"$26.54" → 26.54，"1M" → 1000000
const num = (v) => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (!s || s === '--') return null;
  const m = s.match(/-?\d+(\.\d+)?/);
  return m ? +m[0] : null;
};
const ctxParse = (v) => {
  const s = String(v || '').trim().toLowerCase();
  if (!s || s === '--') return null;
  const m = s.match(/([\d.]+)\s*([km])?/);
  if (!m) return null;
  let n = parseFloat(m[1]);
  if (m[2] === 'k') n *= 1000;
  else if (m[2] === 'm') n *= 1000000;
  return Math.round(n);
};

const clean = rows.map((r) => ({
  model: String(r.model || '').trim(),
  intel: num(r.intel),
  cost_per_task_usd: num(r.cost),
  time_per_task_min: num(r.time),
  ttft_seconds: num(r.ttft),
  context_window: ctxParse(r.ctx),
}));

const withIntel = clean.filter((r) => r.intel !== null);
const withTime = clean.filter((r) => r.time_per_task_min !== null);
const withTtft = clean.filter((r) => r.ttft_seconds !== null);

const out = {
  _meta: {
    source: 'https://artificialanalysis.ai/leaderboards/models',
    captured_at: new Date().toISOString(),
    total: clean.length,
    with_intelligence: withIntel.length,
    with_time_per_task: withTime.length,
    with_ttft: withTtft.length,
    note: 'AA 官方排行榜。intel=综合智力，cost_per_task=每个标准任务美元成本，time_per_task=每任务分钟数（速度），ttft=首字延迟秒。',
    caveat: 'Time per Task 与 provider/推理档位强相关，跨 provider 比较要谨慎。',
  },
  rows: clean,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
console.log(`已写入 ${path.relative(path.join(__dirname, '..'), OUT)}`);
console.log(`  总数 ${clean.length} · 有智力指数 ${withIntel.length} · 有每任务耗时 ${withTime.length} · 有首字延迟 ${withTtft.length}`);
