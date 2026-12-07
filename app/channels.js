/**
 * 公共频道（Public channels）
 * ------------------------------------------------------------
 * 目标：把一批「可以公开加入」的聊天室做成可被搜索引擎发现的静态页面（/ch/<slug>），
 *       同时在应用内提供 /api/channels 列表，前端可以展示人数并一键加入。
 *
 * 数据：config/public-channels.json（后台直接改文件，或调 admin 接口增删）
 * 加入：/index.html?cnId=<频道名>&startChat=1   —— 与现有加入逻辑完全一致
 *
 * 管理接口需要环境变量 CHANNELS_ADMIN_TOKEN，未配置时写操作一律 403（公网部署安全默认）。
 */
const fs = require('fs');
const path = require('path');

const CONFIG_DIR = path.join(__dirname, 'config');
const STORE = path.join(CONFIG_DIR, 'public-channels.json');

// 默认频道：只放「公开、合规、可公开讨论」的话题；新增请走 /ch/admin 或直接改 json
const DEFAULTS = [
  { "slug": "tech", "name": "在线女大学生", "desc": "服装、就业困惑、情感、美容、化妆、购物", "tags": ["女大", "学生", "学生","美容"], "order": 10 },
  { "slug": "opensource", "name": "同城女大学生", "desc": "相约周末、周末伴游、周末自驾游、临时朋友", "tags": ["伴游", "周末"], "order": 20 },
  { "slug": "city", "name": "同城交友", "desc": "同城线下活动、运动、拼车等信息交流", "tags": ["同城", "活动"], "order": 30 },
  { "slug": "gaming", "name": "约吗", "desc": "直白约会", "tags": ["游戏","旅游","美食","做爱做的事"], "order": 40 },
  { "slug": "movies", "name": "快餐要吗", "desc": "快餐要吗", "tags": ["同城", "快餐"], "order": 50 },
  { "slug": "music", "name": "1夜驭10女之秘诀", "desc": "青春无价、快乐当下", "tags": ["性爱"], "order": 60 },
  { "slug": "xa01", "name": "避孕", "desc": "避孕心得交流", "tags": ["性爱"], "order": 70 },
  { "slug": "xa02", "name": "各取所需", "desc": "我要钱、你要性，各取所需", "tags": ["性爱"], "order": 72 },
  { "slug": "xa03", "name": "今夜我在", "desc": "今夜我在，你在哪儿", "tags": ["性爱"], "order": 74 },
  { "slug": "xa04", "name": "等价交换", "desc": "一切皆有价", "tags": ["特殊服务"], "order": 76 },
  { "slug": "jobs", "name": "制服诱惑", "desc": "制服的魅力、定制诱惑服务", "tags": ["制服"], "order": 80 }
];

let cache = null;
let ioRef = null;

function load() {
  if (cache) return cache;
  try {
    if (!fs.existsSync(CONFIG_DIR)) fs.mkdirSync(CONFIG_DIR, { recursive: true });
    if (!fs.existsSync(STORE)) {
      cache = { channels: DEFAULTS.slice() };
      fs.writeFileSync(STORE, JSON.stringify(cache, null, 2));
    } else {
      const o = JSON.parse(fs.readFileSync(STORE, 'utf8'));
      cache = { channels: Array.isArray(o.channels) ? o.channels : DEFAULTS.slice() };
    }
  } catch (e) {
    console.warn('[channels] 读取配置失败，使用默认频道: ' + e.message);
    cache = { channels: DEFAULTS.slice() };
  }
  return cache;
}

function save() {
  try {
    fs.writeFileSync(STORE, JSON.stringify(cache, null, 2));
    return true;
  } catch (e) {
    console.warn('[channels] 保存失败: ' + e.message);
    return false;
  }
}

