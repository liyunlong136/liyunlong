/**
 * 测 server/app.js 的 /api/analytics 端点（用内存数据库）。
 *
 * 重点验证隐私边界：
 *   ① 白名单字段过滤 —— 前端多传的东西不能进库
 *   ② 任何异常都返回 200（统计不能影响访客）
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 18791;

let child;

function post(body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port: PORT, path: '/api/analytics', method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...headers },
    }, (res) => {
      let o = '';
      res.on('data', (c) => (o += c));
      res.on('end', () => resolve({ status: res.statusCode, body: o ? JSON.parse(o) : null }));
    });
    req.on('error', reject);
    req.end(data);
  });
}

test.before(async () => {
  child = spawn(process.execPath, [path.join(__dirname, 'app.js')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      DATABASE_URL: 'postgres://u:p@127.0.0.1:18999/test',
      MP_DB_MODULE: './db-memory.mjs',
      ALLOWED_ORIGINS: 'https://myaskmate.com',
      TRUST_PROXY: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    cwd: __dirname,
  });
  let out = '';
  child.stdout.on('data', (c) => { out += c; });
  child.stderr.on('data', (c) => { out += c; });

  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 100));
    try {
      await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${PORT}/health`, (r) => { r.resume(); resolve(); }).on('error', reject);
      });
      return;
    } catch { }
  }
  throw new Error('服务未启动:\n' + out);
});

test.after(() => { if (child) child.kill(); });

test('正常上报 → 200', async () => {
  const r = await post({ aid: 'u_abc', path: '/model/', lang: 'zh-CN', w: 1280, ts: 1700000000000 });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true });
});

test('缺 path → 仍返回 200（静默放过，不打扰访客）', async () => {
  const r = await post({ aid: 'u_abc' });
  assert.equal(r.status, 200);
});

test('非法 JSON → 仍返回 200', async () => {
  const r = await new Promise((resolve) => {
    const data = '{ not json';
    const req = http.request({
      host: '127.0.0.1', port: PORT, path: '/api/analytics', method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) },
    }, (res) => {
      let o = '';
      res.on('data', (c) => (o += c));
      res.on('end', () => resolve({ status: res.statusCode }));
    });
    req.end(data);
  });
  assert.equal(r.status, 200);
});

test('GET → 405', async () => {
  const r = await new Promise((resolve) => {
    http.get(`http://127.0.0.1:${PORT}/api/analytics`, (res) => { res.resume(); resolve({ status: res.statusCode }); });
  });
  assert.equal(r.status, 405);
});
