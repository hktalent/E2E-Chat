/**
 * 视频流中心（go2rtc 思路的本地实现，零新增依赖）。
 *
 * 相比原实现的改进：
 *  1) 单源单进程：同一路 RTSP 被多人观看只跑一个 ffmpeg（原来按 URL 复用但删除逻辑会误杀别人）
 *  2) 零转码直通：源本身是 H.264 就 `-c:v copy`，CPU 从「满核转码」降到几乎为零
 *  3) 按需启动 + 空闲回收：没人看了 60 秒后自动停进程、删分片
 *  4) 断流自动重连：进程意外退出按 1→30 秒退避重启；播放列表长时间不更新也会被看门狗重启
 *  5) HLS 1 秒分片：延迟从 ~8 秒降到 ~3 秒
 *  6) 引用计数按「订阅者」管理：谁离开只释放自己的订阅，不会互相踩踏
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const cfg = require('./config');
const probe = require('./probe');

const streams = new Map(); // id -> Stream
const STALE_MS = 25000;    // 播放列表超过这个时间没更新，视为卡死
const WATCH_MS = 5000;

const hash = (url) => crypto.createHash('sha256').update(String(url)).digest('hex');

class Stream {
  constructor(id, url) {
    this.id = id;
    this.url = url;
    this.subs = new Set();
    this.state = 'idle';
    this.info = null;
    this.proc = null;
    this.startedAt = 0;
    this.restarts = 0;
    this.failCount = 0;
    this.stopping = false;
    this.ready = null;
    this.idleTimer = null;
    this.retryTimer = null;
    this.lastSegAt = 0;
    this.lastError = '';
    this.dir = path.join(cfg.dir, id);
    this.playlist = path.join(this.dir, id + '.m3u8');
  }

  get viewers() {
    return this.subs.size;
  }

  playlistAge() {
    try {
      const st = fs.statSync(this.playlist);
      return Date.now() - st.mtimeMs;
    } catch (e) {
      return Infinity;
    }
  }

  ensureDir() {
    try { fs.mkdirSync(this.dir, { recursive: true }); } catch (e) {}
  }

  cleanDir() {
    try { fs.rmSync(this.dir, { recursive: true, force: true }); } catch (e) {}
  }

  buildArgs() {
    const a = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
    if (/^rtsp:/i.test(this.url)) {
      a.push('-rtsp_transport', cfg.rtspTransport, '-timeout', String(cfg.connectTimeoutUs));
    }
    const isFile = /^file:/i.test(this.url) || /^\//.test(this.url);
    if (isFile) {
      // 本地文件/录像：按实时速率读，行为接近直播源（nobuffer 会抵消 -re，故不叠加）
      a.push('-re');
    } else {
      // 网络源低延迟输入（go2rtc 的做法：不缓冲、不预分析）
      a.push('-fflags', 'nobuffer+genpts', '-flags', 'low_delay', '-analyzeduration', '0', '-probesize', '1000000');
    }
    a.push('-i', this.url, '-map', '0:v:0');

    const info = this.info;
    const hasAudio = !!(info && info.acodec);
    if (hasAudio) a.push('-map', '0:a:0?');

    const safePix = !info || !info.pixFmt || info.pixFmt === 'yuv420p' || info.pixFmt === 'yuvj420p';
    const canCopy = cfg.passthrough && info && info.vcodec === 'h264' && safePix;

    if (canCopy) {
      a.push('-c:v', 'copy');
    } else {
      // 只在必要时转码：MJPEG/H.265/10bit 等浏览器不认的源
      a.push(
        '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency',
        '-crf', String(cfg.crf), '-g', '30', '-keyint_min', '30', '-sc_threshold', '0',
        '-pix_fmt', 'yuv420p',
        '-vf', `scale=-2:min(${cfg.maxHeight}\\,ih)`
      );
    }

    if (!hasAudio) a.push('-an');
    else if (info.acodec === 'aac') a.push('-c:a', 'copy');
    else a.push('-c:a', 'aac', '-b:a', '64k', '-ac', '1');

    a.push(
      '-f', 'hls',
      '-hls_time', String(cfg.hlsTime),
      '-hls_list_size', String(cfg.hlsListSize),
      '-hls_flags', 'delete_segments+independent_segments+omit_endlist',
      '-hls_segment_filename', path.join(this.dir, 'seg_%06d.ts'),
      this.playlist
    );
    return a;
  }

  async start() {
    if (this.proc || this.state === 'starting') return this.ready;
    this.stopping = false;
    this.state = 'probing';
    this.ensureDir();
    this.lastError = '';

    const info = await probe.probe(this.url);
    this.info = info;
    // 探测期间人已经走光了就别起了
    if (!this.subs.size) {
      this.state = 'idle';
      return false;
    }

    this.state = 'starting';
    this.startedAt = Date.now();
    const args = this.buildArgs();
    console.log('[video] start ' + this.id.slice(0, 8) + ' (' + (info ? info.vcodec : 'unknown') +
      (info && info.vcodec === 'h264' && cfg.passthrough ? ', 直通' : ', 转码') + ') ' + probe.maskUrl(this.url));

    let proc;
    try {
      proc = spawn(cfg.ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (e) {
      this.state = 'error';
      this.lastError = e.message;
      return false;
    }
    this.proc = proc;

    let errBuf = '';
    proc.stderr.on('data', (d) => {
      errBuf = (errBuf + d.toString()).slice(-2000);
    });

    proc.on('error', (e) => {
      this.lastError = e.message;
      console.warn('[video] ' + this.id.slice(0, 8) + ' 进程错误: ' + e.message);
    });

    proc.on('exit', (code, signal) => {
      this.proc = null;
      if (this.state !== 'stopped') console.warn('[video] ' + this.id.slice(0, 8) + ' 退出 code=' + code + ' signal=' + signal);
      if (errBuf.trim()) this.lastError = errBuf.trim().split('\n').slice(-2).join(' | ');
      if (this.healthyTimer) { clearTimeout(this.healthyTimer); this.healthyTimer = null; }
    if (this.stopping) { this.state = 'stopped'; this.cleanDir(); return; }
      if (!this.subs.size) { this.state = 'idle'; this.cleanDir(); return; }
      this.scheduleRestart();
    });

    // 等播放列表出现（最长 20 秒）
    this.ready = new Promise((resolve) => {
      const t0 = Date.now();
      const tick = setInterval(() => {
        if (fs.existsSync(this.playlist)) {
          clearInterval(tick);
          this.state = 'running';
          this.lastSegAt = Date.now();
          // 只有稳定跑满 10 秒才算真健康，避免「起来就挂」的坏源把失败计数清零
          if (this.healthyTimer) clearTimeout(this.healthyTimer);
          this.healthyTimer = setTimeout(() => { this.failCount = 0; }, 10000);
          if (this.healthyTimer.unref) this.healthyTimer.unref();
          resolve(true);
          return;
        }
        if (!this.proc || Date.now() - t0 > 20000) {
          clearInterval(tick);
          if (this.state === 'starting') this.state = 'error';
          resolve(false);
        }
      }, 150);
    });
    return this.ready;
  }

  scheduleRestart() {
    if (this.retryTimer || !this.subs.size) return;
    if (this.healthyTimer) { clearTimeout(this.healthyTimer); this.healthyTimer = null; }
    if (this.failCount >= cfg.maxRetries) {
      // 连续失败到上限：停止重连，进入 error 态，等新的观看者再触发
      this.state = 'error';
      this.lastError = (this.lastError || '') + ' （连续失败 ' + this.failCount + ' 次，已暂停重连）';
      console.warn('[video] ' + this.id.slice(0, 8) + ' 连续失败 ' + this.failCount + ' 次，暂停重连');
      this.cleanDir();
      return;
    }
    const delay = cfg.retryDelays[Math.min(this.failCount, cfg.retryDelays.length - 1)] || 30000;
    this.failCount += 1;
    this.restarts += 1;
    this.state = 'reconnecting';
    console.log('[video] ' + this.id.slice(0, 8) + ' ' + Math.round(delay / 1000) + 's 后重连（第 ' + this.restarts + ' 次）');
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.subs.size && !this.proc) this.start().catch(() => {});
    }, delay);
    if (this.retryTimer.unref) this.retryTimer.unref();
  }

  stop(reason) {
    this.stopping = true;
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    const p = this.proc;
    if (p) {
      try { p.kill('SIGTERM'); } catch (e) {}
      const hard = setTimeout(() => { try { p.kill('SIGKILL'); } catch (e) {} }, 3000);
      if (hard.unref) hard.unref();
    }
    this.state = 'stopped';
    console.log('[video] stop ' + this.id.slice(0, 8) + (reason ? ' (' + reason + ')' : ''));
    setTimeout(() => this.cleanDir(), 1500).unref?.();
  }

  scheduleIdleStop() {
    if (cfg.idleMs <= 0) return;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (!this.subs.size) {
        this.stop('空闲回收');
        streams.delete(this.id);
      }
    }, cfg.idleMs);
    if (this.idleTimer.unref) this.idleTimer.unref();
  }

  addSubscriber(sub) {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    const isNew = !this.subs.has(sub);
    this.subs.add(sub);
    return isNew;
  }

  removeSubscriber(sub) {
    this.subs.delete(sub);
    if (!this.subs.size) this.scheduleIdleStop();
    return this.subs.size;
  }

  status() {
    const age = this.playlistAge();
    if (Number.isFinite(age)) this.lastSegAt = Date.now() - age;
    return {
      id: this.id,
      url: probe.maskUrl(this.url),
      state: this.state,
      viewers: this.subs.size,
      codec: this.info ? this.info.vcodec : '',
      audio: this.info ? this.info.acodec : '',
      size: this.info ? this.info.width + 'x' + this.info.height : '',
      passthrough: !!(cfg.passthrough && this.info && this.info.vcodec === 'h264'),
      restarts: this.restarts,
      startedAt: this.startedAt || null,
      uptimeSec: this.startedAt ? Math.round((Date.now() - this.startedAt) / 1000) : 0,
      segmentAgeSec: Number.isFinite(age) ? Math.round(age / 1000) : null,
      lastError: this.lastError || undefined,
      hls: '/vt/' + this.id + '/' + this.id + '.m3u8'
    };
  }
}

/* ---------------- 对外接口 ---------------- */

