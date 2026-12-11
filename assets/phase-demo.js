/* The phase field in motion (overview, "What is a phase field?"). Nothing is computed here: the damage field of a
   stored run is drawn load step by load step. The run is the one of the adaptive page that refines to l0/4, with the
   crack left as a band of damage (adaptive/data/quarter.bin: the starting mesh and 400 load steps of 0.005 mm, read
   by Mesh.AdaptiveStream and drawn by Mesh.Viewer of mesh.js, here without the lines of the mesh).

   figure.pfa holds
     .pfa-pic    the picture: the middle of the plate over its whole width. data-view gives the centre of the view,
                 the width it shows and the least height it must show (mm). A dashed line, data-line (x and y of its
                 middle and half its length, mm), follows the pointer.
     .pfa-prof   the damage along the dashed line, from its lower to its upper end: at each point the bilinear function
                 of the cell that holds it (the shape functions of the square), so the curve is the stored field itself
     .pfa-en     the stored elastic energy and fracture energy of the run against the pin displacement (data-energy,
                 written by build/phase_scene.py), with a mark at the load step shown
     .pfa-bar    play, pause and a bar to drag (Site.StepBar)

   Where a crack grows every load step is shown, elsewhere every eighth: data-busy holds the first and the last step
   of each stretch shown in full. The two files are fetched when the figure comes near the screen. The figure tells
   its state by a class: is-wait while they load, is-live once the field is drawn, is-used after the first move of
   the pointer, is-plain where WebGL or a file is missing and the still picture stays. figure.demo gives the state to
   the checks. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function nums(s) { return s.trim().split(/\s+/).map(Number); }
  function el(tag, attrs, parent, text) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function minus(v) { return String(v).replace('-', '−'); }

  /* the cell of the stream's current state that holds the point (mm): column, row and size in lattice units */
  function cellAt(st, x, y) {
    var i = Math.floor((x - st.x0) / st.unit), j = Math.floor(y / st.unit);
    if (i < 0 || j < 0 || i >= st.cols || j >= st.meta.rows) return null;
    for (var level = 0; level < 8; level++) {
      var s = 1 << level, ci = i - i % s, cj = j - j % s;
      if (st.leaves.has((cj * st.cols + ci) * 8 + level)) return [ci, cj, s];
    }
    return null;
  }
  /* the damage at a point: the bilinear function of its cell; null where there is no cell */
  function damageAt(st, x, y) {
    var c = cellAt(st, x, y);
    if (!c) return null;
    var nc = st.cols + 1, g = st.grid, s = c[2], a = c[1] * nc + c[0], b = (c[1] + s) * nc + c[0];
    var u = ((x - st.x0) / st.unit - c[0]) / s, w = (y / st.unit - c[1]) / s;
    return ((1 - u) * (1 - w) * g[a] + u * (1 - w) * g[a + s] + u * w * g[b + s] + (1 - u) * w * g[b]) / 255;
  }
  /* the steps to show: all of them inside a busy stretch, every eighth outside, and the last one */
  function playlist(n, busy) {
    var out = [], k, i, inside;
    for (k = 0; k < n; k++) {
      inside = false;
      for (i = 0; i + 1 < busy.length; i += 2) if (k >= busy[i] && k <= busy[i + 1]) inside = true;
      if (inside || k % 8 === 0 || k === n - 1) out.push(k);
    }
    return out;
  }

  /* A small plot: axes, curves that can be set again and again, and a mark at one x.
     spec: x: [lo, hi], y: [lo, hi], xticks, yticks, xunit (after the last number of the x axis), xlabel (a line of
     its own under the numbers), left (room for the numbers of the y axis), aria */
  function Plot(host, spec) {
    this.host = host;
    this.spec = spec;
    this.curves = {};
    this.order = [];
    this.at = null;
    this.svg = el('svg', { 'class': 'chart-svg', role: 'img', 'aria-label': spec.aria }, host);
    var self = this;
    if (window.ResizeObserver) new ResizeObserver(function () { self.frame(); }).observe(host);
    else window.addEventListener('resize', function () { self.frame(); });
    this.frame();
  }
  Plot.prototype.sx = function (x) { var s = this.spec; return this.L + (x - s.x[0]) / (s.x[1] - s.x[0]) * this.W; };
  Plot.prototype.sy = function (y) { var s = this.spec; return this.T + this.H - (y - s.y[0]) / (s.y[1] - s.y[0]) * this.H; };
  Plot.prototype.frame = function () {
    var s = this.spec, svg = this.svg, self = this,
      w = Math.max(150, Math.round(this.host.clientWidth)), h = Math.max(80, Math.round(this.host.clientHeight));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    this.L = s.left || 34; this.T = 7; this.W = w - this.L - 12; this.H = h - this.T - 38;
    var L = this.L, T = this.T, W = this.W, H = this.H;
    var grid = el('g', { 'class': 'chart-grid' }, svg), axes = el('g', { 'class': 'chart-axes' }, svg);
    s.xticks.forEach(function (v) {
      var x = self.sx(v);
      el('line', { x1: x, x2: x, y1: T, y2: T + H }, grid);
      el('line', { x1: x, x2: x, y1: T + H + 5, y2: T + H + 9 }, axes);
      el('text', { x: x, y: T + H + 21, 'text-anchor': 'middle' }, axes, minus(v));
    });
    s.yticks.forEach(function (v) {
      var y = self.sy(v);
      el('line', { x1: L, x2: L + W, y1: y, y2: y }, grid);
      el('line', { x1: L - 9, x2: L - 5, y1: y, y2: y }, axes);
      el('text', { x: L - 12, y: y + 4, 'text-anchor': 'end' }, axes, minus(v));
    });
    el('line', { x1: L, x2: L + W, y1: T + H + 5, y2: T + H + 5 }, axes);
    el('line', { x1: L - 5, x2: L - 5, y1: T, y2: T + H }, axes);
    if (s.xunit) el('text', { x: self.sx(s.xticks[s.xticks.length - 1]) + 9, y: T + H + 21 }, axes, s.xunit);
    if (s.xlabel) el('text', { x: L + W, y: T + H + 35, 'text-anchor': 'end', 'class': 'chart-label' }, svg, s.xlabel);
    this.plot = el('g', {}, svg);
    this.mark = el('g', { 'class': 'chart-cursor' }, svg);
    this.paths = {};
    this.order.forEach(function (name) { self._curve(name); });
    this.setMark(this.at);
  };
  /* a curve under a name; ys may hold null (a gap); fill: the area under it is tinted; dot: the mark carries a dot on it */
  Plot.prototype.set = function (name, xs, ys, cls, opts) {
    if (!this.curves[name]) this.order.push(name);
    this.curves[name] = { xs: xs, ys: ys, cls: cls, fill: !!(opts && opts.fill), dot: !!(opts && opts.dot) };
    this._curve(name);
  };
  Plot.prototype._curve = function (name) {
    var c = this.curves[name], p = this.paths[name], d = '', a = '', pen = false, last = null, base = this.sy(this.spec.y[0]).toFixed(1), i, X, Y;
    if (!p) {
      p = this.paths[name] = { area: c.fill ? el('path', { 'class': c.cls + ' pfa-fill' }, this.plot) : null,
        line: el('path', { 'class': c.cls + ' pfa-curve' }, this.plot) };
    }
    for (i = 0; i < c.xs.length; i++) {
      if (c.ys[i] == null) {
        if (pen) a += 'L' + last + ' ' + base + 'Z';
        pen = false;
        continue;
      }
      X = this.sx(c.xs[i]).toFixed(1); Y = this.sy(c.ys[i]).toFixed(1);
      d += (pen ? 'L' : 'M') + X + ' ' + Y;
      a += pen ? 'L' + X + ' ' + Y : 'M' + X + ' ' + base + 'L' + X + ' ' + Y;
      pen = true; last = X;
    }
    if (pen) a += 'L' + last + ' ' + base + 'Z';
    p.line.setAttribute('d', d);
    if (p.area) p.area.setAttribute('d', a);
  };
  Plot.prototype.setMark = function (x) {
    var g = this.mark, self = this;
    this.at = x;
    while (g.firstChild) g.removeChild(g.firstChild);
    if (x == null) return;
    var X = this.sx(x);
    el('line', { x1: X, x2: X, y1: this.T, y2: this.T + this.H }, g);
    this.order.forEach(function (name) {
      var c = self.curves[name], y = c.dot ? Site.at(c.xs, c.ys, x) : null;
      if (y != null) el('circle', { cx: X, cy: self.sy(y), r: 3.6, 'class': c.cls + ' pfa-dot' }, g);
    });
  };

  function demo(fig) {
    var pic = fig.querySelector('.pfa-pic'), live = fig.querySelector('.pfa-live'), cut = fig.querySelector('.pfa-cut'),
      mm = fig.querySelector('.pfa-mm'), notch = fig.querySelector('.pfa-notch'), hole = fig.querySelector('.pfa-hole'),
      geometry = JSON.parse(fig.dataset.geometry), V = nums(fig.dataset.view), LN = nums(fig.dataset.line),
      BUSY = nums(fig.dataset.busy), line = { x: LN[0], y: LN[1] }, half = LN[2], N = 101, offs = [], vals = [],
      viewer = null, stream = null, prof = null, en = null, bar = null, frames = [], now = -1, asked = false, i;
    if (!window.Mesh || !window.Site || !window.fetch || !Mesh.supported()) { fig.classList.add('is-plain'); return null; }
    fig.classList.add('is-wait');
    for (i = 0; i < N; i++) offs.push(-half + 2 * half * i / (N - 1));

    /* in the plate, and in none of its holes nor in the notch */
    function solid(x, y) {
      var g = geometry, n = g.notch, k;
      if (x < 0 || y < 0 || x > g.width || y > g.height) return false;
      if (x >= n[0] && x <= n[2] && y >= n[1] && y <= n[3]) return false;
      for (k = 0; k < g.holes.length; k++) if (Math.hypot(x - g.holes[k][0], y - g.holes[k][1]) < g.holes[k][2]) return false;
      return true;
    }
    function profile() {
      for (var k = 0; k < N; k++) vals[k] = solid(line.x, line.y + offs[k]) ? damageAt(stream, line.x, line.y + offs[k]) : null;
      prof.set('d', offs, vals, 'pfa-d', { fill: true });
    }
    /* what lies over the picture, by the view of the moment: the dashed line, the two names and the bar of 5 mm */
    function place() {
      var v = viewer.view, w = live.clientWidth, h = live.clientHeight, g = geometry;
      function X(x) { return (x - v.cx) * v.k + w / 2; }
      function Y(y) { return (v.cy - y) * v.k + h / 2; }
      cut.style.left = X(line.x) + 'px';
      cut.style.top = Y(line.y + half) + 'px';
      cut.style.height = 2 * half * v.k + 'px';
      mm.style.width = 5 * v.k + 'px';
      notch.style.left = Math.max(8, X(0) + 8) + 'px';
      notch.style.top = Y(g.notch[3]) + 'px';
      hole.style.left = X(g.holes[0][0]) + 'px';
      hole.style.top = Math.min(h - 14, (Y(g.holes[0][1] + g.holes[0][2]) + h) / 2) + 'px';
    }
    /* the dashed line with its middle at (x, y), kept inside the picture */
    function setLine(x, y) {
      var v = viewer.view, hw = live.clientWidth / 2 / v.k, hh = live.clientHeight / 2 / v.k;
      line.x = Math.max(v.cx - hw + 0.3, Math.min(v.cx + hw - 0.3, x));
      line.y = hh > half ? Math.max(v.cy - hh + half, Math.min(v.cy + hh - half, y)) : v.cy;
      place();
      profile();
    }
    function fit() {
      var w = live.clientWidth, h = live.clientHeight;
      if (!w || !h) return;
      viewer.setView({ cx: V[0], cy: V[1], k: Math.min(w / V[2], h / V[3]) }, false, true);
      setLine(line.x, line.y);
    }
    function show(k) {
      now = k;
      stream.goto(k);
      viewer.draw();
      en.setMark(stream.loads[k]);
      profile();
    }
    function toward(e) {
      var r = live.getBoundingClientRect(), v = viewer.view;
      setLine(v.cx + (e.clientX - r.left - r.width / 2) / v.k, v.cy - (e.clientY - r.top - r.height / 2) / v.k);
      fig.classList.add('is-used');
    }
    function state() {
      var most = 0;
      vals.forEach(function (d) { if (d != null && d > most) most = d; });
      return { step: now, load: stream.loads[now], cells: stream.cellCount(), line: [line.x, line.y], most: most, d: vals.slice(),
        view: { cx: viewer.view.cx, cy: viewer.view.cy, k: viewer.view.k }, playing: !!(bar && bar.playing), frame: bar ? bar.i : -1 };
    }

    function start(got) {
      var energy = got[1];
      stream = new Mesh.AdaptiveStream(new Uint8Array(got[0]));
      viewer = new Mesh.Viewer(live, { geometry: geometry, still: true });
      viewer.contours = false;
      viewer.lines = false;
      viewer.showAdaptive(stream);
      frames = playlist(stream.steps.length, BUSY);
      prof = new Plot(fig.querySelector('.pfa-prof'), { x: [-half, half], y: [0, 1], xticks: [-2, -1, 0, 1, 2], yticks: [0, 0.5, 1],
        xunit: 'mm', left: 32, aria: 'The damage along the dashed line of the picture, from its lower to its upper end' });
      en = new Plot(fig.querySelector('.pfa-en'), { x: [0, 2], y: [0, 200], xticks: [0, 0.5, 1, 1.5, 2], yticks: [0, 100, 200],
        xlabel: 'pin displacement, mm', left: 38,
        aria: 'Elastic energy and fracture energy of the plate against the pin displacement: each time a crack runs, the elastic energy falls and the fracture energy rises' });
      en.set('elastic', energy.load, energy.elastic, 'pfa-el', { dot: true });
      en.set('fracture', energy.load, energy.fracture, 'pfa-fr', { dot: true });
      stream.goto(0);
      fit();
      if (window.ResizeObserver) new ResizeObserver(fit).observe(live);
      else window.addEventListener('resize', fit);
      bar = new Site.StepBar(fig.querySelector('.pfa-bar'), { n: frames.length, rate: 14, hold: 2, observe: fig, aria: 'Load step',
        start: reduced ? Math.max(0, frames.indexOf(BUSY[1] - 20)) : 0,
        label: function (k) { return 'pin displacement ' + stream.loads[frames[k]].toFixed(3) + ' mm'; },
        onChange: function (k) { show(frames[k]); } });
      fig.classList.remove('is-wait');
      fig.classList.add('is-live');
      pic.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' || e.buttons) toward(e); });
      pic.addEventListener('pointerdown', toward);
    }
    function ask() {
      if (asked) return;
      asked = true;
      Promise.all([Mesh.fetchBytes(fig.dataset.run),
        fetch(fig.dataset.energy).then(function (r) { if (!r.ok) throw new Error(fig.dataset.energy + ': ' + r.status); return r.json(); })])
        .then(start).catch(function () { fig.classList.remove('is-wait'); fig.classList.add('is-plain'); });
    }
    if (window.IntersectionObserver) {
      var io = new IntersectionObserver(function (entries) {
        if (entries.some(function (entry) { return entry.isIntersecting; })) { io.disconnect(); ask(); }
      }, { rootMargin: '100% 0px 100% 0px' });
      io.observe(fig);
    } else ask();

    /* for the checks */
    fig.demo = { ready: function () { return !!bar; }, frames: function () { return frames.slice(); },
      show: function (k) { bar.stop(); bar.wanted = false; bar.set(Math.max(0, frames.indexOf(k))); if (now !== k) show(k); return state(); },
      line: function (x, y) { setLine(x, y); return state(); }, state: state, damageAt: function (x, y) { return damageAt(stream, x, y); },
      bar: function () { return bar; }, viewer: function () { return viewer; } };
    return fig.demo;
  }

  Array.prototype.forEach.call(document.querySelectorAll('figure.pfa'), demo);
})();
