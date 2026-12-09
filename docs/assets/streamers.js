/* Streamers page: finish Twitch sign-in, then fill every step with the streamer's own channel. */
(function () {
  "use strict";
  var CFG = NM.CFG;
  var $ = function (s) { return document.querySelector(s); };
  var input = $("[data-channel]"), err = $("[data-channel-err]");
  var authErr = $("[data-auth-err]");

  // the preview shows the real overlay with one sample frame
  var pv = NMOverlay.mount($("[data-preview-nmo]"));
  pv.state("sample"); pv.render(NM_SAMPLE[1]);

  $("[data-signin-btn]").addEventListener("click", function () {
    if (!CFG.twitchClientId) {
      authErr.textContent = "Twitch sign-in isn’t switched on for this site yet. Steps 2 to 5 work without it.";
      authErr.hidden = false;
      input.focus();
      return;
    }
    NM.auth.start();
  });
  $("[data-signout]").addEventListener("click", function () { NM.auth.signOut(); showUser(null); });

  function showUser(u) {
    $("[data-auth-out]").hidden = !!u;
    $("[data-auth-in]").hidden = !u;
    $("[data-step-auth]").classList.toggle("is-done", !!u);
    if (u) {
      $("[data-who-img]").src = u.avatar;
      $("[data-who-name]").textContent = u.name;
      $("[data-who-login]").textContent = "twitch.tv/" + u.login;
      if (!input.value) input.value = u.login;
    }
    fill();
  }

  function fill() {
    var raw = input.value.trim();
    var ch = NM.parseChannel(raw);
    err.hidden = !raw || !!ch;
    var c = ch || "yourchannel";
    $("[data-mod-cmd]").textContent = "/mod " + (CFG.botLogin || "nashmaxbot");
    $("[data-obs-url]").textContent = NM.ROOT + "overlay/?c=" + c;
    $("[data-watch-label]").textContent = (CFG.displayHost || location.host) + "/" + c;
    $("[data-watch-link]").href = ch ? NM.watchUrl(ch) : NM.ROOT + "watch/";
    var join = $("[data-join]"), u = NM.auth.user();
    join.hidden = !(CFG.apiBase && u && ch);
    $("[data-join-ch]").textContent = "#" + c;
    if (ch) NM.put("local", "nm.channel", ch);
  }
  input.addEventListener("input", fill);
  input.value = NM.get("local", "nm.channel") || "";

  // join: asks the bot server to watch this channel, using the streamer's own Twitch token
  $("[data-join]").addEventListener("click", function () {
    var btn = this, ok = $("[data-join-ok]"), ch = NM.parseChannel(input.value);
    if (!ch) return;
    btn.disabled = true;
    fetch(CFG.apiBase.replace(/\/+$/, "") + "/api/channels/" + ch + "/join", { method: "POST", headers: { Authorization: "Bearer " + NM.auth.token() } })
      .then(function (r) {
        ok.hidden = false;
        if (r.ok) { ok.className = "step__ok"; ok.textContent = "NashMax joined #" + ch + ". Mod it, then try !avp."; }
        else { ok.className = "step__err"; ok.textContent = "NashMax couldn’t join #" + ch + " (" + r.status + "). Try again in a minute."; }
      })
      .catch(function () { ok.hidden = false; ok.className = "step__err"; ok.textContent = "Couldn’t reach NashMax. Check your connection and try again."; })
      .then(function () { btn.disabled = false; });
  });

  NM.auth.finish().then(function (u) { showUser(u || NM.auth.user()); }, function (e) {
    authErr.textContent = e.message === "denied" ? "Sign-in was cancelled on Twitch. Try again when you’re ready."
      : e.message === "state" ? "That sign-in link expired. Start again from this page."
      : "Twitch didn’t confirm the sign-in. Try again.";
    authErr.hidden = false;
    showUser(NM.auth.user());
  });

  if (location.hash === "#by-hand") setTimeout(function () { input.focus({ preventScroll: true }); }, 300);
})();
