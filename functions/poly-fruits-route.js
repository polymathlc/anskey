'use strict';

const { createFruits } = require('./poly-fruits');
const { liveClassOrigin, LiveClassError, LIVE_CLASS_LIMITS, STATE_COLLECTION,
  validateBody, cleanLearnRow, cleanIdentity, isDemoIdentity, classStale, LEARN_LIMITS } = require('./live-class-core');

function fail(status, code, message) { throw new LiveClassError(status, code, message); }

// Only handle lesson joins, filing and game POSTs. The original handler owns preflight, all
// other operations and all non-POST responses. Reuse its exact identity
// check (including App Check) and its teacher-only class action.
function withFruits(live, db) {
  const fruits = createFruits(db, STATE_COLLECTION, fail, state =>
    classStale(state,Date.now()) || (state.lobby && state.lobbyUntil && Date.now() > state.lobbyUntil));
  async function credit(body) {
    const epoch = Math.floor(Number(body.epoch));
    if (body.demo || !Number.isSafeInteger(epoch) || epoch < 1) return;
    const people = Array.isArray(body.people) ? body.people.slice(0, LEARN_LIMITS.people) : [];
    for (const person of people) {
      const id = cleanIdentity(person?.identity);
      if (!id || id.startsWith('t:') || id.startsWith('g:demo-') || isDemoIdentity(id)) continue;
      const uid = person.uid;
      if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) continue;
      const rows = (Array.isArray(person.rows) ? person.rows : []).slice(0, LEARN_LIMITS.rowsIn)
        .map(r => cleanLearnRow(r, {epoch})).filter(Boolean);
      if (rows.length) await fruits.record(uid, id, epoch, rows, person.name);
    }
  }
  return async function route(req, res) {
    const body = req.body;
    if (req.method !== 'POST' || !['learn','fruits','token'].includes(body?.action)) return live.handler(req,res);
    res.set('Cache-Control','no-store');
    res.set('Vary','Origin');
    try {
      const origin = req.get('origin');
      if (!liveClassOrigin(origin)) fail(403,'origin_not_allowed','Open My Polymath.');
      res.set('Access-Control-Allow-Origin',origin);
      if (!/^application\/json(?:;|$)/i.test(req.get('content-type') || '')) fail(415,'invalid_request','Send JSON.');
      const learn = body.action === 'learn';
      const limit = learn ? LIVE_CLASS_LIMITS.learnBytes : LIVE_CLASS_LIMITS.bodyBytes;
      if (req.rawBody?.length > limit) fail(413,'invalid_request','That request is too large.');
      if (body.action !== 'fruits') validateBody(body);
      const actor = await live.identify(req);
      if (body.action === 'token') {
        const result = await live.action(actor,body);
        if (!actor.isTeacher && result.token) {
          // A game outage must never prevent attendance.
          try { await fruits.join(actor.uid,result.epoch,result.identity); }
          catch { console.warn('poly_fruits_join_failed'); }
        }
        return res.status(200).json(result);
      }
      if (!learn) return res.status(200).json(await fruits.action(actor,body));
      if (!actor.isTeacher) fail(403,'teacher_only','Only the teacher can do that.');
      const result = await live.action(actor,body);
      // File academic records first. If a wallet fails, tell the existing
      // teacher sync to retry. Both saves are idempotent.
      await credit(body);
      return res.status(200).json(result);
    } catch (e) {
      if (e instanceof LiveClassError) return res.status(e.status).json({error:{code:e.code,message:e.message}});
      console.warn('poly_fruits_sync_failed');
      return res.status(503).json({error:{code:'sync_failed',message:'Could not finish saving. Please retry.'}});
    }
  };
}
module.exports = { withFruits };
