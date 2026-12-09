#!/usr/bin/env node
/* 价格同步：抓取各平台公开定价页，生成 assets/js/data/prices.js 与 prices.json
   用法：
     node tools/sync-prices.mjs --check   只检查，不写文件
     node tools/sync-prices.mjs --apply   写入（默认）
   设计原则：只覆盖能稳定解析的官方来源；解析失败就保留原值，不猜测。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_JS = path.join(ROOT, 'assets/js/data/prices.js');
const OUT_JSON = path.join(ROOT, 'assets/js/data/prices.json');
const FX = 7.1;
const UA = { 'user-agent': 'Mozilla/5.0 (ModelPick price sync; +local)', 'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8' };

const SOURCES = [
  { id: 'zhipu', name: '智谱开放平台', url: 'https://docs.bigmodel.cn/cn/guide/start/pricing.md', kind: 'zhipu' },
  { id: 'volc', name: '火山方舟', url: 'https://ark.volcengine.com/region:cn-beijing/docs/model-pricing.md', kind: 'volc' },
  { id: 'deepseek', name: 'DeepSeek 官方', url: 'https://api-docs.deepseek.com/quick_start/pricing', kind: 'deepseek' },
  { id: 'hunyuan', name: '腾讯混元', url: 'https://cloud.tencent.com/document/product/1729/97731', kind: 'hunyuan' }
];

function clean(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ').trim();
}
function num(s) {
  var t = String(s).replace(/[¥$,\s]/g, '').replace(/元.*$/, '');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return +t;
}
function put(entries, id, priceIn, priceOut, source, note, conf) {
  if (!id || priceIn == null || priceOut == null) return;
  if (priceIn < 0 || priceOut < 0) return;
  entries[id] = { priceIn: +priceIn.toFixed(3), priceOut: +priceOut.toFixed(3), source: source, conf: conf || 'official', note: note };
}

function parseZhipu(md, entries) {
  var map = {
    'GLM-5.3': 'glm-5.3', 'GLM-5.3-Flash': 'glm-5.3-flash', 'GLM-5.3-FlashX': 'glm-5.3-flashx',
    'GLM-5.2': 'glm-5.2', 'GLM-5.1': 'glm-5.1', 'GLM-4.7-Flash': 'glm-4.7-flash', 'GLM-4.7': 'glm-4.7',
    'GLM-5V-Turbo': 'glm-5v-turbo', 'GLM-OCR': 'glm-ocr'
  };
  var lines = md.split(/\r?\n/), seen = {}, count = 0;
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    if (!line.startsWith('|')) continue;
    var cells = line.split('|').map(function (s) { return s.trim(); });
    // ['', name, ctx, in, out, cacheStore, cacheHit, '']
    var name = cells[1], id = map[name];
    if (!id || seen[id]) continue;
    if (!/^\|?\s*-{2,}/.test(line) && cells.length >= 6) {
      var pIn = num(cells[3]), pOut = num(cells[4]);
      if (pIn === 0 && pOut === 0) { put(entries, id, 0, 0, 'zhipu', '官方免费'); seen[id] = 1; count++; }
      else if (pIn != null && pOut != null) { put(entries, id, pIn, pOut, 'zhipu', '每日同步：智谱官方价'); seen[id] = 1; count++; }
    }
  }
  return count;
}

function parseVolc(md, entries) {
  /* 2026-12-05：厂商页面改版
     ① 模型名从全小写改成标题式（Doubao-Seed-2.1-pro / Kimi-K3.1-Pro / GLM-5.3-Flash）
     ② 新增 GLM-5.4、Doubao-Seed-2.0-pro、Doubao-Seed-Character 等型号
     ③ 新增「在线推理（低延迟）/（低优）/批量推理」小节，表格列数也跟着变了
     做法：key 统一转小写比对，兼容两种写法；
     价格取「该行第一个数字=输入价」与「最后一个数字=输出价」，不再写死列号。 */
  var map = {};
  var add = function (page, id) { map[page.toLowerCase()] = id; };
  add('Doubao-Seed-Evolving', 'doubao-seed-evolving');
  add('Doubao-Seed-2.1-pro', 'doubao-seed-2.1-pro');
  add('Doubao-Seed-2.1-lite', 'doubao-seed-2.1-lite');
  add('Doubao-Seed-2.1-turbo', 'doubao-seed-2.1-turbo');
  add('Doubao-Seed-2.0-pro', 'doubao-seed-2.0-pro');
  add('Doubao-Seed-2.0-code', 'doubao-seed-2-code');
  add('Doubao-Seed-2.0-lite', 'doubao-seed-2.0-lite');
  add('Doubao-Seed-2.0-mini', 'doubao-seed-2.0-mini');
  add('Kimi-K3.1-Pro', 'kimi-k3.1-pro');
  add('GLM-5.3-Flash', 'glm-5.3-flash');
  add('GLM-5.2', 'glm-5.2');
  // 兼容旧写法（页面若改回全小写也能匹配）
  add('doubao-seed-evolving', 'doubao-seed-evolving');
  add('doubao-seed-2.1-pro', 'doubao-seed-2.1-pro');
  add('doubao-seed-2.1-lite', 'doubao-seed-2.1-lite');
  add('doubao-seed-2.1-turbo', 'doubao-seed-2.1-turbo');
  add('doubao-seed-2.0-pro', 'doubao-seed-2.0-pro');
  add('doubao-seed-2.0-code', 'doubao-seed-2-code');
  add('doubao-seed-2.0-lite', 'doubao-seed-2.0-lite');
  add('doubao-seed-2.0-mini', 'doubao-seed-2.0-mini');
  add('kimi-k3.1-pro', 'kimi-k3.1-pro');
  add('glm-5.3-flash', 'glm-5.3-flash');
  add('glm-5.2', 'glm-5.2');

  var lines = md.split(/\r?\n/), on = false, seen = {}, count = 0;
  /* 2026-12-09 修：输出价取错列
     问题：原实现取「该行最后一个数字」当输出价。厂商表格末尾多了一列
           「缓存存储 元/M token/小时」，值恒为 0.017，导致所有火山方舟
           模型的输出价被写成 0.017（价格同步静默出错，线上不可见）。
     原因：表格列 = 模型名 | 条件 | 输入(非音频) | 输入(音频) | 缓存命中(非音频)
                | 缓存命中(音频) | 输出 | 缓存存储
     修法：按表头定位「输出」列，取该列的值；表头认不出来时，
           再退回「倒数第二个数字」（跳过末尾的缓存存储列）。 */
  var OUT_COL = -1;   // 动态识别出的「输出」列下标
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    if (line.indexOf('在线推理（常规）') >= 0) { on = true; continue; }
    if (on && /^#{1,3}\s/.test(line) && line.indexOf('在线推理') < 0) { on = false; continue; }
    if (!on || !line.startsWith('|')) continue;
    var cells = line.split('|').map(function (s) { return s.trim(); });
    // 表头行：找「输出」所在的列下标
    if (OUT_COL < 0 && cells.indexOf('输出') >= 0) { OUT_COL = cells.indexOf('输出'); continue; }
    var name = cells[1];
    // 「^^」是分层定价的续行（同一模型不同输入长度档位），跳过
    if (!name || name.indexOf('^^') >= 0) continue;
    var id = map[name.toLowerCase()];
    if (!id || seen[id]) continue;
    var pIn = null, pOut = null;
    if (OUT_COL > 0) {
      // 输入列 = 「输入」之后、缓存命中之前的第一个数值列
      // 简化：取 cells[2]（输入·非音频）与 OUT_COL 位置的输出价
      pIn = num(cells[2]);
      pOut = num(cells[OUT_COL]);
    }
    if (pIn == null || pOut == null) {
      // 兜底：取该行数值列的第一个与倒数第二个（跳过末尾的缓存存储列）
      var nums = [];
      for (var c = 2; c < cells.length - 1; c++) {
        var v = num(cells[c]);
        if (v != null) nums.push(v);
      }
      if (nums.length < 2) continue;
      pIn = nums[0];
      pOut = nums[nums.length - 2];
    }
    put(entries, id, pIn, pOut, 'volc', '每日同步：火山方舟在线推理价');
    seen[id] = 1; count++;
  }
  return count;
}

