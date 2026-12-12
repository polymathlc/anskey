/* 🌐 Web pages in Ans Key, shown to the live class (v1.243.0)

   The live class shares the worksheet by narrowing a capture of THIS tab to
   the worksheet (live-class.js `limitShare`). The moment the teacher went to
   another site — another tab, or away from /anskey — the class lost the
   picture. This window opens the site INSIDE Ans Key, laid exactly over the
   worksheet, and the share is narrowed to the page in it instead
   (`LiveClass.retargetShare`), so the class sees the site and nothing else:
   not the address bar, not this window's buttons, not the answers.

   What a page inside another page can and cannot be:
     - Many sites allow it (PhET, Desmos, GeoGebra, Wikipedia, a YouTube or
       Vimeo video, a Google Doc or Slides in preview, Padlet, Canva designs,
       most school sites).
     - Many refuse it (Google search, YouTube's own pages, Facebook,
       Instagram, X, ChatGPT, most news sites). A page cannot find out that a
       frame was refused — the browser just draws its own "refused to connect"
       box — so a refusal we KNOW about is said before loading
       (`refusesFrame`), and the window always carries one tap to
       🪟 Share a tab instead, which shares any tab or window with its sound.
   Known video sites are turned into their embed address (`embedFor`), which
   is the one address of theirs that is allowed in a frame.

   The rules:
     - `pure.plan(raw, here)` is the ONE door from what was typed to what is
       loaded: http(s) only, never a link with a user name or password in it,
       never javascript:/data:/file:/blob:. Text that is not an address becomes
       a search, opened in a NEW TAB (search engines refuse frames).
     - The frame is sandboxed. A page of this very site loses
       allow-same-origin (with scripts as well, it could reach out of the
       sandbox into Ans Key itself).
     - Teacher only (`env.teacher()` in every handler); a role or account
       change closes it and forgets the page.
     - Every key pressed in the window stops there (the worksheet's one-letter
       tool shortcuts would fire under the address box). Escape puts the
       window away (the page stays loaded, one tap brings it back).
     - Everything is written with textContent.
     - Only the recent addresses are kept (`polymath.webShare.v1`, this
       device), never anything about a student. */
