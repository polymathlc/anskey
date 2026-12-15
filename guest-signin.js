/* 👋 Guest sign-in for a lesson (v1.226.0) — window.GuestSignIn
   ===================================================================
   Zhi Kai, 7 Dec 2026: "allow login as guest which can click from a list
   synced with /office database so students can attend a lesson without the
   parent's log in especially in physical class" — and "the list can also
   just add a name to the list temporarily, all features work on guest
   students."

   On Ans Key's start screen a child in class presses 👋 Guest, taps their own
   name on the list of THIS lesson's children (from /office, through the
   `ansKeyLiveClass` function's `guest` action) and is signed in as
   themselves: the same `office-<family>-<child>` account their personal
   Study Buddy link signs into, with the level and subjects of their own
   lessons. A name that is not on the list is typed in: an enrolled child's
   exact name is that child (a make-up), anything else is added for today's
   lesson as a guest student with the lesson's level and subject, and is
   listed again for the rest of the day.

   EVERYTHING IS THE SERVER'S. This file only paints the list and hands the
   token it is given to `env.signIn(token)`:
   - which lesson it is (the class the teacher has open, else the timetable
     slot whose time it is now), and that there is no list outside a lesson;
   - which names are shown (names and levels only, never anything else);
   - the attendance mark on the child's own record;
   - how many names a device may add.

   THE DEVICE IS SHARED. The glue signs a guest in for THIS TAB only
   (session persistence) and the top bar says "Guest" with a Sign out for
   the next child, so a centre iPad never opens on the last child's account.

   Everything is written with textContent. Keys pressed in the window stop at
   `.gsBack`; Escape closes it.

   🔑 v1.227.0 had the teacher type a guest password on the child's device.
   It is GONE (v1.255.0): see below.

   🏫 v1.250.0 — CENTRE ONLY, AND IT SAYS SO. Zhi Kai, 14 Dec 2026: "The
   guest system many students use they should not be using unless they are
   physical students. Make the option of writing guest clearer so students
   don't use it if they are online students."
   - The window is "🏫 Centre guest sign-in", and every screen carries the
     amber strip (`.gsOnly`): "Only for students sitting in class at the
     Polymath centre. Learning online or at home? Sign in with Google
     instead." with its own Sign in with Google button.
   - The words live in `CENTRE_ONLY` (pure), so the tests read the same ones.

   🙋 v1.255.0 — THE TEACHER LETS THEM IN. Zhi Kai, 16 Dec 2026: "Have a pop
   up to request signing in rather than have a password … They enter their
   name then click request entry then click approve." and "Just scrap the
   password system."
   - No password, no ticket, no "Where are you?" question: a child taps (or
     types) their name and presses 🙋 Request entry (`request`). The window
     shows "Waiting for your teacher" (`paintWaiting`) and asks the server
     again every few seconds (`wait`, `waitDelay`). The teacher's pop-up
     (guest-requests.js) says yes or no.
   - Yes: the server hands THIS device its token, once, and the glue signs in
     exactly as before. No: `paintDeclined` (online? Sign in with Google).
     Nobody answered: `paintExpired` (Ask again). Cancel, ✕ or Escape while
     waiting takes the request back (`cancel`), so the teacher's pop-up never
     shows a child who has gone.
   - A dropped wifi never ends the wait: a failed ask is tried again, slower.

   create(env):
     env.call(op, body)  → Promise of the `guest` action's answer
                           (op: list | request | wait | cancel)
     env.signIn(res)     → Promise; signs in with res.token (glue)
     env.google()        → the ordinary Google sign-in
     env.toast(text)
   =================================================================== */
