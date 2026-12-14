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

   🔑 v1.227.0 — THE TEACHER'S PASSWORD. Signing in (a name tapped or typed,
   never the list itself) needs the guest password, typed by the teacher on
   the child's device: that typing is the teacher's approval, so nothing
   afterwards (My Hero included) asks for one. The SERVER checks it, against a
   keyed hash; this file never knows what it is. "Remember on this device
   until tonight" keeps the server's day TICKET (env.ticket / env.remember),
   never the password, and a ticket the server no longer takes is forgotten.

   🏫 v1.250.0 — CENTRE ONLY, AND IT SAYS SO. Zhi Kai, 14 Dec 2026: "The
   guest system many students use they should not be using unless they are
   physical students. Make the option of writing guest clearer so students
   don't use it if they are online students."
   - The window is "🏫 Centre guest sign-in", and every screen after the first
     carries the amber strip (`.gsOnly`): "Only for students sitting in class
     at the Polymath centre. Learning online or at home? Sign in with Google
     instead." with its own Sign in with Google button.
   - It opens on ONE question first (`paintPlace`): "Where are you right
     now?" — 🏫 In class at the centre, or 💻 Learning online. Online leads to
     `paintOnline`, which explains why and offers Sign in with Google (and a
     way back if they tapped the wrong one). Nothing is asked of the server
     until 🏫 is chosen.
   - A device the teacher approved today (a remembered ticket, `placeAsked`)
     is at the centre already, so the next child there is not asked again.
   - The words live in `CENTRE_ONLY` (pure), so the tests read the same ones.
   - This is the window's half. The server still decides everything else, and
     the teacher's password is still what actually lets a child in: if online
     students are getting through, the password has got out — change it in
     🎥 Live class → options.

   create(env):
     env.call(op, body)  → Promise of the `guest` action's answer
     env.ticket()        → today's remembered ticket, or ''
     env.remember(t)     → keep a ticket for today ('' forgets it)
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
    if (code === 'code_required' || code === 'code_wrong') return 'code';
    return 'say';
  }
  function welcomeText(me) {
    if (!me || !me.name) return 'Signed in as a guest.';
    var first = oneLine(me.name, NAME_MAX).split(' ')[0];
    return 'Welcome, ' + first + '! You are signed in as ' + whoLine(me) + '. Pick a worksheet from 📚.';
  }
  // What is typed as the password: digits only, at most 8.
  function cleanCode(v) { return String(v == null ? '' : v).replace(/\D+/g, '').slice(0, 8); }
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
    stripButtonTitle: 'Online students: sign in with your own Google account',
    placeHead: 'Where are you right now?',
    placeLead: 'Guest sign-in is only for students in the classroom with their teacher.',
    places: Object.freeze([
      Object.freeze({ key: 'centre', icon: '🏫', head: 'In class at the centre', sub: 'Sitting in the classroom with your teacher' }),
      Object.freeze({ key: 'online', icon: '💻', head: 'Learning online', sub: 'At home, on Zoom, or anywhere else' })
    ]),
    onlineIcon: '💻',
    onlineHead: 'Online students sign in with Google',
    onlineLead: 'Guest sign-in is only for students sitting in class at the centre. When you learn online, sign in with your own Google account (or your parent\'s), so your worksheets, marks and progress are saved to you.',
    onlineGoogle: 'Sign in with Google',
    onlineBack: '← I\'m in class at the centre'
  });
  // Whether the window asks "Where are you right now?" first. A ticket the
  // teacher's password left on this device today means the teacher has
  // already approved it at the centre, so the next child is not asked again.
  function placeAsked(ticket) {
    return !/^[A-Za-z0-9_-]{32}$/.test(String(ticket == null ? '' : ticket));
  }
  // A place a button may name: 'centre' | 'online' (anything else is no answer).
  function cleanPlace(v) {
    var k = String(v == null ? '' : v);
    return CENTRE_ONLY.places.some(function (p) { return p.key === k; }) ? k : '';
  }

  var pure = {
    LEVELS: LEVELS, NAME_MAX: NAME_MAX, oneLine: oneLine, fold: fold, filterNames: filterNames, typedName: typedName,
    startLevel: startLevel, subjectWord: subjectWord, whoLine: whoLine, errorPlan: errorPlan, welcomeText: welcomeText, countdown: countdown, cleanCode: cleanCode,
    CENTRE_ONLY: CENTRE_ONLY, placeAsked: placeAsked, cleanPlace: cleanPlace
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
    var S = { back: null, card: null, body: null, res: null, query: '', pick: null, adding: false, typed: '', level: '', seq: 0, busy: false, timer: 0, remember: false, place: '' };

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
      // 🏫 v1.250.0: who this is for, under the title on every screen after
      // the first question (the CSS hides it while that question is asked,
      // where it would only repeat it).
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
      S.query = ''; S.pick = null; S.adding = false; S.typed = ''; S.level = ''; S.place = '';
      // 🏫 v1.250.0: "Where are you right now?" first, unless the teacher has
      // already approved this device at the centre today.
      if (placeAsked(env.ticket ? env.ticket() : '')) paintPlace();
      else { S.place = 'centre'; load(); }
    }
    function close() {
      S.seq++;
      clearTimeout(S.timer);
      S.busy = false;
      if (S.back) S.back.classList.remove('open');
    }
    // Empties the body for the next screen, and names that screen on the card
    // (`data-step`), which is how the CSS knows when to show the strip.
    function clear(step) {
      if (S.card) S.card.setAttribute('data-step', step || 'main');
      while (S.body.firstChild) S.body.removeChild(S.body.firstChild);
    }

    /* 🏫 v1.250.0 — the first question: where is this child? */
    function paintPlace() {
      S.seq++;
      clearTimeout(S.timer);
      S.busy = false;
      clear('place');
      var box = el('div', 'gsPlace');
      box.appendChild(el('h3', 'gsPlaceHead', CENTRE_ONLY.placeHead));
      box.appendChild(el('p', 'gsMuted gsPlaceLead', CENTRE_ONLY.placeLead));
      var row = el('div', 'gsPlaces');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', CENTRE_ONLY.placeHead);
      CENTRE_ONLY.places.forEach(function (p) {
        var b = btn('gsPlaceBtn gsPlace-' + p.key, null, null, function () { choosePlace(p.key); });
        b.setAttribute('data-place', p.key);
        b.appendChild(el('span', 'gsPlaceIcon', p.icon));
        var words = el('span', 'gsPlaceWords');
        words.appendChild(el('b', 'gsPlaceName', p.head));
        words.appendChild(el('span', 'gsPlaceSub', p.sub));
        b.appendChild(words);
        row.appendChild(b);
      });
      box.appendChild(row);
      S.body.appendChild(box);
      if (!(root.matchMedia && root.matchMedia('(pointer: coarse)').matches)) {
        setTimeout(function () { var first = row.querySelector('.gsPlaceBtn'); if (first && isOpen()) first.focus(); }, 0);
      }
    }
    function choosePlace(place) {
      S.place = cleanPlace(place);
      if (S.place === 'online') return paintOnline();
      if (S.place === 'centre') return load();
      paintPlace();
    }
    // 💻 An online student: why guest sign-in is not for them, and the way in that is.
    function paintOnline() {
      S.seq++;
      clearTimeout(S.timer);
      clear('online');
      var box = el('div', 'gsCenter gsOnline');
      box.appendChild(el('div', 'gsBig', CENTRE_ONLY.onlineIcon));
      box.appendChild(el('h3', 'gsOnlineHead', CENTRE_ONLY.onlineHead));
      box.appendChild(el('p', 'gsMsg gsOnlineLead', CENTRE_ONLY.onlineLead));
      var row = el('div', 'gsRow');
      var google = btn('btnPrimary gsOnlineGoogle', CENTRE_ONLY.onlineGoogle, null, toGoogle);
      row.appendChild(google);
      row.appendChild(btn('gsOnlineBack', CENTRE_ONLY.onlineBack, null, paintPlace));
      box.appendChild(row);
      S.body.appendChild(box);
      setTimeout(function () { if (isOpen()) google.focus(); }, 0);
    }

    function paintBusy(text) {
      clear();
      var box = el('div', 'gsCenter');
      box.appendChild(el('div', 'gsSpin'));
      box.appendChild(el('p', 'gsMuted', text));
      S.body.appendChild(box);
    }
    function paintSay(text, again) {
      clear();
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
      clear();
      var top = el('div', 'gsLesson');
      top.appendChild(el('div', 'gsLessonLabel', res.slotLabel || 'This lesson'));
      // 🏫 v1.250.0: the old line here promised no parent login, which read as
      // an invitation to online students. The teacher types the password next.
      top.appendChild(el('p', 'gsMuted', 'Tap your name. Your teacher types the password next.'));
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
      var go = btn('btnPrimary gsGo', 'Tap your name first', null, function () { if (S.pick) enter(S.pick); });
      foot.appendChild(go);
      S.body.appendChild(foot);

      function syncGo() {
        go.disabled = !S.pick;
        go.textContent = S.pick ? 'I am ' + S.pick.label + ' — sign me in' : 'Tap your name first';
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

    // ➕ A name that is not on the list: typed, with a level, then signed in.
    function paintAdd(res) {
      var box = el('div', 'gsAdd');
      box.appendChild(el('p', 'gsMuted', 'Type your full name (first name and surname). If you are on another class\'s list, the same name finds you there; otherwise you join this lesson as a guest for today.'));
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
      var go = btn('btnPrimary gsGo', 'Add me and sign in', null, function () {
        var name = typedName(input.value);
        if (!name) { hint.textContent = 'Type your first name and surname.'; input.focus(); return; }
        add(name, S.level);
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

    function finish(seq, res, label, usedCode) {
      if (seq !== S.seq) return;
      // 🔑 A password the teacher asked to remember: keep the server's ticket for today.
      if (res && res.ticket && env.remember && (S.remember || !usedCode)) env.remember(res.ticket);
      paintBusy('Signing in as ' + label + '…');
      return Promise.resolve(env.signIn(res)).then(function () {
        if (seq !== S.seq) return;
        close();
        if (env.toast) env.toast(welcomeText(res && res.me), 6000);
      });
    }
    function failed(seq, e, again, label, usedCode) {
      if (seq !== S.seq) return;
      S.busy = false;
      var plan = errorPlan(e);
      if (plan === 'closed') return load();
      if (plan === 'off') return paintOff(e);
      if (plan === 'reload') { S.pick = null; if (env.toast) env.toast((e && e.message) || 'Choose again.', 5000); return load(); }
      if (plan === 'code') {
        // A ticket the server no longer takes (a new day, a new password) is forgotten.
        if (!usedCode && env.remember) env.remember('');
        return paintCode(label, again, usedCode && e.code === 'code_wrong');
      }
      paintSay((e && e.message) || 'You could not be signed in.', function () { again(''); });
    }
    // The approval sent with a sign-in: the password just typed, else today's ticket.
    function approval(code) {
      if (code) return { code: code };
      var ticket = env.ticket ? env.ticket() : '';
      return ticket ? { ticket: ticket } : {};
    }
    function attempt(op, payload, label, code, busyText) {
      if (S.busy) return;
      var again = function (c) { attempt(op, payload, label, c, busyText); };
      // No password and no ticket: ask for the password straight away.
      if (!code && !(env.ticket && env.ticket())) { ++S.seq; return paintCode(label, again, false); }
      S.busy = true;
      var seq = ++S.seq;
      paintBusy(busyText);
      var body = {};
      Object.keys(payload).forEach(function (k) { body[k] = payload[k]; });
      var ap = approval(code);
      Object.keys(ap).forEach(function (k) { body[k] = ap[k]; });
      Promise.resolve().then(function () { return env.call(op, body); })
        .then(function (res) { return finish(seq, res, op === 'add' ? ((res && res.me && res.me.name) || label) : label, !!code); })
        .then(function () { S.busy = false; }, function (e) { failed(seq, e, again, label, !!code); });
    }
    function enter(pick, code) { attempt('enter', { id: pick.id }, pick.label, code || '', 'Checking ' + pick.label + '…'); }
    function add(name, level, code) { attempt('add', { name: name, level: level }, name, code || '', 'Adding ' + name + '…'); }

    // 🔑 The teacher types the guest password on the child's device.
    function paintCode(label, again, wrong) {
      clear();
      var box = el('div', 'gsCode');
      box.appendChild(el('div', 'gsCodeIcon', '🔑'));
      box.appendChild(el('h3', 'gsCodeHead', 'Teacher\'s password'));
      box.appendChild(el('p', 'gsCodeLead', 'Ask your teacher to type the guest password to sign in ' + oneLine(label, NAME_MAX) + '.'));
      var input = el('input', 'gsCodeIn');
      input.type = 'password';
      input.setAttribute('inputmode', 'numeric');
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('maxlength', '8');
      input.setAttribute('aria-label', 'Guest password');
      input.placeholder = '••••';
      box.appendChild(input);
      var hint = el('p', 'gsHint gsCodeHint', wrong ? 'That password is not right. Try again.' : '');
      hint.setAttribute('role', 'status');
      box.appendChild(hint);
      var lab = el('label', 'gsCodeKeep');
      var keep = el('input');
      keep.type = 'checkbox';
      keep.className = 'gsCodeKeepBox';
      keep.checked = !!S.remember;
      keep.addEventListener('change', function () { S.remember = keep.checked; });
      lab.appendChild(keep);
      lab.appendChild(el('span', '', 'Remember on this device until tonight'));
      box.appendChild(lab);
      var row = el('div', 'gsRow');
      row.appendChild(btn('', '← Back to the list', null, function () { S.adding = false; load(); }));
      var go = btn('btnPrimary gsGo gsCodeGo', 'Sign in', null, function () {
        var code = cleanCode(input.value);
        if (code.length < 4) { hint.textContent = 'The password is at least 4 numbers.'; input.focus(); return; }
        again(code);
      });
      row.appendChild(go);
      box.appendChild(row);
      input.addEventListener('input', function () {
        var c = cleanCode(input.value);
        if (c !== input.value) input.value = c;
        hint.textContent = '';
      });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') go.click(); });
      S.body.appendChild(box);
      setTimeout(function () { input.focus(); }, 0);
    }

    return { open: open, close: close, isOpen: isOpen, state: function () { return S; }, place: choosePlace };
  }

  root.GuestSignIn = { pure: pure, create: create };
})(typeof window !== 'undefined' ? window : globalThis);
