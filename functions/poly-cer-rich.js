'use strict';

// 🧪 Poly Fruits reads a /cer bank question the way a student sees it in CER:
// its words with their bold, italics and sub/superscripts, its diagrams, its
// data tables and picture options, in the author's order. Nothing here sends
// editor HTML. Every piece is rebuilt as plain data (text runs, image URLs on
// an allow-list, table cells) and the browser draws it with escaped text only.
// A question this file cannot show faithfully is rejected, never shown with a
// hole where its diagram should be.

const optionTable = require('./option-table');

const LIMITS = {
  textChars: 2600,       // all the words of one question
  optionChars: 400,      // one answer option
  parts: 40,             // text blocks, pictures, tables and boxes in one stem
  images: 8,
  tableRows: 24, tableCols: 10, cellChars: 300,
  urlChars: 2048,
  dataUrlChars: 350000,  // a pasted picture saved inside the question (rare)
  totalChars: 600000     // the whole projection, data pictures included
};

const ENTITIES = {amp:'&',nbsp:' ',lt:'<',gt:'>',quot:'"',apos:"'",rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',
  deg:'°',times:'×',divide:'÷',minus:'−',ndash:'–',mdash:'—',hellip:'…',middot:'·',plusmn:'±',
  le:'≤',ge:'≥',ne:'≠',rarr:'→',larr:'←',uarr:'↑',darr:'↓',harr:'↔',micro:'µ',sup2:'²',sup3:'³',
  frac12:'½',frac14:'¼',frac34:'¾',bull:'•',check:'✓',cross:'✗',prime:'′',Prime:'″',alpha:'α',beta:'β',
  gamma:'γ',delta:'δ',Delta:'Δ',lambda:'λ',pi:'π',Omega:'Ω',ohm:'Ω',copy:'©',reg:'®',trade:'™',euro:'€',pound:'£',cent:'¢'};

function decode(text) {
  return text.replace(/&(#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,9});/gi, (all, k) => {
    if (k[0] === '#') {
      const n = k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : Number(k.slice(1));
      return n > 31 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ' ';
    }
    return Object.hasOwn(ENTITIES, k) ? ENTITIES[k] : all;
  });
}

// Pictures come from the places /cer itself saves or links them. Share links
// are turned into direct links exactly as CER's transformImageUrl does.
const IMAGE_HOSTS = [
  /^firebasestorage\.googleapis\.com$/, /^storage\.googleapis\.com$/, /^[a-z\d-]+\.firebasestorage\.app$/,
  /^[a-z\d-]+\.appspot\.com$/, /^lh\d\.googleusercontent\.com$/, /^drive\.google\.com$/,
  /^dl\.dropboxusercontent\.com$/, /^polymathlc\.github\.io$/, /^(?:www\.)?polymathlc\.com\.sg$/,
  /^raw\.githubusercontent\.com$/, /^i\.imgur\.com$/
];
function imageUrl(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  if (/^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z\d+/]+={0,2}$/i.test(value))
    return value.length <= LIMITS.dataUrlChars ? value : '';
  if (value.length > LIMITS.urlChars) return '';
  let u;
  try { u = new URL(value); } catch { return ''; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return '';
  if (u.hostname === 'www.dropbox.com' || u.hostname === 'dropbox.com') {
    u.hostname = 'dl.dropboxusercontent.com';
    u.searchParams.delete('dl');
  }
  if (u.hostname === 'drive.google.com') {
    const id = (u.pathname.match(/\/file\/d\/([\w-]+)/) || [])[1] || u.searchParams.get('id');
    if (!id || !/^[\w-]{10,100}$/.test(id)) return '';
    return 'https://drive.google.com/uc?export=view&id=' + id;
  }
  const host = u.hostname.toLowerCase();
  if (!IMAGE_HOSTS.some(re => re.test(host))) return '';
  return u.href;
}

// A colour a table cell may carry: #hex, rgb()/rgba(), or a CSS colour name.
function colour(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(s)) return s;
  if (/^rgba?\(\s*\d{1,3}%?\s*,\s*\d{1,3}%?\s*,\s*\d{1,3}%?\s*(?:,\s*(?:0|1|0?\.\d+)\s*)?\)$/.test(s)) return s.replace(/\s+/g, '');
  if (/^[a-z]{3,20}$/.test(s) && !['inherit', 'initial', 'unset', 'revert', 'transparent', 'currentcolor'].includes(s)) return s;
  return '';
}

