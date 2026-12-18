/* 📮 Live class filing — which worksheet a live class's video and answer key
 * belong to (v1.230.0; every lesson's key v1.231.0)
 *
 * A live class knows its LESSON TIME: the slot the server opened it for
 * (`MON-2` = Monday 5:00pm, from the /office timetable) and that slot's label
 * ("Mon 5:00pm · P6 Mathematics"). Polymath Online's class lists
 * (`onlineCourses/{id}` = { day: 'Monday', slot: 0|1|2, level, subject,
 * worksheetIds, currentIndex, … }) say which worksheet each class is on.
 *
 * Before v1.230.0 the recording was put on whichever worksheets happened to be
 * on the teacher's screen while it recorded. Start the 7pm Science class with
 * the 5pm Maths worksheet still open and the Science video landed on the Maths
 * worksheet, and the Science class on Polymath Online got nothing.
 *
 * Now the CLASS decides:
 *   1. the class lists for that day and lesson time (and, when two share it,
 *      the level and subject in the slot's label) are the class's lists;
 *   2. the worksheets of THOSE lists that were on the screen during the class
 *      are what was taught;
 *   3. if none of them was on the screen, the worksheet the class was on when
 *      it started (the lesson clock, `courseNow`) is what was taught;
 *   4. a worksheet that belongs to ANOTHER class is never given the video;
 *   5. with no class list for the lesson time at all, the old rule stands
 *      (the worksheets on the screen), so nothing is lost.
 *
 * Pure: no Firebase, no DOM. index.html holds the glue
 * (`📮 Live class filing — glue`).
 */