async function open(url, subscriber = 'anon') {
  if (!url) throw new Error('缺少视频源地址');
  if (!cfg.hasFfmpeg) throw new Error('服务器未安装 ffmpeg，视频功能不可用');
  const id = hash(url);
  let s = streams.get(id);
  if (!s) {
    if (streams.size >= cfg.maxStreams) throw new Error('同时播放的源已达上限 ' + cfg.maxStreams);
    s = new Stream(id, url);
    streams.set(id, s);
  }
  s.addSubscriber(subscriber);
  const live = s.state === 'running' || s.state === 'starting' || s.state === 'probing';
  if (!live && !s.proc) {
    // 不 await：让调用方立刻拿到 id，播放列表就绪由 RunRtspR 通知
    s.start().catch(() => {});
  }
  return s;
}

function release(id, subscriber) {
  const s = streams.get(id);
  if (!s) return 0;
  return s.removeSubscriber(subscriber);
}

function releaseAll(subscriber) {
  for (const s of Array.from(streams.values())) {
    if (s.subs.has(subscriber)) s.removeSubscriber(subscriber);
  }
}

function get(id) {
  return streams.get(id) || null;
}

function list() {
  return Array.from(streams.values()).map((s) => s.status());
}

/** 单帧 JPEG 快照：优先从最新分片里取（不额外连摄像头），失败再直连源 */
async function snapshot(idOrUrl, timeout = 8000) {
  let input = null;
  const s = streams.get(idOrUrl);
  if (s) {
    const seg = newestSegment(s);
    input = seg || s.url;
  } else {
    input = idOrUrl;
  }
  if (!input) throw new Error('没有可用的视频源');

  return new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
    if (/^rtsp:/i.test(input)) args.push('-rtsp_transport', cfg.rtspTransport, '-timeout', String(cfg.connectTimeoutUs));
    args.push('-i', input, '-frames:v', '1', '-f', 'mjpeg', '-q:v', '4', 'pipe:1');
    const p = spawn(cfg.ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    const timer = setTimeout(() => { try { p.kill('SIGKILL'); } catch (e) {} reject(new Error('快照超时')); }, timeout);
    p.stdout.on('data', (d) => chunks.push(d));
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('exit', () => {
      clearTimeout(timer);
      const buf = Buffer.concat(chunks);
      if (buf.length) resolve(buf);
      else reject(new Error('取帧失败'));
    });
  });
}