function parseHunyuan(html, entries) {
  var t = clean(html);
  var m = t.match(/Hunyuan-a13b\s*输入：([\d.]+)元\s*输出：([\d.]+)元/);
  if (!m) return 0;
  put(entries, 'hunyuan-a13b', +m[1], +m[2], 'hunyuan', '每日同步：腾讯云刊例价');
  return 1;
}

function parseDeepSeek(html, entries) {
  /* 2026-12-05：页面结构变了
     旧版：INPUT(CACHE MISS) 与 OUTPUT 两段紧挨着，可以一条正则匹配。
     新版：中间插入了 INPUT(CACHE HIT) 一段，两段不再相邻 → 旧正则失效。
     改法：分成两条正则分别抓「缓存未命中输入价」和「输出价」，
     每段里第一个数是 Flash、第二个数是 Pro（均为空闲时段价）。 */
  var t = clean(html);
  var miss = t.match(/1M INPUT TOKENS \(CACHE MISS\)\s*OFF-PEAK\s*\$([\d.]+)\s*\$([\d.]+)/i);
  var out = t.match(/1M OUTPUT TOKENS\s*OFF-PEAK\s*\$([\d.]+)\s*\$([\d.]+)/i);
  if (!miss || !out) return 0;
  var n = 0;
  put(entries, 'deepseek-flash', +miss[1] * FX, +out[1] * FX, 'deepseek', '每日同步：官方 USD 价 × 7.1（空闲时段）');
  n++;
  put(entries, 'deepseek-v4-pro', +miss[2] * FX, +out[2] * FX, 'deepseek', '每日同步：官方 USD 价 × 7.1（空闲时段）');
  n++;
  return n;
}

