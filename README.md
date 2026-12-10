# NashMax

Play like a pro. NashMax reads a strategy game live and shows the placement odds on the stream:
Teamfight Tactics first.

The site is static HTML, CSS and JavaScript in [`docs/`](docs/), served by GitHub Pages with no
build step.

## Pages

| Path | What it is |
|---|---|
| `/` | Home: the dune hero, the streamer setup, the staged self-play model section, the tutor review, and the odds-versus-lessons rule |
| `/<channel>` | Watch any Twitch channel with the NashMax overlay on top. Swap `twitch.tv` for the NashMax address. `404.html` routes these to the watch page |
| `/watch/?c=<channel>` | The same watch page, addressed directly |
| `/streamers/` | Sign in with Twitch, mod the bot, add the OBS overlay |
| `/solvers/` | The positioning solver: simulate a Teamfight Tactics fight in the browser with the Rust combat engine (WebAssembly), then search the repositions, item swaps and upgrades that would have won it. Build output; see below |
| `/overlay/?c=<channel>` | Transparent OBS browser source (240 × 280). It stays blank until the model sends a live reading; `&demo=1` plays sample odds |
| `/explorations/` | The design studies behind the site |

## Switching on the live parts

Three values in [`docs/assets/config.js`](docs/assets/config.js) connect the site to the rest of NashMax:

- `twitchClientId`: the Client ID of a Twitch application
  (<https://dev.twitch.tv/console/apps>) with `<site>/streamers/` added as an OAuth redirect URL.
  Until it is set, "Sign in with Twitch" explains that sign-in is off and points to the manual setup.
- `apiBase`: the address of the NashMax bot server (`twitch_bot`). The watch page and the OBS
  overlay read `<apiBase>/ws/overlay/<channel>` (the bot's `Keyframe` message), with
  `/api/overlay/<channel>` as a polling fallback. The streamers page's "Add NashMax" button posts
  to `<apiBase>/api/channels/<channel>/join` with the streamer's Twitch token; the bot server
  needs that endpoint. Until `apiBase` is set, the watch page plays sample odds and labels them
  as a preview.
- `modelGames`: the verified self-play games count (for example `"4M+"`) shown in the home page's
  `#model` section right after "Add NashMax to your channel". While empty, the section stays hidden
  on the live site; append `?model=1` on the home page to preview it locally.

Riot's rules bind what the overlay shows: placement odds only, never what to play, and board
links stay locked for three rounds.

## Updating the solver

`docs/solvers/` is built, not hand-written. Its source is the `tft-fight-lab` repo, whose
`nashmax` mode swaps in this site's header, palette and type and adds Riot's fan-content notice. From a
`tft-fight-lab` checkout next to this one:

```bash
npm ci
npm run build:nashmax   # writes ../nashmax-site/docs/solvers (or $NASHMAX_OUT)
```

Rebuild and commit after each engine or schema update there.

## Preview locally

```bash
cd docs && python3 -m http.server 8765
# open http://localhost:8765/, http://localhost:8765/watch/?c=<channel> and http://localhost:8765/solvers/
```

## Design

[`DESIGN.md`](DESIGN.md) records the visual system; [`PRODUCT.md`](PRODUCT.md) records product
facts and constraints.