(function (root) {
  'use strict';

  var VERSION = 1;                     // bump to make every recent class be filed again
  var DAY_CODES = { MON: 'Monday', TUE: 'Tuesday', WED: 'Wednesday', THU: 'Thursday', FRI: 'Friday', SAT: 'Saturday', SUN: 'Sunday' };
  var DOC_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
  var JOB_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
  var AT_MIN = Date.UTC(2020, 0, 1);
  var AT_MAX = Date.UTC(2100, 0, 1);
  var SETTLE_MS = 5 * 60 * 1000;       // where the class stood five minutes in
  var SWEEP_DAYS = 14;                 // classes this recent are checked again on boot
  var DOCS_MAX = 6;

  function str(v) { return v == null ? '' : String(v); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* 'MON-2' → { day: 'Monday', slot: 1 } (slot 0–2 = the 1st–3rd lesson of
     the day), or null. */
  function slotParts(slotId) {
    var m = /^([A-Z]{3})-([1-3])$/.exec(str(slotId).trim().toUpperCase());
    if (!m || !DAY_CODES[m[1]]) return null;
    return { day: DAY_CODES[m[1]], slot: Number(m[2]) - 1 };
  }

  /* What the slot's label says about the class: its level (P1–P6, Sec n)
     and subject ('math' | 'science' | ''). */
  function labelHints(label) {
    var s = str(label);
    var lv = /\bP\s?([1-6])\b/i.exec(s);
    var sec = /\bSec(?:ondary)?\s?([1-5])\b/i.exec(s);
    var level = lv ? 'P' + lv[1] : sec ? 'S' + sec[1] : '';
    var math = /\bmath(?:s|ematics)?\b/i.test(s);
    var sci = /\bscience\b/i.test(s);
    return { level: level, subject: math && !sci ? 'math' : sci && !math ? 'science' : '' };
  }

  function levelKey(v) {
    var s = str(v).trim().toUpperCase().replace(/\s+/g, '');
    var p = /^P(?:RIMARY)?([1-6])$/.exec(s);
    if (p) return 'P' + p[1];
    var q = /^S(?:EC(?:ONDARY)?)?([1-5])$/.exec(s);
    return q ? 'S' + q[1] : s;
  }
  function subjectKey(v) {
    var s = str(v).toLowerCase();
    if (/math/.test(s)) return 'math';
    if (/sci/.test(s)) return 'science';
    return s;
  }

  function listOf(courses) {
    if (Array.isArray(courses)) return courses.filter(Boolean);
    if (!courses || typeof courses !== 'object') return [];
    return Object.keys(courses).map(function (k) {
      var c = courses[k];
      if (!c || typeof c !== 'object') return null;
      return c.id ? c : Object.assign({ id: k }, c);
    }).filter(Boolean);
  }
  function idsOf(course) { return course && Array.isArray(course.worksheetIds) ? course.worksheetIds.filter(function (x) { return DOC_ID_RE.test(str(x)); }) : []; }

  /* The class lists a lesson time belongs to. All the lists on that day and
     lesson time; when more than one, the ones whose level and subject agree
     with the label (a list that says nothing about one of them is not ruled
     out by it). */
  function coursesFor(courses, slotId, label) {
    var at = slotParts(slotId);
    if (!at) return [];
    var same = listOf(courses).filter(function (c) {
      return !c.archived && c.day === at.day && c.slot === at.slot && idsOf(c).length;
    });
    if (same.length < 2) return same;
    var hint = labelHints(label);
    var fit = same.filter(function (c) {
      if (hint.level && c.level && levelKey(c.level) !== hint.level) return false;
      if (hint.subject && c.subject && subjectKey(c.subject) !== hint.subject && subjectKey(c.subject) !== 'both') return false;
      return true;
    });
    return fit.length ? fit : same;
  }

  /* The worksheet a class was on at `at` (ms): the lesson clock's answer
     when it is given (`clock.courseNow`), the stored place otherwise;
     worksheet 1 when the class has not started its list. */
  function courseDocAt(course, at, clock) {
    var ids = idsOf(course);
    if (!ids.length) return '';
    var c = course;
    if (clock && typeof clock.courseNow === 'function' && Number(at) > 0) {
      try { c = clock.courseNow(course, Number(at) + SETTLE_MS) || course; } catch (e) { c = course; }
    }
    var i = typeof c.currentIndex === 'number' && isFinite(c.currentIndex) ? Math.floor(c.currentIndex) : -1;
    if (i < 0) i = 0;
    if (i >= ids.length) i = ids.length - 1;
    var id = str(c.currentDocId);
    return ids.indexOf(id) === i ? id : ids[i];
  }

  /* The whole decision:
       { courses: [course ids], docs: [worksheet ids that get the video and
         the key], dropped: [worksheets on the screen that do NOT get it],
         why: 'taught' | 'class-current' | 'no-class' | 'no-slot' }
     `openDocs` are the worksheets the recording saw on the screen, in order. */
  function plan(o) {
    o = o || {};
    var open = [];
    (Array.isArray(o.openDocs) ? o.openDocs : []).forEach(function (d) {
      var id = str(d && typeof d === 'object' ? d.id : d);
      if (DOC_ID_RE.test(id) && open.indexOf(id) < 0) open.push(id);
    });
    if (!slotParts(o.slotId)) return { courses: [], docs: open.slice(0, DOCS_MAX), dropped: [], why: 'no-slot' };
    var mine = coursesFor(o.courses, o.slotId, o.slotLabel);
    if (!mine.length) return { courses: [], docs: open.slice(0, DOCS_MAX), dropped: [], why: 'no-class' };
    var mineIds = {};
    mine.forEach(function (c) { idsOf(c).forEach(function (id) { mineIds[id] = true; }); });
    var taught = open.filter(function (id) { return mineIds[id]; });
    var docs, why;
    if (taught.length) { docs = taught; why = 'taught'; }
    else {
      docs = [];
      mine.forEach(function (c) { var id = courseDocAt(c, o.startedAt, o.clock); if (id && docs.indexOf(id) < 0) docs.push(id); });
      why = 'class-current';
    }
    docs = docs.slice(0, DOCS_MAX);
    return {
      courses: mine.map(function (c) { return str(c.id); }),
      docs: docs,
      dropped: open.filter(function (id) { return docs.indexOf(id) < 0; }),
      why: why
    };
  }

  /* The calendar day of the class on this device ('YYYY-MM-DD'), the same
     reading answer-key-online.js's dayKey uses. */
  function classDay(ms) {
    var n = Number(ms);
    if (!(n >= AT_MIN && n < AT_MAX)) return '';
    var d = new Date(n);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function mark(jobId) { return JOB_ID_RE.test(str(jobId)) ? 'lc:' + str(jobId) : ''; }

  /* What a worksheet's annotations need for one recording:
       'add'    — the target has no pill for it,
       'update' — it has one, with another link or no length,
       'remove' — a worksheet that must not have it has it,
       ''       — nothing to do. */
  function pillAction(anns, jobId, url, isTarget, durationMs) {
    var m = mark(jobId);
    if (!m) return '';
    var mine = (Array.isArray(anns) ? anns : []).filter(function (a) { return a && a.type === 'video' && a.liveClassVideo === m; });
    if (!isTarget) return mine.length ? 'remove' : '';
    if (!mine.length) return 'add';
    var d = Math.max(0, Math.floor(Number(durationMs) || 0));
    return mine.some(function (a) { return a.url !== url || (d && Number(a.durationMs) !== d); }) ? 'update' : '';
  }

  /* Takes this recording's pills off a list (a copy). */
  function withoutPill(anns, jobId) {
    var m = mark(jobId);
    return (Array.isArray(anns) ? anns : []).filter(function (a) { return !(a && a.type === 'video' && a.liveClassVideo === m); });
  }

  /* Which recent records the boot sweep looks at again: a real lesson time,
     not a demo, started in the last SWEEP_DAYS, over (ended, or started more
     than three hours ago), and not yet filed by this version. */
  function needsFiling(rec, now) {
    if (!rec || rec.demo) return false;
    if (!slotParts(rec.slot)) return false;
    var t = Number(now) || Date.now();
    var started = Number(rec.startedAt) || Number(rec.epoch) || 0;
    if (!(started >= AT_MIN) || t - started > SWEEP_DAYS * 86400000) return false;
    var over = Number(rec.endedAt) > 0 || t - started > 3 * 3600000;
    if (!over) return false;
    var f = rec.filed;
    if (!(f && typeof f === 'object' && Number(f.v) >= VERSION)) return true;
    // A recording that finished uploading after the class was filed has
    // not been put on the class's worksheet yet.
    var seen = Array.isArray(f.videos) ? f.videos.map(str) : [];
    // ⏳ v1.256.0: a recording under 30 minutes is never filed.
    return fileableIds(rec.videos).some(function (id) { return seen.indexOf(id) < 0; });
  }

  /* ---- ⏳ Short recordings are held back (v1.256.0) ----
     Zhi Kai: "If a video recording is less than half an hour, the system
     should not automatically upload it. If it's between half an hour and one
     hour, upload it but don't show it to students. I will need to click
     approve at the slash online system for it to be sent."
       'skip'    — under HOLD.skipMs: never put on a worksheet; it stays in
                   the teacher's own 🎥 Live class → Recordings list only;
       'approve' — HOLD.skipMs to HOLD.approveMs (both ends included): put on
                   the class's worksheet with `liveClassHold`, hidden from
                   students until Polymath Online's ✓ Approve writes
                   `liveClassApproved.<job>` on that worksheet;
       'auto'    — longer: sent at once, as before.
     A length that is not known is held for approval (nothing reaches the
     class unchecked). A recording saved before v1.256.0 carries no `release`
     and stays as it was ('auto'). */
  var HOLD = { skipMs: 30 * 60 * 1000, approveMs: 60 * 60 * 1000 };
  var RELEASES = ['skip', 'approve', 'auto'];
  function releaseFor(durationMs) {
    var d = Number(durationMs);
    if (!(d > 0) || !isFinite(d)) return 'approve';
    if (d < HOLD.skipMs) return 'skip';
    if (d <= HOLD.approveMs) return 'approve';
    return 'auto';
  }
  function videoRelease(v) {
    var r = v && typeof v === 'object' ? str(v.release) : '';
    return RELEASES.indexOf(r) >= 0 ? r : 'auto';
  }
  /* The job id of a live class pill ('lc:<job>' → '<job>'), or ''. */
  function jobOf(a) {
    var m = a && typeof a.liveClassVideo === 'string' ? /^lc:([A-Za-z0-9_-]{1,80})$/.exec(a.liveClassVideo) : null;
    return m ? m[1] : '';
  }
  /* Is this pill still waiting for the teacher's ✓ Approve? `approved` is
     the worksheet's `liveClassApproved` map ({ <job>: {at, by} }). */
  function isHeld(a, approved) {
    if (!(a && a.type === 'video' && a.liveClassHold)) return false;
    var job = jobOf(a);
    var ok = approved && typeof approved === 'object' && job ? approved[job] : null;
    return !ok;
  }
  /* The annotations a student may see: held pills left out (a copy). */
  function withoutHeld(anns, approved) {
    return (Array.isArray(anns) ? anns : []).filter(function (a) { return !isHeld(a, approved); });
  }
  /* The recordings of a record that go on a worksheet at all. */
  function fileableIds(videos) {
    // 🧩 v1.265.0: a part of a joined lesson is filed only as the joined video.
    return videoIds(videos).filter(function (k) { return videoRelease(videos[k]) !== 'skip' && !joinedInto(videos[k]); });
  }
  /* The approval request Polymath Online lists (`liveClassApprovals/{job}`),
     plain data. `docs` = the worksheets the pill is on. */
  function approvalRequest(job, v, docs, rec, now) {
    if (!JOB_ID_RE.test(str(job)) || !v || typeof v.url !== 'string' || !v.url) return null;
    return {
      v: 1, job: str(job),
      url: str(v.url),
      durationMs: Math.max(0, Math.floor(Number(v.durationMs) || 0)),
      startedAt: Math.max(0, Math.floor(Number(v.startedAt) || 0)),
      slotLabel: str(rec && rec.slotLabel).slice(0, 80),
      epoch: Math.max(0, Math.floor(Number(rec && rec.epoch) || 0)),
      docs: (Array.isArray(docs) ? docs : []).map(str).filter(function (x) { return DOC_ID_RE.test(x); }).slice(0, DOCS_MAX),
      // 🧩 v1.265.0: how many recordings the video was joined from (1 = one recording).
      parts: isJoin(v) ? v.joinOf.length : 1,
      at: Number(now) || Date.now()
    };
  }
  /* What the teacher's Recordings list says about a video's release. */
  function releaseWords(v) {
    // 🧩 v1.265.0: the parts of a split lesson, and the one video made of them.
    if (joinedInto(v)) return 'Part of a split lesson · joined into one video';
    if (isJoin(v)) {
      var n = v.joinOf.length + ' parts joined into one video';
      var w = releaseWordsOf(v);
      return w ? n + ' · ' + w : n;
    }
    return releaseWordsOf(v);
  }
  function releaseWordsOf(v) {
    var r = videoRelease(v);
    if (r === 'skip') return 'Under 30 min · not sent to students';
    if (r === 'approve') return v && v.approvedAt ? '30–60 min · approved, sent to students' : '30–60 min · waits for your ✓ Approve in Polymath Online';
    return '';
  }

  /* ---- 🧩 Split recordings joined into one video (v1.265.0) ----
     Zhi Kai, 19 Dec 2026: "today's P5 Science recording split into two
     because the internet connection was bad … The system should be smart
     enough to combine split recordings and post them as one" and "make sure
     this applies automatically to all future split lesson recordings too …
     Keep the existing approval workflow."

     When the connection drops, the recorder starts a NEW recording of the
     same class. Every recording of one lesson time (the record's `slot`,
     e.g. 'FRI-2') on one class day is a part of that lesson, whichever live
     class record (epoch) it landed in. Two or more parts are joined in the
     cloud (functions/lesson-join.js) into ONE video, filed like any other
     recording of its whole length:
       - the joined video sits in the first part's record, `joinOf: [ids]`;
       - each part (and an older join it replaces) gets `joinedInto: <id>`
         and leaves every worksheet;
       - its release is the length rule on the WHOLE lesson (releaseFor), so a
         59 + 50 minute lesson is sent like any lesson over an hour, and a
         joined 40 minutes waits for ✓ Approve in Polymath Online, unless
         every part of it was already approved (or long enough to be sent) —
         then that approval carries over and nothing is asked twice.
     A blip under JOIN.minPartMs (a reconnect that recorded a few seconds) is
     left out; parts further apart than JOIN.maxGapMs are not one lesson. */
  var JOIN = { minPartMs: 2 * 60 * 1000, maxGapMs: 90 * 60 * 1000, maxParts: 8 };
  var JOIN_ID_RE = /^j[A-Za-z0-9_-]{1,63}$/;
  var LIVE_PATH_RE = /^pdf-annotator\/lesson-liveclass-([A-Za-z0-9_-]{1,64})\.(webm|mp4)$/;

  /* The joined video's id: 'j' + the first part's id + 'n' + how many. */
  function joinId(partIds) {
    var ids = (Array.isArray(partIds) ? partIds : []).map(str);
    if (ids.length < 2 || !ids.every(function (x) { return JOB_ID_RE.test(x) && !JOIN_ID_RE.test(x); })) return '';
    var tail = 'n' + ids.length;
    return 'j' + ids[0].slice(0, 63 - tail.length) + tail;
  }
  function isJoin(v) {
    return !!(v && typeof v === 'object' && Array.isArray(v.joinOf) && v.joinOf.length >= 2);
  }
  function joinedInto(v) {
    var j = v && typeof v === 'object' ? str(v.joinedInto) : '';
    return JOIN_ID_RE.test(j) ? j : '';
  }
  /* A recording's file in the bucket: { ext } when it is a live class file
     named after this very recording, else null. */
  function partFile(id, v) {
    var m = LIVE_PATH_RE.exec(str(v && v.path));
    return m && m[1] === str(id) ? { ext: m[2] } : null;
  }
  function endOf(v) {
    var s = Number(v.startedAt) || 0, e = Number(v.endedAt) || 0, d = Number(v.durationMs) || 0;
    return Math.max(e, s + d);
  }

  /* The lessons whose recording is in parts, from the teacher's recent live
     class records ([{ epoch, slot, slotLabel, startedAt, demo, videos }]).
     Each: { id, slot, slotLabel, day, host (epoch of the first part), ext,
     contentType, parts: [{ id, epoch, v }], durationMs (their sum),
     startedAt, endedAt, docs (every worksheet the parts saw), older (joins
     of fewer parts this one replaces), done (already joined and filed as
     such) } — oldest lesson first. */
  function joinGroups(records, now) {
    var t = Number(now) || Date.now();
    var byLesson = {};
    var joins = {};
    (Array.isArray(records) ? records : []).forEach(function (rec) {
      if (!rec || rec.demo || !slotParts(rec.slot)) return;
      var epoch = Math.floor(Number(rec.epoch) || 0);
      var videos = rec.videos && typeof rec.videos === 'object' ? rec.videos : {};
      videoIds(videos).forEach(function (id) {
        var v = videos[id];
        if (isJoin(v)) { joins[id] = { id: id, epoch: epoch, v: v }; return; }
        var started = Number(v.startedAt) || Number(rec.startedAt) || epoch;
        if (!(started >= AT_MIN) || t - started > SWEEP_DAYS * 86400000) return;
        if (!(Number(v.durationMs) >= JOIN.minPartMs)) return;
        var file = partFile(id, v);
        if (!file) return;
        var key = str(rec.slot).toUpperCase() + '|' + classDay(started);
        (byLesson[key] = byLesson[key] || { slot: str(rec.slot).toUpperCase(), slotLabel: str(rec.slotLabel), day: classDay(started), list: [] })
          .list.push({ id: id, epoch: epoch, v: v, ext: file.ext, at: started });
      });
    });
    var out = [];
    Object.keys(byLesson).forEach(function (key) {
      var L = byLesson[key];
      var list = L.list.sort(function (a, b) { return a.at - b.at || (a.id < b.id ? -1 : 1); });
      // Runs of parts no further apart than maxGapMs are one lesson.
      var runs = [], run = [];
      list.forEach(function (p) {
        if (run.length && p.at - endOf(run[run.length - 1].v) > JOIN.maxGapMs) { runs.push(run); run = []; }
        run.push(p);
      });
      if (run.length) runs.push(run);
      runs.forEach(function (parts) {
        if (parts.length < 2 || parts.length > JOIN.maxParts) return;
        var ext = parts[0].ext;
        if (!parts.every(function (p) { return p.ext === ext; })) return;   // a Chrome part and a Safari part cannot be one file
        var ids = parts.map(function (p) { return p.id; });
        var id = joinId(ids);
        if (!id) return;
        var docs = [];
        parts.forEach(function (p) {
          (Array.isArray(p.v.docs) ? p.v.docs : []).forEach(function (x) {
            var d = str(x && typeof x === 'object' ? x.id : x);
            if (DOC_ID_RE.test(d) && docs.indexOf(d) < 0) docs.push(d);
          });
        });
        // Joins of some of these parts made earlier (part 3 arrived after 1 + 2 were joined).
        var older = Object.keys(joins).filter(function (k) {
          if (k === id) return false;
          var of = joins[k].v.joinOf.map(str);
          return of.some(function (x) { return ids.indexOf(x) >= 0; });
        }).sort();
        var made = joins[id];
        var done = !!(made && made.v.url && made.v.joinOf.map(str).join(',') === ids.join(',') &&
          parts.every(function (p) { return joinedInto(p.v) === id; }) &&
          older.every(function (k) { return joinedInto(joins[k].v) === id; }));
        out.push({
          id: id, slot: L.slot, slotLabel: L.slotLabel, day: L.day, host: parts[0].epoch, ext: ext,
          contentType: str(parts[0].v.type) || (ext === 'mp4' ? 'video/mp4' : 'video/webm'),
          parts: parts.map(function (p) { return { id: p.id, epoch: p.epoch, v: p.v }; }),
          durationMs: parts.reduce(function (n, p) { return n + Math.max(0, Math.floor(Number(p.v.durationMs) || 0)); }, 0),
          startedAt: Number(parts[0].v.startedAt) || parts[0].at,
          endedAt: endOf(parts[parts.length - 1].v),
          docs: docs.slice(0, 20),
          older: older.map(function (k) { return { id: k, epoch: joins[k].epoch }; }),
          made: made ? { epoch: made.epoch, url: str(made.v.url) } : null,
          done: done
        });
      });
    });
    return out.sort(function (a, b) { return a.startedAt - b.startedAt; });
  }

  /* The joined video's release under the existing rules, from the WHOLE
     lesson's length; `approvals` = { <part id>: { state, approvedAt } } (the
     parts' `liveClassApprovals` documents). Returns { release, approvedAt }:
     approvedAt > 0 only for an 'approve' join whose every part was already
     cleared for students (approved, or over an hour on its own). */
  function joinRelease(group, approvals) {
    var parts = group && Array.isArray(group.parts) ? group.parts : [];
    var total = parts.reduce(function (n, p) { return n + Math.max(0, Number(p.v && p.v.durationMs) || 0); }, 0);
    var release = releaseFor(total);
    if (release !== 'approve') return { release: release, approvedAt: 0 };
    var a = approvals && typeof approvals === 'object' ? approvals : {};
    var at = 0;
    var cleared = parts.length > 0 && parts.every(function (p) {
      var r = videoRelease(p.v);
      if (r === 'auto') return true;
      var x = a[p.id];
      if (r === 'approve' && x && x.state === 'approved') { at = Math.max(at, Number(x.approvedAt) || 1); return true; }
      return false;
    });
    return { release: release, approvedAt: cleared ? (at || 1) : 0 };
  }

  /* The joined video's entry in its record's `videos` map, plain data. */
  function joinedVideo(group, result, rel, now) {
    if (!group || !result || typeof result.url !== 'string' || !/^https:\/\//.test(result.url)) return null;
    var d = Math.floor(Number(result.durationMs) || 0);
    // ffmpeg's own clock when it is near the parts' sum; the sum otherwise.
    if (!(d > 0) || Math.abs(d - group.durationMs) > Math.max(60000, group.durationMs * 0.05)) d = group.durationMs;
    var v = {
      id: group.id, url: str(result.url), path: str(result.path), bytes: Math.max(0, Math.floor(Number(result.bytes) || 0)),
      durationMs: d, startedAt: group.startedAt, endedAt: group.endedAt, type: group.contentType,
      docs: group.docs.slice(0, 20), joinOf: group.parts.map(function (p) { return p.id; }),
      release: rel && RELEASES.indexOf(rel.release) >= 0 ? rel.release : releaseFor(d),
      joinedAt: Number(now) || Date.now()
    };
    if (rel && rel.approvedAt) v.approvedAt = rel.approvedAt;
    return v;
  }

  /* The ids of a record's recordings that have a link, in a fixed order. */
  function videoIds(videos) {
    if (!videos || typeof videos !== 'object') return [];
    return Object.keys(videos).filter(function (k) {
      var v = videos[k];
      return JOB_ID_RE.test(k) && v && typeof v === 'object' && typeof v.url === 'string' && v.url;
    }).sort();
  }

  /* The worksheets the recordings saw on the screen, in the order they
     were first seen (each recording's `docs`). */
  function openDocsOf(videos) {
    var out = [];
    videoIds(videos).forEach(function (k) {
      var d = videos[k].docs;
      (Array.isArray(d) ? d : []).forEach(function (x) {
        var id = str(x && typeof x === 'object' ? x.id : x);
        if (DOC_ID_RE.test(id) && out.indexOf(id) < 0) out.push(id);
      });
    });
    return out;
  }

  /* Plain data for the record's `filed` field. */
  function filedRecord(p, keys, now, videos) {
    return {
      v: VERSION,
      at: Number(now) || Date.now(),
      videos: (Array.isArray(videos) ? videos : []).filter(function (id) { return JOB_ID_RE.test(str(id)); }).slice(0, 20).map(str),
      why: str(p && p.why).slice(0, 20),
      courses: (p && p.courses || []).slice(0, DOCS_MAX).map(str),
      docs: (p && p.docs || []).slice(0, DOCS_MAX).map(str),
      keys: keys && typeof keys === 'object' ? keys : {}
    };
  }

  /* ---- 📄 Every lesson leaves an answer key (v1.231.0) ----
     A live class files its own key (above). A lesson taught in the room
     with no live class and no in-app recording left none: the key was only
     ever refreshed on the day already filed. These two answers come from
     the class lists and the lesson clock alone, so EVERY lesson of a class
     gets a key on its own day, more complete each week, until the worksheet
     is done and the class moves on. */
  var LESSON_KEY_DAYS = 7;             // lessons this recent are given a key on a visit
  var LESSON_KEYS_MAX = 8;             // at most this many keys built in one go
  var EARLY_MS = 60 * 60 * 1000;       // writing an hour before the lesson counts as that lesson's
  var DAY_MS = 24 * 60 * 60 * 1000;

  function dayKeyOf(clock, ms) {
    if (clock && typeof clock.sgDayKey === 'function') return str(clock.sgDayKey(ms));
    return classDay(ms);
  }

  /* The lessons that ended in the last LESSON_KEY_DAYS days with no answer
     key yet on their day (or a later one), newest first:
       [{ docId, day, courseId, start, end }].
     `keyDays` = { docId: ['YYYY-MM-DD', …] } (the days the worksheet
     already has a key for), or null to list every lesson (to know which
     worksheets to read). A later key is already more complete, so an older
     lesson is never given one after it. */
  function lessonKeyPlan(courses, clock, now, keyDays, opts) {
    var n = Number(now) || 0;
    if (!clock || typeof clock.lessonsBetween !== 'function' || !(n >= AT_MIN && n < AT_MAX)) return [];
    opts = opts || {};
    var days = Number(opts.days) > 0 ? Number(opts.days) : LESSON_KEY_DAYS;
    var max = keyDays ? (Number(opts.max) > 0 ? Number(opts.max) : LESSON_KEYS_MAX) : 500;
    var out = [], seen = {};
    listOf(courses).forEach(function (c) {
      if (c.archived || !idsOf(c).length) return;
      var lessons;
      try { lessons = clock.lessonsBetween(c.day, c.slot, n - days * DAY_MS, n + DAY_MS) || []; } catch (e) { lessons = []; }
      lessons.forEach(function (lesson) {
        if (!lesson || !(Number(lesson.end) <= n) || !(Number(lesson.start) > n - days * DAY_MS)) return;
        var docId = courseDocAt(c, lesson.start, clock);
        var day = dayKeyOf(clock, lesson.start);
        if (!DOC_ID_RE.test(docId) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
        if (keyDays) {
          var have = Array.isArray(keyDays[docId]) ? keyDays[docId] : [];
          if (have.some(function (k) { return str(k) >= day; })) return;
        }
        var k = docId + '|' + day;
        if (seen[k]) return;
        seen[k] = true;
        out.push({ docId: docId, day: day, courseId: str(c.id), start: Number(lesson.start), end: Number(lesson.end) });
      });
    });
    out.sort(function (p, q) { return q.start - p.start; });
    return out.slice(0, max);
  }

  /* The day of a lesson of `docId` today, when the worksheet is what a
     class is on for a lesson that has started (or starts within the hour):
     the teacher writing on it now is that lesson's writing. '' otherwise. */
  function taughtToday(courses, docId, clock, now) {
    var n = Number(now) || 0;
    if (!DOC_ID_RE.test(str(docId)) || !clock || typeof clock.lessonOn !== 'function') return '';
    var today = dayKeyOf(clock, n);
    var hit = '';
    listOf(courses).forEach(function (c) {
      if (hit || c.archived || idsOf(c).indexOf(str(docId)) < 0) return;
      var lesson = null;
      try { lesson = clock.lessonOn(c.day, c.slot, today); } catch (e) { lesson = null; }
      if (!lesson || !(n >= Number(lesson.start) - EARLY_MS)) return;
      if (courseDocAt(c, lesson.start, clock) === str(docId)) hit = today;
    });
    return hit;
  }

  var api = {
    pure: {
      VERSION: VERSION, SETTLE_MS: SETTLE_MS, SWEEP_DAYS: SWEEP_DAYS, DOCS_MAX: DOCS_MAX,
      slotParts: slotParts, labelHints: labelHints, coursesFor: coursesFor, courseDocAt: courseDocAt,
      plan: plan, classDay: classDay, mark: mark, pillAction: pillAction, withoutPill: withoutPill,
      needsFiling: needsFiling, filedRecord: filedRecord, videoIds: videoIds, openDocsOf: openDocsOf,
      HOLD: HOLD, releaseFor: releaseFor, videoRelease: videoRelease, jobOf: jobOf, isHeld: isHeld, withoutHeld: withoutHeld,
      fileableIds: fileableIds, approvalRequest: approvalRequest, releaseWords: releaseWords,
      JOIN: JOIN, joinId: joinId, isJoin: isJoin, joinedInto: joinedInto, partFile: partFile, joinGroups: joinGroups,
      joinRelease: joinRelease, joinedVideo: joinedVideo,
      LESSON_KEY_DAYS: LESSON_KEY_DAYS, LESSON_KEYS_MAX: LESSON_KEYS_MAX, lessonKeyPlan: lessonKeyPlan, taughtToday: taughtToday
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.LiveClassFiling = api;
})(typeof window !== 'undefined' ? window : globalThis);
