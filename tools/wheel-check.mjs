/* =====================================================================
   🎡 THE NAME WHEEL — in a real browser
   ---------------------------------------------------------------------
   wheel-tests.mjs pins the round arithmetic. This asks what only a browser
   can: that the window opens as the teacher, the wheel really turns and
   stops on the name it announced, every student is called once per round,
   the window moves and resizes (and the wheel with it), the names survive a
   reload, and a mark reaches the award function for the right student.

     node tools/wheel-check.mjs
     PW=/path/to/playwright/index.mjs node tools/wheel-check.mjs
   ===================================================================== */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const PW = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';
let chromium;
try { ({ chromium } = await import(PW)); }
catch (e) {
  console.log('wheel-check: no Playwright at ' + PW + ' — skipped.');
  process.exit(0);
}
// Use the same stable HTTP origin as the deployed app. Persistence on file:
// URLs is browser-dependent and can lose its storage area on reload in CI.
const entry = path.resolve(process.argv[2] || 'index.html'), root = path.dirname(entry);
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.png':'image/png', '.json':'application/json' };
const server = http.createServer((req,res) => {
  try {
    const file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url,'http://localhost').pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    const data = fs.readFileSync(file);
    res.writeHead(200, {'Content-Type':types[path.extname(file)] || 'application/octet-stream'}); res.end(data);
  } catch (_) { if (!res.headersSent) res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve)); server.unref();
const FILE = 'http://127.0.0.1:' + server.address().port + '/' + path.basename(entry);
let pass = 0, fail = 0;
const ok = (name, cond, note) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (note ? '\n      ' + note : '')); }
};

const browser = await chromium.launch(process.env.PLAYWRIGHT_BROWSER_CHANNEL ? { channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL } : {});
const ctx = await browser.newContext({ viewport: { width: 1100, height: 860 }, reducedMotion: 'reduce' });
const page = await ctx.newPage();
// The fixture owns Firebase; do not replace its proxy with the network SDK.
await page.route(/firebase-[a-z]+-compat\.js(?:\?.*)?$/, route => route.fulfill({ contentType: 'text/javascript', body: '' }));
await page.addInitScript(() => {
  // This harness covers the plain name wheel; quick combat has its own browser suite.
  localStorage.setItem('polymath.wheelQuickFight', 'off');
  const chain = () => new Proxy(function () { return chain(); }, {
    get: (t, k) => (k === 'then' ? undefined : chain()),
    apply: () => chain(), construct: () => chain(), set: () => true
  });
  window.pdfjsLib = chain(); window.firebase = chain(); window.grecaptcha = chain();
  window.__installWheelFixture = cls => {
    window.isAdmin = () => true;
    window.LessonGuests=null; // Plain wheel suite; persisted attendance has its own integration checks.
    window.currentUser = { uid:'wheel-test-teacher', email:'chungzhikai@gmail.com' };
    window.__awards = [];
    window.rwStudents = ['Ann','Ben','Cai','Dee','Eli'].map((name,i)=>({id:'s'+i,name,slots:[cls],marks:10}));
    window.rwAwardMarks = async (student,delta,reason) => { __awards.push({id:student.id,d:delta,reason,route:'rewards'});student.marks+=delta; };
    function reference() {return {collection:reference,doc:reference,orderBy:reference,get:async()=>({exists:false,docs:[],forEach(){}}),onSnapshot(callback){const timer=setTimeout(()=>callback({exists:false}),0);return()=>clearTimeout(timer);}};}
    window.db={collection:reference};
    window.ClassroomHeroAPI.request=async body=>{
      if(body.type==='lessonGuests')return {guests:[],state:null};
      const mission=ClassroomMissionContent.empty();
      if(body.type==='mission'&&body.command==='get')return {mission,state:null};
      if(body.type==='wheelAward'&&body.mode==='ordinary'){
        const student=rwStudents.find(row=>row.id===body.studentId);
        __awards.push({id:student.id,d:body.delta,reason:body.reason,route:'ordinary',spinId:body.action.spinId});
        student.marks+=body.delta;
        return {mission,award:{id:body.action.id,studentId:student.id,delta:body.delta,marks:student.marks},answer:null,balances:rwStudents.map(row=>({studentId:row.id,marks:row.marks}))};
      }
      throw Error('Unexpected wheel fixture request: '+body.type);
    };
  };
});
const errors = [];
page.on('pageerror', e => errors.push(e.stack || e.message));
await page.goto(FILE);
await page.waitForTimeout(1000);
ok('the page loads with no uncaught error', errors.length === 0, errors.join('\n      '));

const CLASS = 'P5 Science — Wednesday 5pm–6.45pm';
await page.evaluate((cls) => {
  __installWheelFixture(cls);
  localStorage.clear();
  applyRewardVisibility();
}, CLASS);

