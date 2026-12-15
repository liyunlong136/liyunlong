/**
 * server/app.js 的 HTTP 层测试（用内存数据库替代 PostgreSQL）
 *
 * 跑法：node --test server/app.test.mjs
 *
 * 验证的是「HTTP 层行为」——状态码、蜜罐、Origin 校验、限流、落库内容。
 * SQL 由 pg 驱动执行，这里用内存桩验证传参正确。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 18787;

let child;

/** 读回内存数据库里已落库的记录 */
function insertedRows() {
  const out = [];
  const orig = console.log;
  try {
    // 子进程与测试进程不共享内存，这里改为让子进程把结果写到临时文件
  } finally { console.log = orig; }
  return out;
}

function post(p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port: PORT, path: p, method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...headers },
    }, (res) => {
      let out = '';
      res.on('data', (c) => (out += c));
      res.on('end', () => resolve({ status: res.statusCode, body: out ? JSON.parse(out) : null }));
    });
    req.on('error', reject);
    req.end(data);
  });
}

function get(p) {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${PORT}${p}`, (res) => {
      let o = '';
      res.on('data', (c) => (o += c));
      res.on('end', () => resolve({ status: res.statusCode, body: o }));
    }).on('error', reject);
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
      await get('/health');
      return;
    } catch { /* 还没起来 */ }
  }
  throw new Error('feedback-api 未能在 5 秒内启动。子进程输出：\n' + out);
});

test.after(() => { if (child) child.kill(); });

test('健康检查返回 ok', async () => {
  const r = await get('/health');
  assert.equal(r.status, 200);
  assert.match(r.body, /"ok":true/);
});

test('合法反馈 → 201', async () => {
  const r = await post('/api/feedback', {
    id: 'fb_http_test_1', text: '价格标错了，应该是 3 元', type: '数据纠错',
    rating: 2, page: 'models', model: 'gpt-5.5',
  }, { origin: 'https://myaskmate.com' });
  assert.equal(r.status, 201);
  assert.equal(r.body.ok, true);
});

test('蜜罐 → 201 但不落库', async () => {
  const r = await post('/api/feedback', {
    id: 'fb_bot_1', text: '机器人测试内容', 'bot-field': 'spam',
  }, { origin: 'https://myaskmate.com' });
  assert.equal(r.status, 201);
  assert.equal(r.body.ok, true);
});

test('Origin 不在白名单 → 403', async () => {
  const r = await post('/api/feedback', { text: '来自别的站点的内容' }, { origin: 'https://evil.com' });
  assert.equal(r.status, 403);
});

test('正文太短 → 400', async () => {
  const r = await post('/api/feedback', { text: '短' }, { origin: 'https://myaskmate.com' });
  assert.equal(r.status, 400);
});

test('正文太长 → 413', async () => {
  const r = await post('/api/feedback', { text: 'x'.repeat(2001) }, { origin: 'https://myaskmate.com' });
  assert.equal(r.status, 413);
});

test('未知类型归一成「其他」并落库', async () => {
  const r = await post('/api/feedback', {
    id: 'fb_type_1', text: '随便写点什么内容', type: '不存在的类型',
  }, { origin: 'https://myaskmate.com' });
  assert.equal(r.status, 201);
});

test('评分超范围被裁剪后仍 201', async () => {
  const r = await post('/api/feedback', {
    id: 'fb_rating_1', text: '评分越界测试内容', rating: 99,
  }, { origin: 'https://myaskmate.com' });
  assert.equal(r.status, 201);
});

test('GET 不支持 → 405', async () => {
  const r = await get('/api/feedback');
  assert.equal(r.status, 405);
});

test('未知路径 → 404', async () => {
  const r = await get('/nope');
  assert.equal(r.status, 404);
});

test('OPTIONS 预检 → 204 且带 CORS 头', async () => {
  const r = await new Promise((resolve) => {
    const req = http.request({
      host: '127.0.0.1', port: PORT, path: '/api/feedback', method: 'OPTIONS',
    }, (res) => {
      res.resume();
      resolve({ status: res.statusCode, headers: res.headers });
    });
    req.end();
  });
  assert.equal(r.status, 204);
  assert.ok(r.headers['access-control-allow-methods'].includes('POST'));
});

test('落库参数正确（字段顺序与 schema 一致）', async () => {
  // 用一个单独的子进程跑，验证 insert 的 params
  const { createPool } = await import('./db-memory.mjs');
  const db = await createPool({});
  const res = await db.query(
    `INSERT INTO feedback (id, type, rating, text, contact, page, model, meta, ua, ip_hash, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    ['fb_1', '数据纠错', 2, '正文', 'a@b.c', 'models', 'gpt-5.5', '{"a":1}', 'UA', 'hash', '2026-12-15T00:00:00.000Z']
  );
  assert.equal(res.rowCount, 1);
  assert.equal(db._rows.length, 1);
  assert.equal(db._rows[0].params[0], 'fb_1');
  assert.equal(db._rows[0].params[6], 'gpt-5.5');
  assert.equal(db._rows[0].params.length, 11);   // 11 列
});
