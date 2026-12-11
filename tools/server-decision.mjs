#!/usr/bin/env node
/**
 * 服务器配置决策辅助（2026-12-11）
 *
 * 为什么要这个工具：计划书里写「服务器等 Search Console 国家分布数据出来再决定，
 * 不凭感觉」。但「等数据」容易变成「一直等」—— 所以把判断标准写成可执行的检查，
 * 每次跑一次就知道离「该买服务器」还有多远。
 *
 * 用法：
 *   node tools/server-decision.mjs            打印当前状态与触发条件
 *   node tools/server-decision.mjs --record   把本次快照记入 server-decision-log.json
 *
 * 数据来源：
 *   · 站内可自动查的（sitemap 数、页面数、价格口径等）
 *   · 需你从后台抄进来的（Search Console 收录数、国家分布、百度收录）
 *     —— 没填时显示「待填」，不猜。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = process.env.SITE || 'https://myaskmate.com';
const LOG = path.join(ROOT, '04-文档/server-decision-log.json');

/* ── 触发条件定义 ──────────────────────────────────────────
   每条都写清「为什么是这个数」，避免以后拍脑袋改 */
const TRIGGERS = [
  {
    id: 'cn_traffic',
    title: '国内访问占比 > 50%',
    why: '超过一半是国内用户时，境外节点的延迟与不稳定才是真问题；' +
      '低于 50% 就不值得为它做 ICP 备案（7-20 个工作日）。',
    how: 'Search Console → 效果 → 目标国家 → 看中国占比',
    needs: 'gsc_cn_pct'
  },
  {
    id: 'baidu_share',
    title: '百度收录占比 > 30%',
    why: '百度对境外 IP 站点抓取不友好。如果百度带来三成以上流量，' +
      '就必须国内节点；否则 Google/Bing 够用。',
    how: '百度搜索资源平台 → 索引量；或看 Search Console 里的 baidu 流量',
    needs: 'baidu_share_pct'
  },
  {
    id: 'indexed',
    title: '已收录 < 300 页（且已提交 sitemap 满 4 周）',
    why: '1108 个页面只收录不到 300，说明不是「没提交」而是「抓不动」——' +
      '境外节点是常见原因。提交满 4 周是给搜索引擎的爬取窗口。',
    how: 'Search Console → 网址索引 → 已编入索引的网页数',
    needs: 'gsc_indexed'
  },
  {
    id: 'lcp',
    title: '移动端 LCP 中位数 > 3 秒（样本 ≥ 100 次访问）',
    why: 'Core Web Vitals 里 LCP > 3 秒是「差」；' +
      '样本不足 100 次时波动太大，结论不可靠，所以要样本门槛。',
    how: 'Search Console → 体验 → 核心网页指标 → LCP',
    needs: 'gsc_lcp'
  },
  {
    id: 'community_backend',
    title: '需要社区功能且 Supabase 在境内不可用',
    why: '社区是本站唯一真正需要后端的功能。若 Supabase 境外节点让评论慢到不可用，' +
      '就必须有境内服务器。',
    how: '接入社区后，从境内网络实测提交评论的响应时间',
    needs: 'supabase_latency_ms'
  }
];

/* ── 站内可自动查的指标 ─────────────────────────────────── */
function autoMetrics() {
  const out = {};
  try {
    const xml = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
    out.sitemapUrls = (xml.match(/<loc>/g) || []).length;
  } catch (e) { out.sitemapUrls = null; }
  try {
    const cmp = path.join(ROOT, 'compare');
    out.comparePages = fs.existsSync(cmp)
      ? fs.readdirSync(cmp).filter(f => f.endsWith('.html') && f !== 'index.html').length : null;
  } catch (e) { out.comparePages = null; }
  try {
    const p = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/js/data/prices.json'), 'utf8'));
    out.priceSnapshot = p.updatedAt;
    out.priceEntries = Object.keys(p.entries || {}).length;
  } catch (e) { out.priceSnapshot = null; }
  try {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    out.hasSiteVerification = /google-site-verification|bing-site-verification/i.test(html);
  } catch (e) { out.hasSiteVerification = null; }
  return out;
}

/* ── 需人工填的指标 ────────────────────────────────────── */
const MANUAL = {
  gsc_cn_pct: { label: 'Search Console 中国流量占比 (%)', hint: '效果 → 目标国家' },
  baidu_share_pct: { label: '百度收录/流量占比 (%)', hint: '百度搜索资源平台 → 索引量' },
  gsc_indexed: { label: 'Search Console 已编入索引的页数', hint: '网址索引 → 已编入索引' },
  gsc_lcp: { label: '移动端 LCP 中位数（秒）', hint: '体验 → 核心网页指标' },
  supabase_latency_ms: { label: 'Supabase 提交延迟（毫秒）', hint: '接入社区后从境内实测' }
};

