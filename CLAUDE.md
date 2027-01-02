# CLAUDE.md

## 🚫 Sec 1 questions are not offered (v1.274.0, 2 Jan 2027)

- Zhi Kai: "For the /trainer, do not show [Sec 1] questions. And in CER and Tutor, whatever app that involves [Sec 1] question, do not show [Sec 1] questions anymore. Hide them."
- **`sec1.js`** (`window.Sec1`) is byte for byte polymathlc/cer `trainer-function/functions/sec1.cjs`; change it there first. `question-bank.js` `load()` asks it about every bank question, with the owner's own topics (`settings/topics.custom`), because most questions carry no level and the topic says it.
- **Hidden, never deleted**: a Sec 1 question already on a worksheet is a copy on that page, so it still shows, marks and prints. His Sec 1 worksheets in the library and the Sec 1 level on a worksheet are his teaching files and are unchanged.
- **Bring Sec 1 back**: `HIDDEN = false` in `sec1.js` (here and in cer, tutor).
- Run `node --test tools/question-bank-tests.mjs`.

## 🧠 Newest models: GPT-6.3 Astra and Gemini 4 Neon (v1.272.0, 2 Jan 2027)

**Since v1.273.0 ChatGPT is GPT-6.1 Sol again** (value test, 2 Jan 2027: same marks as GPT-6.3 Astra at about a quarter of the price); what is written here about Astra as the default is older. Marking asks at `low`.


- Zhi Kai: "update all chatgpt models to astra 6.3 except decision and image models. gemini update to latest neon models. auto push and merge" and "edit in a way that all student facing aspects are unchanged".
- **ChatGPT is `gpt-6.3-astra`** (`OPENAI_DEFAULT_MODEL`, one lift per device `astra-6.3`). ✒️ Fix grammar uses it too; there is no light model. The gpt-4 models stop on 14 Jan 2027, so they are gone from the list and a saved one is moved even when picked by hand (`OPENAI_RETIRED_MODELS`).
- **Gemini is `gemini-4-neon`** with room to think (`AI_THINK_ROOM`), chosen per call by `geminiModelFor(level)`. **A device with no key (every student's) keeps `gemini-3.8-flash` for short asks**, because Gemini leads there and Neon took about 6 s to start a short answer against about 2. Time it again before changing that.
- **Left alone:** decisions (`functions/decisions-wire.js`, `functions/jev-provider.js`, `gpt-6-luna`), pictures, live voice and transcription. OpenAI stops `whisper-1` and `gpt-4o-transcribe` on 26 Feb 2027 (`LESSON_CAPTION_MODEL`, `LIVE_TALK_MODELS`): those need a new transcription model before then.

## 🎨 premium-ui.css: the calm look, last in the page (v1.271.0, 22 Dec 2026)

- Zhi Kai: "look though all the apps on polymathlc.com.sg/student and improve UI, make everything sleek and minimalist but premium … auto push and merge"
- **One file, loaded after every other stylesheet**: colour, line and shadow ONLY, screen only. It never changes the size or place of a toolbar button, the worksheet or the live class. The one exception is the phone header (≤ 560 px): the app's name is hidden so the page no longer runs off the side.
- One accent (clay `#A64B12`), white surfaces, thin lines, nothing lifts on hover. The live class keeps its own blue.
- The toolbar rule is written with `:where(...)` so it stays WEAKER than each coloured button's own class: Share, Share worksheet, Save and the tool tints keep their colours. Make it a normal selector and they all turn white.
- A new window or panel needs no rule here if it uses the `:root` tokens. Words in the student guide say "the bar at the top", never its colour.
- Run `node tools/student-guide-check.mjs`, `node tools/live-focus-check.mjs`, `node tools/live-class-window-check.mjs` and `node tools/command-search-check.mjs` after touching it.

## 👨‍👩‍👧 One parent login, several children (v1.269.0, 21 Dec 2026)

- Zhi Kai, after Wen Qi (one account, Louis and Miya) could only see Louis's class: "Yeah build. Auto push and merge" (a child switcher across the student apps).
- `family-child.js` (`window.PolymathFamilyChild`) is byte for byte polymathlc/cer `student/family-child.js`; change both together (`tools/family-child-tests.mjs` compares them when cer is checked out beside). It lists an APPROVED `studentAccess` record's named children (key from the name, `label`, `mark`, level, subjects); a family is 2+.
- **Glue** (`👨‍👩‍👧 One login, several children — glue`, beside 🎓 Level from /student): `famChildKey` (localStorage `polymath.child.v1.<uid>`, or `?child=` from the My Polymath tile, taken once the record arrives and removed from the address), `familyChildren()` (never the teacher, a handed-over device, an anonymous or guest account), `familyPickedChild()` (the local pick, else the row's `familyChildAt` + name from another device), `familyShownChild()`, `familyPick(key)`, `familyNamePatch(child)`.
- **Rule**: `PolymathLevelSync.pick(record, profile, child)` → that child's own level and subject (`child: true`); with no pick everything is exactly as before (same-level siblings merge to both, profile window switches levels). A pick also writes `name`, `familyNames` (every child's last name, so "Louis Tan Jun Wei" comes back) and `familyChildAt` on `studentProfiles/{uid}`; the profile window is then locked and says to switch with the names. cer's `ansKeyProfilePatch` respects `familyChildAt` too.
- **Header**: `.authFamily` (compact `switcherHtml`, initials only under 720 px). **Live class**: "Who are you?" shows **Joining for** chips (`familyKids()`, env `familyChildren` / `familyChild` / `pickChild`); a tap fills the name box with the child's name (then matched to the class list as typed) and switches Ans Key to that child. The server still reads the profile name (`accountOf`).
- Progress, heroes and marks stay keyed by the account uid: shared between the children.
- Run `node --test tools/family-child-tests.mjs tools/level-sync-tests.mjs` and `node tools/level-sync-check.mjs` (step 7).

## ✂️ ansKeyLessonEdit: Polymath Online's video editor saves here (functions only, 19 Dec 2026)

- Zhi Kai: "In the Polymath Online interface … add a built-in editor under Video Recording so I can edit recordings … Once I click Save, automatically update the edited recording for all students." The editor is in polymathlc/cer `online/video-editor.js`; this repo only holds the server, `functions/lesson-edit.js` (`createLessonEditService`, exported as `ansKeyLessonEdit`: 16GiB, 4 CPU, 3600 s, max 2 instances, concurrency 1).
- **Replaces the lesson file itself**: every student link (videos.html playlist, the worksheet's video pill, the answer key QR code, /online's watch page) plays the same Storage object, so the edit is rendered with ffmpeg and uploaded OVER `pdf-annotator/lesson-….<ext>` keeping its `firebaseStorageDownloadTokens` and other custom metadata (`joinedFrom` survives, so a retried join returns the edited file), `cacheControl: no-cache`, `ifGenerationMatch`. No annotation or playlist changes. `lessonEditedAt` / `lessonOriginal` / `durationMs` are set on the file.
- **The original** is copied to `pdf-annotator/lesson-edits/<name>.original.<ext>` (`backupName`) whenever the lesson file carries no `lessonEditedAt` (so a file Ans Key made again becomes the new original) and is never written while the file holds an edit; EVERY render starts from it, and `restore` copies it back (token kept). A file marked edited with no original is refused (`original_missing`).
- **Plan** (ms, original clock): `cuts`, `mutes`, `blanks`, `volume` 0.1–4, `fadeIn`/`fadeOut` ≤ 5 s (`normalizePlan`; at least 1 s must stay). `buildEditArgs`: sound-only edits copy the picture (`-c:v copy`, seconds); otherwise trim/atrim each kept piece + concat, drawbox for blanks, fades on the edited clock, the same container and codec family (webm → libvpx realtime + opus, mp4 → libx264 + aac, m4a/ogg audio only). An empty plan is a restore.
- **Also written**: `onlineVideoEdits/{lesson-…}` (state working/done/failed/restored, stage, pct every 4 s, plan as `{s,e}`, `backupUrl`, `marksOriginal`, history); `onlineVideoMarks/{rec}` marks and summary points moved to the edited clock (cut ones dropped) from the kept originals; `pdfAnnotator/{ws}.recordingEdits.<rec>` (only on existing docs, via `update`). Teacher only (`lessonCompose.identify`); origins polymathlc.com.sg, www, polymathlc.github.io, localhost.
- Run `npm --prefix functions test` (`test/lesson-edit.test.js` runs the real ffmpeg on a real WebM: cut, mute, re-edit from the original, restore, refusals). Needs the functions deploy (deploy-functions.yml on push to main).

## 📸 Quick ask: screenshot a question and ask the class in one press (v1.268.0, 19 Dec 2026)

- Zhi Kai: "add a screenshot shortcut on the worksheet screen under Hide toolbar. When the teacher clicks it, let them select the question area, then use the last-used Ask settings to ask the students directly without repeating the setup … Handle cancel, empty selections, no active class, failures and double-clicks safely."
- **It is a PRESS of ✨ AI send, never a second ask path.** `quickAsk()` (instance, live-class.js) → `aiSendStart({quick: true})`, which already reads `S.prefs.aiSendType` / `aiSendNote` / `aiSendShot` / `aiReview` and `S.compose.to/pick` at the press. With `quick`, an empty crop says `QUICK_ASK_WORDS.cancelled` and errors start "📸 Ask:". Pure: `QUICK_ASK_WORDS`, `quickAskWhy(ctx)` (not-teacher → busy → no-class → unready), `quickAskTitle(prefs, name)`, `quickAskView(ctx, prefs, name)`. `quickAskState()` and `tellAsk()` (→ `env.askChanged`, also from `tellShare`) paint the page's button. The teacher check before a class opens is `role() === 'teacher'` (S.role is not set until `open`); `aiSendStart` still asks `isTeacher()`.
- **Glue** (`📸 Quick ask — glue`, after the toolbar toggle handler): `#quickAskBtn` right after `#toolbarToggleBtn`, placed by `placeToolbarToggle` (toggle top + height + 8, same right edge); `quickAskPaint(st)` (teacher only via `wheelTeacher()`, `.ready` live / `.busy` drawing or reading), `quickAskPress()` (no class → toast only; no pages → toast; a `busy` press is toasted only > 1.2 s after the start, so a double-click is silent). Repainted from `webShareLiveChanged` / `webShareRoleChanged` / `env.askChanged`.
- **Double-click safety is the z-index**: `#quickAskBtn.busy` is z 4260, above `#snipLayer.asking` (4250), so the second click lands on the button (ignored as busy) and never on the layer as a tiny box that would cancel the ask. Hidden in `body.lessonScreenRec` and print.
- Run `node --test tools/live-class-tests.mjs`, `JSDOM=/path/to/node_modules/jsdom node tools/quick-ask-check.mjs` (real live-class.js, stand-in LiveKit, synthetic pupils `r:fixture-*`: settings reused, double-click, cancel, too-big box, failed / empty read, class closed mid-crop, check-first, student) and `node tools/quick-ask-browser-check.mjs` (real index.html: placement, real snipAsk drag, double-click, Esc, tap, phone, student; in CI).

## 🎚 ▾ Pick the microphone and camera beside Unmute / Start video (v1.267.0, 19 Dec 2026)

- Zhi Kai: "add dropdown arrows next to the live-class Unmute and Start Video controls so the teacher can select the sound source and video source … allow selection while muted or video is off, and switch the active source when on without changing the mute/video state. Handle permissions, device changes and errors gracefully."
- **Teacher only** (a child's bar is unchanged; children still have ⚙ Settings). `paintControls` wraps each button with `devSplit(button, kind)` → `.vcDevSplit` holding the button and a joined `.vcDevCaret[data-kind]` (`aria-haspopup="menu"`, `aria-expanded`).
- **Menu** (`openDevMenu` / `fillDevMenu` / `closeDevMenu`, `S.devMenu`): reuses the Share menu's look (`.vcShareMenu.vcDevMenu`), `menuitemradio` rows from `enumerateDevices`, the one in use ticked, keys kept inside, Escape / outside click / the ▾ again close it, one menu at a time (Share closes it too). Pure `devMenuPlan(kind, list, activeId, on)` words it; hidden names (no permission yet) offer 🔓 Show the names (`askDeviceNames`: a getUserMedia that is stopped at once).
- **Switching** (`pickDevice`): LiveKit's `room.switchActiveDevice` only. Muted / video off → LiveKit keeps the track muted and uses the device on unmute (pendingDeviceChange); on → the same track restarts on the new device. The state the teacher had is put back if anything changed it; a refused device while on switches back to the one before; `deviceErrorWords(e, kind)` says blocked / busy in another app / unplugged. Saved to `S.prefs.micId` / `camId`; `syncRecorder()` after each switch and each mute / video toggle so the recording follows the new track.
- **Plugged / unplugged** (`RoomEvent.MediaDevicesChanged` → `onDevicesChanged`): an open menu redraws; the device in use gone → the default or first one, said aloud; the teacher's chosen device back (`S.devGone`) → used again.
- Static site only (no functions deploy). Run `node --test tools/live-class-tests.mjs` and `JSDOM=/path/to/node_modules/jsdom node tools/live-devices-check.mjs` (40 checks, stand-in LiveKit room).

## 🔎 "Websocket error": the live class asks LiveKit why (v1.266.3, 19 Dec 2026)

- Zhi Kai, Saturday before class: "it said it encountered websocket error". LiveKit's client only says that when its own `/rtc/validate` check returned something other than 401/403/404, so the keys and the network to LiveKit's HTTP side worked and the live socket did not. The likeliest cause is the free plan's monthly participant minutes being used up (a hard cap until the 1st).
- **Client** (`live-class.js`): on a websocket/signal failure, pure `validateUrl(url, token)` + `probeLiveKit` fetch the validate door with the SAME token, and pure `livekitWhy(status, body)` words it (quota, keys, 404 project, 5xx outage, unreachable, 200 = refused socket). The teacher also calls server action `probe`, whose words win.
- **Server** (`functions/live-class-core.js`, action `probe`, teacher only): `probeLiveKit(fetchImpl, cfg, now, WS)` tries Twirp ListRooms (keys), `/rtc/validate`, and a real `/rtc` websocket from Google's network (Node 22 `WebSocket`), and `probeWords` says whether LiveKit refuses everyone (account) or only this device (its network). Needs the functions deploy.
- Run `node --test tools/livekit-why-tests.mjs tools/live-class-tests.mjs`.

## 📶 "No wifi" while the wifi works (v1.266.2, 19 Dec 2026)

- Zhi Kai, before class: the live class said there was no wifi, but the wifi was fine. A fetch that THROWS is also how a browser reports a Cloud Run refusal or a killed request (no CORS headers on those).
- **Client** `liveClassCall`: tries twice more (0.9 s, 2.4 s) on a thrown fetch, never for `fresh: true` (two new classes); the message blames the wifi only when `navigator.onLine === false`, otherwise says the class server did not answer and names the step and reason. `err.code` stays `'offline'` (guest-signin keeps waiting on it); `err.server` says it was online. `friendlyMediaError` in live-class.js does the same for the video service.
- **Server**: `ansKeyLiveClass` now 512MiB, 60 s, up to 20 instances. Needs the functions deploy (the workflow now passes `--force` so the asia-southeast1 cleanup policy no longer turns it red).

## 🛟 The live class starts even when App Check fails (v1.266.0, 19 Dec 2026)

- Saturday 19 Dec, before class: reCAPTCHA's App Check answered "AppCheck: 403 … initial-throttle" and `ansKeyLiveClass` refused every call with `app_check_required`, so no lesson could launch. Zhi Kai said "push the fix".
- **Client**: `window.liveAppCheckTokenSoft` (module, beside `liveAppCheckToken`) returns the token or '' (6 s cap, never throws). `liveClassCall` and `liveClassRecCompose` use it and send `X-Firebase-AppCheck` only when there is a token.
- **Server**: `identify` in `functions/live-class-core.js` and in `functions/lesson-compose.js` `report(...)` a failed check instead of refusing. The verified ID token (with revocation) still decides who is who, and only the verified teacher email may teach or save a lesson. Other endpoints (heroes, voice, Jev, account email) still require App Check.
- Run `npm --prefix functions test` and `node --test tools/live-class-tests.mjs`. Needs the functions deploy.

## 🐉🌈 Poly Fruits rarity auras and a Western dragon Nidhogg (18 Dec 2026)

- Zhi Kai: "Nidhogg is supposed to be a Western dragon, not an Eastern dragon. Dragon should be lower than Nidhogg because Nidhogg, Imu, and Gear 5 Rubber are mythical. Give them some aura to make them impressive… Color-code them with an aura to show whether they are legendary, mythical, or another rarity."
- **Rarity** lives in `poly-art.js` (shared byte-identical by anskey root and cer `student/`): `PolyArt.rarities` (Common `#c9d6e3` 1★, Rare `#45b8ff` 2★, Epic `#b57bff` 3★, Legendary `#ffc23a` 4★, Mythical `#ff3d77` 5★ + rainbow ring), `rank(i)` / `rarity(i)` (22–24 Mythical, 18–21 and 25 Legendary, then `floor(i/6)`), `order` (every list sorts by rarity then index, so Dragon 25 sits with the Legendaries before the Mythicals).
- **Auras**: canvas `aura()` behind every fruit and avatar in `paint()` (glow, turning rays from Legendary up, flame tongues and a rainbow ring for Mythical, orbiting sparks); HTML `PolyArt.badge(i)` wraps `icon(i)` in `.pf-aura[data-rarity]` with CSS that poly-art injects once (`#pf-aura-css`, transform/opacity only, still under reduced motion). Use `badge` wherever a fruit is shown (market cards, current fruit, loot, the reveal card, the cer hub cargo).
- **Nidhogg (22)** full form is `wyvern()`: four legs, bat wings, horns, hinged jaw, spade tail. Dragon (25) keeps the Eastern `dragon()`. Nidhogg's second move is now "Wing Tempest" (client label only).
- **UI** (`poly-game.js/css`): rarity legend above the atlas, rarity-bordered cards with stars, coloured rarity pills, and a one-time `revealCard()` for a fruit just gained by buy, Random draw, Lucky draw or hunt drop (`fresh`).
- Ans Key **v1.263.0** (#310 shipped under the v1.262.0 that #309 also used).
- **No odds, prices, power or indices changed** (server `functions/poly-fruits.js` untouched), so no student loses a fruit. Cache stamps: anskey `hero-api.js` loads with `?v=4`; cer `poly-hub.js` loads with `?v=4`, `tour.js` loads `poly-hub.*?v=3`.

## 🧪 Poly Fruits shows /cer bank questions whole (v1.264.0, 18 Dec 2026)

- Zhi Kai: "In Poly Fruits, the CER system must be synced with https://polymathlc.github.io/cer. That is my system for generating questions from the question bank. The questions must include images and other content from that system, not just random text questions."
- **Source**: unchanged and live: `users/{teacher}/questions` in mathgen--app (the /cer bank), read by the server with the Admin SDK (`functions/poly-science.js`). A new or edited bank question shows with no copying; no Firestore rules change. Who gets bank questions is unchanged (`access()`): office students with Science, families with an approved Science child, the teacher. Guests and accounts without Science still get the built-in deck.
- **Projection**: `functions/poly-cer-rich.js` turns a bank question into data, never editor HTML: text/part blocks → lines of runs `{x,f}` (`f` = b i u sub sup) or `{img}`; image blocks → `{t:'img',src,w,caption}` (https on an allow-list of hosts, CER's Dropbox/Drive link rewrites, or inline `data:image`); tables → `{t:'table',rows:[[{lines,rs,cs,bg,fg,al,b}]]}` (merges, cell colours, legacy `headers`); commonMistake/studentAnswer → `{t:'box'}`; options → runs (+ option image), bare "(3)" markers kept, `grid` from `option-table.js` (identical copy of the page `option-table.js`, a test checks). Refused (stays in CER practice): written answer blocks, unknown block types, script/iframe/svg tags, an image that is missing or off the allow-list, words pointing at a diagram the question lacks, too-big tables or text. Explanations and answer keys never leave the server.
- **Wire**: question `{token,mode,move,topic,stem,options,rich?:{parts,options,grid?}}`; `stem`/`options` stay plain (old cached pages). Result adds `key` (the right choice's place on screen); a bank `solution` reads "Option N: text".
- **Page**: `poly-game.js/css` (same files in cer/student) draw `rich` with every word escaped, only https/data:image sources, plain colour values; diagrams tap to enlarge; tables scroll sideways on a phone; table options get a heading row. Loaded `?v=5` (anskey `hero-api.js`, cer `student/poly-hub.js`).
- Run `npm --prefix functions test` (`test/poly-hunt.test.js`) and `node tools/poly-cer-browser-check.mjs` (desktop + phone, real server code with an in-memory bank).

## 🏆 Daily top scorer, Lucky draw and the classroom leaderboard (18 Dec 2026)

- Zhi Kai: keep track of the students' scores for the week; the highest score at the end of the day gets a free fruit gacha with twice the normal rate of rare fruits; a leaderboard he can keep showing the students.
- **Score** = one point per live-lesson answer the teacher confirmed correct (the same rows that pay Poly Fruits Beli, `record()` in `functions/poly-fruits.js`). Stored per Singapore day in the server-only state collection as `poly-day-YYYY-MM-DD` `{scores:{uid:n}, names:{uid:name}}`; the day is the lesson's (`epoch`), so corrections after midnight stay on that day. Week = Monday to Sunday SGT.
- **Prize**: `settle()` runs inside every student game transaction, at most once a day per wallet (`luckyChecked`), and grants `w.lucky++` for each finished day of the last 7 the student topped (ties all win, 0 points never wins). Does not bump the wallet revision. Op `lucky` spends one: Rare or better (index >= 6, mythicals excluded) at `min(100%, 2 x normal)`; a normal Random draw is even across the unowned pool. Owning every market fruit turns it into `drawCost` Beli. Client: `luckyPanel()` in `poly-game.js` (same file in cer/student), opens on the Fruits tab; cer `poly-hub.js` banner says it is waiting.
- **Leaderboard**: `leaderboard.html` (single file, polymath-webapp style), also polymathlc.com.sg/leaderboard (a forward in cer). Op `board` on `ansKeyLiveClass` action `fruits`, teacher account only because it shows names; returns today's ranking, weekly standings (6-char ids only), yesterday's winners and the 7 day tiles. Refreshes every 20 s, full screen button, `?demo` shows sample data. Teacher's Poly Fruits panel has a Leaderboard button.
- Run `npm --prefix functions test` (`test/poly-leaderboard.test.js`).

## Treasure reveals and pet companions (v1.191.0)

`treasure-chests.js/css` owns per-student reveal controls. `ClassroomBattleDisplay.treasure` supplies the existing saved reward cards, grouped by hero including bonus drops. Both manual and wheel victories use it. Opening never dispatches combat or grants loot. Device storage is scoped by teacher, lesson and encounter; blocked storage falls back to memory. Chest animation uses the new native ImageGen `assets/battle-pixel/treasure/chest-sprites.png`; its full prompt, dimensions and Git blob integrity hash are recorded in `assets/battle-pixel/treasure/provenance.json`. Respect keyboard activation, hidden rewards and reduced motion.

`battle-pets.js/css` draws only the pet actually worn in the canonical loadout. Pass `hero` to `ClassroomBattleAnimation.heroMarkup` for a saved character. Companion animation and Rest/Roam are presentation only; KO and reduced motion stop movement. Equipment changes still use the existing authenticated APIs and encounter locks.

Quick fight previews full enemy formations through a read-only start reduction using the selected saved spin, matching production formation/rotation seeds. Preview must not save, award XP, reveal fabricated health or reroll on render. Repeated points awards remain supported; after a completed encounter the next formation is displayed before another award starts it.

Run `node --test tools/treasure-chests-tests.mjs tools/battle-pets-tests.mjs tools/quick-preview-tests.mjs`, existing battle/display/wheel suites, and the manual, quick-wheel and pet browser checks.


Guidance for Claude when working in this repo.



Guidance for Claude when working in this repo.


## 🎡 Ordinary wheel mission answers (v1.261.0)

Registered Lesson slot wheel awards use the `wheelAward` server transaction with either Quick fight enabled or disabled. Off-mode uses `mode:'ordinary'` and `action.type:'award'`; it commits marks, normal award history, school-wide boss point damage, mission progress and any class prize atomically, without touching encounters or hero progression. Keep free-list/manual reward paths through `rwAwardMarks`; never send both for the same award. Duplicate receipts return current balances, not historical prize balances. The store checks for local marks changed during a request and reconciles affected balances from the server before applying its delayed reply; a failed read must preserve newer displayed marks.

Every new spin reads the current mission during the wheel animation before capturing its question context. Persist the selected question and immutable mission binding per teacher/slot in session storage, including across reloads; retain the same-day wheel spin ID. A failed fresh read must block awards for that question. An old question or retry must never inherit the mission revision from a later background refresh. Award IDs are independent of spin IDs so extra legitimate points save while each question advances the mission once. Incorrect resets use the captured/acknowledged question revision; check committed reset receipts first, then reject uncommitted stale resets. The reset watermark also prevents delayed pre-reset correct answers extending a newer streak.

Run the ordinary-wheel mission browser suite against the production repository implementation, plus panel, store, wheel, Quick fight and manual battle regressions. Cover seven distinct answers and exactly-once +5 class prize, reset/recompletion, concurrent tabs, late/lost responses, reload, and account/slot boundaries. The `ansKeyHeroes` deploy must land before (or with) this frontend release; no rules changes or data migration are needed.

## 🎯 /live opens ONLY the class, full screen (v1.260.0)

- Zhi Kai: "When a student joins via polymathlc.com.sg/live, the live class opens in a window over the distracting AnsKey interface. Please change the student join experience so the live lesson and waiting room open full screen by default, without showing the surrounding AnsKey interface, which students don't need. Keep the necessary lesson controls and a clear way to exit."
- **Focus** = a real student who came by the class link (`?live`, `?live=<code>`, `?live&pin`, `?live&trial=…`): `pure.focusFor(role, demo, linked)`; `env.focus()` (glue: `LIVE_OPEN`). The teacher (whatever the link), a demo student and a child who pressed 🎥 Live class inside Ans Key keep the window and its four sizes exactly as before.
- **Client** (`live-class.js`): `S.focus` set in `show()`; `shownView()` and `setView` (`pure.focusView`) always give `full`; Escape folds nothing; `paintFocus()` toggles `html.vcFocusOn` while the window is up; `paintCloseBtn()` turns the ✕ into a red labelled button (`.vcFocusLeave`, `pure.focusLeaveWords`: "Leave", then "Exit" on the bye card; one word so it never changes under a finger). `close()` of a focused child shows `paintFocusExit()` ("You have left the class", `S.focusBye`, `.vcFocusRejoin` → `open()`, `.vcFocusExit` → `exitFocus()` → `env.exit()`).
- **CSS** (`live-class.css` v1.260.0 tail): `html.vcFocusOn` / `html.vcFocusBoot` hide every `body > *` except `.vcWin` and `#toast` (visibility + pointer-events, so nothing behind can be seen or pressed); `vcFocusBoot:not(.vcFocusOn) body::after` is the white "Opening your live class…" cover; `[data-focus="1"]` hides `.vcViewSeg` / `.vcMoveGrip` / `.vcEdge`.
- **Glue** (`index.html`): a head script adds `vcFocusBoot` for `?live` before the first paint; `liveFocusBootEnd()` lifts it once the class opens (or the teacher/demo/anonymous-failure/not-a-student paths, and a 20 s safety timer); `env.focus` / `env.exit` (`LIVE_EXIT_URL` = https://polymathlc.com.sg/live).
- Run `node --test tools/live-class-tests.mjs`, `node tools/live-focus-check.mjs` (phone, iPad both ways, laptop: cover, waiting room, Who are you, Leave → bye → Join again → Exit, and the unchanged window/teacher) and `node tools/live-class-check.mjs` (2c: a child by the class link in the real lesson, full screen, Leave asks, Exit).

## 🔕 👥 Live class: student messages off, and classmates messaging each other (v1.259.0)

- Zhi Kai: a readily available button to stop students messaging him (messages, NOT microphones), easy to turn back
  on, and his own control over students messaging each other (OFF by default: a child writes to the teacher only).
- **The rule** `chatRules = {students, peers}` (`cleanChatRules` in BOTH `live-class.js` and `functions/live-class.js`):
  `students:false` = no student may send any message; `peers:true` = students may also write to a classmate here,
  only while `students` is on (`peersOpen`). Server: action `chat` (teacher only, demo-aware via `demoEnvOf`),
  `applyChatChange`, kept on the class state (`readState`), in `permOut` (teacher's open/token/demo) and in every
  student's token / demo join. A brand-new class starts with the defaults.
- **Enforced where a message ARRIVES** (LiveKit cannot tell a message packet from an answer, so `can_publish_data`
  stays on): `hearsFrom(myRole, from, packet, rules)` is still THE ONE DOOR — on the teacher's device it drops a
  student's `{t:'msg'}` while messages are off (answers, hands, everything else still come in) and a classmate copy
  (`msg.to`) unless `peersOpen`; on a student's device it lets in exactly ONE kind of packet from a classmate, a
  `msg`, only while `peersOpen`, routed to `onPeerChat` before anything the teacher sends is read. Never widen it.
- **Recipients**: `msgDestinations('student', peer, teacherId, here, rules)` — nobody while off; a classmate who is
  here `[peer, teacherId]` (the teacher ALWAYS gets a copy, `onPeerCopy`, stored as `{f:'s', p}` in the sender's
  thread, never counted unread by `chatUnread`); else the teacher only. Lines: `f:'c'` = from a classmate (`p` names
  them); `chatFor` hands a rejoin the classmate lines meant for them.
- **The teacher**: `setChatRules` is the ONE place they change (takes it at once, `{t:'chat'}` to the room, then
  `call('chat')`; a failed save keeps it for everyone here and says so). Bar switch `chatRuleSwitch` (`vcCore
  vcChatLockCtl vcRuleSwitch`, beside 💬 Message, shown in the small window); Messages tab `chatRulesPanel`
  (`.vcChatRuleMute`, `.vcChatRulePeers`). The teacher's own messages are never stopped.
- **The child**: `onChatRules` (from `{t:'chat'}`, the rejoin `state.chatRules`, or the token), `chatRuleWords`;
  `paintChatBox` shows no typing box while off (`.vcChatOffNote`), a To row (`.vcChatPickMine`) while classmates may
  write, threads by `S.chatPeer`; the bar's `.vcChatCtl.vcChatOff` reads "🔕 Messages off".
- Run `node --test tools/live-class-tests.mjs`, `npm --prefix functions test` and `node tools/live-class-check.mjs`
  (section 3e: off, a forged message dropped by the teacher's device, back on, classmates, a forged classmate message
  dropped, off again). Needs the `ansKeyLiveClass` deploy for the server copy (the switch works without it).

## 🔑 A question written in class is marked against its OWN key (v1.258.0)

- Zhi Kai: "When I regenerate a question with AI from a worksheet screenshot … correct answers are marked wrong because the answer key/marker uses the old screenshot instead of the new question … Generate and associate the answer key with the regenerated question, and use that key for marking." (Printed: rounds to 91,000 → 90,500; new: 74,000 → 73,500, marked wrong.)
- **Cause**: glue `liveClassAiMark` sent the screenshot as "the question as printed" + `liveClassKeyContext()` (the PRINTED page key) and the system says a key wins; the design prompt said the answer "must agree" with the page key; ⚡ Auto said the page key WINS even when an instruction changed the question; `aiGrounding`'s AUTHORITY ORDER says the worksheet wins.
- **Pure** (`live-class.js`): `regenOf(raw, type, note)` = designed type, or Auto's `changed`, or `aiSendChanges(note)` (🔢 / harder / easier / why presets, or change words; 🙈 alone is not a change). In doubt it is regenerated: its own key was made for exactly the words the class sees. `finalAnswers` / `finalOf` (an open question's short final answers, `final`). `cleanQuestion` keeps `regen` (only with `ai`) and `final` (open only); `questionForStudent` never sends either. `markKeyOf(q)` → `{own, final, sendImg}` (no picture when `regen` + `imgHidden`: that screenshot is the PRINTED question). `sentKeyWords(c)` is the "✨ Sent as …" key line (NOT `keyWords`, which is the records' helper). `aiSendStart` sets `c.regen` / `c.final`; `sendQuestion`, `againCompose` and the 🔁 book re-ask carry them; `aiFlush` sends `question.own` + `final`. Board: `.vcOwnKey`.
- **Glue** (`index.html`): `LIVE_KEY_PRINTED_HEAD` labels the page key as the printed questions'; `LIVE_DESIGN_COMMON` says the new question's answer is ITS key, worked out for it; `LIVE_DESIGN_TYPE.open` asks for `final`; `LIVE_READ_SYS` asks for `changed` + `final`; `LIVE_OWN_KEY_DESIGN` / `LIVE_OWN_KEY_READ` (Auto with a note) / `LIVE_OWN_KEY_MARK` go LAST in the system prompt, after `aiGrounding`. `liveClassAiMark` with `own`: no page key, the picture described as the source, "THIS question's own answer key (it wins)".
- Run `node --test tools/regen-key-tests.mjs tools/live-class-tests.mjs` (runs the real glue prompts with a stand-in model: the 74,000 example and the printed-question regressions) and `node tools/live-class-check.mjs` (3b4).

## 📅 /live always points at the nearest lesson (v1.257.0)

- Zhi Kai: "I want /live to always be updated to the nearest upcoming lesson so students can always join." On 16 Dec 2026 a class was opened on a Wednesday for MON-1 (the start screen fell back to the first lesson on its list), so every child was told "This class is not on today" and the real lesson's waiting room could not open.
- **Server** (`functions/live-class.js`): `wrongDayClass(state, now, earlyMin)` = open, not a waiting room, door shut, gate reason `other_day`. The `lobby` action treats such a class as not there: with no lesson on, it answers `wrongDay: true` + `next`; once the nearest lesson's waiting window is on, it MOVES the class to that slot (same epoch, room and teacher; `letIn`/`waitRoom` off) and answers `moved: true`. A class the teacher let students into (`letIn`) is never moved. `classStale(state, t)` (open > `STALE_CLASS_MS` 8 h, or started on an earlier SG day; not a waiting room) is closed by `settleLobby` (no final register, no catch-up mails). `nextLessonAfter` lets `lobbyFor` name a lesson up to 7 days ahead (Wednesday night → Saturday 9am).
- **Client** (`live-class.js`): `pure.defaultSlot(ids, guess, now)` picks the teacher's start-screen slot by the soonest lesson today, never the list's first; `paintGate` sends an `other_day` child to `tryLobby` (countdown to the nearest lesson) instead of "not on today"; `openingWords` / `whenWords` say "Opening Sat 19 Dec at 8:00am" in Singapore time; the teacher's window follows a moved class from the mirror (same epoch, new slot).
- Run `npm --prefix functions test`, `node --test tools/live-class-tests.mjs` and `node tools/live-next-lesson-check.mjs` (server scenarios always; with `PW`, the child's window on four iPad sizes).

## ⏳ Short live class recordings are held back (v1.256.0)

- Zhi Kai: "If a video recording is less than half an hour, the system should not automatically upload it. If it's between half an hour and one hour, upload it but don't show it to students. I will need to click approve at the slash online system for it to be sent." Over an hour is sent as before.
- **Rules** (`live-class-filing.js` pure): `releaseFor(durationMs)` → `'skip'` (< `HOLD.skipMs` 30 min), `'approve'` (30 to 60 min, both ends, and an unknown length), `'auto'` (longer). `liveClassRecSaved` stores it as `video.release`; a video with no `release` (older) is `'auto'` (`videoRelease`). `fileableIds` leaves `'skip'` out (so `needsFiling` / `filedRecord` never chase it). `isHeld(a, approved)` / `withoutHeld`, `jobOf`, `approvalRequest`, `releaseWords` (the teacher's 🎥 Recordings badge in `live-class.js`).
- **skip**: never put on a worksheet (`liveClassAttachVideo` refuses; `lcfFileNow` takes it off any). It stays in the teacher's 🎥 Live class → Recordings only.
- **approve**: the pill gets `liveClassHold: 'approve'` and `lcaRequest` writes `liveClassApprovals/{job}` (`state: 'waiting'`, `docs`, `url`, `durationMs`, `slotLabel`, `teacherUid`). Polymath Online's ✓ Approve (cer `online/`) writes `liveClassApproved.<job> = {at, by}` on each worksheet in `docs` and sets the request `state: 'approved'`. A doc field, not an annotation rewrite: a stale Ans Key save must never undo an approval. `lcaRequest` never turns an approved request back to waiting and copies the approval to a worksheet the video moved to.
- **Glue** `⏳ v1.256.0 — live class videos held`: `lcaReadDoc` (beside `vplReadDoc`; sets `lcaApprovedChanged` so `applyRemoteDoc` redraws when only the approval changed), `lcaHeld`, `lcaHiddenHere` (held and not `wheelTeacher()`), `lcaShown`. A held pill is skipped in `annNode` (teacher sees it grey and dashed, "⏳ Waiting for approval"), `lessonPlaylistItems`, `buildAnnotatedPdf`, `akoPublishDoc`, `vplPlaylistFor`, `csumKnownLinks` and the lesson count.
- Run `node --test tools/live-class-filing-tests.mjs tools/live-class-tests.mjs tools/answer-key-online-tests.mjs tools/video-playlist-tests.mjs` and `node tools/live-class-filing-check.mjs`.

## 🙋 Guests ask; the teacher lets them in. The guest password is GONE (v1.255.0)

- Zhi Kai: "Have a pop up to request signing in rather than have a password … They enter their name then click request entry then click approve." and "Just scrap the password system." Never bring back a password, a day ticket or a "Where are you?" question: the teacher's yes is the gate.
- **Server** (`functions/live-class.js`): action `guest` ops `list` / `request` / `wait` / `cancel`; `enter` / `add` answer 410 `ask_teacher` (old cached pages). `request` checks the pick with `guestRequestTarget` (tapped id → `enter`; typed name stays `add`, resolved again at collection) and files ONE request per device uid in `ansKeyLiveClassState/guestRequests` (`cleanGuestRequests`, reset each SG day, `GUEST_REQ_MAX`, `GUEST_REQ_PER_UID`, a device's earlier waiting request is cancelled) through `changeGuestRequests` (a transaction; get/set on the tests' fake). `wait`: only `r.uid === actor.uid`; `guestRequestState` (expiry `GUEST_REQ_WAIT_MS` / `GUEST_REQ_CLAIM_MS`); an approval is marked `done` BEFORE `guestSignIn(op, …, {slot: request's slot})`, so one yes = one token. Teacher action `guestreq` (TEACHER_ACTIONS) ops `list` (`guestRequestRows`: never a uid; `pollMs` = `guestRequestPoll`) / `approve` / `decline` (`id` or `all: true`). `settings` ignores `guestCode`; `status` has no `guestCode`.
- **Child** (`guest-signin.js`): `REQUEST` words, `requestBody`, `ask()` → `paintWaiting` (polls `wait` with `waitDelay`; offline / 5xx keep waiting) → `finish` on `approved` + token, `paintDeclined`, `paintExpired` (Ask again); `dropRequest()` in `close()` and Cancel (`backToList`). `CENTRE_ONLY` (title + `.gsOnly` strip) stays.
- **Teacher** (`guest-requests.js` / `.css`, `window.GuestRequests`): `pure` = `cleanRows` (the one door), `rowLine` / `NOTE_WORDS`, `nextDelay`, `newIds`, `titleFor`; `create(env)` polls only while `env.teacher()`, `.grBox` / `#guestReqPill` z 4500 (above the live lesson 4200, share menu 4360, QR 4400), chime on a new id (`polymath.guestRequests.sound.v1`), keys stop at the box. Glue `🙋 Children asking to join — glue` (`guestReqTeacher` = `wheelTeacher`, `guestReqCall` refuses BEFORE `liveClassCall`, which would sign a signed-out page in anonymously; `guestReqInit`, `guestReqRoleChanged` beside `guestSignInRoleChanged`).
- Start screen (`#emptyGuest`) keeps v1.250.0's two doors (`#emptyGoogleBtn` main, `#emptyGuestBtn` plain); top bar `🏫 Centre guest`.
- Run `npm --prefix functions test`, `node --test tools/guest-signin-tests.mjs tools/guest-requests-tests.mjs` and `node tools/guest-signin-check.mjs` (one page plays both sides: `wheelTeacher` stubbed, one fake server; ask → pop-up → ✓ Let in signs in; ✕ Decline; Cancel; expired → Ask again; Escape cancels; ✓ Let all in; ▁ pill; phone).

## 🖥 Share menu: pick the screen, window or tab, and switch while sharing (v1.253.0)

- Zhi Kai: "when I share screen, they do not allow me to select the screen. There was a missing button to select that screen." The big Share buttons (`#classShareBtn`, the window's `.vcShare`) called `startShare` with `shareConstraints()` = `preferCurrentTab: true`, so Chrome showed only "Share this tab?" with nothing to pick; the full chooser was the smaller `.vcWinShare`, hidden in the Small window.
- **Every Share button now opens ONE menu** (`openShareMenu(anchor)`, instance `shareMenu`, `.vcShareMenu` on document.body, z 4360): 📄 Worksheet only · 🖥 Entire screen · 🪟 A window · 🗂 Another tab, plus ⏹ Stop while sharing. Pure: `shareChoices(now, can, mac)`, `shareNowKey(kind, surface)`, `shareMenuPlace`, `cleanShareSurface` / `SHARE_SURFACES`, `shareRefusedBySystem`, `isMacPlatform`. Each row calls getDisplayMedia INSIDE its own click (`pickShare`). Keys stop in the menu, Escape / outside tap close it, `disconnect` closes it.
- `windowShareConstraints(surface)` only picks the pane Chrome opens on; `preferCurrentTab: false` and `monitorTypeSurfaces: 'include'` always, so every pane is offered. `startWindowShare(surface)`.
- **🔁 Switch** (`.vcCtl.vcCore.vcWinShare` while sharing, kept in the Small window) opens the same menu. Switching never stops first: `startWindowShare` and `startShare({replace:true})` stop the old track only after the new one is granted, so a cancelled chooser leaves the class on what it saw.
- A Mac without Screen Recording for Chrome ("Permission denied by system") gets the System Settings steps (`shareSystemWords`), and the menu's note says it up front on a Mac.
- `recNudgeShare` still shares the worksheet directly (its card says "Share worksheet").
- Run `node --test tools/web-share-tests.mjs tools/live-class-tests.mjs` and `node tools/live-class-check.mjs` (the menu's four rows, Escape, worksheet from the menu, 🔁 Switch marks the worksheet "now" and offers Stop).

## ✂ Screenshot questions show each part ONCE; a child's window opens full size (v1.251.0)

- Zhi Kai: "I don't want the student to see the question two times like the text shows once and the embedded questions show another time … change not only text but also tables and only use the pictures in the screenshot … similar to the rapid add system of the CER system", and "whenever students join live lesson, the window should be maximise to its full size".
- **✨ AI send with the screenshot ON** (`prefs.aiSendShot`): `aiSendAsk` adds `pics: true`; the glue adds `LIVE_SHOT_PICS` (auto) or swaps it for `LIVE_SHOT_SENT` in `LIVE_DESIGN_COMMON` (designed types). Chung GPT types every word, types TABLES into `text` as `| a | b |` lines (heading, then `|---|---|`), and boxes each diagram in `figures` as CER Rapid add's `box_2d` `[ymin, xmin, ymax, xmax]` 0–1000 on the whole screenshot (picture options: one box round all of them, options written "1".."4").
- **Pure** (`live-class.js`): `figureBox` / `figureBoxes(raw)` → `{said, boxes (fractions, padded FIG.pad, merged, ≤ FIG.max), whole}`; `figureMode(found, got)` → `'figures'` | `'words'` | `'shot'`; `figurePlan(boxes, W, H, gap)` (side-by-side figures stay in one row, rows stacked, the words between dropped); `textBlocks(text)` (THE reader of question words: paragraphs and tables). `cropFigures(img, boxes)` draws the plan on white → JPEG under `LIMITS.imageChars`, '' on any failure.
- **aiSendStart**: `'figures'` → the class gets the cut-out figures as `img`; `'words'` (figures: [] and words to read) → the screenshot is kept as `imgHidden` (teacher only, still used for marking); a reply with no `figures`, boxes covering ≥ 90%, or a failed crop → `'shot'`: the screenshot goes out exactly as before. Never nothing. Switch OFF is `'kept'`, unchanged.
- **Tables are drawn** by `qTextEl(tag, cls, text, lead)` (text nodes, `.vcQTable` in `.vcQTableWrap`) on the student card (`.vcQText`) and the board (`.vcAnsQ`). `LIMITS.text` is 1500 (was 600) so a table fits.
- **🪟 Full size on join**: `joinView(role, demo, already)`; `connect` sets `S.view = 'full'` (and `S.lastOpenView`) the first time a real student gets in per `openStudent` (`S.joinedFull`); a rejoin keeps the child's size; demo students and the teacher are untouched. A child folded from Full comes back to Full (`paintHeadQuick`).
- Run `node --test tools/live-class-tests.mjs` and `node tools/live-class-check.mjs` (3b3: a table and only the drawing reach Amy; a words-only question carries no picture; Amy's window is full size on joining).

## 🪟 Live class: the window moves, resizes and folds at EVERY size (v1.249.0)

- Zhi Kai: "I still cannot minimise and resize the small rectangle … gallery and unmute etc still not instinctive. Revamp". The small view was pinned bottom-right, `wireDrag`/`wireResize` only worked in 'float', and the one 22px corner grip was hidden in mini.
- **Pure** (`live-class.js`): `WIN_VIEWS` ('bar' | 'mini' | 'float' | 'full'), `WIN_VIEW_INFO` (words + titles), `cleanWinView`, `winMin(view, role)`, `winEdgesFor(view)` (full → none, bar → e/w), `winDefaultBox`, `moveWinBox` (on screen, `WIN_SNAP`), `resizeWinBox` (ONLY the pulled edges move, measured from the pull's start), `winKeyStep`, `winGripWords`, `TEACHER_VIEWS` / `cleanTeacherView` (`prefs.tview`), `spotlightPick`, `micCtlWords` / `camCtlWords` (the button says what a press DOES).
- **The window**: `S.viewBtns` (`.vcViewBtn[data-win-view]`) on the head, `S.moveGrip` ⠿ (keys), 8 `.vcEdge[data-edge]` handles (se is also `.vcGrip`), pointer capture + `touch-action:none` so a finger works, bigger under `(pointer: coarse)`. `shownView()` (a phone shows 'float' as full), `boxSlot` / `boxKey` (`winKey()`, `+':mini'`, `+':bar'`), `placeWindow`, `paintViewSeg`, `setView`, `rememberBox`, `onMoveKey`, `paintHeadQuick` (the Bar's own buttons; a tap on the Bar returns to `S.lastOpenView`). Never re-pin a size or skip a size in `wireDrag` / `wireResize`.
- **The bar**: `group(label)` → `.vcGroup` with a legend-style `.vcGroupLabel` (costs no height), `lctl` (icon + word spans), `segCtl` (`.vcSegCtl/.vcSegOpt`). Teacher: YOU · SHARE · VIEW (Gallery | Speaker) · STUDENTS · ⋯ More (`paintMoreBox`, `.vcMoreBox`) · End class; the teacher's bar spans the window under `.vcLiveRow` (stage + side). The mute rule is `.vcRuleSwitch` / `.vcRuleKnob` — NOT `.vcSwitch`, which is an older 46px class. `showSide` / `prefs.sideOff` hide the side panel. Mini hides everything but `.vcCore` controls. Speaker view: `speakerSpot`, `speakerFollow` (from `onSpeakers`), `.vcSpeakerGrid`, 📌 `vcPinBtn`.
- The Student view is capped at 46% of the stage on screens over 760px (`.vcPv` and the grid's padding agree) or it covers the tiles' buttons.
- Run `node --test tools/live-class-tests.mjs tools/web-share-tests.mjs`, `node tools/live-class-window-check.mjs` (mouse, keys, iPad touch via CDP, phone: every size moves and resizes, remembered, Bar tap opens) and `node tools/live-class-check.mjs` (the live Small window keeps Mute/Mute all/Message, moves; the Bar keeps Mute and Sharing; ▢ Open).

## 🔗 Links in live class messages (v1.246.0)

- Zhi Kai sends quiz links by 💬 message and students had to copy and paste them. Pure `linkParts(text)` (live-class.js,
  beside the chat rules) is THE ONE DOOR: http(s) or bare `www.` only (`linkHref`: URL-parsed, no user/password, a dotted
  host), trailing punctuation trimmed (`linkTrim`, a `)` kept only when the link opened one), joining the parts gives the
  message back unchanged. `chatTextNode(text)` draws every chat line (quick box, the child's box, the Messages tab) with
  text nodes and `<a class="vcChatLink" target="_blank" rel="noopener noreferrer">` — never markup. Never go back to
  `el('span', 'vcChatText', m.x)`. A teacher message with a link toasts "sent you a link" (a toast fades and cannot be
  tapped); the box already opens itself. `CHAT.chars` is 500.
- Run `node --test tools/live-class-tests.mjs` and `node tools/live-class-check.mjs` (the link arrives, opens a new tab).

## 🖥 Share the whole screen, a window or a tab, and the recording follows (v1.245.0)

- Zhi Kai wanted to share his whole Mac desktop, not only the Ans Key tab, and have the lesson recording capture it.
  `🖥 Screen / window / tab` (`.vcCtl.vcWinShare`, still `startWindowShare`) now sits ALWAYS beside Sharing in the
  live box; the ▾ is gone (🌐 Web page is on the page toolbar), so the bar keeps its rows. While it is up it reads "📄 Back to worksheet".
- `windowShareConstraints` asks `video.displaySurface: 'monitor'` so Chrome's chooser OPENS on Entire screen (a
  window or a tab can still be picked), with `monitorTypeSurfaces: 'include'`. systemAudio stays EXCLUDED and this
  tab stays excluded: the class must never hear itself back.
- `surfaceWords(surface)` (pure) words what was granted from `track.getSettings().displaySurface` for the toasts;
  `S.shareSurface` keeps it. `shareWords('window')` says "Students see: your screen".
- The recording already took `S.shareTrack` as its `screen`; `syncRecorder` now also gives it the shared sound
  (`h.setAudio('windowsound', S.shareAudio || null)`).
- Run `node --test tools/web-share-tests.mjs tools/live-class-tests.mjs` (the last web-share test pins it) and
  `node tools/live-class-check.mjs`.

## 🖥 The Share worksheet button is always there (v1.244.0)

- Zhi Kai: "Can I check the share worksheet button is still there and is very obvious". `#classShareBtn` is now shown
  to the teacher at ALL times (`webSharePaintButton`: `teacher ? '' : 'none'`), not only while the class is live.
  Before the class starts it reads "🖥 Share worksheet" and its press opens 🎥 Live class (the existing branch).
- Solid blue `#1565c0` with white text (no other toolbar button uses it), a soft glow (`.ready`, `wbGlow`) while the
  class is live and not watching, solid red `#d32f2f` with a pulsing white dot (`.live`) while sharing. Reduced
  motion stops both. The live window's `.vcCtl.vcShare` uses the same colours.
- The header label says "Share worksheet" whenever nothing is shared and no 🌐 page is up; otherwise `shareWords`.
- Run `node --test tools/web-share-tests.mjs` (the last test pins all of it).

## 🌐 Web pages in the live class, and the share you can't miss (v1.243.0)

- `web-share.js` / `.css` (`window.WebShare`: `pure`, `create(env)`) own the 🌐 window, laid over `#viewerArea`. Glue
  between `🌐 Web pages in Ans Key — glue` and `End web pages in Ans Key glue` (`webShareTeacher` = `wheelTeacher`,
  `webShareTarget`, `webShareInit`, `webShareOpen`, `webShareLiveChanged`, `webSharePaintButton`,
  `webShareRoleChanged` from `liveClassRoleChanged`), `#classShareBtn` + `#webShareBtn` after `#liveClassBtn`.
- **`pure.plan(raw, here)` is the ONE door** (http(s) only, no credentials, words → a search in a NEW tab, known
  frame-refusing sites (`REFUSES` via `refusesFrame`, run on the `embedFor` address) → the 🪟 tab route). The frame
  is sandboxed (`sandboxFor`: a page of this origin loses allow-same-origin; never allow-top-navigation). The
  stage `.wbStage[data-share="web"]` (isolation:isolate) holds ONLY the page; `target()` is it only while a FRAME is
  up and shown, and `tellPage` calls `env.changed` once per change of target.
- **live-class.js**: `env.shareTarget()` = the web stage or `#viewerArea`; `retargetShare()` re-narrows the SAME
  track with `limitShare` (never publishes or asks again; `shareSeq` drops a late answer), `setShareFps` (WEB 15 /
  SCREEN 5). `startWindowShare` (🪟, `windowShareConstraints`: selfBrowserSurface + systemAudio EXCLUDE — the
  class's own voices must never go back to them) publishes video `window` + audio `windowsound`; it replaces the
  worksheet share only once granted. `shareKind()` ('' | worksheet | web | window) is the one answer;
  `tellShare()` (top of `paintControls`, every stop) → `env.shareChanged`; `shareWords` words every share button.
  Instance: `toggleShare`, `shareWindow`, `retargetShare`, `shareKind`. ▾ (`S.shareMore`) folds 🌐 / 🪟 so the
  bar keeps three rows (a fourth row pushed the Student view over the tiles' buttons). `.vcShare` stays in the mini
  view. Prefs `sideW` (`cleanSideW`, `sideDrag`, `.vcSideGrip`) and `tileVideo`.
- Run `node --test tools/web-share-tests.mjs tools/live-class-tests.mjs` and `node tools/live-class-check.mjs` (a
  page from another origin opened in 🌐 reaches Amy's screen as its pixels, Esc / pill / ✕ return the worksheet,
  ▁ keeps the share button, the splitter).

## ⋯ The More menu: least-used buttons tucked away (v1.242.0)

- Zhi Kai picked 18 groups to hide, "dont remove just hide". `#moreTools` > `#moreMenuBtn` + `#moreMenu` (a normal
  `.toolbarMenuPanel`, so `initToolbarMenus`, Escape, arrows and command search's closed-panel rule all apply) at the
  end of the toolbar, sections `.moreSection[data-more-section]`. **Each row is the ORIGINAL button, moved** (same
  id, handler, `uiKeys` shortcut, `TEACHER_TOOLBAR_IDS` / module `style.display`). Never copy a button into it.
- `moreMenuSync` (search `⋯ THE MORE MENU`) hides an empty section and the whole ⋯, lights it (`.moreOn`) while a row
  is `.active`, dots it (`.moreHasNews`) while 🙋 is `.consultOn`; a MutationObserver on the panel re-runs it and it
  writes only what changed (no loop). `moreItemShown` skips `.moreSection` so a hidden section can come back.
- 🙋 `consultLogBtn` is the teacher's in the Admin section and goes back to `#consultLogHome` on the toolbar for
  anyone else (it is a student's question box). `body.tbTeacher` hides the header's 📲 for the teacher only; their
  install row is `#moreInstallBtn` (`data-pwa-hidden`), and the kit tag is `data-floating="never"`.
- `renderAuthArea` builds Students / AI Engine / Syllabus into `#moreAccountItems` and 🖼️ Picture into
  `#moreAiItems`, emptied at the top before any early return (a handover must not keep them).
- Box / Pen select stay in the Tools menu: `#toolButtons [data-tool]` binds tools, restores `lastTool` and feeds
  favourites, and the Tools button names the tool in hand.
- Browser checks that press a moved button open `#moreMenuBtn` first (Playwright will not click a hidden one).
- Run `node --test tools/toolbar-tests.mjs` (the menu itself) plus the usual suites.

## 🧹 📸 A cleaner Ask panel and a screenshot switch (v1.241.0)

Zhi Kai: the screenshot sometimes shows the answer; the instruction box should be obvious; the Ask panel and the
toolbar were cluttered (the toolbar's ⋯ More menu is its own change).
- **📸 Screenshot switch.** `prefs.aiSendShot` (default true, remembered). Off: `aiSendAsk(img, type, note, false)`
  adds `shot: false`, the glue swaps `LIVE_SHOT_SENT` for `LIVE_SHOT_KEPT` in the design prompt (auto mode appends it),
  and the composed question carries `imgHidden: true`. `cleanQuestion` keeps `img` + `imgHidden` (the teacher's board
  still shows it, `.vcThumbPrivate` + "🙈 Only you see this picture"); `questionForStudent` drops a hidden `img`.
  Every path that hands a picture to a student goes through `studentImageRef(q)`, and `onNeedImage` refuses refs in
  `privateImageRefs(session)`. A hidden picture with no words is no question (null / refused with a message). The
  manual composer has the same switch on its picture (`.vcShotSwitch`).
- **🎯 Instruction box first.** `.vcAiNote` sits at the top of ✨ AI send, with `AI_SEND_PRESETS` chips that toggle a
  phrase in or out (`aiSendNoteAdd` / `aiSendNoteDrop` / `aiSendNoteHas`, never touching the teacher's own words).
- **🧹 Folded.** ✨ AI send's settings (check first, AI marks, marks count, 🔒 lock) are `<details class="vcAiOpts">`
  with `aiSendSummary` saying them in one line; open state in `S.aiOptsOpen`. The manual composer is
  `<details class="vcOwn">` ("✍ Write my own question"), open when `S.ownOpen` or `composeHasContent(c)` — a loaded
  or half-written question is never hidden. In browser checks call `openFold(page, sel)` before using either.
- `live-book.js` shares the live class version. Run `node --test tools/live-class-tests.mjs tools/live-book-tests.mjs`;
  browser: `tools/live-class-check.mjs` (3b2).

## 🔎 Live class: tap your name or type it, matched with fuzzy matching (v1.262.0)

- Zhi Kai (18 Dec 2026): "When students join the live class, they can type their name or choose their name first. If they can't find their name, they type their name. Our system should be able to match it to the correct student with some flexibility. Use automatic fuzzy matching." This brings the class list BACK to tap (v1.247.0 removed it) beside the name box; the v1.247.0 rules below still hold for the account's own name.
- **Pure** (`live-class.js`): `nameTokens`, `jaroWinkler`, `wordScore` (exact, `NAME_NICKS` nicknames, prefixes, letters in order), `nameScore(typed, name)` 0..1 (order, spacing incl. neighbouring words joined, accents, a first name alone, "Amy T"), `rankNames(typed, people, {strict})` → `{rows, best, exact}`: `best` only when ≥ `NAME_AUTO` (0.9; `NAME_AUTO_STRICT` 0.97 for the account's filled-in name) AND `NAME_GAP` (0.06) ahead of the next — two Ethan Lims are never guessed between, "Javen" never auto-picks "Jayven …". Rows ≥ `NAME_SHOW` (0.72), this lesson's class first on a tie. `rosterPeople(lists)` = `roster`'s `students` (kind roster, `mine`) + `others` (kind makeup, `where` = lesson label), each child once.
- **Server**: `roster` also answers `accountId` = `accountRosterId(actor, account)` (the account's own link, '' for anonymous/unlinked). Nothing else changed: a tapped/matched child is sent as the old `{kind:'roster'|'makeup', id}` pick (no name → the roster name, or the account's name for its own child); a name nowhere on the list is `{kind:'account', name}` → a Trial (`g:<uid>`) the teacher sees tagged Trial (or the linked account's own child under that name).
- **Client** `paintFindName(pane, confirm, syncConfirm)` (the 'me' tab of `paintPick`): `.vcNameInput`, `.vcFindNote` (`ok` / `ask` / `new`, aria-live), `.vcNameList` of `.vcNameRow` buttons (`.on` + ✓ chosen, `.other` = make-up with "Make-up · <lesson>", `.new` = "➕ My name is not here: join as …"). Order of truth: a tap (`S.tapped`, kept until they type) → the account's own child (`S.accountId`, untouched box) → `rankNames` best ("✓ Found you") → near rows ("Which one are you? / Is this you?", Join off) → typed name (new student). The Join button always names who they join as. `S.people`, `S.accountId`, `S.nameMany`.
- Run `node --test tools/live-class-tests.mjs`, `npm --prefix functions test` and `node tools/live-class-check.mjs` (section 2: Amy's own row is chosen; S3 types "amy tn" → Found you, "ethan lim" → two rows wait for a tap, the make-up one says so, "My name is not here", Bella Koh joins as new). Needs the `ansKeyLiveClass` deploy for `accountId` (an older server just leaves nothing chosen).

## 🪪 Live class: the name is the account's, in a box the child may change (v1.247.0)

- Zhi Kai: "my student is javen but he says he has been given a nambe jayven lim zhi qiang … their account name should be their name in live lessons", then "Allow them a box to type their own name. but default is their account student name". The live name used to be the /office roster name of whatever entry was confirmed in a list (a remembered pick, a suggestion, a personal link left on a shared iPad).
- **Server** (`functions/live-class.js`): `accountOf(actor)` reads `studentProfiles/{uid}` (never for an anonymous actor) → `{name, profileName, officeId}`; name = profile name, else `guestName`, else the Google name. `accountRosterId` = the profile's (or token's) `officeId` when that child is enrolled, else ONE exact `matchRosterName`, else '' (anonymous: always ''). `whoIs` kind `'account'`: shown name = `typedName(pick.name)` (≤ `ACCOUNT_NAME_MAX`) || account name, else 400 `name_required`; no roster id → a trial `g:<uid>`. A pass/PIN keeps its roster identity but its NAME is the typed one, or the account name only when the pass is the account's own child (`ownId`), else the roster name. `roster` and `pass` answer `account` (and `me.listName`).
- **Client** (`live-class.js`): the join card's tabs are 'My name' + '🔢 PIN'; the name list, search, Make-up and Trial tabs are gone. One `.vcNameInput` (maxLength 60) filled from `S.accountName` unless `S.nameTyped`; `.vcConfirm` reads "Join as <name>" and is disabled empty; Enter joins. `paintMe` (a personal link) has the same box (`S.meName`; typing cancels the auto join). `strangerPass(account, listName)`: `checkPassCode` forgets a remembered link whose child is not this account's. The tile, messages, answers, reports and recordings all use the token's `who.name` — never pick a second name on the client.
- Run `node --test tools/live-class-tests.mjs`, `npm --prefix functions test` and `node tools/live-class-check.mjs` (CI: Amy's box says her profile name, empty disables Join, an anonymous phone types Bella Koh, the "is it really you?" takeover). Needs the `ansKeyLiveClass` deploy.

## 🔤 Live class MCQ options wrap (v1.238.0)

- Every option on the question card is a `.vcBtn` (nowrap, centred), and the start card's settings reuse the names
  `.vcOpts` / `.vcOpt` (flex-wrap, a top border) later in live-class.css. Both reached the card: the letter sat alone
  and the words ran on one line off the card. `.vcQ .vcBtn.vcOpt` / `.vcQ .vcOptText` / `.vcQ .vcOpts` beat them by
  specificity; keep any new option style scoped under `.vcQ` and at least that specific.
- Pure `optionsLong(options)` (> `OPTION_LONG_CHARS` 34) adds `.vcOptsLong` = one column, also in the tablet Student
  view. Table options (`.vcOptsTable`) keep their grid. Run `node --test tools/live-class-tests.mjs tools/option-table-tests.mjs`.

## 📝 Recording summaries with timestamped moments (v1.236.0)

- **`lesson-summary.js` / `.css`** (`window.LessonSummary`: `pure`, `paint`), loaded by index.html AND videos.html.
  `pure.cleanSummary(raw, durationMs, meta)` is THE ONE DOOR (a model reply or a stored file → `{v, title, summary,
  points, moments:[{t ms, l, n}], at, engine, model, source, dur}`; moments sorted, inside the recording,
  `LIMITS.minGapMs` apart, ≤ `LIMITS.moments`). `parseStamp` never guesses, `transcriptText` shortens a long lesson
  EVENLY (never drops the end), `cuesFromGemini` puts a piece's times on the whole lesson's clock, `piecePlan`
  (`GEMINI_PIECE_S` 240 s at 16 kHz = ~10 MB base64 per request), `plan(trigger, ctx)` decides auto runs
  (`lesson` / `open` / `manual`; a failure is never retried by itself), `momentIndexAt` (slack > `LEAD_IN_MS`, or the
  moment just tapped unlights during its lead-in), `seekSeconds`. `paint` is textContent only.
- **Glue** between `📝 Recording summaries — glue` and `End recording summaries glue` (after End lesson captions).
  `recSumHost(a)` = `a.lessonRecording` or a `liveClassVideo` pill in our bucket; fields `summaryUrl` /
  `summaryPath` / `summaryAt` live there. File = `pdf-annotator/lesson-recsum-<annId>-<hash of media path>.json`
  (keyed to the RECORDING; `recSumRecover` re-finds it by path when the attach was interrupted).
  `recSumRun` (one job, `recSumJob`; teacher, never practice): captions (`recSumCaptionsLoad`) → else
  `recSumHear` = whisper on the teacher's key → on ANY failure `recSumHearGemini` (`window.askGeminiMedia`, in the
  module: Gemini alone with inline audio, `recSumDecode` 16 kHz mono, `RECSUM_PARALLEL` pieces, one retry each) →
  heard words saved as captions (`recSumSaveCaptions`, only when there were none) → `recSumWrite` through
  `window.askGemini` with `aiGrounding('teach')` → file → attach via `recSumLiveAnn` (same worksheet only).
  Failures land in `recSumFails` and the panel's ↻ Try again.
- **Triggers**: `recSumAfterLesson(job)` at the end of `lessonSavePending` (uses `job.blob`, waits while
  `lessonBusy()`), `recSumSweepSoon(id)` at the end of `openSavedDoc` (≤ `RECSUM_SWEEP_MAX`, recordings ≤
  `RECSUM_OPEN_DAYS` old and ≤ `RECSUM_AUTO_MAX_BYTES`), `recSumRoleChanged` from `lessonRoleChanged`. Switch:
  `polymath.recSum.auto` (`lessonPrefGet`).
- **UI**: `#recSumBtn` on `#lessonPlayer`, `#recSumPanel` (allowed through the playback blocker, whose keydown
  branch closes it on Escape), `recSumReplayOpen` / `recSumReplayClose` in `lessonPlay` / `lessonExitPlayback`;
  `recSumPopAttach(pop, a, vid)` in `openVideoPop` for live class videos. `recSumFill` is the one body (summary /
  working / failed / none + teacher buttons).
- **video-playlist.js**: `summary` on lesson items, and `captions` / `summary` on a live class `file` item in our
  bucket (optional, so older lists keep their hash). videos.html `showSummary` / `hideSummary` (`#vpSum`).
- Run `node --test tools/lesson-summary-tests.mjs` (pure rules + the glue in a vm: ChatGPT refused → Gemini listens
  → filed on the recording, captions reuse, failure + Try again, teacher/practice gates, recovery) and
  `node tools/lesson-summary-check.mjs` (real Chromium: the replay panel, seek, Escape, student/teacher, videos.html
  seek and phone; in CI).

## 🔀 Separate classes: one worksheet, one class (v1.235.0)

- Zhi Kai: "why is the wed worksheet synced with monday. i duplicated for convenience only. i want different answer
  key and recordings and live class for them". Everything a class leaves (writing = the answer key, `answerKeys`,
  lesson / live class pills, `doneDocs`) is ON the `pdfAnnotator` doc, so two classes listing one doc, or a copy that
  started with the other class's writing (cer Duplicate class before online v1.25.0), share all of it.
- **`class-separate.js`** (`window.ClassSeparate`: `pure`, `create(env)`). A FAMILY (`familiesOf`) = one doc in two
  `onlineCourses` lists, or an original and its `onlineCopiedFrom` copies (≤ `FAMILY_MAX_DOCS`). `planFamily` gives
  every class ONE doc: each annotation goes to the class whose lesson it was made in (`annTime`: the `newAnnId`
  base-36 time or a recording's `ts` → `ownerOfTime`, Singapore weekday + lesson hour from the lesson clock's
  3/5/7pm and 9/11am/1pm, `NEAR_HOURS`), writing outside any class's day stays (a copy's COPIED writing goes back to
  the original's class), `answerKeys.<day>` go by weekday (`ownerOfDay`), never a `manual` key's day replaced, the
  removed ones kept under `answerKeysSeparated`; a shared doc stays with its `onlineCourseId` class and every other
  class gets `newDocFields` + `courseSwap` (same place in its list, `currentDocId`/`nextDocId`/`doneDocs` moved).
  Keys are rebuilt (`akoPublishDoc`) only when writing or recordings changed.
- **Never lose anything**: `clsepApply` writes `backupPayload` to `backupPath` (`pdf-annotator/lesson-separate-…json`,
  the teacher-only `lesson-` rule) BEFORE any write, copies old key PDFs (`clsepCopyFile`), refuses while
  `lessonBusy()`, `faFlush`es and reopens the open doc (`openSavedDoc`), writes through `writeAnnotations` with
  `clsepAnnCtx`. A moved recording carries `lessonRecording.fromDoc`; **`lessonRecordingDocId(a, id)`** is what both
  manifest checks ask, so it still replays. Never delete a doc, file or key entry here.
- Glue between `🔀 Separate classes — glue` and `End separate classes glue` (`clsepTeacher` in every handler,
  `clsepScan` / `clsepAutoScan` once per visit, `clsepKeep` = "keep as is" remembered per family signature in
  `polymath.classSeparate.clean.v1:<uid>`), `#classSeparateBtn` (Print & PDF menu, `TEACHER_TOOLBAR_IDS`),
  `clsepRoleChanged` in `applyRoleUI`. The window and notice write with textContent only.
- cer online v1.25.0 stops new ones: Duplicate class copies clean (`dup.withAnswers` off), Browse copies a doc taught
  in another lesson time (`Core.otherLessonTime`).
- Run `node --test tools/class-separate-tests.mjs tools/class-summary-tests.mjs tools/export-tests.mjs`,
  `node tools/recording-ui-tests.mjs` and `node tools/check-syntax.mjs`.

## 💬 Live class: the Message button and teacher-only messages (v1.233.0)

- **Pure** (`live-class.js`): `msgDestinations(role, who, teacherId, present)` is the ONE place recipients are chosen
  (a student → `[teacherId]` only, a `t:` identity or nothing; the teacher → one `r:`/`g:` child, or every child
  here for `CHAT_ALL`); `hearsFrom(myRole, fromIdentity)` is the ONE gate, the first line of `onData`, BEFORE the
  `img` branch (a picture used to be assembled from anyone). Never add a second `fromRole` check or a send that
  skips `msgDestinations`. `quickMsgPlace(anchor, view, w, h)` (below → above → over, clamped, middle with no
  anchor), `msgPillWords(name, unread)`, `QUICK_MSGS` (shared by the quick box and the Messages tab).
- **The tile**: `t.msg` = `.vcTileMsg` (blue, labelled, top right, never hidden until hover), painted by
  `paintTileMsg` (orange `.hot` with "n new"); the mark badge moves to the top middle on teacher tiles. 💬 is NOT in
  `paintTileCtl` any more. `.vcTileUnread` is gone.
- **The quick box** `.vcQmsg` (NOT `.vcQuick`, which is the Ask tab's row) inside `S.win`: `openQuickMsg(identity,
  anchor)` (teacher only, a second press closes), `closeQuickMsg` (keeps the draft per child), `quickSend` (clears
  only the text it sent), `paintQuickMsg`, `placeQuickMsg` (from `layout`). Escape closes it first; `disconnect`
  closes it; `onChat` repaints it and counts it as read. Also opened by `.vcAnsMsg` on an answer and on a hand.
  The bar's `vcMsgCtl` opens Messages at `firstUnread()`.
- Run `node --test tools/live-class-tests.mjs` and `node tools/live-class-check.mjs` (blue labelled button on every
  tile, box beside the tile and inside the window, focus, send, only Amy, quick line, reply in the box, never on a
  classmate's screen, Escape, the whole conversation).

## 🎯 ✨ AI send by type, with an instruction (v1.232.0)

- **Pure** (`live-class.js`): `AI_SEND_TYPES` (`auto` / `mcq` / `open` / `cloze` / `tf`), `aiSendTypeClean`,
  `aiSendNoteClean` (≤ `AI_SEND_NOTE_MAX` 400), `aiSendAsk(img, type, note)` (what `env.readQuestion` gets),
  `tfIndex`, **`designedQuestion(raw, type)`** (the one door from a reply: `auto` = `questionFromAi` unchanged; the
  chosen type WINS — an MCQ with no options or a reply with no statement/answer is null, refused in words, never sent
  as something else), `aiSendWaits(type, review)` (a `cloze` ALWAYS waits in the composer for the teacher's taps;
  `gapPick` from `pickKeywords(model, keywords)`). Prefs `aiSendType` / `aiSendNote`.
- **True or false is `kind:'mcq'` with options `['True','False']`**, never a new kind: the server, the student card,
  the lock, automatic marks and the record already know MCQ. `q.design` (cleanQuestion, only with `ai`) tells the
  board "Designed by …"; `questionForStudent` never sends it.
- **The cropped picture goes with every type** (`img: img, … photo: true` in `aiSendStart`).
- Window: `.vcAiTypes` / `.vcAiType[data-ai-type]` (NOT `.vcSeg`/`.vcSegBtn`: the browser check's composer selectors
  would meet them), `.vcAiNoteInput` (a textarea inside `.vcAsk`: select the composer's own with
  `textarea:not(.vcAiNoteInput)`).
- Glue `liveClassReadQuestion(ask)`: `auto` → `LIVE_READ_SYS` as before; otherwise `LIVE_DESIGN_COMMON` +
  `LIVE_DESIGN_TYPE[type]` (+ the option-table rule for mcq), `aiGrounding('answer')`, the page's key, and the
  instruction as DATA (`liveClassDesignNote`).
- Run `node --test tools/live-class-tests.mjs` and `node tools/live-class-check.mjs` (section 3b2).

## 📄 Every lesson leaves an answer key (v1.231.0)

- **Pure** (`live-class-filing.js`): `lessonKeyPlan(courses, clock, now, keyDays|null, {days,max})` = every lesson of a
  non-archived class that ENDED in the last `LESSON_KEY_DAYS` (7) days → `{docId, day, courseId, start, end}` (the
  worksheet from `courseDocAt` at the lesson start, so a worksheet finished in that lesson is still that lesson's),
  skipping a worksheet whose `answerKeys` already has that day or a LATER one; newest first, `LESSON_KEYS_MAX`.
  `taughtToday(courses, docId, clock, now)` = today's SG day when a class's lesson today (from an hour before it) is on
  this worksheet. Uses `LessonClock.lessonsBetween` / `lessonOn` / `sgDayKey`.
- **Glue** (in the `📮 Live class filing — glue`, `📄 EVERY LESSON LEAVES AN ANSWER KEY`): `lessonKeysSweep` (on
  `lcfChain`, after `liveClassFileSweep` in `liveClassFileSweepSoon`, and `lessonKeysSoon`'s 10-minute interval) reads
  the candidate worksheets, skips blank ones / other owners, and builds through `lcfKeyFor` (the open worksheet via
  `akoPublish('class')`, others headless via `akoPublishDoc`, which now returns `skip:blank` for no annotations).
  `lcfKeysDone` remembers what is settled per uid. `akoContext.classToday` = `lcfClassToday(currentDocId)`, and
  answer-key-online.js `dayFor('save')` treats it as a class day (a NEW day's key, not last week's overwritten).
- Run `node --test tools/live-class-filing-tests.mjs tools/answer-key-online-tests.mjs` and
  `node tools/live-class-filing-check.mjs` (now in Asia/Singapore time).

## 📮 Live class filing, answer keys online, worksheet done (v1.230.0)

- **`live-class-filing.js`** (`window.LiveClassFiling.pure`): `plan(rec, courses, clock)` finds the class of the record's
  `slot` (`coursesFor`, `slotParts`, `labelHints`) and the worksheet it was on at `startedAt + SETTLE_MS`
  (`courseDocAt` via `LessonClock.courseNow`); `needsFiling(rec)` (no `filed`, an older `VERSION`, or a `videos` id
  not in `filed.videos`); `pillAction` / `withoutPill` move a `liveClassVideo` pill; `filedRecord` is what is written
  back as `rec.filed`. `SWEEP_DAYS` 14.
- **Glue `📮 Live class filing — glue`** (after End live class glue): `liveClassFile(epoch, opts)` (serialised by
  `lcfChain`) → `lcfFileNow` waits for `onlineCoursesReady`, attaches the pill to the planned worksheet, detaches it from
  any other (`liveClassDetachVideo`), `faFlush` when the open doc is touched, then `lcfKeyFor` (open doc:
  `akoPublish('class', {classDay})`; otherwise `akoPublishDoc(docId, day)`, which builds the key headlessly from
  `onlinePdfBytes` with the SAME fingerprint recipe and `buildAnnotatedPdf({src})`). Triggers: `liveClassRecSaved`
  (force), `liveClassSaveSession` with `endedAt` (`liveClassFileSoon`), `liveClassRoleChanged` (`liveClassFileSweepSoon`,
  once per uid, deferred while `lessonBusy()`). Demo records are never filed.
- **answer-key-online.js**: trigger `class` files under `ctx.classDay` and is never blocked as not-online; `save` uses
  the newest filed day. `manualDays` are never replaced. `buildAnnotatedPdf` labels go through `winAnsiSafe` (a 🎥
  threw "WinAnsi cannot encode" and killed the whole PDF).
- **videos.html** reads `pdfAnnotator/<ws>.answerKeys` over Firestore REST (`P.answerKeyDocUrl`, `P.newestAnswerKey`,
  `keyPdfUrlOk`) and links the PDF itself. Never link the app from it.
- **The lesson clock now waits for done**: `doneDocs[id]` (true or a timestamp) on `onlineCourses/{id}`; `isDone`,
  `doneFrom`. Lessons ending while the current worksheet is not done are waiting; one move consumes them all. The
  clock is byte for byte cer `online/lesson-clock.js` = `shop-function/functions/lesson-clock.js` = the inline copy
  here (two-space indented). Change all three together.
- **`worksheet-done.js`** (`window.WorksheetDone.pure`: `check`, `isAnswerMark`, `questionPagesOf`, `classesOn`,
  `writeFor`, `sayWhy`) + glue `✅ Worksheet done — glue` (`wsDoneCheckNow` after both saves and a ★ toggle) writes or
  deletes `doneDocs.{docId}` on each started class whose current worksheet this is.
- Run `node --test tools/live-class-filing-tests.mjs tools/answer-key-online-tests.mjs tools/video-playlist-tests.mjs
  tools/online-tests.mjs`, `node tools/class-queue-check.mjs` and `node tools/live-class-filing-check.mjs`.
## 😀 Live class: Zoom's basics, and 📒 every child's live record (v1.229.0)

- **Pure** (`live-class.js`): `REACTIONS`, `STATUSES` (`cleanStatus`, `statusTally`); `VIEWS` (`cleanView`),
  `galleryOrder`; `talkingWords`; `keyAction` (Alt+A/V/Y/H, Space = push to talk, never while `typing`);
  `deviceRows` / `cleanDeviceId`. Prefs gain `view`, `camId`/`micId`/`spkId`, `ptt`.
- **There is ONE chat: v1.228.0's messages** (`session.chat` keyed by identity, `t:'msg'`, `paintChat` /
  `paintChatBox`). An earlier draft of this round had a second, class-wide chat; it was taken out when #273 landed,
  and the test fails on `chatRoute(` / `t: 'chatlog'` / `cleanChats(` coming back. Alt+H = `toggleChat` (the
  teacher's Messages tab, the child's box). Reactions (`onReact`, rate-limited) and status (`onStatus`,
  `clearStatuses`) are relayed by the teacher's device. Devices change with `room.switchActiveDevice` (never by
  leaving the call). Everything is textContent.
- **One door per device**: `setMic` / `toggleCam` (bar, Alt+A/V and Space) refuse a student `myPerm` says no to, so a
  key never gets round the 🔒 lock the button shows.
- **📒 The live record**: pure `learnRows(session, identity)` (every question meant for the child while there;
  `m` correct/partial/wrong/none, `by` teacher/ai/key — the teacher's confirmed mark wins, else Chung GPT's, else
  the key's, so the automatic marks feed it) / `isMistake` (never a `pred`) / `learnPlan` (no demo, no teacher, no
  `g:demo-n`) / `learnPrint` / `learnBatches` / `cleanLearnRow` (the one door to read a filed row) / `bookRows` /
  `bookDocIds` (`office-<fam>-<child>` + the joined uid) / `booksMerge` / `revisitList` / `revisitCompose`
  (`from:'book'`) / `mirrorOf` / `bookSummary`. The window: `learnSync(force)` (every `LEARN.everyMs` from
  `teacherTick`, on any `setEntry`, and forced by `endClass`), `paintLearnNote` (reports), `paintRevisit` (Ask tab,
  `env.loadBooks` = glue `liveClassLoadBooks`). `DEMO_OFF` includes `learn`; `demoEnvOf` blanks `loadBooks`.
- **Server** (`functions/live-class.js`, action `learn`, TEACHER_ACTIONS, `LIVE_CLASS_LIMITS.learnBytes`):
  `learnLesson` (epoch, slot, label, sub, lvl), `cleanLearnRow(r, lesson)` (a row of ANOTHER epoch is refused),
  `mergeLiveBook` (rows keyed `<epoch>-<qid>` REPLACE, newest `LEARN_LIMITS.rows` kept; `lessons` summaries;
  `liveMistakes` rebuilt from the book in Study Buddy's mirror shape with `src:'live'`, a `done` flag kept). An `r:`
  child is filed on `studyUid(rosterId)` (made from /office via `studyProfileDoc` when missing) and on their joined
  uid when that record exists; a `g:` child only on an EXISTING record (never `trial-`); returns `{filed, skipped,
  records}`. Arrays only, so a merge write replaces them whole.
- **The teacher's view**: `live-book.js` / `.css` (`window.LiveBook`: `open`, `count`, `asked`, `pure`), the
  `🎥 Live (n)` button in `studentAdminRow`, teacher only (refused in `open`), reads only, textContent only, keys stop
  at `.lbBack`. ✏️ Practise opens `LoPractice.open` with one group per lesson of `mirrorRow`s
  (`LoPractice.norm(rows, '', 'mirror')`).
- **Not here** (other repos): Study Buddy (polymathlc/tutor), the Science portal (cer) and /online do not read
  `liveMistakes` / `liveBook` yet.
- Run `node --test tools/live-class-tests.mjs tools/live-book-tests.mjs`, `npm --prefix functions test` and
  `node tools/live-class-check.mjs`. Needs the `ansKeyLiveClass` deploy.

## 🎛 Live class: answer lock, automatic marks, per-student permissions, messages (v1.228.0)

- **🔒 Lock**: `q.lock` (seconds, `cleanLockSecs`, `LOCK_CHOICES`, default `prefs.lockSecs` 10) survives `cleanQuestion` /
  `questionForStudent`. The child's card (`drawStudentCard`) shows `.vcLockHint` before sending and a `.vcLock` countdown
  after (`studentLockLeft` / `lockUntilFor`); once locked the card is closed. The teacher's `recordAnswer` asks
  `editLocked(q, had, msg, t)` — the change's `at` against the FIRST answer's `firstAt`, both on the child's clock, plus
  `LOCK_GRACE_MS`; else receive times — and acks `{locked:true, kept}`. Never time it on the teacher's clock alone: a
  slow wifi would lock a child out of an answer they changed in time.
- **✨ Automatic marks**: `autoCountPlan(session, q, t, aiOn)` (pure) is the ONE decision: only `entryFinal` answers, never
  `held` (the teacher touched it), confirmed, predict, or still waiting for the AI (`aiStillComing`; an `aiFail` falls
  back to the key). `autoCount` sets `ok` + `by` and sends `{t:'mark'}`; it runs on a 1 s tick (`autoTickStart`), after AI
  results, on close and reveal. `prefs.autoCount` (default true) off = the old Confirm flow. `setMark` holds the mark;
  the same tap again clears `held` and gives it back to the automatic mark. Only confirmed marks still leave the device.
- **🎛 Permissions are the server's** (`functions/live-class.js`, action `allow`, teacher only, demo-aware):
  `state.perms[identity] = {mic, cam}` and `state.classPerms` (`applyPermChange`, `permAllowed`: the student's own choice
  first, then the class lock). Tokens carry `sourcesFor` → `canPublishSources` (empty = `canPublish:false`); a live change
  mutes the now-disallowed tracks (`MutePublishedTrack`) and calls `UpdateParticipant`. The window's `setPerm` /
  `muteNow` / `letSpeak` / tile strip (`paintTileCtl`), People rows + `classControls`, the bar's `vcMicLockCtl`. The
  student's `myPerm` reads LiveKit's permissions plus `{t:'perm'}` and shows a 🔒 button that explains instead of failing.
  `.vcPvOpen > .vcGrid` pads the tiles beside an open Student view so the controls are never under it.
- **💬 Chat**: `session.chat[identity|'*']` lines `{id,f:'t'|'s',x,at,all}` (`cleanChat`, `chatAdd`, `CHAT` caps), the
  💬 Messages tab (`paintChat`), the child's `.vcChatBox` (`paintChatBox`), `{t:'msg'}` both ways, the last `CHAT.rejoin`
  lines in the rejoin state. A reply repaints the Messages tab even while the teacher types (draft and focus kept).
- Run `node --test tools/live-class-tests.mjs`, `npm --prefix functions test` and `node tools/live-class-check.mjs`
  (sections 3–3c run with automatic marks OFF to keep the Confirm flow covered; 3d checks the lock, automatic marks,
  tile controls, the class lock and messages). Needs the `ansKeyLiveClass` deploy.

## 🎟 Tapping your name is the whole sign-in: no sign-up from ANY layer (v1.237.0)

- Zhi Kai (third time asking): "after logging into ans key app by just using the click my name options, it should grant
  immediate access and there should be no asking for sign up." v1.234.0 only closed Ans Key's own profile window. The
  sign-up the child still met was the **shared student-access pop-up** (`<script … cer/student/access-gate.js?v=…
  data-app="anskey">` at the end of index.html): it asked every non-anonymous, non-staff account for the parent's name
  and email, and a name pass (`office-…` / `guest-…` custom token) is exactly that. Gate **v1.3.0** (polymathlc/cer)
  has `isCentrePass(user)` (same two uid patterns as `guestUidLike`) and never asks one; phase `pass`.
- **Keep the gate's `?v=` at 1.3.0 or later** (GitHub Pages caches the old file otherwise). The uid patterns live in
  THREE places that must agree: `guestUidLike` here, `CENTRE_PASS_RES` in the gate, and what `functions/live-class.js`
  mints (`studyUid`, `guestUid`). `tools/guest-signin-tests.mjs` checks all three (the gate when cer is checked out
  beside this repo). A new kind of name pass means a pattern in all three.
- `openProfileModal` also turns an ANONYMOUS account (a live class joined by name, an ended share link) to 👋 Guest
  sign-in instead of the registration window. It stays the ONE door to `#profileModal` (tested).

## 🎟 A guest is never asked to register (v1.234.0)

- Zhi Kai: "After guest sign in they are still asked to register." The "set up your profile" window opened whenever the
  `studentProfiles` read came back empty, refused or with no level. **`openProfileModal` refuses any `guestUidLike` uid**
  (`office-…` / `guest-<yyyymmdd>-<hex>`, synchronous: the claims arrive later), and `loadStudentProfile` fills a guest's
  incomplete row with `guestProfileMerge(row, guestProfileFallback(uid))` — the `me` the server returned, kept by
  `guestProfileKeep(res)` in sessionStorage (`polymath.guestProfile.v1`) BEFORE `signInWithCustomToken`; nothing at all
  becomes P5 / both (P3 science). Never written back: the server owns the row.
- Server: `guestEnterRoster` gives a child /office has no level for the lesson's level (`slotLevelSubject`), else P5.
- Run `node --test tools/guest-signin-tests.mjs`, `npm --prefix functions test`, `node tools/guest-signin-check.mjs`.

## 🔑 Guest password (REMOVED in v1.255.0) and no registration for guests (v1.227.0)

- **The password is gone (v1.255.0)**: `guestApproval`, `guestCodeCheck`, `GUEST_CODE_*`, the tickets and `guestCodeTries` were removed; the teacher approves each request instead (see 🙋 v1.255.0). The rest of this section still holds.
- **My Hero** (`hero-service.js` `isGuestToken`, `hero-repository.js` `guestOwns` / `guestView`): a custom token with
  `guest`+`officePass` (`office-…`) or `guestPass` (`guest-<yyyymmdd>-<hex>`) is an actor with `guest: true`. A guest
  `claim` is approved at once as `accounts/{uid} = {studentId, status:'approved', guest:true}` and NEVER writes
  `profile.claim` (the child's Google account can still claim it); `me` / `configure` accept `guestOwns`; `cancelClaim`
  drops the guest's account doc; `catalog` says `guest: true` and `student-heroes.js` lets every name be picked
  (`guestSlotGuess` preselects the lesson). Ordinary pupils still wait for approval.
- Run `npm --prefix functions test`, `node --test tools/guest-signin-tests.mjs` and `node tools/guest-signin-check.mjs`.

## 👋 Guest sign-in for a lesson (v1.226.0)

- **Server** (`functions/live-class.js`, action `guest`, NOT a teacher action): ops `list` / `enter` / `add`. The
  lesson is `guestLesson` = the open class's slot while its door is open, else `guestSlotNow` (Singapore clock,
  `earlyMin` before start → `GUEST_AFTER_MIN` after end, the LATER lesson where two meet, only `taughtSlots`).
  Outside a lesson `list` returns no names (`guestNextToday` says when). Names only (`guestListRows` from
  `rosterLists`). `settings.guestOn` (default true, `cleanSettings`) switches it off.
- `enter` a roster id → `studyProfileDoc` onto `studentProfiles/office-<family>-<child>` (`studyUid`, Study Buddy's
  account) + `guestMarkHere` (a `here` mark `by:'guest'` in `officeSettings/attend-<day>.marks`, never over a hand
  mark) + `createCustomToken(uid, {officePass, officeId, guest:true})`. `add` a typed name: `matchRosterName`
  (exactly one enrolled child = that child; two = `name_ambiguous`, never guessed), else a temp in
  `ansKeyLiveClassState/guests` (`cleanGuestDoc`, reset each day, `GUEST_TEMPS_MAX`, `GUEST_ADDS_PER_UID` per
  device) with `guest-<yyyymmdd>-<hex>` uid, `guestProfileDoc` (lesson's level/subject, `guest:true`), the walk-in
  under `attend.guests[slot]`, claims `{guestPass, guestName, guestDay}`.
- `identify` reads `officeId` / `guestName` off the token; `roster` returns `suggest` / `suggestTrial`, which
  `live-class.js` `loadRoster` preselects.
- **Ans Key**: `guest-signin.js` / `.css` (`window.GuestSignIn`: `pure`, `create(env)`), textContent only, keys stop
  at `.gsBack`, capture Escape. Glue between `👋 Guest sign-in — glue` and `End guest sign-in glue`
  (`guestSignInAvailable` / `Here` / `Sync` / `RoleChanged` / `Token` / `Out` / `Open` / `Init`), `#emptyGuest` on
  the start screen, 👋 Guest in the signed-out `renderAuthArea`. **`guestSignInToken` deletes the throwaway
  anonymous account, sets SESSION persistence, THEN `signInWithCustomToken`** — a shared iPad must never reopen on
  the last child; `guestSignOut` puts LOCAL back. Never offered on a share link or to a signed-in account.
- Run `node --test tools/guest-signin-tests.mjs tools/live-class-tests.mjs`, `npm --prefix functions test` and
  `node tools/guest-signin-check.mjs`. Needs the `ansKeyLiveClass` deploy.

## 🖥 Live class: the teacher big on a student's screen (v1.225.0)

- `studentWinBox(vw, vh)` (`STUDENT_WIN`) is a student's first window (two thirds of the screen, up to 980 × 740).
  It is remembered under `STUDENT_WIN_KEY` (`polymath.liveClass.win.v2:student`), a NEW key so the old half-size
  box is retired once; the teacher and demo windows keep `WIN_KEY`.
- The teacher's camera beside a shared worksheet (`.vcPip.vcPipSized`, students only: `buildPipControls`) is
  `prefs.pipW`, a FRACTION of the stage width (`cleanPipFrac`, `PIP.def` 0.34, `min`…`max`). `pipWidth` is the one
  place it becomes pixels (floor `PIP.minPx`, never wider than the stage or taller at 16:9); `sizePip` applies it
  (layout, window resize, a stage ResizeObserver) and sets `--vc-pip-w` so `.vcStrip` keeps clear of it.
  `pipDragFrac` projects a drag of the ⇱ corner onto the diagonal (an edge pull still resizes), `pipStep` is
  − / + and the double-tap toggle. Controls are not videos, so layout's video clean-up leaves them alone.
- Run `node --test tools/live-class-tests.mjs` and `node tools/live-class-check.mjs` (Amy's window > 800px,
  the camera starts > 200px, + grows it, a corner drag shrinks it, remembered, stays in the stage).

## 👁 Live class: Student view (v1.224.0)

- **ONE card renderer**: `drawStudentCard(q, V, keepDraft)` in `live-class.js` draws the question card for BOTH the
  child's pop-up (`paintQuestion` → `studentView()`) and the teacher's preview (`paintPreview` → `previewView()`).
  A view `V` = `{questions, mine, images, repaint, submit, hide, done, camera, preview}`; the card reads nothing
  from `S.*` (the test fails on `S.mine` / `S.images` / `S.questions` / `S.qLayer` / `S.popMin` / `S.draft` inside
  it) and takes no focus when `V.preview`. Never draw a second copy of the card.
- **The preview is the child's shape**: pure `previewShape(q, revealOf(q))` = `cleanQuestion(questionForStudent(q))`,
  closed when closed, `revealed` only once shown. `previewPick(questions, pin, draftQ)` (draft → pin → newest open →
  newest), `previewStep` (◀ ▶; past the newest = follow), `previewStatus`, `previewMarkWord` (`autoMark` in words).
- **A teacher's try is never an answer**: `previewView().submit` writes only `S.pv.mine` (no `send`, outbox, session
  or `setEntry`; tested). `S.pv` resets with the session. `paintSide` repaints it (`paintPreview(true)` keeps an
  answer being typed in it). `sendQuestion` unpins it and drops the draft. Composer `👁 See it as a student`
  (`previewDraft`, picture under `PV_IMG`), bar `👁 Student view` (`prefs.studentView`, default on; `pvSize`
  phone 340 / tablet 520). `.vcPv` is the stage's left column (`top`/`bottom` 12px): the teacher's camera keeps
  the bottom-right. No server change.
- Run `node --test tools/live-class-tests.mjs` and `node tools/live-class-check.mjs` (draft preview with picture,
  follows the push, same options as Amy's screen, no answer while open, a try is not on the board, answer shown,
  ✕ / 👁 toggle).

## 🧪 Live class: Demo mode (v1.223.0)

- **Server** (`functions/live-class.js`, action `demo`, TEACHER_ACTIONS): ops `status` / `open` / `token` / `join` /
  `close` on `ansKeyLiveClassState/demo` — its OWN state doc and room (`DEMO_ROOM_PREFIX` + epoch + random), never
  `main`, never the public mirror `liveClassRooms/main`, no slot, no gate, no attendance, no catch-up mail. Demo
  students are the teacher's own account with `g:demo-<n>` identities (`demoIdentity`, seats 1…`DEMO_STUDENTS_MAX`).
  `mute` / `remove` / `readmit` take `demo: true` to act on the demo room. A student's `status` carries no `demo`.
- **`demoEnvOf(base)` in live-class.js is THE one place a demo differs**: open/token/close → `demo` ops, `DEMO_OFF`
  actions refused, the record/photos from `base.demo` (the glue's `liveDemoStore`), and award / parentEmails /
  sendEmail (except `test: true`) / progress / absences / slots / guessSlot neutralised; the recorder wrapper marks
  every job `demo: true`. Never let a demo reach a real env hook — a demo point or parent email is a real one.
  `saveNow` refuses a session whose `demo` flag differs from the window's.
- **Demo students on this page** are second `create()` instances (`env.demoSeat`, window `vcWinDemo<n>`, `quiet`
  pref = their audio muted, camera off), at most `DEMO_HERE_MAX`; `demoHere(name)` (the glue's `?live&demo[=Name]`,
  teacher only) starts its seat search at `demoAwaySeat` so another tab never takes this page's seat.
- **Recordings**: `live-class-record.js` files a demo job under `DEMO_DOC_ID` `livedemo` (`docIdOf`, `partName(id,i,docId)`),
  never notes a worksheet. The glue's `liveClassRecSaved` sends a demo job to `users/{uid}/liveDemo/{epoch}.videos`
  only and returns before `liveClassAttachVideo`. `liveDemoRemove` deletes only `liveDemoPathOk` paths;
  `liveDemoSweep` (the window's `sweepDemo`, once a visit) deletes demos older than `DEMO_KEEP_DAYS` (7).
  The bucket's shared read rule still applies to the file (a URL nobody is given).
- Run `node --test tools/live-class-tests.mjs`, `npm --prefix functions test` and `node tools/live-class-check.mjs`
  (section 6: demo card, start, mirror unchanged, a student refused, a student window on the same screen, another
  tab, End demo, the record and the recording filed apart). Needs the `ansKeyLiveClass` deploy.

## 🎙 Live class: speech → question, 🔮 Predict cards (v1.222.0)

- **The transcript is the window's** (`live-class.js`, the 🎙 `talk` tab, `talk*` functions): engine `ai` records a
  CLONE of the teacher's own LiveKit microphone track (never a second `getUserMedia` on an iPad: one capture at a
  time), cut at pauses by pure `chunkStep` (`TALK.minChunkMs`…`maxChunkMs`, `pauseMs`, `level`; a piece with no voice
  is DROPPED, never sent — cost and invented words), at most `TALK.inFlight` at once, through `env.transcribe` (glue
  `liveClassTranscribe`: OpenAI transcriptions, `LIVE_TALK_MODELS` in order, `language` = `LIVE_TALK_LANG` 'en' and
  `LIVE_TALK_PROMPT` — never drop the language, whisper hears Malay). `TALK.failMax` failures fall back to engine
  `web` (SpeechRecognition, en-SG then en-GB). A muted class mic pauses it. The Zoom room sound is never transcribed.
- **`S.talk` is a list of `cleanTalkSeg` `{id,t,e,x,src}`**, merged only by `talkAdd` (dedupe, time order,
  `trimTalk` to `TALK.keepChars` / `lines`), saved on the lesson record (`cleanTalk` is the door both ways).
  `talkWindow(list, {ids, minutes, now})` picks what a question is made from.
- **Making a question**: `makeAsk` (pure) → `env.makeQuestion` (glue `liveClassMakeQuestion`: `LIVE_MAKE_SYS`,
  `aiGrounding('answer', {q})`, the key context; the transcript goes in as DATA, the instruction wins) →
  `madeQuestion(raw, ask)` (the one door: MCQ asked for and not given = null; `from` 'talk'|'typed'; `predict`) →
  `sendQuestion`, or the composer when `prefs.aiReview`. Teacher only (`wheelTeacher()` in `liveClassCanTranscribe`).
- **Predict cards**: `q.predict` (not cloze) / `q.again` (the first round's id) / `q.from` survive `cleanQuestion`;
  `questionForStudent` sends the flags only. An answer may carry `s` = sure 1–3 (`cleanSure`, `SURE`), kept only on a
  predict or again question. `needsAiMark` is false for a prediction. `againCompose(q)` makes round two;
  `mindChanges(first, second, s)` → rows of `MIND_ORDER` kinds (`stayWrong` = sure and still wrong, listed as stuck).
  A wrong prediction is `.guessed`, never `.wrong`, on the student's screen.
- Run `node --test tools/live-class-tests.mjs` and `node tools/live-class-check.mjs`. No server change.

## 📖 The answer book — the teacher's own answers ground every app (v1.221.0)

- **`teacher-voice.js` (`window.TeacherVoice`: `reader(env)`, `pure`) is BYTE FOR BYTE the same file in polymathlc/anskey,
  tutor, cer and scan**; `tools/teacher-voice-tests.mjs` compares the copies whenever siblings are checked out beside
  this repo. Change it in all four together, never fork.
- **Store** (inside `aiTraining`, so no rules change): `users/{admin}/aiTraining/answerBook/entries/{id}` = one answer
  `{v,id,k,n,q,a,src,lvl,sub,bucket,ws,doc,page,at,fixed?}`; `answerIndex-<bucket>` = rows of QUESTIONS only (never an
  answer), ≤ `ROWS_MAX`; `answerIndex` = the bucket list. `k` is `<doc>:a:<annId>` (typed) or `<doc>:p<page>:q<n>`
  (read) and `entryId(k)` hashes it, so a rewrite REPLACES its entry. `cleanEntry` is the one door.
- **Ans Key is the only writer**: glue `📖 THE ANSWER BOOK — the teacher's own answers` … `End answer book` (before the Gemini helpers).
  `abFile` (entries in batches, each bucket index in a transaction, then the bucket list; admin, never `actingStudent`)
  is the one writer; `abHarvestOnSave` runs in BOTH save paths after `writeAnnotations`; `abFileRead` files what
  `styleLearnOpenWorksheet` and `autoLearnRunJob` read (their prompts now ask for `n` and the question as printed).
  `abQuestionAt` (pure) finds the question a typed box answers. Every gate the style corpus has applies
  (`styleHarvestAllowed`, `annHoldsMistake`, living questions skipped).
- **Grounding stays synchronous**: `buildPagesFromBytes` → `abPrimeSoon` → `primePaper` (page text containment
  `PAGE_MIN`) fetches only this paper's answers; `aiGrounding` appends `abGroundingBlock(kind, opts)` (with a `q`: the
  teacher's answer to THAT question, `same`/`similar`; without: this paper's answers). `gen` gets nothing, an unknown
  kind is treated as `mark`, `hint` is told never to state the answer.
- **🎯 Voice check** (`abVoiceCheck`) hides the scored answer from EVERYTHING — `abExcludeNow` (the book; `true` = none)
  and `styleHoldOutQ` / `styleHeldOut` in `styleExemplarsFor` and `styleRecentEdits` — or the score measures copying.
  Kept at `users/{uid}/aiTraining/voiceCheck {last, prev}`.
- `abRoleChanged` (from `stopTeachingNotes`) drops the cache on an account change. The window writes with textContent.
- Run `node --test tools/teacher-voice-tests.mjs`, `node tools/notes-tests.mjs`; the blind eval is
  `node tools/teacher-voice-eval.mjs prompts|score <dir>`.

## ✦ My Hero waits for its button (v1.213.0)

- `student-heroes.js` no longer opens My Hero when a student's profile is ready. `maybeOpen` asks `shouldAutoOpen()` (exposed as `StudentHeroes.pure.shouldAutoOpen`), which is `false`: every sign-in path (Google, personal link `?live=`, PIN, live class join, account switch) calls `profileReady` / `roleChanged` and nothing opens. The character select (claim → class) shows only from `#myHeroBtn`; a student with a chosen hero gets their hero page. Never put an auto-open back on sign-in.
- Run `node tools/student-heroes-browser-check.mjs`.

## 📞 Live class: Zoom hybrid (v1.212.0)

- **The Zoom room's sound** (`startZoom(route, deviceId)` / `stopZoom` / `zoomMeterTick` / `zoomSpeakers` / `paintZoom`, the 📞 Zoom tab in `TABS` and the bar button): `getDisplayMedia` (route `display`, the Zoom window / a tab / the whole screen with system audio) or `getUserMedia` (route `input`, a chosen input), asked with pure `zoomCaptureConstraints` — voice processing OFF, `restrictOwnAudio` + `suppressLocalAudioPlayback` so this page's own sound (every child here) is never captured. It runs source → gain → analyser / `MediaStreamDestination`, and the destination's track is published as `ScreenShareAudio` named `ZOOM.name` (`zoom`), dtx off, `ZOOM.bps`. The window share's picture is never published. Children here receive it through `wantTrack` (teacher's screen audio = yes, low data too). `syncRecorder` gives it to the recording as `zoom`. `disconnect` calls `stopZoom(true)`.
- **The duck**: `duckGain(talking, now, heldUntil, base)` — down to `ZOOM.duck` while a STUDENT is in LiveKit's active speakers, held `ZOOM.duckHoldMs` after. `prefs.zoomGain` (0–2) and `prefs.zoomDuck`. `loopbackHint(label)` says what a chosen input is (loopback / mic / other / unknown) and what to watch for.
- **Answer-only phones** (`prefs.answerOnly`, `answerOnlyHere()`): `wantTrack` returns false for EVERYTHING (the child hears the lesson in Zoom; a second copy out of a phone is an echo), `afterConnect` never turns the camera on, no audio gate, `paintAnswerOnlyBar` (hand, question pill, 📱 Zoom to switch back, Leave), `setAnswerOnly`. Set by `zoomFromSearch` (`&zoom` on a personal link, `zoomLink` = `passLink` + `&zoom`) or the `zoomChoice` box on the join card and the name list. `sayHello` sends `zoom: true`; the teacher's `onHello(from, msg)` writes `via: 'zoom'` on the person (`cleanPerson.via`, kept by `personJoined` when a rejoin says nothing) → the 📱 Zoom tag in People / Answers and on the tile. They count in the tally like anyone present.
- **Links**: ⧉ 📱 Zoom per row, a 📱 From Zoom QR, and `passLines` adds "from Zoom <link>".
- **`ZOOM_GUIDE`** (mac / windows steps, words only, written with textContent), `guideFor(platform)`.
- Run `node --test tools/live-class-tests.mjs`. No server change.

## 📖 Live class: the same link or PIN signs a child into Study Buddy (v1.211.0)

- **Server** (`functions/live-class.js`, action `study`, not the teacher): a code through `checkPass`, or a PIN through
  `pinOwner` counted in `ansKeyLiveClassState/studyPins` with `STUDY_PIN_LIMITS` (1 h, 5 per uid, 30 in all — a
  Study Buddy PIN works at any hour, so it gets the tighter bucket). The child must be enrolled this month. It writes
  `studentProfiles/<studyUid(id)>` (`office-<family>-<child>`) from `studyProfileDoc` (merge: name, `studyLevel`,
  `studySubject` of `slotSubjects` — P3 → science, two → both, none → both — `officeId`, `levelSource:'office'`,
  `officeSlots`, `tutorOnboard` v2 enrolled with no fee) and returns `auth.createCustomToken(uid, {officePass:true,
  officeId})`. `liveClassOrigin` adds the polymathlc.com.sg origins (whole-origin match) for Study Buddy's mirror.
- **Ans Key**: pure `studyBase` / `studyLink` (…/anskey/ → …/tutor/?pass=), ⧉ Study and a second 📖 QR in 🔗 Links &
  PINs, `passLines` appends the Study Buddy link, `printCards` draws both codes (DOM calls only).
- **Study Buddy** (polymathlc/tutor v1.96.0, `office-pass.js`) signs in anonymously only to ask, deletes that account,
  then `signInWithCustomToken`; its `centre-auth.js` `isOfficePass` accepts the claim. Ship changes to both.
- Run `node --test tools/live-class-tests.mjs` and `npm --prefix functions test`.

## 🔗 Live class: personal links, QR cards and PINs (v1.210.0)

- **The server makes and checks every code** (`functions/live-class.js`): `passCode(rosterId, gen, master)` = `<family>_<child>.<gen>.<mac16>`, the MAC an HMAC keyed by HKDF(`PASS_INFO`) from the same server secret as the LiveKit seal. `checkPass` needs the MAC AND the generation on file, so ↻ New (`repass`, gen + 1) kills the old link. PINs are four digits from the same key (`pinFor`), unique across `ansKeyLiveClassConfig/passes` (`{v, list:{rosterId:{gen,pin,at}}}`), never weak (`PIN_WEAK`), and a child who left keeps their entry (`ensurePasses`).
- **Actions**: `passes` (teacher: every enrolled child's `passRows`, entries made on the way), `repass` (teacher), `pass` (student: `{code}` or `{pin}` → `me`, `gate`, and the device's `code`). `token` takes `pick {kind:'pass', code}` / `{kind:'pin', pin}`; `whoIs` resolves it (`resolvePass`) to `kind:'auto'` → `roster` (their slot) or `makeup` (with `laterLessonToday`), so the door and the make-up rule are the SAME as a picked name.
- **A PIN is never tried against a closed class**, and misses are counted in `ansKeyLiveClassState/pins` (`pinTriesAllowed` / `pinTriesAfterMiss`: `PIN_LIMITS` per uid and in all per ten minutes; even the right PIN waits once an account has guessed too often). A link (not a PIN) may say whose it is before the class opens.
- **The window** (`live-class.js`): `passFromSearch` reads `?live=<code>` (LIVE_OPEN still matches), `passNow()` = the URL's code else `PASS_KEY` (`polymath.liveClass.pass.v1`, this device's remembered code); `checkPassCode` → `paintMe` ("You are …", ▶ Join, "Not me" = `forgetPass` + `passOff`). The 🔢 PIN tab is `paintPinPane`. A replaced link (`pass_unknown`) or a child off the roster forgets the code and goes back to the list with `passNote`. Teacher: 🔗 Links & PINs (`openPasses` / `paintPasses`, slot filter, ⧉ Copy all = `passLines`, ▦ QR, ↻ New behind a confirm, 🖨 `printCards` in a new window built with DOM calls only). QR = `env.qrMatrix` (glue: `QuestionBank.pure.qrMatrix`) drawn by `qrPath` as one SVG path.
- Run `node --test tools/live-class-tests.mjs`, `npm --prefix functions test` and `node tools/live-class-check.mjs` (links list, slot filter, QR, a personal link → You are → one-tap join, remembered on the plain link, Not me, PIN refused then accepted on a phone). Needs the `ansKeyLiveClass` deploy.

## ✨ Live class: AI send, provisional marks, box select (v1.209.0)

- **Three marks on an answer entry**: `auto` (the key's), `ai` = `{v: correct|partial|wrong, why, by, at}` (`cleanVerdict(s)`), `ok` (the teacher's: true / false / `'partial'` / null, `cleanMark`). `provisionalOf` = ai else auto, `confirmedOf` = ok only, `markOf` = confirmed else provisional (the teacher's board). **Only `confirmedOf` leaves the teacher's device**: the student's screen (`setMark`, `onHello` rejoin replies), `participation` / `reportText` and the record. Send `markOf` to a student and a guess reads as a verdict (CI caught exactly that on the rejoin).
- **AI pre-marking** (`needsAiMark`, `queueAiMark`, `aiFlush`): blank and open answers with no confirmed mark, batched `AI_BATCH` per call after `AI_WAIT_MS`, `AI_PARALLEL` at once, students numbered (never named), a reply dropped if the epoch or question changed. `env.aiMark` = glue `liveClassAiMark` (`aiGrounding('mark')`, the key from `liveClassKeyContext` = `answerKeyPageContext`). `prefs.aiMark` switches it off. MCQ never goes to the AI.
- **Confirm**: `confirmMark` / `confirmAll` (`confirmPlan`) turn provisional into `ok`; tapping ✓ ◐ ✗ overrides (tapping the same mark again clears it). Points stay the teacher's own buttons.
- **Tally**: `tallyOf` / `choosersOf`, chips `.vcTallyChip`, names `.vcTallyWho`; MCQ bars click through too.
- **✨ AI send**: `env.cropQuestion` (glue `liveClassCropQuestion` → `snipAsk`, the 📸 snip layer in ask mode, `#snipLayer.asking` over the window, `body.vcCropping` fades it) → `env.readQuestion` (glue `liveClassReadQuestion`, JSON, `aiGrounding('answer')`) → pure `questionFromAi` (kind, options without printed (1)/(A) leads, answer index / accepted / model) → `sendQuestion` (`ai: true`), or the composer when `prefs.aiReview`. `questionForStudent` still strips the key.
- **▭ Box select** (`rectselect`, Shift+M): the lasso gesture with `lassoing.box`, corners from `boxSelectCorners`, and the ONE inclusion rule `selectAnnotationsInPolygon(p, poly, 'box')`; a tap selects nothing. Everywhere the lasso is a draw tool, so is it.
- Run `node --test tools/live-class-tests.mjs tools/box-select-tests.mjs tools/pen-select-tests.mjs` and `node tools/live-class-check.mjs` (provisional marks, tally, Confirm all, AI pre-mark and override, AI send).

## 🎥 Live class: worksheet-only share, cloud recording, the lesson-time door (v1.208.0)

- **The share is narrowed BEFORE it is published** (`startShare` → `limitShare` → `publishTrack`): Element Capture (`RestrictionTarget.fromElement(env.shareTarget())` + `track.restrictTo`) on `#viewerArea`, else Region Capture (`CropTarget` + `cropTo`, toasted: things moved over the page are shared), else the whole tab with a toast. Publish first and the class sees the teacher's whole tab, answers panel included, for a frame. `body.vcShareArea` gives `#viewerArea` `isolation:isolate` (Element Capture needs a stacking context). `shareConstraints()` asks `preferCurrentTab`, `SCREEN.fps` 5.
- **Encodings are numbers, `publishPlan` returns them** (teacher camera 320×180/15/150k, student 320×240/12/110k, low data 160×120/8/45k, single layer; screen 1.4 Mbps at 5 fps, `contentHint 'text'`, `maintain-resolution`, a 720p/3fps simulcast layer; audio 24 kbps DTX). The test pins the shape (small cameras, sharp slow worksheet).
- **📼 Recording is `live-class-record.js`** (`window.LiveClassRecord`: `pure`, `create(env)`, `makeStore`), loaded BEFORE live-class.js. A canvas (`FRAME` 1600×900, 8 fps: worksheet + teacher camera corner, `frameLayout`) plus a WebAudio mix of every voice → MediaRecorder (1 s chunks) → IndexedDB `polymath-live-class-rec` FIRST → pieces from `HEAD` (= `LESSON_UP_HEAD`, tested) every `PIECE_MS`/`PIECE_MAX` to `pdf-annotator/lesson-liveclass-<jobId>.part-NNNN` → on stop the rest, then part 0 = the head rewritten by `LessonAudioFinalize.plan` → the existing `ansKeyLessonCompose` (docId `liveclass`). `nextPiece` keeps the last of `MAX_PARTS` for the end. A heartbeat (`BEAT_MS`) marks a live job; a job STALE_MS without one is finished by any teacher page (`boot`, from `liveClassRoleChanged`), trimmed by `readableEnd` / pure `wholeEnd` to its last whole WebM block (a recorder that never stopped leaves a cut block, and the finalizer refuses it). `navigator.locks` keeps one uploader; `beforeunload` asks while uploading.
- Glue (index.html, live class glue): `liveClassRecCompose` (ID token + App Check to `LESSON_UP_ENDPOINT`), `liveClassRecPut` (`lessonUpPut`), `liveClassRecSaved` (`users/{uid}/liveClass/{epoch}.videos.<jobId>` merge, then `liveClassAttachVideo` puts a `type:'video'` pill with `liveClassVideo` on each worksheet in `job.docs`, owner-checked, through `writeAnnotations`), `liveClassRecordings`, `liveClassRecInit` / `liveClassRecBoot`. `liveClassSaveSession` now merges (the videos map must survive). Only the teacher who recorded it uploads (`canUpload`).
- **The door** (`functions/live-class.js`): `joinGate(slot, now, earlyMin, letIn)` in Singapore time (`sgClock`, `slotTimes`); `laterLessonToday` keeps a make-up pick out until their own later lesson; `settings` (`ansKeyLiveClassConfig/settings {earlyMin}`, `EARLY_DEFAULT` 10) and `letin` (teacher only, mirrored as `letIn`) actions; a closed gate sends `now` so the countdown uses the server's clock. `roster` / `token` refuse with the gate while closed. The service's `lessonClock` option exists only so the browser check can move the lesson day without moving the token clock.
- Run `node --test tools/live-class-tests.mjs`, `npm --prefix functions test`, `node tools/live-class-check.mjs` (door, worksheet-only share by shape, recording joined after End) and `node tools/live-class-record-check.mjs` (pieces during, ffprobe length + seek, a cut-off recording finished by a new page; `LCR_SECONDS=3600` is the hour-long run). Needs the `ansKeyLiveClass` deploy.

## 🎥 Live class: the lesson on video, questions over it, answers kept (v1.207.0)

- `live-class.js` / `live-class.css` (`window.LiveClass`: `create(env)`, `pure`) own the window; `functions/live-class.js` (`ansKeyLiveClass`, exported in `functions/index.js`, deployed with the `ans-key-live` codebase) owns every token and every key. index.html holds only the glue between `🎥 Live class — glue` and `End live class glue` (`LIVE_CLASS_ENDPOINT`, `LIVE_OPEN`, `liveClassRole`, `liveClassCall`, `liveClassLoadLib`, `liveClassDoc`, `liveClassLoadSession` / `SaveSession` / `SavePhoto` / `LoadPhoto`, `liveClassGuessSlot`, `liveClassAward`, `liveClassParentEmails`, `liveClassSendEmail`, `liveClassSnapWorksheet`, `liveClassLink`, `liveClassInit`, `liveClassRoleChanged` from `applyRewardVisibility`), `#liveClassBtn` (before `#liveCamBtn`) and `<script>liveClassInit();</script>`. Every class is `vc*`: live-cams.css already owns `.lc*`.
- **Video is LiveKit Cloud** (`vendor/livekit-client.umd.js` 2.23.0, Apache-2.0, loaded only when the window opens). Adaptive stream + dynacast + simulcast, so a weak wifi or an iPad on Safari drops quality rather than the call. Zoom stays the backup.
- **The keys never touch the page.** The teacher types the URL, API key and secret into ⚙ Keys once; the server stores the secret AES-256-GCM encrypted (HKDF from a server secret) in `ansKeyLiveClassConfig/livekit` and signs HS256 tokens itself. `ansKeyLiveClassConfig` / `ansKeyLiveClassState` are server-only; `liveClassRooms/main` is a public mirror that decides nothing. Never put a key in this repo or a chat.
- **Who is who is the server's.** Teacher = `t:<uid>` (`wheelTeacher()` in the glue, the admin email on the server). A student picks their name from the **/office roster** (`officeFamilies` + `schedule_config/main`, NOT the reward wheel) and presses Confirm: My class (this slot), 🔁 Make-up (other slots, with the class shown) or 🆕 Trial (types a name, `g:<uid>`). Names show with surnames. A name already in the room asks "is it really you?" before taking over (`already_in`, `takeover`). A removed student stays out until Let back in. Not signed in: the call signs in anonymously first.
- **Questions go over the data channel** (topic `plc`): MCQ, fill in the blank and open-ended, to everyone or chosen students, with an optional picture (📸 from the worksheet through `snipPaintRegion`, chunked). `questionForStudent` strips `answer` / `accepted` / `model` — a student's device is never sent the key. Answers sit in a sessionStorage outbox and are resent until acknowledged, so a dropped wifi loses nothing. Auto-marking (`markAnswer`, `numberOf` reads mixed numbers first), ✓/✗ by hand, reveal, hands (Let them speak), points through `rwAwardMarks` (only for exactly one matching `students` doc).
- **The lesson record** is `users/{teacherUid}/liveClass/{epoch}` = `{json, slot, slotLabel, startedAt, endedAt, questions, students, at}` (≤ 900 KB), pictures in `photos/{ref}`.
- **Parent reports**: at the end, one factual summary per student (`reportText`), a note box, the family's `email` / `email2`, Send behind a confirm naming the address, from admin@polymathlc.com.sg through the class summaries' Gmail sign-in (`csumAuthorizeGmail()` before any await, `ClassSummary.pure.mimeMessage`). Never send without the confirm.
- The class link is `…/anskey/?live` (`LIVE_OPEN`, skips the profile prompt). Everything is written with textContent (the test fails on innerHTML); keys stop at the window; a role change closes it.
- Run `node --test tools/live-class-tests.mjs`, `npm --prefix functions test` (`test/live-class.test.js`) and `node tools/live-class-check.mjs` (real Chromium against a real `livekit-server`, `LIVEKIT_SERVER=`; in CI): keys, slots, roster/make-up/trial joins, takeover question, video both ways, MCQ with a picture, an answer sent offline then delivered once, open question to one student, points, hands, reports, the email, the record and the mirror.

## 🧾 Receipts, written by hand and emailed to a parent (v1.205.0)

- `receipts.js` / `receipts.css` (`window.Receipts`: `pure`, `create(env)`, `drawPdf(PDFLib, receipt, centre)`). index.html holds only the glue between `🧾 Receipts — glue` and `End receipts glue` (`rcptTeacher`, `rcptList`, `rcptCentre`, `rcptSaveCentre`, `rcptSave`, `rcptRecordSend`, `rcptVoid`, `rcptPdf`, `rcptDownload`, `rcptSendGmail`, `rcptInit`, `rcptOpen`, `rcptRoleChanged`), `#receiptBtn` (toolbar, after 🙋 Consults, hidden until `rcptRoleChanged` / `applyRewardVisibility` shows it to the teacher) and `<script>rcptInit();</script>` right after the module (which loads AFTER class-summary.js: it shares its Gmail glue).
- The window has three tabs: ✍️ New receipt (form + sandboxed srcdoc preview), 📚 Receipts (search, status filter, the year's sent total), 🏫 Centre details.
- **Money is whole cents.** `parseMoney` / `formatMoney` / `moneyInput` are the only doors; `totals` is the ONE place a total is worked out (discount capped at the subtotal, GST on the net, half up). `cleanReceipt` is the one door into the stored shape and writes `subtotal` / `total` from `totals`. A typed price that does not parse is shown red and the last good value stands — never read as 0.
- **Stored**: `users/{teacherUid}/receipts/{id}` = the `cleanReceipt` shape (`v, id, no, issued, paidOn, student{uid,name,level}, billTo, emails[], items[{desc,qty,unit}], discount, discountNote, gst, method, ref, note, currency, status draft|sent|void, sends[{at,to,via,from}], createdAt, at, voidReason, voidAt, subtotal, total`), and `users/{teacherUid}/settings/receipts` = `{centre: cleanCentre, receiptCounters: {"<year>": n}}`. No rules migration (the teacher's own `users/{uid}` tree, like `livingApps`).
- **A number is given once**: `rcptSave` allocates `numberFor(prefix, year, seq)` ("PLC-2026-0007") in the SAME transaction that writes the receipt, reads before writes. **A sent or void receipt is never written over** (refused inside the transaction); sends are appended by `rcptRecordSend`, voids by `rcptVoid`. The window offers Resend / ⬇ PDF / ⧉ Copy into a new receipt / 🚫 Void, never edit.
- **Sending is opt-in, ALWAYS**: only Send, behind a confirm naming the addresses and the amount, then `csumAuthorizeGmail()` (the class summaries' Gmail sign-in: admin@polymathlc.com.sg, gmail.send, token in memory) and `rcptSendGmail` (`pure.mimeMessage`: multipart/mixed with the PDF attached). Fallback: "Open in Gmail instead" (`composePlan`, the PDF downloads to attach). "Keep these addresses" writes `studentProfiles/{uid}.parentEmails` through `csumSaveParents`.
- The PDF is pdf-lib Helvetica: every string goes through `pdfSafe` (anything WinAnsi cannot draw becomes "?", never a thrown export), long lines wrap and run onto another page.
- Everything is written with textContent (the test fails on `innerHTML`); keys stop at `.rcBack`; a document-capture Escape closes it; a dirty receipt asks before closing. Teacher only: `rcptTeacher()` in every glue writer, `env.teacher()` in the window, `roleChanged` closes and forgets.
- Run `node --test tools/receipts-tests.mjs` (`PDF_LIB_MODULE=<pdf-lib cjs index>` also draws a real PDF) and `node tools/receipts-check.mjs` (real Chromium; in CI).

## 📌 Current and next worksheet: borders and the manual override (v1.200.0)

- `worksheet-focus.js` / `.css` (`window.WorksheetFocus`: `create(env)`, `pure` = `frameFor`, `menuModel`, `placeMenu`, `readPref`/`writePref`) draw; the DECISIONS are in index.html's Polymath Online section: `onlineManualNext`, `onlineNextAt`, `onlineFocusOf` (THE one answer for current / next, asked by the cards, the lesson-time rows, the pill and the frame), `onlineSetCurrentUpdate` / `onlineSetNextUpdate` / `onlineNextSurvives` (pure), `onlineSetCurrent` / `onlineSetNext` / `onlineClearNext` / `onlineMarkLoose`, `onlineLooseMark` / `onlineLessonKey` / `onlineLooseClears`. Glue between `📌 Current and next worksheet — glue` and `End current and next worksheet glue` (`wsFocusTeacher` = `onlineTeacherHere`, `wsFocusButton`, `wsFocusHolds`, `wsFocusAct`, `wsFocusSync`, `wsFocusRoleChanged`, `wsFocusInit`), plus `focusCurrent` / `focusNext` and the 📌 button in `questionCard`, `holdsCurrent` / `holdsNext` in `qSlotHead`, `#wsFocusPill` (renderSidebar syncs), `wsFocusSync` at the top of `onlineNextRender`, `wsFocusRoleChanged` in `applyRoleUI`.
- **Make current writes `currentIndex` / `currentDocId`** on `onlineCourses/{id}` — what Polymath Online (cer `online/`) reads, so the LMS follows. It MAY move the class back (asked for in words); `releasedThrough` only ever grows. **Make next writes `nextIndex` / `nextDocId`**, which only this app reads: the tags, `onlinePinRank`, Up next (`onlineNextFor`), `onlinePreloadNext`, `onlineFinishUpdate` (Finished goes to it) and opening it (makes it current even when earlier). Any move of the class uses the pointer up (`FieldValue.delete()`); a pointer that is not a real place or equals current is no override. Setting the one that follows on removes it.
- **A worksheet in no class list** (trial lessons) gets `wsFocus: 'current'|'next'` on its own `pdfAnnotator` doc (merge, like `starred`; cer ignores it), ONE per lesson time (`wsDay` + `slotOf`): the batch also deletes the same mark from the other holder. A class worksheet ignores `wsFocus`.
- Teacher only: `onlineTeacherHere()` in every writer and `wsFocusAct`, `teacher()` again in the menu's press. Menu keys stop at `.wsfMenu`; Escape / outside tap close it. The page frame (`.wsfFrame`, fixed over `#viewerArea`, z 90, `pointer-events:none`) is hidden in print, `body.lessonScreenRec` and `body.immersive`; `polymath.wsFocusFrame.v1` ('0' = off). Borders are INSET box-shadows (4px current, 2px next) so cards never shift.
- Run `node --test tools/worksheet-focus-tests.mjs tools/online-tests.mjs` and `node tools/worksheet-focus-check.mjs` (real Chromium: border widths/colours, slot rows, menu, keys, Escape, make next/current, trial mark, frame, student, phone; in CI) plus `node tools/class-queue-check.mjs`.

## 🧾 Class summaries for parents (v1.198.0)

- `class-summary.js` / `class-summary.css` (`window.ClassSummary`: `pure`, `create(env)`). index.html holds only the glue between `🧾 Class summary — glue` and `End class summary glue` (`csumPrefs`, `getClaudeKey` / `csumSetClaudeKey` / `csumLoadClaudeKey`, `askClaude`, `csumAsk`, `csumRun`, `csumSave`, `csumRecordSend`, `csumReadDoc`, `csumForget`, `csumAfterLesson`, `csumSyncBadge`, `csumStudents`, `csumSaveParents`, `csumAuthorizeGmail` / `csumSendGmail`, `csumInit`, `csumOpen`, `csumRoleChanged`), `#classSummaryBtn` (Print & PDF menu, in `TEACHER_TOOLBAR_IDS`), `csumAfterLesson()` after `akoAfterLesson()` in `lessonSavePending`, `csumReadDoc` beside both `akoReadDoc` calls, `csumForget` in the new-worksheet reset and `csumRoleChanged` in `applyRoleUI`.
- **Stored on the worksheet**: `classSummaries.<YYYY-MM-DD>` = `cleanSummary` shape (`title, overview, points, homework[{task,due}], links[{label,url,heard,check}], questions[{ref,page,text,why,answer,include,img,imgPath}], parentNote, at, model, engine, fp, edited, includeAnswers, sends[]`), written with set-merge. `cleanSummary` is the one door. Question pictures go to `pdf-annotator/lesson-summary-<doc>-<day>-q<n>.jpg` (the teacher-only `lesson-` rule).
- **`plan(trigger, ctx)` is the one decision**: teacher only, never in practice, never unsaved; `lesson` → the newest lesson day; `open` → a lesson day within two days with no summary. An `edited` or `sent` summary is never replaced by itself; an unchanged `fp` is skipped. One run at a time (`csumRunning` / `csumAgain`), every await re-checks the worksheet and the teacher (`stillHere`).
- **Links are never invented**: `reconcileLinks` keeps known links (answer key, video page, pills, URLs typed on the page) and links found in the transcript/board; a link only *heard* is `check: true` and the email leaves it out until the teacher fixes it. The grounding is `aiGrounding('teach')`; `annHoldsMistake` boxes are skipped.
- **Claude**: `claude-opus-5-5` by default (`claude-sonnet-5-5` selectable), adaptive thinking, `output_config.effort`, server-side fallbacks (retried without on a 400), no sampling fields. The key is the admin's own (localStorage + `adminSettings.claudeKey`), never in the page. With no key (or a failure) `csumAsk` falls back to `window.askGemini`.
- **Sending is opt-in, ALWAYS**: only the window's Send button behind `window.confirm` calls `env.sendGmail`; `csumRun` and `csumAfterLesson` never send (the test pins it). Gmail API from `admin@polymathlc.com.sg`: a secondary Firebase app `csumMailer` signs in with `gmail.send` + `login_hint`, refuses any other address, keeps the token in memory only (50 min) and signs that app out at once. `authorizeGmail()` is called synchronously in the tap so the popup is allowed. Parents go in **Bcc**; the fallback is a Gmail compose link (body to the clipboard when too long). Parent addresses are `studentProfiles/{uid}.parentEmails` (≤ 4, teacher-written, merge).
- Everything in the window is written with textContent; the email preview is a sandboxed `srcdoc` frame; `emailHtml` escapes every field. Keys stop at `.csBack`; a document-capture Escape closes it after a redraw drops focus.
- Run `node --test tools/class-summary-tests.mjs`.

### 🧾 A summary run can never hold the lock for ever (v1.204.0)

- **`csumJob`, never a boolean.** The old `csumRunning` flag was held by any run that hung (a lesson download, a caption request, an AI call) and every press then said "A summary is already being written" for the rest of the visit. A run is now a job with a heartbeat: `csumStep(job, name, work)` bounds EVERY wait by `ClassSummary.pure.STEP_MS[name]` (through `aiWithDeadline`, stopped with the job's own AbortController) and sets `job.until`; `JOB_MAX_MS` (40 min) caps the run. Add a wait to `csumWork` without `csumStep` and the lock can stick again (the test lists the steps).
- **`pure.arrival(job, ask, now)` is the one decision**: `start`, `takeover` (stale: `jobStale` says `quiet` / `long`; `csumAbandon` aborts it and its own caption run via `job.captionCtl`), `join` (a press for the class being written follows it through `csumJoin`), `wait` (a press for another class waits, then runs), `queue` (automatic: `csumAgain`). A press never throws "already being written".
- **Only a job's own lock is let go** (`if (csumJob === job) csumJob = null` in its finally): a job that was taken over must never clear the one that replaced it. `csumForget` (another worksheet) and `csumRoleChanged` (not the teacher) abandon the job.
- **Failures are remembered** (`csumFails['doc|day']`, `pure.failureFor`) and shown by the window (`env.failure`); a replaced job is not a failure. A background summary refreshes an open window (`csumWindowRefresh`).
- **The window**: progress lives on `state.status` (painted back after any redraw), `track()` is the one door for `env.generate` and `env.follow`, `followIfRunning()` (end of `renderEmpty`) follows a run in progress, `open()` / `close()` reset `busy` (a closed window's handlers answer an old `seq` and could never clear it), and sending uses its own `state.sending`, which outlives a close, so an email is never sent twice.
- Run `node --test tools/class-summary-lock-tests.mjs tools/class-summary-tests.mjs` and `node tools/class-summary-check.mjs` (in CI).

## 📄 The answer key on Polymath Online, filed by class day (v1.197.0)

- `answer-key-online.js` (`window.AnswerKeyOnline.pure`) holds the rules; index.html holds only the glue between `📄 Answer keys on Polymath Online — glue` and `End answer keys on Polymath Online glue` (`akoReadDoc`, `akoForget`, `akoShareQr`, `akoPublish`, `akoAfterLesson`, `akoAfterSave`, `akoPublishNow`), `#akoPublishBtn` (Print & PDF menu, in `TEACHER_TOOLBAR_IDS`), `akoReadDoc` beside both `vplReadDoc` calls, `akoForget` in the new-worksheet reset and `akoAfterSave` after both saves.
- **After every lesson** (`lessonSavePending`: `vplAfterSave()` THEN `akoAfterLesson()`) the answer key is built exactly like ⬇ Download (`buildAnnotatedPdf` with the 🎬 one-link video QR from `vplLinkFor(anns, true)`, the quiet share QR `akoShareQr` — never `printQrUrl`, which toasts — and the living app codes), uploaded to `pdf-annotator/lesson-key-<docId>-<day>.pdf` (the `lesson-` prefix is the teacher-only Storage rule) and filed as `answerKeys.<YYYY-MM-DD> = {url, path, at, pages, videos, fp}` (merge). Polymath Online (cer `online/` v1.9.0, `Core.answerKeysOf` / `classDays`) lists every day's PDF newest first beside that day's videos; its Answer key button opens the newest PDF, never this app.
- `plan(trigger, ctx)` is the one decision: `lesson` / `manual` → today; `save` → today only on a class day (a lesson today or a key already filed today), re-exported after `SAVE_QUIET_MS` so corrections land; `open` → an online-class worksheet with lessons and no key files its newest lesson's day (`OPEN_WAIT_MS` after opening). Teacher only, never in practice, never unsaved, skipped while `fp` (annotations + video link + QR + PDF) is unchanged. A day's key is replaced on that day only; older days stay as taught.
- One run at a time (`akoRunning` / `akoAgain`), never written onto a worksheet opened mid-run (`docAtStart`), never throws (a lesson save must not fail because of it).
- Run `node --test tools/answer-key-online-tests.mjs tools/video-playlist-tests.mjs`.

## 📅 The QR's video page is Polymath Online's lesson videos (v1.196.0)

- **ONE page**: polymathlc/cer `online/` (v1.7.0) opens `videos.html?<the QR's packed code>` from the worksheet's `videoPlaylist` (its `Core.videoPackCode` is `packCode` byte for byte). Never give the portal a second video list.
- **Filed after every lesson**: `lessonSavePending` writes the annotations itself and never reaches auto-save, so it calls `vplAfterSave()` after the write (`lessonContextOK(job)`). `videoPlaylist` now carries `at` (filed time; the portal ignores a list older than the newest lesson or holding fewer videos than lessons). A sheet with no videos left has it removed (`vplForget`, `FieldValue.delete()`).
- **By the day of the class**: a lesson item carries `at` (= the annotation's `ts`, kept only in `AT_MIN`…`AT_MAX`; optional, so lists hosted earlier keep their hash). The FILE stays in question order (hash + paper); `lessonDays` / `playOrder` / `orderNext` / `orderPrev` / `dayStart` are the view: dated days oldest first by the viewer's calendar day, undated last. The player steps through `order`, never `index ± 1`. `#day-YYYY-MM-DD` starts at that day (the portal's day buttons); `#n` is still the nth item of the file.
- `answerKeyLink(pl, print)` → `./?ws=<id>` / `&do=print-answers` in the header (`#vpKeyLinks`): the live answer key.
- Run `node --test tools/video-playlist-tests.mjs` and `node tools/video-playlist-check.mjs` (📅 Lesson days: grouping, order, `#day-`, answer key links, inside a frame).

## 🎬 Videos on paper: one link + QR to a player with every video (v1.195.0)

- `video-playlist.js` (`window.VideoPlaylist`: `drawOnPdf`, `pure`) is shared by the app and `videos.html` (+ `video-playlist.css`). index.html holds only the glue between `🎬 Videos on paper — glue` and `End videos on paper glue` (`vplPlaylistFor`, `vplReadDoc`, `vplPublish`, `vplRemember`, `vplLinkFor`, `vplAfterSave`, `vplInkMeter`, `vplObstacles`, `vplPlacement`, `vplAnnounce`), the `opts.videos` branch in `buildAnnotatedPdf`, the `videos` passed by `downloadAnnotated` / `runPrint`, `vplReadDoc` in both places a worksheet document arrives, `vplDocPub = null` in the new-worksheet reset, and `vplAfterSave()` after both saves.
- **The pills come off ONLY when the link goes on** (`if (opts.videos) return;` in the video branch). `vplLinkFor` returns null — and the PDF keeps its pills exactly as before — when there is no hosted copy to point at (a student, a list changed since the teacher's last save, no network, a `file://` page).
- **Content-addressed, teacher-only upload**, like a living app: `pdf-annotator/videos-<hash>.json` = `publishPayload` (`{v, name, ws, items, hash}`; never a student, never other annotations). The hash is over the CLEANED playlist (`canonical`). The token is remembered on the worksheet document as `videoPlaylist: {hash, token, n}` (merge write, teacher, not in practice); `publishedFor` reuses it only while the hash matches. `vplAfterSave` files it on every teacher save so students can export later.
- **`cleanItem` is the one door** (both ways): https only (a link that only opens may be http), YouTube/Drive reduced to ids and rebuilt (`youtube-nocookie` embed), a lesson's media and captions only from the bucket's `pdf-annotator/lesson-` path, words capped. videos.html writes with textContent only, rebuilds the file address from hash + token (`mediaUrl`), and refuses a file whose hash is not the code's (`readPublished`).
- **The order is the app's playlist order** (`orderKey` = `lessonPlaylistItems`: page, row of 24, x) and `classify` reads a link the way `videoEmbedInfo` does; the tests run both against index.html's own functions. Bare links (left out of the in-app playlist) ARE in this one, as "opens in a new tab", so every video is reachable from paper.
- **Placement**: `choosePlacement` scores six edge spots (`SPOT_ORDER`, top-right first) for a WIDE box (QR + 3 lines) then a COMPACT one, by printed ink (`vplInkMeter`: page 1 rendered at 0.5 by pdf.js) plus twice the share under the teacher's own page-1 annotations; the ▦ share code is an obstacle. Text drawn on the PDF must stay WinAnsi (no ▶: the play mark is drawn).
- The player: auto-next after a 3 s *Up next* (Stay here cancels), ⏮/⏭, N/P keys, `#n` starts at video n (and `hashchange`), per-device spot in `polymath.videos.v1:<hash>` (written on pagehide), captions as a WebVTT blob track, a voice lesson's ✍️ *with the writing* = `./?ws=<id>&do=play&rec=<id>` (the portal link action).
- Run `node --test tools/video-playlist-tests.mjs` and `node tools/video-playlist-check.mjs` (real Chromium: upload once, doc merge, PDF with ONE link and no pills, placement off the writing and the share code, student reuse, player play → up next → auto-advance, captions, YouTube/link items, tampered file, phone, dark; `PDF_LIB=` offline; in CI).

## ✉ A student's account email, changed by the teacher, verified by the student (v1.194.0)

- `account-email.js` / `account-email.css` (`window.AccountEmail`: `create(env)`, `stripLinkFlag`, `pure`) own the window and the student's side; `functions/account-email.js` (`ansKeyAccountEmail`, exported in `functions/index.js`) owns every change. index.html holds only the glue between `✉ Account email — glue` and `End account email glue` (`accountEmailTeacher`, `accountEmailInit`, `accountEmailOpen`, `accountEmailBadge`, `accountEmailRefreshAll`, `accountEmailRoleChanged`, `accountEmailSignIn`, `accountEmailLanding`), the ✉ Email button + badge in `studentAdminRow` (never for `p.managed`), the refresh at the end of `openStudentsModal`, and the sign-in check in `onAuthStateChanged`.
- **Nothing changes until the new address proves it is the student's.** `request` (teacher only) has FIREBASE AUTH'S OWN MAILER send the `VERIFY_AND_CHANGE_EMAIL` code (`createFirebaseMailer`: Identity Toolkit `accounts:sendOobCode` with the project's service credential and **no `returnOobLink`** — with it, nothing is sent). Firebase's own handler changes the account when the link is opened. If the mailer refuses, the SAME link from `generateVerifyAndChangeEmailLink` comes back for the teacher's Gmail (`gmailUrl`). Never write the account email directly.
- `accountEmailChanges/{uid}` = `{uid, from, to, status: sent|link|done|moved|cancelled, via, requestedAt, requestedBy, doneAt, movedAt, sends[]}`, written only by the function. `status` (teacher) and `mine` (student) FINISH a change whose link was opened: the roster row (`studentProfiles/{uid}.email`, merge) takes the new address. `SENDS_PER_DAY` 5, `PENDING_TTL_MS` a week.
- **Moving the sign-in** (`mine`): a new Google account on a verified (`done`) address lands on a fresh empty uid; only then, and only when that uid has no set-up profile (`profileSetUp`), the empty user is deleted, the old `google.com` provider unlinked from the student's account and the new one linked, then tokens revoked. A failed link re-links the old provider — never leave a student with no way in. An account with its own profile is never removed, here or in `request` (`replaceEmpty` only removes an empty one, and only when the teacher confirmed).
- The student check runs BEFORE the profile prompt (`.then(signedOut)`), only when `needsCheck` says so, with an 8 s cap; a moved sign-in signs the page out. Everything is written with textContent; every key stops at `.aeBack`; a document-capture Escape closes it after a redraw drops focus; late answers are dropped by `state.seq`.
- Run `node --test tools/account-email-tests.mjs`, `npm --prefix functions test` (`test/account-email.test.js`) and `node tools/account-email-check.mjs` (real Chromium; in CI). Needs the `ansKeyAccountEmail` deploy (the functions workflow does it on merge).

## 🧙 The quest on the worksheet (v1.193.0)

- `quest-stage.js` / `quest-stage.css` (`window.QuestStage`). The wheel's title bar has `#wheelStageBtn` 🧙: it puts the wheel quest's characters and enemies on the worksheet in `#questStage`, a fixed layer (z 94, with the snip pins) with **no background**, so the page shows through. The teacher drags a character (or ⠿) to move it and the corner `.qsGrip` to resize it; 🏷 names/HP, ⇋ swap sides, 👻 faint, − / +, ↺ reset, ✕ back. Arrow keys move the focused stage, + / − / 0 resize.
- **It is the SAME `#wheelQuickDuel`, moved, never copied**, so quick-battle.js repaints and battle-animation.js effects keep playing live and every handler stays attached. `QuestStage.refresh()` decides from scratch with the pure `shouldHold` (option on, wheel open, Quick fight on, manual Battle closed). `CompactWheel` calls it at the end of every refresh, and its `move` / `restore` skip a staged duel (`staged(id)`). `closeWheel` calls `QuestStage.stop()`; `ClassroomBattle.open` calls `refresh` so the arena takes it back. A note (`#questStageNote`, Bring it back) sits where the duel was: `#cwBattle` in the compact window, `#wheelQuickFight` in the full wheel.
- The duel is laid out at `BASE_W` (460) and scaled by ONE `transform: scale(k)` on `#questStageInner` (`data-qs-scale`). `battle-animation.js` `stageScale` divides screen distances by it so a travelling effect still starts on the attacker. Hide things in 🏷 off with `display:none` only if they are not grid columns: `.cbQuickVs` uses `visibility:hidden`, or the enemy slides into the 22px middle column.
- Settings in `localStorage` `polymath.questStage.v1` (`{v,on,x,y,k,labels,flip,faint}`, cleaned per field by `cleanSettings`). Never an annotation; `@media print` hides it.
- Run `node --test tools/quest-stage-tests.mjs` and `node tools/quest-stage-browser-check.mjs` (real Chromium, compact default, drag, corner resize, keys, options, fight while staged, full/compact switch, Quick fight off/on, close/reopen, reload, phone, print, manual Battle; in CI).

## 🎡 The wheel quest opens compact, and the compact window scales (v1.190.0)

- **`openWheel` opens minimised** (`setWheelMin(!embedded)`, `embedded` = `ClassroomBattle.isOpen()`), so the
  Wheel button, Z and the command search all land in the compact window; the full wheel's `wheelWin` is still
  settled first so ▢ restores it. Never put `setWheelMin(false)` back at the top of `openWheel`. The browser
  suites that cover the FULL wheel call `setWheelMin(false)` right after opening; the compact default has its
  own checks (`tools/wheel-check.mjs`).
- **The shared rule `.modalBack.floatWin.winMin .floatWinGrip { display:none }` hid the compact wheel's only
  resize handle.** `compact-wheel.css` shows `#wheelGrip` again in `.winMin`, above the panel.
- **One number scales everything**: `CompactWheel.scaleFor(w, h)` (pure) → `{layout:'wide'|'tall', k}` from
  `BASE` (620 × 280 wide, 340 × 480 tall; tall below w/h 1.15), the smaller ratio, clamped to `K_MIN`…`K_MAX`.
  `CompactWheel.fit(box)` writes `--cw-k` and `data-cw-layout` on `#wheelCard`; `applyWheelWin` calls it on every
  drag step (and `clearFit` in the full wheel), a ResizeObserver catches the rest. **Every length in
  compact-wheel.css is `calc(var(--k) * Npx)`** (or `--kh` for the title bar, or a cq unit for pictures); a bare
  pixel size stops that one thing scaling, and `tools/compact-wheel-tests.mjs` fails on one.
- **The reel moves in base pixels times `--cw-k`** (`reelTransform`); `offset` / `ROW` / `CENTER` stay pure.
  The strip is centred in the slot (`top: calc(50% - k·38px)`), so the slot may shrink (to 46k) without the
  chosen name going off centre.
- **1v1 cards are size containers** like the team cards: the picture takes the card height minus the scaled
  text (`--cw-text-h`), never more than its width; a duel wider than 7:2 puts pictures beside names
  (`@container cwduel`). `clampWheelWin` lets the compact box go down to `MIN_W` × `MIN_H` (240 × 170).
- `#cwClass` mirrors `#wheelClassSelect` and hands a change BACK to it as a `change` event, so `wheelSetClass`
  stays the one door. The compact files load with `?v=1.190.0`.
- Run `node --test tools/compact-wheel-tests.mjs`, `node tools/wheel-check.mjs`,
  `node tools/quick-wheel-browser-check.mjs` and `node tools/team-battle-browser-check.mjs` (a resize sweep
  from 240 × 170 to full screen, tall windows and a real corner drag).

## 🖼 ChatGPT Images 2.6 (v1.189.0)

Every picture now draws with OpenAI's Images 2.6 models: **`gpt-image-2.6-flare`** (default, fast iteration) and
**`gpt-image-2.6-sunburst`** (precise edits). Same token rates as 2.5 (text in US$5, image in US$8, image out US$30 per
1M) but more output tokens per picture at low/medium quality. They serve `/images/generations` and `/images/edits` only.

- `OPENAI_IMAGE_26_RE` is the family; `OPENAI_IMAGE_25_RE` is kept only to recognise old picks. The dropdown no longer
  offers 2.5. `OPENAI_IMAGE_GEN` is `images26`: a stored 2.5 pick (this device AND the admin's settings record, via
  `openAiLiftImageModel`) is lifted ONCE to its twin by `openAiImageTwin26` (Flare → 2.6 Flare, Sunburst → 2.6 Sunburst).
- `polymathlc/math` (client + `openAiImage` server, which also moves 2.5 requests up to 2.6) and `polymathlc/cer`
  moved in the same change.

## 🖼 The question with its figure, and 👆 the cells open (v1.188.0)

`lo-practice.js` / `.css` / `tools/lo-practice-tests.mjs` and `lo-marks.js` / `.css` / `tools/lo-marks-tests.mjs` are byte for
byte Study Buddy's (v1.80.0) — see the 🖼 v2 note at the top of lo-practice.js. The practice window and the hover card draw
each mistake with the figures Study Buddy cut out and cleaned (the mirror row's `figs` / `img` / `sh`, links only), and a
fresh practice question is asked of the SAME figure (`[[FIG n]]` blocks). In `lo-view.js` a coloured cell is a door:
`onCell: cellOpen` opens the practice window on that paper's questions for that objective, `onCellHover` opens
`LoPractice.preview` (the question, its figure and a ✍️ try box). Ans Key passes no `rebuild` — a teacher's device never
writes a student's pictures. The lo-* files now load with `?v=1.188.0`. Run `node --test tools/lo-view-tests.mjs
tools/lo-practice-tests.mjs tools/lo-marks-tests.mjs`.

## ✏️ Practice from the objective table (v1.187.0)

`lo-practice.js`/`.css`/`tools/lo-practice-tests.mjs` are byte for byte Study Buddy's. `LoView.open` takes `ask`
(`loPracticeAsk` in index.html, grounded — notes-tests flags any ungrounded askGemini caller) and `parse`; lo-view.js
reads `profile.tutorMistakes` (maths only) and passes `onRow`/`onSheet`/`onPractice` to `LoMarks.mount`.

## 📐 The objective table (v1.186.0)

- `lo-marks.js` (`window.LoMarks`), `lo-marks.css` and `tools/lo-marks-tests.mjs` are **byte for byte Study
  Buddy's** (`polymathlc/tutor` v1.78.0). The catalogue `MATH_TREE` is the maths app's `MOE_SYLLABUS` (P1–P6,
  240 objectives; the test compares it when polymathlc/math is checked out beside). Ids are for ever — append,
  never renumber. Change the files in tutor and copy them here (or the other way), never fork.
- Study Buddy is the ONE writer: `studentProfiles/{uid}.tutorLos.{worksheetId}` = `{ v, ws, sub:'math', lvl, at,
  r:[{ l, k, p, q, x, g, a, s }] }` (objective id, topic key, unplaced words, questions, marks on paper, got,
  attempted, `"3=2/2 5=-/1"`). `LoMarks.sheetsOf` reads it safely; `matrix` builds the table; `mount` draws it
  with textContent only.
- `lo-view.js` / `lo-view.css` (`window.LoView`) is the window, opened from the 📐 Objectives button on
  `studentAdminRow` (teacher only, `open` refuses again). It draws the row it was handed, then the live row.
  It writes nothing. Tests: `tools/lo-view-tests.mjs`.

## 🧩 The gap view and 🎯 concept tags (v1.185.0)

- `concept-tags.js` (`window.ConceptTags`) is **byte for byte Study Buddy's** (`polymathlc/tutor` v1.76.0): the
  fixed tag catalogue per subject plus topic extras, `clean`, `sheetEntry`, `summarize` (trend by RATE per
  attempted question, older half of the papers vs newer half), `fromMistakes`, `hintBlock`. Pure, no calls.
  Copy changes across from tutor; `tools/concept-tags-tests.mjs` is the same file in both repos and compares
  the two copies when both are checked out side by side. **A tag id is for ever.**
- Study Buddy is the ONLY writer: `studentProfiles/{uid}.tutorGaps.{worksheetId}` =
  `{ ws, sub, lvl, at, n, w, tags: [{ t, q, why, v, top, p, mid }] }` (one entry per marked worksheet, a re-mark
  replaces it, 80 kept), and `tutorMistakes` rows now carry `id` / `tg` / `why` so `mid` links a slip to its
  mirror row (picture, what they wrote, the answer).
- `gap-view.js` / `gap-view.css` (`window.GapView` {open, close, count, pure}) draw the per-student page from
  `pure.viewModel(profile, subject, now)`; textContent only, https pictures only, no writes, `open` refuses
  unless `isTeacher()`. Opened from `studentAdminRow`'s **🧩 Gaps** button (re-reads the live row).
- Run `node --test tools/gap-view-tests.mjs tools/concept-tags-tests.mjs`.

## 📲 Installable app (Polymath install kit v2.0.0) — v1.161.0

- **The files.** `pwa-install.js` (the installer), `sw.js` (the offline-fallback worker, scope `/anskey/`), `offline.html` (self-contained: no outside files), `manifest.webmanifest` (name **Polymath Answer Keys**, short name **Answer Keys**, theme `#FFE0B2` = `--accent`), `assets/app-icons/` (192/512 `any`, 192/512 `maskable`, 180 opaque `apple-touch-icon`, 32 favicon; drawn by the kit from its app registry), the head tags at the top of `index.html` (each appears once; the comment above them explains the iPad full-screen reason), and the `<script defer src="pwa-install.js?v=2.0.0" data-app-key="anskey" …>` tag just before the Firebase AI module at the end of the page. It must stay a classic script, not `type="module"`.
- **The manifest's identity is `id: "./"`.** The old manifest had no `id`, so its implicit id was its `start_url` `.`, which resolves to the same `/anskey/`. That is why copies installed before v1.161.0 update in place rather than turn into a second app. Never change `id`, `start_url` or `scope`.
- **`pwa-install.js` is byte for byte the kit shared by every Polymath app.** polymathlc/cer carries copies in `student/` and `online/`. Change it in all of them together, from the kit, and never fork it here. Its `?v=` is the KIT version (`2.0.0`), not `APP_VERSION`, so a kit update reaches phones at once. App-specific behaviour goes in this repo's CSS or markup, never in the file.
- **`sw.js` never caches the app.** It answers only same-origin GET navigations, network first, and shows `offline.html` when the network fails. Scripts, Firebase, Storage, PDFs, lesson videos, POSTs and other origins get no `respondWith` at all, so releases still reach phones the moment they are pushed. Every Polymath app shares one origin's (polymathlc.com.sg) Cache Storage, so this worker only creates and deletes caches named `polymath-anskey-shell-*`. Never touch another prefix. `SW_VERSION` is the kit's, not `APP_VERSION`.
- **Controls start `data-pwa-hidden`** (the hiding rule is inline in the head, so nothing flashes). The installer shows them, and hides them inside the installed app and inside any frame. Polymath Online shows Ans Key in an iframe (`openAnskey` in cer `online/portal.js`): there the button, the floating button and the worker registration are all absent. Do not add an install control or a worker registration that skips the kit, or the embed shows it.
- **The header control** is `.headerInstallBtn` in `.polymath-header`, between `.headerSpacer` and `#appsMenu`. It is static markup, outside every role gate, so students, the teacher and share-link visitors all get it. Below 1120px it is the 📲 alone, because the teacher's header row exactly fills a 1024px iPad. It has no id, so the favourites bar ignores it. The app's tooltip code turns its title into `data-tip` like every header button.
- **The floating button** (`.pwa-fab`, bottom right) shows only when no header control is on screen. A repo-local rule in the head hides it in `body.immersive`, `body.headerHidden` and `body.lessonScreenRec`: those screens are cleared on purpose, and the bottom-right corner belongs to Up next (`.onlineNextCard`) and the AI job chips (`#aiJobTray`).
- Sign-in already uses `signInWithRedirect` when running standalone (`standaloneApp()`), so Google sign-in works inside the installed app.
- **Run** `node --test tools/pwa-install-tests.mjs` and `PW=/path/to/playwright/index.mjs node tools/pwa-install-browser.mjs` after touching any of it (both in CI: `.github/workflows/installable-app.yml`). The browser check asks Chrome whether the page is installable, takes it offline, presses the button on a computer and on an iPhone, opens it "installed", dismisses the floating button and embeds the page in another origin's iframe.

- **The offline page carries its icon inline (sw 2.0.1, v1.161.1).** `sw.js` answers page loads only, so an
  icon file beside `offline.html` could never arrive with no connection (it showed as a broken picture).
  The icon is a `data:` URI inside `offline.html`, `PRECACHE` is just the offline page, and `SW_VERSION`
  went to 2.0.1 so installed copies re-cache it. The kit's browser harness checks the icon shows offline.

## 🪄 Living apps (v1.162.0)

- `living-apps.js` / `living-apps.css` own the feature (`window.LivingApps`: `create(env)`, `pure`, `paintCover`). index.html holds only the glue between `🪄 Living apps — glue` and `End living apps glue` (`lappInit`, `lappAddToPage`, `lappUpdateOnPage`, `lappOpen`, `lappEdit`, `lappPracticeCopies`, `lappRoleChanged`, `lappWorksheetChanged`), `#livingAppBtn` (in `TEACHER_TOOLBAR_IDS`) and `<script>lappInit();</script>` after the module's tag.
- **A living app is an `ainote` of kind `'paste'` with `a.lapp = {v:1, title, html, hash, wand, at}`.** `src` is the painted cover (JPEG, `COVER_W`×`COVER_H`). `annLivingApp(a)` is the one predicate. Never add an annotation type for it: being a frameless pasted picture is what gives it move, resize, lock, erase, undo, save and both PDF paths. `normalizeApp` is the one door into `lapp` (empty, over `MAX_CHARS` 600,000, or not HTML is refused in words).
- **The app runs only in the stage's / preview's iframe**: `sandbox="allow-scripts"` (never `allow-same-origin`) and `sandboxDocument`'s trusted head — the CSP, then the wand bridge — written BEFORE the author's markup. The CSP shuts connect-src, form-action and frame-src; it allows https images and Google Fonts only.
- **🪄 The wand is a message**: the stage posts `{polymath:'wand', action:'cast'}`; `WAND_BRIDGE` (inside the frame, answers only `parent`) tries a cancellable `polymath:wand` event, then `window.polymathWand`, then the app's own wand (`[data-polymath-wand]`, `.btn-wand`, `button.wand`, `[data-wand]` nearest the middle — clicked unless `aria-pressed="true"`) and taps its target (`data-wand-target`, else `.wand-target` / `.figure-stage` / `[data-wand-stage]` in the same article/section), then a play button; it replies `wand-result` and the stage says what happened (`castMessage`). The stage listens only to its own frame's `contentWindow`. The first cast waits for the bridge's `wand-ready`.
- Teacher-only to add or change (`wheelTeacher()` in every glue handler, `teacher()` in `openAdder` / `commitAdder`). Everyone may open one: a student's or share visitor's tap opens it in `pointerdown` (the block after the bank question's), except a drawing tool in a writer's hand. Practice keeps locked copies; the questions-only print keeps the cover. The stage and adder close on a role or worksheet change, and on Escape.
- Run `node --test tools/living-apps-tests.mjs` (pure helpers, the bridge in a vm, the glue) and `node tools/living-apps-check.mjs` (real Chromium: file → preview → page → stage → the app's own wand stepped by 🪄, sandbox escape attempts, student tap, practice; `LA_SAMPLE=<app.html>` also drives a real app). It is in CI.

## 📲 Living apps on paper: hosted + QR (v1.163.0)

- `lappPublish` / `lappQrLinks` (glue, after `lappWorksheetChanged`) run before `buildAnnotatedPdf` in `downloadAnnotated` and `runPrint`, which pass `opts.lappQr` = `{annId: viewerUrl}`. `buildAnnotatedPdf` draws each code with `LivingApps.drawQrOnPdf(…, rect, QuestionBank.pure.qrMatrix, qrRuns)` on the cover (`qrOnCover`: the left, over the wand art, never off the cover) plus a link over the cover.
- **Storage is content-addressed**: `pdf-annotator/living-<contentHash>.json` = `publishPayload` (`{v,title,html,hash}`, nothing about the worksheet or the teacher). `getDownloadURL` first, `putString` only when missing. Only the token is kept, as `a.lapp.pub = {hash, token}`; `publishedFor` reuses it only while `pub.hash === contentHash(html)`, so a changed app never gets the old code. Only the teacher (`wheelTeacher()`) uploads; a student print reuses `pub` or prints without a code. An upload failure never fails the export.
- **`living.html`** is the code's target: `?a=<hash>&t=<token>` (`viewerUrl` / `parseViewerQuery`). It fetches `mediaUrl` (rebuilt from `BUCKET` + hash, never a URL from the query), checks `readPublished` (hash must match), then `LivingApps.create({role:'student'})` and `open('hosted',{cast:true})`: the same sandbox, CSP and wand. No Firebase SDK, no sign-in, no writes. It relies on the bucket's CORS (`cors.json`, origin *).
- Run `node --test tools/living-apps-tests.mjs` and `node tools/living-apps-check.mjs` (fake Storage, the exported PDF's link, the viewer on a phone, bad tokens; `PDF_LIB=` offline).

## 📲 The living app window's own QR code (v1.164.0)

- The stage draws `.laQr` (bottom-right of `.laStageBody`, outside the frame) from `env.qrLink(id)` → URL and `env.qrMatrix(url)`, rendered by the pure `qrSvg` (one path, 4-module quiet zone). `📲 QR` (`data-la="qr"`) toggles it; a tap on the code toggles `.laQrBig`. A late link for a closed or replaced stage is dropped (`stage !== s`).
- The glue's `lappQrLink(id)` is `lappPublish` + `lappRememberPub` + `viewerUrl`: it opens THIS app alone (living.html), never `shareUrl`/`printQrUrl`. Teacher's open hosts it; anyone else gets a code only from an existing `pub`, else no card. living.html passes no `qrLink`, so the hosted page shows no code.
- Run `node --test tools/living-apps-tests.mjs` and `node tools/living-apps-check.mjs` (the code drawn must equal the code for the viewer link).

## 🏰 Lesson start: the quest rules behind a castle gate (v1.166.0)

- `lesson-splash.js` / `lesson-splash.css` own the feature (`window.LessonSplash`: `create(env)`, `pure`). index.html holds only the glue between `🏰 Lesson start — glue` and `End lesson start glue` (`lsplashTeacher`, `lsplashReadLocal`/`WriteLocal`, `lsplashReadCloud`, `lsplashSave`, `lsplashInit`, `lsplashOpen`, `lsplashRoleChanged`), `#lessonSplashBtn` (toolbar, beside the Wheel; shown by `applyRewardVisibility`) and `<script>lsplashInit();</script>` after the module's tag. The Press Start 2P face is loaded for its headings only.
- **The rules live in `adminSettings/{uid}.lessonSplash`** (the AI Engine's record, `aiEngineDocRef`), written with `{ merge: true }` so nothing else in the record is touched, and on the device as `polymath.lessonSplash.v1:{uid}` (written FIRST, so a refused write never loses an edit). `pure.clean` is the one door into the shape `{v, kicker, cover, title, items:[{icon, who, text, reward}], at}`; an empty board is refused. `pure.newer` picks the copy with the later `at`.
- **Teacher only**: `lsplashTeacher()` = admin, no `actingStudent`, not a share visitor; asked by the button handler, `lsplashSave`, and `env.teacher()` in every module action. A role or account change closes it (`lsplashRoleChanged`).
- **Stickers are existing art only**: hero `*-genders-sheet.png` (4 × 4), boss `bosses/atlas-NN.png` (5 × 2), `chung-sheet.png` (4 × 2), via `spriteStyle`. `stickerSpots` is a seeded jittered grid that skips anything touching the title / the board / the toolbar; `stickerPicks` alternates heroes and bosses, uses every hero form before repeating and always includes Chung. The die-cut look is stacked `drop-shadow`s on the sticker; the PASTEL look is the `filter` on `.lsArt` (Zhi Kai asked for pastel, light, small and evenly peppered). Spots are a brick-pattern grid with small jitter so the spacing stays even (the test checks nearest-neighbour spread).
- **The gate** (`enterGate`): doors slide shut (`GATE.shut`), shake + dust + bar drops, the cover is swapped for the board BEHIND the shut gate, the bar lifts, the doors open (`GATE.open`). The CSS transition times must equal `GATE` (the test reads both). Reduced motion skips the gate. Every key pressed in it stops there.
- Run `node --test tools/lesson-splash-tests.mjs` and `node tools/lesson-splash-check.mjs` (real Chromium: teacher-only button, stickers off the title and on screen, doors closing across the full width, the bar, the rules, edit/reorder/save/cancel/empty refusal, account + device copies, a second device, handover/sign-out, iPad, phone, reduced motion; in CI).

### 🏰 Homework earns +2 (v1.175.0)

- `DEFAULT.items[2]` is `HOMEWORK` (*Complete your homework, if any was set — and take note of any new homework*, `+2 points`). The board's `v` is `VERSION` (2).
- `upgrade(data)` (pure, inside `clean`) lifts a board below v2: ONLY a line whose text is exactly `HOMEWORK_V1.text` with an empty reward (`isOldHomework`) becomes `HOMEWORK`'s text and reward. It never edits its input, keeps `at`, and never looks at a v2 board — so a teacher who removes the points after the lift keeps them removed. Never lift by "contains homework": a line the teacher rewrote is theirs.
- The rewards on the board are text shown to the class; they award nothing by themselves (points still go through the wheel / Reward window).
- Run `node --test tools/lesson-splash-tests.mjs` and `node tools/lesson-splash-check.mjs` (a v1 board from the account shows +2 and writes nothing).

## 🚪 The rune door (v1.168.0)

- `rune-door.js` / `rune-door.css` own the feature (`window.RuneDoor`: `create(env)`, `scene`, `introTimeline` / `idleTimeline` / `ambientTimeline` / `openTimeline` / `filmTimeline`, `composition`, `pure`). index.html holds only the glue between `🚪 Rune door — glue` and `End rune door glue` (`rdoorRole`, `rdoorRef`, `rdoorWho`, `rdoorSeenKey`, `rdoorReadSeen` / `rdoorWriteSeen`, `rdoorName`, `rdoorInit`, `rdoorOpen`, `rdoorRoleChanged`), `#runeDoorBtn` (shown by `applyRewardVisibility`, which also calls `rdoorRoleChanged`), the Cinzel font link and `vendor/gsap.min.js` + `rune-door.js` + `<script>rdoorInit();</script>` after the lesson-start tags.
- **The switch is `runeDoor/main`** = `{v, on, epoch, inscription, teacherUid, at}` under the shared rules' catch-all (like `liveCamRooms/main`; no rules migration). `pure.clean` is the one door into it. Only the teacher writes (`teacher()` in `write`, `setOn`, `showAgain`, `saveInscription`, `preview`, `openPanel`; `rdoorRole()` in the button handler). Students listen with `onSnapshot`; `shouldShow` = on, a real epoch, not this device's `polymath.runeDoor.seen.v1:{uid[:actingName]}`. On / 🔁 Show it again = `nextEpoch` (always later). Off removes a door that is still sealed. The epoch is recorded at the TOUCH, never by a preview.
- **It is a HyperFrames composition.** Every motion is a GSAP tween — rune-door.css has no `@keyframes` / `animation` (the test fails on one), or the film and the app would run on different clocks. `rune-door.html` registers `filmTimeline` (intro + `TIMES.filmIdle` breaths + touch + open) PAUSED on `window.__timelines['rune-door']` (= its `data-composition-id`); its clips' `data-duration` must equal the film's length. Sparks and embers come from the seeded `rng`: a render must repeat. The app plays the same timelines live: ambient (for ever) + intro → idle (for ever) → open on the touch.
- **The doorway is a hole.** The wall, the warm light, the magic light and the vignette are one evenodd path with `archPath()` cut out, and nothing behind the leaves is opaque (the glow fades to 0), so the leaves open onto the real worksheet. Never give `.rdBeyond` a background.
- **SVG origins are set once, up front** (`gsap.set([...], {transformOrigin:'50% 50%'})` in `openTimeline`). GSAP's smoothOrigin keeps an SVG element where it is when its origin changes mid-tween, so an origin first given in a later tween leaves the halo drifting off to one side; `svgOrigin` was measured from the wrong corner of the rune's centred viewBox.
- Letters light through `fill-opacity` (an SVG `tspan` ignores `opacity`). The leaves darken by tweening `filter` from the CSS `brightness(1)`. Keys and pointers stop at `.rdBack`; Tab stays on the rune. Reduced motion: no spin or swing, a fade.
- Run `node --test tools/rune-door-tests.mjs` and `node tools/rune-door-check.mjs` (real Chromium: teacher panel, preview, student door, lit / spin / swing, worksheet visible through the doorway, show again, off, new inscription, Enter, handover, phone, reduced motion, the film's timeline and deterministic seeking; in CI).

### The logo and the premium look (v1.171.0)

- **The logo is TRACED from the centre's logo file** (`LOGO` / `LOGO_FACES` / `logoFaces`): two isometric bars crossing to make an M, the magenta bar's top painted first and the teal bar OVER it, each with a top, a front, a folded foot and the shadow in the fold, in the file's own six colours byte for byte. `COLORS.teal` / `COLORS.magenta` ARE the logo's fronts (`#7ebfca` / `#c60085`), so the glow, the inscription and the sparks are the logo's colours. `tools/rune-door-tests.mjs` checks 14 points read off the file land on faces of the right colour. Never redraw it by eye.
- **Every material is lit, not flat** (`reliefFilter`): fractal noise plus a blur of the shape's own outline (that is what bevels each stone and plank) through a diffuse and a specular light, multiplied into the colour. **The height `k2·noise + k3·edge` must stay under 1** (the test checks): a sum that clips at 1 is flat, and the stone rendered as smooth plastic with texture only at its edges.
- **The wall and the floor are two patterns of ONE course each** (`coursePattern`, the second shifted half a tile and one course), lit inside the tile. No stone may cross its tile's edge, or it is lit from two patches of noise and a pale stripe runs up the wall where the tile repeats.
- **The right leaf is turned over INSIDE every filtered group** (`M()` in `leafSvg`), never round one: a lighting filter on a group with a negative scale renders BLACK in Chrome, and so does a CSS `scaleX(-1)` on the SVG. The test walks the right leaf's markup for a filter inside a flip; the browser check measures both leaves' brightness.
- **The frame is two SVGs: `.rdFrame` (still: wall, floor, stones, keystone) and `.rdFrameFx` (moving: the breathing torchlight, the magic, the vignette, the inscription, the step runes), each `will-change: transform`.** One element's opacity changing repaints its whole SVG and layer; in one SVG every torch flicker re-lit every filtered stone and the scene ran at a fifth of its frame rate. Never animate anything inside `.rdFrame`. The vignette sits UNDER the lettering, or it puts the lit inscription out, and the CSS `filter` stays off `.rdLit` (CSS beats the `filter` attribute that gives it its glow).
- The medallion: an iron boss with rivets, two `facetStar`s (each point cut into a lit and a shaded facet), a gilded bezel, an enamel band with the rim glyphs and eight teal/magenta gems, the logo under glass. The hint and the welcome are centred with GSAP `xPercent: -50` (GSAP reads a CSS `translateX(-50%)` back as pixels, and the welcome landed off to the right).

## 🔳 Read QR: drag over a code, open it in a window here (v1.178.0)

- `qr-reader.js` / `qr-reader.css` own it (`window.QrReader`: `create(env)`, `pure`, `decodeCanvas`, `loadDecoder`). index.html holds only the glue between `🔳 Read QR — glue` and `End Read QR glue` (`qrReadIdentity`, `qrReadPaintWorksheet`, `qrReadIsWorksheetNode`, `qrReadInit`, `qrReadStart`, `qrReadRoleChanged`), `#qrReadBtn` (toolbar after `#snipBtn`, **Shift+Q**, NOT in `TEACHER_TOOLBAR_IDS`: it is for everyone) and `<script>qrReadInit();</script>` after the module's tag. The decoder is `vendor/jsQR.js` (Apache-2.0), fetched only when the layer first goes up; the browser's `BarcodeDetector` is tried first where it exists.
- **The worksheet is painted by `snipPaintRegion(rect, k, ctx)`**, which 📸 Snip & pin's `snipCapture` now calls too: one painter, so the two can never disagree about what is under a box. Other pictures under the box (`img` / `canvas` / inline `svg`, never the worksheet's own) are drawn on top; a cross-site picture is skipped (`sameOriginImage` / `readable`), because it would taint the whole capture.
- **A tight box must still read**: every attempt pads the picture with white (`QUIET_PAD`), flattens transparency on white (an SVG code's light modules are transparent), tries `decodePlan` sizes and `inversionAttempts: 'attemptBoth'`.
- **`pure.classify` is the one door**: only http(s) (or a bare `www.` / known domain, opened over https) goes in the frame; credentials in a link, `javascript:` / `data:` / `file:` / `blob:` are `blocked` text. A read is written with `textContent` only (the test fails on an `innerHTML` carrying a read). The frame is sandboxed. A site that refuses framing cannot be detected, so ↗ Open is always there.
- Windows: `#qrWins` (z 4350, over the living app stage) and `#qrLayer` (z 4400). `.qrWin` is NOT `overflow: hidden` (a rounded clip is not hit at its corners, so the nw / ne grabs were dead); the head and body round themselves. `.qrwShield` covers the frame while dragging, or the frame swallows the pointer. `resizeBox` moves only the dragged edge and stops it at the minimum. `roleChanged` closes every window when `identity()` changes (uid + acting student + share), never for a mere role re-check. Only the last box is stored (`polymath.qrReaderWin.v1`); nothing read is.
- Run `node --test tools/qr-reader-tests.mjs` and `node tools/qr-reader-check.mjs` (in CI).

## 📲 Simpler QR codes (v1.165.0)

- `packCode` / `unpackCode` in `living-apps.js`: the viewer link is `living.html?<31 base64url chars>` = 23 bytes (app length 3, FNV hash 4, UUID token 16). `viewerUrl` packs when the token is a UUID, else keeps `?a=&t=`; `parseViewerQuery` reads both forever (codes are on paper). ~76 chars → a version-4 (33 × 33) code.
- `QuestionBank.pure.qrMatrix(text, fn, level)` defaults to error correction `'L'` (was `'M'`) for every code; the worksheet's page-1 code is `QR_PT` 72.
- Run `node --test tools/living-apps-tests.mjs` and `node tools/living-apps-check.mjs` (the old long link still opens; a wrong packed token is refused).

## 📚 The living app library (v1.167.0)

- `living-library.js` / `living-library.css` own the window (`window.LivingLibrary`: `create(env)`, `pure`). index.html holds only the glue between `📚 Living app library — glue` and `End living app library glue` (`llibRef`, `llibSheet`, `llibRemember`, `llibAfterSave`, `llibScan`, `llibStudents`, `llibRecordSent`, `llibInit`), `#livingLibBtn` (in `TEACHER_TOOLBAR_IDS`) and `<script>llibInit();</script>` after the module's tag.
- **Storage:** `users/{teacherUid}/livingApps/{contentHash}`. `entryWrite` gives `{v, hash, token, title, wand, lastAt, sheets:{docId:{name, level, subject, at}}}`, merged with `{merge:true}`, so a second worksheet adds a sheet. `sentCount` / `lastSentAt` come from `llibRecordSent`. **It never holds the app's HTML** (that is the hosted file's) or anything about a student. `readEntry` is the one reader.
- **Filled by every path that makes a code:** both saves call `llibAfterSave()` AFTER `writeAnnotations`, and `lappQrLink` / `lappQrLinks` call `llibRemember`.
  - `llibAfterSave` hosts each living app on the open sheet through `lappPublish` and keeps `pub` on the annotation.
  - It runs one at a time (`llibSyncing` / `llibSyncAgain`), never in practice, and never writes onto a worksheet opened mid-run (`docAtStart`).
  - `llibSeen` skips writes already made this visit, and is cleared when the person changes.
- **🔎 `llibScan`** reads only this teacher's `pdfAnnotator` docs (`ownerUid`), through `readAnnotationJson`, finds apps with `scanAnnotations(anns, contentHash)` and hosts any without a copy (the same content-addressed file an export makes).
- **📨 Sending is the teacher's own Gmail**: `gmailUrl` (`authuser` = the teacher, To = the teacher, students in **Bcc**). There is no server and no mail key.
  - `sendPlan` keeps a link under `GMAIL_URL_MAX` / `MAILTO_URL_MAX`. When it is too long, it drops the body to the clipboard; the addresses always arrive.
  - Recipients come from `studentProfiles` with an email (`studentRecipients`; `managed` students have none). "both" counts for either subject. `mergeRecipients` dedupes and keeps the teacher out of Bcc.
- Teacher-only: `wheelTeacher()` in every glue handler and in `open`. `lappRoleChanged` calls `llib.roleChanged()`. The window's keys stop at `.llBack`, and a capture Escape catches focus that fell back to the page.
- Run `node --test tools/living-library-tests.mjs` and `node tools/living-library-check.mjs` (real Chromium, an in-memory Firestore/Storage: save files once, scan, QR = viewer link, Gmail URL, forget, phone, student). It is in CI.

## ☁ The library is where a living app lives, 📝 as a question, 📋 the AI prompt (v1.179.0)

- `living-question.js` / `living-question.css` own the question on paper and the prompt (`window.LivingQuestion`: `pure`, `create(env)` → `openPrompt`, `svgToPng`, `paintFigureCover`). It loads BEFORE `living-apps.js`. Glue: `annLivingQuestion`, `lappCanPlace`, `lappMeasureText`, `lappAddQuestion` (in the living apps glue) and `llibSaveApp`, `llibPlace`, `lqOpenPrompt` / `lqWin` (in the library glue).
- **Library first.** `commitAdder(mode)` calls `env.saveToLibrary` (= `llibSaveApp`: `lappPublish` + `entryWrite(app, pub, null, now, {library, level, subject, question})`) BEFORE painting the cover, bounded by `LIBRARY_WAIT_MS`; the app goes on the page already carrying `lapp.pub`. A failed or slow save never blocks the page (the next worksheet save files it). `canAdd` is always true; `canPlace` decides "Save to library" vs "Save and put on the page" / "☁ Library only". `openAdder({libraryOnly})` from the library's ➕ New app.
- **Codes never depend on a worksheet**: the hosted file is `pdf-annotator/living-<hash>.json` (no worksheet id) and a worksheet delete never touches it (the test pins it). `llibPlace` fetches by `mediaUrl(hash, token)` and `readPublished(text, hash)` only — never a URL from anywhere else — and asks `lappCanPlace()` again after its awaits. Entries may have no `sheets`; `readEntry` gives `inLibrary`, `addedAt`, `level`, `subject`, `question` ({parts, lines, marks, figure} — never the HTML).
- **The question block** is `<script type="application/json" id="polymath-question">` (or `data-polymath-question`) inside the app; `readSpec` / `cleanSpec` are the one door (stem, parts ≤ 8 with label/text/marks/lines/answer, lines ≤ 16, figure ≤ 200 KB via `cleanSvg`). An app with none still makes a question (`fallbackSpec`: its title + `DEFAULT_LINES`). A non-JSON `type` is refused in words.
- **`lappAddQuestion` adds ordinary annotations, never a new type**, in ONE `pushUndo`: text boxes (measured after a render) and `line`s (`lineAnn`) with `lq`, each part + its lines sharing a `grp`; the picture is an ordinary living app (`annLivingApp`) with `lq`, its `src` the figure painted by `paintFigureCover` (the diagram plus a gold strip on the LEFT). Model answers are text boxes with NO `lq` / `grp` (they are answers). `layout` is pure: from where the teacher looks → top margin → `LINE_GAP_MIN` → smaller figure → drop lines evenly (never a part's last one), `trimmed` toasted; nothing goes off the page.
- **The strip holds the printed QR code**: `stripWidth` measures the real `LivingApps.pure.qrOnCover` at every width `layout` can place the figure; change either and the test fails. `lappUpdateOnPage` repaints a question's figure from the new app.
- `annLivingQuestion` pieces are the WORKSHEET: `lappPracticeCopies` and the questions-only print keep them; `styleHarvestTyped` and `autoLearnWorthReading` skip their words (behind `typeof` guards — the notes harness cuts those sections); `runAnswerKey` is told them as questions.
- **📋 The prompt** (`buildPrompt`) asks for exactly what this app enforces: `normalizeApp`'s size, the CSP's closed network, `WAND_BRIDGE`'s wand (`.btn-wand[data-polymath-wand]`, `#stage.wand-target`, `window.polymathWand`) and `readSpec`'s block; its own example must parse through `readSpec` (tested). Change any of those and change the prompt. `extractHtml` takes the app out of a pasted AI reply (html fence > whole document > longest). `aiLink` prefills ChatGPT / Claude only while the link is ≤ `AI_URL_MAX`. The window's keys stop at `.lqBack` (z 4400), and the adder's and library's capture Escape handlers step aside for `.lqBack`.
- Teacher only: `wheelTeacher()` in `llibSaveApp`, `llibPlace`, `lappAddQuestion`, `lqOpenPrompt`, `lappCanPlace`; `isTeacher()` in the library's `place`. `lappRoleChanged` closes the prompt.
- Run `node --test tools/living-question-tests.mjs tools/living-library-tests.mjs tools/living-apps-tests.mjs` and `node tools/living-library-check.mjs` (real Chromium: AI reply pasted → library → question on the page, practice, library only, worksheets deleted then the code still opens, ➕ / 📝 from the library, the prompt, Escape layering, no worksheet, student) and `node tools/living-apps-check.mjs`.

### 📝 An app with no question block is READ as it is drawn (v1.180.0)

- **What changed.** "As a question" on an app with no block used to place `fallbackSpec`: only the title, plus the painted cover. Now `lappQuestionFor(app, cover, say)` in the glue runs `LivingApps.harvest(html)` whenever `LQ.needsHarvest(spec)`, which means there is no block, or the block has no figure.
- **The harvest frame.** It is the stage's sandbox: `allow-scripts`, `sandboxDocument`, never `allow-same-origin`. It sits ON screen (`left:0;top:0;opacity:0;z-index:-1`), because an off-screen frame is throttled and a requestAnimationFrame canvas would come back empty. It asks once `wand-ready` arrives (or after its load grace) plus `HARVEST_SETTLE_MS`, times out at `HARVEST_WAIT_MS`, and is always removed.
- **`HARVEST_BRIDGE`** is a second trusted script after `WAND_BRIDGE` and before the author's markup. It answers only `parent` and writes nothing.
  - It walks the drawn DOM in reading order and returns `{kind:'text'|'svg'|'png'|'url'|'table'}` blocks.
  - It skips controls (`SKIP` tags, `SKIP_ROLE`, wand/play/`.controls`, `data-polymath-skip`) and anything hidden, including opacity 0 and `aria-hidden`.
  - It writes each SVG's computed paint and font onto the clone (`SVG_PROPS`), because an SVG drawn as an `<img>` never sees the app's stylesheet.
- **`LivingQuestion.pure.cleanHarvest` is the ONE door.** It allows SVG through `cleanSvg(v, HARVEST_SVG_MAX)`, PNG data URLs only, https URLs only, at most `HARVEST_GRAPHICS_MAX` pictures, and capped table cells.
- **`specFromHarvest`** turns the cleaned blocks into the question:
  - It drops the heading that equals the title and any wand or button line (`CHROME_LINE_RE`).
  - `(a)` / `(ii)` / `a)` start parts (`PART_RE`), but `(1)`–`(4)` multiple-choice options stay words. Trailing `[2]` / `(2 marks)` gives the marks, and `partLines(marks)` gives the lines.
  - Fewer than 4 words puts the title first.
- **`mergeHarvest`:** a block's own words always win. A block with no figure borrows `graphics`, and the function never edits its input.
- **The figure.** `paintGraphicsCover` draws each graphic on its own canvas (an SVG via `svgToPng`, a table via `tableCanvas`, a picture via `imageCanvas`; a picture that taints the canvas is dropped). It sets them in rows with the pure `composeBoxes`, then `coverFromFigure` adds the same gold strip as `paintFigureCover`, so `stripWidth` and the QR rule are unchanged.
- **Fallbacks and updates.** The cover is used only when `drew === 'cover'`. `lappUpdateOnPage` repaints through `lappQuestionFor`.
- **Run** `node --test tools/living-question-tests.mjs` and `node tools/living-library-check.mjs`. The browser check reads a real app with a stylesheet-coloured SVG, a requestAnimationFrame canvas, a table, parts, buttons and a hidden answer, and checks the picture's pixels.

### 📝 The question bank's format, the tiny 🪄 and the corner QR (v1.181.0)

- **A living question is painted by `QuestionBank.paintQuestion`**, the bank's own painter, so it looks exactly like a portal question on the page. `LivingQuestion.pure.questionBlocks(spec, figure)` turns a spec into bank blocks: the stem `text`, ONE `image` (every non-table graphic composed by `paintGraphics`, or the block's `figure`), each table as a real `table`, each part a `text` with `part` / `subPart` / `marks`, and a `plainanswer` with `lines` and a `tag` (`q`, `p0`, `p1`…). `appBlocks` is ➕ Add to page's version (the title in bold + what the app draws). `paintQuestionPicture` / `paintAppPicture` paint them.
- **The bank's painter gained options and changed nothing for the bank:** `paintQuestion(q, { gutter, decorate })` adds a white gutter on the right and a hook drawn last, and reports `tags` (where each tagged block's ruled lines landed). `plainanswer` takes `lines` (the portal's blocks have none and keep their three). Called with no options, a bank question is byte for byte what it was.
- **It is ONE annotation**: an ordinary living app (`annLivingApp`) with `lq`, never loose text boxes and lines (`layout` / `lineAnn` / the gold strip / `stripWidth` are gone). Model answers are text boxes laid on the painted lines from `pic.tags`, with NO `lq`.
- **The corner**: `LivingApps.pure.cornerFor(w, h, CORNER_GUTTER)` is a small square at the top right of the gutter, kept on the annotation as `lqr` (fractions; `cleanCorner` is the one door, `lappSetCorner` the glue's). `drawCornerWand` paints the tiny wand there; `drawQrOnPdf(…, corner)` draws the QR as a plain square there (`qrInCorner`: no pad, border or label). An annotation without `lqr` (added before v1.181.0) keeps the old cover and `qrOnCover`.
- **`paintCover` is the plain card** (the title, the tiny wand, nothing else — no "Tap to bring it alive"). `lappAddToPage` puts it on at once and `lappRepaintLater` swaps in `lappPictureFor(app, cover, false)`; `lappUpdateOnPage` repaints either kind. A late picture is dropped when the annotation is gone, holds another app, or the device changed hands.
- **The app's furniture stays off the paper**: the bridge skips `DETAILS` / `SUMMARY` / `KBD` / `FORM` / `ASIDE` / `FOOTER`, class or id words in `CHROME_WORDS` (hints, help, stuck, scaffold, feedback, solution, reveal, answers, working, status, badge, kicker, tag, checks… — **never `wand`**: the wand's target `#stage.wand-target` is the diagram), `model-working`-style names and `aria-live` regions, and puts a space round inline boxes. `specFromHarvest` drops `CHROME_LINE_RE` and `LABEL_LINE_RE` lines, and a `STOP_LINE_RE` line ("Stuck on (b)?", "Model working", "Hint") closes the part it follows, so a scaffold's numbered questions never join it; a part read twice is one part.
- Run `node --test tools/living-question-tests.mjs tools/living-apps-tests.mjs`, `node tools/living-library-check.mjs` and `node tools/living-apps-check.mjs`.

### 📲 The corner is the QR in a square, "living app" under it; no logo on paper (v1.182.0)

- **The corner (`lqr`) is the QR square.** `CORNER_GUTTER` is 84 and `cornerFor` leaves `CORNER_LABEL_H` under the square. `drawCornerBadge(ctx, W, H, corner, matrix)` paints the QR there (`drawQrSquare`, ONE path filled once, so no hairline seams) and, under it, "living app" (`CORNER_LABEL`, `cornerLabelBox`) with the premium wand (`drawWand`: lacquer stick, gold ferrules, faceted star, halo).
- **The matrix is `pure.qrMatrixFor(app)`**: `publishedFor` + `viewerUrl(location.href, …)` + `QuestionBank.pure.qrMatrix`. It is the same link the paper (`lappQrLinks`) and the stage print, so the screen and the paper show one code. An app with no hosted copy gets a soft gold-edged square with the wand; paper still covers it with the code. `paintCover(app)` and `LivingQuestion.paintQuestionPicture(spec, app)` / `paintAppPicture(app, spec)` pass the app, and `paintCover` makes a short card at least `cornerMinHeight`.
- **The app's logo stays off the paper.** The bridge's `logo(el)` (`LOGO_WORDS` on class / id / alt / aria-label / title / file name / an SVG's `<title>`, or a picture inside `header` / `[role=banner]`) is asked of every SVG / CANVAS / IMG / PICTURE. `CHROME_WORDS` also drops logo / brand / wordmark / masthead boxes, and `CHROME_LINE_RE` drops a bare "Polymath (Learning Centre)" line.
- Run `node --test tools/living-question-tests.mjs` and `node tools/living-library-check.mjs` (the corner on screen must decode as the viewer link's matrix; a magenta header logo, brand box and logo SVG must leave no pixel on the picture).

### 📝 The whole question, in reading order (v1.184.0)

- **`specFromHarvest` builds `spec.flow`**: `{t:'text'}` (stem or lead-in), `{t:'fig', g}` (an index into `graphics`), `{t:'part', p}`, `{t:'answer', p}` (that part's working lines) and `{t:'lines'}` (the stem's own lines when there are no parts). `stem` is still the words before the first part, and each part's `text` is only its own words.
- **A stop line closes a part only once a part has started** (`STOP_LINE_LEN` 120). Before any part it is only help. Zhi Kai's "Alisha's frozen meat" lost its whole opening paragraph to "…acts out the model answer…" in the wand instructions.
- **A part is finished once its marks are read** (or a new part opens). Words after a finished part are the next lead-in, never more of the part. A picture inside an OPEN part keeps the part's words after it, and the working lines go under it.
- `isChromeLine` drops a long line only when it plainly talks about the wand, a button or submitting (up to `CHROME_LINE_LEN`). The bridge marks headings (`head`: H1–H6, or a block with a title / heading class word). `cleanHarvest` keeps the level, and the LEADING headings are dropped: they are the app's name.
- **`cleanFlow` is the one door**: known kinds only, real indexes only, each part once. If any part is missing, it returns null and the old layout is used (stem, one figure, parts). An app with a question block has no flow, so it keeps the old layout exactly.
- `questionBlocks(spec, figure, figs)` lays the flow out. `flowGroups` groups pictures with no words between them into ONE image, and `paintQuestionPicture` paints each group on its own. A table is still a real table. The tags `q` / `p0` / `p1` are unchanged, so model answers still land on their lines.
- Run `node --test tools/living-question-tests.mjs` and `node tools/living-library-check.mjs` (`APP_STORY`: the opening paragraph first, then the two diagrams and the lead-in in order).

### 📲 Folded: a living app is a QR code until 👁 Show (v1.192.0)

- **Every living app (and living question) is FOLDED by default.** Its picture is the badge
  `LivingApps.paintBadgeNow(app)` paints: the QR code in a square, "Living app" under it (`BADGE_LABEL`), nothing
  else. The full picture waits on `a.lfold = {src, w, h, ratio, lqr}`. **👁 Show / 🙈 Hide** on the picture bar
  (`lappToggleView`, teacher only, never in practice, one undo step) swap them.
- **`LivingApps.pure` is the one door**: `foldAnnotation` / `unfoldAnnotation` / `setFullPicture` / `wantsFold` /
  `fullPictureOf` / `badgeLayout` / `keepOnPage`. The glue never writes `lfold` itself (the test reads the file for
  it). `lappFitPicture` goes through `setFullPicture`, so a repaint or ✎ Change app updates the hidden picture and
  leaves the badge where it is.
- **The badge IS the annotation's own picture** (`src` / `w` / `h` / `ratio` / `lqr`), so the hit test, handles,
  lock, erase, lasso, save, thumbnails, the student's tap and both PDF paths need nothing new. `lqr` is the badge's
  square (`cleanCorner` now allows up to `BADGE_SQUARE_MAX` 0.95), so paper draws the vector code exactly over it.
- Unfolded = `lview: 'open'` (never folded by itself again) and `lmini` (the badge width the teacher sized). It
  folds and unfolds from the TOP-LEFT and never leaves the page.
- **Old worksheets fold once as their page is drawn**: `renderOverlay` calls `lappFoldLegacy(p.num)` behind a
  `typeof` guard (in memory; the next save keeps it). A living question with model answers on its lines
  (`lappAnswersOn`) is left shown, and `lappAddQuestion` with answers starts shown (`lview: 'open'`).
- A badge painted before the hosted copy existed (`lfoldQr` false) is repainted with its code in
  `lappRememberPub`.
- Run `node --test tools/living-apps-tests.mjs`, `node tools/living-apps-check.mjs` (lands folded, label pixels,
  Show / Hide / undo) and `node tools/living-library-check.mjs` (questions fold, the badge's square is the viewer
  link's QR).

## 🖥 Live lessons: the warning becomes "share your worksheet" (v1.248.0)

- Zhi Kai: "I want a reminder to share worksheet instead of record video from now onwards since I have live lesson recording anyway." `record-nudge.js` keeps ONE card with two modes (`state.mode` 'record' | 'share').
- **`gate(ctx)` opens with a live branch** when `ctx.live` (= `env.live()` = glue `recNudgeLive()`: `{sharing: !!webShareLive.kind, key}` while `webShareLive.live`, else null). In it the recording switches are ignored: teacher → `liveIgnored` (`live-off`) → sharing (`sharing`) → window-open → no-pages. Ink is not needed.
- `step` events: `live {now, key, why, hold}` (a new key restarts the grace; shows after `LIVE_GRACE_MS` 60 s), `share` (hides, restarts the grace: a cancelled picker comes back a minute later), `liveoff`. Hide in share mode snoozes `LIVE_AGAIN_MS` (3 min). The clock ticks every second only while live.
- The key is `live:` + the lesson epoch, cached in `recNudgeLiveEpoch` (`liveClass.state()` JSON-copies the whole session, so it is read once per lesson, not every tick). `webShareLiveChanged` calls `recNudgeChanged()`.
- **🖥 Share worksheet = `recNudgeShare()` = `liveClass.toggleShare()` called synchronously in the tap** (getDisplayMedia needs the user gesture), teacher only, never when already sharing. record-nudge.js itself never calls `toggleShare` (the test pins it).
- ☐ Ignore for this lesson: `LIVE_IGNORE_KEY` `polymath.shareNudge.ignore.v1` in sessionStorage (memory fallback). `#recNudge.rnShareMode` is blue, pulses, and sits at z 4300 above the live class window (4200); reduced motion stops the pulse. Both files load with `?v=1.248.0`.
- Run `node --test tools/record-nudge-tests.mjs tools/web-share-tests.mjs` and `node tools/record-nudge-check.mjs`.

## ⏺ Writing without recording: the "Not recording" warning (v1.173.0, v1.174.0, v1.183.0)

- `record-nudge.js` / `record-nudge.css` own it (`window.RecordNudge`: `create(env)`, `pure`). index.html holds only the glue between `⏺ Writing without recording — glue` and `End writing without recording glue` (`recNudgeInit`, `recNudgeTeacher`, `recNudgeWindowOpen`, `recNudgeInk`, `recNudgeChanged`, `recNudgeSyncSwitch`, `recNudgeRecord`), `#lessonNudgeAgain` in the Record lesson window and `<script>recNudgeInit();</script>` after the module's tag.
- **v1.174.0 — it was not coming up.** Zhi Kai wrote without recording and saw nothing. Removed gates, each of which kept it away silently for a whole lesson: `pending` (an older lesson waiting to save, or its device backup, is not a recording), `unsaved` (an unsaved sheet is keyed `UNSAVED_DOC`, the card's `subText(false)` says to save, and Record now presses `#saveBtn`), and "any open `.modalBack`" (a stroke that reached the page proves nothing was in front of it). `env.windowOpen` is now only `#lessonModal` / `#lessonExportModal`; `env.dialog` (any other non-float dialog) is read by `standWhy` alone and only takes a card that is UP down. `STROKES` 2 within `WINDOW_MS` 60 s. Never put those gates back without a way for the teacher to see why. `recNudgeWhy()` (on `window`) answers "why not" from the console.
- **v1.183.0 — it never stops by itself.** Zhi Kai forgot to record again after the card had timed out. `STROKES` is 1 (one stroke, or any typing in a text box on the page via `recNudgeTyping`, a capture `input` listener for `.annText[contenteditable="true"]` inside `#viewerArea`), and `SHOW_MS` / `IDLE_SNOOZE_MS` / `LATER_SNOOZE_MS` / `RECORD_SNOOZE_MS` are all 0: no time-out, no snooze. **Hide** (was "Not now") and Escape put it away only until the next mark; Record now with the window closed unrecorded, a dialog, a worksheet change all step it aside until the next mark. Only a recording, ☐ Ignore for this session and Don't warn me stop it. Never put a time-out or snooze back.
- **☐ Ignore for this session** (`.rnSessionBox`, `ignoreSession`, `SESSION_KEY` `polymath.recordNudge.session.v1` in **sessionStorage**, memory fallback): gate reason `session-off`. `enabled()` is pref on AND not session-ignored; the Record window's switch `setEnabled(true)` clears both. sessionStorage holds only `SESSION_KEY`, localStorage only `PREF_KEY` (the test checks).
- **Told by:** `finishPointer` at BOTH commit points (the text box, and a stroke inside `!tooSmall` — never a stroke too small to keep), `lessonBar` (a recording started), `applyRoleUI`, `loadPdf` and `lessonOpenModal`. Every call from outside the glue is behind a `typeof` guard (the vm harnesses cut those sections).
- **The decisions are pure:** `gate(ctx)` (off → session-off → not-teacher → recording → playback → window-open → no-pages → not-ink) and `step(state, event)`, the ONE place it shows or hides. `STROKES` (1) mark brings it up; `SHOW_MS` 0 means a tick never hides it, and the three snoozes are 0 (the snooze map stays, empty). Hide = until the next mark; the stored things are the off switch `polymath.recordNudge.v1` (`'0'` = off, localStorage) and the session switch (sessionStorage).
- **Writing is `LESSON_TYPES`** (`INK_TYPES` must equal it; the test reads both). Float windows (`.modalBack.floatWin`) never count; any other open `.modalBack` only takes a card that is up down (`standWhy`), it never stops a mark counting.
- **● Record now is `lessonOpen()`** — the toolbar's own door — and lights `#lessonStartBtn` (`.rnCue`) without focusing it. Never call `lessonStart` or open a device from here: the window keeps the iPad one-capture rule, the in-tap window share and the missing-camera rules. Teacher only: `env.teacher()` = `lessonTeacher()`, asked again in `recNudgeRecord`.
- The box never takes the focus, stops its keys (Escape = Hide) and pointer events, sits over the top of `#viewerArea` (z 93), hides in `body.lessonScreenRec` and in print.
- Run `node --test tools/record-nudge-tests.mjs` and `node tools/record-nudge-check.mjs` (real Chromium: one real pen stroke brings it up, it stays up untouched, Hide lasts one mark, typing in a page text box counts and a field elsewhere does not, a student / practice / unsaved sheet never sees it, Record now opens the window with Start lit, a recording starting hides it, Hide / Don't warn me / the window's switch, phone; in CI).

## 🔎 Command search: find any button by name (v1.170.0)

- `command-search.js` / `command-search.css` own it (`window.CommandSearch`: `create(env)`, `pure`). index.html holds only the glue between `🔎 Command search — glue` and `End command search glue` (`cmdSearchInit`, `cmdSearchOpen`, `cmdSearchIdentity`, `cmdSearchRoleChanged`, called from `applyRewardVisibility`), the toolbar's search bar `.cmdBar` (v1.172.0, replaced `.cmdSearchBtn`; **no ids on purpose** — the favourites bar offers buttons by id) and `<script>cmdSearchInit();</script>` after the module's tag.
- Keys: **Ctrl/⌘+K** is handled BEFORE the `editingText` return (works mid-typing); **/** after it (never steals a typed slash). Every key inside `#cmdSearch` stops there, and `open()` focuses the field synchronously, or a fast typist's "lasso" fires L, A, S behind it. Closing never leaves focus inside the hidden box.
- **The buttons are read off the page each time it opens** (`collect()`: `#toolbar`, `.polymath-header`, `#studentBar`, `#authArea`; skips `#favBar`). `available()` drops anything hidden by role (display:none / `hidden` on itself or a container) but keeps buttons that are only inside a closed `.toolbarMenuPanel`. Never add a hand-written list of buttons.
- **A press is `el.click()`** — the button's own handler and role checks. Never add a second way to run a command from here.
- Matching is pure (`pure.rank`/`score`): `SYNONYMS` keyed `tool:<data-tool>` / `#id` / `color:<hex>` / `text:<label>`; before `|` are NAMES (count like the label), after are loose words. Words fold (colour/color, plurals); every query word must match (soft verbs like "open" are forgiven); exact > word start > inside > typo (same first letter) > letters in order; initials and typed shortcuts; label > synonym > description; recent use (`polymath.cmdSearchRecent.v1`) only breaks ties.
- Run `node --test tools/command-search-tests.mjs` and `node tools/command-search-check.mjs` (real Chromium: Ctrl+K, /, lasso → Enter presses it, typing never reaches the tool shortcuts, synonyms on the real toolbar, student sees no teacher buttons, role change closes, phone; in CI).

### 🔎 The search bar (v1.172.0)

- The toolbar's first group is `.tGroup.cmdBarGroup` > `.cmdBar` (`role="search"`) with `.cmdBarInput` (a combobox, `aria-controls="cmdList"`), `.cmdBarClear` and `.cmdBarKey`. **No ids**, like the old `.cmdSearchBtn` it replaced: the favourites bar offers buttons by id. `cmdSearchInit` hands the input to `cmdSearch.attachBar`.
- **The bar is a second door to the SAME search**, never a second search: `input` points at whichever field is in use (`fieldInput` in the centred box, `bar` under the toolbar), so `refresh` / `rank` / `choose` / `paintActive` are shared. `mode` is `'modal'` or `'docked'`; `where()` says which.
- Docked: `#cmdSearch.cmdDocked` lets every pointer through (no backdrop), hides the box's own field, and `place()` pins the card under the bar from the pure `dropBox(rect, vw, vh)` (DROP_MIN_W 440 … DROP_MAX_W 620, slid left at the right edge, never shorter than DROP_MIN_H). It re-places on resize and scroll (not the list's own scroll).
- **`open()` picks the bar when `barUsable()`** (shown, ≥ `BAR_MIN_W`, on screen) and the centred box otherwise (toolbar folded away, lesson screen recording). A focus on a bar too squeezed to read hands its words to `openModal`.
- The bar's keydown/keyup/keypress stop ALWAYS, open or shut (it is a text field on the toolbar; "lasso" must never reach L, A, S). `onKey` is the one key handler for both fields. Its rows keep the bar's focus (pointerdown prevented); a capture `pointerdown` outside (`onOutside`) and the bar's blur shut the list.
- `close(pressing, why)`: a press, `'escape'` and `'reset'` empty the bar and blur it; `'blur'` / `'outside'` keep the word. `cmdSearchRoleChanged` calls `reset()` only when `cmdSearchIdentity()` changes (applyRoleUI runs for more than a change of person, and must not wipe the bar mid-typing).
- The toolbar is `user-select: none`; `.cmdBarInput` sets `user-select: text`, and is 16px on a phone (iOS zooms into a smaller field). Under 560px the bar's group is `flex: 1 1 100%`.
- Run `node --test tools/command-search-tests.mjs` and `node tools/command-search-check.mjs` (tap → recents under the bar, typing never fires a shortcut, Enter / tap press, ✕, Escape, tap elsewhere keeps the word, a toolbar press shuts it, "/", toolbar folded → centred box, iPad 1024, phone row, student).

## 🕒 Lesson times fold in the worksheet list (v1.169.0)

- The section between `🕒 Lesson times fold (v1.169.0)` and `End lesson times fold` (just before `renderQuestionGroups`): `qSlotSection` builds every lesson time, `qSlotHead` is its folded row (time, level/subject chips from the pure `qSlotSummary`, ★ count, worksheet count), `qSlotSetOpen` / `qSlotsSetAll` / `qSlotsBarSync` (the day bar's `#qSlotAllBtn`), `qSlotDragOpen`.
- **Every lesson has a heading, even the only one on the day** — it is the door. The heading keeps `.qSlotLine` because `placeQDrag` reads a press on `.qSlotLine` as "top of this class".
- Folded by default; a student's own class on their own day opens by itself. Choices live in `qSlotOpenState`, keyed by account (+ acting student) / day / slot, bounded by `QSLOT_OPEN_MAX`, **for the visit only — never in storage**, so the next visit starts tidy.
- A drag over a folded lesson opens it (`qSlotDragOpen`, not remembered); the lesson a card is dropped in is remembered open in `onQDragUp`, or the card vanishes into a folded row.
- Run `node --test tools/day-slots-tests.mjs` and `node tools/day-slots-check.mjs` (real Chromium: folded rows, level/subject, open/fold, redraw keeps it, Open all, drag, student default, phone; in CI).

## 🎁 Item ledger, gifts and restores (v1.158.0)

- Server: `type:'items'` (teacher only, in `hero-service.js` TYPES) → `itemsAction` in `functions/hero-repository.js`: `history` (`studentId` or `guests:true`), `gift` (`rarity` key | `'random'`, `itemType`, optional `itemId`, `quantity` 1–20, receipt `id`), `restore` (`dropId` = `ledgerDocId:index`, `again` to restore twice). **Use `itemType`, never `type`** — `type` is the request's own type.
- `classroomHeroData/{teacher}/itemLedger` is **append only**: `battle-*` (one per battle action that gained items, written in the battle transaction from `inventoryGains(before, after)`), `gift-*`, `restore-*`, `backfill-*` (each lesson's last victory, copied once by `backfillLedger`). Queried with `array-contains` on `studentIds` (`'guests'` for unlinked `wheel-*` names) and `restoreKeys`. Never edit or delete one.
- `grantInTransaction`: a locked ACTIVE encounter gets the item on its hero and the profile copies that hero (the battle writes the encounter hero over the profile every turn — an item added to the profile alone is lost on the next answer); otherwise the profile gets it and `autoEquip`s. Random is sampled outside the transaction; sockets come from `Core.socketRoll('gift:'+id)`.
- Client: `hero-items.js` / `.css` (`window.HeroItems.mount`, `pure`), mounted by `mountItemsDesk` at the end of `renderJournal` in `classroom-battle.js` (`#cbItemsDesk`). Redraws in its change handler are deferred (a removed focused field fires change/blur into a half-set node).
- Run `npm --prefix functions test`, `node --test tools/hero-items-tests.mjs` and `node tools/hero-items-browser-check.mjs` (in CI).


## Avatar tailor, quest points and shop (v1.160.0)

`questPoints` is earned currency separate from classroom marks: 25 per ordinary boss victory, 35 per uber boss, 50 per chapter guardian, once per present hero inside `awardLoot`. Bonus chests/runes never pay again. Legacy profiles begin at zero. Browser-supplied balances and prices are ignored.

`MARKET` is the canonical catalogue: all 270 illustrated items across seven rarities, every gear slot, pets, runes and consumables, plus permanent cosmetic outfits. `MARKET_PRICES` sets rarity prices (20/40/100/500/1500/2500/3000); the eight original supplies retain their prices. `MARKET_SAVINGS` documents the Unique target: five victories per weekly lesson (four ordinary + one fifth-win guardian = 150 points) for 20 teaching weeks = 3,000 points, about five months. Calendar time is an estimate; there is no earning cap or time gate. Equipment has zero rolled sockets and keeps its catalogue powers, including granted skills; consumable gifts retain their once-per-hero rules. Existing generated atlases cover the entire shop.

`configure:purchase` and `configure:customise` require immutable per-profile `market` receipts, actor/payload matching and atomic updates. Retry before revision/encounter guards. Item purchases append a `shop` entry to the permanent ledger in the same transaction; outfits do not. Purchases are blocked during encounters; owned cosmetics may synchronise during pending answers without changing combat. The shop has rarity/type/search/balance filters and 24-item pages; browsing state is separate from the saved request outbox.

`hero-avatar.js` renders layered SVG pixel avatars using validated palette IDs and owned outfits; null retains original generated class artwork. Pass avatar through every saved hero portrait, skill preview, team and adventure scene. `hero-studio.js/css` mounts in My Hero with a per-account/student session outbox; unknown failures retain the exact request, and close/account changes discard presentation without cancelling saves. The tailor banner's generation prompt and hash are in `assets/battle-pixel/market/provenance.json`.

Boss sizing and darker backgrounds are presentation only. Test `tools/hero-market-tests.mjs`, repository tests and `tools/hero-market-browser-check.mjs` alongside existing battle suites. Sync the shared core and deploy `ansKeyHeroes`.

## 🙋 Consult alert (v1.149.0)

- `consult-alert.js` / `consult-alert.css` (`window.ConsultAlert`: `roleChanged`, `render`, `stop`, `pure`). `applyRoleUI` calls `ConsultAlert.roleChanged()`. Study Buddy (`polymathlc/tutor`, `consult.js`) owns the consult itself: the button, the call, the room, the ink and the email.
- The teacher only: `isAdmin(currentUser)` and no `actingStudent`. The `tutorConsults` listener (`status == 'waiting'`) comes down the moment either stops being true.
- It only reads. Nothing here writes `tutorConsults`; joining in Study Buddy marks a consult joined.
- `consultIdOk` / `consultLink` / `cleanText` / `stampMs` / `consultFresh` / `consultAgo` / `consultSummary` / `subjectWord` and `JOIN_BASE` / `WAIT_FRESH_MS` / `SEEN_FRESH_MS` are Study Buddy's, byte for byte; the test compares them when tutor is checked out beside this repo. The link is built from a checked id, never read off the document. Names and titles go in with `textContent`.
- Run `node --test tools/consult-alert-tests.mjs`.

## 🙋 Consults for students too (v1.157.0)

`#consultLogBtn` is now the student's as well (`studentHere`, `libApi`, `studentSync`, `studentUnseen` in
`consult-alert.js`): a signed-in, non-admin, non-anonymous account gets `ConsultAnswer.openLibrary({ ask:
'anskey' })` — a box to type a question and add a photo, plus every video answer from any of the four apps —
with a count of answers not yet watched. A teacher who handed the device over (`actingStudent`) is still the
teacher's account, so there is no student button then. consult-alert.js still writes nothing; the question
and the "seen" are consult-answer.js's (byte for byte Study Buddy's, the Science portal's and the Maths
portal's).

## 📚 Every consult, kept (v1.152.0)

- `#consultLogBtn` (🙋 Consults, header) and the "📚 All consults" button under the cards call `ConsultAnswer.openLog({join})` — the archive lives in `consult-answer.js`, Study Buddy's file byte for byte. `syncLogButton` (from `render`) shows it only when `teacherHere()` and counts what is waiting.
- The archive's writes are the student's `replySeen` (Study Buddy only) and the teacher's 🗑 Delete (v1.154.0, below). Answering from it goes through the same recorder transaction. `consult-alert.js` still writes nothing.

## 🗑 Deleting a consult (v1.154.0)

- `deleteConsult` / `logAskDelete` / `logCancelDelete` / `logDelete` and the pure `deletePlan` / `deleteAsk` / `DELETE_SUBS` in `consult-answer.js` (so Study Buddy v1.68.0 carries it too, byte for byte), plus `.caDel` / `.caDelYes` / `.caAsking` in the CSS. `ConsultAnswer.deleteConsult(id)` is exported.
- **Asked twice, on the row**: 🗑 Delete only sets `s.asking`; the row then shows `deleteAsk(row)` with Cancel and 🗑 Yes, delete. `s.asking` lives on the log's state so a live snapshot redraw keeps the question open.
- **The document goes FIRST**, then `ink` and `frames` (a document delete leaves sub-collections behind), then the reply video by a `replyPathOk` path only. A refused document delete removes nothing else; the rest is best effort.
- **Teacher only, refused in `deleteConsult`** (`teacherHere`, asked again after the read). An open call is deletable (a crashed room leaves `live` for ever) and the question says it ends for the student; the consult whose recorder is open is refused. Study Buddy already handles a consult that vanishes.
- Run `node --test tools/consult-alert-tests.mjs` (runs the archive in a vm and counts every delete).

## 📝 Consult questions, answered here (v1.151.0)

- `consult-answer.js` / `consult-answer.css` (`window.ConsultAnswer` {pure, open, askLater, close, stop, isOpen}) are **Study Buddy's files, byte for byte** — copy fixes across from `polymathlc/tutor`, never re-derive; `tools/consult-alert-tests.mjs` compares them when tutor is checked out beside this repo. They load BEFORE `consult-alert.js`.
- `consult-alert.js` now listens twice (`status == 'waiting'` and `status == 'question'`), cards keyed `id:kind`, calls first, at most `ALERT_SHOW_MAX` (4). Call card: Hide · ✋ Not now (`ConsultAnswer.askLater`) · Join. Question card: Hide · 📝 Answer (`ConsultAnswer.open`, in this tab).
- `consult-alert.js` STILL WRITES NOTHING — the `later` and `answered` writes are `consult-answer.js`'s transactions. The harness fails on a write in `consult-alert.js`.
- `roleChanged` with no teacher (a handover, a sign-out) calls `ConsultAnswer.stop()` as well as `stop()`.

## 🧭 Students: the start-here bar, icon names and the tour (v1.148.0)

- Search `STUDENT START-HERE BAR` and `THE BUTTON TOUR` (after `endPractice`), `#studentBar`, `#stuTour` (built in JS), `#emptyStudent`, the `data-label` attributes and the `body.studentView` CSS.
- `studentBarModel` is pure and the one place the bar decides what shows. `studentBarSync` runs from `applyRoleUI`, `updatePracticeCard`, `lessonPlaylistSync` and `renderVideoCard`; it also sets `body.studentView` (any `isStudent()`), which puts each `data-label` beside its icon.
- Every bar button calls the existing function (`startPractice`, `checkAllAnswers`, `checkAnswer`, `endPractice`, `lessonPlaylistStart`/`TogglePanel`, `openVideoModal`, `toggleQuestionsDrawer`) and asks `isStudent()` again. Never give the bar its own way to start practice or play; the guards live in those functions.
- While practising the video pills are parked in `teacherAnswers`, so the bar hides the video button rather than open an empty playlist.
- The tour opens by itself once per signed-in student per device (`polymath.studentGuide.v1:{uid}`), only when no `.modalBack.open` is showing, never for the teacher, "Practise as" or a share link. Its keydown stops at `#stuTour`. Steps whose button is not visible are skipped, except practice and videos (`always`, with `away` text).
- ▴ Fold (v1.150.0): `THE BAR FOLDS AWAY`, `#sbHideBtn` / `#sbShowBtn`, `#studentBar.sbMin`. `studentBarModel` decides `min` from `st.min` (`studentBarMinGet`, `polymath.studentBarMin.v1`, memory fallback) and `st.touring` (`studentBarTourHold`, set by `studentGuideOpen`, cleared in `studentGuideClose`): the tour must unfold the bar or every bar step is skipped. Folding only hides; never add other buttons' doors to the strip.
- Run `node --test tools/student-guide-tests.mjs` and `node tools/student-guide-check.mjs` (real Chromium, desktop and phone; in CI).

## Team battles and daily attendance (v1.155.0)

`battle-core.js` retains scalar enemy HP for old raids; team encounters additionally save `teamVersion`, `teamSize`, `teamHeroIds` and `enemies` with individual HP. `bossHp` is their combined HP. Formation is rolled only at encounter start. `enemiesFor`, `combatHeroes` and `targetingLabel` are shared by the engine and views. Never reroll enemies on render. Companion actions use one correct-answer receipt and do not multiply the wheel points award. Enemy teams share MP/charge; individual defeated enemies cannot act. See `docs/classroom-battle.md` for scope, caps and rotation semantics.

Each hero gets a separate 50% bonus rune roll inside `awardLoot`, with ordinary rarity weights and zero bonus XP. Never award loot from presentation or replay a completed encounter. Skill catalogue fields `damageTarget`, `healTarget` and `supportTarget` drive actual mechanics and labels; hybrids may have different scopes.

Attendance extends the existing `lessonGuests` API with `absent`/`restore`. `absentDate` uses the server clock in Singapore; exclusions are per teacher/slot/date, separate from permanent enrolment and guest membership. Filter absent students from wheel, encounter rosters, loot, assists and mission points on the server. Removal releases the encounter lock and archives the unchanged hero. Retries acknowledge receipts and cannot replay absence after a later restore. Reopening restores prior-date absentees. Never mutate `students.slots` for an absence.

Run `node tools/sync-hero-game.mjs`, application/server suites and the wheel/manual/quick/student/tree/adventure/mission/animation browser checks. `tools/team-battle-browser-check.mjs` covers real simultaneous effects, individual enemy HP, phone and compact layouts; `tools/lesson-guests-browser-check.mjs` covers date-scoped attendance.

## Rune sockets and unique items (v1.147.0)

The shared catalogue contains 270 items, including 16 runes and 20 unique treasures. Unique rarity is 0.1%; common is 44.9%, and the other original weights are unchanged. `ITEM_SKILLS` are granted by actual worn gear/socket sources or validated consumable `giftSkills`, never by forging `learnedSkills`. Foundation and job trees remain at 312 learnable skills. Quick and manual combat use `availableSkills`.

New equipment loot saves `socketVersion:1` and 0–3 `sockets`; legacy entries never reroll. Empty variants stack by item ID and socket count. Inserting splits/renames exactly one copy to `runed:<action ID>` and moves only its selected worn slot. Filled entries have quantity one. Empty runed instances retain their ID after removal. `addInventory` must never merge a new drop into a filled entry. Rings still require an owned copy for each slot. Socket changes cap HP/MP without healing.

The shared display owns the native equipment dropdown and rune workshop. It dispatches changes only through the existing teacher battle store or owned student API. Socket configuration IDs are mandatory, with immutable per-profile `sockets` receipts; acknowledge identical retries before encounter/revision checks, reject different payloads/actors, and never replay an older insert after removal. Teacher sync uses its existing immutable action receipts and blocks pending turns; student changes remain locked for active encounters. Closing/account changes cancel presentation and use existing API lifecycle guards.

Burn/venom use saved `ailments`, strongest damage and longest duration, three enemy turns, with one combined cap shared with class poison. Extra rune wards, haste, weakness and defence breaks do not scale with awarded points. Main-hand then off-hand first occupied sockets set normal attack element; armour/jewellery effects do not infuse attacks. Unique consumables grant their permanent gift once to the drinker. Generated native PNGs and prompts are recorded in `runes-provenance.json`. Coverage is in `tools/rune-tests.mjs`, server repository tests and the student/manual browser checks.

## Pixel adventure and build synergies (v1.144.0)

`battle-adventure.js/css` is presentation only. It reads saved `state.adventure` and `state.exposures`; scrolling, walking and pause controls never dispatch combat. The wheel and manual arena both render it. Keep the mission dock first in the wheel sidebar. `adventureFor` in the shared core deterministically records the next checkpoint and 74/18/6/2 enemy/event/chest/uber roll, never rerolling on render or reload. Old active encounters have no adventure modifier and retain their health.

Roadside blessings resolve once on the first correct answer without points scaling. Rare chest bonuses are part of the existing immutable victory payout; never grant them from presentation. Uber empowerment is saved with the encounter and respects ordinary hit caps. Defence breaks apply after the casting hit, use the strongest amount/longest duration rather than additive stacking, and last for allied damaging actions only. Support, incorrect answers and boss turns preserve duration. Damage type and synergy source are recorded in the saved log. `buildFor` combines active-class/job passives with worn gear/rune bonuses; weapon socket infusion determines the normal-attack element.

The catalogue has 312 skills: 30 per base class and 24 per advanced job. The original first 18 nodes in each tree are unchanged. New convergence prerequisites form a DAG; ultimate builds fit within the level-50 SP budget. The graph measures its dimensions from actual branches and tiers and separates same-tier forks. Generated scenery and walking atlases use small pixel-preserving runtime exports; provenance retains original generation hashes and full prompts. Existing animation and boss PNGs remain unchanged.

After core/content changes run `node tools/sync-hero-game.mjs`, syntax checks, all application/server tests and the wheel, manual, quick, student, tree, adventure, mission and animation browser checks. `tools/adventure-browser-check.mjs` covers scrolling, pause, rare discoveries, debuff source/duration, dependency highlighting, responsive layouts and reduced motion.

## Compact wheel (v1.146.0)

`compact-wheel.js` / `.css` show a name reel and the existing Quick fight duel when `wheelMin` is on. The reel consumes the pick and progress from `wheelSpin`; it never draws another random winner, resolves combat or awards points. The original duel, award and retry nodes move into the compact panel and return to comment anchors on restore/close. Keep their identity and canonical handlers intact, including ongoing battle animations.

`wheelCompactWin` / `polymath.wheelCompactWin.v1` store the compact box independently of the full `wheelWin`. Clamp the whole rectangle inside the viewport; manual Battle restores the full wheel before mounting it. Generic minimised-window rules still hide `.whBody`. Browser coverage is in the existing wheel and Quick fight checks; reel math is in `tools/compact-wheel-tests.mjs`.

Compact team fights (v1.157.1): a `teamSize>1` duel (`heroTeam` / `enemyTeam`) is laid out by the `2v2 / 3v3` block in `compact-wheel.css`: heroes one row, enemies one row, each card a size container whose picture is sized in `cq` units, and `.cwBattle` clips. The wide-card layout is chosen by `@container` queries on the TEAM row and handed to the card's children as `--cw-*` variables (a child's own queries would be answered by the card, not the row). 1v1 is untouched. `tools/team-battle-browser-check.mjs` asserts all six cards stay inside the battle box, under the title bar and above the points controls.

Compact points (v1.146.1): `CompactWheel.renderAward` builds one amount input and a + button inside the existing `#wheelAward`. It delegates to `wheelGive`, preserving its role, selection, busy and receipt checks. Valid whole-number amounts (1–10,000) persist in `polymath.wheelCompactPoints.v1`; an invalid draft never replaces the last saved amount. `setWheelMin` rerenders result controls on mode changes so the full wheel retains its presets/custom input. The Quick fight browser check uses an HTTP origin for reliable reload persistence and covers input validation, Enter, double clicks, retries and ordinary rewards.

## 📸 Snip and pin (v1.145.0)

- Search `📸 Snip and pin (v1.145.0)` (CSS and the JS section before `Toolbar tooltips`). `#snipBtn` (Shift+A, in `TEACHER_TOOLBAR_IDS`), `#snipLayer` (the drag layer over `#viewerArea`) and `#snipPins` (fixed, z 94: under real modals and float windows). Pure helpers sit between `📸 Snip pure (start)` / `(end)` and are cut out by `tools/snip-pin-tests.mjs`.
- **A pin is never an annotation.** No `annotations.push`, undo, dirty flag or print; `@media print` hides it. It lives in `localStorage` `polymath.snipPins.v1` (`SNIP_MAX_PINS`) and deliberately survives a worksheet change.
- **The picture is painted, not grabbed:** each page under the snip goes through `aiViewPaintPage` at the sharpness `snipOutScale` asks for, then is cropped with `snipPagePart`. Never use getDisplayMedia here.
- **The teacher's only:** every handler asks `snipTeacher()`; `applyRoleUI` calls `snipRoleChanged`, which removes every pin from the screen for anyone else (storage is kept for the teacher's return).
- Resize projects the corner drag onto the body's diagonal (`snipResizeW`), so the snip's ratio is kept and no corner is dead. `SNIP_HEAD_H` must equal `.snipHead` height.
- Run `node --test tools/snip-pin-tests.mjs` and `node tools/snip-pin-check.mjs` (real Chromium: drag pins the right part, stays put on scroll, resize/move/hide/minimise/close, reload, student role, phone; in CI).

## ✏️ The model suite is polymathlc/model's drawing board (v1.141.0)

- `model-studio.js` / `model-studio.css` are the drawing engine of `polymathlc/model` (Bar Model Studio), **for drawing only**: no scenario, question, model answer or AI marking came across, and `tools/model-studio-tests.mjs` fails if any does.
  - The engine section (`var GRID_SNAP` up to `THE WINDOW'S OWN WIRING`) is that app's own, line for line, except the documented port changes (`msQ` lookups, the pen hint, no scenario fields). The parity test compares them whenever `polymathlc/model` is checked out beside this repo (`../model` or `../polymathlc/model`). Port a fix to both.
  - It lives in ONE closure (its plain names `snap`, `appState`, `performUndo`… must never meet the worksheet's globals). Elements are found inside `#msCard`, the CSS is scoped to `#msCard` with the tokens declared there, and every key pressed in the window stops there (`msRoot` keydown) so worksheet one-letter shortcuts never fire.
  - The API is `window.ModelStudio` (`load`, `elements`, `isEmpty`, `picture`, `clean`, `settle`, `clear`, `tool`, `onChange`, `onEscape`, `refresh`).
- The glue in index.html is `✏️ Model suite — the model studio's glue` (before Practice mode): `openModelStudio` / `closeModelStudio` / `msPinToPage` / `msEditAttached` / `msNewModel` / `msFlush` / `msRefreshAttachedPicture` / `msApplyShot` / `msCanPin` / `annModelStudio`, the `#msModal` floating window and `#barModelBtn` (the toolbar's Model suite button).
- **A pinned model is an `ainote` of kind `'paste'` with `a.ms = {v:1, el:[…]}`**, a transparent PNG `src` and its `ratio`. Never add an annotation type for it: being a frameless pasted picture is what gives it move, resize, lock, erase, undo, save and both PDF paths. `renderPictureBar` adds ✎ Edit model for `annModelStudio(a)`.
- A model opened from a picture is written back to THAT picture (`msAttachedId`), never to the scratch board (`polymath.msBoard` in localStorage); a deleted picture releases it. `msPinToPage` flushes the scratch board BEFORE the picture takes the model over, and `msRefreshAttachedPicture` takes the elements with the picture, because the board may hold another model by the time the picture is ready.
- Pinning is refused in the handler (`msCanPin`: pages open, not a student outside practice, not revision, not a lesson replay). Drawing on the board is open to everyone.
- The old manual suite (`model-suite.js`, `model-templates.js`, `bar-models.css`, the `modelbar` / `modelcut` tools and `#barModelPanel`) is gone. `bar-models.js` is now only the renderer for the `modelBar` rectangles older worksheets carry (`bmSvgContents`, `bmDrawOnCtx`, `bmDrawOnPdf`); keep it, or those bars vanish from old worksheets.
- Run `node --test tools/model-studio-tests.mjs tools/bar-model-tests.mjs` and `node tools/model-studio-check.mjs` (real Chromium: draws, splits, shades, labels, braces, pins, edits, updates, undo, the student gate and the PDF; also in CI).

## ☁ Upload while recording, ⏩ the loading bar and ⏺ the record pill (v1.143.0)

- **Upload while recording.** The section is marked `☁ Upload while recording (v1.143.0)` … `End upload while recording` (just before `lessonPendingUI`).
  - Recording side: `lessonUpBegin` runs before `recorder.start`, and `lessonUpFeed` / `lessonUpScan` / `lessonUpQueue` / `lessonUpSend` run on every chunk.
  - Pieces are `lesson-{docId}-{id}.part-NNNN`, one at a time, at least `LESSON_UP_PART` each.
  - **A piece is the finished file's own bytes.** For a WebM, that is everything from `LESSON_UP_HEAD` on (`LessonAudioFinalize.plan` only rewrites the first megabyte). For an MP4, it is the `mdat` contents (`LessonMp4Finalize.plan` keeps only the sample bytes).
  - Both finishers expose `plan` (head + ranges of the original). `finalize` is built on `plan` and its output is byte-identical to before.
  - After Stop: `lessonUpFinish` proves the join with `lessonUpLocate` (the uploaded pieces must be one unbroken run of the plan's payload). It then sends part 0 (the head) and the rest, and POSTs `ansKeyLessonCompose` (`LESSON_UP_ENDPOINT`, ID token + App Check).
  - **Any refusal returns false and the old whole-file upload runs** (`lessonFinalizeMedia`, then `lessonUpDiscard` clears the pieces). Never make the streamed route the only route.
- **The cloud join** is `functions/lesson-compose.js`, exported as `ansKeyLessonCompose` and deployed by `deploy-functions.yml` on merge.
  - It is teacher-only, and it builds names from validated ids only.
  - It composes in batches of 32, checks the expected byte total, sets contentType, cacheControl and a download token, deletes the pieces, and answers a retry with the existing file.
  - Tests: `functions/test/lesson-compose.test.js`.
- **MP4 lessons are now indexed** (`LessonMp4Finalize`, moov first) before saving, on both routes. An MP4 the indexer refuses goes up as recorded.
- **Saving:**
  - The device backup is written beside the save (`job.backup`, from `lessonJobRecord(job)`, plain data built synchronously). The save awaits it before deleting it.
  - The manifest uploads once the media has started (`startManifest`), so the media is always the first put.
  - `lessonResumePending(id)` (from `openSavedDoc`, before `lessonAutoAsk`) finishes a backed-up lesson automatically.
- **⏩ Loading bar.** The section is marked `⏩ The lesson loading bar (v1.143.0)` … `End lesson loading bar`.
  - `lessonPlay` sets the media `src` (preload `auto`) as soon as `lessonPreloadSrc` answers, before the manifest is awaited, and never resets it to the same `src` (`load.src`).
  - `lessonReadManifest(url, signal, onProgress)` reports bytes when Content-Length is known.
  - `lessonLoadPercent` is pure. OPENING is 35% manifest + 65% of the first `LESSON_LOAD_START_MS`. PLAYING is the buffered share of the whole lesson. It is never 100 until true.
  - `#lessonLoad` / `#lessonLoadMeter` / `#lessonLoadPct` are inside `#lessonPlayer`, and `lessonExitPlayback` calls `lessonLoadEnd`.
- **⏺ Record pill.**
  - `lessonBarMode()` gives `#lessonBar` `.mini` while recording and while saving on its own (`.saving`). It shows the dot `#lessonRecDot`, the clock, `#lessonUpLive` (☁ %) and Stop. The status text moves to the bar's `title`.
  - `.barStack` is no longer `transform`ed, so the fixed pill is placed against the screen. In `body.lessonScreenRec` the pill is in the top-right corner, outside the recorded area.
- Run:
  - `node --test tools/lesson-upload-tests.mjs` (ffmpeg MP4 + Chrome-shaped WebM, streamed, joined and compared byte for byte)
  - `npm --prefix functions test`
  - `node tools/lesson-upload-check.mjs` (real Chromium recording, join == finished file, ffprobe/decode, loading bar, fallback, pill size and corner; in CI)

## 📱 Portrait for Instagram (v1.140.0)

- Search `Portrait for Instagram (v1.140.0)` in the camera and mic section. The pieces:
  - Prefs and sizes: `LESSON_FRAME_PREF` (`polymath.lessonFrame`, 'area' | 'portrait'), `LESSON_FRAME_RATIO` (9/16), `LESSON_FRAME_GAP` and `LESSON_FRAME_MAX_W/H` (1080 × 1920).
  - Pure helpers: `lessonFrameClean`, `lessonFrameRect` (the largest 9:16 box centred in the area), `lessonFrameLayout` (side → br) and `lessonScreenRegion`.
  - The outline: `lessonFrameGuideMake` / `lessonFrameGuidePlace`.
  - The window: `lessonFrameRender` / `lessonFrameClick` and `#lessonFrameRow` (`data-lframe`) inside `#lessonScreenSec`, shown only while the window is recorded.
- **The outline is never in the video.**
  - `.lessonFrameGuide` has a transparent border of exactly `LESSON_FRAME_GAP` px, and its shadows (the outline and the dimming) start outside that border.
  - The crop takes `lessonFrameRect` exactly.
  - Change the gap and the CSS border together.
  - `.lessonFrameClip` clips to `#viewerArea` and has `pointer-events:none`, so the toolbar is never dimmed and the page can still be written on.
- `--lsr-*` follow the frame, so a question window opens inside it.
- A share that is not this tab is recorded whole, with no outline (`if (!first.self) rec.frameRatio = 0`).
- A camera in a portrait video goes in a corner. `lessonScreenCamBox` gives a tall picture `LESSON_CAM_TALL_SHARE` of its width; wide pictures are unchanged.
- How it is saved:
  - `c.frameShot` marks a recording that really used the frame. `job.frame` and `lessonRecording.frame = 'portrait'` are set only then, so other lessons are byte-identical.
  - The replay uses `LESSON_PORTRAITWIN_SIZES`.
  - The export sets `job.portrait`, and `lessonExportDims(job)` gives 1080 × 1920. The canvas is resized in `lessonExportOpen` and set back for every other lesson.
  - `lessonExportScreen`, `lessonExportCaption` and `lessonCaptionDraw` paint with those dims; the last asks behind a `typeof` guard.
- Run:
  - `node --test tools/lesson-frame-tests.mjs`
  - `node tools/screen-record-check.mjs` (records in portrait, checks the outline is outside the frame and absent from the decoded file, and that the export is 1080 × 1920)

## 📐 You in the 1080p video (v1.139.0)

- The pieces in the camera and mic section:
  - `LESSON_CAMLAYOUT_PREF` (`polymath.lessonCamLayout`), `LESSON_CAM_POSITIONS` (tl/tr/bl/br/side) and `LESSON_CAM_SIZES` / `LESSON_CAM_SIZE_SCALE`. These must equal the export's `LESSON_EXPORT_CORNERS` + side, `LESSON_EXPORT_SIZES` and `LESSON_EXPORT_SIZE_SCALE`.
  - `lessonCamLayoutClean`, `lessonCamLayoutPref` (default side/medium), `lessonScreenCamBox`, `lessonCamLayoutRender` and `lessonCamLayoutClick`.
  - In the Record lesson window: `#lessonCamLayoutRow` (`data-lcl-size` / `data-lcl-pos`) and `#lessonCamMap`.
- `lessonDevChoice` reads `camLayout` only with a camera. `lessonFinish` puts it on the job, and the attachment carries `lessonRecording.camLayout` only for a video lesson. A lesson without it is byte-identical to before.
- Export:
  - `lessonExportStartLayout(recorded, prefs)` makes a camera lesson open on its recorded layout (`job.recordedLayout`). The teacher can still change it.
  - `lessonExportLayout(kind, camW, camH, size, pos)` takes a corner `pos`, plus `#lessonExportPosRow` (`data-lx-pos`) and `LESSON_EXPORT_PREF.pos`.
  - **Medium bottom-right (or no size/pos) must stay byte-identical to the old layout.**
  - The opening card and `lessonCaptionDraw` move away from a bottom-left or bottom camera.
- A WINDOW recording bakes the layout into its video:
  - `lessonScreenCompose` widens the canvas by `rec.col` for side.
  - `lessonScreenPaint` paints the camera at `lessonScreenCamBox`. It is never mirrored.
- `polymathlc/tutor` carries the export; port there when touching it.
- Run:
  - `node --test tools/lesson-camlayout-tests.mjs tools/export-tests.mjs`
  - `node tools/camera-check.mjs` (records large/top left and checks the attachment and the export window)
  - `node tools/screen-record-check.mjs`

## 💬 Lesson captions (v1.138.0)

- The section is marked `💬 Lesson captions` … `End lesson captions` in index.html, right after the export section. `#lessonCaptionBtn` sits on the replay bar, `#lessonCaption` is the caption box (outside `.barStack`), and `#lessonExportCaptionRow` (`#lessonExportCaptionSeg`, `#lessonExportCaptionMake`) is in the export window.
- Generation is the teacher's alone (`lessonCaptionGenerate` asks `lessonTeacher()`, and so does `lessonCaptionBtnClick`). It uses `getOpenAiKey()` and POSTs to `/v1/audio/transcriptions` with `LESSON_CAPTION_MODEL` (`whisper-1`), `verbose_json` and segment timestamps. A file up to `LESSON_CAPTION_DIRECT_MAX` is sent as it is; a bigger one is decoded with OfflineAudioContext at 16 kHz mono and sent as `LESSON_CAPTION_PIECE_S` WAV pieces, each shifted by its offset. A late result is dropped when the worksheet, epoch or account changed.
- Saved to `STORAGE_DIR/lesson-{docId}-{annId}.captions.json` as `{version:1, model, cues:[{s,e,t}]}` (ms). The lesson gets `captionsUrl` / `captionsPath`; a lesson without them is unchanged. Reads go through `lessonAssetUrl` and `lessonCaptionClean` (bad cues dropped, text capped). The Storage rule already lets only the teacher write `pdf-annotator/lesson-*`, so no rules change was made.
- 🇬🇧 English only (v1.138.1): every piece is sent with `language` = `LESSON_CAPTION_LANG` ('en') and `LESSON_CAPTION_PROMPT`. Left to guess, whisper heard the classroom as Malay. The file gets `lang` and the lesson `captionsLang`; `lessonCaptionUsable(r)` is the one test, so an unstamped (older, maybe Malay) lesson reads as uncaptioned and the teacher remakes it. Never drop the language field.
- The switch is `polymath.lessonCaptions` via `lessonPrefGet/Set`, default on, shared by the replay and the export.
- The export section is cut out of the page by `tools/export-tests.mjs`, so `lessonExportDraw` and `lessonExportScreen` call `lessonCaptionDraw` behind `typeof` guards. Keep them.
- Captions never touch the recorder: the section has no `getUserMedia` or media sources.
- Run `node --test tools/lesson-caption-tests.mjs` and `node tools/caption-check.mjs` (real Chromium, the transcription endpoint routed; also in CI).

## 📺 Recording the worksheet window (v1.137.0)

- Search `📺 Record the worksheet window (v1.137.0)` (camera/mic section): `LESSON_SCREEN_PREF` / `LESSON_SCREEN_BPS` (2.5 Mbps) / `lessonScreenSupported` / `lessonScreenOn` / pure `lessonScreenCrop` + `lessonScreenFit` / `lessonScreenAsk` / `lessonScreenCompose` / `lessonScreenPaint` / `lessonScreenRelease`, plus `#lessonScreenSec` in the Record lesson window.
- Why: a lesson was voice + camera + an INK timeline, so a bank question window and its sandboxed 🧩 app never reached it. Now the browser shares its own tab (getDisplayMedia, `preferCurrentTab`) and a canvas crops each frame to `#viewerArea`; `canvas.captureStream` is the lesson's video track beside the same mixed microphone. The camera, if chosen, is painted in the corner (never mirrored).
- **`lessonScreenAsk()` is called before the first `await` in `lessonStart`** — getDisplayMedia needs the click. A share whose `displaySurface` is not `browser`, or whose shape is not the viewport's, is recorded whole with a toast.
- While it records, `body.lessonScreenRec`: the bar stack and toasts move up over the toolbar, `#favBar` / `#toolbarToggleBtn` are hidden, and `.qbBack` is sized to the area from `--lsr-*` (set each frame).
- `c.screenShot` outlives the release; `job.screen` / `lessonRecording.screen` flag the lesson (audio and camera lessons are unchanged). The replay uses `LESSON_SCREENWIN_SIZES`; the export draws the video full frame (`lessonExportScreen`) and rasterises no page.
- 📐 Export camera size: `LESSON_EXPORT_SIZES` / `LESSON_EXPORT_SIZE_SCALE` (0.7 / 1 / 1.4), `lessonExportLayout(kind, camW, camH, size)`, `job.camSize`, `#lessonExportSizeRow` (`data-lx-size`), remembered in `LESSON_EXPORT_PREF.size`. Medium (or no size) must stay byte-identical to the old layout; `polymathlc/tutor` carries the export too, so port it there when touching it.
- Run `node --test tools/lesson-screen-tests.mjs` and `node tools/screen-record-check.mjs` (new-headless Chromium, `--auto-accept-this-tab-capture`, lime toolbar must be absent and a magenta app frame present in the decoded file). It is in CI.

## 📚 Question bank from cer (v1.136.0)

- `question-bank.js` / `question-bank.css` own the feature (`QuestionBank.create(env)`; pure helpers on `QuestionBank.pure`; `paintQuestion`; `drawQrOnPdf`). `question-apps.js` is **byte-identical to `polymathlc/cer`'s** (the tests compare them when cer is checked out beside this repo). `vendor/qrcode-generator.js` is cer's copy too. index.html holds only the glue after `liveCamsRoleChanged`, from `bankQ` to `bankQWorksheetChanged`. It also holds `#bankQBtn`, `#printQrBtn` and `<script>bankQInit();</script>`.
- Bank: `users/{adminUid}/questions` (admin uid from `config/admin`). Only the teacher reads it.
- **A bank question on the page is an `ainote` of kind `'paste'` with `a.bq`.** `src` is a JPEG painted from the question, and `bq` is a snapshot (`snapshotQuestion`; an app over `WIDGET_MAX_CHARS` is dropped with `tooBig`). `annBankQ(a)` is the one predicate. Never add an annotation type for it: being a frameless pasted picture is what gives it move, resize, lock, erase, undo, save and both PDF paths. Students and share visitors read the snapshot and never the bank, so no rules migration was made.
- Opening it:
  - The teacher selects it, and `renderPictureBar` adds ▶ Open and 🧩 Show app.
  - For a student or share visitor, a tap in `pointerdown` opens it (the block after the AI-note buttons). With a drawing tool in hand while practising, revising or on an editable link, the tap is ink.
  - `bankQPracticeCopies` keeps locked copies in practice mode. The questions-only print keeps bank questions (`answerAnnotations().filter(annBankQ)`).
- The window's HTML goes through a whitelist sanitiser; no script or event handler from a question runs in the page. Apps run only in `QuestionApps.frame` (sandbox `allow-scripts`, CSP). ✨ Mark goes through `bankQMark`, grounded `aiGrounding('mark')` and teacher/student marking alike. Overlays stop keystrokes and close on Escape. `bankQRoleChanged` closes them only when the person changes (`bankQIdentity`), and `bankQWorksheetChanged` closes them on a new worksheet.
- QR: `anskeyPrintQr` localStorage switch. `printQrUrl()` = `shareUrl(currentDocId)` only when saved and shared, otherwise a toast and no QR. `runPrint` and `downloadAnnotated` pass `qr`, and `buildAnnotatedPdf` draws it on page 1 as vector squares with a link annotation.
- 🔢 The portal's `qno` (cer v1.433.0; given once, never changed) rides on the snapshot (`KEEP_Q`). It is shown as `#123` (`qnoChip`/`.qbNo`, and `bankQNoText` on the selected question's badge). `filterQuestions` reads `qnoQuery`: `#123` finds that question only, while a bare `123` ranks it first and still searches words. Keep this in step with cer's `qNoParseToken`.
- Run `node --test tools/question-bank-tests.mjs` and `node tools/question-bank-check.mjs` (real page in Chromium, fake bank; `PDF_LIB=` for offline pdf-lib). It is also in CI.

## 🔄 Live cam rotation, kept per student (v1.153.0)

- `ROTATE_KEY` (`polymath.liveCamRotate.v1`) / `cleanRotation` / `rotationKey` (`u:{uid}`, else `n:{name}`) / `rememberRotation` (upright is deleted, `ROTATE_MAX` least-recently-turned kept) / `nextSpin` / `rotateLabel` on `LiveCams.pure`; `loadRotations` / `rotationFor` / `saveRotation` / `rotatePeer` in the teacher half.
- `p.rotate` is the angle (0/90/180/270) that `drawFrame` uses for 📌 and ⬇; `p.spin` is what CSS gets and only grows, so 270 → 0 turns one more quarter clockwise rather than spinning back. `upsertPeer` picks up the remembered turn whenever the student's key changes (a new peer doc after Share again).
- Teacher's device only: never written to Firestore, never seen by the student. R in the window turns the enlarged student. Run `node --test tools/live-cams-tests.mjs` and `node tools/live-cams-check.mjs`.

## 📹 Live cams (v1.135.0)

- `live-cams.js` / `live-cams.css` own the feature (`LiveCams.create(env)`, pure helpers on `LiveCams.pure`). index.html holds only the glue between `📹 Live cams — glue` and `End live cams glue` (`liveCamRole`, `liveCamUser`, `liveCamsInit`, `liveCamsRoleChanged`), the `#liveCamBtn` header button, and `<script>liveCamsInit();</script>` after the module's script tag.
- Firestore: `liveCamRooms/main` = `{open, epoch, teacherUid, heartbeat, quality}`; `liveCamRooms/main/peers/{peerId}` = `{epoch, uid, name, ws, rev, offer, sc[], answer, arev, tc[], seen, snap, snapAt, wantSnap, restart}`. These sit under the shared rules' catch-all; no rules migration was made.
- Firestore is only the signalling channel. Video goes over WebRTC (STUN only, `window.LIVE_CAM_ICE` overrides). When video does not connect within `RTC_TIMEOUT_MS`, or there is no RTCPeerConnection, the student writes a JPEG `snap` every `SNAP_MS` instead. Snapshots stop as soon as video connects.
- ICE candidates are tagged with their negotiation `rev` (`packCandidate` / `unpackCandidates`). A candidate from an old negotiation must never reach a new connection.
- Roles: teacher = `wheelTeacher()`. Student = an acting student, a signed-in non-admin, or a share-link visitor. Every teacher handler asks `teacherAllowed()`, and the glue's click handler asks again. `applyRewardVisibility` shows the button and calls `liveCamsRoleChanged()`.
- The camera opens only from the student's Share tap. Every exit stops its tracks: Stop, the teacher closing the room or removing the tile, a stale room (`ROOM_STALE_MS` with no heartbeat), a role change, and pagehide. The teacher's view and the snapshots are never mirrored; only the student's own preview is (`.lcSelfVideo.mirror`). There is no audio.
- 📌 on a tile passes a JPEG Blob to `pasteImageOntoPage`, so the frame becomes an ordinary pasted picture.
- Run `node --test tools/live-cams-tests.mjs` and `node tools/live-cams-check.mjs`. The check puts a real teacher and a real student in one Chromium page with a fake camera, real WebRTC and an in-memory Firestore stand-in. It is also in CI.

## ⏺ Recording until Stop (v1.134.0)

- Zhi Kai wants a recording to end only on Stop. `lessonCaptureTick` no longer stops for card changes or a full timeline. Remaining automatic stops:
  - context change (`lessonContextOK`)
  - device or recorder errors
  - pagehide
  - the media file cap
- LessonReplayCore LIMITS:
  - events: 300000
  - bytes: 32 MB
  - duration: 8 h
- The media caps are `LESSON_AUDIO_LIMIT` 256 MB and `LESSON_VIDEO_LIMIT` 1.5 GB. They must equal the finalizer's MAX_BYTES / MAX_VIDEO_BYTES / MAX_MS (recording-core-tests checks this).
- When `core.capture` throws, it sets `c.inkFull`. Audio continues and writing capture stops (one toast).
- A card change calls `lessonCardsRecapture(c, ms)`:
  - It re-runs `lessonCaptureBackgrounds` and merges the result with `lessonBackgroundsChange(list, next, ms)`.
  - Background entries may carry `from`/`to` ms. `lessonValidateBackgrounds` allows at most `LESSON_BACKGROUND_ENTRIES` (256) entries, with non-overlapping spans per page.
  - The replay draws `lessonBackgroundsAt(pb.backgrounds, ms)`, and the export picks per frame from `job.cards[page]` (a list).
- Tests are in `tools/lesson-backgrounds-tests.mjs` and in recording-ui-tests (card mid-lesson, unpaintable card, ink full).

## ⏬ Lesson preload (v1.133.0)

- The section is marked `⏬ Lesson preload` … `End lesson preload` in index.html. `openSavedDoc` calls `lessonPreloadOffer(id)` behind a typeof guard. It never runs for `lessonTeacher()`.
- It finds recordings with `lessonPreloadItems(annotations)` (only `lessonAssetUrl`-valid URLs). Manifests download first, then media, through `lessonPreloadFetch`. That function tees the stream: one branch goes to `caches.open('polymath-lesson-media-v1').put(url)`, the other is only counted for the bar. Without Cache Storage the file is kept as an in-memory Blob in `lessonPreloadHeld`.
- The bar: `lessonPreloadJobPercent` counts bytes when every media size is known from `storage.ref(audioPath).getMetadata()`. Otherwise each file is an equal share. It never goes back, and shows 100 only when done.
- Replay hooks: `lessonPlay` takes `lessonPreloadSrc(a.url)` (an object URL) in its Promise.all and sets `pb.local` and `pb.remote`. `lessonReadManifest` tries `lessonPreloadResponse(url)` first. A media `error` while `pb.local` drops the copy and streams `pb.remote`. `lessonPreloadAdopt` switches a playing lesson to its local copy at the same currentTime.
- localStorage keys: `anskeyLessonPreload` = 'always', and `anskeyLessonPreloadIndex` = [{url, bytes, doc, at}]. The index is used for the 2 GB `LESSON_PRELOAD_BUDGET`, evicting the oldest first via `lessonPreloadEvictions`.
- Tests: `tools/lesson-preload-tests.mjs` (vm) and `tools/lesson-preload-browser-check.mjs` (localhost server, routed Storage, real Cache Storage, and an ffmpeg video seek).

## 🎓 Portal link actions (v1.132.0)

- `?ws=<id>&do=play|print-answers|print-worksheet[&rec=<annotation id>]`. The `do` and `rec` values are parsed by the pure `onlineLinkAction` into `WS_OPEN_DO`.
- After `onlineOpenFromLink` has opened the worksheet, `onlineRunLinkAction` waits for the pages to load. It then calls `lessonPlay(onlineLessonPick(annotations, rec))`, `runPrint('answers')` or `runPrint('questions')`.
- These links are what the timeline buttons in cer/online use: Video, Print answer key and Print worksheet.
- Tests are in `tools/online-tests.mjs`.

## 🎓 Polymath Online, ⏱ lesson steps and ⏺ asked at the start (v1.131.0)

**🎓 Polymath Online.** Search for `Polymath Online — class sequences`. The parts are `ONLINE_*`, `onlineCourses*`, `onlineReleased`, `onlineWorksheetOpened`, `onlineNextFor`, `onlineNextRender`, `onlinePdfBytes`, `onlineCachedPdf`, `onlineDownload`, `onlinePrint`, `onlineOpenNext`, `onlineOpenFromLink`, `WS_OPEN_ID`, `#onlineNextCard`, `#nextTwoBtn` (key C) and the `.onlineNext*` CSS. The portal lives in `polymathlc/cer` under `online/`, published at polymathlc.com.sg/online. It writes `onlineCourses/{id}` with `worksheetIds` (pdfAnnotator ids in teaching order), `currentIndex` and `releasedThrough`. It also stamps `onlineCourseId` and `onlineSeq` on each listed `pdfAnnotator` doc.
- **Releases only move forward.** `onlineWorksheetOpened` is a transaction. It sets `currentIndex = max(cur, seq)` and `releasedThrough = max(rel, min(last, seq + ONLINE_RELEASE_AHEAD))`. With the +5 rule, worksheet 3 releases up to 8. Never let it lower either value. A teacher reopening last week's sheet would otherwise take worksheets away from the class.
- **Closed by default.** `canSeeDoc` returns false for a class worksheet whose class is not loaded or whose `onlineSeq` is past `releasedThrough`. `loadQuestionsList` waits up to 4 s for `onlineCoursesReady()` first. Drop that wait and a student's first look is missing every class worksheet. Make an unknown class count as released and the whole term leaks on a slow network.
- **The card counts differently for each role.** The teacher's card counts from the open sheet, because that is what they plan from. A student's card counts from the class's `currentIndex` and only lists released sheets.
- `openSavedDoc` uses `onlineCachedPdf` before `fetch`. It also calls `onlineWorksheetOpened` and `lessonAutoAsk` at its end. Both calls sit behind `typeof` guards.

**⏱ Lesson steps.** Search for `Lesson steps — a timestamp for every question`. The parts are `lessonStepsTick`, `lessonStepAdd`, `lessonStepLabelFor`, `lessonStepsShow`, `lessonStepJump`, `lessonStepsSync`, `#lessonStepNow` and `#lessonSteps`. The recorder calls `lessonStepsTick` from `lessonCaptureTick` inside its own `try`. The first mark on each new question becomes `{t, label, page, y}`, and `lessonFinish` writes the list to `manifest.steps`, but only when it has entries. Lessons without steps are byte for byte what they were. The label comes from `lessonQuestionGuess`, with a number up to `LESSON_STEP_NUMBER_BELOW` below the ink counted as the same question. That handles ink written beside a number sitting above the number's baseline. This replaced the old hand-set timestamp feature (`tsToggleBtn`, the `.tsLabel` labels and the pasted video's "recording started at" box), which is gone. `tools/online-tests.mjs` fails if it comes back.

**⏺ Asked at the start.** `lessonAutoAsk` and `lessonAskReset` cover this, with `#lessonAskNote` and the `anskeyAskToRecord` localStorage switch. The prompt runs once per worksheet per visit, never on a `?share=` or `?ws=` visit, and never while another modal is open.

Run `node --test tools/online-tests.mjs` after touching any of it.

## ⚔ Six-tier skill trees and enemies that scale with level (v1.142.0)

- `BASE_LEVEL` / `BASE_COST` / `JOB_LEVEL` / `JOB_COST` in `battle-content.js`: every branch has six tiers (base levels 1,2,3,4,7,10; jobs 15,18,22,26,30,35). Tier 5 is a passive, tier 6 the apex. **Never change tiers 1–4's level or cost**: saved builds were paid for at those prices. Append new skills at the END of a branch, or `recipeFor`'s ordinals shift every later skill's animation.
- `ENEMY_SCALING_VERSION` / `ENEMY_SCALING` / `enemyLevelFor` / `enemyScale` in `battle-core.js`. A start stores `enemyScalingVersion` and `enemyLevel` (fixed for the fight, leaning towards the strongest hero). HP, attack, armour and victory XP grow per level; at level 1 HP and attack equal the old formula. **`hitCap` (25% of max HP) bounds every hero action after points**, `poisonCap` (8%) bounds burns; `summon` is exempt. An encounter without the version has `hitCap` Infinity and plays as before, so never apply the cap by default or back-fill the version onto a running fight.
- Tests that need a victory in one answer must set `bossHp=1` (or a huge `bossMaxHp` for exact damage). Run `node --test tools/enemy-scaling-tests.mjs`, the battle/advancement/skill-tree tests, `npm --prefix functions test`, `node tools/sync-hero-game.mjs`, and the skill-tree, classroom-battle and student-heroes browser checks. Deploy `ansKeyHeroes`.

## 🎰 The mission machine's reels (v1.130.0)

`REEL_*` / `reelFaces` / `reelPos` / `startSpin` / `landSpin` / `spinTick` / `stopSpin` in `mission-machine.js`, the `.mmSlot` / `.mmStrip` / `.mmFace` CSS. A Turn (or a Retry of a pending turn) spins two reels over `OBJECTIVES` and `PRIZES`; they land only on `data.current` once the save answers with that request's mission id. **Presentation only**: the roll is still the server's, `blocked()` is unchanged (the battle controllers' lock), and only the panel's own buttons and the drawer label wait while it spins (the label says "spinning…" so the result is not revealed early). A refusal, an unconfirmed save, a mismatched mission or `destroy` calls `stopSpin`; reduced motion never spins. Positions are written by `requestAnimationFrame` into whatever `.mmStrip` exists, so a `render()` mid-spin is harmless. `REEL_ROW` must equal `.mmFace` height. Run `node tools/mission-slot-browser-check.mjs` with the mission checks.

## ⚡ The attack starts when points are given (v1.129.0)

`predict` / `shown` / `q.preview` / `q.playingId` in `quick-battle.js`, `IMPACT_MS` and the timeline in `battle-animation.js`, `teacherRecord` / the parallel `identify` / `Access-Control-Max-Age` in `functions/hero-service.js`, `minInstances: 1` on `ansKeyHeroes`, and the bosses read folded into the first batch of `battle()`'s transaction.

A points award used to wait for the save (a CORS preflight and a POST to us-central1, two Auth API calls in series, sometimes a cold start) and only THEN start a ~2.5 s cast. Now `award` runs `predict(request)`: `Core.reduce` over a clone of the SAVED encounter with the saved party, the award's own action ID and points. The reducer is seeded (no randomness of its own), so the server's turn is the same turn, and the cast starts at once.

- **`q.state` stays the saved encounter and decides every guard.** `q.preview` is display only (`shown()` = preview or state, used by the duel, the log and `playFeedback`) and lives only while the save is in flight. It is never written, never sent and never read by `blocksAward`, `controls` or the store.
- **Only an ongoing encounter is predicted.** A new encounter is built from canonical profiles the browser does not hold; no prediction under reduced motion either.
- **A matching save keeps the running cast** (same encounter, `JSON.stringify(lastEvent)` equal), including a cast that already finished before a slow save answered (`predictedPlayed`), so nothing plays twice. **A different save cancels it and plays the saved turn**; **a failed or refused save cancels it** and the usual Retry/error shows; a newer snapshot queued during the save cancels it through `q.playingId`. Never leave a preview on screen after the save settles.
- Quick fight therefore animates a predicted turn before acknowledgement; the bars and log may show the predicted result during the save. Everything persisted is still only the server's, exactly once per receipt.
- Server: the teacher lookup is cached for five minutes (a failed lookup is not), but every request still verifies its own ID token WITH revocation and its own App Check token; the three run in parallel and are judged in the old order. The preflight may be cached for two hours. `minInstances: 1` keeps one warm instance (a small standing cost); remove it to return to scale-to-zero.
- Run `node tools/battle-animation-browser-check.mjs` (covers start-before-save, matching, differing and failing saves) plus the usual Quick fight checks and `npm --prefix functions test`.

## Full equipment, companions and 100-enemy rounds (v1.127.0)

`battle-content.js` owns eleven `EQUIPMENT_SLOTS`: Helm, Torso, Gloves, Legs, Boots, Amulet, Ring 1, Ring 2, Main Hand, Off Hand and Pet. The catalog has exactly 20 items per gear slot, 30 pets (five per rarity) and eight unchanged consumables: 238 total. Existing 64 equipment IDs retain effects and receive their matching slot; 136 new gear items complete the armory. Keep the six rarity weights unchanged. New gear and pet art uses native ImageGen atlases with explicit `columns`/`rows`; the original five item sheets remain stable.

Canonical `hero.loadout` maps a slot to an owned inventory ID. `Core.loadoutFor` accepts old single `equipped` IDs until migration; `cleanHero` merges duplicate inventory entries, remaps legacy IDs and persists loadoutVersion 1 without healing. `configureHero` validates ownership with `equipmentFits` and supports removing only `action.slot`. Rings fit either ring position, and each position needs an owned copy; auto-equipping reserves copies worn in the other position. `equipmentEffect` aggregates all gear and the pet with bounded fractional effects and boolean OR. `autoEquip` upgrades each slot independently by rarity, retains equal-rarity choices and preserves absolute HP/MP. Character panels in My Hero and the teacher journal use the shared `ClassroomBattleDisplay.equipmentPanel`.

Exactly 100 non-legacy enemies participate in `Core.nextBoss`. Preserve the original 20 legacy IDs for historical snapshots. `bossRotation` saves `{version:1,round,seen}` per teacher and Lesson slot; both quick and manual encounters select only unseen IDs until the pool is exhausted. The core ignores client-requested boss IDs, derives the choice from the saved round and stable action/spin ID, and records it in the same transaction as the encounter. Retry receipts and failed commits cannot consume an extra enemy. Reconcile older six-enemy histories without clearing already-seen IDs. The interface shows the saved round and encountered count.

**The treasure bag's Equip button asks `ClassroomBattleDisplay.equipTarget(hero, entry)`** (v1.167.2), in both My Hero (`student-heroes.js`) and the teacher journal (`classroom-battle.js`): an empty fitting slot first (the item's own before the other ring), otherwise the item's own slot, and null once every owned copy is worn. It used to send the ring's catalogue slot, so a second "Ring 1" ring replaced the first while Ring 2 stood empty, and a spare copy of a worn ring could never go on. Never derive the bag button's slot from `equipmentSlot(item)` alone. Covered by `tools/equipment-ui-tests.mjs` and the ring steps of `tools/student-heroes-browser-check.mjs`.

Run application/server tests, artwork integrity checks and the existing browser suite. `tools/equipment-rotation-tests.mjs` and server repository tests cover old-save migration, simultaneous bonuses, ownership, per-slot removal, two full boss rounds, reloads and rollback. Run `tools/sync-hero-game.mjs` after any final core/content/boss change. Deploy the updated `ansKeyHeroes` service; no shared rules migration is needed.

## Quests continue across lessons; the quest is the main window (v1.126.0)

`releaseLock` in `functions/hero-repository.js`. A student locked in an active encounter in ANOTHER lesson slot no longer blocks a battle action here: the server moves the hero out of the other party (into its `heroArchive`, clearing a pending answer that was theirs, ending an emptied party as `defeat`) in the same transaction and re-locks the profile to this lesson. A mismatched encounter in the SAME slot still refuses. Guest add still refuses. The wheel window puts the Quick fight duel in the wide column (first on narrow screens) above the mission dock, and the wheel is compact (≤320 px). Requires an `ansKeyHeroes` deploy.

## Seekable 1080p lesson video (v1.125.2)

`LessonMp4Finalize` (search `Seekable lesson video (MP4)`, beside `LessonAudioFinalize`) and the `else if (/mp4/i.test(type))` branch of **`lessonExportFinish`**. MediaRecorder writes an MP4 in fragments (`ftyp`, an empty `moov` with `mvex`, then `moof`+`mdat` pairs): it plays from the top but has no length and no index, so Windows Media Player, VLC and editors cannot scrub it. A WebM only lacks its Duration, which `LessonAudioFinalize` writes; an MP4 needs its whole INDEX rebuilt.

- **IT NEVER TOUCHES A COMPRESSED BYTE.** The recorder's samples stay in order and are re-attached behind a new `moov` holding `stts` / `stsc` / `stsz` / `stco` (plus `stss` only when some sample is not a keyframe, `ctts` only when there are composition offsets) and the real `mvhd` / `tkhd` / `mdhd` durations. The new `moov` goes FIRST (play and seek before the download ends); `mvex` is dropped and the `ftyp` loses the fragment-only brands (`iso5`/`iso6`/`dash`/…). Only `ftyp`, `moov` and each `moof` are read into memory; the media is carried as `blob.slice(...)` pieces, so an hour of 1080p is never held twice. **Never read the whole blob** (the harness pins it).
- **IT REFUSES BY LEAVING THE FILE ALONE.** Not an MP4, no `moof`, no `mvex`, tracks that already list samples, or a size past 32-bit `stco` offsets: `finalize` returns the SAME blob. A layout it cannot honour (a negative composition offset, i.e. B-frames with a negative `ctts`) THROWS, and the caller's `try/catch` keeps the recording as written. A video that plays but cannot be scrubbed is better than one this broke. Chrome's recorder uses no B-frames; Safari's output has not shown any.
- **EVERY FRAGMENT STARTS AT ITS OWN `tfdt`** (v1.147.1, `lessonMp4Resync`). Chrome's durations do not add up to the next fragment's `tfdt` (audio is ~30 ms short every fragment), so a flat `stts` from the durations alone made the voice drift ahead of the picture for the whole lesson — 15 s over five hours. The gap goes into the sample before it (an early fragment shortens it, never below one tick). Never go back to reading only the first `tfdt`. `MP4_SAMPLE=<a real recording> node --test tools/lesson-mp4-tests.mjs` compares packet times with ffprobe.
- **TIMING IS PRESERVED, NOT RE-DERIVED.** Durations come from the `trun`s (a zero-length last sample takes its neighbour's), the first `tfdt` of each track becomes an EMPTY EDIT relative to the earliest track so a late-starting video stays in step with the sound, and two tracks that start at the same non-zero time get no black lead-in. An existing zero-length `elst` is made a real length; any other edit list is the recorder's own and is kept.
- **CHUNKS KEEP THE RECORDER'S INTERLEAVE** (one chunk per `trun`, merged in `stsc` when equal). Offsets are computed in two passes (the table's size does not depend on its values), and the result is checked (no `mvex`, sample count unchanged, output size exactly `ftyp + moov + 8 + payload`) before it is handed back.
- It applies only to the 1080p export. The lesson RECORDER and its playback (`LessonAudioFinalize`, which deliberately passes MP4 audio through) are untouched.

**Also in this release:** the export's side panel called `drawStyledLine` (a helper inside the PDF text painter) instead of `ctx.fillText(line, x, y)`, so the default side layout failed with `drawStyledLine is not defined` since #133. `tools/export-check.mjs` caught it; it now also asserts the downloaded file's boxes.

Run `node --test tools/lesson-mp4-tests.mjs` (synthetic fragmented files read back by an independent parser; a real ffmpeg file compared frame, packet and keyframe by keyframe when ffmpeg is installed) and `node tools/export-check.mjs`. Every failure is silent: the file still plays, it just cannot be scrubbed — which is how it shipped.

## Hold-to-snap shapes and Pen select (v1.125.0)

`shape-snap.js` (`window.ShapeSnap`) is the one recogniser and pen-path geometry: `recognize` / `toPoints` / `drag` / `label`, and `flattenAnchors` / `setSmoothHandles` / `hitAnchors` / `pointInPolygon` / `polygonArea` for the pen. It is **byte-identical in `polymathlc/book`, `polymathlc/cer` and this repo, with identical `tools/shape-snap-tests.mjs` + `shape-snap-fixtures.mjs` — change it in all three or in none.** Plain `<script src="shape-snap.js">`, loaded before the application script and listed in `tools/check-syntax.mjs`; there is no hosting list to update (the site is the directory).

**Hold-to-snap** is glue only (search `Hold-to-snap shape recognition`): `armSnapHold(e)` arms `SNAP_HOLD_MS` (550, = `ShapeSnap.T.HOLD_MS`) and a real move beyond `SNAP_JITTER_PX` (7 screen px) re-arms it; `trySnapShape()` calls `ShapeSnap.recognize(points, {unit, last})` with `unit` = page units per SCREEN pixel (`drawing.unit`, set from the rect `pointermove` already read) and replaces `a.points` with `ShapeSnap.toPoints`. `drawing.snap` is the descriptor as it snapped, `drawing.snapCur` the latest; `snapAdjustPoints(pt)` moves via `ShapeSnap.drag` — **from `drawing.snap`, except an arc, which grows from `snapCur`** (an ellipse scales against its snap-time size and a rectangle's opposite corner changes when it is flipped, so chaining those compounds; an arc measured from its snap loses count past half a turn). **The result stays a `pen`/`highlight` stroke: never add an annotation type for a snapped shape** (save, print, erase, export and the one undo step all depend on it). If `ShapeSnap` is missing or throws, the stroke stays plain ink and nothing throws (`armSnapHold` does not even arm the timer). **Keep the names `SNAP_HOLD_MS`, `SNAP_JITTER_PX`, `armSnapHold`, `trySnapShape`**: `tools/writing-tests.mjs` stubs `armSnapHold` and cuts the shipped sections by their marker comments (`function eventPoint(e, p, rect)`…`function setTool(t)`, `function attachOverlayHandlers(p)`…`/* Put an annotation into edit mode:`, `/* ================= Lasso multi-select`, `/* ================= Touch navigation & gestures`…`/* Keyboard shortcuts */`) — moving or renaming those breaks it. Every hold timer is still cleared where it always was (lift, cancel, palm, `cancelStaleGesture`).

**Pen select** is the tool `penselect` (Tools menu beside the lasso, so it travels with the expanded toolbar and the favourites bar; **Shift+S**, because every letter is taken — plain S stays the lasso). State is `penPath` (`{page, anchors[], cursor, drag, unit, lastDown, node}`, anchors are `{x,y,hin?,hout?,sym?}` in absolute page units). **It is never an annotation**: the path is a preview group on the overlay (no `data-id`, `pointer-events:none`), never pushed to `annotations`, never saved or undone. Its only product is `lassoSel`, through `selectAnnotationsInPolygon(p, poly, what)` — **the lasso's one inclusion rule** (centre of the box inside the polygon, locked pictures skipped, groups whole), which `completeLasso` calls too, and `selectionGrab` (a press on the selection's handles or inside its box moves/resizes/rotates it) is shared by both tools. Never write that rule a second time. `setTool` keeps the selection when going lasso↔pen, otherwise clears it. Everything it draws is sized in SCREEN pixels (`PEN_*_PX` × `unit`); `renderOverlay` calls `penSelectRender(p)` so a re-render keeps the path and `applyScale` calls `penSelectRedraw()`.

**An unfinished path must be cancelled by** `setTool` (any other tool), `suspendPointerInput` (blur, a new worksheet, blank page, practice), `applyRoleUI` (account/role), `buildPagesFromBytes` (the pages are replaced) and a press on another page; an interrupted press (`pointercancel` / lost capture / `cancelStaleGesture`) ends only the drag and keeps the points placed. Palm rejection, `claimPointer`, pencil-only mode (`isDrawTool` includes `penselect`) and the barrel-button guard apply exactly as for the lasso, a finger has no hover, and a press is not a drag until `dragStarted` says so (so a click never makes handles). Enter / Esc / Backspace / Delete / Ctrl+Z belong to an open path through `penSelectKey`, asked **before** the student branch, undo and Delete (which would otherwise delete the *selection*). A path that cannot close (fewer than three points, no area, nothing inside) stays open.

Failure modes, all silent: let the path write annotations (it saves, undoes and prints); re-implement the inclusion rule (pen and lasso disagree); forget a cancel point (a stale path draws on a worksheet that has gone, or in the next account); size the chrome in page units (unusable zoomed out); read the pointer's tremor as a drag (every click grows handles); let Backspace/Delete reach the selection while a path is open; chain `ShapeSnap.drag` for an ellipse or rectangle; add a snapped-shape annotation type; or throw when `ShapeSnap` is missing.

Run `node --test tools/shape-snap-tests.mjs tools/hold-snap-tests.mjs tools/pen-select-tests.mjs tools/writing-tests.mjs` (`hold-snap-tests` and `pen-select-tests` run the REAL handlers, the REAL lasso/pen sections and the REAL `shape-snap.js` through `tools/pointer-harness.mjs`), the usual `node tools/check-syntax.mjs && node --test tools/*-tests.mjs`, and `node tools/shape-snap-browser-check.mjs` (real Chromium; also in CI).

## Temporary lesson guests (v1.124.0)

`lesson-guests.js/css` adds a teacher picker shared by the ordinary wheel and embedded battle wheel. Guests are existing registered students, selected by source Lesson slot and stable roster ID. `lessonGuests` get/add/remove saves per-teacher/per-slot membership under `classroomHeroData/{teacherUid}/lessonGuests/{classKey}` until explicitly removed; never edit `students.slot/slots`, claims or copy a hero. Both battle controllers use `wheelLessonStudents` / `wheelStudentInLesson`. Confirmed entries carry `guest:true` in the wheel list, survive reload, and are removed by a saved guest removal rather than only deleting the local chip. Unconfirmed guest entries must never become disposable `wheel-*` heroes.

Server membership authorizes canonical point awards, assists, battle participation, treasure and class mission bonuses. Active party add/remove and profile locks update atomically without resetting enemy HP, pending answers, logs or progression; completed snapshots remain historical. Preserve cross-lesson locks. Resolve/skip a selected guest before removing them. Deleted/slotless guest cleanup must also release its lock and party entry, guarding selected answers. Keep immutable add/remove receipts and the per-account/per-slot session outbox; retries acknowledge current membership without replaying an old change. Retry confirmation may proceed during a saved pending answer while fresh guest mutations wait. Guard late responses by wheel, slot, account and epoch. Run `tools/lesson-guests-browser-check.mjs` plus normal battle checks and deploy only `ansKeyHeroes`; no shared Firestore rules changes are required.

## Enemy health balance (v1.123.0)

All 26 enemies start with half the previous rounded HP (odd values round up). New snapshots carry `enemyHealthVersion:1`. `Core.rebalanceEnemyHealth` is a pure, idempotent migration: active snapshots without that marker receive half current/max HP, keeping at least 1 HP for living enemies; completed encounters remain historical records. Never recalculate an old enemy from current party stats or halve it on every turn. `normalizeState` applies the migration during actions; an otherwise unchanged roster sync must still persist its new marker. The teacher mission/get transaction also applies it on opening either battle view, bumping the encounter revision only for an actual migration. Keep hero stats/progression, pending answers, charges, logs and loot untouched; no treasure is granted by the balance update itself. Browser and Functions core copies must match, and `ansKeyHeroes` must be deployed for this release.

## Pixel wheel and visible mission machine (v1.122.0)

The ordinary name wheel opens as a large responsive arcade window (up to 1100 × 860). `wheel-pixel.css` gives `.whMain` the large wheel and controls and `.whSide` the always-visible `#wheelMissionDock` above Quick fight. Narrow containers stack missions after the wheel controls and before roster management. Keep the generic minimise behaviour explicit: `.winMin .whBody` must stay hidden despite grid styling. The manual arena still embeds the same DOM in its compact sidebar; wrapper `display:contents` and hidden `.whSide` preserve that layout.

`pixel-wheel.js` renders a native 192-pixel segmented disk with nearest-neighbour scaling, a fixed gold pointer at 12 o'clock and readable dynamic labels at device resolution. `PixelWheel.draw` receives names, angle, round and totalNames; it never selects winners or changes state. Keep the existing spin/landing math. Window geometry uses `polymath.wheelWin.pixel.v1` so legacy narrow saved windows receive the new default once, then retain subsequent resize/move choices. Roster and battle storage keys do not change.

The mission panel stays mounted and usable when Quick fight is off; disabling combat does not discard mission receipts or its store subscription. Summons require Quick fight enabled and an active encounter. Preserve mission/save/class/account guards and instant saved battle results. Run wheel, Quick fight, manual battle and animation browser checks after layout changes; the wheel suite covers 680px window resizing plus tablet/phone layouts.

## Instant combat, illustrated treasure and class missions (v1.121.0)

Render server-confirmed HP/MP, treasure and damage history immediately after a save. Animations are nonblocking feedback: do not hold pre-turn bars, delay loot, await playback to unlock the wheel, or invoke combat from an animation callback. New spins, newer saved turns, closure and account/Lesson slot changes cancel old effects. Preserve loading, spinning, save/retry and pending-answer guards; combat playback adds no extra lock. `battle-core.js` retains the latest 40 named `combatLog` turns across encounters; combined auto turns include their saved enemy reply once. Log actual damage, HP healing, MP restoration, shield/poison effects and incorrect/skipped answers. `battle-display.js` renders this saved history and the responsive per-student treasure grid.

The item catalogue has 72 entries: 22 original IDs/effects plus 50 equipment items (10 common, 10 uncommon, 10 rare, 8 epic, 8 legendary, 4 mythical). Keep rarity weights 45/27/16/8/3.3/0.7 percent. Each new relic uses supported mechanics and has unique `art:{sheet:'items-1'..'items-5',col:0..4,row:0..1}` metadata. Legacy rewards reuse appropriate icons; do not remove their IDs or change their effects. Five unchanged native ImageGen PNG atlases in `assets/battle-pixel/items/` contain 50 icons on five-column/two-row grids, with catalog, prompt/source provenance and integrity manifest. The shared item renderer uses 500% 200% backgrounds. Preserve highest-rarity auto-equipping and equal-rarity tie behaviour.

`mission-content.js` owns four equally weighted objectives: defeat the next enemy, seven consecutive correct answers, teacher-confirmed focus/quiet for 30 elapsed server minutes, and three saved assists. The exact class prize pool is rare Chung summon (5%), rare +5 points to every student (5%), and +1/+2/+3 minutes of Blooket or Gimkit (six prizes at 15% each). Server randomness is sampled outside transaction retries; never accept a browser-picked objective or prize. Missions persist under `classroomHeroData/{teacherUid}/missions/{classKey}` independently of encounters. Keep current-roster membership authoritative for points payouts, combine the triggering wheel marks with the class bonus, write each student's award ledger, and commit mission completion/payout/receipt together. Streak receipts count one correct response per saved wheel spin or manual turn; extra point awards on the same question cannot advance it again. Assist progress follows only newly committed helper/question receipts. Focus requires the server timer plus an explicit teacher confirmation.

`mission-machine.js` mounts the shared teacher panel in wheel and manual battle. Its prize bank retains earned summons and unused minute rewards; teachers mark Blooket/Gimkit prizes used. One mission stays active until completed or cancelled. Preserve per-teacher/per-slot session outboxes and original IDs for uncertain roll, redemption and summon requests; duplicate responses cannot reroll or pay again. Ignore late responses after a panel is destroyed. An earned Chung summon consumes one token in the same transaction as victory/loot; free teacher help uses `source:'teacher'` and spends none. Both require teacher authority and a current active encounter/revision. The core `summon` clears a pending answer and sets remaining enemy HP to zero regardless of defence/guard, then follows ordinary victory reward handling. Never let animation determine the kill or consume tokens.

Three new unchanged ImageGen sheets in `assets/battle-pixel/animations/` add 20 frames: mission-machine idle/turn (4 × 2), Chung idle/punch (4 × 2), huge-punch effect (2 × 2). Full prompts and revisions are in `mission-provenance.json`; `mission-manifest.json` records integrity. Together with the earlier 35 sheets, the animation folder has 38 sheets and 412 frames. Run the item catalogue, mission, mission artwork and mission panel browser checks alongside the existing application/server and battle browser suites. `tools/mission-animation-browser-check.mjs` covers Chung/machine effects, responsive controls, cancellation, reduced motion and mobile layouts. Deploy the updated `ansKeyHeroes` function; no additional shared-rules migration is required.

## Hero advancement, equipment and teamwork (v1.119.0)

Keep the four base `hero.role` values; optional `hero.job` selects one of two level-15 advanced paths per base class. `JOBS`/`JOB_SKILLS` own eight job definitions and 96 new skills. Use `Core.skillsFor`/`availableSkills` for commands and `treeSkills(hero, 'job'/'base')` for the graph; do not read only the base skill array after advancement. Server `configure:advance` and manual `sync:advance` enforce level, base class and no active encounter. Preserve previously learned skills but ignore inactive job effects. Loot calls `autoEquip` after inventory/XP updates, retaining equal-rarity equipment and absolute HP/MP.

Wheel Assist grants exactly 6 canonical XP once per helper per saved spin. `Store.assist` calls the teacher-only service; server receipts hash spin/helper identity and update progression without combat. Assist itself awards no marks, but completing an Assist mission may trigger its separate class prize. Keep the session outbox and original request on uncertain failures. Resource bars show saved hero and enemy HP/MP immediately; animation never holds the prior values. Enemy maximum MP is 60; ultimate cost is 30, normal recovery is 15. At full charge with insufficient MP a normal attack must remain possible.

## Character appearance (v1.120.0)

Canonical `hero.gender` is `male`/`female`, legacy default `male`. Students use `configure:appearance` with an immutable receipt; teachers use battle `sync:appearance`. Cosmetic changes are allowed during active encounters and pending answers but cannot alter progression, HP/MP, pending state or the last event. Keep canonical profile and its locked encounter atomically synchronized, even after lesson moves. Non-cosmetic build commands retain encounter restrictions. Bind manual Store writes to the captured epoch, class and open state.

All twelve hero forms use `<role-or-job>-genders-sheet.png`: four columns and four rows for male idle/action then female idle/action. Pass `{job,gender}` to every `heroMarkup` call, including class cards, party recipients and skill previews. CSS must retain the female row under reduced motion and KO. The 35-sheet library contains 392 frames; PNGs are unchanged built-in ImageGen outputs, with full prompts and integrity checks.

## Generated battle animation (v1.117.0)

`battle-animation.js/css` renders paired hero sheets (4 × 4; legacy 4 × 2 sheets remain in the library) and effect sheets (2 × 2 or 4 × 4). Load it before the skill graph, classroom controller, Quick fight and student heroes. `heroMarkup` keeps an accessible wrapper and appearance badge fallback; call `mount` after inserting it. Role-specific CSS scale/baseline settings account for transparent sprite padding. Generated PNGs are unchanged; prompts, dimensions, alpha checks and SHA-256 are in `assets/battle-pixel/animations`.

Quick fight animates an acknowledged, saved auto or summon event, or (v1.129.0) a locally predicted auto turn while its save is in flight, replaced or cancelled when the save answers. Queue incoming snapshots only while a save is in flight; apply confirmed state immediately and allow further actions during playback. Per-award IDs prevent replays; reloads show current state without replaying history. Close, lesson changes, manual battle and account changes cancel presentation, not already saved combat. Never invoke the reducer or write XP/damage from animation callbacks. Respect reduced-motion changes and missing assets. Run the animation browser suite plus existing wheel/battle/student checks after changes. The runtime provides `heroMarkup(role,{job,gender})`, `recipeFor`, `previewSkill`, `playArena` and `playChung`. Skill recipes are presentation only. Support effects use saved `supported`/`afflicted` records; never fabricate recipient gains. Manual events queue until the persisted state has finished rendering so replacement DOM cannot cut off their cast. Previews, newer events and closure must cancel previous players.

## Student heroes and classroom battle (v1.116.0)

Load battle-bosses.js and battle-content.js before battle-core.js, then hero-api.js and battle-store.js. Load battle-animation.js before hero-skill-tree.js, and ensure mission-content.js, battle-display.js and mission-machine.js are available before a wheel or manual battle panel mounts. The overlay temporarily hosts the existing wheel and restores it on close. Pixel heroes use their own saved progression; never read CER battleHero profiles. The roster document ID is the canonical character identity, independent of the claimed account UID or lesson slot.

Every persisted action uses the authenticated ansKeyHeroes endpoint and an immutable receipt. Server transactions update both encounters and canonical profiles under classroomHeroData. Browser writes to both namespaces are denied; teacher battle subscriptions remain readable. Student claims reserve account and roster IDs atomically and need teacher approval. Configure requires ownership; only appearance commands are allowed during an active encounter. Teacher endEncounter releases the party even after its lesson disappears from the roster. Never trust client-supplied XP, skills, inventory or role authority. See functions/HEROES.md.

Quick fight now waits for a positive points award (v1.118.0). Spin only selects/previews a hero. `wheelGive` uses `Store.award` / the teacher-only `wheelAward` API, which atomically updates marks, the normal award ledger, school-wide boss HP and canonical combat. It derives auto power from validated points (1–10000); damage/support scale by points, but enemy power and the one 12-XP/correct-answer grant do not. Use a unique award ID independent of the spin ID so multiple awards per call work. Direct `battle` auto requests are rejected. Keep uncertain requests in the per-account/slot session outbox and retry their same receipt; clear only explicit uncommitted validation failures. Preserve pending manual turns, account/class/close guards, duplicate receipts and canonical cross-lesson locks. Keep schemaVersion:1 and legacy bosses. Victory loot is deterministic and awarded once to all heroes, including KO heroes.

After editing battle-core.js, battle-content.js, battle-bosses.js or mission-content.js, run tools/sync-hero-game.mjs; server tests require byte parity with functions/hero-game. Migrate shared rules only with tools/hero-rules.mjs against the current release, never an app-local replacement. Run all application/server tests and wheel, classroom-battle, quick-wheel, student-heroes, hero-skill-tree and mission-machine browser checks. CI saves their screenshots.

## Name wheel (v1.113.0)

`WHEEL_*` / `wheelClean` / `wheelPick` / `wheelAddName` / `wheelLandingAngle` /
`wheelSpin` / `wheelGive` / `openWheel` (search `Name wheel`), `#wheelBtn`,
`#wheelModal` and the `.wh*` CSS. A floating window like the calculator, built on
`attachFloatWin`; teacher-only through `applyRewardVisibility` and refused in every
handler with `wheelTeacher()`. The rounds are pure and live between the
`NAME WHEEL — rounds (pure)` and `— window` markers, which `tools/wheel-tests.mjs`
cuts out of the page.

The pick is made BEFORE the animation and written to storage first: a wheel closed
mid-spin still counts the student as called, so nobody is called twice. The wheel
turns over the names that were on it, then drops the winner. A spin with nobody left
opens round N+1. Names are stored per reward-class string in `localStorage`
(`polymath.wheel:{class}`); a new calendar day keeps the names and clears the calls.
`seeded` stops a removed name coming back from the register. Free-list/manual marks go through
`rwAwardMarks(student, delta, reason)`. Registered Lesson slot wheel awards use the single atomic
`wheelAward` server transaction in both Quick fight modes; never call both for one award. Run
`node --test tools/wheel-tests.mjs` and `node tools/wheel-check.mjs`.

## Default text, vision and reasoning (v1.112.0)

`OPENAI_DEFAULT_MODEL` is `gpt-6.3-astra` (Sol before v1.272.0). `window.aiTextEngineOrder` keeps the
default chain OpenAI -> Gemini -> configured Kimi; explicit provider picks stay
first. `askGeminiRoutes` carries the same frozen request across attempts and
must check cancellation before fallback. Empty provider responses are failures.
The selected model serves both plain text and worksheet image input. Sol 6.1
uses `reasoning_effort` (`low` by default); map `none` and `minimal` to `low` and
omit sampling parameters. Live, audio and picture models remain separate.
Kimi K3 always reasons: send `max_completion_tokens`, omit `thinking`,
`temperature` and `top_p`, and map the shared quality scale to its supported
`low` / `high` / `max` efforts (`medium` -> `high`, `xhigh` -> `max`). Keep
explicit legacy Kimi model selections on their existing request schema.

`modelExplicit` records an actual model-picker change, independently of saving
other settings. Persist it and `modelGen` in the admin record. Lift old automatic
defaults using the record's generation as well as the local generation, so a
later sign-in cannot undo migration. Preserve an explicit model choice. Run
`node --test tools/ai-routing-tests.mjs` and the existing deadline, shared vision,
voice and note suites after changing the engine bridge.

## Manual model suite (v1.111.0) — replaced in v1.141.0

The manual panel, its cut/arrange tools and templates were replaced by the model studio (see the v1.141.0 section). Only `bar-models.js`'s renderers remain, for the `modelBar` rectangles older worksheets carry; `modelObject` is still preserved by replay.

## Jev cursor placement (v1.108.0)

### Shared vision and maths models (v1.110.0)

`aiViewSnapshot` freezes worksheet identity, live text, viewport, cursor and
`aiQuestionFocus` before asynchronous work. `aiViewImages` renders the frozen PDF
page plus annotations/cards at readable resolution. Interactive calls opt in via
`viewContext`; the engine bridge adds the same context before provider routing.
Bulk marking keeps an explicit page target. Background style learning never
captures the screen. Explicit AI focus is question identity, separate from the
cursor used to place a voice answer. Never replace a frozen target after an await.

`aiScreenStart` uses the browser's display chooser; `aiScreenFrame` takes a frame
only when a request starts. Never add audio, recording, automatic capture without
a user click, or persistence of the frames. Stop tracks on identity/role changes,
including a late chooser result. A widget's saved explanation is not its current
interactive state; only the shared frame can supply that state.

Model bars extend existing rectangle annotations and must keep their rounded
pastel fill and label in SVG, canvas snapshots/replay, PDF export and storage.
Run the AI view/focus/screen, model and voice suites plus the browser vision/model
checks after changing these paths.

`voicePointerRecord` observes mouse/pen coordinates without stealing events.
`voiceCursorPoint` maps the real visible SVG rectangle to page units, rejecting
off-page, occluded, iframe, touch and stale-account/worksheet positions.
`voiceActionContext` uses the cursor page and separately captures `viewPageNum`
for stale-view checks. Freeze cursor coordinates with the command; never retarget
an asynchronous edit from the latest mouse position.

“There/here/at the cursor” additions are centered by `voiceActionPlaceAtCursor`
(single text starts at the point). Triangles use existing closed pen points.
`write_answer` routes to `voiceAnswerAtCursor` and grounded `voiceDelegate` using
the captured page. Strict answer/clarification JSON, measured text layout and
normal undo/save hooks protect the page. Explanations stay spoken. The question
understanding prompt must never guess an ambiguous subpart or answer other parts.
Run cursor, voice action, answer placement, routing and backend tests.

## Jev voice worksheet actions (v1.107.0)

`voiceJevDelegate` routes fresh spoken commands through `ansKeyJevCommand`, then
uses `voicePlanAndApply` for validated edits or `voiceDelegate` for grounded
answers. Jev is a typed decision API, not the audio or answer generator.
`JEV_API_KEY` stays in Firebase Secret Manager and is bound only to the command
function. Never place it in the public page or a committed file.

Every edit checks the worksheet identity, epoch, current page, annotation/DOM
snapshot, account and request cancellation before committing. The transport
passes only fresh speech in `request.command`; conversation history must never
replay an earlier edit. Use normal undo, rendering and dirty/save hooks. Locked
objects and recording card backgrounds remain protected. Run all `tools/*-tests.mjs`
and `functions` tests after changes; the action, routing and transport suites
cover runtime behavior, authentication, cancellation and stale results.

## ⬇ A lesson as a 1080p video, 🎬 a worksheet's videos in order, 🏷 a lesson named for its question (v1.105.0)

`LESSON_EXPORT_*` / `lessonExportMime` / `lessonExportLayout` / `lessonExportStack` /
**`lessonExportViewport`** / **`lessonExportTarget`** / `lessonExportClamp` / **`lessonExportEase`** /
`lessonExportRasterScale` / `lessonExportBytes` / `lessonExportSizeText` / `lessonExportFileName` /
`lessonExportPrefs` / `lessonExportDraw` / `lessonExportCamera` / `lessonExportPanel` /
`lessonExportCaption` / **`lessonExportOpen`** / `lessonExportPrepare` / **`lessonExportMediaNode`** /
`lessonExportGo` / **`lessonExportRun`** / `lessonExportTick` / `lessonExportFinish` /
`lessonExportClose` / **`lessonExportDrop`** (search `Lesson export — the replay as a 1080p video`),
`PLAYLIST_ROW` / `PLAYLIST_NEXT_MS` / **`lessonPlaylistItems`** / `lessonPlaylistSync` /
`lessonBlessMedia` / `lessonPlaylistStart` / `lessonPlaylistPlay` / `lessonPlaylistUpNext` /
**`lessonPlaylistExited`** / `lessonPlaylistStop` (search `The worksheet's videos, one after
another`), `LESSON_TITLE_MAX` / `LESSON_QNUM_RE` / `lessonTitleClean` / **`lessonQuestionGuess`** /
`lessonTitleSpot` / `lessonTitlePrefill` (search `Which question a lesson is for`), plus
`#lessonExportBtn` on the replay bar, `#lessonExportModal`, `#playlistBtn`, `#playlistPanel`,
`#playlistBar`, `#lessonTitleInput`, the `title` / `viewport` a new recording carries, and the
`.lx*` / `.pl*` CSS. **`polymathlc/tutor` (v1.55.0) carries the export, the playlist and the title
under the same names — ship a change to both.** Its `tools/lesson-tests.mjs` compares the pure
functions byte for byte whenever both repositories are checked out side by side.

A lesson recording could only be played INSIDE this app — a page, some ink and one media file,
none of which can be posted to a class chat or kept on a phone. **⬇ 1080p** plays the lesson once
more, its own copy, and paints every frame onto a 1920 × 1080 canvas: the page rendered sharp
from the PDF, the recorded ink, the camera and the voice, written by MediaRecorder into ONE file.

- **IT IS THE TEACHER'S AND ASKED IN EVERY HANDLER.** `lessonTeacher()` draws the button AND is
  asked again in `lessonExportOpen`, `lessonExportGo`, `lessonExportChoose`,
  `lessonExportDownload`, `lessonExportShare` and the replay bar's own click handler. An account
  change drops a running export (`lessonExportDrop`, from `lessonRoleChanged`).
- **IT RUNS IN REAL TIME, ON PURPOSE.** Faster than real time needs WebCodecs, a demuxer for
  whichever container the recording browser chose and a muxer library — each a way to work on one
  browser and not the next. Real time works wherever MediaRecorder does. So **a hidden tab
  PAUSES the export** (media and recorder together; recording on would be one frozen frame under
  the voice) and **a screen wake lock is held**.
- **A FRESH `<video>` FOR EVERY EXPORT** (`lessonExportMediaNode`). An element can be wired into
  Web Audio once in its life and plays SILENCE once its AudioContext is closed, so a shared
  element exports the first lesson with sound and every one after it without.
- **THE SOUND GOES INTO THE FILE, NEVER INTO THE ROOM.** The media element's source feeds a
  `MediaStreamDestination` and nothing else — no `audioCtx.destination` — so the teacher can
  carry on while it runs. **The LESSON RECORDER is untouched by any of this**: it still mixes the
  microphone and nothing else (the harness asserts `createMediaElementSource` never enters it).
- **THE RECORDER WAITS, PAUSED, FOR THE LESSON TO REALLY PLAY**, a frame is painted before the
  recorder asks for one, and the pause just before the end (`onHalt`) does not pause the recorder
  under the last frame — or the file opens on a black frame, or loses its last second.
- **THE CAMERA IS NEVER MIRRORED.** The recording never was; a mirrored export would put every
  word held up to the camera backwards.
- **THE FRAME SHOWS AT LEAST WHAT THE TEACHER SAW, NEVER TIGHTER** (`lessonExportTarget`). A
  recording made since v1.105.0 carries the size of the teacher's viewer (`manifest.viewport`,
  validated by `lessonExportViewport`), so a zoom into a diagram is a zoom in the video; an older
  one is framed at the page's width. **The easing is in MEDIA time, the scale in LOG space, and a
  jump of seconds (a seek) snaps** — so the same lesson exports the same frames every time.
- **PAGES ARE RASTERISED ONCE, AS SHARP AS NEEDED AND WITHIN A BUDGET**
  (`lessonExportRasterScale`, `LESSON_EXPORT_PX_BUDGET`): only the pages the lesson shows, writes
  on or pans across, and a forty-page worksheet shares the same pixel budget as a two-page one.
- **THE FILE IS NAMED FOR THE WORKSHEET AND THE QUESTION**, with the pill's running time taken
  off and nothing a file system refuses (`lessonExportFileName`). MP4 first — Safari writes plain
  `video/mp4` and nothing else — then WebM.

### 🎬 The playlist

- **`lessonPlaylistItems` IS THE ONE PLACE THE ORDER IS DECIDED** — page, then ROW
  (`PLAYLIST_ROW` units, rounded), then left to right. Never a tolerance comparison: "within 12
  units" is not transitive, and a sort handed an intransitive comparator returns whatever its
  engine happens to produce.
- **WHAT IS IN IT:** every lesson recording and every older pill this app can play on the page. A
  lesson and a direct video file say when they end, so the next follows by itself; an embedded
  YouTube / Drive player says nothing, so the bar waits for ⏭. A bare link that only opens a tab
  is left out.
- **IT PLAYS THROUGH THE REPLAY'S OWN DOORS** (`lessonPlay`, `openVideoPop`), so nothing here can
  play a lesson differently from a tap on its pill.
- **IT STOPS WHEN THE PERSON WATCHING STOPS IT** — closing the replay, Escape, closing a video,
  changing worksheet or account all end it through `lessonPlaylistExited` (from
  `lessonExitPlayback` and `closeVideoPops`) — **except while the playlist itself is switching
  videos**, which is what `switching` is for.
- **EVERY MEDIA ELEMENT IS BLESSED INSIDE THE TAP** (`lessonBlessMedia`): a playlist plays sound
  long after the tap that started it, and Safari allows that only for an element played inside
  one. The playback blocker lets `#playlistBar` through beside `#lessonPlayer` and `#lessonCamWin`.
- **THE COUNT FOLLOWS EVERY CHANGE** — `renderAllOverlays` calls `lessonPlaylistSync`, so a pill
  added, erased, undone or pasted is counted. Everyone gets the playlist; ⬇ 1080p on a row is the
  teacher's.

### 🏷 Which question a lesson is for

- **A GUESS IN A BOX THE TEACHER CAN SEE**, never a fact: `lessonQuestionGuess` reads the PDF's
  own text for the first question number down the LEFT MARGIN (`LESSON_QNUM_MARGIN`) of what is
  on screen, or the nearest above. The (1) (2) (3) (4) of a multiple choice sit indented under
  the number, and "1.5 kg" and "2021" are not question numbers. A guess that arrives after the
  teacher typed, or after the window closed, is dropped.
- **AN UNTITLED LESSON IS BYTE FOR BYTE WHAT IT WAS.** `title` goes on the job, the attachment and
  the label only when there is one, and `viewport` on the manifest only when the viewer measured
  something.

### 🐛 `recBtn`

`applyRoleUI` still hid `recBtn`, the old recorder's button — declared nowhere after v1.104.0, so
a share-link visitor's role setup threw a ReferenceError. The line is gone and the harness pins it.

- Run **`node --test tools/export-tests.mjs`**, **`node tools/recording-ui-tests.mjs`** and
  **`node tools/export-check.mjs`** after touching any of it — the last one records a real lesson
  with Chromium's fake camera, exports it, measures the file (1920 × 1080, the lesson's duration,
  sound in it) and plays a playlist through to the next question. Nothing that reads the source
  can say whether a browser writes a 1080p video with sound.

## ⏺ One record button, and the video-answer recorder is gone (v1.104.0)

`#lessonRecordBtn` / `.recGlyphDot` / `#voiceAiBtn`, the `.active` toggle in **`lessonBar`**, the
Shift+R branch of the keyboard handler, and the `/* ================= Recording helpers =================`
section (`recPickMime` / `recExt` / `recFmtTime` / `recDropSpot` / **`videoPillLabel`**).

The v1.52.0 "Record a video answer" recorder — `openRecModal`, `#recModal`, the Google Drive
section, the Firebase fallback upload, `#recTray`, `#recordBtn` and the "🎥 Record" button in the
video-solution window — was REMOVED. With the camera in the lesson recording it was a second
record button making a different kind of recording.

- **THE TWO TOOLBAR BUTTONS ARE ICONS, AND MUST STAY ICONS.** A `.btnLabel` inside a `.toolBtn` —
  a 28 px square — spills out of it and over the next button, which is exactly the "RecordVoice
  lesson AI" jumble this release removed. Their words live in the `title`, which the toolbar
  tooltip shows with its `data-key` badge and turns into the `aria-label`.
- **THE RECORD DOT IS RED AND PULSES WHILE A LESSON RECORDS.** `lessonBar` is the one place the
  recording bar comes and goes, so it is the one place `.active` is toggled (from
  `!!lessonCapture`), exactly as `voiceSyncBtn` does for Voice AI.
- **Shift+R opens Record a lesson** — the only recorder left.
- **THE RECORDING HELPERS ARE THE LESSON RECORDER'S OWN**, and are all that is left of the old
  section: removing them with the old recorder's memory takes out the lesson recorder's mime
  choice, its file extension, its clock and where its pill lands.
- **PILLS THE OLD RECORDER MADE STILL PLAY.** They are ordinary `type: 'video'` annotations with a
  link (a Drive file or a Firebase `rec-` object), and `openVideoPop` plays them. The video-solution
  pill machinery — `annNode`'s video branch, `videoPillLabel`, `openVideoPop`, the U tool — is
  also how every LESSON recording is drawn and opened. It is not the recorder, and must not go
  with it.
- `tools/recording-ui-tests.mjs` cuts `openVideoPop` up to the Recording helpers header; rename
  that header and the cut fails loudly, which is the point.
- Run **`node --test tools/recording-camera-tests.mjs`**, **`node tools/recording-ui-tests.mjs`**
  and **`node tools/camera-check.mjs`** after touching any of it.

## 🎥 A lesson can carry the camera, and the teacher chooses the devices (v1.103.0)

`LESSON_CAM_PREF` / `LESSON_MIC_PREF` / `LESSON_MIRROR_PREF` / `LESSON_CAMWIN_PREF` /
`LESSON_CAM_ANY` / `LESSON_AUDIO_BPS` / `LESSON_VIDEO_BPS` / `lessonDev` / `lessonDevOptions` /
**`lessonDevResolve`** / **`lessonDevSync`** / `lessonDevChoice` / `lessonDevStartCam` /
`lessonDevStartMic` / `lessonDevMeter*` / `lessonDevTest*` / `lessonGetMedia` /
`lessonMicConstraints` / `lessonCamConstraints` / **`lessonOpenModal`** / **`lessonCloseModal`** /
`lessonSizeHint` (search `Lesson camera and microphone`), plus `LESSON_VIDEO_LIMIT` /
`LESSON_BYTES_SLACK` / `lessonLiveCam` / `lessonPillWidth` / `lessonUpload` / **`lessonMedia`** /
`lessonCamWin*` in the recording section, `MAX_VIDEO_BYTES` / `WINDOW` / `reader` in
`LessonAudioFinalize`, the `#lessonModal` window, `#lessonLiveCam`, `#lessonCamWin`, the camera
icon on a video lesson's pill, and the `.lessonDev*` / `.lessonCam*` / `.lessonMeter*` CSS.

Record lesson captured the voice and the writing. It can carry the CAMERA now: one file holding
the camera's track beside the recorder's own mixed microphone, replayed in a floating window
whose video is the clock the writing follows. The window picks the camera and the microphone
from lists, previews the one, and meters and plays back the other.

- **THE WINDOW'S PREVIEW LETS GO BEFORE THE RECORDING OPENS ITS OWN.** `lessonStart` reads
  `lessonDevChoice()` and then calls `lessonCloseModal()` before its first `getUserMedia`. Safari
  on an iPad gives a device to one capture at a time and silences the older one — and the older
  one would be the recording's. Every route out of the window goes through `lessonCloseModal` /
  `lessonDevClose` — Start, Cancel, ✕, Escape, `lessonRoleChanged`, `pagehide` — and
  `visibilitychange` pauses it: a preview that outlives its window is a camera light left on over
  a classroom.
- **NOTHING IS OPENED THAT WAS NOT ASKED FOR.** With no camera remembered the window opens the
  microphone (it IS the meter) and never the camera.
- **WANTED IS KEPT APART FROM PLUGGED IN.** `wantCam` / `wantMic` hold the choice, and
  `lessonDevResolve` (pure) lands it on each device list by id, then by NAME — a USB camera in
  another port comes back under a new id, and the new id is what is remembered. A remembered
  camera that is not connected turns the camera OFF and names it, never quietly swaps in the
  laptop's own lens, and comes back by itself when it is plugged in. Nothing is "missing" from a
  list the browser has not NAMED yet (`options.named`): before access is allowed a camera is
  offered as `LESSON_CAM_ANY`, opened loosely (`ideal`) towards the remembered id, and then
  remembered by the id and label its track reports.
- **`lessonDevSync` OPENS A PREVIEW ONLY WHEN WHAT IT WAS OPENED FOR DIFFERS** (`camFor` /
  `micFor`, beside the device it really opened, `camId` / `micId`). That is what stops a failing
  device being reopened on every device-list event; Try again clears `camFor` and is the only
  retry.
- **A GUESS NEVER OVERWRITES A CHOICE.** Opened as "a camera" before the list is named, the browser
  may hand over a DIFFERENT camera when the remembered one is unplugged or re-issued its id. That
  camera is remembered only when the teacher had picked "a camera" (`want.any`); a remembered
  `{ id, label }` is left for the named list to decide — reopened exactly, or turned off and named
  as missing. And Start refuses while "a camera" is still opening (`camState === 'opening'` with no
  `camId`): which camera the browser picks is exactly what the preview is about to show.
- **A PREVIEW WAITING ON THE BROWSER IS NOT ASKED FOR TWICE** (`camWantFor` / `micWantFor`). The
  other device being allowed names every device, which changes the LIST, not the choice; restarting
  then is a second request mid-prompt. The waiting preview re-syncs itself when it opens.
- **`lessonPrefMemory` holds the choices where storage is blocked**, for the visit. Read from
  storage alone the mirror switch snapped back as it was unticked, and a camera chosen a minute ago
  was forgotten the next time the window opened.
- **THE RECORDING IS EXACT, AND A CAMERA THAT WILL NOT OPEN REFUSES THE START.** The chosen
  devices go in as `{ exact }` — the teacher has just looked at them. Falling back to voice only
  would be a lesson the teacher believes has them in it, so the start is refused loudly and names
  "No camera" as the way out. `lessonGetMedia` retries ONCE, for a BUSY device only
  (`NotReadableError` — a driver slow to hand back what the preview just released), never for a
  refusal.
- **ONE FILE.** `new MediaStream(camera video track + c.destination's audio track)`: the audio is
  the same mixed track an audio-only lesson carries, so v1.98.0's "the recorder mixes the
  microphone and nothing else" covers a video lesson unchanged. An audio lesson still hands the
  recorder `c.destination.stream` itself.
- **THE PREVIEW IS MIRRORED AND THE RECORDING NEVER IS** — `video.mirror` is a preview-only
  class, on `#lessonCamPreview` and `#lessonLiveCam`, and a document camera can switch it off.
- **THE SOUND TEST records the preview microphone** through the lesson's own processing, plays
  it through `#lessonTestAudio` — never an AudioContext destination — and cannot outlive its
  microphone (`lessonDevStopMic` ends it). The meter's analyser is deliberately NOT connected to
  the speakers. A meter Safari has not let start (`lessonDevMeterAsleep`) asks for a tap and does
  not run the silence warning, which would send a teacher checking a mute switch for nothing.
- **A VIDEO LESSON IS FLAGGED, NOT RENAMED.** `lessonRecording.video: true` is written only on a
  video, so an audio lesson's attachment is byte for byte what it was; `audioPath` keeps its name
  because it is the media file and readers of it exist. `job.video` rides the IndexedDB backup,
  so a restored backup is still saved, played and labelled as a video.
- **`lessonMedia()` IS THE CLOCK.** The replay reads the time from the video for a video lesson
  and from the audio otherwise — never both — and the audio bar is hidden rather than handed a
  second copy of the same sound. `#lessonCamWin` lives OUTSIDE `.barStack` (the stack is
  translated, and a fixed child of a transformed parent is placed against the parent), and the
  playback event blocker lets `#lessonCamWin` through beside `#lessonPlayer`.
- **THE BYTE CEILINGS MOVE TOGETHER.** `LessonAudioFinalize` repeats `LESSON_VIDEO_LIMIT` as
  `MAX_VIDEO_BYTES` (and `LESSON_AUDIO_LIMIT` as `MAX_BYTES`), and the recorder stops
  `LESSON_BYTES_SLACK` short of them: the tick that sees a full file can be late, and
  MediaRecorder hands over one last chunk after `stop()`. A finalizer stricter than the recorder
  throws a lesson away at SAVE time; `tools/recording-core-tests.mjs` pins all three literals.
- **THE FINALIZER READS A WINDOW AT A TIME** (`WINDOW`, `reader`). Only element headers are
  read, and an hour of video is hundreds of megabytes. Its work bound grows with the file
  (`size / 32`): the old flat 100,000 steps refused every WebM video past about forty minutes,
  at save time. It still refuses a file made of nothing but tiny elements.
- Run **`node --test tools/recording-camera-tests.mjs tools/recording-audio-tests.mjs`**,
  **`node tools/recording-core-tests.mjs`** and **`node tools/recording-ui-tests.mjs`** after
  touching any of it — **and `node tools/camera-check.mjs`**, which drives Chromium's own fake
  camera and microphone through the real window, a real recording, the real finalizer and the
  replay. Nothing that reads the source can say whether a browser shows the camera or plays the
  file back.

## 🧠 Chung GPT learns from every app, and says whether it is helping (v1.100.0)

`CER_STYLE_COLL` / `CER_STYLE_DOC` / `cerStyle` / `cerStyleUnsub` / `cerStyleDocRef` /
**`cerEdits`** / **`styleEditsAll`** / `styleLessonGroups` / `STYLE_NOTE_KINDS` /
`styleKnownLessons` / `styleFactNoteFor` / `styleWriteFactNote` / `styleReadLessonReply` /
**`stylePromoteLesson`** / `notesFitSplitHtml` / **`answerKeyToPage`** / `AK_PUT_*` /
`CALIB_COUNT` / `CALIB_SYS` / `calib*` / `openCalibModal` (search `THE SCIENCE PORTAL'S
CORRECTIONS`, `WHAT KIND OF CORRECTION WAS IT`, `A LESSON TAUGHT TWICE`, `Put on page` and
`THE CALIBRATION SET`), plus `#calibModal`, the `.cal*` / `.tnLearn*` CSS and the 🎯 button
on the 🧠 panel. **`polymathlc/cer`, `polymathlc/scan` and `polymathlc/tutor` carry the reader
half of this contract — ship a change to the document shapes to all four together.**

The learning machinery here was sound and stayed inside this app. The Science portal ran a
second, thinner corrections loop in a document of its own; Scan and Study Buddy read the flat
`profile` field and six frozen exemplars and nothing else. A correction made here changed the
next answer here and changed a Study Buddy hint never.

- **TWO DOCUMENTS, ONE CORPUS.** `users/{adminUid}/aiTraining/answerStyle` is still the master
  and this app is still its only writer. `users/{adminUid}/settings/answerStyle` is the Science
  portal's corrections document; this app READS it (`cerStyleDocRef`, live, released with the
  notebook and dropped on an account change) and **never writes it** — `styleForgetEdit`
  refuses a `cer:` key in words. `cerEdits` maps each record into this app's shape (`k` namespaced
  `cer:`, `src: 'cer'`, `sub` defaulting to science) and **`styleEditsAll` is what SERVES**: the
  lessons, the raw pairs, the panel and the rebuild's evidence. **What WRITES still goes through
  `styleEdits()` alone**, or the portal's records would be re-saved into this document and exist
  twice.
- **THE SUBJECT-ONLY BUCKET SITS BETWEEN THE PAIR AND THE GLOBAL ONE.** `styleProfilePick` walks
  `lvl:sub` → `any:sub` → `_global`, `styleSamplesIn('any:science')` is every science answer at
  every level, and `styleDistilAll` rebuilds the subject buckets FIRST. It is what the Science
  portal and a thin level both fall to, so it must exist before the level pairs do.
- **A CORRECTION HAS A KIND, and only a STYLE correction becomes a lesson.** The old prompt told
  the model "never about this one question's facts", so a fact the AI got wrong produced nothing
  and was thrown away — on exactly the correction the next child to meet that question needs.
  `styleReadLessonReply` reads `{kind, lesson, sameAs}`: a **fact** writes a teaching note
  (`styleFactNoteFor`: `keyFacts` = the question and the corrected answer, `sourceQuestion` for the
  card, **`guidance` EMPTY** or one beaker's fact is obeyed on every question), a **cosmetic** change
  writes nothing, and `sameAs` files a restated lesson under the EXISTING lesson's exact text, which
  is what makes counting by text mean "how many times has the teacher had to say this".
  `styleEditsFor` keeps facts and cosmetics out of the rebuild: a fact is not a habit.
- **A LESSON TAUGHT TWICE IS OFFERED AS A HOUSE RULE.** `styleLessonGroups` groups by exact text;
  the panel shows `×N` and 📌 on any group of two or more; `stylePromoteLesson` writes a quick note
  (`guidance`, `noteKind: 'guidance'`, `promotedFrom: 'style'`) by the door ✍️ Add a note uses and
  marks the edits `promoted` so the offer is made once. Guidance is the one channel that already
  reaches every kind of call in all four apps — that is why a recurring lesson goes there rather
  than staying one of eight in a style block that marking never sees.
- **THE INFERRED MARKING STANDARD NEVER MARKS.** `_styleProfileBits` used to hand
  `p.markingStandards` — worked out by the model from what the answers LOOKED like — to every
  `'mark'` prompt: a standard nobody typed deciding thirty children's marks, the very thing
  📚 auto-learn refuses to write. It stays on the profile for the panel and for answering. The
  typed notes' `markingStandards` still reach marking, and the harness pins both halves.
- **THE FIT SCORE IS SPLIT BY WHETHER THE STYLE WAS THERE.** `styleNoteGenerated(id, q, text,
  grounded)` records `g`, the bucket and the profile's date on the generation; `styleCollectEdits`
  stamps them on the score; `styleFitReport` returns `grounded` / `ungrounded` / `profiles` and
  `notesFitSplitHtml` says which. A trend over everything cannot tell a better profile from easier
  questions. A score from before the flag existed is counted as grounded, which is what it was.
- **✍️ PUT ON PAGE closes the answer key's loop.** The key was the biggest thing this app wrote
  and its rows were read and never edited, so it could never learn. `answerKeyToPage` places a row
  as an ordinary text box (`fromKey: true`, stepped down the margin so two never land together,
  measured after it is drawn) and calls `styleNoteGenerated` with the generation, so a rewrite at
  the next save is a correction and an untouched box is a score. Teacher-only, refused in the
  handler, never in practice mode (the page holds a child's attempt).
- **🎯 THE CALIBRATION SET gives a new level a voice.** Ten model-written questions for one level
  and subject, answered once by the teacher, filed through `styleAddSamples` as `src: 'calib'`
  samples with a content hash in the key and the question attached — the best kind of exemplar,
  retrievable, holdable-out and regenerable. The questions come from the model (a fixed list would
  be another copy of the syllabus to keep in step); the answers never do. `calibAsk` is named in
  the census's `UNGROUNDED_BY_DESIGN`: grounding the questions in the answers is the echo.
- Run **`node tools/notes-tests.mjs`** after touching any of it.

## 🧭 All the apps under one roof (v1.99.0)

`APP_KEY` / `POLYMATH_APPS` / `appsIsFramed` / `renderAppsMenu` / `appsMenuOpen` (search
`ALL THE APPS UNDER ONE ROOF`), the `#appsMenu` in the header and the `.appsMenu` / `.appsPanel`
CSS. **`POLYMATH_APPS` is ONE table carried by every Polymath app** (the portals split it as
`SUBJECT_APPS` + `POLYMATH_TOOLS`; Study Buddy carries it under this very name) — same keys, same
relative urls, the folder is the REPO name (Science is `cer`). Ship a change to all of them. A
link followed while this app is embedded inside the Science portal goes to `_top`, never into
the frame. The panel stops its own keystrokes, or a letter typed with the menu open fires a
one-letter tool shortcut. Every keystroke inside `#appsPanel` is stopped there for that reason.

## 🎙 Recording and helping are TWO BUTTONS (v1.98.0)

`voiceLive` / `voiceTeacher` / `voiceOn` / `voiceContextOK` / `voiceSyncBtn` /
`voiceRoleChanged` / **`answerKeyPageContext`** / `voiceTypedContext` /
`voiceContextLine` / **`voicePageBackground`** / **`voiceDelegate`** /
`voiceStart` / `voiceRelease` / `voiceStop` / `voiceToggle` (search
`Chung GPT Voice AI`), plus `#voiceAiBtn`, `#voiceBar`, the `.barStack` CSS and
`Shift+V`.

**A LESSON RECORDING IS A RECORDING.** The helper used to be a checkbox on the
recording dialog (`lessonUseLive`), which mixed its spoken replies into the
saved file through `lessonCapture.destination` — so the one artefact a class
watches could have an AI answering into the middle of it. Helping and recording
are two jobs; they are two buttons now, and either can run without the other.

- **THE GUARANTEE IS THE WIRING, NOT A FLAG.** The recording section cannot
  reach the live bridge at all — no `AnsKeyLive`, no `onRemoteStream`, no
  second `createMediaStreamSource` — and the helper plays through an ordinary
  `<audio>` element with no AudioContext anywhere near it. `recording-ui-tests`
  asserts that against the shipped text of the section, because a flag somebody
  has to remember is exactly how this came back the first time.
  What is left is physics: a speaker in the room reaches the recording's own
  microphone. The dialog and a toast on `lessonStart` say to use headphones.
- **EACH ONE OWNS ITS OWN MICROPHONE.** Sharing a stream would mean one
  feature's stop button deafening the other — ending a recording would take the
  helper down mid-answer.
- **IT FOLLOWS THE TEACHER** and deliberately survives a page or worksheet
  change: a lesson moves between papers while somebody is still talking, and a
  helper that stopped at every page turn is one nobody switches on. It ends on
  the ACCOUNT or ROLE changing (`voiceRoleChanged`, from `applyRoleUI`) — the
  microphone, the paid live session and the teacher's own AI must never carry
  across to whoever picks the iPad up next — and on `pagehide`.
- **`answerKeyPageContext` IS SHARED WITH PRACTICE MARKING**, which is why it
  is not named `voice*`. Deleting it with this section would quietly take the
  teacher's own worked answers out of every mark a student is given.
- **THE CARDS ARE RE-RENDERED WHEN THEY CHANGE** (`voicePageBackground`). A
  recording renders them once and STOPS if they change; a teacher goes on
  arranging cards while the helper listens, so the page is redrawn on a new
  card signature and the last render answers the questions in between. Only the
  CURRENT page's cards: `lessonCaptureBackgrounds` refuses a card whose page it
  was not given, and a whole worksheet per spoken question is a wait nobody
  sits through. A render that FAILS costs the cards and never the answer — the
  printed page and the teacher's own ink are still in the picture — but a
  cancelled one is re-thrown, because that question really has ended.
- **THE SERVER ALLOWS ONE LIVE SESSION PER ACCOUNT** (`reserve`, 409), so there
  is exactly one live consumer now and a second press is refused in words.
- Run **`node tools/recording-ui-tests.mjs`**, **`node --test
  tools/voice-context-tests.mjs tools/check-latency-tests.mjs
  tools/recording-live-tests.mjs`** after touching any of it.

## ⏱ Live voice has NO time limit — silence and a lease bound it instead (v1.97.0)

`IDLE_MS` / `KEEPALIVE_MS` / `SPEECH_RE` / **`speechHeard`** / `keepAlive` in
`AnsKeyLive` (search `NO FIXED SESSION LENGTH`), the `keepalive` action and
`LIMITS.leaseSeconds` in `functions/live-service.js`, `renew` / `reload` in
`functions/live-repository.js`, `closeExpired` in the sweeper, and
`LessonReplayCore.limits.duration` with `LessonAudioFinalize`'s own `MAX_MS`.

The ten-minute cap was enforced in **five** places and every one of them had to
go, or the feature only looks removed: the client's own expiry timer, the
server's `durationSeconds` lease, the sweeper that closes on `cleanupAt`, the
**lesson recording's** `LIMITS.duration` (which ends the live session with it),
and the WebM finalizer that refused a longer duration at SAVE time.

- **THE SWEEPER IS WHY THIS IS NOT A ONE-LINE DELETE.** It is what ends a paid
  call whose tab died, and with no duration it would have nothing to fire on —
  an abandoned session billing until the provider gave up. So the lease became
  a **heartbeat**: `leaseSeconds` is a grace window the browser renews inside,
  never a session length. Raise it and cleanup is slower; remove the renewal
  and "no limit" becomes a money hole nothing on any screen reports.
- **`speechHeard` IS THE ONE RESET**, called from `maybeReady` (arm it the
  moment the session is live), `transcript` (a delta carrying a letter or a
  digit) and `runDelegation` (a question in flight is use — ending a session
  mid-answer cuts off the very exchange that proves it is being used).
- **PUNCTUATION-ONLY NOISE MUST NOT COUNT.** A transcriber emits nothing at all
  through real silence, so that is the only thing that could hold a dead room
  open for ever. Filler words are speech and are deliberately not filtered: a
  teacher saying "um… yes" is talking.
- **SPEECH FROM EITHER SIDE COUNTS.** The assistant only ever speaks after
  being asked, so it is bounded, and cutting it off mid-sentence is worse.
- **THE KEEPALIVE IS BEST EFFORT AND SILENT.** One refused renewal is a blip.
  A lease that really has gone was deleted *after* its provider call was
  closed, so the WebRTC connection drops and the existing loss path reports it
  with its own wording — a second, guessed message would be the wrong one.
- **`closeExpired` re-reads before closing.** The query and the close are
  separate round trips, so a heartbeat can land between them; ending a call the
  teacher is still speaking into is the one sweeper mistake nothing on screen
  can explain. A read that FAILS closes nothing and is retried, rather than
  guessing from a stale snapshot.
- **`renew` may never RECREATE a lease.** A swept lease is gone with its paid
  call already closed; writing it back would count a dead call as open for
  ever, against the concurrency ceiling, with nothing to close it.
- **THE RECORDING CAP HAD TO GO WITH IT**, or live mode still ends at ten
  minutes and only *looks* lifted. `LIMITS.duration` is now a **parser bound**
  — what stops a stored timeline claiming an absurd clock — set far above
  anything the 64 MB audio cap (~97 minutes) or the 8 MB timeline can reach, so
  a recording stops on SIZE and says so. Raising it is backward compatible;
  lowering it rejects lessons that were saved perfectly well.
- **`LessonAudioFinalize` REPEATS the ceiling rather than reading it**, because
  its harness lifts that IIFE out of the page and runs it alone, where
  `LessonReplayCore` does not exist. A finalizer stricter than the recorder
  throws the whole lesson away at save time, so
  `tools/recording-core-tests.mjs` checks the two literals against each other.
- **`recFmtTime` grew an hours field**, reachable for the first time. Under an
  hour it is byte-for-byte the `m:ss` it always was.
- **It needs a functions deploy, not just a page upload.** The browser sends an
  action the old server rejects as `invalid_request`, and the old server hands
  back a 10-minute lease the new browser would renew into a call the sweeper
  has already closed.
- Run **`node --test tools/recording-live-tests.mjs tools/recording-core-tests.mjs
  tools/recording-audio-tests.mjs`** and **`cd functions && node --test test/*.test.js`**
  after touching any of it.

## Page insertion and compact controls (v1.96.0)

Blank pages are inserted after the current page at the user's request. Keep
page-indexed annotations, stars, both history stacks and answer-key state aligned.
A saved worksheet must
persist the changed PDF and remapped metadata, and failures must restore a usable
worksheet. Run `node tools/blank-page-tests.mjs` after changing this path.

The Day and Tools dropdowns reuse the existing toolbar menu keyboard/dismissal
behavior. `setToolsExpanded` moves the same select/lasso/highlight buttons into
the toolbar so shortcuts and favourites never point at duplicates. Keep layout
controls out of favourites and preserve per-role visibility. The three frequent
tools have distinct colour accents independent of their drawing colour. Run
`node --test tools/toolbar-tests.mjs tools/line-style-tests.mjs` after changes.

Text actions live in a compact dropdown. Grammar fixes preserve meaning and do
not apply the teaching-answer style or correct facts. Keep AI changes undoable,
guard late results against changed content and worksheet ownership, and preserve
teacher-only AI permissions. Run the text-menu tests and `node tools/notes-tests.mjs`.

## Toolbar dropdowns and exact stroke size (v1.95.0)

Keep the original tool buttons and IDs inside the Shapes, Colour, Print & PDF,
and Notes & practice dropdowns. Shortcuts, favourites and role visibility use
those same elements. Only `[data-tool]` buttons select a drawing tool: the
Shapes panel also contains dash/head controls, which must never call `setTool`.
Do not offer dropdown triggers as favourites; offer their concrete actions.

`setStrokeWidth` is shared by the slider and the exact number input. Preserve
decimal values, the 0.5–24 range, per-tool memory and one undo step per edit.
Blank/non-finite values cannot reach saved annotations. The exact input must
allow text selection despite the toolbar's no-selection styling.

Dropdowns close before an action opens its dialog, without taking focus back
afterwards. Escape restores the trigger and must not reach worksheet shortcuts.
Outside pointer events close the panel without cancelling drawing. Keep full
option labels visible on narrow screens and all teacher-only gates in place.
Run `node --test tools/toolbar-tests.mjs tools/line-style-tests.mjs` after changes.

## Check deadlines (v1.94.2)

`aiWithDeadline` bounds Live preparation and each provider attempt. Preserve
cancellation checks before fallback; a late reply must not speak or start a
new request. Short checks pass `timeoutMs` and `routeTimeoutMs` explicitly so
long teacher-generated content retains its own budgets. Gemini 11.10.0 takes
the timeout in the third argument of `getGenerativeModel`.

Maths teaching uses `tutorMethodRule`: arithmetic and the unitary method first,
units and parts only for clearly suitable questions, and one step at a time
in Live. `answerKeyPageContext` reads the current page's available key and
working without inventing missing entries. Practice marking runs at most two
independent answers at once and keeps the report in worksheet order.

Run `node --test tools/check-latency-tests.mjs tools/recording-live-tests.mjs
tools/recording-ui-tests.mjs` and `node tools/notes-tests.mjs` after changes
to these paths.

## Writing and palm rejection (v1.94.2)

Pointer admission must run before resize handles, text editing and card
buttons. The viewer's capture-phase navigation handler must honour pen
priority too: rejecting a touch only in the overlay still lets it scroll.
Keep rejected contacts blocked until lift, including when the Pencil lifts
first; the 350 ms post-pen interval covers new trailing palm contacts. Pen
down stops existing pan/pinch/momentum, and raw touch undo/redo observes the
same guard. Recheck contact size on movement because palms can start small.

`appendInkSamples` reads one page rectangle per delivered event and retains
coalesced points. `queueTempRedraw` paints once per display frame;
`flushTempRedraw` commits the final up position synchronously. Cancellation
and capture loss preserve existing samples without adding their unreliable
coordinates. Cancel pending frames and hold timers when discarding a stroke,
and use `suspendPointerInput` before changing worksheet/practice ownership.
A background refresh may detach a preview; `redrawTemp` recreates it safely.

Run `node --test tools/writing-tests.mjs` and the full browser-code checks
after changing these paths. These tests simulate event ordering and frame
work; they cannot certify hardware palm classification or measured Pencil
latency on an actual iPad.

## App
- `index.html` — **"Ans Key"**, the PDF worksheet annotator. One self-contained file (markup + CSS +
  JS), on the shared `mathgen--app` Firebase project with Google sign-in. Admin
  (`chungzhikai@gmail.com`) opens a PDF, marks it up (pen/highlight/text/shapes/arrows/keywords),
  generates AI answers and note cards, and saves it to `pdfAnnotator/{id}` (+ the PDF in Storage
  under `pdf-annotator/`). Students sign in, pick a level and subject once (`studentProfiles/{uid}`),
  and see the worksheets tagged for them; share links open one worksheet without an account.
  `README.md` is the feature log, newest version first — add a section there for anything
  user-visible.
- Roles: `isAdmin()` (the one admin email), `isStudent()` (anyone else, plus a share-link visitor
  and the teacher's device handed over with "Practise as"), `isSharedVisitor()`. `applyRoleUI()` is
  the single place that decides what each role sees — put new teacher-only UI through it.
- `pdfAnnotator` is shared with the older annotator in `polymathlc/cer` (`pdf-annotator.html`), so
  keep field names compatible: `wsSlot` is this app's 0–2 lesson session, `slot` is that app's
  free-form class string. `hidden` is this app's own field — the **Hidden** category
  (v1.70.0), checked in `canSeeDoc()` before the level and subject are, so a hidden worksheet
  reaches no student list anywhere here; a share link still opens it, and the `cer` app knows
  nothing about the field, so a worksheet hidden here is still listed there.
- Annotations bigger than `ANN_INLINE_LIMIT` do not fit in a Firestore document (~1 MB), so they
  go to Storage as `pdf-annotator/{id}.annotations.json` with `annotationsPath` +
  `annotationsStamp` on the doc and `annotations: ''` (see `writeAnnotations` /
  `readAnnotationJson`). Worksheets that fit are still written inline, unchanged. The `cer` app
  knows nothing about the pointer, so it reads such a worksheet as having no annotations — it
  could never have saved one that big either. Read annotations through `readAnnotationJson(d)`
  and write them through `writeAnnotations()`; never write the `annotations` field directly.

## Teaching notes & AI style training (`#notesBtn` / `#notesModal`, all `notes*` / `style*` code)
- **Every AI feature in this app is grounded through ONE function, `aiGrounding(kind)`** — the ✨
  Answer box, the Answer key, AI note cards, Ask AI and practice marking each append it to their
  system prompt. Adding an AI feature means calling it too; grounding one call site and not another
  is how the AI ends up answering in the teacher's voice on one button and not the next. `kind` is
  `'answer'` (writing an answer), `'mark'` (marking a student) or `'teach'` (explaining / a card):
  marking gets the marking standards and never the exemplar answers, everything else gets the key
  facts and the exemplars. **The authority order is stated in the digest and never changes**: what
  the worksheet itself prints wins, then the notes, then ordinary syllabus knowledge — and when
  marking, the teacher's model answer on the page beats all of it.
- **`guidance` is the hand-typed note (`#quickNoteBtn` / `#quickNoteModal`, all `quickNote*` code)
  and it is the ONLY field that reaches every `kind`, marking included** — it goes in verbatim
  through `guidanceBlock()`, ahead of `notesBlock`/`styleBlock`, and the authority order names it
  right after the worksheet. Nothing is sent to the AI when one is saved: it is a note with empty
  `subjects`/`levels` (so it applies everywhere) and empty `keywords`/`keyFacts`/`markingStandards`,
  written straight to Firestore. `guidance` is this app's own field — the `cer` app shares the
  collection and ignores it, which is why the shared fields are still written, empty.
- **The notes live at `users/{adminUid}/teachingNotes/{id}`, which is the SAME collection the
  Science Learning Portal (`polymathlc/cer`, `app.js`), the **Scan app** (`polymathlc/scan`,
  `index.html`) and the **Study Buddy** (`polymathlc/tutor`, `index.html`) write** — one notebook
  grounding FOUR apps.
  Keep the fields compatible: `topics` is reserved for that app's syllabus list and this app writes
  it **empty**, so a note uploaded here reads as a general note there instead of one tagged with
  topics it has never heard of. This app's own wording goes in `noteTopics` / `subjects` / `levels`.
  **`guidance` is read by all four** since cer v1.309.0, scan v1.0.0 and tutor v1.0.0; it was this app's own
  field, and for a while the Portal simply ignored it — a house rule typed here that was obeyed on
  one screen and not the next. The Scan app is a straight port of this whole section
  (`aiGrounding`, the digests, the quick note): a fix to either belongs in both.
- **A student's device reads the notes too** (marking and Ask AI run there), and learns whose notes
  to read from the `ownerUid` on the first worksheet it opens (`notesNoteOwner`, remembered in
  `localStorage`). A read that is denied is not an error worth showing — the AI simply carries on
  ungrounded, exactly as it did before the feature existed. Only the admin ever writes.
- **A rule can be typed on an ANSWER CARD in the Scan app, and it lands here** (scan v1.5.0, this
  app v1.71.0). When a scanned answer is not good enough the teacher corrects it there and says what
  should have happened; that is written as an ordinary note in this collection — `guidance` for the
  rule, `keyFacts` for the corrected answer with its question above it, and `sourceQuestion` for the
  question it was written against. **`sourceQuestion` is for the READER, never for a prompt**: it is
  shown on the card here ("Written against") so a rule still makes sense once the paper is gone, and
  putting the whole question into `guidance` would drown the rule in a paragraph repeated on every
  question. `noteSourceLabel` is why the card names the right app: it used to file everything that
  was not this app's under the Learning Portal, so every rule typed on a phone over a worksheet was
  attributed to the wrong app. **It falls through to the Portal for a `source` it does not know, so
  a fifth app writing notes means a line HERE too** — `tutor` was added in v1.79.1 for exactly that
  reason. All four repos carry the matching function; ship a change to the word in all of them.
- **The Scan app and the Study Buddy READ the style profile and never write to it.** Nothing
  photographed in one and nothing a child writes in the other is an answer the teacher wrote, so
  there is nothing honest for either to learn from — the corpus is grown HERE, and every answer and
  every hint those apps write sharpens with it. Do not add a harvest path there without deciding
  first whose answers those are.
- **The style corpus is `users/{adminUid}/aiTraining/answerStyle`** — the answers the teacher has
  already written on their own worksheets, and the profile distilled from them. Three ways in:
  `styleHarvestOnSave()` takes the typed answers on every save for free, `styleLearnOpenWorksheet()`
  reads the open worksheet page by page with the vision model so **handwriting** counts, and
  `styleLearnAllWorksheets()` sweeps every saved worksheet (typed answers only, so no AI cost).
  Samples are keyed (`docId:annId`) so nothing is learned twice, trimmed, and capped at
  `STYLE_SAMPLE_MAX` — it is ONE Firestore document, which dies at ~1 MB.
- **The samples never reach a prompt; only the profile does.** `styleDistil()` turns the corpus into
  a few hundred characters plus up to `STYLE_EX_MAX` real answers, and re-runs itself in the
  background once `STYLE_DISTIL_EVERY` new answers have piled up — that is the "gets better over
  time" part, and it must stay automatic.
- **Students never see any of this**: the button, the window and every write are behind `isAdmin()`
  and off for `actingStudent` / share-link visitors (`applyNotesVisibility`, called from
  `applyRoleUI`).
- **`.modalCard.wide` is the reward register's class and its body is deliberately
  `overflow: hidden`.** These two windows scroll as a whole, so they use `.modalCard.tnWide`, which
  sets the width and nothing else. Reusing `.wide` clips the notes list with no way to scroll it.

## 🧠 No note left unread, and the profile that had stopped learning (v1.73.0)

`notesFairShare` / `notesJoinField` / `notesDedupe` / `notesTrimTo` /
`notesLedger` / `notesLedgerFor` / `notesLedgerCounts` (search `THESE ARE POTS`),
plus the ⚠️ fit warning at the top of the notes window and the **Trimmed** /
**Not sent to the AI** row on a note's card. **`polymathlc/cer` carries the same
block — ship a change to both together.**

*"Some of them don't seem to permanently learn my info inputs."* Three separate
silent faults, and none of them threw.

- **The budgets were a `.slice()` over the JOINED notes.** `NOTES_GUIDE_CHARS`
  was 1,600 characters of every standing instruction run together, so with two
  hand-typed rules of that length the first lost most of itself and **the second
  reached no prompt at all** — while sitting in this very window looking obeyed.
  They are POTS now: `notesFairShare` water-fills, so a SHORT note is never
  trimmed at all and a long one is TRIMMED rather than the next note vanishing.
  **The budget yields to the notes**, growing to `n × minEach` when there are
  more notes than it can floor; `NOTES_HARD_CHARS` is the only ceiling a note
  can be lost to, and a loss is named rather than silent. Read them as budgets
  to divide, never as a length to cut to — the `.slice()` IS the bug.
- **`notesLedger` makes what is left out visible.** Rebuilt on every
  `aiGrounding` call, and `renderNotesBody` builds the fullest digest once on
  open so the window says what really happens rather than what happened after
  some other screen made a call.
- **THE NOTEBOOK IS LIVE.** It was a one-shot `.get()` at sign-in — and this
  collection is written by THREE apps, so a rule typed in the Science portal
  mid-lesson reached the app it was typed in and NO other, and the same question
  was answered against two different notebooks depending on which tab it was
  answered in. `loadTeachingNotes` attaches `onSnapshot` on the notes AND on the
  style profile. Three rules hold it: the listeners come DOWN on every account
  change (`stopTeachingNotes`, from the auth hook) or one account's notes go on
  grounding the next person to sign in on the device; the first snapshot
  RELEASES whoever is waiting on `notesLoading`, or the window says "Loading…"
  for the rest of the session; and `notesLiveRepaint` yields to whatever is
  being typed, because `renderNotesBody` rebuilds the window and would empty the
  upload comment box mid-sentence.
- **The style profile had FROZEN, permanently.** The refresh trigger compared
  `samples.length` against the count at the last distil — and `samples` is
  capped at `STYLE_SAMPLE_MAX` (400), so the moment the corpus filled up that
  difference was 0 for ever and the profile never rebuilt again. `st.learned` is
  a **monotonic** counter that only ever increments, checked against
  `st.profileLearned`; both are seeded from the sample count so an existing
  corpus is not read as new.
- **An empty distil can no longer overwrite a good profile.** A reply that came
  back with nothing usable used to replace the profile the teacher's own answers
  were distilled into — grounding every prompt in the app on nothing, silently,
  until the next refresh. It throws instead and the old profile stands.
- **✒️ Improve and the note-picture SVG fallback are grounded now.** `aiRequest`
  is transport: its system prompt arrives already grounded from the button that
  called it, which is why the census cannot see ✨ Answer or ✒️ Improve at all —
  so the harness checks **every `aiRequest(` call site passes `aiGrounding(`**
  directly. Without that, either button could stop grounding without a single
  check moving.
- Run **`node tools/notes-tests.mjs`** after touching any of it.


## 🧠 The style profile — learning from the EDITS, and per context (v1.83.0)

`styleSampleKey` / `styleSlotOf` / `styleUpsert` / `styleDropSlot` /
`stylePruneDoc` / `styleWorthLearning` / `styleNoteGenerated` / `styleGen` /
`styleCollectEdits` / `_styleEditRatio` / `_styleWords` / `styleFitReport` /
`styleEditRules` / `styleEditsFor` / `styleBucketKey` / `styleProfilePick` /
`styleExemplarsFor` / `_styleProfileBits` / `styleProposeProfile` /
`styleGenUnder` / `styleRefineProfile` / `styleCleanProfile` / `styleGapOf` /
`styleDistil` / `styleDistilAll` / `styleDistilDue` / `notesFitHtml` /
`notesBucketsHtml` (search `THE STYLE CORPUS` and `LEARNING FROM THE
TEACHER'S OWN EDITS`).

*"The auto-learning is not learning my answering style."* It was not, and there
were two outright bugs and four design faults behind it. Every one of them is
silent: the app saves, the profile rebuilds, the panel fills in, and the answers
quietly go on sounding like nobody.

### 🐛 A REVISED ANSWER WAS NEVER LEARNED — the bug

A sample's key was `docId:annId`, and `styleAddSamples` **skipped a key it
already had**. So the first version of an answer was learned and every revision
after it was thrown away for ever. A teacher's revisions are exactly where their
style is asserted, so the corpus was keeping the weakest version of every answer
they had ever written.

- **A KEY IS NOW IDENTITY ⊕ CONTENT, and `styleUpsert` SUPERSEDES rather than
  skipping.** The identity half is the SLOT: a new wording of the same box is a
  new key in the same slot, which replaces the old one instead of being dropped
  or sitting beside it. Byte-for-byte the same still costs nothing.
- **THE SAME FAULT WAS IN THE EDIT CORPUS, by the other door.** An edit was
  keyed on what the MODEL wrote, so a teacher who edited, saved, and edited
  again had the halfway version kept for ever. The slot is the generation; the
  key is the generation ⊕ what was kept.
- **A LEGACY CORPUS IS RE-KEYED ONCE** (`styleEnsure`'s `keyed` flag), from the
  text it already holds — or every old sample would get a second copy filed
  beside it on the next save.
- **A deleted text box is swept** (`stylePruneDoc`). It stayed in the corpus for
  ever. Only `src: 'typed'` samples are swept: a sample read off the page is
  keyed by page and position, not by an annotation, and would be pruned every
  single time.

### 🐛 EVERY TEXT BOX WAS AN "ANSWER"

`styleWorthLearning` rejected almost nothing, so headings, labels, "see over", a
mark and a note to a student were all filed as *how this teacher answers* — and
the model then described them as habits. It now needs `STYLE_MIN_WORDS` and
refuses `STYLE_LABEL_RE`. **A one-word answer is excluded and that is not a
judgement on it**: length, phrasing and structure are what a style is made of,
and one word carries none of them.

### THE EDITS ARE THE SHARPEST SIGNAL, AND WERE THROWN AWAY

When ✨ Answer writes into a box the app knows the question AND exactly what the
model produced. What the teacher leaves in that box at save time is what they
actually accept, and the difference is a direct statement of what the AI gets
wrong about them. This is what the research on learning from user edits
(PRELUDE/CIPHER, NeurIPS 2024) turns into a preference description, and what a
corpus of finished answers alone can never say.

- **The pending generation lives in `styleGen`, a plain map keyed by annotation
  id — NEVER on the annotation.** `annotations` is saved into a collection the
  `cer` app shares, and an unsaved page reloaded is an edit nobody could
  attribute anyway.
- **`styleHarvestOnSave` is the ONE hook.** Every editing path funnels through
  the save, so hooking the save covers a path added later; hooking
  `commitActiveTextEdit` would not.
- **AN ANSWER ACCEPTED UNCHANGED IS A SIGNAL TOO.** Every generation is SCORED,
  edited or not — that is what makes the fit metric honest. Only a real rewrite
  becomes an edit the distil reads.
- **`_styleEditRatio` is word-level, and punctuation at a word's edge is not a
  rewrite.** Dropping the full stop off a seven-word answer is one word in seven
  — 14%, well over `STYLE_EDIT_TRIVIAL` — so without `_styleWords` a teacher
  tidying punctuation is recorded as having rewritten the answer, and the distil
  is handed a "correction" with no lesson in it.
- **AN EDIT UNDONE IS WITHDRAWN** (`styleDropSlot`). Edited back to what the app
  wrote, the correction recorded a moment ago is no longer one, and leaving it
  would teach a lesson the teacher has just taken back.
- **The edits reach the prompt as RULES, never raw.** A hundred before/after
  pairs would not fit, and a rule is what the next answer can obey — so the
  distil turns them into `profile.fixes` and `styleEditRules` serves those.
  **Marking never sees them: they are answers.**

### 💾 THE HARVEST RUNS ON THE AUTO-SAVE (v1.84.0)

`styleHarvestAllowed` / `styleHarvestOnSave`'s return value / `styleSavedLabel`
/ `styleSavedTitle` / `styleAnnounceSaved`, the call in **`autoSave`**, and the
`hasQuestion` argument to `styleWorthLearning`.

*"I don't see them saving any more."* The harvest hung off **`performSave`
alone** — the manual Save button, which opens a dialog asking for the level,
the subject and the name. That is pressed ONCE when a worksheet is created;
`autoSave` does every save after it, every four seconds. So every answer typed
after the first save, and every correction made to an answer this app wrote,
was **never learned at all** — and nothing on any screen said so.

- **BOTH SAVE PATHS HARVEST, AND BOTH ANNOUNCE.** `tools/notes-tests.mjs` reads
  `index.html` and fails if either stops — that census is the whole guard
  against this happening again, because it is invisible from every screen.
- **THE HARVEST RUNS AFTER `writeAnnotations` RESOLVES**, never before: what is
  learned has to be what really got saved. The census pins the order too.
- **`styleHarvestAllowed` IS THE ONE GATE**, and it says what `autoLearnAllowed`
  says: in PRACTICE MODE `annotations` holds a CHILD'S attempt, and learning a
  student's answer as the teacher's own is the worst thing this loop could do.
  `canAutoSave` already refuses practice mode; the manual Save button does not,
  so the gate belongs on the harvest rather than at the call sites.
- **A COMPARISON ALREADY MADE COSTS NOTHING TO MAKE AGAIN** (`gen.seen`).
  Auto-save fires every four seconds, the distance is a word-level Levenshtein
  and a session can hold twenty generations — without the short-circuit the app
  grinds through all of them on every tick, on a school iPad, for answers
  nobody has touched.
- **THE BUTTON SAYS WHAT WENT UP WITH THE WORKSHEET.** A costly, invisible
  thing happening by itself is a thing nobody trusts — and the teacher had no
  way to tell learning from silence short of opening the 🧠 panel and comparing
  counters. `✓ Saved · 🧠 2 answers + 1 correction learned`, with the detail in
  the tooltip.
- **IT IS ANNOUNCED ONLY WHEN FIRESTORE REALLY TOOK IT.** `styleSave` resolves
  **false** rather than throwing on a refused write — nothing in the app should
  stop because the corpus could not be written, and the button must not claim
  an upload that never happened. It is also not announced while `dirty`, or
  onto a button no longer showing Saved: the teacher may have typed again while
  the write was in flight, and "notes uploaded" over a worksheet with unsaved
  changes is the button telling two stories at once. `setDirty` puts the
  tooltip back with the label.
- **A SHORT ANSWER IS STILL AN ANSWER when the app knows the question.**
  `STYLE_MIN_WORDS` is a guess about a BARE text box and nothing more, and on a
  maths worksheet it is the wrong guess: "24 g" and "$140.20" are the answer,
  and *"this teacher answers with the bare number and no sentence"* is real
  style information the floor was throwing away. When the box carries `aiQ`, or
  the model read the pair off the page, there is nothing left to guess about —
  so `styleWorthLearning(text, hasQuestion)` takes the second argument and all
  three filers pass it. The census fails on a filer that asks without it.


### ⚡ A CORRECTION IS OBEYED ON THE VERY NEXT ANSWER (v1.85.0)

`STYLE_PAIRS_MAX` / `STYLE_DISTIL_EDITS` / **`styleRecentEdits`** /
`_styleProfileBits`'s `pairs` argument / `styleDistilDue` / `st.editsLearned`
/ `st.profileEdits` / `notesLiveNowHtml`.

*"It still did not immediately learn."* Correct, and the reason is the one
thing v1.83.0 got wrong about its own design: the corrections were **stored**
immediately and **used** only after a rebuild.

- **`styleEditRules` reads `profile.fixes` — distilled.** So a correction only
  reached a prompt once `styleDistil` had run, and `styleDistil` waited for
  **25 new answers**. The teacher rewrote an answer, pressed ✨ Answer again,
  and watched the app make the identical mistake — while the panel reported the
  correction as learned. It *was* learned. It was not being USED.
- **`styleRecentEdits` puts the raw before/after pairs straight into the
  prompt**, retrieved for the question in hand, capped at `STYLE_PAIRS_MAX`.
  That is what learning from user edits does at GENERATION time; the distilled
  rules are the long-term memory on top of it, never a substitute for it. Both
  are served, and the raw pairs go LAST so they sit nearest the question.
- **`styleBlock` MUST NOT BAIL OUT ON A MISSING PROFILE.** The exemplars and
  the corrections come out of the CORPUS and are current the moment the teacher
  saves; only the description waits. `if (!p) return ''` meant a teacher who
  had just started — or just pressed Forget — had their first correction reach
  nothing at all. `_styleProfileBits` now skips only the profile-derived bits
  when `p` is null.
- **MARKING STILL SEES NONE OF IT.** A correction is an answer.
- **A first profile no longer waits for 25.** With nothing built yet
  `styleDistilDue` fires at `STYLE_DISTIL_MIN`, or the app answers in nobody's
  voice for a fortnight of marking and looks broken.
- **A correction earns a rebuild far sooner than an ordinary answer**
  (`STYLE_DISTIL_EDITS`, 3). It is the teacher saying the app got something
  wrong.
- **`editsLearned` is MONOTONIC**, exactly like `learned` and for the same
  reason: `edits` is capped and supersedes in place, so its LENGTH goes down
  and would read as nothing new. `profileEdits` is seeded from it on upgrade so
  corrections already distilled are not counted as fresh.
- **The panel tells LIVE apart from WAITING** (`notesLiveNowHtml`). "3
  corrections learned" followed by the app repeating a mistake is how a feature
  that IS working gets reported as broken; the panel now says which part is in
  force now and what the rest is waiting for.


### 💡 THE LESSON IN EACH CORRECTION (v1.87.0)

`STYLE_NOTE_SYS` / `STYLE_NOTE_CHARS` / `STYLE_LESSONS_MAX` / `STYLE_NOTE_PAR` /
`styleLessons` / **`styleWriteNotes`** / `notesLessonsHtml` / `styleForgetEdit`,
the `lessons` argument to `_styleProfileBits`, and the `styleWriteNotes()` call
in `styleHarvestOnSave`'s `done` chain.

The corpus already held the before and the after. What it never held was WHY —
so every prompt had to re-derive the lesson from the pair, and the lesson never
outlived the three most recent corrections a prompt has room for. `fixes` say
what to DO and wait for a rebuild; the raw pairs take effect at once and say
only WHAT changed. The lesson is both: written once, the moment the correction
is made.

- **ONE CALL PER CORRECTION, never a batch.** A batch is cheaper and brings the
  one failure this can produce silently: a lesson attributed to the wrong
  correction reads perfectly and teaches the app something the teacher never
  said. Corrections are rare, so the attribution is free.
- **A COSMETIC CHANGE HAS NO LESSON, and is asked about ONCE.** The prompt says
  in as many words to return an empty string for punctuation, a synonym or
  tidier grammar; `noteTried` is set BEFORE the call, so a correction the model
  had nothing to say about is not re-asked on every save for the rest of the
  account's life.
- **IT YIELDS TO THE TEACHER AND NEVER BLOCKS THEM.** It waits on `aiBusy` and
  deliberately does not set it, so a background call can never answer
  ✨ Answer with "the AI is busy" — the rule 📚 auto-learn already follows.
  `styleHarvestAllowed` is the same ONE gate: in PRACTICE MODE the annotations
  hold a CHILD'S attempt.
- **BUCKET FIRST, AND NEWEST FIRST INSIDE EACH.** `mine.concat(rest).reverse()`
  reverses the two GROUPS as well, which quietly serves another level's lessons
  ahead of this one's — each list is reversed on its own. The same lesson twice
  is one lesson: a duplicate eats the pot twice and reads to the model as
  emphasis nobody wrote.
- **The lesson goes BEFORE the raw pairs and after `fixes`**, so the prompt
  reads distilled → learned → rawest, with the corrections themselves nearest
  the question. Marking sees none of it: they are answers.
- **`styleGenUnder` is passed the lessons too.** The description being TESTED
  when a rebuild is verified has to be the text the app really ships, or the
  check is of something else.
- **The panel shows every lesson beside the edit it came from**, and ✕ drops
  BOTH — the pair alone would teach the same thing again on the very next
  answer.
- `polymathlc/cer` carries the same loop over its own question blocks; ship a
  change to both.

### ONE PROFILE PER CONTEXT

P3 Maths and Sec 1 Science were averaged into one paragraph, which by
construction sounds like nobody — and `styleBlock` never looked at what
worksheet was open. Each `(level × subject)` bucket now has its own profile.

- **`styleProfilePick` is the ONE place the choice is made**, so the prompt, the
  panel and the rebuild can never disagree about which profile is in force.
- **A bucket under `STYLE_BUCKET_MIN` falls back to `_global` and SAYS SO.** A
  thin bucket teaches the model noise, and a teacher who cannot see that their
  Sec 1 Science has four answers in it just hears "it sounds generic".
- **`profile` is still written as a mirror of `_global`**, so a build rolled back
  to before the buckets existed finds a profile where it expects one.

### THE EXEMPLARS ARE RETRIEVED FOR THE QUESTION

Six frozen exemplars went to every call. `styleExemplarsFor` picks the closest by
token overlap, within the bucket first. `aiGrounding(kind, opts)` takes
`opts.q` — **omitting it is the old behaviour byte for byte**, so every existing
call site is unaffected. `STYLE_EX_MAX` stays 6 because style imitation plateaus
at four or five demonstrations; past that they cost tokens and teach nothing.

### PROPOSE → REFINE → VERIFY

A single "describe how this teacher writes" call produces a generic description
— which is the failure this was all reported for, and precisely what PROSE
(ICML 2025) exists to fix. The draft is now generated under, measured against
answers the distil never saw, and rewritten to close the gap.

- **A REBUILD CAN ONLY EVER IMPROVE THE PROFILE.** The new draft is scored
  against the one already in force on the held-out answers, and when it is not
  closer the old one STANDS and the panel says so. The old code replaced the
  profile with whatever came back.
- **The held-out samples must carry a QUESTION** — an answer with no question
  cannot be regenerated, so it cannot be used to check a description. With too
  few it degrades to the plain proposal rather than refusing, which is the
  ordinary case on a corpus of typed answers.
- **`_styleProfileBits` is the ONE renderer**, shared by the grounding block and
  the verification generator: the description being TESTED has to be the text
  the app really ships, or the check is of something else.
- **`styleCleanProfile` is the ONE door into the store**, so a reply of the
  wrong shape can never be written, and an empty one never replaces a real
  profile.
- Cost is ~6 model calls per rebuild, and `styleDistilDue` fires on 25 new
  answers **or** a fortnight of silence with something new — a teacher who works
  in bursts should not have a profile that never refreshes between them.

### AND THE PANEL SAYS WHETHER IT IS WORKING

`styleFitReport` / `notesFitHtml`: the mean edit distance over the last
`STYLE_FIT_WINDOW` generations, against the window before it. The panel could
say what the profile SAID and nothing about whether it DID anything, so
"it isn't learning my style" was unfalsifiable from inside the app.

- Run **`node tools/notes-tests.mjs`** after touching any of it.

## 📚 Learning as you go — the notebook writes itself (v1.82.0)

`AUTO_*` / `autoLearn*` (search `LEARNING AS YOU GO`), the `autoLearnWatch()` call inside the
viewer's scroll rAF, `autoLearnFlushCurrent()` / `autoLearnReset(false)` at the top of `loadPdf`,
`autoLearnReset(true)` in `stopTeachingNotes`, and the 📚 panel in `renderNotesBody`.

Write on a page, move on from it, and that page is photographed as it stands, read by the model,
and folded into the notebook — so the notes grow out of the work the teacher is doing anyway
instead of waiting for somebody to remember to upload something. The same picture also feeds the
style corpus, in the same call, because it is the same picture.

- **IT WRITES WHAT THE PAGE TEACHES AND NEVER HOW TO MARK.** An auto note carries `keywords` and
  `keyFacts` and nothing else — **never `guidance`**, which is the teacher's own house rules and
  reaches every prompt in the app *including marking*, and **never `markingStandards`**, which is
  the one extracted field that reaches a MARK. A standard nobody typed, written by a machine off a
  page nobody checked, deciding how thirty children are marked, is exactly the silent authority
  this app refuses everywhere else. `AUTO_READ_SYS` forbids it to the model as well, so it cannot
  arrive dressed as a "key fact"; the teacher can still put one there by hand with ✎ Edit, and
  then it is theirs.
- **ONE NOTE PER WORKSHEET, MERGED — never one per page.** `notesFairShare` gives every note a
  guaranteed floor out of a bounded pot, so a note per page would be forty notes crowding the
  teacher's own standing instructions out of every prompt in the app. And the merge must DEDUPE:
  ten pages of one paper repeat the same fact, and ten copies of it read to the model as emphasis
  nobody wrote.
- **A PAGE IS READ ONCE, and the signature lives ON THE NOTE.** Kept in memory it would spend a
  whole worksheet of AI calls every time the worksheet was opened. `autoLearnSig` hashes the text
  **in full, not by its length**: a teacher correcting "gains heat" to "loses heat" changes nothing
  a length check can see, and that page would never be read again. **A page that taught nothing is
  still recorded as read**, or a cover sheet is paid for on every visit.
- **IT IS THE TEACHER'S OWN WORK OR IT IS NOTHING.** `autoLearnAllowed()` is the ONE gate — admin,
  not `actingStudent`, not a shared visitor, not `practiceMode`. In practice mode `annotations`
  holds a CHILD'S attempt and the teacher's answers are parked in `teacherAnswers`; learning a
  child's wrong answer as the teacher's own is the worst thing this loop could do, and nothing on
  any screen would say it had happened.
- **`autoLearnReset(dropQueue)` wants OPPOSITE things of the queue on its two callers, and that
  argument is the whole reason it exists.** A job is self-contained (its own page object, ink,
  worksheet and meta), so the page flushed as a worksheet is CLOSED has to survive the worksheet
  changing — reset it there and the flush is a no-op and the last page anybody worked on is never
  learned. An ACCOUNT change is the other way round and must drop it: a job captured under one
  account would file that page in whoever signs in next on the device.
- **It yields to the teacher and never blocks them.** It waits for `aiBusy` / `notesBusy` and
  deliberately does not set them, so a background read never answers ✨ Answer with "the AI is
  busy". **ONE retry timer** (`autoWaitTimer`): every queued page kicks the pump, so a timer each
  compounds into a dozen re-arming each other.
- **A costly automatic thing must never be invisible.** It is toasted once per worksheet and never
  again, the 📚 panel counts what it has done, `AUTO_SESSION_MAX` caps one sitting and says so, and
  a note that has filled up says **"This note is full"** on its own card rather than quietly
  dropping every page after it. The switch is per device (`localStorage`), default ON.
- **An unsaved worksheet has no document to file a note against.** The job WAITS (auto-save is
  almost certainly about to give it one) rather than being dropped, and is discarded only once its
  epoch says that worksheet has gone.
- `autoLearnRunJob` is **ungrounded by design** and named in the census's `UNGROUNDED_BY_DESIGN`
  for `notesHandleFiles`'s reason: this is what WRITES the notes, and telling it what the teacher
  already teaches is how it comes back agreeing with itself and the notebook fills with its own
  echo.
- Run **`node tools/notes-tests.mjs`** after touching any of it.


## 👤 Every student has a level, and P3 is Science only (v1.80.0, P6 added v1.81.0)

`STUDENT_LEVELS` / `STUDENT_SUBJECTS` / `levelSubjects` / `subjectOkForLevel` /
`profileSubject` / `profileComplete` / `fillStudentSubjects` /
`renderProfileLevelChips` / `renderProfileSubjectChips` (search `THE LEVELS AND
WHAT EACH ONE MAY TAKE`), and `canSeeDoc` on the read side.

The centre takes **P3 to P6**, and **P3 is SCIENCE ONLY** — there is no P3
maths class here. Every other level takes Maths, Science or both, so **P3 is
the only special case in `levelSubjects`** — adding P6 in v1.81.0 was one entry
in `STUDENT_LEVELS` and nothing else, which is what that one door is for.

- **A P3 pupil tagged "Mathematics" is a pupil whose worksheet list is empty
  for ever, with nothing on any screen saying why.** `canSeeDoc` simply never
  matches, and an empty list looks exactly like a teacher who has not uploaded
  anything yet. That is the whole reason this rule is worth a section.
- **`levelSubjects` is the ONE place it lives, because a level/subject pair is
  chosen in FIVE places**: the student's own chips, their save, the admin's
  "add a student without Google" form, the admin's per-student row, and
  `canSeeDoc`. A rule enforced in four of them is not a rule — and the one that
  gets missed is always the teacher's dropdown, because that is the one used to
  FIX a profile that went in wrong.
- **Both chip rows are BUILT, never hand-written.** At P3 the subject row holds
  one chip, so there is nothing to choose wrongly. A row typed into the markup
  is a copy of the rule that cannot be kept in step.
- **A subject the new level does not offer is DROPPED from the pick**, and the
  save re-checks the pair anyway: the pick survives a level change, so
  switching from P5 Mathematics to P3 would otherwise save Mathematics on the
  next tap.
- **The chips are wired by DELEGATION.** Both rows are rebuilt whenever the
  level changes, so a listener bound to a chip is a chip that does nothing once
  it has been replaced.
- **Moving a student to P3 on the admin row saves their SUBJECT too.** Saving
  the level alone leaves the exact pair that matches nothing ever again.
- **`profileSubject` is how a stored profile is READ.** A P3 profile saved as
  `both` MEANS Science; reading it raw is what hands a P3 pupil the maths
  worksheets the centre does not teach them. It can only ever NARROW what a
  student sees, which is the safe direction for a rule about who sees what.
- **A level outside the range keeps every subject and stays visible.** A Sec 1
  profile from before the range was set still shows its own level on the chips
  and in the admin row rather than reading as wiped — and being SAVED as P3 the
  next time the teacher touches anything on that row. `STUDENT_LEVELS` is the
  roster's range; `LEVELS` is still every level a WORKSHEET may be tagged with,
  and the two are deliberately different.
- **Every gate asks `profileComplete`, never "is there a row".** A profile
  saved without a level matches nothing, so the student is asked again rather
  than left looking at an empty app.
- **`studentProfiles` is shared with the Study Buddy** (`polymathlc/tutor`),
  which carries the identical rule over the identical collection and writes
  with `{ merge: true }` so the class days and slot kept here survive. **Ship a
  change to the rule in both.**
- Run **`node tools/profile-tests.mjs`** after touching any of it.

## Reward system — ADMIN ONLY (`#rewardBtn` / `#rewardModal`, all `rw*` code)
- The Reward window hands marks to one class mid-lesson. It writes **only** into the reward
  system's collections in the separate `polymathlc/rewards` repo (`rewards/index.html`, same
  Firebase project): `students.marks`, an `awards` row with `source: "annotator"` (so it shows in
  the student's history there and can be undone there), and `rwDamageBosses()` on the active
  `bosses` — the same shape a test-paper upload uses in the rewards app. **Keep the award shape in
  step with the rewards app's `awardDoc()`, and ship changes to both repos together.**
- A "class" here is one of the reward system's free-form slot strings ("P5 Science — Wednesday
  5pm–6.45pm"), parsed best-effort by `rwClassDayIndex`/`rwClassStartMinutes` only for sorting and
  guessing. That is NOT this app's `wsSlot` (the 0–2 session of the day) — `rwGuessClass()` uses the
  worksheet's day and level first, then `slotsForDay()` hours to break a tie.
- The class marks were last given for is pinned on the worksheet as `rewardClass`, so the window
  reopens on the right register next lesson.
- The window also edits the roster: add a `students` doc for a new name in this class, drop a class
  from a student's `slots`, or delete the `students` doc outright. A student taken out of a class
  keeps their record, marks and history; only *Delete entirely* removes the doc.
- **A new name's LEVEL is what the student chooses first** (v1.167.1, `rwNormLevel` / `rwClassLevel` /
  `rwSuggestedLevel`). In the rewards app a student links their account by level → class → name, so a
  name added here with the wrong level for its class, or none, was invisible to them. The level box is
  prefilled with the **class's own majority level** (the worksheet's level only when nobody in the class
  has one — a P5 worksheet taught to a P6 class used to file the pupil as P5), a name cannot be added
  without a level (the rewards app's own Add form refuses it too), and the level is normalised (`p5` /
  `Primary 5` → `P5`). A row with no level says *no level*. The rewards app (v1.3.2) now also finds a name
  by its class whatever its level, so records already written are reachable. `rwNormLevel` is the rewards
  app's `normLevel`; `tools/reward-roster-tests.mjs` compares them when that repo is checked out beside
  this one. Run `node --test tools/reward-roster-tests.mjs` after touching any of it.
- **Students never see any of this** — the button, the window and every award call are behind
  `isAdmin()` and off for `actingStudent` / share-link visitors. Do not add a student-facing earning
  path here; students earn in the rewards app.
- This feature lives HERE, not in `polymathlc/cer` — it was moved out of that repo's
  `pdf-annotator.html` deliberately. Do not add it back there.

## Mindmap window (`#mmBtn` / `#mmModal`, all `mm*` code + the `mmBoard` object)
- **The board is this app's port of the Mindmap app's canvas (`polymathlc/mindmap`, `js/app.js`),
  and the two must stay in step.** The element shape (`type` / `x` / `y` / `width` / `height` /
  `fill` / `stroke` / `strokeW` / `text` / `fontSize` / `fontFamily`) and the connection shape
  (`from` / `to` / `controlPoints`) are that app's, so a board built here reads the same way there.
  Four things this port added and that app now carries too: a **text colour** (`textColor`), a
  **link** on any box or picture (`link`), pictures kept **in proportion** on resize, and
  **pointer** events instead of mouse events. Ship engine changes to both repos together.
- **The state object is `mmBoard`, never `mm` — `mm(v)` is the millimetres-to-points helper the
  whole PDF answer-key and flattened export is built on.** A global `var mm = {...}` silently
  clobbers it and every print and export breaks. Everything else in the feature is `mm`-prefixed
  (`mmRender`, `mmSnap`, `mmBoardKey`), which is fine — only the bare name is taken.
- **The board never touches Firestore.** It is remembered per worksheet in `localStorage` under
  `polymath.mmBoard:{docId}`, read when the window opens, so opening another worksheet and
  reopening the window brings up that worksheet's board. Nothing about the shared `pdfAnnotator`
  document changes, and the `cer` app is unaffected. Pictures are data URLs, so a board that has
  grown past what `localStorage` will take says so once (`mmFlushBoard`) instead of failing mute.
- **It is a floating window like the calculator and the code window** — `.modalBack.floatWin`,
  `attachFloatWin`, `clampWinBox`. Every keystroke inside `#mmCard` is stopped there, or the page's
  own one-letter tool shortcuts fire while a mindmap is being built.
- **Sizes measured in screen pixels are divided by the board's zoom** (`mmS`) — handles, grab
  radius, guide dashes. Measuring them in board units is what made the Mindmap app's handles
  unusable once the board was zoomed out.
- Everyone gets this one — teacher, student and share-link visitor, like the calculator. It is not
  behind `applyRoleUI()`.
- After touching it — **or 📌 attach-to-page or the ✨ AI bar** (`mmAttachToPage`,
  `mmEditAttached`, `mmFlushBoard`'s `mmAttachedId` branch, `mmLoadBoard`'s
  clear, `mmAttachX`/`mmAttachY`, `mmAiLayout`, `mmAiPlace`) — run
  `node tools/mindmap-tests.mjs`. It loads the REAL section out of
  `index.html` (up to `/* ---- Wiring ---- */`) and runs the geometry, snapping, resizing and
  save/reload round trip against stubs. These fail quietly in the app: an arrow dropped on the way
  through JSON is just an arrow that is not there any more. The new half fails
  quietly too, and worse: an attached board written to the worksheet's own
  localStorage slot destroys the separate board kept there, `mmLoadBoard`
  forgetting to clear `mmAttachedId` writes one mindmap over a card holding
  another, a ring that does not grow piles twenty boxes on one another, and an
  "Add to it" offset measured from the centre draws half the new map straight
  through the teacher's own work.

### 📌 The board goes ON the page, and ✨ the AI draws one (v1.74.0)

`MM_NOTE_KIND` / `mmAttachToPage` / `mmEditAttached` / `mmRenderToDataUrl` /
`mmRefreshAttachedPicture` / `mmAttachedId` (search `THE MINDMAP ON THE PAGE`),
and `mmAiBuild` / `mmAiSys` / `mmAiLayout` / `mmAiPlace` / `mmAiSyncBar`
(search `THE AI BAR`), plus `#mmPinBtn` and the `#mmAiBar` row in the window.

A board kept in `localStorage` lived on one device and never reached the
worksheet — it could be exported as a picture and that was all.

- **📌 puts it on the page as an ANNOTATION**, so from then on it moves,
  resizes, erases, lassoes, undoes, prints and SAVES like every other
  annotation, and it travels with the worksheet to whoever opens it.
- **It is an `ainote` card of kind `'mindmap'`, NOT a new annotation type**,
  and that is the whole trick. A new type would have to be taught to
  `annFrame`, the resize handles, the hit test, `enterEditMode`, the eraser,
  the lasso, the thumbnails and both PDF paths — nine places, each silent when
  missed. A kind the card renderer already knows needs none of them.
- **`MM_NOTE_KIND` is deliberately NOT in `AI_NOTE_KINDS`.** A mindmap is drawn
  and pinned, never asked for in the ✨ Generate chooser, so it must not appear
  as a fifth tile there — `aiNoteKindInfo` knows it separately.
- **The BOARD rides along on `a.mm`, not just the picture**, so ✎ (and a
  double-tap) opens it back up with every box still a box. Both routes go to
  `mmEditAttached`; the AI-note dialog would offer to regenerate a card that
  never came from a prompt.
- **A board opened from a card is written back to THAT CARD, never to the
  worksheet's localStorage slot** (`mmFlushBoard`'s `mmAttachedId` branch).
  Writing it to the slot would quietly destroy the separate board the teacher
  keeps there — the one silent data loss this feature can cause. It also means
  an edit is impossible to lose: the card is current the moment it is typed,
  and 📌 only has to redraw the picture (`mmRefreshAttachedPicture`, also run
  on close). A card DELETED while its board is open releases the board rather
  than leaving writes with nowhere to go.
- **`mmLoadBoard` clears `mmAttachedId`.** The worksheet's own board belongs to
  no card, so without that a later 📌 writes it over a card holding a
  completely different mindmap.
- **The card is sized to the BOARD's own shape** on landing, so nothing is
  letterboxed; `object-fit: contain` means a corner-drag can never distort it.
- **`'mindmap'` had to be added to BOTH PDF paths** (`embedAiNoteImages` and
  the card painter) or it prints as an empty box with a heading — a card on
  screen and a gap in the PDF.

**The ✨ AI bar** builds a map from a sentence: boxes for the ideas, arrows for
how they connect. It is grounded in the teaching notes like every other AI call
in the app, so the wording that comes back is the teacher's.

- **The model returns DATA — nodes and links — never a drawing.** The layout is
  done in code (`mmAiLayout`), because a model asked for coordinates puts boxes
  on top of each other and a board nobody can read is a board the teacher
  redraws by hand.
- **The ring GROWS with how many are on it.** A fixed radius is fine for five
  branches and a pile-up at twenty, which is exactly the size a real mindmap
  reaches. Depth is breadth-first from the centre, so a node's ring is its real
  distance from the middle rather than the order the model listed it in.
- **A node the model forgot to link is still placed.** Dropping it loses an
  idea the teacher asked for.
- **"Add to it" offsets by the new map's OWN LEFT EDGE**, not by its centre: a
  wide ring reaches far to the left of the middle, so "the old right edge plus
  a gap" drops half the new map through the teacher's own work. Building fresh
  REPLACES, or a second Build stacks two maps on one another.
- Enter builds; **Shift+Enter grows what is there**, so the common case never
  needs the mouse.
- The bar and 📌 are the **teacher's own** — hidden for a student or a
  share-link visitor by `mmAiSyncBar` (re-checked from `applyRoleUI`, so a
  device handed back mid-lesson does not keep them) **and refused in the
  handlers**, because hiding a button is never the lock.
- Run **`node tools/mindmap-tests.mjs`** after touching any of it.


## 🐾 A deliberate mistake in a text box (v1.93.0)

`MISTAKE_ANIMALS` / `mistakeAnimal` / `mistakeAnimalNormalize` / `mistakeAnimalLabel` /
`MISTAKE_ANIMAL_RULE` / **`annHoldsMistake`** / `annsHoldMistake` (beside `styleWorthLearning` —
search `THE MISTAKE ANIMALS`), and `AI_MISTAKE_SYS` / `openMistakeModal` / `aiMistake` /
**`aiMistakeGenerate`** / `mistakeClear` (beside `aiAnswer` — search `A DELIBERATE MISTAKE`), plus
the 🐾 **Mistake** button and chip on the text box's AI bar, `#mistakeModal` and the `.mkPick` /
`.aiBarChip` CSS.

✨ Answer writes the RIGHT answer into a box. 🐾 Mistake writes a WRONG one — an answer a real
student would plausibly write, carrying exactly ONE mistake of a chosen type with everything else
correct — so the worksheet becomes a "spot the mistake" exercise.

- **THE LIST IS SHARED, BYTE FOR BYTE, WITH `polymathlc/cer` AND `polymathlc/scan`.** The Portal
  files students' own answers under these ids and quizzes the class on them; Scan tags a marked
  answer with one. The `id` is what travels — rename one here and every entry the other apps hold
  under it reads as an unknown mistake. **Ship a change to the block to all three together.** It
  lives in the teaching-notes section rather than beside the button because that is the section
  `tools/notes-tests.mjs` loads, and the predicate it guards has to be pinned there.
- **`a.mistake` IS THE MARK, AND `annHoldsMistake` IS THE ONE PREDICATE.** This app teaches itself
  from what the teacher writes, and a box that is wrong on purpose must reach NONE of it. Five paths
  ask the predicate and all five are needed: `styleHarvestTyped` (the style corpus), `styleCollectEdits`
  (the correction corpus), `autoLearnWorthReading` (📚 learning as you go — the whole PAGE stands
  down, however much else is on it, because the notebook would file the wrong science as a key
  fact), the vision harvest in `styleLearnOpenWorksheet` (same reason, per page), and `runAnswerKey`
  (or the key comes back carrying it). A sixth path added later that reads a text box must ask it
  too. The generator also deletes the box's `styleGen` entry and its `aiQ`, and never calls
  `styleNoteGenerated`: its output is not a generation to compare the teacher's edits against.
- **A mark naming an animal nobody knows is NOT a mark.** The predicate goes through
  `mistakeAnimal`, so a stray field cannot silence a learning path.
- **"Any" that settles on nothing writes nothing.** A wrong answer with no name is an exercise with
  no answer key, so when the model was asked to choose and chose an animal off the list the box is
  left alone and the teacher is told to pick one.
- **The box may be EMPTY.** ✨ Answer needs the question typed; this reads the snapshot round the box
  when nothing is typed, because the whole point is a box placed under a printed question. With
  neither a snapshot nor text it refuses.
- **Grounded as `'teach'`**, with the question threaded through: the key facts and the exemplars
  are what let everything AROUND the one mistake come out in this teacher's words, so the class is
  hunting for the error rather than for an unfamiliar style. Never `'mark'` — a marker handed the
  answer is the rule that kind exists for.
- **Teacher-only, refused in the handlers** (`isStudent()` in both `openMistakeModal` and
  `aiMistakeGenerate`), the same way ✨ Answer is: the bar is not drawn for a student, and hiding a
  button is never the lock.
- **The chip and its ✕ live on the AI bar**, rebuilt with it, so a box the teacher has rewritten into a
  real answer is one click from being learned from again — a mark that could never come off would
  make that box invisible to every learning path for ever. `mistakeClear` is one undo step.
- The `cer` app shares the `pdfAnnotator` collection and ignores fields it does not know, so
  `mistake` travels harmlessly, exactly as `aiQ` does.
- Run **`node tools/notes-tests.mjs`** after touching any of it.

## 📎 A blank page, and a picture pasted onto it (v1.89.0)

`buildPagesFromBytes` / `BLANK_PAGE_W` / `blankPdfBytes` / **`addBlankPage`** /
`PASTE_NOTE_KIND` / `PASTE_IMG_MAX_PX` / `PASTE_IMG_QUALITY` / `PASTE_CASCADE` /
`pasteGoesToWorksheet` / **`pasteImageOntoPage`** / `pastePicBox` / **`picFitRatio`** /
`imageRatio` / `pasteImagesFromClipboard` (search `ONE page builder`,
`➕ A BLANK PAGE` and `📎 PASTE A PICTURE ONTO THE PAGE`), plus `#blankPageBtn`,
`#emptyBlankBtn` and the image branch of the page's own drop handler.

➕ **Blank page** puts an empty page after the current page — and with
nothing open, the blank page IS the worksheet, which is the way in for a sheet
built entirely out of pasted pictures. **Ctrl+V** then drops a picture onto the
page in view; so does dropping one on it.

- **THE BLANK PAGE IS A REAL PDF PAGE, inserted into `pdfBytes` with pdf-lib**,
  and that is the whole design. A synthetic page held only in `pages[]` would
  have to be taught to the rasteriser, the thumbnails, the answer key, the page
  snapshots the AI is sent, the flattened download and both print paths — and
  `outDoc.getPage(a.page - 1)` in the export would simply be **out of range**,
  so every annotation on it would vanish from the printed sheet with nothing
  anywhere saying so. A page pdf.js can open needs none of that.
- **INSERTION REMAPS PAGE NUMBERS.** Every annotation, star and history entry
  after the insertion moves with its original page; page-derived answer-key
  results must be cleared or remapped. Never insert without this bookkeeping.
- **THE STORED PDF HAS TO BE WRITTEN AGAIN, and this is the load-bearing
  half.** `performSave` uploads the file **only when the worksheet is NEW**;
  every later save writes the annotations alone. So a page inserted without
  that upload lives in one tab and in no saved worksheet — and every picture
  put on it is an annotation pointing at a page that does not exist the next
  time the worksheet is opened. It goes up **BEFORE the page is shown**, or a
  failed upload is found out about only once there is work on the page to
  lose, and a failed one puts `pdfBytes` back rather than leaving a page on
  screen that nothing can save.
- **`pageCount` is written with it**, as a merge. Auto-save writes the
  annotations and the page stars and nothing else, so a worksheet that grew a
  page would go on saying "3 pages" in every list in the app until somebody
  happened to press Save.
- **`buildPagesFromBytes` is the ONE page builder**, shared by `loadPdf` and
  `addBlankPage` — opening a worksheet and adding a page to it are the same job
  downstream. It touches nothing ABOUT the worksheet (its name, its id, its
  annotations, its meta, its presence): adding a page is not opening a
  worksheet. It **keeps the zoom** unless the pages were fitted to the width
  (`fittedWidth`) — a blank page inserted while the teacher is zoomed into a
  diagram must not throw them back out — and it **draws the annotations back
  onto the new overlays**, which live on SVGs it has just thrown away.
- **A PASTED PICTURE IS AN `ainote` CARD OF KIND `'paste'`, NOT A NEW
  ANNOTATION TYPE** — the same trick the mindmap plays, for the same reason. A
  new type would have to be taught to `annFrame`, the resize handles, the hit
  test, `enterEditMode`, the eraser, the lasso, the thumbnails and both PDF
  paths, each silent when missed.
- **`PASTE_NOTE_KIND` is deliberately NOT in `AI_NOTE_KINDS`.** A picture off
  the clipboard is not something the ✨ Generate chooser can be asked for, so it
  must not appear there as a fifth tile; `aiNoteKindInfo` knows it separately.
- **It gets no ✨ redo button and never opens the AI note dialog.** There is
  nothing behind it to ask for again, so a double-tap gives the ordinary resize
  handles instead — which is what a picture actually wants. Offered the dialog,
  the only thing on it that works is Delete.
- **`'paste'` had to be added to BOTH PDF paths** (`embedAiNoteImages` and the
  card painter) or it prints as an empty box with a heading — a picture on
  screen and a gap on the sheet.
- **`pastePicBox` is the ONE place a ratio becomes a box**, so what lands on
  the page and what the harness checks are the same arithmetic. Sized to the
  picture's own shape, never taller than the page (a picture overhanging the
  paper cannot be dragged back on), and **stepped for each picture already on
  that page** — a second paste landing exactly on the first reads as a paste
  that did nothing. The step cycles, so a long run never walks off the corner.
- **A phone photo is redrawn small** (`shrinkImageDataUrl`, at
  `PASTE_IMG_MAX_PX` / `PASTE_IMG_QUALITY`). The annotations are re-written on
  every auto-save, and Storage overflow is the net rather than the plan. The
  quality argument is **optional and defaults to the 0.82 it always was**, or
  every existing caller silently changes what it stores. `PASTE_IMG_QUALITY` is
  higher because a pasted screenshot is usually text, which 0.82 makes soft.
- **`pasteGoesToWorksheet` is the ONE place a paste is claimed**, and it is the
  difference between this feature and one that is worse than nothing: typing is
  the commonest thing a teacher is doing when they press Ctrl+V, so an input, a
  textarea, a contenteditable (a text annotation being written) and anything
  inside a dialog all keep their own paste. **Text on the clipboard is never
  claimed at all.**
- **A picture DROPPED on the page goes through the same door.** It used to be
  handed to `loadPdfFromFile`, which refused it as "not a PDF".
- Adding a page and pasting a picture are the **teacher's own**, refused in the
  handlers as well as hidden from the toolbar — the same rule the ✨ note tool
  follows.
- Run **`node tools/blank-page-tests.mjs`** after touching any of it.

### 🖼 …and THERE IS NO WINDOW ROUND THE PICTURE (v1.102.0)

`annNoteMin` / `annLocked` / `annLockedId` / **`annPastePic`** / `annNoteMinW` /
`annNoteMinH` / `PASTE_MIN_PX` / **`pastePicNode`** / **`renderPictureBar`** /
`togglePictureLock` / `removePictureAnn`, the `.pastePic` CSS, the `ratio` on the
annotation, the `annPastePic` arm of **`drawAiNoteOnPdf`**, and the `annLocked`
guards in `eraseAlong` / `completeLasso` / `applyHandle` / both `draggingSel`
call sites (search `📎 A PASTED PICTURE HAS NO WINDOW ROUND IT`).

It shipped as a CARD — a heading bar, a border and a coloured spine — because
that is what the kind it borrows is. On a worksheet that reads as a screenshot
dropped on top of the page rather than as part of it, and the frame sits over
the printed question beside it. It is **the picture and nothing else** now:
selected with a tap, moved by dragging it, resized by its corners, and 🔒
**locked in position**.

- **IT IS STILL THE SAME `ainote` KIND, and that is still the whole trick.**
  Nothing about the type changed, so the hit test, the resize handles,
  `enterEditMode`, the eraser, the lasso, undo, the thumbnails, both PDF paths
  and the save are untouched and every picture already pasted keeps working.
  What was taken away is the CHROME.
- **`pastePicNode` TURNS AWAY BEFORE THE CARD IS BUILT** — the second line of
  `aiNoteCardNode`, after the pill. The card came first and the picture was
  inside it, so anything short of turning away early leaves the heading, the
  border and the spine on the page.
- **`img.draggable = false` IS NOT DECORATION.** An `<img>` is natively
  draggable, so without it a mouse drag on the picture starts the browser's own
  drag of the image FILE instead of moving it on the page — and natively
  selectable, so a stylus travelling across it paints a blue selection over the
  picture.
- **EVERYTHING THE HEADING CARRIED IS ON `renderPictureBar` INSTEAD**, and it is
  drawn ONLY while the picture is the one in hand — which is what makes "no
  window" and "it has controls" both true. A frameless picture with a permanent
  🔒 badge on it is a frame with one button in it.
- **THE BOX **IS** THE PICTURE.** `AI_NOTE_HEAD_H` is gone from `pastePicBox`,
  so the box's own shape is the picture's; a stray `+ AI_NOTE_HEAD_H` left there
  is a band of nothing under every picture on the page. A picture pasted BEFORE
  this carries a box 18 points too tall, which is why both renderers FIT the
  picture rather than stretching it — `object-fit: contain` on screen and
  `Math.min(pw / w, ph / h)` on paper. The two must agree: a picture stretched on
  paper and not on screen is only ever found with the sheet in front of a class.
- **A PICTURE KEEPS ITS SHAPE ON A CORNER DRAG**, from the `ratio` stored the
  moment it lands. The frame used to hide the distortion — inside a frame
  `contain` letterboxed it away where nobody could see it — so the moment the
  frame went, free resize became visible stretching. A picture saved before
  `ratio` existed has none and resizes freely, exactly as it always did.
- **`picFitRatio` IS THE ONE PLACE THAT ARITHMETIC LIVES, AND THE SCALE IS THE
  DRAG PROJECTED ONTO THE SHAPE'S OWN DIAGONAL** (v1.102.1) — never whichever
  axis happens to have travelled further. Taking the LARGER refuses to shrink a
  wide picture pulled straight in along its long edge: its height never changed,
  so the scale never changes and **the corner appears dead**. Taking the SMALLER
  does the same to one pulled straight out. Both read as a handle that does
  nothing, which is worse than no handle at all — and it is the shipped fault
  v1.102.0's own browser check caught. The projection answers to either axis, is
  EXACT on a true diagonal drag, and is IDEMPOTENT, which is what lets it run on
  every pointermove with no start snapshot kept. **THE FLOOR KEEPS THE SHAPE
  TOO** (whichever of `minW` / `minH` bites harder decides), or a picture
  dragged down to nothing comes back a square. It is pure, so the harness pins
  it without a DOM, and it is shared byte for byte with `polymathlc/tutor`.
- **THE RESIZE IS ANCHORED TO THE OPPOSITE CORNER, not to the pointer.** Clamped
  up to the floor, `Math.min(anchor, pt)` puts the box's own edge past the
  pointer and the picture creeps away under the drag.
- **`PASTE_MIN_PX` IS A SMALLER FLOOR ON PURPOSE.** A note, a table or a widget
  has a heading and a body inside it that need 90 × 60 points; a picture has
  neither, and that floor DISTORTED a wide thin one — an 8 : 1 panorama came
  back 6 : 1 for no reason anybody chose.
- **`annLocked` IS ONE FLAG READ IN ONE PLACE, and five surfaces ask it.** A
  locked picture is part of the page: the eraser steps over it (rubbing out a
  stroke drawn ON a picture must not take the picture with it — that is the
  accident locking exists to prevent, and by the time it is noticed the picture
  has gone), the lasso steps over it (a loop drawn across one is nearly always
  gathering the ink on it), neither `draggingSel` call site picks it up, and
  `applyHandle` refuses it — belt to the brace of no handles being drawn.
- **A LOCKED PICTURE IS STILL SELECTABLE AND STILL REMOVABLE.** Selectable, or
  the 🔓 that unlocks it could never be reached; removable from its own bar and
  with Delete, because both are deliberate acts aimed at exactly this picture
  rather than an accident of writing near it. **A lock nothing can undo is a
  picture nobody can take off the page.**
- **THE FLAG IS DELETED RATHER THAN WRITTEN FALSE**, the rule `min` already
  follows: every annotation is written out on every auto-save, so an inert
  `locked: false` on each picture is bytes on the wire that mean nothing.
- **`annNoteMin` EXISTS BECAUSE `min` ON A PASTE CAN ONLY BE STALE.** There is no
  minimise button on a frameless picture, so the flag can only have come from a
  save made while it still had a frame to fold into — and drawn as a pill it is a
  photograph squashed into a 60-point tab. ONE predicate, asked by all nine
  places that used to read `a.min` directly.
- **`pasteCardBox` IS NOW `pastePicBox`.** The box is not a card any more, and the two apps are
  meant to be grep-identical: `polymathlc/tutor` carries the same feature under the same names, so
  a fix to either copies straight across rather than being re-derived.
- **THE TWO vm HARNESSES CUT THE REAL PREDICATES** rather than stubbing them
  (`writing-tests`, `recording-background-tests`), so a guard that changes
  meaning changes there too.
- Run **`node tools/blank-page-tests.mjs`**, **`node --test
  tools/writing-tests.mjs`** and **`node tools/recording-background-tests.mjs`**
  after touching any of it — **and paste a picture, drag it, resize it and lock
  it**, which is the one thing reading the source cannot check.

### 🗑 …and taking one back out (v1.92.0)

`annsAfterPageRemoved` / `starsAfterPageRemoved` / `historyAfterPageRemoved` /
**`deletePage`** (search `🗑 DELETE A PAGE`), plus `#deletePageBtn` and its
entries in `TEACHER_TOOLBAR_IDS`.

Inserting a page now renumbers everything after it, just as deletion does.
**Removing one renumbers everything after it**, and every
one of those numbers is a key held somewhere else in the app — so the delete
is three quarters bookkeeping and one quarter pdf-lib.

- **EVERYTHING KEYED BY PAGE NUMBER HAS TO MOVE, and each of them is silent
  when missed.** `annotations[].page` (ink, text, note cards, pasted
  pictures), `wsMeta.starPages`, and **BOTH history stacks** — a `redoStack`
  left unshifted is a ↷ that puts a stroke back on a page it was never on, and
  the teacher's own undo is the last thing that should lie to them.
- **THE THREE REMAPPERS ARE PURE AND SEPARATE FROM THE DELETE**, so the
  harness can run the arithmetic without a PDF, a page or a browser: drop what
  was ON the page, shift what was AFTER it, leave what was BEFORE it alone.
  `historyAfterPageRemoved` is `annsAfterPageRemoved` over parsed JSON and
  nothing else, or the two drift and undo starts disagreeing with the page.
- **THEY COPY RATHER THAN MUTATE.** An undo snapshot is a serialised copy of
  `annotations`, so an annotation object shifted in place would be shifted
  again by every stack that still holds it — a note card two pages up after
  one delete.
- **THE ANSWER KEY IS CLEARED, never renumbered.** Every row on it names a
  page, and a key that quietly cites the old numbers is one a teacher marks
  thirty scripts from. Regenerating it is a button; a wrong key is not
  visible at all.
- **THE AUTO-LEARN QUEUE IS DROPPED** (`autoLearnReset(true)`). A queued job
  carries its own page number and its own picture, so one captured before the
  delete would be filed against the wrong page — and a job for the page that
  has just gone must not be filed at all. `pageSigs` is deliberately left
  alone: a signature is a hash of the page's TEXT, so a number that has moved
  simply re-reads that page once, which is self-correcting.
- **THE STORED PDF IS WRITTEN AGAIN, BEFORE THE PAGE LEAVES THE SCREEN**, and
  `pageCount` with it as a merge — the same load-bearing rule ➕ Blank page
  carries, for the same reason: `performSave` uploads the file only when the
  worksheet is NEW. A refused upload puts `pdfBytes` back and the page stays,
  because a page that has gone here and is still there tomorrow is the one
  outcome nothing on any screen would report.
- **THE LAST PAGE IS REFUSED.** A worksheet with no pages has nothing to
  render, nothing to raster and nothing to save; deleting the worksheet is a
  different button in a different place.
- **IT IS REFUSED IN PRACTICE MODE**, the same gate `autoLearnAllowed` and
  `styleHarvestAllowed` use. There `annotations` is a CHILD's attempt and the
  teacher's own answers are parked in `teacherAnswers` — renumbering one and
  not the other puts two sets of ink permanently out of step, and nothing
  would ever say which page a mark belonged to.
- **IT ASKS FIRST, AND THE CONFIRM COUNTS WHAT IS ON THE PAGE.** This is the
  one control in the app that destroys a teacher's own work with no undo
  behind it, so "3 things written on it will go with it" is the sentence that
  makes it safe to have on the toolbar at all.
- **A failure REBUILDS THE PAGES.** The bytes are already back; without the
  rebuild the screen is showing pages built from a document that no longer
  exists.
- Run **`node tools/blank-page-tests.mjs`** after touching any of it.


## ✏️ Line styles, arrowheads and curly brackets (v1.75.0)

`ANN_DASH_STYLES` / `annDashName` / `annDashPattern` / `ANN_HEAD_ORDER` /
`annHeads` / `annHasHeadAtStart` / `annHasHeadAtEnd` / `arrowHeadPoints` /
`bracePoints` / `braceDepth` / `dashPolyline` (search `ANN_DASH_STYLES`), plus
`syncLineStyleCtl` / `setLineDash` / `setLineHeads`, the `#lineStyleCtl` group
in the toolbar and the `brace` tool.

- **A LINE AND AN ARROW ARE ONE SHAPE NOW.** `a.heads` is
  `'none' | 'start' | 'end' | 'both'` and a `line` with two heads IS a
  double-headed arrow, which is why `annNode`, the canvas flatten and the PDF
  each have ONE branch for the pair rather than two that can drift.
- **`a.heads` and `a.dash` are ABSENT on everything already saved, and the
  fallbacks are what keep those worksheets right.** `annHeads` falls back to
  the TYPE — an `arrow` has always had a head at the end, a `line` has always
  had none — and `annDashName` falls back to `'solid'`. Break either and every
  arrow on every saved worksheet quietly loses its point, or every line on
  every sheet turns dotted. For the same reason `setLineDash` **deletes**
  `a.dash` when the answer is solid rather than storing the word.
- **The dash pattern is a MULTIPLE OF THE STROKE WIDTH**, turned into page
  units by `annDashPattern`. A fixed pattern reads as dashed at 1px and as a
  solid line at 12px, so a table of absolute lengths is the bug.
- **The dashes are on the SHAFT and never on the heads.** A dotted arrowhead
  is two dots where the point should be, and it is the head that says which
  way the arrow points. All three renderers clear the dash before the barbs.
- **THE PDF CUTS ITS OWN DASHES** (`dashPolyline`), rather than trusting
  pdf-lib's `borderDashArray`. `strokePath` already reads a `null` in its
  point list as a segment break, so the cut costs nothing — and a dotted line
  that prints solid because a library option was ignored is exactly the
  failure nobody sees until the sheet is in front of a class. It must never
  start or end on a `null`, and never emit two in a row: `strokePath` would
  write `M M` and lose a piece.
- **THREE RENDERERS, ONE SHAPE.** The brace is sampled into a POLYLINE
  (`bracePoints`) rather than left as an SVG path, because the canvas flatten
  and the PDF cannot read one — so the screen, the picture the AI is shown and
  the printed sheet cannot disagree about a bracket the teacher drew once.
- **Which side a brace bulges is the PERPENDICULAR OF THE DRAG**, so dragging
  the other way flips it. That is the whole control: no handle to find, and
  reversible by redrawing, which is what a teacher does anyway. A sign error
  there draws a wave rather than a bracket, and the harness pins it.
- **A brace has no heads, ever** — it labels a span, it does not point. There
  is no `heads` in its `TOOL_STYLE_DEFAULTS` entry, `setLineHeads` skips it and
  `syncLineStyleCtl` hides the head buttons for it.
- **A DASHED LINE IS MOSTLY GAPS**, so the line, arrow and brace branches all
  append a fat `stroke: 'transparent'` path. Without it a teacher aiming at a
  dotted line hits the page between the dashes and cannot select or erase it
  at all — a shape that is on the page and cannot be touched.
- **`syncLineStyleCtl` is synced from `renderAllOverlays()`** as well as from
  `syncStyleControls()`, because that is the one function every selection
  change already goes through; hooking the dozen places that set `selectedId`
  is how one of them gets missed and the group goes stale on exactly one
  route. It reflects the SELECTED annotation rather than the pen when there is
  one, or pressing a button appears to do nothing to the mark on screen. It
  decides its own visibility (tool AND role), so it is deliberately **not** in
  `TEACHER_TOOLBAR_IDS` — `applyRoleUI` just re-asks it.
- Both setters follow `setColor`'s shape exactly: change the pen, sync the
  controls, restyle what is selected as one undo step, remember it against the
  tool. A style you can set only before you draw is one you have to undo and
  redraw to change.
- Run **`node tools/line-style-tests.mjs`** after touching any of it.

## Versioning convention — applies to EVERY change (do this every time)
1. **Bump the version.** In `index.html`, update `var APP_VERSION = 'vX.Y.Z'` (search
   `APP_VERSION`). Patch bump for fixes/small tweaks, minor bump for new features.
2. **Keep it visible.** It renders in the header (`#versionTag`). This is how the user confirms the
   latest build is actually deployed.
3. **Report it.** When summarising an update in chat, always state the new version number
   (e.g., "Shipped in **v1.48.0**").

The whole point: the user checks the version shown in the app against the number reported in chat
to know whether the upload/deploy went through.

## Design convention — breathing space (applies to EVERY UI you build/touch)
- Give elements room to breathe: generous, consistent padding inside cards/banners, clear vertical
  spacing between title → description → meta → buttons, and comfortable line-height. Never cram
  content edge-to-edge or stack lines tightly.
- Cards/banners are rounded rectangles constrained to a sensible max-width (not full page width)
  and centered — not a dense, full-bleed block.
- When the user says something is "too big/thick/messy", the fix is usually *more* whitespace and a
  tighter width, not shrinking fonts until it's cramped.
- Keep spacing scale consistent across the whole app so every surface feels like the same design
  system.

## ⚡ ✒️ Fix grammar is the LIGHT job, on GPT-6 Luna (v1.128.0)

`OPENAI_LIGHT_MODEL` / `aiTextEngineOrder(task)` / the `light` option on
`window.askGemini` and `window.askOpenAI` / `aiRequest`'s `extra` / the
`{ light: true }` in **`aiImprove`**, plus the note under the ChatGPT model
dropdown. **`polymathlc/cer` and `polymathlc/tutor` carry the same idea for
their own light jobs — ship a change to the shape to all three.**

- **ONE job is light, and the census pins it** (`tools/ai-routing-tests.mjs`):
  proofreading is checked by its own prompt (meaning, numbers and claims are
  preserved) and by the teacher's eye and Ctrl+Z, so the cheapest GPT-6 tier is
  enough. ✨ Fill, 🐾 Mistake, marking, the notes and the key must never ask for
  it — a smaller model's slip there looks exactly like a correct answer. The
  census fails both ways: the flag dropping off `aiImprove`, or appearing
  anywhere else.
- **A light call leads with ChatGPT whatever the engine radio says**, because
  ChatGPT is the route that runs the light model — and the teacher's own choice
  stays RIGHT BEHIND it, then the rest. A device with no OpenAI key simply
  skips it, exactly as every other call does.
- **The model rides the call, not the setting.** `askOpenAI` reads `o.light`
  and the dialog's model is untouched, so a teacher's deliberate model pick is
  never rewritten by this.
- **A refused light model falls through to the backups with the identical
  request**, through the same loop every call uses. There is no route mark-down
  in this app to protect, so nothing else is needed.
- This app reaches ChatGPT only through the admin's browser key, so no server
  deploy is involved here.
- Run **`node --test tools/ai-routing-tests.mjs tools/text-actions-tests.mjs`**
  after touching any of it.

## 🤖 ChatGPT runs on GPT-6 Astra (v1.88.0)

`OPENAI_DEFAULT_MODEL` / **`OPENAI_REASONING_RE`** / `OPENAI_SUPERSEDED_MODELS`
/ `OPENAI_MODEL_GEN` / `openAiLiftModel`, and the lift in
`loadAiEngineFromCloud`.

- **A REASONING MODEL IS A FAMILY, NOT ONE ID.** gpt-5.x and `gpt-6-astra`
  behave identically where the request SHAPE is concerned — both take
  `reasoning_effort`, both REFUSE a `temperature`, and both write an answer far
  longer than a 4-series chat model will. So a gate written as `/^gpt-5/` does
  not merely miss the newer model, it sends it the **WRONG REQUEST**: a
  temperature it answers with a 400, no thinking at all, and the 16k ceiling
  meant for gpt-4o. Every one of those is silent — the card drops to Gemini for
  a reason nothing on screen can name, or comes back fluent and thin. The
  family is named ONCE and all three gates ask it.
- **A DEFAULT NOBODY CHOSE IS NOT A CHOICE.** The stored model is written every
  time the AI Engine dialog is saved, so almost everyone is carrying
  yesterday's default pinned in their own settings — and a new default then
  reaches nobody who has ever opened that dialog. A model that was only ever a
  default is lifted ONCE, per device; the flag is what makes a DELIBERATE pick
  of the old model stick, because it is still in the dropdown. Bump
  `OPENAI_MODEL_GEN` and add the outgoing id to `OPENAI_SUPERSEDED_MODELS` on
  the next flagship.
- **THE RECORD IS LIFTED TOO.** The model in `adminSettings` is what every
  other device reads, so a superseded default left in it would be written over
  the lift on the very next sign-in — the upgrade undone by the very record
  that exists to carry it. `loadAiEngineFromCloud` lifts it and writes it back.
- **`gpt-6-astra-fast` is the same model with less thinking**, not a different
  one, so it matches the family regex like everything else in it.
- The retry ladder still steps a refused `reasoning_effort` down to `high`
  before giving it up — a level Astra takes — so a model that narrows its scale
  again is a slightly less considered card rather than no card.
- The other four portals (`polymathlc/cer`, `english`, `chinese`, `math`) carry
  the same pair; the Maths repo carries a THIRD copy in
  `functions/index.js` for the server route, and that half **needs a functions
  deploy**, not just a page upload.

## 🌙 Kimi — the third engine (`kimiActive` / `window.askKimi` / `kimiListModels`)

Everything here answers through Gemini on the shared `mathgen--app` project or
through ChatGPT on the admin's own key — two suppliers on two bills. The
morning the Firebase project is capped **and** the OpenAI balance is at zero is
a morning that happens, and it used to leave every Polymath app dead at once.
Kimi (Moonshot AI) is a third company on a third account.

- **It is reached exactly the way ChatGPT is here** — a key pasted once into
  the AI Engine dialog and kept in the admin's own `adminSettings` record, so a
  new iPad, a cleared browser or a reinstall pick it back up. It speaks the
  OpenAI chat-completions dialect, so `window.askKimi` has the SAME call shape
  as `window.askGemini` and `window.askOpenAI` and the bridge swaps one for
  another. Students and share-link visitors have no key, so they keep running
  on Gemini, unaffected — the same as ChatGPT.
- **`loadAiEngineFromCloud` reads the Kimi key BEFORE its OpenAI early-out.**
  That function used to give up entirely when the record held no `openAiKey`,
  which would have left a Kimi key saved on the iPad and picked up on no other
  device — the very thing the record exists for.
- **`aiVendorName()` is the ONE place the engine is named**, so the header
  button says *AI · Kimi* when Kimi is the engine that is on. An app claiming
  Gemini while ChatGPT answers was the bug that function was written for; a
  third engine is a third way to make it. It is the ADMIN's answer — everything
  a student or a teacher reads says **Chung GPT** instead (see below).
- **THE MODEL IS A FIELD, NOT A CONSTANT.** Moonshot renames its flagship with
  every release (`kimi-k2-…`, `kimi-k3-…`), so an id hard-coded here is a 404
  on every call a few months from now — and a 404 on every call reads as "Kimi
  is broken" rather than "the id is a release out of date". 🔄 **Load models**
  asks the account itself, and every Kimi error names the model it tried.
- **The key can never live in this file.** The app is served from a public
  address, so a key written here would be in the page source of every student's
  browser and in the repository's history for good — the same rule the OpenAI
  key has always had.

## 🤖 The assistant is called Chung GPT (v1.76.0)

`aiEngineName()` / `aiVendorName()` / `refreshAiEngineNames` (search
`THE ASSISTANT IS CALLED CHUNG GPT`).

The app used to call its AI by whichever vendor was answering — *ChatGPT marks
this answer*, *Gemini reads every page*, *Kimi is busy* — so the assistant
changed its name depending on which key happened to be saved. It is the
centre's assistant, not a vendor's, and which company served a given call is no
use to a student or to a teacher mid-worksheet.

- **`aiEngineName()` returns `'Chung GPT'`, full stop**, and every user-facing
  mention still goes through it: the toolbar tooltips, the ✨ Answer / ✒️
  Improve menu, the marking and Ask AI status lines, the note builder, the
  mindmap toast. One function, so the name is one line to change.
- **It returns a LITERAL, never a variable declared above it.** A `var`
  assignment only runs if everything before it ran, so anything that throws
  higher up the script — the pdf.js CDN failing to load, say — would leave the
  app calling its assistant *"undefined"* on every surface at once. A function
  declaration is hoisted whole and cannot fail that way. This was caught in a
  browser with the CDN blocked, which is exactly the condition that produces it.
- **`aiVendorName()` is the vendor, and the admin's surfaces keep using it.**
  The header button (`AI · ChatGPT`), the AI Engine dialog's radio rows, the
  answer key's engine label, and every *"ChatGPT could not be reached — Gemini
  worked those pages out instead"* notice all name the real company, from their
  own literals. Branding the student's side must not take the truth away from
  the teacher's: an admin who cannot tell which engine answered cannot tell a
  missing key from a broken one.
- **The static markup carries the brand as its default**, so the first paint is
  not a vendor's name for the half-second before `refreshAiEngineNames()` runs
  — three `<span class="aiName">` and the AI tool's `title`.

### …and it says what it is DOING

The Ask AI thread's pending bubble said **✨ Thinking…**, which tells a student
nothing and explains nothing about the wait. It now reads **✨ Chung GPT is
reading the worksheet…** — the same wording ✨ Answer already used, and the
thing that is actually happening: it is reading the worksheet the question was
asked about.

## 📚 The science syllabus, searchable (v1.77.0)

`SYLLABUS_TOPICS` / `sylIndex` / `sylWords` / `sylSearch` / `sylGroup` /
`sylMark` / `renderSyllabus` (search `THE SCIENCE SYLLABUS`), plus
`#syllabusModal` and the `.syl*` CSS, opened from the 📚 **Syllabus** button in
the header.

The Learning Outcomes of the MOE Primary Science Syllabus 2023 — 18 topics, 79
objectives — with a search box over them. Type a term or a topic and the
sections that cover it come up: *states of matter* brings back the two sections
about matter and about water in its three states, *P5 systems* narrows to that
level and theme.

- **IT SHOWS THE SYLLABUS AND NOTHING ELSE.** The Science portal attaches
  questions to each objective; this deliberately does not. There is no question
  bank in this app, so a reference that half-worked — every objective listed
  with an empty "questions" section under it — would read as broken rather than
  as a reference. The harness pins that no objective carries a `questions`
  field at all.
- **IT IS A COPY of `SYLLABUS_LO_TOPICS` in `polymathlc/cer`**, and copies
  drift. This one drifts only when MOE changes the syllabus, at which point
  BOTH files want editing — search `SYLLABUS_TOPICS` in this file and
  `SYLLABUS_LO_TOPICS` in that one. It is a fixed public list, not anything
  either app computes, which is what makes a copy the right call here and the
  wrong one for a topic-level map.
- **EVERY WORD TYPED MUST MATCH.** An OR would put half the syllabus under
  "states of matter", which is the same as showing nothing.
- **A term is matched on the KEYWORDS as well as the wording**, which is what
  makes *evaporation* find the sections that never spell it out in their own
  titles. `sylIndex` joins the topic, level, theme, title, intro, objective and
  keywords once per objective and keeps it — the same 79 rows every time, and
  rebuilding it on every keystroke is the one thing that would make the box
  feel slow.
- **`sylWords` is the ONE place a search becomes words**, and both the matcher
  and the marking read it. Stop-words are dropped from both: "states of matter"
  must not be held to *of*, and marked up it would speckle every line with a
  highlight that means nothing. A search made ENTIRELY of stop-words falls back
  to using them, or it would return the whole syllabus.
- **`sylMark` escapes and THEN marks.** It builds markup by hand, so the escape
  has to come first or the syllabus is being written into the page as HTML —
  and the terms are sorted longest-first, or marking "state" inside "states"
  splits the word across two spans.
- It is open to **everyone signed in**: a student looking a term up is doing
  exactly what it is for. A share-link visitor does not get it — that path
  returns before the button is built.
- Every keystroke inside the window is stopped there, or the page's one-letter
  tool shortcuts fire while a term is being typed. Escape closes it.
- Run **`node tools/syllabus-tests.mjs`** after touching any of it.

### …and it has to SCROLL (v1.78.0)

It shipped unable to: 79 objectives ran off the bottom of a card with no way to
reach them, and nothing threw. **Four rules make it work and every one of them
fails silently** — the window still opens, still searches, still looks full.

1. **The card rules are `.modalCard.sylWide` (0,2,0), never a bare `.sylWide`.**
   The base `.modalCard { max-width: 520px; max-height: 78vh }` is declared
   LATER in the sheet, so a single-class rule loses wherever they collide — an
   860px window came out 520px wide.
2. **The BODY does not scroll; the LIST does.** The body is the flex column
   that holds the search box and the chips still while the list moves under
   them. A body that scrolls takes the search box away with it.
3. **`min-height: 0` on both.** A flex item defaults to `min-height: auto`, so
   it will not shrink below its content — `overflow: auto` then has nothing to
   do and the list simply grows past the card. That one line is the whole bug.
4. **The list is a BLOCK, not a flex column.** This is the one that survived
   the first fix and looked convincing: a flex column SHRINKS its children, so
   the 18 topics were squeezed into the visible height and clipped by their own
   `overflow: hidden`. `scrollHeight` came back **equal to** `clientHeight` —
   nothing to scroll, on a window that appeared perfectly full. Measured: 567px
   of "content" for 79 objectives; as a block it is 11,764px. The gap between
   topics is `.sylList > * + * { margin-top: 16px }` rather than `gap`.

**On a phone the furniture was the window.** At 390×620 the heading, the blurb,
the search box and two wrapped rows of theme chips took 300 of the card's 546px
— more than half of it — and the syllabus read through a 245px slot. Under
560px the blurb is hidden (the placeholder says the same thing) and the chips
become ONE row you swipe sideways, which gives the list 357px.

`tools/syllabus-tests.mjs` checks all five of those **against `index.html`
itself**, because none of them can be caught by testing the matcher and the one
that gets missed is always the CSS.

## 🖼️ The picture generator, on a button of its own (v1.77.0)

`armPictureGenerator`, and the 🖼️ **Picture** button beside AI Engine.

The generator is not new — it is the *Picture or diagram* kind inside the ✨ AI
notes builder — but it was three steps in: pick the AI notes tool, tap the
page, then find the kind in the list. The button arms the SAME tool with the
kind already chosen, so the next tap on the page opens the builder ready to
draw.

- **One pipeline, not two.** A second image path would be a second one to keep
  in step with the first, and the first is the one that knows how to place the
  card, redo it, print it and put it in the PDF.
- It still needs a SPOT on the page, which is why the button arms a tool rather
  than opening the window: an AI note is placed where it was started from.
- Teacher-only, like every other generating path — the handler checks the role
  itself rather than trusting that the button was never built.

## 🖼 The image engine — ChatGPT Images 2.5 for EVERY picture (v1.90.0)

`OPENAI_IMAGE_DEFAULT_MODEL` / `OPENAI_IMAGE_MODELS` / `OPENAI_IMAGE_25_RE` /
`OPENAI_IMAGE_SUPERSEDED` / `OPENAI_IMAGE_GEN` / `openAiLiftImageModel` /
`getOpenAiImageModel` / `openAiImageModelOptionsHtml` / `_imgQualityFor` /
`AI_IMAGE_ENGINES` / `aiImageEngineSetting` / `imageEngineOrder` /
`imageEngineLabel` / `imageRouteNote` / `_imgRouteFault` / `_imgMarkDown` (in
the classic script, search `THE IMAGE ENGINE`), `window.askOpenAiImage`, the
`window.askGeminiImage` bridge in the module at the foot of the file, and the
**Pictures** radios + image-model dropdown in the AI Engine dialog.
**`polymathlc/cer` and `polymathlc/math` carry the same block — ship a change
to all three together.**

The 🖼️ Picture note card is drawn by **ChatGPT Images 2.5** now. OpenAI
shipped it on 8 September 2026 with two API models: `gpt-image-2.5-flare`
(its own default — higher quality than gpt-image-2 at half the latency) and
`gpt-image-2.5-sunburst` (premium edits, slower). Both take `quality` low /
medium / high / **xhigh** / **max**, `background: transparent` outright,
arbitrary sizes and up to 16 reference pictures on an edit with
`input_fidelity`. Both cost the same.

- **BEFORE THIS, WHICH MODEL DREW WAS A SIDE EFFECT.** `askGeminiImage` asked
  ChatGPT only while `openAiOn()` — the TEXT engine radio — was ChatGPT, so a
  day on Kimi or Gemini quietly changed what the pictures came out of. **The
  image engine is its own setting now** (`AI_ENGINE_STORE.imageEngine`, kept
  in this browser and in the admin's `adminSettings` record beside the key),
  defaulting to ChatGPT Images.
- **`window.imageEngineOrder()` IS THE ONE PLACE THE ORDER IS DECIDED**, and
  the module's bridge walks it: ChatGPT Images by the admin's key, then the
  Gemini image model, then — in `aiNoteImage`, exactly as before — the drawn
  SVG. There is no server route here (this app has no functions SDK and a
  student never draws a picture), so the key in the record is the one route
  ChatGPT Images has; without a key the order is Gemini alone and the dialog's
  note says so.
- **A ROUTE THAT RETURNS NO PICTURE IS A REFUSAL.** `askGeminiImageDirect`
  hands back `null` when the model answered in words, and the old bridge
  returned that `null` to the caller; the new one throws, so the next route —
  and then the SVG — is reached rather than a blank card.
- **A REFUSAL IS REMEMBERED** (`_imgMarkDown`, `AI_IMAGE_DOWN_MS`) so a refused
  key is not paid for on the next card, and **a refusal about ONE picture does
  not close the route** (`_imgRouteFault`: a 400 that is not about the key,
  billing or quota marks nothing down).
- **`max` REACHES THE MODEL NOW.** The builder's top build quality used to be
  folded down to `high` because gpt-image-1 knew nothing above it; on the 2.5
  family `_imgQualityFor` passes `xhigh` / `max` through and clamps them to
  `high` only on a legacy model.
- **A DEFAULT NOBODY CHOSE IS NOT A CHOICE, and THE RECORD IS LIFTED TOO.**
  `OPENAI_IMAGE_SUPERSEDED` is lifted to Flare once per device
  (`OPENAI_IMAGE_GEN`), the chat model's own rule, and `loadAiEngineFromCloud`
  lifts the record's `imageModel` through `openAiLiftImageModel` and writes it
  back — left at `gpt-image-1` it would be written over the lift on the very
  next sign-in. A deliberate legacy re-pick afterwards sticks; an id the
  dropdown no longer offers is the default, never a 404 on every picture.
- **The dropdown is BUILT from `OPENAI_IMAGE_MODELS`** when the dialog opens,
  so the ids on screen and the ids the code accepts cannot drift apart.
- Run **`node tools/image-engine-tests.mjs`** after touching any of it.

### 🟩 The green box — which model drew the picture (v1.91.0)

`window._imgRouteModel` / `imageEngineDescribe` / `IMG_BADGE_MS` /
**`imageAnnounce`** (in the classic script beside `imageRouteNote`, both put
on `window`), the `model` / `engine` fields the bridge now writes onto
`window.imageLastCall`, and `#imgEngineBadge` beside the toast CSS.
**`polymathlc/cer` and `polymathlc/math` carry the same block — ship a change
to all three.**

Every generated picture raises a **green box, bottom right**: *🖼 Picture
generated by ChatGPT Images · gpt-image-2.5-flare · key on this device*, or
*Gemini · gemini-2.5-flash-image*, with *(after another route refused)* when
the first route did not answer.

- **IT IS RAISED FROM THE BRIDGE** — `window.askGeminiImage`, the ONE door
  every picture goes through — so the 🖼️ Picture card, the ✨ AI note's picture
  kind and anything added later announce themselves without being told.
- **THE TWO HALVES OF THIS FILE SHARE NOTHING BUT `window`**, so the model
  rides there: `askOpenAiImage` writes `window._imgRouteModel` just before its
  request, the bridge clears it before EVERY attempt and reads it when the key
  route resolves; the Gemini route is one model (`AI_IMAGE_MODEL`) and needs no
  note. Without the clear, a route that REFUSED would leave its id on the box
  for the route that answered.
- **ONLY A SUCCESS ANNOUNCES.** The call is inside the `try`, after the
  no-picture check; a failure leaves `imageLastCall` empty and raises nothing.
- **A FIXED GREEN, NEVER `--ink`**, its own element rather than the
  bottom-centre `#toast` (which the next message replaces), held for
  `IMG_BADGE_MS` because a model id is read rather than glanced at, and a
  repeat within the hold stacks a ×N rather than a second box. It never prints.
- `imageRouteNote` prints the same describer's line under *Pictures:* in the AI
  Engine dialog, so the last picture's model can be checked after the box has
  gone.

### 🩹 The 2.5 family REFUSES `input_fidelity` — every edit was Gemini's (v1.91.1)

`OPENAI_IMAGE_FIDELITY_RE` / `_imgFidelityFor` / `_imgSizeField` /
`_isUnsupportedImageParam` in the classic script, and `imgRefusalText` /
`IMG_ROUTE_LABEL` / `refusedBy` in the module's bridge.

The gpt-image-2 family reads every reference at high fidelity by itself and
answers an `input_fidelity` field with a 400 — *"does not support the
'input_fidelity' parameter"* — and v1.90.0 sent it on every edit. The retry
net matched "not supported" and not "does not support", a 400 is deliberately
not a route fault, and Gemini drew the picture anyway, so the only symptom was
the green box saying *(after another route refused)*.

- **`_imgFidelityFor(model)` is the ONE rule**: `'high'` for gpt-image-1 and
  its mini, `''` for everything newer. **`size: auto` is never sent as a word**
  (`_imgSizeField`): leaving the field out asks the API for its own default.
- **The retry net is wide now**, so the next parameter a model stops taking
  earns one bare retry rather than falling through to Gemini.
- **THE BADGE SAYS WHO REFUSED AND WHY** — *(after ChatGPT Images (your key)
  refused: …)*, prefix stripped, clipped to `IMG_REFUSAL_CHARS` — and the AI
  Engine dialog's *Pictures* line repeats it. "Another route refused" was the
  right signal and not enough of one.

## ✍️ A TABLET PEN MUST NOT PICK THE WRITING UP (v1.101.0)

`DRAG_SLOP_PX` / **`dragStarted`** (beside the palm-rejection state — search
`A GRAB IS NOT YET A MOVE`), **`selectToolForEdit`** and the `isDrawTool` guard
on the overlay's `dblclick` fallback (search `WHILE A DRAWING TOOL IS IN HAND`),
the `e.button > 0` line at the top of `pointerdown`, and the `cx`/`cy` every
grab now records. **`polymathlc/tutor` carries the same three fixes — ship a
change to both.**

Reported on a Wacom: *"when I'm writing it's very easy to suddenly select
strokes and move them instead of continuing writing."* Three causes, and every
one of them is silent — the page goes on drawing, the toolbar goes on showing
the pen, and nothing on any screen says what changed.

- **A DOUBLE-TAP WHILE A DRAWING TOOL IS IN HAND IS TWO MARKS, AND NOTHING
  ELSE.** Writing is short, rapid marks landing on top of ink that is already
  there — a decimal point, the dot of an `i`, a tick, the two strokes of an
  equals sign — and a pen puts them down at very nearly the same spot, which is
  precisely what the browser calls a double-click. The overlay's `dblclick`
  fallback ran anyway, `enterEditMode` did `setTool('select')`, and the next
  stroke picked the ink up and MOVED it. A tablet pen makes it constant: it is
  absolutely positioned, so consecutive taps land inside the double-click slop
  far more often than a mouse's do, and a stylus has a known habit of
  double-clicking by itself. The select tool's own double-click is untouched.
- **AND `enterEditMode` MAY NOT SWITCH THE TOOL EITHER** (`selectToolForEdit`),
  because hiding a path has never been the lock in this app. **The switch was
  never what made the handles work**: a resize handle is grabbed at the very top
  of `pointerdown`, before any tool is consulted, so it works with a pen in hand
  — all `setTool('select')` ever did was leave the tool quietly changed.
- **A GRAB IS NOT YET A MOVE.** A pen tip is never perfectly still: it wobbles
  as it touches down, so *selecting* a stroke shifted it. `dragStarted` holds
  every move, resize and group-drag until the pointer has really travelled, and
  the flag it sets is the same one the undo push reads — so a tap no longer
  costs a Ctrl+Z that undoes nothing.
- **THE THRESHOLD IS SCREEN PIXELS, NEVER PAGE UNITS**, and that is the whole
  point of it: page units are a hair at 400% and most of a centimetre at
  fit-width, so the same tremor would be swallowed on one worksheet and move the
  ink on the next. That is exactly how the old `> 0.5` page-unit test failed.
- **ONLY THE PRIMARY BUTTON STARTS ANYTHING, WHATEVER THE POINTER IS.** A
  tablet pen's barrel button sits where the fingers grip, and squeezing it
  mid-word fires a second `pointerdown` with the **SAME pointerId** as the tip
  already down — so the one-pointer-at-a-time guard cannot see it, and it
  abandoned the stroke in progress to start a fresh gesture. The old test asked
  `e.button !== 0` for a MOUSE only. The eraser end of a pen (button 5) arrives
  the same way.
- Run **`node --test tools/writing-tests.mjs`** after touching any of it.

## House rules
- After touching **🙋 the consult alert** (`consult-alert.js`, `consult-alert.css`, the `ConsultAlert.roleChanged()` call in `applyRoleUI`), run `node --test tools/consult-alert-tests.mjs`. Show it while `actingStudent` is set and a child's screen names another child; drop the freshness rule and a child who left half an hour ago pops up; read the link off the document and a client decides where the teacher goes; paint a name as markup and it is a script on the teacher's page.
- After touching **hold-to-snap or Pen select** (`shape-snap.js`, `shapeSnapApi`, `armSnapHold`, `trySnapShape`, `snapAdjustPoints`, `SNAP_HOLD_MS`, `penPath`, `penSelect*`, `selectAnnotationsInPolygon`, `selectionGrab`, `completeLasso`, the `penselect` button / `isDrawTool` / `setTool` / Shift+S wiring), run `node --test tools/shape-snap-tests.mjs tools/hold-snap-tests.mjs tools/pen-select-tests.mjs tools/writing-tests.mjs` and `node tools/shape-snap-browser-check.mjs`; `shape-snap.js` and its tests change in book, cer and anskey together. Every failure is silent — the page still draws, the tool still looks selected. A held stroke that snaps into an annotation type of its own stops saving and printing as ink; a recogniser that throws or is absent must leave plain ink, not an error; a pen path that survives a tool switch, worksheet change or account change draws over the wrong page; and a second copy of the lasso's inclusion rule makes the two tools select different things from the same loop.
- After touching **⬇ the 1080p export, 🎬 the playlist or 🏷 the lesson title** (`LESSON_EXPORT_*`,
  `lessonExport*`, `PLAYLIST_ROW`, `lessonPlaylist*`, `lessonBlessMedia`, `lessonQuestionGuess`,
  `lessonTitle*`, the `title` / `viewport` in `lessonStart` / `lessonFinish` / `lessonSavePending`,
  `#lessonExportBtn`, `#playlistBtn`, `#playlistBar` or the `.lx*` / `.pl*` CSS), run
  `node --test tools/export-tests.mjs`, `node tools/recording-ui-tests.mjs` **and**
  `node tools/export-check.mjs` — and the same change in `polymathlc/tutor`, whose
  `tools/lesson-tests.mjs` compares the two copies. Every failure here is silent and a file still
  comes out. Let a handler stop asking `lessonTeacher()` and a student can export the lesson — a
  hidden button has never been the lock. Share one `<video>` between exports and the second file
  has no sound; route the export's sound to `audioCtx.destination` and the room hears it; let
  `createMediaElementSource` into the RECORDER and a lesson carries more than the microphone.
  Start the recorder before the media plays and the file opens on a black frame; let `onHalt`
  pause it at the end and the last second is lost; keep recording while the tab is hidden and the
  video is one frozen frame under the voice. Frame TIGHTER than the teacher's viewer and the video
  crops what they were pointing at; ease in wall-clock time instead of media time and the same
  lesson exports different frames every time. Mirror the camera and every word held up to it reads
  backwards. In the playlist: compare rows with a tolerance and the order depends on the sort
  engine; let `lessonPlaylistExited` fire while `switching` and the playlist stops itself between
  two videos; drop `lessonBlessMedia` and Safari plays the first video and silences the rest; drop
  `#playlistBar` from the playback blocker's exceptions and ⏭ cannot be pressed during a replay.
  And write a `title` or a `viewport` when there is none, and an untitled lesson's attachment is
  no longer what every older one is.
- After touching **🎥 the lesson camera and microphone** (`lessonDev*`, `lessonOpenModal`,
  `lessonCloseModal`, `lessonGetMedia`, the camera branch of `lessonStart`, `lessonLiveCam`,
  `lessonMedia`, `lessonCamWin*`, `LESSON_VIDEO_LIMIT`, `LESSON_BYTES_SLACK`, `MAX_VIDEO_BYTES`,
  or the finalizer's `reader`), run `node --test tools/recording-camera-tests.mjs
  tools/recording-audio-tests.mjs`, `node tools/recording-core-tests.mjs`,
  `node tools/recording-ui-tests.mjs` **and** `node tools/camera-check.mjs`. Every failure is
  silent. Open the recording's devices before the window has let go of its preview and an iPad
  silences the recording's own microphone. Let any route out of the window skip `lessonDevClose`
  and the camera light stays on over the class. Resolve a remembered camera by anything but
  id-then-name and a lesson is filmed from the wrong lens; call a device missing from a list the
  browser has not named yet and the teacher's camera turns itself off on every first visit. Drop
  the `camFor` / `micFor` check and a failing camera is reopened on every device event. Fall back
  to voice only when the camera will not open and a teacher records an hour believing they are in
  it. Put the raw microphone into the recorded stream beside the mixed one and "nothing else" is
  gone. Read the replay's time from both media elements and the writing follows the wrong one.
  And let `MAX_VIDEO_BYTES` drift below `LESSON_VIDEO_LIMIT`, drop the slack, or put back the
  flat step bound, and a long video lesson is refused at the moment it is being saved.
- After touching **✍️ the stylus guards** (`DRAG_SLOP_PX`, `dragStarted`,
  `selectToolForEdit`, the `isDrawTool` test on the `dblclick` fallback, the
  `e.button > 0` line in `pointerdown`, the `cx`/`cy` on any grab, or the
  threshold in `applyLassoMove` / `resizingSel` / `draggingSel`), run
  `node --test tools/writing-tests.mjs` **and write on a page with a stylus**.
  Every failure here is silent and the page goes on drawing. Let the `dblclick`
  fallback run for a drawing tool again and two quick marks on existing ink turn
  the pen into the select tool, so the next stroke MOVES the writing — with the
  toolbar still showing the pen, which is why it reads as the app going mad
  rather than as anything reportable. Let `enterEditMode` switch the tool and
  the same thing arrives through the other door; it was never what made the
  resize handles work, so nothing is bought by putting it back. Drop the drag
  threshold and the act of SELECTING a stroke nudges it out of place, because no
  pen taps perfectly still. Measure that threshold in PAGE units and it is a
  hair when zoomed in and most of a centimetre when zoomed out, so a tremor
  moves the ink on one worksheet and a deliberate drag does nothing on the next.
  Hang the undo push on crossing the threshold rather than on a real translate
  and every tap costs a Ctrl+Z that undoes nothing. And go back to testing
  `e.button` for a MOUSE only and the pen's barrel button — which sits exactly
  where the fingers grip — abandons the stroke being written and starts a fresh
  gesture under the hand, carrying the same pointerId, so the one-pointer guard
  never sees it.
- After touching **🧠 the cross-app corpus** (`cerEdits`, `styleEditsAll`, `styleProfilePick`'s
  subject step, `styleSamplesIn`'s `any:` branches, `styleDistilAll`'s subject buckets,
  `STYLE_NOTE_SYS` / `styleReadLessonReply` / `styleFactNoteFor` / `styleWriteFactNote`,
  `styleLessonGroups` / `stylePromoteLesson`, `_styleProfileBits`'s marking branch, the `g` /
  `bucket` / `pAt` stamps, `answerKeyToPage`, or `calibSave`), run `node tools/notes-tests.mjs`.
  Every failure is silent and every app goes on answering fluently. Serve `styleEdits()` instead
  of `styleEditsAll()` and a correction made in the Science portal reaches nothing here while its
  panel says it was learned; WRITE `styleEditsAll()` back and the portal's records exist twice.
  Let a fact correction become a style lesson and "say 42 g" is obeyed on every question; let it
  become guidance and the same. Hand `p.markingStandards` to a mark again and a machine's guess at
  a standard decides thirty children's marks. Skip the subject bucket and a thin level is answered
  in the maths-flavoured global voice. Score a generation made without the style as grounded and
  the split lies in the direction that says the feature works. Place a key row without
  `styleNoteGenerated` and the biggest surface in the app is back to never learning. And let the
  calibration questions be grounded in the answers and the corpus fills with its own echo.
- After touching **🎙 the split between recording and helping** (`voiceLive`,
  `voiceTeacher`, `voiceContextOK`, `voiceSyncBtn`, `voiceRoleChanged`,
  `answerKeyPageContext`, `voiceTypedContext`, `voiceContextLine`,
  `voicePageBackground`, `voiceDelegate`, `voiceStart`, `voiceRelease`,
  `voiceStop`, `voiceToggle`, `#voiceAiBtn`, `#voiceBar`, the `.barStack`
  rules, or anything in the recording section that touches audio), run
  `node tools/recording-ui-tests.mjs` and `node --test
  tools/voice-context-tests.mjs tools/check-latency-tests.mjs`. Wire the
  helper's remote stream back into `lessonCapture.destination` — or put the
  checkbox back on the recording dialog — and the AI is answering into the one
  artefact a class watches, which is only ever found on playback, after the
  lesson. Share one microphone between them and stopping a recording deafens
  the helper mid-answer. Stop the helper on a page or worksheet change and it
  is a helper nobody switches on; DON'T stop it on an account change and a
  live microphone and the teacher's own AI carry across to the next person on
  the device. Render every page's cards per spoken question and the answer
  arrives after the moment has passed; let a card that will not render throw
  and a question that could have been answered from the page comes back "I
  could not check the worksheet". And rename `answerKeyPageContext` to
  something `voice*` and the next person deletes it with this feature, taking
  the teacher's own worked answers out of every mark a student is given.
- After touching **⏱ live voice's length** (`IDLE_MS`, `KEEPALIVE_MS`,
  `SPEECH_RE`, `speechHeard`, `keepAlive`, `LIMITS.leaseSeconds`, the
  `keepalive` action, `renew`, `reload`, `closeExpired`,
  `LessonReplayCore.limits.duration`, `LessonAudioFinalize`'s `MAX_MS`, or
  `recFmtTime`), run `node --test tools/recording-live-tests.mjs
  tools/recording-core-tests.mjs tools/recording-audio-tests.mjs` **and**
  `cd functions && node --test test/*.test.js`. Every failure here is quiet and
  costs either a lesson or money. Drop the keepalive and an abandoned tab bills
  a live call until the provider gives up, with nothing on any screen to say so
  — that is what the clock used to prevent, and it is the whole reason "remove
  the limit" is not a one-line delete. Drop the silence stop and the same is
  true of a tab somebody simply left open. Reset the idle clock on punctuation
  and a noisy empty room holds a session open for ever; stop resetting it on a
  delegation and a session ends mid-answer. Let `closeExpired` skip its re-read
  and a heartbeat landing mid-sweep ends a call the teacher is still speaking
  into. Let `renew` recreate a swept lease and a closed call counts against the
  concurrency ceiling for good. Put the recording's ten-minute cap back and the
  live session still dies at ten minutes while every screen says it will not.
  And let `LessonAudioFinalize`'s `MAX_MS` drift below the replay core's and a
  long lesson is refused at SAVE time, which costs a teacher the whole hour.
- After touching **🐾 the deliberate mistake** (`annHoldsMistake`, `annsHoldMistake`,
  `MISTAKE_ANIMALS`, `mistakeAnimalNormalize`, `aiMistakeGenerate`, `mistakeClear`, the gate in
  `styleHarvestTyped` / `styleCollectEdits` / `autoLearnWorthReading` / the vision harvest /
  `runAnswerKey`, or any NEW path that reads a text box's words), run `node tools/notes-tests.mjs`.
  Every failure is silent and the app goes on answering fluently: drop the gate from any one of the
  five learning paths and "the ice gains heat and freezes" — written wrong on purpose — is learned as
  the teacher's own answer, distilled into their style, filed in the notebook as a key fact or
  printed on the answer key, from a button whose whole point was to be wrong. Let the predicate
  accept an animal off the list and a stray field silences a learning path; let the generator call
  `styleNoteGenerated` and every deliberate mistake becomes a "correction" the moment the box is
  saved. And let the list drift from the one in `polymathlc/cer` and `polymathlc/scan` and the same
  mistake wears a different animal in each app.
- After touching **🖼 the image engine** (`OPENAI_IMAGE_DEFAULT_MODEL`,
  `OPENAI_IMAGE_MODELS`, `OPENAI_IMAGE_25_RE`, `OPENAI_IMAGE_SUPERSEDED`,
  `openAiLiftImageModel`, `getOpenAiImageModel`, `_imgQualityFor`,
  `aiImageEngineSetting`, `imageEngineOrder`, `_imgRouteFault`,
  `_imgFidelityFor`, `_imgSizeField`, `_isUnsupportedImageParam`,
  `window.askOpenAiImage`, the `window.askGeminiImage` bridge, the **Pictures**
  radios, or the `imageEngine` / `imageModel` fields in `saveAiEngineToCloud`
  / `loadAiEngineFromCloud`), run `node tools/image-engine-tests.mjs` and
  `node tools/notes-tests.mjs`. A picture comes out whichever model drew it, so
  every failure here is silent. **Gate the ChatGPT route on `openAiOn()` again
  and the text engine radio decides who draws**, which is the fault this
  replaced. Return a `null` picture from the bridge instead of throwing and
  the SVG fallback is never reached — a blank card. **Send `input_fidelity` to
  the 2.5 family and every edit is refused and drawn by Gemini**, with only the
  green box to say so. Mark the key down on a 400
  about the picture and one refused prompt closes ChatGPT Images for ten
  minutes. Lift the device without lifting the RECORD and the next sign-in puts
  `gpt-image-1` straight back. Fold `max` down to `high` again and the
  builder's top quality is a picker that changes nothing. And let a stored id
  the dropdown no longer offers reach the API and every picture is a 404 with
  nothing on screen to say the id is merely out of date.
- **An AI note card is 85% TRANSPARENT, on screen and on paper** (v1.79.0,
  `AI_NOTE_ALPHA`). A card is parked over the question it is teaching, so its
  body, heading, border and spine are painted at 15% and the printed words read
  through it — only the card's own text and its heading buttons stay solid. The
  alphas live in TWO places, the `.aiNoteCard` / `.aiNoteHead` rules and
  `drawAiNoteOnPdf`'s three `drawRectangle` calls, and nothing checks that they
  agree: change one alone and the card is see-through on screen and prints as a
  white block over the question, which is only ever found in front of a class.
- After touching **the syllabus window** (`SYLLABUS_TOPICS`, `sylIndex`,
  `sylWords`, `SYL_STOP`, `sylSearch`, `sylGroup`, `sylMark`,
  `renderSyllabus`, **or any `.syl*` / `.modalCard.sylWide` rule**), run
  `node tools/syllabus-tests.mjs`. It is a reference a
  teacher looks a term up in mid-lesson, and every way it goes wrong is quiet:
  an OR match returns half the syllabus, which is the same as returning
  nothing; a matcher that stops reading the keywords makes *evaporation* find
  only the sections that spell it out; marks and hits that disagree either
  speckle the page with meaningless highlights or hide why a section came up;
  and marking BEFORE escaping writes the syllabus into the page as markup.
  The CSS half is quieter still: put `display: flex` back on `.sylList` and the
  topics shrink to fit instead of overflowing, so the window looks full, every
  topic is clipped by its own `overflow: hidden`, and there is nothing to
  scroll to — which is exactly how it shipped.
- **The Gemini model is `AI_MODEL` and its thinking floor is `AI_THINK_MIN`, and the two move
  TOGETHER** (v1.66.0). Every model has its own thinking scale, and a level it does not know is a
  **400 INVALID_ARGUMENT on every AI feature in the app** — not a worse answer, no answer at all.
  `gemini-4-neon` and `gemini-3.8-flash` take `low` / `medium` / `high` and, like 3.7 before it, **rejects the
  `"minimal"` 3.6 accepted**,
  exactly as 3.x had already dropped 2.x's numeric `thinkingBudget`. So the floor is a named
  constant, `askGeminiDirect`'s retry steps down to it (retrying the floor *at* the floor would
  just re-send the request that was refused), and `AI_NOTE_QUALITY`'s four steps have to stay four
  real steps — Quick and Standard both landing on `low` is a picker offering a choice that changes
  nothing. `polymathlc/cer` carries the same pair; keep the two in step.
- After touching **the style corpus, the edits or the rebuild** (`styleSampleKey`,
  `styleSlotOf`, `styleUpsert`, `styleDropSlot`, `stylePruneDoc`,
  `styleWorthLearning`, `styleNoteGenerated`, `styleCollectEdits`,
  `_styleEditRatio`, `_styleWords`, `styleFitReport`, `styleEditRules`,
  `styleEditsFor`, `styleBucketKey`, `styleProfilePick`, `styleExemplarsFor`,
  `_styleProfileBits`, `styleProposeProfile`, `styleGenUnder`,
  `styleRefineProfile`, `styleCleanProfile`, `styleGapOf`, `styleDistil`,
  `styleDistilAll`, `styleDistilDue`, `styleHarvestAllowed`, `styleSavedLabel`,
  `styleAnnounceSaved`, `styleRecentEdits`, `styleDistilDue`, `editsLearned`,
  the harvest call in **`autoSave`** or **`performSave`**,
  or `aiGrounding`'s `opts.q`), run `node tools/notes-tests.mjs`.
  **Stop serving the raw corrections and a correction stops taking effect
  until 25 more answers have gone by** — stored, reported as learned, and
  ignored, which is exactly how this was reported twice; put the
  `if (!p) return ''` back in `styleBlock` and a teacher's very first
  correction reaches nothing at all; let either leak into MARKING and the
  marker has been handed the answer; and read `edits.length` instead of the
  monotonic counter and the rebuild stops firing once the corpus is capped.
  **Take the harvest off the auto-save and the learning silently stops** —
  the manual Save dialog is pressed once per worksheet and nothing on any
  screen reports the difference, which is exactly how it shipped broken; run it
  before `writeAnnotations` resolves and the app learns from saves that failed;
  drop the practice gate and a CHILD'S answers are learned as the teacher's own;
  announce a write Firestore refused and the button claims an upload that never
  happened; and put the word floor back in front of a known question and every
  maths answer is thrown away for being short. Every failure here is silent and the app goes on
  answering fluently. Key a sample on identity alone again — anywhere, including
  a path added next month — and the corpus keeps first drafts for ever and
  throws away every correction, which is the bug this release exists for, and it
  looks from the inside exactly like a feature that works. Skip the supersede
  and a revision is filed BESIDE the draft, so the model learns the teacher
  writes both ways. Forget the legacy re-key and every old sample gets a second
  copy. Let a heading, a label or a one-word answer back into the corpus and the
  model describes furniture as a habit. Let a full stop count as a rewrite and
  every tidy-up is filed as a correction with no lesson in it; let an edit the
  teacher undid stand and it teaches a lesson they took back. Hand the
  exemplars, the retrieved answers or the corrections to MARKING and the marker
  has been given the answer. Serve one profile for every level and subject and
  it is the average of everything, which sounds like nobody — and let a
  four-answer bucket serve its own profile and it is noise. Drop the verify step
  and a rebuild can quietly make the profile worse, which nothing on any screen
  would show; render the profile a second way in the verifier and the thing
  being checked is not the thing being shipped.
- After touching **the note budgets, the live notebook or the style counter**
  (`notesFairShare`, `notesJoinField`, `notesDedupe`, `notesTrimTo`,
  `notesLedger*`, `NOTES_GUIDE_CHARS` and the other pots, `loadTeachingNotes`,
  `notesDetach`, `stopTeachingNotes`, `notesLiveRepaint`, `styleEnsure`'s
  `learned` / `profileLearned`, `styleDistil`'s empty-profile guard, or
  `UNGROUNDED_BY_DESIGN` in the harness), run `node tools/notes-tests.mjs`.
  Every one of these fails silently and the app answers fluently either way.
  Turn a pot back into a `.slice()` over the joined notes and the teacher's
  SECOND standing instruction reaches no prompt at all while sitting in the
  window looking obeyed. Go back to a one-shot read and a rule typed in another
  app never arrives, on a screen that looks perfectly current. Compare
  `samples.length` against the last distil again and the style profile freezes
  for good the day the corpus fills up. And let an empty reply replace the
  profile and every prompt in the app is grounded on nothing until the next
  refresh, which may never come.
- After touching **teaching notes or the style training** (`aiGrounding`, `notesBlock`,
  `styleBlock`, `notesRelevant`, `styleAddSamples`, `styleHarvestTyped`, `notesCardHtml`,
  `noteSourceLabel`), run
  `node tools/notes-tests.mjs`. It loads the REAL section out of `index.html` and runs it against
  stubs. Every failure here is silent — a digest that comes back empty is just an ungrounded
  prompt, and nothing throws.
- After touching **➕ the blank page, 📎 the pasted picture or 🗑 the page
  delete** (`buildPagesFromBytes`, `blankPdfBytes`, `addBlankPage`,
  `BLANK_PAGE_W`, `PASTE_NOTE_KIND`, `pasteGoesToWorksheet`,
  `pasteImageOntoPage`, `pastePicBox`, `picFitRatio`, `imageRatio`,
  `pasteImagesFromClipboard`, `shrinkImageDataUrl`'s quality argument, either
  PDF path's `'paste'`, the image branch of the drop handler, `annLocked`,
  `annNoteMin`, `annPastePic`, `annNoteMinW` / `annNoteMinH`, `PASTE_MIN_PX`,
  `pastePicNode`, `renderPictureBar`, `togglePictureLock`, `removePictureAnn`,
  `annsAfterPageRemoved`, `starsAfterPageRemoved`, `historyAfterPageRemoved`
  or `deletePage`), run `node tools/blank-page-tests.mjs` **and**
  `node tools/picture-check.mjs`. **The browser one is not ceremony**: every
  source-level pin here passes on a build where the picture never picks up or a
  corner never scales it, because each of them asks what the source SAYS — the
  dead-corner fault v1.102.1 fixes is exactly what it caught.
  Every failure here is silent and the page still appears: **stop re-uploading
  the PDF and the new page exists in one tab and in no saved worksheet**, so
  every picture put on it is an annotation pointing at a page that is not
  there the next morning — and nothing on any screen ever mentions it. Show
  the page before the upload and a refused write is found out about only once
  there is work on it to lose; leave a page on screen that could not be
  stored and the teacher writes on it and loses the lot at the next sign-in.
  Write a second page builder and the zoom, the thumbnails or the overlays
  come back on one path and not the other — drop `renderAllOverlays` from the
  builder and every annotation on the worksheet disappears off the screen the
  moment a page is added, while still sitting in the array and still being
  saved. Insert a page without remapping later annotations, stars and history
  or invalidating the answer key and the later pages silently go out of sync. Make the picture a new
  annotation TYPE and it has to be taught to nine places; miss it out of
  either PDF path and it prints as an empty box with a heading; put its kind
  into `AI_NOTE_KINDS` and it becomes a fifth tile in the ✨ Generate chooser
  that cannot be generated. Let a paste be claimed while the teacher is typing
  and the picture lands on the worksheet instead of in the box they were
  filling in, which is the one way this is worse than not having it. And let
  `pastePicBox` size off anything but the picture's own ratio and every
  pasted picture is letterboxed — or taller than the paper, which cannot be
  dragged back into view. Take the projection out of `picFitRatio` and go back
  to whichever axis travelled further, and a wide picture pulled straight in
  along its long edge does not move at all: the height never changed, so the
  scale never changes and **the corner reads as a handle that does nothing** —
  which is exactly how v1.102.0 shipped. Take the SMALLER instead and the same
  corner refuses to grow it. Drop the floor's own ratio and a picture dragged
  down to nothing comes back a square. And write that arithmetic a second time
  at either call site and the two apps — which share it byte for byte — drift
  apart on the one thing a teacher can see happening under their hand. **The FRAMELESS half fails silently in both
  directions**: let `aiNoteCardNode` build the card before it asks
  `annPastePic` and the heading, the border and the spine are back over the
  printed question; leave the paste arm out of `drawAiNoteOnPdf` and it is
  frameless on screen and prints with a heading band, which is only ever found
  with the sheet in front of a class; STRETCH it in either renderer instead of
  fitting it and every picture pasted before the frame came off prints 18 points
  too tall; drop `img.draggable = false` and a mouse drag on the picture starts
  the browser's own drag of the image file instead of moving it. And on the
  LOCK: miss any one of the five `annLocked` guards and the lock is a button
  that does nothing on that surface alone — the eraser's is the one that costs
  the picture, because rubbing a stroke off it takes it with it; make a locked
  picture unselectable and the 🔓 can never be reached; make it undeletable and
  it can never come off the page; and write `locked: false` rather than deleting
  the flag and every picture carries it on every auto-save for ever.
  **The DELETE half is quieter than any of it**,
  because a renumbering that goes wrong still renders: stop shifting the
  annotations after the deleted page and every mark on the rest of the
  worksheet is one page out, on a sheet that looks perfectly ordinary until it
  is printed; leave `redoStack` unshifted and ↷ puts a stroke back on a page
  it was never on; leave the stars unshifted and the ⭐ is on the wrong
  thumbnail; and keep the answer key and a teacher marks a class off page
  numbers that no longer exist. Mutate an annotation in place rather than
  copying it and every undo snapshot still holding that object shifts it
  again. Drop the re-upload and the page is gone here and still there in the
  morning; allow the LAST page to go and the worksheet has nothing to render
  or save; and allow it in practice mode and a child's attempt is renumbered
  while the teacher's parked answers are not, which cannot be told apart
  afterwards.
- After touching **the line styles, the arrowheads or the brace**
  (`ANN_DASH_STYLES`, `annDashName`, `annDashPattern`, `annHeads`,
  `annHasHeadAtStart`/`annHasHeadAtEnd`, `arrowHeadPoints`, `braceDepth`,
  `bracePoints`, `dashPolyline`, `syncLineStyleCtl`, `setLineDash`,
  `setLineHeads`, or any of the three renderers' line / brace branches), run
  `node tools/line-style-tests.mjs`. Every failure here is silent and the
  sheet still prints: a pattern that comes back null draws a solid line with
  nothing anywhere saying the teacher asked for dotted; barbs read off the
  wrong end put the arrow the wrong way round in a diagram that still looks
  like a diagram; a `heads` fallback that stops reading the TYPE takes the
  point off every arrow on every worksheet already saved; and a brace whose
  perpendicular loses its sign draws a wave. The three renderers are checked
  against the file itself, because the one that gets forgotten is always the
  PDF — and a dotted line that prints solid is only ever found in front of a
  class.
- After touching **📚 learning as you go** (`autoLearnAllowed`, `autoLearnWorthReading`,
  `autoLearnSig`, `autoLearnMergeInto`, `autoLearnMergeLines`, `autoLearnMergeWords`,
  `autoLearnQueuePage`, `autoLearnWatch`, `autoLearnPump`, `autoLearnRunJob`, `autoLearnReset`,
  `autoLearnFlushCurrent`, `AUTO_READ_SYS`, or the hooks in the scroll rAF / `loadPdf` /
  `stopTeachingNotes`), run `node tools/notes-tests.mjs`. Every failure here is silent and the
  notebook goes on filling: let the gate slip and a CHILD'S practice attempt is learned as the
  teacher's own, which is the one thing in this app that cannot be told apart afterwards. Let it
  write a `markingStandards` or a `guidance` and a rule nobody typed starts deciding how a class is
  marked. Stop deduping and one worksheet writes the same fact ten times, which reads to the model
  as emphasis and eats the pot every other note shares. Hash the text by its LENGTH and a
  correction of the same length is never re-read. Skip the signature on a page that taught nothing
  and every cover sheet is paid for again on every visit. Reset the queue on a worksheet change and
  the flush is a no-op, so the last page anybody worked on is never learned; fail to reset it on an
  account change and one teacher's page lands in the next person's notebook. And drop the single
  retry timer and every queued page arms its own, all of them re-arming each other.
- After touching **the student roster** (`STUDENT_LEVELS`, `STUDENT_SUBJECTS`,
  `levelSubjects`, `subjectOkForLevel`, `profileSubject`, `profileComplete`,
  `fillStudentSubjects`, `renderProfileLevelChips`, `renderProfileSubjectChips`,
  `saveStudentProfile`, `studentAdminRow`, `managedStudentForm`, or
  `canSeeDoc`), run `node tools/profile-tests.mjs` — and ship the same change
  to `polymathlc/tutor`, which shares the collection. Every failure is silent
  and looks like a teacher who has not uploaded anything: a P3 pupil tagged
  Mathematics matches no worksheet ever again, a stored subject read raw hands
  them the maths worksheets the centre does not teach them, and a level moved
  on the admin row without its subject leaves exactly that pair behind.
- After editing `index.html`, syntax-check the script block, e.g.
  `python3 -c "import re;open('/tmp/c.js','w').write(re.findall(r'<script>\n(.*?)\n</script>', open('index.html').read(), re.S)[-1])" && node --check /tmp/c.js`
- Commit messages and pushed artifacts must not contain the model identifier.
