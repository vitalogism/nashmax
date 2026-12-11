# NashMax design system

**World: arcade night.** Retro cabinet colour (deep purple, periwinkle, hot pink, cyan, coin
yellow, tape-deck orange) carries futuristic dot-matrix readouts and a moving dune field made of
dots. Sources: the founder's mood board (Nothing OS widgets, Teenage Engineering tape decks, an
arcade cabinet, hatched "PLAY" lettering, a glowing power button, a matte desk setup).

## Colour roles

| Token | Value | Role |
|---|---|---|
| `--black` | `#140c2e` | Night ground |
| `--shell` / `-2` / `-3` | `#1b1240` / `#24194f` / `#2e2262` | Raised dark surfaces |
| `--ink` / `-2` / `-3` | `#fff4f9` / `#dcd3ff` / `#b6abe8` | Text on dark, in falling emphasis |
| `--paper` | `#78a6e6` | Periwinkle: the ground of widget-wall sections |
| `--paper-ink` / `-2` | `#1d1446` / `#2a2163` | Text on periwinkle; also the dark tile |
| `--white` | `#f5f2ff` | Light tiles |
| `--ember` | `#ff3d8b` | Hot pink. **Acts**: buttons, the hatched PLAY, focus, top-4 dots |
| `--cyan` | `#4fe3f0` | **Reads**: headline emphasis, the average-placement number |
| `--yellow` | `#ffd23f` | **Lit**: the logo's equilibrium dot, 1st place, "finished" |
| `--orange` | `#ff7a2f` | Tape-deck tile only |

Light and dark: the site is dark by scene (a stream open at night), with periwinkle sections for
rhythm. There is no light-mode switch.

## Type

- **Doto** (dot matrix, `ROND 100` for round dots) for headlines and numbers, always uppercase, never
  below about 28px. Its full stop is a cross: numbers and headings use `<span class="pt">` for a
  round dot, wrapped with the word in `.nw` so it never breaks onto its own line.
- **Geist** for UI and body text; **Geist 900** under the hatched lettering.
- **Geist Mono** for small uppercase labels (`.lbl`) and commands.
- One headline per section. No subtitle under a headline, no eyebrow label above it, no decorative
  pills or badges.

## Signature pieces

- **Dune field** (`assets/dune.js`): layered dotted ridges, far to near, each hiding the ones
  behind it; the terrain rises over 1st place. Presets: `Dune.arcade` (pink far, violet, cyan near)
  and `Dune.backlit` (pink horizon glow).
- **Hatched lettering** (`assets/hatch.js`): a word drawn as diagonal pen strokes that are re-inked
  about ten times a second. The real text stays in the DOM.
- **LED board** (`assets/led.js`): a 4 × 7 hex board on a dot-matrix display. Units are lit
  clusters, and stars are bright dots. No game art.
- **Overlay readout** (`assets/overlay.js`, `.nmo`): the same object on the home page, the watch
  page, the OBS source and the streamer preview.
- **Widget tiles** (`.tile--k/w/r/y/c/o`, `.tile--round`): rounded squares and circles in the
  role colours, from the Nothing widget sheet and the tape-deck grid.
- **Positioning solver** (`solvers/`, built from `tft-fight-lab` with `--mode nashmax`; its
  `src/styles/nashmax.css`): a tool page, so colour carries two teams. Cyan is your board and pink
  the opponent (player one and two); coin yellow is the winning play (its button, its arrows,
  3-star units); mint is win rate gained; orange flags a doubtful read. Win odds are Doto readouts
  over a meter of lit dots. Units keep their champion portraits inside the team-coloured ring,
  and stars are bright dots; a unit without a portrait becomes a disc of cost-coloured dots with a
  monogram.
