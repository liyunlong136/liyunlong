/* 任务大厅：用户不需要知道模型名，只需要选一个任务。 */
window.MP_TASKS = [
  {
    id: 'xhs', icon: '📝', title: '写 10 条小红书文案',
    desc: '有产品、有卖点，但不知道怎么写才像真人分享。',
    prompt: '我要给一款便携咖啡机写 10 条小红书文案，目标人群是通勤上班族，预算不高，要求像真实用户分享，不要广告腔。',
    level: 'L3', model: 'doubao-seed-2.1-turbo', budget: 'low', time: 'normal', tokens: 'normal',
    sample: { inTok: 800, outTok: 1200, calls: 10 }, compare: 'gpt-5.5',
    why: [
      '小红书的核心是「平台语感 + 真实细节」，豆包对中文口语和种草体最熟。',
      'L3 主力档足够，10 条文案总成本约几毛钱；换成 L5 会贵好几倍，但文案未必更好。',
      '先用 L3 批量出稿，挑出 2 条再让 L4 精修开头，比全程旗舰更划算。'
    ]
  },
  {
    id: 'finance', icon: '📚', title: '解析 50 页财报',
    desc: '整份财报读不完，想知道哪三张表最该看、风险在哪。',
    prompt: '帮我读完这份 50 页的上市公司财报，提炼营收、利润、现金流三个核心指标，指出 3 个风险点，并给出 5 个追问。',
    level: 'L4', model: 'kimi-k3.1-pro', budget: 'high', time: 'normal', tokens: 'ample',
    sample: { inTok: 80000, outTok: 3000, calls: 1 }, compare: 'gpt-5.5',
    why: [
      '财报是典型的「长上下文 + 严谨引用」任务，Kimi 的 1M 上下文可以一次读完。',
      'L5 也能做，但价格是 Kimi 的数倍；财报的关键是读全，不是跑分。',
      '要求它标页码和原文，能显著降低编造数字的概率。'
    ]
  },
  {
    id: 'bug', icon: '🐞', title: '修一个线上 bug',
    desc: '有报错栈和日志，但定位不到根因，今天就要修。',
    prompt: '我的 Python 服务在高峰期偶尔返回 502，日志里有 TimeoutError 和连接池耗尽，今天必须修好。',
    level: 'L4', model: 'glm-5.3', budget: 'mid', time: 'urgent', tokens: 'normal',
    sample: { inTok: 12000, outTok: 2500, calls: 3 }, compare: 'claude-opus-4.6',
    why: [
      '修 bug 需要读代码、读日志、给可回滚补丁，GLM-5.3 的工程能力在 L3–L4 里最强。',
      '先用 L3 跑 2–3 轮，把范围缩小；关键补丁再让 L5 复核，比一上来就上旗舰省很多。',
      '把完整报错栈和相关文件一起给，效果比只贴一行错误好一倍。'
    ]
  },
  {
    id: 'translate', icon: '🌐', title: '把 50 页 PDF 翻成中文',
    desc: '整篇翻译，术语不能乱，预算越低越好。',
    prompt: '我想把一份 50 页的英文产品手册翻译成中文，术语要统一，预算越低越好，最后给我一份术语表。',
    level: 'L2', model: 'deepseek-flash', budget: 'low', time: 'normal', tokens: 'normal',
    sample: { inTok: 20000, outTok: 20000, calls: 1 }, compare: 'gpt-5.5',
    why: [
      '翻译的瓶颈是术语一致性，不是模型智商；L2 的 DeepSeek Flash 中文已经够顺。',
      '50 页整篇约几毛钱；用 L5 翻同样内容要几十块，差异主要在极少数文学性表达。',
      '先建 20 个术语表，再分段翻，最后只让 L3 校对标题和法务段落。'
    ]
  },
  {
    id: 'competitor', icon: '⚔', title: '做一份竞品分析',
    desc: '老板要对比 3 个竞品，找出我们能打的空位。',
    prompt: '帮我分析 3 个直接竞品，从功能、定价、渠道、用户心智四个面做对比，找出 2 个我们可以切入的空位。',
    level: 'L4', model: 'qwen3.8-max', budget: 'mid', time: 'normal', tokens: 'normal',
    sample: { inTok: 6000, outTok: 3000, calls: 2 }, compare: 'gpt-5.5',
    why: [
      '竞品分析需要中文语感和商业常识，Qwen Max 在这两项上是国产第一梯队。',
      '关键不是让模型编数据，而是让它给「对手守不住的地方」；L4 足够。',
      '把已知的定价、渠道信息一起给它，并要求不确定的标「待核实」。'
    ]
  },
  {
    id: 'support', icon: '☎', title: '做客服 FAQ 机器人',
    desc: '每天几万次重复问题，想用最便宜的方式回答。',
    prompt: '我们有 200 条产品 FAQ，想做一个客服机器人，每天大约 3 万次问答，回答要短、不能乱承诺，预算尽量低。',
    level: 'L2', model: 'glm-5.3-flash', budget: 'low', time: 'normal', tokens: 'scarce',
    sample: { inTok: 1200, outTok: 300, calls: 30000 }, compare: 'gpt-5.5',
    why: [
      '90% 的客服问题是重复的，L2 的 GLM-5.3-Flash 完全够用，价格只有旗舰的几十分之一。',
      '真正要花钱的是「答不准导致转人工」，所以要配 RAG 和置信度路由。',
      '每天 3 万次，L2 月成本约几百元；L5 会到十万元级。'
    ]
  },
  {
    id: 'invoice', icon: '🧾', title: '把发票录成 Excel',
    desc: '一堆积压的发票和扫描件，要字段化、能核对。',
    prompt: '我有 300 张发票扫描件，想提取发票号、金额、税号、开票日期，做成 Excel，金额必须能核对。',
    level: 'L2', model: 'glm-ocr', budget: 'low', time: 'normal', tokens: 'normal',
    sample: { inTok: 3000, outTok: 500, calls: 300 }, compare: 'gpt-5.5',
    why: [
      '认字和推理要分开：GLM-OCR 专门做版面/表格识别，比通用模型准且便宜。',
      '通用视觉模型容易把 8 看成 3；金额、税号必须加正则校验和人工抽检。',
      'OCR + 规则校验的组合，成本只有通用 L5 的几十分之一。'
    ]
  },
  {
    id: 'interview', icon: '🎤', title: '模拟一次面试',
    desc: '下周面试，想被真实追问，而不是背答案。',
    prompt: '我下周要面试产品经理，帮我模拟一次面试，会追问细节，最后给评分和改写示范。',
    level: 'L3', model: 'qwen3.7-plus', budget: 'low', time: 'relaxed', tokens: 'normal',
    sample: { inTok: 2000, outTok: 1500, calls: 10 }, compare: 'gpt-5.5',
    why: [
      '模拟面试的关键是「会追问」，不是模型多大；L3 的 Qwen Plus 足够。',
      '要求它一次只问一个问题、根据回答追问两层，比一次列 20 道题有效。',
      '最后让它给评分表和改写示范，你才知道差在哪。'
    ]
  },
  {
    id: 'excel', icon: '📊', title: '分析一份 Excel 数据',
    desc: '有一张销售表，想知道趋势、异常和下一步。',
    prompt: '我有一份 12 个月的销售数据，帮我检查缺失值和异常值，找出 3 个趋势和 2 个异常，并给出下一步验证建议。',
    level: 'L4', model: 'deepseek-v4-pro', budget: 'low', time: 'normal', tokens: 'normal',
    sample: { inTok: 8000, outTok: 2000, calls: 2 }, compare: 'gpt-5.5',
    why: [
      '数据分析的关键是「让模型写代码算」，不是让模型心算；DeepSeek V4 Pro 写 SQL/Python 又便宜又好。',
      'L3 足够处理常规报表；真正难的是口径和异常解释，不是模型等级。',
      '要求它先确认字段和口径，再下结论，能减少一半的误读。'
    ]
  },
  {
    id: 'teach', icon: '🧑‍🏫', title: '讲懂一个复杂概念',
    desc: '看书看不懂，想要一个能听懂的讲解。',
    prompt: '用费曼学习法给我讲懂「Transformer 的注意力机制」，我是产品经理，数学基础一般。',
    level: 'L1', model: 'glm-4.7-flash', budget: 'free', time: 'relaxed', tokens: 'normal',
    sample: { inTok: 1500, outTok: 1500, calls: 5 }, compare: 'gpt-5.5',
    why: [
      '概念讲解不需要顶级模型，L1 免费档就能讲清楚，关键在提示词让它用类比和反例。',
      '先让它用生活类比，再给定义，最后出 3 道题；比直接读教科书有效。',
      '如果讲到一半听不懂，让它换一个类比，而不是换更贵的模型。'
    ]
  },

  /* ---- 长文档类（12-16 补）----
     依据：OpenRouter 真实花费分布里 Information（长文档类）占 13.2%，
     是第三大需求类别，但站内原来只有「翻译 PDF」一个沾边的模板。
     下面的模型选择都对照了站内真实数据（ctx / 价格 / longctx 分），
     见 04-文档/十维评分校准报告.md 与 datasets/datasets/dims-calibration.json。 */
  {
    id: 'paper-review', icon: '📚', title: '读论文并写综述',
    desc: '几十篇论文要读，找出共识、分歧和还没解决的问题。',
    prompt: '我有 30 篇同一方向的论文（PDF，每篇 20 页左右），要读出这个领域现在公认的结论、彼此矛盾的地方、以及还没人解决的问题，最后写成一篇 2000 字的综述。',
    level: 'L4', model: 'gemini-3.5-flash', budget: 'low', time: 'relaxed', tokens: 'ample',
    sample: { inTok: 180000, outTok: 8000, calls: 6 }, compare: 'kimi-k3.1-pro',
    why: [
      '读论文的核心是「跨文档找分歧」，不是单篇理解 —— 30 篇合计近 200 万 token，必须用 1M 上下文一次装下。',
      'Gemini 3.5 Flash 是 1M 上下文里价格最低的一档（¥3.5/21），30 篇读完约几块钱。',
      'Kimi K3.1 Pro 是 L5 旗舰、¥13/68，单次成本约十倍；只在「综述结论要写得能直接投稿」时才值得。',
      '让它先输出「结论矩阵」再写综述，能避免把 30 篇复述一遍。'
    ]
  },
  {
    id: 'contract-review', icon: '⚖️', title: '审合同挑风险条款',
    desc: '几十页合同，找出对我方不利的地方和缺失的保护。',
    prompt: '我是一份 40 页的 SaaS 服务协议（PDF），帮我逐条找出对我方（乙方/采购方）不利的条款、缺失的保护条款，以及续约和退出机制的风险，每条给出原文引用和建议改法。',
    level: 'L4', model: 'deepseek-v4.1-flash', budget: 'low', time: 'normal', tokens: 'normal',
    sample: { inTok: 60000, outTok: 6000, calls: 4 }, compare: 'claude-opus-5.5',
    why: [
      '合同审阅要的是「逐条读 + 引用原文」，DeepSeek V4.1 Flash 有 1M 上下文且只要 ¥0.36/3.41，全文读完不到一块钱。',
      '最容易漏的是「没写」而不是「写错」—— 要求它先输出条款清单再逐条评估，否则会漏掉缺失的保护。',
      'Claude Opus 5.5（¥28.4/142）在法律措辞理解上更强，但成本是前者的 80 倍；',
      '正确用法是「便宜模型全量扫 → 挑出 10 条高风险 → 旗舰只复核这 10 条」。',
      '合同结论涉及法律责任，最终一定要人工过一遍，不能直接采信。'
    ]
  },
  {
    id: 'docs-compare', icon: '🔍', title: '对比多份资料找冲突',
    desc: '产品文档、技术方案、会议纪要之间说法不一致。',
    prompt: '我有同一产品的 5 份材料：需求文档、技术方案、3 次会议纪要、还有一份已上线的帮助文档。帮我找出它们之间互相矛盾或已经过时的说法，列成一张「冲突对照表」，标出哪份是最新的。',
    level: 'L4', model: 'gpt-6-luna', budget: 'low', time: 'normal', tokens: 'normal',
    sample: { inTok: 45000, outTok: 5000, calls: 3 }, compare: 'gpt-6.2-sol',
    why: [
      '跨文档对比的价值全在「放进同一个上下文里比」—— GPT-6 Luna 是 1M 上下文，¥0.71/3.55，5 份材料一次读完不到五毛。',
      '关键提示词是「先建立时间线，再判断谁更新」—— 不先定时间线，模型会把新旧说法混为一谈。',
      'GPT-6.2 Sol（¥14.2/71）在这种任务上并没有明显优势，没必要一开始就上。',
      '输出用表格而不是段落，冲突条目才不会被淹掉。'
    ]
  },
  {
    id: 'manual-qa', icon: '📖', title: '从手册里挖出 FAQ',
    desc: '产品手册几百页，要变成客服能直接用的问答。',
    prompt: '我有一份 200 页的产品使用手册（PDF），要把它变成 100 条客服问答，覆盖安装、配置、常见报错和计费规则，每条回答要标出对应的手册页码。',
    level: 'L3', model: 'qwen3.8-flash', budget: 'low', time: 'normal', tokens: 'normal',
    sample: { inTok: 120000, outTok: 12000, calls: 8 }, compare: 'gpt-5.5',
    why: [
      '这是典型的「读得全 + 不需要多聪明」任务：Qwen3.8 Flash 是 1M 上下文、¥0.8/2.7，200 页手册读完约两块钱。',
      '要求标页码是关键 —— 没有页码的 FAQ 客服不敢用，模型编起来你根本查不出。',
      '「常见报错」那部分建议单独抽出来让 L3 复核，答案写错会直接变成客诉。',
      '如果手册有大量图片/表格，先用视觉模型抽文字，别指望纯文本模型读版式。'
    ]
  },
  {
    id: 'report-extract', icon: '📊', title: '从年度报告里挖数据',
    desc: '几百页年报，要关键指标和同比变化。',
    prompt: '我有一份 180 页的上市公司年报（PDF），帮我提取这五年的营业收入、净利润、经营性现金流、研发投入四个指标的数值和同比变化，做成表格，并指出哪一年的变化最异常。',
    level: 'L3', model: 'glm-5.3-air', budget: 'low', time: 'normal', tokens: 'normal',
    sample: { inTok: 90000, outTok: 3000, calls: 3 }, compare: 'kimi-k3.1-pro',
    why: [
      '年报提取要的是「定位到正确的表并读准数字」，GLM-5.3-Air 有 1M 上下文、¥0.8/2.8，180 页读完约一块钱。',
      '年报表格是 PDF 难点：数字错一位看不出来，一定要要求「给出页码 + 原文片段」双重核对。',
      '「哪一年最异常」这类判断交给 L3 就够，不必上旗舰。',
      'Kimi K3.1 Pro 适合在你已经确定要重点解读某一年时再调用。'
    ]
  }
];
