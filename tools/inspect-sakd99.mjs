#!/usr/bin/env node
// 看 sakd99 数据里到底有什么字段，能不能当 coding 依据
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, '..', 'datasets');

const d = JSON.parse(fs.readFileSync(path.join(DATA, 'raw', 'sakd99-ai-models.json'), 'utf8'));
console.log('=== 顶层结构 ===');
console.log('  类型:', Array.isArray(d) ? '数组' : typeof d, '| 键:', Object.keys(d).slice(0, 8).join(', '));

const arr = Array.isArray(d) ? d : (d.models || d.data || d.items || []);
console.log('  条目数:', arr.length);
if (arr.length) {
  console.log('\n=== 第一条的字段 ===');
  console.log(' ', Object.keys(arr[0]).join(', '));
  console.log('\n=== 第一条内容 ===');
  const s = JSON.stringify(arr[0], null, 1);
  console.log(s.slice(0, 1200));

  // 找 coding 字段
  console.log('\n=== 含 coding/code 的字段统计 ===');
  const codeFields = new Set();
  for (const it of arr) for (const k of Object.keys(it)) if (/cod/i.test(k)) codeFields.add(k);
  console.log(' ', [...codeFields].join(', ') || '（无）');

  for (const f of codeFields) {
    const vals = arr.map((x) => x[f]).filter((v) => v !== undefined && v !== null);
    if (!vals.length) continue;
    const nums = vals.filter((v) => typeof v === 'number');
    console.log(`\n  ${f}: ${vals.length} 个有值` + (nums.length ? `，范围 ${Math.min(...nums)} ~ ${Math.max(...nums)}` : ''));
    // 打印前 8 个有值的
    arr.filter((x) => x[f] !== undefined && x[f] !== null).slice(0, 8)
      .forEach((x) => console.log(`     ${(x.name || x.id || '').padEnd(30)} ${x[f]}`));
  }
}
