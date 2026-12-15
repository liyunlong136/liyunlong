#!/usr/bin/env bash
# 模选 ModelPick · 服务器环境初始化（Ubuntu 24.04 / 26.04 通用）
#
# 用法：ssh aliyun-modelpick 'bash -s' < deploy/setup-server.sh
#
# 做四件事：
#   1. 装 Docker（Ubuntu 26.04 的官方 docker.io 可能太旧，用 Docker 官方源更稳）
#   2. 装 Nginx + certbot
#   3. 配防火墙
#   4. 建非 root 操作用户
set -euo pipefail

echo "===== 1/5 系统信息 ====="
cat /etc/os-release | head -3
uname -a
echo "Node（如果已装）: $(node -v 2>/dev/null || echo '未装'）"

echo ""
echo "===== 2/5 安装 Docker ====="
# ⚠️ Ubuntu 26.04（resolute）刚发布，apt 源里的 docker.io 可能还没有对应包
#    用 Docker 官方仓库更稳 —— 已实测 resolute 目录存在（2026-12-15 更新）。
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc

CODENAME=$(. /etc/os-release && echo "$VERSION_CODENAME")
echo "当前系统 codename: $CODENAME"
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $CODENAME stable" > /etc/apt/sources.list.d/docker.list

apt update -qq
apt install -y ca-certificates curl gnupg nginx certbot python3-certbot-nginx ufw fail2ban rsync

# Docker 官方源如果因为 codename 太新而没有包，回退到 apt 的 docker.io
if ! apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin; then
  echo "[warn] Docker 官方源安装失败（$CODENAME 可能还没进官方仓库），回退到 apt 的 docker.io"
  apt install -y docker.io docker-compose-v2 || apt install -y docker.io
fi

systemctl enable --now docker
systemctl enable --now nginx

echo ""
echo "===== 3/5 版本确认 ====="
docker --version
(docker compose version && echo "compose v2 插件 OK") || echo "⚠️ 没有 compose v2 插件，下面会用 docker-compose"
nginx -v 2>&1

echo ""
echo "===== 4/5 防火墙 ====="
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
ufw status verbose

echo ""
echo "===== 5/5 创建操作用户 ====="
if ! id deploy >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" deploy
  usermod -aG sudo,docker deploy
  mkdir -p /home/deploy/.ssh
  cp ~/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
  chown -R deploy:deploy /home/deploy/.ssh
  chmod 700 /home/deploy/.ssh && chmod 600 /home/deploy/.ssh/authorized_keys
  echo "已创建 deploy 用户并复制密钥"
else
  echo "deploy 用户已存在"
fi

# 内存优化（2GiB 机器跑三个容器）
cat > /etc/sysctl.d/99-modelpick.conf <<'EOF'
# 模选 ModelPick：2GiB 小机器的内存优化
vm.swappiness = 10
vm.overcommit_memory = 1
EOF
sysctl --system >/dev/null 2>&1 || true

echo ""
echo "===== 完成 ====="
echo "下一步："
echo "  1. 拉代码：  git clone ssh://git@ssh.github.com:443/liyunlong136/liyunlong.git /opt/modelpick/repo"
echo "  2. 配环境：  cp /opt/modelpick/repo/deploy/.env.example /opt/modelpick/repo/deploy/.env && nano ... "
echo "  3. 启动：    cd /opt/modelpick/repo && docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build"
echo "  4. 验证：    curl http://127.0.0.1:8787/health"
