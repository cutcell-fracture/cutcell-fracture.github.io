/* The cut cell in motion (overview, "What is a cut cell?"). A flower-shaped body lies on a fixed grid of squares and
   follows the pointer. For every place it reaches, the steps of the method are computed again, here in the browser,
   by the rules of our group's 2021 paper (Pande, Papadopoulos and Babuška) as the first-stage code of this work
   applies them:

   1  The level set of the body is evaluated at the nodes. A node is interior where the value is not negative.
   2  Where an edge of the grid joins an interior and an exterior node, the boundary crosses it once; the crossing is
      found on the level set itself (bisection).
   3  A cell is full, empty or cut by the signs at its four corners alone. A cut cell is a Neumann cell, a Dirichlet
      cell or, where the two parts of the boundary meet inside it, a mixed cell.
   4  Neumann and mixed cells: the square is clipped by the chord between its two crossings (in a mixed cell the point
      where the two parts meet stays a vertex), the polygon that is left is divided into triangles, and each triangle
      carries three points, the midpoints of its sides. The shape functions stay those of the square. The triangles
      are those of the paper, the Delaunay triangulation of the polygon's corners; the first-stage code fans them
      out from one corner instead. The matrix is the same either way: the three midpoints integrate a polynomial of
      the second degree exactly, and the product of two gradients of the square's shape functions is one.
   5  Dirichlet cells are integrated over the whole square. In Dirichlet and mixed cells an exterior node is projected
      onto the boundary: along the diagonal when it is the only exterior node, along the edge to its interior
      neighbour when there are two, and both ways when there are three. Of several projections of one node the
      nearest counts (ties: the cell with the lower number). The equation of the node becomes the interpolation of
      the prescribed value at that point. A projection that lands on the Neumann part is dropped.

   The element matrix shown is that of Poisson's equation, K_ij = ∫ ∇N_i · ∇N_j dA, which in the plane has no unit.

   figure.ccd carries data-grid (cells across and up), data-flower (mean radius in cells, depth of the petals, number
   of petals), data-at (first centre, in cells from the lower left node) and data-focus (the two directions, in
   degrees, in which the cells of the two cards are looked for). The figure tells its state by the class is-used
   after the first move of the pointer. figure.demo gives the state to the checks: at(x, y) moves the body there and
   returns what was computed. */
