/* Twitch page: connect Twitch, then fill every step with the channel's own settings. */
(function () {
  "use strict";
  var CFG = NM.CFG;
  var auth = NM.twitchAuth || NM.auth;
  var $ = function (s) { return document.querySelector(s); };
  var input = $("[data-channel]"), err = $("[data-channel-err]");
  var authErr = $("[data-auth-err]");

  // the preview shows the real overlay with one sample frame
  var pvEl = $("[data-preview-nmo]");
  if (pvEl) {
    var pv = NMOverlay.mount(pvEl, { compact: true });
    pv.state("sample"); pv.render(NM_SAMPLE[1]);
  }

  var signinBtn = $("[data-signin-btn]");
  if (signinBtn) {
    signinBtn.addEventListener("click", function () {
      if (!CFG.twitchClientId || !auth) { input.focus(); input.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
      auth.start();
    });
  }
  var signoutBtn = $("[data-signout]");
  if (signoutBtn) {
    signoutBtn.addEventListener("click", function () { if (auth) auth.signOut(); showUser(null); });
  }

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
    var obsUrlEl = $("[data-obs-url]");
    if (obsUrlEl) obsUrlEl.textContent = NM.ROOT + "overlay/?c=" + c;
    var join = $("[data-join]"), u = auth ? auth.user() : null;
    join.hidden = !(CFG.apiBase && u && ch);
    $("[data-join-ch]").textContent = "#" + c;
    if (ch) NM.put("local", "nm.channel", ch);
  }
  input.addEventListener("input", fill);
  input.value = NM.get("local", "nm.channel") || "";

  // join: asks the bot server to watch this channel, using the broadcaster's own Twitch token
  $("[data-join]").addEventListener("click", function () {
    var btn = this, ok = $("[data-join-ok]"), ch = NM.parseChannel(input.value);
    if (!ch || !auth) return;
    btn.disabled = true;
    fetch(CFG.apiBase.replace(/\/+$/, "") + "/api/channels/" + ch + "/join", { method: "POST", headers: { Authorization: "Bearer " + auth.token() } })
      .then(function (r) {
        ok.hidden = false;
        if (r.ok) { ok.className = "step__ok"; ok.textContent = "NashMax joined #" + ch + ". Mod it, then try !avp."; }
        else { ok.className = "step__err"; ok.textContent = "NashMax couldn’t join #" + ch + " (" + r.status + "). Try again in a minute."; }
      })
      .catch(function () { ok.hidden = false; ok.className = "step__err"; ok.textContent = "Couldn’t reach NashMax. Check your connection and try again."; })
      .then(function () { btn.disabled = false; });
  });

  if (auth && auth.finish) {
    auth.finish().then(function (u) { showUser(u || auth.user()); }, function (e) {
      authErr.textContent = e.message === "denied" ? "Connection was cancelled on Twitch. Try again when you’re ready."
        : e.message === "state" ? "That Twitch link expired. Start again from this page."
        : "Twitch didn’t confirm the connection. Try again.";
      authErr.hidden = false;
      showUser(auth.user());
    });
  } else {
    showUser(null);
  }

  if (location.hash === "#by-hand") setTimeout(function () { input.focus({ preventScroll: true }); }, 300);
})();
