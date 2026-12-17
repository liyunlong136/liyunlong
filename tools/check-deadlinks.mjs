#!/usr/bin/env node
// 全站死链检查：按「当前文件所在目录」解析相对路径
import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2];
const SKIP = new Set(['.git', 'node_modules', 'datasets', 'tools', 'server', 'tests', 'deploy', '.github', '04-文档']);

let checked = 0, dead = 0;
const deadList = [];

function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name.startsWith('.') || SKIP.has(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.html')) {
      const s = fs.readFileSync(p, 'utf8');
      const re = /(?:href|src)=["']([^"']+)["']/g;
      let m;
      while ((m = re.exec(s)) !== null) {
        let u = m[1];
        if (!u || /^(https?:|mailto:|data:|javascript:|#|\/\/)/.test(u)) continue;
        u = u.split('#')[0].split('?')[0];
        if (!u) continue;
        checked++;
        const target = u.startsWith('/')
          ? path.join(root, u.replace(/^\//, ''))
          : path.resolve(path.dirname(p), u);
        const ok = fs.existsSync(target)
          || fs.existsSync(target + '.html')
          || fs.existsSync(path.join(target, 'index.html'));
        if (!ok) {
          dead++;
          if (deadList.length < 15) deadList.push(path.relative(root, p) + '  →  ' + u);
        }
      }
    }
  }
}

walk(root);
console.log(`检查引用 ${checked} 条，死链 ${dead} 条`);
deadList.forEach((x) => console.log('  ' + x));
