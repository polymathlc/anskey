'use strict';

// ✂️ Lesson video editor (Polymath Online v1.34.0, 19 Dec 2026).
//
// Zhi Kai: "In the Polymath Online interface at https://polymathlc.com.sg/online,
// add a built-in editor under Video Recording so I can edit recordings. Give
// the editor useful video-editing functions. Once I click Save, automatically
// update the edited recording for all students."
//
// WHY THE FILE ITSELF IS REPLACED
// A lesson video is ONE file in Cloud Storage (`pdf-annotator/lesson-…`) and
// every place a student watches it plays that file's download link: the
// Polymath Online video page, Ans Key's videos.html (the printed QR code), the
// video pill inside the worksheet in Ans Key, and the answer key PDF. Changing
// one reader would leave the others playing the old lesson. So Save renders the
// edited video and writes it OVER the same object, keeping the same download
// token: every link that already exists, printed ones included, now plays the
// edited lesson, and nothing in Ans Key's data has to change.
//
// NOTHING IS LOST
// Before an edit, while the lesson file is still untouched, it is copied to
// `pdf-annotator/lesson-edits/<name>.original.<ext>`; once the file holds an
// edit that copy is never written. EVERY render starts from that original (the plan's times are always
// the original's), so a later edit can put back what an earlier one cut, and
// "Restore original" copies it back over the lesson.
//
// THE PLAN (all times in ms on the ORIGINAL recording's clock)
//   cuts   [[start, end], …]  parts taken out of the video
//   mutes  [[start, end], …]  parts whose sound is silenced
//   blanks [[start, end], …]  parts whose picture is hidden (black)
//   volume  0.1 – 4           the whole lesson louder or softer
//   fadeIn / fadeOut  0 – 5000 ms
//
// It is the teacher's alone (the same identity check as ansKeyLessonCompose),
// and it only ever touches files whose names it checks itself, under the
// lesson prefix. The AI's question timestamps (onlineVideoMarks) are moved to
// the edited clock, with the originals kept so Restore puts them back.
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { resolveFfmpeg } = require('./lesson-join');
const { downloadUrl } = require('./lesson-compose');

const BUCKET_HOST = 'firebasestorage.googleapis.com';
// The lesson recordings Ans Key saves (`finalName`), live class ones and
// joined ones included. Never a piece (`.part-0001`) and never a backup.
const LESSON_NAME_RE = /^pdf-annotator\/(lesson-[A-Za-z0-9_-]{3,140})\.(webm|mp4|m4a|ogg)$/;
const EDIT_DIR = 'pdf-annotator/lesson-edits';
const DOC_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const REC_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const EDITS = 'onlineVideoEdits';
const MARKS = 'onlineVideoMarks';
const WORKSHEETS = 'pdfAnnotator';
const MAX_DOCS = 12;
const MAX_RECS = 24;
const MAX_RANGES = 300;
const MIN_KEEP_MS = 1000;
const MIN_PIECE_MS = 200;
const MAX_FADE_MS = 5000;
const VOLUME_MIN = 0.1;
const VOLUME_MAX = 4;
const MAX_SOURCE_BYTES = 2 * 1024 * 1024 * 1024;
// A render still marked working after this is taken to have died (the
// function's own limit is 60 minutes).
const WORKING_STALE_MS = 65 * 60 * 1000;
const FFMPEG_TIMEOUT_MS = 55 * 60 * 1000;
const PROGRESS_EVERY_MS = 4000;
const HISTORY_KEEP = 12;
const STDERR_KEEP = 64 * 1024;
const CONTENT_TYPES = { webm: 'video/webm', mp4: 'video/mp4', m4a: 'audio/mp4', ogg: 'audio/ogg' };

class EditError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

// Polymath Online is on the school's own domain; Ans Key and the GitHub copy
// of the site on polymathlc.github.io; a local test server.
function allowedEditOrigin(origin) {
  return origin === 'https://polymathlc.com.sg' || origin === 'https://www.polymathlc.com.sg' ||
    origin === 'https://polymathlc.github.io' || /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin || '');
}

/* ---- Which file ---- */

