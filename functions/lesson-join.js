'use strict';

// 🧩 One lesson, one video: split live class recordings joined (v1.265.0).
//
// Zhi Kai, 19 Dec 2026: "today's P5 Science recording split into two because
// the internet connection was bad. The parts are 59:24 and 49:58 … The system
// should be smart enough to combine split recordings and post them as one" and
// "make sure this applies automatically to all future split lesson recordings
// too … Keep the existing approval workflow."
//
// A live class recording is ONE MediaRecorder stream, uploaded in pieces and
// joined by ansKeyLessonCompose with Cloud Storage's byte compose. When the
// connection drops mid-lesson the recorder starts a NEW stream, so the lesson
// ends up as two (or more) separate files, each with its own header and its
// own clock starting at 0:00. Bytes of two such files cannot simply be glued
// (the second header and the restarting clock break playback), so this service
// REMUXES them: ffmpeg's concat demuxer reads the parts in order and writes one
// file whose clock runs on through every part, with the length in its head and
// a seek index (Cues), without re-encoding a single frame (`-c copy`). An hour
// of class video is joined in a few seconds; the slow part is the download.
//
// Ans Key (index.html, `🧩 Split recordings — glue`, and the pure rules in
// live-class-filing.js) decides WHICH recordings belong together and what the
// joined video's release is; this service only ever joins the recordings it is
// named, and only ever names files it builds itself from validated ids, under
// the live class's own `lesson-liveclass-` prefix. It is the teacher's alone,
// exactly like ansKeyLessonCompose (the same identity check is passed in).
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { allowedOrigin } = require('./live-service');
const { finalName, downloadUrl } = require('./lesson-compose');

// Only live class recordings are ever joined (the recorder's "worksheet").
const DOC_ID = 'liveclass';
const PART_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
// The joined video's id: 'j' + the first part's id + the number of parts,
// built by live-class-filing.js `joinId`. Never the id of a recording.
const JOIN_ID_RE = /^j[A-Za-z0-9_-]{1,63}$/;
const EXTENSIONS = { webm: 'video/webm', mp4: 'video/mp4' };
const CONTENT_TYPE_RE = /^video\/(?:webm|mp4)(?:;[ -~]{0,120})?$/i;
const MIN_PARTS = 2;
const MAX_PARTS = 8;
// Each part is at most the recorder's ceiling (1.5 GB); a lesson that split
// into parts adding up to more than this is refused rather than risk running
// the instance out of memory (/tmp is memory on Cloud Run).
const MAX_TOTAL_BYTES = 4 * 1024 * 1024 * 1024;
// A remux copies every byte: the result is the parts' bytes give or take the
// container (headers, cluster boundaries, the new seek index). Far outside
// that, something went wrong and nothing is published.
const SIZE_SLACK_LOW = 0.9;
const SIZE_SLACK_HIGH = 1.1;
const FFMPEG_TIMEOUT_MS = 20 * 60 * 1000;
const STDERR_KEEP = 64 * 1024;

class JoinError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

function validateJoinRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new JoinError(400, 'invalid_request', 'Send the recordings to join.');
  if (body.type !== 'join') throw new JoinError(400, 'invalid_request', 'Choose a valid recording action.');
  const id = String(body.id || '');
  const ext = String(body.ext || '').toLowerCase();
  const contentType = String(body.contentType || EXTENSIONS[ext] || '');
  if (!JOIN_ID_RE.test(id)) throw new JoinError(400, 'invalid_request', 'That joined video id is not valid.');
  if (!EXTENSIONS[ext]) throw new JoinError(400, 'invalid_request', 'That kind of recording cannot be joined.');
  if (!CONTENT_TYPE_RE.test(contentType) || contentType.toLowerCase().indexOf(ext === 'mp4' ? 'video/mp4' : 'video/webm') !== 0) {
    throw new JoinError(400, 'invalid_request', 'That recording type is not valid.');
  }
  const raw = Array.isArray(body.parts) ? body.parts : null;
  if (!raw || raw.length < MIN_PARTS || raw.length > MAX_PARTS) throw new JoinError(400, 'invalid_request', 'Join two to eight recordings.');
  const parts = raw.map(p => String(p || ''));
  if (parts.some(p => !PART_ID_RE.test(p) || JOIN_ID_RE.test(p))) throw new JoinError(400, 'invalid_request', 'A recording id is not valid.');
  if (new Set(parts).size !== parts.length) throw new JoinError(400, 'invalid_request', 'A recording is named twice.');
  return { id, ext, contentType, parts };
}

