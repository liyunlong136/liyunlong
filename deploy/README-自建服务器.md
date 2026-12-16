# 模选 ModelPick · 自建服务器部署手册

> 目标机器：阿里云 ECS · 华中1（武汉）A · 2核2G `ecs.e-c1m1.large` · **Ubuntu 26.04** ·
> ESSD Entry 40GiB · 峰值 5Mbps · 包年包月 · 到期 2027-12-15
> 公网 IP：`8.162.13.225`　主网卡 IP：`172.20.164.209`　实例 ID：`i-n4a1xw79yjkw4wk2e9o7Z`
> 用途：跑**反馈 API + 匿名统计**（主站暂时留在 Netlify）
> 配套代码：本仓库 `deploy/` 与 `server/`

> ⚠️ **镜像实际是 Ubuntu 26.04（codename `resolute`），不是 24.04**。
> 已实测 Docker 官方仓库**已支持 resolute**（2026-12-15 当天还在更新），所以能用。
> `deploy/setup-server.sh` 里会自动读 `$VERSION_CODENAME`，不用手改。

> ⚠️ **这台机的网络限制（2026-12-16 实测，踩坑记录）**：
> ```
> ❌ registry-1.docker.io   manifest 超时
> ❌ auth.docker.io         token 拿不到 → Docker Hub 镜像全拉不动
> ❌ download.docker.com    连不上 → Docker CE 改用 mirrors.aliyun.com
> ❌ pkg.cloudflare.com     .deb 地址 404
> ❌ GitHub Release 直连    180 秒只下 249KB/40MB
> ✅ mirrors.aliyun.com/docker-ce          装 Docker CE（含 resolute）
> ✅ public.ecr.aws/docker/library/*       拉 Docker Hub 镜像（1.1 MB/s，快 58 倍）
> ✅ ghcr.io                               能连，但只有 ~20 KB/s（Umami 304MB 要 4 小时）
> ✅ gh-proxy.com / ghfast.top            GitHub Release 代理
> ✅ docker.m.daocloud.io                 Docker Hub 代理
> ```
> 上面这些**都已写进 `deploy/setup-server.sh` 与 `deploy/docker-compose.yml`**，照着做就行。

---

## 〇、先装 SSH 密钥（否则连不上）

本机公钥（阿里云控制台 → 实例 → 「远程连接」→ 执行命令）：

```
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMqoPiJYHUfcA3EJGGq/RsGdGdGhXNB1aKL7ssjWgWLw 13208789560@163.com
```

在控制台的「远程连接」终端里执行：

```bash
mkdir -p ~/.ssh && chmod 700 ~/.ssh && \
echo 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMqoPiJYHUfcA3EJGGq/RsGdGdGhXNB1aKL7ssjWgWLw 13208789560@163.com' >> ~/.ssh/authorized_keys && \
chmod 600 ~/.ssh/authorized_keys && echo 'KEY INSTALLED'
```

之后本机已配好别名，直接连：

```bash
ssh aliyun-modelpick
```

---

## 零、先看这里：整体架构

```
访客浏览器
   │
   │  ① 反馈提交（POST /api/feedback）
   ▼
https://myaskmate.com  ──→  Netlify（主站，仍是 git push 自动部署）
   │
   │  ② 反代
   ▼
feedback.myaskmate.com  ──→  Nginx ──→ 127.0.0.1:8787  feedback-api（Docker）
                                              │
                                              ▼
                                        PostgreSQL（Docker，127.0.0.1:5432）

analytics.myaskmate.com ──→  Nginx ──→ 127.0.0.1:3000  Umami（Docker）
```

**为什么主站先不搬过来**：
- ICP 备案要等实例买满 3 个月 + 7-20 工作日审核
- 备案期间未备案域名无法对外服务
- 反馈与统计走独立子域名，**跟主站部署完全解耦** —— 主站继续 `git push` 自动上线

---

## 一、下单后立刻在控制台做（不用 SSH）

### 1.1 申请备案服务码（越早越好）

```
阿里云控制台 → 备案 → 申请备案服务码 → 选择这台 ECS 实例 → 提交
→ 审核通过后会给你一个备案服务码（一个实例一个码）
```

> 现在就能申请，不用等满 3 个月 —— 满 3 个月是**提交备案申请**的限制，不是申请服务码的限制。
> 但备案服务码本身有有效期（通常 1 个月），到提交备案时可能需要重新申请。

