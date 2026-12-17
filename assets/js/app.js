  // 价格实时核验：每次查看时向本站请求最新快照，并显示快照时间与数据年龄
/* 界面逻辑：纯原生 JS，无构建、无依赖，可直接双击 index.html 打开。 */
(function () {
  'use strict';
  var MODELS = (window.MP_MODELS || []).concat(window.MP_MODELS_EXTRA || []).concat(window.MP_MODELS_GLOBAL2 || []).concat(window.MP_MODELS_GLOBAL3 || []).concat(window.MP_MODELS_GLOBAL4 || []).concat(window.MP_MODELS_GLOBAL5 || []).concat(window.MP_MODELS_GLOBAL6 || []);
  var SOLUTIONS = window.MP_SOLUTIONS || [];
  var TASKS = window.MP_TASKS || [];
  var ALGOS = window.MP_ALGOS || [];
  var DOMAINS = window.MP_DOMAINS || [];
  var META = window.MP_META || {};
  var E = window.MPEngine;
  var CLIP = {};
  var clipSeq = 0;

  var state = {
    view: 'pick', plan: null, route: 'quality', files: [], autoProblem: '',
    allowRelax: false,
    audience: (function () { try { return localStorage.getItem('mp_audience') || 'beginner'; } catch (e) { return 'beginner'; } })(),
    callsPerDay: (function () { try { return Math.max(1, Number(localStorage.getItem('mp_calls_per_day') || 20)); } catch (e) { return 20; } })(),
    lib: { country: 'all', tier: 'all', flag: 'all', q: '', sort: 'power', page: 1,
      modality: 'all', ability: 'all', license: 'all', status: 'all' },
    algo: { cat: '全部', q: '' },
    prompt: { cat: 'all', q: '', limit: 48 }
  };
  var MAX_FILES = 3, MAX_SIZE = 15 * 1024 * 1024;
  var priceCheck = null;
  // 价格实时核验：每次查看时向本站请求最新快照，并显示快照时间与数据年龄
  var priceLive = { status: 'idle', checkedAt: 0, snapshotAt: '', msg: '' };
  var promptPacksLoaded = false, promptPacksLoading = false;
  function ensurePrompts(cb) {
    if (promptPacksLoaded) { if (cb) cb(); return; }
    if (promptPacksLoading) { setTimeout(function () { ensurePrompts(cb); }, 120); return; }
    promptPacksLoading = true;
    var files = ['prompts-pack-1', 'prompts-pack-2', 'prompts-pack-3', 'prompts-pack-4', 'prompts-pack-5'];
    var left = files.length;
    files.forEach(function (name) {
      var s = document.createElement('script');
      s.src = 'assets/js/data/' + name + '.js';
      s.onload = s.onerror = function () {
        if (--left === 0) {
          promptPacksLoaded = true;
          promptPacksLoading = false;
          if (window.MPPrompt && MPPrompt.all.clearCache) MPPrompt.all.clearCache();
          if (cb) cb();
        }
      };
      document.body.appendChild(s);
    });
  }

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) { return E.fmt(n); }
  function pct(v) { return Math.max(4, Math.min(100, Math.round(v * 10))); }

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  function copyText(text, okMsg) {
    var msg = okMsg || '已复制';
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { toast(msg); }, function () { fallbackCopy(text, msg); });
    } else fallbackCopy(text, msg);
  }
  function fallbackCopy(text, okMsg) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(okMsg || '已复制'); } catch (e) { toast('复制失败，请手动选择'); }
    document.body.removeChild(ta);
  }
  function copyBtn(text, label) {
    var k = 'c' + (++clipSeq); CLIP[k] = text;
    return '<button class="btn btn-sm copy-btn" data-copy="' + k + '">' + esc(label || '复制') + '</button>';
  }

  /* ================= 附件 ================= */
  function extLabel(name) {
    var m = /\.([a-z0-9]+)$/i.exec(name || '');
    return m ? m[1].toUpperCase().slice(0, 4) : 'FILE';
  }
  function renderFiles() {
    var box = $('fileList');
    if (!box) return;
    box.innerHTML = state.files.map(function (f) {
      var status = f.status === 'reading' ? '解析中…' : ((f.status === 'error' || f.status === 'meta') ? '仅元数据' : '已解析');
      var meta = f.status === 'reading' ? (f.sizeText || '') : (f.brief || f.sizeText || '');
      return '<div class="file-chip" data-fid="' + esc(f.id) + '">' +
        '<span class="fc-ico">' + esc(extLabel(f.name)) + '</span>' +
        '<span class="fc-main"><b>' + esc(f.name) + '</b><span>' + esc(meta) + '</span></span>' +
        '<span class="fc-status ' + (f.status === 'error' ? 'err' : '') + '">' + esc(status) + '</span>' +
        '<button class="fc-del" data-del="' + esc(f.id) + '" title="移除" aria-label="移除">×</button>' +
        '</div>';
    }).join('');
  }
  function renderFileAnalysis() {
    var box = $('fileAnalysis');
    if (!box) return;
    var ok = state.files.filter(function (f) { return f.status !== 'reading'; });
    if (!ok.length) { box.innerHTML = ''; return; }
    var rows = ok.map(function (f) {
      var tag = f.status === 'error' ? '仅读取了文件信息' : (f.typeLabel || f.kind || '');
      return '<div class="fa-row"><i>' + esc(extLabel(f.name)) + '</i><b title="' + esc(f.name) + '">' + esc(f.name) + '</b>' +
        '<span>' + esc(tag) + (f.chars ? ' · 约 ' + f.chars + ' 字' : '') + (f.needsVision ? ' · 需要视觉' : '') + '</span></div>';
    }).join('');
    var vision = ok.some(function (f) { return f.needsVision; });
    box.innerHTML = '<div class="fa-head"><b>已读取 ' + ok.length + ' 个附件</b>' +
      '<span>' + (vision ? '会自动按「需要视觉」筛选模型' : '已按附件篇幅调整上下文门槛') + '</span>' +
      '<button class="btn btn-sm" id="useFileBtn">用附件生成问题描述</button></div>' +
      rows +
      '<div class="fa-note">文件只在本机解析，不会上传；选定模型后请把原文件拖进它的对话框，提示词里已写好附件说明。</div>';
  }
  function syncAutoProblem(force) {
    if (!state.files.length || !window.MPFile) return;
    var cur = $('problemInput').value.trim();
    if (!force && cur && cur !== state.autoProblem) return;
    state.autoProblem = window.MPFile.suggestProblem(state.files);
    $('problemInput').value = state.autoProblem;
    $('charCount').textContent = state.autoProblem.length + ' 字';
  }
  async function ingestFiles(fileList) {
    if (!window.MPFile) { toast('文件解析模块未加载'); return; }
    var arr = Array.prototype.slice.call(fileList || []);
    for (var i = 0; i < arr.length; i++) {
      if (state.files.length >= MAX_FILES) { toast('最多 3 个文件'); break; }
      var file = arr[i];
      if (file.size > MAX_SIZE) { toast(file.name + ' 超过 15MB'); continue; }
      var seed = { id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: file.name, size: file.size, sizeText: window.MPFile.fmtSize(file.size), status: 'reading' };
      state.files.push(seed); renderFiles();
      try {
        var res = await window.MPFile.analyze(file);
        res.id = seed.id;
        Object.assign(seed, res);
        if (seed.status !== 'error' && seed.status !== 'meta') seed.status = 'ok';
      } catch (e) {
        seed.status = 'error'; seed.brief = seed.sizeText + ' · 解析失败';
      }
      renderFiles();
    }
    renderFileAnalysis();
    syncAutoProblem(false);
  }
  function removeFile(id) {
    state.files = state.files.filter(function (f) { return f.id !== id; });
    if (state.files.length && state.autoProblem && $('problemInput').value.trim() === state.autoProblem) {
      syncAutoProblem(true);
    } else if (!state.files.length && $('problemInput').value.trim() === state.autoProblem) {
      $('problemInput').value = ''; $('charCount').textContent = '0 字';
      state.autoProblem = '';
    }
    renderFiles(); renderFileAnalysis();
  }

  /* ================= 任务大厅 ================= */
  function taskCost(t) {
    var m = modelById(t.model);
    if (!m) return null;
    var per = E.estimateCost(m, t.sample.inTok, t.sample.outTok);
    return { m: m, per: per, total: per * (t.sample.calls || 1) };
  }
  function renderTaskHall() {
    var box = $('taskGrid');
    if (!box) return;
    box.innerHTML = TASKS.map(function (t) {
      var c = taskCost(t);
      return '<article class="task-card js-task" data-task="' + esc(t.id) + '" tabindex="0">' +
        '<div class="tc-top"><span class="tc-icon">' + esc(t.icon) + '</span><span class="tc-level">' + esc(t.level) + '</span></div>' +
        '<h3>' + esc(t.title) + '</h3><p>' + esc(t.desc) + '</p>' +
        '<div class="tc-foot"><span>约 ¥' + fmt(c ? c.total : 0, 2) + ' / ' + t.sample.calls + ' 次</span>' +
        '<span>' + esc(c ? c.m.name : '') + '</span></div></article>';
    }).join('');
  }
  function openWhy(id) {
    var t = TASKS.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    var c = taskCost(t);
    var altModel = modelById(t.compare);
    var altTotal = altModel ? E.estimateCost(altModel, t.sample.inTok, t.sample.outTok) * t.sample.calls : 0;
    var save = altTotal > 0 ? Math.round((1 - c.total / altTotal) * 100) : 0;
    $('whyTitle').textContent = t.title;
    $('whySub').textContent = '推荐 ' + (c ? c.m.name + ' · L' + c.m.tier : t.level);
    $('whyBody').innerHTML =
      '<div class="why-grid">' +
      '<div class="why-box"><span>这个任务大约</span><b>' + (c.total <= 0 ? '免费' : '¥' + fmt(c.total, 3)) + ' / ' + t.sample.calls + ' 次</b><i>按 ' + t.sample.calls + ' 次估算</i></div>' +
      '<div class="why-box"><span>换成 ' + esc(altModel ? altModel.name : '旗舰') + '</span><b>¥' + fmt(altTotal, 2) + '</b><i>' +
      (c.total <= 0 ? '从 0 到付费' : '约贵 ' + Math.round(altTotal / c.total) + ' 倍') + '</i></div>' +
      '<div class="why-box accent"><span>用推荐方案省</span><b>' + (save > 0 ? save + '%' : '—') + '</b><i>效果差距要用 A/B 验证</i></div>' +
      '</div>' +
      '<h4>为什么推荐它</h4><ul class="why-list">' + t.why.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>' +
      '<div class="why-note">成本按公开价快照估算，实际受缓存、Batch、阶梯计价影响；「省多少」不等于「效果差多少」。</div>' +
      '<div class="why-actions"><button class="btn btn-primary" data-start-task="' + esc(t.id) + '">开始这个任务</button>' +
      '<button class="btn btn-ghost" data-view="solutions">看相关方案</button></div>';
    if (window.MPTrack) MPTrack.event('task_open', { id: t.id });
    if ($('whyDlg').open) $('whyDlg').close();
    $('whyDlg').showModal();
  }
  function startTask(id) {
    var t = TASKS.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    $('problemInput').value = t.prompt;
    $('charCount').textContent = t.prompt.length + ' 字';
    try {
      document.querySelector('input[name=budget][value="' + t.budget + '"]').checked = true;
      document.querySelector('input[name=time][value="' + t.time + '"]').checked = true;
      document.querySelector('input[name=tokens][value="' + t.tokens + '"]').checked = true;
    } catch (e) { }
    $('whyDlg').close();
    showView('pick');
    if (window.MPTrack) MPTrack.event('task_start', { id: id });
    setTimeout(function () { runPlan(); }, 120);
  }

  /* ================= 导航 ================= */
  function showView(name, replace) {
    state.view = name;
    document.querySelectorAll('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.getAttribute('data-view') === name); });
    try {
      if (location.hash !== '#' + name) {
        if (replace) history.replaceState(null, '', '#' + name);
        else history.pushState(null, '', '#' + name);
      }
    } catch (e) {
      try { location.hash = name; } catch (err) { }
    }
    if (window.MPTrack) MPTrack.event('view', { name: name });
    if (name === 'about' && typeof renderAboutTrack === 'function') renderAboutTrack();
    if (name === 'prompts') {
      ensurePrompts(function () {
        renderPromptFilters();
        renderPrompts();
        if ($('heroTasks')) $('heroTasks').innerHTML = allPrompts().length + '<em>套</em>';
        renderAbout();
      });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ================= 分享链接 & 本地历史 ================= */

  /* ================= 选型 ================= */
  function readForm() {
    var problem = $('problemInput').value.trim();
    if (problem.length < 6 && !state.files.length) {
      $('formErr').classList.add('show'); return null;
    }
    $('formErr').classList.remove('show');
    if (problem.length < 6) {
      problem = window.MPFile ? window.MPFile.suggestProblem(state.files) : '请分析我上传的文件，找出关键问题并给出建议';
      $('problemInput').value = problem;
      $('charCount').textContent = problem.length + ' 字';
    }
    var budget = document.querySelector('input[name=budget]:checked').value;
    var time = document.querySelector('input[name=time]:checked').value;
    var tokens = document.querySelector('input[name=tokens]:checked').value;
    var need = {};
    document.querySelectorAll('.check input:checked').forEach(function (c) { need[c.value] = true; });
    // 地区默认 any：不因国籍降权。海外模型只有在用户明确要"国内直连"时才轻微降权
    var regionPref = document.querySelector('input[name=regionPref]:checked');
    var region = regionPref ? regionPref.value : 'any';
    // 中文需求：只有任务本身需要中文输出时才启用中文维度加权
    var needChinese = /中文|汉语|中文的|翻译成中文|润色|公文|报告|周报|方案|小说|公众号/.test(problem);
    return {
      problem: problem, budget: budget, time: time, tokens: tokens,
      lang: 'zh', region: region, needChinese: needChinese, local: !!need.local,
      requireVision: !!need.vision, requireAudio: !!need.audio, requireVideo: !!need.video,
      requireCtx: need.longdoc ? 200000 : 0,
      domainId: $('domainSelect').value || '',
      need: need, files: state.files.slice(),
      allowRelax: !!state.allowRelax
    };
  }

  function runPlan(auto, instant) {
    if (state.files.some(function (x) { return x.status === 'reading'; })) {
      toast('附件还在解析，稍等一两秒'); return;
    }
    var f = readForm();
    if (!f) return;
    var btn = $('runBtn'); btn.disabled = true; btn.textContent = '正在拆解与匹配…';
    if ($('results')) $('results').setAttribute('aria-busy', 'true');
    setTimeout(function () {
      try {
        applyNeed(f);
        var plan = E.buildPlan(f.problem, f);
        state.plan = plan;
        state.route = plan.routeKey;
        renderResults();
        if ($('results')) $('results').setAttribute('aria-busy', 'false');
        var el = $('results');
        if (el && !auto) {
          if (instant) {
            // CSS 里 html{scroll-behavior:smooth} 会把 auto 也变成动画，这里临时关掉
            var de = document.documentElement, prev = de.style.scrollBehavior;
            de.style.scrollBehavior = 'auto';
            el.scrollIntoView({ block: 'start' });
            de.style.scrollBehavior = prev;
          } else {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
      } catch (err) {
        console.error(err);
        if ($('results')) $('results').setAttribute('aria-busy', 'false');
        toast('生成失败：' + err.message);
      } finally {
        btn.disabled = false; btn.textContent = '生成选型方案';
      }
    }, 60);
  }

  function applyNeed(f) {
    if (!f.need) return;
    // 在拆解后按用户勾选的硬需求过滤：此处通过全局临时标记，由 render 前处理
    window.__needFlags = f.need;
  }

  function routePicks(plan, key) {
    return plan.routes[key].picks;
  }

  function showScoreAudit(audit) {
    var a = audit || {};
    var list = function (arr) {
      return (arr && arr.length) ? '<ul class="list">' + arr.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '<p class="muted">没有记录</p>';
    };
    $('scoreBody').innerHTML =
      '<p><b>匹配依据</b></p>' + list(a.matched) +
      (a.method ? '<p><b>怎么算的</b></p><p class="muted">' + esc(a.method) + '</p>' : '') +
      '<p><b>还没有验证</b></p>' + list(a.unverified) +
      '<p><b>数据来源</b></p><p class="muted">' + esc(a.source || '自研十维') + ' · 评估日 ' + esc(a.evaluatedAt || '—') + '</p>' +
      '<div class="dlg-note">' + esc(a.caveat || '这是规则匹配分，不是成功率，也不是官方 benchmark。') + '</div>';
    var d = $('scoreDlg');
    if (d && !d.open) d.showModal();
  }

  function bindScoreHelp(root) {
    if (!root) return;
    root.querySelectorAll('.score-help').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var a = {};
        try { a = JSON.parse(b.getAttribute('data-audit') || '{}'); } catch (err) { }
        showScoreAudit(a);
      });
    });
  }

  function relaxedCodesText(codes) {
    var names = { local: '私有化/内网', ctx: '上下文长度', vision: '图片输入', audio: '音频输入', video: '视频输入', free: '零预算' };
    if (!codes || !codes.length) return '冲突的硬性要求';
    return codes.map(function (c) { return names[c] || c; }).join('、');
  }

  function hardConstraintHtml(conflicts) {
    var labels = {
      local: '必须私有化：闭源模型被排除',
      ctx: '上下文不足：部分模型装不下你的资料',
      vision: '必须支持图片输入',
      audio: '必须支持音频输入',
      video: '必须支持视频输入',
      free: '零预算（不能有 API 账单）'
    };
    var list = Object.keys(conflicts).map(function (k) {
      return '<li><b>' + esc(labels[k] || k) + '</b><span>' + conflicts[k] + ' 个模型被这条要求排除</span></li>';
    }).join('');
    return '<div class="hard-empty">' +
      '<h3>暂无符合硬性条件的模型</h3>' +
      '<p>系统没有自动放宽条件。下面每一条都单独卡住了结果，你可以逐项取消，或只放宽冲突的那几条。</p>' +
      '<ul class="conflict-list">' + list + '</ul>' +
      '<div class="actions">' +
      '<button class="btn btn-primary" id="allowRelaxBtn">只放宽上面冲突的这几条并重新搜索</button>' +
      '<span class="hint-line" style="margin:0">其他硬性要求仍然生效，结果里会标明放宽了哪几条。</span>' +
      '</div></div>';
  }

  function audienceTabsHtml() {
    return '<div class="audience-tabs" role="tablist">' +
      '<button class="' + (state.audience === 'beginner' ? 'on' : '') + '" data-audience="beginner">新手 · 只看费用</button>' +
      '<button class="' + (state.audience === 'dev' ? 'on' : '') + '" data-audience="dev">开发者 · 看 Token</button>' +
      '</div>';
  }

  // 结果分享：把问题与约束编码进 URL，对方打开可还原同一份方案
  function shareUrlOf() {
    var f = readForm();
    if (!f) return '';
    var payload = {
      v: 1,
      q: f.problem,
      b: f.budget, t: f.time, k: f.tokens,
      n: { local: !!f.local, vision: !!f.requireVision, audio: !!f.requireAudio, video: !!f.requireVideo, longdoc: f.requireCtx > 0 },
      d: f.domainId,
      c: state.callsPerDay, a: state.audience
    };
    var json = JSON.stringify(payload);
    var b64 = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return location.origin + location.pathname + '?s=' + b64 + '#pick';
  }

  function applyShareState() {
    var raw = '';
    try { raw = new URLSearchParams(location.search).get('s') || ''; } catch (e) { }
    if (!raw) return false;
    var json = '';
    try {
      var s64 = raw.replace(/-/g, '+').replace(/_/g, '/');
      while (s64.length % 4) s64 += '=';
      json = decodeURIComponent(escape(atob(s64)));
    } catch (e) { return false; }
    var p = null;
    try { p = JSON.parse(json); } catch (e) { }
    if (!p || !p.q || String(p.q).trim().length < 6) return false;
    $('problemInput').value = p.q;
    $('charCount').textContent = p.q.length + ' 字';
    if (p.b) { var rb = document.querySelector('input[name=budget][value="' + p.b + '"]'); if (rb) rb.checked = true; }
    if (p.t) { var rt = document.querySelector('input[name=time][value="' + p.t + '"]'); if (rt) rt.checked = true; }
    if (p.k) { var rk = document.querySelector('input[name=tokens][value="' + p.k + '"]'); if (rk) rk.checked = true; }
    if (p.n) {
      document.querySelector('.check input[value="local"]').checked = !!p.n.local;
      document.querySelector('.check input[value="vision"]').checked = !!p.n.vision;
      document.querySelector('.check input[value="audio"]').checked = !!p.n.audio;
      document.querySelector('.check input[value="video"]').checked = !!p.n.video;
      document.querySelector('.check input[value="longdoc"]').checked = !!p.n.longdoc;
    }
    if (p.d && $('domainSelect')) $('domainSelect').value = p.d;
    if (p.c) state.callsPerDay = Math.max(1, Number(p.c) || 20);
    if (p.a === 'dev' || p.a === 'beginner') state.audience = p.a;
    state.allowRelax = false;
    setTimeout(function () { runPlan(false, true); }, 120);
    return true;
  }

  // 导出配置：把当前约束存成本地 JSON，方便用户保存或换设备恢复
  function exportConfig() {
    var f = readForm();
    if (!f) { toast('先填写问题再导出'); return; }
    var payload = {
      v: 1, exportedAt: new Date().toISOString(),
      problem: f.problem, budget: f.budget, time: f.time, tokens: f.tokens,
      need: f.need, domainId: f.domainId,
      callsPerDay: state.callsPerDay, audience: state.audience
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '模选配置-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 200);
    toast('配置已导出');
  }

  function conclusionHtml(plan) {
    var route = plan.routes[state.route];
    var pick = route && route.picks ? route.picks[0] : null;
    if (!pick) return '';
    var m = pick.model;
    var monthly = pick.cost * state.callsPerDay * 30;
    var reasons = (pick.reasons || []).slice(0, 3);
    var alt = route.picks[1] ? route.picks[1].model : null;
    var steps = [
      '复制第一句提示词，发到 <b>' + esc(m.name) + '</b>',
      (plan.files && plan.files.length)
        ? '先核对附件摘要是否覆盖关键内容，再试跑'
        : '先用一段真实内容小样本试跑，确认输出格式',
      alt
        ? '结果不理想时，切到备选 <b>' + esc(alt.name) + '</b>'
        : '把结果和问题一起复制，方便下次复用'
    ];
    return '<section class="conclusion">' +
      '<div class="conclusion-kicker">首选方案</div>' +
      '<div class="conclusion-main"><h2>' + esc(m.name) + '</h2>' +
      '<span class="tier tier-' + m.tier + '">' + esc(E.tierLabel(m.tier)) + '</span></div>' +
      '<p class="conclusion-price beginner-only">单次约 <b>¥' + fmt(pick.cost, 3) + '</b> · 每天 ' + state.callsPerDay + ' 次约 <b>¥' + fmt(monthly, 2) + '/月</b></p>' +
      '<p class="conclusion-price dev-only">本步约 <b>¥' + fmt(pick.cost, 3) + '</b> · ' + esc(priceShort(m)) + ' / 百万 token</p>' +
      '<div class="why-pick"><div class="why-label">为什么是它</div>' +
      '<ul class="conclusion-reasons">' + reasons.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
      ((pick.cautions && pick.cautions.length) ? '<div class="why-caution">要注意：' + esc(pick.cautions.slice(0, 2).join('；')) + '</div>' : '') +
      '</div>' +
      '<ol class="next-steps">' + steps.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol>' +
      '<div class="conclusion-actions">' +
      '<button class="btn btn-primary" id="copyFirstPrompt">复制第一句提示词</button>' +
      '<button class="btn btn-ghost" id="sharePlanBtn">复制分享链接</button>' +
      '<button class="btn btn-ghost" id="exportConfigBtn">导出配置</button>' +
      '<button class="btn btn-ghost" id="showAllSteps">展开完整拆解</button>' +
      '<label class="calls-input">每天 <input id="callsPerDay" type="number" min="1" value="' + state.callsPerDay + '"> 次</label>' +
      '</div></section>';
  }

  function resultFeedbackHtml(plan) {
    var route = plan.routes[state.route];
    var pick = route && route.picks ? route.picks[0] : null;
    if (!pick) return '';
    return '<div class="result-feedback" id="resultFeedback" data-model="' + esc(pick.model.id) + '">' +
      '<div class="rf-head"><b>这个推荐能直接用吗？</b><span>反馈进入本站后台，不发给模型厂商</span></div>' +
      '<div class="rf-actions">' +
      '<button class="btn btn-sm" data-rf="yes">能直接用</button>' +
      '<button class="btn btn-sm" data-rf="partial">部分能用</button>' +
      '<button class="btn btn-sm" data-rf="no">不能用</button>' +
      '</div>' +
      '<input id="rfReason" class="rf-reason" maxlength="200" placeholder="可选：哪里不对？价格 / 能力 / 提示词 / 模型不支持">' +
      '<div class="rf-done" id="rfDone" aria-live="polite" hidden></div>' +
      '</div>';
  }

  function bindResultFeedback(plan) {
    var box = $('resultFeedback');
    if (!box) return;
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-rf]');
      if (!b || box.getAttribute('data-sent') === '1') return;
      var helpful = b.getAttribute('data-rf');
      var reason = (($('rfReason') && $('rfReason').value) || '').trim();
      var model = box.getAttribute('data-model') || '';
      var task = (plan.problem || '').slice(0, 120);
      var entry = { helpful: helpful, reason: reason, model: model, task: task, ts: new Date().toISOString() };
      try {
        var arr = JSON.parse(localStorage.getItem('mp_result_feedback') || '[]');
        arr.push(entry);
        localStorage.setItem('mp_result_feedback', JSON.stringify(arr.slice(-100)));
      } catch (err) { }
      box.setAttribute('data-sent', '1');
      box.querySelectorAll('[data-rf]').forEach(function (x) { x.disabled = true; });
      var done = $('rfDone');
      if (done) { done.textContent = '已记录，谢谢。公共统计在样本足够后公布。'; done.hidden = false; }
    });
  }

  function renderResults() {
    var plan = state.plan;
    if (!plan) return;
    // 记住用户是否展开了完整拆解：改「每天调用次数」或切路线都会重渲染整个结果区，
    // 不记住的话用户刚展开的内容会被立刻折叠掉，看起来像「点了没反应」。
    var wasOpen = (function () {
      var d = $('resultDetails');
      return !!(d && d.open);
    })();
    var conflicts = plan.constraintConflicts || {};
    if (Object.keys(conflicts).length && !plan.relaxed) {
      $('results').innerHTML = hardConstraintHtml(conflicts);
      var rb = $('allowRelaxBtn');
      if (rb) rb.addEventListener('click', function () {
        state.allowRelax = true;
        runPlan(false, true);
      });
      return;
    }
    var domain = plan.domain;
    var chips = [
      '<span class="chip acc">' + esc(domain.icon || '*') + ' ' + esc(domain.name) + '</span>',
      '<span class="chip">预算：' + budgetLabel(plan.opts.budget) + '</span>',
      '<span class="chip">时间：' + timeLabel(plan.opts.time) + '</span>',
      '<span class="chip dev-only">Token：' + tokenLabel(plan.opts.tokens) + '</span>'
    ];
    if (plan.opts.local) chips.push('<span class="chip">仅本地部署</span>');
    if (plan.files && plan.files.length) chips.push('<span class="chip acc">附件 ' + plan.files.length + ' 个</span>');
    if (plan.opts.region === 'cn') chips.push('<span class="chip">国内直连优先</span>');

    var html = audienceTabsHtml() + conclusionHtml(plan) + resultFeedbackHtml(plan);
    if (plan.relaxed) {
      html += '<div class="warn-banner">已按你的确认放宽：' + esc(relaxedCodesText(plan.relaxedCodes)) + '。其他硬性要求仍然生效，请自行复核。</div>';
    }
    if (plan.regionDowngraded) {
      html += '<div class="sync-note">已因「国内直连优先」轻微降权 ' + plan.regionDowngraded +
        ' 个海外模型（每个 -1 分），不是排除；取消该偏好即可恢复同分排序。</div>';
    }
    html += '<details class="result-details" id="resultDetails"><summary>查看完整拆解、成本与每一步推荐</summary>';
    if (plan.files && plan.files.length) html += fileSummaryHtml(plan.files);
    html += '<div class="result-head"><div><h2>你的问题被拆成 <span>' + plan.subtasks.length + '</span> 步</h2>' +
      '<div style="font-size:13px;color:var(--dim);margin-top:4px">先拆解，再按你的时间 / 预算 / token 约束逐步骤匹配模型</div></div></div>';
    html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">' + chips.join('') + '</div>';
    html += '<div class="summary"><div class="st-title">执行策略</div><p id="strategyText">' + esc(E.strategyText(plan, state.route)) + '</p>' +
      '<div class="route-note" id="saveLine">' + saveLine(plan, state.route) + '</div>' +
      '<div class="route-tabs" id="routeTabs">' + routeTabs(plan) + '</div>' +
      '<div class="route-note" id="routeNote">' + esc(plan.routes[state.route].desc) + '</div>' +
      (plan.notes.length ? '<div class="notes">' + plan.notes.map(function (n) { return '<div>' + esc(n) + '</div>'; }).join('') + '</div>' : '') +
      '</div>';
    html += matchedPanel(plan);
    html += '<div id="subtaskList">' + renderSubtasks() + '</div>';
    html += '<div class="actions"><button class="btn" id="copyPlanBtn">复制完整方案</button>' +
      '<button class="btn" id="copyScriptBtn">复制整段话术</button>' +

      '<button class="btn btn-ghost" id="printPlanBtn">打印 / 存 PDF</button>' +
      '<span class="hint-line" style="margin:0">价格为公开价快照，实际以下单页为准</span></div></details>';
    $('results').innerHTML = html;
    // 恢复用户之前的展开状态（按钮文案也跟着走，避免出现「已展开但按钮还写着展开」）
    if (wasOpen) {
      var d2 = $('resultDetails');
      if (d2) { d2.open = true; d2.setAttribute('open', ''); }
      var sb2 = $('showAllSteps');
      if (sb2) { sb2.textContent = '已展开完整拆解'; sb2.disabled = true; }
    }

    bindScoreHelp($('results'));
    $('dlgBody').addEventListener('click', function (e) {
      var b = e.target.closest('[data-report-model]');
      if (!b) return;
      var mid = b.getAttribute('data-report-model');
      var field = b.getAttribute('data-report-field');
      var mm = modelById(mid);
      var hint = '[数据纠错] 模型：' + (mm ? mm.name : mid) + '（' + mid + '）· 字段：' + field +
        '\n我看到的正确值：\n来源链接：';
      var fb = $('fbText');
      if (fb) fb.value = hint;
      var dlg = $('feedbackDlg');
      if (dlg) { if (!dlg.open) dlg.showModal(); setTimeout(function(){ fb && fb.focus(); }, 40); }
    });
    bindResultFeedback(plan);

    $('routeTabs').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-route]'); if (!b) return;
      state.route = b.getAttribute('data-route');
      $('routeTabs').innerHTML = routeTabs(plan);
      $('routeNote').textContent = plan.routes[state.route].desc;
      $('strategyText').textContent = E.strategyText(plan, state.route);
      $('saveLine').textContent = saveLine(plan, state.route);
      $('subtaskList').innerHTML = renderSubtasks();
      bindScoreHelp($('subtaskList'));
    });
    $('copyPlanBtn').addEventListener('click', function () { copyText(planToText(plan)); });
    $('copyScriptBtn').addEventListener('click', function () { copyText(window.MPPrompt.fullScript(plan, state.route)); });
    $('printPlanBtn').addEventListener('click', function () { window.print(); });
    var firstBtn = $('copyFirstPrompt');
    if (firstBtn) firstBtn.addEventListener('click', function () {
      var first = plan.subtasks[0];
      var fp = plan.routes[state.route].picks[0];
      if (first && fp) copyText(window.MPPrompt.tailor(first.prompt, fp.model, plan, first));
    });
    var shareBtn = $('sharePlanBtn');
    if (shareBtn) shareBtn.addEventListener('click', function () {
      var url = shareUrlOf();
      if (!url) { toast('先生成一份方案再分享'); return; }
      copyText(url, '分享链接已复制');
    });
    var expBtn = $('exportConfigBtn');
    if (expBtn) expBtn.addEventListener('click', exportConfig);
    var showBtn = $('showAllSteps');
    if (showBtn) showBtn.addEventListener('click', function () {
      var d = $('resultDetails');
      if (!d) { toast('没有可展开的拆解'); return; }
      d.open = true;
      // 用 setAttribute 兜底：个别浏览器对 details.open 的赋值时机敏感
      d.setAttribute('open', '');
      showBtn.textContent = '已展开完整拆解';
      showBtn.disabled = true;
      d.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    // 用户直接点 summary 展开时，同步按钮文案
    var detEl = $('resultDetails');
    if (detEl) detEl.addEventListener('toggle', function () {
      var b = $('showAllSteps');
      if (!b) return;
      if (this.open) { b.textContent = '已展开完整拆解'; b.disabled = true; }
      else { b.textContent = '展开完整拆解'; b.disabled = false; }
    });
    var calls = $('callsPerDay');
    if (calls) calls.addEventListener('change', function () {
      state.callsPerDay = Math.max(1, Number(this.value) || 20);
      try { localStorage.setItem('mp_calls_per_day', String(state.callsPerDay)); } catch (e) { }
      renderResults();
    });
  }

  function matchedPanel(plan) {
    if (!window.MPPrompt) return '';
    var matches = window.MPPrompt.match(plan.problem, 3).filter(function (m) {
      return !plan.subtasks.some(function (s) { return s.id === m.item.id; });
    }).slice(0, 2);
    if (!matches.length || matches[0].score < 10) return '';
    var cards = matches.map(function (m) {
      var ready = window.MPPrompt.substitute(m.item.prompt, plan.problem);
      return '<article class="match-card">' +
        '<div class="match-head"><div><span class="p-cat">' + esc(m.item.cat) + '</span><h3>' + esc(m.item.title) + '</h3></div>' +
        '<span class="match-badge">' + (m.score >= 16 ? '高匹配' : '较匹配') + '</span></div>' +
        '<p class="match-why">' + esc(m.item.goal) + '</p>' +
        '<div class="m-tags">' + m.hits.map(function (h) { return '<span class="m-tag">命中：' + esc(h) + '</span>'; }).join('') + '</div>' +
        '<details class="p-explain" style="border-top:0;margin-top:6px"><summary>查看提示词与解释</summary>' +
        '<pre class="match-prompt">' + esc(ready) + '</pre>' +
        window.MPPrompt.explain(m.item) + '</details>' +
        '<div class="p-foot">' + copyBtn(ready, '复制这条') + '</div>' +
        '</article>';
    }).join('');
    return '<div class="panel" style="margin-bottom:16px"><div class="panel-head"><h2>针对这个问题，更贴合的提示词</h2>' +
      '<span class="hint">来自提示词库的语义匹配，可直接复制</span></div>' + cards + '</div>';
  }

  function fileSummaryHtml(files) {
    var rows = files.map(function (f) {
      return '<div class="fa-row"><i>' + esc(extLabel(f.name)) + '</i><b title="' + esc(f.name) + '">' + esc(f.name) + '</b>' +
        '<span>' + esc(f.typeLabel || f.kind || '') + (f.chars ? ' · 约 ' + f.chars + ' 字' : '') +
        (f.needsVision ? ' · 需要视觉' : '') + (f.status === 'error' ? ' · 仅读取元数据' : '') + '</span></div>';
    }).join('');
    return '<div class="file-analysis" style="margin-bottom:14px">' +
      '<div class="fa-head"><b>本次方案基于 ' + files.length + ' 个附件</b><span>上下文门槛与视觉需求已按附件调整</span></div>' +
      rows +
      '<div class="fa-note">附件未上传；把原文件拖进选定模型的对话框即可，提示词里已包含附件说明。</div></div>';
  }

  function saveLine(plan, key) {
    var q = plan.routes.quality.total, cur = plan.routes[key].total;
    if (key === 'quality' || cur >= q) return '当前就是质量优先，全程约 ¥' + fmt(q) + '；想省钱或提速可切换下面的路线。';
    var pctSaved = q > 0 ? Math.round((1 - cur / q) * 100) : 0;
    return '若全程用质量优先方案约 ¥' + fmt(q) + '；当前路线约 ¥' + fmt(cur) + '，省 ' + pctSaved + '%。';
  }

  function routeTabs(plan) {
    var out = '';
    ['quality', 'save', 'fast'].forEach(function (k) {
      var r = plan.routes[k];
      out += '<button data-route="' + k + '" class="' + (state.route === k ? 'on' : '') + '">' +
        r.name + ' · ¥' + fmt(r.total) + '</button>';
    });
    return out;
  }

  function renderSubtasks() {
    var plan = state.plan;
    var picks = routePicks(plan, state.route);
    return plan.subtasks.map(function (st, i) {
      var pick = picks[i];
      var others = st.recs.filter(function (r) { return !pick || r.model.id !== pick.model.id; }).slice(0, 3);
      var html = '<article class="subtask">';
      var modes = (st.mode || []).map(function (x) { return '<span class="mode-tag">' + esc(x) + '</span>'; }).join('');
      html += '<div class="subtask-head"><div class="num">' + (i + 1) + '</div><div><h3>' + esc(st.title) + '</h3><div class="goal">' + esc(st.goal) + '</div>' +
        (modes ? '<div class="sub-modes">建议模式：' + modes + '</div>' : '') + '</div></div>';
      html += '<div class="subtask-body">';
      html += '<div class="rec-list">' + (pick ? recCard(pick, i, true) : '<div class="empty">没有满足硬约束的模型，请放宽条件</div>') + '</div>';
      if (others.length) {
        html += '<div class="alt-row"><b>备选：</b>' + others.map(function (r) {
          return '<button class="link-btn js-model" data-model="' + esc(r.model.id) + '">' + esc(r.model.name) + '</button>' +
            ' <span style="color:var(--dim)">' + MPEngineTier(r.model.tier) + ' · ' + Math.round(r.score) + '规则分 · ' + priceShort(r.model) + '</span>';
        }).join('　') + '</div>';
      }
      if (st.advice) html += '<div class="advice">用法建议：' + esc(st.advice) + '</div>';
      var tailored = pick ? window.MPPrompt.tailor(st.prompt, pick.model, plan, st) : st.prompt;
      html += '<div class="prompt-wrap">' +
        (pick ? '<div class="tailor-note">已按 ' + esc(pick.model.name) + ' 的能力与可用模式改写话术</div>' : '') +
        '<details class="prompt-details"><summary>查看给 ' + (pick ? esc(pick.model.name) : '模型') + ' 的专用话术（推荐）</summary>' +
        '<div class="prompt-box" style="margin-top:8px">' + copyBtn(tailored, '复制话术') + esc(tailored) + '</div>' +
        '</details>' +
        '<details class="prompt-details" style="margin-top:6px"><summary>查看通用版提示词（不绑定模型）</summary>' +
        '<div class="prompt-box" style="margin-top:8px">' + copyBtn(st.prompt, '复制通用版') + esc(st.prompt) + '</div>' +
        '</details></div>';
      html += '</div></article>';
      return html;
    }).join('');
  }

  function MPEngineTier(t) { return E.tierLabel(t); }
  function num(n) { return String(+Number(n).toFixed(2)); }
  function money(n) { return Math.round(n).toLocaleString('zh-CN'); }
  // 价格历史：读取 price-history.json（同一天只保留一条快照）
  function priceHistory() {
    if (window.MP_PRICE_HISTORY) return window.MP_PRICE_HISTORY;
    return [];
  }
  function priceHistoryHtml(m) {
    var hist = priceHistory();
    if (hist.length < 2) {
      return '<div class="hist-note">价格历史正在积累（已有 ' + hist.length + ' 天快照），积累到第 3 天后会显示变化曲线。</div>';
    }
    var pts = hist.map(function (h) {
      var e = (h.entries || {})[m.id];
      if (!e) return null;
      return { date: h.date, p: (e.priceIn || 0) * 0.7 + (e.priceOut || 0) * 0.3, in: e.priceIn, out: e.priceOut };
    }).filter(Boolean);
    if (pts.length < 2) return '<div class="hist-note">该模型近 ' + hist.length + ' 天价格未变化。</div>';
    var min = Math.min.apply(null, pts.map(function (x) { return x.p; }));
    var max = Math.max.apply(null, pts.map(function (x) { return x.p; }));
    var last = pts[pts.length - 1], first = pts[0];
    var delta = first.p ? Math.round((last.p - first.p) / first.p * 100) : 0;
    var w = 100, hgt = 28;
    var svg = pts.map(function (x, i) {
      var px = (i / (pts.length - 1)) * w;
      var py = max === min ? hgt / 2 : hgt - ((x.p - min) / (max - min)) * hgt;
      return '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="1.6" fill="#5eead4"><title>' + x.date + ' ¥' + x.in + '/' + x.out + '</title></circle>';
    }).join('');
    return '<div class="hist">' +
      '<div class="hist-head"><b>价格变化</b><span>' + first.date + ' → ' + last.date + '（' + pts.length + ' 天）</span>' +
      '<span class="' + (delta < 0 ? 'down' : (delta > 0 ? 'up' : 'flat')) + '">' +
      (delta < 0 ? '降了 ' + Math.abs(delta) + '%' : (delta > 0 ? '涨了 ' + delta + '%' : '持平')) + '</span></div>' +
      '<svg viewBox="0 0 ' + w + ' ' + hgt + '" preserveAspectRatio="none" class="hist-svg">' + svg + '</svg>' +
      '<div class="hist-foot"><span>最早 ¥' + first.in + '/' + first.out + '</span><span>最新 ¥' + last.in + '/' + last.out + '</span></div>' +
      '</div>';
  }

  function evidenceLevel(m) {
    if (m.benchmark && m.priceConf === 'official') return 'A';
    if (m.priceConf === 'official' || m.priceConf === 'ref') return 'B';
    return 'C';
  }
  function evidenceText(m) {
    var lv = evidenceLevel(m);
    if (lv === 'A') return '官方价 + 公开评测样本';
    if (lv === 'B') return '价格可追溯 + 人工十维能力评估（无公开评测样本）';
    return '价格为推算/折算，能力为人工十维评估，仅供参考';
  }
  function evidenceBadge(m) {
    var lv = evidenceLevel(m);
    return '<span class="ev ev-' + lv.toLowerCase() + '" title="' + esc(evidenceText(m)) + '">证据 ' + lv + '</span>';
  }
  function priceShort(m) {
    if (m.priceIn === 0 && m.priceOut === 0) return m.open ? '自托管（需 GPU）' : '免费';
    // 估算价加 ≈ 前缀，避免和官方价混淆
    var pre = m.priceConf === 'est' ? '≈' : '';
    return pre + '¥' + num(m.priceIn) + '/' + num(m.priceOut);
  }
  function priceConfLabel(m) {
    // 「推算价」单独用更明确的措辞：56% 的模型都是推算价，
    // 标签写得太轻会让用户误以为可以直接拿去做预算。
    if (m.priceConf === 'official') return '官方价';
    if (m.priceConf === 'ref') return '折算价';
    return '推算价·非官方';
  }
  function priceConfClass(m) {
    if (m.priceConf === 'official') return 'pc pc-ok';
    if (m.priceConf === 'ref') return 'pc pc-ref';
    return 'pc pc-est';
  }
  function priceConfTitle(m) {
    if (m.priceConf === 'official') return '厂商官网/公开定价页，已核验';
    if (m.priceConf === 'ref') return '按汇率或套餐折算，非厂商直接报价';
    return '同级产品推算，不是官方报价，仅用于横向比较';
  }
  // 价格核验时间（精确到小时）— 所有位置统一引用
  function priceAgeText(iso) {
    if (!iso) return '—';
    var t = new Date(iso).getTime();
    if (isNaN(t)) return '—';
    var m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (!m) return '刚刚';
    if (m < 60) return m + ' 分钟前';
    var h = Math.floor(m / 60);
    if (h < 24) return h + ' 小时前';
    return Math.floor(h / 24) + ' 天前';
  }
  function priceLiveText() {
    if (priceLive.status === 'checking') return '正在核验价格…';
    if (priceLive.status === 'error') return '核验失败 · 使用上次快照';
    if (priceLive.status === 'local') return '本地模式 · 无法联网核验';
    if (!priceLive.checkedAt) return '价格核验中…';
    return '此刻已核验 · 快照 ' + priceAgeText(priceLive.snapshotAt);
  }
  function priceLiveLabel() {
    var el = $('livePrice');
    if (!el) return;
    el.textContent = priceLiveText();
    el.className = 'live-price ' + priceLive.status;
    el.title = priceLive.msg || '';
  }
  function priceVerifiedLabel() {
    var pr = window.MP_PRICES;
    if (!pr || !pr.updatedAt) return META.dataDate || '—';
    var d = new Date(pr.updatedAt);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  // 数据快照日期（只到天）— 所有位置统一引用
  function snapshotLabel() {
    return META.dataDate || '—';
  }
  function priceSourceLabel(m) {
    var map = { zhipu: '智谱官网', volc: '火山方舟', deepseek: 'DeepSeek 官网', hunyuan: '腾讯混元官网' };
    if (m.syncSource && map[m.syncSource]) return map[m.syncSource];
    if (m.priceConf === 'official') return '厂商官网 / 公开定价页';
    if (m.priceConf === 'ref') return '渠道 / 聚合定价页';
    return '同级推算';
  }
  function priceUpdatedLabel(m) {
    return m.syncedAt ? dtText(m.syncedAt) : snapshotLabel();
  }

  /* ================= 解决方案 ================= */
  function modelById(id) { return MODELS.filter(function (m) { return m.id === id; })[0]; }
  function solutionCost(sol) {
    var first = sol.stack.filter(function (x) { return x.model; })[0];
    var m = first ? modelById(first.model) : null;
    if (!m) return null;
    var per = E.estimateCost(m, sol.sample.inTok, sol.sample.outTok);
    return { model: m, per: per, total: per * (sol.sample.calls || 1) };
  }
  function solutionStackHtml(sol) {
    return sol.stack.map(function (x) {
      var m = x.model ? modelById(x.model) : null;
      return '<div class="sol-row"><span class="sol-role">' + esc(x.role) + '</span>' +
        '<b>' + esc(m ? m.name : (x.name || '配套工具')) + '</b>' +
        '<span class="sol-note">' + esc(x.note || '') + '</span></div>';
    }).join('');
  }
  function solutionCard(sol, highlight, noId) {
    var cost = solutionCost(sol);
    var costText = cost ? ('单次约 ¥' + fmt(cost.total, 3) + '（' + sol.sample.calls + ' 次）') : '';
    return '<article class="sol-card' + (highlight ? ' hl' : '') + '"' + (noId ? '' : ' id="sol-' + esc(sol.id) + '"') + '>' +
      '<div class="sol-head"><span class="sol-icon">' + esc(sol.icon) + '</span>' +
      '<div><h3>' + esc(sol.title) + '</h3><div class="sol-level">建议等级 ' + esc(sol.level) + '</div></div></div>' +
      '<p class="sol-pain">' + esc(sol.pain) + '</p>' +
      '<div class="sol-stack">' + solutionStackHtml(sol) + '</div>' +
      (costText ? '<div class="sol-cost">' + esc(costText) + '</div>' : '') +
      '<details class="sol-detail"><summary>落地步骤与提醒</summary>' +
      '<ol>' + sol.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="sol-tip">' + esc(sol.tip) + '</p></details>' +
      '</article>';
  }
  function renderSolutions() {
    if (!$('solutionGrid')) return;
    $('solutionGrid').innerHTML = SOLUTIONS.map(function (s) { return solutionCard(s); }).join('');
  }
  /* ---- 场景约束词解析：把用户的自然语言描述转成结构化约束 ----
     目的：让「你的描述」真正影响结果，而不是只靠关键词命中。
     识别到的约束会用于「排除不满足的组合」，并在卡片上说明为什么给/不给。 */
  var SOL_CONSTRAINTS = [
    { key: 'local', label: '必须私有化', any: [/私有化/, /内网/, /数据不出/, /不出境/, /本地部署/, /自托管/, /等保/, /离线运行/] },
    { key: 'vision', label: '需要看图', any: [/看图/, /图片/, /截图/, /拍照/, /图表/, /扫描件/, /票据/, /发票/, /图纸/, /视频/] },
    { key: 'audio', label: '需要处理音频', any: [/音频/, /语音/, /录音/, /会议录音/, /配音/, /口语陪练/, /客服.*语音/] },
    { key: 'video', label: '需要处理视频', any: [/视频/, /录屏/, /短片/, /直播/] },
    { key: 'longctx', label: '需要长上下文', any: [/长文档/, /长文/, /整本书/, /几百页/, /50\s*页/, /100\s*页/, /ppt/, /论文/, /资料/] },
    { key: 'code', label: '需要写代码', any: [/代码/, /编程/, /重构/, /bug/, /部署/, /仓库/, /接口/, /脚本/, /sql\b/i, /api/i, /前端/, /后端/] },
    { key: 'math', label: '需要数学/推理', any: [/数学/, /推导/, /证明/, /算法/, /计算/, /统计/, /建模/] },
    { key: 'writing', label: '需要写作', any: [/写作/, /文案/, /稿子/, /翻译/, /润色/, /小红书/, /公众号/, /标题/, /种草/] },
    { key: 'agent', label: '需要自动化', any: [/agent/i, /自动化/, /工作流/, /工具调用/, /mcp/i, /定时任务/, /机器人/, /爬虫/] },
    { key: 'support', label: '需要客服问答', any: [/客服/, /知识库/, /工单/, /售后/, /faq/i, /坐席/, /问答/] },
    { key: 'ocr', label: '需要识别票据', any: [/ocr/i, /识别/, /录入/, /票据/, /表格抽取/] }
  ];
  var SOL_BUDGETS = [
    { key: 'free', label: '零预算', any: [/零预算/, /免费/, /不花钱/, /没有预算/, /预算为0/, /一元不花/] },
    { key: 'low', label: '预算很紧', any: [/预算很紧/, /预算越低/, /尽量便宜/, /省钱/, /低成本/, /便宜点/, /预算有限/, /预算不多/] },
    { key: 'high', label: '不差钱', any: [/不差钱/, /预算不限/, /不在乎成本/, /只要最好/, /最强/, /质量优先/] }
  ];
  var SOL_SPEED = { label: '要快', any: [/要快/, /很快/, /马上/, /立刻/, /今天/, /急/, /实时/, /赶时间/, /等不了/] };
  var SOL_VOLUME = { label: '高频调用', any: [/每天.*万次/, /10\s*万次/, /十万次/, /每天.*次/, /批量/, /高频/, /大量/, /很多条/] };

  function parseSolConstraints(text) {
    var q = String(text || '').toLowerCase();
    var c = { flags: {}, budget: 'any', speed: false, volume: false, labels: [] };
    SOL_CONSTRAINTS.forEach(function (rule) {
      var hit = rule.any.some(function (re) { return re.test(q); });
      if (hit) { c.flags[rule.key] = true; c.labels.push(rule.label); }
    });
    SOL_BUDGETS.forEach(function (b) {
      if (b.any.some(function (re) { return re.test(q); })) { c.budget = b.key; c.labels.push(b.label); }
    });
    if (SOL_SPEED.any.some(function (re) { return re.test(q); })) { c.speed = true; c.labels.push(SOL_SPEED.label); }
    if (SOL_VOLUME.any.some(function (re) { return re.test(q); })) { c.volume = true; c.labels.push(SOL_VOLUME.label); }
    return c;
  }

  // 判断这套方案是否满足用户描述出来的约束；不满足就排除并说明原因
  function solFitCheck(sol, c) {
    var fit = sol.fit || {};
    var bad = [], good = [];
    /* ---- 硬冲突：用户明确要的，这套方案根本做不到 → 排除 ---- */
    if (c.flags.local && !fit.local) bad.push('你要数据不出内网，这套组合走的是云端 API');
    if (c.flags.ocr && fit.modality === 'text') bad.push('你要识别票据/表格，这套方案不处理图片');
    if (c.flags.vision && fit.modality === 'text' && !c.flags.ocr) bad.push('你要看图/截图，这套组合只处理文字');
    if (c.flags.audio && fit.modality === 'text') bad.push('你要处理语音，这套组合只处理文字');
    if (c.flags.video && fit.modality !== 'video') bad.push('你要处理视频，这套组合没有视频环节');
    if (c.flags.longctx && fit.ctx && fit.ctx < 30000 && !/longdoc|private/.test(sol.id)) {
      bad.push('你要读长材料，这套方案按短文本设计');
    }
    if (c.budget === 'free' && fit.tier && Math.min.apply(null, fit.tier) > 2) {
      bad.push('你要零预算，这套组合的成本模型不适合免费额度');
    }
    if (c.speed && /longdoc|agent/.test(sol.id)) bad.push('你要马上出结果，这套方案按长链路设计');
    if (c.volume && !fit.highVolume && /longdoc|coding|agent/.test(sol.id)) {
      bad.push('你是高频调用，这套方案按低频重任务设计');
    }
    /* ---- 偏好：不是冲突，但影响推荐顺序 ---- */
    if (fit.local && c.flags.local) good.push('这套是私有化方案，数据不出内网');
    if (c.budget === 'free' && /private|study/.test(sol.id)) good.push('这套能压到几乎零成本');
    if (c.budget === 'low' && /longdoc|support|content/.test(sol.id)) good.push('这套就是为省成本设计的');
    if (c.budget === 'high' && /coding|agent|data|longdoc/.test(sol.id)) good.push('你不差钱，这套可以放开用高质量模型');
    if (c.volume && fit.highVolume) good.push('这套按高频调用设计');
    (fit.need || []).forEach(function (d) {
      if (c.flags[d]) good.push('正好命中你需要的' + (E.dimLabel(d) || d) + '能力');
    });
    return { ok: bad.length === 0, bad: bad, good: good };
  }

  function matchSolutions(text) {
    var q = String(text || '').toLowerCase();
    if (q.length < 2) return [];
    var cons = parseSolConstraints(text);
    var scored = [];
    SOLUTIONS.forEach(function (s) {
      var hits = [], sc = 0;
      s.keywords.forEach(function (k) { if (q.indexOf(String(k).toLowerCase()) >= 0) { sc += 4; hits.push(k); } });
      if (s.keywords[0] && q.indexOf(String(s.keywords[0]).toLowerCase()) >= 0) sc += 8;
      s.stack.forEach(function (x) {
        var name = x.model && modelById(x.model) ? modelById(x.model).name : (x.name || '');
        if (name && q.indexOf(name.toLowerCase()) >= 0) { sc += 6; hits.push(name); }
      });
      if (q.indexOf(s.title.slice(0, 3)) >= 0) sc += 4;

      // 约束命中加分：用户明确要的维度，正好是这套方案的主场
      var fit = s.fit || {};
      (fit.need || []).forEach(function (d) {
        if (cons.flags[d]) { sc += 10; hits.push('需要' + (E.dimLabel(d) || d)); }
      });
      // 排除：约束不满足的方案不进候选
      var chk = solFitCheck(s, cons);
      if (!chk.ok) {
        scored.push({ sol: s, score: sc, hits: hits.slice(0, 5), excluded: true, reasons: chk.bad, fit: chk, cons: cons });
        return;
      }
      // 约束满足加分
      chk.good.forEach(function () { sc += 4; });
      scored.push({ sol: s, score: sc, hits: hits.slice(0, 5), excluded: false, reasons: chk.good, fit: chk, cons: cons });
    });
    var ok = scored.filter(function (x) { return !x.excluded && x.score >= 4; });
    ok.sort(function (a, b) { return b.score - a.score; });
    var out = ok.slice(0, 2);
    // 一个都匹配不上时，退回「被排除但最接近」的方案，明确告诉用户为什么不合适
    if (!out.length) {
      var near = scored.filter(function (x) { return x.excluded && x.score >= 4; })
        .sort(function (a, b) { return b.score - a.score; }).slice(0, 1);
      out = near;
    }
    return out;
  }
  function renderSolutionMatch(text) {
    var box = $('solutionResults');
    if (!text || text.trim().length < 2) { box.innerHTML = ''; return; }
    var res = matchSolutions(text);
    if (!res.length) {
      box.innerHTML = '<div class="empty" style="border:0">没匹配到现成方案。可以试试下面「常见场景」里的组合，或到「智能选型」拆任务。</div>';
      return;
    }
    box.innerHTML = '<div class="match-results">' + res.map(function (r) {
      var head = '<div class="sol-match-head"><b>' + (r.excluded ? '这套不推荐，原因如下' : '为什么给你这套') + '</b>' +
        r.hits.map(function (h) { return '<span class="m-tag">命中：' + esc(h) + '</span>'; }).join('') + '</div>';
      var reasons = r.reasons && r.reasons.length
        ? '<ul class="sol-fit-reasons' + (r.excluded ? ' bad' : '') + '">' +
          r.reasons.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '';
      return '<div class="sol-match' + (r.excluded ? ' excluded' : '') + '">' + head + reasons + solutionCard(r.sol, !r.excluded, true) + '</div>';
    }).join('') + '</div>';
  }

  /* ================= 成本计算器 ================= */
  var calcAllOpts = '';
  function fillCalcSelects() {
    var a = $('calcA'), b = $('calcB');
    if (!a || !b) return;
    var sorted = MODELS.slice().sort(function (x, y) { return y.tier - x.tier || x.priceIn - y.priceIn; });
    // 按等级分组，组内按价格升序
    calcAllOpts = sorted.map(function (m) {
      return '<option value="' + esc(m.id) + '">' + esc(m.name) + ' · ' + E.tierLabel(m.tier) + ' · ' + esc(priceShort(m)) + '</option>';
    }).join('');
    a.innerHTML = calcAllOpts; b.innerHTML = calcAllOpts;
    a.value = 'gpt-5.5'; b.value = 'glm-5.3-flash';
    bindCalcCombo('calcA', 'calcAsearch');
    bindCalcCombo('calcB', 'calcBsearch');
  }
  // 可搜索的模型下拉：输入即过滤，选项不超过 40 条，避免移动端滑 171 项
  function bindCalcCombo(selectId, searchId) {
    var sel = $(selectId), inp = $(searchId);
    if (!sel || !inp || inp.__bound) return;
    inp.__bound = true;
    var all = Array.prototype.slice.call(sel.options);
    var current = sel.value;
    inp.addEventListener('input', function () {
      var q = inp.value.trim().toLowerCase();
      var hits = all.filter(function (o) { return o.textContent.toLowerCase().indexOf(q) >= 0; }).slice(0, 40);
      sel.innerHTML = hits.map(function (o) { return '<option value="' + esc(o.value) + '">' + esc(o.textContent) + '</option>'; }).join('');
      if (hits.length) {
        var keep = hits.some(function (o) { return o.value === current; });
        sel.value = keep ? current : hits[0].value;
      }
      current = sel.value;
      renderCalc();
    });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); sel.focus(); }
    });
    sel.addEventListener('change', function () { current = sel.value; renderCalc(); });
  }
  function calcMonthly(m, calls, iTok, oTok) {
    return E.estimateCost(m, iTok, oTok) * calls * 30;
  }
  function renderCalc() {
    var a = modelById($('calcA').value), b = modelById($('calcB').value);
    if (!a || !b) return;
    var calls = Math.max(1, +$('calcCalls').value || 1);
    var iTok = Math.max(0, +$('calcIn').value || 0);
    var oTok = Math.max(0, +$('calcOut').value || 0);
    var ca = calcMonthly(a, calls, iTok, oTok), cb = calcMonthly(b, calls, iTok, oTok);
    var save = ca - cb, pct = ca > 0 ? Math.round(save / ca * 100) : 0;
    var topDims = E.DIMS.slice().sort(function (x, y) { return a.dims[y] - a.dims[x]; }).slice(0, 4);
    var diff = 0; topDims.forEach(function (k) { diff += Math.abs((a.dims[k] || 0) - (b.dims[k] || 0)); });
    diff = (diff / topDims.length).toFixed(1);
    $('calcResult').innerHTML =
      '<div class="calc-grid">' +
      '<div class="calc-box"><span>现在：' + esc(a.name) + '（' + E.tierLabel(a.tier) + '）</span><b>¥' + money(ca) + ' / 月</b><i>' + money(ca * 1000) + ' 厘</i></div>' +
      '<div class="calc-box"><span>换成：' + esc(b.name) + '（' + E.tierLabel(b.tier) + '）</span><b>¥' + money(cb) + ' / 月</b><i>' + money(cb * 1000) + ' 厘</i></div>' +
      '<div class="calc-box accent"><span>每月' + (save >= 0 ? '省' : '多花') + '</span><b>¥' + money(Math.abs(save)) + '</b><i>' + (save >= 0 ? pct + '%' : '—') + ' · 能力分差 ' + diff + '/10</i></div>' +
      '</div>' +
      '<div class="dlg-note">按 30 天/月估算；单次 ' + (iTok / 1000) + 'K 输入 + ' + (oTok / 1000) + 'K 输出。能力分差是十维能力的平均差，不等于效果差 ' + diff + '%，上线前请做小流量 A/B。</div>';
  }
  function initCalc() {
    if (!$('calcA')) return;
    fillCalcSelects();
    renderCalc();
    ['calcA', 'calcB', 'calcCalls', 'calcIn', 'calcOut'].forEach(function (id) {
      $(id).addEventListener('input', renderCalc);
      $(id).addEventListener('change', renderCalc);
    });
    document.querySelectorAll('[data-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var p = btn.getAttribute('data-preset');
        if (p === 'support') { $('calcA').value = 'gpt-5.5'; $('calcB').value = 'glm-5.3-flash'; $('calcCalls').value = 100000; $('calcIn').value = 1200; $('calcOut').value = 300; }
        if (p === 'longdoc') { $('calcA').value = 'kimi-k3.1-pro'; $('calcB').value = 'deepseek-flash'; $('calcCalls').value = 1000; $('calcIn').value = 60000; $('calcOut').value = 2000; }
        if (p === 'coding') { $('calcA').value = 'claude-sonnet-4.6'; $('calcB').value = 'glm-5.3'; $('calcCalls').value = 5000; $('calcIn').value = 30000; $('calcOut').value = 4000; }
        renderCalc();
      });
    });
  }

  function recCard(r, i, top) {
    var m = r.model;
    var mods = (m.modes || []).slice(0, 4).map(function (x) { return '<span class="mode-tag">' + esc(x) + '</span>'; }).join('');
    var html = '<article class="rec-card' + (top ? ' top' : '') + '">';
    html += '<div class="rec-main">';
    html += '<div class="rec-name"><h4>' + esc(m.name) + '</h4>' +
      '<span class="tier tier-' + m.tier + '">' + esc(E.tierLabel(m.tier)) + '</span>' +
      '<span class="rec-vendor">' + esc(m.vendor) + (m.open ? ' · 开源权重' : '') + (m.country !== 'CN' ? ' · 海外' : '') + '</span></div>';
    var monthly = r.cost * state.callsPerDay * 30;
    html += '<div class="rec-meta dev-only"><span>上下文 <b>' + ctxLabel(m.ctx) + '</b></span><span>速度 <b>' + m.speed.toFixed(1) + '/10</b></span>' +
      '<span>价格 <b>' + priceShort(m) + '</b> / 百万 token</span><span>本步约 <b>¥' + fmt(r.cost, 3) + '</b></span></div>';
    html += '<div class="rec-meta beginner-only"><span>单次约 <b>¥' + fmt(r.cost, 3) + '</b></span><span>每天 ' + state.callsPerDay + ' 次，约 <b>¥' + fmt(monthly, 2) + '/月</b></span></div>';
    if (r.overCap) html += '<div class="warn-banner">输入约 ' + (r.rawInTok || '') + ' tokens，超出 60K 估算上限；当前费用按 60K 计算，实际更高。</div>';
    html += '<ul class="reasons">' + r.reasons.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    if (r.cautions && r.cautions.length) {
      html += '<ul class="cautions">' + r.cautions.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    }
    html += '</div>';
    html += '<div class="rec-side"><div class="score">' + Math.round(r.score) + '<small>/100</small></div>' +
      '<button class="score-help" data-audit="' + esc(JSON.stringify(r.audit || {})) + '">规则匹配分 ⓘ</button>' +
      '<div class="score-bar"><i style="width:' + pct(r.score) + '%"></i></div>' +
      '<div class="price">' + esc(m.priceNote || '') + '</div></div>';
    html += '<div class="rec-foot">' + mods +
      '<span style="flex:1"></span>' +
      '<button class="btn btn-sm js-model" data-model="' + esc(m.id) + '">模型详情</button>' +
      '<a class="btn btn-sm" href="' + esc(m.url) + '" target="_blank" rel="noopener">官网</a></div>';
    html += '</article>';
    return html;
  }

  function ctxLabel(n) {
    if (n >= 1000000) return (n / 1000000).toFixed(n % 1000000 ? 1 : 0) + 'M';
    return Math.round(n / 1000) + 'K';
  }
  function budgetLabel(b) { return { free: '零预算', low: '低于 ¥5/M', mid: '中等', high: '不设上限' }[b] || b; }
  function timeLabel(t) { return { urgent: '很赶', normal: '正常', relaxed: '很充裕' }[t] || t; }
  function tokenLabel(t) { return { scarce: '很紧', normal: '够用', ample: '充足' }[t] || t; }

  function planToText(plan) {
    var L = [];
    L.push('# 大模型选型方案');
    L.push('');
    L.push('问题：' + plan.problem);
    if (plan.files && plan.files.length) {
      L.push('附件：' + plan.files.map(function (f) { return f.name + '（' + (f.brief || '') + '）'; }).join('；'));
    }
    L.push('领域：' + plan.domain.name + '｜预算：' + budgetLabel(plan.opts.budget) + '｜时间：' + timeLabel(plan.opts.time) + '｜Token：' + tokenLabel(plan.opts.tokens));
    L.push('策略：' + E.strategyText(plan, state.route));
    L.push('');
    plan.subtasks.forEach(function (st, i) {
      var pick = plan.routes[state.route].picks[i];
      L.push('## ' + (i + 1) + '. ' + st.title);
      L.push('目标：' + st.goal);
      if (pick) {
        L.push('推荐：' + pick.model.name + '（' + E.tierLabel(pick.model.tier) + '，规则匹配分 ' + Math.round(pick.score) + '/100）');
        L.push('理由：' + pick.reasons.join('；'));
        L.push('价格：' + priceShort(pick.model) + ' / 百万 token，本步约 ¥' + fmt(pick.cost, 3));
      }
      if (pick) {
        L.push('模型专用话术：');
        L.push(window.MPPrompt.tailor(st.prompt, pick.model, plan, st));
      } else {
        L.push('提示词：');
        L.push(st.prompt);
      }
      L.push('');
    });
    L.push('---');
    L.push('由 模选 ModelPick 生成，价格快照 ' + (META.dataDate || '') + '，实际以各平台下单页为准。');
    return L.join('\n');
  }

  /* ================= 模型库 ================= */
  function avgDim(m) {
    var s = 0, n = 0;
    E.DIMS.forEach(function (k) { s += m.dims[k]; n++; });
    return s / n;
  }
  function filteredModels() {
    var q = state.lib.q.toLowerCase();
    var list = MODELS.filter(function (m) {
      if (state.lib.country === 'cn' && m.country !== 'CN') return false;
      if (state.lib.country === 'global' && m.country === 'CN') return false;
      if (state.lib.country === 'open' && !m.open) return false;
      if (state.lib.tier !== 'all' && String(m.tier) !== state.lib.tier) return false;
      if (state.lib.flag === 'cn' && m.country !== 'CN') return false;
      if (state.lib.flag === 'private' && !m.open) return false;
      if (state.lib.flag === 'filed' && m.country !== 'CN') return false;
      if (state.lib.modality !== 'all') {
        var want = state.lib.modality;
        var has = want === 'text' ? true : (m.modalities || []).indexOf(want) >= 0;
        if (!has) return false;
      }
      if (state.lib.ability !== 'all') {
        var ms = (m.modes || []).join(' ');
        var ab = state.lib.ability;
        if (ab === 'tools' && ms.indexOf('工具调用') < 0 && ms.indexOf('函数调用') < 0 && ms.indexOf('MCP') < 0) return false;
        if (ab === 'json' && ms.indexOf('JSON') < 0 && ms.indexOf('结构化输出') < 0) return false;
        if (ab === 'cache' && ms.indexOf('提示缓存') < 0 && ms.indexOf('缓存') < 0) return false;
        if (ab === 'reasoning' && ms.indexOf('思考') < 0) return false;
        if (ab === 'web' && ms.indexOf('联网') < 0) return false;
      }
      if (state.lib.license !== 'all') {
        var lic = m.license || '';
        if (state.lib.license === 'open') {
          // 宽松可商用：Apache / MIT / BSD 等明确可商用的许可
          if (lic.indexOf('Apache') < 0 && lic.indexOf('MIT') < 0) return false;
        }
        if (state.lib.license === 'community') {
          // 社区协议：Llama / Gemma / NVIDIA 等带附加条款
          if (lic.indexOf('社区') < 0 && lic.indexOf('研究') < 0 && lic.indexOf('NVIDIA') < 0) return false;
        }
        if (state.lib.license === 'commercial') {
          // 仅商业 API：闭源，按官方服务条款使用
          if (lic.indexOf('商业') < 0 && lic.indexOf('服务条款') < 0) return false;
        }
      }
      if (state.lib.status !== 'all' && (m.status || 'active') !== state.lib.status) return false;
      if (q) {
        var hay = (m.name + ' ' + m.vendor + ' ' + m.desc + ' ' + (m.strengths || []).join(' ') + ' ' +
            (m.bestFor || []).join(' ') + ' ' + (m.license || '') + ' ' + (m.params || '') + ' ' + (m.status || '') + ' ' +
            (m.modes || []).join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    var s = state.lib.sort;
    list.sort(function (a, b) {
      if (s === 'price') {
        // 自托管（0 价）不参与价格排序：0 价只代表"没有 API 账单"，不代表零总成本
        var pa = (a.priceIn * 0.7 + a.priceOut * 0.3);
        var pb = (b.priceIn * 0.7 + b.priceOut * 0.3);
        var za = (pa === 0 && a.open) ? 1 : 0, zb = (pb === 0 && b.open) ? 1 : 0;
        if (za !== zb) return za - zb;
        return pa - pb;
      }
      if (s === 'ctx') return b.ctx - a.ctx;
      if (s === 'speed') return b.speed - a.speed;
      return b.tier - a.tier || avgDim(b) - avgDim(a);
    });
    return list;
  }

  function renderLibStats() {
    var total = MODELS.length;
    var cn = MODELS.filter(function (m) { return m.country === 'CN'; }).length;
    var free = MODELS.filter(function (m) { return m.priceIn === 0 && m.priceOut === 0; }).length;
    var open = MODELS.filter(function (m) { return m.open; }).length;
    var tiers = [0, 0, 0, 0, 0];
    MODELS.forEach(function (m) { tiers[m.tier - 1]++; });
    var avg = MODELS.reduce(function (a, m) { return a + m.ctx; }, 0) / total;
    var colors = ['#94a3b8', '#34d399', '#38bdf8', '#a78bfa', '#fbbf24'];
    var names = ['L1 入门', 'L2 轻量', 'L3 主力', 'L4 旗舰', 'L5 顶级'];
    var bar = '', legend = '';
    tiers.forEach(function (n, i) {
      if (!n) return;
      bar += '<i style="width:' + (n / total * 100) + '%;background:' + colors[i] + '"></i>';
      legend += '<span><i style="background:' + colors[i] + '"></i>' + names[i] + ' ' + n + '</span>';
    });
    $('libStats').innerHTML =
      '<div class="ss-item"><b>' + total + '</b><span>模型总数</span><div class="ss-sub">' + Object.keys(MODELS.reduce(function (o, m) { o[m.vendor] = 1; return o; }, {})).length + ' 家厂商</div></div>' +
      '<div class="ss-item"><b>' + cn + ' / ' + (total - cn) + '</b><span>国产 / 海外</span></div>' +
      '<div class="ss-item"><b>' + free + ' / ' + open + '</b><span>免费 / 开源</span></div>' +
      '<div class="ss-item"><b>' + Math.round(avg / 1000) + 'K</b><span>平均上下文</span></div>' +
      '<div class="ss-dist"><div class="dist-head"><span>等级分布</span><span>等级是「用在哪一层」，不是好坏</span></div>' +
      '<div class="dist-bar">' + bar + '</div><div class="dist-legend">' + legend + '</div></div>';
  }

  function modelFlags(m) {
    var f = [];
    if (m.country === 'CN') f.push({ k: '国内直连', c: 'ok', t: '厂商在国内提供可用 API' });
    else f.push({ k: '海外服务', c: 'warn', t: '需评估网络访问与数据出境' });
    if (m.open) f.push({ k: '可私有化', c: 'ok', t: '权重开放或提供私有部署' });
    if (m.country === 'CN') f.push({ k: '境内备案', c: 'ok', t: '按厂商公开信息，具体以网信办公示为准' });
    if (m.priceIn === 0 && m.priceOut === 0) {
      f.push(m.open
        ? { k: '自托管', c: 'warn', t: '零 API 账单，但需自备 GPU/服务器，不是零总成本' }
        : { k: '免费', c: 'ok', t: '厂商提供免费额度' });
    }
    return f;
  }

  var LIB_PAGE_SIZE = 30;
  function renderTopModels() {
    var box = $('topModelList');
    if (!box) return;
    function avg(m) {
      var d = m.dims, n = 0, s = 0;
      E.DIMS.forEach(function (k) { n++; s += d[k]; });
      return s / n;
    }
    // L5 顶级档：国内 5 + 海外 5，共 10 个
    function pick(cn) {
      return MODELS.filter(function (m) {
        return m.tier >= 5 && (cn ? m.country === 'CN' : m.country !== 'CN');
      }).sort(function (x, y) { return avg(y) - avg(x); }).slice(0, 5);
    }
    var list = pick(true).concat(pick(false));
    var cnt = $('topModelCount');
    if (cnt) cnt.textContent = MODELS.filter(function (m) { return m.tier >= 5; }).length;
    box.innerHTML = list.map(function (m) {
      return '<button class="top-card js-model" data-model="' + esc(m.id) + '">' +
        '<span class="top-flag">' + (m.country === 'CN' ? '国产' : '海外') + '</span>' +
        '<b>' + esc(m.name) + '</b>' +
        '<span class="top-sub">' + esc(m.vendor) + ' · ' + esc(E.tierLabel(m.tier)) + '</span>' +
        '<span class="top-meta">' + priceShort(m) + ' · ' + esc(m.params || '未公开') + ' ' + evidenceBadge(m) + '</span>' +
        '</button>';
    }).join('');
  }

  function renderLibrary() {
    var list = filteredModels();
    $('modelCount').textContent = list.length;
    var pages = Math.max(1, Math.ceil(list.length / LIB_PAGE_SIZE));
    if (state.lib.page > pages) state.lib.page = pages;
    if (state.lib.page < 1) state.lib.page = 1;
    var start = (state.lib.page - 1) * LIB_PAGE_SIZE;
    var pageItems = list.slice(start, start + LIB_PAGE_SIZE);
    var html = pageItems.map(function (m) {
      var topDims = E.DIMS.slice().sort(function (a, b) { return m.dims[b] - m.dims[a]; }).slice(0, 4);
      var bars = topDims.map(function (k) {
        return '<div class="dim-row"><span>' + esc(E.dimLabel(k)) + '</span><div class="bar"><i style="width:' + pct(m.dims[k]) + '%"></i></div><b>' + m.dims[k].toFixed(1) + '</b></div>';
      }).join('');
      return '<article class="model-card js-model" data-model="' + esc(m.id) + '">' +
        '<div class="m-head"><div><h3>' + esc(m.name) + '</h3><div class="m-sub">' + esc(m.vendor) + (m.country !== 'CN' ? ' · 海外' : ' · 国产') + (m.open ? ' · 开源' : '') + '</div>' +
        '<div class="m-flags">' + modelFlags(m).map(function (f) { return '<span class="m-flag ' + f.c + '" title="' + esc(f.t || '') + '">' + esc(f.k) + '</span>'; }).join('') + '</div></div>' +
        '<span class="tier tier-' + m.tier + '">' + esc(E.tierLabel(m.tier)) + '</span></div>' +
        '<p class="m-desc">' + esc(m.desc) + '</p>' +
        '<div class="m-pc">' +
        '<div class="pro"><b>✓</b><p>' + esc((m.strengths || [''])[0]) + '</p></div>' +
        '<div class="con"><b>!</b><p>' + esc((m.weaknesses || [''])[0]) + '</p></div>' +
        '</div>' +
        '<div class="m-tags">' + (m.bestFor || []).slice(0, 4).map(function (t) { return '<span class="m-tag">' + esc(t) + '</span>'; }).join('') + '</div>' +
        '<div class="m-dims">' + bars + '</div>' +
        '<div class="m-foot"><span>上下文 <b>' + ctxLabel(m.ctx) + '</b></span><span>价格 <b>' + priceShort(m) + '</b><i class="' + priceConfClass(m) + '">' + priceConfLabel(m) + '</i></span></div>' +
        '<div class="price-meta">' + evidenceBadge(m) + ' ' + priceConfLabel(m) + ' · 来源：' + esc(priceSourceLabel(m)) +
        ' · 更新：' + esc(priceUpdatedLabel(m)) + '</div>' +
        '</article>';
    }).join('');
    $('modelGrid').innerHTML = html || '<div class="empty">没有匹配的模型，换个关键词试试</div>';
    var pager = '';
    if (pages > 1) {
      pager = '<div class="lib-pager">' +
        '<button class="btn btn-sm" data-lib-page="' + (state.lib.page - 1) + '"' + (state.lib.page <= 1 ? ' disabled' : '') + '>上一页</button>' +
        '<span>第 ' + state.lib.page + ' / ' + pages + ' 页（共 ' + list.length + ' 个模型）</span>' +
        '<button class="btn btn-sm" data-lib-page="' + (state.lib.page + 1) + '"' + (state.lib.page >= pages ? ' disabled' : '') + '>下一页</button>' +
        '</div>';
    }
    priceLiveLabel();
    var pagerBox = $('libPager');
    if (pagerBox) pagerBox.innerHTML = pager;
  }

  var MODE_RULES = [
    { key: 'think', k: ['深度思考', '扩展思考', '超长思考', '思考'], q: '数学、算法、难 bug、架构设计、需要多步验证', no: '分类、抽取、改写：更慢更贵，还可能过度推理' },
    { key: 'fast', k: ['非思考', '快速', '低延迟'], q: '分类、抽取、翻译、格式转换、实时对话', no: '多跳推理与长链计算' },
    { key: 'web', k: ['联网', '搜索'], q: '价格、政策、新闻、竞品、实时数据', no: '需要稳定可复现的答案时' },
    { key: 'vision', k: ['视觉', '图片'], q: '截图、表格、图表、手写、UI 还原', no: '精确数字仍要二次核对' },
    { key: 'video', k: ['视频'], q: '课程录像、会议回放、长视频切片', no: '先分段再问，别整段塞进去' },
    { key: 'audio', k: ['音频', '语音', '实时'], q: '会议转写、语音客服、口语练习', no: '嘈杂环境先降噪' },
    { key: 'tools', k: ['工具', 'MCP', 'Function'], q: '算数、查库、调 API、多步自动化', no: '权限与回滚要先设计' },
    { key: 'long', k: ['长文档', '长上下文', '1M'], q: '整本书、整套财报、整库代码', no: '塞满会稀释注意力，先给结构' },
    { key: 'batch', k: ['Batch', '批量', '批处理'], q: '离线、可等、量大的任务', no: '实时交互别用' },
    { key: 'json', k: ['JSON', '结构化'], q: '要程序消费的输出、字段抽取', no: '需要长解释时反而受限' },
    { key: 'fim', k: ['FIM', '补全'], q: 'IDE 中间的代码补全', no: '对话式任务' },
    { key: 'code', k: ['Claude Code', '代码'], q: '在终端里读仓库、改代码、跑测试', no: '非代码任务' }
  ];
  function modeAdviceHtml(m) {
    var seen = {}, rows = [];
    (m.modes || []).forEach(function (mode) {
      MODE_RULES.forEach(function (r) {
        if (seen[r.key]) return;
        if (r.k.some(function (k) { return mode.indexOf(k) >= 0; })) {
          seen[r.key] = 1; rows.push({ mode: mode, q: r.q, no: r.no });
        }
      });
    });
    if (!rows.length) return '<div class="dlg-note">该模型未标注可用模式，按普通对话使用即可。</div>';
    return '<table class="dlg-table"><thead><tr><th>模式</th><th>什么时候开</th><th>什么时候别开</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td>' + esc(r.mode) + '</td><td class="acc">' + esc(r.q) + '</td><td class="warn">' + esc(r.no) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<div class="dlg-note">只列出这个模型实际提供的模式；各家命名不同，以官网为准。</div>';
  }
  function tokenTimeHtml(m) {
    var tps = 8 + m.speed * 10;
    var ttft = Math.max(0.6, 4.2 - m.speed * 0.32);
    var secs = [
      { n: '短问答', i: 500, o: 500 },
      { n: '日常任务', i: 3000, o: 1500 },
      { n: '长文/报告', i: 30000, o: 8000 },
      { n: '整份资料', i: 200000, o: 10000 }
    ];
    function dur(i, o) { return ttft + i / 20000 + o / tps; }
    function fmtT(s) { return s < 60 ? Math.round(s) + ' 秒' : (s / 60).toFixed(1) + ' 分'; }
    return '<table class="dlg-table"><thead><tr><th>场景</th><th>输入 / 输出</th><th>费用</th><th>预计耗时</th></tr></thead><tbody>' +
      secs.map(function (s) {
        var c = E.estimateCost(m, s.i, s.o);
        return '<tr><td>' + s.n + '</td><td>' + (s.i >= 1000 ? (s.i / 1000) + 'K' : s.i) + ' / ' +
          (s.o >= 1000 ? (s.o / 1000) + 'K' : s.o) + '</td><td class="acc">' +
          (c ? ('¥' + fmt(c, 3)) : '免费/自托管') + '</td><td>' + fmtT(dur(s.i, s.o)) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<div class="dlg-note">估算口径：输出约 ' + Math.round(tps) + ' token/s，首字约 ' + ttft.toFixed(1) +
      ' 秒（由速度分推导）；深度思考通常再慢 1.5–2 倍，不含排队与网络。</div>';
  }
  function capacityHtml(m) {
    var chars = m.ctx * 1.5;
    return '<div class="cap-box">' +
      '<div><span>上下文窗口</span><b>' + ctxLabel(m.ctx) + ' tokens</b></div>' +
      '<div><span>约合中文</span><b>' + Math.round(chars / 10000) + ' 万字</b></div>' +
      '<div><span>约合 PDF</span><b>' + Math.round(chars / 3000) + ' 页</b></div>' +
      '</div>';
  }

  function downgradeHtml(m) {
    var cur = E.blend(m);
    var topDims = E.DIMS.slice().sort(function (a, b) { return m.dims[b] - m.dims[a]; }).slice(0, 4);
    var alts = MODELS.filter(function (x) { return x.id !== m.id && E.blend(x) < cur * 0.75; })
      .map(function (x) {
        var d = 0;
        topDims.forEach(function (k) { d += Math.abs((m.dims[k] || 0) - (x.dims[k] || 0)); });
        return { m: x, diff: d / topDims.length };
      })
      .sort(function (a, b) { return a.diff - b.diff; }).slice(0, 3);
    if (!alts.length) return '<div class="dlg-note">没有明显更便宜的替代；这个模型本身已经在低价档。</div>';
    var rows = alts.map(function (a) {
      var save = cur > 0 ? Math.round((1 - E.blend(a.m) / cur) * 100) : 0;
      return '<tr><td>' + esc(a.m.name) + '</td><td>' + E.tierLabel(a.m.tier) + '</td><td class="acc">¥' +
        num(a.m.priceIn) + '/¥' + num(a.m.priceOut) + '</td><td>' + a.diff.toFixed(1) + '/10</td><td class="warn">省 ' + save + '%</td></tr>';
    }).join('');
    return '<table class="dlg-table"><thead><tr><th>替代</th><th>等级</th><th>价格</th><th>能力分差</th><th>单价</th></tr></thead><tbody>' +
      rows + '</tbody></table><div class="dlg-note">按十维能力中最重要的 4 项算平均差；分差 1.0 不代表效果差 1%，只表示画像差距。上线前用小流量 A/B 验证。</div>';
  }

  function showModel(id) {
    var m = MODELS.filter(function (x) { return x.id === id; })[0];
    if (!m) return;
    var dlg = $('modelDlg');
    var dims = E.DIMS.map(function (k) {
      return '<div class="dim-row"><span>' + esc(E.dimLabel(k)) + '</span><div class="bar"><i style="width:' + pct(m.dims[k]) + '%"></i></div><b>' + m.dims[k].toFixed(1) + '</b></div>';
    }).join('');
    $('dlgTitle').textContent = m.name;
    $('dlgSub').textContent = m.vendor + ' · ' + E.tierLabel(m.tier) + (m.open ? ' · 开源权重' : '') + (m.country !== 'CN' ? ' · 海外服务' : '');
    var modeHtml = modeAdviceHtml(m);
    var timeHtml = tokenTimeHtml(m);
    var capHtml = capacityHtml(m);
    var flagsHtml = modelFlags(m).map(function (f) { return '<span class="m-flag ' + f.c + '" title="' + esc(f.t || '') + '">' + esc(f.k) + '</span>'; }).join('');
    var dgHtml = downgradeHtml(m);
    $('dlgBody').innerHTML =
      '<p>' + esc(m.desc) + '</p>' +
      '<div id="modelRating" class="rating-mount"></div>' +
      '<div class="dlg-facts">' +
      '<div><span>许可证</span><b>' + esc(m.license || '未标注') + '</b></div>' +
      '<div><span>参数规模</span><b>' + esc(m.params || '未公开') + '</b></div>' +
      '<div><span>状态</span><b>' + esc(m.status || 'active') + '</b></div>' +
      '<div><span>API 名</span><b>' + esc(m.apiModelId || m.id) + '</b></div>' +
      '<div><span>可用性</span><b>' + esc(m.regionAvailability || '未标注') + '</b></div>' +
      '</div>' +
      '<div class="dlg-grid" style="margin-top:12px">' +
      '<div class="dlg-stat"><span>上下文 / 最大输出</span><b>' + ctxLabel(m.ctx) + ' / ' + ctxLabel(m.maxOut) + '</b></div>' +
      '<div class="dlg-stat"><span>价格（输入 / 输出）</span><b>' + priceShort(m) + ' 每百万</b>' +
      '<i class="mini">' + Math.round(m.priceIn * 1000) + ' / ' + Math.round(m.priceOut * 1000) + ' 厘 · ' + priceConfLabel(m) + '</i></div>' +
      '<div class="dlg-stat"><span>速度</span><b>' + m.speed.toFixed(1) + ' / 10</b></div>' +
      '<div class="dlg-stat"><span>发布</span><b>' + esc(m.release || '-') + '</b></div>' +
      '</div>' +
      '<h4>能力雷达</h4><div class="m-dims">' + dims + '</div>' +
      '<h4>突出能力</h4><ul>' + (m.strengths || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
      '<h4>短板 / 注意</h4><ul>' + (m.weaknesses || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
      '<h4>适合场景</h4><div class="m-tags">' + (m.bestFor || []).map(function (x) { return '<span class="m-tag">' + esc(x) + '</span>'; }).join('') + '</div>' +
      '<div class="report-row"><button class="link-btn" data-report-model="' + esc(m.id) + '" data-report-field="price">价格有误</button>' +
      '<button class="link-btn" data-report-model="' + esc(m.id) + '" data-report-field="ctx">上下文有误</button>' +
      '<button class="link-btn" data-report-model="' + esc(m.id) + '" data-report-field="modal">模态有误</button>' +
      '<button class="link-btn" data-report-model="' + esc(m.id) + '" data-report-field="other">其它问题</button></div>' +
      '<h4>可用模式</h4><div class="m-tags">' + (m.modes || []).map(function (x) { return '<span class="m-tag">' + esc(x) + '</span>'; }).join('') + '</div>' +
      '<h4>合规与部署</h4><div class="m-tags">' + flagsHtml + '</div>' +
      '<div class="dlg-note">「境内备案」按厂商公开信息标注，具体以网信办公示与合同为准；海外模型需评估数据出境。</div>' +
      '<h4>降级平替（省钱路线）</h4>' + dgHtml +
      '<h4>按问题选模式</h4>' + modeHtml +
      '<h4>Token 与时间效率</h4>' + timeHtml +
      '<h4>上下文能装多少</h4>' + capHtml +
      '<h4>价格说明</h4><p>' + esc(m.priceNote || '') + '。' +
      '<span class="dlg-note">来源：' + esc(priceSourceLabel(m)) + ' · 更新：' + esc(priceUpdatedLabel(m)) + ' · ' + priceConfLabel(m) + '</span>。' +
      (m.freeTier ? '免费额度：' + esc(m.freeTier) + '。' : '') + '接口：' + esc(m.api || '-') + '。</p>' +
      '<h4>价格变化</h4>' + priceHistoryHtml(m) +
      '<h4>成本试算</h4><div class="calc"><input type="number" id="calcIn" value="3000" min="0"><span style="color:var(--dim);font-size:12px">输入 tokens</span>' +
      '<input type="number" id="calcOut" value="1500" min="0"><span style="color:var(--dim);font-size:12px">输出 tokens</span>' +
      '<b class="calc-out" id="calcOutLabel"></b></div>' +
      '<div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap"><a class="btn btn-sm" href="model/' + esc(m.id) + '.html">独立页 / 分享</a>' +
      '<a class="btn btn-sm" href="' + esc(m.url) + '" target="_blank" rel="noopener">打开官网 / 文档</a>' +
      '<button class="btn btn-sm" id="dlgClose2">关闭</button></div>';

    if (window.MPRating) window.MPRating.mount($('modelRating'), m.id);

    function calc() {
      var i = +$('calcIn').value || 0, o = +$('calcOut').value || 0;
      var c = E.estimateCost(m, i, o);
      $('calcOutLabel').textContent = c === 0 ? '免费 / 自托管' : '单次约 ¥' + fmt(c, 4);
    }
    $('calcIn').addEventListener('input', calc);
    $('calcOut').addEventListener('input', calc);
    calc();
    $('dlgClose2').addEventListener('click', function () { dlg.close(); });
    if (dlg.open) dlg.close();
    dlg.showModal();
  }

  /* ================= 算法库 ================= */
  var CAT_ORDER = ['架构基础', '预训练', '后训练与对齐', '高效微调', '推理优化', '检索增强', '多模态', '评估与工程', '智能体'];

  function renderAlgoNav() {
    var counts = {};
    ALGOS.forEach(function (a) { counts[a.cat] = (counts[a.cat] || 0) + 1; });
    var out = '<button data-cat="全部" class="' + (state.algo.cat === '全部' ? 'on' : '') + '">全部 <em>' + ALGOS.length + '</em></button>';
    CAT_ORDER.forEach(function (c) {
      if (!counts[c]) return;
      out += '<button data-cat="' + esc(c) + '" class="' + (state.algo.cat === c ? 'on' : '') + '">' + esc(c) + ' <em>' + counts[c] + '</em></button>';
    });
    $('algoNav').innerHTML = out;
  }

  function renderAlgos() {
    var q = state.algo.q.toLowerCase();
    var list = ALGOS.filter(function (a) {
      if (state.algo.cat !== '全部' && a.cat !== state.algo.cat) return false;
      if (q && (a.name + ' ' + a.en + ' ' + a.oneLiner + ' ' + a.when).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    $('algoCount').textContent = list.length;
    $('algoList').innerHTML = list.map(function (a) {
      return '<details class="algo-item" id="algo-' + esc(a.id) + '">' +
        '<summary><span class="a-name">' + esc(a.name) + '</span><span class="a-en">' + esc(a.en) + '</span>' +
        '<span class="a-level">' + esc(a.cat) + ' · ' + esc(a.level) + '</span>' +
        '<span class="a-one">' + esc(a.oneLiner) + '</span></summary>' +
        '<div class="algo-body">' +
        '<div class="algo-sec"><h4>怎么做</h4><ul>' + a.how.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
        '<div class="algo-sec pit"><h4>最容易踩的坑</h4><ul>' + a.pitfalls.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
        '<div class="algo-sec"><h4>什么时候用</h4><p>' + esc(a.when) + '</p></div>' +
        '<div class="algo-meta">' + (a.related || []).map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') +
        (a.refs || []).map(function (u) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener" style="font-size:11px">参考链接</a>'; }).join('') +
        '</div></div></details>';
    }).join('');
    if (!list.length) $('algoList').innerHTML = '<div class="empty">没有匹配的条目</div>';
  }

  /* ================= 提示词库 ================= */
  function allSubs() {
    var out = [];
    DOMAINS.forEach(function (d) {
      (d.subtasks || []).forEach(function (s) { out.push({ domain: d, sub: s }); });
    });
    return out;
  }
  function allPrompts() { return window.MPPrompt ? window.MPPrompt.all() : []; }
  function renderPromptFilters() {
    var list = allPrompts();
    var counts = {};
    list.forEach(function (p) { counts[p.cat] = (counts[p.cat] || 0) + 1; });
    var extra = list.filter(function (p) { return p.source === 'extra'; }).length;
    var out = '<button class="fchip ' + (state.prompt.cat === 'all' ? 'on' : '') + '" data-pc="all">全部 · ' + list.length + '</button>';
    out += '<button class="fchip ' + (state.prompt.cat === '专题' ? 'on' : '') + '" data-pc="专题">专题模板 · ' + extra + '</button>';
    Object.keys(counts).forEach(function (c) {
      out += '<button class="fchip ' + (state.prompt.cat === c ? 'on' : '') + '" data-pc="' + esc(c) + '">' + esc(c) + ' · ' + counts[c] + '</button>';
    });
    $('promptFilters').innerHTML = out;
  }
  function renderPrompts() {
    var list = allPrompts();
    var q = state.prompt.q.toLowerCase();
    var filtered = list.filter(function (p) {
      if (state.prompt.cat === '专题' && p.source !== 'extra') return false;
      if (state.prompt.cat !== 'all' && state.prompt.cat !== '专题' && p.cat !== state.prompt.cat) return false;
      if (q) {
        var hay = (p.title + ' ' + p.goal + ' ' + p.cat + ' ' + p.tags.join(' ') + ' ' + p.prompt).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    $('promptCount').textContent = list.length;
    var shown = filtered.slice(0, state.prompt.limit);
    $('promptGrid').innerHTML = shown.map(function (p) {
      return '<article class="p-card" id="p-' + esc(p.id) + '">' +
        '<div class="p-top"><span class="p-cat">' + esc(p.cat) + '</span><span class="p-src">' + (p.source === 'extra' ? '专题' : '领域') + '</span></div>' +
        '<h3>' + esc(p.title) + '</h3>' +
        '<p class="p-goal">' + esc(p.goal) + '</p>' +
        '<div class="m-tags">' + p.tags.slice(0, 4).map(function (t) { return '<span class="m-tag">' + esc(t) + '</span>'; }).join('') + '</div>' +
        '<pre>' + esc(p.prompt) + '</pre>' +
        '<details class="p-explain" data-explain-id="' + esc(p.id) + '"><summary>这条提示词什么意思</summary><div class="ex-wrap"></div></details>' +
        '<div class="p-foot"><span class="p-mode">' + esc((p.mode || []).join(' · ')) + '</span>' +
        '<span style="display:flex;gap:6px">' + copyBtn(p.prompt, '复制') +
        '<button class="btn btn-sm js-use" data-problem="' + esc(p.goal) + '">去选型</button></span></div>' +
        '</article>';
    }).join('');
    if (!filtered.length) $('promptGrid').innerHTML = '<div class="empty">没有匹配的提示词，换个关键词试试</div>';
    $('promptMoreWrap').innerHTML = filtered.length > state.prompt.limit
      ? '<button class="btn" id="promptMore">加载更多（已显示 ' + shown.length + ' / ' + filtered.length + '）</button>'
      : '';
  }
  function renderPromptMatch(text) {
    var box = $('promptMatchResults');
    if (!text || text.trim().length < 2) { box.innerHTML = ''; return; }
    var res = window.MPPrompt.match(text, 5);
    if (!res.length) {
      box.innerHTML = '<div class="empty" style="border:0">没找到特别贴合的模板。可以直接用下方「全部」里最接近的一条，或把问题写得更具体一点。</div>';
      return;
    }
    box.innerHTML = res.map(function (r) {
      var ready = window.MPPrompt.substitute(r.item.prompt, text);
      var level = r.score >= 16 ? '高匹配' : (r.score >= 9 ? '较匹配' : '可参考');
      return '<article class="match-card">' +
        '<div class="match-head"><div><span class="p-cat">' + esc(r.item.cat) + '</span><h3>' + esc(r.item.title) + '</h3></div>' +
        '<span class="match-badge">' + level + '</span></div>' +
        '<p class="match-why">' + esc(r.item.goal) + '</p>' +
        '<div class="m-tags">' + r.hits.map(function (h) { return '<span class="m-tag">命中：' + esc(h) + '</span>'; }).join('') + '</div>' +
        '<pre class="match-prompt">' + esc(ready) + '</pre>' +
        '<div class="p-foot">' + copyBtn(ready, '复制这条') +
        '<button class="btn btn-sm" data-explain="' + esc(r.item.id) + '">解释含义</button>' +
        '<button class="btn btn-sm js-use" data-problem="' + esc(text) + '">用它去选型</button></div>' +
        '<div class="ex-wrap" id="ex-' + esc(r.item.id) + '" hidden></div>' +
        '</article>';
    }).join('');
  }

  /* ================= 关于 ================= */
  function renderAbout() {
    var cn = MODELS.filter(function (m) { return m.country === 'CN'; }).length;
    var vendors = {}; MODELS.forEach(function (m) { vendors[m.vendor] = 1; });
    var cats = {}; ALGOS.forEach(function (a) { cats[a.cat] = 1; });
    $('aboutStats').innerHTML =
      '<div class="kv"><div><span>收录模型</span><b>' + MODELS.length + ' 个</b></div>' +
      '<div><span>国内 / 海外</span><b>' + cn + ' / ' + (MODELS.length - cn) + '</b></div>' +
      '<div><span>覆盖厂商</span><b>' + Object.keys(vendors).length + ' 家</b></div>' +
      '<div><span>算法条目</span><b>' + ALGOS.length + ' 条</b></div>' +
      '<div><span>算法分类</span><b>' + Object.keys(cats).length + ' 类</b></div>' +
      '<div><span>任务模板</span><b>' + allPrompts().length + ' 条</b></div>' +
      '<div><span>提示词分类</span><b>' + Object.keys(allPrompts().reduce(function (o, p) { o[p.cat] = 1; return o; }, {})).length + ' 类</b></div>' +
      '<div><span>数据快照日期</span><b>' + esc(snapshotLabel()) + '</b></div>' +
      '<div><span>费用</span><b>完全免费，无登录</b></div></div>';
    $('aboutSources').innerHTML = (META.sources || []).map(function (s) {
      return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + '</a>';
    }).join('');

    var pr = window.MP_PRICES;
    if (pr && pr.entries) {
      var n = Object.keys(pr.entries).length;
      var srcRows = (pr.sources || []).map(function (s) {
        return '<div class="kv"><div><span>' + esc(s.name) + '</span><b>' + (s.ok ? (s.count + ' 条') : '抓取失败') + '</b></div></div>';
      }).join('');
      // 价格口径分布：把「多少条是官方价、多少条是折算价、多少条是推算价」摊开给用户看，
      // 避免只写「覆盖 19 个模型」让人误以为全站价格都是官方核验过的。
      var confCount = { official: 0, ref: 0, est: 0 };
      MODELS.forEach(function (m) { if (confCount[m.priceConf] != null) confCount[m.priceConf]++; });
      var confMeta = [
        { k: 'official', label: '官方价', tip: '厂商官网或公开定价页，可直接用于预算' },
        { k: 'ref', label: '折算价', tip: '按汇率或套餐折算，下单前以官方账单为准' },
        { k: 'est', label: '推算价', tip: '同级产品估算，不是厂商报价，只适合横向比较' }
      ];
      var confRows = '<div class="kv" style="margin-top:10px">' + confMeta.map(function (c) {
        var cnt = confCount[c.k] || 0;
        var pct = MODELS.length ? Math.round(cnt / MODELS.length * 100) : 0;
        return '<div><span title="' + esc(c.tip) + '">' + c.label + '</span><b>' + cnt + ' 个（' + pct + '%）</b></div>';
      }).join('') + '</div>' +
        '<div class="hint-line" style="margin-top:6px">共 ' + MODELS.length + ' 个模型：其中 ' + (confCount.est || 0) +
        ' 个的价格是按同级产品推算的，<b>不能直接当预算</b>，只用于同价位横向比较；下单前请回厂商官网核对。</div>';
      $('aboutPriceSync').innerHTML =
        '<div class="kv"><div><span>价格核验时间</span><b>' + esc(priceVerifiedLabel()) + '</b></div>' +
        '<div><span>实时同步覆盖</span><b>' + n + ' / ' + MODELS.length + ' 个模型（' + Math.round(n / MODELS.length * 100) + '%）</b></div>' +
        '<div><span>汇率</span><b>1 USD = ' + (pr.fx || 7.1) + ' CNY</b></div></div>' +
        confRows +
        srcRows +
        '<p class="hint-line" style="margin-top:10px">静态站点不能直接跨域抓各家官网，所以同步由一个小脚本完成，由站长每周手动跑一次，跑完把 3 个价格文件拖到 Netlify。</p>' +
        '<code class="cmd">pwsh -File tools/sync-and-package.ps1</code>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn btn-sm" id="aboutCheckPrice">立即检查更新</button>' +
        '<a class="btn btn-sm" href="tools/sync-and-package.ps1" target="_blank" rel="noopener">一键同步脚本</a></div>' +
        '<div class="hint-line">同步只覆盖能稳定解析的官方来源；某个来源解析失败时保留它上次的价，全部失败则不写入任何文件。</div>';
    } else {
      $('aboutPriceSync').innerHTML = '<p class="hint-line">还没有同步数据。运行 <code>node tools/sync-prices.mjs --apply</code> 生成 prices.js。</p>';
    }
    renderAboutTrack();
  }

  function renderAboutTrack() {
    if (!window.MPTrack || !$('aboutTrack')) return;
    var s = MPTrack.summary();
    var rows = Object.keys(s.by).sort(function (a, b) { return s.by[b] - s.by[a]; }).slice(0, 5)
      .map(function (k) { return '<div><span>' + esc(k) + '</span><b>' + s.by[k] + ' 次</b></div>'; }).join('');
    $('aboutTrack').innerHTML = '<div class="kv"><div><span>匿名 ID</span><b>' + esc(s.id) + '</b></div>' +
      '<div><span>本地记录事件</span><b>' + s.total + ' 条</b></div></div>' +
      '<div class="src">' + (rows || '<div>还没有事件</div>') + '</div>' +
      '<p class="hint-line">上面这些事件只存在这台设备的 localStorage，不上传、不跨站跟踪；清空浏览器即重置。' +
      '本站另外使用 Netlify 的匿名访问统计（页面访问量），它不设 cookie，也不记录你输入的内容。</p>';
  }

  /* ================= 全局搜索 ================= */
  function searchIndex() {
    return {
      models: MODELS.map(function (m) {
        return {
          kind: 'model', id: m.id, title: m.name, tag: 'L' + m.tier,
          sub: m.vendor + ' · ' + priceShort(m) + ' · ' + ctxLabel(m.ctx) + ' 上下文',
          hay: (m.name + ' ' + m.vendor + ' ' + m.desc + ' ' + (m.strengths || []).join(' ') + ' ' +
            (m.weaknesses || []).join(' ') + ' ' + (m.bestFor || []).join(' ') + ' ' + (m.modes || []).join(' ')).toLowerCase()
        };
      }),
      algos: ALGOS.map(function (a) {
        return {
          kind: 'algo', id: a.id, title: a.name, tag: a.cat,
          sub: a.oneLiner,
          hay: (a.name + ' ' + a.en + ' ' + a.oneLiner + ' ' + a.cat + ' ' + (a.related || []).join(' ')).toLowerCase()
        };
      }),
      solutions: SOLUTIONS.map(function (s) {
        return {
          kind: 'solution', id: s.id, title: s.title, tag: '方案',
          sub: s.pain,
          hay: (s.title + ' ' + s.keywords.join(' ') + ' ' + s.pain + ' ' + s.level).toLowerCase()
        };
      }),
      tasks: allPrompts().map(function (p) {
        return {
          kind: 'task', id: p.id, cat: p.cat, title: p.title, tag: p.source === 'extra' ? '专题' : '任务',
          sub: p.cat + ' · ' + p.goal,
          hay: (p.title + ' ' + p.goal + ' ' + p.cat + ' ' + p.tags.join(' ') + ' ' + String(p.prompt).slice(0, 500)).toLowerCase()
        };
      })
    };
  }
  function srItem(x) {
    return '<button class="sr-item" data-kind="' + x.kind + '" data-id="' + esc(x.id) + '"' +
      (x.cat ? ' data-cat="' + esc(x.cat) + '"' : '') + '>' +
      '<b>' + esc(x.title) + '<em>' + esc(x.tag) + '</em></b><span>' + esc(x.sub) + '</span></button>';
  }
  function renderSearch(q) {
    q = (q || '').trim();
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    function hit(h) { return !terms.length || terms.every(function (t) { return h.indexOf(t) >= 0; }); }
    var idx = searchIndex();
    var models = idx.models.filter(function (x) { return hit(x.hay); });
    var algos = idx.algos.filter(function (x) { return hit(x.hay); });
    var tasks = idx.tasks.filter(function (x) { return hit(x.hay); });
    var sols = (idx.solutions || []).filter(function (x) { return hit(x.hay); });
    if (!q) models.sort(function (a, b) { return +b.tag.slice(1) - +a.tag.slice(1); });
    var html = '';
    if (sols.length && q) html += '<div class="sr-group">解决方案 · ' + sols.length + '</div>' + sols.slice(0, 3).map(srItem).join('');
    if (models.length) html += '<div class="sr-group">模型 · ' + models.length + '</div>' + models.slice(0, 5).map(srItem).join('');
    if (algos.length) html += '<div class="sr-group">算法 · ' + algos.length + '</div>' + algos.slice(0, 5).map(srItem).join('');
    if (tasks.length) html += '<div class="sr-group">任务模板 · ' + tasks.length + '</div>' + tasks.slice(0, 4).map(srItem).join('');
    $('searchResults').innerHTML = html || '<div class="empty" style="border:0;padding:28px">没找到。试试「长文档」「代码」「MoE」「合同」「翻译」</div>';
  }
  function openSearch() {
    var d = $('searchDlg');
    if (!d) return;
    if (!d.open) { $('globalSearch').value = ''; renderSearch(''); d.showModal(); }
    setTimeout(function () { $('globalSearch').focus(); }, 40);
  }
  function openSearchResult(el) {
    var kind = el.getAttribute('data-kind'), id = el.getAttribute('data-id'), cat = el.getAttribute('data-cat');
    $('searchDlg').close();
    if (kind === 'solution') {
      showView('solutions');
      setTimeout(function () {
        var el0 = document.getElementById('sol-' + id);
        if (el0) { el0.scrollIntoView({ behavior: 'smooth', block: 'center' }); el0.style.borderColor = 'rgba(94,234,212,.7)'; }
      }, 120);
      return;
    }
    if (kind === 'model') { showView('models'); showModel(id); return; }
    if (kind === 'algo') {
      state.algo.cat = '全部'; state.algo.q = ''; $('algoSearch').value = '';
      renderAlgoNav(); renderAlgos(); showView('algos');
      setTimeout(function () {
        var el2 = document.getElementById('algo-' + id);
        if (el2) { el2.open = true; el2.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      }, 120);
      return;
    }
    if (kind === 'task') {
      state.prompt.cat = cat || 'all'; state.prompt.q = ''; if ($('promptSearch')) $('promptSearch').value = '';
      var sameCat = allPrompts().filter(function (p) { return state.prompt.cat === 'all' || p.cat === state.prompt.cat; });
      var idx = sameCat.findIndex(function (p) { return p.id === id; });
      state.prompt.limit = Math.max(48, idx + 1);
      renderPromptFilters(); renderPrompts(); showView('prompts');
      setTimeout(function () {
        var el3 = document.getElementById('p-' + id);
        if (el3) { el3.scrollIntoView({ behavior: 'smooth', block: 'center' }); el3.style.borderColor = 'rgba(94,234,212,.6)'; }
      }, 120);
    }
  }

  /* ================= 价格同步 ================= */
  function dtText(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function applyPrices(pr) {
    if (!pr || !pr.entries) return;
    MODELS.forEach(function (m) {
      var e = pr.entries[m.id];
      if (!e) return;
      m.priceIn = e.priceIn;
      m.priceOut = e.priceOut;
      m.priceConf = e.conf || 'official';
      m.syncedAt = pr.updatedAt;
      m.syncSource = e.source;
      m.priceSource = e.source;
    });
  }
  function renderPriceSync() {
    var box = $('priceSync');
    if (!box) return;
    var pr = window.MP_PRICES;
    if (!pr || !pr.entries) {
      box.innerHTML = '价格核验于 ' + esc(priceVerifiedLabel()) + ' · 数据快照 ' + esc(snapshotLabel()) + ' · 运行 <code>tools/sync-prices.mjs</code> 可更新';
      return;
    }
    var n = Object.keys(pr.entries).length;
    var okSources = (pr.sources || []).filter(function (s) { return s.ok; }).length;
    // 对外只说"核验时间 + 多少条官方价"，抓取成功率属于运维信息，不展示给用户
    box.innerHTML = '<span class="dot"></span><span id="livePrice" class="live-price idle" aria-live="polite">价格核验中…</span>' +
      ' · 价格核验于 ' + esc(priceVerifiedLabel()) +
      ' · 数据快照 ' + esc(snapshotLabel()) +
      ' · ' + n + ' 条为厂商官方价' + (okSources ? '' : '') +
      ' <span class="hint-line" style="margin:0">部分为折算价/推算价，卡片上有标注</span>';
  }
  function refreshAfterPrices() {
    renderPriceSync();
    renderLibStats();
    renderLibrary();
    renderTopModels();
    renderAbout();
    if (state.plan) {
      try {
        state.plan = E.buildPlan(state.plan.problem, state.plan.opts);
        renderResults();
      } catch (e) { }
    }
  }
  function checkPrices() {
    if (location.protocol === 'file:') {
      toast('file:// 模式不能联网检查；请运行 node tools/sync-prices.mjs --apply 后刷新');
      return;
    }
    toast('正在检查最新价格…');
    priceLive.status = 'checking'; priceLiveLabel();
    fetch('assets/js/data/prices.json?ts=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (pr) {
        var old = window.MP_PRICES && window.MP_PRICES.updatedAt;
        if (!old || new Date(pr.updatedAt) > new Date(old)) {
          window.MP_PRICES = pr;
          applyPrices(pr);
          refreshAfterPrices();
          toast('价格已更新到 ' + dtText(pr.updatedAt));
        } else {
          toast('已经是最新价格');
        }
      })
      .catch(function (e) { toast('检查失败：' + e.message + '（需通过 http 访问）'); });
  }

  /* ================= 事件 ================= */
  function bind() {
    var dz = $('dropZone'), fi = $('fileInput');
    if (dz && fi) {
      dz.addEventListener('click', function (e) { if (e.target === fi || e.target.closest('#pickFileBtn')) return; fi.click(); });
      $('pickFileBtn').addEventListener('click', function (e) { e.stopPropagation(); fi.click(); });
      fi.addEventListener('change', function () { ingestFiles(fi.files); fi.value = ''; });
      ['dragenter', 'dragover'].forEach(function (ev) {
        dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('drag'); });
      });
      ['dragleave', 'drop'].forEach(function (ev) {
        dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('drag'); });
      });
      dz.addEventListener('drop', function (e) {
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) ingestFiles(e.dataTransfer.files);
      });
      $('fileList').addEventListener('click', function (e) {
        var b = e.target.closest('[data-del]');
        if (b) { e.stopPropagation(); removeFile(b.getAttribute('data-del')); }
      });
      $('fileAnalysis').addEventListener('click', function (e) {
        if (e.target.closest('#useFileBtn')) syncAutoProblem(true);
      });
    }

    $('searchBtn').addEventListener('click', openSearch);
    $('globalSearch').addEventListener('input', function (e) { renderSearch(e.target.value); });
    $('globalSearch').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        var first = document.querySelector('#searchResults .sr-item');
        if (first) first.click();
      }
    });
    $('searchResults').addEventListener('click', function (e) {
      var item = e.target.closest('.sr-item');
      if (item) openSearchResult(item);
    });
    $('searchDlg').addEventListener('click', function (e) { if (e.target === $('searchDlg')) $('searchDlg').close(); });
    document.addEventListener('keydown', function (e) {
      var tag = (document.activeElement && document.activeElement.tagName) || '';
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); openSearch(); return; }
      if (e.key === '/' && ['INPUT', 'TEXTAREA', 'SELECT'].indexOf(tag) < 0 && !$('searchDlg').open) {
        e.preventDefault(); openSearch();
      }
    });

    document.querySelectorAll('.check').forEach(function (c) {
      var input = c.querySelector('input');
      input.addEventListener('change', function () { c.classList.toggle('on', input.checked); });
    });
    $('runBtn').addEventListener('click', runPlan);
    $('results').addEventListener('click', function (e) {
      var b = e.target.closest('[data-audience]');
      if (b) {
        state.audience = b.getAttribute('data-audience');
        try { localStorage.setItem('mp_audience', state.audience); } catch (err) { }
        document.body.dataset.audience = state.audience;
        renderResults();
        return;
      }
      var h = e.target.closest('.score-help');
      if (h) {
        var a = {};
        try { a = JSON.parse(h.getAttribute('data-audit') || '{}'); } catch (err) { }
        showScoreAudit(a);
      }
    });
    $('scoreClose').addEventListener('click', function () { $('scoreDlg').close(); });
    $('scoreDlg').addEventListener('click', function (e) { if (e.target === $('scoreDlg')) $('scoreDlg').close(); });
    $('problemInput').addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') runPlan();
    });
    $('problemInput').addEventListener('input', function () {
      $('charCount').textContent = $('problemInput').value.length + ' 字';
      state.allowRelax = false;
    });
    document.addEventListener('change', function (e) {
      if (e.target && e.target.matches('input[name=budget],input[name=time],input[name=tokens],.check input,#domainSelect')) {
        state.allowRelax = false;
      }
    });
    document.querySelectorAll('.js-example').forEach(function (b) {
      b.addEventListener('click', function () {
        $('problemInput').value = b.getAttribute('data-text');
        $('problemInput').focus();
        $('charCount').textContent = $('problemInput').value.length + ' 字';
        showView('pick');
        $('problemInput').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });

    $('libSearch').addEventListener('input', function (e) { state.lib.q = e.target.value; state.lib.page = 1; renderLibrary(); });
    $('libSort').addEventListener('change', function (e) { state.lib.sort = e.target.value; state.lib.page = 1; renderLibrary(); });
    $('libPager').addEventListener('click', function (e) {
    var b = e.target.closest('[data-lib-page]');
    if (!b || b.disabled) return;
    var p = Number(b.getAttribute('data-lib-page'));
    if (!p || p < 1) return;
    state.lib.page = p;
    renderLibrary();
    var grid = $('modelGrid');
    if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('libFilters').addEventListener('click', function (e) {
      var b = e.target.closest('[data-country]'); if (!b) return;
      state.lib.country = b.getAttribute('data-country');
      state.lib.page = 1;
    document.querySelectorAll('#libFilters .fchip').forEach(function (x) { x.classList.toggle('on', x === b); });
      renderLibrary();
    });
    $('libTierFilters').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tier]'); if (!b) return;
      state.lib.tier = b.getAttribute('data-tier');
      state.lib.page = 1;
    document.querySelectorAll('#libTierFilters .fchip').forEach(function (x) { x.classList.toggle('on', x === b); });
      renderLibrary();
    });
    $('libFlagFilters').addEventListener('click', function (e) {
      var b = e.target.closest('[data-flag]'); if (!b) return;
      state.lib.flag = b.getAttribute('data-flag');
      document.querySelectorAll('#libFlagFilters .fchip').forEach(function (x) { x.classList.toggle('on', x === b); });
      renderLibrary();
    });
    function bindChipGroup(elId, attr, stateKey) {
      var el = $(elId);
      if (!el) return;
      el.addEventListener('click', function (e) {
        var b = e.target.closest('[' + attr + ']');
        if (!b) return;
        state.lib[stateKey] = b.getAttribute(attr);
        state.lib.page = 1;
        el.querySelectorAll('.fchip').forEach(function (x) { x.classList.toggle('on', x === b); });
        renderLibrary();
      });
    }
    bindChipGroup('libModalityFilters', 'data-modality', 'modality');
    bindChipGroup('libAbilityFilters', 'data-ability', 'ability');
    bindChipGroup('libLicenseFilters', 'data-license', 'license');
    bindChipGroup('libStatusFilters', 'data-status', 'status');

    $('algoNav').addEventListener('click', function (e) {
      var b = e.target.closest('[data-cat]'); if (!b) return;
      state.algo.cat = b.getAttribute('data-cat');
      renderAlgoNav(); renderAlgos();
    });
    $('algoSearch').addEventListener('input', function (e) { state.algo.q = e.target.value; renderAlgos(); });

    $('promptFilters').addEventListener('click', function (e) {
      var b = e.target.closest('[data-pc]'); if (!b) return;
      state.prompt.cat = b.getAttribute('data-pc');
      state.prompt.limit = 48;
      renderPromptFilters(); renderPrompts();
    });
    $('promptSearch').addEventListener('input', function (e) {
      state.prompt.q = e.target.value; state.prompt.limit = 48; renderPrompts();
    });
    $('promptMoreWrap').addEventListener('click', function (e) {
      if (e.target.closest('#promptMore')) { state.prompt.limit += 48; renderPrompts(); }
    });
    function fillExplain(d) {
      if (!d || !d.open) return;
      var box = d.querySelector('.ex-wrap');
      if (!box || box.innerHTML) return;
      var item = allPrompts().filter(function (x) { return x.id === d.getAttribute('data-explain-id'); })[0];
      if (item) box.innerHTML = window.MPPrompt.explain(item);
    }
    $('promptGrid').addEventListener('toggle', function (e) {
      if (e.target && e.target.tagName === 'DETAILS') fillExplain(e.target);
    }, true);
    $('promptGrid').addEventListener('click', function (e) {
      var d = e.target.closest('details.p-explain');
      if (d) setTimeout(function () { fillExplain(d); }, 0);
    });
    $('promptMatchBtn').addEventListener('click', function () {
      renderPromptMatch($('promptMatchInput').value);
      setTimeout(function () { $('promptMatchResults').scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
    });
    $('promptMatchInput').addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); renderPromptMatch($('promptMatchInput').value); }
    });
    $('solutionBtn').addEventListener('click', function () {
      renderSolutionMatch($('solutionInput').value);
      setTimeout(function () { $('solutionResults').scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
    });
    $('solutionInput').addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); renderSolutionMatch($('solutionInput').value); }
    });

    document.addEventListener('click', function (e) {
      if (e.target.closest('#checkPriceBtn, #aboutCheckPrice')) { checkPrices(); return; }
      var copy = e.target.closest('[data-copy]');
      if (copy) { copyText(CLIP[copy.getAttribute('data-copy')] || ''); return; }
      var task = e.target.closest('.js-task');
      if (task) { openWhy(task.getAttribute('data-task')); return; }
      var start = e.target.closest('[data-start-task]');
      if (start) { startTask(start.getAttribute('data-start-task')); return; }
      var vb = e.target.closest('[data-view]');
      if (vb) {
        if ($('whyDlg').open) $('whyDlg').close();
        showView(vb.getAttribute('data-view')); return;
      }
      var model = e.target.closest('.js-model');
      if (model) { showModel(model.getAttribute('data-model')); return; }
      var ex = e.target.closest('[data-explain]');
      if (ex) {
        var id = ex.getAttribute('data-explain');
        var item = allPrompts().filter(function (x) { return x.id === id; })[0];
        var box = $('ex-' + id);
        if (item && box) {
          if (!box.innerHTML) box.innerHTML = window.MPPrompt.explain(item);
          box.hidden = !box.hidden;
          ex.textContent = box.hidden ? '解释含义' : '收起解释';
        }
        return;
      }
      var use = e.target.closest('.js-use');
      if (use) {
        $('problemInput').value = use.getAttribute('data-problem');
        $('charCount').textContent = $('problemInput').value.length + ' 字';
        showView('pick');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });

    $('dlgClose').addEventListener('click', function () { $('modelDlg').close(); });
    $('modelDlg').addEventListener('click', function (e) { if (e.target === $('modelDlg')) $('modelDlg').close(); });
    $('whyClose').addEventListener('click', function () { $('whyDlg').close(); });
    $('whyDlg').addEventListener('click', function (e) { if (e.target === $('whyDlg')) $('whyDlg').close(); });
    $('taskGrid').addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.js-task')) {
        e.preventDefault(); openWhy(e.target.closest('.js-task').getAttribute('data-task'));
      }
    });
  }

  // 弹窗：记录触发元素，关闭后焦点回到原处
  function installDialogFocus() {
    if (!window.HTMLDialogElement) return;
    var proto = window.HTMLDialogElement.prototype;
    if (proto.__mpFocusPatched) return;
    proto.__mpFocusPatched = true;
    var origShow = proto.showModal;
    proto.showModal = function () {
      if (document.activeElement && document.activeElement !== document.body) {
        this._returnFocus = document.activeElement;
      }
      return origShow.apply(this, arguments);
    };
    document.addEventListener('close', function (e) {
      var d = e.target;
      if (!d || !d._returnFocus) return;
      var back = d._returnFocus;
      d._returnFocus = null;
      if (back && document.contains(back) && typeof back.focus === 'function') {
        setTimeout(function () { back.focus(); }, 0);
      }
    }, true);
  }

  // 价格自动核验：进入页面、每 5 分钟、切回页面时各查一次
  function autoPriceCheck() {
    if (location.protocol === 'file:') { priceLive.status = 'local'; priceLiveLabel(); return; }
    checkPrices();
  }

  function init() {
    document.body.dataset.audience = state.audience;
    installDialogFocus();
    bind();
    applyPrices(window.MP_PRICES);
    renderPriceSync();
    var sel = $('domainSelect');
    DOMAINS.forEach(function (d) {
      var o = document.createElement('option');
      o.value = d.id; o.textContent = (d.icon ? d.icon + ' ' : '') + d.name;
      sel.appendChild(o);
    });
    var vendors = {}; MODELS.forEach(function (m) { vendors[m.vendor] = 1; });
    $('heroModels').innerHTML = MODELS.length + '<em>个</em>';
    $('heroAlgos').innerHTML = (ALGOS.length || '—') + '<em>条</em>';
    if (promptPacksLoaded) $('heroTasks').innerHTML = allPrompts().length + '<em>套</em>';
    $('heroVendors').innerHTML = Object.keys(vendors).length + '<em>家</em>';
    $('footDate').textContent = snapshotLabel();
    if ($('dataDate')) $('dataDate').textContent = snapshotLabel();
    // 页脚分栏索引里的「全部模型（N）」：静态初值容易忘改，这里用真实数量回填
    if ($('footModels')) $('footModels').textContent = MODELS.length;
    if ($('priceDate')) $('priceDate').textContent = priceVerifiedLabel();
    var pd = (window.MP_PRICES && MP_PRICES.updatedAt)
      ? new Date(MP_PRICES.updatedAt).toISOString().slice(0, 10)
      : (META.dataDate || '');
    if ($('priceDate')) $('priceDate').textContent = pd;
    renderAbout();
    renderLibStats();
    renderLibrary();
    renderTopModels();
    renderAlgoNav(); renderAlgos();
    renderPromptFilters(); renderPrompts();
    renderSolutions(); initCalc();
    renderTaskHall();
    if (window.MPPK) MPPK.init();
    var h = (location.hash || '').replace('#', '');
    if (['pick', 'solutions', 'pk', 'models', 'algos', 'prompts', 'about'].indexOf(h) >= 0) showView(h, true);
    window.addEventListener('popstate', function () {
      var hh = (location.hash || '#pick').replace('#', '');
      if (['pick', 'solutions', 'pk', 'models', 'algos', 'prompts', 'about'].indexOf(hh) >= 0) showView(hh, true);
    });
    if (!ALGOS.length) $('algoList').innerHTML = '<div class="empty">算法库加载中…</div>';
    setTimeout(function () { autoPriceCheck(); }, 900);
    setInterval(function () { if (!document.hidden) autoPriceCheck(); }, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) autoPriceCheck(); });

    var qs = new URLSearchParams(location.search);
    var demoMap = {
      app: '我想做一个面向大学生的 AI 求职助手小程序，只有我一个人开发，两周内上线，预算很紧',
      report: '帮我读完这份 300 页的行业报告，输出 10 页汇报 PPT，明天上午就要讲，预算不限',
      coding: '我的 Python 爬虫在 Windows 上跑十分钟就崩溃，日志只有一行 MemoryError，今天必须修好',
      learn: '我想系统学习大模型原理，三个月后能自己微调一个 7B 模型，只有晚上和周末有时间'
    };
    var shared = qs.get('s') ? applyShareState() : false;
    var preset = shared ? '' : (qs.get('q') || demoMap[qs.get('demo')] || '');
    if (preset) {
      $('problemInput').value = preset;
      $('charCount').textContent = preset.length + ' 字';
      showView('pick');
      setTimeout(function () { runPlan(true); }, 120);
    }
    var mid = qs.get('model');
    if (mid) setTimeout(function () { showModel(mid); }, 500);
    var tid = qs.get('task');
    if (tid) setTimeout(function () { openWhy(tid); }, 300);
    if (qs.get('pk') === 'demo') {
      showView('pk');
      setTimeout(function () { if (window.MPPK) MPPK.demo(); }, 350);
    }
    var scene = qs.get('scene');
    if (scene) {
      showView('solutions');
      $('solutionInput').value = scene;
      renderSolutionMatch(scene);
    }
    var pm = qs.get('pm');
    if (pm) {
      showView('prompts');
      $('promptMatchInput').value = pm;
      renderPromptMatch(pm);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
