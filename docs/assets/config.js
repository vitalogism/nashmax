/* Site settings. Everything here is public: nothing secret belongs in this file.

   twitchClientId  Client ID of the NashMax app in the Twitch developer console
                   (https://dev.twitch.tv/console/apps). Add this site's /streamers/ page as an
                   OAuth redirect URL there. While empty, "Sign in with Twitch" opens the manual
                   setup on the Streamers page instead.
   apiBase         Address of the NashMax bot server (the twitch_bot service), for example
                   "https://api.nashmax.com". The watch page reads live odds from
                   <apiBase>/ws/overlay/<channel>. While empty, the overlay plays labelled sample odds.
                   A visitor can also pass ?api=<address> on the watch page.
   feedBase        Address of the NashMax fight feed on the harvest server, for example
                   "https://feed.nashmax.com". The Solvers page loads the newest pro fights from
                   <feedBase>/api/fights and adds new ones live from <feedBase>/api/fights/stream.
                   While empty, it shows the published docs/solvers/data/pro_presets.json.
   authBase        Address of the NashMax account server (server/auth_server.py), for example
                   "https://auth.nashmax.com". Sign-in, the Account page and the Mac app hand-off all
                   talk to <authBase>/api/auth/... While empty, pages opened from localhost, 127.0.0.1,
                   a Tailscale address or disk look for a local server on port 8788; anywhere else the
                   Account page runs in a labelled preview mode that keeps accounts in this browser only.
                   A visitor can also pass ?authBase=<address> (kept for the tab) to point at another server.
   botLogin        Twitch login of the bot account that streamers mod.
   displayHost     The address shown in "nashmax.com/<channel>".
   dailyUrl        Address of the Daily 5 policy spots published by the training run, for example
                   "https://feed.nashmax.com/api/daily/{n}.json" ({n} is the daily number). The JSON is
                   { "version": 1, "spots": [five spots, arcs 1-5] } in the shape documented in
                   assets/daily-spots.js; a pack that fails validation is ignored. While empty, the Daily 5
                   plays the labelled Set 19 sample pool.
   modelGames      Verified self-play games count for the home page's self-play section (for
                   example "4M+"). Leave empty until training completes; pass ?model=1 on the home
                   page to preview the staged section locally.
   downloads       Where "Download for Mac" and "Download for Windows" point, on the home page and the
                   Account page (every link marked data-dl="mac" or data-dl="windows"). Either the GitHub
                   releases page, or a direct release asset so the click starts the download, for example
                   mac:     "https://github.com/vitalogism/nashmax/releases/latest/download/NashMax-Capture.dmg"
                   windows: "https://github.com/vitalogism/nashmax/releases/latest/download/NashMax-Capture-Setup.msi"
                            (or the NSIS "...-setup.exe"). /releases/latest/download/<file> always serves the
                   newest release's asset with that exact file name, so keep asset names stable between
                   releases. Only http(s) addresses are used; an empty or bad value keeps the releases page
                   that is written into the HTML, so the buttons work even before this file loads. */
window.NASHMAX_CONFIG = {
  twitchClientId: "cnx9e8dm11n5wtz0dvs862qng5h018",
  apiBase: "",
  authBase: "",
  feedBase: "https://feed.nashmax.com",
  botLogin: "nashmaxbot",
  displayHost: "nashmax.com",
  modelGames: "",
  dailyUrl: "",
  downloads: {
    mac: "https://github.com/vitalogism/nashmax/releases/latest",
    windows: "https://github.com/vitalogism/nashmax/releases/latest",
  },
};
