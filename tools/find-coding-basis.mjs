#!/usr/bin/env node
/**
 * 找 coding 维度的更好依据。
 *
 * 已排除：
 *   · OpenRouter Implementation 任务花费份额 → 与站内 coding ρ=0.088，基本无关
 *   · AA 智力指数 → 综合能力，不专测 coding（之前测 coding ρ=0.321）
 *
 * 剩下的候选数据源：
 *   ① 站内有 prompts-pack-*.js，其中可能有「编程」类的提示词质量线索
 *   ② OpenRouter 的「Top models by task」里其他任务类
 *   ③ 公开的代码 benchmark（LMArena 的 coding 子榜 / SWE-bench 类）
 *   ④ 站内 datasets 里是否有 coding 相关数据
 *
 * 这个脚本先把手头有的数据全查一遍，看有没有能用的。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'datasets');

console.log('========== 1. datasets/ 里有哪些数据 ==========');
const walk = (d, depth = 0) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) { console.log('  ' + '  '.repeat(depth) + e.name + '/'); walk(p, depth + 1); }
    else console.log('  ' + '  '.repeat(depth) + e.name + '  ' + Math.round(e.size / 1024) + 'KB');
  }
};
walk(DATA);

console.log('\n========== 2. openrouter-rankings 里所有可用榜单 ==========');
const rankings = JSON.parse(fs.readFileSync(path.join(DATA, 'raw', 'openrouter-rankings-traffic.json'), 'utf8'));
for (const k of Object.keys(rankings)) {
  const v = rankings[k];
  if (v && v.rows) console.log(`  ${k}: ${v.rows.length} 行`);
  else if (v && typeof v === 'object' && !v.note) console.log(`  ${k}: ${JSON.stringify(v).slice(0, 90)}`);
}

console.log('\n========== 3. tokencanopy / sakd99 里有 coding 线索吗 ==========');
for (const f of ['tokencanopy-prices.csv', 'sakd99-ai-models.json', 'sakd99-price-performance.csv']) {
  const p = path.join(DATA, 'raw', f);
  if (!fs.existsSync(p)) continue;
  const txt = fs.readFileSync(p, 'utf8');
  const hit = ['coding', 'code', 'swe', 'humaneval', 'mbpp', 'lcb', 'livecode'].filter((k) => txt.toLowerCase().includes(k));
  console.log(`  ${f}: ${hit.length ? '命中 ' + hit.join(', ') : '无 coding 相关字段'}`);
  if (hit.length) {
    // 打印表头
    const head = txt.slice(0, 400).split('\n')[0];
    console.log(`     表头: ${head.slice(0, 200)}`);
  }
}

console.log('\n========== 4. litellm 里有 coding 相关元数据吗 ==========');
const ll = JSON.parse(fs.readFileSync(path.join(DATA, 'raw', 'litellm-model-prices.json'), 'utf8'));
const keys = new Set();
for (const [k, v] of Object.entries(ll)) {
  if (!v || typeof v !== 'object') continue;
  for (const f of Object.keys(v)) if (/code|bench|eval|swe/i.test(f)) keys.add(f);
}
console.log('  含 code/bench/eval 的字段:', [...keys].join(', ') || '（无）');

console.log('\n========== 5. 站内 prompts 里有多少编程类 ==========');
const pdir = path.join(ROOT, 'assets', 'js', 'data');
const pfiles = fs.readdirSync(pdir).filter((f) => f.startsWith('prompts-pack'));
for (const f of pfiles) {
  const txt = fs.readFileSync(path.join(pdir, f), 'utf8');
  const cat = txt.match(/cat:\s*'([^']+)'/g) || [];
  const uniq = [...new Set(cat.map((c) => c.replace(/cat:\s*'|'/g, '')))];
  console.log(`  ${f}: ${uniq.length} 个分类 → ${uniq.slice(0, 8).join(', ')}`);
}
