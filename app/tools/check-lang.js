// 多语言包体检：结构、覆盖率、未翻译项、与 index.html 的元素 id 是否对得上
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const langDir = path.join(root, 'static/lang');
const html = fs.readFileSync(path.join(root, 'static/index.html'), 'utf8');
const htmlIds = new Set([...html.matchAll(/id=["']([^"']+)["']/g)].map(m => m[1]));

function load(file) {
  const code = fs.readFileSync(path.join(langDir, file), 'utf8');
  const sandbox = { language: null, window: {} };
  const ctx = vm.createContext(sandbox);
  try { vm.runInContext(code, ctx, { timeout: 3000 }); } catch (e) { return { err: e.message }; }
  return { data: sandbox.language };
}
const zh = load('zh-CN.js').data || [];
const zhMap = new Map();
zh.forEach(it => (it.obj || []).forEach(o => zhMap.set(o.id + '|' + o.attr, it.des)));

const files = fs.readdirSync(langDir).filter(f => f.endsWith('.js')).sort();
const rows = [];
for (const f of files) {
  const { data, err } = load(f);
  if (err) { rows.push({ f, err }); continue; }
  if (!Array.isArray(data)) { rows.push({ f, err: 'language 不是数组' }); continue; }
  let total = 0, missingId = 0, empty = 0, same = 0, noAlt = 0;
  const badIds = [];
  for (const it of data) {
    for (const o of it.obj || []) {
      total++;
      if (o.id && o.id !== 'dscc' && !htmlIds.has(o.id)) { missingId++; if (badIds.length < 3) badIds.push(o.id); }
    }
    if (it.obj && it.obj.length > 1) noAlt++;
    const d = (it.des || '').trim();
    if (!d) { empty++; continue; }
    const k = it.obj && it.obj[0] ? it.obj[0].id + '|' + it.obj[0].attr : '';
    const z = zhMap.get(k);
    if (z && z === d && !/^zh/.test(f)) same++;
  }
  rows.push({ f, total, missingId, empty, same, noAlt, badIds });
}
rows.sort((a, b) => (a.f === 'zh-CN.js' ? -1 : b.f === 'zh-CN.js' ? 1 : 0));
console.log('文件\t条目\t未知id\t空译文\t与中文相同\t一元素多属性');
rows.forEach(r => {
  if (r.err) return console.log(r.f + '\tERROR: ' + r.err);
  console.log([r.f, r.total, r.missingId, r.empty, r.same, r.noAlt].join('\t') + (r.badIds.length ? '\tbad:' + r.badIds.join(',') : ''));
});
console.log('\n共 ' + files.length + ' 个语言包，中文条目 ' + zhMap.size);
