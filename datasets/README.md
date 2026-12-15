# ModelPick Datasets

> **内部数据集 · 请勿公开分发**
> 归属仓库：`模选ModelPick/`（站点源码仓）　·　配套站点：<https://myaskmate.com>

这个目录存放**为模选 ModelPick 采集的公开数据集**，用来解决两个问题：

1. **站点现在没有服务器、看不到真实用户情况** → 用同类站点与真实调用量的公开数据反推需求结构
2. **站内 42% 的价格还是「推算价」、227 个模型的十维分基本靠人工估** → 用开源数据集交叉核对

一句话：**这里的每个数字都能追到公开来源，不是一拍脑袋写出来的。**

---

## 目录结构

```
模选ModelPick/datasets/
├── datasets/                 ← 清洗后的成品（直接可用）
│   ├── train-mix.jsonl           训练集：446 条，三任务头
│   ├── prices-merged.json        价格多源交叉核对结果
│   ├── cleaned-demand.json       需求语料（含维度标签）
│   ├── demand-samples.csv        需求语料速览（Excel 可开）
│   └── dataset-summary.json      数据集统计摘要
├── raw/                      ← 原始数据（27 个文件 / 22.9MB，未加工）
├── scripts/                  ← 采集与清洗脚本（7 个，可重跑）
├── docs/
│   ├── 采集报告.md              分析报告：结论 + 踩坑记录
│   └── 数据来源.md              每个源的 URL、许可证、用途
└── LICENSE                   内部使用声明（保留所有权利）
```

> 整个目录**不参与站点构建**（`tools/build-pages.mjs` 不读它），
> 也不会被 Netlify 当成页面发布 —— 纯数据资产，纯粹为了可追溯与可复现。

---

## 核心成品：`datasets/train-mix.jsonl`

**446 条**样本，JSONL 格式（每行一个 JSON），三个任务头共用一份数据集：

| task | 条数 | 输入 | 输出 |
| --- | ---: | --- | --- |
| `need_understanding` | 267 | 用户问题原文 | 命中维度 + 硬约束 + 隐含权重 |
| `recommend_reason` | 55 | 问题 + 约束条件 | 推荐模型 + 理由 + 成本参考 |
| `feedback_classify` | 124 | 反馈文本 | 反馈类型 + 紧急度 |

### 字段说明

**`need_understanding`**

```json
{
  "task": "need_understanding",
  "input": { "problem": "...", "body_excerpt": "..." },
  "output": {
    "focus_dims": ["代码工程", "复杂推理"],
    "hard_constraints": ["要看图/截图/PDF"],
    "implied_weights": { "coding": 8, "reasoning": 8 }
  },
  "source": "github-issues"
}
```

**`recommend_reason`**

```json
{
  "task": "recommend_reason",
  "input": {
    "problem": "我要给一款便携咖啡机写 10 条小红书文案…",
    "constraints": ["预算档：low", "时间档：normal", "token 余量：normal"]
  },
  "output": {
    "model_id": "doubao-seed-2.1-turbo",
    "model_name": "豆包 Seed 2.1 Turbo",
    "vendor": "字节跳动", "tier": 3,
    "price_in_cny_per_m": 3, "price_out_cny_per_m": 15,
    "price_conf": "official",
    "focus_dims": ["写作表达", "性价比"],
    "reason": "小红书的核心是「平台语感 + 真实细节」，豆包对中文口语和种草体最熟。…"
  },
  "meta": { "gt_source": "site-curated" },
  "source": "site-task-hall"
}
```

**`feedback_classify`**

```json
{
  "task": "feedback_classify",
  "input": { "text": "..." },
  "output": { "feedback_type": "price", "label": "价格/成本", "urgency": "medium" }
}
```

### 为什么这些正样本是可信的

