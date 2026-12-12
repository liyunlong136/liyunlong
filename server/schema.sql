/* Cloudflare D1 数据表定义（2026-12-12）
 *
 * 用途：反馈数据的正式落库位置。Netlify Forms 适合快速验证，
 *       但没有 IP 限流与蜜罐，长期用 D1 更稳。
 *
 * 部署步骤：
 *   npx wrangler d1 create modelpick-db                  # 记下 database_id
 *   npx wrangler d1 execute modelpick-db --file=server/schema.sql
 *   npx wrangler kv namespace create MP_KV               # 限流计数用
 *   npx wrangler deploy
 *
 * 说明：worker.js 里的 INSERT 字段与本表一致，改动时两边都要改。
 */

CREATE TABLE IF NOT EXISTS feedback (
  id          TEXT PRIMARY KEY,          -- 前端生成的 fb_xxx
  type        TEXT NOT NULL DEFAULT '',  -- 体验问题 / 功能建议 / 数据纠错 / 提示词建议 / 其他
  rating      INTEGER NOT NULL DEFAULT 0,  -- 0-5，可选
  text        TEXT NOT NULL,             -- 正文，5-2000 字
  contact     TEXT NOT NULL DEFAULT '',  -- 联系方式，可选
  page        TEXT NOT NULL DEFAULT '',  -- 提交时所在页面
  model       TEXT NOT NULL DEFAULT '',  -- 提交时打开的模型
  meta        TEXT NOT NULL DEFAULT '',  -- 设备信息 JSON（用户勾选才带）
  ua          TEXT NOT NULL DEFAULT '',  -- User-Agent
  ip_hash     TEXT NOT NULL DEFAULT '',  -- IP 的按天哈希（不可逆，仅用于限流去重）
  created_at  TEXT NOT NULL              -- ISO 时间戳
);

-- 按模型查（将来做「某个模型收到多少反馈」）
CREATE INDEX IF NOT EXISTS idx_feedback_model ON feedback(model);
-- 按类型查（将来做「最常见的问题类型」）
CREATE INDEX IF NOT EXISTS idx_feedback_type ON feedback(type);
-- 按时间倒序（后台看最新）
CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback(created_at DESC);