// A Firebase download link → { name, base, ext, token } for a lesson file in
// THIS bucket, or null. The token is checked against the file's own later.
function parseLessonUrl(url, bucketName) {
  let u;
  try { u = new URL(String(url || '')); } catch (e) { return null; }
  if (u.protocol !== 'https:' || u.host !== BUCKET_HOST) return null;
  const m = /^\/v0\/b\/([^/]+)\/o\/([^/]+)$/.exec(u.pathname);
  if (!m || decodeURIComponent(m[1]) !== bucketName) return null;
  let name;
  try { name = decodeURIComponent(m[2]); } catch (e) { return null; }
  const n = LESSON_NAME_RE.exec(name);
  if (!n || /\.part-\d+$/.test(name)) return null;
  return { name, base: n[1], ext: n[2], token: String(u.searchParams.get('token') || '') };
}
function backupName(base, ext) { return EDIT_DIR + '/' + base + '.original.' + ext; }
function tokensOf(metadata) {
  const raw = metadata && metadata.metadata && metadata.metadata.firebaseStorageDownloadTokens;
  return raw ? String(raw).split(',').map(s => s.trim()).filter(Boolean) : [];
}

/* ---- The plan ---- */

function num(v, d) { const n = Number(v); return Number.isFinite(n) ? n : d; }
// Ranges in order, each inside [0, total], joined where they touch or overlap.
function cleanRanges(list, totalMs) {
  if (list == null) return [];
  if (!Array.isArray(list) || list.length > MAX_RANGES) throw new EditError(400, 'invalid_plan', 'That edit has too many parts.');
  const out = [];
  list.forEach(r => {
    if (!Array.isArray(r) || r.length !== 2) throw new EditError(400, 'invalid_plan', 'A part of the edit is not valid.');
    let s = Math.round(num(r[0], NaN)), e = Math.round(num(r[1], NaN));
    if (!Number.isFinite(s) || !Number.isFinite(e)) throw new EditError(400, 'invalid_plan', 'A part of the edit is not valid.');
    s = Math.max(0, s); e = totalMs > 0 ? Math.min(totalMs, e) : e;
    if (e - s >= 1) out.push([s, e]);
  });
  out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  out.forEach(r => {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  });
  return merged;
}
// What stays: [0, total] without the cuts, and without crumbs too short to see.
function keepRanges(cuts, totalMs) {
  const keep = [];
  let at = 0;
  cuts.forEach(c => { if (c[0] > at) keep.push([at, c[0]]); at = Math.max(at, c[1]); });
  if (totalMs > at) keep.push([at, totalMs]);
  return keep.filter(k => k[1] - k[0] >= MIN_PIECE_MS);
}
function keptMs(keep) { return keep.reduce((t, k) => t + (k[1] - k[0]), 0); }
// A time on the original clock → the edited clock, or -1 when it was cut.
function mapTime(t, keep) {
  let offset = 0;
  for (const k of keep) {
    if (t < k[0]) return -1;
    if (t <= k[1]) return offset + (t - k[0]);
    offset += k[1] - k[0];
  }
  return -1;
}

function normalizePlan(plan, totalMs) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw new EditError(400, 'invalid_plan', 'Send the edit to save.');
  const cuts = cleanRanges(plan.cuts, totalMs);
  const mutes = cleanRanges(plan.mutes, totalMs);
  const blanks = cleanRanges(plan.blanks, totalMs);
  const volume = Math.round(Math.min(VOLUME_MAX, Math.max(VOLUME_MIN, num(plan.volume, 1))) * 100) / 100;
  const fadeIn = Math.round(Math.min(MAX_FADE_MS, Math.max(0, num(plan.fadeIn, 0))));
  const fadeOut = Math.round(Math.min(MAX_FADE_MS, Math.max(0, num(plan.fadeOut, 0))));
  const keep = keepRanges(cuts, totalMs);
  const total = keptMs(keep);
  if (totalMs > 0 && total < MIN_KEEP_MS) throw new EditError(400, 'nothing_left', 'The edit cuts the whole video. Keep at least one second.');
  return { cuts, mutes, blanks, volume, fadeIn, fadeOut, keep, keptMs: total };
}
function isEmptyPlan(p) {
  return !p.cuts.length && !p.mutes.length && !p.blanks.length && p.volume === 1 && !p.fadeIn && !p.fadeOut;
}
// The plan as it is stored and sent back (no derived fields).
function storedPlan(p) {
  return { cuts: p.cuts, mutes: p.mutes, blanks: p.blanks, volume: p.volume, fadeIn: p.fadeIn, fadeOut: p.fadeOut };
}
// Firestore cannot hold arrays of arrays: ranges are stored as {s, e}.
function rangesOut(list) { return (list || []).map(r => ({ s: r[0], e: r[1] })); }
function planForStore(p) {
  const s = storedPlan(p);
  return { cuts: rangesOut(s.cuts), mutes: rangesOut(s.mutes), blanks: rangesOut(s.blanks), volume: s.volume, fadeIn: s.fadeIn, fadeOut: s.fadeOut };
}

function validateEditRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new EditError(400, 'invalid_request', 'Send the video to edit.');
  const type = String(body.type || '');
  if (type !== 'edit' && type !== 'restore') throw new EditError(400, 'invalid_request', 'Choose Save or Restore original.');
  const url = String(body.url || '');
  if (!url || url.length > 2000) throw new EditError(400, 'invalid_request', 'That video link is not valid.');
  const docs = Array.isArray(body.docs) ? body.docs.map(String) : [];
  const recs = Array.isArray(body.recs) ? body.recs.map(String) : [];
  if (docs.length > MAX_DOCS || docs.some(d => !DOC_ID_RE.test(d))) throw new EditError(400, 'invalid_request', 'A worksheet id is not valid.');
  if (recs.length > MAX_RECS || recs.some(r => !REC_ID_RE.test(r))) throw new EditError(400, 'invalid_request', 'A recording id is not valid.');
  if (type === 'edit' && (!body.plan || typeof body.plan !== 'object')) throw new EditError(400, 'invalid_plan', 'Send the edit to save.');
  return { type, url, docs: Array.from(new Set(docs)), recs: Array.from(new Set(recs)), plan: type === 'edit' ? body.plan : null };
}

/* ---- ffmpeg ---- */

// What ffmpeg says about a file when it opens it: the length (0 when the
// recorder did not write one, as MediaRecorder often does not), and whether
// it has a picture and sound.
function parseProbe(stderr) {
  const s = String(stderr || '');
  const d = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(s);
  const durationMs = d ? Math.round(((Number(d[1]) * 60 + Number(d[2])) * 60 + Number(d[3])) * 1000) : 0;
  const video = /Stream #\d+:\d+[^\n]*: Video: (?!mjpeg|png)/.test(s);
  const audio = /Stream #\d+:\d+[^\n]*: Audio:/.test(s);
  const size = /Stream #\d+:\d+[^\n]*: Video:[^\n]*?\b(\d{2,5})x(\d{2,5})\b/.exec(s);
  return { durationMs, video, audio, width: size ? Number(size[1]) : 0, height: size ? Number(size[2]) : 0 };
}
function parseTimes(stderr) {
  const re = /time=\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g;
  let m, last = 0;
  while ((m = re.exec(String(stderr || '')))) last = Math.round(((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000);
  return last;
}
function sec(ms) { return (Math.max(0, ms) / 1000).toFixed(3); }
// ffmpeg's `enable` expression for a list of ranges on the input clock.
function enableExpr(ranges) {
  return ranges.map(r => 'between(t,' + sec(r[0]) + ',' + sec(r[1]) + ')').join('+');
}

// The encoders for the file's own kind, so the file keeps its name, type and
// every link to it.
function encoderArgs(ext, probe, sourceBytes, sourceMs, copyVideo) {
  const args = [];
  const video = probe.video && (ext === 'webm' || ext === 'mp4');
  if (video) {
    if (copyVideo) args.push('-c:v', 'copy');
    else if (ext === 'mp4') args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-g', '120');
    else {
      // About the recording's own bit rate (screen lessons are mostly still),
      // between 400 kb/s and 4 Mb/s; a key frame every few seconds so every
      // player can jump anywhere in it.
      const kbps = sourceMs > 0 && sourceBytes > 0 ? Math.round((sourceBytes * 8) / (sourceMs / 1000) / 1000) : 1500;
      const br = Math.min(4000, Math.max(400, kbps));
      args.push('-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-threads', '4',
        '-b:v', br + 'k', '-crf', '12', '-qmin', '4', '-qmax', '48', '-g', '150', '-auto-alt-ref', '0');
    }
  } else args.push('-vn');
  if (probe.audio) {
    if (ext === 'mp4' || ext === 'm4a') args.push('-c:a', 'aac', '-b:a', '128k');
    else args.push('-c:a', 'libopus', '-b:a', '96k');
  } else args.push('-an');
  if (ext === 'mp4' || ext === 'm4a') args.push('-movflags', '+faststart', '-f', 'mp4');
  else if (ext === 'ogg') args.push('-f', 'ogg');
  else args.push('-f', 'webm');
  return args;
}

// The whole ffmpeg command for one plan.
//   - only sound changes (volume, mutes) and no cut, blank or fade: the
//     picture is copied as it is, so the save takes seconds;
//   - anything else: each kept piece is trimmed on the original's clock and
//     the pieces are joined (concat), the picture and sound re-encoded.
function buildEditArgs({ input, output, ext, probe, plan, sourceBytes, sourceMs }) {
  const keep = plan.keep;
  const hasV = !!(probe.video && (ext === 'webm' || ext === 'mp4'));
  const hasA = !!probe.audio;
  if (!hasV && !hasA) throw new EditError(422, 'no_streams', 'This file has no picture or sound to edit.');
  const whole = keep.length === 1 && keep[0][0] === 0 && sourceMs > 0 && keep[0][1] >= sourceMs;
  const soundOnly = whole && !plan.blanks.length && !plan.fadeIn && !plan.fadeOut;
  const audioChain = [];
  if (hasA && plan.mutes.length) audioChain.push("volume=0:enable='" + enableExpr(plan.mutes) + "'");
  if (hasA && plan.volume !== 1) audioChain.push('volume=' + plan.volume.toFixed(2));
  const args = ['-hide_banner', '-nostdin', '-y'];
  // A screen recording can change size part-way (a window resized): keep
  // the first size for the whole video rather than rebuild the filters.
  if (hasV) args.push('-reinit_filter', '0');
  args.push('-i', input);

  if (soundOnly) {
    if (!hasA || !audioChain.length) throw new EditError(422, 'nothing_to_change', 'There is nothing to change in this video.');
    if (hasV) args.push('-map', '0:v:0');
    args.push('-map', '0:a:0', '-af', audioChain.join(','));
    return args.concat(encoderArgs(ext, probe, sourceBytes, sourceMs, true), [output]);
  }

  const n = keep.length;
  const parts = [];
  if (hasV) {
    let v = '[0:v:0]';
    const pre = [];
    if (plan.blanks.length) pre.push("drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill:enable='" + enableExpr(plan.blanks) + "'");
    pre.push(n > 1 ? 'split=' + n + keep.map((_, i) => '[vs' + i + ']').join('') : 'null[vs0]');
    parts.push(v + pre.join(','));
    keep.forEach((k, i) => parts.push('[vs' + i + ']trim=start=' + sec(k[0]) + ':end=' + sec(k[1]) + ',setpts=PTS-STARTPTS[vp' + i + ']'));
  }
  if (hasA) {
    const pre = audioChain.slice();
    pre.push(n > 1 ? 'asplit=' + n + keep.map((_, i) => '[as' + i + ']').join('') : 'anull[as0]');
    parts.push('[0:a:0]' + pre.join(','));
    keep.forEach((k, i) => parts.push('[as' + i + ']atrim=start=' + sec(k[0]) + ':end=' + sec(k[1]) + ',asetpts=PTS-STARTPTS[ap' + i + ']'));
  }
  const ins = keep.map((_, i) => (hasV ? '[vp' + i + ']' : '') + (hasA ? '[ap' + i + ']' : '')).join('');
  parts.push(ins + 'concat=n=' + n + ':v=' + (hasV ? 1 : 0) + ':a=' + (hasA ? 1 : 0) + (hasV ? '[vc]' : '') + (hasA ? '[ac]' : ''));
  const outMs = plan.keptMs;
  if (hasV) {
    const f = [];
    if (plan.fadeIn) f.push('fade=t=in:st=0:d=' + sec(plan.fadeIn));
    if (plan.fadeOut && outMs > plan.fadeOut) f.push('fade=t=out:st=' + sec(outMs - plan.fadeOut) + ':d=' + sec(plan.fadeOut));
    parts.push('[vc]' + (f.length ? f.join(',') : 'null') + '[vo]');
  }
  if (hasA) {
    const f = [];
    if (plan.fadeIn) f.push('afade=t=in:st=0:d=' + sec(plan.fadeIn));
    if (plan.fadeOut && outMs > plan.fadeOut) f.push('afade=t=out:st=' + sec(outMs - plan.fadeOut) + ':d=' + sec(plan.fadeOut));
    parts.push('[ac]' + (f.length ? f.join(',') : 'anull') + '[ao]');
  }
  args.push('-filter_complex', parts.join(';'));
  if (hasV) args.push('-map', '[vo]');
  if (hasA) args.push('-map', '[ao]');
  return args.concat(encoderArgs(ext, probe, sourceBytes, sourceMs, false), [output]);
}

function runFfmpegWithProgress(bin, args, { timeoutMs = FFMPEG_TIMEOUT_MS, onTime = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    let stderr = '';
    let child;
    try { child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] }); }
    catch (e) { reject(e); return; }
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) {} }, timeoutMs);
    child.stderr.on('data', chunk => {
      const text = chunk.toString('utf8');
      stderr += text;
      if (stderr.length > STDERR_KEEP * 2) stderr = stderr.slice(-STDERR_KEEP);
      const t = parseTimes(text);
      if (t > 0) { try { onTime(t); } catch (e) {} }
    });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve({ stderr });
      else {
        const error = new Error('ffmpeg exited with ' + code);
        error.stderr = stderr.slice(-2000);
        reject(error);
      }
    });
  });
}

