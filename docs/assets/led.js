/* NashMax LED board.
   Draws a strategy-game board (4 x 7 pointy-top hexes) on a dot-matrix display, the way a
   device's glyph lights would show it. No game art: units are lit clusters, stars are bright dots.

   const led = NMLed.create(canvas, { units, pitch });
   led.set(units)   // cross-fades to a new board

   Colours come from CSS custom properties on the canvas or an ancestor:
   --led-off, --led-edge, --led-u1 .. --led-u5 (unit tiers), --led-star. */
(function (root) {
  "use strict";

  var SQ3 = Math.sqrt(3);
  var REDUCED = root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function css(el, name, fallback) {
    var v = getComputedStyle(el).getPropertyValue(name).trim();
    return v || fallback;
  }

  function create(canvas, options) {
    var o = { rows: 4, cols: 7, pitch: 9, dot: 0.34, units: [], glow: true, pad: 1 };
    for (var k in options || {}) o[k] = options[k];

    var ctx = canvas.getContext("2d");
    var dots = [];           // {x, y, cell, m, from, to, tier}
    var palette = {};
    var raf = 0, t0 = 0, cssW = 0, cssH = 0, dpr = 1;
    var units = o.units;

    function readPalette() {
      palette.off = css(canvas, "--led-off", "#1b1b1d");
      palette.edge = css(canvas, "--led-edge", "#3a3a3e");
      palette.star = css(canvas, "--led-star", "#ffffff");
      for (var t = 1; t <= 5; t++) palette["u" + t] = css(canvas, "--led-u" + t, "#ffffff");
    }

    /* Board geometry in "hex units": circumradius 1. */
    var W = SQ3 * (o.cols + 0.5);
    var H = 1.5 * (o.rows - 1) + 2;
    function centre(r, c) {
      return [SQ3 / 2 + c * SQ3 + (r % 2 ? SQ3 / 2 : 0), 1 + r * 1.5];
    }
    /* 0 at a hex centre, 1 on its boundary. */
    function metric(dx, dy) {
      var ax = Math.abs(dx), ay = Math.abs(dy);
      return Math.max(ax / (SQ3 / 2), ay + ax / SQ3);
    }

    function layout() {
      var rect = canvas.getBoundingClientRect();
      cssW = Math.max(1, rect.width);
      cssH = Math.max(1, rect.height);
      dpr = Math.min(root.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);

      var p = o.pitch;
      var cols = Math.floor(cssW / p), rows = Math.floor(cssH / p);
      var offX = (cssW - cols * p) / 2 + p / 2, offY = (cssH - rows * p) / 2 + p / 2;
      // fit the board inside the lattice with `pad` hex units of margin
      var scale = Math.min(cssW / (W + o.pad * 2), cssH / (H + o.pad * 2));
      var bx = (cssW - W * scale) / 2, by = (cssH - H * scale) / 2;

      dots = [];
      for (var j = 0; j < rows; j++) {
        for (var i = 0; i < cols; i++) {
          var x = offX + i * p, y = offY + j * p;
          var hx = (x - bx) / scale, hy = (y - by) / scale;
          var best = null;
          var rGuess = Math.round((hy - 1) / 1.5);
          for (var r = rGuess - 1; r <= rGuess + 1; r++) {
            if (r < 0 || r >= o.rows) continue;
            var cGuess = Math.round((hx - SQ3 / 2 - (r % 2 ? SQ3 / 2 : 0)) / SQ3);
            for (var c = cGuess - 1; c <= cGuess + 1; c++) {
              if (c < 0 || c >= o.cols) continue;
              var ce = centre(r, c), m = metric(hx - ce[0], hy - ce[1]);
              if (!best || m < best.m) best = { r: r, c: c, m: m, dx: hx - ce[0], dy: hy - ce[1] };
            }
          }
          dots.push({ x: x, y: y, cell: best, from: 0, to: 0, tier: 0, fromTier: 0 });
        }
      }
      target(units, true);
    }

    /* Brightness each dot should reach for a board. 0 off, 1 edge, 2 unit body, 3 star. */
    function target(list, instant) {
      var byCell = {};
      (list || []).forEach(function (u) { byCell[u.r + ":" + u.c] = u; });
      dots.forEach(function (d) {
        var lvl = 0, tier = 0, cl = d.cell;
        if (cl && cl.m <= 1.02) {
          var u = byCell[cl.r + ":" + cl.c];
          if (cl.m >= 0.84) lvl = 1;
          if (u) {
            tier = u.t;
            if (cl.m <= 0.58) lvl = 2;
            // stars: a short row of bright dots across the top of the cell
            var sy = -0.66, starW = 0.2 * (u.s || 1);
            if (Math.abs(cl.dy - sy) < 0.12 && Math.abs(cl.dx) < starW + 0.02 && cl.m < 0.84) { lvl = 3; }
            if (cl.m >= 0.84) lvl = 1.4;
          }
        }
        d.from = instant ? lvl : d.cur === undefined ? d.to : d.cur;
        d.fromTier = instant ? tier : d.tier;
        d.to = lvl;
        d.tier = tier || d.tier;
        if (instant) { d.cur = lvl; d.fromTier = tier; d.tier = tier; }
      });
    }

    function colourFor(d, lvl) {
      if (lvl >= 2.5) return palette.star;
      if (lvl >= 1.2 && d.tier) return palette["u" + d.tier];
      if (lvl >= 0.9) return palette.edge;
      return palette.off;
    }

    function paint(progress) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      var rad = o.pitch * o.dot;
      var lit = [];
      for (var n = 0; n < dots.length; n++) {
        var d = dots[n];
        var lvl = d.from + (d.to - d.from) * progress;
        d.cur = lvl;
        var col = colourFor(d, lvl >= 1.2 ? Math.max(lvl, d.to) : lvl);
        ctx.fillStyle = col;
        ctx.globalAlpha = lvl >= 1.2 ? Math.min(1, 0.35 + 0.65 * (lvl - 1) ) : 1;
        ctx.beginPath();
        ctx.arc(d.x, d.y, rad, 0, Math.PI * 2);
        ctx.fill();
        if (lvl >= 1.9) lit.push([d, col]);
      }
      ctx.globalAlpha = 1;
      if (o.glow && lit.length) {
        // glow from a pre-rendered soft sprite per colour: no per-frame blur filter
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.5;
        var gs = o.pitch * 3.2;
        for (var q = 0; q < lit.length; q++) ctx.drawImage(sprite(lit[q][1], gs), lit[q][0].x - gs / 2, lit[q][0].y - gs / 2, gs, gs);
        ctx.restore();
      }
    }

    var sprites = {};
    function sprite(col, size) {
      var key = col + size;
      if (sprites[key]) return sprites[key];
      var c = document.createElement("canvas"), px = Math.ceil(size * dpr);
      c.width = c.height = px;
      var g = c.getContext("2d"), grd = g.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
      grd.addColorStop(0, col); grd.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grd; g.fillRect(0, 0, px, px);
      return (sprites[key] = c);
    }

    function animate(now) {
      if (!t0) t0 = now;
      var p = Math.min(1, (now - t0) / 520);
      var e = 1 - Math.pow(1 - p, 3);
      paint(e);
      if (p < 1) raf = requestAnimationFrame(animate);
    }

    function set(list) {
      units = list;
      target(list, false);
      cancelAnimationFrame(raf);
      if (REDUCED) { paint(1); return; }
      t0 = 0;
      raf = requestAnimationFrame(animate);
    }

    readPalette();
    layout();
    paint(1);

    var ro = new ResizeObserver(function () { sprites = {}; readPalette(); layout(); paint(1); });
    ro.observe(canvas);

    return { set: set, repaint: function () { readPalette(); paint(1); } };
  }

  /* A sample board at three moments of one game. Sample data, not a real lobby. */
  var GAME = [
    { stage: "3-2", avp: 4.62, top4: 47, first: 9, probs: [9, 11, 13, 14, 15, 15, 13, 10],
      units: [
        { r: 0, c: 2, t: 2, s: 2 }, { r: 0, c: 4, t: 3, s: 1 }, { r: 1, c: 3, t: 1, s: 2 },
        { r: 3, c: 2, t: 1, s: 2 }, { r: 3, c: 3, t: 2, s: 1 }, { r: 3, c: 4, t: 1, s: 1 } ] },
    { stage: "4-2", avp: 3.4, top4: 70, first: 22, probs: [22, 21, 15, 12, 11, 9, 6, 4],
      units: [
        { r: 0, c: 1, t: 4, s: 2 }, { r: 0, c: 3, t: 3, s: 2 }, { r: 0, c: 5, t: 3, s: 1 },
        { r: 1, c: 2, t: 2, s: 3 }, { r: 2, c: 4, t: 4, s: 1 },
        { r: 3, c: 1, t: 1, s: 3 }, { r: 3, c: 3, t: 2, s: 2 }, { r: 3, c: 5, t: 2, s: 2 } ] },
    { stage: "5-1", avp: 2.18, top4: 88, first: 41, probs: [41, 22, 14, 11, 6, 3, 2, 1],
      units: [
        { r: 0, c: 1, t: 4, s: 2 }, { r: 0, c: 3, t: 5, s: 1 }, { r: 0, c: 5, t: 4, s: 2 },
        { r: 1, c: 2, t: 3, s: 3 }, { r: 1, c: 4, t: 5, s: 1 }, { r: 2, c: 4, t: 4, s: 2 },
        { r: 3, c: 1, t: 2, s: 3 }, { r: 3, c: 3, t: 3, s: 2 }, { r: 3, c: 5, t: 2, s: 3 } ] },
  ];

  root.NMLed = { create: create, GAME: GAME };
})(window);
