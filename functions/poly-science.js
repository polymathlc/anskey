'use strict';

const { randomInt, createHash } = require('node:crypto');
// CER app.js (b18b645), TCG_QUIZ + SCIENCE_TCG_TOPICS. Omit the flagged
// exhaled-air item and retired secondary topics, as in _scienceTcgSources.
const training = require('./poly-cer-quiz.json');
const levels = {
  'Living and non-living things':3, Materials:3, 'Life Cycles':3, Magnets:3,
  'Plant Systems':4, 'Human Body Systems':4, 'Matter and its 3 States':4, Light:4, Heat:4,
  'Water and its 3 States':5, 'Plant Reproduction':5, 'Human Reproduction':5,
  'Human and Plant Respiration':5, 'Human and Plant Transport':5, 'Electrical Systems':5,
  Forces:6, 'Energy in Food':6, 'Energy Conversion':6, 'Living Together':6,
  'Food Chains and Webs':6, 'Humans and the Environment':6
};
const grade = value => /^P[3-6]$/.test(value) ? Number(value[1]) : /^S[1-5]$/.test(value) ? 6 : 0;
const entities = {amp:'&',nbsp:' ',lt:'<',gt:'>',quot:'"',apos:"'",rsquo:'’',lsquo:'‘',deg:'°',times:'×'};
function plain(value) {
  if (typeof value !== 'string' || /<(?!\/?(?:p|b|strong|i|u|em|span|br|div)\b)[a-z!/]/i.test(value)) return '';
  return value.replace(/<\/?(?:p|b|strong|i|u|em|span|br|div)\b[^>]*>/gi, s=>/^<\/?(p|div|br)\b/i.test(s)?'\n':'')
    .replace(/&(#\d{1,6}|#x[\da-f]{1,5}|\w+);/gi,(s,k)=>k[0]==='#' ?
      String.fromCodePoint(Number(k.slice(1))||32) : entities[k]||s)
    .replace(/[ \t]+/g,' ').replace(/\n+/g,'\n').trim();
}

// Whitelist complete, single-part text MCQs. Never send editor HTML, signed
// image URLs, teacher notes, grading fields or future paper content.
function extract(id,q,day,cap) {
  if (!q || !Object.hasOwn(levels,q.topic) || levels[q.topic]>cap ||
      (q.topic2 && (!Object.hasOwn(levels,q.topic2) || levels[q.topic2]>cap)) ||
      (q.level && (!/^P[3-6]$/.test(q.level) || grade(q.level)>cap)) ||
      q.holdBack || (q.releaseOn && q.releaseOn>day) || q.notInSyllabus ||
      q.deleted || q.archived || q.disabled || q.flagged || q.hidden ||
      (q.status && !['approved','published','active'].includes(q.status)) ||
      ['red','amber','error'].includes(q.autoCheck?.state) || !Array.isArray(q.blocks) ||
      q.blocks.some(b=>!['text','mcq','explanation','commonMistake','app','video'].includes(b?.type))) return null;
  const rows = q.blocks.filter(b=>b.type==='mcq'), mcq=rows[0];
  if (rows.length!==1 || mcq.correctId==null || !Array.isArray(mcq.options) ||
      mcq.options.length<2 || mcq.options.length>6 || mcq.table || mcq.options.some(o=>o?.id==null || o.image || o.url)) return null;
  const parts = q.blocks.filter(b=>b.type==='text' && b.content).map(b=>plain(b.content));
  const stem = parts.join('\n');
  const options = mcq.options.map(o=>plain(o.text));
  const ids = mcq.options.map(o=>o.id), answer = ids.indexOf(mcq.correctId);
  if (answer<0 || !stem || stem.length>850 || parts.includes('') || /\b(diagram|figure|graph|table|picture|illustration)\s*(below|above|shows|\d|[a-z]\b)/i.test(stem) ||
      new Set(ids).size!==ids.length || new Set(options).size!==options.length ||
      options.some(s=>!s || s.length>320 || /^\(?[A-D1-6]\)?\.?$/i.test(s))) return null;
  return { id:'bank:'+id, topic:q.topic, stem, options, answer };
}

const signature = q => createHash('sha256').update(JSON.stringify(q)).digest('hex');
async function access(tx,db,actor,fail,now) {
  if (actor.isTeacher) return {cap:6,bank:true};
  if (actor.officeId || actor.guestName || actor.anonymous) {
    const profile=(await tx.get(db.collection('studentProfiles').doc(actor.uid))).data();
    return {cap:grade(profile?.level)||3,bank:!!actor.officeId && ['both','science'].includes(profile?.subject)};
  }
  const a=(await tx.get(db.collection('studentAccess').doc(actor.uid))).data();
  // Staff without a family record and non-science accounts only see CER's
  // public training deck. A suspended account cannot start or settle a fight.
  if (!a) return {cap:6,bank:false};
  const until=a.trialEndsAt;
  const ms=typeof until==='number'?until:until?.toMillis?.() ?? Date.parse(until);
  if (a.status!=='approved' || (a.trial && (a.trialEnded || !(ms>now))))
    fail(403,'paused','Science battles are paused for this account.');
  const children=(a.children||[]).filter(c=>['science','both'].includes(c?.subjects));
  const caps=(children.length?children:a.children||[]).map(c=>grade(c?.level)).filter(Boolean);
  return {cap:caps.length?Math.min(...caps):3,bank:children.length>0 && caps.length>0};
}

// Cache candidate IDs only. Re-read the selected document within the wallet
// transaction on issue AND settlement so a hold or an edit takes effect at once.
function science(db,fail) {
  const cache=new Map();
  async function candidates(bank,owner,topic,day) {
    const key=owner+'/'+topic;
    const old=cache.get(key);
    if (old?.until>Date.now()) return old.promise;
    const promise=(async()=>{
      let query=bank.where('topic','==',topic);
      if (old?.last) query=query.startAfter(old.last);
      const result=await query.limit(24).get();
      const entry=cache.get(key);
      if (entry) entry.last=result.size===24?result.docs.at(-1):null;
      return result.docs.filter(doc=>extract(doc.id,doc.data(),day,6)).map(doc=>doc.id);
    })();
    // Don't cache a rejected query. The next pick can retry immediately.
    promise.catch(()=>{if(cache.get(key)?.promise===promise)cache.delete(key);});
    cache.set(key,{until:Date.now()+600000,promise});
    return promise;
  }

  return async function question(tx,actor,h,answering,now) {
    const {bank:allowed,cap}=await access(tx,db,actor,fail,now);
    const bank=allowed && db.collection('users').doc(actor.teacherId).collection('questions');
    const read=async id=>extract(id,(await tx.get(bank.doc(id))).data(),h.day,cap);
    const pending=h.pending;
    if (pending) {
      const q=pending.id.startsWith('bank:') ? bank && await read(pending.id.slice(5))
        : training.find(x=>x.id===pending.id && levels[x.topic]<=cap);
      if (q && signature(q)===pending.signature) return q;
    }
    if (answering) fail(409,'replaced','This question changed. Choose your move again.');
    const recent=h.recent||[];
    if (bank) {
      const topics=Object.keys(levels).filter(k=>levels[k]<=cap);
      for(let n=0;n<3 && topics.length;n++) {
        const [topic]=topics.splice(randomInt(topics.length),1);
        let ids;
        try {
          ids=(await candidates(bank,actor.teacherId,topic,h.day)).filter(id=>!recent.includes('bank:'+id));
        } catch {
          // Only the optional discovery query can degrade to the built-ins.
          console.warn('poly_science_catalog_unavailable');
          break;
        }
        if (ids.length) {
          const q=await read(ids[randomInt(ids.length)]);
          if (q) return q;
        }
      }
    }
    const pool=training.filter(q=>levels[q.topic]<=cap);
    const fresh=pool.filter(q=>!recent.includes(q.id));
    return fresh.length ? fresh[randomInt(fresh.length)] :
      pool.sort((a,b)=>recent.indexOf(a.id)-recent.indexOf(b.id))[0];
  };
}
module.exports={science,extract,signature};
