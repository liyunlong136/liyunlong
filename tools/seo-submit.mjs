#!/usr/bin/env node
/**
 * 搜索收录提交助手（2026-12-10）
 *
 * 作用：把「提交 sitemap 到搜索引擎」这件事做成可重复、可检查的流程，
 *       避免每次都靠人肉点控制台。
 *
 * 用法：
 *   node tools/seo-submit.mjs check      检查提交就绪度（sitemap/robots/canonical/lastmod）
 *   node tools/seo-submit.mjs gen-bing   生成 Bing XML 验证文件（需带 --token=xxx）
 *   node tools/seo-submit.mjs gen-google 生成 Google HTML 标签验证片段（需带 --token=xxx）
 *   node tools/seo-submit.mjs list       列出各 URL 分组的数量（看收录结构）
 *
 * 说明：
 *   · 验证文件/标签需要用户在搜索平台拿到 token，这里负责把 token 填进正确位置
 *   · 本脚本不联网提交（提交要在 Search Console / Bing 后台点，脚本代替不了）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = process.env.SITE || 'https://myaskmate.com';

/* ── check：提交就绪度自检 ───────────────────────────────── */
function cmdCheck() {
  const out = { ok: true, items: [] };
  /* soft=true 的项只提示不拦截 CI。
     用于「取决于用户操作、不是代码对错」的检查项 —— 比如搜索引擎验证标签，
     它要在 Search Console / Bing 后台拿 token 后才能放进 index.html，
     在那之前 CI 不该一直红着。 */
  const add = (name, pass, detail, soft) => {
    out.items.push({ name, pass, detail, soft: !!soft });
    if (!pass && !soft) out.ok = false;
  };

  // 1. sitemap.xml 存在且格式合法
  const smPath = path.join(ROOT, 'sitemap.xml');
  if (!fs.existsSync(smPath)) {
    add('sitemap.xml 存在', false, '文件不存在 —— 先跑 node tools/build-pages.mjs');
  } else {
    const xml = fs.readFileSync(smPath, 'utf8');
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
    const sizeKb = Math.round(Buffer.byteLength(xml, 'utf8') / 1024);
    add('sitemap.xml 格式合法',
      xml.trim().startsWith('<?xml') && xml.includes('xmlns=') && xml.trim().endsWith('</urlset>'),
      '有 <?xml> / xmlns / </urlset>');
    add('URL 数量在上限内',
      locs.length > 0 && locs.length <= 50000,
      locs.length + ' 条（上限 50000）');
    add('文件体积在上限内',
      sizeKb <= 50 * 1024,
      sizeKb + ' KB（上限 50MB）');
    const uniq = new Set(locs);
    add('无重复 URL', uniq.size === locs.length,
      uniq.size === locs.length ? '全部唯一' : '有 ' + (locs.length - uniq.size) + ' 条重复');
    // 全部必须是 https 正式域名
    const bad = locs.filter(l => !l.startsWith(SITE + '/'));
    add('全部指向正式域名', bad.length === 0,
      bad.length ? '有 ' + bad.length + ' 条不是 ' + SITE : '全部为 ' + SITE);
    // lastmod 不应全是同一天（全是同一天=搜索引擎认为是全站翻新）
    const lms = [...xml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map(m => m[1]);
    const distinct = new Set(lms);
    add('lastmod 有区分度', lms.length === 0 || distinct.size > 1,
      distinct.size + ' 个不同日期' + (distinct.size === 1 ? '（内容没变，属正常；本轮构建若改了全部页面则会是 1 个）' : ''));
  }

  // 2. robots.txt
  const rbPath = path.join(ROOT, 'robots.txt');
  if (!fs.existsSync(rbPath)) {
    add('robots.txt 存在', false, '文件不存在');
  } else {
    const rb = fs.readFileSync(rbPath, 'utf8');
    add('robots.txt 指向 sitemap', rb.includes('Sitemap: ' + SITE + '/sitemap.xml'),
      rb.trim().split('\n').filter(l => l.startsWith('Sitemap')).join('; ') || '未声明 Sitemap');
    add('robots.txt 未全站屏蔽', !/Disallow:\s*\/\s*$/m.test(rb), 'Allow: /');
  }

  // 3. 首页 canonical 与 meta
  const idxPath = path.join(ROOT, 'index.html');
  if (!fs.existsSync(idxPath)) {
    add('index.html 存在', false, '文件不存在');
  } else {
    const html = fs.readFileSync(idxPath, 'utf8');
    const can = html.match(/<link rel="canonical" href="([^"]+)"/);
    add('首页 canonical 指向正式域名', !!can && can[1] === SITE + '/',
      can ? can[1] : '未找到 canonical');
    add('首页无 noindex', !/<meta[^>]+name="robots"[^>]+noindex/i.test(html), '未屏蔽收录');
    const hasVerification = /google-site-verification|bing-site-verification|yandex-verification/i.test(html);
    /* soft 项：验证标签要在 Search Console / Bing 后台拿 token 后才能放进来，
       在那之前 CI 不该红。只提示，不拦截。 */
    add('已放置搜索引擎验证标签', hasVerification,
      hasVerification ? '已存在' : '未放置（不拦截 CI；用 node tools/seo-submit.mjs gen-google 生成）', true);
  }

  // 4. 抽样检查静态页 canonical
  const sample = [];
  for (const dir of ['model', 'compare', 'prompt']) {
    const d = path.join(ROOT, dir);
    if (!fs.existsSync(d)) continue;
    const files = fs.readdirSync(d).filter(f => f.endsWith('.html') && f !== 'index.html').slice(0, 3);
    files.forEach(f => sample.push(path.join(dir, f)));
  }
  const badCanonical = [];
  sample.forEach(rel => {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const can = html.match(/<link rel="canonical" href="([^"]+)"/);
    if (!can || !can[1].startsWith(SITE + '/')) badCanonical.push(rel);
  });
  add('抽样静态页 canonical 正常', badCanonical.length === 0,
    badCanonical.length ? '异常: ' + badCanonical.join(', ') : '抽样 ' + sample.length + ' 页全部正常');

  console.log('\n搜索收录提交就绪度检查\n' + '─'.repeat(52));
  out.items.forEach(it => {
    console.log((it.pass ? '  ✓ ' : (it.soft ? '  · ' : '  ✗ ')) + it.name.padEnd(24) + ' ' + it.detail);
  });
  console.log('─'.repeat(52));
  const hardFail = out.items.filter(i => !i.pass && !i.soft);
  const softMiss = out.items.filter(i => !i.pass && i.soft);
  if (softMiss.length) {
    console.log('  提示：' + softMiss.length + ' 项待你操作（不拦截）：' + softMiss.map(i => i.name).join('、') + '\n');
  }
  console.log(out.ok ? '  结论：就绪，可以提交\n' : '  结论：还有未通过项，先修上面标 ✗ 的\n');
  if (!out.ok) process.exitCode = 1;
}

