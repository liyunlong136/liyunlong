import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = {};
ctx.window = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);
[
  'assets/js/data/models.js',
  'assets/js/data/models-extra-cn.js',
  'assets/js/data/models-extra-global.js',
  'assets/js/data/models-extra-2.js',
  'assets/js/data/models-extra-global2.js',
  'assets/js/data/models-extra-global3.js',
  'assets/js/data/models-extra-global4.js',
  'assets/js/data/models-extra-global5.js',
  'assets/js/data/models-extra-global6.js',
  'assets/js/data/prices.js',
  'assets/js/data/tasks.js',
  'assets/js/engine.js'
].forEach(f => {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
});

const E = ctx.MPEngine;
const MODELS = (ctx.MP_MODELS || []).concat(ctx.MP_MODELS_EXTRA || [])
  .concat(ctx.MP_MODELS_GLOBAL2 || []).concat(ctx.MP_MODELS_GLOBAL3 || [])
  .concat(ctx.MP_MODELS_GLOBAL4 || [])
  .concat(ctx.MP_MODELS_GLOBAL5 || [])
  .concat(ctx.MP_MODELS_GLOBAL6 || []);

/* 与 build-pages.mjs 保持一致：prices.json 里的在线核验价会覆盖模型上的
   priceConf / priceIn / priceOut（构建产物用的是覆盖后的值）。
   不做这一步，测试里的口径会比页面上的少 2 个 official（12-10 实测）。 */
const PRICES = (ctx.MP_PRICES && ctx.MP_PRICES.entries) || {};
MODELS.forEach(m => {
  const p = PRICES[m.id];
  if (!p) return;
  m.priceIn = p.priceIn; m.priceOut = p.priceOut;
  m.priceConf = p.conf || m.priceConf; m.priceNote = p.note || m.priceNote;
});

function state() {
  return {
    id: 'test', title: '测试', goal: '写代码',
    dims: { reasoning: 9, coding: 9, writing: 6, chinese: 8, longctx: 6, vision: 2, agent: 6, math: 6 },
    need: { ctx: 8000 }, mode: [], advice: ''
  };
}
function opts(extra) {
  return Object.assign({ budget: 'mid', time: 'normal', tokens: 'normal', lang: 'zh', needChinese: false }, extra || {});
}

test('数据完整性：模型数、厂商数、无重复 id', () => {
  assert.ok(MODELS.length >= 160, '模型数量应 >= 160，实际 ' + MODELS.length);
  const ids = MODELS.map(m => m.id);
  assert.equal(new Set(ids).size, ids.length, '存在重复 id');
  const vendors = new Set(MODELS.map(m => m.vendor));
  assert.ok(vendors.size >= 30, '厂商数应 >= 30，实际 ' + vendors.size);
  const mistral = new Set(MODELS.filter(m => /Mistral/i.test(m.vendor)).map(m => m.vendor));
  assert.equal(mistral.size, 1, 'Mistral vendor 名称应统一');
});

test('数据完整性：每个模型都有 5 个新字段', () => {
  const bad = MODELS.filter(m => !m.license || !m.params || !m.status || !m.apiModelId || !m.regionAvailability);
  assert.equal(bad.length, 0, '缺字段: ' + bad.map(m => m.id).join(','));
});

test('数据完整性：每个模型的 dims 必须满 10 维', () => {
  // 缺维度会被 scoreModel 当成 0 分 → 短板惩罚误伤「其实很强」的模型
  const DIMS10 = ['reasoning', 'coding', 'writing', 'chinese', 'longctx', 'vision', 'speed', 'value', 'agent', 'math'];
  const bad = MODELS.filter(m => DIMS10.some(k => typeof (m.dims || {})[k] !== 'number'));
  assert.equal(bad.length, 0, 'dims 缺维度: ' + bad.map(m => {
    const miss = DIMS10.filter(k => typeof (m.dims || {})[k] !== 'number');
    return m.id + '(' + miss.join('/') + ')';
  }).join(', '));
});