(function (root) {
  'use strict';

  var VERSION = '1.245.0';
  var STORE_KEY = 'polymath.webShare.v1';
  var RECENT_MAX = 8;
  var URL_MAX = 2000;

  // Sites that send "do not put me in a frame". The frame would only show the
  // browser's grey refusal, so these go straight to the tab route (with a
  // "Try here anyway" for the day a site changes its mind).
  var REFUSES = [
    'google.com', 'google.com.sg', 'youtube.com', 'm.youtube.com', 'facebook.com', 'instagram.com', 'x.com', 'twitter.com',
    'tiktok.com', 'linkedin.com', 'reddit.com', 'github.com', 'chatgpt.com', 'chat.openai.com', 'openai.com', 'claude.ai',
    'gemini.google.com', 'mail.google.com', 'accounts.google.com', 'classroom.google.com', 'meet.google.com', 'zoom.us',
    'kahoot.it', 'create.kahoot.it', 'quizizz.com', 'wayground.com', 'blooket.com', 'gimkit.com', 'bbc.com', 'bbc.co.uk',
    'cnn.com', 'nytimes.com', 'straitstimes.com', 'channelnewsasia.com', 'amazon.com', 'shopee.sg', 'lazada.sg',
    'microsoft.com', 'office.com', 'live.com', 'outlook.com', 'apple.com', 'icloud.com', 'notion.so', 'figma.com',
    'stackoverflow.com', 'quora.com', 'pinterest.com', 'netflix.com', 'spotify.com', 'whatsapp.com', 'web.whatsapp.com',
    'telegram.org', 'web.telegram.org', 'moe.gov.sg', 'sls.ldms.sg', 'vle.learning.moe.edu.sg'
  ];
  // Sites known to open well inside a page: the quick buttons, and a word of
  // reassurance in the window.
  var FRIENDLY = ['phet.colorado.edu', 'desmos.com', 'geogebra.org', 'wikipedia.org', 'youtube-nocookie.com', 'player.vimeo.com',
    'docs.google.com', 'padlet.com', 'canva.com', 'mathsisfun.com', 'mathigon.org', 'polypad.amplify.com', 'scratch.mit.edu',
    'ck12.org', 'bbc.co.uk/bitesize', 'nrich.maths.org', 'transum.org', 'mathplayground.com', 'visnos.com', 'oup.com'];
  var QUICK = [
    { label: '🧪 PhET simulations', url: 'https://phet.colorado.edu/en/simulations/browse' },
    { label: '📈 Desmos', url: 'https://www.desmos.com/calculator' },
    { label: '📐 GeoGebra', url: 'https://www.geogebra.org/classic' },
    { label: '🔷 Polypad', url: 'https://polypad.amplify.com/p' },
    { label: '📚 Wikipedia', url: 'https://en.wikipedia.org/wiki/Main_Page' },
    { label: '🔢 Maths is Fun', url: 'https://www.mathsisfun.com/' }
  ];

  function str(v) { return v == null ? '' : String(v); }
  function oneLine(v, max) { return str(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max || URL_MAX); }

  function hostOf(url) {
    try { return new URL(url).hostname.toLowerCase().replace(/\.$/, ''); } catch (e) { return ''; }
  }
  function hostIs(host, base) {
    host = str(host).toLowerCase(); base = str(base).toLowerCase();
    return !!host && !!base && (host === base || host.slice(-(base.length + 1)) === '.' + base);
  }
  // Does this site refuse to be shown inside another page? Its embed
  // addresses (YouTube's /embed, a Google Doc's /preview) are allowed even
  // where the site itself refuses, so `embedFor` runs FIRST and this asks the
  // address actually loaded.
  function refusesFrame(url) {
    var h = hostOf(url);
    if (!h) return false;
    var u = null;
    try { u = new URL(url); } catch (e) { return false; }
    if (hostIs(h, 'youtube.com') && /^\/embed\//.test(u.pathname)) return false;
    if (hostIs(h, 'youtube-nocookie.com')) return false;
    if (h === 'docs.google.com' && /\/(preview|embed|pubhtml|pub)(\/|$)/.test(u.pathname)) return false;
    if (h === 'drive.google.com' && /\/preview$/.test(u.pathname)) return false;
    if ((h === 'www.google.com' || h === 'google.com') && /^\/maps\/embed/.test(u.pathname)) return false;
    if (h === 'docs.google.com' || h === 'drive.google.com') return true;
    return REFUSES.some(function (b) { return hostIs(h, b); });
  }
  function friendly(url) {
    var h = hostOf(url);
    var full = h + (function () { try { return new URL(url).pathname; } catch (e) { return ''; } })();
    return FRIENDLY.some(function (b) { return b.indexOf('/') > 0 ? full.indexOf(b) === 0 || full.indexOf('www.' + b) === 0 : hostIs(h, b); });
  }

  // A seconds count from YouTube's t= / start= (90, 1m30s, 1h2m3s).
  function ytSeconds(t) {
    t = str(t).trim();
    if (!t) return 0;
    if (/^\d+$/.test(t)) return Math.min(86400, parseInt(t, 10));
    var m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i.exec(t);
    if (!m) return 0;
    return Math.min(86400, (parseInt(m[1] || 0, 10) * 3600) + (parseInt(m[2] || 0, 10) * 60) + parseInt(m[3] || 0, 10));
  }
  var YT_ID = /^[A-Za-z0-9_-]{11}$/;
  // The address a site allows in a frame: YouTube and Vimeo's players, a
  // Google Doc / Slides / Sheet / Drive file in preview. Anything else is
  // itself. Returns { url, kind, changed }.
  function embedFor(url) {
    var u;
    try { u = new URL(url); } catch (e) { return { url: url, kind: 'page', changed: false }; }
    var h = u.hostname.toLowerCase();
    var id = '', start = 0;
    if (hostIs(h, 'youtube.com') || h === 'youtu.be' || hostIs(h, 'youtube-nocookie.com')) {
      if (h === 'youtu.be') id = u.pathname.split('/')[1] || '';
      else if (u.pathname === '/watch') id = u.searchParams.get('v') || '';
      else {
        var m = /^\/(?:shorts|embed|live|v)\/([^/?#]+)/.exec(u.pathname);
        if (m) id = m[1];
      }
      start = ytSeconds(u.searchParams.get('t') || u.searchParams.get('start'));
      if (YT_ID.test(id)) {
        var e = 'https://www.youtube-nocookie.com/embed/' + id + '?rel=0&modestbranding=1&playsinline=1' + (start ? '&start=' + start : '');
        return { url: e, kind: 'youtube', changed: e !== url };
      }
      return { url: url, kind: 'page', changed: false };
    }
    if (h === 'vimeo.com' || h === 'www.vimeo.com') {
      var vm = /^\/(\d{5,12})(?:\/([0-9a-f]{6,20}))?/.exec(u.pathname);
      if (vm) {
        var v = 'https://player.vimeo.com/video/' + vm[1] + (vm[2] ? '?h=' + vm[2] : '');
        return { url: v, kind: 'vimeo', changed: true };
      }
    }
    if (h === 'docs.google.com') {
      var dm = /^\/(document|presentation|spreadsheets|forms)\/d\/([A-Za-z0-9_-]{10,})/.exec(u.pathname);
      if (dm && dm[1] !== 'forms') {
        var d = 'https://docs.google.com/' + dm[1] + '/d/' + dm[2] + '/preview';
        return { url: d, kind: 'google', changed: d !== url };
      }
      if (dm && dm[1] === 'forms') {
        var f = 'https://docs.google.com/forms/d/' + dm[2] + '/viewform?embedded=true';
        return { url: f, kind: 'google', changed: f !== url };
      }
    }
    if (h === 'drive.google.com') {
      var fm = /^\/file\/d\/([A-Za-z0-9_-]{10,})/.exec(u.pathname);
      if (fm) {
        var g = 'https://drive.google.com/file/d/' + fm[1] + '/preview';
        return { url: g, kind: 'google', changed: g !== url };
      }
    }
    return { url: u.href, kind: 'page', changed: false };
  }

  var BARE_DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?::\d{1,5})?(?:[/?#].*)?$/i;
  var LOCAL_HOST = /^(?:localhost|127\.\d+\.\d+\.\d+)(?::\d{1,5})?(?:[/?#].*)?$/i;
  // THE ONE DOOR: what was typed → what happens.
  //   { kind: 'frame', url, open, host, embed, friendly, note }
  //   { kind: 'tab',   url, open, host, note }      (the site refuses frames)
  //   { kind: 'search', open, query, note }         (not an address)
  //   { kind: 'bad', note }
  function plan(raw, here) {
    var s = oneLine(raw);
    if (!s) return { kind: 'bad', note: 'Type a web address, like phet.colorado.edu' };
    var scheme = /^([a-z][a-z0-9+.-]{1,20}):/i.exec(s);
    var sch = scheme ? scheme[1].toLowerCase() : '';
    if (sch && sch !== 'http' && sch !== 'https' && !/^[a-z0-9-]+\.[a-z]/i.test(s)) {
      // "localhost:8080" reads as a scheme; anything else with a scheme is refused.
      if (!LOCAL_HOST.test(s)) return { kind: 'bad', note: 'Only web addresses (http or https) open here.' };
    }
    var candidate = '';
    if (sch === 'http' || sch === 'https') candidate = s;
    else if (/\s/.test(s)) candidate = '';
    else if (BARE_DOMAIN.test(s) || LOCAL_HOST.test(s)) candidate = (LOCAL_HOST.test(s) ? 'http://' : 'https://') + s;
    if (!candidate) {
      var q = s.slice(0, 300);
      return { kind: 'search', query: q, open: 'https://www.google.com/search?q=' + encodeURIComponent(q),
        note: 'That is not a web address, so it opens as a search in a new tab. Search pages cannot be shown inside Ans Key — open the result you want and paste its address here.' };
    }
    var u;
    try { u = new URL(candidate); } catch (e) { return { kind: 'bad', note: 'That address cannot be read.' }; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return { kind: 'bad', note: 'Only web addresses (http or https) open here.' };
    if (u.username || u.password) return { kind: 'bad', note: 'An address with a user name or password in it is not opened here.' };
    if (!u.hostname) return { kind: 'bad', note: 'That address has no site in it.' };
    var open = u.href;
    var emb = embedFor(open);
    var host = u.hostname.replace(/^www\./i, '');
    var mine = false;
    try { mine = !!here && new URL(here).origin === u.origin; } catch (e) {}
    if (refusesFrame(emb.url)) {
      return { kind: 'tab', url: emb.url, open: open, host: host, mine: mine,
        note: host + ' does not allow itself to be shown inside another page. Open it in a new tab, then press 🪟 Share a tab and pick that tab — the class sees it with its sound.' };
    }
    var note = '';
    if (emb.kind === 'youtube') note = 'A YouTube video plays in its own player here. Its sound comes out of this computer: for the class to hear it, use 🪟 Share a tab with “Also share tab audio”.';
    else if (emb.kind === 'vimeo') note = 'A Vimeo video plays in its own player here.';
    else if (emb.kind === 'google') note = 'A Google file opens in preview (it must be shared “Anyone with the link”).';
    return { kind: 'frame', url: emb.url, open: open, host: host, embed: emb.kind, friendly: friendly(emb.url), mine: mine, note: note };
  }

  // The frame's sandbox. A page of THIS site loses allow-same-origin: with
  // scripts as well it could reach out of the sandbox into Ans Key.
  function sandboxFor(p) {
    var list = ['allow-scripts', 'allow-forms', 'allow-popups', 'allow-popups-to-escape-sandbox', 'allow-presentation', 'allow-downloads', 'allow-pointer-lock'];
    if (!(p && p.mine)) list.splice(1, 0, 'allow-same-origin');
    return list.join(' ');
  }
  var FRAME_ALLOW = 'fullscreen; autoplay; encrypted-media; picture-in-picture; clipboard-write; accelerometer; gyroscope; web-share';

  function remember(list, url, max) {
    var u = oneLine(url);
    var out = (Array.isArray(list) ? list : []).filter(function (x) { return typeof x === 'string' && x && x !== u; });
    if (u) out.unshift(u);
    return out.slice(0, max || RECENT_MAX);
  }
  function cleanStore(raw) {
    var d = raw && typeof raw === 'object' ? raw : {};
    var recent = (Array.isArray(d.recent) ? d.recent : []).map(function (x) { return oneLine(x); })
      .filter(function (x) { var p = plan(x, ''); return p.kind === 'frame' || p.kind === 'tab'; }).slice(0, RECENT_MAX);
    return { v: 1, recent: recent };
  }
  // A short name for an address in the recent list.
  function shortName(url) {
    try {
      var u = new URL(url);
      var path = u.pathname.replace(/\/+$/, '');
      var last = path.split('/').filter(Boolean).pop() || '';
      last = decodeURIComponent(last).replace(/[-_]+/g, ' ').replace(/\.(html?|php|aspx?)$/i, '');
      var h = u.hostname.replace(/^www\./i, '');
      return (last && last.length < 40 ? h + ' · ' + last : h).slice(0, 60);
    } catch (e) { return oneLine(url, 60); }
  }
  // Where the window goes: exactly over the worksheet area, kept on screen,
  // never smaller than MIN.
  var MIN = { w: 320, h: 260 };
  function boxOver(rect, vw, vh) {
    var r = rect || {};
    var left = Math.max(0, Math.round(Number(r.left) || 0));
    var top = Math.max(0, Math.round(Number(r.top) || 0));
    var right = Math.min(vw, Math.round((Number(r.left) || 0) + (Number(r.width) || vw)));
    var bottom = Math.min(vh, Math.round((Number(r.top) || 0) + (Number(r.height) || vh)));
    var w = right - left, h = bottom - top;
    if (w < MIN.w) { w = Math.min(vw, MIN.w); left = Math.max(0, Math.min(left, vw - w)); }
    if (h < MIN.h) { h = Math.min(vh, MIN.h); top = Math.max(0, Math.min(top, vh - h)); }
    return { left: left, top: top, width: w, height: h };
  }
  // What the class sees, in the window's own words.
  function shareLine(kind, live) {
    if (!live) return { text: 'Not in a live class — only you see this page.', state: 'off' };
    if (kind === 'web') return { text: '🔴 Your students see this page', state: 'live' };
    if (kind === 'window') return { text: '🪟 Your students see the other tab you shared', state: 'other' };
    if (kind === 'worksheet') return { text: 'Your students see the worksheet', state: 'other' };
    return { text: 'You are not sharing — press 🖥 Share screen and the class sees this page', state: 'ready' };
  }

  var pure = {
    VERSION: VERSION, STORE_KEY: STORE_KEY, RECENT_MAX: RECENT_MAX, REFUSES: REFUSES, FRIENDLY: FRIENDLY, QUICK: QUICK, MIN: MIN,
    FRAME_ALLOW: FRAME_ALLOW, hostIs: hostIs, refusesFrame: refusesFrame, friendly: friendly, ytSeconds: ytSeconds, embedFor: embedFor,
    plan: plan, sandboxFor: sandboxFor, remember: remember, cleanStore: cleanStore, shortName: shortName, boxOver: boxOver, shareLine: shareLine
  };

  /* ================= the window ================= */
  function create(env) {
    env = env || {};
    var doc = root.document;
    var S = { panel: null, open: false, shown: false, plan: null, frame: null, stage: null, input: null, live: { live: false, kind: '' },
      store: null, ro: null, back: [], fwd: [] };
    var teacher = function () { try { return !!(env.teacher && env.teacher()); } catch (e) { return false; } };
    var say = function (m) { try { if (env.toast) env.toast(m); } catch (e) {} };

    function el(tag, cls, text) {
      var e = doc.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }
    function button(cls, text, title, fn) {
      var b = el('button', 'wbBtn' + (cls ? ' ' + cls : ''), text);
      b.type = 'button';
      if (title) b.title = title;
      b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); if (!teacher()) { closeAll(); return; } fn(e); });
      return b;
    }
    function loadStore() {
      if (S.store) return S.store;
      var raw = null;
      try { raw = JSON.parse(root.localStorage.getItem(STORE_KEY) || 'null'); } catch (e) {}
      S.store = cleanStore(raw);
      return S.store;
    }
    function saveStore() {
      try { root.localStorage.setItem(STORE_KEY, JSON.stringify(S.store)); } catch (e) {}
    }

    function build() {
      if (S.panel) return S.panel;
      var p = el('div', 'wbPanel');
      p.id = 'webShare';
      p.setAttribute('role', 'dialog');
      p.setAttribute('aria-label', 'Web page');
      p.hidden = true;

      var head = el('div', 'wbHead');
      var nav = el('div', 'wbNav');
      S.backBtn = button('wbIcon', '◀', 'Back', goBack);
      S.fwdBtn = button('wbIcon', '▶', 'Forward', goFwd);
      S.reloadBtn = button('wbIcon', '↻', 'Load the page again', function () { if (S.plan) show(S.plan, true); });
      nav.appendChild(S.backBtn); nav.appendChild(S.fwdBtn); nav.appendChild(S.reloadBtn);
      head.appendChild(nav);

      var form = el('form', 'wbForm');
      S.input = el('input', 'wbAddr');
      S.input.type = 'text';
      S.input.setAttribute('inputmode', 'url');
      S.input.setAttribute('autocomplete', 'off');
      S.input.setAttribute('autocapitalize', 'off');
      S.input.setAttribute('spellcheck', 'false');
      S.input.setAttribute('aria-label', 'Web address');
      S.input.placeholder = 'Type a web address — phet.colorado.edu, desmos.com, a YouTube link…';
      form.appendChild(S.input);
      var go = el('button', 'wbBtn wbGo', 'Go');
      go.type = 'submit';
      form.appendChild(go);
      form.addEventListener('submit', function (e) {
        e.preventDefault(); e.stopPropagation();
        if (!teacher()) { closeAll(); return; }
        navigate(S.input.value);
      });
      var acts = el('div', 'wbActs');
      S.shareBtn = button('wbShare', '🖥 Share screen', 'Share with the class', function () { if (env.toggleShare) env.toggleShare(); });
      S.tabBtn = button('wbTab', '🖥 Screen / window / tab', 'Share your entire screen, a window or another tab, with its sound — for a site that will not open here', function () { if (env.shareTab) env.shareTab(); });
      S.openBtn = button('', '↗ New tab', 'Open this page in a new browser tab', function () { openOutside(); });
      S.hideBtn = button('', '📄 Worksheet', 'Back to the worksheet — the page stays loaded, 🌐 brings it back (Esc)', function () { hide(); });
      S.closeBtn = button('wbIcon wbClose', '✕', 'Close the web page', function () { closeAll(); });
      // The buttons sit on the LEFT, the address box takes the rest: the live
      // class window usually floats at the right, over the page's top corner.
      [S.closeBtn, S.hideBtn, S.shareBtn, S.tabBtn, S.openBtn].forEach(function (b) { acts.appendChild(b); });
      head.appendChild(acts);
      head.appendChild(form);
      p.appendChild(head);

      S.status = el('div', 'wbStatus');
      S.statusText = el('span', 'wbStatusText');
      S.status.appendChild(S.statusText);
      S.hint = el('span', 'wbHint', '');
      S.status.appendChild(S.hint);
      p.appendChild(S.status);

      // The stage is what the class sees: ONLY the page (Element Capture
      // narrows the share to it; `data-share="web"` tells the live class).
      S.stage = el('div', 'wbStage');
      S.stage.setAttribute('data-share', 'web');
      S.home = el('div', 'wbHome');
      S.stage.appendChild(S.home);
      p.appendChild(S.stage);

      // Every key stops here: the worksheet's tool shortcuts must not fire
      // under the address box. Escape puts the window away.
      ['keydown', 'keyup', 'keypress'].forEach(function (t) {
        p.addEventListener(t, function (e) {
          e.stopPropagation();
          if (t === 'keydown' && e.key === 'Escape') { e.preventDefault(); hide(); }
        });
      });
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'paste', 'copy', 'cut', 'drop', 'dragover'].forEach(function (t) {
        p.addEventListener(t, function (e) { e.stopPropagation(); }, { passive: t !== 'drop' && t !== 'dragover' });
      });

      // The pill that brings a put-away page back.
      S.pill = el('button', 'wbPill', '🌐 Web page');
      S.pill.type = 'button';
      S.pill.hidden = true;
      S.pill.title = 'Show the web page again';
      S.pill.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); if (!teacher()) { closeAll(); return; } reveal(); });
      ['keydown', 'pointerdown'].forEach(function (t) { S.pill.addEventListener(t, function (e) { e.stopPropagation(); }); });

      doc.body.appendChild(p);
      doc.body.appendChild(S.pill);
      S.panel = p;
      root.addEventListener('resize', place);
      root.addEventListener('scroll', place, true);
      paintHome();
      paintStatus();
      return p;
    }

    function viewerRect() {
      var v = typeof env.viewer === 'function' ? env.viewer() : null;
      if (v && v.getBoundingClientRect) {
        var r = v.getBoundingClientRect();
        if (r.width > 40 && r.height > 40) return r;
      }
      return { left: 0, top: 60, width: root.innerWidth, height: root.innerHeight - 60 };
    }
    function place() {
      if (!S.panel || S.panel.hidden) return;
      var b = boxOver(viewerRect(), root.innerWidth || 1024, root.innerHeight || 768);
      var st = S.panel.style;
      st.left = b.left + 'px'; st.top = b.top + 'px'; st.width = b.width + 'px'; st.height = b.height + 'px';
    }
    function watchViewer() {
      if (S.ro || typeof root.ResizeObserver !== 'function') return;
      var v = typeof env.viewer === 'function' ? env.viewer() : null;
      if (!v) return;
      try { S.ro = new root.ResizeObserver(place); S.ro.observe(v); } catch (e) { S.ro = null; }
    }

    function paintHome() {
      var h = S.home;
      while (h.firstChild) h.removeChild(h.firstChild);
      h.appendChild(el('h2', 'wbHomeTitle', '🌐 Show a website to the class'));
      h.appendChild(el('p', 'wbHomeText', 'Type an address above. The page opens here, over the worksheet, and while you share your screen the class sees this page — never the address bar or these buttons.'));
      var q = el('div', 'wbChips');
      QUICK.forEach(function (x) {
        q.appendChild(button('wbChip', x.label, x.url, function () { navigate(x.url); }));
      });
      h.appendChild(el('div', 'wbHomeHead', 'Opens well here'));
      h.appendChild(q);
      var rec = loadStore().recent;
      if (rec.length) {
        h.appendChild(el('div', 'wbHomeHead', 'Recent'));
        var r = el('div', 'wbChips');
        rec.forEach(function (u) { var c = button('wbChip wbRecent', shortName(u), u, function () { navigate(u); }); r.appendChild(c); });
        h.appendChild(r);
      }
      var tip = el('p', 'wbHomeTip', 'Some sites (Google, YouTube’s own pages, Facebook, news sites) refuse to open inside another page. For those, open them in a new tab and press 🪟 Share a tab. A YouTube video link opens here in its player.');
      h.appendChild(tip);
      h.hidden = !!S.frame || !!S.card;
    }

    function clearStage() {
      if (S.frame) { try { S.frame.src = 'about:blank'; } catch (e) {} S.frame.remove(); S.frame = null; }
      if (S.card) { S.card.remove(); S.card = null; }
    }
    function tabCard(p) {
      var c = el('div', 'wbCard');
      c.appendChild(el('h2', 'wbCardTitle', '🪟 ' + p.host + ' opens in a tab'));
      c.appendChild(el('p', 'wbCardText', p.note));
      var row = el('div', 'wbCardRow');
      row.appendChild(button('wbPrimary', '1 · ↗ Open it in a new tab', p.open, function () { openUrl(p.open); }));
      row.appendChild(button('wbPrimary', '2 · 🪟 Share that tab', 'Pick the tab in the browser’s list — tick “Also share tab audio” for sound', function () { if (env.shareTab) env.shareTab(); }));
      c.appendChild(row);
      var again = button('wbLink', 'Try showing it here anyway', 'Load it in this window (it may be refused)', function () {
        show({ kind: 'frame', url: p.url, open: p.open, host: p.host, mine: p.mine, forced: true, note: 'If you see “refused to connect”, this site does not allow it — use the tab instead.' }, true);
      });
      c.appendChild(again);
      return c;
    }
    function show(p, noHistory) {
      build();
      if (!p || p.kind === 'bad') { say((p && p.note) || 'That address cannot be opened.'); return; }
      if (p.kind === 'search') { say(p.note); openUrl(p.open); return; }
      if (!noHistory && S.plan && S.plan.open !== p.open) { S.back.push(S.plan); S.fwd = []; if (S.back.length > 30) S.back.shift(); }
      S.plan = p;
      clearStage();
      if (p.kind === 'tab') {
        S.card = tabCard(p);
        S.stage.appendChild(S.card);
      } else {
        var f = el('iframe', 'wbFrame');
        f.setAttribute('sandbox', sandboxFor(p));
        f.setAttribute('allow', FRAME_ALLOW);
        f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
        f.setAttribute('title', 'Web page: ' + p.host);
        f.setAttribute('allowfullscreen', '');
        f.addEventListener('load', function () { if (S.frame === f) { S.loading = false; paintStatus(); } });
        f.src = p.url;
        S.frame = f; S.loading = true;
        S.stage.appendChild(f);
        S.store = loadStore();
        S.store.recent = remember(S.store.recent, p.open);
        saveStore();
      }
      S.input.value = p.open;
      paintHome();
      paintStatus();
      reveal();
    }
    function navigate(raw) {
      if (!teacher()) return;
      show(plan(raw, root.location ? root.location.href : ''));
    }
    function goBack() { if (!S.back.length) return; if (S.plan) S.fwd.push(S.plan); show(S.back.pop(), true); }
    function goFwd() { if (!S.fwd.length) return; if (S.plan) S.back.push(S.plan); show(S.fwd.pop(), true); }
    function openUrl(u) {
      var p = plan(u, '');
      if (p.kind === 'bad') { say(p.note); return; }
      var w = null;
      try { w = root.open(p.open, '_blank', 'noopener'); } catch (e) {}
      if (w === null && root.open) { /* noopener returns null by design; nothing to report */ }
    }
    function openOutside() { if (S.plan) openUrl(S.plan.open); else say('Open a page first.'); }

    function paintStatus() {
      if (!S.panel) return;
      var line = shareLine(S.shown ? S.live.kind : '', S.live.live);
      if (S.live.live && S.live.kind && S.live.kind !== 'web' && S.shown) {
        // Sharing, but the class is not seeing this window: say what they DO see.
        line = shareLine(S.live.kind, true);
      }
      S.statusText.textContent = line.text;
      S.status.setAttribute('data-state', line.state);
      var hint = '';
      if (S.plan && S.plan.kind === 'frame') {
        hint = S.plan.note || (S.loading ? 'Loading ' + S.plan.host + '…' : (S.plan.friendly ? '' : 'Blank page, or “refused to connect”? That site does not allow it — press 🪟 Share a tab.'));
      }
      S.hint.textContent = hint;
      var w = env.shareWords ? env.shareWords(S.live.kind, S.live.live) : null;
      S.shareBtn.textContent = w ? w.label : (S.live.kind ? '🔴 Stop sharing' : '🖥 Share screen');
      if (w) S.shareBtn.title = w.title;
      S.shareBtn.classList.toggle('on', !!S.live.kind);
      S.shareBtn.hidden = !S.live.live;
      S.tabBtn.hidden = !S.live.live;
      S.backBtn.disabled = !S.back.length;
      S.fwdBtn.disabled = !S.fwd.length;
      S.reloadBtn.disabled = !S.plan;
      S.openBtn.disabled = !S.plan;
    }

    // The live class narrows its share to `target()`; tell it whenever that
    // changes (the page came up, went away, or a first page loaded).
    function currentTarget() { return S.shown && S.stage && S.frame ? S.stage : null; }
    function tellPage() {
      var t = currentTarget();
      if (t === S.told) return;
      S.told = t;
      try { if (env.changed) env.changed(!!t); } catch (e) {}
    }
    function reveal() {
      if (!teacher()) return;
      build();
      watchViewer();
      S.panel.hidden = false;
      S.pill.hidden = true;
      S.open = true;
      S.shown = true;
      place();
      paintStatus();
      if (!S.plan) { try { S.input.focus({ preventScroll: true }); } catch (e) { S.input.focus(); } }
      tellPage();
    }
    function hide() {
      if (!S.panel) return;
      S.panel.hidden = true;
      S.shown = false;
      S.pill.hidden = !S.plan;
      try { if (doc.activeElement && S.panel.contains(doc.activeElement)) doc.activeElement.blur(); } catch (e) {}
      tellPage();
    }
    function closeAll() {
      clearStage();
      S.plan = null; S.back = []; S.fwd = []; S.loading = false;
      if (S.panel) { S.panel.hidden = true; if (S.input) S.input.value = ''; paintHome(); }
      if (S.pill) S.pill.hidden = true;
      S.shown = false; S.open = false;
      try { if (doc.activeElement && S.panel && S.panel.contains(doc.activeElement)) doc.activeElement.blur(); } catch (e) {}
      tellPage();
    }
    // The toolbar's 🌐: open (or bring back), or put away when it is up.
    function toggle() {
      if (!teacher()) { say('The web page is the teacher’s.'); return; }
      if (S.shown) hide(); else reveal();
    }
    function open(url) {
      if (!teacher()) { say('The web page is the teacher’s.'); return; }
      if (url) navigate(url); else reveal();
    }
    // The live class says what the class sees (LiveClass env.shareChanged).
    function shareChanged(st) {
      S.live = { live: !!(st && st.live), kind: (st && st.kind) || '' };
      paintStatus();
    }
    function roleChanged() { if (!teacher()) closeAll(); }

    return {
      open: open, toggle: toggle, hide: hide, close: closeAll, navigate: navigate, shareChanged: shareChanged, roleChanged: roleChanged,
      isShown: function () { return !!S.shown; },
      // What the live class narrows its share to while the page is up.
      target: currentTarget,
      state: function () { return { shown: !!S.shown, open: !!S.open, plan: S.plan ? JSON.parse(JSON.stringify(S.plan)) : null, live: S.live }; }
    };
  }

  root.WebShare = { pure: pure, create: create, VERSION: VERSION };
})(typeof window !== 'undefined' ? window : globalThis);
