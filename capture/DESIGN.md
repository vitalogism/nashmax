# NashMax Capture design

**World: arcade night, set as an app.** Palette and fonts come from nashmax-site (its `DESIGN.md`), but the
site's poster voice (dot-matrix everything, glows, dotted fills, caps-mono labels) stays on the site. The
deck is a tool used beside a game at night, so it reads like a calm Mac utility: flat surfaces, hairlines,
one sans, and colour only where it means something. Dark by scene; there is no light mode.

## What stays NashMax, what doesn't

| Kept (brand in precise places) | Dropped (2026-12-10, founder: "good for a website, not clean enough for an app") |
|---|---|
| Night violet ground and surfaces | Text and box glows on numbers, keys, units, LEDs |
| Dot wordmark, and the lit dot breathing while recording | Doto on HUD, odds %, plan AVP and every small readout |
| Doto for exactly two numbers: live AVP and the finish | Dotted hex strokes, dot-pattern bench slots |
| Pink primary key and REC dot; the site's light-blue cyan for reads and selection | Dot-matrix distribution and AVP-by-round charts |
| Cost-coloured unit rings, Set 19 portraits | ALL-CAPS mono labels; card-in-card HUD and shop tiles |

## Colour roles

| Token | Value | Role |
|---|---|---|
| `--black` | `#140c2e` | Window ground; also the native `NSWindow` background and title bar |
| `--shell` / `-2` / `-3` | `#1a1239` / `#221849` / `#2c215c` | Surfaces / controls / hover and selected |
| `--well` | `#110a28` | Recessed: board, bench slots, test-frame preview |
| `--hair` / `-2` | violet at 10% / 18% | Every border and divider (1px, inset) |
| `--ink` → `--ink-4` | `#f6f1ff` `#d2c9f2` `#a79dd6` `#8a80bd` | Values / body / labels / quiet meta (all ≥4.5:1 on `--shell`) |
| `--ink-off` | `#4d4386` | Disabled keys, empty values, idle stage dots |
| `--ember` | `#ff4f93` | Acts and records only: the Simulate key, REC dot, finish column, turning points |
| `--cyan` | `#4fe3f0` | The site's light blue (2026-12-10, founder: "a bit more color … the light blue accent from the website"). Reads: live AVP, Top 4 %, top-4 bars, AVP line, live pipeline latencies and stage dots, feed / augment / turning-point stage tags, the sample tag. Where you are: selected view and speed segments (cyan wash + line), key hover icon, links, field focus and the focus ring. The board's hex outlines carry a faint cyan tint |
| `--cyan-wash` / `-line` | cyan at 12% / 38% | Selected segment fill / its 1px inset line, idle live stage dots, link underline |
| `--yellow` | `#f5cd4a` | Lit: wordmark dot, done state, augment rounds and markers, locked encounter |
| `--good` / `--bad` | `#7fe6bb` / `#ff8aa8` | TFT window found; deltas; low HP and loss streaks |
| `--c1…c5` | Daily 5 cost colours | Unit rings on board, bench and final board |

## Type

Geist for everything a player reads, at a tight 11.5 / 12 / 13 / 13.5 / 18–22 scale, sentence case,
tabular numerals throughout. Geist Mono only for measured values (latencies, stage tags, timestamps,
deltas). Doto `ROND 100` with `.pt` round decimals for the live AVP (64px, 48 compact) and the finish
(64px). Fonts are bundled from nashmax-site.

## Shape and depth

Surfaces 14px radius, controls 9px, all flat with a 1px inset hairline; no drop shadows, no glows.
Dividers instead of nested tiles (HUD, pipeline, shop). Hover lifts a control one surface step.

## Pieces

- **Status strip** (52px, also the native title bar via an empty unified toolbar): wordmark, REC state in
  sentence case, a hairline `Dummy capture · Set 19 sample` tag, Capture / Review switch, compact key.
  Compact splits it into two rows. It drags the window (`dragWindow` bridge).
- **Target card**: TFT window status with scan and test-frame keys; the pink Simulate key with pause,
  speed (1× / 4×), step and reset. While recording the key goes neutral and reads `Recording 4-2`.
- **Board panel**: a five-up HUD split by hairlines, then the 4 × 7 hex board in a recessed well (solid
  faint hex outlines), units keyed by champion so moves glide and star-ups ring yellow once. Bench and
  item rack below, encounter and augment picks as a hex-icon line.
- **Pipeline**: one strip, five stages split by hairlines; each stage has a status dot that flashes cyan
  when it fires, a mono latency and a one-line note. Compact stacks them as rows.
- **Odds card**: live AVP in Doto, delta, Top 4 / 1st in Geist, eight plain bars (1st–8th; top 4 cyan),
  and the rule `Passive capture. No move advice while live; lessons after the game.`
- **Feed**: stage tag, event, clock; augment and encounter stages in yellow.
- **Receipt**: finish in Doto (pink inside the top 4, yellow for 1st) against the plan's AVP, the plan's
  distribution as bars with the finish bar pink, and an AVP-by-round line chart (1–8 axis, dashed top-4
  cut, hollow yellow augment markers, pink turning points, with a key).

- **Account**: one control at the right of the strip (beside the size key): `Sign in` as a plain
  control, a cyan dot and `Finish in browser` while a hand-off waits, or the tone avatar and name once
  signed in (avatar only in compact, where it moves to the second strip row). It opens the **account
  sheet**, the deck's one floating layer and the one surface with a shadow, hung 6px under the
  strip: the pink `Continue in browser` key first (every provider lives on the web page), then email
  sign-in / create account / forgot password as plain fields on the recessed well. Waiting shows the
  paste-a-code field. Signed in, it is a fact list (email state, Riot ID, plan, connected accounts,
  sync, server) with `Manage account` and `Sign out`. The menu bar menu mirrors it: `Signed in as …`,
  `Sign In…` / `Manage Account…`, `Sign Out`.

## Rules

- Every number is labelled sample. The deck never shows a move while a game is live; turning points and
  passed-up augments appear only in Review.
- Motion conveys state only, 150–400 ms ease-out: unit fade-in and glide, star-up ring, stage dot flash,
  feed row fade, view cross-fade. The logo dot and REC dot breathe on a 2.4 s cycle while recording, in
  the page and in the menu bar. Reduced motion holds everything still.

## Raster provenance

- `assets/nashmax-app-icon-1024.png` / `-512.png` and `AppIcon.icns`: drawn by `tools/make_icon.swift`
  (the X monogram on a 5 × 7 dot matrix, arcade night colours).
- `ui/icons/champs/*.webp`, `ui/icons/items/*.webp`: copied unchanged from
  `nashmax-site/docs/solvers/icons/` (Riot Games Set 19 portraits, shown under Riot's fan-content
  policy; notice on the Review screen).
- `.impeccable/review/app-*.png`: WKWebView snapshots from `./build.sh --verify`.
  `window-*.png`: `screencapture -l` of the running app window, traffic lights included.