### 1.2 安全组开放端口

```
ECS 控制台 → 实例 → 安全组 → 配置规则 → 入方向 → 手动添加

TCP  22    来源 你的IP/32      SSH
TCP  80    来源 0.0.0.0/0      HTTP
TCP  443   来源 0.0.0.0/0      HTTPS
```

**不要开放 3000 / 5432** —— PostgreSQL 和 Umami 只在本机监听，由 Nginx 反代出去。

### 1.3 记下公网 IP

```
ECS 控制台 → 实例详情 → 公网 IPv4 地址
```

---

## 二、初始化环境（一键脚本）

本机已配好 SSH 别名 `aliyun-modelpick`。拉代码并跑初始化脚本：

```bash
# ① 在本机：拉代码到服务器
ssh aliyun-modelpick 'mkdir -p /opt/modelpick'
# 用 git clone 或 scp 都行：
ssh aliyun-modelpick 'cd /opt/modelpick && git clone ssh://git@ssh.github.com:443/liyunlong136/liyunlong.git repo'

# ② 跑初始化（装 Docker/Nginx/certbot、配 ufw、建 deploy 用户）
ssh aliyun-modelpick 'bash -s' < deploy/setup-server.sh
```

脚本做五件事：

```
1. 打印系统信息（确认 codename 与 Node 版本）
2. 装 Docker（用官方源，自动适配 $VERSION_CODENAME；失败会回退 apt 的 docker.io）
3. 装 Nginx + certbot + fail2ban + rsync
4. 配 ufw（只开 22/80/443）
5. 建 deploy 用户（加入 sudo,docker 组）+ 复制 SSH 密钥
   + 写 2GiB 小机器的内存优化参数
```

跑完确认：

```bash
ssh aliyun-modelpick 'docker --version; docker compose version; nginx -v'
```

### 2.1 如果想手动来

```bash
ssh aliyun-modelpick
apt update && apt upgrade -y
apt install -y docker.io docker-compose-plugin nginx certbot python3-certbot-nginx ufw fail2ban rsync
systemctl enable --now docker nginx

ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw enable
```

> ⚠️ Ubuntu 26.04 的 apt 源里 `docker.io` 可能还没有对应包，
> 优先用 Docker 官方源（见 `setup-server.sh` 的做法）。

### 2.2 创建非 root 用户（日常操作用）

`setup-server.sh` 已经建好 `deploy` 用户并复制了密钥。手动做的话：

```bash
adduser deploy
usermod -aG sudo,docker deploy
mkdir -p /home/deploy/.ssh && cp ~/.ssh/authorized_keys /home/deploy/.ssh/
chown -R deploy:deploy /home/deploy/.ssh
```

---

## 三、部署代码

### 3.1 拉代码

```bash
mkdir -p /opt/modelpick && cd /opt/modelpick
git clone ssh://git@ssh.github.com:443/liyunlong136/liyunlong.git repo
cd repo && git checkout main
```

> ⚠️ 仓库里有 `datasets/`（22.9MB），服务器上用不到。拉完后可以删掉省空间：
> ```bash
> rm -rf repo/datasets
> ```

### 3.2 准备环境变量

```bash
cd /opt/modelpick/repo
cp deploy/.env.example deploy/.env
```

编辑 `deploy/.env`：

```bash
cd /opt/modelpick/repo/deploy
nano .env
```

填入：

```ini
# 生成两个随机值
#   openssl rand -base64 24
#   openssl rand -base64 32
POSTGRES_PASSWORD=<上面生成的第一段>
APP_SECRET=<上面生成的第二段>

ALLOWED_ORIGINS=https://myaskmate.com
FEEDBACK_DOMAIN=feedback.myaskmate.com
ANALYTICS_DOMAIN=analytics.myaskmate.com
```

### 3.3 启动

```bash
cd /opt/modelpick/repo

# ⚠️ 只起 db + feedback-api（Umami 的镜像在境内要拉 4 小时，先不急）
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build db feedback-api

# 看状态
docker compose -f deploy/docker-compose.yml ps
docker compose -f deploy/docker-compose.yml logs -f feedback-api
```

**Umami 放后台慢慢拉**（不占你时间，等它自己下完）：

