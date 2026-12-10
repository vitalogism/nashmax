/* Account page controller: every signed-out flow, the desktop app (Mac and Windows) hand-off, and the signed-in account.
   All requests go through NM.account (assets/auth.js). */
(function () {
  "use strict";
  var A = window.NM && NM.account;
  if (!A) return;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = NM.escapeHtml;
  var body = document.body;
  var params = new URLSearchParams(location.search);
  var frag = new URLSearchParams(location.hash.slice(1));

  /* ------------------------------------------------------------------ the desktop app request, if any
     ?app=mac | windows | desktop. "desktop" names the platform with ?platform=, else this browser's OS. */
  var DESKTOP = {
    mac: { name: "NashMax Capture for Mac", device: "Mac", icon: "i-apple" },
    windows: { name: "NashMax Capture for Windows", device: "Windows PC", icon: "i-windows" },
  };
  function platformOf(v) {
    v = String(v || "").toLowerCase();
    return /^(windows|win|win32|win64)$/.test(v) ? "windows" : /^(mac|macos|darwin|osx)$/.test(v) ? "mac" : "";
  }
  // download links (data-dl) follow NASHMAX_CONFIG.downloads; the releases page in the HTML is the fallback
  var DL = (window.NASHMAX_CONFIG && window.NASHMAX_CONFIG.downloads) || {};
  $$("[data-dl]").forEach(function (a) {
    var url = String(DL[a.dataset.dl] || "").trim();
    if (/^https?:\/\/\S+$/i.test(url)) a.href = url;
  });

  var APP = (function () {
    var app = String(params.get("app") || "").toLowerCase();
    var platform = platformOf(app) || (app === "desktop" ? platformOf(params.get("platform")) || (/Windows/.test(navigator.userAgent) ? "windows" : "mac") : "");
    if (!platform) return null;
    return {
      platform: platform,
      name: DESKTOP[platform].name,
      state: params.get("state") || "",
      code_challenge: params.get("code_challenge") || "",
      code_challenge_method: params.get("code_challenge_method") || "S256",
      redirect_uri: params.get("redirect_uri") || "nashmax://auth/callback",
      device_label: (params.get("device") || params.get("device_label") || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 40),
    };
  })();
  var APP_OK = !!APP && APP.state.length >= 8 && /^[A-Za-z0-9_-]{43}$/.test(APP.code_challenge) && APP.code_challenge_method === "S256" && APP.redirect_uri === "nashmax://auth/callback";

  // where to go after signing in: a path on this site only
  var NEXT = (function () {
    var n = params.get("next") || "";
    return /^\/(?!\/)[^\s]*$/.test(n) && !/^\/account\/?(\?|$)/.test(n) ? n : "";
  })();

  /* ------------------------------------------------------------------ small pieces */
  var toastT;
  function toast(text, bad) {
    var t = $("[data-toast]");
    t.textContent = text; t.classList.toggle("is-err", !!bad); t.hidden = false;
    t.style.animation = "none"; void t.offsetWidth; t.style.animation = "";
    clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 3600);
  }
  function busy(btn, on) { if (!btn) return; btn.disabled = on; if (on) btn.setAttribute("aria-busy", "true"); else btn.removeAttribute("aria-busy"); }
  function clearErrors(scope) {
    $$(".f[aria-invalid]", scope).forEach(function (f) { f.removeAttribute("aria-invalid"); });
    $$(".f__err", scope).forEach(function (e) { e.remove(); });
  }
  function fieldError(form, err, fallback) {
    clearErrors(form);
    var input = err.field && form.querySelector('[name="' + err.field + '"]');
    var label = input && input.closest(".f");
    if (label && !label.hidden && !(label.closest("[hidden]"))) {
      label.setAttribute("aria-invalid", "true");
      var p = document.createElement("p"); p.className = "f__err"; p.textContent = err.message; p.id = "err-" + err.field + "-" + Math.random().toString(36).slice(2, 6);
      label.appendChild(p);
      input.setAttribute("aria-describedby", p.id);
      input.focus();
      return true;
    }
    if (fallback) { fallback.textContent = err.message; fallback.hidden = false; fallback.classList.add("is-err"); }
    return false;
  }
  function wireClear(form) {
    form.addEventListener("input", function (e) {
      var f = e.target.closest(".f");
      if (f && f.hasAttribute("aria-invalid")) { f.removeAttribute("aria-invalid"); var x = f.querySelector(".f__err"); if (x) x.remove(); }
    });
  }
  function ago(ts) {
    var s = Math.max(0, Math.floor(Date.now() / 1000) - ts);
    if (s < 90) return "active now";
    if (s < 3600) return "active " + Math.round(s / 60) + " min ago";
    if (s < 86400) return "active " + Math.round(s / 3600) + " h ago";
    var d = Math.round(s / 86400);
    return d < 30 ? "active " + d + (d === 1 ? " day ago" : " days ago") : "active " + new Date(ts * 1000).toLocaleDateString();
  }
  function avatar(el, u) {
    el.dataset.tone = String((u.avatar_hue || 0) % 5);
    el.textContent = u.initials || "?";
  }
  function devText(dev) {
    if (!dev) return "";
    return dev.code ? dev.code : dev.note || "";
  }
  function showDev(box, dev, target) {
    if (!box) return;
    if (!dev) { box.hidden = true; return; }
    var preview = A.mode() === "preview";
    $("[data-devcode-lbl]", box).textContent = (preview ? "Preview" : "Dev server") + " · email to " + (dev.to || "you") + " not sent";
    var code = $("[data-devcode-code]", box);
    code.textContent = devText(dev);
    code.classList.toggle("is-note", !dev.code);
    var use = $("[data-devcode-use]", box);
    use.hidden = !dev.code;
    use.onclick = function () {
      var inp = target && target();
      if (inp) { inp.value = dev.code; inp.dispatchEvent(new Event("input", { bubbles: true })); inp.focus(); }
    };
    box.hidden = false;
  }
  function cleanUrl(keepApp) {
    var q = new URLSearchParams();
    if (keepApp && APP) ["app", "platform", "state", "code_challenge", "code_challenge_method", "redirect_uri", "device", "device_label"].forEach(function (k) { if (params.get(k)) q.set(k, params.get(k)); });
    if (NEXT) q.set("next", NEXT);
    var s = q.toString();
    history.replaceState(null, "", location.pathname + (s ? "?" + s : ""));
  }
  function returnUrl() { return location.href.split("#")[0]; }
  function eyes(scope) {
    $$("[data-eye]", scope).forEach(function (b) {
      if (b.dataset.wired) return; b.dataset.wired = "1";
      b.addEventListener("click", function () {
        var i = b.parentNode.querySelector("input"), show = i.type === "password";
        i.type = show ? "text" : "password";
        b.setAttribute("aria-label", show ? "Hide password" : "Show password");
        b.querySelector("use").setAttribute("href", "../assets/brand/sprite.svg#" + (show ? "i-eye-off" : "i-eye"));
      });
    });
  }
  var METER_T = ["10 or more characters", "", "Fair", "Strong", "Very strong"];
  function meters(scope) {
    $$("[data-meter]", scope).forEach(function (m) {
      var input = document.querySelector('[aria-describedby~="' + m.id + '"]');
      if (!input || input.dataset.meterWired) return; input.dataset.meterWired = "1";
      var form = input.form;
      input.addEventListener("input", function () {
        var email = form && form.email ? form.email.value : ((A.user() || {}).email || "");
        var sc = A.passwordScore(input.value, email);
        m.dataset.score = String(sc);
        $(".meter__t", m).textContent = sc === 1 ? A.passwordProblem(input.value, email) : METER_T[sc];
      });
    });
  }
  function regions(sel) {
    var h = A.health() || {}, r = h.riot_regions || {};
    var cur = sel.value;
    sel.innerHTML = '<option value="">Choose region</option>' + Object.keys(r).map(function (k) { return '<option value="' + k + '">' + esc(r[k]) + " (" + k + ")</option>"; }).join("");
    if (cur) sel.value = cur;
  }

  /* ------------------------------------------------------------------ views */
  var dunes = null;
  function show(v, focus) {
    body.dataset.view = v;
    $$("[data-v]").forEach(function (el) { el.hidden = el.dataset.v !== v; });
    if (v === "auth" && !dunes && window.Dune) {
      try {
        dunes = Dune.field($("[data-dunes]"), { preset: "backlit", horizon: 0.32, bottom: 1.06, ridges: 46, step: 3, amp: 0.12, lift: 0.34,
          speed: 0.3, swell: 0.12, dot: 1, grain: 0.4, probs: [0.31, 0.2, 0.15, 0.11, 0.08, 0.06, 0.05, 0.04] }, 30);
      } catch (e) { dunes = false; }
    }
    if (focus) { var h = $('[data-v="' + v + '"] [tabindex="-1"]'); if (h) h.focus({ preventScroll: true }); }
    window.scrollTo(0, 0);
  }

  /* ------------------------------------------------------------------ signed out: modes */
  var TITLES = {
    signin: "Sign <em>in</em>", signup: "Join <em>NashMax</em>", magic: "Sign in by <em>email</em>",
    forgot: "New <em>password</em>", reset: "New <em>password</em>", working: "One <em>moment</em>",
  };
  var mode = "signin";
  function setMode(m, opts) {
    opts = opts || {};
    mode = m;
    var tabbed = m === "signin" || m === "signup";
    $("[data-seg]").hidden = !tabbed;
    $("[data-providers]").hidden = !tabbed || !$$(".prov").some(function (b) { return !b.hidden; });
    $("[data-or]").hidden = $("[data-providers]").hidden;
    $$("[data-mode-tab]").forEach(function (t) { t.setAttribute("aria-selected", String(t.dataset.modeTab === m)); });
    $$("[data-mode]").forEach(function (f) { f.hidden = f.dataset.mode !== m; });
    $("[data-title]").innerHTML = TITLES[m];
    if (!opts.keepErr) { $("[data-panel-err]").hidden = true; }
    if (!opts.keepDev) $("[data-panel] [data-devcode]").hidden = true;
    var form = $('[data-mode="' + m + '"]');
    clearErrors(form);
    if (m === "magic" || m === "forgot") {
      $("[data-codebox]", form).hidden = true;
      var b = $('button[type="submit"]', form);
      b.textContent = m === "magic" ? "Email me a code" : "Send reset code";
    }
    // carry the email between forms
    var email = opts.email || lastEmail;
    if (email && form && form.email && !form.email.value) form.email.value = email;
    if (opts.focus !== false && form) {
      var first = $$("input", form).filter(function (i) { return !i.closest("[hidden]") && !i.value; })[0];
      if (first && window.matchMedia("(min-width: 881px)").matches) first.focus({ preventScroll: true });
    }
  }
  var lastEmail = params.get("email") || "";
  function panelError(err) { var p = $("[data-panel-err]"); p.textContent = err.message; p.hidden = false; }

  function afterSignIn(how) {
    lastEmail = "";
    if (APP) { cleanUrl(true); showMac(); return; }
    if (NEXT) { location.href = NEXT; return; }
    cleanUrl(false);
    showDash(true);
    if (how) toast(how);
  }

  // provider buttons
  $$(".prov").forEach(function (b) {
    b.addEventListener("click", function () {
      var p = b.dataset.provider;
      busy(b, true);
      A.oauthStart(p, returnUrl()).then(function (r) {
        if (r.access_token) { afterSignIn("Signed in with " + A.providers[p] + " (preview)"); return; }
        location.href = r.authorize_url;
      }, function (e) { busy(b, false); panelError(e); });
    });
  });
  function providerNote() {
    var h = A.health() || {}, st = h.providers || {}, sandbox = [];
    $$(".prov").forEach(function (b) {
      var s = st[b.dataset.provider];
      b.hidden = s === "off";
      if (s === "sandbox") sandbox.push(A.providers[b.dataset.provider]);
    });
    var note = $("[data-providers-note]");
    if (A.mode() === "preview") { note.innerHTML = "<b>Preview</b> · these sign you in to a test account kept in this browser."; note.hidden = false; }
    else if (sandbox.length) { note.innerHTML = "<b>Dev server</b> · " + esc(sandbox.join(", ")) + " open a local sandbox sign-in until their client IDs are set."; note.hidden = false; }
    else note.hidden = true;
  }

  $$("[data-mode-tab]").forEach(function (t) { t.addEventListener("click", function () { setMode(t.dataset.modeTab); }); });
  $("[data-seg]").addEventListener("keydown", function (e) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    var next = mode === "signin" ? "signup" : "signin";
    setMode(next); $('[data-mode-tab="' + next + '"]').focus();
  });
  $$("[data-goto]").forEach(function (b) {
    b.addEventListener("click", function () {
      var f = b.closest("form"); if (f && f.email && f.email.value) lastEmail = f.email.value;
      setMode(b.dataset.goto, { email: lastEmail });
    });
  });

  // sign in
  var fSignin = $('[data-mode="signin"]');
  fSignin.addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = $('button[type="submit"]', fSignin), email = fSignin.email.value.trim();
    if (!email) return fieldError(fSignin, { field: "email", message: "Enter your email." });
    if (!fSignin.password.value) return fieldError(fSignin, { field: "password", message: "Enter your password." });
    busy(btn, true);
    A.login({ email: email, password: fSignin.password.value }).then(function () { fSignin.password.value = ""; afterSignIn(); },
      function (err) { lastEmail = email; if (!fieldError(fSignin, err)) panelError(err); fSignin.password.select(); })
      .then(function () { busy(btn, false); });
  });

  // create account
  var fSignup = $('[data-mode="signup"]');
  fSignup.addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = $('button[type="submit"]', fSignup);
    var b = { display_name: fSignup.display_name.value.trim(), email: fSignup.email.value.trim(), password: fSignup.password.value,
      riot_id: fSignup.riot_id.value.trim(), riot_region: fSignup.riot_region.value };
    if (!b.display_name) return fieldError(fSignup, { field: "display_name", message: "Enter a display name." });
    if (!b.email) return fieldError(fSignup, { field: "email", message: "Enter your email." });
    var prob = A.passwordProblem(b.password, b.email);
    if (prob) return fieldError(fSignup, { field: "password", message: prob });
    if (b.riot_id && !b.riot_region) return fieldError(fSignup, { field: "riot_region", message: "Choose your Riot region." });
    busy(btn, true);
    A.register(b).then(function (res) {
      fSignup.reset(); $("div[data-meter]", fSignup).removeAttribute("data-score");
      showVerify(res.user.email, res.dev);
    }, function (err) { if (!fieldError(fSignup, err)) panelError(err); }).then(function () { busy(btn, false); });
  });

  // magic code: request, then verify
  var fMagic = $('[data-mode="magic"]');
  fMagic.addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = $('button[type="submit"]', fMagic), box = $("[data-codebox]", fMagic), email = fMagic.email.value.trim();
    if (!email) return fieldError(fMagic, { field: "email", message: "Enter your email." });
    busy(btn, true);
    var p = box.hidden
      ? A.magicRequest(email).then(function (res) {
          box.hidden = false; btn.textContent = "Sign in";
          showDev($("[data-panel] [data-devcode]"), res.dev, function () { return fMagic.code; });
          toast("Code sent to " + email);
          fMagic.code.focus();
        })
      : A.magicVerify({ email: email, code: fMagic.code.value }).then(function () { fMagic.code.value = ""; afterSignIn(); });
    p.catch(function (err) { if (!fieldError(fMagic, err)) panelError(err); }).then(function () { busy(btn, false); });
  });

  // forgot: request a code, then code + new password
  var fForgot = $('[data-mode="forgot"]');
  fForgot.addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = $('button[type="submit"]', fForgot), box = $("[data-codebox]", fForgot), email = fForgot.email.value.trim();
    if (!email) return fieldError(fForgot, { field: "email", message: "Enter your email." });
    if (!box.hidden) {
      var prob = A.passwordProblem(fForgot.password.value, email);
      if (prob) return fieldError(fForgot, { field: "password", message: prob });
    }
    busy(btn, true);
    var p = box.hidden
      ? A.forgotPassword(email).then(function (res) {
          box.hidden = false; btn.textContent = "Set new password";
          showDev($("[data-panel] [data-devcode]"), res.dev, function () { return fForgot.code; });
          toast("Reset code sent to " + email);
          fForgot.code.focus();
        })
      : A.resetPassword({ email: email, code: fForgot.code.value, password: fForgot.password.value }).then(function () {
          fForgot.reset(); afterSignIn("Password changed. Your other devices are signed out.");
        });
    p.catch(function (err) { if (!fieldError(fForgot, err)) panelError(err); }).then(function () { busy(btn, false); });
  });

  // reset from an emailed link
  var fReset = $('[data-mode="reset"]'), resetToken = null;
  fReset.addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = $('button[type="submit"]', fReset);
    var prob = A.passwordProblem(fReset.password.value, lastEmail);
    if (prob) return fieldError(fReset, { field: "password", message: prob });
    busy(btn, true);
    A.resetPassword({ token: resetToken, email: lastEmail, password: fReset.password.value }).then(function () {
      fReset.reset(); afterSignIn("Password changed. Your other devices are signed out.");
    }, function (err) {
      if (err.code === "code_expired") { setMode("forgot", { email: lastEmail }); panelError({ message: "That reset link expired or was already used. Ask for a new code." }); }
      else if (!fieldError(fReset, err)) panelError(err);
    }).then(function () { busy(btn, false); });
  });

  /* ------------------------------------------------------------------ check your email */
  var verifyDev = null;
  function showVerify(email, dev) {
    $("[data-verify-email]").textContent = email;
    show("verify", true);
    verifyDev = dev;
    showDev($('[data-v="verify"] [data-devcode]'), dev, function () { return $("[data-verify-form]").code; });
  }
  var fVerify = $("[data-verify-form]");
  fVerify.addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = $('button[type="submit"]', fVerify), err = $("[data-verify-err]");
    err.hidden = true; busy(btn, true);
    A.verifyEmail({ code: fVerify.code.value }).then(function () { fVerify.reset(); afterSignIn("Email confirmed"); },
      function (e2) { if (!fieldError(fVerify, e2)) { err.textContent = e2.message; err.hidden = false; } }).then(function () { busy(btn, false); });
  });
  $$("[data-resend]").forEach(function (b) {
    b.addEventListener("click", function () {
      busy(b, true);
      A.resendVerification().then(function (res) {
        toast(res.already_verified ? "Your email is already confirmed" : "New code sent");
        if (body.dataset.view === "verify") showDev($('[data-v="verify"] [data-devcode]'), res.dev, function () { return fVerify.code; });
        else if (res.dev) { var d = $("[data-verifybar-dev]"); d.textContent = (A.mode() === "preview" ? "Preview" : "Dev server") + " · email not sent · code " + (res.dev.code || "–"); d.hidden = false; }
        if (res.already_verified) A.me().then(function () { renderIdent(); });
      }, function (e) { toast(e.message, true); }).then(function () { busy(b, false); });
    });
  });
  $("[data-skip-verify]").addEventListener("click", function () { afterSignIn(); });

  /* ------------------------------------------------------------------ Mac app hand-off */
  var macTimer = null;
  function macStep(step) {
    $(".mac").dataset.step = step;
    $$("[data-mac-step]").forEach(function (el) { el.hidden = el.dataset.macStep !== step; });
  }
  function showMac() {
    show("mac", true);
    var u = A.user();
    if (!APP_OK) { macStep("bad"); return; }
    if (!u) { showAuth(); return; }
    avatar($("[data-mac-av]"), u);
    $("[data-mac-device]").textContent = APP.device_label ? " on “" + APP.device_label + "”" : "";
    appNames();
    $("[data-mac-who]").innerHTML = '<span class="av av--md" data-tone="' + ((u.avatar_hue || 0) % 5) + '">' + esc(u.initials) + "</span><div><b>" + esc(u.display_name) + "</b><span>" + esc(u.email || "No email on this account") + "</span></div>";
    $("[data-mac-err]").hidden = true;
    macStep("ask");
  }
  $("[data-mac-allow]").addEventListener("click", function () {
    var btn = this, err = $("[data-mac-err]");
    busy(btn, true); err.hidden = true;
    A.desktopAuthorize({ code_challenge: APP.code_challenge, code_challenge_method: "S256", state: APP.state, redirect_uri: APP.redirect_uri, device_label: APP.device_label || DESKTOP[APP.platform].device, platform: APP.platform, client: APP.platform })
      .then(function (res) {
        $("[data-mac-code]").textContent = res.code;
        $("[data-mac-open]").href = res.redirect;
        $("[data-mac-title]").textContent = "Approved";
        macStep("done");
        NM.wireCopy($('[data-mac-step="done"]'));
        var end = Date.now() + res.expires_in * 1000;
        clearInterval(macTimer);
        var tick = function () {
          var left = Math.max(0, Math.round((end - Date.now()) / 1000));
          $("[data-mac-ttl]").textContent = left ? "Works once, for " + Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0") : "This code expired. Start sign-in again from the app.";
          if (!left) { clearInterval(macTimer); $("[data-mac-code]").style.opacity = ".4"; $("[data-mac-open]").hidden = true; }
        };
        tick(); macTimer = setInterval(tick, 1000);
        // hand the code to the app; the copyable code stays as the fallback
        setTimeout(function () { location.href = res.redirect; }, 350);
      }, function (e) { err.textContent = e.message; err.hidden = false; })
      .then(function () { busy(btn, false); });
  });
  $("[data-mac-cancel]").addEventListener("click", function () {
    macStep("cancelled");
    $("[data-mac-title]").textContent = "Cancelled";
    if (APP_OK) location.href = APP.redirect_uri + "?" + new URLSearchParams({ error: "access_denied", state: APP.state }).toString();
  });
  $("[data-mac-switch]").addEventListener("click", function () { A.signOut().then(function () { showAuth(); }); });

  // the app's name and OS mark wherever the hand-off mentions it
  function appNames() {
    $$("[data-app-name]").forEach(function (el) { el.textContent = APP.name; });
    $$("[data-app-os]").forEach(function (el) { el.setAttribute("href", "../assets/brand/sprite.svg#" + DESKTOP[APP.platform].icon); });
  }

  /* ------------------------------------------------------------------ signed in: the account */
  function showAuth(m) {
    show("auth", true);
    var ask = $("[data-appask]");
    ask.hidden = !(APP && APP_OK);
    if (APP) { $("[data-appask-device]").textContent = APP.device_label ? " on “" + APP.device_label + "”" : ""; appNames(); }
    providerNote();
    setMode(m || "signin", { keepErr: true });
  }

  function renderIdent() {
    var u = A.user();
    if (!u) return;
    avatar($("[data-me-av]"), u);
    $("[data-me-name]").textContent = u.display_name;
    $("[data-me-email]").textContent = u.email || "No email";
    var st = $("[data-me-state]");
    st.textContent = !u.email ? "" : u.email_verified ? "Email confirmed" : "Email not confirmed";
    st.className = "ident__state " + (u.email_verified ? "is-ok" : "is-warn");
    st.hidden = !u.email;
    var bar = $("[data-verifybar]");
    bar.hidden = !u.email || u.email_verified;
    $("[data-verifybar-email]").textContent = u.email || "";
    $("[data-plan]").textContent = (u.plan && u.plan.name) || "Free";
    // profile form, unless it has unsaved edits
    var f = $("[data-profile]");
    if (!f.dataset.dirty) {
      f.display_name.value = u.display_name;
      f.email.value = u.email || "";
      f.riot_id.value = u.riot ? u.riot.riot_id : "";
      f.riot_region.value = u.riot ? u.riot.region : "";
      $('button[type="submit"]', f).disabled = true;
    }
    $$("[data-username]").forEach(function (i) { i.value = u.email || ""; });
    // password
    $("[data-pw-state]").textContent = u.has_password ? "Set. Changing it signs out your other devices." : "No password yet. You sign in with an email code or a connected account.";
    $("[data-pw-open]").textContent = u.has_password ? "Change password" : "Set a password";
    $("[data-pw-current]").hidden = !u.has_password;
    $("[data-del-pw]").hidden = !u.has_password;
    $("[data-del-confirm]").hidden = !!u.has_password;
  }

  function showDash(focus) {
    show("dash", focus);
    renderIdent();
    loadConnections();
    loadSessions();
  }

  // profile
  var fProfile = $("[data-profile]");
  wireClear(fProfile);
  fProfile.addEventListener("input", function () { fProfile.dataset.dirty = "1"; $('button[type="submit"]', fProfile).disabled = false; $("[data-profile-msg]").textContent = ""; });
  fProfile.addEventListener("change", function () { fProfile.dataset.dirty = "1"; $('button[type="submit"]', fProfile).disabled = false; });
  fProfile.addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = $('button[type="submit"]', fProfile), msg = $("[data-profile-msg]");
    var b = { display_name: fProfile.display_name.value.trim(), riot_id: fProfile.riot_id.value.trim(), riot_region: fProfile.riot_region.value };
    if (!b.display_name) return fieldError(fProfile, { field: "display_name", message: "Enter a display name." });
    if (b.riot_id && !b.riot_region) return fieldError(fProfile, { field: "riot_region", message: "Choose your Riot region." });
    if (!b.riot_id) b.riot_region = "";
    busy(btn, true); msg.textContent = ""; msg.className = "msg";
    A.updateProfile(b).then(function () {
      delete fProfile.dataset.dirty; renderIdent();
      msg.textContent = "Saved"; msg.className = "msg is-ok";
    }, function (err) { if (!fieldError(fProfile, err, msg)) {} btn.disabled = false; }).then(function () { btn.removeAttribute("aria-busy"); });
  });

  // connected accounts
  var PICON = { google: "#p-google", discord: "#p-discord", twitch: "#p-twitch", apple: "#p-apple" };
  var PCOLOR = { discord: "#8f98ff", twitch: "#a970ff" };
  function loadConnections() {
    var list = $("[data-conns]");
    return A.connections().then(function (r) {
      var rows = r.connections.filter(function (c) { return PICON[c.provider] && c.status !== "off"; });
      list.innerHTML = rows.map(function (c) {
        var state = c.linked
          ? '<span><span class="is-on">Connected' + (c.username ? " as " + esc(c.username) : "") + "</span>" + (c.sandbox ? ' · <span class="is-sbx">' + (A.mode() === "preview" ? "preview" : "sandbox") + "</span>" : "") + "</span>"
          : "<span>Not connected" + (c.status === "sandbox" ? ' · <span class="is-sbx">sandbox</span>' : "") + "</span>";
        return '<li class="row"><span class="row__ic"><svg aria-hidden="true"' + (PCOLOR[c.provider] ? ' style="color:' + PCOLOR[c.provider] + '"' : "") + '><use href="' + PICON[c.provider] + '"/></svg></span>' +
          '<div class="row__t"><b>' + esc(c.name) + "</b>" + state + "</div>" +
          '<button type="button" class="alt" data-conn="' + c.provider + '" data-linked="' + (c.linked ? 1 : 0) + '">' + (c.linked ? "Disconnect" : "Connect") + "</button></li>";
      }).join("");
      $$("[data-conn]", list).forEach(function (b) {
        b.setAttribute("aria-label", (b.dataset.linked === "1" ? "Disconnect " : "Connect ") + A.providers[b.dataset.conn]);
        b.addEventListener("click", function () { toggleConn(b); });
      });
    }, function (e) { list.innerHTML = '<li class="rows__empty">' + esc(e.message) + "</li>"; });
  }
  function toggleConn(b) {
    var p = b.dataset.conn, name = A.providers[p], msg = $("[data-conn-msg]");
    msg.textContent = ""; msg.className = "msg"; busy(b, true);
    if (b.dataset.linked === "1") {
      A.disconnect(p).then(function () { toast(name + " disconnected"); loadConnections(); },
        function (e) { msg.textContent = e.message; msg.className = "msg is-err"; busy(b, false); });
    } else {
      A.connect(p).then(function (r) {
        if (r.authorize_url) { location.href = r.authorize_url; return; }
        toast(name + " connected (preview)"); loadConnections();
      }, function (e) { msg.textContent = e.message; msg.className = "msg is-err"; busy(b, false); });
    }
  }

  // password
  var fPw = $("[data-pw-form]");
  wireClear(fPw);
  $("[data-pw-open]").addEventListener("click", function () {
    fPw.hidden = false; $("[data-pw-row]").hidden = true;
    var first = $$("input", fPw).filter(function (i) { return !i.closest("[hidden]"); })[0]; if (first) first.focus();
  });
  $("[data-pw-cancel]").addEventListener("click", function () { fPw.reset(); clearErrors(fPw); fPw.hidden = true; $("[data-pw-row]").hidden = false; $("div[data-meter]", fPw).removeAttribute("data-score"); });
  fPw.addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = $('button[type="submit"]', fPw), u = A.user() || {};
    if (u.has_password && !fPw.current_password.value) return fieldError(fPw, { field: "current_password", message: "Enter your current password." });
    var prob = A.passwordProblem(fPw.new_password.value, u.email);
    if (prob) return fieldError(fPw, { field: "new_password", message: prob });
    busy(btn, true);
    A.changePassword({ current_password: fPw.current_password.value, new_password: fPw.new_password.value }).then(function (r) {
      fPw.reset(); fPw.hidden = true; $("[data-pw-row]").hidden = false; $("div[data-meter]", fPw).removeAttribute("data-score");
      renderIdent(); loadSessions();
      toast(r.sessions_revoked ? "Password saved. " + r.sessions_revoked + (r.sessions_revoked === 1 ? " other session" : " other sessions") + " signed out." : "Password saved");
    }, function (err) { fieldError(fPw, err, $("[data-pw-msg]")); }).then(function () { busy(btn, false); });
  });

  // sessions
  function loadSessions() {
    var list = $("[data-sessions]");
    return A.sessions().then(function (r) {
      var n = function (k) { return r.sessions.filter(function (s) { return s.client === k; }).length; };
      var macs = n("mac"), wins = n("windows"), parts = [];
      if (macs) parts.push(macs + (macs === 1 ? " Mac" : " Macs"));
      if (wins) parts.push(wins + (wins === 1 ? " Windows PC" : " Windows PCs"));
      $("[data-macapp-state]").textContent = parts.length ? "Signed in on " + parts.join(" and ") + "." : "Not signed in on desktop yet. Install it, then choose Sign in.";
      $("[data-macapp-dl]").hidden = !!parts.length;
      $("[data-signout-others]").hidden = r.sessions.length < 2;
      list.innerHTML = r.sessions.map(function (s) {
        var app = DESKTOP[s.client];
        return '<li class="row"><span class="row__ic"><svg class="ico" aria-hidden="true"><use href="' + (app ? "../assets/brand/sprite.svg#" + app.icon : "#i-globe") + '"/></svg></span>' +
          '<div class="row__t"><b>' + esc(s.device_label) + "</b><span>" + esc(s.kind) + " · " + (s.current ? '<span class="is-here">this browser</span>' : esc(ago(s.last_seen))) + "</span></div>" +
          '<button type="button" class="alt" data-sess="' + esc(s.id) + '" data-current="' + (s.current ? 1 : 0) + '" aria-label="Sign out ' + esc(s.device_label) + '">Sign out</button></li>';
      }).join("") || '<li class="rows__empty">No active sessions.</li>';
      $$("[data-sess]", list).forEach(function (b) {
        b.addEventListener("click", function () {
          busy(b, true);
          A.revokeSession(b.dataset.sess).then(function (res) {
            if (res.current) { showAuth(); toast("Signed out"); return; }
            toast("Session signed out"); loadSessions();
          }, function (e) { $("[data-sess-msg]").textContent = e.message; busy(b, false); });
        });
      });
    }, function (e) { list.innerHTML = '<li class="rows__empty">' + esc(e.message) + "</li>"; });
  }
  $("[data-signout-others]").addEventListener("click", function () {
    var b = this; busy(b, true);
    A.signOutEverywhere(true).then(function (r) { toast(r.sessions_revoked + (r.sessions_revoked === 1 ? " session" : " sessions") + " signed out"); loadSessions(); },
      function (e) { toast(e.message, true); }).then(function () { busy(b, false); });
  });

  // the email bar
  var fBar = $("[data-verifybar]");
  fBar.addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = $('button[type="submit"]', fBar);
    busy(btn, true);
    A.verifyEmail({ code: fBar.code.value }).then(function () { fBar.reset(); $("[data-verifybar-dev]").hidden = true; renderIdent(); toast("Email confirmed"); },
      function (err) { toast(err.message, true); fBar.code.select(); }).then(function () { busy(btn, false); });
  });

  // sign out, delete
  $("[data-signout]").addEventListener("click", function () { A.signOut().then(function () { showAuth(); toast("Signed out"); }); });
  var fDel = $("[data-del-form]");
  $("[data-del-open]").addEventListener("click", function () { fDel.hidden = false; this.hidden = true; var i = $$("input", fDel).filter(function (x) { return !x.closest("[hidden]"); })[0]; if (i) i.focus(); });
  $("[data-del-cancel]").addEventListener("click", function () { fDel.reset(); fDel.hidden = true; $("[data-del-open]").hidden = false; $("[data-del-msg]").hidden = true; clearErrors(fDel); });
  fDel.addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = $('button[type="submit"]', fDel), u = A.user() || {};
    var b = u.has_password ? { password: fDel.password.value } : { confirm: fDel.confirm.value };
    busy(btn, true);
    A.deleteAccount(b).then(function () { show("deleted", true); },
      function (err) { fieldError(fDel, err, $("[data-del-msg]")); busy(btn, false); });
  });

  /* ------------------------------------------------------------------ live changes from other tabs */
  A.on(function (type) {
    var v = body.dataset.view;
    if ((type === "signout" || type === "expired") && (v === "dash" || v === "mac")) { if (v === "mac" && !APP) return; showAuth(); toast(type === "expired" ? "Your session ended. Sign in again." : "You were signed out"); }
    else if (type === "signin" && v === "auth" && mode !== "working" && A.user()) { afterSignIn(); }
    else if (type === "user" && v === "dash") renderIdent();
  });

  /* ------------------------------------------------------------------ boot */
  [fSignin, fSignup, fMagic, fForgot, fReset, fVerify].forEach(wireClear);
  eyes(document); meters(document);
  $$(".code-in").forEach(function (i) { i.addEventListener("input", function () { var v = i.value.replace(/[^\d]/g, "").slice(0, 6); if (i.value !== v) i.value = v; }); });

  A.ready.then(function () {
    $("[data-preview-note]").hidden = A.mode() !== "preview";
    $$("[data-regions]").forEach(regions);
    providerNote();

    var flow = params.get("flow"), token = params.get("token");
    if (frag.get("nm_oauth")) {
      history.replaceState(null, "", location.pathname + location.search);
      showAuth("working");
      return A.oauthComplete(frag.get("nm_oauth")).then(function (r) { afterSignIn("Signed in with " + (A.providers[r.provider] || "your account")); },
        function (e) { setMode("signin"); panelError(e); });
    }
    if (frag.get("nm_oauth_error")) {
      history.replaceState(null, "", location.pathname + location.search);
      if (A.signedIn() && !APP) { showDash(); toast(frag.get("nm_oauth_error"), true); return; }
      showAuth(); panelError({ message: frag.get("nm_oauth_error") });
      return;
    }
    if (frag.get("nm_linked")) {
      history.replaceState(null, "", location.pathname + location.search);
      setTimeout(function () { toast((A.providers[frag.get("nm_linked")] || "Account") + " connected"); }, 300);
    }
    if (flow && token) {
      lastEmail = params.get("email") || "";
      if (flow === "reset") {
        cleanUrl(true); resetToken = token; showAuth("reset");
        $('[data-mode="reset"] [data-username]').value = lastEmail;
        $("[data-reset-email]").textContent = lastEmail || "your account";
        return;
      }
      showAuth("working");
      $("[data-working-text]").textContent = flow === "magic" ? "Signing you in…" : "Confirming your email…";
      cleanUrl(true);
      if (flow === "magic") {
        return A.magicVerify({ token: token }).then(function () { afterSignIn("Signed in"); },
          function (e) { setMode("magic", { email: lastEmail }); panelError(e); });
      }
      if (flow === "verify") {
        return A.verifyEmail({ token: token }).then(function () {
          if (A.signedIn()) { A.me().catch(function () {}).then(function () { afterSignIn("Email confirmed"); }); }
          else { setMode("signin", { email: lastEmail }); toast("Email confirmed. Sign in to continue."); }
        }, function (e) { if (A.signedIn()) { showDash(); toast(e.message, true); } else { setMode("signin"); panelError(e); } });
      }
    }
    if (APP) { if (A.signedIn()) showMac(); else showAuth(); return; }
    if (A.signedIn()) showDash(); else showAuth(params.get("mode") === "signup" ? "signup" : "signin");
  });
})();
