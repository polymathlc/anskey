/* ================= 📝 Recording summaries (v1.236.0) =================
   window.LessonSummary — the pure rules for a recording's SUMMARY and its
   TIMESTAMPED MOMENTS, plus one painter shared by every place a summary is
   shown (the lesson replay in Ans Key, the video window of a live class
   video, and videos.html — the QR code's / Polymath Online's video page).

   What a summary is:
     { v, title, summary, points: [..], moments: [{ t, l, n }], at, model,
       engine, source, dur }
   - `t` is MILLISECONDS from the start of the recording, `l` a short label
     ("Q3 · the heat question"), `n` one sentence on what happens there.
   - `cleanSummary` is the ONE door — a reply from a model and a file read
     back from Storage both go through it, so a summary on any screen has the
     same shape, the same caps and moments in time order inside the lesson.

   Nothing here touches the network, Firebase or the page except `paint`,
   which builds DOM with textContent only (a summary is model text, and it is
   read by every student who opens the video page).

   index.html holds the glue between `📝 Recording summaries — glue` and
   `End recording summaries glue`; videos.html calls `paint` directly.
   Keep this file free of anything app-specific: videos.html loads it alone. */
(function (root) {
  'use strict';

  var VERSION = 1;
  var LIMITS = {
    title: 80,
    summary: 900,
    points: 6,
    point: 170,
    moments: 14,
    label: 70,
    note: 200,
    // Two moments closer than this are one moment: the second is dropped.
    minGapMs: 15000,
    // A moment may sit a little past the end the app knows (a recording's
    // stored duration is rounded), but never beyond this.
    tailMs: 3000,
    // Ten hours: past this a stamp is a misread, not a moment.
    maxMs: 10 * 3600 * 1000
  };
  // The transcript a summary is made from: cues merged into blocks of about
  // this long, each line stamped, the whole thing capped.
  var TRANSCRIPT = { blockMs: 20000, maxChars: 110000, minBlockChars: 60 };
  // Gemini hears the lesson in WAV pieces of this many seconds: 16 kHz mono
  // 16-bit is 32 kB a second, so four minutes is 7.7 MB — 10 MB once base64,
  // well inside the 20 MB a single request may carry.
  var GEMINI_PIECE_S = 240;
  var GEMINI_RATE = 16000;
  // How far back of a moment a tap starts playing, so the sentence that
  // introduces it is heard.
  var LEAD_IN_MS = 1500;

  function str(v) { return typeof v === 'string' ? v : v == null ? '' : String(v); }
  function oneLine(v) { return str(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function clip(v, n) {
    var s = oneLine(v);
    if (s.length <= n) return s;
    var cut = s.slice(0, n - 1);
    var sp = cut.lastIndexOf(' ');
    if (sp > n * 0.6) cut = cut.slice(0, sp);
    return cut.replace(/[\s,;:.\-–—]+$/, '') + '…';
  }
  function finite(v, d) { var n = Number(v); return isFinite(n) ? n : d; }

  /* "m:ss" under an hour, "h:mm:ss" past it. Pure. */
  function fmt(ms) {
    var s = Math.max(0, Math.floor(finite(ms, 0) / 1000));
    var m = Math.floor(s / 60);
    if (m < 60) return m + ':' + ('0' + (s % 60)).slice(-2);
    return Math.floor(m / 60) + ':' + ('0' + (m % 60)).slice(-2) + ':' + ('0' + (s % 60)).slice(-2);
  }

  /* A time as a model writes it → milliseconds, or NaN.
     Accepts a number of SECONDS (12.5), "12" / "12.5" (seconds), "m:ss",
     "mm:ss.s", "h:mm:ss", "[3:05]", "3m05s", "1h2m3s". Never guesses: a
     string it cannot read is NaN, and the moment is dropped. Pure. */
  function parseStamp(v) {
    if (typeof v === 'number') return isFinite(v) && v >= 0 ? Math.round(v * 1000) : NaN;
    var s = oneLine(v).replace(/^[\[(]+|[\])]+$/g, '').trim().toLowerCase();
    if (!s) return NaN;
    var m = /^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds)?$/.exec(s);
    if (m) return Math.round(parseFloat(m[1]) * 1000);
    m = /^(\d+):(\d{1,2}(?:\.\d+)?)$/.exec(s);
    if (m) {
      if (parseFloat(m[2]) >= 60) return NaN;
      return Math.round((parseInt(m[1], 10) * 60 + parseFloat(m[2])) * 1000);
    }
    m = /^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(s);
    if (m) {
      if (parseInt(m[2], 10) >= 60 || parseFloat(m[3]) >= 60) return NaN;
      return Math.round((parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3])) * 1000);
    }
    m = /^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?:in)?)?\s*(?:(\d+(?:\.\d+)?)\s*s)?$/.exec(s);
    if (m && (m[1] || m[2] || m[3])) {
      return Math.round(((parseInt(m[1] || '0', 10) * 60 + parseInt(m[2] || '0', 10)) * 60 + parseFloat(m[3] || '0')) * 1000);
    }
    return NaN;
  }

  /* Caption cues ({s, e, t}, ms) merged into blocks of about `blockMs`, so
     an hour is ~180 stamped lines rather than 2,000 fragments. Pure. */
  function transcriptBlocks(cues, blockMs) {
    blockMs = blockMs > 0 ? blockMs : TRANSCRIPT.blockMs;
    var out = [], cur = null;
    (Array.isArray(cues) ? cues : []).forEach(function (c) {
      if (!c || typeof c.t !== 'string') return;
      var s = finite(c.s, NaN), e = finite(c.e, NaN);
      if (!isFinite(s) || s < 0) return;
      if (!isFinite(e) || e < s) e = s;
      var t = oneLine(c.t);
      if (!t) return;
      if (!cur || s - cur.s >= blockMs) {
        cur = { s: s, e: e, t: t };
        out.push(cur);
      } else {
        cur.t += ' ' + t;
        cur.e = Math.max(cur.e, e);
      }
    });
    return out;
  }

  /* The transcript as the model reads it: "[m:ss] words" a line. A long
     lesson is shortened EVENLY (every block keeps its start and loses its
     tail), never cut off at the end — the end of a lesson is where the
     homework is set. Pure. */
  function transcriptText(cues, opts) {
    opts = opts || {};
    var max = opts.maxChars > 0 ? opts.maxChars : TRANSCRIPT.maxChars;
    var blocks = transcriptBlocks(cues, opts.blockMs);
    if (!blocks.length) return '';
    var total = blocks.reduce(function (n, b) { return n + b.t.length + 10; }, 0);
    var keep = total > max ? Math.max(TRANSCRIPT.minBlockChars, Math.floor((max / blocks.length) - 10)) : Infinity;
    var lines = blocks.map(function (b) {
      var t = b.t.length > keep ? b.t.slice(0, keep).replace(/\s+\S*$/, '') + ' …' : b.t;
      return '[' + fmt(b.s) + '] ' + t;
    });
    var text = lines.join('\n');
    if (text.length > max) text = text.slice(0, max).replace(/\n[^\n]*$/, '');
    return text;
  }

  /* The question chips a lesson recorded (⏱ lesson steps: {t, label}) as
     lines the model can anchor moments to. Pure. */
  function stepsText(steps) {
    return (Array.isArray(steps) ? steps : []).filter(function (s) {
      return s && isFinite(Number(s.t)) && Number(s.t) >= 0 && typeof s.label === 'string' && s.label.trim();
    }).slice(0, 60).map(function (s) {
      return '[' + fmt(Number(s.t)) + '] first writing on ' + clip(s.label, 40);
    }).join('\n');
  }

  var SUMMARY_SYS = [
    'You summarise a recorded lesson from a tuition centre in Singapore (primary school Science and Mathematics) for the students who were in it and for those who missed it.',
    'You are given a transcript of what the teacher said, each line stamped with the time it starts at, and sometimes the times the teacher started writing on each question.',
    'Write in clear, warm British English a ten-year-old can follow. Never invent anything that is not in the transcript: no questions, numbers, answers or homework that were not said.',
    'Return ONLY JSON of this shape:',
    '{"title": "a short title for the lesson, at most 8 words",',
    ' "summary": "2 to 4 sentences on what the lesson covered and the main idea to remember",',
    ' "points": ["up to 5 key takeaways, each one short sentence"],',
    ' "moments": [{"time": "m:ss", "label": "at most 6 words, e.g. Q3 · heat gain", "note": "one sentence on what is explained there"}]}',
    'Moments are the chapters a student would jump to: each new question, each key explanation, each worked example, and where homework or a reminder is given.',
    'Give between 4 and 12 moments in time order. Each time MUST be the time of a transcript line where that moment starts — copy it from the line, never estimate.',
    'If a question number was said ("question 3", "Q5", "number 2"), start the label with it (e.g. "Q3 · …").'
  ].join('\n');

  /* The user turn for the summary. Pure. */
  function summaryPrompt(o) {
    o = o || {};
    var head = [];
    if (o.worksheet) head.push('Worksheet: ' + clip(o.worksheet, 120));
    if (o.title) head.push('Recording: ' + clip(o.title, 80));
    if (o.level || o.subject) head.push('Class: ' + [o.level, o.subject].filter(Boolean).join(' '));
    if (o.durationMs > 0) head.push('Length: ' + fmt(o.durationMs) + ' (no moment may be later than this)');
    var parts = [head.join('\n')];
    var steps = stepsText(o.steps);
    if (steps) parts.push('Times the teacher started writing on each question:\n' + steps);
    parts.push('Transcript:\n' + (o.transcript || '(empty)'));
    parts.push('Return the JSON now.');
    return parts.filter(Boolean).join('\n\n');
  }

  /* The JSON object inside a reply: fences stripped, the outermost braces
     found, or null. Pure. */
  function parseJson(text) {
    if (text && typeof text === 'object') return text;
    var s = str(text).trim();
    if (!s) return null;
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
    try { return JSON.parse(s); } catch (e) {}
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) {} }
    var c = s.indexOf('['), d = s.lastIndexOf(']');
    if (c >= 0 && d > c) { try { return JSON.parse(s.slice(c, d + 1)); } catch (e) {} }
    return null;
  }

  function cleanMoments(list, durationMs) {
    var max = durationMs > 0 ? durationMs + LIMITS.tailMs : LIMITS.maxMs;
    var got = [];
    (Array.isArray(list) ? list : []).forEach(function (m) {
      if (!m || typeof m !== 'object') return;
      var t = typeof m.t === 'number' && !('time' in m) ? Math.round(m.t) : parseStamp(m.time != null ? m.time : m.at != null ? m.at : m.start != null ? m.start : m.t);
      if (!isFinite(t) || t < 0 || t > max) return;
      var l = clip(m.l != null ? m.l : m.label != null ? m.label : m.title, LIMITS.label);
      var n = clip(m.n != null ? m.n : m.note != null ? m.note : m.why != null ? m.why : m.text, LIMITS.note);
      if (!l && n) { l = clip(n, LIMITS.label); n = ''; }
      if (!l) return;
      if (durationMs > 0 && t > durationMs) t = durationMs;
      var row = { t: t, l: l };
      if (n && n !== l) row.n = n;
      got.push(row);
    });
    got.sort(function (x, y) { return x.t - y.t; });
    var out = [];
    got.forEach(function (m) {
      var prev = out[out.length - 1];
      if (prev && m.t - prev.t < LIMITS.minGapMs) return;
      if (out.length < LIMITS.moments) out.push(m);
    });
    return out;
  }

  /* THE ONE DOOR. A model's reply (object or text) or a stored file → the
     summary shape, or null when there is nothing worth showing. `meta`
     carries what this device knows about the run (when, which engine,
     where the words came from); a stored file brings its own. Pure. */
  function cleanSummary(raw, durationMs, meta) {
    var data = parseJson(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    meta = meta || {};
    var dur = durationMs > 0 ? Math.round(durationMs) : Math.round(finite(data.dur, 0)) > 0 ? Math.round(finite(data.dur, 0)) : 0;
    var title = clip(data.title, LIMITS.title);
    var summary = oneLine(data.summary || data.overview || '');
    if (summary.length > LIMITS.summary) summary = clip(summary, LIMITS.summary);
    var points = (Array.isArray(data.points) ? data.points : Array.isArray(data.takeaways) ? data.takeaways : [])
      .map(function (p) { return clip(typeof p === 'object' && p ? (p.text || p.point || '') : p, LIMITS.point); })
      .filter(Boolean)
      .filter(function (p, i, all) { return all.indexOf(p) === i; })
      .slice(0, LIMITS.points);
    var moments = cleanMoments(data.moments || data.chapters || data.timestamps, dur);
    if (!summary && !moments.length) return null;
    var out = { v: VERSION, title: title, summary: summary, points: points, moments: moments };
    var at = Math.round(finite(meta.at != null ? meta.at : data.at, 0));
    if (at > 1500000000000 && at < 4000000000000) out.at = at;
    var model = clip(meta.model != null ? meta.model : data.model, 60);
    if (model) out.model = model;
    var engine = oneLine(meta.engine != null ? meta.engine : data.engine).toLowerCase();
    if (/^(openai|gemini|kimi)$/.test(engine)) out.engine = engine;
    var source = oneLine(meta.source != null ? meta.source : data.source).toLowerCase();
    if (/^(captions|whisper|gemini-audio)$/.test(source)) out.source = source;
    if (dur > 0) out.dur = dur;
    return out;
  }

  /* The moment playing at `ms`: the last one at or before it, or -1. The
     slack is a little MORE than the lead-in a tap starts with, so the moment
     just jumped to stays lit while its introduction plays. Pure. */
  function momentIndexAt(moments, ms) {
    var hit = -1, slack = LEAD_IN_MS + 500;
    (Array.isArray(moments) ? moments : []).forEach(function (m, i) { if (m.t <= ms + slack) hit = i; });
    return hit;
  }
  /* Where a tap on a moment starts the media, in SECONDS. Pure. */
  function seekSeconds(t) { return Math.max(0, (finite(t, 0) - LEAD_IN_MS) / 1000); }

  /* ---- hearing the lesson with Gemini (when ChatGPT cannot) ---- */
  var TRANSCRIBE_SYS = [
    'You transcribe a piece of a classroom recording from a tuition centre in Singapore. The lesson is in ENGLISH (Singapore English); write English, never Malay or Chinese, even when an accent makes a word unclear.',
    'Return ONLY JSON: {"segments":[{"start":"m:ss","end":"m:ss","text":"what was said"}]}.',
    'Times are measured from the START OF THIS PIECE of audio, not the whole lesson.',
    'One segment per sentence or at most 15 seconds of speech. Leave out silence, music and noise. Never invent words; if nothing is said, return {"segments":[]}.'
  ].join('\n');
  function transcribePrompt(i, n, pieceMs, hint) {
    return 'This is piece ' + (i + 1) + ' of ' + n + ', ' + fmt(pieceMs) + ' long.' +
      (hint ? ' ' + clip(hint, 200) : '') + ' Transcribe it now.';
  }
  /* Gemini's reply for one piece → caption cues on the WHOLE lesson's clock
     (ms), inside the piece, in order. A segment with no readable start is
     dropped; a missing end runs to the next start (or 4 s). Pure. */
  function cuesFromGemini(raw, offsetMs, pieceMs) {
    var data = parseJson(raw);
    var list = Array.isArray(data) ? data : data && Array.isArray(data.segments) ? data.segments : [];
    var rows = [];
    list.forEach(function (g) {
      if (!g || typeof g !== 'object') return;
      var text = oneLine(g.text || g.t || '');
      var s = parseStamp(g.start != null ? g.start : g.s);
      if (!text || !isFinite(s) || s < 0) return;
      if (pieceMs > 0 && s > pieceMs + 2000) return;
      var e = parseStamp(g.end != null ? g.end : g.e);
      rows.push({ s: s, e: e, t: text });
    });
    rows.sort(function (a, b) { return a.s - b.s; });
    var out = [];
    rows.forEach(function (r, i) {
      var next = rows[i + 1];
      var e = isFinite(r.e) && r.e > r.s ? r.e : next ? next.s : r.s + 4000;
      if (pieceMs > 0) e = Math.min(e, pieceMs);
      if (!(e > r.s)) e = r.s + 400;
      out.push({ s: Math.round(r.s + (offsetMs || 0)), e: Math.round(e + (offsetMs || 0)), t: r.t.slice(0, 300) });
    });
    return out;
  }
  /* How a lesson of `samples` frames at `rate` is cut for Gemini. Pure. */
  function piecePlan(samples, rate, pieceS) {
    pieceS = pieceS > 0 ? pieceS : GEMINI_PIECE_S;
    var step = Math.max(1, Math.round(pieceS * rate)), out = [];
    for (var at = 0; at < samples; at += step) {
      var end = Math.min(samples, at + step);
      // A tail shorter than two seconds rides on the piece before it.
      if (samples - end < rate * 2 && end < samples) end = samples;
      out.push({ from: at, to: end, offsetMs: Math.round(at / rate * 1000), ms: Math.round((end - at) / rate * 1000) });
      at = end - step;
      if (end >= samples) break;
    }
    return out;
  }

  /* ---- when the app runs one by itself ----
     trigger: 'lesson' (a lesson was just saved), 'open' (a worksheet was
     opened), 'manual' (the ✨ button). ctx:
       teacher, practice, auto (switch on), has (a summary exists),
       running (one is being made), failed (it failed this visit),
       ageMs (since it was recorded), bytes (its media size, 0 = unknown),
       openDays, maxBytes.
     Returns { run, why }. Pure. */
  function plan(trigger, ctx) {
    ctx = ctx || {};
    if (!ctx.teacher) return { run: false, why: 'not-teacher' };
    if (ctx.practice) return { run: false, why: 'practice' };
    if (ctx.running) return { run: false, why: 'running' };
    if (trigger === 'manual') return { run: true, why: ctx.has ? 'again' : 'asked' };
    if (!ctx.auto) return { run: false, why: 'off' };
    if (ctx.has) return { run: false, why: 'has' };
    if (ctx.failed) return { run: false, why: 'failed' };
    if (trigger === 'lesson') return { run: true, why: 'lesson' };
    if (trigger === 'open') {
      var days = ctx.openDays > 0 ? ctx.openDays : 3;
      if (!(ctx.ageMs >= 0) || ctx.ageMs > days * 86400000) return { run: false, why: 'old' };
      if (ctx.maxBytes > 0 && ctx.bytes > ctx.maxBytes) return { run: false, why: 'big' };
      return { run: true, why: 'open' };
    }
    return { run: false, why: 'unknown' };
  }

  /* Words for what the summary was made from, for the small print. Pure. */
  function aboutLine(s) {
    if (!s) return '';
    var bits = [];
    if (s.source === 'gemini-audio') bits.push('heard by Gemini');
    else if (s.source === 'whisper') bits.push('heard by ChatGPT');
    else if (s.source === 'captions') bits.push('from the captions');
    if (s.engine) bits.push('written by ' + (s.engine === 'openai' ? 'ChatGPT' : s.engine === 'gemini' ? 'Gemini' : 'Kimi'));
    if (s.at) {
      try { bits.push(new Date(s.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })); } catch (e) {}
    }
    return bits.length ? 'Chung GPT summary · ' + bits.join(' · ') : 'Chung GPT summary';
  }

  /* ---- the painter ----
     Builds the summary inside `box` (emptied first) with textContent only.
     opts: { onSeek(ms), doc, compact, heading (bool, default true) }.
     Returns { sync(ms), node }: sync lights the moment playing now. */
  function paint(box, s, opts) {
    opts = opts || {};
    var doc = opts.doc || (box && box.ownerDocument) || (typeof document !== 'undefined' ? document : null);
    if (!box || !doc) return { sync: function () {}, node: null };
    while (box.firstChild) box.removeChild(box.firstChild);
    function mk(tag, cls, text) {
      var n = doc.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    }
    var root = mk('div', 'lsum' + (opts.compact ? ' lsumCompact' : ''));
    if (!s) { root.appendChild(mk('p', 'lsumEmpty', 'No summary yet.')); box.appendChild(root); return { sync: function () {}, node: root }; }
    if (opts.heading !== false && s.title) root.appendChild(mk('h3', 'lsumTitle', s.title));
    if (s.summary) root.appendChild(mk('p', 'lsumText', s.summary));
    if (s.points && s.points.length) {
      var ul = mk('ul', 'lsumPoints');
      s.points.forEach(function (p) { ul.appendChild(mk('li', '', p)); });
      root.appendChild(ul);
    }
    var rows = [];
    if (s.moments && s.moments.length) {
      root.appendChild(mk('p', 'lsumMomentsHead', '⏱ Jump to a moment'));
      var ol = mk('ol', 'lsumMoments');
      s.moments.forEach(function (m, i) {
        var li = mk('li', '');
        var b = mk('button', 'lsumMoment');
        b.type = 'button';
        b.setAttribute('data-i', String(i));
        b.setAttribute('data-t', String(m.t));
        b.title = 'Play from ' + fmt(m.t);
        var time = mk('span', 'lsumTime', fmt(m.t));
        var txt = mk('span', 'lsumMomentText');
        txt.appendChild(mk('b', '', m.l));
        if (m.n) txt.appendChild(mk('small', '', m.n));
        b.appendChild(time);
        b.appendChild(txt);
        b.addEventListener('click', function (ev) {
          if (ev && ev.preventDefault) ev.preventDefault();
          if (typeof opts.onSeek === 'function') opts.onSeek(m.t, i);
          sync(m.t);
        });
        li.appendChild(b);
        ol.appendChild(li);
        rows.push(b);
      });
      root.appendChild(ol);
    }
    var about = aboutLine(s);
    if (about && opts.about !== false) root.appendChild(mk('p', 'lsumAbout', about));
    box.appendChild(root);
    var lit = -2;
    function sync(ms) {
      var i = momentIndexAt(s.moments, ms);
      if (i === lit) return;
      lit = i;
      rows.forEach(function (b, k) {
        var on = k === i;
        b.classList.toggle('on', on);
        if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      });
    }
    return { sync: sync, node: root };
  }

  var api = {
    VERSION: VERSION, LIMITS: LIMITS, TRANSCRIPT: TRANSCRIPT, GEMINI_PIECE_S: GEMINI_PIECE_S,
    GEMINI_RATE: GEMINI_RATE, LEAD_IN_MS: LEAD_IN_MS, SUMMARY_SYS: SUMMARY_SYS, TRANSCRIBE_SYS: TRANSCRIBE_SYS,
    fmt: fmt, parseStamp: parseStamp, transcriptBlocks: transcriptBlocks, transcriptText: transcriptText,
    stepsText: stepsText, summaryPrompt: summaryPrompt, parseJson: parseJson, cleanMoments: cleanMoments,
    cleanSummary: cleanSummary, momentIndexAt: momentIndexAt, seekSeconds: seekSeconds,
    transcribePrompt: transcribePrompt, cuesFromGemini: cuesFromGemini, piecePlan: piecePlan,
    plan: plan, aboutLine: aboutLine, clip: clip
  };
  root.LessonSummary = { pure: api, paint: paint };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.LessonSummary;
})(typeof window !== 'undefined' ? window : globalThis);
