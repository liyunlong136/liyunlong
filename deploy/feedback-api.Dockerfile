# 模选 ModelPick · 反馈 API 镜像
#
# 只带 Node 运行时与反馈接口所需的依赖，体积小、构建快。
# 用 node:22-alpine（长期支持版，与项目 engines.node>=18 兼容）。

FROM node:22-alpine

WORKDIR /app

# 先只拷依赖清单，命中 Docker 层缓存
COPY server/package.json ./server/package.json
RUN cd server && npm install --omit=dev --no-audit --no-fund

# 再拷代码
COPY server/ ./server/

ENV NODE_ENV=production
EXPOSE 8787

# 用 node 直接跑，不装额外进程管理器；
# 容器重启策略交给 compose 的 restart: always
CMD ["node", "server/app.js"]