const BLOCK_TAGS = new Set(['p', 'div', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'table', 'tbody',
  'thead', 'tfoot', 'blockquote', 'section', 'article', 'figure', 'figcaption', 'pre', 'center', 'dl', 'dt', 'dd', 'header', 'footer']);
const VOID_TAGS = new Set(['br', 'img', 'hr', 'wbr', 'col', 'input', 'meta', 'link', 'source']);
// Content that cannot be rebuilt as words and pictures. The question is left out.
const REFUSE_TAGS = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'video', 'audio',
  'canvas', 'form', 'input', 'select', 'textarea', 'button', 'template', 'frame', 'frameset', 'applet']);
const FLAG_TAGS = {b: 'b', strong: 'b', i: 'i', em: 'i', u: 'u', ins: 'u', sub: 'sub', sup: 'sup'};

function attr(attrs, name) {
  const re = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'>]+))', 'i');
  const m = re.exec(attrs);
  return m ? decode(m[1] ?? m[2] ?? m[3] ?? '') : '';
}
function styleFlags(style) {
  const out = [];
  if (/font-weight\s*:\s*(?:bold|bolder|[6-9]00)\b/i.test(style)) out.push('b');
  if (/font-style\s*:\s*(?:italic|oblique)\b/i.test(style)) out.push('i');
  if (/text-decoration(?:-line)?\s*:[^;]*\bunderline\b/i.test(style)) out.push('u');
  if (/vertical-align\s*:\s*sub\b/i.test(style)) out.push('sub');
  if (/vertical-align\s*:\s*super\b/i.test(style)) out.push('sup');
  return out;
}

