#!/usr/bin/env bash
# 模选 ModelPick · 服务器端部署脚本
#
# 作用：把静态站发布到 /var/www/modelpick
# 由 GitHub Actions 通过 rsync 调用（见 .github/workflows/deploy.yml），
# 也可以手动执行。
#
# 用法：sudo bash /opt/modelpick/deploy-site.sh
set -euo pipefail

SRC="${1:-/opt/modelpick/repo}"
DST=/var/www/modelpick

echo "===== 1/4 检查源码 ====="
if [ ! -f "$SRC/index.html" ]; then
  echo "  ✗ $SRC/index.html 不存在，先 clone 或 pull 代码"
  exit 1
fi
echo "  ✓ $SRC"

echo ""
echo "===== 2/4 准备目录 ====="
mkdir -p "$DST"

echo ""
echo "===== 3/4 同步静态文件 ====="
# 只同步「发布需要的」东西，排除源码、数据集、脚本等。
# 用 --delete 保证线上与仓库一致（删掉服务器上多出来的旧文件）。
rsync -a --delete \
  --exclude '.git/' \
  --exclude '.github/' \
  --exclude 'datasets/' \
  --exclude 'tools/' \
  --exclude 'tests/' \
  --exclude 'server/' \
  --exclude 'deploy/' \
  --exclude 'netlify/' \
  --exclude '04-文档/' \
  --exclude 'node_modules/' \
  --exclude '.netlify/' \
  --exclude '*.md' \
  --exclude 'README*' \
  --exclude 'package*.json' \
  --exclude 'netlify.toml' \
  --exclude '.gitignore' \
  --exclude '.netlifyignore' \
  --exclude '.gitattributes' \
  "$SRC/" "$DST/"

echo "  ✓ 已同步到 $DST"
echo "    文件数: $(find "$DST" -type f | wc -l)"
echo "    体积:   $(du -sh "$DST" | cut -f1)"

echo ""
echo "===== 4/4 重载 Nginx ====="
if command -v nginx >/dev/null 2>&1; then
  nginx -t && systemctl reload nginx && echo "  ✓ Nginx 已重载"
else
  echo "  - 没装 Nginx，跳过"
fi

echo ""
echo "===== 完成 ====="
echo "本机验证： curl -s http://127.0.0.1/health"