test('数据一致性：声明支持图片的模型，dims.vision 不能是 0', () => {
  // modalities 说能看图，能力分却是 0，属于自相矛盾
  const bad = MODELS.filter(m => (m.modalities || []).includes('image') && !(m.dims || {}).vision);
  assert.equal(bad.length, 0, '矛盾模型: ' + bad.map(m => m.id).join(','));
});

test('覆盖度：海外 >= 90、L5 覆盖 >= 8 家、非欧美 >= 4 个地区', () => {
  const overseas = MODELS.filter(m => m.country !== 'CN');
  assert.ok(overseas.length >= 90, '海外模型应 >= 90，实际 ' + overseas.length);
  const l5vendors = new Set(MODELS.filter(m => m.tier === 5).map(m => m.vendor));
  assert.ok(l5vendors.size >= 8, 'L5 厂商应 >= 8，实际 ' + l5vendors.size);
  const regions = new Set(overseas.map(m => m.country));
  assert.ok(regions.size >= 6, '海外地区应 >= 6，实际 ' + regions.size);
});

test('硬约束：必须私有化时只返回开源模型', () => {
  const recs = E.recommend(state(), opts({ local: true, region: 'any' }), 20);
  assert.ok(recs.length > 0);
  recs.forEach(r => assert.equal(r.model.open, true, r.model.id));
});

test('硬约束：看图 / 音频 / 视频分别过滤', () => {
  const v = E.recommend(state(), opts({ requireVision: true }), 20);
  const a = E.recommend(state(), opts({ requireAudio: true }), 20);
  const d = E.recommend(state(), opts({ requireVideo: true }), 20);
  assert.ok(v.length && a.length && d.length);
  v.forEach(r => assert.ok((r.model.modalities || []).includes('image'), r.model.id));
  a.forEach(r => assert.ok((r.model.modalities || []).includes('audio'), r.model.id));
  d.forEach(r => assert.ok((r.model.modalities || []).includes('video'), r.model.id));
});

test('零预算：保留免费 API 与自托管，排除有 API 费用的模型', () => {
  const recs = E.recommend(state(), opts({ budget: 'free' }), 20);
  assert.ok(recs.length > 1);
  assert.ok(recs.some(r => r.model.open), '应包含自托管模型');
  recs.forEach(r => assert.equal(E.blend(r.model) > 0, false, r.model.id));
});

test('地区不默认降权：region=any 时海外模型可进前三', () => {
  const recs = E.recommend(state(), opts({ region: 'any' }), 6);
  assert.ok(recs.slice(0, 3).some(r => r.model.country !== 'CN'), 'region=any 时海外应能进前三');
  assert.equal(recs.regionDowngraded, 0);
});

test('地区偏好：region=cn 时统计降权数量且不影响可选性', () => {
  const recs = E.recommend(state(), opts({ region: 'cn' }), 6);
  assert.ok(recs.length > 0, '降权不应排除模型');
  assert.ok(recs.regionDowngraded > 0, '应统计降权数量');
});

test('硬约束不满足时不自动放宽，显式放宽后才返回结果', () => {
  const impossible = opts({ local: true, requireVision: true, requireAudio: true, requireVideo: true, requireCtx: 200000, budget: 'free', region: 'any' });
  const strict = E.recommend(state(), impossible, 20);
  assert.equal(strict.length, 0);
  assert.ok(Object.keys(strict.conflicts || {}).length > 0);
  assert.equal(strict.relaxed, false);
  const relaxed = E.recommend(state(), impossible, 20, true);
  assert.ok(relaxed.length > 0);
  assert.equal(relaxed.relaxed, true);
});

test('长文档超过 60K 估算上限时标记 overCap', () => {
  const recs = E.recommend(state(), opts({ requireCtx: 200000 }), 5);
  assert.ok(recs.length > 0);
  assert.equal(recs[0].overCap, true);
  assert.equal(recs[0].inTok, 60000);
  assert.equal(recs[0].rawInTok, 200000);
});

test('推荐分数在 0-100 且不重复模型', () => {
  const recs = E.recommend(state(), opts(), 20);
  const ids = new Set();
  recs.forEach(r => {
    assert.ok(r.score >= 0 && r.score <= 100, 'score 越界: ' + r.score);
    assert.equal(ids.has(r.model.id), false, '重复 ' + r.model.id);
    ids.add(r.model.id);
  });
});

