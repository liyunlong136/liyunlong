/* 场景解决方案：不是推荐一个模型，而是给一套能落地的组合与算账。
   fit 字段是声明式约束：matchSolutions 读它来判断「你的描述是否满足这套方案的前提」，
   不满足就排除而不是硬推，避免「我说要私有化，它给我一套云端 API」。 */
window.MP_SOLUTIONS = [
  {
    id: 'longdoc', title: '长文档解析：50 页 PDF 读懂并回答', icon: '▤',
    keywords: ['长文档', 'PDF', '解析', '总结', '合同', '报告', '论文', '50页', '几百页', '整本书', '资料', '长文', '读一下'],
    pain: '材料太长，模型读不完；整篇塞进去又贵又容易漏细节。',
    level: 'L2–L3',
    fit: { need: ['longctx'], notNeed: ['vision'], ctx: 50000, tier: [2, 3, 4, 5], budget: 'any', modality: 'text' },
    stack: [
      { role: '主模型', model: 'kimi-k3', note: '1M 上下文，先整篇读一遍再总结；适合一次性任务' },
      { role: '省钱替代', model: 'deepseek-flash', note: '10 万字以内足够，价格约为主模型的 1/5' },
      { role: '配套', name: 'Qdrant / pgvector', note: '要反复问同一批资料，先分块入库，比每次塞全文便宜' },
      { role: '兜底', model: 'glm-ocr', note: '扫描件先 OCR，再走上面的流程' }
    ],
    why: '一次读完适合「只问一次」；要反复问，就应该分块 + 向量库，把长上下文留给真正需要的步骤。',
    steps: ['先判断是文字版还是扫描版', '文字版分块并生成 200 字摘要', '首轮用便宜模型读摘要，关键章节再回原文'],
    sample: { inTok: 60000, outTok: 2000, calls: 1 },
    tip: '整篇塞给旗舰一次约几块钱；分块 + 便宜模型通常能压到几毛，但摘要会损失细节，合同/法律场景要保留原文引用。'
  },
  {
    id: 'translate', title: '翻译与本地化：便宜且术语一致', icon: '文',
    keywords: ['翻译', '中译英', '英译中', '本地化', '字幕', '术语', '多语言', '出海', '译文'],
    pain: '整篇翻译贵、术语前后不一致，机翻味重。',
    level: 'L2–L3',
    fit: { need: ['chinese'], notNeed: [], ctx: 20000, tier: [2, 3, 4, 5], budget: 'any', modality: 'text' },
    stack: [
      { role: '主模型', model: 'qwen3.8-max', note: '中文语感最好，适合对可读性要求高的稿子' },
      { role: '批量替代', model: 'deepseek-flash', note: '长文批量翻译便宜，适合初翻' },
      { role: '术语表', name: 'CSV 术语库', note: '把品牌名、产品名、禁用词做成表，每次随提示词一起给' },
      { role: '校对', model: 'glm-5.3', note: '关键段落用强模型做二次校对' }
    ],
    why: '翻译的质量上限由术语和上下文决定，不是由模型价格决定。先建术语表，再用便宜模型批量初翻，最后只校对关键段。',
    steps: ['先抽 20 个高频术语确认译法', '用便宜模型整篇初翻', '只让强模型校对标题、法务和品牌相关段落'],
    sample: { inTok: 20000, outTok: 20000, calls: 1 },
    tip: '不要一次翻 100 页：按章节切，每段带上前一段的译文，术语一致性会好很多。'
  },
  {
    id: 'support', title: '客服与知识库：10 万次/天也能扛', icon: '☎',
    keywords: ['客服', '问答', '知识库', '工单', '售后', 'FAQ', '机器人', '坐席', '每天10万次'],
    pain: '用旗舰模型跑客服，账单扛不住；用太小又答不准。',
    level: 'L1–L2',
    fit: { need: [], notNeed: [], ctx: 4000, tier: [1, 2, 3], budget: 'any', modality: 'text', highVolume: true },
    stack: [
      { role: '主模型', model: 'glm-5.3-flash', note: '中文口语自然，价格低，适合高频回复' },
      { role: '更省', model: 'doubao-seed-2.1-lite', note: '支持音频，语音客服可以省掉 ASR' },
      { role: '知识库', name: 'pgvector + Rerank', note: '先检索再回答，减少胡编' },
      { role: '升级', model: 'doubao-seed-2.1-pro', note: '遇到投诉/退款等高风险工单再升级' }
    ],
    why: '90% 的客服问题都是重复的，L2 足够；真正需要旗舰的是少数高风险工单。按「先小后大」路由，账单能降一个数量级。',
    steps: ['把 FAQ 和工单做成向量库', '小模型先答，置信度低再升级', '每天抽 50 条人工复核'],
    sample: { inTok: 1200, outTok: 300, calls: 100000 },
    tip: '客服场景最该先做的是「转人工规则」，而不是换更贵的模型。'
  },
  {
    id: 'coding', title: '代码开发：日常 L3，关键 PR 再上 L5', icon: '⌘',
    keywords: ['代码', '编程', '写代码', '重构', 'bug', '迁移', '测试', '代码审查', 'PR', '仓库', '老项目', '上线', '部署', '脚本'],
    pain: '全程用旗舰写代码太贵，用便宜模型又怕改坏。',
    level: 'L3–L5',
    fit: { need: ['coding'], notNeed: [], ctx: 30000, tier: [2, 3, 4, 5], budget: 'any', modality: 'text' },
    stack: [
      { role: '日常主力', model: 'glm-5.3', note: '代码与 Agent 强，价格只有 L5 的 1/4' },
      { role: '补全', model: 'qwen3.8-coder', note: 'IDE 里做补全和单测，按量便宜' },
      { role: '关键审查', model: 'claude-sonnet-4.6', note: '大 PR、架构改动、疑难 bug 再上' },
      { role: '配套', name: 'CI + 单测', note: '让模型跑测试，而不是只给 diff' }
    ],
    why: '写代码的瓶颈是上下文和验证，不是模型等级。日常用 L3 跑通，关键节点用 L5 复核，比全程旗舰省 70% 以上。',
    steps: ['先让模型读仓库结构和相关测试', '小步改 + 每步跑测试', '合并前用强模型做一次审查'],
    sample: { inTok: 30000, outTok: 4000, calls: 20 },
    tip: '不要一次让它改 20 个文件；按「一个可回滚的 PR」为单位，失败成本最低。'
  },
  {
    id: 'ocr', title: '发票/扫描件：先 OCR，再让模型算', icon: '▦',
    keywords: ['发票', 'OCR', '扫描', '扫描件', '票据', '表格', '识别', '录入', 'Excel', '金额'],
    pain: '直接让通用模型看图，数字经常读错；人工录入又慢。',
    level: 'L2',
    fit: { need: ['vision'], notNeed: [], ctx: 8000, tier: [1, 2, 3], budget: 'any', modality: 'image' },
    stack: [
      { role: 'OCR', model: 'glm-ocr', note: '专门的版面/表格识别，按页计价很便宜' },
      { role: '结构化', model: 'glm-5v-turbo', note: '把 OCR 结果转成字段和表格' },
      { role: '校验', name: '规则 + 抽样', note: '金额、税号做正则校验，异常件转人工' }
    ],
    why: 'OCR 和推理分开做，比「一个通用大模型全包」准得多，也便宜得多。通用模型负责理解和补全，不负责认字。',
    steps: ['先用 OCR 出文字和表格', '用视觉模型转 JSON 字段', '规则校验金额/税号，异常转人工'],
    sample: { inTok: 3000, outTok: 500, calls: 1000 },
    tip: '发票金额必须做二次校验；任何模型都可能把 8 看成 3。'
  },
  {
    id: 'content', title: '内容生产：批量用 L2，爆款候选再精修', icon: '✎',
    keywords: ['小红书', '公众号', '短视频', '文案', '脚本', '种草', '标题', '内容'],
    pain: '每天要出几十条，旗舰模型成本高；便宜模型写出来又像模板。',
    level: 'L2–L3',
    fit: { need: ['writing', 'chinese'], notNeed: [], ctx: 4000, tier: [1, 2, 3, 4, 5], budget: 'any', modality: 'text', highVolume: true },
    stack: [
      { role: '批量初稿', model: 'deepseek-flash', note: '便宜、中文顺，适合一天几十条' },
      { role: '精修', model: 'doubao-seed-2.1-pro', note: '口语感和平台语感更好' },
      { role: '选题', model: 'qwen3.8-max', note: '需要观点和结构时再上' },
      { role: '人工', name: '真实素材', note: '图片、经历、数据必须来自真人，否则一眼假' }
    ],
    why: '内容的核心是选题和真实素材，模型只负责把素材写顺。批量用便宜模型，挑出有潜力的再让强模型精修。',
    steps: ['先定人设和 3 个真实细节', '批量出 10 条初稿', '挑 2 条用强模型改开头和结尾'],
    sample: { inTok: 1500, outTok: 800, calls: 50 },
    tip: '不要用「爆款」「绝绝子」这类词；平台用户对广告感非常敏感。'
  },
  {
    id: 'data', title: '数据分析：让模型写代码，不要心算', icon: '▤',
    keywords: ['数据', 'Excel', '报表', '指标', '分析', 'SQL', '可视化', '统计'],
    pain: '模型直接「心算」数字经常错；让它写 SQL 又怕跑不动。',
    level: 'L3',
    fit: { need: ['coding', 'math'], notNeed: [], ctx: 16000, tier: [2, 3, 4, 5], budget: 'any', modality: 'text' },
    stack: [
      { role: '主模型', model: 'deepseek-v4-pro', note: '推理强、价格低，适合写 SQL 和 Python' },
      { role: '执行', name: 'Python / SQL 沙箱', note: '让模型写代码、代码算数，模型只解释结果' },
      { role: '取数', model: 'qwen3.7-plus', note: '日常取数和口径解释够用' }
    ],
    why: '数据分析的关键是「可复现」：模型写代码，代码跑数据，模型再解释。不要让模型直接报数字。',
    steps: ['先让模型确认字段和口径', '让它写 SQL/Python 并解释每一步', '结果做交叉校验再下结论'],
    sample: { inTok: 8000, outTok: 2000, calls: 5 },
    tip: '所有图表结论都要标「数据截止时间」和「口径」，否则很容易误导。'
  },
  {
    id: 'private', title: '私有化部署：数据不出内网', icon: '⬡',
    keywords: ['私有化', '内网', '合规', '数据不出境', '本地部署', '开源', '等保', '金融', '不出内网', '知识库'],
    pain: '数据不能出内网，但开源模型能力又怕不够用。',
    level: 'L2–L3',
    fit: { need: [], notNeed: [], ctx: 8000, tier: [1, 2, 3, 4], budget: 'any', modality: 'text', local: true },
    stack: [
      { role: '主模型', model: 'llama-4.5-scout', note: '权重开放、上下文长，可私有化' },
      { role: '轻量', model: 'phi-5', note: '单卡可跑，适合分类/抽取等边缘任务' },
      { role: '推理框架', name: 'vLLM / SGLang', note: '吞吐和并发比裸跑高很多' },
      { role: '知识库', name: 'Qdrant / Milvus', note: '内网 RAG，数据不出域' }
    ],
    why: '私有化的关键不是模型多大，而是「任务拆小 + 推理框架 + 知识库」。分类、抽取用 7B–14B 就够，复杂任务再上更大的开源模型。',
    steps: ['先盘点哪些任务必须内网', '小任务用小模型，复杂任务单独路由', '用 vLLM 压测并发和延迟'],
    sample: { inTok: 4000, outTok: 1000, calls: 1000 },
    tip: '私有化的隐性成本在 GPU 运维和安全加固，不只是模型权重。'
  },
  {
    id: 'study', title: '学习与考试：免费模型打底，难点再付费', icon: '◐',
    keywords: ['学习', '考试', '备考', '辅导', '讲解', '错题', '数学', '英语'],
    pain: '学生预算有限，但需要长期、大量的讲解和练习。',
    level: 'L1–L3',
    fit: { need: ['math'], notNeed: [], ctx: 4000, tier: [1, 2, 3, 4, 5], budget: 'any', modality: 'text', budgetFriendly: true },
    stack: [
      { role: '免费打底', model: 'glm-4.7-flash', note: '零成本，概念讲解和练习够用' },
      { role: '数学', model: 'spark-x1', note: '数学推理和批改更强' },
      { role: '英语', model: 'qwen3.7-plus', note: '口语陪练和改写' }
    ],
    why: '学习场景 80% 是重复讲解和练习，免费模型足够；只在压轴题、作文批改上升级。',
    steps: ['先用免费模型讲概念', '用强模型只批改错题', '每周做一次错题复盘'],
    sample: { inTok: 2000, outTok: 1500, calls: 20 },
    tip: '让模型先问你哪里不懂，再讲；比直接长篇讲解有效。'
  },
  {
    id: 'agent', title: '自动化 Agent：先跑通，再谈智能', icon: '⚙',
    keywords: ['Agent', '自动化', '工作流', 'MCP', '工具调用', '爬虫', '定时任务', '机器人'],
    pain: '一上来就做全自动，结果工具调不通、错误滚雪球。',
    level: 'L3',
    fit: { need: ['agent'], notNeed: [], ctx: 12000, tier: [2, 3, 4, 5], budget: 'any', modality: 'text' },
    stack: [
      { role: '主模型', model: 'glm-5.3', note: '工具调用稳，长程任务不容易跑偏' },
      { role: '执行层', model: 'doubao-seed-evolving', note: '多步任务和工具编排' },
      { role: '协议', name: 'MCP / Function Calling', note: '把工具描述写清楚，比换模型更有效' },
      { role: '兜底', name: '人工确认节点', note: '高风险动作必须人工点确认' }
    ],
    why: 'Agent 的瓶颈是工具设计和错误恢复，不是模型智商。先把 3 个工具跑稳，再扩到 10 个。',
    steps: ['先做单步工具调用', '加失败重试和人工确认', '再串多步工作流'],
    sample: { inTok: 6000, outTok: 1000, calls: 200 },
    tip: '任何会花钱、会发消息、会删数据的动作，都要加人工确认。'
  }
];
