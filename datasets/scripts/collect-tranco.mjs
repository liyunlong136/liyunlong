#!/usr/bin/env node
/**
 * Tranco 网站流量排名采集器
 * Tranco = 由多个来源合并的网站流量排名榜（开源、可公开查询）。
 * API: GET https://tranco-list.eu/api/ranks/domain/{domain}
 * 限制：每秒 1 次查询。
 * 用途：给出「同类选型/榜单站点」的流量量级基准，以及本项目 myaskmate.com 的现状。
 */
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'raw', 'tranco-traffic-ranks.json');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function getJson(url, tries = 3) {
  return new Promise(async (resolve, reject) => {
    for (let i = 0; i < tries; i++) {
      try {
        const res = await new Promise((r2, rej2) => {
          const req = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, timeout: 30000 }, (r) => {
            let b = '';
            r.on('data', (c) => (b += c));
            r.on('end', () => (r.statusCode === 200 ? r2(JSON.parse(b)) : rej2(new Error('HTTP ' + r.statusCode))));
          });
          req.on('error', rej2);
          req.on('timeout', function () { this.destroy(); rej2(new Error('timeout')); });
        });
        return resolve(res);
      } catch (e) {
        if (i === tries - 1) return reject(e);
        await sleep(2000 * (i + 1));
      }
    }
  });
}

/** 分组：同类的站点放一起，便于对比 */
const GROUPS = {
  '本项目': ['myaskmate.com'],
  '同类·AI选型与对比站': [
    'artificialanalysis.ai', 'openrouter.ai', 'lmarena.ai', 'chat.lmsys.org',
    'openllm.io', 'llm-stats.com', 'llmpricing.dev', 'yourguide.ai', 'aiguide.ru',
    'chatbotarena.ai', 'superfilter.ai', 'llmunivers.com', 'models.dev'
  ],
  '同类·大模型厂商站': [
    'openai.com', 'anthropic.com', 'ai.google.dev', 'x.ai', 'mistral.ai',
    'deepseek.com', 'qwen.ai', 'moonshot.cn', 'minimax.io', 'z.ai', 'volcengine.com'
  ],
  '同类·对话产品': [
    'chatgpt.com', 'claude.ai', 'gemini.google.com', 'perplexity.ai', 'poe.com',
    'you.com', 'chat.deepseek.com', 'kimi.com', 'copilot.microsoft.com'
  ],
  '同类·开发者社区与工具': [
    'huggingface.co', 'cursor.com', 'replit.com', 'v0.dev', 'ollama.com',
    'github.com', 'stackoverflow.com', 'langchain.com', 'vercel.com'
  ],
};

async function main() {
  const out = { _meta: { source: 'https://tranco-list.eu/api/ranks/domain/{domain}', captured_at: new Date().toISOString(), note: 'Tranco 排名 = 合并多个来源的网站流量榜；rank 越小流量越大。空数组表示该域名近 30 天不在榜内。' }, groups: {} };
  let total = 0;
  for (const [group, domains] of Object.entries(GROUPS)) {
    out.groups[group] = [];
    for (const d of domains) {
      try {
        const r = await getJson(`https://tranco-list.eu/api/ranks/domain/${encodeURIComponent(d)}`);
        const ranks = (r.ranks || []).map((x) => ({ date: x.date, rank: x.rank }));
        const best = ranks.length ? Math.min(...ranks.map((x) => x.rank)) : null;
        const latest = ranks.length ? ranks[ranks.length - 1] : null;
        out.groups[group].push({ domain: d, best_rank: best, latest_rank: latest?.rank ?? null, latest_date: latest?.date ?? null, days_on_list: ranks.length });
        console.log(`  ${group.padEnd(18)} ${d.padEnd(30)} best=${String(best ?? '-').padStart(9)}  latest=${latest?.rank ?? '-'} (${latest?.date ?? '-'}) days=${ranks.length}`);
        total++;
      } catch (e) {
        out.groups[group].push({ domain: d, error: e.message });
        console.log(`  ${group.padEnd(18)} ${d.padEnd(30)} ERR ${e.message}`);
      }
      await sleep(1150); // 严格限速 1 req/s
    }
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log(`\n已采集 ${total} 个域名 → ${path.basename(OUT)}`);
}
main();
