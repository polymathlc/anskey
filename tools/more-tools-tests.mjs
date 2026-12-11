// ⋯ MORE TOOLS (v1.240.0): buttons used now and then fold into one menu at
// the end of the toolbar. These checks read the source; the browser half is
// in tools/living-library-check.mjs (open the menu, put them back, a student
// never sees it).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const html = fs.readFileSync(new URL('index.html', root), 'utf8');
const search = fs.readFileSync(new URL('command-search.js', root), 'utf8');
const js = html.slice(html.indexOf('/* ================= ⋯ MORE TOOLS (v1.240.0)'), html.indexOf('/* ================= End more tools'));
const ids = (/var MORE_TOOL_IDS = \[([^\]]*)\]/.exec(html) || [, ''])[1].match(/'[^']+'/g).map(s => s.slice(1, -1));

test('the More menu is one toolbar menu, hidden until it has something to show', () => {
  assert.match(html, /<div class="toolbarMenu" id="moreTools" hidden>/);
  assert.match(html, /id="moreMenuBtn" type="button" data-toolbar-menu="moreMenu" aria-expanded="false" aria-controls="moreMenu"/);
  assert.match(html, /<div class="toolbarMenuPanel" id="moreMenu" role="group" aria-labelledby="moreMenuBtn" hidden>/);
  assert.match(html, /id="moreLayoutBtn" data-toolbar-layout aria-pressed="false">📌 Show these on the toolbar</, 'one tap puts them back');
  assert.ok(html.indexOf('id="moreTools"') > html.indexOf('id="docsBtn"'), 'it is the last thing on the toolbar');
  assert.ok(html.indexOf('id="moreTools"') < html.indexOf('<div id="studentBar"'), '…and inside the toolbar');
});

test('only buttons used now and then fold in, and each one still exists where it was', () => {
  assert.deepEqual(ids, ['livingLibBtn', 'liveCamBtn', 'runeDoorBtn', 'receiptBtn', 'heroClaimsBtn']);
  ids.forEach(id => assert.equal((html.match(new RegExp('id="' + id + '"', 'g')) || []).length, 1, id + ' is in the markup once'));
  // Every-lesson buttons stay on the toolbar.
  ['liveClassBtn', 'wheelBtn', 'rewardBtn', 'saveBtn', 'shareBtn', 'qrReadBtn', 'calcBtn', 'consultLogBtn', 'lessonSplashBtn'].forEach(id => assert.ok(!ids.includes(id), id + ' stays out'));
});

test('buttons are MOVED, not copied, so search, shortcuts and favourites still reach them', () => {
  assert.doesNotMatch(js, /cloneNode/);
  assert.match(js, /panel\.insertBefore\(b, layout\)/);
  assert.match(js, /spot\.parentNode\.insertBefore\(b, spot\)/, 'back to the very spot it came from');
  assert.match(js, /document\.createComment\(/);
  assert.match(js, /b\.classList\.add\('toolbarMenuItem'\)/);
  assert.match(js, /b\.classList\.remove\('toolbarMenuItem'\)/);
  assert.match(search, /moreMenu: '⋯ More menu'/, '🔎 search says where it is');
});

test('the menu follows each button\'s own role rule, and the choice is remembered', () => {
  assert.match(js, /new MutationObserver\(moreToolsSync\)\.observe\(b, \{ attributes: true, attributeFilter: \['style', 'hidden'\] \}\)/);
  assert.match(js, /wrap\.hidden = !shown;/, 'a student never sees an empty menu');
  assert.match(js, /var MORE_TOOLS_KEY = 'polymath\.moreTools\.onToolbar';/);
  assert.match(js, /localStorage\.setItem\(MORE_TOOLS_KEY, String\(moreToolsOut\)\)/);
  assert.match(html, /initToolbarMenus\(\);\ninitMoreTools\(\);/, 'after the menus are wired, so its button opens like the others');
  assert.match(html, /#moreTools\[hidden\] \{ display: none !important; \}/);
  assert.doesNotMatch(js, /innerHTML/);
});