function newestSegment(s) {
  const dir = s.dir;
  try {
    // 优先用播放列表里最后一条（一定是完整可播的分片），避免拿到被杀进程留下的 0 字节半截文件
    try {
      const list = fs.readFileSync(s.playlist, 'utf8').split('\n').map((x) => x.trim()).filter((x) => x && x[0] !== '#');
      for (let i = list.length - 1; i >= 0; i--) {
        const p = path.join(dir, list[i]);
        if (fs.existsSync(p) && fs.statSync(p).size > 1024) return p;
      }
    } catch (e) {}
    const files = fs.readdirSync(dir).filter((f) => /\.ts$/.test(f));
    let best = null, bestT = 0;
    for (const f of files) {
      const p = path.join(dir, f);
      const st = fs.statSync(p);
      if (st.size <= 1024) continue;
      if (st.mtimeMs > bestT) { bestT = st.mtimeMs; best = p; }
    }
    return best;
  } catch (e) {
    return null;
  }
}

/** 看门狗：播放列表长期不更新就重启；顺带清理超过 1 小时的孤儿分片目录 */
function startWatchdog() {
  const t = setInterval(() => {
    for (const s of Array.from(streams.values())) {
      if (s.state === 'running' && s.proc && s.playlistAge() > STALE_MS) {
        console.warn('[video] ' + s.id.slice(0, 8) + ' 播放列表 ' + Math.round(s.playlistAge() / 1000) + 's 未更新，重启');
        s.lastError = '播放列表停止更新，自动重启';
        try { s.proc.kill('SIGKILL'); } catch (e) {}
        s.proc = null;
        s.scheduleRestart();
      }
    }
    cleanOrphans();
  }, WATCH_MS);
  if (t.unref) t.unref();
}

function cleanOrphans() {
  try {
    if (!fs.existsSync(cfg.dir)) return;
    const known = new Set(Array.from(streams.keys()));
    for (const name of fs.readdirSync(cfg.dir)) {
      if (known.has(name)) continue;
      const p = path.join(cfg.dir, name);
      try {
        const st = fs.statSync(p);
        if (st.isDirectory() && Date.now() - st.mtimeMs > 3600 * 1000) fs.rmSync(p, { recursive: true, force: true });
      } catch (e) {}
    }
  } catch (e) {}
}

function stats() {
  return {
    streams: streams.size,
    viewers: Array.from(streams.values()).reduce((n, s) => n + s.subs.size, 0),
    limits: { maxStreams: cfg.maxStreams, idleMs: cfg.idleMs, hlsTime: cfg.hlsTime, hlsListSize: cfg.hlsListSize, passthrough: cfg.passthrough }
  };
}

startWatchdog();

module.exports = { open, release, releaseAll, get, list, snapshot, stats, hash, Stream, streams };
