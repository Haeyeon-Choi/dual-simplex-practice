/*
 * Core tests.  Run with:
 *   jsc tools/dom-stub.js js/fraction.js js/tableau.js js/problems.js js/plot.js js/app.js js/narration-data.js js/walkthrough.js tests/core.test.js
 * or open tests/index.html in a browser.  A module that is not loaded is reported as a failure.
 * (tools/dom-stub.js lets js/app.js load without a browser; the recorded-narration test needs it.)
 */
(function (DS) {
  'use strict';
  const R = DS.Rational;
  const TB = DS.Tableau;
  const PB = DS.Problems;

  const out = [];
  let passed = 0;
  let failed = 0;

  function report(line) {
    out.push(line);
    if (typeof print === 'function') print(line);
    else if (typeof console !== 'undefined') console.log(line);
  }

  function test(name, fn) {
    try {
      fn();
      passed += 1;
      report('ok   ' + name);
    } catch (e) {
      failed += 1;
      report('FAIL ' + name + ' :: ' + (e && e.message ? e.message : String(e)));
    }
  }

  function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
  function eqR(actual, expected, msg) {
    const e = R.of(expected);
    if (!actual.eq(e)) throw new Error((msg || 'value') + ': expected ' + e + ', got ' + actual);
  }
  function rowEq(row, expected, msg) {
    assert(row.length === expected.length, (msg || 'row') + ': length ' + row.length + ' vs ' + expected.length);
    row.forEach((v, j) => eqR(v, expected[j], (msg || 'row') + '[' + j + ']'));
  }

  // ------------------------------------------------------------------ Rational
  test('Rational normalizes sign and gcd', () => {
    const q = new R(6n, -4n);
    assert(q.num === -3n && q.den === 2n, 'got ' + q);
    assert(new R(0n, -7n).toString() === '0', 'zero');
  });
  test('Rational arithmetic', () => {
    eqR(R.of('1/2').add('1/3'), '5/6');
    eqR(R.of('-5/4').mul(4), -5);
    eqR(R.of(-90).div(-4), '45/2');
    eqR(R.of('3/4').sub('3/4'), 0);
    assert(R.of('-1/3').lt(0) && R.of('2/3').gt('1/2'), 'compare');
  });
  test('Rational.parse accepts integers, fractions, decimals, Unicode minus', () => {
    eqR(R.parse('42'), 42);
    eqR(R.parse(' -165/2 '), '-165/2');
    eqR(R.parse('−1.25'), '-5/4');
    eqR(R.parse('.75'), '3/4');
    eqR(R.parse('-.25'), '-1/4');
    eqR(R.parse('3/-4'), '-3/4');
    assert(R.parse('1/0') === null, '1/0');
    assert(R.parse('abc') === null, 'abc');
    assert(R.parse('') === null, 'empty');
    assert(R.parse('.') === null, 'dot');
  });
  test('Rational.toDecimalString', () => {
    assert(R.of('-75/2').toDecimalString() === '-37.5', 'got ' + R.of('-75/2').toDecimalString());
    assert(R.of('3/4').toDecimalString() === '0.75', '3/4');
    assert(R.of('1/8').toDecimalString() === '0.125', '1/8');
    assert(R.of('-1/20').toDecimalString() === '-0.05', '-1/20');
    assert(R.of(7).toDecimalString() === '7', '7');
    assert(R.of('1/3').toDecimalString() === null, '1/3');
  });

  // ------------------------------------------------------------------ Section 6.2 example
  const book = PB.bookExamples();
  const sec62 = book.find(p => p.id === 'sec6.2');

  test('Section 6.2: initial tableau equals tableau (6.1)', () => {
    const T = TB.buildInitialTableau(sec62);
    assert(T.names.join(',') === 'x1,x2,x3,x4,x5', 'names ' + T.names);
    rowEq(T.rows[0], [-40, -50, 0, 0, 0, 0], 'row0');
    rowEq(T.rows[1], [-1, -2, 1, 0, 0, -60], 'row1');
    rowEq(T.rows[2], [3, -5, 0, 1, 0, -15], 'row2');
    rowEq(T.rows[3], [-4, -3, 0, 0, 1, -90], 'row3');
    assert(TB.isDualFeasible(T) && !TB.isPrimalFeasible(T), 'start condition');
  });

  test('Section 6.2: x5 leaves, ratios 10 and 50/3, x1 enters', () => {
    const T = TB.buildInitialTableau(sec62);
    assert(TB.mostNegativeRow(T) === 3, 'most negative row');
    const cand = TB.enteringCandidates(T, 3);
    assert(cand.length === 2, 'two candidates');
    eqR(cand[0].ratio, 10, 'ratio x1');
    eqR(cand[1].ratio, '50/3', 'ratio x2');
    const mins = TB.minRatioColumns(T, 3);
    assert(mins.length === 1 && mins[0] === 0, 'x1 is the minimum');
    // book: if x2 entered, row-0 entry of x1 would become 80/3 > 0
    const cons = TB.row0AfterPivot(T, 3, 1);
    eqR(cons.after[0], '80/3', 'x1 entry if x2 entered');
    assert(cons.positive.length === 1 && cons.positive[0] === 0, 'only x1 becomes positive');
  });

  test('Section 6.2: tableaux (6.2) and (6.3) with the book\'s choices', () => {
    let T = TB.buildInitialTableau(sec62);
    T = TB.pivot(T, 3, 0);
    rowEq(T.rows[0], [0, -20, 0, 0, -10, 900], '(6.2) row0');
    rowEq(T.rows[1], [0, '-5/4', 1, 0, '-1/4', '-75/2'], '(6.2) row x3');
    rowEq(T.rows[2], [0, '-29/4', 0, 1, '3/4', '-165/2'], '(6.2) row x4');
    rowEq(T.rows[3], [1, '3/4', 0, 0, '-1/4', '45/2'], '(6.2) row x1');
    assert(T.basis.join(',') === '2,3,0', 'basis after 1st pivot');
    // book picks x3 (row 1) although x4 is more negative
    const mins = TB.minRatioColumns(T, 1);
    assert(mins.length === 1 && mins[0] === 1, 'x2 enters (16 < 40)');
    T = TB.pivot(T, 1, 1);
    rowEq(T.rows[0], [0, 0, -16, 0, -6, 1500], '(6.3) row0');
    rowEq(T.rows[1], [0, 1, '-4/5', 0, '1/5', 30], '(6.3) row x2');
    rowEq(T.rows[2], [0, 0, '-29/5', 1, '11/5', 135], '(6.3) row x4');
    rowEq(T.rows[3], [1, 0, '3/5', 0, '-2/5', 0], '(6.3) row x1');
    assert(TB.isPrimalFeasible(T) && TB.isDualFeasible(T), 'optimal');
    eqR(TB.objectiveValue(T), 1500, 'objective');
    const y = TB.dualSolution(T, sec62);
    rowEq(y, [16, 0, 6], 'dual y');
  });

  test('Section 6.2: most negative rule also reaches 1500', () => {
    const res = TB.solve(TB.buildInitialTableau(sec62));
    assert(res.status === 'optimal', res.status);
    eqR(TB.objectiveValue(res.final), 1500, 'objective');
    const x = TB.basicSolution(res.final);
    eqR(x[0], 0, 'x1');
    eqR(x[1], 30, 'x2');
  });

  test('Dual objective b.y equals RHS of row 0 at every iteration (Section 6.2)', () => {
    const res = TB.solve(TB.buildInitialTableau(sec62));
    [res.steps[0].before].concat(res.steps.map(s => s.after)).forEach((T, it) => {
      const y = TB.dualSolution(T, sec62);
      let by = R.ZERO;
      sec62.rows.forEach((row, i) => { by = by.add(row.b.mul(y[i])); });
      eqR(by, TB.rhs(T, 0), 'iteration ' + it);
      y.forEach(v => assert(!v.isNeg(), 'y >= 0 for >= constraints'));
    });
  });

  // ------------------------------------------------------------------ Section 6.2.1
  test('Section 6.2.1: pi4 leaves, then pi3; optimum 84 at pi = (2, 1)', () => {
    const p = book.find(q => q.id === 'sec6.2.1');
    let T = TB.buildInitialTableau(p);
    assert(T.names.join(',') === 'π1,π2,π3,π4', 'names ' + T.names);
    assert(TB.mostNegativeRow(T) === 2, 'pi4 row is most negative');
    let mins = TB.minRatioColumns(T, 2);
    assert(mins[0] === 0, 'pi1 enters (16 < 20)');
    T = TB.pivot(T, 2, 0);
    eqR(TB.rhs(T, 0), 80, 'objective 80');
    eqR(TB.rhs(T, 1), '-1/2', 'pi3 = -1/2');
    eqR(TB.rhs(T, 2), '5/2', 'pi1 = 5/2');
    const cand = TB.enteringCandidates(T, 1);
    eqR(cand.find(c => c.col === 1).ratio, 8, 'ratio pi2');
    eqR(cand.find(c => c.col === 3).ratio, 32, 'ratio pi4');
    mins = TB.minRatioColumns(T, 1);
    assert(mins[0] === 1, 'pi2 enters');
    T = TB.pivot(T, 1, 1);
    eqR(TB.rhs(T, 0), 84, 'objective 84');
    const v = TB.basicSolution(T);
    eqR(v[0], 2, 'pi1');
    eqR(v[1], 1, 'pi2');
    // primal (max 3x1 + 5x2) values = duals of this LP: x = (8, 12)
    rowEq(TB.dualSolution(T, p), [8, 12], 'duals give x = (8, 12)');
  });

  // ------------------------------------------------------------------ Problems 4, 5, 9
  test('Problem 4: first iteration (x5 leaves, x1 enters)', () => {
    const p = book.find(q => q.id === 'p6.4');
    const T = TB.buildInitialTableau(p);
    assert(TB.mostNegativeRow(T) === 2, 'x5 = -12 is most negative');
    const mins = TB.minRatioColumns(T, 2);
    assert(mins.length === 1 && mins[0] === 0, 'x1 enters: 20/3 < 32 < 45');
    const res = TB.solve(T);
    assert(res.status === 'optimal', res.status);
  });

  test('Problem 5: infeasible, certificate gives x1 <= -45', () => {
    const p = book.find(q => q.id === 'p6.5');
    const res = TB.solve(TB.buildInitialTableau(p));
    assert(res.status === 'infeasible', res.status);
    const cert = TB.infeasibilityCertificate(res.final, res.infeasibleRow);
    rowEq(cert.w, [2, 1], 'multipliers');
    rowEq(cert.coef, [1, 0], 'coefficients');
    eqR(cert.rhs, -45, 'rhs');
  });

  test('Problem 9: optimum 35 at x1 = 5; choosing x2 first takes 2 iterations', () => {
    const p = book.find(q => q.id === 'p6.9');
    const T0 = TB.buildInitialTableau(p);
    const res = TB.solve(T0);
    assert(res.status === 'optimal' && res.steps.length === 1, 'most negative: 1 iteration');
    eqR(TB.objectiveValue(res.final), 35, 'objective');
    const res2 = TB.solve(T0, { leaving: T => TB.negativeRows(T)[0] });
    assert(res2.status === 'optimal' && res2.steps.length === 2, 'first negative row: 2 iterations');
    eqR(TB.objectiveValue(res2.final), 35, 'objective (2)');
  });

  // ------------------------------------------------------------------ max problems and '=' rows
  test('max problem is converted to min -c.x and reports the max value', () => {
    const p = PB.makeProblem({ sense: 'max', c: [-2, -3], rows: [[[1, 1], '>=', 4], [[1, 0], '>=', 1]] });
    const res = TB.solve(TB.buildInitialTableau(p));
    assert(res.status === 'optimal', res.status);
    eqR(TB.objectiveValue(res.final), -8, 'max of -2x1-3x2 is -8 at (4, 0)');
  });

  test('"=" constraint is split into two rows', () => {
    const p = PB.makeProblem({ sense: 'min', c: [1, 2], rows: [[[1, 1], '=', 3]] });
    const T = TB.buildInitialTableau(p);
    assert(T.m === 2, 'two rows');
    const res = TB.solve(T);
    assert(res.status === 'optimal', res.status);
    eqR(TB.objectiveValue(res.final), 3, 'objective');
    eqR(TB.dualSolution(res.final, p)[0], 1, 'dual of the equality');
  });

  // ------------------------------------------------------------------ random generator
  test('random generator: dual feasible, primal infeasible, small numbers, requested outcome', () => {
    const rng = PB.seededRng(6661);
    [['optimal', 2, 2], ['optimal', 3, 3], ['infeasible', 2, 3], ['optimal', 3, 2]].forEach(([outcome, n, m]) => {
      const p = PB.randomProblem({ n, m, outcome, rng });
      assert(p !== null, 'generated ' + outcome + ' ' + n + 'x' + m);
      const T = TB.buildInitialTableau(p);
      assert(TB.isDualFeasible(T), 'dual feasible start');
      assert(!TB.isPrimalFeasible(T), 'primal infeasible start');
      const res = TB.solve(T);
      assert(res.status === outcome, 'outcome ' + res.status);
      res.steps.forEach(s => assert(PB.smallEntries(s.after, 8, 300), 'small entries'));
    });
  });

  // ------------------------------------------------------------------ geometry (plot.js)
  if (DS.Plot) {
    test('primal picture: after iteration 1 of Section 6.2, constraints (1) and (2) are violated', () => {
      const T0 = TB.buildInitialTableau(sec62);
      const T1 = TB.pivot(T0, 3, 0);
      const spec = DS.Plot.primalSpec(sec62, [T0, T1]);
      assert(spec.violated.join(',') === 'con-0,con-1', 'violated ' + spec.violated);
      assert(spec.points[1][0] === 22.5 && spec.points[1][1] === 0, 'point after iteration 1');
      const svg = DS.Plot.svg(spec);
      assert((svg.match(/class="cline/g) || []).length === 5, 'three constraint lines and two axes');
      assert(svg.indexOf('class="region"') > 0, 'feasible region drawn');
    });
    test('dual picture: Section 6.2.1 moves from y = (0, 0) to (0, 16)', () => {
      const p = book.find(q => q.id === 'sec6.2.1');
      const T0 = TB.buildInitialTableau(p);
      const T1 = TB.pivot(T0, 2, 0);
      const spec = DS.Plot.dualSpec(p, [T0, T1]);
      assert(spec !== null, 'dual spec exists');
      assert(spec.points[0].join(',') === '0,0', 'start ' + spec.points[0]);
      assert(spec.points[1].join(',') === '0,16', 'after iteration 1 ' + spec.points[1]);
      assert(spec.feas.every(Boolean), 'every iterate is dual feasible');
    });
    test('row of a basic slack links to its constraint line', () => {
      const T0 = TB.buildInitialTableau(sec62);
      assert(DS.Plot.lineKeyOfRow(T0, 3) === 'con-2', 'x5 row -> constraint 3');
      const T1 = TB.pivot(T0, 3, 0);
      assert(DS.Plot.lineKeyOfRow(T1, 3) === 'axis-0', 'x1 row -> axis x1 = 0');
    });
  }

  if (DS.Plot) {
    test('sparkline prints one label per point (thinned beyond 6 points, last always shown)', () => {
      const s = DS.Plot.sparkline([0, 900, 1500], ['0', '900', '1500']);
      assert((s.match(/class="spark-label/g) || []).length === 3, '3 labels');
      assert(s.indexOf('spark-label last') > 0 && s.indexOf('>1500</span>') > 0, 'last label');
      const one = DS.Plot.sparkline([7], ['7']);
      assert((one.match(/class="spark-label/g) || []).length === 1, 'single point');
      const many = DS.Plot.sparkline(Array.from({ length: 20 }, (_, i) => i), Array.from({ length: 20 }, (_, i) => String(i)));
      const count = (many.match(/class="spark-label/g) || []).length;
      assert(count <= 6 && many.indexOf('>19</span>') > 0, 'thinned to ' + count + ' with the last kept');
    });
  }

  test('every module is loaded (plot.js and walkthrough.js included)', () => {
    assert(!!DS.Plot, 'DS.Plot is missing: load js/plot.js before the tests');
    assert(!!DS.Walkthrough, 'DS.Walkthrough is missing: load js/walkthrough.js before the tests');
  });

  if (DS.Plot) {
    test('sparkline labels are never closer than the thinning step', () => {
      for (let n = 2; n <= 40; n++) {
        const shown = [];
        for (let i = 0; i < n; i++) if (DS.Plot.sparkLabelShown(i, n, 6)) shown.push(i);
        assert(shown[0] === 0 && shown[shown.length - 1] === n - 1, 'first and last shown for n = ' + n);
        assert(shown.length <= 6, n + ' points: ' + shown.length + ' labels');
        const k = n <= 6 ? 1 : Math.ceil((n - 1) / 5);
        for (let t = 1; t < shown.length; t++) assert(shown[t] - shown[t - 1] >= k, 'n = ' + n + ': labels ' + shown[t - 1] + ' and ' + shown[t]);
      }
    });
  }

  // ------------------------------------------------------------------ walkthrough timeline
  if (DS.Walkthrough) {
    const WT = DS.Walkthrough;
    test('walkthrough timeline for Section 6.2 with the book\'s choices', () => {
      const tl = WT.buildTimeline(sec62, [{ r: 3, k: 0 }, { r: 1, k: 1 }]);
      const kinds = tl.steps.map(s => s.kind).join(',');
      assert(kinds === 'problem,build,start,leave,enter,divide,clear,leave,enter,divide,clear,optimal', kinds);
      assert(tl.tableaux.length === 3, 'three basic solutions');
      const divide = tl.steps[5];
      rowEq(divide.T.rows[3], [1, '3/4', 0, 0, '-1/4', '45/2'], 'pivot row divided by -4');
      rowEq(divide.T.rows[1], [-1, -2, 1, 0, 0, -60], 'other rows unchanged in the divide step');
      assert(divide.T.basis[2] === 0, 'x1 labels the pivot row after dividing');
      eqR(TB.rhs(tl.steps[6].T, 0), 900, 'RHS of row 0 after iteration 1');
      eqR(TB.rhs(tl.steps[11].T, 0), 1500, 'optimal value');
      assert(tl.steps[6].point === 1 && tl.steps[10].point === 2 && tl.steps[3].point === 0, 'point index per step');
    });
    test('walkthrough rejects a pivot that fails the ratio test', () => {
      let message = '';
      try { WT.buildTimeline(sec62, [{ r: 2, k: 0 }]); } catch (e) { message = String(e && e.message); }
      assert(/fails the ratio test/.test(message), 'column x1 has a positive entry in row x4: ' + message);
    });
    test('walkthrough with default choices and with an infeasible LP', () => {
      const tl = WT.buildTimeline(sec62);
      assert(tl.steps[tl.steps.length - 1].kind === 'optimal', 'ends optimal');
      eqR(TB.rhs(tl.steps[tl.steps.length - 1].T, 0), 1500, 'same optimum');
      const p5 = book.find(q => q.id === 'p6.5');
      const t5 = WT.buildTimeline(p5);
      assert(t5.steps[t5.steps.length - 1].kind === 'infeasible', 'Problem 5 ends infeasible');
      assert(t5.status === 'infeasible' && tl.status === 'optimal', 'status ' + t5.status + ', ' + tl.status);
    });

    test('walkthrough stops when the start is not dual feasible, and needs no pivot when it is optimal', () => {
      const nd = PB.makeProblem({ sense: 'min', c: [1, -1], rows: [[[1, 1], '>=', 2]] });
      const a = WT.buildTimeline(nd);
      assert(a.status === 'not-dual-feasible' && a.steps.map(s => s.kind).join(',') === 'problem,build,start,cannot', a.steps.map(s => s.kind).join(','));
      const pf = PB.makeProblem({ sense: 'min', c: [1, 1], rows: [[[1, 1], '<=', 2]] });
      const b = WT.buildTimeline(pf);
      assert(b.status === 'optimal' && b.steps.map(s => s.kind).join(',') === 'problem,build,start,optimal', b.steps.map(s => s.kind).join(','));
    });

    // a DOM-free stand-in for DS.App.ui, enough for the narration text
    const ui = {
      fmt: q => q.toString().replace('-', '−'),
      varHTML: nm => { const m = String(nm).match(/^(\D+)(\d+)$/); return m ? m[1] + '<sub>' + m[2] + '</sub>' : String(nm); },
      rowLabel: (T, i) => (i === 0 ? T.names[0].replace(/\d+$/, '') + '0' : T.names[T.basis[i - 1]]),
      linearHTML: (coefs, names) => coefs.map((c, j) => (c.isZero() ? '' : c.toString() + names[j])).filter(Boolean).join(' + ') || '0',
    };
    const say = (problem, choices, pic) => {
      const tl = WT.buildTimeline(problem, choices);
      return { tl, text: tl.steps.map(s => WT.describe(s, { problem, tl, ui, pic: pic || { shown: true, region: true } })) };
    };

    test('narration of Section 6.2: start condition, the book\'s choice of x3, values after each pivot, optimum', () => {
      const r = say(sec62, [{ r: 3, k: 0 }, { r: 1, k: 1 }]);
      const t = r.text;
      assert(/dual feasible/.test(t[2].text) && /primal infeasible/.test(t[2].text) && /can start/.test(t[2].text), t[2].text);
      assert(/Section 6\.2 chooses/.test(t[7].text), 'iteration 2 names the book\'s choice: ' + t[7].text);
      assert(/rises from 0 to 900/.test(t[6].text) && /= \(45\/2, 0\)/.test(t[6].text), t[6].text);
      assert(/rises from 900 to 1500/.test(t[10].text) && /= \(0, 30\)/.test(t[10].text), t[10].text);
      assert(/minimum is 1500/.test(t[11].text) && /b&middot;y = 1500/.test(t[11].text), t[11].text);
    });

    test('narration: degenerate pivot "stays", max problem "maximum", picture sentences only with a picture', () => {
      const p5 = book.find(q => q.id === 'p6.5');
      const r5 = say(p5, null, { shown: true, region: false });
      const clears = r5.tl.steps.map((s, i) => [s, i]).filter(x => x[0].kind === 'clear').map(x => r5.text[x[1]].text);
      assert(clears.some(s => /stays at 20/.test(s)) && !clears.some(s => /rises from 20 to 20/.test(s)), clears.join(' | '));
      assert(/nothing is shaded/.test(r5.text[0].text), r5.text[0].text);
      const mx = PB.makeProblem({ sense: 'max', c: [-2, -3], rows: [[[1, 1], '>=', 4], [[1, 0], '>=', 1]] });
      const rm = say(mx);
      const last = rm.text[rm.text.length - 1].text;
      assert(/^Maximize/.test(rm.text[0].text) && /maximum is −8/.test(last) && /b&middot;y = −8/.test(last), last);
      // for a max problem the row-0 RHS is -b.y: b.y falls while the RHS rises
      const mclear = rm.tl.steps.map((s, i) => [s, i]).filter(x => x[0].kind === 'clear').map(x => rm.text[x[1]].text).join(' | ');
      assert(/b&middot;y falls to −8/.test(mclear) && !/never decreases/.test(mclear), mclear);
      const mxInf = PB.makeProblem({ sense: 'max', c: [-1, -1], rows: [[[1, 1], '>=', 20], [[-3, -2], '>=', 5]] });
      const ri = say(mxInf);
      const inf = ri.text[ri.text.length - 1].text;
      assert(ri.tl.status === 'infeasible' && /b&middot;y decreases without bound/.test(inf), inf);
      const p9 = book.find(q => q.id === 'p6.9');
      const r9 = say(p9, null, { shown: false, region: false });
      assert(r9.text.every(d => !/picture/.test(d.text)), 'no picture sentences without a picture');
      const cl9 = r9.tl.steps.map((s, i) => [s, i]).filter(x => x[0].kind === 'clear').map(x => r9.text[x[1]].text);
      assert(cl9.every(s => /moves to x<sub>1<\/sub> = 5/.test(s)), cl9.join(' | '));
      assert(/The only nonzero row-0 entry \(−7\) is &le; 0/.test(r9.text[2].text), r9.text[2].text);
    });

    test('narration names the book only on the book\'s path, and uses the problem\'s own variable symbol', () => {
      const alt = say(sec62, [{ r: 1, k: 1 }]);
      assert(alt.text.every(d => !/Section 6\.2 chooses/.test(d.text)), 'x3 first is not the book\'s choice');
      const pi = book.find(q => q.id === 'sec6.2.1');
      const rp = say(pi);
      assert(/c&middot;π = 0/.test(rp.text[1].text) && !/c&middot;x/.test(rp.text.map(d => d.text).join(' ')), rp.text[1].text);
    });

    test('dual objective b.y equals the optimal value in every book example', () => {
      book.forEach(p => {
        const tl = WT.buildTimeline(p);
        if (tl.status !== 'optimal') return;
        const T = tl.steps[tl.steps.length - 1].T;
        const y = TB.dualSolution(T, p);
        let by = R.ZERO;
        p.rows.forEach((row, i) => { by = by.add(row.b.mul(y[i])); });
        assert(by.eq(TB.objectiveValue(T)), p.id + ': b.y = ' + by + ', value ' + TB.objectiveValue(T));
      });
    });

    test('speech text and sentence splitting', () => {
      const s = WT.speechText;
      assert(s('x<sub>5</sub> = &minus;90 is negative') === 'x 5 equals minus 90 is negative', s('x<sub>5</sub> = &minus;90 is negative'));
      assert(s('&minus;165/2') === 'minus 165 over 2', s('&minus;165/2'));
      assert(s('The RHS of row 0') === 'The right-hand side of row 0', s('The RHS of row 0'));
      assert(s('|row-0 entry &divide; pivot-row entry|') === 'the absolute value of row 0 entry divided by pivot-row entry', s('|row-0 entry &divide; pivot-row entry|'));
      assert(s('c&middot;x &le; 0, the LP') === 'c dot x less than or equal to 0, the L P', s('c&middot;x &le; 0, the LP'));
      assert(s('40x<sub>1</sub> + 50x<sub>2</sub>') === '40 x 1 plus 50 x 2', s('40x<sub>1</sub> + 50x<sub>2</sub>'));
      assert(s('&minus;c<sub>j</sub> and π4') === 'minus c j and pi 4', s('&minus;c<sub>j</sub> and π4'));
      assert(s('Multiply every &ge; constraint; x &ge; 0') === 'Multiply every greater-than-or-equal constraint; x greater than or equal to 0', s('Multiply every &ge; constraint; x &ge; 0'));
    });

    test('every narrated sentence has a spoken version in plain words', () => {
      const cases = book.map(p => [p, p.id === 'sec6.2' ? [{ r: 3, k: 0 }, { r: 1, k: 1 }] : null]);
      cases.push([PB.makeProblem({ sense: 'max', c: [-2, -3], rows: [[[1, 1], '>=', 4], [[1, 0], '>=', 1]] }), null]);
      cases.push([PB.makeProblem({ sense: 'min', c: [1, -1], rows: [[[1, 1], '>=', 2]] }), null]);
      cases.push([PB.makeProblem({ sense: 'min', c: [1, 1], rows: [[[1, 1], '<=', 2], [[1, -1], '=', 1]] }), null]);
      cases.forEach(c => {
        const r = say(c[0], c[1]);
        r.text.forEach((d, i) => {
          assert(d.sentences.length > 0 && d.sayTitle, c[0].id + ' step ' + i + ': no sentences');
          d.sentences.forEach(x => {
            assert(x.html && x.say, c[0].id + ' step ' + i + ': empty sentence');
            assert(!/[−=<>≤≥|·÷×&]/.test(x.say), c[0].id + ' step ' + i + ' says symbols: ' + x.say);
          });
        });
      });
    });

    test('spoken narration of Section 6.2 sounds like an explanation, not a symbol read-out', () => {
      const r = say(sec62, [{ r: 3, k: 0 }, { r: 1, k: 1 }]);
      const spoken = i => r.text[i].sentences.map(x => x.say).join(' ');
      assert(/x 3, x 4, and x 5 are negative, with values minus 60, minus 15, and minus 90/.test(spoken(2)), spoken(2));
      assert(/x 5 is minus 90, which is negative, so x 5 leaves the basis/.test(spoken(3)), spoken(3));
      assert(/The book picks x 3 here instead/.test(spoken(7)), spoken(7));
      assert(/The smallest ratio is 10, for x 1\. So x 1 enters, and the pivot is minus 4\./.test(spoken(4)), spoken(4));
      assert(/moves to x 1 equals 45 over 2 and x 2 equals 0\./.test(spoken(6)) && /Two basic variables are still negative\./.test(spoken(6)), spoken(6));
      assert(/gives y equals 16, 0, and 6, and b dot y is 1500/.test(spoken(11)), spoken(11));
    });

    // with tools/dom-stub.js, js/app.js and js/narration-data.js loaded (see the command at the top)
    if (DS.App && DS.NarrationAudio) {
      test('recorded narration matches what every step says, in both number formats', () => {
        const NA = DS.NarrationAudio;
        const before = DS.App.state.settings.numFmt;
        ['frac', 'dec'].forEach(f => {
          DS.App.state.settings.numFmt = f;
          const tl = WT.buildTimeline(sec62, WT.BOOK_PIVOTS['sec6.2']);
          assert(NA.steps[f].length === tl.steps.length, f + ': ' + NA.steps[f].length + ' recordings for ' + tl.steps.length + ' steps');
          tl.steps.forEach((s, i) => {
            const d = WT.describe(s, { problem: sec62, tl, ui: DS.App.ui, pic: { shown: true, region: true } });
            const say = [d.sayTitle].concat(d.sentences.map(x => x.say));
            const r = NA.steps[f][i];
            assert(JSON.stringify(r.say) === JSON.stringify(say), f + ' step ' + (i + 1) + ' changed since it was recorded: run tools/make_narration.py');
            assert(r.times.length === d.sentences.length && r.times.every((t, k) => t[0] < t[1] && t[1] <= r.duration && (k === 0 || t[0] > r.times[k - 1][1])),
              f + ' step ' + (i + 1) + ': sentence times');
          });
        });
        DS.App.state.settings.numFmt = before;
      });
    }

    test('voices: natural ones first, robotic and non-English ones left out', () => {
      const fake = [
        { name: 'Samantha', lang: 'en-US', voiceURI: 'a' }, { name: 'Albert', lang: 'en-US', voiceURI: 'b' },
        { name: 'Google US English', lang: 'en-US', voiceURI: 'c', localService: false },
        { name: 'Microsoft Ava Online (Natural) - English (United States)', lang: 'en-US', voiceURI: 'd', localService: false },
        { name: 'Ava (Premium)', lang: 'en-US', voiceURI: 'e' }, { name: 'Daniel', lang: 'en-GB', voiceURI: 'f' },
        { name: 'Thomas', lang: 'fr-FR', voiceURI: 'g' }, { name: 'Grandma (English (US))', lang: 'en-US', voiceURI: 'h' },
      ];
      const order = WT.rankVoices(fake).map(x => x.voiceURI).join('');
      assert(order === 'edcaf', 'order ' + order);
    });
  }

  report('');
  report(passed + ' passed, ' + failed + ' failed');
  DS.testResults = { passed, failed, lines: out };
})(globalThis.DS = globalThis.DS || {});
