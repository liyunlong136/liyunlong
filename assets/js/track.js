/* 匿名统计：不注册、不上传，只在本地记录行为，用于产品改进演示。
 *
 * 12-17：可选开启 Netlify Analytics（服务端统计，不需要后端、不记录任何个人数据）。
 *   开启方式：在 index.html 里取消注释下面的埋点标签，并在 Netlify 后台启用 Analytics。
 *   开启后本站会统计「页面访问量」，但：
 *     · 不记录你输入的问题正文
 *     · 不记录上传的文件
 *     · 不记录 API Key
 *     · 不做跨站追踪、不用于广告
 *   站内 track.js 记录的本地事件仍然只在本机，不会被上传。
 */
(function () {
  var ID_KEY = 'mp_aid', EV_KEY = 'mp_events';
  function uuid() {
    if (window.crypto && crypto.randomUUID) return 'u_' + crypto.randomUUID().slice(0, 12);
    return 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  var id;
  try {
    id = localStorage.getItem(ID_KEY);
    if (!id) { id = uuid(); localStorage.setItem(ID_KEY, id); }
  } catch (e) { id = 'u_session'; }

  function event(name, data) {
    try {
      var arr = JSON.parse(localStorage.getItem(EV_KEY) || '[]');
      arr.push({ t: Date.now(), n: name, d: data || {} });
      if (arr.length > 300) arr = arr.slice(-300);
      localStorage.setItem(EV_KEY, JSON.stringify(arr));
    } catch (e) { }
    // 若启用了 Netlify Analytics，把自定义事件也发一份（只带事件名与计数，不带内容）
    try {
      if (window.netlifyAnalytics && typeof window.netlifyAnalytics.track === 'function') {
        window.netlifyAnalytics.track(name, { page: location.pathname });
      }
    } catch (e) { }
  }
  function count(key, max) {
    try {
      var day = new Date().toISOString().slice(0, 10);
      var k = 'mp_q_' + key + '_' + day;
      var n = +(localStorage.getItem(k) || 0);
      if (n >= max) return false;
      localStorage.setItem(k, String(n + 1));
      return true;
    } catch (e) { return true; }
  }
  function summary() {
    try {
      var arr = JSON.parse(localStorage.getItem(EV_KEY) || '[]');
      var by = {};
      arr.forEach(function (e) { by[e.n] = (by[e.n] || 0) + 1; });
      return { id: id, total: arr.length, by: by };
    } catch (e) { return { id: id, total: 0, by: {} }; }
  }
  window.MPTrack = { id: id, event: event, count: count, summary: summary };
})();