/* ── gen-bing：生成 Bing XML 验证文件 ─────────────────────── */
function cmdGenBing() {
  const token = arg('token');
  if (!token) {
    console.error('用法：node tools/seo-submit.mjs gen-bing --token=<Bing 提供的文件名或内容>');
    console.error('Bing 后台 → 添加网站 → 验证 → XML 文件验证，会给你一个文件名或一段 XML 内容');
    process.exitCode = 1;
    return;
  }
  const outName = 'BingSiteAuth.xml';
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<users>\n  <user>' + token + '</user>\n</users>\n';
  const p = path.join(ROOT, outName);
  fs.writeFileSync(p, xml, 'utf8');
  console.log('已生成 ' + outName);
  console.log('内容：\n' + xml);
  console.log('提交后验证地址：' + SITE + '/' + outName);
  console.log('\n注意：把这个文件提交到 git（它是验证凭据，要让 Netlify 发出去）');
}

/* ── gen-google：生成 Google HTML 标签验证片段 ─────────────── */
function cmdGenGoogle() {
  const token = arg('token');
  if (!token) {
    console.error('用法：node tools/seo-submit.mjs gen-google --token=<google-site-verification=xxxx>');
    process.exitCode = 1;
    return;
  }
  const line = '<meta name="google-site-verification" content="' + token + '">';
  console.log('把下面这行加到 index.html 的 <head> 里（放在 <meta name="theme-color"> 之后）：\n');
  console.log('  ' + line);
  console.log('\n加完后跑一次构建验证：');
  console.log('  node tools/build-pages.mjs && node tools/fix-lastmod.js');
  console.log('  node tools/seo-submit.mjs check');
  console.log('\n注意：DNS 验证更稳（能覆盖 http/https 与 www/非www 全部变体），');
  console.log('      HTML 标签只验证你提交的那个确切 URL');
}

/* ── list：URL 分组结构 ───────────────────────────────────── */
function cmdList() {
  const smPath = path.join(ROOT, 'sitemap.xml');
  if (!fs.existsSync(smPath)) { console.error('先跑 node tools/build-pages.mjs'); process.exitCode = 1; return; }
  const xml = fs.readFileSync(smPath, 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  const groups = {};
  locs.forEach(l => {
    const key = l.replace(SITE + '/', '').split('/')[0] || '(根)';
    groups[key] = (groups[key] || 0) + 1;
  });
  console.log('\nsitemap URL 分组（共 ' + locs.length + ' 条）\n' + '─'.repeat(40));
  Object.entries(groups).sort((a, b) => b[1] - a[1])
    .forEach(([k, v]) => console.log('  ' + k.padEnd(14) + String(v).padStart(5) + ' 条   ' + (v / locs.length * 100).toFixed(1) + '%'));
  console.log('─'.repeat(40) + '\n');
}

function arg(name) {
  const hit = process.argv.find(a => a.startsWith('--' + name + '='));
  return hit ? hit.split('=').slice(1).join('=') : '';
}

const cmd = process.argv[2];
if (cmd === 'check') cmdCheck();
else if (cmd === 'gen-bing') cmdGenBing();
else if (cmd === 'gen-google') cmdGenGoogle();
else if (cmd === 'list') cmdList();
else {
  console.log('搜索收录提交助手\n' + '─'.repeat(40));
  console.log('  node tools/seo-submit.mjs check      检查提交就绪度');
  console.log('  node tools/seo-submit.mjs list       查看 URL 分组结构');
  console.log('  node tools/seo-submit.mjs gen-bing   --token=xxx   生成 Bing 验证文件');
  console.log('  node tools/seo-submit.mjs gen-google --token=xxx   生成 Google 验证标签');
}