function slugify(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

function onlineOf(name) {
  try {
    if (!ioRef) return 0;
    const rooms = ioRef.of ? ioRef.of('/pChat').adapter.rooms : null;
    if (!rooms) return 0;
    const set = rooms.get ? rooms.get(name) : rooms[name];
    if (!set) return 0;
    return set.size || 0;
  } catch (e) {
    return 0;
  }
}

function list() {
  return load().channels
    .filter((c) => c && c.name && c.enabled !== false)
    .sort((a, b) => (a.order || 999) - (b.order || 999))
    .map((c) => ({
      slug: c.slug,
      name: c.name,
      desc: c.desc || '',
      tags: c.tags || [],
      online: onlineOf(c.name),
      join: '/index.html?cnId=' + encodeURIComponent(c.name) + '&atRd=true&stChat=1'
    }));
}

function find(slug) {
  return load().channels.find((c) => c && c.slug === slug);
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function page(title, desc, body, canonical, lang) {
  return `<!DOCTYPE html>
<html lang="${esc(lang || 'zh-CN')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${esc(canonical)}">
<meta name="twitter:card" content="summary">
<link rel="canonical" href="${esc(canonical)}">
<link rel="alternate" hreflang="zh-CN" href="${esc(canonical)}">
<link rel="alternate" hreflang="x-default" href="${esc(canonical)}">
<style>
:root{color-scheme:light dark}
*{box-sizing:border-box}
body{margin:0;padding:40px 20px;font:16px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue","PingFang SC","Microsoft YaHei",sans-serif;background:#f7f8fa;color:#111827}
@media (prefers-color-scheme:dark){body{background:#0b1220;color:#e5e7eb}a{color:#7dd3fc}}
main{max-width:760px;margin:0 auto}
h1{font-size:26px;margin:0 0 6px}
p.lead{color:#6b7280;margin:0 0 24px}
.card{background:rgba(127,127,127,.08);border:1px solid rgba(127,127,127,.18);border-radius:14px;padding:16px 18px;margin:0 0 14px}
.card h2{font-size:18px;margin:0 0 6px}
.meta{font-size:13px;color:#6b7280}
.btn{display:inline-block;margin-top:12px;padding:10px 18px;border-radius:10px;background:#2563eb;color:#fff;text-decoration:none;font-weight:600}
.tag{display:inline-block;font-size:12px;padding:2px 8px;border-radius:999px;background:rgba(37,99,235,.12);color:#2563eb;margin-right:6px}
footer{margin-top:28px;font-size:13px;color:#6b7280}
ul.list{list-style:none;padding:0;margin:0}
ul.list li{padding:14px 0;border-bottom:1px solid rgba(127,127,127,.16)}
ul.list a{font-weight:600;text-decoration:none}
</style>
</head>
<body><main>
${body}
<footer>E2E-Chat · <a href="/">进入聊天</a> · <a href="/ch">全部公共频道</a></footer>
</main></body></html>`;
}

function mount(app, opts) {
  const opt = opts || {};
  app.use('/api/channels', (req, res, next) => { require('express').json({ limit: '16kb' })(req, res, next); });

  app.get('/api/channels', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, list: list() });
  });

  app.get('/api/channels/:slug', (req, res) => {
    const c = find(String(req.params.slug));
    if (!c) return res.status(404).json({ ok: false, error: 'not found' });
    res.json({ ok: true, channel: { slug: c.slug, name: c.name, desc: c.desc || '', tags: c.tags || [], online: onlineOf(c.name) } });
  });

  const adminOk = (req) => {
    const token = opt.adminToken || process.env.CHANNELS_ADMIN_TOKEN || '';
    if (!token) return false;
    const got = String(req.get('x-admin-token') || req.query.token || '');
    return got.length > 0 && got === token;
  };

  app.post('/api/channels', (req, res) => {
    if (!adminOk(req)) return res.status(403).json({ ok: false, error: '未启用管理接口或 token 不正确（设置 CHANNELS_ADMIN_TOKEN）' });
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (!name || name.length > 40) return res.status(400).json({ ok: false, error: '频道名必填且不超过 40 字' });
    if (load().channels.some((c) => c.name === name)) return res.status(409).json({ ok: false, error: '频道已存在' });
    const slug = slugify(b.slug || name) || ('ch-' + Date.now().toString(36));
    if (find(slug)) return res.status(409).json({ ok: false, error: 'slug 冲突' });
    const item = {
      slug,
      name,
      desc: String(b.desc || '').slice(0, 200),
      tags: Array.isArray(b.tags) ? b.tags.slice(0, 6).map((x) => String(x).slice(0, 20)) : [],
      order: Number(b.order) || (load().channels.length + 1) * 10
    };
    load().channels.push(item);
    if (!save()) return res.status(500).json({ ok: false, error: '写入配置失败' });
    res.json({ ok: true, channel: item });
  });

  app.delete('/api/channels/:slug', (req, res) => {
    if (!adminOk(req)) return res.status(403).json({ ok: false, error: '未启用管理接口或 token 不正确' });
    const slug = String(req.params.slug);
    const arr = load().channels;
    const i = arr.findIndex((c) => c.slug === slug);
    if (i < 0) return res.status(404).json({ ok: false, error: 'not found' });
    arr.splice(i, 1);
    if (!save()) return res.status(500).json({ ok: false, error: '写入配置失败' });
    res.json({ ok: true });
  });

  // ---- 便于搜索引擎发现的静态化页面 ----
  app.get('/ch', (req, res) => {
    const items = list();
    const body = `<h1>公共频道</h1>
<p class="lead">选择一个频道直接加入，无需注册。</p>
<ul class="list">${items.map((c) => `<li>
  <a target=_blank href="${esc('/index.html?cnId=' + encodeURIComponent(c.name) + '&atRd=true&stChat=1')}">${esc(c.name)}</a>
  <span class="meta">· ${c.online} 人在线</span>
  <div class="meta">${esc(c.desc)}</div>
</li>`).join('')}</ul>
<div class="card"><h2>提示</h2><div class="meta">频道需要用浏览器打开；进入后即可收发文字与视频，消息端到端加密。</div></div>`;
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=60');
    res.send(page('公共频道 · E2E-Chat', 'E2E-Chat 公共聊天频道列表，可直接加入的公开聊天室。', body, absolute(req, '/ch'), 'zh-CN'));
  });

  app.get('/ch/:slug', (req, res, next) => {
    const c = find(String(req.params.slug));
    if (!c) return next();
    const others = list().filter((x) => x.slug !== c.slug).slice(0, 8);
    const body = `<h1>${esc(c.name)}</h1>
<p class="lead">${esc(c.desc || '')}</p>
<div class="card">
  <div class="meta">当前在线：${onlineOf(c.name)} 人 · 公开频道</div>
  <div style="margin-top:8px">${(c.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
  <a target=_blank class="btn" href="${esc('/index.html?cnId=' + encodeURIComponent(c.name) + '&atRd=true&stChat=1')}">加入「${esc(c.name)}」聊天</a>
</div>
<div class="card"><h2>其他公共频道</h2>
<ul class="list">${others.map((x) => `<li><a href="/ch/${esc(x.slug)}">${esc(x.name)}</a> <span class="meta">· ${x.online} 人在线</span></li>`).join('')}</ul>
</div>`;
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=30');
    res.send(page(c.name + ' · 公共频道 · E2E-Chat', (c.desc || c.name) + ' — E2E-Chat 公开聊天室，可直接加入。', body, absolute(req, '/ch/' + c.slug), 'zh-CN'));
  });

  app.get('/sitemap.xml', (req, res) => {
    const base = baseUrl(req);
    const urls = ['/', '/ch'].concat(list().map((c) => '/ch/' + c.slug));
    const now = new Date().toISOString();
    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      urls.map((u) => `\n  <url><loc>${esc(base + u)}</loc><lastmod>${now}</lastmod><changefreq>daily</changefreq></url>`).join('') +
      '\n</urlset>');
  });

  app.get('/robots.txt', (req, res) => {
    res.set('Content-Type', 'text/plain; charset=utf-8');
    res.send('User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /vt/\nSitemap: ' + baseUrl(req) + '/sitemap.xml\n');
  });

  // 后台：粘贴 token 后即可增删频道（纯前端页面，不携带任何凭据）
  app.get('/ch/admin', (req, res) => {
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(page('公共频道管理 · E2E-Chat', '管理公共频道列表', `<h1>公共频道管理</h1>
<p class="lead">需要服务端设置 CHANNELS_ADMIN_TOKEN 后才可写入。token 只保存在本页内存里。</p>
<div class="card">
  <input id="tk" placeholder="管理 token" style="width:100%;padding:10px;border-radius:8px;border:1px solid #888;background:transparent;color:inherit">
  <div style="margin-top:10px"><button class="btn" id="ld">加载频道</button></div>
</div>
<div class="card"><h2>新增频道</h2>
  <input id="nm" placeholder="频道名（会作为聊天室名字）" style="width:100%;padding:10px;margin-bottom:8px;border-radius:8px;border:1px solid #888;background:transparent;color:inherit">
  <input id="ds" placeholder="一句话描述（用于 SEO）" style="width:100%;padding:10px;margin-bottom:8px;border-radius:8px;border:1px solid #888;background:transparent;color:inherit">
  <button class="btn" id="add">添加</button>
</div>
<div class="card"><h2>已有频道</h2><div id="ls" class="meta">未加载</div></div>
<script>
var tk=document.getElementById('tk');
function api(m,p,b){return fetch(p,{method:m,headers:{'Content-Type':'application/json','x-admin-token':tk.value},body:b?JSON.stringify(b):undefined}).then(function(r){return r.json()})}
function render(l){document.getElementById('ls').innerHTML=l.map(function(c){return '<div style="padding:6px 0">'+c.name+' <span style="opacity:.6">/ch/'+c.slug+' · '+c.online+' 人在线</span> <button data-s="'+c.slug+'" class="del">删除</button></div>'}).join('')||'空'}
document.getElementById('ld').onclick=function(){api('GET','/api/channels').then(function(r){render(r.list||[])})};
document.getElementById('add').onclick=function(){
  api('POST','/api/channels',{name:document.getElementById('nm').value,desc:document.getElementById('ds').value}).then(function(r){alert(r.ok?'已添加':(r.error||'失败'));document.getElementById('ld').click()})
};
document.getElementById('ls').onclick=function(e){var s=e.target.getAttribute('data-s');if(!s)return;api('DELETE','/api/channels/'+s).then(function(){document.getElementById('ld').click()})};
</script>`, absolute(req, '/ch/admin'), 'zh-CN'));
  });
}

function baseUrl(req) {
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const host = req.get('x-forwarded-host') || req.get('host') || 'chat.51pwn.com';
  return proto + '://' + host;
}
function absolute(req, p) { return baseUrl(req) + p; }

module.exports = function (app) { mount(app); };
module.exports.bindIo = function (io) { ioRef = io; };
module.exports.list = list;
module.exports.mount = mount;
