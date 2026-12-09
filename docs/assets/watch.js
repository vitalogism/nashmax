/* Watch page: the Twitch stream and chat, with the NashMax overlay on the stream.
   Channel comes from ?c=<channel> (the 404 router sends nashmax.com/<channel> here). */
(function () {
  "use strict";
  var params = new URLSearchParams(location.search);
  var channel = NM.parseChannel(params.get("c") || "");
  var api = (params.get("api") || NM.CFG.apiBase || "").trim();

  var watch = document.querySelector("[data-watch]");
  var empty = document.querySelector("[data-empty]");

  if (!channel) {
    empty.hidden = false;
    document.querySelector(".wbar .swap").hidden = true;      // one channel box on the page, not two
    var cv = document.querySelector("[data-dunes]");
    Dune.field(cv, {
      preset: "arcade", horizon: 0.52, bottom: 1.1, ridges: 66, step: 3, amp: 0.18, lift: 0.55, speed: 0.42, swell: 0.16,
      dot: 1.05, grain: 0.4, probs: NM_SAMPLE[1].probs, tall: { horizon: 0.58, ridges: 52 },
    }, 30);
    var first = empty.querySelector("input");
    if (first && !matchMedia("(hover: none)").matches) first.focus();
    return;
  }

  watch.hidden = false;
  document.title = channel + " · NashMax";
  document.querySelector("[data-channel-input]").value = channel;
  var tw = document.querySelector("[data-twitch-link]");
  tw.href = "https://www.twitch.tv/" + channel;
  tw.hidden = false;

  // pretty address: nashmax.com/<channel> (the 404 page routes it back here on reload)
  if (!NM.LOCAL && params.get("c")) {
    // relative links would break once the address changes, so pin them first
    document.querySelectorAll("a[href], link[rel~='icon'], link[rel='apple-touch-icon']").forEach(function (a) { a.setAttribute("href", a.href); });
    document.querySelectorAll("use[href]").forEach(function (u) { u.setAttribute("href", new URL(u.getAttribute("href"), location.href).href); });
    var keep = new URLSearchParams(location.search); keep.delete("c");
    var q = keep.toString();
    history.replaceState(null, "", NM.ROOT + channel + (q ? "?" + q : ""));
  }

  // Twitch embeds need the embedding host as parent
  var host = location.hostname || "localhost";
  var player = document.createElement("iframe");
  player.src = "https://player.twitch.tv/?" + new URLSearchParams({ channel: channel, parent: host, autoplay: "true", muted: "false" });
  player.title = channel + " on Twitch";
  player.allow = "autoplay; fullscreen; encrypted-media; picture-in-picture";
  player.setAttribute("allowfullscreen", "");
  document.querySelector("[data-player]").appendChild(player);

  var chat = document.createElement("iframe");
  chat.src = "https://www.twitch.tv/embed/" + channel + "/chat?" + new URLSearchParams({ parent: host, darkpopout: "" });
  chat.title = channel + " chat";
  document.querySelector("[data-chat]").appendChild(chat);

  // overlay + status line
  var nmoEl = document.querySelector("[data-nmo]");
  var nmo = NMOverlay.mount(nmoEl, { compact: true });
  var dot = document.querySelector("[data-status-dot]"), status = document.querySelector("[data-status]");
  var LINES = {
    sample: "Preview odds from a sample game, not this stream",
    connecting: "Connecting to NashMax",
    waiting: "Connected · waiting for a clean board from #" + channel,
    live: "Live odds for #" + channel,
    offline: "NashMax is offline · retrying",
  };
  NMOverlay.feed({
    channel: channel, api: api,
    onState: function (s) { nmo.state(s); dot.dataset.s = s; status.textContent = LINES[s] || s; },
    onFrame: function (f) { nmo.render(f); },
  });

  // overlay on/off, remembered per viewer
  var toggle = document.querySelector("[data-toggle-overlay]");
  function setOverlay(on) {
    nmoEl.classList.toggle("is-hidden", !on);
    toggle.setAttribute("aria-pressed", String(on));
    toggle.querySelector("use").setAttribute("href", NM.ROOT + "assets/brand/sprite.svg#" + (on ? "i-eye" : "i-eye-off"));
    toggle.querySelector("span").textContent = on ? "Overlay" : "Overlay off";
    NM.put("local", "nm.overlay", on ? "1" : "0");
  }
  setOverlay(NM.get("local", "nm.overlay") !== "0");
  toggle.addEventListener("click", function () { setOverlay(toggle.getAttribute("aria-pressed") !== "true"); });

  // on narrow screens the overlay sits under the stream instead of covering it
  var stageEl = document.querySelector("[data-stage]"), narrow = matchMedia("(max-width: 880px)");
  function place() {
    if (narrow.matches) stageEl.after(nmoEl);
    else if (nmoEl.parentNode !== stageEl) stageEl.insertBefore(nmoEl, stageEl.querySelector(".watch__tools"));
  }
  place(); narrow.addEventListener("change", place);

  // full screen takes the overlay with it (Twitch's own button would leave it behind)
  var stage = document.querySelector("[data-stage]"), fs = document.querySelector("[data-fullscreen]");
  if (!stage.requestFullscreen) fs.hidden = true;
  fs.addEventListener("click", function () {
    if (document.fullscreenElement) document.exitFullscreen(); else stage.requestFullscreen().catch(function () {});
  });
  document.addEventListener("fullscreenchange", function () {
    fs.querySelector("span").textContent = document.fullscreenElement ? "Exit full screen" : "Full screen";
  });
})();
