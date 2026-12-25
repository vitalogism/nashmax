/* NashMax shared behaviour: site root, header, the account control (assets/auth.js), the Twitch channel
   connection for the chat bot, copy. */
(function (root) {
  "use strict";

  var CFG = root.NASHMAX_CONFIG || {};
  // e.g. https://x.github.io/nashmax/. Under file: the origin is the string "null", so resolve against the page itself.
  var ROOT = (function () {
    var base = location.origin && location.origin !== "null" ? location.origin : location.href;
    try { return new URL(root.NM_ROOT || "/", base).href; } catch (e) { return new URL("./", location.href).href; }
  })();
  var LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === "file:";
  // Top-level paths that are pages, never Twitch channel names.
  var RESERVED = ["account", "twitch", "spot-check", "proguess", "daily", "streamers", "solvers", "overlay", "assets", "explorations", "index", "404",
    "tutor", "channel", "terms", "privacy"];

  function store(kind) {
    try { return kind === "local" ? root.localStorage : root.sessionStorage; } catch (e) { return null; }
  }
  function get(kind, key) { var s = store(kind); try { return s ? s.getItem(key) : null; } catch (e) { return null; } }
  function put(kind, key, val) { var s = store(kind); try { if (s) val == null ? s.removeItem(key) : s.setItem(key, val); } catch (e) {} }

  /* ---- channels ---- */
  function parseChannel(raw) {
    var v = String(raw || "").trim();
    var m = v.match(/(?:twitch\.tv|nashmax\.[a-z]+)\/(?:popout\/)?([A-Za-z0-9_]+)/i);
    if (m) v = m[1];
    v = v.replace(/^[@#]/, "").replace(/\/.*$/, "");
    return /^[A-Za-z0-9_]{3,25}$/.test(v) ? v.toLowerCase() : null;
  }
  /* ---- Twitch channel connection for the chat bot (implicit grant; the token stays in this tab).
     This is not the NashMax account: that lives in assets/auth.js as NM.account, where Twitch is one
     of the sign-in providers. ---- */
  var twitchAuth = {
    user: function () { try { return JSON.parse(get("session", "nm.user") || "null"); } catch (e) { return null; } },
    token: function () { return get("session", "nm.token"); },
    // streamers/ is the redirect URL registered with Twitch; it forwards the token to twitch/
    redirect: function () { return ROOT + "streamers/"; },
    start: function () {
      if (!CFG.twitchClientId) { location.href = ROOT + "twitch/#by-hand"; return; }
      var state = Math.random().toString(36).slice(2) + Date.now().toString(36);
      put("session", "nm.oauth_state", state);
      location.href = "https://id.twitch.tv/oauth2/authorize?" + new URLSearchParams({
        client_id: CFG.twitchClientId, redirect_uri: twitchAuth.redirect(), response_type: "token",
        scope: "channel:bot", state: state, force_verify: "false",
      });
    },
    /* Called on the redirect page. Resolves to the user, null if there was nothing to finish, or throws. */
    finish: function () {
      var h = new URLSearchParams(location.hash.slice(1));
      if (!h.get("access_token") && !h.get("error")) return Promise.resolve(null);
      history.replaceState(null, "", location.pathname + location.search);
      if (h.get("error")) return Promise.reject(new Error(h.get("error") === "access_denied" ? "denied" : "failed"));
      if (h.get("state") !== get("session", "nm.oauth_state")) return Promise.reject(new Error("state"));
      put("session", "nm.oauth_state", null);
      var token = h.get("access_token");
      return fetch("https://api.twitch.tv/helix/users", { headers: { Authorization: "Bearer " + token, "Client-Id": CFG.twitchClientId } })
        .then(function (r) { if (!r.ok) throw new Error("failed"); return r.json(); })
        .then(function (j) {
          var u = j.data && j.data[0];
          if (!u) throw new Error("failed");
          var user = { login: u.login, name: u.display_name, avatar: u.profile_image_url };
          put("session", "nm.user", JSON.stringify(user));
          put("session", "nm.token", token);
          renderAuth();
          return user;
        });
    },
    signOut: function () {
      var token = twitchAuth.token();
      if (token && CFG.twitchClientId) {
        fetch("https://id.twitch.tv/oauth2/revoke", { method: "POST", body: new URLSearchParams({ client_id: CFG.twitchClientId, token: token }) }).catch(function () {});
      }
      put("session", "nm.user", null); put("session", "nm.token", null);
      renderAuth();
    },
  };

  function renderAuth() {
    var user = twitchAuth.user();
    document.querySelectorAll("[data-signin]").forEach(function (el) {
      if (!el.dataset.label) el.dataset.label = el.innerHTML;
      if (user && el.classList.contains("signin")) {
        el.classList.replace("signin", "me");
        el.innerHTML = '<img alt="" src="' + user.avatar + '">' + escapeHtml(user.name);
        el.href = ROOT + "twitch/";
      } else if (user) {
        el.textContent = user.name;
        el.href = ROOT + "twitch/";
      } else if (el.classList.contains("me")) {
        el.classList.replace("me", "signin");
        el.innerHTML = el.dataset.label;
      }
    });
  }

  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  /* ---- number rendering for Doto: the font's full stop is a cross, so draw our own dot.
     The real "." stays in the text (visually hidden) so screen readers and copy read "+0.66", not "+066". ---- */
  function dotNum(text) { return escapeHtml(text).replace(/\./g, '<span class="pt"><span class="sr">.</span></span>'); }

  /* ---- copy buttons ---- */
  function wireCopy(scope) {
    (scope || document).querySelectorAll("[data-copy]").forEach(function (btn) {
      if (btn.dataset.wired) return;
      btn.dataset.wired = "1";
      btn.addEventListener("click", function () {
        var src = document.getElementById(btn.dataset.copy);
        var text = src ? (src.value || src.textContent).trim() : "";
        var done = function () {
          btn.classList.add("is-done");
          var lbl = btn.querySelector("[data-copy-label]");
          if (lbl) { lbl.dataset.prev = lbl.dataset.prev || lbl.textContent; lbl.textContent = "Copied"; }
          setTimeout(function () { btn.classList.remove("is-done"); if (lbl) lbl.textContent = lbl.dataset.prev; }, 1600);
        };
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
        else { fallbackCopy(text); done(); }
      });
    });
  }
  function fallbackCopy(text) {
    var t = document.createElement("textarea"); t.value = text; t.style.position = "fixed"; t.style.opacity = "0";
    document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch (e) {} t.remove();
  }

  /* ---- boot ---- */
  function boot() {
    // the address we show is the brand's own
    document.querySelectorAll("[data-host]").forEach(function (el) { el.textContent = (CFG.displayHost || location.host) + "/"; });

    // header turns solid once the page scrolls
    var top = document.querySelector("[data-top]");
    if (top) {
      var onScroll = function () { top.classList.toggle("is-solid", root.scrollY > 8 || top.hasAttribute("data-solid")); };
      onScroll(); root.addEventListener("scroll", onScroll, { passive: true });
    }

    // close the mobile menu after choosing
    document.querySelectorAll(".menu a").forEach(function (a) {
      a.addEventListener("click", function () { var d = a.closest("details"); if (d) d.open = false; });
    });

    document.querySelectorAll("[data-signin]").forEach(function (el) {
      el.addEventListener("click", function (e) {
        if (twitchAuth.user()) return;     // connected: it is a link to the Twitch page
        e.preventDefault();
        twitchAuth.start();
      });
    });
    renderAuth();
    wireCopy();
    wirePromoVideos();
    loadAccount();
  }

  function wirePromoVideos() {
    document.querySelectorAll("[data-promo-vid]").forEach(function (box) {
      var v = box.querySelector("video"), btn = box.querySelector("[data-promo-play]");
      if (!v || !btn) return;
      v.controls = false;
      var showOverlay = function () { box.classList.remove("is-playing"); v.controls = false; };
      var hideOverlay = function () { box.classList.add("is-playing"); v.controls = true; };
      btn.addEventListener("click", function () {
        hideOverlay();
        var p = v.play();
        if (p && p.catch) p.catch(function () { if (v.paused) showOverlay(); });
      });
      v.addEventListener("play", hideOverlay);
      v.addEventListener("pause", function () { if (v.currentTime === 0 || v.ended) showOverlay(); });
      v.addEventListener("ended", showOverlay);
    });
  }

  /* ---- the account control: assets/auth.js mounts Sign in / the signed-in avatar into the header's
     [data-account-slot] (or in place of an old header Twitch button). Pages need no script tag of their own. ---- */
  function loadAccount() {
    if (root.NM_ACCOUNT_SCRIPT || document.querySelector('script[src$="assets/auth.js"]')) return;
    root.NM_ACCOUNT_SCRIPT = true;
    var s = document.createElement("script");
    s.src = ROOT + "assets/auth.js";
    s.async = true;
    document.head.appendChild(s);
  }

  // NM.auth stays as an alias of NM.twitchAuth for older page scripts; NM.account (auth.js) is the NashMax account.
  var prev = root.NM || {};
  root.NM = { CFG: CFG, ROOT: ROOT, LOCAL: LOCAL, RESERVED: RESERVED, parseChannel: parseChannel, twitchAuth: twitchAuth, auth: twitchAuth,
    dotNum: dotNum, escapeHtml: escapeHtml, wireCopy: wireCopy, get: get, put: put, account: prev.account };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})(window);
