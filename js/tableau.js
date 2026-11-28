/*
 * Full-tableau dual simplex method in the notation of Tovey, Section 6.2.
 *
 * Problem  : { sense: 'min'|'max', symbol: 'x', c: [Rational],
 *              rows: [{ a: [Rational], type: '<='|'>='|'=', b: Rational }] }, all variables >= 0.
 * Tableau  : { names, rows, basis, n, m, slackInfo, sense }
 *   names     column names after x0, e.g. ['x1','x2','x3','x4','x5'] (x0 column is implicit)
 *   rows      rows[0] = row 0 (objective row), rows[1..m] = constraint rows; last entry = RHS
 *   basis     basis[i-1] = column index of the basic variable of rows[i]
 *   slackInfo slackInfo[i] = { origin: index of the original constraint, mult: +1 kept, -1 multiplied by -1 }
 *
 * Row 0 is the equation  x0 + sum_j d_j x_j = RHS0  with d_j = -c_j initially (book tableau (6.1)).
 * The internal objective is always "min"; a "max" problem is converted to min -c.x.
 * Dual feasibility (primal optimality) for min:  every row-0 entry d_j <= 0.
 * Primal feasibility: every RHS entry of rows 1..m is >= 0.
 */
(function (DS) {
  'use strict';
  const R = DS.Rational;
  const ZERO = R.ZERO;
  const ONE = R.ONE;

  function rhs(T, i) { const row = T.rows[i]; return row[row.length - 1]; }
  function nCols(T) { return T.names.length; }

  /** Multiply >= rows by -1, add one slack per row, row 0 = x0 - c.x = 0.  '=' becomes a <= row and a >= row. */
  function buildInitialTableau(problem) {
    const n = problem.c.length;
    const sym = problem.symbol || 'x';
    const tRows = [];
    problem.rows.forEach((row, i) => {
      const a = row.a.map(R.of);
      const b = R.of(row.b);
      if (row.type === '<=') {
        tRows.push({ coef: a, b, origin: i, mult: 1 });
      } else if (row.type === '>=') {
        tRows.push({ coef: a.map(v => v.neg()), b: b.neg(), origin: i, mult: -1 });
      } else if (row.type === '=') {
        tRows.push({ coef: a, b, origin: i, mult: 1 });
        tRows.push({ coef: a.map(v => v.neg()), b: b.neg(), origin: i, mult: -1 });
      } else {
        throw new Error('Unknown constraint type ' + row.type);
      }
    });
    const m = tRows.length;
    const names = [];
    for (let j = 0; j < n + m; j++) names.push(sym + (j + 1));
    const cMin = problem.sense === 'max' ? problem.c.map(v => R.of(v).neg()) : problem.c.map(R.of);
    const row0 = cMin.map(v => v.neg());
    for (let s = 0; s < m; s++) row0.push(ZERO);
    row0.push(ZERO);
    const rows = [row0];
    tRows.forEach((tr, i) => {
      const r = tr.coef.slice();
      for (let s = 0; s < m; s++) r.push(s === i ? ONE : ZERO);
      r.push(tr.b);
      rows.push(r);
    });
    return {
      names,
      rows,
      basis: tRows.map((_, i) => n + i),
      n,
      m,
      slackInfo: tRows.map(t => ({ origin: t.origin, mult: t.mult })),
      sense: problem.sense,
    };
  }

  /** Elementary row operations that make column k a unit column with the 1 in row r (1..m). */
  function pivot(T, r, k) {
    const p = T.rows[r][k];
    if (p.isZero()) throw new Error('pivot on a zero entry');
    const pr = T.rows[r].map(v => v.div(p));
    const rows = T.rows.map((row, i) => {
      if (i === r) return pr;
      const f = row[k];
      if (f.isZero()) return row.slice();
      return row.map((v, j) => v.sub(f.mul(pr[j])));
    });
    const basis = T.basis.slice();
    basis[r - 1] = k;
    return Object.assign({}, T, { rows, basis });
  }

  /** For the pivot (r, k): divisor of the pivot row and the multiplier f_i of the new pivot row for each other row. */
  function rowOperations(T, r, k) {
    const p = T.rows[r][k];
    const ops = [];
    for (let i = 0; i < T.rows.length; i++) {
      if (i === r) ops.push({ row: i, kind: 'divide', by: p });
      else ops.push({ row: i, kind: 'subtract', factor: T.rows[i][k] });
    }
    return ops;
  }

  function isPrimalFeasible(T) {
    for (let i = 1; i <= T.m; i++) if (rhs(T, i).isNeg()) return false;
    return true;
  }

  function isDualFeasible(T) {
    const row0 = T.rows[0];
    for (let j = 0; j < nCols(T); j++) if (row0[j].isPos()) return false;
    return true;
  }

  function negativeRows(T) {
    const out = [];
    for (let i = 1; i <= T.m; i++) if (rhs(T, i).isNeg()) out.push(i);
    return out;
  }

  /** Row with the most negative basic variable (lowest index on ties), or null. */
  function mostNegativeRow(T) {
    let best = null;
    for (let i = 1; i <= T.m; i++) {
      const v = rhs(T, i);
      if (v.isNeg() && (best === null || v.lt(rhs(T, best)))) best = i;
    }
    return best;
  }

  /** Columns with a strictly negative entry in pivot row r, with ratio d_j / a_rj (>= 0 when d_j <= 0). */
  function enteringCandidates(T, r) {
    const out = [];
    for (let j = 0; j < nCols(T); j++) {
      const a = T.rows[r][j];
      if (a.isNeg()) {
        const d = T.rows[0][j];
        out.push({ col: j, d, a, ratio: d.div(a) });
      }
    }
    return out;
  }

  function minRatioColumns(T, r) {
    const cand = enteringCandidates(T, r);
    if (cand.length === 0) return [];
    let min = cand[0].ratio;
    cand.forEach(c => { if (c.ratio.lt(min)) min = c.ratio; });
    return cand.filter(c => c.ratio.eq(min)).map(c => c.col);
  }

  /** Row-0 entries after pivoting on (r, k): d_j - d_k * a_rj / a_rk.  Lists the entries that become positive. */
  function row0AfterPivot(T, r, k) {
    const dk = T.rows[0][k];
    const ark = T.rows[r][k];
    const after = [];
    for (let j = 0; j < nCols(T); j++) {
      const v = T.rows[0][j].sub(dk.mul(T.rows[r][j]).div(ark));
      after.push(v);
    }
    const positive = [];
    after.forEach((v, j) => { if (v.isPos()) positive.push(j); });
    return { after, positive };
  }

  /** Values of all columns in the current basic solution. */
  function basicSolution(T) {
    const vals = T.names.map(() => ZERO);
    T.basis.forEach((col, i) => { vals[col] = rhs(T, i + 1); });
    return vals;
  }

  /** Objective value of the ORIGINAL problem at the current basic solution. */
  function objectiveValue(T) {
    const z = rhs(T, 0);
    return T.sense === 'max' ? z.neg() : z;
  }

  /**
   * Dual solution y (one value per original constraint) read from row 0 under the slack columns.
   * For the transformed constraints A'x <= b' the dual values are pi'_i = d_{slack i};
   * a constraint that was multiplied by -1 has y = -pi'; an '=' constraint sums its two rows.
   * For a max problem the sign is flipped back because the tableau minimizes -c.x.
   */
  function dualSolution(T, problem) {
    const k = problem.rows.length;
    const y = [];
    for (let i = 0; i < k; i++) y.push(ZERO);
    T.slackInfo.forEach((info, i) => {
      const d = T.rows[0][T.n + i];
      y[info.origin] = y[info.origin].add(info.mult === 1 ? d : d.neg());
    });
    return T.sense === 'max' ? y.map(v => v.neg()) : y;
  }

  /**
   * Certificate of infeasibility for a pivot row r with no negative entry and a negative RHS.
   * Row r equals sum_i w_i (row i of A'x + s = b') with w = the slack-column entries of row r (all >= 0).
   * Returns { w, coef, rhs } so that sum_i w_i (A'_i x <= b'_i) gives coef.x <= rhs with coef >= 0 and rhs < 0.
   */
  function infeasibilityCertificate(T, r) {
    const w = [];
    for (let i = 0; i < T.m; i++) w.push(T.rows[r][T.n + i]);
    const coef = T.rows[r].slice(0, T.n);
    return { w, coef, rhs: rhs(T, r) };
  }

  /**
   * Run the dual simplex method.  leaving: 'most' (most negative RHS) or a function(T) -> row.
   * Returns { status: 'optimal'|'infeasible'|'not-dual-feasible'|'iteration-limit', steps, final, infeasibleRow }.
   */
  function solve(T, options) {
    const opts = Object.assign({ leaving: 'most', maxIter: 60 }, options || {});
    if (!isDualFeasible(T)) return { status: 'not-dual-feasible', steps: [], final: T };
    const steps = [];
    let cur = T;
    for (let it = 0; it < opts.maxIter; it++) {
      if (isPrimalFeasible(cur)) return { status: 'optimal', steps, final: cur };
      const r = typeof opts.leaving === 'function' ? opts.leaving(cur) : mostNegativeRow(cur);
      const cols = minRatioColumns(cur, r);
      if (cols.length === 0) return { status: 'infeasible', steps, final: cur, infeasibleRow: r };
      const k = cols[0];
      const next = pivot(cur, r, k);
      steps.push({ before: cur, r, k, after: next });
      cur = next;
    }
    return { status: 'iteration-limit', steps, final: cur };
  }

  DS.Tableau = {
    rhs,
    nCols,
    buildInitialTableau,
    pivot,
    rowOperations,
    isPrimalFeasible,
    isDualFeasible,
    negativeRows,
    mostNegativeRow,
    enteringCandidates,
    minRatioColumns,
    row0AfterPivot,
    basicSolution,
    objectiveValue,
    dualSolution,
    infeasibilityCertificate,
    solve,
  };
})(globalThis.DS = globalThis.DS || {});
