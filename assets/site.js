/* Components of the thesis site: line charts, a video player with a draggable bar, a step bar for the
   mesh viewers, segmented buttons, the section bar and the arrow keys of the overview page. No dependencies. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function el(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function h(tag, cls, parent, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function thousands(v) { return Math.round(v).toLocaleString('en-US'); }
  function short(v) {
    if (v >= 1e6) return (v / 1e6).toFixed(v % 1e6 ? 1 : 0) + 'M';
    if (v >= 1e3) return (v / 1e3).toFixed(0) + 'k';
    return String(v);
  }
  function niceTicks(lo, hi, n) {
    var span = hi - lo, step = Math.pow(10, Math.floor(Math.log10(span / n))), r = span / n / step;
    if (r >= 7.5) step *= 10; else if (r >= 3.5) step *= 5; else if (r >= 1.5) step *= 2;
    var out = [], t = Math.ceil(lo / step - 1e-9) * step;
    for (; t <= hi + step * 1e-9; t += step) out.push(+t.toFixed(10));
    return out;
  }
  /* value of a polyline at x (linear between points), null outside */
  function at(xs, ys, x) {
    if (!xs.length || x < xs[0] - 1e-12 || x > xs[xs.length - 1] + 1e-12) return null;
    var lo = 0, hi = xs.length - 1;
    while (hi - lo > 1) { var m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
    if (ys[lo] == null || ys[hi] == null) return ys[lo] != null ? ys[lo] : ys[hi];
    var w = xs[hi] === xs[lo] ? 0 : (x - xs[lo]) / (xs[hi] - xs[lo]);
    return ys[lo] + w * (ys[hi] - ys[lo]);
  }

  /* ------------------------------------------------------------------ line chart
     spec: title, xlabel, ylabel, x: [lo, hi], y: [lo, hi], ylog, yticks, xticks, yfmt, xfmt,
           series: [{name, x, y, color, width, dash, hidden}], hlines: [{y, name, color, width}],
           legend: [{name, color, width, dash}], height, note (text in the top right), playhead (bool) */
  function Chart(host, spec) {
    this.host = host;
    host.classList.add('chart');
    this.spec = spec;
    this.svg = el('svg', { class: 'chart-svg', role: 'img' }, host);
    if (spec.aria) this.svg.setAttribute('aria-label', spec.aria);
    this.tip = h('div', 'chart-tip', host);
    this.play = null;
    var self = this;
    if (!spec.nohover) {
      this.svg.addEventListener('pointermove', function (e) { self._hover(e); });
      this.svg.addEventListener('pointerleave', function () { self._hover(null); });
    }
    if (window.ResizeObserver) new ResizeObserver(function () { self.draw(); }).observe(host);
    this.draw();
  }
  Chart.prototype.update = function (spec) { for (var k in spec) this.spec[k] = spec[k]; this.draw(); };
  Chart.prototype.sx = function (x) {
    var s = this.spec;
    if (s.xlog) {
      var a = Math.log10(s.x[0]), b = Math.log10(s.x[1]);
      return this.L + (Math.log10(x) - a) / (b - a) * this.W;
    }
    return this.L + (x - s.x[0]) / (s.x[1] - s.x[0]) * this.W;
  };
  Chart.prototype.sy = function (y) {
    var s = this.spec;
    if (s.ylog) {
      var a = Math.log10(s.y[0]), b = Math.log10(s.y[1]);
      return this.T + this.H - (Math.log10(Math.max(y, s.y[0] * 1e-3)) - a) / (b - a) * this.H;
    }
    return this.T + this.H - (y - s.y[0]) / (s.y[1] - s.y[0]) * this.H;
  };
  Chart.prototype.draw = function () {
    var s = this.spec, w = Math.max(240, Math.round(this.host.clientWidth)), svg = this.svg;
    var below = !!s.legend && w < 460, H = (s.height || 250) + (below ? 16 * s.legend.length + 8 : 0);
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + H);
    svg.setAttribute('width', w);
    svg.setAttribute('height', H);
    // with a title, room for an axis label with a subscript (e_F) under the title's descenders
    this.L = s.left || 58; this.R = 14; this.T = s.title ? 38 : 12; this.B = 42 + (below ? 16 * s.legend.length + 8 : 0);
    this.W = w - this.L - this.R; this.H = H - this.T - this.B;
    var self = this, L = this.L, T = this.T, W = this.W, HH = this.H;
    if (s.title) {
      var t = el('text', { x: 0, y: 15, class: 'chart-title' }, svg);
      t.textContent = s.title;
    }
    var grid = el('g', { class: 'chart-grid' }, svg);
    var xt = s.xticks || niceTicks(s.x[0], s.x[1], Math.max(3, Math.round(W / 70)));
    var yt = s.yticks || niceTicks(s.y[0], s.y[1], Math.max(3, Math.round(HH / 45)));
    var xf = s.xfmt || function (v) { return String(v); }, yf = s.yfmt || function (v) { return String(v); };
    var axes = el('g', { class: 'chart-axes' }, svg);
    xt.forEach(function (v) {
      var x = self.sx(v);
      el('line', { x1: x, x2: x, y1: T, y2: T + HH }, grid);
      el('line', { x1: x, x2: x, y1: T + HH + 6, y2: T + HH + 10 }, axes);
      var tx = el('text', { x: x, y: T + HH + 23, 'text-anchor': 'middle' }, axes);
      tx.textContent = xf(v);
    });
    yt.forEach(function (v) {
      var y = self.sy(v);
      el('line', { x1: L, x2: L + W, y1: y, y2: y }, grid);
      el('line', { x1: L - 10, x2: L - 6, y1: y, y2: y }, axes);
      var ty = el('text', { x: L - 13, y: y + 4, 'text-anchor': 'end' }, axes);
      ty.textContent = yf(v);
    });
    el('line', { x1: L, x2: L + W, y1: T + HH + 6, y2: T + HH + 6 }, axes);
    el('line', { x1: L - 6, x2: L - 6, y1: T, y2: T + HH }, axes);
    if (s.xlabel) { var xl = el('text', { x: L + W, y: T + HH + 39, 'text-anchor': 'end', class: 'chart-label' }, svg); xl.innerHTML = s.xlabel; }
    if (s.ylabel) { var yl = el('text', { x: 0, y: T - 8, class: 'chart-label' }, svg); yl.innerHTML = s.ylabel; if (s.title) yl.setAttribute('x', L - 6); }
    var clipId = 'c' + Math.random().toString(36).slice(2);
    var cp = el('clipPath', { id: clipId }, el('defs', {}, svg));
    el('rect', { x: L, y: T - 2, width: W, height: HH + 4 }, cp);
    var plot = el('g', { 'clip-path': 'url(#' + clipId + ')' }, svg);
    (s.hlines || []).forEach(function (l) {
      el('line', { x1: L, x2: L + W, y1: self.sy(l.y), y2: self.sy(l.y), stroke: l.color, 'stroke-width': l.width || 1.5 }, plot);
    });
    (s.series || []).forEach(function (sr) {
      if (sr.hidden) return;
      var d = '', pen = false;
      for (var i = 0; i < sr.x.length; i++) {
        if (sr.y[i] == null) { pen = false; continue; }
        d += (pen ? 'L' : 'M') + self.sx(sr.x[i]).toFixed(1) + ' ' + self.sy(sr.y[i]).toFixed(1);
        pen = true;
      }
      el('path', { d: d, fill: 'none', stroke: sr.color, 'stroke-width': sr.width || 1.5, 'stroke-dasharray': sr.dash || 'none',
        'stroke-linejoin': 'round' }, plot);
    });
    (s.scatter || []).forEach(function (sc) {
      for (var i = 0; i < sc.x.length; i++) {
        var c = el('circle', { cx: self.sx(sc.x[i]), cy: self.sy(sc.y[i]), r: sc.r || 3.5, fill: sc.color, 'fill-opacity': 0.8 }, plot);
        var tt = el('title', {}, c);
        tt.textContent = thousands(sc.x[i]) + ' unknowns, ' + sc.y[i].toFixed(2) + ' %';
      }
    });
    if (s.range) {
      var rg = s.range, ry = self.sy(rg.y), rx0 = self.sx(rg.x0), rx1 = self.sx(rg.x1);
      el('line', { x1: rx0, x2: rx1, y1: ry, y2: ry, stroke: rg.color, 'stroke-width': 2.4 }, plot);
      el('line', { x1: rx0, x2: rx0, y1: ry - 6, y2: ry + 6, stroke: rg.color, 'stroke-width': 2 }, plot);
      el('circle', { cx: rx1, cy: ry, r: 4.5, fill: rg.color }, plot);
      var rt = el('title', {}, plot.lastChild);
      rt.textContent = 'adaptive: ' + thousands(rg.x0) + ' → ' + thousands(rg.x1) + ' unknowns, ' + rg.y.toFixed(2) + ' %';
    }
    this.cursor = el('g', { class: 'chart-cursor' }, svg);
    this.hover = el('g', { class: 'chart-hover' }, svg);
    if (s.legend) {
      var lg = el('g', { class: 'chart-legend' }, svg), row = below ? 16 : 14, ly = below ? T + HH + 58 : T + 6;
      var lx = s.legendLeft ? L + 12 : L + W - 12;
      var widest = 0, items = [];
      s.legend.forEach(function (it, i) {
        var tt = el('text', { x: 0, y: ly + row * i + 4 }, lg);
        tt.innerHTML = it.name;
        items.push(tt);
      });
      items.forEach(function (tt) { widest = Math.max(widest, tt.getComputedTextLength()); });
      var x0 = below ? L : (s.legendLeft ? lx : lx - widest - 30);
      if (!below) el('rect', { x: x0 - 6, y: ly - 8, width: widest + 42, height: row * s.legend.length + 4, fill: '#fff', opacity: 0.92 }, lg).parentNode.insertBefore(lg.lastChild, lg.firstChild);
      s.legend.forEach(function (it, i) {
        if (it.dot) el('circle', { cx: x0 + 11, cy: ly + row * i, r: 3.6, fill: it.color, 'fill-opacity': 0.8 }, lg);
        else el('line', { x1: x0, x2: x0 + 22, y1: ly + row * i, y2: ly + row * i, stroke: it.color, 'stroke-width': it.width || 1.5,
          'stroke-dasharray': it.dash || 'none' }, lg);
        items[i].setAttribute('x', x0 + 28);
      });
    }
    if (s.note) {
      var nt = el('text', { x: L + W, y: 15, 'text-anchor': 'end', class: 'chart-note' }, svg);
      nt.innerHTML = s.note;
    }
    if (this.play != null) this.setPlayhead(this.play);
  };
  Chart.prototype._marks = function (g, x, label) {
    var s = this.spec, self = this, X = this.sx(x);
    while (g.firstChild) g.removeChild(g.firstChild);
    if (x == null || X < this.L - 0.5 || X > this.L + this.W + 0.5) return [];
    el('line', { x1: X, x2: X, y1: this.T, y2: this.T + this.H }, g);
    var values = [];
    (s.series || []).forEach(function (sr) {
      if (sr.hidden || sr.noDot) return;
      var y = at(sr.x, sr.y, x);
      if (y == null) return;
      values.push({ name: sr.name, y: y, color: sr.color });
      el('circle', { cx: X, cy: self.sy(y), r: 3.6, fill: '#fff', stroke: sr.color, 'stroke-width': 1.8 }, g);
    });
    if (label) {
      var tw = label.length * 6.6 + 14, lx = Math.max(this.L, Math.min(this.L + this.W - tw, X - tw / 2));
      el('rect', { x: lx, y: this.T - 2 + this.H - 18, width: tw, height: 17, rx: 8.5, class: 'chart-pill' }, g);
      var t = el('text', { x: lx + tw / 2, y: this.T + this.H - 6, 'text-anchor': 'middle', class: 'chart-pill-text' }, g);
      t.textContent = label;
    }
    return values;
  };
  Chart.prototype.setPlayhead = function (x, label) {
    this.play = x;
    if (label != null) this.playLabel = label;
    this._marks(this.cursor, x, this.spec.pill ? this.spec.pill(x) : null);
  };
  Chart.prototype._hover = function (e) {
    var s = this.spec;
    if (!e) { this._marks(this.hover, null); this.tip.style.opacity = 0; this.cursor.style.opacity = 1; return; }
    var r = this.svg.getBoundingClientRect(), px = (e.clientX - r.left) * (this.svg.viewBox.baseVal.width / r.width);
    if (px < this.L || px > this.L + this.W) { this._hover(null); return; }
    var x = s.x[0] + (px - this.L) / this.W * (s.x[1] - s.x[0]);
    if (s.snap) x = s.snap(x);
    var values = this._marks(this.hover, x);
    this.cursor.style.opacity = 0.25;
    var yf = s.tipfmt || s.yfmt || function (v) { return v.toFixed(2); };
    var html = '<b>' + (s.tipx ? s.tipx(x) : x.toFixed(3)) + '</b>';
    values.forEach(function (v) { html += '<br><i style="background:' + v.color + '"></i>' + v.name + ' ' + yf(v.y); });
    (s.hlines || []).forEach(function (l) { if (l.name) html += '<br><i style="background:' + l.color + '"></i>' + l.name + ' ' + yf(l.y); });
    this.tip.innerHTML = html;
    var X = this.sx(x) * r.width / this.svg.viewBox.baseVal.width;
    this.tip.style.opacity = 1;
    var tw = this.tip.offsetWidth;
    this.tip.style.left = (X + 14 + tw > r.width ? X - 14 - tw : X + 14) + 'px';
    this.tip.style.top = (this.T + 6) + 'px';
  };

  /* ------------------------------------------------------------------ video with a draggable bar
     The figure holds a <video>; the bar is added under it. opts: fps, frames, label(frame).
     A click on the picture plays or pauses it; the button at the end of the bar, or a double click, shows the
     figure over the whole screen. */
  function Player(figure, opts) {
    opts = opts || {};
    var video = figure.querySelector('video'), self = this;
    this.video = video;
    this.figure = figure;
    this.fps = opts.fps || +figure.dataset.fps || 30;
    this.frames = opts.frames || +figure.dataset.frames || 0;
    this.label = opts.label || null;
    video.muted = true; video.playsInline = true; video.loop = true;
    video.removeAttribute('controls');
    var bar = h('div', 'vbar', null);
    figure.querySelector('.frame').insertAdjacentElement('afterend', bar);
    this.btn = h('button', 'vplay', bar);
    this.btn.type = 'button';
    this.btn.setAttribute('aria-label', 'Play');
    this.range = h('input', 'vrange', bar);
    this.range.type = 'range';
    this.range.min = 0; this.range.step = 1; this.range.value = 0;
    this.range.setAttribute('aria-label', 'Position in the video');
    this.out = h('span', 'vtime', bar);
    this.full = h('button', 'vfull', bar);
    this.full.type = 'button';
    this.full.title = 'Full screen';
    this.full.setAttribute('aria-label', 'Full screen');
    this.wanted = true;          // the reader has not paused it
    this.seeking = false;
    this.pending = null;
    if (this.frames) { this.range.max = this.frames - 1; this._show(0); }
    function wake() {
      if (video.preload === 'none') {
        video.preload = 'auto';
        if (video.readyState === 0 && video.networkState !== 2) video.load();
      }
    }
    this._wake = wake;
    this.btn.addEventListener('pointerdown', wake);
    video.addEventListener('pointerdown', wake);
    this.range.addEventListener('pointerdown', wake);
    this.range.addEventListener('keydown', wake);
    function meta() {
      if (!self.frames) self.frames = Math.max(1, Math.round(video.duration * self.fps));
      self.range.max = self.frames - 1;
      self._show(self._frame());
    }
    if (video.readyState >= 1) meta(); else video.addEventListener('loadedmetadata', meta);
    function toggle() {
      if (video.paused) { self.wanted = true; self._play(); } else { self.wanted = false; video.pause(); }
    }
    this.btn.addEventListener('click', toggle);
    video.addEventListener('click', toggle);
    this.full.addEventListener('click', function () { self._full(); });
    video.addEventListener('dblclick', function () { self._full(); });
    var resume = false;
    this.range.addEventListener('pointerdown', function () { resume = !video.paused; video.pause(); });
    this.range.addEventListener('input', function () {
      if (!video.paused) { resume = true; video.pause(); }
      self._seek(+self.range.value);
    });
    this.range.addEventListener('change', function () { if (resume && self.wanted) self._play(); resume = false; });
    video.addEventListener('seeked', function () {
      self.seeking = false;
      clearTimeout(self._guard);
      if (self.pending != null) { var p = self.pending; self.pending = null; self._seek(p); }
    });
    video.addEventListener('play', function () { self._state(); self._loop(); });
    video.addEventListener('pause', function () { self._state(); self._show(self._frame()); });
    this._state();
    if (window.IntersectionObserver) {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          self.visible = en.isIntersecting;
          if (en.isIntersecting && self.wanted && !reduced) self._play();
          else if (!en.isIntersecting && !video.paused) video.pause();
        });
      }, { threshold: 0.35 }).observe(figure);
    }
    if (reduced) this.wanted = false;
  }
  Player.prototype._full = function () {
    var fig = this.figure.closest('.soft-views') || this.figure;
    if (document.fullscreenElement === fig) { document.exitFullscreen(); return; }
    if (!fig.requestFullscreen) return;
    this._wake();
    var p = fig.requestFullscreen();
    if (p && p.catch) p.catch(function () {});
  };
  Player.prototype._play = function () { var p = this.video.play(); if (p && p.catch) p.catch(function () {}); };
  Player.prototype._frame = function () { return Math.min(this.frames - 1, Math.floor(this.video.currentTime * this.fps + 1e-6)); };
  Player.prototype._seek = function (i) {
    var self = this;
    this._show(i);
    if (this.seeking) { this.pending = i; return; }
    if (this.video.readyState >= 1) {
      this.seeking = true;
      clearTimeout(this._guard);
      this._guard = setTimeout(function () { self.seeking = false; }, 2000);
    }
    this.video.currentTime = (i + 0.5) / this.fps;
  };
  Player.prototype._show = function (i) {
    if (!this.frames) return;
    this.range.value = i;
    this.range.style.setProperty('--fill', (100 * i / Math.max(1, this.frames - 1)) + '%');
    var t = (i + 0.5) / this.fps, total = this.frames / this.fps;
    this.out.textContent = this.label ? this.label(i) : (t.toFixed(1) + ' / ' + total.toFixed(1) + ' s');
  };
  Player.prototype._state = function () {
    var playing = !this.video.paused;
    this.btn.classList.toggle('playing', playing);
    this.btn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  };
  Player.prototype._loop = function () {
    var self = this, v = this.video;
    if (v.requestVideoFrameCallback) {
      var cb = function () { if (!v.paused) { self._show(self._frame()); v.requestVideoFrameCallback(cb); } };
      v.requestVideoFrameCallback(cb);
    } else {
      var step = function () { if (!v.paused) { self._show(self._frame()); requestAnimationFrame(step); } };
      requestAnimationFrame(step);
    }
  };

  /* ------------------------------------------------------------------ step bar for the mesh viewers
     opts: n (positions 0..n-1), rate (steps per second), hold (s at the end before looping),
           label(i), onChange(i), autoplay, start */
  function StepBar(host, opts) {
    var self = this;
    this.opts = opts;
    this.n = opts.n;
    host.classList.add('vbar');
    this.btn = h('button', 'vplay', host);
    this.btn.type = 'button';
    this.btn.setAttribute('aria-label', 'Play');
    this.range = h('input', 'vrange', host);
    this.range.type = 'range';
    this.range.min = 0; this.range.max = this.n - 1; this.range.step = 1;
    this.range.setAttribute('aria-label', opts.aria || 'Load step');
    this.out = h('span', 'vtime', host);
    this.i = -1;
    this.playing = false;
    this.wanted = opts.autoplay !== false && !reduced;
    this.btn.addEventListener('click', function () {
      if (self.playing) { self.wanted = false; self.stop(); } else { self.wanted = true; if (self.i >= self.n - 1) self.set(0); self.start(); }
    });
    var resume = false;
    this.range.addEventListener('pointerdown', function () { resume = self.playing; self.stop(); });
    this.range.addEventListener('input', function () { if (self.playing) { resume = true; self.stop(); } self.set(+self.range.value); });
    this.range.addEventListener('change', function () { if (resume && self.wanted) self.start(); resume = false; });
    this.set(opts.start != null ? opts.start : 0);
    if (window.IntersectionObserver && opts.observe) {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting && self.wanted) self.start(); else if (!en.isIntersecting) self.stop();
        });
      }, { threshold: 0.3 }).observe(opts.observe);
    }
  }
  StepBar.prototype.set = function (i) {
    i = Math.max(0, Math.min(this.n - 1, i | 0));
    this.range.value = i;
    this.range.style.setProperty('--fill', (100 * i / Math.max(1, this.n - 1)) + '%');
    if (i === this.i) return;
    this.i = i;
    this.out.textContent = this.opts.label ? this.opts.label(i) : String(i);
    if (this.opts.onChange) this.opts.onChange(i);
  };
  StepBar.prototype.start = function () {
    if (this.playing) return;
    var self = this, rate = this.opts.rate || 15, hold = (this.opts.hold || 1.5) * 1000, t0 = null, i0 = this.i, waitUntil = 0;
    this.playing = true;
    this.btn.classList.add('playing');
    this.btn.setAttribute('aria-label', 'Pause');
    function tick(now) {
      if (!self.playing) return;
      if (waitUntil) {
        if (now < waitUntil) { self.raf = requestAnimationFrame(tick); return; }
        waitUntil = 0; t0 = now; i0 = 0; self.set(0);
      }
      if (t0 == null) t0 = now;
      var i = i0 + Math.floor((now - t0) / 1000 * rate);
      if (i >= self.n - 1) { self.set(self.n - 1); waitUntil = now + hold; }
      else self.set(i);
      self.raf = requestAnimationFrame(tick);
    }
    this.raf = requestAnimationFrame(tick);
  };
  StepBar.prototype.stop = function () {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.btn.classList.remove('playing');
    this.btn.setAttribute('aria-label', 'Play');
  };

  /* ------------------------------------------------------------------ segmented buttons */
  function Seg(host, items, onChange, start) {
    host.classList.add('seg');
    host.setAttribute('role', 'tablist');
    var buttons = items.map(function (it, i) {
      var b = h('button', '', host);
      b.type = 'button';
      b.innerHTML = it.label;
      b.setAttribute('role', 'tab');
      b.addEventListener('click', function () { select(i); });
      return b;
    });
    function select(i, quiet) {
      buttons.forEach(function (b, j) { b.classList.toggle('on', i === j); b.setAttribute('aria-selected', i === j); });
      if (!quiet) onChange(items[i], i);
    }
    select(start || 0, true);
    return { select: select, buttons: buttons };
  }

  /* ------------------------------------------------------------------ section bar */
  function sections() {
    var bar = document.querySelector('.secbar');
    if (!bar) return;
    var links = Array.prototype.slice.call(bar.querySelectorAll('a'));
    var targets = links.map(function (a) { return document.querySelector(a.getAttribute('href')); });
    var clicked = null;
    links.forEach(function (a, i) { a.addEventListener('click', function () { clicked = i; }); });
    // a scroll by the reader (not by a click on the bar) ends the choice made by the click
    ['wheel', 'touchstart', 'keydown'].forEach(function (ev) {
      window.addEventListener(ev, function () { clicked = null; }, { passive: true });
    });
    function update() {
      var y = window.scrollY + 120, on = -1, h = window.innerHeight;
      targets.forEach(function (t, i) { if (t && t.offsetTop <= y) on = i; });
      // the last sections may be too short to reach the top: at the bottom of the page take the one clicked, or the last one in view
      if (window.scrollY + h >= document.documentElement.scrollHeight - 4) {
        if (clicked != null && targets[clicked] && targets[clicked].getBoundingClientRect().top < h) on = clicked;
        else targets.forEach(function (t, i) { if (t && t.getBoundingClientRect().top < h * 0.85) on = Math.max(on, i); });
      }
      links.forEach(function (a, i) { a.classList.toggle('on', i === on); });
      // on a narrow screen the bar scrolls sideways: keep the current link in view
      if (on !== shown && on >= 0) {
        var row = links[on].parentElement, rr = row.getBoundingClientRect(), lr = links[on].getBoundingClientRect();
        if (lr.left < rr.left + 8 || lr.right > rr.right - 8) {
          row.scrollTo({ left: Math.max(0, row.scrollLeft + lr.left - rr.left - 24), behavior: 'instant' });
        }
      }
      shown = on;
    }
    var shown = -1;
    window.addEventListener('resize', function () { shown = -1; update(); });
    window.addEventListener('scroll', update, { passive: true });
    update();
  }

  /* ------------------------------------------------------------------ every video of a page
     The two holed-plate movies (data-map="plate") show the load instead of the time: the first load step (0.005 mm)
     is held for 15 frames, then two frames per load step, then the last step is held (both movies draw the load in
     the frame: 0.005 mm in the first frames, not 0). */
  function plateLoad(f) {
    var u = f < 15 ? 0.005 : f >= 815 ? 2 : 0.005 * (Math.floor((f - 15) / 2) + 1);
    return 'Δ = ' + u.toFixed(3) + ' mm';
  }
  function videos() {
    var players = Array.prototype.map.call(document.querySelectorAll('figure.vid'), function (f) {
      return new Player(f, f.dataset.map === 'plate' ? { label: plateLoad } : {});
    });
    var views = document.querySelector('.soft-views');
    if (views) setupVideoViews(views, players.filter(function (p) { return views.contains(p.figure); }));
    return players;
  }

  function setupVideoViews(host, players) {
    var selector = host.querySelector('.view-selector'), active = 0;
    var tabs = Seg(selector, players.map(function (p) { return { label: p.figure.dataset.view }; }), function (_, i) {
      if (i === active) return;
      var previous = players[active], next = players[i];
      var time = previous.video.ended ? 0 : previous.video.currentTime, resume = previous.wanted;
      previous.pending = null;
      previous.wanted = false;
      previous.video.pause();
      previous.figure.hidden = true;
      tabs.buttons[active].tabIndex = -1;
      active = i;
      tabs.buttons[i].tabIndex = 0;
      next.figure.hidden = false;
      next.wanted = resume;
      next._wake();
      next.video.currentTime = time;
      next._show(next._frame());
      if (resume) next._play();
    });
    tabs.buttons.forEach(function (button, i) {
      var player = players[i], figure = player.figure;
      player.video.loop = false;
      player.video.addEventListener('ended', function () {
        if (i === active && player.wanted) tabs.select((i + 1) % players.length);
      });
      button.id = figure.id + '-tab';
      button.setAttribute('aria-controls', figure.id);
      button.tabIndex = i === active ? 0 : -1;
      figure.setAttribute('role', 'tabpanel');
      figure.setAttribute('aria-labelledby', button.id);
      figure.hidden = i !== active;
      button.addEventListener('keydown', function (event) {
        var index;
        if (event.key === 'ArrowRight') index = (i + 1) % players.length;
        else if (event.key === 'ArrowLeft') index = (i + players.length - 1) % players.length;
        else if (event.key === 'Home') index = 0;
        else if (event.key === 'End') index = players.length - 1;
        else return;
        event.preventDefault();
        event.stopPropagation();
        tabs.select(index);
        tabs.buttons[index].focus();
      });
    });
    host.classList.add('is-switchable');
    selector.hidden = false;
  }

  /* ------------------------------------------------------------------ the videos of the cover
     Each card (.cv-clip) holds a still and, over it, a video cut to the same region (the styles do the cutting). A
     video plays in a loop, muted, while a quarter of its card or more is on the screen, and stops when it has left;
     it is shown once it runs, so the still stays where videos may not start by themselves, and where the reader asked
     for less motion nothing is loaded. data-from: the loop starts that many seconds into the video (a long quiet
     beginning is left out). */
  function clips() {
    var vids = Array.prototype.slice.call(document.querySelectorAll('.cv-clip video'));
    if (!vids.length || reduced) return vids;
    function play(v) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
    vids.forEach(function (v) {
      var from = +v.dataset.from || 0;
      v.muted = true; v.playsInline = true; v.loop = !from;
      if (from) {
        v.addEventListener('loadedmetadata', function () { if (v.currentTime < from) v.currentTime = from; });
        v.addEventListener('ended', function () { v.currentTime = from; play(v); });
      }
      v.addEventListener('timeupdate', function () {
        if (!v.paused && !v.seeking && v.currentTime >= from) v.classList.add('on');
      });
    });
    function run(v, on) {
      if (on) { if (v.preload === 'none') v.preload = 'auto'; play(v); } else if (!v.paused) v.pause();
    }
    if (window.IntersectionObserver) {
      // the card is watched, not the video: the video is the whole movie, mostly outside the card
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { run(en.target.clipVideo, en.intersectionRatio >= 0.25); });
      }, { threshold: [0, 0.25] });
      vids.forEach(function (v) { var card = v.closest('.pic') || v.parentNode; card.clipVideo = v; io.observe(card); });
    } else vids.forEach(function (v) { run(v, true); });
    return vids;
  }

  /* ------------------------------------------------------------------ the moving hole of the cover
     The cut-cell grids of the design optimization scene's eleven designs, shown one after the other, up and back, while a
     quarter of the picture or more is on the screen; the other pictures are loaded when it comes near. Where less
     motion is asked for, the picture of the middle design stays. */
  function flips() {
    return Array.prototype.map.call(document.querySelectorAll('.cv-flip'), function (box) {
      var heights = box.dataset.heights.split(' ').map(Number), first = box.querySelector('img');
      var at = heights.indexOf(48), dir = 1, timer = null, loaded = false;
      if (at < 0) at = 0;
      function tag(v) { return v.toFixed(1).replace('.', '_'); }
      function load() {
        if (loaded) return;
        loaded = true;
        box.innerHTML = '';
        heights.forEach(function (v, i) {
          var img = i === at ? first : h('img', '', null);
          if (i !== at) {
            img.src = box.dataset.stem + tag(v) + '.webp'; img.alt = first.alt.replace('48 mm', v.toFixed(1) + ' mm'); img.decoding = 'async';
          }
          img.className = i === at ? 'is-on' : '';
          box.appendChild(img);
        });
      }
      function show(i) {
        at = i;
        Array.prototype.forEach.call(box.children, function (img, k) { img.className = k === i ? 'is-on' : ''; });
      }
      function step() {
        if (at + dir < 0 || at + dir >= heights.length) dir = -dir;
        show(at + dir);
      }
      function run(on) {
        if (on && !timer) timer = setInterval(step, 900);
        if (!on && timer) { clearInterval(timer); timer = null; }
      }
      if (!reduced && window.IntersectionObserver) {
        var near = new IntersectionObserver(function (entries) {
          if (entries[entries.length - 1].isIntersecting) { load(); near.disconnect(); }
        }, { rootMargin: '300px 0px' });
        near.observe(box);
        new IntersectionObserver(function (entries) {
          var e = entries[entries.length - 1];
          if (e.intersectionRatio >= 0.25) load();
          run(e.intersectionRatio >= 0.25);
        }, { threshold: [0, 0.25] }).observe(box);
      }
      return { show: show, at: function () { return heights[at]; } };
    });
  }

  /* ------------------------------------------------------------------ the overview page as slides
     Arrow right and arrow left go to the next and the previous stop, as do PageDown, PageUp and the space bar
     (not while a bar is being used, and not with Alt, which is the browser's own back and forward). A stop is the top
     of a scene; a scene marked data-steps (the cover) that is taller than the window has more stops: one window
     further down at a time (less a tenth, so that a little of what was seen stays), and last the place where its foot
     meets the foot of the window.
     Scrolling with the wheel or the touchpad is left alone except at its end: a scroll that stops a little short of
     a stop, or that came from another one and ran a little past this one, is finished on the stop, so that the scene
     is seen whole. A scroll that has only just left a stop is not taken back: one notch of the wheel must move
     the page. (CSS scroll snapping was tried first; in Chromium it takes that single notch back.) */
  function keys() {
    var scenes = Array.prototype.slice.call(document.querySelectorAll('section.scene'));
    if (!scenes.length) return;
    var bar = document.querySelector('.secbar');
    function room() { return window.innerHeight - (bar ? bar.offsetHeight : 0); }      // the height a scene fills
    function top(sc) { return sc.offsetTop - (bar ? bar.offsetHeight : 0); }
    /* the stops from the top of the page down: y, the scene i, k = 0 at its top and 1, 2 ... below it, foot for the
       last one of a scene with data-steps, tall for the top of a scene taller than the window */
    function stops() {
      var R = room(), out = [];
      scenes.forEach(function (sc, i) {
        var T = top(sc), H = sc.offsetHeight, tall = H > R + 2;
        out.push({ y: T, i: i, k: 0, tall: tall, foot: false });
        if (!tall || !sc.hasAttribute('data-steps')) return;
        var end = T + H - R, k = 1;
        for (var y = T + 0.9 * R; y < end - 0.15 * R; y += 0.9 * R) out.push({ y: Math.round(y), i: i, k: k++, tall: false, foot: false });
        out.push({ y: end, i: i, k: k, tall: false, foot: true });
      });
      return out;
    }
    function at(y) {                                                                     // the stop the page rests on, or null
      var s = stops();
      for (var n = 0; n < s.length; n++) if (Math.abs(s[n].y - y) < 2) return s[n];
      return null;
    }
    function place(st) {      // where a stop is now: after a change of size its scene may have more or fewer stops
      var s = stops().filter(function (x) { return x.i === st.i; });
      if (st.foot) return s[s.length - 1].y;
      for (var n = 0; n < s.length; n++) if (s[n].k === st.k) return s[n].y;
      return s[0].y;
    }
    // a slider dragged with the mouse gives the keys back, so that the arrows turn the page again; reached with Tab it keeps them
    document.addEventListener('pointerup', function () {
      setTimeout(function () {
        var a = document.activeElement;
        if (a && a.tagName === 'INPUT' && a.type === 'range') a.blur();
      }, 0);
    });
    var aim = -1, aimAt = 0;      // the stop the last key asked for (its place in the list), and when
    var rest = window.scrollY, held = at(rest);      // where the last scroll ended, and the stop it rests on (or null)
    var busy = Date.now() + 1000, sizing = false;    // no finishing while a key's own scroll runs, nor while the window changes size
    window.addEventListener('keydown', function (e) {
      var t = e.target, tag = t && t.tagName, space = e.key === ' ' || e.key === 'Spacebar';
      var fwd = e.key === 'ArrowRight' || e.key === 'PageDown' || (space && !e.shiftKey);
      var back = e.key === 'ArrowLeft' || e.key === 'PageUp' || (space && e.shiftKey);
      if (!fwd && !back) return;
      if (e.altKey || e.ctrlKey || e.metaKey || (e.shiftKey && !space) || document.fullscreenElement) return;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
      if (space && (tag === 'BUTTON' || tag === 'A' || tag === 'VIDEO' || tag === 'SUMMARY')) return;      // the space bar presses what has the focus
      var s = stops(), y = window.scrollY, cur = 0, to, now = Date.now();
      s.forEach(function (st, n) { if (st.y <= y + 8) cur = n; });
      if (aim >= 0 && now - aimAt < 700) to = aim + (fwd ? 1 : -1);      // pressed again while the page is still scrolling
      else if (fwd) to = cur + 1;
      else to = y > s[cur].y + 8 ? cur : cur - 1;
      to = Math.max(0, Math.min(s.length - 1, to));
      aim = to; aimAt = now; busy = now + 900;
      e.preventDefault();
      window.scrollTo({ top: s[to].y, behavior: reduced ? 'auto' : 'smooth' });
    });

    if (!('onscrollend' in window)) return;      // without the event the page simply scrolls as any page does
    function note() { rest = window.scrollY; held = at(rest); }
    window.addEventListener('load', note);
    window.addEventListener('pageshow', note);
    document.addEventListener('scrollend', function () {
      var y = window.scrollY, from = rest, way = y > from ? 1 : -1, R = room(), to = null;
      rest = y;
      if (sizing) return;
      held = at(y);
      if (held || y === from || Date.now() < busy || document.fullscreenElement) return;
      if (window.innerWidth < 981 || window.innerHeight < 600) return;      // one column, or a window too low for whole scenes
      stops().forEach(function (st) {
        var T = st.y, gap = (T - y) * way, lim;      // gap > 0: the stop is still ahead; gap < 0: the scroll has passed it
        if (gap > 0) lim = 0.3 * R;                                           // stopped short of it: go on
        else if (way > 0 && st.tall) lim = 0;                                 // the top of a scene taller than the window: its lower part stays in reach
        else lim = (T - from) * way >= 0.3 * R ? 0.25 * R : 32;               // came from afar and ran past it: come back; only just left it: stay
        if (Math.abs(gap) <= lim && (to === null || Math.abs(T - y) < Math.abs(to - y))) to = T;
      });
      if (to !== null) window.scrollTo({ top: to, behavior: reduced ? 'auto' : 'smooth' });
    });
    // a window that changes size (F11, another screen, a video leaving the full screen) stays on its stop
    window.addEventListener('resize', function () {
      if (!held || sizing || document.fullscreenElement) return;
      var st = held;
      sizing = true;
      requestAnimationFrame(function () {
        window.scrollTo({ top: place(st), behavior: 'instant' });
        rest = window.scrollY; held = at(rest) || st; sizing = false;
      });
    });
    // a video that leaves the full screen: the browser puts the page back where it was, give or take a pixel or two
    // (while the page has no scroll bar it is a little wider, and pictures in view a little larger, so what is in view
    // shifts when the bar returns). The page goes back onto the stop it rested on when the video went to full screen.
    var onFull = null;
    document.addEventListener('fullscreenchange', function () {
      if (document.fullscreenElement) { onFull = held; return; }
      var st = onFull;
      onFull = null;
      if (!st || sizing) return;
      sizing = true;
      requestAnimationFrame(function () {
        window.scrollTo({ top: place(st), behavior: 'instant' });
        rest = window.scrollY; held = at(rest) || st; sizing = false;
      });
    });
  }

  // ------------------------------------------------------------------ a lens on COMSOL's mesh (overview, the problem)
  /* figure.lens: the plate on the left, with a frame that follows the pointer; on the right the framed part, drawn from
     the mesh itself (Mesh.Viewer of mesh.js) at --k CSS pixels per millimetre, so that the smallest elements can be told
     apart. data-at is the first centre of the frame (mm), data-box the part of the plane the picture of the plate shows
     (x0 y0 x1 y1 in mm, y upwards), data-geometry the plate. The mesh file is fetched when the figure comes near the
     screen. Without WebGL, or if the file does not arrive, the two pictures stay as they are: the right one shows the
     first position at the same scale. The figure tells its state by a class: is-live once the mesh is drawn, is-used
     after the first move of the pointer, is-plain where it stays two pictures. */
  function lens() {
    var fig = document.querySelector('figure.lens');
    if (!fig) return null;
    var map = fig.querySelector('.lens-map'), box = fig.querySelector('.lens-box'), view = fig.querySelector('.lens-view'),
      K = parseFloat(fig.style.getPropertyValue('--k')), B = fig.dataset.box.split(' ').map(Number),
      at = fig.dataset.at.split(' ').map(Number), viewer = null, asked = false;
    var live = view.querySelector('.lens-live');

    /* the frame around (x, y), kept inside the picture of the plate; returns the centre it ends up with */
    function place(x, y) {
      var hw = live.clientWidth / 2 / K, hh = live.clientHeight / 2 / K;
      x = B[2] - B[0] <= 2 * hw ? (B[0] + B[2]) / 2 : Math.max(B[0] + hw, Math.min(B[2] - hw, x));
      y = B[3] - B[1] <= 2 * hh ? (B[1] + B[3]) / 2 : Math.max(B[1] + hh, Math.min(B[3] - hh, y));
      at = [x, y];
      box.style.left = 100 * (x - hw - B[0]) / (B[2] - B[0]) + '%';
      box.style.top = 100 * (B[3] - y - hh) / (B[3] - B[1]) + '%';
      box.style.width = 200 * hw / (B[2] - B[0]) + '%';
      box.style.height = 200 * hh / (B[3] - B[1]) + '%';
      if (viewer) viewer.setView({ cx: x, cy: y, k: K }, false, true);
      return at;
    }
    function toward(e) {
      var r = map.getBoundingClientRect();
      place(B[0] + (e.clientX - r.left - map.clientLeft) / map.clientWidth * (B[2] - B[0]),
        B[3] - (e.clientY - r.top - map.clientTop) / map.clientHeight * (B[3] - B[1]));
      fig.classList.add('is-used');
    }
    place(at[0], at[1]);
    if (window.ResizeObserver) new ResizeObserver(function () { place(at[0], at[1]); }).observe(view);
    else window.addEventListener('resize', function () { place(at[0], at[1]); });

    function start(buf) {
      viewer = new Mesh.Viewer(live, { geometry: JSON.parse(fig.dataset.geometry), still: true });
      viewer.contours = false;
      viewer.showComsol(new Mesh.ComsolData(buf));
      place(at[0], at[1]);
      fig.classList.add('is-live');
      map.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' || e.buttons) toward(e); });
      map.addEventListener('pointerdown', function (e) {
        if (e.pointerType !== 'mouse' && map.setPointerCapture) map.setPointerCapture(e.pointerId);
        toward(e);
      });
    }
    function ask() {
      if (asked) return;
      asked = true;
      Mesh.fetchBytes(fig.dataset.mesh).then(start).catch(function () { fig.classList.add('is-plain'); });
    }
    if (!window.Mesh || !Mesh.supported()) fig.classList.add('is-plain');
    else if (window.IntersectionObserver) {
      var io = new IntersectionObserver(function (entries) {
        if (entries.some(function (en) { return en.isIntersecting; })) { io.disconnect(); ask(); }
      }, { rootMargin: '100% 0px 100% 0px' });
      io.observe(fig);
    } else ask();
    var api = { place: place, centre: function () { return at.slice(); }, scale: K, viewer: function () { return viewer; } };
    fig.lens = api;
    return api;
  }

  /* ------------------------------------------------------------------ the designs of the design optimization scene
     Two pictures per design, the fitted mesh and the cut-cell grid, shown one design after the other, up and back, while
     the scene is on the screen; the slider selects a design and the round button stops and starts playback. The
     pictures of the other designs are loaded when the scene comes near; where less motion is asked for, nothing moves by
     itself. */
  function designs() {
    var fig = document.querySelector('.mld');
    if (!fig) return null;
    var heights = fig.dataset.heights.split(' ').map(Number);
    var panes = Array.prototype.slice.call(fig.querySelectorAll('.mld-pic'));
    var slider = fig.querySelector('.mld-position');
    var label = fig.querySelector('.mld-at b'), btn = fig.querySelector('.mld-play');
    var at = heights.indexOf(48), dir = 1, timer = null, loaded = false, visible = false, wanted = !reduced;
    function tag(v) { return v.toFixed(1).replace('.', '_'); }
    function load() {
      if (loaded) return;
      loaded = true;
      panes.forEach(function (pane) {
        var first = pane.querySelector('img');
        pane.innerHTML = '';
        heights.forEach(function (v, i) {
          var img = i === at ? first : h('img', '', null);
          if (i !== at) { img.src = pane.dataset.stem + tag(v) + '.webp'; img.alt = first.alt.replace('48 mm', v.toFixed(1) + ' mm'); img.decoding = 'async'; }
          img.className = i === at ? 'is-on' : '';
          pane.appendChild(img);
        });
      });
    }
    function show(i) {
      at = i;
      panes.forEach(function (pane) {
        Array.prototype.forEach.call(pane.children, function (img, k) { img.className = k === i ? 'is-on' : ''; });
      });
      label.textContent = heights[i].toFixed(1);
      slider.value = i;
      slider.setAttribute('aria-valuetext', label.textContent + ' mm');
    }
    function step() {
      if (at + dir < 0 || at + dir >= heights.length) dir = -dir;
      show(at + dir);
    }
    function run() {
      var on = wanted && visible;
      if (on && !timer) timer = setInterval(step, 900);
      if (!on && timer) { clearInterval(timer); timer = null; }
      btn.classList.toggle('playing', wanted);
      btn.setAttribute('aria-label', wanted ? 'Pause' : 'Play');
    }
    btn.addEventListener('click', function () { load(); wanted = !wanted; run(); });
    slider.max = heights.length - 1;
    slider.addEventListener('input', function () {
      load(); wanted = false; run(); show(slider.valueAsNumber);
    });
    if (window.IntersectionObserver) {
      new IntersectionObserver(function (entries) {
        var e = entries[entries.length - 1];
        if (e.isIntersecting) load();
        visible = e.intersectionRatio >= 0.4;
        run();
      }, { rootMargin: '300px 0px', threshold: [0, 0.4] }).observe(fig);
    } else { load(); visible = true; run(); }
    run();
    return { show: show, at: function () { return heights[at]; } };
  }

  /* ------------------------------------------------------------------ the stage summaries
     The Stage 3 summary uses the local reader. Other PDFs use the browser's viewer in a frame that is made when its block comes near the screen; a
     line of the outline beside it opens its page there. Where a browser shows no PDF inside a page (most phones), no
     frame is made: the box and the lines of the outline then open the file itself, in a new tab. */
  /* On the copy that goes online (build/seal.py) a summary is stored encrypted: the box then names it in data-sealed, and
     the key that the password gave (build/seal.py, the page that asks for it) opens it here into a blob, which takes the
     place of the file in the frame and in every link of the box. */
  var SEAL_KEY = 'thesis-key-v1';
  function unseal(url) {
    var saved = window.THESIS_KEY || null;                          // set by the password page when storage is blocked
    try { saved = saved || localStorage.getItem(SEAL_KEY); } catch (e) { /* storage blocked */ }
    if (!saved || !(window.crypto && crypto.subtle)) return Promise.reject(new Error('locked'));
    var raw = Uint8Array.from(atob(saved), function (c) { return c.charCodeAt(0); });
    return Promise.all([
      fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }),
      crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt'])
    ]).then(function (v) {
      var buf = new Uint8Array(v[0]);
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.subarray(0, 12) }, v[1], buf.subarray(12));
    }).then(function (pdf) { return URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' })); });
  }
  function swapFile(box, url) {
    var old = box.dataset.file, name = old.split('/').pop();
    Array.prototype.forEach.call(box.querySelectorAll('a[href]'), function (a) {
      var h = a.getAttribute('href');
      if (h.indexOf(old) === 0) a.setAttribute('href', url + h.slice(old.length));
      if (a.hasAttribute('download')) a.setAttribute('download', name);
    });
    box.dataset.file = url;
  }

  function docs() {
    var boxes = Array.prototype.slice.call(document.querySelectorAll('.sdoc'));
    var small = window.matchMedia && matchMedia('(max-width: 720px)').matches;
    var viewer = !(navigator.pdfViewerEnabled === false || small);
    boxes.forEach(function (box, k) {
      if (!box.dataset.file) return;                                  // a paper online only at its journal: the card stays
      var stage3 = box.dataset.file.endsWith('/stage3_summary.pdf');
      function display() {
        if (!stage3) { if (viewer) frameBox(box, k); return; }
        import('./stage3-reader.js').then(function (reader) { return reader.mount(box); })
          .catch(function () { if (viewer) frameBox(box, k); });
      }
      if (!box.dataset.sealed) { display(); return; }
      box.classList.add('is-sealed');
      unseal(box.dataset.sealed).then(function (url) {
        swapFile(box, url);
        box.classList.remove('is-sealed');
        display();
      }, function () { box.classList.add('is-locked'); });
    });
    return boxes;
  }

  function frameBox(box, k) {
    var asked = /(?:^#|&)page=(\d+)/.exec(location.hash);           // a link to a page of the document: stage2/#page=2
    (function () {
      var view = box.querySelector('.sdoc-view'), frame = null, lines = box.querySelectorAll('.sdoc-toc a');
      var first = k === 0 && asked ? +asked[1] : 1;
      function open(page) {
        var next = document.createElement('iframe');
        next.title = box.dataset.title;
        next.src = box.dataset.file + '#page=' + page + '&view=FitH';
        if (frame) view.replaceChild(next, frame); else view.appendChild(next);
        frame = next;
        box.classList.add('is-pdf');
      }
      Array.prototype.forEach.call(lines, function (a) {
        a.addEventListener('click', function (e) {
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button) return;     // a new tab when one is asked for
          e.preventDefault();
          open(+a.dataset.page || 1);
          Array.prototype.forEach.call(lines, function (b) { b.classList.toggle('is-on', b === a); });
          var r = view.getBoundingClientRect();
          if (r.top < 0 || r.bottom > innerHeight) view.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
        });
      });
      if (window.IntersectionObserver) {
        var io = new IntersectionObserver(function (entries) {
          if (!frame && entries.some(function (en) { return en.isIntersecting; })) { open(first); io.disconnect(); }
        }, { rootMargin: '400px 0px' });
        io.observe(view);
      } else open(first);
      if (first > 1) {
        for (var i = 0; i < lines.length; i++) if (+lines[i].dataset.page === first) { lines[i].classList.add('is-on'); break; }
      }
    })();
  }

  window.Site = { Chart: Chart, Player: Player, StepBar: StepBar, Seg: Seg, sections: sections, videos: videos, clips: clips, keys: keys,
    lens: lens, docs: docs, designs: designs, flips: flips,
    thousands: thousands, short: short, at: at };
})();
