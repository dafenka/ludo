# ludo kertas

Ludo yang dimainkan di atas selembar kertas gambar. Board, creatures, die, doodles and mascot are all drawn in code; every sound is synthesized with WebAudio.

Two views share one game: a **3D paper diorama** (three.js, default) where the board is a card on an endless sheet, pawns are paper cut-out standees with shadows, the die really tumbles and doodles pop up like a pop-up book; and the original **flat 2D sheet** (Canvas 2D). Switch under *pengaturan → Tampilan*; without WebGL the game falls back to 2D automatically.

On phones the 3D camera frames the board across the full width, cut-outs lean back toward you so they stay readable, the yard whose turn it is gets a pencil loop, pickable pawns hop, light haptics mark dice landings, captures and wins (Android), and render resolution drops automatically if a device struggles. *Gerakan: Sedikit* turns the extra motion and haptics off.

The 3D camera is directed like a film, tuned for comfort (no shake, no head-bob, no sideways sway, gentle partial zooms, eased glides; bots stay wide): it leans toward your yard when you are to roll, closes in on the tumbling die, pulls back to the whole board whenever you must choose, follows walking pawns low and close (nodding with each landing), slows time for a capture and follows the victim home, pushes in on finishes and circles the board on a win. Bot turns get the same treatment, so they are fun to watch.

Every moment has its own reaction: pawns leave creature footprints; captures stamp *KENA!* with a shockwave and paper scraps, the victim flies home and lands with a plop, dizzy then sulking (*PULANG!*) while its yard-mates look sad; leaving the yard springs out with a *boing*; the home column chimes; finishing sets off a paper firework (*SAMPAI!*); sixes stamp *ENAM!*; a third six smokes (*HANGUS!*); bots show a thought bubble; wins end in fireworks. When only one move is possible, it plays by itself after a short beat (*Jalan otomatis*, on by default). No audio files, no backend, and no requests to other sites: the lettering (Gaegu, SIL Open Font License, see `public/fonts/OFL-Gaegu.txt`) is served by the game itself. After one visit the game also opens without a connection, and it can be installed to the home screen. *Cara main*, on the start and pause sheets, explains the rules.

## Run

```bash
npm install
npm run dev      # local dev server
npm test         # Vitest rules suite (incl. 60 full four-bot games)
npm run build    # type-check + static build into dist/
```

`dist/` works from any static host or folder (relative base). Requires Node 20.19+ (see `.node-version`).

## Deploy to Cloudflare Pages (ludo.dafenka.com)

This zip already contains a fresh build in `dist/` (plain static files, no server needed).

**A. Direct upload (no Git)**
1. Cloudflare dashboard, *Workers & Pages*: create a Pages project with *Upload assets*, name it e.g. `ludo-kertas`.
2. Upload the `dist` folder and deploy.
   From a terminal instead: `npx wrangler pages deploy dist --project-name ludo-kertas`.

**B. From Git**
1. Push this folder to GitHub/GitLab and create a Pages project from the repo.
2. Build command `npm run build`, output directory `dist` (Node 22 is picked up from `.node-version`).

Afterwards open `https://ludo.dafenka.com/_headers`. If it shows the rules as text, Cloudflare has not read them and nothing is cached the way it should be: deploy again with one of the ways above. If it shows the 404 page, they are active.

**Custom domain:** in the Pages project open *Custom domains*, add `ludo.dafenka.com`.
If `dafenka.com` uses Cloudflare DNS the record is created for you; otherwise add a `CNAME` record `ludo` → `<project>.pages.dev` at your DNS provider.

**Share image:** `index.html` points `og:image` at `/og.jpg`. Binary files (share image, icons, fonts) are stored base64-encoded in `assets-src/` (so they survive text-only source hosts), and the first build step (`scripts/restore-assets.mjs`) decodes them into `public/`. To replace the share image, screenshot the start screen at 1200×630 and re-encode: `base64 -w 76 og.jpg > assets-src/og.jpg.b64`.

**Offline copy:** the last build step (`scripts/sw.mjs`) writes `dist/sw.js` with the list of files to keep and a cache name made from their contents, so every build that changes something replaces the old copy by itself.

To rebuild after changes: `npm install` once, then `npm run build`.

## Structure

- `src/game/` pure TypeScript core: `types.ts`, `board.ts` (exact geometry), `rules.ts` (`createGame`, `rollDice`/`applyRoll`, `legalMoves`, `applyMove` → `{ state, events }`), `ai.ts`, `rng.ts`. No DOM, so an online mode can sync actions later (`applyRoll` accepts a value decided elsewhere).
- `src/render/` 2D renderer and the shared visual model (pawn positions, die, moods, effects) plus `animator.ts`, which plays the core's events one after another for both views.
- `src/render3d/` 3D view: `world.ts` (paper ground, board card, pop-up doodles, lighthouse beam, paper plane), `renderer3d.ts` (standee pawns, tumbling die, decals, camera choreography, eraser wipe), `textures.ts` (every texture drawn on canvas with the same pencil code).
- `src/ui/` DOM screens: start, HUD, speech bubble, settings, pause, rules, win; `spoken.ts` words the choices for screen readers.
- `src/session.ts` turn flow; `src/app.ts` wiring, input, frame loop; `src/audio.ts`; `src/storage.ts`.
- `tests/rules.test.ts` rules and geometry tests; `tests/spoken.test.ts` the spoken choices.

## Rule decisions

- A square with two or more pawns of one player cannot be captured, but it does not block: others may pass it or land beside it (commented in `rules.ts`).
- A 6 earns another roll even when no pawn can move; the third six in a row is forfeited.
- The game ends when the first player brings all four pawns home.

## Modes

- **Lawan bot**: you plus 1–3 bots.
- **2 / 3 / 4 pemain**: friends take turns on one device. In 3D the camera swings to whoever's turn it is and a big *Giliran …!* card says when to pass the phone.
- Seats can still be fine-tuned per creature (Bot / Manusia / Kosong).
- Online play on separate devices is not included: it needs a small server. On Cloudflare the natural fit is a Worker + Durable Object per room running the same `src/game` core; the action/event design is ready for it.

## Controls

Tap the die or press LEMPAR DADU (Space/Enter). Tap a circled pawn (keys 1–4). Esc pauses. Arrow keys move inside a group of choices. Every throw and every choice of pawns is also announced as text for screen readers. Tap during the intro to skip it.