async function fetchText(url) {
  var r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000), redirect: 'follow' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return await r.text();
}

async function main() {
  var apply = process.argv.indexOf('--check') < 0;
  var entries = {}, report = [];
  // 先读旧值：某个来源解析失败时保留上一次的价格，不让它消失
  try {
    var old = JSON.parse(await fs.readFile(OUT_JSON, 'utf8'));
    if (old && old.entries) entries = Object.assign({}, old.entries);
  } catch (e) { }
  for (var i = 0; i < SOURCES.length; i++) {
    var s = SOURCES[i];
    try {
      var text = await fetchText(s.url);
      var n = s.kind === 'zhipu' ? parseZhipu(text, entries)
        : s.kind === 'volc' ? parseVolc(text, entries)
        : s.kind === 'hunyuan' ? parseHunyuan(text, entries)
        : parseDeepSeek(text, entries);
      report.push({ id: s.id, name: s.name, url: s.url, ok: n > 0, count: n, fetchedAt: new Date().toISOString() });
      console.log('[ok] ' + s.name + ' parsed=' + n);
    } catch (e) {
      report.push({ id: s.id, name: s.name, url: s.url, ok: false, count: 0, error: String(e.message || e) });
      console.log('[fail] ' + s.name + ': ' + (e.message || e));
    }
  }
  var payload = {
    updatedAt: new Date().toISOString(),
    fx: FX,
    entries: entries,
    sources: report
  };
  var json = JSON.stringify(payload, null, 2);
  var js = '/* 自动生成：node tools/sync-prices.mjs --apply */\nwindow.MP_PRICES = ' + json + ';\n';
  var okCount = report.filter(function (r) { return r.ok; }).length;
  var failCount = report.length - okCount;
  /* 防护：如果所有来源都解析失败（多半是厂商改版或网络问题），
     绝不能写文件——否则会把「一个价格都抓不到」的结果覆盖上去，
     线上价格直接归零。直接退出并让 CI 报错，比写坏数据好。 */
  if (okCount === 0) {
    console.error('[abort] 所有来源都解析失败（' + failCount + '/' + report.length + '），不写入文件，保留原价格');
    report.forEach(function (r) {
      console.error('  - ' + r.name + ': ' + (r.error || ('parsed=0（页面结构可能已改版）')));
    });
    process.exitCode = 3;
    return;
  }
  if (failCount > 0) {
    console.warn('[warn] ' + failCount + ' 个来源未解析到价格：' +
      report.filter(function (r) { return !r.ok; }).map(function (r) { return r.name; }).join('、') +
      '（其余来源已更新，这几个保留上次的价格）');
  }
  if (apply) {
    await fs.writeFile(OUT_JSON, json, 'utf8');
    await fs.writeFile(OUT_JS, js, 'utf8');
    // 价格历史：每次同步追加一条快照，供"价格是否在降"曲线使用
    const HIST_FILE = path.join(ROOT, 'assets/js/data/price-history.json');
    let hist = [];
    try { hist = JSON.parse(await fs.readFile(HIST_FILE, 'utf8')); } catch (e) { hist = []; }
    if (!Array.isArray(hist)) hist = [];
    const day = payload.updatedAt.slice(0, 10);
    if (!hist.length || hist[hist.length - 1].date !== day) {
      hist.push({ date: day, at: payload.updatedAt, entries: entries });
      // 只保留最近 90 天
      const cutoff = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
      hist = hist.filter(h => h.date >= cutoff);
      await fs.writeFile(HIST_FILE, JSON.stringify(hist, null, 0), 'utf8');
      console.log('price history: ' + hist.length + ' days');
    }
    console.log('wrote ' + Object.keys(entries).length + ' prices -> ' + path.relative(ROOT, OUT_JS));
  } else {
    console.log(JSON.stringify(entries, null, 2));
  }
  var failed = report.filter(function (r) { return !r.ok; });
  if (failed.length === SOURCES.length) process.exitCode = 2;
}

main().catch(function (e) { console.error(e); process.exit(1); });
