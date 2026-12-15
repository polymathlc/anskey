/* 🙋 Children asking to join (v1.255.0) — window.GuestRequests
   ===================================================================
   Zhi Kai, 16 Dec 2026: "Have a pop up to request signing in rather than
   have a password. When students use live lesson I will have a pop up that
   shows that someone is requesting to join if they never use log in. They
   enter their name then click request entry then click approve." Then:
   "Just scrap the password system."

   A child with no login taps their name on Ans Key's 🏫 Centre guest sign-in
   and presses 🙋 Request entry (guest-signin.js). THIS file is the teacher's
   side: a pop-up, on top of everything on the teacher's Ans Key page (the
   live lesson window included), that lists every child asking, with
   ✓ Let in / ✕ Decline, and ✓ Let all in when several ask at once.

   EVERYTHING IS THE SERVER'S (`ansKeyLiveClass`, action `guestreq`, teacher
   only). This file only asks "who is waiting?" and passes on yes or no:
   - the list never carries a device's account (names, levels, which list the
     name is on, the lesson, when they asked);
   - a yes lets in only the device that asked, once, when it next asks — so a
     yes here can never sign in anyone else;
   - how often to ask is the server's too (`pollMs`): every few seconds while
     a child waits or a lesson is on, once a minute otherwise.

   The pop-up folds to a pill (▁) when it is in the way, and opens again by
   itself when a NEW child asks. A soft chime marks a new child (🔔 / 🔕,
   remembered on this device). The tab's title counts the children waiting.

   Everything is written with textContent. Keys pressed in the pop-up stop at
   `.grBox`, so a one-letter tool shortcut never fires behind it.

   create(env):
     env.call(op, body) → Promise of the `guestreq` answer (op: list | approve | decline)
     env.teacher()      → true while this page is the teacher's own
     env.toast(text, ms)
     env.hidden()       → optional: true while the tab is hidden
   =================================================================== */
