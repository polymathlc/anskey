/* 🔀 Separate classes — one worksheet, one class (v1.235.0)
 *
 * Zhi Kai, 9 Dec 2026: "why is the wed worksheet synced with monday. i
 * duplicated for convenience only. i want different answer key and
 * recordings and live class for them and all affected by this."
 *
 * WHY THEY WERE TIED TOGETHER. A class on Polymath Online
 * (`onlineCourses/{id}`) lists its worksheets by Ans Key id
 * (`worksheetIds`). Everything a class leaves on a worksheet is kept ON that
 * worksheet's own `pdfAnnotator` document: the teacher's writing (which IS
 * the answer key), the lesson recordings and live class videos (pills in
 * `annotations`), the answer key PDF of every class day (`answerKeys`) and
 * whether the class is done with it (`doneDocs` on the class). So two classes
 * that share one worksheet share every one of those, and a copy that started
 * with the other class's writing (Duplicate class copied the answer key)
 * starts "done", files the other class's answers as its own key PDFs, and
 * moves the class on by itself.
 *
 * WHAT THIS DOES. A FAMILY is every worksheet that is "the same worksheet"
 * for more than one class: one document listed by two classes, or an
 * original and its copies (`onlineCopiedFrom`, made by Duplicate class or
 * 📂 Browse Ans Key). Each class of a family ends up with ONE document of its
 * own, holding only what that class did:
 *
 *   · Every piece of writing knows when it was written: an annotation id is
 *     `'a' + Date.now().toString(36) + counter` (newAnnId), and a recording
 *     carries `ts`. The Singapore day of the week and the hour say WHICH
 *     CLASS it was written in (the lesson times are the lesson clock's:
 *     3pm / 5pm / 7pm on weekdays, 9am / 11am / 1pm at weekends).
 *   · Writing from a day no class of the family meets on (the teacher's own
 *     preparation) stays where it is — except a copy's writing that was
 *     COPIED from its original, which goes back to the original's class.
 *   · An answer key PDF is filed under a class day: it goes to the class that
 *     meets on that day of the week.
 *   · A document listed by two classes stays with ONE of them (the class it
 *     is filed under, `onlineCourseId`); every other class gets a new copy of
 *     the PDF, put in its list at the same place, with its own writing,
 *     recordings, key PDFs and done mark.
 *
 * NOTHING IS LOST. Before anything is written, every document of the family
 * (fields and every annotation) goes up to Storage as one backup file, and
 * an answer key entry taken off a worksheet is kept on it under
 * `answerKeysSeparated`. A lesson recording moved to a new document keeps
 * the id of the worksheet it was recorded on (`lessonRecording.fromDoc`), so
 * it still replays (its manifest names that worksheet).
 *
 * Pure rules (`pure`, tested in tools/class-separate-tests.mjs) and the
 * window (`create(env)`, DOM built with textContent only). index.html holds
 * the glue that talks to Firebase (`🔀 Separate classes — glue`).
 */