// HTML (as a CER text block, table cell or option holds it) → lines of runs.
// A run is {x:'words', f:'b i'} or {img:url}. Returns null when the HTML holds
// something that cannot be shown safely (a script, a broken or unknown picture).
function runs(html) {
  const source = String(html ?? '');
  const lines = [[]];
  const stack = []; // {tag, flags}
  const flags = () => {
    const set = new Set();
    for (const frame of stack) for (const f of frame.flags) set.add(f);
    return ['b', 'i', 'u', 'sub', 'sup'].filter(f => set.has(f)).join(' ');
  };
  const line = () => lines[lines.length - 1];
  const breakLine = () => { lines.push([]); };
  const softBreak = () => { if (line().length) lines.push([]); };
  const text = raw => {
    const words = decode(raw.replace(/[\r\n\t]+/g, ' ')).replace(/[\u0000-\u001f\u007f\u200b]/g, '').replace(/ +/g, ' ');
    if (!words) return;
    const f = flags(), last = line().at(-1);
    if (last && last.x !== undefined && (last.f || '') === f) last.x += words;
    else line().push(f ? {x: words, f} : {x: words});
  };
  const token = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!\w[^>]*>|<(\/?)([a-zA-Z][a-zA-Z\d:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+|</g;
  let m, liDepth = 0;
  while ((m = token.exec(source))) {
    const [all, close, rawTag, attrs = ''] = m;
    if (!rawTag) {
      if (all[0] !== '<' || all === '<') text(all);
      continue;
    }
    const tag = rawTag.toLowerCase();
    if (REFUSE_TAGS.has(tag)) return null;
    if (close) {
      const at = stack.map(f => f.tag).lastIndexOf(tag);
      if (at >= 0) stack.length = at;
      if (tag === 'li') liDepth = Math.max(0, liDepth - 1);
      if (BLOCK_TAGS.has(tag)) { softBreak(); if (tag === 'p' && lines.length > 1) lines.push([]); }
      else if (tag === 'td' || tag === 'th') text('   ');
      continue;
    }
    if (tag === 'br') { breakLine(); continue; }
    if (tag === 'hr') { softBreak(); continue; }
    if (tag === 'img') {
      const src = imageUrl(attr(attrs, 'src'));
      if (!src) return null;
      line().push({img: src});
      continue;
    }
    if (VOID_TAGS.has(tag)) continue;
    if (BLOCK_TAGS.has(tag)) softBreak();
    const own = [];
    if (FLAG_TAGS[tag]) own.push(FLAG_TAGS[tag]);
    if (/^h[1-6]$/.test(tag) || tag === 'th') own.push('b');
    own.push(...styleFlags(attr(attrs, 'style')));
    if (tag === 'li') { liDepth++; text('• '); }
    if (!/\/\s*$/.test(attrs)) stack.push({tag, flags: own});
  }
  // Trim each line, drop leading/trailing blank lines, keep ONE blank line
  // between paragraphs at most.
  const out = [];
  for (const raw of lines) {
    const row = raw.filter(r => r.img || r.x);
    while (row.length && row[0].x !== undefined && !(row[0].x = row[0].x.replace(/^ +/, ''))) row.shift();
    while (row.length && row.at(-1).x !== undefined && !(row.at(-1).x = row.at(-1).x.replace(/ +$/, ''))) row.pop();
    if (!row.length) { if (out.length && out.at(-1).length) out.push([]); continue; }
    out.push(row);
  }
  while (out.length && !out.at(-1).length) out.pop();
  return out;
}

const plainOf = lines => lines.map(row => row.map(r => r.img ? '[picture]' : r.x).join('')).join('\n').trim();
const wordsOf = lines => lines.map(row => row.map(r => r.img ? '' : r.x).join('')).join(' ').replace(/\s+/g, ' ').trim();
const imagesIn = lines => lines.reduce((n, row) => n + row.filter(r => r.img).length, 0);

// CER keeps tables as array-of-arrays in memory and object-of-objects in Firestore.
function tableData(data) {
  if (Array.isArray(data)) return data.map(r => Array.isArray(r) ? r : r && typeof r === 'object' ?
    Object.keys(r).sort((a, b) => a - b).map(c => r[c]) : []);
  if (!data || typeof data !== 'object') return [];
  return Object.keys(data).sort((a, b) => a - b).map(k => tableData([data[k]])[0]);
}
function table(block) {
  let data = tableData(block.data);
  let styles = block.cellStyles && typeof block.cellStyles === 'object' ? block.cellStyles : {};
  let merges = Array.isArray(block.merges) ? block.merges : [];
  const cols = Math.max(Number(block.cols) || 0, ...data.map(r => r.length), 0);
  if (Array.isArray(block.headers) && block.headers.length) {
    // An older table kept its header row apart (CER's ensureTableMigrated).
    data = [Array.from({length: cols}, (_, c) => block.headers[c] ?? ''), ...data];
    const shifted = {};
    for (const [k, v] of Object.entries(styles)) {
      const [r, c] = k.split('_').map(Number);
      shifted[(r + 1) + '_' + c] = v;
    }
    styles = shifted;
    merges = merges.map(g => ({...g, sr: g.sr + 1, er: g.er + 1}));
  }
  const rows = Math.max(Number(block.rows) || 0, data.length);
  if (!rows || !cols || rows > LIMITS.tableRows || cols > LIMITS.tableCols) return null;
  const covered = new Set(), spans = new Map();
  for (const g of merges) {
    const [sr, sc, er, ec] = [g?.sr, g?.sc, g?.er, g?.ec].map(Number);
    if (![sr, sc, er, ec].every(Number.isInteger) || sr < 0 || sc < 0 || er < sr || ec < sc || er >= rows || ec >= cols) continue;
    spans.set(sr + '_' + sc, {rs: er - sr + 1, cs: ec - sc + 1});
    for (let r = sr; r <= er; r++) for (let c = sc; c <= ec; c++) if (r !== sr || c !== sc) covered.add(r + '_' + c);
  }
  const out = [];
  let any = false;
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      const key = r + '_' + c;
      if (covered.has(key)) continue;
      const raw = data[r]?.[c];
      const value = raw && typeof raw === 'object' ? raw.text ?? raw.v ?? raw.value ?? '' : raw ?? '';
      const lines = runs(String(value));
      if (!lines || plainOf(lines).length > LIMITS.cellChars) return null;
      if (lines.length) any = true;
      const cell = {lines};
      const span = spans.get(key);
      if (span?.rs > 1) cell.rs = span.rs;
      if (span?.cs > 1) cell.cs = span.cs;
      const s = styles[key] && typeof styles[key] === 'object' ? styles[key] : {};
      const bg = colour(s.backgroundColor), fg = colour(s.color);
      if (bg) cell.bg = bg;
      if (fg) cell.fg = fg;
      if (['left', 'center', 'right'].includes(s.textAlign)) cell.al = s.textAlign;
      if (/^(?:bold|[6-9]00)$/.test(String(s.fontWeight || ''))) cell.b = 1;
      row.push(cell);
    }
    out.push(row);
  }
  return any ? {t: 'table', rows: out} : null;
}
const tablePlain = t => t.rows.map(r => r.map(c => plainOf(c.lines).replace(/\n/g, ' ')).join(' | ')).join('\n');

function scale(block) {
  const s = Number(block.scale);
  return Number.isFinite(s) && s >= 0.1 && s < 1 ? Math.round(s * 100) / 100 : 0;
}

