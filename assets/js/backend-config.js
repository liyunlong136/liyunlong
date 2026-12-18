/* 站点后端地址配置。
 *
 * 背景：Netlify 免费额度用完后，主站要迁到自建服务器（8.162.13.225）。
 * 备案没通过之前，反馈与统计接口从外网访问不到，所以：
 *   · 主站仍指向 Netlify（当前还能访问）
 *   · 反馈/统计指向服务器（备案通过后立刻生效）
 *
 * ⚠️ 备案通过、域名解析切到服务器之后，把下面两处都改成
 *    'https://feedback.myaskmate.com/...'，并把 index.html 里的
 *    <base> 之类不需要改 —— 前端会优先读这里的地址。
 *
 * 若地址留空：统计上报会静默失败（不影响站点），反馈会回落到
 * Netlify Forms / 本地草稿（见 assets/js/feedback.js 的三级降级）。
 */
window.MP_BACKEND = {
  /** 反馈接口：POST JSON，字段见 server/feedback-core.mjs */
  feedback: '',
  /** 匿名访问统计：POST JSON，只收白名单字段 */
  analytics: ''
};
