#!/usr/bin/env node
/**
 * 从 Netlify Forms 后台导出的 CSV 跑分流，生成待办清单。
 *
 * Netlify 后台导出路径：
 *   Netlify 控制台 → Forms → mp-feedback → Export → 下载 CSV
 *   把下载的文件放到本机任意位置，然后：
 *     node tools/feedback-triage.mjs --file=~/Downloads/xxx.csv
 *
 * 也支持直接读 JSON / JSONL（如果从 API 拉的）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

/** Netlify Forms 的 CSV 表头不固定，做一层别名映射 */
const FIELD_ALIASES = {
  id: ['id', 'form-name', '表单名称'],
  ts: ['ts', 'timestamp', 'date', '时间'],
  type: ['type', 'feedback_type', '类型'],
  rating: ['rating', '评分', 'score'],
  text: ['text', 'message', 'content', '反馈内容', '正文'],
  contact: ['contact', 'email', '联系方式'],
  page: ['page', '页面', 'url'],
  model: ['model', '模型', 'model_name'],
  meta: ['meta', 'metadata', '元数据'],
};

function pick(row, aliases) {
  const keys = Object.keys(row);
  for (const a of aliases) {
    const hit = keys.find((k) => k.trim().toLowerCase() === a.toLowerCase());
    if (hit && row[hit]) return row[hit];
  }
  return '';
}

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1)
    .filter((r) => r.some((x) => x && x.trim()))
    .map((r) => {
      const o = {};
      head.forEach((h, i) => { o[h] = (r[i] || '').trim(); });
      return o;
    });
}

/** 归一化成统一字段 */
function normalize(rows) {
  return rows.map((r) => ({
    id: pick(r, FIELD_ALIASES.id),
    ts: pick(r, FIELD_ALIASES.ts),
    type: pick(r, FIELD_ALIASES.type),
    rating: pick(r, FIELD_ALIASES.rating),
    text: pick(r, FIELD_ALIASES.text),
    contact: pick(r, FIELD_ALIASES.contact),
    page: pick(r, FIELD_ALIASES.page),
    model: pick(r, FIELD_ALIASES.model),
    meta: pick(r, FIELD_ALIASES.meta),
  }));
}

const args = process.argv.slice(2);
const fileArg = args.find((a) => a.startsWith('--file='));
if (!fileArg) {
  console.log('用法：node tools/feedback-triage.mjs --file=<导出的 CSV/JSON>');
  console.log('');
  console.log('导出步骤：Netlify 控制台 → Forms → mp-feedback → Export → 下载 CSV');
  process.exit(0);
}

const file = fileArg.slice(7);
const p = path.isAbsolute(file) ? file : path.resolve(ROOT, file);
if (!fs.existsSync(p)) {
  console.error('找不到文件：' + p);
  process.exit(1);
}

const txt = fs.readFileSync(p, 'utf8');
let rows;
if (p.endsWith('.csv')) rows = parseCsv(txt);
else if (p.endsWith('.json')) {
  const d = JSON.parse(txt);
  rows = Array.isArray(d) ? d : (d.items || d.data || []);
} else if (p.endsWith('.jsonl')) {
  rows = txt.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
} else {
  console.error('不支持的类型（要 .csv / .json / .jsonl）');
  process.exit(1);
}

if (!rows.length) {
  console.error('没读到数据行');
  process.exit(1);
}

const norm = normalize(rows);
// 写成临时 JSON 再交给 triage 的主流程
const tmp = path.join(ROOT, 'docs', '.feedback-triage-input.json');
fs.mkdirSync(path.dirname(tmp), { recursive: true });
fs.writeFileSync(tmp, JSON.stringify(norm), 'utf8');

console.log(`已读入 ${norm.length} 条反馈，归一化后交给分流器…`);
console.log('');

// 调用主分流逻辑
const { execFileSync } = await import('node:child_process');
try {
  execFileSync(process.execPath, [path.join(__dirname, 'feedback-triage.mjs'), '--file=' + tmp], {
    stdio: 'inherit',
    cwd: ROOT,
  });
} finally {
  fs.unlinkSync(tmp);
}
