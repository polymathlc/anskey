# Anskey — PDF worksheet annotator

Single-file web app (`index.html`) for annotating PDF worksheets, backed by
Firebase (Auth + Firestore + Storage, project `mathgen--app`).



## 👨‍👩‍👧 v1.269.0 — One parent login, several children

- A parent whose account has two or more children (for example Louis and Miya) now sees their names at the top of Ans Key. Tap a name and Ans Key becomes that child: their level and subject, their worksheets and their name.
- In the live class, "Who are you?" shows **Joining for** with each child's name. Tap one and the child joins the lesson under their own name.
- The pick is remembered on the device. Opening Answer Keys from My Polymath opens on the child picked there.
- An account with one child sees nothing new. Reload Ans Key once to get it.

## 📸 v1.268.0 — Screenshot a question and ask the class in one press

- A new **📸 Ask** button sits just under **Hide toolbar** on the worksheet (teacher only). During a live class it is blue: press it, drag a box round the question, and Chung GPT reads it and sends it straight to the students.
- It uses whatever you last set in the live class's Ask tab (✨ AI send): the question type, your instruction, whether students see the screenshot, "let me check it before it goes out" and any students you picked. Nothing is set up twice. Hover the button to see what it will use.
- Esc, a tap without a box, or a box over no page sends nothing and says so. If Chung GPT cannot read it, it says why and sends nothing. A double-click starts one ask, never two, and never cancels the box. With no class running it just tells you to start the live class first.
- Reload Ans Key once to get it.

## 🛟 v1.266.0 — The live class starts even when Google's security check fails

- On Saturday 19 Dec the live lesson would not launch: Google's App Check (reCAPTCHA) answered "AppCheck: 403" and the class server turned everyone away. The live class and saving its recording now carry on when that check fails. Students still have to be signed in, and only the teacher's verified account can start the class or save the lesson.
- Reload Ans Key once to get it.

## 🧩 v1.265.0 — A lesson whose recording split is posted as one video

- When the connection drops in a live class, the recorder starts a new recording, so the lesson used to reach students as two (or more) videos. Now Ans Key spots the parts of one lesson (same lesson time, same day, close together, each over 2 minutes) and the cloud joins them into **one video** (`ansKeyLessonJoin`, `functions/lesson-join.js`: ffmpeg remux, no re-encoding, so an hour joins in seconds; the clock runs on through every part and the file can be scrubbed).
- The joined video replaces the parts on the class's worksheet, in Polymath Online and on the video list. The parts stay in 🎥 Live class → Recordings, marked as joined.
- The approval rules are unchanged and apply to the **whole lesson's** length: over an hour is sent, 30 minutes to an hour waits for ✓ Approve in Polymath Online (unless every part was already approved, then that approval carries over), under 30 minutes is not sent. A part's own waiting request leaves the approval list.
- It happens on its own: right after a part finishes uploading, and on every teacher visit for the last fortnight's classes (so recordings made before this version are joined too). If the join fails, the parts stay as they were and it is tried again later.

## 🎡 v1.261.0 — The name wheel's points count towards the class mission, Quick fight on or off

- With **Quick fight off**, points given from the name wheel in a Lesson slot now go through the same saved award as Quick fight: the marks, the award history, the school boss damage **and the class mission** (the 7-in-a-row streak and its +5 class prize) are saved together, once. Before, a correct answer with Quick fight off never moved the mission.
- Each spin is one question: extra points for the same answer still save, but the streak only moves once per spin. An **incorrect** reset applies only to the question it was asked on, so a late reply can never wipe a newer streak, and a retried award never counts twice.
- The question a tab was asking survives a reload, and the marks on screen are reconciled with the server when another award landed meanwhile.

## 🎯 v1.260.0 — The class link opens only the live class, full screen

