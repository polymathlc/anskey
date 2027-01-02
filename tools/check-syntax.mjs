import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)];
if (!scripts.length) throw new Error('No inline application scripts found');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'anskey-syntax-'));
try {
  for (const [i, script] of scripts.entries()) {
    const file = path.join(temporary, `script-${i}.${script[1].includes('module') ? 'mjs' : 'js'}`);
    fs.writeFileSync(file, script[2]);
    execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  }
  for (const name of ['bar-models.js', 'model-studio.js', 'battle-bosses.js', 'battle-core.js', 'battle-adventure.js', 'battle-store.js', 'classroom-battle.js', 'battle-content.js', 'hero-api.js', 'hero-items.js', 'hero-avatar.js', 'hero-studio.js', 'hero-skill-tree.js', 'battle-animation.js', 'quick-battle.js', 'student-heroes.js', 'mission-content.js', 'mission-machine.js', 'battle-display.js', 'pixel-wheel.js', 'lesson-guests.js', 'shape-snap.js', 'consult-alert.js', 'consult-answer.js', 'concept-tags.js', 'teacher-voice.js', 'gap-view.js', 'live-book.js', 'lo-marks.js', 'lo-practice.js', 'lo-view.js', 'live-cams.js', 'question-apps.js', 'sec1.js', 'question-bank.js', 'living-question.js', 'living-apps.js', 'video-playlist.js', 'lesson-summary.js', 'answer-key-online.js', 'live-class-filing.js', 'worksheet-done.js', 'class-summary.js', 'receipts.js', 'file-actions.js', 'class-separate.js', 'worksheet-focus.js', 'living-library.js', 'lesson-splash.js', 'rune-door.js', 'command-search.js', 'record-nudge.js', 'qr-reader.js', 'guest-signin.js', 'account-email.js', 'functions/account-email.js', 'live-class-record.js', 'live-class.js', 'web-share.js', 'functions/live-class.js', 'vendor/qrcode-generator.js', 'vendor/jsQR.js']) {
    execFileSync(process.execPath, ['--check', fileURLToPath(new URL('../' + name, import.meta.url))], { stdio: 'inherit' });
  }
  execFileSync(process.execPath, ['--check', fileURLToPath(new URL('../compact-wheel.js', import.meta.url))], { stdio: 'inherit' });
  execFileSync(process.execPath, ['--check', fileURLToPath(new URL('../quest-stage.js', import.meta.url))], { stdio: 'inherit' });
  console.log(`${scripts.length} inline scripts passed syntax checks.`);
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
