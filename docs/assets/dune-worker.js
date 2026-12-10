/* Draws a dune field on an OffscreenCanvas, off the main thread, so scrolling stays smooth. */
importScripts("dune.js");

var canvas = null, ctx = null, opts = null, W = 1, H = 1, dpr = 1, fps = 30, reduced = false;
var on = true, start = 0, last = 0, timer = 0;

function size(w, h, d) {
  W = w; H = h; dpr = d;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
}

function draw(now) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  self.Dune.drawField(ctx, W, H, reduced ? 0 : (now - start) / 1000, opts, now);
}

var raf = self.requestAnimationFrame ? self.requestAnimationFrame.bind(self) : function (f) { return setTimeout(function () { f(performance.now()); }, 1000 / fps); };

function loop(now) {
  timer = raf(loop);
  if (!on || now - last < 1000 / fps) return;
  last = now;
  draw(now);
}

self.onmessage = function (e) {
  var m = e.data;
  if (m.type === "init") {
    canvas = m.canvas; ctx = canvas.getContext("2d"); opts = m.opts; fps = m.fps; reduced = m.reduced; opts.reduced = reduced;
    start = performance.now();
    size(m.W, m.H, m.dpr); draw(performance.now());
    if (!reduced) timer = raf(loop);
  } else if (m.type === "size" && canvas) {
    size(m.W, m.H, m.dpr); draw(performance.now());
  } else if (m.type === "run") {
    on = m.on;
  } else if (m.type === "opts" && canvas) {
    // a new placement distribution: the loop eases toward it; with reduced motion, redraw once
    self.Dune.retarget(opts, m.patch, performance.now());
    if (reduced) draw(performance.now());
  }
};
