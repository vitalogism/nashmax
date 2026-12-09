# Product

<!-- impeccable:product-schema 1 -->

Facts marked *(inferred)* were derived from the founder's brief and the working code rather than
confirmed in an interview. The brief asked for an unattended build with no questions.

## Platform

web

## Stack

delegated: static HTML, CSS and JavaScript with no build step, so the site deploys to GitHub
Pages as-is and any page can be opened from disk.

## Users

- **Strategy-game players** who want to play at a professional level. The first of them are
  Teamfight Tactics players, usually with a stream open beside the game.
- **Stream viewers** who want to know how good the board on screen really is.
- **Streamers** who want a chat bot and an on-stream overlay that answers "how is this going?"

## Product Purpose

NashMax is a brand for playing strategy games like a pro. Its first product is a Teamfight
Tactics analyzer and tutor. The headline is "Play like a pro" (confirmed 2026-12-09).

Four things exist or are being built:

1. **Watch**: swap `twitch.tv/<channel>` for `nashmax.com/<channel>` and watch the same stream with
   the NashMax overlay on top, the model running behind it.
2. **Overlay and chat bot for streamers**: sign in with Twitch, add NashMax to the channel.
   Viewers type `!avp` and get the current spot's projected placement.
3. **Tutor**: after the game, a review of the decisions that moved the result.
4. **Solvers** (`/solvers/`): the positioning solver simulates a fight between two boards with the
   Rust combat engine in the browser and searches the repositions, item swaps and upgrades that
   would have won it. Boards come from pro VOD fights, a screenshot or by hand; it reads no live
   game.

## Positioning

The model learns by playing itself, then reads a live board from the stream and returns the full
placement distribution. During a game it reports how good the spot is and never what to do; the
live evaluator carries only the value half of the model, so there is no advice to leak.

TFT is the first game, not the product. The site speaks about strategy games.

## Operating Context

- The overlay sits on top of a live video frame, in Twitch or in the NashMax watch page.
- Chat replies look like `[4-2] AVP: 3.12 | Top 4: 68% | 1st: 19%`.
- Terms the audience already uses: AVP (average placement, lower is better), Top 4, 1st, stage
  and round (`4-2`), lobby of eight.

## Capabilities and Constraints

- Live numbers: AVP, Top 4 %, 1st %, the eight-way placement distribution, change since the
  last read.
- Chat commands: `!avp`, `!spot`, `!nash` for everyone; `!nashmax status`,
  `!nashmax cooldown <sec>`, `!nashmax watch on|off` for the broadcaster and mods.
- **Riot's rules bind the product.** Nothing shown during a game may tell the player how to
  play. Odds are allowed; advice is not. Shared board links stay locked for three rounds or
  until the game ends.
- When the board cannot be read cleanly the product abstains rather than guesses.
- Undecided: pricing, launch date, which game follows TFT, the Twitch extension's review status.

## Brand Commitments

- Name: NashMax. Domain: nashmax.com. Logo: NASHMAX in dot-matrix capitals; the centre dot of the
  final X (two best responses crossing) is the one lit dot.
- One headline per section and no supporting line under it. If a headline needs a subtitle it
  is not good enough.
- No pills, badges or tags as decoration.
- The site must not look unfinished: no "coming soon" placeholders, no greyed-out games.
- No game art on the marketing pages or the overlay. The solver shows champion and item
  portraits under Riot's fan-content policy, with Riot's notice on the page (decided 2026-12-09).
  That policy also limits charging for content built on Riot's IP; check it before pricing.
- Look: the founder's mood board (retro hardware and arcade colour, futuristic dot-matrix type). Editorial light pages and dry monochrome were rejected.

## Evidence on Hand

- A working Twitch chat bot and OBS overlay, with their message contract.
- No public benchmarks, customers, testimonials or prices. Future work must not invent them.
- Every number shown on the marketing site is sample data and is labelled as such.

## Product Principles

1. Show the odds, never the move, while a game is live.
2. The lesson comes after the game.
3. Abstain before guessing.
4. Strategy games first, any one game second.
