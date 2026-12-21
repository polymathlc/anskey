// 👨‍👩‍👧 One parent login, several children (v1.269.0) — family-child.js, the level-sync rule for a
// picked child, and the glue. family-child.js is shared byte for byte with polymathlc/cer
// student/family-child.js: when that repo is checked out beside this one, the copies are compared.
//   node --test tools/family-child-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FC = require('../family-child.js');
const LS = require('../level-sync.js');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const live = fs.readFileSync(path.join(root, 'live-class.js'), 'utf8');
const plain = v => JSON.parse(JSON.stringify(v));

// The shared rules of family-child.js (the same in polymathlc/cer student/ and polymathlc/anskey).
test('familyChildren: only an approved record, named children, stable keys, the record order', () => {
  assert.deepEqual(plain(FC.familyChildren(null)), []);
  assert.deepEqual(plain(FC.familyChildren({ status: 'pending', children: [{ name: 'A' }, { name: 'B' }] })), []);
  const kids = FC.familyChildren({ status: 'approved', children: [
    { name: '  Louis   Tan ', level: 'p5', subjects: 'math' }, null, { name: '' }, { name: 'Miya Tan', level: 'P4', subjects: 'Science' }] });
  assert.deepEqual(plain(kids.map(k => [k.key, k.name, k.first, k.level, k.subjects, k.label, k.mark, k.index])),
    [['louis-tan', 'Louis Tan', 'Louis', 'P5', 'math', 'Louis', 'L', 0], ['miya-tan', 'Miya Tan', 'Miya', 'P4', 'science', 'Miya', 'M', 3]]);
  assert.equal(FC.isFamily(kids), true);
  assert.equal(FC.isFamily(kids.slice(0, 1)), false);
});
test('names that start with the family name are shown in full, marked by the word that differs', () => {
  const kids = FC.familyChildren({ status: 'approved', children: [{ name: 'Tan Wei Ming', level: 'P5', subjects: 'both' }, { name: 'Tan Wei Ling', level: 'P3', subjects: 'math' }] });
  assert.deepEqual(plain(kids.map(k => k.label + '/' + k.mark)), ['Tan Wei Ming/M', 'Tan Wei Ling/L']);
});
test('two children with the same name get different keys', () => {
  const kids = FC.familyChildren({ status: 'approved', children: [{ name: 'Ann Lee' }, { name: 'ann  lee' }] });
  assert.deepEqual(plain(kids.map(k => k.key)), ['ann-lee', 'ann-lee-2']);
});
test('childForName finds the child a profile name belongs to, never guessing between two', () => {
  const kids = FC.familyChildren({ status: 'approved', children: [{ name: 'Louis Tan' }, { name: 'Miya Tan' }] });
  assert.equal(FC.childForName(kids, 'Louis Tan').key, 'louis-tan');
  assert.equal(FC.childForName(kids, 'louis').key, 'louis-tan');
  assert.equal(FC.childForName(kids, 'Louis Tan Jun Wei').key, 'louis-tan');
  assert.equal(FC.childForName(kids, 'Bob'), null);
  const twins = FC.familyChildren({ status: 'approved', children: [{ name: 'Tan Wei Ming' }, { name: 'Tan Wei Ling' }] });
  assert.equal(FC.childForName(twins, 'Tan'), null, 'a shared family name is no answer');
  assert.equal(FC.childForName(twins, 'Tan Wei Ling').key, 'tan-wei-ling');
});
test('choose: the wanted child, else the fallback, else the first', () => {
  const kids = FC.familyChildren({ status: 'approved', children: [{ name: 'Louis' }, { name: 'Miya' }] });
  assert.equal(FC.choose(kids, 'miya').key, 'miya');
  assert.equal(FC.choose(kids, 'gone').key, 'louis');
  assert.equal(FC.choose(kids, 'gone', 'miya').key, 'miya');
  assert.equal(FC.choose([], 'miya'), null);
});
test('the pick is kept per account in the given storage', () => {
  const data = {};
  const store = { getItem: k => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, removeItem: k => { delete data[k]; } };
  FC.remember('u1', 'miya', store);
  assert.equal(data['polymath.child.v1.u1'], 'miya');
  assert.equal(FC.recall('u1', store), 'miya');
  assert.equal(FC.recall('u2', store), '');
  FC.remember('u1', '', store);
  assert.equal(FC.recall('u1', store), '');
  const broken = { getItem() { throw new Error('private'); }, setItem() { throw new Error('private'); } };
  assert.equal(FC.recall('u1', broken), '');
  FC.remember('u1', 'x', broken);
});
test('?child= in and out of an address', () => {
  assert.equal(FC.fromSearch('?live&child=miya-tan'), 'miya-tan');
  assert.equal(FC.fromSearch('?child=Miya%20Tan'), '', 'only key-shaped values');
  assert.equal(FC.fromSearch('?child=%3Cscript%3E'), '');
  assert.equal(FC.fromSearch(''), '');
  assert.equal(FC.withChild('https://polymathlc.github.io/anskey/', 'miya-tan'), 'https://polymathlc.github.io/anskey/?child=miya-tan');
  assert.equal(FC.withChild('https://x/anskey/?live#top', 'miya-tan'), 'https://x/anskey/?live&child=miya-tan#top');
  assert.equal(FC.withChild('https://x/?child=old&b=2', 'new'), 'https://x/?b=2&child=new');
  assert.equal(FC.withChild('/anskey/?live&child=miya', ''), '/anskey/?live');
  assert.equal(FC.withChild('/anskey/?child=miya', ''), '/anskey/');
});
test('switcherHtml: nothing for one child; a radio per child, the active one checked, names escaped', () => {
  const one = FC.familyChildren({ status: 'approved', children: [{ name: 'Louis' }] });
  assert.equal(FC.switcherHtml(one, 'louis'), '');
  const kids = FC.familyChildren({ status: 'approved', children: [{ name: 'Louis <b>', level: 'P5', subjects: 'math' }, { name: 'Miya', level: 'P4', subjects: 'both' }] });
  const html = FC.switcherHtml(kids, 'miya', { note: 'Showing {name}.' });
  assert.match(html, /role="radiogroup"/);
  assert.equal((html.match(/role="radio"/g) || []).length, 2);
  assert.match(html, /data-pfc-child="miya"[^>]*>|aria-checked="true" data-pfc-child="miya"/);
  assert.ok(html.indexOf('aria-checked="true" data-pfc-child="miya"') >= 0);
  assert.ok(html.indexOf('<b>') < 0 && html.indexOf('&lt;b&gt;') >= 0);
  assert.match(html, /P4 · Math and Science/);
  assert.match(html, /Showing Miya\./);
  assert.match(FC.switcherHtml(kids, 'miya', { compact: true }), /pfc-compact/);
});

