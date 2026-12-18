/* 匿名访问统计 —— 上报页面访问情况，用于了解有多少人访问、看了哪些页面。
 *
 * ⚠️ 上报地址是可配置的：
 *   默认用同源的 /api/analytics。
 *   但如果主站不在同一个后端（比如 Netlify 构建额度用完了、主站要迁到自建服务器），
 *   就在 window.MP_ANALYTICS_ENDPOINT 里写绝对地址，例如
 *     window.MP_ANALYTICS_ENDPOINT = 'https://feedback.myaskmate.com/api/analytics';
 *   读法：优先读 window.MP_ANALYTICS_ENDPOINT，没有就用同源路径。
 *
 * 它上报什么：
 *   · 页面路径、referrer、浏览器语言、视口宽度、设备像素比、时间戳
 *   · 一个本地随机生成的匿名 ID（不与任何账号关联、不跨站）
 * 它不碰什么：
 *   · 你输入的问题正文、上传的文件、API Key、反馈内容 —— 这些都不会被读
 *   · 不设 cookie、不做跨站追踪、不用于广告
 *
 * 生效条件：后端有可用的 /api/analytics 端点。
 * 没有的话上报会失败并静默忽略，站点功能完全不受影响。
 */
(function () {
  if (window.__mpAnalyticsLoaded) return;
  window.__mpAnalyticsLoaded = true;

  var endpoint = window.MP_ANALYTICS_ENDPOINT
    || (window.MP_BACKEND && window.MP_BACKEND.analytics)
    || '/api/analytics';

  function payload() {
    return {
      // 匿名 ID：本地随机生成，不与任何账号关联，也不跨站
      aid: (function () {
        try {
          var k = 'mp_aid';
          var v = localStorage.getItem(k);
          if (!v) {
            v = 'u_' + Math.random().toString(36).slice(2, 12);
            localStorage.setItem(k, v);
          }
          return v;
        } catch (e) { return 'u_session'; }
      })(),
      path: location.pathname,
      ref: document.referrer ? document.referrer.slice(0, 200) : '',
      lang: navigator.language,
      w: window.innerWidth,
      dpr: window.devicePixelRatio || 1,
      ts: Date.now(),
    };
  }

  function send() {
    try {
      var body = JSON.stringify(payload());
      // sendBeacon 在页面跳转时也能送达，比 fetch 可靠
      if (navigator.sendBeacon && navigator.sendBeacon(endpoint, new Blob([body], { type: 'application/json' }))) return;
      fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body,
        keepalive: true,
        mode: endpoint.charAt(0) === '/' ? 'same-origin' : 'cors',
      }).catch(function () { });
    } catch (e) { }
  }

  // 页面可见时上报一次（而不是加载即报），避免被预加载误计
  function onVisible() {
    if (document.visibilityState === 'visible') {
      send();
      document.removeEventListener('visibilitychange', onVisible);
    }
  }
  if (document.visibilityState === 'visible') {
    setTimeout(send, 800);
  } else {
    document.addEventListener('visibilitychange', onVisible);
  }
})();
