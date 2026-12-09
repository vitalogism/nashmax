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
  var frame = document.querySelector("[data-frame]");
  var nmo = NMOverlay.mount(document.querySelector("[data-nmo]"), { compact: true });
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
    frame.classList.toggle("is-hidden", !on);
    toggle.setAttribute("aria-pressed", String(on));
    toggle.querySelector("use").setAttribute("href", NM.ROOT + "assets/brand/sprite.svg#" + (on ? "i-eye" : "i-eye-off"));
    toggle.querySelector("span").textContent = on ? "Overlay" : "Overlay off";
    NM.put("local", "nm.overlay", on ? "1" : "0");
  }
  setOverlay(NM.get("local", "nm.overlay") !== "0");
  toggle.addEventListener("click", function () { setOverlay(toggle.getAttribute("aria-pressed") !== "true"); });

  // The overlay can be dragged anywhere on the stream and resized from its corner.
  // Its box is kept as fractions of the free space, so it stays put when the player resizes.
  var stageEl = document.querySelector("[data-stage]"), grip = frame.querySelector("[data-grip]");
  var narrow = matchMedia("(max-width: 880px)");
  var M = 12, MIN_W = 104, MAX_W = 380, DEF = { fx: 1, fy: 0, w: 212 };
  var box = (function () { try { var b = JSON.parse(NM.get("local", "nm.overlay.box")); return b && b.w ? b : null; } catch (e) { return null; } })() || { fx: DEF.fx, fy: DEF.fy, w: DEF.w };
  function save() { NM.put("local", "nm.overlay.box", JSON.stringify(box)); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function free() { return { x: Math.max(0, stageEl.clientWidth - frame.offsetWidth - 2 * M), y: Math.max(0, stageEl.clientHeight - frame.offsetHeight - 2 * M) }; }
  function apply() {
    if (narrow.matches) { frame.style.left = frame.style.top = frame.style.width = ""; return; }
    box.w = clamp(box.w, MIN_W, Math.min(MAX_W, stageEl.clientWidth - 2 * M));
    frame.style.width = box.w + "px";
    var f = free();
    frame.style.left = M + box.fx * f.x + "px";
    frame.style.top = M + box.fy * f.y + "px";
  }
  function setPos(left, top) {
    var f = free();
    box.fx = f.x ? clamp((left - M) / f.x, 0, 1) : 0;
    box.fy = f.y ? clamp((top - M) / f.y, 0, 1) : 0;
    apply();
  }
  function setWidth(w) {                       // resize from the right edge: the left edge stays put
    var left = frame.offsetLeft, top = frame.offsetTop;
    box.w = clamp(w, MIN_W, Math.min(MAX_W, stageEl.clientWidth - left - M));
    frame.style.width = box.w + "px";
    setPos(left, top);
  }
  function place() {
    if (narrow.matches) stageEl.after(frame);
    else if (frame.parentNode !== stageEl) stageEl.appendChild(frame);
    apply();
  }
  place(); narrow.addEventListener("change", place);
  new ResizeObserver(apply).observe(stageEl);
  new ResizeObserver(function () { if (!drag) apply(); }).observe(frame);   // height changes as detail comes and goes

  var drag = null;
  function start(e, mode) {
    if (narrow.matches || e.button > 0) return;
    e.preventDefault(); e.stopPropagation();
    drag = { mode: mode, x: e.clientX, y: e.clientY, left: frame.offsetLeft, top: frame.offsetTop, w: frame.offsetWidth, id: e.pointerId };
    frame.setPointerCapture(e.pointerId);
    frame.classList.add(mode === "move" ? "is-dragging" : "is-resizing");
    stageEl.classList.add("is-moving");               // the Twitch iframe must not swallow the pointer
  }
  frame.addEventListener("pointerdown", function (e) { start(e, "move"); });
  grip.addEventListener("pointerdown", function (e) { start(e, "size"); });
  frame.addEventListener("pointermove", function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (drag.mode === "move") setPos(drag.left + dx, drag.top + dy); else setWidth(drag.w + dx);
  });
  function end(e) {
    if (!drag || e.pointerId !== drag.id) return;
    frame.classList.remove("is-dragging", "is-resizing");
    stageEl.classList.remove("is-moving");
    drag = null; save();
  }
  frame.addEventListener("pointerup", end);
  frame.addEventListener("pointercancel", end);
  frame.addEventListener("dblclick", function () { box = { fx: DEF.fx, fy: DEF.fy, w: DEF.w }; apply(); save(); });
  frame.addEventListener("keydown", function (e) {
    if (narrow.matches) return;
    var step = e.shiftKey ? 40 : 10, l = frame.offsetLeft, t = frame.offsetTop, handled = true;
    if (e.key === "ArrowLeft") setPos(l - step, t);
    else if (e.key === "ArrowRight") setPos(l + step, t);
    else if (e.key === "ArrowUp") setPos(l, t - step);
    else if (e.key === "ArrowDown") setPos(l, t + step);
    else if (e.key === "+" || e.key === "=") setWidth(frame.offsetWidth + 16);
    else if (e.key === "-" || e.key === "_") setWidth(frame.offsetWidth - 16);
    else if (e.key === "0" || e.key === "Home") { box = { fx: DEF.fx, fy: DEF.fy, w: DEF.w }; apply(); }
    else handled = false;
    if (handled) { e.preventDefault(); save(); }
  });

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
