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
   botLogin        Twitch login of the bot account that streamers mod.
   displayHost     The address shown in "nashmax.com/<channel>".
   modelGames      Verified self-play games count for the home page's self-play section (for
                   example "4M+"). Leave empty until training completes; pass ?model=1 on the home
                   page to preview the staged section locally. */
window.NASHMAX_CONFIG = {
  twitchClientId: "cnx9e8dm11n5wtz0dvs862qng5h018",
  apiBase: "",
  feedBase: "https://feed.nashmax.com",
  botLogin: "nashmaxbot",
  displayHost: "nashmax.com",
  modelGames: "",
};
