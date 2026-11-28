/*
 * 2-D geometry for the dual simplex method, drawn as SVG.
 *
 *   primalSpec(problem, tableaux, opts) -> spec in (x1, x2) space   (problems with 2 variables)
 *   dualSpec(problem, tableaux)         -> spec in (y1, y2) space   (min problems with 2 inequality constraints)
 *   layout(spec, size)                  -> plot window and the data -> SVG coordinate maps
 *   svg(spec, size, L)                  -> SVG markup (L: optional layout from layout())
 *   sparkline(values, labels, opts)     -> small line chart with a label under each point (HTML)
 *   lineKeyOfRow(T, i), violatedKeys(problem, T) -> keys of the lines that link tableau rows to the figure
 *
 * A spec lists half-planes a.p <= b, the visited basic solutions, and optional level lines.
 * Colors come from CSS classes, so the figure follows the page theme.  Pass size = the width the
 * figure is shown at, so that one SVG unit is one CSS pixel and the text keeps its CSS size.
 */
(function (DS) {
  'use strict';
  const TB = DS.Tableau;
  let uid = 0;

  const EPS = 1e-9;

  function niceStep(span, target) {
    const raw = span / target;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / p;
    const m = f < 1.5 ? 1 : (f < 3 ? 2 : (f < 7 ? 5 : 10));
    return m * p;
  }

  function fmtTick(v) {
    if (Math.abs(v) < 1e-9) return '0';
    const s = Math.abs(v) >= 1000 ? v.toFixed(0) : String(Math.round(v * 1000) / 1000);
    return s.replace('-', '−');
  }

  /** Sutherland-Hodgman: keep the part of polygon poly with a.p <= b. */
  function clip(poly, a, b) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const P = poly[i];
      const Q = poly[(i + 1) % poly.length];
      const fp = a[0] * P[0] + a[1] * P[1] - b;
      const fq = a[0] * Q[0] + a[1] * Q[1] - b;
      const pin = fp <= EPS;
      const qin = fq <= EPS;
      if (pin) out.push(P);
      if (pin !== qin) {
        const t = fp / (fp - fq);
        out.push([P[0] + t * (Q[0] - P[0]), P[1] + t * (Q[1] - P[1])]);
      }
    }
    return out;
  }

  /** Segment of the line a.p = b inside the box, or null. */
  function lineInBox(a, b, box) {
    const [x0, x1, y0, y1] = box;
    const pts = [];
    if (Math.abs(a[1]) > EPS) {
      [x0, x1].forEach(x => {
        const y = (b - a[0] * x) / a[1];
        if (y >= y0 - 1e-7 && y <= y1 + 1e-7) pts.push([x, y]);
      });
    }
    if (Math.abs(a[0]) > EPS) {
      [y0, y1].forEach(y => {
        const x = (b - a[1] * y) / a[0];
        if (x >= x0 - 1e-7 && x <= x1 + 1e-7) pts.push([x, y]);
      });
    }
    if (pts.length < 2) return null;
    let best = null;
    let bestD = -1;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const d = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
        if (d > bestD) { bestD = d; best = [pts[i], pts[j]]; }
      }
    }
    return bestD > 1e-9 ? best : null;
  }

  function intersect(h1, h2) {
    const det = h1.a[0] * h2.a[1] - h1.a[1] * h2.a[0];
    if (Math.abs(det) < 1e-12) return null;
    return [(h1.b * h2.a[1] - h1.a[1] * h2.b) / det, (h1.a[0] * h2.b - h1.b * h2.a[0]) / det];
  }

  function satisfiesAll(p, hps) {
    return hps.every(h => h.a[0] * p[0] + h.a[1] * p[1] <= h.b + 1e-7);
  }

  // ------------------------------------------------------------------ specs
  function num(q) { return q.toNumber(); }

  /** Primal geometry: constraints of the original problem in (x1, x2). */
  function primalSpec(problem, tableaux, opts) {
    if (problem.c.length !== 2) return null;
    const o = opts || {};
    const hps = [];
    problem.rows.forEach((row, i) => {
      const a = row.a.map(num);
      const b = num(row.b);
      const label = '(' + (i + 1) + ')';
      const key = 'con-' + i;
      if (row.type === '<=' || row.type === '=') hps.push({ a, b, key, label, kind: 'con', draw: true });
      if (row.type === '>=' || row.type === '=') hps.push({ a: a.map(v => -v), b: -b, key, label, kind: 'con', draw: row.type === '>=' });
    });
    hps.push({ a: [-1, 0], b: 0, key: 'axis-0', label: '', kind: 'axis', draw: true });
    hps.push({ a: [0, -1], b: 0, key: 'axis-1', label: '', kind: 'axis', draw: true });
    const points = tableaux.map(T => {
      const v = TB.basicSolution(T);
      return [num(v[0]), num(v[1])];
    });
    const feas = tableaux.map(T => TB.isPrimalFeasible(T));
    const cMin = problem.sense === 'max' ? problem.c.map(q => -num(q)) : problem.c.map(num);
    const last = tableaux[tableaux.length - 1];
    const levels = o.levels || (last ? [{ c: problem.c.map(num), z: num(TB.objectiveValue(last)), label: 'c·x = ' + fmtExact(TB.objectiveValue(last)) }] : []);
    const current = last ? violatedKeys(problem, last) : [];
    return {
      kind: 'primal', names: [problem.symbol + '1', problem.symbol + '2'], hps, points, feas,
      levels, violated: current, objective: cMin, animateLast: !!o.animateLast, animateAll: !!o.animateAll,
    };
  }

  /** Keys of the constraints violated by the basic solution of T (negative slack or negative original variable). */
  function violatedKeys(problem, T) {
    const keys = [];
    T.basis.forEach((col, i) => {
      if (!TB.rhs(T, i + 1).isNeg()) return;
      if (col < T.n) keys.push('axis-' + col);
      else keys.push('con-' + T.slackInfo[col - T.n].origin);
    });
    return keys;
  }

  /** Key of the line that the basic variable of row i measures (used to link tableau rows to the figure). */
  function lineKeyOfRow(T, i) {
    const col = T.basis[i - 1];
    if (col < T.n) return 'axis-' + col;
    return 'con-' + T.slackInfo[col - T.n].origin;
  }

  /** Dual geometry for min c.x, two constraints of type <= or >=: max b.y s.t. A^T y <= c. */
  function dualSpec(problem, tableaux) {
    if (problem.rows.length !== 2 || problem.sense !== 'min') return null;
    if (problem.rows.some(r => r.type === '=')) return null;
    const n = problem.c.length;
    const hps = [];
    for (let j = 0; j < n; j++) {
      const a = [num(problem.rows[0].a[j]), num(problem.rows[1].a[j])];
      if (Math.abs(a[0]) < EPS && Math.abs(a[1]) < EPS) continue;
      hps.push({ a, b: num(problem.c[j]), key: 'dcon-' + j, label: problem.symbol + (j + 1), kind: 'con', draw: true });
    }
    problem.rows.forEach((row, i) => {
      const a = [0, 0];
      a[i] = row.type === '>=' ? -1 : 1;
      hps.push({ a, b: 0, key: 'daxis-' + i, label: '', kind: 'axis', draw: true });
    });
    const points = tableaux.map(T => TB.dualSolution(T, problem).map(num));
    const feas = tableaux.map(T => TB.isDualFeasible(T));
    const last = tableaux[tableaux.length - 1];
    const bvec = problem.rows.map(r => num(r.b));
    const levels = last ? [{ c: bvec, z: num(TB.rhs(last, 0)), label: 'b·y = ' + fmtExact(TB.rhs(last, 0)) }] : [];
    return { kind: 'dual', names: ['y1', 'y2'], hps, points, feas, levels, violated: [], objective: bvec.map(v => -v), animateLast: false };
  }

  function fmtExact(q) { return q.toString().replace('-', '−'); }

  // ------------------------------------------------------------------ rendering
  /**
   * Plot window and the data -> SVG coordinate maps.
   * The window covers the origin, the visited points, spec.windowPoints, and the feasible vertices
   * (all pairwise intersections if the region is empty), plus a margin.
   */
  function layout(spec, size) {
    const W = (size && size.w) || 560;
    const H = (size && size.h) || 400;
    const pad = { l: 46, r: 18, t: 18, b: 38 };
    const id = 'g' + (++uid);
    const pts = [[0, 0]].concat(spec.points, spec.windowPoints || []);
    const verts = [];
    const allX = [];
    for (let i = 0; i < spec.hps.length; i++) {
      for (let j = i + 1; j < spec.hps.length; j++) {
        const p = intersect(spec.hps[i], spec.hps[j]);
        if (!p || !isFinite(p[0]) || !isFinite(p[1])) continue;
        allX.push(p);
        if (satisfiesAll(p, spec.hps)) verts.push(p);
      }
    }
    (verts.length ? verts : allX).forEach(p => pts.push(p));
    let x0 = Math.min.apply(null, pts.map(p => p[0]));
    let x1 = Math.max.apply(null, pts.map(p => p[0]));
    let y0 = Math.min.apply(null, pts.map(p => p[1]));
    let y1 = Math.max.apply(null, pts.map(p => p[1]));
    const sx0 = Math.max(x1 - x0, 1);
    const sy0 = Math.max(y1 - y0, 1);
    x0 -= sx0 * 0.12; x1 += sx0 * 0.22;
    y0 -= sy0 * 0.12; y1 += sy0 * 0.22;
    const sx = (W - pad.l - pad.r) / (x1 - x0);
    const sy = (H - pad.t - pad.b) / (y1 - y0);
    return {
      W, H, pad, id, box: [x0, x1, y0, y1], sx, sy,
      X: x => pad.l + (x - x0) * sx,
      Y: y => H - pad.b - (y - y0) * sy,
    };
  }

  /** SVG markup for a spec.  L: optional precomputed layout(spec, size).  spec.overlay: extra markup drawn on top. */
  function svg(spec, size, L) {
    L = L || layout(spec, size);
    const W = L.W;
    const H = L.H;
    const pad = L.pad;
    const id = L.id;
    const box = L.box;
    const x0 = box[0];
    const x1 = box[1];
    const y0 = box[2];
    const y1 = box[3];
    const X = L.X;
    const Y = L.Y;
    const P = p => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1);

    let s = '<svg class="plot plot-' + spec.kind + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' +
      (spec.kind === 'primal' ? 'Primal feasible region and the basic solutions visited' : 'Dual feasible region and the dual solutions visited') + '">';
    s += '<defs><marker id="' + id + '-arr" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="arrowhead"/></marker>';
    s += '<clipPath id="' + id + '-clip"><rect x="' + pad.l + '" y="' + pad.t + '" width="' + (W - pad.l - pad.r) + '" height="' + (H - pad.t - pad.b) + '"/></clipPath>';
    s += '<pattern id="' + id + '-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" class="hatch"/></pattern></defs>';

    // grid + ticks
    const stepX = niceStep(x1 - x0, 6);
    const stepY = niceStep(y1 - y0, 5);
    s += '<g class="grid">';
    for (let t = Math.ceil(x0 / stepX) * stepX; t <= x1 + 1e-9; t += stepX) s += '<line x1="' + X(t).toFixed(1) + '" y1="' + pad.t + '" x2="' + X(t).toFixed(1) + '" y2="' + (H - pad.b) + '"/>';
    for (let t = Math.ceil(y0 / stepY) * stepY; t <= y1 + 1e-9; t += stepY) s += '<line x1="' + pad.l + '" y1="' + Y(t).toFixed(1) + '" x2="' + (W - pad.r) + '" y2="' + Y(t).toFixed(1) + '"/>';
    s += '</g><g class="ticks">';
    for (let t = Math.ceil(x0 / stepX) * stepX; t <= x1 + 1e-9; t += stepX) s += '<text x="' + X(t).toFixed(1) + '" y="' + (H - pad.b + 16) + '" text-anchor="middle">' + fmtTick(t) + '</text>';
    for (let t = Math.ceil(y0 / stepY) * stepY; t <= y1 + 1e-9; t += stepY) s += '<text x="' + (pad.l - 7) + '" y="' + (Y(t) + 4).toFixed(1) + '" text-anchor="end">' + fmtTick(t) + '</text>';
    s += '</g>';
    s += '<text class="axisname" x="' + (W - pad.r) + '" y="' + (H - 6) + '" text-anchor="end">' + nameSVG(spec.names[0]) + '</text>';
    s += '<text class="axisname" x="10" y="' + (pad.t + 4) + '" text-anchor="start">' + nameSVG(spec.names[1]) + '</text>';

    s += '<g clip-path="url(#' + id + '-clip)">';
    // feasible region
    let poly = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    spec.hps.forEach(h => { if (poly.length) poly = clip(poly, h.a, h.b); });
    if (poly.length >= 3) {
      s += '<polygon class="region" points="' + poly.map(P).join(' ') + '"/>';
      s += '<polygon class="region-hatch" fill="url(#' + id + '-hatch)" points="' + poly.map(P).join(' ') + '"/>';
    } else if (poly.length === 2) {
      s += '<line class="region-line" x1="' + X(poly[0][0]) + '" y1="' + Y(poly[0][1]) + '" x2="' + X(poly[1][0]) + '" y2="' + Y(poly[1][1]) + '"/>';
    }

    // level lines
    (spec.levels || []).forEach((lv, idx) => {
      const seg = lineInBox(lv.c, lv.z, box);
      if (!seg) return;
      const cls = 'level' + (idx === spec.levels.length - 1 ? ' level-current' : ' level-old');
      s += '<line class="' + cls + '" x1="' + X(seg[0][0]).toFixed(1) + '" y1="' + Y(seg[0][1]).toFixed(1) + '" x2="' + X(seg[1][0]).toFixed(1) + '" y2="' + Y(seg[1][1]).toFixed(1) + '"/>';
    });

    // constraint lines (one per key)
    const drawn = {};
    spec.hps.forEach(h => {
      if (!h.draw || drawn[h.key]) return;
      drawn[h.key] = true;
      const seg = lineInBox(h.a, h.b, box);
      if (!seg) return;
      const viol = spec.violated.indexOf(h.key) >= 0 ? ' violated' : '';
      s += '<line class="cline ' + h.kind + viol + '" data-line="' + h.key + '" x1="' + X(seg[0][0]).toFixed(1) + '" y1="' + Y(seg[0][1]).toFixed(1) + '" x2="' + X(seg[1][0]).toFixed(1) + '" y2="' + Y(seg[1][1]).toFixed(1) + '"/>';
    });
    s += '</g>';

    // Label placement: try several spots along each line, on both sides, and keep the one
    // farthest from labels already placed and from the visited points.
    const placed = [];
    const avoid = spec.points.concat(spec.windowPoints || []).map(p => [X(p[0]), Y(p[1])]);
    const clampX = x => Math.min(Math.max(x, pad.l + 16), W - pad.r - 16);
    const clampY = y => Math.min(Math.max(y, pad.t + 10), H - pad.b - 8);
    function placeOn(seg, halfWidth) {
      const ax = X(seg[0][0]);
      const ay = Y(seg[0][1]);
      const bx = X(seg[1][0]);
      const by = Y(seg[1][1]);
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const nx = -(by - ay) / len;
      const ny = (bx - ax) / len;
      let best = null;
      let bestScore = -Infinity;
      [0.12, 0.88, 0.5, 0.3, 0.7].forEach(t => {
        [1, -1].forEach(side => {
          const x = clampX(ax + t * (bx - ax) + side * nx * 12);
          const y = clampY(ay + t * (by - ay) + side * ny * 12);
          let score = 1e9;
          placed.forEach(q => { score = Math.min(score, Math.hypot((q[0] - x) / Math.max(1, (q[2] + halfWidth) / 14), q[1] - y)); });
          avoid.forEach(q => { score = Math.min(score, Math.hypot(q[0] - x, q[1] - y)); });
          if (score > bestScore + 1e-6) { bestScore = score; best = [x, y]; }
        });
      });
      placed.push([best[0], best[1], halfWidth]);
      return best;
    }

    // constraint labels (outside the clip path so they stay readable)
    const labeled = {};
    spec.hps.forEach(h => {
      if (!h.draw || !h.label || labeled[h.key]) return;
      labeled[h.key] = true;
      const seg = lineInBox(h.a, h.b, box);
      if (!seg) return;
      const at = placeOn(seg, 12);
      const viol = spec.violated.indexOf(h.key) >= 0 ? ' violated' : '';
      s += '<text class="clabel' + viol + '" data-line="' + h.key + '" x="' + at[0].toFixed(1) + '" y="' + (at[1] + 4).toFixed(1) + '" text-anchor="middle">' + nameSVG(h.label) + '</text>';
    });

    // level-line labels
    (spec.levels || []).forEach((lv, idx) => {
      const seg = lineInBox(lv.c, lv.z, box);
      if (!seg || !lv.label) return;
      const at = placeOn(seg, lv.label.length * 3.3);
      const cls = 'level-label' + (idx === spec.levels.length - 1 ? ' level-current' : ' level-old');
      s += '<text class="' + cls + '" x="' + at[0].toFixed(1) + '" y="' + (at[1] + 4).toFixed(1) + '" text-anchor="middle">' + lv.label + '</text>';
    });

    // path of visited points
    const n = spec.points.length;
    s += '<g class="path">';
    for (let i = 1; i < n; i++) {
      const p = spec.points[i - 1];
      const q = spec.points[i];
      if (Math.hypot(X(p[0]) - X(q[0]), Y(p[1]) - Y(q[1])) < 1) continue;
      const animate = spec.animateAll || (spec.animateLast && i === n - 1);
      const delay = spec.animateAll ? ' style="animation-delay:' + (0.5 + (i - 1) * 0.9).toFixed(2) + 's"' : '';
      s += '<line class="seg' + (animate ? ' seg-new' : '') + '"' + delay + ' x1="' + X(p[0]).toFixed(1) + '" y1="' + Y(p[1]).toFixed(1) + '" x2="' + X(q[0]).toFixed(1) + '" y2="' + Y(q[1]).toFixed(1) + '" marker-end="url(#' + id + '-arr)"/>';
    }
    s += '</g><g class="pts">';
    spec.points.forEach((p, i) => {
      const cur = i === n - 1;
      const cls = 'pt ' + (spec.feas[i] ? 'feasible' : 'infeasible') + (cur ? ' current' : '');
      const delay = spec.animateAll ? ' style="animation-delay:' + (0.3 + i * 0.9).toFixed(2) + 's"' : '';
      const cx = X(p[0]).toFixed(1);
      const cy = Y(p[1]).toFixed(1);
      if (cur) s += '<circle class="halo ' + (spec.feas[i] ? 'feasible' : 'infeasible') + '" cx="' + cx + '" cy="' + cy + '" r="7"/>';
      s += '<circle class="' + cls + (spec.animateAll ? ' pop' : '') + '"' + delay + ' cx="' + cx + '" cy="' + cy + '" r="' + (cur ? 6 : 4.5) + '"><title>' +
        spec.names[0] + ' = ' + round(p[0]) + ', ' + spec.names[1] + ' = ' + round(p[1]) + (i === 0 ? ' (start)' : ' (after iteration ' + i + ')') + '</title></circle>';
      s += '<text class="ptlabel' + (spec.animateAll ? ' pop' : '') + '"' + delay + ' x="' + (X(p[0]) + 9).toFixed(1) + '" y="' + (Y(p[1]) - 8).toFixed(1) + '">' + i + '</text>';
    });
    s += '</g>' + (spec.overlay || '') + '</svg>';
    return s;
  }

  function round(v) { return String(Math.round(v * 1000) / 1000).replace('-', '−'); }

  function nameSVG(name) {
    const m = String(name).match(/^(\D+)(\d+)$/);
    if (!m) return esc(name);
    return esc(m[1]) + '<tspan class="sub" dy="3">' + m[2] + '</tspan>';
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])); }

  /**
   * Small line chart with the value printed under each point (used for the RHS of row 0 per iteration).
   * values: numbers (positions); labels: strings shown under the points (same length).
   * The SVG stretches to the container (preserveAspectRatio="none"); non-scaling strokes and
   * zero-length round-capped segments keep the line width and the dots circular, and the labels are
   * HTML positioned in percent so the text is never stretched.
   */
  function sparkline(values, labels, opts) {
    const o = Object.assign({ w: 300, h: 96, padX: 30, padTop: 12, padBottom: 34, maxLabels: 6 }, opts || {});
    if (!values.length) return '';
    const n = values.length;
    const min = Math.min.apply(null, values);
    const max = Math.max.apply(null, values);
    const bottom = o.h - o.padBottom;
    const X = i => (n === 1 ? o.w / 2 : o.padX + i / (n - 1) * (o.w - 2 * o.padX));
    const Y = v => (max === min ? (o.padTop + bottom) / 2 : bottom - (v - min) / (max - min) * (bottom - o.padTop));
    let s = '<div class="spark" style="height:' + o.h + 'px">';
    s += '<svg class="spark-svg" viewBox="0 0 ' + o.w + ' ' + o.h + '" preserveAspectRatio="none" aria-hidden="true">';
    if (n > 1) s += '<polyline vector-effect="non-scaling-stroke" points="' + values.map((v, i) => X(i).toFixed(2) + ',' + Y(v).toFixed(2)).join(' ') + '"/>';
    values.forEach((v, i) => {
      const d = 'M' + X(i).toFixed(2) + ' ' + Y(v).toFixed(2) + 'h0';
      s += '<path class="dot-o" vector-effect="non-scaling-stroke" d="' + d + '"/>';
      if (i !== n - 1) s += '<path class="dot-i" vector-effect="non-scaling-stroke" d="' + d + '"/>';
    });
    s += '</svg>';
    values.forEach((v, i) => {
      if (!sparkLabelShown(i, n, o.maxLabels)) return;
      const left = (X(i) / o.w * 100).toFixed(2);
      const top = (Y(v) / o.h * 100).toFixed(2);
      s += '<span class="spark-label' + (i === n - 1 ? ' last' : '') + '" style="left:' + left + '%;top:' + top + '%">' + (labels ? labels[i] : String(v)) + '</span>';
    });
    s += '</div>';
    return s;
  }

  /**
   * Which of n points get a label: all of them up to maxLabels; beyond that every k-th point plus the
   * last, where k = ceil((n - 1) / (maxLabels - 1)), and a grid label closer than k steps to the last
   * one is dropped, so two neighboring labels are always at least k steps apart.
   */
  function sparkLabelShown(i, n, maxLabels) {
    if (n <= maxLabels || i === n - 1) return true;
    const k = Math.ceil((n - 1) / (maxLabels - 1));
    return i % k === 0 && n - 1 - i >= k;
  }

  DS.Plot = { primalSpec, dualSpec, layout, svg, sparkline, sparkLabelShown, lineKeyOfRow, violatedKeys };
})(globalThis.DS = globalThis.DS || {});