```bash
nohup docker pull ghcr.io/umami-software/umami:postgresql-latest > /tmp/umami-pull.log 2>&1 &
# 下完之后再起
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d umami
```

**首次启动会自动建表**（compose 把 `server/schema-pg.sql` 挂到 Postgres 的 init 目录）。

验证：

```bash
curl http://127.0.0.1:8787/health
# 期望：{"ok":true,"db":"up"}

curl http://127.0.0.1:3000
# 期望：Umami 登录页
```

### 3.4 灌一条测试反馈

```bash
curl -X POST http://127.0.0.1:8787/api/feedback \
  -H 'Content-Type: application/json' \
  -H 'Origin: https://myaskmate.com' \
  -d '{"id":"fb_manual_test","text":"这是一条手动测试的反馈内容","type":"其他","rating":3}'
# 期望：{"ok":true}
```

查库确认：

```bash
docker exec -it mp-db psql -U modelpick -d modelpick -c \
  "SELECT id,type,rating,left(text,30) FROM feedback ORDER BY created_at DESC LIMIT 5;"
```

---

## 四、Nginx 反代 + HTTPS

### 4.1 配置

```bash
nano /etc/nginx/sites-available/modelpick
```

内容：

```nginx
# 反馈接口
server {
    listen 80;
    server_name feedback.myaskmate.com;
    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}

# 匿名统计后台
server {
    listen 80;
    server_name analytics.myaskmate.com;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

启用：

```bash
ln -s /etc/nginx/sites-available/modelpick /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
```

### 4.2 HTTPS（备案前先用 Cloudflare Tunnel，见第六节）

备案通过、域名解析到这台服务器之后：

```bash
certbot --nginx -d feedback.myaskmate.com -d analytics.myaskmate.com
```

---

## 五、接入主站

改 `assets/js/feedback-config.js`：

```js
window.MP_FEEDBACK = {
  endpoint: 'https://feedback.myaskmate.com/api/feedback',
  email: '13208789560@163.com',
  github: 'https://github.com/liyunlong136/liyunlong/issues/new'
};
```

> ⚠️ 改完要**同步到 `01-最终版本/`** 再部署，并同步 `04-文档/` 两处。

接入匿名统计（`index.html` 的 `</body>` 前）：

```html
<script defer
  src="https://analytics.myaskmate.com/script.js"
  data-website-id="你的 Umami Website ID"
  data-domains="myaskmate.com">
</script>
```

**Umami Website ID 在哪**：登录 Umami 后台 → Add website → 填 `myaskmate.com` → 复制 Website ID。

---

## 六、备案前的对外暴露：三条路

> ⚠️ **实测结论（2026-12-16）**：这台机器**只有 22 端口能通**，80/443/8787 全部被
> 阿里云拦截（未备案实例的封禁策略）。所以「备案前就用公网 IP 暴露服务」这条路**走不通**。

```
端口实测（从外部连 8.162.13.225）：
  22    通     ← SSH
  80    不通   ← 被阿里云封
  443   不通
  8787  不通
```

### 方案对比

| 方案 | 需要什么 | 代价 | 推荐 |
| --- | --- | --- | --- |
| **A. Cloudflare Tunnel** | 把 `myaskmate.com` 的 NS 改到 Cloudflare | ⚠️ **备案期间不能改** —— 备案要求域名在阿里云 | 备案前 |
| **B. 等备案**（3 个月 + 审核） | 什么都不用做 | 等 | **推荐终态** |
| **C. 主站一起搬到这台上** | 同 B | 要搭 CI/CD，丢 Netlify 自动部署 | 不建议 |

### 方案 A 细节：Cloudflare Tunnel

⚠️ **前提**：域名必须托管在 Cloudflare。你的域名现在在**阿里云**（`dns3/4.hichina.com`），
所以要用隧道，得先把 NS 改成 Cloudflare 的 —— **但这会跟备案冲突**（备案要求域名在阿里云）。

所以实际可行的顺序是：

```
备案期间（现在 → 3 个月后）
  → 域名 NS 保持在阿里云
  → 反馈接口只能本机访问 + 手动灌数据（curl 到 127.0.0.1:8787）
  → 或者：用 Netlify Forms 兜底（前端已支持，见 feedback.js 的三级降级）

