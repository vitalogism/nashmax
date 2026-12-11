---
version: 1
slug: "docs-tutor-index-html"
primary_target: "docs/tutor/index.html"
related_targets: ["docs/terms/index.html","docs/privacy/index.html"]
---

# Surface: tutor (docs/tutor/index.html)

Mode: Read (with Operate controls). Visitor: a TFT player or stream viewer who just watched a game end,
often on a phone with Twitch open, or a streamer between games. Question: how did that game go, and
where did it turn? Action: inspect any round (its board, traits and items in the one round panel), copy the Team Planner code, open the
inspected board in the solver once it is unlocked, switch to another of the channel's games, copy the link.
Also governs /channel/<login>[/games/<id>] (rewrites), docs/terms/ and docs/privacy/ (Read).
Constraints: post-game only; odds, never advice; no augment data of any kind; passive Twitch CV is the
only source; placement stays Unconfirmed unless the stream showed it; Riot match check is pending.

## Direction contract

THESIS: A finished game is a tape you scrub. The whole page hangs off one synchronized round cursor
(chart, inspector, board) instead of a stats dashboard of cards; it refuses the op.gg match-history
table and the KPI tile row.
OWN-WORLD: arcade night. Doto readouts with round dots, placement lit by role (1st coin yellow, 2nd-4th
hot pink, 5th-8th ink, unconfirmed tape-deck orange), cyan average placement line over a dotted
grid, dotted-stroke hex boards with portraits in cost rings, Geist Mono chrome, cartridge game tabs.
STORY: Visitors see who finished where and how sure the read is, scrub the AVP curve round by round,
see the two or three swings that decided it, open those boards in the solver, then share or switch.
FIRST VIEWPORT: Header; a game rail (channel select, source switch, cartridge tabs); the result as the
one Doto headline (channel, placement) with the read's confidence beside it; the chart's top edge in
view at 1360x900. Phone: rail, headline, facts, chart start.
FORM: Scrub-tape recap, first of five self-derived structures (scrub-tape, timeline-story, scoreboard,
board-first, ledger). seed: none (pinned) "You own the design... grounded in the existing NashMax Arcade Night brand system"
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