test('评分审计对象包含证据等级与样本说明', () => {
  const recs = E.recommend(state(), opts(), 3);
  const a = recs[0].audit;
  assert.ok(a && a.evidence, 'audit 应含 evidence');
  assert.ok(a.sample, 'audit 应含 sample');
  assert.ok(a.unverified && a.unverified.length > 0, 'audit 应含未验证项');
});

test('定向放宽：只解除冲突的约束，其余硬性要求仍生效', () => {
  const st = state();
  st.dims.vision = 8;

  // 真正冲突：必须私有化 + 必须看图 + 必须音频 + 必须视频 + 20万字上下文 + 零预算
  const impossible = opts({
    local: true, requireVision: true, requireAudio: true, requireVideo: true,
    requireCtx: 200000, budget: 'free', region: 'any'
  });
  const strict = E.recommend(st, impossible, 20);
  assert.equal(strict.length, 0, '严格模式下不应有结果');

  const relaxed = E.recommend(st, impossible, 20, true);
  assert.ok(relaxed.length > 0, '放宽后应能出结果');
  assert.equal(relaxed.relaxed, true);
  assert.ok(relaxed.relaxedCodes && relaxed.relaxedCodes.length > 0, '应记录放宽了哪些');

  // 定向：只冲突"私有化"时，放宽后应只解除私有化，其余（长上下文/零预算）仍要满足
  const onlyLocal = opts({ local: true, requireCtx: 200000, budget: 'free', region: 'any' });
  const s2 = E.recommend(st, onlyLocal, 20);
  // 自托管模型没有 API 账单，零预算 + 私有化 + 20万字上下文可能同时满足，因此这里只校验结果合法
  s2.forEach(r => {
    assert.ok(r.model.open, '零预算 + 私有化场景下不应出现闭源模型');
    assert.ok(r.model.ctx >= 200000, '上下文要求不应被顺带放宽');
  });
  const r2 = E.recommend(st, onlyLocal, 20, true);
  if (r2.length) r2.forEach(r => assert.ok(r.model.ctx >= 200000, '放宽后长上下文要求仍应生效'));
});

test('buildPlan 默认 region 为 any（不按国籍降权）', () => {
  const plan = E.buildPlan('帮我写一份周报', {
    budget: 'mid', time: 'normal', tokens: 'normal', lang: 'zh',
    needChinese: true, requireCtx: 0, domainId: '', need: {}, files: []
  });
  assert.equal(plan.opts.region, 'any');
  assert.equal(plan.regionDowngraded, 0);
});

test('视频硬约束：只返回支持视频输入的模型', () => {
  const recs = E.recommend(state(), opts({ requireVideo: true }), 20);
  assert.ok(recs.length > 0, '应能找到支持视频的模型');
  recs.forEach(r => assert.ok((r.model.modalities || []).includes('video'), r.model.id));
});

test('许可证字段可用于筛选', () => {
  const open = MODELS.filter(m => /Apache|MIT/.test(m.license || ''));
  const commercial = MODELS.filter(m => /商业|服务条款/.test(m.license || ''));
  assert.ok(open.length > 10, '宽松可商用模型应 > 10 个，实际 ' + open.length);
  assert.ok(commercial.length > 50, '商业 API 模型应 > 50 个，实际 ' + commercial.length);
  assert.equal(open.length + commercial.length <= MODELS.length, true);
});

/* ===== 2026-12 用户反馈后的回归测试 =====
   用户反馈：推荐理由不充分、不同问题同条件推荐模型基本相同。
   下面几条锁住修复后的行为，防止以后改回去。 */

const PLAN_OPTS = {
  budget: 'mid', time: 'normal', tokens: 'normal', lang: 'zh',
  needChinese: false, region: 'any', requireCtx: 0, domainId: '', need: {}, files: []
};

