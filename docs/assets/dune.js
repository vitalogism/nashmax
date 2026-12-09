/* NashMax dunes.
   A dotted sand landscape whose ridges carry a placement distribution: the high ground sits over
   1st place and falls away toward 8th. Drawn back to front; each ridge hides the ones behind it.

   Dune.run(canvas, frame)            -> starts a paced loop, frame(ctx, W, H, t)
   Dune.terrain(ctx, W, H, t, opts)   -> draws the layered ridges
   Dune.profile(probs)                -> smooth 0..1 height function over u in [0, 1] */
(function (root) {
  "use strict";
  var REDUCED = root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function profile(probs) {
    var p = probs || [22, 21, 15, 12, 11, 9, 6, 4];
    var max = Math.max.apply(null, p);
    return function (u) {
      var x = Math.min(0.9999, Math.max(0, u)) * (p.length - 1);
      var i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f);
      return (p[i] + (p[i + 1] - p[i]) * s) / max;
    };
  }

  function run(canvas, frame, fps) {
    var ctx = canvas.getContext("2d");
    var W = 0, H = 0, dpr = 1, raf = 0, last = 0, start = performance.now(), visible = true;
    var step = 1000 / (fps || 40);
    function size() {
      var r = canvas.getBoundingClientRect();
      dpr = Math.min(root.devicePixelRatio || 1, 2);
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }
    function draw(now) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      frame(ctx, W, H, REDUCED ? 0 : (now - start) / 1000);
    }
    function loop(now) {
      raf = requestAnimationFrame(loop);
      if (!visible || now - last < step) return;
      last = now;
      draw(now);
    }
    size(); draw(performance.now());
    new ResizeObserver(function () { size(); draw(performance.now()); }).observe(canvas);
    if (!REDUCED) {
      new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(canvas);
      raf = requestAnimationFrame(loop);
    }
    return { redraw: function () { draw(performance.now()); } };
  }

  /* opts:
     horizon, bottom   y of the farthest and nearest ridge (0..1 of H)
     ridges            number of ridge lines
     step              horizontal spacing of crest dots, px
     amp               near-ridge amplitude (0..1 of H)
     probs             placement odds that lift the terrain
     lift              how much the odds lift the near ridges (0..1)
     speed             sideways drift speed (radians of the base wave per second)
     swell, swellSpeed  height of the rolling swell (0..1) and how fast it travels
     crest(u, z, light) -> [r, g, b, a]   colour of a crest dot
     ground(z)         -> css colour that fills under a ridge (hides what is behind)
     grain             0..1 density of sand dots under each crest */
  function terrain(ctx, W, H, t, o) {
    var P = profile(o.probs);
    var n = o.ridges || 70, stepX = o.step || 3;
    var y0 = H * (o.horizon == null ? 0.45 : o.horizon), y1 = H * (o.bottom == null ? 1.08 : o.bottom);
    var cols = Math.ceil(W / stepX) + 2;
    var ys = new Float32Array(cols), ls = new Float32Array(cols);
    for (var k = 0; k < n; k++) {
      var z = k / (n - 1);                    // 0 far .. 1 near
      var persp = Math.pow(z, 1.7);
      var base = y0 + (y1 - y0) * persp;
      var amp = H * (o.amp || 0.16) * (0.06 + 0.94 * persp);
      // a swell rolls from the horizon toward the viewer: each ridge rises a beat after the one behind it
      amp *= 1 + (o.swell || 0) * Math.sin(t * (o.swellSpeed || 0.9) - k * 0.22);
      var drift = t * (o.speed || 0.05);
      var seed = k * 0.37;
      var prev = 0;
      for (var c = 0; c < cols; c++) {
        var u = (c * stepX) / W;
        var w = u + Math.sin(seed * 1.7 + u * 2.3) * 0.05;          // ridges wander sideways
        var h = 0.5 * Math.sin(w * 4.3 + seed * 2.1 + drift)
              + 0.28 * Math.sin(w * 9.7 - seed * 1.3 + drift * 1.6)
              + 0.12 * Math.sin(w * 21.0 + seed * 3.7 - drift * 0.7);
        h = h * (1 - (o.lift || 0.5) * 0.6) + (o.lift || 0.5) * 1.6 * P(w) * (0.3 + 0.7 * persp);
        var y = base - amp * h;
        ys[c] = y;
        var slope = c ? (y - prev) / stepX : 0;
        ls[c] = Math.max(0, Math.min(1, 0.5 + slope * 2.6));        // light comes from the left
        prev = y;
      }
      // hide the ridges behind this one
      ctx.beginPath();
      ctx.moveTo(-stepX, H + 2);
      for (c = 0; c < cols; c++) ctx.lineTo(c * stepX, ys[c] + 0.8);
      ctx.lineTo(W + stepX, H + 2);
      ctx.closePath();
      ctx.fillStyle = o.ground(z);
      ctx.fill();
      // crest dots, with sand grain trailing down the lit faces
      var size = (o.dot || 1) * (0.7 + 1.5 * persp);
      for (c = 0; c < cols; c++) {
        var uu = (c * stepX) / W, col = o.crest(uu, z, ls[c]);
        if (col[3] <= 0.01) continue;
        ctx.fillStyle = "rgb(" + col[0] + "," + col[1] + "," + col[2] + ")";
        ctx.globalAlpha = col[3];
        ctx.fillRect(c * stepX - size / 2, ys[c] - size / 2, size, size);
        if (o.grain) {
          var g = Math.floor(o.grain * 6 * ls[c] * persp);
          for (var q = 1; q <= g; q++) {
            ctx.globalAlpha = col[3] * (1 - q / (g + 1)) * 0.45;
            ctx.fillRect(c * stepX - size / 2, ys[c] + q * size * 2.2, size * 0.8, size * 0.8);
          }
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  function mix(a, b, f) { return [a[0] + (b[0] - a[0]) * f | 0, a[1] + (b[1] - a[1]) * f | 0, a[2] + (b[2] - a[2]) * f | 0]; }

  function hex(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function band(stops, f) {
    var x = Math.min(0.999, Math.max(0, f)) * (stops.length - 1), i = Math.floor(x);
    return mix(hex(stops[i]), hex(stops[i + 1]), x - i);
  }

  /* Arcade palette: far ridges hot pink, through violet, to cyan in front; the night sky between. */
  var arcade = {
    ground: function (z) { return "rgb(" + (20 + 18 * (1 - z) | 0) + "," + (12 + 10 * (1 - z) | 0) + "," + (44 + 30 * (1 - z) | 0) + ")"; },
    crest: function (u, z, l) { var c = band(["#ff3d8b", "#b45cff", "#4fe3f0"], z); return [c[0], c[1], c[2], (0.2 + 0.8 * z) * (0.35 + 0.65 * l)]; },
  };
  /* Backlit by a pink horizon: crests rim-lit pink near the glow, violet further out. */
  var backlit = {
    ground: function (z) { return "rgb(" + (22 + 22 * (1 - z) | 0) + "," + (12 + 8 * (1 - z) | 0) + "," + (40 + 22 * (1 - z) | 0) + ")"; },
    crest: function (u, z, l) {
      var rim = Math.pow(1 - z, 1.4) * (1 - Math.abs(u - 0.5) * 1.3);
      var c = mix(hex("#6c5bb8"), hex("#ff6aa6"), Math.max(0, Math.min(1, rim * 1.6)));
      return [c[0], c[1], c[2], 0.2 + 0.8 * Math.max(rim, 0.15 + 0.4 * l * z)];
    },
  };

  root.Dune = { run: run, terrain: terrain, profile: profile, mix: mix, band: band, hex: hex, arcade: arcade, backlit: backlit, REDUCED: REDUCED };
})(window);