(function (root) {
  'use strict';

  var VERSION = 1;
  var SG_OFFSET_MS = 8 * 3600 * 1000;           // Singapore, UTC+8, no summer time
  var HOUR_MS = 3600 * 1000;
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var SHORT = { Sunday: 'Sun', Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri', Saturday: 'Sat' };
  var START_HOURS_WEEKDAY = [15, 17, 19];       // the lesson clock's lesson times
  var START_HOURS_WEEKEND = [9, 11, 13];
  var LESSON_MINUTES = 105;
  var NEAR_HOURS = 4;                           // two classes on one day: nearest lesson within this
  var AT_MIN = Date.UTC(2020, 0, 1);
  var AT_MAX = Date.UTC(2100, 0, 1);
  var DOC_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
  var DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  var ANN_ID_RE = /^a([0-9a-z]{8})/;
  var FAMILY_MAX_DOCS = 12;                     // a family bigger than this is not touched

  function str(v) { return v == null ? '' : String(v); }
  function validDocId(id) { return DOC_ID_RE.test(str(id)); }
  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }

  function toMillis(v) {
    if (!v) return 0;
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    if (v instanceof Date) { var t = v.getTime(); return isFinite(t) ? t : 0; }
    if (typeof v.toMillis === 'function') { try { return v.toMillis(); } catch (e) { return 0; } }
    if (typeof v.seconds === 'number') return v.seconds * 1000 + Math.floor((v.nanoseconds || 0) / 1e6);
    return 0;
  }
  function inRange(ms) { var n = Number(ms); return n >= AT_MIN && n < AT_MAX ? n : 0; }

  /* ================= When a piece was written ================= */

  /* The moment an annotation id was made, from newAnnId's
     'a' + Date.now().toString(36) + counter. Eight base-36 digits cover
     1973–2059, which is every id this app has ever made. 0 when the id is
     not one of those. */
  function idTime(id) {
    var m = ANN_ID_RE.exec(str(id));
    if (!m) return 0;
    return inRange(parseInt(m[1], 36));
  }

  function isLiveVideo(a) { return !!(a && a.type === 'video' && a.liveClassVideo); }
  function isRecording(a) { return !!(a && (a.lessonRecording || isLiveVideo(a))); }

  /* When a piece of a worksheet was made. A recording says when its lesson
     was (`ts`: a live class video's `ts` is the class's start; its id is the
     moment it was FILED, which can be the next day's sweep). Writing says it
     in its id; `ts` is the fallback for writing whose id is not newAnnId's. */
  function annTime(a) {
    if (!a || typeof a !== 'object') return 0;
    if (isRecording(a)) return inRange(a.ts) || idTime(a.id);
    return idTime(a.id) || inRange(a.ts);
  }

  /* ================= Which class a moment belongs to ================= */

  function dayIndex(day) { return DAYS.indexOf(str(day)); }
  function validSlot(s) { return s === 0 || s === 1 || s === 2; }
  function startHour(day, slot) {
    var i = dayIndex(day);
    if (i < 0 || !validSlot(slot)) return -1;
    return (i === 0 || i === 6 ? START_HOURS_WEEKEND : START_HOURS_WEEKDAY)[slot];
  }
  // { day: 'Monday', hour: 17.5 } of a moment, in Singapore.
  function sgWhen(ms) {
    var n = inRange(ms);
    if (!n) return null;
    var d = new Date(n + SG_OFFSET_MS);
    return { day: DAYS[d.getUTCDay()], hour: d.getUTCHours() + d.getUTCMinutes() / 60 };
  }
  function weekdayOfKey(key) {
    if (!DAY_RE.test(str(key))) return '';
    var p = key.split('-').map(Number);
    var t = Date.UTC(p[0], p[1] - 1, p[2]);
    var back = new Date(t);
    if (back.getUTCFullYear() !== p[0] || back.getUTCMonth() !== p[1] - 1 || back.getUTCDate() !== p[2]) return '';
    return DAYS[back.getUTCDay()];
  }

  /* The class (id) of `classes` ([{ id, day, slot }]) a moment was in: the
     class that meets on that day of the week; when two of them meet that
     day, the one whose lesson time is nearest (within NEAR_HOURS of the
     lesson). '' when no class of the list meets that day, or it cannot be
     told apart. */
  function ownerOfTime(ms, classes) {
    var w = sgWhen(ms);
    if (!w) return '';
    var same = (classes || []).filter(function (c) { return c && c.day === w.day; });
    if (!same.length) return '';
    if (same.length === 1) return same[0].id;
    var best = '', bestGap = Infinity, tie = false;
    same.forEach(function (c) {
      var h = startHour(c.day, c.slot);
      if (h < 0) return;
      var end = h + LESSON_MINUTES / 60;
      var gap = w.hour < h ? h - w.hour : w.hour > end ? w.hour - end : 0;
      if (gap < bestGap) { bestGap = gap; best = c.id; tie = false; }
      else if (gap === bestGap) tie = true;
    });
    if (tie || bestGap > NEAR_HOURS) return '';
    return best;
  }
  /* The class of a class day ('YYYY-MM-DD'): the one class meeting on that
     day of the week, '' when none or several. */
  function ownerOfDay(key, classes) {
    var wd = weekdayOfKey(key);
    if (!wd) return '';
    var same = (classes || []).filter(function (c) { return c && c.day === wd; });
    return same.length === 1 ? same[0].id : '';
  }

  /* ================= Families ================= */

  function courseIds(course) {
    return course && Array.isArray(course.worksheetIds) ? course.worksheetIds.filter(function (x) { return validDocId(x); }) : [];
  }
  function activeCourses(courses) {
    var out = {};
    Object.keys(courses || {}).forEach(function (id) {
      var c = courses[id];
      if (!c || typeof c !== 'object' || c.archived) return;
      out[id] = c.id ? c : Object.assign({ id: id }, c);
    });
    return out;
  }
  function slotText(c) {
    var h = startHour(c && c.day, c && c.slot);
    if (h < 0) return '';
    var hh = h % 12 || 12;
    return hh + (h < 12 ? 'am' : 'pm');
  }
  function classTitle(c) {
    if (!c) return 'A class';
    if (c.title) return str(c.title).slice(0, 80);
    var bits = [c.level, c.subject === 'math' ? 'Maths' : c.subject === 'science' ? 'Science' : '', SHORT[c.day] || c.day, slotText(c)].filter(Boolean);
    return bits.join(' ') || 'A class';
  }
  function classShort(c) {
    if (!c) return 'a class';
    var when = [SHORT[c.day] || '', slotText(c)].filter(Boolean).join(' ');
    return when ? when + (c.level ? ' ' + c.level : '') : classTitle(c);
  }

  /* docId → [course ids listing it] (active classes only). */
  function placements(courses) {
    var out = {};
    var act = activeCourses(courses);
    Object.keys(act).sort().forEach(function (cid) {
      courseIds(act[cid]).forEach(function (wid) {
        var list = out[wid] || (out[wid] = []);
        if (list.indexOf(cid) < 0) list.push(cid);
      });
    });
    return out;
  }

  /* The documents worth reading to find families: every worksheet in an
     active class, and the original of every copy among them. */
  function idsToRead(courses, docs) {
    var place = placements(courses);
    var out = Object.keys(place);
    (out.slice()).forEach(function (id) {
      var d = docs && docs[id];
      var from = d && str(d.onlineCopiedFrom);
      if (validDocId(from) && out.indexOf(from) < 0) out.push(from);
    });
    return out;
  }

  /* The first original a worksheet was copied from, through copies of copies
     (`onlineCopiedFrom`, Polymath Online's rule: a loop is one family under
     its smallest id). */
  function copyRoot(id, docs) {
    var path = [], at = id;
    while (at && path.indexOf(at) < 0 && path.length < 50) {
      path.push(at);
      var d = docs && docs[at];
      if (!d || !validDocId(d.onlineCopiedFrom)) return at;
      at = d.onlineCopiedFrom;
    }
    var loop = at ? path.slice(path.indexOf(at)) : path;
    return loop.slice().sort()[0] || id;
  }

  /* A worksheet in no class still belongs to a lesson time when Ans Key
     files it under a day (wsDay / wsSlot): that is a class too, for this. */
  function pseudoClass(docId, d) {
    if (!d || dayIndex(d.wsDay) < 0) return null;
    var slot = validSlot(d.wsSlot) ? d.wsSlot : null;
    return { id: 'ws:' + docId, day: d.wsDay, slot: slot, level: d.level || '', subject: d.subject || '', pseudo: true };
  }

  /* Every family: [{ key, root, docIds: [...], classes: { cid: class },
     homes: { cid: docId }, keeperOf: { docId: cid }, extra: [{ cid, from }],
     classIdsOf: { docId: [cid...] } }], only those with two or more classes.
     `docs` is id → document data for (at least) idsToRead's ids. A family
     a class lists twice, or one too big, is left out (`skipped`). */
  function familiesOf(courses, docs) {
    var act = activeCourses(courses);
    var place = placements(courses);
    var groups = {};
    Object.keys(docs || {}).forEach(function (id) {
      if (!validDocId(id) || !docs[id]) return;
      var inClass = !!place[id];
      var copied = validDocId(docs[id].onlineCopiedFrom);
      var isOrigin = false;
      if (!inClass && !copied) {
        // An original in no class matters only when one of its copies is in one.
        isOrigin = Object.keys(docs).some(function (o) { return docs[o] && docs[o].onlineCopiedFrom === id && place[o]; });
        if (!isOrigin) return;
      }
      var r = copyRoot(id, docs);
      (groups[r] || (groups[r] = [])).push(id);
    });
    var out = [], skipped = [];
    Object.keys(groups).sort().forEach(function (r) {
      var ids = groups[r].slice().sort();
      var classes = {}, classIdsOf = {}, perClass = {};
      ids.forEach(function (id) {
        var cids = (place[id] || []).filter(function (cid) { return act[cid]; });
        if (!cids.length) {
          var p = pseudoClass(id, docs[id]);
          if (p) { cids = [p.id]; classes[p.id] = p; }
        } else cids.forEach(function (cid) { classes[cid] = act[cid]; });
        classIdsOf[id] = cids;
        cids.forEach(function (cid) { (perClass[cid] || (perClass[cid] = [])).push(id); });
      });
      var cidList = Object.keys(classes);
      if (cidList.length < 2) return;
      // A class holding two worksheets of one family cannot be split by class.
      var twice = cidList.some(function (cid) { return (perClass[cid] || []).length > 1; });
      if (twice || ids.length > FAMILY_MAX_DOCS) { skipped.push({ key: r, ids: ids, why: twice ? 'twice' : 'big' }); return; }
      var homes = {}, keeperOf = {}, extra = [];
      ids.forEach(function (id) {
        var cids = classIdsOf[id];
        if (!cids.length) return;
        var keep = cids.indexOf(str(docs[id].onlineCourseId)) >= 0 ? str(docs[id].onlineCourseId) : cids[0];
        keeperOf[id] = keep;
        homes[keep] = id;
        cids.forEach(function (cid) { if (cid !== keep) { extra.push({ cid: cid, from: id }); homes[cid] = 'new:' + cid; } });
      });
      out.push({ key: r, root: r, docIds: ids, classes: classes, homes: homes, keeperOf: keeperOf, extra: extra, classIdsOf: classIdsOf });
    });
    return { families: out, skipped: skipped };
  }

  /* ================= The plan for one family ================= */

  function parseAnns(json) {
    if (Array.isArray(json)) return json.slice();
    try { var v = JSON.parse(json || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return null; }
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isManualKey(e) { return !!(e && (e.manual === true || e.by === 'hand' || e.source === 'manual')); }

  /* The plan: what every class's document holds afterwards.
       fam      — from familiesOf
       docs     — id → document data
       anns     — id → annotations (array) of every document of the family
     → { key, name, changes, docs: { homeId: { cid, isNew, from, anns,
         kept, added, removed, recordingsIn, recordingsOut, inkChanged,
         recChanged, keysIn: {day: entry}, keysOut: [day], backupKeys: {day:
         entry}, rebuild: [day] } }, classes: [...], lines: [...] }
     Pure: the inputs are never changed. */
  function planFamily(fam, docs, anns) {
    var classList = Object.keys(fam.classes).map(function (cid) { return fam.classes[cid]; });
    var homes = fam.homes;
    var homeOfClass = function (cid) { return homes[cid] || ''; };
    var parentClassOf = function (docId) {
      var d = docs[docId] || {};
      var p = str(d.onlineCopiedFrom);
      if (!validDocId(p) || fam.docIds.indexOf(p) < 0) return '';
      return fam.keeperOf[p] || '';
    };
    // The ids of every annotation each document's parent has (a copy's
    // writing that came with the copy is the parent class's).
    var idsIn = {};
    fam.docIds.forEach(function (id) {
      var set = {};
      (anns[id] || []).forEach(function (a) { if (a && a.id) set[a.id] = true; });
      idsIn[id] = set;
    });
    var copiedFrom = function (docId, a) {
      var p = str((docs[docId] || {}).onlineCopiedFrom);
      return !!(a && a.id && validDocId(p) && idsIn[p] && idsIn[p][a.id]);
    };

    // Every piece, with its class.
    var pieces = [];
    fam.docIds.forEach(function (docId) {
      var keep = fam.keeperOf[docId] || (fam.classIdsOf[docId] || [])[0] || '';
      (anns[docId] || []).forEach(function (a, i) {
        if (!a || typeof a !== 'object') return;
        var t = annTime(a);
        var owner = ownerOfTime(t, classList.filter(function (c) { return dayIndex(c.day) >= 0; }));
        var why = owner ? 'time' : '';
        if (!owner && copiedFrom(docId, a) && parentClassOf(docId)) { owner = parentClassOf(docId); why = 'copied'; }
        if (!owner) { owner = keep; why = 'stays'; }
        pieces.push({ doc: docId, i: i, a: a, owner: owner, why: why, home: homeOfClass(owner) === docId });
      });
    });

    // Each class's document: its pieces, one version of each id (the one
    // already on it, else the first met), in the order they were.
    var plan = { key: fam.key, name: '', changes: false, docs: {}, classes: [], lines: [], version: VERSION };
    var nameDoc = docs[fam.root] || docs[fam.docIds[0]] || {};
    plan.name = str(nameDoc.name || 'Worksheet').slice(0, 120);
    Object.keys(homes).sort().forEach(function (cid) {
      var homeId = homes[cid];
      var isNew = /^new:/.test(homeId);
      var from = isNew ? (fam.extra.filter(function (x) { return x.cid === cid; })[0] || {}).from : homeId;
      var mine = pieces.filter(function (p) { return p.owner === cid; });
      var seen = {}, list = [];
      // Its own first (the versions already on it), then the rest.
      mine.filter(function (p) { return p.doc === homeId; }).concat(mine.filter(function (p) { return p.doc !== homeId; }))
        .forEach(function (p) {
          var k = p.a.id ? 'id:' + p.a.id : 'doc:' + p.doc + ':' + p.i;
          if (seen[k]) return;
          seen[k] = true;
          list.push(p);
        });
      // Back in page order: the home document's order, then the arrivals.
      list.sort(function (x, y) {
        var xh = x.doc === homeId ? 0 : 1, yh = y.doc === homeId ? 0 : 1;
        if (xh !== yh) return xh - yh;
        if (x.doc !== y.doc) return x.doc < y.doc ? -1 : 1;
        return x.i - y.i;
      });
      var before = isNew ? [] : (anns[homeId] || []);
      var beforeIds = {};
      before.forEach(function (a, i) { beforeIds[a && a.id ? 'id:' + a.id : 'doc:' + homeId + ':' + i] = true; });
      var out = list.map(function (p) {
        var a = p.a;
        if (p.doc !== (isNew ? '' : homeId) && a.lessonRecording) {
          a = clone(a);
          var origin = validDocId(a.lessonRecording.fromDoc) ? a.lessonRecording.fromDoc : p.doc;
          a.lessonRecording.fromDoc = origin;
        }
        return a;
      });
      var afterIds = {};
      list.forEach(function (p) { afterIds[p.a.id ? 'id:' + p.a.id : 'doc:' + p.doc + ':' + p.i] = true; });
      var added = list.filter(function (p) { return !beforeIds[p.a.id ? 'id:' + p.a.id : 'doc:' + p.doc + ':' + p.i]; });
      var removed = isNew ? [] : before.filter(function (a, i) { return !afterIds[a && a.id ? 'id:' + a.id : 'doc:' + homeId + ':' + i]; });
      var recIn = added.filter(function (p) { return isRecording(p.a); }).length;
      var recOut = removed.filter(isRecording).length;
      var inkIn = added.length - recIn, inkOut = removed.length - recOut;
      plan.docs[homeId] = {
        cid: cid, isNew: isNew, from: from || '', anns: out,
        kept: out.length - added.length, added: added.length, removed: removed.length,
        inkIn: inkIn, inkOut: inkOut, recordingsIn: recIn, recordingsOut: recOut,
        inkChanged: !!(inkIn || inkOut || isNew), recChanged: !!(recIn || recOut),
        ink: out.filter(function (a) { return !isRecording(a); }).length,
        recordings: out.filter(isRecording).length,
        keysIn: {}, keysOut: [], backupKeys: {}, rebuild: [], keys: 0,
        // Why pieces left: the other class's lesson, or copied from the original.
        removedWhy: removed.reduce(function (m, a) {
          var p = pieces.filter(function (q) { return q.doc === homeId && q.a === a; })[0];
          var w = p ? p.why : 'stays';
          m[w] = (m[w] || 0) + 1;
          return m;
        }, {}),
        addedFrom: added.reduce(function (m, p) { m[p.doc] = (m[p.doc] || 0) + 1; return m; }, {})
      };
    });

    // The answer key PDFs, by the class that meets on their day.
    var keyHolders = {};      // homeId → { day: entry } as it will be
    Object.keys(plan.docs).forEach(function (h) {
      keyHolders[h] = {};
      if (!/^new:/.test(h)) {
        var map = docs[h] && docs[h].answerKeys;
        if (map && typeof map === 'object' && !Array.isArray(map)) Object.keys(map).forEach(function (day) { if (DAY_RE.test(day) && map[day]) keyHolders[h][day] = map[day]; });
      }
    });
    fam.docIds.forEach(function (docId) {
      var map = docs[docId] && docs[docId].answerKeys;
      if (!map || typeof map !== 'object' || Array.isArray(map)) return;
      Object.keys(map).sort().forEach(function (day) {
        var e = map[day];
        if (!DAY_RE.test(day) || !e) return;
        var owner = ownerOfDay(day, classList);
        var target = owner ? homes[owner] : '';
        if (!target || target === docId) return;
        var srcHome = plan.docs[docId];
        if (srcHome) {
          srcHome.keysOut.push(day);
          srcHome.backupKeys[day] = e;
          delete keyHolders[docId][day];
        }
        if (!keyHolders[target][day]) { keyHolders[target][day] = e; plan.docs[target].keysIn[day] = e; }
      });
    });
    // A class whose writing or recordings changed: its automatic key PDFs
    // were made from the old writing (and carry the old video QR code), so
    // they are kept aside and made again.
    Object.keys(plan.docs).forEach(function (h) {
      var p = plan.docs[h];
      if ((p.inkChanged || p.recChanged) && !p.isNew) {
        Object.keys(keyHolders[h]).sort().forEach(function (day) {
          var e = keyHolders[h][day];
          if (isManualKey(e)) return;
          if (own(p.keysIn, day)) { delete p.keysIn[day]; }
          else { if (p.keysOut.indexOf(day) < 0) p.keysOut.push(day); p.backupKeys[day] = e; }
          delete keyHolders[h][day];
          p.rebuild.push(day);
        });
      } else if (p.isNew) {
        Object.keys(p.keysIn).sort().forEach(function (day) {
          if (isManualKey(p.keysIn[day])) return;
          delete p.keysIn[day];
          delete keyHolders[h][day];
          p.rebuild.push(day);
        });
      }
      p.keys = Object.keys(keyHolders[h]).length;
      p.keysOut.sort();
      p.rebuild.sort();
    });

    plan.changes = fam.extra.length > 0 || Object.keys(plan.docs).some(function (h) {
      var p = plan.docs[h];
      return p.added || p.removed || p.keysOut.length || Object.keys(p.keysIn).length;
    });
    plan.classes = Object.keys(homes).sort(function (a, b) {
      var ca = fam.classes[a], cb = fam.classes[b];
      var da = dayIndex(ca.day), db = dayIndex(cb.day);
      if (da !== db) return (da < 0 ? 9 : (da + 6) % 7) - (db < 0 ? 9 : (db + 6) % 7);
      return (ca.slot || 0) - (cb.slot || 0);
    }).map(function (cid) { return { cid: cid, home: homes[cid], title: classTitle(fam.classes[cid]), short: classShort(fam.classes[cid]), pseudo: !!fam.classes[cid].pseudo }; });
    plan.lines = planLines(plan, fam);
    return plan;
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  /* The plan in words, one line per class. */
  function planLines(plan, fam) {
    var lines = [];
    plan.classes.forEach(function (c) {
      var p = plan.docs[c.home];
      if (!p) return;
      var bits = [];
      if (p.isNew) bits.push('gets its own copy of the worksheet');
      if (p.inkOut) bits.push(plural(p.inkOut, 'piece') + ' of another class’s writing taken off');
      if (p.inkIn) bits.push(plural(p.inkIn, 'piece') + ' of its own writing brought over');
      if (p.recordingsIn) bits.push(plural(p.recordingsIn, 'recording') + ' of its lessons brought over');
      if (p.recordingsOut) bits.push(plural(p.recordingsOut, 'recording') + ' of another class taken off');
      if (p.keysOut.length && !p.rebuild.length) bits.push(plural(p.keysOut.length, 'answer key PDF') + ' moved to the right class');
      if (Object.keys(p.keysIn).length) bits.push(plural(Object.keys(p.keysIn).length, 'answer key PDF') + ' of its own days brought over');
      if (p.rebuild.length) bits.push(plural(p.rebuild.length, 'answer key PDF') + ' made again from its own writing');
      var holds = 'holds ' + plural(p.ink, 'piece') + ' of writing, ' + plural(p.recordings, 'recording');
      lines.push({ cid: c.cid, title: c.title, short: c.short, isNew: p.isNew, text: (bits.length ? bits.join(' · ') + '. ' : 'unchanged. ') + 'Afterwards it ' + holds + '.' });
    });
    return lines;
  }

  /* ================= What the writes are ================= */

  /* A class list with one worksheet id swapped for another, everywhere the
     list names it (its place, current / next, done marks, archive, shared
     keys). → the fields to write, or null when the list does not hold it. */
  function courseSwap(course, oldId, newId) {
    var ids = courseIds(course);
    var at = ids.indexOf(oldId);
    if (at < 0 || !validDocId(newId)) return null;
    var list = (course.worksheetIds || []).slice();
    list[list.indexOf(oldId)] = newId;
    var out = { worksheetIds: list, set: {}, del: [] };
    if (course.currentDocId === oldId) out.set.currentDocId = newId;
    if (course.nextDocId === oldId) out.set.nextDocId = newId;
    var done = course.doneDocs && typeof course.doneDocs === 'object' ? course.doneDocs : null;
    if (done && own(done, oldId)) { out.set['doneDocs.' + newId] = done[oldId]; out.del.push('doneDocs.' + oldId); }
    if (Array.isArray(course.archivedWorksheets) && course.archivedWorksheets.indexOf(oldId) >= 0) {
      out.set.archivedWorksheets = course.archivedWorksheets.map(function (x) { return x === oldId ? newId : x; });
    }
    if (Array.isArray(course.archivedDays) && course.archivedDays.some(function (x) { return str(x).indexOf(oldId + '|') === 0; })) {
      out.set.archivedDays = course.archivedDays.map(function (x) { return str(x).indexOf(oldId + '|') === 0 ? newId + str(x).slice(oldId.length) : x; });
    }
    var shared = course.sharedKeys && typeof course.sharedKeys === 'object' && !Array.isArray(course.sharedKeys) ? course.sharedKeys : null;
    if (shared && own(shared, oldId)) { out.set['sharedKeys.' + newId] = shared[oldId]; out.del.push('sharedKeys.' + oldId); }
    out.at = at;
    return out;
  }

  /* The fields of a new worksheet for class `c`, made from `from` (its data). */
  function newDocFields(from, c, o) {
    var d = from || {}, opts = o || {};
    var out = {
      name: str(d.name || 'Worksheet').slice(0, 120),
      level: d.level || c.level || '', subject: d.subject || c.subject || '',
      wsDay: c.day || '', wsSlot: validSlot(c.slot) ? c.slot : null,
      hidden: false,
      storagePath: opts.storagePath,
      starPages: Array.isArray(d.starPages) ? d.starPages.slice() : [],
      onlineCourseId: c.id, onlineSeq: opts.seq, listOrder: opts.seq,
      onlineCopiedFrom: opts.fromId || '',
      separatedFrom: opts.fromId || '',
      ownerEmail: d.ownerEmail || ''
    };
    if (d.ownerUid) out.ownerUid = d.ownerUid;
    if (d.pageCount) out.pageCount = d.pageCount;
    if (d.wsDate && DAY_RE.test(d.wsDate) && weekdayOfKey(d.wsDate) === c.day) out.wsDate = d.wsDate;
    return out;
  }

  /* A family's signature: changes when any of its documents or classes
     changes, so a family found clean is not read again until then. */
  function familySig(fam, docs, courses) {
    var bits = fam.docIds.map(function (id) {
      var d = docs[id] || {};
      return id + ':' + toMillis(d.updatedAt) + ':' + str(d.annotationsStamp || (typeof d.annotations === 'string' ? d.annotations.length : '')) + ':' + Object.keys(d.answerKeys || {}).length;
    });
    Object.keys(fam.classes).sort().forEach(function (cid) {
      var c = (courses || {})[cid] || fam.classes[cid] || {};
      bits.push(cid + ':' + str(c.day) + ':' + str(c.slot) + ':' + courseIds(c).join(','));
    });
    var s = bits.join('|'), h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return s.length.toString(36) + '-' + h.toString(36);
  }

  /* A family the teacher chose to leave as it is (`classSeparateKeep` on
     every document of it). */
  function keptAsIs(fam, docs) {
    return fam.docIds.every(function (id) { return docs[id] && docs[id].classSeparateKeep; });
  }

  /* A backup of everything a family holds, as plain JSON (Firestore
     timestamps as milliseconds). */
  function plainValue(v, depth) {
    if (depth > 12) return null;
    if (v == null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
    if (Array.isArray(v)) return v.map(function (x) { return plainValue(x, depth + 1); });
    if (typeof v.toMillis === 'function') return { _ms: toMillis(v) };
    if (typeof v === 'object') {
      var o = {};
      Object.keys(v).forEach(function (k) { o[k] = plainValue(v[k], depth + 1); });
      return o;
    }
    return null;
  }
  function backupPayload(fam, docs, annsJson, courses, now) {
    var out = { v: VERSION, kind: 'class-separate-backup', at: Number(now) || 0, family: fam.key, docs: {}, classes: {} };
    fam.docIds.forEach(function (id) {
      out.docs[id] = { data: plainValue(docs[id] || {}, 0), annotations: str(annsJson[id] || '[]') };
    });
    Object.keys(fam.classes).forEach(function (cid) {
      var c = (courses || {})[cid];
      if (c) out.classes[cid] = plainValue(c, 0);
    });
    return out;
  }
  function backupPath(dir, key, now) {
    var safe = str(key).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || 'family';
    return str(dir || 'pdf-annotator') + '/lesson-separate-' + safe + '-' + Math.floor(Number(now) || 0) + '.json';
  }

  /* ================= The window ================= */

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function button(text, cls, title) {
    var b = el('button', 'csBtn' + (cls ? ' ' + cls : ''), text);
    b.type = 'button';
    if (title) b.title = title;
    return b;
  }

  function create(env) {
    var back = null, card = null, body = null, statusEl = null;
    var state = { open: false, phase: 'idle', items: [], busy: false, seq: 0, error: '', skipped: [] };
    function teacher() { return !!(env && env.teacher && env.teacher()); }
    function toast(m, ms) { if (env && env.toast) env.toast(m, ms); }

    function build() {
      if (back) return;
      back = el('div', 'csBack');
      back.setAttribute('role', 'dialog');
      back.setAttribute('aria-modal', 'true');
      back.setAttribute('aria-label', 'Separate classes');
      card = el('div', 'csCard');
      back.appendChild(card);
      ['keydown', 'keyup', 'keypress'].forEach(function (t) {
        back.addEventListener(t, function (e) {
          e.stopPropagation();
          if (t === 'keydown' && e.key === 'Escape' && !state.busy) { e.preventDefault(); close(); }
        });
      });
      back.addEventListener('pointerdown', function (e) { if (e.target === back && !state.busy) close(); });
      document.addEventListener('keydown', function (e) {
        if (!state.open || state.busy || e.key !== 'Escape') return;
        if (back.contains(document.activeElement)) return;
        e.stopPropagation(); e.preventDefault(); close();
      }, true);
      document.body.appendChild(back);
    }

    function head() {
      var h = el('div', 'csHead');
      var t = el('div', 'csTitles');
      t.appendChild(el('div', 'csEyebrow', '🔀 Separate classes'));
      t.appendChild(el('h2', 'csH2', 'One worksheet, one class'));
      h.appendChild(t);
      var x = button('✕', 'csX', 'Close');
      x.setAttribute('aria-label', 'Close');
      x.addEventListener('click', function () { if (!state.busy) close(); });
      h.appendChild(x);
      return h;
    }

    function say(msg, kind) {
      if (!statusEl) return;
      statusEl.textContent = msg || '';
      statusEl.className = 'csStatus' + (kind ? ' cs' + kind : '');
    }

    function draw() {
      if (!card) return;
      card.textContent = '';
      card.appendChild(head());
      body = el('div', 'csBody');
      card.appendChild(body);
      var intro = el('p', 'csIntro', 'A worksheet that two classes share — or a copy that came with the other class’s writing — gives both classes one answer key, one set of recordings and one live class. Separating gives each class its own worksheet with only what that class did, worked out from when each piece was written. A backup of everything is kept first, so nothing is lost.');
      body.appendChild(intro);
      statusEl = el('div', 'csStatus', '');
      body.appendChild(statusEl);
      if (state.phase === 'loading') { say('Looking through the class lists…'); return; }
      if (state.error) { say(state.error, 'Bad'); }
      var items = state.items.filter(function (it) { return it.plan && it.plan.changes && !it.done; });
      var done = state.items.filter(function (it) { return it.done; });
      if (!items.length) {
        body.appendChild(el('div', 'csEmpty', done.length ? '✓ Every worksheet now belongs to one class.' : 'Every worksheet belongs to one class. Nothing is shared.'));
      } else {
        var bar = el('div', 'csBar');
        bar.appendChild(el('div', 'csCount', items.length === 1 ? '1 worksheet is shared by more than one class.' : items.length + ' worksheets are shared by more than one class.'));
        var all = button('🔀 Separate all ' + items.length, 'csPrimary', 'Separate every worksheet listed here');
        all.disabled = state.busy;
        all.addEventListener('click', function () { runAll(items); });
        bar.appendChild(all);
        body.appendChild(bar);
        var list = el('div', 'csList');
        items.forEach(function (it) { list.appendChild(itemNode(it)); });
        body.appendChild(list);
      }
      if (done.length) {
        var dl = el('div', 'csDone');
        done.forEach(function (it) { dl.appendChild(el('div', 'csDoneRow', '✓ ' + it.plan.name + ' — ' + it.doneText)); });
        body.appendChild(dl);
      }
      if (state.skipped.length) {
        body.appendChild(el('p', 'csNote', state.skipped.length + ' family of worksheets was left alone because one class lists two of its copies; sort those out on Polymath Online first.'));
      }
    }

    function itemNode(it) {
      var p = it.plan;
      var box = el('div', 'csItem');
      var top = el('div', 'csItemTop');
      top.appendChild(el('div', 'csName', p.name));
      top.appendChild(el('div', 'csWho', p.classes.map(function (c) { return c.short; }).join(' · ')));
      box.appendChild(top);
      var ul = el('ul', 'csLines');
      p.lines.forEach(function (ln) {
        var li = el('li', 'csLine');
        li.appendChild(el('b', '', ln.title + ': '));
        li.appendChild(document.createTextNode(ln.text));
        ul.appendChild(li);
      });
      box.appendChild(ul);
      if (it.unsure) box.appendChild(el('p', 'csNote', it.unsure));
      var row = el('div', 'csItemFoot');
      var keep = button('Keep them together', 'csGhost', 'These classes share this worksheet on purpose: do not ask again');
      keep.disabled = state.busy;
      keep.addEventListener('click', function () { keepTogether(it); });
      var go = button('🔀 Separate', 'csPrimary', 'Give each class its own worksheet');
      go.disabled = state.busy;
      go.addEventListener('click', function () { runAll([it]); });
      row.appendChild(keep);
      row.appendChild(go);
      if (it.progress) row.appendChild(el('span', 'csProgress', it.progress));
      box.appendChild(row);
      return box;
    }

    function keepTogether(it) {
      if (state.busy) return;
      state.busy = true; draw();
      Promise.resolve(env.keep(it)).then(function () {
        it.done = true; it.doneText = 'kept shared, as chosen.';
        toast('Kept together. Ans Key will not ask about “' + it.plan.name + '” again.', 4500);
      }).catch(function (e) {
        state.error = 'Could not save that: ' + ((e && e.message) || e);
      }).then(function () { state.busy = false; draw(); if (env.changed) env.changed(); });
    }

    function runAll(items) {
      if (state.busy || !teacher()) return;
      var names = items.map(function (it) { return '• ' + it.plan.name; }).slice(0, 8).join('\n');
      if (!window.confirm('Separate ' + (items.length === 1 ? 'this worksheet' : 'these ' + items.length + ' worksheets') + ' so each class has its own?\n\n' + names +
        (items.length > 8 ? '\n…' : '') + '\n\nA backup of everything is saved first.')) return;
      state.busy = true; state.error = ''; draw();
      var i = 0, ok = 0;
      function next() {
        if (i >= items.length || !teacher()) {
          state.busy = false;
          draw();
          if (ok) toast('🔀 ' + (ok === 1 ? 'One worksheet' : ok + ' worksheets') + ' separated: each class has its own answer key, recordings and live class now.', 6500);
          if (env.changed) env.changed();
          return;
        }
        var it = items[i++];
        it.progress = 'Separating…'; draw();
        Promise.resolve(env.apply(it, function (msg) { it.progress = msg; draw(); })).then(function (res) {
          it.done = true; it.progress = '';
          it.doneText = (res && res.text) || 'separated.';
          ok++;
        }).catch(function (e) {
          it.progress = '';
          state.error = '“' + it.plan.name + '” could not be separated: ' + ((e && e.message) || e) + ' Nothing of it was lost (see the backup).';
        }).then(next);
      }
      next();
    }

    function open() {
      if (!teacher()) { toast('Only the teacher can separate classes.'); return; }
      hideNotice();
      build();
      state.open = true; state.phase = 'loading'; state.error = ''; state.items = []; state.skipped = [];
      back.classList.add('open');
      draw();
      var seq = ++state.seq;
      Promise.resolve(env.scan(function (m) { if (seq === state.seq) say(m); })).then(function (res) {
        if (seq !== state.seq || !state.open) return;
        state.phase = 'ready';
        state.items = (res && res.items) || [];
        state.skipped = (res && res.skipped) || [];
        draw();
      }).catch(function (e) {
        if (seq !== state.seq || !state.open) return;
        state.phase = 'ready';
        state.error = 'The class lists could not be read: ' + ((e && e.message) || e);
        draw();
      });
      setTimeout(function () { var x = card && card.querySelector('.csX'); if (x) try { x.focus({ preventScroll: true }); } catch (e) {} }, 0);
    }
    function close() {
      if (!back) return;
      state.open = false; state.seq++;
      back.classList.remove('open');
    }
    /* The quiet card that says some worksheets are shared, once a visit. */
    var noticeEl = null;
    function hideNotice() { if (noticeEl) { noticeEl.remove(); noticeEl = null; } }
    function notice(n) {
      hideNotice();
      if (!teacher() || !(n > 0) || state.open) return;
      noticeEl = el('div', 'csNotice');
      noticeEl.setAttribute('role', 'status');
      noticeEl.appendChild(el('div', 'csNoticeText', '🔀 ' + (n === 1 ? 'A worksheet is' : n + ' worksheets are') + ' shared by more than one class, so those classes share one answer key and one set of recordings.'));
      var row = el('div', 'csNoticeRow');
      var later = button('Later', 'csGhost');
      later.addEventListener('click', hideNotice);
      var look = button('Review and separate', 'csPrimary');
      look.addEventListener('click', function () { hideNotice(); open(); });
      row.appendChild(later); row.appendChild(look);
      noticeEl.appendChild(row);
      ['keydown', 'keyup', 'keypress'].forEach(function (t) { noticeEl.addEventListener(t, function (e) { e.stopPropagation(); if (t === 'keydown' && e.key === 'Escape') hideNotice(); }); });
      document.body.appendChild(noticeEl);
    }
    function roleChanged() { if (!teacher()) { hideNotice(); if (!state.busy) close(); } }

    return { open: open, close: close, roleChanged: roleChanged, notice: notice, hideNotice: hideNotice, isOpen: function () { return state.open; }, busy: function () { return state.busy; } };
  }

  var pure = {
    VERSION: VERSION, DAYS: DAYS, SG_OFFSET_MS: SG_OFFSET_MS, FAMILY_MAX_DOCS: FAMILY_MAX_DOCS,
    idTime: idTime, annTime: annTime, isRecording: isRecording, isLiveVideo: isLiveVideo,
    startHour: startHour, sgWhen: sgWhen, weekdayOfKey: weekdayOfKey,
    ownerOfTime: ownerOfTime, ownerOfDay: ownerOfDay,
    placements: placements, idsToRead: idsToRead, copyRoot: copyRoot, familiesOf: familiesOf,
    parseAnns: parseAnns, planFamily: planFamily, planLines: planLines,
    courseSwap: courseSwap, newDocFields: newDocFields, familySig: familySig, keptAsIs: keptAsIs,
    backupPayload: backupPayload, backupPath: backupPath, classTitle: classTitle, classShort: classShort,
    validDocId: validDocId, isManualKey: isManualKey
  };

  var api = { pure: pure, create: create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ClassSeparate = api;
})(typeof window !== 'undefined' ? window : globalThis);