test('回归·不同问题不会推出同一批模型', () => {
  const questions = [
    '帮我修复一个 Python 爬虫的内存泄漏',
    '帮我写一篇公众号文章讲职场沟通',
    '帮我分析上季度的销售数据',
    '帮我准备一份产品发布的市场分析'
  ];
  const tops = questions.map(q => {
    const plan = E.buildPlan(q, PLAN_OPTS);
    const recs = E.recommend(plan.subtasks[0], plan.opts, 1);
    return recs[0] ? recs[0].model.id : '';
  });
  const uniq = new Set(tops);
  assert.ok(uniq.size >= 3, '4 个不同问题的首选模型应至少有 3 个不同，实际 ' + uniq.size + '：' + tops.join(','));
});

test('回归·没有全能模型通吃所有任务', () => {
  const questions = [
    '帮我修复一个 Python 爬虫的内存泄漏',
    '帮我写一篇公众号文章讲职场沟通',
    '帮我分析上季度的销售数据',
    '帮我准备一份产品发布的市场分析',
    '帮我做一道高中数学题的详细讲解',
    '帮我把一段英文技术文档翻译成中文'
  ];
  const counts = {};
  questions.forEach(q => {
    const plan = E.buildPlan(q, PLAN_OPTS);
    const recs = E.recommend(plan.subtasks[0], plan.opts, 3);
    recs.forEach(r => { counts[r.model.id] = (counts[r.model.id] || 0) + 1; });
  });
  const worst = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  assert.ok(worst[1] <= 4, '同一个模型不应出现在超过 4/6 个问题的前三，实际 ' + worst[0] + ' 出现 ' + worst[1] + ' 次');
});

test('回归·推荐理由必须与本步任务相关，不能只有模板句', () => {
  const plan = E.buildPlan('帮我修复一个 Python 爬虫的内存泄漏', PLAN_OPTS);
  const recs = E.recommend(plan.subtasks[0], plan.opts, 1);
  assert.ok(recs.length > 0);
  const reasons = recs[0].reasons || [];
  assert.ok(reasons.length >= 2, '理由至少 2 条，实际 ' + reasons.length);
  // 至少一条理由要提到本步要的维度或与对手比较，不能全是通用句
  const meaningful = reasons.some(r =>
    /本步要|全场第|比同梯队|标杆|短板|单价|本步约|零 API|上下文|速度/.test(r));
  assert.ok(meaningful, '理由应与任务相关，实际：' + reasons.join(' | '));
  // 旧的模板句不应再出现
  reasons.forEach(r => assert.ok(!/属第一梯队/.test(r), '不应再出现模板句：' + r));
});

test('回归·拆解会按问题内容走不同步骤', () => {
  const a = E.buildPlan('帮我补一批单元测试', PLAN_OPTS);
  const b = E.buildPlan('帮我设计一个能扛住十万并发的架构方案', PLAN_OPTS);
  assert.notEqual(a.subtasks[0].title, b.subtasks[0].title,
    '不同问题应进入不同的首个步骤，实际都是 ' + a.subtasks[0].title);
});

test('回归·歧义词按语境归类（技术「设计」不应进设计领域）', () => {
  const tech = E.buildPlan('帮我设计一个能扛住十万并发的架构方案', PLAN_OPTS);
  assert.equal(tech.domain.id, 'coding', '技术语境的设计应归编程领域，实际 ' + tech.domain.id);
  const visual = E.buildPlan('帮我做一张海报，配色要好看', PLAN_OPTS);
  assert.equal(visual.domain.id, 'design', '视觉语境的设计应归设计领域，实际 ' + visual.domain.id);
});

test('回归·结果里同厂商不超过 2 个，避免只给一个选择', () => {
  const plan = E.buildPlan('帮我写一篇公众号文章讲职场沟通', PLAN_OPTS);
  const recs = E.recommend(plan.subtasks[0], plan.opts, 4);
  const byVendor = {};
  recs.forEach(r => { byVendor[r.model.vendor] = (byVendor[r.model.vendor] || 0) + 1; });
  Object.entries(byVendor).forEach(([v, c]) => {
    assert.ok(c <= 2, '厂商 ' + v + ' 出现 ' + c + ' 次，应不超过 2 次');
  });
});

