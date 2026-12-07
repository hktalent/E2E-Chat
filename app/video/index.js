/**
 * 视频路由：HLS 播放 + 状态/快照接口。
 * 兼容点：分片仍以 /vt/<id>/<id>.m3u8 暴露，前端一行代码都不用改。
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const hub = require('./hub');
const probe = require('./probe');

const ID_RE = /^[a-f0-9]{64}$/;

module.exports = function mount(app) {
  // 只对 /api/video 前缀解析 JSON，不影响全局
  app.use('/api/video', express.json({ limit: '32kb' }));
  const r = express.Router();

  /* ---------- HLS 分片服务 ---------- */
  r.get('/vt/:id/:file', (req, res) => {
    const { id, file } = req.params;
    if (!ID_RE.test(id)) return res.status(400).end('bad id');
    const ok = file === id + '.m3u8' || /^seg_\d+\.ts$/.test(file);
    if (!ok) return res.status(404).end('not found');

    const full = path.join(cfg.dir, id, file);
    if (!full.startsWith(path.join(cfg.dir, id) + path.sep)) return res.status(400).end('bad path');
    if (!fs.existsSync(full)) return res.status(404).end('not found');

    if (file.endsWith('.m3u8')) {
      // 播放列表必须不缓存，否则浏览器会一直播旧列表
      res.set('Content-Type', 'application/vnd.apple.mpegurl');
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    } else {
      res.set('Content-Type', 'video/mp2t');
      res.set('Cache-Control', 'public, max-age=30');
    }
    res.sendFile(full, (err) => {
      if (err && !res.headersSent) res.status(404).end('not found');
    });
  });

  /* ---------- 状态 ---------- */
  r.get('/api/video/streams', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, ...hub.stats(), list: hub.list() });
  });

  /* ---------- 打开/关闭 ---------- */
  r.post('/api/video/open', async (req, res) => {
    try {
      const url = String((req.body && req.body.url) || '').trim();
      if (!url) return res.status(400).json({ ok: false, error: '缺少 url' });
      if (!/^(rtsp|rtsps|http|https|rtmp|rtmps|file):\/\//i.test(url) && !/^\/.+/.test(url)) {
        return res.status(400).json({ ok: false, error: '仅支持 rtsp/rtsps/http/https/rtmp/file 源' });
      }
      const s = await hub.open(url, String((req.body && req.body.subscriber) || req.ip || 'api'));
      res.json({ ok: true, id: s.id, hls: '/vt/' + s.id + '/' + s.id + '.m3u8', state: s.state, viewers: s.viewers });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  r.post('/api/video/close', (req, res) => {
    const id = String((req.body && req.body.id) || '');
    if (!ID_RE.test(id)) return res.status(400).json({ ok: false, error: 'bad id' });
    const left = hub.release(id, String((req.body && req.body.subscriber) || req.ip || 'api'));
    res.json({ ok: true, viewers: left });
  });

  /* ---------- 单帧快照（列表预览/缩略图） ---------- */
  r.get('/api/video/frame.jpeg', async (req, res) => {
    const id = String(req.query.id || '');
    const url = String(req.query.url || '');
    const key = id || url;
    if (!key) return res.status(400).end('need id or url');
    try {
      const buf = await snapshotCached(key, () => hub.snapshot(id || url));
      res.set('Content-Type', 'image/jpeg');
      res.set('Cache-Control', 'public, max-age=' + Math.round(cfg.snapshotCacheMs / 1000));
      res.end(buf);
    } catch (e) {
      res.status(503).json({ ok: false, error: e.message });
    }
  });

  /* ---------- 探测（排障用） ---------- */
  r.get('/api/video/probe', async (req, res) => {
    const url = String(req.query.url || '');
    if (!url) return res.status(400).json({ ok: false, error: '缺少 url' });
    const info = await probe.probe(url);
    res.json({ ok: !!info, url: probe.maskUrl(url), info, browserSafe: probe.browserSafe(info), passthrough: !!(cfg.passthrough && info && info.vcodec === 'h264') });
  });

  app.use(r);
};

/* 快照短缓存，避免缩略图被反复触发解码 */
const snapCache = new Map();
function snapshotCached(key, fn) {
  const hit = snapCache.get(key);
  if (hit && Date.now() - hit.ts < cfg.snapshotCacheMs) return Promise.resolve(hit.buf);
  return fn().then((buf) => {
    snapCache.set(key, { ts: Date.now(), buf });
    if (snapCache.size > 64) snapCache.delete(snapCache.keys().next().value);
    return buf;
  });
}
