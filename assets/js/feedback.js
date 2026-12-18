/* 反馈入口：默认保存在本地；配置 endpoint 后可直传；未配置时回落到 Netlify Forms。 */
(function () {
  var FB = window.MP_FEEDBACK || {};
  /* 后端地址可放在 MP_BACKEND.feedback（见 assets/js/backend-config.js），
     优先于 MP_FEEDBACK.endpoint —— 这样换后端只改一个文件。 */
  if (window.MP_BACKEND && window.MP_BACKEND.feedback) {
    FB.endpoint = window.MP_BACKEND.feedback;
  }
  var ONLINE = !!FB.endpoint;
  var HAS_CHANNEL = !!(FB.email || FB.github);
  /* Netlify Forms 兜底：同域 POST，无需 CORS，部署即用。
     优先级：自建后端 endpoint > Netlify Forms > 本地草稿 */
  var USE_NETLIFY_FORMS = !ONLINE && !!(document.querySelector('form[name="mp-feedback"]'));
  var CAN_SUBMIT = ONLINE || USE_NETLIFY_FORMS;
  var TYPES = [
    { k: '体验问题', i: '🧭' }, { k: '功能建议', i: '💡' },
    { k: '数据纠错', i: '📊' }, { k: '提示词建议', i: '✎' }, { k: '其他', i: '…' }
  ];
  var RATING = ['', '很不顺', '一般', '还行', '不错', '很顺'];
  var sel = { type: '体验问题', rating: 0 };
  var lastEntry = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pageLabel() {
    var el = document.querySelector('.view.active');
    var id = el ? el.id.replace('view-', '') : 'pick';
    var map = { pick: '智能选型', solutions: '解决方案', pk: 'PK 对比', models: '模型库', algos: '算法库', prompts: '提示词库', about: '关于' };
    return (map[id] || id) + (location.hash ? ' ' + location.hash : '');
  }
  function modelLabel() {
    var d = $('modelDlg');
    return d && d.open ? ($('dlgTitle') ? $('dlgTitle').textContent : '') : '';
  }
  function meta() {
    return {
      ua: navigator.userAgent,
      platform: navigator.platform,
      language: navigator.language,
      viewport: window.innerWidth + 'x' + window.innerHeight,
      dpr: window.devicePixelRatio || 1,
      aid: window.MPTrack ? MPTrack.id : ''
    };
  }
  function collect() {
    var text = $('fbText').value.trim();
    if (text.length < 5) { $('fbErr').classList.add('show'); $('fbText').focus(); return null; }
    $('fbErr').classList.remove('show');
    return {
      id: 'fb_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      ts: new Date().toISOString(),
      type: sel.type,
      rating: sel.rating,
      text: text,
      contact: $('fbContact').value.trim(),
      page: pageLabel(),
      model: modelLabel(),
      meta: $('fbMeta').checked ? meta() : {},
      /* 蜜罐：真人看不到也不填；填了的就是机器人（Worker 侧直接丢弃） */
      'bot-field': ''
    };
  }
  function save(entry) {
    try {
      var arr = JSON.parse(localStorage.getItem('mp_feedback') || '[]');
      arr.push(entry);
      localStorage.setItem('mp_feedback', JSON.stringify(arr.slice(-100)));
    } catch (e) { }
  }
  function format(entry) {
    var L = [];
    L.push('【模选 ModelPick 反馈】');
    L.push('类型：' + entry.type + (entry.rating ? '｜评分：' + entry.rating + '/5（' + RATING[entry.rating] + '）' : ''));
    L.push('页面：' + entry.page);
    if (entry.model) L.push('模型：' + entry.model);
    L.push('内容：');
    L.push(entry.text);
    if (entry.contact) L.push('联系方式：' + entry.contact);
    L.push('时间：' + entry.ts);
    if (entry.meta && entry.meta.aid) {
      L.push('匿名 ID：' + entry.meta.aid);
      L.push('设备：' + (entry.meta.platform || '') + '｜' + (entry.meta.viewport || '') + '｜' + (entry.meta.language || ''));
    }
    return L.join('\n');
  }
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { toast('已复制'); }, fallback);
    } else fallback();
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('已复制'); } catch (e) { toast('复制失败，请手动选择'); }
      document.body.removeChild(ta);
    }
  }
  function toast(msg) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function renderTypes() {
    $('fbTypes').innerHTML = TYPES.map(function (t) {
      return '<button class="fb-chip' + (sel.type === t.k ? ' on' : '') + '" data-fb-type="' + esc(t.k) + '">' +
        '<span>' + t.i + '</span>' + esc(t.k) + '</button>';
    }).join('');
  }
  function renderStars() {
    var html = '<span class="fb-label">这次体验</span>';
    for (var i = 1; i <= 5; i++) {
      html += '<button class="fb-star' + (sel.rating >= i ? ' on' : '') + '" data-fb-star="' + i + '" aria-label="' + i + ' 星">★</button>';
    }
    html += '<span class="fb-rating-text">' + (sel.rating ? RATING[sel.rating] : '可选') + '</span>';
    $('fbStars').innerHTML = html;
  }
  function showDone(msg, entry, sent) {
    lastEntry = entry;
    var mail = '';
    if (FB.email) {
      var subject = encodeURIComponent('模选反馈：' + entry.type);
      var body = encodeURIComponent(format(entry).slice(0, 1800));
      mail = '<a class="btn btn-sm" href="mailto:' + esc(FB.email) + '?subject=' + subject + '&body=' + body + '">发邮件</a>';
    }
    var gh = FB.github
      ? '<a class="btn btn-sm" target="_blank" rel="noopener" href="' + esc(FB.github) + (FB.github.indexOf('?') >= 0 ? '&' : '?') +
        'title=' + encodeURIComponent('反馈：' + entry.type) + '&body=' + encodeURIComponent(format(entry).slice(0, 1800)) + '">去 GitHub 提 issue</a>'
      : '';
    $('fbDone').innerHTML = '<div class="fb-success"><b>' + esc(msg) + '</b>' +
      '<p>' + (sent
        ? (ONLINE ? '已经发送到反馈接口。' : '已经提交到反馈后台，谢谢。')
        : (ONLINE
          ? '发送失败，已保存草稿，可复制或重试。'
          : (USE_NETLIFY_FORMS
            ? '提交失败，已保存在本机，可复制后重试或发邮件。'
            : (HAS_CHANNEL
              ? '反馈已保存在本机，请点下方「发邮件」或「去 GitHub 提 issue」发送。'
              : '当前未接后端，反馈已保存为草稿，可复制或发邮件。')))) + '</p>' +
      '<div class="actions"><button class="btn btn-sm" data-fb-copy>复制反馈内容</button>' + mail + gh +
      '<button class="btn btn-sm btn-ghost" data-fb-again>再写一条</button></div></div>';
    if (window.MPTrack) MPTrack.event('feedback_submit', { type: entry.type, sent: !!sent });
  }

  /* Netlify Forms 提交：同域 POST /，表单字段名与 index.html 里的隐藏 form 对应。
     用 urlencoded 而不是 JSON —— Netlify Forms 收的是标准表单编码。
     meta 是对象，这里拍平成字符串存。 */
  function submitToNetlifyForms(entry) {
    var form = document.querySelector('form[name="mp-feedback"]');
    if (!form) return Promise.reject(new Error('form not found'));
    var payload = {
      'id': entry.id,
      'ts': entry.ts,
      'type': entry.type,
      'rating': String(entry.rating || 0),
      'text': entry.text,
      'contact': entry.contact,
      'page': entry.page,
      'model': entry.model,
      'meta': entry.meta && Object.keys(entry.meta).length ? JSON.stringify(entry.meta) : '',
      'bot-field': entry['bot-field'] || ''
    };
    var body = Object.keys(payload).map(function (k) {
      return encodeURIComponent(k) + '=' + encodeURIComponent(payload[k]);
    }).join('&');
    return fetch('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
    });
  }

  function submit() {
    var entry = collect();
    if (!entry) return;
    save(entry);
    if (!CAN_SUBMIT) { showDone(HAS_CHANNEL ? '反馈已保存，请选择发送方式' : '草稿已保存', entry, false); return; }
    var btn = $('fbSubmit');
    btn.disabled = true; btn.textContent = '发送中…';
    var job = ONLINE
      ? fetch(FB.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry)
      }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
      })
      : submitToNetlifyForms(entry);
    job.then(function () {
      showDone('已发送，谢谢', entry, true);
    }).catch(function () {
      showDone('发送失败，已保存在本地', entry, false);
    }).finally(function () {
      btn.disabled = false; btn.textContent = '提交反馈';
    });
  }
  function open() {
    var d = $('feedbackDlg');
    if (!d) return;
    if (d.open) { $('fbText').focus(); return; }
    d.showModal();
    if (window.MPTrack) MPTrack.event('feedback_open', { page: pageLabel() });
    setTimeout(function () { $('fbText').focus(); }, 60);
  }
  function reset() {
    $('fbText').value = '';
    $('fbContact').value = '';
    $('fbDone').innerHTML = '';
    sel.rating = 0;
    sel.type = '体验问题';
    renderTypes(); renderStars();
    $('fbErr').classList.remove('show');
  }
  function init() {
    if (!$('feedbackDlg')) return;
    renderTypes(); renderStars();
    $('fbTypes').addEventListener('click', function (e) {
      var b = e.target.closest('[data-fb-type]'); if (!b) return;
      sel.type = b.getAttribute('data-fb-type'); renderTypes();
    });
    $('fbStars').addEventListener('click', function (e) {
      var b = e.target.closest('[data-fb-star]'); if (!b) return;
      sel.rating = +b.getAttribute('data-fb-star'); renderStars();
    });
    document.querySelectorAll('#feedbackBtn, [data-open-feedback]').forEach(function (b) {
      b.addEventListener('click', open);
    });
    $('fbClose').addEventListener('click', function () { $('feedbackDlg').close(); });
    $('feedbackDlg').addEventListener('click', function (e) { if (e.target === $('feedbackDlg')) $('feedbackDlg').close(); });
    if (!ONLINE) {
      $('fbSubmit').textContent = HAS_CHANNEL ? '保存并发送' : '保存草稿';
      var note = document.querySelector('.fb-note');
      if (note) note.textContent = HAS_CHANNEL
        ? '反馈会先保存在本机，再选择「发邮件」或「去 GitHub 提 issue」发送；不会假装已提交。'
        : '当前未接后端：反馈只保存在本机，可复制后发邮件。配置 endpoint 后才会真正提交。';
    }
    $('fbSubmit').addEventListener('click', submit);
    $('fbCopy').addEventListener('click', function () {
      var entry = collect(); if (!entry) return;
      save(entry); copyText(format(entry));
      if (window.MPTrack) MPTrack.event('feedback_copy', { type: entry.type });
    });
    $('fbText').addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') submit();
    });
    $('fbDone').addEventListener('click', function (e) {
      if (e.target.closest('[data-fb-copy]')) copyText(format(lastEntry));
      if (e.target.closest('[data-fb-again]')) { reset(); $('fbText').focus(); }
    });
    try {
      if (new URLSearchParams(location.search).get('feedback') === '1') setTimeout(open, 300);
    } catch (e) { }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
