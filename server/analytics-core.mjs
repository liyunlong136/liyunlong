/**
 * 匿名访问统计的字段白名单 —— 前端与接收端共用。
 *
 * 存在的意义只有一个：**把隐私边界写进代码，而不是靠自觉。**
 * 前端将来多传什么字段，这里不列的就一律不存。
 * 存储失败也不能影响访客。
 */

/** 前端会发送的字段（全部无个人身份信息） */
export const ANALYTICS_FIELDS = ['aid', 'path', 'ref', 'lang', 'w', 'dpr', 'ts'];

/** 接收端在服务端补上的字段 */
export const ANALYTICS_SERVER_FIELDS = ['ip', 'ua', 'referrer_host', 'received_at'];

/**
 * 从任意对象里挑出白名单字段并做长度/类型限制。
 * @param {object} raw 原始输入
 * @param {number} maxLen 字符串字段最大长度
 */
export function pickAnalyticsFields(raw, maxLen = 200) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const f of ANALYTICS_FIELDS) {
    const v = raw[f];
    if (v === undefined || v === null) continue;
    if (typeof v === 'string') out[f] = v.slice(0, maxLen);
    else if (typeof v === 'number' && Number.isFinite(v)) out[f] = v;
    else if (typeof v === 'boolean') out[f] = v;
  }
  return out;
}

/** 从 referer 里安全地取 host（不取完整 URL，避免带查询参数） */
export function safeHost(url) {
  try { return new URL(url).host; } catch (e) { return ''; }
}
