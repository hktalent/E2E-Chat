// TFJS WASM 后端静态资源兜底
// 页面里的 tfjs（v8.js 打包产物）会按脚本自身路径去请求 /js/tfjs-backend-wasm*.wasm，
// 而这些文件实际放在 static/model/ 下（404 会让 tfjs 静默退回 CPU 后端 —— 主线程跑 conv2d
// 直接把页面卡死、甚至把标签页跑崩）。这里把两类路径都兜住，避免再退化。
const path = require('path');
const fs = require('fs');

module.exports = function mountTfjsWasm(app, staticDir) {
  const modelDir = path.join(staticDir || path.join(__dirname, 'static'), 'model');
  app.get(/^\/js\/(tfjs-backend-wasm[-\w]*\.wasm)$/, function (req, res, next) {
    const name = req.params[0];
    const file = path.join(modelDir, name);
    if (!fs.existsSync(file)) return next();
    res.setHeader('Content-Type', 'application/wasm');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    fs.createReadStream(file).on('error', next).pipe(res);
  });
};
