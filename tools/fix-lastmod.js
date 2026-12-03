#!/usr/bin/env node
/**
 * sitemap lastmod 精修：
 * 站点是全量重建的，若所有页面共用一个日期，搜索引擎会认为整站同时更新。
 * 这里按每个页面的内容哈希比对：内容变了才更新 lastmod，没变则沿用历史值。
 *
 * 用法：node tools/fix-lastmod.js
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = process.env.SITE || 'https://myaskmate.com';
const HISTORY = path.join(ROOT, 'assets/js/data/lastmod.json');
const TODAY = new Date().toISOString().slice(0, 10);

let history = {};
try { history = JSON.parse(fs.readFileSync(HISTORY, 'utf8')); } catch (e) { history = {}; }

function hash(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return String(h >>> 0);
}

// 收集所有已生成页面
const pages = [];
function collect(dir, prefix) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  ents.forEach(e => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) collect(full, prefix);
    else if (e.name.endsWith('.html')) {
      let rel = path.relative(ROOT, full).split(path.sep).join('/');
      pages.push({ loc: SITE + '/' + rel, file: full });
    }
  });
}
collect(path.join(ROOT, 'model'), '/model/');
collect(path.join(ROOT, 'task'), '/task/');
collect(path.join(ROOT, 'solution'), '/solution/');
collect(path.join(ROOT, 'prompt'), '/prompt/');
collect(path.join(ROOT, 'compare'), '/compare/');
['index.html', 'model/index.html', 'task/index.html', 'solution/index.html', 'prompt/index.html', 'compare/index.html']
  .forEach(f => {
    const full = path.join(ROOT, f);
    if (fs.existsSync(full)) pages.push({ loc: SITE + '/' + f, file: full });
  });

let changed = 0;
const entries = pages.map(p => {
  let lm = TODAY;
  try {
    const h = hash(fs.readFileSync(p.file, 'utf8'));
    if (history[p.loc] && history[p.loc].hash === h) lm = history[p.loc].lastmod;
    else { history[p.loc] = { hash: h, lastmod: lm }; changed++; }
  } catch (e) { }
  return '  <url><loc>' + p.loc.replace(/&/g, '&amp;') + '</loc><lastmod>' + lm + '</lastmod></url>';
});

const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  entries.join('\n') + '\n</urlset>\n';
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), xml, 'utf8');
try { fs.mkdirSync(path.dirname(HISTORY), { recursive: true }); fs.writeFileSync(HISTORY, JSON.stringify(history)); } catch (e) { }

console.log(JSON.stringify({ pages: pages.length, updated: changed, lastmodDate: TODAY }, null, 2));
