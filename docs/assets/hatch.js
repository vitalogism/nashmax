/* Hatched type: a word drawn as short diagonal pen strokes that boil a little, like hand-hatched
   retro lettering animated on a screen. The real text stays in the DOM; the canvas only paints it.

   NMHatch.mount(el, { color, angle, gap, font, weight })  el = the element whose text is painted */
(function (root) {
  "use strict";
  var REDUCED = root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function mount(el, opts) {
    var o = { color: "#2fd67a", angle: -0.62, gap: 5.2, weight: 900, family: "Geist", fps: 10, width: 1.6 };
    for (var k in opts || {}) o[k] = opts[k];
    el.classList.add("hatched");
    var cv = document.createElement("canvas");
    cv.setAttribute("aria-hidden", "true");
    cv.className = "hatched__cv";
    el.appendChild(cv);
    var ctx = cv.getContext("2d"), mask = document.createElement("canvas"), mctx = mask.getContext("2d", { willReadFrequently: true });
    var W = 0, H = 0, dpr = 1, data = null, segs = [], raf = 0, last = 0, seed = 1;

    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }

    function layout() {
      var r = el.getBoundingClientRect();
      var pad = 0.12 * r.height;
      W = Math.ceil(r.width + pad * 2); H = Math.ceil(r.height + pad * 2);
      cv.style.left = -pad + "px"; cv.style.top = -pad + "px";
      cv.style.width = W + "px"; cv.style.height = H + "px";
      dpr = Math.min(root.devicePixelRatio || 1, 2);
      cv.width = W * dpr; cv.height = H * dpr;
      mask.width = W; mask.height = H;
      var cs = getComputedStyle(el);
      var size = parseFloat(cs.fontSize);
      mctx.clearRect(0, 0, W, H);
      mctx.fillStyle = "#000";
      mctx.font = o.weight + " " + size * (o.scale || 1.0) + "px " + o.family;
      mctx.textBaseline = "alphabetic";
      var text = el.dataset.hatch || el.textContent.trim();
      if (cs.textTransform === "uppercase") text = text.toUpperCase();
      mctx.letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
      var m = mctx.measureText(text);
      var x = pad + (r.width - m.width) / 2;
      var y = pad + r.height / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
      mctx.fillText(text, x, y);
      data = mctx.getImageData(0, 0, W, H).data;
      build();
    }

    // walk diagonal lines across the mask; keep the runs that fall inside the letters
    function build() {
      segs = [];
      var ca = Math.cos(o.angle), sa = Math.sin(o.angle);
      var nx = -sa, ny = ca;                         // step between hatch lines
      var span = Math.hypot(W, H);
      for (var d = -span; d < span; d += o.gap) {
        var inside = false, sx = 0, sy = 0;
        for (var t = -span; t < span; t += 1.5) {
          var px = W / 2 + nx * d + ca * t, py = H / 2 + ny * d + sa * t;
          var on = px >= 0 && py >= 0 && px < W && py < H && data[((py | 0) * W + (px | 0)) * 4 + 3] > 120;
          if (on && !inside) { inside = true; sx = px; sy = py; }
          if (!on && inside) { inside = false; if (Math.hypot(px - sx, py - sy) > 3) segs.push([sx, sy, px, py]); }
        }
      }
    }

    function paint() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.strokeStyle = o.color;
      ctx.lineWidth = o.width;
      ctx.lineCap = "round";
      if (o.glow) { ctx.shadowColor = o.color; ctx.shadowBlur = o.glow; }
      ctx.beginPath();
      for (var i = 0; i < segs.length; i++) {
        var s = segs[i], j = REDUCED ? 0 : 1;
        // each stroke overshoots or falls short a little, and wobbles: hand-drawn, re-inked every frame
        var e1 = (rnd() - 0.4) * 5 * j, e2 = (rnd() - 0.4) * 5 * j, w1 = (rnd() - 0.5) * 1.6 * j, w2 = (rnd() - 0.5) * 1.6 * j;
        var dx = s[2] - s[0], dy = s[3] - s[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
        ctx.moveTo(s[0] - ux * e1 + w1, s[1] - uy * e1 + w1);
        ctx.lineTo(s[2] + ux * e2 + w2, s[3] + uy * e2 + w2);
      }
      ctx.stroke();
    }

    var visible = true;
    new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(el);
    function loop(now) {
      raf = requestAnimationFrame(loop);
      if (!visible || document.hidden || now - last < 1000 / o.fps) return;
      last = now; paint();
    }

    function start() { layout(); paint(); if (!REDUCED) { cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); } }
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(start);
    new ResizeObserver(function () { layout(); paint(); }).observe(el);
    return { repaint: paint, set: function (k, v) { o[k] = v; paint(); } };
  }

  root.NMHatch = { mount: mount };
})(window);