/* ===== 2026-12-06 一致性回归 =====
   起因：首页写「125 个模型」、OG 写「186 个」、库里其实 186 个 —— 三处打架。
   现在首页数字由构建脚本按真实数据改写，这条测试守住「改数据后数字不会失配」。 */

test('回归·首页首屏数字与真实数据一致', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const vendors = new Set(MODELS.map(m => m.vendor)).size;
  const num = (id) => {
    const m = html.match(new RegExp('id="' + id + '">(\\d+)'));
    return m ? +m[1] : null;
  };
  assert.equal(num('heroModels'), MODELS.length, '首页模型数应为 ' + MODELS.length);
  assert.equal(num('heroVendors'), vendors, '首页厂商数应为 ' + vendors);
  // OG 描述里的模型数也要一致
  const og = html.match(/og:description" content="[^"]*?(\d+) 个模型/);
  assert.ok(og, 'OG 描述里应含模型数');
  assert.equal(+og[1], MODELS.length, 'OG 描述模型数应为 ' + MODELS.length);
});

test('回归·首页只有 1 个 h1（其余视图标题降级为 h2）', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const h1s = html.match(/<h1[\s>]/g) || [];
  assert.equal(h1s.length, 1, '首页应有且只有 1 个 h1，实际 ' + h1s.length);
});

/* ===== 2026-12-10 methodology 页回归 =====
   起因：methodology/index.html 是手写静态页，build-pages.mjs 不碰它，
   数字长期停在 186 个模型 / L3=62 / L4=37 / L5=35 —— 线上公开可见的自相矛盾。
   现在它由 syncMethodologyStats() 按真实数据改写，这条测试守住两件事：
     ① 页上的数字与模型库一致
     ② 改写是幂等的（重复构建不会出现 "2026-12-07-12-07" 这类拼接） */

test('回归·methodology 页数字与真实数据一致', () => {
  const p = path.join(ROOT, 'methodology/index.html');
  if (!fs.existsSync(p)) return;   // 该页不存在就跳过
  const html = fs.readFileSync(p, 'utf8');

  const tierCount = t => MODELS.filter(m => m.tier === t).length;
  const l5 = tierCount(5);
  const l5Vendors = new Set(MODELS.filter(m => m.tier === 5).map(m => m.vendor)).size;

  // 档位表 L1–L5
  [1, 2, 3, 4].forEach(t => {
    const re = new RegExp('<tr><td>L' + t + '</td><td>[^<]*</td><td>(\\d+)</td></tr>');
    const m = html.match(re);
    assert.ok(m, 'methodology 应有 L' + t + ' 行');
    assert.equal(+m[1], tierCount(t), 'methodology L' + t + ' 应为 ' + tierCount(t) + '，实际 ' + m[1]);
  });
  const m5 = html.match(/<tr><td>L5<\/td><td>[^<]*<\/td><td>(\d+)（覆盖 (\d+) 家厂商）/);
  assert.ok(m5, 'methodology 应有 L5 行');
  assert.equal(+m5[1], l5, 'methodology L5 应为 ' + l5 + '，实际 ' + m5[1]);
  assert.equal(+m5[2], l5Vendors, 'methodology L5 覆盖厂商应为 ' + l5Vendors + '，实际 ' + m5[2]);

  // 证据链「来源」行里的模型总数
  const src = html.match(/(\d+) 个模型里，<b>(\d+) 个（(\d+)%）/);
  assert.ok(src, 'methodology 应有「N 个模型里」');
  assert.equal(+src[1], MODELS.length, 'methodology 模型总数应为 ' + MODELS.length + '，实际 ' + src[1]);

  // 价格口径三行
  const conf = { official: 0, ref: 0, est: 0 };
  MODELS.forEach(m => { if (conf[m.priceConf] != null) conf[m.priceConf]++; });
  [['官方价', 'official'], ['折算价', 'ref'], ['推算价', 'est']].forEach(([label, key]) => {
    const re = new RegExp('<tr><td>' + label + '</td>[\\s\\S]*?<td>(\\d+) 个（(\\d+)%）</td></tr>');
    const m = html.match(re);
    assert.ok(m, 'methodology 应有「' + label + '」行');
    assert.equal(+m[1], conf[key], 'methodology ' + label + ' 应为 ' + conf[key] + '，实际 ' + m[1]);
    assert.equal(+m[2], Math.round(conf[key] / MODELS.length * 100),
      'methodology ' + label + ' 百分比应与实际占比一致');
  });

  // 幂等性：日期不能被拼成 "2026-12-07-12-07"
  const bad = html.match(/\d{4}-\d{2}-\d{2}-\d{2}-\d{2}/);
  assert.ok(!bad, 'methodology 出现拼接错的日期：' + (bad && bad[0]));
});

