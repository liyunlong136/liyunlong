/**
 * 反馈校验与规范化 —— 存储无关的纯逻辑。
 *
 * 为什么单独抽出来：
 *   · server/worker.js 跑在 Cloudflare Workers，存储用 D1（env.DB.prepare）
 *   · server/app.js    跑在 Node 服务器，存储用 PostgreSQL
 *   两边的校验规则必须一致（蜜罐、Origin 校验、字段截断、限流计数），
 *   否则会出现「CF 上能提交、服务器上被拒」这种对不上的情况。
 *   所以规则放这里，两边都 import。
 *
 * 纯函数，无依赖，Cloudflare Workers 与 Node 都能跑。
 */

/** 各字段最大长度（与 D1 schema 的列宽对齐，超长直接截断而不是报错） */
export const LIMITS = {
  id: 64,
  type: 40,
  rating: 5,
  text: 2000,
  textMin: 5,
  contact: 120,
  page: 160,
  model: 120,
  meta: 2000,
  ua: 300,
  body: 20000,
};

/** 反馈类型（与前端 feedback.js 的 TYPES 对齐） */
export const FEEDBACK_TYPES = ['体验问题', '功能建议', '数据纠错', '提示词建议', '其他'];

/** 页面标识（与前端 pageLabel() 对齐） */
export const PAGES = ['pick', 'solutions', 'pk', 'models', 'algos', 'prompts', 'about'];

/**
 * 规范化一条反馈。
 * @returns {{ok: true, entry: object} | {ok: false, status: number, error: string, bot: boolean}}
 *   bot=true 表示「是机器人但不要告诉它」——调用方应返回 201 且不落库。
 */
export function normalizeFeedback(body, options = {}) {
  const { origin = '', allowedOrigins = [], now = new Date(), ua = '' } = options;

  // ① 来源校验（防跨站盗用刷数据）。allowedOrigins 为空时不限制。
  if (allowedOrigins.length) {
    if (origin && !allowedOrigins.includes(origin)) {
      return { ok: false, status: 403, error: 'origin not allowed' };
    }
  }

  // ② 蜜罐：前端隐藏字段被填 = 机器人。
  //    返回 201 但不落库，也不告诉机器人被识破。
  if (body['bot-field'] || body.website) {
    return { ok: true, bot: true, entry: null };
  }

  // ③ 正文长度
  const text = String(body.text || '').trim();
  if (text.length < LIMITS.textMin) {
    return { ok: false, status: 400, error: 'text too short' };
  }
  if (text.length > LIMITS.text) {
    return { ok: false, status: 413, error: 'text too long' };
  }

  // ④ 评分裁剪到 0-5
  const rating = Math.max(0, Math.min(LIMITS.rating, Number(body.rating) || 0));

  // ⑤ 类型归一：不在白名单里的一律记成「其他」
  const rawType = String(body.type || '').trim();
  const type = FEEDBACK_TYPES.includes(rawType) ? rawType : '其他';

  const entry = {
    id: String(body.id || ('fb_' + now.getTime().toString(36))).slice(0, LIMITS.id),
    type,
    rating,
    text,
    contact: String(body.contact || '').trim().slice(0, LIMITS.contact),
    page: String(body.page || '').slice(0, LIMITS.page),
    model: String(body.model || '').slice(0, LIMITS.model),
    meta: String(body.meta || '').slice(0, LIMITS.meta),
    ua: String(ua).slice(0, LIMITS.ua),
    created_at: now.toISOString(),
  };
  return { ok: true, bot: false, entry };
}

/**
 * 计算 IP 的按天哈希。
 * 加了每日 salt —— 这样同一天内同一 IP 的计数能对上，
 * 但跨天无法反推出同一 IP（保护用户隐私）。
 *
 * ⚠️ Web Crypto 的 `crypto.subtle` 在 Node 19+ 才是全局的，
 *    Node 18（或某些老环境）必须 `import { webcrypto } from 'node:crypto'`。
 *    这里做兼容处理 —— 服务器上的 Node 版本不一定是最新的。
 */
export async function hashIp(ip, salt, subtle) {
  let cryptoImpl = subtle;
  if (!cryptoImpl || !cryptoImpl.subtle) {
    // 动态 import，Cloudflare Workers 里这段不会走到（它总是传 crypto.subtle）
    const { webcrypto } = await import('node:crypto');
    cryptoImpl = webcrypto;
  }
  const buf = await cryptoImpl.subtle.digest('SHA-256', new TextEncoder().encode(ip + '|' + salt));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/** 限流键：按 IP + 按匿名 ID，双维度 */
export function rateLimitKeys(ipHash, anonId, day) {
  return {
    ip: 'fb:ip:' + day + ':' + ipHash,
    anon: 'fb:anon:' + day + ':' + (anonId || 'anon'),
  };
}

/** 每日限流阈值 */
export const RATE_LIMIT = {
  ipPerDay: 10,
  anonPerDay: 5,
};

/** 响应头（CORS） */
export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
