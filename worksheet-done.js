/* ✅ Worksheet done — is the class's worksheet finished? (v1.229.0)
 *
 * Zhi Kai, 7 Dec 2026: "do not move on to the next worksheet until all
 * questions in the previous worksheet has been completed or when i manually
 * indicated so".
 *
 * The lesson clock (lesson-clock.js, the same file in Polymath Online) moves
 * a class on at the end of a lesson ONLY when the worksheet it is on is marked
 * done on the class list (`doneDocs[<worksheet id>]`). This file decides when
 * Ans Key writes that mark: when the teacher's own answers cover every page
 * that holds questions, and no page is still ★ marked "still to be done".
 *
 *   - The pages that hold questions are the pages of the worksheet's 🔒 hidden
 *     answers when they have been worked out (each question's page), else
 *     every page.
 *   - The teacher's answers are what they wrote or drew on the page: pen,
 *     text, shapes, arrows, AI note cards. NOT the worksheet's own questions
 *     put on the page (a bank question picture `bq`, a living question `lq`,
 *     a living app `lapp`), not the lesson's video pills, not a highlighter
 *     (that marks the question, it does not answer it).
 *   - A ★ page (`starPages`, the teacher's own "still to be done") holds the
 *     worksheet back whatever is written on it.
 *
 * The manual way on is unchanged: ✓ Finished, Make current, or opening the
 * Next worksheet moves the class at once.
 *
 * Pure: no Firebase, no DOM. index.html holds the glue
 * (`✅ Worksheet done — glue`).
 */
(function (root) {
  'use strict';

  var QUIET_MS = 8000;                  // after a save, wait for the teacher to pause
  var PAGES_MAX = 400;
  var DOC_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
  var SKIP_TYPES = { video: true, highlight: true };

  function pageOf(a) {
    var n = Number(a && a.page);
    return n >= 1 && n <= PAGES_MAX && Math.floor(n) === n ? n : 0;
  }

  /* Is this annotation the teacher's answer (writing on the page)? */
  function isAnswerMark(a) {
    if (!a || typeof a !== 'object' || !pageOf(a)) return false;
    if (SKIP_TYPES[a.type]) return false;
    if (a.bq || a.lapp) return false;                         // the worksheet's own question / app
    if (typeof a.lq === 'string' && a.lq) return false;       // a living question
    if (a.type === 'text' && !String(a.text || '').trim()) return false;
    return true;
  }

  /* The pages (1-based, ascending) the hidden answers put questions on. */
  function questionPagesOf(items, pageCount) {
    var n = Math.max(0, Math.min(PAGES_MAX, Math.floor(Number(pageCount) || 0)));
    var seen = {};
    (Array.isArray(items) ? items : []).forEach(function (q) {
      var p = pageOf(q);
      if (p && (!n || p <= n)) seen[p] = true;
    });
    return Object.keys(seen).map(Number).sort(function (a, b) { return a - b; });
  }

  function cleanPages(list, n) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (p) {
      var x = Math.floor(Number(p));
      if (x >= 1 && x <= n && out.indexOf(x) < 0) out.push(x);
    });
    return out.sort(function (a, b) { return a - b; });
  }

  /* The whole decision:
       { done, pages: [pages that must be answered], missing: [pages with
         no answer], starred: [★ pages], why }
     why: 'done' | 'no-pages' | 'nothing-written' | 'starred' | 'missing'. */
  function check(o) {
    o = o || {};
    var n = Math.max(0, Math.min(PAGES_MAX, Math.floor(Number(o.pageCount) || 0)));
    if (!n) return { done: false, pages: [], missing: [], starred: [], why: 'no-pages' };
    var all = [];
    for (var i = 1; i <= n; i++) all.push(i);
    var qp = cleanPages(o.questionPages, n);
    var pages = qp.length ? qp : all;
    var written = {};
    var any = false;
    (Array.isArray(o.anns) ? o.anns : []).forEach(function (a) {
      if (!isAnswerMark(a)) return;
      written[pageOf(a)] = true;
      any = true;
    });
    var starred = cleanPages(o.starPages, n);
    var missing = pages.filter(function (p) { return !written[p]; });
    var why = !any ? 'nothing-written' : starred.length ? 'starred' : missing.length ? 'missing' : 'done';
    return { done: why === 'done', pages: pages, missing: missing, starred: starred, why: why };
  }

  /* Which class lists have THIS worksheet as their current one, and
     whether each has it marked done already: [{ id, at, marked }]. `courses`
     are the class lists as they stand now (the lesson clock applied). */
  function classesOn(courses, docId, isDone) {
    if (!DOC_ID_RE.test(String(docId || ''))) return [];
    var list = Array.isArray(courses) ? courses : Object.keys(courses || {}).map(function (k) {
      var c = courses[k];
      return c && typeof c === 'object' ? (c.id ? c : Object.assign({ id: k }, c)) : null;
    });
    var out = [];
    list.forEach(function (c) {
      if (!c || c.archived || !Array.isArray(c.worksheetIds) || !c.worksheetIds.length) return;
      var cur = typeof c.currentIndex === 'number' && isFinite(c.currentIndex) ? Math.floor(c.currentIndex) : -1;
      if (cur < 0) return;                                     // not started: the teacher starts it
      var at = Math.min(cur, c.worksheetIds.length - 1);
      if (c.worksheetIds[at] !== docId) return;
      out.push({ id: String(c.id || ''), at: at, total: c.worksheetIds.length, title: String(c.title || ''),
        marked: typeof isDone === 'function' ? !!isDone(c, docId) : !!(c.doneDocs && c.doneDocs[docId]) });
    });
    return out.filter(function (x) { return DOC_ID_RE.test(x.id); });
  }

  /* What to write to each class: 'mark' | 'unmark' | ''. A worksheet that
     is no longer done (a ★ page, writing taken off) loses its mark while the
     class is still on it. */
  function writeFor(result, marked) {
    if (result && result.done) return marked ? '' : 'mark';
    return marked ? 'unmark' : '';
  }

  /* A few words for the teacher. */
  function sayWhy(result) {
    if (!result) return '';
    if (result.why === 'starred') return 'page ' + result.starred.join(', ') + ' is still ★ to be done';
    if (result.why === 'missing') return (result.missing.length === 1 ? 'page ' : 'pages ') + result.missing.join(', ') + ' still to be answered';
    if (result.why === 'nothing-written') return 'nothing answered yet';
    return '';
  }

  var api = {
    pure: {
      QUIET_MS: QUIET_MS, isAnswerMark: isAnswerMark, questionPagesOf: questionPagesOf, check: check,
      classesOn: classesOn, writeFor: writeFor, sayWhy: sayWhy
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.WorksheetDone = api;
})(typeof window !== 'undefined' ? window : globalThis);
