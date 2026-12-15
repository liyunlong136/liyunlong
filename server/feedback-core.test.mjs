/**
 * feedback-core 的回归测试（纯逻辑，不需要数据库）
 *
 * 跑法：node --test server/feedback-core.test.mjs
 * 或：   cd server && npm test
 *
 * 为什么重要：worker.js（Cloudflare）与 app.js（自建服务器）共用这份逻辑，
 * 改坏了会同时影响两边 —— 所以必须有测试守住。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeFeedback, hashIp, rateLimitKeys, RATE_LIMIT, LIMITS } from './feedback-core.mjs';

const okBody = { id: 'fb_test1', text: '价格写错了，应该是 3 元', type: '数据纠错', rating: 2 };

test('正常反馈通过校验', () => {
  const r = normalizeFeedback(okBody, { allowedOrigins: ['https://myaskmate.com'] });
  assert.equal(r.ok, true);
  assert.equal(r.bot, false);
  assert.equal(r.entry.type, '数据纠错');
  assert.equal(r.entry.rating, 2);
  assert.equal(r.entry.text, '价格写错了，应该是 3 元');
});

test('正文太短 → 400', () => {
  const r = normalizeFeedback({ text: '短' }, { allowedOrigins: [] });
  assert.equal(r.ok, false);
  assert.equal(r.status, 400);
});

test('正文太长 → 413', () => {
  const r = normalizeFeedback({ text: 'x'.repeat(LIMITS.text + 1) }, { allowedOrigins: [] });
  assert.equal(r.ok, false);
  assert.equal(r.status, 413);
});

test('蜜罐字段被填 → 识别为机器人但不报错', () => {
  const r = normalizeFeedback({ ...okBody, 'bot-field': 'http://spam' }, { allowedOrigins: [] });
  assert.equal(r.ok, true);
  assert.equal(r.bot, true);
  assert.equal(r.entry, null);
});

test('website 字段（另一种蜜罐写法）同样识别', () => {
  const r = normalizeFeedback({ ...okBody, website: 'x' }, { allowedOrigins: [] });
  assert.equal(r.bot, true);
});

test('Origin 不在白名单 → 403', () => {
  const r = normalizeFeedback(okBody, { origin: 'https://evil.com', allowedOrigins: ['https://myaskmate.com'] });
  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
});

test('白名单为空时不限制来源', () => {
  const r = normalizeFeedback(okBody, { origin: 'https://anywhere.com', allowedOrigins: [] });
  assert.equal(r.ok, true);
});

test('评分超出 0-5 被裁剪', () => {
  assert.equal(normalizeFeedback({ ...okBody, rating: 99 }, {}).entry.rating, 5);
  assert.equal(normalizeFeedback({ ...okBody, rating: -3 }, {}).entry.rating, 0);
  assert.equal(normalizeFeedback({ ...okBody, rating: 'abc' }, {}).entry.rating, 0);
});

test('未知类型归一成「其他」', () => {
  const r = normalizeFeedback({ ...okBody, type: '随便乱写' }, {});
  assert.equal(r.entry.type, '其他');
});

test('字段超长被截断而不是报错', () => {
  const r = normalizeFeedback({ ...okBody, contact: 'c'.repeat(500), model: 'm'.repeat(500) }, {});
  assert.equal(r.entry.contact.length, LIMITS.contact);
  assert.equal(r.entry.model.length, LIMITS.model);
});

test('缺 id 时自动生成', () => {
  // 注意正文至少 5 个字符（LIMITS.textMin），否则会先被判「太短」
  const r = normalizeFeedback({ text: '这是一条测试反馈内容' }, {});
  assert.equal(r.ok, true);
  assert.ok(r.entry.id.startsWith('fb_'));
  assert.ok(r.entry.id.length <= LIMITS.id);
});

test('正文少于 5 字被拒（含中文字符按字符数算）', () => {
  const r = normalizeFeedback({ text: '测试内容' }, {});   // 4 个字符
  assert.equal(r.ok, false);
  assert.equal(r.status, 400);
});

test('IP 哈希：同输入同输出，不同 salt 不同输出', async () => {
  const a = await hashIp('1.2.3.4', 'fb|2026-12-15');
  const b = await hashIp('1.2.3.4', 'fb|2026-12-15');
  const c = await hashIp('1.2.3.4', 'fb|2026-12-16');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(a.length, 32);
});

test('限流键按天隔离', () => {
  const k1 = rateLimitKeys('hash1', 'anon1', '2026-12-15');
  const k2 = rateLimitKeys('hash1', 'anon1', '2026-12-16');
  assert.notEqual(k1.ip, k2.ip);
  assert.notEqual(k1.anon, k2.anon);
  assert.ok(k1.ip.includes('2026-12-15'));
});

test('限流阈值是预期的值', () => {
  assert.equal(RATE_LIMIT.ipPerDay, 10);
  assert.equal(RATE_LIMIT.anonPerDay, 5);
});