`recommend_reason` 的正样本**不是随机挑的**，而是按站内 `engine.js` 的硬约束规则
（看图 / 音频 / 视频 / 长文档 / 私有化）从 **227 个真实模型**里筛出来的 —— 所以标签与站内
推荐引擎天然一致，训出来的模型不会跟现有逻辑打架。

其中 6 条来自站内任务大厅**人工精写的推荐理由**，`meta.gt_source = "site-curated"`，
质量最高，适合当 few-shot 锚点。

### 维度标签

对齐站内十维：`reasoning` 复杂推理 · `coding` 代码工程 · `writing` 写作表达 ·
`chinese` 中文语感 · `longctx` 长文本 · `vision` 多模态 · `speed` 响应速度 ·
`value` 性价比 · `agent` 智能体 · `math` 数学计算

---

## 重跑采集

需要 Node 18+（开发时用的是 v24）。**不需要 `npm install`**，全部零依赖。

```bash
cd 模选ModelPick/datasets

# ① 抓原始数据（价格 / 评测 / 需求 issue）
node scripts/download3.mjs

# ② 抓 Tranco 网站流量排名（限速 1 req/s，约 1 分钟）
node scripts/collect-tranco.mjs

# ③ 抓需求语料（GitHub Search API，限速 30/min，约 3 分钟）
node scripts/collect-demand.mjs

# ④ 价格多源交叉核对 → datasets/prices-merged.json
node scripts/merge-prices.mjs

# ⑤ 需求语料清洗 → datasets/cleaned-demand.json + demand-samples.csv
node scripts/clean-demand.mjs

# ⑥ 生成训练集 → datasets/train-mix.jsonl
node scripts/build-train-set.mjs

# ⑦ 生成分析报告 → docs/采集报告.md
node scripts/build-report.mjs
```

### 依赖站内模型库

步骤 ④⑤⑥ 会读仓库根的 `assets/js/data/models*.js`（227 个模型的参数与价格），
默认按脚本所在位置向上两级定位仓库根。若把 `datasets/` 单独拷到别处，
用环境变量指定：

```bash
# Windows PowerShell
$env:MODELPICK_REPO = "D:\path\to\模选ModelPick"; node scripts/merge-prices.mjs

# macOS / Linux
MODELPICK_REPO=/path/to/模选ModelPick node scripts/merge-prices.mjs
```

### 与站内数据保持同步

改了 `assets/js/data/models*.js`（加模型、改价格、改 dims）之后，
要重跑 ④⑥ 才能让数据集与站内一致：

```bash
node scripts/merge-prices.mjs && node scripts/build-train-set.mjs
```

---

## 这批数据得出的几个结论

完整分析见 [`docs/采集报告.md`](docs/采集报告.md)。摘要：

1. **这个品类流量本来就小** —— 同类选型站里 `openllm.io`、`llmpricing.dev`、`yourguide.ai`
   等 8 家在 Tranco 榜上**全部不在榜**。这说明「用户少」不是执行问题，是品类现状。
2. **需求集中在编程与数据** —— OpenRouter 真实花费分布：Software 39.2% + Data 24.6%
   ≈ 64%；Information（长文档）13.2%，而站内长文档任务模板只有 1 个，是缺口。
3. **DeepSeek 占 31.6% 真实请求** —— 站内模型池覆盖了国产主力，但可对照真实份额查漏。
4. **42% 的推算价有据可查** —— 6 个价格源交叉核对，但**必须先统一币种**（外部是美元、
   站内是人民币，fx=7.1），否则中位数差异会假到 -85%。
5. **十维分可以有客观锚点** —— Artificial Analysis 智力指数 + OpenRouter 速度榜
   （tok/s + 价格）可替换现在的人工主观打分。

---

## 数据来源与许可

每个源的 URL、许可证、用途见 [`docs/数据来源.md`](docs/数据来源.md)。

**本目录不公开分发**。内含的数据分别来自 OpenRouter、LiteLLM、Tranco、Artificial
Analysis 等公开渠道，各自的许可证不同，转发前请自行核对。