// Block types a game answer can stand in for. Anything else (a written
// answer, a fill-in-the-blank, working space, an unknown new type) means the
// question is more than one multiple-choice answer and stays in CER practice.
const SHOWN = new Set(['text', 'part', 'image', 'table', 'commonMistake', 'studentAnswer']);
const SKIPPED = new Set(['mcq', 'explanation', 'answerKey', 'pageBreak', 'video', 'widget', 'app', 'objectivesBox']);

// The stem, in the author's order. Returns {parts, plain, words, media} or null.
function stem(q) {
  const parts = [], plain = [];
  let media = 0, images = 0;
  for (const b of q.blocks) {
    if (!b || typeof b !== 'object' || (!SHOWN.has(b.type) && !SKIPPED.has(b.type))) return null;
    if (b.type === 'text' || b.type === 'part') {
      const lines = runs(b.content || '');
      if (!lines) return null;
      if (b.type === 'part' && String(b.label || '').trim()) {
        const label = {x: String(b.label).trim().slice(0, 40) + ' ', f: 'b'};
        if (lines.length) lines[0].unshift(label); else lines.push([label]);
      }
      if (!lines.length) continue;
      images += imagesIn(lines);
      parts.push({t: 'text', lines});
      plain.push(plainOf(lines));
    } else if (b.type === 'image') {
      if (q.annotation && b.annotate !== false) return null;
      const src = imageUrl(b.url);
      if (!src) return null; // a missing or unreadable diagram: never a question with a hole
      const part = {t: 'img', src};
      const w = scale(b);
      if (w) part.w = w;
      const caption = String(b.caption || '').replace(/\s+/g, ' ').trim();
      if (caption) part.caption = caption.slice(0, 200);
      parts.push(part);
      plain.push('[diagram]' + (part.caption ? ' ' + part.caption : ''));
      images++; media++;
    } else if (b.type === 'table') {
      const t = table(b);
      if (!t) return null;
      parts.push(t);
      plain.push(tablePlain(t));
      media++;
    } else if (b.type === 'commonMistake' || b.type === 'studentAnswer') {
      const lines = runs(b.type === 'studentAnswer' ? b.answer : b.text);
      if (!lines) return null;
      if (!lines.length) continue;
      const title = String((b.type === 'studentAnswer' ? b.label : b.title) || '').trim() ||
        (b.type === 'studentAnswer' ? "Student's answer" : 'Common mistake');
      images += imagesIn(lines);
      parts.push({t: 'box', title: title.slice(0, 60), lines});
      plain.push(title + ': ' + plainOf(lines));
    }
  }
  if (parts.length > LIMITS.parts || images > LIMITS.images) return null;
  const words = parts.filter(p => p.t !== 'img').map(p => p.t === 'table' ? tablePlain(p) : wordsOf(p.lines)).join(' ');
  return {parts, plain: plain.join('\n').trim(), words, media: media + images};
}

// "(3)" as an option is the paper's own marker for option 3 (CER mcqOptionText).
const BARE = /^\s*\(\s*([1-9]|[A-Ha-h])\s*\)\s*$/;
function bareMarker(text, i) {
  const m = BARE.exec(text);
  if (!m) return false;
  const n = /\d/.test(m[1]) ? Number(m[1]) : m[1].toUpperCase().charCodeAt(0) - 64;
  return n === i + 1;
}

// One CER multiple-choice block → its options as runs, plus the table they
// spell out (option-table.js), or null.
function choices(mcq) {
  const options = [], plain = [];
  for (const [i, o] of mcq.options.entries()) {
    const html = String(o?.text ?? '');
    let lines = runs(html);
    if (!lines) return null;
    const img = o.image || o.url;
    if (img) {
      const src = imageUrl(img);
      if (!src) return null;
      lines = [...lines, [{img: src}]];
    }
    if (!lines.length) return null;
    const words = plainOf(lines);
    if (words.length > LIMITS.optionChars) return null;
    if (bareMarker(words, i)) lines = [[{x: '(' + (i + 1) + ')'}]];
    options.push(lines);
    plain.push(plainOf(lines));
  }
  const keys = options.map(l => JSON.stringify(l));
  if (new Set(keys).size !== keys.length) return null;
  let grid = null;
  if (!options.some(l => imagesIn(l))) {
    const t = optionTable.fromOptions(plain);
    if (t && t.rows.length === options.length) grid = {head: t.head, rows: t.rows};
  }
  return {options, plain, grid};
}

module.exports = {runs, imageUrl, colour, table, stem, choices, plainOf, LIMITS};
