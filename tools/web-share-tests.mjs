// 🌐 Web pages in Ans Key, shown to the live class (v1.243.0).
// Runs web-share.js's pure rules in a vm, reads the safety rules off the
// source, and checks the live class's half (shareWords, the tab share's
// constraints, the splitter) and the glue in index.html.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ROOT = new URL('../', import.meta.url);
const src = fs.readFileSync(new URL('web-share.js', ROOT), 'utf8');
const css = fs.readFileSync(new URL('web-share.css', ROOT), 'utf8');
const lcSrc = fs.readFileSync(new URL('live-class.js', ROOT), 'utf8');
const lcCss = fs.readFileSync(new URL('live-class.css', ROOT), 'utf8');
const html = fs.readFileSync(new URL('index.html', ROOT), 'utf8');

function load(file) {
  const ctx = { console, URL, URLSearchParams, setTimeout, clearTimeout };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL(file, ROOT), 'utf8'), ctx);
  return ctx;
}
const W = load('web-share.js').WebShare;
const P = W.pure;
const LC = load('live-class.js').LiveClass.pure;
const plain = v => JSON.parse(JSON.stringify(v));
const HERE = 'https://polymathlc.com.sg/anskey/';

test('the module loads with no DOM and exposes pure + create', () => {
  assert.equal(typeof W.create, 'function');
  assert.equal(P.VERSION, '1.246.0');
  assert.equal(P.STORE_KEY, 'polymath.webShare.v1');
});

test('plan: a bare domain becomes https and loads in the frame', () => {
  const p = P.plan('phet.colorado.edu/en/simulations/browse', HERE);
  assert.equal(p.kind, 'frame');
  assert.equal(p.url, 'https://phet.colorado.edu/en/simulations/browse');
  assert.equal(p.host, 'phet.colorado.edu');
  assert.equal(p.friendly, true);
  assert.equal(P.plan('www.desmos.com/calculator', HERE).url, 'https://www.desmos.com/calculator');
  assert.equal(P.plan('  https://www.geogebra.org/classic  ', HERE).kind, 'frame');
});

test('plan: only http(s), never credentials, never script/data/file/blob', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'file:///etc/passwd', 'blob:https://x.com/1', 'vbscript:x', 'ftp://example.com/x']) {
    assert.equal(P.plan(bad, HERE).kind, 'bad', bad);
  }
  assert.equal(P.plan('https://user:pw@example.com/', HERE).kind, 'bad');
  assert.equal(P.plan('', HERE).kind, 'bad');
  assert.equal(P.plan('http://example.com/x', HERE).kind, 'frame', 'plain http is allowed (some school sites)');
});

test('plan: words that are not an address become a search in a NEW TAB', () => {
  const p = P.plan('states of matter for kids', HERE);
  assert.equal(p.kind, 'search');
  assert.equal(p.open, 'https://www.google.com/search?q=states%20of%20matter%20for%20kids');
});

test('sites known to refuse a frame go to the tab route, with the reason in words', () => {
  for (const u of ['https://www.google.com/search?q=x', 'https://www.youtube.com/', 'https://www.facebook.com/x', 'https://chatgpt.com/', 'https://www.bbc.com/news', 'https://kahoot.it/']) {
    const p = P.plan(u, HERE);
    assert.equal(p.kind, 'tab', u);
    assert.match(p.note, /Share a tab/);
    assert.equal(p.open, new URL(u).href);
  }
  // a look-alike is not the refusing site
  assert.equal(P.hostIs('notgoogle.com', 'google.com'), false);
  assert.equal(P.hostIs('maps.google.com', 'google.com'), true);
  assert.equal(P.plan('https://notgoogle.com/', HERE).kind, 'frame');
});

