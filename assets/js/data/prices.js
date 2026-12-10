/* 自动生成：node tools/sync-prices.mjs --apply */
window.MP_PRICES = {
  "updatedAt": "2026-12-10T09:32:18.929Z",
  "fx": 7.1,
  "entries": {
    "glm-5.3": {
      "priceIn": 8,
      "priceOut": 28,
      "source": "zhipu",
      "conf": "official",
      "note": "每日同步：智谱官方价"
    },
    "glm-5.3-flash": {
      "priceIn": 0.8,
      "priceOut": 2.8,
      "source": "volc",
      "conf": "official",
      "note": "每日同步：火山方舟在线推理价"
    },
    "glm-5.3-flashx": {
      "priceIn": 2,
      "priceOut": 7,
      "source": "zhipu",
      "conf": "official",
      "note": "每日同步：智谱官方价"
    },
    "glm-5.2": {
      "priceIn": 8,
      "priceOut": 28,
      "source": "volc",
      "conf": "official",
      "note": "每日同步：火山方舟在线推理价"
    },
    "glm-5.1": {
      "priceIn": 6,
      "priceOut": 24,
      "source": "zhipu",
      "conf": "official",
      "note": "每日同步：智谱官方价"
    },
    "doubao-seed-2.1-pro": {
      "priceIn": 6,
      "priceOut": 30,
      "source": "volc",
      "conf": "official",
      "note": "每日同步：火山方舟在线推理价"
    },
    "doubao-seed-2.1-lite": {
      "priceIn": 0.8,
      "priceOut": 2.7,
      "source": "volc",
      "conf": "official",
      "note": "每日同步：火山方舟在线推理价"
    },
    "doubao-seed-2.1-turbo": {
      "priceIn": 3,
      "priceOut": 15,
      "source": "volc",
      "conf": "official",
      "note": "每日同步：火山方舟在线推理价"
    },
    "doubao-seed-2-code": {
      "priceIn": 3.2,
      "priceOut": 16,
      "source": "volc",
      "conf": "official",
      "note": "每日同步：火山方舟在线推理价"
    },
    "kimi-k3.1-pro": {
      "priceIn": 13,
      "priceOut": 68,
      "source": "volc",
      "conf": "official",
      "note": "每日同步：火山方舟在线推理价"
    },
    "deepseek-flash": {
      "priceIn": 1.065,
      "priceOut": 4.26,
      "source": "deepseek",
      "conf": "official",
      "note": "每日同步：官方 USD 价 × 7.1（空闲时段）"
    },
    "deepseek-v4-pro": {
      "priceIn": 4.686,
      "priceOut": 14.058,
      "source": "deepseek",
      "conf": "official",
      "note": "每日同步：官方 USD 价 × 7.1（空闲时段）"
    },
    "hunyuan-a13b": {
      "priceIn": 0.5,
      "priceOut": 2,
      "source": "hunyuan",
      "conf": "official",
      "note": "每日同步：腾讯云刊例价"
    },
    "glm-ocr": {
      "priceIn": 0.2,
      "priceOut": 0.2,
      "source": "zhipu",
      "conf": "official",
      "note": "每日同步：智谱官方价"
    },
    "glm-5v-turbo": {
      "priceIn": 5,
      "priceOut": 22,
      "source": "zhipu",
      "conf": "official",
      "note": "每日同步：智谱官方价"
    },
    "doubao-seed-evolving": {
      "priceIn": 6,
      "priceOut": 30,
      "source": "volc",
      "conf": "official",
      "note": "每日同步：火山方舟在线推理价"
    },
    "doubao-seed-2.0-mini": {
      "priceIn": 0.2,
      "priceOut": 2,
      "source": "volc",
      "conf": "official",
      "note": "每日同步：火山方舟在线推理价"
    },
    "doubao-seed-2.0-pro": {
      "priceIn": 3.2,
      "priceOut": 16,
      "source": "volc",
      "conf": "official",
      "note": "每日同步：火山方舟在线推理价"
    },
    "doubao-seed-2.0-lite": {
      "priceIn": 0.6,
      "priceOut": 3.6,
      "source": "volc",
      "conf": "official",
      "note": "每日同步：火山方舟在线推理价"
    },
    "minimax-m4": {
      "priceIn": 5,
      "priceOut": 20,
      "source": "minimax",
      "conf": "official",
      "note": "每日同步：MiniMax 官方定价页（≤512k 档原价）"
    },
    "minimax-m3.1-flash": {
      "priceIn": 1,
      "priceOut": 4,
      "source": "minimax",
      "conf": "official",
      "note": "每日同步：MiniMax 官方定价页（≤512k 档原价）"
    },
    "minimax-m3": {
      "priceIn": 4.2,
      "priceOut": 16.8,
      "source": "minimax",
      "conf": "official",
      "note": "每日同步：MiniMax 官方定价页（≤512k 档原价）"
    }
  },
  "sources": [
    {
      "id": "zhipu",
      "name": "智谱开放平台",
      "url": "https://docs.bigmodel.cn/cn/guide/start/pricing.md",
      "ok": true,
      "count": 7,
      "fetchedAt": "2026-12-10T09:32:13.184Z"
    },
    {
      "id": "volc",
      "name": "火山方舟",
      "url": "https://ark.volcengine.com/region:cn-beijing/docs/model-pricing.md",
      "ok": true,
      "count": 10,
      "fetchedAt": "2026-12-10T09:32:13.652Z"
    },
    {
      "id": "deepseek",
      "name": "DeepSeek 官方",
      "url": "https://api-docs.deepseek.com/quick_start/pricing",
      "ok": true,
      "count": 2,
      "fetchedAt": "2026-12-10T09:32:14.386Z"
    },
    {
      "id": "hunyuan",
      "name": "腾讯混元",
      "url": "https://cloud.tencent.com/document/product/1729/97731",
      "ok": true,
      "count": 1,
      "fetchedAt": "2026-12-10T09:32:15.035Z"
    },
    {
      "id": "minimax",
      "name": "MiniMax 官方",
      "url": "https://platform.minimaxi.com/document/price",
      "ok": true,
      "count": 3,
      "fetchedAt": "2026-12-10T09:32:17.117Z"
    },
    {
      "id": "openrouter",
      "name": "OpenRouter 聚合定价",
      "url": "https://openrouter.ai/api/v1/models",
      "ok": false,
      "count": 0,
      "fetchedAt": "2026-12-10T09:32:18.928Z"
    }
  ]
};
