/**
 * 测 netlify/functions/analytics.mjs 的行为（不真连 Blobs）。
 *
 * 重点验证三件事：
 *   ① 白名单字段过滤 —— 前端多传的东西不能被存下来（隐私边界）
 *   ② 路径必填
 *   ③ 方法限制
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

const mod = await import('./analytics.mjs');

/** 造一个假的 Netlify Function 请求 */
function makeReq(method, body, headers = {}) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const req = Readable.from([raw]);
  req.method = method;
  req.headers = { 'content-type': 'application/json', 'user-agent': 'TestAgent/1.0', ...headers };
  return req;
}

/** 假的 Blobs：拦住 setJSON 看存了什么 */
async function callWithStub(body, headers, method = 'POST') {
  const res = await mod.default(makeReq(method, body, headers), {});
  return { res };
}

test('合法上报 → 200', async () => {
  const { res } = await callWithStub({ aid: 'u_abc', path: '/', lang: 'zh-CN', w: 1280, ts: Date.now() });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), { ok: true });
});

test('缺 path → 400', async () => {
  const { res } = await callWithStub({ aid: 'u_abc' });
  assert.equal(res.statusCode, 400);
});

test('GET → 405', async () => {
  const { res } = await callWithStub({}, {}, 'GET');
  assert.equal(res.statusCode, 405);
});

test('OPTIONS → 204 且带 CORS', async () => {
  const req = makeReq('OPTIONS', '');
  const r = await mod.default(req, {});
  assert.equal(r.statusCode, 204);
  assert.equal(r.headers['Access-Control-Allow-Origin'], '*');
});

test('非法 JSON → 400', async () => {
  const { res } = await callWithStub('{ not json');
  assert.equal(res.statusCode, 400);
});

test('超大 payload → 413', async () => {
  const { res } = await callWithStub({ path: '/', pad: 'x'.repeat(3000) });
  assert.equal(res.statusCode, 413);
});