- **Daily 5** (`daily/`, `assets/daily.css`, `daily.js`, `daily-spots.js`): a game page in the same
  world. A dotted-stroke 4 × 7 hex board carries champion portraits in cost rings (the solver's
  cost colours), Doto HUD readouts, and the dune field behind it gliding to each spot's odds
  (`Dune.field(...).set({ probs })`). Each call reveals σ* as dot-matrix bars and a 1st–8th
  column readout. Verdict colours: coin yellow optimal (σ*'s top line), cyan a playable mixed
  line, orange an inaccuracy, hot pink a blunder; the same four light the five rail pips and the
  receipt orbs. σ stays lower case inside upper-case labels (`.sig`).

- **Account** (`account/`, `assets/account.css`, `account.js`, `auth.js`): an Operate page in the
  same world. Signed out, one Doto headline (`SIGN IN`, cyan emphasis) sits over a backlit dune
  field, beside one night panel holding provider keys, email forms and codes; Geist everywhere a
  visitor types. Signed in, the display name is the Doto headline over a tone avatar (initials on
  cyan, yellow, pink, orange or periwinkle, chosen from the account id), then flat sections:
  profile, connected accounts, password, sessions; the yellow tile holds the plan. A yellow tint asks
  to confirm the email; a cyan tint shows dev or preview codes, always labelled. The Mac hand-off is
  one centred card: app icon, a five-dot wire that lights in sequence, the account, then the pairing
  code in coin yellow. The header's account control is a pill: white **Sign in**, or the avatar and
  name on a night chip.

- **Tutor** (`tutor/`, also `/channel/<login>[/games/<id>]`; `assets/tutor.css`, `tutor.js`, `tutor-samples.js`,
  `set19-catalog.js`, `set19-board.js`): the post-game recap, a Read page driven by one round cursor. A rail of cartridge
  "tapes" (a placement disc in Doto, channel, game and age; the current one ringed in hot pink; a dotted tape for a game
  still on stream) sits under a channel picker and a Live feed / Samples switch; one short note appears only when it says
  something the switch doesn't (samples and why, or an orange "Custom feed"). The result is the Doto headline: channel,
  then "finished 2nd" with the placement lit by role (1st coin yellow, 2nd-4th hot pink, 5th-8th ink, Unconfirmed
  tape-deck orange; "left near" for an HP estimate), one quiet mono line for how it was read (cyan or orange dot) and the
  Riot check (hollow dot pending, yellow verified), and six Doto readouts three to a row (stage, level, HP, minutes,
  rounds read, shop-luck percentile in mint or soft pink). No confidence card above the chart: the details live in "How
  this was read". Then the tape: the chart on the left (three synchronised panels on one x axis, never two y scales: the
  cyan average-placement line over a field of cyan dots, a pink dashed 4.5 lobby average; Top 4 pink and 1st yellow on
  0-100; HP as dot columns with level-ups), and beside it the **round panel, the only board on the page**: stage, Doto
  AVP and odds, HP / level / gold, that round's dotted hex board with traits and items, Copy Team Planner and one quiet
  pink-outlined solver link. At the last round it shows the final board; earlier rounds show their own board with a
  cyan "Back to the final board". Hover previews a round in a tooltip; click, tap or the arrow keys select it. Turning
  points are buttons (mint or soft-pink Doto deltas, labelled by the size of the swing, with what changed) that select
  their round; they carry no links. Shop luck is a dotted cold-to-hot scale with the composite σ marker, seen vs expected
  4/5-costs and held-unit hits, and the sample size; a quiet dotted note when too few shops were read. Boards, Team
  Planner and solver links appear only for local samples or when the feed sets `solver_unlocked: true`; otherwise an
  orange-dotted note says when they open. "How this was read" closes on periwinkle. Samples carry a yellow Sample dot.
- **Terms and Privacy** (`terms/`, `privacy/`, `assets/legal.css`): Read pages. One Doto headline, four night
  tiles of commitments, then numbered Geist clauses at about 70ch beside a contents rail.

## Rules

- Sample numbers are always labelled as sample or preview; live odds appear only from the model.
- Odds during a game, never moves.
- Motion: dunes drift, the hatch re-inks, the address swaps `twitch.tv` for `nashmax.com`, and the
  logo's dot pulses. With reduced motion on, each holds still.