/* ---------- this repo ---------- */
test('the copy is polymathlc/cer student/family-child.js, byte for byte (when checked out beside)', (t) => {
  const other = path.join(root, '..', 'cer', 'student', 'family-child.js');
  if (!fs.existsSync(other)) { t.skip('polymathlc/cer is not checked out beside this repo'); return; }
  assert.equal(fs.readFileSync(path.join(root, 'family-child.js'), 'utf8'), fs.readFileSync(other, 'utf8'));
});

const record = { status: 'approved', children: [{ name: 'Louis Tan', level: 'P5', subjects: 'math' }, { name: 'Miya Tan', level: 'P5', subjects: 'science' }, { name: 'Baby', level: 'P1', subjects: 'both' }] };
test('level-sync: with no child picked a family is exactly as before (same level merges to both)', () => {
  const p = LS.pick(record, { level: 'P5', subject: 'math' });
  assert.deepEqual(plain([p.level, p.subject, !!p.child]), ['P5', 'both', false]);
});
test('level-sync: a picked child gets their OWN level and subject, even when a sibling shares the level', () => {
  const kids = FC.familyChildren(record);
  const miya = FC.byKey(kids, 'miya-tan');
  const p = LS.pick(record, { level: 'P5', subject: 'both' }, miya);
  assert.deepEqual(plain([p.level, p.subject, p.child]), ['P5', 'science', true]);
  assert.deepEqual(plain(LS.profilePatch(record, { level: 'P5', subject: 'both' }, miya)), { level: 'P5', subject: 'science', levelSource: 'student-access' });
  assert.equal(LS.profilePatch(record, { level: 'P5', subject: 'science' }, miya), null);
  assert.match(LS.hint(p), /Switch child/);
});
test('level-sync: a picked child at a level with no Ans Key worksheets changes nothing', () => {
  const baby = FC.byKey(FC.familyChildren(record), 'baby');
  const p = LS.pick(record, { level: 'P5', subject: 'math' }, baby);
  assert.deepEqual(plain([p.level, p.subject, !!p.child]), ['P5', 'both', false]);
  assert.equal(LS.childChoice({ status: 'revoked' }, { level: 'P5', subjects: 'math' }), null);
  assert.deepEqual(plain(LS.childChoice(record, { level: 'P3', subjects: 'both' })), { level: 'P3', subject: 'science' });
});
test('the app loads family-child.js before level-sync.js, and the glue is wired', () => {
  const a = html.indexOf('<script src="family-child.js?v=1.0.0"></script>');
  assert.ok(a > 0 && a < html.indexOf('<script src="level-sync.js?v=1.269.0"></script>'));
  assert.match(html, /function familyPick\(key, opts\)/);
  assert.match(html, /LS\.pick\(levelSyncRecord, studentProfile, picked\)/);
  assert.match(html, /familyChildren: function \(\) \{/);
  assert.match(html, /pickChild: function \(key\) \{ familyPick\(key\); \}/);
  assert.match(html, /famBox\.className = 'authFamily';/);
  // The teacher, a device handed over and a share-link guest never get the family.
  const fc = html.slice(html.indexOf('function familyChildren() {'), html.indexOf('function familyPickedChild()'));
  assert.match(fc, /isAdmin\(currentUser\)/);
  assert.match(fc, /actingStudent/);
  assert.match(fc, /currentUser\.isAnonymous/);
});
test('the live class shows "Joining for" only for a family, from the app\'s own list', () => {
  assert.match(live, /function familyKids\(\)/);
  assert.match(live, /if \(family\.length > 1\) \{/);
  assert.match(live, /'Joining for'/);
  assert.match(live, /env\.pickChild\(c\.key\)/);
});