(function (root) {
  'use strict';

  var NAME_MAX = 60;
  var ROWS_MAX = 40;
  var REQ_RE = /^req-[a-f0-9]{12}$/;
  var LEVELS = ['P3', 'P4', 'P5', 'P6'];
  var SOUND_KEY = 'polymath.guestRequests.sound.v1';
  var POLL = Object.freeze({ min: 3000, max: 300000, fallback: 15000, hidden: 10000, idle: 10000, failMax: 60000 });

  /* ---------------- pure ---------------- */

  // What the teacher reads about the name a child gave.
  var NOTE_WORDS = Object.freeze({
    list: 'On this class list',
    makeup: 'Make-up from another class',
    added: 'Added earlier today',
    'new': 'New name, not on any class list'
  });
  var WORDS = Object.freeze({
    title: '🙋 Asking to join',
    lead: 'Tapped Request entry on Ans Key\'s guest sign-in.',
    yes: '✓ Let in',
    no: '✕ Decline',
    all: function (n) { return '✓ Let all ' + n + ' in'; },
    pill: function (n) { return '🙋 ' + n + (n === 1 ? ' child asking' : ' children asking') + ' to join'; },
    fold: 'Fold away (it opens again when another child asks)',
    soundOn: 'Chime when a child asks: on',
    soundOff: 'Chime when a child asks: off',
    letIn: function (name) { return name + ' is let in.'; },
    declined: function (name) { return name + ' was not let in.'; },
    allIn: function (n) { return n === 1 ? '1 child let in.' : n + ' children let in.'; },
    gone: 'That child stopped asking.'
  });

  function oneLine(v, max) {
    return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max || NAME_MAX);
  }
  // The one door into the server's list: known shapes only, at most ROWS_MAX, oldest first.
  function cleanRows(raw) {
    var list = Array.isArray(raw) ? raw : [];
    var seen = {};
    var out = [];
    for (var i = 0; i < list.length && out.length < ROWS_MAX; i++) {
      var r = list[i];
      if (!r || typeof r !== 'object' || !REQ_RE.test(String(r.id || '')) || seen[r.id]) continue;
      var name = oneLine(r.name, NAME_MAX);
      if (!name) continue;
      seen[r.id] = true;
      var level = typeof r.level === 'string' && LEVELS.indexOf(r.level.toUpperCase()) !== -1 ? r.level.toUpperCase() : '';
      out.push({
        id: String(r.id), name: name, level: level,
        note: Object.prototype.hasOwnProperty.call(NOTE_WORDS, r.note) ? r.note : 'new',
        slotLabel: oneLine(r.slotLabel, 80),
        at: Number(r.at) || 0
      });
    }
    return out.sort(function (a, b) { return a.at - b.at || (a.id < b.id ? -1 : 1); });
  }
  function agoWords(ms) {
    var s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    if (s < 45) return 'just now';
    var m = Math.max(1, Math.round(s / 60));
    return m + ' min ago';
  }
  // "On this class list · P5 · just now"
  function rowLine(row, now) {
    var bits = [NOTE_WORDS[row.note] || NOTE_WORDS['new']];
    if (row.level) bits.push(row.level);
    if (row.at && now) bits.push(agoWords(now - row.at));
    return bits.join(' · ');
  }
  // How long until the next ask: the server's word, kept within bounds; slower
  // while the tab is hidden and after failures.
  function nextDelay(pollMs, opts) {
    var o = opts || {};
    var base = Number(pollMs);
    if (!isFinite(base) || base <= 0) base = POLL.fallback;
    base = Math.min(POLL.max, Math.max(POLL.min, base));
    if (o.hidden) base = Math.max(base, POLL.hidden);
    var fails = Math.max(0, Math.floor(Number(o.fails) || 0));
    if (fails) base = Math.min(Math.max(base, POLL.failMax), base * Math.pow(2, Math.min(fails, 5)));
    return base;
  }
  // The ids in `rows` that were not in `before` (a new child asking).
  function newIds(before, rows) {
    var had = {};
    (before || []).forEach(function (r) { had[r.id] = true; });
    return (rows || []).filter(function (r) { return !had[r.id]; }).map(function (r) { return r.id; });
  }
  // The tab's title while children wait: "(2) 🙋 …" in front of the page's own.
  var TITLE_RE = /^\(\d+\) 🙋 /;
  function titleFor(title, n) {
    var base = String(title || '').replace(TITLE_RE, '');
    return n > 0 ? '(' + n + ') 🙋 ' + base : base;
  }

  var pure = {
    NAME_MAX: NAME_MAX, ROWS_MAX: ROWS_MAX, REQ_RE: REQ_RE, POLL: POLL, NOTE_WORDS: NOTE_WORDS, WORDS: WORDS, SOUND_KEY: SOUND_KEY,
    cleanRows: cleanRows, agoWords: agoWords, rowLine: rowLine, nextDelay: nextDelay, newIds: newIds, titleFor: titleFor
  };

  /* ---------------- the pop-up ---------------- */

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function btn(cls, text, title, fn) {
    var b = el('button', cls, text);
    b.type = 'button';
    if (title) { b.title = title; b.setAttribute('aria-label', title); }
    if (fn) b.addEventListener('click', fn);
    return b;
  }
  function readSound() {
    try { return root.localStorage.getItem(SOUND_KEY) !== '0'; } catch (e) { return true; }
  }
  function writeSound(on) {
    try { root.localStorage.setItem(SOUND_KEY, on ? '1' : '0'); } catch (e) { /* memory only */ }
  }

  function create(env) {
    env = env || {};
    var S = { box: null, list: null, count: null, all: null, pill: null, sound: null, rows: [], folded: false, busy: {}, timer: 0,
      seq: 0, fails: 0, running: false, inFlight: false, soundOn: readSound(), skew: 0, audio: null, baseTitle: '' };

    function teacher() { try { return !!(env.teacher && env.teacher()); } catch (e) { return false; } }
    function hidden() { try { return !!(env.hidden ? env.hidden() : (typeof document !== 'undefined' && document.hidden)); } catch (e) { return false; } }
    function now() { return Date.now() + S.skew; }

    function build() {
      if (S.box) return;
      var box = el('section', 'grBox');
      box.id = 'guestReqBox';
      box.setAttribute('role', 'region');
      box.setAttribute('aria-label', 'Children asking to join');
      box.hidden = true;
      var head = el('div', 'grHead');
      head.appendChild(el('span', 'grTitle', WORDS.title));
      S.count = el('span', 'grCount', '0');
      head.appendChild(S.count);
      var tools = el('span', 'grTools');
      S.sound = btn('grSound', '', '', function () { S.soundOn = !S.soundOn; writeSound(S.soundOn); paintSound(); });
      tools.appendChild(S.sound);
      tools.appendChild(btn('grFold', '▁', WORDS.fold, function () { S.folded = true; paint(); }));
      head.appendChild(tools);
      box.appendChild(head);
      box.appendChild(el('p', 'grLead', WORDS.lead));
      S.list = el('ul', 'grList');
      S.list.setAttribute('aria-live', 'polite');
      box.appendChild(S.list);
      var foot = el('div', 'grFoot');
      S.all = btn('grAll', '', null, letAllIn);
      foot.appendChild(S.all);
      box.appendChild(foot);
      // Keys stay here: a tool shortcut must never fire behind the pop-up.
      ['keydown', 'keyup', 'keypress'].forEach(function (type) {
        box.addEventListener(type, function (e) { e.stopPropagation(); });
      });
      var pill = btn('grPill', '', null, function () { S.folded = false; paint(); });
      pill.id = 'guestReqPill';
      pill.hidden = true;
      ['keydown', 'keyup', 'keypress'].forEach(function (type) {
        pill.addEventListener(type, function (e) { e.stopPropagation(); });
      });
      document.body.appendChild(box);
      document.body.appendChild(pill);
      S.box = box; S.pill = pill;
      paintSound();
    }
    function paintSound() {
      if (!S.sound) return;
      S.sound.textContent = S.soundOn ? '🔔' : '🔕';
      S.sound.title = S.soundOn ? WORDS.soundOn : WORDS.soundOff;
      S.sound.setAttribute('aria-label', S.sound.title);
      S.sound.setAttribute('aria-pressed', S.soundOn ? 'true' : 'false');
    }
    function paintTitle() {
      if (typeof document === 'undefined') return;
      var n = S.rows.length;
      var want = titleFor(document.title, n);
      if (want !== document.title) document.title = want;
    }
    function paint() {
      paintTitle();
      var n = S.rows.length;
      if (!n || !teacher()) {
        if (S.box) { S.box.hidden = true; S.pill.hidden = true; }
        return;
      }
      build();
      S.box.hidden = S.folded;
      S.pill.hidden = !S.folded;
      S.pill.textContent = WORDS.pill(n);
      S.count.textContent = String(n);
      while (S.list.firstChild) S.list.removeChild(S.list.firstChild);
      var t = now();
      S.rows.forEach(function (r) {
        var li = el('li', 'grRow');
        li.setAttribute('data-id', r.id);
        var who = el('div', 'grWho');
        who.appendChild(el('b', 'grName', r.name));
        who.appendChild(el('span', 'grInfo', rowLine(r, t)));
        if (r.slotLabel) who.appendChild(el('span', 'grSlot', r.slotLabel));
        li.appendChild(who);
        var row = el('div', 'grBtns');
        var yes = btn('grYes', WORDS.yes, 'Let ' + r.name + ' in', function () { decide(r, true); });
        var no = btn('grNo', WORDS.no, 'Do not let ' + r.name + ' in', function () { decide(r, false); });
        yes.disabled = no.disabled = !!S.busy[r.id] || !!S.busy['*'];
        row.appendChild(yes);
        row.appendChild(no);
        li.appendChild(row);
        S.list.appendChild(li);
      });
      S.all.hidden = n < 2;
      S.all.textContent = WORDS.all(n);
      S.all.disabled = !!S.busy['*'];
    }
    function chime() {
      if (!S.soundOn) return;
      try {
        var AC = root.AudioContext || root.webkitAudioContext;
        if (!AC) return;
        var ctx = S.audio || (S.audio = new AC());
        if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
        var t0 = ctx.currentTime;
        [660, 880].forEach(function (f, i) {
          var o = ctx.createOscillator(), g = ctx.createGain();
          o.type = 'sine';
          o.frequency.value = f;
          g.gain.setValueAtTime(0.0001, t0 + i * 0.16);
          g.gain.exponentialRampToValueAtTime(0.12, t0 + i * 0.16 + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.16 + 0.32);
          o.connect(g); g.connect(ctx.destination);
          o.start(t0 + i * 0.16);
          o.stop(t0 + i * 0.16 + 0.34);
        });
      } catch (e) { /* no sound here: the pop-up is enough */ }
    }
    // The server's answer: who is waiting now.
    function take(res) {
      var rows = cleanRows(res && res.requests);
      if (res && Number(res.now)) S.skew = Number(res.now) - Date.now();
      var fresh = newIds(S.rows, rows);
      S.rows = rows;
      if (fresh.length) { S.folded = false; chime(); }
      paint();
      return res;
    }

    function schedule(ms) {
      clearTimeout(S.timer);
      if (!S.running) return;
      S.timer = setTimeout(tick, ms);
    }
    function tick() {
      if (!S.running) return;
      if (!teacher()) {
        // Not the teacher's page (yet): ask nothing, look again soon.
        if (S.rows.length) { S.rows = []; paint(); }
        return schedule(POLL.idle);
      }
      if (S.inFlight) return schedule(POLL.min);
      S.inFlight = true;
      var seq = ++S.seq;
      Promise.resolve().then(function () { return env.call('list', {}); }).then(function (res) {
        S.inFlight = false;
        // A yes / no or a change of account came in meanwhile: ask again soon.
        if (seq !== S.seq || !teacher()) return schedule(teacher() ? POLL.min : POLL.idle);
        S.fails = 0;
        take(res);
        schedule(nextDelay(res && res.pollMs, { hidden: hidden() }));
      }, function () {
        S.inFlight = false;
        if (seq !== S.seq) return;
        S.fails += 1;
        schedule(nextDelay(POLL.fallback, { hidden: hidden(), fails: S.fails }));
      });
    }

    function decide(row, yes) {
      if (!teacher() || S.busy[row.id] || S.busy['*']) return;
      S.busy[row.id] = true;
      paint();
      Promise.resolve().then(function () { return env.call(yes ? 'approve' : 'decline', { id: row.id }); }).then(function (res) {
        delete S.busy[row.id];
        S.seq++;                         // an older list answer must not bring the row back
        take(res);
        if (env.toast) env.toast(res && res.changed ? (yes ? WORDS.letIn(row.name) : WORDS.declined(row.name)) : WORDS.gone, 3500);
        schedule(nextDelay(res && res.pollMs, { hidden: hidden() }));
      }, function (e) {
        delete S.busy[row.id];
        paint();
        if (env.toast) env.toast((e && e.message) || 'That could not be sent. Try again.', 5000);
      });
    }
    function letAllIn() {
      if (!teacher() || S.busy['*'] || S.rows.length < 2) return;
      S.busy['*'] = true;
      paint();
      Promise.resolve().then(function () { return env.call('approve', { all: true }); }).then(function (res) {
        delete S.busy['*'];
        S.seq++;
        take(res);
        if (env.toast) env.toast(WORDS.allIn((res && res.changed) || 0), 3500);
        schedule(nextDelay(res && res.pollMs, { hidden: hidden() }));
      }, function (e) {
        delete S.busy['*'];
        paint();
        if (env.toast) env.toast((e && e.message) || 'That could not be sent. Try again.', 5000);
      });
    }

    function start() {
      if (S.running) return;
      S.running = true;
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', function () { if (!hidden()) nudge(); });
      }
      schedule(0);
    }
    function stop() {
      S.running = false;
      S.seq++;
      clearTimeout(S.timer);
      S.rows = [];
      paint();
    }
    // Ask now (the tab came back, the account changed to the teacher's).
    function nudge() { if (S.running && !S.inFlight) schedule(0); }
    // A change of account: someone else's page shows nothing at once.
    function roleChanged() {
      S.seq++;
      S.busy = {};
      if (!teacher()) { S.rows = []; S.folded = false; paint(); }
      nudge();
    }

    return { start: start, stop: stop, nudge: nudge, roleChanged: roleChanged, refresh: tick,
      state: function () { return S; } };
  }

  root.GuestRequests = { pure: pure, create: create };
})(typeof window !== 'undefined' ? window : globalThis);
