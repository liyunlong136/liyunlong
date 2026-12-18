/* 反馈数据表定义（PostgreSQL 版，自建服务器用）
 *
 * 与 server/schema.sql（D1 版，Cloudflare Workers）字段一一对应。
 * 字段名保持一致，这样两边数据可以直接互换/对比。
 *
 * 部署步骤（docker-compose 会自动执行本文件）：
 *   docker compose exec -T db psql -U modelpick -d modelpick < server/schema-pg.sql
 *
 * 说明：
 *   · IP 只存按天哈希，不可逆，仅用于限流去重
 *   · 不存问题正文以外的用户行为数据
 *   · created_at 用 timestamptz，对齐 D1 的 datetime('now')
 */

CREATE TABLE IF NOT EXISTS feedback (
  id          TEXT PRIMARY KEY,          -- 前端生成的 fb_xxx
  type        TEXT NOT NULL DEFAULT '',  -- 体验问题 / 功能建议 / 数据纠错 / 提示词建议 / 其他
  rating      INTEGER NOT NULL DEFAULT 0,-- 0-5，可空
  text        TEXT NOT NULL,             -- 正文，最多 2000 字
  contact     TEXT NOT NULL DEFAULT '',  -- 联系方式，可空
  page        TEXT NOT NULL DEFAULT '',  -- 提交时所在页面
  model       TEXT NOT NULL DEFAULT '',  -- 提交时打开的模型
  meta        TEXT NOT NULL DEFAULT '',  -- 设备信息 JSON（用户勾选才带）
  ua          TEXT NOT NULL DEFAULT '',  -- User-Agent
  ip_hash     TEXT NOT NULL DEFAULT '',  -- IP 的按天哈希（不可逆，仅用于限流去重）
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 按模型查（某个模型收到多少反馈）
CREATE INDEX IF NOT EXISTS idx_feedback_model ON feedback(model);
-- 按类型查（最常见的反馈类别）
CREATE INDEX IF NOT EXISTS idx_feedback_type ON feedback(type);
-- 按时间倒序（看最新）
CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback(created_at DESC);
-- 低评分优先（待处理清单）
CREATE INDEX IF NOT EXISTS idx_feedback_rating ON feedback(rating) WHERE rating > 0 AND rating <= 2;


-- ---------------------------------------------------------------------------
-- 匿名访问统计（12-17 新增）
--
-- ⚠️ 隐私边界：这张表**只允许**存下面这些字段。
--    前端多传的字段一律不存（服务端用白名单过滤，见 server/analytics-core.mjs）。
--    不存问题正文、不存上传文件、不存 API Key、不存反馈内容。
--
-- aid 是浏览器本地生成的随机 ID，不与任何账号关联、不跨站。
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS analytics (
  id            BIGSERIAL PRIMARY KEY,
  aid           TEXT NOT NULL DEFAULT '',  -- 浏览器本地随机 ID（不可逆关联到人）
  path          TEXT NOT NULL DEFAULT '',  -- 页面路径
  ref           TEXT NOT NULL DEFAULT '',  -- referrer（截断）
  lang          TEXT NOT NULL DEFAULT '',  -- 浏览器语言
  w             INTEGER,                   -- 视口宽
  dpr           NUMERIC(4,2),              -- 设备像素比
  ts            BIGINT,                    -- 客户端时间戳
  ip            TEXT NOT NULL DEFAULT '',  -- 来源 IP（用于去重计数，不做用户画像）
  ua            TEXT NOT NULL DEFAULT '',  -- User-Agent
  referrer_host TEXT NOT NULL DEFAULT '',  -- referrer 的 host（不带路径与参数）
  received_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 按天统计访问量
CREATE INDEX IF NOT EXISTS idx_analytics_received ON analytics(received_at DESC);
-- 按页面统计（看哪些页面有人看）
CREATE INDEX IF NOT EXISTS idx_analytics_path ON analytics(path);
-- 按匿名 ID 去重（算独立访客）
CREATE INDEX IF NOT EXISTS idx_analytics_aid ON analytics(aid);
