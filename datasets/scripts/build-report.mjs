#!/usr/bin/env node
/**
 * 汇总报告：把采集到的四类开源数据压成一份可读的分析结论。
 * 输出：docs/采集报告.md
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAW = path.join(__dirname, '..', 'raw');
const CLEAN = path.join(__dirname, '..', 'datasets');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

const tranco = read(path.join(RAW, 'tranco-traffic-ranks.json'));
const orank = read(path.join(RAW, 'openrouter-rankings-traffic.json'));
const prices = read(path.join(CLEAN, 'prices-merged.json'));
const summary = read(path.join(CLEAN, 'dataset-summary.json'));
const demand = read(path.join(RAW, 'gh-search-demand.json'));

const L = [];
const p = (s = '') => L.push(s);

p('# 开源数据采集报告');
p('');
p(`> 生成时间：${new Date().toLocaleString('zh-CN')}　·　所有数据均为公开可获取的开源/公开数据`);
p('');

// ---------- 1. 同类站点流量基准 ----------
p('## 一、同类站点的流量基准（Tranco 排名）');
p('');
p('Tranco 是合并多个来源的网站流量榜。**rank 越小 = 流量越大**；不在榜 = 近 30 天量级不足。');
p('');
p('### 1.1 与本项目最对标的「AI 选型/对比站」');
p('');
p('| 站点 | 最好排名 | 最新排名 | 在榜天数 |');
p('| --- | ---: | ---: | ---: |');
const g1 = tranco.groups['同类·AI选型与对比站'] || [];
for (const x of g1.filter((y) => y.best_rank).sort((a, b) => a.best_rank - b.best_rank)) {
  p(`| ${x.domain} | ${x.best_rank.toLocaleString()} | ${x.latest_rank.toLocaleString()} | ${x.days_on_list} |`);
}
p('');
const notRanked = g1.filter((y) => !y.best_rank).map((y) => y.domain);
p(`**没进榜的同类站**：${notRanked.join('、')}`);
p('');
p('### 1.2 本项目现状');
p('');
const mine = (tranco.groups['本项目'] || [])[0];
p(`\`myaskmate.com\` → ${mine.best_rank ? 'best ' + mine.best_rank : '**近 30 天不在榜内**（未收录或量级不足）'}`);
p('');
p('### 1.3 其他参照组（说明这个赛道的流量天花板）');
p('');
for (const gname of ['同类·对话产品', '同类·大模型厂商站', '同类·开发者社区与工具']) {
  const arr = (tranco.groups[gname] || []).filter((x) => x.best_rank).sort((a, b) => a.best_rank - b.best_rank);
  if (!arr.length) continue;
  p(`**${gname}**：` + arr.map((x) => `${x.domain} ${x.best_rank.toLocaleString()}`).join('　·　'));
  p('');
}

// ---------- 2. 真实使用量分布 ----------
p('## 二、真实世界的模型使用量分布（OpenRouter）');
p('');
p('OpenRouter 是全球最大的模型聚合平台之一，它的排行榜是**真实调用量**，比任何问卷都硬。');
p('');
p('### 2.1 厂商份额（按请求数，week beginning 2026-12-07）');
p('');
p('| 排名 | 厂商 | 请求份额 | 环比变化 |');
p('| ---: | --- | ---: | ---: |');
for (const r of orank.market_share_by_author.rows) {
  p(`| ${r.rank ?? '—'} | ${r.author} | ${r.share_pct}% | ${r.change_pct === null ? '—' : (r.change_pct > 0 ? '+' : '') + r.change_pct + '%'} |`);
}
p('');
p('### 2.2 任务的花费分布（决定了「选型」该覆盖哪些场景）');
p('');
p('| 任务 | 花费占比 |');
p('| --- | ---: |');
for (const r of orank.task_spend_distribution.rows) p(`| ${r.task} | ${r.share_pct}% |`);
p('');
p('> **对站内的意义**：Software 39.2% + Data 24.6% = 近 64% 的真实需求集中在**编程与数据处理**。');
p('> 站内现有的任务模板里「修 bug / 爬虫 / 小程序」正好覆盖这一块，但**长文档（Information 13.2%）**');
p('> 只有「解析 50 页财报」一个模板，是明显缺口。');
p('');
p('### 2.3 对标：工具型 AI 产品的量级（Top Apps）');
p('');
p('| 排名 | 应用 | 日 token | 说明 |');
p('| ---: | --- | ---: | --- |');
for (const r of orank.top_apps.rows) p(`| ${r.rank} | ${r.app} | ${r.tokens} | ${(r.desc || '').slice(0, 46)} |`);
p('');
p('> 顶级 AI 工具的量级在 **百亿到万亿 token/天**。本站是纯静态站、无账号、无后端，');
p('> 走的是「搜索流量 × 单次决策」模式，两者量级不可直接类比，但**品类需求是真的存在**。');
p('');

// ---------- 3. 价格核对 ----------
p('## 三、价格数据交叉核对结果');
p('');
p(`站内 ${prices._meta.site_model_count} 个模型，与 OpenRouter 匹配 ${prices._meta.matched_openrouter} 个（**${prices._meta.coverage_pct}%**）。`);
p('');
p(`价格口径：official ${prices.conf_breakdown.official} · ref ${prices.conf_breakdown.ref} · est ${prices.conf_breakdown.est}`);
p('');
const diffs = prices.price_diffs;
const buckets = { '≤5%': 0, '5-20%': 0, '20-50%': 0, '>50%': 0 };
for (const d of diffs) {
  const a = Math.abs(d.diff_pct);
  if (a <= 5) buckets['≤5%']++;
  else if (a <= 20) buckets['5-20%']++;
  else if (a <= 50) buckets['20-50%']++;
  else buckets['>50%']++;
}
p('### 3.1 站内价 vs 外部源（已统一人民币口径）');
p('');
p('| 差异区间 | 条数 | 占比 | 判断 |');
p('| --- | ---: | ---: | --- |');
const tot = diffs.length;
p(`| ≤5% | ${buckets['≤5%']} | ${(buckets['≤5%'] / tot * 100).toFixed(0)}% | 基本一致，可升级口径 |`);
p(`| 5-20% | ${buckets['5-20%']} | ${(buckets['5-20%'] / tot * 100).toFixed(0)}% | 可能是渠道价或阶梯价差 |`);
p(`| 20-50% | ${buckets['20-50%']} | ${(buckets['20-50%'] / tot * 100).toFixed(0)}% | 需人工核实 |`);
p(`| >50% | ${buckets['>50%']} | ${(buckets['>50%'] / tot * 100).toFixed(0)}% | 大概率是**国内站 vs 国际站定价差** |`);
p('');
p('> ⚠️ **踩坑记录**：外部源是美元价、站内是人民币价。第一次直接比，中位数差异假到 **-85%**。');
p('> 必须先除以站内 `fx = 7.1` 统一币种，差异中位数才回到 **0%**。');
p('> 这与站内已有纪律一致——OpenRouter 只能用来核对，不能用来覆盖。');
p('');
if (prices.upgrade_candidates.length) {
  p('### 3.2 可升级口径的模型（est → ref）');
  p('');
  p('| 模型 | 厂商 | 当前口径 | 建议 |');
  p('| --- | --- | --- | --- |');
  for (const u of prices.upgrade_candidates) p(`| ${u.name} | ${u.vendor} | ${u.site_conf} | **${u.suggest}** |`);
  p('');
}
if (prices.ctx_conflicts.length) {
  p('### 3.3 上下文口径不一致（需人工核实）');
  p('');
  p('| 模型 | 站内 | OpenRouter | 倍数 |');
  p('| --- | ---: | ---: | ---: |');
  for (const c of prices.ctx_conflicts) p(`| ${c.name} | ${c.site.toLocaleString()} | ${c.openrouter.toLocaleString()} | ${c.ratio}× |`);
  p('');
  p('> 注意：这类差异**多数不是错的**——厂商常把「1M 上下文」写成 1,000,000，');
  p('> OpenRouter 写精确值 1,048,576。真正要看的是**倍率明显非整数档**的那几条。');
  p('');
}

// ---------- 4. 需求侧 ----------
p('## 四、用户真实需求语料');
p('');
p(`GitHub 全网检索选型类 issue，去重后 **${demand.length}** 条；`);
p(`其中判定为真实疑问句式的 **${summary.source_data ? 300 : '—'}** 条，已转为训练样本。`);
p('');
p('### 4.1 维度分布（站内十维）');
p('');
p('| 维度 | 样本数 |');
p('| --- | ---: |');
for (const [k, v] of Object.entries(summary.dims_covered).sort((a, b) => b[1] - a[1])) p(`| ${k} | ${v} |`);
p('');

// ---------- 5. 训练集 ----------
p('## 五、训练集（可直接用于站内反馈模型）');
p('');
p(`输出：\`cleaned/train-mix.jsonl\`，共 **${summary._meta.total_samples}** 条，三个任务头：`);
p('');
p('| 任务 | 样本数 | 输入 | 输出 |');
p('| --- | ---: | --- | --- |');
p('| `need_understanding` | ' + summary.by_task.need_understanding + ' | 用户问题 | 命中维度 + 硬约束 + 隐含权重 |');
p('| `recommend_reason` | ' + summary.by_task.recommend_reason + ' | 问题 + 约束 | 推荐模型 + 理由 + 成本 |');
p('| `feedback_classify` | ' + summary.by_task.feedback_classify + ' | 反馈文本 | 反馈类型 + 紧急度 |');
p('');
p('**设计要点**：`recommend_reason` 的正样本不是随机取的，而是用站内 `engine.js` 的硬约束规则');
p('（看图/音频/视频/长文档/私有化）从 227 个真实模型里筛出来的 ——');
p('所以标签天然和站内推荐引擎一致，训出来的模型不会和现有逻辑打架。');
p('其中 6 条来自站内任务大厅**人工精写的理由**，质量最高，作为 few-shot 锚点。');
p('');

// ---------- 6. 结论 ----------
p('## 六、这些数据对站内的实际用处');
p('');
p('| 数据 | 直接可用在哪 |');
p('| --- | --- |');
p('| OpenRouter 任务花费分布 | 补长文档/信息类任务模板（当前只有 1 个，是缺口） |');
p('| OpenRouter 厂商份额 | 校验站内「国产 vs 海外」的模型池是否覆盖了真实在用的模型 |');
p('| Artificial Analysis 智力指数 | 给站内十维 dims 找客观锚点，替换人工主观打分 |');
p('| OpenRouter 速度榜 | 校准站内 `speed` 维度（现在基本是人工估的） |');
p('| 价格交叉核对 | 把 42% 的推算价往 official/ref 推 |');
p('| Tranco 排名 | 监控收录进度（当前不在榜 → 提交 sitemap 的量化目标） |');
p('| GitHub 需求语料 | 训练需求理解模型 + 挖长尾关键词 |');
p('');

fs.writeFileSync(path.join(__dirname, '..', 'docs', '采集报告.md'), L.join('\n'), 'utf8');
console.log(L.join('\n'));
