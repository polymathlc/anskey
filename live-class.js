/* =====================================================================
   live-class.js — 🎥 the live class: a video lesson inside Ans Key (v1.207.0)
   ---------------------------------------------------------------------
   Zoom on one screen and Ans Key on another was too much for some
   students. This puts the class INSIDE the app: the teacher's camera and
   shared screen, every student's camera, and questions the teacher pushes
   that pop up over the video on the student's screen. The teacher sees
   every answer in one board, marks it, gives points through the reward
   roster, and ends the lesson with a participation report for each
   student's parent.

   THE MEDIA is LiveKit (LiveKit Cloud, Singapore). The browser never holds
   a LiveKit secret: functions/live-class.js signs a short token for ONE
   identity in ONE room. Identities are the server's, so a student can never
   pose as the teacher (`t:`), a roster child is `r:<students doc id>` (their
   marks land on the same record the wheel uses) and a trial child is
   `g:<device account>`.

   QUESTIONS AND ANSWERS travel as LiveKit data messages (topic "plc"),
   reliable, and are made robust for weak wifi on top of that:
     • a student's answer waits in an OUTBOX (sessionStorage) and is sent
       again until the teacher's device acknowledges it — a dropped link, a
       teacher whose tab reloaded, a student who rejoined, all still arrive;
     • a student who (re)joins says "hello" and the teacher's device sends
       back every open question meant for them;
     • pictures (a question's worksheet snip, a student's photo of their
       working) go in numbered chunks under the data channel's size limit.

   THE TEACHER'S BOARD is the record: it is saved to the teacher's own tree
   (users/{uid}/liveClass/{epoch}) by the glue, so a reload restores it.

   Pure helpers live on LiveClass.pure (tools/live-class-tests.mjs runs
   them under node). create(env) builds the window. Everything a student or
   a question wrote is put on screen with textContent, never as markup.
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = '1.269.0';
  var TOPIC = 'plc';
  var KINDS = ['mcq', 'blank', 'open', 'cloze'];
  var KIND_LABEL = { mcq: 'Multiple choice', blank: 'Fill in the blank', open: 'Open-ended', cloze: 'Fill in the keywords' };
  var LIMITS = {
    leaveLog: 80,
    text: 1500,            // v1.251.0: a table typed into the words needs room (was 600)
    option: 240,           // a table row written out ("Circle: X; Triangle: Y; Square: Z") must never be cut short
    options: 6,
    accepted: 8,
    answer: 1200,
    gaps: 8,               // 🔤 keyword blanks in one fill-in-the-keywords question
    gapChars: 120,
    name: 60,
    chunk: 12000,          // characters per data message (LiveKit's reliable limit is ~15 KiB)
    imageChars: 900000,    // ~650 KB of JPEG as a data URL, the most one picture may be
    photoPx: 1100,
    questionImgPx: 1400,
    questions: 120,
    resendMs: 4000,
    ackWaitMs: 15000,
    helloMs: 6000,
    poorLowDataMs: 12000,
    rejoinTries: 6
  };
  var WIN_KEY = 'polymath.liveClass.win.v1';
  var STUDENT_WIN_KEY = 'polymath.liveClass.win.v2:student';   // 🖥 v1.225.0: the bigger first window reaches everyone once
  var PREF_KEY = 'polymath.liveClass.prefs.v1';
  var OUTBOX_PREFIX = 'polymath.liveClass.outbox.v1:';
  var PICK_KEY = 'polymath.liveClass.pick.v1';
  var DEMO_PREF_KEY = 'polymath.liveClass.prefs.v1:demo';   // 🧪 a demo student window's own choices
  // 🔗 This device's own class link (v1.210.0): the code from a personal link
  // or a PIN, kept so next time "You are Amy Tan — Join" is one tap.
  var PASS_KEY = 'polymath.liveClass.pass.v1';
  // 📈 Performance tracking (v1.216.0): how long this device's class screen
  // was hidden (another app, another tab, the phone locked) in this lesson,
  // kept per lesson so a reload does not forget it.
  var FOCUS_PREFIX = 'polymath.liveClass.focus.v1:';

  /* ================================================================
     PURE HELPERS
     ================================================================ */

  function str(v) { return v == null ? '' : String(v); }
  function clean(v, max) {
    return str(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, max);
  }
  // The table an option list spells out ("Circle: X; Triangle: Y; …" in every
  // option), or null — option-table.js, shared with the CER app and Question of
  // the Day. Without that file loaded the options stay as lines.
  function optionTableOf(options) {
    var T = root.PolymathOptionTable;
    return T && Array.isArray(options) ? T.fromOptions(options) : null;
  }
  // 🔤 Long options get a row each (v1.238.0). Two columns of a sentence each
  // wrap to a word or two a line, which a child cannot read at a glance; short
  // options ("Iron", "True") stay side by side. One rule, read by the card.
  var OPTION_LONG_CHARS = 34;
  function optionsLong(options) {
    if (!Array.isArray(options)) return false;
    for (var i = 0; i < options.length; i++) if (str(options[i]).length > OPTION_LONG_CHARS) return true;
    return false;
  }
  function oneLine(v, max) { return str(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }
  function randomId(prefix) {
    var a = '';
    try {
      var b = new Uint8Array(9);
      (root.crypto || globalThis.crypto).getRandomValues(b);
      for (var i = 0; i < b.length; i++) a += ('0' + b[i].toString(16)).slice(-2);
    } catch (e) {
      a = Math.random().toString(36).slice(2) + Date.now().toString(36);
    }
    return (prefix || '') + a.slice(0, 16);
  }
  function validId(id) { return /^[A-Za-z0-9_-]{1,64}$/.test(str(id)); }
  function validIdentity(id) { return /^[trg]:[A-Za-z0-9_-]{1,128}$/.test(str(id)); }
  function roleOfIdentity(id) {
    var c = str(id).charAt(0);
    return c === 't' ? 'teacher' : c === 'r' || c === 'g' ? 'student' : '';
  }
  function letter(i) { return String.fromCharCode(65 + i); }

  // A data URL we will draw: JPEG / PNG / WebP pictures only, never markup.
  function validImage(d) {
    var s = str(d);
    return s.length > 30 && s.length <= LIMITS.imageChars && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s);
  }

  // THE ONE DOOR into a question, on BOTH sides: the teacher's composer
  // builds one through it, and a student's device rebuilds what arrived
  // through it, so a malformed message can never draw a broken pop-up.
  function cleanQuestion(q) {
    if (!q || typeof q !== 'object') return null;
    var kind = KINDS.indexOf(q.kind) !== -1 ? q.kind : '';
    if (!kind) return null;
    var id = validId(q.id) ? q.id : '';
    if (!id) return null;
    var text = clean(q.text, LIMITS.text);
    var out = { id: id, kind: kind, text: text, at: Number(q.at) || 0, n: Math.max(0, Math.min(999, Math.floor(Number(q.n) || 0))) };
    if (kind === 'mcq') {
      var opts = (Array.isArray(q.options) ? q.options : []).map(function (o) { return oneLine(o, LIMITS.option); });
      while (opts.length && !opts[opts.length - 1]) opts.pop();
      opts = opts.slice(0, LIMITS.options).map(function (o, i) { return o || letter(i); });
      if (opts.length < 2) return null;
      out.options = opts;
      var ans = q.answer == null || q.answer === '' ? -1 : Math.floor(Number(q.answer));
      out.answer = ans >= 0 && ans < opts.length ? ans : -1;
    } else if (kind === 'blank') {
      var acc = Array.isArray(q.accepted) ? q.accepted : str(q.accepted).split(/[|\n]/);
      out.accepted = acc.map(function (a) { return oneLine(a, LIMITS.option); }).filter(Boolean).slice(0, LIMITS.accepted);
    } else if (kind === 'cloze') {
      // 🔤 The AI's answer with the teacher's chosen keywords taken out.
      var cz = cleanCloze(q.parts, q.keys);
      if (!cz) return null;
      out.parts = cz.parts;
      if (cz.keys) out.keys = cz.keys;
      var full = clean(q.model, LIMITS.answer);
      if (full) out.model = full;
    } else {
      out.photo = q.photo !== false;
      var model = clean(q.model, LIMITS.answer);
      if (model) out.model = model;
    }
    // 📸 v1.241.0: a picture only the teacher sees (it shows the answer) is
    // no question by itself: the words must carry it.
    var imgHidden = q.imgHidden === true;
    if (!text && (!q.img || imgHidden) && kind !== 'cloze') return null;
    if (q.img && typeof q.img === 'object' && validId(q.img.ref)) {
      out.img = { ref: q.img.ref, n: Math.max(1, Math.min(200, Number(q.img.n) || 1)) };
      if (imgHidden) out.imgHidden = true;
    }
    var to = q.to;
    if (Array.isArray(to)) {
      out.to = to.filter(validIdentity).filter(function (id) { return roleOfIdentity(id) === 'student'; }).slice(0, 200);
      if (!out.to.length) out.to = 'all';
    } else {
      out.to = 'all';
    }
    out.open = q.open !== false;
    if (q.ai === true) out.ai = true;
    if (q.revealed === true) out.revealed = true;
    // 🎯 v1.232.0: a question Chung GPT DESIGNED from a screenshot (not read as printed). Teacher's side only.
    if (q.ai === true && ['mcq', 'open', 'cloze', 'tf'].indexOf(q.design) !== -1) out.design = q.design;
    // 🔑 v1.258.0: Chung GPT WROTE this question in class (other numbers, words
    // or what it asks) instead of copying the printed one, so the worksheet's
    // printed answers are not its answers: it is marked against its OWN key
    // (options / accepted / model, and for an open question its short final
    // answers). Teacher's side only, like the key itself.
    if (q.ai === true && q.regen === true) {
      out.regen = true;
      if (kind === 'open') {
        var fin = finalAnswers(q.final);
        if (fin.length) out.final = fin;
      }
    }
    if (q.hidden === true) out.hidden = true;   // 🔒 from the hidden answers: the board covers its answer too
    // 🔮 A prediction (v1.222.0): the class guesses and says how sure they
    // are BEFORE it is taught; `again` is the second round of one, asked
    // after the teaching, so the board can show who changed their mind.
    if (q.predict === true && kind !== 'cloze') out.predict = true;
    if (validId(q.again) && q.again !== id && kind !== 'cloze') out.again = q.again;
    // 🎙 Where a question came from: the teacher's speech or a typed instruction.
    // 🔁 'book' = asked again from the children's own records of earlier lessons.
    if (q.from === 'talk' || q.from === 'typed' || q.from === 'book') out.from = q.from;
    // 🔒 v1.228.0: seconds a child may change a sent answer (0 = until closed).
    // A question saved before the lock existed has none, and keeps none.
    if (q.lock != null) out.lock = cleanLockSecs(q.lock);
    return out;
  }
  // The part of a question a STUDENT's device is sent: never the answer.
  function questionForStudent(q) {
    var c = cleanQuestion(q);
    if (!c) return null;
    var out = { id: c.id, kind: c.kind, text: c.text, at: c.at, n: c.n, open: c.open };
    if (c.options) out.options = c.options.slice();
    if (c.kind === 'open') out.photo = c.photo;
    // A keyword question goes out as the sentence WITH ITS GAPS: the words
    // that fill them (keys) and the full answer (model) never leave the
    // teacher's device until the teacher shows the answer.
    if (c.kind === 'cloze') out.parts = c.parts.slice();
    // 📸 v1.241.0: a picture the teacher kept back never reaches a student,
    // not even its ref (so it cannot be asked for by name).
    if (c.img && !c.imgHidden) out.img = { ref: c.img.ref, n: c.img.n };
    // 🔮 A prediction and its second round travel as flags only: never the answer.
    if (c.predict) out.predict = true;
    if (c.again) out.again = c.again;
    if (c.lock != null) out.lock = c.lock;
    return out;
  }

  // 📸 v1.241.0: the question pictures the class must never be sent (kept
  // for the teacher's marking only). A student's "needimg" for one is refused.
  function privateImageRefs(session) {
    var out = {};
    ((session && session.questions) || []).forEach(function (q) {
      if (q && q.img && q.imgHidden === true && validId(q.img.ref)) out[q.img.ref] = true;
    });
    return out;
  }
  // The ref of the picture a student is sent with this question, or ''.
  function studentImageRef(q) {
    return q && q.img && q.imgHidden !== true && validId(q.img.ref) ? q.img.ref : '';
  }

  /* ---------- 🔤 Fill in the keywords (v1.215.0) ----------
     The teacher takes the AI's (hidden) answer, taps the few words that
     matter and those become blanks. `parts` is the sentence as text pieces
     and blank numbers in order — ["Plants make food by ", 0, " using ", 1,
     "."] — and `keys[i]` the words that were taken out of blank i. */
  function cleanCloze(parts, keys) {
    if (!Array.isArray(parts)) return null;
    var out = [], outKeys = [], chars = 0, haveKeys = Array.isArray(keys);
    var seen = {};
    for (var i = 0; i < parts.length && i < 80; i++) {
      var p = parts[i];
      if (typeof p === 'number') {
        var k = Math.floor(p);
        if (!(k >= 0 && k < 40) || seen[k] || outKeys.length >= LIMITS.gaps) continue;
        seen[k] = true;
        var words = haveKeys ? (Array.isArray(keys[k]) ? keys[k] : keys[k] != null ? [keys[k]] : []) : [];
        words = words.map(function (w) { return oneLine(w, LIMITS.gapChars); }).filter(Boolean).slice(0, LIMITS.accepted);
        out.push(outKeys.length);
        outKeys.push(words);
      } else {
        var t = str(p).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').replace(/[ \t]{2,}/g, ' ');
        if (!t) continue;
        t = t.slice(0, Math.max(0, LIMITS.answer - chars));
        if (!t) continue;
        chars += t.length;
        if (out.length && typeof out[out.length - 1] === 'string') out[out.length - 1] += t; else out.push(t);
      }
    }
    if (!outKeys.length) return null;
    var res = { parts: out };
    if (haveKeys) res.keys = outKeys;
    return res;
  }
  function gapCount(q) { return q && Array.isArray(q.parts) ? q.parts.filter(function (p) { return typeof p === 'number'; }).length : 0; }
  // The sentence as a student wrote it in: their words in [brackets].
  function clozeText(parts, words) {
    return (parts || []).map(function (p) {
      if (typeof p !== 'number') return str(p);
      var w = Array.isArray(words) ? oneLine(words[p], LIMITS.gapChars) : '';
      return '[' + (w || '___') + ']';
    }).join('');
  }
  // The full sentence with the taken-out words back in (the teacher's copy).
  function clozeFull(q) {
    if (!q || !q.parts) return '';
    return q.parts.map(function (p) { return typeof p === 'number' ? ((q.keys && q.keys[p] && q.keys[p][0]) || '___') : str(p); }).join('');
  }
  // The words of an answer, one token per word or space, for the teacher to
  // tap: lead/trail punctuation stays in the sentence, the word goes.
  function clozeTokens(text) {
    var out = [];
    str(text).replace(/\r\n?/g, '\n').split(/(\s+)/).forEach(function (t) {
      if (!t) return;
      if (/^\s+$/.test(t)) { out.push({ t: t, space: true }); return; }
      var m = /^([("'\u201c\u2018\[]*)(.*?)([)"'\u201d\u2019\].,!?;:]*)$/.exec(t);
      var core = m ? m[2] : t;
      if (!core) { out.push({ t: t }); return; }
      out.push({ t: t, word: true, lead: m[1], core: core, trail: m[3] });
    });
    return out;
  }
  // The tapped words → parts + keys. Words tapped side by side (only a space
  // between) are ONE blank: "light energy" is one gap, not two.
  function clozeFrom(text, picks) {
    var toks = clozeTokens(text), parts = [], keys = [], buf = '', open = false, gap = '';
    var picked = function (i) { return Array.isArray(picks) ? picks.indexOf(i) !== -1 : !!(picks && picks[i]); };
    toks.forEach(function (tk, i) {
      if (tk.space) { if (open) gap += tk.t; else buf += tk.t; return; }
      if (tk.word && picked(i)) {
        if (open && gap && !tk.lead) { keys[keys.length - 1][0] += ' ' + tk.core; gap = ''; }
        else {
          buf += gap; gap = '';
          buf += tk.lead;
          if (buf) parts.push(buf);
          buf = '';
          parts.push(keys.length);
          keys.push([tk.core]);
        }
        open = !tk.trail;
        buf += tk.trail;
        return;
      }
      if (open) { buf += gap; gap = ''; open = false; }
      buf += tk.t;
    });
    buf += gap;
    if (buf) parts.push(buf);
    return keys.length ? cleanCloze(parts, keys) : null;
  }
  // The AI's keywords, found in the answer's words: which tokens to light.
  function pickKeywords(text, keywords) {
    var toks = clozeTokens(text), picks = {};
    var norm = function (s) { return str(s).toLowerCase().replace(/[^a-z0-9\u00c0-\u024f%°]+/g, ''); };
    var wordIdx = [];
    toks.forEach(function (tk, i) { if (tk.word) wordIdx.push(i); });
    (Array.isArray(keywords) ? keywords : []).slice(0, LIMITS.gaps).forEach(function (kw) {
      var want = str(kw).split(/\s+/).map(norm).filter(Boolean);
      if (!want.length) return;
      for (var a = 0; a + want.length <= wordIdx.length; a++) {
        var ok = true;
        for (var b = 0; b < want.length; b++) if (norm(toks[wordIdx[a + b]].core) !== want[b]) { ok = false; break; }
        if (ok) { for (var c = 0; c < want.length; c++) picks[wordIdx[a + c]] = true; break; }
      }
    });
    return picks;
  }
  function meantFor(q, identity) {
    if (!q) return false;
    return q.to === 'all' || (Array.isArray(q.to) && q.to.indexOf(identity) !== -1);
  }

  // An answer: an option index, a few words, or a paragraph (+ a photo).
  function cleanAnswer(kind, value) {
    if (kind === 'mcq') {
      var i = Math.floor(Number(value));
      return isFinite(i) && i >= 0 && i < LIMITS.options ? i : null;
    }
    if (kind === 'blank') { var b = oneLine(value, 200); return b || null; }
    if (kind === 'open') { var o = clean(str(value).replace(/\r\n?/g, '\n'), LIMITS.answer); return o; }
    if (kind === 'cloze') {
      if (!Array.isArray(value)) return null;
      var words = value.slice(0, LIMITS.gaps).map(function (w) { return oneLine(w, LIMITS.gapChars); });
      return words.some(Boolean) ? words : null;
    }
    return null;
  }

  // Fill-in-the-blank marking. Generous on the things a child cannot see as
  // different (case, spaces, a full stop, "the"), exact on the thing that
  // matters (the word or the number). "0.5", ".5" and "1/2" are one number;
  // "3 cm" matches an accepted "3" only when the teacher wrote no unit.
  function normAnswer(s) {
    return oneLine(s, 200).toLowerCase()
      .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/^(the|a|an)\s+/, '')
      .replace(/[.!?;:,]+$/, '')
      .replace(/\s*([+\-×x*÷/=])\s*/g, '$1')
      .replace(/\s+/g, ' ').trim();
  }
  function numberOf(s) {
    // A mixed number first ("1 1/2"), before the spaces are taken out and
    // it reads as 11/2.
    var m = /^([+-]?\d+)\s+(\d+)\/(\d+)$/.exec(str(s).trim());
    if (m && Number(m[3]) !== 0) return Number(m[1]) + (/^-/.test(m[1]) ? -1 : 1) * Number(m[2]) / Number(m[3]);
    var t = str(s).replace(/,(?=\d{3}\b)/g, '').replace(/\s+/g, '');
    m = /^([+-]?\d+)\/(\d+)$/.exec(t);
    if (m && Number(m[2]) !== 0) return Number(m[1]) / Number(m[2]);
    if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return Number(t);
    return null;
  }
  function splitUnit(s) {
    var m = /^\s*([+-]?[\d.,/ ]*\d)\s*([a-z°%$¢µ²³/]+[a-z0-9²³]*)?\s*$/i.exec(str(s));
    if (!m) return null;
    var n = numberOf(m[1]);
    return n == null ? null : { n: n, unit: (m[2] || '').toLowerCase() };
  }
  function blankMatches(accepted, value) {
    var v = normAnswer(value);
    if (!v) return false;
    for (var i = 0; i < accepted.length; i++) {
      var a = normAnswer(accepted[i]);
      if (!a) continue;
      if (a === v) return true;
      var na = splitUnit(a), nv = splitUnit(v);
      if (na && nv && Math.abs(na.n - nv.n) <= 1e-9 * Math.max(1, Math.abs(na.n))) {
        if (!na.unit || na.unit === nv.unit) return true;
      }
    }
    return false;
  }
  // true / false when the device can tell, null when only the teacher can.
  function autoMark(q, value) {
    if (!q) return null;
    if (q.kind === 'mcq') return q.answer >= 0 && value != null ? Number(value) === q.answer : null;
    if (q.kind === 'blank') return q.accepted && q.accepted.length && value != null ? blankMatches(q.accepted, value) : null;
    if (q.kind === 'cloze') return clozeAuto(q, value);
    return null;
  }
  // Every gap filled with the word that was taken out (or the same number)
  // is ✓ straight away. Anything else is NOT ✗ here: a different word can
  // still be right ("sunlight" for "light energy"), so it goes to the AI to
  // judge and the teacher has the last word.
  function clozeAuto(q, value) {
    if (!q || !q.keys || !Array.isArray(value)) return null;
    var n = gapCount(q);
    if (!n) return null;
    for (var i = 0; i < n; i++) {
      if (!q.keys[i] || !q.keys[i].length || !blankMatches(q.keys[i], value[i])) return null;
    }
    return true;
  }
  function answerText(q, value) {
    if (!q || value == null) return '';
    if (q.kind === 'mcq') {
      var i = Number(value);
      return q.options && q.options[i] != null ? letter(i) + '. ' + q.options[i] : '';
    }
    if (q.kind === 'cloze') return Array.isArray(value) ? clozeText(q.parts, value) : '';
    return str(value);
  }

  /* ---------- messages ---------- */
  function encode(msg) {
    var text = JSON.stringify(msg);
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(text);
    var out = new Uint8Array(text.length);
    for (var i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 255;
    return out;
  }
  function decode(bytes) {
    try {
      var text = typeof TextDecoder === 'function' ? new TextDecoder().decode(bytes) : String.fromCharCode.apply(null, bytes);
      if (text.length > 64000) return null;
      var m = JSON.parse(text);
      return m && typeof m === 'object' && typeof m.t === 'string' ? m : null;
    } catch (e) { return null; }
  }
  // A picture in pieces small enough for one reliable data message each.
  function chunkImage(dataUrl, ref, size) {
    size = size || LIMITS.chunk;
    var s = str(dataUrl), n = Math.max(1, Math.ceil(s.length / size)), out = [];
    for (var i = 0; i < n; i++) out.push({ t: 'img', ref: ref, i: i, n: n, d: s.slice(i * size, (i + 1) * size) });
    return out;
  }
  // Collects pieces; returns the whole picture once every piece is in.
  function makeAssembler() {
    var parts = {};
    return {
      add: function (m) {
        if (!m || !validId(m.ref) || typeof m.d !== 'string') return null;
        var n = Math.floor(Number(m.n)), i = Math.floor(Number(m.i));
        if (!(n >= 1 && n <= 200 && i >= 0 && i < n)) return null;
        var p = parts[m.ref] || (parts[m.ref] = { n: n, got: {}, count: 0, at: Date.now() });
        if (p.n !== n) return null;
        if (p.got[i] == null) { p.got[i] = m.d; p.count++; }
        if (p.count < n) return null;
        var whole = '';
        for (var k = 0; k < n; k++) whole += p.got[k];
        delete parts[m.ref];
        return validImage(whole) ? whole : null;
      },
      has: function (ref) { return !!parts[ref]; },
      sweep: function (maxAgeMs) {
        var now = Date.now();
        Object.keys(parts).forEach(function (k) { if (now - parts[k].at > maxAgeMs) delete parts[k]; });
      }
    };
  }

  /* ---------- the student's outbox ---------- */
  // Pending answers keyed by answer id. An answer is dropped only when the
  // teacher's device has acknowledged it, or when a newer answer to the SAME
  // question replaces it.
  function outboxAdd(box, entry) {
    var next = {};
    Object.keys(box || {}).forEach(function (k) { if (box[k] && box[k].qid !== entry.qid) next[k] = box[k]; });
    next[entry.aid] = entry;
    return next;
  }
  function outboxAck(box, aid) {
    var next = {};
    Object.keys(box || {}).forEach(function (k) { if (k !== aid) next[k] = box[k]; });
    return next;
  }
  function outboxDue(box, now, everyMs) {
    return Object.keys(box || {}).map(function (k) { return box[k]; })
      .filter(function (e) { return e && (!e.sentAt || now - e.sentAt >= everyMs); })
      .sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
  }

  /* ---------- the teacher's record of the lesson ---------- */
  function emptySession(epoch, slot, startedAt) {
    return { v: 1, epoch: Number(epoch) || 0, slot: str(slot), startedAt: Number(startedAt) || 0, endedAt: 0,
      questions: [], answers: {}, people: {}, notes: {}, talk: [], chat: {} };
  }
  function cleanPerson(p) {
    return {
      identity: str(p.identity), name: oneLine(p.name, LIMITS.name) || 'Student', kind: ['roster', 'makeup', 'trial', 'demo'].indexOf(p.kind) !== -1 ? p.kind : 'roster',
      rosterId: validId(p.rosterId) || /^[A-Za-z0-9_-]{1,128}$/.test(str(p.rosterId)) ? str(p.rosterId) : '',
      home: oneLine(p.home, 120), joinedAt: Number(p.joinedAt) || 0, leftAt: Number(p.leftAt) || 0,
      ms: Number(p.ms) || 0, hands: Number(p.hands) || 0, here: !!p.here, since: Number(p.since) || 0,
      via: p.via === 'zoom' ? 'zoom' : '',
      // 📒 v1.229.0: the account they joined with (from the token the server
      // made), so their answers can be filed on that account's record too.
      uid: /^[A-Za-z0-9_-]{1,128}$/.test(str(p.uid)) ? str(p.uid) : '',
      // 📈 v1.216.0: milliseconds the class screen was hidden on the child's
      // device, and how many times it was left (their device's own count).
      away: Math.max(0, Math.min(FOCUS_MAX_MS, Number(p.away) || 0)), awayN: Math.max(0, Math.min(9999, Math.floor(Number(p.awayN) || 0))),
      // 👀 v1.217.0: every time they left the lesson screen, by the teacher's
      // clock: { at (when they left), ms (how long; 0 = still away), k: 'away' | 'photo' }.
      leaves: cleanLeaves(p.leaves)
    };
  }
  /* ---------- 👀 leaving the lesson screen (v1.217.0) ----------
     Zhi Kai, 18 Nov 2026: "students will use AI to generate answers". The
     child's device now counts EVERY time the lesson stops being the thing in
     front of them: another tab, another app, the window minimised, the phone
     locked, or a click on another window (the browser window losing focus).
     A blip under LEAVE_MIN_MS (a click on the address bar) is not counted.
     Opening the camera for "📷 Add a photo of my working" is recorded as a
     photo, not as leaving. The teacher's device is told the moment a child
     leaves and when they come back, and an answer carries how often the
     child left while that question was open and how soon after coming back
     they sent it. It cannot see a second device, and a 📱 Zoom answer phone
     (which sits behind Zoom by design) reports nothing. */
  var LEAVE_MIN_MS = 2000;
  var LEAVES_KEEP = 60;
  var BACK_RECENT_S = 60;
  function cleanLeave(x) {
    if (!x || typeof x !== 'object') return null;
    var at = Math.floor(Number(x.at) || 0);
    if (!(at > 0)) return null;
    return { at: at, ms: Math.max(0, Math.min(FOCUS_MAX_MS, Math.floor(Number(x.ms) || 0))), k: x.k === 'photo' ? 'photo' : 'away' };
  }
  function cleanLeaves(list) {
    return (Array.isArray(list) ? list : []).map(cleanLeave).filter(Boolean).slice(-LEAVES_KEEP);
  }
  // The teacher's device hears "left" (out: true) and "back" (out: false, ms).
  // A "back" closes the open leave; a "back" whose "left" was lost is added
  // with its start worked out from how long the child was away.
  function personLeave(session, identity, msg, now) {
    var p = session && session.people && session.people[identity];
    if (!p || !msg || (msg.out !== true && msg.out !== false)) return session;
    var q = cleanPerson(p);
    var list = q.leaves.slice();
    var last = list.length ? list[list.length - 1] : null;
    var k = msg.k === 'photo' ? 'photo' : 'away';
    if (msg.out === true) {
      if (last && last.ms === 0) return session;            // already away
      list.push({ at: now, ms: 0, k: k });
    } else {
      var ms = Math.max(LEAVE_MIN_MS, Math.min(FOCUS_MAX_MS, Math.floor(Number(msg.ms) || 0)));
      if (last && last.ms === 0) list[list.length - 1] = { at: last.at, ms: Math.max(ms, Math.min(FOCUS_MAX_MS, now - last.at)), k: last.k };
      else list.push({ at: Math.max(1, now - ms), ms: ms, k: k });
    }
    q.leaves = list.slice(-LEAVES_KEEP);
    var people = Object.assign({}, session.people); people[identity] = q;
    return Object.assign({}, session, { people: people });
  }
  function isAwayNow(p) {
    var l = p && Array.isArray(p.leaves) && p.leaves.length ? p.leaves[p.leaves.length - 1] : null;
    return !!(l && l.ms === 0);
  }
  // What an answer says about leaving: { n: times left while the question was
  // open, ms: for how long in all, back: seconds from the last return to the
  // answer (-1 = had not left) }. From the child's own device.
  function cleanOut(x) {
    if (!x || typeof x !== 'object') return null;
    var n = Math.max(0, Math.min(99, Math.floor(Number(x.n) || 0)));
    if (!n) return null;
    var back = Math.floor(Number(x.back));
    return { n: n, ms: Math.max(0, Math.min(FOCUS_MAX_MS, Math.floor(Number(x.ms) || 0))), back: isFinite(back) && back >= 0 ? Math.min(3600, back) : -1 };
  }
  // The child's side: from their leave log [{from, to, k}] (their own clock),
  // what to say about leaving with an answer to a question that arrived at gotAt.
  function outForAnswer(log, gotAt, sentAt) {
    var n = 0, ms = 0, lastBack = 0;
    (Array.isArray(log) ? log : []).forEach(function (x) {
      if (!x || x.k === 'photo') return;
      var to = x.to || sentAt;
      if (to <= gotAt || x.from >= sentAt) return;
      n++; ms += Math.max(0, Math.min(to, sentAt) - Math.max(x.from, gotAt));
      if (x.to && x.to > lastBack) lastBack = x.to;
    });
    if (!n) return null;
    return { n: n, ms: Math.round(ms), back: lastBack ? Math.max(0, Math.round((sentAt - lastBack) / 1000)) : 0 };
  }
  // A flagged answer: the child left while the question was open.
  function outWords(o) {
    o = cleanOut(o);
    if (!o) return '';
    return 'left the lesson ' + (o.n === 1 ? 'once' : o.n + ' times') + ' during this question (' + secondsWords(Math.round(o.ms / 1000)) + ')' +
      (o.back >= 0 && o.back <= BACK_RECENT_S ? ', answered ' + secondsWords(o.back) + ' after coming back' : '');
  }
  // For the teacher: the leaves, counted and listed (photos apart).
  function leaveSummary(session, identity, now) {
    var p = session && session.people && session.people[identity];
    if (!p) return null;
    var list = cleanLeaves(p.leaves);
    var away = list.filter(function (x) { return x.k !== 'photo'; });
    var flagged = 0;
    Object.keys((session && session.answers) || {}).forEach(function (qid) {
      var e = session.answers[qid][identity];
      if (e && cleanOut(e.out)) flagged++;
    });
    var longest = 0, total = 0;
    away.forEach(function (x) { var ms = x.ms || Math.max(0, now - x.at); total += ms; if (ms > longest) longest = ms; });
    return { count: away.length, photos: list.length - away.length, totalMs: total, longestMs: longest, awayNow: isAwayNow({ leaves: list }), flagged: flagged,
      list: away.map(function (x) { return { at: x.at, clock: sgClock(x.at), ms: x.ms, now: x.ms === 0 }; }) };
  }
  // A participant arriving or leaving: presence is counted in milliseconds so
  // a child who drops out on weak wifi and comes back keeps every minute.
  function personJoined(session, info, now) {
    var id = str(info.identity);
    if (!validIdentity(id) || roleOfIdentity(id) !== 'student') return session;
    var prev = session.people[id] ? cleanPerson(session.people[id]) : cleanPerson({ identity: id, joinedAt: now });
    var p = cleanPerson(Object.assign({}, prev, {
      name: info.name || prev.name, kind: info.kind || prev.kind, rosterId: info.rosterId || prev.rosterId, home: info.home || prev.home,
      uid: info.uid || prev.uid,
      via: info.via === undefined ? prev.via : info.via
    }));
    if (!p.here) { p.here = true; p.since = now; }
    if (!p.joinedAt) p.joinedAt = now;
    var people = Object.assign({}, session.people); people[id] = p;
    return Object.assign({}, session, { people: people });
  }
  function personLeft(session, identity, now) {
    var p = session.people[identity];
    if (!p || !p.here) return session;
    var q = cleanPerson(p);
    q.ms += Math.max(0, now - (q.since || now)); q.here = false; q.since = 0; q.leftAt = now;
    var people = Object.assign({}, session.people); people[identity] = q;
    return Object.assign({}, session, { people: people });
  }
  // 📈 A student's device reports how long the class screen was hidden. The
  // count only ever goes up (a late, older report never lowers it), and is
  // capped so a broken clock cannot claim a child was away for a day.
  var FOCUS_MAX_MS = 6 * 3600 * 1000;
  function personFocus(session, identity, msg, now) {
    var p = session && session.people && session.people[identity];
    if (!p || !msg) return session;
    var away = Math.max(0, Math.min(FOCUS_MAX_MS, Math.floor(Number(msg.away) || 0)));
    var n = Math.max(0, Math.min(9999, Math.floor(Number(msg.n) || 0)));
    var q = cleanPerson(p);
    if (away <= q.away && n <= q.awayN) return session;
    q.away = Math.max(q.away, away); q.awayN = Math.max(q.awayN, n);
    var people = Object.assign({}, session.people); people[identity] = q;
    return Object.assign({}, session, { people: people });
  }
  function presentMs(p, now) {
    if (!p) return 0;
    return (Number(p.ms) || 0) + (p.here && p.since ? Math.max(0, now - p.since) : 0);
  }
  function minutesPresent(p, now) {
    if (!p) return 0;
    var ms = (Number(p.ms) || 0) + (p.here && p.since ? Math.max(0, now - p.since) : 0);
    return Math.round(ms / 60000);
  }
  // An answer arriving at the teacher's device. Returns the new session and
  // whether this was news (a resend of an answer already held is not).
  function recordAnswer(session, identity, msg, now) {
    var q = null;
    for (var i = 0; i < session.questions.length; i++) if (session.questions[i].id === msg.qid) q = session.questions[i];
    if (!q || !validIdentity(identity) || !meantFor(q, identity) || !validId(msg.aid)) return { session: session, fresh: false, reason: 'unknown' };
    var byQ = session.answers[q.id] || {};
    var had = byQ[identity];
    if (had && (had.aid === msg.aid || (had.attempts || []).some(function (a) { return a.aid === msg.aid; }))) return { session: session, fresh: false, reason: 'duplicate', entry: had };
    if (!q.open) return { session: session, fresh: false, reason: 'closed', entry: had };
    // 🔒 v1.228.0: a change after the lock is refused; the first answer stands.
    if (editLocked(q, had, msg, now)) return { session: session, fresh: false, reason: 'locked', entry: had };
    var value = cleanAnswer(q.kind, msg.v);
    var hasPhoto = !!msg.ph && validId(msg.ph);
    if ((value == null || value === '') && !hasPhoto) return { session: session, fresh: false, reason: 'empty' };
    var entry = { aid: msg.aid, v: value, at: now, sentAt: Number(msg.at) || now, auto: autoMark(q, value), ok: null, pts: 0, ph: hasPhoto ? msg.ph : '', edits: had ? (had.edits || 0) + 1 : 0 };
    // 👀 v1.217.0: the child left the lesson while this question was open.
    var out = cleanOut(msg.out);
    if (out) entry.out = out;
    // 🔮 How sure they were (a prediction, or its second round).
    var sure = cleanSure(msg.s);
    if (sure && (q.predict || q.again)) entry.sure = sure;
    if (had) {
      entry.pts = had.pts || 0;
      // Preserve the original work and its marking when a student submits a revision.
      var previous = Object.assign({}, had);
      delete previous.attempts;
      entry.attempts = (had.attempts || []).concat([previous]);
    }
    // 🔒 The lock runs from the FIRST answer, on both clocks.
    entry.firstAt = had ? (Number(had.firstAt) || Number(had.sentAt) || entry.sentAt) : entry.sentAt;
    entry.firstRx = had ? (Number(had.firstRx) || Number(had.at) || now) : now;
    var nb = Object.assign({}, byQ); nb[identity] = entry;
    var answers = Object.assign({}, session.answers); answers[q.id] = nb;
    return { session: Object.assign({}, session, { answers: answers }), fresh: true, entry: entry };
  }
  /* ---------- ✓ ◐ ✗ — marks are PROVISIONAL until the teacher gives them (v1.209.0) ----------
     An answer can carry three marks, and only ONE of them counts:
       • `auto` — the answer key on this device (MCQ, a fill in the blank with
         accepted answers). Instant, and right whenever the key is right.
       • `ai`   — Chung GPT's pre-mark for a written answer: correct / partial
         / wrong with a one-line reason. Quick, and NOT 100% accurate.
       • `ok`   — the TEACHER's mark: ✓ Confirm (the provisional mark becomes
         theirs), Confirm all, or a one-tap override (✓ ◐ ✗).
     The board shows `markOf` (the teacher's, else the provisional one) so a
     class of thirty can be read at a glance. Reports, a student's own screen
     and a rejoin read `confirmedOf` ALONE: a guess never reaches a parent or
     a child as if it were the teacher's. */
  var VERDICTS = ['correct', 'partial', 'wrong'];
  var VERDICT_MARK = { correct: true, partial: 'partial', wrong: false };
  var VERDICT_WORDS = {
    correct: 'correct', right: 'correct', true: 'correct', yes: 'correct', accept: 'correct', accepted: 'correct',
    partial: 'partial', partly: 'partial', 'partly correct': 'partial', 'partially correct': 'partial', 'half': 'partial', 'partial credit': 'partial',
    wrong: 'wrong', incorrect: 'wrong', false: 'wrong', no: 'wrong', reject: 'wrong', 'not correct': 'wrong'
  };
  function cleanMark(v) { return v === true || v === false || v === 'partial' ? v : null; }
  function markWord(m) { return m === true ? '✓' : m === false ? '✗' : m === 'partial' ? '◐' : ''; }
  function cleanVerdict(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var said = oneLine(raw.verdict != null ? raw.verdict : raw.v != null ? raw.v : raw.mark, 40).toLowerCase().replace(/[.!]+$/, '');
    var v = Object.prototype.hasOwnProperty.call(VERDICT_WORDS, said) ? VERDICT_WORDS[said] : '';
    if (!v) return null;
    return { v: v, why: oneLine(raw.why != null ? raw.why : raw.reason, 160), by: oneLine(raw.by, 30), at: Number(raw.at) || 0 };
  }
  // What came back from the model for a batch, as {studentId: verdict}. Only
  // ids that were ASKED about are kept: a reply cannot mark someone else.
  function cleanVerdicts(raw, ids) {
    var want = {};
    (ids || []).forEach(function (id) { want[str(id)] = true; });
    var list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.results) ? raw.results : raw && Array.isArray(raw.marks) ? raw.marks : [];
    var out = {};
    list.forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      var id = str(r.id != null ? r.id : r.student);
      if (!want[id] || out[id]) return;
      var v = cleanVerdict(r);
      if (v) out[id] = v;
    });
    return out;
  }
  function provisionalOf(entry) {
    if (!entry) return null;
    var ai = entry.ai && cleanVerdict(entry.ai);
    if (ai) return VERDICT_MARK[ai.v];
    return entry.auto === true || entry.auto === false ? entry.auto : null;
  }
  function confirmedOf(entry) { return entry ? cleanMark(entry.ok) : null; }
  function markOf(entry) {
    if (!entry) return null;
    var c = confirmedOf(entry);
    return c != null ? c : provisionalOf(entry);
  }
  // Where the mark on the board came from: the teacher, the key or the AI.
  function markSource(entry) {
    if (!entry) return '';
    if (confirmedOf(entry) != null) return 'teacher';
    if (entry.ai && cleanVerdict(entry.ai)) return 'ai';
    if (entry.auto === true || entry.auto === false) return 'key';
    return '';
  }
  // A written answer the key cannot settle goes to Chung GPT once: never an
  // MCQ (the key marks it instantly), never one the teacher has marked, never
  // one already pre-marked, and a blank only when the key did not accept it
  // ("one hundred" against 100 is the model's to judge, not the key's).
  function needsAiMark(q, entry) {
    if (!q || !entry || q.kind === 'mcq') return false;
    // 🔮 A prediction is a guess made before the teaching: nothing to mark yet.
    if (q.predict) return false;
    if (confirmedOf(entry) != null || (entry.ai && cleanVerdict(entry.ai))) return false;
    if ((q.kind === 'blank' || q.kind === 'cloze') && entry.auto === true) return false;
    if (Array.isArray(entry.v)) return entry.v.some(function (w) { return str(w).trim() !== ''; });
    return (entry.v != null && str(entry.v).trim() !== '') || !!entry.ph;
  }
  // Everything the teacher's ✓ Confirm all would do for one question.
  function confirmPlan(session, q) {
    var byQ = (session && session.answers && session.answers[q.id]) || {};
    return Object.keys(byQ).map(function (id) {
      var e = byQ[id];
      return confirmedOf(e) == null && provisionalOf(e) != null ? { identity: id, ok: provisionalOf(e) } : null;
    }).filter(Boolean);
  }
  // The live tally, and WHO is in each part of it (tap a chip to see).
  function tallyOf(session, q, present) {
    var byQ = (session && session.answers && session.answers[q.id]) || {};
    var out = { right: [], partial: [], wrong: [], unmarked: [], waiting: [], toConfirm: [] };
    Object.keys(byQ).forEach(function (id) {
      var m = markOf(byQ[id]);
      (m === true ? out.right : m === false ? out.wrong : m === 'partial' ? out.partial : out.unmarked).push(id);
      if (confirmedOf(byQ[id]) == null && provisionalOf(byQ[id]) != null) out.toConfirm.push(id);
    });
    (present || []).forEach(function (id) { if (meantFor(q, id) && !byQ[id]) out.waiting.push(id); });
    return out;
  }
  // MCQ: who chose which option.
  function choosersOf(session, q, option) {
    var byQ = (session && session.answers && session.answers[q.id]) || {};
    return Object.keys(byQ).filter(function (id) { return Number(byQ[id].v) === option && byQ[id].v !== '' && byQ[id].v != null; });
  }

  /* ================================================================
     🔒 THE TEN-SECOND ANSWER LOCK (v1.228.0)
     Once a student SENDS an answer to a pushed question they have
     `q.lock` seconds (10 by default, the teacher's ⚙ choice, 0 = no lock)
     to change it; then it is locked and the card says so. The clock starts
     at their FIRST send and is never restarted by a change.
       • The child's device enforces it (the card goes read-only and a
         countdown shows how long is left) — studentLockLeft / studentLocked.
       • The teacher's device enforces it AGAIN (editLocked): a change sent
         after the lock is refused and the first answer stands. The two
         times compared are BOTH the child's own clock (sentAt of the first
         answer and of the change), so an answer held in an offline outbox
         and delivered late is judged by when it was written, not when it
         arrived; LOCK_GRACE_MS forgives a slow tap at the very end.
     ================================================================ */
  var LOCK_CHOICES = [0, 5, 10, 20, 30, 60];
  var LOCK_DEFAULT = 10;
  var LOCK_GRACE_MS = 2500;
  function cleanLockSecs(v) {
    var n = Math.floor(Number(v));
    return LOCK_CHOICES.indexOf(n) !== -1 ? n : LOCK_DEFAULT;
  }
  function lockMsOf(q) { return q && q.lock > 0 ? q.lock * 1000 : 0; }
  // How long this child may still change their answer, in ms; null when
  // nothing is counting (no lock, or nothing sent yet).
  function studentLockLeft(q, mine, t) {
    var ms = lockMsOf(q);
    if (!ms || !mine || !mine.sent || !(mine.lockUntil > 0)) return null;
    return Math.max(0, mine.lockUntil - t);
  }
  function studentLocked(q, mine, t) {
    var left = studentLockLeft(q, mine, t);
    return left !== null && left <= 0;
  }
  // The child's own lock end for a send made at `t` (a change keeps the first).
  function lockUntilFor(q, mine, t) {
    var ms = lockMsOf(q);
    if (!ms) return 0;
    return mine && mine.sent && mine.lockUntil > 0 ? mine.lockUntil : t + ms;
  }
  function lockWords(leftMs) {
    var s = Math.max(0, Math.ceil(leftMs / 1000));
    return s + ' second' + (s === 1 ? '' : 's');
  }
  // Teacher's device: may this change replace the answer already held?
  function editLocked(q, had, msg, t) {
    var ms = lockMsOf(q);
    if (!ms || !had) return false;
    var first = Number(had.firstAt) || Number(had.sentAt) || 0;
    var sent = Number(msg && msg.at) || 0;
    if (first && sent) return sent - first > ms + LOCK_GRACE_MS;
    var rx = Number(had.firstRx) || Number(had.at) || 0;
    return rx ? t - rx > ms + LOCK_GRACE_MS : false;
  }
  // Teacher's device: is this answer final (it can no longer change)?
  function entryFinal(q, e, t) {
    if (!q || !e) return false;
    if (!q.open) return true;
    var ms = lockMsOf(q);
    if (!ms) return false;
    var rx = Number(e.firstRx) || Number(e.at) || 0;
    return t >= rx + ms + LOCK_GRACE_MS;
  }
  // When it will be (for the board's "locks in 6 s").
  function entryFinalIn(q, e, t) {
    if (!q || !e || !q.open) return 0;
    var ms = lockMsOf(q);
    if (!ms) return null;
    var rx = Number(e.firstRx) || Number(e.at) || 0;
    return Math.max(0, rx + ms + LOCK_GRACE_MS - t);
  }

  /* ================================================================
     ✨ MARKS COUNT BY THEMSELVES (v1.228.0)
     Zhi Kai: confirming every mark took too much attention while teaching.
     With `autoCount` on (the default), a mark becomes the teacher's mark
     the moment the answer is FINAL (locked, or the question closed):
       • the key's mark (MCQ, an accepted blank) at once;
       • Chung GPT's verdict for a written answer when it arrives;
       • a blank the key REFUSED waits for Chung GPT (the key cannot tell
         "one hundred" from 100); if the AI is off or fails, the key's ✗
         is given.
     It is written as `ok` with `by: 'key' | 'ai'` (so the board still says
     who marked it), sent to the child and counted in reports like any
     mark. The teacher's ✓ ◐ ✗ still overrides, and an answer the teacher
     has touched (`held`) is never re-marked by itself. A prediction is
     never marked. autoCountPlan is the ONE decision.
     ================================================================ */
  function aiStillComing(q, e, aiOn) {
    if (!aiOn || !e || e.aiFail) return false;
    return needsAiMark(q, e);
  }
  function autoCountPlan(session, q, t, aiOn) {
    if (!q || q.predict) return [];
    var byQ = (session && session.answers && session.answers[q.id]) || {};
    return Object.keys(byQ).map(function (id) {
      var e = byQ[id];
      if (!e || e.held || confirmedOf(e) != null) return null;
      if (!entryFinal(q, e, t)) return null;
      if (aiStillComing(q, e, aiOn)) return null;
      var p = provisionalOf(e);
      if (p == null) return null;
      return { identity: id, ok: p, by: markSource(e) };
    }).filter(Boolean);
  }
  // Who gave the mark on the board, in words.
  function markByWords(e, ai) {
    if (!e) return '';
    if (confirmedOf(e) == null) return '';
    if (e.held || !e.by || e.by === 'teacher') return 'your mark';
    if (e.by === 'ai') return 'marked by ' + (ai || 'Chung GPT');
    if (e.by === 'key') return 'marked by the key';
    return 'marked';
  }

  /* ================================================================
     💬 MESSAGES BETWEEN THE TEACHER AND ONE STUDENT (v1.228.0)
     Over the data channel (topic plc): {t:'msg', id, x, at} — the teacher
     to one child (or to everyone), a child to the teacher only. The
     teacher's device keeps the threads on the lesson record (session.chat,
     cleanChat is the one door) so a rejoin shows the last few again.
     ================================================================ */
  // chars 500 (v1.246.0, was 300): a quiz link (a Google Form, a prefilled
  // link) can be long, and a link cut short is a link that does not open.
  var CHAT = { chars: 500, perThread: 60, threads: 120, rejoin: 8 };
  var CHAT_ALL = '*';
  function cleanChatLine(m) {
    if (!m || typeof m !== 'object') return null;
    var x = oneLine(m.x, CHAT.chars);
    if (!x) return null;
    // f: 't' the teacher, 's' the student, 'c' a classmate (v1.259.0).
    var f = m.f === 's' ? 's' : m.f === 'c' ? 'c' : 't';
    var out = { id: validId(m.id) ? m.id : '', f: f, x: x, at: Number(m.at) || 0 };
    if (m.all === true && f === 't') out.all = true;
    // 👥 p: the classmate a student's line went to (f 's'), or came from (f 'c').
    if (f !== 't' && validIdentity(m.p) && roleOfIdentity(m.p) === 'student') out.p = m.p;
    if (f === 'c' && !out.p) return null;
    return out;
  }
  function cleanChat(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    Object.keys(raw).slice(0, CHAT.threads).forEach(function (who) {
      if (who !== CHAT_ALL && !validIdentity(who)) return;
      var list = (Array.isArray(raw[who]) ? raw[who] : []).map(cleanChatLine).filter(Boolean);
      if (list.length) out[who] = list.slice(-CHAT.perThread);
    });
    return out;
  }
  // Add a line to one thread; a line already held (same id) is not added twice.
  function chatAdd(chat, who, line) {
    var l = cleanChatLine(line);
    if (!l || (who !== CHAT_ALL && !validIdentity(who))) return chat || {};
    var c = Object.assign({}, chat || {});
    var list = (c[who] || []).slice();
    if (l.id && list.some(function (m) { return m.id === l.id; })) return c;
    list.push(l);
    list.sort(function (a, b) { return a.at - b.at; });
    c[who] = list.slice(-CHAT.perThread);
    return c;
  }
  /* 🔗 LINKS IN A MESSAGE ARE LINKS (v1.246.0)
     Zhi Kai sends a quiz link in a message and the class had to copy and
     paste it. linkParts(text) is THE ONE DOOR: it splits a message into
     plain words and links, and only an http(s) address (or a bare www.
     one, opened over https) with no user name or password in it is ever a
     link. Everything else — javascript:, data:, file:, a mailto — stays
     words. The window draws the parts with textContent and an <a> per
     link (chatTextNode): a message is NEVER read as markup. */
  var LINK_FIND = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
  var LINK_TRAIL = /[.,;:!?'"»”’>\]}*]$/;
  var LINK_MAX = 2048;
  function linkHref(raw) {
    var s = str(raw).trim();
    if (!s || s.length > LINK_MAX) return '';
    if (/^www\./i.test(s)) s = 'https://' + s;
    if (!/^https?:\/\//i.test(s)) return '';
    var U = root.URL || (typeof URL !== 'undefined' ? URL : null);
    if (!U) return '';
    var u;
    try { u = new U(s); } catch (e) { return ''; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    if (!u.hostname || u.hostname.indexOf('.') < 0 && u.hostname !== 'localhost') return '';
    return u.href;
  }
  // Punctuation that ends a sentence is not part of the link: "Try this:
  // https://x.com/quiz." — and a ")" only stays when the link opened one.
  function linkTrim(raw) {
    var s = raw;
    for (var guard = 0; guard < 20 && s; guard++) {
      var last = s.charAt(s.length - 1);
      if (last === ')') {
        var open = (s.match(/\(/g) || []).length, close = (s.match(/\)/g) || []).length;
        if (close > open) { s = s.slice(0, -1); continue; }
        break;
      }
      if (LINK_TRAIL.test(last)) { s = s.slice(0, -1); continue; }
      break;
    }
    return s;
  }
  function linkParts(text) {
    var t = str(text), out = [], at = 0, m;
    if (!t) return out;
    LINK_FIND.lastIndex = 0;
    while ((m = LINK_FIND.exec(t))) {
      var start = m.index;
      // "xhttps://" or "foo.www.bar" is not the start of a link.
      if (start > 0 && /[A-Za-z0-9@._-]/.test(t.charAt(start - 1))) continue;
      var raw = linkTrim(m[0]);
      var href = linkHref(raw);
      if (!href || /^(?:https?:\/\/|www\.)$/i.test(raw)) continue;
      if (start > at) out.push({ t: 'text', x: t.slice(at, start) });
      out.push({ t: 'link', x: raw, href: href });
      at = start + raw.length;
      LINK_FIND.lastIndex = at;
    }
    if (at < t.length) out.push({ t: 'text', x: t.slice(at) });
    return out;
  }
  function hasLink(text) { return linkParts(text).some(function (p) { return p.t === 'link'; }); }
  // The thread a child sees: their own lines plus every "to everyone" line.
  function chatFor(chat, who) {
    var mine = (chat && chat[who]) || [], all = (chat && chat[CHAT_ALL]) || [];
    // 👥 v1.259.0: what a classmate wrote to them sits in the classmate's
    // thread on the teacher's record; it comes back as a 'c' line.
    var fromPeers = [];
    Object.keys(chat || {}).forEach(function (id) {
      if (id === who || id === CHAT_ALL) return;
      (chat[id] || []).forEach(function (m) { if (m.f === 's' && m.p === who) fromPeers.push({ id: m.id, f: 'c', p: id, x: m.x, at: m.at }); });
    });
    return mine.concat(all, fromPeers).slice().sort(function (a, b) { return a.at - b.at; });
  }
  // A student's line to a classmate is the teacher's copy, not a question
  // for the teacher: it is never counted as waiting for a reply.
  function chatUnread(list, seenAt, from) {
    return (list || []).filter(function (m) { return m.f === from && !(from === 's' && m.p) && m.at > (seenAt || 0); }).length;
  }

  /* ---------- 💬 v1.233.0: only ever the teacher and ONE child ----------
     msgDestinations is the ONE place a message's recipients are chosen, on
     both sides of the call: a child's message goes to the teacher's identity
     and to nobody else — never another child, never the class — and the
     teacher's goes to one child, or to every child here. hearsFrom is the ONE
     door a packet comes in by: a child's device takes NOTHING from another
     child (not a message, not a picture, not a question, not a mark) because
     the only sender it obeys is a `t:` identity. Identities are written into
     the LiveKit token by the server (functions/live-class.js, the admin's
     account alone gets `t:`), students cannot change their own name or
     metadata (canUpdateOwnMetadata false), and LiveKit stamps the sender on
     every packet itself — a child's device cannot claim to be the teacher. */
  /* ---------- 🔕 v1.259.0: the teacher's two message switches ----------
     chatRules = { students, peers }: `students` false = every student's
     messages are OFF (they cannot write to anyone); `peers` true = students
     may also write to a classmate here (OFF unless the teacher turns it on;
     it only counts while `students` is on). The rule lives on the class
     server (functions/live-class.js, action 'chat', teacher only) and is
     handed to every device in its token; the teacher's device tells the
     room at once with {t:'chat'}. LiveKit cannot tell a message packet from
     an answer, so the rule is ENFORCED by the device a message arrives on:
     the teacher's own device drops a student's message while messages are
     off, and a classmate's device drops one unless the teacher's rule lets
     it in (hearsFrom, below). A classmate's message is always copied to the
     teacher, so nothing is said between children that the teacher cannot read. */
  var CHAT_RULES = { students: true, peers: false };
  function cleanChatRules(raw) {
    var r = raw && typeof raw === 'object' ? raw : {};
    return { students: r.students !== false, peers: r.peers === true };
  }
  function peersOpen(rules) { var r = cleanChatRules(rules); return r.students && r.peers; }
  // A press on a switch: the rules after it, or null when nothing changes.
  function chatRulesChange(rules, change) {
    var cur = cleanChatRules(rules), c = change && typeof change === 'object' ? change : {}, moved = false;
    if (typeof c.students === 'boolean') { cur.students = c.students; moved = true; }
    if (typeof c.peers === 'boolean') { cur.peers = c.peers; moved = true; }
    return moved ? cur : null;
  }
  // The words a child sees about what they may do now.
  function chatRuleWords(rules) {
    var r = cleanChatRules(rules);
    if (!r.students) return { off: true, line: '🔕 Your teacher has turned messages off for now. Raise your hand ✋ if you need help.' };
    if (r.peers) return { off: false, line: '👥 You may message your teacher or a classmate here. Your teacher can read every message.' };
    return { off: false, line: '🔒 Only your teacher sees what you write here.' };
  }

  var QUICK_MSGS = ['Great work! ⭐', 'Please unmute and answer 🎤', 'Have another look at your answer 🔁', 'Camera on please 📷', 'Are you there? 👀', 'Please look at the worksheet 📄', 'I’ll come to you next ✋'];
  function msgDestinations(role, who, teacherId, present, rules) {
    if (role === 'student') {
      // A child writes to the teacher, and only the teacher — unless the
      // teacher has turned messages off (nobody), or let classmates write
      // to each other (that classmate, with a copy to the teacher).
      var tOk = validIdentity(teacherId) && roleOfIdentity(teacherId) === 'teacher';
      var r = cleanChatRules(rules);
      if (!r.students || !tOk) return [];
      if (who && who !== teacherId && peersOpen(r) && validIdentity(who) && roleOfIdentity(who) === 'student' &&
          (present || []).indexOf(who) !== -1) return [who, teacherId];
      return [teacherId];
    }
    if (role !== 'teacher') return [];
    var isKid = function (id) { return validIdentity(id) && roleOfIdentity(id) === 'student'; };
    if (who === CHAT_ALL) {
      var seen = {};
      return (present || []).filter(function (id) { if (!isKid(id) || seen[id]) return false; seen[id] = true; return true; });
    }
    return isKid(who) ? [who] : [];
  }
  // Who a device listens to: the teacher hears children, a child hears the
  // teacher. A packet from anyone else is dropped before it is read.
  // 🔕 v1.259.0: with the packet and the teacher's rules it also says no to
  // a student's message while messages are off (on the teacher's device),
  // and lets ONE kind of packet in from a classmate — a message, while the
  // teacher allows classmates to write — and nothing else, ever.
  function hearsFrom(myRole, fromIdentity, packet, rules) {
    var r = roleOfIdentity(fromIdentity);
    if (!validIdentity(fromIdentity)) return false;
    var isMsg = !!(packet && packet.t === 'msg');
    if (myRole === 'teacher') {
      if (r !== 'student') return false;
      if (isMsg && !cleanChatRules(rules).students) return false;
      if (isMsg && packet.to != null && !peersOpen(rules)) return false;
      return true;
    }
    if (myRole === 'student') {
      if (r === 'teacher') return true;
      return r === 'student' && isMsg && peersOpen(rules);
    }
    return false;
  }
  // Where the 💬 quick box sits: under the button that opened it, else above
  // it, slid left at the right edge, always inside the window (8px margin).
  // No anchor (the child's tile has gone): the middle of the window.
  function quickMsgPlace(anchor, view, w, h) {
    var m = 8, vw = Math.max(0, Number(view && view.width) || 0), vh = Math.max(0, Number(view && view.height) || 0);
    w = Math.max(0, Number(w) || 0); h = Math.max(0, Number(h) || 0);
    var clampX = function (x) { return Math.round(Math.max(m, Math.min(x, vw - w - m))); };
    var clampY = function (y) { return Math.round(Math.max(m, Math.min(y, vh - h - m))); };
    if (!anchor || !(Number(anchor.width) >= 0)) return { left: clampX((vw - w) / 2), top: clampY((vh - h) / 2), side: 'middle' };
    var ax = Number(anchor.left) || 0, ay = Number(anchor.top) || 0, aw = Number(anchor.width) || 0, ah = Number(anchor.height) || 0;
    var left = clampX(ax + aw - w);
    var below = ay + ah + 6;
    if (below + h + m <= vh) return { left: left, top: Math.round(below), side: 'below' };
    var above = ay - h - 6;
    if (above >= m) return { left: left, top: Math.round(above), side: 'above' };
    return { left: left, top: clampY(below), side: 'over' };
  }
  // The words on a tile's 💬 button: what it does, and how many are waiting.
  function msgPillWords(name, unread) {
    var n = Math.max(0, Math.floor(Number(unread) || 0));
    var who = oneLine(name, 60) || 'this student';
    return {
      label: n ? n + ' new' : 'Message',
      title: n ? n + ' new message' + (n === 1 ? '' : 's') + ' from ' + who + ' — press to read and reply' : 'Message ' + who + ' — only they see it',
      hot: n > 0
    };
  }

  /* ---------- 🎛 Who may unmute, who may turn a camera on (v1.228.0) ----------
     The SERVER's rule (functions/live-class.js permAllowed), mirrored here
     only so the teacher's buttons can say what is in force. */
  function permAllowedHere(perms, classPerms, identity, kind) {
    var own = (perms && perms[identity]) || {};
    if (own[kind] === 'allow') return true;
    if (own[kind] === 'block') return false;
    return !(classPerms && classPerms[kind] === true);
  }

  /* ---------- ✨ AI send: a question Chung GPT read off the worksheet ----------
     The model returns DATA; this is the one door from that data to the
     composer's shape, so a reply of the wrong shape can never push a broken
     question (cleanQuestion still guards the push itself). */
  var AI_KIND = { mcq: 'mcq', 'multiple choice': 'mcq', 'multiple-choice': 'mcq', multiplechoice: 'mcq', choice: 'mcq', options: 'mcq',
    blank: 'blank', 'fill in the blank': 'blank', 'fill-in-the-blank': 'blank', fill: 'blank', 'fill in': 'blank', 'short answer': 'blank', short: 'blank', number: 'blank', numeric: 'blank',
    open: 'open', 'open-ended': 'open', 'open ended': 'open', structured: 'open', explain: 'open', long: 'open', written: 'open' };
  var OPTION_LEAD = /^\s*(?:\(?\s*(?:[1-9]|[A-Fa-f])\s*[).:]|\(\s*(?:[1-9]|[A-Fa-f])\s*\))\s*/;
  function questionFromAi(raw) {
    if (typeof raw === 'string') { try { raw = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch (e) { return null; } }
    if (!raw || typeof raw !== 'object') return null;
    if (raw.question && typeof raw.question === 'object') raw = raw.question;
    var said = oneLine(raw.kind != null ? raw.kind : raw.type, 40).toLowerCase();
    var kind = Object.prototype.hasOwnProperty.call(AI_KIND, said) ? AI_KIND[said] : '';
    var text = clean(raw.text != null ? raw.text : raw.question != null ? raw.question : raw.stem, LIMITS.text);
    var options = (Array.isArray(raw.options) ? raw.options : Array.isArray(raw.choices) ? raw.choices : [])
      .map(function (o) { return oneLine(o && typeof o === 'object' ? o.text : o, LIMITS.option).replace(OPTION_LEAD, '').trim(); })
      .filter(Boolean).slice(0, LIMITS.options);
    if (!kind) kind = options.length >= 2 ? 'mcq' : 'open';
    if (kind === 'mcq' && options.length < 2) kind = 'open';
    if (!text && !options.length) return null;
    var out = { kind: kind, text: text, options: kind === 'mcq' ? options : ['', '', '', ''], answer: -1, accepted: '', model: '', photo: true,
      note: oneLine(raw.note != null ? raw.note : raw.why, 160) };
    // 🔮 The model may say the question is a prediction (the teacher asked
    // the class to predict, guess or hypothesise). "yes" / "true" / 1 count.
    var pr = raw.predict != null ? raw.predict : raw.prediction;
    if (pr === true || pr === 1 || /^(true|yes|1|predict|prediction)$/i.test(oneLine(pr, 12))) out.predict = true;
    if (kind === 'mcq') {
      var a = raw.answer != null ? raw.answer : raw.correct;
      var idx = -1;
      // A number is the option's 0-based index (the prompt asks for that);
      // a letter or "(2)" is read the way a worksheet prints it.
      if (typeof a === 'number' && isFinite(a)) idx = Math.floor(a);
      else if (a != null) {
        var t = oneLine(a, LIMITS.option);
        var m = /^\(?\s*([A-Fa-f]|[1-9])\s*\)?\.?$/.exec(t);
        if (m) idx = /[A-Fa-f]/.test(m[1]) ? m[1].toUpperCase().charCodeAt(0) - 65 : Number(m[1]) - 1;
        else { var low = t.replace(OPTION_LEAD, '').toLowerCase(); options.forEach(function (o, i) { if (idx < 0 && o.toLowerCase() === low) idx = i; }); }
      }
      out.answer = idx >= 0 && idx < options.length ? idx : -1;
    } else if (kind === 'blank') {
      var acc = Array.isArray(raw.accepted) ? raw.accepted : raw.accepted != null ? str(raw.accepted).split(/[|\n]/) : raw.answer != null ? [raw.answer] : [];
      out.accepted = acc.map(function (x) { return oneLine(x, LIMITS.option); }).filter(Boolean).slice(0, LIMITS.accepted).join('\n');
    } else {
      out.model = clean(raw.model != null ? raw.model : raw.answer, LIMITS.text);
    }
    return out;
  }
  /* ---------- 🎯 AI send, by type: the teacher chooses what the question becomes (v1.232.0) ----------
     Zhi Kai, 8 Dec 2026: "allow me to choose mcq, open-ended, fill in the
     blanks, true or false or auto. auto means send the ss as question by
     default while the rest ai intervene to design the question, it must crop
     the image and send as well. fill in the blank previews the answer and i
     click keywords to test." — and: "also add optional instructions which can
     direct the question design."
     'auto'  = the screenshot IS the question: Chung GPT only reads it as
               printed (questionFromAi, exactly as before this release).
     'mcq' / 'open' / 'cloze' / 'tf' = Chung GPT DESIGNS a new question of
               that type from what the screenshot shows. The cropped picture
               still goes out with it, every time.
     'cloze' never goes straight out: the teacher sees the answer and taps the
               keywords that become the blanks, then presses 📤 Push.
     True or false is a two-option multiple choice ("True", "False"), so the
     lock, the automatic marks, the tally and the children's records treat it
     exactly as they treat any multiple choice — no new kind for the server,
     the student's card or the record to learn. */
  var AI_SEND_TYPES = ['auto', 'mcq', 'open', 'cloze', 'tf'];
  var AI_SEND_LABEL = { auto: '⚡ Auto', mcq: '🔘 MCQ', open: '✍️ Open-ended', cloze: '🔤 Fill in the blanks', tf: '✅ True or false' };
  var AI_SEND_WORDS = { auto: 'as printed', mcq: 'multiple choice', open: 'open-ended', cloze: 'fill in the blanks', tf: 'true or false' };
  var AI_SEND_TIP = {
    auto: 'Send the screenshot as the question — Chung GPT only reads it as printed (its options and answer) so it can be marked',
    mcq: 'Chung GPT designs a new multiple-choice question from the screenshot; the screenshot goes out with it',
    open: 'Chung GPT designs an open-ended question from the screenshot, with a model answer kept on your device for marking',
    cloze: 'Chung GPT writes the answer; you tap the keywords that become blanks, then push. The screenshot goes out with it',
    tf: 'Chung GPT writes one statement about the screenshot for the class to judge true or false'
  };
  var TF_OPTIONS = ['True', 'False'];
  var AI_SEND_NOTE_MAX = 400;
  function aiSendTypeClean(t) { return AI_SEND_TYPES.indexOf(t) !== -1 ? t : 'auto'; }
  // The optional instruction: plain words, one paragraph, capped.
  function aiSendNoteClean(s) { return clean(str(s).replace(/\s+/g, ' '), AI_SEND_NOTE_MAX); }
  // What goes to the glue's env.readQuestion: plain data, capped.
  // 📸 v1.241.0: `shot` false = the class will NOT see the screenshot (it
  // shows the answer, say), so the glue tells Chung GPT to write everything
  // the question needs into words and never to give the answer away.
  function aiSendAsk(img, type, note, shot) {
    type = aiSendTypeClean(type);
    var out = { img: img, type: type };
    var n = aiSendNoteClean(note);
    if (n) out.note = n;
    if (shot === false) out.shot = false;
    // ✂ v1.251.0: the class sees the words plus only the figures boxed, so the
    // glue asks for the words typed, tables typed and each figure's box.
    else out.pics = true;
    return out;
  }
  /* 🎯 v1.241.0: one-tap phrases that direct the design. A tap ADDS the
     phrase to the instruction (never replaces what the teacher typed), once. */
  var AI_SEND_PRESETS = [
    { id: 'hide', label: '🙈 Don’t give the answer away', text: 'Do not give the answer away in the question or the options' },
    { id: 'harder', label: '⬆ Harder', text: 'Make it harder' },
    { id: 'easier', label: '⬇ Easier', text: 'Make it easier' },
    { id: 'keywords', label: '🔑 Use the keywords', text: 'Use the scientific keywords the answer needs' },
    { id: 'why', label: '❓ Ask why', text: 'Ask the students to explain why' },
    { id: 'numbers', label: '🔢 Change the numbers', text: 'Use different numbers from the printed question' }
  ];
  function aiSendNoteHas(note, phrase) {
    var a = aiSendNoteClean(note).toLowerCase(), b = aiSendNoteClean(phrase).toLowerCase();
    return !!b && a.indexOf(b) !== -1;
  }
  // The instruction with `phrase` added at the end (". " between), unless it
  // is already there or would not fit: then the instruction is unchanged.
  function aiSendNoteAdd(note, phrase) {
    var a = aiSendNoteClean(note), b = aiSendNoteClean(phrase);
    if (!b || aiSendNoteHas(a, b)) return a;
    var out = a ? a.replace(/[\s.;,]+$/, '') + '. ' + b : b;
    return out.length <= AI_SEND_NOTE_MAX ? out : a;
  }
  // The instruction with `phrase` taken out again (a second tap on its chip).
  function aiSendNoteDrop(note, phrase) {
    var a = aiSendNoteClean(note), b = aiSendNoteClean(phrase);
    if (!b) return a;
    var i = a.toLowerCase().indexOf(b.toLowerCase());
    if (i === -1) return a;
    var out = (a.slice(0, i) + a.slice(i + b.length)).replace(/^[\s.;,]+/, '').replace(/\s*[.;,]\s*[.;,](\s*[.;,])*/g, '. ').replace(/[\s.;,]+$/, '');
    return aiSendNoteClean(out);
  }
  // ⚙ v1.241.0: the folded settings in one line, so they need not be open to be known.
  function aiSendSummary(prefs, name) {
    var p = prefs || {};
    var who = oneLine(name, 30) || 'Chung GPT';
    var parts = [p.aiReview ? 'You check before it goes' : 'Goes straight out'];
    if (p.aiMark !== false) parts.push(who + ' marks');
    parts.push(p.autoCount !== false ? 'marks count by themselves' : 'you confirm marks');
    var lock = cleanLockSecs(p.lockSecs == null ? LOCK_DEFAULT : p.lockSecs);
    parts.push(lock ? '🔒 ' + lock + ' s to change' : 'answers open until closed');
    return parts.join(' · ');
  }
  // "True" / "false" / "T" / 0 / 1 / "(2)" → 0 (True) or 1 (False); else -1.
  function tfIndex(a) {
    if (a === true) return 0;
    if (a === false) return 1;
    if (typeof a === 'number' && isFinite(a)) return a === 0 || a === 1 ? a : -1;
    var t = oneLine(a, 20).toLowerCase().replace(/[().\s]/g, '');
    if (/^(true|t|yes|correct|right|a|1st)$/.test(t)) return 0;
    if (/^(false|f|no|wrong|incorrect|b|2nd)$/.test(t)) return 1;
    if (t === '1') return 0;
    if (t === '2') return 1;
    return -1;
  }
  // THE ONE DOOR from a DESIGNED question to the composer's shape. The type
  // the teacher chose WINS: a reply that cannot be made into that type is
  // null (refused in words), never quietly sent as something else.
  function designedQuestion(raw, type) {
    type = aiSendTypeClean(type);
    if (type === 'auto') return questionFromAi(raw);
    if (typeof raw === 'string') { try { raw = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch (e) { return null; } }
    if (!raw || typeof raw !== 'object') return null;
    if (raw.question && typeof raw.question === 'object') raw = raw.question;
    var text = clean(raw.text != null ? raw.text : raw.question != null ? raw.question : raw.statement != null ? raw.statement : raw.stem, LIMITS.text);
    var note = oneLine(raw.note != null ? raw.note : raw.why, 160);
    var base = { text: text, options: ['', '', '', ''], answer: -1, accepted: '', model: '', photo: true, note: note, design: type, ai: true };
    if (type === 'tf') {
      if (!text) return null;
      var ti = tfIndex(raw.answer != null ? raw.answer : raw.correct != null ? raw.correct : raw.truth);
      // The card says what is being asked, once: "True or false? <statement>".
      var said = /^\s*true\s*(or|\/)\s*false\b/i.test(text) ? text : clean('True or false? ' + text, LIMITS.text);
      return Object.assign(base, { kind: 'mcq', text: said, options: TF_OPTIONS.slice(), answer: ti, tf: true });
    }
    if (type === 'mcq') {
      var got = questionFromAi(Object.assign({}, raw, { kind: 'mcq' }));
      if (!got || got.kind !== 'mcq' || got.options.length < 2 || !got.text) return null;
      return Object.assign(got, { design: 'mcq', ai: true, note: note });
    }
    if (type === 'open') {
      if (!text) return null;
      var model = clean(raw.model != null ? raw.model : raw.answer, LIMITS.answer);
      // 🔑 v1.258.0: the short final answer of THIS question, its own key.
      return Object.assign(base, { kind: 'open', model: model, final: finalOf(raw) });
    }
    // 🔤 Fill in the blanks: the ANSWER the teacher will cut the blanks out of.
    var full = clean(raw.model != null ? raw.model : raw.answer != null ? raw.answer : raw.sentence, LIMITS.answer);
    if (!full) return null;
    var kws = (Array.isArray(raw.keywords) ? raw.keywords : raw.keywords != null ? str(raw.keywords).split(/[|,\n]/) : [])
      .map(function (k) { return oneLine(k, LIMITS.gapChars); }).filter(Boolean).slice(0, LIMITS.gaps);
    return Object.assign(base, { kind: 'cloze', text: text || 'Fill in the blanks.', model: full, gapPick: pickKeywords(full, kws), keywords: kws });
  }
  // Whether a designed question goes out at once or waits in the composer.
  // A fill-in-the-blanks always waits: the teacher chooses the blanks.
  /* 📸 v1.268.0 — Quick ask: the worksheet's own "screenshot and ask" button.
     Zhi Kai, 19 Dec 2026: "add a screenshot shortcut on the worksheet screen
     under Hide toolbar. When the teacher clicks it, let them select the
     question area, then use the last-used Ask settings to ask the students
     directly without repeating the setup."
     It is NOT a second way to ask: the press goes through the ✨ AI send
     flow itself (aiSendStart), which already takes the type, the
     instruction, the screenshot switch, "check it first" and the chosen
     students from the prefs and the composer AT THE PRESS. These helpers
     only decide whether a press may start one, and word the button. */
  var QUICK_ASK_WORDS = {
    'not-teacher': 'Only the teacher can ask the class.',
    'no-class': 'Start the live class first (🎥 Live class), then press 📸 Ask.',
    'busy': 'Already asking — drag a box round the question, or press Esc to cancel.',
    'unready': 'Asking from the worksheet is not available on this device.',
    'cancelled': '📸 Nothing picked — no question was sent.'
  };
  // '' when a press may start; otherwise why not (a QUICK_ASK_WORDS key).
  // The order matters: a student is never told about a class, and a busy
  // ask is reported before "no class" so a double press never reads as an error.
  function quickAskWhy(ctx) {
    var c = ctx || {};
    if (!c.teacher) return 'not-teacher';
    if (c.busy) return 'busy';
    if (!c.live) return 'no-class';
    if (!c.ready) return 'unready';
    return '';
  }
  // What a press will do, in one line, from the settings it will use.
  function quickAskTitle(prefs, name) {
    var p = prefs || {};
    var who = oneLine(name, 30) || 'Chung GPT';
    var type = aiSendTypeClean(p.aiSendType);
    var parts = ['📸 Screenshot a question and ask the class'];
    parts.push(type === 'auto' ? AI_SEND_LABEL.auto + ' (as printed)' : AI_SEND_LABEL[type]);
    parts.push(p.aiSendShot === false ? '🙈 screenshot kept from students' : '📸 students see the screenshot');
    if (aiSendNoteClean(p.aiSendNote)) parts.push('🎯 your instruction');
    parts.push(aiSendWaits(type, p.aiReview === true) ? 'you check it before it goes' : who + ' sends it straight out');
    return parts.join(' · ');
  }
  // The button's state: hidden for anyone but the teacher, ready while a
  // class is live, busy while a box is being drawn or the question is read.
  function quickAskView(ctx, prefs, name) {
    var c = ctx || {};
    var why = quickAskWhy(c);
    var stage = c.busy === 'read' ? 'read' : c.busy ? 'crop' : '';
    return {
      show: !!c.teacher,
      ready: why === '',
      busy: stage,
      label: stage === 'read' ? '✨ Asking…' : stage === 'crop' ? '⬚ Pick the question' : '📸 Ask',
      title: stage === 'crop' ? 'Drag a box round the question on the worksheet. Esc cancels.'
        : stage === 'read' ? oneLine(name, 30) + ' is reading the question…'
        : why === 'no-class' ? 'Start the live class first, then this screenshots a question and asks the class in one go'
        : quickAskTitle(prefs, name)
    };
  }
  function aiSendWaits(type, review) { return aiSendTypeClean(type) === 'cloze' || review === true; }
  /* ---------- 🔑 A question written in class is marked against its OWN key (v1.258.0) ----------
     Zhi Kai, 16 Dec 2026: "When I regenerate a question with AI from a
     worksheet screenshot and send it to students, correct answers are marked
     wrong because the answer key/marker uses the old screenshot instead of the
     new question … Generate and associate the answer key with the regenerated
     question, and use that key for marking." (The worksheet asked for the
     number that rounds to 91,000; Chung GPT's question asked for 74,000;
     73,500 was marked wrong against the printed 90,500.)
     A question is REGENERATED (`regen`) when Chung GPT designed it (every type
     but ⚡ Auto), when ⚡ Auto's reply says it changed the printed question
     (`changed`), or when the teacher's instruction asks for a change (other
     numbers, harder, easier, ask why…). In doubt it counts as regenerated:
     its own key was worked out for exactly the words the class sees, so
     marking against it is never wrong, while the printed key can be. */
  var AI_SEND_CHANGE_IDS = ['harder', 'easier', 'numbers', 'why'];
  var AI_SEND_CHANGE_WORDS = /\b(chang\w*|different|new|other|another|harder|easier|simpler|tougher|rewrite|reword\w*|rephrase\w*|modify|vary|replace|instead|swap|more difficult|less difficult|challenging)\b/i;
  // Whether the teacher's instruction asks for a question other than the printed one.
  function aiSendChanges(note) {
    var n = aiSendNoteClean(note);
    if (!n) return false;
    var rest = n;
    // "Don't give the answer away" changes nothing the class is asked.
    AI_SEND_PRESETS.forEach(function (p) {
      if (AI_SEND_CHANGE_IDS.indexOf(p.id) !== -1 && aiSendNoteHas(n, p.text)) rest = 'change';
    });
    if (rest === 'change') return true;
    AI_SEND_PRESETS.forEach(function (p) { if (AI_SEND_CHANGE_IDS.indexOf(p.id) === -1) rest = aiSendNoteDrop(rest, p.text); });
    return AI_SEND_CHANGE_WORDS.test(rest);
  }
  function yesFlag(v) {
    return v === true || v === 1 || /^(true|yes|1|changed|y)$/i.test(oneLine(v, 12));
  }
  // Whether the question that goes out is not the printed one.
  function regenOf(raw, type, note) {
    if (aiSendTypeClean(type) !== 'auto') return true;
    var r = raw;
    if (typeof r === 'string') { try { r = JSON.parse(r.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch (e) { r = null; } }
    if (r && typeof r === 'object' && r.question && typeof r.question === 'object') r = Object.assign({}, r.question, { changed: r.changed != null ? r.changed : r.question.changed });
    if (r && typeof r === 'object' && yesFlag(r.changed != null ? r.changed : r.regenerated)) return true;
    return aiSendChanges(note);
  }
  // The short final answer(s) of a question (a number, a word): every way of
  // writing it, one line each, capped. Its own key, beside the model answer.
  function finalAnswers(v) {
    var list = Array.isArray(v) ? v : v != null && v !== '' ? str(v).split(/[|\n]/) : [];
    var seen = {};
    return list.map(function (x) { return oneLine(x && typeof x === 'object' ? x.text : x, LIMITS.option); })
      .filter(function (x) { if (!x || seen[x.toLowerCase()]) return false; seen[x.toLowerCase()] = true; return true; })
      .slice(0, LIMITS.accepted);
  }
  function finalOf(raw) {
    var r = raw;
    if (typeof r === 'string') { try { r = JSON.parse(r.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch (e) { return []; } }
    if (!r || typeof r !== 'object') return [];
    if (r.question && typeof r.question === 'object') r = r.question;
    return finalAnswers(r.final != null ? r.final : r.finalAnswer != null ? r.finalAnswer : r.final_answer);
  }
  // What Chung GPT is given to mark against: a regenerated question's own key,
  // and the worksheet picture only when the class saw it too (a kept-back
  // screenshot shows the PRINTED question, which is not this one).
  function markKeyOf(q) {
    var own = !!(q && q.regen === true);
    return { own: own, final: own && q.final ? q.final.slice() : [], sendImg: !!(q && q.img) && !(own && q.imgHidden === true) };
  }
  // The key in one short line, for the teacher (✨ Sent as …).
  function sentKeyWords(c) {
    if (!c) return '';
    if (c.tf) return c.answer >= 0 ? 'The key says ' + TF_OPTIONS[c.answer] + '.' : 'No answer was found — mark by hand.';
    if (c.kind === 'mcq') return c.answer >= 0 ? 'The key says ' + letter(c.answer) + '.' : 'No answer was found — mark by hand, or tap ✓ on the right option.';
    if (c.kind === 'blank') {
      var acc = Array.isArray(c.accepted) ? c.accepted : str(c.accepted).split('\n').filter(Boolean);
      return acc.length ? 'Accepted: ' + acc.join(', ') + '.' : '';
    }
    if (c.kind === 'open' && c.regen) {
      var fin = finalAnswers(c.final);
      if (fin.length) return 'Its own key: ' + fin[0] + '.';
      var m = oneLine(c.model, 120);
      return m ? 'Its own key: ' + m + (/[.!?]$/.test(m) ? '' : '.') : '';
    }
    return '';
  }
  /* ---------- ✂ Each part of a screenshot question shown ONCE (v1.251.0) ----------
     Zhi Kai, 14 Dec 2026: "I don't want the student to see the question two
     times like the text shows once and the embedded questions show another
     time. The system should be smart enough to change not only text but also
     tables and only use the pictures in the screenshot … similar to the rapid
     add system of the CER system." With the screenshot switch ON, Chung GPT
     now types the words, types any TABLE into the text as "| a | b |" lines,
     and marks each diagram with a box (CER Rapid add's box_2d: [ymin, xmin,
     ymax, xmax], 0–1000 on the whole screenshot). The class is sent the words
     and ONLY those boxes, cut out (figurePlan → cropFigures). No boxes and
     words to read: the screenshot stays on the teacher's device (imgHidden),
     where it still helps the marking. A reply that says nothing about figures,
     or a crop that fails, sends the screenshot as before — never nothing. */
  var FIG = { max: 4, minSide: 12, pad: 14, wholeFrac: 0.9, gap: 18 };
  function figureBox(b) {
    if (b && !Array.isArray(b) && typeof b === 'object') b = b.box_2d || b.box || b.figure;
    if (!Array.isArray(b) || b.length !== 4) return null;
    var n = b.map(Number);
    if (n.some(function (v) { return !isFinite(v); })) return null;
    // A model that answers in 0–1 fractions is read as thousandths.
    if (n.every(function (v) { return v >= 0 && v <= 1; }) && n.some(function (v) { return v > 0 && v < 1; })) n = n.map(function (v) { return v * 1000; });
    var y0 = Math.max(0, Math.min(1000, n[0])), x0 = Math.max(0, Math.min(1000, n[1]));
    var y1 = Math.max(0, Math.min(1000, n[2])), x1 = Math.max(0, Math.min(1000, n[3]));
    if (y1 - y0 < FIG.minSide || x1 - x0 < FIG.minSide) return null;
    // A little white round the edges: a cut-off label is worse than a margin.
    return {
      y0: Math.max(0, y0 - FIG.pad) / 1000, x0: Math.max(0, x0 - FIG.pad) / 1000,
      y1: Math.min(1000, y1 + FIG.pad) / 1000, x1: Math.min(1000, x1 + FIG.pad) / 1000
    };
  }
  function boxArea(b) { return Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0); }
  function boxUnion(a, b) { return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }; }
  function boxOverlap(a, b) {
    var w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    return w > 0 && h > 0 ? w * h : 0;
  }
  // What the reply says about pictures: { said } is false when it said
  // nothing at all (an older prompt, a model that skipped the field): then
  // the screenshot goes out as before. `whole` = the boxes cover nearly all
  // of it, so the screenshot itself is the picture.
  function figureBoxes(raw) {
    if (typeof raw === 'string') { try { raw = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch (e) { return { said: false, boxes: [], whole: false }; } }
    if (raw && raw.question && typeof raw.question === 'object' && raw.figures == null) raw = raw.question;
    var list = raw && (raw.figures != null ? raw.figures : raw.pictures != null ? raw.pictures : raw.images);
    if (list == null) return { said: false, boxes: [], whole: false };
    if (!Array.isArray(list)) return { said: false, boxes: [], whole: false };
    // One bare box ([y0, x0, y1, x1]) is a list of one.
    if (list.length === 4 && list.every(function (v) { return typeof v === 'number'; })) list = [list];
    var boxes = [];
    list.slice(0, 12).forEach(function (b) {
      var f = figureBox(b);
      if (!f) return;
      // Two boxes round much the same thing are one figure.
      for (var i = 0; i < boxes.length; i++) {
        var o = boxOverlap(boxes[i], f);
        if (o && o >= 0.5 * Math.min(boxArea(boxes[i]), boxArea(f))) { boxes[i] = boxUnion(boxes[i], f); return; }
      }
      boxes.push(f);
    });
    boxes.sort(function (a, b) { return a.y0 - b.y0 || a.x0 - b.x0; });
    boxes = boxes.slice(0, FIG.max);
    var cover = boxes.reduce(function (s, b) { return s + boxArea(b); }, 0);
    // A list that said something but held no usable box (all junk) is not
    // "no figures": only a truly empty list means words only.
    if (!boxes.length && list.length) return { said: false, boxes: [], whole: false };
    return { said: true, boxes: boxes, whole: boxes.length > 0 && cover >= FIG.wholeFrac };
  }
  // Where each figure is drawn on the picture the class is sent, in pixels of
  // a W × H screenshot. Figures side by side (their heights overlap) stay
  // side by side in one row, in their own places; rows are stacked with a
  // small gap, so the words printed between them are left out.
  function figurePlan(boxes, W, H, gap) {
    W = Math.max(1, Math.round(Number(W) || 0)); H = Math.max(1, Math.round(Number(H) || 0));
    gap = gap == null ? FIG.gap : Math.max(0, Number(gap) || 0);
    var px = (boxes || []).map(function (b) {
      return { sx: Math.floor(b.x0 * W), sy: Math.floor(b.y0 * H), ex: Math.ceil(b.x1 * W), ey: Math.ceil(b.y1 * H) };
    }).filter(function (b) { return b.ex - b.sx >= 2 && b.ey - b.sy >= 2; });
    px.sort(function (a, b) { return a.sy - b.sy || a.sx - b.sx; });
    var rows = [];
    px.forEach(function (b) {
      var row = rows.length ? rows[rows.length - 1] : null;
      if (row && b.sy < row.ey) { row.items.push(b); row.ey = Math.max(row.ey, b.ey); row.sx = Math.min(row.sx, b.sx); row.ex = Math.max(row.ex, b.ex); }
      else rows.push({ sy: b.sy, ey: b.ey, sx: b.sx, ex: b.ex, items: [b] });
    });
    var width = 0, y = 0, out = [];
    rows.forEach(function (r, i) {
      if (i) y += gap;
      var items = r.items.map(function (b) {
        return { sx: b.sx, sy: b.sy, sw: b.ex - b.sx, sh: b.ey - b.sy, dx: b.sx - r.sx, dy: y + (b.sy - r.sy) };
      });
      out.push({ y: y, w: r.ex - r.sx, h: r.ey - r.sy, items: items });
      width = Math.max(width, r.ex - r.sx);
      y += r.ey - r.sy;
    });
    return { w: width, h: y, rows: out };
  }
  // How a question with pictures-only goes out, from what the reply said:
  // 'figures' (cut them out and send those), 'words' (send no picture: the
  // screenshot stays with the teacher), or 'shot' (send the screenshot as
  // before). Words only need words to read, or a table, and an MCQ its options.
  function figureMode(found, got) {
    if (!found || !found.said || !got) return 'shot';
    if (found.whole) return 'shot';
    if (found.boxes.length) return 'figures';
    var words = !!oneLine(got.text, 10) || got.kind === 'cloze';
    if (got.kind === 'mcq' && (got.options || []).filter(function (o) { return oneLine(o, 4); }).length < 2) words = false;
    return words ? 'words' : 'shot';
  }

  /* ---------- 📋 Tables typed into a question's words (v1.251.0) ----------
     Lines that start and end with "|" are a table; a "|---|---|" line under
     the first row makes it the heading row. Everything else is a paragraph,
     exactly as typed. The ONE reader of question words for every screen. */
  function tableLine(line) { var t = str(line).trim(); return t.length >= 3 && t.charAt(0) === '|' && t.charAt(t.length - 1) === '|'; }
  function tableCells(line) {
    var t = str(line).trim();
    return t.slice(1, -1).split('|').map(function (c) { return c.trim(); });
  }
  function ruleLine(line) { return tableLine(line) && tableCells(line).every(function (c) { return /^:?-{2,}:?$/.test(c) || c === ''; }) && /-/.test(line); }
  function textBlocks(text) {
    var lines = str(text).split('\n'), out = [], para = [], i = 0;
    function flush() {
      var p = para.join('\n').replace(/^\n+|\n+$/g, '');
      if (p.trim()) out.push({ t: 'p', text: p });
      para = [];
    }
    while (i < lines.length) {
      if (!tableLine(lines[i])) { para.push(lines[i]); i++; continue; }
      var rows = [];
      while (i < lines.length && tableLine(lines[i])) { rows.push(lines[i]); i++; }
      var head = rows.length > 1 && ruleLine(rows[1]);
      var cells = rows.filter(function (r) { return !ruleLine(r); }).map(tableCells);
      // One lone "| a |" line is a sentence, not a table.
      if (cells.length < 2 && !(cells.length === 1 && cells[0].length > 1)) { para = para.concat(rows); continue; }
      flush();
      var cols = cells.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
      cells = cells.map(function (r) { while (r.length < cols) r.push(''); return r.slice(0, 12); });
      out.push({ t: 'table', head: head ? cells[0] : null, rows: head ? cells.slice(1) : cells });
    }
    flush();
    return out;
  }

  /* ---------- 🪟 A student's window opens FULL SIZE when they join (v1.251.0) ----------
     Zhi Kai, 14 Dec 2026: "whenever students join live lesson, the window
     should be maximise to its full size if not students can go through the
     whole entire lesson looking at a small screen." The first time a child's
     device gets into the class in one opening of the window it goes Full;
     the child may still pick a smaller size, and a rejoin after a dropped
     wifi keeps the size they chose. A demo student (on the teacher's own
     screen) and the teacher keep their sizes. */
  function joinView(role, demo, already) {
    return role === 'student' && !demo && !already ? 'full' : '';
  }
  /* ---------- 🎯 /live opens the class ON ITS OWN, full screen (v1.260.0) ----------
     Zhi Kai, 16 Dec 2026: "When a student joins via polymathlc.com.sg/live,
     the live class opens in a window over the distracting AnsKey interface.
     … the live lesson and waiting room open full screen by default, without
     showing the surrounding AnsKey interface, which students don't need.
     Keep the necessary lesson controls and a clear way to exit."

     FOCUS: a child who came by the class link (`?live`, `?live=<code>`,
     `?live&pin`, `?live&trial=…`) sees ONLY the class, from the first
     "Looking for your class…" to the end: the waiting room, "Who are you?",
     the PIN, joining, the lesson and "The class has ended" all fill the
     screen; Ans Key behind it is hidden (html.vcFocusOn); the four window
     sizes, the move handle and Escape-to-Small are gone, because there is
     nothing behind the class to go back to. Every lesson control stays.
     The way out is ONE labelled red button at the top right, always there
     ("Leave", "Exit" once out) and the bar's own Leave. Leaving shows
     "You have left the class" (still full screen) with Join again and Exit;
     Exit goes back to polymathlc.com.sg/live (env.exit).
     NOT focus: the teacher (whatever the link), a demo student, and a child
     who opened 🎥 Live class from inside Ans Key without the class link —
     they keep the window and its four sizes exactly as before. */
  function focusFor(role, demo, linked) {
    return role === 'student' && !demo && !!linked;
  }
  // The way-out button's words: what a press does, in this part of the class.
  // One word the whole way through ("Leave"), so the button never changes
  // under a child's finger; "Exit" only on the "You have left" card.
  function focusLeaveWords(mode) {
    if (mode === 'closed') return { label: 'Exit', title: 'Exit the live class page' };
    return { label: 'Leave', title: 'Leave the class' };
  }
  // The view a focused window shows, whatever was asked for.
  function focusView(view, focus) {
    return focus ? 'full' : view;
  }
  /* ---------- 🔒 Hidden answers: the whole worksheet worked out in the background (v1.215.0) ----------
     The glue asks the AI for every question on the worksheet before the
     teacher needs it, and keeps the result on the TEACHER's own account
     (users/{teacher}/liveKeys/{worksheet}) — never in the room, never in
     the shared picture. cleanKeyItems is the one door from that data, and
     keyItemCompose turns one row into a question for the composer. */
  var KEY_KINDS = { mcq: 'mcq', blank: 'blank', open: 'open' };
  function cleanKeyItems(raw) {
    var list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.items) ? raw.items : [];
    var out = [];
    list.slice(0, 150).forEach(function (r, i) {
      if (!r || typeof r !== 'object') return;
      var answer = clean(r.answer, LIMITS.answer), model = clean(r.model, LIMITS.answer), option = oneLine(r.option, 8);
      if (!answer && !model && !option) return;
      var opts = (Array.isArray(r.options) ? r.options : []).map(function (o) { return oneLine(o, LIMITS.option).replace(OPTION_LEAD, '').trim(); }).filter(Boolean).slice(0, LIMITS.options);
      var kind = KEY_KINDS[oneLine(r.kind, 10).toLowerCase()] || (option ? 'mcq' : 'open');
      if (kind === 'mcq' && opts.length < 2 && !option) kind = 'open';
      out.push({
        id: validId(r.id) ? r.id : 'k' + i,
        page: Math.max(0, Math.min(999, Math.floor(Number(r.page) || 0))),
        number: oneLine(r.number, 12).replace(/^\s*(question|qn?)[\s.:]*/i, ''),
        kind: kind, question: clean(r.question, LIMITS.text), answer: answer, option: option, model: model, options: opts,
        keywords: (Array.isArray(r.keywords) ? r.keywords : []).map(function (k) { return oneLine(k, LIMITS.gapChars); }).filter(Boolean).slice(0, LIMITS.gaps)
      });
    });
    return out;
  }
  // One hidden-answer row → the composer. form: 'open' (fully blank: the
  // student writes it all; the AI answer stays hidden and only marks),
  // 'cloze' (the AI answer with the keywords lit for the teacher to choose),
  // 'asis' (the question as printed: MCQ with its key, or a short blank).
  function keyItemCompose(item, form) {
    if (!item) return null;
    var full = item.model || item.answer || '';
    var text = item.question || ('Question ' + (item.number || '?') + (item.page ? ' on page ' + item.page : '') + ' of the worksheet');
    var base = { text: text, options: ['', '', '', ''], answer: -1, accepted: '', model: '', photo: true, img: '', keyFrom: item.id };
    if (form === 'cloze') {
      return Object.assign(base, { kind: 'cloze', model: full, gapPick: pickKeywords(full, item.keywords) });
    }
    if (form === 'asis' && item.kind === 'mcq' && item.options.length >= 2) {
      var idx = -1, m = /^\(?\s*([A-Fa-f]|[1-9])\s*\)?\.?$/.exec(item.option || '');
      if (m) idx = /[A-Fa-f]/.test(m[1]) ? m[1].toUpperCase().charCodeAt(0) - 65 : Number(m[1]) - 1;
      return Object.assign(base, { kind: 'mcq', options: item.options.slice(), answer: idx >= 0 && idx < item.options.length ? idx : -1 });
    }
    if (form === 'asis' && item.kind === 'blank') {
      return Object.assign(base, { kind: 'blank', accepted: item.answer });
    }
    return Object.assign(base, { kind: 'open', model: full, hideModel: true });
  }

  /* ================================================================
     🎙 THE TEACHER'S SPEECH, AND QUESTIONS MADE FROM IT (v1.222.0)
     Zhi Kai, 3 Dec 2026: "When I have live lessons I should be able to keep
     track of my speech and send questions relevant with either what is
     transcribed or I type the instruction, then AI generates the question
     and pushes it out to students."
     While the class runs, the teacher's own voice (the SAME microphone the
     class hears — never a second capture, so an iPad keeps its one
     microphone) is cut into short pieces at the pauses and written out, line
     by line, on the teacher's screen only. A press of ✨ turns the last
     minutes of it, the lines the teacher picked, or a sentence they typed,
     into ONE question, and it goes out through the same door as every other
     question (sendQuestion → cleanQuestion → questionForStudent).
     These helpers decide; the window only wires.
     ================================================================ */
  var TALK = {
    keepChars: 60000,      // the lesson's transcript kept in its record (~1½ hours of talking)
    segChars: 700,         // one line, at most
    lines: 400,            // lines kept, at most
    contextChars: 4500,    // what one question is made from, at most (the NEWEST end)
    spans: [1, 2, 5, 10],  // "the last N minutes" the teacher can pick
    span: 2,
    // The pieces the recorder cuts, decided by `chunkStep` from the level.
    minChunkMs: 4000,      // never shorter (a piece of half a word is mis-heard)
    maxChunkMs: 18000,     // never longer (the words would come too late)
    pauseMs: 650,          // a pause this long after enough talking ends a piece
    level: 0.018,          // the level above which the microphone hears speech
    minVoiceMs: 500,       // a piece with less speech than this is not sent at all
    tickMs: 100,
    inFlight: 2,           // pieces being written out at once
    failMax: 3             // pieces failing in a row before the transcript stops and says why
  };
  // Speech-to-text models answer silence and coughs with stock phrases; a
  // line made only of one of these is not something the teacher said.
  var TALK_JUNK_RE = /^(?:thank you(?: (?:so|very) much)?(?: for watching| for listening)?|thanks for watching|please subscribe|subscribe(?: to (?:my|the|our) channel)?|subtitles? by[\s\S]*|transcri(?:bed|ption) by[\s\S]*|captions? by[\s\S]*|you|bye(?:-bye)?|music|applause|silence|\[[^\]]*\]|\([^)]*\)|♪+|\.+)$/i;
  function cleanTalkText(v) {
    var t = oneLine(v, TALK.segChars);
    var bare = t.replace(/[\s.,!?…'"“”‘’-]+$/g, '').replace(/^[\s.,!?…'"“”‘’-]+/g, '');
    if (!bare || !/[A-Za-z0-9À-ɏ一-鿿]/.test(bare)) return '';
    if (TALK_JUNK_RE.test(bare)) return '';
    return t;
  }
  // One line of the transcript: { id, t (start, ms), e (end, ms), x (words), src }.
  function cleanTalkSeg(x) {
    if (!x || typeof x !== 'object') return null;
    var text = cleanTalkText(x.x != null ? x.x : x.text);
    var t = Math.floor(Number(x.t));
    if (!text || !isFinite(t) || t <= 0) return null;
    var e = Math.floor(Number(x.e));
    if (!isFinite(e) || e < t) e = t;
    if (e - t > 10 * 60 * 1000) e = t + 10 * 60 * 1000;
    return { id: validId(x.id) ? x.id : 's' + t.toString(36), t: t, e: e, x: text, src: x.src === 'web' ? 'web' : x.src === 'typed' ? 'typed' : 'ai' };
  }
  function cleanTalk(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (x) { var c = cleanTalkSeg(x); if (c) out.push(c); });
    out.sort(function (a, b) { return a.t - b.t; });
    return trimTalk(out);
  }
  function trimTalk(list) {
    var total = 0, keep = [];
    for (var i = list.length - 1; i >= 0; i--) {
      total += list[i].x.length + 1;
      if (total > TALK.keepChars || keep.length >= TALK.lines) break;
      keep.push(list[i]);
    }
    return keep.reverse();
  }
  // A new line into the transcript, in time order. The same words arriving
  // twice (a piece sent again after a dropped connection, or the browser's
  // recogniser repeating its last result) are one line, not two.
  function talkAdd(list, seg) {
    var c = cleanTalkSeg(seg);
    var base = Array.isArray(list) ? list.slice() : [];
    if (!c) return base;
    var low = c.x.toLowerCase();
    for (var i = base.length - 1; i >= 0 && i >= base.length - 6; i--) {
      if (base[i].id === c.id) return base;
      if (base[i].x.toLowerCase() === low && Math.abs(base[i].t - c.t) < 20000) return base;
    }
    var at = base.length;
    while (at > 0 && base[at - 1].t > c.t) at--;
    base.splice(at, 0, c);
    return trimTalk(base);
  }
  // What a question is made from: the lines picked (ids), else the last
  // `minutes` before `now`. The words are joined in order and, when there
  // are too many, the OLDEST are dropped — what was said last is what the
  // teacher is asking about.
  function talkWindow(list, opts) {
    opts = opts || {};
    var segs = Array.isArray(list) ? list : [];
    var ids = opts.ids && typeof opts.ids === 'object' ? opts.ids : null;
    var picked = ids ? segs.filter(function (s) { return ids[s.id]; }) : [];
    var use = picked;
    var how = 'picked';
    if (!picked.length) {
      var mins = Number(opts.minutes) > 0 ? Number(opts.minutes) : TALK.span;
      var end = Number(opts.now) || (segs.length ? segs[segs.length - 1].e : 0);
      var from = end - mins * 60000;
      use = segs.filter(function (s) { return s.e >= from && s.t <= end; });
      how = 'recent';
    }
    var lines = use.map(function (s) { return s.x; });
    var text = lines.join(' ');
    var cut = false;
    if (text.length > TALK.contextChars) { text = text.slice(text.length - TALK.contextChars); text = text.slice(text.indexOf(' ') + 1); cut = true; }
    return { text: text, lines: use.length, how: how, cut: cut, from: use.length ? use[0].t : 0, to: use.length ? use[use.length - 1].e : 0 };
  }
  // "12:04" for a line, by Singapore's clock (the lesson's own).
  function talkClock(ms) {
    return sgClock(ms).replace(/ [AP]M$/, '');
  }
  // The recorder's cutter, one tick at a time: given the level now, should
  // this piece end, and is it worth sending? A piece ends at the first
  // PAUSE once it is long enough (so a sentence is not cut in half), or at
  // the longest a piece may be. A piece with almost no speech is dropped,
  // which is what keeps a quiet room from filling the transcript with
  // "Thank you." — and from costing anything.
  function chunkStart(nowMs) { return { start: Number(nowMs) || 0, voiceMs: 0, lastVoice: 0, last: Number(nowMs) || 0 }; }
  function chunkStep(st, level, nowMs) {
    var n = Number(nowMs) || 0;
    var dt = Math.max(0, Math.min(1000, n - (st.last || n)));
    var loud = Number(level) >= TALK.level;
    var next = { start: st.start, voiceMs: st.voiceMs + (loud ? dt : 0), lastVoice: loud ? n : st.lastVoice, last: n };
    var age = n - st.start;
    var paused = next.lastVoice > 0 && n - next.lastVoice >= TALK.pauseMs;
    var cut = age >= TALK.maxChunkMs || (age >= TALK.minChunkMs && paused && next.voiceMs >= TALK.minVoiceMs) ||
      (age >= TALK.maxChunkMs / 2 && next.voiceMs === 0);
    return { state: next, cut: cut, keep: next.voiceMs >= TALK.minVoiceMs };
  }
  // The engines, in the order "Automatic" tries them: Chung GPT's writing
  // out (sharp, any microphone, the admin's key), then the browser's own
  // recogniser (free, Chrome / Edge / Safari, the default microphone only).
  var TALK_ENGINES = ['auto', 'ai', 'web'];
  function talkEngineFor(pref, can) {
    can = can || {};
    var p = TALK_ENGINES.indexOf(pref) !== -1 ? pref : 'auto';
    if (p === 'ai') return can.ai ? 'ai' : can.web ? 'web' : '';
    if (p === 'web') return can.web ? 'web' : can.ai ? 'ai' : '';
    return can.ai ? 'ai' : can.web ? 'web' : '';
  }

  /* ---------- ✨ What the teacher wants the question to be ---------- */
  var MAKE_WANTS = ['any', 'predict', 'mcq', 'blank', 'open'];
  var MAKE_LABEL = { any: '✨ Best fit', predict: '🔮 Predict', mcq: 'Multiple choice', blank: 'Fill in the blank', open: 'Open-ended' };
  // A sentence that asks the class to PREDICT, guess or hypothesise: the
  // question is made as a prediction even when "Best fit" is chosen.
  var PREDICT_RE = /\b(predict(?:ion|ing|s)?|guess|hypothes[ie]s(?:e|is)?|what do you think will happen|what will happen|before we (?:try|test|find out|learn)|expect)\b/i;
  function wantsPredict(want, instruction, talk) {
    if (want === 'predict') return true;
    if (want && want !== 'any') return false;
    return PREDICT_RE.test(str(instruction)) || (!oneLine(instruction, 5) && PREDICT_RE.test(str(talk).slice(-600)));
  }
  // The ask that goes to the glue's env.makeQuestion: plain data, capped.
  function makeAsk(opts) {
    opts = opts || {};
    var want = MAKE_WANTS.indexOf(opts.want) !== -1 ? opts.want : 'any';
    var instruction = clean(opts.instruction, 600);
    var talk = clean(opts.talk, TALK.contextChars);
    if (!instruction && !talk) return null;
    return {
      want: want, instruction: instruction, talk: talk,
      predict: wantsPredict(want, instruction, talk),
      from: instruction && !talk ? 'typed' : 'talk',
      asked: (Array.isArray(opts.asked) ? opts.asked : []).map(function (t) { return oneLine(t, 200); }).filter(Boolean).slice(-6)
    };
  }
  // The model's reply → the composer, through questionFromAi, with what the
  // teacher asked for winning over what the model chose.
  function madeQuestion(raw, ask) {
    var got = questionFromAi(raw);
    if (!got) return null;
    ask = ask || {};
    // Multiple choice was asked for and none came back: the teacher would
    // have to write the options, so it is refused in words instead.
    if (ask.want === 'mcq' && got.kind !== 'mcq') return null;
    // Open-ended was asked for: options the model added anyway are dropped
    // (their words stay in the question only if the model put them there).
    if (ask.want === 'open' && got.kind !== 'open') {
      got.kind = 'open'; got.options = ['', '', '', '']; got.answer = -1;
      if (!got.model && got.accepted) got.model = got.accepted.split('\n')[0];
      got.accepted = '';
    }
    if (ask.want === 'blank' && got.kind === 'open' && got.model && got.model.length <= 60) {
      got.kind = 'blank'; got.accepted = got.model; got.model = '';
    }
    if (ask.predict) got.predict = true;
    // A prediction is never fill-in-the-keywords; nothing else can be either here.
    got.from = ask.from === 'typed' ? 'typed' : 'talk';
    got.ai = true;
    return got;
  }

  /* ---------- 🔮 Predict cards: how sure, and who changed their mind ---------- */
  var SURE = [
    { v: 1, icon: '🤔', word: 'Just a guess' },
    { v: 2, icon: '🙂', word: 'Fairly sure' },
    { v: 3, icon: '😎', word: 'Very sure' }
  ];
  function cleanSure(v) { var n = Math.floor(Number(v)); return n >= 1 && n <= 3 ? n : 0; }
  function sureWord(v) { var n = cleanSure(v); return n ? SURE[n - 1].icon + ' ' + SURE[n - 1].word : ''; }
  function sureIcon(v) { var n = cleanSure(v); return n ? SURE[n - 1].icon : ''; }
  // How sure the class was: counts per level, and per MCQ option.
  function sureTally(session, q) {
    var byQ = (session && session.answers && session.answers[q.id]) || {};
    var out = { 1: 0, 2: 0, 3: 0, none: 0, byOption: {} };
    Object.keys(byQ).forEach(function (id) {
      var e = byQ[id], s = cleanSure(e.sure);
      if (s) out[s]++; else out.none++;
      if (q.kind === 'mcq' && typeof e.v === 'number') {
        var b = out.byOption[e.v] || (out.byOption[e.v] = { 1: 0, 2: 0, 3: 0, none: 0 });
        if (s) b[s]++; else b.none++;
      }
    });
    return out;
  }
  // The second round of a prediction: the same question, asked again after
  // the teaching. Its answer key, accepted answers and model are kept (the
  // first round had them too); it is no longer a prediction.
  function againCompose(q) {
    var c = cleanQuestion(q);
    if (!c || !c.predict) return null;
    return {
      kind: c.kind, text: c.text, options: c.options ? c.options.slice() : ['', '', '', ''], answer: c.kind === 'mcq' ? c.answer : -1,
      accepted: c.accepted ? c.accepted.join('\n') : '', model: c.model || '', photo: c.photo !== false,
      to: Array.isArray(c.to) ? 'some' : 'all', pick: Array.isArray(c.to) ? c.to.reduce(function (m, id) { m[id] = true; return m; }, {}) : {},
      again: c.id, sure: true, ai: !!c.ai, from: c.from || '',
      // 🔑 v1.258.0: a question written in class keeps its own key.
      regen: c.regen === true, final: c.final ? c.final.slice() : []
    };
  }
  // Was a first-round answer right, judged by what the second round knows:
  // the key for MCQ / a blank, else the teacher's (or provisional) mark of
  // the same child's second answer when the two say the same thing.
  function answerRight(q, entry) {
    if (!q || !entry) return null;
    if (q.kind === 'mcq') return q.answer >= 0 && typeof entry.v === 'number' ? entry.v === q.answer : null;
    var m = markOf(entry);
    return m === true ? true : m === false ? false : m === 'partial' ? 'partial' : null;
  }
  function sameAnswer(q, a, b) {
    if (!a || !b) return false;
    if (q.kind === 'mcq') return a.v === b.v;
    return normAnswer(answerText(q, a.v)) === normAnswer(answerText(q, b.v));
  }
  // 🔄 Who changed their mind between a prediction and its second round.
  //   toRight   — guessed wrong, now right (the lesson worked)
  //   toWrong   — guessed right, now wrong (worth a word)
  //   stayRight — right both times
  //   stayWrong — wrong both times (the one to talk to)
  //   changed   — a different answer, and nothing to say which is right yet
  //   same      — the same answer, nothing to mark it by yet
  //   newOnly   — answered only the second time
  //   firstOnly — answered only the prediction
  var MIND_ORDER = ['stayWrong', 'toWrong', 'toRight', 'changed', 'stayRight', 'same', 'newOnly', 'firstOnly'];
  var MIND_WORDS = {
    toRight: '🎉 Changed to the right answer', toWrong: '⚠ Changed to a wrong answer', stayRight: '✓ Right both times',
    stayWrong: '✗ Still not right', changed: '🔄 Changed their answer', same: '= Kept their answer',
    newOnly: '➕ Answered only the second time', firstOnly: '… Did not answer again'
  };
  function mindChanges(session, first, second) {
    var a1 = (session && session.answers && session.answers[first && first.id]) || {};
    var a2 = (session && session.answers && session.answers[second && second.id]) || {};
    var ids = {};
    Object.keys(a1).forEach(function (id) { ids[id] = true; });
    Object.keys(a2).forEach(function (id) { ids[id] = true; });
    var rows = [], counts = {};
    MIND_ORDER.forEach(function (k) { counts[k] = 0; });
    var key = Object.assign({}, first || {}, second && second.kind === 'mcq' && second.answer >= 0 ? { answer: second.answer } : {});
    Object.keys(ids).forEach(function (id) {
      var e1 = a1[id] || null, e2 = a2[id] || null;
      var r1 = e1 ? answerRight(key, e1) : null, r2 = e2 ? answerRight(second || key, e2) : null;
      // A written first answer saying exactly what a marked second one says
      // shares its mark: the prediction was that answer.
      if (e1 && e2 && r1 == null && r2 != null && sameAnswer(second, e1, e2)) r1 = r2;
      var kind;
      if (!e1) kind = 'newOnly';
      else if (!e2) kind = 'firstOnly';
      else if (r1 === true && r2 === true) kind = 'stayRight';
      else if (r1 !== true && r1 != null && r2 === true) kind = 'toRight';
      else if (r1 === true && r2 != null && r2 !== true) kind = 'toWrong';
      else if (r1 != null && r1 !== true && r2 != null && r2 !== true) kind = 'stayWrong';
      else kind = sameAnswer(second, e1, e2) ? 'same' : 'changed';
      counts[kind]++;
      rows.push({ identity: id, kind: kind, before: e1 ? answerText(first, e1.v) : '', after: e2 ? answerText(second, e2.v) : '',
        sureBefore: e1 ? cleanSure(e1.sure) : 0, sureAfter: e2 ? cleanSure(e2.sure) : 0, rightBefore: r1, rightAfter: r2 });
    });
    rows.sort(function (x, y) { return MIND_ORDER.indexOf(x.kind) - MIND_ORDER.indexOf(y.kind); });
    // Sure and wrong is the one a teacher most wants to see: a confident
    // misconception that the lesson did not move.
    var stuck = rows.filter(function (r) { return r.kind === 'stayWrong' && r.sureAfter >= 2; }).map(function (r) { return r.identity; });
    return { rows: rows, counts: counts, stuck: stuck, total: rows.length };
  }
  // A one-line summary for the board: "4 changed to the right answer · 1 still not right".
  function mindLine(m) {
    var bits = [];
    if (m.counts.toRight) bits.push(m.counts.toRight + ' changed to the right answer');
    if (m.counts.stayRight) bits.push(m.counts.stayRight + ' right both times');
    if (m.counts.toWrong) bits.push(m.counts.toWrong + ' changed to a wrong answer');
    if (m.counts.stayWrong) bits.push(m.counts.stayWrong + ' still not right');
    if (m.counts.changed) bits.push(m.counts.changed + ' changed their answer');
    if (m.counts.same) bits.push(m.counts.same + ' kept their answer');
    return bits.join(' · ') || 'No answers to compare yet.';
  }

  function questionStats(session, q, present) {
    var byQ = session.answers[q.id] || {};
    var ids = Object.keys(byQ);
    var right = 0, wrong = 0, partial = 0, unmarked = 0, toConfirm = 0;
    ids.forEach(function (id) {
      var m = markOf(byQ[id]);
      if (m === true) right++; else if (m === false) wrong++; else if (m === 'partial') partial++; else unmarked++;
      if (confirmedOf(byQ[id]) == null && provisionalOf(byQ[id]) != null) toConfirm++;
    });
    var asked = (present || []).filter(function (id) { return meantFor(q, id); });
    var waiting = asked.filter(function (id) { return !byQ[id]; });
    return { answered: ids.length, right: right, wrong: wrong, partial: partial, unmarked: unmarked, toConfirm: toConfirm, asked: asked.length, waiting: waiting };
  }
  // This index is strictly a teacher-side view. Only public question text,
  // its kind, and the original number are searchable. In particular the
  // model, keyword answers, children's responses and pictures stay out.
  function questionMatches(q, stats, query, scope) {
    if (scope === 'open' && !q.open) return false;
    if (scope === 'mark' && (q.predict || !(stats.unmarked || stats.toConfirm))) return false;
    var words = [q.text, KIND_LABEL[q.kind], q.predict ? 'prediction' : '', studentImageRef(q) ? 'picture' : ''].join(' ').toLowerCase();
    return String(query || '').trim().toLowerCase().split(/\s+/).every(function (term) {
      if (/^[q#]?\d+$/.test(term)) return Number(term.replace(/^[q#]/, '')) === q.n;
      return words.indexOf(term) !== -1;
    });
  }
  // Everyone the lesson saw, present or not, sorted by name.
  function roster(session) {
    return Object.keys(session.people).map(function (k) { return cleanPerson(session.people[k]); })
      .sort(function (a, b) { return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }); });
  }

  /* ---------- 🙋 attendance (v1.218.0) ----------
     The server (ansKeyLiveClass, action "attendance") knows the class list
     and sends the emails; the teacher's device says who joined and when the
     minute's countdown is up. These are the rules the window paints from. */
  // { rosterId: first join ms } from the lesson's record (roster children only).
  function attJoinedMap(session) {
    var out = {};
    var people = (session && session.people) || {};
    Object.keys(people).forEach(function (k) {
      var m = /^r:([A-Za-z0-9-]{1,60}_[A-Za-z0-9-]{1,60})$/.exec(k);
      var p = people[k];
      if (m && p && Number(p.joinedAt) > 0) out[m[1]] = Number(p.joinedAt);
    });
    return out;
  }
  // The children whose parents would be emailed now: not here, not emailed
  // yet, with an address, not marked absent in the office, not skipped.
  function attPending(data, skip, joinedNow) {
    if (!data || !data.taken || data.mode === 'off') return [];
    var sk = skip || {}, jn = joinedNow || {};
    return (Array.isArray(data.students) ? data.students : []).filter(function (r) {
      return r && !r.here && !jn[r.id] && !r.late && !r.noEmail && r.mark !== 'absent' && !sk[r.id];
    });
  }
  // "Amy, Ben and Chloe".
  function namesWords(list) {
    var n = (list || []).map(function (x) { return typeof x === 'string' ? x : (x && x.name) || ''; }).filter(Boolean);
    if (n.length <= 1) return n.join('');
    return n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1];
  }
  // One child's line in the teacher's attendance list.
  function attStatus(r, joinedNow) {
    if (!r) return { word: '', cls: '' };
    var j = (joinedNow && joinedNow[r.id]) || r.joinedAt;
    if (r.mark === 'here' && !j) return { word: '✋ Marked here', cls: 'here' };
    if (r.mark === 'absent') return { word: '✗ Marked absent', cls: 'absent' };
    if (j) return { word: '✓ Joined ' + sgClock(j), cls: 'here' };
    if (r.catchup) return { word: '📚 Absent · catch-up emailed ' + sgClock(r.catchup), cls: 'absent' };
    if (r.late) return { word: '✉ Not joined · parent emailed ' + sgClock(r.late), cls: 'late' };
    if (r.noEmail) return { word: '⏳ Not joined · no parent email on file', cls: 'late' };
    return { word: '⏳ Not joined yet', cls: 'wait' };
  }

  /* ---------- the parent's participation report ---------- */
  function fmtDate(ms) {
    var d = new Date(Number(ms) || Date.now());
    var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return days[d.getDay()] + ' ' + d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
  }
  // A rejoining child can receive a still-open question long after its first send.
  // Earlier records only have the first join time and the answer itself.
  function askedOf(session, q, identity) {
    if (!meantFor(q, identity)) return false;
    if ((session.answers[q.id] || {})[identity]) return true;
    var recipients = session.delivered && session.delivered[q.id];
    if (Array.isArray(recipients)) return recipients.indexOf(identity) >= 0;
    return (q.at || 0) >= (session.people[identity].joinedAt || 0) - 60000;
  }
  function finalSource(e) {
    if (!e || confirmedOf(e) == null) return '';
    return e.held || (e.by !== 'ai' && e.by !== 'key') ? 'teacher' : e.by;
  }
  function participation(session, identity, now) {
    var p = session.people[identity] ? cleanPerson(session.people[identity]) : null;
    if (!p) return null;
    var asked = session.questions.filter(function (q) { return askedOf(session, q, identity); });
    var rows = asked.map(function (q) {
      var e = (session.answers[q.id] || {})[identity];
      // ONLY the teacher's own mark reaches a parent — never a provisional one.
      return { q: q, entry: e || null, mark: q.predict ? null : confirmedOf(e), text: e ? answerText(q, e.v) : '', photo: !!(e && e.ph) };
    });
    var answered = rows.filter(function (r) { return r.entry; }).length;
    var right = rows.filter(function (r) { return r.mark === true; }).length;
    var partly = rows.filter(function (r) { return r.mark === 'partial'; }).length;
    var marked = rows.filter(function (r) { return r.mark != null; }).length;
    var pts = rows.reduce(function (s, r) { return s + (r.entry && r.entry.pts ? r.entry.pts : 0); }, 0);
    return {
      name: p.name, kind: p.kind, rosterId: p.rosterId, minutes: minutesPresent(p, now),
      asked: asked.length, answered: answered, right: right, partly: partly, marked: marked, hands: p.hands || 0, points: pts,
      note: oneLine((session.notes || {})[identity], 400), rows: rows
    };
  }
  // One encouraging, factual sentence: what a parent can act on.
  function participationLine(r) {
    if (!r) return '';
    if (!r.asked) return r.name + ' attended for ' + r.minutes + ' minute' + (r.minutes === 1 ? '' : 's') + '. No questions were asked in class while they were there.';
    var part = r.answered === r.asked ? 'answered every question asked in class (' + r.asked + ')'
      : r.answered ? 'answered ' + r.answered + ' of the ' + r.asked + ' questions asked in class'
      : 'did not answer the ' + r.asked + ' question' + (r.asked === 1 ? '' : 's') + ' asked in class';
    var acc = r.marked ? ', getting ' + r.right + ' of ' + r.marked + ' marked answer' + (r.marked === 1 ? '' : 's') + ' right' +
      (r.partly ? ' and ' + r.partly + ' partly right' : '') : '';
    return r.name + ' ' + part + acc + '.';
  }
  function feedbackPrompt(q) {
    var lines = [];
    if (q.text) lines.push(q.text);
    if (q.kind === 'cloze') lines.push(questionWords(q));
    if (q.options) q.options.forEach(function (option, i) { lines.push(letter(i) + '. ' + option); });
    return lines.join('\n') || 'Picture question';
  }
  // Only a student's own final mark is reported. A superseded AI judgement
  // stays on the marking record for the teacher to review.
  function feedbackDetail(row, ended) {
    var q = row.q, e = row.entry, ai = cleanVerdict(e && e.ai);
    var mark = q.predict ? null : row.mark;
    var source = { teacher: 'teacher', key: 'answer key', ai: 'AI' }[finalSource(e)];
    var result = mark === true ? '✓ Correct' : mark === false ? '✗ Incorrect' : mark === 'partial' ? '◐ (partly right)' : '';
    var response = row.text ? '“' + row.text + '”' : '';
    if (row.photo) response += (response ? ' + ' : '') + 'photo of working';
    var lines = ['Answer: ' + (response || 'no answer')];
    if (result) lines[0] += ' ' + result + ' · ' + source;
    else if (e) lines[0] += q.predict ? ' · prediction' : ' · awaiting marking';
    if (e && e.pts) lines.push('Points earned: ' + e.pts);
    if (ai && ai.why && mark != null && VERDICT_MARK[ai.v] === mark) lines.push('AI feedback: ' + ai.why);
    if (e && e.comment) lines.push('Teacher feedback: ' + oneLine(e.comment, 400));
    if (!q.predict && (q.revealed || (!q.hidden && (ended || !q.open)))) {
      var key = q.kind === 'blank' ? (q.accepted || []).join(' / ') : keyWords(q);
      if (key) lines.push('Reference answer: ' + key);
    }
    return lines;
  }
  function feedbackPictures(row) {
    var out = [];
    var ref = studentImageRef(row.q);
    if (ref) out.push({ ref: ref, cid: 'question-' + row.q.id, label: 'Q' + row.q.n + ' · Question' });
    if (row.photo && validId(row.entry.ph)) out.push({ ref: row.entry.ph, cid: 'work-' + row.q.id, label: 'Q' + row.q.n + ' · Student working' });
    return out;
  }
  function feedbackHtml(row, ended) {
    var html = '<div style="margin:14px 0;padding:14px;border:1px solid #dededb;border-radius:12px;overflow-wrap:anywhere">';
    html += '<div style="white-space:pre-wrap"><b>Q' + Number(row.q.n) + '</b>  ' + escapeHtml(feedbackPrompt(row.q)) + '</div>';
    feedbackDetail(row, ended).forEach(function (line, i) {
      var colour = i ? '#394248' : row.mark === true ? '#0B7A50' : row.mark === false ? '#B3261E' : row.mark === 'partial' ? '#935A00' : '#394248';
      html += '<div style="margin-top:8px;white-space:pre-wrap;color:' + colour + '">' + escapeHtml(line) + '</div>';
    });
    feedbackPictures(row).forEach(function (p) {
      html += '<p style="margin:12px 0 4px">' + escapeHtml(p.label) + '</p><img alt="' + escapeHtml(p.label) +
        '" style="display:block;max-width:100%;height:auto" src="cid:' + escapeHtml(p.cid) + '">';
    });
    return html + '</div>';
  }
  function reportText(session, identity, now, centre, history, part) {
    var r = participation(session, identity, now);
    if (!r) return '';
    if (part) r.rows = part;
    var perf = performance(session, identity, now);
    var lines = [];
    lines.push('Dear Parent,');
    lines.push('');
    lines.push('Here is how ' + r.name + ' took part in the live class (' + fmtDate(session.startedAt || now) + (session.slotLabel || session.slot ? ', ' + (session.slotLabel || session.slot) : '') + ').');
    lines.push('');
    lines.push('• Time in class: ' + r.minutes + ' minute' + (r.minutes === 1 ? '' : 's'));
    lines.push('• Questions answered: ' + r.answered + ' of ' + r.asked);
    if (r.marked) lines.push('• Correct: ' + r.right + ' of ' + r.marked + ' marked' + (r.partly ? ' (' + r.partly + ' partly right)' : ''));
    if (r.hands) lines.push('• Raised a hand to ask or answer: ' + r.hands + ' time' + (r.hands === 1 ? '' : 's'));
    if (r.points) lines.push('• Points earned in class: ' + r.points);
    // 📈 Performance tracking (v1.216.0): only what the class measured.
    if (perf) {
      if (perf.joinedClock) lines.push('• Joined the class at ' + perf.joinedClock);
      if (perf.avgSecs != null) lines.push('• Average time to answer: ' + secondsWords(perf.avgSecs));
      if (perf.focusPct != null) lines.push('• Focus: on the class screen ' + perf.focusPct + '% of the time' + (perf.awayTimes ? ' (left it ' + perf.awayTimes + ' time' + (perf.awayTimes === 1 ? '' : 's') + ')' : ''));
      var hl = historyLines(history);
      if (hl.length) { lines.push(''); lines.push('Recent live lessons:'); hl.forEach(function (x) { lines.push('  ' + x); }); }
    }
    if (r.rows.length) {
      lines.push('');
      lines.push('Questions in class:');
      r.rows.forEach(function (row, i) {
        lines.push('', 'Q' + (row.q.n || i + 1) + '. ' + feedbackPrompt(row.q));
        feedbackDetail(row, session.endedAt).forEach(function (line) { lines.push(line); });
      });
    }
    if (r.note) { lines.push(''); lines.push('Teacher\'s note: ' + r.note); }
    lines.push('');
    lines.push(participationLine(r));
    lines.push('');
    lines.push('Warm regards,');
    lines.push(centre || 'Polymath Learning Centre');
    return lines.join('\n');
  }
  // Keep each question with its pictures. Split at question boundaries when
  // the complete lesson exceeds one mail document, never truncate the work.
  function feedbackParts(session, identity, at, centre, history, images, edited) {
    var report = participation(session, identity, at);
    if (!report) throw new Error('Choose a student in this lesson.');
    var parts = [];
    function build(rows, first) {
      var pictures = [];
      rows.forEach(function (row) {
        feedbackPictures(row).forEach(function (picture) {
          var image = images[picture.cid];
          if (!image) throw new Error('Unable to load ' + picture.label + '. Please retry.');
          pictures.push(image);
        });
      });
      var text, html;
      if (edited != null) {
        text = first ? edited : 'Pictures from the lesson for ' + report.name;
        html = reportHtml(text);
        rows.forEach(function (row) {
          feedbackPictures(row).forEach(function (p) {
            html += '<p>' + escapeHtml(p.label) + '</p><img style="max-width:100%" alt="' + escapeHtml(p.label) + '" src="cid:' + escapeHtml(p.cid) + '">';
          });
        });
      } else {
        text = reportText(session, identity, at, centre, history, rows);
        html = reportCardHtml(session, identity, at, centre, history, rows);
      }
      var body = { text: text, html: html, images: pictures };
      if (text.length <= 60000 && html.length <= 300000 && new TextEncoder().encode(JSON.stringify(body)).length < 880000) {
        parts.push(body);
        return;
      }
      if (rows.length <= 1 || (edited != null && edited.length > 60000)) throw new Error('Rebuild this edited report or shorten your changes to send it.');
      var mid = Math.ceil(rows.length / 2);
      build(rows.slice(0, mid), first);
      build(rows.slice(mid), false);
    }
    build(report.rows, true);
    return parts;
  }
  function escapeHtml(s) {
    return str(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  // The same report as a plain, email-safe HTML body (every field escaped).
  function reportHtml(text) {
    return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#222">' +
      str(text).split('\n').map(function (line) { return line ? escapeHtml(line) : '&nbsp;'; }).join('<br>') + '</div>';
  }


  /* ---------- 📈 performance tracking (v1.216.0) ----------
     Everything here is MEASURED by the class itself — nothing is guessed:
       • when the child joined (Singapore time) and how long they stayed;
       • how many questions they answered, and how many the TEACHER marked
         right (a provisional key/AI mark never counts, as in the report);
       • how quickly they answered: the time from the question popping up
         on screen to their answer reaching the teacher's device;
       • focus: how much of their time in class the class screen was in
         front of them (their device reports when it is hidden — another
         app, another tab, the phone locked). A 📱 Zoom child's phone only
         answers, so it is not judged on focus.
     A short summary of each lesson is kept per child (progressMerge), so the
     report can show the last few live lessons side by side. */
  function sgClock(ms) {
    ms = Number(ms) || 0;
    if (!ms) return '';
    var d = new Date(ms + 8 * 3600000);
    var h = d.getUTCHours(), m = d.getUTCMinutes();
    return (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function sgDay(ms) {
    ms = Number(ms) || 0;
    if (!ms) return '';
    var d = new Date(ms + 8 * 3600000);
    var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return days[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + months[d.getUTCMonth()];
  }
  function secondsWords(sec) {
    sec = Math.max(0, Math.round(Number(sec) || 0));
    if (sec < 60) return sec + ' second' + (sec === 1 ? '' : 's');
    var m = Math.floor(sec / 60), r = sec % 60;
    return m + ' min' + (r ? ' ' + r + ' s' : '');
  }
  function pct(a, b) { return b > 0 ? Math.round(a / b * 100) : null; }
  function performance(session, identity, now) {
    var r = participation(session, identity, now);
    if (!r) return null;
    var p = cleanPerson(session.people[identity]);
    var here = presentMs(p, now);
    var speeds = [];
    r.rows.forEach(function (row) {
      var qa = Number(row.q && row.q.at) || 0, ea = Number(row.entry && row.entry.at) || 0;
      if (row.entry && qa && ea >= qa && ea - qa <= 30 * 60000) speeds.push((ea - qa) / 1000);
    });
    var avg = speeds.length ? Math.round(speeds.reduce(function (a, b) { return a + b; }, 0) / speeds.length) : null;
    var focus = null;
    if (p.via !== 'zoom' && here >= 60000) focus = Math.max(0, Math.min(100, Math.round(100 * (1 - Math.min(p.away, here) / here))));
    var score = r.marked ? Math.round((r.right + 0.5 * r.partly) / r.marked * 100) : null;
    return Object.assign({}, r, {
      joinedAt: p.joinedAt, joinedClock: sgClock(p.joinedAt), via: p.via,
      answeredPct: pct(r.answered, r.asked), scorePct: score, avgSecs: avg,
      focusPct: focus, awayMin: Math.round(Math.min(p.away, here) / 60000), awayTimes: p.away > 0 ? p.awayN : 0
    });
  }
  // A word a parent can read at a glance for each measure.
  function levelWord(kind, v) {
    if (v == null) return '';
    if (kind === 'score') return v >= 85 ? 'Excellent' : v >= 65 ? 'Good' : v >= 40 ? 'Fair' : 'Needs practice';
    if (kind === 'answered') return v >= 90 ? 'Very active' : v >= 60 ? 'Active' : v > 0 ? 'Quiet' : 'Did not answer';
    if (kind === 'focus') return v >= 90 ? 'Fully focused' : v >= 75 ? 'Mostly focused' : v >= 50 ? 'Sometimes away' : 'Often away';
    if (kind === 'speed') return v <= 45 ? 'Quick' : v <= 120 ? 'Steady' : 'Takes time';
    return '';
  }
  // The one line kept per child per lesson (small: a whole term fits one doc).
  function perfSummary(session, identity, now) {
    var f = performance(session, identity, now);
    if (!f) return null;
    return { e: Number(session.epoch) || 0, d: Number(session.startedAt) || 0, l: oneLine(session.slotLabel || session.slot, 60),
      m: f.minutes, q: f.asked, a: f.answered, r: f.right, h: f.partly, k: f.marked,
      s: f.avgSecs == null ? -1 : f.avgSecs, f: f.focusPct == null ? -1 : f.focusPct };
  }
  function cleanSummary(x) {
    if (!x || typeof x !== 'object') return null;
    var n = function (v, max) { v = Math.floor(Number(v)); return isFinite(v) ? Math.max(-1, Math.min(max, v)) : 0; };
    var e = Math.floor(Number(x.e)) || 0;
    if (!(e > 0)) return null;
    var out = { e: e, d: Math.max(0, Number(x.d) || 0), l: oneLine(x.l, 60), m: n(x.m, 1000), q: n(x.q, 500), a: n(x.a, 500), r: n(x.r, 500), h: n(x.h, 500), k: n(x.k, 500), s: n(x.s, 1800), f: n(x.f, 100) };
    // 🙋 v1.218.0: a lesson the child missed (from the day's attendance, never
    // from the progress book): shown as "absent", never as a zero.
    if (x.x === 1 || x.x === true) { out.x = 1; out.m = 0; out.q = 0; out.a = 0; out.r = 0; out.h = 0; out.k = 0; out.s = -1; out.f = -1; }
    return out;
  }
  var PROGRESS_KEEP = 12;
  // The teacher's progress book: { v, students: { identity: { name, rows: [summary…] } } }.
  // Merging a lesson replaces that lesson's own row (it is re-saved as marks
  // are given) and keeps the newest PROGRESS_KEEP lessons per child.
  function progressMerge(progress, session, now) {
    var out = { v: 1, students: {} };
    var had = progress && progress.students && typeof progress.students === 'object' ? progress.students : {};
    Object.keys(had).forEach(function (id) {
      if (!validIdentity(id)) return;
      var st = had[id] || {};
      var rows = (Array.isArray(st.rows) ? st.rows : []).map(cleanSummary).filter(function (x) { return x && !x.x; });
      out.students[id] = { name: oneLine(st.name, LIMITS.name) || 'Student', rows: rows };
    });
    if (session && session.people && Number(session.epoch) > 0) {
      Object.keys(session.people).forEach(function (id) {
        if (!validIdentity(id) || roleOfIdentity(id) !== 'student') return;
        var sum = cleanSummary(perfSummary(session, id, now));
        if (!sum) return;
        var st = out.students[id] || { name: '', rows: [] };
        st.name = cleanPerson(session.people[id]).name;
        st.rows = st.rows.filter(function (x) { return x.e !== sum.e; }).concat([sum])
          .sort(function (a, b) { return a.e - b.e; }).slice(-PROGRESS_KEEP);
        out.students[id] = st;
      });
    }
    return out;
  }
  // The lessons BEFORE this one, oldest first (at most `max`).
  function historyFor(progress, identity, epoch, max) {
    var st = progress && progress.students && progress.students[identity];
    if (!st || !Array.isArray(st.rows)) return [];
    return st.rows.map(cleanSummary).filter(function (x) { return x && x.e !== Number(epoch); })
      .sort(function (a, b) { return a.e - b.e; }).slice(-(max || 5));
  }
  function historyLine(x) {
    if (x.x) return (sgDay(x.d) || 'Earlier lesson') + (x.l ? ' · ' + x.l : '') + ' · absent (missed this lesson)';
    var parts = [sgDay(x.d) || 'Earlier lesson'];
    if (x.q > 0) parts.push('answered ' + x.a + ' of ' + x.q);
    if (x.k > 0) parts.push(x.r + ' of ' + x.k + ' right' + (x.h ? ', ' + x.h + ' partly' : '') + ' (' + Math.round((x.r + 0.5 * x.h) / x.k * 100) + '%)');
    if (x.f >= 0) parts.push('focus ' + x.f + '%');
    if (!x.q) parts.push(x.m + ' min in class');
    return parts.join(' · ');
  }
  // 🙋 The lessons before this one with the ones the child missed put in
  // (absences: [{ d: lesson start, l: label }]), oldest first, at most `max`.
  function historyWithAbsences(history, absences, beforeMs, max) {
    var rows = (Array.isArray(history) ? history : []).map(cleanSummary).filter(Boolean);
    (Array.isArray(absences) ? absences : []).forEach(function (a) {
      var d = Number(a && a.d) || 0;
      if (!(d > 0) || (beforeMs && d >= beforeMs - 30 * 60000)) return;
      // A lesson they were in after all (a row the same day) wins over a mark.
      if (rows.some(function (x) { return !x.x && sgDay(x.d) === sgDay(d); })) return;
      if (rows.some(function (x) { return x.x && sgDay(x.d) === sgDay(d); })) return;
      rows.push(cleanSummary({ e: d, d: d, l: a.l || '', x: 1 }));
    });
    return rows.sort(function (a, b) { return a.d - b.d; }).slice(-(max || 5));
  }
  function historyLines(history) {
    return (Array.isArray(history) ? history : []).map(cleanSummary).filter(Boolean).map(historyLine);
  }
  // Better, the same or lower than the average of the earlier lessons.
  function trendOf(history, perf) {
    var rows = (Array.isArray(history) ? history : []).map(cleanSummary).filter(function (x) { return x && !x.x && x.k > 0; });
    if (!perf || perf.scorePct == null || rows.length < 2) return '';
    var avg = rows.reduce(function (a, x) { return a + (x.r + 0.5 * x.h) / x.k * 100; }, 0) / rows.length;
    if (perf.scorePct >= avg + 10) return 'up';
    if (perf.scorePct <= avg - 10) return 'down';
    return 'same';
  }

  /* The report as an email a parent can read on a phone: a card of the
     measures, the questions, the teacher's note and the recent lessons.
     Plain inline styles (email apps drop <style>); every field escaped. */
  function reportCardHtml(session, identity, now, centre, history, part) {
    var f = performance(session, identity, now);
    if (!f) return '';
    if (part) f.rows = part;
    var E = escapeHtml;
    var when = fmtDate(session.startedAt || now) + (session.slotLabel || session.slot ? ' · ' + (session.slotLabel || session.slot) : '');
    var tile = function (label, value, word, colour) {
      return '<td style="width:33%;padding:6px;vertical-align:top"><div style="background:#F7F7F5;border-radius:12px;padding:12px 10px;text-align:center">' +
        '<div style="font-size:12px;color:#6B6B6B;text-transform:uppercase;letter-spacing:.04em">' + E(label) + '</div>' +
        '<div style="font-size:24px;font-weight:700;color:' + (colour || '#1A1A1A') + ';margin-top:4px">' + E(value) + '</div>' +
        (word ? '<div style="font-size:12px;color:#444;margin-top:2px">' + E(word) + '</div>' : '') + '</div></td>';
    };
    var green = '#0B7A50', amber = '#B26A00', red = '#B3261E';
    var colourOf = function (v, good, ok) { return v == null ? '#1A1A1A' : v >= good ? green : v >= ok ? amber : red; };
    var tiles = [
      tile('Time in class', f.minutes + ' min', f.joinedClock ? 'joined ' + f.joinedClock : ''),
      tile('Answered', f.asked ? f.answered + ' / ' + f.asked : '—', levelWord('answered', f.answeredPct), colourOf(f.answeredPct, 80, 50)),
      tile('Correct', f.scorePct == null ? '—' : f.scorePct + '%', f.scorePct == null ? 'not marked' : levelWord('score', f.scorePct), colourOf(f.scorePct, 75, 45))
    ];
    var tiles2 = [
      tile('Answer speed', f.avgSecs == null ? '—' : (f.avgSecs < 60 ? f.avgSecs + ' s' : Math.floor(f.avgSecs / 60) + 'm ' + (f.avgSecs % 60) + 's'), levelWord('speed', f.avgSecs)),
      tile('Focus', f.focusPct == null ? '—' : f.focusPct + '%', f.focusPct == null ? (f.via === 'zoom' ? 'watched on Zoom' : '') : levelWord('focus', f.focusPct), colourOf(f.focusPct, 85, 65)),
      tile('Hands raised', String(f.hands || 0), f.points ? f.points + ' point' + (f.points === 1 ? '' : 's') + ' earned' : '')
    ];
    var html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#222;max-width:620px;margin:0 auto">';
    html += '<p style="margin:0 0 4px">Dear Parent,</p>';
    html += '<p style="margin:0 0 14px">Here is how <b>' + E(f.name) + '</b> did in the live lesson (' + E(when) + ').</p>';
    html += '<table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse"><tr>' + tiles.join('') + '</tr><tr>' + tiles2.join('') + '</tr></table>';
    html += '<p style="margin:14px 0 0">' + E(participationLine(f)) + '</p>';
    var tr = trendOf(history, f);
    if (tr === 'up') html += '<p style="margin:6px 0 0;color:' + green + '">↑ Better than ' + E(f.name) + '’s recent live lessons.</p>';
    if (tr === 'down') html += '<p style="margin:6px 0 0;color:' + amber + '">↓ Lower than ' + E(f.name) + '’s recent live lessons — worth a little extra practice this week.</p>';
    if (f.note) html += '<div style="margin:16px 0 0;padding:12px 14px;border-left:4px solid #0B7A50;background:#F1F8F4;border-radius:6px"><b>Teacher’s note:</b> ' + E(f.note) + '</div>';
    if (f.rows.length) {
      html += '<h3 style="font-size:16px;margin:22px 0 8px">Questions in class</h3>';
      f.rows.forEach(function (row) { html += feedbackHtml(row, session.endedAt); });
    }
    var hist = (Array.isArray(history) ? history : []).map(cleanSummary).filter(Boolean);
    if (hist.length) {
      html += '<h3 style="font-size:16px;margin:22px 0 8px">Recent live lessons</h3><table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;font-size:14px">';
      html += '<tr style="color:#6B6B6B;font-size:12px;text-transform:uppercase"><td style="padding:4px 6px">Lesson</td><td style="padding:4px 6px;text-align:right">Answered</td><td style="padding:4px 6px;text-align:right">Correct</td><td style="padding:4px 6px;text-align:right">Focus</td></tr>';
      hist.concat([{ e: Number(session.epoch) || 1, d: session.startedAt || now, q: f.asked, a: f.answered, r: f.right, h: f.partly, k: f.marked, f: f.focusPct == null ? -1 : f.focusPct, today: true }]).forEach(function (x) {
        var sc = x.k > 0 ? Math.round((x.r + 0.5 * x.h) / x.k * 100) + '%' : '—';
        if (x.x) {
          html += '<tr><td style="padding:6px;border-top:1px solid #E6E6E3">' + E(sgDay(x.d) || 'Lesson') + '</td>' +
            '<td colspan="3" style="padding:6px;border-top:1px solid #E6E6E3;text-align:right;color:' + red + ';font-weight:700">Absent</td></tr>';
          return;
        }
        html += '<tr' + (x.today ? ' style="font-weight:700"' : '') + '><td style="padding:6px;border-top:1px solid #E6E6E3">' + E((sgDay(x.d) || 'Lesson') + (x.today ? (sgDay(session.startedAt) === sgDay(Date.now()) ? ' (today)' : ' (this lesson)') : '')) + '</td>' +
          '<td style="padding:6px;border-top:1px solid #E6E6E3;text-align:right">' + E(x.q > 0 ? x.a + ' / ' + x.q : '—') + '</td>' +
          '<td style="padding:6px;border-top:1px solid #E6E6E3;text-align:right">' + E(sc) + '</td>' +
          '<td style="padding:6px;border-top:1px solid #E6E6E3;text-align:right">' + E(x.f >= 0 ? x.f + '%' : '—') + '</td></tr>';
      });
      html += '</table>';
    }
    html += '<p style="margin:22px 0 0;font-size:13px;color:#6B6B6B">How we measure: <b>Correct</b> counts final marks, with half credit for partly right answers. <b>Answer speed</b> is the time from a question appearing to the answer arriving. <b>Focus</b> is how much of the lesson the class screen stayed open in front of your child (it drops when they switch to another app or tab).</p>';
    html += '<p style="margin:18px 0 0">Warm regards,<br>' + E(centre || 'Polymath Learning Centre') + '</p>';
    html += '<p style="margin:10px 0 0;font-size:13px;color:#6B6B6B">Questions? Reply to this email or WhatsApp us at +65 9645 0588.</p></div>';
    return html;
  }

  /* ---------- layout ---------- */
  // Columns for a grid of n tiles in a w × h box, the shape that leaves the
  // tiles largest at 16:9.
  function gridFor(n, w, h) {
    n = Math.max(1, n | 0); w = Math.max(1, w); h = Math.max(1, h);
    var best = { cols: 1, rows: n, size: 0 };
    for (var cols = 1; cols <= n; cols++) {
      var rows = Math.ceil(n / cols);
      var tw = w / cols, th = h / rows;
      var size = Math.min(tw, th * 16 / 9);
      if (size > best.size) best = { cols: cols, rows: rows, size: size };
    }
    return best;
  }
  function clampBox(box, vw, vh, minW, minH) {
    minW = minW || 300; minH = minH || 220;
    var w = Math.max(minW, Math.min(vw - 16, Number(box.w) || 720));
    var h = Math.max(minH, Math.min(vh - 16, Number(box.h) || 480));
    var x = Math.max(8, Math.min(vw - w - 8, Number(box.x) || (vw - w - 16)));
    var y = Math.max(8, Math.min(vh - h - 8, Number(box.y) || 72));
    return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  }

  /* ---------- 🪟 v1.249.0: a window you can see how to move, resize and fold ----------
     Zhi Kai, after v1.243.0: "I still cannot minimise and resize the small
     rectangle … gallery and unmute etc still not instinctive. Revamp". The
     small window (▁) was PINNED to the bottom-right corner: it could not be
     dragged and had no resize handle at all, and the normal window could be
     resized only from one faint 22px corner. Now every size but full screen
     moves by its top bar (a visible ⠿ handle says so) and resizes from ANY
     edge or corner, on a mouse and a finger alike, and the sizes are four
     labelled buttons in the title bar instead of two cryptic icons:
       ▬ Bar      — just the title bar, with the microphone and what waits
       ▭ Small    — the stage and the main buttons
       ▢ Window   — everything
       ⤢ Full     — the whole screen
     Each size remembers its own place on this device, so folding the class
     away and back never loses where the teacher put it. */
  var WIN_VIEWS = ['bar', 'mini', 'float', 'full'];
  var WIN_VIEW_INFO = {
    bar: { icon: '▬', label: 'Bar', title: 'Fold the class into a thin bar you can park anywhere — the class keeps running' },
    mini: { icon: '▭', label: 'Small', title: 'A small window you can drag anywhere and resize from any edge' },
    float: { icon: '▢', label: 'Window', title: 'The whole window: drag its top bar to move it, pull any edge or corner to resize it' },
    full: { icon: '⤢', label: 'Full screen', title: 'Fill the whole screen' }
  };
  var WIN_BAR_H = 56;
  var WIN_SNAP = 14;
  var WIN_STEP = 24;
  var WIN_EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
  var WIN_MIN = { bar: { w: 300, h: WIN_BAR_H }, mini: { w: 240, h: 170 }, teacher: { w: 520, h: 300 }, student: { w: 320, h: 300 } };
  function cleanWinView(v) { return WIN_VIEWS.indexOf(v) !== -1 ? v : 'float'; }
  // The smallest a window may be dragged down to, for its size and its person.
  function winMin(view, role) {
    view = cleanWinView(view);
    if (view === 'bar') return { w: WIN_MIN.bar.w, h: WIN_MIN.bar.h };
    if (view === 'mini') return { w: WIN_MIN.mini.w, h: WIN_MIN.mini.h };
    var m = role === 'teacher' ? WIN_MIN.teacher : WIN_MIN.student;
    return { w: m.w, h: m.h };
  }
  // Which edges a size can be pulled from: a bar only gets longer or
  // shorter, full screen not at all.
  function winEdgesFor(view) {
    view = cleanWinView(view);
    if (view === 'full') return [];
    if (view === 'bar') return ['e', 'w'];
    return WIN_EDGES.slice();
  }
  // Where a size first appears when nothing is remembered. The bar and the
  // small window park bottom-right, out of the worksheet's way.
  function winDefaultBox(view, vw, vh) {
    vw = Math.max(320, Number(vw) || 1024); vh = Math.max(320, Number(vh) || 768);
    view = cleanWinView(view);
    if (view === 'bar') { var bw = Math.min(460, vw - 16); return { x: Math.round(vw - bw - 12), y: Math.round(vh - WIN_BAR_H - 12), w: Math.round(bw), h: WIN_BAR_H }; }
    var mw = Math.min(400, vw - 16), mh = Math.min(300, vh - 16);
    return { x: Math.round(vw - mw - 12), y: Math.round(vh - mh - 12), w: Math.round(mw), h: Math.round(mh) };
  }
  // A drag of the title bar: the window follows the pointer, never leaves
  // the screen, and snaps flush to an edge it comes within WIN_SNAP of.
  function moveWinBox(box, dx, dy, vw, vh, snap) {
    var w = Math.max(1, Number(box.w) || 1), h = Math.max(1, Number(box.h) || 1);
    snap = snap == null ? WIN_SNAP : snap;
    var maxX = Math.max(8, vw - w - 8), maxY = Math.max(8, vh - h - 8);
    var x = Math.max(8, Math.min(maxX, (Number(box.x) || 0) + (Number(dx) || 0)));
    var y = Math.max(8, Math.min(maxY, (Number(box.y) || 0) + (Number(dy) || 0)));
    if (snap > 0) {
      if (x - 8 < snap) x = 8; else if (maxX - x < snap) x = maxX;
      if (y - 8 < snap) y = 8; else if (maxY - y < snap) y = maxY;
    }
    return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  }
  // A pull on an edge or a corner, measured from where the pull STARTED.
  // Only the pulled edges move (the opposite edge stays where it was), each
  // stops at the smallest size, and none goes off the screen.
  function resizeWinBox(box, edge, dx, dy, min, vw, vh) {
    edge = WIN_EDGES.indexOf(edge) !== -1 ? edge : 'se';
    min = min || { w: 240, h: 170 };
    var l = Number(box.x) || 0, t = Number(box.y) || 0;
    var r = l + (Number(box.w) || min.w), b = t + (Number(box.h) || min.h);
    dx = Number(dx) || 0; dy = Number(dy) || 0;
    if (edge.indexOf('e') !== -1) r = Math.min(Math.max(vw - 8, l + min.w), Math.max(l + min.w, r + dx));
    if (edge.indexOf('w') !== -1) l = Math.max(Math.min(8, r - min.w), Math.min(r - min.w, l + dx));
    if (edge.indexOf('s') !== -1) b = Math.min(Math.max(vh - 8, t + min.h), Math.max(t + min.h, b + dy));
    if (edge.indexOf('n') !== -1) t = Math.max(Math.min(8, b - min.h), Math.min(b - min.h, t + dy));
    return { x: Math.round(l), y: Math.round(t), w: Math.round(r - l), h: Math.round(b - t) };
  }
  // The arrow keys on the ⠿ handle: move by a step, or with Shift resize.
  function winKeyStep(key, shift) {
    var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
    if (!d) return null;
    return shift ? { dx: 0, dy: 0, dw: d[0] * WIN_STEP, dh: d[1] * WIN_STEP } : { dx: d[0] * WIN_STEP, dy: d[1] * WIN_STEP, dw: 0, dh: 0 };
  }
  // The words on the title bar's grip, for each size.
  function winGripWords(view) {
    view = cleanWinView(view);
    if (view === 'full') return 'Full screen — press ▢ Window to move it';
    if (view === 'bar') return 'Drag to move the bar · tap it to open the class · pull its ends to make it longer';
    return 'Drag here to move the window · pull any edge or corner to resize · arrow keys move it, Shift+arrows resize';
  }

  /* ---------- 👥 v1.249.0: the teacher's own Gallery / Speaker view ----------
     The teacher could only see every student in equal tiles. Speaker view
     puts ONE student big (the one pinned, else the one talking, else the
     first hand up, else the first in the list) and the rest in a row under
     them, as Zoom does. */
  var TEACHER_VIEWS = ['gallery', 'speaker'];
  function cleanTeacherView(v) { return TEACHER_VIEWS.indexOf(v) !== -1 ? v : 'gallery'; }
  function spotlightPick(ids, pinned, talking, hands) {
    ids = Array.isArray(ids) ? ids.filter(Boolean) : [];
    if (!ids.length) return '';
    if (pinned && ids.indexOf(pinned) !== -1) return pinned;
    talking = talking || {}; hands = hands || {};
    for (var i = 0; i < ids.length; i++) if (talking[ids[i]]) return ids[i];
    var first = '';
    for (var j = 0; j < ids.length; j++) {
      if (hands[ids[j]] && (!first || hands[ids[j]] < hands[first])) first = ids[j];
    }
    return first || ids[0];
  }
  // The bar's microphone and camera, in Zoom's own words: the button says
  // what pressing it will DO, its icon says how things are now.
  function micCtlWords(on, locked) {
    if (on) return { icon: '🎤', label: 'Mute', title: 'You can be heard. Press to mute your microphone' };
    if (locked) return { icon: '🔒🎤', label: 'Locked', title: 'Your teacher has turned off unmuting — raise your hand to ask to speak' };
    return { icon: '🔇', label: 'Unmute', title: 'You are muted. Press to unmute your microphone' };
  }
  function camCtlWords(on, locked) {
    if (on) return { icon: '📷', label: 'Stop video', title: 'Your camera is on. Press to turn it off' };
    if (locked) return { icon: '🔒📷', label: 'Locked', title: 'Your teacher has turned cameras off for now' };
    return { icon: '🚫', label: 'Start video', title: 'Your camera is off. Press to turn it on' };
  }
  // A network quality word a child understands, from LiveKit's ConnectionQuality.
  function qualityWord(q) {
    q = str(q).toLowerCase();
    return q === 'excellent' ? 'Strong' : q === 'good' ? 'Good' : q === 'poor' ? 'Weak' : q === 'lost' ? 'Lost' : '';
  }
  // 💸 What each device sends (v1.208.0). LiveKit bills the data every
  // student RECEIVES, so the plan spends it where it is read:
  //   - the WORKSHEET is the lesson: sharp (its own resolution, a high bit
  //     rate, `contentHint: 'text'`, resolution kept over frame rate) but only
  //     5 frames a second, because a page being written on needs no more. A
  //     second layer (720p, 3 frames a second) is what a student on weak
  //     wifi falls back to.
  //   - every CAMERA is a small tile, so it is sent small: the teacher's at
  //     320×180, a student's at 320×240 (160×120 on low data), each ONE
  //     layer — there is nothing smaller worth switching down to. Students'
  //     cameras stay ON; only the teacher receives them.
  //   - voices at the speech preset (24 kbps, with DTX: silence costs nothing).
  var SCREEN = { fps: 5, bps: 1400000, low: { w: 1280, h: 720, fps: 3, bps: 350000 } };
  /* 🌐 v1.243.0 — a web page, or another tab or window, shown to the class.
     A page in Ans Key's own web window moves (a simulation, a video), so it
     goes at WEB.fps rather than the worksheet's 5; a whole other tab or
     window (`WINDOW_SHARE`) carries its own sound to the class. */
  var WEB = { fps: 15, bps: 2200000 };
  var WINDOW_SHARE = { fps: 15, bps: 2500000, audioBps: 64000, name: 'window', audioName: 'windowsound' };
  // What the browser is asked for when the teacher shares ANOTHER tab or a
  // window: never this tab (the class's own sound and the answers are in it),
  // the system's sound never (it carries every child's voice back to them),
  // and the teacher may switch to another tab from Chrome's own bar.
  // v1.245.0: Chrome's chooser opens on its "Entire screen" pane
  // (`displaySurface: 'monitor'` is only the pane it starts on — a window or
  // a tab can still be picked from the same chooser).
  // v1.253.0: the pane the chooser OPENS on is the teacher's pick from the
  // 🖥 Share menu ('monitor' | 'window' | 'browser'); every pane is still
  // offered, so the whole screen, any window or any tab can always be chosen.
  function windowShareConstraints(surface) {
    return { video: { displaySurface: cleanShareSurface(surface), frameRate: { ideal: WINDOW_SHARE.fps, max: WINDOW_SHARE.fps } },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
      preferCurrentTab: false, selfBrowserSurface: 'exclude', surfaceSwitching: 'include', systemAudio: 'exclude',
      monitorTypeSurfaces: 'include', windowAudio: 'window' };
  }
  // The words on the teacher's share button, and the state the page's own
  // big share button shows (one place, so the two never disagree).
  //   kind: '' (not sharing) | 'worksheet' | 'web' | 'window'
  function shareWords(kind, live) {
    if (!live) return { label: '🖥 Share screen', title: 'Start the live class first, then share your screen with the class', state: 'off' };
    if (kind === 'web') return { label: '🔴 Students see: web page', title: 'The class sees the web page open in Ans Key. Press to stop sharing.', state: 'web' };
    if (kind === 'window') return { label: '🔴 Students see: your screen', title: 'The class sees the screen, window or tab you chose (and the recording follows it). Press to stop sharing.', state: 'window' };
    if (kind === 'worksheet') return { label: '🔴 Students see: worksheet', title: 'The class sees the worksheet (only the worksheet). Press to stop sharing.', state: 'worksheet' };
    return { label: '🖥 Share screen', title: 'Show the worksheet to the class — only the worksheet, never this window or the toolbars (choose “This tab”)', state: 'ready' };
  }
  // v1.245.0: what a granted 🖥 share really is, from the track's own
  // settings ('monitor' | 'window' | 'browser'), in words for the toast.
  function surfaceWords(surface) {
    if (surface === 'monitor') return 'your whole screen';
    if (surface === 'window') return 'the window you chose';
    if (surface === 'browser') return 'the tab you chose';
    return 'what you chose';
  }
  /* 🖥 v1.253.0 — "when I share screen, they do not allow me to select the
     screen". The big Share buttons asked Chrome for THIS TAB
     (`preferCurrentTab`), and Chrome then shows only "Share this tab?" — no
     Entire screen, no window, no other tab, nothing to pick. The whole
     chooser was behind a second, smaller button that the small window hid.
     Now every Share button opens ONE menu (`shareChoices`): 📄 the worksheet
     only, 🖥 the entire screen, 🪟 a window, 🗂 another tab — and while the
     class is watching, the same menu SWITCHES what they see (the old share
     stays up until the new one is granted) or stops it. */
  var SHARE_SURFACES = ['monitor', 'window', 'browser'];
  function cleanShareSurface(v) { return SHARE_SURFACES.indexOf(v) >= 0 ? v : 'monitor'; }
  // What the class sees now, as the menu names it: '' | 'worksheet' | 'web'
  // | 'monitor' | 'window' | 'browser'. A window share whose surface is not
  // known (an older browser says nothing) is 'monitor'-ish: '' marks nothing.
  function shareNowKey(kind, surface) {
    if (kind === 'worksheet' || kind === 'web') return kind;
    if (kind === 'window') return SHARE_SURFACES.indexOf(surface) >= 0 ? surface : 'window-any';
    return '';
  }
  // The menu's rows, in order. `now` = shareNowKey(…); `can` = whether this
  // browser can share at all; `mac` = a Mac (the Screen Recording hint).
  function shareChoices(now, can, mac) {
    var sharing = !!now;
    var rows = [
      { k: 'worksheet', icon: '📄', word: 'Worksheet only', sub: 'The class sees only the worksheet — never your toolbars or the answers. Pick “This tab” if Chrome asks.' },
      { k: 'monitor', icon: '🖥', word: 'Entire screen', sub: 'Your whole desktop: PowerPoint, Zoom, any app. Choose which screen in the next window.' },
      { k: 'window', icon: '🪟', word: 'A window', sub: 'One app’s window, such as Keynote or a video player.' },
      { k: 'browser', icon: '🗂', word: 'Another tab', sub: 'Another Chrome tab, with its sound (tick “Also share tab audio”).' }
    ].map(function (r) {
      r.now = now === r.k || (now === 'web' && r.k === 'worksheet');
      r.off = !can || r.now;
      if (r.now) r.sub = 'The class is seeing this now.';
      return r;
    });
    if (sharing) rows.push({ k: 'stop', icon: '⏹', word: 'Stop sharing', sub: 'The class stops seeing your screen.', now: false, off: false, stop: true });
    return {
      title: sharing ? 'Switch what the class sees' : 'What do you want to share?',
      rows: rows,
      note: !can ? 'This browser cannot share a screen. Use Chrome or Edge on a computer.'
        : mac ? 'On a Mac, if “Entire screen” or “Window” is empty or greyed out: System Settings → Privacy & Security → Screen & System Audio Recording → turn on Google Chrome, then quit and reopen Chrome.'
        : 'Chrome then asks you to pick the exact screen, window or tab. You can switch at any time from this menu.'
    };
  }
  // Where the menu sits: below its button, else above, else over it; always
  // inside the screen with a 8px margin. Pure, so the test needs no DOM.
  function shareMenuPlace(a, vw, vh, w, h) {
    var m = 8;
    w = Math.min(w, vw - 2 * m); h = Math.min(h, vh - 2 * m);
    if (!a) return { x: Math.round((vw - w) / 2), y: Math.round((vh - h) / 2), w: w, h: h };
    var x = Math.min(Math.max(m, a.left + a.width / 2 - w / 2), vw - w - m);
    var y;
    if (a.bottom + 6 + h <= vh - m) y = a.bottom + 6;
    else if (a.top - 6 - h >= m) y = a.top - 6 - h;
    else y = Math.max(m, vh - h - m);
    return { x: Math.round(x), y: Math.round(y), w: w, h: h };
  }
  // Was a refused share the computer's own setting rather than a cancel?
  // (Chrome on a Mac without Screen Recording says "Permission denied by system".)
  function shareRefusedBySystem(e) {
    return /system/i.test(String((e && (e.message || e.name)) || ''));
  }
  function isMacPlatform(p) { return /mac/i.test(String(p || '')); }
  function publishPlan(role, lowData) {
    if (role === 'teacher') return { camera: { w: 320, h: 180, fps: 15, bps: 150000 }, screen: SCREEN, audioBps: 24000 };
    return { camera: lowData ? { w: 160, h: 120, fps: 8, bps: 45000 } : { w: 320, h: 240, fps: 12, bps: 110000 }, screen: null, audioBps: 24000 };
  }
  // Roughly what one student receives in a minute, in megabytes, at the
  // ceilings above (a still page costs far less than its ceiling).
  function minuteMB(plan, opts) {
    opts = opts || {};
    var bps = (opts.camera === false ? 0 : plan.camera.bps) + (opts.screen === false || !plan.screen ? 0 : plan.screen.bps) + plan.audioBps;
    return Math.round(bps * 60 / 8 / 1e6 * 10) / 10;
  }
  // Which remote tracks a student's device receives. The teacher always;
  // classmates only when asked; in low-data mode the teacher's CAMERA is
  // dropped (the screen and the voice are the lesson).
  function wantTrack(myRole, prefs, publisherIdentity, source) {
    var pubRole = roleOfIdentity(publisherIdentity);
    if (myRole === 'teacher') return true;
    // 📱 A Zoom child's phone only answers: they watch and hear on Zoom, and
    // a second copy of the lesson's sound out of the phone is an echo.
    if (prefs && prefs.answerOnly) return false;
    if (pubRole === 'teacher') {
      if (source === 'camera' && prefs && prefs.lowData) return false;
      return true;
    }
    if (source === 'microphone') return true;      // a classmate the teacher lets speak is heard
    // 🔳 v1.229.0: the gallery shows every classmate's camera, as Zoom does.
    return !!(prefs && (prefs.classmates || prefs.view === 'gallery')) && !(prefs && prefs.lowData) && source === 'camera';
  }
  // Filter the "Who are you?" list by what is typed: every word must match
  // the start of a word in the name, so "eth li" finds Ethan Lim.
  function filterNames(list, query) {
    var words = oneLine(query, 60).toLowerCase().split(' ').filter(Boolean);
    if (!words.length) return list.slice();
    return list.filter(function (s) {
      var parts = str(s.label || s.name).toLowerCase().split(/[\s()-]+/).filter(Boolean);
      return words.every(function (w) { return parts.some(function (p) { return p.indexOf(w) === 0; }); });
    });
  }
  // What the teacher's browser is asked for when the worksheet is shared:
  // THIS tab (the worksheet is in it), at the worksheet's low frame rate.
  function shareConstraints() {
    return { video: { displaySurface: 'browser', frameRate: { ideal: SCREEN.fps, max: SCREEN.fps } }, audio: false,
      preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'exclude' };
  }
  /* 👁 Student view (v1.224.0): the teacher sees each question as the
     class does. These are the pure halves; the window draws the card with
     the very drawStudentCard a child's screen uses. */
  /* 🖥 v1.225.0 — the teacher's video on a child's screen is BIG by default,
     and the child can make it bigger or smaller.

     The window: a student's first window takes about two thirds of the screen
     (it was half, which left the teacher's face a postage stamp beside the
     worksheet). Its remembered box lives under a NEW key (`STUDENT_WIN_KEY`),
     so every child gets the new size once; a size the child drags after that
     is kept, exactly as before.

     The picture-in-picture: while the teacher shares the worksheet, the
     teacher's camera sits in the bottom-right corner of the stage. It used to
     be 18% of the stage and never more than 168px. It now starts at
     `PIP.def` of the stage's width, and the child resizes it — the ⇱ corner
     (drag), − / + (one step each, for a finger), or a double-tap (small ⇄
     large). The size is a FRACTION of the stage (`prefs.pipW`), so it still
     fits after the window is resized or the iPad is turned; `pipWidth` is the
     one place a fraction becomes pixels, and it never lets the picture run off
     the stage on a phone. */
  var STUDENT_WIN = { w: 980, h: 740, fw: 0.66, fh: 0.84, minW: 360, minH: 300 };
  var PIP = { def: 0.34, min: 0.14, max: 0.72, big: 0.55, step: 0.08, minPx: 112, pad: 12, ratio: 16 / 9 };
  function studentWinBox(vw, vh) {
    vw = Number(vw) || 1024; vh = Number(vh) || 768;
    var w = Math.max(Math.min(STUDENT_WIN.minW, vw - 16), Math.min(STUDENT_WIN.w, vw * STUDENT_WIN.fw));
    var h = Math.max(Math.min(STUDENT_WIN.minH, vh - 16), Math.min(STUDENT_WIN.h, vh * STUDENT_WIN.fh));
    return { w: Math.round(w), h: Math.round(h), x: Math.round(Math.max(8, vw - w - 16)), y: Math.round(Math.max(8, Math.min(70, vh - h - 8))) };
  }
  function cleanPipFrac(v) {
    var n = Number(v);
    if (v === null || v === '' || !isFinite(n)) return PIP.def;
    return Math.round(Math.max(PIP.min, Math.min(PIP.max, n)) * 1000) / 1000;
  }
  // The picture's width in pixels on a stage of this size: the fraction of the
  // stage's width, never under PIP.minPx (unless the stage itself is smaller),
  // never wider than the stage, and never taller than the stage at 16:9.
  function pipWidth(frac, stageW, stageH) {
    var sw = Math.max(0, Number(stageW) || 0), sh = Math.max(0, Number(stageH) || 0);
    if (!sw) return 0;
    var room = Math.max(0, sw - 2 * PIP.pad);
    var tall = sh ? Math.max(0, (sh - 2 * PIP.pad) * PIP.ratio) : room;
    var most = Math.min(room, tall);
    var w = cleanPipFrac(frac) * sw;
    w = Math.max(Math.min(PIP.minPx, most), Math.min(most, w));
    return Math.round(w);
  }
  // A drag of the top-left corner (the picture is pinned bottom-right): moving
  // the corner up and left grows it. The drag is projected onto the picture's
  // own diagonal, so a pull along either edge still resizes it.
  function pipDragFrac(startW, dx, dy, stageW) {
    var sw = Number(stageW) || 0;
    if (!sw) return PIP.def;
    var r = PIP.ratio, d = -((Number(dx) || 0) * r + (Number(dy) || 0)) * r / (r * r + 1);
    return cleanPipFrac(((Number(startW) || 0) + d) / sw);
  }
  // − / + / double-tap.
  function pipStep(frac, dir) {
    var f = cleanPipFrac(frac);
    if (dir === 'toggle') return f < (PIP.def + PIP.big) / 2 ? PIP.big : PIP.def;
    return cleanPipFrac(f + (dir < 0 ? -PIP.step : PIP.step));
  }

  var PV_SIZES = ['phone', 'tablet'];
  var PV_WIDTH = { phone: 340, tablet: 520 };
  var PV_IMG = 'ipreview';
  // Which question the preview shows: a draft being checked before it is
  // sent wins, then a question the teacher stepped to (pin), then the one
  // the class is on (the newest open, else the newest).
  function previewPick(questions, pin, draftQ) {
    if (draftQ) return { q: draftQ, draft: true };
    var list = Array.isArray(questions) ? questions : [];
    if (pin) for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === pin) return { q: list[i], draft: false, pinned: true };
    for (var j = list.length - 1; j >= 0; j--) if (list[j] && list[j].open) return { q: list[j], draft: false };
    return list.length ? { q: list[list.length - 1], draft: false } : null;
  }
  // Step to the question before / after the one showing (dir −1 / +1); ''
  // means "follow the class again" (stepping past the newest).
  function previewStep(questions, shownId, dir) {
    var list = Array.isArray(questions) ? questions : [];
    var at = -1;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === shownId) at = i;
    if (at === -1) return list.length ? list[list.length - 1].id : '';
    var to = at + (dir < 0 ? -1 : 1);
    if (to < 0) return list[0].id;
    if (to >= list.length) return '';
    return list[to].id;
  }
  // The question in the shape a CHILD's device holds it: questionForStudent
  // (never the answer) through cleanQuestion, closed when the teacher closed
  // it, and the answer only once the teacher has shown it.
  function previewShape(q, reveal) {
    var s = cleanQuestion(questionForStudent(q));
    if (!s) return null;
    if (q.revealed) { s.open = false; s.revealed = reveal && typeof reveal === 'object' ? { text: str(reveal.text), index: reveal.index } : { text: '' }; }
    else if (!q.open) s.open = false;
    return s;
  }
  // The line under the card: who the question went to and where it stands.
  function previewStatus(q, opts) {
    opts = opts || {};
    if (!q) return '';
    if (opts.draft) return 'Draft — not sent yet. This is how it will look.';
    var who = q.to === 'all' || !Array.isArray(q.to) ? 'the class' : q.to.length + ' student' + (q.to.length === 1 ? '' : 's');
    var state = q.revealed ? 'answer shown' : q.open ? 'open' : 'closed';
    return 'Q' + (q.n || '?') + ' · sent to ' + who + ' · ' + state;
  }
  // What the key would make of the teacher's own try, said in words. A ✓
  // the key can give at once, anything else the teacher (or the AI) judges.
  function previewMarkWord(q, value) {
    if (!q || value == null || value === '') return '';
    if (q.predict) return 'A prediction is never marked wrong on the child’s screen.';
    var m = autoMark(q, value);
    if (m === true) return 'The key marks this ✓ at once.';
    if (m === false) return 'The key would mark this ✗ (you can still change it).';
    return q.kind === 'mcq' ? 'No answer is set, so you mark it yourself.' : 'This one waits for ' + (q.kind === 'open' ? 'your mark (or the AI’s suggestion).' : 'the AI’s suggestion and your mark.');
  }

  function cleanPrefs(p) {
    p = p && typeof p === 'object' ? p : {};
    return { classmates: p.classmates === true, lowData: p.lowData === true, mirror: p.mirror !== false, autoLow: p.autoLow !== false,
      cameraOff: p.cameraOff === true, record: p.record !== false, hideSelf: p.hideSelf === true, lastKind: KINDS.indexOf(p.lastKind) !== -1 ? p.lastKind : 'mcq',
      aiMark: p.aiMark !== false, aiReview: p.aiReview === true,
      // 🎯 v1.232.0: what ✨ AI send makes of a screenshot, and the teacher's standing instruction for it.
      aiSendType: aiSendTypeClean(p.aiSendType), aiSendNote: aiSendNoteClean(p.aiSendNote),
      // 📸 v1.241.0: does ✨ AI send's screenshot go to the class? Off when it shows the answer.
      aiSendShot: p.aiSendShot !== false,
      // 🔒 ✨ v1.228.0: the answer lock, and marks that count by themselves.
      lockSecs: p.lockSecs == null ? LOCK_DEFAULT : cleanLockSecs(p.lockSecs), autoCount: p.autoCount !== false, answerOnly: p.answerOnly === true, keyAuto: p.keyAuto !== false,
      zoomGain: isFinite(Number(p.zoomGain)) ? Math.max(0, Math.min(2, Number(p.zoomGain))) : 1, zoomDuck: p.zoomDuck !== false,
      // 🎙 v1.222.0: who writes out the teacher's speech, from which
      // microphone, how much of it a question is made from, and what kind.
      talkEngine: TALK_ENGINES.indexOf(p.talkEngine) !== -1 ? p.talkEngine : 'auto',
      talkSource: p.talkSource === 'class' || /^[A-Za-z0-9+/=_-]{8,200}$/.test(str(p.talkSource)) ? str(p.talkSource) : 'class',
      talkSpan: TALK.spans.indexOf(Number(p.talkSpan)) !== -1 ? Number(p.talkSpan) : TALK.span,
      talkUse: p.talkUse === 'typed' ? 'typed' : 'talk',
      makeWant: MAKE_WANTS.indexOf(p.makeWant) !== -1 ? p.makeWant : 'any',
      // 🧪 v1.223.0: a demo student window plays the class with its sound OFF
      // unless asked (the teacher's own speakers into their own microphone).
      quiet: p.quiet !== false,
      // 👁 v1.224.0: the teacher's Student view — the card exactly as a
      // child's screen shows it — on unless switched off; phone or tablet width.
      studentView: p.studentView !== false,
      pvSize: PV_SIZES.indexOf(p.pvSize) !== -1 ? p.pvSize : 'phone',
      // 🖥 v1.225.0: how big the teacher's camera is beside a shared worksheet
      // on THIS child's screen (a fraction of the stage's width).
      pipW: cleanPipFrac(p.pipW),
      // 😀 v1.229.0: Zoom's basics. A child's view (speaker / gallery), the
      // devices they chose, push-to-talk.
      view: cleanView(p.view),
      camId: cleanDeviceId(p.camId), micId: cleanDeviceId(p.micId), spkId: cleanDeviceId(p.spkId),
      ptt: p.ptt !== false,
      // 🌐 v1.243.0: the teacher's side panel width (dragged, remembered) and
      // whether the students' videos show in their tiles (names only when off).
      sideW: cleanSideW(p.sideW), tileVideo: p.tileVideo !== false,
      // 👥 v1.249.0: the teacher's Gallery / Speaker view, and the side panel
      // folded away to give the class the whole window.
      tview: cleanTeacherView(p.tview), sideOff: p.sideOff === true };
  }
  // The side panel's width in pixels, or 0 = the stylesheet's own (380).
  var SIDE_W = { min: 260, max: 760 };
  function cleanSideW(v) {
    var n = Math.round(Number(v));
    if (!isFinite(n) || n <= 0) return 0;
    return Math.max(SIDE_W.min, Math.min(SIDE_W.max, n));
  }
  // A drag of the splitter: the side panel grows as the pointer moves LEFT,
  // and never takes more than `share` of the window (the class stays seen).
  function sideDrag(startW, dx, winW, share) {
    var cap = Math.max(SIDE_W.min, Math.floor((Number(winW) || 1000) * (share || 0.6)));
    var w = Math.round((Number(startW) || 380) - (Number(dx) || 0));
    return Math.max(SIDE_W.min, Math.min(Math.min(SIDE_W.max, cap), w));
  }

  /* 🔗 Personal links and PINs (v1.210.0). The server makes and checks the
     codes; these only read their shape and lay the teacher's list out. */
  var PASS_CODE_RE = /^[A-Za-z0-9-]{1,60}_[A-Za-z0-9-]{1,60}\.\d{1,6}\.[A-Za-z0-9_-]{16}$/;
  function cleanPassCode(v) {
    var t = str(v).trim();
    return PASS_CODE_RE.test(t) ? t : '';
  }
  // `?live=<code>` (the personal link) → the code; a bare `?live` → ''.
  function passFromSearch(search) {
    var q = str(search).replace(/^\?/, '');
    var out = '';
    q.split('&').forEach(function (part) {
      var i = part.indexOf('=');
      var k = i < 0 ? part : part.slice(0, i);
      if (k !== 'live' || i < 0) return;
      var v = part.slice(i + 1);
      try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { v = ''; }
      if (!out) out = cleanPassCode(v);
    });
    return out;
  }
  /* 🎟 A trial booking's own live link (v1.219.0): `?live&trial=<BOOKING>.<mac>`,
     made by polymathlc.com.sg/trial for ONE trial lesson. The server checks
     it (functions/live-class.js resolveTrial); this only reads its shape. */
  var TRIAL_CODE_RE = /^[A-Z2-9]{6}\.[A-Za-z0-9_-]{16}$/;
  function cleanTrialCode(v) {
    var t = str(v).trim();
    return TRIAL_CODE_RE.test(t) ? t : '';
  }
  function trialFromSearch(search) {
    var q = str(search).replace(/^\?/, '');
    var out = '';
    q.split('&').forEach(function (part) {
      var i = part.indexOf('=');
      if (i < 0 || part.slice(0, i) !== 'trial' || out) return;
      var v = part.slice(i + 1);
      try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { v = ''; }
      out = cleanTrialCode(v);
    });
    return out;
  }
  function cleanPinInput(v) { return str(v).replace(/\D+/g, '').slice(0, 4); }
  // The personal link for a code, from the class link (`…/anskey/?live`).
  function passLink(classLink, code) {
    var c = cleanPassCode(code);
    if (!c) return '';
    var base = str(classLink).replace(/[?#].*$/, '');
    return base + '?live=' + encodeURIComponent(c);
  }
  // 📖 The same child's Study Buddy link: Study Buddy lives beside Ans Key
  // (…/anskey/ → …/tutor/), and `?pass=` signs the child in as themselves.
  function studyBase(classLink) {
    var base = str(classLink).replace(/[?#].*$/, '');
    if (!/^https?:\/\/[^\/]+/i.test(base)) return '';
    if (!/\/[^\/]*\/?(?:index\.html)?$/.test(base.replace(/^https?:\/\/[^\/]+/i, '') || '/')) return '';
    var host = /^https?:\/\/[^\/]+/i.exec(base)[0];
    var path = base.slice(host.length) || '/';
    path = path.replace(/\/[^\/]*\/?(?:index\.html)?$/, '/tutor/');
    return host + path;
  }
  function studyLink(classLink, code) {
    var c = cleanPassCode(code), base = studyBase(classLink);
    if (!c || !base) return '';
    return base + '?pass=' + encodeURIComponent(c);
  }
  function cleanPassRow(r) {
    r = r && typeof r === 'object' ? r : {};
    return {
      id: str(r.id).slice(0, 130), name: oneLine(r.name, LIMITS.name) || 'Student', level: oneLine(r.level, 12),
      slots: (Array.isArray(r.slots) ? r.slots : []).map(function (x) { return { slot: oneLine(x && x.slot, 40), label: oneLine(x && x.label, 120) }; }).slice(0, 8),
      gen: Math.max(0, Math.floor(Number(r.gen) || 0)), pin: /^\d{4}$/.test(str(r.pin)) ? str(r.pin) : '', code: cleanPassCode(r.code)
    };
  }
  // The rows shown: one lesson slot ('' = everyone), then the typed words.
  function passesShown(rows, slot, query) {
    var list = (rows || []).filter(function (r) { return !slot || r.slots.some(function (x) { return x.slot === slot; }); });
    return filterNames(list, query);
  }
  // Every slot that has a child, in the order the rows came (week order).
  function passSlots(rows) {
    var seen = {}, out = [];
    (rows || []).forEach(function (r) { r.slots.forEach(function (x) { if (x.slot && !seen[x.slot]) { seen[x.slot] = 1; out.push(x); } }); });
    return out;
  }
  // "Copy all": one line per child, ready for a WhatsApp message to parents.
  function passLines(rows, classLink) {
    return (rows || []).map(function (r) {
      var study = studyLink(classLink, r.code);
      var zoom = zoomLink(classLink, r.code);
      return r.name + (r.level ? ' (' + r.level + ')' : '') + ' — ' + passLink(classLink, r.code) + (r.pin ? ' — PIN ' + r.pin : '') +
        (zoom ? ' — from Zoom ' + zoom : '') + (study ? ' — Study Buddy ' + study : '');
    }).join('\n');
  }
  // The QR modules as one SVG path description (four-module quiet zone).
  function qrPath(matrix) {
    var n = matrix && matrix.length || 0, q = 4, d = '';
    for (var r = 0; r < n; r++) {
      var row = matrix[r] || [], c = 0;
      while (c < n) {
        if (!row[c]) { c++; continue; }
        var start = c;
        while (c < n && row[c]) c++;
        d += 'M' + (start + q) + ' ' + (r + q) + 'h' + (c - start) + 'v1h-' + (c - start) + 'z';
      }
    }
    return { size: n + q * 2, d: d };
  }

  /* 📞 Zoom hybrid (v1.212.0). Half the class can be in a Zoom meeting:
     the teacher feeds the Zoom room's sound into the live class as ONE
     extra audio track (so the children here hear the children there), the
     Zoom children answer pop-ups from a phone through their own link, and
     nothing loops back. These helpers decide; the window only wires. */
  var ZOOM = {
    name: 'zoom',                // the track's name: the only one the teacher publishes under it
    bps: 64000,                  // a room of voices at music quality, not the speech preset
    duck: 0.35,                  // how far the Zoom room is turned down while a child here speaks
    duckHoldMs: 600,             // and how long it stays down after they stop (no pumping)
    talkLevel: 0.05,             // the level above which a child here counts as speaking
    meterMs: 120
  };
  // What the browser is asked for. 'display': the Zoom WINDOW (or a tab, or
  // the whole screen with system sound). 'input': a sound input the teacher
  // picks (a loopback cable, or a microphone near the Zoom laptop). Either
  // way the browser's voice processing is OFF — it is built for one voice
  // into one microphone, and on a room of voices it gates and pumps — and
  // `restrictOwnAudio` / `suppressLocalAudioPlayback` keep THIS page's own
  // sound (every child here) out of what is captured. That is the echo guard:
  // without it, a child here hears themselves come back through Zoom.
  function zoomCaptureConstraints(route, deviceId) {
    var plain = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, sampleRate: 48000 };
    if (route === 'input') {
      var a = Object.assign({}, plain);
      var id = oneLine(deviceId, 200);
      if (id) a.deviceId = { exact: id };
      return { audio: a, video: false };
    }
    return {
      video: { displaySurface: 'window', frameRate: { ideal: 1, max: 5 }, width: { max: 640 }, height: { max: 360 } },
      audio: Object.assign({}, plain, { suppressLocalAudioPlayback: true, restrictOwnAudio: true }),
      systemAudio: 'include', windowAudio: 'window', restrictOwnAudio: true,
      selfBrowserSurface: 'exclude', surfaceSwitching: 'include', preferCurrentTab: false, monitorTypeSurfaces: 'include'
    };
  }
  // The Zoom room's gain: full while nobody here speaks, ducked while a child
  // here does (Zoom is ALSO hearing that child through the teacher's share,
  // so a feed at full volume over them is the double-talk Zoom's own echo
  // cancelling turns into chopped sound). `heldUntil` keeps it down a little
  // after they stop.
  function duckGain(talking, nowMs, heldUntil, base) {
    var b = Number(base);
    if (!isFinite(b) || b < 0) b = 1;
    if (b > 2) b = 2;
    var down = !!talking || (Number(heldUntil) || 0) > (Number(nowMs) || 0);
    return Math.round((down ? b * ZOOM.duck : b) * 1000) / 1000;
  }
  // The level of a slice of samples (root mean square, 0..1).
  function rmsLevel(samples) {
    var n = samples && samples.length || 0;
    if (!n) return 0;
    var sum = 0;
    for (var i = 0; i < n; i++) { var v = Number(samples[i]) || 0; sum += v * v; }
    return Math.min(1, Math.sqrt(sum / n));
  }
  // What a chosen sound input probably is, read off its name, and what to
  // say about it. A loopback device carries EVERYTHING the computer plays,
  // this page's own sound included, so it is only safe when only Zoom plays
  // into it; a microphone hears the room and the speakers.
  var LOOPBACK_RE = /stereo mix|what u hear|wave out|blackhole|vb-?audio|vb-?cable|cable output|voicemeeter|loopback|soundflower|zoomaudiodevice|zoom audio/i;
  var MIC_RE = /micro?phone|\bmic\b|headset|airpods|built-?in|internal|webcam|array/i;
  function loopbackHint(label) {
    var t = oneLine(label, 200);
    if (!t) return { kind: 'unknown', note: 'Allow the microphone once to see each input’s name.' };
    if (LOOPBACK_RE.test(t)) return { kind: 'loopback', note: 'A loopback input carries everything the computer plays. Send ONLY Zoom’s speaker to it, never Chrome’s, or the class hears itself come back.' };
    if (MIC_RE.test(t)) return { kind: 'mic', note: 'A microphone hears the room. Wear headphones on the Zoom computer, or the class hears itself through the speakers.' };
    return { kind: 'other', note: 'Check with the meter: talk into Zoom from a phone and watch it move.' };
  }
  // `&zoom` on a personal link: this phone only ANSWERS (the child watches
  // and listens on Zoom), so it takes no camera, no microphone and no video.
  function zoomFromSearch(search) {
    var q = str(search).replace(/^\?/, '');
    return q.split('&').some(function (part) {
      var i = part.indexOf('=');
      var k = i < 0 ? part : part.slice(0, i);
      if (k !== 'zoom') return false;
      var v = i < 0 ? '' : part.slice(i + 1).toLowerCase();
      return v === '' || v === '1' || v === 'yes' || v === 'true' || v === 'on';
    });
  }
  function zoomLink(classLink, code) {
    var l = passLink(classLink, code);
    return l ? l + '&zoom' : '';
  }
  // The setup guide, step by step, for the teacher's computer. Words only;
  // the window writes each with textContent.
  var ZOOM_GUIDE = {
    mac: {
      title: 'On a Mac',
      steps: [
        'Open Zoom and Ans Key side by side. Put headphones on: the speakers would play the class back into your microphone.',
        'In Zoom, press Share Screen, choose the Chrome window with Ans Key in it, and tick “Share sound” at the bottom. The Zoom children now see the worksheet and hear the children here.',
        'In Ans Key, press 📞 Zoom → 🪟 Pick the Zoom window. Choose the zoom.us window and leave “Also share window audio” on. (Chrome needs macOS 14.2 or later for window sound.)',
        'No window sound on your Mac? Install BlackHole 2ch, set Zoom → Settings → Audio → Speaker to BlackHole, and pick “BlackHole 2ch” under 🎚 A sound input. Keep Chrome on your headphones.',
        'Send each Zoom child their 📱 Zoom link from 🔗 Links & PINs. It opens straight to their name and only answers questions: they watch and listen on Zoom.',
        'Test: ask a Zoom child to say hello. The meter moves, and a child here hears them once (not twice).'
      ]
    },
    windows: {
      title: 'On Windows',
      steps: [
        'Open Zoom and Ans Key. Use headphones: the speakers would play the class back into your microphone.',
        'In Zoom, press Share Screen, choose the Chrome window with Ans Key in it, and tick “Share sound”. The Zoom children now see the worksheet and hear the children here.',
        'In Ans Key, press 📞 Zoom → 🪟 Pick the Zoom window, choose “Entire screen” and turn on “Also share system audio”. Chrome leaves Ans Key’s own sound out, so only Zoom is sent.',
        'Or route it: install VB-CABLE, set Zoom → Settings → Audio → Speaker to “CABLE Input”, and pick “CABLE Output” under 🎚 A sound input.',
        'Send each Zoom child their 📱 Zoom link from 🔗 Links & PINs. It opens straight to their name and only answers questions: they watch and listen on Zoom.',
        'Test: ask a Zoom child to say hello. The meter moves, and a child here hears them once (not twice).'
      ]
    }
  };
  // Which guide to open first, from the browser's own platform string.
  function guideFor(platform) {
    return /win/i.test(str(platform)) ? 'windows' : 'mac';
  }
  // Is this remote audio publication the teacher's Zoom feed?
  function isZoomFeed(identity, source, name) {
    return roleOfIdentity(identity) === 'teacher' && source === 'screen_audio' && str(name) === ZOOM.name;
  }

  /* ================================================================
     🧪 DEMO MODE (v1.223.0)
     Zhi Kai, 4 Dec 2026: "a demo mode where i can launch the live lesson and
     also connect as a student at the same time. record in a temporary place
     hidden from all students. students cannot see me going live. a place
     where i can demo without limits."
     - The server (functions/live-class.js, action `demo`, teacher only) keeps
       the demo in its own server-only switch and NEVER writes the public
       mirror, so no child's button glows and nothing says the teacher is live.
     - The teacher's window runs the very same class code with `demoEnvOf`
       swapped in for `env`: that is the ONE place a demo differs. Points,
       parent emails, the progress book, absences, attendance, the door, the
       lesson slot and Links & PINs are all switched off THERE, so no path in
       the window can reach a real child's record by forgetting to ask.
     - Demo students are the teacher's own account in a STUDENT window
       (`create` with `env.demoSeat`): as many as DEMO_HERE_MAX on this page,
       or `?live&demo` in another tab or on the teacher's phone. Each is
       `g:demo-<n>`, kind `demo`, on the server's say-so.
     - Its record and its recording go to `users/{teacher}/liveDemo/{epoch}`
       and `pdf-annotator/lesson-livedemo-<job>`: never a worksheet, never the
       class Recordings, never a student's screen; DEMO_KEEP_DAYS later they
       are deleted (`demoStale`, run when the teacher opens the window).
     ================================================================ */
  var DEMO_STUDENTS_MAX = 30;            // = the server's DEMO_STUDENTS_MAX
  var DEMO_HERE_MAX = 6;                 // demo student windows on ONE page
  var DEMO_KEEP_DAYS = 7;
  var DEMO_LABEL = '🧪 Demo';
  var DEMO_OFF = Object.freeze(['attendance', 'letin', 'passes', 'repass', 'settings', 'roster', 'pass', 'trial', 'study', 'learn']);
  var DEMO_WORDS = Object.freeze({
    points: '🧪 Demo: no points go to the reward register.',
    email: '🧪 Demo mode never emails a parent. Press ✉ Test to send the report to your own inbox.',
    off: '🧪 That is switched off in demo mode.',
    closed: 'The demo is not running. Start it from 🎥 Live class → 🧪 Demo mode.'
  });
  // `?live&demo` (or `&demo=Amy`): this tab joins the running demo as a student.
  function demoFromSearch(search) {
    var q = str(search).replace(/^\?/, '');
    var m = /(?:^|&)demo(?:=([^&]*))?(?:&|$)/.exec(q);
    if (!m) return null;
    var name = '';
    try { name = m[1] ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : ''; } catch (e) { name = ''; }
    return { name: oneLine(name, LIMITS.name) };
  }
  function demoLink(classLink, name) {
    var base = str(classLink);
    if (!base) return '';
    var n = oneLine(name, LIMITS.name);
    return base + (base.indexOf('?') === -1 ? '?' : '&') + 'demo' + (n ? '=' + encodeURIComponent(n) : '');
  }
  function demoSeat(v) { var n = Math.floor(Number(v)); return n >= 1 && n <= DEMO_STUDENTS_MAX ? n : 0; }
  // The lowest seat no demo window here is using. A seat another tab or the
  // phone took simply moves that one over (the same identity joins again).
  // `from` starts the search further up: a second tab or the phone starts
  // above the seats the teacher's own page uses (1…DEMO_HERE_MAX), so the
  // two never take each other's place.
  function demoSeatFree(taken, from) {
    var used = {};
    (Array.isArray(taken) ? taken : []).forEach(function (n) { var k = demoSeat(n); if (k) used[k] = true; });
    var start = demoSeat(from) || 1;
    for (var j = 0; j < DEMO_STUDENTS_MAX; j++) {
      var i = ((start - 1 + j) % DEMO_STUDENTS_MAX) + 1;
      if (!used[i]) return i;
    }
    return 0;
  }
  // Where a demo student opened in ANOTHER tab looks for a seat first.
  function demoAwaySeat(rand) {
    var r = Number(rand);
    if (!(r >= 0 && r < 1)) r = 0;
    return DEMO_HERE_MAX + 1 + Math.floor(r * (DEMO_STUDENTS_MAX - DEMO_HERE_MAX));
  }
  function demoName(name, n) { return oneLine(name, LIMITS.name) || ('Demo student ' + (demoSeat(n) || 1)); }
  function isDemoIdentity(id) { return /^g:demo-\d{1,2}$/.test(str(id)) && !!demoSeat(str(id).slice(7)); }
  // Which demo records are old enough to delete: { epoch, startedAt }[] → epochs.
  function demoStale(rows, nowMs, keepDays) {
    var keep = (Number(keepDays) > 0 ? Number(keepDays) : DEMO_KEEP_DAYS) * 86400000;
    var t = Number(nowMs) || 0;
    return (Array.isArray(rows) ? rows : []).filter(function (r) {
      var at = Number(r && (r.startedAt || r.epoch)) || 0;
      return at > 0 && t - at > keep;
    }).map(function (r) { return Number(r.epoch) || 0; }).filter(function (e) { return e > 0; });
  }
  function demoLeft(startedAt, nowMs, keepDays) {
    var keep = (Number(keepDays) > 0 ? Number(keepDays) : DEMO_KEEP_DAYS) * 86400000;
    var ms = (Number(startedAt) || 0) + keep - (Number(nowMs) || 0);
    if (ms <= 0) return 'deleted soon';
    var days = Math.ceil(ms / 86400000);
    return 'deleted in ' + days + ' day' + (days === 1 ? '' : 's');
  }
  function demoRefuse(words, code) { var e = new Error(words); e.code = code || 'demo_off'; return Promise.reject(e); }
  // THE one place a demo differs from a class: the window's `env`, wrapped.
  // `base.demo` is the glue's demo store { loadSession, saveSession,
  // savePhoto, loadPhoto, recordings, remove, sweep }.
  function demoEnvOf(base) {
    base = base || {};
    var d = base.demo && typeof base.demo === 'object' ? base.demo : {};
    var env = {};
    Object.keys(base).forEach(function (k) { env[k] = base[k]; });
    env.isDemo = true;
    env.call = function (action, body) {
      body = body && typeof body === 'object' ? body : {};
      if (typeof base.call !== 'function') return demoRefuse('The live class is not available here.', 'unavailable');
      if (action === 'open') return base.call('demo', { op: 'open', fresh: body.fresh === true });
      if (action === 'token') return base.call('demo', { op: 'token' });
      if (action === 'close') return base.call('demo', { op: 'close' });
      if (action === 'mute' || action === 'remove' || action === 'readmit' || action === 'allow' || action === 'chat') {
        var b = {};
        Object.keys(body).forEach(function (k) { b[k] = body[k]; });
        b.demo = true;
        return base.call(action, b);
      }
      if (DEMO_OFF.indexOf(action) !== -1) return demoRefuse(DEMO_WORDS.off);
      return base.call(action, body);
    };
    // The demo's own record, kept apart from every real lesson's.
    ['loadSession', 'saveSession', 'savePhoto', 'loadPhoto'].forEach(function (k) { env[k] = typeof d[k] === 'function' ? d[k] : null; });
    env.recordings = null;
    // Nothing reaches a real child: no points, no parent, no progress book.
    env.award = function () { return Promise.resolve({ saved: false, reason: DEMO_WORDS.points }); };
    env.parentEmails = function () { return Promise.resolve([]); };
    env.sendEmail = function (msg) {
      if (msg && msg.test === true && typeof base.sendEmail === 'function') return base.sendEmail(msg);
      return demoRefuse(DEMO_WORDS.email, 'demo_email');
    };
    env.loadProgress = function () { return Promise.resolve({ v: 1, students: {} }); };
    env.saveProgress = function () { return Promise.resolve(); };
    env.loadAbsences = function () { return Promise.resolve({}); };
    // 📒 v1.229.0: a demo files nothing on a child's record and reads none.
    env.loadBooks = function () { return Promise.resolve({}); };
    env.slots = function () { return Promise.resolve([]); };
    env.guessSlot = function () { return ''; };
    // The recording: marked demo, so it is filed in the demo's own place.
    var rec = base.recorder;
    if (rec && typeof rec.start === 'function') {
      env.recorder = {};
      Object.keys(rec).forEach(function (k) { if (typeof rec[k] === 'function') env.recorder[k] = rec[k]; });
      env.recorder.start = function (opts) {
        var o = {};
        Object.keys(opts || {}).forEach(function (k) { o[k] = opts[k]; });
        o.demo = true; o.slot = ''; o.slotLabel = DEMO_LABEL;
        return rec.start(o);
      };
      env.recorder.status = function () { return (typeof rec.status === 'function' ? rec.status() || [] : []).filter(function (j) { return j && j.demo; }); };
    } else {
      env.recorder = null;
    }
    return env;
  }

  /* ================================================================
     💬 A CLASS THAT FEELS LIKE ZOOM (v1.229.0)
     ----------------------------------------------------------------
     Zhi Kai, 7 Dec 2026: "make sure when students join through our browser
     live lessons they have a close to zoom experience. difference is the
     questions we can push to them and the performance tracking."
     The basics a child expects from Zoom, kept in the shape this class
     already has (the teacher's device is the hub):
       • 💬 Chat is v1.228.0's private messages (each child ↔ the teacher,
         and the teacher → everyone), relayed by the teacher's device, never
         child to child. Alt+H opens them.
       • 😀 Reactions (👍 👏 ❤️ 😂 😮 🎉) float up for a few seconds, and the
         Zoom feedback buttons (✅ yes ❌ no 🐢 slower 🐇 faster ☕ away) stay
         on the child's tile until they clear it or the teacher clears them.
       • 🔲 Speaker view (the teacher big) or 🔳 gallery (everyone in tiles).
       • 🗣 Who is talking: a ring on the talking picture and their name.
       • ⚙ Settings: choose the camera, microphone and speaker, test the
         microphone, mirror my video.
       • ⌨ Zoom's own keys: Alt+A mute, Alt+V video, Alt+Y hand, Alt+H chat,
         hold Space to talk while muted.
       • 🔇 "Your teacher muted you" said in words, never a mute that just
         happens.
     ================================================================ */
  var REACTIONS = ['👍', '👏', '❤️', '😂', '😮', '🎉'];
  var REACTION_MS = 6000;
  var STATUSES = ['yes', 'no', 'slow', 'fast', 'away'];
  var STATUS_ICON = { yes: '✅', no: '❌', slow: '🐢', fast: '🐇', away: '☕' };
  var STATUS_WORDS = { yes: 'Yes', no: 'No', slow: 'Go slower', fast: 'Go faster', away: 'Away' };
  var VIEWS = ['speaker', 'gallery'];
  function cleanReaction(e) { return REACTIONS.indexOf(str(e)) !== -1 ? str(e) : ''; }
  function cleanStatus(s) { return STATUSES.indexOf(str(s)) !== -1 ? str(s) : ''; }
  function statusWord(s) { s = cleanStatus(s); return s ? STATUS_ICON[s] + ' ' + STATUS_WORDS[s] : ''; }
  // How many children said each thing (the teacher's "3 ✅ · 1 ❌").
  function statusTally(map) {
    var out = {};
    Object.keys(map || {}).forEach(function (id) { var s = cleanStatus(map[id] && map[id].s); if (s) out[s] = (out[s] || 0) + 1; });
    return STATUSES.filter(function (s) { return out[s]; }).map(function (s) { return { s: s, n: out[s], icon: STATUS_ICON[s], word: STATUS_WORDS[s] }; });
  }
  function cleanView(v) { return VIEWS.indexOf(v) !== -1 ? v : 'speaker'; }
  // The words under the stage: "🗣 Ms Tan is talking" / "🗣 Amy and Ben are talking".
  function talkingWords(names) {
    var list = (names || []).map(function (n) { return oneLine(n, LIMITS.name); }).filter(Boolean);
    if (!list.length) return '';
    if (list.length === 1) return '🗣 ' + list[0] + ' is talking';
    if (list.length === 2) return '🗣 ' + list[0] + ' and ' + list[1] + ' are talking';
    return '🗣 ' + list[0] + ', ' + list[1] + ' and ' + (list.length - 2) + ' more are talking';
  }
  // ⌨ Zoom's own shortcuts. `e` is a plain object (key, code, alt, ctrl,
  // meta, shift, repeat, typing): a key typed into an answer or the chat is
  // the child's words, never a shortcut — except Escape, which the window
  // already handles.
  function keyAction(e) {
    if (!e) return '';
    var code = str(e.code), key = str(e.key);
    if (e.alt && !e.ctrl && !e.meta) {
      if (code === 'KeyA' || /^a$/i.test(key)) return 'mute';
      if (code === 'KeyV' || /^v$/i.test(key)) return 'video';
      if (code === 'KeyY' || /^y$/i.test(key)) return 'hand';
      if (code === 'KeyH' || /^h$/i.test(key)) return 'chat';
      return '';
    }
    if (e.typing) return '';
    if ((code === 'Space' || key === ' ') && !e.ctrl && !e.meta && !e.alt && !e.shift) return 'ptt';
    return '';
  }
  // 🔳 The gallery: who has a tile, teacher first, then everyone by name, me last.
  function galleryOrder(people, teacherId, selfId) {
    var list = (people || []).filter(function (p) { return p && validIdentity(p.identity); });
    var t = list.filter(function (p) { return p.identity === teacherId; });
    var rest = list.filter(function (p) { return p.identity !== teacherId && p.identity !== selfId; })
      .sort(function (a, b) { return oneLine(a.name, 60).localeCompare(oneLine(b.name, 60)); });
    var me = list.filter(function (p) { return p.identity === selfId; });
    return t.concat(rest).concat(me).map(function (p) { return p.identity; });
  }
  // The devices a settings list offers: real ones with a label, the browser
  // default first, never two rows for one device.
  function deviceRows(list, kind) {
    var seen = {}, out = [];
    (Array.isArray(list) ? list : []).forEach(function (d, i) {
      if (!d || (kind && d.kind && d.kind !== kind)) return;
      var id = str(d.deviceId);
      if (!id || seen[id]) return;
      seen[id] = true;
      var label = oneLine(d.label, 80) || (kind === 'audioinput' ? 'Microphone ' : kind === 'videoinput' ? 'Camera ' : 'Speaker ') + (i + 1);
      out.push({ id: id, label: id === 'default' ? label.replace(/^default\s*-\s*/i, '') + ' (default)' : label });
    });
    return out;
  }
  function cleanDeviceId(v) { var s = str(v); return /^[A-Za-z0-9+/=_.:-]{1,200}$/.test(s) ? s : ''; }
  /* 🎚 v1.267.0: the ▾ beside Unmute and Start video, like Zoom's.
     Zhi Kai: "add dropdown arrows next to the live-class Unmute and Start
     Video controls so the teacher can select the sound source and video
     source … allow selection while muted or video is off, and switch the
     active source when on without changing the mute/video state."
     `devMenuPlan` is what the menu says, from the browser's own device list
     (enumerateDevices), the device in use and whether it is on now. */
  function devMenuPlan(kind, list, activeId, on) {
    var mic = kind === 'audioinput';
    var thing = mic ? 'microphone' : 'camera';
    var raw = (Array.isArray(list) ? list : []).filter(function (d) { return d && d.kind === kind; });
    var rows = deviceRows(raw, kind);
    // A browser that has not been allowed this kind hides the names (Chrome)
    // or even the ids (Safari): one row "Microphone 1" with no name.
    var needAccess = raw.length > 0 && !raw.some(function (d) { return oneLine(d.label, 80); });
    var cur = cleanDeviceId(activeId);
    var known = rows.some(function (r) { return r.id === cur; });
    if (!known) cur = rows.length ? (rows.some(function (r) { return r.id === 'default'; }) ? 'default' : (!cur ? rows[0].id : '')) : '';
    return {
      kind: kind,
      title: mic ? 'Choose a microphone' : 'Choose a camera',
      rows: rows.map(function (r) { return { id: r.id, label: r.label, now: r.id === cur }; }),
      needAccess: needAccess,
      empty: raw.length === 0,
      emptyWords: mic ? 'No microphone found. Plug one in and it will show here.' : 'No camera found. Plug one in and it will show here.',
      accessWords: 'Show the ' + thing + ' names',
      accessSub: 'Your browser hides their names until you allow the ' + thing + ' for this site.',
      note: on ? (mic ? 'You stay unmuted: the class hears the new microphone straight away.' : 'Your video stays on: the class sees the new camera straight away.')
        : (mic ? 'You stay muted. The microphone you pick is used when you unmute.' : 'Your video stays off. The camera you pick is used when you start video.')
    };
  }
  // A refused device in words a teacher can act on, mid-lesson.
  function deviceErrorWords(e, kind) {
    var thing = kind === 'audioinput' ? 'microphone' : kind === 'videoinput' ? 'camera' : 'speaker';
    var Thing = thing.charAt(0).toUpperCase() + thing.slice(1);
    var name = str(e && e.name), m = oneLine((e && e.message) || (typeof e === 'string' ? e : ''), 160);
    var both = name + ' ' + m;
    if (/NotAllowed|Security|Permission|denied/i.test(both)) return Thing + ' is blocked for this site. Click the 🔒 beside the web address, allow the ' + thing + ', then try again.';
    if (/NotReadable|TrackStart|could not start|in use|busy/i.test(both)) return 'That ' + thing + ' is busy in another app (Zoom, Teams or another tab). Close it there, or choose another ' + thing + '.';
    if (/NotFound|Overconstrained|not found|DevicesNotFound/i.test(both)) return 'That ' + thing + ' was not found. It may have been unplugged. Choose another ' + thing + '.';
    if (/Abort|timeout/i.test(both)) return 'That ' + thing + ' did not start in time. Try it again, or choose another ' + thing + '.';
    return 'That ' + thing + ' could not be used' + (m ? ' (' + m + ')' : '') + '. Choose another ' + thing + '.';
  }

  /* ================================================================
     📒 EVERY CHILD'S LIVE QUESTIONS AND MISTAKES, ON THEIR OWN RECORD (v1.229.0)
     ----------------------------------------------------------------
     "questions and mistakes are remembered for each student and synced
     with other systems so worksheets and practice can be given."
     The lesson record (users/{teacher}/liveClass/{epoch}) always kept every
     answer, but under the CLASS, keyed by who was in the room that day. Now
     the teacher's device hands the server one row per question per child
     (learnPlan), and the server files them on the child's own record:
       • a /office child (identity r:<family>_<child>) on
         studentProfiles/office-<family>-<child> — the record Study Buddy
         and guest sign-in already use for that child — and on their own
         Google account's record too when they joined signed in with it;
       • a trial or walk-in child (identity g:…) on the account they joined
         with, but only when that account already has a record (a walk-in's
         day record, a trial child's Google account). An anonymous join with
         no record keeps its answers in the lesson record alone.
     The record is `liveBook` (every answer: the question with its key so it
     can be asked again, what the child wrote, the mark and who gave it) and
     `liveMistakes` (the wrong and partly-right ones in the shape of Study
     Buddy's mistake mirror, `tutorMistakes`, so lo-practice.js reads them
     as they are). Rows are keyed `<epoch>-<qid>`: sending them again
     REPLACES them, so a mark the teacher changes after the class follows.
     A mark is the teacher's when they gave one, else Chung GPT's or the
     key's, and says which (`by`) — a generator can trust 'teacher' and
     weigh the rest. A prediction is a guess made before the teaching: it is
     kept but is never a mistake.
     ================================================================ */
  var LEARN = { q: 500, mine: 400, ans: 400, why: 200, rows: 160, mistakes: 80, lessons: 40, batch: 6, everyMs: 120000 };
  function learnMark(m) { return m === true ? 'correct' : m === false ? 'wrong' : m === 'partial' ? 'partial' : ''; }
  // The question as it can be asked again: its words and its key, never its
  // picture (a picture lives with the lesson) and never who it went to.
  function learnQuestion(q) {
    var c = cleanQuestion(q);
    if (!c) return null;
    var out = { kind: c.kind, text: c.text };
    if (c.options) { out.options = c.options.slice(); out.answer = c.answer; }
    if (c.accepted) out.accepted = c.accepted.slice();
    if (c.parts) out.parts = c.parts.slice();
    if (c.keys) out.keys = c.keys.map(function (k) { return Array.isArray(k) ? k.slice() : k; });
    if (c.model) out.model = c.model;
    if (c.kind === 'open') out.photo = c.photo;
    return out;
  }
  function questionWords(q) {
    if (!q) return '';
    if (q.kind === 'cloze') return clozeText(q.parts, (q.parts || []).filter(function (p) { return typeof p === 'number'; }).map(function () { return '____'; }));
    return str(q.text);
  }
  function keyWords(q) {
    if (!q) return '';
    if (q.kind === 'mcq') return q.answer >= 0 && q.options && q.options[q.answer] != null ? letter(q.answer) + '. ' + q.options[q.answer] : '';
    if (q.kind === 'blank') return (q.accepted || [])[0] || '';
    if (q.kind === 'cloze') return q.model || clozeFull(q);
    return q.model || '';
  }
  // One child's rows for one lesson: every question meant for them while
  // they were there (as participation counts them), answered or not.
  function learnRows(session, identity, nowMs) {
    if (!session || !session.people || !session.people[identity]) return [];
    var ep = Number(session.epoch) || 0;
    if (!ep) return [];
    return (session.questions || []).filter(function (q) {
      return askedOf(session, q, identity);
    }).map(function (q) {
      var e = (session.answers[q.id] || {})[identity] || null;
      var conf = confirmedOf(e), prov = provisionalOf(e);
      var m = conf != null ? conf : prov;
      var by = finalSource(e) || markSource(e);
      var ai = e && e.ai ? cleanVerdict(e.ai) : null;
      var row = {
        id: ep + '-' + q.id, ep: ep, qid: q.id, at: Number(q.at) || ep, n: q.n || 0,
        k: q.kind, q: oneLine(questionWords(q), LEARN.q) || (studentImageRef(q) ? '(picture question)' : ''),
        ans: oneLine(keyWords(q), LEARN.ans),
        mine: e ? oneLine(answerText(q, e.v), LEARN.mine) : '',
        ph: !!(e && e.ph),
        m: e ? learnMark(m) : 'none',
        by: by,
        confirmed: conf != null,
        system: ai ? ai.v : '',
        keyMark: learnMark(e && e.auto),
        why: ai ? oneLine(ai.why, LEARN.why) : '',
        comment: oneLine(e && e.comment, 400),
        kq: learnQuestion(q)
      };
      if (studentImageRef(q)) row.img = 1;
      if (q.predict) row.pred = 1;
      if (q.again) row.again = q.again;
      if (e && e.sure) row.sure = e.sure;
      if (e && e.pts) row.pts = e.pts;
      if (e && Number(e.sentAt) && Number(q.at)) {
        var secs = Math.round((Number(e.sentAt) - Number(q.at)) / 1000);
        if (secs >= 0 && secs < 6 * 3600) row.secs = secs;
      }
      if (e && e.out && e.out.n) row.left = e.out.n;
      return row;
    });
  }
  // Is this row a mistake practice should be made from?
  function isMistake(row) {
    return !!row && !row.pred && (row.m === 'wrong' || row.m === 'partial');
  }
  // The whole class's rows, one entry per child the server can file.
  function learnPlan(session, nowMs) {
    if (!session || !session.people || session.demo) return [];
    return Object.keys(session.people).filter(function (id) {
      return validIdentity(id) && roleOfIdentity(id) === 'student' && !isDemoIdentity(id);
    }).map(function (id) {
      var p = cleanPerson(session.people[id]);
      var rows = learnRows(session, id, nowMs);
      var roster = /^r:([A-Za-z0-9-]{1,60}_[A-Za-z0-9-]{1,60})$/.exec(id);
      return { identity: id, name: p.name, kind: p.kind, rosterId: roster ? roster[1] : '', uid: p.uid || '', rows: rows,
        target: roster ? 'roster' : 'account' };
    }).filter(function (x) { return x.rows.length; });
  }
  // A cheap fingerprint of what a sync would send, so nothing unchanged is sent twice.
  function learnPrint(plan) {
    var s = JSON.stringify((plan || []).map(function (x) {
      return [x.identity, x.uid, x.rows];
    }));
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul ? Math.imul(h, 16777619) : (h * 16777619) | 0; }
    return (h >>> 0).toString(36) + ':' + s.length;
  }
  // The plan in batches the server takes in one call.
  function learnBatches(plan, size) {
    var out = [], n = Math.max(1, size || LEARN.batch);
    for (var i = 0; i < (plan || []).length; i += n) out.push(plan.slice(i, i + n));
    return out;
  }
  // A filed row, read back (the server's shape is the same): the one door
  // for anything that reads a child's record.
  function cleanLearnRow(r) {
    if (!r || typeof r !== 'object') return null;
    var id = str(r.id);
    if (!/^\d{1,16}-[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
    var kq = r.kq && typeof r.kq === 'object' ? r.kq : null;
    var out = {
      id: id, ep: Number(r.ep) || 0, qid: str(r.qid).slice(0, 64), at: Number(r.at) || 0, n: Math.max(0, Math.min(999, Math.floor(Number(r.n) || 0))),
      k: KINDS.indexOf(r.k) !== -1 ? r.k : 'open', q: oneLine(r.q, LEARN.q), ans: oneLine(r.ans, LEARN.ans), mine: oneLine(r.mine, LEARN.mine),
      ph: !!r.ph, m: ['correct', 'partial', 'wrong', 'none', ''].indexOf(r.m) !== -1 ? r.m : '',
      by: ['teacher', 'ai', 'key', ''].indexOf(r.by) !== -1 ? r.by : '', why: oneLine(r.why, LEARN.why),
      sub: ['math', 'science'].indexOf(r.sub) !== -1 ? r.sub : '', lvl: oneLine(r.lvl, 12), slot: oneLine(r.slot, 40)
    };
    if (kq) {
      var replay = Object.assign({}, kq, { id: 'k' + out.qid.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60) });
      if (Array.isArray(kq.keys)) replay.keys = kq.keys.map(function (k) { return k && k.words || k; });
      var c = cleanQuestion(replay);
      if (c) out.kq = learnQuestion(c);
    }
    if (r.img) out.img = 1;
    if (r.pred) out.pred = 1;
    if (validId(r.again)) out.again = str(r.again);
    if (cleanSure(r.sure)) out.sure = cleanSure(r.sure);
    if (Number(r.pts) > 0) out.pts = Math.min(10000, Math.floor(Number(r.pts)));
    if (Number(r.secs) >= 0 && r.secs != null && r.secs !== '') out.secs = Math.min(21600, Math.floor(Number(r.secs)));
    if (Number(r.left) > 0) out.left = Math.min(999, Math.floor(Number(r.left)));
    return out;
  }
  function bookRows(profile) {
    var b = profile && profile.liveBook;
    return (b && Array.isArray(b.rows) ? b.rows : []).map(cleanLearnRow).filter(Boolean)
      .sort(function (a, c) { return (c.at - a.at) || (c.id < a.id ? -1 : 1); });
  }
  // 🔁 Earlier mistakes of the children in the room, one entry per question
  // (the same question missed by three children is ONE thing to ask again),
  // most children first, then the newest. This lesson's own rows are left
  // out: they are on the board already.
  function revisitList(books, epoch, max) {
    var by = {};
    Object.keys(books || {}).forEach(function (identity) {
      var b = books[identity] || {};
      (Array.isArray(b.rows) ? b.rows : []).map(cleanLearnRow).filter(Boolean).forEach(function (r) {
        if (!isMistake(r) || r.ep === Number(epoch) || !r.kq) return;
        if (!r.kq.text && r.kq.kind !== 'cloze') return;   // a picture-only question cannot be asked again without its picture
        var g = by[r.id] || (by[r.id] = { id: r.id, ep: r.ep, qid: r.qid, img: r.img, q: r.q, ans: r.ans, k: r.k, kq: r.kq, at: r.at, who: [], names: [] });
        if (g.who.indexOf(identity) === -1) { g.who.push(identity); g.names.push(oneLine(b.name, LIMITS.name) || 'Student'); }
      });
    });
    return Object.keys(by).map(function (k) { return by[k]; })
      .sort(function (a, b) { return (b.who.length - a.who.length) || (b.at - a.at); })
      .slice(0, max || 12);
  }
  // A question to push again from a book row (a fresh id, `from: 'book'`).
  function revisitCompose(item, id, to) {
    if (!item || !item.kq) return null;
    var q = Object.assign({}, item.kq, { id: id, at: 0, to: Array.isArray(to) && to.length ? to : 'all', from: 'book' });
    return cleanQuestion(q);
  }
  // A filed row as a row of Study Buddy's mistake mirror (lo-practice's `fromMirror`).
  function mirrorOf(row, meta) {
    meta = meta || {};
    return {
      id: 'live-' + row.id, q: row.q, n: row.n ? String(row.n) : '', doc: oneLine(meta.doc || 'Live lesson', 80),
      ans: row.ans, mine: row.mine || (row.ph ? '(a photo of the working)' : ''), v: row.m === 'partial' ? 'partial' : 'wrong',
      mk: '', lo: '', top: '', sub: row.sub || meta.sub || '', at: row.at, done: false, src: 'live', by: row.by, kind: row.k
    };
  }
  // Which studentProfiles documents hold a child's book: the /office record
  // (`office-<family>-<child>`, the same id the server's studyUid makes) and
  // the account they joined with, when there is one. A trial's own uid has no
  // record worth reading, so it is asked only when it is not a demo seat.
  function officeUidOf(rosterId) {
    var m = /^([A-Za-z0-9-]{1,60})_([A-Za-z0-9-]{1,60})$/.exec(str(rosterId));
    return m ? 'office-' + m[1] + '-' + m[2] : '';
  }
  function bookDocIds(w) {
    var out = [];
    if (!w) return out;
    var o = officeUidOf(w.rosterId);
    if (o) out.push(o);
    var u = str(w.uid);
    if (/^[A-Za-z0-9_-]{6,128}$/.test(u) && out.indexOf(u) === -1) out.push(u);
    return out;
  }
  // The rows of every record a child has, as ONE book: the same row filed on
  // both records is one row (the newest copy wins).
  function booksMerge(name, profiles) {
    var by = {};
    (profiles || []).forEach(function (p) {
      bookRows(p).forEach(function (r) { var o = by[r.id]; if (!o || r.at >= o.at) by[r.id] = r; });
    });
    var rows = Object.keys(by).map(function (k) { return by[k]; })
      .sort(function (a, c) { return (c.at - a.at) || (c.id < a.id ? -1 : 1); });
    return { name: oneLine(name, LIMITS.name), rows: rows };
  }
  // How a child did across the lessons in their book (the teacher's window).
  function bookSummary(rows) {
    var out = { lessons: 0, asked: 0, answered: 0, right: 0, partial: 0, wrong: 0, none: 0, mistakes: 0, provisional: 0 };
    var eps = {};
    (rows || []).forEach(function (r) {
      eps[r.ep] = true; out.asked++;
      if (r.m === 'none') out.none++; else out.answered++;
      if (r.m === 'correct') out.right++;
      if (r.m === 'partial') out.partial++;
      if (r.m === 'wrong') out.wrong++;
      if (isMistake(r)) { out.mistakes++; if (r.by !== 'teacher') out.provisional++; }
    });
    out.lessons = Object.keys(eps).length;
    return out;
  }

  /* 📅 THE NEAREST LESSON (v1.257.0, Zhi Kai: "I want /live to always be
     updated to the nearest upcoming lesson so students can always join").
     The timetable is office-core's (functions/live-class.js WEEKDAY_TIMES /
     SATURDAY_TIMES): weekdays 3pm, 5pm, 7pm; Saturday 9am, 11am, 1pm; each
     1 h 45 min. All clocks here are Singapore's, whatever the device says. */
  var SG_MS = 8 * 3600000, DAY_MS_LC = 86400000, LESSON_LEN_MIN = 105;
  var LESSON_STARTS = { MON: [900, 1020, 1140], TUE: [900, 1020, 1140], WED: [900, 1020, 1140], THU: [900, 1020, 1140], FRI: [900, 1020, 1140], SAT: [540, 660, 780] };
  var DAY_ORDER = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  var DAY_SHORT = { SUN: 'Sun', MON: 'Mon', TUE: 'Tue', WED: 'Wed', THU: 'Thu', FRI: 'Fri', SAT: 'Sat' };
  var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function sgParts(ms) {
    var d = new Date(Number(ms) + SG_MS);
    return { day: DAY_ORDER[d.getUTCDay()], dayIndex: d.getUTCDay(), minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
      date: d.getUTCDate(), month: d.getUTCMonth(), midnight: Number(ms) - ((((Number(ms) + SG_MS) % DAY_MS_LC) + DAY_MS_LC) % DAY_MS_LC) };
  }
  // 'WED-2' → its start in minutes ('' slot or another shape → -1).
  function slotStartMin(id) {
    var m = /^([A-Z]{3})-([1-3])$/.exec(String(id || ''));
    var starts = m && LESSON_STARTS[m[1]];
    return starts ? starts[Number(m[2]) - 1] : -1;
  }
  // When the lesson `id` is next on, from `nowMs`: the one running now (until
  // its end) counts, otherwise the next one, up to a week ahead.
  function slotNextStart(id, nowMs) {
    var start = slotStartMin(id);
    if (start < 0) return null;
    var code = String(id).slice(0, 3), c = sgParts(nowMs);
    for (var ahead = 0; ahead <= 7; ahead++) {
      if (DAY_ORDER[(c.dayIndex + ahead) % 7] !== code) continue;
      if (ahead === 0 && c.minutes > start + LESSON_LEN_MIN) continue;
      return c.midnight + ahead * DAY_MS_LC + start * 60000;
    }
    return null;
  }
  // The teacher's lesson list's starting pick: the lesson on now (the page's
  // own guess, when it is on the list), else the nearest lesson on the list,
  // running or still to come. Never the list's first entry by accident (that
  // was how Monday's lesson got opened on a Wednesday).
  function defaultSlot(ids, guess, nowMs) {
    var list = (Array.isArray(ids) ? ids : []).map(function (s) { return typeof s === 'string' ? s : s && s.slot; }).filter(Boolean);
    if (guess && list.indexOf(guess) >= 0) return guess;
    var best = '', bestAt = Infinity;
    list.forEach(function (id) {
      var at = slotNextStart(id, nowMs);
      if (at !== null && at < bestAt) { best = id; bestAt = at; }
    });
    return best || list[0] || '';
  }
  // "today at 4:00pm" / "tomorrow at 8:00am" / "Fri 18 Dec at 8:00am" (Singapore).
  function sgClockWords(minutes) {
    var h = Math.floor(minutes / 60), m = minutes % 60;
    return ((h % 12) || 12) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? 'am' : 'pm');
  }
  function whenWords(atMs, nowMs) {
    var a = sgParts(atMs), n = sgParts(nowMs);
    var days = Math.round((a.midnight - n.midnight) / DAY_MS_LC);
    var day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : DAY_SHORT[a.day] + ' ' + a.date + ' ' + MONTHS_SHORT[a.month];
    return day + ' at ' + sgClockWords(a.minutes);
  }
  // The waiting screen's count down line.
  function openingWords(leftMs, opensAtMs, nowMs) {
    var left = Number(leftMs);
    if (!(left > 0)) return 'Opening now';
    if (left < 120000) return 'Opening in ' + Math.ceil(left / 1000) + ' s';
    var mins = Math.ceil(left / 60000);
    if (mins < 120) return 'Opening in ' + mins + ' min';
    return 'Opening ' + whenWords(opensAtMs, nowMs);
  }

  /* ---------- 🔎 Find my name: pick it or type it (v1.262.0) ----------
     Zhi Kai: "When students join the live class, they can type their name or
     choose their name first. If they can't find their name, they type their
     name. Our system should be able to match it to the correct student with
     some flexibility. Use automatic fuzzy matching."
     nameScore(typed, name) is 0..1: spelling slips ("Ethen" → Ethan), order
     ("Tan Amy"), spacing ("ZhiQiang" / "Zhi Qiang"), case and accents, a
     first name alone, a surname cut short ("Amy T") and common English
     nicknames ("Bob" → Robert). rankNames picks the ONE clear best match
     (NAME_AUTO, and NAME_GAP ahead of the next) and otherwise lists the near
     ones for the child to tap — two Ethan Lims are never guessed between. */
  var NAME_AUTO = 0.9;          // a typed name this close joins as that child (shown first)
  var NAME_AUTO_STRICT = 0.97;  // the account's own name, filled in for them, must be nearer still
  var NAME_GAP = 0.06;          // …and this far ahead of the next name
  var NAME_SHOW = 0.72;         // nearer than this is listed as "Is this you?"
  var NAME_ROWS = 6;
  var NAME_NICKS = {
    bob: ['robert'], bobby: ['robert'], rob: ['robert'], robbie: ['robert'], bill: ['william'], billy: ['william'], will: ['william'],
    liam: ['william'], liz: ['elizabeth'], lizzie: ['elizabeth'], beth: ['elizabeth'], betty: ['elizabeth'], kate: ['katherine', 'catherine', 'kathryn'],
    katie: ['katherine', 'catherine', 'kathryn'], kat: ['katherine', 'catherine'], cathy: ['catherine'], kathy: ['katherine'],
    abby: ['abigail'], abbie: ['abigail'], mike: ['michael'], mikey: ['michael'], micky: ['michael'], nick: ['nicholas', 'nicole'], nicky: ['nicholas', 'nicole'],
    zack: ['zachary'], zach: ['zachary'], zac: ['zachary'], jim: ['james'], jimmy: ['james'], jamie: ['james'], tony: ['anthony'], jenny: ['jennifer'],
    jen: ['jennifer'], becky: ['rebecca'], becca: ['rebecca'], maddie: ['madeline', 'madison', 'madeleine'], maddy: ['madeline', 'madison', 'madeleine'],
    ally: ['allison', 'alyssa'], ellie: ['eleanor', 'elena', 'elizabeth'], izzy: ['isabel', 'isabella', 'isabelle'], bella: ['isabella', 'isabelle'],
    issy: ['isabel', 'isabella'], gabby: ['gabriel', 'gabriella', 'gabrielle'], teddy: ['edward', 'theodore'], ed: ['edward'], eddie: ['edward'],
    ted: ['edward', 'theodore'], theo: ['theodore'], freddie: ['frederick'], fred: ['frederick'], harry: ['henry', 'harold'], hank: ['henry'],
    jack: ['john', 'jackson'], johnny: ['john', 'jonathan'], jon: ['jonathan', 'john'], dave: ['david'], davy: ['david'], dan: ['daniel'], danny: ['daniel'],
    sam: ['samuel', 'samantha'], sammy: ['samuel', 'samantha'], josh: ['joshua'], ben: ['benjamin'], benny: ['benjamin'], alex: ['alexander', 'alexandra', 'alexis'],
    xander: ['alexander'], lexi: ['alexis', 'alexandra'], andy: ['andrew'], drew: ['andrew'], greg: ['gregory'], matt: ['matthew'], matty: ['matthew'],
    tim: ['timothy'], timmy: ['timothy'], tom: ['thomas'], tommy: ['thomas'], vicky: ['victoria'], tori: ['victoria'], chris: ['christopher', 'christian', 'christine', 'christina'],
    steph: ['stephanie'], steve: ['steven', 'stephen'], sophie: ['sophia'], nate: ['nathan', 'nathaniel'], manny: ['emmanuel'], meg: ['megan', 'margaret'],
    peggy: ['margaret'], maggie: ['margaret'], rich: ['richard'], rick: ['richard'], ricky: ['richard'], dick: ['richard'], sue: ['susan'], suzy: ['susan'],
    joe: ['joseph'], joey: ['joseph'], jo: ['joanne', 'joanna'], jojo: ['joanne', 'joanna'], pat: ['patrick', 'patricia'], penny: ['penelope']
  };
  function nameTokens(v) {
    var s = str(v).toLowerCase();
    try { s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* an old browser: as typed */ }
    s = s.replace(/[^a-z0-9\u00c0-\u024f\u3400-\u9fff]+/g, ' ').trim();
    return s ? s.split(' ').slice(0, 8) : [];
  }
  // Jaro-Winkler: names that start the same and slip a letter or two stay close.
  function jaroWinkler(a, b) {
    if (a === b) return 1;
    var la = a.length, lb = b.length;
    if (!la || !lb) return 0;
    var win = Math.max(0, Math.floor(Math.max(la, lb) / 2) - 1);
    var am = [], bm = [], m = 0, i, j;
    for (i = 0; i < la; i++) {
      for (j = Math.max(0, i - win); j < Math.min(lb, i + win + 1); j++) {
        if (bm[j] || a.charAt(i) !== b.charAt(j)) continue;
        am[i] = bm[j] = true; m++; break;
      }
    }
    if (!m) return 0;
    var t = 0, k = 0;
    for (i = 0; i < la; i++) {
      if (!am[i]) continue;
      while (!bm[k]) k++;
      if (a.charAt(i) !== b.charAt(k)) t++;
      k++;
    }
    var jaro = (m / la + m / lb + (m - t / 2) / m) / 3;
    var p = 0;
    while (p < 4 && p < la && p < lb && a.charAt(p) === b.charAt(p)) p++;
    return jaro + p * 0.1 * (1 - jaro);
  }
  // Every letter of `a`, in order, inside `b`, starting with the same one ("tn" → tan).
  function inOrder(a, b) {
    if (!a || a.charAt(0) !== b.charAt(0)) return false;
    var k = 0;
    for (var i = 0; i < b.length && k < a.length; i++) if (b.charAt(i) === a.charAt(k)) k++;
    return k === a.length;
  }
  // How close one typed word is to one word of a name.
  function wordScore(t, r) {
    if (!t || !r) return 0;
    if (t === r) return 1;
    if ((NAME_NICKS[t] || []).indexOf(r) >= 0 || (NAME_NICKS[r] || []).indexOf(t) >= 0) return 0.95;
    if (r.indexOf(t) === 0) return t.length >= 3 ? 0.94 : t.length === 2 ? 0.86 : 0.76;   // "Amy T", "Jon" for Jonathan
    var jw = t.length >= 2 ? jaroWinkler(t, r) : 0;
    if (t.length >= 2 && t.length < r.length && inOrder(t, r)) jw = Math.max(jw, 0.85);
    return jw;
  }
  // The typed words against the name's words, each word of the name used once.
  function alignScore(tt, rt) {
    var used = [], got = 0, weight = 0, hit = 0;
    var order = tt.map(function (t, i) { return i; }).sort(function (a, b) { return tt[b].length - tt[a].length; });
    order.forEach(function (i) {
      var t = tt[i], best = 0, at = -1;
      rt.forEach(function (r, j) {
        if (used[j]) return;
        // An initial after a name ("Amy T") is a surname cut short.
        var s = t.length === 1 && tt.length > 1 && r.charAt(0) === t ? 0.92 : wordScore(t, r);
        if (s > best) { best = s; at = j; }
      });
      if (at >= 0 && best >= 0.85) { used[at] = true; hit++; }
      var w = Math.max(2, t.length);
      got += best * w; weight += w;
    });
    var cover = weight ? got / weight : 0;
    return cover * 0.9 + (rt.length ? hit / rt.length : 0) * 0.1;
  }
  function nameScore(typed, name) {
    var tt = nameTokens(typed), rt = nameTokens(name);
    if (!tt.length || !rt.length) return 0;
    var ct = tt.join(''), cr = rt.join('');
    if (ct === cr) return 1;   // case, spaces, accents, dots
    var best = alignScore(tt, rt);
    // Words run together or split differently ("ZhiQiang" / "Zhi Qiang"):
    // the name's neighbouring words joined count as one word too.
    var joined = [];
    for (var i = 0; i < rt.length - 1; i++) joined.push(rt[i] + rt[i + 1]);
    if (joined.length) {
      var alt = rt.concat(joined);
      best = Math.max(best, Math.min(alignScore(tt, alt), 0.99) - 0.01);
    }
    if (tt.length > 1) best = Math.max(best, alignScore([ct], rt.concat(joined)) - 0.03);
    if (ct.length >= 4) best = Math.max(best, jaroWinkler(ct, cr) * 0.95);
    return Math.max(0, Math.min(1, Math.round(best * 1000) / 1000));
  }
  /* people: [{id, name, label?, mine?}] (mine = this lesson's own class).
     → { rows: the near names, nearest first (each with .score); best: the one
     clear match or null; exact: a name typed exactly as it is on the list }. */
  function rankNames(typed, people, opts) {
    var o = opts || {};
    var letters = nameTokens(typed).join('');
    if (letters.length < 2) return { rows: [], best: null, exact: false };
    var auto = o.strict ? NAME_AUTO_STRICT : NAME_AUTO;
    var rows = [];
    (Array.isArray(people) ? people : []).forEach(function (p) {
      if (!p || !p.id || !p.name) return;
      var s = Math.max(nameScore(typed, p.name), p.label && p.label !== p.name ? nameScore(typed, p.label) : 0);
      if (s < NAME_SHOW) return;
      var row = {};
      for (var k in p) if (Object.prototype.hasOwnProperty.call(p, k)) row[k] = p[k];
      row.score = s;
      rows.push(row);
    });
    // Nearest first; on a tie this lesson's own class, then A to Z.
    rows.sort(function (a, b) {
      return (b.score + (b.mine ? 0.01 : 0)) - (a.score + (a.mine ? 0.01 : 0)) || str(a.name).localeCompare(str(b.name));
    });
    rows = rows.slice(0, o.max || NAME_ROWS);
    var top = rows[0], next = rows[1];
    var best = top && top.score >= auto && (!next || top.score - next.score >= NAME_GAP) ? top : null;
    return { rows: rows, best: best, exact: !!(top && top.score === 1) };
  }
  // The "Who are you?" lists as one list: this lesson's class, then the rest (make-up).
  function rosterPeople(lists) {
    var l = lists || {}, out = [], seen = {};
    (Array.isArray(l.students) ? l.students : []).forEach(function (s) {
      if (!s || !s.id || seen[s.id]) return;
      seen[s.id] = true;
      out.push({ id: s.id, name: oneLine(s.name, LIMITS.name), label: oneLine(s.label || s.name, 80), level: oneLine(s.level, 12), mine: true, kind: 'roster', where: '' });
    });
    (Array.isArray(l.others) ? l.others : []).forEach(function (g) {
      (g && Array.isArray(g.students) ? g.students : []).forEach(function (s) {
        if (!s || !s.id || seen[s.id]) return;
        seen[s.id] = true;
        out.push({ id: s.id, name: oneLine(s.name, LIMITS.name), label: oneLine(s.label || s.name, 80), level: oneLine(s.level, 12), mine: false, kind: 'makeup', where: oneLine(g.label, 40) });
      });
    });
    return out;
  }

  // 🔎 v1.266.3: why LiveKit refused the video connection, in words.
  function validateUrl(url, token) {
    var u = String(url || '').trim();
    if (!/^(wss?|https?):\/\//i.test(u) || !token) return '';
    u = u.replace(/^ws:/i, 'http:').replace(/^wss:/i, 'https:').replace(/\/+$/, '');
    return u + '/rtc/validate?access_token=' + encodeURIComponent(token);
  }
  function livekitWhy(status, body) {
    var b = String(body || '').replace(/\s+/g, ' ').trim().slice(0, 140);
    var said = b ? ' LiveKit said: "' + b + '".' : '';
    if (/quota|limit|exceed|minutes|billing|plan|suspend|disabled|payment/i.test(b) || status === 402 || status === 429)
      return 'LiveKit Cloud is refusing new joins, most likely because this month\'s free minutes are used up. Open cloud.livekit.io → your project → Billing to upgrade the plan.' + said;
    if (status === 401 || status === 403)
      return 'LiveKit refused the class keys. Open 🎥 Live class → ⚙ Keys and paste the URL, API key and secret from cloud.livekit.io again.' + said;
    if (status === 404)
      return 'LiveKit could not find this project. Check the URL in 🎥 Live class → ⚙ Keys.' + said;
    if (status >= 500)
      return 'LiveKit Cloud is having trouble right now (status ' + status + '). Wait a minute and try again, or use Zoom for now.' + said;
    if (status === 0)
      return 'This device cannot reach LiveKit Cloud at all. The wifi or a firewall here may block it; try a phone hotspot.';
    if (status >= 200 && status < 300)
      return 'LiveKit accepts the keys and the class, but refused the live connection itself. Either this month\'s LiveKit minutes are used up (check cloud.livekit.io → your project → Billing) or the network here blocks it (try a phone hotspot).';
    return '';
  }

  var pure = {
    validateUrl: validateUrl, livekitWhy: livekitWhy,
    NAME_AUTO: NAME_AUTO, NAME_AUTO_STRICT: NAME_AUTO_STRICT, NAME_GAP: NAME_GAP, NAME_SHOW: NAME_SHOW, nameTokens: nameTokens, jaroWinkler: jaroWinkler, wordScore: wordScore, nameScore: nameScore, rankNames: rankNames, rosterPeople: rosterPeople,
    DAY_ORDER: DAY_ORDER, slotStartMin: slotStartMin, slotNextStart: slotNextStart, defaultSlot: defaultSlot, whenWords: whenWords, openingWords: openingWords,
    VERSION: VERSION, TOPIC: TOPIC, OPTION_LONG_CHARS: OPTION_LONG_CHARS, optionsLong: optionsLong, KINDS: KINDS, KIND_LABEL: KIND_LABEL, LIMITS: LIMITS,
    questionMatches: questionMatches,
    cleanQuestion: cleanQuestion, questionForStudent: questionForStudent, meantFor: meantFor,
    cleanAnswer: cleanAnswer, normAnswer: normAnswer, numberOf: numberOf, blankMatches: blankMatches,
    autoMark: autoMark, answerText: answerText,
    cleanCloze: cleanCloze, clozeText: clozeText, clozeFull: clozeFull, clozeTokens: clozeTokens, clozeFrom: clozeFrom, pickKeywords: pickKeywords,
    clozeAuto: clozeAuto, gapCount: gapCount, cleanKeyItems: cleanKeyItems, keyItemCompose: keyItemCompose, letter: letter, validImage: validImage,
    encode: encode, decode: decode, chunkImage: chunkImage, makeAssembler: makeAssembler,
    outboxAdd: outboxAdd, outboxAck: outboxAck, outboxDue: outboxDue,
    previewPick: previewPick, previewStep: previewStep, previewShape: previewShape, previewStatus: previewStatus, previewMarkWord: previewMarkWord,
    PV_SIZES: PV_SIZES, PV_WIDTH: PV_WIDTH,
    STUDENT_WIN: STUDENT_WIN, STUDENT_WIN_KEY: STUDENT_WIN_KEY, studentWinBox: studentWinBox,
    PIP: PIP, cleanPipFrac: cleanPipFrac, pipWidth: pipWidth, pipDragFrac: pipDragFrac, pipStep: pipStep,
    emptySession: emptySession, cleanPerson: cleanPerson, personJoined: personJoined, personLeft: personLeft, minutesPresent: minutesPresent,
    recordAnswer: recordAnswer, markOf: markOf, questionStats: questionStats, roster: roster,
    VERDICTS: VERDICTS, cleanMark: cleanMark, markWord: markWord, cleanVerdict: cleanVerdict, cleanVerdicts: cleanVerdicts,
    provisionalOf: provisionalOf, confirmedOf: confirmedOf, markSource: markSource, needsAiMark: needsAiMark,
    confirmPlan: confirmPlan, tallyOf: tallyOf,
    LOCK_CHOICES: LOCK_CHOICES, LOCK_DEFAULT: LOCK_DEFAULT, LOCK_GRACE_MS: LOCK_GRACE_MS, cleanLockSecs: cleanLockSecs, lockMsOf: lockMsOf,
    studentLockLeft: studentLockLeft, studentLocked: studentLocked, lockUntilFor: lockUntilFor, lockWords: lockWords, editLocked: editLocked,
    entryFinal: entryFinal, entryFinalIn: entryFinalIn, autoCountPlan: autoCountPlan, aiStillComing: aiStillComing, markByWords: markByWords,
    CHAT: CHAT, CHAT_ALL: CHAT_ALL, cleanChatLine: cleanChatLine, cleanChat: cleanChat, chatAdd: chatAdd, chatFor: chatFor, chatUnread: chatUnread,
    QUICK_MSGS: QUICK_MSGS, linkParts: linkParts, linkHref: linkHref, hasLink: hasLink, msgDestinations: msgDestinations, hearsFrom: hearsFrom,
    CHAT_RULES: CHAT_RULES, cleanChatRules: cleanChatRules, peersOpen: peersOpen, chatRulesChange: chatRulesChange, chatRuleWords: chatRuleWords, quickMsgPlace: quickMsgPlace, msgPillWords: msgPillWords,
    permAllowedHere: permAllowedHere, choosersOf: choosersOf, questionFromAi: questionFromAi,
    AI_SEND_TYPES: AI_SEND_TYPES, AI_SEND_LABEL: AI_SEND_LABEL, aiSendTypeClean: aiSendTypeClean, aiSendNoteClean: aiSendNoteClean, aiSendAsk: aiSendAsk, AI_SEND_PRESETS: AI_SEND_PRESETS, aiSendNoteHas: aiSendNoteHas, aiSendNoteAdd: aiSendNoteAdd, aiSendNoteDrop: aiSendNoteDrop,
    privateImageRefs: privateImageRefs, studentImageRef: studentImageRef, aiSendSummary: aiSendSummary, QUICK_ASK_WORDS: QUICK_ASK_WORDS, quickAskWhy: quickAskWhy, quickAskTitle: quickAskTitle, quickAskView: quickAskView, tfIndex: tfIndex, designedQuestion: designedQuestion, aiSendWaits: aiSendWaits,
    aiSendChanges: aiSendChanges, regenOf: regenOf, finalAnswers: finalAnswers, finalOf: finalOf, markKeyOf: markKeyOf, sentKeyWords: sentKeyWords,
    FIG: FIG, figureBox: figureBox, figureBoxes: figureBoxes, figurePlan: figurePlan, figureMode: figureMode, textBlocks: textBlocks, joinView: joinView,
    focusFor: focusFor, focusLeaveWords: focusLeaveWords, focusView: focusView,
    feedbackParts: feedbackParts, feedbackDetail: feedbackDetail, feedbackPrompt: feedbackPrompt, feedbackPictures: feedbackPictures,
    participation: participation, participationLine: participationLine, reportText: reportText, reportHtml: reportHtml,
    personFocus: personFocus, presentMs: presentMs, performance: performance, levelWord: levelWord, sgClock: sgClock, sgDay: sgDay, secondsWords: secondsWords,
    officeUidOf: officeUidOf, bookDocIds: bookDocIds, booksMerge: booksMerge,
    perfSummary: perfSummary, cleanSummary: cleanSummary, progressMerge: progressMerge, historyFor: historyFor, historyLines: historyLines, trendOf: trendOf,
    historyWithAbsences: historyWithAbsences, attJoinedMap: attJoinedMap, attPending: attPending, namesWords: namesWords, attStatus: attStatus,
    reportCardHtml: reportCardHtml, FOCUS_PREFIX: FOCUS_PREFIX, PROGRESS_KEEP: PROGRESS_KEEP,
    LEAVE_MIN_MS: LEAVE_MIN_MS, cleanLeaves: cleanLeaves, personLeave: personLeave, isAwayNow: isAwayNow, cleanOut: cleanOut, outForAnswer: outForAnswer, outWords: outWords, leaveSummary: leaveSummary,
    gridFor: gridFor, clampBox: clampBox, qualityWord: qualityWord, publishPlan: publishPlan, minuteMB: minuteMB, SCREEN: SCREEN, wantTrack: wantTrack,
    cleanSideW: cleanSideW, sideDrag: sideDrag, SIDE_W: SIDE_W,
    // 🪟 v1.249.0: the window that moves, resizes and folds; the teacher's views.
    WIN_VIEWS: WIN_VIEWS, WIN_VIEW_INFO: WIN_VIEW_INFO, WIN_BAR_H: WIN_BAR_H, WIN_SNAP: WIN_SNAP, WIN_EDGES: WIN_EDGES, WIN_MIN: WIN_MIN,
    cleanWinView: cleanWinView, winMin: winMin, winEdgesFor: winEdgesFor, winDefaultBox: winDefaultBox, moveWinBox: moveWinBox,
    resizeWinBox: resizeWinBox, winKeyStep: winKeyStep, winGripWords: winGripWords,
    TEACHER_VIEWS: TEACHER_VIEWS, cleanTeacherView: cleanTeacherView, spotlightPick: spotlightPick,
    micCtlWords: micCtlWords, camCtlWords: camCtlWords,
    shareConstraints: shareConstraints, windowShareConstraints: windowShareConstraints, shareWords: shareWords, surfaceWords: surfaceWords, SHARE_SURFACES: SHARE_SURFACES, cleanShareSurface: cleanShareSurface, shareNowKey: shareNowKey, shareChoices: shareChoices, shareMenuPlace: shareMenuPlace, shareRefusedBySystem: shareRefusedBySystem, isMacPlatform: isMacPlatform, WEB: WEB, WINDOW_SHARE: WINDOW_SHARE,
    filterNames: filterNames, cleanPrefs: cleanPrefs,
    cleanTrialCode: cleanTrialCode, trialFromSearch: trialFromSearch,
    cleanPassCode: cleanPassCode, passFromSearch: passFromSearch, cleanPinInput: cleanPinInput, passLink: passLink, studyLink: studyLink, studyBase: studyBase,
    ZOOM: ZOOM, zoomCaptureConstraints: zoomCaptureConstraints, duckGain: duckGain, rmsLevel: rmsLevel, loopbackHint: loopbackHint,
    zoomFromSearch: zoomFromSearch, zoomLink: zoomLink, ZOOM_GUIDE: ZOOM_GUIDE, guideFor: guideFor, isZoomFeed: isZoomFeed,
    cleanPassRow: cleanPassRow, passesShown: passesShown, passSlots: passSlots, passLines: passLines, qrPath: qrPath, PASS_KEY: PASS_KEY, roleOfIdentity: roleOfIdentity, validIdentity: validIdentity,
    randomId: randomId, fmtDate: fmtDate, oneLine: oneLine,
    TALK: TALK, cleanTalkText: cleanTalkText, cleanTalkSeg: cleanTalkSeg, cleanTalk: cleanTalk, talkAdd: talkAdd, talkWindow: talkWindow, talkClock: talkClock,
    chunkStart: chunkStart, chunkStep: chunkStep, TALK_ENGINES: TALK_ENGINES, talkEngineFor: talkEngineFor,
    MAKE_WANTS: MAKE_WANTS, MAKE_LABEL: MAKE_LABEL, wantsPredict: wantsPredict, makeAsk: makeAsk, madeQuestion: madeQuestion,
    SURE: SURE, cleanSure: cleanSure, sureWord: sureWord, sureTally: sureTally, againCompose: againCompose, answerRight: answerRight,
    mindChanges: mindChanges, mindLine: mindLine, MIND_WORDS: MIND_WORDS,
    DEMO_STUDENTS_MAX: DEMO_STUDENTS_MAX, DEMO_HERE_MAX: DEMO_HERE_MAX, DEMO_KEEP_DAYS: DEMO_KEEP_DAYS, DEMO_LABEL: DEMO_LABEL, DEMO_OFF: DEMO_OFF, DEMO_WORDS: DEMO_WORDS,
    demoFromSearch: demoFromSearch, demoLink: demoLink, demoSeat: demoSeat, demoSeatFree: demoSeatFree, demoAwaySeat: demoAwaySeat, demoName: demoName,
    isDemoIdentity: isDemoIdentity, demoStale: demoStale, demoLeft: demoLeft, demoEnvOf: demoEnvOf,
    REACTIONS: REACTIONS, REACTION_MS: REACTION_MS, STATUSES: STATUSES, STATUS_ICON: STATUS_ICON, STATUS_WORDS: STATUS_WORDS, VIEWS: VIEWS,
    cleanReaction: cleanReaction, cleanStatus: cleanStatus, statusWord: statusWord, statusTally: statusTally, cleanView: cleanView, talkingWords: talkingWords, keyAction: keyAction,
    galleryOrder: galleryOrder, deviceRows: deviceRows, cleanDeviceId: cleanDeviceId, devMenuPlan: devMenuPlan, deviceErrorWords: deviceErrorWords,
    LEARN: LEARN, learnMark: learnMark, learnQuestion: learnQuestion, questionWords: questionWords, keyWords: keyWords, learnRows: learnRows, isMistake: isMistake,
    learnPlan: learnPlan, learnPrint: learnPrint, learnBatches: learnBatches, cleanLearnRow: cleanLearnRow, bookRows: bookRows, revisitList: revisitList,
    revisitCompose: revisitCompose, mirrorOf: mirrorOf, bookSummary: bookSummary
  };

  /* ================================================================
     THE WINDOW
     ================================================================ */

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  // Original 24-unit line icons. Only the interface uses these. Lesson
  // content, names, messages and reactions are always rendered as supplied.
  var CLASS_ICONS = {
    calendar: 'M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3ZM8 3v4m8-4v4M3 10h18M8 15h.1m4 0h.1m4 0h.1',
    demo: 'M8 3h8M10 3v7l-6 9q-1 2 2 2h12q3 0 2-2l-6-9V3M7 15q3-2 5 0t5 0',
    alert: 'M10 4q2-3 4 0l8 14q1 2-2 2H4q-3 0-2-2ZM12 9v4m0 3h.01',
    choice: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
    auto: 'M13 2 4 14h7l-1 8L20 9h-8Z',
    blanks: 'M3 7h18M3 12h6m6 0h6M10 15h4M3 18h18',
    easier: 'M12 4v16l-6-6m6 6 6-6',
    harder: 'M12 20V4l-6 6m6-6 6 6',
    key: 'M21 8a5.5 5.5 0 1 0-10.6 2L3 17.5V21h4v-3h3v-3l3-2A5.5 5.5 0 0 0 21 8ZM16 7h.1',
    back: 'M19 12H5m6-6-6 6 6 6',
    repeat: 'M5 8h13l-3-3m3 3-3 3m4 5H6l3-3m-3 3 3 3',
    book: 'M12 6q-4-3-10-2v14q6-1 10 2 4-3 10-2V4q-6-1-10 2v14',
    mail: 'M5 5h14q3 0 3 3v8q0 3-3 3H5q-3 0-3-3V8q0-3 3-3ZM3 7l9 7 9-7',
    bin: 'M4 6h16m-11 0V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
    star: 'M12 3l3 6 6.5 1-4.8 4.6 1.2 6.4-5.9-3.2L6.1 21l1.2-6.4L2.5 10 9 9Z',
    bulb: 'M9 17c0-3-4-3-4-8a7 7 0 0 1 14 0c0 5-4 5-4 8Zm1 4h4',
    stop: 'M6 4h12q2 0 2 2v12q0 2-2 2H6q-2 0-2-2V6q0-2 2-2Z',
    target: 'M21 12a9 9 0 1 1-9-9M17 12a5 5 0 1 1-5-5M12 12l8-8m-3-1v4h4',
    mic: 'M9 5a3 3 0 016 0v7a3 3 0 01-6 0ZM5 10v2a7 7 0 0014 0v-2M12 19v3',
    mute: 'M9 5a3 3 0 016 0v6M9 9v3a3 3 0 004.9 2.3M5 10v2a7 7 0 0011.8 5M19 10v2l-.3 2M12 19v3M3 3l18 18',
    camera: 'M5 5.5h9a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2v-9a2 2 0 012-2ZM16 10l5-3v10l-5-3',
    cameraOff: 'M7 5.5h7a2 2 0 012 2V14M3 7v9.5a2 2 0 002 2h9l1.5-.5M16 10l5-3v10l-5-3M3 3l18 18',
    people: 'M5.5 8a3.5 3.5 0 117 0 3.5 3.5 0 11-7 0ZM2 20v-1a5 5 0 015-5h4a5 5 0 015 5v1M16 5a3.3 3.3 0 010 6.4M18 14a5 5 0 014 5v1',
    user: 'M8 7a4 4 0 118 0 4 4 0 11-8 0ZM4 21v-1a6 6 0 016-6h4a6 6 0 016 6v1',
    chat: 'M7 18H6a3 3 0 01-3-3V7a3 3 0 013-3h12a3 3 0 013 3v8a3 3 0 01-3 3h-6l-5 3ZM7.5 9h9M7.5 13h5.5',
    hand: 'M8 12V5a1.5 1.5 0 013 0v6-7.5a1.5 1.5 0 013 0V11 5a1.5 1.5 0 013 0v7-4a1.5 1.5 0 013 0v6.5a7.5 7.5 0 01-13.4 4.6L3 14.4a1.65 1.65 0 012.5-2.1L8 14.5V12Z',
    search: 'M17 10a7 7 0 11-14 0 7 7 0 1114 0ZM15 15l6 6',
    check: 'M4 12l5 5L20 6',
    close: 'M6 6l12 12M18 6L6 18',
    more: 'M4 12a.85.85 0 101.7 0 .85.85 0 10-1.7 0M11.15 12a.85.85 0 101.7 0 .85.85 0 10-1.7 0M18.3 12a.85.85 0 101.7 0 .85.85 0 10-1.7 0',
    down: 'M5 9l7 7 7-7',
    arrow: 'M5 12h14m-6-6 6 6-6 6',
    send: 'M21 3L3 10l8 3 3 8 7-18ZM11 13L21 3',
    settings: 'M4 6h3m4 0h9M4 12h10m4 0h2M4 18h3m4 0h9M7 6a2 2 0 104 0 2 2 0 10-4 0ZM14 12a2 2 0 104 0 2 2 0 10-4 0ZM7 18a2 2 0 104 0 2 2 0 10-4 0Z',
    gallery: 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
    screen: 'M4 4h16a1 1 0 011 1v11a1 1 0 01-1 1H4a1 1 0 01-1-1V5a1 1 0 011-1ZM12 17v4M8 21h8',
    share: 'M8 8l4-4 4 4M12 4v11M6 10H4a1 1 0 00-1 1v8a1 1 0 001 1h16a1 1 0 001-1v-8a1 1 0 00-1-1h-2',
    panel: 'M5 4h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2ZM14 4v16',
    smile: 'M21 12a9 9 0 11-18 0 9 9 0 1118 0ZM9 10v.3M15 10v.3M8.5 14a4 4 0 007 0',
    eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12ZM9 12a3 3 0 116 0 3 3 0 11-6 0Z',
    eyeOff: 'M3 3l18 18M9 5.5c5-1.8 10 2 13 6.5l-2.5 3.2M6 7.5L2 12s5 9 14 6.3M9 10a3.5 3.5 0 004.8 4.8',
    signal: 'M4 19v-2M9 19v-7M14 19V8M19 19V4',
    ask: 'M21 12a9 9 0 11-18 0 9 9 0 1118 0ZM9 9a3 3 0 016 0c0 2.5-3 2.5-3 5M12 17v.1',
    answers: 'M9 5H6a2 2 0 00-2 2v12a2 2 0 002 2h12a2 2 0 002-2V7a2 2 0 00-2-2h-3M9 3h6v4H9ZM8.5 13l2.5 2.5 5-5',
    reports: 'M4 3v16a2 2 0 002 2h15M9 16v-5M14 16V4M19 16V8',
    lock: 'M6 10h12a2 2 0 012 2v7a2 2 0 01-2 2H6a2 2 0 01-2-2v-7a2 2 0 012-2ZM8 10V7a4 4 0 018 0v3M12 14v3',
    unlock: 'M6 10h12a2 2 0 012 2v7a2 2 0 01-2 2H6a2 2 0 01-2-2v-7a2 2 0 012-2ZM8 10V7a4 4 0 018 0M12 14v3',
    pin: 'M8 3h8M9 3l-1 8-3 3v1h14v-1l-3-3-1-8M12 15v7',
    record: 'M21 12a9 9 0 11-18 0 9 9 0 1118 0ZM16 12a4 4 0 11-8 0 4 4 0 118 0Z',
    time: 'M21 12a9 9 0 11-18 0 9 9 0 1118 0ZM12 6v6l4 2',
    document: 'M6 3h8l5 5v13H5V3ZM14 3v5h5M9 12h6M9 16h4',
    copy: 'M9 9h11v12H9ZM5 15H3V3h11v2',
    link: 'M10 14l4-4M13 6l2-2a4.3 4.3 0 016 6l-4 4a4.2 4.2 0 01-5 1M11 18l-2 2a4.3 4.3 0 01-6-6l4-4a4.2 4.2 0 015-1',
    phone: 'M5 3h3l2 5-2.5 2.5a15.5 15.5 0 006 6L16 14l5 2v3a2 2 0 01-2 2A17 17 0 013 5a2 2 0 012-2Z',
    door: 'M10 4h9v16h-9M3 12h11M10 8l4 4-4 4',
    play: 'M6 4l13 8-13 8Z',
    external: 'M14 4h6v6M20 4l-9 9M9 5H4v15h15v-5',
    save: 'M6 4a1 1 0 011-1h10a1 1 0 011 1v17l-6-4-6 4Z',
    window: 'M4 4h16v16H4ZM4 8h16',
    expand: 'M4 10V4h6M14 4h6v6M20 14v6h-6M10 20H4v-6',
    small: 'M3 6h18v12H3ZM13 12h5v3h-5Z',
    bar: 'M4 16h16v3H4Z',
    sound: 'M4 10h3l5-5v14l-5-5H4ZM16 8a6 6 0 010 8M19 5a10 10 0 010 14',
    pencil: 'M4 16L16.5 3.5a2 2 0 013 0l1 1a2 2 0 010 3L8 20l-5 1ZM14 6l4 4M13 21h8',
    number: 'M9 3L6 21M18 3l-3 18M4 9h17M3 15h17'
  };
  function icon(name) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'vcGlyph');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('d', CLASS_ICONS[name]);
    svg.appendChild(path);
    return svg;
  }
  function withIcon(node, name) {
    node.insertBefore(icon(name), node.firstChild);
    return node;
  }
  // ✂ v1.251.0: the figures Chung GPT boxed, cut out of the screenshot and
  // laid out by figurePlan on white, as one JPEG the class is sent. '' when
  // the browser cannot (the caller then sends the screenshot as before).
  function cropFigures(img, boxes, maxW) {
    return new Promise(function (resolve) {
      if (!validImage(img) || !boxes || !boxes.length || !root.document) { resolve(''); return; }
      var pic = new Image();
      pic.onerror = function () { resolve(''); };
      pic.onload = function () {
        var out = null;
        try {
          var plan = figurePlan(boxes, pic.naturalWidth || pic.width, pic.naturalHeight || pic.height);
          if (!plan.w || !plan.h) { resolve(''); return; }
          var k = Math.min(1, (maxW || LIMITS.questionImgPx) / plan.w);
          out = document.createElement('canvas');
          out.width = Math.max(1, Math.round(plan.w * k)); out.height = Math.max(1, Math.round(plan.h * k));
          var ctx = out.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, out.width, out.height);
          ctx.imageSmoothingQuality = 'high';
          plan.rows.forEach(function (r) {
            r.items.forEach(function (it) { ctx.drawImage(pic, it.sx, it.sy, it.sw, it.sh, it.dx * k, it.dy * k, it.sw * k, it.sh * k); });
          });
          var q = 0.88, d = out.toDataURL('image/jpeg', q);
          while (d.length > LIMITS.imageChars && q > 0.4) { q -= 0.12; d = out.toDataURL('image/jpeg', q); }
          resolve(validImage(d) ? d : '');
        } catch (e) { resolve(''); }
        finally { if (out) out.width = out.height = 0; }
      };
      pic.src = img;
    });
  }
  // 📋 v1.251.0: a question's words, with any table typed into them drawn as
  // a real table (textBlocks). Text nodes only, never markup.
  function qTextEl(tag, cls, text, lead) {
    var box = el(tag === 'p' ? 'div' : tag, cls);
    var blocks = textBlocks(text);
    if (lead) box.appendChild(el('span', 'vcQLead', lead));
    blocks.forEach(function (b, i) {
      if (b.t === 'p') { box.appendChild(el('span', 'vcQPara', (i && blocks[i - 1].t === 'p' ? '\n' : '') + b.text)); return; }
      var wrap = el('div', 'vcQTableWrap');
      var table = el('table', 'vcQTable');
      if (b.head) {
        var th = el('thead'), tr = el('tr');
        b.head.forEach(function (c) { var cell = el('th', null, c); cell.scope = 'col'; tr.appendChild(cell); });
        th.appendChild(tr); table.appendChild(th);
      }
      var tb = el('tbody');
      b.rows.forEach(function (r) {
        var tr = el('tr');
        r.forEach(function (c) { tr.appendChild(el('td', null, c)); });
        tb.appendChild(tr);
      });
      table.appendChild(tb);
      wrap.appendChild(table);
      box.appendChild(wrap);
    });
    return box;
  }
  // Legacy labels also feed shortcuts and tooltips. Translate only the
  // supplied control pictogram, never arbitrary text from the classroom.
  var CONTROL_ICONS = {
    '🙋': 'hand', '📚': 'book',
    '🪟': 'window', '🗂': 'copy',
    '🧪': 'demo',
    '⏰': 'time',
    '📅': 'calendar',
    '⚠️': 'alert',
    '⚠': 'alert',
    '🎉': 'check',
    '🤔': 'ask',
    '👋': 'hand',
    '🔘': 'choice',
    '⚡': 'auto',
    '🔤': 'blanks',
    '✅': 'check',
    '⬆': 'harder',
    '⬇': 'easier',
    '👀': 'eye',
    '◀': 'back',
    '🔁': 'repeat',
    '🔄': 'repeat',
    '🗑': 'bin',
    '✉': 'mail',
    '⭐': 'star',
    '★': 'star',
    '☆': 'star',
    '💡': 'bulb',
    '⏹': 'stop',
    '📖': 'book',
    '🎯': 'target',
    '🔮': 'target',
    '✨': 'pencil',
    '⌨': 'pencil',
    '🧭': 'settings',
    '😬': 'alert',
    '🟢': 'check',
    '▢': 'window',
    '🎤': 'mic', '🎙': 'mic', '🎥': 'camera', '📷': 'camera', '🚫': 'cameraOff', '🔇': 'mute',
    '🔒🎤': 'mute', '🔒📷': 'cameraOff', '🔒': 'lock', '🔓': 'unlock', '✋': 'hand',
    '💬': 'chat', '⋯': 'more', '⚙': 'settings', '🎛': 'settings', '🔳': 'gallery',
    '👩‍🏫': 'user', '👤': 'user', '👥': 'people', '😀': 'smile', '🙈': 'eyeOff', '🙂': 'eye',
    '👁': 'eye', '📶': 'signal', '📌': 'pin', '🎞': 'camera', '🏷': 'user', '🔊': 'sound',
    '📞': 'phone', '❓': 'ask', '📝': 'answers', '🧾': 'reports', '◨': 'panel', '◧': 'panel',
    '🚪': 'door', '↗': 'external', '📄': 'document', '⏺': 'record', '📱': 'phone',
    '🖥': 'screen', '🔴': 'share', '🔢': 'number', '🔗': 'link', '⧉': 'copy', '▶': 'play',
    '📤': 'send', '✍': 'pencil', '📸': 'camera', '🔑': 'key', '✕': 'close', '⏳': 'time'
  };
  function controlIcon(mark) {
    var key = String(mark || '').replace(/\ufe0f/g, '');
    return Object.prototype.hasOwnProperty.call(CONTROL_ICONS, key) ? CONTROL_ICONS[key] : '';
  }
  function controlArt(mark, cls) {
    var art = el('span', cls || 'vcCtlIcon');
    var name = controlIcon(mark);
    if (name) art.appendChild(icon(name));
    else art.textContent = mark;
    art.setAttribute('aria-hidden', 'true');
    return art;
  }
  function controlLabel(node, text) {
    var mark = (text || '').split(' ')[0];
    if (controlIcon(mark)) {
      var word = text.slice(mark.length).trim();
      node.textContent = '';
      node.appendChild(controlArt(mark));
      if (word) node.appendChild(el('span', 'vcCtlWord vcKeep', word));
    }
    return node;
  }
  // Only for authored captions. Names, chat, expressions, questions and
  // answers go through the unmodified text renderer (including emoji).
  function caption(tag, cls, text) {
    var mark = text.split(' ')[0], name = controlIcon(mark);
    if (!name) return el(tag, cls, text);
    var word = text.slice(mark.length).trim();
    return withIcon(el(tag, cls, word ? ' ' + word : ''), name);
  }
  function action(cls, text, title, onClick) {
    return controlLabel(btn(cls, text, title, onClick), text);
  }
  function btn(cls, text, title, onClick) {
    var b = el('button', 'vcBtn' + (cls ? ' ' + cls : ''), text);
    b.type = 'button';
    if (title) { b.title = title; b.setAttribute('aria-label', title); }
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); return node; }
  // 🔗 A message's words, with every link in it a real link (v1.246.0).
  // Built from linkParts with textContent and DOM calls only — never markup.
  function chatTextNode(text) {
    var span = el('span', 'vcChatText');
    linkParts(text).forEach(function (p) {
      if (p.t !== 'link') { span.appendChild(document.createTextNode(p.x)); return; }
      var a = el('a', 'vcChatLink', p.x);
      a.href = p.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.title = 'Opens in a new tab: ' + p.href;
      // A tap on the link is the link's: never the tile's, the stage's or
      // the window's drag (which would swallow it on an iPad).
      a.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      a.addEventListener('click', function (e) { e.stopPropagation(); });
      span.appendChild(a);
    });
    return span;
  }
  function readJson(store, key, fallback) {
    try { var v = store && store.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function writeJson(store, key, value) {
    try { if (store) store.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }
  function local() { try { return root.localStorage; } catch (e) { return null; } }
  function session() { try { return root.sessionStorage; } catch (e) { return null; } }

  function create(env) {
    env = env || {};
    // 🧪 The env the window was made with. In demo mode `env` is swapped for
    // demoEnvOf(baseEnv) and swapped back after (enterDemo / leaveDemo).
    var baseEnv = env;
    var demoSeatHere = demoSeat(env.demoSeat);
    var storedPrefs = readJson(local(), demoSeatHere ? DEMO_PREF_KEY : PREF_KEY, {}) || {};
    var say = env.toast || function () {};
    var S = {
      mode: 'closed',          // closed | setup | start | wait | pick | joining | live | ended
      role: 'none',
      win: null, box: null, miniBox: null, barBox: null, view: 'float', lastOpenView: 'float', spotlight: '',
      LK: null, room: null, url: '', identity: '', name: '', kind: '', rosterId: '', slot: '', epoch: 0, room_name: '',
      prefs: cleanPrefs(storedPrefs),
      // 🧪 demo mode (v1.223.0): S.demo — this window is in the demo room;
      // S.demoAs — it is a demo STUDENT window ({ n, name }); S.kids — the
      // demo student windows this teacher's window opened on this page.
      demo: !!demoSeatHere, demoAs: demoSeatHere ? { n: demoSeatHere, name: demoName(env.demoName, demoSeatHere) } : null, kids: [],
      leaving: false, rejoinTries: 0, rejoinTimer: 0,
      // teacher
      session: null, saveTimer: 0, tab: 'ask', compose: null, images: {}, pendingPhotos: {}, hands: {}, removed: {},
      reports: {}, sending: {}, mailAttempts: {}, photoOwners: {}, photoWrites: {}, photoErrors: {}, mirrorOff: null, status: null, sharing: false,
      // 🎛 💬 v1.228.0: who may unmute / turn a camera on, and the messages.
      perms: {}, classPerms: { mic: false, cam: false }, permBusy: {}, chatWho: '', chatSeen: {}, autoTimer: 0,
      chatRules: cleanChatRules(null), chatPeer: '',
      // ✨ AI send and Chung GPT's pre-marks (v1.209.0)
      aiq: {}, aiBusy: 0, aiMarking: {}, aiFailed: {}, aiSend: '', tally: '', tallyQ: '',
      // student
      questions: {}, order: [], mine: {}, outbox: {}, popup: null, popMin: false, gotState: false, helloTimer: 0, resendTimer: 0,
      handUp: false, lists: null, pickTab: (typeof env.startTab === 'function' && env.startTab() === 'pin') ? 'pin' : 'me', pick: null, query: '', confirmAgain: null,
      // 🔗 personal link / PIN (v1.210.0)
      me: null, passOff: false, passNote: '', pinDraft: '', pinMsg: '', pinBusy: false, pv: null,
      // both
      assembler: makeAssembler(), tiles: {}, mediaEls: {}, quality: {}, audioBlocked: false, wakeLock: null, tick: 0,
      poorSince: 0, seq: 0
    };

    /* ---------- small utilities ---------- */
    function role() { return typeof env.role === 'function' ? env.role() : 'none'; }
    function isTeacher() { return S.role === 'teacher' && role() === 'teacher'; }
    function call(action, body) {
      if (typeof env.call !== 'function') return Promise.reject(new Error('The live class is not available here.'));
      return env.call(action, body || {});
    }
    // A demo student starts with the camera off (an iPad lends a camera to one
    // capture at a time, and the teacher's own window is already using it).
    if (S.demoAs && typeof storedPrefs.cameraOff !== 'boolean') S.prefs.cameraOff = true;
    function savePrefs() { writeJson(local(), S.demoAs ? DEMO_PREF_KEY : PREF_KEY, S.prefs); }
    function winKey() { return S.demoAs ? WIN_KEY + ':demo' : S.role === 'student' ? STUDENT_WIN_KEY : WIN_KEY + ':' + S.role; }
    function now() { return Date.now(); }

    /* ---------- the window frame ---------- */
    function build() {
      if (S.win) return S.win;
      var w = el('div', 'vcWin');
      w.id = S.demoAs ? 'vcWinDemo' + S.demoAs.n : 'vcWin';
      w.setAttribute('role', 'dialog');
      w.setAttribute('aria-label', 'Live class');
      w.hidden = true;

      var head = el('div', 'vcHead');
      S.head = head;
      // 🪟 v1.249.0: a handle that LOOKS like something to hold. It is a
      // button for the keyboard (arrows move, Shift+arrows resize) and the
      // whole title bar around it drags just the same.
      S.moveGrip = el('div', 'vcMoveGrip', '⠿');
      S.moveGrip.tabIndex = 0;
      S.moveGrip.setAttribute('role', 'button');
      S.moveGrip.setAttribute('aria-label', 'Move the class window');
      S.moveGrip.title = winGripWords('float');
      S.moveGrip.addEventListener('keydown', function (e) { onMoveKey(e); });
      head.appendChild(S.moveGrip);
      var title = el('div', 'vcTitle');
      title.appendChild(el('span', 'vcLiveDot'));
      // 🧪 Says DEMO on every demo window, so a demo is never mistaken for a class.
      S.demoTag = el('span', 'vcDemoTag', 'DEMO');
      S.demoTag.title = 'Demo mode: hidden from every student. Nothing here reaches a real child.';
      S.demoTag.hidden = true;
      title.appendChild(S.demoTag);
      S.titleText = el('span', 'vcTitleText', 'Live class');
      title.appendChild(S.titleText);
      S.netBadge = el('span', 'vcNet');
      S.netBadge.setAttribute('role', 'status');
      title.appendChild(S.netBadge);
      S.elapsed = el('span', 'vcElapsed');
      S.elapsed.setAttribute('role', 'timer');
      S.elapsed.setAttribute('aria-label', 'Lesson duration');
      title.appendChild(S.elapsed);
      head.appendChild(title);
      // ▬ What the folded bar carries: the microphone, what is waiting, Open.
      S.headQuick = el('div', 'vcHeadQuick');
      head.appendChild(S.headQuick);
      var hb = el('div', 'vcHeadBtns');
      // The four sizes, each a labelled button; the one in use is lit.
      S.viewSeg = el('div', 'vcViewSeg');
      S.viewSeg.setAttribute('role', 'group');
      S.viewSeg.setAttribute('aria-label', 'Window size');
      S.viewBtns = {};
      WIN_VIEWS.forEach(function (v) {
        var info = WIN_VIEW_INFO[v];
        var b = btn('vcViewBtn', null, info.title, function () { setView(v === 'full' && S.view === 'full' ? 'float' : v); });
        b.dataset.winView = v;
        b.appendChild(withIcon(el('span', 'vcViewIcon'), { bar: 'bar', mini: 'small', float: 'window', full: 'expand' }[v]));
        b.appendChild(el('span', 'vcViewWord', info.label));
        b.setAttribute('aria-label', info.label + ' — ' + info.title);
        S.viewBtns[v] = b;
        S.viewSeg.appendChild(b);
      });
      // Personal view only. A single button always brings back the same
      // tools, even when a lesson opens with the panel folded.
      S.panelToggle = withIcon(btn('vcPanelToggle', '', 'Hide lesson tools', function () {
        showSide(S.prefs.sideOff);
        S.panelToggle.focus({ preventScroll: true });
      }), 'panel');
      S.panelLabel = el('span', 'vcPanelLabel');
      S.panelToggle.appendChild(S.panelLabel);
      S.panelToggle.hidden = true;
      hb.appendChild(S.panelToggle);
      hb.appendChild(S.viewSeg);
      S.closeBtn = action('vcIcon vcClose', '✕', 'Leave the class', function () { leaveAsk(); });
      hb.appendChild(S.closeBtn);
      head.appendChild(hb);
      w.appendChild(head);

      S.body = el('div', 'vcBody');
      w.appendChild(S.body);
      // 🪟 Every edge and every corner pulls. The bottom-right corner is
      // drawn as a visible grip (`.vcGrip`) so there is always one to find.
      S.edges = {};
      WIN_EDGES.forEach(function (edge) {
        var h = el('div', edge === 'se' ? 'vcEdge vcGrip' : 'vcEdge');
        h.dataset.edge = edge;
        h.setAttribute('aria-hidden', 'true');
        h.title = edge === 'se' ? 'Drag to resize the window' : '';
        S.edges[edge] = h;
        w.appendChild(h);
        wireResize(h, edge);
      });
      S.grip = S.edges.se;
      S.audioBox = el('div', 'vcAudioBox');
      S.audioBox.setAttribute('aria-hidden', 'true');
      w.appendChild(S.audioBox);

      // Every key pressed in the window stays in the window: the worksheet's
      // one-letter tool shortcuts must never fire while a child types an answer.
      ['keydown', 'keyup', 'keypress'].forEach(function (type) {
        w.addEventListener(type, function (e) {
          e.stopPropagation();
          // ⌨ v1.229.0: Zoom's keys (Alt+A / V / Y / H, hold Space to talk).
          if (type === 'keydown' && e.key !== 'Escape') onKey(e);
          if (type === 'keyup') onKeyUp(e);
          if (type === 'keydown' && e.key === 'Escape') {
            if (S.quick) { closeQuickMsg(); return; }
            if (S.setOpen) { S.setOpen = false; paintSettings(); paintControls(); return; }
            if (S.moreOpen) { closeMore(); return; }
            if (S.reactOpen) { S.reactOpen = false; paintReactBox(); paintControls(); return; }
            var t = e.target;
            if (S.bigPhoto) { closeBigPhoto(); return; }
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) { t.blur(); return; }
            // 🎯 v1.260.0: nothing is behind a focused class, so Escape folds nothing.
            if (S.mode === 'live' && !S.focus && S.view !== 'bar' && S.view !== 'mini') setView('mini');
          }
        });
      });
      // A press inside the window never reaches the worksheet's pen.
      ['pointerdown', 'mousedown', 'touchstart', 'wheel'].forEach(function (type) {
        w.addEventListener(type, function (e) { e.stopPropagation(); }, { passive: true });
      });
      wireDrag(head);
      document.body.appendChild(w);
      S.win = w;
      root.addEventListener('resize', function () { if (!S.win.hidden) { placeWindow(); sizePip(); } });
      // A Space held while the window lost focus must not leave the microphone on.
      root.addEventListener('blur', function () { pttRelease(); });
      return w;
    }

    function phone() { return (root.innerWidth || 1024) < 700; }
    function defaultBox() {
      var vw = root.innerWidth || 1024, vh = root.innerHeight || 768;
      if (S.demoAs) {
        // Demo students sit down the right, a step apart, over the teacher's window.
        var dw = Math.min(440, vw * 0.4), dh = Math.min(420, vh * 0.6), step = ((S.demoAs.n - 1) % 4) * 34;
        return { w: dw, h: dh, x: vw - dw - 16 - step, y: 90 + step };
      }
      if (S.role === 'teacher') return { w: Math.min(1100, vw * 0.72), h: Math.min(760, vh * 0.8), x: vw * 0.26, y: 70 };
      return studentWinBox(vw, vh);
    }
    // 🪟 The size actually drawn: a phone has no room for a floating window,
    // so "Window" fills its screen (the bar and the small window still float).
    // 🎯 v1.260.0: a child who came by the class link always sees it full screen.
    function shownView() { if (S.focus) return 'full'; return phone() && S.view === 'float' ? 'full' : S.view; }
    function boxSlot(view) { return view === 'mini' ? 'miniBox' : view === 'bar' ? 'barBox' : 'box'; }
    function boxKey(view) { return view === 'mini' ? winKey() + ':mini' : view === 'bar' ? winKey() + ':bar' : winKey(); }
    // Each size keeps its own place: read once from this device, else the
    // size's own default.
    function boxOf(view) {
      var slot = boxSlot(view);
      if (!S[slot]) {
        var vw = root.innerWidth || 1024, vh = root.innerHeight || 768;
        var kept = S.demoAs ? null : readJson(local(), boxKey(view), null);
        S[slot] = kept && typeof kept === 'object' ? kept : view === 'float' ? defaultBox() : winDefaultBox(view, vw, vh);
      }
      return S[slot];
    }
    function setBox(view, box) { S[boxSlot(view)] = box; }
    function placeWindow() {
      var w = S.win, vw = root.innerWidth || 1024, vh = root.innerHeight || 768;
      var view = shownView();
      w.dataset.view = view;
      w.dataset.role = S.role;
      w.dataset.mode = S.mode;
      w.dataset.demo = S.demo ? (S.demoAs ? 'student' : 'teacher') : '';
      w.dataset.focus = S.focus ? '1' : '';
      if (S.demoTag) S.demoTag.hidden = !S.demo;
      paintViewSeg();
      paintCloseBtn();
      paintPanelToggle();
      if (view === 'full') { w.style.left = w.style.top = w.style.width = w.style.height = ''; return; }
      var min = winMin(view, S.role);
      var b = boxOf(view);
      if (view === 'bar') b.h = WIN_BAR_H;
      var cb = clampBox(b, vw, vh, Math.min(min.w, vw - 16), Math.min(min.h, vh - 16));
      if (view === 'bar') cb.h = WIN_BAR_H;
      setBox(view, cb);
      w.style.left = cb.x + 'px'; w.style.top = cb.y + 'px'; w.style.width = cb.w + 'px'; w.style.height = cb.h + 'px';
    }
    // The four size buttons say which one is in use; the grip says what it does.
    function paintViewSeg() {
      if (!S.viewBtns) return;
      var view = shownView();
      WIN_VIEWS.forEach(function (v) {
        var b = S.viewBtns[v];
        var on = v === view;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        // On a phone "Window" IS the full screen: offer the three that differ.
        b.hidden = phone() && v === 'float';
      });
      if (S.viewBtns.full) {
        var full = view === 'full';
        S.viewBtns.full.setAttribute('aria-label', full ? 'Leave full screen' : 'Full screen');
        S.viewBtns.full.title = full ? 'Leave full screen (back to the window)' : WIN_VIEW_INFO.full.title;
      }
      if (S.moveGrip) {
        S.moveGrip.title = winGripWords(view);
        S.moveGrip.hidden = view === 'full';
      }
      if (S.head) S.head.title = view === 'full' ? '' : winGripWords(view);
    }
    function setView(v) {
      var before = S.view;
      S.view = cleanWinView(focusView(v, S.focus));
      if (S.win) {
        placeWindow();
        S.win.classList.remove('vcViewChanged');
        // A little settle so the eye follows the window to its new size.
        void S.win.offsetWidth;
        if (before !== S.view) S.win.classList.add('vcViewChanged');
      }
      paintHeadQuick();
      layout();
      sizePip();
      if (S.view !== 'bar' && S.mode === 'live' && S.role === 'teacher' && typeof paintSide === 'function' && before === 'bar') paintSide(true);
    }
    function rememberBox(view) {
      view = view || S.view;
      if (view === 'full' || S.demoAs) return;
      var b = S[boxSlot(view)];
      if (b) writeJson(local(), boxKey(view), b);
    }
    function wireDrag(handle) {
      var drag = null;
      function noDrag(t) { return !!(t && t.closest && t.closest('button, input, select, textarea, a, .vcHeadQuick .vcQuickBtn')); }
      handle.addEventListener('pointerdown', function (e) {
        var view = shownView();
        if (e.button > 0 || view === 'full' || noDrag(e.target)) return;
        var b = boxOf(view);
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, box: { x: b.x, y: b.y, w: b.w, h: b.h }, view: view, moved: false };
        try { handle.setPointerCapture(e.pointerId); } catch (err) {}
        e.preventDefault();
      });
      handle.addEventListener('pointermove', function (e) {
        if (!drag || e.pointerId !== drag.id) return;
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        // A grab is not yet a move: a finger is never perfectly still.
        if (!drag.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
        if (!drag.moved) { drag.moved = true; S.win.classList.add('vcMoving'); }
        setBox(drag.view, moveWinBox(drag.box, dx, dy, root.innerWidth || 1024, root.innerHeight || 768, WIN_SNAP));
        placeWindow();
      });
      function end(e) {
        if (!drag || e.pointerId !== drag.id) return;
        var d = drag;
        drag = null;
        S.win.classList.remove('vcMoving');
        if (d.moved) { rememberBox(d.view); return; }
        // ▬ A tap on the folded bar (not a drag) opens the class again.
        if (e.type === 'pointerup' && d.view === 'bar') setView(S.lastOpenView || 'float');
      }
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
      handle.addEventListener('dblclick', function (e) {
        if (noDrag(e.target) || S.view === 'bar') return;
        setView(S.view === 'full' ? 'float' : 'full');
      });
    }
    function wireResize(handle, edge) {
      var rs = null, raf = 0;
      handle.addEventListener('pointerdown', function (e) {
        var view = shownView();
        if (e.button > 0 || winEdgesFor(view).indexOf(edge) === -1) return;
        var b = boxOf(view);
        rs = { id: e.pointerId, x: e.clientX, y: e.clientY, box: { x: b.x, y: b.y, w: b.w, h: b.h }, view: view };
        try { handle.setPointerCapture(e.pointerId); } catch (err) {}
        S.win.classList.add('vcResizing');
        e.preventDefault();
        e.stopPropagation();
      });
      handle.addEventListener('pointermove', function (e) {
        if (!rs || e.pointerId !== rs.id) return;
        var vw = root.innerWidth || 1024, vh = root.innerHeight || 768;
        var nb = resizeWinBox(rs.box, edge, e.clientX - rs.x, e.clientY - rs.y, winMin(rs.view, S.role), vw, vh);
        if (rs.view === 'bar') { nb.h = WIN_BAR_H; nb.y = rs.box.y; }
        setBox(rs.view, nb);
        placeWindow();
        if (!raf) raf = (root.requestAnimationFrame || setTimeout)(function () { raf = 0; layout(); placeQuickMsg(); });
      });
      function end(e) {
        if (!rs || e.pointerId !== rs.id) return;
        var v = rs.view;
        rs = null;
        S.win.classList.remove('vcResizing');
        rememberBox(v); layout(); sizePip();
      }
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    }
    // ⌨ The ⠿ handle: arrows move the window, Shift+arrows resize it,
    // Enter / Space fold it to the bar and back.
    function onMoveKey(e) {
      var view = shownView();
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault(); e.stopPropagation();
        setView(view === 'bar' ? (S.lastOpenView || 'float') : 'bar');
        return;
      }
      var st = winKeyStep(e.key, e.shiftKey);
      if (!st || view === 'full') return;
      e.preventDefault(); e.stopPropagation();
      var vw = root.innerWidth || 1024, vh = root.innerHeight || 768;
      var b = boxOf(view), nb;
      if (st.dw || st.dh) nb = resizeWinBox(b, st.dw ? 'e' : 's', st.dw, st.dh, winMin(view, S.role), vw, vh);
      else nb = moveWinBox(b, st.dx, st.dy, vw, vh, 0);
      if (view === 'bar') nb.h = WIN_BAR_H;
      setBox(view, nb);
      placeWindow(); layout(); rememberBox(view);
    }
    /* ▬ The folded bar's own buttons: the microphone, what waits for the
       teacher (hands, messages) or the child (the question, a hand), and
       ▢ Open. Painted with the control bar, so it never says something the
       bar does not. */
    function paintHeadQuick() {
      var q = S.headQuick;
      if (!q) return;
      clear(q);
      // 🪟 v1.251.0: a child folded from Full comes back to Full.
      if (S.view !== 'bar') { S.lastOpenView = S.view === 'full' ? (S.role === 'student' ? 'full' : S.lastOpenView || 'float') : S.view; return; }
      var live = S.mode === 'live' && S.room;
      if (live && !answerOnlyHere()) {
        var lp = S.room.localParticipant;
        var micOn = !!(lp && lp.isMicrophoneEnabled);
        var locked = S.role === 'student' && !micOn && !myPerm('mic');
        var mw = micCtlWords(micOn, locked);
        var mic = action('vcQuickBtn' + (micOn ? '' : ' off'), mw.icon + ' ' + mw.label, mw.title, function (e) { e.stopPropagation(); toggleMic(); });
        q.appendChild(mic);
      }
      if (live && S.role === 'teacher') {
        if (S.shareTrack) q.appendChild(caption('span', 'vcQuickChip vcQuickShare', '🔴 Sharing'));
        var hands = Object.keys(S.hands || {}).length;
        if (hands) q.appendChild(action('vcQuickBtn vcQuickHot', '✋ ' + hands, hands + ' hand' + (hands === 1 ? '' : 's') + ' up — press to see who', function (e) { e.stopPropagation(); S.tab = 'people'; showSide(true); paintSide(); }));
        var cun = S.session ? unreadAll() : 0;
        if (cun) q.appendChild(action('vcQuickBtn vcQuickHot', '💬 ' + cun, cun + ' new message' + (cun === 1 ? '' : 's') + ' — press to read', function (e) {
          e.stopPropagation();
          var first = firstUnread(); if (first) S.chatWho = first;
          S.tab = 'chat'; showSide(true); paintSide();
        }));
      }
      if (live && S.role === 'student') {
        q.appendChild(action('vcQuickBtn' + (S.handUp ? ' vcQuickHot' : ''), S.handUp ? '✋ Hand up' : '✋', S.handUp ? 'Put your hand down' : 'Raise your hand', function (e) { e.stopPropagation(); toggleHand(); }));
        if (openQuestions().length) q.appendChild(action('vcQuickBtn vcQuickHot', '❓ Question', 'Open the class to answer the question', function (e) { e.stopPropagation(); S.popMin = false; setView(S.lastOpenView || 'float'); paintQuestion(); }));
      }
      q.appendChild(action('vcQuickBtn vcQuickOpen', '▢ Open', 'Open the class window again', function (e) { e.stopPropagation(); setView(S.lastOpenView || 'float'); }));
    }

    function show() {
      build();
      if (!S.win.parentNode && root.document && document.body) document.body.appendChild(S.win);
      S.role = role();
      // 🎯 v1.260.0: came by the class link → only the class, full screen.
      S.focus = focusFor(S.role, !!S.demoAs, typeof env.focus === 'function' && !!env.focus());
      if (S.focus) { S.view = 'full'; S.lastOpenView = 'full'; }
      S.win.hidden = false;
      paintFocus();
      placeWindow();
      paintHeadQuick();
    }
    function hideWindow() {
      if (!S.win) return;
      S.win.hidden = true;
      paintFocus();
    }
    /* 🎯 v1.260.0 — focus (see focusFor): the page behind the class is hidden
       while a focused window is up (html.vcFocusOn; live-class.css), and
       shown again the moment it is not. A demo window never touches it. */
    function paintFocus() {
      if (S.demoAs || !root.document || !document.documentElement) return;
      document.documentElement.classList.toggle('vcFocusOn', !!(S.focus && S.win && !S.win.hidden));
    }
    // The ✕ in the corner. Focused: a labelled red button that says what a
    // press does (Leave, then Exit on the "You have left" card), so the way out is never a guess.
    function paintCloseBtn() {
      var b = S.closeBtn;
      if (!b) return;
      // S.focusBye: the "You have left the class" card is up (the mode is
      // 'closed' before the first opening too, so the mode alone can't say).
      var key = S.focus ? (S.focusBye ? 'closed' : 'other') : '';
      if (b.dataset.focusKey === key) return;
      b.dataset.focusKey = key;
      b.textContent = '';
      if (!key) {
        b.classList.add('vcIcon');
        b.classList.remove('vcFocusLeave');
        controlLabel(b, '✕');
        b.title = 'Leave the class'; b.setAttribute('aria-label', 'Leave the class');
        return;
      }
      // By the key, never S.mode: the mode is 'closed' before the first opening too.
      var w = focusLeaveWords(key);
      b.classList.remove('vcIcon');
      b.classList.add('vcFocusLeave');
      var art = el('span', 'vcCtlIcon');
      art.setAttribute('aria-hidden', 'true');
      art.appendChild(icon('door'));
      b.appendChild(art);
      b.appendChild(el('span', 'vcCtlWord vcKeep', w.label));
      b.title = w.title; b.setAttribute('aria-label', w.title);
    }
    // Left the class (or it ended and was closed): still only the class page,
    // with the two ways on — back in, or out to polymathlc.com.sg/live.
    function paintFocusExit() {
      S.focusBye = true;
      show();
      S.mode = 'closed';
      setTitle('Live class');
      if (S.elapsed) S.elapsed.textContent = '';
      if (S.netBadge) S.netBadge.textContent = '';
      placeWindow();
      clear(S.body);
      var box = el('div', 'vcCenter vcFocusBye');
      box.appendChild(caption('div', 'vcBig', '👋'));
      box.appendChild(el('h3', null, 'You have left the class'));
      box.appendChild(el('p', 'vcMsg', 'You can join again while the lesson is on.'));
      var row = el('div', 'vcRow');
      row.appendChild(btn('vcPrimary vcFocusRejoin', 'Join the class again', null, function () { open(); }));
      row.appendChild(btn('vcFocusExit', 'Exit', 'Exit the live class page', exitFocus));
      box.appendChild(row);
      S.body.appendChild(box);
    }
    function exitFocus() {
      if (typeof env.exit === 'function') { env.exit(); return; }
      // No page to go back to: drop focus and show what is behind.
      S.focus = false; S.focusBye = false;
      hideWindow();
    }
    function setTitle(text) { if (S.titleText) S.titleText.textContent = text; }

    /* ================================================================
       OPENING: who is this, and what should they see first?
       ================================================================ */
    function open() {
      var r = role();
      if (r !== 'teacher' && r !== 'student') { say('Sign in to join the live class.'); return; }
      if (S.mode === 'live' || S.mode === 'joining') { show(); if (S.view === 'mini' || S.view === 'bar') setView('float'); return; }
      S.focusBye = false;   // 🎯 v1.260.0: back in from "You have left the class"
      S.role = r;
      show();
      if (S.demoAs) return openDemoStudent();
      if (r === 'teacher') return openTeacher();
      return openStudent();
    }

    function lessonName(item) {
      return new Date(item.epoch).toLocaleString('en-SG', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) +
        (item.label ? ' · ' + item.label : '');
    }
    // Match linked profiles to the attendance record by ID alone.
    function studentIn(record, ids) {
      var matches = Object.keys(record.people || {}).filter(function (id) {
        var p = record.people[id];
        var office = officeUidOf(id.indexOf('r:') === 0 ? id.slice(2) : p.rosterId);
        return !isDemoIdentity(id) && (ids.includes(office) || ids.includes(p.uid) || (id.indexOf('g:') === 0 && ids.includes(id.slice(2))));
      });
      if (matches.length !== 1) throw new Error('This account could not be matched to one student. Open Past lessons and choose the student.');
      return matches[0];
    }
    async function reviewLesson(epoch, ids) {
      if (role() !== 'teacher' || S.demo || !env.loadSession) return false;
      if (S.mode === 'live' || S.mode === 'joining') {
        if (S.mode === 'live' && S.session && S.session.epoch === epoch && ids) {
          S.reportOpen = studentIn(S.session, ids);
          S.tab = 'reports'; showSide(true); paintSide();
          return true;
        }
        throw new Error('Finish the current class before opening another lesson.');
      }
      var seq = ++S.seq;
      if (S.saveTimer && !(await saveNow())) throw new Error('Save the current lesson before opening another.');
      var record = await env.loadSession(epoch);
      if (seq !== S.seq || role() !== 'teacher') return false;
      if (!record || record.demo || Number(record.epoch) !== Number(epoch)) throw new Error('The full lesson record is unavailable.');
      if (!record.endedAt) throw new Error('This lesson is still open. Rejoin the class and use Reports.');
      var id = ids ? studentIn(record, ids.filter(Boolean)) : '';
      resetLessonView();
      S.session = record; S.epoch = record.epoch; S.slot = record.slot; S.slotLabel = record.slotLabel || '';
      S.reports = record.reportEdits || {};
      S.reviewId = id; S.reportOpen = id; S.reviewing = true; S.closeAtt = null;
      restorePhotoOwners(record);
      S.tab = 'reports'; S.view = 'float';
      show(); paintEnded();
      return true;
    }
    function pastPicker(card) {
      if (typeof env.pastLessons !== 'function' || S.demo) return;
      var wrap = el('details', 'vcArchive');
      wrap.appendChild(el('summary', null, 'Past lessons & parent feedback'));
      var list = el('div', 'vcArchiveList');
      var more = btn('vcLinkBtn', 'More lessons', null, function () { read(before); });
      var before = 0, loaded = false;
      async function read(cursor) {
        more.disabled = true; more.textContent = 'Loading…';
        try {
          var result = await env.pastLessons(cursor, false);
          if (!isTeacher() || !wrap.isConnected) return;
          result.lessons.filter(function (item) { return item.ended; }).forEach(function (item) {
            list.appendChild(btn('', lessonName(item) + ' · ' + item.count + ' questions', null, function () {
              reviewLesson(item.epoch).catch(function (err) { say(err.message); });
            }));
          });
          before = result.before;
          more.hidden = !before;
          if (!before && !list.childNodes.length) list.appendChild(el('p', 'vcMuted', 'Completed lessons will appear here.'));
          more.textContent = 'More lessons';
        } catch (err) { more.textContent = 'Try again'; say(err.message); }
        more.disabled = false;
      }
      wrap.addEventListener('toggle', function () { if (wrap.open && !loaded) { loaded = true; read(0); } });
      wrap.appendChild(list); wrap.appendChild(more); card.appendChild(wrap);
    }

    /* ---------- the teacher: keys, then the slot, then Start ---------- */
    function openTeacher() {
      // The start screen is always the real class's: a demo is entered from it.
      leaveDemo();
      S.mode = 'start';
      setTitle('Live class');
      paintBusy('Checking the live class…');
      var seq = ++S.seq;
      call('status').then(function (st) {
        if (seq !== S.seq || !isTeacher()) return;
        S.status = st;
        if (!st.configured) return paintSetup(true);
        paintStart();
      }, function (e) {
        if (seq !== S.seq) return;
        paintError(e, openTeacher);
      });
    }

    function paintBusy(text) {
      clear(S.body);
      var box = el('div', 'vcCenter');
      box.appendChild(el('div', 'vcSpinner'));
      box.appendChild(el('p', 'vcMuted', text));
      S.body.appendChild(box);
    }
    function paintError(e, retry) {
      clear(S.body);
      var box = el('div', 'vcCenter');
      box.appendChild(caption('div', 'vcBig', '⚠️'));
      box.appendChild(el('p', 'vcMsg', (e && e.message) || 'Something went wrong.'));
      if (retry) box.appendChild(btn('vcPrimary', 'Try again', null, retry));
      S.body.appendChild(box);
    }

    function paintSetup(first) {
      S.mode = 'setup';
      placeWindow();
      clear(S.body);
      var card = el('div', 'vcCard vcSetup');
      card.appendChild(el('h3', null, first ? 'Set up the live class' : '⚙ LiveKit keys'));
      var steps = el('ol', 'vcSteps');
      ['Sign in at cloud.livekit.io and create a project (any name, e.g. "Polymath Live").',
        'Open Settings → API Keys → Create key.',
        'Copy the URL (wss://…livekit.cloud), the API Key and the API Secret into the boxes below.'].forEach(function (t) { steps.appendChild(el('li', null, t)); });
      card.appendChild(steps);
      card.appendChild(el('p', 'vcMuted', 'The secret goes straight to the Ans Key server, encrypted. It is never kept in this page or shown again.'));
      var url = field(card, 'Project URL', 'wss://your-project.livekit.cloud', S.status && S.status.url || '');
      var key = field(card, 'API Key', 'APIxxxxxxxx', '');
      var secret = field(card, 'API Secret', 'Paste the secret', '');
      secret.type = 'password';
      secret.autocomplete = 'off';
      var msg = el('p', 'vcMsg');
      card.appendChild(msg);
      var row = el('div', 'vcRow');
      var save = btn('vcPrimary', 'Save and test', null, function () {
        msg.textContent = 'Checking the keys with LiveKit…';
        save.disabled = true;
        call('configure', { url: url.value, apiKey: key.value, apiSecret: secret.value }).then(function (res) {
          secret.value = '';
          S.status = Object.assign({}, S.status || {}, { configured: true, url: res.url, apiKey: res.apiKey });
          say('✓ LiveKit is connected.');
          paintStart();
        }, function (e) {
          save.disabled = false;
          msg.textContent = (e && e.message) || 'Those keys could not be saved.';
        });
      });
      row.appendChild(save);
      if (!first) row.appendChild(btn('', 'Back', null, paintStart));
      card.appendChild(row);
      if (S.status && S.status.configured) card.appendChild(el('p', 'vcMuted', 'Saved now: ' + (S.status.url || '') + ' · key ' + (S.status.apiKey || '')));
      S.body.appendChild(card);
      (S.status && S.status.url ? key : url).focus();
    }
    function field(parent, label, placeholder, value) {
      var lab = el('label', 'vcField');
      lab.appendChild(el('span', null, label));
      var input = el('input');
      input.type = 'text';
      input.placeholder = placeholder || '';
      input.value = value || '';
      input.spellcheck = false;
      input.autocapitalize = 'off';
      input.setAttribute('autocorrect', 'off');
      lab.appendChild(input);
      parent.appendChild(lab);
      return input;
    }

    function paintStart() {
      S.mode = 'start';
      placeWindow();
      clear(S.body);
      var card = el('div', 'vcCard vcStart');
      card.appendChild(withIcon(el('h3', 'vcHeading', 'Start the live class'), 'camera'));
      var st = S.status || {};
      if (st.open && st.lobby) {
        // 🛋 v1.239.0: children came early and opened the waiting room.
        card.appendChild(caption('p', 'vcMsg', '👋 Students are waiting for you' + (st.slotLabel || st.slot ? ' — ' + (st.slotLabel || st.slot) : '') + '. The waiting room opened by itself at ' + new Date(st.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '. Press Start class to join them.'));
      } else if (st.open) {
        card.appendChild(el('p', 'vcMsg', 'A class is running now' + (st.slotLabel || st.slot ? ' — ' + (st.slotLabel || st.slot) : '') + ', started ' + new Date(st.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.'));
      } else {
        card.appendChild(el('p', 'vcMuted', 'Students join from the Live class button in Ans Key, or from the class link. They choose their name from the lesson slot you pick here.'));
      }
      var lab = el('label', 'vcField');
      lab.appendChild(el('span', null, 'Lesson slot (whose names students see)'));
      var sel = el('select', 'vcSlotSel');
      sel.appendChild(new Option('Loading the class list…', ''));
      lab.appendChild(sel);
      card.appendChild(lab);
      var linkRow = el('div', 'vcLinkRow');
      var link = typeof env.classLink === 'function' ? env.classLink() : '';
      if (link) {
        var linkText = el('code', 'vcLink', link);
        linkRow.appendChild(el('span', 'vcMuted', 'Class link for students:'));
        linkRow.appendChild(linkText);
        linkRow.appendChild(action('', '⧉ Copy', 'Copy the class link', function () {
          copyText(link).then(function () { say('Class link copied.'); });
        }));
        card.appendChild(linkRow);
      }
      var row = el('div', 'vcRow');
      var go = action('vcPrimary vcGo', st.open && !st.lobby ? '▶ Rejoin the class' : '▶ Start class', null, function () { startClass(sel.value, false); });
      row.appendChild(go);
      if (st.open && st.lobby) {
        row.appendChild(btn('vcDanger', 'Close waiting room', 'Send the waiting students away (no lesson today)', function () { endClass(); }));
      } else if (st.open) {
        row.appendChild(btn('', 'Start a new class', 'End the running class and start a fresh one', function () {
          if (!root.confirm('Start a NEW class? Everyone in the running class is taken out of it.')) return;
          startClass(sel.value, true);
        }));
        row.appendChild(btn('vcDanger', 'End class', 'End the running class for everyone', function () { endClass(); }));
      }
      row.appendChild(action('', '🔗 Links & PINs', 'Every student\'s own join link, QR code and PIN', function () { openPasses(sel.value); }));
      row.appendChild(action('', '⚙ Keys', 'Change the LiveKit keys', function () { paintSetup(false); }));
      card.appendChild(row);
      pastPicker(card);
      // Settings that outlive one class: how early students may come in, and
      // whether the class is recorded.
      var opts = el('div', 'vcOpts');
      var early = el('label', 'vcOpt');
      early.appendChild(el('span', null, 'Students can join and wait'));
      var earlyIn = el('input');
      earlyIn.type = 'number'; earlyIn.min = '60'; earlyIn.max = '120'; earlyIn.step = '5'; earlyIn.className = 'vcEarly';
      // 🛋 v1.239.0: never under an hour (the server lifts anything lower).
      earlyIn.value = String(Math.max(60, st.settings && st.settings.earlyMin !== undefined ? st.settings.earlyMin : 60));
      early.appendChild(earlyIn);
      early.appendChild(el('span', null, 'minutes before their lesson starts'));
      earlyIn.addEventListener('change', function () {
        var n = Math.max(60, Math.min(120, Math.round(Number(earlyIn.value) || 0)));
        earlyIn.value = String(n);
        call('settings', { earlyMin: n }).then(function (r) {
          S.status = Object.assign({}, S.status || {}, { settings: r.settings });
          say('Students can now join ' + r.settings.earlyMin + ' minute' + (r.settings.earlyMin === 1 ? '' : 's') + ' before their lesson.');
        }, function (e) { say((e && e.message) || 'That setting could not be saved.'); });
      });
      opts.appendChild(early);
      var recLab = el('label', 'vcOpt');
      var recBox = el('input'); recBox.type = 'checkbox'; recBox.checked = S.prefs.record !== false; recBox.className = 'vcRecPref';
      recBox.addEventListener('change', function () { S.prefs.record = recBox.checked; savePrefs(); });
      recLab.appendChild(recBox);
      recLab.appendChild(el('span', null, 'Record the class (saved to Ans Key and put on the worksheet you teach from)'));
      opts.appendChild(recLab);
      // 👋 v1.226.0: guest sign-in on Ans Key's start screen (the server's switch).
      var guestLab = el('label', 'vcOpt');
      var guestBox = el('input'); guestBox.type = 'checkbox'; guestBox.className = 'vcGuestPref';
      guestBox.checked = !(st.settings && st.settings.guestOn === false);
      guestBox.addEventListener('change', function () {
        var want = guestBox.checked;
        call('settings', { guestOn: want }).then(function (r) {
          S.status = Object.assign({}, S.status || {}, { settings: r.settings });
          say(r.settings.guestOn ? 'Children in a lesson can now ask to join from Ans Key\'s start screen. You let each one in.' : 'Guest sign-in is off.');
        }, function (e) { guestBox.checked = !want; say((e && e.message) || 'That setting could not be saved.'); });
      });
      guestLab.appendChild(guestBox);
      guestLab.appendChild(el('span', null, 'Guest sign-in: during a lesson, children with no login tap their name on Ans Key\'s start screen (or add a name for the day) and press Request entry. A 🙋 pop-up on your screen lets you approve or decline each one.'));
      opts.appendChild(guestLab);
      // 🙋 v1.255.0: the 🔑 guest password (v1.227.0) is gone: the teacher
      // approves each child in the pop-up (guest-requests.js) instead.
      paintAttSettings(opts, st);
      card.appendChild(opts);
      S.body.appendChild(card);
      paintRecordings(card);
      paintDemoCard();
      Promise.resolve(typeof env.slots === 'function' ? env.slots() : []).then(function (slots) {
        clear(sel);
        var list = Array.isArray(slots) ? slots : [];
        if (!list.length) sel.appendChild(new Option('No lesson slots on the roster yet', ''));
        var guess = st.open && st.slot ? st.slot : typeof env.guessSlot === 'function' ? env.guessSlot() : '';
        // 📅 v1.257.0: the lesson on now, else the nearest one (never the first by accident).
        if (!(st.open && st.slot)) guess = defaultSlot(list, guess, now());
        S.slotList = list;
        list.forEach(function (s) {
          var name = typeof s === 'string' ? s : s.slot;
          var label = typeof s === 'object' && s.label ? s.label : name;
          var count = typeof s === 'object' && s.count ? ' · ' + s.count + ' student' + (s.count === 1 ? '' : 's') : '';
          var o = new Option(label + count, name);
          if (name === guess) o.selected = true;
          sel.appendChild(o);
        });
      }, function () { clear(sel); sel.appendChild(new Option('The class list could not be loaded', '')); });
    }
    // 📼 The classes recorded so far: from the lesson records (every device of
    // the teacher's), and this device's uploads still on their way.
    function paintRecordings(card) {
      if (typeof env.recordings !== 'function') return;
      var sec = el('div', 'vcRecs');
      sec.appendChild(el('h4', null, '📼 Recordings'));
      var list = el('div', 'vcRecList');
      list.appendChild(el('p', 'vcMuted', 'Loading…'));
      sec.appendChild(list);
      card.appendChild(sec);
      var seq = S.seq;
      Promise.resolve(env.recordings()).then(function (rows) {
        if (seq !== S.seq || S.mode !== 'start') return;
        // 🧪 A demo's recording is listed in the demo card, never here.
        var local = (env.recorder && typeof env.recorder.status === 'function' ? env.recorder.status() || [] : []).filter(function (j) { return !j.demo; });
        clear(list);
        var items = [];
        (Array.isArray(rows) ? rows : []).forEach(function (r) {
          (Array.isArray(r.videos) && r.videos.length ? r.videos : [null]).forEach(function (v) { items.push({ r: r, v: v }); });
        });
        local.forEach(function (j) {
          if (j.state === 'done') return;
          if (!items.some(function (it) { return it.v && it.v.id === j.id; })) items.push({ r: { epoch: j.epoch, slotLabel: j.slotLabel, startedAt: j.startedAt }, v: null, job: j });
        });
        items.sort(function (a, b) { return ((b.v && b.v.startedAt) || b.r.startedAt || 0) - ((a.v && a.v.startedAt) || a.r.startedAt || 0); });
        items = items.slice(0, 12);
        if (!items.length) { list.appendChild(el('p', 'vcMuted', 'No class has been recorded yet. Recordings appear here and on the worksheet.')); return; }
        items.forEach(function (it) {
          var row = el('div', 'vcRecRow');
          var when = (it.v && it.v.startedAt) || it.r.startedAt;
          row.appendChild(el('span', 'vcRecWhen', fmtDate(when) + ' · ' + new Date(when).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
          row.appendChild(el('span', 'vcRecWhat', it.r.slotLabel || 'Live class'));
          var job = it.job || local.filter(function (j) { return it.v === null && j.epoch === it.r.epoch && j.state !== 'done'; })[0];
          if (it.v && it.v.url) {
            row.appendChild(el('span', 'vcMuted', fmtRecClock(it.v.durationMs || 0)));
            var a = caption('a', 'vcBtn', '▶ Watch'); a.href = it.v.url; a.target = '_blank'; a.rel = 'noopener';
            row.appendChild(a);
            row.appendChild(action('', '⧉ Link', 'Copy the video link', function () { copyText(it.v.url).then(function () { say('Video link copied.'); }); }));
            // ⏳ v1.256.0: whether students get it (under 30 min: no; 30–60 min: after ✓ Approve).
            var LF = root.LiveClassFiling && root.LiveClassFiling.pure;
            var rel = LF ? LF.releaseWords(it.v) : '';
            if (rel) row.appendChild(el('span', 'vcRecRelease vcRecRel-' + LF.videoRelease(it.v), rel));
          } else if (job) {
            row.appendChild(el('span', 'vcRecUp', job.recording ? '⏺ recording now' : '☁ uploading from this device · ' + job.percent + '%'));
          } else {
            row.appendChild(el('span', 'vcMuted', 'not recorded'));
          }
          list.appendChild(row);
        });
      }, function () { if (seq === S.seq) { clear(list); list.appendChild(el('p', 'vcMuted', 'The recordings could not be loaded.')); } });
    }
    function copyText(text) {
      if (root.navigator && navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(function () { return fallbackCopy(text); });
      return Promise.resolve(fallbackCopy(text));
    }
    function fallbackCopy(text) {
      var ta = el('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      ta.remove();
    }

    function startClass(slot, fresh) {
      if (!isTeacher()) return;
      S.mode = 'joining';
      S.closeAtt = null;
      paintBusy(fresh ? 'Starting a new class…' : 'Opening the class…');
      var seq = ++S.seq;
      call('open', { slot: slot || '', fresh: !!fresh }).then(function (res) {
        if (seq !== S.seq || !isTeacher()) return;
        S.slot = res.slot || slot || ''; S.epoch = res.epoch; S.room_name = res.room;
        S.door = res.gate ? Object.assign({}, res.gate, { skew: Number(res.gate.now) ? Number(res.gate.now) - now() : 0 }) : null;
        S.slotLabel = res.slotLabel || slotLabelOf(S.slot);
        return loadSession(res).then(function () { return connect(res); });
      }).catch(function (e) {
        if (seq !== S.seq) return;
        S.mode = 'start';
        paintError(e, openTeacher);
      });
    }
    function slotLabelOf(id) {
      var hit = (S.slotList || []).filter(function (x) { return x && typeof x === 'object' && x.slot === id; })[0];
      return hit && hit.label ? hit.label : id || '';
    }
    /* ================================================================
       🧪 DEMO MODE — the teacher's window, and the demo students
       ================================================================ */
    // Swap the window's env for the demo's: from here every call, record,
    // photo, point and email goes through demoEnvOf's rules.
    function enterDemo() {
      if (S.demoAs) return;
      if (!S.demo) {
        dropPerVisit();
        env = demoEnvOf(baseEnv);
        S.demo = true;
      }
      if (S.win) placeWindow();
    }
    function leaveDemo() {
      if (S.demoAs) return;
      if (S.demo) {
        env = baseEnv;
        S.demo = false;
        dropPerVisit();
      }
      // A demo's record never stays in hand where a real save could reach it.
      if (S.session && S.session.demo) { resetLessonView(); S.session = null; }
      if (S.win) placeWindow();
    }
    // What was read for one kind of lesson is never carried into the other:
    // the progress book (a demo child must never be merged into it) and the
    // absences list.
    function dropPerVisit() {
      clearTimeout(S.saveTimer);
      S.progress = null; S.progressState = '';
      S.absences = null; S.absState = '';
      S.att = null;
    }
    function startDemo(fresh) {
      if (!isTeacher()) return;
      if (fresh && !root.confirm('Start a NEW demo? Your demo students in the running one are taken out of it.')) return;
      enterDemo();
      startClass('', !!fresh);
    }
    // End a demo that is running while the teacher is on the start screen.
    function endDemoIdle() {
      if (!isTeacher()) return;
      if (!root.confirm('End the demo? Every demo student window leaves it.')) return;
      closeKids();
      call('demo', { op: 'close' }).then(function () {
        say('🧪 The demo has ended.');
        S.status = Object.assign({}, S.status || {}, { demo: { open: false } });
        if (S.mode === 'start') paintStart();
      }, function (e) { say((e && e.message) || 'The demo could not be ended.'); });
    }
    function demoNameDraft() { return oneLine(S.demoNameDraft, LIMITS.name); }
    function demoLinkHere() {
      var base = typeof baseEnv.classLink === 'function' ? baseEnv.classLink() : '';
      return demoLink(base, demoNameDraft());
    }
    function paintDemoCard() {
      if (!isTeacher() || S.demoAs) return;
      var d = (S.status && S.status.demo) || {};
      var card = el('div', 'vcCard vcDemoCard');
      var head = el('div', 'vcDemoHead');
      head.appendChild(el('h3', null, '🧪 Demo mode'));
      head.appendChild(el('span', 'vcDemoBadge', d.open ? '● running · only you can see it' : 'only you can see it'));
      card.appendChild(head);
      card.appendChild(el('p', 'vcMuted', 'A practice class to try things freely, then join it yourself as one or more students — in a window here, in another tab, or on your phone signed in as you.'));
      var facts = el('ul', 'vcDemoFacts');
      ['Students never see it: nothing glows, no link or list shows it, and only your account can get in.',
        'No lesson time, slot, roster or PIN: it opens any time, as often as you like.',
        'No points, attendance, parent emails or progress — no real child’s record is touched.',
        'Recordings go to a hidden demo shelf below, never onto a worksheet, and are deleted after ' + DEMO_KEEP_DAYS + ' days.'
      ].forEach(function (t) { facts.appendChild(el('li', null, t)); });
      card.appendChild(facts);
      var nameLab = el('label', 'vcField vcDemoName');
      nameLab.appendChild(el('span', null, 'Demo student’s name (optional)'));
      var nameIn = el('input');
      nameIn.type = 'text'; nameIn.maxLength = LIMITS.name; nameIn.placeholder = 'Demo student 1';
      nameIn.value = S.demoNameDraft || '';
      nameIn.addEventListener('input', function () { S.demoNameDraft = nameIn.value; syncLink(); });
      nameLab.appendChild(nameIn);
      var row = el('div', 'vcRow');
      if (d.open) {
        row.appendChild(action('vcPrimary vcDemoGo', '▶ Rejoin the demo', 'Back into the demo that is running', function () { startDemo(false); }));
        row.appendChild(btn('', '↻ New demo', 'End the running demo and start an empty one', function () { startDemo(true); }));
        row.appendChild(btn('vcDanger', 'End demo', 'End the demo for every demo student', endDemoIdle));
      } else {
        row.appendChild(action('vcPrimary vcDemoGo', '🧪 Start demo', 'Open a practice class only you can see', function () { startDemo(false); }));
      }
      card.appendChild(row);
      card.appendChild(nameLab);
      var lr = el('div', 'vcLinkRow vcDemoLink');
      lr.appendChild(el('span', 'vcMuted', 'Join as a student in another tab, or on your phone signed in to this account:'));
      var code = el('code', 'vcDemoUrl', '');
      lr.appendChild(code);
      lr.appendChild(action('', '⧉ Copy', 'Copy the demo student link', function () {
        copyText(demoLinkHere()).then(function () { say('Demo student link copied. It only works signed in as you.'); });
      }));
      lr.appendChild(btn('', '↗ Open', 'Open a demo student in a new tab', function () {
        try { root.open(demoLinkHere(), '_blank', 'noopener'); } catch (e) {}
      }));
      var qrWrap = el('div', 'vcDemoQr');
      qrWrap.hidden = true;
      lr.appendChild(btn('', '▦ QR', 'Show a QR code for your phone', function () {
        qrWrap.hidden = !qrWrap.hidden;
        clear(qrWrap);
        if (!qrWrap.hidden) qrWrap.appendChild(qrNode(demoLinkHere(), 'vcQr'));
      }));
      card.appendChild(lr);
      card.appendChild(qrWrap);
      function syncLink() {
        code.textContent = demoLinkHere();
        if (!qrWrap.hidden) { clear(qrWrap); qrWrap.appendChild(qrNode(demoLinkHere(), 'vcQr')); }
      }
      syncLink();
      paintDemoRecs(card);
      S.body.appendChild(card);
      sweepDemo();
    }
    // 📼 The demo shelf: this teacher's demo recordings, hidden from everyone
    // else, each with how long it is kept and a 🗑.
    function demoStore() { return baseEnv.demo && typeof baseEnv.demo === 'object' ? baseEnv.demo : null; }
    function paintDemoRecs(card) {
      var store = demoStore();
      if (!store || typeof store.recordings !== 'function') return;
      var sec = el('div', 'vcRecs vcDemoRecs');
      var h = el('div', 'vcDemoHead');
      h.appendChild(el('h4', null, '📼 Demo recordings'));
      sec.appendChild(h);
      var list = el('div', 'vcRecList');
      list.appendChild(el('p', 'vcMuted', 'Loading…'));
      sec.appendChild(list);
      card.appendChild(sec);
      var seq = S.seq;
      Promise.resolve(store.recordings()).then(function (rows) {
        if (seq !== S.seq || S.mode !== 'start') return;
        var rec = baseEnv.recorder;
        var local = (rec && typeof rec.status === 'function' ? rec.status() || [] : []).filter(function (j) { return j.demo && j.state !== 'done'; });
        clear(list);
        var items = [];
        (Array.isArray(rows) ? rows : []).forEach(function (r) {
          (Array.isArray(r.videos) && r.videos.length ? r.videos : [null]).forEach(function (v) { items.push({ r: r, v: v }); });
        });
        local.forEach(function (j) {
          if (!items.some(function (it) { return it.v && it.v.id === j.id; })) items.push({ r: { epoch: j.epoch, startedAt: j.startedAt }, v: null, job: j });
        });
        items.sort(function (a, b) { return ((b.v && b.v.startedAt) || b.r.startedAt || 0) - ((a.v && a.v.startedAt) || a.r.startedAt || 0); });
        if (!items.length) { list.appendChild(el('p', 'vcMuted', 'Nothing recorded in a demo yet. Press ⏺ Record in a demo to try it.')); return; }
        if (typeof store.remove === 'function' && rows && rows.length) {
          h.appendChild(action('vcSmallBtn', '🗑 Delete all', 'Delete every demo recording and demo record now', function () {
            if (!root.confirm('Delete every demo recording now?')) return;
            Promise.all(rows.map(function (r) { return Promise.resolve(store.remove(r.epoch)).catch(function () {}); })).then(function () {
              say('🗑 Demo recordings deleted.');
              if (S.mode === 'start') paintStart();
            });
          }));
        }
        items.forEach(function (it) {
          var row = el('div', 'vcRecRow');
          var when = (it.v && it.v.startedAt) || it.r.startedAt;
          row.appendChild(el('span', 'vcRecWhen', fmtDate(when) + ' · ' + new Date(when).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
          row.appendChild(el('span', 'vcRecWhat', DEMO_LABEL + ' · ' + demoLeft(it.r.startedAt || when, now(), DEMO_KEEP_DAYS)));
          if (it.v && it.v.url) {
            row.appendChild(el('span', 'vcMuted', fmtRecClock(it.v.durationMs || 0)));
            var a = caption('a', 'vcBtn', '▶ Watch'); a.href = it.v.url; a.target = '_blank'; a.rel = 'noopener';
            row.appendChild(a);
          } else if (it.job) {
            row.appendChild(el('span', 'vcRecUp', it.job.recording ? '⏺ recording now' : '☁ uploading from this device · ' + it.job.percent + '%'));
          } else {
            row.appendChild(el('span', 'vcMuted', 'not recorded'));
          }
          if (!it.job && typeof store.remove === 'function') {
            row.appendChild(btn('', '🗑', 'Delete this demo now', function () {
              if (!root.confirm('Delete this demo and its recording now?')) return;
              Promise.resolve(store.remove(it.r.epoch)).then(function () {
                say('🗑 Deleted.');
                if (S.mode === 'start') paintStart();
              }, function (e) { say((e && e.message) || 'It could not be deleted.'); });
            }));
          }
          list.appendChild(row);
        });
      }, function () { if (seq === S.seq) { clear(list); list.appendChild(el('p', 'vcMuted', 'The demo recordings could not be loaded.')); } });
    }
    // Old demos go by themselves: once a visit, when the window first opens.
    function sweepDemo() {
      var store = demoStore();
      if (S.demoSwept || !store || typeof store.sweep !== 'function') return;
      S.demoSwept = true;
      Promise.resolve(store.sweep(DEMO_KEEP_DAYS)).then(function (n) {
        if (Number(n) > 0) say('🧹 ' + n + ' demo' + (n === 1 ? '' : 's') + ' older than ' + DEMO_KEEP_DAYS + ' days deleted.');
      }, function () { S.demoSwept = false; });
    }

    /* ---- the demo students on this page ---- */
    function liveKids() { S.kids = S.kids.filter(function (k) { return k && k.isOpen(); }); return S.kids; }
    function addDemoStudent(name, from) {
      if (S.demoAs) return null;
      if (role() !== 'teacher') { say('Only the teacher can join the demo.'); return null; }
      if (liveKids().length >= DEMO_HERE_MAX) { say('🧪 ' + DEMO_HERE_MAX + ' demo students is the most on one screen. Open another tab with ↗ for more.'); return null; }
      var n = demoSeatFree(S.kids.map(function (k) { return k.demoSeat(); }), from);
      if (!n) { say('Every demo seat is taken.'); return null; }
      var kidEnv = {};
      Object.keys(baseEnv).forEach(function (k) { kidEnv[k] = baseEnv[k]; });
      // A demo student is the teacher's own account in a STUDENT window.
      kidEnv.role = function () { return role() === 'teacher' ? 'student' : 'none'; };
      kidEnv.demoSeat = n;
      kidEnv.demoName = demoName(name, n);
      ['onMirror', 'button', 'recorder', 'startTab', 'passCode', 'trialCode', 'demo'].forEach(function (k) { kidEnv[k] = null; });
      kidEnv.onDemoLeave = function (seat) {
        S.kids = S.kids.filter(function (k) { return k.demoSeat() !== seat; });
        if (S.mode === 'live') paintControls();
      };
      var kid = create(kidEnv);
      S.kids.push(kid);
      kid.open();
      return kid;
    }
    function closeKids() {
      var list = S.kids.slice();
      S.kids = [];
      list.forEach(function (k) { try { k.close(); } catch (e) {} });
    }
    // `?live&demo` in another tab, or the teacher's phone: one demo student
    // window here, no teacher window.
    function demoHere(name) {
      if (S.demoAs) return null;
      return addDemoStudent(name, demoAwaySeat(Math.random()));
    }

    /* ---- a demo STUDENT window (S.demoAs) ---- */
    function openDemoStudent() {
      if (!S.demoAs) return;
      S.role = 'student';
      S.demo = true;
      S.kind = 'demo';
      S.mode = 'joining';
      placeWindow();
      setTitle(S.demoAs.name);
      paintBusy('Joining the demo as ' + S.demoAs.name + '…');
      blessAudio();
      var seq = ++S.seq;
      call('demo', { op: 'join', n: S.demoAs.n, name: S.demoAs.name }).then(function (res) {
        if (seq !== S.seq || S.mode !== 'joining') return;
        S.demoAs.name = res.name || S.demoAs.name;
        S.kind = 'demo'; S.rosterId = '';
        return connect(res);
      }).catch(function (e) {
        if (seq !== S.seq) return;
        S.mode = 'pick';
        if (e && e.code === 'demo_closed') return paintDemoClosed(e.message);
        paintError(e, openDemoStudent);
      });
    }
    function paintDemoClosed(message) {
      S.mode = 'ended';
      placeWindow();
      clear(S.body);
      var box = el('div', 'vcCenter vcWait');
      box.appendChild(caption('div', 'vcBig', '🧪'));
      box.appendChild(el('h3', null, 'The demo is not running'));
      box.appendChild(el('p', 'vcMuted', message || DEMO_WORDS.closed));
      var row = el('div', 'vcRow');
      row.appendChild(btn('vcPrimary', 'Try again', null, openDemoStudent));
      row.appendChild(btn('', 'Close', null, function () { close(); }));
      box.appendChild(row);
      S.body.appendChild(box);
    }
    function quietHere() { return !!(S.demoAs && S.prefs.quiet !== false); }
    function applyQuiet() {
      Object.keys(S.mediaEls).forEach(function (k) {
        var m = S.mediaEls[k];
        if (m && m.el && m.el.tagName === 'AUDIO') m.el.muted = quietHere();
      });
      if (S.room) showAudioGate(!S.room.canPlaybackAudio && !answerOnlyHere());
    }

    function resetLessonView() {
      clearTimeout(S.saveTimer); S.saveTimer = 0;
      clearTimeout(S.learnTimer); S.learnTimer = 0;
      S.reportOpen = ''; S.reviewId = ''; S.reviewing = false;
      S.reports = {}; S.sending = {}; S.mailAttempts = {};
      S.images = {}; S.pendingPhotos = {}; S.photoOwners = {}; S.photoWrites = {}; S.photoErrors = {};
      S.saveError = ''; S.learnState = null; S.learnAt = 0; S.learnPrinted = '';
      S.savedList = null; S.savedOpen = false; S.loadingSaved = false; S.savedRecipients = {}; S.focusQ = '';
      S.savedBrowser = null; S.peoplePanel = null; S.focusPerson = ''; S.questionFilter = null;
      S.tab = 'ask';
    }
    function loadSession(res) {
      resetLessonView();
      var fresh = emptySession(res.epoch, res.slot, res.startedAt);
      if (S.demo) fresh.demo = true;
      if (typeof env.loadSession !== 'function') { S.session = fresh; return Promise.resolve(); }
      return Promise.resolve(env.loadSession(res.epoch)).then(function (saved) {
        if (saved && Number(saved.epoch) === Number(res.epoch)) {
          S.session = Object.assign(fresh, saved, { people: saved.people || {}, answers: saved.answers || {}, questions: (saved.questions || []).map(cleanQuestion).filter(Boolean), notes: saved.notes || {},
            talk: cleanTalk(saved.talk), chat: cleanChat(saved.chat) });
          // Nobody is "here" until LiveKit says so again.
          Object.keys(S.session.people).forEach(function (k) { S.session = personLeft(S.session, k, now()); });
        } else {
          S.session = fresh;
        }
        S.session.slotLabel = S.slotLabel || S.session.slotLabel || '';
        if (S.demo) S.session.demo = true;
        S.reports = S.session.reportEdits || {};
        restorePhotoOwners(S.session);
      });
    }
    function saveSoon() {
      if (!isTeacher() || !S.session || S.saveTimer) return;
      S.saveTimer = setTimeout(saveNow, 1500);
    }
    function saveNow() {
      clearTimeout(S.saveTimer);
      S.saveTimer = 0;
      if (!S.session || !isTeacher() || typeof env.saveSession !== 'function') return Promise.resolve();
      // 🧪 A demo's record is saved only by the demo's store, a class's only by the class's.
      if (!!S.session.demo !== !!S.demo) return Promise.resolve();
      var snap = JSON.parse(JSON.stringify(S.session));
      Object.keys(S.photoErrors).forEach(function (ref) { savePicture(ref, S.images[ref]); });
      var revision = S.saveRevision = (S.saveRevision || 0) + 1;
      var jobs = Object.values(S.photoWrites).concat([env.saveSession(snap.epoch, snap)]);
      return Promise.all(jobs).then(function () {
        if (revision === S.saveRevision) S.saveError = '';
        return true;
      }, function (e) {
        if (revision === S.saveRevision && S.session && S.session.epoch === snap.epoch) {
          S.saveError = e.message || String(e);
          say('Could not save this lesson. ' + S.saveError);
          if (S.mode === 'ended') paintSide(true);
        }
        return false;
      });
    }

    function endClass() {
      if (!isTeacher()) return;
      if (!root.confirm(S.demo ? 'End the demo? Your demo student windows leave it too.' : 'End the class for everyone?')) return;
      if (S.demo) closeKids();
      broadcast({ t: 'end' });
      if (S.session) {
        S.session.endedAt = now();
        S.session.questions.forEach(function (q) { q.open = false; });
        autoCount(null, true);
        Object.keys(S.session.people).forEach(function (k) { S.session = personLeft(S.session, k, now()); });
      }
      var done = saveNow();
      stopAttTimer();
      var closeBody = S.session ? { epoch: S.session.epoch, joined: attJoinedMap(S.session), skip: S.att ? Object.keys(S.att.skip) : [] } : {};
      call('close', closeBody).then(function (r) {
        var d = r && r.attendance;
        if (!d || !d.taken) return;
        S.closeAtt = d;
        var caught = d.students.filter(function (x) { return x.catchup && !x.here; });
        if (caught.length) say('📚 Catch-up link emailed to the parents of ' + namesWords(caught) + '.');
        if (S.mode === 'ended') paintSide();
      }).catch(function (e) { say('The class could not be closed: ' + ((e && e.message) || e)); });
      S.leaving = true;
      disconnect();
      Promise.resolve(done).then(function () {
        // 📒 Every child's questions and mistakes, filed on their own record.
        learnSync(true);
        if (S.session && S.session.questions.length + Object.keys(S.session.people).length) {
          S.mode = 'ended';
          S.tab = 'reports';
          paintEnded();
        } else {
          S.mode = 'start';
          S.status = Object.assign({}, S.status || {}, { open: false });
          paintStart();
        }
      });
    }

    /* ---------- the student: wait → who are you? → join ---------- */
    function openStudent() {
      S.joinedFull = false;   // 🪟 v1.251.0: this opening's first join goes full size
      setTitle('Live class');
      paintBusy('Looking for your class…');
      var seq = ++S.seq;
      watchMirror();
      call('status').then(function (st) {
        if (seq !== S.seq) return;
        S.status = st;
        // 🎟 A trial booking's own link comes first: it names the child.
        var tcode = trialNow();
        if (tcode) return checkTrialCode(tcode);
        // 🔗 A personal link (or this device's remembered one) says who this
        // is: no list to search, one Join button.
        var code = passNow();
        if (code) return checkPassCode(code, st);
        if (!st.open) return tryLobby();
        loadRoster();
      }, function (e) { if (seq === S.seq) paintError(e, openStudent); });
    }
    function watchMirror() {
      if (S.mirrorOff || typeof env.onMirror !== 'function') return;
      S.mirrorOff = env.onMirror(function (m) {
        var open = !!(m && m.open);
        if (env.button) {
          var b = env.button();
          if (b) b.classList.toggle('vcLiveNow', open);
        }
        if (S.role === 'student' && S.mode === 'wait' && open) openStudent();
        // 📅 v1.257.0: the server moved this running class to the lesson that is
        // on (it had been opened for another day's lesson): the teacher's
        // window follows, and the door is open.
        if (isTeacher() && S.mode === 'live' && open && m.slot && S.epoch && Number(m.epoch) === Number(S.epoch) && m.slot !== S.slot && !S.demo) {
          S.slot = String(m.slot);
          S.slotLabel = slotLabelOf(S.slot);
          if (S.session) { S.session.slot = S.slot; S.session.slotLabel = S.slotLabel; }
          S.door = { open: true };
          say('Students arrived for ' + S.slotLabel + ', so this class now uses that lesson\'s list.');
          try { paintControls(); } catch (e) {}
        }
        // 🎟 A trial child waiting for THEIR class: any change may be it.
        if (S.role === 'student' && S.mode === 'trialwait') openStudent();
        // The teacher pressed "Let students in now", or started another class.
        if (S.role === 'student' && S.mode === 'gate' && (!open || m.letIn || m.lobby || Number(m.epoch) !== Number(S.gateEpoch))) openStudent();
      });
    }
    // 🚪 Too early for this lesson: when it starts, when the door opens, and
    // a count down to it. The door is the server's; this only waits for it.
    function paintGate(res) {
      var g = res.gate || {};
      // 📅 v1.257.0: a class open for another day's lesson is not this child's
      // door. Ask for the lesson on now instead (the server moves the class to
      // it when its waiting window is open) or count down to the next one.
      if (g.reason === 'other_day' && !S.demoAs && !S.demo) return tryLobby(trialNow(), res);
      paintGateCard(res);
    }
    function paintGateCard(res) {
      var g = res.gate || {};
      S.mode = 'gate';
      S.autoJoin = true;
      S.gateEpoch = res.epoch;
      placeWindow();
      clear(S.body);
      var box = el('div', 'vcCenter vcWait vcGateCard');
      box.appendChild(caption('div', 'vcBig', '⏳'));
      if (S.me && S.me.name && (passNow() || trialNow())) box.appendChild(el('p', 'vcHello', 'Hi ' + S.me.name + '!'));
      box.appendChild(el('h3', null, g.reason === 'other_day' ? 'This class is not on today' : 'Your lesson has not started yet'));
      if (res.slotLabel) box.appendChild(el('p', 'vcMsg', res.slotLabel));
      box.appendChild(el('p', 'vcMuted', g.message || 'Your teacher will let you in soon.'));
      var count = el('p', 'vcCountdown');
      box.appendChild(count);
      box.appendChild(btn('', 'Check again', null, openStudent));
      S.body.appendChild(box);
      // Counted on the SERVER's clock (a device clock can be wrong by hours).
      var skew = Number(g.now) ? Number(g.now) - now() : 0;
      var tick = function () {
        if (S.mode !== 'gate') return;
        var left = Number(g.opensAt) - (now() + skew);
        if (left <= 0) { openStudent(); return; }
        var mins = Math.ceil(left / 60000);
        count.textContent = left < 120000 ? 'Opening in ' + Math.ceil(left / 1000) + ' s' : mins < 120 ? 'Opening in ' + mins + ' min' : '';
        clearTimeout(S.waitTimer);
        S.waitTimer = setTimeout(tick, left < 120000 ? 1000 : 20000);
      };
      tick();
    }
    /* 🛋 THE WAITING ROOM (v1.239.0, Zhi Kai: "always allow students to join
       early to wait for the live lesson, without me starting it"). No class
       open? The child's visit asks the server to open the waiting room for
       the lesson on the timetable now (from an hour before it starts). Then
       they go straight in and wait there for the teacher, who walks into the
       same room. Too early: a count down to when it opens, and the page lets
       them in by itself, no refresh, no tap. The server decides everything. */
    function tryLobby(trialCode, gateRes) {
      // Just came back from the lobby and the class is still shut: wait.
      if (S.lobbyAt && now() - S.lobbyAt < 8000) return paintWait(S.lobbyNext || null);
      // 📅 An older server answers an other-day class with no next lesson: keep its own words.
      S.gateRes = gateRes || null;
      if (S.demoAs || S.demo) return paintWait(null);
      paintBusy('Opening the waiting room…');
      var seq = ++S.seq;
      var body = {};
      var tcode = trialCode || trialNow();
      if (tcode) body.trial = tcode;
      call('lobby', body).then(function (res) {
        if (seq !== S.seq || S.role !== 'student') return;
        S.lobbyAt = now();
        S.lobbyNext = res && res.next ? res.next : null;
        if (res && res.open && !res.wrongDay) {
          // 📅 An open class answering for another day (an older server): its own wait screen.
          if (!res.lobbyOpened && S.gateRes && !S.lobbyNext) { var gr = S.gateRes; S.gateRes = null; return paintGateCard(gr); }
          S.autoJoin = true; return openStudent();
        }
        paintWait(S.lobbyNext);
      }, function () {
        if (seq !== S.seq) return;
        // An older server (or a hiccup): the plain wait, which still opens by itself.
        paintWait(null);
      });
    }
    function paintWait(next) {
      S.mode = 'wait';
      S.autoJoin = true;
      placeWindow();
      clear(S.body);
      var box = el('div', 'vcCenter vcWait');
      box.appendChild(caption('div', 'vcBig', '⏳'));
      if (S.me && S.me.name && (passNow() || trialNow())) box.appendChild(el('p', 'vcHello', 'Hi ' + S.me.name + '!'));
      var n = next && Number(next.opensAt) ? next : null;
      box.appendChild(el('h3', null, n ? 'You are early!' : 'The class has not started yet'));
      if (n && n.label) box.appendChild(el('p', 'vcMsg', n.label));
      box.appendChild(el('p', 'vcMuted', n
        ? 'The waiting room opens an hour before the lesson. Keep this page open: it lets you in by itself.'
        : 'Keep this window open. It lets you in by itself as soon as the waiting room opens or your teacher starts the class.'));
      var count = el('p', 'vcCountdown');
      box.appendChild(count);
      box.appendChild(btn('', 'Check again', null, function () { S.lobbyAt = 0; openStudent(); }));
      S.body.appendChild(box);
      clearTimeout(S.waitTimer);
      if (n) {
        // Counted on the SERVER's clock (a device clock can be wrong by hours).
        var skew = Number(n.now) ? Number(n.now) - now() : 0;
        var tick = function () {
          if (S.mode !== 'wait') return;
          var left = Number(n.opensAt) - (now() + skew);
          if (left <= 0) { S.lobbyAt = 0; openStudent(); return; }
          // 📅 v1.257.0: a lesson days away says the day ("Opening Sat 19 Dec at 8:00am"), in Singapore time.
          count.textContent = openingWords(left, Number(n.opensAt), now() + skew);
          S.waitTimer = setTimeout(tick, left < 120000 ? 1000 : 20000);
        };
        tick();
      } else {
        S.waitTimer = setTimeout(function () { if (S.mode === 'wait' && !S.win.hidden) { S.lobbyAt = 0; openStudent(); } }, 30000);
      }
    }
    // 👨‍👩‍👧 v1.269.0: the family's children from the app (family-child.js), or [].
    function familyKids() {
      if (typeof env.familyChildren !== 'function') return [];
      var list = [];
      try { list = env.familyChildren() || []; } catch (e) { list = []; }
      return Array.isArray(list) ? list.filter(function (c) { return c && c.key && c.name; }).slice(0, 8) : [];
    }
    function loadRoster() {
      paintBusy('Getting the class list…');
      var seq = ++S.seq;
      call('roster').then(function (res) {
        if (seq !== S.seq) return;
        if (res.gate && res.gate.open === false) return paintGate(res);
        S.lists = res;
        S.slot = res.slot || '';
        // 🪪 v1.247.0: nobody picks a name off a list any more. The name in
        // class is the ACCOUNT's own student name, filled in for them, and the
        // child may type another. The server ties the account to its roster
        // entry; a name typed here never chooses whose record it is.
        S.accountName = oneLine(res.account || res.suggestTrial || '', 60);
        if (!S.nameTyped) S.nameDraft = S.accountName;
        // 🔎 v1.262.0: the class list is back to TAP, and a typed name is
        // matched to it (rankNames). The account's own child (the server's
        // link, never a guess) is chosen for them to start with.
        S.people = rosterPeople(res);
        S.accountId = typeof res.accountId === 'string' ? res.accountId : '';
        S.tapped = null;
        S.pick = null;
        if (S.pickTab !== 'pin') S.pickTab = 'me';
        paintPick();
      }, function (e) {
        if (seq !== S.seq) return;
        if (e && e.code === 'class_closed') return tryLobby();
        paintError(e, openStudent);
      });
    }

    function paintPick() {
      S.mode = 'pick';
      placeWindow();
      clear(S.body);
      var card = el('div', 'vcCard vcPick');
      card.appendChild(el('h3', null, 'Who are you?'));
      var slotText = (S.lists && S.lists.slotLabel) || S.slot;
      if (slotText) card.appendChild(el('p', 'vcMuted', slotText));
      if (S.passNote) card.appendChild(el('p', 'vcNote', S.passNote));
      var tabs = el('div', 'vcTabs');
      tabs.setAttribute('role', 'tablist');
      [['me', 'My name'], ['pin', '🔢 PIN']].forEach(function (t) {
        var on = (S.pickTab === 'pin') === (t[0] === 'pin');
        var b = action('vcTab' + (on ? ' on' : ''), t[1], null, function () {
          S.pickTab = t[0];
          S.pick = null;
          paintPick();
        });
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        tabs.appendChild(b);
      });
      card.appendChild(tabs);

      var pane = el('div', 'vcPickPane');
      card.appendChild(pane);
      var confirm = btn('vcPrimary vcConfirm', 'Join', null, function () {
        if (!S.pick) return;
        joinAsStudent(S.pick, false);
      });

      function syncConfirm() {
        confirm.disabled = !S.pick;
        confirm.textContent = S.pick ? 'Join as ' + S.pick.name
          : S.nameMany ? 'Tap your name above' : 'Tap or type your name';
      }

      if (S.pickTab === 'pin') {
        paintPinPane(pane, confirm);
      } else {
        paintFindName(pane, confirm, syncConfirm);
      }
      var foot = el('div', 'vcPickFoot');
      if (urlZoom() && !S.prefs.answerOnly) { S.prefs.answerOnly = true; savePrefs(); }
      foot.appendChild(zoomChoice());
      if (S.pickTab !== 'pin') foot.appendChild(confirm);
      card.appendChild(foot);
      if (S.pickTab !== 'pin') syncConfirm();
      S.body.appendChild(card);
    }

    /* 🔎 v1.262.0 — "Who are you?": tap your name, or type it.
       The box starts with the account's own name. Below it, the class list
       (this lesson's children; typing searches every class, a make-up shows
       its own lesson). A typed name is matched as they type: ONE clear match
       is chosen for them and named on the Join button ("✓ Found you"), near
       ones wait for a tap ("Is one of these you?"), and a name nowhere on
       the list still joins, as a new student the teacher sees as Trial. */
    function paintFindName(pane, confirm, syncConfirm) {
      pane.appendChild(el('p', 'vcMuted', 'Tap your name, or type it. Spelling slips are fine: we will find you.'));
      // 👨‍👩‍👧 v1.269.0: one parent login, several children. "Joining for"
      // puts the child's name in the box (and switches Ans Key to that
      // child); the name is then matched to the class list as if typed.
      var family = familyKids();
      var famRow = null;
      if (family.length > 1) {
        famRow = el('div', 'vcFamily');
        famRow.setAttribute('role', 'group');
        famRow.setAttribute('aria-label', 'Which child is joining?');
        famRow.appendChild(el('span', 'vcFamilyLabel', 'Joining for'));
        if (!S.famKey) S.famKey = typeof env.familyChild === 'function' ? String(env.familyChild() || '') : '';
        family.forEach(function (c) {
          var on = c.key === S.famKey;
          var b = btn('vcFamilyKid' + (on ? ' on' : ''), (on ? '✓ ' : '') + c.label, 'Join as ' + c.name, function () {
            S.famKey = c.key;
            if (typeof env.pickChild === 'function') { try { env.pickChild(c.key); } catch (e) { /* the app's own switch is a bonus */ } }
            nameIn.value = c.name;
            S.tapped = null;
            famPaint();
            paint();
          });
          b.dataset.child = c.key;
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
          famRow.appendChild(b);
        });
        pane.appendChild(famRow);
      }
      function famPaint() {
        if (!famRow) return;
        Array.prototype.forEach.call(famRow.querySelectorAll('.vcFamilyKid'), function (b) {
          var on = b.dataset.child === S.famKey;
          var kid = null;
          family.forEach(function (c) { if (c.key === b.dataset.child) kid = c; });
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
          b.textContent = (on ? '✓ ' : '') + (kid ? kid.label : '');
        });
      }
      var nameIn = field(pane, 'Your name', 'Type your name', S.nameDraft || '');
      nameIn.classList.add('vcNameInput');
      nameIn.autocapitalize = 'words';
      nameIn.maxLength = 60;
      nameIn.setAttribute('enterkeyhint', 'go');
      nameIn.setAttribute('aria-describedby', 'vcFindNote');
      var note = el('p', 'vcFindNote');
      note.id = 'vcFindNote';
      note.setAttribute('aria-live', 'polite');
      pane.appendChild(note);
      var list = el('div', 'vcNameList');
      list.setAttribute('role', 'group');
      list.setAttribute('aria-label', 'Names on the class list');
      pane.appendChild(list);

      function people() { return Array.isArray(S.people) ? S.people : []; }
      function byId(id) { var hit = null; people().forEach(function (p) { if (p.id === id) hit = p; }); return hit; }
      // A roster child as a pick. The account's own child keeps the account's name.
      function rosterPick(p) {
        var own = S.accountId && p.id === S.accountId && S.accountName;
        return { kind: p.kind === 'makeup' ? 'makeup' : 'roster', id: p.id, name: own ? S.accountName : p.name, label: own ? S.accountName : p.label || p.name };
      }
      function typedPick(v) { return { kind: 'account', name: v, label: v }; }
      function whereWords(p) { return p.kind === 'makeup' ? 'Make-up' + (p.where ? ' · ' + p.where : '') : ''; }
      function row(p, chosen, cls, text, sub, onTap) {
        var b = btn('vcNameRow' + (cls ? ' ' + cls : '') + (chosen ? ' on' : ''), '', null, onTap);
        b.setAttribute('aria-pressed', chosen ? 'true' : 'false');
        b.appendChild(el('span', 'vcNameRowName', text));
        if (sub) b.appendChild(el('span', 'vcNameRowSub', sub));
        b.appendChild(el('span', 'vcNameRowTick', chosen ? '✓' : ''));
        if (p) b.dataset.id = p.id;
        list.appendChild(b);
        return b;
      }

      function paint() {
        var v = oneLine(nameIn.value, 60);
        S.nameDraft = v;
        S.nameTyped = v !== S.accountName;
        S.nameMany = false;
        clear(list);
        var shown = [], pick = null, words = '', tone = '';
        var mine = people().filter(function (p) { return p.mine; });
        var letters = nameTokens(v).join('').length;
        // A tap is the child's own answer: it stands until they type again.
        var tappedNew = !!(S.tapped && S.tapped.typed && S.tapped.text === v && letters >= 2);
        var tapped = S.tapped && !S.tapped.typed && S.tapped.text === v ? byId(S.tapped.id) : null;
        var own = !S.nameTyped && S.accountId ? byId(S.accountId) : null;
        if (tappedNew) {
          pick = typedPick(v);
          shown = rankNames(v, people()).rows;
          words = 'You will join as "' + v + '", a new student.';
          tone = 'new';
        } else if (tapped) {
          pick = rosterPick(tapped);
          shown = letters >= 2 ? rankNames(v, people()).rows : mine;
          if (!shown.some(function (p) { return p.id === tapped.id; })) shown = [tapped].concat(shown);
          words = '✓ You chose ' + pick.label + (tapped.kind === 'makeup' ? ' (' + whereWords(tapped) + ')' : '') + '.';
          tone = 'ok';
        } else if (own) {
          // The server's own link from this account to its child.
          pick = rosterPick(own);
          shown = mine.some(function (p) { return p.id === own.id; }) ? mine : [own].concat(mine);
          words = '✓ This is you: ' + pick.label + (own.kind === 'makeup' ? ' (' + whereWords(own) + ')' : '') + '. Not you? Tap your name or type it.';
          tone = 'ok';
        } else if (letters < 2) {
          shown = mine;
          words = mine.length ? 'Tap your name below, or type it.' : 'Type your name (first name and surname).';
        } else {
          var r = rankNames(v, people(), { strict: !S.nameTyped });
          shown = r.rows;
          if (r.best) {
            pick = rosterPick(r.best);
            words = '✓ Found you: ' + pick.label + (r.best.kind === 'makeup' ? ' (' + whereWords(r.best) + ')' : '') + '. Not you? Tap your name below.';
            tone = 'ok';
          } else if (r.rows.length) {
            S.nameMany = true;
            words = r.rows.length > 1 ? 'Which one are you? Tap your name.' : 'Is this you? Tap your name to choose it.';
            tone = 'ask';
          } else {
            pick = typedPick(v);
            words = 'We could not find "' + v + '" on the class list. You can still join: your teacher will see you as a new student.';
            tone = 'new';
          }
        }
        note.textContent = words;
        note.className = 'vcFindNote' + (tone ? ' ' + tone : '');
        shown.forEach(function (p) {
          var chosen = !!(pick && pick.kind !== 'account' && pick.id === p.id);
          row(p, chosen, p.kind === 'makeup' ? 'other' : '', p.label || p.name, whereWords(p), function () {
            S.tapped = { id: p.id, text: oneLine(nameIn.value, 60) };
            paint();
          });
        });
        // A name nowhere on the list can always join as typed.
        if (letters >= 2 && shown.length && (S.nameTyped || !S.accountId)) {
          var nb = row(null, !!(pick && pick.kind === 'account'), 'new', '➕ My name is not here: join as "' + v + '"', 'Your teacher will see you as a new student', function () {
            S.tapped = { id: '', typed: true, text: oneLine(nameIn.value, 60) };
            paint();
          });
          nb.dataset.new = '1';
        }
        S.pick = pick;
        syncConfirm();
      }
      nameIn.addEventListener('input', function () { S.tapped = null; paint(); });
      nameIn.addEventListener('focus', function () { if (!S.nameTyped && S.accountName && nameIn.value === S.accountName && !phone()) nameIn.select(); });
      nameIn.addEventListener('keydown', function (e) { if (e.key === 'Enter' && S.pick) confirm.click(); });
      paint();
      if (!phone() && !S.accountName && !S.accountId) setTimeout(function () { nameIn.focus(); }, 0);
    }

    function joinAsStudent(pick, takeover) {
      if (S.role !== 'student') return;
      S.mode = 'joining';
      paintBusy('Joining the class as ' + (pick.label || pick.name) + '…');
      blessAudio();
      var seq = ++S.seq;
      // 🪪 v1.247.0: the name typed (or the account's own) rides every join.
      var body = pick.kind === 'pass' ? { kind: 'pass', code: pick.code, name: pick.typed || undefined }
        : pick.kind === 'trialpass' ? { kind: 'trialpass', code: pick.code, name: pick.typed || undefined }
        : { kind: pick.kind, id: pick.kind === 'account' ? undefined : pick.id, name: pick.kind === 'trial' || pick.kind === 'account' ? pick.name : undefined };
      call('token', { pick: body, takeover: !!takeover }).then(function (res) {
        if (seq !== S.seq) return;
        if (pick.kind === 'trialpass') {
          writeJson(local(), PICK_KEY, { kind: 'trial', id: '', name: res.name || pick.name || '', epoch: 0 });
        } else if (pick.kind === 'pass') {
          rememberPass(res.code || pick.code, res.name || pick.name);
          writeJson(local(), PICK_KEY, { kind: res.kind === 'makeup' ? 'makeup' : 'roster', id: res.rosterId || '', name: '', epoch: 0 });
        } else {
          writeJson(local(), PICK_KEY, { kind: pick.kind, id: pick.kind === 'account' ? '' : (pick.id || ''), name: pick.kind === 'trial' || pick.kind === 'account' ? pick.name : '', epoch: 0 });
        }
        S.kind = res.kind; S.rosterId = res.rosterId || '';
        return connect(res);
      }).catch(function (e) {
        if (seq !== S.seq) return;
        if (e && e.code === 'already_in') return paintAlreadyIn(pick, e.message);
        if (e && e.code === 'class_closed') return paintWait();
        // 🔗 A link that was replaced, or a child no longer on the list: back
        // to choosing a name, saying why.
        if (pick.kind === 'pass' && e && (e.code === 'pass_unknown' || e.code === 'not_on_roster')) {
          forgetPass(); S.passNote = e.message; return loadRoster();
        }
        if (pick.kind === 'pass' && e && e.code === 'not_yet') return openStudent();
        // 🎟 Not their class yet, or the door shut: wait again; an ended or
        // cancelled trial says so in words.
        if (pick.kind === 'trialpass' && e && (e.code === 'not_yet' || e.code === 'trial_other_class')) return openStudent();
        if (pick.kind === 'trialpass' && e && /^trial_/.test(e.code || '')) return paintTrialStop(e.message);
        // Before the lesson time: the roster says when (a make-up child's own
        // lesson later today is told in words, with the list to go back to).
        if (e && e.code === 'not_yet' && pick.kind !== 'makeup') return loadRoster();
        S.mode = 'pick';
        paintError(e, function () { paintPick(); });
      });
    }
    function paintAlreadyIn(pick, message) {
      S.mode = 'pick';
      clear(S.body);
      var card = el('div', 'vcCard vcCenter');
      card.appendChild(caption('div', 'vcBig', '🤔'));
      card.appendChild(el('p', 'vcMsg', message || (pick.name + ' is already in the class on another device.')));
      card.appendChild(el('p', 'vcMuted', 'Only press "Yes" if you really are ' + (pick.label || pick.name) + '. The other device will leave the class.'));
      var row = el('div', 'vcRow');
      row.appendChild(btn('vcPrimary', "Yes, it's me — join here", null, function () { joinAsStudent(pick, true); }));
      row.appendChild(btn('', 'No, choose again', null, function () {
        S.pick = null;
        if (pick.kind === 'pass') { forgetPass(); S.passOff = true; return loadRoster(); }
        if (pick.kind === 'trialpass') { S.trialOff = true; S.me = null; return openStudent(); }
        paintPick();
      }));
      card.appendChild(row);
      S.body.appendChild(card);
    }

    /* ================================================================
       🎟 A TRIAL STUDENT'S OWN LIVE LINK (v1.219.0)
       polymathlc.com.sg/trial gives each trial booking one link for its
       lesson: `?live&trial=<BOOKING>.<mac>`. It names the child (from the
       booking), opens only their own class on their own lesson day, and
       joins them as a Trial student. The server checks everything.
       ================================================================ */
    function urlTrial() {
      if (typeof env.trialCode === 'function') return cleanTrialCode(env.trialCode());
      try { return trialFromSearch(root.location && root.location.search); } catch (e) { return ''; }
    }
    function trialNow() { return S.trialOff ? '' : urlTrial(); }
    function checkTrialCode(code) {
      paintBusy('Checking your trial lesson link…');
      var seq = ++S.seq;
      call('trial', { code: code }).then(function (res) {
        if (seq !== S.seq || S.role !== 'student') return;
        S.me = res.me || null;
        if (!res.open) return tryLobby(code);
        if (res.gate && res.gate.open === false) return paintGate(res);
        if (res.wrongClass) return paintTrialWait(res);
        paintTrialMe(res, code);
      }, function (e) {
        if (seq !== S.seq) return;
        if (e && e.code === 'teacher_pass') { S.trialOff = true; return paintError(e, null); }
        if (e && /^trial_/.test(e.code || '')) return paintTrialStop(e.message);
        paintError(e, openStudent);
      });
    }
    // 🛋 v1.239.0: a child who was waiting (count down, "not started yet", the
    // waiting room opening) goes in by themselves: the Join button presses
    // itself after a moment, unless they tap "Not me" or Join first.
    function autoGo(card, go) {
      if (!S.autoJoin || S.demoAs) return;
      S.autoJoin = false;
      var mode = S.mode, seq = S.seq;
      card.appendChild(el('p', 'vcMuted vcAutoGo', 'Taking you in…'));
      setTimeout(function () { if (S.mode === mode && S.seq === seq && go.isConnected) go.click(); }, 1500);
    }
    // "Hi Bella!" — one Join button for the trial lesson.
    function paintTrialMe(res, code) {
      S.mode = 'me';
      S.slot = res.slot || '';
      placeWindow();
      clear(S.body);
      var me = res.me || {};
      var card = el('div', 'vcCard vcCenter vcMe');
      card.appendChild(caption('div', 'vcBig', '👋'));
      card.appendChild(el('p', 'vcHello', 'Hi ' + (me.name || 'there') + '!'));
      card.appendChild(el('h3', 'vcMeName', 'Your trial lesson is on'));
      if (res.slotLabel) card.appendChild(el('p', 'vcMsg', res.slotLabel));
      card.appendChild(el('p', 'vcMuted', 'Press Join, then Allow the camera and microphone when your browser asks.'));
      if (urlZoom()) { S.prefs.answerOnly = true; savePrefs(); }
      card.appendChild(zoomChoice());
      var go = action('vcPrimary vcGo', '▶ Join the class', null, function () {
        joinAsStudent({ kind: 'trialpass', code: code, name: me.name || '', label: me.name || '' }, false);
      });
      card.appendChild(go);
      autoGo(card, go);
      card.appendChild(btn('vcLinkBtn', 'Not me — choose my name', 'This is not your trial link', function () {
        S.trialOff = true; S.me = null; openStudent();
      }));
      S.body.appendChild(card);
      if (!phone()) setTimeout(function () { try { go.focus(); } catch (e) {} }, 0);
    }
    // Another class is on: their own lesson lets them in when it starts.
    function paintTrialWait(res) {
      S.mode = 'trialwait';
      S.autoJoin = true;
      placeWindow();
      clear(S.body);
      var box = el('div', 'vcCenter vcWait');
      box.appendChild(caption('div', 'vcBig', '⏳'));
      if (S.me && S.me.name) box.appendChild(el('p', 'vcHello', 'Hi ' + S.me.name + '!'));
      box.appendChild(el('h3', null, 'Your trial lesson has not started yet'));
      if (S.me && S.me.lesson) box.appendChild(el('p', 'vcMsg', S.me.lesson));
      box.appendChild(el('p', 'vcMuted', res.wrongClass || 'Keep this window open. It lets you in when your lesson starts.'));
      box.appendChild(btn('', 'Check again', null, openStudent));
      S.body.appendChild(box);
      clearTimeout(S.waitTimer);
      S.waitTimer = setTimeout(function () { if (S.mode === 'trialwait' && !S.win.hidden) openStudent(); }, 30000);
    }
    // The link has ended, is not for today, or was cancelled: say so.
    function paintTrialStop(message) {
      S.mode = 'trialstop';
      placeWindow();
      clear(S.body);
      var box = el('div', 'vcCenter vcWait');
      box.appendChild(caption('div', 'vcBig', '📅'));
      box.appendChild(el('h3', null, 'This trial lesson link is not open now'));
      box.appendChild(el('p', 'vcMuted', message || 'Use the Zoom link in your email instead.'));
      box.appendChild(btn('', 'Check again', null, openStudent));
      S.body.appendChild(box);
    }

    /* ================================================================
       🔗 PERSONAL LINKS AND PINs (v1.210.0)
       A child's own link (`?live=<code>`) or their four-digit PIN names
       them: no list to search. The server checks every code and every PIN;
       nothing here decides who anyone is. The code is kept on this device
       so the next lesson is "You are Amy Tan — Join", one tap.
       ================================================================ */
    function urlPass() {
      if (typeof env.passCode === 'function') return cleanPassCode(env.passCode());
      try { return passFromSearch(root.location && root.location.search); } catch (e) { return ''; }
    }
    function storedPass() {
      var p = readJson(local(), PASS_KEY, null);
      return p && typeof p === 'object' ? { code: cleanPassCode(p.code), name: oneLine(p.name, LIMITS.name) } : { code: '', name: '' };
    }
    // The code to use now: "Not me" switches both off for this visit.
    function passNow() {
      if (S.passOff) return '';
      return urlPass() || storedPass().code;
    }
    function rememberPass(code, name) {
      var c = cleanPassCode(code);
      if (!c) return;
      writeJson(local(), PASS_KEY, { code: c, name: oneLine(name, LIMITS.name), at: now() });
    }
    function forgetPass() {
      try { var l = local(); if (l) l.removeItem(PASS_KEY); } catch (e) {}
      S.me = null;
    }
    function checkPassCode(code, st) {
      paintBusy('Checking your class link…');
      var seq = ++S.seq;
      call('pass', { code: code }).then(function (res) {
        if (seq !== S.seq || S.role !== 'student') return;
        // 🪪 v1.247.0: a link REMEMBERED on this device (not one in the
        // address) for a child who is plainly not this account's is another
        // child's, left on a shared device. Forget it and ask for the name.
        if (code !== urlPass() && res.me && strangerPass(res.account, res.me.listName || res.me.name)) {
          forgetPass(); S.passOff = true; S.passNote = '';
          return res.open === false ? tryLobby() : loadRoster();
        }
        S.me = res.me || null;
        if (res.me && res.me.name) rememberPass(res.code || code, res.me.name);
        if (!res.open) return tryLobby();
        if (res.gate && res.gate.open === false) return paintGate(res);
        paintMe(res);
      }, function (e) {
        if (seq !== S.seq) return;
        if (e && (e.code === 'pass_unknown' || e.code === 'not_on_roster')) {
          forgetPass();
          S.passOff = true;
          S.passNote = e.message;
          return st && st.open === false ? tryLobby() : loadRoster();
        }
        if (e && e.code === 'class_closed') return tryLobby();
        if (e && e.code === 'teacher_pass') { S.passOff = true; return paintError(e, null); }
        paintError(e, openStudent);
      });
    }
    // "You are Amy Tan" — one Join button, and a way out for the wrong device.
    function paintMe(res) {
      S.mode = 'me';
      S.slot = res.slot || '';
      placeWindow();
      clear(S.body);
      var me = res.me || {};
      var card = el('div', 'vcCard vcCenter vcMe');
      card.appendChild(caption('div', 'vcBig', '👋'));
      card.appendChild(el('p', 'vcMuted', 'You are'));
      card.appendChild(el('h3', 'vcMeName', me.name || 'a student'));
      // 🪪 v1.247.0: the name in class is theirs to change.
      var nameIn = field(card, 'Your name in class', 'e.g. Bella Koh', S.meName || me.name || '');
      nameIn.classList.add('vcNameInput');
      nameIn.autocapitalize = 'words';
      nameIn.maxLength = 60;
      if (res.slotLabel) card.appendChild(el('p', 'vcMsg', res.slotLabel));
      if (me.kind === 'makeup') card.appendChild(el('p', 'vcMuted', 'A make-up lesson' + (me.home ? ' (your class: ' + me.home + ')' : '') + '.'));
      var code = cleanPassCode(res.code) || passNow();
      // 📱 In the Zoom room? Then this phone only answers (a `&zoom` link
      // ticks it; the choice is remembered on the device).
      if (urlZoom()) { S.prefs.answerOnly = true; savePrefs(); }
      card.appendChild(zoomChoice());
      var go = action('vcPrimary vcGo', '▶ Join the class', null, function () {
        var typed = oneLine(nameIn.value, 60);
        var name = typed.length >= 2 ? typed : (me.name || '');
        joinAsStudent({ kind: 'pass', code: code, name: name, label: name, typed: typed.length >= 2 && typed !== me.name ? typed : '' }, false);
      });
      var touched = false;
      nameIn.addEventListener('input', function () {
        S.meName = nameIn.value;
        // Typing stops "Taking you in…": they are still choosing.
        if (!touched) { touched = true; S.seq++; var a = card.querySelector('.vcAutoGo'); if (a) a.remove(); }
      });
      nameIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') go.click(); });
      card.appendChild(go);
      autoGo(card, go);
      card.appendChild(btn('vcLinkBtn', 'Not me — choose my name', 'This is not your device or not your name', function () {
        forgetPass(); S.passOff = true; S.passNote = ''; loadRoster();
      }));
      S.body.appendChild(card);
      if (!phone()) setTimeout(function () { try { go.focus(); } catch (e) {} }, 0);
    }
    // True when a remembered link's child shares no word of their name with
    // this account's own student name (and the account has a name at all).
    function strangerPass(account, listName) {
      var words = function (v) { return String(v || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(function (w) { return w.length >= 2; }); };
      var mine = words(account);
      if (!mine.length) return false;
      var theirs = words(listName);
      return !theirs.some(function (w) { return mine.indexOf(w) >= 0; });
    }
    function urlZoom() {
      try { return zoomFromSearch(root.location && root.location.search); } catch (e) { return false; }
    }
    // The "I'm in Zoom" switch on the join card.
    function zoomChoice() {
      var lab = el('label', 'vcZoomPick');
      var box = el('input');
      box.type = 'checkbox';
      box.checked = !!S.prefs.answerOnly;
      box.addEventListener('change', function () { S.prefs.answerOnly = !!box.checked; savePrefs(); });
      lab.appendChild(box);
      lab.appendChild(el('span', '', '📱 I’m in the Zoom meeting — just answer questions on this phone'));
      return lab;
    }
    // 🔢 The PIN tab: four numbers, checked by the server (and counted).
    function paintPinPane(pane) {
      pane.appendChild(el('p', 'vcMuted', 'Your teacher gave you a four-number PIN. Type it here.'));
      var form = el('div', 'vcPinRow');
      var input = el('input', 'vcPinIn');
      input.type = 'text';
      input.inputMode = 'numeric';
      input.autocomplete = 'off';
      input.maxLength = 4;
      input.pattern = '[0-9]*';
      input.placeholder = '• • • •';
      input.value = S.pinDraft || '';
      input.setAttribute('aria-label', 'Your four-number PIN');
      var go = btn('vcPrimary', 'Check my PIN', null, function () { submit(); });
      form.appendChild(input);
      form.appendChild(go);
      pane.appendChild(form);
      var msg = el('p', 'vcPinMsg', S.pinMsg || '');
      msg.setAttribute('role', 'status');
      pane.appendChild(msg);
      function sync() {
        var v = cleanPinInput(input.value);
        if (v !== input.value) input.value = v;
        S.pinDraft = v;
        go.disabled = v.length !== 4 || S.pinBusy;
      }
      function submit() {
        sync();
        if (S.pinDraft.length !== 4 || S.pinBusy) return;
        S.pinBusy = true; go.disabled = true;
        msg.textContent = 'Checking…';
        var seq = ++S.seq;
        call('pass', { pin: S.pinDraft }).then(function (res) {
          S.pinBusy = false;
          if (seq !== S.seq || S.role !== 'student') return;
          S.pinDraft = ''; S.pinMsg = '';
          S.passOff = false; S.passNote = '';
          S.me = res.me || null;
          if (res.code) rememberPass(res.code, res.me && res.me.name);
          if (res.gate && res.gate.open === false) return paintGate(res);
          paintMe(res);
        }, function (e) {
          S.pinBusy = false;
          if (seq !== S.seq) return;
          S.pinMsg = (e && e.message) || 'That PIN could not be checked.';
          msg.textContent = S.pinMsg;
          if (e && e.code === 'class_closed') return paintWait();
          input.value = ''; sync();
          try { input.focus(); } catch (x) {}
        });
      }
      input.addEventListener('input', sync);
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
      sync();
      setTimeout(function () { try { input.focus(); } catch (e) {} }, 0);
    }

    /* ---------- the teacher's list of links and PINs ---------- */
    function linkFor(code) {
      var base = typeof env.classLink === 'function' ? env.classLink() : '';
      return passLink(base, code);
    }
    function zoomFor(code) {
      var base = typeof env.classLink === 'function' ? env.classLink() : '';
      return zoomLink(base, code);
    }
    function studyFor(code) {
      var base = typeof env.classLink === 'function' ? env.classLink() : '';
      return studyLink(base, code);
    }
    function qrNode(text, cls) {
      var matrix = null;
      try { matrix = typeof env.qrMatrix === 'function' ? env.qrMatrix(text) : null; } catch (e) { matrix = null; }
      if (!matrix || !matrix.length) return el('p', 'vcMuted', 'QR codes are not available here — copy the link instead.');
      return qrSvgNode(root.document, matrix, cls);
    }
    function qrSvgNode(doc, matrix, cls) {
      var NS = 'http://www.w3.org/2000/svg';
      var q = qrPath(matrix);
      var svg = doc.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 ' + q.size + ' ' + q.size);
      svg.setAttribute('shape-rendering', 'crispEdges');
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', 'QR code');
      if (cls) svg.setAttribute('class', cls);
      var bg = doc.createElementNS(NS, 'rect');
      bg.setAttribute('width', String(q.size)); bg.setAttribute('height', String(q.size)); bg.setAttribute('fill', '#fff');
      var path = doc.createElementNS(NS, 'path');
      path.setAttribute('fill', '#111'); path.setAttribute('d', q.d);
      svg.appendChild(bg); svg.appendChild(path);
      return svg;
    }
    function openPasses(slot) {
      if (!isTeacher()) return;
      S.mode = 'passes';
      S.pv = { rows: S.pv && S.pv.rows || null, slot: slot || (S.pv && S.pv.slot) || '', query: '', qr: {} };
      setTitle('Live class — links and PINs');
      paintBusy('Getting every student\'s link…');
      var seq = ++S.seq;
      call('passes').then(function (res) {
        if (seq !== S.seq || !isTeacher()) return;
        S.pv.rows = (Array.isArray(res.students) ? res.students : []).map(cleanPassRow);
        paintPasses();
      }, function (e) { if (seq === S.seq) paintError(e, function () { openPasses(slot); }); });
    }
    function paintPasses() {
      if (!isTeacher() || !S.pv) return;
      S.mode = 'passes';
      placeWindow();
      clear(S.body);
      var pv = S.pv, rows = pv.rows || [];
      var card = el('div', 'vcCard vcPasses');
      card.appendChild(el('h3', null, '🔗 Personal links and PINs'));
      card.appendChild(el('p', 'vcMuted', 'Each student has their own link. Opening it in a lesson goes straight to "You are … — Join": no list to search. The lesson-time door still applies, and a link from another class joins as a make-up. Students without their link can type their four-number PIN on the class link.'));
      card.appendChild(caption('p', 'vcMuted', '📖 The same link and PIN also sign the student into Study Buddy as themselves, at any hour, showing their own level and subjects from /office.'));
      var tools = el('div', 'vcPassTools');
      var sel = el('select', 'vcPassSlot');
      sel.setAttribute('aria-label', 'Which lesson');
      sel.appendChild(new Option('Every lesson (' + rows.length + ')', ''));
      passSlots(rows).forEach(function (x) { sel.appendChild(new Option(x.label || x.slot, x.slot)); });
      sel.value = pv.slot;
      if (sel.value !== pv.slot) { pv.slot = ''; sel.value = ''; }
      sel.addEventListener('change', function () { pv.slot = sel.value; paintList(); });
      var search = el('input', 'vcSearch');
      search.type = 'search'; search.placeholder = 'Find a student'; search.value = pv.query;
      search.setAttribute('aria-label', 'Find a student');
      search.addEventListener('input', function () { pv.query = search.value; paintList(); });
      tools.appendChild(sel); tools.appendChild(search);
      card.appendChild(tools);
      var acts = el('div', 'vcRow vcPassActs');
      acts.appendChild(action('', '⧉ Copy all', 'Every link and PIN shown, one line each (for a message to parents)', function () {
        var shown = passesShown(rows, pv.slot, pv.query);
        if (!shown.length) { say('No students shown.'); return; }
        copyText(passLines(shown, typeof env.classLink === 'function' ? env.classLink() : '')).then(function () { say(shown.length + ' links copied.'); });
      }));
      acts.appendChild(btn('', '🖨 Print cards', 'A card per student shown: name, QR code and PIN', function () {
        printCards(passesShown(rows, pv.slot, pv.query));
      }));
      acts.appendChild(btn('', '← Back', null, function () { S.pv.qr = {}; setTitle('Live class'); paintStart(); }));
      card.appendChild(acts);
      var list = el('div', 'vcPassList');
      card.appendChild(list);
      function paintList() {
        clear(list);
        var shown = passesShown(rows, pv.slot, pv.query);
        if (!shown.length) { list.appendChild(el('p', 'vcMuted vcEmpty', rows.length ? 'No student matches.' : 'No students on the /office roster this month.')); return; }
        shown.forEach(function (r) {
          var row = el('div', 'vcPassRow');
          var who = el('div', 'vcPassWho');
          who.appendChild(el('b', null, r.name + (r.level ? ' (' + r.level + ')' : '')));
          who.appendChild(el('span', 'vcMuted', r.slots.map(function (x) { return x.label || x.slot; }).join(' · ')));
          row.appendChild(who);
          var pin = el('code', 'vcPin', r.pin || '—');
          pin.title = 'PIN';
          row.appendChild(pin);
          var b = el('div', 'vcPassBtns');
          b.appendChild(action('', '⧉ Link', 'Copy ' + r.name + '\'s link', function () {
            var link = linkFor(r.code);
            if (!link) { say('This link is not ready yet.'); return; }
            copyText(link).then(function () { say(r.name + '\'s link copied.'); });
          }));
          b.appendChild(action('', '⧉ 📱 Zoom', 'Copy ' + r.name + '\'s Zoom link: for a phone, when they join from a Zoom meeting (answers only)', function () {
            var link = zoomFor(r.code);
            if (!link) { say('This link is not ready yet.'); return; }
            copyText(link).then(function () { say(r.name + '\'s Zoom link copied.'); });
          }));
          b.appendChild(action('', '⧉ Study', 'Copy ' + r.name + '\'s Study Buddy link', function () {
            var link = studyFor(r.code);
            if (!link) { say('This link is not ready yet.'); return; }
            copyText(link).then(function () { say(r.name + '\'s Study Buddy link copied.'); });
          }));
          b.appendChild(btn(pv.qr[r.id] ? 'on' : '', '▦ QR', 'Show the QR code', function () { pv.qr[r.id] = !pv.qr[r.id]; paintList(); }));
          b.appendChild(btn('', '↻ New', 'Make a new link and PIN (the old ones stop working)', function () { renewPass(r); }));
          row.appendChild(b);
          if (pv.qr[r.id]) {
            var qbox = el('div', 'vcPassQr');
            var live = el('figure', 'vcQrFig');
            live.appendChild(qrNode(linkFor(r.code), 'vcQrSvg'));
            live.appendChild(caption('figcaption', 'vcMuted', '🎥 Live class'));
            qbox.appendChild(live);
            var zLink = zoomFor(r.code);
            if (zLink) {
              var zf = el('figure', 'vcQrFig');
              zf.appendChild(qrNode(zLink, 'vcQrSvg'));
              zf.appendChild(caption('figcaption', 'vcMuted', '📱 From Zoom'));
              qbox.appendChild(zf);
            }
            var sLink = studyFor(r.code);
            if (sLink) {
              var study = el('figure', 'vcQrFig');
              study.appendChild(qrNode(sLink, 'vcQrSvg'));
              study.appendChild(caption('figcaption', 'vcMuted', '📖 Study Buddy'));
              qbox.appendChild(study);
            }
            qbox.appendChild(el('span', 'vcMuted', 'Scan with a phone or iPad camera.'));
            row.appendChild(qbox);
          }
          list.appendChild(row);
        });
      }
      paintList();
      S.body.appendChild(card);
    }
    function renewPass(r) {
      if (!isTeacher()) return;
      if (!root.confirm('Make a new link and PIN for ' + r.name + '? Their old link and PIN stop working at once.')) return;
      call('repass', { id: r.id }).then(function (res) {
        if (!isTeacher() || !S.pv || !S.pv.rows) return;
        var fresh = cleanPassRow(res.student);
        S.pv.rows = S.pv.rows.map(function (x) { return x.id === fresh.id ? fresh : x; });
        say('New link and PIN for ' + fresh.name + ': ' + fresh.pin + '.');
        if (S.mode === 'passes') paintPasses();
      }, function (e) { say((e && e.message) || 'A new link could not be made.'); });
    }
    // 🖨 One card per student: name, lesson, QR code, PIN and how to use them.
    // Built with DOM calls in a new window (nothing is written as markup).
    function printCards(rows) {
      if (!isTeacher()) return;
      if (!rows || !rows.length) { say('No students shown.'); return; }
      var w = null;
      try { w = root.open('', '_blank'); } catch (e) { w = null; }
      if (!w || !w.document) { say('Allow pop-ups for Ans Key to print the cards.'); return; }
      var doc = w.document;
      var classLink = typeof env.classLink === 'function' ? env.classLink() : '';
      try { doc.title = 'Live class cards'; } catch (e) {}
      var style = doc.createElement('style');
      style.textContent = '@page{margin:12mm}body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;color:#1a1a1a}' +
        '.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:8mm}' +
        '.card{border:1.5px dashed #999;border-radius:10px;padding:6mm 7mm;break-inside:avoid;display:grid;grid-template-columns:1fr 30mm;gap:5mm;align-items:center}' +
        '.card h2{margin:0 0 2mm;font-size:17pt}.card p{margin:0 0 2mm;font-size:10pt;color:#444}' +
        '.pin{font:700 22pt ui-monospace,Menlo,monospace;letter-spacing:3pt;color:#1a1a1a;margin:3mm 0 2mm}' +
        '.how{font-size:8.5pt;color:#555;line-height:1.35}svg{width:30mm;height:30mm;display:block}' +
        '.codes{display:grid;gap:2mm;justify-items:center}.codes span{font-size:7.5pt;color:#555}' +
        '.top{font-size:10pt;color:#666;margin:0 0 6mm}@media print{.top{display:none}}';
      (doc.head || doc.documentElement).appendChild(style);
      var body = doc.body || doc.documentElement.appendChild(doc.createElement('body'));
      while (body.firstChild) body.removeChild(body.firstChild);
      var top = doc.createElement('p'); top.className = 'top';
      top.textContent = rows.length + ' card' + (rows.length === 1 ? '' : 's') + '. Cut along the dashed lines.';
      body.appendChild(top);
      var grid = doc.createElement('div'); grid.className = 'grid';
      rows.forEach(function (r) {
        var link = linkFor(r.code);
        var c = doc.createElement('div'); c.className = 'card';
        var left = doc.createElement('div');
        var h = doc.createElement('h2'); h.textContent = r.name; left.appendChild(h);
        var sl = doc.createElement('p'); sl.textContent = '🎥 Live class · ' + r.slots.map(function (x) { return x.label || x.slot; }).join(' · '); left.appendChild(sl);
        var pinLabel = doc.createElement('p'); pinLabel.textContent = 'Your PIN'; left.appendChild(pinLabel);
        var pin = doc.createElement('div'); pin.className = 'pin'; pin.textContent = r.pin || '—'; left.appendChild(pin);
        var how = doc.createElement('div'); how.className = 'how';
        var study = studyFor(r.code);
        how.textContent = 'Scan the 🎥 code with your phone or iPad camera at lesson time. No code? Open ' + (classLink || 'the class link') + ' and type your PIN.' +
          (study ? ' The 📖 code (or the same PIN) opens Study Buddy for homework, any time.' : '');
        left.appendChild(how);
        c.appendChild(left);
        var codes = doc.createElement('div'); codes.className = 'codes';
        [[link, '🎥 Live class'], [study, '📖 Study Buddy']].forEach(function (pair) {
          if (!pair[0]) return;
          var matrix = null;
          try { matrix = typeof env.qrMatrix === 'function' ? env.qrMatrix(pair[0]) : null; } catch (e) { matrix = null; }
          if (!matrix || !matrix.length) return;
          codes.appendChild(qrSvgNode(doc, matrix, ''));
          var cap = doc.createElement('span'); cap.textContent = pair[1]; codes.appendChild(cap);
        });
        if (codes.firstChild) c.appendChild(codes);
        grid.appendChild(c);
      });
      body.appendChild(grid);
      setTimeout(function () { try { w.focus(); w.print(); } catch (e) {} }, 350);
    }

    /* ================================================================
       THE ROOM
       ================================================================ */
    function blessAudio() {
      // Safari plays a call's sound only after a tap that played something.
      // This runs inside the tap, before anything waits.
      try {
        var a = new Audio();
        a.muted = true;
        a.playsInline = true;
        a.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
        var p = a.play();
        if (p && p.catch) p.catch(function () {});
      } catch (e) {}
    }
    function roomOptions(LK) {
      var plan = publishPlan(S.role, S.prefs.lowData);
      var c = plan.camera;
      // One small camera layer: simulcast would only add a smaller copy nobody needs.
      var publish = { simulcast: false, videoCodec: 'vp8', red: true, dtx: true, stopMicTrackOnMute: false,
        videoEncoding: { maxBitrate: c.bps, maxFramerate: c.fps }, audioPreset: { maxBitrate: plan.audioBps } };
      if (plan.screen) publish.screenShareEncoding = { maxBitrate: plan.screen.bps, maxFramerate: plan.screen.fps };
      return {
        adaptiveStream: true,
        dynacast: true,
        disconnectOnPageLeave: true,
        videoCaptureDefaults: { resolution: { width: c.w, height: c.h, frameRate: c.fps } },
        audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        publishDefaults: publish
      };
    }
    function loadLK() {
      if (S.LK) return Promise.resolve(S.LK);
      if (root.LivekitClient) { S.LK = root.LivekitClient; return Promise.resolve(S.LK); }
      if (typeof env.loadLiveKit !== 'function') return Promise.reject(new Error('The video system could not be loaded.'));
      return Promise.resolve(env.loadLiveKit()).then(function (LK) {
        S.LK = LK || root.LivekitClient;
        if (!S.LK) throw new Error('The video system could not be loaded. Check the connection and try again.');
        return S.LK;
      });
    }

    function connect(res) {
      S.url = res.url; S.identity = res.identity; S.name = res.name || (S.role === 'teacher' ? 'Teacher' : '');
      // 🎛 v1.228.0: who may unmute / turn a camera on (the server's record).
      if (S.role === 'teacher' && res.perms) { S.perms = res.perms; S.classPerms = res.classPerms || { mic: false, cam: false }; }
      // 🔕 v1.259.0: the class's message rules, as the server keeps them.
      if (res.chatRules) S.chatRules = cleanChatRules(res.chatRules);
      S.epoch = res.epoch; S.room_name = res.room; if (res.slot) S.slot = res.slot;
      S.leaving = false;
      var token = res.token;
      return loadLK().then(function (LK) {
        if (S.mode !== 'joining') return;
        if (!LK.isBrowserSupported || LK.isBrowserSupported()) { /* ok */ } else {
          throw new Error('This browser cannot join video classes. Update Safari or Chrome and try again.');
        }
        var room = new LK.Room(roomOptions(LK));
        S.room = room;
        wireRoom(room, LK);
        if (S.role === 'student') loadOutbox();
        return room.prepareConnection ? Promise.resolve(room.prepareConnection(S.url, token)).catch(function () {}).then(function () { return room; }) : room;
      }).then(function (room) {
        if (!room || S.room !== room) return;
        return room.connect(S.url, token, { autoSubscribe: S.role === 'teacher' }).then(function () {
          if (S.room !== room) return;
          S.mode = 'live';
          S.clockStart = S.role === 'teacher' && S.session ? Number(S.session.startedAt) : 0;
          S.rejoinTries = 0;
          // 🪟 v1.251.0: a child's window opens FULL SIZE the first time they
          // get in (joinView); a rejoin keeps the size they picked since.
          if (joinView(S.role, !!S.demoAs, S.joinedFull)) { S.joinedFull = true; S.view = 'full'; S.lastOpenView = 'full'; }
          paintLive();
          afterConnect(room);
        });
      }).catch(function (e) {
        var r = S.room; S.room = null;
        if (r) { try { r.disconnect(); } catch (err) {} }
        S.mode = S.role === 'teacher' ? 'start' : 'pick';
        var again = S.role === 'teacher' ? openTeacher : S.demoAs ? openDemoStudent : function () { paintPick(); };
        // 🔎 v1.266.3: a refused video connection asks LiveKit WHY (quota,
        // keys, or a network that blocks it) before saying anything.
        var m = (e && e.message) || '';
        if (token && S.url && /websocket|signal/i.test(m)) {
          // The teacher also asks the class server to try from Google's
          // network: that tells "this wifi blocks it" from "LiveKit refuses everyone".
          var server = S.role === 'teacher' && !S.demoAs
            ? call('probe', {}).then(function (p) { return p && p.words ? String(p.words) : ''; }, function () { return ''; })
            : Promise.resolve('');
          return Promise.all([probeLiveKit(S.url, token), server]).then(function (two) {
            var why = two[1] || two[0];
            paintError(why ? new Error(why + ' (' + m.slice(0, 120) + ')') : friendlyMediaError(e), again);
          });
        }
        paintError(friendlyMediaError(e), again);
      });
    }
    // 🔎 v1.266.3: ask LiveKit's own validate door with the same token.
    function probeLiveKit(url, token) {
      var u = validateUrl(url, token);
      if (!u || typeof fetch !== 'function') return Promise.resolve('');
      var ctl = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 5000);
      return fetch(u, ctl ? { signal: ctl.signal } : {}).then(function (r) {
        return r.text().catch(function () { return ''; }).then(function (body) { return livekitWhy(r.status, body); });
      }, function () { return livekitWhy(0, ''); }).then(function (w) { clearTimeout(timer); return w; });
    }
    function friendlyMediaError(e) {
      var m = (e && e.message) || String(e || '');
      if (/permission|notallowed/i.test(m)) return new Error('The camera or microphone was blocked. Allow them for this site in the browser settings, then try again.');
      // 🛟 v1.266.1: say what really failed, so 'check the wifi' is never the whole story.
      if (/could not establish|signal|websocket|timeout|failed to fetch|network/i.test(m)) return new Error(((typeof navigator !== 'undefined' && navigator.onLine === false) ? 'This device is offline. Check the wifi and try again.' : 'The video service did not let this device in. Your internet is working; wait a few seconds and try again.') + ' (' + m.slice(0, 160) + ')');
      return e instanceof Error ? e : new Error(m || 'The class could not be joined.');
    }

    function afterConnect(room) {
      var lp = room.localParticipant;
      startWakeLock();
      // Publish. A student joins with the camera on and the microphone OFF,
      // the way a class starts; the teacher with both on.
      // 📱 A Zoom child's phone publishes nothing: they are on camera in Zoom.
      var camOn = S.role === 'teacher' ? true : (S.prefs.cameraOff !== true && !S.prefs.answerOnly);
      Promise.resolve(lp.setCameraEnabled(camOn)).catch(function (e) {
        say(S.role === 'teacher' ? 'Your camera could not start: ' + ((e && e.message) || e) : 'Your camera could not start. You can still see and answer.');
      }).then(function () { paintControls(); layout(); });
      if (S.role === 'teacher') {
        Promise.resolve(lp.setMicrophoneEnabled(true)).catch(function (e) {
          say('Your microphone could not start: ' + ((e && e.message) || e));
        }).then(paintControls);
      }
      // Existing participants and tracks.
      room.remoteParticipants.forEach(function (p) { participantIn(p); });
      if (S.role === 'student') {
        applySubscriptions();
        sayHello();
        focusLoad();
        clearInterval(S.resendTimer);
        S.resendTimer = setInterval(studentTick, 1500);
      } else {
        clearInterval(S.resendTimer);
        S.resendTimer = setInterval(teacherTick, 5000);
        autoTickStart();
        saveSoon();
        if (S.prefs.record !== false) startRecording();
      }
      clearInterval(S.tick);
      S.tick = setInterval(function () { paintPresence(); }, 30000);
      if (!room.canPlaybackAudio && !answerOnlyHere()) showAudioGate(true);
      // ⚙ v1.229.0: the camera, microphone and speaker this device chose last time.
      if (!answerOnlyHere()) setTimeout(applySavedDevices, 600);
      layout();
    }
    // A student's phone that only answers (the child is in Zoom).
    function answerOnlyHere() { return S.role === 'student' && !!S.prefs.answerOnly; }

    function wireRoom(room, LK) {
      var E = LK.RoomEvent;
      room.on(E.ParticipantConnected, function (p) { participantIn(p); if (S.role === 'student' && roleOfIdentity(p.identity) === 'teacher') sayHello(); layout(); });
      room.on(E.ParticipantDisconnected, function (p) { participantOut(p); layout(); });
      room.on(E.TrackPublished, function (pub, p) { if (S.role === 'student') subscribeOne(pub, p); });
      room.on(E.TrackSubscribed, function (track, pub, p) { trackIn(track, pub, p); });
      room.on(E.TrackUnsubscribed, function (track, pub, p) { trackOut(track, pub, p); });
      room.on(E.TrackMuted, function () { layout(); if (S.role === 'student') paintControls(); });
      room.on(E.TrackUnmuted, function () { layout(); if (S.role === 'student') paintControls(); });
      // 🎛 v1.228.0: the teacher allowed or stopped unmuting / the camera.
      if (E.ParticipantPermissionsChanged) room.on(E.ParticipantPermissionsChanged, function (prev, p) {
        if (S.role === 'student' && (!p || p === room.localParticipant)) paintControls();
      });
      room.on(E.LocalTrackPublished, function (pub) { localTrackIn(pub); });
      room.on(E.LocalTrackUnpublished, function (pub) { localTrackOut(pub); });
      room.on(E.DataReceived, function (payload, p, kind, topic) {
        if (topic && topic !== TOPIC) return;
        var msg = decode(payload);
        if (!msg || !p) return;
        try { onData(msg, p); } catch (e) { if (root.console) console.warn('Live class message failed', e); }
      });
      room.on(E.ConnectionQualityChanged, function (q, p) { onQuality(q, p); });
      room.on(E.AudioPlaybackStatusChanged, function () { showAudioGate(!room.canPlaybackAudio && !answerOnlyHere()); });
      room.on(E.Reconnecting, function () { setNet('Reconnecting…', 'warn'); });
      room.on(E.Reconnected, function () {
        setNet('', '');
        if (S.role === 'student') { sayHello(); flushOutbox(true); }
        else resendOpenQuestions();
      });
      room.on(E.ActiveSpeakersChanged, function (speakers) {
        var ids = {};
        (speakers || []).forEach(function (s) { ids[s.identity] = true; });
        onSpeakers(ids);
        if (S.role === 'teacher') zoomSpeakers(ids);
      });
      if (E.MediaDevicesError) room.on(E.MediaDevicesError, function (e) { say(S.role === 'teacher' ? deviceErrorWords(e, /video|camera/i.test(str(e && e.message)) ? 'videoinput' : 'audioinput') : 'Camera or microphone: ' + ((e && e.message) || e)); });
      // 🎚 v1.267.0: a device plugged in or pulled out.
      if (E.MediaDevicesChanged) room.on(E.MediaDevicesChanged, function () { if (S.room === room) onDevicesChanged(); });
      room.on(E.Disconnected, function (reason) { onDisconnected(room, reason, LK); });
    }

    function onDisconnected(room, reason, LK) {
      if (S.room !== room) return;
      S.room = null;
      stopTimers();
      releaseMedia();
      var R = LK.DisconnectReason || {};
      if (S.leaving) return;
      if (reason === R.DUPLICATE_IDENTITY) return paintGone('You joined the class on another device, so this one has left.');
      if (reason === R.PARTICIPANT_REMOVED) return paintGone('Your teacher took you out of the class.');
      if (reason === R.ROOM_DELETED) return S.role === 'teacher' ? paintGone('The class has ended.') : paintStudentEnded();
      // Anything else (wifi gone for too long, the laptop slept) → rejoin
      // with a FRESH token, a few times, further apart each time.
      if (S.rejoinTries >= LIMITS.rejoinTries) return paintGone('The connection to the class was lost.', true);
      S.rejoinTries++;
      var wait = Math.min(15000, 1000 * Math.pow(2, S.rejoinTries - 1));
      paintBusy('Connection lost. Joining again in ' + Math.round(wait / 1000) + ' s…');
      clearTimeout(S.rejoinTimer);
      S.rejoinTimer = setTimeout(rejoin, wait);
    }
    function rejoin() {
      if (S.mode === 'closed') return;
      S.mode = 'joining';
      paintBusy('Joining the class again…');
      var p = S.role === 'teacher' ? call('token', {})
        : S.demoAs ? call('demo', { op: 'join', n: S.demoAs.n, name: S.demoAs.name })
        : call('token', { pick: lastPick(), takeover: false });
      p.then(function (res) { return connect(res); }).catch(function (e) {
        if (e && (e.code === 'class_closed' || e.code === 'demo_closed')) return S.role === 'teacher' ? paintGone(S.demo ? 'The demo has ended.' : 'The class has ended.') : paintStudentEnded();
        if (e && e.code === 'already_in') return paintAlreadyIn(lastPick(), e.message);
        if (S.rejoinTries >= LIMITS.rejoinTries) return paintGone('The connection to the class was lost.', true);
        S.rejoinTries++;
        clearTimeout(S.rejoinTimer);
        S.rejoinTimer = setTimeout(rejoin, Math.min(15000, 1000 * Math.pow(2, S.rejoinTries)));
      });
    }
    function lastPick() {
      var p = S.pick || readJson(local(), PICK_KEY, null) || {};
      return { kind: p.kind, id: p.id, name: p.name };
    }
    function paintGone(text, canRetry) {
      S.mode = 'ended';
      clear(S.body);
      var box = el('div', 'vcCenter');
      box.appendChild(caption('div', 'vcBig', '👋'));
      box.appendChild(el('p', 'vcMsg', text));
      var row = el('div', 'vcRow');
      if (canRetry) row.appendChild(btn('vcPrimary', 'Join again', null, function () { S.rejoinTries = 0; rejoin(); }));
      row.appendChild(btn('', 'Close', null, function () { close(); }));
      box.appendChild(row);
      S.body.appendChild(box);
    }
    function paintStudentEnded() {
      S.mode = 'ended';
      stopTimers();
      clear(S.body);
      var box = el('div', 'vcCenter vcEnded');
      box.appendChild(caption('div', 'vcBig', '🎉'));
      box.appendChild(el('h3', null, 'The class has ended. Well done!'));
      var answered = Object.keys(S.mine).filter(function (k) { return S.mine[k] && S.mine[k].sent; }).length;
      var right = Object.keys(S.mine).filter(function (k) { return S.mine[k] && S.mine[k].ok === true; }).length;
      if (answered) box.appendChild(el('p', 'vcMsg', 'You answered ' + answered + ' question' + (answered === 1 ? '' : 's') + (right ? ' and got ' + right + ' right' : '') + '.'));
      box.appendChild(btn('vcPrimary', 'Close', null, function () { close(); }));
      S.body.appendChild(box);
      try { session().removeItem(outboxKey()); } catch (e) {}
    }

    function disconnect() {
      talkStop(true, false);
      closeQuickMsg();
      closeShareMenu(false);
      closeDevMenu(false);
      S.pttOn = false; stopMeter();
      stopRecording(false);
      stopShareTrack();
      stopZoom(true);
      stopTimers();
      setTimeout(tellShare, 0);
      var r = S.room; S.room = null;
      if (r) { try { r.disconnect(); } catch (e) {} }
      releaseMedia();
    }
    function stopTimers() {
      clearInterval(S.resendTimer); clearInterval(S.tick); clearInterval(S.autoTimer); clearInterval(S.lockTick); clearTimeout(S.helloTimer); clearTimeout(S.rejoinTimer); clearTimeout(S.waitTimer);
      stopWakeLock();
    }
    function releaseMedia() {
      Object.keys(S.mediaEls).forEach(function (k) { var m = S.mediaEls[k]; if (m && m.el) { try { m.el.remove(); } catch (e) {} } });
      S.mediaEls = {}; S.tiles = {}; S.quality = {};
      if (S.audioBox) clear(S.audioBox);
      S.sharing = false;
    }

    function startWakeLock() {
      try {
        if (!root.navigator || !navigator.wakeLock || S.wakeLock) return;
        navigator.wakeLock.request('screen').then(function (l) { S.wakeLock = l; l.addEventListener('release', function () { S.wakeLock = null; }); }, function () {});
      } catch (e) {}
    }
    function stopWakeLock() { try { if (S.wakeLock) S.wakeLock.release(); } catch (e) {} S.wakeLock = null; }
    // 👀 v1.217.0: a click on another window, and coming back to this one.
    root.addEventListener('blur', function () { setTimeout(focusChanged, 0); });
    root.addEventListener('focus', function () { setTimeout(focusChanged, 0); });
    document.addEventListener('visibilitychange', function () {
      focusChanged();
      if (document.visibilityState === 'visible' && S.mode === 'live') {
        startWakeLock();
        if (S.role === 'student') { sayHello(); flushOutbox(true); }
      }
    });

    /* ================================================================
       THE LIVE VIEW
       ================================================================ */
    function paintLive() {
      S.mode = 'live';
      placeWindow();
      setTitle(S.demoAs ? 'Demo student · ' + S.name : S.role === 'teacher' ? (S.demo ? 'Demo class — only you can see it' : 'Live class' + (S.slotLabel ? ' · ' + S.slotLabel : '')) : 'Live class · ' + S.name);
      clear(S.body);
      var live = el('div', 'vcLive');
      S.stage = el('div', 'vcStage');
      S.main = el('div', 'vcMain');
      S.mainEmpty = el('div', 'vcMainEmpty', S.role === 'teacher' ? (S.demo ? '🧪 Press 👤 + Student to join your own demo as a student.' : 'Waiting for students…') : '👋 You’re in! Your teacher’s video appears here when the lesson starts. Stay on this page.');
      S.main.appendChild(S.mainEmpty);
      S.grid = el('div', 'vcGrid');
      S.pip = el('div', 'vcPip');
      if (S.role !== 'teacher') buildPipControls();
      S.self = el('div', 'vcSelf');
      S.strip = el('div', 'vcStrip');
      S.qLayer = el('div', 'vcQLayer');
      S.gate = action('vcAudioGate', '🔊 Tap to hear the class', null, function () {
        blessAudio();
        if (S.room && S.room.startAudio) S.room.startAudio().then(function () { showAudioGate(false); }, function () {});
      });
      S.gate.hidden = true;
      // 💬 v1.229.0: reactions float over the stage, and who is talking is said under it.
      S.fx = el('div', 'vcFx');
      S.fx.setAttribute('aria-hidden', 'true');
      S.talkLabel = el('div', 'vcTalking');
      S.talkLabel.setAttribute('aria-live', 'polite');
      S.talkLabel.hidden = true;
      if (S.role === 'teacher') S.stage.appendChild(S.grid);
      else { S.stage.appendChild(S.main); S.grid.hidden = true; S.stage.appendChild(S.grid); }
      S.stage.appendChild(S.pip);
      S.stage.appendChild(S.self);
      S.stage.appendChild(S.strip);
      S.stage.appendChild(S.fx);
      S.stage.appendChild(S.talkLabel);
      S.stage.appendChild(S.qLayer);
      S.stage.appendChild(S.gate);
      // 😀 The reactions and the ⚙ settings sit over the stage (the messages box is v1.228.0's).
      S.reactBox = el('div', 'vcPop vcReactBox');
      S.reactBox.hidden = true;
      S.setBox = el('div', 'vcPop vcSetBox');
      S.setBox.hidden = true;
      S.stage.appendChild(S.reactBox);
      S.stage.appendChild(S.setBox);
      // 👥 v1.249.0: Gallery | Speaker sits at the top right of the picture,
      // where Zoom keeps its View button.
      S.stageView = el('div', 'vcStageView');
      S.stage.appendChild(S.stageView);
      // ⋯ v1.249.0: the teacher's More menu, over the stage like the others.
      S.moreBox = el('div', 'vcPop vcMoreBox');
      S.moreBox.setAttribute('role', 'menu');
      S.moreBox.id = S.win.id + '-more';
      S.moreBox.setAttribute('aria-label', 'More class controls');
      S.moreBox.addEventListener('keydown', function (e) {
        // Escape belongs to the focused menu, even if a private message is
        // open behind it. Keep that student's draft and return to More.
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeMore();
          return;
        }
        if (!/^(ArrowDown|ArrowUp|Home|End)$/.test(e.key)) return;
        var buttons = Array.from(S.moreBox.querySelectorAll('[role="menuitem"]:not(:disabled)'));
        if (!buttons.length) return;
        e.preventDefault();
        var i = buttons.indexOf(document.activeElement), n = buttons.length;
        var next = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : e.key === 'ArrowUp' ? (i + n - 1) % n : (i + 1) % n;
        buttons[next].focus();
      });
      S.moreBox.hidden = true;
      S.stage.appendChild(S.moreBox);
      live.appendChild(S.stage);
      S.bar = el('div', 'vcBar');
      S.bar.setAttribute('role', 'group');
      S.bar.setAttribute('aria-label', 'Class controls');
      lessonTime();
      // 🎛 v1.249.0: the teacher's bar runs the WHOLE width of the window,
      // under the students AND the side panel, as Zoom's does — so its
      // labelled groups sit in two rows instead of five.
      var holder = S.body;
      if (S.role === 'teacher') {
        S.liveRow = el('div', 'vcLiveRow');
        S.body.appendChild(S.liveRow);
        holder = S.liveRow;
      } else live.appendChild(S.bar);
      holder.appendChild(live);
      if (S.role === 'teacher') {
        // 👁 Student view: the class's screen, in the corner of the stage.
        S.pvBox = el('div', 'vcPv');
        S.pvBox.hidden = true;
        S.stage.appendChild(S.pvBox);
        // 🌐 v1.243.0: the splitter between the class and the side panel —
        // drag it to give either more room; remembered on this device,
        // double-tap puts it back.
        S.sideGrip = el('div', 'vcSideGrip');
        S.sideGrip.setAttribute('role', 'separator');
        S.sideGrip.setAttribute('aria-orientation', 'vertical');
        S.sideGrip.title = 'Drag to make the side panel wider or narrower (double-tap to reset)';
        S.liveRow.appendChild(S.sideGrip);
        S.side = el('div', 'vcSide');
        S.side.id = S.win.id + '-tools';
        S.side.setAttribute('aria-label', 'Lesson tools');
        S.side.setAttribute('role', 'region');
        S.liveRow.appendChild(S.side);
        S.body.appendChild(S.bar);
        if (S.win) S.win.classList.toggle('vcSideOff', !!S.prefs.sideOff);
        applySideW();
        wireSideGrip(S.sideGrip);
        paintSide();
      }
      paintControls();
      layout();
      paintReactBox(); paintSettings();
      if (S.role === 'student') paintQuestion();
      else paintAttBanner();
    }

    function applySideW() {
      if (!S.side) return;
      var w = S.prefs.sideW;
      S.side.style.flexBasis = w ? w + 'px' : '';
      S.side.style.width = w ? w + 'px' : '';
      S.side.style.maxWidth = w ? '62%' : '';
    }
    function wireSideGrip(g) {
      var drag = null;
      g.addEventListener('pointerdown', function (e) {
        if (e.button > 0 || !S.side) return;
        e.preventDefault(); e.stopPropagation();
        drag = { x: e.clientX, w: S.side.getBoundingClientRect().width, id: e.pointerId };
        try { g.setPointerCapture(e.pointerId); } catch (x) {}
        g.classList.add('on');
      });
      g.addEventListener('pointermove', function (e) {
        if (!drag || e.pointerId !== drag.id) return;
        var winW = S.win ? S.win.getBoundingClientRect().width : 1000;
        S.prefs.sideW = sideDrag(drag.w, e.clientX - drag.x, winW, 0.62);
        applySideW(); layout();
      });
      var end = function (e) {
        if (!drag || (e && e.pointerId !== drag.id)) return;
        drag = null; g.classList.remove('on'); savePrefs(); layout();
      };
      g.addEventListener('pointerup', end);
      g.addEventListener('pointercancel', end);
      g.addEventListener('lostpointercapture', end);
      g.addEventListener('dblclick', function () { S.prefs.sideW = 0; savePrefs(); applySideW(); layout(); });
    }
    function ctl(cls, text, title, on, onClick) {
      var b = action('vcCtl' + (cls ? ' ' + cls : '') + (on ? ' on' : ''), text, title, onClick);
      b.dataset.control = (cls || '').replace(/^vcCore\s*/, '').split(' ')[0];
      if (b.classList.contains('vcShare') && !on) {
        var art = b.querySelector('.vcCtlIcon');
        if (art) withIcon(clear(art), 'share');
      }
      if (!b.classList.contains('vcEnd')) b.setAttribute('aria-pressed', on ? 'true' : 'false');
      return b;
    }
    /* 🎛 v1.249.0: the bar is GROUPS with a caption each — You · Share ·
       Students · Lesson tools for the teacher; You · Class · View for a
       child — and every button says what it does in a word beside its icon.
       A button marked core (`vcCore`) is one the ▭ Small window keeps. */
    function group(label, cls) {
      var g = el('div', 'vcGroup' + (cls ? ' ' + cls : ''));
      g.setAttribute('role', 'group');
      g.setAttribute('aria-label', label);
      g.appendChild(el('div', 'vcGroupLabel', label));
      var row = el('div', 'vcGroupBtns');
      g.appendChild(row);
      S.bar.appendChild(g);
      return row;
    }
    // A bar button with its icon and a word (the word hides on a small window).
    function lctl(cls, icon, word, title, on, onClick) {
      var b = ctl(cls, null, title, on, onClick);
      b.appendChild(controlArt(icon));
      if (word) b.appendChild(el('span', 'vcCtlWord', word));
      b.setAttribute('aria-label', (word ? word + ' — ' : '') + title);
      return b;
    }
    // Two choices side by side, the one in use lit: what a view switch is.
    function segCtl(cls, items, value, onPick) {
      var seg = el('div', 'vcSegCtl' + (cls ? ' ' + cls : ''));
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', 'Class layout');
      seg.addEventListener('keydown', function (e) {
        if (!/^(ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Home|End)$/.test(e.key)) return;
        e.preventDefault();
        var first = e.key === 'Home', last = e.key === 'End';
        var other = first ? items[0] : last ? items[items.length - 1] : items.find(function (item) { return item.v !== value; });
        if (other && other.v !== value) onPick(other.v);
        var chosen = S.win.querySelector('.' + cls + ' [aria-checked="true"]');
        if (chosen) chosen.focus({ preventScroll: true });
      });
      items.forEach(function (it) {
        var on = it.v === value;
        var b = btn('vcSegOpt' + (on ? ' on' : ''), null, it.title, function () { if (!on) onPick(it.v); });
        b.dataset.v = it.v;
        b.setAttribute('role', 'radio');
        b.tabIndex = on ? 0 : -1;
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.appendChild(controlArt(it.icon));
        b.appendChild(el('span', 'vcCtlWord', it.label));
        seg.appendChild(b);
      });
      return seg;
    }
    function paintControls() {
      tellShare();
      if (!S.bar || !S.room) return;
      // Changes such as a new hand or the recording clock can repaint the
      // whole dock mid-keystroke. Restore only the same logical button.
      var active = document.activeElement;
      var dock = S.bar.contains(active) ? S.bar : S.stageView && S.stageView.contains(active) ? S.stageView : null;
      function restoreControl() {
        if (!dock || !active || !active.dataset) return;
        var key = active.dataset.control ? 'control' : 'v';
        var value = active.dataset[key];
        if (!value) return;
        var next = Array.from(dock.querySelectorAll('button')).find(function (b) { return b.dataset[key] === value; });
        if (next) next.focus({ preventScroll: true });
      }
      clear(S.bar);
      var lp = S.room.localParticipant;
      var micOn = !!(lp && lp.isMicrophoneEnabled), camOn = !!(lp && lp.isCameraEnabled), shareOn = !!(lp && lp.isScreenShareEnabled);
      if (answerOnlyHere()) { paintAnswerOnlyBar(); paintHeadQuick(); restoreControl(); return; }
      // 🎛 v1.228.0: a student the teacher has stopped from unmuting sees a
      // locked button that says why (LiveKit refuses the track anyway).
      var micLocked = S.role === 'student' && !micOn && !myPerm('mic');
      var camLocked = S.role === 'student' && !camOn && !myPerm('cam');
      var mw = micCtlWords(micOn, micLocked), cw = camCtlWords(camOn, camLocked);
      var you = group(S.role === 'teacher' ? 'You' : 'You', 'vcGroupYou');
      var micB = lctl('vcCore vcMicCtl' + (micOn ? '' : micLocked ? ' off vcLocked' : ' off'), mw.icon, mw.label,
        mw.title + ' (Alt+A' + (S.prefs.ptt && !micLocked ? ', or hold Space to talk' : '') + ')', micOn, function () {
        toggleMic();
      });
      var camB = lctl('vcCore vcCamCtl' + (camOn ? '' : camLocked ? ' off vcLocked' : ' off'), cw.icon, cw.label,
        cw.title + ' (Alt+V)', camOn, function () {
        toggleCam();
      });
      // 🎚 v1.267.0: the teacher's ▾ beside each, to pick the source.
      if (S.role === 'teacher') { you.appendChild(devSplit(micB, 'audioinput')); you.appendChild(devSplit(camB, 'videoinput')); }
      else { you.appendChild(micB); you.appendChild(camB); }
      if (S.role === 'teacher') {
        /* ---- Share ---- */
        var share = group('Share', 'vcGroupShare');
        var canShare = !!(root.navigator && navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
        var sw = shareWords(shareKind(), true);
        // 🖥 v1.253.0: "🖥 Share ▾" opens the Share menu (worksheet, entire
        // screen, a window, another tab); while sharing it stops.
        if (canShare) share.appendChild(ctl('vcCore vcShare' + (S.shareTrack ? ' vcShareLive' : ''), S.shareTrack ? '🔴 Sharing' : '🖥 Share ▾',
          S.shareTrack ? sw.title : 'Choose what the class sees: the worksheet only, your entire screen, a window or another tab', !!(shareOn || S.shareTrack), function () {
          if (S.shareTrack || shareOn) stopShare(); else openShareMenu(this);
        }));
        // 🖥 v1.245.0: the whole screen, a window or a tab is ALWAYS beside
        // Sharing (it used to be folded behind ▾ as "🪟 Share a tab", and the
        // teacher could not find a way to share the desktop). Chrome's chooser
        // opens on "Entire screen"; the recording follows whatever is shared.
        // v1.253.0: while the class is watching this is 🔁 Switch — the same
        // menu, to change to another screen, window, tab or the worksheet
        // without stopping first. It is a core button: the small window keeps it.
        if (canShare) share.appendChild(ctl('vcCore vcWinShare' + (S.shareTrack ? ' on' : ''), S.shareTrack ? '🔁 Switch' : '🖥 Screen / window / tab',
          S.shareTrack ? 'Switch what the class sees: another screen, a window, a tab or the worksheet' : 'Share your entire screen, a window or another tab (the recording records it too)',
          !!S.shareTrack, function () {
            S.shareMore = false;
            if (S.shareTrack) openShareMenu(this);
            else { startWindowShare('monitor'); paintControls(); }
          }));
        // 🌐 The ▾ that folded 🌐 Web page away is gone (v1.245.0): 🌐 Web
        // page is on the page's own toolbar (#webShareBtn) and inside the
        // share's window.
        var rec = S.rec ? S.rec.info() : null;
        share.appendChild(ctl(rec ? 'vcRecOn' : '', rec ? fmtRecClock(rec.elapsed) + (rec.pieces ? ' · ☁ ' + rec.sent + '/' + rec.pieces : '') : '⏺ Record',
          rec ? 'Recording the class to Ans Key — each half minute goes up as you teach. Press to stop recording.' : 'Record the class: it is saved to Ans Key\'s cloud and put on the worksheet', !!rec, function () {
          if (S.rec) { stopRecording(true); S.prefs.record = false; savePrefs(); }
          else { S.prefs.record = true; savePrefs(); startRecording(); }
        }));
        /* ---- Students ---- */
        var kids = group('Students', 'vcGroupKids');
        if (S.door && !S.door.open) kids.appendChild(ctl('vcCore vcDoor', '🚪 Let students in now', S.door.message ? 'Students are waiting: ' + S.door.message : 'Let students join before the lesson time', false, letIn));
        // 👥 Gallery (everyone the same size) or Speaker (one student big).
        var tv = cleanTeacherView(S.prefs.tview);
        if (S.stageView) clear(S.stageView);
        var tvg = el('div', 'vcGroup vcGroupView');
        tvg.setAttribute('role', 'group');
        tvg.setAttribute('aria-label', 'View');
        tvg.appendChild(el('div', 'vcGroupLabel', 'View'));
        // The view group goes between Share and Students.
        S.bar.insertBefore(tvg, kids.parentNode);
        tvg.appendChild(segCtl('vcTViewSeg', [
          { v: 'gallery', icon: '🔳', label: 'Gallery', title: 'Gallery: every student the same size' },
          { v: 'speaker', icon: '👤', label: 'Speaker', title: 'Speaker: the student talking (or the one you pin with 📌) big, the rest in a row' }
        ], tv, function (v) { S.prefs.tview = v; savePrefs(); layout(); paintControls(); say(v === 'speaker' ? 'Speaker view: the student talking is big. 📌 on a tile pins one.' : 'Gallery view: every student the same size.'); }));
        kids.appendChild(lctl('vcCore vcMuteAll', '🔇', 'Mute all', 'Mute every student’s microphone now (they can unmute again unless you turn unmuting off)', false, function () {
          call('mute', { all: true }).then(function (r) { say(r.muted ? 'Muted ' + r.muted + ' microphone' + (r.muted === 1 ? '' : 's') + '.' : 'Every student is already muted.'); }, function (e) { say((e && e.message) || 'Could not mute.'); });
        }));
        // 🎛 v1.228.0: keep the class muted, and the students' own controls.
        // v1.249.0: a SWITCH that says the rule in words, not "🔓 Unmute on".
        var cpm = S.classPerms || {};
        var sw2 = lctl('vcMicLockCtl vcRuleSwitch' + (cpm.mic ? ' vcLocked' : ''), cpm.mic ? '🔒' : '🔓', cpm.mic ? 'Can’t unmute' : 'Can unmute',
          cpm.mic ? 'Students cannot unmute themselves (you can still let one speak from their tile). Press to let them unmute.' : 'Students may unmute themselves. Press to stop that — you can still let one speak.', !!cpm.mic, function () { setPerm(null, 'mic', !!cpm.mic); });
        sw2.removeAttribute('aria-pressed');
        sw2.setAttribute('role', 'switch');
        sw2.setAttribute('aria-checked', cpm.mic ? 'false' : 'true');
        var knob = el('span', 'vcRuleKnob');
        knob.setAttribute('aria-hidden', 'true');
        sw2.appendChild(knob);
        kids.appendChild(sw2);
        var hands = Object.keys(S.hands).length;
        kids.appendChild(lctl('vcCore vcHandsCtl' + (hands ? ' vcHands' : ''), '✋', String(hands) + (hands ? ' up' : ''), hands ? hands + ' hand' + (hands === 1 ? '' : 's') + ' up — press to see who' : 'No hands up', !!hands, function () { S.tab = 'people'; showSide(true); paintSide(); }));
        var cun = S.session ? unreadAll() : 0;
        // 💬 v1.233.0: Messages has its own button on the bar, labelled, with
        // what is waiting. It opens the child who wrote first.
        var msgB = ctl('vcCore vcMsgCtl' + (cun ? ' vcHands' : ''), null,
          cun ? cun + ' new message' + (cun === 1 ? '' : 's') + ' from your students — press to read and reply' : 'Message one student (only they see it), or everyone', S.tab === 'chat' && !S.prefs.sideOff, function () {
            if (cun) { var first = firstUnread(); if (first) S.chatWho = first; }
            S.tab = 'chat'; S.chatFocus = true; showSide(true); paintSide();
          });
        msgB.appendChild(controlArt('💬'));
        msgB.appendChild(el('span', 'vcCtlWord vcKeep', cun ? cun + ' new' : 'Message'));
        kids.appendChild(msgB);
        // 🔕 v1.259.0: student messages on / off, one press, always on the bar.
        kids.appendChild(chatRuleSwitch());
        var pvOn = S.prefs.studentView !== false;
        kids.appendChild(ctl('vcPvCtl', '👁 Student view', pvOn ? 'Hide what your students see' : 'See each question as your students see it', pvOn, function () { setStudentView(!pvOn); }));
        /* ---- ⋯ More: what a lesson needs now and then ---- */
        var tk = S.talk && S.talk.on, z = S.zoom, tally = statusTally(S.statuses);
        var busyMarks = [tk && 'Transcript', z && 'Zoom', tally.length && 'Reactions', S.prefs.sideOff && 'Tools hidden'].filter(Boolean).join(', ');
        var more = lctl('vcMoreCtl' + (busyMarks ? ' vcMoreBusy' : ''), '⋯', 'More',
          'More: each student, videos or names, transcript, Zoom, reactions, the side panel, camera and microphone settings', !!S.moreOpen, function () {
            S.moreOpen = !S.moreOpen; S.reactOpen = false; S.setOpen = false; paintReactBox(); paintSettings(); paintMoreBox(); paintControls();
            if (S.moreOpen) S.moreBox.querySelector('[role="menuitem"]').focus({ preventScroll: true });
          });
        if (busyMarks) more.title += '. Active: ' + busyMarks;
        more.setAttribute('aria-haspopup', 'menu');
        more.setAttribute('aria-controls', S.win.id + '-more');
        more.setAttribute('aria-expanded', S.moreOpen ? 'true' : 'false');
        S.bar.appendChild(more);
        S.bar.appendChild(el('span', 'vcBarGap'));
        S.bar.appendChild(ctl('vcCore vcEnd', S.demo ? 'End demo' : 'End class', S.demo ? 'End the demo (only your demo students are in it)' : 'End the class for everyone', false, endClass));
      } else {
        you.appendChild(lctl('vcSetCtl', '⚙', 'Settings', 'Settings: camera, microphone, speaker, keys', !!S.setOpen, function () { S.reactOpen = false; paintReactBox(); if (!S.setOpen) S.chatOpen = false; paintChatBox(); openSettings(); paintControls(); }));
        /* ---- Class ---- */
        var cls = group('Class', 'vcGroupClass');
        cls.appendChild(lctl('vcCore vcHandCtl' + (S.handUp ? ' vcHandUp' : ''), '✋', S.handUp ? 'Hand up' : 'Raise hand', (S.handUp ? 'Put your hand down' : 'Raise your hand') + ' (Alt+Y)', S.handUp, function () { toggleHand(); }));
        var unread = myUnread();
        // 🔕 👥 v1.259.0: the button says what the teacher's rules allow.
        var cr = cleanChatRules(S.chatRules);
        cls.appendChild(ctl('vcCore vcChatCtl' + (unread ? ' vcHands' : '') + (cr.students ? '' : ' vcChatOff'), (cr.students ? '💬 ' + (peersOpen(cr) ? 'Messages' : 'Teacher') : '🔕 Messages off') + (unread ? ' · ' + unread : ''),
          (unread ? unread + ' new message' + (unread === 1 ? '' : 's') : !cr.students ? 'Your teacher has turned messages off for now — you can still read their messages' : peersOpen(cr) ? 'Message your teacher or a classmate — your teacher can read every message' : 'Message your teacher — only your teacher sees it') + ' (Alt+H)', !!S.chatOpen, function () {
          toggleChat();
        }));
        // 😀 v1.229.0: Zoom's basics — reactions and feedback, the views, settings.
        cls.appendChild(lctl('vcReactCtl' + (S.myStatus ? ' vcHasStatus' : ''), S.myStatus ? STATUS_ICON[S.myStatus] : '😀', S.myStatus ? 'Change' : 'React',
          S.myStatus ? 'Your teacher sees: ' + STATUS_WORDS[S.myStatus] + '. Press to change it, or to react.' : 'Reactions: 👍 👏 ❤️ 😂 😮 🎉, and ✅ yes ❌ no 🐢 slower 🐇 faster', !!S.reactOpen, function () {
          S.reactOpen = !S.reactOpen; S.setOpen = false; paintSettings(); if (S.reactOpen) S.chatOpen = false; paintChatBox(); paintReactBox(); paintControls();
        }));
        var qCount = openQuestions().length;
        if (qCount && S.popMin) cls.appendChild(ctl('vcCore vcQPill', '❓ Question', 'Show the question', true, function () { S.popMin = false; paintQuestion(); paintControls(); }));
        /* ---- View ---- */
        var view = group('View', 'vcGroupView');
        var gal = S.prefs.view === 'gallery';
        if (S.stageView) clear(S.stageView);
        if (S.stageView) S.stageView.appendChild(segCtl('vcViewCtl', [
          { v: 'speaker', icon: '👩‍🏫', label: 'Teacher big', title: 'Speaker view: your teacher big' },
          { v: 'gallery', icon: '🔳', label: 'Everyone', title: 'Gallery view: everyone in tiles (a shared worksheet still comes first)' }
        ], gal ? 'gallery' : 'speaker', function (v) {
          S.prefs.view = v; savePrefs(); applySubscriptions(); layout(); paintControls();
          say(v === 'speaker' ? 'Speaker view: your teacher is big.' : 'Gallery view: everyone in tiles. When your teacher shares the worksheet, it comes first.');
        }));
        if (!gal) view.appendChild(lctl('vcMatesCtl', '👥', S.prefs.classmates ? 'Hide classmates' : 'Classmates', S.prefs.classmates ? 'Hide classmates' : 'See classmates', S.prefs.classmates, function () {
          S.prefs.classmates = !S.prefs.classmates; savePrefs(); applySubscriptions(); layout(); paintControls();
        }));
        view.appendChild(lctl('vcSelfCtl', S.prefs.hideSelf ? '🙈' : '🙂', S.prefs.hideSelf ? 'Me hidden' : 'Me shown', S.prefs.hideSelf ? 'Show my own video (your teacher still sees you)' : 'Hide my own video from my screen (your teacher still sees you)', !S.prefs.hideSelf, function () {
          S.prefs.hideSelf = !S.prefs.hideSelf; savePrefs(); layout(); paintControls();
        }));
        view.appendChild(lctl('vcLowCtl', '📶', S.prefs.lowData ? 'Low data on' : 'Low data', S.prefs.lowData ? 'Low data is on: the teacher’s camera is hidden so the screen and voice stay clear' : 'Low data: hide the teacher’s camera on weak wifi', S.prefs.lowData, function () {
          setLowData(!S.prefs.lowData, false);
        }));
        if (S.demoAs) {
          var quiet = quietHere();
          view.appendChild(ctl('vcDemoSound' + (quiet ? ' off' : ''), quiet ? '🔇 Sound' : '🔊 Sound', quiet ? 'This demo student plays no sound (so your speakers do not echo into your microphone). Press to hear the class — wear headphones.' : 'Mute this demo student window', !quiet, function () {
            S.prefs.quiet = !quiet; savePrefs(); applyQuiet(); paintControls();
          }));
        }
        S.bar.appendChild(el('span', 'vcBarGap'));
        S.bar.appendChild(ctl('vcCore vcEnd', 'Leave', 'Leave the class', false, leaveAsk));
      }
      paintHeadQuick();
      restoreControl();
    }
    function closeMore() {
      S.moreOpen = false;
      paintMoreBox(); paintControls();
      var trigger = S.bar && S.bar.querySelector('.vcMoreCtl');
      if (trigger) trigger.focus({ preventScroll: true });
    }
    /* ⋯ v1.249.0: the teacher's More menu. Every row is a whole button
       with its words, and says how things stand ("🎙 Transcript — listening").
       A press does the thing and folds the menu away. */
    function paintMoreBox() {
      if (!S.moreBox) return;
      S.moreBox.hidden = !S.moreOpen || S.role !== 'teacher';
      if (S.moreBox.hidden) return;
      clear(S.moreBox);
      var head = el('div', 'vcMoreHead');
      head.appendChild(el('b', null, 'More'));
      head.appendChild(action('vcIcon', '✕', 'Close', closeMore));
      S.moreBox.appendChild(head);
      function item(cls, icon, word, note, title, on, act) {
        var b = btn('vcCtl vcMoreItem' + (cls ? ' ' + cls : '') + (on ? ' on' : ''), null, title, function () {
          S.moreOpen = false; paintMoreBox();
          act();
          paintControls();
        });
        b.setAttribute('role', 'menuitem');
        b.appendChild(controlArt(icon));
        var words = el('span', 'vcMoreWords');
        words.appendChild(el('span', 'vcCtlWord', word));
        if (note) words.appendChild(el('span', 'vcMoreNote', note));
        b.appendChild(words);
        S.moreBox.appendChild(b);
        return b;
      }
      item('vcStudentsCtl', '🎛', 'Each student', 'mute, unmute and cameras one by one', 'Mute, allow or stop unmuting and cameras — for each student', S.tab === 'people', function () { S.tab = 'people'; showSide(true); paintSide(); });
      var tvid = S.prefs.tileVideo !== false;
      item('vcTileVidCtl', tvid ? '🎞' : '🏷', tvid ? 'Show names only' : 'Show students’ videos', tvid ? 'videos are showing' : 'names only now — saves data', tvid ? 'Students’ videos are showing. Press to show names only (saves data on weak wifi).' : 'Showing names only. Press to see every student’s video.', !tvid, function () {
        S.prefs.tileVideo = !tvid; savePrefs(); layout();
      });
      var tk = S.talk && S.talk.on;
      item(tk ? 'vcTalkOn' : '', '🎙', 'Transcript', tk ? (S.talk.status === 'paused' ? 'paused' : 'listening') : 'write out what you say', tk ? 'Your words are being written out. Press to see them and make a question.' : 'Write out what you say, and make questions from it for the class', !!tk, function () {
        S.tab = 'talk';
        if (!tk) talkStart();
        showSide(true);
        paintSide();
      });
      var z = S.zoom;
      item(z ? 'vcZoomOn' : '', '📞', 'Zoom', z ? 'the Zoom room’s sound is in' : 'bring a Zoom meeting’s sound in', z ? 'The Zoom room’s sound is in the class. Press for the Zoom settings.' : 'Bring a Zoom meeting’s sound into the class, and the setup guide', !!z, function () {
        S.tab = 'zoom'; showSide(true); paintSide();
      });
      var tally = statusTally(S.statuses);
      item('vcReactCtl', '😀', 'React', tally.length ? tally.map(function (x) { return x.icon + ' ' + x.n; }).join('  ') : 'send a reaction to the class', tally.length ? 'Students are saying: ' + tally.map(function (x) { return x.n + ' ' + x.word; }).join(', ') + '. Press to react.' : 'Send a reaction to the class', false, function () {
        S.reactOpen = true; S.setOpen = false; paintSettings(); paintReactBox();
      });
      var sideOn = !S.prefs.sideOff;
      item('vcSidePanelCtl', sideOn ? '◨' : '◧', sideOn ? 'Hide the side panel' : 'Show the side panel', sideOn ? 'students fill the window' : 'Ask, Answers, People, Messages…', sideOn ? 'Hide the side panel (Ask, Answers, People…) so the students fill the window' : 'Show the side panel: Ask, Answers, People, Messages, Reports', !sideOn, function () { showSide(!sideOn); });
      item('vcSetCtl', '⚙', 'Settings', 'camera, microphone and speaker', 'Camera, microphone and speaker', false, function () { S.reactOpen = false; paintReactBox(); openSettings(); });
      if (S.demo) {
        // 🧪 Be a student in your own demo: a window here, or another tab.
        var kidsHere = liveKids().length;
        item('vcDemoAdd', '👤', '+ Student' + (kidsHere ? ' (' + kidsHere + ')' : ''), 'a demo student on this screen', 'Join your demo as a student, in a window on this screen (up to ' + DEMO_HERE_MAX + ')', false, function () { addDemoStudent(''); });
        item('vcDemoTab', '↗', 'Student tab', 'a demo student in a new tab', 'Open a demo student in a new tab (or copy the link for your phone from the start screen)', false, function () {
          try { root.open(demoLinkHere(), '_blank', 'noopener'); } catch (e) {}
        });
      }
    }
    // ◧ v1.249.0: the teacher's side panel shown or folded away (remembered).
    function paintPanelToggle() {
      if (!S.panelToggle) return;
      S.panelToggle.hidden = S.mode !== 'live' || S.role !== 'teacher' || S.view === 'bar' || S.view === 'mini';
      var open = !S.prefs.sideOff;
      S.panelToggle.setAttribute('aria-expanded', String(open));
      S.panelToggle.setAttribute('aria-controls', S.win.id + '-tools');
      S.panelLabel.textContent = open ? 'Focus' : 'Show tools';
      S.panelToggle.title = open ? 'Focus on the class. Hide lesson tools on your screen only' : 'Show lesson tools, including Ask, Answers and People';
      S.panelToggle.setAttribute('aria-label', S.panelToggle.title);
    }
    function showSide(on) {
      on = !!on;
      if (on && (S.view === 'mini' || S.view === 'bar')) setView('float');
      if (S.prefs.sideOff === !on) { if (S.win) S.win.classList.toggle('vcSideOff', !on); return; }
      S.prefs.sideOff = !on; savePrefs(); paintPanelToggle();
      if (S.win) S.win.classList.toggle('vcSideOff', !on);
      layout(); placeQuickMsg(); paintControls();
    }
    // 📱 The answer-only bar: a Zoom child needs their hand, the question
    // and a way out — nothing that sends or plays the lesson a second time.
    function paintAnswerOnlyBar() {
      S.bar.appendChild(ctl(S.handUp ? 'vcHandUp' : '', S.handUp ? '✋ Hand up' : '✋', S.handUp ? 'Put your hand down' : 'Raise your hand', S.handUp, function () {
        S.handUp = !S.handUp;
        sendTeacher({ t: 'hand', up: S.handUp });
        paintControls();
      }));
      var unreadZ = myUnread();
      var crZ = cleanChatRules(S.chatRules);
      S.bar.appendChild(ctl('vcChatCtl' + (unreadZ ? ' vcHands' : '') + (crZ.students ? '' : ' vcChatOff'), (crZ.students ? '💬' : '🔕') + (unreadZ ? ' ' + unreadZ : ''), crZ.students ? 'Message your teacher — only your teacher sees it' : 'Your teacher has turned messages off for now', !!S.chatOpen, function () {
        S.chatOpen = !S.chatOpen; if (!S.chatOpen) S.chatSeen = now(); paintChatBox(); paintControls();
      }));
      var qCount = openQuestions().length;
      if (qCount && S.popMin) S.bar.appendChild(ctl('vcQPill', '❓ Question', 'Show the question', true, function () { S.popMin = false; paintQuestion(); paintControls(); }));
      S.bar.appendChild(ctl('vcZoomOnly', '📱 Zoom', 'You answer here and watch on Zoom. Press to watch and listen on this device instead.', true, function () {
        setAnswerOnly(false);
      }));
      S.bar.appendChild(el('span', 'vcBarGap'));
      S.bar.appendChild(ctl('vcEnd', 'Leave', 'Leave the class', false, leaveAsk));
    }
    // Switch this phone between "answer only" (in Zoom) and the full class.
    function setAnswerOnly(on) {
      on = !!on;
      S.prefs.answerOnly = on; savePrefs();
      var lp = S.room && S.room.localParticipant;
      if (lp) {
        if (on) {
          Promise.resolve(lp.setCameraEnabled(false)).catch(function () {});
          Promise.resolve(lp.setMicrophoneEnabled(false)).catch(function () {});
        } else if (S.prefs.cameraOff !== true) {
          Promise.resolve(lp.setCameraEnabled(true)).catch(function () { say('Your camera could not start. You can still see and answer.'); }).then(function () { paintControls(); layout(); });
        }
      }
      applySubscriptions();
      if (S.room) {
        sayHello();
        showAudioGate(!S.room.canPlaybackAudio && !on);
      }
      say(on ? 'Answer-only: watch and listen on Zoom, answer here.' : 'You now see and hear the class on this device.');
      paintControls(); layout();
    }
    function setLowData(on, auto) {
      S.prefs.lowData = !!on; savePrefs();
      applySubscriptions();
      var lp = S.room && S.room.localParticipant;
      // Your own camera drops to the smallest picture too.
      if (lp && lp.isCameraEnabled && S.LK && S.LK.VideoPresets) {
        try {
          var pub = lp.getTrackPublication(S.LK.Track.Source.Camera);
          var pc = publishPlan('student', on).camera;
          if (pub && pub.videoTrack && pub.videoTrack.restartTrack) pub.videoTrack.restartTrack({ resolution: { width: pc.w, height: pc.h, frameRate: pc.fps } }).catch(function () {});
        } catch (e) {}
      }
      if (auto) say('Weak connection — low data is on, so the teacher’s screen and voice stay clear.');
      paintControls(); layout();
    }


    /* ---------- 🖥 sharing ONLY the worksheet (v1.208.0) ----------
       The teacher's browser is asked for THIS tab, and the capture is then
       narrowed to the worksheet itself (env.shareTarget(): #viewerArea):
         - Element Capture (`restrictTo`, Chrome/Edge 132+) sends the worksheet
           and NOTHING drawn over it — not this window, not the answers, not a
           menu — so a student never sees the teacher open the responses.
         - Region Capture (`cropTo`) where that is missing: the worksheet's
           rectangle, which still shows anything moved on top of it, so the
           teacher is told to keep this window off the page.
         - Otherwise the whole tab, said in words.
       The narrowing happens BEFORE the track is published, so not one frame
       of the whole tab ever reaches a student. */
    function limitShare(track, target) {
      if (!target) return Promise.resolve('whole');
      var crop = function () {
        if (!root.CropTarget || !track.cropTo) return 'whole';
        return root.CropTarget.fromElement(target).then(function (t) { return track.cropTo(t); }).then(function () { return 'crop'; }, function () { return 'whole'; });
      };
      if (root.RestrictionTarget && track.restrictTo) {
        return root.RestrictionTarget.fromElement(target).then(function (t) { return track.restrictTo(t); }).then(function () { return 'element'; }, crop);
      }
      return Promise.resolve(crop());
    }
    // v1.253.0: `opts.replace` — the 🖥 Share menu switches from a screen /
    // window / tab share BACK to the worksheet. The old share stays up until
    // Chrome grants the new one, so a cancelled chooser changes nothing.
    function startShare(opts) {
      var replace = !!(opts && opts.replace);
      if (!isTeacher() || !S.room || (S.shareTrack && !replace)) return;
      var md = root.navigator && navigator.mediaDevices;
      if (!md || !md.getDisplayMedia) { say('This browser cannot share the screen.'); return; }
      var room = S.room, LK = S.LK;
      var target = typeof env.shareTarget === 'function' ? env.shareTarget() : null;
      if (target && root.document) document.body.classList.add('vcShareArea');
      if (target && target.style && target.getAttribute && target.getAttribute('data-share') === 'web') { try { target.style.isolation = 'isolate'; } catch (e) {} }
      // Asked inside the tap: the browser only allows a share from a press.
      md.getDisplayMedia(shareConstraints()).then(function (stream) {
        var track = stream.getVideoTracks()[0];
        if (!track) throw new Error('No picture came back from the share.');
        if (S.room !== room || !isTeacher() || (S.shareTrack && !replace)) { track.stop(); return; }
        if (S.shareTrack) {
          // Switching: the screen / window share goes only now it is replaced.
          stopShareTrack();
          if (target && root.document) document.body.classList.add('vcShareArea');
        }
        try { track.contentHint = 'text'; } catch (e) {}
        return limitShare(track, target).then(function (how) {
          if (S.room !== room || !isTeacher()) { track.stop(); return; }
          S.shareHow = how; S.shareTarget = target; S.shareKind = 'page';
          var web = !!(target && target.getAttribute && target.getAttribute('data-share') === 'web');
          var opts = { source: LK.Track.Source.ScreenShare, name: 'worksheet', videoCodec: 'vp8', simulcast: true,
            degradationPreference: 'maintain-resolution', screenShareEncoding: { maxBitrate: SCREEN.bps, maxFramerate: SCREEN.fps } };
          if (LK.VideoPreset) opts.screenShareSimulcastLayers = [new LK.VideoPreset(SCREEN.low.w, SCREEN.low.h, SCREEN.low.bps, SCREEN.low.fps)];
          return room.localParticipant.publishTrack(track, opts).then(function () {
            S.shareTrack = track;
            S.sharing = true;
            S.shareFps = SCREEN.fps;
            track.addEventListener('ended', function () { if (S.shareTrack === track) stopShare(); });
            syncRecorder();
            if (web) setShareFps(WEB.fps);
            tellShare();
            // The page may have opened or closed the 🌐 web window while the
            // chooser was up: narrow to whatever is showing NOW.
            var nowTarget = typeof env.shareTarget === 'function' ? env.shareTarget() : null;
            if (nowTarget !== target) retargetShare();
            if (how === 'crop') say('Sharing the worksheet. This browser also shares whatever is moved over it, so keep this window to one side.');
            else if (how === 'whole') say(target ? 'Sharing the whole tab: choose “This tab” in Chrome or Edge to share only the worksheet.' : 'Sharing the screen.');
            paintControls(); layout();
          });
        }).catch(function (e) { try { track.stop(); } catch (x) {} throw e; });
      }).catch(function (e) {
        if ((!S.shareTrack || S.shareKind === 'window') && root.document) document.body.classList.remove('vcShareArea');
        if (shareRefusedBySystem(e)) say(shareSystemWords());
        else if (!/permission|notallowed|abort/i.test((e && (e.name + e.message)) || '')) say('Sharing: ' + ((e && e.message) || e));
      });
    }
    function onMac() {
      var nav = root.navigator || {};
      return isMacPlatform((nav.userAgentData && nav.userAgentData.platform) || nav.platform || nav.userAgent);
    }
    // The computer itself refused (a Mac without Screen Recording for Chrome).
    function shareSystemWords() {
      return onMac()
        ? 'Your Mac blocked screen sharing for Chrome. Open System Settings → Privacy & Security → Screen & System Audio Recording, turn on Google Chrome, then quit and reopen Chrome and share again.'
        : 'Your computer blocked screen sharing for this browser. Allow screen recording for it in the system settings, then share again.';
    }

    /* ---------- 🖥 v1.253.0: the Share menu — pick, or switch, what the class sees ----------
       One menu for every Share button (the window's bar, the page's big
       #classShareBtn): Worksheet only · Entire screen · A window · Another
       tab, and while sharing also Stop. Every row starts the browser's
       chooser INSIDE its own click, which is what the browser needs. It
       lives on document.body (fixed), so it opens beside a button on the
       page as well as inside the window; keys stop in it, Escape and a tap
       outside close it, a role change or a disconnect takes it away. */
    function closeShareMenu(refocus) {
      var m = S.shareMenu;
      if (!m) return;
      S.shareMenu = null;
      try { root.document.removeEventListener('pointerdown', m.outside, true); } catch (e) {}
      try { root.removeEventListener('resize', m.place); } catch (e) {}
      if (m.node && m.node.parentNode) m.node.parentNode.removeChild(m.node);
      if (refocus && m.anchor && m.anchor.focus && root.document.contains(m.anchor)) { try { m.anchor.focus(); } catch (e) {} }
    }
    function pickShare(k) {
      closeShareMenu(false);
      if (!isTeacher()) return;
      if (!S.room || S.mode !== 'live') { say('Start the live class first, then share your screen.'); return; }
      if (k === 'stop') { stopShare(); return; }
      if (k === 'worksheet') {
        if (S.shareTrack && S.shareKind !== 'window') return;   // already the worksheet (or the 🌐 page over it)
        startShare({ replace: !!S.shareTrack });
        paintControls();
        return;
      }
      startWindowShare(k);
      paintControls();
    }
    function openShareMenu(anchor) {
      if (!isTeacher()) return false;
      if (S.shareMenu) { var same = S.shareMenu.anchor === anchor; closeShareMenu(false); if (same) return true; }
      closeDevMenu(false);
      if (!S.room || S.mode !== 'live') { say('Start the live class first, then share your screen.'); return false; }
      var doc = root.document;
      if (!doc || !doc.body) return false;
      var md = root.navigator && navigator.mediaDevices;
      var can = !!(md && md.getDisplayMedia);
      var plan = shareChoices(shareNowKey(shareKind(), S.shareSurface || ''), can, onMac());
      var node = el('div', 'vcShareMenu');
      node.setAttribute('role', 'menu');
      node.setAttribute('aria-label', plan.title);
      var head = el('div', 'vcShareMenuHead');
      head.appendChild(el('div', 'vcShareMenuTitle', plan.title));
      var x = action('vcShareMenuX', '✕', 'Close', function () { closeShareMenu(true); });
      head.appendChild(x);
      node.appendChild(head);
      var first = null;
      plan.rows.forEach(function (r) {
        var b = btn('vcShareOpt' + (r.now ? ' now' : '') + (r.stop ? ' stop' : ''), null, r.sub, function () { if (!r.off) pickShare(r.k); });
        b.setAttribute('role', 'menuitem');
        b.dataset.share = r.k;
        if (r.off) { b.disabled = true; b.setAttribute('aria-disabled', 'true'); }
        b.appendChild(controlArt(r.icon, 'vcShareOptIcon'));
        var words = el('span', 'vcShareOptWords');
        words.appendChild(el('span', 'vcShareOptWord', r.word + (r.now ? ' · now' : '')));
        words.appendChild(el('span', 'vcShareOptSub', r.sub));
        b.appendChild(words);
        node.appendChild(b);
        if (!first && !r.off) first = b;
      });
      node.appendChild(el('div', 'vcShareMenuNote', plan.note));
      var items = function () { return Array.prototype.slice.call(node.querySelectorAll('.vcShareOpt:not([disabled])')); };
      // Every key stays here: the worksheet's one-letter tools must not fire.
      ['keydown', 'keyup', 'keypress'].forEach(function (t) {
        node.addEventListener(t, function (e) {
          e.stopPropagation();
          if (t !== 'keydown') return;
          if (e.key === 'Escape') { e.preventDefault(); closeShareMenu(true); return; }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            var list = items(), i = list.indexOf(doc.activeElement);
            var n = list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length];
            if (n) n.focus();
          }
        });
      });
      doc.body.appendChild(node);
      var m = { node: node, anchor: anchor || null };
      m.place = function () {
        var a = m.anchor && m.anchor.getBoundingClientRect && doc.contains(m.anchor) ? m.anchor.getBoundingClientRect() : null;
        var r = node.getBoundingClientRect();
        var p = shareMenuPlace(a, root.innerWidth || 1024, root.innerHeight || 768, r.width || 340, r.height || 380);
        node.style.left = p.x + 'px'; node.style.top = p.y + 'px';
        node.style.maxHeight = p.h + 'px';
      };
      m.outside = function (e) {
        if (node.contains(e.target) || (m.anchor && m.anchor.contains && m.anchor.contains(e.target))) return;
        closeShareMenu(false);
      };
      S.shareMenu = m;
      m.place();
      doc.addEventListener('pointerdown', m.outside, true);
      root.addEventListener('resize', m.place);
      if (first) { try { first.focus(); } catch (e) {} }
      return true;
    }
    function stopShareTrack() {
      var t = S.shareTrack, a = S.shareAudio;
      S.shareTrack = null; S.shareAudio = null; S.sharing = false; S.shareHow = ''; S.shareKind = ''; S.shareFps = 0;
      S.shareSeq = (S.shareSeq || 0) + 1;
      if (root.document) document.body.classList.remove('vcShareArea');
      [a, t].forEach(function (x) {
        if (!x) return;
        try { if (S.room && S.room.localParticipant) S.room.localParticipant.unpublishTrack(x); } catch (e) {}
        try { x.stop(); } catch (e) {}
      });
      syncRecorder();
      tellShare();
    }
    function stopShare() { stopShareTrack(); paintControls(); layout(); }

    /* ---------- 🌐 v1.243.0: what the class sees, said everywhere ----------
       The share used to be one button deep inside this window, and the
       teacher could not tell from the page whether the class was seeing
       anything. `shareKind()` is the ONE answer — '' | 'worksheet' | 'web' |
       'window' — and `tellShare()` hands it to the page (env.shareChanged),
       which paints its own big button from `shareWords`. */
    function shareKind() {
      if (!S.shareTrack) return '';
      if (S.shareKind === 'window') return 'window';
      return S.shareTarget && S.shareTarget.getAttribute && S.shareTarget.getAttribute('data-share') === 'web' ? 'web' : 'worksheet';
    }
    function tellShare() {
      tellAsk();
      if (typeof env.shareChanged !== 'function') return;
      try { env.shareChanged({ live: S.mode === 'live' && !!S.room && isTeacher(), kind: shareKind(), how: S.shareHow || '' }); } catch (e) {}
    }
    // The frame rate the class is sent: a still worksheet at 5, a moving web
    // page at WEB.fps. The capture AND the encoder's ceiling are both moved,
    // or one of them quietly holds the other down.
    function setShareFps(fps) {
      var t = S.shareTrack;
      if (!t || S.shareFps === fps) return;
      S.shareFps = fps;
      try { if (t.applyConstraints) t.applyConstraints({ frameRate: { ideal: fps, max: fps } }).catch(function () {}); } catch (e) {}
      try {
        var lp = S.room && S.room.localParticipant;
        var pub = lp && S.LK && lp.getTrackPublication(S.LK.Track.Source.ScreenShare);
        var sender = pub && pub.track && pub.track.sender;
        if (sender && sender.getParameters && sender.setParameters) {
          var prm = sender.getParameters();
          (prm.encodings || []).forEach(function (enc, i) {
            if (i === 0 || prm.encodings.length === 1) { enc.maxFramerate = fps; enc.maxBitrate = fps > SCREEN.fps ? WEB.bps : SCREEN.bps; }
          });
          sender.setParameters(prm).catch(function () {});
        }
      } catch (e) {}
    }
    // The page moved what is to be shown (the 🌐 web window opened, or went
    // back to the worksheet): the SAME track is narrowed afresh — Element
    // Capture and Region Capture both take a new target on a live track — so
    // the class never sees a gap, and never the whole tab in between.
    function retargetShare() {
      var t = S.shareTrack;
      if (!t || S.shareKind === 'window') { tellShare(); paintControls(); return Promise.resolve(S.shareHow || ''); }
      var target = typeof env.shareTarget === 'function' ? env.shareTarget() : null;
      if (target === S.shareTarget) { tellShare(); return Promise.resolve(S.shareHow || ''); }
      var seq = S.shareSeq = (S.shareSeq || 0) + 1;
      if (target && target.style) { try { target.style.isolation = 'isolate'; } catch (e) {} }
      return limitShare(t, target).then(function (how) {
        if (seq !== S.shareSeq || S.shareTrack !== t) return how;
        S.shareHow = how; S.shareTarget = target;
        setShareFps(shareKind() === 'web' ? WEB.fps : SCREEN.fps);
        if (how === 'whole' && shareKind() === 'web') say('This browser shares the whole tab, so the class sees this window too. Chrome or Edge share only the web page.');
        tellShare(); paintControls(); layout();
        return how;
      });
    }
    // The page's own big button: share / stop, in the tap (the browser only
    // allows a share from a press).
    function toggleShare() {
      if (!isTeacher()) return false;
      if (!S.room || S.mode !== 'live') { say('Start the live class first, then share your screen.'); return false; }
      if (S.shareTrack) { stopShare(); return true; }
      startShare();
      return true;
    }
    /* 🪟 Another tab or a window, with its sound — for a site that will not
       open inside Ans Key, or an app that is not a web page. Asked inside the
       tap. The worksheet share, if any, is replaced only once the new one is
       granted, so a cancelled chooser leaves the class seeing what it saw. */
    function startWindowShare(surface) {
      if (!isTeacher()) return false;
      surface = cleanShareSurface(surface);
      if (!S.room || S.mode !== 'live') { say('Start the live class first, then share your screen.'); return false; }
      var md = root.navigator && navigator.mediaDevices;
      if (!md || !md.getDisplayMedia) { say('This browser cannot share a tab or window — use Chrome or Edge on a computer. On an iPad, open the site in 🌐 Web page instead.'); return false; }
      var room = S.room, LK = S.LK;
      md.getDisplayMedia(windowShareConstraints(surface)).then(function (stream) {
        var video = stream.getVideoTracks()[0], audio = stream.getAudioTracks()[0] || null;
        var drop = function () { stream.getTracks().forEach(function (x) { try { x.stop(); } catch (e) {} }); };
        if (!video) { drop(); throw new Error('No picture came back from the share.'); }
        if (S.room !== room || !isTeacher()) { drop(); return; }
        try { video.contentHint = 'detail'; } catch (e) {}
        stopShareTrack();
        var opts = { source: LK.Track.Source.ScreenShare, name: WINDOW_SHARE.name, videoCodec: 'vp8', simulcast: true,
          degradationPreference: 'maintain-resolution', screenShareEncoding: { maxBitrate: WINDOW_SHARE.bps, maxFramerate: WINDOW_SHARE.fps } };
        if (LK.VideoPreset) opts.screenShareSimulcastLayers = [new LK.VideoPreset(SCREEN.low.w, SCREEN.low.h, SCREEN.low.bps, SCREEN.low.fps)];
        return room.localParticipant.publishTrack(video, opts).then(function () {
          if (S.room !== room) { drop(); return; }
          S.shareTrack = video; S.shareKind = 'window'; S.shareHow = 'window'; S.shareTarget = null; S.sharing = true; S.shareFps = WINDOW_SHARE.fps;
          var surface = ''; try { surface = (video.getSettings && video.getSettings().displaySurface) || ''; } catch (e) {}
          S.shareSurface = surface;
          closeShareMenu(false);
          video.addEventListener('ended', function () { if (S.shareTrack === video) { stopShare(); say('Stopped sharing ' + surfaceWords(surface) + '.'); } });
          var sound = audio ? room.localParticipant.publishTrack(audio, { source: LK.Track.Source.ScreenShareAudio, name: WINDOW_SHARE.audioName, dtx: false, red: false, audioPreset: { maxBitrate: WINDOW_SHARE.audioBps } }).then(function () {
            if (S.shareTrack === video) S.shareAudio = audio; else { try { audio.stop(); } catch (e) {} }
          }, function () { try { audio.stop(); } catch (e) {} }) : Promise.resolve();
          return sound.then(function () {
            syncRecorder();
            say('🖥 The class sees ' + surfaceWords(surface) + (audio ? ', with its sound' : (surface === 'browser' ? ' (no sound came with it — tick “Also share tab audio” for a video)' : '')) + (S.rec ? ' — and the recording records it' : '') + '. Press “🔁 Switch” to share something else, or “🔴 Sharing” to stop.');
            tellShare(); paintControls(); layout();
          });
        }).catch(function (e) { drop(); throw e; });
      }).catch(function (e) {
        if (shareRefusedBySystem(e)) say(shareSystemWords());
        else if (!/permission|notallowed|abort/i.test((e && (e.name + e.message)) || '')) say('Sharing your screen: ' + ((e && e.message) || e));
      });
      return true;
    }

    /* ---------- 📞 the Zoom room's sound (v1.212.0) ----------
       The teacher picks where Zoom's sound is: the Zoom WINDOW (Chrome asks
       inside the tap) or a sound INPUT (a loopback cable or a microphone).
       It goes through ONE gain (the duck) and a meter into a fresh track,
       published as the teacher's `zoom` screen-share audio — so it is never
       muted with the teacher's microphone and every child here receives it.
       The capture asks Chrome to leave this page's own sound out
       (restrictOwnAudio), so a child here is never sent back to themselves. */
    function zoomSupported() {
      var md = root.navigator && navigator.mediaDevices;
      return !!(md && (md.getDisplayMedia || md.getUserMedia) && (root.AudioContext || root.webkitAudioContext));
    }
    function startZoom(route, deviceId) {
      if (!isTeacher() || !S.room || !S.LK) { say('Start the class first, then bring Zoom in.'); return; }
      var md = root.navigator && navigator.mediaDevices;
      if (!md) { say('This browser cannot capture sound.'); return; }
      var room = S.room, LK = S.LK;
      var ask = zoomCaptureConstraints(route, deviceId);
      var seq = ++S.zoomSeq;
      S.zoomBusy = true; paintSide(true);
      // Asked inside the tap: the browser only lets a capture start from a press.
      var got = route === 'input' ? md.getUserMedia(ask) : md.getDisplayMedia(ask);
      Promise.resolve(got).then(function (stream) {
        var src = stream.getAudioTracks()[0];
        // A window share keeps its (tiny) picture only so Chrome keeps the
        // sound; it is never published.
        if (!src) {
          stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
          throw new Error(route === 'input' ? 'That input gave no sound.' : 'No sound came with that share. Tick “Also share window audio” (or system audio) and try again.');
        }
        if (seq !== S.zoomSeq || S.room !== room || !isTeacher()) { stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} }); return; }
        stopZoom(true);
        var Ctx = root.AudioContext || root.webkitAudioContext;
        var ctx = new Ctx({ latencyHint: 'interactive' });
        var input = ctx.createMediaStreamSource(new MediaStream([src]));
        var gain = ctx.createGain();
        var meter = ctx.createAnalyser();
        meter.fftSize = 512;
        var out = ctx.createMediaStreamDestination();
        input.connect(gain); gain.connect(meter); gain.connect(out);
        gain.gain.value = duckGain(false, 0, 0, S.prefs.zoomGain);
        var track = out.stream.getAudioTracks()[0];
        var z = { route: route, label: oneLine(src.label, 120), stream: stream, src: src, ctx: ctx, gain: gain, meter: meter, track: track,
          heldUntil: 0, talking: false, level: 0, timer: 0, buf: new Float32Array(meter.fftSize) };
        S.zoom = z;
        src.addEventListener('ended', function () { if (S.zoom === z) { stopZoom(); say('Zoom’s sound stopped (the share ended).'); } });
        if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(function () {});
        var opts = { source: LK.Track.Source.ScreenShareAudio, name: ZOOM.name, dtx: false, red: true, audioPreset: { maxBitrate: ZOOM.bps } };
        return room.localParticipant.publishTrack(track, opts).then(function () {
          if (S.zoom !== z) return;
          z.timer = setInterval(zoomMeterTick, ZOOM.meterMs);
          syncRecorder();
          var hint = route === 'input' ? loopbackHint(z.label) : null;
          say('📞 Zoom is in the class' + (z.label ? ' (' + z.label + ')' : '') + '.' + (hint && hint.kind !== 'loopback' ? ' ' + hint.note : ''));
        });
      }).catch(function (e) {
        if (seq === S.zoomSeq && !/permission|notallowed|abort/i.test((e && (e.name + e.message)) || '')) say('Zoom sound: ' + ((e && e.message) || e));
        if (seq === S.zoomSeq && S.zoom && !S.zoom.timer) stopZoom(true);
      }).then(function () {
        if (seq === S.zoomSeq) S.zoomBusy = false;
        paintControls(); paintSide(true);
      });
    }
    function stopZoom(quiet) {
      var z = S.zoom;
      S.zoom = null;
      if (!z) return;
      clearInterval(z.timer);
      try { if (S.room && S.room.localParticipant && z.track) S.room.localParticipant.unpublishTrack(z.track); } catch (e) {}
      try { z.track && z.track.stop(); } catch (e) {}
      try { z.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      try { z.ctx.close(); } catch (e) {}
      if (S.rec) { try { S.rec.setAudio('zoom', null); } catch (e) {} }
      if (!quiet) { paintControls(); paintSide(true); }
    }
    // Every tick: the meter, and the duck decided by `duckGain` from who is
    // speaking here (LiveKit's own active-speaker list, `zoomSpeakers`).
    function zoomMeterTick() {
      var z = S.zoom;
      if (!z) return;
      try { z.meter.getFloatTimeDomainData(z.buf); z.level = rmsLevel(z.buf); } catch (e) { z.level = 0; }
      var g = S.prefs.zoomDuck === false ? duckGain(false, 0, 0, S.prefs.zoomGain) : duckGain(z.talking, now(), z.heldUntil, S.prefs.zoomGain);
      try { z.gain.gain.setTargetAtTime(g, z.ctx.currentTime, 0.08); } catch (e) { try { z.gain.gain.value = g; } catch (x) {} }
      if (S.zoomBar) S.zoomBar.style.width = Math.round(Math.min(1, z.level * 4) * 100) + '%';
      if (S.zoomDuckNote) S.zoomDuckNote.textContent = g < (S.prefs.zoomGain == null ? 1 : S.prefs.zoomGain) ? '↓ turned down while a child here speaks' : '';
    }
    function zoomSpeakers(ids) {
      var z = S.zoom;
      if (!z) return;
      var talking = Object.keys(ids || {}).some(function (id) { return roleOfIdentity(id) === 'student'; });
      if (z.talking && !talking) z.heldUntil = now() + ZOOM.duckHoldMs;
      z.talking = talking;
    }
    function zoomInputs() {
      var md = root.navigator && navigator.mediaDevices;
      if (!md || !md.enumerateDevices) return Promise.resolve([]);
      return md.enumerateDevices().then(function (list) {
        return (list || []).filter(function (d) { return d.kind === 'audioinput'; }).map(function (d, i) {
          return { id: d.deviceId, label: d.label || ('Sound input ' + (i + 1)) , named: !!d.label };
        });
      }, function () { return []; });
    }

    /* ---------- 📞 the Zoom panel: the feed, the volume and the guide ---------- */
    function paintZoom(box) {
      var z = S.zoom;
      box.appendChild(caption('h4', 'vcZoomH', '📞 Zoom hybrid'));
      box.appendChild(el('p', 'vcMuted', 'Children in a Zoom meeting take the same class: they hear the children here, you hear them, and they answer the pop-ups on a phone.'));
      var card = el('div', 'vcCard vcZoomCard');
      if (!zoomSupported()) {
        card.appendChild(el('p', 'vcMsg', 'This browser cannot capture sound. Use Chrome or Edge on a computer.'));
        box.appendChild(card);
      } else if (z) {
        card.appendChild(caption('p', 'vcZoomLive', '🟢 Zoom’s sound is in the class'));
        if (z.label) card.appendChild(el('p', 'vcMuted', 'From: ' + z.label));
        var meter = el('div', 'vcZoomMeter');
        S.zoomBar = el('div', 'vcZoomLevel');
        meter.appendChild(S.zoomBar);
        card.appendChild(meter);
        S.zoomDuckNote = el('p', 'vcMuted vcZoomDuck', '');
        card.appendChild(S.zoomDuckNote);
        var volRow = el('label', 'vcZoomRow');
        volRow.appendChild(el('span', '', 'Volume'));
        var vol = el('input');
        vol.type = 'range'; vol.min = '0'; vol.max = '200'; vol.step = '5';
        vol.value = String(Math.round((S.prefs.zoomGain == null ? 1 : S.prefs.zoomGain) * 100));
        vol.setAttribute('aria-label', 'Zoom volume');
        var volText = el('span', 'vcMuted', vol.value + '%');
        vol.addEventListener('input', function () { S.prefs.zoomGain = Number(vol.value) / 100; volText.textContent = vol.value + '%'; savePrefs(); });
        volRow.appendChild(vol); volRow.appendChild(volText);
        card.appendChild(volRow);
        var duckRow = el('label', 'vcZoomRow');
        var duck = el('input'); duck.type = 'checkbox'; duck.checked = S.prefs.zoomDuck !== false;
        duck.addEventListener('change', function () { S.prefs.zoomDuck = !!duck.checked; savePrefs(); });
        duckRow.appendChild(duck);
        duckRow.appendChild(el('span', '', 'Turn Zoom down while a child here is speaking (stops double-talk)'));
        card.appendChild(duckRow);
        if (z.route === 'input') { var h = loopbackHint(z.label); card.appendChild(el('p', 'vcZoomHint ' + h.kind, h.note)); }
        card.appendChild(action('vcDanger', '⏹ Stop Zoom sound', 'Take the Zoom room out of the class', function () { stopZoom(); }));
        box.appendChild(card);
      } else {
        S.zoomBar = null; S.zoomDuckNote = null;
        var canWin = !!(root.navigator && navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
        if (canWin) card.appendChild(btn('vcPrimary', S.zoomBusy ? 'Waiting for your pick…' : '🪟 Pick the Zoom window', 'Chrome asks which window: choose Zoom, with its sound on', function () { startZoom('display'); }));
        card.appendChild(el('p', 'vcMuted', 'or bring it in from a sound input:'));
        var row = el('div', 'vcZoomRow');
        var sel = el('select', 'vcSelect');
        sel.setAttribute('aria-label', 'Sound input with Zoom in it');
        sel.appendChild(new Option('Loading inputs…', ''));
        var hint = el('p', 'vcZoomHint', '');
        var use = btn('', '🎚 Use this input', 'Bring the Zoom room in from this input', function () { startZoom('input', sel.value); });
        use.disabled = true;
        sel.addEventListener('change', function () {
          var o = sel.options[sel.selectedIndex];
          var h = loopbackHint(o ? o.textContent : '');
          hint.className = 'vcZoomHint ' + h.kind; hint.textContent = h.note;
          use.disabled = !sel.value;
        });
        row.appendChild(sel); row.appendChild(use);
        card.appendChild(row);
        card.appendChild(hint);
        zoomInputs().then(function (list) {
          clear(sel);
          if (!list.length) { sel.appendChild(new Option('No sound inputs found', '')); return; }
          list.forEach(function (d) { sel.appendChild(new Option(d.label, d.id)); });
          var best = list.filter(function (d) { return loopbackHint(d.label).kind === 'loopback'; })[0];
          if (best) sel.value = best.id;
          sel.dispatchEvent(new Event('change'));
        });
        if (!S.room) card.appendChild(el('p', 'vcMsg', 'Start the class first.'));
        box.appendChild(card);
      }
      // The Zoom children's own links.
      var links = el('div', 'vcCard');
      links.appendChild(caption('h4', 'vcZoomH', '📱 The Zoom children'));
      links.appendChild(el('p', 'vcMuted', 'Each child opens their 📱 Zoom link on a phone. It knows their name, takes no camera or sound, and only shows your questions: they watch and listen on Zoom. Their answers count like everyone else’s.'));
      var zoomKids = presentStudents().filter(function (id) { var p = S.session.people[id]; return p && p.via === 'zoom'; })
        .map(function (id) { return S.session.people[id].name; });
      links.appendChild(el('p', 'vcMsg', zoomKids.length ? 'Answering from Zoom now: ' + zoomKids.join(', ') : 'No Zoom child has joined yet.'));
      links.appendChild(action('', '🔗 Links & PINs', 'Every child’s link, with a 📱 Zoom link for each', function () { openPasses(); }));
      box.appendChild(links);
      // The guide.
      var g = el('div', 'vcCard vcZoomGuide');
      g.appendChild(caption('h4', 'vcZoomH', '🧭 Setting it up'));
      var which = S.zoomGuide || guideFor(root.navigator && (navigator.userAgentData && navigator.userAgentData.platform || navigator.platform));
      var tabs = el('div', 'vcSeg');
      ['mac', 'windows'].forEach(function (k) {
        var b = btn('vcSegBtn' + (which === k ? ' on' : ''), ZOOM_GUIDE[k].title, null, function () { S.zoomGuide = k; paintSide(); });
        b.setAttribute('aria-pressed', which === k ? 'true' : 'false');
        tabs.appendChild(b);
      });
      g.appendChild(tabs);
      var ol = el('ol', 'vcZoomSteps');
      ZOOM_GUIDE[which].steps.forEach(function (t) { ol.appendChild(el('li', '', t)); });
      g.appendChild(ol);
      box.appendChild(g);
    }

    /* ---------- 🚪 the lesson-time door ---------- */
    function letIn() {
      if (!isTeacher()) return;
      call('letin', { on: true }).then(function (res) {
        S.door = res.gate ? Object.assign({}, res.gate, { skew: Number(res.gate.now) ? Number(res.gate.now) - now() : 0 }) : { open: true };
        say('Students can join now.');
        paintControls();
      }, function (e) { say((e && e.message) || 'Could not let students in.'); });
    }

    /* ---------- 📼 recording the class (live-class-record.js does the work) ---------- */
    function fmtRecClock(ms) {
      var sec = Math.floor(ms / 1000), h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), r = sec % 60;
      return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(r).padStart(2, '0');
    }
    function startRecording() {
      if (!isTeacher() || !S.room || S.rec || S.recStarting || !env.recorder || typeof env.recorder.start !== 'function') return;
      S.recStarting = true;
      var room = S.room;
      Promise.resolve(env.recorder.start({ uid: typeof env.teacherUid === 'function' ? env.teacherUid() : '', epoch: S.epoch, slot: S.slot, slotLabel: S.slotLabel || '' }))
        .then(function (h) {
          S.recStarting = false;
          if (!h) return;
          if (S.room !== room || !isTeacher()) { h.stop(); return; }
          S.rec = h;
          syncRecorder(); paintControls();
        }, function (e) {
          S.recStarting = false;
          say('The class is not being recorded: ' + ((e && e.message) || e));
          paintControls();
        });
    }
    function stopRecording(tell) {
      var h = S.rec;
      S.rec = null; S.recKeys = {};
      if (!h) return;
      h.stop();
      if (tell) say('Recording stopped. It is finishing its upload in the background — you can carry on.');
      paintControls();
    }
    // Every picture and voice the recording should hold, asked afresh each
    // time (a restarted camera or microphone is a new track).
    function syncRecorder() {
      var h = S.rec;
      if (!h || !S.room || !S.LK) return;
      var T = S.LK.Track.Source, lp = S.room.localParticipant;
      var trackOf = function (pub, muted) { return pub && pub.track && !(muted && pub.isMuted) ? pub.track.mediaStreamTrack : null; };
      try {
        h.setVideo('camera', trackOf(lp.getTrackPublication(T.Camera), true));
        h.setVideo('screen', S.shareTrack || trackOf(lp.getTrackPublication(T.ScreenShare), false));
        h.setAudio('self', trackOf(lp.getTrackPublication(T.Microphone), false));
        h.setAudio('zoom', S.zoom && S.zoom.track ? S.zoom.track : null);
        // v1.245.0: a shared tab's or window's own sound goes into the recording too.
        h.setAudio('windowsound', S.shareAudio || null);
        var keys = {};
        S.room.remoteParticipants.forEach(function (p) {
          var a = p.getTrackPublication(T.Microphone);
          var t = a && a.isSubscribed ? trackOf(a, false) : null;
          if (t) { keys[p.identity] = true; h.setAudio(p.identity, t); }
        });
        Object.keys(S.recKeys || {}).forEach(function (k) { if (!keys[k]) h.setAudio(k, null); });
        S.recKeys = keys;
        if (typeof env.currentDoc === 'function') h.noteDoc(env.currentDoc());
      } catch (e) {}
    }

    function showAudioGate(on) {
      if (quietHere()) on = false;
      S.audioBlocked = !!on;
      if (S.gate) S.gate.hidden = !on;
    }
    function setNet(text, tone) {
      if (!S.netBadge) return;
      S.netBadge.textContent = text || '';
      S.netBadge.className = 'vcNet' + (tone ? ' ' + tone : '');
    }
    function onQuality(q, p) {
      var id = p && p.identity;
      if (!id) return;
      var word = qualityWord(q);
      S.quality[id] = word;
      var tile = S.tiles[id];
      if (tile) tile.net.textContent = word === 'Weak' || word === 'Lost' ? word : '';
      if (S.room && p === S.room.localParticipant) {
        setNet(word === 'Weak' || word === 'Lost' ? '📶 ' + word + ' wifi' : '', word === 'Weak' || word === 'Lost' ? 'warn' : '');
        if (S.role === 'student' && !S.prefs.lowData && S.prefs.autoLow) {
          if (word === 'Weak' || word === 'Lost') {
            if (!S.poorSince) S.poorSince = now();
            else if (now() - S.poorSince > LIMITS.poorLowDataMs) { S.poorSince = 0; setLowData(true, true); }
          } else {
            S.poorSince = 0;
          }
        }
      }
    }

    /* ---------- tracks ---------- */
    function sourceOf(pub) {
      var s = pub && pub.source;
      var T = S.LK && S.LK.Track && S.LK.Track.Source;
      if (T) {
        if (s === T.Camera) return 'camera';
        if (s === T.ScreenShare) return 'screen';
        if (s === T.Microphone) return 'microphone';
        if (s === T.ScreenShareAudio) return 'screen_audio';
      }
      return String(s || '').toLowerCase().replace('screen_share', 'screen');
    }
    function participantIn(p) {
      if (!p || !validIdentity(p.identity)) return;
      var r = roleOfIdentity(p.identity);
      if (S.role === 'teacher' && r === 'student') {
        var a = p.attributes || {};
        S.session = personJoined(S.session, { identity: p.identity, name: p.name, kind: a.kind, rosterId: a.rosterId, home: a.home, uid: a.uid }, now());
        saveSoon();
        tileFor(p.identity, p.name);
        paintSide();
      }
      if (S.role === 'student') p.trackPublications.forEach(function (pub) { subscribeOne(pub, p); });
    }
    function participantOut(p) {
      if (!p) return;
      if (S.role === 'teacher' && roleOfIdentity(p.identity) === 'student') {
        S.session = personLeft(S.session, p.identity, now());
        delete S.hands[p.identity];
        if (S.statuses) delete S.statuses[p.identity];
        saveSoon();
        dropTile(p.identity);
        paintControls(); paintSide();
      }
      if (S.role === 'student' && roleOfIdentity(p.identity) === 'teacher') {
        if (S.mainEmpty) S.mainEmpty.textContent = 'Your teacher’s connection dropped. Waiting for them…';
      }
    }
    function subscribeOne(pub, p) {
      if (S.role !== 'student' || !pub || !p || !pub.setSubscribed) return;
      var want = wantTrack('student', S.prefs, p.identity, sourceOf(pub));
      try { if (pub.isSubscribed !== want) pub.setSubscribed(want); } catch (e) {}
      // A teacher's screen is read, so ask for its sharpest layer.
      if (want && sourceOf(pub) === 'screen' && pub.setVideoQuality && S.LK.VideoQuality) { try { pub.setVideoQuality(S.LK.VideoQuality.HIGH); } catch (e) {} }
    }
    function applySubscriptions() {
      if (!S.room || S.role !== 'student') return;
      S.room.remoteParticipants.forEach(function (p) { p.trackPublications.forEach(function (pub) { subscribeOne(pub, p); }); });
    }
    function mediaKey(identity, source) { return identity + '|' + source; }
    function trackIn(track, pub, p) {
      var source = sourceOf(pub);
      var key = mediaKey(p.identity, source);
      if (track.kind === 'audio') {
        var a = track.attach();
        a.dataset.vcKey = key;
        // 🧪 A demo student window is quiet unless asked: the teacher's own
        // speakers would play their voice back into their own microphone.
        if (quietHere()) a.muted = true;
        S.audioBox.appendChild(a);
        S.mediaEls[key] = { el: a, track: track };
        syncRecorder();
        return;
      }
      var v = track.attach();
      v.playsInline = true; v.muted = true; v.autoplay = true;
      v.setAttribute('playsinline', '');
      v.className = 'vcVideo vcV-' + source;
      S.mediaEls[key] = { el: v, track: track, identity: p.identity, source: source };
      layout();
    }
    function trackOut(track, pub, p) {
      var key = mediaKey(p.identity, sourceOf(pub));
      var m = S.mediaEls[key];
      if (m) { try { track.detach(m.el); } catch (e) {} try { m.el.remove(); } catch (e) {} delete S.mediaEls[key]; }
      layout();
    }
    function localTrackIn(pub) {
      var source = sourceOf(pub);
      if (source !== 'camera' || !pub.track) { paintControls(); layout(); return; }
      var v = pub.track.attach();
      v.playsInline = true; v.muted = true; v.setAttribute('playsinline', '');
      v.className = 'vcVideo vcV-self' + (S.prefs.mirror ? ' mirror' : '');
      S.mediaEls[mediaKey('self', 'camera')] = { el: v, track: pub.track, identity: 'self', source: 'camera' };
      paintControls(); layout();
    }
    function localTrackOut(pub) {
      var source = sourceOf(pub);
      var key = mediaKey('self', source);
      var m = S.mediaEls[key];
      if (m) { try { m.el.remove(); } catch (e) {} delete S.mediaEls[key]; }
      paintControls(); layout();
    }
    /* 🖥 v1.225.0 — the teacher's camera beside a shared worksheet, sized by
       the child. The controls are built once with the picture and are never
       videos, so the clean-up in layout() (which removes stale <video>s only)
       leaves them alone. */
    function buildPipControls() {
      var pip = S.pip;
      if (S.pipObs) { try { S.pipObs.disconnect(); } catch (e) {} S.pipObs = null; }
      pip.classList.add('vcPipSized');
      var grip = el('div', 'vcPipGrip');
      grip.title = 'Drag to make your teacher bigger or smaller';
      grip.setAttribute('aria-hidden', 'true');
      var tools = el('div', 'vcPipTools');
      var less = btn('vcPipBtn', '−', 'Make your teacher smaller', function () { setPip(pipStep(S.prefs.pipW, -1), true); });
      var more = btn('vcPipBtn', '+', 'Make your teacher bigger', function () { setPip(pipStep(S.prefs.pipW, 1), true); });
      tools.appendChild(less); tools.appendChild(more);
      pip.appendChild(grip); pip.appendChild(tools);
      S.pipLess = less; S.pipMore = more;
      var rs = null;
      grip.addEventListener('pointerdown', function (e) {
        if (e.button > 0) return;
        rs = { id: e.pointerId, x: e.clientX, y: e.clientY, w: pip.getBoundingClientRect().width || 0 };
        try { grip.setPointerCapture(e.pointerId); } catch (err) {}
        pip.classList.add('resizing');
        e.preventDefault();
        e.stopPropagation();
      });
      grip.addEventListener('pointermove', function (e) {
        if (!rs || e.pointerId !== rs.id) return;
        setPip(pipDragFrac(rs.w, e.clientX - rs.x, e.clientY - rs.y, S.stage ? S.stage.clientWidth : 0), false);
      });
      function end(e) {
        if (!rs || e.pointerId !== rs.id) return;
        rs = null;
        pip.classList.remove('resizing');
        savePrefs();
      }
      grip.addEventListener('pointerup', end);
      grip.addEventListener('pointercancel', end);
      grip.addEventListener('lostpointercapture', end);
      pip.addEventListener('dblclick', function (e) {
        if (e.target && e.target.closest && e.target.closest('button')) return;
        setPip(pipStep(S.prefs.pipW, 'toggle'), true);
      });
      if (root.ResizeObserver && S.stage) {
        try { S.pipObs = new root.ResizeObserver(function () { sizePip(); }); S.pipObs.observe(S.stage); } catch (e) {}
      }
    }
    function setPip(frac, save) {
      S.prefs.pipW = cleanPipFrac(frac);
      sizePip();
      if (save) savePrefs();
    }
    function sizePip() {
      if (!S.pip || !S.stage || S.role === 'teacher') return;
      var sw = S.stage.clientWidth || 0, sh = S.stage.clientHeight || 0;
      if (!sw) return;
      var w = pipWidth(S.prefs.pipW, sw, sh);
      S.pip.style.width = w + 'px';
      S.stage.style.setProperty('--vc-pip-w', (S.pip.hidden ? 0 : w) + 'px');
      if (S.pipLess) S.pipLess.disabled = cleanPipFrac(S.prefs.pipW) <= PIP.min;
      if (S.pipMore) S.pipMore.disabled = cleanPipFrac(S.prefs.pipW) >= PIP.max || w >= pipWidth(PIP.max, sw, sh);
      S.pip.classList.toggle('tiny', w < 170);
    }

    function put(container, node) {
      if (!container || !node) return;
      if (node.parentNode !== container) {
        container.appendChild(node);
        // Moving a playing <video> can pause it (Safari): play it again.
        if (node.play) { var pr = node.play(); if (pr && pr.catch) pr.catch(function () {}); }
      }
    }
    function tileMic(tile, muted) {
      if (muted && !tile.mic.firstChild) {
        tile.mic.appendChild(icon('mute'));
        tile.mic.setAttribute('role', 'img');
        tile.mic.setAttribute('aria-label', 'Muted');
        tile.mic.title = 'Muted';
      } else if (!muted && tile.mic.firstChild) {
        clear(tile.mic);
        tile.mic.removeAttribute('role');
        tile.mic.removeAttribute('aria-label');
        tile.mic.removeAttribute('title');
      }
    }
    function tileFor(identity, name) {
      if (S.tiles[identity]) { if (name) S.tiles[identity].name.textContent = name; return S.tiles[identity]; }
      var t = { el: el('div', 'vcTile'), media: el('div', 'vcTileMedia'), name: el('div', 'vcTileName', name || ''), badge: el('div', 'vcTileBadge'), net: el('div', 'vcTileNet'), hand: withIcon(el('div', 'vcTileHand'), 'hand'), initials: el('div', 'vcInitials', initials(name)),
        // 💬 v1.229.0: a reaction for a few seconds; a ✅ ❌ 🐢 🐇 ☕ until cleared; 🔇 when muted.
        react: el('div', 'vcTileReact'), status: el('div', 'vcTileStatus'), mic: el('div', 'vcTileMic') };
      t.hand.hidden = true;
      t.hand.setAttribute('aria-label', 'Hand raised');
      t.hand.setAttribute('role', 'img');
      t.el.dataset.identity = identity;
      if (S.session && S.session.people[identity] && S.session.people[identity].via === 'zoom') t.el.classList.add('vcViaZoom');
      if (S.session && S.session.people[identity] && isAwayNow(cleanPerson(S.session.people[identity]))) t.el.classList.add('vcOutNow');
      t.media.appendChild(t.initials);
      t.el.appendChild(t.media); t.el.appendChild(t.name); t.el.appendChild(t.badge); t.el.appendChild(t.net); t.el.appendChild(t.hand);
      t.el.appendChild(t.react); t.el.appendChild(t.status); t.el.appendChild(t.mic);
      if (S.role === 'teacher') {
        t.el.tabIndex = 0;
        t.el.title = 'Tap for this student';
        t.el.addEventListener('click', function () { S.focusPerson = identity; S.tab = 'people'; showSide(true); paintSide(); });
        t.el.addEventListener('keydown', function (e) {
          if (e.target !== t.el || (e.key !== 'Enter' && e.key !== ' ')) return;
          e.preventDefault(); e.stopPropagation(); t.el.click();
        });
        // 🎛 v1.228.0: this student's own controls, on their tile.
        t.ctl = el('div', 'vcTileCtl');
        t.ctl.setAttribute('role', 'toolbar');
        t.ctl.setAttribute('aria-label', 'Controls for ' + (name || 'this student'));
        t.ctl.addEventListener('click', function (e) { e.stopPropagation(); });
        t.ctl.addEventListener('keydown', function (e) { e.stopPropagation(); });
        // 💬 v1.233.0: the message button is its OWN button, coloured and
        // labelled, top right of every student's tile — not one grey icon
        // among four. It opens the quick box right there (openQuickMsg).
        t.msg = btn('vcTileMsg', null, 'Message ' + (name || 'this student') + ' — only they see it', function (e) {
          e.stopPropagation();
          openQuickMsg(identity, t.msg);
        });
        t.msgIcon = controlArt('💬', 'vcTileMsgIcon');
        t.msgIcon.setAttribute('aria-hidden', 'true');
        t.msgLabel = el('span', 'vcTileMsgLabel', 'Message');
        t.msg.appendChild(t.msgIcon);
        t.msg.appendChild(t.msgLabel);
        t.el.appendChild(t.ctl);
        t.el.appendChild(t.msg);
      }
      S.tiles[identity] = t;
      return t;
    }
    // The strip on a teacher's tile: 🎤 mute now / let speak ·
    // 🔒 allow / stop unmuting · 📷 camera off / allow · ⋯ everything else.
    // (💬 has its own button since v1.233.0: paintTileMsg.)
    function paintTileCtl(identity, t) {
      if (!t || !t.ctl || S.role !== 'teacher') return;
      var pm = permOf(identity), micLive = micLiveOf(identity), camLive = camLiveOf(identity);
      var busy = S.permBusy || {};
      var speaker = cleanTeacherView(S.prefs.tview) === 'speaker';
      var pinned = S.spotlight === identity;
      var sig = [pm.mic, pm.cam, micLive, camLive, !!busy[identity + ':mic'], !!busy[identity + ':cam'], S.mode, speaker, pinned].join('|');
      if (t.ctlSig === sig) return;
      t.ctlSig = sig;
      clear(t.ctl);
      var who = nameOf(identity);
      // 🎛 v1.249.0: each button carries a word beside its icon (shown once
      // the tile is wide enough to hold it), so "🔓" is never a riddle.
      function tbtn(cls, icon, word, title, onClick) {
        var b = btn('vcTileBtn' + (cls ? ' ' + cls : ''), null, title, onClick);
        b.appendChild(controlArt(icon, 'vcTileIcon'));
        b.appendChild(el('span', 'vcTileWord', word));
        return b;
      }
      t.ctl.appendChild(tbtn(micLive ? 'live' : '', micLive ? '🎤' : '🔇', micLive ? 'Mute' : pm.mic ? 'Ask to talk' : 'Let talk',
        micLive ? 'Mute ' + who + ' now' : pm.mic ? who + ' is muted — press to ask them to unmute' : who + ' is muted and cannot unmute — press to let them speak',
        function () { if (micLive) muteNow(identity, 'microphone'); else letSpeak(identity); }));
      var micLock = tbtn(pm.mic ? '' : 'lock', pm.mic ? '🔓' : '🔒', pm.mic ? 'Can unmute' : 'Can’t unmute',
        pm.mic ? who + ' may unmute themselves — press to stop that' : who + ' cannot unmute — press to allow it',
        function () { setPerm(identity, 'mic', !pm.mic); });
      micLock.disabled = !!busy[identity + ':mic'];
      t.ctl.appendChild(micLock);
      var camB = tbtn(pm.cam ? (camLive ? 'live' : '') : 'lock', pm.cam ? (camLive ? '📷' : '🚫') : '🔒📷', !pm.cam ? 'Allow cam' : camLive ? 'Cam off' : 'Block cam',
        !pm.cam ? who + '’s camera is turned off by you — press to allow it' : camLive ? 'Turn ' + who + '’s camera off (they may turn it on again)' : who + '’s camera is off — press to stop them turning it on',
        function () { if (!pm.cam) setPerm(identity, 'cam', true); else if (camLive) muteNow(identity, 'camera'); else setPerm(identity, 'cam', false); });
      camB.disabled = !!busy[identity + ':cam'];
      t.ctl.appendChild(camB);
      // 📌 In Speaker view a tile can be pinned big (a second press lets the
      // view follow whoever is talking again).
      if (speaker) t.ctl.appendChild(tbtn('vcPinBtn' + (pinned ? ' hot' : ''), '📌', pinned ? 'Unpin' : 'Pin big',
        pinned ? 'Stop pinning ' + who + ' — the view follows whoever talks' : 'Keep ' + who + ' big in Speaker view',
        function () { S.spotlight = pinned ? '' : identity; layout(); }));
      t.ctl.appendChild(tbtn('', '⋯', 'More', 'Everything for ' + who + ' (ask just them, remove…)', function () { S.focusPerson = identity; S.tab = 'people'; showSide(true); paintSide(); }));
    }
    // 💬 v1.233.0: the tile's message button — "💬 Message", or "💬 2 new"
    // in orange when the child has written and the teacher has not read it.
    function paintTileMsg(identity, t) {
      if (!t || !t.msg || S.role !== 'teacher') return;
      var w = msgPillWords(nameOf(identity), unreadOf(identity));
      var open = !!(S.quick && S.quick.who === identity && S.quickBox && !S.quickBox.hidden);
      var sig = [w.label, w.title, open].join('|');
      if (t.msgSig === sig) return;
      t.msgSig = sig;
      t.msgLabel.textContent = w.label;
      t.msg.title = w.title;
      t.msg.setAttribute('aria-label', w.title);
      t.msg.setAttribute('aria-expanded', open ? 'true' : 'false');
      t.msg.classList.toggle('hot', w.hot);
      t.msg.classList.toggle('open', open);
    }
    function dropTile(identity) {
      var t = S.tiles[identity];
      if (t) { try { t.el.remove(); } catch (e) {} delete S.tiles[identity]; }
    }
    function initials(name) {
      return oneLine(name, 60).split(' ').filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '🙂';
    }
    function media(identity, source) { var m = S.mediaEls[mediaKey(identity, source)]; return m ? m.el : null; }
    function teacherIdentity() {
      var id = '';
      if (S.room) S.room.remoteParticipants.forEach(function (p) { if (roleOfIdentity(p.identity) === 'teacher') id = p.identity; });
      return id;
    }

    // Where every picture goes, decided from scratch each time something changes.
    function layout() {
      if (S.mode !== 'live' || !S.stage) return;
      // A muted camera can still have an attached LiveKit video. Leave the
      // track alone, but do not cover a tile with a black preview.
      var local = S.room && S.room.localParticipant;
      var selfCam = local && local.isCameraEnabled === false ? null : media('self', 'camera');
      if (S.role === 'teacher') {
        var ids = Object.keys(S.tiles).sort(function (a, b) {
          var ha = S.hands[a] ? 0 : 1, hb = S.hands[b] ? 0 : 1;
          if (ha !== hb) return ha - hb;
          return (S.tiles[a].name.textContent || '').localeCompare(S.tiles[b].name.textContent || '');
        });
        // 👥 v1.249.0: Speaker view puts one student first and big.
        var speakerView = cleanTeacherView(S.prefs.tview) === 'speaker' && ids.length > 1;
        var spot = speakerView ? speakerSpot(ids) : '';
        S.spotNow = spot;
        if (spot) ids = [spot].concat(ids.filter(function (x) { return x !== spot; }));
        S.grid.classList.toggle('vcSpeakerGrid', !!spot);
        ids.forEach(function (id) {
          var t = S.tiles[id];
          put(S.grid, t.el);
          t.el.classList.toggle('vcSpot', id === spot);
          t.el.classList.toggle('vcPinned', !!spot && id === S.spotlight);
          var v = media(id, 'camera');
          var pub = null;
          try { var rp = S.room.getParticipantByIdentity ? S.room.getParticipantByIdentity(id) : null; pub = rp && S.LK ? rp.getTrackPublication(S.LK.Track.Source.Camera) : null; } catch (e) {}
          var showVideo = v && !(pub && pub.isMuted) && S.prefs.tileVideo !== false;
          if (v) { if (showVideo) put(t.media, v); else if (v.parentNode) v.remove(); }
          t.initials.hidden = !!showVideo;
          var stt = S.statuses && S.statuses[id] ? cleanStatus(S.statuses[id].s) : '';
          t.status.textContent = stt ? STATUS_ICON[stt] : '';
          t.status.title = stt ? STATUS_WORDS[stt] : '';
          tileMic(t, micMutedFor(id));
          t.hand.hidden = !S.hands[id];
          t.el.classList.toggle('hand', !!S.hands[id]);
          paintTileCtl(id, t);
          paintTileMsg(id, t);
          t.el.classList.toggle('vcMicLocked', !permOf(id).mic);
          var q = currentQuestion();
          var e = q && S.session.answers[q.id] ? S.session.answers[q.id][id] : null;
          var mark = markOf(e);
          t.badge.textContent = !q ? '' : e ? (markWord(mark) || '✎') : meantFor(q, id) ? '…' : '';
          // A provisional mark (the key's, or Chung GPT's) is drawn dashed
          // until the teacher gives it.
          t.badge.className = 'vcTileBadge' + (e ? mark === true ? ' ok' : mark === false ? ' no' : mark === 'partial' ? ' part' : ' in' : '') +
            (e && mark != null && confirmedOf(e) == null ? ' prov' : '');
        });
        S.mainEmpty.hidden = ids.length > 0;
        if (!ids.length && S.mainEmpty.parentNode !== S.grid) S.grid.appendChild(S.mainEmpty);
        placeQuickMsg();
        if (ids.length && S.mainEmpty.parentNode) S.mainEmpty.remove();
        // Keep the column count stable while showing or hiding my own preview.
        var g = gridFor(ids.length, S.grid.clientWidth || 600, S.stage.clientHeight || S.grid.clientHeight || 400);
        S.grid.style.gridTemplateColumns = 'repeat(' + (spot ? Math.max(4, ids.length - 1) : g.cols) + ', minmax(0, 1fr))';
        S.grid.dataset.count = String(ids.length);
        if (selfCam) put(S.self, selfCam);
        S.self.hidden = !selfCam;
        S.grid.classList.toggle('vcReserveSelf', !!selfCam && ids.length > 0 && (!!spot || ids.length % g.cols === 0));
        S.pip.hidden = true;
        S.strip.hidden = true;
        S.stage.classList.toggle('sharing', !!S.sharing);
        syncRecorder();
        return;
      }
      // Student: the teacher's screen big, the teacher's camera small beside
      // it; the teacher's camera big when nothing is shared.
      var tid = teacherIdentity();
      var screen = tid ? media(tid, 'screen') : null;
      var cam = tid ? media(tid, 'camera') : null;
      // 🔳 v1.229.0: gallery view — everyone in tiles while nothing is shared.
      // A shared worksheet always comes first, as in Zoom.
      var gallery = S.prefs.view === 'gallery' && !screen && !answerOnlyHere();
      S.stage.classList.toggle('vcGallery', gallery);
      S.grid.hidden = !gallery;
      S.main.hidden = gallery;
      if (gallery) return layoutGallery(tid, cam, selfCam);
      var mainNode = screen || cam;
      Array.prototype.slice.call(S.main.querySelectorAll('video')).forEach(function (v) { if (v !== mainNode) v.remove(); });
      Array.prototype.slice.call(S.pip.querySelectorAll('video')).forEach(function (v) { if (v !== cam || !screen) v.remove(); });
      if (mainNode) { put(S.main, mainNode); S.mainEmpty.hidden = true; }
      else {
        S.mainEmpty.hidden = false;
        if (answerOnlyHere()) S.mainEmpty.textContent = 'Answering from this phone. Watch and listen on Zoom — a question pops up here when your teacher sends one.';
        else if (tid) S.mainEmpty.textContent = S.prefs.lowData ? 'Low data is on — you can hear your teacher.' : 'Your teacher’s camera is off.';
      }
      S.main.classList.toggle('screen', !!screen);
      if (screen && cam) { put(S.pip, cam); S.pip.hidden = false; } else S.pip.hidden = true;
      sizePip();
      if (selfCam && !S.prefs.hideSelf) put(S.self, selfCam);
      else if (selfCam && selfCam.parentNode) selfCam.remove();
      S.self.hidden = !selfCam || S.prefs.hideSelf;
      // Classmates
      var classmates = [];
      if (S.room && S.prefs.classmates && !S.prefs.lowData) {
        S.room.remoteParticipants.forEach(function (p) { if (roleOfIdentity(p.identity) === 'student') classmates.push(p); });
      }
      var keep = {};
      classmates.forEach(function (p) {
        keep[p.identity] = true;
        var t = tileFor(p.identity, p.name);
        put(S.strip, t.el);
        var v = media(p.identity, 'camera');
        if (v) put(t.media, v);
        t.initials.hidden = !!v;
      });
      Object.keys(S.tiles).forEach(function (id) { if (!keep[id]) dropTile(id); });
      S.strip.hidden = !classmates.length;
      // 💬 The message box lives on the stage, which a repaint replaces.
      if (S.chatBox && S.chatBox.parentNode !== S.stage) paintChatBox();
      if (S.talking) onSpeakers(S.talking);
    }
    // 👥 Who is big in the teacher's Speaker view: the pinned student, else
    // whoever was big already unless someone ELSE is talking now, else the
    // pure pick (talking → hand up → first). Sticky, so a cough elsewhere
    // does not throw the picture about.
    function speakerSpot(ids) {
      if (S.spotlight && ids.indexOf(S.spotlight) !== -1) return S.spotlight;
      var talking = S.talking || {};
      var someoneTalks = ids.some(function (id) { return talking[id]; });
      if (S.spotNow && ids.indexOf(S.spotNow) !== -1 && (!someoneTalks || talking[S.spotNow])) return S.spotNow;
      return spotlightPick(ids, '', talking, S.hands);
    }
    function speakerFollow() {
      if (S.role !== 'teacher' || S.mode !== 'live' || cleanTeacherView(S.prefs.tview) !== 'speaker' || S.spotlight) return;
      var ids = Object.keys(S.tiles);
      if (ids.length < 2) return;
      if (speakerSpot(ids) !== S.spotNow) layout();
    }
    function micMutedFor(identity) {
      try {
        var rp = S.room && S.room.getParticipantByIdentity ? S.room.getParticipantByIdentity(identity) : null;
        if (!rp || !S.LK) return false;
        var pub = rp.getTrackPublication(S.LK.Track.Source.Microphone);
        return !pub || !!pub.isMuted;
      } catch (e) { return false; }
    }
    // 🔳 The child's gallery: the teacher first, classmates by name, me last.
    function layoutGallery(tid, cam, selfCam) {
      Array.prototype.slice.call(S.main.querySelectorAll('video')).forEach(function (v) { v.remove(); });
      Array.prototype.slice.call(S.pip.querySelectorAll('video')).forEach(function (v) { v.remove(); });
      S.pip.hidden = true;
      S.strip.hidden = true;
      S.self.hidden = true;
      if (selfCam && selfCam.parentNode === S.self) selfCam.remove();
      var people = [];
      if (tid) people.push({ identity: tid, name: nameOf(tid) });
      if (S.room && !S.prefs.lowData) S.room.remoteParticipants.forEach(function (p) { if (roleOfIdentity(p.identity) === 'student') people.push({ identity: p.identity, name: p.name }); });
      if (S.identity && !S.prefs.hideSelf) people.push({ identity: S.identity, name: 'You' });
      var order = galleryOrder(people, tid, S.identity);
      var keep = {};
      order.forEach(function (id) {
        keep[id] = true;
        var p = people.filter(function (x) { return x.identity === id; })[0];
        var t = tileFor(id, id === tid ? nameOf(tid) : p.name);
        t.el.classList.toggle('vcTeacherTile', id === tid);
        t.el.classList.toggle('vcSelfTile', id === S.identity);
        put(S.grid, t.el);
        var v = id === tid ? (S.prefs.lowData ? null : cam) : id === S.identity ? selfCam : media(id, 'camera');
        Array.prototype.slice.call(t.media.querySelectorAll('video')).forEach(function (x) { if (x !== v) x.remove(); });
        if (v) put(t.media, v);
        t.initials.hidden = !!v;
        tileMic(t, id === S.identity ? !micOnNow() : micMutedFor(id));
      });
      Object.keys(S.tiles).forEach(function (id) { if (!keep[id]) dropTile(id); });
      var g = gridFor(order.length, S.grid.clientWidth || 600, S.grid.clientHeight || 400);
      S.grid.style.gridTemplateColumns = 'repeat(' + g.cols + ', minmax(0, 1fr))';
      S.grid.dataset.count = String(order.length);
      if (S.chatBox && S.chatBox.parentNode !== S.stage) paintChatBox();
      if (S.talking) onSpeakers(S.talking);
    }
    function paintPresence() {
      if (S.role === 'teacher') { paintSide(true); }
    }

    /* ================================================================
       DATA: the questions and the answers
       ================================================================ */
    function send(msg, identities) {
      var room = S.room;
      if (!room || !room.localParticipant) return Promise.resolve(false);
      var opts = { reliable: true, topic: TOPIC };
      if (identities && identities.length) opts.destinationIdentities = identities;
      try {
        return Promise.resolve(room.localParticipant.publishData(encode(msg), opts)).then(function () { return true; }, function () { return false; });
      } catch (e) { return Promise.resolve(false); }
    }
    function broadcast(msg) { return send(msg, null); }
    function sendTeacher(msg) {
      var tid = teacherIdentity();
      if (!tid) return Promise.resolve(false);
      return send(msg, [tid]);
    }
    function sendImage(dataUrl, ref, identities) {
      var parts = chunkImage(dataUrl, ref);
      return parts.reduce(function (p, part) { return p.then(function () { return send(part, identities); }); }, Promise.resolve());
    }

    function onData(msg, p) {
      var from = p && p.identity;
      // 💬 v1.233.0: the ONE door. A child's device takes nothing from another
      // child — before v1.233.0 a picture (msg.t 'img') was assembled from
      // anyone, so another child could replace a question's picture.
      // 🔕 v1.259.0: the teacher's message rules are part of the door.
      if (!hearsFrom(S.role, from, msg, S.chatRules)) return;
      if (msg.t === 'img') {
        if (S.role === 'teacher') {
          if (!/^p[A-Za-z0-9_-]{1,63}$/.test(msg.ref) || (S.photoOwners[msg.ref] && S.photoOwners[msg.ref] !== from)) return;
          S.photoOwners[msg.ref] = from;
        }
        var whole = S.assembler.add(msg);
        if (whole) imageArrived(msg.ref, whole, from);
        return;
      }
      if (S.role === 'teacher') {
        if (msg.t === 'hello') return onHello(from, msg);
        if (msg.t === 'a') return onAnswer(from, msg);
        if (msg.t === 'hand') return onHand(from, !!msg.up);
        if (msg.t === 'needimg') return onNeedImage(from, msg.ref);
        if (msg.t === 'focus') return onFocus(from, msg);
        if (msg.t === 'msg') return onChat(from, msg);
        if (msg.t === 'react') return onReact(from, msg);
        if (msg.t === 'status') return onStatus(from, msg);
        return;
      }
      // A student's device obeys only the teacher's identity, which the
      // server alone can hand out (hearsFrom, above).
      if (S.role !== 'student') return;
      // 👥 The only packet a classmate's device can get through the door is a
      // message, while the teacher allows it (hearsFrom). Nothing else.
      if (roleOfIdentity(from) !== 'teacher') return msg.t === 'msg' ? onPeerChat(from, msg) : undefined;
      if (msg.t === 'q') return onQuestion(msg.q);
      if (msg.t === 'state') return onState(msg);
      if (msg.t === 'qend') return onQuestionEnd(msg.id);
      if (msg.t === 'reveal') return onReveal(msg);
      if (msg.t === 'ack') return onAck(msg);
      if (msg.t === 'mark') return onMark(msg);
      if (msg.t === 'hand') {
        S.handUp = !!msg.up; paintControls();
        if (msg.speak) say('🎤 Your teacher would like to hear you — tap the microphone to unmute.');
        else if (!msg.up) say('Your teacher put your hand down.');
        return;
      }
      if (msg.t === 'msg') return onTeacherChat(msg);
      if (msg.t === 'perm') return onPerm(msg);
      if (msg.t === 'chat') return onChatRules(msg.rules, false);
      // 💬 v1.229.0: reactions, and the teacher clearing the feedback.
      if (msg.t === 'react') { if (msg.from !== S.identity) floatReaction(msg.e, oneLine(msg.name, LIMITS.name)); return; }
      if (msg.t === 'status') { if (msg.clear) { if (S.myStatus) say('Your teacher cleared the ✅ ❌ 🐢 🐇 answers.'); S.myStatus = ''; paintReactBox(); paintControls(); } return; }
      if (msg.t === 'end') { S.leaving = true; disconnect(); paintStudentEnded(); return; }
    }
    function restorePhotoOwners(session) {
      Object.keys(session.answers || {}).forEach(function (qid) {
        Object.keys(session.answers[qid]).forEach(function (id) {
          var e = session.answers[qid][id];
          (e.attempts || []).concat([e]).forEach(function (a) { if (a.ph) S.photoOwners[a.ph] = id; });
        });
      });
    }
    function savePicture(ref, dataUrl) {
      if (!isTeacher() || !S.session || typeof env.savePhoto !== 'function' || !validImage(dataUrl)) return;
      var writes = S.photoWrites, errors = S.photoErrors;
      if (writes[ref]) return;
      delete errors[ref];
      var job = writes[ref] = Promise.resolve(env.savePhoto(S.session.epoch, ref, dataUrl));
      job.then(function () { delete writes[ref]; }, function () {
        delete writes[ref]; errors[ref] = true;
        if (errors === S.photoErrors) say('A lesson picture could not be saved. Use Save now in Reports to retry.');
      });
    }
    function imageArrived(ref, dataUrl, from) {
      if (S.role === 'teacher' && (!S.session || S.photoOwners[ref] !== from)) return;
      S.images[ref] = dataUrl;
      if (S.role === 'teacher') {
        savePicture(ref, dataUrl);
        // An answer that was waiting for its photo can now be acknowledged.
        var waiting = S.pendingPhotos[ref];
        if (waiting) {
          delete S.pendingPhotos[ref];
          send({ t: 'ack', aid: waiting.aid, qid: waiting.qid }, [waiting.identity]);
          var wq = questionById(waiting.qid);
          if (wq) queueAiMark(wq, waiting.identity);
        }
        paintSide(true);
      } else {
        paintQuestion();
      }
    }

    /* ---------- the teacher's side of the wire ---------- */
    function openQuestionsFor(identity) {
      return S.session.questions.filter(function (q) { return q.open && meantFor(q, identity); });
    }
    function onHello(identity, msg) {
      // 📱 A phone that only answers says so: the child is in the Zoom room.
      var via = msg && msg.zoom === true ? 'zoom' : '';
      var prevP = S.session.people[identity];
      if (prevP && (prevP.via || '') !== via) {
        S.session = personJoined(S.session, { identity: identity, via: via }, now());
        saveSoon(); paintSide();
        var tile = S.tiles[identity];
        if (tile && tile.el) tile.el.classList.toggle('vcViaZoom', via === 'zoom');
      }
      var qs = openQuestionsFor(identity);
      qs.forEach(function (q) { rememberRecipients(q, [identity]); });
      var mine = {};
      qs.forEach(function (q) {
        var e = (S.session.answers[q.id] || {})[identity];
        // Only a mark the teacher GAVE goes back on a rejoin: the key's own
        // guess stays on the teacher's board until it is given, exactly as on
        // the first send (the acknowledgement never carries it either).
        if (e) {
          mine[q.id] = { aid: e.aid, v: e.v, ok: confirmedOf(e), pts: e.pts || 0 };
          // 🔒 How long they may still change it (0 = locked).
          var left = entryFinalIn(q, e, now());
          if (left !== null) mine[q.id].lockLeft = Math.max(0, left - LOCK_GRACE_MS);
        }
      });
      var revealed = S.session.questions.filter(function (q) { return q.revealed && meantFor(q, identity); }).slice(-3).map(function (q) {
        var e = (S.session.answers[q.id] || {})[identity];
        return { q: questionForStudent(q), answer: revealOf(q), mine: e ? { aid: e.aid, v: e.v, ok: confirmedOf(e), pts: e.pts || 0 } : null };
      });
      var chain = Promise.resolve();
      qs.forEach(function (q) { var r = studentImageRef(q); if (r && S.images[r]) chain = chain.then(function () { return sendImage(S.images[r], r, [identity]); }); });
      chain.then(function () {
        send({ t: 'state', qs: qs.map(questionForStudent).filter(Boolean), mine: mine, revealed: revealed, hand: !!S.hands[identity],
          // 💬 🎛 v1.228.0: the last few messages, and what they may switch on.
          chat: chatFor(S.session.chat, identity).slice(-CHAT.rejoin), perm: permOf(identity), chatRules: S.chatRules }, [identity]);
      });
      if (msg && msg.s !== undefined) onStatus(identity, { s: msg.s });
    }
    // 📈 The child's device: how long the class screen has been hidden.
    function onFocus(identity, msg) {
      if (!S.session || !S.session.people[identity]) return;
      var next = personFocus(S.session, identity, msg, now());
      // 👀 v1.217.0: left / came back, the moment it happens.
      if (msg.out === true || msg.out === false) {
        var wasAway = isAwayNow(cleanPerson(next.people[identity]));
        next = personLeave(next, identity, msg, now());
        var p = cleanPerson(next.people[identity]);
        if (msg.out === true && !wasAway && msg.k !== 'photo' && S.mode === 'live') say('👀 ' + p.name + ' left the lesson screen.');
        markTileAway(identity, isAwayNow(p) && msg.k !== 'photo');
      }
      if (next === S.session) return;
      S.session = next;
      saveSoon();
      if (S.tab === 'people' || S.tab === 'answers' || S.tab === 'reports') paintSide(true);
    }
    function markTileAway(identity, on) {
      var tile = S.tiles && S.tiles[identity];
      if (tile && tile.el) tile.el.classList.toggle('vcOutNow', !!on);
    }
    function onNeedImage(identity, ref) {
      if (!S.images[ref] || !S.session || !S.session.questions.some(function (q) {
        return studentImageRef(q) === ref && meantFor(q, identity);
      })) return;
      // 📸 v1.241.0: a question picture the teacher kept back is never sent, by any request.
      if (privateImageRefs(S.session)[ref]) return;
      sendImage(S.images[ref], ref, [identity]);
    }
    function onAnswer(identity, msg) {
      if (msg.ph) {
        if (!/^p[A-Za-z0-9_-]{1,63}$/.test(msg.ph) || (S.photoOwners[msg.ph] && S.photoOwners[msg.ph] !== identity)) return;
        S.photoOwners[msg.ph] = identity;
      }
      var res = recordAnswer(S.session, identity, msg, now());
      if (res.reason === 'closed') { send({ t: 'ack', aid: msg.aid, qid: msg.qid, closed: true }, [identity]); return; }
      // 🔒 Changed too late: the first answer stands, and the child's screen is told which.
      if (res.reason === 'locked') {
        var kept = res.entry || {};
        send({ t: 'ack', aid: msg.aid, qid: msg.qid, locked: true, kept: { aid: kept.aid, v: kept.v } }, [identity]);
        return;
      }
      if (res.reason === 'unknown' || res.reason === 'empty') return;
      S.session = res.session;
      var e = res.entry;
      if (e && e.ph && !S.images[e.ph]) {
        // Acknowledge only once the photo has arrived, so the student's
        // device keeps sending it until it does.
        S.pendingPhotos[e.ph] = { aid: e.aid, qid: msg.qid, identity: identity };
        if (S.assembler.has(e.ph) === false) send({ t: 'needimg', ref: e.ph }, [identity]);
      } else {
        send({ t: 'ack', aid: msg.aid, qid: msg.qid }, [identity]);
        if (res.fresh) { var aq = questionById(msg.qid); if (aq) queueAiMark(aq, identity); }
      }
      if (res.fresh) {
        saveSoon();
        layout();
        paintSide(true);
      }
    }
    function onHand(identity, up) {
      if (up) {
        if (!S.hands[identity]) {
          S.hands[identity] = now();
          var p = S.session.people[identity];
          if (p) { var q = Object.assign({}, p); q.hands = (q.hands || 0) + 1; var people = Object.assign({}, S.session.people); people[identity] = q; S.session = Object.assign({}, S.session, { people: people }); saveSoon(); }
          say('✋ ' + ((p && p.name) || 'A student') + ' raised a hand.');
          chime();
        }
      } else {
        delete S.hands[identity];
      }
      paintControls(); layout(); paintSide(true);
    }
    function lowerHand(identity) {
      delete S.hands[identity];
      send({ t: 'hand', up: false }, [identity]);
      paintControls(); layout(); paintSide(true);
    }
    function revealOf(q) {
      if (q.kind === 'mcq') return q.answer >= 0 ? { index: q.answer, text: letter(q.answer) + '. ' + q.options[q.answer] } : null;
      if (q.kind === 'blank') return q.accepted && q.accepted.length ? { text: q.accepted[0] } : null;
      if (q.kind === 'cloze') return { text: q.model || clozeFull(q) };
      return q.model ? { text: q.model } : null;
    }
    function resendOpenQuestions() {
      if (!S.session) return;
      S.session.questions.filter(function (q) { return q.open; }).forEach(function (q) { pushQuestion(q, true); });
    }
    // Keep the elapsed minutes separate from the recording clock. Reuse
    // the existing teacher heartbeat, with no extra polling or room data.
    function lessonTime() {
      if (!S.elapsed) return;
      var minutes = Math.floor((now() - S.clockStart) / 60000);
      S.elapsed.textContent = S.role === 'teacher' && S.clockStart && minutes >= 0 ? minutes + ' min' : '';
    }
    function teacherTick() {
      lessonTime();
      updatePeopleWaitTimes();
      // Pictures that only partly arrived are dropped after a few minutes.
      S.assembler.sweep(5 * 60 * 1000);
      attendanceTick(false);
      syncRecorder();
      hiddenTick();
      learnTick();
      // The lesson's time arrived: the door opened by itself.
      if (S.door && !S.door.open && Number(S.door.opensAt) && now() + (S.door.skew || 0) >= Number(S.door.opensAt)) { S.door = { open: true }; paintControls(); }
      else if (S.rec) paintControls();
    }
    function currentQuestion() {
      if (!S.session) return null;
      for (var i = S.session.questions.length - 1; i >= 0; i--) if (S.session.questions[i].open) return S.session.questions[i];
      return S.session.questions[S.session.questions.length - 1] || null;
    }
    function presentStudents() {
      return Object.keys(S.session.people).filter(function (k) { return S.session.people[k].here; });
    }

    /* ================================================================
       🎛 PER-STUDENT CONTROLS (v1.228.0) — the teacher's side
       Every student's tile carries its own strip (💬 🎤 🔒 📷 ⋯), and the
       People list the same buttons in words. The permissions are the
       SERVER's (action 'allow', enforced by LiveKit), mirrored in S.perms /
       S.classPerms only to draw the buttons; the child's screen is told
       with {t:'perm'} so its 🎤 can say why it will not unmute.
       ================================================================ */
    function permOf(identity) {
      return { mic: permAllowedHere(S.perms, S.classPerms, identity, 'mic'), cam: permAllowedHere(S.perms, S.classPerms, identity, 'cam') };
    }
    function remoteOf(identity) {
      try { return S.room && S.room.getParticipantByIdentity ? S.room.getParticipantByIdentity(identity) : null; } catch (e) { return null; }
    }
    function micLiveOf(identity) {
      var rp = remoteOf(identity);
      if (!rp) return false;
      try {
        var pub = S.LK ? rp.getTrackPublication(S.LK.Track.Source.Microphone) : null;
        return !!(pub && !pub.isMuted);
      } catch (e) { return false; }
    }
    function camLiveOf(identity) {
      var rp = remoteOf(identity);
      if (!rp) return false;
      try {
        var pub = S.LK ? rp.getTrackPublication(S.LK.Track.Source.Camera) : null;
        return !!(pub && !pub.isMuted);
      } catch (e) { return false; }
    }
    function nameOf(identity) { return ((S.session && S.session.people[identity]) || {}).name || 'the student'; }
    function tellPerm(identities) {
      (identities || []).forEach(function (id) { send({ t: 'perm', mic: permOf(id).mic, cam: permOf(id).cam }, [id]); });
    }
    function setPerm(identity, kind, allow) {
      if (!isTeacher() || S.mode !== 'live') return Promise.resolve(false);
      var body = identity ? { identity: identity, kind: kind, allow: allow } : { all: true, kind: kind, allow: allow };
      var key = (identity || '*') + ':' + kind;
      S.permBusy = S.permBusy || {};
      if (S.permBusy[key]) return Promise.resolve(false);
      S.permBusy[key] = true;
      paintSide(true); layout();
      return call('allow', body).then(function (res) {
        S.perms = (res && res.perms) || {};
        S.classPerms = (res && res.classPerms) || { mic: false, cam: false };
        tellPerm(identity ? [identity] : presentStudents());
        var what = kind === 'mic' ? 'unmute' : 'turn the camera on';
        if (identity) say(allow === true ? '🔓 ' + nameOf(identity) + ' may ' + what + '.' : allow === false ? '🔒 ' + nameOf(identity) + ' can no longer ' + what + '.' : nameOf(identity) + ' follows the class rule again.');
        else say(allow ? '🔓 Every student may ' + what + ' again.' : '🔒 Students can no longer ' + what + ' themselves' + (kind === 'mic' ? ' — let one speak from their tile or a raised hand.' : '.'));
        return true;
      }, function (e) {
        say((e && e.message) || 'Could not change that.');
        return false;
      }).then(function (ok) {
        delete S.permBusy[key];
        paintSide(true); layout(); paintControls();
        return ok;
      });
    }
    function muteNow(identity, source) {
      return call('mute', { identity: identity, source: source || 'microphone' }).then(function () {
        say(source === 'camera' ? nameOf(identity) + '’s camera is off.' : nameOf(identity) + ' is muted.');
        setTimeout(layout, 400);
      }, function (e) { say((e && e.message) || (source === 'camera' ? 'Could not turn it off.' : 'Could not mute.')); });
    }
    // "Let them speak": allowed to unmute (if they were not), then asked.
    function letSpeak(identity) {
      var go = function () {
        send({ t: 'hand', up: false, speak: true }, [identity]);
        if (S.hands[identity]) lowerHand(identity);
        say('🎤 Asked ' + nameOf(identity) + ' to unmute and speak.');
      };
      if (!permOf(identity).mic) return setPerm(identity, 'mic', true).then(function (ok) { if (ok) go(); });
      go();
      return Promise.resolve(true);
    }

    /* ---------- 💬 messages, the teacher's side ---------- */
    function chatState() {
      if (!S.session.chat) S.session.chat = {};
      S.chatSeen = S.chatSeen || {};
      return S.session.chat;
    }
    function unreadOf(identity) {
      chatState();
      return chatUnread(S.session.chat[identity], S.chatSeen[identity], 's');
    }
    // The child who has waited longest for a reply.
    function firstUnread() {
      chatState();
      var best = '', at = Infinity;
      Object.keys(S.session.chat).forEach(function (id) {
        if (id === CHAT_ALL || !unreadOf(id)) return;
        var seen = S.chatSeen[id] || 0;
        (S.session.chat[id] || []).forEach(function (m) { if (m.f === 's' && m.at > seen && m.at < at) { at = m.at; best = id; } });
      });
      return best;
    }
    function unreadAll() {
      chatState();
      return Object.keys(S.session.chat).reduce(function (n, id) { return id === CHAT_ALL ? n : n + unreadOf(id); }, 0);
    }
    function openChat(identity) {
      S.chatWho = identity || CHAT_ALL;
      S.tab = 'chat';
      S.chatFocus = true;
      paintSide();
      layout();
    }

    /* ================================================================
       💬 THE QUICK BOX (v1.233.0) — message one child without leaving
       the stage. Opened by the 💬 Message button on a child's tile (or the
       💬 on their answer, or their raised hand); it sits beside that button,
       shows the last few lines, the quick lines and a box to type in, and
       sends through sendChat like the Messages tab does — one thread, one
       door (msgDestinations). Written with textContent only; Escape closes
       it; a press inside it never reaches the tile under it.
       ================================================================ */
    function openQuickMsg(identity, anchor) {
      if (!isTeacher() || !S.session || S.mode !== 'live') return;
      if (!validIdentity(identity) || roleOfIdentity(identity) !== 'student') return;
      if (S.quick && S.quick.who === identity && S.quickBox && !S.quickBox.hidden) { closeQuickMsg(); layout(); return; }
      var draft = S.quickDrafts && S.quickDrafts[identity] || '';
      S.quick = { who: identity, anchor: anchor || null, draft: draft };
      chatState();
      S.chatSeen[identity] = now();
      paintQuickMsg(true);
      layout();
      paintControls();
    }
    function closeQuickMsg() {
      if (S.quick && S.quickBox) {
        var typed = S.quickBox.querySelector('.vcQmsgInput');
        if (typed) { S.quickDrafts = S.quickDrafts || {}; S.quickDrafts[S.quick.who] = typed.value; }
      }
      S.quick = null;
      if (S.quickBox) { S.quickBox.hidden = true; clear(S.quickBox); }
    }
    function quickSend(text) {
      var who = S.quick && S.quick.who;
      if (!who || !S.session) return false;
      if (!(S.session.people[who] && S.session.people[who].here)) { say(nameOf(who) + ' is not in the class right now.'); return false; }
      if (!sendChat(who, text)) return false;
      // What was typed has gone: the box must not paint it back. A quick line
      // tapped while something is half-typed leaves that draft alone.
      var inp = S.quickBox && S.quickBox.querySelector('.vcQmsgInput');
      if (inp && inp.value === text) { inp.value = ''; if (S.quickDrafts) delete S.quickDrafts[who]; }
      S.quick.draft = '';
      chatState();
      S.chatSeen[who] = now();
      paintQuickMsg(true);
      if (S.tab === 'chat') paintSide(true);
      layout();
      paintControls();
      return true;
    }
    function paintQuickMsg(focus) {
      var q = S.quick;
      if (!q || !isTeacher() || !S.session || !S.win || S.mode !== 'live') {
        if (S.quickBox) S.quickBox.hidden = true;
        return;
      }
      if (!S.quickBox) {
        S.quickBox = el('div', 'vcQmsg');
        S.quickBox.setAttribute('role', 'dialog');
        // A press in the box is the box's: never the tile's (which opens 👥 People).
        S.quickBox.addEventListener('click', function (e) { e.stopPropagation(); });
        S.quickBox.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      }
      if (S.quickBox.parentNode !== S.win) S.win.appendChild(S.quickBox);
      var box = S.quickBox;
      var typed = box.querySelector('.vcQmsgInput');
      var keep = typed ? typed.value : (q.draft || '');
      var hadFocus = !!(typed && document.activeElement === typed);
      clear(box);
      box.hidden = false;
      var who = q.who, person = S.session.people[who], here = !!(person && person.here), name = nameOf(who);
      box.setAttribute('aria-label', 'Message ' + name);
      var head = el('div', 'vcQmsgHead');
      head.appendChild(caption('b', null, '💬 ' + name));
      if (!here) head.appendChild(el('span', 'vcTag warn', 'not here now'));
      head.appendChild(el('span', 'vcBarGap'));
      head.appendChild(action('vcIcon', '✕', 'Close (Esc)', function () { closeQuickMsg(); layout(); paintControls(); }));
      box.appendChild(head);
      box.appendChild(caption('p', 'vcQmsgPrivate', '🔒 Only ' + name + ' sees this. Classmates never see it' + (peersOpen(S.chatRules) ? '.' : ', and can never message each other.')));
      var lines = el('div', 'vcChatLines vcQmsgLines');
      var thread = chatFor(S.session.chat || {}, who).slice(-5);
      if (!thread.length) lines.appendChild(el('p', 'vcMuted', 'No messages yet. Type below, or tap a quick line.'));
      thread.forEach(function (m) {
        var row = el('div', 'vcChatLine ' + (m.f === 't' ? 'me' : 'them') + (m.p ? ' peer' : ''));
        // 👥 v1.259.0: a line between classmates says who it was to / from.
        if (m.p) row.appendChild(el('span', 'vcChatTo', m.f === 'c' ? '👥 from ' + nameOf(m.p) : '👥 to ' + nameOf(m.p)));
        row.appendChild(chatTextNode(m.x));
        row.appendChild(el('span', 'vcChatWhen', (m.all ? 'to everyone · ' : '') + new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
        lines.appendChild(row);
      });
      box.appendChild(lines);
      var form = el('div', 'vcChatForm');
      var input = el('input', 'vcChatInput vcQmsgInput');
      input.type = 'text'; input.maxLength = CHAT.chars; input.autocomplete = 'off';
      input.placeholder = 'Message ' + name;
      input.setAttribute('aria-label', 'Message to ' + name + ' only');
      input.value = keep;
      input.disabled = !here;
      input.addEventListener('input', function () { if (S.quick) S.quick.draft = input.value; });
      var go = btn('vcPrimary', 'Send', 'Send to ' + name + ' only', function () { quickSend(input.value); });
      go.disabled = !here;
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go.click(); } });
      form.appendChild(input); form.appendChild(go);
      box.appendChild(form);
      if (here) {
        var chips = el('div', 'vcChatQuick vcQmsgChips');
        QUICK_MSGS.forEach(function (x) { chips.appendChild(btn('vcChip', x, 'Send this to ' + name, function () { quickSend(x); })); });
        box.appendChild(chips);
      }
      var foot = el('div', 'vcQmsgFoot');
      foot.appendChild(btn('vcQmsgMore', 'Open the whole conversation ↗', 'Every message with ' + name + ', in the 💬 Messages tab', function () { closeQuickMsg(); openChat(who); }));
      box.appendChild(foot);
      chatState();
      S.chatSeen[who] = now();
      lines.scrollTop = lines.scrollHeight;
      placeQuickMsg();
      if ((focus || hadFocus) && here) try { input.focus({ preventScroll: true }); } catch (e) {}
    }
    function placeQuickMsg() {
      var box = S.quickBox;
      if (!box || box.hidden || !S.win) return;
      var wr = S.win.getBoundingClientRect();
      var a = S.quick && S.quick.anchor;
      // The anchor may be a tile's button that was redrawn: find it again.
      if ((!a || !a.isConnected) && S.quick && S.tiles[S.quick.who]) a = S.quick.anchor = S.tiles[S.quick.who].msg;
      var anchor = null;
      if (a && a.isConnected) {
        var r = a.getBoundingClientRect();
        if (r.width || r.height) anchor = { left: r.left - wr.left, top: r.top - wr.top, width: r.width, height: r.height };
      }
      var pos = quickMsgPlace(anchor, { width: wr.width, height: wr.height }, box.offsetWidth || 320, box.offsetHeight || 320);
      box.style.left = pos.left + 'px';
      box.style.top = pos.top + 'px';
      box.dataset.side = pos.side;
    }
    /* ---------- 🔕 👥 v1.259.0: the teacher's message switches ----------
       setChatRules is the ONE place they change. The teacher's device takes
       the new rule at once (it is the device that drops a muted message),
       tells every student with {t:'chat'}, and the class server keeps it
       (action 'chat') so a child who reloads, or the teacher's own reload,
       gets it back from the token. */
    function setChatRules(change) {
      if (!isTeacher() || S.mode !== 'live') return false;
      var next = chatRulesChange(S.chatRules, change);
      if (!next) return false;
      var was = cleanChatRules(S.chatRules);
      S.chatRules = next;
      broadcast({ t: 'chat', rules: next });
      if (was.students !== next.students) say(next.students ? '💬 Student messages are on again. Students can message you.' : '🔕 Student messages are off. Students cannot send you messages until you turn them back on.');
      else if (was.peers !== next.peers) say(next.peers ? '👥 Students may now message each other. You get a copy of every message.' : '🔒 Students can no longer message each other. They can still message you.');
      paintControls(); paintSide(true); layout();
      var mine = next;
      Promise.resolve(call('chat', { students: next.students, peers: next.peers })).then(function (res) {
        // A later press wins: only take the server's answer for this one.
        if (res && res.chatRules && S.chatRules === mine) S.chatRules = cleanChatRules(res.chatRules);
      }, function (e) {
        say('The class server did not save that (' + ((e && e.message) || 'no connection') + '). It works for everyone here now; press it again if a student rejoins.');
      });
      return true;
    }
    function chatRuleSwitch(cls) {
      var r = cleanChatRules(S.chatRules), on = r.students;
      var b = lctl('vcCore vcChatLockCtl vcRuleSwitch' + (on ? '' : ' vcLocked') + (cls ? ' ' + cls : ''), on ? '💬' : '🔕', on ? 'Messages on' : 'Messages off',
        on ? 'Students can message you. Press to turn student messages off (you can still message them).' : 'Student messages are off: students cannot send you messages. Press to turn them back on.',
        !on, function () { setChatRules({ students: !on }); });
      b.removeAttribute('aria-pressed');
      b.setAttribute('role', 'switch');
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      var knob = el('span', 'vcRuleKnob');
      knob.setAttribute('aria-hidden', 'true');
      b.appendChild(knob);
      return b;
    }
    // The Messages tab's two switches, in words.
    function chatRulesPanel() {
      var r = cleanChatRules(S.chatRules);
      var wrap = el('div', 'vcChatRules');
      var mute = btn('vcChatRule vcChatRuleMute' + (r.students ? '' : ' off'), r.students ? '🔕 Turn student messages off' : '💬 Turn student messages on',
        r.students ? 'Stop every student sending messages (you can still message them)' : 'Let students message you again', function () { setChatRules({ students: !r.students }); });
      mute.setAttribute('role', 'switch');
      mute.setAttribute('aria-checked', r.students ? 'true' : 'false');
      wrap.appendChild(mute);
      var peer = btn('vcChatRule vcChatRulePeers' + (r.peers ? ' on' : ''), r.peers ? '👥 Classmates may message each other' : '👥 Let classmates message each other',
        r.peers ? 'Students may message a classmate here, and you get a copy. Press to stop it.' : 'Students can only message you. Press to let them message a classmate too (you get a copy of every message).', function () { setChatRules({ peers: !r.peers }); });
      peer.setAttribute('role', 'switch');
      peer.setAttribute('aria-checked', r.peers ? 'true' : 'false');
      wrap.appendChild(peer);
      wrap.appendChild(el('p', 'vcMuted vcChatRuleNow', !r.students ? '🔕 Students cannot send messages now. Your messages still reach them.' :
        r.peers ? '👥 Students may message you or a classmate. You see a copy of every message.' : '🔒 Students can only message you, never each other.'));
      return wrap;
    }

    function sendChat(who, text) {
      if (!isTeacher() || !S.session) return false;
      var x = oneLine(text, CHAT.chars);
      if (!x) return false;
      var to = msgDestinations('teacher', who, null, presentStudents());
      if (!to.length) return false;
      var line = { id: randomId('m'), f: 't', x: x, at: now() };
      if (who === CHAT_ALL) line.all = true;
      S.session.chat = chatAdd(chatState(), who, line);
      saveSoon();
      var msg = { t: 'msg', id: line.id, x: line.x, at: line.at };
      if (who === CHAT_ALL) msg.all = true;
      send(msg, to);
      return true;
    }
    function onChat(identity, msg) {
      if (!S.session || !S.session.people[identity]) return;
      // 👥 v1.259.0: the teacher's copy of a message to a classmate.
      if (msg.to != null) return onPeerCopy(identity, msg);
      var line = cleanChatLine({ id: msg.id, f: 's', x: msg.x, at: now() });
      if (!line) return;
      var before = (S.session.chat && S.session.chat[identity] || []).length;
      S.session.chat = chatAdd(chatState(), identity, line);
      if ((S.session.chat[identity] || []).length === before) return;   // a resend
      saveSoon();
      var quickHere = !!(S.quick && S.quick.who === identity && S.quickBox && !S.quickBox.hidden);
      var reading = quickHere || (S.tab === 'chat' && S.chatWho === identity && S.side && !S.side.hidden);
      if (quickHere) paintQuickMsg(false);
      if (reading) S.chatSeen[identity] = line.at;
      else { chime(); say('💬 ' + nameOf(identity) + ': ' + line.x); }
      // The Messages tab is redrawn even while the teacher's cursor is in its
      // box (a soft repaint would wait for them to stop typing, and the reply
      // would never show): the draft and the focus are kept.
      if (S.tab === 'chat' && S.side && !S.side.hidden) {
        var ae = document.activeElement;
        if (ae && S.side.contains(ae) && ae.classList && ae.classList.contains('vcChatInput')) S.chatFocus = true;
        paintSide(false);
      } else paintSide(true);
      layout(); paintControls();
    }

    function onPeerCopy(identity, msg) {
      var to = msg.to;
      if (to === identity || roleOfIdentity(to) !== 'student' || !S.session.people[to]) return;
      var line = cleanChatLine({ id: msg.id, f: 's', p: to, x: msg.x, at: now() });
      if (!line || line.p !== to) return;
      var before = (S.session.chat && S.session.chat[identity] || []).length;
      S.session.chat = chatAdd(chatState(), identity, line);
      if ((S.session.chat[identity] || []).length === before) return;
      saveSoon();
      // A copy is for reading, not answering: no chime, no "new" count.
      if (S.quick && S.quick.who === identity && S.quickBox && !S.quickBox.hidden) paintQuickMsg(false);
      if (S.tab === 'chat' && S.side && !S.side.hidden) {
        var ae = document.activeElement;
        if (ae && S.side.contains(ae) && ae.classList && ae.classList.contains('vcChatInput')) S.chatFocus = true;
        paintSide(false);
      }
    }

    function rememberRecipients(q, ids) {
      var delivered = S.session.delivered || (S.session.delivered = {});
      var list = delivered[q.id];
      // For a restored legacy question, retain everyone previously counted.
      if (!list) list = delivered[q.id] = Object.keys(S.session.people).filter(function (id) {
        return askedOf(S.session, q, id);
      });
      var added = false;
      ids.forEach(function (id) {
        if (meantFor(q, id) && list.indexOf(id) < 0) { list.push(id); added = true; }
      });
      if (added) saveSoon();
    }
    function pushQuestion(q, quiet) {
      rememberRecipients(q, presentStudents());
      var targets = q.to === 'all' ? null : q.to;
      var chain = Promise.resolve();
      // 📸 v1.241.0: a picture kept back from the class is never sent.
      var shotRef = studentImageRef(q);
      if (shotRef && S.images[shotRef]) chain = chain.then(function () { return sendImage(S.images[shotRef], shotRef, targets); });
      return chain.then(function () { return send({ t: 'q', q: questionForStudent(q) }, targets); }).then(function (ok) {
        if (!quiet) say(ok ? 'Question sent to ' + (targets ? targets.length + ' student' + (targets.length === 1 ? '' : 's') : 'the class') + '.' : 'The question could not be sent. Check the connection.');
      });
    }
    function chime() {
      try {
        var Ctx = root.AudioContext || root.webkitAudioContext;
        if (!Ctx) return;
        S.chimeCtx = S.chimeCtx || new Ctx();
        var c = S.chimeCtx, o = c.createOscillator(), g = c.createGain();
        o.frequency.value = 880; g.gain.value = 0.0001;
        o.connect(g); g.connect(c.destination);
        var t = c.currentTime;
        g.gain.exponentialRampToValueAtTime(0.08, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
        o.start(t); o.stop(t + 0.4);
      } catch (e) {}
    }

    /* ---------- the student's side of the wire ---------- */
    function outboxKey() { return OUTBOX_PREFIX + (S.room_name || '') + ':' + (S.identity || ''); }
    function loadOutbox() {
      var box = readJson(session(), outboxKey(), {});
      S.outbox = box && typeof box === 'object' ? box : {};
      // A reloaded page lost its pictures' bytes only if storage refused them.
      Object.keys(S.outbox).forEach(function (k) { var e = S.outbox[k]; if (e) e.sentAt = 0; });
    }
    function saveOutbox() {
      if (!writeJson(session(), outboxKey(), S.outbox)) {
        // Too big to keep with its photo: keep the words at least.
        var slim = {};
        Object.keys(S.outbox).forEach(function (k) { slim[k] = Object.assign({}, S.outbox[k], { photo: '' }); });
        writeJson(session(), outboxKey(), slim);
      }
    }
    function sayHello() {
      S.gotState = false;
      clearTimeout(S.helloTimer);
      var tries = 0;
      (function again() {
        if (S.mode !== 'live' || S.role !== 'student' || S.gotState) return;
        if (teacherIdentity()) { sendTeacher(S.prefs.answerOnly ? { t: 'hello', zoom: true } : { t: 'hello' }); if (S.myStatus) sendTeacher({ t: 'status', s: S.myStatus }); }
        if (++tries < 20) S.helloTimer = setTimeout(again, LIMITS.helloMs);
      })();
    }
    function studentTick() { flushOutbox(false); S.assembler.sweep(5 * 60 * 1000); focusTick(false); }
    /* ---------- 📈 focus (v1.216.0) ----------
       While the class is live, the time this device's class screen is
       hidden is added up and sent to the teacher's device every half
       minute and the moment the child comes back. A 📱 Zoom answer phone is
       expected to sit in the background, so it reports nothing. */
    function focusKey() { return FOCUS_PREFIX + (S.epoch || 0) + ':' + (S.identity || ''); }
    function focusLoad() {
      var f = readJson(session(), focusKey(), null);
      S.focus = { away: Math.max(0, Number(f && f.away) || 0), n: Math.max(0, Math.floor(Number(f && f.n) || 0)),
        log: (Array.isArray(f && f.log) ? f.log : []).filter(function (x) { return x && x.from > 0; }).slice(-LIMITS.leaveLog),
        awayAt: 0, kind: 'away', told: false, timer: 0, photoAt: 0, sentAt: 0, sent: -1 };
      // 👀 Told once, at the start: the deterrent is half the point.
      say('👀 Stay on this lesson screen — your teacher can see when you leave it.');
      focusChanged();
    }
    function focusSave() {
      var f = S.focus;
      if (f) writeJson(session(), focusKey(), { away: f.away, n: f.n, log: f.log.slice(-LIMITS.leaveLog) });
    }
    function focusAway() {
      var f = S.focus;
      if (!f) return 0;
      return f.away + (f.awayAt && f.told && f.kind === 'away' ? Math.max(0, now() - f.awayAt) : 0);
    }
    function focusTick(force) {
      if (S.role !== 'student' || S.mode !== 'live' || answerOnlyHere() || !S.focus) return;
      var away = focusAway();
      if (!force && now() - S.focus.sentAt < 30000) return;
      if (!force && away === S.focus.sent) return;
      S.focus.sentAt = now();
      S.focus.sent = away;
      sendTeacher({ t: 'focus', away: Math.round(away), n: S.focus.n });
    }
    // 👀 Away = this tab hidden (another tab or app, minimised, locked) OR
    // the browser window not the one in front (a click on another window).
    function domAway() {
      if (document.visibilityState === 'hidden') return true;
      try { if (typeof document.hasFocus === 'function' && !document.hasFocus()) return true; } catch (e) {}
      return false;
    }
    // "📷 Add a photo" opens the camera or the file picker: that is not leaving.
    function focusPhotoSoon() { if (S.focus) S.focus.photoAt = now(); }
    function focusChanged() {
      if (S.role !== 'student' || S.mode !== 'live' || !S.focus || answerOnlyHere()) return;
      var f = S.focus;
      if (domAway()) {
        if (f.awayAt) return;
        f.awayAt = now(); f.told = false;
        f.kind = f.photoAt && now() - f.photoAt < 15000 ? 'photo' : 'away';
        clearTimeout(f.timer);
        // A blip (a click on the address bar) is not leaving.
        f.timer = setTimeout(function () {
          if (!f.awayAt || !domAway() || S.focus !== f) return;
          f.told = true;
          if (f.kind === 'away') f.n += 1;
          f.log.push({ from: f.awayAt, to: 0, k: f.kind });
          f.log = f.log.slice(-LIMITS.leaveLog);
          focusSave();
          sendTeacher({ t: 'focus', out: true, k: f.kind, away: Math.round(focusAway()), n: f.n });
        }, LEAVE_MIN_MS);
        return;
      }
      if (!f.awayAt) return;
      clearTimeout(f.timer);
      var ms = now() - f.awayAt;
      var wasTold = f.told;
      if (ms >= LEAVE_MIN_MS) {
        if (!wasTold) { if (f.kind === 'away') f.n += 1; f.log.push({ from: f.awayAt, to: 0, k: f.kind }); }
        var last = f.log[f.log.length - 1];
        if (last && !last.to) last.to = now();
        if (f.kind === 'away') f.away += ms;
        f.awayAt = 0; f.told = false; f.photoAt = 0;
        focusSave();
        sendTeacher({ t: 'focus', out: false, ms: Math.round(ms), k: last ? last.k : 'away', away: Math.round(f.away), n: f.n });
        f.sentAt = now(); f.sent = f.away;
      } else {
        f.awayAt = 0; f.told = false;
      }
    }
    function flushOutbox(force) {
      if (S.mode !== 'live' || !teacherIdentity()) return;
      var due = outboxDue(S.outbox, force ? Infinity : now(), LIMITS.resendMs);
      if (!due.length) return;
      due.forEach(function (e) {
        e.sentAt = now();
        e.tries = (e.tries || 0) + 1;
        var chain = Promise.resolve();
        if (e.ph && e.photo && (e.tries === 1 || e.tries % 3 === 0 || force)) chain = chain.then(function () { return sendImage(e.photo, e.ph, [teacherIdentity()]); });
        chain.then(function () { return sendTeacher({ t: 'a', aid: e.aid, qid: e.qid, v: e.v, ph: e.ph || undefined, at: e.at, out: e.out || undefined, s: e.s || undefined }); });
        var mine = S.mine[e.qid];
        if (mine && mine.aid === e.aid && e.tries > 2 && !mine.slow) { mine.slow = true; paintQuestion(); }
      });
      saveOutbox();
    }
    function openQuestions() {
      return S.order.map(function (id) { return S.questions[id]; }).filter(function (q) { return q && q.open; });
    }
    function onQuestion(raw) {
      var q = cleanQuestion(raw);
      if (!q) return;
      var isNew = !S.questions[q.id];
      S.questions[q.id] = q;
      if (!S.qGot) S.qGot = {};
      if (!S.qGot[q.id]) S.qGot[q.id] = now();
      if (S.order.indexOf(q.id) === -1) S.order.push(q.id);
      if (q.img && !S.images[q.img.ref]) {
        // The picture comes in pieces just before the question; ask again if
        // it has not arrived in a few seconds.
        setTimeout(function () { if (!S.images[q.img.ref] && S.mode === 'live') sendTeacher({ t: 'needimg', ref: q.img.ref }); }, 5000);
      }
      if (isNew) {
        S.popMin = false;
        if (S.view === 'mini' || S.view === 'bar') setView(S.view === 'bar' ? (S.lastOpenView || 'float') : 'float');
        chime();
      }
      paintQuestion(); paintControls();
    }
    function onState(msg) {
      S.gotState = true;
      var ids = {};
      (Array.isArray(msg.qs) ? msg.qs : []).forEach(function (raw) {
        var q = cleanQuestion(raw); if (!q) return;
        ids[q.id] = true;
        S.questions[q.id] = q;
        if (S.order.indexOf(q.id) === -1) S.order.push(q.id);
      });
      // A question this device thought was open but the teacher has closed.
      Object.keys(S.questions).forEach(function (id) { if (S.questions[id].open && !ids[id]) S.questions[id].open = false; });
      var mine = msg.mine && typeof msg.mine === 'object' ? msg.mine : {};
      Object.keys(mine).forEach(function (qid) {
        var m = mine[qid] || {};
        var have = S.mine[qid] || {};
        if (!have.aid || have.aid === m.aid) {
          var next = Object.assign({}, have, { aid: m.aid, sent: true, acked: true, ok: cleanMark(m.ok), pts: m.pts });
          if (m.v != null && have.v == null) next.v = m.v;
          // 🔒 What is left of the lock, by this device's clock.
          if (typeof m.lockLeft === 'number' && m.lockLeft >= 0) next.lockUntil = now() + Math.min(m.lockLeft, 120000);
          S.mine[qid] = next;
        }
        S.outbox = outboxAck(S.outbox, m.aid);
      });
      (Array.isArray(msg.revealed) ? msg.revealed : []).forEach(function (r) {
        var q = r && cleanQuestion(r.q); if (!q) return;
        q.open = false; q.revealed = r.answer || null;
        S.questions[q.id] = Object.assign({}, S.questions[q.id] || {}, q);
        if (S.order.indexOf(q.id) === -1) S.order.push(q.id);
        if (r.mine) S.mine[q.id] = Object.assign({}, S.mine[q.id] || {}, { aid: r.mine.aid, v: r.mine.v, sent: true, acked: true, ok: cleanMark(r.mine.ok), pts: r.mine.pts });
      });
      S.handUp = !!msg.hand;
      // 💬 🎛 v1.228.0
      if (Array.isArray(msg.chat)) msg.chat.forEach(function (m) { addMyChat(m, true); });
      if (msg.perm && typeof msg.perm === 'object') S.perm = { mic: msg.perm.mic !== false, cam: msg.perm.cam !== false };
      if (msg.chatRules && typeof msg.chatRules === 'object') onChatRules(msg.chatRules, true);
      saveOutbox();
      flushOutbox(true);
      paintQuestion(); paintControls(); paintChatBox();
    }
    function onQuestionEnd(id) {
      var q = S.questions[id];
      if (!q) return;
      q.open = false;
      paintQuestion(); paintControls();
    }
    function onReveal(msg) {
      var q = S.questions[msg.id];
      if (!q) return;
      q.open = false;
      q.revealed = msg.answer || { text: '' };
      if (!S.popup || S.popup !== q.id) S.popMin = false;
      paintQuestion(); paintControls();
    }
    function onAck(msg) {
      S.outbox = outboxAck(S.outbox, msg.aid);
      saveOutbox();
      var m = S.mine[msg.qid];
      if (m && m.aid === msg.aid) { m.acked = true; m.slow = false; if (msg.closed) m.late = true; }
      // 🔒 The change came too late: the teacher kept the first answer.
      if (msg.locked && m) {
        var kept = msg.kept && typeof msg.kept === 'object' ? msg.kept : {};
        if (validId(kept.aid)) m.aid = kept.aid;
        if (kept.v != null) m.v = kept.v;
        m.acked = true; m.slow = false; m.lockUntil = Math.min(m.lockUntil || now(), now()); m.keptFirst = true;
        if (S.popup === msg.qid) S.draft = null;
        say('🔒 Your answer was already locked, so your first answer stands.');
      }
      paintQuestion();
    }
    function onMark(msg) {
      var m = S.mine[msg.qid] || (S.mine[msg.qid] = {});
      // The teacher's own mark only — ✓, ◐ (partly right) or ✗; null takes it off.
      if (msg.ok === null) m.ok = null; else if (cleanMark(msg.ok) != null) m.ok = cleanMark(msg.ok);
      if (typeof msg.pts === 'number') {
        var gained = msg.pts - (m.pts || 0);
        m.pts = msg.pts;
        if (gained > 0) say('⭐ +' + gained + ' point' + (gained === 1 ? '' : 's') + ' from your teacher!');
      }
      if (msg.note) m.note = oneLine(msg.note, 300);
      if (S.questions[msg.qid] && !S.questions[msg.qid].open) S.popMin = false;
      paintQuestion();
    }

    /* ================================================================
       💬 🎛 v1.228.0 — the STUDENT's side of messages and permissions
       ================================================================ */
    // May I switch it on? LiveKit's own permission first (the server set it),
    // then what the teacher's device last told us.
    function myPerm(kind) {
      var lp = S.room && S.room.localParticipant, pm = lp && lp.permissions;
      var ok = true;
      if (pm) {
        if (pm.canPublish === false) ok = false;
        else {
          var list = Array.isArray(pm.canPublishSources) ? pm.canPublishSources : [];
          if (list.length) {
            var num = kind === 'mic' ? 2 : 1, word = kind === 'mic' ? 'microphone' : 'camera';
            ok = list.some(function (x) { return x === num || String(x).toLowerCase() === word; });
          }
        }
      }
      return ok && !(S.perm && S.perm[kind] === false);
    }
    function onPerm(msg) {
      var was = S.perm || { mic: true, cam: true };
      S.perm = { mic: msg.mic !== false, cam: msg.cam !== false };
      if (was.mic !== S.perm.mic) say(S.perm.mic ? '🎤 Your teacher has let you unmute your microphone.' : '🔒 Your teacher has turned off unmuting. Raise your hand ✋ if you want to speak.');
      if (was.cam !== S.perm.cam) say(S.perm.cam ? '📷 Your teacher has let you turn your camera on.' : '🔒 Your teacher has turned your camera off for now.');
      paintControls();
      setTimeout(paintControls, 800);   // LiveKit's own permission update lands a moment later
    }
    function chatMine() { if (!S.chat) S.chat = []; return S.chat; }
    function addMyChat(m, quiet) {
      var line = cleanChatLine(m);
      if (!line) return false;
      var list = chatMine();
      if (line.id && list.some(function (x) { return x.id === line.id; })) return false;
      list.push(line);
      list.sort(function (a, b) { return a.at - b.at; });
      if (list.length > CHAT.perThread) list.splice(0, list.length - CHAT.perThread);
      if (!quiet && line.f === 't') { S.chatOpen = true; S.chatSeen = S.chatSeen || 0; }
      return true;
    }
    function onTeacherChat(msg) {
      // The teacher's clock is not this device's: the line is stamped on arrival.
      if (!addMyChat({ id: msg.id, f: 't', x: msg.x, at: now(), all: msg.all === true })) return;
      chime();
      // A link cannot be tapped in a toast that fades: the message box is
      // already open (addMyChat), and the toast says where the link is.
      say(hasLink(msg.x) ? '💬 Your teacher sent you a link — tap it in the message box.' : '💬 Your teacher: ' + oneLine(msg.x, CHAT.chars));
      paintChatBox();
      paintControls();
    }
    // 👥 v1.259.0: the classmates in the room now (never the teacher, never me).
    function classmatesHere() {
      var out = [];
      if (S.room) S.room.remoteParticipants.forEach(function (p) {
        if (p.identity !== S.identity && roleOfIdentity(p.identity) === 'student') out.push({ identity: p.identity, name: p.name || 'Classmate' });
      });
      return out.sort(function (a, b) { return a.name.localeCompare(b.name); });
    }
    function classmateName(identity) {
      var m = classmatesHere().filter(function (c) { return c.identity === identity; })[0];
      return m ? m.name : 'a classmate';
    }
    // 🔕 👥 The teacher changed who may write (or a rejoin told us).
    function onChatRules(raw, quiet) {
      var was = cleanChatRules(S.chatRules), next = cleanChatRules(raw);
      S.chatRules = next;
      if (!peersOpen(next)) S.chatPeer = '';
      if (!quiet) {
        if (was.students !== next.students) say(next.students ? '💬 Your teacher has turned messages back on.' : '🔕 Your teacher has turned messages off for now. Raise your hand ✋ if you need help.');
        else if (was.peers !== next.peers) say(next.peers ? '👥 You may now message a classmate too. Your teacher can read every message.' : '🔒 Messages to classmates are off. You can still message your teacher.');
      }
      paintChatBox(); paintControls();
    }
    // 👥 A classmate's message to me (it got through hearsFrom: the teacher allows it).
    function onPeerChat(from, msg) {
      if (msg.to !== S.identity) return;
      if (!addMyChat({ id: msg.id, f: 'c', p: from, x: msg.x, at: now() }, true)) return;
      chime();
      say('👥 ' + classmateName(from) + ': ' + oneLine(msg.x, CHAT.chars));
      paintChatBox();
      paintControls();
    }
    function sendMyChat(text) {
      var x = oneLine(text, CHAT.chars);
      if (!x) return false;
      var r = cleanChatRules(S.chatRules);
      if (!r.students) { say('🔕 Your teacher has turned messages off for now.'); paintChatBox(); return false; }
      var peer = S.chatPeer && peersOpen(r) ? S.chatPeer : '';
      if (S.chatPeer && !peer) { S.chatPeer = ''; say('🔒 Messages to classmates are off. You can still message your teacher.'); paintChatBox(); return false; }
      var here = classmatesHere().map(function (c) { return c.identity; });
      if (peer && here.indexOf(peer) === -1) { say(classmateName(peer) + ' is not in the class right now.'); return false; }
      // 💬 v1.233.0: to the teacher, and only the teacher. 👥 v1.259.0: or a
      // classmate, while the teacher allows it, with a copy to the teacher.
      var to = msgDestinations('student', peer || null, teacherIdentity(), here, r);
      if (!to.length) { say('Your teacher is not in the class right now — try again in a moment.'); return false; }
      var line = { id: randomId('m'), f: 's', x: x, at: now() };
      if (peer) line.p = peer;
      addMyChat(line, true);
      var packet = { t: 'msg', id: line.id, x: line.x, at: line.at };
      if (peer) packet.to = peer;
      send(packet, to);
      // The repaint keeps whatever is typed: empty it first, or the reply
      // just sent sits in the box as if it had not gone (v1.246.0).
      var typedBox = S.chatBox && S.chatBox.querySelector('.vcChatInput');
      if (typedBox) typedBox.value = '';
      paintChatBox();
      return true;
    }
    function myUnread() {
      return S.chatOpen ? 0 : chatUnread(chatMine(), S.chatSeen || 0, 't') + chatUnread(chatMine(), S.chatSeen || 0, 'c');
    }
    // The box over the student's stage: the teacher's messages and a reply.
    // 🔕 👥 v1.259.0: it follows the teacher's message rules — no typing box
    // while messages are off, and a "To" row while classmates may write.
    function paintChatBox() {
      if (S.role !== 'student' || !S.stage) return;
      if (!S.chatBox) {
        S.chatBox = el('div', 'vcChatBox');
        S.chatBox.setAttribute('role', 'dialog');
        S.chatBox.setAttribute('aria-label', 'Messages with your teacher');
        // Keys typed here are the message's, never the class's shortcuts.
        S.chatBox.addEventListener('keydown', function (e) { e.stopPropagation(); });
      }
      if (S.chatBox.parentNode !== S.stage) S.stage.appendChild(S.chatBox);
      var box = S.chatBox;
      var list = chatMine();
      box.hidden = !S.chatOpen;
      if (!S.chatOpen) return;
      var rules = cleanChatRules(S.chatRules), words = chatRuleWords(rules), peersOk = peersOpen(rules);
      var mates = peersOk ? classmatesHere() : [];
      var peer = peersOk ? S.chatPeer : '';
      var typed = box.querySelector('input');
      var keep = typed ? typed.value : '';
      var hadFocus = typed && document.activeElement === typed;
      clear(box);
      box.classList.toggle('vcChatOff', words.off);
      var head = el('div', 'vcChatHead');
      head.appendChild(caption('b', null, peersOk ? '💬 Messages' : '💬 Your teacher'));
      head.appendChild(el('span', 'vcBarGap'));
      head.appendChild(action('vcIcon', '✕', 'Close the messages', function () {
        S.chatOpen = false; S.chatSeen = now(); paintChatBox(); paintControls();
      }));
      box.appendChild(head);
      if (peersOk && !words.off) {
        var pick = el('div', 'vcChatPick vcChatPickMine');
        pick.setAttribute('role', 'radiogroup');
        pick.setAttribute('aria-label', 'Who to message');
        var who = function (id, label) {
          var b = btn('vcChatWho' + (peer === id ? ' on' : ''), label, id ? 'Message ' + label + ' (your teacher can read it)' : 'Message your teacher', function () { S.chatPeer = id; paintChatBox(); try { S.chatBox.querySelector('input').focus(); } catch (e) {} });
          b.setAttribute('role', 'radio');
          b.setAttribute('aria-checked', peer === id ? 'true' : 'false');
          pick.appendChild(b);
        };
        who('', '🧑‍🏫 Teacher');
        mates.forEach(function (c) { who(c.identity, c.name); });
        box.appendChild(pick);
      }
      var lines = el('div', 'vcChatLines');
      box.appendChild(caption('p', 'vcQmsgPrivate' + (words.off ? ' vcChatOffNote' : ''), words.line));
      var shown = list.filter(function (m) { return peer ? m.p === peer : !m.p; });
      if (!shown.length) lines.appendChild(el('p', 'vcMuted', peer ? 'Your messages with ' + classmateName(peer) + ' appear here.' : 'Your teacher’s messages to you appear here.'));
      shown.forEach(function (m) {
        var row = el('div', 'vcChatLine ' + (m.f === 's' ? 'me' : 'them') + (m.p ? ' peer' : ''));
        row.appendChild(chatTextNode(m.x));
        row.appendChild(el('span', 'vcChatWhen', (m.all ? 'to everyone · ' : '') + new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
        lines.appendChild(row);
      });
      // Messages from classmates while I am on my teacher's thread: say so.
      if (!peer && peersOk) {
        var other = list.filter(function (m) { return m.f === 'c' && m.at > (S.chatSeen || 0); }).length;
        if (other) lines.appendChild(el('p', 'vcMuted', '👥 ' + other + ' new from a classmate — tap their name above.'));
      }
      box.appendChild(lines);
      if (!words.off) {
        var form = el('div', 'vcChatForm');
        var input = el('input', 'vcChatInput');
        var toName = peer ? classmateName(peer) : '';
        input.type = 'text'; input.maxLength = CHAT.chars; input.placeholder = peer ? 'Message ' + toName : 'Reply to your teacher'; input.value = keep;
        input.setAttribute('aria-label', peer ? 'Your message to ' + toName : 'Your message to your teacher');
        input.autocomplete = 'off';
        var go = btn('vcPrimary', 'Send', null, function () { if (sendMyChat(input.value)) { input.value = ''; try { box.querySelector('input').focus(); } catch (e) {} } });
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go.click(); } if (e.key === 'Escape') { S.chatOpen = false; paintChatBox(); paintControls(); } });
        form.appendChild(input); form.appendChild(go);
        box.appendChild(form);
      }
      lines.scrollTop = lines.scrollHeight;
      if (hadFocus && !words.off) try { box.querySelector('input').focus({ preventScroll: true }); } catch (e) {}
      S.chatSeen = now();
    }

    /* ---------- the pop-up over the video ---------- */
    function questionToShow() {
      // The newest question that is open, or closed with news for this
      // student (a reveal, a mark) they have not tapped OK on. An older
      // question left open no longer hides the answer to a newer one (v1.215.0).
      for (var i = S.order.length - 1; i >= 0; i--) {
        var q = S.questions[S.order[i]];
        if (!q) continue;
        if (q.open) return q;
        if ((q.revealed || (S.mine[q.id] && (S.mine[q.id].ok != null))) && !q.dismissed) return q;
      }
      return null;
    }
    /* 👁 THE ONE STUDENT CARD (v1.224.0). The card a child answers on is
       drawn by drawStudentCard and nothing else, for the child's own pop-up
       (paintQuestion → studentView) AND for the teacher's 👁 Student view
       (paintPreview → previewView), so what the teacher sees there IS what
       the class sees. A view says where things live and what a press does:
         questions / mine / images — the maps the card reads,
         repaint() — draw it again, submit(q, draft) — an answer,
         hide() / done(q) — the – and OK buttons, camera — 🎦 Snap source,
         preview — true on the teacher's copy: nothing takes the focus.
       A copy that reads S.* directly, or a second renderer, is how the
       preview and the child's screen drift apart. */
    function studentView() {
      return {
        questions: S.questions, mine: S.mine, images: S.images, preview: false,
        repaint: paintQuestion,
        submit: submit,
        hide: function () { S.popMin = true; paintQuestion(); paintControls(); },
        done: function (q) { q.dismissed = true; paintQuestion(); paintControls(); },
        camera: media('self', 'camera')
      };
    }
    function paintQuestion() {
      if (!S.qLayer || S.role !== 'student') return;
      var q = questionToShow();
      clear(S.qLayer);
      S.qLayer.hidden = !q || S.popMin;
      if (!q || S.popMin) { S.popup = null; return; }
      var keepDraft = S.popup === q.id && S.draft;
      S.popup = q.id;
      var drawn = drawStudentCard(q, studentView(), keepDraft);
      S.draft = drawn.draft;
      S.qLayer.appendChild(drawn.card);
    }
    function drawStudentCard(q, V, keepDraft) {
      var paintQuestion = V.repaint;   // every redraw below goes back through the view
      var submit = V.submit;
      var mine = V.mine[q.id] || {};
      var card = el('div', 'vcQ');
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-label', 'Question from your teacher');
      var head = el('div', 'vcQHead');
      head.appendChild(el('span', 'vcQTag' + (q.predict ? ' predict' : q.again ? ' again' : ''), (q.n ? 'Q' + q.n + ' · ' : '') + (q.predict ? '🔮 Predict' : q.again ? '🔁 Answer again' : KIND_LABEL[q.kind])));
      var hide = btn('vcIcon', '–', 'Hide the question for now', function () { V.hide(); });
      head.appendChild(hide);
      card.appendChild(head);
      if (q.text) card.appendChild(qTextEl('div', 'vcQText', q.text));
      if (q.img) {
        var src = V.images[q.img.ref];
        if (src) {
          var img = el('img', 'vcQImg');
          img.alt = 'The question’s picture';
          img.src = src;
          img.addEventListener('click', function () { openBigPhoto(src); });
          card.appendChild(img);
        } else {
          card.appendChild(el('div', 'vcQImgWait', 'Loading the picture…'));
        }
      }
      // 🔮 A prediction says there is no wrong answer yet; its second round
      // reminds the child what they predicted (their own device remembers).
      if (q.predict && !q.revealed) card.appendChild(el('p', 'vcPredictHint', 'There is no wrong answer yet — say what you think, and how sure you are.'));
      if (q.again) {
        var firstQ = V.questions[q.again], firstMine = V.mine[q.again];
        var was = firstQ && firstMine && firstMine.v != null ? answerText(firstQ, firstMine.v) : '';
        var aHint = el('p', 'vcPredictHint again');
        aHint.appendChild(el('span', null, was ? 'You predicted: ' : 'Now that we have learned it, answer again.'));
        if (was) {
          aHint.appendChild(el('b', null, was));
          if (firstMine.sure) aHint.appendChild(el('span', null, ' (' + sureWord(firstMine.sure) + ')'));
          aHint.appendChild(el('span', null, '. Now that we have learned it, what do you say?'));
        }
        card.appendChild(aHint);
      }
      var body = el('div', 'vcQBody');
      card.appendChild(body);
      // 🔒 v1.228.0: a sent answer may be changed for q.lock seconds, then it
      // is locked — the card goes read-only exactly as if the question closed.
      var locked = q.open && studentLocked(q, mine, now());
      var closed = !q.open || locked;
      if (locked) keepDraft = null;     // a change typed but not sent in time is dropped: the sent answer shows
      var draft = keepDraft || { v: mine.v != null ? mine.v : null, photo: mine.photo || '', sure: mine.sure || 0 };
      if (q.kind === 'mcq') {
        // 📋 Options printed as a table (option-table.js, v1.220.0): every option
        // written as the same "Heading: cell; …" pairs is drawn as that table —
        // a header row of the printed headings, then each option one tappable
        // row. Anything else stays the buttons it always was.
        var table = optionTableOf(q.options);
        var opts = el('div', 'vcOpts' + (table ? ' vcOptsTable' : (optionsLong(q.options) ? ' vcOptsLong' : '')));
        if (table) {
          opts.style.setProperty('--vc-cols', String(table.head.length));
          var head = el('div', 'vcOptHead');
          head.setAttribute('aria-hidden', 'true');
          head.appendChild(el('span', null, ''));
          table.head.forEach(function (h) { head.appendChild(el('span', 'vcOptCell', h)); });
          opts.appendChild(head);
        }
        q.options.forEach(function (o, i) {
          var chosen = draft.v === i;
          var right = q.revealed && q.revealed.index === i;
          var b = btn('vcOpt' + (chosen ? ' on' : '') + (right ? ' right' : '') + (q.revealed && chosen && !right ? (q.predict ? ' guessed' : ' wrong') : ''), '', null, function () {
            if (closed) return;
            draft.v = i;
            submit(q, draft);
          });
          b.appendChild(el('span', 'vcOptLetter', letter(i)));
          if (table) {
            table.rows[i].forEach(function (c) { b.appendChild(el('span', 'vcOptCell', c)); });
            b.setAttribute('aria-label', letter(i) + '. ' + table.head.map(function (h, k) { return h + ' ' + table.rows[i][k]; }).join(', '));
          } else b.appendChild(el('span', 'vcOptText', o));
          b.disabled = closed;
          b.setAttribute('aria-pressed', chosen ? 'true' : 'false');
          opts.appendChild(b);
        });
        body.appendChild(opts);
      } else if (q.kind === 'blank') {
        var row = el('div', 'vcBlankRow');
        var input = el('input', 'vcBlank');
        input.type = 'text';
        input.placeholder = 'Type your answer';
        input.value = draft.v != null ? String(draft.v) : '';
        input.maxLength = 200;
        input.disabled = closed;
        input.autocomplete = 'off';
        input.setAttribute('autocorrect', 'off');
        input.setAttribute('aria-label', 'Your answer');
        input.addEventListener('input', function () { draft.v = input.value; mine.dirty = true; syncSend(); });
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); sendBtn.click(); } });
        row.appendChild(input);
        var sendBtn = btn('vcPrimary', mine.sent && !mine.dirty ? 'Send again' : 'Send', null, function () { if (!closed && oneLine(input.value, 200)) { draft.v = input.value; submit(q, draft); } });
        row.appendChild(sendBtn);
        body.appendChild(row);
        var syncSend = function () { sendBtn.disabled = closed || !oneLine(input.value, 200); };
        syncSend();
        if (!closed && !mine.sent && !V.preview) setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (e) {} }, 30);
      } else if (q.kind === 'cloze') {
        // 🔤 The sentence with its gaps: one box per missing keyword.
        var words = Array.isArray(draft.v) ? draft.v.slice() : [];
        draft.v = words;
        var sentence = el('div', 'vcCloze');
        var boxes = [];
        (q.parts || []).forEach(function (p) {
          if (typeof p !== 'number') { sentence.appendChild(el('span', 'vcClozeText', String(p))); return; }
          var gap = el('input', 'vcGap');
          gap.type = 'text';
          gap.value = words[p] != null ? String(words[p]) : '';
          gap.maxLength = LIMITS.gapChars;
          gap.size = Math.max(6, Math.min(18, gap.value.length + 2));
          gap.disabled = closed;
          gap.autocomplete = 'off';
          gap.setAttribute('autocorrect', 'off');
          gap.setAttribute('aria-label', 'Missing word ' + (p + 1));
          gap.placeholder = String(p + 1);
          gap.addEventListener('input', function () {
            words[p] = gap.value; draft.v = words; mine.dirty = true;
            gap.size = Math.max(6, Math.min(18, gap.value.length + 2));
            syncCloze();
          });
          gap.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            var at = boxes.indexOf(gap);
            if (at >= 0 && at < boxes.length - 1) boxes[at + 1].focus(); else sendCloze.click();
          });
          boxes.push(gap);
          sentence.appendChild(gap);
        });
        body.appendChild(sentence);
        var cTools = el('div', 'vcOpenTools');
        cTools.appendChild(el('span', 'vcMuted', 'Fill in the missing words, then press Send.'));
        cTools.appendChild(el('span', 'vcBarGap'));
        var sendCloze = btn('vcPrimary', mine.sent && !mine.dirty ? 'Send again' : 'Send', null, function () {
          if (closed) return;
          draft.v = boxes.map(function (b) { return b.value; });
          if (!draft.v.some(function (w) { return oneLine(w, 5); })) return;
          submit(q, draft);
        });
        cTools.appendChild(sendCloze);
        body.appendChild(cTools);
        var syncCloze = function () { sendCloze.disabled = closed || !boxes.some(function (b) { return oneLine(b.value, 5); }); };
        syncCloze();
        if (!closed && !mine.sent && !V.preview && boxes[0]) setTimeout(function () { try { boxes[0].focus({ preventScroll: true }); } catch (e) {} }, 30);
      } else {
        var ta = el('textarea', 'vcOpen');
        ta.placeholder = 'Write your answer here';
        ta.rows = 4;
        ta.value = draft.v != null ? String(draft.v) : '';
        ta.disabled = closed;
        ta.maxLength = LIMITS.answer;
        ta.setAttribute('aria-label', 'Your answer');
        ta.addEventListener('input', function () { draft.v = ta.value; mine.dirty = true; syncOpen(); });
        body.appendChild(ta);
        var tools = el('div', 'vcOpenTools');
        if (q.photo !== false) {
          var file = el('input');
          file.type = 'file'; file.accept = 'image/*'; file.setAttribute('capture', 'environment'); file.hidden = true;
          file.addEventListener('change', function () {
            var f = file.files && file.files[0];
            if (!f) return;
            shrinkPhoto(f, LIMITS.photoPx).then(function (d) { draft.photo = d; mine.dirty = true; paintQuestion(); }, function () { say('That photo could not be read. Try again.'); });
          });
          tools.appendChild(file);
          tools.appendChild(btn('', draft.photo ? '📷 Change photo' : '📷 Add a photo of my working', 'Take or choose a photo', function () { if (!closed) { focusPhotoSoon(); file.click(); } }));
          var camVid = V.camera;
          if (camVid) tools.appendChild(btn('', '🎦 Snap from my camera', 'Take a picture from your video camera — hold your work up to it', function () {
            if (closed) return;
            snapVideo(camVid).then(function (d) { if (d) { draft.photo = d; mine.dirty = true; paintQuestion(); } });
          }));
          if (draft.photo) {
            var th = el('img', 'vcThumb'); th.src = draft.photo; th.alt = 'Your photo';
            th.addEventListener('click', function () { openBigPhoto(draft.photo); });
            tools.appendChild(th);
            tools.appendChild(action('vcIcon', '✕', 'Remove the photo', function () { draft.photo = ''; mine.dirty = true; paintQuestion(); }));
          }
        }
        var sendOpen = btn('vcPrimary', mine.sent && !mine.dirty ? 'Send again' : 'Send', null, function () {
          if (closed) return;
          draft.v = ta.value;
          if (!oneLine(ta.value, 50) && !draft.photo) return;
          submit(q, draft);
        });
        tools.appendChild(el('span', 'vcBarGap'));
        tools.appendChild(sendOpen);
        body.appendChild(tools);
        var syncOpen = function () { sendOpen.disabled = closed || (!oneLine(ta.value, 50) && !draft.photo); };
        syncOpen();
      }
      // 🔮 How sure? One tap; changing it after answering sends the answer again with it.
      if ((q.predict || q.again) && !(closed && !mine.sent)) {
        var sureRow = el('div', 'vcSure');
        sureRow.setAttribute('role', 'group');
        sureRow.setAttribute('aria-label', 'How sure are you?');
        sureRow.appendChild(el('span', 'vcSureQ', 'How sure are you?'));
        SURE.forEach(function (lv) {
          var on = cleanSure(draft.sure) === lv.v;
          var sb = btn('vcSureBtn' + (on ? ' on' : ''), lv.icon + ' ' + lv.word, null, function () {
            if (closed) return;
            draft.sure = lv.v;
            if (mine.sent && draft.v != null && draft.v !== '' && (q.kind !== 'open' || oneLine(draft.v, 50) || draft.photo)) submit(q, draft);
            else paintQuestion();
          });
          sb.disabled = closed;
          sb.setAttribute('aria-pressed', on ? 'true' : 'false');
          sureRow.appendChild(sb);
        });
        card.appendChild(sureRow);
      }
      var status = el('div', 'vcQStatus');
      var text = '';
      if (mine.sent) {
        text = mine.acked ? (mine.late ? 'Your teacher had already closed this question.' : '✓ Your teacher has your answer.') : mine.slow ? 'Still sending… (weak connection — it will keep trying)' : 'Sending…';
      }
      if (closed && !mine.sent) text = q.revealed ? 'The question is closed.' : 'Your teacher has closed this question.';
      if (mine.sent && mine.acked && !mine.late && q.predict && q.open) text = '✓ Your prediction is in. Your teacher will come back to it.';
      if (locked && mine.ok == null) text = '🔒 Your answer is locked in.' + (mine.keptFirst ? ' Your first answer stands.' : mine.acked ? ' Your teacher has it.' : ' Sending…');
      if (q.revealed && q.revealed.text) text = 'Answer: ' + q.revealed.text + (text ? ' · ' + text : '');
      if (q.predict && q.revealed && mine.v != null) text = (q.revealed.text ? 'The answer: ' + q.revealed.text + ' · ' : '') + 'You predicted: ' + answerText(q, mine.v) + (mine.sure ? ' (' + sureWord(mine.sure) + ')' : '');
      if (mine.ok === true) { status.classList.add('ok'); text = '✓ Correct!' + (mine.pts ? ' ⭐ +' + mine.pts : '') + (q.revealed && q.revealed.text && q.kind !== 'mcq' ? ' · Answer: ' + q.revealed.text : ''); }
      if (mine.ok === 'partial') { status.classList.add('part'); text = '◐ Partly right.' + (mine.pts ? ' ⭐ +' + mine.pts : '') + (q.revealed && q.revealed.text ? ' Answer: ' + q.revealed.text : ' Your teacher will go through it.'); }
      if (mine.ok === false) { status.classList.add('no'); text = '✗ Not quite.' + (q.revealed && q.revealed.text ? ' Answer: ' + q.revealed.text : ' Have another look.'); }
      if (mine.note) text += ' · ' + mine.note;
      status.textContent = text;
      card.appendChild(status);
      // 🔒 The lock, said in words: before sending, how long a change is
      // allowed; after, a countdown with a bar; then "locked".
      var lockMs = lockMsOf(q);
      if (q.open && lockMs && !locked) {
        var left = studentLockLeft(q, mine, now());
        if (left === null) {
          card.insertBefore(caption('p', 'vcLockHint', '🔒 After you press Send you have ' + lockWords(lockMs) + ' to change your answer. Then it is locked.'), status);
        } else {
          var lk = el('div', 'vcLock');
          lk.setAttribute('role', 'timer');
          lk.setAttribute('aria-live', 'polite');
          var lkText = el('span', 'vcLockText', '');
          var lkBar = el('span', 'vcLockBar');
          var lkFill = el('i');
          lkBar.appendChild(lkFill);
          lk.appendChild(lkText); lk.appendChild(lkBar);
          var shown = -1;
          var tickLock = function () {
            var l = studentLockLeft(q, mine, now());
            if (l === null) return;
            var sec = Math.ceil(l / 1000);
            if (sec !== shown) {
              shown = sec;
              controlLabel(lkText, '⏳ You can change your answer for ' + lockWords(l) + '.');
              lk.classList.toggle('soon', sec <= 3);
            }
            lkFill.style.width = Math.max(0, Math.min(100, (l / lockMs) * 100)).toFixed(1) + '%';
          };
          tickLock();
          card.insertBefore(lk, status);
          var timer = setInterval(function () {
            // The card was redrawn or closed: this countdown is someone else's now.
            if (!card.isConnected) { clearInterval(timer); return; }
            tickLock();
            if ((studentLockLeft(q, mine, now()) || 0) <= 0) { clearInterval(timer); V.repaint(); }
          }, 200);
        }
      }
      if (!q.open && (q.revealed || mine.ok != null)) {
        card.appendChild(btn('vcDone', 'OK', null, function () { V.done(q); }));
      }
      return { card: card, draft: draft };
    }
    function submit(q, draft) {
      if (!q.open) return;
      // 🔒 v1.228.0: after the lock nothing more is sent.
      if (studentLocked(q, S.mine[q.id], now())) { say('🔒 Your answer is locked — it can no longer be changed.'); paintQuestion(); return; }
      var value = cleanAnswer(q.kind, draft.v);
      if ((value == null || value === '') && !draft.photo) return;
      var aid = randomId('a');
      var ph = draft.photo ? randomId('p') : '';
      var entry = { aid: aid, qid: q.id, v: value, ph: ph, photo: draft.photo || '', at: now(), sentAt: 0, tries: 0 };
      // 🔮 How sure they are, for a prediction and its second round.
      var sure = (q.predict || q.again) ? cleanSure(draft.sure) : 0;
      if (sure) entry.s = sure;
      // 👀 Did they leave the lesson while this question was open?
      var out = S.focus ? outForAnswer(S.focus.log, (S.qGot && S.qGot[q.id]) || q.at || 0, entry.at) : null;
      if (out) entry.out = out;
      S.outbox = outboxAdd(S.outbox, entry);
      var lockUntil = lockUntilFor(q, S.mine[q.id], entry.at);
      S.mine[q.id] = { aid: aid, v: value, photo: draft.photo || '', sent: true, acked: false, ok: null, pts: (S.mine[q.id] || {}).pts || 0, sure: sure || 0, lockUntil: lockUntil };
      saveOutbox();
      flushOutbox(true);
      paintQuestion();
    }
    function shrinkPhoto(file, maxPx) {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () {
          try {
            var k = Math.min(1, maxPx / Math.max(img.naturalWidth, img.naturalHeight));
            var c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
            var ctx = c.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
            ctx.drawImage(img, 0, 0, c.width, c.height);
            var q = 0.72, d = c.toDataURL('image/jpeg', q);
            while (d.length > LIMITS.imageChars && q > 0.3) { q -= 0.12; d = c.toDataURL('image/jpeg', q); }
            URL.revokeObjectURL(url);
            if (!validImage(d)) return reject(new Error('too big'));
            resolve(d);
          } catch (e) { URL.revokeObjectURL(url); reject(e); }
        };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
        img.src = url;
      });
    }
    function snapVideo(video) {
      try {
        var w = video.videoWidth, h = video.videoHeight;
        if (!w || !h) return Promise.resolve('');
        var k = Math.min(1, LIMITS.photoPx / Math.max(w, h));
        var c = document.createElement('canvas');
        c.width = Math.round(w * k); c.height = Math.round(h * k);
        c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);   // never mirrored: words held up stay readable
        return Promise.resolve(c.toDataURL('image/jpeg', 0.75));
      } catch (e) { return Promise.resolve(''); }
    }
    function openBigPhoto(src) {
      closeBigPhoto();
      var back = el('div', 'vcPhotoBack');
      var img = el('img', 'vcPhotoBig'); img.src = src; img.alt = 'Photo';
      back.appendChild(img);
      back.appendChild(action('vcIcon vcPhotoX', '✕', 'Close the photo', closeBigPhoto));
      back.addEventListener('click', function (e) { if (e.target === back) closeBigPhoto(); });
      S.win.appendChild(back);
      S.bigPhoto = back;
    }
    function closeBigPhoto() { if (S.bigPhoto) { S.bigPhoto.remove(); S.bigPhoto = null; } }

    /* ================================================================
       👁 STUDENT VIEW (v1.224.0) — the teacher sees the question as the
       class sees it, drawn by the SAME drawStudentCard a child's screen uses,
       from the SAME shape a child's device is sent (questionForStudent: never
       the answer, until the teacher shows it). A phone-sized screen sits in
       the corner of the teacher's stage and follows the question the class is
       on; ◀ ▶ step through earlier ones; the composer's 👁 shows a draft
       before it is pushed. The teacher can try it: an answer typed here stays
       on this screen (pv.mine) and is NEVER sent, saved, marked or counted —
       the line under the card only says what the key would make of it.
       ================================================================ */
    function pvState() {
      if (!S.pv) S.pv = { pin: '', draftQ: null, draftImg: '', mine: {}, cardDraft: null, popup: '', min: false, last: null };
      return S.pv;
    }
    function previewHere() { return S.role === 'teacher' && !!S.session && S.prefs.studentView !== false; }
    function previewTarget() {
      var pv = pvState();
      if (!S.session) return null;
      return previewPick(S.session.questions, pv.pin, pv.draftQ);
    }
    // Every question in its student shape, keyed by id: a second round
    // (🔁 Answer again) reads its first round from here, as a child's does.
    function previewQuestions(extra) {
      var map = {};
      (S.session ? S.session.questions : []).forEach(function (q) { var sq = previewShape(q, revealOf(q)); if (sq) map[sq.id] = sq; });
      if (extra) map[extra.id] = extra;
      return map;
    }
    function previewView(map, images) {
      var pv = pvState();
      return {
        questions: map, mine: pv.mine, images: images, preview: true,
        repaint: function () { paintPreview(false); },
        submit: function (q, draft) {
          if (!q.open) return;
          if (studentLocked(q, pv.mine[q.id], now())) { paintPreview(false); return; }
          var value = cleanAnswer(q.kind, draft.v);
          if ((value == null || value === '') && !draft.photo) return;
          // Kept on this screen only: no outbox, no send, no session write.
          pv.mine[q.id] = { aid: 'preview', v: value, photo: draft.photo || '', sent: true, acked: true, ok: null, pts: 0,
            sure: (q.predict || q.again) ? cleanSure(draft.sure) : 0, lockUntil: lockUntilFor(q, pv.mine[q.id], now()) };
          pv.last = { qid: q.id, value: value };
          paintPreview(false);
        },
        hide: function () { pv.min = true; paintPreview(false); },
        done: function () { say('On a student’s screen, OK puts the card away.'); },
        camera: null
      };
    }
    function previewDraft() {
      var c = S.compose;
      if (!c || !S.session) return;
      var cz = c.kind === 'cloze' ? (Array.isArray(c.parts) && c.parts.length ? cleanCloze(c.parts, c.keys) : clozeFrom(c.model, c.gapPick)) : null;
      if (c.kind === 'cloze' && !cz) { say('Tap at least one word of the answer to blank it out, then look again.'); return; }
      var img = c.img && validImage(c.img) ? { ref: PV_IMG, n: 1 } : null;
      var q = cleanQuestion({
        id: randomId('q'), kind: c.kind, text: c.text, options: c.options, answer: c.answer,
        accepted: c.accepted, model: c.model, photo: c.photo, img: img, imgHidden: !!img && c.imgHidden === true, to: 'all', at: now(), n: S.session.questions.length + 1, open: true,
        parts: cz ? cz.parts : null, keys: cz ? cz.keys : null, predict: c.predict === true && c.kind !== 'cloze', again: c.again || '',
        lock: cleanLockSecs(S.prefs.lockSecs)
      });
      if (!q) { say(img && c.imgHidden ? 'The class will not see the picture, so type the question too.' : c.kind === 'mcq' ? 'Add the question (or a picture) and at least two options to see it.' : 'Type the question, or add a picture, to see it.'); return; }
      var pv = pvState();
      pv.draftQ = q; pv.draftImg = img ? c.img : ''; pv.min = false;
      delete pv.mine[q.id];
      if (S.prefs.studentView === false) { S.prefs.studentView = true; savePrefs(); paintControls(); }
      paintPreview(false);
    }
    function previewClearDraft() { var pv = pvState(); pv.draftQ = null; pv.draftImg = ''; }
    function setStudentView(on) {
      S.prefs.studentView = !!on; savePrefs();
      if (on) pvState().min = false;
      paintPreview(false); paintControls();
    }
    // soft = "something changed elsewhere": a teacher typing in the preview's
    // own answer box keeps what they typed.
    function paintPreview(soft) {
      var box = S.pvBox;
      if (!box) return;
      var a = document.activeElement;
      if (soft && a && box.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
      clear(box);
      var pv = pvState();
      var pick = previewHere() ? previewTarget() : null;
      box.hidden = !pick;
      box.className = 'vcPv' + (pv.min ? ' min' : '') + (pick && pick.draft ? ' draft' : '');
      // v1.228.0: the tiles make room beside an open Student view, so each
      // student's 💬 🎤 🔒 📷 controls are never hidden under it.
      var host = box.parentNode;
      if (host && host.classList) host.classList.toggle('vcPvOpen', !!pick && !pv.min);
      if (!pick) return;
      var size = PV_SIZES.indexOf(S.prefs.pvSize) !== -1 ? S.prefs.pvSize : 'phone';
      box.style.setProperty('--pv-w', PV_WIDTH[size] + 'px');
      if (host && host.style) host.style.setProperty('--pv-w', PV_WIDTH[size] + 'px');
      if (pv.min) {
        box.appendChild(action('vcPvPill', '👁 Student view', 'Show the question as your students see it', function () { pv.min = false; paintPreview(false); }));
        return;
      }
      var q = pick.q;
      var sq = pick.draft ? previewShape(q, null) : previewShape(q, revealOf(q));
      var head = el('div', 'vcPvHead');
      head.appendChild(caption('span', 'vcPvTitle', '👁 What students see'));
      head.appendChild(el('span', 'vcBarGap'));
      if (!pick.draft && S.session.questions.length > 1) {
        head.appendChild(action('vcIcon', '◀', 'The question before', function () { pv.pin = previewStep(S.session.questions, q.id, -1); paintPreview(false); }));
        head.appendChild(action('vcIcon', '▶', 'The question after (past the newest, it follows the class again)', function () { pv.pin = previewStep(S.session.questions, q.id, 1); paintPreview(false); }));
      }
      head.appendChild(btn('vcIcon', size === 'phone' ? '▭' : '📱', size === 'phone' ? 'Tablet width' : 'Phone width', function () {
        S.prefs.pvSize = size === 'phone' ? 'tablet' : 'phone'; savePrefs(); paintPreview(false);
      }));
      head.appendChild(btn('vcIcon', '–', 'Make it small', function () { pv.min = true; paintPreview(false); }));
      head.appendChild(action('vcIcon', '✕', 'Turn Student view off (👁 on the bar brings it back)', function () { setStudentView(false); }));
      box.appendChild(head);
      var screen = el('div', 'vcPvScreen');
      screen.setAttribute('aria-label', 'A student’s screen');
      screen.appendChild(caption('div', 'vcPvVideo', '🎥 your video and worksheet'));
      var layer = el('div', 'vcQLayer vcPvLayer');
      screen.appendChild(layer);
      box.appendChild(screen);
      if (sq) {
        var images = S.images;
        if (pick.draft && pv.draftImg) { images = Object.assign({}, S.images); images[PV_IMG] = pv.draftImg; }
        var keep = pv.popup === sq.id && pv.cardDraft;
        pv.popup = sq.id;
        var drawn = drawStudentCard(sq, previewView(previewQuestions(pick.draft ? sq : null), images), keep);
        pv.cardDraft = drawn.draft;
        drawn.card.setAttribute('aria-label', 'Preview of the question on a student’s screen');
        layer.appendChild(drawn.card);
      }
      var foot = el('div', 'vcPvFoot');
      foot.appendChild(el('div', 'vcPvState', previewStatus(q, { draft: pick.draft }) + (pick.pinned ? ' · ' : '')));
      if (pick.pinned) foot.lastChild.appendChild(btn('vcLinkBtn', 'follow the class', 'Show the question the class is on', function () { pv.pin = ''; paintPreview(false); }));
      var tried = pv.mine[q.id];
      var note = el('div', 'vcPvNote');
      if (tried && pv.last && pv.last.qid === q.id) {
        note.appendChild(caption('span', null, '🧪 Your try stays here — nothing was sent. ' + previewMarkWord(q, pv.last.value) + ' '));
        note.appendChild(btn('vcLinkBtn', '↺ Try again', 'Clear your try', function () { delete pv.mine[q.id]; pv.last = null; pv.cardDraft = null; paintPreview(false); }));
      } else note.textContent = sq && sq.open ? 'Try it: an answer here stays on this screen and is never sent.' : '';
      foot.appendChild(note);
      if (pick.draft) {
        var row = el('div', 'vcRow');
        row.appendChild(action('vcPrimary', '📤 Push it', 'Send this question to the class', function () { var c = S.compose; previewClearDraft(); sendQuestion(c, true); }));
        row.appendChild(btn('', 'Back to editing', 'Close the preview of the draft', function () { previewClearDraft(); paintPreview(false); }));
        foot.appendChild(row);
      }
      box.appendChild(foot);
    }


    /* ================================================================
       📒 EVERY CHILD'S QUESTIONS AND MISTAKES, ON THEIR OWN RECORD (v1.229.0)
       The teacher's device hands the server each child's rows (learnPlan);
       the server files them on the child's record (functions/live-class.js,
       action `learn`). Sent during the class every LEARN.everyMs when
       something changed, at the end of the class, and again a few seconds
       after a mark is given or changed on the ended screen. A row is keyed
       by lesson + question, so a resend REPLACES it and nothing is filed
       twice. Never in a demo (demoEnvOf refuses `learn`).
       ================================================================ */
    function learnSoon() {
      if (!isTeacher() || !S.session || S.demo) return;
      clearTimeout(S.learnTimer);
      S.learnTimer = setTimeout(function () { learnSync(false); }, S.mode === 'ended' ? 3000 : 20000);
    }
    function learnSync(force) {
      if (!isTeacher() || !S.session || S.demo || S.session.demo) return Promise.resolve(null);
      var plan = learnPlan(S.session, S.session.endedAt || now());
      if (!plan.length) return Promise.resolve(null);
      var print = learnPrint(plan);
      if (!force && print === S.learnPrinted) return Promise.resolve(null);
      if (S.learnBusy && S.learnQueued === print) return S.learnBusy;
      var epoch = S.session.epoch, slot = S.session.slot || S.slot || '', label = S.session.slotLabel || '';
      var filed = 0, skipped = [], failed = '';
      // Snapshot each batch before leaving the class. Finish older writes
      // before a final or corrected mark can replace them.
      var chain = S.learnBusy || Promise.resolve();
      learnBatches(plan, LEARN.batch).forEach(function (batch) {
        chain = chain.then(function () {
          if (role() !== 'teacher') return;
          return baseEnv.call('learn', { epoch: epoch, slot: slot, slotLabel: label, people: batch }).then(function (r) {
            filed += Number(r && r.filed) || 0;
            (r && Array.isArray(r.skipped) ? r.skipped : []).forEach(function (x) { skipped.push(x); });
          }, function (e) { failed = (e && e.message) || String(e || 'The records could not be saved.'); });
        });
      });
      S.learnAt = now();
      S.learnQueued = print;
      var job = S.learnBusy = chain.then(function () {
        if (S.learnBusy === job) { S.learnBusy = null; S.learnQueued = ''; }
        if (!S.session || S.session.epoch !== epoch) return null;
        if (!failed && !skipped.length) S.learnPrinted = print;
        S.learnState = { at: now(), filed: filed, skipped: skipped, error: failed, people: plan.length };
        if (S.tab === 'reports' || S.mode === 'ended') paintSide(true);
        return S.learnState;
      });
      return job;
    }
    function learnTick() {
      if (!isTeacher() || !S.session || S.demo) return;
      if (now() - (S.learnAt || 0) >= LEARN.everyMs) learnSync(false);
    }
    // The line on the Reports tab: what was filed, and who could not be.
    function paintLearnNote(box) {
      if (S.demo) return;
      var st = S.learnState;
      var row = el('div', 'vcLearnNote');
      if (S.saveError || Object.keys(S.photoErrors).length) {
        row.appendChild(el('p', 'vcSaveError', 'The full lesson or a picture could not be saved. ' + (S.saveError || 'Press Save now to retry.')));
      }
      var words;
      if (S.learnBusy) words = '📒 Saving each child’s questions and mistakes to their record…';
      else if (!st) words = '📒 Each child’s questions, answers and mistakes are saved to their own record (/office, Study Buddy) as the class goes on and when it ends.';
      else if (st.error) words = '⚠ The children’s records could not all be saved: ' + st.error;
      else {
        words = '📒 Saved to ' + st.filed + ' child' + (st.filed === 1 ? '’s' : 'ren’s') + ' record' + (st.filed === 1 ? '' : 's') + ' at ' + sgClock(st.at) + '.';
        if (st.skipped.length) words += ' Kept in this lesson only (no record to file them on): ' + st.skipped.map(function (x) { return oneLine(x.name, 40); }).join(', ') + '.';
      }
      row.appendChild(el('span', null, words));
      row.appendChild(el('span', 'vcBarGap'));
      if (!S.learnBusy) row.appendChild(btn('', '↻ Save now', 'File every child’s questions and mistakes on their record again', function () { saveNow().then(function () { learnSync(true); paintSide(true); }); }));
      box.appendChild(row);
    }

    /* ---------- 🔁 earlier mistakes, asked again ----------
       The books of the children in the room (env.loadBooks: their records'
       `liveBook`) — every question one of them got wrong in an earlier live
       lesson, one entry per question, most children first. "Ask them" sends
       it to just the children who missed it; "Ask everyone" to the class.
       The answer goes with the question exactly as it was first set. */
    function booksWanted() {
      if (!S.session) return [];
      return presentStudents().map(function (id) {
        var p = cleanPerson(S.session.people[id]);
        var m = /^r:(.+)$/.exec(id);
        return { identity: id, rosterId: m ? m[1] : '', uid: p.uid || '', name: p.name };
      });
    }
    function loadBooks(force) {
      if (!isTeacher() || typeof env.loadBooks !== 'function' || S.demo) return;
      var want = booksWanted();
      var key = want.map(function (w) { return w.identity; }).sort().join(',');
      if (!force && S.booksKey === key && S.books && now() - (S.booksAt || 0) < 5 * 60000) return;
      if (S.booksBusy) return;
      if (!want.length) { S.books = {}; S.booksKey = key; return; }
      S.booksBusy = true;
      Promise.resolve(env.loadBooks(want)).then(function (books) {
        S.books = books && typeof books === 'object' ? books : {};
        S.booksKey = key; S.booksAt = now();
      }, function () { S.books = S.books || {}; }).then(function () {
        S.booksBusy = false;
        if (S.tab === 'ask') paintSide(true);
      });
    }
    function paintRevisit(box) {
      if (S.demo || typeof env.loadBooks !== 'function') return;
      loadBooks(false);
      var wrap = el('details', 'vcRevisit');
      wrap.open = !!S.revisitOpen;
      wrap.addEventListener('toggle', function () { S.revisitOpen = wrap.open; if (wrap.open) loadBooks(false); });
      var list = revisitList(S.books || {}, S.session.epoch, 10);
      wrap.appendChild(caption('summary', null, '🔁 Earlier mistakes of the children here' + (list.length ? ' (' + list.length + ')' : '')));
      if (S.booksBusy && !S.books) wrap.appendChild(el('p', 'vcMuted', 'Reading their records…'));
      else if (!list.length) wrap.appendChild(el('p', 'vcMuted', presentStudents().length ? 'Nobody here has a wrong answer from an earlier live lesson on their record.' : 'When the children join, the questions they got wrong in earlier live lessons show here.'));
      list.forEach(function (it) {
        var r = el('div', 'vcRevisitRow');
        var t = el('div', 'vcRevisitText');
        t.appendChild(el('b', null, oneLine(it.q || '(question)', 160)));
        t.appendChild(el('span', 'vcMuted', (it.ans ? 'Answer: ' + oneLine(it.ans, 80) + ' · ' : '') + 'missed by ' + it.names.join(', ')));
        r.appendChild(t);
        var acts = el('div', 'vcRow');
        var here = it.who.filter(function (id) { return S.session.people[id] && S.session.people[id].here; });
        acts.appendChild(action('', '📤 Ask them', 'Send it again to ' + it.names.join(', ') + ' only', function () { revisitSend(it, here); }));
        acts.appendChild(action('', '📤 Ask everyone', 'Send it again to the whole class', function () { revisitSend(it, null); }));
        r.appendChild(acts);
        wrap.appendChild(r);
      });
      var foot = el('div', 'vcRow');
      foot.appendChild(btn('vcLinkBtn', '↻ Read their records again', null, function () { loadBooks(true); }));
      wrap.appendChild(foot);
      box.appendChild(wrap);
    }
    async function revisitSend(it, who) {
      if (env.loadSession && it.ep) {
        var epoch = S.session.epoch;
        try {
          var earlier = await env.loadSession(it.ep);
          if (!S.session || S.session.epoch !== epoch || S.demo) return;
          var original = earlier && earlier.questions.find(function (item) { return item.id === it.qid; });
          if (original) return repeatQuestion(it.ep, original, who, {});
        } catch (err) { say(err.message); return; }
      }
      if (it.img) { say('The original picture is unavailable.'); return; }
      var q = revisitCompose(it, 'tmp', null);
      if (!q) { say('That question cannot be asked again here.'); return; }
      var c = { kind: q.kind, text: q.text, options: q.options, answer: q.answer == null ? -1 : q.answer, accepted: q.accepted, model: q.model,
        photo: q.photo, parts: q.parts, keys: q.keys, from: 'book', to: 'all', pick: {} };
      if (who) {
        if (!who.length) { say('None of the children who missed it are here now.'); return; }
        c.to = 'some';
        who.forEach(function (id) { c.pick[id] = true; });
      }
      sendQuestion(c, false);
    }

    /* ================================================================
       😀 ZOOM'S BASICS (v1.229.0): reactions and feedback, speaker /
       gallery view, who is talking, the devices, Zoom's own keys.
       See the pure block "A CLASS THAT FEELS LIKE ZOOM" for the rules.
       ================================================================ */
    // 💬 Alt+H and the bar: the teacher's Messages tab, or the child's
    // "Messages with your teacher" box (v1.228.0's private messages).
    function toggleChat(on) {
      if (S.role === 'teacher') { S.tab = 'chat'; S.chatFocus = true; showSide(true); paintSide(); paintControls(); return; }
      S.chatOpen = on == null ? !S.chatOpen : !!on;
      if (!S.chatOpen) S.chatSeen = now();
      else { S.reactOpen = false; paintReactBox(); }
      paintChatBox();
      paintControls();
      if (S.chatOpen && S.chatBox) { var i = S.chatBox.querySelector('input'); if (i) try { i.focus({ preventScroll: true }); } catch (e) {} }
    }

    /* ---------- 😀 reactions and ✅ ❌ 🐢 🐇 ☕ feedback ---------- */
    function floatReaction(e, who) {
      e = cleanReaction(e);
      if (!e || !S.fx) return;
      var reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var f = el('div', 'vcFloat' + (reduce ? ' still' : ''));
      f.appendChild(el('span', 'vcFloatE', e));
      if (who) f.appendChild(el('span', 'vcFloatWho', who));
      f.style.left = (8 + Math.floor(Math.random() * 30)) + '%';
      S.fx.appendChild(f);
      while (S.fx.childNodes.length > 14) S.fx.removeChild(S.fx.firstChild);
      setTimeout(function () { try { f.remove(); } catch (err) {} }, REACTION_MS);
    }
    function tileReaction(identity, e) {
      var t = S.tiles[identity];
      if (!t || !t.react) return;
      t.react.textContent = e;
      clearTimeout(t.reactTimer);
      t.reactTimer = setTimeout(function () { if (t.react) t.react.textContent = ''; }, REACTION_MS);
    }
    function react(e) {
      e = cleanReaction(e);
      if (!e || !S.room) return;
      if (now() - (S.reactAt || 0) < 900) return;
      S.reactAt = now();
      floatReaction(e, S.role === 'teacher' ? 'You' : 'You');
      if (S.role === 'teacher') broadcast({ t: 'react', from: S.identity, name: 'Teacher', e: e });
      else sendTeacher({ t: 'react', e: e });
      S.reactOpen = false; paintReactBox(); paintControls();
    }
    function onReact(from, msg) {
      var e = cleanReaction(msg && msg.e);
      if (!e) return;
      S.reactFrom = S.reactFrom || {};
      if (now() - (S.reactFrom[from] || 0) < 800) return;
      S.reactFrom[from] = now();
      var p = S.session && S.session.people[from];
      var name = p ? p.name : 'A student';
      floatReaction(e, name);
      tileReaction(from, e);
      broadcast({ t: 'react', from: from, name: name, e: e });
    }
    function setStatus(s) {
      s = cleanStatus(s);
      S.myStatus = S.myStatus === s ? '' : s;
      sendTeacher({ t: 'status', s: S.myStatus });
      if (S.myStatus) say('Your teacher sees: ' + statusWord(S.myStatus) + '. Tap it again to clear it.');
      S.reactOpen = false; paintReactBox(); paintControls();
    }
    function onStatus(from, msg) {
      S.statuses = S.statuses || {};
      var s = cleanStatus(msg && msg.s);
      var had = S.statuses[from] && S.statuses[from].s;
      if (s) S.statuses[from] = { s: s, at: now() }; else delete S.statuses[from];
      if (s && s !== had && (s === 'slow' || s === 'no')) {
        var p = S.session && S.session.people[from];
        say(STATUS_ICON[s] + ' ' + ((p && p.name) || 'A student') + ': ' + STATUS_WORDS[s] + '.');
      }
      layout(); paintSide(true); paintControls();
    }
    function clearStatuses() {
      if (!isTeacher()) return;
      S.statuses = {};
      broadcast({ t: 'status', clear: true });
      layout(); paintSide(true); paintControls();
    }
    function paintReactBox() {
      if (!S.reactBox) return;
      S.reactBox.hidden = !S.reactOpen;
      if (!S.reactOpen) return;
      clear(S.reactBox);
      var row = el('div', 'vcReactRow');
      REACTIONS.forEach(function (e) { row.appendChild(btn('vcReactBtn', e, 'Send ' + e + ' to the class', function () { react(e); })); });
      S.reactBox.appendChild(row);
      if (S.role === 'student') {
        var st = el('div', 'vcReactRow vcStatusRow');
        STATUSES.forEach(function (s) {
          var b = btn('vcStatusBtn' + (S.myStatus === s ? ' on' : ''), STATUS_ICON[s] + ' ' + STATUS_WORDS[s], S.myStatus === s ? 'Clear it' : 'Tell your teacher: ' + STATUS_WORDS[s], function () { setStatus(s); });
          b.setAttribute('aria-pressed', S.myStatus === s ? 'true' : 'false');
          st.appendChild(b);
        });
        S.reactBox.appendChild(st);
        S.reactBox.appendChild(el('p', 'vcMuted vcReactNote', 'Reactions float up for everyone. ✅ ❌ 🐢 🐇 ☕ stay beside your name for your teacher until you tap them again.'));
      }
    }

    /* ---------- 🎤 📷 ✋ — one door each, for the bar and the keys ---------- */
    function micOnNow() { var lp = S.room && S.room.localParticipant; return !!(lp && lp.isMicrophoneEnabled); }
    function setMic(on) {
      var lp = S.room && S.room.localParticipant;
      if (!lp || answerOnlyHere()) return Promise.resolve();
      // 🎛 The teacher may have turned unmuting off (LiveKit refuses the track anyway).
      if (on && S.role === 'student' && !myPerm('mic')) { say('🔒 Your teacher has turned off unmuting. Raise your hand ✋ and your teacher can let you speak.'); paintControls(); return Promise.resolve(); }
      if (!on) S.selfMuting = now();
      return Promise.resolve(lp.setMicrophoneEnabled(!!on)).catch(function (e) { say('Microphone: ' + ((e && e.message) || e)); }).then(function () {
        if (!on) S.selfMuting = now();
        paintControls(); layout(); syncRecorder();
        if (on && S.prefs.micId) switchDevice('audioinput', S.prefs.micId, true).then(function () { syncRecorder(); });
      });
    }
    function toggleMic() { return setMic(!micOnNow()); }
    function toggleCam() {
      var lp = S.room && S.room.localParticipant;
      if (!lp || answerOnlyHere()) return;
      var camOn = !!lp.isCameraEnabled;
      if (!camOn && S.role === 'student' && !myPerm('cam')) { say('🔒 Your teacher has turned your camera off for now.'); return; }
      S.prefs.cameraOff = camOn; savePrefs();
      Promise.resolve(lp.setCameraEnabled(!camOn)).catch(function (e) { say('Camera: ' + ((e && e.message) || e)); }).then(function () {
        paintControls(); layout(); syncRecorder();
        if (!camOn && S.prefs.camId) switchDevice('videoinput', S.prefs.camId, true).then(function () { syncRecorder(); });
      });
    }
    function toggleHand() {
      if (S.role !== 'student') return;
      S.handUp = !S.handUp;
      sendTeacher({ t: 'hand', up: S.handUp });
      paintControls();
    }
    // ⌨ Zoom's keys, inside the class window only.
    function onKey(e) {
      if (S.mode !== 'live' || !S.room) return;
      var a = e.target || document.activeElement;
      var typing = !!(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.tagName === 'BUTTON' || a.isContentEditable));
      var act = keyAction({ key: e.key, code: e.code, alt: e.altKey, ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey, typing: typing });
      if (!act) return;
      if (act === 'ptt') {
        e.preventDefault();
        if (e.repeat || !S.prefs.ptt || answerOnlyHere()) return;
        if (S.role === 'student' && !myPerm('mic')) { setMic(true); return; }
        if (!micOnNow() && !S.pttOn) { S.pttOn = true; setMic(true); setNet('🎤 Talking — let go of Space to mute', 'ok'); }
        return;
      }
      e.preventDefault();
      if (act === 'mute') toggleMic();
      else if (act === 'video') toggleCam();
      else if (act === 'hand') toggleHand();
      else if (act === 'chat') toggleChat();
    }
    function onKeyUp(e) {
      if (!S.pttOn) return;
      if (e.code === 'Space' || e.key === ' ') pttRelease();
    }
    function pttRelease() {
      if (!S.pttOn) return;
      S.pttOn = false;
      setNet('', '');
      setMic(false);
    }

    /* ---------- ⚙ the devices ---------- */
    function listDevices(kind) {
      var md = root.navigator && navigator.mediaDevices;
      if (!md || !md.enumerateDevices) return Promise.resolve([]);
      return Promise.resolve(md.enumerateDevices()).then(function (all) { return deviceRows(all, kind); }, function () { return []; });
    }
    function switchDevice(kind, id, quiet) {
      id = cleanDeviceId(id);
      if (!S.room || !id || typeof S.room.switchActiveDevice !== 'function') return Promise.resolve(false);
      return Promise.resolve(S.room.switchActiveDevice(kind, id)).then(function (ok) {
        if (ok === false && !quiet) say('That device could not be used. Choose another.');
        return ok !== false;
      }, function (e) {
        if (!quiet) say('That device could not be used: ' + ((e && e.message) || e));
        return false;
      });
    }
    /* ---------- 🎚 v1.267.0: ▾ choose the microphone / camera ----------
       A small arrow joined to Unmute and to Start video opens a menu of the
       devices this computer has. Picking one while muted (or with video off)
       only remembers it: LiveKit keeps the track muted and uses the new
       device on unmute. Picking one while on swaps the device under the
       SAME track, so the class keeps hearing / seeing the teacher and the
       mute and video state never change. */
    function devSplit(main, kind) {
      var mic = kind === 'audioinput';
      var wrap = el('span', 'vcDevSplit' + (mic ? ' vcMicSplit' : ' vcCamSplit'));
      var open = !!(S.devMenu && S.devMenu.kind === kind);
      var c = ctl('vcCore ' + (mic ? 'vcMicDev' : 'vcCamDev') + ' vcDevCaret', null,
        mic ? 'Choose the microphone (sound source)' : 'Choose the camera (video source)', open, function () {
          if (S.devMenu && S.devMenu.kind === kind) closeDevMenu(true);
          else openDevMenu(kind);
        });
      c.removeAttribute('aria-pressed');
      c.setAttribute('aria-haspopup', 'menu');
      c.setAttribute('aria-expanded', open ? 'true' : 'false');
      c.dataset.kind = kind;
      var arrow = el('span', 'vcDevArrow', '▾');
      arrow.setAttribute('aria-hidden', 'true');
      c.appendChild(arrow);
      wrap.appendChild(main);
      wrap.appendChild(c);
      return wrap;
    }
    function devCaretNode(kind) {
      return S.bar ? S.bar.querySelector('.vcDevCaret[data-kind="' + kind + '"]') : null;
    }
    function devOn(kind) {
      var lp = S.room && S.room.localParticipant;
      if (!lp) return false;
      return kind === 'audioinput' ? !!lp.isMicrophoneEnabled : !!lp.isCameraEnabled;
    }
    function activeDevice(kind) {
      var r = S.room;
      var id = '';
      try { id = r && typeof r.getActiveDevice === 'function' ? r.getActiveDevice(kind) : ''; } catch (e) {}
      return cleanDeviceId(id) || cleanDeviceId(S.prefs[kind === 'audioinput' ? 'micId' : 'camId']);
    }
    function rawDevices() {
      var md = root.navigator && navigator.mediaDevices;
      if (!md || typeof md.enumerateDevices !== 'function') return Promise.resolve(null);
      return Promise.resolve(md.enumerateDevices()).then(function (l) { return l || []; }, function () { return []; });
    }
    function closeDevMenu(refocus) {
      var m = S.devMenu;
      if (!m) return;
      S.devMenu = null;
      try { root.document.removeEventListener('pointerdown', m.outside, true); } catch (e) {}
      try { root.removeEventListener('resize', m.place); } catch (e) {}
      if (m.node && m.node.parentNode) m.node.parentNode.removeChild(m.node);
      var c = devCaretNode(m.kind);
      if (c) {
        c.setAttribute('aria-expanded', 'false');
        c.classList.remove('on');
        if (refocus) { try { c.focus({ preventScroll: true }); } catch (e) {} }
      }
    }
    function openDevMenu(kind) {
      if (!isTeacher()) return false;
      closeShareMenu(false);
      closeDevMenu(false);
      if (!S.room || S.mode !== 'live') { say('Start the live class first.'); return false; }
      var doc = root.document;
      if (!doc || !doc.body) return false;
      var node = el('div', 'vcShareMenu vcDevMenu');
      node.setAttribute('role', 'menu');
      node.dataset.kind = kind;
      var m = { node: node, kind: kind, seq: 0 };
      // Every key stays here: the worksheet's one-letter tools must not fire.
      ['keydown', 'keyup', 'keypress'].forEach(function (t) {
        node.addEventListener(t, function (e) {
          e.stopPropagation();
          if (t !== 'keydown') return;
          if (e.key === 'Escape' || e.key === 'Tab') { if (e.key === 'Escape') e.preventDefault(); closeDevMenu(e.key === 'Escape'); return; }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
            e.preventDefault();
            var list = Array.prototype.slice.call(node.querySelectorAll('.vcShareOpt:not([disabled])'));
            if (!list.length) return;
            var i = list.indexOf(doc.activeElement);
            var n = e.key === 'Home' ? list[0] : e.key === 'End' ? list[list.length - 1] : list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length];
            if (n) n.focus();
          }
        });
      });
      m.place = function () {
        var anchor = devCaretNode(kind);
        var a = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
        var r = node.getBoundingClientRect();
        var p = shareMenuPlace(a, root.innerWidth || 1024, root.innerHeight || 768, r.width || 320, r.height || 260);
        node.style.left = p.x + 'px'; node.style.top = p.y + 'px';
        node.style.maxHeight = p.h + 'px';
      };
      m.outside = function (e) {
        if (node.contains(e.target)) return;
        var c = devCaretNode(kind);
        if (c && c.contains(e.target)) return;   // its own ▾ closes it on click
        closeDevMenu(false);
      };
      S.devMenu = m;
      doc.body.appendChild(node);
      fillDevMenu(true);
      doc.addEventListener('pointerdown', m.outside, true);
      root.addEventListener('resize', m.place);
      var c0 = devCaretNode(kind);
      if (c0) { c0.setAttribute('aria-expanded', 'true'); c0.classList.add('on'); }
      return true;
    }
    // (Re)draws the open menu from the browser's list now. A plugged or
    // unplugged device, or names allowed, redraws it in place.
    function fillDevMenu(focusFirst) {
      var m = S.devMenu;
      if (!m) return Promise.resolve();
      var kind = m.kind, node = m.node, seq = ++m.seq;
      if (!node.firstChild) {
        node.appendChild(el('div', 'vcShareMenuNote vcDevLoading', 'Looking for devices…'));
        m.place();
      }
      return rawDevices().then(function (list) {
        if (S.devMenu !== m || m.seq !== seq) return;
        var keep = root.document.activeElement && node.contains(root.document.activeElement) ? root.document.activeElement.dataset.dev : null;
        clear(node);
        var on = devOn(kind);
        var plan = devMenuPlan(kind, list || [], activeDevice(kind), on);
        node.setAttribute('aria-label', plan.title);
        var head = el('div', 'vcShareMenuHead');
        head.appendChild(el('div', 'vcShareMenuTitle', plan.title));
        head.appendChild(action('vcShareMenuX', '✕', 'Close', function () { closeDevMenu(true); }));
        node.appendChild(head);
        var first = null, again = null;
        if (list === null) {
          node.appendChild(el('div', 'vcShareMenuNote', 'This browser cannot list its devices. Try Chrome or Edge.'));
        } else if (plan.empty) {
          node.appendChild(el('div', 'vcShareMenuNote vcDevNone', plan.emptyWords));
        }
        plan.rows.forEach(function (r) {
          var b = btn('vcShareOpt vcDevOpt' + (r.now ? ' now' : ''), null, r.now ? r.label + ' — in use now' : 'Use ' + r.label, function () {
            if (r.now) { closeDevMenu(true); return; }
            pickDevice(kind, r.id, r.label);
          });
          b.setAttribute('role', 'menuitemradio');
          b.setAttribute('aria-checked', r.now ? 'true' : 'false');
          b.dataset.dev = r.id;
          b.appendChild(el('span', 'vcShareOptIcon vcDevTick', r.now ? '✓' : ''));
          var words = el('span', 'vcShareOptWords');
          words.appendChild(el('span', 'vcShareOptWord', r.label));
          if (r.now) words.appendChild(el('span', 'vcShareOptSub', 'In use now'));
          b.appendChild(words);
          node.appendChild(b);
          if (!first) first = b;
          if (keep && keep === r.id) again = b;
        });
        if (plan.needAccess) {
          var ab = btn('vcShareOpt vcDevAccess', null, plan.accessSub, function () { askDeviceNames(kind); });
          ab.setAttribute('role', 'menuitem');
          ab.dataset.dev = '__access';
          ab.appendChild(controlArt('🔓', 'vcShareOptIcon'));
          var aw = el('span', 'vcShareOptWords');
          aw.appendChild(el('span', 'vcShareOptWord', plan.accessWords));
          aw.appendChild(el('span', 'vcShareOptSub', plan.accessSub));
          ab.appendChild(aw);
          node.appendChild(ab);
          if (!first) first = ab;
          if (keep === '__access') again = ab;
        }
        if (!plan.empty && list !== null) node.appendChild(el('div', 'vcShareMenuNote', plan.note));
        m.place();
        var f = again || (focusFirst ? (node.querySelector('.vcDevOpt.now') || first) : null);
        if (f) { try { f.focus({ preventScroll: true }); } catch (e) {} }
      });
    }
    // Chrome and Safari hide device names until this site may use the kind:
    // ask once (a light that goes off at once), then show the names.
    function askDeviceNames(kind) {
      var md = root.navigator && navigator.mediaDevices;
      var thing = kind === 'audioinput' ? 'microphone' : 'camera';
      if (!md || typeof md.getUserMedia !== 'function') { say('This browser cannot open the ' + thing + '.'); return Promise.resolve(); }
      return Promise.resolve(md.getUserMedia(kind === 'audioinput' ? { audio: true } : { video: true })).then(function (st) {
        try { st.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        return fillDevMenu(true);
      }, function (e) {
        say(deviceErrorWords(e, kind));
        return fillDevMenu(false);
      });
    }
    function pickDevice(kind, id, label) {
      closeDevMenu(true);
      id = cleanDeviceId(id);
      var mic = kind === 'audioinput', thing = mic ? 'microphone' : 'camera';
      var room = S.room, lp = room && room.localParticipant;
      if (!room || !lp || !id) return Promise.resolve(false);
      if (typeof room.switchActiveDevice !== 'function') { say('This class cannot change the ' + thing + ' here. Use ⋯ More → Settings.'); return Promise.resolve(false); }
      if (S.devBusy) { say('One moment — still changing the ' + (S.devBusy === 'audioinput' ? 'microphone' : 'camera') + '.'); return Promise.resolve(false); }
      var wasOn = devOn(kind);
      var before = activeDevice(kind);
      S.devBusy = kind;
      if (wasOn) setNet((mic ? '🎤 Changing the microphone…' : '📷 Changing the camera…'), 'warn');
      function done(ok) {
        S.devBusy = '';
        if (wasOn) setNet('', '');
        // The mute / video state the teacher had is the state they keep.
        var p = Promise.resolve();
        if (S.room === room && devOn(kind) !== wasOn) {
          p = Promise.resolve(mic ? lp.setMicrophoneEnabled(wasOn) : lp.setCameraEnabled(wasOn)).catch(function () {});
        }
        return p.then(function () {
          if (S.room === room) { syncRecorder(); paintControls(); layout(); }
          return ok;
        });
      }
      return Promise.resolve(room.switchActiveDevice(kind, id)).then(function (ok) {
        if (ok === false) {
          say('That ' + thing + ' did not start. ' + (wasOn ? 'Still using the one before.' : 'Choose another ' + thing + '.'));
          var back = before && before !== id && wasOn ? Promise.resolve(room.switchActiveDevice(kind, before)).catch(function () {}) : Promise.resolve();
          return back.then(function () { return done(false); });
        }
        S.prefs[mic ? 'micId' : 'camId'] = id; savePrefs();
        if (S.devGone) S.devGone[kind] = '';
        say((mic ? '🎤 ' : '📷 ') + oneLine(label, 60) + (wasOn ? (mic ? ' — the class hears this microphone now.' : ' — the class sees this camera now.')
          : (mic ? ' — used when you unmute. You are still muted.' : ' — used when you start video. Your video is still off.')));
        return done(true);
      }, function (e) {
        say(deviceErrorWords(e, kind) + (wasOn ? ' Still using the one before.' : ''));
        // LiveKit put its default back; bring the old device's track back too.
        var back = before && before !== id && wasOn ? Promise.resolve(room.switchActiveDevice(kind, before)).catch(function () {}) : Promise.resolve();
        return back.then(function () { return done(false); });
      });
    }
    // 🔌 A device plugged in or pulled out mid-lesson: redraw an open menu,
    // and say so when the one in use went away (LiveKit moves the
    // microphone to the next one by itself; a camera needs a nudge).
    function onDevicesChanged() {
      if (S.devMenu) fillDevMenu(false);
      if (!isTeacher() || !S.room) return;
      rawDevices().then(function (list) {
        if (!list || !S.room) return;
        ['audioinput', 'videoinput'].forEach(function (kind) {
          var rows = deviceRows(list.filter(function (d) { return d && d.kind === kind; }), kind);
          if (!rows.length) return;
          var cur = activeDevice(kind), pref = cleanDeviceId(S.prefs[kind === 'audioinput' ? 'micId' : 'camId']);
          var has = function (id) { return rows.some(function (r) { return r.id === id; }); };
          var thing = kind === 'audioinput' ? 'microphone' : 'camera';
          S.devGone = S.devGone || {};
          if (S.devGone[kind] && S.devGone[kind] === pref && has(pref) && pref !== cur && !S.devBusy) {
            // The teacher's chosen device was pulled out and is back: use it again.
            S.devGone[kind] = '';
            var lab = rows.filter(function (r) { return r.id === pref; })[0].label;
            switchDevice(kind, pref, true).then(function (ok) { if (ok) { say((kind === 'audioinput' ? '🎤 ' : '📷 ') + lab + ' is back — using it again.'); syncRecorder(); paintControls(); } });
          } else if (cur && cur !== 'default' && !has(cur) && !S.devBusy) {
            if (pref && pref === cur) S.devGone[kind] = pref;
            var next = rows.some(function (r) { return r.id === 'default'; }) ? 'default' : rows[0].id;
            var nl = rows.filter(function (r) { return r.id === next; })[0].label;
            switchDevice(kind, next, true).then(function (ok) {
              say(ok ? 'Your ' + thing + ' was unplugged — now using ' + nl + '. Press ▾ to choose another.' : 'Your ' + thing + ' was unplugged. Press ▾ beside it to choose another.');
              syncRecorder(); paintControls(); layout();
            });
          }
        });
      });
    }
    // The devices this child chose last time, once the call is up.
    function applySavedDevices() {
      if (S.prefs.spkId) switchDevice('audiooutput', S.prefs.spkId, true);
      if (S.prefs.camId) switchDevice('videoinput', S.prefs.camId, true);
      if (S.prefs.micId) switchDevice('audioinput', S.prefs.micId, true);
    }
    function speakerChoice() {
      var a = document.createElement('audio');
      return typeof a.setSinkId === 'function';
    }
    function openSettings() {
      S.setOpen = !S.setOpen;
      paintSettings();
    }
    function stopMeter() {
      if (S.meter) { cancelAnimationFrame(S.meter.raf); try { S.meter.src.disconnect(); } catch (e) {} try { S.meter.ctx.close(); } catch (e) {} S.meter = null; }
    }
    function startMeter(bar) {
      stopMeter();
      var lp = S.room && S.room.localParticipant;
      var Ctx = root.AudioContext || root.webkitAudioContext;
      var pub = null;
      try { pub = lp && S.LK ? lp.getTrackPublication(S.LK.Track.Source.Microphone) : null; } catch (e) {}
      var mst = pub && pub.track && pub.track.mediaStreamTrack;
      if (!Ctx || !mst || !micOnNow()) { bar.parentNode.classList.add('idle'); return; }
      try {
        var ctx = new Ctx(), src = ctx.createMediaStreamSource(new MediaStream([mst])), an = ctx.createAnalyser();
        an.fftSize = 512; src.connect(an);
        var buf = new Float32Array(an.fftSize);
        var m = { ctx: ctx, src: src, raf: 0 };
        (function tick() {
          an.getFloatTimeDomainData(buf);
          var lv = Math.min(1, rmsLevel(buf) * 4);
          bar.style.width = Math.round(lv * 100) + '%';
          m.raf = requestAnimationFrame(tick);
        })();
        S.meter = m;
      } catch (e) { bar.parentNode.classList.add('idle'); }
    }
    function paintSettings() {
      if (!S.setBox) return;
      S.setBox.hidden = !S.setOpen;
      stopMeter();
      if (!S.setOpen) return;
      clear(S.setBox);
      var head = el('div', 'vcChatHead');
      head.appendChild(el('b', null, 'Settings'));
      head.appendChild(el('span', 'vcBarGap'));
      head.appendChild(action('vcIcon', '✕', 'Close settings', function () { S.setOpen = false; paintSettings(); }));
      S.setBox.appendChild(head);
      var body = el('div', 'vcSetBody');
      S.setBox.appendChild(body);
      function devRow(kind, label, pref) {
        var lab = el('label', 'vcField');
        lab.appendChild(el('span', null, label));
        var sel = el('select', 'vcDevSel');
        sel.dataset.kind = kind;
        var op = el('option', null, 'Looking for devices…'); op.value = ''; sel.appendChild(op);
        lab.appendChild(sel);
        body.appendChild(lab);
        listDevices(kind).then(function (rows) {
          clear(sel);
          if (!rows.length) { var none = el('option', null, kind === 'audiooutput' ? 'This device’s speaker' : 'None found'); none.value = ''; sel.appendChild(none); sel.disabled = true; return; }
          var cur = S.prefs[pref] || (S.room && S.room.getActiveDevice ? S.room.getActiveDevice(kind) : '') || '';
          rows.forEach(function (r) { var o = el('option', null, r.label); o.value = r.id; sel.appendChild(o); });
          if (cur && rows.some(function (r) { return r.id === cur; })) sel.value = cur;
        });
        sel.addEventListener('change', function () {
          var id = sel.value;
          switchDevice(kind, id, false).then(function (ok) {
            if (!ok) return;
            S.prefs[pref] = cleanDeviceId(id); savePrefs();
            say((kind === 'videoinput' ? 'Camera' : kind === 'audioinput' ? 'Microphone' : 'Speaker') + ' changed.');
            if (kind === 'audioinput') setTimeout(function () { var b = S.setBox && S.setBox.querySelector('.vcMeterBar'); if (b) startMeter(b); }, 400);
          });
        });
        return sel;
      }
      if (!answerOnlyHere()) {
        devRow('videoinput', '📷 Camera', 'camId');
        devRow('audioinput', '🎤 Microphone', 'micId');
        var meter = el('div', 'vcMeter');
        var mbar = el('div', 'vcMeterBar');
        meter.appendChild(mbar);
        body.appendChild(meter);
        body.appendChild(el('p', 'vcMuted vcMeterNote', micOnNow() ? 'Speak: the bar moves when your microphone hears you.' : 'Your microphone is muted. Unmute it (🎤) to see the bar move.'));
        setTimeout(function () { startMeter(mbar); }, 0);
        if (speakerChoice()) devRow('audiooutput', '🔊 Speaker', 'spkId');
      }
      function check(label, on, title, change) {
        var lab = el('label', 'vcCheck');
        var box = el('input'); box.type = 'checkbox'; box.checked = !!on;
        box.addEventListener('change', function () { change(box.checked); });
        lab.appendChild(box);
        lab.appendChild(el('span', null, label));
        if (title) lab.title = title;
        body.appendChild(lab);
      }
      if (!answerOnlyHere()) {
        check('Mirror my video (only on my screen)', S.prefs.mirror, 'Your own picture shows like a mirror. Everyone else always sees you the right way round.', function (v) {
          S.prefs.mirror = v; savePrefs();
          var m = S.mediaEls[mediaKey('self', 'camera')];
          if (m && m.el) m.el.classList.toggle('mirror', v);
        });
        check('Hold Space to talk while muted', S.prefs.ptt, 'Like Zoom: hold the space bar to speak, let go to mute again.', function (v) { S.prefs.ptt = v; savePrefs(); });
      }
      if (S.role === 'student') {
        check('Turn on low data by itself when the wifi is weak', S.prefs.autoLow, '', function (v) { S.prefs.autoLow = v; savePrefs(); });
      }
      var keys = el('div', 'vcKeys');
      keys.appendChild(caption('b', null, '⌨ Keys (like Zoom)'));
      [['Alt + A', 'Mute / unmute'], ['Alt + V', 'Camera on / off'], ['Alt + Y', 'Raise / lower your hand'], ['Alt + H', 'Open / close the chat'], ['Hold Space', 'Talk while muted']].forEach(function (k) {
        if (S.role === 'teacher' && k[0] === 'Alt + Y') return;
        var r = el('div', 'vcKeyRow');
        r.appendChild(el('kbd', null, k[0]));
        r.appendChild(el('span', null, k[1]));
        keys.appendChild(r);
      });
      body.appendChild(keys);
    }

    /* ---------- 🗣 who is talking ---------- */
    function nameOf(identity) {
      if (identity === S.identity) return 'You';
      if (S.role === 'teacher' && S.session && S.session.people[identity]) return S.session.people[identity].name;
      var p = null;
      try { p = S.room && S.room.getParticipantByIdentity ? S.room.getParticipantByIdentity(identity) : null; } catch (e) {}
      if (roleOfIdentity(identity) === 'teacher') return (p && p.name && p.name !== 'Teacher') ? p.name : 'Your teacher';
      return (p && p.name) || 'A student';
    }
    function onSpeakers(ids) {
      S.talking = ids;
      speakerFollow();
      Object.keys(S.tiles).forEach(function (id) { S.tiles[id].el.classList.toggle('speaking', !!ids[id]); });
      if (S.role === 'student') {
        var tid = teacherIdentity();
        if (S.main) S.main.classList.toggle('speaking', !!(tid && ids[tid]));
        if (S.pip) S.pip.classList.toggle('speaking', !!(tid && ids[tid]));
      }
      if (S.self) S.self.classList.toggle('speaking', !!(S.identity && ids[S.identity]));
      if (S.talkLabel) {
        var names = Object.keys(ids).map(nameOf);
        S.talkLabel.textContent = talkingWords(names);
        S.talkLabel.hidden = !names.length;
      }
    }

    /* ================================================================
       THE TEACHER'S SIDE PANEL: Ask · Answers · People · Reports
       ================================================================ */
    var TABS = [
      { id: 'ask', icon: '❓', label: 'Ask' },
      { id: 'talk', icon: '🎙', label: 'Speech' },
      { id: 'answers', icon: '📝', label: 'Answers' },
      { id: 'people', icon: '👥', label: 'People' },
      { id: 'chat', icon: '💬', label: 'Messages' },
      { id: 'reports', icon: '🧾', label: 'Reports' },
      { id: 'zoom', icon: '📞', label: 'Zoom' }
    ];
    function typingInSide() {
      var a = document.activeElement;
      return !!(S.side && a && S.side.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT'));
    }
    // soft = "something changed elsewhere": the panel is redrawn only when
    // nobody is typing in it, so a question half-written is never wiped.
    function paintSide(soft) {
      if (!S.side || S.role !== 'teacher' || !S.session) return;
      if (soft && S.tab === 'people' && S.mode === 'live' && refreshPeopleSearch()) { paintTabs(); paintPreview(true); return; }
      if (soft && typingInSide()) {
        if (S.tab === 'answers' && S.sideBody && S.sideBody.refreshQuestions) S.sideBody.refreshQuestions();
        paintTabs(); paintPreview(true); return;
      }
      var keepScroll = S.sideBody ? S.sideBody.scrollTop : 0;
      var focusedTab = S.sideTabs && S.sideTabs.contains(document.activeElement);
      var focusedId = soft && S.sideBody && S.sideBody.contains(document.activeElement) && document.activeElement.id;
      if (S.tab === 'people' && S.sideBody) rememberPeopleFocus(S.sideBody);
      clear(S.side);
      S.sideTabs = el('div', 'vcTabs');
      S.sideTabs.setAttribute('role', 'tablist');
      S.sideTabs.setAttribute('aria-label', 'Lesson tools');
      S.sideTabs.addEventListener('keydown', function (e) {
        var tabs = Array.prototype.slice.call(S.sideTabs.children);
        var i = tabs.indexOf(e.target);
        if (i < 0 || !/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key)) return;
        e.preventDefault();
        var next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 :
          (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        tabs[next].click();
      });
      S.side.appendChild(S.sideTabs);
      S.sideBody = el('div', 'vcSideBody');
      S.side.appendChild(S.sideBody);
      var tab = S.mode === 'ended' && (S.tab === 'ask' || S.tab === 'people' || S.tab === 'zoom' || S.tab === 'chat') ? 'reports' : S.tab;
      S.tab = S.reviewId ? 'reports' : tab;
      S.sideBody.id = S.win.id + '-panel';
      S.sideBody.setAttribute('role', 'tabpanel');
      S.sideBody.setAttribute('aria-labelledby', S.win.id + '-tab-' + S.tab);
      S.sideBody.tabIndex = 0;
      paintTabs();
      tab = S.tab;
      if (tab === 'ask') paintAsk(S.sideBody);
      else if (tab === 'talk') paintTalk(S.sideBody);
      else if (tab === 'answers') paintAnswers(S.sideBody);
      else if (tab === 'people') paintPeople(S.sideBody);
      else if (tab === 'chat') paintChat(S.sideBody);
      else if (tab === 'zoom') paintZoom(S.sideBody);
      else paintReports(S.sideBody);
      if (soft) S.sideBody.scrollTop = keepScroll;
      if (focusedTab) focusTab();
      else if (focusedId) {
        var replacement = document.getElementById(focusedId);
        if (replacement && S.sideBody.contains(replacement)) replacement.focus({ preventScroll: true });
      }
      paintPreview(true);
    }
    function focusTab() {
      var current = S.sideTabs && S.sideTabs.querySelector('[aria-selected="true"]');
      if (current) current.focus({ preventScroll: true });
    }
    function paintTabs() {
      if (!S.sideTabs) return;
      var restore = S.sideTabs.contains(document.activeElement);
      clear(S.sideTabs);
      var s = S.session;
      var waitingNow = 0, unmarked = 0;
      var cur = currentQuestion();
      if (cur && cur.open) waitingNow = questionStats(s, cur, presentStudents()).waiting.length;
      s.questions.forEach(function (q) { if (!q.predict) unmarked += questionStats(s, q, []).unmarked; });
      var here = presentStudents().length;
      var hands = Object.keys(S.hands).length;
      TABS.forEach(function (t) {
        if (S.reviewId && t.id !== 'reports') return;
        if (S.mode === 'ended' && (t.id === 'ask' || t.id === 'people' || t.id === 'zoom' || t.id === 'chat')) return;
        var badge = '';
        var description = '';
        if (t.id === 'answers' && (waitingNow || unmarked)) {
          badge = String(waitingNow || unmarked);
          description = waitingNow ? waitingNow + ' still answering' : unmarked + ' unmarked';
        }
        if (t.id === 'people') {
          badge = String(here);
          description = here + ' in class' + (hands ? ', ' + hands + ' raised hands' : '');
        }
        if (t.id === 'zoom' && S.zoom) badge = '●';
        if (t.id === 'chat') { var cu = unreadAll(); if (cu) badge = String(cu); }
        if (t.id === 'talk' && S.talk && S.talk.on) badge = S.talk.status === 'paused' ? '⏸' : '●';
        var b = btn('vcTab' + (S.tab === t.id ? ' on' : ''), t.label, null, function () {
          S.tab = t.id;
          paintSide();
          focusTab();
          if (S.mode === 'live') paintControls();
        });
        b.insertBefore(controlArt(t.icon), b.firstChild);
        b.id = S.win.id + '-tab-' + t.id;
        b.tabIndex = S.tab === t.id ? 0 : -1;
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-controls', S.sideBody.id);
        b.setAttribute('aria-selected', S.tab === t.id ? 'true' : 'false');
        if (description) { b.title = description; b.setAttribute('aria-label', t.label + ', ' + description); }
        if (badge) {
          var mark = el('span', 'vcBadge', badge);
          if (waitingNow && t.id === 'answers') withIcon(mark, 'time');
          if (hands && t.id === 'people') {
            mark.textContent = hands + ' · ' + here;
            withIcon(mark, 'hand');
          }
          b.appendChild(mark);
        }
        S.sideTabs.appendChild(b);
      });
      if (restore) focusTab();
    }

    /* ================================================================
       🎙 SPEECH: the teacher's words, written out, and questions made from them (v1.222.0)
       ----------------------------------------------------------------
       Two ways to write out what the teacher says, chosen by talkEngineFor:
         • 'ai'  — Chung GPT writes it out. The teacher's CLASS microphone
                   (the track LiveKit already publishes, cloned — so an iPad
                   that allows one capture keeps it, and a Zoom-hybrid lesson
                   needs nothing new: the teacher's voice is in that track
                   whichever way the Zoom room is brought in) is recorded in
                   short pieces cut at the pauses (chunkStep), and each piece
                   with speech in it goes to env.transcribe. A piece with no
                   speech never leaves the computer.
         • 'web' — the browser's own recogniser (free; the default
                   microphone; Chrome, Edge and Safari).
       The words stay on the teacher's device and in the lesson's own record
       (session.talk) — never in the room, never on a student's device.
       Muting the class microphone pauses the transcript too.
       ================================================================ */
    function talkState() {
      if (!S.talk) S.talk = { on: false, engine: '', status: 'off', note: '', interim: '', seq: 0, pick: {}, busy: false, made: null, instr: '', level: 0, a: null, w: null, fails: 0 };
      return S.talk;
    }
    function talkSR() { return root.SpeechRecognition || root.webkitSpeechRecognition || null; }
    function talkCan() {
      var aiOk = isTeacher() && typeof env.transcribe === 'function' && (typeof env.canTranscribe !== 'function' || !!env.canTranscribe()) &&
        typeof root.MediaRecorder === 'function' && !!(root.AudioContext || root.webkitAudioContext);
      return { ai: !!aiOk, web: isTeacher() && !!talkSR() };
    }
    function talkLines() { return (S.session && Array.isArray(S.session.talk)) ? S.session.talk : []; }
    function talkMicTrack() {
      var lp = S.room && S.room.localParticipant;
      var Src = S.LK && S.LK.Track && S.LK.Track.Source;
      if (!lp || !Src || typeof lp.getTrackPublication !== 'function') return null;
      var pub = lp.getTrackPublication(Src.Microphone);
      var t = pub && pub.track && pub.track.mediaStreamTrack;
      return t && t.readyState !== 'ended' ? { track: t, muted: !!pub.isMuted || !lp.isMicrophoneEnabled } : null;
    }
    function talkMime() {
      var MR = root.MediaRecorder;
      if (!MR || typeof MR.isTypeSupported !== 'function') return '';
      var list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      for (var i = 0; i < list.length; i++) if (MR.isTypeSupported(list[i])) return list[i];
      return '';
    }
    function talkSay(status, note) {
      var t = talkState();
      t.status = status; t.note = note || '';
      paintTabs();
      talkPaintStatus();
      paintControls();
    }
    // The line arrives: into the lesson's record (deduped, in time order),
    // then onto the screen without redrawing anything being typed.
    function talkAddLine(seg) {
      if (!S.session) return;
      var before = talkLines().length;
      var next = talkAdd(talkLines(), seg);
      if (next.length === before && next[next.length - 1] === talkLines()[before - 1]) return;
      S.session = Object.assign({}, S.session, { talk: next });
      saveSoon();
      talkPaintLines();
    }
    function talkStart() {
      if (!isTeacher() || S.mode !== 'live') { say('Start the class first, then the transcript.'); return; }
      var t = talkState();
      if (t.on) return;
      var can = talkCan();
      var engine = talkEngineFor(S.prefs.talkEngine, can);
      if (!engine) {
        talkSay('off', 'This browser cannot write out speech here. Use Chrome or Edge on a computer, or add the ChatGPT key in ⚙ AI Engine.');
        return;
      }
      t.seq++;
      t.on = true; t.engine = engine; t.fails = 0; t.interim = '';
      if (engine === 'ai') talkStartAi(t.seq); else talkStartWeb(t.seq);
      paintSide(true);
    }
    // quiet: no repaint (the window is closing). hard: also abandon the
    // pieces still being written out (a change of person, the window closed).
    function talkStop(quiet, hard) {
      var t = S.talk;
      if (!t) return;
      t.seq++;
      t.on = false; t.interim = ''; t.level = 0;
      talkStopAi(hard);
      talkStopWeb();
      t.status = 'off';
      if (!quiet) { paintTabs(); paintSide(true); paintControls(); }
    }

    /* ---------- 'ai': pieces of the class microphone, written out by Chung GPT ---------- */
    function talkSourceStream() {
      var md = root.navigator && navigator.mediaDevices;
      var src = S.prefs.talkSource || 'class';
      if (src === 'class') {
        var m = talkMicTrack();
        if (m) return Promise.resolve({ stream: new MediaStream([m.track.clone()]), own: false, classId: m.track.id });
        if (!md || !md.getUserMedia) return Promise.reject(new Error('Turn your class microphone on (🎤), then try again.'));
        // The class microphone is not published (turned off before it ever
        // started): the default microphone, with the usual voice processing.
        return md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (s) { return { stream: s, own: true, classId: '' }; });
      }
      if (!md || !md.getUserMedia) return Promise.reject(new Error('This browser cannot open another microphone.'));
      return md.getUserMedia({ audio: { deviceId: { exact: src }, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
        .then(function (s) { return { stream: s, own: true, classId: '' }; });
    }
    function talkStartAi(seq) {
      var t = talkState();
      talkSay('starting', 'Opening your microphone…');
      talkSourceStream().then(function (got) {
        if (t.seq !== seq || !t.on) { got.stream.getTracks().forEach(function (x) { try { x.stop(); } catch (e) {} }); return; }
        var Ctx = root.AudioContext || root.webkitAudioContext;
        var ctx = new Ctx();
        var node = ctx.createMediaStreamSource(got.stream);
        var an = ctx.createAnalyser();
        an.fftSize = 1024;
        node.connect(an);
        if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(function () {});
        var a = { seq: seq, stream: got.stream, own: got.own, classId: got.classId, ctx: ctx, an: an, buf: new Float32Array(an.fftSize),
          rec: null, chunk: null, queue: [], inflight: 0, ctl: typeof AbortController === 'function' ? new AbortController() : null, timer: 0 };
        t.a = a;
        talkRecBegin(a);
        a.timer = setInterval(function () { talkTick(a); }, TALK.tickMs);
        talkSay('on', '');
      }).catch(function (e) {
        if (t.seq !== seq) return;
        t.on = false;
        var msg = (e && e.message) || String(e);
        if (/permission|notallowed|denied/i.test((e && e.name || '') + msg)) msg = 'The microphone was not allowed. Allow it in the address bar, then try again.';
        // No usable microphone for Chung GPT: the browser's own recogniser
        // is the next best thing when there is one.
        if (talkCan().web && S.prefs.talkEngine !== 'ai') {
          t.on = true; t.engine = 'web';
          say('🎙 ' + msg + ' Using the browser’s own speech recognition instead.');
          talkStartWeb(seq);
          return;
        }
        talkSay('off', msg);
      });
    }
    function talkRecBegin(a) {
      var mime = talkMime();
      var rec;
      try { rec = new MediaRecorder(a.stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined); }
      catch (e) { try { rec = new MediaRecorder(a.stream); } catch (x) { talkFail(a, x); return; } }
      var parts = [];
      var piece = { parts: parts, chunk: chunkStart(now()), type: rec.mimeType || mime || 'audio/webm' };
      rec.ondataavailable = function (e) { if (e.data && e.data.size) parts.push(e.data); };
      rec.onstop = function () {
        if (!piece.keep) return;
        var blob = new Blob(parts, { type: piece.type });
        if (blob.size < 800) return;
        a.queue.push({ blob: blob, type: piece.type, t: piece.chunk.start, e: piece.end || now() });
        talkPump(a);
      };
      try { rec.start(); } catch (e) { talkFail(a, e); return; }
      a.rec = rec; a.piece = piece;
    }
    function talkTick(a) {
      var t = S.talk;
      if (!t || t.a !== a || !t.on) return;
      var level = 0;
      try { a.an.getFloatTimeDomainData(a.buf); level = rmsLevel(a.buf); } catch (e) {}
      // 🔇 The class microphone is muted: the transcript waits too.
      var m = (S.prefs.talkSource || 'class') === 'class' && !a.own ? talkMicTrack() : null;
      var muted = !!(m && m.muted);
      if ((S.prefs.talkSource || 'class') === 'class' && !a.own && !m) muted = true;
      if (muted) level = 0;
      if (muted !== (t.status === 'paused')) talkSay(muted ? 'paused' : 'on', muted ? 'Your class microphone is muted, so the transcript is waiting.' : '');
      t.level = level;
      if (S.talkBar) S.talkBar.style.width = Math.round(Math.min(1, level * 6) * 100) + '%';
      var p = a.piece;
      if (!p || !a.rec) return;
      var step = chunkStep(p.chunk, level, now());
      p.chunk = step.state;
      if (!step.cut) return;
      // Cut here: this piece ends, the next one starts at once.
      p.keep = step.keep; p.end = now();
      var old = a.rec;
      a.rec = null; a.piece = null;
      try { old.stop(); } catch (e) {}
      // The class microphone was replaced (another device chosen, or it
      // restarted): the next piece follows the new one.
      if (m && a.classId && m.track.id !== a.classId) {
        try { a.stream.getTracks().forEach(function (x) { x.stop(); }); } catch (e) {}
        a.stream = new MediaStream([m.track.clone()]); a.classId = m.track.id;
        try { a.ctx.createMediaStreamSource(a.stream).connect(a.an); } catch (e) {}
      }
      talkRecBegin(a);
    }
    function talkPump(a) {
      var t = S.talk;
      while (a.queue.length && a.inflight < TALK.inFlight) {
        var job = a.queue.shift();
        a.inflight++;
        talkSend(a, job);
      }
      if (t && t.a === a) talkPaintStatus();
    }
    function talkSend(a, job) {
      var t = talkState();
      var epoch = S.session && S.session.epoch;
      var prompt = talkLines().slice(-6).map(function (s) { return s.x; }).join(' ').slice(-300);
      Promise.resolve(env.transcribe({ blob: job.blob, type: job.type, prompt: prompt, signal: a.ctl ? a.ctl.signal : undefined })).then(function (res) {
        if (!S.session || S.session.epoch !== epoch || !isTeacher()) return;
        var text = typeof res === 'string' ? res : res && res.text;
        t.fails = 0;
        talkAddLine({ id: 's' + job.t.toString(36), t: job.t, e: job.e, x: text, src: 'ai' });
      }, function (e) {
        if (a.ctl && a.ctl.signal && a.ctl.signal.aborted) return;
        t.fails++;
        if (t.fails >= TALK.failMax && t.a === a && t.on) talkFail(a, e);
        else if (t.a === a) talkSay(t.status, 'A piece could not be written out: ' + ((e && e.message) || e));
      }).then(function () {
        a.inflight = Math.max(0, a.inflight - 1);
        talkPump(a);
      });
    }
    function talkFail(a, e) {
      var t = talkState();
      if (t.a !== a) return;
      var msg = (e && e.message) || String(e);
      talkStopAi(false);
      if (talkCan().web && S.prefs.talkEngine !== 'ai') {
        t.engine = 'web';
        say('🎙 ' + aiName() + ' could not write out your speech (' + msg + '). Using the browser’s own speech recognition instead.');
        talkStartWeb(t.seq);
        return;
      }
      t.on = false;
      talkSay('off', aiName() + ' could not write out your speech: ' + msg);
      paintSide(true);
    }
    function talkStopAi(hard) {
      var t = S.talk;
      var a = t && t.a;
      if (!a) return;
      t.a = null;
      clearInterval(a.timer);
      // The piece being recorded is still sent (the teacher said it),
      // unless everything is being abandoned.
      if (a.piece && !hard) { a.piece.keep = a.piece.chunk.voiceMs >= TALK.minVoiceMs; a.piece.end = now(); }
      try { if (a.rec && a.rec.state !== 'inactive') a.rec.stop(); } catch (e) {}
      a.rec = null;
      if (hard) { a.queue = []; try { if (a.ctl) a.ctl.abort(); } catch (e) {} }
      setTimeout(function () {
        try { a.stream.getTracks().forEach(function (x) { x.stop(); }); } catch (e) {}
        try { a.ctx.close(); } catch (e) {}
      }, 300);
    }

    /* ---------- 'web': the browser's own recogniser ---------- */
    function talkStartWeb(seq) {
      var t = talkState();
      var SR = talkSR();
      if (!SR) { t.on = false; talkSay('off', 'This browser has no speech recognition. Use Chrome or Edge.'); return; }
      var w = { seq: seq, rec: null, lang: 'en-SG', restarts: [], segStart: 0, alive: true };
      t.w = w;
      var begin = function () {
        if (!w.alive || t.w !== w || !t.on) return;
        var r;
        try { r = new SR(); } catch (e) { talkSay('off', 'Speech recognition could not start: ' + ((e && e.message) || e)); t.on = false; return; }
        r.continuous = true; r.interimResults = true; r.maxAlternatives = 1; r.lang = w.lang;
        r.onresult = function (ev) {
          if (t.w !== w) return;
          var interim = '';
          for (var i = ev.resultIndex; i < ev.results.length; i++) {
            var res = ev.results[i];
            var said = res && res[0] ? res[0].transcript : '';
            if (!w.segStart) w.segStart = now();
            if (res.isFinal) {
              var muted = (talkMicTrack() || { muted: false }).muted;
              if (!muted) talkAddLine({ id: 'w' + w.segStart.toString(36), t: w.segStart, e: now(), x: said, src: 'web' });
              w.segStart = 0;
            } else interim += said;
          }
          t.interim = oneLine(interim, TALK.segChars);
          talkPaintInterim();
        };
        r.onerror = function (ev) {
          var code = ev && ev.error || '';
          if (code === 'language-not-supported' && w.lang !== 'en-GB') { w.lang = 'en-GB'; return; }
          if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
            w.alive = false; t.on = false;
            talkSay('off', code === 'audio-capture' ? 'No microphone could be opened for speech recognition.' : 'Speech recognition was not allowed. Allow the microphone in the address bar, then try again.');
            paintSide(true);
          }
        };
        r.onend = function () {
          if (!w.alive || t.w !== w || !t.on) return;
          // Chrome ends a session by itself after a silence: start again,
          // but never in a tight loop.
          var n = now();
          w.restarts = w.restarts.filter(function (x) { return n - x < 60000; });
          w.restarts.push(n);
          if (w.restarts.length > 40) { w.alive = false; t.on = false; talkSay('off', 'Speech recognition keeps stopping. Press 🎙 Start to try again.'); paintSide(true); return; }
          setTimeout(begin, w.restarts.length > 5 ? 1500 : 250);
        };
        try { r.start(); w.rec = r; talkSay('on', ''); } catch (e) { setTimeout(begin, 1000); }
      };
      begin();
    }
    function talkStopWeb() {
      var t = S.talk;
      var w = t && t.w;
      if (!w) return;
      t.w = null;
      w.alive = false;
      try { if (w.rec) w.rec.stop(); } catch (e) {}
    }

    /* ---------- ✨ a question from what was said, or from a typed instruction ---------- */
    function talkMake() {
      var t = talkState();
      if (!isTeacher() || S.mode !== 'live' || t.busy) return;
      if (typeof env.makeQuestion !== 'function') { say(aiName() + ' is not ready here.'); return; }
      var typedOnly = S.prefs.talkUse === 'typed';
      var picked = Object.keys(t.pick).filter(function (k) { return t.pick[k]; }).length;
      var win = typedOnly ? { text: '', lines: 0 } : talkWindow(talkLines(), { ids: picked ? t.pick : null, minutes: S.prefs.talkSpan, now: now() });
      var ask = makeAsk({
        want: S.prefs.makeWant, instruction: t.instr, talk: win.text,
        asked: S.session.questions.slice(-6).map(function (q) { return q.text; })
      });
      if (!ask) {
        say(typedOnly ? 'Type what the question should be about first.' : 'Nothing has been written out from the last ' + (S.prefs.talkSpan || TALK.span) + ' minutes yet — talk a little, pick some lines, or type what to ask.');
        return;
      }
      var epoch = S.session.epoch;
      var to = S.compose ? S.compose.to : 'all', pick = S.compose ? Object.assign({}, S.compose.pick) : {};
      t.busy = true;
      t.made = null;
      paintSide(true);
      Promise.resolve(env.makeQuestion(ask)).then(function (raw) {
        if (!isTeacher() || S.mode !== 'live' || !S.session || S.session.epoch !== epoch) return;
        var got = madeQuestion(raw, ask);
        if (!got) throw new Error(ask.want === 'mcq' ? aiName() + ' could not make a multiple-choice question from that. Try “Best fit”, or say more.' : aiName() + ' could not make a question from that. Say a little more, or type what to ask.');
        var c = Object.assign(blankCompose(got.kind), got, { img: '', to: to, pick: pick, ai: true });
        if (got.kind === 'mcq') while (c.options.length < 2) c.options.push('');
        t.pick = {};
        t.instr = '';
        if (S.prefs.aiReview) {
          S.compose = c;
          S.tab = 'ask';
          t.made = { text: c.text, review: true, predict: !!c.predict };
          say('✨ ' + (c.predict ? 'A prediction is ready' : KIND_LABEL[c.kind] + ' is ready') + '. Check it, then press 📤 Push.');
          return;
        }
        var before = S.session.questions.length;
        sendQuestion(c, false);
        if (S.session.questions.length > before) {
          var q = S.session.questions[S.session.questions.length - 1];
          t.made = { id: q.id, n: q.n, text: q.text, predict: !!q.predict };
          say('✨ Sent Q' + q.n + (q.predict ? ' as a 🔮 prediction' : ' as ' + KIND_LABEL[q.kind]) + '.' + (got.note ? ' (' + got.note + ')' : ''));
        }
      }).catch(function (e) {
        say('✨ ' + ((e && e.message) || e));
      }).then(function () {
        t.busy = false;
        paintSide(true);
      });
    }
    function talkCopy() {
      var lines = talkLines();
      if (!lines.length) { say('Nothing has been written out yet.'); return; }
      copyText(lines.map(function (s) { return talkClock(s.t) + '  ' + s.x; }).join('\n'));
    }

    /* ---------- 🎙 the Speech tab ---------- */
    function talkSources() {
      var md = root.navigator && navigator.mediaDevices;
      if (!md || !md.enumerateDevices) return Promise.resolve([]);
      return md.enumerateDevices().then(function (list) {
        return (list || []).filter(function (d) { return d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'; })
          .map(function (d, i) { return { id: d.deviceId, label: d.label || ('Microphone ' + (i + 1)) }; });
      }, function () { return []; });
    }
    function talkStatusText() {
      var t = talkState();
      if (t.status === 'starting') return '⏳ Starting…';
      if (t.status === 'paused') return '⏸ Waiting — your class microphone is muted';
      if (t.on) {
        var a = t.a;
        var busy = a ? a.inflight + a.queue.length : 0;
        return '🔴 Listening · ' + (t.engine === 'ai' ? aiName() + ' writes it out' + (busy ? ' (' + busy + ' piece' + (busy === 1 ? '' : 's') + ' on the way)' : '') : 'the browser writes it out');
      }
      return '⚪ Not listening';
    }
    function talkPaintStatus() {
      var t = talkState();
      if (S.talkStatus) S.talkStatus.textContent = talkStatusText();
      if (S.talkNote) { S.talkNote.textContent = t.note || ''; S.talkNote.hidden = !t.note; }
    }
    function talkPaintInterim() {
      var t = talkState();
      if (!S.talkInterim) return;
      S.talkInterim.textContent = t.interim ? t.interim + '…' : '';
      S.talkInterim.hidden = !t.interim;
    }
    function talkPaintLines() {
      var box = S.talkList;
      if (!box || !box.isConnected) return;
      var atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
      var t = talkState();
      clear(box);
      var lines = talkLines();
      if (!lines.length) {
        box.appendChild(el('p', 'vcMuted vcTalkEmpty', t.on ? 'Listening… what you say appears here, a sentence or two at a time.' : 'Press 🎙 Start and what you say appears here, a sentence or two at a time. Only you see it.'));
      }
      lines.forEach(function (s) {
        var row = btn('vcTalkLine' + (t.pick[s.id] ? ' on' : ''), '', 'Tap to use this line for the next question', function () {
          if (t.pick[s.id]) delete t.pick[s.id]; else t.pick[s.id] = true;
          row.classList.toggle('on', !!t.pick[s.id]);
          row.setAttribute('aria-pressed', t.pick[s.id] ? 'true' : 'false');
          talkPaintPick();
        });
        row.setAttribute('aria-pressed', t.pick[s.id] ? 'true' : 'false');
        row.appendChild(el('span', 'vcTalkAt', talkClock(s.t)));
        row.appendChild(el('span', 'vcTalkText', s.x));
        box.appendChild(row);
      });
      S.talkInterim = el('p', 'vcTalkInterim', '');
      box.appendChild(S.talkInterim);
      talkPaintInterim();
      if (atEnd || !S.talkScrolled) { box.scrollTop = box.scrollHeight; S.talkScrolled = true; }
      talkPaintPick();
      paintTabs();
    }
    function talkPaintPick() {
      var t = talkState();
      if (!S.talkPickNote) return;
      var n = Object.keys(t.pick).filter(function (k) { return t.pick[k]; }).length;
      clear(S.talkPickNote);
      if (n) {
        S.talkPickNote.appendChild(el('span', null, '✓ ' + n + ' line' + (n === 1 ? '' : 's') + ' picked — the question is made from ' + (n === 1 ? 'it' : 'them') + '.'));
        S.talkPickNote.appendChild(btn('vcChip', 'Clear', 'Unpick every line', function () { t.pick = {}; talkPaintLines(); }));
      } else if (S.prefs.talkUse !== 'typed') {
        S.talkPickNote.appendChild(el('span', 'vcMuted', 'Tap lines to pick them, or the last ' + (S.prefs.talkSpan || TALK.span) + ' minute' + ((S.prefs.talkSpan || TALK.span) === 1 ? '' : 's') + ' are used.'));
      }
      S.talkPickNote.hidden = S.prefs.talkUse === 'typed' && !n;
    }
    function paintTalk(box) {
      var t = talkState();
      var live = S.mode === 'live';
      box.appendChild(caption('h4', 'vcTalkH', '🎙 What I said'));
      if (live) box.appendChild(el('p', 'vcMuted', 'Your words are written out as you teach (only you see them). Make a question from them — or from a sentence you type — and it goes straight to the class.'));

      if (live) {
        var card = el('div', 'vcCard vcTalkCard');
        var top = el('div', 'vcTalkTop');
        S.talkStatus = el('span', 'vcTalkStatus', '');
        top.appendChild(S.talkStatus);
        if (t.on) top.appendChild(action('vcDanger vcTalkStop', '⏹ Stop', 'Stop writing out what you say', function () { talkStop(false); }));
        else top.appendChild(action('vcPrimary vcTalkStart', '🎙 Start the transcript', 'Write out what you say as you teach', talkStart));
        card.appendChild(top);
        if (t.on && t.engine === 'ai') {
          var meter = el('div', 'vcZoomMeter vcTalkMeter');
          S.talkBar = el('div', 'vcZoomLevel');
          meter.appendChild(S.talkBar);
          card.appendChild(meter);
        } else S.talkBar = null;
        S.talkNote = el('p', 'vcMsg vcTalkNote', '');
        card.appendChild(S.talkNote);
        // How it is written out, and from which microphone.
        var can = talkCan();
        var setRow = el('div', 'vcTalkSet');
        var eng = el('select', 'vcSelect');
        eng.setAttribute('aria-label', 'Who writes out your speech');
        [['auto', 'Automatic'], ['ai', aiName() + ' (sharpest)' + (can.ai ? '' : ' — needs the ChatGPT key')], ['web', 'This browser (free)' + (can.web ? '' : ' — not in this browser')]].forEach(function (o) {
          var opt = new Option(o[1], o[0]); eng.appendChild(opt);
        });
        eng.value = S.prefs.talkEngine || 'auto';
        eng.disabled = t.on;
        eng.addEventListener('change', function () { S.prefs.talkEngine = eng.value; savePrefs(); paintSide(true); });
        var engLab = el('label', 'vcField vcTalkField');
        engLab.appendChild(el('span', null, 'Written out by'));
        engLab.appendChild(eng);
        setRow.appendChild(engLab);
        var useAi = talkEngineFor(S.prefs.talkEngine, can) === 'ai';
        if (useAi) {
          var src = el('select', 'vcSelect');
          src.setAttribute('aria-label', 'Which microphone is written out');
          src.appendChild(new Option('My class microphone', 'class'));
          src.value = 'class';
          src.disabled = t.on;
          talkSources().then(function (list) {
            list.forEach(function (d) { src.appendChild(new Option(d.label, d.id)); });
            src.value = S.prefs.talkSource && list.some(function (d) { return d.id === S.prefs.talkSource; }) ? S.prefs.talkSource : 'class';
          });
          src.addEventListener('change', function () { S.prefs.talkSource = src.value; savePrefs(); });
          var srcLab = el('label', 'vcField vcTalkField');
          srcLab.appendChild(el('span', null, 'From'));
          srcLab.appendChild(src);
          setRow.appendChild(srcLab);
        }
        card.appendChild(setRow);
        card.appendChild(el('p', 'vcHint', useAi
          ? 'Pieces with speech in them go to ' + aiName() + ' at each pause; silence never leaves this computer. With Zoom, keep teaching into this microphone — the Zoom room’s own sound is not written out.'
          : 'The browser listens to your default microphone. For the sharpest words, add the ChatGPT key in ⚙ AI Engine.'));
        box.appendChild(card);
      } else { S.talkStatus = null; S.talkNote = null; S.talkBar = null; }

      // The transcript.
      var listCard = el('div', 'vcTalkListCard');
      S.talkList = el('div', 'vcTalkList');
      S.talkList.setAttribute('aria-live', 'polite');
      S.talkList.setAttribute('aria-label', 'What you said');
      S.talkScrolled = false;
      listCard.appendChild(S.talkList);
      var listFoot = el('div', 'vcRow vcTalkFoot');
      S.talkPickNote = el('div', 'vcTalkPick');
      listFoot.appendChild(S.talkPickNote);
      listFoot.appendChild(el('span', 'vcBarGap'));
      listFoot.appendChild(action('vcChip', '⧉ Copy', 'Copy the whole transcript', talkCopy));
      listCard.appendChild(listFoot);
      box.appendChild(listCard);

      // ✨ Make a question.
      if (live) {
        var mk = el('div', 'vcCard vcTalkMake');
        mk.appendChild(caption('h4', 'vcTalkH', '✨ Make a question'));
        var useSeg = el('div', 'vcSeg vcTalkUse');
        TALK.spans.forEach(function (m) {
          var on = S.prefs.talkUse !== 'typed' && (S.prefs.talkSpan || TALK.span) === m;
          var b = btn('vcSegBtn' + (on ? ' on' : ''), 'Last ' + m + ' min', 'Make it from what you said in the last ' + m + ' minute' + (m === 1 ? '' : 's'), function () {
            S.prefs.talkUse = 'talk'; S.prefs.talkSpan = m; savePrefs(); paintSide(true);
          });
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
          useSeg.appendChild(b);
        });
        var typedB = btn('vcSegBtn' + (S.prefs.talkUse === 'typed' ? ' on' : ''), '⌨ Only what I type', 'Make it from your instruction alone', function () {
          S.prefs.talkUse = 'typed'; savePrefs(); paintSide(true);
        });
        typedB.setAttribute('aria-pressed', S.prefs.talkUse === 'typed' ? 'true' : 'false');
        useSeg.appendChild(typedB);
        mk.appendChild(useSeg);
        var iLab = el('label', 'vcField');
        iLab.appendChild(el('span', null, S.prefs.talkUse === 'typed' ? 'What should the question ask?' : 'What should it ask? (optional — leave empty and ' + aiName() + ' picks from what you said)'));
        var ins = el('textarea', 'vcTalkInstr');
        ins.rows = 2;
        ins.maxLength = 600;
        ins.placeholder = 'e.g. Ask them to predict whether the parts of a plant do the same job or different jobs.';
        ins.value = t.instr;
        ins.addEventListener('input', function () { t.instr = ins.value; });
        ins.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); talkMake(); } });
        iLab.appendChild(ins);
        mk.appendChild(iLab);
        var wants = el('div', 'vcTalkWants');
        MAKE_WANTS.forEach(function (w) {
          var on = (S.prefs.makeWant || 'any') === w;
          var b = btn('vcChip' + (on ? ' on' : ''), MAKE_LABEL[w], w === 'predict' ? 'The class predicts and says how sure they are; you ask again after teaching to see who changed their mind' : null, function () {
            S.prefs.makeWant = w; savePrefs();
            Array.prototype.forEach.call(wants.children, function (c) { c.classList.remove('on'); c.setAttribute('aria-pressed', 'false'); });
            b.classList.add('on'); b.setAttribute('aria-pressed', 'true');
          });
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
          wants.appendChild(b);
        });
        mk.appendChild(wants);
        var review = el('label', 'vcCheck');
        var rBox = el('input'); rBox.type = 'checkbox'; rBox.checked = !!S.prefs.aiReview;
        rBox.addEventListener('change', function () { S.prefs.aiReview = rBox.checked; savePrefs(); paintSide(true); });
        review.appendChild(rBox); review.appendChild(el('span', null, 'Let me check it before it goes out'));
        mk.appendChild(review);
        var go = btn('vcPrimary vcTalkGo', t.busy ? '✨ ' + aiName() + ' is writing the question…' : (S.prefs.aiReview ? '✨ Make the question' : '✨ Make it and push it'),
          'Ctrl+Enter in the box does the same', talkMake);
        go.disabled = t.busy;
        mk.appendChild(go);
        if (t.made) {
          var made = el('div', 'vcTalkMade');
          if (t.made.review) made.appendChild(caption('span', null, '✨ Ready in Ask · ' + (t.made.text || 'the question')));
          else {
            made.appendChild(caption('span', null, '📤 Sent Q' + t.made.n + (t.made.predict ? ' (prediction)' : '') + ': ' + (t.made.text || '(picture)')));
            made.appendChild(action('vcChip', '📝 See answers', null, function () { S.focusQ = t.made.id; S.tab = 'answers'; paintSide(); }));
          }
          mk.appendChild(made);
        }
        box.appendChild(mk);
      }
      talkPaintStatus();
      talkPaintLines();
    }

    /* ---------- ❓ Ask: build a question and push it ---------- */
    function blankCompose(kind) {
      return { kind: kind || 'mcq', text: '', options: ['', '', '', ''], answer: -1, accepted: '', model: '', photo: true, img: '', imgHidden: false, to: 'all', pick: {}, gapPick: {}, hideModel: false, keyFrom: '', regen: false, final: [],
        predict: false, again: '', from: '' };
    }
    /* ---------- ✨ AI send: drag over a question, Chung GPT reads and pushes it ----------
       The teacher drags a box round a question on the worksheet (the glue's
       env.cropQuestion: the 📸 Snip layer, painted from the page itself, so
       the window over it does not matter). env.readQuestion sends that
       picture to the AI with the answer key for the page when one is loaded,
       and gets DATA back — the kind (MCQ / fill in the blank / open-ended),
       the words, the options, the answer. questionFromAi is the one door to
       the composer's shape, and sendQuestion → cleanQuestion still guards the
       push: the answer stays on the teacher's device as for any question.
       With "check it first" on it lands in the composer instead. */
    function aiSendReady() { return typeof env.cropQuestion === 'function' && typeof env.readQuestion === 'function'; }
    function aiSendStart(opts) {
      var quick = !!(opts && opts.quick);
      if (!isTeacher() || S.mode !== 'live' || S.aiSend || !aiSendReady()) return null;
      var epoch = S.session && S.session.epoch;
      var to = S.compose ? S.compose.to : 'all', pick = S.compose ? Object.assign({}, S.compose.pick) : {};
      // 🎯 v1.232.0: the type and the instruction are taken at the PRESS, so a
      // change made while Chung GPT is still reading applies to the next send.
      var type = aiSendTypeClean(S.prefs.aiSendType), note = aiSendNoteClean(S.prefs.aiSendNote);
      // 📸 v1.241.0: and whether the class sees the screenshot.
      var shot = S.prefs.aiSendShot !== false;
      S.aiSend = 'crop';
      S.aiSendType = type;
      paintSide(true);
      tellAsk();
      var still = function () { return isTeacher() && S.mode === 'live' && S.session && S.session.epoch === epoch; };
      return Promise.resolve().then(function () { return env.cropQuestion(); }).then(function (img) {
        if (!still()) return null;
        // 📸 v1.268.0: Esc, a tap with no box, or a box over no page.
        if (!img) { if (quick) say(QUICK_ASK_WORDS.cancelled); return null; }
        if (!validImage(img)) throw new Error('That part of the page is too big to send — drag a smaller box.');
        S.aiSend = 'read';
        S.aiSendImg = img;
        paintSide(true);
        tellAsk();
        return Promise.resolve(env.readQuestion(aiSendAsk(img, type, note, shot))).then(function (raw) {
          if (!still()) return null;
          var got = designedQuestion(raw, type);
          if (!got) {
            throw new Error(type === 'auto'
              ? aiName() + ' could not find a question in that box. Drag round the whole question, or type it.'
              : aiName() + ' could not design a ' + AI_SEND_WORDS[type] + ' question from that box. Drag round more of the question, change the instruction, or try another type.');
          }
          // ✂ v1.251.0: with the screenshot on, the class gets the words (and
          // any table, typed) plus ONLY the figures Chung GPT boxed — never the
          // printed question a second time. figureMode says which.
          var found = shot ? figureBoxes(raw) : null;
          var how = shot ? figureMode(found, got) : 'kept';
          return (how === 'figures' ? cropFigures(img, found.boxes) : Promise.resolve('')).then(function (figs) {
            if (!still()) return null;
            if (how === 'figures' && !figs) how = 'shot';
            // 📸 v1.241.0: the screenshot goes out with the question unless the
            // teacher switched it off; then it stays on this device (it still
            // helps Chung GPT mark) and the words carry the question.
            // ✂ v1.251.0: 'words' keeps it on this device the same way.
            var c = Object.assign(blankCompose(got.kind), got, { img: how === 'figures' ? figs : img, imgHidden: how === 'kept' || how === 'words', to: to, pick: pick, ai: true, photo: true });
            // 🔑 v1.258.0: a question Chung GPT wrote (not the printed one) is
            // marked against the key it made for it, never the worksheet's.
            c.regen = regenOf(raw, type, note);
            c.final = c.regen && c.kind === 'open' ? (got.final && got.final.length ? got.final.slice() : finalOf(raw)) : [];
            if (!shot && !oneLine(c.text, 10) && c.kind !== 'cloze') {
              throw new Error(aiName() + ' did not write the question out in words, and the class will not see the screenshot. Try again, or let the class see it.');
            }
            if (got.kind === 'mcq') while (c.options.length < 2) c.options.push('');
            if (got.kind === 'cloze') c.gapPick = Object.assign({}, got.gapPick || {});
            var label = type === 'auto' ? KIND_LABEL[c.kind] : AI_SEND_LABEL[type].replace(/^\S+\s/, '');
            if (aiSendWaits(type, S.prefs.aiReview)) {
              S.compose = c;
              S.tab = 'ask';
              if (c.kind === 'cloze') {
                var lit = Object.keys(c.gapPick).length;
                say('🔤 ' + aiName() + ' wrote the answer. Tap the keywords to blank out' + (lit ? ' (it lit ' + lit + ' word' + (lit === 1 ? '' : 's') + ' to start you off)' : '') + ', then press 📤 Push.');
              } else {
                say('✨ ' + (type === 'auto' ? 'Read as ' : 'Designed as ') + label + '. Check it, then press 📤 Push.');
              }
              return null;
            }
            sendQuestion(c, false);
            var key = sentKeyWords(c);
            key = key ? ' ' + key : '';
            var n = how === 'figures' ? found.boxes.length : 0;
            say('✨ Sent as ' + label + (how === 'kept' ? ', without the screenshot'
              : how === 'figures' ? ', typed out with just its ' + (n === 1 ? 'picture' : n + ' pictures')
              : how === 'words' ? ', typed out (no picture needed)' : '') + '.' + key + (got.note ? ' (' + got.note + ')' : ''));
            return null;
          });
        });
      }).catch(function (e) {
        say((quick ? '📸 Ask: ' : '✨ AI send: ') + ((e && e.message) || e));
      }).then(function () {
        S.aiSend = '';
        S.aiSendImg = '';
        S.aiSendType = '';
        paintSide(true);
        tellAsk();
      });
    }
    /* 📸 v1.268.0 — the worksheet's 📸 Ask button (the glue's #quickAskBtn).
       ONE press = the ✨ AI send above with whatever the teacher last set in
       the Ask tab, so nothing is set up twice. quickAsk answers why it did
       not start ('' when it did); the glue toasts the words for 'no-class'
       and the rest are said here. A second press while a box is being drawn
       is 'busy' and changes nothing (a double-click never cancels the first). */
    function quickAskCtx() {
      // Before a class opens S.role is not set yet; the account is still the
      // teacher's, so the button stays theirs (aiSendStart asks isTeacher()).
      var teacher = role() === 'teacher' && (S.mode === 'closed' || S.role === 'teacher');
      return { teacher: teacher, live: S.mode === 'live', busy: S.aiSend || '', ready: aiSendReady() };
    }
    function quickAsk() {
      var why = quickAskWhy(quickAskCtx());
      // 'busy' is left to the page (a double-click must not toast); the page
      // says 'no-class' itself and opens nothing behind the teacher's back.
      if (why === 'unready') say(QUICK_ASK_WORDS[why]);
      if (why) return why;
      aiSendStart({ quick: true });
      return '';
    }
    function quickAskState() {
      return quickAskView(quickAskCtx(), S.prefs, aiName());
    }
    // The page's button follows every change of class or ask (like tellShare).
    function tellAsk() {
      if (typeof env.askChanged !== 'function') return;
      try { env.askChanged(quickAskState()); } catch (e) {}
    }
    function paintAiSend(card) {
      if (!aiSendReady()) return;
      /* 🧹 v1.241.0: the panel reads top to bottom in the order a teacher
         decides — what to make (the instruction, big and first), what type,
         does the class see the screenshot — then ONE button. The settings
         that are set once a term fold into ⚙ Settings, with a one-line
         summary so they are known without opening them. */
      var row = el('div', 'vcAiSend');
      var type = aiSendTypeClean(S.prefs.aiSendType);
      var busyType = S.aiSendType || type;
      var shot = S.prefs.aiSendShot !== false;
      var note = aiSendNoteClean(S.prefs.aiSendNote);
      row.appendChild(withIcon(el('h4', 'vcAiHead', 'Make a question from the worksheet'), 'document'));

      // 🎯 The instruction: the first thing in the panel, never a small "optional" box.
      var noteBox = el('div', 'vcAiNote' + (note ? ' has' : ''));
      var noteLab = el('label', 'vcAiNoteLabel');
      noteLab.appendChild(el('span', 'vcAiNoteTitle', 'Tell ' + aiName() + ' what to make'));
      noteLab.appendChild(el('span', 'vcAiNoteSub', 'It follows this for every question until you clear it.'));
      var ta = el('textarea', 'vcAiNoteInput');
      ta.rows = 3;
      ta.maxLength = AI_SEND_NOTE_MAX;
      ta.placeholder = type === 'auto' ? 'e.g. accept answers without units · do not give the answer away'
        : 'e.g. focus on the variable kept the same · make it harder · use the words from the diagram';
      ta.value = S.prefs.aiSendNote || '';
      ta.disabled = !!S.aiSend;
      ta.setAttribute('aria-label', 'Your instruction for ' + aiName());
      noteLab.appendChild(ta);
      noteBox.appendChild(noteLab);
      var presets = el('div', 'vcAiPresets');
      presets.setAttribute('aria-label', 'Add a common instruction');
      var presetBtns = [];
      function syncPresets() {
        presetBtns.forEach(function (pb) {
          var on = aiSendNoteHas(S.prefs.aiSendNote, pb.p.text);
          pb.b.classList.toggle('on', on);
          pb.b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      }
      AI_SEND_PRESETS.forEach(function (pr) {
        var b = action('vcChip vcAiPreset', pr.label, '“' + pr.text + '” — tap to add it to the instruction, tap again to take it out', function () {
          if (S.aiSend) return;
          var cur = aiSendNoteClean(ta.value);
          var next = aiSendNoteHas(cur, pr.text) ? aiSendNoteDrop(cur, pr.text) : aiSendNoteAdd(cur, pr.text);
          if (next === cur && !aiSendNoteHas(cur, pr.text)) { say('The instruction is full. Shorten it first.'); return; }
          S.prefs.aiSendNote = next; savePrefs();
          ta.value = next;
          noteBox.classList.toggle('has', !!next);
          syncPresets();
        });
        b.setAttribute('data-preset', pr.id);
        b.disabled = !!S.aiSend;
        presetBtns.push({ b: b, p: pr });
        presets.appendChild(b);
      });
      noteBox.appendChild(presets);
      var clr = action('vcChip vcAiNoteClear', '✕ Clear', 'Clear the instruction', function () {
        S.prefs.aiSendNote = ''; savePrefs(); paintSide(true);
      });
      clr.hidden = !note;
      presets.appendChild(clr);
      ta.addEventListener('input', function () {
        S.prefs.aiSendNote = aiSendNoteClean(ta.value); savePrefs();
        noteBox.classList.toggle('has', !!S.prefs.aiSendNote);
        clr.hidden = !S.prefs.aiSendNote;
        syncPresets();
      });
      syncPresets();
      row.appendChild(noteBox);

      // What the screenshot becomes.
      var typeRow = el('div', 'vcAiTypeRow');
      typeRow.appendChild(el('span', 'vcAiRowLabel', 'Question type'));
      var types = el('div', 'vcAiTypes');
      types.setAttribute('role', 'radiogroup');
      types.setAttribute('aria-label', 'What the screenshot becomes');
      AI_SEND_TYPES.forEach(function (t) {
        var b = action('vcAiType' + (t === type ? ' on' : ''), AI_SEND_LABEL[t], AI_SEND_TIP[t].replace('Chung GPT', aiName()), function () {
          if (S.aiSend) return;
          S.prefs.aiSendType = t; savePrefs(); paintSide(true);
        });
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', t === type ? 'true' : 'false');
        b.setAttribute('data-ai-type', t);
        b.disabled = !!S.aiSend;
        types.appendChild(b);
      });
      typeRow.appendChild(types);
      row.appendChild(typeRow);

      // 📸 v1.241.0: does the class see the screenshot? Off when it shows the answer.
      var shotRow = el('div', 'vcAiShot' + (shot ? ' on' : ' off'));
      var sw = btn('vcSwitch vcAiShotBtn' + (shot ? ' on' : ''), '', shot
        ? 'The class sees the screenshot with the question. Turn this off when the screenshot shows the answer.'
        : 'The class gets the question in words only. Turn this on to send the screenshot too.', function () {
        if (S.aiSend) return;
        S.prefs.aiSendShot = !shot; savePrefs(); paintSide(true);
      });
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', shot ? 'true' : 'false');
      sw.disabled = !!S.aiSend;
      sw.appendChild(el('span', 'vcSwitchKnob'));
      shotRow.appendChild(sw);
      var shotWords = el('div', 'vcAiShotWords');
      shotWords.appendChild(el('b', null, shot ? '📸 Students see the screenshot' : '🙈 Screenshot kept from students'));
      shotWords.appendChild(el('span', 'vcAiShotHint', shot
        ? 'Turn off when it shows the answer.'
        : aiName() + ' writes the question out in words. The screenshot stays with you and still helps mark.'));
      shotRow.appendChild(shotWords);
      shotRow.addEventListener('click', function (e) { if (e.target !== sw && !sw.contains(e.target)) sw.click(); });
      row.appendChild(shotRow);

      var label = S.aiSend === 'crop' ? '⬚ Drag a box round the question on the worksheet…'
        : S.aiSend === 'read' ? (busyType === 'auto' ? '✨ ' + aiName() + ' is reading the question…' : '✨ ' + aiName() + ' is designing a ' + AI_SEND_WORDS[busyType] + ' question…')
        : type === 'auto' ? '✨ AI send' : '✨ AI send · ' + AI_SEND_WORDS[type];
      var go = btn('vcPrimary vcAiSendBtn', label, (type === 'auto'
        ? 'Drag a box round a question on the worksheet: ' + aiName() + ' reads it, works out whether it is multiple choice, fill in the blank or open-ended, and pushes it to the class'
        : 'Drag a box round part of the worksheet: ' + aiName() + ' designs a ' + AI_SEND_WORDS[type] + ' question from it and pushes it to the class')
        + (shot ? ' with the screenshot' : ' in words only (the screenshot stays with you)'), aiSendStart);
      go.disabled = !!S.aiSend || S.mode !== 'live';
      row.appendChild(go);
      var extras = [];
      if (!shot) extras.push('🙈 no screenshot');
      if (note) extras.push('🎯 your instruction');
      if (S.compose && S.compose.to === 'some') extras.push('👥 only your chosen students');
      row.appendChild(el('p', 'vcAiTypeHint', (type === 'auto'
        ? 'Reads the question as printed.'
        : type === 'cloze' ? aiName() + ' writes the answer; you tap the keywords that become blanks, then push.'
        : aiName() + ' designs a ' + AI_SEND_WORDS[type] + ' question from what you drag round.')
        + (extras.length ? ' With ' + extras.join(', ') + '.' : '')));
      if (S.aiSend === 'read' && S.aiSendImg) {
        var th = el('img', 'vcThumb vcAiSendShot'); th.src = S.aiSendImg; th.alt = 'The question being read';
        row.appendChild(th);
      }

      // ⚙ Set once, seldom changed: folded, with what they are set to on the fold.
      var opts = el('details', 'vcAiOpts');
      opts.open = !!S.aiOptsOpen;
      var sum = el('summary', 'vcAiOptsSum');
      sum.appendChild(caption('span', 'vcAiOptsTitle', '⚙ Settings'));
      sum.appendChild(el('span', 'vcAiOptsNow', aiSendSummary(S.prefs, aiName())));
      sum.addEventListener('click', function () { S.aiOptsOpen = !opts.open; });
      opts.appendChild(sum);
      var review = el('label', 'vcCheck');
      var rBox = el('input'); rBox.type = 'checkbox'; rBox.checked = !!S.prefs.aiReview;
      rBox.addEventListener('change', function () { S.prefs.aiReview = rBox.checked; savePrefs(); paintSide(true); });
      review.appendChild(rBox); review.appendChild(el('span', null, 'Let me check it before it goes out'));
      opts.appendChild(review);
      if (typeof env.aiMark === 'function') {
        var pm = el('label', 'vcCheck');
        var pBox = el('input'); pBox.type = 'checkbox'; pBox.checked = S.prefs.aiMark !== false;
        pBox.addEventListener('change', function () { S.prefs.aiMark = pBox.checked; savePrefs(); paintSide(true); });
        pm.appendChild(pBox); pm.appendChild(el('span', null, aiName() + ' marks written answers' + (S.prefs.autoCount !== false ? '' : ' (you confirm)')));
        opts.appendChild(pm);
      }
      // ✨ v1.228.0: the marks count by themselves (the teacher can still change any).
      var ac = el('label', 'vcCheck vcAutoCountPref');
      var aBox = el('input'); aBox.type = 'checkbox'; aBox.checked = S.prefs.autoCount !== false;
      aBox.addEventListener('change', function () { S.prefs.autoCount = aBox.checked; savePrefs(); if (aBox.checked) autoCount(null); paintSide(true); });
      ac.appendChild(aBox); ac.appendChild(el('span', null, 'Marks count by themselves — no confirming (tap ✓ ◐ ✗ to change one)'));
      opts.appendChild(ac);
      // 🔒 v1.228.0: how long a sent answer may be changed.
      var lockRow = el('label', 'vcCheck vcLockPref');
      lockRow.appendChild(caption('span', null, '🔒 After sending, students may change their answer for'));
      var lockSel = el('select', 'vcLockSel');
      lockSel.setAttribute('aria-label', 'How long students may change a sent answer');
      LOCK_CHOICES.forEach(function (n) {
        var o = el('option', null, n ? n + ' seconds' : 'as long as it is open');
        o.value = String(n);
        if (cleanLockSecs(S.prefs.lockSecs) === n) o.selected = true;
        lockSel.appendChild(o);
      });
      lockSel.addEventListener('change', function () { S.prefs.lockSecs = cleanLockSecs(lockSel.value); savePrefs(); say(S.prefs.lockSecs ? '🔒 New questions lock ' + S.prefs.lockSecs + ' seconds after each answer is sent.' : 'New questions can be changed until you close them.'); paintSide(true); });
      lockRow.appendChild(lockSel);
      opts.appendChild(lockRow);
      row.appendChild(opts);
      card.appendChild(row);
    }
    // 🧹 v1.241.0: is there anything in the composer worth keeping it open for?
    function composeHasContent(c) {
      if (!c) return false;
      if (oneLine(c.text, 5) || c.img || c.ai || c.again || c.keyFrom || oneLine(c.model, 5) || oneLine(c.accepted, 5)) return true;
      return (c.options || []).some(function (o) { return !!oneLine(o, 5) && !/^[A-D]$/.test(oneLine(o, 5)); });
    }
    function saveQuestionButton(q) {
      var saved = (S.session.savedQuestions || []).includes(q.id);
      var button = action('vcChip vcBookmark', saved ? '★ Saved' : '☆ Save question', 'Keep this question for a future class', async function () {
        if (!isTeacher() || S.demo || !questionById(q.id)) return;
        button.disabled = true;
        var epoch = S.session.epoch;
        var old = S.session.savedQuestions || [];
        S.session.savedQuestions = saved ? old.filter(function (id) { return id !== q.id; }) : old.concat([q.id]);
        S.savedList = null;
        var ok = await saveNow();
        if (!S.session || S.session.epoch !== epoch) return;
        if (!ok) S.session.savedQuestions = old;
        if (button.isConnected) button.replaceWith(saveQuestionButton(q));
        if (ok) say(saved ? 'Removed from Saved questions.' : 'Saved. Find it under Ask → Saved questions.');
      });
      button.setAttribute('aria-pressed', String(saved));
      return button;
    }
    async function repeatQuestion(epoch, question, who, button) {
      var current = S.session.epoch;
      button.disabled = true;
      try {
        var q = cleanQuestion(question);
        if (!q) throw new Error('The saved question is incomplete.');
        var image = q.img && (epoch === current && S.images[q.img.ref] || await env.loadPhoto(epoch, q.img.ref));
        if (S.mode !== 'live' || !isTeacher() || !S.session || S.session.epoch !== current || S.demo) return;
        if (q.img && !validImage(image)) throw new Error('This picture could not be loaded. Try again.');
        // sendQuestion issues a fresh ID, a new timer and an empty answer set.
        var c = Object.assign(learnQuestion(q), { from: 'book', img: image, imgHidden: q.imgHidden,
          keyFrom: q.hidden, predict: q.predict, ai: q.ai, design: q.design, regen: q.regen, final: q.final || [], to: who ? 'some' : 'all', pick: {} });
        if (who) who.forEach(function (id) { c.pick[id] = true; });
        sendQuestion(c, false);
      } catch (err) { say(err.message); }
      finally { button.disabled = false; }
    }
    // The library is a view of the teacher's saved originals. Search only
    // what the question shows, never its key, previous recipients or answers.
    function savedMatches(entry, terms, kind, lesson) {
      var q = entry.q;
      if (lesson && lesson !== String(entry.lesson.epoch)) return false;
      if (kind === 'picture' && !studentImageRef(q)) return false;
      if (kind === 'prediction' && !q.predict) return false;
      if (KINDS.includes(kind) && q.kind !== kind) return false;
      return terms.every(function (term) {
        return /^q\d+$/.test(term) ? Number(term.slice(1)) === Number(q.n) : entry.words.includes(term);
      });
    }

    function paintSavedQuestions(card) {
      if (S.demo || !isTeacher() || !S.session || typeof env.pastLessons !== 'function') return;
      // paintSide runs on live updates. Reuse the controls, loaded pictures
      // and the pending send button for this lesson only.
      var epoch = S.session.epoch, recipients = S.savedRecipients;
      var browser = S.savedBrowser;
      if (browser && browser.epoch === epoch && browser.recipients === recipients) {
        card.appendChild(browser.wrap);
        browser.update();
        return;
      }

      var wrap = el('details', 'vcArchive vcSavedQuestions');
      wrap.open = !!S.savedOpen;
      var heading = el('summary');
      heading.appendChild(icon('save'));
      heading.appendChild(el('span', null, 'Saved questions'));
      var total = el('span', 'vcLibraryTotal');
      heading.appendChild(total);
      heading.appendChild(icon('down'));
      wrap.appendChild(heading);
      var tools = el('div', 'vcLibraryTools');
      tools.setAttribute('role', 'search');
      tools.setAttribute('aria-label', 'Saved questions');
      var search = el('input', 'vcLibrarySearch');
      search.type = 'search';
      search.placeholder = 'Search questions';
      search.title = 'Try a word, lesson name or question number such as Q3';
      search.autocomplete = 'off';
      search.setAttribute('aria-label', 'Search saved questions by words, lesson or Q number');
      var field = el('label', 'vcLibraryField');
      field.appendChild(icon('search')); field.appendChild(search);
      tools.appendChild(field);
      var filters = el('div', 'vcLibraryFilters');
      var lesson = el('select'), kind = el('select');
      lesson.setAttribute('aria-label', 'Filter by lesson');
      kind.setAttribute('aria-label', 'Filter by question type');
      kind.appendChild(new Option('All types', ''));
      KINDS.forEach(function (k) { kind.appendChild(new Option(KIND_LABEL[k], k)); });
      kind.appendChild(new Option('With a picture', 'picture'));
      kind.appendChild(new Option('Predictions', 'prediction'));
      filters.appendChild(lesson); filters.appendChild(kind);
      tools.appendChild(filters);
      wrap.appendChild(tools);
      var info = el('div', 'vcLibraryInfo');
      var status = el('span', 'vcMuted');
      status.setAttribute('role', 'status');
      var reset = btn('vcLibraryReset', 'Clear filters', null, function () {
        search.value = lesson.value = kind.value = '';
        filter(); search.focus();
      });
      info.appendChild(status); info.appendChild(reset);
      wrap.appendChild(info);
      var list = el('div', 'vcArchiveList');
      wrap.appendChild(list);
      var pageSize = 10, source = null, entries = [], matches = [], shown = 0, failed = false;
      var foot = el('div', 'vcLibraryFoot');
      var more = btn('vcLibraryMore', '', null, function () {
        var first = shown;
        appendPage();
        if (shown > first) matches[first].item.focus();
      });
      foot.appendChild(more);
      foot.appendChild(btn('', 'Back to search', null, function () { search.focus(); }));
      wrap.appendChild(foot);
      search.addEventListener('input', filter);
      lesson.addEventListener('change', filter);
      kind.addEventListener('change', filter);
      function current() {
        return S.savedBrowser === browser && S.savedRecipients === recipients && S.session && S.session.epoch === epoch &&
          S.mode === 'live' && isTeacher() && !S.demo;
      }
      function rosterSnapshot() {
        var ids = presentStudents();
        return { ids: ids, stamp: JSON.stringify(ids.map(function (id) { return [id, nameOf(id)]; })) };
      }

      function makeItem(entry) {
        var q = entry.q, key = entry.lesson.epoch + '-' + q.id;
        var item = entry.item = el('div', 'vcQuestionRecord');
        item.tabIndex = -1;
        item.appendChild(el('b', 'vcLibraryMeta', 'Q' + q.n + ' · ' + KIND_LABEL[q.kind] + (q.predict ? ' · Prediction' : '')));
        item.appendChild(el('p', 'vcRecordText', entry.prompt));
        var ref = studentImageRef(q);
        if (ref) {
          var pic = el('img', 'vcRecordPic');
          pic.alt = 'Question picture';
          var zoom = btn('vcLibraryZoom', '', 'Enlarge picture for Q' + q.n, function () {
            openBigPhoto(pic.src);
            var close = S.bigPhoto && S.bigPhoto.querySelector('.vcPhotoX');
            if (close) close.focus();
          });
          zoom.disabled = true;
          zoom.appendChild(pic); item.appendChild(zoom);
          env.loadPhoto(entry.lesson.epoch, ref).then(function (d) {
            if (!current()) return;
            if (validImage(d)) { pic.src = d; zoom.disabled = false; }
            else pic.alt = 'Picture unavailable';
          }, function () { pic.alt = 'Picture unavailable'; });
        }
        var controls = el('div', 'vcRow');
        var recipient = el('select', 'vcRecipient');
        recipient.setAttribute('aria-label', 'Who should answer Q' + q.n + ' from ' + entry.title);
        recipient.addEventListener('change', function () { recipients[key] = recipient.value; sync(); });
        // Refresh the class list after typing, even if a soft repaint was
        // deferred. A departed child must never become an Everyone send.
        recipient.addEventListener('focus', function () { sync(); });
        var pending = false, roster = '';
        var sendBtn = btn('vcPrimary', 'Ask again', 'Send as a new question', async function () {
          if (!current() || !wrap.open || !sendBtn.isConnected || pending || source !== S.savedList) return;
          var who = recipients[key] || '';
          if (recipient.value !== who || (who && !presentStudents().includes(who))) {
            sync(); say('Choose a student who is here or select Everyone.'); return;
          }
          pending = true;
          try { await repeatQuestion(entry.lesson.epoch, q, who ? [who] : null, sendBtn); }
          finally { pending = false; if (current()) sync(); }
        });
        controls.appendChild(recipient); controls.appendChild(sendBtn);
        item.appendChild(controls);

        function sync(people) {
          if (!current()) return;
          people = people || rosterSnapshot();
          var present = people.ids, selected = recipients[key] || '';
          var offline = selected && !present.includes(selected);
          var stamp = (offline ? selected : '') + people.stamp;
          if (stamp !== roster) {
            roster = stamp;
            clear(recipient);
            recipient.appendChild(new Option('Everyone', ''));
            present.forEach(function (id) { recipient.appendChild(new Option(nameOf(id), id)); });
            if (offline) {
              var absent = new Option(nameOf(selected) + ' (left)', selected);
              absent.disabled = true;
              recipient.appendChild(absent);
            }
            recipient.value = selected;
          }
          sendBtn.disabled = !!(pending || offline);
          sendBtn.setAttribute('aria-label', 'Ask again, Q' + q.n + ' from ' + entry.title + ' for ' + (selected ? nameOf(selected) : 'everyone'));
        }
        entry.sync = sync;
      }

      function filter() {
        if (!current()) return;
        var terms = search.value.toLowerCase().split(/\s+/).filter(Boolean);
        matches = entries.filter(function (entry) { return savedMatches(entry, terms, kind.value, lesson.value); });
        shown = 0;
        clear(list);
        reset.hidden = !(terms.length || kind.value || lesson.value);
        appendPage();
      }
      function appendPage() {
        if (!current()) return;
        var previous = shown ? matches[shown - 1].lesson : null;
        var end = Math.min(shown + pageSize, matches.length), people = rosterSnapshot();
        while (shown < end) {
          var entry = matches[shown++];
          if (entry.lesson !== previous) list.appendChild(el('h4', 'vcLibraryLesson', entry.title));
          previous = entry.lesson;
          if (!entry.item) makeItem(entry);
          entry.sync(people);
          list.appendChild(entry.item);
        }
        var remaining = matches.length - shown;
        foot.hidden = matches.length < pageSize;
        more.hidden = !remaining;
        more.textContent = 'Show ' + Math.min(remaining, pageSize) + ' more';
        status.textContent = !entries.length ? 'Choose Save question in Answers or Reports to keep a question here.'
          : !matches.length ? 'No matching questions.'
          : (remaining ? shown + ' of ' : '') + matches.length + (matches.length === 1 ? ' question' : ' questions');
      }

      function update() {
        if (!wrap.open || !current() || S.loadingSaved || failed) return;
        if (source && source === S.savedList) {
          var people = rosterSnapshot();
          for (var i = 0; i < shown; i++) matches[i].sync(people);
          return;
        }
        if (!S.savedList) {
          S.loadingSaved = true;
          tools.hidden = foot.hidden = reset.hidden = true;
          clear(list);
          total.textContent = '';
          status.textContent = 'Loading saved questions…';
          var bookmarks = JSON.stringify(S.session.savedQuestions);
          env.pastLessons(0, true).then(function (result) {
            if (!current()) return;
            S.loadingSaved = false;
            // Saving or removing a question while this read was in flight
            // invalidates it, even if the user switched tabs in between.
            if (bookmarks === JSON.stringify(S.session.savedQuestions)) S.savedList = result.lessons;
            update();
          }, function () {
            if (!current()) return;
            S.loadingSaved = false;
            failed = true;
            status.textContent = 'Couldn’t load saved questions.';
            list.appendChild(btn('', 'Try again', null, function () { failed = false; update(); }));
          });
          return;
        }
        source = S.savedList;
        entries = [];
        var previous = lesson.value;
        clear(lesson);
        lesson.appendChild(new Option('All lessons', ''));
        source.forEach(function (group) {
          if (!group.saved.length) return;
          var title = lessonName(group);
          lesson.appendChild(new Option(title, String(group.epoch)));
          if (previous === String(group.epoch)) lesson.value = previous;
          group.saved.forEach(function (q) {
            var prompt = feedbackPrompt(q);
            entries.push({ lesson: group, title: title, q: q, prompt: prompt, words: (title + ' ' + prompt).toLowerCase() });
          });
        });
        total.textContent = String(entries.length);
        tools.hidden = !entries.length;
        filter();
      }
      S.savedBrowser = browser = { epoch: epoch, recipients: recipients, wrap: wrap, update: update };
      wrap.addEventListener('toggle', function () {
        if (!wrap.isConnected || !current()) return;
        S.savedOpen = wrap.open;
        if (wrap.open) failed = false;
        update();
      });
      card.appendChild(wrap);
      update();
    }
    function paintAsk(box) {
      var c = S.compose || (S.compose = blankCompose(S.prefs.lastKind));
      var card = el('div', 'vcAsk');
      paintAiSend(card);
      paintSavedQuestions(card);
      // 🎙 From what was just said (v1.222.0).
      if (typeof env.makeQuestion === 'function') {
        var fromTalk = el('div', 'vcTalkLink');
        var tk = S.talk && S.talk.on;
        fromTalk.appendChild(action('vcTalkLinkBtn', tk ? '🎙 Make a question from what I just said' : '🎙 Transcript & questions from my speech',
          'Your words written out as you teach, and a question made from them (or from a sentence you type)', function () { S.tab = 'talk'; paintSide(); }));
        card.appendChild(fromTalk);
      }
      paintHidden(card);

      // Quick questions: one tap, for "everyone look at the board".
      var quick = el('div', 'vcQuick');
      quick.appendChild(el('span', 'vcMuted', 'One tap'));
      quick.appendChild(btn('vcChip', 'A B C D', 'Push a multiple-choice question with options A to D', function () {
        sendQuestion({ kind: 'mcq', text: c.text || 'Which one? Look at the question on the screen.', options: ['A', 'B', 'C', 'D'], answer: -1, img: c.img, imgHidden: c.imgHidden, to: c.to, pick: c.pick });
      }));
      quick.appendChild(btn('vcChip', 'True / False', 'Push a true-or-false question', function () {
        sendQuestion({ kind: 'mcq', text: c.text || 'True or false?', options: ['True', 'False'], answer: -1, img: c.img, imgHidden: c.imgHidden, to: c.to, pick: c.pick });
      }));
      quick.appendChild(btn('vcChip', 'Show working', 'Ask everyone for a photo of their working', function () {
        sendQuestion({ kind: 'open', text: c.text || 'Show me your working. Add a photo of your page.', photo: true, img: c.img, imgHidden: c.imgHidden, to: c.to, pick: c.pick });
      }));
      card.appendChild(quick);

      /* 🧹 v1.241.0: writing a question by hand folds away. It opens by
         itself when it holds something (✨ "check it first", a question
         loaded from the hidden answers or the children's records, 🔁 ask
         again) and stays as the teacher leaves it otherwise. */
      var own = el('details', 'vcOwn');
      own.open = !!S.ownOpen || composeHasContent(c);
      var ownSum = el('summary', 'vcOwnSum');
      ownSum.appendChild(el('span', 'vcOwnTitle', 'Write my own question'));
      ownSum.appendChild(el('span', 'vcOwnSub', composeHasContent(c) ? 'a question is waiting here' : 'type it, add a picture, choose who it goes to'));
      ownSum.addEventListener('click', function () { S.ownOpen = !own.open; });
      own.appendChild(ownSum);
      var form = el('div', 'vcOwnBody');
      own.appendChild(form);
      card.appendChild(own);

      // The kind.
      var kinds = el('div', 'vcSeg');
      KINDS.forEach(function (k) {
        kinds.appendChild(btn('vcSegBtn' + (c.kind === k ? ' on' : ''), KIND_LABEL[k], null, function () {
          c.kind = k; S.prefs.lastKind = k; savePrefs(); paintSide();
        }));
      });
      form.appendChild(kinds);

      // The question.
      var qLab = el('label', 'vcField');
      qLab.appendChild(el('span', null, c.kind === 'blank' ? 'Question (use ___ for the blank)' : c.kind === 'cloze' ? 'Question (shown above the sentence with the gaps)' : 'Question'));
      var ta = el('textarea', 'vcQText');
      ta.rows = 3;
      ta.placeholder = c.kind === 'mcq' ? 'e.g. Which of these is a conductor of electricity?'
        : c.kind === 'blank' ? 'e.g. Water boils at ___ °C.' : 'e.g. Explain why the ice melted faster on the metal tray.';
      ta.value = c.text;
      ta.addEventListener('input', function () { c.text = ta.value; syncSend(); });
      qLab.appendChild(ta);
      form.appendChild(qLab);

      // A picture: what is on the worksheet now, or a file.
      var pic = el('div', 'vcPicRow');
      if (c.img) {
        var th = el('img', 'vcThumb' + (c.imgHidden ? ' vcThumbPrivate' : '')); th.src = c.img; th.alt = c.imgHidden ? 'The picture (only you see it)' : 'The picture that goes with the question';
        th.addEventListener('click', function () { openBigPhoto(c.img); });
        pic.appendChild(th);
        pic.appendChild(action('vcIcon', '✕', 'Take the picture off', function () { c.img = ''; c.imgHidden = false; paintSide(); }));
        // 📸 v1.241.0: keep the picture but not show it to the class (it shows the answer).
        var shotSw = btn('vcSwitch vcShotSwitch' + (c.imgHidden ? '' : ' on'), '', c.imgHidden
          ? 'Only you see it. Turn on to send it to the class with the question'
          : 'The class sees it with the question. Turn off when it shows the answer', function () {
          c.imgHidden = !c.imgHidden; paintSide();
        });
        shotSw.setAttribute('role', 'switch');
        shotSw.setAttribute('aria-checked', c.imgHidden ? 'false' : 'true');
        shotSw.appendChild(el('span', 'vcSwitchKnob'));
        var shotLab = el('div', 'vcShotLabel');
        shotLab.appendChild(shotSw);
        shotLab.appendChild(el('span', null, c.imgHidden ? '🙈 Only you see this — type the question for the class' : '📸 Students see this'));
        pic.appendChild(shotLab);
      }
      if (typeof env.snapWorksheet === 'function') {
        pic.appendChild(action('', '📸 Add what’s on my page', 'Put the part of the worksheet you can see into the question', function () {
          Promise.resolve(env.snapWorksheet()).then(function (d) {
            if (d && validImage(d)) { c.img = d; paintSide(); } else say('Open a worksheet first, then try again.');
          }, function (e) { say('The page could not be captured: ' + ((e && e.message) || e)); });
        }));
      }
      var file = el('input'); file.type = 'file'; file.accept = 'image/*'; file.hidden = true;
      file.addEventListener('change', function () {
        var f = file.files && file.files[0];
        if (!f) return;
        shrinkPhoto(f, LIMITS.questionImgPx).then(function (d) { c.img = d; paintSide(); }, function () { say('That picture could not be read.'); });
      });
      pic.appendChild(file);
      pic.appendChild(btn('', '🖼 Picture…', 'Add a picture from this device', function () { file.click(); }));
      form.appendChild(pic);

      // 🔮 A prediction (v1.222.0): asked BEFORE the teaching, so nothing is
      // marked; the class says how sure they are, and 🔁 Ask again after the
      // teaching shows who changed their mind.
      if (c.kind !== 'cloze') {
        if (c.again) {
          var first = questionById(c.again);
          form.appendChild(caption('p', 'vcPredictNote', '🔁 The second round of ' + (first ? 'Q' + first.n : 'a prediction') + ': each student sees what they predicted, and you see who changed their mind.'));
        } else {
          var pr = el('label', 'vcCheck vcPredictCheck');
          var prBox = el('input'); prBox.type = 'checkbox'; prBox.checked = !!c.predict;
          prBox.addEventListener('change', function () { c.predict = prBox.checked; });
          pr.appendChild(prBox);
          pr.appendChild(caption('span', null, '🔮 A prediction — they guess and say how sure they are; nothing is marked until you ask again'));
          form.appendChild(pr);
        }
      }

      // The kind's own fields.
      if (c.kind === 'mcq') {
        var opts = el('div', 'vcOpts');
        opts.appendChild(el('span', 'vcMuted', 'Options — tick the right one to mark answers by themselves (optional)'));
        c.options.forEach(function (o, i) {
          var row = el('div', 'vcOptRow');
          var right = el('input'); right.type = 'radio'; right.name = 'vcRight'; right.checked = c.answer === i;
          right.title = 'This is the right answer';
          right.addEventListener('change', function () { c.answer = i; });
          right.addEventListener('click', function () { if (c.answer === i && right.dataset.was === '1') { c.answer = -1; right.checked = false; } right.dataset.was = right.checked ? '1' : ''; });
          right.dataset.was = right.checked ? '1' : '';
          row.appendChild(right);
          row.appendChild(el('b', 'vcOptL', letter(i)));
          var inp = el('input'); inp.type = 'text'; inp.value = o; inp.placeholder = 'Option ' + letter(i);
          inp.addEventListener('input', function () { c.options[i] = inp.value; syncSend(); });
          row.appendChild(inp);
          if (c.options.length > 2) row.appendChild(btn('vcIcon', '−', 'Remove this option', function () {
            c.options.splice(i, 1);
            if (c.answer === i) c.answer = -1; else if (c.answer > i) c.answer--;
            paintSide();
          }));
          opts.appendChild(row);
        });
        if (c.options.length < LIMITS.options) opts.appendChild(btn('vcChip', '+ Option', null, function () { c.options.push(''); paintSide(); }));
        form.appendChild(opts);
      } else if (c.kind === 'blank') {
        var aLab = el('label', 'vcField');
        aLab.appendChild(el('span', null, 'Accepted answers, one per line (optional — marks answers by themselves)'));
        var acc = el('textarea'); acc.rows = 2; acc.value = c.accepted; acc.placeholder = '100\n100 °C';
        acc.addEventListener('input', function () { c.accepted = acc.value; });
        aLab.appendChild(acc);
        form.appendChild(aLab);
        form.appendChild(el('p', 'vcHint', 'Numbers match however they are written (100, 100.0, 1e2), and capitals and spaces are ignored.'));
      } else if (c.kind === 'cloze') {
        paintClozeFields(form, c, function () { syncSend(); });
      } else if (c.hideModel && c.model) {
        // 🔒 The AI's answer came from the hidden answers: it marks, it is
        // shown when the teacher presses 💡, and it stays covered here so a
        // screen the class can see never shows it by accident.
        var hid = el('div', 'vcHiddenModel');
        hid.appendChild(caption('span', null, '🔒 The AI answer is kept hidden — it is used to mark, and shown only when you press Show the answer.'));
        hid.appendChild(action('vcChip', '👁 Show it to me', 'Show the hidden answer here (only on this screen)', function () { c.hideModel = false; paintSide(); }));
        form.appendChild(hid);
        var ph0 = el('label', 'vcCheck');
        var ph0Box = el('input'); ph0Box.type = 'checkbox'; ph0Box.checked = c.photo !== false;
        ph0Box.addEventListener('change', function () { c.photo = ph0Box.checked; });
        ph0.appendChild(ph0Box); ph0.appendChild(el('span', null, 'Students may add a photo of their working'));
        form.appendChild(ph0);
      } else {
        var mLab = el('label', 'vcField');
        mLab.appendChild(el('span', null, 'Model answer (optional — marks the answers, and is shown when you reveal)'));
        var model = el('textarea'); model.rows = 2; model.value = c.model;
        model.addEventListener('input', function () { c.model = model.value; });
        mLab.appendChild(model);
        form.appendChild(mLab);
        var ph = el('label', 'vcCheck');
        var phBox = el('input'); phBox.type = 'checkbox'; phBox.checked = c.photo !== false;
        phBox.addEventListener('change', function () { c.photo = phBox.checked; });
        ph.appendChild(phBox); ph.appendChild(el('span', null, 'Students may add a photo of their working'));
        form.appendChild(ph);
      }

      // Who it goes to.
      var here = presentStudents();
      var toBox = el('div', 'vcTo');
      toBox.appendChild(el('span', 'vcMuted', 'Send to'));
      var seg = el('div', 'vcSeg');
      seg.appendChild(btn('vcSegBtn' + (c.to === 'all' ? ' on' : ''), 'Everyone (' + here.length + ')', null, function () { c.to = 'all'; paintSide(); }));
      seg.appendChild(btn('vcSegBtn' + (c.to === 'some' ? ' on' : ''), 'Chosen students', null, function () { c.to = 'some'; paintSide(); }));
      toBox.appendChild(seg);
      form.appendChild(toBox);
      if (c.to === 'some') {
        var chips = el('div', 'vcPickChips');
        if (!here.length) chips.appendChild(el('span', 'vcMuted', 'Nobody is in the class yet.'));
        here.forEach(function (id) {
          var p = S.session.people[id];
          var chip = btn('vcChip' + (c.pick[id] ? ' on' : ''), (c.pick[id] ? '✓ ' : '') + p.name, null, function () {
            if (c.pick[id]) delete c.pick[id]; else c.pick[id] = true;
            paintSide();
          });
          chips.appendChild(chip);
        });
        form.appendChild(chips);
      }

      var foot = el('div', 'vcRow vcAskFoot');
      var sendBtn = action('vcPrimary', '📤 Push the question', null, function () { sendQuestion(c, true); });
      foot.appendChild(sendBtn);
      foot.appendChild(action('vcPvBtn', '👁 See it as a student', 'Show this question on a student’s screen before you push it — nothing is sent', function () { previewDraft(); }));
      foot.appendChild(btn('', 'Clear', null, function () { S.compose = blankCompose(c.kind); paintSide(); }));
      if (c.ai) foot.appendChild(caption('span', 'vcMuted', '✨ read by ' + aiName() + ' — check the answer'));
      form.appendChild(foot);
      function syncSend() {
        var ok = !!(oneLine(c.text, 10) || (c.img && !c.imgHidden));
        if (c.kind === 'mcq') ok = ok && c.options.filter(function (o) { return oneLine(o, 5); }).length >= 2;
        if (c.kind === 'cloze') ok = !!clozeFrom(c.model, c.gapPick);
        sendBtn.disabled = !ok;
      }
      syncSend();
      box.appendChild(card);

      // What was asked so far, newest first.
      if (S.session.questions.length) {
        var past = el('div', 'vcPast');
        past.appendChild(el('h4', null, 'Asked this lesson'));
        S.session.questions.slice().reverse().slice(0, 8).forEach(function (q) {
          var st = questionStats(S.session, q, presentStudents());
          var row = btn('vcPastRow', '', null, function () { S.focusQ = q.id; S.tab = 'answers'; paintSide(); });
          row.appendChild(el('b', null, 'Q' + q.n));
          row.appendChild(el('span', 'vcPastText', q.text || '(picture)'));
          row.appendChild(el('span', 'vcMuted', st.answered + '/' + Math.max(st.asked, st.answered) + (q.open ? ' · open' : '')));
          past.appendChild(row);
        });
        if (S.session.questions.length > 8) {
          past.appendChild(withIcon(btn('vcChip vcSeeAll', 'See all ' + S.session.questions.length + ' in Answers', null, function () {
            S.tab = 'answers'; S.questionFilter = { query: '', scope: 'all', expanded: true };
            paintSide(); S.sideBody.querySelector('.vcQuestionSearch').focus();
          }), 'search'));
        }
        box.appendChild(past);
      }
      paintRevisit(box);
    }

    /* ---------- 🔤 Fill in the keywords: tap the words to blank out ---------- */
    function paintClozeFields(card, c, changed) {
      var aLab = el('label', 'vcField');
      aLab.appendChild(el('span', null, 'The full answer (the AI’s, or type your own)'));
      var full = el('textarea'); full.rows = 3; full.value = c.model;
      full.placeholder = 'e.g. Plants make their own food by photosynthesis, using light energy from the Sun.';
      full.addEventListener('input', function () { c.model = full.value; c.gapPick = {}; changed(); });
      // The chips are redrawn when the teacher leaves the box (not on every
      // key, which would take the cursor away mid-word).
      full.addEventListener('change', function () { paintSide(); });
      aLab.appendChild(full);
      card.appendChild(aLab);
      var toks = clozeTokens(c.model);
      if (!toks.some(function (t) { return t.word; })) {
        card.appendChild(el('p', 'vcHint', 'Type or fetch the answer first, then tap the words the student must fill in.'));
        return;
      }
      card.appendChild(el('span', 'vcMuted', 'Tap the keywords to blank out (' + aiName() + '’s suggestions are lit). Words side by side make one blank.'));
      var chips = el('div', 'vcWordChips');
      toks.forEach(function (tk, i) {
        if (tk.space) { if (/\n/.test(tk.t)) chips.appendChild(el('span', 'vcWordBreak')); return; }
        if (!tk.word) { chips.appendChild(el('span', 'vcWordPunct', tk.t)); return; }
        var on = !!c.gapPick[i];
        var b = btn('vcWord' + (on ? ' on' : ''), tk.t, on ? 'Put this word back' : 'Blank out this word', function () {
          if (c.gapPick[i]) delete c.gapPick[i]; else c.gapPick[i] = true;
          paintSide();
        });
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        chips.appendChild(b);
      });
      card.appendChild(chips);
      var cz = clozeFrom(c.model, c.gapPick);
      var prev = el('div', 'vcClozePreview');
      prev.appendChild(el('b', null, 'The student sees: '));
      if (cz) {
        cz.parts.forEach(function (p) { prev.appendChild(typeof p === 'number' ? el('span', 'vcGapShow', String(p + 1)) : el('span', null, p)); });
        if (cz.keys.length >= LIMITS.gaps) prev.appendChild(el('span', 'vcMuted', ' (at most ' + LIMITS.gaps + ' blanks)'));
      } else {
        prev.appendChild(el('span', 'vcMuted', 'no blanks yet — tap a word above.'));
      }
      card.appendChild(prev);
      card.appendChild(el('p', 'vcHint', 'An answer with the same word is ✓ at once; a different word that means the same is judged by ' + aiName() + ' (you confirm or change the mark).'));
    }

    /* ---------- 🔒 Hidden answers: the whole worksheet, worked out in the background ---------- */
    function hiddenKey() { return env.hiddenKey && typeof env.hiddenKey.state === 'function' ? env.hiddenKey : null; }
    function hiddenAuto() { return S.prefs.keyAuto !== false; }
    // Called from the teacher's tick: a worksheet open with nothing worked
    // out yet starts by itself (once per worksheet), unless switched off.
    function hiddenTick() {
      var hk = hiddenKey();
      if (!hk || !isTeacher() || S.mode !== 'live' || !hiddenAuto() || typeof hk.ensure !== 'function') return;
      try { hk.ensure(); } catch (e) {}
    }
    function useKeyItem(item, form) {
      var made = keyItemCompose(item, form);
      if (!made) return;
      var c = S.compose || blankCompose();
      S.compose = Object.assign(blankCompose(made.kind), made, { to: c.to, pick: c.pick });
      S.tab = 'ask';
      S.keyOpen = false;
      paintSide();
      say(form === 'cloze' ? '🔤 Tap the keywords to blank out, then press 📤 Push.' : form === 'open' ? '✍️ Ready as a blank open-ended question — the AI answer stays hidden. Press 📤 Push.' : 'Ready — check it, then press 📤 Push.');
    }
    function paintHidden(card) {
      var hk = hiddenKey();
      if (!hk || !isTeacher()) return;
      if (!S.keyWired && typeof hk.onChange === 'function') {
        S.keyWired = true;
        hk.onChange(function () { if (S.role === 'teacher' && S.tab === 'ask') paintSide(true); });
      }
      var st = hk.state() || {};
      var items = cleanKeyItems(st.items);
      var box = el('div', 'vcHidden');
      var top = el('div', 'vcHiddenTop');
      var word = st.status === 'running' ? '🔒 Working out the answers… ' + (st.total ? (st.done || 0) + ' of ' + st.total + ' pages' : '')
        : st.status === 'ready' ? '🔒 Hidden answers ready · ' + items.length + ' question' + (items.length === 1 ? '' : 's')
        : st.status === 'failed' ? '🔒 The answers could not be worked out' + (st.error ? ': ' + st.error : '')
        : !st.docId ? '🔒 Open a worksheet to work out its answers' : '🔒 Hidden answers';
      var head = btn('vcHiddenHead', word + (items.length ? (S.keyOpen ? ' ▴' : ' ▾') : ''), 'Every question on the worksheet, worked out by ' + aiName() + ' and kept off the shared screen', function () { S.keyOpen = !S.keyOpen; paintSide(true); });
      top.appendChild(head);
      if (st.docId && st.status !== 'running') {
        top.appendChild(btn('vcChip', st.status === 'ready' ? '↻ Again' : '✨ Work out all answers', st.status === 'ready' ? 'Work every answer out again' : 'Have ' + aiName() + ' answer every question on this worksheet now, in the background', function () {
          Promise.resolve(hk.build(st.status === 'ready')).catch(function (e) { say('🔒 ' + ((e && e.message) || e)); });
          paintSide(true);
        }));
      }
      box.appendChild(top);
      if (st.status === 'failed' && st.failed && st.failed.length) box.appendChild(el('p', 'vcHint', 'Page' + (st.failed.length === 1 ? ' ' : 's ') + st.failed.join(', ') + ' could not be read.'));
      if (S.keyOpen && items.length) {
        box.appendChild(el('p', 'vcHint', 'Answers stay covered. ✍️ Blank sends the question for the student to answer in full; 🔤 Keywords lets you pick words of the answer to blank out.'));
        var list = el('div', 'vcHiddenList');
        S.keyPeek = S.keyPeek || {};
        items.forEach(function (it) {
          var row = el('div', 'vcHiddenRow');
          var line = el('div', 'vcHiddenQ');
          line.appendChild(el('b', null, 'Q' + (it.number || '?') + (it.page ? ' · p' + it.page : '')));
          line.appendChild(el('span', 'vcHiddenText', it.question || '(question on the worksheet)'));
          row.appendChild(line);
          if (S.keyPeek[it.id]) {
            var shown = it.kind === 'mcq' && it.option ? '(' + it.option + ') ' + it.answer : (it.model || it.answer);
            row.appendChild(el('p', 'vcHiddenAns', shown));
          }
          var acts = el('div', 'vcHiddenActs');
          acts.appendChild(btn('vcChip', S.keyPeek[it.id] ? '🙈 Hide' : '👁 Peek', S.keyPeek[it.id] ? 'Cover the answer again' : 'Show this answer on THIS screen only', function () {
            if (S.keyPeek[it.id]) delete S.keyPeek[it.id]; else S.keyPeek[it.id] = true;
            paintSide(true);
          }));
          if (it.kind !== 'mcq') {
            acts.appendChild(action('vcChip', '✍️ Blank', 'Send it fully blank: the student writes the whole answer', function () { useKeyItem(it, 'open'); }));
            acts.appendChild(action('vcChip', '🔤 Keywords', 'Send the answer with a few keywords blanked out for the student to fill in', function () { useKeyItem(it, 'cloze'); }));
          }
          if (it.kind === 'mcq' || it.kind === 'blank') acts.appendChild(btn('vcChip', it.kind === 'mcq' ? '🅰 As MCQ' : '▭ Short blank', 'Send it the way it is printed, marked by the key', function () { useKeyItem(it, 'asis'); }));
          row.appendChild(acts);
          list.appendChild(row);
        });
        box.appendChild(list);
      }
      var auto = el('label', 'vcCheck');
      var aBox = el('input'); aBox.type = 'checkbox'; aBox.checked = hiddenAuto();
      aBox.addEventListener('change', function () { S.prefs.keyAuto = aBox.checked; savePrefs(); if (aBox.checked) hiddenTick(); });
      auto.appendChild(aBox); auto.appendChild(el('span', null, 'Work out the answers by itself when a worksheet is open in class'));
      box.appendChild(auto);
      card.appendChild(box);
    }

    // ONE way a question leaves the teacher: built through cleanQuestion,
    // recorded in the lesson, then pushed.
    function sendQuestion(c, fromComposer) {
      if (!isTeacher() || !S.session || S.mode !== 'live') return;
      if (S.session.questions.length >= LIMITS.questions) { say('That is the most questions one lesson can hold.'); return; }
      var to = 'all';
      if (c.to === 'some') {
        to = Object.keys(c.pick || {}).filter(function (id) { return S.session.people[id] && S.session.people[id].here; });
        if (!to.length) { say('Choose at least one student who is in the class.'); return; }
      }
      var img = null;
      if (c.img) {
        if (!validImage(c.img)) { say('That picture is too big to send.'); return; }
        var ref = randomId('i');
        S.images[ref] = c.img;
        img = { ref: ref, n: chunkImage(c.img, ref).length };
        savePicture(ref, c.img);
      }
      var cz = c.kind === 'cloze' ? (c.from === 'book' && c.parts ? cleanCloze(c.parts, c.keys) : clozeFrom(c.model, c.gapPick)) : null;
      if (c.kind === 'cloze' && !cz) { say('Tap at least one word of the answer to blank it out.'); return; }
      var q = cleanQuestion({
        id: randomId('q'), kind: c.kind, text: c.text, options: c.options, answer: c.answer,
        accepted: c.accepted, model: c.model, photo: c.photo, img: img, imgHidden: !!img && c.imgHidden === true, to: to, at: now(), n: S.session.questions.length + 1, open: true,
        ai: c.ai === true, parts: cz ? cz.parts : null, keys: cz ? cz.keys : null, hidden: !!c.keyFrom,
        predict: c.predict === true && c.kind !== 'cloze', again: c.again || '', from: c.from || '', design: c.design || '',
        // 🔑 v1.258.0: written in class → marked against its own key.
        regen: c.ai === true && c.regen === true, final: c.final || [],
        // 🔒 v1.228.0: how long a sent answer may still be changed.
        lock: cleanLockSecs(S.prefs.lockSecs)
      });
      if (!q) { say(img && c.imgHidden ? 'The class will not see the picture, so the question needs its words too. Type them, or let the class see the picture.' : c.kind === 'mcq' ? 'A multiple-choice question needs a question (or a picture) and at least two options.' : 'Type the question, or add a picture, first.'); return; }
      S.session = Object.assign({}, S.session, { questions: S.session.questions.concat([q]) });
      if (!S.session.delivered) S.session.delivered = {};
      S.session.delivered[q.id] = [];
      saveSoon();
      pushQuestion(q);
      if (S.pv) { S.pv.pin = ''; S.pv.draftQ = null; S.pv.draftImg = ''; S.pv.min = false; }
      if (fromComposer) S.compose = blankCompose(c.kind);
      S.focusQ = q.id;
      S.questionFilter = null;
      S.tab = 'answers';
      paintSide();
      layout();
    }

    /* ---------- 📝 Answers: everything every student sent ---------- */
    function questionById(id) {
      for (var i = 0; i < S.session.questions.length; i++) if (S.session.questions[i].id === id) return S.session.questions[i];
      return null;
    }
    function replaceQuestion(q) {
      S.session = Object.assign({}, S.session, { questions: S.session.questions.map(function (x) { return x.id === q.id ? q : x; }) });
      saveSoon();
    }
    function targetsOf(q) { return q.to === 'all' ? null : q.to; }
    function closeQuestion(q) {
      var c = Object.assign({}, q, { open: false });
      replaceQuestion(c);
      send({ t: 'qend', id: q.id }, targetsOf(q));
      autoCount(q.id, true);
      paintSide(); layout();
    }
    function reopenQuestion(q) {
      var c = Object.assign({}, q, { open: true, revealed: false });
      replaceQuestion(c);
      pushQuestion(c);
      paintSide();
    }
    function revealQuestion(q) {
      var c = Object.assign({}, q, { open: false, revealed: true });
      replaceQuestion(c);
      send({ t: 'reveal', id: q.id, answer: revealOf(q) }, targetsOf(q));
      autoCount(q.id, true);
      paintSide(); layout();
    }
    function entryOf(qid, identity) { return (S.session.answers[qid] || {})[identity] || null; }
    function setEntry(qid, identity, entry) {
      var byQ = Object.assign({}, S.session.answers[qid] || {});
      byQ[identity] = entry;
      var answers = Object.assign({}, S.session.answers); answers[qid] = byQ;
      S.session = Object.assign({}, S.session, { answers: answers });
      saveSoon();
      learnSoon();
    }
    // The teacher's one-tap override: ✓ ◐ ✗ gives that mark; the same tap
    // again takes it off, and the provisional mark shows again.
    function setMark(q, identity, ok) {
      var e = entryOf(q.id, identity);
      if (!e || cleanMark(ok) == null) return;
      // ✋ The teacher touched it: their choice stands, and the automatic
      // marking never marks this answer again by itself (v1.228.0).
      // The same tap again takes the teacher's mark off: the answer goes back
      // to the automatic marking (it counts by itself again when that is on).
      var off = confirmedOf(e) === ok;
      var next = Object.assign({}, e, off ? { ok: null, held: false, by: null, autoAt: 0 } : { ok: ok, held: true, by: 'teacher' });
      setEntry(q.id, identity, next);
      send({ t: 'mark', qid: q.id, ok: confirmedOf(next), pts: next.pts || 0 }, [identity]);
      paintSide(true);
      layout();
    }
    // ✓ Confirm: the provisional mark (the key's, or Chung GPT's) becomes the
    // teacher's — the only kind that counts and the only kind a student sees.
    function confirmMark(q, identity, quiet) {
      var e = entryOf(q.id, identity);
      if (!e || confirmedOf(e) != null) return false;
      var p = provisionalOf(e);
      if (p == null) return false;
      var next = Object.assign({}, e, { ok: p, by: markSource(e) });
      setEntry(q.id, identity, next);
      send({ t: 'mark', qid: q.id, ok: p, pts: next.pts || 0 }, [identity]);
      if (!quiet) { paintSide(true); layout(); }
      return true;
    }
    function confirmAll(q) {
      if (!isTeacher()) return;
      var plan = confirmPlan(S.session, q);
      if (!plan.length) { say('Nothing is waiting to be confirmed on Q' + q.n + '.'); return; }
      var n = 0;
      plan.forEach(function (row) { if (confirmMark(q, row.identity, true)) n++; });
      paintSide(true); layout();
      say('✓ Confirmed ' + n + ' mark' + (n === 1 ? '' : 's') + ' on Q' + q.n + '. They now count, and the students can see them.');
    }
    /* ✨ v1.228.0 — marks count by themselves (autoCountPlan decides). Run on
       a one-second tick while the class is live (an answer becomes final when
       its lock runs out), when Chung GPT answers, and when a question closes. */
    function autoCountOn() { return isTeacher() && S.prefs.autoCount !== false; }
    function autoCount(qid, quiet) {
      if (!autoCountOn() || !S.session) return 0;
      var qs = qid ? [questionById(qid)].filter(Boolean) : S.session.questions;
      var t = now(), n = 0;
      qs.forEach(function (q) {
        autoCountPlan(S.session, q, t, aiMarkOn()).forEach(function (row) {
          var e = entryOf(q.id, row.identity);
          if (!e) return;
          var next = Object.assign({}, e, { ok: row.ok, by: row.by || 'key', autoAt: t });
          setEntry(q.id, row.identity, next);
          send({ t: 'mark', qid: q.id, ok: row.ok, pts: next.pts || 0 }, [row.identity]);
          n++;
        });
      });
      if (n && !quiet) { paintSide(true); layout(); }
      return n;
    }
    function autoTickStart() {
      clearInterval(S.autoTimer);
      if (S.role !== 'teacher') return;
      S.autoTimer = setInterval(function () {
        if (S.mode !== 'live' || !S.session || !isTeacher()) return;
        var changed = autoCount(null, true);
        // The board's "locks in 6 s" counts down while anything is unlocked.
        var counting = currentQuestion();
        if (changed) { paintSide(true); layout(); }
        else if (counting && counting.open && S.tab === 'answers' && !typingInSide() && lockingNow(counting)) paintSide(true);
      }, 1000);
    }
    function lockingNow(q) {
      var t = now(), byQ = S.session.answers[q.id] || {};
      return Object.keys(byQ).some(function (id) { var left = entryFinalIn(q, byQ[id], t); return left !== null && left > 0; });
    }

    /* ---------- ✨ Chung GPT pre-marks written answers (v1.209.0) ----------
       A blank the key cannot settle and every open answer go to the model in
       BATCHES (one call for up to AI_BATCH answers to the same question,
       gathered for AI_WAIT_MS), at most AI_PARALLEL calls at a time, so a
       class answering at once is marked in seconds rather than thirty
       separate waits. The result is PROVISIONAL (entry.ai) and stays on the
       teacher's board until ✓ Confirm / Confirm all / an override. A late
       reply is dropped when the lesson, the answer (its aid) or the teacher
       has changed meanwhile. */
    var AI_BATCH = 8, AI_WAIT_MS = 1200, AI_PARALLEL = 2;
    function aiName() { var n = typeof env.aiName === 'function' ? oneLine(env.aiName(), 30) : ''; return n || 'Chung GPT'; }
    function aiMarkOn() { return isTeacher() && typeof env.aiMark === 'function' && S.prefs.aiMark !== false; }
    function queueAiMark(q, identity) {
      if (!aiMarkOn() || !S.session) return;
      var e = entryOf(q.id, identity);
      if (!needsAiMark(q, e)) return;
      if (e.ph && !S.images[e.ph]) return;              // its photo is still arriving; imageArrived asks again
      var b = S.aiq[q.id] || (S.aiq[q.id] = { ids: {}, timer: 0 });
      b.ids[identity] = e.aid;
      clearTimeout(b.timer);
      b.timer = setTimeout(function () { aiFlush(q.id); }, Object.keys(b.ids).length >= AI_BATCH ? 0 : AI_WAIT_MS);
    }
    function aiFlush(qid) {
      var b = S.aiq[qid];
      if (!b) return;
      clearTimeout(b.timer);
      if (!aiMarkOn() || !S.session) { delete S.aiq[qid]; return; }
      if (S.aiBusy >= AI_PARALLEL) { b.timer = setTimeout(function () { aiFlush(qid); }, 700); return; }
      var q = questionById(qid);
      if (!q) { delete S.aiq[qid]; return; }
      var ids = Object.keys(b.ids).slice(0, AI_BATCH);
      ids.forEach(function (id) { delete b.ids[id]; });
      if (!Object.keys(b.ids).length) delete S.aiq[qid];
      var batch = ids.map(function (id) {
        var e = entryOf(qid, id);
        if (!needsAiMark(q, e)) return null;
        var person = S.session.people[id];
        return { id: id, aid: e.aid, name: person ? person.name : '', text: answerText(q, e.v), photo: e.ph && validImage(S.images[e.ph]) ? S.images[e.ph] : '' };
      }).filter(Boolean);
      if (!batch.length) { if (S.aiq[qid]) aiFlush(qid); return; }
      var epoch = S.session.epoch;
      S.aiBusy++;
      S.aiMarking[qid] = (S.aiMarking[qid] || 0) + batch.length;
      paintSide(true);
      // 🔑 v1.258.0: a question written in class is marked against its OWN
      // key (`own`), never the worksheet's printed answers.
      var mk = markKeyOf(q);
      var ask = {
        question: { n: q.n, kind: q.kind, text: q.text, accepted: q.accepted || [], model: q.model || '',
          gaps: q.kind === 'cloze' ? clozeText(q.parts, []) : '', keys: q.kind === 'cloze' ? (q.keys || []) : [],
          own: mk.own, final: mk.final },
        img: mk.sendImg && validImage(S.images[q.img.ref]) ? S.images[q.img.ref] : '',
        // Students are numbered, never named, for the model: a name is no
        // help in marking and stays on the teacher's device.
        answers: batch.map(function (a, i) { return { id: 's' + (i + 1), text: a.text, photo: a.photo }; })
      };
      var byKey = {};
      batch.forEach(function (a, i) { byKey['s' + (i + 1)] = a; });
      Promise.resolve().then(function () { return env.aiMark(ask); }).then(function (res) {
        if (!S.session || S.session.epoch !== epoch || !isTeacher()) return;
        var got = cleanVerdicts(res, Object.keys(byKey));
        var by = res && res.by ? oneLine(res.by, 30) : '';
        var missed = 0;
        Object.keys(byKey).forEach(function (k) {
          var a = byKey[k], e = entryOf(qid, a.id), v = got[k];
          if (!e || e.aid !== a.aid) return;                 // the student changed their answer meanwhile
          if (!v) { missed++; setEntry(qid, a.id, Object.assign({}, e, { aiFail: true })); return; }
          var withAi = Object.assign({}, e, { ai: { v: v.v, why: v.why, by: by, at: now() } });
          delete withAi.aiFail;
          setEntry(qid, a.id, withAi);
        });
        if (missed) S.aiFailed[qid] = (S.aiFailed[qid] || 0) + missed;
        autoCount(qid);
      }, function (err) {
        if (!S.session || S.session.epoch !== epoch) return;
        S.aiFailed[qid] = (S.aiFailed[qid] || 0) + batch.length;
        // ✨ v1.228.0: the key's own mark (if any) counts instead of waiting for ever.
        batch.forEach(function (a) { var e = entryOf(qid, a.id); if (e && e.aid === a.aid) setEntry(qid, a.id, Object.assign({}, e, { aiFail: true })); });
        say('✨ ' + aiName() + ' could not mark Q' + q.n + ': ' + ((err && err.message) || err) + ' — press ↻ to try again, or mark them with ✓ ◐ ✗.');
        autoCount(qid);
      }).then(function () {
        S.aiBusy = Math.max(0, S.aiBusy - 1);
        S.aiMarking[qid] = Math.max(0, (S.aiMarking[qid] || 0) - batch.length);
        if (S.session && S.session.epoch === epoch) {
          if (S.session.endedAt) { saveNow(); learnSync(false); }
          paintSide(true); layout();
        }
        if (S.aiq[qid]) aiFlush(qid);
      });
    }
    // ↻ Pre-mark again: whatever the model missed or failed on, once more.
    function aiRetry(q) {
      delete S.aiFailed[q.id];
      Object.keys(S.session.answers[q.id] || {}).forEach(function (id) {
        var e = entryOf(q.id, id);
        if (e && e.aiFail) { var c = Object.assign({}, e); delete c.aiFail; setEntry(q.id, id, c); }
        queueAiMark(q, id);
      });
      paintSide(true);
    }
    function givePoints(q, identity, n) {
      var e = entryOf(q.id, identity);
      var person = S.session.people[identity];
      if (!e || !person || !(n > 0)) return;
      var next = Object.assign({}, e, { pts: (e.pts || 0) + n });
      setEntry(q.id, identity, next);
      send({ t: 'mark', qid: q.id, ok: next.ok, pts: next.pts }, [identity]);
      paintSide();
      if (typeof env.award === 'function') {
        Promise.resolve(env.award(person, n, 'Live class Q' + q.n)).then(function (res) {
          if (res && res.saved) say('⭐ +' + n + ' for ' + person.name + ' (saved to the reward register).');
          else if (res && res.reason) say('⭐ +' + n + ' noted for ' + person.name + ' in this lesson. ' + res.reason);
        }, function (err) { say('⭐ +' + n + ' noted in this lesson, but the reward register said: ' + ((err && err.message) || err)); });
      }
    }
    function photoFor(ref, img) {
      if (S.images[ref]) { img.src = S.images[ref]; return; }
      img.alt = 'Loading the photo…';
      if (typeof env.loadPhoto !== 'function' || !S.session) return;
      var images = S.images;
      Promise.resolve(env.loadPhoto(S.session.epoch, ref)).then(function (d) {
        if (images !== S.images) return;
        if (validImage(d)) { images[ref] = d; img.src = d; }
        else img.alt = 'Picture unavailable';
      }, function () { img.alt = 'Picture unavailable'; });
    }
    /* ---------- 🔮 Predict cards: ask again, and who changed their mind (v1.222.0) ---------- */
    function askAgain(q) {
      if (!isTeacher() || S.mode !== 'live') return;
      var c = againCompose(q);
      if (!c) return;
      if (q.img && S.images[q.img.ref]) { c.img = S.images[q.img.ref]; c.imgHidden = q.imgHidden === true; }
      if (c.to === 'some') {
        Object.keys(c.pick).forEach(function (id) { if (!(S.session.people[id] && S.session.people[id].here)) delete c.pick[id]; });
        if (!Object.keys(c.pick).length) c.to = 'all';
      }
      if (q.open) closeQuestion(q);
      var before = S.session.questions.length;
      sendQuestion(c, false);
      if (S.session.questions.length > before) say('🔁 Asked again as Q' + S.session.questions[S.session.questions.length - 1].n + '. Each student sees what they predicted.');
    }
    function paintMind(box, first, second) {
      var s = S.session;
      var m = mindChanges(s, first, second);
      var card = el('div', 'vcMind');
      card.appendChild(caption('h4', 'vcMindH', '🔄 Did they change their mind? (Q' + first.n + ' → Q' + second.n + ')'));
      card.appendChild(el('p', 'vcMindLine', mindLine(m)));
      if (second.kind !== 'mcq' && m.counts.changed + m.counts.same && !m.counts.toRight && !m.counts.stayRight) {
        card.appendChild(el('p', 'vcHint', 'Mark the second answers (✓ ◐ ✗ or ✓ Confirm all) and this shows who moved to the right answer.'));
      }
      if (m.stuck.length) {
        card.appendChild(caption('p', 'vcMindStuck', '😬 Sure, and still not right: ' + m.stuck.map(function (id) { return (s.people[id] || { name: 'Student' }).name; }).join(', ')));
      }
      if (m.rows.length) {
        var list = el('div', 'vcMindList');
        m.rows.forEach(function (r) {
          var row = el('div', 'vcMindRow ' + r.kind);
          row.appendChild(el('b', 'vcMindName', (s.people[r.identity] || { name: 'Student' }).name));
          var path = el('span', 'vcMindPath');
          path.appendChild(el('span', 'vcMindBefore', (r.before || '—') + (r.sureBefore ? ' ' + sureIcon(r.sureBefore) : '')));
          path.appendChild(el('span', 'vcMindArrow', ' → '));
          path.appendChild(el('span', 'vcMindAfter', (r.after || '—') + (r.sureAfter ? ' ' + sureIcon(r.sureAfter) : '')));
          row.appendChild(path);
          row.appendChild(el('span', 'vcMindWord', MIND_WORDS[r.kind]));
          list.appendChild(row);
        });
        card.appendChild(list);
      }
      box.appendChild(card);
    }
    function paintQuestionStrip(box, selected) {
      var filter = S.questionFilter || (S.questionFilter = { query: '', scope: 'all', expanded: false });
      var nav = el('div', 'vcQuestionNav');
      nav.setAttribute('role', 'group');
      nav.setAttribute('aria-label', 'Questions asked this lesson');
      var row = el('div', 'vcQuestionRow');
      var strip = el('div', 'vcQStrip');
      var opener = withIcon(btn('vcFindQ', 'Find', 'Find a question', function () {
        filter.expanded = !filter.expanded;
        if (!filter.expanded) reset();
        sync();
        if (filter.expanded) search.focus();
      }), 'search');
      opener.id = S.win.id + '-find';
      row.appendChild(opener);
      row.appendChild(strip);
      nav.appendChild(row);
      var form = el('div', 'vcFindForm');
      form.id = S.win.id + '-filters';
      opener.setAttribute('aria-controls', form.id);
      var search = el('input', 'vcQuestionSearch');
      search.type = 'search';
      search.placeholder = 'Question number, words or type';
      search.setAttribute('aria-label', 'Find a question by number, words or type');
      search.value = filter.query;
      search.addEventListener('input', function () { filter.query = search.value; sync(); });
      search.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          e.preventDefault(); e.stopPropagation();
          if (search.value || filter.scope !== 'all') { reset(); sync(); }
          else { opener.click(); opener.focus(); }
        }
      });
      form.appendChild(search);
      var scopes = el('div', 'vcQuestionScopes');
      [['all', 'All'], ['open', 'Open'], ['mark', 'Needs marking']].forEach(function (pair) {
        var choice = btn('vcChip', pair[1], null, function () { filter.scope = pair[0]; sync(); });
        choice.dataset.scope = pair[0];
        choice.id = S.win.id + '-filter-' + pair[0];
        scopes.appendChild(choice);
      });
      form.appendChild(scopes);
      var count = el('span', 'vcQuestionCount');
      count.setAttribute('role', 'status');
      var info = el('div', 'vcFindInfo');
      info.appendChild(count);
      var remove = btn('vcClearQ', 'Clear filters', null, function () { reset(); sync(); search.focus(); });
      info.appendChild(remove);
      form.appendChild(info);
      nav.appendChild(form);
      var current = currentQuestion();
      var jump = withIcon(btn('vcJumpQ', 'Jump to current · Q' + current.n, null, function () {
        reset(); filter.expanded = false; select(current);
      }), 'arrow');
      nav.appendChild(jump);
      box.appendChild(nav);
      function reset() { search.value = filter.query = ''; filter.scope = 'all'; }
      function select(q) {
        S.focusQ = q.id;
        paintSide();
        var chosen = S.sideBody.querySelector('.vcQChip.on');
        if (chosen) chosen.focus({ preventScroll: true });
      }
      function sync() {
        var questions = S.session.questions;
        form.hidden = !filter.expanded;
        opener.setAttribute('aria-expanded', String(filter.expanded));
        remove.hidden = !filter.query && filter.scope === 'all';
        Array.prototype.forEach.call(scopes.children, function (b) {
          b.setAttribute('aria-pressed', String(b.dataset.scope === filter.scope));
        });
        var oldScroll = strip.scrollLeft;
        clear(strip);
        var chosen;
        questions.forEach(function (q) {
          var st = questionStats(S.session, q, []);
          if (!questionMatches(q, st, filter.query, filter.scope)) return;
          var label = 'Q' + q.n + '. ' + (q.text || 'Picture question') + ' — ' + st.answered + ' answer' + (st.answered === 1 ? '' : 's');
          var b = btn('vcQChip' + (q.id === selected.id ? ' on' : '') + (q.open ? ' open' : ''), 'Q' + q.n, label, function () { select(q); });
          b.id = S.win.id + '-question-' + q.n;
          if (q.id === selected.id) { b.setAttribute('aria-current', 'true'); chosen = b; }
          if (!q.predict && (st.unmarked || st.toConfirm)) b.appendChild(el('span', 'vcDot'));
          strip.appendChild(b);
        });
        var n = strip.childElementCount;
        count.textContent = (n ? n + ' of ' + questions.length + ' questions' : 'No matching questions') + (chosen ? '' : ' · Viewing Q' + selected.n);
        jump.hidden = selected.id === current.id && !!chosen;
        if (chosen) strip.scrollLeft = chosen.offsetLeft - strip.offsetLeft - (strip.clientWidth - chosen.offsetWidth) / 2;
        else strip.scrollLeft = oldScroll;
      }
      box.refreshQuestions = sync;
      sync();
    }
    function paintAnswers(box) {
      var s = S.session;
      if (!s.questions.length) {
        var empty = el('div', 'vcCenter vcEmptySide');
        empty.appendChild(el('p', 'vcMuted', 'No questions yet. Send a question from Ask to see the answers here.'));
        if (S.mode === 'live') empty.appendChild(action('vcPrimary', '❓ Ask a question', null, function () { S.tab = 'ask'; paintSide(); }));
        box.appendChild(empty);
        return;
      }
      var q = (S.focusQ && questionById(S.focusQ)) || currentQuestion();
      paintQuestionStrip(box, q);

      var present = presentStudents();
      var st = questionStats(s, q, present);
      var head = el('div', 'vcAnsHead');
      var t = el('div', 'vcAnsTitle');
      t.appendChild(el('span', 'vcKind', KIND_LABEL[q.kind]));
      if (q.predict) t.appendChild(caption('span', 'vcKind predict', '🔮 Prediction'));
      var firstOf = q.again ? questionById(q.again) : null;
      if (q.again) t.appendChild(caption('span', 'vcKind again', '🔁 Second try' + (firstOf ? ' of Q' + firstOf.n : '')));
      if (q.from === 'talk') t.appendChild(caption('span', 'vcKind talk', '🎙 From your speech'));
      else if (q.from === 'typed') t.appendChild(caption('span', 'vcKind talk', '⌨ From your instruction'));
      t.appendChild(el('span', 'vcState ' + (q.open ? 'open' : 'closed'), q.open ? 'Open' : q.revealed ? 'Answer shown' : 'Closed'));
      head.appendChild(t);
      if (q.text) head.appendChild(qTextEl('p', 'vcAnsQ', q.text, 'Q' + q.n + '. '));
      if (q.img) {
        var qi = el('img', 'vcThumb' + (q.imgHidden ? ' vcThumbPrivate' : '')); qi.alt = q.imgHidden ? 'The question’s picture (only you see it)' : 'The question’s picture';
        photoFor(q.img.ref, qi);
        qi.addEventListener('click', function () { if (S.images[q.img.ref]) openBigPhoto(S.images[q.img.ref]); });
        head.appendChild(qi);
        if (q.imgHidden) head.appendChild(caption('span', 'vcShotPrivate', '🙈 Only you see this picture — the class got the words only'));
      }
      var right = revealOf(q);
      S.boardPeek = S.boardPeek || {};
      if (right && right.text && q.hidden && !q.revealed && !S.boardPeek[q.id]) {
        // 🔒 Sent from the hidden answers: covered here too until it is shown.
        var cover = el('div', 'vcHiddenModel');
        cover.appendChild(caption('span', null, '🔒 Answer hidden — it marks the answers, and the class sees it only when you press 💡.'));
        cover.appendChild(action('vcChip', '👁 Show it to me', 'Show the answer on this screen only', function () { S.boardPeek[q.id] = true; paintSide(true); }));
        head.appendChild(cover);
      } else if (right && right.text) head.appendChild(el('p', 'vcHint', 'Answer: ' + right.text));
      var stats = el('p', 'vcStats');
      stats.textContent = st.answered + ' answered' + (st.asked ? ' of ' + st.asked + ' here' : '') +
        (st.right ? ' · ✓ ' + st.right : '') + (st.partial ? ' · ◐ ' + st.partial : '') + (st.wrong ? ' · ✗ ' + st.wrong : '') +
        (st.unmarked ? ' · ' + st.unmarked + ' to mark' : '') + (st.toConfirm ? ' · ' + st.toConfirm + ' to confirm' : '');
      head.appendChild(stats);
      if (q.ai && !q.from) head.appendChild(el('p', 'vcHint', q.design ? '✨ Designed by ' + aiName() + ' from the worksheet' + (q.design === 'tf' ? ' (true or false)' : '') + '.' : q.regen ? '✨ Rewritten by ' + aiName() + ' from the worksheet.' : '✨ Read off the worksheet by Chung GPT.'));
      // 🔑 v1.258.0: say which key marks it, and what that key is.
      if (q.regen) head.appendChild(el('p', 'vcHint vcOwnKey', '🔑 Marked with its own answer key, not the worksheet’s' + (q.final && q.final.length ? ': ' + q.final[0] : '') + '.'));
      else if (q.ai) head.appendChild(caption('p', 'vcHint', '✨ Written by ' + aiName() + ' — check the answer before you show it.'));
      // 🔮 How sure the class was.
      if (q.predict || q.again) {
        var sureT = sureTally(s, q);
        if (sureT[1] + sureT[2] + sureT[3]) {
          var sp = el('p', 'vcSureTally');
          sp.appendChild(el('b', null, 'How sure: '));
          sp.appendChild(el('span', null, SURE.slice().reverse().map(function (lv) { return lv.icon + ' ' + sureT[lv.v] + ' ' + lv.word.toLowerCase(); }).join(' · ')));
          head.appendChild(sp);
        }
        if (q.predict) head.appendChild(el('p', 'vcHint', 'A prediction is not marked. Teach it, then press 🔁 Ask again to see who changed their mind.'));
      }
      if (S.mode === 'live') {
        var acts = el('div', 'vcRow');
        if (q.predict) {
          var round2 = s.questions.filter(function (x) { return x.again === q.id; }).pop();
          if (round2) acts.appendChild(btn('', '🔄 See Q' + round2.n + ' (asked again)', 'Who changed their mind', function () { S.focusQ = round2.id; paintSide(); }));
          acts.appendChild(btn('vcPrimary vcAskAgain', round2 ? '🔁 Ask again once more' : '🔁 Ask again (after teaching)', 'Push the same question again: each student sees what they predicted, and you see who changed their mind', function () { askAgain(q); }));
        }
        if (q.open) {
          acts.appendChild(btn('', '⏹ Close', 'Stop taking answers', function () { closeQuestion(q); }));
          acts.appendChild(btn('', '↻ Send again', 'Send it again to anyone who missed it', function () { pushQuestion(q); }));
        } else {
          acts.appendChild(action('', '▶ Reopen', 'Take answers again', function () { reopenQuestion(q); }));
        }
        if (!q.revealed) acts.appendChild(action('vcPrimary', '💡 Show the answer', 'Close the question and show everyone the answer', function () { revealQuestion(q); }));
        head.appendChild(acts);
      }
      if (!S.demo && env.pastLessons) head.appendChild(saveQuestionButton(q));
      box.appendChild(head);

      // The live tally: ✓ ◐ ✗ ? ⏳ — tap a chip to see who.
      var tally = tallyOf(s, q, present);
      if (S.tallyQ !== q.id) { S.tally = ''; S.tallyQ = q.id; }
      var tallyRow = el('div', 'vcTally');
      tallyRow.setAttribute('role', 'group');
      tallyRow.setAttribute('aria-label', 'Tally — tap to see who');
      [
        { k: 'right', icon: '✓', word: 'right', cls: 'ok' },
        { k: 'partial', icon: '◐', word: 'partly right', cls: 'part' },
        { k: 'wrong', icon: '✗', word: 'not right', cls: 'no' },
        { k: 'unmarked', icon: '?', word: 'not marked yet', cls: 'un' },
        { k: 'waiting', icon: '⏳', word: 'still to answer', cls: 'wait' }
      ].forEach(function (c) {
        var n = tally[c.k].length;
        if (!n && c.k !== 'right' && c.k !== 'wrong') return;
        var chip = btn('vcTallyChip ' + c.cls + (S.tally === c.k ? ' on' : ''), c.icon + ' ' + n, n + ' ' + c.word + ' — tap to see who', function () {
          S.tally = S.tally === c.k ? '' : c.k; paintSide(true);
        });
        chip.setAttribute('aria-pressed', S.tally === c.k ? 'true' : 'false');
        tallyRow.appendChild(chip);
      });
      box.appendChild(tallyRow);
      var tallyIds = null;
      if (S.tally) {
        var mOpt = /^opt:(\d+)$/.exec(S.tally);
        tallyIds = mOpt ? choosersOf(s, q, Number(mOpt[1])) : (tally[S.tally] || []);
        var who = el('div', 'vcTallyWho');
        var label = mOpt ? 'Chose ' + letter(Number(mOpt[1])) + ': ' : { right: 'Right: ', partial: 'Partly right: ', wrong: 'Not right: ', unmarked: 'Not marked yet: ', waiting: 'Still to answer: ' }[S.tally] || '';
        who.appendChild(el('b', null, label));
        who.appendChild(el('span', null, tallyIds.length ? tallyIds.map(function (id) { return (s.people[id] || { name: 'Student' }).name; }).join(', ') : 'nobody'));
        who.appendChild(action('vcIcon', '✕', 'Show everyone again', function () { S.tally = ''; paintSide(true); }));
        box.appendChild(who);
      }
      // Provisional marks: only confirmed ones count (points, reports, what the
      // student sees).
      var marking = S.aiMarking[q.id] || 0;
      var autoOn = autoCountOn() && !q.predict;
      if (autoOn) {
        // ✨ v1.228.0: nothing to confirm — the marks count once each answer locks.
        var autoBar = el('div', 'vcConfirmBar vcAutoBar');
        var aw = ['✨ Marked automatically by ' + aiName() + ' and the key' + (lockMsOf(q) ? ' once each answer locks (' + lockWords(lockMsOf(q)) + ')' : ' when you close the question') + '. Tap ✓ ◐ ✗ to change any mark.'];
        if (marking) aw.push('Marking ' + marking + ' answer' + (marking === 1 ? '' : 's') + '…');
        if (S.aiFailed[q.id]) aw.push(S.aiFailed[q.id] + ' could not be marked by ' + aiName());
        autoBar.appendChild(el('span', 'vcConfirmText', aw.join(' · ')));
        if (S.aiFailed[q.id] && aiMarkOn()) autoBar.appendChild(btn('', '↻ Mark again', 'Ask ' + aiName() + ' again for the answers it missed', function () { aiRetry(q); }));
        box.appendChild(autoBar);
      } else if (st.toConfirm || marking || S.aiFailed[q.id]) {
        var conf = el('div', 'vcConfirmBar');
        var words = [];
        if (marking) words.push('✨ ' + aiName() + ' is marking ' + marking + ' answer' + (marking === 1 ? '' : 's') + '…');
        if (st.toConfirm) words.push(st.toConfirm + ' provisional mark' + (st.toConfirm === 1 ? '' : 's') + ' — only confirmed marks count');
        if (S.aiFailed[q.id]) words.push(S.aiFailed[q.id] + ' could not be pre-marked');
        conf.appendChild(el('span', 'vcConfirmText', words.join(' · ')));
        if (S.aiFailed[q.id] && aiMarkOn()) conf.appendChild(btn('', '↻ Pre-mark again', 'Ask ' + aiName() + ' again for the answers it missed', function () { aiRetry(q); }));
        if (st.toConfirm) conf.appendChild(btn('vcPrimary vcConfirmAll', '✓ Confirm all (' + st.toConfirm + ')', 'Make every provisional mark on this question yours: it counts, and each student sees it', function () { confirmAll(q); }));
        box.appendChild(conf);
      }

      // Multiple choice: how the class split.
      var byQ = s.answers[q.id] || {};
      var ids = Object.keys(byQ);
      if (q.kind === 'mcq') {
        var counts = q.options.map(function () { return 0; });
        var sureBy = (q.predict || q.again) ? sureTally(s, q).byOption : null;
        ids.forEach(function (id) { var v = byQ[id].v; if (typeof v === 'number' && counts[v] != null) counts[v]++; });
        var bars = el('div', 'vcBars');
        q.options.forEach(function (o, i) {
          var row = el('div', 'vcBarRow' + (q.answer === i ? ' right' : ''));
          row.appendChild(el('b', null, letter(i)));
          var track = el('div', 'vcBarTrack');
          var fill = el('div', 'vcBarFill');
          fill.style.width = (ids.length ? Math.round(100 * counts[i] / ids.length) : 0) + '%';
          track.appendChild(fill);
          row.appendChild(track);
          row.appendChild(el('span', 'vcBarN', String(counts[i])));
          if ((q.predict || q.again) && sureBy && sureBy[i]) {
            var bs = sureBy[i];
            row.appendChild(el('span', 'vcBarSure', SURE.slice().reverse().filter(function (lv) { return bs[lv.v]; }).map(function (lv) { return lv.icon + bs[lv.v]; }).join(' ')));
          }
          row.title = letter(i) + '. ' + o + ' — tap to see who chose it';
          row.setAttribute('role', 'button');
          row.tabIndex = 0;
          var pickOpt = function () { S.tally = S.tally === 'opt:' + i ? '' : 'opt:' + i; paintSide(true); };
          row.addEventListener('click', pickOpt);
          row.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pickOpt(); } });
          if (S.tally === 'opt:' + i) row.classList.add('on');
          bars.appendChild(row);
        });
        box.appendChild(bars);
      }

      // 🔄 The second round of a prediction: who changed their mind.
      if (q.again && firstOf) paintMind(box, firstOf, q);

      // Every answer.
      var list = el('div', 'vcAnsList');
      ids.sort(function (a, b) { return (byQ[a].at || 0) - (byQ[b].at || 0); }).forEach(function (id) {
        if (tallyIds && tallyIds.indexOf(id) === -1) return;
        var e = byQ[id], p = s.people[id] || { name: 'Student' };
        var mk = markOf(e), mine = confirmedOf(e), src = markSource(e);
        var row = el('div', 'vcAns' + (mk === true ? ' ok' : mk === false ? ' no' : mk === 'partial' ? ' part' : '') + (mk != null && mine == null ? ' prov' : ''));
        var top = el('div', 'vcAnsTop');
        top.appendChild(el('b', 'vcAnsName', p.name));
        if (p.kind === 'trial') top.appendChild(el('span', 'vcTag', 'Trial'));
        if (p.kind === 'makeup') top.appendChild(el('span', 'vcTag', 'Make-up'));
        if (p.kind === 'demo') top.appendChild(el('span', 'vcTag demo', DEMO_LABEL));
        if (p.via === 'zoom') top.appendChild(caption('span', 'vcTag zoom', '📱 Zoom'));
        if (e.sure) top.appendChild(el('span', 'vcSureTag', sureWord(e.sure)));
        if (e.edits) top.appendChild(el('span', 'vcMuted', 'changed ' + e.edits + '×'));
        // 🔒 Can they still change it?
        var lockIn = entryFinalIn(q, e, now());
        if (q.open && lockIn !== null) top.appendChild(el('span', 'vcLockTag' + (lockIn > 0 ? ' open' : ''), lockIn > 0 ? '⏳ ' + Math.ceil(lockIn / 1000) + ' s' : '🔒'));
        top.appendChild(el('span', 'vcMuted', new Date(e.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
        row.appendChild(top);
        var said = answerText(q, e.v);
        if (said) row.appendChild(el('p', 'vcAnsText', said));
        // 👀 v1.217.0: they left the lesson while this question was open.
        if (cleanOut(e.out)) row.appendChild(caption('p', 'vcOutFlag', '⚠ ' + outWords(e.out)));
        if (e.ph) {
          var img = el('img', 'vcThumb vcAnsPhoto');
          photoFor(e.ph, img);
          img.addEventListener('click', function () { if (S.images[e.ph]) openBigPhoto(S.images[e.ph]); });
          row.appendChild(img);
        }
        if (e.ai && (src === 'ai' || (mine != null && !e.held && e.by === 'ai'))) {
          var why = el('p', 'vcAiWhy');
          why.appendChild(caption('b', null, '✨ ' + markWord(mk) + ' ' + ({ correct: 'Correct', partial: 'Partly right', wrong: 'Not right' }[e.ai.v] || '') + ' · '));
          why.appendChild(el('span', null, e.ai.why || 'no reason given'));
          row.appendChild(why);
        } else if (mine != null && e.ai && e.ai.v && VERDICT_MARK[e.ai.v] !== mine) {
          row.appendChild(caption('p', 'vcAiWhy was', '✨ ' + aiName() + ' had said ' + ({ correct: 'correct', partial: 'partly right', wrong: 'not right' }[e.ai.v]) + (e.ai.why ? ': ' + e.ai.why : '')));
        }
        var tools = el('div', 'vcAnsTools');
        // The one-tap override: the button lit is the TEACHER's mark.
        tools.appendChild(btn('vcMark' + (mine === true ? ' on' : mk === true ? ' guess' : ''), '✓', 'Right', function () { setMark(q, id, true); }));
        if (q.kind !== 'mcq') tools.appendChild(btn('vcMark part' + (mine === 'partial' ? ' on' : mk === 'partial' ? ' guess' : ''), '◐', 'Partly right', function () { setMark(q, id, 'partial'); }));
        tools.appendChild(btn('vcMark no' + (mine === false ? ' on' : mk === false ? ' guess' : ''), '✗', 'Not right', function () { setMark(q, id, false); }));
        if (autoOn && mine == null) {
          // ✨ v1.228.0: it will count by itself — say when, not "confirm".
          var fin = entryFinal(q, e, now());
          var waitAi = aiStillComing(q, e, aiMarkOn());
          tools.appendChild(el('span', 'vcMuted vcAutoState', waitAi ? (S.aiMarking[q.id] ? '✨ ' + aiName() + ' is marking…' : '✨ waiting for ' + aiName())
            : !fin ? (lockIn ? '⏳ counts in ' + Math.ceil(lockIn / 1000) + ' s' : '⏳ counts when you close it')
            : mk == null ? 'not marked — tap ✓ ◐ ✗' : 'counting…'));
        } else if (mine == null && mk != null) {
          tools.appendChild(btn('vcConfirm', '✓ Confirm', 'Make this ' + (src === 'ai' ? aiName() + '’s' : 'key’s') + ' mark yours — then it counts and ' + p.name + ' sees it', function () { confirmMark(q, id); }));
          tools.appendChild(el('span', 'vcMuted', src === 'ai' ? 'provisional · ✨' : 'provisional · the key'));
        } else if (mine == null && needsAiMark(q, e) && aiMarkOn()) {
          tools.appendChild(el('span', 'vcMuted', (S.aiMarking[q.id] ? '✨ marking…' : 'not marked')));
        } else if (mine != null) {
          tools.appendChild(el('span', 'vcMuted vcMine', autoCountOn() ? markByWords(e, aiName()) : 'confirmed'));
        }
        tools.appendChild(el('span', 'vcBarGap'));
        // 💬 v1.233.0: a word to this child about this answer, right here.
        tools.appendChild(action('vcAnsMsg' + (unreadOf(id) ? ' hot' : ''), '💬', 'Message ' + p.name + ' about this answer — only they see it', function (ev) { openQuickMsg(id, ev.currentTarget); }));
        [1, 2, 5].forEach(function (n) {
          tools.appendChild(btn('vcPts', '+' + n, 'Give ' + p.name + ' ' + n + ' point' + (n === 1 ? '' : 's'), function () { givePoints(q, id, n); }));
        });
        if (e.pts) tools.appendChild(caption('span', 'vcStar', '⭐ ' + e.pts));
        row.appendChild(tools);
        var comment = el('input', 'vcFeedbackComment');
        comment.type = 'text';
        comment.maxLength = 400;
        comment.value = e.comment || '';
        comment.placeholder = 'Add feedback for this answer';
        comment.setAttribute('aria-label', 'Feedback for ' + p.name + ' on Q' + q.n);
        comment.addEventListener('input', function () {
          var latest = entryOf(q.id, id);
          if (latest && latest.aid === e.aid) setEntry(q.id, id, Object.assign({}, latest, { comment: oneLine(comment.value, 400) }));
        });
        row.appendChild(comment);
        list.appendChild(row);
      });
      box.appendChild(list);
      if (st.waiting.length) {
        var wait = el('div', 'vcWaiting');
        wait.appendChild(el('span', 'vcMuted', 'Still waiting for: '));
        wait.appendChild(el('span', null, st.waiting.map(function (id) { return s.people[id].name; }).join(', ')));
        box.appendChild(wait);
      }
    }

    /* ---------- 👥 People: hands, presence, mute, remove ---------- */
    /* ================================================================
       🙋 ATTENDANCE AND ABSENCE ALERTS (v1.218.0)
       Every minute the teacher's device tells the server who has joined
       (the lesson's record) and gets back the class list for this slot.
       N minutes into the lesson (10 by default) the children still missing
       show on a banner over the class: in "automatic" a minute counts down
       and then their parents are emailed from admin@ (one email per child
       per lesson, never twice); "ask me first" waits for the button. Any
       name can be skipped or marked "here" (a child on Zoom who never
       opened the live class). When the class ends the server emails a
       catch-up link to the parents of every child who never came.
       ================================================================ */
    var ATT_EVERY_MS = 60000;
    var ATT_COUNTDOWN_MS = 60000;
    function att() {
      if (!S.att || S.att.epoch !== (S.session && S.session.epoch)) {
        S.att = { epoch: S.session && S.session.epoch, data: null, at: 0, busy: false, until: 0, held: false, skip: {}, hidden: '', err: '', skew: 0, dueSeen: false, timer: 0 };
      }
      return S.att;
    }
    function attOn() { return isTeacher() && S.mode === 'live' && !!S.session && !!(S.session.slot || S.slot); }
    function attNow() { return now() + (att().skew || 0); }
    function attendanceTick(force) {
      if (!attOn()) return;
      var a = att();
      if (a.busy) return;
      var d = a.data;
      var dueNow = !!(d && d.taken && !a.dueSeen && attNow() >= d.dueAt);
      if (dueNow) a.dueSeen = true;
      var countdownDone = !!(a.until && now() >= a.until);
      if (countdownDone) { attendanceSend(); return; }
      if (force || dueNow || now() - a.at >= ATT_EVERY_MS) attendanceCall(false);
    }
    function attendanceCall(sendNow, extra) {
      var a = att();
      a.busy = true;
      var body = Object.assign({ epoch: S.session.epoch, joined: attJoinedMap(S.session), send: !!sendNow, skip: Object.keys(a.skip) }, extra || {});
      return call('attendance', body).then(function (r) {
        a.busy = false; a.at = now(); a.err = '';
        if (r && r.taken) { a.data = r; a.skew = Number(r.now) ? Number(r.now) - now() : 0; }
        else a.data = r || null;
        if (sendNow) {
          a.until = 0;
          var nm = function (ids) { return namesWords((ids || []).map(function (id) { var x = (r.students || []).filter(function (s) { return s.id === id; })[0]; return x ? x.name : ''; })); };
          if (r && r.sent && r.sent.length) say('✉ Emailed the parents of ' + nm(r.sent) + ': not joined yet.');
          else if (r && r.taken) say('Nobody left to email — everyone is here or already told.');
          if (r && r.noEmail && r.noEmail.length) say('No parent email on file for ' + nm(r.noEmail) + ' — add one in the office.');
        }
        attendancePlan();
        paintAttBanner();
        if (S.tab === 'people') paintSide(true); else paintTabs();
        return r;
      }, function (e) {
        a.busy = false; a.at = now(); a.err = (e && e.message) || 'The class list could not be checked.';
        if (sendNow) { a.until = 0; say('The parents could not be emailed: ' + a.err); }
        paintAttBanner();
      });
    }
    function attendanceSend() {
      var a = att();
      a.until = 0;
      stopAttTimer();
      return attendanceCall(true);
    }
    // After each check: start the minute's countdown when it is due (automatic).
    function attendancePlan() {
      var a = att(), d = a.data;
      if (!d || !d.taken || d.mode === 'off' || attNow() < d.dueAt) { a.until = 0; stopAttTimer(); return; }
      var pend = attPending(d, a.skip, attJoinedMap(S.session));
      if (!pend.length) { a.until = 0; stopAttTimer(); return; }
      if (d.mode === 'auto' && !a.held && !a.until) a.until = now() + ATT_COUNTDOWN_MS;
      if (a.until) startAttTimer();
    }
    function startAttTimer() {
      var a = att();
      if (a.timer) return;
      a.timer = setInterval(function () {
        if (!attOn()) { stopAttTimer(); return; }
        if (a.until && now() >= a.until) { attendanceSend(); return; }
        paintAttBanner();
      }, 1000);
    }
    function stopAttTimer() { var a = S.att; if (a && a.timer) { clearInterval(a.timer); a.timer = 0; } }
    function markHere(id, name) {
      var a = att();
      delete a.skip[id];
      say(name + ' is marked as here.');
      return attendanceCall(false, { here: [id] });
    }
    // The banner over the class, top left: who is missing and what happens next.
    function paintAttBanner() {
      if (!S.stage || S.role !== 'teacher') return;
      if (!S.attBox) { S.attBox = el('div', 'vcAttBanner'); S.attBox.setAttribute('role', 'status'); }
      if (S.attBox.parentNode !== S.stage) S.stage.appendChild(S.attBox);
      var box = S.attBox;
      clear(box);
      var a = att(), d = a.data;
      var pend = d ? attPending(d, a.skip, attJoinedMap(S.session)) : [];
      var sig = pend.map(function (r) { return r.id; }).join(',');
      var show = !!(d && d.taken && d.mode !== 'off' && attNow() >= d.dueAt && pend.length && a.hidden !== sig);
      box.hidden = !show;
      if (!show) return;
      var mins = Math.max(0, Math.round((attNow() - d.start) / 60000));
      box.appendChild(caption('b', 'vcAttTitle', '⏰ ' + mins + ' min in · not joined yet'));
      var list = el('div', 'vcAttNames');
      pend.forEach(function (r) {
        var chip = el('span', 'vcAttChip');
        chip.appendChild(el('span', null, r.name));
        chip.appendChild(action('vcAttMini', '✋ Here', 'They are in the lesson another way (e.g. on Zoom): mark them here, no email', function () { markHere(r.id, r.name); }));
        chip.appendChild(btn('vcAttMini', 'Skip', 'Do not email this parent', function () { a.skip[r.id] = true; attendancePlan(); paintAttBanner(); }));
        list.appendChild(chip);
      });
      box.appendChild(list);
      var row = el('div', 'vcRow');
      if (a.until) {
        var secs = Math.max(0, Math.ceil((a.until - now()) / 1000));
        box.appendChild(el('p', 'vcAttWhen', 'Their parents are emailed in ' + secs + ' s, from admin@polymathlc.com.sg.'));
        row.appendChild(action('vcPrimary', '✉ Send now', 'Email these parents now', function () { attendanceSend(); }));
        row.appendChild(btn('', 'Wait', 'Stop the countdown — you can still send with the button', function () { a.held = true; a.until = 0; stopAttTimer(); paintAttBanner(); }));
      } else {
        box.appendChild(el('p', 'vcAttWhen', 'Email their parents that their child has not joined (with a one-tap join link)?'));
        row.appendChild(action('vcPrimary', '✉ Email ' + (pend.length === 1 ? 'the parent' : 'their parents'), 'Email these parents now, from admin@', function () { attendanceSend(); }));
        row.appendChild(btn('', 'Not now', 'Hide this until someone else is missing', function () { a.hidden = sig; paintAttBanner(); }));
      }
      box.appendChild(row);
      if (a.err) box.appendChild(el('p', 'vcMuted', a.err));
    }
    // 👥 People: the whole class list for this lesson slot, at the top.
    function paintAttendance(box) {
      var a = att(), d = a.data;
      var sec = el('div', 'vcAttList');
      if (!d) {
        sec.appendChild(el('h4', null, '🙋 Attendance'));
        sec.appendChild(el('p', 'vcMuted', a.err || (S.session && (S.session.slot || S.slot) ? 'Checking the class list…' : 'Pick a lesson slot when you start the class to take attendance.')));
        box.appendChild(sec);
        if (!a.busy && !a.err) attendanceTick(true);
        return sec;
      }
      if (!d.taken) {
        sec.appendChild(el('h4', null, '🙋 Attendance'));
        sec.appendChild(el('p', 'vcMuted', 'No lesson slot was picked for this class, so attendance is not taken.'));
        return box.appendChild(sec);
      }
      var jn = attJoinedMap(S.session);
      var here = d.students.filter(function (r) { return r.here || jn[r.id]; }).length;
      sec.appendChild(el('h4', null, '🙋 Attendance · ' + here + ' of ' + d.students.length + ' here'));
      var when = d.mode === 'off' ? 'Absence emails are off.' : attNow() < d.dueAt
        ? 'Missing children are checked at ' + sgClock(d.dueAt) + (d.mode === 'auto' ? ' and their parents emailed a minute later.' : ' (you choose whether to email).')
        : d.mode === 'auto' ? 'Parents of missing children are emailed automatically.' : 'You choose whether to email parents.';
      sec.appendChild(el('p', 'vcMuted', when + (d.catchUp && d.mode !== 'off' ? ' A catch-up link goes to the parents of anyone still absent when you end the class.' : '')));
      d.students.forEach(function (r) {
        var st = attStatus(r, jn);
        var row = el('div', 'vcAttRow ' + st.cls);
        row.appendChild(el('b', null, r.name));
        row.appendChild(el('span', 'vcAttWord', st.word));
        if (!r.here && !jn[r.id]) row.appendChild(peopleButton('att-' + r.id, 'vcAttMini', '', '✋ Mark here', 'Mark ' + r.name + ' here if they joined another way (e.g. on Zoom)', function () { markHere(r.id, r.name); }));
        sec.appendChild(row);
      });
      sec.appendChild(el('p', 'vcMuted vcAttNote', 'Only the live class is seen: a child on Zoom alone shows as not joined — mark them here. The office can correct any day in 💬 Lesson updates.'));
      return box.appendChild(sec);
    }
    // 🧾 Reports: who was absent, so no one is forgotten (they get the catch-up, not a report).
    function paintAbsentNote(box) {
      var d = (S.closeAtt && S.closeAtt.taken ? S.closeAtt : null) || (S.att && S.att.data && S.att.data.taken ? S.att.data : null);
      if (!d) return;
      var jn = attJoinedMap(S.session);
      var absent = d.students.filter(function (r) { return !r.here && !jn[r.id]; });
      if (!absent.length) return;
      var n = el('div', 'vcAttAbsent');
      n.appendChild(caption('b', null, '🙋 Absent today: ' + namesWords(absent)));
      var caught = absent.filter(function (r) { return r.catchup; });
      n.appendChild(el('p', 'vcMuted', caught.length === absent.length ? 'Their parents were emailed a catch-up link (worksheet, answer key and lesson video on Polymath Online). They have no report for this lesson.'
        : d.catchUp && d.mode !== 'off' ? 'When you end the class their parents are emailed a catch-up link instead of a report.' : 'They have no report for this lesson; the office’s lesson updates and weekly reports say they were absent.'));
      box.appendChild(n);
    }
    // ⚙ On the start card: how absences are handled (kept on the server for every class).
    function paintAttSettings(card, st) {
      var set = (st && st.settings) || {};
      var wrap = el('div', 'vcOpt vcAttOpt');
      wrap.appendChild(caption('span', null, '🙋 Not joined'));
      var after = el('input');
      after.type = 'number'; after.min = '3'; after.max = '45'; after.step = '1'; after.className = 'vcEarly';
      after.value = String(set.absentAfter || 10);
      wrap.appendChild(after);
      wrap.appendChild(el('span', null, 'minutes in:'));
      var mode = el('select', 'vcAttMode');
      [['auto', 'email the parents automatically (1-minute countdown)'], ['ask', 'ask me first'], ['off', 'do nothing']].forEach(function (o) {
        var opt = new Option(o[1], o[0]);
        if ((set.absentMode || 'auto') === o[0]) opt.selected = true;
        mode.appendChild(opt);
      });
      wrap.appendChild(mode);
      var cuLab = el('label', 'vcOpt');
      var cu = el('input'); cu.type = 'checkbox'; cu.checked = set.catchUp !== false;
      cuLab.appendChild(cu);
      cuLab.appendChild(caption('span', null, '📚 When I end the class, email a catch-up link to the parents of every child who was absent'));
      function save(change, words) {
        call('settings', change).then(function (r) {
          S.status = Object.assign({}, S.status || {}, { settings: r.settings });
          say(words(r.settings));
        }, function (e) { say((e && e.message) || 'That setting could not be saved.'); });
      }
      after.addEventListener('change', function () {
        var n = Math.max(3, Math.min(45, Math.round(Number(after.value) || 10)));
        after.value = String(n);
        save({ absentAfter: n }, function (x) { return 'Missing children are now checked ' + x.absentAfter + ' minutes into the lesson.'; });
      });
      mode.addEventListener('change', function () {
        save({ absentMode: mode.value }, function (x) { return x.absentMode === 'auto' ? 'Parents of missing children are emailed automatically.' : x.absentMode === 'ask' ? 'You will be asked before parents are emailed.' : 'Absence emails are off.'; });
      });
      cu.addEventListener('change', function () {
        save({ catchUp: cu.checked }, function (x) { return x.catchUp ? 'A catch-up link goes to absent children’s parents when a class ends.' : 'No catch-up emails when a class ends.'; });
      });
      card.appendChild(wrap);
      card.appendChild(cuLab);
    }
    // 🙋 Earlier absences for a report's "Recent live lessons" (the office's
    // record of each day), loaded once per class.
    function loadAbsences() {
      if (S.absState || typeof env.loadAbsences !== 'function') return;
      S.absState = 'loading';
      Promise.resolve(env.loadAbsences()).then(function (map) {
        S.absences = map && typeof map === 'object' ? map : {};
        S.absState = 'ready';
        if (S.tab === 'reports' || S.mode === 'ended') paintSide();
      }, function () { S.absState = 'failed'; S.absences = {}; });
    }
    function absencesOf(identity) {
      var m = /^r:(.+)$/.exec(String(identity || ''));
      return m && S.absences ? S.absences[m[1]] || [] : [];
    }

    // 🎛 The whole class at once (Zoom's "allow participants to unmute").
    function classControls() {
      var cp = S.classPerms || { mic: false, cam: false };
      var wrap = el('div', 'vcClassCtl');
      wrap.appendChild(el('b', null, 'Whole class'));
      var row = el('div', 'vcRow vcSmall');
      row.appendChild(peopleButton('class-mute', '', '', 'Mute all', 'Mute every student’s microphone now (they may unmute again)', function () {
        call('mute', { all: true }).then(function (r) { say(r.muted ? 'Muted ' + r.muted + ' microphone' + (r.muted === 1 ? '' : 's') + '.' : 'Every student is already muted.'); setTimeout(layout, 400); }, function (e) { say((e && e.message) || 'Could not mute.'); });
      }));
      var micB = peopleButton('class-mic', cp.mic ? 'vcOnLock' : '', '', cp.mic ? 'Let students unmute' : 'Stop students unmuting',
        cp.mic ? 'Students may switch their microphones on again' : 'Mute everyone and keep them muted — let one speak from their tile or a raised hand', function () { setPerm(null, 'mic', cp.mic); });
      // setPerm ignores duplicate requests. Keep the pending control focusable
      // so keyboard users don't lose their place during the two live redraws.
      if (S.permBusy && S.permBusy['*:mic']) micB.setAttribute('aria-disabled', 'true');
      row.appendChild(micB);
      var camB = peopleButton('class-cam', cp.cam ? 'vcOnLock' : '', '', cp.cam ? 'Let students use cameras' : 'Cameras off for all',
        cp.cam ? 'Students may turn their cameras on again' : 'Turn every student’s camera off and keep it off', function () { setPerm(null, 'cam', cp.cam); });
      if (S.permBusy && S.permBusy['*:cam']) camB.setAttribute('aria-disabled', 'true');
      row.appendChild(camB);
      row.appendChild(peopleButton('class-message', '', '', 'Message everyone', 'Write one message to every student here', function () { openChat(CHAT_ALL); }));
      wrap.appendChild(row);
      wrap.appendChild(el('p', 'vcMuted', 'These controls apply to everyone, even when the list is filtered.' +
        (cp.mic ? ' To let one student unmute, choose More on their row.' : '')));
      return wrap;
    }
    /* ---------- 💬 the Messages tab ---------- */
    function paintChat(box) {
      chatState();
      var s = S.session;
      var people = roster(s).filter(function (p) { return p.here || (s.chat[p.identity] || []).length; });
      if (!S.chatWho) S.chatWho = CHAT_ALL;
      var pick = el('div', 'vcChatPick');
      var allB = btn('vcChatWho' + (S.chatWho === CHAT_ALL ? ' on' : ''), '📣 Everyone', 'One message to every student here', function () { S.chatWho = CHAT_ALL; paintSide(); });
      pick.appendChild(allB);
      people.forEach(function (p) {
        var un = unreadOf(p.identity);
        var b = btn('vcChatWho' + (S.chatWho === p.identity ? ' on' : '') + (p.here ? '' : ' away'), p.name, (p.here ? '' : 'Not here now · ') + 'Message ' + p.name, function () { S.chatWho = p.identity; S.chatFocus = true; paintSide(); });
        if (un) b.appendChild(el('span', 'vcBadge', String(un)));
        pick.appendChild(b);
      });
      box.appendChild(pick);
      if (S.mode === 'live') box.appendChild(chatRulesPanel());
      var who = S.chatWho;
      var thread = who === CHAT_ALL ? (s.chat[CHAT_ALL] || []) : (s.chat[who] || []);
      if (who !== CHAT_ALL) S.chatSeen[who] = now();
      var head = el('div', 'vcChatHead');
      head.appendChild(el('b', null, who === CHAT_ALL ? '📣 To everyone here' : '💬 ' + nameOf(who)));
      if (who !== CHAT_ALL && S.session.people[who] && !S.session.people[who].here) head.appendChild(el('span', 'vcTag warn', 'not here now'));
      box.appendChild(head);
      var lines = el('div', 'vcChatLines');
      if (!thread.length) lines.appendChild(el('p', 'vcMuted', who === CHAT_ALL ? 'A message here pops up on every student’s screen.' : 'Only ' + nameOf(who) + ' sees what you write here, and they can reply.'));
      if (S.mode !== 'live') box.appendChild(caption('p', 'vcQmsgPrivate', peersOpen(S.chatRules) ? '👥 Students may message each other; you get a copy.' : '🔒 Students can only message you — never each other.'));
      thread.forEach(function (m) {
        var row = el('div', 'vcChatLine ' + (m.f === 't' ? 'me' : 'them') + (m.p ? ' peer' : ''));
        if (m.p) row.appendChild(el('span', 'vcChatTo', '👥 to ' + nameOf(m.p)));
        row.appendChild(chatTextNode(m.x));
        row.appendChild(el('span', 'vcChatWhen', new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
        lines.appendChild(row);
      });
      box.appendChild(lines);
      if (S.mode === 'live') {
        var form = el('div', 'vcChatForm');
        var input = el('input', 'vcChatInput');
        input.type = 'text'; input.maxLength = CHAT.chars; input.autocomplete = 'off';
        input.placeholder = who === CHAT_ALL ? 'Message everyone' : 'Message ' + nameOf(who);
        input.setAttribute('aria-label', input.placeholder);
        input.value = S.chatDraft && S.chatDraft.who === who ? S.chatDraft.x : '';
        input.addEventListener('input', function () { S.chatDraft = { who: who, x: input.value }; });
        var go = btn('vcPrimary', 'Send', null, function () {
          if (who !== CHAT_ALL && !(S.session.people[who] && S.session.people[who].here)) { say(nameOf(who) + ' is not in the class right now.'); return; }
          if (who === CHAT_ALL && !presentStudents().length) { say('Nobody is in the class yet.'); return; }
          if (sendChat(who, input.value)) { S.chatDraft = null; S.chatFocus = true; paintSide(); }
        });
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go.click(); } });
        form.appendChild(input); form.appendChild(go);
        box.appendChild(form);
        // Quick lines a teacher sends a lot.
        var quick = el('div', 'vcChatQuick');
        QUICK_MSGS.forEach(function (x) {
          quick.appendChild(btn('vcChip', x, 'Send this', function () { input.value = x; go.click(); }));
        });
        box.appendChild(quick);
        if (S.chatFocus) { S.chatFocus = false; setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (e) {} }, 20); }
      }
      setTimeout(function () { lines.scrollTop = lines.scrollHeight; }, 0);
      layout();
    }

    // The roster is a teacher-only view. Filtering it never changes a recipient,
    // the raised-hand queue, attendance, class permissions or the lesson record.
    function peoplePanel() {
      if (!S.peoplePanel || S.peoplePanel.epoch !== S.session.epoch) {
        S.peoplePanel = { epoch: S.session.epoch, query: '', scope: 'all', section: '', expanded: new Set(), target: '' };
      }
      return S.peoplePanel;
    }
    function peopleName(text) {
      return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
    }
    function peopleButton(key, cls, glyph, text, title, action) {
      var b = btn(cls, text, title, action);
      if (glyph) withIcon(b, glyph);
      if (title && text && !title.toLowerCase().includes(text.toLowerCase())) {
        b.setAttribute('aria-label', text + ' · ' + title);
      }
      // Keep focus tied to the action and the person, never the row number.
      b.peopleKey = key;
      return b;
    }
    function handWait(since) {
      var seconds = Math.max(0, Math.round((now() - since) / 1000));
      return seconds < 60 ? seconds + ' s' : secondsWords(seconds);
    }
    function updatePeopleWaitTimes() {
      if (S.mode !== 'live' || S.tab !== 'people' || !S.sideBody) return;
      S.sideBody.querySelectorAll('.vcHandWait').forEach(function (clock) {
        clock.textContent = handWait(clock.raisedAt);
      });
    }
    function rememberPeopleFocus(box) {
      var active = document.activeElement;
      peoplePanel().focus = box.contains(active) ? active.peopleKey : '';
    }
    function refreshPeopleSearch() {
      var field = document.activeElement;
      if (!S.sideBody || !S.sideBody.contains(field) || !field.refreshPeople) return false;
      // Keep the actual input, selection and IME composition alive while a hand
      // goes up or a student joins. Keep the field in place if the queue grows.
      var before = field.getBoundingClientRect().top;
      field.refreshPeople();
      S.sideBody.scrollTop += field.getBoundingClientRect().top - before;
      return true;
    }
    function paintPeople(box) {
      var view = peoplePanel();
      var jump = S.focusPerson;
      if (jump) {
        // A tile's More button must always lead to that specific student's row.
        S.focusPerson = '';
        view.target = jump;
        view.query = ''; view.scope = 'all';
        view.expanded.add(jump);
      }
      box.classList.add('vcPeoplePanel');
      var live = el('div', 'vcPeopleLive');
      var tools = el('div', 'vcPeopleTools');
      var find = el('div', 'vcPeopleFind');
      var input = el('input', 'vcPeopleSearch');
      input.type = 'search'; input.placeholder = 'Find a student';
      input.setAttribute('aria-label', 'Find a student by name');
      input.value = view.query; input.autocomplete = 'off'; input.spellcheck = false;
      input.peopleKey = 'search';
      var clearName = peopleButton('clear', 'vcPeopleClear', 'close', '', 'Clear name search', function () {
        input.value = ''; filter(); input.focus();
      });
      find.append(icon('search'), input, clearName);
      var scopes = el('div', 'vcPeopleScopes');
      scopes.setAttribute('role', 'group');
      scopes.setAttribute('aria-label', 'Filter students by attendance in this room');
      var choices = [['all', 'All'], ['here', 'Here'], ['left', 'Left']];
      choices.forEach(function (choice) {
        var b = peopleButton('scope-' + choice[0], 'vcPeopleScope', '', choice[1], '', function () {
          view.scope = choice[0]; filter();
        });
        b.appendChild(el('span'));
        scopes.appendChild(b);
      });
      var status = el('p', 'vcPeopleCount');
      status.setAttribute('role', 'status');
      tools.append(find, scopes, status);
      var list = el('div', 'vcPeople');
      list.setAttribute('role', 'list');
      list.setAttribute('aria-label', 'Students who joined this lesson');
      var empty = el('div', 'vcPeopleEmpty');
      empty.append(el('span', '', 'No students match these filters.'), peopleButton('reset', '', '', 'Show all students', '', function () {
        input.value = ''; view.scope = 'all'; filter(); input.focus();
      }));
      box.append(live, tools, list, empty);
      var people;
      function filter() {
        view.query = input.value;
        var terms = peopleName(view.query).split(' ');
        clearName.hidden = !view.query;
        var matched = 0, here = 0;
        people.forEach(function (p, i) {
          var name = peopleName(p.name);
          var show = (view.scope === 'all' || p.here === (view.scope === 'here')) &&
            terms.every(function (term) { return name.includes(term); });
          list.children[i].hidden = !show;
          if (show) matched++;
          if (p.here) here++;
        });
        var counts = [people.length, here, people.length - here];
        choices.forEach(function (choice, i) {
          var b = scopes.children[i];
          b.setAttribute('aria-pressed', String(view.scope === choice[0]));
          b.lastChild.textContent = counts[i];
        });
        var words = (view.query || view.scope !== 'all' ? matched + ' of ' + people.length + (people.length === 1 ? ' student shown' : ' students shown') :
          here + ' here now · ' + people.length + ' joined this lesson');
        if (status.textContent !== words) status.textContent = words;
        empty.hidden = !people.length || !!matched;
        list.hidden = !matched;
      }
      function draw() {
        people = roster(S.session);
        clear(live); clear(list);
        paintPeopleLive(live, people, view, input);
        paintPeopleRows(list, people, view);
        tools.hidden = !people.length;
        filter();
      }
      input.refreshPeople = draw;
      input.addEventListener('input', filter);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && input.value && !e.isComposing) {
          e.preventDefault(); e.stopPropagation();
          input.value = ''; filter();
        }
      });
      draw();
      var key = jump ? 'more-' + jump : view.focus;
      view.focus = '';
      if (key) {
        var focus = Array.from(box.querySelectorAll('button,input')).find(function (b) {
          return b.peopleKey === key && !b.disabled && !b.closest('[hidden]');
        });
        if (!focus) focus = box.querySelector('.vcHandsBox h4, .vcPeopleSections button') || input;
        focus.focus({ preventScroll: true });
        if (jump) (focus.closest('.vcPerson') || focus).scrollIntoView({ block: 'nearest' });
      }
    }
    function paintPeopleLive(box, people, view, search) {
      var s = S.session;
      var handIds = Object.keys(S.hands).sort(function (a, b) { return S.hands[a] - S.hands[b]; });
      if (handIds.length) {
        var hb = el('section', 'vcHandsBox');
        var heading = el('h4', '', 'Hands up · ' + handIds.length);
        heading.tabIndex = -1;
        withIcon(heading, 'hand');
        var head = el('div', 'vcRow');
        head.appendChild(heading);
        if (handIds.length > 2 && people.length) {
          head.appendChild(peopleButton('jump-search', 'vcHandFind', 'search', 'Find', 'Find a student below the queue', function () {
            search.focus(); search.scrollIntoView({ block: 'center' });
          }));
        }
        hb.appendChild(head);
        handIds.forEach(function (id, i) {
          var name = (s.people[id] || {}).name || 'Student';
          var row = el('div', 'vcHandRow');
          var title = el('div', 'vcHandTitle');
          var wait = el('span', 'vcMuted vcHandWait', handWait(S.hands[id]));
          wait.raisedAt = S.hands[id];
          title.append(el('span', 'vcHandNumber', i + 1), el('b', '', name), wait);
          row.appendChild(title);
          row.appendChild(peopleButton('speak-' + id, 'vcPrimary', '', 'Let them speak', 'Let ' + name + ' speak by asking them to unmute', function () { letSpeak(id); }));
          row.appendChild(peopleButton('quick-' + id, 'vcAnsMsg', '', 'Message', 'Message ' + name + ' privately', function (ev) { openQuickMsg(id, ev.currentTarget); }));
          row.appendChild(peopleButton('down-' + id, '', '', 'Hand down', 'Lower the hand of ' + name, function () { lowerHand(id); }));
          hb.appendChild(row);
        });
        box.appendChild(hb);
      }
      var sections = el('div', 'vcPeopleSections');
      if (people.length) box.appendChild(sections);
      var attendance = paintAttendance(box);
      var controls = S.mode === 'live' && people.length ? classControls() : null;
      var attBtn = peopleButton('attendance', '', 'check', 'Attendance', '', function () { toggle('attendance'); });
      var classBtn = peopleButton('class', '', 'people', 'Whole class', '', function () { toggle('class'); });
      function toggle(section) {
        if (section) view.section = view.section === section ? '' : section;
        attendance.hidden = !!people.length && view.section !== 'attendance';
        attBtn.setAttribute('aria-expanded', String(!attendance.hidden));
        if (controls) {
          controls.hidden = view.section !== 'class';
          classBtn.setAttribute('aria-expanded', String(!controls.hidden));
        }
      }
      if (people.length) {
        attBtn.appendChild(icon('down')); sections.appendChild(attBtn);
        if (controls) { classBtn.appendChild(icon('down')); sections.appendChild(classBtn); }
      }
      if (controls) box.appendChild(controls);
      function onSectionKey(e) {
        if (e.key !== 'Escape' || !view.section) return;
        e.stopPropagation();
        var b = view.section === 'attendance' ? attBtn : classBtn;
        toggle(view.section); b.focus();
      }
      sections.addEventListener('keydown', onSectionKey);
      attendance.addEventListener('keydown', onSectionKey);
      if (controls) controls.addEventListener('keydown', onSectionKey);
      toggle();
      // ✅ ❌ 🐢 🐇 ☕ v1.229.0: what the children are saying, and who.
      var tally = statusTally(S.statuses);
      if (tally.length) {
        var sb = el('div', 'vcStatusBox');
        var sh = el('div', 'vcRow');
        sh.appendChild(el('h4', null, 'What the class is saying'));
        sh.appendChild(el('span', 'vcBarGap'));
        sh.appendChild(peopleButton('clear-status', '', '', 'Clear all', 'Clear every child’s ✅ ❌ 🐢 🐇 ☕ (ask a new yes/no question)', clearStatuses));
        sb.appendChild(sh);
        tally.forEach(function (x) {
          var who = Object.keys(S.statuses).filter(function (id) { return S.statuses[id].s === x.s; }).map(function (id) { return (s.people[id] || {}).name || 'Student'; });
          var r = el('div', 'vcStatusLine');
          r.appendChild(el('b', null, x.icon + ' ' + x.word + ' · ' + x.n));
          r.appendChild(el('span', 'vcMuted', who.join(', ')));
          sb.appendChild(r);
        });
        box.appendChild(sb);
      }
      if (!people.length) {
        box.appendChild(el('p', 'vcMuted vcEmptySide', 'Nobody has joined yet. Share the class link, or ask the students to press 🎥 Live class in Ans Key.'));
      }
    }
    function paintPeopleRows(list, people, view) {
      var s = S.session;
      people.forEach(function (p) {
        var r = participation(s, p.identity, now());
        var row = el('div', 'vcPerson' + (p.here ? '' : ' away') + (view.target === p.identity ? ' focus' : ''));
        row.setAttribute('role', 'listitem');
        var top = el('div', 'vcAnsTop');
        var avatar = el('span', 'vcPersonInitials', initials(p.name));
        avatar.setAttribute('aria-hidden', 'true');
        top.appendChild(avatar);
        top.appendChild(el('b', null, p.name));
        top.appendChild(el('span', 'vcPresence ' + (p.here ? 'here' : 'gone'), p.here ? 'Here' : 'Left'));
        if (p.kind === 'trial') top.appendChild(el('span', 'vcTag', 'Trial'));
        if (p.kind === 'makeup') top.appendChild(el('span', 'vcTag', 'Make-up' + (p.home ? ' · ' + p.home : '')));
        if (p.kind === 'demo') top.appendChild(el('span', 'vcTag demo', DEMO_LABEL));
        if (p.via === 'zoom') top.appendChild(el('span', 'vcTag zoom', 'Zoom'));
        if (S.removed[p.identity]) top.appendChild(el('span', 'vcTag warn', 'Removed'));
        row.appendChild(top);
        var q = S.quality[p.identity];
        var pf = performance(s, p.identity, now());
        row.appendChild(el('p', 'vcMuted', r.minutes + ' min · ' + (r.asked ? r.answered + '/' + r.asked + ' answered' : 'No questions yet') + (r.marked ? ' · ' + r.right + '/' + r.marked + ' correct' : '') +
          (p.hands ? ' · ' + p.hands + ' hand raise' + (p.hands === 1 ? '' : 's') : '') +
          (pf && pf.focusPct != null ? ' · ' + pf.focusPct + '% focus' : '') + (q && p.here ? ' · ' + q : '')));
        var lv = leaveSummary(s, p.identity, now());
        if (lv && (lv.count || lv.awayNow)) {
          row.appendChild(el('p', 'vcOutFlag', (lv.awayNow ? 'Away from the lesson now · ' : '') + 'Left the screen ' + lv.count + '× (' + secondsWords(Math.round(lv.totalMs / 1000)) + ')' +
            (lv.flagged ? ' · ' + lv.flagged + ' answer' + (lv.flagged === 1 ? '' : 's') + ' after leaving' : '')));
        }
        if (S.mode === 'live') {
          // 🎛 v1.228.0: every control for this one student, in words.
          var acts = el('div', 'vcRow vcSmall vcPersonCtl');
          var extra = el('div', 'vcPersonExtra');
          extra.hidden = !view.expanded.has(p.identity);
          if (p.here) {
            var pm = permOf(p.identity), micLive = micLiveOf(p.identity), camLive = camLiveOf(p.identity);
            var un = unreadOf(p.identity);
            acts.appendChild(peopleButton('message-' + p.identity, 'vcPrimary', 'chat', 'Message' + (un ? ' (' + un + ')' : ''), 'Message ' + p.name + ' privately' + (un ? ' · ' + un + ' unread' : ''), function () { openChat(p.identity); }));
            if (micLive) acts.appendChild(peopleButton('voice-' + p.identity, '', 'mute', 'Mute now', 'Mute ' + p.name + ' now', function () { muteNow(p.identity, 'microphone'); }));
            else acts.appendChild(peopleButton('voice-' + p.identity, '', 'mic', 'Let them speak', (pm.mic ? 'Ask ' : 'Allow and ask ') + p.name + ' to unmute', function () { letSpeak(p.identity); }));
            var more = peopleButton('more-' + p.identity, 'vcPersonMore', 'more', '', 'More controls for ' + p.name, function () {
              extra.hidden = !extra.hidden;
              if (extra.hidden) view.expanded.delete(p.identity);
              else view.expanded.add(p.identity);
              more.setAttribute('aria-expanded', String(!extra.hidden));
            });
            more.setAttribute('aria-expanded', String(!extra.hidden));
            more.appendChild(el('span', 'vcPersonMoreWord', 'More'));
            acts.appendChild(more);
            acts.addEventListener('keydown', function (e) {
              if (e.key !== 'Escape' || extra.hidden) return;
              e.stopPropagation(); more.click(); more.focus();
            });
            extra.appendChild(peopleButton('mic-' + p.identity, pm.mic ? '' : 'vcOnLock', '', pm.mic ? 'Stop unmuting' : 'Allow unmuting',
              pm.mic ? 'Stop ' + p.name + ' from unmuting' : 'Allow ' + p.name + ' to unmute', function () { setPerm(p.identity, 'mic', !pm.mic); }));
            if (camLive) extra.appendChild(peopleButton('camoff-' + p.identity, '', '', 'Camera off', 'Turn off the camera for ' + p.name + ' (they may turn it on again)', function () { muteNow(p.identity, 'camera'); }));
            extra.appendChild(peopleButton('camera-' + p.identity, pm.cam ? '' : 'vcOnLock', '', pm.cam ? 'Stop camera' : 'Allow camera',
              pm.cam ? 'Turn the camera off for ' + p.name + ' and keep it off' : 'Let ' + p.name + ' turn their camera on', function () { setPerm(p.identity, 'cam', !pm.cam); }));
            extra.appendChild(peopleButton('ask-' + p.identity, '', '', 'Ask just them', 'Write a question for ' + p.name + ' only', function () {
              var c = S.compose || (S.compose = blankCompose(S.prefs.lastKind));
              c.to = 'some'; c.pick = {}; c.pick[p.identity] = true;
              S.tab = 'ask'; paintSide();
            }));
          }
          if (!S.removed[p.identity]) {
            if (p.here) extra.appendChild(peopleButton('remove-' + p.identity, 'vcDanger', '', 'Remove', 'Remove ' + p.name + ' from this class', function () {
              if (!root.confirm('Take ' + p.name + ' out of the class? They cannot join again unless you let them back in.')) return;
              call('remove', { identity: p.identity }).then(function () { S.removed[p.identity] = true; say(p.name + ' was taken out of the class.'); paintSide(); }, function (e) { say((e && e.message) || 'Could not remove them.'); });
            }));
          } else {
            acts.appendChild(peopleButton('readmit-' + p.identity, '', '', 'Let back in', 'Allow ' + p.name + ' to join again', function () {
              call('readmit', { identity: p.identity }).then(function () { delete S.removed[p.identity]; say(p.name + ' may join again.'); paintSide(); }, function (e) { say((e && e.message) || 'Could not let them in.'); });
            }));
          }
          if (extra.childNodes.length) acts.appendChild(extra);
          if (acts.childNodes.length) row.appendChild(acts);
        }
        list.appendChild(row);
      });
    }

    /* ---------- 🧾 Reports: one summary per student, for the parent ---------- */
    function centreName() { return typeof env.centre === 'function' ? env.centre() : 'Polymath Learning Centre'; }
    /* 📈 The progress book (v1.216.0): one small summary per child per
       lesson, kept by the glue (users/{teacher}/liveClassProgress/main), so a
       report can show the child's recent live lessons. It is loaded before
       it is ever written, so a slow read can never overwrite it with an
       empty book. */
    function loadProgress() {
      if (S.progressState || typeof env.loadProgress !== 'function') return;
      S.progressState = 'loading';
      Promise.resolve(env.loadProgress()).then(function (book) {
        S.progress = book && typeof book === 'object' ? book : { v: 1, students: {} };
        S.progressState = 'ready';
        updateProgress(true);
        if (S.tab === 'reports' || S.mode === 'ended') paintSide();
      }, function () { S.progressState = 'failed'; });
    }
    function updateProgress(force) {
      if (S.reviewing || S.progressState !== 'ready' || !S.session || typeof env.saveProgress !== 'function') return;
      if (!force && now() - (S.progressSavedAt || 0) < 60000) return;
      S.progressSavedAt = now();
      S.progress = progressMerge(S.progress, S.session, S.session.endedAt || now());
      Promise.resolve(env.saveProgress(S.progress)).catch(function () {});
    }
    function historyOf(identity) {
      loadAbsences();
      var hist = S.progressState === 'ready' ? historyFor(S.progress, identity, S.session.epoch, 8).filter(function (item) { return item.e < S.session.epoch; }) : [];
      return historyWithAbsences(hist, absencesOf(identity), S.session.startedAt || now(), 5);
    }
    function reportFor(identity) {
      var r = S.reports[identity];
      if (r && r.edited) return r.text;
      return reportText(S.session, identity, S.session.endedAt || now(), centreName(), historyOf(identity));
    }
    function paintFeedback(wrap, p) {
      var record = participation(S.session, p.identity, S.session.endedAt || now());
      if (!record || !record.rows.length) return;
      var detail = el('details', 'vcArchive vcFeedback');
      detail.open = S.reviewing;
      detail.appendChild(el('summary', null, 'Review ' + record.rows.length + (record.rows.length === 1 ? ' question' : ' questions') + ' & marking'));
      var list = el('div', 'vcArchiveList');
      function draw() {
        if (!detail.open || list.childNodes.length) return;
        record.rows.forEach(function (row) {
          var q = row.q, e = row.entry;
          var item = el('section', 'vcQuestionRecord');
          var bar = el('div', 'vcRow');
          bar.appendChild(el('b', null, 'Q' + q.n + ' · ' + KIND_LABEL[q.kind]));
          if (!S.demo && env.pastLessons) bar.appendChild(saveQuestionButton(q));
          item.appendChild(bar);
          item.appendChild(el('p', 'vcRecordText', feedbackPrompt(q)));
          function picture(ref, caption) {
            var pic = el('img', 'vcRecordPic');
            pic.alt = caption;
            photoFor(ref, pic);
            pic.addEventListener('click', function () { if (S.images[ref]) openBigPhoto(S.images[ref]); });
            item.appendChild(pic);
          }
          if (studentImageRef(q)) picture(q.img.ref, 'Question');
          feedbackDetail(row, S.session.endedAt).forEach(function (line) { item.appendChild(el('p', 'vcRecordText', line)); });
          if (row.photo) picture(e.ph, 'Photo of working');
          if (e) {
            var log = [];
            if (e.auto != null) log.push('Answer key ' + markWord(e.auto));
            if (e.ai) log.push('AI ' + markWord(provisionalOf(e)) + ' ' + (e.ai.why || ''));
            if (e.ok != null) log.push('Final mark ' + markWord(e.ok));
            if (log.length) item.appendChild(el('p', 'vcMuted', 'Marking record · ' + log.join(' · ')));
            (e.attempts || []).forEach(function (attempt, i) {
              var line = 'Earlier answer ' + (i + 1) + ' · ' + answerText(q, attempt.v) + ' ' + markWord(markOf(attempt));
              if (attempt.ai && attempt.ai.why) line += ' · ' + attempt.ai.why;
              if (attempt.comment) line += ' · ' + attempt.comment;
              item.appendChild(el('p', 'vcRecordText vcMuted', line));
              if (attempt.ph) picture(attempt.ph, 'Earlier working');
            });
          }
          list.appendChild(item);
        });
      }
      detail.appendChild(list); detail.addEventListener('toggle', draw); wrap.appendChild(detail); draw();
    }

    async function inlinePicture(picture, epoch, images) {
      var data = images[picture.ref] || (env.loadPhoto && await env.loadPhoto(epoch, picture.ref));
      if (!validImage(data)) throw new Error('Unable to load ' + picture.label + '. Retry when the picture is available.');
      // Keep the full original in the lesson. Only scale the email copy.
      if (data.length > 330000 || data.indexOf('data:image/webp') === 0) {
        var image = new Image();
        image.src = data;
        await image.decode();
        var canvas = document.createElement('canvas');
        for (var max = 1200; max >= 400; max -= 200) {
          var scale = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight));
          canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
          data = canvas.toDataURL('image/jpeg', 0.78);
          if (data.length <= 330000) break;
        }
      }
      return { cid: picture.cid, mime: data.split(';')[0].slice(5), data: data.split(',')[1] };
    }
    // 📈 The measures for one child, as the teacher sees them before sending.
    function perfPanel(p) {
      var f = performance(S.session, p.identity, S.session.endedAt || now());
      var box = el('div', 'vcPerf');
      if (!f) return box;
      var tile = function (label, value, word) {
        var t = el('div', 'vcPerfTile');
        t.appendChild(el('span', 'vcPerfLabel', label));
        t.appendChild(el('b', null, value));
        if (word) t.appendChild(el('span', 'vcPerfWord', word));
        box.appendChild(t);
      };
      tile('Time in class', f.minutes + ' min', f.joinedClock ? 'joined ' + f.joinedClock : '');
      tile('Answered', f.asked ? f.answered + '/' + f.asked : '—', levelWord('answered', f.answeredPct));
      tile('Correct', f.scorePct == null ? '—' : f.scorePct + '%', f.scorePct == null ? (f.answered ? 'mark answers to count' : '') : levelWord('score', f.scorePct));
      tile('Answer speed', f.avgSecs == null ? '—' : secondsWords(f.avgSecs), levelWord('speed', f.avgSecs));
      tile('Focus', f.focusPct == null ? '—' : f.focusPct + '%', f.focusPct == null ? (f.via === 'zoom' ? '📱 on Zoom' : 'not measured') : levelWord('focus', f.focusPct) + (f.awayTimes ? ' · left ' + f.awayTimes + '×' : ''));
      tile('Hands', String(f.hands || 0), f.points ? f.points + ' pts' : '');
      // 👀 v1.217.0: every time they left the lesson screen, for the teacher.
      var lv = leaveSummary(S.session, p.identity, S.session.endedAt || now());
      if (lv && lv.count) {
        var lb = el('div', 'vcPerfHist vcLeaves');
        lb.appendChild(caption('span', 'vcPerfLabel', '👀 Left the lesson screen ' + lv.count + '× · ' + secondsWords(Math.round(lv.totalMs / 1000)) + ' in all · longest ' + secondsWords(Math.round(lv.longestMs / 1000))));
        lb.appendChild(el('p', 'vcMuted', lv.list.map(function (x) { return x.clock + (x.now ? ' (still away)' : ' for ' + secondsWords(Math.round(x.ms / 1000))); }).join(' · ')));
        if (lv.flagged) lb.appendChild(caption('p', 'vcOutFlag', '⚠ ' + lv.flagged + ' answer' + (lv.flagged === 1 ? ' was' : 's were') + ' sent after leaving the lesson during that question — see 📋 Answers.'));
        if (lv.photos) lb.appendChild(caption('p', 'vcMuted', '📷 Opened the camera for a photo of their working ' + lv.photos + '× (not counted).'));
        box.appendChild(lb);
      }
      var hist = historyOf(p.identity);
      if (hist.length) {
        var h = el('div', 'vcPerfHist');
        h.appendChild(el('span', 'vcPerfLabel', 'Recent live lessons'));
        historyLines(hist).forEach(function (line) { h.appendChild(el('p', 'vcMuted', line)); });
        var tr = trendOf(hist, f);
        if (tr) h.appendChild(el('p', 'vcPerfTrend ' + tr, tr === 'up' ? '↑ Better than recent lessons' : tr === 'down' ? '↓ Lower than recent lessons' : '→ About the same as recent lessons'));
        box.appendChild(h);
      } else if (S.progressState === 'loading') {
        box.appendChild(el('p', 'vcMuted vcPerfHist', 'Loading recent lessons…'));
      }
      return box;
    }
    function subjectFor(p) {
      return 'Live lesson report — ' + p.name + ' — ' + fmtDate(S.session.startedAt || now());
    }
    function sentOf(identity) { return ((S.session.sent || {})[identity]) || null; }
    function recordSent(identity, to) {
      var sent = Object.assign({}, S.session.sent || {});
      sent[identity] = { at: now(), to: to.slice(0, 4) };
      S.session = Object.assign({}, S.session, { sent: sent });
      saveSoon();
      if (S.mode === 'ended') saveNow();
    }
    function emailsFor(p) {
      if (typeof env.parentEmails !== 'function') return Promise.resolve([]);
      return Promise.resolve(env.parentEmails(p)).then(function (list) {
        return (Array.isArray(list) ? list : []).map(function (x) { return oneLine(x, 200); }).filter(function (x) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x); }).slice(0, 4);
      }, function () { return []; });
    }
    function paintReports(box) {
      var s = S.session;
      var people = roster(s).filter(function (p) { return !S.reviewId || p.identity === S.reviewId; });
      loadProgress();
      updateProgress(false);
      if (!S.reviewId) paintAbsentNote(box);
      if (people.length && !S.reviewId) paintLearnNote(box);
      if (!people.length) {
        box.appendChild(el('p', 'vcMuted vcEmptySide', 'Each student who joins gets a summary here: time in class, every answer, marks and hands raised — ready to send to their parent.'));
        return;
      }
      var intro = el('div', 'vcRepIntro');
      intro.appendChild(el('p', 'vcMuted', 'Each family receives only their child’s questions, answers, final marks and feedback. Large picture reports may arrive in numbered parts.'));
      var allRow = el('div', 'vcRow vcSmall');
      allRow.appendChild(action('', '⧉ Copy all', 'Copy every report', function () {
        copyText(people.map(function (p) { return reportFor(p.identity); }).join('\n\n— — —\n\n')).then(function () { say('Every report copied.'); });
      }));
      if (typeof env.sendEmail === 'function' && !S.demo) allRow.appendChild(action('vcPrimary', '✉ Send to every parent', null, function () { sendAll(people); }));
      if (!S.reviewId) intro.appendChild(allRow);
      if (S.demo) intro.appendChild(el('p', 'vcNote vcDemoNote', DEMO_WORDS.email));
      box.appendChild(intro);

      var list = el('div', 'vcRepList');
      people.forEach(function (p) {
        var r = participation(s, p.identity, s.endedAt || now());
        var open = S.reportOpen === p.identity;
        var sent = sentOf(p.identity);
        var row = el('div', 'vcRep' + (open ? ' open' : ''));
        var head = btn('vcRepHead', '', null, function () { S.reportOpen = open ? '' : p.identity; paintSide(); });
        head.appendChild(el('b', null, p.name));
        if (p.kind !== 'roster') head.appendChild(el('span', 'vcTag' + (p.kind === 'demo' ? ' demo' : ''), p.kind === 'trial' ? 'Trial' : p.kind === 'demo' ? DEMO_LABEL : 'Make-up'));
        head.appendChild(el('span', 'vcRepLine', participationLine(r)));
        var pf = performance(s, p.identity, s.endedAt || now());
        if (pf) {
          var chips = [];
          if (pf.scorePct != null) chips.push('✓ ' + pf.scorePct + '%');
          if (pf.avgSecs != null) chips.push('⏱ ' + secondsWords(pf.avgSecs));
          if (pf.focusPct != null) chips.push('👀 ' + pf.focusPct + '%');
          var lvc = leaveSummary(s, p.identity, s.endedAt || now());
          if (lvc && lvc.count) chips.push('left ' + lvc.count + '×' + (lvc.flagged ? ' ⚠ ' + lvc.flagged : ''));
          if (chips.length) head.appendChild(el('span', 'vcRepChips', chips.join('  ·  ')));
        }
        if (sent) head.appendChild(el('span', 'vcTag ok', '✓ queued ' + new Date(sent.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
        row.appendChild(head);
        if (open) row.appendChild(reportEditor(p));
        list.appendChild(row);
      });
      box.appendChild(list);
    }
    function reportEditor(p) {
      var wrap = el('div', 'vcRepBody');
      var id = p.identity;
      wrap.appendChild(perfPanel(p));
      paintFeedback(wrap, p);
      var noteLab = el('label', 'vcField');
      noteLab.appendChild(el('span', null, 'Your note to the parent (optional)'));
      var note = el('input'); note.type = 'text'; note.value = (S.session.notes || {})[id] || '';
      note.placeholder = 'e.g. Asked a great question about magnets today.';
      noteLab.appendChild(note);
      wrap.appendChild(noteLab);
      var taLab = el('label', 'vcField');
      taLab.appendChild(el('span', null, 'The report'));
      var ta = el('textarea', 'vcRepText'); ta.rows = 12; ta.value = reportFor(id);
      taLab.appendChild(ta);
      wrap.appendChild(taLab);
      note.addEventListener('input', function () {
        var notes = Object.assign({}, S.session.notes || {}); notes[id] = oneLine(note.value, 400);
        S.session = Object.assign({}, S.session, { notes: notes });
        saveSoon();
        if (!(S.reports[id] && S.reports[id].edited)) ta.value = reportFor(id);
      });
      ta.addEventListener('input', function () {
        S.reports[id] = { edited: true, text: ta.value };
        S.session.reportEdits = S.reports;
        saveSoon();
      });
      var toLab = el('label', 'vcField');
      toLab.appendChild(el('span', null, 'Parent’s email'));
      var to = el('input'); to.type = 'text'; to.placeholder = 'Loading the family’s email…';
      toLab.appendChild(to);
      wrap.appendChild(toLab);
      emailsFor(p).then(function (list) {
        if (!to.value) to.value = list.join(', ');
        to.placeholder = list.length ? '' : (p.kind === 'trial' ? 'A trial student has no family on file — type the parent’s email' : 'No email on file — type the parent’s email');
      });
      var row = el('div', 'vcRow');
      row.appendChild(action('', '⧉ Copy', null, function () { copyText(ta.value).then(function () { say('Report copied.'); }); }));
      if (S.reports[id] && S.reports[id].edited) row.appendChild(btn('', '↺ Rebuild', 'Throw away your edits and build the report again', function () { delete S.reports[id]; saveSoon(); ta.value = reportFor(id); paintSide(); }));
      if (S.sending[id]) row.appendChild(el('span', 'vcMuted', 'Preparing email…'));
      else if (typeof env.sendEmail === 'function') {
        // A copy to the teacher's own inbox first, to see exactly what the parent will get.
        row.appendChild(btn('', '✉ Test to me', 'Email this report to yourself only, to check it before a parent sees it', function () {
          sendOne(p, [], ta.value, true);
        }));
        if (!S.demo) row.appendChild(action('vcPrimary', '✉ Send to parent', 'Email this report to the parent', function () {
          var addrs = to.value.split(/[,;\s]+/).map(function (x) { return x.trim(); }).filter(function (x) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x); }).slice(0, 4);
          if (!addrs.length) { say('Type the parent’s email first.'); to.focus(); return; }
          if (!root.confirm('Send ' + p.name + '’s report to ' + addrs.join(', ') + '?')) return;
          sendOne(p, addrs, ta.value);
        }));
      }
      wrap.appendChild(row);
      return wrap;
    }
    async function sendOne(p, addrs, text, test) {
      if (!isTeacher() || !S.session || (S.demo && !test) || S.sending[p.identity]) return false;
      var s = S.session, id = p.identity, view = S.sending, cache = S.images;
      var rows = participation(s, id, s.endedAt || now()).rows;
      if (rows.some(function (r) { return S.aiq[r.q.id] || S.aiMarking[r.q.id]; })) {
        say('Marking is still in progress. Send once the marks are ready.'); return false;
      }
      var subject = subjectFor(p), history = historyOf(id);
      var edited = S.reports[id] && S.reports[id].edited ? text : null;
      var key = (test ? 'test-' : 'parent-') + id;
      var request = S.mailAttempts[key] || (S.mailAttempts[key] = randomId('mail'));
      view[id] = true;
      updateProgress(true);
      paintSide(true);
      try {
        var pictures = {};
        for (var row of rows) {
          for (var picture of feedbackPictures(row)) {
            pictures[picture.cid] = await inlinePicture(picture, s.epoch, cache);
          }
        }
        var parts = feedbackParts(s, id, s.endedAt || now(), centreName(), history, pictures, edited);
        for (var i = 0; i < parts.length; i++) {
          if (!isTeacher() || view !== S.sending || (S.demo && !test)) throw new Error('The lesson changed. Reopen the report to continue.');
          var suffix = parts.length > 1 ? ' (' + (i + 1) + '/' + parts.length + ')' : '';
          await env.sendEmail(Object.assign(parts[i], {
            to: addrs, test: !!test, subject: (test ? '[Test] ' : '') + subject + suffix,
            rosterId: p.rosterId || '', epoch: s.epoch, requestId: request + '-' + i
          }));
        }
        if (view !== S.sending) return true;
        delete S.mailAttempts[key];
        if (!test) recordSent(id, addrs);
        say(test ? '✓ Test queued for your inbox.' : '✓ Queued ' + p.name + '’s report.');
        return true;
      } catch (e) {
        say('The report could not be sent. ' + (e.message || e));
        return false;
      } finally {
        delete view[id];
        if (view === S.sending) paintSide(true);
      }
    }
    function sendAll(people) {
      var view = S.sending;
      Promise.all(people.map(function (p) { return emailsFor(p).then(function (list) { return { p: p, to: list }; }); })).then(function (rows) {
        if (view !== S.sending || !isTeacher() || S.demo) return;
        var ready = rows.filter(function (r) { return r.to.length && !view[r.p.identity] && !sentOf(r.p.identity); });
        var missing = rows.filter(function (r) { return !r.to.length; }).map(function (r) { return r.p.name; });
        if (!ready.length) { say(missing.length ? 'No emails on file for ' + missing.join(', ') + '.' : 'Every report has been sent already.'); return; }
        var msg = 'Send ' + ready.length + ' report' + (ready.length === 1 ? '' : 's') + ' to the parents of ' + ready.map(function (r) { return r.p.name; }).join(', ') + '?' +
          (missing.length ? '\n\nNo email on file (not sent): ' + missing.join(', ') : '');
        if (!root.confirm(msg)) return;
        var chain = Promise.resolve(0);
        ready.forEach(function (r) {
          chain = chain.then(function (n) {
            if (view !== S.sending || !isTeacher() || S.demo || sentOf(r.p.identity)) return n;
            return sendOne(r.p, r.to, reportFor(r.p.identity)).then(function (ok) { return n + (ok ? 1 : 0); });
          });
        });
        chain.then(function (n) { say('Queued ' + n + ' of ' + ready.length + ' reports.'); });
      });
    }

    /* ================================================================
       THE END OF A CLASS, LEAVING, AND CLOSING
       ================================================================ */
    function paintEnded() {
      S.mode = 'ended';
      setTitle('Class ended' + (S.slotLabel ? ' · ' + S.slotLabel : ''));
      placeWindow();
      clear(S.body);
      var wrap = el('div', 'vcEndedWrap');
      var top = el('div', 'vcCard vcEndedTop');
      top.appendChild(el('h3', null, S.reviewing ? lessonName({ epoch: S.epoch, label: S.slotLabel }) : '🎉 The class has ended'));
      var people = roster(S.session);
      if (!S.reviewId) top.appendChild(el('p', 'vcMuted', people.length + ' student' + (people.length === 1 ? '' : 's') + ' · ' + S.session.questions.length + ' question' + (S.session.questions.length === 1 ? '' : 's') + (S.saveError ? ' · Save failed. Retry in Reports.' : '')));
      var row = el('div', 'vcRow');
      row.appendChild(btn('', S.reviewing ? 'Back to live class' : '▶ Start another class', null, async function () {
        if (S.saveTimer && !(await saveNow())) return;
        if (!S.demo && (!S.reviewing || S.learnTimer)) learnSync(false);
        S.session = null; resetLessonView(); openTeacher();
      }));
      row.appendChild(btn('', 'Close', null, function () { close(); }));
      top.appendChild(row);
      wrap.appendChild(top);
      S.side = el('div', 'vcSide vcSideWide');
      wrap.appendChild(S.side);
      S.body.appendChild(wrap);
      if (S.tab !== 'answers') S.tab = 'reports';
      loadProgress();
      updateProgress(true);
      paintSide();
    }

    function leaveAsk() {
      if (S.focus && S.focusBye) { exitFocus(); return; }
      if (S.mode !== 'live' && S.mode !== 'joining') { close(); return; }
      if (S.role === 'teacher') {
        if (!root.confirm('Leave the class window? The class keeps running for the students — press 🎥 Live class to come back, or End class to finish it.')) return;
      } else if (!root.confirm('Leave the class?')) return;
      close();
    }
    function close() {
      S.seq++;
      if (S.mode === 'ended' && isTeacher() && S.session) {
        if (S.saveTimer) saveNow();
        if (!S.reviewing || S.learnTimer) learnSync(false);
      }
      if (S.room) {
        S.leaving = true;
        if (S.role === 'teacher') saveNow();
        disconnect();
      }
      stopTimers();
      closeBigPhoto();
      hideWindow();
      // 😀 v1.229.0: the feedback and the open panels belong to this class only.
      S.pttOn = false; stopMeter();
      S.statuses = {}; S.myStatus = ''; S.reactOpen = false; S.setOpen = false; S.talking = null;
      if (S.role === 'student') { S.questions = {}; S.order = []; S.mine = {}; S.popup = null; S.pick = null; S.pinDraft = ''; S.pinMsg = ''; S.passNote = ''; }
      S.pv = null;
      S.hands = {};
      S.mode = 'closed';
      // 🧪 A demo student window is gone for good once it leaves.
      if (S.demoAs) {
        try { if (S.win && S.win.parentNode) S.win.parentNode.removeChild(S.win); } catch (e) {}
        try { session().removeItem(outboxKey()); } catch (e) {}
        if (typeof env.onDemoLeave === 'function') env.onDemoLeave(S.demoAs.n);
      }
      // 🎯 v1.260.0: a focused child is never dropped into Ans Key.
      if (S.focus && !S.demoAs && role() === 'student') paintFocusExit();
    }
    function forget() {
      closeKids();
      close();
      leaveDemo();
      if (S.mirrorOff) { try { S.mirrorOff(); } catch (e) {} S.mirrorOff = null; }
      talkStop(true, true);
      S.talk = null;
      S.session = null; S.reports = {}; S.compose = null; S.images = {}; S.removed = {}; S.outbox = {}; S.pv = null;
      S.savedBrowser = null; S.savedList = null; S.savedRecipients = {}; S.loadingSaved = false; S.savedOpen = false;
      S.peoplePanel = null; S.focusPerson = ''; S.questionFilter = null; S.focusQ = '';
      // 💬 🎛 v1.228.0: messages and permissions belong to this person and class only.
      S.chat = []; S.chatOpen = false; S.chatSeen = 0; S.chatWho = ''; S.perm = null; S.perms = {}; S.classPerms = { mic: false, cam: false };
      S.chatRules = cleanChatRules(null); S.chatPeer = '';
      if (S.chatBox) { try { S.chatBox.remove(); } catch (e) {} S.chatBox = null; }
      S.progress = null; S.progressState = '';
      S.status = null; S.lists = null; S.box = null; S.miniBox = null; S.barBox = null; S.me = null; S.passOff = false; S.trialOff = false;
    }
    // A change of person on this device ends everything that was theirs:
    // the call, the camera, the class record held in memory.
    function roleChanged() {
      var r = role();
      if (S.mode !== 'closed' && r !== S.role) forget();
      if (r === 'none') { if (S.mirrorOff) { try { S.mirrorOff(); } catch (e) {} S.mirrorOff = null; } return; }
      if (!S.mirrorOff) { S.role = r; watchMirror(); }
    }

    return {
      open: open,
      reviewLesson: reviewLesson,
      close: close,
      roleChanged: roleChanged,
      isOpen: function () { return S.mode !== 'closed'; },
      isLive: function () { return S.mode === 'live'; },
      // 🌐 v1.243.0: the page's big share button, the web window and 🪟.
      toggleShare: toggleShare,
      shareWindow: startWindowShare,
      retargetShare: retargetShare,
      // 🖥 v1.253.0: the Share menu (pick or switch what the class sees).
      shareMenu: openShareMenu,
      closeShareMenu: closeShareMenu,
      shareKind: shareKind,
      // 📸 v1.268.0: the worksheet's one-press screenshot ask.
      quickAsk: quickAsk,
      quickAskState: quickAskState,
      // 🧪 demo mode
      demoHere: demoHere,
      addDemoStudent: addDemoStudent,
      isDemo: function () { return !!S.demo; },
      demoSeat: function () { return S.demoAs ? S.demoAs.n : 0; },
      demoKids: function () { return liveKids().length; },
      state: function () { return { mode: S.mode, role: S.role, identity: S.identity, demo: !!S.demo, demoSeat: S.demoAs ? S.demoAs.n : 0, kids: liveKids().length, slot: S.slot, epoch: S.epoch, sharing: !!S.shareTrack, shareHow: S.shareHow || '', shareKind: shareKind(), recording: !!S.rec, session: S.session ? JSON.parse(JSON.stringify(S.session)) : null }; }
    };
  }

  root.LiveClass = { pure: pure, create: typeof create === 'function' ? create : null, VERSION: VERSION };
})(typeof window !== 'undefined' ? window : globalThis);