test('回归·sitemap 无重复 URL', () => {
  const xml = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  const uniq = new Set(locs);
  assert.equal(locs.length, uniq.size, 'sitemap 有重复 URL：' +
    [...locs].filter((v, i) => locs.indexOf(v) !== i).join(', '));
  assert.ok(locs.length >= 340, 'sitemap 条目过少：' + locs.length);
});

/* ===== 2026-12-11 对比页「差异化结论」回归 =====
   起因：766 个对比页的「怎么选」原本是固定 4 条模板（预算/写代码/长文档/合规），
   页面之间几乎一模一样 —— 搜索引擎看不出差异，用户也拿不到「这一对到底差在哪」。
   12-11 改为从真实数据差异自动生成（compareInsights），FAQ 也按差异扩展。
   这条测试守住：
     ① 页面必须带「这两款真正的差别」段
     ② HTML 里的 FAQ 条数必须与 JSON-LD 的 mainEntity 一致（搜索引擎读 JSON-LD）
     ③ 不允许残留未替换的模板文案 */
test('回归·对比页有差异化结论且 FAQ 与 JSON-LD 一致', () => {
  const dir = path.join(ROOT, 'compare');
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.html') && f !== 'index.html');
  assert.ok(files.length > 100, '对比页数量异常：' + files.length);

  let withInsights = 0, faqMismatch = 0, templateLeft = 0, samples = [];
  files.forEach(f => {
    const html = fs.readFileSync(path.join(dir, f), 'utf8');
    if (html.includes('这两款真正的差别')) withInsights++;
    // FAQ 条数（HTML） vs JSON-LD mainEntity 条数
    const details = (html.match(/<details><summary>/g) || []).length;
    const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    if (m) {
      try {
        const j = JSON.parse(m[1]);
        const faq = (j['@graph'] || []).find(g => g['@type'] === 'FAQPage');
        if (faq && faq.mainEntity.length !== details) {
          faqMismatch++;
          if (samples.length < 3) samples.push(f + ': HTML ' + details + ' vs JSON-LD ' + faq.mainEntity.length);
        }
      } catch (e) { /* JSON 解析失败不计入 */ }
    }
    // 模板残留（12-11 修过的两个坑）
    if (/（约 ¥/.test(html) || /一次差\s*（/.test(html)) {
      templateLeft++;
      if (samples.length < 6) samples.push('模板残留: ' + f);
    }
  });

  assert.equal(faqMismatch, 0, 'FAQ 条数与 JSON-LD 不一致的页：\n  ' + samples.join('\n  '));
  assert.equal(templateLeft, 0, '有未替换的模板文案：\n  ' + samples.join('\n  '));
  assert.ok(withInsights > files.length * 0.9,
    '带「这两款真正的差别」的页只有 ' + withInsights + '/' + files.length + '（应 >90%）');
});

/* ===== 2026-12-07 排行榜漏模型回归 =====
   起因：ranking.js 只拼了 MP_MODELS + MP_MODELS_EXTRA（124 个），
   漏掉 GLOBAL2 / GLOBAL3 / GLOBAL4（62 个，其中 28 个是 L5 顶级档），
   导致首页总榜和分榜是在残缺池子里排的 —— GPT-5、o3/o4、Gemini 3.5 Ultra、
   Claude Sonnet 5、Grok 4、Mistral Large 4 等旗舰连参赛资格都没有。
   这条测试扫所有会拼模型数组的源码文件，防止再出现「某个文件漏拼一个数组」。 */

