/* Mesh pages of the thesis site: decoders of the stored runs and a WebGL viewer.
   No dependencies. The data files are written by build/build_adaptive.py (see its header for the layout). */
(function () {
  'use strict';

  // ------------------------------------------------------------------ reading the files

  function Reader(bytes, pos) { this.b = bytes; this.p = pos || 0; }
  Reader.prototype.v = function () {
    var x = 0, scale = 1, c;
    do { c = this.b[this.p++]; x += (c & 127) * scale; scale *= 128; } while (c & 128);
    return x;
  };
  Reader.prototype.increasing = function () {
    var n = this.v(), a = new Uint32Array(n), x = 0;
    for (var i = 0; i < n; i++) { x += this.v(); a[i] = x; }
    return a;
  };
  Reader.prototype.raw = function (n) { var a = this.b.subarray(this.p, this.p + n); this.p += n; return a; };
  Reader.prototype.zig = function () { var z = this.v(); return (z % 2) ? -(z + 1) / 2 : z / 2; };
  Reader.prototype.zigzagDeltas = function (n) {
    var a = new Int32Array(n), x = 0;
    for (var i = 0; i < n; i++) { x += this.zig(); a[i] = x; }
    return a;
  };

  function header(bytes, pos, magic) {
    var m = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
    if (m !== magic) throw new Error('not a ' + magic + ' file');
    var n = bytes[pos + 4] | (bytes[pos + 5] << 8) | (bytes[pos + 6] << 16) | (bytes[pos + 7] << 24);
    var meta = JSON.parse(new TextDecoder().decode(bytes.subarray(pos + 8, pos + 8 + n)));
    return { meta: meta, pos: pos + 8 + n };
  }

  /* An adaptive run: the starting mesh and every stored step as changes. goto(k) gives the state of step k. */
  function AdaptiveStream(bytes, pos) {
    var h = header(bytes, pos || 0, 'CCA1'), r = new Reader(bytes, h.pos);
    this.meta = h.meta;
    this.loads = h.meta.loads;
    this.cols = h.meta.cols;
    this.unit = h.meta.unit;
    this.x0 = h.meta.x0;
    this.steps = [];
    for (var k = 0; k < h.meta.steps; k++) {
      var removed = r.increasing(), added = r.increasing(), idx = r.increasing();
      this.steps.push({ removed: removed, added: added, idx: idx, val: r.raw(idx.length) });
    }
    this.end = r.p;
    this.grid = new Uint8Array((h.meta.rows + 1) * (h.meta.cols + 1));
    this.leaves = new Set();
    this.at = -1;
    this.version = 0;
  }
  AdaptiveStream.prototype.goto = function (k) {
    k = Math.max(0, Math.min(this.steps.length - 1, k | 0));
    if (k === this.at) return;
    if (k < this.at) { this.grid.fill(0); this.leaves.clear(); this.at = -1; }
    while (this.at < k) {
      var s = this.steps[++this.at], i;
      for (i = 0; i < s.removed.length; i++) this.leaves.delete(s.removed[i]);
      for (i = 0; i < s.added.length; i++) this.leaves.add(s.added[i]);
      for (i = 0; i < s.idx.length; i++) this.grid[s.idx[i]] = s.val[i];
    }
    this.version++;
  };
  /* Cells of the current state into an ArrayBuffer: per cell x0, y0, size (float32) and the damage at the
     corners (x0,y0), (x1,y0), (x1,y1), (x0,y1) as bytes. Returns the number of cells. */
  AdaptiveStream.prototype.pack = function (buffer) {
    var f = new Float32Array(buffer), u = new Uint8Array(buffer), n = 0, cols = this.cols, nc = cols + 1,
      unit = this.unit, x0 = this.x0, g = this.grid;
    this.leaves.forEach(function (key) {
      var level = key & 7, cell = (key - level) / 8, j = Math.floor(cell / cols), i = cell - j * cols, s = 1 << level,
        a = j * nc + i, b = (j + s) * nc + i, o = n * 4, ob = n * 16 + 12;
      f[o] = x0 + i * unit; f[o + 1] = j * unit; f[o + 2] = s * unit;
      u[ob] = g[a]; u[ob + 1] = g[a + s]; u[ob + 2] = g[b + s]; u[ob + 3] = g[b];
      n++;
    });
    return n;
  };
  AdaptiveStream.prototype.cellCount = function () { return this.leaves.size; };
  AdaptiveStream.prototype.maxCells = function () {
    var most = 0, size = 0, k;
    for (k = 0; k < this.steps.length; k++) {
      size += this.steps[k].added.length - this.steps[k].removed.length;
      if (size > most) most = size;
    }
    return most;
  };

  /* Several adaptive streams in one file (the hole positions). */
  function streams(buffer) {
    var bytes = new Uint8Array(buffer), h = header(bytes, 0, 'CCH1'), pos = h.pos, out = [];
    h.meta.streams.forEach(function (s) {
      var st = new AdaptiveStream(bytes, pos);
      st.holeY = s.hole_y;
      out.push(st);
      pos += s.bytes;
    });
    return out;
  }

  /* COMSOL's fitted mesh and its damage every 0.02 mm. */
  function ComsolData(buffer) {
    var bytes = new Uint8Array(buffer), h = header(bytes, 0, 'CCC1'), r = new Reader(bytes, h.pos), m = h.meta, i, k;
    this.meta = m;
    this.loads = m.loads;
    var qx = r.zigzagDeltas(m.nodes), qy = r.zigzagDeltas(m.nodes);
    var first = r.zigzagDeltas(m.quads), rel = new Int32Array(m.quads * 3);
    for (i = 0; i < rel.length; i++) rel[i] = r.zig();
    var tris = r.zigzagDeltas(m.triangles * 3);
    this.snaps = [];
    for (k = 0; k < m.loads.length; k++) {
      var idx = r.increasing();
      this.snaps.push({ idx: idx, val: r.raw(idx.length) });
    }
    // vertices: every quadrilateral as two triangles, every triangle once; each element carries its own
    // corner coordinates (u, v, w) so that the shader can draw its edges, and its size
    var nv = m.quads * 6 + m.triangles * 3;
    this.count = nv;
    this.pos = new Float32Array(nv * 2);
    this.size = new Float32Array(nv);
    this.uvw = new Uint8Array(nv * 4);
    this.node = new Uint32Array(nv);
    this.damage = new Uint8Array(nv);
    var s = m.scale, v = 0, self = this;
    function put(n, u, w, ww, h) {
      self.pos[2 * v] = qx[n] * s; self.pos[2 * v + 1] = qy[n] * s;
      self.size[v] = h; self.uvw[4 * v] = u; self.uvw[4 * v + 1] = w; self.uvw[4 * v + 2] = ww;
      self.node[v] = n; v++;
    }
    function area(a, b, c) {
      return 0.5 * ((qx[b] - qx[a]) * (qy[c] - qy[a]) - (qx[c] - qx[a]) * (qy[b] - qy[a])) * s * s;
    }
    for (i = 0; i < m.quads; i++) {
      var c0 = first[i], c1 = c0 + rel[3 * i], c2 = c0 + rel[3 * i + 1], c3 = c0 + rel[3 * i + 2];
      var hq = Math.sqrt(Math.abs(area(c0, c1, c2) + area(c0, c2, c3)));
      put(c0, 0, 0, 255, hq); put(c1, 255, 0, 255, hq); put(c2, 255, 255, 255, hq);
      put(c0, 0, 0, 255, hq); put(c2, 255, 255, 255, hq); put(c3, 0, 255, 255, hq);
    }
    for (i = 0; i < m.triangles; i++) {
      var t0 = tris[3 * i], t1 = tris[3 * i + 1], t2 = tris[3 * i + 2];
      var ht = Math.sqrt(2 * Math.abs(area(t0, t1, t2)));
      put(t0, 0, 0, 255, ht); put(t1, 255, 0, 0, ht); put(t2, 0, 255, 0, ht);
    }
    this.nodeDamage = new Uint8Array(m.nodes);
    this.at = -1;
    this.version = 0;
  }
  /* State of snapshot k (k = -1: before the first, no damage). */
  ComsolData.prototype.goto = function (k) {
    k = Math.max(-1, Math.min(this.snaps.length - 1, k | 0));
    if (k === this.at) return;
    if (k < this.at) { this.nodeDamage.fill(0); this.at = -1; }
    while (this.at < k) {
      var s = this.snaps[++this.at];
      for (var i = 0; i < s.idx.length; i++) this.nodeDamage[s.idx[i]] = s.val[i];
    }
    var d = this.damage, nd = this.nodeDamage, node = this.node;
    for (var v = 0; v < d.length; v++) d[v] = nd[node[v]];
    this.version++;
  };
  /* Snapshot nearest to the load u (mm); -1 before the first half interval. */
  ComsolData.prototype.snapshotAt = function (u) {
    var best = -1, gap = Math.abs(u);
    for (var k = 0; k < this.loads.length; k++) {
      var g = Math.abs(this.loads[k] - u);
      if (g < gap - 1e-12) { gap = g; best = k; }
    }
    return best;
  };

  // ------------------------------------------------------------------ WebGL

  var PHASE = [[0, '#ffffff'], [0.15, '#fde3cf'], [0.45, '#f6a47c'], [0.75, '#d8432f'], [1, '#7a0c1c']];
  var VOID = [0xd9 / 255, 0xd9 / 255, 0xdc / 255];

  function hex(c) { return [parseInt(c.substr(1, 2), 16), parseInt(c.substr(3, 2), 16), parseInt(c.substr(5, 2), 16)]; }
  function lut() {
    var out = new Uint8Array(256 * 4);
    for (var i = 0; i < 256; i++) {
      var t = i / 255, k = 0;
      while (k < PHASE.length - 2 && t > PHASE[k + 1][0]) k++;
      var a = PHASE[k], b = PHASE[k + 1], w = (t - a[0]) / (b[0] - a[0]), ca = hex(a[1]), cb = hex(b[1]);
      for (var c = 0; c < 3; c++) out[4 * i + c] = Math.round(ca[c] + w * (cb[c] - ca[c]));
      out[4 * i + 3] = 255;
    }
    return out;
  }

  var FRAG_HEAD = [
    '#extension GL_OES_standard_derivatives : enable',
    'precision highp float;',
    'uniform sampler2D u_lut;',
    'uniform float u_px;',        // device pixels per mm
    'uniform float u_contour;',   // visibility of the contours d = 0.2, 0.5, 0.9
    'uniform float u_strength;',  // how far a mesh line goes from the colour under it to black
    'varying float v_h;',
    'float iso(float d, float level, float fw) { return clamp(1.1 - abs(d - level) / fw, 0.0, 1.0); }',
    'vec3 paint(float d, float dist) {',
    '  vec3 col = texture2D(u_lut, vec2(d * 255.0 / 256.0 + 0.5 / 256.0, 0.5)).rgb;',
    '  float cellPx = v_h * u_px;',
    '  float lines = smoothstep(2.6, 4.6, cellPx);',
    '  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));',
    '  float fade = clamp((luma - 0.72) / 0.23, 0.0, 1.0);',
    '  float tone = (1.0 - lines) * clamp(0.45 + 0.1 * log2(2.0 / max(cellPx, 0.25)), 0.3, 0.72);',
    '  col = mix(col, vec3(0.0), tone * u_strength * fade);',
    '  float cover = clamp(1.05 - dist, 0.0, 1.0);',
    '  col = mix(col, vec3(0.0), cover * lines * u_strength);',
    '  float fw = max(fwidth(d), 1e-5);',
    '  vec2 g = vec2(dFdx(d), dFdy(d));',
    '  float gl = length(g);',
    '  vec2 t = gl > 1e-7 ? vec2(-g.y, g.x) / gl : vec2(1.0, 0.0);',
    '  float s = dot(gl_FragCoord.xy, t);',
    '  float c2 = iso(d, 0.2, fw) * step(fract(s / 10.0), 0.6);',
    '  float c5 = iso(d, 0.5, fw) * step(fract(s / 4.5), 0.42);',
    '  float c9 = iso(d, 0.9, fw);',
    '  return mix(col, vec3(0.0), max(max(c2, c5), c9) * u_contour);',
    '}'
  ].join('\n');

  var CELL_VERT = [
    'attribute vec2 a_corner;',
    'attribute vec3 a_cell;',
    'attribute vec4 a_c;',
    'uniform vec4 u_view;',
    'varying vec2 v_uv;',
    'varying vec4 v_c;',
    'varying float v_h;',
    'void main() {',
    '  vec2 p = a_cell.xy + a_corner * a_cell.z;',
    '  v_uv = a_corner; v_c = a_c; v_h = a_cell.z;',
    '  gl_Position = vec4((p - u_view.xy) * u_view.zw, 0.0, 1.0);',
    '}'
  ].join('\n');

  var CELL_FRAG = FRAG_HEAD + '\n' + [
    'varying vec2 v_uv;',
    'varying vec4 v_c;',
    'void main() {',
    '  float d = mix(mix(v_c.x, v_c.y, v_uv.x), mix(v_c.w, v_c.z, v_uv.x), v_uv.y);',
    '  vec2 fw = max(fwidth(v_uv), vec2(1e-6));',
    '  vec2 e = min(v_uv, 1.0 - v_uv) / fw;',
    '  gl_FragColor = vec4(paint(d, min(e.x, e.y)), 1.0);',
    '}'
  ].join('\n');

  var ELEM_VERT = [
    'attribute vec2 a_pos;',
    'attribute float a_h;',
    'attribute vec4 a_uvw;',
    'attribute float a_d;',
    'uniform vec4 u_view;',
    'varying vec3 v_uvw;',
    'varying float v_d;',
    'varying float v_h;',
    'void main() {',
    '  v_uvw = a_uvw.xyz; v_d = a_d; v_h = a_h;',
    '  gl_Position = vec4((a_pos - u_view.xy) * u_view.zw, 0.0, 1.0);',
    '}'
  ].join('\n');

  var ELEM_FRAG = FRAG_HEAD + '\n' + [
    'varying vec3 v_uvw;',
    'varying float v_d;',
    'void main() {',
    '  vec3 fw = max(fwidth(v_uvw), vec3(1e-6));',
    '  vec2 e = min(v_uvw.xy, 1.0 - v_uvw.xy) / fw.xy;',
    '  float ew = v_uvw.z > 0.995 ? 1e6 : v_uvw.z / fw.z;',
    '  gl_FragColor = vec4(paint(v_d, min(min(e.x, e.y), ew)), 1.0);',
    '}'
  ].join('\n');

  var GEOM_VERT = 'attribute vec2 a_xy; void main() { gl_Position = vec4(a_xy, 0.0, 1.0); }';
  var GEOM_FRAG = [
    'precision highp float;',
    'uniform vec4 u_view;',
    'uniform vec2 u_canvas;',
    'uniform float u_px;',
    'uniform vec4 u_holes[3];',
    'uniform vec4 u_notch;',
    'uniform vec2 u_plate;',
    'uniform vec3 u_void;',
    'void main() {',
    '  vec2 ndc = gl_FragCoord.xy / u_canvas * 2.0 - 1.0;',
    '  vec2 p = ndc / u_view.zw + u_view.xy;',
    '  float px = 1.0 / u_px;',
    '  vec2 q = max(-p, p - u_plate);',
    '  float outside = max(q.x, q.y);',
    '  float hole = 1e9;',
    '  for (int i = 0; i < 3; i++) hole = min(hole, length(p - u_holes[i].xy) - u_holes[i].z);',
    '  vec2 nc = 0.5 * (u_notch.xy + u_notch.zw), nh = 0.5 * (u_notch.zw - u_notch.xy);',
    '  vec2 nd = abs(p - nc) - nh;',
    '  float notch = max(nd.x, nd.y);',
    '  float empty = min(hole, notch);',
    '  float a = clamp(0.5 - empty / px, 0.0, 1.0);',                    // inside a hole or the notch
    '  vec4 col = vec4(u_void * a, a);',
    '  float b = clamp(0.5 + outside / px, 0.0, 1.0);',                  // outside the plate: white
    '  col = col * (1.0 - b) + vec4(1.0) * b;',
    '  float edge = clamp(1.2 - min(abs(hole), abs(outside)) / px, 0.0, 1.0);',
    '  vec3 ink = vec3(0.37);',
    '  col = col * (1.0 - edge) + vec4(ink, 1.0) * edge;',
    '  gl_FragColor = col;',
    '}'
  ].join('\n');

  function compile(gl, vs, fs) {
    function sh(type, src) {
      var s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    var p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var info = { program: p, a: {}, u: {} }, i, n;
    n = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
    for (i = 0; i < n; i++) { var aa = gl.getActiveAttrib(p, i); info.a[aa.name] = gl.getAttribLocation(p, aa.name); }
    n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (i = 0; i < n; i++) { var uu = gl.getActiveUniform(p, i), name = uu.name.replace(/\[0\]$/, ''); info.u[name] = gl.getUniformLocation(p, uu.name); }
    return info;
  }

  function supported() {
    try {
      var c = document.createElement('canvas'), gl = c.getContext('webgl');
      return !!(gl && gl.getExtension('OES_standard_derivatives') && gl.getExtension('ANGLE_instanced_arrays'));
    } catch (e) { return false; }
  }

  /* A viewer: one canvas showing either an adaptive stream or COMSOL's mesh, with the plate drawn over it.
     opts: geometry {width, height, notch, holes}, onView(view) when the user moves or zooms; still: true for a viewer
     that takes no pointer or wheel input and keeps its scale when its size changes (the lens of the overview page). */
  function Viewer(host, opts) {
    this.host = host;
    this.opts = opts || {};
    this.geometry = opts.geometry;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'mesh-canvas';
    host.appendChild(this.canvas);
    var gl = this.canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL is not available');
    this.gl = gl;
    gl.getExtension('OES_standard_derivatives');
    this.inst = gl.getExtension('ANGLE_instanced_arrays');
    this.cellProg = compile(gl, CELL_VERT, CELL_FRAG);
    this.elemProg = compile(gl, ELEM_VERT, ELEM_FRAG);
    this.geomProg = compile(gl, GEOM_VERT, GEOM_FRAG);
    this.lut = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), gl.STATIC_DRAW);
    this.screen = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.screen);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
    this.cells = gl.createBuffer();
    this.cellData = null;
    this.cellCount = 0;
    this.holeY = null;
    this.contours = true;
    this.lines = true;           // false: the damage alone, without the lines of the mesh (the overview's phase field)
    this.view = null;            // {cx, cy, k}: centre (mm) and CSS pixels per mm
    this.dirty = true;
    this.minK = 0; this.maxK = 600;
    this.resize();
    this.fitRect([0, 0, this.geometry.width, this.geometry.height], false);
    if (!this.opts.still) this._bind();
    var self = this;
    if (window.ResizeObserver) new ResizeObserver(function () { self.resize(); }).observe(host);
    else window.addEventListener('resize', function () { self.resize(); });
  }

  Viewer.prototype.resize = function () {
    var r = this.host.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    var fit = this.view && this.w ? this.visibleRect() : null;
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    var g = this.geometry;
    this.minK = Math.min(w / g.width, h / g.height) * 0.92;
    if (fit && this.opts.still) this.view = this.clamp(this.view);
    else if (fit) this.fitRect(fit, false);
    this.draw();
  };

  Viewer.prototype.visibleRect = function () {
    var v = this.view, hw = this.w / 2 / v.k, hh = this.h / 2 / v.k;
    return [v.cx - hw, v.cy - hh, v.cx + hw, v.cy + hh];
  };

  Viewer.prototype.fitRect = function (rect, animate) {
    var rw = rect[2] - rect[0], rh = rect[3] - rect[1];
    var k = Math.min(this.w / rw, this.h / rh);
    this.setView({ cx: (rect[0] + rect[2]) / 2, cy: (rect[1] + rect[3]) / 2, k: k }, animate, true);
  };

  Viewer.prototype.clamp = function (v) {
    var g = this.geometry, k = Math.max(this.minK, Math.min(this.maxK, v.k));
    var hw = this.w / 2 / k, hh = this.h / 2 / k, m = 2;
    var cx = hw * 2 >= g.width + 2 * m ? g.width / 2 : Math.max(hw - m, Math.min(g.width + m - hw, v.cx));
    var cy = hh * 2 >= g.height + 2 * m ? g.height / 2 : Math.max(hh - m, Math.min(g.height + m - hh, v.cy));
    return { cx: cx, cy: cy, k: k };
  };

  Viewer.prototype.setView = function (v, animate, silent) {
    var target = this.clamp(v), self = this;
    if (this._anim) cancelAnimationFrame(this._anim);
    if (!animate || !this.view || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.view = target; this.dirty = true; this.draw();
      if (!silent && this.opts.onView) this.opts.onView(this.view, this);
      return;
    }
    var from = this.view, t0 = performance.now(), T = 450;
    function step(now) {
      var t = Math.min(1, (now - t0) / T), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      var lk = Math.log(from.k) + (Math.log(target.k) - Math.log(from.k)) * e;
      self.view = { cx: from.cx + (target.cx - from.cx) * e, cy: from.cy + (target.cy - from.cy) * e, k: Math.exp(lk) };
      self.draw();
      if (self.opts.onView) self.opts.onView(self.view, self);
      if (t < 1) self._anim = requestAnimationFrame(step); else self._anim = null;
    }
    this._anim = requestAnimationFrame(step);
  };

  /* Follow another viewer: same centre and scale (in pixels per mm). */
  Viewer.prototype.follow = function (v) {
    if (this._anim) cancelAnimationFrame(this._anim);
    this.view = this.clamp(v); this.draw();
  };

  Viewer.prototype._bind = function () {
    var self = this, c = this.canvas, pointers = new Map(), last = null, pinch = null;
    c.addEventListener('wheel', function (e) {
      if (!(e.ctrlKey || e.metaKey || self.host.classList.contains('engaged'))) {
        self._hint();
        return;
      }
      e.preventDefault();
      var r = c.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, v = self.view;
      var wx = v.cx + (mx - self.w / 2) / v.k, wy = v.cy - (my - self.h / 2) / v.k;
      var k = v.k * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0022));
      k = Math.max(self.minK, Math.min(self.maxK, k));
      self.setView({ cx: wx - (mx - self.w / 2) / k, cy: wy + (my - self.h / 2) / k, k: k });
    }, { passive: false });
    c.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch' && pointers.size === 0) { pointers.set(e.pointerId, e); return; }
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, e);
      self.host.classList.add('engaged');
      last = { x: e.clientX, y: e.clientY };
      if (pointers.size === 2) {
        var p = Array.from(pointers.values());
        pinch = { d: Math.hypot(p[0].clientX - p[1].clientX, p[0].clientY - p[1].clientY), view: self.view,
          mx: (p[0].clientX + p[1].clientX) / 2, my: (p[0].clientY + p[1].clientY) / 2 };
      }
    });
    c.addEventListener('pointermove', function (e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, e);
      var r = c.getBoundingClientRect(), v = self.view;
      if (pointers.size === 2 && pinch) {
        var p = Array.from(pointers.values()), d = Math.hypot(p[0].clientX - p[1].clientX, p[0].clientY - p[1].clientY);
        var k = Math.max(self.minK, Math.min(self.maxK, pinch.view.k * d / pinch.d));
        var mx = pinch.mx - r.left, my = pinch.my - r.top, pv = pinch.view;
        var wx = pv.cx + (mx - self.w / 2) / pv.k, wy = pv.cy - (my - self.h / 2) / pv.k;
        var nx = (p[0].clientX + p[1].clientX) / 2 - r.left, ny = (p[0].clientY + p[1].clientY) / 2 - r.top;
        self.setView({ cx: wx - (nx - self.w / 2) / k, cy: wy + (ny - self.h / 2) / k, k: k });
        if (e.cancelable) e.preventDefault();
        return;
      }
      if (e.pointerType === 'touch' || !last) return;
      var dx = e.clientX - last.x, dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      self.setView({ cx: v.cx - dx / v.k, cy: v.cy + dy / v.k, k: v.k });
    });
    function up(e) {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (pointers.size === 0) last = null;
    }
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('dblclick', function () {
      var g = self.geometry;
      self.fitRect([0, 0, g.width, g.height], true);
      if (self.opts.onView) setTimeout(function () { self.opts.onView(self.view, self); }, 470);
    });
    document.addEventListener('pointerdown', function (e) { if (!self.host.contains(e.target)) self.host.classList.remove('engaged'); });
  };

  Viewer.prototype._hint = function () {
    var h = this.host.querySelector('.mesh-hint');
    if (!h) return;
    h.classList.add('show');
    clearTimeout(this._hintTimer);
    this._hintTimer = setTimeout(function () { h.classList.remove('show'); }, 1400);
  };

  Viewer.prototype.showAdaptive = function (stream) {
    this.stream = stream; this.comsol = null; this.version = -1;
    if (!this.cellData || this.cellData.byteLength < stream.maxCells() * 16) this.cellData = new ArrayBuffer(stream.maxCells() * 16 + 16);
    this.draw();
  };

  Viewer.prototype.showComsol = function (data) {
    var gl = this.gl;
    this.comsol = data; this.stream = null; this.version = -1;
    this.bufPos = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bufPos); gl.bufferData(gl.ARRAY_BUFFER, data.pos, gl.STATIC_DRAW);
    this.bufSize = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bufSize); gl.bufferData(gl.ARRAY_BUFFER, data.size, gl.STATIC_DRAW);
    this.bufUvw = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bufUvw); gl.bufferData(gl.ARRAY_BUFFER, data.uvw, gl.STATIC_DRAW);
    this.bufDamage = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bufDamage); gl.bufferData(gl.ARRAY_BUFFER, data.damage, gl.DYNAMIC_DRAW);
    this.draw();
  };

  Viewer.prototype.draw = function () {
    var self = this;
    if (this._frame) return;
    this._frame = requestAnimationFrame(function () { self._frame = null; self._render(); });
  };

  Viewer.prototype._render = function () {
    var gl = this.gl, v = this.view, g = this.geometry, W = this.canvas.width, H = this.canvas.height;
    gl.viewport(0, 0, W, H);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    var view = [v.cx, v.cy, 2 * v.k / this.w, 2 * v.k / this.h], px = v.k * this.dpr;
    var strength = this.lines ? 0.75 + 0.1 * Math.min(1, Math.max(0, (v.k - 10) / 30)) : 0;
    var contour = this.contours ? Math.min(1, Math.max(0, (v.k - 9) / 9)) : 0;
    var p, inst = this.inst;
    if (this.stream) {
      p = this.cellProg;
      gl.useProgram(p.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.cells);
      if (this.version !== this.stream.version) {
        this.cellCount = this.stream.pack(this.cellData);
        gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(this.cellData, 0, this.cellCount * 16), gl.DYNAMIC_DRAW);
        this.version = this.stream.version;
      }
      gl.enableVertexAttribArray(p.a.a_cell);
      gl.vertexAttribPointer(p.a.a_cell, 3, gl.FLOAT, false, 16, 0);
      inst.vertexAttribDivisorANGLE(p.a.a_cell, 1);
      gl.enableVertexAttribArray(p.a.a_c);
      gl.vertexAttribPointer(p.a.a_c, 4, gl.UNSIGNED_BYTE, true, 16, 12);
      inst.vertexAttribDivisorANGLE(p.a.a_c, 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.enableVertexAttribArray(p.a.a_corner);
      gl.vertexAttribPointer(p.a.a_corner, 2, gl.FLOAT, false, 0, 0);
      inst.vertexAttribDivisorANGLE(p.a.a_corner, 0);
      this._uniforms(p, view, px, contour, strength);
      inst.drawArraysInstancedANGLE(gl.TRIANGLES, 0, 6, this.cellCount);
      inst.vertexAttribDivisorANGLE(p.a.a_cell, 0);
      inst.vertexAttribDivisorANGLE(p.a.a_c, 0);
      gl.disableVertexAttribArray(p.a.a_cell);
      gl.disableVertexAttribArray(p.a.a_c);
      gl.disableVertexAttribArray(p.a.a_corner);
    } else if (this.comsol) {
      p = this.elemProg;
      gl.useProgram(p.program);
      if (this.version !== this.comsol.version) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.bufDamage);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.comsol.damage);
        this.version = this.comsol.version;
      }
      var attr = [[this.bufPos, p.a.a_pos, 2, gl.FLOAT, false], [this.bufSize, p.a.a_h, 1, gl.FLOAT, false],
        [this.bufUvw, p.a.a_uvw, 4, gl.UNSIGNED_BYTE, true], [this.bufDamage, p.a.a_d, 1, gl.UNSIGNED_BYTE, true]];
      attr.forEach(function (a) {
        gl.bindBuffer(gl.ARRAY_BUFFER, a[0]);
        gl.enableVertexAttribArray(a[1]);
        gl.vertexAttribPointer(a[1], a[2], a[3], a[4], 0, 0);
      });
      this._uniforms(p, view, px, contour, strength);
      gl.drawArrays(gl.TRIANGLES, 0, this.comsol.count);
      attr.forEach(function (a) { gl.disableVertexAttribArray(a[1]); });
    }
    // the plate over the mesh: holes and notch grey, outside white, edges dark grey
    p = this.geomProg;
    gl.useProgram(p.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.screen);
    gl.enableVertexAttribArray(p.a.a_xy);
    gl.vertexAttribPointer(p.a.a_xy, 2, gl.FLOAT, false, 0, 0);
    gl.uniform4fv(p.u.u_view, view);
    gl.uniform2f(p.u.u_canvas, W, H);
    gl.uniform1f(p.u.u_px, px);
    var holes = [];
    g.holes.forEach(function (h, i) { holes.push(h[0], i === 0 && this.holeY != null ? this.holeY : h[1], h[2], 0); }, this);
    gl.uniform4fv(p.u.u_holes, holes);
    gl.uniform4fv(p.u.u_notch, g.notch);
    gl.uniform2f(p.u.u_plate, g.width, g.height);
    gl.uniform3fv(p.u.u_void, VOID);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disableVertexAttribArray(p.a.a_xy);
    gl.disable(gl.BLEND);
  };

  Viewer.prototype._uniforms = function (p, view, px, contour, strength) {
    var gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    gl.uniform1i(p.u.u_lut, 0);
    gl.uniform4fv(p.u.u_view, view);
    gl.uniform1f(p.u.u_px, px);
    gl.uniform1f(p.u.u_contour, contour);
    gl.uniform1f(p.u.u_strength, strength);
  };

  function plainBytes(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + ': ' + r.status);
      return r.arrayBuffer();
    });
  }
  /* the gzipped copy (less than half the size) where the browser can unpack it, the plain file otherwise */
  function fetchBytes(url) {
    if (!window.DecompressionStream || !window.Response) return plainBytes(url);
    return fetch(url + '.gz').then(function (r) {
      if (!r.ok || !r.body) throw new Error('no gz');
      return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    }).catch(function () { return plainBytes(url); });
  }

  window.Mesh = {
    supported: supported,
    AdaptiveStream: AdaptiveStream,
    ComsolData: ComsolData,
    streams: streams,
    Viewer: Viewer,
    fetchBytes: fetchBytes,
    PHASE: PHASE
  };
})();
