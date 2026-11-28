/*
 * Problem sources: examples from C. A. Tovey, Linear Optimization and Duality: A Modern Exposition
 * (CRC Press, 2021), Chapter 6, a random generator that keeps the arithmetic small, and a helper that
 * turns plain numbers into a Problem object.  Every book example carries a `source` string that the
 * page prints next to the problem.
 */
(function (DS) {
  'use strict';
  const R = DS.Rational;
  const TB = DS.Tableau;

  /** Short citation of the course textbook, used in the `source` strings. */
  const BOOK = 'Tovey (2021)';

  /** { sense, symbol, c: [num], rows: [[a], type, b] }  ->  Problem with Rational entries. */
  function makeProblem(spec) {
    return {
      id: spec.id || null,
      title: spec.title || '',
      note: spec.note || '',
      source: spec.source || '',
      sense: spec.sense || 'min',
      symbol: spec.symbol || 'x',
      c: spec.c.map(R.of),
      rows: spec.rows.map(r => (Array.isArray(r)
        ? { a: r[0].map(R.of), type: r[1], b: R.of(r[2]) }
        : { a: r.a.map(R.of), type: r.type, b: R.of(r.b) })),
    };
  }

  const BOOK_EXAMPLES = [
    {
      id: 'sec6.2',
      title: 'Section 6.2: tableau (6.1)',
      note: 'The worked example in Section 6.2. In its second iteration the book chooses x3 to leave, not the most negative x4; both are valid.',
      source: BOOK + ', Section 6.2, tableaux (6.1)–(6.3)',
      sense: 'min', symbol: 'x',
      c: [40, 50],
      rows: [[[1, 2], '>=', 60], [[-3, 5], '>=', 15], [[4, 3], '>=', 90]],
    },
    {
      id: 'sec6.2.1',
      title: 'Section 6.2.1: dual of max 3x1 + 5x2',
      note: 'Section 6.2.1 applies the dual simplex method to the dual LP, min 32π1 + 20π2. The book removes π4 first and π3 second, ending at objective 84.',
      source: BOOK + ', Section 6.2.1, Figure 6.7',
      sense: 'min', symbol: 'π',
      c: [32, 20],
      rows: [[[1, 1], '>=', 3], [[2, 1], '>=', 5]],
    },
    {
      id: 'p6.4',
      title: 'Chapter 6, Problem 4',
      note: 'Problem 4 asks for the initial basic solution, its dual solution, and the leaving and entering variables of the first iteration.',
      source: BOOK + ', Section 6.8 (Problems), Problem 4',
      sense: 'min', symbol: 'x',
      c: [20, 32, 45],
      rows: [[[1, 1, 2], '>=', 10], [[3, 1, 1], '>=', 12]],
    },
    {
      id: 'p6.5',
      title: 'Chapter 6, Problem 5 (infeasible LP)',
      note: 'Problem 5: the dual simplex method finds a contradiction in the primal constraints.',
      source: BOOK + ', Section 6.8 (Problems), Problem 5',
      sense: 'min', symbol: 'x',
      c: [1, 1],
      rows: [[[1, 1], '>=', 20], [[-3, -2], '>=', 5]],
    },
    {
      id: 'p6.9',
      title: 'Chapter 6, Problem 9 (one variable)',
      note: 'Problem 9: minimize 7x1 subject to x1 ≥ 3, x1 ≥ 5. Try both leaving rules: the most negative rule takes 1 iteration, choosing x2 first takes 2.',
      source: BOOK + ', Section 6.8 (Problems), Problem 9 (its dual simplex part)',
      sense: 'min', symbol: 'x',
      c: [7],
      rows: [[[1], '>=', 3], [[1], '>=', 5]],
    },
  ];

  function bookExamples() { return BOOK_EXAMPLES.map(makeProblem); }

  /** Deterministic generator for tests (mulberry32). */
  function seededRng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randInt(lo, hi, rng) { return lo + Math.floor(rng() * (hi - lo + 1)); }

  function smallEntries(T, maxDen, maxAbsNum) {
    const dMax = BigInt(maxDen);
    const nMax = BigInt(maxAbsNum);
    for (const row of T.rows) {
      for (const v of row) {
        if (v.den > dMax) return false;
        if ((v.num < 0n ? -v.num : v.num) > nMax) return false;
      }
    }
    return true;
  }

  /**
   * Random min problem whose slack basis is dual feasible (c >= 0) and primal infeasible.
   * Accepted only if the most-negative-rule run has the requested outcome, the requested number of
   * pivots, and every entry along the way has denominator <= maxDen and |numerator| <= maxAbsNum.
   */
  function randomProblem(options) {
    const o = Object.assign({
      n: 2, m: 3, outcome: 'optimal', minIter: null, maxIter: 3,
      maxDen: 8, maxAbsNum: 300, tries: 20000, rng: Math.random,
    }, options || {});
    const minIter = o.minIter !== null ? o.minIter : (o.outcome === 'optimal' ? 2 : 1);
    const pLessEq = o.outcome === 'infeasible' ? 0.4 : 0.15;
    for (let t = 0; t < o.tries; t++) {
      const c = [];
      for (let j = 0; j < o.n; j++) c.push(randInt(1, 12, o.rng));
      const rows = [];
      let ok = true;
      for (let i = 0; i < o.m; i++) {
        const a = [];
        for (let j = 0; j < o.n; j++) a.push(randInt(-2, 6, o.rng));
        if (a.every(v => v === 0)) { ok = false; break; }
        const type = o.rng() < pLessEq ? '<=' : '>=';
        const b = type === '>=' ? randInt(4, 36, o.rng) : randInt(2, 24, o.rng);
        rows.push([a, type, b]);
      }
      if (!ok) continue;
      const p = makeProblem({ sense: 'min', symbol: 'x', c, rows, title: 'Random problem' });
      const T0 = TB.buildInitialTableau(p);
      if (TB.isPrimalFeasible(T0)) continue;
      const res = TB.solve(T0, { leaving: 'most' });
      if (res.status !== o.outcome) continue;
      if (res.steps.length < minIter || res.steps.length > o.maxIter) continue;
      if (!smallEntries(T0, o.maxDen, o.maxAbsNum)) continue;
      if (!res.steps.every(s => smallEntries(s.after, o.maxDen, o.maxAbsNum))) continue;
      p.note = 'Random problem with ' + o.n + ' variables and ' + o.m + ' constraints. The numbers stay small if you follow the most negative rule.';
      p.source = 'Generated at random by this page (not from the book)';
      p.generatedOutcome = o.outcome;
      p.generatedIterations = res.steps.length;
      return p;
    }
    return null;
  }

  DS.Problems = { makeProblem, bookExamples, randomProblem, seededRng, smallEntries };
})(globalThis.DS = globalThis.DS || {});
