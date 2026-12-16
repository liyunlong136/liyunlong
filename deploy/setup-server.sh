#!/usr/bin/env bash
# 模选 ModelPick · 服务器环境初始化（Ubuntu 24.04 / 26.04 通用）
#
# 用法：
#   scp deploy/setup-server.sh aliyun-modelpick:/tmp/setup-server.sh
#   ssh aliyun-modelpick 'bash /tmp/setup-server.sh'
#
# ⚠️ 网络现实（2026-12-15 实测这台机器）：
#   ✅ mirrors.cloud.aliyuncs.com   （apt 源，已配好）
#   ✅ mirrors.aliyun.com/docker-ce   （Docker CE 镜像，含 resolute/26.04）
#   ✅ docker.m.daocloud.io           （Docker Hub 代理，官方 registry 被墙）
#   ❌ download.docker.com            （连不上）
#   ❌ registry-1.docker.io           （连不上）
#   所以：Docker 源用阿里云镜像，拉镜像用 DaoCloud 代理。
set -euo pipefail

CODENAME=$(. /etc/os-release && echo "$VERSION_CODENAME")
echo "系统: $(. /etc/os-release && echo "$PRETTY_NAME")  codename: $CODENAME"

echo ""
echo "===== 1/5 基础软件 ====="
apt update -qq
apt install -y ca-certificates curl gnupg nginx certbot python3-certbot-nginx ufw fail2ban rsync git

echo ""
echo "===== 2/5 安装 Docker（用阿里云镜像源）====="
install -m 0755 -d /etc/apt/keyrings
DOCKER_CE_MIRROR="https://mirrors.aliyun.com/docker-ce/linux/ubuntu"

# 依次试几个镜像站，第一个能用的就用
for m in \
  "https://mirrors.aliyun.com/docker-ce/linux/ubuntu" \
  "https://mirrors.tuna.tsinghua.edu.cn/docker-ce/linux/ubuntu" \
  "https://download.docker.com/linux/ubuntu" ; do
  echo "  试 $m"
  if curl -fsSL --max-time 20 "$m/gpg" -o /etc/apt/keyrings/docker.asc; then
    DOCKER_CE_MIRROR="$m"
    chmod a+r /etc/apt/keyrings/docker.asc
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] $m $CODENAME stable" > /etc/apt/sources.list.d/docker.list
    apt update -qq
    if apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin; then
      echo "  ✓ Docker 装好了（源：$m）"
      break
    fi
  fi
  echo "  跳过"
done

# 官方源和镜像站都不行 → 回退到 apt 的 docker.io
if ! command -v docker >/dev/null 2>&1; then
  echo "[warn] Docker CE 装不上，回退到 apt 的 docker.io"
  apt install -y docker.io docker-compose-v2 || apt install -y docker.io
fi

systemctl enable --now docker
systemctl enable --now nginx

echo ""
echo "===== 3/5 配置 Docker 镜像加速（官方 registry 连不上，必须配代理）====="
# 实测：registry-1.docker.io 返回 000（连接失败），docker.m.daocloud.io 返回 401（正常，需认证）
mkdir -p /etc/docker
cat > /etc/docker/daemon.json <<'EOF'
{
  "registry-mirrors": [
    "https://docker.m.daocloud.io",
    "https://dockerproxy.com"
  ],
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
EOF
systemctl restart docker

echo ""
echo "===== 4/5 版本确认 ====="
docker --version
(docker compose version && echo "compose v2 插件 OK") || echo "⚠️ 没有 compose v2 插件"
nginx -v 2>&1
echo "--- 拉个镜像试试（验证 registry 代理生效）---"
docker pull alpine:latest && docker rmi alpine:latest && echo "✓ 镜像拉取正常" || echo "⚠️ 镜像拉取失败，需检查 daemon.json"

echo ""
echo "===== 5/5 防火墙与用户 ====="
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
ufw status verbose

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

# 2GiB 小机器的内存优化（保留 swap，别用阿里云那个「开启内存优化」）
cat > /etc/sysctl.d/99-modelpick.conf <<'EOF'
vm.swappiness = 10
vm.overcommit_memory = 1
EOF
sysctl --system >/dev/null 2>&1 || true

echo ""
echo "===== 6/6 装 cloudflared（备案前用隧道暴露服务）====="
if ! command -v cloudflared >/dev/null 2>&1; then
  # ⚠️ pkg.cloudflare.com 的 .deb 地址已失效（404），且 GitHub Release 直连极慢
  #    （实测 180 秒只下了 249KB/40MB）→ 优先用国内代理
  CF_ARCH=$(uname -m); [ "$CF_ARCH" = "aarch64" ] && CF_ARCH="arm64"
  CF_FILE="cloudflared-linux-${CF_ARCH}"
  for M in \
    "https://gh-proxy.com/https://github.com/cloudflare/cloudflared/releases/latest/download/${CF_FILE}" \
    "https://ghfast.top/https://github.com/cloudflare/cloudflared/releases/latest/download/${CF_FILE}" \
    "https://github.com/cloudflare/cloudflared/releases/latest/download/${CF_FILE}" ; do
    echo "  试 $M"
    if curl -fsSL --max-time 300 -o /usr/local/bin/cloudflared "$M"; then
      chmod +x /usr/local/bin/cloudflared
      echo "  ✓ 装好了"
      break
    fi
  done
fi
cloudflared --version 2>&1 | head -1

echo ""
echo "===== 完成 ====="
cat <<'EOF'
下一步（在服务器上）：
  1. 拉代码： cd /opt/modelpick && git clone --depth 1 https://github.com/liyunlong136/liyunlong.git repo
  2. 配环境： cd /opt/modelpick/repo && cp deploy/.env.example deploy/.env && nano deploy/.env
  3. 启动：   cd /opt/modelpick/repo && docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build db feedback-api
  4. 验证：   curl http://127.0.0.1:8787/health     → {"ok":true,"db":"up"}

⚠️ 拉镜像注意（这台机的实测）：
  · Docker Hub（registry-1.docker.io / auth.docker.io）在境内连不上
    → node 基础镜像用 public.ecr.aws/docker/library/node:22-alpine
  · ghcr.io 能连但只有 ~20KB/s，Umami 304MB 要 4 小时
    → 先只起 db + feedback-api，Umami 放后台慢慢拉
  · postgres:16-alpine 能正常拉

⚠️ 备案前想立刻对外服务，用 Cloudflare Tunnel：
  cloudflared tunnel login          # 浏览器授权（在服务器上跑，会给链接）
  cloudflared tunnel create modelpick
  cloudflared tunnel route dns modelpick feedback.myaskmate.com
  cloudflared tunnel run modelpick
EOF