function readLog() {
  try {
    const j = JSON.parse(fs.readFileSync(LOG, 'utf8'));
    return j.snapshots || [];
  } catch (e) { return []; }
}

function main() {
  const auto = autoMetrics();
  const log = readLog();
  const last = log.length ? log[log.length - 1] : null;

  console.log('\n═══ 服务器配置决策辅助 ═══\n');

  console.log('【站内可自动查的】');
  console.log('  sitemap URL 数      : ' + (auto.sitemapUrls ?? '—'));
  console.log('  对比页数            : ' + (auto.comparePages ?? '—'));
  console.log('  价格快照日期        : ' + (auto.priceSnapshot ?? '—'));
  console.log('  在线核验价条数      : ' + (auto.priceEntries ?? '—'));
  console.log('  已放搜索引擎验证标签: ' + (auto.hasSiteVerification === null ? '—' : (auto.hasSiteVerification ? '是 ✓' : '否 ✗（还没提交给搜索引擎）')));

  console.log('\n【需从后台抄进来的】');
  const vals = (last && last.manual) || {};
  Object.keys(MANUAL).forEach(k => {
    const v = vals[k];
    console.log('  ' + MANUAL[k].label.padEnd(34) + (v == null ? '待填' : v) + '   （' + MANUAL[k].hint + '）');
  });

  console.log('\n【触发条件：满足 ≥2 条就该启动服务器采购流程】');
  TRIGGERS.forEach(t => {
    const v = vals[t.needs];
    let state = '未评估';
    if (v != null) {
      const num = Number(v);
      if (!isNaN(num)) {
        if (t.id === 'cn_traffic') state = num > 50 ? '✓ 已满足' : '✗ 未满足';
        else if (t.id === 'baidu_share') state = num > 30 ? '✓ 已满足' : '✗ 未满足';
        else if (t.id === 'indexed') state = num < 300 ? '✓ 已满足' : '✗ 未满足';
        else if (t.id === 'lcp') state = num > 3 ? '✓ 已满足' : '✗ 未满足';
        else if (t.id === 'community_backend') state = num > 1500 ? '✓ 已满足' : '✗ 未满足';
      }
    }
    console.log('  [' + state + '] ' + t.title);
    console.log('      理由：' + t.why);
    console.log('      怎么查：' + t.how);
  });

  const met = TRIGGERS.filter(t => {
    const v = vals[t.needs];
    if (v == null) return false;
    const num = Number(v);
    if (isNaN(num)) return false;
    if (t.id === 'cn_traffic' || t.id === 'baidu_share') return num > (t.id === 'cn_traffic' ? 50 : 30);
    if (t.id === 'indexed') return num < 300;
    if (t.id === 'lcp') return num > 3;
    if (t.id === 'community_backend') return num > 1500;
    return false;
  }).length;

  console.log('\n【当前结论】');
  if (met >= 2) {
    console.log('  已满足 ' + met + ' 条 → 建议启动服务器采购：');
    console.log('    选轻量应用服务器 SWAS（¥45/月，固定性能 + 200Mbps 不限流量 + 自带 DDoS + 自动快照）');
    console.log('    ⚠ 镜像选「系统镜像」，不要选 OpenClaw（那是 Agent 运行时，不是 Web 服务器）');
    console.log('    ⚠ 必须保留 ' + SITE.replace('https://', '') + ' 域名（换域名=收录权重归零）');
    console.log('    ⚠ 先办 ICP 备案（7-20 工作日），未备案不能对外服务');
  } else if (met === 1) {
    console.log('  已满足 1 条 → 再观察一个月。补齐其余数据再判断。');
  } else {
    console.log('  暂未满足 → 继续用 Netlify，零成本。');
    console.log('  下一步：把上面的手动指标填进来（node tools/server-decision.mjs --record）。');
  }

  if (process.argv.includes('--record')) {
    const snap = {
      at: new Date().toISOString(),
      auto: auto,
      manual: vals,
      triggersMet: met,
      note: 'manual 字段需手工编辑本文件后重跑 --record'
    };
    log.push(snap);
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    fs.writeFileSync(LOG, JSON.stringify({
      purpose: '服务器配置决策的历史快照（用于回看趋势，判断条件是否真的在恶化）',
      triggers: TRIGGERS,
      snapshots: log
    }, null, 2), 'utf8');
    console.log('\n  已记入快照：' + LOG);
  }
  console.log('');
}

main();
