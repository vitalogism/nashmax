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
| `/daily/` | Daily 5: five Set 19 calls a day (augment, slam or greed, tempo, rolldown, a pro VOD board), the equilibrium revealed after each, a shareable receipt and PNG card, seeded challenge links (`?seed=`), and practice runs. Sample odds until `dailyUrl` is set |
| `/tutor/` | Tutor: free end-of-game recaps read from public Twitch streams (`NASHMAX_CONFIG.feedBase`, or `?feed=`): the round-by-round AVP / Top 4 / 1st chart, turning points with positioning-solver links, the final board, and how the placement was read. Labelled Set 19 samples when the feed can't be reached or has no full games yet (`?src=sample`) |
| `/channel/<login>`, `/channel/<login>/games/<id>` | A channel's recaps and one game's permanent recap. `vercel.json` rewrites them to `/tutor/`; on GitHub Pages `404.html` forwards them to `/tutor/?c=&g=` |
| `/terms/`, `/privacy/` | Terms of service and privacy policy |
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
- `dailyUrl`: where the training run publishes each day's five policy spots (`{n}` is the daily
  number). The JSON is `{ "version": 1, "spots": [...] }` in the spot shape documented at the top of
  [`docs/assets/daily-spots.js`](docs/assets/daily-spots.js); a pack that fails validation is
  ignored. While empty, the Daily 5 plays its labelled Set 19 sample pool.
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

## Accounts

`/account/` is the NashMax account: sign in with email and password, an emailed 6-digit code or
link, or Google / Discord / Twitch / Apple; create an account; forgot and reset password; confirm the
email; then manage the profile (display name, Riot ID and region), connected accounts, password,
every signed-in session (web browsers and NashMax Capture for Mac, each revocable), the plan, and
account deletion. `assets/auth.js` (loaded by `site.js` on every page) keeps the session, refreshes
tokens, follows sign-in and sign-out across tabs, and mounts **Sign in** or the signed-in avatar into
the header's `[data-account-slot]`.

The API is [`server/auth_server.py`](server/auth_server.py): Python 3 standard library only
(`http.server`, `sqlite3`, scrypt password hashes, HS256 access tokens checked against a live
session row, rotating refresh tokens with reuse detection, per-IP and per-account rate limits).

```bash
python3 server/auth_server.py                 # dev mode, http://127.0.0.1:8788, db in server/data/
python3 server/test_auth_server.py            # end-to-end test on a throwaway db in /tmp
```

- **Dev mode** (default) sends no email: each code lands in the response (shown on the page as a
  labelled dev code) and in `GET /api/auth/dev/outbox`. Providers without credentials open a local,
  clearly labelled sandbox consent page, so every button works end to end.
- **Production** (`NASHMAX_AUTH_MODE=production`) needs `NASHMAX_AUTH_SECRET` and
  `NASHMAX_SMTP_HOST` (plus `_PORT`, `_USER`, `_PASSWORD`, `_FROM`), turns the outbox and sandbox
  off, and enables each provider whose `NASHMAX_<GOOGLE|DISCORD|TWITCH|APPLE>_CLIENT_ID` and
  `_CLIENT_SECRET` are set (Twitch reuses `twitchClientId`; Apple's secret is the ES256 client-secret
  JWT). Register `<NASHMAX_AUTH_PUBLIC_URL>/api/auth/oauth/<provider>/callback` with each provider,
  set `NASHMAX_SITE_URL`, and put the server's address in `authBase` in `config.js`.
- **Mac app hand-off**: NashMax Capture opens
  `/account/?app=mac&state=…&code_challenge=…&code_challenge_method=S256`. The signed-in visitor
  approves; `POST /api/auth/desktop/authorize` mints a single-use code that lives 120 seconds; the
  page opens `nashmax://auth/callback?code=…&state=…` and also shows the code to paste by hand. The
  app trades code and verifier at `POST /api/auth/desktop/token`.
- Without a reachable server (GitHub Pages before `authBase` is set) the page runs in a labelled
  preview mode that keeps accounts in that browser only.

## Preview locally

```bash
cd docs && python3 -m http.server 8765
python3 server/auth_server.py               # in another shell: accounts on http://127.0.0.1:8788
# open http://localhost:8765/, http://localhost:8765/watch/?c=<channel> and http://localhost:8765/solvers/
```

## Design

[`DESIGN.md`](DESIGN.md) records the visual system; [`PRODUCT.md`](PRODUCT.md) records product
facts and constraints.
