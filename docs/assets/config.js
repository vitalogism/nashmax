/* Site settings. Everything here is public: nothing secret belongs in this file.

   twitchClientId  Client ID of the NashMax app in the Twitch developer console
                   (https://dev.twitch.tv/console/apps). Add this site's /streamers/ page as an
                   OAuth redirect URL there. While empty, "Sign in with Twitch" opens the manual
                   setup on the Streamers page instead.
   apiBase         Address of the NashMax bot server (the twitch_bot service), for example
                   "https://api.nashmax.com". The watch page reads live odds from
                   <apiBase>/ws/overlay/<channel>. While empty, the overlay plays labelled sample odds.
                   A visitor can also pass ?api=<address> on the watch page.
   botLogin        Twitch login of the bot account that streamers mod.
   displayHost     The address shown in "nashmax.com/<channel>". */
window.NASHMAX_CONFIG = {
  twitchClientId: "2m9lovxlqenw6tbklf6xctkenff23h",
  apiBase: "",
  botLogin: "nashmaxbot",
  displayHost: "nashmax.com",
};