// The original's length: what the file says, or else how far a copy of it
// runs (MediaRecorder files often say nothing).
async function probeFile(bin, run, file) {
  let probe;
  try { await run(bin, ['-hide_banner', '-nostdin', '-i', file], { timeoutMs: 120000 }); }
  catch (e) { probe = parseProbe(e && e.stderr); }
  if (!probe) probe = { durationMs: 0, video: false, audio: false };
  if (!probe.durationMs) {
    try {
      const out = await run(bin, ['-hide_banner', '-nostdin', '-i', file, '-map', '0', '-c', 'copy', '-f', 'null', '-'], { timeoutMs: 10 * 60 * 1000 });
      probe.durationMs = parseTimes(out && out.stderr);
    } catch (e) { probe.durationMs = parseTimes(e && e.stderr); }
  }
  return probe;
}

/* ---- The AI's question timestamps ---- */

// Marks and summary points moved to the edited clock; those in a cut go.
function remapMarks(original, keep) {
  const out = {};
  if (Array.isArray(original.marks)) {
    out.marks = original.marks.map(m => {
      if (!m || typeof m !== 'object') return null;
      const t = mapTime(Number(m.t), keep);
      return t >= 0 ? Object.assign({}, m, { t: Math.round(t) }) : null;
    }).filter(Boolean);
  }
  if (original.summary && typeof original.summary === 'object') {
    const s = Object.assign({}, original.summary);
    if (Array.isArray(s.points)) {
      s.points = s.points.map(p => {
        if (!p || typeof p !== 'object') return null;
        const t = mapTime(Number(p.t), keep);
        return t >= 0 ? Object.assign({}, p, { t: Math.round(t) }) : null;
      }).filter(Boolean);
    }
    out.summary = s;
  }
  return out;
}

