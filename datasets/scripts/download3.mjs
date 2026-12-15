#!/usr/bin/env node
/**
 * 开源数据集下载器 · 第三轮（带重试 + 限速，解决 ECONNRESET）
 */
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAW = path.join(__dirname, '..', 'raw');
fs.mkdirSync(RAW, { recursive: true });
const UA = 'Mozilla/5.0 (compatible; ModelPick-DataCollector/1.0)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function get(url, redirects = 5, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const opts = { headers: { 'User-Agent': UA, Accept: '*/*', ...extraHeaders }, timeout: 90000 };
    https.get(url, opts, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirects <= 0) return reject(new Error('too many redirects'));
        return resolve(get(new URL(res.headers.location, url).href, redirects - 1, extraHeaders));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    }).on('error', reject).on('timeout', function () { this.destroy(new Error('timeout')); });
  });
}

/** 带指数退避重试 */
async function getRetry(url, tries = 4) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try { return await get(url); }
    catch (e) {
      lastErr = e;
      const wait = 1500 * Math.pow(2, i);
      console.log(`      ↻ retry ${i + 1}/${tries} after ${wait}ms (${e.message})`);
      await sleep(wait);
    }
  }
  throw lastErr;
}

const GH = { Accept: 'application/vnd.github+json' };
const R = (repo, p) => `https://raw.githubusercontent.com/${repo}/HEAD/${p}`;

const TARGETS = [
  { name: 'sakd99-ai-models.json', cat: 'pricing', url: R('Sakd99/llm-price-performance-dataset', 'ai-models.json') },
  { name: 'sakd99-price-performance.csv', cat: 'pricing', url: R('Sakd99/llm-price-performance-dataset', 'price-performance.csv') },
  { name: 'aicostbudget-meta.json', cat: 'pricing', url: R('aicostbudget/ai-api-pricing-data', 'api/v1/meta.json') },
  { name: 'arena-latest-text.json', cat: 'benchmark', url: R('oolong-tea-2026/arena-ai-leaderboards', 'data/2026-12-14/text.json') },
  { name: 'arena-latest-code.json', cat: 'benchmark', url: R('oolong-tea-2026/arena-ai-leaderboards', 'data/2026-12-14/code.json') },
  { name: 'arena-latest-vision.json', cat: 'benchmark', url: R('oolong-tea-2026/arena-ai-leaderboards', 'data/2026-12-14/vision.json') },
  { name: 'arena-latest-index.json', cat: 'benchmark', url: R('oolong-tea-2026/arena-ai-leaderboards', 'data/2026-12-14/_index.json') },
  { name: 'arena-latest-document.json', cat: 'benchmark', url: R('oolong-tea-2026/arena-ai-leaderboards', 'data/2026-12-14/document.json') },
  { name: 'arena-latest-search.json', cat: 'benchmark', url: R('oolong-tea-2026/arena-ai-leaderboards', 'data/2026-12-14/search.json') },
  { name: 'gh-issues-openai-cookbook.json', cat: 'demand', url: 'https://api.github.com/repos/openai/openai-cookbook/issues?state=all&per_page=100&sort=comments', headers: GH },
  { name: 'gh-issues-vllm.json', cat: 'demand', url: 'https://api.github.com/repos/vllm-project/vllm/issues?state=all&per_page=100&sort=comments', headers: GH },
  { name: 'gh-issues-open-webui.json', cat: 'demand', url: 'https://api.github.com/repos/open-webui/open-webui/issues?state=all&per_page=100&sort=comments', headers: GH },
  { name: 'gh-issues-llama-cpp.json', cat: 'demand', url: 'https://api.github.com/repos/ggml-org/llama.cpp/issues?state=all&per_page=100&sort=comments', headers: GH },
  { name: 'gh-issues-hf-tgi.json', cat: 'demand', url: 'https://api.github.com/repos/huggingface/text-generation-inference/issues?state=all&per_page=100&sort=comments', headers: GH },
  { name: 'hf-trending-llm.json', cat: 'traffic', url: 'https://huggingface.co/api/models?pipeline_tag=text-generation&sort=trendingScore&direction=-1&limit=100', headers: { Accept: 'application/json' } },
  { name: 'hf-downloads-llm.json', cat: 'traffic', url: 'https://huggingface.co/api/models?sort=downloads&direction=-1&limit=100', headers: { Accept: 'application/json' } },
];

async function main() {
  const report = [];
  for (const t of TARGETS) {
    const out = path.join(RAW, t.name);
    try {
      const buf = await getRetry(t.url);
      fs.writeFileSync(out, buf);
      console.log(`[OK]   ${t.cat.padEnd(9)} ${t.name.padEnd(36)} ${(buf.length / 1024).toFixed(1)}KB`);
      report.push({ cat: t.cat, name: t.name, status: 'ok', bytes: buf.length, url: t.url });
    } catch (e) {
      console.log(`[FAIL] ${t.cat.padEnd(9)} ${t.name.padEnd(36)} ${e.message}`);
      report.push({ cat: t.cat, name: t.name, status: 'fail', error: e.message, url: t.url });
    }
    await sleep(1200); // 限速，避免被限流
  }
  fs.writeFileSync(path.join(RAW, '_download-report-3.json'), JSON.stringify(report, null, 2));
  console.log(`\n${report.filter((r) => r.status === 'ok').length}/${report.length} 成功`);
}
main();