(function () {
  'use strict';
  var S = 40, M = 10;                 // units of the picture per cell, and the margin around the grid
  var ZS = 120, ZM = 20;              // the same for an enlarged cell
  var EPS = 1e-9;

  function n1(v) { return v.toFixed(1); }
  function minus(v, d) {              // a number with a true minus sign, and no "−0.00"
    var s = Math.abs(v).toFixed(d);
    return (v < 0 && +s !== 0 ? '−' : '') + s;
  }
  function cross3(a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }
  function dist(a, b) { return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1])); }

  /* a polygon without repeated or collinear vertices */
  function clean(points) {
    var out = [], i, k;
    points.forEach(function (p) {
      for (k = 0; k < out.length; k++) if (dist(p, out[k]) <= EPS) return;
      out.push(p);
    });
    var changed = true;
    while (changed && out.length >= 3) {
      changed = false;
      for (i = 0; i < out.length; i++) {
        var a = out[(i + out.length - 1) % out.length], b = out[i], c = out[(i + 1) % out.length];
        var ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
        if (Math.abs(ux * vy - uy * vx) <= EPS * (Math.sqrt(ux * ux + uy * uy) + Math.sqrt(vx * vx + vy * vy)) &&
            ux * vx + uy * vy >= -EPS * EPS) { out.splice(i, 1); changed = true; break; }
      }
    }
    return out.length < 3 ? [] : out;
  }
  /* the part of a polygon where nx x + ny y >= off, its vertices in the same sense */
  function clip(poly, nx, ny, off) {
    var out = [];
    for (var e = 0; e < poly.length; e++) {
      var p = poly[e], q = poly[(e + 1) % poly.length];
      var dp = nx * p[0] + ny * p[1] - off, dq = nx * q[0] + ny * q[1] - off;
      if (Math.abs(dp) <= 1e-12) dp = 0;
      if (Math.abs(dq) <= 1e-12) dq = 0;
      if (dp >= 0) out.push(p);
      if (dp * dq < 0) { var f = dp / (dp - dq); out.push([p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])]); }
    }
    return clean(out);
  }
  /* points put between the two vertices of the polygon that lie on the chord (first, last: its two ends) */
  function between(poly, nx, ny, off, first, last, points) {
    var out = [];
    poly.forEach(function (p, i) {
      var q = poly[(i + 1) % poly.length];
      out.push(p);
      if (Math.abs(nx * p[0] + ny * p[1] - off) <= 4e-9 && Math.abs(nx * q[0] + ny * q[1] - off) <= 4e-9) {
        var mid = points.slice();
        if (dist(p, last) < dist(p, first)) mid.reverse();
        mid.forEach(function (m) { out.push(m); });
      }
    });
    return out;
  }
  /* the three angles of a triangle */
  function angles(a, b, c) {
    function at(p, q, r) { return Math.atan2(Math.abs(cross3(p, q, r)), (q[0] - p[0]) * (r[0] - p[0]) + (q[1] - p[1]) * (r[1] - p[1])); }
    return [at(a, b, c), at(b, c, a), at(c, a, b)];
  }
  /* triangles of a simple polygon given counter-clockwise. A convex polygon is divided as the 2021 paper divides it,
     by the Delaunay triangulation of its corners: of all its divisions the one whose angles, listed from the
     smallest upwards, are the largest (a polygon cut from a cell has six corners at most, so every division is
     tried; corners on one circle: the first division found). A polygon that is not convex, which only a mixed cell
     can give, has its ears cut off. inner: the sides that two triangles share. null when the polygon cannot be
     divided. */
  function triangles(poly) {
    var n = poly.length, i, tris = [], inner = [], lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    poly.forEach(function (p) { for (var k = 0; k < 2; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } });
    var scale = Math.max(hi[0] - lo[0], hi[1] - lo[1]), tol = 64 * 2.220446049250313e-16 * scale * scale, convex = true;
    for (i = 0; i < n; i++) if (cross3(poly[(i + n - 1) % n], poly[i], poly[(i + 1) % n]) < -tol) convex = false;
    if (convex) {
      var pick = null, best = null;
      (function parts(lo, hi) {                         // every division of the corners lo .. hi, as triples of numbers
        if (hi - lo < 2) return [[]];
        var out = [], k;
        for (k = lo + 1; k < hi; k++) {
          parts(lo, k).forEach(function (l) { parts(k, hi).forEach(function (r) { out.push(l.concat([[lo, k, hi]], r)); }); });
        }
        return out;
      })(0, n - 1).forEach(function (div) {
        var key = [], m, better = best === null;
        div.forEach(function (T) { key = key.concat(angles(poly[T[0]], poly[T[1]], poly[T[2]])); });
        key.sort(function (p, q) { return p - q; });
        for (m = 0; !better && m < key.length; m++) {
          if (key[m] > best[m] + 1e-9) better = true; else if (key[m] < best[m] - 1e-9) break;
        }
        if (better) { best = key; pick = div; }
      });
      pick.forEach(function (T) {
        tris.push([poly[T[0]], poly[T[1]], poly[T[2]]]);
        [[T[0], T[1]], [T[1], T[2]], [T[0], T[2]]].forEach(function (e) {
          if (e[1] - e[0] > 1 && e[1] - e[0] < n - 1) inner.push([poly[e[0]], poly[e[1]]]);
        });
      });
      inner = inner.filter(function (e, k) {             // each shared side once
        for (var m = 0; m < k; m++) if (inner[m][0] === e[0] && inner[m][1] === e[1]) return false;
        return true;
      });
    } else {
      var left = poly.map(function (_, k) { return k; });
      while (left.length > 3) {
        var cut = false;
        for (i = 0; i < left.length && !cut; i++) {
          var first = left[(i + left.length - 1) % left.length], middle = left[i], last = left[(i + 1) % left.length];
          var a = poly[first], b = poly[middle], c = poly[last];
          if (cross3(a, b, c) <= tol) continue;
          var holds = false;
          for (var k = 0; k < left.length; k++) {
            var j = left[k];
            if (j === first || j === middle || j === last) continue;
            if (Math.min(cross3(a, b, poly[j]), cross3(b, c, poly[j]), cross3(c, a, poly[j])) >= -tol) { holds = true; break; }
          }
          if (holds) continue;
          tris.push([a, b, c]); inner.push([a, c]); left.splice(i, 1); cut = true;
        }
        if (!cut) return null;
      }
      tris.push([poly[left[0]], poly[left[1]], poly[left[2]]]);
    }
    for (i = 0; i < tris.length; i++) if (cross3(tris[i][0], tris[i][1], tris[i][2]) <= 0) return null;
    return { tris: tris, inner: inner };
  }

  function demo(fig) {
    var grid = fig.dataset.grid.split(' ').map(Number), NX = grid[0], NY = grid[1], W = NX + 1;
    var fl = fig.dataset.flower.split(' ').map(Number), R = fl[0], AMP = fl[1], PET = fl[2];
    var look = fig.dataset.focus.split(' ').map(function (d) { return d * Math.PI / 180; });
    var first = fig.dataset.at.split(' ').map(Number);
    var main = fig.querySelector('.ccd-main'), zoomN = fig.querySelector('.ccd-n .ccd-zoom'), zoomD = fig.querySelector('.ccd-d .ccd-zoom');
    var REACH = R * (1 + AMP) + 0.3;                    // the centre keeps this distance from the rim of the grid
    var FULL = [4, -1, -2, -1, -1, 4, -1, -2, -2, -1, 4, -1, -1, -2, -1, 4].map(function (v) { return v / 6; });

    function radius(th) { return R * (1 + AMP * Math.sin(PET * th)); }      // one petal points straight up

    // ------------------------------------------------------------------------------------------------ the method
    function compute(cx, cy) {
      var val = new Float64Array(W * (NY + 1)), i, j, k, odd = [];
      function lev(x, y) { var dx = x - cx, dy = y - cy; return radius(Math.atan2(dy, dx)) - Math.sqrt(dx * dx + dy * dy); }
      function part(p) { return p[1] > cy ? 'N' : 'D'; }                  // upper half Neumann, lower half Dirichlet
      /* the boundary between a point outside (value v0 < 0) and a point inside, as the fraction of the way */
      function root(p, q, v0) {
        var a = 0, b = 1;
        for (var n = 0; n < 50; n++) {
          var m = (a + b) / 2;
          if ((lev(p[0] + m * (q[0] - p[0]), p[1] + m * (q[1] - p[1])) < 0) === (v0 < 0)) a = m; else b = m;
        }
        return (a + b) / 2;
      }
      for (j = 0; j <= NY; j++) for (i = 0; i <= NX; i++) { var v = lev(i, j); val[j * W + i] = Math.abs(v) < EPS ? EPS : v; }

      function crossing(i0, j0, i1, j1) {
        var v0 = val[j0 * W + i0], v1 = val[j1 * W + i1];
        if ((v0 < 0) === (v1 < 0)) return null;
        var t = root([i0, j0], [i1, j1], v0), p = [i0 + t * (i1 - i0), j0 + t * (j1 - j0)];
        p.push(part(p));
        return p;
      }
      var hx = [], vy = [];
      for (j = 0; j <= NY; j++) for (i = 0; i < NX; i++) hx[j * NX + i] = crossing(i, j, i + 1, j);
      for (j = 0; j < NY; j++) for (i = 0; i <= NX; i++) vy[j * W + i] = crossing(i, j, i, j + 1);

      var joins = [[cx + radius(0), cy], [cx - radius(Math.PI), cy]];     // where the two parts of the boundary meet
      var cells = [];
      for (j = 0; j < NY; j++) for (i = 0; i < NX; i++) {
        var ids = [j * W + i, j * W + i + 1, (j + 1) * W + i + 1, (j + 1) * W + i];
        var c = { i: i, j: j, id: j * NX + i, ids: ids, v: ids.map(function (q) { return val[q]; }),
          corners: [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]] };
        var neg = c.v.filter(function (q) { return q < 0; }).length;
        c.kind = neg === 0 ? 'full' : neg === 4 ? 'empty' : 'cut';
        cells.push(c);
        if (c.kind !== 'cut') continue;
        var pts = [hx[j * NX + i], vy[j * W + i + 1], hx[(j + 1) * NX + i], vy[j * W + i]].filter(Boolean);
        if (pts.length !== 2) { c.kind = 'open'; odd.push('arcs ' + c.id); continue; }          // not one simple arc: the grid is too coarse here
        var A = pts[0], B = pts[1], len = dist(A, B), nx = -(B[1] - A[1]) / len, ny = (B[0] - A[0]) / len, off = nx * A[0] + ny * A[1];
        for (k = 0; k < 4; k++) {                                            // the normal points into the body
          var side = nx * c.corners[k][0] + ny * c.corners[k][1] - off;
          if (Math.abs(side) > EPS) { if ((side < 0) !== (c.v[k] < 0)) { nx = -nx; ny = -ny; off = -off; } break; }
        }
        c.A = A; c.B = B; c.n = [nx, ny, off];
        var poly = clip(c.corners, nx, ny, off);
        if (poly.length < 3) { c.kind = 'empty'; continue; }
        c.kind = A[2] === B[2] ? A[2] : 'M';
        if (c.kind === 'M') {
          var join = null;
          joins.forEach(function (q) { if (q[0] >= i && q[0] <= i + 1 && q[1] >= j && q[1] <= j + 1) join = q; });
          if (join) {
            var s = ((join[0] - A[0]) * (B[0] - A[0]) + (join[1] - A[1]) * (B[1] - A[1])) / (len * len);
            if (s > 0 && s < 1) { c.join = join; poly = clean(between(poly, nx, ny, off, A, B, [join])); } else odd.push('join beside the chord ' + c.id);
          } else odd.push('no join in the cell ' + c.id);
        }
        c.poly = poly;
        if (c.kind !== 'D') {
          var cut = triangles(poly);
          if (!cut) { c.kind = 'open'; odd.push('triangles ' + c.id); continue; }
          c.tris = cut.tris; c.inner = cut.inner; c.area = 0;
          c.K = new Array(16).fill(0);
          cut.tris.forEach(function (T) {
            var area = cross3(T[0], T[1], T[2]) / 2;
            c.area += area;
            for (var q = 0; q < 3; q++) {
              var a = T[q], b = T[(q + 1) % 3], G = grad(c, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
              for (var m = 0; m < 4; m++) for (var n = 0; n < 4; n++) c.K[4 * m + n] += area / 3 * (G[m][0] * G[n][0] + G[m][1] * G[n][1]);
            }
          });
        }
      }

      // exterior nodes onto the Dirichlet part of the boundary
      var cons = {}, list = [];
      cells.forEach(function (c) {
        if (c.kind !== 'D' && c.kind !== 'M') return;
        var ext = [], inn = [];
        for (var k = 0; k < 4; k++) (c.v[k] < 0 ? ext : inn).push(k);
        ext.forEach(function (k) {
          var target;
          if (ext.length === 1) target = (k + 2) % 4;
          else if (ext.length === 2) {
            var near = inn.filter(function (m) { return (m - k + 4) % 4 !== 2; });
            if (near.length !== 1) { odd.push('opposite exterior corners ' + c.id); return; }
            target = near[0];
          } else target = inn[0];
          var p = c.corners[k], q = c.corners[target], t = root(p, q, c.v[k]);
          var x = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
          if (part(x) === 'N') return;
          var w = shape(c, x[0], x[1]);
          if (w[k] <= 1e-12) { odd.push('projection on a node ' + c.id); return; }
          var one = { node: c.ids[k], cell: c, local: k, target: target, x: x, w: w, d: dist(p, x) };
          var old = cons[one.node];
          if (!old || one.d < old.d - 1e-12) cons[one.node] = one;
        });
      });
      Object.keys(cons).forEach(function (q) { list.push(cons[q]); });

      var active = new Uint8Array(W * (NY + 1));
      cells.forEach(function (c) { if (c.kind !== 'empty') c.ids.forEach(function (q) { active[q] = 1; }); });

      // the two cells of the cards: a Neumann cell and a projection near the two directions looked at. Among those
      // nearby, a cell that shows its case clearly comes first: more than a sliver of it inside the body, the
      // projection point well away from both ends of its ray. (Which cell is enlarged is a matter of the picture only.)
      var pn = [cx + radius(look[0]) * Math.cos(look[0]), cy + radius(look[0]) * Math.sin(look[0])];
      var pd = [cx + radius(look[1]) * Math.cos(look[1]), cy + radius(look[1]) * Math.sin(look[1])];
      var fn = null, fd = null, best = Infinity;
      cells.forEach(function (c) {
        if (c.kind !== 'N') return;
        var d = dist([(c.A[0] + c.B[0]) / 2, (c.A[1] + c.B[1]) / 2], pn) + (c.tris.length === 1 ? 0.8 : 0) + Math.abs(c.area - 0.65);
        if (d < best) { best = d; fn = c; }
      });
      best = Infinity;
      list.forEach(function (q) {
        if (q.cell.kind !== 'D') return;
        var d = dist(q.x, pd) + 1.6 * Math.abs(q.d / (q.target === (q.local + 2) % 4 ? Math.SQRT2 : 1) - 0.5);
        if (d < best) { best = d; fd = q; }
      });
      return { cx: cx, cy: cy, val: val, cells: cells, cons: cons, list: list, joins: joins, active: active, fn: fn, fd: fd, odd: odd };
    }
    function shape(c, x, y) { var a = x - c.i, b = y - c.j; return [(1 - a) * (1 - b), a * (1 - b), a * b, (1 - a) * b]; }
    function grad(c, x, y) { var a = x - c.i, b = y - c.j; return [[b - 1, a - 1], [1 - b, -a], [b, a], [-b, 1 - a]]; }

    // ------------------------------------------------------------------------------------------------ the picture
    function X(x) { return n1(M + x * S); }
    function Y(y) { return n1(M + (NY - y) * S); }
    function P(p) { return X(p[0]) + ' ' + Y(p[1]); }
    function line(list) { return list.map(function (p, k) { return (k ? 'L' : 'M') + P(p); }).join(''); }
    var GAUSS = [0.5 - 0.5 / Math.sqrt(3), 0.5 + 0.5 / Math.sqrt(3)];       // the 2 × 2 points of a square, in the cell
    function pkey(p) { return Math.round(p[0] * 1e5) + ' ' + Math.round(p[1] * 1e5); }
    /* Every side of a list of triangles, once: two triangles share a side inside a cell, two cells share one on an
       edge of the grid. side(a, b) is called for each, and point(m) for its midpoint, which is an integration point
       of the triangles. seen remembers the sides from one call to the next. */
    function sidesOf(tris, seen, side, point) {
      tris.forEach(function (T) {
        for (var q = 0; q < 3; q++) {
          var a = T[q], b = T[(q + 1) % 3], ka = pkey(a), kb = pkey(b), id = ka < kb ? ka + '|' + kb : kb + '|' + ka;
          if (seen[id]) continue;
          seen[id] = 1;
          side(a, b);
          point([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        }
      });
    }
    function xmark(x, y, r) {                    // a small cross, the sign of an integration point
      return 'M' + n1(x - r) + ' ' + n1(y - r) + 'l' + n1(2 * r) + ' ' + n1(2 * r) + 'M' + n1(x - r) + ' ' + n1(y + r) + 'l' + n1(2 * r) + ' ' + n1(-2 * r);
    }
    /* the boundary from the angle a to the angle b */
    function arc(st, a, b, n) {
      var out = [];
      for (var k = 0; k <= n; k++) { var th = a + (b - a) * k / n; out.push([st.cx + radius(th) * Math.cos(th), st.cy + radius(th) * Math.sin(th)]); }
      return out;
    }

    main.innerHTML = '<g class="ccd-cells"></g><path class="ccd-grid" d="' + (function () {
      var d = '', k;
      for (k = 0; k <= NX; k++) d += 'M' + X(k) + ' ' + Y(0) + 'V' + Y(NY);
      for (k = 0; k <= NY; k++) d += 'M' + X(0) + ' ' + Y(k) + 'H' + X(NX);
      return d;
    })() + '"/><g class="ccd-over"></g>';
    var gCells = main.querySelector('.ccd-cells'), gOver = main.querySelector('.ccd-over');

    function tag(c, st, letter, cls) {
      var px = c.i + (c.i + 0.5 > st.cx ? 1 : 0), py = c.j + (c.j + 0.5 > st.cy ? 1 : 0);
      var x = M + px * S + (c.i + 0.5 > st.cx ? 9 : -9), y = M + (NY - py) * S + (c.j + 0.5 > st.cy ? -9 : 9);
      return '<rect class="ccd-frame" x="' + X(c.i) + '" y="' + Y(c.j + 1) + '" width="' + S + '" height="' + S + '"/>' +
        '<circle class="ccd-tag ' + cls + '" cx="' + n1(x) + '" cy="' + n1(y) + '" r="8.5"/>' +
        '<text class="ccd-tagt" x="' + n1(x) + '" y="' + n1(y + 3.6) + '">' + letter + '</text>';
    }
    function head(p, x, size, back) {            // an arrowhead on the way from p to x, its tip `back` before x
      var d = dist(p, x); if (d < 1e-9) return '';
      var ux = (x[0] - p[0]) / d, uy = (x[1] - p[1]) / d, tx = x[0] - ux * back, ty = x[1] - uy * back;
      var bx = tx - ux * size, by = ty - uy * size, w = size * 0.42;
      return [[tx, ty], [bx - uy * w, by + ux * w], [bx + uy * w, by - ux * w]];
    }

    function draw(st) {
      var a = '', b = '', tri = '', quad = '', seen = {}, i, j;
      st.cells.forEach(function (c) {
        if (c.kind === 'full' || c.kind === 'D') {              // integrated over the whole square, 2 × 2 points
          a += '<rect class="' + (c.kind === 'D' ? 'ccd-cd' : 'ccd-full') + '" x="' + X(c.i) + '" y="' + Y(c.j + 1) + '" width="' + S + '" height="' + S + '"/>';
          if (c.kind === 'D') {       // the points are marked in cut cells only: a full cell is an ordinary square element
            a += '<polygon class="ccd-in" points="' + body(c, st, 6).map(P).join(' ') + '"/>';
            GAUSS.forEach(function (u) { GAUSS.forEach(function (v) { quad += xmark(M + (c.i + u) * S, M + (NY - c.j - v) * S, 1.9); }); });
          }
        } else if (c.kind === 'N' || c.kind === 'M') {         // every triangle with all its sides and its three points
          a += '<polygon class="ccd-cn" points="' + c.poly.map(P).join(' ') + '"/>';
          sidesOf(c.tris, seen, function (p, q) { tri += 'M' + P(p) + 'L' + P(q); },
            function (m) { quad += xmark(M + m[0] * S, M + (NY - m[1]) * S, 1.9); });
        }
      });
      gCells.innerHTML = a;
      if (tri) b += '<path class="ccd-tri" d="' + tri + '"/>';
      if (quad) b += '<path class="ccd-qx" d="' + quad + '"/>';
      b += '<path class="ccd-bn" d="' + line(arc(st, 0, Math.PI, 90)) + '"/><path class="ccd-bd" d="' + line(arc(st, Math.PI, 2 * Math.PI, 90)) + '"/>';
      st.joins.forEach(function (q) { b += '<path class="ccd-join" d="M' + X(q[0] - 0.17) + ' ' + Y(q[1]) + 'H' + X(q[0] + 0.17) + '"/>'; });
      st.list.forEach(function (q) {
        var p = [(q.node % W), Math.floor(q.node / W)];
        b += '<path class="ccd-ray" d="M' + P(p) + 'L' + P(q.x) + '"/>';
        if (q.d * S > 13) { var h = head(p, q.x, 7 / S, 3.4 / S); b += '<polygon class="ccd-head" points="' + h.map(P).join(' ') + '"/>'; }
        b += '<circle class="ccd-px" cx="' + X(q.x[0]) + '" cy="' + Y(q.x[1]) + '" r="2.9"/>';
      });
      for (j = 0; j <= NY; j++) for (i = 0; i <= NX; i++) {
        var id = j * W + i, cls = !st.active[id] ? 'ccd-no' : st.val[id] >= 0 ? 'ccd-ni' : st.cons[id] ? 'ccd-nc' : 'ccd-ne';
        b += '<circle class="' + cls + '" cx="' + X(i) + '" cy="' + Y(j) + '" r="' + (cls === 'ccd-no' ? 2.1 : 3.1) + '"/>';
      }
      if (st.fn) b += tag(st.fn, st, 'N', 'ccd-tn');
      if (st.fd) b += tag(st.fd.cell, st, 'D', 'ccd-td');
      gOver.innerHTML = b;
      cardN(st); cardD(st);
    }

    // ---------------------------------------------------------------------------------------------- the two cards
    function zx(c, p) { return n1(ZM + (p[0] - c.i) * ZS) + ' ' + n1(ZM + (1 - (p[1] - c.j)) * ZS); }
    function zline(c, list) { return list.map(function (p, k) { return (k ? 'L' : 'M') + zx(c, p); }).join(''); }
    /* the boundary inside a cut cell, from one crossing to the other */
    function inside(c, st, n) {
      var a = Math.atan2(c.A[1] - st.cy, c.A[0] - st.cx), b = Math.atan2(c.B[1] - st.cy, c.B[0] - st.cx);
      if (b - a > Math.PI) b -= 2 * Math.PI; else if (a - b > Math.PI) b += 2 * Math.PI;
      var out = arc(st, a, b, n);
      out[0] = c.A; out[n] = c.B;
      return out;
    }
    /* the part of a cut cell that lies inside the body, its curved side followed in n steps */
    function body(c, st, n) { return between(c.poly, c.n[0], c.n[1], c.n[2], c.A, c.B, inside(c, st, n).slice(1, n)); }
    function corners(c, st, strong) {
      var out = '', at = [[-11, 15], [11, 15], [11, -8], [-11, -8]];
      for (var k = 0; k < 4; k++) {
        var x = ZM + (k === 1 || k === 2 ? ZS : 0), y = ZM + (k >= 2 ? 0 : ZS), ext = c.v[k] < 0;
        out += '<circle class="' + (!ext ? 'ccd-ni' : st.cons[c.ids[k]] ? 'ccd-nc' : 'ccd-ne') + (k === strong ? ' is-on' : '') +
          '" cx="' + x + '" cy="' + y + '" r="4.6"/><text class="ccd-num" x="' + (x + at[k][0]) + '" y="' + (y + at[k][1]) + '">' + (k + 1) + '</text>';
      }
      return out;
    }
    var outN = { tri: fig.querySelector('[data-v="tri"]'), frac: fig.querySelector('[data-v="frac"]'),
      k: Array.prototype.slice.call(fig.querySelectorAll('.ccd-n .ccd-k td')) };
    var outD = { node: Array.prototype.slice.call(fig.querySelectorAll('[data-v="node"]')),
      w: Array.prototype.slice.call(fig.querySelectorAll('[data-v="w"]')) };
    var frame = '<rect class="ccd-sq" x="' + ZM + '" y="' + ZM + '" width="' + ZS + '" height="' + ZS + '"/>';

    function cardN(st) {
      var c = st.fn;
      fig.classList.toggle('is-non', !c);
      if (!c) { zoomN.innerHTML = frame; return; }
      var s = '<rect class="ccd-out" x="' + ZM + '" y="' + ZM + '" width="' + ZS + '" height="' + ZS + '"/>' +
        '<polygon class="ccd-cn" points="' + c.poly.map(function (p) { return zx(c, p); }).join(' ') + '"/>';
      var d = '', marks = '';
      sidesOf(c.tris, {}, function (p, q) { d += 'M' + zx(c, p) + 'L' + zx(c, q); },
        function (m) { var xy = zx(c, m).split(' '); marks += xmark(+xy[0], +xy[1], 3.1); });
      s += frame + '<path class="ccd-tri" d="' + d + '"/><path class="ccd-bn" d="' + zline(c, inside(c, st, 16)) + '"/>' +
        '<path class="ccd-qx" d="' + marks + '"/>';
      c.tris.forEach(function (T, k) {
        var twice = cross3(T[0], T[1], T[2]), round = dist(T[0], T[1]) + dist(T[1], T[2]) + dist(T[2], T[0]);
        if (twice / round * ZS < 11) return;                                // too thin for its name
        var g = zx(c, [(T[0][0] + T[1][0] + T[2][0]) / 3, (T[0][1] + T[1][1] + T[2][1]) / 3]).split(' ');
        s += '<text class="ccd-t" x="' + g[0] + '" y="' + n1(+g[1] + 4) + '">T<tspan class="ccd-sub" dy="3">' + (k + 1) + '</tspan></text>';
      });
      zoomN.innerHTML = s + corners(c, st, -1);
      outN.tri.textContent = c.tris.length + (c.tris.length === 1 ? ' triangle' : ' triangles');
      outN.frac.textContent = Math.round(100 * c.area) + ' %';
      outN.k.forEach(function (td, k) { td.textContent = minus(c.K[k], 2); });
    }
    function cardD(st) {
      var q = st.fd;
      fig.classList.toggle('is-nod', !q);
      if (!q) { zoomD.innerHTML = frame; return; }
      var c = q.cell;
      var s = '<rect class="ccd-cd" x="' + ZM + '" y="' + ZM + '" width="' + ZS + '" height="' + ZS + '"/>' +
        '<polygon class="ccd-in" points="' + body(c, st, 16).map(function (p) { return zx(c, p); }).join(' ') + '"/>' + frame;
      var marks = '';
      GAUSS.forEach(function (u) { GAUSS.forEach(function (v) { marks += xmark(ZM + u * ZS, ZM + v * ZS, 3.1); }); });
      s += '<path class="ccd-qx" d="' + marks + '"/>';
      s += '<path class="ccd-bd" d="' + zline(c, inside(c, st, 16)) + '"/>';
      c.ids.forEach(function (id, k) {                     // a projection along an edge belongs to the neighbour as well
        var o = st.cons[id];
        if (!o || o.x[0] < c.i - EPS || o.x[0] > c.i + 1 + EPS || o.x[1] < c.j - EPS || o.x[1] > c.j + 1 + EPS) return;
        var p = c.corners[k], on = o === q;
        s += '<path class="ccd-ray' + (on ? ' is-on' : '') + '" d="M' + zx(c, p) + 'L' + zx(c, o.x) + '"/>';
        if (o.d * ZS > 22) { var h = head(p, o.x, 10 / ZS, 4.5 / ZS); s += '<polygon class="ccd-head" points="' + h.map(function (m) { return zx(c, m); }).join(' ') + '"/>'; }
        var xy = zx(c, o.x).split(' ');
        s += '<circle class="ccd-px" cx="' + xy[0] + '" cy="' + xy[1] + '" r="4"/>';
      });
      zoomD.innerHTML = s + corners(c, st, q.local);
      outD.node.forEach(function (e) { e.textContent = q.local + 1; });
      outD.w.forEach(function (e, k) { e.textContent = minus(q.w[k], 2); });
    }

    // ------------------------------------------------------------------------------------------------ the pointer
    var want = first.slice(), now = first.slice(), raf = 0, state = null;
    function clamp(x, y) { return [Math.max(REACH, Math.min(NX - REACH, x)), Math.max(REACH, Math.min(NY - REACH, y))]; }
    function show(x, y) { now = clamp(x, y); state = compute(now[0], now[1]); draw(state); return state; }
    function step() {
      raf = 0;
      var dx = want[0] - now[0], dy = want[1] - now[1];
      if (Math.abs(dx) + Math.abs(dy) < 0.004) show(want[0], want[1]);
      else { show(now[0] + dx * 0.45, now[1] + dy * 0.45); raf = requestAnimationFrame(step); }
    }
    function toward(e) {
      var r = main.getBoundingClientRect(), box = main.viewBox.baseVal;
      want = clamp(((e.clientX - r.left) / r.width * box.width - M) / S, NY - ((e.clientY - r.top) / r.height * box.height - M) / S);
      fig.classList.add('is-used');
      if (!raf) raf = requestAnimationFrame(step);
    }
    main.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' || e.buttons) toward(e); });
    main.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' && main.setPointerCapture) main.setPointerCapture(e.pointerId);
      toward(e);
    });
    show(first[0], first[1]);
    fig.classList.add('is-live');

    /* for the checks: what the method gives with the body at (x, y), as plain numbers */
    function plain(st) {
      return { at: [st.cx, st.cy], odd: st.odd,
        cells: st.cells.map(function (c) {
          return { id: c.id, kind: c.kind, poly: c.poly || null, tris: c.tris || null, K: c.K || null, area: c.area == null ? null : c.area,
            A: c.A ? [c.A[0], c.A[1]] : null, B: c.B ? [c.B[0], c.B[1]] : null, join: c.join || null };
        }),
        cons: st.list.map(function (q) { return { node: q.node, cell: q.cell.id, local: q.local, x: q.x, w: q.w, d: q.d }; }),
        fn: st.fn ? st.fn.id : null, fd: st.fd ? [st.fd.node, st.fd.cell.id] : null };
    }
    fig.demo = { at: function (x, y) { want = clamp(x, y); return plain(show(x, y)); }, compute: compute, plain: plain,
      reach: REACH, grid: [NX, NY], full: FULL, centre: function () { return now.slice(); } };
    return fig.demo;
  }

  Array.prototype.forEach.call(document.querySelectorAll('figure.ccd'), demo);
})();
