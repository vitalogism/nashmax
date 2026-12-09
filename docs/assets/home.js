/* Home page: the dune fields, the sample stream, the widgets. Everything numeric here is sample data. */
(function () {
  "use strict";
  var S = window.NM_SAMPLE;

  /* Hero: the dune field at arcade night, pink far ridges to cyan in front. */
  var hero = document.querySelector("[data-dunes]");
  if (hero) {
    Dune.run(hero, function (x, W, H, t) {
      var tall = H > W * 1.1;
      Dune.terrain(x, W, H, t, {
        horizon: tall ? 0.6 : 0.55, bottom: 1.1, ridges: tall ? 60 : 84, step: tall ? 2.6 : 3, amp: tall ? 0.15 : 0.2,
        lift: 0.55, speed: 0.42, swell: 0.16, dot: 1.05, grain: 0.6, probs: S[1].probs, ground: Dune.arcade.ground, crest: Dune.arcade.crest,
      });
    });
  }

  /* PLAY, hatched by hand and re-inked a few times a second. */
  document.querySelectorAll("[data-hatch]").forEach(function (el) {
    var fs = parseFloat(getComputedStyle(el).fontSize);
    NMHatch.mount(el, { color: el.dataset.hatchColor || "#ff3d8b", gap: Math.max(4, fs / 25), width: Math.max(1.4, fs / 72) });
  });

  /* Close: the same dunes seen low, backlit by a pink horizon. */
  var close = document.querySelector("[data-dunes-close]");
  if (close) {
    Dune.run(close, function (x, W, H, t) {
      var g = x.createRadialGradient(W / 2, H * 0.74, 0, W / 2, H * 0.74, Math.max(W, H) * 0.55);
      g.addColorStop(0, "rgba(255,61,139,.45)"); g.addColorStop(0.45, "rgba(180,92,255,.12)"); g.addColorStop(1, "rgba(255,61,139,0)");
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      Dune.terrain(x, W, H, t, {
        horizon: 0.74, bottom: 1.15, ridges: 34, step: 3, amp: 0.12, lift: 0.4, speed: 0.3, swell: 0.14, dot: 1.1, grain: 0.3, probs: S[2].probs,
        ground: Dune.backlit.ground, crest: Dune.backlit.crest,
      });
    }, 24);
  }

  /* Watch: the sample stream with the overlay and chat reading the same frame. */
  var ledEl = document.querySelector("[data-led]");
  var led = ledEl ? NMLed.create(ledEl, { units: S[1].units, pitch: 8, pad: 0.55 }) : null;
  var nmoEl = document.querySelector("[data-nmo]");
  if (nmoEl) {
    var nmo = NMOverlay.mount(nmoEl);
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

  /* Tutor: average placement by round, drawn in dots, with the three marked decisions. */
  var chart = document.querySelector("[data-review]");
  if (chart) {
    var rounds = ["2-1", "2-3", "2-5", "3-1", "3-3", "3-5", "4-1", "4-2", "4-5", "5-1", "5-3", "5-5"];
    var avp = [4.9, 4.7, 4.88, 4.6, 4.5, 3.54, 3.3, 2.99, 2.7, 2.3, 2.05, 1.9];
    var marks = { 2: 1, 5: 2, 7: 3 };
    var W = 1200, H = 360, L = 40, R = 20, T = 20, B = 44;
    var X = function (i) { return L + (i / (rounds.length - 1)) * (W - L - R); };
    var Y = function (v) { return T + ((v - 1) / 7) * (H - T - B); };
    var out = "";
    for (var g = 1; g <= 8; g++) {
      out += '<text x="0" y="' + (Y(g) + 4) + '" fill="#9d92d4" font-family="Geist Mono" font-size="12">' + g + "</text>";
      for (var gx = L; gx <= W - R; gx += 16) out += '<circle cx="' + gx + '" cy="' + Y(g) + '" r="1" fill="#3b2d78"/>';
    }
    // dotted curve: sample the polyline every few px
    for (var i = 0; i < rounds.length - 1; i++) {
      var x0 = X(i), y0 = Y(avp[i]), x1 = X(i + 1), y1 = Y(avp[i + 1]);
      var steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 7);
      for (var s = 0; s < steps; s++) {
        var f = s / steps, cx = x0 + (x1 - x0) * f, cy = y0 + (y1 - y0) * f;
        out += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="2.4" fill="#fff4f9"/>';
      }
    }
    rounds.forEach(function (r, i) {
      out += '<text x="' + X(i) + '" y="' + (H - 12) + '" fill="#b6abe8" font-family="Geist Mono" font-size="13" text-anchor="middle">' + r + "</text>";
      if (marks[i]) {
        out += '<circle cx="' + X(i) + '" cy="' + Y(avp[i]) + '" r="17" fill="#ff3d8b" style="filter:drop-shadow(0 0 10px #ff3d8b)"/>' +
          '<text x="' + X(i) + '" y="' + (Y(avp[i]) + 5) + '" fill="#22000f" font-family="Geist Mono" font-weight="700" font-size="15" text-anchor="middle">' + marks[i] + "</text>";
      }
    });
    chart.innerHTML = out;
  }
})();
