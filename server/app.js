/**
 * 模选 ModelPick · 反馈 API（Node 版，跑在自建服务器上）
 *
 * 与 server/worker.js（Cloudflare Workers 版）的区别只在「存到哪」：
 *   worker.js → D1（Cloudflare 托管）
 *   app.js    → PostgreSQL（自建 ECS）
 * 校验规则完全共用 server/feedback-core.mjs，两边行为一致。
 *
 * 环境变量：
 *   PORT            监听端口（默认 8787）
 *   DATABASE_URL    PostgreSQL 连接串
 *   ALLOWED_ORIGINS 允许提交的来源，逗号分隔（留空=不限制）
 *   TRUST_PROXY     置 1 时信任 X-Forwarded-For（反代后面必须开）
 *
 * 启动：node server/app.js
 *
 * 测试：node --test server/app.test.mjs
 *   —— 测试用 MP_DB_MODULE 注入一个内存数据库，不需要真的装 PostgreSQL。
 */
import http from 'node:http';
import { normalizeFeedback, hashIp, rateLimitKeys, RATE_LIMIT, CORS_HEADERS, LIMITS } from './feedback-core.mjs';
import { pickAnalyticsFields, safeHost } from './analytics-core.mjs';

const PORT = Number(process.env.PORT || 8787);
const DATABASE_URL = process.env.DATABASE_URL || '';
const ALLOWED_ORIGINS = String(process.env.ALLOWED_ORIGINS || '')
  .split(',').map((s) => s.trim()).filter(Boolean);
const TRUST_PROXY = process.env.TRUST_PROXY === '1';

// ---------- 数据库连接池 ----------
let pool = null;
async function getPool() {
  if (pool) return pool;
  // MP_DB_MODULE 供测试注入（内存数据库），生产环境走真实 pg
  if (process.env.MP_DB_MODULE) {
    // 必须是绝对路径或以 ./ 开头的相对路径 —— 动态 import 不会相对本文件解析
    const spec = process.env.MP_DB_MODULE.startsWith('.')
      ? new URL(process.env.MP_DB_MODULE, import.meta.url).href
      : process.env.MP_DB_MODULE;
    const mod = await import(spec);
    pool = await mod.createPool({ connectionString: DATABASE_URL });
    return pool;
  }
  const { Pool } = await import('pg');
  if (!DATABASE_URL) throw new Error('DATABASE_URL is required');
  pool = new Pool({ connectionString: DATABASE_URL, max: 5 });
  return pool;
}

// ---------- 内存版限流（单机够用；多实例需换 Redis） ----------
const buckets = new Map(); // key -> { count, day }
function hitRateLimit(key, day, limit) {
  const cur = buckets.get(key);
  if (!cur || cur.day !== day) {
    buckets.set(key, { count: 1, day });
    return true;
  }
  if (cur.count >= limit) return false;
  cur.count += 1;
  return true;
}
// 每天清一次过期桶，防止内存无限增长
setInterval(() => {
  const today = new Date().toISOString().slice(0, 10);
  for (const [k, v] of buckets) if (v.day !== today) buckets.delete(k);
}, 3600 * 1000).unref();

// ---------- 工具 ----------
function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    ...CORS_HEADERS,
  });
  res.end(payload);
}