test('YouTube links become the embed player (the one address YouTube allows in a frame)', () => {
  const cases = [
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1&playsinline=1'],
    ['https://youtu.be/dQw4w9WgXcQ?t=90', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1&playsinline=1&start=90'],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1&playsinline=1'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1&playsinline=1&start=90']
  ];
  for (const [inp, out] of cases) {
    const p = P.plan(inp, HERE);
    assert.equal(p.kind, 'frame', inp);
    assert.equal(p.url, out, inp);
    assert.equal(p.embed, 'youtube');
    assert.equal(p.open, new URL(inp).href, 'the new tab opens the original');
  }
  assert.equal(P.ytSeconds('1h2m3s'), 3723);
  assert.equal(P.ytSeconds('bogus'), 0);
  assert.equal(P.plan('https://www.youtube.com/watch?v=short', HERE).kind, 'tab', 'a bad id is not invented');
});

test('Vimeo and Google files become their embed / preview address', () => {
  assert.equal(P.plan('https://vimeo.com/123456789', HERE).url, 'https://player.vimeo.com/video/123456789');
  assert.equal(P.plan('https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/edit#slide=id.p', HERE).url, 'https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/preview');
  assert.equal(P.plan('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit', HERE).kind, 'frame');
  assert.equal(P.plan('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view', HERE).url, 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview');
  assert.equal(P.plan('https://docs.google.com/', HERE).kind, 'tab', 'Docs itself refuses; only a file in preview opens');
});

test('the sandbox: a page of THIS site loses allow-same-origin', () => {
  const other = P.plan('https://phet.colorado.edu/', HERE);
  const mine = P.plan('https://polymathlc.com.sg/cer/', HERE);
  assert.equal(mine.mine, true);
  assert.match(P.sandboxFor(other), /allow-same-origin/);
  assert.doesNotMatch(P.sandboxFor(mine), /allow-same-origin/);
  assert.match(P.sandboxFor(mine), /allow-scripts/);
  assert.doesNotMatch(P.sandboxFor(other), /allow-top-navigation/, 'a page may never move Ans Key itself');
});

test('recent addresses: newest first, no repeats, capped, cleaned on read', () => {
  let r = [];
  for (let i = 0; i < 12; i++) r = P.remember(r, 'https://a' + i + '.com/');
  assert.equal(r.length, P.RECENT_MAX);
  assert.equal(r[0], 'https://a11.com/');
  r = P.remember(r, 'https://a5.com/');
  assert.equal(r[0], 'https://a5.com/');
  assert.equal(r.filter(x => x === 'https://a5.com/').length, 1);
  assert.deepEqual(plain(P.cleanStore({ recent: ['javascript:alert(1)', 'https://ok.com/', 42] })), { v: 1, recent: ['https://ok.com/'] });
  assert.deepEqual(plain(P.cleanStore(null)), { v: 1, recent: [] });
  assert.equal(P.shortName('https://en.wikipedia.org/wiki/States_of_matter'), 'en.wikipedia.org · States of matter');
});

test('the window lies over the worksheet and stays on screen', () => {
  assert.deepEqual(plain(P.boxOver({ left: 0, top: 120, width: 1280, height: 700 }, 1280, 820)), { left: 0, top: 120, width: 1280, height: 700 });
  const b = P.boxOver({ left: 1200, top: 800, width: 20, height: 10 }, 1280, 820);
  assert.ok(b.width >= P.MIN.w && b.left + b.width <= 1280 && b.top + b.height <= 820, JSON.stringify(b));
});

test('what the class sees, said in the window', () => {
  assert.equal(P.shareLine('', false).state, 'off');
  assert.equal(P.shareLine('web', true).state, 'live');
  assert.equal(P.shareLine('', true).state, 'ready');
  assert.match(P.shareLine('window', true).text, /other tab/);
});

/* ---------- the safety rules, read off the source ---------- */
test('written with textContent only; keys stop at the window; teacher in every handler', () => {
  assert.equal(/\binnerHTML\b|insertAdjacentHTML|outerHTML|document\.write|\beval\(|new Function/.test(src), false);
  assert.match(src, /\['keydown', 'keyup', 'keypress'\]\.forEach\(function \(t\) \{\s*p\.addEventListener\(t, function \(e\) \{\s*e\.stopPropagation\(\);/);
  assert.match(src, /if \(!teacher\(\)\) \{ closeAll\(\); return; \} fn\(e\);/, 'every button asks teacher() at the press');
  assert.match(src, /function roleChanged\(\) \{ if \(!teacher\(\)\) closeAll\(\); \}/);
  assert.match(src, /S\.stage\.setAttribute\('data-share', 'web'\)/, 'the stage tells the live class it is the web page');
  assert.match(src, /function currentTarget\(\) \{ return S\.shown && S\.stage && S\.frame \? S\.stage : null; \}/, 'nothing to share until a page is up');
  assert.match(src, /target: currentTarget,/);
  assert.match(src, /if \(t === S\.told\) return;/, 'the live class is told each time the target changes, once');
  assert.doesNotMatch(src, /allow-top-navigation/);
});

test('the stage is its own stacking context (Element Capture needs one); print hides it', () => {
  assert.match(css, /\.wbStage \{[^}]*isolation: isolate;/);
  assert.match(css, /@media print \{ \.wbPanel, \.wbPill \{ display: none !important; \} \}/);
  assert.match(css, /\.wbAddr \{ font-size: 16px; \}/, 'iOS zooms into a smaller field');
});

/* ---------- the live class's half ---------- */
test('shareWords is the one place the share button is worded', () => {
  assert.equal(LC.shareWords('', false).state, 'off');
  assert.equal(LC.shareWords('', true).label, '🖥 Share screen');
  assert.match(LC.shareWords('worksheet', true).label, /^🔴 Students see: worksheet/);
  assert.match(LC.shareWords('web', true).label, /web page/);
  assert.match(LC.shareWords('window', true).label, /your screen/);
});

test('🪟 a tab share never takes this tab or the system sound (the class would hear itself)', () => {
  const c = plain(LC.windowShareConstraints());
  assert.equal(c.selfBrowserSurface, 'exclude');
  assert.equal(c.systemAudio, 'exclude');
  assert.equal(c.preferCurrentTab, false);
  assert.equal(c.surfaceSwitching, 'include');
  assert.ok(c.audio && c.audio.echoCancellation === false, 'a video’s sound is not treated as a voice');
  // the worksheet share is unchanged
  const w = plain(LC.shareConstraints());
  assert.equal(w.preferCurrentTab, true);
  assert.equal(w.surfaceSwitching, 'exclude');
  assert.equal(w.audio, false);
});

test('the splitter: wider to the left, inside its limits, never most of the window', () => {
  assert.equal(LC.cleanSideW(0), 0);
  assert.equal(LC.cleanSideW('x'), 0);
  assert.equal(LC.cleanSideW(100), LC.SIDE_W.min);
  assert.equal(LC.cleanSideW(5000), LC.SIDE_W.max);
  assert.equal(LC.sideDrag(380, -100, 1400, 0.62), 480);
  assert.equal(LC.sideDrag(380, 400, 1400, 0.62), LC.SIDE_W.min);
  assert.equal(LC.sideDrag(380, -900, 900, 0.62), 558);
  assert.equal(LC.cleanPrefs({}).sideW, 0);
  assert.equal(LC.cleanPrefs({}).tileVideo, true);
  assert.equal(LC.cleanPrefs({ tileVideo: false }).tileVideo, false);
});

test('the live class narrows the SAME track to the web page and back (no gap, no whole tab)', () => {
  const body = lcSrc.slice(lcSrc.indexOf('function retargetShare()'), lcSrc.indexOf('function toggleShare()'));
  assert.match(body, /return limitShare\(t, target\)\.then/);
  assert.match(body, /if \(seq !== S\.shareSeq \|\| S\.shareTrack !== t\) return how;/, 'a late answer for an old share is dropped');
  assert.doesNotMatch(body, /publishTrack|getDisplayMedia/, 'retargeting never asks the browser again');
  assert.match(lcSrc, /function stopShareTrack\(\) \{[\s\S]{0,400}S\.shareAudio = null;/);
  assert.match(lcSrc, /toggleShare: toggleShare,\s*shareWindow: startWindowShare,\s*retargetShare: retargetShare,/);
  assert.match(lcSrc, /function paintControls\(\) \{\s*tellShare\(\);/);
});

test('the share button stays in the small live window', () => {
  assert.doesNotMatch(lcCss, /data-view="mini"\] \.vcShare, /);
  assert.match(lcCss, /\.vcWin\[data-view="mini"\] \.vcShare \{ display: inline-flex; \}/);
});

/* ---------- the glue ---------- */
const glue = html.slice(html.indexOf('/* ================= 🌐 Web pages in Ans Key — glue'), html.indexOf('/* ================= End web pages in Ans Key glue'));
test('the glue: present, teacher-gated, wired to the live class', () => {
  assert.ok(glue.length > 1500);
  assert.match(html, /<link rel="stylesheet" href="web-share\.css\?v=1\.246\.0">/);
  assert.ok(html.indexOf('<script src="web-share.js?v=1.246.0"></script>') < html.indexOf('<script>webShareInit();</script>'));
  assert.match(html, /id="classShareBtn"/);
  assert.match(html, /id="webShareBtn"/);
  assert.match(html, /shareTarget: function \(\) \{ return webShareTarget\(\) \|\| \$\('viewerArea'\); \}/);
  assert.match(html, /shareChanged: webShareLiveChanged,/);
  assert.match(glue, /function webShareTeacher\(\) \{ return typeof wheelTeacher === 'function' && wheelTeacher\(\); \}/);
  assert.equal((glue.match(/if \(!webShareTeacher\(\)\) return;/g) || []).length, 3, 'both buttons and webShareOpen ask again');
  assert.match(glue, /liveClass\.toggleShare\(\);   \/\/ in the tap/);
  assert.match(html, /if \(typeof webShareRoleChanged === 'function'\) webShareRoleChanged\(\);/);
  assert.match(html, /var APP_VERSION = 'v1\.(2(4[8-9]|[5-9]\d)|[3-9]\d\d)\.\d+'/);
});

/* ---------- 🖥 v1.244.0: the share button is always there and impossible to miss ---------- */
test('the share worksheet button: always shown to the teacher, solid and labelled', () => {
  assert.match(html, /id="classShareBtn"[^>]*><svg [^>]*aria-hidden="true"[^>]*><path [^>]*><\/svg> <span class="btnLabel">Share worksheet<\/span>/);
  assert.match(glue, /b\.style\.display = teacher \? '' : 'none';/, 'never hidden from the teacher, live or not');
  assert.match(glue, /label: '🖥 Share worksheet'/);
  assert.match(glue, /b\.classList\.toggle\('ready', !!webShareLive\.live && !webShareLive\.kind\);/);
  const css = fs.readFileSync(new URL('../web-share.css', import.meta.url), 'utf8');
  assert.match(css, /#classShareBtn \{[^}]*background: #1565c0;[^}]*color: #fff;/);
  assert.match(css, /#classShareBtn\.live \{[^}]*background: #d32f2f;/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ #classShareBtn\.live::before, #classShareBtn\.ready \{ animation: none; \}/);
  const lcss = fs.readFileSync(new URL('../live-class.css', import.meta.url), 'utf8');
  assert.match(lcss, /\.vcCtl\.vcShare \{[^}]*background: #1565c0;/);
});

/* ---------- 🖥 v1.245.0: the whole screen, a window or a tab, beside Sharing, recorded ---------- */
test('🖥 Screen / window / tab is always beside Sharing, opens on Entire screen, and the recording follows it', () => {
  const c = plain(LC.windowShareConstraints());
  assert.equal(c.video.displaySurface, 'monitor', 'Chrome’s chooser opens on “Entire screen”');
  assert.equal(c.monitorTypeSurfaces, 'include', 'the whole screen may be picked');
  assert.equal(c.selfBrowserSurface, 'exclude');
  assert.equal(c.systemAudio, 'exclude', 'the class must never hear itself back');
  assert.equal(LC.surfaceWords('monitor'), 'your whole screen');
  assert.equal(LC.surfaceWords('window'), 'the window you chose');
  assert.equal(LC.surfaceWords('browser'), 'the tab you chose');
  const src = fs.readFileSync(new URL('../live-class.js', import.meta.url), 'utf8');
  const bar = src.slice(src.indexOf("ctl('vcCore vcWinShare'") - 400, src.indexOf("ctl('vcCore vcWinShare'") + 200);
  assert.ok(!/S\.shareMore \|\| S\.shareKind === 'window'\)/.test(src), 'no longer folded behind ▾');
  assert.match(bar, /if \(canShare\) share\.appendChild\(ctl\('vcCore vcWinShare'/);
  assert.match(src, /🖥 Screen \/ window \/ tab/);
  // the recording records the shared picture AND its sound
  const sync = src.slice(src.indexOf('function syncRecorder()'), src.indexOf('function showAudioGate'));
  assert.match(sync, /h\.setVideo\('screen', S\.shareTrack/);
  assert.match(sync, /h\.setAudio\('windowsound', S\.shareAudio \|\| null\)/);
});

/* ---------- 🖥 v1.253.0: the Share menu — pick the screen, or switch while sharing ---------- */
test('every Share button offers the whole chooser: worksheet, entire screen, a window, another tab', () => {
  const plan = LC.shareChoices('', true, false);
  assert.deepEqual(plain(plan.rows.map(r => r.k)), ['worksheet', 'monitor', 'window', 'browser'], 'four choices, no Stop before sharing');
  assert.ok(plan.rows.every(r => !r.off), 'all can be picked');
  assert.match(plan.title, /What do you want to share/);
  // each surface opens Chrome's chooser on its own pane, but never ONLY that pane
  for (const k of ['monitor', 'window', 'browser']) {
    const c = plain(LC.windowShareConstraints(k));
    assert.equal(c.video.displaySurface, k);
    assert.equal(c.preferCurrentTab, false, 'never the "This tab?" box that has nothing to pick');
    assert.equal(c.monitorTypeSurfaces, 'include', 'the entire screen is always offered');
    assert.equal(c.selfBrowserSurface, 'exclude');
    assert.equal(c.systemAudio, 'exclude');
  }
  assert.equal(plain(LC.windowShareConstraints('nonsense')).video.displaySurface, 'monitor');
  assert.equal(LC.cleanShareSurface('window'), 'window');
  assert.equal(LC.cleanShareSurface(undefined), 'monitor');
});

test('while sharing, the menu switches (what is shown now is marked) and can stop', () => {
  const w = LC.shareChoices(LC.shareNowKey('window', 'monitor'), true, false);
  assert.match(w.title, /Switch/);
  assert.deepEqual(plain(w.rows.map(r => r.k)), ['worksheet', 'monitor', 'window', 'browser', 'stop']);
  const mon = w.rows.find(r => r.k === 'monitor');
  assert.ok(mon.now && mon.off, 'the screen being shared is marked, not offered again');
  assert.ok(!w.rows.find(r => r.k === 'worksheet').off, 'back to the worksheet is offered');
  assert.ok(!w.rows.find(r => r.k === 'window').off, 'another window is offered');
  const ws = LC.shareChoices(LC.shareNowKey('worksheet', ''), true, false);
  assert.ok(ws.rows.find(r => r.k === 'worksheet').now);
  assert.ok(!ws.rows.find(r => r.k === 'monitor').off, 'from the worksheet straight to the entire screen');
  const web = LC.shareChoices(LC.shareNowKey('web', ''), true, false);
  assert.ok(web.rows.find(r => r.k === 'worksheet').now, 'the 🌐 page over the worksheet counts as the worksheet share');
  assert.equal(LC.shareNowKey('window', ''), 'window-any', 'an unknown surface marks nothing');
  assert.equal(LC.shareNowKey('', ''), '');
  assert.ok(LC.shareChoices('', false, false).rows.every(r => r.off), 'no getDisplayMedia, nothing to pick');
  assert.match(LC.shareChoices('', false, false).note, /cannot share/);
});

test('a Mac is told how to allow Screen Recording; the refusal is told apart from a cancel', () => {
  assert.match(LC.shareChoices('', true, true).note, /Screen & System Audio Recording/);
  assert.doesNotMatch(LC.shareChoices('', true, false).note, /System Settings/);
  assert.equal(LC.isMacPlatform('MacIntel'), true);
  assert.equal(LC.isMacPlatform('macOS'), true);
  assert.equal(LC.isMacPlatform('Win32'), false);
  assert.equal(LC.shareRefusedBySystem({ name: 'NotAllowedError', message: 'Permission denied by system' }), true);
  assert.equal(LC.shareRefusedBySystem({ name: 'NotAllowedError', message: 'Permission denied' }), false);
});

test('the menu sits by its button, inside the screen', () => {
  const below = LC.shareMenuPlace({ left: 100, top: 40, width: 120, height: 34, bottom: 74 }, 1280, 800, 360, 400);
  assert.equal(below.y, 80);
  assert.ok(below.x >= 8 && below.x + 360 <= 1272);
  const above = LC.shareMenuPlace({ left: 600, top: 700, width: 100, height: 40, bottom: 740 }, 1280, 800, 360, 400);
  assert.equal(above.y, 700 - 6 - 400);
  const edge = LC.shareMenuPlace({ left: 1250, top: 10, width: 30, height: 30, bottom: 40 }, 1280, 800, 360, 300);
  assert.equal(edge.x, 1280 - 360 - 8);
  const tiny = LC.shareMenuPlace(null, 320, 500, 360, 600);
  assert.ok(tiny.w <= 304 && tiny.h <= 484 && tiny.x >= 8 && tiny.y >= 8);
});

test('the Share buttons open the menu; switching keeps the old share until the new one is granted', () => {
  const src = fs.readFileSync(new URL('../live-class.js', import.meta.url), 'utf8');
  assert.match(src, /S\.shareTrack \? '🔴 Sharing' : '🖥 Share ▾'/);
  assert.match(src, /if \(S\.shareTrack \|\| shareOn\) stopShare\(\); else openShareMenu\(this\);/);
  assert.match(src, /S\.shareTrack \? '🔁 Switch' : '🖥 Screen \/ window \/ tab'/);
  assert.match(src, /if \(S\.shareTrack\) openShareMenu\(this\);/);
  assert.doesNotMatch(src, /stopShareTrack\(\); startShare\(\);/, 'never stop first and then ask (a cancel would leave the class on nothing)');
  const start = src.slice(src.indexOf('function startShare(opts)'), src.indexOf('function stopShareTrack()'));
  assert.match(start, /\(S\.shareTrack && !replace\)\) return;/);
  assert.ok(start.indexOf('getDisplayMedia(') < start.indexOf('stopShareTrack();'), 'the old share stops only after the new one is granted');
  const win = src.slice(src.indexOf('function startWindowShare(surface)'), src.indexOf('/* ---------- 📞 the Zoom room'));
  assert.match(win, /getDisplayMedia\(windowShareConstraints\(surface\)\)/);
  assert.ok(win.indexOf('getDisplayMedia(') < win.indexOf('stopShareTrack();'));
  // the menu: one door, keys stop in it, closed on disconnect, exported
  const menu = src.slice(src.indexOf('function closeShareMenu('), src.indexOf('function startWindowShare('));
  assert.match(menu, /e\.stopPropagation\(\);/);
  assert.match(menu, /e\.key === 'Escape'/);
  assert.match(menu, /if \(!isTeacher\(\)\) return false;/);
  assert.match(menu, /if \(!isTeacher\(\)\) return;/, 'a pick asks again');
  assert.doesNotMatch(menu, /innerHTML/);
  assert.match(src, /function disconnect\(\) \{[\s\S]{0,120}closeShareMenu\(false\);/);
  assert.match(src, /shareMenu: openShareMenu,/);
  // the small window keeps 🖥 / 🔁
  assert.match(lcCss, /\.vcWin\[data-view="mini"\] \.vcCtl\.vcWinShare \{ display: inline-flex; \}/);
  assert.match(lcCss, /\.vcShareMenu \{[^}]*position: fixed; z-index: 4360;/);
  // the page's big button opens the same menu
  assert.match(glue, /if \(liveClass\.shareMenu\) \{ liveClass\.shareMenu\(this\); return; \}/);
  assert.match(html, /id="classShareBtn"[^>]*aria-haspopup="menu"/);
});