// The files the request names, built here and nowhere else.
function partNames(request) {
  return request.parts.map(p => finalName(DOC_ID, p, request.ext));
}
function joinedName(request) {
  return finalName(DOC_ID, request.id, request.ext);
}
// Written on the joined file so a retry (another device, a closed tab) is
// answered with the file already made from exactly these parts.
function joinedFromKey(request) {
  return request.parts.join(',');
}

// The concat demuxer's list: one `file '…'` line per part, in order. The
// names are our own temp paths (no quote can appear), quoted all the same.
function concatList(files) {
  return files.map(f => "file '" + String(f).replace(/'/g, "'\\''") + "'").join('\n') + '\n';
}

function ffmpegArgs(listPath, outPath, ext) {
  const args = ['-hide_banner', '-nostdin', '-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-map', '0', '-c', 'copy'];
  if (ext === 'mp4') args.push('-movflags', '+faststart');
  args.push('-f', ext === 'mp4' ? 'mp4' : 'webm', outPath);
  return args;
}

// The length ffmpeg reached: the last `time=HH:MM:SS.cc` of its progress.
function parseFfmpegTime(stderr) {
  const re = /time=\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g;
  let m, last = null;
  while ((m = re.exec(String(stderr || '')))) last = m;
  if (!last) return 0;
  const ms = Math.round(((Number(last[1]) * 60 + Number(last[2])) * 60 + Number(last[3])) * 1000);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

// ffmpeg itself: the binary shipped with the function (@ffmpeg-installer),
// made runnable in /tmp when the install skipped its chmod; the system one
// otherwise.
let ffmpegResolved = null;
function resolveFfmpeg() {
  if (ffmpegResolved) return ffmpegResolved;
  let bin = '';
  try { bin = require('@ffmpeg-installer/ffmpeg').path; } catch (e) { bin = ''; }
  if (bin && fs.existsSync(bin)) {
    try { fs.accessSync(bin, fs.constants.X_OK); ffmpegResolved = bin; return bin; }
    catch (e) {
      const copy = path.join(os.tmpdir(), 'ansKey-ffmpeg');
      try {
        if (!fs.existsSync(copy)) fs.copyFileSync(bin, copy);
        fs.chmodSync(copy, 0o755);
        ffmpegResolved = copy;
        return copy;
      } catch (e2) { /* fall through to the system's */ }
    }
  }
  ffmpegResolved = 'ffmpeg';
  return ffmpegResolved;
}

function runFfmpeg(bin, args, { timeoutMs = FFMPEG_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    let stderr = '';
    let child;
    try { child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] }); }
    catch (e) { reject(e); return; }
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) {} }, timeoutMs);
    child.stderr.on('data', chunk => {
      stderr += chunk.toString('utf8');
      if (stderr.length > STDERR_KEEP * 2) stderr = stderr.slice(-STDERR_KEEP);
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

function tokenOf(metadata) {
  const raw = metadata && metadata.metadata && metadata.metadata.firebaseStorageDownloadTokens;
  return raw ? String(raw).split(',')[0].trim() : '';
}

function createLessonJoinService({ identify, bucket, report = () => {}, makeToken = () => crypto.randomUUID(),
  ffmpeg = resolveFfmpeg, run = runFfmpeg, tmpRoot = () => os.tmpdir() }) {
  // A retry of a join that already went through: the joined file is there,
  // made from exactly these parts. Answer with it.
  async function existing(request) {
    const dest = bucket.file(joinedName(request));
    const [exists] = await dest.exists();
    if (!exists) return null;
    const [meta] = await dest.getMetadata();
    const from = meta && meta.metadata && meta.metadata.joinedFrom;
    if (String(from || '') !== joinedFromKey(request)) return null;
    let token = tokenOf(meta);
    if (!token) { token = makeToken(); await dest.setMetadata({ metadata: { firebaseStorageDownloadTokens: token } }); }
    return {
      path: joinedName(request), url: downloadUrl(bucket.name, joinedName(request), token),
      bytes: Number(meta.size) || 0, durationMs: Number(meta.metadata && meta.metadata.durationMs) || 0, reused: true
    };
  }

  async function join(request) {
    const done = await existing(request);
    if (done) return done;
    const names = partNames(request);
    const sizes = await Promise.all(names.map(async name => {
      const file = bucket.file(name);
      const [exists] = await file.exists();
      if (!exists) return null;
      const [meta] = await file.getMetadata();
      return Number(meta.size);
    }));
    const missing = sizes.findIndex(size => size === null);
    if (missing !== -1) throw new JoinError(409, 'part_missing', 'Part ' + (missing + 1) + ' of this lesson is not in the cloud yet.');
    const total = sizes.reduce((a, b) => a + b, 0);
    if (!(total > 0) || total > MAX_TOTAL_BYTES) throw new JoinError(413, 'too_large', 'These recordings are too large to join.');

    const dir = await fsp.mkdtemp(path.join(tmpRoot(), 'ansKey-join-'));
    try {
      const files = names.map((_, i) => path.join(dir, 'part' + i + '.' + request.ext));
      // One at a time: each download is already as fast as the network.
      for (let i = 0; i < names.length; i++) await bucket.file(names[i]).download({ destination: files[i] });
      const listPath = path.join(dir, 'parts.txt');
      const outPath = path.join(dir, 'joined.' + request.ext);
      await fsp.writeFile(listPath, concatList(files));
      let out;
      try { out = await run(ffmpeg(), ffmpegArgs(listPath, outPath, request.ext)); }
      catch (error) {
        report('lesson_join_ffmpeg_failed', error);
        throw new JoinError(422, 'join_failed', 'These recordings could not be joined into one video.');
      }
      // The parts are on disk no longer than needed: /tmp is memory.
      await Promise.all(files.map(f => fsp.rm(f, { force: true })));
      const stat = await fsp.stat(outPath).catch(() => null);
      const bytes = stat ? stat.size : 0;
      if (!(bytes >= total * SIZE_SLACK_LOW && bytes <= total * SIZE_SLACK_HIGH)) {
        report('lesson_join_size_mismatch', new Error(bytes + ' of ' + total));
        throw new JoinError(422, 'join_failed', 'The joined video did not come out whole. The separate parts are kept.');
      }
      const durationMs = parseFfmpegTime(out && out.stderr);
      const token = makeToken();
      const destination = joinedName(request);
      await bucket.upload(outPath, {
        destination, resumable: true, validation: 'crc32c',
        metadata: {
          contentType: request.contentType, cacheControl: 'private,max-age=3600',
          metadata: { firebaseStorageDownloadTokens: token, joinedFrom: joinedFromKey(request), durationMs: String(durationMs) }
        }
      });
      // The parts stay where they are: the teacher's Recordings list still
      // shows them, and a join can always be made again from them.
      return { path: destination, url: downloadUrl(bucket.name, destination, token), bytes, durationMs };
    } finally {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => report('lesson_join_cleanup_failed'));
    }
  }

  async function handler(req, res) {
    res.set('Cache-Control', 'no-store'); res.set('Vary', 'Origin');
    const origin = req.get('origin');
    if (!allowedOrigin(origin)) return res.status(403).json({ error: { code: 'origin_not_allowed', message: 'Join recordings from Ans Key.' } });
    res.set('Access-Control-Allow-Origin', origin); res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Firebase-AppCheck');
    res.set('Access-Control-Max-Age', '7200');
    if (req.method === 'OPTIONS') return res.status(204).send('');
    if (req.method !== 'POST') return res.status(405).json({ error: { code: 'method_not_allowed', message: 'Use POST to join recordings.' } });
    try {
      if (!/^application\/json(?:;|$)/i.test(req.get('content-type') || '')) throw new JoinError(415, 'invalid_request', 'Send the request as JSON.');
      if ((req.rawBody?.length || 0) > 4000) throw new JoinError(413, 'invalid_request', 'That request is too large.');
      const request = validateJoinRequest(req.body);
      try { await identify(req); }
      catch (error) {
        if (error && Number.isInteger(error.status) && error.code) throw new JoinError(error.status, error.code, error.message);
        throw error;
      }
      const result = await join(request);
      return res.status(200).json(result);
    } catch (error) {
      if (error instanceof JoinError) return res.status(error.status).json({ error: { code: error.code, message: error.message } });
      report('lesson_join_failed', error);
      return res.status(503).json({ error: { code: 'join_unavailable', message: 'The recordings could not be joined just now. They stay as separate parts; Ans Key tries again later.' } });
    }
  }
  return { handler, join, existing };
}

module.exports = {
  JoinError, DOC_ID, JOIN_ID_RE, MIN_PARTS, MAX_PARTS, MAX_TOTAL_BYTES,
  validateJoinRequest, partNames, joinedName, joinedFromKey, concatList, ffmpegArgs, parseFfmpegTime,
  resolveFfmpeg, runFfmpeg, createLessonJoinService
};
