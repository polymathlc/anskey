/* =====================================================================
   🎥 THE LIVE BOOK — one child's questions, answers and mistakes from the
   live lessons (Ans Key v1.229.0)

   Every live lesson files what each child was asked, what they answered and
   how it was marked onto their real record (functions/live-class.js action
   `learn`, from the teacher's window):

     studentProfiles/office-<family>-<child>   (the /office record, Study
                                                Buddy's account for the child)
     studentProfiles/{uid}                     (the Google account they joined
                                                with, when it has a record)
       .liveBook     = { v, at, rows: [row…], lessons: [{ep, at, slot, slotLabel, n}] }
       .liveMistakes = [ Study Buddy's mistake-mirror rows, src:'live' ]
       .liveBookAt

   A row is { id:'<epoch>-<question id>', ep, qid, at, n, k, q, ans, mine, ph,
   m:'correct'|'partial'|'wrong'|'none', by:'teacher'|'ai'|'key'|'', why, sub,
   lvl, slot, kq?, pred?, sure?, pts?, secs? }.

   This window reads it for the teacher, from the Students list:
   - a summary (lessons, answered, right, part right, wrong, still unconfirmed);
   - every lesson newest first, each question with the child's answer, the
     right answer and who marked it (the teacher, Chung GPT, the answer key);
   - ✏️ Practise these mistakes: the wrong and part-right ones, each written
     again as a fresh question by the practice window (lo-practice.js), the
     same window the 📐 objective table and 🧩 gaps use, so a live mistake
     becomes a worksheet exactly the way a marked paper's does.

   - IT ONLY READS. The server is the one writer.
   - THE TEACHER ONLY, refused in `open` again.
   - EVERYTHING IS textContent: an answer was typed on a child's device.
   - A PREDICTION IS NOT A MISTAKE (`pred`): a wrong guess before a lesson is
     the point of a prediction, so it is never offered as practice.
   ===================================================================== */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) root.LiveBook = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function (root) {
  'use strict';

  var VERSION = '1.254.1';
  var MARKS = ['correct', 'partial', 'wrong', 'none', ''];
  var MARK_ICON = { correct: '✓', partial: '◐', wrong: '✗', none: '–', '': '…' };
  var MARK_WORD = { correct: 'Right', partial: 'Part right', wrong: 'Wrong', none: 'No answer', '': 'Awaiting marking' };
  var BY_WORD = { teacher: 'marked by the teacher', ai: 'marked by AI', key: 'marked by the answer key', '': 'not marked' };
  var KIND_WORD = { mcq: 'Multiple choice', blank: 'Fill in the blank', open: 'Open question', cloze: 'Cloze passage' };
  var ROWS_MAX = 400;

  function str(v, cap) {
    var s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    return cap && s.length > cap ? s.slice(0, cap) + '…' : s;
  }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }

  /* ---------------------------------------------------------------- */
  /* PURE                                                              */
  /* ---------------------------------------------------------------- */

  /* A stored row, made safe to show. Anything not a row is dropped. */
  function cleanRow(r) {
    if (!r || typeof r !== 'object') return null;
    var id = str(r.id, 90);
    if (!/^\d{1,16}-[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
    var m = MARKS.indexOf(r.m) !== -1 ? r.m : 'none';
    return {
      id: id, ep: num(r.ep), at: num(r.at), n: Math.max(0, Math.min(999, Math.floor(num(r.n)))),
      k: KIND_WORD[r.k] ? r.k : 'open', q: str(r.q, 500), ans: str(r.ans, 400), mine: str(r.mine, 400), ph: !!r.ph,
      m: m, by: Object.prototype.hasOwnProperty.call(BY_WORD, r.by) ? r.by : '', why: str(r.why, 200),
      confirmed: r.confirmed === true || (r.confirmed == null && r.by === 'teacher'),
      comment: str(r.comment, 400), system: MARKS.includes(r.system) ? r.system : '', keyMark: MARKS.includes(r.keyMark) ? r.keyMark : '',
      sub: r.sub === 'math' || r.sub === 'science' ? r.sub : '', lvl: str(r.lvl, 12), slot: str(r.slot, 40),
      pred: !!r.pred, sure: Math.max(0, Math.min(3, Math.floor(num(r.sure)))), pts: Math.max(0, Math.floor(num(r.pts))),
      secs: r.secs == null || r.secs === '' ? null : Math.max(0, Math.floor(num(r.secs)))
    };
  }
  /* The rows of a record, newest first. */
  function rowsOf(profile) {
    var b = profile && profile.liveBook;
    var rows = (b && Array.isArray(b.rows) ? b.rows : []).map(cleanRow).filter(Boolean);
    return rows.sort(function (a, c) { return (c.at - a.at) || (c.id < a.id ? -1 : 1); }).slice(0, ROWS_MAX);
  }
  /* The rows of several records as one book (the same row twice is one). */
  function mergeRows(lists) {
    var by = {};
    (lists || []).forEach(function (rows) {
      (rows || []).forEach(function (r) { var o = by[r.id]; if (!o || r.at >= o.at) by[r.id] = r; });
    });
    return Object.keys(by).map(function (k) { return by[k]; })
      .sort(function (a, c) { return (c.at - a.at) || (c.id < a.id ? -1 : 1); });
  }
  function isMistake(r) { return !!r && !r.pred && (r.m === 'wrong' || r.m === 'partial'); }
  /* Lessons, newest first, with their rows in the order they were asked. */
  function lessonsOf(rows, meta) {
    var by = {};
    var info = {};
    (meta || []).forEach(function (l) { if (l && l.ep) info[l.ep] = l; });
    (rows || []).forEach(function (r) {
      var g = by[r.ep] || (by[r.ep] = { ep: r.ep, at: 0, slot: '', label: '', rows: [] });
      g.rows.push(r);
      if (r.at > g.at) g.at = r.at;
      if (!g.slot && r.slot) g.slot = r.slot;
    });
    return Object.keys(by).map(function (k) {
      var g = by[k];
      var l = info[g.ep];
      if (l) { g.label = str(l.slotLabel || l.slot, 80); if (!g.at) g.at = num(l.at); }
      g.rows.sort(function (a, c) { return (a.n - c.n) || (a.at - c.at); });
      return g;
    }).sort(function (a, c) { return (c.ep - a.ep); });
  }
  /* The numbers at the top. */
  function summaryOf(rows) {
    var out = { lessons: 0, asked: 0, answered: 0, right: 0, partial: 0, wrong: 0, none: 0, mistakes: 0, provisional: 0, predictions: 0 };
    var eps = {};
    (rows || []).forEach(function (r) {
      eps[r.ep] = 1; out.asked++;
      if (r.pred) out.predictions++;
      if (r.m === 'none') out.none++; else out.answered++;
      if (r.m === 'correct') out.right++;
      if (r.m === 'partial') out.partial++;
      if (r.m === 'wrong') out.wrong++;
      if (isMistake(r)) { out.mistakes++; if (!r.confirmed) out.provisional++; }
    });
    out.lessons = Object.keys(eps).length;
    return out;
  }
  function summaryLine(s) {
    if (!s.asked) return 'No live lesson questions on this record yet.';
    var bits = [s.lessons + ' live lesson' + (s.lessons === 1 ? '' : 's'), s.asked + ' question' + (s.asked === 1 ? '' : 's'),
      s.answered + ' answered', s.right + ' right'];
    if (s.partial) bits.push(s.partial + ' part right');
    bits.push(s.wrong + ' wrong');
    return bits.join(' · ');
  }
  /* Which subject most of the mistakes are in (the practice window's voice). */
  function mainSubject(rows) {
    var n = { math: 0, science: 0 };
    (rows || []).forEach(function (r) { if (n[r.sub] !== undefined) n[r.sub]++; });
    if (!n.math && !n.science) return '';
    return n.math >= n.science ? 'math' : 'science';
  }
  /* A mistake as a row of Study Buddy's mirror — the shape lo-practice reads. */
  function mirrorRow(r, lessonLabel) {
    return {
      id: 'live-' + r.id, q: r.q, n: r.n ? String(r.n) : '', doc: str('Live lesson' + (lessonLabel ? ' — ' + lessonLabel : ''), 80),
      ans: r.ans, mine: r.mine || (r.ph ? '(a photo of the working)' : ''), v: r.m === 'partial' ? 'partial' : 'wrong',
      mk: '', lo: '', top: '', sub: r.sub, at: r.at, done: false
    };
  }
  /* The practice window's groups: one per lesson that has a mistake. */
  function practiceGroups(lessons, filter) {
    var out = [];
    (lessons || []).forEach(function (g, i) {
      var ms = g.rows.filter(isMistake).filter(function (r) { return !filter || filter(r); });
      if (!ms.length) return;
      var title = 'Live lesson ' + dateText(g.at) + (g.label ? ' — ' + g.label : '');
      out.push({
        key: 'live-' + g.ep, kind: 'sheet', code: '', title: title, topic: '', level: '', order: i,
        got: g.rows.filter(function (r) { return r.m === 'correct'; }).length, att: g.rows.filter(function (r) { return r.m !== 'none'; }).length,
        tot: g.rows.length, pct: null, q: ms.length, qs: [],
        rows: ms.map(function (r) { return mirrorRow(r, g.label || dateText(g.at)); })
      });
    });
    return out;
  }
  function dateText(ms) {
    if (!ms) return '';
    try {
      return new Date(ms).toLocaleDateString('en-SG', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', year: 'numeric' });
    } catch (e) { return new Date(ms).toISOString().slice(0, 10); }
  }
  function markText(r) {
    return MARK_ICON[r.m] + ' ' + (r.pred ? (r.m === 'correct' ? 'Predicted right' : r.m === 'none' ? 'No prediction' : 'Predicted otherwise') : MARK_WORD[r.m]) +
      (r.m && r.m !== 'none' ? ' · ' + BY_WORD[r.by] + (r.confirmed ? '' : ' · provisional') : '');
  }
  /* How many mistakes a record holds, for the button's label. */
  function count(profile) { return rowsOf(profile).filter(isMistake).length; }
  function asked(profile) { return rowsOf(profile).length; }

  /* ---------------------------------------------------------------- */
  /* THE WINDOW                                                         */
  /* ---------------------------------------------------------------- */
  var state = { el: null, open: false, opts: null, uid: '', profiles: [], rows: [], lessons: [], meta: [], filter: 'mistakes', seq: 0, name: '' };

  function LP() {
    if (root && root.LoPractice) return root.LoPractice;
    if (typeof LoPractice !== 'undefined') return LoPractice; // eslint-disable-line no-undef
    return null;
  }
  function el(tag, cls, text) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    if (text != null) d.textContent = String(text);
    return d;
  }
  function button(cls, text, title, fn) {
    var b = el('button', cls, text);
    b.type = 'button';
    if (title) b.title = title;
    b.addEventListener('click', fn);
    return b;
  }
  function ensureShell() {
    if (state.el) return state.el;
    var back = el('div', 'lbBack');
    back.setAttribute('role', 'dialog');
    back.setAttribute('aria-modal', 'true');
    back.setAttribute('aria-labelledby', 'liveBookTitle');
    var card = el('div', 'lbCard');
    var head = el('div', 'lbHead');
    var title = el('h2', 'lbTitle', '🎥 Live lessons');
    title.id = 'liveBookTitle';
    var close = button('lbClose', '✕', 'Close', closeView);
    close.setAttribute('aria-label', 'Close');
    head.appendChild(title);
    head.appendChild(close);
    card.appendChild(head);
    card.appendChild(el('div', 'lbBody'));
    back.appendChild(card);
    back.addEventListener('click', function (e) { if (e.target === back) closeView(); });
    // The page's one-letter tool shortcuts must never fire behind this window.
    ['keydown', 'keyup', 'keypress'].forEach(function (t) {
      back.addEventListener(t, function (e) {
        if (t === 'keydown' && e.key === 'Escape') { e.preventDefault(); closeView(); }
        e.stopPropagation();
      });
    });
    document.addEventListener('keydown', function (e) {
      if (state.open && e.key === 'Escape' && !back.contains(e.target)) closeView();
    }, true);
    document.body.appendChild(back);
    state.el = back;
    return back;
  }
  function closeView() {
    if (!state.el) return;
    state.el.classList.remove('open');
    state.open = false;
    state.seq++;
  }
  function rebuild() {
    state.rows = mergeRows(state.profiles.map(rowsOf));
    var meta = [];
    state.profiles.forEach(function (p) { var b = p && p.liveBook; if (b && Array.isArray(b.lessons)) meta = meta.concat(b.lessons); });
    state.meta = meta;
    state.lessons = lessonsOf(state.rows, meta);
  }
  function render() {
    var back = ensureShell();
    var title = back.querySelector('.lbTitle');
    title.textContent = '🎥 Live lessons — ' + (state.name || 'this student');
    var body = back.querySelector('.lbBody');
    body.textContent = '';
    var s = summaryOf(state.rows);
    body.appendChild(el('p', 'lbIntro',
      'Choose a lesson to see the full questions, working and feedback. The recent answers below are also available for practice.'));
    var sum = el('div', 'lbSummary');
    [['Lessons', s.lessons], ['Answered', s.answered + ' / ' + s.asked], ['Right', s.right], ['Part right', s.partial], ['Wrong', s.wrong]]
      .forEach(function (x) {
        var c = el('div', 'lbStat');
        c.appendChild(el('b', null, x[1]));
        c.appendChild(el('span', null, x[0]));
        sum.appendChild(c);
      });
    body.appendChild(sum);
    if (s.provisional) {
      body.appendChild(el('p', 'lbNote', s.provisional + ' of the mistakes ' + (s.provisional === 1 ? 'was' : 'were') +
        ' marked by Chung GPT or the answer key and not confirmed by the teacher — check those before printing them as practice.'));
    }
    if (typeof state.opts.review === 'function') {
      var refs = {};
      state.profiles.forEach(function (p) { Object.assign(refs, p.liveLessonRefs || {}); });
      state.meta.forEach(function (l) { if (l && l.ep) refs[l.ep] = l.slotLabel || l.slot || ''; });
      state.lessons.forEach(function (g) { if (!refs[g.ep]) refs[g.ep] = g.label || g.slot; });
      var dates = Object.keys(refs).filter(function (k) { return /^\d{1,16}$/.test(k) && Number(k) > 0; })
        .sort(function (a, b) { return Number(b) - Number(a); });
      if (dates.length) {
        var archive = el('div', 'lbArchive');
        var picker = el('select');
        picker.setAttribute('aria-label', 'Choose a live lesson');
        dates.forEach(function (k) {
          var day = dateText(Number(k));
          var time = new Date(Number(k)).toLocaleTimeString('en-SG', { timeZone: 'Asia/Singapore', hour: 'numeric', minute: '2-digit' });
          picker.appendChild(new Option(day + ' · ' + (str(refs[k], 80) || time), k));
        });
        archive.appendChild(picker);
        archive.appendChild(button('lbPrimary', 'Review & email parent', 'Open the complete lesson record and choose whether to email it', function () { review(Number(picker.value)); }));
        body.appendChild(archive);
      }
    }
    if (!s.asked) {
      body.appendChild(el('p', 'lbEmpty', 'Nothing here yet. The questions a child is asked in a live lesson are filed here when the lesson ends.'));
      return;
    }
    var tools = el('div', 'lbTools');
    [['mistakes', '✗ Mistakes (' + s.mistakes + ')'], ['all', 'Everything (' + s.asked + ')']].forEach(function (f) {
      var b = button('lbChip' + (state.filter === f[0] ? ' on' : ''), f[1], null, function () { state.filter = f[0]; render(); });
      b.setAttribute('aria-pressed', state.filter === f[0] ? 'true' : 'false');
      tools.appendChild(b);
    });
    var gap = el('span', 'lbGap');
    tools.appendChild(gap);
    var prac = button('lbPrimary', '✏️ Practise these mistakes', 'Each mistake written again as a fresh practice question, with the answer and working', function () { practise(null); });
    prac.disabled = !s.mistakes || !LP() || !(state.opts && typeof state.opts.ask === 'function');
    if (prac.disabled && s.mistakes) prac.title = 'The practice window is not available here.';
    tools.appendChild(prac);
    body.appendChild(tools);
    var shown = 0;
    state.lessons.forEach(function (g) {
      var rows = state.filter === 'mistakes' ? g.rows.filter(isMistake) : g.rows;
      if (!rows.length) return;
      var sec = el('section', 'lbLesson');
      var h = el('div', 'lbLessonHead');
      h.appendChild(el('h3', null, dateText(g.at) + (g.label ? ' · ' + g.label : '')));
      var gs = summaryOf(g.rows);
      h.appendChild(el('span', 'lbMuted', gs.answered + ' of ' + gs.asked + ' answered · ' + gs.right + ' right'));
      if (typeof state.opts.review === 'function') {
        h.appendChild(button('lbLink', 'Review & email parent', 'See the complete questions, pictures, answers and marking', function () { review(g.ep); }));
      }
      if (g.rows.some(isMistake) && !prac.disabled) {
        h.appendChild(button('lbLink', '✏️ Practise this lesson', null, function () { practise(g.ep); }));
      }
      sec.appendChild(h);
      rows.forEach(function (r) {
        var it = el('div', 'lbItem lb-' + r.m + (r.pred ? ' lbPred' : ''));
        var top = el('div', 'lbItemTop');
        top.appendChild(el('span', 'lbQn', 'Q' + (r.n || '?')));
        top.appendChild(el('span', 'lbKind', (r.pred ? '🔮 Prediction · ' : '') + KIND_WORD[r.k]));
        top.appendChild(el('span', 'lbMark', markText(r)));
        it.appendChild(top);
        it.appendChild(el('div', 'lbQ', r.q || '(a question on a picture)'));
        var grid = el('div', 'lbAns');
        var mine = el('div');
        mine.appendChild(el('span', 'lbLabel', 'Their answer'));
        mine.appendChild(el('span', 'lbText', r.mine || (r.ph ? '(a photo of the working)' : '(no answer)')));
        grid.appendChild(mine);
        if (r.ans) {
          var right = el('div');
          right.appendChild(el('span', 'lbLabel', 'The answer'));
          right.appendChild(el('span', 'lbText', r.ans));
          grid.appendChild(right);
        }
        it.appendChild(grid);
        var foot = [];
        if (r.keyMark && r.keyMark !== r.m) foot.push('Original key mark: ' + MARK_WORD[r.keyMark]);
        if (r.why || r.system) foot.push('AI' + (r.system ? ' · ' + MARK_WORD[r.system] : '') + (r.why ? ' · ' + r.why : ''));
        if (r.comment) foot.push('Teacher · ' + r.comment);
        if (r.sure) foot.push('How sure: ' + ['', 'a guess', 'fairly sure', 'very sure'][r.sure]);
        if (r.secs != null) foot.push('answered in ' + r.secs + ' s');
        if (r.pts) foot.push('+' + r.pts + ' points');
        if (foot.length) it.appendChild(el('div', 'lbMuted', foot.join(' · ')));
        sec.appendChild(it);
        shown++;
      });
      body.appendChild(sec);
    });
    if (!shown) body.appendChild(el('p', 'lbEmpty', 'No mistakes — every answered question was right.'));
  }
  async function review(epoch) {
    var seq = state.seq, opts = state.opts;
    try {
      var opened = await opts.review(epoch);
      if (opened && state.seq === seq) closeView();
    } catch (err) {
      if (state.seq === seq && opts.toast) opts.toast(err.message || 'Could not open this lesson.');
    }
  }
  function practise(ep) {
    var P = LP();
    var o = state.opts || {};
    if (!P || typeof o.ask !== 'function') { if (o.toast) o.toast('The practice window is not available here.'); return; }
    var lessons = ep == null ? state.lessons : state.lessons.filter(function (g) { return g.ep === ep; });
    var groups = practiceGroups(lessons).map(function (g) {
      g.mistakes = P.norm(g.rows, '', 'mirror');
      delete g.rows;
      return g;
    }).filter(function (g) { return g.mistakes.length; });
    if (!groups.length) { if (o.toast) o.toast('No mistakes to practise.'); return; }
    var sub = mainSubject(state.rows.filter(isMistake));
    var name = state.name || 'This student';
    P.open({
      doc: document,
      title: '✏️ ' + name + ' — live lesson mistakes as practice',
      printTitle: 'Live lesson practice — ' + name,
      subtitle: 'Each question ' + name + ' got wrong or part right in a live lesson, written again as a fresh question on the same skill, ' +
        'with the answer and the working. Print it, or choose “Save as PDF” in the print dialog.',
      name: name, sub: sub || 'math', level: (state.rows[0] && state.rows[0].lvl) || '',
      groups: groups, sort: 'recent', ask: o.ask, parse: o.parse,
      emptyText: 'No mistakes to practise.'
    });
  }

  /* open({ db, uid, profile, ids, collection, toast, isTeacher, ask, parse })
     `ids`: other studentProfiles documents that hold the same child's book
     (the /office record of a Google account that is linked to one). */
  function open(opts) {
    opts = opts || {};
    if (typeof opts.isTeacher === 'function' && !opts.isTeacher()) {
      if (opts.toast) opts.toast('Only the teacher can see a student’s live lessons.');
      return;
    }
    state.opts = opts;
    state.uid = String(opts.uid || '');
    state.name = str(opts.profile && opts.profile.name, 60);
    state.profiles = opts.profile ? [opts.profile] : [];
    state.filter = 'all';
    rebuild();
    var back = ensureShell();
    back.classList.add('open');
    state.open = true;
    render();
    var seq = ++state.seq;
    var ids = [state.uid].concat(Array.isArray(opts.ids) ? opts.ids : []).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    if (opts.db && ids.length) {
      Promise.all(ids.map(function (id) {
        return opts.db.collection(opts.collection || 'studentProfiles').doc(id).get()
          .then(function (snap) { return snap && snap.exists ? (snap.data() || {}) : null; }, function () { return null; });
      })).then(function (list) {
        if (seq !== state.seq || !state.open) return;
        var got = list.filter(Boolean);
        if (!got.length) return;
        state.profiles = got;
        if (!state.name) state.name = str(got[0].name, 60);
        rebuild();
        render();
      });
    }
  }

  return {
    VERSION: VERSION,
    open: open,
    close: closeView,
    count: count,
    asked: asked,
    pure: {
      cleanRow: cleanRow, rowsOf: rowsOf, mergeRows: mergeRows, isMistake: isMistake, lessonsOf: lessonsOf,
      summaryOf: summaryOf, summaryLine: summaryLine, mainSubject: mainSubject, mirrorRow: mirrorRow,
      practiceGroups: practiceGroups, dateText: dateText, markText: markText
    }
  };
});
