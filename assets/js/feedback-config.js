/* 反馈配置：默认本地保存 + 邮件/GitHub 发送。
   如果部署了表单服务/Worker，把 endpoint 填上即可直传；
   email / github 是当前可直接使用的真实反馈渠道。

   12-16 状态：自建服务器已就绪（阿里云 ECS · 华中1 · 8.162.13.225），
   反馈接口在服务器本机跑通了（127.0.0.1:8787 → PostgreSQL，health 正常）。

   ⚠️ 但 endpoint 暂时留空，原因：
      · 域名 myaskmate.com 的 DNS 在阿里云（备案要求），不是 Cloudflare
      · 未备案的阿里云实例，80/443 等 Web 端口会被封（实测只有 22 通）
      · 所以 feedback.myaskmate.com 现在还访问不了
      → 填了会让前端提交失败。前端有三级降级（Worker > Netlify Forms > 本地草稿），
        留空时走 Netlify Forms，备案通过后再填这里，数据就转到自建 PostgreSQL。

   什么时候填：备案通过 + 阿里云 DNS 加 A 记录 feedback → 8.162.13.225 之后。 */
window.MP_FEEDBACK = {
  endpoint: '',
  email: '13208789560@163.com',
  github: 'https://github.com/liyunlong136/liyunlong/issues/new'
};