function clientIp(req) {
  if (TRUST_PROXY) {
    const xff = req.headers['x-forwarded-for'];
    if (xff) return String(xff).split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function readBody(req, limit = LIMITS.body) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// ---------- 路由 ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    return res.end();
  }

  // 健康检查（docker healthcheck 与 Nginx 探活用）
  if (url.pathname === '/health') {
    try {
      const db = await getPool();
      await db.query('SELECT 1');
      return json(res, 200, { ok: true, db: 'up' });
    } catch (e) {
      return json(res, 503, { ok: false, db: 'down', error: e.message });
    }
  }

  // 匿名访问统计：只收白名单字段，存到 feedback 同库的另一张表。
  // ⚠️ 统计失败不能影响访客 —— 任何异常都返回 200。
  if (url.pathname === '/api/analytics') {
    if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
    let payload;
    try {
      const raw = await readBody(req, 2000);
      payload = JSON.parse(raw || '{}');
    } catch (e) {
      return json(res, 200, { ok: true });   // 解析失败也静默放过
    }
    const rec = pickAnalyticsFields(payload);
    if (!rec.path) return json(res, 200, { ok: true });
    try {
      const db = await getPool();
      const ip = clientIp(req);
      await db.query(
        'INSERT INTO analytics (aid, path, ref, lang, w, dpr, ts, ip, ua, referrer_host, received_at) ' +
        'VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
        [
          String(rec.aid || '').slice(0, 64),
          String(rec.path || '').slice(0, 200),
          String(rec.ref || '').slice(0, 200),
          String(rec.lang || '').slice(0, 32),
          rec.w != null ? Number(rec.w) : null,
          rec.dpr != null ? Number(rec.dpr) : null,
          rec.ts != null ? Number(rec.ts) : Date.now(),
          ip ? ip.slice(0, 64) : '',
          String(req.headers['user-agent'] || '').slice(0, 300),
          safeHost(req.headers.referer || ''),
          new Date().toISOString(),
        ]
      );
    } catch (e) {
      console.error('[analytics] insert failed:', e.message);
    }
    return json(res, 200, { ok: true });
  }

  if (url.pathname !== '/api/feedback') {
    return json(res, 404, { error: 'not found' });
  }
  if (req.method !== 'POST') {
    return json(res, 405, { error: 'method not allowed' });
  }

  const len = Number(req.headers['content-length'] || 0);
  if (len > LIMITS.body) return json(res, 413, { error: 'body too large' });

  let body;
  try {
    const raw = await readBody(req);
    body = JSON.parse(raw || '{}');
  } catch (e) {
    return json(res, 400, { error: e.message === 'body too large' ? 'body too large' : 'invalid json' });
  }

  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const origin = req.headers.origin || '';
  const ua = req.headers['user-agent'] || '';

  const result = normalizeFeedback(body, { origin, allowedOrigins: ALLOWED_ORIGINS, now, ua });
  if (!result.ok) return json(res, result.status, { error: result.error });
  // 机器人：返回 201 但不落库，也不告诉它被识破
  if (result.bot) return json(res, 201, { ok: true });

  // 限流：按 IP（每日 10 次）+ 按匿名 ID（每日 5 次）
  const ip = clientIp(req);
  // 不传 subtle，让 hashIp 自己按环境挑选实现（Node 18 没有全局 crypto.subtle）
  const ipHash = await hashIp(ip, 'fb|' + day);
  const anonId = (() => {
    try {
      const m = body.meta ? JSON.parse(body.meta) : {};
      return String(m.aid || '');
    } catch { return ''; }
  })();
  const keys = rateLimitKeys(ipHash, anonId, day);

  if (!hitRateLimit(keys.ip, day, RATE_LIMIT.ipPerDay)) {
    return json(res, 429, { error: 'daily feedback limit reached' });
  }
  if (anonId && !hitRateLimit(keys.anon, day, RATE_LIMIT.anonPerDay)) {
    return json(res, 429, { error: 'daily feedback limit reached' });
  }

  const e = result.entry;
  try {
    const db = await getPool();
    await db.query(
      `INSERT INTO feedback (id, type, rating, text, contact, page, model, meta, ua, ip_hash, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO NOTHING`,
      [e.id, e.type, e.rating, e.text, e.contact, e.page, e.model, e.meta, e.ua, ipHash.slice(0, 32), e.created_at]
    );
  } catch (err) {
    console.error('[feedback] insert failed:', err.message);
    return json(res, 500, { error: 'insert failed' });
  }

  return json(res, 201, { ok: true });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[feedback-api] listening on :${PORT}`);
  console.log(`[feedback-api] allowed origins: ${ALLOWED_ORIGINS.length ? ALLOWED_ORIGINS.join(', ') : '(unrestricted)'}`);
});
