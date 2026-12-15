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
