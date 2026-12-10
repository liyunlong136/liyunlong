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
  { id: 'hunyuan', name: '腾讯混元', url: 'https://cloud.tencent.com/document/product/1729/97731', kind: 'hunyuan' },
  /* 12-10 新增：MiniMax 官方定价页
     为什么加它：官网定价表大多 JS 渲染或超时（Google/xAI/Mistral/Cohere 超时，
     月之暗面与百炼的表格在 HTML 和 .md 里都是空的），静态抓取拿不到。
     MiniMax 这页是服务端渲染的完整 HTML 表格，能稳定解析。
     注意页面会 302 到 platform.minimax.cn/docs/pricing/overview，fetch 会自动跟随。 */
  { id: 'minimax', name: 'MiniMax 官方', url: 'https://platform.minimaxi.com/document/price', kind: 'minimax' },
  /* 12-10 新增：OpenRouter 聚合定价页
     为什么加它：官网定价表大多是 JS 渲染（Google/xAI/Mistral/Cohere 超时，
     月之暗面与百炼的表格在 HTML 和 .md 里都是空的），静态抓取拿不到。
     OpenRouter 提供结构化 JSON，368+ 个型号带精确价格与上下文。
     但它是「聚合站」，价格通常低于官网标价（渠道折扣），所以：
       ① 绝不用它覆盖 official 价 —— 官网标价才该用于预算
       ② 只用于「核对」：与站内现有值一致时，把 est 升级为 ref
       ③ 与站内值差得多时不动，并写进核对报告让人去查官网
     这样做的净效果：把「推算价」里能自证的那批降级为「折算价」，
     同时不引入任何来自折扣价的错误。 */
  { id: 'openrouter', name: 'OpenRouter 聚合定价', url: 'https://openrouter.ai/api/v1/models', kind: 'openrouter' }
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

/* ── OpenRouter：核对源，不覆盖已有价格 ─────────────────────────
   规则（12-10 定）：
     ① 只处理站内 priceConf === 'est' 的模型
     ② 站内 id 与 OpenRouter 型号 id 精确对上（不做模糊匹配，避免张冠李戴）
     ③ 两者价格差 ≤ 5% → 把该模型升级为 ref（折算价），写进 prices.json
     ④ 差 > 5% → 不动它，记进核对报告（这类要人工查官网）
     ⑤ 已是 official/ref 的模型一律不碰
   为什么要 ⑤：OpenRouter 是聚合渠道，价格常低于官网标价。
     拿它覆盖官网价，会让「预算」按折扣价算偏��。
     拿它覆盖站内 est 的价，同样可能把错的当成对的。
     所以它只能做「证实」：两边一致才算数。 */
var OR_REPORT = { upgraded: [], mismatched: [], unmatched: [] };

/* ── MiniMax 官方定价页（服务端渲染的 HTML 表格）──────────────
   页面结构（2026-12-10 实测）：
     <table>
       <thead><tr><th>模型</th><th>输入价格 元/百万 tokens</th>
                  <th>输出价格 元/百万 tokens</th><th>缓存读取</th></tr></thead>
       <tbody>
         <tr><td><strong>MiniMax-M4</strong></td>
             <td>5.00</td><td>20.00</td><td>0.30</td></tr>          ← 当前型号
         <tr><td>MiniMax-M3≤ 512k 输入 tokens 永久五折</td>
             <td>4.20 2.10</td><td>16.80 8.40</td>…</td></tr>       ← 历史型号，两档
       </tbody>
     </table>
   规则：
     · 型号名在第 1 格，取其中的 MiniMax-M* 型号标识
     · 「≤512k」行取该档价格；同一型号若有「>512k」行，用 ≤512k 那一档
       （绝大多数请求输入不超过 512k，且那是厂商的推荐档）
     · 一格里可能有「原价 折后价」两个数（永久五折），取第一个（原价）
       —— 原价才是对外报价，折扣是促销 */
