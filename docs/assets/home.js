/* Home page: the dune field, the review chart, the widgets. Everything numeric here is sample data. */
(function () {
  "use strict";
  var S = window.NM_SAMPLE;

  /* Desktop app downloads: every data-dl link takes its address from NASHMAX_CONFIG.downloads.
     A missing config or a non-http(s) value leaves the releases page written in the HTML. */
  var dls = (window.NASHMAX_CONFIG && window.NASHMAX_CONFIG.downloads) || {};
  document.querySelectorAll("[data-dl]").forEach(function (a) {
    var url = String(dls[a.dataset.dl] || "").trim();
    if (/^https?:\/\/\S+$/i.test(url)) a.href = url;
  });

  /* Capture band: lead with the visitor's own OS (Windows when it can't tell), keep the other one
     a click away, and slide the app windows up out of the marquee when it scrolls in. */
  var cap = document.querySelector("[data-cap]");
  if (cap) {
    var uad = navigator.userAgentData, plat = ((uad && uad.platform) || navigator.platform || "").toLowerCase(), ua = navigator.userAgent;
    var touch = (navigator.maxTouchPoints || 0) > 1;
    var phone = (uad && uad.mobile) || /iphone|ipad|ipod|android/i.test(ua) || (/mac/.test(plat) && touch);
    var os = phone ? "" : /mac/.test(plat) || (!plat && /Macintosh/.test(ua)) ? "mac" : /win/.test(plat) || /Windows/.test(ua) ? "windows" : "";
    cap.dataset.os = os || "other";
    cap.querySelectorAll(".cap__btn").forEach(function (b) { b.classList.toggle("is-primary", b.dataset.dl === (os || "windows")); });
    var note = cap.querySelector("[data-cap-note]");
    if (note && phone) note.textContent = "Desktop app · open on your PC or Mac";

    var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!still && "IntersectionObserver" in window) {
      cap.classList.add("is-pre");
      var io = new IntersectionObserver(function (es) {
        if (es[0].isIntersecting) { cap.classList.add("is-in"); io.disconnect(); }
      }, { threshold: 0.2 });
      io.observe(cap);
    }
  }

  /* Hero: the dune field at arcade night, pink far ridges to cyan in front (drawn in a worker). */
  var hero = document.querySelector("[data-dunes]");
  if (hero) Dune.field(hero, {
    preset: "arcade", horizon: 0.55, bottom: 1.1, ridges: 72, step: 3, amp: 0.2, lift: 0.55, speed: 0.42, swell: 0.16,
    dot: 1.05, grain: 0.5, probs: S[1].probs, tall: { horizon: 0.6, ridges: 54, step: 2.8, amp: 0.15 },
  }, 30);

  /* PLAY, hatched by hand and re-inked a few times a second. */
  document.querySelectorAll("[data-hatch]").forEach(function (el) {
    var fs = parseFloat(getComputedStyle(el).fontSize);
    NMHatch.mount(el, { color: el.dataset.hatchColor || "#ff3d8b", gap: Math.max(4, fs / 25), width: Math.max(1.4, fs / 72) });
  });

  /* The OBS tile shows the overlay itself, holding one sample frame. */
  var still = document.querySelector("[data-nmo-static]");
  if (still) { var o = NMOverlay.mount(still); o.state("sample"); o.render(S[2]); }

  /* Dot-column distributions drawn from data-dist. */
  document.querySelectorAll("[data-dist]").forEach(function (el) {
    var p = el.dataset.dist.split(",").map(Number), max = Math.max.apply(null, p), html = "";
    p.forEach(function (v, i) {
      var n = Math.round((v / max) * 8), dots = "";
      for (var j = 0; j < 8; j++) dots += '<i class="' + (7 - j < n ? "on" : "") + '"></i>';
      html += '<div class="nmo__col">' + dots + "<b>" + (i + 1) + "</b></div>";
    });
    el.innerHTML = html;
  });

  /* Model: staged post-training self-play section. Stays hidden until NASHMAX_CONFIG.modelGames is
     set (or ?model=1 / ?model=4.5M%2B is passed in the URL to preview it). */
  var modelSec = document.querySelector("#model");
  if (modelSec) {
    var qp = (new URLSearchParams(location.search).get("model") || "").trim();
    var games = (qp === "1" || qp === "preview" ? "" : qp) || (window.NASHMAX_CONFIG && window.NASHMAX_CONFIG.modelGames) || "";
    games = String(games).trim().slice(0, 16);
    if (games || qp) {
      var countEl = modelSec.querySelector("[data-model-games]");
      if (countEl && games) countEl.innerHTML = NM.dotNum(games);
      modelSec.hidden = false;
      var tutorSec = document.querySelector("#tutor");
      if (tutorSec) tutorSec.classList.add("sec--banded");
    }
  }

  /* Tutor: average placement by round, drawn in dots, with the three marked decisions.
     Phones get a narrower drawing so the labels stay legible. */
  var chart = document.querySelector("[data-review]");
  if (chart) {
    var rounds = ["2-1", "2-3", "2-5", "3-1", "3-3", "3-5", "4-1", "4-2", "4-5", "5-1", "5-3", "5-5"];
    var avp = [4.9, 4.7, 4.88, 4.6, 4.5, 3.54, 3.3, 2.99, 2.7, 2.3, 2.05, 1.9];
    var marks = { 2: 1, 5: 2, 7: 3 };
    var drawChart = function () {
      var small = chart.getBoundingClientRect().width < 640;
      var W = small ? 600 : 1200, H = small ? 420 : 360, L = 40, R = 20, T = 24, B = 48, fs = small ? 22 : 13;
      chart.setAttribute("viewBox", "0 0 " + W + " " + H);
      chart.style.aspectRatio = W + " / " + H;
      var X = function (i) { return L + (i / (rounds.length - 1)) * (W - L - R); };
      var Y = function (v) { return T + ((v - 1) / 7) * (H - T - B); };
      var out = "";
      for (var g = 1; g <= 8; g++) {
        if (!small || g % 2) out += '<text x="0" y="' + (Y(g) + fs * 0.35) + '" fill="#9d92d4" font-family="Geist Mono" font-size="' + fs + '">' + g + "</text>";
        for (var gx = L; gx <= W - R; gx += 16) out += '<circle cx="' + gx + '" cy="' + Y(g) + '" r="1.2" fill="#3b2d78"/>';
      }
      for (var i = 0; i < rounds.length - 1; i++) {
        var x0 = X(i), y0 = Y(avp[i]), x1 = X(i + 1), y1 = Y(avp[i + 1]);
        var steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (small ? 9 : 7));
        for (var st = 0; st < steps; st++) {
          var f = st / steps;
          out += '<circle cx="' + (x0 + (x1 - x0) * f).toFixed(1) + '" cy="' + (y0 + (y1 - y0) * f).toFixed(1) + '" r="' + (small ? 3.4 : 2.4) + '" fill="#fff4f9"/>';
        }
      }
      rounds.forEach(function (r, i) {
        if (!small || i % 3 === 0 || i === rounds.length - 1) out += '<text x="' + X(i) + '" y="' + (H - 12) + '" fill="#b6abe8" font-family="Geist Mono" font-size="' + fs + '" text-anchor="middle">' + r + "</text>";
        if (marks[i]) {
          var rr = small ? 22 : 17;
          out += '<circle cx="' + X(i) + '" cy="' + Y(avp[i]) + '" r="' + rr + '" fill="#ff3d8b" style="filter:drop-shadow(0 0 10px #ff3d8b)"/>' +
            '<text x="' + X(i) + '" y="' + (Y(avp[i]) + rr * 0.32) + '" fill="#22000f" font-family="Geist Mono" font-weight="700" font-size="' + (small ? 20 : 15) + '" text-anchor="middle">' + marks[i] + "</text>";
        }
      });
      chart.innerHTML = out;
    };
    drawChart();
    var lastSmall = null;
    new ResizeObserver(function () { var s2 = chart.getBoundingClientRect().width < 640; if (s2 !== lastSmall) { lastSmall = s2; drawChart(); } }).observe(chart);
  }
})();
