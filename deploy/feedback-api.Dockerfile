# 模选 ModelPick · 反馈 API 镜像
#
# 只带 Node 运行时与反馈接口所需的依赖，体积小、构建快。
#
# ⚠️ 基础镜像用 public.ecr.aws 而不是 Docker Hub：
#    国内阿里云 ECS 连不上 registry-1.docker.io 和 auth.docker.io
#    （实测：manifest 超时、token 拿不到），但 public.ecr.aws 通。
#    public.ecr.aws/docker/library/* 是 Docker Hub 官方镜像的 AWS 镜像，同内容。
#    想换回官方源：把下面这行改成 `FROM node:22-alpine`。
FROM public.ecr.aws/docker/library/node:22-alpine

WORKDIR /app

# 先只拷依赖清单，命中 Docker 层缓存
COPY server/package.json server/package-lock.json* ./server/
RUN cd server && npm install --omit=dev --no-audit --no-fund

# 再拷代码
COPY server/ ./server/

ENV NODE_ENV=production
EXPOSE 8787

# 用 node 直接跑，不装额外进程管理器；
# 容器重启策略交给 compose 的 restart: always
CMD ["node", "server/app.js"]
