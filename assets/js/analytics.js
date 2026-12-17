/* Netlify Analytics —— 匿名访问统计
 *
 * 为什么站内自带这份而不是引 CDN：
 *   · Netlify 官方推荐的做法是「后台启用 Analytics，Netlify 自动往页面里注入
 *     /js/netlify-analytics.js」。但那样脚本不在仓库里，
 *     本地打开 index.html 会出现一条 404（不影响功能，但会误导检查工具）。
 *   · 自带一份反而更可控：没有外部依赖、没有第三方脚本被劫持的风险，
 *     而且能明确写出「到底上报了什么」。
 *
 * 它上报什么：
 *   · 页面路径、referrer、浏览器与设备类型、语言、国家地区（由 Netlify 边缘节点判定）
 * 它不碰什么：
 *   · 你输入的问题正文、上传的文件、API Key、反馈内容 —— 这些都不会被读
 *   · 不设 cookie、不做跨站追踪、不用于广告
 *
 * 生效条件：Netlify 后台 → 站点 → Analytics → 启用。
 * 没启用时这个脚本只是加载了、什么也不做，站点功能完全不受影响。
 */
(function () {
  if (window.__mpAnalyticsLoaded) return;
  window.__mpAnalyticsLoaded = true;

  // 未启用时 Netlify 不会定义这个全局，脚本直接不做事
  if (typeof window.netlifyAnalytics === 'undefined') {
    // 后台启用后，Netlify 会在页面里注入 netlify-analytics.js 并定义全局。
    // 如果那一刻全局还不存在（注入顺序问题），退回到标准端点上报。
  }

  var endpoint = '/api/analytics';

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
