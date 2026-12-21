# Poly Fruits · Tidefall

Tidefall is a 3D action RPG for the existing Poly Fruits wallet. The same build runs in My Polymath and the live classroom. Deployment leaves students on Classic. The release decision belongs to the verified class owner.

## Try it privately

1. Sign in at [My Polymath admin](https://polymathlc.com.sg/student/#admin) with a verified dashboard admin account. Choose **Test Poly Fruits**. The dashboard theme can stay on Default.
2. Check the **Admin preview** bar at the bottom. It shows which game students currently play. The first preview gives you every fruit and skill. Use **Fruits & crew** to equip a fruit, change crew or inspect the rotating models.
3. In **Test setup**, choose a region and guardian or leave them random. **Starter** gives you Spark, a lucky draw and 500 test Beli. **Full access** restores all 26 fruits at 180 mastery. **Private raid** simulates a 200 HP class boss and three attempts. Each confirmed reset affects only your preview.
4. Choose **Begin voyage**, then enter the fight. Win a shore, submit a CER Science answer, review the outcome and bind a relic. Close and reopen during a question to check that it still needs answering.
5. Try portrait touch controls, a low-power device, an interrupted connection and a raid before release. For a low-power device try **Battery saver** or **Tactical 2D** in Settings.

The four regions are Drowned Abbey, Briar Hollow, Ashen Caldera and Glassfjord. A new encounter rolls its terrain, obstacles, wells, cache, waves, enemy variants and guardian. A retry keeps the encounter seed and boss.

## Controls

| Action | Keyboard or mouse | Touch |
| --- | --- | --- |
| Move | WASD, arrows or click the ground | Left stick or tap the ground |
| Target | Click an enemy to follow and strike, hold Shift to aim | Tap an enemy |
| Combo | Hold J | Hold Strike |
| Techniques | Q, E, R, F or 1–4 | Four skill buttons |
| Dodge | Space | Dodge |
| Pause | Escape or P | Pause icon |

Move out of red warning areas. Melee replenishes focus. A green well restores health when you are hurt, and the gold chest refreshes focus and skill cooldowns. Each can help once per shore. Settings also offer reduced motion and automatic melee. Sound starts off.

## What carries over

- The service keeps the existing wallet, collection order, mastery, Beli, lucky draws and daily hunt slots. Skills unlock at 0, 30, 90 and 180 mastery. The preview wallet is private to its admin and build.
- On a solo victory the server checks the submitted inputs against the original encounter before issuing the question. A student has to answer to receive the drop and advance. The strongest unlocked technique from the shore becomes the finishing move. As in Classic, a correct answer deals triple damage and an incorrect answer deals a quarter. Damage earns mastery. A correct answer offers three relics and a wrong answer offers two. There is no relic on the final shore.
- After five shores a new voyage requires ten extra CER answers or the Singapore midnight reset. Relics expire with the voyage. Classroom control still takes priority over solo play.
- A class raid needs a live attack earned from the lesson. A submitted CER answer spends one attack, using the same technique and damage multiplier as Classic, capped by the remaining boss health. The private raid spends only test attacks.
- Both editions share the original /student/ question dialog, option layout, feedback, selection and marking. The [CER system](https://polymathlc.github.io/cer/) supplies the Science bank under `users/{teacherUid}/questions` and the eligible built-in Science training questions from `app.js`. Eligible students receive released, level-appropriate CER Science multiple-choice questions, including diagrams and tables. The existing CER training deck covers missing bank questions and users without bank access. Keys stay on the server until marking.

## Publish or restore

Only the verified class owner can change the student game. On the preview home screen choose **Publish to students**, read the confirmation, then choose **Yes, publish to students**. This affects both student entry points. Reopen a student session or let its access check refresh. The latest state is enforced by the server on every action.

To reverse that decision use **Restore Classic** and confirm. Existing Beli, fruit and mastery stay in place. An unfinished encounter cannot issue a reward after rollback. Stale release confirmations are rejected. If a request is interrupted, reopen the preview and verify the current label before trying again.

## Maintenance

The classroom and Function source live in `polymathlc/anskey`. The dashboard mirror is in `polymathlc/cer/student`. Deploy the Function and classroom first, then the dashboard. The CER website workflow mirrors the latter to the main site.

- `functions/tidefall.js` checks actor, build, daily progress, classroom state and release. The private release document is `poly-release-tidefall-1`, with a separate record for every revision. A missing record, unknown build or invalid published state defaults to Classic. Never seed a published document in deployment.
- `functions/tide-engine.mjs` and `tidefall/engine.mjs` must match byte for byte. They run the same fixed-step simulation at 30 Hz. A run lasts at most 115 simulated seconds. A new protocol release requires a new build ID across both clients and the server, fresh cache versions and a new owner decision.
- `tidefall/champions.mjs`, `enemies.mjs`, `forge.mjs` and `shores.mjs` create the models, rigs, materials and scenery. `stage.mjs`, `effects.mjs` and `audio.mjs` animate and score the encounter. Art is local in `tidefall/art`. The Three.js MIT notice and three font licences ship beside the files.
- Rebuild the renderer with `node tools/build-tide-renderer.mjs /path/to/modules-project` using three 0.186.0 and esbuild 0.27.3 installed in that project. With Playwright and WebGL 2 available, `node tools/build-tide-roster.mjs` generates the roster atlas from the meshes. Neither step is required to serve the game.

Run with Node 22 and the same Playwright version as the app checks. The browser checks use an isolated origin, fake accounts and in-memory release state.

```sh
npm --prefix functions ci --ignore-scripts --no-audit --no-fund
npm --prefix functions test
node --test tools/tidefall-tests.mjs
export PW=/path/to/node_modules/playwright/index.mjs
node tools/poly-cer-browser-check.mjs
TIDE_GRAPHICS=auto node tools/tidefall-browser-check.mjs
# Optional comparison with the prior student build's poly-game.js and poly-game.css
POLY_REFERENCE=/path/to/previous/student node tools/tidefall-cer-check.mjs
cmp functions/tide-engine.mjs tidefall/engine.mjs
cmp poly-game.js ../cer/student/poly-game.js
diff -qr tidefall ../cer/student/tidefall
```