/* ---- The service ---- */

function createLessonEditService({ identify, bucket, db, FieldValue, report = () => {}, makeToken = () => crypto.randomUUID(),
  ffmpeg = resolveFfmpeg, run = runFfmpegWithProgress, tmpRoot = () => os.tmpdir(), now = () => Date.now() }) {
  const editsRef = base => db.collection(EDITS).doc(base);

  // One render at a time per video. A second Save while one runs is refused
  // rather than raced.
  async function claim(base, fields) {
    const ref = editsRef(base);
    return db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      const d = snap.exists ? snap.data() : {};
      const t = now();
      if (d.state === 'working' && t - Number(d.startedAt || 0) < WORKING_STALE_MS) {
        throw new EditError(409, 'busy', 'This video is still being saved. Wait for it to finish.');
      }
      tx.set(ref, Object.assign({ state: 'working', startedAt: t, pct: 0, error: FieldValue.delete() }, fields), { merge: true });
      return d;
    });
  }
  async function progress(base, fields) {
    try { await editsRef(base).set(fields, { merge: true }); } catch (e) { report('lesson_edit_progress_failed', e); }
  }

  async function sourceFile(request) {
    const src = parseLessonUrl(request.url, bucket.name);
    if (!src) throw new EditError(400, 'not_editable', 'Only lesson videos saved by Ans Key can be edited here.');
    const file = bucket.file(src.name);
    const [exists] = await file.exists();
    if (!exists) throw new EditError(404, 'not_found', 'This video is no longer in the cloud.');
    const [meta] = await file.getMetadata();
    const tokens = tokensOf(meta);
    if (!src.token || tokens.indexOf(src.token) < 0) throw new EditError(404, 'not_found', 'This video link is out of date. Reload the page.');
    return { src, file, meta };
  }

  // The untouched recording. While the lesson file carries no edit it IS
  // the original, so it is (re)copied: that also covers a file Ans Key made
  // again since (a split class joined anew). Once the file holds an edit,
  // the copy is never written, and every render starts from it.
  async function ensureBackup(src, file, meta) {
    const bak = bucket.file(backupName(src.base, src.ext));
    const edited = !!(meta.metadata && meta.metadata.lessonEditedAt);
    if (!edited) {
      await file.copy(bak);
      return bak;
    }
    const [has] = await bak.exists();
    if (!has) throw new EditError(409, 'original_missing', 'The original of this video could not be found, so it was not changed.');
    return bak;
  }

  async function writeDocs(request, fields, remove) {
    const done = [];
    for (const id of request.docs) {
      const ref = db.collection(WORKSHEETS).doc(id);
      const snap = await ref.get();
      if (!snap.exists) continue;
      const update = {};
      request.recs.forEach(rec => { update['recordingEdits.' + rec] = remove ? FieldValue.delete() : fields; });
      if (!request.recs.length) continue;
      await ref.update(update);
      done.push(id);
    }
    return done;
  }

  async function moveMarks(request, editDoc, keep, restore) {
    const originals = Object.assign({}, (editDoc && editDoc.marksOriginal) || {});
    const changed = [];
    for (const rec of request.recs) {
      const ref = db.collection(MARKS).doc(rec);
      const snap = await ref.get();
      if (!snap.exists && !originals[rec]) continue;
      const cur = snap.exists ? snap.data() : {};
      if (!originals[rec]) {
        if (restore) continue;
        originals[rec] = { marks: Array.isArray(cur.marks) ? cur.marks : null, summary: cur.summary && typeof cur.summary === 'object' ? cur.summary : null };
      }
      const o = originals[rec];
      const update = restore
        ? { marks: o.marks || FieldValue.delete(), summary: o.summary || FieldValue.delete(), editedClock: FieldValue.delete() }
        : Object.assign(remapMarks({ marks: o.marks, summary: o.summary }, keep), { editedClock: now() });
      if (!restore && !o.marks) delete update.marks;
      if (!restore && !o.summary) delete update.summary;
      await ref.set(update, { merge: true });
      changed.push(rec);
    }
    return { originals, changed };
  }

  async function edit(request, who) {
    const { src, file, meta } = await sourceFile(request);
    if (Number(meta.size) > MAX_SOURCE_BYTES) throw new EditError(413, 'too_large', 'This video is too large to edit here.');
    const before = await claim(src.base, { op: 'edit', by: who.uid, path: src.name, ext: src.ext });
    const dir = await fsp.mkdtemp(path.join(tmpRoot(), 'ansKey-edit-'));
    try {
      const bak = await ensureBackup(src, file, meta);
      const [bakMeta] = await bak.getMetadata();
      const input = path.join(dir, 'original.' + src.ext);
      const output = path.join(dir, 'edited.' + src.ext);
      await progress(src.base, { stage: 'download', backupPath: bak.name,
        backupUrl: downloadUrl(bucket.name, bak.name, tokensOf(bakMeta)[0] || tokensOf(meta)[0] || '') });
      await bak.download({ destination: input });
      const bin = ffmpeg();
      const probe = await probeFile(bin, run, input);
      if (!probe.durationMs) throw new EditError(422, 'unreadable', 'The length of this video could not be read, so it was not changed.');
      const plan = normalizePlan(request.plan, probe.durationMs);
      if (isEmptyPlan(plan)) return await restoreWith(request, src, file, bak, before, probe.durationMs, true);
      const sourceBytes = Number(bakMeta.size) || 0;
      const args = buildEditArgs({ input, output, ext: src.ext, probe, plan, sourceBytes, sourceMs: probe.durationMs });
      let lastSent = 0;
      await progress(src.base, { stage: 'render', pct: 0, originalMs: probe.durationMs, targetMs: plan.keptMs });
      try {
        await run(bin, args, {
          onTime: t => {
            const at = now();
            if (at - lastSent < PROGRESS_EVERY_MS) return;
            lastSent = at;
            progress(src.base, { pct: Math.min(99, Math.round((t / Math.max(1, plan.keptMs)) * 100)) });
          }
        });
      } catch (error) {
        report('lesson_edit_ffmpeg_failed', error);
        throw new EditError(422, 'render_failed', 'The edited video could not be made. The lesson is unchanged.');
      }
      await fsp.rm(input, { force: true });
      const stat = await fsp.stat(output).catch(() => null);
      if (!stat || stat.size < 1024) throw new EditError(422, 'render_failed', 'The edited video came out empty. The lesson is unchanged.');
      const outProbe = await probeFile(bin, run, output);
      const outMs = outProbe.durationMs || plan.keptMs;
      if (outProbe.durationMs && Math.abs(outProbe.durationMs - plan.keptMs) > Math.max(5000, plan.keptMs * 0.05)) {
        report('lesson_edit_length_mismatch', new Error(outProbe.durationMs + ' vs ' + plan.keptMs));
        throw new EditError(422, 'render_failed', 'The edited video did not come out the right length. The lesson is unchanged.');
      }
      await progress(src.base, { stage: 'upload', pct: 99 });
      // Over the lesson itself, with ITS token: every existing link plays it.
      const custom = Object.assign({}, meta.metadata || {}, {
        durationMs: String(outMs), lessonEditedAt: String(now()), lessonOriginal: bak.name
      });
      await bucket.upload(output, {
        destination: src.name, resumable: true, validation: 'crc32c',
        preconditionOpts: { ifGenerationMatch: meta.generation },
        metadata: { contentType: meta.contentType || CONTENT_TYPES[src.ext], cacheControl: 'no-cache', metadata: custom }
      });
      const at = now();
      const marks = await moveMarks(request, before, plan.keep, false).catch(e => { report('lesson_edit_marks_failed', e); return null; });
      const docs = await writeDocs(request, { at, by: who.uid, durationMs: outMs, originalMs: probe.durationMs, key: src.base,
        cuts: plan.cuts.length, mutes: plan.mutes.length, blanks: plan.blanks.length }, false).catch(e => { report('lesson_edit_docs_failed', e); return []; });
      const history = (Array.isArray(before.history) ? before.history : []).concat([{ at, op: 'edit', durationMs: outMs }]).slice(-HISTORY_KEEP);
      const doc = {
        state: 'done', stage: FieldValue.delete(), pct: 100, op: 'edit', at, by: who.uid, path: src.name, ext: src.ext,
        plan: planForStore(plan), durationMs: outMs, originalMs: probe.durationMs, bytes: stat.size,
        docs: Array.from(new Set((before.docs || []).concat(docs))), recs: Array.from(new Set((before.recs || []).concat(request.recs))),
        history
      };
      if (marks) doc.marksOriginal = marks.originals;
      await editsRef(src.base).set(doc, { merge: true });
      return { ok: true, op: 'edit', durationMs: outMs, originalMs: probe.durationMs, plan: storedPlan(plan), docs, recs: request.recs };
    } catch (error) {
      await progress(src.base, { state: 'failed', stage: FieldValue.delete(), error: String((error && error.message) || 'failed').slice(0, 200), failedAt: now() });
      throw error;
    } finally {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => report('lesson_edit_cleanup_failed'));
    }
  }

  async function restoreWith(request, src, file, bak, before, originalMs, claimed) {
    const [meta] = await file.getMetadata();
    const [bakMeta] = await bak.getMetadata();
    if (claimed !== true) await progress(src.base, { stage: 'restore' });
    // The original, back under the lesson's name with the lesson's token.
    await bak.copy(file, { preconditionOpts: { ifGenerationMatch: meta.generation } });
    const custom = Object.assign({}, bakMeta.metadata || {}, {
      firebaseStorageDownloadTokens: (meta.metadata && meta.metadata.firebaseStorageDownloadTokens) || (bakMeta.metadata || {}).firebaseStorageDownloadTokens,
      lessonEditedAt: null, lessonOriginal: null
    });
    await file.setMetadata({ cacheControl: 'no-cache', metadata: custom });
    const at = now();
    const merged = Object.assign({}, request, { recs: Array.from(new Set((before.recs || []).concat(request.recs))).slice(0, MAX_RECS * 2),
      docs: Array.from(new Set((before.docs || []).concat(request.docs))).slice(0, MAX_DOCS * 2) });
    await moveMarks(merged, before, null, true).catch(e => report('lesson_edit_marks_failed', e));
    await writeDocs(merged, null, true).catch(e => report('lesson_edit_docs_failed', e));
    const history = (Array.isArray(before.history) ? before.history : []).concat([{ at, op: 'restore' }]).slice(-HISTORY_KEEP);
    await editsRef(src.base).set({
      state: 'restored', stage: FieldValue.delete(), pct: 100, op: 'restore', at, plan: null,
      durationMs: Number(originalMs) || Number((bakMeta.metadata || {}).durationMs) || 0, marksOriginal: FieldValue.delete(), history
    }, { merge: true });
    return { ok: true, op: 'restore', durationMs: Number(originalMs) || 0 };
  }

  async function restore(request, who) {
    const { src, file } = await sourceFile(request);
    const bak = bucket.file(backupName(src.base, src.ext));
    const [has] = await bak.exists();
    if (!has) throw new EditError(404, 'no_original', 'This video has not been edited, so there is nothing to restore.');
    const before = await claim(src.base, { op: 'restore', by: who.uid, path: src.name, ext: src.ext });
    try {
      return await restoreWith(request, src, file, bak, before, Number(before.originalMs) || 0, false);
    } catch (error) {
      await progress(src.base, { state: 'failed', stage: FieldValue.delete(), error: String((error && error.message) || 'failed').slice(0, 200), failedAt: now() });
      throw error;
    }
  }

  async function handler(req, res) {
    res.set('Cache-Control', 'no-store'); res.set('Vary', 'Origin');
    const origin = req.get('origin');
    if (!allowedEditOrigin(origin)) return res.status(403).json({ error: { code: 'origin_not_allowed', message: 'Edit videos from Polymath Online.' } });
    res.set('Access-Control-Allow-Origin', origin); res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Firebase-AppCheck');
    res.set('Access-Control-Max-Age', '7200');
    if (req.method === 'OPTIONS') return res.status(204).send('');
    if (req.method !== 'POST') return res.status(405).json({ error: { code: 'method_not_allowed', message: 'Use POST to edit a video.' } });
    try {
      if (!/^application\/json(?:;|$)/i.test(req.get('content-type') || '')) throw new EditError(415, 'invalid_request', 'Send the request as JSON.');
      if ((req.rawBody?.length || 0) > 64000) throw new EditError(413, 'invalid_request', 'That request is too large.');
      const request = validateEditRequest(req.body);
      let who;
      try { who = await identify(req); }
      catch (error) {
        if (error && Number.isInteger(error.status) && error.code) throw new EditError(error.status, error.code, error.message);
        throw error;
      }
      const result = request.type === 'restore' ? await restore(request, who) : await edit(request, who);
      return res.status(200).json(result);
    } catch (error) {
      if (error instanceof EditError) return res.status(error.status).json({ error: { code: error.code, message: error.message } });
      report('lesson_edit_failed', error);
      return res.status(503).json({ error: { code: 'edit_unavailable', message: 'The video could not be saved just now. The lesson is unchanged.' } });
    }
  }
  return { handler, edit, restore };
}

module.exports = {
  EditError, LESSON_NAME_RE, EDIT_DIR, EDITS, MIN_KEEP_MS, MAX_RANGES,
  allowedEditOrigin, parseLessonUrl, backupName, tokensOf, cleanRanges, keepRanges, keptMs, mapTime,
  normalizePlan, isEmptyPlan, storedPlan, planForStore, validateEditRequest, parseProbe, parseTimes, enableExpr,
  encoderArgs, buildEditArgs, runFfmpegWithProgress, probeFile, remapMarks, createLessonEditService
};