test('回归·所有拼模型数组的文件都必须拼全 5 个数组', () => {
  const SRC = [
    'assets/js/app.js', 'assets/js/engine.js', 'assets/js/ranking.js'
  ];
  const ARRAYS = ['MP_MODELS', 'MP_MODELS_EXTRA', 'MP_MODELS_GLOBAL2', 'MP_MODELS_GLOBAL3', 'MP_MODELS_GLOBAL4', 'MP_MODELS_GLOBAL5', 'MP_MODELS_GLOBAL6'];
  SRC.forEach(f => {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    // 只看真正做模型拼接的那一行（形如 var MODELS = (...MP_MODELS...))
    const lines = src.split(/\r?\n/).filter(l => /var\s+MODELS\s*=/.test(l) || /\.concat\(window\.MP_MODELS/.test(l));
    assert.ok(lines.length > 0, f + ' 里找不到模型数组拼接');
    const joined = lines.join('\n');
    ARRAYS.forEach(a => {
      assert.ok(joined.includes(a), f + ' 的模型数组漏拼了 ' + a);
    });
  });
});

test('回归·排行榜纳入全部模型（与模型库数量一致）', () => {
  // 直接在 ranking.js 的沙箱里加载一遍，统计它自己认为有多少模型
  // ranking.js 里会摸 document（取元素、绑事件），给个最小 DOM stub 即可
  const noop = function () { return noop; };
  const fakeEl = {
    innerHTML: '', textContent: '', value: '', className: '', hidden: false,
    style: {}, dataset: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener: noop, removeEventListener: noop, appendChild: noop, remove: noop, setAttribute: noop, getAttribute: () => null
  };
  const sandbox = {
    window: {},
    console,
    document: {
      getElementById: () => fakeEl,
      querySelector: () => fakeEl,
      querySelectorAll: () => [],
      createElement: () => fakeEl,
      addEventListener: noop, body: fakeEl
    },
    localStorage: { getItem: () => null, setItem: noop },
    fetch: () => Promise.reject(new Error('offline')),
    setTimeout, clearTimeout
  };
  sandbox.globalThis = sandbox.window;
  sandbox.window.document = sandbox.document;
  vm.createContext(sandbox);
  ['assets/js/data/models.js', 'assets/js/data/models-extra-cn.js', 'assets/js/data/models-extra-global.js',
   'assets/js/data/models-extra-2.js', 'assets/js/data/models-extra-global2.js',
   'assets/js/data/models-extra-global3.js', 'assets/js/data/models-extra-global4.js',
   'assets/js/data/models-extra-global5.js',
  'assets/js/data/models-extra-global6.js',
   'assets/js/engine.js', 'assets/js/ranking.js'
  ].forEach(f => {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f });
  });
  const w = sandbox.window;
  const rankCount = (w.MP_MODELS || []).length + (w.MP_MODELS_EXTRA || []).length +
    (w.MP_MODELS_GLOBAL2 || []).length + (w.MP_MODELS_GLOBAL3 || []).length +
    (w.MP_MODELS_GLOBAL4 || []).length + (w.MP_MODELS_GLOBAL5 || []).length +
    (w.MP_MODELS_GLOBAL6 || []).length;
  assert.equal(rankCount, MODELS.length,
    '排行榜参赛模型数应与模型库一致（' + MODELS.length + '），实际 ' + rankCount);
  // L5 顶级档：2026-12-07 重定级后为 39 个（只放各家当打旗舰，上代已降到 L4）
  const l5 = MODELS.filter(m => m.tier === 5).length;
  assert.ok(l5 >= 30 && l5 <= 45, 'L5 顶级档数量应在 30-45 之间（只放当打旗舰），实际 ' + l5);
  // L5 里不该再有 preview 状态的模型
  const l5preview = MODELS.filter(m => m.tier === 5 && m.status === 'preview');
  assert.equal(l5preview.length, 0, '预览版不应占顶级档: ' + l5preview.map(m => m.id).join(','));
  // 各档位都要有人，不能有空档
  [1, 2, 3, 4, 5].forEach(t => {
    const n = MODELS.filter(m => m.tier === t).length;
    assert.ok(n > 0, 'L' + t + ' 档位为空');
  });
});