ok('the Wheel button shows for the teacher', await page.evaluate(() => $('wheelBtn').style.display !== 'none'));
await page.evaluate(() => { window.isAdmin = () => false; applyRewardVisibility(); });
ok('and is hidden when not the teacher', await page.evaluate(() => $('wheelBtn').style.display === 'none'));
await page.evaluate((cls) => {
  window.isAdmin = () => true; applyRewardVisibility();
  // hiding the tools for a non-teacher drops the register, as it should
  window.rwStudents = ['Ann', 'Ben', 'Cai', 'Dee', 'Eli'].map((n, i) => ({ id: 's' + i, name: n, slots: [cls], marks: 10 }));
}, CLASS);

await page.evaluate((cls) => { localStorage.setItem('polymath.wheelClass', cls); }, CLASS);
await page.click('#wheelBtn');
await page.waitForFunction(() => wheelState && wheelState.names.length === 5, null, { timeout: 3000 });
await page.waitForFunction(() => !$('wheelSpinBtn').disabled);
ok('it opens on the class register', await page.evaluate(() => wheelState.names.map(n => n.n).join() === 'Ann,Ben,Cai,Dee,Eli'));
// v1.189.0: the wheel quest opens in its compact window, from the button AND the Z shortcut.
const opened = await page.evaluate(() => ({ min: wheelMin, panel: !$('wheelCompact').hidden, body: getComputedStyle(document.querySelector('.whBody')).display, grip: getComputedStyle($('wheelGrip')).display, cls: $('cwClass').value, k: $('wheelCard').style.getPropertyValue('--cw-k') }));
ok('the button opens the compact window by default, with its resize corner and the Lesson slot', opened.min && opened.panel && opened.body === 'none' && opened.grip !== 'none' && opened.cls === CLASS && opened.k === '1', JSON.stringify(opened));
await page.click('#wheelCloseBtn');
await page.evaluate(() => { document.activeElement && document.activeElement.blur && document.activeElement.blur(); });
await page.keyboard.press('z');
await page.waitForFunction(() => wheelIsOpen() && wheelState && wheelState.names.length === 5, null, { timeout: 3000 });
ok('the Z shortcut opens the compact window too', await page.evaluate(() => wheelMin && !$('wheelCompact').hidden));
await page.click('#wheelMinBtn');
ok('▢ restores the full wheel', await page.evaluate(() => !wheelMin && $('wheelCompact').hidden && getComputedStyle(document.querySelector('.whBody')).display !== 'none'));
const box0 = await page.evaluate(() => { const r = $('wheelCanvas').getBoundingClientRect(); return { w: r.width, h: r.height }; });
ok('the wheel opens compact beside the quest, still readable', box0.w >= 200 && box0.w <= 320 && Math.abs(box0.w - box0.h) < 1, JSON.stringify(box0));
ok('the enlarged wheel preserves crisp pixel rendering', await page.evaluate(() => {
  const canvas = $('wheelCanvas');
  return canvas.dataset.pixelWheel === 'ready' && canvas.getContext('2d').imageSmoothingEnabled === false;
}));

// A round of five: each name once.
const called = [];
for (let i = 0; i < 5; i++) {
  await page.click('#wheelSpinBtn');
  await page.waitForFunction(() => !wheelSpinning, null, { timeout: 8000 });
  called.push(await page.evaluate(() => $('wheelWinner').textContent));
}
ok('five spins call five different students', new Set(called).size === 5, called.join());
ok('the round is complete and says so', await page.evaluate(() => /Round 1 complete/.test($('wheelRound').textContent)));
await page.click('#wheelSpinBtn');
await page.waitForFunction(() => !wheelSpinning);
ok('the next spin opens round 2', await page.evaluate(() => /Round 2 · 1 of 5/.test($('wheelRound').textContent)));

// The pointer ends inside the announced segment: ask the wheel itself.
const landed = await page.evaluate(() => {
  wheelNewRound();
  wheelSpin();
  return new Promise(res => {
    const t = setInterval(() => {
      if (!wheelSpinning) { clearInterval(t);
        const left = wheelRemaining(wheelState).length;
        res({ name: wheelState.names[wheelWinnerIdx].n, shown: $('wheelWinner').textContent, left });
      }
    }, 50);
  });
});
ok('the name shown is the name called', landed.name === landed.shown && landed.left === 4, JSON.stringify(landed));

// Marks.
await page.click('.whAward .rwAmount:nth-of-type(2)');   // +2
await page.waitForFunction(() => window.__awards.length === 1);
const aw = await page.evaluate(() => ({ a: window.__awards[0], w: wheelState.names[wheelWinnerIdx].id }));
ok('+2 reaches the saved ordinary award for the selected student and spun question', aw.a.route==='ordinary' && aw.a.d === 2 && aw.a.id === aw.w && !!aw.a.spinId && /Name wheel/.test(aw.a.reason), JSON.stringify(aw));

// Add, remove, persist.
await page.fill('#wheelNewName', 'Zoe');
await page.click('#wheelAddBtn');
ok('a typed name joins the wheel', await page.evaluate(() => wheelState.names.some(n => n.n === 'Zoe')));
await page.click('.whChip:first-child .whChipX');
ok('a name can be taken off', await page.evaluate(() => wheelState.names.length === 5));
await page.evaluate(() => { document.querySelectorAll('.whChip')[0].querySelector('.whChipX').click(); });
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem(wheelStoreKey(wheelClass))));
ok('the names are stored for this class', stored && stored.names.length === 4, JSON.stringify(stored));

