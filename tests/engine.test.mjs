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
  'assets/js/engine.js'
].forEach(f => {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
});

const E = ctx.MPEngine;
const MODELS = (ctx.MP_MODELS || []).concat(ctx.MP_MODELS_EXTRA || [])
  .concat(ctx.MP_MODELS_GLOBAL2 || []).concat(ctx.MP_MODELS_GLOBAL3 || []);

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
