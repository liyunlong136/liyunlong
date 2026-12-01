# 阿里云 ECS + Umami 匿名统计部署包

## 前提

- Ubuntu 22.04 / 24.04
- 2 核 2G 以上
- 域名：analytics.myaskmate.com
- 大陆地域需要 ICP 备案；香港地域不需要

## 1. 服务器初始化

    ssh root@你的服务器IP
    adduser deploy
    usermod -aG sudo deploy
    apt update && apt upgrade -y
    apt install -y docker.io docker-compose-plugin nginx certbot python3-certbot-nginx ufw fail2ban
    systemctl enable --now docker nginx

## 2. 防火墙

    ufw allow 22/tcp
    ufw allow 80/tcp
    ufw allow 443/tcp
    ufw enable

不要开放 3000 / 5432。

## 3. 上传本目录

把 docker-compose.yml、.env.example、nginx.conf 上传到：

    /opt/umami/

复制环境变量：

    cd /opt/umami
    cp .env.example .env
    nano .env

用 openssl rand -base64 32 生成随机值，填进去。

## 4. 启动 Umami

    cd /opt/umami
    docker compose up -d
    docker compose ps
    curl http://127.0.0.1:3000

## 5. Nginx + HTTPS

    sudo cp /opt/umami/nginx.conf /etc/nginx/sites-available/umami
    sudo ln -s /etc/nginx/sites-available/umami /etc/nginx/sites-enabled/umami
    sudo nginx -t
    sudo systemctl reload nginx
    sudo certbot --nginx -d analytics.myaskmate.com

## 6. 初始化 Umami

打开 https://analytics.myaskmate.com

默认账号：admin / umami

第一件事：改密码。

然后 Add website，Domain 填 myaskmate.com，复制 Website ID。

## 7. 主站接入（先测试，不急着上线）

在 index.html 的 </body> 前加：

    <script defer
      src="https://analytics.myaskmate.com/script.js"
      data-website-id="你的 Website ID"
      data-domains="myaskmate.com">
    </script>

先确认 Umami Realtime 出现 page_view，再接事件。

## 8. 隐私说明

上线统计前必须改关于页：

我们使用匿名事件统计，了解页面访问和核心功能使用情况，例如是否点击生成、是否复制提示词。统计不记录你输入的问题、上传的文件或 API Key，不用于广告，也不跨站追踪。

## 9. 不要做

- 不要把 3000/5432 开到公网
- 不要把问题正文/文件/Key 发给统计接口
- 不要让统计失败影响主站
- 不要把统计和反馈身份关联

## 10. 备份

    docker exec umami-db pg_dump -U umami umami > backup-$(date +%F).sql

建议每天备份到本机或对象存储。