备案通过后
  → 阿里云 DNS 加 A 记录：feedback → 8.162.13.225
  → certbot --nginx 签证书
  → Nginx 反代生效，反馈通道正式上线
```

### 如果你就是想现在就用隧道

那要付出改 NS 的代价，并且**备案要等 NS 改回来之后才能提交**（或做「接入备案」，
把域名从 Cloudflare 接入阿里云）。这条路更绕，不建议。

### 备选：Netlify Forms 兜底（**现在就能用，已验证开启**）

实测 `POST https://myaskmate.com/` → **200**，说明 Netlify Forms 的 form detection
**已经开好了**（不用再去后台点）。所以反馈从现在起就在收。

导出与分流：

```bash
# ① Netlify 控制台 → Forms → mp-feedback → Export → 下载 CSV
# ② 在本机跑分流
cd 模选ModelPick
node tools/feedback-from-netlify.mjs --file=~/Downloads/xxx.csv
# → 自动归类到「数据/引擎/交互/内容/功能」五桶
# → 直接指出该改哪个文件 + 按紧急度排序
# → 输出 docs/反馈待办.md
```

数据落在 Netlify Forms 后台（CSV 导出），而不是自建 PostgreSQL —— 等备案通过、
`endpoint` 指向自建接口后，数据自然就转到自建库里。

---

## 七、运维

### 7.1 备份（重要）

PostgreSQL 里有真实的用户反馈，**必须备份**。

```bash
cat > /opt/modelpick/backup.sh <<'EOF'
#!/bin/bash
set -e
cd /opt/modelpick
mkdir -p backups
STAMP=$(date +%F)
docker exec mp-db pg_dump -U modelpick modelpick | gzip > "backups/modelpick-$STAMP.sql.gz"
# 只保留最近 30 天
find backups -name '*.sql.gz' -mtime +30 -delete
EOF
chmod +x /opt/modelpick/backup.sh
```

加到定时任务：

```bash
crontab -e
# 每天 03:17 备份（避开整点，减少与其他任务撞车）
17 3 * * * /opt/modelpick/backup.sh >> /var/log/modelpick-backup.log 2>&1
```

把备份同步到本机或对象存储（阿里云 OSS）：

```bash
# 简单做法：另开一个 cron，用 rsync 推
```

### 7.2 磁盘监控

40GiB 有点紧，定期看看：

```bash
docker exec mp-db psql -U modelpick -d modelpick -c \
  "SELECT pg_size_pretty(pg_database_size('modelpick'));"
df -h
```

### 7.3 看反馈

```sql
-- 最近 20 条
SELECT created_at, type, rating, model, left(text, 60) AS text
FROM feedback ORDER BY created_at DESC LIMIT 20;

-- 按类型统计
SELECT type, count(*) FROM feedback GROUP BY type ORDER BY 2 DESC;

-- 被投诉最多的模型（数据纠错信号）
SELECT model, count(*) FROM feedback
WHERE type = '数据纠错' AND model <> ''
GROUP BY model ORDER BY 2 DESC LIMIT 10;
```

---

## 八、常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| `curl /health` 返回 503 | 数据库连不上 | `docker compose logs db` 看日志；确认 `.env` 里密码一致 |
| 反馈返回 403 | Origin 不在 `ALLOWED_ORIGINS` | 检查 `.env` 的 `ALLOWED_ORIGINS`，改后 `docker compose up -d` |
| 反馈返回 429 | 触发限流（IP 每日 10 次） | 正常。等次日，或调 `feedback-core.mjs` 的 `RATE_LIMIT` |
| Nginx 502 | 上游容器没起 | `docker compose ps` 看状态 |
| 提交成功但查不到记录 | 连的是别的库 | `docker exec mp-db psql -U modelpick -d modelpick -c "SELECT count(*) FROM feedback;"` |
| 备案提交被拒 | 域名未在阿里云 / 实例不满 3 个月 | 对照控制台的备案要求逐条查 |

---

## 九、不要做

- ❌ 不要把 3000 / 5432 开到公网（只走 Nginx 反代）
- ❌ 不要把问题正文、文件、API Key 发给统计接口
- ❌ 不要让统计或反馈服务故障影响主站（主站在 Netlify，天然隔离）
- ❌ 不要把 `.env` 提交到 git（`.gitignore` 已排除）
- ❌ 不要在没有备份的情况下改数据库结构
