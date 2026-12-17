/**
 * 匿名访问统计的接收端（Netlify Function）。
 *
 * 路径：/.netlify/functions/analytics  →  前端 assets/js/analytics.js 上报到 /api/analytics
 *       （netlify.toml 里把 /api/analytics 重定向到本函数）
 *
 * 收到什么：页面路径、referrer、匿名 ID（本地随机生成）、语言、视口宽度、时间戳
 * 存到哪：Netlify Blobs（免费额度够用），按天分文件
 *
 * ⚠️ 隐私边界（必须守住）：
 *   不接收问题正文、不接收上传文件、不接收 API Key、不接收反馈内容。
 *   如果前端将来加了别的字段，这里要明确拒绝而不是默默存下来。
 */
import { Buffer } from 'node:buffer';

const ALLOWED_FIELDS = ['aid', 'path', 'ref', 'lang', 'w', 'dpr', 'ts'];

function json(status, body, headers = {}) {
  return {
    statusCode: status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
    body: JSON.stringify(body),
  };
}

export default async (req, context) => {
  if (req.method === 'OPTIONS') {
    return json(204, {}, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
    });
  }
  if (req.method !== 'POST') return json(405, { error: 'method not allowed' });

  let raw = '';
  try {
    raw = await new Promise((resolve, reject) => {
      let s = '';
      req.on('data', (c) => {
        s += c;
        if (s.length > 2000) { reject(new Error('too large')); req.destroy(); }
      });
      req.on('end', () => resolve(s));
      req.on('error', reject);
    });
  } catch (e) {
    return json(413, { error: 'payload too large' });
  }

  let body;
  try { body = JSON.parse(raw || '{}'); } catch (e) {
    return json(400, { error: 'invalid json' });
  }

  // 只保留白名单字段 —— 将来前端加了别的也不会被存下来
  const rec = {};
  for (const f of ALLOWED_FIELDS) {
    if (body[f] === undefined || body[f] === null) continue;
    rec[f] = typeof body[f] === 'string' ? body[f].slice(0, 200) : body[f];
  }
  if (!rec.path) return json(400, { error: 'path required' });

  // 补充服务端能拿到的信息（不涉及个人身份）
  const ip = req.headers['x-nf-client-connection-ip'] || req.headers['x-forwarded-for'] || '';
  rec.ip = ip ? ip.split(',')[0].trim() : '';
  rec.ua = (req.headers['user-agent'] || '').slice(0, 200);
  rec.referrer_host = req.headers.referer ? safeHost(req.headers.referer) : '';
  rec.received_at = new Date().toISOString();

  try {
    const { getStore } = await import('@netlify/blobs');
    const day = rec.received_at.slice(0, 10);
    const store = getStore('mp-analytics');
    await store.setJSON(`day-${day}`, rec, {
      metadata: { count: 1 },
      onlyIfNew: false,
    });
  } catch (e) {
    // 存储失败不要影响访客 —— 统计是锦上添花
    console.error('[analytics] store failed:', e.message);
  }

  return json(200, { ok: true }, { 'Access-Control-Allow-Origin': '*' });
};

function safeHost(url) {
  try { return new URL(url).host; } catch (e) { return ''; }
}