// Move and resize.
const head = await page.locator('#wheelHead').boundingBox();
const unmoved = await page.evaluate(() => ({ x: wheelWin.x, y: wheelWin.y }));
await page.mouse.move(head.x + 40, head.y + 10);
await page.mouse.down(); await page.mouse.move(head.x - 160, head.y + 90, { steps: 6 }); await page.mouse.up();
const moved = await page.evaluate(() => ({ x: wheelWin.x, y: wheelWin.y }));
ok('dragging the title bar moves the window', moved.y !== unmoved.y || moved.x !== unmoved.x, JSON.stringify({ unmoved, moved }));
const before = await page.evaluate(() => ({ w: wheelWin.w, h: wheelWin.h, c: $('wheelCanvas').getBoundingClientRect().width }));
const grip = await page.locator('#wheelGrip').boundingBox();
await page.mouse.move(grip.x + 12, grip.y + 12);
await page.mouse.down(); await page.mouse.move(grip.x - 220, grip.y - 150, { steps: 6 }); await page.mouse.up();
const after = await page.evaluate(() => ({ w: wheelWin.w, h: wheelWin.h, c: $('wheelCanvas').getBoundingClientRect().width }));
ok('dragging the corner makes the window smaller and keeps the wheel readable', after.w < before.w && after.h < before.h && after.c <= before.c && after.c >= 220, JSON.stringify({ before, after }));
ok('the window cannot shrink past a usable size', after.w >= 260 && after.h >= 330);

// Minimise keeps the place and names the last pick.
await page.click('#wheelSpinBtn');
await page.waitForFunction(() => !wheelSpinning);
await page.click('#wheelMinBtn');
const mini = await page.evaluate(() => ({ h: $('wheelCard').getBoundingClientRect().height, w: $('wheelCard').getBoundingClientRect().width, t: $('wheelTitle').textContent, slot: !$('wheelCompact').hidden, body: getComputedStyle(document.querySelector('.whBody')).display }));
ok('minimised wheel shows compact name slots and keeps the selected name', mini.h >= 250 && mini.h <= 300 && mini.w <= 620 && mini.slot && mini.body === 'none' && mini.t !== '🎡 Name wheel', JSON.stringify(mini));
await page.click('#wheelMinBtn');

// Reload: same class, same names, same position.
// Wait as long as the first load does: on a slow runner the app's own start-up
// can land after a shorter wait and reset the register this check sets.
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(1000);
await page.evaluate((cls) => {
  __installWheelFixture(cls);
  applyRewardVisibility();
}, CLASS);
await page.click('#wheelBtn');
await page.waitForFunction(() => wheelState && wheelState.names.length);
ok('after a reload it still opens compact', await page.evaluate(() => wheelMin));
await page.click('#wheelMinBtn');
const again = await page.evaluate(() => wheelState.names.map(n => n.n).join());
ok('after a reload the names are the ones left, not re-seeded from the register', again === 'Cai,Dee,Eli,Zoe', JSON.stringify(await page.evaluate(() => ({names:wheelState.names.map(n=>n.n),cls:wheelClass,stored:localStorage.getItem(wheelStoreKey(wheelClass))}))));

// A new lesson day clears the calls, keeps the names.
await page.evaluate(() => {
  const k = wheelStoreKey(wheelClass);
  const s = JSON.parse(localStorage.getItem(k)); s.day = '2000-01-01'; s.round = 7;
  s.names.forEach(n => n.done = true);
  localStorage.setItem(k, JSON.stringify(s));
  wheelSetClass(wheelClass);
});
ok('next lesson: same names, nobody called, round 1',
  await page.evaluate(() => wheelState.names.length === 4 && wheelRemaining(wheelState).length === 4 && wheelState.round === 1));

// The page's own shortcuts stay out of the way while typing.
const tool0 = await page.evaluate(() => typeof tool !== 'undefined' ? tool : null);
await page.click('#wheelNewName');
await page.keyboard.type('pen');
const tool1 = await page.evaluate(() => typeof tool !== 'undefined' ? tool : null);
ok('typing a name does not fire tool shortcuts', tool0 === tool1);
// A free list is not a Lesson slot and keeps the ordinary rewards function.
await page.evaluate(()=>{wheelSetClass('');wheelState.names=[];wheelAddName(wheelState,'Ann','s0');wheelSave();wheelDraw();wheelRender();});
await page.click('#wheelSpinBtn');await page.waitForFunction(()=>!wheelSpinning&&wheelWinnerIdx>=0);
await page.click('.whAward .rwAmount:nth-of-type(1)');await page.waitForFunction(()=>__awards.length===1);
ok('free-list awards retain the ordinary rewards function',await page.evaluate(()=>__awards[0].route==='rewards'&&__awards[0].id==='s0'&&__awards[0].d===1));
await page.click('#wheelNewName');
await page.keyboard.press('Escape');
ok('Escape closes the window', await page.evaluate(() => !wheelIsOpen()));
ok('no script errors along the way', errors.length === 0, errors.join('\n      '));

await browser.close();
server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
