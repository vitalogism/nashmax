/* NashMax account, shared by every page (site.js loads it; a page may also include it directly).

   NM.account   the session and the account API (server/auth_server.py at authBase). Access tokens last
                15 minutes and refresh on their own; refresh tokens rotate on every use. Tabs share one
                session through localStorage and follow each other's sign-in and sign-out.
   The header   Sign in, or the signed-in avatar and name, mounted into [data-account-slot]. Pages without
                a slot get one at the right end of .top__bar (replacing an old header Twitch button) and an
                Account link in the mobile menu sheet. Nothing breaks when the header isn't there.

   Where the server is: ?authBase=<address> (kept for the tab), else NASHMAX_CONFIG.authBase, else on
   localhost / 127.0.0.1 / a Tailscale address / disk, http://<host>:8788. When none answers, the account
   runs in preview mode: the same flows, kept in this browser only and labelled as such on the page. */
(function (root) {
  "use strict";
  if (root.NM_ACCOUNT_READY) return;
  root.NM_ACCOUNT_READY = root.NM_ACCOUNT_SCRIPT = true;

  var CFG = root.NASHMAX_CONFIG || {};
  var KEY = "nm.account.v1", LOCK = "nm.account.lock", BASE_KEY = "nm.authBase", PREVIEW_KEY = "nm.account.preview.v1";
  var PROVIDERS = { google: "Google", discord: "Discord", twitch: "Twitch", apple: "Apple" };

  /* ------------------------------------------------------------------ storage */
  function store(kind) { try { return kind === "session" ? root.sessionStorage : root.localStorage; } catch (e) { return null; } }
  function read(key, kind) { var s = store(kind); try { return s ? s.getItem(key) : null; } catch (e) { return null; } }
  function write(key, val, kind) { var s = store(kind); try { if (s) { if (val == null) s.removeItem(key); else s.setItem(key, val); } } catch (e) {} }
  function readJson(key, kind) { try { return JSON.parse(read(key, kind) || "null"); } catch (e) { return null; } }
  function now() { return Math.floor(Date.now() / 1000); }
  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  function siteRoot() {
    if (root.NM && root.NM.ROOT) return root.NM.ROOT;
    var base = location.origin && location.origin !== "null" ? location.origin : location.href;
    try { return new URL(root.NM_ROOT || "/", base).href; } catch (e) { return new URL("./", location.href).href; }
  }
  var ROOT = siteRoot();
  function accountUrl(qs) { return ROOT + "account/" + (qs ? (qs.charAt(0) === "?" || qs.charAt(0) === "#" ? qs : "?" + qs) : ""); }

  /* ------------------------------------------------------------------ errors */
  function AuthError(e, status) {
    var err = new Error((e && e.message) || "Something went wrong. Try again.");
    err.code = (e && e.code) || "error"; err.field = e && e.field; err.status = status || 0; err.retryAfter = e && e.retry_after;
    return err;
  }
  var OFFLINE = { code: "network", message: "Can't reach the NashMax account server. Check your connection and try again." };

  /* ------------------------------------------------------------------ password rules (same as the server) */
  var COMMON = ["password", "password1", "password12", "password123", "1234567890", "12345678910", "qwertyuiop", "iloveyou12",
    "letmein123", "welcome123", "admin12345", "passw0rd12", "qwerty1234", "abc1234567", "1q2w3e4r5t", "teamfighttactics",
    "nashmax123", "tftpassword", "football12", "baseball12"];
  function passwordProblem(pw, email) {
    pw = String(pw || "");
    if (!pw) return "Choose a password.";
    if (pw.length < 10) return "Use at least 10 characters.";
    if (pw.length > 200) return "Use 200 characters or fewer.";
    var uniq = {}; for (var i = 0; i < pw.length; i++) uniq[pw[i]] = 1;
    if (COMMON.indexOf(pw.toLowerCase()) >= 0 || Object.keys(uniq).length < 4) return "That password is too easy to guess. Try a short phrase of unrelated words.";
    var local = String(email || "").split("@")[0].toLowerCase();
    if (local.length >= 4 && pw.toLowerCase().indexOf(local) >= 0) return "Leave your email name out of the password.";
    var classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(function (r) { return r.test(pw); }).length;
    if (pw.length < 16 && classes < 2) return "Mix letters with numbers or symbols, or use 16+ characters.";
    return null;
  }
  /* 0 empty, 1 too weak, 2 fair, 3 strong, 4 very strong: for the meter under new-password fields */
  function passwordScore(pw, email) {
    pw = String(pw || "");
    if (!pw) return 0;
    if (passwordProblem(pw, email)) return 1;
    var classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(function (r) { return r.test(pw); }).length;
    var s = pw.length >= 20 || (pw.length >= 14 && classes >= 3) ? 4 : pw.length >= 14 || classes >= 3 ? 3 : 2;
    return s;
  }

  /* ------------------------------------------------------------------ state */
  var S = { base: "", mode: "connecting", health: null, tok: null };
  var listeners = [];
  function emit(type) { listeners.slice().forEach(function (fn) { try { fn(type, api.user()); } catch (e) { setTimeout(function () { throw e; }); } }); render(); }

  function loadStored() {
    var t = readJson(KEY);
    if (!t || !t.refresh || t.base !== S.base || t.mode !== S.mode) return null;
    return t;
  }
  function persist() { write(KEY, S.tok ? JSON.stringify(S.tok) : null); }
  function save(res) {
    if (!res || !res.access_token) return res;
    S.tok = { base: S.base, mode: S.mode, access: res.access_token, exp: now() + (res.expires_in || 900), refresh: res.refresh_token,
      sid: res.session_id, user: res.user };
    persist(); schedule(); emit("signin");
    return res;
  }
  function setUser(user) { if (S.tok && user) { S.tok.user = user; persist(); emit("user"); } return user; }
  function clearLocal(reason) {
    var had = !!S.tok;
    S.tok = null; persist(); clearTimeout(timer);
    if (had) emit(reason || "signout");
  }

  /* ------------------------------------------------------------------ finding the server */
  function candidates() {
    var list = [];
    var q = null;
    try { q = new URLSearchParams(location.search).get("authBase"); } catch (e) {}
    if (q) write(BASE_KEY, q, "session");
    var saved = q || read(BASE_KEY, "session");
    if (saved) list.push(saved);
    if (CFG.authBase) list.push(CFG.authBase);
    var h = location.hostname;
    if (location.protocol === "file:" || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(h)) list.push("http://127.0.0.1:8788");
    else if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/.test(h) || /\.ts\.net$/.test(h)) list.push(location.protocol + "//" + h + ":8788");
    var seen = {};
    return list.map(function (b) { return String(b).replace(/\/+$/, ""); }).filter(function (b) { if (!b || seen[b]) return false; seen[b] = 1; return true; });
  }
  function probe(base) {
    var ctl = root.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, 2500);
    return fetch(base + "/api/auth/health", { signal: ctl ? ctl.signal : undefined, credentials: "omit", cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { clearTimeout(t); return j && j.service === "nashmax-auth" ? j : null; }, function () { clearTimeout(t); return null; });
  }
  function connect() {
    var list = candidates();
    return list.reduce(function (p, base) {
      return p.then(function (found) { return found || probe(base).then(function (h) { return h ? { base: base, health: h } : null; }); });
    }, Promise.resolve(null)).then(function (found) {
      if (found) { S.base = found.base; S.mode = "server"; S.health = found.health; }
      else { S.base = "preview"; S.mode = "preview"; S.health = Preview.health(); }
      S.tok = loadStored();
      openGate();
      if (!S.tok) return;
      schedule();
      // confirm the stored session still stands, and pick up profile changes made elsewhere
      return api.me().catch(function () {});
    });
  }

  /* ------------------------------------------------------------------ requests */
  function send(method, path, body, access) {
    if (S.mode === "preview") return Preview.call(method, path, body, access);
    var h = { Accept: "application/json" };
    if (body !== undefined) h["Content-Type"] = "application/json";
    if (access) h.Authorization = "Bearer " + access;
    return fetch(S.base + path, { method: method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: "omit", cache: "no-store" })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw AuthError(j.error, r.status); return j; });
      }, function () { throw AuthError(OFFLINE, 0); });
  }

  var refreshing = null, timer = null;
  function fresh() {
    if (!S.tok) return Promise.reject(AuthError({ code: "unauthorized", message: "Sign in to continue." }, 401));
    if (S.tok.exp - 30 > now()) return Promise.resolve(S.tok.access);
    return refresh();
  }
  function refresh() {
    if (refreshing) return refreshing;
    if (!S.tok) return Promise.reject(AuthError({ code: "unauthorized", message: "Sign in to continue." }, 401));
    var mine = S.tok.refresh;
    // another tab may hold the refresh: wait for it, then use what it stored
    var lockAt = +read(LOCK) || 0;
    var wait = Date.now() - lockAt < 5000 ? delay(900) : Promise.resolve();
    refreshing = wait.then(function () {
      var cur = loadStored();
      if (cur && cur.refresh !== mine) { S.tok = cur; schedule(); emit("user"); return cur.access; }
      write(LOCK, String(Date.now()));
      return send("POST", "/api/auth/refresh", { refresh_token: mine }).then(function (res) { save(res); return res.access_token; });
    }).catch(function (e) {
      if (e.code === "rotated") {
        return delay(700).then(function () {
          var cur = loadStored();
          if (cur && cur.refresh !== mine) { S.tok = cur; schedule(); return cur.access; }
          clearLocal("expired"); throw e;
        });
      }
      if (e.status === 401) clearLocal("expired");
      throw e;
    }).then(function (v) { write(LOCK, null); refreshing = null; return v; }, function (e) { write(LOCK, null); refreshing = null; throw e; });
    return refreshing;
  }
  function schedule() {
    clearTimeout(timer);
    if (!S.tok || S.mode !== "server") return;
    var ms = Math.max(5, S.tok.exp - now() - 60) * 1000;
    timer = setTimeout(function () { if (!document.hidden) refresh().catch(function () {}); }, Math.min(ms, 2147483000));
  }

  // requests wait until the server (or preview mode) is chosen, not for the whole boot
  var openGate, gate = new Promise(function (r) { openGate = r; });
  function call(method, path, body, authed) {
    return gate.then(function () {
      if (!authed) return send(method, path, body);
      return fresh().then(function (a) { return send(method, path, body, a); }).catch(function (e) {
        if (e.status === 401 && e.code === "token_expired") return refresh().then(function (a) { return send(method, path, body, a); });
        throw e;
      }).catch(function (e) {
        if (e.status === 401 && /session_revoked|unauthorized|token_expired/.test(e.code)) clearLocal("expired");
        throw e;
      });
    });
  }

  /* ------------------------------------------------------------------ the public API */
  var api = {
    passwordProblem: passwordProblem, passwordScore: passwordScore, accountUrl: accountUrl, providers: PROVIDERS,
    mode: function () { return S.mode; },
    base: function () { return S.mode === "server" ? S.base : ""; },
    health: function () { return S.health; },
    user: function () { return S.tok ? S.tok.user : null; },
    sessionId: function () { return S.tok ? S.tok.sid : null; },
    signedIn: function () { return !!S.tok; },
    on: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; },
    call: call,

    register: function (b) { return call("POST", "/api/auth/register", b).then(save); },
    login: function (b) { return call("POST", "/api/auth/login", b).then(save); },
    magicRequest: function (email) { return call("POST", "/api/auth/magic/request", { email: email }); },
    magicVerify: function (b) { return call("POST", "/api/auth/magic/verify", b).then(save); },
    verifyEmail: function (b) {
      return call("POST", "/api/auth/verify-email", b, !(b && b.token)).then(function (res) {
        if (res.user && S.tok && S.tok.user && S.tok.user.id === res.user.id) setUser(res.user);
        return res;
      });
    },
    resendVerification: function () { return call("POST", "/api/auth/verify-email/resend", {}, true); },
    forgotPassword: function (email) { return call("POST", "/api/auth/password/forgot", { email: email }); },
    resetPassword: function (b) { return call("POST", "/api/auth/password/reset", b).then(save); },
    changePassword: function (b) { return call("POST", "/api/auth/password/change", b, true).then(function (r) { setUser(r.user); return r; }); },
    refresh: refresh,
    signOut: function () {
      var t = S.tok;
      if (!t) return Promise.resolve();
      return send("POST", "/api/auth/logout", { refresh_token: t.refresh }, t.access).catch(function () {}).then(function () { clearLocal("signout"); });
    },
    signOutEverywhere: function (keepCurrent) {
      return call("POST", "/api/auth/logout-all", { keep_current: !!keepCurrent }, true).then(function (r) { if (!keepCurrent) clearLocal("signout"); return r; });
    },
    me: function () { return call("GET", "/api/auth/me", undefined, true).then(function (r) { setUser(r.user); return r; }); },
    updateProfile: function (b) { return call("PATCH", "/api/auth/me", b, true).then(function (r) { setUser(r.user); return r; }); },
    deleteAccount: function (b) { return call("DELETE", "/api/auth/me", b, true).then(function (r) { clearLocal("deleted"); return r; }); },
    sessions: function () { return call("GET", "/api/auth/sessions", undefined, true); },
    revokeSession: function (id) {
      return call("DELETE", "/api/auth/sessions/" + encodeURIComponent(id), undefined, true).then(function (r) { if (r.current) clearLocal("signout"); return r; });
    },
    connections: function () { return call("GET", "/api/auth/connections", undefined, true); },
    connect: function (provider, extra) {
      var b = Object.assign({ provider: provider, return_to: location.href.split("#")[0] }, extra || {});
      return call("POST", "/api/auth/connections", b, true).then(function (r) { if (r.user) setUser(r.user); return r; });
    },
    disconnect: function (provider) {
      return call("DELETE", "/api/auth/connections/" + encodeURIComponent(provider), undefined, true).then(function (r) { if (r.user) setUser(r.user); return r; });
    },
    oauthStart: function (provider, returnTo) {
      return call("POST", "/api/auth/oauth/" + encodeURIComponent(provider) + "/start", { return_to: returnTo || location.href.split("#")[0] }).then(function (r) {
        if (r.access_token) save(r);       // preview mode signs in on the spot
        return r;
      });
    },
    oauthComplete: function (handoff) { return call("POST", "/api/auth/oauth/complete", { handoff: handoff }).then(save); },
    desktopAuthorize: function (b) { return call("POST", "/api/auth/desktop/authorize", b, true); },
    outbox: function (email) { return S.mode === "server" ? call("GET", "/api/auth/dev/outbox?email=" + encodeURIComponent(email || "")) : Promise.resolve(Preview.outbox(email)); },
  };

  /* ------------------------------------------------------------------ preview mode: the same API, in this browser */
  var Preview = (function () {
    function db() { return readJson(PREVIEW_KEY) || { users: {}, sessions: {}, codes: [], outbox: [] }; }
    function put(d) { write(PREVIEW_KEY, JSON.stringify(d)); }
    function fail(status, code, message, field) { return Promise.reject(AuthError({ code: code, message: message, field: field }, status)); }
    function id(p) { return p + Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4); }
    function digits() {
      var a = new Uint32Array(1); (root.crypto || {}).getRandomValues ? root.crypto.getRandomValues(a) : (a[0] = Math.random() * 1e9);
      return String(a[0] % 1000000).padStart(6, "0");
    }
    function hash(pw, salt) {
      var c = root.crypto && root.crypto.subtle;
      if (!c) return Promise.resolve("plain:" + salt + ":" + pw.length + ":" + btoa(unescape(encodeURIComponent(pw))));
      var enc = new TextEncoder();
      return c.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]).then(function (k) {
        return c.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 120000 }, k, 256);
      }).then(function (bits) { return "pbkdf2:" + salt + ":" + btoa(String.fromCharCode.apply(null, new Uint8Array(bits))); });
    }
    function checkPw(pw, stored) {
      if (!stored) return Promise.resolve(false);
      var salt = stored.split(":")[1];
      return hash(String(pw || ""), salt).then(function (h) { return h === stored; });
    }
    function initials(name, email) {
      var p = String(name || "").split(/[\s._-]+/).filter(Boolean);
      return (p.length >= 2 ? p[0][0] + p[1][0] : p.length ? p[0].slice(0, 2) : String(email || "?").slice(0, 2)).toUpperCase();
    }
    function userJson(u) {
      var h = 0; for (var i = 0; i < u.id.length; i++) h = (h * 31 + u.id.charCodeAt(i)) % 360;
      return { id: u.id, email: u.email, email_verified: !!u.verified, display_name: u.name, initials: initials(u.name, u.email), avatar_hue: h,
        riot: u.riot ? { game_name: u.riot.name, tag_line: u.riot.tag, region: u.riot.region, riot_id: u.riot.name + "#" + u.riot.tag, verified: false } : null,
        plan: { tier: "free", name: "Free" }, has_password: !!u.pw,
        connections: Object.keys(u.links || {}).map(function (p) { return { provider: p, username: u.links[p].username, sandbox: true, linked_at: u.links[p].at }; }),
        created_at: u.created, preview: true };
    }
    function session(d, u, client) {
      var sid = id("pv_");
      d.sessions[sid] = { id: sid, uid: u.id, client: client || "web", label: browserLabel(), created: now(), seen: now() };
      return { access_token: "pva." + sid, refresh_token: "pvr." + sid, session_id: sid, expires_in: 30 * 24 * 3600, token_type: "Bearer", user: userJson(u) };
    }
    function browserLabel() {
      var ua = navigator.userAgent;
      var b = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Web browser";
      var o = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : "";
      return o ? b + " on " + o : b;
    }
    function who(d, token) {
      var sid = String(token || "").replace(/^pv[ar]\./, ""), s = d.sessions[sid];
      var u = s && Object.keys(d.users).map(function (k) { return d.users[k]; }).filter(function (x) { return x.id === s.uid; })[0];
      return u ? { u: u, s: s } : null;
    }
    function issue(d, email, purpose) {
      d.codes = d.codes.filter(function (c) { return !(c.email === email && c.purpose === purpose); });
      var code = digits(), token = id("t");
      d.codes.push({ email: email, purpose: purpose, code: code, token: token, exp: now() + 1800, tries: 0 });
      var link = accountUrl("?" + new URLSearchParams({ flow: purpose, email: email, token: token }).toString());
      d.outbox.unshift({ to_email: email, purpose: purpose, code: code, link: link, created_at: now(), subject: purpose });
      d.outbox = d.outbox.slice(0, 20);
      return { to: email, purpose: purpose, code: code, link: link, note: "Preview mode: no email is sent. The code is shown here." };
    }
    function useCode(d, purpose, b) {
      var c;
      if (b.token) c = d.codes.filter(function (x) { return x.token === b.token && x.purpose === purpose; })[0];
      else {
        var email = String(b.email || "").trim().toLowerCase(), code = String(b.code || "").replace(/\D/g, "");
        if (code.length !== 6) return { err: fail(400, "invalid_code", "Enter the 6-digit code from the email.", "code") };
        c = d.codes.filter(function (x) { return x.email === email && x.purpose === purpose; })[0];
        if (c && c.code !== code) {
          c.tries++; var left = 5 - c.tries;
          if (left <= 0) d.codes.splice(d.codes.indexOf(c), 1);
          put(d);
          return { err: fail(400, "invalid_code", left > 0 ? "That code doesn't match. " + left + (left === 1 ? " try" : " tries") + " left." : "Too many wrong codes. Ask for a new one.", "code") };
        }
      }
      if (!c || c.exp < now()) return { err: fail(400, "code_expired", "That code or link has expired or was already used. Ask for a new one.", "code") };
      d.codes.splice(d.codes.indexOf(c), 1);
      return { row: c };
    }
    function parseRiot(rid, region) {
      rid = String(rid || "").trim();
      if (!rid) return { riot: null };
      var m = rid.match(/^([^#]{3,16})#([A-Za-z0-9]{2,5})$/);
      if (!m) return { err: fail(400, "invalid_riot_id", "Riot ID looks like Name#TAG: 3–16 characters, then # and a 2–5 letter tag.", "riot_id") };
      region = String(region || "").toUpperCase();
      if (!REGIONS[region]) return { err: fail(400, "invalid_region", "Choose your Riot region.", "riot_region") };
      return { riot: { name: m[1].trim(), tag: m[2].toUpperCase(), region: region } };
    }
    var REGIONS = { NA: "North America", EUW: "Europe West", EUNE: "Europe Nordic & East", KR: "Korea", JP: "Japan", BR: "Brazil",
      LAN: "Latin America North", LAS: "Latin America South", OCE: "Oceania", TR: "Türkiye", RU: "Russia", ME: "Middle East",
      SEA: "Southeast Asia", TW: "Taiwan", VN: "Vietnam" };
    function emailOk(e) { return /^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/.test(e); }

    function connList(u) {
      var items = Object.keys(PROVIDERS).map(function (p) {
        var l = (u.links || {})[p];
        return { provider: p, name: PROVIDERS[p], status: "preview", linked: !!l, username: l ? l.username : null, sandbox: true };
      });
      items.push({ provider: "riot", name: "Riot ID", status: "manual", linked: !!u.riot, username: u.riot ? u.riot.name + "#" + u.riot.tag : null, region: u.riot ? u.riot.region : null });
      return { connections: items, has_password: !!u.pw, user: userJson(u) };
    }

    function call(method, path, body, token) {
      var d = db(), b = body || {}, me = who(d, token), m;
      var route = method + " " + path.split("?")[0];
      var needMe = function () { return me ? null : fail(401, "session_revoked", "This session was signed out. Sign in again."); };
      var r;
      switch (true) {
        case route === "POST /api/auth/register": {
          var email = String(b.email || "").trim().toLowerCase();
          if (!emailOk(email)) return fail(400, "invalid_email", "Enter a valid email address.", "email");
          var name = String(b.display_name || "").trim();
          if (!name || name.length > 40) return fail(400, "invalid_name", "Enter a display name up to 40 characters.", "display_name");
          var prob = passwordProblem(b.password, email);
          if (prob) return fail(400, "weak_password", prob, "password");
          var rr = parseRiot(b.riot_id, b.riot_region); if (rr.err) return rr.err;
          if (d.users[email]) return fail(409, "email_taken", "An account already uses this email. Sign in, or reset the password.", "email");
          var salt = id("s");
          return hash(b.password, salt).then(function (h) {
            var u = { id: id("pu_"), email: email, name: name, pw: h, verified: false, riot: rr.riot, links: {}, created: now() };
            d.users[email] = u;
            var out = session(d, u); out.dev = issue(d, email, "verify"); out.verification_sent = true;
            put(d); return out;
          });
        }
        case route === "POST /api/auth/login": {
          var em = String(b.email || "").trim().toLowerCase(), u0 = d.users[em];
          return checkPw(b.password, u0 && u0.pw).then(function (ok) {
            if (!ok) return u0 && !u0.pw ? fail(401, "no_password", "This account signs in with an email code or a connected account. Use “Email me a code”.") : fail(401, "bad_credentials", "Email or password is incorrect.");
            var out = session(d, u0); put(d); return out;
          });
        }
        case route === "POST /api/auth/magic/request":
        case route === "POST /api/auth/password/forgot": {
          var e2 = String(b.email || "").trim().toLowerCase();
          if (!emailOk(e2)) return fail(400, "invalid_email", "Enter a valid email address.", "email");
          var purpose = /magic/.test(path) ? "magic" : "reset";
          var res = { ok: true, message: "If " + e2 + " has a NashMax account, a " + (purpose === "magic" ? "sign-in" : "reset") + " code is on its way." };
          res.dev = d.users[e2] ? issue(d, e2, purpose) : { to: e2, code: null, note: "Preview mode: no account uses this email in this browser, so nothing was sent." };
          put(d); return Promise.resolve(res);
        }
        case route === "POST /api/auth/magic/verify": {
          r = useCode(d, "magic", b); if (r.err) return r.err;
          var mu = d.users[r.row.email]; mu.verified = true;
          var mo = session(d, mu); put(d); return Promise.resolve(mo);
        }
        case route === "POST /api/auth/verify-email": {
          if (!b.token && needMe()) return needMe();
          r = useCode(d, "verify", b.token ? b : { email: me.u.email, code: b.code }); if (r.err) return r.err;
          var vu = d.users[r.row.email]; if (vu) vu.verified = true;
          put(d); return Promise.resolve({ ok: true, email: r.row.email, user: vu ? userJson(vu) : null });
        }
        case route === "POST /api/auth/verify-email/resend": {
          if (needMe()) return needMe();
          var dv = issue(d, me.u.email, "verify"); put(d); return Promise.resolve({ ok: true, dev: dv });
        }
        case route === "POST /api/auth/password/reset": {
          var p2 = passwordProblem(b.password, b.email); if (p2) return fail(400, "weak_password", p2, "password");
          r = useCode(d, "reset", b); if (r.err) return r.err;
          var ru = d.users[r.row.email];
          return hash(b.password, id("s")).then(function (h) {
            ru.pw = h; ru.verified = true;
            Object.keys(d.sessions).forEach(function (k) { if (d.sessions[k].uid === ru.id) delete d.sessions[k]; });
            var o = session(d, ru); put(d); return o;
          });
        }
        case route === "POST /api/auth/password/change": {
          if (needMe()) return needMe();
          var cu = me.u;
          return checkPw(b.current_password, cu.pw).then(function (ok) {
            if (cu.pw && !ok) return fail(400, "bad_password", "Your current password is incorrect.", "current_password");
            var p3 = passwordProblem(b.new_password, cu.email); if (p3) return fail(400, "weak_password", p3, "new_password");
            return hash(b.new_password, id("s")).then(function (h) {
              cu.pw = h; var n = 0;
              Object.keys(d.sessions).forEach(function (k) { if (d.sessions[k].uid === cu.id && k !== me.s.id) { delete d.sessions[k]; n++; } });
              put(d); return { ok: true, sessions_revoked: n, user: userJson(cu) };
            });
          });
        }
        case route === "POST /api/auth/refresh": {
          var rs = who(d, b.refresh_token);
          if (!rs) return fail(401, "session_revoked", "This session was signed out. Sign in again.");
          return Promise.resolve({ access_token: "pva." + rs.s.id, refresh_token: "pvr." + rs.s.id, session_id: rs.s.id, expires_in: 30 * 24 * 3600, user: userJson(rs.u) });
        }
        case route === "POST /api/auth/logout": {
          var ls = who(d, token || b.refresh_token); if (ls) { delete d.sessions[ls.s.id]; put(d); }
          return Promise.resolve({ ok: true });
        }
        case route === "POST /api/auth/logout-all": {
          if (needMe()) return needMe();
          var c2 = 0;
          Object.keys(d.sessions).forEach(function (k) { if (d.sessions[k].uid === me.u.id && (!b.keep_current || k !== me.s.id)) { delete d.sessions[k]; c2++; } });
          put(d); return Promise.resolve({ ok: true, sessions_revoked: c2 });
        }
        case route === "GET /api/auth/me": {
          if (needMe()) return needMe();
          return Promise.resolve({ user: userJson(me.u), session: { id: me.s.id, client: me.s.client } });
        }
        case route === "PATCH /api/auth/me": {
          if (needMe()) return needMe();
          if ("display_name" in b) {
            var nn = String(b.display_name || "").trim();
            if (!nn || nn.length > 40) return fail(400, "invalid_name", "Enter a display name up to 40 characters.", "display_name");
            me.u.name = nn;
          }
          if ("riot_id" in b || "riot_region" in b) { var pr = parseRiot(b.riot_id, b.riot_region); if (pr.err) return pr.err; me.u.riot = pr.riot; }
          put(d); return Promise.resolve({ user: userJson(me.u) });
        }
        case route === "DELETE /api/auth/me": {
          if (needMe()) return needMe();
          var du = me.u;
          return checkPw(b.password, du.pw).then(function (ok) {
            if (du.pw && !ok) return fail(400, "bad_password", "Enter your password to delete the account.", "password");
            if (!du.pw && String(b.confirm || "").toUpperCase() !== "DELETE") return fail(400, "confirm_required", "Type DELETE to confirm.", "confirm");
            Object.keys(d.sessions).forEach(function (k) { if (d.sessions[k].uid === du.id) delete d.sessions[k]; });
            delete d.users[du.email]; d.outbox = d.outbox.filter(function (x) { return x.to_email !== du.email; });
            put(d); return { ok: true, deleted: true };
          });
        }
        case route === "GET /api/auth/sessions": {
          if (needMe()) return needMe();
          return Promise.resolve({ sessions: Object.keys(d.sessions).map(function (k) { return d.sessions[k]; }).filter(function (s) { return s.uid === me.u.id; })
            .map(function (s) { return { id: s.id, client: s.client, kind: s.client === "mac" ? "NashMax Capture for Mac" : s.client === "windows" ? "NashMax Capture for Windows" : "Web browser", device_label: s.label + " · this browser only", created_at: s.created, last_seen: s.seen, current: s.id === me.s.id }; }) });
        }
        case !!(m = route.match(/^DELETE \/api\/auth\/sessions\/(.+)$/)): {
          if (needMe()) return needMe();
          var ss = d.sessions[decodeURIComponent(m[1])];
          if (!ss || ss.uid !== me.u.id) return fail(404, "not_found", "That session is already signed out.");
          delete d.sessions[ss.id]; put(d); return Promise.resolve({ ok: true, current: ss.id === me.s.id });
        }
        case route === "GET /api/auth/connections": {
          if (needMe()) return needMe();
          return Promise.resolve(connList(me.u));
        }
        case route === "POST /api/auth/connections": {
          if (needMe()) return needMe();
          if (b.provider === "riot") {
            var cr = parseRiot(b.riot_id, b.riot_region); if (cr.err) return cr.err;
            if (!cr.riot) return fail(400, "invalid_riot_id", "Enter your Riot ID as Name#TAG.", "riot_id");
            me.u.riot = cr.riot; put(d); return Promise.resolve(connList(me.u));
          }
          if (!PROVIDERS[b.provider]) return fail(400, "unknown_provider", "That provider isn't supported.");
          me.u.links = me.u.links || {};
          me.u.links[b.provider] = { username: me.u.name + " (preview)", at: now() };
          put(d); var out = connList(me.u); out.linked = b.provider; return Promise.resolve(out);
        }
        case !!(m = route.match(/^DELETE \/api\/auth\/connections\/(.+)$/)): {
          if (needMe()) return needMe();
          var pv = m[1];
          if (pv === "riot") me.u.riot = null;
          else {
            var count = Object.keys(me.u.links || {}).length + (me.u.pw ? 1 : 0);
            if (count <= 1) return fail(409, "last_method", PROVIDERS[pv] + " is your only way to sign in. Set a password first, then disconnect it.");
            delete me.u.links[pv];
          }
          put(d); return Promise.resolve(connList(me.u));
        }
        case !!(m = route.match(/^POST \/api\/auth\/oauth\/([a-z]+)\/start$/)): {
          var prov = m[1];
          if (!PROVIDERS[prov]) return fail(400, "unknown_provider", "That provider isn't supported.");
          var key = "preview-" + prov + "@nashmax.invalid", pu = d.users[key];
          if (!pu) { pu = d.users[key] = { id: id("pu_"), email: key, name: PROVIDERS[prov] + " player", pw: null, verified: false, riot: null, links: {}, created: now() }; pu.links[prov] = { username: PROVIDERS[prov] + " player (preview)", at: now() }; }
          var so = session(d, pu); so.provider = prov; so.preview = true; put(d); return Promise.resolve(so);
        }
        case route === "POST /api/auth/desktop/authorize":
          return fail(503, "server_required", "Signing in to the desktop app needs the NashMax account server. This page is in preview mode, so nothing could reach the app.");
        default:
          return fail(404, "not_found", "Preview mode doesn't support that yet.");
      }
    }
    return {
      call: call,
      health: function () { return { ok: true, service: "nashmax-auth", mode: "preview", email: "preview", providers: { google: "preview", discord: "preview", twitch: "preview", apple: "preview" }, riot_regions: REGIONS }; },
      outbox: function (email) { var d = db(); return { messages: d.outbox.filter(function (x) { return !email || x.to_email === email; }) }; },
    };
  })();

  /* ------------------------------------------------------------------ header control */
  var TONES = 5;
  function avatar(u, cls) {
    return '<span class="' + (cls || "acct__av") + '" data-tone="' + ((u.avatar_hue || 0) % TONES) + '" aria-hidden="true">' + esc(u.initials || "?") + "</span>";
  }
  var mounted = false;
  function mount() {
    if (mounted || !document.body) return;
    mounted = true;
    if (!document.querySelector("[data-account-slot]")) {
      var bar = document.querySelector(".top__bar");
      if (bar) {
        var slot = document.createElement("div");
        slot.className = "top__acct";
        slot.setAttribute("data-account-slot", "");
        var old = null;
        for (var i = 0; i < bar.children.length; i++) if (bar.children[i].hasAttribute("data-signin")) old = bar.children[i];
        if (old) { old.hidden = true; bar.insertBefore(slot, old); }
        else {
          var menu = null;
          for (var k = 0; k < bar.children.length; k++) if (bar.children[k].classList.contains("menu")) menu = bar.children[k];
          bar.insertBefore(slot, menu);
        }
      }
      document.querySelectorAll(".menu__sheet").forEach(function (sheet) {
        Array.prototype.forEach.call(sheet.children, function (a) { if (a.hasAttribute("data-signin")) a.hidden = true; });
        if (!sheet.querySelector("[data-account-menu]")) {
          var a = document.createElement("a");
          a.setAttribute("data-account-menu", "");
          a.addEventListener("click", function () { var dd = a.closest("details"); if (dd) dd.open = false; });
          sheet.appendChild(a);
        }
      });
    }
    render();
  }
  function render() {
    if (!mounted) return;
    var u = api.user();
    var here = /\/account\/?$/.test(location.pathname);
    var next = here ? "" : "?" + new URLSearchParams({ next: location.pathname + location.search }).toString();
    document.querySelectorAll("[data-account-slot]").forEach(function (slot) {
      var html = u
        ? '<a class="acct acct--in" href="' + esc(accountUrl()) + '"' + (here ? ' aria-current="page"' : "") + ' title="' + esc(u.email || u.display_name) + '">' +
          avatar(u) + '<span class="acct__name">' + esc(u.display_name) + '</span><span class="sr"> · account</span></a>'
        : '<a class="acct acct--out" href="' + esc(accountUrl(next)) + '"' + (here ? ' aria-current="page"' : "") + ">Sign in</a>";
      if (slot.dataset.html !== html) { slot.dataset.html = html; slot.innerHTML = html; }
    });
    document.querySelectorAll("[data-account-menu]").forEach(function (a) {
      a.href = u ? accountUrl() : accountUrl(next);
      a.textContent = u ? "Account · " + u.display_name : "Sign in";
    });
  }

  /* ------------------------------------------------------------------ boot */
  // until the server answers, show what this browser last knew, so the header doesn't flicker
  (function optimistic() {
    var t = readJson(KEY);
    if (t && t.refresh) S.tok = t;
  })();
  var ready = connect().then(function () { render(); return api; }, function () { openGate(); render(); return api; });
  api.ready = ready;

  root.addEventListener("storage", function (e) {
    if (e.key !== KEY) return;
    var before = S.tok;
    S.tok = loadStored();
    schedule();
    emit(S.tok && !before ? "signin" : !S.tok && before ? "signout" : "user");
  });
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && S.tok && S.mode === "server" && S.tok.exp - 60 < now()) refresh().catch(function () {});
  });

  root.NM = root.NM || {};
  root.NM.account = api;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
})(window);
