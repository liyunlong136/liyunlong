#!/usr/bin/env node
/**
 * 制作 Netlify 拖拽部署包。
 *
 * 为什么需要单独打包，而不是直接拖 01-最终版本：
 *   1. 拖拽部署没有构建步骤 → 静态页必须**已经生成好**
 *      （sitemap.xml / model/ / compare/ …）
 *   2. 01-最终版本 里有 tools/ server/ tests/ deploy/ 04-文档/ 等开发目录，
 *      拖上去白占部署额度，也会被搜索引擎当成重复内容
 *   3. datasets/ 有 22.9MB，更不能拖
 *
 * 产出：dist-netlify/ —— 把这个文件夹拖到 Netlify 的拖拽区即可
 *
 * 用法：node deploy/make-netlify-drop.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'dist-netlify');

/** 只发布这些（目录或文件） */
const PUBLISH = [
  'index.html', '404.html', 'robots.txt', 'sitemap.xml',
  'assets', 'model', 'compare', 'prompt', 'task', 'solution', 'methodology',
];

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}
function dirSize(d) {
  let n = 0, bytes = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { const r = dirSize(p); n += r.n; bytes += r.bytes; }
    else { n++; bytes += fs.statSync(p).size; }
  }
  return { n, bytes };
}

console.log('===== 1/4 构建静态页 =====');
execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build-pages.mjs')], { cwd: ROOT, stdio: 'pipe' });
execFileSync(process.execPath, [path.join(ROOT, 'tools', 'fix-lastmod.js')], { cwd: ROOT, stdio: 'pipe' });
console.log('  ✓ 构建完成');

console.log('\n===== 2/4 清理旧包 =====');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
console.log('  ✓ 已清理');

console.log('\n===== 3/4 复制发布需要的文件 =====');
for (const item of PUBLISH) {
  const src = path.join(ROOT, item);
  if (!fs.existsSync(src)) { console.log(`  - ${item}（不存在，跳过）`); continue; }
  const dst = path.join(OUT, item);
  if (fs.statSync(src).isDirectory()) copyDir(src, dst);
  else fs.copyFileSync(src, dst);
  console.log(`  + ${item}`);
}

// 搜索引擎验证文件（放在仓库根）
const verifications = fs.readdirSync(ROOT).filter((f) =>
  /^(google|msvalidate|bing-site-verification).*\.html$/.test(f));
for (const f of verifications) {
  fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f));
  console.log(`  + ${f}`);
}

console.log('\n===== 4/4 校验 =====');
const { n, bytes } = dirSize(OUT);
console.log(`  文件数: ${n}`);
console.log(`  体积:   ${(bytes / 1024 / 1024).toFixed(1)} MB`);
console.log('  根目录:');
for (const f of fs.readdirSync(OUT).sort()) console.log(`    ${f}`);

console.log('\n  必须存在的:');
for (const must of ['index.html', 'sitemap.xml', 'robots.txt', '404.html']) {
  const ok = fs.existsSync(path.join(OUT, must));
  console.log(`    ${ok ? '✓' : '✗'} ${must}`);
}

console.log('\n  验证文件:');
if (verifications.length) {
  for (const f of verifications) {
    console.log(`    ${f}: ${fs.readFileSync(path.join(OUT, f), 'utf8').trim().slice(0, 80)}`);
  }
} else {
  console.log('    （没有）');
}

console.log('\n===== 完成 =====');
console.log(`把 ${OUT} 整个文件夹拖到 Netlify 的「拖拽部署」区域即可。`);
console.log('注意：拖拽部署不会跑构建命令，静态页已经是构建好的产物。');
