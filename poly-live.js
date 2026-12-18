/* Poly Fruits in the live lesson. No game assets are needed for Vanilla. */
(function (root) {
  'use strict';
  if (!root.document || root.polyLiveInstalled) return;
  root.polyLiveInstalled = true;
  const bosses = ['Reef Raider','Admiral Brass','Frost Fang','Jade Ronin',
    'Ember Queen','Storm Warden','Abyss Knight','Crownbreaker'];
  let active = null;

  function node(tag, cls, text) {
    const e = document.createElement(tag);
    e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  function button(label, fn, cls = '') {
    const b = node('button', 'pfLAction ' + cls, label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  function liveNode() {
    const lc = root.liveClass;
    return lc && lc.isLive() && !lc.isDemo() && root.currentUser &&
      document.querySelector('#vcWin:not([hidden]) .vcLive');
  }
  function current(s) {
    return active === s && s.live === liveNode() && root.currentUser.uid === s.uid;
  }
  function question(s) {
    return !!s.live.querySelector('.vcQLayer:not([hidden]) .vcQ');
  }
  function closeGame(s) {
    if (!s.inGame) return;
    s.inGame = false;
    root.PolyGame?.close();
  }
  function drop() {
    const s = active;
    if (!s) return;
    active = null;
    closeGame(s);
    s.control.remove();
    s.choice.remove();
    if (s.panel.open) s.panel.close();
    s.panel.remove();
    s.observer.disconnect();
  }

  function attach(live) {
    // Outside the teacher panel we only need one lesson snapshot.
    const { epoch, role, demo, demoSeat } = root.liveClass.state();
    if (!epoch || demo || demoSeat) return;
    const win = live.closest('#vcWin'), head = win.querySelector('.vcHead');
    if (!head) return;
    const s = active = { live, epoch, uid:root.currentUser.uid, teacher:role === 'teacher',
      state:null, serial:0, next:0, busy:false, inGame:false, pending:false, dismissed:false };
    const choice = s.choice = node('div','pfLChoice');
    choice.setAttribute('role','group');
    choice.setAttribute('aria-label','Choose how to join this lesson');
    const words = node('div','pfLWords');
    words.append(node('strong','','Choose for this lesson'),
      node('span','','Both modes earn 10 Beli per correct answer. Vanilla keeps the games hidden.'));
    if (root.currentUser.isAnonymous) words.append(node('span','','Your guest balance stays on this guest account.'));
    else words.append(node('span','','Use the same account on your dashboard to keep your Beli.'));
    const vanilla = button('Vanilla', () => send(s,'choose',{mode:'vanilla'}));
    const poly = button('Poly Fruits', () => send(s,'choose',{mode:'poly'}),'pfLPrimary');
    const later = button('Later', () => { s.dismissed = true; render(s); }, 'pfLLater');
    s.choiceNote = node('span','pfLNote');
    s.choiceNote.setAttribute('role','status');
    choice.append(words,vanilla,poly,later,s.choiceNote);
    choice.hidden = true;
    head.after(choice);

    s.control = button('', () => {
      if (s.teacher) {
        s.panel.showModal();
        render(s);
        if (!s.state) send(s);
      } else if (s.state?.mode === 'choose') {
        s.dismissed = false;
        render(s);
      } else if (s.state?.wallet) launch(s);
    },'pfLControl');
    s.control.hidden = true;
    head.insertBefore(s.control,head.querySelector('.vcHeadBtns'));

    s.panel = node('dialog','pfLPanel');
    if (s.teacher) {
      s.panel.setAttribute('aria-label','Poly Fruits lesson controls');
      const h = node('div','pfLRow');
      // The classroom leaderboard opens in its own window, to keep on a screen.
      const board = button('Leaderboard',()=>root.open('leaderboard.html','polymath-leaderboard','noopener'));
      board.title = 'Today\'s and this week\'s top scorers. The day\'s top scorer wins a free Lucky draw.';
      h.append(node('strong','pfLHeading','Poly Fruits'),board,button('Done',()=>s.panel.close()));
      s.toggle = button('Game mode',()=>send(s,'toggle',{enabled:!s.state.enabled}),'pfLPrimary');
      s.policy = node('p','pfLPolicy');
      s.boss = node('select','');
      bosses.forEach((name,i)=>s.boss.add(new Option(name,String(i))));
      s.hp = node('input','');
      Object.assign(s.hp,{type:'number',inputMode:'numeric',min:'50',max:'20000',step:'1',value:'500',required:true});
      const form = node('form','pfLForm');
      const which = node('label','','Class boss'), size = node('label','','Health (HP)');
      which.append(s.boss);
      size.append(s.hp);
      s.assign = node('button','pfLAction pfLPrimary','Assign boss');
      s.assign.type = 'submit';
      form.append(which,size,s.assign);
      form.addEventListener('submit',e=>{
        e.preventDefault();
        if (!s.state?.enabled || s.busy || !s.hp.reportValidity()) return;
        if (s.state.raid?.hp > 0 && !root.confirm('Replace the active class boss and reset its health?')) return;
        send(s,'assign',{index:Number(s.boss.value),hp:Number(s.hp.value)});
      });
      s.status = node('strong','pfLBoss');
      s.bar = node('progress','pfLBar');
      s.bar.setAttribute('aria-label','Class boss health');
      s.note = node('div','pfLNote');
      s.note.setAttribute('role','status');
      s.rows = new Map();
      s.roster = node('div','pfLRoster');
      s.rule = node('p','pfLPolicy');
      s.empty = node('span','pfLPolicy','Students will appear here when they join.');
      s.panel.append(h,s.toggle,s.policy,s.status,s.bar,form,s.note,
        node('strong','pfLBoss','Individual game access'),s.rule,s.empty,s.roster);
      win.append(s.panel);
      s.panel.addEventListener('close',()=>{
        s.rows.clear();
        s.roster.replaceChildren();
        s.panel.scrollTop = 0;
        s.control.focus();
      });
    }
    for (const el of [choice,s.panel,s.control]) {
      for (const name of ['keydown','keyup','keypress']) el.addEventListener(name,e=>e.stopPropagation());
    }
    // The lesson always gets the screen back when the teacher asks a question.
    s.observer = new MutationObserver(()=>{
      if (question(s)) closeGame(s);
      if (s.state?.mode === 'choose') render(s);
    });
    const layer = live.querySelector('.vcQLayer');
    if (layer && !s.teacher) s.observer.observe(layer,{childList:true,attributes:true,attributeFilter:['hidden']});
    render(s);
  }

  // Keep names only in the teacher's open panel. The server gets the
  // existing classroom identity and a permission, never display names.
  function renderRoster(s) {
    if (!s.teacher || !s.panel.open || !current(s)) return;
    s.rule.textContent = !s.state ? 'Waiting for game settings…' :
      (s.state.enabled ? 'Pausing stops play while Beli still counts.' :
        'Everyone is locked. Set access below for when the class game resumes.') +
      ' Vanilla stays game-free.';
    const paused = new Set(s.state?.paused || []);
    if (!s.busy) {
      const people = root.liveClass.state().session?.people || {};
      const present = new Set();
      for (const [identity, person] of Object.entries(people)) {
        if (!/^[rg]:[A-Za-z0-9_-]{1,128}$/.test(identity) || identity.startsWith('g:demo-') ||
            !person || person.kind === 'demo' || person.via === 'zoom') continue;
        present.add(identity);
        if (!s.rows.has(identity)) {
          const el = node('div','pfLPerson');
          const name = node('span','pfLName');
          const status = node('small','');
          const action = button('',()=>{
            if (s.state && s.panel.open) send(s,'student',{
              identity,enabled:(s.state.paused || []).includes(identity)
            });
          });
          const label = node('div','');
          label.append(name,status);
          el.append(label,action);
          s.roster.append(el);
          s.rows.set(identity,{el,name,status,action});
        }
        s.rows.get(identity).name.textContent = person.name || 'Student';
      }
      for (const [id,row] of s.rows) if (!present.has(id)) {
        row.el.remove();
        s.rows.delete(id);
      }
    }
    s.empty.hidden = s.rows.size > 0;
    for (const [id,row] of s.rows) {
      const off = paused.has(id);
      row.status.textContent = !s.state ? 'Checking' : off ? 'Paused' :
        s.state.enabled ? 'Allowed' : 'Allowed when game resumes';
      row.action.disabled = s.busy || !s.state;
      row.action.textContent = off ? 'Allow' : 'Pause';
      row.action.setAttribute('aria-label',row.action.textContent+' game access for '+row.name.textContent);
      row.el.classList.toggle('pfLPaused',off);
    }
  }

  function render(s) {
    const a = s.state;
    const choose = a?.mode === 'choose';
    const playable = a?.mode === 'poly' && a.enabled && a.wallet;
    if (!playable) closeGame(s);
    s.choice.hidden = !choose || s.dismissed || question(s);
    s.control.hidden = !s.teacher && !playable && !(choose && s.dismissed);
    s.choice.querySelectorAll('button').forEach(b=>{b.disabled = s.busy;});
    if (s.teacher) {
      const on = !!a?.enabled;
      s.control.textContent = on ? 'Game on' : a ? 'Game off' : 'Game';
      s.control.title = 'Poly Fruits lesson settings';
      s.control.classList.toggle('pfLOn',on);
      s.toggle.textContent = on ? 'Game on · Turn off' : 'Game off · Turn on';
      s.toggle.setAttribute('aria-pressed',String(on));
      s.toggle.disabled = s.busy || !a;
      s.policy.textContent = on ? 'Each correct answer gives one attack to Poly Fruits players. Everyone earns Beli.' :
        'Focus time. Characters and battles are locked. Both modes still earn Beli.';
      const r = a?.raid;
      s.status.textContent = !r ? 'No boss assigned' : bosses[r.boss] + ' · ' + (r.hp ? r.hp+' / '+r.max+' HP' : 'Defeated');
      s.bar.hidden = !r;
      if (r) { s.bar.max = r.max; s.bar.value = r.hp; }
      s.assign.textContent = r?.hp ? 'Replace boss' : 'Assign boss';
      s.assign.disabled = s.busy || !on;
      s.boss.disabled = s.hp.disabled = s.busy || !on;
      renderRoster(s);
    } else if (playable) {
      const w = a.wallet;
      const info = w.balance+' Beli'+(w.raid ? ' · '+w.raid.charges+' attacks' : '');
      const extra = node('span','pfLDetail',' · '+info);
      s.control.replaceChildren('Poly Fruits',extra);
      s.control.title = 'Open Poly Fruits · '+info;
      s.control.classList.add('pfLOn');
      if (s.inGame) root.PolyGame.update(w);
    } else if (choose) {
      s.control.textContent = 'Mode';
      s.control.title = 'Choose your lesson mode';
      s.choiceNote.textContent = s.error || (!a.enabled ? 'Focus time is on. You can choose now and play when your teacher turns the game on.' : '');
    } else s.control.replaceChildren();
  }

  async function api(s,op,args) {
    if (!current(s)) throw Error('Lesson changed.');
    let timer;
    try {
      const timeout = new Promise((_,reject)=>{ timer = setTimeout(()=>reject(Error('Connection lost.')),10000); });
      const reply = await Promise.race([root.liveClassCall('fruits',{op,epoch:s.epoch,...args}),timeout]);
      if (!current(s)) throw Error('Lesson changed.');
      return reply;
    } finally { clearTimeout(timer); }
  }
  async function send(s,op='session',args={}) {
    if (s.busy || (op==='session' && s.pending)) return;
    const id = ++s.serial;
    s.pending = true;
    s.busy = op !== 'session';
    if (s.busy) render(s);
    try {
      const a = await api(s,op,args);
      if (s.serial !== id) return;
      if (a.epoch !== s.epoch || a.locked) throw Error('Lesson changed.');
      s.state = a;
      s.error = '';
      if (s.teacher) s.note.textContent = '';
    } catch (error) {
      if (s.serial !== id || !current(s)) return;
      closeGame(s);
      if (s.state?.mode !== 'choose') s.state = null;
      s.error = 'Could not sync. Check your connection and try again.';
      if (s.teacher) s.note.textContent = s.error;
    } finally {
      if (s.serial === id && current(s)) {
        s.pending = s.busy = false;
        s.next = Date.now()+6000;
        render(s);
      }
    }
  }

  async function launch(s) {
    if (s.inGame || s.loading || question(s)) return;
    s.loading = true;
    try {
      await root.loadPolyGame();
      await send(s);
      if (!current(s) || question(s) || !s.state?.wallet || !s.state.enabled) return;
      s.inGame = true;
      const request = async (op,index) => {
        if (!s.inGame || !s.state?.wallet || s.busy) throw Error('Return to your lesson.');
        ++s.serial;
        s.pending = false;
        s.busy = true;
        try {
          const w = await api(s,op,{index,revision:s.state.wallet.revision});
          if (w.locked) {
            s.state = null;
            closeGame(s);
            throw Error('Return to your lesson.');
          }
          s.state.wallet = w;
          return w;
        } catch (e) {
          if (!e.status || e.status === 403) closeGame(s);
          throw e;
        } finally {
          s.busy = false;
          s.next = 0;
        }
      };
      root.PolyGame.open({wallet:s.state.wallet,live:true,request,onClose:()=>{ s.inGame = false; }});
    } catch (_) {
      closeGame(s);
      if (current(s)) s.control.textContent = 'Retry game';
    } finally { s.loading = false; }
  }
  function tick() {
    const live = liveNode();
    if (active && !current(active)) drop();
    if (!live || document.hidden) return;
    if (!active) attach(live);
    if (active && active.state?.mode !== 'vanilla' && Date.now() >= active.next) send(active);
  }
  setInterval(tick,600);
  document.addEventListener('visibilitychange',()=>{
    if (active) { closeGame(active); active.next = 0; }
    tick();
  });
  root.addEventListener('offline',()=>{ if (active) closeGame(active); });
  root.addEventListener('pagehide',drop);
  tick();
})(window);
