/* Home page: the dune fields, the sample stream, the widgets. Everything numeric here is sample data. */
(function () {
  "use strict";
  var S = window.NM_SAMPLE;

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

  /* Close: the same dunes seen low, backlit by a pink horizon. */
  var close = document.querySelector("[data-dunes-close]");
  if (close) Dune.field(close, {
    preset: "backlit", horizon: 0.74, bottom: 1.15, ridges: 34, step: 3, amp: 0.12, lift: 0.4, speed: 0.3, swell: 0.14,
    dot: 1.1, grain: 0.3, probs: S[2].probs,
  }, 30);

  /* Watch: the sample stream with the overlay and chat reading the same frame. */
  var ledEl = document.querySelector("[data-led]");
  var led = ledEl ? NMLed.create(ledEl, { units: S[1].units, pitch: 8, pad: 0.55 }) : null;
  var nmoEl = document.querySelector("[data-nmo]");
  if (nmoEl) {
    var nmo = NMOverlay.mount(nmoEl, { compact: true });
    // on phones the overlay sits under the sample stream instead of covering it
    var screen = nmoEl.closest(".screen"), narrow = matchMedia("(max-width: 560px)");
    var place = function () { if (narrow.matches) screen.after(nmoEl); else if (nmoEl.parentNode !== screen) screen.appendChild(nmoEl); };
    place(); narrow.addEventListener("change", place);
    var replies = document.querySelectorAll("[data-chat-reply]");
    NMOverlay.feed({
      every: 4600,
      onState: function (s) { nmo.state(s); },
      onFrame: function (f) {
        nmo.render(f);
        if (led) led.set(f.units);
        var line = "[" + f.stage + "] AVP " + f.avp.toFixed(2) + " | Top 4 " + f.top4 + "% | 1st " + f.first + "%";
        replies.forEach(function (r) { r.textContent = line; });
      },
    });
  }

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

  /* A dial of 40 ticks; the lit share is the Top 4 odds. */
  document.querySelectorAll("[data-dial]").forEach(function (svg) {
    var pct = +svg.dataset.dial / 100, n = 40, out = "";
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2 - Math.PI / 2, on = i < Math.round(n * pct);
      out += '<line x1="' + (60 + 44 * Math.cos(a)).toFixed(1) + '" y1="' + (60 + 44 * Math.sin(a)).toFixed(1) + '" x2="' + (60 + 56 * Math.cos(a)).toFixed(1) + '" y2="' + (60 + 56 * Math.sin(a)).toFixed(1) +
        '" stroke="' + (on ? "#1d1446" : "rgba(29,20,70,.2)") + '" stroke-width="3.4" stroke-linecap="round"/>';
    }
    out += '<text x="60" y="73" text-anchor="middle" font-family="Doto" font-weight="700" font-size="38" fill="#1d1446" style="font-variation-settings:\'ROND\' 100">70%</text>';
    svg.innerHTML = out;
  });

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
