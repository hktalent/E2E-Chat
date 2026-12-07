/**
 * 用 ffprobe 探测源的编码，决定「直通」还是「转码」。
 * go2rtc 的关键优化就是：能看到 H.264 就绝不转码。
 *
 * 结果带 5 分钟缓存，同一路源不会反复探测；探测失败按「未知」处理（走转码兜底）。
 */
const { execFile } = require('child_process');
const cfg = require('./config');

const CACHE_MS = 5 * 60 * 1000;
const cache = new Map();

function maskUrl(u) {
  return String(u || '').replace(/\/\/([^:@/]+):([^@/]*)@/, '//$1:***@');
}

function probeRaw(url, timeout = 6000) {
  return new Promise((resolve) => {
    const args = [
      '-v', 'error',
      '-print_format', 'json',
      '-show_streams',
      '-show_format'
    ];
    if (/^rtsp:/i.test(url)) args.push('-rtsp_transport', cfg.rtspTransport, '-timeout', String(cfg.connectTimeoutUs));
    args.push(url);

    execFile(cfg.ffprobe, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      if (err) return resolve(null);
      try {
        const j = JSON.parse(stdout || '{}');
        const streams = j.streams || [];
        const v = streams.find((s) => s.codec_type === 'video');
        const a = streams.find((s) => s.codec_type === 'audio');
        if (!v) return resolve(null);
        resolve({
          vcodec: (v.codec_name || '').toLowerCase(),
          acodec: a ? (a.codec_name || '').toLowerCase() : '',
          width: v.width || 0,
          height: v.height || 0,
          fps: v.avg_frame_rate || v.r_frame_rate || '',
          pixFmt: v.pix_fmt || '',
          profile: v.profile || ''
        });
      } catch (e) {
        resolve(null);
      }
    });
  });
}

async function probe(url) {
  const key = String(url);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.ts < CACHE_MS) return hit.info;

  const info = await probeRaw(url);
  cache.set(key, { ts: Date.now(), info });
  if (!info) console.log('[video] probe 失败或非视频源: ' + maskUrl(url));
  else console.log('[video] probe ' + maskUrl(url) + ' -> ' + info.vcodec + ' ' + info.width + 'x' + info.height + (info.acodec ? ' +' + info.acodec : ''));
  return info;
}

/** 浏览器可直接播的编码：H.264 + （无音轨 或 AAC） */
function browserSafe(info) {
  if (!info) return false;
  const vOk = info.vcodec === 'h264';
  const aOk = !info.acodec || info.acodec === 'aac';
  return vOk && aOk;
}

function clear(url) {
  if (url) cache.delete(String(url));
  else cache.clear();
}

module.exports = { probe, probeRaw, browserSafe, maskUrl, clear };
