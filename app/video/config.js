/**
 * 视频/摄像头流配置（全部可用环境变量覆盖，默认值保证零配置可跑）。
 *
 * 设计参考 go2rtc：按需启动、单源单进程、H.264 直通（不转码）、空闲自动回收、
 * 断流自动重连。所有开关默认值都偏保守，不改变既有行为。
 */
const path = require('path');

function num(v, d) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
}
function bool(v, d) {
  if (v === undefined || v === null || v === '') return d;
  return !/^(0|false|no|off)$/i.test(String(v));
}

const appRoot = path.join(__dirname, '..');

const cfg = {
  // 分片目录（不放在 static 下，由路由按需返回，便于统一 no-cache 与清理）
  dir: process.env.VIDEO_DIR || path.join(appRoot, 'vt'),
  ffmpeg: process.env.FFMPEG_BIN || 'ffmpeg',
  ffprobe: process.env.FFPROBE_BIN || 'ffprobe',

  // HLS 参数：1 秒分片 + 6 片窗口 ≈ 3~5 秒延迟（原来 2s x 10 片 ≈ 8~10 秒）
  hlsTime: num(process.env.VIDEO_HLS_TIME, 1),
  hlsListSize: num(process.env.VIDEO_HLS_LIST_SIZE, 6),

  // 无人观看多久后停掉进程（默认 60 秒；0 表示常驻不停）
  idleMs: num(process.env.VIDEO_IDLE_MS, 60000),
  // 同时在跑的源上限，防止被刷爆 CPU
  maxStreams: num(process.env.VIDEO_MAX_STREAMS, 24),
  maxRetries: num(process.env.VIDEO_MAX_RETRIES, 8),

  // 拉流参数
  rtspTransport: process.env.VIDEO_RTSP_TRANSPORT || 'tcp',
  connectTimeoutUs: num(process.env.VIDEO_CONNECT_TIMEOUT_US, 8000000),

  // 直通策略：源是 H.264 就 -c:v copy（go2rtc 的核心优化）；设为 0 可强制转码
  passthrough: bool(process.env.VIDEO_PASSTHROUGH, true),
  // 需要转码时的最大高度（保持比例，绝不放大）
  maxHeight: num(process.env.VIDEO_MAX_HEIGHT, 720),
  crf: num(process.env.VIDEO_CRF, 28),

  // 断流重连退避（毫秒）
  retryDelays: (process.env.VIDEO_RETRY_DELAYS || '1000,2000,4000,8000,15000,30000')
    .split(',')
    .map((x) => num(x, 0))
    .filter((x) => x > 0),

  // 快照缓存时间
  snapshotCacheMs: num(process.env.VIDEO_SNAPSHOT_CACHE_MS, 2000),
  // WebRTC(rtsp2rtc) 外部服务地址；不配置就完全不启用，不影响 HLS 播放
  webrtcEndpoint: process.env.VIDEO_WEBRTC_ENDPOINT || '',
  // 默认演示地址（不再硬编码任何账号密码）
  defaultUrl: process.env.RTSP_DEFAULT_URL || ''
};

// 运行环境自检：没有 ffmpeg 时视频功能给出明确提示，不影响其它功能
let hasFfmpeg = false;
try {
  hasFfmpeg = require('child_process').spawnSync(cfg.ffmpeg, ['-version'], { stdio: 'ignore' }).status === 0;
} catch (e) {
  hasFfmpeg = false;
}
cfg.hasFfmpeg = hasFfmpeg;
if (!hasFfmpeg) console.warn('[video] 未找到 ffmpeg（' + cfg.ffmpeg + '），视频功能将不可用，其余功能不受影响');

module.exports = cfg;