- A child who comes by the class link (polymathlc.com.sg/live → Join, a personal link, a PIN or a trial link) now sees **only the class**, filling the screen, from "Opening your live class…" through the waiting room, "Who are you?", the lesson and the end. Ans Key behind it is hidden and cannot be pressed.
- Every lesson control stays (mic, camera, hand, answers, messages, the bar's Leave). The four window sizes and the move handle are gone for these children, because there is nothing behind the class to go back to.
- **The way out:** a red **Leave** button at the top right, always there. Leaving shows "You have left the class" with **Join the class again** and **Exit** (back to polymathlc.com.sg/live).
- Unchanged: the teacher's window (even by the link), demo students, and a child who presses 🎥 Live class inside Ans Key.

## 🔑 v1.258.0 — A question Chung GPT writes in class is marked with its own answer key

- Zhi Kai (16 Dec 2026): "When I regenerate a question with AI from a worksheet screenshot and send it to students, correct answers are marked wrong because the answer key/marker uses the old screenshot instead of the new question." The worksheet asked for the smallest whole number that rounds to 91,000; Chung GPT's new question asked for 74,000, and 73,500 was marked wrong against the printed 90,500.
- **Why it happened**: when marking, Chung GPT was shown the screenshot as "the question as printed" and the page's printed answer key, and told that key wins. When writing the new question it was also told its answer "must agree" with the page's key.
- **Now**: a question that is not the printed one (MCQ, open-ended, fill in the blanks and true or false designs, and ⚡ Auto when an instruction such as 🔢 Change the numbers, harder, easier or ask why changes it) is a **rewritten question**. Chung GPT works out the answer for the NEW question and that becomes its key: the right option, the accepted answers, the model answer and, for an open question, its short final answer ("73,500"). The key stays on the teacher's device.
- **Marking** a rewritten question uses only its own key. The page's printed key is not sent, the screenshot is described as where the question came from (and not sent at all when the class never saw it), and a last rule overrides "the worksheet wins".
- The ✨ message says the key ("Sent as Open-ended … Its own key: 73,500."), and the board shows "🔑 Marked with its own answer key, not the worksheet's: 73,500".
- Questions read as printed, your own questions, hidden answers and questions from earlier lessons are marked exactly as before.

## 🙋 v1.255.0 — Guests ask to join and the teacher lets them in (no more password)

- Zhi Kai (16 Dec 2026): "Have a pop up to request signing in rather than have a password. When students use live lesson I will have a pop up that shows that someone is requesting to join if they never use log in. They enter their name then click request entry then click approve." Then: "Just scrap the password system."
- **The child** (no login, on 🏫 Centre guest sign-in) taps their name — or ➕ types it with a level — and presses **🙋 Request entry**. The window says **"Waiting for your teacher…"** and checks every few seconds. **Cancel request**, ✕ or Escape takes the request back.
- **The teacher** gets a **🙋 Asking to join** pop-up at the top right of Ans Key, above everything (the live lesson window included): each child's name, whether the name is on this class list / a make-up / added earlier / a new name, the level and how long ago they asked, with **✓ Let in** and **✕ Decline**, and **✓ Let all N in** when several ask at once. ▁ folds it to a pill (it opens again when another child asks), 🔔 / 🔕 is a soft chime, and the tab title shows how many are waiting.
- **✓ Let in**: the child's device is signed in as before (their own roster account, marked here; or a name added for the day). **✕ Decline**: the child is told, and pointed to Google sign-in if learning online. Nobody answers in ten minutes: the child can Ask again.
- **The 🔑 guest password is gone** (the 3131 default, the teacher's own, "Remember on this device until tonight" and its day tickets, the wrong-password counter, and the 🔑 box in 🎥 Live class options). The "Where are you right now?" question is gone too — the teacher's yes is now the gate.
- Kept from v1.250.0: the start screen's two doors (💻 **Online or at home** → *Sign in with Google*, the main button; 🏫 **In class at the centre** → *Centre guest sign-in*, "You ask, and your teacher lets you in"), the window title **🏫 Centre guest sign-in**, and its amber strip "Only for students sitting in class at the Polymath centre. Learning online or at home? Sign in with Google instead."
- Server: the `guest` action has `request` / `wait` / `cancel` (and refuses the old password `enter` / `add` with "reload"); the teacher's `guestreq` action lists, approves and declines. Only the device that asked can collect a yes, once. Deployed by the functions workflow on merge.

## 🖥 v1.253.0 — Share your entire screen, a window or a tab, and switch while sharing

- Zhi Kai (15 Dec 2026): "when I share screen, they do not allow me to select the screen. There was a missing button to select that screen." The big Share buttons asked Chrome for this tab only, so Chrome showed "Share this tab?" with nothing to choose.
- **Every Share button now opens a Share menu**: 📄 **Worksheet only**, 🖥 **Entire screen**, 🪟 **A window**, 🗂 **Another tab**. Chrome then lets you pick the exact screen, window or tab. The page's big "🖥 Share worksheet ▾" button and the live window's "🖥 Share ▾" both open it.
- **🔁 Switch while sharing**: beside 🔴 Sharing, 🔁 Switch opens the same menu with what the class sees now marked, so you can go from the worksheet to your whole screen (or back) without stopping. The class keeps seeing the old share until you have picked the new one, so cancelling Chrome's window changes nothing. ⏹ Stop sharing is in the menu too.
- 🔁 Switch and 🖥 Screen / window / tab now stay on the Small window.
- On a Mac, if "Entire screen" or "Window" is empty in Chrome's window, the menu (and the message after a refusal) says how to turn on Screen Recording for Chrome in System Settings.

## 🪟 v1.249.0 — The live lesson window: move it, resize it and fold it at every size

- Zhi Kai (12 Dec 2026): "Live lessons I still cannot minimise and resize the small rectangle that shows the interface for interacting with students etc and gallery and unmute etc still not instinctive. Revamp".
- **Four sizes, named in words on the title bar**: ▬ **Bar** (one slim strip), ▭ **Small**, ▢ **Window**, ⤢ **Full screen**. The one in use is lit. Escape folds a live class to Small. A double-click on the title bar toggles full screen.
- **Every size moves.** Drag the title bar (or the ⠿ handle) with a mouse, a pen or a finger; the window never leaves the screen and snaps flush to an edge. Before, the small window was pinned to the corner.
- **Every size resizes** from any edge or corner (the Bar from its ends). The corner grip is bigger and finger-sized on an iPad. Arrow keys on ⠿ move it, Shift+arrows resize it. Small, Window and Bar each remember their own place and size on the device.
- **The Bar** keeps what matters on the strip: 🎤 Mute / 🔇 Unmute, 🔴 Sharing, ✋ hands up, 💬 new messages and ▢ Open. A tap on it opens the class back to the size it was.
- **The controls are grouped and in words** (YOU · SHARE · VIEW · STUDENTS): 🎤 Mute / 🔇 Unmute and 📷 Stop video / 🚫 Start video say what a press will do, 🔇 Mute all, a "Can unmute / Can’t unmute" switch, ✋ hands, 💬 Message, 👁 Student view, and End class on its own. The less used ones (each student's controls, Transcript, Zoom sound, reactions, the side panel, Settings) are in **⋯ More**.
- **👥 Gallery | Speaker**: Gallery shows every student the same size; Speaker shows one student big (whoever is talking, else a hand up) with the rest in a strip, and 📌 Pin big keeps one there. The buttons on each student tile now have words when there is room (Mute, Let talk, Cam off…).
- Students get the same frame: their bar says 🎤 Mute / 🔇 Unmute, ✋ Raise hand, 💬 Teacher, and "👩‍🏫 Teacher big | 🔳 Everyone" on the video.
- The Student view now takes at most about half of a small stage, so the tiles beside it keep room for their buttons.

## 🖥 v1.248.0 — In a live lesson, the reminder is "share your worksheet"

- Zhi Kai (12 Dec 2026): he forgot to share his worksheet in a live lesson for a long time, and the live lesson is recorded anyway, so the "Not recording" reminder is the wrong one there.
- While a live lesson is open on the teacher's device and the worksheet is not shared, a large blue card comes up over the page a minute after the lesson starts (or a minute after a share stops): **Worksheet not shared — Your class can’t see your worksheet.** It pulses so it is hard to miss.
- **🖥 Share worksheet** on the card starts the same share as the header's Share button. **Hide** puts it away for three minutes. **☐ Ignore for this lesson** stops it until the next lesson.
- Outside a live lesson the "Not recording" reminder works exactly as before.

## 🪪 v1.247.0 — A student's live class name is their own account's name

- Zhi Kai (12 Dec 2026): a student called Javen joined the live class as "Jayven Lim Zhi Qiang". The name came from the /office list, and whichever name on that list got confirmed (a name the device remembered, a suggestion, a personal link left on a shared iPad, or a wrong tap) became the name in class.
- There is no list to choose from any more. The join card shows one box, already filled in with the student's own account name (their student profile's name, else their sign-in name). They can change it if they want, and press **Join as …**.
- The class (roster) link comes from the account itself: the profile's /office id, or an exact, one-only name match. A student with no linked account joins as a trial under the name they typed.
- The same name is used on the video tile, in messages, in the answers board, in reports and in recordings.
- A personal link or PIN still works, and its card now has the same name box. A link remembered on a shared device that belongs to another child is forgotten when a different account opens it.
- Students should reload Ans Key (or close and reopen it) to get the new join card.

## 🔗 v1.246.0 — Links in live class messages are tappable

- A link the teacher sends in a 💬 message (to one student or to everyone) now arrives as a real link: the student taps it and it opens in a new tab, so a quiz link no longer has to be copied and pasted. The student's toast says "Your teacher sent you a link — tap it in the message box", and the box opens by itself.
- Only http(s) addresses (and bare `www.` ones) become links; a full stop or bracket after a link stays words, and `javascript:`, `data:`, `file:` and links with a password in them stay plain text. The message is still drawn with textContent: nothing in it is ever read as markup. Links open with `rel="noopener noreferrer"`.
- Messages can now be 500 characters (was 300), so a long quiz link is not cut short.
- Fixed: a student's reply stayed in their typing box after it was sent.

## 🖥 v1.245.0 — Share your whole screen, a window or a tab, and the recording records it

- In the live box, **🖥 Screen / window / tab** is now always beside **Sharing**; it is no longer hidden behind ▾.
  Chrome's picker opens on **Entire screen**. You can still pick a window or a tab from the same picker.
- The lesson recording records whatever you share, your desktop included. A shared tab's or window's sound now goes into the recording too.
- **📄 Back to worksheet** returns the class to the worksheet. The class's own voices are never sent back to them.

## 🖥 v1.244.0 — The Share worksheet button is always on the toolbar, and impossible to miss

- Zhi Kai (12 Dec 2026): "Can I check the share worksheet button is still there and is very obvious if not make it so."
- The button beside 🎥 Live class now shows for the teacher all the time, not only once the class is live. Before the
  lesson starts it reads **🖥 Share worksheet** and opens the live class; press it again once live to share.
- It is solid blue with white text, glows softly while the class is live and not yet watching, and turns solid red with
  a pulsing dot while students can see your screen. The share button inside the live window matches.

## 🌐 v1.243.0 — Show any website to the live class, and a share button you can't miss

- Zhi Kai (11 Dec 2026): "If I want to visit another site that is outside the /anskey then students cannot see my
  screen share anymore during live lessons." The live class shares THIS tab, narrowed to the worksheet, so a site
  in another tab never reached the class.
- **🌐 Web page** (header button, and ▾ beside the share button in the live class bar) opens a website INSIDE Ans
  Key, over the worksheet. While you share, the class sees that page — only the page, never the address bar, the
  buttons or the answers — through the SAME share (no new prompt, no gap). 📄 Worksheet or Esc puts it away (a
  🌐 pill brings it back) and the class is back on the worksheet. YouTube, Vimeo and Google Docs/Slides/Drive links
  open in their embed / preview player. Quick buttons: PhET, Desmos, GeoGebra, Polypad, Wikipedia, Maths is Fun,
  plus your recent sites on this device. Moving pages go to the class at 15 frames a second (the worksheet stays 5).
- **🪟 Share a tab** is for sites that refuse to open inside another page (Google search, YouTube's own pages,
  Facebook, ChatGPT, news sites). Those are recognised and the window says so with two steps: open it in a new tab,
  then share that tab. It carries the tab's sound to the class (tick "Also share tab audio"), never this tab and
  never the whole system's sound, so the class never hears itself. 🖥 Back to worksheet returns.
- **The share button is obvious**: a 🖥 Share screen button sits in the page header beside 🎥 Live class whenever
  your class is live, and turns red, "🔴 Students see: worksheet / web page / another tab". The live window's own
  button says 🔴 Sharing, and stays even when the live window is made small (▁).
- **The live window**: drag the divider between the class and the side panel to resize it (remembered on this
  device, double-tap to reset); 🔳 / 🔲 on the bar shows or hides the students' videos in their tiles (names,
  mute, unmute and 💬 message stay). Already there: ▁ minimise, ⤢ full screen, the corner grip, every student's
  🔇 / 🔓 / 📷 and 💬 on their tile, 💬 Message to one or everyone, 🔇 All.
- Zoom's own screen share is a separate app and is not affected; with Zoom sharing your whole screen, the Zoom
  room sees the web page too. Sharing needs Chrome or Edge on a computer (an iPad browser cannot share a screen).

## ⋯ v1.242.0 — The buttons you rarely use are tucked into one "More" menu, and the worksheet gets the room

- Zhi Kai (11 Dec 2026): "numbers 1-18 all hide. dont remove just hide. then give more real estate to the worksheet
  so students can see more. make sure my live lesson etc still works as i have lessons tomorrow".
- A **⋯ More** dropdown now sits at the end of the toolbar. Into it went, as the very same buttons (same shortcut,
  same Ctrl+K search, same role rules): Rune door, Reward, Battle, Hero claims, Live cams, Code window, Delete page,
  Question bank, Read QR, Mindmap, Practice worksheet, Zoom out / in, Hide banner, AI focus, Share view, Answer key
  PDF, Download PDF, Put answer key online, QR code on page 1, Separate classes, Receipts, Consults, and the header's
  Students, 🖼️ Picture, AI Engine and 📚 Syllabus. Nothing was removed.
- Sections with nothing in them for you are hidden, and the ⋯ disappears when nothing inside is for this person.
  The ⋯ is outlined while something inside is on (banner hidden, practice running) and shows a red dot while a
  consult is waiting.
- 🙋 Consults stay on the toolbar for a **student** (their own question box). 📲 Install leaves the **teacher's**
  header only; students still install from the header.
- The header is one slim line now (smaller logo, no subtitle), and the toolbar wraps onto fewer rows, so the
  worksheet is taller on every screen, including the shared one the class watches.
- Box select and Pen select stay inside the Tools menu (they were never on the toolbar, and the Tools button
  shows which of them is on).
- Tested: `node --test tools/*-tests.mjs` and the browser checks (Live class with a real LiveKit server, Wheel,
  Battle, recording, command search, Read QR, install).

## 📸 v1.241.0 — Keep the screenshot from the class, an instruction box you can't miss, a tidier Ask panel

- Zhi Kai (11 Dec 2026): "sometimes the screenshot contains the answer which i dont want. i want additional
  instruction field to be obvious so i can direct the generation of questions. make the interface a lot cleaner."
- ✨ AI send has a **📸 Students see the screenshot** switch (remembered). Off: the AI is told the class will not see
  the picture, so the question carries everything a child needs in words; the teacher still sees the picture on the
  board, marked "🙈 Only you see this picture", and no student's device is ever sent it, by any request.
- The same switch sits on the picture in "✍ Write my own question".
- The **instruction box** is at the top of ✨ AI send, with one-tap phrases (Don't give the answer away, Harder,
  Easier, Use the keywords, Ask why, Change the numbers) that add or take out a phrase and never
  touch what the teacher typed.
- Cleaner: ✨ AI send's settings fold into one "⚙ Settings" line that says what they are, and writing a question by
  hand folds into "✍ Write my own question" (open whenever something is in it).
- Tested: `node --test tools/live-class-tests.mjs tools/live-book-tests.mjs`, `node tools/live-class-check.mjs` (CI).

## 🛋 v1.239.0 — Students can always join early and wait: the live class opens a waiting room by itself

- Zhi Kai (11 Dec 2026): "always allow students to join early to wait for the live lesson without me starting it".
- A child who opens the live class (Ans Key `?live`, polymathlc.com.sg/live, the Live lesson button on /student, a
  trial's own live link) before the teacher has started now walks straight into a **waiting room**: from an hour
  before their lesson to 30 minutes after its start, their visit opens the class for the lesson on the timetable
  (`lobby` action, `lobbyFor`). They see "👋 You're in! Your teacher's video appears here when the lesson starts".
- Earlier than that, "You are early!" counts down to when the waiting room opens, then lets them in by itself.
  Anyone waiting (count down, "not started yet", the lesson-time door) goes in by themselves: "You are Amy Tan"
  presses its own Join after 1.5 s. No refresh, no tap.
- The teacher's Start class walks into the SAME room (even "Start a new class"): nobody waiting is thrown out. The
  start card says "👋 Students are waiting for you" and offers "Close waiting room" (closing one never sends
  catch-up emails). The lesson's clock (late "not joined yet" check) still counts from when the teacher came.
- The lesson-time door is never under an hour now (a saved 10 is lifted to 60; the setting reads 60–120), and a
  class that began as a waiting room keeps its door open. Make-up children whose own lesson is later today, and
  trial children of another class, still wait for their own lesson.
- Attendance: early children are in the LiveKit room, so the register counts them from when they joined
  (participants' joined_at), and the "not joined yet" email is never sent to a child who is waiting inside.
- An untaken waiting room closes by itself 30 minutes after its lesson ends (the next visit settles it; no scheduler).
- A lesson already opened and ended by the teacher today never reopens by itself.
- Tested: `npm --prefix functions test`, `node --test tools/live-class-tests.mjs`.


## 🔤 v1.238.0 — Multiple-choice options wrap inside their boxes in the live class

- A live class MCQ with sentence-long options drew each letter alone in the middle of its box and the option's words
  on one unwrapped line under it, running out of the box, over the next option and off the card. The words now wrap
  inside their own box beside the letter, and each box grows to fit.
- Options longer than a short phrase get a row each (one column), so a child reads a whole sentence rather than two
  words a line; short options ("Iron", "True") stay side by side. The teacher's 👁 Student view draws the same card.
- Cause: every option is a button, and the buttons' `nowrap` + centring and the start card's settings rules (also
  named `.vcOpt` / `.vcOpts`) reached the question card. The card's own rules now beat both.
- Tested: `node --test tools/live-class-tests.mjs tools/option-table-tests.mjs`.


## 🎟 v1.237.0 — Tapping your name lets you straight in, with no sign-up anywhere

- A child who signs in by tapping their name (👋 Guest, a personal link or a PIN) now goes straight into the app.
  What was still asking them to sign up was the shared Polymath enrolment pop-up ("parent's name and email"), which
  treated every name sign-in as a brand-new family. It now recognises the centre's own name pass and stays away
  (polymathlc/cer `student/access-gate.js` v1.3.0, which this page now loads).
- A child in a live class who has not signed in yet is offered 👋 Guest (their name) when they open the worksheets,
  never the "Welcome, tell us about yourself" set-up window.
- `node --test tools/guest-signin-tests.mjs` now fails if the page loads an older gate, if the server mints a name
  uid the gate would not recognise, or if anything but 👋 Guest is offered to an anonymous child.

## 📝 v1.236.0 — Every recording summarises itself, with times you can tap

**What it does.** A lesson recording (⏺ Record lesson) and a 🎥 live class video now carry a short **summary** —
a title, two to four sentences on what was covered, up to five takeaways — and a list of **moments**: each question,
each key explanation, each worked example and where homework was set, with its time. Tap a moment and the recording
plays from just before it.

**Where to find it.**
- **In the replay** (tap a lesson's button on the page): **📝 Summary · 6 moments** on the replay bar opens the
  summary beside the page. The moment playing now is lit as the lesson goes on. Escape closes the panel and leaves
  the replay running.
- **A live class video** (🎥 Live class pill): **📝 Summary** in the video window's title bar.
- **The video page** (the QR code on the printed worksheet, and Polymath Online's lesson videos): the summary sits
  under the player, the same moments, the same tap to jump.

**By itself.** When a lesson recording finishes saving, Ans Key writes its summary in the background from the copy
still on the iPad (nothing is downloaded again) and says when it is ready. When the teacher opens a worksheet, any
recording from the last 3 days that has no summary gets one. Switch it off with *Summarise new recordings by
themselves* in the panel. The teacher can always press **✨ Summarise this recording**, or **↻ Make it again**.

**When ChatGPT is out of credit.** The words come from the recording's captions when it has them. Otherwise ChatGPT
listens, and when it cannot (no key, no credit, refused) **Gemini listens instead**, four minutes at a time. What was
heard is saved as the recording's **captions** too, so CC works on it afterwards. The summary itself goes through
Chung GPT's usual route (ChatGPT, then Gemini). If it still cannot finish, the panel says why and offers
**↻ Try again** — it is never retried by itself.

**Kept with the recording.** Each summary is one small file named after the recording, not the worksheet, so a
recording moved to another class's worksheet keeps it, and a summary that finished after the teacher had opened
another worksheet is found and attached the next time that recording is opened. Students and the video page read it;
only the teacher makes it.

## 🔀 v1.235.0 — Each class gets its own worksheet: separate answer keys, recordings and live classes

**Why the Wednesday worksheet followed Monday's.** On Polymath Online, *Duplicate class* copied every worksheet
WITH the Monday class's writing on it, and *📂 Browse Ans Key* could put the very same worksheet into a second class.
Everything a class leaves on a worksheet lives on that worksheet: the writing (which is the answer key), the
answer key PDF for each class day, the lesson recordings, the live class videos and whether it is "done". So the
Wednesday copy started with Monday's answers, filed them as Wednesday's key, counted as done and moved the class on.

**Now:**
- **🔀 Separate classes** (Print & PDF menu, and a notice that appears by itself when Ans Key finds worksheets two
  classes share). It shows, for each worksheet, what goes to which class, then on **Separate**:
  - a worksheet two classes share stays with one class, and the other gets its own copy, in the same place in its list;
  - writing and recordings go to the class whose lesson they were made in (worked out from when they were made:
    Monday's 5pm lesson, Wednesday's 3pm lesson…); preparation written outside any lesson stays where it is;
  - each day's answer key PDF goes to the class that met that day, and each class's key is rebuilt from its own writing;
  - live class videos and lesson recordings still replay from their new worksheet.
- **Nothing is deleted.** Every worksheet involved is backed up first, old answer key PDFs are copied and listed
  under the worksheet, and anything the tool cannot place stays where it was.
- **Polymath Online v1.25.0**: *Duplicate class* now makes clean copies (tick *Start from this class's writing* to
  bring it, and the copy is then the new class's own); *Browse Ans Key* copies a worksheet taught in another lesson
  time instead of sharing it.

## 🎟 v1.234.0 — A guest is never asked to register

After a guest signed in (teacher's password, name from the list or typed in), Ans Key could still open the
"set up your profile" window, which blocked the child. A guest account's level and subject are the centre's,
so that window now never opens for a guest. If the app cannot read the guest's profile, or it has no level,
it uses the profile the server sent at sign-in. A child /office has no level for gets the lesson's level.

## 💬 v1.233.0 — Live class: a Message button on every student, and students only ever message you

- **Every student's tile has its own 💬 Message button** — blue, labelled, top right, always showing (it used to be one
  small grey icon among the 🎤 🔓 📷 controls). When a student writes to you it turns orange and says **💬 2 new**.
  On a small tile it keeps its colour and drops the word.
- **It opens a message box right beside that tile**: the last few messages, a box to type in (ready to type), and
  one-tap quick lines (*Great work!*, *Please unmute and answer*, *Have another look at your answer*, *Camera on
  please*, *Are you there?*…). Enter sends; Escape closes; *Open the whole conversation* goes to 💬 Messages.
  Their reply appears in the same box while it is open.
- **The same box from an answer and a raised hand**: a 💬 on every answer in 📝 Answers, and 💬 Message on each hand.
- **The bar has its own 💬 Message button** (💬 *n new* in orange, opening the student who has waited longest), so
  🎛 Students is now only the mute / unmute / camera controls.
- **Students can only message you — never each other.** A student's message goes to the teacher's identity and no
  one else, and every device now drops any packet that is not from the right side *before reading it*: a student's
  device takes nothing from a classmate (no message, no picture, no question). Identities are made by the server
  and stamped on every packet by LiveKit, and a student cannot change their own name or details, so a child cannot
  pose as the teacher. This also closed a gap where a picture was accepted from anyone. The student's box says
  *Only your teacher sees what you write here*, and the student's bar button now reads **💬 Teacher**.

## 🎯 v1.232.0 — ✨ AI send: choose what the screenshot becomes

- **A type picker on ✨ AI send** (live class, ❓ Ask tab): ⚡ Auto, 🔘 MCQ, ✍️ Open-ended, 🔤 Fill in the blanks and
  ✅ True or false. The choice is remembered on this device.
- **⚡ Auto** is the screenshot as the question, as before: Chung GPT reads it as printed (its options and answer) so it
  can be marked.
- **The other four** have Chung GPT design a new question of that type from what the screenshot shows. The cropped
  screenshot always goes out with it.
- **🔤 Fill in the blanks** never goes straight out: the answer lands in the composer with a few keywords lit; tap
  words to add or remove blanks, check the preview, then press 📤 Push.
- **✅ True or false** is a two-option multiple choice (True / False), so the 10-second lock, the automatic marks, the
  tally and each child's live record treat it like any multiple choice.
- **Optional instructions** ("focus on the variable kept the same", "make it harder") direct the design; they stay
  until cleared.

## 📄 v1.231.0 — Every lesson leaves a newer answer key PDF on Polymath Online

- **Not only live classes.** Once any lesson is over (live class, a lesson recorded in Ans Key, or one taught in the
  room with neither), the worksheet that class was on gets an answer key PDF filed under that lesson's day, in the
  class's own slot on /online. It is built from everything written on the worksheet so far, so each lesson's PDF is
  more complete than the last, and /online shows the newest first.
- **It happens by itself** when Ans Key is open as the teacher: on opening, and every ten minutes after. Lessons of
  the last 7 days that have no key yet are done; a worksheet with nothing written on it, or a day you filed a key for
  by hand, is left alone.
- **Writing on a class's worksheet during its lesson** now files that day's key on save, instead of updating last
  week's.
- The class still moves to the next worksheet only once the current one is done (v1.230.0).

## 📮 v1.230.0 — A live lesson files itself to its class; a class waits until the worksheet is done

- **The recording goes to the lesson's own class.** A live class knows its lesson time (e.g. MON-3). When it ends, its
  video is filed onto the worksheet that class was on at the start of the lesson (from the /online class list), not the
  worksheet that happened to be open. A video put on the wrong worksheet by an earlier version is moved across.
- **The answer key follows it**: the newest PDF of that worksheet (with the video link) is built and uploaded for the
  lesson day, so /online shows the up-to-date key. A key you uploaded by hand for that day is never replaced.
- **It happens by itself**: when the recording finishes uploading, when the lesson is saved as ended, and on every
  teacher visit (a sweep over the last 14 days of lessons that are not filed yet, or have a newer recording).
- **The video page's 📄 Answer key opens the PDF** (⬇ Download too), never the Ans Key app.
- **A class moves to the next worksheet only when the current one is done**: every page with questions carries your
  writing and no page is ★ starred, or you press ✓ Finished / Make current / open the next one yourself. Lessons that
  end before then wait; it moves on once the worksheet is done.
- Fix: a 🎥 in a video pill's label no longer breaks the answer key PDF.
## 🎥 v1.229.0 — The live class feels like Zoom, and every child's mistakes are kept on their own record

**For the children (and the teacher):**
- **💬 Chat** is v1.228.0's messages (each child and the teacher, and the teacher to everyone). **Alt+H** opens
  them, and the 💬 button sits beside the new ones below.
- **😀 Reactions** (👍 👏 ❤️ 😂 😮 🎉) float up the screen and show on the child's tile. **How I'm doing**:
  ✅ Yes, ❌ No, 🐢 Go slower, 🐇 Go faster, ☕ Away, shown on their tile and counted in People ("3 ✅ · 1 ❌"),
  with **Clear all**.
- **🔲 Gallery view** for a child: the teacher big at the top and everyone else in a grid, or the usual speaker
  view. Remembered on the device.
- **Who is talking**: a green ring round whoever speaks and "🗣 Ms Tan is talking" over the stage. A muted child's
  tile shows 🔇.
- **Zoom's keys**: Alt+A mute, Alt+V camera, Alt+Y hand, Alt+H messages, and **hold Space to talk** while muted
  (never while typing an answer). The keys obey the teacher's 🔒 unmute and camera locks, like the buttons.
- **⚙ Settings**: choose the camera, microphone and speaker in the call (no rejoin), a level meter to check the
  microphone, mirror, push-to-talk and data saver. The choices are remembered on the device.

**Each child's questions and mistakes, remembered:**
- At the end of a lesson (and every two minutes during it) the teacher's device files every question each child
  was asked, their answer and its mark on **their own record**: the /office record Study Buddy and guest sign-in
  use (`studentProfiles/office-<family>-<child>`, made from /office if they have never signed in), and the Google
  account they joined with when it has a record. Walk-ins are filed on their day record. A trial child with no
  account keeps their answers in the lesson record only. Demo lessons file nothing.
- Each answer says **who marked it**: the teacher, Chung GPT, or the answer key. A mark changed later replaces the
  old one. Predictions are kept but never counted as mistakes.
- The wrong and part-right answers are also kept in **Study Buddy's mistake format** (`liveMistakes`), so the
  practice window reads them as they are.
- **🎥 Live (n)** on each student in the Students list opens their live lessons: every question, their answer, the
  answer and the mark, lesson by lesson, and **✏️ Practise these mistakes** writes each one again as a fresh
  practice question with the answer and working (the same window 📐 Objectives and 🧩 Gaps use), to print or save.
- **🔁 Earlier mistakes of the children here** under Ask: questions the children in the room got wrong in earlier
  live lessons, with **📤 Ask them** or **Ask everyone** to push one again.
- Needs the `ansKeyLiveClass` deploy (the functions workflow does it on merge).

## 🎛 v1.228.0 — Live class: 10 seconds to change an answer, marks that count by themselves, each student's controls on their tile

- **🔒 Students get 10 seconds to change a sent answer.** Before sending, the card says so; after sending, a countdown runs
  on the child's screen, and then the answer is locked in. The teacher's device refuses a change sent after the lock (timed
  on the child's own clock, so a slow wifi is never punished). Change the time in the Ask tab (🔒 *After sending, students
  may change their answer for* 0–60 seconds; 0 = until you close it).
- **✨ Marks count by themselves.** Once an answer is locked in, the key's mark (multiple choice, a blank it recognises) or
  Chung GPT's mark (other blanks, open answers) counts at once, and the child is told. No Confirm needed. Tap ✓ ◐ ✗ to
  change any mark; tap the same mark again to give it back to the automatic marking. If Chung GPT cannot answer, the key's
  own mark is used. Switch it off in the Ask tab (*Marks count by themselves*) to go back to confirming.
- **🎛 Every student's controls are on their tile**: 💬 message, 🎤/🔇 mute now or let them speak, 🔓/🔒 allow or stop them
  unmuting, 📷/🚫/🔒📷 camera, ⋯ for the rest. The same controls are in 👥 People, with a **Whole class** row (🔇 Mute all,
  🔒 Stop students unmuting, 🔒 Cameras off for all, 💬 Message everyone). The bar has **🔒 Unmute off / 🔓 Unmute on** for
  the whole class. A stopped microphone or camera is enforced by the video server, not just hidden: the child's button
  shows 🔒 and says why.
- **💬 Messages**: a private line to one student (or 📣 everyone) from the new 💬 Messages tab or a tile. It pops up on
  that child's screen only, and they can reply. Quick lines (*Please unmute and answer*, *Great work!*…) are one tap.

## 🔑 v1.227.0 — Guest sign-in: your password lets them in, and nothing waits for approval

> **Replaced in v1.255.0:** the password below is gone; children press 🙋 Request entry and you let them in from the pop-up. The "no registration" part still holds.

- **Every guest sign-in asks for the teacher's password**, typed by you on the child's device. It is **3131** until you
  change it. Tapping a name or adding one shows a 🔑 *Teacher's password* box first; a wrong password signs nobody in.
- **Remember on this device until tonight** lets the next child on the same iPad sign in without asking again. The
  device keeps a ticket from the server, never the password, and the ticket stops working at midnight or the moment
  you change the password.
- **Change it** in the live class window's options (🔑 *Guest password*). The server keeps only a keyed hash of yours.
  The default 3131 is written in the app's public code, so change it to one only you know.
- **Wrong passwords are counted**: after too many in ten minutes, everyone waits ten minutes.
- **No registration after that.** My Hero used to accept only a Google account and then wait for your approval. A
  guest now taps their name and plays that character at once (*Play as this character →*). Their own lesson is
  chosen for them when the name matches. It never takes the child's own claim: their Google account can still
  claim and keep the same character, and *Not you? Choose another character* lets a guest switch.
- Needs the `ansKeyLiveClass` and `ansKeyHeroes` deploys (the functions workflow does both on merge).

## 👋 v1.226.0 — Guest sign-in: a child in class taps their name, no parent login

- **👋 Guest** sits beside Sign in with Google, and the start screen has a big **👋 In class? Sign in as a guest**.
  It shows the class list of **the lesson on right now**, synced from /office: the children enrolled in that
  lesson this month (names only). A child taps their name and presses **I am … — sign me in**.
- They are signed in as **themselves**: the same account their personal Study Buddy link uses, with the level
  and subjects of their own lessons, so their worksheets, practice, marking, videos and the live class all work
  as usual. Signing in marks them **here** in that day's attendance (a mark you or the office made by hand is
  never overwritten).
- **➕ My name isn't here**: the child types their name and level. If it is exactly one enrolled child's name
  (a make-up from another class), it signs in as that child. Any other name is **added for today's lesson** as
  a guest student at that lesson's level and subject, shows under **Added today** for the rest of the day, and
  is noted on the day's attendance as a walk-in.
- **Only during a lesson**: from your usual early-join minutes before a lesson until half an hour after it (or
  while your live class is open and letting students in). Outside that there is no list, just when the next
  lesson opens.
- **Shared devices**: a guest is signed in for that browser tab only, the top bar says **Guest**, and
  **Sign out (next student)** gets the iPad ready for the next child.
- **Your switch**: live class window → **👋 Guest sign-in** (on by default). Each device may add four names a
  day, and at most forty names are added in a day.

## 🖥 v1.225.0 — Live class: your video is bigger on a student's screen, and they can size it

- **A student's live class window opens bigger**: about two thirds of the screen (up to 980 × 740), where it was
  half. Every student gets the new size once; a size they drag after that is remembered as before. The corner
  grip is a little larger so it is easier to find.
- **Your camera beside a shared worksheet starts at a third of the stage** (it was 18%, never over 168px), and
  the student sizes it: drag the ⇱ corner, press − / +, or double-tap it (small ⇄ large). The size is remembered
  on their device, scales with the window, and never runs off the stage on a phone.

## 👁 v1.224.0 — Live class: see each question as your students see it

- **👁 Student view** sits in the bottom-left corner of your live class: a phone-sized student screen showing
  the question the class is on, drawn by the very same code that draws it on a child's device, from the very
  same data a child is sent — so the answer never shows until you press 💡 Show the answer, exactly as for them.
- It follows every question you push. **◀ ▶** step back to earlier ones ("follow the class" returns), **▭ / 📱**
  switches between tablet and phone width, **–** shrinks it to a pill, **✕** turns it off and **👁 Student view**
  on the bar brings it back (remembered on this device).
- **👁 See it as a student** in the question composer shows a draft before you push it, picture included,
  with 📤 Push it and Back to editing.
- **Try it**: tap an option or type an answer on the preview. It stays on your screen — nothing is sent, saved,
  marked or counted — and the line under it says what the key would make of it (✓ at once, ✗, or "waits for
  your mark").
- Works in a real class and in 🧪 Demo mode (where demo students still show the live, two-way version).

## 🧪 v1.223.0 — Live class: Demo mode, a practice class only you can see

- **🧪 Demo mode** is a card on the live class start screen. **Start demo** opens a practice class in its own
  room: no lesson slot, no lesson-time door, any day and any hour, and it is never shown to a student — the 🎥
  button does not light up for them, the class link does not lead to it, the server tells them nothing about it
  and refuses them if they try. The window has an amber border and a 🧪 DEMO tag so it is never mistaken for a
  real class.
- **Join it yourself as students**: 👤 + Student opens a demo student window beside yours (up to six on one
  screen, sound off by default so there is no echo, camera off). ↗ Student tab — or the link and QR on the card —
  opens one in another tab or on your phone signed in to your own account (`?live&demo=Name`). Every feature
  works: questions, AI marks, Predict cards, hands, the transcript, Zoom hybrid.
- **Nothing reaches a real child**: no points, no attendance, no parent reports or emails (a test email to
  yourself still goes), no progress book. The demo's record lives in `users/{you}/liveDemo`, apart from every
  lesson.
- **📼 Demo recordings** are kept in their own hidden place (`lesson-livedemo-…`, never on a worksheet and never
  in Recordings), listed on the demo card, and **deleted automatically after 7 days** (or at once with 🗑).

## 🎙 v1.222.0 — Live class: what you say becomes a question, and 🔮 Predict cards

- **🎙 Transcript** on the live class bar (and the new 🎙 Speech tab): press Start and what you say is written out as
  you teach, a sentence or two at a time. Only you see it. With the ChatGPT key it is written out by the AI from your
  class microphone (the same one the children hear, so it works with Zoom hybrid and on an iPad); without the key the
  browser writes it out for free. Pieces are cut at your pauses, and silence never leaves the computer. Muting your
  microphone pauses it. ⧉ Copy keeps the whole transcript, and it is saved with the lesson record.
- **✨ Make a question**: from the last 1, 2, 5 or 10 minutes of what you said, from lines you tap, or from a sentence
  you type ("Ask them to predict whether the parts of a plant do the same job or different jobs"). Pick Any,
  🔮 Predict, multiple choice, fill in the blank or open-ended, then **✨ Make it and push it** — it goes straight to
  the class (or tick *Let me check it* to edit it in ❓ Ask first). Ctrl+Enter does the same. The question is grounded
  in your teaching notes and the open worksheet's answer key like every other AI call.
- **🔮 Predict cards**: a prediction has no wrong answer yet. Students pick or write what they think AND say how sure
  they are (🤔 Just a guess · 🙂 Fairly sure · 😎 Very sure). Your board shows the class's guesses with their
  sureness. After you teach, **🔁 Ask again** pushes the same question: each child sees what they predicted, and
  **🔄 Did they change their mind?** lists who moved to the right answer, who stayed sure and wrong, and who changed.
  Predictions are never AI pre-marked. Any MCQ or written question in ❓ Ask can be made a prediction with one tick.

## 📖 v1.221.0 — Your answer book: every app answers, marks and explains in your own words

- **Every answer you write on a worksheet is now kept word for word, with its question**, in one answer book
  (`users/{you}/aiTraining/answerBook/entries`). Typed answers are filed on every save (manual and auto-save);
  handwritten ones are filed whenever 📚 learning-as-you-go or 📖 *Learn from this worksheet* reads a page.
- **The AI is handed YOUR answer to the question in front of it.** When a worksheet opens, the app finds the
  questions on it that you have already answered (by their printed words) and every AI call on that paper —
  ✨ Answer, the answer key, marking, explanations — gets your answer as the model: "write it the way the teacher
  wrote this one". A question *like* one you answered (other numbers, another object) gets your method and layout,
  with its own numbers. The printed answer key still wins on the final value.
- **The same book powers Study Buddy, the Science portal and Scan** (`teacher-voice.js`, byte for byte the same file
  in all four apps), so a hint, a mark or an answer card there follows your own answer too.
- **📒 My answer book** (Teaching notes window): search and filter every answer, fix a handwriting reading, remove one,
  back-fill your typed answers from every saved worksheet, read your handwriting off your newest 50 worksheets, and
  **🎯 Voice check**: eight of your answers are hidden from the AI completely and it answers them four ways (plain,
  your style only, your answer book with that answer hidden, and as a question you have answered). Each reply is
  scored 0–100 against yours, and the last result is kept so the next check says whether it improved.
- Blind test with a fixture teacher (`tools/teacher-voice-eval.mjs`): with the answer book the replies matched the
  teacher's own answers at 100 on reworded repeats (78 without) and 100 on twin questions with other numbers or
  another object (86 without).

## 📋 v1.220.0 — Live class: answer options printed as a table show as a table

- A multiple-choice question whose options were printed as a **table** (column headings such as Circle | Triangle | Square,
  one row per option) used to reach the student as four lines like "Circle: X; triangle: Y; square: Z". The student now
  sees the table: a header row of the printed headings, then each option as one tappable row (`live-class.js`
  `optionTableOf`, `.vcOptsTable` in `live-class.css`). Options that were not a table are untouched.
- Both readers (✨ AI send, `LIVE_READ_SYS`, and 🔒 Hidden answers, `LIVE_KEY_SYS`) are told the one shared rule
  (`LIVE_OPTION_TABLE_RULE`): write each table option as "Heading: cell; Heading: cell", same headings in the same order.
- `option-table.js` is a copy of polymathlc/cer `shop-function/functions/option-table.js` (keep them identical); the same
  file draws these tables in the CER app and on the Question of the Day. An option may now be 240 characters (was 140),
  so a written-out table row is never cut short. Tests: `tools/option-table-tests.mjs`.

## 🎟 v1.219.0 — Live class: a trial student's own live-lesson link

- **polymathlc.com.sg/trial now gives every trial booking one link for its live lesson**:
  `polymathlc.com.sg/live/?trial=<BOOKING>.<mac>`, which at lesson time opens `…/anskey/?live&trial=<BOOKING>.<mac>`.
  The child sees "Hi Bella! Your trial lesson is on" and one ▶ Join button, and joins as a **Trial** student named
  from the booking (identity `g:trial-<BOOKING>`, the same on every device), so the teacher sees the Trial tag as
  for a typed trial name and nothing treats them as a roster child.
- **One lesson, not one click**: the server (`functions/live-class.js`, action `trial` and pick `trialpass`) reads
  `trialBookings/<BOOKING>` (and `trialLinks` for a one-week class link), checks the mac (HMAC of the booking code
  keyed with the booking's own `linkKey`, the same as cer's `trialLiveMac`; a fixed example is tested in both repos),
  refuses a cancelled booking, any day but the booked one (a class link: after it ends), and any class but its own
  (`trial_other_class`) unless the teacher pressed "Let students in now". A refresh or a second device works.
- Run `npm --prefix functions test` and `node --test tools/live-class-tests.mjs`. Needs the `ansKeyLiveClass` deploy.

## 🙋 v1.218.0 — Live class: attendance, "not joined yet" emails and catch-up emails

- **Attendance is taken from the live class.** Enrolled children (from the office timetable) who have not joined
  10 minutes after the lesson starts are listed on a banner in the teacher window. By default their parents are
  emailed automatically after a 60-second countdown (Send now / Wait); the start card can switch this to "ask me"
  or off, and change the 10 minutes. ✋ Here marks a child who is on Zoom only (Zoom is invisible to the app).
- **Catch-up email**: when the teacher ends the class, parents of children who never joined get one email with the
  catch-up link to Polymath Online. Both emails are sent once per child per lesson, from admin@.
- Stored in `officeSettings/attend-YYYY-MM-DD` (admin-only); the office can correct a mark. Progress history and
  parent report cards show "Absent" for missed lessons.

## 👀 v1.217.0 — Live class: see when a student leaves the lesson screen

- **Every time a student leaves the lesson is counted**: another tab, another app, the window minimised, the phone
  locked, or a click on another window. A blip under two seconds (a click on the address bar) is not counted, and
  opening the camera for "📷 Add a photo of my working" is recorded as a photo, not as leaving.
- **You are told at once**: a "👀 Amy Tan left the lesson screen" message, and a red "Left the lesson" badge on their
  tile until they come back. People shows "Left 3× (2 min 10 s)".
- **Answers sent after leaving are flagged** in 📋 Answers: "⚠ left the lesson twice during this question (45 seconds),
  answered 12 seconds after coming back".
- **🧾 Reports** lists every leave with its time and length, and how many answers were flagged. These details are for
  the teacher; the parent's email keeps the Focus score ("left it 3 times").
- Students are told when they join: "Stay on this lesson screen — your teacher can see when you leave it."
- Limits: a second phone or computer cannot be seen, and a 📱 Zoom answer phone reports nothing.

## 📈 v1.216.0 — Live class: performance tracking for parents

- **Every student is tracked through the lesson.** Besides time in class, answers, marks and hands, the live class now
  measures when each child joined, how quickly they answered (question popping up → answer arriving) and their
  **focus**: how much of their time in class the class screen stayed in front of them (their device reports when it is
  hidden — another app, another tab, the phone locked). A 📱 Zoom answer phone is not judged on focus.
- **🧾 Reports shows it at a glance**: score, answer speed and focus on each row; open a row for six tiles and the
  child's **recent live lessons** with a ↑ / ↓ trend. A short summary of each lesson is kept per child in
  `users/{teacher}/liveClassProgress/main` (the newest 12).
- **The parent's email is a performance card** (tiles, every question with ✓ ◐ ✗, the teacher's note, recent lessons,
  and how each measure is worked out). If you edit the report's words, exactly your words are sent instead.
- **Sent from admin@polymathlc.com.sg** through the `mail` collection (Trigger Email), like the shop receipts and
  Polymath Online invitations: server action `report` on ansKeyLiveClass, teacher only. **✉ Test to me** sends a copy to
  your own inbox only. If the server cannot be reached, the next Send uses your Gmail sign-in as before.
- `?live&pin` opens straight on the 🔢 PIN tab (used by polymathlc.com.sg/live).
## ✦ v1.215.0 — Live class: hidden AI answers, fully blank and fill-in-the-keywords questions

- **🔒 Hidden answers.** In 🎥 Live class → ❓ Ask, Chung GPT works out every question on the open worksheet in the
  background (question words, kind, answer, a full model answer and the keywords a marker looks for), two pages at a
  time, with the teacher's own written answers winning. It starts by itself when a worksheet is open in class (a
  switch turns that off) or with ✨ Work out all answers. The answers are covered (👁 Peek shows one on the teacher's
  screen only), kept on the teacher's account (`users/{teacher}/liveKeys/{worksheet}` + this device's localStorage)
  and never sent into the room or drawn on the shared worksheet. They also ground ✨ AI send and the pre-marks.
- **✍️ Blank** sends a question fully blank: the student writes the whole answer; the hidden AI answer marks it and
  stays covered on the board too until 💡 Show the answer.
- **🔤 Keywords** (new kind `cloze`, "Fill in the keywords"): the AI answer with its keywords lit; the teacher taps
  words to blank out (words side by side make one blank, up to 8). The student gets the sentence with boxes; the
  missing words (`keys`) and the full answer never leave the teacher's device until 💡. The same word (or number) is
  ✓ at once; any other answer goes to Chung GPT, which judges each gap by meaning (synonyms, equivalent terms,
  spelling slips). As always, marks are provisional until the teacher confirms or overrides (✓ ◐ ✗), and only
  confirmed marks reach the student, the reports and the tracking.
- A student's pop-up now shows the newest question that is open or has news, so an older question left open no
  longer hides the answer to a newer one.
- Checks: `node --test tools/live-class-tests.mjs` (6 new), `tools/live-class-check.mjs` (a new section proves no
  data message a student's device decodes holds the missing words or a hidden answer).

## ✦ v1.213.0 — Nothing opens by itself when a student signs in

- **My Hero no longer pops up on sign-in.** A student signing in (Google, a personal link, a PIN or a live
  class join) lands on their worksheets with nothing in front of them.
- **The character select appears only when the student presses ✦ My Hero**, and only while they have not
  picked a character yet; a student who already has one sees their hero, as before.

## 📞 v1.212.0 — Live class: Zoom hybrid

- **📞 Zoom** on the teacher's bar opens a new Zoom tab. **🪟 Pick the Zoom window** (Chrome asks inside the tap; tick its sound) or pick a **🎚 sound input** (BlackHole, VB-CABLE, Stereo Mix or a microphone). The Zoom room's sound goes into the class as one extra track, so the children here hear the children in Zoom, and it is recorded with the lesson.
- **No echo loop.** The capture leaves this page's own sound out (`restrictOwnAudio`), the browser's voice processing is off for a room of voices, Zoom is turned down while a child here speaks (a switch), and a loopback or microphone input says what to watch for. A volume slider and a live meter.
- **📱 Zoom children answer on a phone.** Each child has a **⧉ 📱 Zoom** link (and QR) in 🔗 Links & PINs. It opens straight to their name with "I'm in the Zoom meeting" ticked: no camera, no sound, no video, just the pop-ups and their hand. They count in the tally like everyone else and wear a **📱 Zoom** tag in People and Answers. Any child can tick it on the join card, or switch back with 📱 Zoom on their bar.
- **🧭 Setting it up**: step-by-step guides for Mac and Windows inside the Zoom tab.

## 📖 v1.211.0 — Live class: the same link or PIN opens Study Buddy

- Every student's personal link and PIN now also sign them into **Study Buddy** as themselves, at any hour, with no
  Google account and no first-sign-in questions. Study Buddy shows their own level and subjects, taken from /office
  each time they sign in (P3 is Science only).
- 🔗 Links & PINs has a **⧉ Study** button and a second **📖 Study Buddy** QR code beside the class one; ⧉ Copy all
  adds the Study Buddy link to each line, and the printed cards carry both codes.
- Wrong Study Buddy PINs are counted in their own bucket (five an hour per device, thirty an hour in all); ↻ New stops
  both the old class link and the old Study Buddy link.

## 🔗 v1.210.0 — Live class: a personal link, QR card and PIN for every student

- **Every student has their own link.** In the live class start screen press 🔗 Links & PINs: every student on the /office roster this month is listed by lesson, with their link (⧉ Link), a QR code (▦ QR) and a four-number PIN. ⧉ Copy all gives one line per student for a message to parents; 🖨 Print cards prints a cut-out card each (name, lesson, QR code, PIN).
- **Opening the link goes straight to "You are Amy Tan — ▶ Join the class".** No list to search. The lesson-time door still applies (they wait with a countdown if they are early), and a link from another class joins as a make-up automatically. The device remembers it, so next week even the plain class link says "You are Amy Tan". "Not me — choose my name" undoes it on a shared iPad.
- **No link? Type the PIN.** On the class link a 🔢 PIN tab sits beside My class, Make-up and Trial. A PIN only works while a class is open, and too many wrong tries make that device wait ten minutes, so PINs cannot be guessed by trying them all.
- **Lost link or overheard PIN?** ↻ New makes a new link and PIN for that student; the old ones stop working at once.

## ✨ v1.209.0 — Live class: AI send, AI pre-marking you confirm, and box select

- **✨ AI send.** Press ✨ AI send in the Ask tab and drag a box round a question on the worksheet. Chung GPT reads it, works out whether it is multiple choice, fill in the blank or open-ended, takes the answer from the answer key on that page when there is one, and pushes it to students with the picture. Tick "Let me check it first" to see it in the question form before it goes.
- **Marked as answers come in.** Multiple choice is marked at once. Fill in the blank and open answers are pre-marked by Chung GPT (ChatGPT by default, Gemini if that fails) as ✓ right, ◐ partly right or ✗ wrong, with a one-line reason, using your answer key when one is loaded.
- **Nothing counts until you confirm it.** AI and key marks are shown dashed and "to confirm". Press ✓ Confirm all, confirm one student, or tap ✓ / ◐ / ✗ to change a mark. Only confirmed marks reach the student's screen, the parent reports and the lesson record. Points stay your own +1 / +2 / +5 buttons.
- **A live tally** sits above the answers: tap a chip (an option, ✓, ◐, ✗, no answer) to see who.
- **▭ Box select** beside the lasso (Shift+M): drag a rectangle to select everything inside it.

## 🎥 v1.208.0 — Live class: only the worksheet, recorded to the cloud, opened at lesson time

- **Students see the worksheet, not your screen.** 🖥 Share worksheet shares only the worksheet area: no toolbar, no left bar, and not the live class window, so the 📋 Answers panel you open stays private. Your camera is ONE small tile in the corner. (Chrome and Edge: choose “This tab”.)
- **Every lesson is recorded and saved to Ans Key's cloud while it runs.** About every 30 seconds a piece goes up; every second is kept on the computer first. When you press End the rest goes up in the background, so you can start the next lesson straight away (a small “☁ Uploading” badge shows bottom left). If the browser closes, it finishes the next time Ans Key opens on that computer. The video is put on each worksheet you used, with every other account, and is listed under 📼 Recordings on the start screen. ⏺ on the bar turns recording off or on.
- **Students can't join before their lesson.** A P6 student opening the link during the P5 lesson sees “Your lesson starts at 5:00pm” and a countdown; they get in by themselves 10 minutes before (change the minutes on the start screen), or straight away when you press 🚪 Let students in now.
- **Cheaper video:** student and teacher cameras are smaller and lighter; the worksheet is sharper but sent only a few times a second (a page hardly moves). Students can hide their own video from their own screen (🙂 / 🙈) — you still see them.

## 🎥 v1.207.0 — Live class: teach on video inside Ans Key

- **🎥 Live class** (beside Live cams) starts a video class inside the app, on LiveKit. Pick the lesson time, press Start, and share the link `…/anskey/?live` (the window shows it with a Copy button). Students open it on an iPad, phone or computer.
- **Students say who they are**: they pick their name from the class list taken from /office for that lesson (surnames shown) and press Confirm. 🔁 Make-up lists students from other lessons; 🆕 Trial asks for their name. A name already in the class asks "is it really you?" first.
- **Push a question over the video**: multiple choice, fill in the blank or open-ended, to everyone or to chosen students, with a picture snapped from the worksheet if you like. It pops up on their screen; answers come back to the 📋 Answers tab, marked automatically where there is a key, with ✓ / ✗, reveal and +1 / +2 / +5 points.
- **People**: raised hands, Let them speak, mute, camera off, Ask just them, Remove (and Let back in).
- **After class, a report for every parent**: what they answered, how many were right, time in class and your note, sent from admin@polymathlc.com.sg after you confirm the address. The whole lesson is saved.
- Built for weak wifi: video drops quality instead of dropping out, and an answer typed offline is sent when the connection comes back.
- **First time**: open 🎥 Live class → ⚙ Keys and paste your LiveKit project URL, API key and API secret (cloud.livekit.io → your project → Settings → API Keys). They are kept on the server, encrypted, never in the page.

## ⏰ v1.206.0 — The class moves on by itself when the lesson is over

- **What went wrong.** A class moved to its next worksheet only when the teacher opened the Next worksheet or pressed ✓ Finished. A lesson taught from the Current worksheet left the class where it was, so the new Current and Next never loaded. And a worksheet brought into a class list from 📂 Browse Ans Key app (a copy, with no class day of its own) was listed under "No class day set", so even a class that had moved showed nothing in its lesson time.
- **Now, at the end of every lesson** (the next lesson time: 5pm for 3 to 4:45pm, 11am for 9 to 10:45am, Singapore time) the class moves one worksheet on by itself: the Next worksheet becomes Current and the one after it loads as Next. Missed lessons count too (two Saturdays over = two worksheets on). It is worked out from the class list and the clock every time it is read, nothing is scheduled, and the list redraws by itself when a lesson ends or the app comes back into view.
- **The same clock as Polymath Online** (cer `online/lesson-clock.js`, portal v1.15.0): the portal, its video page and the trial emails move the class at the same moment, and students get that lesson's answer key and videos then.
- Pressing ✓ Finished during a lesson is that lesson's move (no second move at the end). Make current / Make next still put a class right by hand, and a class not started yet waits for the teacher to open worksheet 1. Every write of a class's place stamps `clockAt`, so no move is counted twice.
- **A class's Current and Next are listed under the class's own day and lesson time**, whatever day or hour the worksheet itself was saved under. A class worksheet with no class day of its own goes under the class's day too.
- Tests: `tools/online-tests.mjs` (⏰ and 📌 tests at the end).

## 🧾 v1.205.0 — Receipts: write one by hand and email it to a parent

- **🧾 Receipts** on the toolbar (the teacher's only) opens a window with three tabs: ✍️ New receipt, 📚 Receipts and 🏫 Centre details.
- **Write it**: pick a student (fills the name, level and the parents' emails from their profile) or type them, who paid, then the lines — quick buttons for Tuition fee, Lessons, Registration, Materials, Holiday programme and Deposit — with quantities, a discount (and why), GST if the centre charges it, how it was paid (PayNow, bank transfer, cash, cheque, card) and a reference. The total and a live preview of the exact email follow every key.
- **Save** gives it its number (PLC-2026-0001, counting up by year, never used twice). **Send** asks first, naming the addresses and the amount, then emails it from admin@polymathlc.com.sg with the receipt as a PDF attachment. **Open in Gmail instead** opens a Gmail draft and downloads the PDF to attach. **⬇ PDF** downloads it.
- A sent receipt is kept as it was sent: it can be resent, downloaded, copied into a new one or voided (kept, marked VOID, with the reason) — never edited.
- **📚 Receipts** lists every receipt, newest first, searchable by name, number, email or month, with the year's total received.
- **🏫 Centre details**: address, UEN, phone, the email shown, the number prefix, GST, payment details and the footer — printed on every receipt, the same on every device.

## 🧾 v1.204.0 — The class summary never gets stuck on "already being written"

- **What went wrong.** Opening a worksheet (or finishing a lesson) starts a summary by itself in the background. If that run hung — a lesson download, a caption request or an AI call that never answered — it held the one "busy" flag for the rest of the visit, so every press of ✨ Write the summary said *"A summary is already being written. Try again in a moment."* and no summary ever came.
- **Every step now has a time limit** (captions 20 min, the AI writing 11 min, a page 1½ min, saving 1½ min…), and the whole run 40 min. A step that runs over ends the run, which always lets go.
- **A press never meets that message again.** If the same class is being written, the window shows its progress and then the summary. If another class is being written, it waits for it, then writes this one. If the run has stopped making progress, it is replaced on the spot.
- **Closing and reopening the window mid-run** no longer leaves a dead Write button: the window picks the run up again. A summary finished in the background appears in an open window straight away.
- **A run that stopped by itself says why** in the window ("The automatic summary after class stopped: …"), until the next try.
- Captions that hang are cancelled and the summary carries on from the writing on the page. Changing worksheet or account drops a run at once. Nothing is ever emailed by any of this.
- Tests: `tools/class-summary-lock-tests.mjs` (the rules, and the real glue run in a vm: a hung background run, a stuck run taken over, a step past its limit, two presses for one class, another class waiting, captions hanging) and `tools/class-summary-check.mjs` (the window in Chromium; in CI).

## 🗄 v1.203.0 — Worksheets archived in Polymath Online stay hidden here

An admin can archive a class worksheet for students in Polymath Online
(polymathlc.com.sg/online, cer portal v1.13.0), which adds its id to
`onlineCourses/{id}.archivedWorksheets`. `onlineReleased(d, id)` now treats
it as not released, so it reaches no student list, chip or `?ws=` link here
either. Nothing is deleted, the class position and release are unchanged, and
the teacher sees it as before. Restoring it in Polymath Online brings it back.
`canSeeDoc(d, id)` takes the document id, since `data()` carries none.

## 📤 v1.202.0 — A class is always 3 worksheets ahead

On worksheet n, students have every worksheet up to n + 3: the Next worksheet
and the two after it (`ONLINE_RELEASE_AHEAD = 3`, was 5). `onlineReleasedThrough`
works this out from the class position every time, so a worksheet added to a
class list after the class last moved is out at once instead of showing "not
released to your class yet". Whatever was released before stays released.
Polymath Online (cer `online/portal-core.js`, portal v1.12.0) has the same rule.

## 🎓 v1.201.0 — A student's level and subject come from polymathlc.com.sg/student

- **The /student dashboard is now the one place a student's level is set.** When an account is approved there, the Ans Key app uses that child's level and subject (for example P6 · Science) instead of the level the student picked on the welcome chips months ago. The header, the worksheet list, the questions drawer and the "not released to your class yet" check all follow it.
- **Live:** an admin's Edit on polymathlc.com.sg/student/#admin reaches a student who has the app open right now, with a short note ("Your class is now P6 Science (updated by Polymath)"). The level is also written back to the shared student roster (`studentProfiles/{uid}`, used by the Study Buddy and the Scan app), touching only the level and subject.
- **The profile window** shows the enrolment's level and subject, locked, with "Ask Mr Chung if they need changing". Siblings sharing one account can switch between the family's levels only, and that is not counted as their one change.
- Nothing changes for an account that is waiting or paused, for a child at a level with no Ans Key worksheets (P1, P2, Secondary 2 and up), or for the teacher and staff.
- Rules: `level-sync.js` (tests `tools/level-sync-tests.mjs`, browser check `tools/level-sync-check.mjs`). The /student admin page writes the same roster row from its side, so students who have not opened the app are fixed too.

## 📌 v1.200.0 — The current worksheet in a thick border, the next one in a clear one, and you can set them

- **The current worksheet wears a thick green border** in the worksheet list, with a solid green **▶ Current worksheet** tag. **The next worksheet wears a clear blue border**, lighter but unmistakable, with **⏭ Next worksheet**. A folded lesson time says **▶ Current** / **⏭ Next** on its row, so you can see where every class is without opening anything.
- **The open page is framed too**: a thick green frame round the worksheet when it is the current one, a blue one when it is the next, with the words at the top. The sidebar says it as well. The frame never takes a tap (you write through it), never prints, and is never in a recording of the worksheet window. Switch it off in the 📌 menu.
- **📌 on every card (teacher only) sets it by hand:**
  - **▶ Make this the current worksheet** puts the class on it in its Polymath Online class list, which is exactly what the online LMS reads, so the two stay in step. It can move the class back; nothing already released to students is taken away.
  - **⏭ Make this the next worksheet** picks the next one yourself (even one taught before). ✓ Finished, Up next and the fetch-ahead all follow it. **↺ Next follows on again** puts it back.
  - **A trial lesson, or any worksheet in no class list**, can be marked current or next for its lesson time (one of each per lesson time). That mark lives in Ans Key.

## 🖱 v1.199.0 — Right-click a worksheet: upload, match, delete

- **Right-click any worksheet** in the worksheet list or in ☁ My PDFs (on the iPad: **press and hold** it) for a menu of actions. Teacher only.
- **⬆ Upload answer key + videos to Polymath Online**, **📄 answer key only** or **🎬 videos only** do now what normally happens by itself after a lesson: today's answer key PDF (with the video QR code) is filed under today's class, and the video page is refreshed. The worksheet opens without moving its class.
- **📎 Upload an answer key PDF from this device…** is the last resort: choose any PDF, the class day, and the worksheet it belongs to. A PDF put up by hand is never replaced by the automatic run (only by you).
- **🔗 Match answer key with a worksheet…** lets you choose which worksheet gets the answer key: send this worksheet's writing, answer key PDFs and/or lesson videos to a class worksheet, or take them from one. It follows Polymath Online's own "From Ans Key" rules, and can put the result online straight away.
- **📋 Answer key PDFs on Polymath Online** lists every class day's key to open or remove.
- **🗑 Delete worksheet…** always asks first and says what goes with it: its place in a class list (the class moves on to the next worksheet if it was on this one), its answer key PDFs and its videos. Delete in ☁ My PDFs uses the same confirmation.

## 🧾 v1.198.0 — Class summaries for parents, after every class

- **After each lesson, a summary is written by itself** (about two minutes after the recording is saved): the key learning points, the homework Mr Chung set, every link mentioned in class, and the important questions from the worksheet — each shown as a picture cut from the page, with why it matters.
- It reads what really happened in class: the lesson's spoken words (captions), the writing on the board and the worksheet pages. Links come only from the worksheet, the lesson video page, the answer key or what was said; a link that was only heard is marked "check the address" and stays out of the email until you fix it.
- Written by **Claude Opus 5.5** (or Sonnet 5.5) when a Claude key is saved in **🧾 Class summary → ⚙ Settings**, otherwise by Chung GPT.
- **🧾 Class summary** in the Print & PDF menu opens it: edit anything, preview the email, then **Send to parents** from **admin@polymathlc.com.sg** (parents in Bcc). Nothing is ever sent unless you press Send and confirm. Add or correct a parent's address on the student's row; it is remembered. "Open in Gmail instead" is there if sending directly is refused.
- A summary you edited or sent is never rewritten by itself. Model answers are left out of the email unless you tick them in.

## 📄 v1.197.0 — The answer key on Polymath Online, by class day

- After every lesson, the worksheet's answer key — your writing plus the QR code to every video — is exported as a PDF and put on Polymath Online under that day's class. Corrections saved later the same day update that day's key.
- On Polymath Online each worksheet lists its class days newest first: that day's lesson videos beside that day's answer key PDF. The Answer key button opens the newest PDF instead of the Ans Key app.
- Older worksheets in an online class file their key by themselves the next time you open them. **📄 Put answer key online** in the Print & PDF menu does it on demand.

## v1.196.0 — 📅 The QR code's video page is Polymath Online's lesson videos, by class day

- **One page for both.** The page the worksheet's printed QR code opens (`videos.html`) is now also what
  Polymath Online opens from **▶ Videos** beside each worksheet, so the paper and the class timeline can never show
  two different lists.
- **After each lesson it is pushed by itself.** Saving a recorded lesson files the worksheet's video list straight
  away (the recorder writes the worksheet itself, so it used to wait for another save). Removing the last video
  takes the list off the worksheet.
- **Grouped by the day of the class.** Each lesson remembers the day it was recorded; the player lists the videos
  lesson day by lesson day (first lesson first, other videos after), plays them in that order, and opens on one
  day from Polymath Online's day buttons (`#day-YYYY-MM-DD`).
- **The answer key is one tap away** at the top of the page (📄 Answer key, 🖨 Print answer key) — always the latest
  one you saved in Ans Key.

## v1.195.0 — 🎬 One link and one QR code for every video on the worksheet

- **Download annotated PDF and Print answers now put ONE box on page 1**: a QR code, *Watch all N videos*, and the link.
  Scanning it (or tapping it on a tablet) opens a new page with a **media player and a playlist of every video on
  the worksheet**, in question order: lessons, camera lessons, YouTube and Google Drive clips, and video files.
- **The purple "Play video" rectangles are left off the PDF**, so nothing printed under them is covered any more.
- The box goes in the **cleanest spot on page 1**: the six edge spots are checked against the printed page and your
  own writing, and the emptiest wins (never on top of the ▦ share code).
- The player plays one video after another (with a 3-second *Up next* you can stop), has ⏮ / ⏭, remembers where
  this phone or computer was, shows captions on lessons that have them, opens a voice lesson **with the writing**
  in Ans Key, and works on a phone and in dark mode. No sign-in.
- The list goes online once, under its own fingerprint, when **you** save or export; a student or a share-link
  visitor downloading later gets the same code without uploading anything. If a student exports a sheet whose videos
  changed since your last save, that PDF simply keeps its video buttons as before.

## v1.194.0 — ✉ Change a student's email, confirmed from the new inbox

- **New ✉ Email button on every student row** in the Students window (students added without Google have no
  account, so they have none). Type the new address and press **Send verification email**.
- **Firebase sends the verification email to the NEW address**, and **nothing changes until the student opens it**:
  their account, sign-in and roster entry keep the old address until then. The row shows *✉ waiting for …* meanwhile.
- Opening the link switches the account to the new address and signs it out everywhere; the old address gets a notice
  with a way to undo it. The next time the Students window opens (or the student signs in) the roster takes the new
  address, so the library's emails and every app on the shared roster write to the right person.
- **If the new address is a Google account**, the student just signs in with it. The first time, that new Google
  sign-in is moved onto their own account (only once the change is verified, and only from a brand-new empty account,
  so nothing is ever lost), and their worksheets, marks and hero are all there. The old Google account no longer opens it.
- If Firebase will not send the email, the window offers **✉ Send from my Gmail** with the same verification link.
  An empty account already sitting on the new address can be removed from the window (it asks first); an account that
  has its own profile is never touched. Up to 5 emails a day per student; an unopened link expires after a week;
  **Withdraw** marks a change as withdrawn.
- Server: the new `ansKeyAccountEmail` function (teacher only for changes, ID token + App Check) — deployed by the
  functions workflow on merge.

## v1.193.0 — 🧙 The quest lives on the worksheet

- **New 🧙 button in the wheel's title bar.** It lifts the wheel quest's characters and enemies out of the wheel
  and stands them on the worksheet with **no background**, so the battle looks as if it is happening on the page.
- **Drag** any character (or the ⠿ handle) to move them; **drag the corner** to make them bigger or smaller (the
  shape is kept). The small bar above them also has 🏷 names and HP on/off, ⇋ swap sides, 👻 faint (the worksheet
  shows through), − / +, ↺ reset and ✕ back into the wheel. Arrow keys and + / − work too.
- It is the real fight, not a picture: awarding points still attacks, heals and opens treasure right there on the page.
  The wheel shows "The quest is on the worksheet · Bring it back" where the characters were.
- The place, size and options are remembered on this device. Closing the wheel takes the characters off the page;
  opening it again brings them back where they were. They never print and are never saved into the worksheet.

## v1.192.0 — 📲 A living app is just its QR code until you press Show

- **A living app on the page is now folded by default**: a small card with the app's QR code and **Living app**
  under it, and nothing else. The title, the diagram and the question stay hidden until the teacher selects it
  and presses **👁 Show** on its bar; **🙈 Hide** folds it back. Each is one undo step.
- Tapping the folded card still brings the app alive, and it moves, resizes, locks and prints like before. On
  paper the QR code is drawn over the card's square, so a printed card scans.
- An app with no online copy yet shows a gold wand in the square until its first save; then it shows its real
  code.
- Living apps on worksheets saved earlier fold once when the page is drawn. A 📝 question placed **with model
  answers** stays shown, because the answers sit on its working lines.

## v1.191.0 — Treasure chests, companion pets and consistent enemy previews

- Victory shows one animated pixel-art chest per student. Open a student’s chest or use **Open all treasure chests**; bonus items stay with that student. Opened chests are remembered on this device for the same teacher, lesson and encounter.
- Equipped pets accompany heroes in battle and My Hero. Birds fly and perch at the shoulder, cats walk and settle beside their hero, and other species have their own movement. **Rest pet / Let pet roam** controls movement without changing equipment or combat.
- The wheel previews the full enemy formation selected by its saved spin, so a points award starts the enemies already shown. After victory, the upcoming encounter is previewed before another award starts it.
- Chest opening and pet resting are visual controls. Victory rewards remain saved once by the existing server transaction.

## v1.190.0 — 🎡 The wheel quest opens small, and the small window scales

- **The wheel quest now opens in its compact (minimised) window by default** — from the toolbar's Wheel
  button, the **Z** shortcut and the command search alike. ▢ still restores the full wheel. The manual
  Battle screen, which embeds the wheel in its sidebar, keeps the full layout.
- **The compact window can be resized to any size.** The resize corner was hidden in the minimised window
  (every other minimised window is a bare title bar); it now shows in the bottom-right corner. Drag it from a
  small card up to the whole screen.
- **Everything scales together.** One scale number is worked out from the window's own size and every font,
  the name reel, the buttons, the HP/MP bars and the hero and enemy pictures follow it, so text and characters
  always grow and shrink together. Every hero and every enemy (1v1, 2v2, 3v3) stays inside the battle box at
  every size. A window much taller than wide stacks the reel above the battle.
- The **Lesson slot** is now in the compact window, under Turn, so it can be chosen without restoring.
- Teammates a turn healed or shielded now show along the top of the compact battle box instead of being hidden.


## v1.187.0 — ✏️ Practise a student's mistakes straight from the objective table

- In **📐 Objectives**, every objective and every topic is now tappable. It opens that student's maths
  mistakes on it (from the roster row's `tutorMistakes` mirror), each written again as a **fresh practice
  question** on the same skill with its **answer key and worked solution**, never algebra (model drawing, units
  and parts, the unitary method).
- **Sort** weakest objective first, weakest topic first or by most marks lost; the practice window adds most
  mistakes and newest. **✏️ Practise / print mistakes** opens every mistake on the table.
- **Tap a worksheet number** for that paper's learning-objective report, with **⬇ Export PDF**. The practice
  sheet prints questions first, then the answer key and working on pages of their own.
- `lo-practice.js` / `.css` / `tools/lo-practice-tests.mjs` are byte for byte Study Buddy's (v1.79.0). The model is
  `loPracticeAsk` in index.html (Ans Key's own `askGemini`, grounded on the teacher's notes), handed to
  `LoView.open` as `ask`; lo-view.js and lo-practice.js never name it. Maths only, so subjects never mix.

## v1.186.0 — 📐 Each student's maths marks by learning objective, paper by paper

- **📐 Objectives** on every row of the **Students** window (teacher only, beside 🧩 Gaps) opens a dense
  table for that student: every MOE Primary Mathematics objective they were tested on down the side
  (grouped by level, sub-strand and topic, with subtotals), every marked worksheet across the top in the
  order it was marked, and in each cell the marks got over the marks attempted, coloured by rate. The
  right-hand columns give the total, the % and a ▲ ▬ ▼ trend (newer papers against older).
- Filter by level, sort weakest first, show the objectives not tested yet (coverage), tap a cell for the
  questions behind it (*Q3 1/2 · Q5 blank (2)*), 📋 copy the table into a spreadsheet, or 🖨 print it.
- Study Buddy (v1.78.0) files each maths question under an objective of the year printed on the paper,
  falling back to earlier years only, never later, inside the marking call it already makes, and saves
  each worksheet's marks on the student's roster row (`tutorLos`). Papers marked before arrive the next
  time the student opens Study Buddy. Read only here.

## v1.185.0 — 🧩 Each student's weak concepts, and whether they are improving

- **🧩 Gaps** on every row of the **Students** window (teacher only) opens that student's gap view.
  Study Buddy (v1.76.0) now tags every wrong or partly right answer it marks with ONE concept from a
  fixed list for its subject (*Sign or direction error*, *Forgot or wrong units*, *Misread the
  question*, *Unlike denominators*…) plus a one-line reason, and saves each worksheet's tags with the
  student, the worksheet and the date.
- **Top weak concepts first**, ranked by how often they turn up (recent papers count more), each with a
  trend: **Improving**, **Still there**, **Getting worse** or **New**. The trend compares how often the
  gap turns up *per question* on the earlier papers against the recent ones, so a busy month of papers
  never reads as "getting worse". A small bar per paper shows it at a glance.
- **The actual mistakes behind each gap**: the worksheet, the question number, the date, the reason,
  what the student wrote, the answer and the question's picture where the mistake book has one.
- Filter by subject. It only reads; nothing here writes the student's record.
## v1.184.0 — 📝 A living question keeps its opening paragraph and every lead-in, in order

- **"As a question" now puts the whole question on the paper, in the app's own order.** The opening paragraph comes first ("Alisha took a slab of frozen meat…"), then the first diagram, then (a) and its working lines, then the lead-in ("After the meat was thawed…"), then the second diagram, then (b).
- The opening paragraph had been dropped whenever the app's own wand instructions mentioned a "model answer". That line closed the question before (a) began. A help line before any part is now just a line of help.
- A lead-in after a finished part is no longer glued onto that part. A part is finished once its marks are read, such as "[1]".
- Each diagram now sits where the app shows it, instead of all diagrams being squeezed into one picture under the stem. Pictures with no words between them still sit side by side.
- The app's own heading is never the question: the bridge marks headings, and the leading ones are left out.
- Questions already on a page keep their old layout until they are added again.

## v1.183.0 — ⏺ "Not recording" keeps reminding until you record

- **It never goes away by itself any more.** Write one stroke or type in a text box on the worksheet
  without a lesson recording, and the "Not recording" card comes up. It stays up, however long you
  leave it, until a recording starts.
- **"Hide"** (was "Not now") and Escape put it away only until you write or type again. Closing
  the Record lesson window without starting, opening another window or changing worksheet also
  only step it aside until the next mark.
- **Only you can stop it:** tick ☐ **Ignore for this session** (until you close the tab) or press
  **Don't warn me** (this device; the Record lesson window turns it back on).

## v1.182.0 — The living app's corner: the QR in a square, "living app" under it, and no logo on paper

- **The corner of a living app or living question is now its QR code** in a small plain square, with **"living app"** in small type under it and a premium wand beside the words. It replaces the big wand. The code on screen is the same code the printed sheet carries.
- An app that is not online yet shows a soft gold square with the wand. It still prints with its code once the teacher exports it.
- **The app's logo is left off the paper.** Pictures marked as a logo or brand, pictures in the app's header, and a bare "Polymath Learning Centre" line are skipped when the app is read.

## v1.181.0 — 📝 Living questions in the question bank's format, a tiny 🪄 and a small QR

- **As a question is laid out exactly like a question from the Science portal's question bank.** It is painted by the same painter (`QuestionBank.paintQuestion`): the question's words, the diagram, the table as a real table, each part with its [marks] on the right, and ruled working lines under each part. It is one picture on the page, not loose text boxes and lines.
- **The app's own furniture stays off the paper.** Keyboard hints ("Ctrl + Enter checks"), "Stuck on (b)?" scaffolds, model working, checker summaries ("Answers: (a) ? (b) ?", "6 lines"), labels like "Question", details/hint/help boxes and live status lines are no longer read as the question.
- **The big "Tap to bring it alive" panel is gone.** A living app or a living question carries just a tiny 🪄 at its top right; a tap anywhere on it still brings the app alive. ➕ Add to page shows the app's title with the tiny wand at once, then what the app draws (its diagrams and tables) under the title.
- **On paper the QR code is a small plain square in that top-right corner**, with no pad, border or label. Apps added before this release keep their old cover and QR place.
- Model answers (when ticked) are written on the painted working lines, as the teacher's own text boxes.

## v1.180.0 — 📝 "As a question" reads the app itself

- An app with no question block is now run once, out of sight, in its own sandbox, and read as it is drawn. Before, "As a question" put only the app's title and a generic living-app window on the page.
- What goes on the page:
  - **The question:** the app's words go in a text box. The app's heading, any "tap the wand" line, its buttons, sliders and labels, and anything hidden (such as an answer) are left out.
  - **The parts:** lines starting (a), (b), (i) and so on each get their own box, with their [marks], and ruled working lines under each part sized by the marks.
  - **The figure:** the app's SVG diagrams (in the app's own colours), its canvases (even ones drawn by animation), its pictures and its tables become one figure. The figure sits beside the gold strip that carries the printed QR code, and a tap on it still brings the app alive.
- An app *with* a question block keeps its own words. If that block has no figure, it borrows the pictures the app draws.
- The cover goes on only when the app draws nothing that can be copied.
- When you change an app, its question's picture is redrawn from the new app.

## v1.179.0 — ☁ The living app library is where an app lives, 📝 an app as a question, 📋 a prompt for any AI

- **Adding a living app saves it to your library in the cloud first.** The app is hosted (the same
  content-addressed file a print makes, which belongs to no worksheet) and filed in
  `users/{you}/livingApps` before anything goes on a page. Its link and QR code open that hosted copy,
  so **deleting a worksheet — or every worksheet it was ever on — never breaks a code**.
- **No worksheet needed.** With nothing open, the adder says **☁ Save to library**; with a worksheet
  open it offers **➕ Save and put on the page** beside **☁ Library only**. 📚 App library has
  **➕ New app** too.
- **From the library onto any worksheet.** Each app in 📚 App library has **➕ Add to page** and
  **📝 As a question**: the hosted copy is fetched and put on the page in view. A new filter shows
  apps **On no worksheet** or **With a question**.
- **📝 As a question** turns one app into a question on the paper: its words in a text box, its
  diagram as the picture a tap brings alive (with a gold strip for the wand on screen and the QR code
  on paper, never over the diagram), each part with its marks, and ruled working lines under each
  part. Each part and its lines move as one group; the whole question is one undo step; it starts
  where you are looking and tightens its lines (then leaves a few out, and says so) rather than run
  off the page. ✍ It can also write the app's model answers in the working space — as your own
  answers, hidden while students practise.
- Practice keeps the question's words, lines and picture as locked copies, and the questions-only
  print keeps them. The style training never learns a question's words as an answer, and the answer
  key is told them as questions.
- **📋 AI prompt** (in the adder and the library): one prompt for ChatGPT, Claude or Gemini that makes
  them write a living app in exactly the shape this app reads — one self-contained file, the 🪄 wand
  the stage looks for, nothing the sandbox refuses, and the question block
  (`<script type="application/json" id="polymath-question">`) with its figure, parts, marks, lines and
  model answers. Pick the level, subject and topic; **Copy**, or **Copy and open** ChatGPT / Claude
  (typed in) / Gemini. Paste the AI's whole reply into the adder — the app is taken out of it.
- Checks: `tools/living-question-tests.mjs` (the question block, the layout, the QR strip, the prompt,
  the wiring) and `tools/living-library-check.mjs` (a pasted AI reply → library → page as a question,
  library only, a deleted worksheet, from the library onto the page, the prompt, a student).

## v1.178.0 — 🔳 Read QR: drag over a QR code and open it in a window here

- **A 🔳 Read QR button** on the toolbar, beside Snip & pin (**Shift+Q**). Press it and drag a box round
  any QR code on screen: on the worksheet, on a pinned snip, on a living app's own code card, on any
  picture. What the code points to opens in a **window inside the app**.
- **The window** moves by its title bar, **resizes from every edge and corner**, fills the screen (▢ or a
  double-tap on the bar), folds to its bar (–), reloads (⟳), goes back to where the code pointed (←),
  opens in a new tab (↗) and copies the link (📋). Up to four can be open at once; the same code read
  twice raises the open one. Where the last window stood is remembered on the device.
- **A snug box still reads.** The code's white margin is put back before it is read, the worksheet is
  painted sharper than the screen (the same painter Snip & pin uses), and a light code on a dark card
  reads too. A box with no code in it says so, and the layer stays up to try again.
- **Only a web link opens in the window.** Text, an email address, a phone number or a Wi-Fi code is
  shown as words with a Copy button (a Wi-Fi code shows its network and password); a `javascript:` or
  `data:` link is never opened. Some sites refuse to be shown inside another app; the window always
  has ↗ Open in a new tab for those.
- It is for everyone: teacher, students and share-link visitors. A change of person closes every window.
  Nothing read is stored or sent anywhere.
- Checks: `tools/qr-reader-tests.mjs` (the geometry, the safety rules and the shipped decoder on real
  codes) and `tools/qr-reader-check.mjs` (real Chromium: drag → window → the site loads, move, resize
  from edges and corners, fill, fold, no-code, text and `javascript:` codes, a picture off the
  worksheet, a change of person, a phone).

## v1.177.0 — 🔁 Replaced worksheet PDFs open as the new file

- **A worksheet PDF replaced in Polymath Online** (its *Replace PDF* button on the admin class page)
  keeps its storage path, so every Ans Key save still writes the same `storagePath`, and gets a new
  `pdfVersion` (milliseconds) on its `pdfAnnotator` document.
- **The class worksheet cache follows that version.** `onlinePdfBytes(storagePath, version)` and
  `onlineCachedPdf(storagePath, version)` key on path plus version, so the Up next card, Download,
  Print and opening the worksheet never hand back the old file; the device keeps only the newest copy
  in `polymath-online-worksheets-v1`. Opening a replaced worksheet checks with the server instead of
  the browser's HTTP cache. Worksheets that were never replaced behave exactly as before.
- Tests: `tools/online-tests.mjs` (versioned cache, old copy dropped, every caller passes `pdfVersion`).


## v1.176.0 — 📌 Current worksheet and Next worksheet, loaded from Polymath Online

- **Each Polymath Online class now shows two worksheets in its lesson**: the one the class is on and
  has yet to finish, tagged **▶ Current worksheet**, and the one after it in the class list, tagged
  **⏭ Next worksheet**. Both sit at the top of their lesson time, in that order, and each card says its
  place in the class list (*#3 of 8*). Before the first lesson, worksheet 1 is current and 2 is next.
- **The next worksheet loads by itself.** The rest of the class list waits in a folded
  **📥 Queued in class lists** band at the foot of the teacher's list. When the class moves on, the Next
  worksheet becomes Current and the one after it comes out of the queue as the new Next, on every open
  device at once, with no reload.
- **A worksheet is finished when the class moves past it**, either way:
  - open the Next worksheet (as before, opening worksheet *n* puts the class on *n*), or
  - tap **✓ Finished · load the next worksheet** under the Current worksheet card.
  Either one releases to students as far ahead as before (five past the class).
- **Preparing ahead does not move the class.** Opening a worksheet from the Queued band says
  *Opened to prepare* and leaves the class where it is, so an answer key can be written weeks early.
- On a class's own day, its Current and Next PDFs are fetched onto the teacher's device as soon as the
  app opens, so the next lesson opens even when the Wi-Fi does not.
- Students see the two tags on what has been released to them. What a student can see is unchanged,
  and a student never sees the queue or the Finished button.
- Checks: `tools/online-tests.mjs` (the rules) and `tools/class-queue-check.mjs` (the list in a real
  browser, on a desktop and a phone).

## v1.175.0 — 🏰 Homework earns 2 points on the quest rules

- **The lesson start's third rule now reads** *Complete your homework, if any was set — and take note
  of any new homework*, with **+2 points** beside it like the camera and the quiet rules.
- **A board you saved before this release is updated by itself**, but only when its homework line is
  still exactly the old wording with no reward. A line you rewrote, or already gave a reward, is left
  as you wrote it, and once a board is saved again it is never changed for you (take the points off and
  they stay off).
- The points on the board are what the class is told; you still give them out the usual way (the wheel's
  points or the Reward window).

## v1.174.0 — ⏺ "Not recording" comes up when you write, and can be ignored for the session

- **It came up too rarely.** It waited for the worksheet to be saved, stood down while an older lesson
  was still waiting to be saved, stood down whenever any window had been opened, and needed three marks
  inside 45 seconds. Any one of those kept it away for a whole lesson with nothing saying why.
- **Now two marks within a minute are enough**, on any worksheet — saved or not. On a worksheet that is
  not saved yet the card says so, and **● Record now** takes you to Save first.
- Only the Record lesson window itself stops it. Another window that comes up over the card still takes
  the card away.
- **☐ Ignore for this session** on the card keeps it quiet until you close the tab or the app; it comes
  back by itself next time. *Don't warn me* still turns it off on this device, and the Record lesson
  window's switch turns both back on.

## v1.173.0 — ⏺ "Not recording": a warning when you write and nothing is recording

- **When you write on a saved worksheet and no lesson is recording, a small card comes up over the
  top of the page**: *Not recording — your writing is not going into a lesson.* It waits until you
  are really writing (three marks within 45 seconds), so a single tick or correction never sets it off.
- **● Record now** opens the Record lesson window straight away, on the camera and microphone you
  chose last time, with **Start recording** lit up — one more tap and the lesson is going down.
- **Not now** keeps that worksheet quiet for ten minutes. Left alone, the card fades after 15 seconds
  and stays away for three minutes. **Don't warn me** turns it off on this device; the Record lesson
  window has *Warn me when I write without recording* to turn it back on.
- It is the teacher's only — never a student, a share link, *Practise as* or practice mode — and it
  never takes the focus, stops a stroke or covers the toolbar. It goes away by itself the moment a
  recording starts, the Record window opens, or the worksheet or the account changes.

## v1.172.0 — 🔎 A search bar for every button

- **The search is a real bar now**, first on the toolbar: *Search buttons — lasso, rubber, print…*.
  It used to hide behind a small 🔎 icon and two shortcuts.
- **Tap it** and the buttons you used most recently drop down under it. **Type** and the matching
  buttons drop down instead — each with its icon, what it does, where it lives and its shortcut.
  **Tap one** (or ↑ ↓ and Enter) and it is pressed for you, exactly as if you had found it, and the
  real button flashes where it sits.
- **Ctrl+K** (⌘K on a Mac or an iPad keyboard) and **/** jump straight into the bar. With the
  toolbar folded away they still work: the centred search box opens instead.
- ✕ clears what you typed; Esc empties it and hands the keys back to the page; tapping somewhere
  else just shuts the list and keeps your word for next time. Nothing typed in the bar ever fires a
  tool shortcut.
- Students have it too, and only ever see their own buttons. On a phone the bar takes a row of its
  own, full width.

## v1.171.0 — 🚪 The rune door, premium: the real logo and a door that looks the part

- **The rune now carries the Polymath logo exactly as it is**: traced point by point from the
  centre's own logo file, two isometric bars crossing into an M, in its own teal and magenta. The
  door's glow, sparks and the inscription's light use those same two colours.
- **The door looks the part.** Oak planks with real, lit grain and knots in a heavy frame;
  wrought-iron straps with scrolled hinges, hammered texture and domed rivets standing off the wood;
  a brass seam; a ring pull on a rosette. The arch and jambs are rough-hewn, bevelled stone, the
  inscription is cut into it and gilded, and the keystone carries the logo in enamel.
- **The rune is a jewel**: a faceted brass star on an iron boss, a gilded bezel, a band of enamel
  with the rune letters and eight teal and magenta gems, and the logo under glass.
- **Light**: torchlight pools on the wall, light leaks round the seam and spills under the door, and
  the inscription now glows clearly as it lights.
- It runs as smoothly as before: the still stone is drawn once, and only what moves is redrawn.
- "Welcome, adventurer" is centred again (it had drifted to the right).

## v1.170.0 — 🔎 Search every button

- **Ctrl+K** (⌘K on a Mac), **/** or the new 🔎 at the start of the toolbar opens a search box.
  Type what you want and the matching buttons come out, each with its own icon, what it does,
  where it lives (e.g. *in the Tools menu*) and its keyboard shortcut. **Enter** or a click presses
  it, and the real button flashes where it sits so you learn where it is.
- **It understands the words you would use**, not only the button's own name: *rubber* finds the
  Eraser, *spin names* the Name wheel, *select many* the Lasso, *print worksheet* Print questions,
  *screenshot* Snip and pin, *new page* Blank page, *marks* Award marks. Typos (*lasoo*, *erasr*),
  half-typed words (*calcu*), initials (*pa* = Print answers) and shortcuts (*shift+s*) all work,
  and every word you type must match, so *print answers* never offers Print questions first.
- With nothing typed it offers what you used recently. ↑ ↓ move, Esc closes.
- It only ever offers the buttons you can see: a student never sees the teacher's buttons in it,
  and pressing a result is the button's own click, so it can do nothing the button would refuse.

## v1.169.0 — 🕒 Each lesson time folds to one row

- **Before:** picking a day in the worksheet list showed every worksheet of every lesson that day in
  one long column, so finding the 5pm class meant scrolling past the whole 3pm class first.
- **Now** every lesson time is a single folded row that says what is inside it: the hours, the
  level(s) and subject(s), how many worksheets, and a ★ when one is marked to open. Tap a row to open
  just that lesson; tap it again to fold it. The whole-week list works the same way.
- **▾ Open all / ▸ Fold all** sits in the day bar beside ✕ Whole week.
- A student's own class opens by itself on their class day. What you open stays open while you use
  the app (a save or a star no longer snaps it shut), and the list starts folded again next visit.
- Dragging a worksheet onto a folded lesson opens it, and the lesson it lands in stays open.

## v1.168.0 — 🚪 The rune door: students open the lesson with the Polymath rune

- **🚪 Rune door** (teacher toolbar, beside 🏰 Lesson start) has one switch: **Show the door to
  students**. Every student's screen is then covered by a heavy medieval door in a stone arch,
  torches flickering either side and embers drifting up. **POLYMATH LEARNING CENTRE** is carved
  round the arch (the teacher can change the words), the same words run in runes along the step,
  and over the seam of the two leaves sits the rune: a gold eight-pointed star round the Polymath
  logo.
- **A touch on the rune** lights it in the centre's teal and magenta, lights the inscription letter
  by letter from teal to magenta, spins the rune faster and faster throwing sparks, bursts it into
  light, and swings both leaves open inward. **The worksheet loaded behind the door is what you see
  through the doorway** as it opens, then the view pushes through the doorway and the door is gone.
  The welcome names the student.
- It opens once per student per device. **🔁 Show it again** brings it back for everyone; turning
  the switch off takes a door that is still shut off every screen. **👁 Preview** shows it on the
  teacher's own screen (e.g. the projector) without recording anything.
- **Made with HyperFrames.** Every motion is a GSAP tween, and `rune-door.html` is a HyperFrames
  composition of the very same scene: `npx hyperframes render rune-door.html` writes the door as an
  MP4 (with a worksheet waiting behind it). GSAP 3.13.0 is vendored in `vendor/`.
- A device that asks for less motion still gets the door and the rune; it fades instead of spinning.

## v1.167.2 — 💍 Both rings can be worn from the treasure bag

- **The bug:** in My Hero, a student with two rings pressed **Equip to Ring 1** on the second one
  and it took the first ring off, even though Ring 2 was empty. Every ring belongs to either "Ring 1"
  or "Ring 2", so any student holding two of the same kind hit this. A student with two copies of
  the same ring could never put the second copy on from the bag at all.
- **Now** the bag's Equip button puts a ring on whichever ring finger is free, its own first, and
  only swaps one out when both are full. A spare copy of a ring already worn offers the other ring
  slot. The teacher's hero journal uses the same rule. Other gear is unchanged.

## v1.167.1 — 🏆 A name added in the Reward window can be found by the student

- **The bug:** a student added from the Reward window could sign in to the rewards app and not find
  their name. There a student chooses level → class → name, and the name had to match on level too.
  The Reward window prefilled the level from the *worksheet* (a P5 worksheet in a P6 class filed the
  pupil as P5), and allowed no level at all.
- **Now** the level box starts on the class's own level, a name needs a level before it can be added,
  and `p5` or `Primary 5` is saved as `P5`. A student with no level shows *no level* in the list.
- The rewards app (v1.3.2) was fixed alongside: it finds a name by its class whatever its level, offers
  **Not sure — show every class**, and shows a name the teacher adds without the student reloading. So
  students already added with the wrong level, or none, can find themselves today.

## v1.167.0 — 📚 The living app library: every code remembered, emailed for revision

- **📚 App library** (teacher toolbar, beside 🪄 Living app) lists every living app
  you have used, each with its own link and QR code and the worksheets it is on
  (newest first). Search by name or worksheet, or narrow to a level and subject.
- **It fills itself.** Every save gives each living app on the worksheet its code
  (the same one an export prints) and files it. **🔎 Find on all worksheets** reads
  the worksheets saved before this, once.
- **📨 Send for revision.** Tick the apps, tick the students (everyone who signs in
  with Google, narrowed by level and subject) and add any other address, such as a
  parent's. **✉ Open in Gmail** opens the email in your own Gmail, already
  written: the students are in Bcc, there is a subject, your note, and each app's
  link on its own line. Read it over and press Send. **Mail app** uses the device's
  mail app instead, and **📋 Copy** copies the message for WhatsApp or Google
  Classroom.
- The library notes how many times each app has been emailed, and when. **✕**
  forgets an app (it asks first), and its printed codes keep working.
- It is the teacher's own. Students never see it, and it closes the moment the
  device is handed over.

## v1.166.0 — 🏰 Lesson start: today's quest rules, behind a castle gate

- **🏰 Lesson start** (teacher toolbar, beside the Wheel) opens a full-screen
  cover, *Today's Quest*, peppered with stickers of the Wheel Quest heroes,
  bosses and Chung: small, soft pastel versions of the artwork, spread evenly
  across the page with a die-cut white edge and a tilt, slapped on one after
  another. They keep clear of the title and the rules.
- **Tap the cover (or press Enter) and a castle gate swings shut across the
  screen**: the doors meet with a shake and a puff of dust, the bar drops
  across them, then lifts, and the doors open onto the quest rules.
- The rules start as the three you asked for: online students keep their
  camera on for the whole lesson (+2 points), physical students focus and keep
  quiet (+2 points), and everyone notes the homework. **✎ Edit** changes any
  line, its icon and its reward, adds lines (up to eight), reorders them or
  puts the original three back. They are saved to your account, so every
  device shows the same rules, and kept on the device too.
- **↺ Cover** goes back to the cover for the next class, **⛶** goes full
  screen for the projector, and Esc closes it.
- Teacher only: it is hidden from students, share links and "Practise as", and
  closes the moment the device is handed over.

## v1.165.0 — 📲 Simpler QR codes

- **A living app's code is much plainer now: 33 × 33 squares instead of 41 × 41.** Its link
  packs the app's fingerprint and its Storage key into 31 characters
  (`living.html?AAY0Rr…`), down from about 105.
- **Every QR code uses low error correction**, so it has fewer, bigger squares; the worksheet's
  front-page code is printed a little larger too (72 pt, was 64).
- Codes already printed in the long form still open their app.

## v1.164.0 — 📲 The living app window has its own QR code

- **Opening a living app now shows a QR code in the corner of its window.**
  It opens that app alone (`living.html`), never Ans Key, so a class can scan
  it off the projector and play with the same app on their phones.
- Tap the code to make it bigger; ✕ hides it and **📲 QR** in the window's
  header brings it back.
- The teacher's first open puts the app online, exactly as an export does
  (once per app, reused after). A student sees the code once the app has been
  put online; before that, no code and nothing is uploaded.
- The worksheet's own front-page QR code (to the worksheet in Ans Key) is
  unchanged.

## v1.163.0 — 📲 A QR code on every living app, for the printed sheet

- **Exporting or printing a worksheet puts each living app online** in the
  centre's Firebase Storage (`pdf-annotator/living-<hash>.json`) and prints a
  **QR code on its cover**, with the words "Scan to open the app". The digital
  PDF also links the whole cover to it.
- **A student scans it on a phone** and the app opens straight onto the stage
  in `living.html`: the same sandbox, the same wand, no sign-in. Closing it
  leaves a 🪄 Open the app button to go back in.
- **One file per app.** The file is named after the app's content, so the
  same app on ten worksheets is one upload, and an app changed with ✎ Change
  app gets a new file and a new code. A printed code never starts opening a
  different app.
- The first export is the teacher's: it uploads, and the link is saved on the
  worksheet. A student printing the sheet afterwards gets the same code
  without uploading anything. An app that cannot be put online still prints,
  without its code, and the teacher is told.

## v1.162.0 — 🪄 Living apps: bring a question alive

- **🪄 Living app** (teacher toolbar, beside 📚 Question bank) adds an
  interactive HTML app to the page — a living diagram, a simulator, a slider
  lab. Choose or drop an `.html` file, or paste its code; it runs in a preview
  straight away, and its title is taken from the app itself.
- **On the page it is a picture**: a painted cover with a magic wand on it. It
  moves, resizes, locks, prints and saves like any pasted picture.
- **🪄 Bring alive** (on its bar for the teacher, a tap for a student or a
  share-link visitor) opens the stage: the wand sweeps across, sparkles burst
  and the app wakes up. If the app has a magic wand of its own (like the
  ballast-tank diagrams) the stage's wand picks it up and touches the picture,
  so the diagram starts moving at once. **🪄 Wave the wand** (or W) steps it on;
  **↺ Start again** reloads it.
- **✎ Change app** swaps in a new version or renames it in place.
- **The app is sealed off**: it runs in a sandboxed frame that cannot read the
  worksheet, the account or the device's storage, and cannot send anything
  anywhere. Pictures from the web and Google Fonts still load.
- Practising keeps living apps on the page (locked), and the questions-only
  print keeps their cover.

## v1.161.1 — the offline screen shows its picture

- Opened with no connection, the installed app's "You're offline" screen now
  shows the Answer Keys icon instead of a broken picture (the picture travels
  inside the page).

## v1.161.0 — 📲 Install Ans Key as an app

- **📲 Install app, in the header** (beside 🧭 Apps), for everyone: students,
  the teacher and share-link visitors. On Chrome and Edge (PC, Mac, Chromebook,
  Android) it opens the browser's own install prompt. On an iPhone or iPad it
  shows the three steps for Share → Add to Home Screen, and on Safari on a Mac
  it shows File → Add to Dock. Other Android browsers are sent to Chrome, which
  installs it with no Play Protect warning. On a phone, and on most iPads, the
  button shows just 📲. Long-press it to see what it does.
- **It disappears once the app is installed**, and inside the installed app.
  It never shows inside Polymath Online's answer-key window either. Only the
  top window can install anything, and the portal has its own button.
- **A small floating Install app button** (bottom right, with × to put it
  away for three weeks) appears only on a screen with no header. It stays away
  in full screen, with the banner hidden, and while a lesson records the
  window, so a clear screen stays clear.
- **New icon and name.** Installed, it is **Answer Keys**: an orange key on
  peach, matching the Answer Keys tile on the student dashboard. It is the same
  app as before, so a copy already on a Home Screen or desktop updates in place
  rather than turning into a second icon. On an iPhone or iPad, an icon added
  before this update keeps its old picture until it is added again.
- **Opened with no connection**, the installed app shows a short "You're
  offline — Try again" page instead of the browser's error. Nothing else is
  cached: every release still arrives the moment it is published.
- Opened from the Home Screen, it still has no browser bars at all, which is
  still the reliable way to get a truly full-screen worksheet on an iPad.
- The old `logo-192.png` / `logo-512.png` are replaced by `assets/app-icons/`.

## v1.160.0 — Full treasure shop and long-term savings

Heroes & Quests now stocks all 270 illustrated treasures, from Common through
Unique: equipment for every slot, pets, runes and potions. Browse by rarity or item
type, search by name, and filter to purchases within your balance. The original
starter supplies keep their prices; stronger tiers cost 500 (Epic), 1,500
(Legendary), 2,500 (Mythical) and 3,000 (Unique) quest points.

The 3,000-point target represents about five teaching months at five victories per
week: four ordinary victories and the fifth-win guardian pay 150 points, repeated
over 20 weeks. This is a savings estimate; extra lessons or empowered bosses can
shorten it. Shop equipment has no rolled sockets and retains its listed powers.
Purchases use canonical server prices, atomic receipts and the permanent item
ledger, so retries charge once and purchased treasures can be restored.

## v1.159.0 — Larger bosses, avatar tailor and quest shop

Bosses occupy more of the arena and the Emerald Trail scene has a darker backdrop,
so characters and opponents remain clear. Students can customise their skin, hair,
eyes, hairstyle and clothing in My Hero, then unlock permanent cosmetic outfits.

Present heroes earn 25 quest points per ordinary boss victory, 35 for an empowered
boss and 50 for a chapter guardian. The shop sells potions and equipment up to rare
rarity, with no sockets or granted skills; mythic and unique drops remain stronger.
Purchases use server prices, atomic saves and durable receipts so retries cannot
charge twice. Existing saved battles, attendance and the permanent item ledger are
preserved.

## v1.158.0 — 🎁 Give a hero an item, and 📜 every drop kept for good

- **Click a character in the Battle window and give them an item.** The hero journal
  now has **🎁 Give an item**: pick a rarity (or 🎲 Random, which uses the ordinary
  drop odds), a type (equipment, pet, rune or potion), optionally the exact item, and
  how many copies. The server rolls Random, so it cannot be nudged from the browser.
- **📜 Drop history.** Every item a hero gains — victory treasure, the roadside chest,
  bonus runes, personal treasure, forging, teacher gifts and restores — is written to a
  permanent, append-only ledger in the same save that gives it. Nothing ever edits or
  deletes an entry. Each row shows when, where, the rarity and how many the student owns
  now, with **↩ Restore** to give it back if a bug ever loses it (a second restore asks
  first).
- **Drops to unlinked wheel names.** Treasure won by a wheel name that is not linked to a
  register student used to vanish with the throwaway hero. It is listed under
  *Drops to unlinked wheel names*, and can be given to the right student.
- **Earlier victories are recovered.** The last saved victory in each lesson is copied
  into the ledger the first time the history is opened.
- **A gift during a fight goes into the fight too.** The encounter's hero is written back
  over the saved profile after every answer, so an item added to the profile alone would
  be lost at the next turn; it is added to both, together.

## v1.157.2 — ⚔ Points awards save again after a team combo

- **"Your hero could not be saved" on every points award is fixed.** Once a lesson's
  class reached a Together strike combo, the battle log carried an empty skill field
  the cloud refuses, so the whole award (marks, XP and damage) was rolled back and
  every award after it failed the same way. Nothing was lost: the retry now saves.
- The cloud now drops an empty field instead of refusing the save, and logs the
  real reason when a hero save does fail.
## v1.157.1 — The small wheel fits 2v2 and 3v3 fights

- **Minimised, the wheel now shows a team fight properly.** Your students sit in one row,
  the enemies in the row below, each in a card with their picture, name and HP bar.
- Before, two or three enemies were stacked on top of each other and spilled out of the
  small window, over its title bar, the ✕ and the points box.
- When the points box is showing and the rows are short, each picture moves beside its
  name so it stays big enough to recognise. 1v1 fights look exactly as they did.

## v1.154.0 — 🗑 Delete a consult from the list

- **Every entry in 🙋 Consults has a 🗑 Delete button**, on the right of its row, in
  every tab: To do, Answered, Calls and All.
- **It asks first, on the row itself.** The row turns red and says exactly what goes —
  the video answer too, if there is one — with Cancel beside 🗑 Yes, delete. One stray
  tap never removes anything.
- **It is removed from the cloud for good:** the consult, the writing on it, the page
  pictures and the video answer you recorded. The student no longer sees it in
  🎬 My answers either. A call still open ends for the student.
- Only you can delete; it is not offered to students or on a "Practise as" device.

## v1.153.0 — 🔄 Turn a student's live cam, and it stays turned

- **⟳ on each student's tile turns their picture a quarter clockwise** — 0° → 90° →
  180° → 270° → upright, round and round. For a phone or tablet camera held sideways,
  so their working reads the right way up. It always turns clockwise, even from 270°.
- **The button shows the angle** (⟳ 90°) once a student is turned, and the enlarged
  view has its own ⟳. With a student enlarged, **R** turns them too.
- **It is remembered per student** on your device: when they press Share again,
  reconnect, or you reopen 📹 Live cams, they come back turned the way you left them.
- **Only your view turns.** Nothing is sent to the student. 📌 Put on page and ⬇ Save
  frame take the picture the way you see it.

## v1.152.0 — 🙋 Every consult, kept in one place

- **🙋 Consults** in the header opens a list of every call and question students have sent
  you, including the ones you hid and the ones that are finished. Search it by name,
  worksheet or words, and filter it: waiting, questions, answered, talked.
- **The videos you sent are kept there too.** ▶ Watch plays any answer again, and
  📝 Answer again records a new one. A question still waiting opens the recorder.
- **📚 All consults** sits under the pop-up cards, so a card you hid is one tap away.
- Students see their own answers in Study Buddy under **🎬 My answers**.

## v1.151.0 — 📝 Answer a student's question with a recording, right here in Ans Key

When a student in Study Buddy cannot get you on a call, they can leave a question. They
mark the part of the page and type or say what they want to ask. It now comes to Ans Key
as well as Study Buddy.

- **📝 question cards.** *"Mei left a question"*, with the worksheet, the page and their
  words, in the top-right corner. It stays there until it is answered. **Hide** only hides
  it on this screen.
- **📝 Answer opens the recorder here,** with no new tab. You see their page with the
  part they boxed and their question. You write on it with three pens and can turn
  the camera on. **⏺ Record** makes one video of the page, your writing, your voice and
  your camera. Watch it back and press **📨 Send**. It goes back to the student in Study Buddy.
- **✋ Not now.** A call card now shows **Hide · ✋ Not now · Join**. Not now stops the call
  ringing and asks the student to leave the question instead, so you can answer it when
  you are free. (The old **Later** button is now **Hide**.)
- Handing the device to a student closes the recorder and the cards. `consult-answer.js`
  is the same file as Study Buddy's.

## v1.150.0 — Students can fold the start-here bar away

- The orange start-here bar now has a **▴ Hide** button at its end. It folds the bar into a slim strip so the worksheet gets the room back; **▾ Show my buttons** opens it again.
- The choice is remembered on that device, so a student who prefers it folded keeps it folded next time.
- While practising, the folded strip still says ✏️ Practising. The ❓ tour opens the bar while it runs and folds it again afterwards.
- The teacher's screen is unchanged.

## v1.149.0 — 🙋 A pop-up when a student asks for help

- When a student presses **🙋 Consult** in Study Buddy and you are signed in here, a card appears in the top-right corner: who is asking, their level and subject, the worksheet and the page, and how long ago. The tab title shows 🙋 and how many are waiting, and a short chime plays once per new request.
- **Join** opens the consult in Study Buddy in a new tab (or this one, if pop-ups are blocked). From there you see their page, talk on video and write on their screen. **Later** hides the card; the email still has the link.
- Only the teacher sees it, and never while the device is handed to a student with "Practise as". Requests older than 30 minutes, or from a device that has stopped answering, are not shown.
- Ans Key only reads the requests; Study Buddy marks them joined.

## v1.148.0 — Students can see where everything is

- **A start-here bar for students.** Right under the toolbar, in orange, a signed-in student now sees the three things they came for: 📚 **My worksheets**, a green ✏️ **Practise this worksheet** and a purple ▶ **Watch lesson video** (with how many videos the worksheet has). With nothing open it says “👋 Start here”; on a worksheet with no video it says so instead of leaving a gap.
- **Practice is one tap.** It used to be two menus deep or on a side panel. While practising, the bar shows 📋 Mark all my answers, ✨ Check one answer and 👁 Stop — show answers. Every button uses the same code as the existing controls.
- **Videos are hard to miss.** The video button glows gently, one video plays straight away and several open the list. The purple ▶ buttons on the page pulse softly for students. Reduced-motion settings turn the glow off.
- **Every icon says its name** for a student: Worksheets, Videos, Calculator, Pages, Side panel, Full screen, Ask AI, Fit page, and while practising Pencil, Text, Eraser, Undo and the rest. Print & PDF, Notes & practice and My PDFs keep their words too. On a phone the icons stay small so the bar fits.
- **❓ What do the buttons do?** walks through every button on the student's screen, one at a time, with a ring round it and a card saying what it does. It opens by itself the first time a student signs in (after the level and subject form), and the button brings it back any time.
- The empty page for a student now has 📚 Pick a worksheet, ❓ Show me the buttons and three short steps, instead of a “Start with a blank page” button they could not use.
- The teacher's screen is unchanged.

## v1.147.1 — Sound and picture stay together in long lesson videos

- Fixed lesson recordings whose voice ran ahead of the picture, worse the longer the lesson went on. Chrome records a lesson as an MP4 in fragments, and each fragment says where it really starts. When the video was made seekable before upload, those start times were ignored, so the small gap between fragments (about 30 ms of sound each time) was dropped again and again. After a few hours the voice was several seconds ahead of the writing on screen.
- The seekable copy now starts every fragment at its own recorded time. A rebuilt Chromium recording has exactly the same packet times as the original file, for both the voice and the picture.
- Applies to new recordings and the 1080p export. Lessons saved before this version keep their drift; record them again to fix them.

## v1.147.0 — Rune sockets and unique treasure

- Added 16 rune types with generated pixel-art icons: fire, frost, lightning, earth, water, wind, holy, shadow, nature, venom, arcane and physical effects, plus four unique runes. Runes can burn, weaken, break elemental defence, restore mana, heal, ward, pierce armour or unlock a special skill.
- Newly dropped weapons, armour and jewellery roll 0–3 sockets (50% / 35% / 12% / 3%). The saved roll stays with that item; existing equipment keeps its original state. Click equipped gear to open its dropdown, then choose **Socket runes**. The workshop also opens from the treasure bag in My Hero and the teacher journal. Inserting changes one copy, and removing returns the rune to the bag.
- The first occupied rune socket in the main hand, then the off hand, determines normal-attack damage type. Class skills retain their own elements. Worn rune effects combine with physical/elemental builds and party defence breaks; their actual effects and damage are saved in combat history.
- Added the **Unique** rarity (0.1%, rarer than Mythical), with 20 unique treasures across every equipment slot, pets, consumables and runes. Unique gear can grant active moves such as Dragon Breath, Cometfall and Winter Veil, or special passives such as revival, echo and cooldown haste. Unique elixirs permanently teach Dawn Aura or Starfall once per hero.
- Socket changes use canonical ownership, battle locks and immutable save receipts. Stacked copies and two equipped rings cannot duplicate a socketed rune. Equipping or changing sockets never heals or refills mana. Burn, venom and class poison share the encounter's damage-over-time cap.
- Both new 4×4 transparent sprite sheets use the original ImageGen PNGs. Full prompts, checksums and tile mappings are in `assets/battle-pixel/items/runes-provenance.json`.

## v1.146.1 — Remembered points in the mini wheel

- The minimised wheel now has one small **Points** field and a **+** button. Enter an amount and tap **+** (or press Enter) to give it to the selected student.
- The amount stays filled in after awards, turns, restoring the full wheel, closing and reloading. It is remembered on this device. Whole numbers from 1 to 10,000 are supported.
- Points use the existing reward and Quick fight service, including safe retries. The full wheel retains its preset and custom controls.

## v1.146.0 — A movable mini wheel with name slots

- Tap **–** in the wheel window for a small floating rectangle. Drag its title bar anywhere on screen; the worksheet stays usable underneath.
- The left side becomes a mission-style name reel: names roll and slow down until the selected student settles in the centre. **Turn** calls the next student using the same no-repeat round.
- The right side shows the selected hero and boss, with live HP/MP and battle animations. Point buttons remain available below, including retry if an award needs confirmation.
- Tap **▢** to restore the full wheel. Compact and full windows remember their own positions, and switching during a turn preserves the selection and fight.

## v1.145.0 — 📸 Snip & pin the answer key

- **Snip & pin** (toolbar, or **Shift+A**): drag over any part of the worksheet — usually the worked answer — and it is pinned in a small window that floats over the page. The window stays where it is while you scroll on to the next question, so the class can keep copying.
- Drag the title bar to move it. Drag the bottom-right corner to make it bigger or smaller; it keeps its shape.
- 🙈 hides the answer behind a cover while the window stays put; tap the cover (or 👁) to reveal it again. – minimises it to its title bar (or double-tap the title bar), ▢ opens it back up, and ✕ closes it.
- Several snips can be pinned at once, from any page. They are kept on this device, so they come back after a reload or when you open another worksheet.
- The picture is drawn fresh from the page itself, with your writing and cards on it, at a sharpness that stays clear when the window is enlarged. Nothing on top of the page (toolbars, messages, other pins) is ever in it.
- Pins are the teacher's only. They leave the screen when a student signs in, "Practise as" starts or a share link is opened, and come back for the teacher. They are never saved into the worksheet or printed.

## v1.144.0 — Pixel adventures, branching builds and party synergies

- The wheel and manual arena now show the party walking through four generated pixel-art worlds: Emerald Trail, Moonfall Ruins, Crystal Hollows and Ember Highlands. All 12 classes have male/female walking frames. Scenery moves during travel and stops for encounters; motion can be paused and respects reduced-motion preferences.
- Each saved checkpoint rolls an enemy (74%), a roadside blessing before the fight (18%), a guarded rare chest (6%) or an empowered uber boss (2%). Blessings activate on the first correct answer. Chest victories give each hero one additional rare-or-better item. Uber bosses have 1.8× HP, 1.25× attack and 1.6× victory XP. Existing active fights retain their health and progress.
- Added 96 skills, bringing the catalogue to 312. Every foundation class now has 30 skills across six paths; each advanced job has 24 skills. Physical, elemental and hybrid paths converge through multiple prerequisites, with the strongest moves depending on several fully developed paths. Existing skills and learned builds remain valid.
- Clerics can break physical or elemental defence for teammates. All classes can specialise in physical or elemental damage, or combine them. The scene, skill details and saved combat log identify defence breaks, their source, remaining damaging actions and actual synergy use. Support and incorrect answers preserve break duration.
- Trees expand to fit the real dependency graph, highlight all prerequisites, show current build bonuses, and support zoom, overview and keyboard navigation.
- Generated art and full prompts are recorded in `assets/battle-pixel/adventure/provenance.json`. Small nearest-neighbour game exports preserve pixel edges and sprite transparency. New rules are included in `functions/hero-game` and use the existing canonical receipts and deployment workflow.


## v1.143.0 — Lessons upload while you teach, load faster for students, and a small record pill

- **A lesson now uploads while it is being recorded.** It goes up in small pieces as you teach, so when you press Stop only the last few seconds are left to send. The cloud then joins the pieces into one video.
  - The pill shows **☁ 74%** beside the clock: how much of the recording is already saved in the cloud.
  - After Stop the pill says **Saving · 96%**, usually for a few seconds, then the lesson's button appears on the page.
  - If the tab is closed before that finishes, the lesson finishes saving by itself the next time you open that worksheet, from the copy kept on this device.
  - If the cloud cannot join the pieces, the whole file uploads the old way, so a lesson is never lost to the new route.
- **Students' videos load faster, with a progress bar and percentage.**
  - The video starts downloading the moment the lesson is tapped, at the same time as the page pictures. It used to wait for the page pictures first.
  - New lessons are saved with their index at the front of the file, so a player can start at once and jump straight to any question instead of reading from the beginning. Lessons recorded before this update still play as before.
  - Under the replay title a bar shows **Loading lesson · 42%** until the lesson can play, then **Loaded 63%**: how much of the whole lesson is on the device. It fades away at 100%.
- **The recording bar is a small pill in the bottom-left corner** while you record: a red dot, the clock, the cloud percentage and Stop & save. Hover over it for the full status. When recording the worksheet window it sits in the top-right corner of the toolbar instead, so it is never in the video. The full bar only comes back if a save needs you (Retry, Download, Discard).

## v1.142.0 — Deeper skill trees, and enemies that grow with the class

- **Every skill branch is two tiers deeper**, for all four classes and all eight advanced jobs: 72 new skills, 216 in total.
  - Base classes gain a **mastery passive at level 7** and an **apex skill at level 10** in each branch (3 SP each).
  - Advanced jobs gain a **grandmaster passive at level 30** (4 SP) and an **apex skill at level 35** (5 SP) in each branch, such as Empyrean Judgement, Sanguine Ragnarok, Singularity Shot, Primordial Inferno, Stop the Clock and Written in the Stars.
  - Apex skills have a gold-glow frame on the tree. Skills already learned keep their level and cost.
- **Enemies now scale with the party's level.** A new encounter gets an enemy level, leaning towards the class's strongest hero, shown as **LV N** beside the enemy's name.
  - Each level adds 12% health, 4% attack and a little armour (up to +15%), and victory experience rises 4% per level.
  - **No single answer can take more than a quarter of an enemy's health**, however many points are awarded or how strong the skill is, and burns tick for at most 8%. An enemy always needs at least four correct answers. One-Punch Chung's summon still ends a fight at once.
  - Fights already running when this was deployed finish under the old rules; the next enemy is scaled.

## v1.141.0 — The model suite is now the Bar Model Studio's drawing board

- **Model suite** on the toolbar opens the drawing board from the Bar Model Studio (polymathlc.github.io/model) in a floating window. It is for drawing models only: there are no questions, no scenarios and no AI marking.
  - Tools: Select, Bar, Split, Razor, Shade, Label, Brace, Arrow, Divider, Equal, Align and Pen, plus Erase, Copy, Paste, Undo, Clear and six bar colours. The keyboard shortcuts are the model app's own (B bar, S split, R razor, H shade, T label, C brace, A arrow, D divider, G equal, L align, P pen, E erase, V select).
  - Keys pressed while drawing stay in the window, so they never switch the worksheet's tools.
- **📌 Put on page** puts the model on the page you are looking at as a frameless picture. Drag it, resize it from a corner, lock it, and it saves, prints and exports like any pasted picture.
  - Select it and press **✎ Edit model** to open it back up with every bar still a bar. **📌 Update on page** then redraws that same picture.
  - **New model** starts an empty board. Undo brings the last drawing back.
  - The board you are working on is remembered on this device.
- The old manual panel (draw, cut, join, arrange and the ready-made templates) has been removed. Bars it made on older worksheets still show, print and export as before.

## v1.140.0 — Portrait 9:16 recording for Instagram

- With **Record the worksheet window** ticked, Record a lesson now has a **Frame** choice: **Whole worksheet area** or **Portrait 9:16 for Instagram**.
- Portrait records only a tall 9:16 box in the middle of the worksheet.
  - While you record, an orange outline shows the box and the worksheet outside it is dimmed. The outline is never in the video.
  - A question window opens inside the box.
  - A camera goes in the corner you chose. "Own column" goes bottom right, because a portrait video has no room beside it.
- The replay shows a portrait lesson in a tall, narrow window. **⬇ 1080p** exports it as a 1080 × 1920 portrait video, ready for Instagram.

## v1.139.0 — Choose where you appear in the video when recording

- **Record a lesson** has a new **You in the 1080p video** box under the camera preview. It shows only when a camera is chosen.
  - **Size:** Small, Medium or Large.
  - **Position:** Top left, Top right, Bottom left, Bottom right, or Own column on the right.
  - A small map shows where you will sit. The choice is remembered on this device. The default is your own column, medium.
- The lesson keeps that choice, and **⬇ 1080p** opens on it. The export window can still change it. It now also has a **Corner** row, so the corner camera can go in any of the four corners.
- When you record the worksheet window, your camera is painted where you chose as it records. The own-column choice adds a dark column beside the window. The export shows that video as it is.
- Older lessons, and lessons without a camera, export exactly as before.

## v1.138.1 — Captions are always English

- Captions came out in Malay because the transcription was left to guess the language. Every request now says English (`language: en`), with an English prompt, so a Singapore classroom is never heard as Malay again.
- The captions file and the lesson are stamped English. A lesson captioned before this has no stamp and may be Malay, so it now reads as having no captions: students see none, and the teacher's ✨ Captions button (or ✨ Write captions in the export window) remakes them in English.

## v1.138.0 — Captions on a lesson, written by ChatGPT

- **CC on the replay bar.** On a lesson with no captions the teacher sees
  ✨ Captions: one tap sends the lesson's sound to ChatGPT (OpenAI's
  transcription model, on the key saved in AI Engine), and the captions come
  back timed to the voice. After that the button is **CC on / CC off** for
  everyone who watches, and the device remembers the choice.
- **The captions are a file beside the lesson** (`…captions.json` in Storage),
  so they are made once and every student and share-link visitor reads them
  without anything being sent to ChatGPT again.
- **⬇ 1080p has a Captions row: On / Off.** On draws the captions into the
  video itself, near the bottom of the page. A lesson with no captions offers
  ✨ Write captions with ChatGPT right there.
- A long lesson is decoded in the browser and sent as ten-minute pieces, so a
  lesson longer than OpenAI's 25 MB upload limit still gets captions.
- Without a ChatGPT key it says to add one in AI Engine.

## v1.137.0 — A lesson recording can record the worksheet window

**Record a lesson** has a new switch: **📺 Record the worksheet window**. Turn
it on and the recording is a real video of what you do in the app, the
question windows and their 🧩 apps included, so it can be your video
explainer.

- **When you press Start, choose “This tab”** in the box your browser shows.
  Everything below the toolbar is recorded: the page, your writing, a bank
  question you open, the answers you type into it and the app you play with.
- **The toolbar is left out.** The header, the toolbar and the floating tool
  bars are not in the video. While it records, the recording bar sits up over
  the toolbar, and a question window opens inside the recorded area.
- **Your camera rides along** in the corner if you chose one, and your voice
  is recorded exactly as before.
- **The replay shows the recorded window large**, and **⬇ 1080p** turns it
  into a 1920 × 1080 video file to share.
- Stopping the share from the browser's own bar stops the lesson and saves it.
- **⬇ 1080p has a new Video size choice: Small, Medium or Large.** It sets how
  big your camera video is inside the exported video, beside the page or in
  the corner. Medium is the size it always was, and your choice is remembered.
- It needs Chrome, Edge or Safari on a computer. An iPad does not let a web
  page record its own screen, so there the switch says so and stays off.

## v1.136.0 — Questions from the Science portal's question bank

A new **Question bank** button (teacher only, beside the page tools) opens the
question bank you built in the Science portal (`/cer`). Search it by words,
topic or level, look at a question in full, and press **➕ Add to page**.

- **On the page it is just the question.** There is no window, heading or
  border round it, only the question itself as a clean picture. You can move
  it, resize it from a corner, lock it, erase around it and print it like any
  pasted picture.
- **Select it and it shows you what it is.** A note under it says it is a
  question from the bank, with **▶ Open**, **🧩 Show app**, 🔒 Lock and 🗑 Remove.
- **▶ Open shows the whole question in a clean window** where it can be done:
  - Pick an MCQ option.
  - Fill in the blanks.
  - Write the written answers.
  - **✓ Check** marks the options and the blanks, then reveals the model
    answers, the explanation and any answer diagrams.
  - **✨ Mark** asks Chung GPT to mark the written answers, using your
    teaching notes.
- **🧩 Show app** runs the question's interactive app (the one attached to it
  in the portal), with full functionality, inside the window.
- **Students and share-link visitors tap the question to open it.** While
  practising with a pen in hand, writing on it is still ink.
- **QR code on the printout.** In *Print & PDF*, switch on **QR code on
  page 1**. The first page of every print or download then gets a QR code
  (top right) that opens this worksheet in Ans Key with all its questions and
  apps. It needs the worksheet saved and its share link on; otherwise it says
  so and prints without it.
- **Question numbers.** Every question in the portal now has its own number
  (#123), shown in the picker, on the window and on the selected question.
  Type **#123** in the picker's search to find exactly that question (a bare
  123 puts it first and still searches the words). The same #123 finds it in
  the portal.
- The question is kept on the worksheet itself, so students see it even
  without access to your bank. Editing it later in the portal does not change
  worksheets that already use it.

## v1.135.0 — Live cams: students show their answers on camera

A new **📹 Live cams** button (teacher only, beside the Wheel) opens a window
of live camera tiles — one per student — so the class can hold their working
up to the camera and you can read it from your screen.

- **Students choose to share.** While the window is open, every signed-in
  student (and a device handed to a student) sees a card: *"Your teacher is
  looking at answers live — Share my camera"*. The camera opens only when they
  tap it. A share-link visitor is asked for their name first.
- **Their camera goes off by itself** when you close the window, when you
  remove their tile, when they press Stop, when they sign out or close the
  page, and when your tab stops responding for more than about a minute.
- **The video goes straight from the student's browser to yours** (WebRTC),
  with the database used only to connect the two. On a network that blocks
  that, the student's device falls back to sending a picture every second and
  a half, so you still see the work. Each tile says which: *Live* or
  *Snapshots*.
- **On each tile:** tap the picture (or ⤢) to see it big, ⟳ to turn a camera
  held sideways, 📌 to put that frame on the worksheet page (it lands as an
  ordinary pasted picture you can move, lock and print), ⬇ to save it, ↻ to
  reconnect, ✕ to switch that student's camera off.
- **Quality:** *Normal* by default; *Sharp* sends more detail for small
  handwriting at the cost of more of the class's internet.
- What you see is never mirrored, so writing held up to the camera reads the
  right way round. The student's own small preview is mirrored like a mirror
  (they can switch that off), and a back camera is never mirrored.
- Nothing is recorded or saved unless you press 📌 or ⬇. The camera carries no
  sound.

Data: one room document `liveCamRooms/main` (open, epoch, heartbeat, quality)
and one document per sharing student under `liveCamRooms/main/peers`
(name, worksheet, WebRTC offer/answer and candidates, or the latest snapshot).
Closing the window clears them.

Run `node --test tools/live-cams-tests.mjs` and `node tools/live-cams-check.mjs`
(real Chromium, fake camera, real WebRTC) after touching it.

## v1.134.0 — A lesson records until you press Stop

A recording no longer ends by itself partway through a lesson.

- **The writing record was filling up.** The recorder notes the page 20 times a
  second, and every scroll, zoom or bit of a stroke is one event. The old
  limit of 18,000 events ran out after about a quarter of an hour of writing
  and ended the recording. It now holds 300,000 events (32 MB), which is more
  than a whole lesson. If even that fills, your voice and camera keep recording
  until Stop, and only new writing stops replaying.
- **Adding, moving or changing a picture or card used to stop the recording.**
  Now the cards are painted again and the replay (and the 1080p export) switch
  to the new picture at the moment it changed.
- **Longer files:** one recording holds about 6 hours, with or without the
  camera (256 MB of audio, 1.5 GB of video).

The recording still ends when the microphone or camera is unplugged, the
browser itself stops recording, the page is closed, or someone else signs
in. In each case the captured part is saved.

## v1.133.0 — Preload a worksheet's lesson videos

When a student (or anyone but the teacher) opens a worksheet that has recorded
lessons, a card at the bottom asks **"Preload these lesson videos?"** with the
total size. **Preload** downloads every recording with a bar from 0 to 100%
and keeps it on the device, so tapping a question chip or scrubbing the replay
jumps there instantly instead of waiting for the network.

- Asked once per worksheet per visit. Tick **Always preload lessons on this
  device** to skip the question (a data-saver connection is still asked).
- A lesson that is already playing switches to the downloaded copy at the same
  moment when its download finishes.
- Lessons are kept in the browser's Cache Storage, at most 2 GB per device;
  the ones preloaded longest ago are removed first. If a saved copy ever fails
  to play, the replay streams it instead.
- Cancel stops the download; files already finished stay.

Tests: `node --test tools/lesson-preload-tests.mjs`, and in a browser
`node tools/lesson-preload-browser-check.mjs` (a real download into Cache
Storage, and a preloaded video seeking to 0:15).

## v1.132.0 — Portal links that replay a lesson or print the answer key

The Polymath Online timeline at **polymathlc.com.sg/online** can now open a
worksheet in Ans Key and do one thing straight away:

- `?ws=<id>&do=play` replays the newest recorded lesson on the worksheet,
  with the writing following the voice. Add `&rec=<id>` to pick a particular
  recording.
- `?ws=<id>&do=print-answers` prints the worksheet with its answers.
- `?ws=<id>&do=print-worksheet` prints the blank worksheet.

The usual check still runs first, so a student only gets a worksheet that has
been released to their level and subject. Any other `do=` value is ignored.

## v1.131.0 — Polymath Online, the next two worksheets, and lessons that stamp themselves

This version links Ans Key to the new student portal at
**polymathlc.com.sg/online**. It also changes how lessons are recorded and
found again.

- **Class lists drive the portal.** In the portal, the teacher uploads a whole
  term of worksheets for a class once, in teaching order. When you open
  worksheet *n* of that class here, the class moves to worksheet *n*. Every
  worksheet up to *n* + 5 is released to the class's students, in the portal
  and in this app's own worksheet list. So opening worksheet 3 releases
  worksheets up to 8. A released worksheet stays released, and reopening an
  older sheet never moves the class back.
- **Up next: the next two worksheets.** On any class worksheet, a card in the
  corner shows the next two worksheets in the list, with **Open**,
  **Download** and **Print** buttons. Both PDFs are fetched straight away and
  kept on this device, so the next lesson opens at once. Students see the same
  card, counted from where the class is and limited to released worksheets. The
  new toolbar button, or **C**, shows and hides the card.
- **Asked at the start of every lesson.** The first time you open a worksheet in
  a visit, the recording window opens with "Record this lesson?". Start
  recording records your voice and writing. Not now closes the window. A tick
  box in the window turns the question off on this device.
- **Automatic timestamps for every question.** While a lesson records, the first
  mark on a new question time-stamps the recording, for example "Q3 at 4:12".
  The question is worked out from the number in the PDF's left margin. The
  replay lists every step as a chip, and tapping a chip jumps the lesson there.
  The recording bar shows the current question and how many steps there are so
  far.
- **The old timestamp labels are gone.** That covers the clock labels beside
  each mark, the C toggle, the "recording started at" box for pasted videos
  and the timestamps baked into exported PDFs. Recorded lessons time-stamp
  themselves now.
- **`?ws=<id>`** opens one worksheet directly for anyone allowed to see it.
  This is the portal's **Answer key** button.

## v1.130.0 — The mission machine spins

Pressing ↻ Turn on the class mission machine now plays a real slot machine.
Two reels spin through every objective and every class prize the machine can
give, slow down one after the other, and stop on the mission that was actually
rolled, with a small celebration and a gold glow for a rare prize. The whole
spin takes about two to three seconds.

- **The result is still decided by the server, exactly as before.** The reels
  keep spinning until the roll is saved and only ever stop on the saved
  mission, so the animation can never show one prize and save another.
- **A refused or unconfirmed save stops the reels at once**, and the usual
  message or Retry button appears. Retry spins again and lands on the same roll.
- **Reduced motion skips the spin** and shows the mission straight away.

## v1.129.0 — Points to damage, much faster

Giving points in Quick fight now starts the attack straight away. Before, the
app sent the award to the server in the US, waited for it to save, and only
then began a two-and-a-half-second animation, so a single turn could take three
to four seconds, and much longer when the server had gone to sleep.

- **The attack plays while the award saves.** The turn is worked out on the
  teacher's screen with the same rules the server uses, so the hit, the damage
  numbers and the enemy's reply start the moment points are given. When the
  save answers it almost always matches and the animation simply carries on;
  if it differs, the saved turn replaces it, and if the save fails the attack
  stops and the usual Retry appears. The award itself is saved exactly as
  before, once.
- **A shorter animation.** The hit lands sooner and the enemy answers sooner:
  about 1.5 seconds per turn instead of about 2.5.
- **A quicker server.** One server is kept warm so the first award of a lesson
  no longer waits for a cold start, the browser stops re-asking permission
  before every award, and the sign-in checks run together instead of one after
  another.

## v1.128.1 — The wheel remembers who it called

Closing the wheel window with a student picked, then opening it again, now
keeps that student ready for points. Before, Quick fight said to spin again
because it tried to bring the pick back only once, while the lesson guests were
still loading, and gave up. It now waits until the encounter, guests and
mission have all loaded, then selects the same student on the same spin.

## v1.128.0 — ✒️ Fix grammar on GPT-6 Luna

✒️ **Fix grammar** on a text box now answers on GPT-6 Luna, the cheapest GPT-6
tier, through the admin's own key. Proofreading is a small, checked job — the
prompt forbids any change of meaning and the result is one Ctrl+Z away — so the
full model buys nothing there. ✨ Fill with AI, 🐾 Mistake, marking, AI notes and
the answer key are unchanged and keep the model chosen in the AI Engine dialog.

A grammar fix leads with ChatGPT even when the engine radio is set to Gemini or
Kimi, with that choice right behind it, so a refused or missing key is a slower
fix rather than no fix. The dialog says which model it uses.

## v1.127.0 — Full equipment, pets and 100 boss encounters

Every classroom hero now wears equipment in ten separate slots and has a pet companion. The catalog contains 20 choices per gear slot and 30 pets across all six rarities; equipped bonuses apply together, and each slot upgrades independently after treasure drops. Existing inventory IDs and effects remain compatible. My Hero and the teacher journal show the full character loadout with slot-specific changes and removal.

The wheel and manual battle share a saved round of 100 distinct enemies. Every enemy appears once before a new round begins, including across reloads and save retries. Ninety-four new bosses and the expanded armory use native transparent ImageGen artwork with prompts and integrity manifests committed alongside the assets. See [the battle guide](docs/classroom-battle.md).

## v1.126.0 — Quests continue in any lesson

- A student in an active encounter in another lesson can keep fighting from this wheel; they are moved out of the old party automatically.
- The wheel is smaller and the enemy-vs-student quest is the main panel.

## v1.125.2 — The downloaded 1080p lesson video can be scrubbed

A lesson exported with **⬇ 1080p** could be played from the top but not jumped ahead in (Windows Media Player, VLC, editors and some phone galleries showed a scrub bar that would not move, or no length at all). The browser writes the file as it records, in fragments, with no total length and no index, and nothing afterwards gave it one.

- **MP4** (what Safari and recent Chrome/Edge write) now gets its index rebuilt when the export finishes (`LessonMp4Finalize`): one `moov` with the whole sample table and the real durations goes **in front of** the media, the fragments are gone, and the file's brands no longer claim to be fragmented. Not a single compressed byte is touched or re-encoded, so it takes a moment and the picture and sound are identical to what was recorded. A track that started late keeps its offset (an empty edit), so picture and sound stay in step. The samples are carried across as Blob slices, so an hour of video is never held in memory twice.
- **WebM** (Firefox) already had its duration written in by `LessonAudioFinalize`; that is unchanged.
- Anything the finalizer does not understand (a layout it has not seen, a file past 4 GB) is handed over exactly as recorded — playable, as before, never broken.
- **Also fixed:** exporting with the camera beside the page (the default **side** layout) failed with `drawStyledLine is not defined`, because the Speed-up/formatting release (#133) replaced two `ctx.fillText` calls in the export's title panel with a helper that only exists inside the PDF text painter. The panel's title and subtitle are drawn again.

Validation: `node --test tools/lesson-mp4-tests.mjs` (synthetic fragmented files read back by an independent parser, plus a real ffmpeg file compared frame by frame), `node tools/export-check.mjs` (real Chromium exports a lesson and checks the file's boxes). No server or rules change.

## v1.125.1 — Closing the name wheel no longer loses the called student

Closing the wheel after a name was called (or while it was still spinning) threw the pick away, so that student could no longer be given points. The called student is now saved with the wheel's list for the lesson day and **comes back when the wheel is reopened**, with the award buttons ready (and, with Quick fight on, selected again for the same spin once the saved encounter has loaded). A new round, removing the name, or a new lesson day clears it. No server or rules change.

## v1.125.0 — Hold-to-snap shapes and the Pen select tool

**Hold to snap.** Draw with the pen or the highlighter and **hold still for about half a second** without lifting: the stroke snaps to the neat shape it was meant to be. It now recognises a straight line (which also levels itself when it is nearly level, upright or at 45°), an arc, a smooth curve, a circle, an ellipse, a rectangle or square (at any tilt), a triangle and the regular polygons up to a hexagon. **Keep dragging** to adjust the shape — a line's end, a circle's radius, a rectangle's corner, a polygon's nearest corner, how far an arc sweeps — and lift to keep it. A snapped shape is still an ordinary pen (or highlighter) stroke, so saving, printing, erasing and undo (one step) work exactly as before. Handwriting and scribbles that are not a clean shape are left alone, and a stroke that is not held is plain ink, byte for byte. The recogniser is the new shared `shape-snap.js` (the same file in the book, CER and Ans Key apps); if it ever fails to load, the pen simply keeps writing.

**Pen select** (Tools menu, next to the lasso; shortcut **Shift+S** — plain S is still the lasso). The Photoshop pen, used to make a selection:

- **Click** to place a corner point; **click and drag** to pull a smooth point out with symmetric curve handles. Hold **Shift** to keep a line level or at 45°.
- A dashed rubber band follows the pointer; when it is near the first point a ring shows that clicking will close the path.
- **Click the first point**, press **Enter**, or **double-click** to close the path. Everything inside is selected exactly as if you had circled it with the lasso (same rule, same bar: move, resize, rotate, group, duplicate, delete).
- While the path is open, press a point or a handle to **drag it** instead of adding a new one (Alt-drag a handle to move it on its own). **Backspace** (or Ctrl+Z) takes the last point back, **Esc** cancels. A path needs at least three points (or a curve that encloses an area).
- The path is only a preview: nothing is saved, undoable or printed until you change something with the selection. Switching tool, opening another worksheet, a lost window or an account change drops an unfinished path.

Validation: `node --test tools/shape-snap-tests.mjs tools/hold-snap-tests.mjs tools/pen-select-tests.mjs tools/writing-tests.mjs`, and `node tools/shape-snap-browser-check.mjs` (real Chromium: real mouse strokes, the Tools button, Shift+S, the path preview at two zooms). No server or rules change.

## v1.117.0 — Animated pixel heroes and battle effects

Heroes now breathe and move through generated idle frames in Quick fight, the classroom party, My Hero and class pickers. Saved quick turns play a short sequence: Warrior sword windup and slash, Ranger bow release and travelling arrow, Mage fire/ice/lightning matched to the skill branch, or Cleric casting and healing over the actual recipients. The enemy responds before final health and treasure appear.

Ten original ImageGen sprite sheets contain 56 frames, with full prompts and an integrity manifest in [`assets/battle-pixel/animations`](assets/battle-pixel/animations). Playback is presentation only: it never applies additional damage or rewards. Reduced-motion users get immediate results; closing the wheel or changing lessons cancels visual playback safely. This release uses the existing hero service and needs no server or rules deployment.

## v1.116.0 — My Hero, approved claims and automatic wheel combat

Students open **My Hero**, select their **Lesson slot**, and request their roster name. The teacher approves it in **Hero claims**, then the student chooses a **Hero class**: Warrior, Ranger, Mage or Cleric. Future logins open their saved hero. Accounts cannot claim an occupied name, and mistaken claims can be unlinked without deleting the character's XP, skills or treasure. Moving a roster name to another lesson keeps the same character.

The shared pixel skill map connects three branches and four prerequisite tiers per class, with inspectable effects, level requirements, skill points, MP and cooldowns. Students change builds between encounters; teachers can end an unfinished encounter from Hero claims to release its heroes.

**Wheel → Quick fight** is on by default. Each spin shows a hero versus the enemy, automatically chooses a learned skill or normal attack, resolves the enemy response, and saves XP and victory treasure. It does not automatically award answer marks. Turn Quick fight off for the ordinary name wheel, or open **Battle** for manual commands and the boss power meter.

The new authenticated `ansKeyHeroes` server owns claims and canonical progression, with transactional action receipts and cross-lesson encounter locks. This release requires that function and the narrow shared-rules migration described in [the hero service guide](functions/HEROES.md). See [battle controls and progression](docs/classroom-battle.md).

## v1.115.0 — Pixel classroom adventure

The battle now stages original pixel avatars in columns of four, facing enemies on the right. Choose **Attack**, learned **Skills**, or collected **Items** in the command box, then mark the student's answer. The teacher stops a moving black/orange/red power meter for enemy attacks and charged skills.

Warrior, Ranger, Mage and Cleric each have three branching paths with 12 skills. Heroes earn XP, spend skill points, manage MP and equip relics in their journals. Six pixel encounters range from weak goblins to a dragon and a lich. An animated treasure chest awards every hero a random personal reward, including resting students, across six rarities through Mythical. All effects work in combat and progress survives new encounters and reloads.

Classroom progression is now independent of CER. Existing battles migrate safely; the 20 earlier bosses remain available to finish saved encounters. See [the battle guide](docs/classroom-battle.md) and [original art prompts](assets/battle-pixel/provenance.json).

## v1.114.0 — Classroom boss battle

Teachers open **Classroom battle**, select a class, and call students with the existing wheel. CER heroes retain their equipped avatars and choose Warrior, Ranger, Mage or Healer in **CER → Your Hero**. Correct answers trigger animated abilities; teacher-triggered boss attacks and charged ultimates challenge the team.

Twenty original transparent boss avatars have distinct moves and gameplay. Encounters save to the shared Firebase project after every resolved action and restore on reopening, with transactions preventing duplicate answers or lost damage across sessions. See [battle controls, balancing, persistence and validation](docs/classroom-battle.md).

## v1.113.0 — Name wheel

A 🎡 **Wheel** button (teacher only, shortcut **Z**) opens a floating window
that calls on students fairly. Every name is called exactly once before anyone
is called a second time; the spin after the last name starts the next round
with everyone back on the wheel. Called names leave the wheel and sit struck
through below it — tap one to put it back (or to skip an absent student).

- **Names are remembered per class slot.** The list is kept against the reward
  system's class string (day and time included), seeded once from the class
  register. Add and remove names freely; a removed name stays removed. Next
  lesson at the same time the same names are waiting, with nobody called yet
  and the round back at 1. The list is stored on this device.
- **Award marks from the wheel.** The student just called gets +1, +2, +5, +10
  or any amount, through the Reward window's own award (marks history, bosses).
  A name typed in by hand is linked to the register when it matches a student.
- **Out of the way.** Drag the title bar to move it, the corner to resize it
  (the wheel resizes with it), – to fold it to its title bar, which then shows
  the last name called. The worksheet stays live underneath.

Validation: `node --test tools/wheel-tests.mjs` and `node tools/wheel-check.mjs`
(real Chromium: spins, a full round, award, move, resize, reload).

## v1.112.0 — GPT 6.1 Sol with two backup providers

ChatGPT `gpt-6.3-astra` is the default for text, worksheet vision and reasoning.
Previous automatic Astra and Sol 5.6 defaults upgrade once in local and synced
settings. Changing the model picker records an explicit preference, which later
default migrations preserve.

The default request order is OpenAI, Gemini, then Kimi when its existing API key
is configured. Backups receive the same frozen worksheet images, question,
teaching instructions, JSON mode and output budget. Failed or empty replies try
the next provider; cancellation ends the request without starting another.
The answer key names Kimi when it supplied an answer. Manual provider choices
remain available. Live voice, transcription and picture generation keep their
specialised models.
Kimi K3 receives its supported reasoning and token fields, with shared quality
levels mapped to `low`, `high` or `max` and unsupported sampling fields omitted.

This update is a static page release. No new server deployment is required.
OpenAI and Kimi use the admin's existing saved keys; no key is added to public
source. Without an OpenAI key the available backup handles the request.

Validation: `node tools/check-syntax.mjs`,
`node --test tools/ai-routing-tests.mjs`, and the existing worksheet vision,
voice, deadline, image and note suites.

## v1.111.0 — A complete manual model suite

Click **Model suite** in the toolbar. All its tools work without AI, speech or an
API key. Open an existing worksheet, or choose **Start a blank worksheet** inside
the suite. Use the **Build**, **Cut**, **Arrange** and **Templates** shortcuts to
move between controls.

- Draw or add rounded pastel bars, change their quantities and dimensions, and
  add total or unknown braces above and below.
- Cut at a point, into equal parts, by a ratio such as `2:3:1`, or at a percentage.
  Join neighbouring pieces. A cut keeps the original known quantity as a total.
- Align edges, match widths or heights, arrange rows and stacks with a chosen
  gap, or move by an exact number of points.
- Group bars with their labels and braces; select, duplicate or delete whole
  models. Ungroup to edit a single piece. Undo and redo are always at hand.
- Create part–whole, comparison, ratio, before-and-after, equal-group and fraction
  models. Name both rows and set their totals separately; choose how many
  fraction parts are shaded, including zero or the whole.

Templates move as complete groups. Double-click an outside label to edit its
text. Models retain their rounded corners, pastel fills and labels when saved,
replayed or exported as PDF. Edits respect locked objects and page boundaries.

## v1.110.0 — Shared AI vision and Singapore maths models

Worksheet AI now receives sharp close-ups of the visible page, your current
writing (including text still being edited), pictures and models. The same
captured view reaches Gemini, ChatGPT and Kimi, including Voice AI, Ask AI,
answer boxes, mindmaps and generated notes. Whole-page marking keeps the page
being marked as its target.

**Choose the exact question:** click **◎ AI focus**, then drag around the complete
question. A purple outline shows the selection. You can then move your pointer
to an empty answer space and say **“Jev, answer part a here.”** The focus identifies
the question; the cursor sets where the answer is written. **Clear focus** returns
to the current view and pointer. Changing the focus cancels an unfinished voice
answer so it cannot answer the old question at the new target.

**Include live widgets:** click **▣ Share view** and choose this app tab in the
browser's sharing dialog. Each AI request includes a frame of the actual shared
view, including floating windows and live widget state. Stop with the same button
or the browser's sharing control. No audio is requested, and frames are captured
for requests rather than continuously uploaded or saved in the worksheet.
Sharing stops on worksheet, account or role changes. Browsers without tab sharing
still use automatic worksheet vision; interactive widget internals require sharing.

**Build a Singapore maths model:** open **Models** for rounded pastel bars,
labels, drawing, cutting at a chosen point, equal parts, joining and duplicating.
Part-whole, comparison and fraction templates give you a starting point. Move
and resize bars with the ordinary selection tools; use brackets for totals and
unknown quantities. Models use normal undo and worksheet saving, and their fills,
rounded corners and labels appear in AI snapshots, lesson replay and PDF export.
Select a bar to use voice commands such as **“Jev, label this bar as 24”** or
**“Jev, make this bar blue”**; named model colours use the pastel palette.

The browser controls whether screen sharing is available and always asks you to
choose a surface ([Screen Capture API](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia)).

## v1.108.0 — Point, then ask Jev to put it there

Start **🎙 Voice AI** or press **Shift+V**, then move your mouse or hovering pen
onto the worksheet. No click is needed at the destination.

- **“Jev, add a small blue triangle there.”** Adds a blue triangle outline,
  about 48 × 48 page units, centered at your cursor. Other supported shapes and
  text also understand “here”, “there” and “at the cursor”.
- **“Jev, answer question A.”** With the cursor on the worksheet, writes the
  answer to that question starting at the cursor. It reads that page, the typed
  work, answer key and teaching notes. If the question is unclear, it asks before
  writing. “Write the answer to question A here” works too.
- **“Jev, explain question A.”** Keeps the answer spoken.

The page under your cursor is used even when a different page fills most of the
screen. Zoom and scrolling are accounted for. The position is captured when the
command is received; moving the mouse while Jev is thinking does not move the
destination. If the cursor is outside the worksheet or there is not enough room,
Jev asks you to point again. Changes retain normal undo and automatic saving.

## v1.107.0 — Talk to Jev to edit the worksheet

Open one of your saved worksheets and press **🎙 Voice AI** or **Shift+V**.
Allow the microphone, then address **Jev**:

- “Jev, add a blue rectangle near the top of the page.”
- “Jev, move the selected object to the right.”
- “Jev, make that box bigger.”
- “Jev, delete the selected object.” / “Jev, undo that.” / “Jev, redo.”
- “Jev, go to page two.”
- “Jev, explain question three.”

Jev chooses the requested action and object. Ans Key's existing live audio
connection handles speech, and its worksheet AI interprets edit details and
answers questions using the current page, typed work and teaching notes.
Jev itself is a decision API; it does not generate speech or explanations.

Supported additions are text, rectangles, ellipses, lines and arrows. Other
requests receive an explanation or clarification. Edits use the normal undo and
save flow. Locked objects stay locked; uncertain targets require clarification.
An in-progress edit is cancelled if you interrupt, change the page or worksheet,
change its contents, or stop voice mode. Voice AI remains teacher-only and its
audio remains separate from lesson recordings.

The Jev key is a Firebase Secret Manager secret, **JEV_API_KEY**, bound only to
`ansKeyJevCommand`. It is never included in this public page or sent to the browser.
Deploy the functions as described in [functions/README.md](functions/README.md)
when installing this version. Press the microphone button again to stop.



## v1.106.1 — Add several blank pages

The **Blank page** button works repeatedly, including after starting a blank
worksheet. Removed a stale reference to the old recorder that caused
`recTarget is not defined` and rolled back every additional page. Regression
checks now run page insertion in strict mode and cover repeated additions,
saved page counts, and annotation, star and undo/redo numbering.

## v1.106.0 — A recording keeps going when you leave the screen

Switching tab or app no longer stops a lesson recording. The camera and microphone keep recording, the page stays as you left it, and a toast says how long it ran while you were away. Only Stop or closing the page ends it.

## v1.105.0 — ⬇ A lesson as a 1080p video, 🎬 every video on a worksheet in order, and 🏷 lessons named for their question

- **⬇ Turn any lesson recording into a 1080p video file — your account
  only.** Play a lesson and press **⬇ 1080p video** on the replay bar, or
  **⬇ 1080p** beside it in the playlist (below). The lesson plays once more and
  is written into one 1920 × 1080 file:
  - **the worksheet page, sharp** — rendered from the PDF itself, never a
    screenshot of your screen;
  - **your writing**, stroke by stroke, exactly as you wrote it;
  - **you on camera**, beside the page, in the corner, or left out
    (**Page only**) — never mirrored, so anything you hold up reads the right
    way round;
  - **your voice**.
- **The page follows what you were looking at.** **Follow my scrolling** pans
  and zooms the way you did while teaching — a zoom into a diagram is a zoom in
  the video, eased so a scroll is a smooth pan and never a jump. **The whole
  page** shows the page you were on, entire.
- **MP4 where the browser writes it** (Chrome, Edge, Safari), WebM otherwise.
  The window says how long it will take and roughly how big the file will be
  before you start.
- **It records in real time** — a five-minute lesson takes five minutes — so
  keep the tab open and in front. The screen is kept awake; if you switch away
  the export **pauses** itself and carries on when you come back, rather than
  recording a frozen picture. When it is done: **Download**, or **Share…** on an
  iPad.
- **🎬 Play every video on a worksheet, one after another.** A 🎬 button
  appears in the toolbar when a worksheet has video buttons on it, with a count.
  It lists them **in question order** — page, then down the page, then left to
  right. **▶ Play all**, or start from any one. When a video finishes the bar
  says **“Up next in 3 — Q6 · …”**, scrolls to that question and plays it;
  **⏮ ⏭** and **Stop playlist** are on the bar. Lesson recordings and direct
  video files move on by themselves; an embedded YouTube or Drive player cannot
  say when it has ended, so the bar waits for ⏭. Everyone who opens the
  worksheet can use it; ⬇ 1080p is yours alone.
- **🏷 Name a lesson for its question.** The Record window now asks which
  question the lesson is for — optional — and fills in a **guess** read off the
  page ("Q5", from the question numbers down the left margin of what is on
  screen). The button on the page then reads **“Q5 · video lesson · 3:12”**, and
  the playlist and the exported file use the same name. Leave it empty and the
  button says “Play lesson” exactly as before.
- **🐛 Fixed:** opening a worksheet from a share link ran a line left over from
  the old recorder removed in v1.104.0, which threw an error.
- **Study Buddy (`polymathlc/tutor` v1.55.0) now records the same lessons** —
  camera, voice and writing — with the same export and the same playlist, for
  every student in a class to watch.
- **Checks:** `node --test tools/export-tests.mjs` runs in CI.
  `node tools/export-check.mjs` records a real lesson with a fake camera in a
  real browser, exports it, checks the file is 1920 × 1080 with sound in it, and
  plays a playlist through to the next question.

---

## v1.104.0 — ⏺ One record button, and the old video recorder is gone

- **Recording is one icon on the toolbar**: a red ⏺ record button (or
  **Shift+R**) that opens **Record a lesson** — your camera, voice and writing
  together. The words "Record lesson" and "Voice AI" used to spill out of
  their little icon squares and over each other; both are clean icons now, and
  hovering (or a long press on an iPad) still says what each one does. The red
  dot pulses while a lesson is recording.
- **The old "Record a video" answer recorder is removed** — the 🎥 button that
  saved camera, screen or microphone clips to Google Drive, with its window,
  its upload tray and the "🎥 Record" button inside the video-solution window.
  The lesson recording carries the camera now, so it had become a second record
  button making a different kind of recording.
- **Nothing already on a worksheet changes.** Every video pill that recorder
  made keeps playing, and pasting a video link with the video-solution tool
  (**U**) works exactly as before. The Google Drive API setting in the Google
  Cloud console is no longer used by this app.
- **Choosing a camera is steadier.** Where the browser has not yet named its
  cameras (Safari, Firefox, or Chrome set to ask), the camera it happens to open
  can no longer replace the one you chose; **Start** waits while that camera is
  still opening; a camera or microphone is never asked for twice while its
  permission prompt is up; and with the browser's storage blocked, the mirror
  switch and your choices still hold for the visit.

---

## v1.103.0 — 🎥 Record a lesson with your camera, and choose the camera and the microphone

**Record lesson** used to capture your voice and your writing. It can capture
**you** now as well — and before a second is recorded you choose which camera
and which microphone, see the camera, and hear the microphone back.

- **📷 Pick the camera from a list.** Every camera the device has — the laptop's
  own, a USB webcam, a document camera, an iPad's front and back — with
  **No camera** at the top for a voice-and-writing lesson exactly as before.
- **See it before you record.** The chosen camera shows live in the window, at
  the framing the recording will use. The preview is mirrored like a video
  call; the recording itself never is, so the class sees you (and the board)
  the right way round. A document camera can switch the mirror off.
- **🎙 Pick the microphone, and test it.** A level bar moves as you speak and
  says when it can hear you — or warns you when nothing is coming through,
  which is how a muted headset shows itself. **Test sound** records four
  seconds and plays them straight back, through the same noise reduction the
  lesson uses, so what you hear is what the class will hear.
- **Your choice is remembered** on the device. A remembered camera that is not
  plugged in turns the camera **off** and says which one is missing, rather
  than quietly recording from a different lens — and plug it back in and it is
  picked up again by itself.
- **While you record** your camera shows as a small live picture in the
  recording bar, so you can check you are still in frame without anything
  covering the page.
- **The replay plays the video in its own window** over the worksheet — drag it
  by its bar, make it bigger or smaller — and the writing follows the video's
  own clock, so your face, your voice and your pen never drift apart. The page
  button wears a camera and reads **Play video lesson**.
- **Size, said up front.** With the camera on a lesson is about 4.3 MB a minute,
  so one recording holds about two hours; the window says so, and the upload
  shows its progress in per cent.
- Closing the window by any route — Start, Cancel, ✕, Escape, switching
  account, or leaving the page — lets go of the camera and the microphone at
  once, so the camera light never stays on.

A recording is still **you and your writing, and nothing else**: the Voice AI
helper is never mixed into it, camera or no camera.

---

## v1.102.1 — A corner drag answers whichever way you pull it

A pasted picture keeps its own shape on a corner drag, and the scale is now the
drag **projected onto the picture's own diagonal** rather than whichever axis
happened to travel further.

Taking the larger axis meant a wide picture pulled straight in along its long
edge did not move at all — its height never changed, so the scale never changed
— and taking the smaller one would have done the same to a picture pulled
straight out. Either way the corner reads as a handle that does nothing, which
is worse than no handle. The projection answers to either axis, is exact when
the corner is pulled down the diagonal, and still keeps the shape when the drag
runs into the minimum size.

`polymathlc/tutor` carries the identical rule.

---

## v1.102.0 — A pasted picture has no window round it

Copy a diagram, screenshot or photo and press Ctrl+V and you used to get a
**card**: the picture inside a heading bar, a border and a coloured spine. On a
worksheet that reads as a screenshot dropped on top of the page rather than as
part of it, and the frame sits over the printed question beside it.

A pasted picture is now **the picture and nothing else**.

- **No heading, no border, no background, no buttons.** At rest the page shows
  the picture, full stop.
- **Tap it to pick it up.** Drag the picture to move it; drag a corner to
  resize it. Everything it needs while you are handling it is on a small bar
  that appears beside it — and disappears the moment you tap somewhere else.
- **It keeps its shape.** Dragging a corner scales the picture rather than
  stretching it. (The frame used to hide that: inside a frame the distortion was
  letterboxed away where nobody could see it.)
- **🔒 Lock it in position.** A locked picture is part of the page: write over
  it, rub a stroke off it, lasso across it — it stays exactly where it is. Press
  🔓 to move it again, or **✕ Remove** to take it off. It is still selectable
  while locked, so the unlock is always one tap away.
- **On paper as on screen.** The printed sheet and the PDF draw the picture edge
  to edge in its own box, fitted rather than stretched, with no heading band and
  no border.

A wide thin picture also comes out true to its shape now: the old card floor of
90 × 60 points made room for a heading and a body, and it quietly turned an 8 : 1
panorama into a 6 : 1 one.

Pictures pasted before this update lose their frames and keep working: they are
resized freely rather than proportionally, because they were saved without the
picture's own ratio on them.


## v1.101.0 — Writing with a tablet pen no longer picks the writing up

Reported on a Wacom: *"when I'm writing it's very easy to suddenly select
strokes and move them instead of continuing writing."* Three separate causes,
each of them silent — the page went on drawing, the toolbar went on showing the
pen, and nothing on any screen said what had changed.

- **A stray double-tap no longer takes the tool out of your hand.** Writing is
  short, rapid marks landing on top of ink that is already there — a decimal
  point, the dot of an `i`, a tick, the two strokes of an equals sign — and a
  pen puts them down at very nearly the same spot, which is exactly what the
  browser calls a double-click. The overlay's double-click fallback ran anyway
  and quietly switched the tool to **select**, so the next stroke picked the ink
  up and moved it instead of writing. A tablet pen makes it happen constantly:
  it is absolutely positioned, so consecutive taps land inside the double-click
  slop far more often than a mouse's do. While a drawing tool is in hand a
  double-tap is now **two marks, and nothing else**. Double-clicking with the
  select tool opens edit mode exactly as before.
- **A tap selects without nudging the writing.** A pen tip is never perfectly
  still — it wobbles a pixel or two as it touches down — so selecting a stroke
  used to shift it. A grab becomes a *move* only once the pointer has really
  travelled, measured in screen pixels so it means the same distance at every
  zoom. Moving, resizing and dragging a group all follow the same rule, and a
  tap no longer costs an undo step that undoes nothing.
- **The pen's barrel button no longer breaks the stroke you are writing.** It
  sits exactly where the fingers grip, and squeezing it mid-word fired a second
  `pointerdown` carrying the same pointer id as the tip already down — so the
  one-pointer-at-a-time guard could not see it, and it abandoned the stroke in
  progress to start a fresh gesture. Only the primary button starts anything
  now, whatever the pointer is; the eraser end of a pen arrived the same way.

## v1.100.0 — Chung GPT learns from every app, and says whether it is helping

- **The Science portal's corrections reach this app.** Every correction the
  teacher makes to an AI-written answer in the Science Learning Portal is read
  live from that app's own document and folded into the science buckets here,
  so the very next science answer, hint and answer key follows it — and the
  🧠 panel lists them, marked *from the Science portal*.
- **A subject-only profile.** 🧠 Rebuild my style now also distils
  *all Science* and *all Mathematics* profiles, and a level with too few
  answers of its own falls to its subject's profile before it falls to the
  global one — so a new P4 Science worksheet no longer sounds like the maths.
- **A correction has a kind.** Each lesson call now says whether the change was
  *style*, *fact* or *cosmetic*. A **fact** the AI got wrong is filed as a
  teaching note carrying the question and the corrected answer as a key fact,
  which every app in the family reads — marking included. A lesson that
  restates one already learned is filed under that lesson's exact words.
- **📌 Make it a house rule.** A lesson the teacher has had to teach twice is
  offered on the panel as a house rule; one press writes it as general guidance,
  which reaches every answer, mark and hint in all four apps.
- **The inferred marking standard never marks.** The profile's own
  `markingStandards`, worked out by the model from your answers, no longer
  reaches a marking prompt in this app (nor in Scan or Study Buddy). Only a
  standard you typed decides a mark.
- **Is the style helping?** The fit score is now split into answers written
  *with* your style in the prompt against *without* it, and by the profile
  that was in force, so a rebuild can be judged on its own generations.
- **✍️ Put on page** on every answer-key row places that answer on the
  worksheet as a text box with the generation remembered — so what you leave
  in it at the next save is a correction like any other. The key was the
  biggest thing this app wrote and the only one that could never learn.
- **🎯 Teach it 10 answers.** Pick a level and subject, ask for ten typical
  questions, answer them once in your own words, and they go into the corpus as
  question-bearing exemplars — the fastest way to give a new level a voice.

## v1.99.0 — All the apps under one roof

- **🧭 Apps** in the header lists every Polymath app — the four subject portals
  and the two tools (this one and Study Buddy) — from ONE table (`POLYMATH_APPS`)
  that every app carries byte for byte: relative sibling-folder links, the repo
  name as the folder (Science is `cer`), and you stay signed in. Inside the
  Science portal this app is embedded on a page of its own; a link followed
  from in there moves the whole portal (`target="_top"`).

## 🎙 Voice AI is its own button, and a recording is just a recording (v1.98.0)

**Record lesson** now captures your voice and your writing and **nothing else**.
The helper used to be a checkbox on that dialog, which meant the AI could answer
into the middle of the one recording a class watches. That checkbox is gone.

**🎙 Voice AI** is a new toolbar button (**Shift+V**) — live helping mode by
Chung GPT. Press it and talk: ask about the question on the page, and it reads
the worksheet, your typed answers, your handwriting and the generated answer key
before it replies out loud. Press it again, or **Stop Voice AI** on its bar, to
end it. It is the teacher's own button; students never see it.

The two are independent and can run together:

- **The helper's voice never goes into a recording.** It plays through the
  speakers and is not wired into the recorder at all — that is the wiring, not a
  setting. What a room microphone can still pick up is a speaker, so use
  headphones if you want the helper while you record; the app says so when you
  start a recording with it on.
- **Each opens its own microphone**, so stopping one never deafens the other.
- **The helper follows you** between pages and worksheets rather than stopping
  at every page turn. It ends when the account changes, when you stop it, or by
  itself after 5 minutes without speech.
- Both bars stack above each other, so you can always see what is running.

## Live voice has no time limit, and stops itself when nobody is talking (v1.97.0)

The ten-minute cap on **Talk with GPT-Live-1** is gone. A live session now runs
for as long as it is being used, and **stops itself after 5 minutes without
speech** — by either you or the helper — saying so and leaving the recording
running.

A lesson recording is no longer capped at ten minutes either, because it ended
the live session with it. It now runs until its file is full, which is roughly
97 minutes of audio, and the clock shows hours past the hour.

Two things bound a session instead of the clock. The silence stop is one. The
other is a **server lease the browser renews while the tab is open**: a tab that
crashes or loses its network stops renewing, and the cleanup job ends its paid
call within a few minutes. One failed renewal is a blip, not the end of a
lesson.

This half needs a **functions deploy**, not just a page upload — the browser and
the server change together.

## Pages and tools where you need them (v1.96.0)

**Blank page** inserts immediately after the current page. Existing annotations,
page stars and undo/redo history move with their pages. Saved worksheets retain
the updated PDF and page metadata. With nothing open, it starts a blank worksheet.

The **Day** dropdown replaces the six day toggles, using full day names and an
**All days** option. **Tools** groups Select, Lasso and Highlight; choose **Show
icons on toolbar** to expand them, or put them back in the menu. This preference
is remembered. Pencil, Text and Keywords have distinct coloured backgrounds.

Text-box actions sit behind one small menu icon. **Fill with AI** responds to the
text you entered; **Fix grammar** only tidies grammar, spelling and punctuation,
preserving meaning, facts and numbers. Existing text-box actions remain available
in the same menu. AI edits are undoable and a late result cannot overwrite newer
typing or a different worksheet.

## Live assistance reads typed work and waits quietly (v1.95.1)

The voice helper receives exact text from the current worksheet, including a
text box still being edited, alongside the same page image and handwriting.
It checks that context when asked about “my answer” or “what I typed” before
asking the teacher to repeat it. Reading an edit does not close its text box,
change the saved answer or disturb undo history.

While the worksheet check runs, the recording bar shows **Thinking…**. Chung
GPT is instructed to wait silently and start with its answer, without “I'll
check” or other progress speech. Quiet page and focused-text updates keep the
voice session aware of page changes and edits.

Automated tests cover unsaved text, page isolation, matching image/text
snapshots, quiet waiting, context updates and cancellation. Real microphone
behavior still needs a live-session check. Deploy the `ansKeyLive` Firebase
function as well as the page to apply the updated voice instructions.

## A streamlined toolbar (v1.95.0)

Related tools now sit in compact dropdowns:

- **Shapes:** line, arrow, bracket, rectangle and ellipse, with line styles
  and arrowhead settings in the same panel.
- **Colour:** the five swatches and a custom colour picker. The button shows
  the current colour.
- **Print & PDF:** questions, answers, annotated PDF download and answer-key PDF.
- **Notes & practice:** teaching notes, add a note, mindmap and practice worksheet.

Stroke size has a number box beside its slider. Enter an exact decimal size
from 0.5 to 24 and press Enter or leave the box to apply it. Each tool remembers
its own size; changing a selected stroke remains an undoable edit.

The dropdowns support keyboard navigation, Escape, outside-click dismissal and
narrow viewports. Original shortcuts, favourites and role permissions continue
to use the same actions. Automated checks exercise the actual toolbar markup,
focus handling, tool selection, exact-size persistence and note visibility;
the layout has not been checked on physical tablet hardware.

## Faster answer checks and live explanations (v1.94.2)

Live worksheet checks have a 35-second total limit, including teaching-note
loading and image preparation, with a backup attempted after a 12-second
provider wait. Ending the lesson cancels the check, and late responses cannot
start another fallback. Gemini retries only a rejected thinking setting, not
an unrelated timeout or quota failure. Direct ChatGPT and Kimi requests receive
the cancellation signal.

Practice checks have a 60-second limit per answer. Whole-page and whole-paper
reports check two independent answers at a time while preserving worksheet
order. Close-up images are limited to 1600 pixels on their longest side.
Long teacher-generated content retains its existing generation budgets.

Maths explanations and generated keys favour step-by-step arithmetic and the
unitary method; units and parts are reserved for questions where they clearly
fit. Practice checks and Live read the current page's available key and working,
as well as the teacher's model answers visible on the worksheet, before replying.
An unavailable key entry is not represented as having been checked.

Writing now retains the coalesced Pencil samples and the final lift position,
reads page geometry once per event and paints the growing stroke at most once
per display frame. A background overlay refresh cannot strand the preview.
Pen contact stops finger scrolling and momentum; palms cannot take resize
handles or trigger undo while writing. Rejected contacts stay blocked until
they lift, with a 350-millisecond settling interval after pen-up. A contact
that grows into a palm is removed from navigation. Capture loss and leaving
the tab preserve the sampled ink and release input ownership.

Deterministic regression tests exercise stalls, fallback, cancellation, late
responses, parallel marking order, teaching instructions and page-specific key
context. Pointer regression tests exercise pen/touch ordering, palm growth,
capture loss, coalesced samples and frame scheduling. They do not measure a
signed-in production voice conversation or physical iPad Pencil latency.

## Recording files protected and voice services deployed (v1.94.1)

Only the teacher, signed in with a verified Google account, can create,
replace or delete lesson recording files under `pdf-annotator/lesson-*`,
including nested files. Public playback remains available to students and
share-link visitors. Other existing file permissions are unchanged.

The voice session function and cleanup job are deployed to `mathgen--app`
using the existing server secret. Session and quota records are protected
from client access. See [recording storage protection](docs/lesson-storage-rules.md)
and [function deployment instructions](functions/README.md) for future updates.

Validation: all 330 Storage permission checks passed, and the deployed cleanup
jobs completed successfully. A real spoken voice call has not yet been tested.

## Record and replay a lesson (v1.94.0)

On a saved worksheet, the teacher can choose **Record lesson**, explain while
writing, then **Stop & save**. The app attaches a **Play lesson** button to the
starting page. Students and share-link visitors can play it without recording
permission. Seeking the audio also rewinds or advances the pencil strokes,
typed text, page position and zoom. Closing replay restores the previous view;
playback never replaces the worksheet's current answers or undo history.

- Microphone capture requests echo cancellation, noise suppression and automatic
  gain control. Noise reduction depends on browser and device support.
- **Talk with GPT-Live-1** optionally includes a two-way voice conversation.
  The microphone and assistant's voice are mixed into the same local recording.
  Worksheet questions use the app's existing AI and teaching notes. If the voice
  helper is unavailable, the app says so and keeps recording the teacher.
- Recordings are limited to 10 minutes, 64 MiB of encoded audio and 8 MiB of
  writing events. Keep the app in front; moving it to the background ends capture.
- Existing pasted pictures and note cards are preserved as static backgrounds,
  up to 8 MiB. Arrange them before recording; changing a card ends the clip so
  later writing cannot drift away from its question. Interactive widget actions
  are not replayed. Pencil strokes, typed annotations and page movements are
  the recorded actions.
- Audio and replay data use Firebase Storage under `pdf-annotator/`. The PDF
  keeps a small recording attachment, using the existing large-annotation save
  path. The camera/screen recorder and its Drive uploads remain available.
- Finished clips are backed up in this browser until the attachment saves.
  **Retry save** reuses completed uploads. **Download backup** keeps the audio
  and replay JSON locally. Reopen the original worksheet and choose **Record
  lesson** to recover a finished clip after a reload.
- A recording belongs to the exact PDF version captured. If its pages are added,
  deleted or replaced later, the app refuses to replay against mismatched pages.
  Keep the original PDF if an older recording needs to remain usable.

The optional voice helper uses this repository's two Firebase functions and
the existing `OPENAI_API_KEY` secret. These functions are now deployed; see
[deployment instructions](functions/README.md) for future updates. A GitHub Pages
update publishes the recorder UI; it does not deploy the server functions.

Validation: `node --test tools/*-tests.mjs` and `npm --prefix functions test`.
Paid voice calls are mocked in automated tests; a real account and spoken
conversation are needed for a production voice check.

## 🐾 A mistake written on purpose — for the class to find (v1.93.0)

Every text box's ✨ menu has a third button beside **Answer** and **Improve**: **🐾 Mistake**.
Pick one of ten kinds of mistake — or let Chung GPT pick the one students most often make on that
question — and it writes the answer a real student would plausibly give, with **exactly one**
mistake of that kind built in and everything else right. Hand the page over and the class has to
say which animal it is and put it right.

| | Animal | The habit |
| --- | --- | --- |
| 🐇 | The Rabbit | Rushed it — answered a different question from the one printed |
| 🦜 | The Parrot | Repeated the question instead of answering it |
| 🦥 | The Sloth | Stopped halfway — the cause without the effect |
| 🦎 | The Chameleon | Wrong keyword — "melt" for "dissolve" |
| 🐙 | The Octopus | Grabbed everything — every fact, the point buried |
| 🐒 | The Monkey | Mixed-up ideas — evaporation and boiling swapped |
| 🐟 | The Goldfish | Forgot the fact |
| 🦊 | The Fox | Reversed the logic — cause and effect the wrong way round |
| 🦇 | The Bat | Ignored the evidence in the diagram or table |
| 🦚 | The Peacock | Too vague — "it affects the plant" |

They are the same ten animals the Science Learning Portal drills and the Scan app tags, so a
student meets one vocabulary everywhere.

- **The box is marked.** A 🐾 chip on its menu names the animal, and its tooltip says exactly where
  the mistake is. ✕ takes the mark off if you later rewrite the box into a real answer.
- **Nothing is learned from a marked box.** Not your answering style, not a "correction", not the
  📚 notebook (a page holding one is skipped entirely), not the answer key. A box that is wrong on
  purpose is the one thing this app must never teach itself from.
- Ctrl+Z brings the old text back, mark and all. Teacher only, like ✨ Answer.

## 🗑 Taking a page back out (v1.92.0)

The other half of ➕ Blank page. **🗑 Delete page** takes the page you are
looking at out of the worksheet — a blank page added by mistake, a cover sheet
nobody needs, the back of a paper that scanned twice.

- **Everything written on that page goes with it**, and the confirm says how
  many things that is before anything happens. There is no undo: the pages
  after it move up, and the worksheet's stored file is written again there and
  then, so the page is gone on every device rather than just this tab.
- **Everything on the pages AFTER it moves up with them.** Ink, highlighting,
  text boxes, note cards, pasted pictures, arrows — and the ⭐ stars on the
  thumbnails, which are page numbers too. Nothing is left pointing at a page
  that has moved.
- **The undo history moves up with it as well**, so pressing ↶ after a delete
  puts your last stroke back on the page it was really on rather than on the
  page that has taken its number.
- **The answer key is cleared**, because every row on it names a page number
  and those numbers have just changed. Generate it again and it is right.
- **The last page cannot be deleted.** A worksheet with no pages has nothing to
  show and nothing to save; delete the whole worksheet from the list instead.
- **It is refused in practice mode.** A child's attempt and the teacher's own
  answers are two separate sets of ink there, and renumbering one and not the
  other would put them out of step for good.
- **A failed upload changes nothing.** If the new file cannot be stored the
  page stays exactly where it was, and the app says so — better than a page
  that has gone here and is still there in the morning.
- Deleting pages is the teacher's, like adding them.

## 🩹 ChatGPT Images was refusing every edit (v1.91.1)

The green box kept saying *Gemini · (after another route refused)*. The cause
was one field: the gpt-image-2.5 models refuse `input_fidelity` (they read every
reference at high fidelity by themselves), and v1.90.0 sent it on every edit.
It now goes only to gpt-image-1, `size: auto` is no longer sent as a word, the
bare-retry net catches the API's actual wording, and the box says **which** route
refused and **why**.

## 🖼 The green box — which model drew the picture (v1.91.0)

Every time a picture is generated — the 🖼️ **Picture** card, the picture kind
inside ✨ AI notes — a small **green box in the bottom-right corner** says
which engine drew it and the exact model id: *🖼 Picture generated by ChatGPT
Images · gpt-image-2.5-flare · key on this device*, or *Gemini ·
gemini-2.5-flash-image*. When the first route refused and the next one drew,
the box says so too.

- **It is raised from the one door every picture goes through**, so anything
  that draws a picture announces itself without being told.
- **It fires only when a picture actually came back** — a failure raises no
  box — and a run of pictures from the same model stacks into one box with a
  count rather than a pile of boxes.
- **It stays long enough to read a model id** (about six seconds), it never
  prints, and the AI Engine dialog repeats the same line under *Pictures:* so
  the last picture's model can be checked after the box has gone.

## 🖼 Every picture is drawn by ChatGPT Images 2.5 (v1.90.0)

The 🖼️ **Picture** button and the picture kind inside ✨ AI notes now draw with
**ChatGPT Images 2.5**, OpenAI's newest image model (8 September 2026), by
default — and which engine draws is its own choice in the AI Engine dialog,
not a side effect of the engine you write answers with.

- **Two models to pick from.** *Flare* is OpenAI's own default — sharper than
  gpt-image-2 at half the wait — and *Sunburst* takes longer for edits that
  need tighter control. Both cost the same, and both take the builder's
  **max** quality, which used to be folded down to *high*.
- **Pictures — which engine draws** is a new pair of radios in the dialog:
  ChatGPT Images 2.5 (default) or the Gemini image model. Whichever you
  choose, the other takes over the moment it refuses, and a drawn SVG diagram
  still stands behind both, so a card never comes back blank.
- **It follows you.** The choice and the model are kept in your own settings
  record beside the key, so a new iPad or a cleared browser picks them up at
  sign-in. A device still carrying the old `gpt-image-1` default is moved to
  Flare once; a model you deliberately pick afterwards stays picked.
- **Nothing changes for students.** They never draw a picture, and the key is
  still only ever in the admin's browser and record.

## 📎 A blank page, and pictures pasted straight onto it (v1.89.0)

Two things that go together. **➕ Blank page** in the toolbar adds an empty
page at the end of the worksheet — somewhere to work an example, stick a photo
of the board, or build a page out of nothing. Press it with no worksheet open
and the blank page *is* the worksheet.

Then **copy a picture anywhere and press Ctrl+V**: a diagram out of a textbook
PDF, a screenshot, a photo off your phone. It lands on the page you are looking
at. Dragging a picture onto the page does the same thing.

- **A pasted picture is an ordinary annotation** from the moment it lands, so
  it drags about, resizes from a corner, erases, lassoes, undoes, prints,
  downloads with the flattened PDF and saves with the worksheet. Double-tap one
  for the resize handles.
- **It is sized to the picture's own shape**, so nothing arrives letterboxed,
  and never taller than the page it is going onto. Paste several and they step
  down the page instead of piling on top of one another.
- **The frame is see-through, the picture is not** — the same 85% transparent
  card every note card uses, so the printed question underneath still reads,
  while the picture itself is solid on screen and on paper.
- **The blank page is a real page of the PDF**, so it prints, exports, takes
  the pen, appears in the thumbnails and can be starred like any other.
- **It is saved the moment you add it.** The worksheet's stored file is written
  again there and then, so a page added on the iPad is a page that is still
  there tomorrow on the laptop.
- **Pasting while you are typing still types.** A picture only goes to the
  worksheet when you are not in a text box, a note, the mindmap board or a
  dialog — each of those keeps its own paste.
- Adding pages and pasting pictures are the teacher's; students read what
  lands.

## ChatGPT now runs on GPT-6 Astra (v1.88.0)

The ChatGPT side of the app — the engine it starts on — is now
**`gpt-6-astra`**, OpenAI's new flagship, in place of `gpt-5.6-sol`. Nothing
about how you use it changes: the same key, pasted once, in the same box.

- **The AI Engine window offers three.** `gpt-6-astra` (recommended),
  `gpt-6-astra-fast` — the same model with less thinking, for when you want an
  answer back quickly — and `gpt-5.6-sol`, still there if you want the model
  you had yesterday.
- **Nothing to switch on.** If your saved setting was the old default it is
  moved up for you, once, on this device and in your own settings record — so
  the new model is simply what answers. Pick `gpt-5.6-sol` from the dropdown
  deliberately and it stays picked.
- **The whole answer still arrives.** Astra writes as long an answer as
  gpt-5.6-sol did, so a Pro note card is not quietly cut short.
- **It still thinks as hard as you asked it to.** Quick / Standard / Careful /
  Pro reach it exactly as before.
- Gemini is untouched and is still what catches anything ChatGPT drops, so a
  device with no key is unaffected.

## 💡 Your corrections now say what they MEANT (v1.87.0)

When you rewrite an answer this app wrote, it already kept the before and the
after and followed them on your very next answer. What it did not know was
**why** you changed it — so it had to work that out again from the pair on
every single call, and the correction stopped counting once three newer ones
had come along.

Now, the moment you save, the AI is shown that one correction and asked for the
**one lesson** it should have known: *"Name the process — say 'evaporated',
never 'went away'."* That lesson goes into every answer it writes for you from
then on, and it does not expire the way the raw pair does.

- **One question at a time.** Each correction is asked about on its own, so a
  lesson can never end up attached to the wrong edit.
- **Tidying is not teaching.** Fix the punctuation or swap a word and the AI is
  told to return nothing — and it is not asked about that edit again.
- **It waits for you.** The lessons are written in the background and never
  while you are waiting on ✨ Answer.
- **You can read every one of them.** The 🧠 panel in Teaching Notes shows each
  lesson beside the edit it came from; ✕ forgets both.

Marking is untouched, as always — these are answers, and a marker must never be
handed one.

## The AI now runs on Gemini 3.8 Flash (v1.86.0)

Every Gemini call in the app — **Answer** and **Improve**, AI note cards, the
answer key, marking, keyword extraction, auto-learning and Ask AI — now goes to
**gemini-3.8-flash**, Google's best Flash-tier reasoning model, released on
2 September 2026 at the same speed and price band as 3.7 Flash. The AI Engine
window and the line the answer key prints (*"by Gemini …"*) name the new model,
so what the app says it is using is what it is using.

Nothing else moved. 3.8 Flash keeps 3.7's thinking scale — `low` / `medium` /
`high`, with `"minimal"` still rejected — so the floor every ordinary call asks
for stays `low` and **Build quality** keeps its four real steps. The ChatGPT and
Kimi engines are untouched: still your own key, still tried first when you have
switched to one, still falling back to Gemini if they fail.

## ⚡ Corrections take effect on the very next answer (v1.85.0)

Your corrections were being **stored** immediately and **used** only after the app next rebuilt
its written description of your style — which waited for 25 new answers. So you could rewrite an
answer, press ✨ Answer again, and watch it make the same mistake, with the panel telling you the
correction had been learned. It had been. It just was not being used yet.

Now the correction itself goes into the very next prompt — *"this app wrote X, the teacher rewrote
it as Y"* — picked for the question in front of you. No waiting, no rebuild.

Three more things that were making it feel slow:

- **A brand-new style now builds after 6 answers, not 25.** If you had just started, or just
  pressed Forget what was learned, the app knew nothing about you for a fortnight of marking.
- **Corrections count for far more than ordinary answers.** Three of them bring the written
  description up to date on their own.
- **If you have no description yet, your answers and corrections are used anyway.** They come
  from your own work, not from the description, so they never needed to wait for it.

And the 🧠 panel now says which part is working *now* and which part is still catching up, so
"learned" and "in use" are no longer the same word.

## 💾 It saves what it learns as you go — and says so (v1.84.0)

**The learning was hardly ever running.** It hung off the manual **Save** button — the one that
opens the dialog asking for the level and the subject — which you press once when you create a
worksheet and never again. Auto-save does everything after that, and auto-save was not learning
anything. So every answer you typed after the first save, and every correction you made to an
answer the app wrote, was quietly dropped. That is fixed: **auto-save now learns exactly what the
Save button learns**, every four seconds, as you work.

**And the button tells you.** It used to say `✓ Saved` and nothing else, so there was no way to
tell learning from silence. It now reads **`✓ Saved · 🧠 2 answers + 1 correction learned`**, with
the detail on hover — and it only says so once the notes have really reached the cloud. A write
that failed is never announced.

**Short answers count again.** "24 g" and "$140.20" were being thrown away for being too short to
carry a style. That was the wrong call on a maths worksheet: when the app knows what question the
box answers, the answer is an answer whatever its length — and *"this teacher answers with the
bare number, no sentence"* is exactly the kind of thing it should be learning.

**Nothing is learned from a child's work.** In practice mode the page holds a student's attempt,
and the harvest now refuses it outright — on the manual Save button as well as the automatic one.

## 🧠 It learns how *you* answer — and now from what you CHANGE (v1.83.0)

The AI has always learned from the answers on your worksheets. It was not learning them very
well, and this fixes it in four ways.

**It now learns from your corrections.** Press ✨ Answer, rewrite what comes back, and the app
notices exactly what you changed — the sharpest thing it can possibly know about how you write.
Those corrections become rules it follows on every answer afterwards, and you can read them in
the 🧠 panel under **From your edits**.

**Your revisions are no longer thrown away.** A real bug: an answer was learned the first time
you saved it, and every time you went back and improved the wording, that improvement was
silently discarded. The app kept your first draft for ever. It now keeps the version you settled
on, and a text box you delete stops being learned from.

**One style per level and subject.** Your P3 Maths and your Sec 1 Science were being averaged
into a single description, which sounds like neither. Each now has its own, and the panel shows
which one the worksheet on screen is being answered with — and says so plainly when a subject
does not have enough answers yet to have one of its own.

**A rebuild can only make it better.** When the app works out your style afresh it now checks the
new reading against answers it was never shown, and against the description it already had. If
the new one is not closer to how you really answer, it is thrown away and the old one stands.

**And it tells you whether any of it is working.** The panel shows how much of what the AI writes
you keep as written, and whether that is going up. That is the honest answer to "is it learning
me or not", and there was no way to ask it before.

Nothing to switch on. Your existing learned answers are carried over.

## 📚 Learning as you go — the notebook writes itself (v1.82.0)

Write on a page, move on from it, and **that page teaches the app**: it is photographed exactly as
it stands, read by the AI, and folded into your teaching notes by itself. No upload, no button, no
remembering. Your own answers on it go into your style at the same time, off the same picture, in
the same call — so the app gets better at sounding like you simply because you did an afternoon's
marking.

It is **one merged note per worksheet**, not one per page. Ten pages of a paper repeat the same
fact and the same keyword, so the merge dedupes: a keyword already there is not added twice, a fact
already recorded is not repeated, and a page already read is not read again — unless you change
what is on it, in which case it is. The signature that decides that is stored on the note itself,
so reopening a worksheet tomorrow costs nothing.

**It writes what a page teaches, and never how to mark.** An auto note only ever carries keywords
and key facts. It never writes a **marking standard** and never writes **general guidance** —
those two are the ones that decide how a child is marked, and a rule nobody typed, written by a
machine off a page nobody checked, is not something that should be able to reach a student's mark.
If you want a standard in there, put it there yourself with ✎ Edit; then it is yours. The prompt
tells the model the same thing in as many words, so it cannot arrive dressed as a "key fact".

It is the teacher's own work or it is nothing: never a student's device, never a shared link, never
your iPad handed over, and **never practice mode**, where the writing on the page is a child's
attempt and your answers are parked out of sight.

It waits for you rather than blocking you — a background read never makes ✨ Answer say the AI is
busy — and it is one AI call per page you write on and leave. The 📚 Teaching notes window has the
switch, the count of what has been learned, and every auto note as an ordinary card you can edit or
delete.

## 👤 P6 is a level too (v1.81.0)

Students can be **P6** now, taking Mathematics, Science or both — the same as P4 and P5.

It was one entry in the list of levels and nothing else, which is the point of having put the rule
in one place: **P3 is the only level with a special case**, so every level added after it gets all
three subjects without a second edit. The chips, both of the teacher's dropdowns and the worksheet
filter picked it up on their own.

## 👤 P3 to P5, and P3 is Science only (v1.80.0)

Students pick their level and subject the first time they sign in, and that
pair decides which worksheets they ever see. Two things about it are new.

**The levels a student can be are P3, P4 and P5.** Worksheets can still be
tagged at any level — a P6 paper stays a P6 paper — but a student the centre
takes on is one of those three. A student already set up as P6 or Sec 1 keeps
their level and still sees it on their own profile; nothing is re-tagged behind
anyone's back.

**P3 is Science only.** There is no P3 maths class here, and a P3 pupil tagged
Mathematics is a pupil whose worksheet list is empty for the rest of their time
at the centre — the filter never matches, and an empty list looks exactly like
a teacher who has not uploaded anything yet. So at P3 the subject row now holds
a single chip and says why, and moving a student to P3 on the Students window
takes their subject with it rather than leaving the pair that matches nothing.

The rule lives in one place, because a level/subject pair is chosen in five:
the student's chips, their save, the *add a student without Google* form, the
per-student row, and the worksheet filter itself. A P3 profile that was already
saved as *Both* now reads as Science wherever it is used, which can only ever
narrow what a student sees.

The roster is shared with the **Study Buddy** (`polymathlc/tutor`), which
carries the same rule and writes with a merge, so the class days and lesson slot
kept on that row survive. `node tools/profile-tests.mjs` pins all of it.

## 📘 A note typed in the Study Buddy says so (v1.79.1)

There is a fourth app on the shared notebook now: **Study Buddy**
(`polymathlc/tutor`), where a student uploads their own worksheet and is hinted
towards the answer rather than handed it. Like the other three it reads
`users/{adminUid}/teachingNotes`, and like Scan & Answer it can write a house
rule straight into it.

A note's card here names the app it was typed in, and that function fell
through to *"from the Learning Portal"* for any `source` it did not recognise —
so every rule typed on the Study Buddy would have been attributed to an app it
never went near. One line, and the same one-line bug the Scan app's notes had
before v1.71.0.

## 🫥 An AI note card no longer hides the question (v1.79.0)

A card is usually parked over the very question it is teaching, and it was a
solid white box — so the printed words behind it were gone, and folding the
card down to its little tab was the only way to read them back.

The card is **85% transparent** now: its body, its heading, its border and its
coloured spine are all painted at 15%, so the worksheet reads straight through
it. What the card *says* is not faded at all — it is the box that is
see-through, not the note written in it. The heading's buttons stay solid too,
so the card can still be found, dragged, minimised and regenerated.

It prints the same way. The PDF used to lay a white block over the question
whatever the screen showed; the download and the printout now carry the same
see-through card.

## 📚 The syllabus window scrolls (v1.78.0)

It did not. All 79 objectives were rendered and the card cut them off at
whatever fitted, with no way to reach the rest — and on a phone the heading,
the blurb, the search box and two wrapped rows of theme chips were taking more
than half the window, leaving the syllabus itself a 245px slot.

Now the search box and the theme chips stay put at the top and the list moves
under them, on a laptop and on a phone alike. On a narrow screen the blurb goes
(the search box's own placeholder says the same thing) and the chips become one
row you swipe sideways, which hands the list back about half as much room
again. Nothing about the search, the matching or the wording changed.

## 📚 The science syllabus, and a button for pictures (v1.77.0)

**📚 Syllabus** in the header opens the Learning Outcomes of the MOE Primary
Science Syllabus 2023 — 18 topics, 79 objectives — with a search box over them.
Type a term or a topic and the sections that cover it come up: *states of
matter* brings back the two sections about matter and about water in its three
states; *evaporation* finds the sections that never spell the word out in their
titles, because the search reads each objective's keywords too; *P5 systems*
narrows to that level and theme. Whatever you searched for is marked in what
comes back, so it is obvious why a section is there.

It shows the syllabus and nothing else — no questions. Those live in the
Science portal, which is where the question bank is.

**🖼️ Picture** puts the picture generator on a button. It was already there as
the *Picture or diagram* kind inside ✨ AI notes, three steps in; the button
arms the same tool with the kind already chosen, so the next tap on the page
opens the builder ready to draw.

## The assistant is called Chung GPT (v1.76.0)

The app used to call its AI by whichever vendor was answering — *ChatGPT marks
this answer*, *Gemini reads every page* — so the assistant changed its name
depending on which key happened to be saved. It has one name now, everywhere a
student or a teacher reads it: **Chung GPT**.

The AI Engine dialog and the header button still name the real engine, because
that is where it has to be true: an admin who cannot tell which engine answered
cannot tell a missing key from a broken one.

And Ask AI no longer says a bare **✨ Thinking…** while it waits. It says
**✨ Chung GPT is reading the worksheet…**, which is what is actually happening.

## Dotted and dashed lines, two-headed arrows, and curly brackets (v1.75.0)

A line was a line and an arrow was an arrow, and neither could be anything
else. Three things are new and they all live on the same little group of
buttons in the toolbar, which appears whenever a line, an arrow or a bracket
is the tool in hand or the thing you have clicked on.

- **Solid, dashed or dotted.** The dashes scale with the pen, so a dotted line
  at 1px and a dotted line at 12px both read as dotted. It applies to a line,
  an arrow and a bracket alike.
- **No head, one head or two.** A line and an arrow are now the same shape
  with a different setting on it, so a double-headed arrow is one button — and
  an arrow you have already drawn can have its heads changed rather than being
  undone and drawn again.
- **⏞ Curly brackets, for labelling a bar model.** Drag along the part you
  want to label; drag the other way to flip which side it bulges. Keyboard
  shortcut **B**.

Everything you set applies to whatever is selected as well as to the next
thing you draw, it is remembered per tool the way colour and thickness already
are, and it prints — the screen, the picture the AI is shown, and the PDF all
draw it from the same shape.

## Corrections typed on a scanned answer land in your notebook (v1.71.0)

The **Scan & Answer** app now lets the teacher fix an answer it got wrong and,
in the same breath, say what should have happened. That rule is written into
**this** app's notebook — `users/{adminUid}/teachingNotes`, the collection all
three apps share — so it is obeyed here from the very next answer, key,
explanation or mark, without anybody retyping it.

Two things changed here so those notes read as what they are:

- **The card names the right app.** Any note that was not written here was
  labelled *from the Learning Portal*, so every rule typed on a phone over a
  worksheet was attributed to the wrong app. It now says *from Scan & Answer*
  where that is where it came from.
- **A correction shows the question it was written against.** A rule typed
  while looking at a question reads very differently once the question is gone,
  so the card carries a *Written against* line. It is shown, never sent — the
  whole question in every prompt would drown the rule it was written to carry.

## The logo shows on every device now (v1.70.1)

**The header logo was missing on the iPad.** It was loaded from the brand's
Dropbox file host, and a device that is not allowed to reach that host — a
filtered school or centre network, a content blocker, Lockdown Mode, or just
lesson wifi dropping the request — got nothing back. A picture that fails to
load leaves an `<img>` zero pixels wide, so the header simply showed a gap
between the ☰ button and the title, with nothing to say anything had gone
wrong.

**The logo is now drawn in the page itself.** A "P" mark in the Polymath
magenta is part of the markup, so it is on screen the moment the page opens, on
any device, with no network involved. The photographic logo is still fetched
and quietly takes its place once it has really decoded; a request that goes
nowhere gets one more try (a dropped one is usually a one-off) before the drawn
mark is left to stand. A blocked request that Safari never finishes is given
six seconds rather than being waited on forever.

**The Home Screen icon is fixed the same way.** `logo-192.png` and
`logo-512.png` now sit beside `index.html` and are what the manifest and the
apple-touch-icon point at, so *Add to Home Screen* gets a real icon instead of
a blank tile on a device that cannot reach the file host. They are square and
opaque on purpose: iOS fills transparency with black and rounds the corners
itself. **Upload those two files alongside `index.html`** — the header logo
needs nothing but `index.html`, the app icon needs the PNGs.

## Hidden worksheets — a category of your own (v1.70.0)

**A worksheet can now be saved as hidden.** The **Save worksheet** dialog has a
*Who can see it* switch — **🔒 Hidden — keep this out of every student's list** — and a
worksheet saved with it on is filed under **Hidden**, a category of its own at
the foot of your Worksheets list and of **My PDFs**.

**Students never see one, anywhere.** Hidden is checked before the level and
the subject are, so a hidden worksheet reaches no student list, no day band, no
subject chip and no count — not even one tagged for exactly their class. The
teacher's own device follows the same rule while it is handed over with
*Practise as*. The one way in stays open on purpose: a **share link you send
still opens it**, because sending that link is a deliberate act of its own.

**Hiding and unhiding takes one tap.** Every card in the Worksheets list carries
a padlock beside its star: 🔓 files the worksheet under Hidden, 🔒 puts it back
under its class day. The switch is also on the **Edit** row in My PDFs, so a
worksheet can be filed away without opening it, and the Save dialog remembers
the setting the next time that worksheet is saved.

**What a hidden worksheet looks like.** A dashed grey card saying *🔒 Hidden from
students* instead of the gold a starred one wears, gathered under one folded
**🔒 Hidden** band in the grey that means "no class day". The band stays folded
until you open it, whatever day or subject is being filtered — a file you have
put away is not something to go hunting for through the filters. With one on
screen, the sidebar says so under the worksheet's date.

The mark lives on the worksheet itself (`hidden` on its Firestore document,
written with merge so a save never clears it), so a worksheet hidden on the
tablet is hidden on the laptop too. The Hidden category is deliberately not a
class day: a card cannot be dragged into or out of it, because dropping one
there would file it under a day called "hidden".

## Two prints a student can read, and no generated cover (v1.69.0)

**The two print buttons now say what a student is actually choosing between.**
They have always been there for everyone — a student can print any worksheet
they can open — but they were named for the teacher's side of the desk. Signed
in as a student (or with the teacher's device handed over with *Practise as*),
they now read:

- **🖨 Print without working** — the worksheet on its own, every working, mark,
  text box and timestamp taken out, so it can be tried again from scratch.
- **🖨 Print with working** — the same worksheet with all the workings and
  answers on it, to revise from. While a student is practising, this is still
  the *teacher's* answer key, never their own attempt.

The toolbar pair (`Ctrl+P` / `Ctrl+Shift+P`), the pair in the **Print** card and
the toasts all follow the same wording. The teacher keeps **Questions** and
**Answers** — same two PDFs, same buttons, one set of words each.

**The generated cover page is gone.** Most worksheets already print their own
cover, so a second one in front of it was a page to throw away. Both prints are
now the worksheet itself from its first page — nothing prepended, no *Add a
Polymath cover page* toggle, no *Cover title* box, and the `coverTitle` field is
no longer written to the worksheet. The QR code that put a lesson recording on
the cover goes with it; the recording is still on the worksheet, in the **Video**
card and behind the video buttons on the page, exactly as before.

## Mindmap — the Mindmap app, in a window over the worksheet (v1.68.0)

A **new mindmap button on the toolbar** (or press **Y**) opens the board from
the Mindmap app in a window of its own, floating over the worksheet. Drag the
title bar to move it, the corner to resize it, the **–** to fold it down to its
title bar — the worksheet stays live underneath the whole time, so a map can be
built beside the question it belongs to.

**Building a map**

- Pick a shape — box, bubble, diamond or plain words — and click the board.
  Type straight away; typing on a box that is already selected replaces what is
  in it.
- **Tab** adds the next box along and joins it on. **Enter** adds one below on
  the same branch. Both open for typing immediately, so a whole map can be
  built without touching the mouse.
- The join tool links two boxes with an arrow that follows them wherever they
  are dragged. Straight lines and free-hand arrows are there too.
- Boxes line up with the ones already on the board as they are dragged, and a
  box joined to another is pulled square with it so the arrow between them comes
  out straight — the guides show in red and green while you drag.
- Wheel to zoom, drag the bare board to pan, **pinch to zoom** on an iPad. The
  fit button puts the whole map back on screen.

**What is new over the Mindmap app**

- **Text colour of its own.** Box fill, border and the words are now three
  separate colours, each with a row of quick swatches and a full picker behind
  it. Text size and typeface are on the same strip.
- **Links.** Any box or picture can carry a web address. A small chain appears
  in its corner; tapping it opens the page (Ctrl/⌘-click anywhere on the box
  does the same).
- **Pictures, properly.** Paste one with **Ctrl+V**, drop one on the board, or
  choose a file. Dropped or pasted onto a box, it fills that box. Pictures
  **keep their proportions** whenever they are resized, from any handle — no
  more squashed photos.
- **Resizing that works when zoomed.** The handles stay the same size under your
  finger however far in or out the board is zoomed, and Shift holds a box's
  proportions.
- **Finger and Apple Pencil.** The whole board runs on pointer events, so
  everything works on an iPad, pinch-to-zoom included.

**Keeping it**

The board is remembered **per worksheet, on this device** — open the same
worksheet tomorrow, press Y, and it is still there. Nothing about the worksheet
saved to the cloud changes. The download button saves the map as a picture at
double resolution, with the dotted paper and the selection outlines left out.

Everyone gets it — teacher and student alike, exactly like the calculator.

## Add note — a house rule in ten seconds (v1.67.0)

Teaching the AI something used to mean uploading a document. **A new
✍️ *Add note* button on the toolbar** takes a note the short way: type it, press
save, and it is live on the very next question.

- It lands in a new **General guidance** section of the Teaching notes window —
  standing instructions with no subject and no level, so they apply to **every**
  worksheet.
- The wording goes into the prompt **exactly as you typed it**. Nothing is sent
  to the AI to be read, extracted or summarised, so there is no waiting and no
  cost.
- Guidance is the one thing that reaches **every** AI call — writing an answer,
  the answer key, an explanation, a note card **and marking a student**. Only
  the worksheet in front of it (and, when marking, your own model answer)
  outranks it.
- Ctrl/⌘ + Enter saves, Esc closes. Leave the title empty and the first line
  becomes the title.
- Every note stays editable and deletable like any other, and the Teaching notes
  window now lists your guidance first, uploaded notes below. Any uploaded set of
  notes can be given standing instructions of its own from **✎ Edit**.

Students never see any of it, exactly as before.

## The AI runs on Gemini 3.7 Flash (v1.66.0)

Every Gemini call in the app — **Answer** and **Improve**, AI note cards, the
answer key, marking, keyword extraction and Ask AI — now goes to
**gemini-3.7-flash**. The ChatGPT engine is untouched: still your own key on
your own device, still tried first when you have switched to it, still falling
back to Gemini if it fails.

Two things had to move with the model, because 3.7 Flash **dropped the
"minimal" thinking level 3.6 accepted** and a level the model does not know
comes back as an error rather than a worse answer:

- The floor every ordinary call asks for is now `low`, kept in one named
  constant so the next model change is one edit.
- **Build quality** on AI note cards keeps its four real steps. Quick and
  Standard would both have landed on `low`, which would have made the choice
  between them change nothing, so Standard now asks for `medium` — Gemini's own
  default. Quick is still the cheap one; High and Pro build are unchanged.

## You can read the worksheet through the text box's bar (v1.65.1)

The floating bar sits over the page, so for as long as a text box was open it
hid whatever it landed on — a diagram, the question, the very line being
answered. **The bar is now 80% see-through**, and the words underneath read
straight through it.

Only the panel fades; the buttons, the colour dots and the size stay at full
strength, so nothing gets harder to use. Reaching for the bar (or pressing it)
turns it solid again. The student's **Check this answer / Ask AI** bar in
practice mode is the same bar, so it clears the page too.

## Colour and text size on the text box's own bar (v1.65.0)

**Restyling the box you are writing in no longer means leaving it.** The
floating bar above an open text box — the one carrying ✨ **Answer** and
✒️ **Improve** — now carries the colour and the text size as well.

- **Five colour dots**, the same palette as the toolbar, with a ring around
  the one the box is currently written in. Tapping one recolours the box
  straight away.
- **A− / A+** step the text size, with the current size between them.
- **Nothing is lost on the way.** The change is applied to the box in place,
  so on an iPad the keyboard stays up and the caret stays where it was —
  reaching up to the toolbar mid-sentence used to end the edit.
- **The choice carries over** to the toolbar and to the next text box, exactly
  as picking it on the toolbar does. Nudging the size up several times in a
  row is a single undo, not one per press.

**↔ Set width is gone**, and with it the remembered width for new text boxes —
new boxes size themselves from where you tap again, as they did before.

## Teaching notes, and an AI that learns how you answer (v1.64.0)

**The AI now writes from your notebook, not from the internet's.** A new
📚 **Notes** button on the toolbar (teacher only) opens the Teaching Notes
window, and everything the AI writes on a worksheet — the ✨ **Answer** on a
text box, the **Answer key**, **AI note cards**, **Ask AI**, and every mark it
gives a student in practice mode — is written from what is in there.

- **Upload your own notes.** PDFs and photos, several at once (they are read
  *together* as one set). The AI pulls out the **keywords** your students must
  use, your **marking standards** and the **key facts**, and everything it
  extracts stays editable — the keywords above all, since they are what it
  looks for when marking and reaches for when it writes.
- **Notes can name their subject and level**, or name neither and apply
  everywhere. If nothing matches the worksheet on screen the whole notebook is
  used rather than none of it.
- **They are the same notes as the Science Learning Portal's.** Both apps read
  and write one notebook, so anything uploaded on either side already counts on
  the other.
- **The order of authority never changes**: what the worksheet itself prints
  always wins, then your notes, then ordinary syllabus knowledge. When marking,
  your model answer on the page beats everything.

**And it learns from the answers you have already written.** Every answer you
type onto a worksheet is picked up quietly when you save it, and the window has
two buttons for going further:

- **📖 Learn from this worksheet** reads the worksheet on screen page by page,
  **handwriting included**, and takes down the answers you wrote in your own
  words.
- **📚 Learn from all my saved worksheets** sweeps every worksheet you have
  ever saved in one go.

What comes out is a short profile of *how you answer* — how long, how phrased,
what you always include, which words you insist on, what you accept for full
marks — with a handful of your real answers carried along as examples. It
rebuilds itself as more answers pile up, so the AI sounds a little more like you
every week. The window shows the profile in plain words, and **Forget what was
learned** clears it without touching your uploaded notes.

Students never see any of this: the button, the window and every write are the
teacher's own. Their device does read the notes, so the AI marks their practice
against your standards and not its own.

## Day dots on the toolbar, and a slimmer toolbar to hang them on (v1.63.0)

**Six pastel circles — M T W T F S.** They sit on the toolbar just after
*Open PDF*, one per class day (nobody teaches on a Sunday, so there is no
seventh). Tap one and the Worksheets list opens on that day and nothing else.
Tap the same circle again and the whole week comes back — so does the
*✕ Whole week* button on the banner at the top of the list.

- **The colours are the day's own.** A dot wears exactly the colour its day
  wears as a band in the list, so the circle you tapped and the heading you
  land on are obviously the same day. Tuesday's amber has been pushed clear of
  Monday's burnt orange, because two circles one letter apart have to be told
  apart by colour too.
- **Today's dot carries a thin ring**, so the day you are actually teaching is
  the easy one to find.
- **Everybody gets them** — a student's fastest route to "what did we do on
  Wednesday?" A share link is still one worksheet, so the dots stay out of it.

**Lesson times are banners now, not whispers.** The class time inside a day
used to be a small grey line; it is now a coloured banner with its own hue per
lesson — 3:00pm teal, 5:00pm amber, 7:00pm violet (and the same three on the
weekend morning timings, since the colour follows the *session*, not the
clock). Two classes on one day can no longer blur into each other. While a day
is picked out, every lesson gets its banner, even a day holding a single class,
and nothing starts folded — the times are the whole point of that view.

**The toolbar itself is short and sweet.** Every icon, chip, slider and file
button was trimmed: 28px tool buttons with 16px glyphs, tighter gaps and
padding, smaller colour chips and shorter sliders. Even with six new circles on
it the bar is *shorter* than it was before them, and the worksheet gets the
space back. The floating favourites bar was trimmed to match.

## Two quick taps no longer zoom the whole app in (v1.62.2)

Tapping a calculator key twice quickly set Safari's double-tap zoom off: the
whole app magnified, and getting back meant pinching out again — a chore in the
middle of a lesson, every time.

Buttons now say `touch-action: manipulation`, which keeps ordinary scrolling and
pinch-zoom of the page and drops only the double-tap gesture. It covers the
calculator (every part of it, keys included), the toolbar and header buttons,
the worksheet cards, the page-preview stars and the panel buttons — anything
you tap in a hurry. Two quick taps on a key are simply two presses now.

The parts that are *meant* to claim a touch keep doing so: the calculator's
title bar and resize grip, the ⠿ grip on a worksheet card, and the page overlay
you write on.

As a bonus, `manipulation` also removes the small tap delay Safari holds while
it waits to see whether a second tap is coming, so every button answers
immediately.

## Double-tapping a calculator key no longer breaks the sum (v1.62.1)

Double-click any key and it was typed twice. On the digits that is harmless —
77 is a number — but on everything else it made nonsense: `77//88`, `2..5`,
`÷÷`. The screen filled with a red *“That sum is not finished.”* instead of the
number you were after, and the double-click also selected the key's label, so
the pad went blue.

- **A second operator replaces the first.** Two taps on ÷ is one ÷, and
  pressing × after ÷ means × — the way every calculator behaves. The same for
  the a/b fraction bar.
- **One decimal point per number.** A second point in the same number is
  ignored; the next number gets its own.
- **x² needs something to square.** Pressed with nothing in front of it, or
  straight after an operator, it does nothing instead of writing a broken sum.
- **An operator needs something to work on**, except a minus, which is allowed
  to be a sign at the start of a sum or straight after a bracket.
- **Nothing highlights blue.** The keypad is no longer selectable text. The
  screen still is, so an answer can be copied.

Roots deliberately still stack: `√√9` is a real thing to ask for.

## Smooth pinch zoom, and the pencil ready from the start (v1.62.0)

**The zoom follows your fingers now.** Two things were making it lurch:

- **It ignored anything under 2%.** The pinch only moved the page when the
  fingers had changed the distance between them by more than 2% — and then it
  applied all of it at once. Fingers move smoothly; the page arrived in jumps.
  Every scrap of the gesture now counts.
- **It did a full day's work on every touch report.** An iPad reports a pinch up
  to 120 times a second, and each report resized all sixty pages of a worksheet
  and then read the scroll position back — two forced layouts per report. The
  reports are now collected and turned into exactly one zoom per animation
  frame, which is as often as the screen can show one: 120 pointer moves came
  out as 6 zooms in testing, landing on precisely the scale the fingers asked
  for. Nothing is dropped, twenty times less work is done.
- **The pages no longer re-sharpen mid-pinch.** Rasterising a page throws its
  picture away and paints a new one — a visible stutter if it happened while
  you merely paused with your fingers still down. It now waits for the fingers
  to come off, then sharpens.

**Pencil-only mode is on from the start.** The Apple Pencil draws, fingers
scroll the page, and a resting palm does nothing — no more discovering that a
palm has drawn across a worksheet. It used to wait until a pencil had touched
the screen once before switching itself on. Turning it off is still one tap on
the pencil button, and the device remembers that choice from then on.

## Why the answer key disagreed with ChatGPT (v1.61.1)

The same paper, the same model, two different answer keys. The model was never
the difference — **how hard it was allowed to think was**.

- **The reasoning was never turned on.** The answer key asked for a reply
  without setting a reasoning level at all, so ChatGPT ran at its default
  effort while the ChatGPT app was on *Extra High*, and Gemini ran at
  `thinkingLevel: "minimal"` — the app-wide default, which is barely thinking.
  A P5 word problem is four or five steps of units and model drawing; a model
  answering off the top of its head gets them wrong. The key now asks for the
  most reasoning either engine will give (`xhigh` / `high`), with the budget
  raised to cover the thinking as well as the answer. If a model refuses that
  level it steps down to `high` rather than giving up on reasoning altogether,
  which is what used to happen.
- **The page went up too small to read.** Pages were sent at 1500px and JPEG
  0.85 — on a dense worksheet "$140.20" and "$14.20" are the same few pixels,
  and one misread number makes every step after it wrong. Now 2200px at 0.92,
  which is about twice the detail.
- **It is asked to check itself.** Every page is now told to work each question
  out step by step and check the arithmetic back against the numbers printed on
  the page before answering.
- **The key says which model worked it out.** On screen, in the print-out and
  in the PDF: *"by ChatGPT gpt-5.6-sol"* or *"by Gemini gemini-3.7-flash"*.
  Choosing ChatGPT in AI Engine is not the same as using it — with no OpenAI
  key saved every call quietly goes to Gemini, and a failed ChatGPT call falls
  back to Gemini mid-key. Both cases now say so out loud when the key finishes.

**If your key still disagrees with the ChatGPT app, read the line under the
title first.** A key that says *Gemini* was never gpt-5.6-sol's work — paste
your OpenAI key into AI Engine and generate it again.

## A calculator, in a window you can drag (v1.61.0)

A calculator button in the toolbar (or press **K**). It opens a window that
floats over the worksheet, moves wherever you drag its title bar, resizes from
the corner, and comes back where you left it next time.

- **Fractions stay fractions.** `1/3 + 1/6` comes back as **1/2**, not
  0.4999999999999999; `6/8` shows as **3/4** and `3/4 + 1/2` as **5/4**, with
  “= 1 1/4 = 1.25” underneath. Fractions are drawn the way they are written on
  paper, one number over the other. Even a typed decimal is exact — 2.75 is
  11/4 — so it stays a fraction all the way through the sum.
- **Powers and roots.** x², xʸ, √ and ∛, and they stay exact when they can:
  √(9/4) is 3/2, ∛(8/27) is 2/3, (1/2)³ is 1/8, 2⁻² is 1/4. π is there too.
  Anything that cannot be a fraction — π, most roots — carries on as a decimal,
  and the answer says which of the two it is. **F↔D** swaps between them.
- **No trigonometry.** Nothing on these papers needs sin or cos, and every key
  not there is one less to hunt past.
- **Written the way it is said.** `2π`, `3(4+1)` and `2√9` all work — the × is
  put in for you. `±` flips the number you just typed rather than starting
  again, and `Ans` carries the last answer into the next sum.
- **Type it or tap it.** The keyboard works while the calculator has focus —
  `/` makes a fraction, `^` a power, Enter works it out, Esc closes it — and
  those keystrokes stay inside the calculator, so the app's own one-letter
  shortcuts do not fire while a sum is being typed.
- **Everybody gets one.** Teacher, student and share-link visitor alike.

Exactness is never faked: every step checks its numbers are still whole numbers
a browser can hold exactly, and the moment they are not the answer becomes a
decimal rather than a wrong fraction.

## ChatGPT gpt-5.6-sol is the default engine (v1.60.0)

Every AI feature — the answer key, Answer and Improve, AI notes, marking,
keywords, Ask AI — now runs on **ChatGPT gpt-5.6-sol** unless it is switched
back. Gemini stays as the engine that needs no key, and as the automatic
fallback whenever ChatGPT fails, so the AI never simply stops working.

- **The key is asked for once, in the app.** Sign in as the teacher on a device
  with no key saved and the AI Engine window opens by itself, ready to paste
  into. Saving it puts it in your own teacher-only settings record, so every
  device you sign in on afterwards fills itself in and never asks again. Cancel
  and it stays out of the way — the AI button in the header opens it whenever
  you are ready. Asked at most once per device.
- **Nothing changes for students.** Until a key is saved, `openAiActive()` is
  false and everything runs on Gemini exactly as before. Students and
  share-link visitors have no key and never will, so they always use Gemini —
  and every "Gemini"/"ChatGPT" label on screen names the engine that actually
  answered, so nothing ever claims ChatGPT while Gemini is doing the work.

### Why the key is never in this repository

`index.html` is served as a public web page. A key written into it would be in
the page source of every student's browser, in the repository's history for
good, and — since OpenAI and GitHub both scan public code for keys — revoked
within minutes of being pushed. So the app has no place to hardcode one: it is
pasted into the AI Engine window and kept in the admin's own `adminSettings`
record, which only that account can read. If a key ever does get committed,
treat it as public: revoke it at platform.openai.com and issue a new one.

## The Worksheets list knows whose it is (v1.59.1)

The list on the left is the student's way in and the teacher's errand. It now
behaves like it.

- **Shut for the teacher, open for a student.** Which one it is is decided once,
  as soon as the account is known. A student signing in gets the list open —
  their first question is always "which worksheet?" — and a teacher never does.
  A device where a student had been signed in has the list closed again when the
  teacher takes it back.
- **It closes behind the teacher.** Picking a worksheet from the list used to
  leave it open, taking a column of the page for the rest of the lesson (it only
  ever got out of the way on a tablet). The teacher came for one worksheet, so
  once it is on screen the list closes. A student's list stays open — they are
  browsing — except on a tablet, where it floats over the worksheet as before.
- **A panel moved by hand is left alone.** The first time the list is opened or
  closed by hand it settles for the session; nothing opens or closes it again
  behind the user's back.
- **Share links are untouched** — a visitor arriving at one worksheet never gets
  a list of the others.

## Answer key button — worked from the blank paper (v1.59.0)

A new **Answer key** button sits beside “My PDFs” in the toolbar. Press it and
the whole worksheet is worked out from scratch and a PDF answer key lands in
your downloads.

- **It reads the paper, not the markings.** The pages sent to the AI are
  rendered without a single annotation on them, and nothing that was written on
  the worksheet — pen, text boxes, note cards — is mentioned in what it is
  asked. The answers are worked out from the printed questions alone, so the key
  is an independent check rather than a tidy-up of what is already there.
- **Every question, explained properly.** Each entry gives the answer and a full
  worked explanation: the concept being tested, the working line by line with
  the numbers in, and the answer stated at the end. A multiple-choice question
  also says why the tempting wrong options are wrong.
- **Downloaded as a PDF.** Laid out as a document — A4, one question after
  another, never a heading stranded at the foot of a page — and saved as
  “<worksheet> - Answer key.pdf”. Nothing is written to the worksheet and
  nothing on screen is changed.
- **Filenames that survive.** A download name with an em dash in it made
  Chromium throw the whole name away and save the file as “download”. Both
  downloads (this one and the annotated PDF) now clean the name first.
- **Teacher only.** The button is not there for students, for a device handed
  over with “Practise as”, or for a share link.

The sidebar's own *Generate answer key* is unchanged — that one still reads the
teacher's handwritten answers and treats them as authoritative. This button is
the other half: the answer key when there is nothing on the page yet.

## Drag a worksheet where it belongs (v1.58.0)

The list orders itself newest-first inside every class, which is right until it
isn't: the worksheets for one lesson have an order the teacher knows and the
dates do not. Now they can just be moved.

- **Pick one up by its grip.** Every card in the ☰ worksheets list has a ⠿ grip
  on its left. Drag it up or down to set the order inside its class; the list
  opens a space as the card passes. On a desktop the card itself can be dragged
  too — on a touchscreen only the grip does, so a finger on a card still
  scrolls the list and a tap still opens the worksheet.
- **Across to another class time.** Drop it under the day's other lesson and its
  class time changes with it.
- **Across to another day.** Drop it on another day's band or between its cards.
  The worksheet's date moves to the nearest date that falls on that day — a
  worksheet dragged from Tuesday 21 Jul to Monday becomes Monday 20 Jul — so the
  date on the card still means something and saving it later keeps it there.
- **Empty classes count.** While a card is in the air, every class of every day
  appears in the list, including the lessons and days with nothing in them yet,
  so there is always somewhere to drop it. They vanish again when it lands.
- **It is the same list for everybody.** The arrangement is saved on the
  worksheets themselves, so students see the order their teacher set. A
  worksheet saved after the arranging sits at the top of its class until it is
  dragged, which is where a new worksheet belongs anyway.
- **Teacher only.** Students and share-link visitors have no grip and cannot
  move anything. A drop that cannot be saved puts the card back and says so.

## A starred page stays starred (v1.57.1)

Marking a page and finding the star gone later. The mark was being saved — it
was the *opening* that threw it away, and the same fault was quietly rolling
back annotations too.

- **A worksheet now opens from the live document.** The ☰ questions list is
  fetched once, when the drawer is opened, and on a desktop the drawer then
  stays open for the whole lesson. Opening a worksheet from it a second time
  replayed that snapshot — the worksheet exactly as it was when the list was
  loaded, before the page was ever starred. Every open now re-reads the
  worksheet first, so the marks, the annotations and the details are whatever
  they actually are. (This was losing more than stars: writing added after the
  list was loaded came back missing, and the next auto-save wrote that stale
  copy over the real one.)
- **A failed mark says so.** A mark that could not reach the cloud used to fail
  in the console only. It now says so on screen, and stays on the page.
- **Every save carries the marks.** The teacher's auto-save re-states the pages
  still to be done, so a mark whose own write failed — or a worksheet saved by
  the older annotator, which knows nothing about the field — is put right by the
  next stroke on the page.
- **The device remembers them too.** The marks are mirrored into this browser
  per worksheet. A worksheet that comes back without any marks at all gets them
  from that memory and writes them back; clearing a page still clears it
  everywhere, because a cleared list is saved as an empty list, not as nothing.

## Star the pages still to be done (v1.57.0)

A 59-page worksheet has maybe six pages that matter this lesson, and nothing on
screen said which. Now the page previews do.

- **★ on every preview.** Open the page thumbnails (the toolbar's page button,
  or `N`) and each preview has a star in its corner. Tap it to mark that page
  as important and not done yet; tap again to clear it once it's finished. The
  outline stays out of the way until you hover a preview — only the marked ones
  keep their star showing.
- **The marked page stands out.** A starred preview gets the same gold ring the
  starred worksheet cards use, and its page number turns gold, so the pages to
  do are findable at a glance while scrolling the strip.
- **A running tally at the top.** When any page is marked, a small gold bar sits
  at the top of the strip — “★ 3 pages still to do”. Tap it to jump straight to
  the next marked page below where you are, wrapping round to the first.
- **It belongs to the worksheet, not the device.** The marks are saved on the
  worksheet the moment they're made (`starPages` on its Firestore document), so
  they're there next lesson, on any device, and they reach every student who has
  the worksheet open live — no reopening needed.
- **Teacher-only marking.** Students (and a device handed over with “Practise
  as”) see the pages you marked and the tally, but never the empty outlines, and
  can't mark or clear a page.

## The answer key covers the MCQs too (v1.56.2)

The generated answer key was coming back with only the open-ended questions on
it — every multiple-choice question was missing. Three things were dropping
them, all fixed:

- **Two sections, one set of numbers.** A paper with a multiple-choice section
  followed by an open-ended section numbers both from 1. The key folded any two
  entries sharing a number into one and kept the fuller of them — which is
  always the open-ended one, so every clashing MCQ answer was thrown away.
  Entries are now only merged when they are genuinely one question split across
  a page break: same number, same kind of question, and on this page or the one
  before. When a number really does appear twice, each entry says which page it
  is on.
- **The reply ran out of room.** A page of 15–20 multiple-choice questions
  needs far more room than the four or five on an open-ended page, and the
  answer ran out mid-sentence — losing the tail of the page, or the page
  entirely. The budget is now three times bigger, and if a page still does not
  fit it is asked again for the answers alone rather than being dropped.
- **It was never told they count.** The instructions now say in as many words
  that every question is keyed whatever its form — multiple choice, fill in the
  blank, true or false, matching, tables and diagrams included — that a page of
  nothing but MCQs must come back with one entry each, and that the count must
  be checked against the page before answering.

## Star the worksheet to open next (v1.56.1)

Whoever teaches the next lesson opens the ☰ questions list and has to work out
which worksheet is the right one. Now the teacher can just point at it.

- **★ on every card.** In the questions list on the left, each worksheet has a
  star in its corner. Tap it and the worksheet is marked as the one to open.
  Tap again to unstar. Star as many as you like — a day with two lessons needs
  two.
- **The card turns gold.** A starred worksheet's rectangle gets a gold ring, a
  gold tint and an “★ Open this one” tag, so it stands out from every other
  card at a glance.
- **It stays where it belongs.** The card keeps its place under its class day
  and lesson time — the highlight is the whole signal, so nothing has to be
  hunted for anywhere else. A day holding a starred worksheet never starts
  folded, and the list's subtitle counts them (“· ★ 1 to open”).
- **Everyone sees the same mark.** The star lives on the worksheet itself, so
  it is there on every device that opens the list — that is the whole point.
  Only the teacher can add or remove one; students (and the teacher's own
  device handed over with Practise as) see the highlight but no star button.
- **Saving never clears it.** The mark is written on its own and survives every
  later save, rename or re-tag of the worksheet.

## A text box lands on the cursor and types straight away (v1.55.1)

- **It appears exactly where you clicked.** A new text box used to sit slightly
  right of and below the pointer — the first letter started a padding's width
  in, and the whole line hung below the tap. The box is now placed so the first
  letter begins on the pointer and the first line is centred on it, matching
  the middle of the I-beam cursor.
- **You can type immediately.** The keyboard occasionally failed to land in a
  brand new box, and it took a second click — often slightly to the right,
  where the words are — before typing worked. The box now keeps hold of the
  focus for longer, and takes it back whenever a re-render (an auto-save, a
  live update) swaps its node out mid-sentence.
- **Clicking inside the box you are typing in always works.** A tap on the
  box's padding or edge, rather than on the words themselves, now puts the
  caret where you tapped instead of leaving the box looking open but deaf.

## No size limit on a worksheet's annotations (v1.55.0)

Saving a heavily marked-up worksheet could fail with *“…is longer than
1048487 bytes”*. That is Firebase's hard cap on a single Firestore document,
and a lesson's worth of pen strokes, AI note cards and widgets goes past it.
**A save is never refused for being too big any more.**

- **Big annotations get a file of their own.** When the annotations no longer
  fit in the worksheet's document, they are written next to the PDF in Storage
  as `pdf-annotator/{id}.annotations.json`, and the document keeps a pointer to
  it. Nothing about using the app changes — Save, auto-save, opening, share
  links, live updates on a student's screen and downloads all work exactly as
  before, at any size.
- **Small worksheets are untouched.** Anything that still fits is saved
  inline, the same way as always, so nothing needed converting.
- **And if it still refuses.** Should Firebase turn a write away for size even
  so, the app immediately re-saves it into Storage instead of showing an
  error. The one thing a save must never do is fail.
- **Steadier auto-save on the big ones.** A worksheet whose annotations live in
  Storage re-uploads the whole file each time, so auto-save waits ~9s after the
  last change instead of ~4s. Identical bytes are never uploaded twice.
- **Nothing is ever silently emptied.** If the annotations file cannot be
  downloaded, the worksheet refuses to open rather than opening blank — a blank
  worksheet would otherwise be auto-saved over the real one.

**If you have tightened the Firestore rules for edit-mode share links** (see
*One-time Firebase setup for share links* below), let a visitor's write touch
the two new fields as well, or their saving stops once a worksheet grows past
the cap:

```
.hasOnly(['annotations', 'annotationsPath', 'annotationsStamp', 'updatedAt'])
```

The Storage side needs nothing new: the file sits in the same `pdf-annotator/`
folder as the PDF, so the existing rules and CORS setup already cover it.

## A button that always brings the toolbar back (v1.54.0)

The toolbar can fold away — from the favourites bar, or with full screen — and
until now only the teacher's favourites bar could bring it back. On a device
where it was already folded away, the toolbar simply looked like it had gone
missing.

- **Top-right corner of the worksheet.** A rounded **Hide toolbar / Show
  toolbar** button now floats in the top-right corner of the working area,
  above the page you are annotating.
- **One press puts it back, the next folds it away.** While the toolbar is
  away the button turns amber and reads *Show toolbar* — pressing it brings the
  toolbar back whichever way it went, full screen included. Pressing it again
  hides the toolbar, with a message reminding you that the same button brings
  it back.
- **Everyone gets it.** Teacher, student and share-link visitor alike, so
  nobody is ever left on a device with no toolbar and no way to it.
- **It follows the chrome.** The button parks itself against the top of the
  working area, so it stays put when the banner is hidden, when the toolbar
  wraps onto a second row, and on any screen size. In full screen it sits just
  below *Exit full screen*.

## Recordings go to your own Google Drive (v1.53.0)

Recordings were landing in the app's Firebase Storage bucket, which is small
and shared with every worksheet PDF. They now go into **your Google Drive**,
where the 20 TB is — and the pill on the page links to the Drive file behind
the scenes, so nothing about watching one changes.

- **A folder of its own.** Everything the app records goes into a folder
  called *Ans Key recordings* in your Drive, named after the worksheet and the
  time: `Speed & Density WS3 — recording 2026-08-03 14.32.mp4`.
- **Connect once a session.** The recorder window has a Drive card at the top
  with a **Connect** button. It asks Google for the same account you are
  already signed in as, with one extra permission (`drive.file`) — per-file
  access, so Ans Key can only ever see the folder and the recordings it made
  itself. Nothing else in your Drive is reachable by it. Google's access lasts
  about an hour, and the card says how much is left; **Start** waits until you
  are connected.
- **Shared as “anyone with the link”.** Each recording is set to link-sharing
  as it is uploaded, so students (and share-link visitors) open it without a
  Google account. If your Drive refuses to make it public, you are told —
  the file is still there to share yourself.
- **Nothing gets lost.** A recording is held in the app until it is safely
  uploaded. If Drive access has expired, the corner card offers **Retry**,
  which reconnects and carries on; if Drive turns the file away for any other
  reason, it goes into Firebase Storage instead and a message says so. There
  is a **Use Firebase** button there as well.
- **Give it a minute.** Drive processes a newly uploaded video before it will
  play, so a recording watched seconds after it goes up may say it is still
  processing.

Recordings uploaded before this version keep working exactly as they did.

**Setting it up once:** the Google Cloud project behind this app
(`mathgen--app`) needs the **Google Drive API** switched on, and `drive.file`
listed on its OAuth consent screen. Both are console settings, not code.

## Record a video answer without leaving the worksheet (v1.52.0)

Explaining a question used to mean recording somewhere else, uploading it
somewhere else again, and pasting the link back in. The new **🎥 record button**
in the toolbar (or **Shift+R**) does the lot from inside the app.

- **Three things to record.** *Camera + microphone* for a talking-head answer,
  *this screen + microphone* for a walkthrough with your voice over it (the
  screen's own sound and your voice are mixed into one track), or *microphone
  only* for a quick spoken note. The screen option hides itself on devices that
  cannot share a screen, such as an iPad.
- **720p, deliberately.** The capture is capped at 1280×720 at 30fps and about
  1.2 Mbit/s, so a long answer is a few megabytes a minute rather than tens —
  small enough to upload over classroom wifi and quick for a student to open.
  A recording stops itself at 20 minutes.
- **Stop, and get on with the lesson.** The window closes the moment you stop.
  Packing the file up and uploading it to Firebase Storage happens in the
  background, with a small card in the corner showing how far along it is (and
  a **Stop** if you change your mind). Nothing blocks the worksheet in the
  meantime.
- **What lands on the page is a button.** The recording drops onto the page in
  view as an ordinary video-solution pill. It sits greyed out reading
  *Uploading… 42%* while it goes up, then turns into **Watch the recording** —
  tap it and the player opens right there, with scrubbing and full screen, for
  students and share-link visitors alike. Move it, erase it or lasso it like
  any other annotation, and it bakes into the downloaded PDF as a tappable
  link, same as a pasted one.
- **Or record into a pill you have already placed.** The video-solution window
  now has a **🎥 Record** button beside the link box, so you can put the button
  exactly where you want it first — and **Record over it** replaces the video
  on a pill that already has one.

Recording is the teacher's, like the AI tools: students, share-link visitors
and a device handed over with "Practise as" never see the button.

## A widget can take the whole screen, or a tab of its own (v1.51.0)

A widget card is drawn to sit beside the question it teaches, which is the
wrong size for a model the back of the room is meant to read. Two new buttons
on every finished widget's heading:

- **⛶ Full screen.** The running widget fills the whole screen — the same
  frame, never rebuilt, so whatever it was doing carries straight on. It goes
  live for as long as it is up (and back to however you left it afterwards),
  and the browser's own bars go too wherever that request holds (not on iPadOS
  Safari, which drops it again at the first drag — there the widget still goes
  edge to edge inside Safari). Come back with the **✕ Exit full screen** button
  floating over it, or with Esc.
- **↗ New tab.** The widget opens in a tab of its own, filling it, and the
  worksheet stays exactly where it was — so a widget can be put on the board
  while the marked-up page stays in front of you. The tab has its own
  **⛶ Full screen** button for real full screen. The widget keeps the sandbox
  it has on the worksheet: it runs in a sandboxed frame there too, with no
  reach into the app, its sign-in or the network.

Both buttons are everyone's — a student handed a share link is exactly who
needs the model at a readable size.

## Cards move and resize by their grips (v1.50.0)

Moving a widget was fiddly, and while one was running it was close to
impossible. Three things were in the way, all fixed:

- **A finger was panning the page instead.** Once the Apple Pencil has been
  used, the app switches to pencil-only mode, where one finger on the page
  scrolls it — and that rule was claiming the finger before the card ever saw
  it. A finger on a card's grip now moves the card; everywhere else it still
  pans.
- **The heading was the only thing you could grab, and it was thin.** The
  heading of every AI card is now an explicit **drag bar** — grip dots at the
  left, and the whole strip drags, title and all — and it is deeper than it was
  (18pt rather than 15pt) so it can be caught rather than aimed at. It works
  with **whatever tool is in hand**: no switching to select first. Its buttons
  still win over the drag, and the eraser and lasso still do their own job on a
  card. A minimised pill drags the same way, and double-tapping it still opens
  it back up.
- **A live widget could not be resized at all.** The card's usual corner
  handles are drawn in the annotation layer, which a running widget sits on top
  of — so they were unreachable exactly when the widget was at its most useful.
  A live widget now carries its own **⇲ resize corner** above its frame, sized
  for a finger. Drag it and the card resizes without the model inside
  restarting.

Students see neither grip and cannot move or resize a teacher's cards; they
still get ▶ Use, the widget itself and the minimise button.

## Widgets work under a finger (v1.49.1)

A finished widget could not be used on an iPad — buttons did nothing, dragging
did nothing. Two separate causes, both fixed:

- **It arrived locked.** A new widget was created with `live: false`, so the
  first thing you did after waiting a minute for it was tap a widget that had
  been told to ignore taps. A freshly built widget now arrives **live**. ✋ Lock
  is still one tap away in its heading for when the pen needs to write over it,
  and widgets saved before this update still need ▶ Use once.
- **The generated code was written for a mouse.** Left alone, a code model
  writes `mousedown` / `mousemove` / `mouseup` on a canvas and `click` on a
  `<div>` — and iOS fires neither during a finger drag. Every widget now runs
  behind a small compatibility layer that turns finger gestures into the events
  the app is listening for, sends the click a plain `<div>` never gets, and
  claims the gesture so the browser's own delayed mouse burst cannot fire the
  same button twice. Real buttons, sliders and links are left completely alone
  — iOS already drives those properly. An app that handles touch itself is
  detected and left alone too.

Widgets are also given a proper viewport now, so iOS stops laying them out for
an imaginary desktop window and putting the buttons where you are not pressing.
New builds are additionally told to use Pointer Events and `touch-action:none`
for anything draggable, so they are touch-native from the start rather than
relying on the compatibility layer.

## The ChatGPT key is remembered, and widgets build properly (v1.49.0)

**Paste the OpenAI key once.** It used to live only in this browser's
localStorage, which iPad Safari throws away after about a week of not opening
the site — so it had to be pasted again every school holiday. It is now also
kept in your own teacher-only settings record (`adminSettings/{your uid}`), and
read back the moment you sign in. A new iPad, a cleared browser, a reinstall:
ChatGPT is already on, with the model and image model you chose. Clearing the
box and saving forgets it in both places.

> **One-time setup:** add this to the Firestore rules, or the key cannot be
> saved (the app will say so and keep working on this device only):
>
> ```
> match /adminSettings/{uid} {
>   allow read, write: if request.auth != null
>                      && request.auth.token.email == 'chungzhikai@gmail.com';
> }
> ```
>
> Students, share-link visitors and “Practise as” devices never read this
> collection.

**“Highest” is now “Pro build”, and it means it.** The top build-quality
setting was still producing thumbnail-grade widgets, for three reasons that are
all fixed:

- **It was being told to keep things small.** Every card shared one brief —
  *“the card is small, so every word has to earn its place”* — which is right
  for a note and wrong for a teaching app. A Pro build now gets its own brief:
  a proper stage and control panel, three to six controls, live readouts, a
  second linked view (graph, table or trace) where it helps, real physics and
  maths rather than a faked animation, a “what to look for” line, a challenge
  for the class, and presentation-sized text for an iPad held up at the front.
- **It was quietly running out of room.** A reasoning model spends its budget
  on thinking as well as writing; at the old ceiling the thinking could eat the
  lot, the build came back empty or half-written, and the card silently fell
  back to Gemini. A Pro build now has no practical length limit, and if it
  still runs out mid-page it is told to carry on from where it stopped and the
  pieces are stitched together — the same “continue” you would press in the
  ChatGPT app.
- **You could not tell which engine built it.** If ChatGPT fails, Gemini still
  steps in so a lesson never stalls — but a Pro build now says so on screen,
  with the reason, instead of leaving you wondering why it came back plain.

Pro-build cards are also drawn larger to begin with (430×320 instead of
310×230), so a full app is not squeezed into a thumbnail. Still resizable, as
always. The other three settings are unchanged.

## Award marks without leaving the worksheet (v1.48.0)

The **Reward** button in the toolbar (shortcut **B**) opens the class you are
teaching and hands marks out on the spot. It writes straight into the reward
system — the same marks, the same history, the same bosses the students see in
the points app — so nothing has to be typed up again after the lesson.

- **The class is already chosen.** The worksheet's day, level and lesson time
  pick it: a Wednesday 5pm P5 worksheet opens the P5 Wednesday 5pm register,
  not the 7pm one. Change it in the dropdown whenever the guess is wrong.
- **The class is remembered on the worksheet**, so next lesson it opens on the
  right register straight away.
- **A tap is a mark.** Choose the amount — 1, 2, 5, 10 or type your own — then
  **+** or **−** per student, or **Award everyone** for the whole class at
  once. Each tap shows the student's new balance and how much they have been
  given so far in this sitting.
- **It is logged like any other award.** Every tap appends to the marks history
  in the points app with the worksheet's name as the reason, and can be undone
  there. Marks earned damage the active boss, exactly as a test-paper upload
  does.
- **The register is editable mid-lesson.** Type a name at the bottom to add a
  student to this class (the level is filled in from the worksheet), or press
  **✕** on a row and say which you meant: *Take out of class* keeps the record,
  the marks and the history and only drops this class; *Delete entirely*
  removes them from the reward system, behind a second confirm.
- **Teacher-only, admin-only.** The button does not exist for students, for
  share-link visitors, or while the device is handed to a student with
  “Practise as”. Students still earn and spend in the points app — this is only
  the giving end.

Moved here from the older annotator in the `cer` repo, which no longer has any
reward feature.

## Scrolling a long app in the code window (v1.47.0)

An app taller than the code window used to have to be scrolled from inside the
sandbox, and an app whose own CSS says `overflow: hidden` — which generated
pages very often do — could not be scrolled at all: everything below the fold
was simply unreachable. Now the **pane** is the scroller, not the frame.

- **The frame is made as tall as the app says it is.** The hook already inside
  the sandbox reports the content height back, and the pane scrolls over it as
  an ordinary scroller in the app's own document — wheel, trackpad, scrollbar
  or finger.
- **Apps that fill the frame are untouched.** One laid out to `100vh` reports
  exactly the frame height, so nothing scrolls and nothing changes.
- **Finger drags are forwarded** from inside the sandbox as an absolute
  position, so where the browser also scrolls the pane by itself the two agree
  instead of adding up. A drag that starts on something interactive — a slider,
  a canvas, a button — or inside a scroller of the app's own is left alone.
- **A runaway app cannot grow forever:** the frame is stretched at most four
  times per run, so a body sized at 200% of the window settles instead of
  doubling on every measurement.

## Zoom what is running (v1.46.0)

**−** and **+** buttons scale the app inside a frame, in both places one runs:
the **widget card** on the worksheet (in its heading, beside ▶ Use) and the
**code window** (in its button bar, with a percentage beside them).

- **The app does not restart.** The frame is restyled, never rebuilt, so a
  simulation mid-demonstration keeps its state — zoom in on the thing you are
  pointing at without losing where you had got to.
- **The app does not reflow either.** The frame is laid out at its natural size
  and the whole result is scaled, so a widget built for a phone stays built for
  a phone — it just gets bigger, instead of rearranging itself as you zoom.
- **Steps from 40% to 300%**, growing from the top-left corner so what you are
  pointing at stays where it was.
- **The percentage in the code window resets to 100%** when you click it.
- A card's zoom is remembered with the worksheet; the code window's is
  remembered on the device.

## Minimise a card (v1.45.0)

Every card on the worksheet — a widget, notes, a table, a picture — now has a
**–** button in its heading. It folds the card down to a small rounded
rectangle wearing its own name: **Widget**, **Note**, **Graph** or **Picture**.

- **The question underneath comes back.** A card generated beside a question
  usually lands on top of it. Minimise it and the printed question is readable
  again, without moving or deleting anything.
- **A running widget keeps running.** The frame is hidden, not thrown away, so
  a simulation mid-demonstration is exactly where it was when it comes back —
  and a widget still switched on with ▶ Use returns live.
- **⤢ opens it back up**, and so does a double-tap anywhere on the pill. The
  card returns at the size it was drawn at; minimising never touches it.
- **The pill moves like any annotation** — drag it into a margin and park it
  there. It has no resize handles: there is nothing to resize until it is open.
- **Remembered with the worksheet**, so a card parked out of the way stays
  parked, and it prints minimised too — the printout matches the screen.
- **Students get the button as well.** Reading the worksheet needs the question
  uncovered as much as teaching it does.

## Code window (v1.44.0)

A **`</>`** button in the toolbar (shortcut **J**) opens a floating code
window: paste HTML in, and the app runs underneath it. For showing the class a
simulation you already have — from a chat, a lesson folder, or written by hand.

- **Paste and it runs.** No button needed; pasting (or dropping) code runs it.
  ▶ Run restarts it, Ctrl/⌘+Enter does the same from the keyboard.
- **Takes what you give it.** A whole page, a bare snippet, or a ```` ```html ````
  code fence copied straight out of a chat — the fence is stripped and a
  snippet is wrapped into a page.
- **Hide code** collapses the editor so the app fills the window for the class.
  The window drags, resizes and minimises like the AI notes window, and the
  worksheet underneath stays live.
- **📌 Pin to page** drops the running app onto the worksheet as an ordinary
  widget card — it saves with the worksheet, moves and resizes like any card,
  and ▶ Use switches it on.
- **Broken code says so.** Script errors inside the sandbox are reported in the
  window instead of leaving a blank white box.
- **Same sandbox as the generated widgets:** scripts only, no network, no
  storage, no access back into the app. Teacher-only — students and share-link
  visitors never see the button.
- The code you pasted and the window's size and position are remembered on the
  device.

## One-tap teaching widgets (v1.43.0)

Choose **Interactive widget**, click beside a question, press Generate with the
instructions box **empty** — and you get an interactive app that teaches the
concept behind that question. No typing, mid-lesson.

- **The spot is the brief.** The job sends the page image plus where on the page
  you clicked ("roughly 50% across and 49% down"), and asks for the question
  printed nearest there — the one above, if the spot falls between two. The
  instruction is to teach the idea underneath the question, not to answer it.
- **The page always goes with it.** With nothing typed there is nothing else to
  go on, so the snapshot is attached even if *Let … see this page* is unticked.
  If the page cannot be read at all, the window asks for words instead of
  guessing.
- **Blank means blank only for widgets.** Notes, tables and pictures still ask
  what you want.
- **Redo stays blank.** A card built this way remembers no instructions, so
  reopening it shows an empty box and Generate again re-reads the question at
  the card's own spot.
- **The card type is remembered** across reloads, so a widget teacher opens the
  window already on *Interactive widget*.

## AI notes: build quality, and cards made in the background (v1.42.0)

The AI notes window used to hold the lesson hostage: one card at a time, the
window stuck open until it landed, and a widget budget so tight that anything
ambitious came back half-built.

- **Build quality — Quick / Standard / High / Highest.** Picked in the window
  and remembered on the device (default **High**). It raises three things
  together: the output budget (widgets go from 8k tokens to 6k/12k/22k/32k),
  how hard the model thinks (ChatGPT `reasoning_effort`, Gemini
  `thinkingLevel`), and how much the prompt asks for — labelled layouts, live
  readouts, sane defaults, edge values that don't break it. Pictures follow
  too, through the image model's own quality setting.
- **Everything runs in the background.** Pressing Generate hands the build to a
  job and gives the window straight back. Minimise it with the **–** button
  (title bar only — tap the bar to open it again), close it, or carry on
  annotating; the card lands on the page by itself.
- **Up to four at once.** Start a widget, click another spot, start the next.
  A fifth is politely refused until one lands.
- **A small notification per card.** Each build gets a chip in the bottom-right
  corner: a spinner while it works, then a notification naming what was made —
  tap it to jump to the card, ✕ to dismiss. Failures say what went wrong and
  stay until dismissed, including a widget that was cut off before it finished.
- **Late answers can't land on the wrong worksheet.** A job remembers the
  worksheet, page and card it was started for; if the worksheet was closed, the
  page is gone, or the card being redone was deleted, the result is dropped and
  the chip says so.

## ChatGPT engine toggle (v1.41.0)

Every AI feature in the app — **Answer** and **Improve** on text boxes, **AI
notes**, the answer key, marking, keyword extraction and Ask AI — runs on
Gemini 3.7 Flash through Firebase AI Logic by default, with no key to manage.
Teachers who want a second opinion (or heavier reasoning on a hard worksheet)
can switch the whole app to **ChatGPT gpt-5.6-sol**, the same toggle the CER
Science Learning Portal uses.

- **Where:** an **AI Engine** button in the header, next to *Students*. Admin
  only — students never see it and are never affected.
- **What you set:** the engine (Gemini or ChatGPT), the ChatGPT chat model
  (`gpt-5.6-sol` by default, plus `gpt-4o-mini` / `gpt-4o` / `gpt-4.1`), the
  ChatGPT image model used by the *picture* AI note card (`gpt-image-1`), and
  your OpenAI API key.
- **The key stays on the device.** It is written to `localStorage` in that one
  browser — never uploaded, synced or committed. Paste it only on machines you
  control; any other device simply keeps using Gemini.
- **Gemini is always the safety net.** If a ChatGPT call fails for any reason —
  bad key, rate limit, network — the request is retried on Gemini automatically
  and the feature carries on. Picture cards fall back ChatGPT → Gemini → drawn
  SVG.
- The header button reads **AI · ChatGPT** while that engine is on, so the
  current engine is visible without opening the dialog.
- **The wording follows the engine.** Every label, hint, tooltip and busy line
  names whichever engine is actually running — the AI notes dialog asks *"What
  should ChatGPT make?"* and reports *"ChatGPT is making your interactive
  widget…"* once the toggle is on, instead of always saying Gemini.

## Worksheets listed day by day (v1.40.0)

The worksheets list is built around the class day, for students and teachers
alike. Each day is a **coloured band** — Monday burnt orange, Tuesday amber,
Wednesday green, Thursday blue, Friday violet, Saturday magenta, Sunday teal,
and grey for worksheets with no class day set — with every worksheet for that
day directly underneath it.

- **Tap a day band to fold it.** A student's own class day is tagged *your
  class day* and opens first; their other days start folded so the list stays
  short. Teachers see every day open. If a student has not set a class day —
  or their day has nothing on it yet — the list opens rather than showing
  nothing but bands.
- **Two classes on the same day** are separated by a thin `🕒 5:00 – 6:45pm`
  line rather than another thing to open, so the list is two levels deep
  instead of three. A student's own class time leads their day and is tagged.
- **Newest first** within every day.
- **My PDFs uses the same day bands**, in the same colours, with the Open /
  Edit / Delete buttons unchanged.

### Students taking both subjects

A student whose profile subject is **Both** sees Maths *and* Science
worksheets together under each day — the subject is a coloured chip on every
card (Maths blue, Science green, Maths & Science violet), so which is which
reads at a glance.

When a list holds both subjects, **All · Mathematics · Science** chips appear
under the drawer heading to narrow it to one subject for a moment. They are
hidden for anyone whose list only ever holds one subject, and they never
change what a student is allowed to see — only what is on screen.

## AI answer key (v1.39.0)

The **Answer key** card in the worksheet panel has one button: **✨ Generate
answer key**. Gemini reads the worksheet a page at a time — the printed
questions, plus whatever answers are written on the page — and returns one
condensed entry per question: the answer itself and a short explanation of why
it is right.

The result opens in a dialog and prints as a plain answer key, one block per
question:

```
Question 16
    ANSWER
    2. (2)
    EXPLANATION
    Air is a gas and has no definite shape, so it takes the shape of the
    balloon. When the balloon is twisted, the shape changes — but no air was
    added or removed, so the mass of air is unchanged.
```

- **Multiple choice** prints the option's number in bold followed by the
  option's own wording, exactly as it reads on the paper.
- **Everything else** prints the final answer in bold — the value with its
  unit, or one short sentence — condensed to what a marker needs.
- **The teacher's own answers win.** Where the worksheet already carries
  written or typed answers, those are attached to the request and Gemini
  follows them; where a page has none, it works the answer out from the
  question.
- **The worksheet's own numbering is kept** ("16", "3a"). A question that runs
  across a page break comes back from both pages and is merged into one entry.
- **A page that cannot be read is named**, and the rest of the key is still
  produced.

The key is built from the pages themselves, not from the on-screen canvases —
the viewer only rasterises the pages you can see, so each page is rendered
again for the request.

**🖨 Print / save as PDF** opens the key in a new tab and prints it; choose
"Save as PDF" in the print dialog to keep it as a file. **📄 View the answer
key** re-opens the last one without spending another AI call. The key lives
for as long as the worksheet is open — opening another worksheet clears it.

Like the AI answer tool, this is teacher-only: students and share-link
visitors never see the card.

## Marking summary (v1.38.0)

Every marked answer now ends with a **Summary** segment, in point form:

- **📘 What you need to learn** — the skills, concepts, formulae or keywords
  the question calls for, named plainly so the student knows what to revise.
- **🔍 What your answer was missing** — what was actually short in *their*
  answer: a missing unit, a skipped step, a keyword not written, a wrong
  method.

A fully correct answer shows no "missing" list at all — an empty heading
there reads as a telling-off. Marking that returns neither list (an older
response shape) simply omits the segment.

**Mark ALL my answers** additionally opens with one **What to work on**
roll-up above the answer-by-answer detail, merging the points from every
question so the same weakness across three questions is one thing to revise,
not three. Matching ignores case and punctuation, so near-identical phrasings
collapse together.

Both the on-screen report and the printed one carry the summaries.

## Full screen (v1.37.0)

The last button in the toolbar's view-toggle group folds the banner and the
toolbar away so the worksheet has the whole window. `Shift+F` does the same
from the keyboard. A floating **Exit full screen** chip in the top-right
corner brings them back — the toolbar is hidden, so the way out travels with
the worksheet. Students, teachers and share-link visitors all get it.

That gains about 25% more height for the worksheet on an iPad.

### Why the browser's own bars are a separate question

Losing the *browser's* bars on top of that is the Fullscreen API, and it is
only dependable on desktop and Android. On iPadOS Safari it lets go of the
page by itself the moment a drag or a focused input looks like a system
gesture, and re-entering needs a fresh user gesture — so trying to hold on
to it just made the mode flicker in and out.

So the API is asked for where it holds and **never called on iOS at all**.
Nothing to drop there means nothing to flicker: the worksheet goes edge to
edge inside Safari and stays there.

### Losing Safari's bars for good: Add to Home Screen

`manifest.webmanifest` plus the `apple-mobile-web-app-*` tags mean the app
can be installed from **Share → Add to Home Screen**. Opened from there it
launches with no browser bars at all, which on an iPad is the only reliable
way to be rid of them. The first time full screen is used on iOS, a toast
says so.

Because a popup opened from an installed web app lands in a detached browser
window that never reports back, `signIn()` uses `signInWithRedirect` when it
detects standalone mode and `signInWithPopup` everywhere else, with
`getRedirectResult()` collected on load. Ordinary browser tabs are on exactly
the same path they always were.

## Printing questions and answers (v1.35.0)

The toolbar has two small print buttons (next to Download), and the same pair
sits in the **Print** card in the worksheet panel. Both are available to
students and teachers:

- **Questions** (`Ctrl+P`) — the worksheet exactly as it arrived. Every
  working, mark, text box, video button and timestamp is taken out, so it can
  be handed to a class to attempt.
- **Answers** (`Ctrl+Shift+P`) — the same paper with all the workings baked
  in, timestamps included when they are switched on. While a student is
  practising, this prints the *teacher's* answer key, not their own attempt.

Both prints are the worksheet itself, first page onwards — nothing is put in
front of it. (v1.35.0-v1.68.0 could prepend a generated Polymath cover page;
that was taken out in v1.69.0, since the worksheets already carry their own.)

## Sharing a worksheet (v1.32.0)

The purple **Share** button (next to Save, admin only) gives you a link that
opens exactly one saved worksheet — `…/index.html?share=<worksheet-id>`.
In the Share dialog you can:

- **Copy the link** to send to students.
- **Choose who the link admits** — saved on the worksheet itself:
  - *Anyone with the link can view* (default): read-only, with Download.
  - *Anyone with the link can edit*: students also get the drawing tools and
    their writing auto-saves onto the worksheet.
  - *Off — only you*: the link turns visitors away.
- **Add a password**: students must type it before the worksheet opens. Only
  a SHA-256 fingerprint of the password is stored, never the password itself.
  (Note: this is a classroom-level deterrent enforced in the browser, not
  bank-grade security.)

Visitors on a share link see only that worksheet — no My PDFs, no questions
drawer, no save/print/AI — but Download always works.

### One-time Firebase setup for share links

1. **Anonymous sign-in** (Firebase console → Authentication → Sign-in
   method → Anonymous → Enable). The app signs link visitors in anonymously
   so "anyone with the link" works without a Google account. If it stays
   disabled, visitors are asked to sign in with Google instead.
2. **Firestore rules** must let signed-in users (including anonymous) read
   worksheets, and — if you use edit links — update the annotations, e.g.:

   ```
   match /pdfAnnotator/{docId} {
     allow read: if request.auth != null;
     allow create, delete: if request.auth != null
       && request.auth.token.email == 'chungzhikai@gmail.com';
     allow update: if request.auth != null
       && (request.auth.token.email == 'chungzhikai@gmail.com'
           || (resource.data.share.mode == 'edit'
               && request.resource.data.diff(resource.data).affectedKeys()
                    .hasOnly(['annotations', 'annotationsPath',
                              'annotationsStamp', 'updatedAt'])));
   }
   ```
3. **Storage rules** must allow signed-in reads of `pdf-annotator/` (see the
   section below) so the PDF bytes download for visitors too.

## Fixing “Could not open: Failed to fetch”

When you open a saved worksheet, the app asks Firebase Storage for a download
URL (this works) and then downloads the PDF bytes with `fetch()`. That second
step is a **cross-origin download**, and Google Cloud Storage only sends the
CORS headers the browser needs if the bucket has a CORS configuration.
The `mathgen--app.firebasestorage.app` bucket currently has none, so the
browser blocks the download and reports the generic `Failed to fetch` error.

This is a **one-time setup** on the bucket — no code change can work around it.

### One-time fix (about 2 minutes, no installs needed)

1. Open [Google Cloud Shell](https://console.cloud.google.com/home/dashboard?project=mathgen--app&cloudshell=true)
   while signed in with the Google account that owns the `mathgen--app`
   Firebase project, and wait for the terminal at the bottom to start.

2. Paste this into the Cloud Shell terminal and press Enter:

   ```bash
   cat > cors.json <<'EOF'
   [
     {
       "origin": ["*"],
       "method": ["GET", "HEAD"],
       "responseHeader": ["Content-Type", "Content-Disposition", "Content-Length"],
       "maxAgeSeconds": 3600
     }
   ]
   EOF
   gcloud storage buckets update gs://mathgen--app.firebasestorage.app --cors-file=cors.json
   ```

3. Verify it took effect:

   ```bash
   gcloud storage buckets describe gs://mathgen--app.firebasestorage.app --format="default(cors_config)"
   ```

4. Reload the app and open a saved worksheet — it should load immediately.

Notes:

- `"origin": ["*"]` is safe here: CORS is not access control, it only tells the
  browser it may hand the bytes to the page. Who can read a file is still
  governed by your Storage security rules and download tokens.
- If you prefer to restrict it, replace `"*"` with the exact origins the app is
  served from, e.g. `["https://<your-username>.github.io"]`.

## Recommended: tighten Storage security rules

While diagnosing this, we noticed the bucket currently allows **unauthenticated
reads and listing** — anyone with the bucket name can list and download every
saved worksheet. If that is not intended, set the Storage rules (Firebase
console → Storage → Rules) to require sign-in, e.g.:

```
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /pdf-annotator/{file} {
      allow read: if request.auth != null;
      allow write: if request.auth != null;
    }
  }
}
```

## Never lose unsaved work again (local draft failsafe)

Since v1.22.0 the app mirrors everything on screen — the PDF bytes, all
annotations, the worksheet name and details — into a **local draft** in the
browser's IndexedDB a couple of seconds after every change, *even before the
worksheet has ever been saved*. If the tab closes, the browser crashes, or the
iPad discards the page, the next visit shows an **"Unsaved work found 🛟"**
dialog offering to restore the draft exactly as it was. Closing the dialog
keeps the draft for next time; only "Discard it" deletes it.

Notes:

- The draft lives in that browser on that device only (one slot — the most
  recently edited worksheet). Cloud "Save" is still the real backup: once a
  worksheet is saved once, cloud auto-save takes over after every change.
- The draft is marked clean whenever a cloud save succeeds, so you are only
  prompted when something genuinely never reached the cloud.

### Recovering work lost before this failsafe existed

Annotations made before v1.22.0 on a worksheet that was **never saved** lived
only in page memory — they cannot be recovered once the tab is gone. But:

1. **The PDF itself is not lost.** The app only reads a copy, so the original
   file is untouched wherever it came from — check your Downloads folder,
   email/WhatsApp attachment, or the browser's download history (Ctrl+J).
2. **Check My PDFs anyway** (M key) — if the worksheet was ever saved even
   once, the latest auto-saved version is in the cloud, sorted by most
   recently updated.
