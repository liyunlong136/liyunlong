/* 推荐引擎：任务拆解 + 约束打分 + 组合方案。纯前端，无依赖。 */
(function () {
  var MODELS = (window.MP_MODELS || []).concat(window.MP_MODELS_EXTRA || []).concat(window.MP_MODELS_GLOBAL2 || []).concat(window.MP_MODELS_GLOBAL3 || []).concat(window.MP_MODELS_GLOBAL4 || []).concat(window.MP_MODELS_GLOBAL5 || []).concat(window.MP_MODELS_GLOBAL6 || []);
  var META = window.MP_META || { dims: {}, tierLabels: {} };
  var DIMS = Object.keys(META.dims);

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function fmt(n, d) { if (n === 0) return '0'; if (n < 0.01) return n.toFixed(4); return n.toFixed(d === undefined ? 2 : d); }
  function has(arr, x) { return (arr || []).indexOf(x) >= 0; }
  function blend(m) { return m.priceIn * 0.7 + m.priceOut * 0.3; }
  function tierLabel(t) { return (META.tierLabels && META.tierLabels[t]) || ('L' + t); }
  function dimLabel(k) { return (META.dims && META.dims[k]) || k; }

  /* 维度在「本步」里扮演什么角色 —— 让理由读起来像在解释任务，而不是念分数 */
  var DIM_ROLE = {
    reasoning: '推理决定质量上限',
    coding: '直接产出可运行代码',
    writing: '决定成稿能不能直接用',
    chinese: '中文语感决定读起来顺不顺',
    longctx: '长资料一次放得下，不用反复切片',
    vision: '能直接看图，不用先转文字',
    speed: '等待时间短，迭代快',
    value: '同样效果花的钱更少',
    agent: '多步工具调用不容易跑偏',
    math: '计算与推导不会心算出错'
  };
  function dimRole(k) { return DIM_ROLE[k] || ''; }

  /* 找出两个模型差距最大的那个「任务相关维度」，用于说明「它凭什么更强」 */
  function bestDiffDim(m, other, w) {
    if (!m || !other) return null;
    var keys = w ? DIMS.filter(function (k) { return (w[k] || 0) > 0; }) : DIMS;
    var best = null, bestGap = 0;
    keys.forEach(function (k) {
      var gap = (m.dims[k] || 0) - (other.dims[k] || 0);
      if (gap > bestGap) { bestGap = gap; best = { dim: k, gap: gap }; }
    });
    return bestGap > 0.15 ? best : null;
  }

  function estimateCost(m, inTok, outTok) {
    if (!m) return 0;
    return (m.priceIn * inTok + m.priceOut * outTok) / 1e6;
  }

  /* 补充口语关键词：生成的领域数据之外，再兜一层常见说法 */
  var EXTRA_KEYWORDS = {
    coding: ['小程序', 'app', '网站', '网页', '开发', '做一个', '搭建', '上线', '功能', '数据库', '接口'],
    writing: ['邮件', '道歉', '信件', '推文', '稿子', '演讲稿', '软文', '标题党'],
    academic: ['论文', '文献', '综述', '实验设计', '开题', '答辩', '期刊', '投稿'],
    data: ['excel', '表格', '统计', '可视化', '报表', '指标', '清洗'],
    learning: ['学习', '计划', '考试', '备考', '复习', '入门', '课程', '微调', '原理'],
    business: ['商业', '市场', '竞品', '汇报', 'ppt', '简历', '面试', '创业', '融资', '立项'],
    translation: ['翻译', '中译英', '英译中', '本地化', '字幕', '术语'],
    design: ['海报', 'logo', '图片', '视频', '剪辑', '设计', 'ui', '配色'],
    life: ['旅行', '健康', '法律', '合同', '看病', '减肥', '装修', '保险'],
    agent: ['自动化', '爬虫', '工作流', '机器人', '客服', 'rpa', '定时任务']
  };

  /* ---------- 子任务相关性筛选 ---------- */
  var STOP2 = {};
  ('我的 帮我 怎么 如何 一个 可以 需要 问题 现在 今天 这个 那个 想要 应该 什么 为什么 哪些 是否 能不能 有没有 一下 进行 通过 以及 还有 就是 但是 因为 所以 如果 然后 已经 比较 非常 我们 你们 他们 一份 看看 哪些 条款').split(' ').forEach(function (w) { STOP2[w] = 1; });
  function textGrams(text) {
    var map = {};
    var cjk = String(text || '').match(/[\u4e00-\u9fa5]+/g) || [];
    cjk.forEach(function (seg) {
      for (var i = 0; i + 1 < seg.length; i++) {
        var g = seg.slice(i, i + 2);
        if (!STOP2[g]) map[g] = 1;
      }
    });
    return map;
  }
  function selectSubtasks(list, text, domainId) {
    if (!list || !list.length) return list || [];
    // 按问题内容给每一步打相关性分，让「不同问题走不同步骤」。
    // 旧版只有 life/data 两个领域才裁剪，其余领域一律取前 3 步，
    // 于是「修 bug」和「做架构」都会走同一条流水线 → 推荐结果自然雷同。
    var gm = textGrams(text), keys = Object.keys(gm);
    if (!keys.length) return list.slice(0, 3);
    var scored = list.map(function (s) {
      var hay = (s.title + ' ' + s.goal + ' ' + (s.advice || '') + ' ' + (s.mode || []).join(' ')).toLowerCase();
      var sc = 0;
      keys.forEach(function (g) { if (hay.indexOf(g) >= 0) sc += 2; });
      // 问题里直接点名了这一步的关键词（如「重构」「测试」「报错」），额外加分
      KW_HINTS.forEach(function (h) {
        if (text.indexOf(h.k) >= 0 && (s.title + s.goal).toLowerCase().indexOf(h.t) >= 0) sc += h.w;
      });
      return { s: s, sc: sc };
    });
    var max = Math.max.apply(null, scored.map(function (x) { return x.sc; }));
    if (max === 0) return list.slice(0, 3);
    var floor = Math.max(1, max * 0.34);
    var keep = scored.filter(function (x) { return x.sc >= floor; }).map(function (x) { return x.s; });
    if (!keep.length) keep = [list[0]];
    if (keep.length < 2 && FALLBACK && FALLBACK.subtasks) keep.push(FALLBACK.subtasks[3]);
    return keep.slice(0, 4);
  }

  /* 问题里的关键词 → 优先走哪一步（用于把相关步骤提到前面） */
  var KW_HINTS = [
    { k: '报错', k2: '异常', t: '定位', w: 6 },
    { k: '崩溃', k2: '卡住', t: '定位', w: 6 },
    { k: 'bug', t: '定位', w: 6 },
    { k: '重构', t: '重构', w: 6 },
    { k: 'review', t: '审查', w: 6 },
    { k: '测试', t: '测试', w: 6 },
    { k: '单元测试', t: '测试', w: 6 },
    { k: '方案', t: '选型', w: 6 },
    { k: '架构', t: '选型', w: 6 },
    { k: '选型', t: '选型', w: 6 },
    { k: '大纲', t: '大纲', w: 6 },
    { k: '标题', t: '选题', w: 6 },
    { k: '润色', t: '成稿', w: 6 },
    { k: '改写', t: '成稿', w: 6 },
    { k: '体检', t: '体检', w: 6 },
    { k: '清洗', t: '清洗', w: 6 },
    { k: '指标', t: '取数', w: 6 },
    { k: '诊断', t: '诊断', w: 6 },
    { k: '翻译', t: '翻译', w: 6 },
    { k: '术语', t: '术语', w: 6 },
    { k: '合同', t: '合同', w: 6 },
    { k: '报价', t: '报价', w: 6 },
    { k: '竞品', t: '竞品', w: 6 },
    { k: '简历', t: '简历', w: 6 },
    { k: '面试', t: '面试', w: 6 }
  ];

  /* 按问题内容微调这一步的维度权重：
     例如问题里出现「快/急」→ 提高速度权重；出现「便宜/省」→ 提高性价比权重；
     出现「中文/润色」→ 提高中文与写作权重。
     这样同领域中不同问题会得到不同的模型排序。 */
  function adjustDimsByText(dims, text) {
    var d = Object.assign({}, dims || {});
    var t = String(text || '');
    function bump(k, amt) { if (d[k] != null) d[k] = d[k] + amt; else d[k] = amt; }
    if (/急|马上|立刻|今天|尽快|赶时间|实时/.test(t)) bump('speed', 3);
    if (/便宜|省钱|低成本|预算|划算|不花钱/.test(t)) bump('value', 3);
    if (/中文|润色|改写|通顺|人味|口吻/.test(t)) { bump('chinese', 2); bump('writing', 1); }
    if (/深度|严谨|论证|论文|学术|调研|研究/.test(t)) bump('reasoning', 2);
    if (/大量|批量|很多|海量|上万/.test(t)) bump('longctx', 2);
    if (/图|截图|设计稿|界面|ui/i.test(t)) bump('vision', 2);
    if (/数学|计算|推导|公式|统计准确/.test(t)) bump('math', 2);
    return d;
  }

  /* ---------- 领域匹配 ----------
     旧问题：「设计一个能扛住十万并发的架构方案」会命中「图像视频与设计」，
     因为 design 领域里有「设计」这个词，而技术语境下的「设计」指的是系统设计。
     修法：给歧义词加语境判断 —— 有技术信号就归编程，有视觉信号才归设计。 */
  var CTX_RULES = {
    // 关键词 → 语境信号：命中语境时，给对应领域加权
    coding: {
      amb: ['设计', '方案', '架构', '模型', '方案选型'],
      tech: /架构|并发|系统|微服务|数据库|接口|后端|前端|性能|吞吐|部署|上线|高并发|分布式|缓存|中间件|扩容|容灾|api|linux|服务器|算法题/gi,
      anti: /海报|logo|配色|排版|封面|字体|插画|画风|剪映|剪辑|分镜/
    },
    design: {
      amb: ['设计', '方案', '模型'],
      tech: /海报|logo|配色|排版|封面|字体|插画|画风|视觉|配图|短视频|剪辑|分镜|ui|界面|海报图|视觉稿/,
      anti: /架构|并发|微服务|数据库|后端|接口|部署|吞吐|分布式/
    }
  };

  function matchDomain(text) {
    var t = (text || '').toLowerCase();
    var best = null, bestScore = 0, second = null, secondScore = 0;
    (window.MP_DOMAINS || []).forEach(function (d) {
      var sc = 0;
      var kws = (d.keywords || []).concat(EXTRA_KEYWORDS[d.id] || []);
      kws.forEach(function (k) {
        var kk = String(k).toLowerCase();
        if (kk && t.indexOf(kk) >= 0) sc += Math.min(6, kk.length);
      });
      // 语境修正：歧义词按语境重新定向
      var rule = CTX_RULES[d.id];
      if (rule) {
        var hitAmb = rule.amb.some(function (a) { return t.indexOf(a) >= 0; });
        if (hitAmb) {
          if (rule.tech.test(t) && !rule.anti.test(t)) sc += 8;
          else if (rule.anti.test(t)) sc -= 8;
        }
      }
      if (sc > bestScore) { second = best; secondScore = bestScore; best = d; bestScore = sc; }
      else if (sc > secondScore) { second = d; secondScore = sc; }
    });
    return { domain: best, score: bestScore, secondary: (second && second !== best) ? second : null };
  }

  /* ---------- 通用兜底拆解 ---------- */
  var FALLBACK = {
    id: 'general', name: '通用复杂问题', icon: '*', keywords: [],
    summary: '没有命中具体领域时，用「澄清 → 拆解 → 初稿 → 校验」四步走。',
    subtasks: [
      {
        id: 'g-clarify', title: '澄清目标与约束', goal: '把模糊的一句话变成可执行的目标、边界和验收标准',
        dims: { reasoning: 4, writing: 2, chinese: 2, speed: 2 },
        need: { ctx: 8000 }, mode: ['深度思考'],
        advice: '先别急着要答案，让模型反问你 5 个关键问题，往往比直接生成更有用。',
        prompt: '你是一名资深顾问。我要解决的问题是：\n{{problem}}\n\n请先不要给方案，按下面做：\n1. 用一句话复述你理解的目标，并指出 2 处可能的歧义；\n2. 列出完成这件事必须确认的 5 个关键信息（按重要性排序），每个信息给出「为什么重要」；\n3. 给出 3 种不同的解决路径，各写一句适用前提与最大风险；\n4. 最后用表格输出：路径 | 适用前提 | 主要风险 | 需要资源。\n不确定的地方标注「待确认」，不要替我假设。'
      },
      {
        id: 'g-split', title: '拆解为可执行子任务', goal: '把大问题拆成有先后依赖、可独立验收的小步骤',
        dims: { reasoning: 4, writing: 2, agent: 3, speed: 1 },
        need: { ctx: 32000 }, mode: ['深度思考', '结构化输出'],
        advice: '要求模型给出依赖关系和验收标准，否则拆出来的步骤没法执行。',
        prompt: '你是项目经理。基于下面的目标：\n{{problem}}\n\n请输出一份执行拆解：\n1. 用 MECE 原则拆成 3-6 个子任务，每个子任务必须是「一个人一天内能验收」的粒度；\n2. 用表格列出：编号 | 子任务 | 产出物 | 验收标准 | 依赖的前置任务 | 预计耗时；\n3. 标出关键路径（哪几步决定总工期）；\n4. 指出最可能翻车的 2 个环节，并各给一个兜底方案。\n只输出表格和必要说明，不要写客套话。'
      },
      {
        id: 'g-draft', title: '产出主体初稿', goal: '拿到结构完整、可直接修改的第一版成果',
        dims: { writing: 3, reasoning: 3, chinese: 2, longctx: 2 },
        need: { ctx: 32000 }, mode: ['深度思考', '长输出'],
        advice: '先要结构再要内容：让模型先给目录，你确认后再逐节展开，质量会高很多。',
        prompt: '你是这个领域的资深从业者。请围绕下面的任务产出初稿：\n{{problem}}\n\n要求：\n1. 先给一份三级目录（不超过 6 个一级标题），等我确认后再展开；\n2. 每一节遵循「结论先行 → 论据 → 例子 → 落地建议」；\n3. 至少给出 2 个可验证的数据点或案例，无法核实的标注「示例/待核实」；\n4. 语言克制，不要排比句和空话；\n5. 最后列出 3 个你认为最可能被质疑的点，并各写一句回应。'
      },
      {
        id: 'g-review', title: '批判性校验与修订', goal: '找出事实错误、逻辑漏洞和可执行性问题',
        dims: { reasoning: 4, writing: 2, chinese: 1, speed: 1 },
        need: { ctx: 64000 }, mode: ['深度思考', '上传文件'],
        advice: '换一个模型做审稿，比让同一个模型自查更容易发现盲区。',
        prompt: '你是一名严格的审稿人，任务是找出问题而不是夸奖。请审阅下面的内容：\n{{problem}}\n\n按以下结构输出：\n1. 事实性问题：列出所有可能错误或无法核实的具体表述（引用原句），标注严重程度（高/中/低）；\n2. 逻辑问题：指出论证跳跃、因果倒置、以偏概全之处；\n3. 可执行性问题：如果读者照做，最可能卡在哪一步；\n4. 删减建议：哪 3 段可以删掉而不损失信息；\n5. 修订版：只重写问题最严重的 2 段。\n不要评价文笔，不要复述原文。'
      }
    ]
  };

  function getDomain(opts) {
    if (opts && opts.domainId) {
      var d = (window.MP_DOMAINS || []).filter(function (x) { return x.id === opts.domainId; })[0];
      if (d) return { domain: d, score: 99, secondary: null };
    }
    var m = matchDomain(opts && opts.problem);
    return m.domain ? m : { domain: FALLBACK, score: 0, secondary: null };
  }

  function decompose(problem, opts) {
    opts = opts || {};
    var m = getDomain({ problem: problem, domainId: opts.domainId });
    var d = m.domain || FALLBACK;
    var subs = selectSubtasks(d.subtasks || FALLBACK.subtasks, problem, d.id);
    if (subs.length > 4) {
      if (opts.thorough) subs = subs.slice(0, 4);
      else subs = subs.slice(0, 3);
    }
    // 按问题内容微调每一步的维度权重：同领域中不同问题得到不同的排序
    subs = subs.map(function (s) {
      var out = {};
      Object.keys(s).forEach(function (k) { out[k] = s[k]; });
      out.dims = adjustDimsByText(s.dims, problem);
      return out;
    });
    return { domain: d, secondary: m.secondary, subtasks: subs, matchedScore: m.score };
  }

  /* ---------- 单模型打分 ----------
     设计说明（2026-12 用户反馈后重写）：
     旧问题：十维分数高度压缩（高端模型 reasoning 全在 9.4-10.0），
     用加权平均算绝对分 → 不同任务算出来几乎一样 → 「不同问题推同一批模型」，
     而且理由只能是「L4 以上旗舰」这类模板句。
     新做法：
       ① 绝对匹配分 → 相对分：先找出每个任务维度的最强水平（标杆），
          按「离标杆还有多远」计分，天然拉开区分度。
       ② 加短板惩罚：任务明确要求的维度如果明显落后，直接扣分，
          避免「全能但没有一项突出」的模型通吃所有任务。
       ③ 理由按任务生成：说清哪项能力对齐了本步、代价是什么。
  */
  function scoreModel(m, st, o, ctxRef) {
    var reasons = [], cautions = [];
    var sn = st.need || {};
    var need = {
      ctx: Math.max(sn.ctx || 0, o.requireCtx || 0),
      vision: sn.vision || !!o.requireVision,
      audio: sn.audio || !!o.requireAudio,
      video: sn.video || !!o.requireVideo
    };
    var w = st.dims || {};

    // 每个任务维度的权重（性价比/速度按约束条件动态缩放）
    var wk = {};
    DIMS.forEach(function (k) { wk[k] = w[k] || 0; });
    if (wk.value > 0) wk.value *= (o.budget === 'free' || o.budget === 'low') ? 1 : (o.budget === 'mid' ? 0.3 : 0.06);
    if (wk.speed > 0) wk.speed *= (o.time === 'urgent' ? 1.2 : (o.time === 'relaxed' ? 0.5 : 1));

    // ① 相对基准：每个维度取候选池里的最好水平作为「本任务标杆」
    var best = ctxRef && ctxRef.best ? ctxRef.best : null;
    var base = 0, sum = 0, gaps = {};
    DIMS.forEach(function (k) {
      if (!(wk[k] > 0)) return;
      var v = m.dims[k] || 0;
      var b = best && best[k] != null ? best[k] : v;
      var gap = b > 0 ? Math.max(0, (b - v) / b) : 0;   // 0 = 达到标杆, 1 = 完全跟不上
      gaps[k] = { v: v, best: b, gap: gap };
      base += (1 - gap) * wk[k];   // 相对分：以标杆为满分，按差距折减
      sum += wk[k];
    });
    base = sum ? (base / sum) : 0.6;

    // ② 短板惩罚：任务明确要的维度，落后标杆越多扣得越狠
    var weakness = null, weakHit = 0;
    DIMS.forEach(function (k) {
      if (!(wk[k] >= 3)) return;          // 只惩罚权重高的维度
      var g = gaps[k];
      if (!g || g.gap < 0.12) return;
      weakHit += g.gap * wk[k] * 0.9;
      if (!weakness || g.gap > weakness.gap) weakness = { dim: k, gap: g.gap, v: g.v, best: g.best };
    });
    var s = base * 100 - Math.min(26, weakHit * 6);

    /* ④ 专长加成
       问题：像 DeepSeek V4 Pro 这种「十维都不差」的模型会在几乎所有任务里排第一，
       结果就是不同问题推荐同一批模型。真实世界里，旗舰确实全面，
       但用户更该看到「这一步最对口的那个」。
       做法：任务最看重的那个维度上，如果模型进入全场前几名，
       即使它没到总标杆，也给它专长加成——让「专精」能赢过「全面但平庸」。
       专长加成有上限，不会把明显更差的模型抬上来。 */
    var keyDim = null, keyW = -1;
    DIMS.forEach(function (k) { if (wk[k] > keyW) { keyW = wk[k]; keyDim = k; } });
    var specialty = null;
    if (keyDim && ctxRef && ctxRef.rank && ctxRef.rank[keyDim]) {
      var rk = ctxRef.rank[keyDim][m.id];
      if (rk && rk <= 12) {
        var bonus = rk <= 3 ? 7 : (rk <= 6 ? 4.5 : 2.5);
        // 只在该维度确实重要时给
        var totalW = 0, keyShare = 0;
        DIMS.forEach(function (k) { totalW += wk[k] || 0; });
        keyShare = totalW > 0 ? (wk[keyDim] || 0) / totalW : 0;
        bonus *= Math.min(1.6, keyShare * 2.2);
        if (bonus > 0.8) {
          s += bonus;
          specialty = { dim: keyDim, rank: rk, bonus: bonus };
        }
      }
    }

    if (!o.relaxAll) {
      if (o.local && !m.open) return { blocked: '需要私有化部署，闭源模型不可用', blockedCode: 'local' };
      if (need.ctx && m.ctx < need.ctx) return { blocked: '上下文 ' + Math.round(m.ctx / 1000) + 'K，不足本步所需 ' + Math.round(need.ctx / 1000) + 'K', blockedCode: 'ctx' };
      if (need.vision && !has(m.modalities, 'image')) return { blocked: '不支持图片输入', blockedCode: 'vision' };
      if (need.audio && !has(m.modalities, 'audio')) return { blocked: '不支持音频输入', blockedCode: 'audio' };
      if (need.video && !has(m.modalities, 'video')) return { blocked: '不支持视频输入', blockedCode: 'video' };
      // 零预算 = 不产生 API 账单。自托管开源权重没有 API 账单，
    // 不能当作"不满足预算"排除，只能降权并标注需自备算力。
    if (o.budget === 'free' && blend(m) > 0) return { blocked: '有 API 费用，不符合零预算', blockedCode: 'free' };
    }

    var b = blend(m);
    if (o.budget === 'free') {
      if (b > 0.001) { s -= 26; cautions.push('不是免费模型，会产生费用'); }
      else if (m.open) { s -= 8; cautions.push('开源权重：零 API 账单，但需自备 GPU，不是零总成本'); }
      else s += 6;
    } else if (o.budget === 'low') {
      s -= Math.min(20, b * 1.1);
      if (b > 8) cautions.push('单价偏高，长文容易超预算');
    } else if (o.budget === 'mid') {
      s -= Math.min(9, b * 0.3);
    } else {
      s -= Math.min(4, b * 0.05);
    }

    if (o.tokens === 'scarce') {
      s -= Math.min(12, m.priceOut * 0.3);
      if (m.dims.value >= 9) s += 3;
      if (m.priceOut > 20) cautions.push('输出价高，长回答会烧掉大量 token');
    } else if (o.tokens === 'ample' && o.time === 'urgent') {
      s += (m.speed - 5) * 1.1;
    }

    if (o.time === 'urgent') { s += (m.speed - 6) * 2.4; if (m.speed <= 4) cautions.push('速度偏慢，赶时间不建议'); }
    else if (o.time === 'relaxed') { s += (m.tier - 3) * 1.4; }

    // 中文能力：只在任务确实需要中文表达时才加权，不再对所有请求默认全量加权
    if (o.lang === 'zh' && o.needChinese) s += (m.dims.chinese - 8) * 0.8;
    // 地区：默认 any（不降权）。只有用户明确要求国内直连时，才给海外模型极小提示性扣分
    if (o.region === 'cn' && m.country !== 'CN') {
      s -= 1;
      cautions.push('海外服务，国内访问需合规通道');
    }
    if (o.budget === 'free' && /免费/.test(m.freeTier || '')) s += 5;
    // 国内直连偏好：只给小幅加权，不再用 +2 分把海外顶尖模型挤出前三
    if (m.country === 'CN' && o.region === 'cn') s += 1;

    var EST_CAP = 60000;
    var rawInTok = need.ctx || 4000;
    var inTok = Math.min(rawInTok, EST_CAP);
    var overCap = rawInTok > EST_CAP;
    var outTok = st.outTok || 1500;
    var cost = estimateCost(m, inTok, outTok);

    /* ---------- 理由生成：必须与「本步任务」挂钩 ----------
       旧版是模板句（「L4 以上旗舰，难题更稳」），对任何任务都一样，
       用户看不出这个模型为什么适合这一步。新版给三类信息：
         ① 对齐点：哪项能力正好是本步要的，且在候选里排第几
         ② 相对优势：比同梯队第二名强在哪（用真实分差）
         ③ 代价：贵在哪 / 慢在哪 / 有什么硬伤
    */
    var ranked = DIMS.filter(function (k) { return (w[k] || 0) > 0; })
      .sort(function (a, c) { return (w[c] || 0) * (m.dims[c] || 0) - (w[a] || 0) * (m.dims[a] || 0); });
    var picked = 0;
    ranked.forEach(function (k) {
      if (picked >= 2) return;
      if ((w[k] || 0) < 3) return;
      var g = gaps[k] || { v: m.dims[k] || 0, best: m.dims[k] || 0, gap: 0 };
      var pct = g.best > 0 ? Math.round((g.v / g.best) * 100) : 0;
      var role = dimRole(k);
      if (g.gap <= 0.02) {
        reasons.push('本步要「' + dimLabel(k) + '」，它 ' + g.v.toFixed(1) + '/10 是候选里最高的' + (role ? '，' + role : ''));
      } else if (g.gap <= 0.12) {
        reasons.push('本步要「' + dimLabel(k) + '」，它 ' + g.v.toFixed(1) + '/10、达到标杆的 ' + pct + '%');
      }
      picked++;
    });
    // 专长理由：说明它在本步关键能力上属于全场前列
    if (specialty && reasons.length < 3) {
      reasons.push('「' + dimLabel(specialty.dim) + '」全场第 ' + specialty.rank + '，这是它的强项');
    }
    if (ctxRef && ctxRef.second && reasons.length < 3) {
      var dScore = s - (ctxRef.second.score || 0);
      if (dScore > 0.6) {
        var better = bestDiffDim(m, ctxRef.second.model);
        if (better) {
          reasons.push('比同梯队第二名（' + ctxRef.second.model.name + '）强在「' + dimLabel(better.dim) + '」，领先 ' + dScore.toFixed(1) + ' 分');
        } else {
          reasons.push('综合匹配分比第二名高 ' + dScore.toFixed(1) + ' 分');
        }
      }
    }
    if (reasons.length < 3) {
      if (weakness) {
        reasons.push('短板：「' + dimLabel(weakness.dim) + '」只有 ' + weakness.v.toFixed(1) + '/10（标杆 ' + weakness.best.toFixed(1) + '），本步若更看重这项要再换');
      } else if (need.ctx >= 100000 && m.ctx >= 500000) {
        reasons.push(Math.round(m.ctx / 1000) + 'K 上下文，本步的长资料一次放得下');
      } else if (need.vision) {
        reasons.push('原生支持图片输入，本步的图能直接喂进去');
      } else if (m.speed >= 8.5 && o.time === 'urgent') {
        reasons.push('速度 ' + m.speed.toFixed(1) + '/10，等结果的时间最短');
      } else if (b <= 0.001) {
        reasons.push(m.open ? '开源权重可私有化，零 API 账单（需自备 GPU）' : '零 API 账单，适合先把流程跑通');
      } else if (b <= 2.5) {
        reasons.push('本步约 ¥' + fmt(cost, 3) + '，成本很低');
      }
    }
    if (reasons.length < 3 && b > 8) {
      reasons.push('单价偏高（本步约 ¥' + fmt(cost, 3) + '），预算紧时建议换更便宜的');
    }
    if (reasons.length < 2) reasons.push('能力覆盖本步需求，没有硬伤');

    if (m.priceConf === 'est') cautions.push('价格为同级推算，下单前请核对官网');
    if (m.priceConf === 'ref') cautions.push('价格为折算参考，海外账单以官方为准');
    if (!m.open && m.country !== 'CN' && o.region === 'cn') { /* already added */ }
    if (m.tier === 5) cautions.push('L5 顶级档，建议只用在关键步骤');

    var meta = window.MP_META || {};
    var audit = {
      evidence: m.benchmark ? 'A' : (m.priceConf === 'official' || m.priceConf === 'ref' ? 'B' : 'C'),
      sample: '当前 0 个公开评测样本；能力分为站内人工十维评估',
      matched: reasons.slice(0, 3),
      unverified: [
        '你的真实文件复杂度未验证',
        '厂商实时延迟与稳定性未验证',
        '你的账号限流与并发未验证'
      ],
      source: '自研十维 + 公开基准参考 + 人工校准',
      evaluatedAt: meta.dataDate || '',
      method: '相对基准法：先取候选里每项能力的最强水平作为本步标杆，' +
              '再按「离标杆还差多少」计分；任务重点维度的短板会扣分；' +
              '在本步关键能力上进入全场前列的模型会获得专长加成。',
      caveat: '这是规则匹配分，不是成功率，也不是官方 benchmark'
    };
    return {
      score: clamp(s, 1, 97), reasons: reasons.slice(0, 3), cautions: cautions.slice(0, 3),
      cost: cost, inTok: inTok, outTok: outTok, audit: audit,
      overCap: overCap, rawInTok: rawInTok,
      weakness: weakness ? weakness.dim : null,
      specialty: specialty ? specialty.dim : null
    };
  }

  // 只解除造成冲突的约束类型，其余硬性条件保持不变
  function relaxOnlyConflicts(o, conflicts) {
    var r = Object.assign({}, o, { relaxAll: true });
    var codes = conflicts || {};
    if (!codes.local) r.local = false;
    if (!codes.ctx) r.requireCtx = 0;
    if (!codes.vision) r.requireVision = false;
    if (!codes.audio) r.requireAudio = false;
    if (!codes.video) r.requireVideo = false;
    if (!codes.free) r.budget = o.budget;
    return r;
  }

  function recommend(st, o, n, allowRelax) {
    o = o || {};
    var scored = [];
    var conflicts = {};
    var regionDowngraded = 0;

    /* 两轮打分：
       第一轮先确定「本步的标杆水平」——在合格候选里，每个任务维度谁最高。
       第二轮才正式打分，这样每个模型是「离这个任务标杆还差多少」，
       而不是所有模型挤在绝对分上互相咬住。 */
    function eligible(m, opts) {
      if (!opts.relaxAll) {
        if (opts.local && !m.open) return false;
        var sn = st.need || {};
        var needCtx = Math.max(sn.ctx || 0, opts.requireCtx || 0);
        if (needCtx && m.ctx < needCtx) return false;
        if ((sn.vision || opts.requireVision) && !has(m.modalities, 'image')) return false;
        if ((sn.audio || opts.requireAudio) && !has(m.modalities, 'audio')) return false;
        if ((sn.video || opts.requireVideo) && !has(m.modalities, 'video')) return false;
        if (opts.budget === 'free' && blend(m) > 0) return false;
      }
      return true;
    }

    var wk = {};
    DIMS.forEach(function (k) { wk[k] = (st.dims || {})[k] || 0; });
    if (wk.value > 0) wk.value *= (o.budget === 'free' || o.budget === 'low') ? 1 : (o.budget === 'mid' ? 0.3 : 0.06);
    if (wk.speed > 0) wk.speed *= (o.time === 'urgent' ? 1.2 : (o.time === 'relaxed' ? 0.5 : 1));

    var best = {};
    MODELS.forEach(function (m) {
      if (!eligible(m, o)) return;
      DIMS.forEach(function (k) {
        if (!(wk[k] > 0)) return;
        var v = m.dims[k] || 0;
        if (best[k] == null || v > best[k]) best[k] = v;
      });
    });

    // 每个维度的全场排名（1 = 最强），用于「专长加成」
    var rank = {};
    DIMS.forEach(function (k) {
      if (!(wk[k] > 0)) return;
      var list = MODELS.filter(function (m) { return eligible(m, o); })
        .map(function (m) { return { id: m.id, v: m.dims[k] || 0 }; })
        .sort(function (a, b) { return b.v - a.v; });
      var map = {};
      list.forEach(function (x, i) { map[x.id] = i + 1; });
      rank[k] = map;
    });

    MODELS.forEach(function (m) {
      var r = scoreModel(m, st, o, { best: best, rank: rank });
      if (r.blocked) {
        var code = r.blockedCode || 'other';
        conflicts[code] = (conflicts[code] || 0) + 1;
        return;
      }
      // 统计因地区偏好被降权的模型数量，用于结果区说明
      if (o.region === 'cn' && m.country !== 'CN') regionDowngraded++;
      scored.push({ model: m, score: r.score, reasons: r.reasons, cautions: r.cautions, cost: r.cost, inTok: r.inTok, outTok: r.outTok, audit: r.audit, overCap: r.overCap, rawInTok: r.rawInTok });
    });
    scored.sort(function (a, b) { return b.score - a.score; });

    // 第二轮补「相对优势」：给排第一的模型补上「比第二名强在哪」
    if (scored.length >= 2 && scored[0].reasons) {
      var second = scored[1];
      var dScore = scored[0].score - second.score;
      if (dScore > 0.6) {
        var better = bestDiffDim(scored[0].model, second.model, st.dims);
        if (better) {
          scored[0].reasons.push('比同梯队第二名（' + second.model.name + '）强在「' + dimLabel(better.dim) + '」，领先 ' + dScore.toFixed(1) + ' 分');
        } else {
          scored[0].reasons.push('综合匹配分比第二名高 ' + dScore.toFixed(1) + ' 分');
        }
        scored[0].reasons = scored[0].reasons.slice(0, 3);
        if (scored[0].audit) scored[0].audit.matched = scored[0].reasons.slice(0, 3);
      }
    }

    if (!scored.length && !allowRelax) {
      var empty = [];
      empty.conflicts = conflicts;
      empty.relaxed = false;
      empty.regionDowngraded = 0;
      return empty;
    }

    if (!scored.length && allowRelax) {
      // 定向放宽：只解除造成冲突的那几类约束，其余硬性要求继续生效
      var relaxOpts = relaxOnlyConflicts(o, conflicts);
      var relaxedCodes = Object.keys(conflicts);
      var best2 = {};
      var rank2 = {};
      MODELS.forEach(function (m) {
        if (!eligible(m, relaxOpts)) return;
        DIMS.forEach(function (k) {
          if (!(wk[k] > 0)) return;
          var v = m.dims[k] || 0;
          if (best2[k] == null || v > best2[k]) best2[k] = v;
        });
      });
      DIMS.forEach(function (k) {
        if (!(wk[k] > 0)) return;
        var list = MODELS.filter(function (m) { return eligible(m, relaxOpts); })
          .map(function (m) { return { id: m.id, v: m.dims[k] || 0 }; })
          .sort(function (a, b) { return b.v - a.v; });
        var map = {};
        list.forEach(function (x, i) { map[x.id] = i + 1; });
        rank2[k] = map;
      });
      MODELS.forEach(function (m) {
        var r = scoreModel(m, st, relaxOpts, { best: best2, rank: rank2 });
        if (!r.blocked) scored.push({ model: m, score: r.score - 10, reasons: r.reasons, cautions: ['已放宽：' + relaxedCodes.join('、')].concat(r.cautions), cost: r.cost, inTok: r.inTok, outTok: r.outTok, audit: r.audit, overCap: r.overCap, rawInTok: r.rawInTok });
      });
      scored.sort(function (a, b) { return b.score - a.score; });
      var outR = scored.slice(0, n || 4);
      outR.relaxed = true;
      outR.relaxedCodes = relaxedCodes;
      outR.conflicts = conflicts;
      outR.regionDowngraded = regionDowngraded;
      return outR;
    }

    var out = diversify(scored, n || 4);
    out.conflicts = {};
    out.relaxed = false;
    out.regionDowngraded = regionDowngraded;
    return out;
  }

  /* 结果去同质化：
     如果 Top-N 全是同一家（GPT-5.5 + GPT-5.5 Pro + GPT-5.5 Codex），
     对用户等于只给了一个选择。改成：同厂商最多留 2 个，
     剩下的位置留给分数接近但来自其他厂商的模型，让用户看到真正不同的选项。
     被换上来的模型会标注「同价位替代」。 */
  function diversify(scored, n) {
    n = n || 4;
    var picked = [], rest = [];
    var byVendor = {};
    scored.forEach(function (r) {
      var v = r.model.vendor || '';
      var c = byVendor[v] || 0;
      if (c < 2 && picked.length < n) { byVendor[v] = c + 1; picked.push(r); }
      else rest.push(r);
    });
    // 位置不够时，用剩余的高分模型补齐
    var i = 0;
    while (picked.length < n && i < rest.length) { picked.push(rest[i]); i++; }
    // 标注被换上来的模型
    picked.forEach(function (r) {
      if (picked.indexOf(r) >= 0 && r.diversified) r.reasons = r.reasons;
    });
    return picked;
  }

  function coreDim(st) {
    var best = null, bw = -1;
    DIMS.forEach(function (k) { if ((st.dims[k] || 0) > bw) { bw = st.dims[k]; best = k; } });
    return best;
  }

  function pickRoute(recs, key, st, o) {
    var top = recs[0];
    if (!top) return null;
    var kd = coreDim(st || { dims: {} });
    var topCore = kd ? (top.model.dims[kd] || 0) : 0;
    var budget = (o && o.budget) || 'mid';
    var baseSlack = budget === 'free' ? 3 : (budget === 'low' ? 2 : 1.2);
    function capable(r, slack) {
      if (!kd) return true;
      return (r.model.dims[kd] || 0) >= Math.max(5.8, topCore - (slack === undefined ? baseSlack : slack));
    }
    if (key === 'save') {
      var cands = recs.filter(function (r) { return r.score >= top.score - 10 && r.model.tier <= 3 && capable(r); });
      if (!cands.length) cands = recs.filter(function (r) { return r.score >= top.score - 12 && capable(r, baseSlack + 0.6); });
      if (!cands.length) cands = [top];
      return cands.sort(function (a, b) { return a.cost - b.cost || b.score - a.score; })[0];
    }
    if (key === 'fast') {
      var c2 = recs.filter(function (r) { return r.score >= top.score - 8 && capable(r, baseSlack - 0.4); });
      if (!c2.length) c2 = recs.filter(function (r) { return r.score >= top.score - 8; });
      if (!c2.length) c2 = [top];
      return c2.sort(function (a, b) { return b.model.speed - a.model.speed || b.score - a.score; })[0];
    }
    return top;
  }

  function fileBlock(files) {
    var list = files.map(function (f, i) { return (i + 1) + '. ' + f.name + '（' + f.brief + '）'; }).join('\n');
    return '\n\n【附件】我会在对话中上传以下文件：\n' + list +
      '\n请先确认能读取附件，再基于附件回答；如果读不到，请直接说明，不要凭空推测。';
  }

  function makeAttachSubtask(files, problem, o) {
    var list = files.map(function (f, i) { return (i + 1) + '. ' + f.name + '（' + f.brief + '）'; }).join('\n');
    var prompt = '【角色】你是一名严谨的文档分析师，习惯先确认「读到了什么」，再回答问题，从不假装看过没读到的内容。\n' +
      '【附件】\n' + list + '\n' +
      '【我的问题】\n' + (problem || '请先分析这些附件本身，找出最关键的信息与问题。') + '\n' +
      '【任务】\n' +
      '1) 先用 3 句话说明你实际读到了什么：文件类型、篇幅/页数、结构（有几章/几表/几列）；读不到就直说；\n' +
      '2) 用 5 条要点概括附件内容，每条不超过 40 字；\n' +
      '3) 找出与我的问题最相关的 3 处，引用原句或标明页码/章节/单元格位置；\n' +
      '4) 指出附件里缺失、矛盾或无法确认的信息，并说明它会如何影响结论。\n' +
      '【约束】只依据附件内容回答；附件没写的，写「附件未提及」，不要编造页码、条款号、数据或引用；看不清的地方标注「待确认」。\n' +
      '【输出格式】按「我读到了什么 / 5 条要点 / 与问题最相关的 3 处 / 缺失与矛盾」四节输出，总字数不超过 800 字。';
    return {
      id: 'attach-read', title: '读取并理解附件', goal: '先确认模型真的读到了附件，再让它基于附件回答',
      dims: { longctx: 4, vision: o.requireVision ? 4 : 1, reasoning: 2, chinese: 1 },
      need: { ctx: o.requireCtx || 32000, vision: !!o.requireVision },
      mode: ['上传文件'].concat(o.requireVision ? ['视觉输入'] : []),
      advice: '先让它复述附件结构；如果说读不到，换支持该格式的模型，或先把文件转成 PDF / 图片再试。',
      prompt: prompt, _attach: true
    };
  }

  function buildPlan(problem, opts) {
    opts = opts || {};
    var files = opts.files || [];
    var fileChars = 0, filePages = 0, fileVision = false, filePreview = '';
    files.forEach(function (f) {
      fileChars += (f.chars || 0) + (f.visionTokens ? Math.round(f.visionTokens * 1.2) : 0);
      filePages += f.pages || 0;
      if (f.needsVision) fileVision = true;
      if (f.text) filePreview += f.text.slice(0, 1200) + '\n';
    });
    var probe = problem + ' ' + (problem || '');
    if (filePreview) probe += ' ' + filePreview.slice(0, 2600);
    var dec = decompose(probe, opts);
    var approxChars = fileChars || (filePages * 2500);
    var o = {
      budget: opts.budget || 'mid', time: opts.time || 'normal', tokens: opts.tokens || 'normal',
      lang: opts.lang || 'zh', region: opts.region || 'any', local: !!opts.local,
      domainId: opts.domainId,
      requireCtx: Math.max(opts.requireCtx || 0, Math.min(200000, approxChars ? Math.round(approxChars * 1.3) : 0)),
      requireVision: !!opts.requireVision || fileVision, requireAudio: !!opts.requireAudio, requireVideo: !!opts.requireVideo,
      allowRelax: !!opts.allowRelax
    };
    var constrained = (o.budget === 'free' || o.budget === 'low' || o.tokens === 'scarce');
    var routeKey = constrained ? 'save' : (o.time === 'urgent' ? 'fast' : 'quality');
    var domainSubs = selectSubtasks(dec.domain.subtasks || dec.subtasks, problem + ' ' + filePreview.slice(0, 1200), dec.domain.id);
    if (domainSubs.length > 3) domainSubs = domainSubs.slice(0, 3);
    var items = domainSubs.slice();
    if (files.length) items.unshift(makeAttachSubtask(files, problem, o));
    if (items.length > 4) items = items.slice(0, 4);
    var subs = items.map(function (st) {
      // 按问题内容微调这一步的维度权重：同领域中不同问题得到不同的排序
      var stDims = adjustDimsByText(st.dims, problem);
      var st2 = {};
      Object.keys(st).forEach(function (k) { st2[k] = st[k]; });
      st2.dims = stDims;
      st = st2;
      var recs = recommend(st, o, 5, !!o.allowRelax);
      var prompt = String(st.prompt || '').replace(/\{\{problem\}\}/g, problem || '（这里粘贴你的具体问题）');
      if (!/\{\{problem\}\}/.test(st.prompt || '') && (st.prompt || '').indexOf(problem) < 0 && !st._attach) {
        prompt = '【我的问题】\n' + problem + '\n\n' + prompt;
      }
      if (files.length && !st._attach) prompt += fileBlock(files);
      return {
        id: st.id, title: st.title, goal: st.goal, dims: st.dims, need: st.need,
        mode: st.mode || [], advice: st.advice || '', prompt: prompt, recs: recs, best: recs[0],
        save: recs.length ? pickRoute(recs, 'save', st, o) : null,
        fast: recs.length ? pickRoute(recs, 'fast', st, o) : null,
        conflicts: recs.conflicts || {},
        regionDowngraded: recs.regionDowngraded || 0,
        relaxed: !!recs.relaxed,
        relaxedCodes: recs.relaxedCodes || []
      };
    });

    var conflictMap = {};
    var relaxed = false;
    var regionDowngraded = 0;
    var relaxedCodes = [];
    subs.forEach(function (s) {
      Object.keys(s.conflicts || {}).forEach(function (k) {
        conflictMap[k] = (conflictMap[k] || 0) + s.conflicts[k];
      });
      if (s.regionDowngraded) regionDowngraded = Math.max(regionDowngraded, s.regionDowngraded);
      if (s.relaxed) relaxed = true;
      if (s.relaxedCodes) s.relaxedCodes.forEach(function (c) { if (relaxedCodes.indexOf(c) < 0) relaxedCodes.push(c); });
    });

    var routes = {
      quality: { name: '质量优先', desc: '每一步都用当前最强，适合结果价值高、可反复返工的场景', picks: subs.map(function (s) { return s.best; }) },
      save: { name: '省钱优先', desc: '在能力不明显掉档的前提下选最便宜，适合 token 预算紧、任务可接受 90 分', picks: subs.map(function (s) { return s.save; }) },
      fast: { name: '速度优先', desc: '在能力够用的前提下选最快，适合赶时间、需要多轮交互', picks: subs.map(function (s) { return s.fast; }) }
    };
    Object.keys(routes).forEach(function (k) {
      routes[k].total = routes[k].picks.reduce(function (a, r) { return a + (r ? r.cost : 0); }, 0);
    });

    return {
      problem: problem, domain: dec.domain, secondary: dec.secondary, subtasks: subs,
      routes: routes, routeKey: routeKey, opts: o,
      totalCost: routes[routeKey].total, files: files,
      constraintConflicts: conflictMap, relaxed: relaxed, relaxedCodes: relaxedCodes,
      regionDowngraded: regionDowngraded,
      notes: buildNotes(subs, o, routeKey, files)
    };
  }

  function buildNotes(subs, o, routeKey, files) {
    var notes = [];
    if (files && files.length) {
      notes.push('附件只在这台设备上解析，没有上传到任何服务器；请把原文件拖进你选定模型的对话框，提示词里已写好附件说明。');
      if (files.some(function (f) { return f.needsVision; })) {
        notes.push('含图片 / 扫描件：推荐已按「需要视觉」筛选，表格里的数字仍建议人工复核。');
      }
    }
    if (o.time === 'urgent' && o.tokens === 'scarce') {
      notes.push('时间紧又缺 token：优先用「快模型 + 短输出」，把提示词写死输出长度，避免模型长篇大论。');
    } else if (o.time === 'urgent') {
      notes.push('时间紧：选速度优先路线，必要时把长任务拆成两次并发调用，而不是等一个大模型慢慢想。');
    } else if (o.budget === 'free') {
      notes.push('零预算：先用免费模型跑通结构，关键一步再花几毛钱升级，是最省的做法。');
    } else if (o.tokens === 'scarce') {
      notes.push('token 紧：把「资料」换成摘要再喂，用缓存命中价，关闭不必要的深度思考。');
    } else if (o.time === 'relaxed') {
      notes.push('时间充裕：先用便宜模型出初稿，再用旗舰模型精修关键段落，总成本通常低于全程旗舰。');
    }
    var vendors = {};
    subs.forEach(function (s) { if (s.best) vendors[s.best.model.vendor] = 1; });
    if (Object.keys(vendors).length >= 3) {
      notes.push('当前方案跨了 3 家以上厂商：如果追求稳定，可以合并到 1-2 家，减少账号与合规成本。');
    }
    return notes;
  }

  function strategyText(plan, key) {
    var r = plan.routes[key || plan.routeKey];
    var parts = [];
    parts.push('已拆成 ' + plan.subtasks.length + ' 步，采用「' + r.name + '」路线，单次执行预计 ¥' + fmt(r.total, 3) + '。');
    plan.subtasks.forEach(function (s, i) {
      var pick = r.picks[i];
      if (pick) parts.push('第 ' + (i + 1) + ' 步「' + s.title + '」交给 ' + pick.model.name + '（' + tierLabel(pick.model.tier) + '）。');
    });
    return parts.join('');
  }

  window.MPEngine = {
    decompose: decompose, recommend: recommend, buildPlan: buildPlan, strategyText: strategyText,
    estimateCost: estimateCost, tierLabel: tierLabel, dimLabel: dimLabel, matchDomain: matchDomain,
    fmt: fmt, blend: blend, DIMS: DIMS
  };
})();
