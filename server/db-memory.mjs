/**
 * 内存版数据库（仅测试用）
 *
 * 生产环境走 PostgreSQL（pg 驱动）；这里实现同样的 pool.query 接口，
 * 让 app.js 的 HTTP 逻辑可以脱离数据库测试。
 *
 * 用法：MP_DB_MODULE=./db-memory.mjs node server/app.js
 */
export function createPool() {
  const rows = [];

  return {
    /** 记录所有收到的查询与参数，测试用来断言落库内容 */
    _rows: rows,
    async query(sql, params) {
      // 只处理 INSERT：把参数存下来
      if (/^\s*INSERT/i.test(sql)) {
        rows.push({ sql, params });
        return { rowCount: 1, rows: [] };
      }
      // 健康检查用的 SELECT 1
      if (/SELECT\s+1/i.test(sql)) {
        return { rowCount: 1, rows: [{ '?column?': 1 }] };
      }
      return { rowCount: 0, rows: [] };
    },
    async end() {},
  };
}