function parseMiniMax(html, entries) {
  var tables = [];
  var idx = 0;
  while (true) {
    var s = html.indexOf('<table', idx);
    if (s < 0) break;
    var e = html.indexOf('</table>', s);
    if (e < 0) break;
    tables.push(html.slice(s, e + 8));
    idx = e + 8;
  }
  var found = {};   // 型号 → {in, out}
  tables.forEach(function (t) {
    var rows = [];
    var rowRe = /<tr>([\s\S]*?)<\/tr>/g, m;
    while ((m = rowRe.exec(t))) {
      var cells = [];
      var cellRe = /<td[^>]*>([\s\S]*?)<\/td>/g, cm;
      while ((cm = cellRe.exec(m[1]))) cells.push(String(cm[1]).replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim());
      if (cells.length >= 3) rows.push(cells);
    }
    rows.forEach(function (cells) {
      var nameRaw = cells[0];
      // 型号标识：MiniMax-M3.1-Flash / MiniMax-M3 / MiniMax-M2.5 …
      var idm = nameRaw.match(/MiniMax-M[\d.]+(?:-[A-Za-z0-9]+)?/);
      if (!idm) return;
      var id = idm[0].toLowerCase();     // minimax-m3.1-flash / minimax-m3 / minimax-m2.5
      // 只取 ≤512k 那一档；>512k 跳过
      if (/&gt;\s*512k|>\s*512k/.test(nameRaw)) return;
      if (found[id]) return;             // 已取过（第一张表优先 = 当前型号表）
      var numsIn = (cells[1].match(/\d+(?:\.\d+)?/g) || []).map(Number);
      var numsOut = (cells[2].match(/\d+(?:\.\d+)?/g) || []).map(Number);
      if (!numsIn.length || !numsOut.length) return;
      // 一格里「原价 折后价」并排时取第一个（原价）
      found[id] = { priceIn: numsIn[0], priceOut: numsOut[0] };
    });
  });
  var count = 0;
  Object.keys(found).forEach(function (id) {
    var f = found[id];
    if (!f.priceIn || !f.priceOut) return;
    put(entries, id, f.priceIn, f.priceOut, 'minimax', '每日同步：MiniMax 官方定价页（≤512k 档原价）', 'official');
    count++;
  });
  return count;
}
async function parseOpenRouter(text, entries) {
  var data;
  try { data = JSON.parse(text); } catch (e) { return 0; }
  var list = (data && data.data) || [];
  if (!list.length) return 0;

  // 精确索引：OpenRouter 型号尾段（小写）→ 价格。排除 batch/free 等变体
  var idx = {};
  list.forEach(function (o) {
    if (/:(batch|free|extended|online|flex|priority)$/.test(o.id)) return;
    var p = o.pricing || {};
    var pin = parseFloat(p.prompt), pout = parseFloat(p.completion);
    if (!pin && !pout) return;
    var tail = o.id.split('/').pop().toLowerCase();
    if (idx[tail]) return;   // 同名取先出现的一个
    idx[tail] = { priceIn: pin * 1e6 * FX, priceOut: pout * 1e6 * FX, orId: o.id };
  });

  // 读取站内模型（用于比对 est 模型的现值）
  var siteModels = [];
  try {
    var vm = await import('node:vm');
    var c = { window: {} }; vm.createContext(c);
    var FILES = ['models.js', 'models-extra-cn.js', 'models-extra-global.js', 'models-extra-2.js',
      'models-extra-global2.js', 'models-extra-global3.js', 'models-extra-global4.js',
      'models-extra-global5.js', 'models-extra-global6.js'];
    for (var i = 0; i < FILES.length; i++) {
      var code = await fs.readFile(path.join(ROOT, 'assets/js/data', FILES[i]), 'utf8');
      vm.runInContext(code, c, { filename: FILES[i] });
    }
    var w = c.window || {};
    siteModels = [].concat(w.MP_MODELS || [], w.MP_MODELS_EXTRA || [], w.MP_MODELS_GLOBAL2 || [],
      w.MP_MODELS_GLOBAL3 || [], w.MP_MODELS_GLOBAL4 || [], w.MP_MODELS_GLOBAL5 || [], w.MP_MODELS_GLOBAL6 || []);
  } catch (e) {
    console.warn('[warn] OpenRouter 核对：读不到站内模型数据，跳过');
    return 0;
  }

  var estModels = siteModels.filter(function (m) { return m.priceConf === 'est'; });
  var count = 0;
  estModels.forEach(function (m) {
    // 开源自托管模型价格本来就是 0（"0 API 账单"），不参与核对 ——
    // 否则会把 0 当成"两边一致"，写出 priceIn=0 的 ref 条目，是假数据
    if (!m.priceIn && !m.priceOut) { OR_REPORT.unmatched.push(m.id); return; }
    var o = idx[String(m.id).toLowerCase()];
    if (!o) { OR_REPORT.unmatched.push(m.id); return; }
    var dIn = m.priceIn ? Math.abs(o.priceIn - m.priceIn) / m.priceIn : 0;
    var dOut = m.priceOut ? Math.abs(o.priceOut - m.priceOut) / m.priceOut : 0;
    var diff = Math.max(dIn, dOut);
    if (diff <= 0.05) {
      // 两边一致 → 升级为折算价
      put(entries, m.id, m.priceIn, m.priceOut, 'openrouter',
        '与 OpenRouter 聚合定价页核对一致（差 ' + (diff * 100).toFixed(1) + '%），按渠道折算价标注', 'ref');
      OR_REPORT.upgraded.push({ id: m.id, diff: diff });
      count++;
    } else {
      OR_REPORT.mismatched.push({ id: m.id, site: [m.priceIn, m.priceOut], or: [+o.priceIn.toFixed(3), +o.priceOut.toFixed(3)], diff: diff });
    }
  });

  // 核对报告落盘，方便人工去查官网（脚本不自动改这些）
  try {
    var repPath = path.join(ROOT, '04-文档/价格核对报告.json');
    await fs.mkdir(path.dirname(repPath), { recursive: true });
    await fs.writeFile(repPath, JSON.stringify({
      generatedAt: new Date().toISOString(),
      rule: 'OpenRouter 只做核对：一致（≤5%）才升级为 ref；不一致的不动，留给人工查官网',
      upgraded: OR_REPORT.upgraded,
      mismatched: OR_REPORT.mismatched.sort(function (a, b) { return b.diff - a.diff; }),
      unmatched: OR_REPORT.unmatched
    }, null, 2), 'utf8');
  } catch (e) { }

  return count;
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
        : s.kind === 'minimax' ? parseMiniMax(text, entries)
        : s.kind === 'openrouter' ? await parseOpenRouter(text, entries)
        : parseDeepSeek(text, entries);
      report.push({ id: s.id, name: s.name, url: s.url, ok: n > 0, count: n, fetchedAt: new Date().toISOString() });
      console.log('[ok] ' + s.name + ' parsed=' + n);
      if (s.kind === 'openrouter') {
        console.log('     核对结果：升级为 ref ' + OR_REPORT.upgraded.length + ' 个 · 有差异未动 ' +
          OR_REPORT.mismatched.length + ' 个 · OpenRouter 无此型号 ' + OR_REPORT.unmatched.length + ' 个');
      }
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