(function (root) {
  'use strict';

  var LEVELS = ['P3', 'P4', 'P5', 'P6'];
  var NAME_MAX = 60;

  /* ---------------- pure ---------------- */

  function oneLine(v, max) {
    return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max || NAME_MAX);
  }
  function fold(v) {
    return String(v || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  // Every word typed must start a word of the name ("am t" finds Amy Tan).
  function filterNames(list, query) {
    var rows = Array.isArray(list) ? list : [];
    var q = fold(query);
    if (!q) return rows.slice();
    var words = q.split(' ');
    return rows.filter(function (r) {
      var parts = fold(r && (r.label || r.name)).split(' ');
      return words.every(function (w) { return parts.some(function (p) { return p.indexOf(w) === 0; }); });
    });
  }
  // A typed name as the server will read it: two letters at least.
  function typedName(v) {
    var name = oneLine(v, NAME_MAX).replace(/[^\p{L}\p{M}\s'.-]/gu, '').replace(/\s+/g, ' ').trim();
    return (name.match(/\p{L}/gu) || []).length >= 2 ? name : '';
  }
  // The level a typed name starts with: the lesson's own, else P5.
  function startLevel(res) {
    var l = res && typeof res.level === 'string' ? res.level.toUpperCase() : '';
    return LEVELS.indexOf(l) !== -1 ? l : 'P5';
  }
  function subjectWord(s) {
    return s === 'math' ? 'Maths' : s === 'science' ? 'Science' : s === 'both' ? 'Maths & Science' : '';
  }
  // "Amy Tan · P5 Science" — what the confirm step and the toast say.
  function whoLine(me) {
    if (!me) return '';
    var bits = [me.level, subjectWord(me.subject)].filter(Boolean).join(' ');
    return oneLine(me.name, NAME_MAX) + (bits ? ' · ' + bits : '');
  }
  // What a refusal means for the window: back to the list, the closed card, or words.
  function errorPlan(e) {
    var code = e && e.code || '';
    if (code === 'no_lesson') return 'closed';
    if (code === 'guest_off') return 'off';
    if (code === 'guest_gone' || code === 'wrong_list' || code === 'not_on_roster') return 'reload';
    // 🙋 The request is no longer there (a new day, used, another device): ask again.
    if (code === 'request_gone' || code === 'request_used') return 'again';
    return 'say';
  }
  function welcomeText(me) {
    if (!me || !me.name) return 'Signed in as a guest.';
    var first = oneLine(me.name, NAME_MAX).split(' ')[0];
    return 'Welcome, ' + first + '! You are signed in as ' + whoLine(me) + '. Pick a worksheet from 📚.';
  }
  function countdown(ms) {
    var m = Math.ceil(Math.max(0, ms) / 60000);
    if (m <= 1) return 'in a minute';
    if (m < 60) return 'in ' + m + ' minutes';
    var h = Math.floor(m / 60), r = m % 60;
    return 'in ' + h + ' h' + (r ? ' ' + r + ' min' : '');
  }

  /* 🏫 v1.250.0 — who guest sign-in is for, in the words every screen uses.
     One place for them, so the window, the tests and the browser check all
     agree on what a child reads. */
  var CENTRE_ONLY = Object.freeze({
    title: '🏫 Centre guest sign-in',
    ariaLabel: 'Centre guest sign-in — only for students in class at the centre',
    strip: 'Only for students sitting in class at the Polymath centre.',
    stripOnline: 'Learning online or at home? Sign in with Google instead.',
    stripButton: 'Sign in with Google',
    stripButtonTitle: 'Online students: sign in with your own Google account'
  });

  /* 🙋 v1.255.0 — asking the teacher, in the words every screen uses. */
  var REQUEST = Object.freeze({
    lead: 'Tap your name, then press Request entry. Your teacher lets you in.',
    pickFirst: 'Tap your name first',
    button: '🙋 Request entry',
    addButton: '🙋 Request entry',
    waitHead: 'Waiting for your teacher…',
    waitLead: 'Your teacher can see your name and will let you in. Keep this page open.',
    cancel: 'Cancel request',
    noHead: 'Your teacher did not let you in',
    noLead: 'Guest sign-in is only for students in class at the centre. Learning online? Sign in with your own Google account.',
    lateHead: 'Your teacher has not answered',
    lateLead: 'Nobody let you in after ten minutes. Ask again, or put your hand up.',
    askAgain: '🙋 Ask again',
    back: '← Back to the list',
    lost: 'Lost the connection. Still trying…'
  });
  // How long to wait before asking again: every 2.5 s, slower after failures (≤ 15 s).
  var WAIT_MS = 2500;
  function waitDelay(fails) {
    var n = Math.max(0, Math.floor(Number(fails) || 0));
    return Math.min(15000, WAIT_MS * Math.pow(2, Math.min(n, 3)));
  }
  // "Asked just now" / "Asked 3 min ago".
  function agoText(ms) {
    var s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    if (s < 45) return 'Asked just now.';
    var m = Math.max(1, Math.round(s / 60));
    return 'Asked ' + m + ' min ago.';
  }
  // The request a body asks for: a tapped name's id, or a typed name and level.
  function requestBody(kind, pick, name, level) {
    if (kind === 'pick' && pick && pick.id) return { id: String(pick.id) };
    var typed = typedName(name);
    if (!typed) return null;
    return { name: typed, level: LEVELS.indexOf(level) !== -1 ? level : 'P5' };
  }

  var pure = {
    LEVELS: LEVELS, NAME_MAX: NAME_MAX, oneLine: oneLine, fold: fold, filterNames: filterNames, typedName: typedName,
    startLevel: startLevel, subjectWord: subjectWord, whoLine: whoLine, errorPlan: errorPlan, welcomeText: welcomeText, countdown: countdown,
    CENTRE_ONLY: CENTRE_ONLY, REQUEST: REQUEST, WAIT_MS: WAIT_MS, waitDelay: waitDelay, agoText: agoText, requestBody: requestBody
  };

  /* ---------------- the window ---------------- */

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function btn(cls, text, title, fn) {
    var b = el('button', 'btn' + (cls ? ' ' + cls : ''), text);
    b.type = 'button';
    if (title) b.title = title;
    if (fn) b.addEventListener('click', fn);
    return b;
  }

  function create(env) {
    env = env || {};
    var S = { back: null, card: null, body: null, res: null, query: '', pick: null, adding: false, typed: '', level: '', seq: 0, busy: false, timer: 0, req: null };

    // The ordinary Google sign-in, from any screen of this window.
    function toGoogle() { close(); if (env.google) env.google(); }

    function build() {
      if (S.back) return;
      var back = el('div', 'gsBack');
      back.setAttribute('role', 'dialog');
      back.setAttribute('aria-modal', 'true');
      back.setAttribute('aria-label', CENTRE_ONLY.ariaLabel);
      var card = el('div', 'gsCard');
      var head = el('div', 'gsHead');
      head.appendChild(el('h2', null, CENTRE_ONLY.title));
      var x = btn('gsClose', '✕', 'Close', close);
      x.setAttribute('aria-label', 'Close');
      head.appendChild(x);
      card.appendChild(head);
      // 🏫 v1.250.0: who this is for, under the title on every screen.
      var strip = el('div', 'gsOnly');
      strip.setAttribute('role', 'note');
      var stripWords = el('div', 'gsOnlyWords');
      stripWords.appendChild(el('b', 'gsOnlyMain', CENTRE_ONLY.strip));
      stripWords.appendChild(el('span', 'gsOnlySub', CENTRE_ONLY.stripOnline));
      strip.appendChild(stripWords);
      strip.appendChild(btn('gsOnlyGoogle', CENTRE_ONLY.stripButton, CENTRE_ONLY.stripButtonTitle, toGoogle));
      card.appendChild(strip);
      var body = el('div', 'gsBody');
      card.appendChild(body);
      back.appendChild(card);
      // Every key stays here: one-letter tool shortcuts must never fire while
      // a child types their name.
      ['keydown', 'keyup', 'keypress'].forEach(function (type) {
        back.addEventListener(type, function (e) {
          e.stopPropagation();
          if (type === 'keydown' && e.key === 'Escape') { e.preventDefault(); close(); }
        });
      });
      back.addEventListener('pointerdown', function (e) { if (e.target === back) close(); });
      document.body.appendChild(back);
      S.back = back; S.card = card; S.body = body;
      // Escape with the focus fallen back to the page (a redraw dropped it)
      // still closes the window, and goes no further.
      document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || !isOpen() || back.contains(e.target)) return;
        e.preventDefault(); e.stopPropagation(); close();
      }, true);
    }
    function isOpen() { return !!(S.back && S.back.classList.contains('open')); }
    function open() {
      build();
      S.back.classList.add('open');
      S.query = ''; S.pick = null; S.adding = false; S.typed = ''; S.level = '';
      load();
    }
    // 🙋 A request still waiting is taken back, so the teacher's pop-up never
    // shows a child who has gone. Nothing waits on the answer.
    function dropRequest() {
      var req = S.req;
      S.req = null;
      if (!req || !req.id) return;
      Promise.resolve().then(function () { return env.call('cancel', { request: req.id }); }).catch(function () {});
    }
    function close() {
      S.seq++;
      clearTimeout(S.timer);
      S.busy = false;
      dropRequest();
      if (S.back) S.back.classList.remove('open');
    }
    // Empties the body for the next screen, and names that screen on the card
    // (`data-step`).
    function clear(step) {
      if (S.card) S.card.setAttribute('data-step', step || 'main');
      while (S.body.firstChild) S.body.removeChild(S.body.firstChild);
    }

    function paintBusy(text) {
      clear('busy');
      var box = el('div', 'gsCenter');
      box.appendChild(el('div', 'gsSpin'));
      box.appendChild(el('p', 'gsMuted', text));
      S.body.appendChild(box);
    }
    function paintSay(text, again) {
      clear('say');
      var box = el('div', 'gsCenter');
      box.appendChild(el('div', 'gsBig', '😕'));
      box.appendChild(el('p', 'gsMsg', text || 'Something went wrong.'));
      var row = el('div', 'gsRow');
      if (again) row.appendChild(btn('btnPrimary', 'Try again', null, again));
      row.appendChild(btn('', 'Sign in with Google instead', null, function () { close(); if (env.google) env.google(); }));
      box.appendChild(row);
      S.body.appendChild(box);
    }

    function load() {
      var seq = ++S.seq;
      clearTimeout(S.timer);
      paintBusy('Finding the lesson on now…');
      Promise.resolve().then(function () { return env.call('list', {}); }).then(function (res) {
        if (seq !== S.seq) return;
        S.res = res || {};
        if (!S.res.open) return paintClosed(S.res);
        if (!S.level) S.level = startLevel(S.res);
        paintList();
      }, function (e) {
        if (seq !== S.seq) return;
        var plan = errorPlan(e);
        if (plan === 'off') return paintOff(e);
        paintSay((e && e.message) || 'The class list could not be loaded.', load);
      });
    }

    function paintOff(e) {
      clear();
      var box = el('div', 'gsCenter');
      box.appendChild(el('div', 'gsBig', '🔒'));
      box.appendChild(el('p', 'gsMsg', (e && e.message) || 'Guest sign-in is switched off.'));
      box.appendChild(btn('btnPrimary', 'Sign in with Google', null, function () { close(); if (env.google) env.google(); }));
      S.body.appendChild(box);
    }

    // No lesson on now: when the next one is, a countdown, and Check again.
    function paintClosed(res) {
      clear();
      var box = el('div', 'gsCenter');
      box.appendChild(el('div', 'gsBig', '⏳'));
      box.appendChild(el('h3', null, 'No lesson is on right now'));
      box.appendChild(el('p', 'gsMuted', res.message || 'Guest sign-in opens when a lesson is about to start.'));
      var count = el('p', 'gsCount');
      box.appendChild(count);
      var row = el('div', 'gsRow');
      row.appendChild(btn('btnPrimary', 'Check again', null, load));
      row.appendChild(btn('', 'Sign in with Google', null, function () { close(); if (env.google) env.google(); }));
      box.appendChild(row);
      S.body.appendChild(box);
      var next = res.next;
      if (!next || !Number(next.opensAt)) return;
      // Counted on the SERVER's clock: a device clock can be wrong by hours.
      var skew = Number(res.now) ? Number(res.now) - Date.now() : 0;
      var seq = S.seq;
      var tick = function () {
        if (seq !== S.seq || !isOpen()) return;
        var left = Number(next.opensAt) - (Date.now() + skew);
        if (left <= 0) { load(); return; }
        count.textContent = 'Opens ' + countdown(left) + '.';
        S.timer = setTimeout(tick, left < 120000 ? 5000 : 30000);
      };
      tick();
    }

    function paintList() {
      var res = S.res || {};
      clear('list');
      var top = el('div', 'gsLesson');
      top.appendChild(el('div', 'gsLessonLabel', res.slotLabel || 'This lesson'));
      // 🙋 v1.255.0: the teacher lets them in (never a password, never "no parent login").
      top.appendChild(el('p', 'gsMuted gsLead', REQUEST.lead));
      S.body.appendChild(top);

      if (S.adding) return paintAdd(res);

      var search = el('input', 'gsSearch');
      search.type = 'search';
      search.placeholder = 'Type to find your name';
      search.value = S.query;
      search.setAttribute('aria-label', 'Find your name');
      search.autocomplete = 'off';
      S.body.appendChild(search);

      var list = el('div', 'gsNames');
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', 'Children in this lesson');
      S.body.appendChild(list);

      var foot = el('div', 'gsFoot');
      var addBtn = btn('gsAddBtn', '➕ My name isn\'t here', 'Type your name to join this lesson as a guest', function () {
        S.adding = true; S.pick = null;
        S.typed = S.query && !filterNames((res.students || []).concat(res.temps || []), S.query).length ? oneLine(S.query, NAME_MAX) : S.typed;
        paintList();
      });
      foot.appendChild(addBtn);
      var go = btn('btnPrimary gsGo', REQUEST.pickFirst, null, function () { if (S.pick) ask('pick', S.pick, '', ''); });
      foot.appendChild(go);
      S.body.appendChild(foot);

      function syncGo() {
        go.disabled = !S.pick;
        go.textContent = S.pick ? REQUEST.button + ' as ' + S.pick.label : REQUEST.pickFirst;
      }
      function paintNames() {
        while (list.firstChild) list.removeChild(list.firstChild);
        var groups = [{ title: '', rows: filterNames(res.students, S.query) }, { title: 'Added today', rows: filterNames(res.temps, S.query) }];
        var shown = 0;
        groups.forEach(function (g) {
          if (!g.rows.length) return;
          if (g.title) list.appendChild(el('div', 'gsGroup', g.title));
          g.rows.forEach(function (r) {
            shown++;
            var on = !!(S.pick && S.pick.id === r.id);
            var b = btn('gsName' + (on ? ' on' : '') + (r.added ? ' added' : ''), null, null, function () {
              S.pick = { id: r.id, label: r.label };
              paintNames(); syncGo();
            });
            b.setAttribute('role', 'option');
            b.setAttribute('aria-selected', on ? 'true' : 'false');
            b.setAttribute('data-id', r.id);
            b.appendChild(el('span', 'gsNameText', r.label));
            // A label that already says its level ("Ethan Lim (P5)") needs no second tag.
            if (r.level && String(r.label).indexOf('(' + r.level + ')') === -1) b.appendChild(el('span', 'gsLevel', r.level));
            list.appendChild(b);
          });
        });
        if (!shown) {
          list.appendChild(el('p', 'gsMuted gsEmpty', S.query ? 'No name matches "' + S.query + '". Press ➕ to add yours.' : 'No names on this lesson\'s list yet. Press ➕ to add yours.'));
        }
      }
      search.addEventListener('input', function () { S.query = search.value; paintNames(); });
      search.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        var first = list.querySelector('.gsName');
        if (first) first.click();
        else addBtn.click();
      });
      paintNames(); syncGo();
      if (!(root.matchMedia && root.matchMedia('(pointer: coarse)').matches)) setTimeout(function () { search.focus(); }, 0);
    }

    // ➕ A name that is not on the list: typed, with a level, then asked for.
    function paintAdd(res) {
      var box = el('div', 'gsAdd');
      box.appendChild(el('p', 'gsMuted', 'Type your full name (first name and surname). If you are on another class\'s list, the same name finds you there; otherwise you join this lesson as a guest for today. Your teacher lets you in.'));
      var lab = el('label', 'gsField');
      lab.appendChild(el('span', null, 'Your full name'));
      var input = el('input', 'gsNameIn');
      input.type = 'text'; input.maxLength = NAME_MAX; input.autocomplete = 'off'; input.autocapitalize = 'words';
      input.placeholder = 'e.g. Bella Koh';
      input.value = S.typed || '';
      lab.appendChild(input);
      box.appendChild(lab);
      var levLab = el('label', 'gsField');
      levLab.appendChild(el('span', null, 'Your level'));
      var levels = el('div', 'gsLevels');
      levels.setAttribute('role', 'radiogroup');
      LEVELS.forEach(function (l) {
        var b = btn('gsLevelChip' + (S.level === l ? ' on' : ''), l, null, function () {
          S.level = l;
          Array.prototype.forEach.call(levels.children, function (c) { c.classList.toggle('on', c.textContent === l); c.setAttribute('aria-checked', c.textContent === l ? 'true' : 'false'); });
        });
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', S.level === l ? 'true' : 'false');
        levels.appendChild(b);
      });
      levLab.appendChild(levels);
      box.appendChild(levLab);
      var row = el('div', 'gsFoot');
      row.appendChild(btn('', '← Back to the list', null, function () { S.adding = false; paintList(); }));
      var go = btn('btnPrimary gsGo', REQUEST.addButton, null, function () {
        var name = typedName(input.value);
        if (!name) { hint.textContent = 'Type your first name and surname.'; input.focus(); return; }
        ask('typed', null, name, S.level);
      });
      row.appendChild(go);
      box.appendChild(row);
      var hint = el('p', 'gsHint');
      box.appendChild(hint);
      S.body.appendChild(box);
      input.addEventListener('input', function () { S.typed = input.value; hint.textContent = ''; });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') go.click(); });
      setTimeout(function () { input.focus(); }, 0);
    }

    /* 🙋 v1.255.0 — ask the teacher, then wait for the yes. */
    function ask(kind, pick, name, level) {
      if (S.busy) return;
      var body = requestBody(kind, pick, name, level);
      if (!body) return;
      var label = kind === 'pick' ? pick.label : typedName(name);
      dropRequest();
      S.busy = true;
      var seq = ++S.seq;
      clearTimeout(S.timer);
      paintBusy('Asking your teacher to let ' + label + ' in…');
      Promise.resolve().then(function () { return env.call('request', body); }).then(function (res) {
        if (seq !== S.seq) {
          // Closed while asking: take it back at once.
          if (res && res.request && res.request.id) Promise.resolve().then(function () { return env.call('cancel', { request: res.request.id }); }).catch(function () {});
          return;
        }
        S.busy = false;
        var r = (res && res.request) || {};
        if (!r.id) return paintSay('Your teacher could not be asked. Try again.', function () { ask(kind, pick, name, level); });
        var skew = Number(res.now) ? Number(res.now) - Date.now() : 0;
        S.req = { id: String(r.id), label: oneLine(r.name || label, NAME_MAX), at: Number(r.at) || Number(res.now) || Date.now(), skew: skew, again: function () { ask(kind, pick, name, level); } };
        paintWaiting(seq);
      }, function (e) {
        if (seq !== S.seq) return;
        // A dropped wifi or a busy server: Try again asks again. A refusal that
        // asking again cannot change (two children with that name, too many
        // asks today): Try again goes back to the list.
        var retry = !e || e.code === 'offline' || !e.status || e.status >= 500;
        failed(seq, e, retry ? function () { ask(kind, pick, name, level); } : function () { load(); });
      });
    }
    function paintWaiting(seq) {
      var req = S.req;
      clear('wait');
      var box = el('div', 'gsCenter gsWait');
      box.setAttribute('role', 'status');
      box.appendChild(el('div', 'gsBig gsWaitIcon', '🙋'));
      box.appendChild(el('h3', 'gsWaitHead', REQUEST.waitHead));
      var who = el('p', 'gsWaitWho');
      who.appendChild(document.createTextNode('Asked to join as '));
      who.appendChild(el('b', null, req.label));
      who.appendChild(document.createTextNode('.'));
      box.appendChild(who);
      box.appendChild(el('p', 'gsMuted gsWaitLead', REQUEST.waitLead));
      box.appendChild(el('div', 'gsSpin'));
      var ago = el('p', 'gsMuted gsWaitAgo', agoText(Date.now() + req.skew - req.at));
      box.appendChild(ago);
      var row = el('div', 'gsRow');
      row.appendChild(btn('gsWaitCancel', REQUEST.cancel, null, function () { dropRequest(); backToList(); }));
      box.appendChild(row);
      S.body.appendChild(box);
      var fails = 0;
      var tick = function () {
        if (seq !== S.seq || !isOpen() || S.req !== req) return;
        Promise.resolve().then(function () { return env.call('wait', { request: req.id }); }).then(function (res) {
          if (seq !== S.seq || S.req !== req) return;
          fails = 0;
          var status = res && res.status;
          if (status === 'approved' && res.token) { S.req = null; return finish(seq, res, req.label); }
          if (status === 'declined') { S.req = null; return paintDeclined(req); }
          if (status === 'expired') { S.req = null; return paintExpired(req); }
          if (status === 'cancelled') { S.req = null; return backToList(); }
          ago.textContent = agoText(Date.now() + req.skew - req.at);
          S.timer = setTimeout(tick, waitDelay(0));
        }, function (e) {
          if (seq !== S.seq || S.req !== req) return;
          var plan = errorPlan(e);
          if (e && e.code && e.code !== 'offline' && plan !== 'say') { S.req = null; return failed(seq, e, req.again); }
          if (plan === 'say' && e && e.status && e.status < 500) { S.req = null; return failed(seq, e, req.again); }
          // A dropped wifi or a busy server: keep waiting, a little slower.
          fails += 1;
          ago.textContent = REQUEST.lost;
          S.timer = setTimeout(tick, waitDelay(fails));
        });
      };
      S.timer = setTimeout(tick, waitDelay(0));
    }
    // Back to the names (never the ➕ form a typed name came from).
    function backToList() { S.adding = false; S.pick = null; load(); }
    function paintDeclined(req) {
      clear('declined');
      var box = el('div', 'gsCenter gsDeclined');
      box.appendChild(el('div', 'gsBig', '🚫'));
      box.appendChild(el('h3', null, REQUEST.noHead));
      box.appendChild(el('p', 'gsMsg', REQUEST.noLead));
      var row = el('div', 'gsRow');
      row.appendChild(btn('btnPrimary', 'Sign in with Google', null, toGoogle));
      row.appendChild(btn('gsBackList', REQUEST.back, null, backToList));
      box.appendChild(row);
      S.body.appendChild(box);
    }
    function paintExpired(req) {
      clear('expired');
      var box = el('div', 'gsCenter gsExpired');
      box.appendChild(el('div', 'gsBig', '⌛'));
      box.appendChild(el('h3', null, REQUEST.lateHead));
      box.appendChild(el('p', 'gsMsg', REQUEST.lateLead));
      var row = el('div', 'gsRow');
      row.appendChild(btn('btnPrimary gsAskAgain', REQUEST.askAgain, null, req.again));
      row.appendChild(btn('gsBackList', REQUEST.back, null, backToList));
      box.appendChild(row);
      S.body.appendChild(box);
    }

    function finish(seq, res, label) {
      if (seq !== S.seq) return;
      paintBusy('Your teacher let you in. Signing in as ' + label + '…');
      return Promise.resolve(env.signIn(res)).then(function () {
        if (seq !== S.seq) return;
        close();
        if (env.toast) env.toast(welcomeText(res && res.me), 6000);
      }, function (e) {
        if (seq !== S.seq) return;
        paintSay((e && e.message) || 'You could not be signed in. Ask your teacher again.', function () { load(); });
      });
    }
    function failed(seq, e, again) {
      if (seq !== S.seq) return;
      S.busy = false;
      var plan = errorPlan(e);
      if (plan === 'closed') return load();
      if (plan === 'off') return paintOff(e);
      if (plan === 'reload' || plan === 'again') { S.pick = null; if (env.toast) env.toast((e && e.message) || 'Choose again.', 5000); return load(); }
      paintSay((e && e.message) || 'Your teacher could not be asked.', again);
    }

    return { open: open, close: close, isOpen: isOpen, state: function () { return S; } };
  }

  root.GuestSignIn = { pure: pure, create: create };
})(typeof window !== 'undefined' ? window : globalThis);
