/*
 * Animated, narrated walkthrough of the dual simplex method on one example (Method section).
 *
 *   buildTimeline(problem, choices) -> { steps, tableaux, status }      pure; tested in tests/core.test.js
 *   describe(step, ctx)             -> { title, sayTitle, sentences, text }
 *                                      sentences[i] = { html, say }: the sentence on screen and the
 *                                      same sentence written to be spoken         pure given ctx.ui; tested
 *   speechText(html)                -> plain English for speech           pure; tested
 *   rankVoices(voices)              -> English voices, most natural first  pure; tested
 *   createPlayer(root, problem, choices) -> player                        DOM; needs DS.App.ui
 *
 * Each iteration is shown in four steps: choose the leaving row, run the ratio test, divide the pivot
 * row, clear the pivot column.  The picture moves the basic solution, and the level line through it,
 * with CSS transitions.  Play advances through the steps.  When the browser has a speech synthesizer
 * (Web Speech API) and the voice is on, each step is read aloud and the next step starts after the
 * reading ends; otherwise each step stays up for its reading time (about 200 words per minute).
 */
(function (DS) {
  'use strict';
  const TB = DS.Tableau;
  const R = DS.Rational;
  const MAX_ITER = 60;
  const ITER_KINDS = ['leave', 'enter', 'divide', 'clear'];

  // ------------------------------------------------------------------ timeline (pure)
  /**
   * choices[it] = { r, k } fixes the pivot of iteration it (validated); missing entries use the
   * most negative row and the first minimum-ratio column.
   * status: 'optimal' | 'infeasible' | 'not-dual-feasible' | 'iteration-limit'.
   */
  function buildTimeline(problem, choices) {
    const T0 = TB.buildInitialTableau(problem);
    const steps = [
      { kind: 'problem', T: null, point: null },
      { kind: 'build', T: T0, point: null },
      { kind: 'start', T: T0, point: 0 },
    ];
    const tableaux = [T0];
    if (!TB.isDualFeasible(T0)) {
      steps.push({ kind: 'cannot', T: T0, point: 0 });
      return { steps, tableaux, status: 'not-dual-feasible' };
    }
    let T = T0;
    for (let it = 0; it < MAX_ITER; it++) {
      if (TB.isPrimalFeasible(T)) break;
      const ch = choices && choices[it];
      const r = ch ? ch.r : TB.mostNegativeRow(T);
      if (!TB.rhs(T, r).isNeg()) throw new Error('walkthrough: row ' + r + ' is not negative in iteration ' + (it + 1));
      const mins = TB.minRatioColumns(T, r);
      steps.push({ kind: 'leave', T, r, it, point: it });
      if (!mins.length) {
        steps.push({ kind: 'infeasible', T, r, it, point: it });
        return { steps, tableaux, status: 'infeasible' };
      }
      const k = ch ? ch.k : mins[0];
      if (mins.indexOf(k) < 0) throw new Error('walkthrough: column ' + k + ' fails the ratio test in iteration ' + (it + 1));
      steps.push({ kind: 'enter', T, r, k, it, point: it });
      const p = T.rows[r][k];
      const basis = T.basis.slice();
      basis[r - 1] = k;
      const mid = Object.assign({}, T, { rows: T.rows.map((row, i) => (i === r ? row.map(v => v.div(p)) : row)), basis });
      steps.push({ kind: 'divide', T: mid, prev: T, r, k, it, point: it });
      const next = TB.pivot(T, r, k);
      steps.push({ kind: 'clear', T: next, prev: mid, from: T, r, k, it, point: it + 1 });
      tableaux.push(next);
      T = next;
    }
    if (!TB.isPrimalFeasible(T)) {
      steps.push({ kind: 'limit', T, point: tableaux.length - 1 });
      return { steps, tableaux, status: 'iteration-limit' };
    }
    steps.push({ kind: 'optimal', T, point: tableaux.length - 1 });
    return { steps, tableaux, status: 'optimal' };
  }

  // ------------------------------------------------------------------ narration text (pure)
  const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const numberWord = n => (n >= 0 && n <= 10 ? NUMBER_WORDS[n] : String(n));
  const capitalize = s => s.charAt(0).toUpperCase() + s.slice(1);

  // Section 6.2's own pivots (tableaux (6.1)-(6.3)): x5 leaves and x1 enters, then x3 leaves and x2 enters
  const BOOK_PIVOTS = { 'sec6.2': [{ r: 3, k: 0 }, { r: 1, k: 1 }] };

  /** True when iteration it removes row r and every earlier pivot of the timeline is the book's own. */
  function followsBook(ctx, it, r) {
    const bp = BOOK_PIVOTS[ctx.problem.id];
    if (!bp || it >= bp.length || bp[it].r !== r || !ctx.tl) return false;
    return ctx.tl.steps.every(s => s.kind !== 'clear' || s.it >= it || (s.r === bp[s.it].r && s.k === bp[s.it].k));
  }

  /** "a", "a and b", "a, b, and c" */
  function andList(items) {
    if (items.length <= 1) return items.join('');
    if (items.length === 2) return items[0] + ' and ' + items[1];
    return items.slice(0, -1).join(', ') + ', and ' + items[items.length - 1];
  }

  /**
   * Title and narration of one step.  Every sentence comes twice: html for the screen, and say, the
   * same content phrased to be spoken ("x 5 is minus 90, which is negative") instead of read symbol by
   * symbol.
   * ctx = { problem, tl, ui: { fmt, varHTML, rowLabel, linearHTML }, pic: { shown, region } }
   * pic says whether the picture is drawn and whether it has a shaded feasible region, so the text
   * only mentions what is on the screen.
   */
  function describe(step, ctx) {
    const p = ctx.problem;
    const ui = ctx.ui;
    const fmt = ui.fmt;
    const v = ui.varHTML;
    const T = step.T;
    const pic = ctx.pic || { shown: false, region: false };
    const names = p.c.map((_, j) => p.symbol + (j + 1));
    const isMax = p.sense === 'max';
    const sn = q => speechText(fmt(q)); // spoken number: "minus 75 over 2"
    const sv = nm => speechText(v(nm)); // spoken variable: "x 5"
    const cx = 'c&middot;' + p.symbol; // "c·x", or "c·π" for the Section 6.2.1 problem
    const cxSay = 'c dot ' + speechText(p.symbol);
    const sentences = [];
    const S = (html, say) => { sentences.push({ html, say }); };
    const iter = s => 'Iteration ' + (s.it + 1) + ': ';
    let title = '';
    let sayTitle = '';
    switch (step.kind) {
      case 'problem': {
        title = 'The problem';
        const obj = ui.linearHTML(p.c, names);
        const m = p.rows.length;
        const cons = ' constraint' + (m === 1 ? '' : 's');
        S((isMax ? 'Maximize ' : 'Minimize ') + obj + ' subject to ' + m + cons + ' and ' + (names.length === 1 ? v(names[0]) + ' &ge; 0' : 'every variable &ge; 0') + '.',
          'We ' + (isMax ? 'maximize ' : 'minimize ') + speechText(obj) + ', subject to ' + numberWord(m) + cons + ', with ' + (names.length === 1 ? sv(names[0]) : 'every variable') + ' at least zero.');
        if (isMax) S('The tableau solves the equivalent problem: minimize &minus;' + cx + '.', 'The tableau solves the equivalent problem of minimizing minus ' + cxSay + '.');
        if (pic.shown && pic.region) {
          S('In the picture, the shaded set is the feasible region and each numbered line is a constraint.', 'In the picture, the shaded area is the feasible region, and each numbered line is one constraint.');
        } else if (pic.shown) {
          S('In the picture, each numbered line is a constraint.', 'In the picture, each numbered line is one constraint.');
          S('No point satisfies all of them, so nothing is shaded.', 'No point satisfies all of them, so nothing is shaded.');
        }
        break;
      }
      case 'build': {
        title = 'Build the initial tableau';
        const types = p.rows.map(r => r.type);
        if (types.every(t => t === '>=')) {
          S('Multiply every &ge; constraint by &minus;1 and add a slack variable, so each row reads (row) + slack = RHS.',
            'First, multiply each greater-than-or-equal constraint by minus one and add a slack variable, so that every row reads: row plus slack equals right-hand side.');
        } else {
          const split = types.indexOf('=') >= 0;
          S('Write each constraint as a &le; row: multiply a &ge; row by &minus;1' + (split ? ', and split an = row into a &le; row and a &ge; row' : '') + '.',
            'First, write each constraint as a less-than-or-equal row: multiply a greater-than-or-equal row by minus one' + (split ? ', and split an equation into two rows' : '') + '.');
          S('Then add a slack variable, so each row reads (row) + slack = RHS.', 'Then add a slack variable, so that every row reads: row plus slack equals right-hand side.');
        }
        const x0 = v(ui.rowLabel(T, 0));
        if (isMax) {
          S('The tableau minimizes &minus;' + cx + ', so row 0 is ' + x0 + ' + ' + cx + ' = 0 and its entries are c<sub>j</sub>.',
            'Because the tableau minimizes minus ' + cxSay + ', row zero is ' + speechText(x0) + ' plus ' + cxSay + ' equals zero, and its entries are the costs themselves.');
        } else {
          S('Row 0 is ' + x0 + ' &minus; ' + cx + ' = 0, so its entries are &minus;c<sub>j</sub>.',
            'Row zero is the objective row, ' + speechText(x0) + ' minus ' + cxSay + ' equals zero, so its entries are the costs with their signs flipped.');
        }
        break;
      }
      case 'start': {
        title = 'Check the starting condition';
        const d = T.rows[0].slice(0, T.names.length);
        if (!TB.isDualFeasible(T)) {
          const pos = [];
          const posSay = [];
          d.forEach((q, j) => {
            if (!q.isPos()) return;
            pos.push(v(T.names[j]) + ': ' + fmt(q));
            posSay.push(sn(q) + ' under ' + sv(T.names[j]));
          });
          S('Row 0 has ' + (pos.length === 1 ? 'a positive entry (' : 'positive entries (') + pos.join(', ') + '), so this tableau is <b>not dual feasible</b>.',
            'Row zero has ' + (pos.length === 1 ? 'a positive entry, ' : 'positive entries, ') + andList(posSay) + ', so this tableau is not dual feasible.');
          S('The dual simplex method needs a dual feasible start, so it cannot begin here.', 'The dual simplex method needs a dual feasible start, so it cannot begin here.');
          break;
        }
        const nz = d.filter(q => !q.isZero());
        const row0 = !nz.length ? 'Every row-0 entry is 0'
          : nz.length === 1 ? 'The only nonzero row-0 entry (' + fmt(nz[0]) + ') is &le; 0'
            : 'Row 0 entries (' + nz.map(fmt).join(', ') + ') are all &le; 0';
        const row0Say = !nz.length ? 'Every row-zero entry is zero'
          : nz.length === 1 ? 'The only nonzero row-zero entry, ' + sn(nz[0]) + ', is at most zero'
            : 'The row-zero entries, ' + andList(nz.map(sn)) + ', are all at most zero';
        if (TB.isPrimalFeasible(T)) {
          S(row0 + ', and every basic variable is &ge; 0.', row0Say + ', and every basic variable is at least zero.');
          S('The tableau is primal and dual feasible, so it is already optimal and no pivot is needed.', 'So the tableau is already optimal, and no pivot is needed.');
          break;
        }
        const neg = TB.negativeRows(T);
        const one = neg.length === 1;
        S(row0 + ': the tableau is <b>dual feasible</b>.', row0Say + ', so the tableau is dual feasible.');
        S('The basic variable' + (one ? ' ' : 's ') + neg.map(i => v(ui.rowLabel(T, i)) + ' = ' + fmt(TB.rhs(T, i))).join(', ') + (one ? ' is' : ' are') + ' negative: it is <b>primal infeasible</b>.',
          'But the basic variable' + (one ? ' ' : 's ') + andList(neg.map(i => sv(ui.rowLabel(T, i)))) + (one ? ' is negative, with value ' : ' are negative, with values ') +
            andList(neg.map(i => sn(TB.rhs(T, i)))) + ', so the basic solution is primal infeasible.');
        if (pic.shown) S('The basic solution violates the constraints drawn in red.', 'In the picture, the constraints it violates are drawn in red.');
        S('So the dual simplex method can start.', 'This is exactly the situation where the dual simplex method can start.');
        break;
      }
      case 'leave': {
        title = iter(step) + 'choose the leaving variable';
        const labN = ui.rowLabel(T, step.r);
        const val = TB.rhs(T, step.r);
        const most = TB.mostNegativeRow(T);
        const mostN = ui.rowLabel(T, most);
        const mostV = TB.rhs(T, most);
        S(v(labN) + ' = ' + fmt(val) + ' is negative, so ' + v(labN) + ' leaves the basis and its row is the pivot row.',
          sv(labN) + ' is ' + sn(val) + ', which is negative, so ' + sv(labN) + ' leaves the basis, and its row becomes the pivot row.');
        if (mostV.eq(val)) {
          S('It is the most negative basic variable.', 'It is the most negative basic variable.');
        } else if (followsBook(ctx, step.it, step.r)) {
          S('The most negative is ' + v(mostN) + ' = ' + fmt(mostV) + '.', 'The most negative one is ' + sv(mostN) + ', at ' + sn(mostV) + '.');
          S('Section 6.2 chooses ' + v(labN) + ' here; any negative basic variable is a valid choice.', 'The book picks ' + sv(labN) + ' here instead, and any negative basic variable is a valid choice.');
        } else {
          S('The most negative is ' + v(mostN) + ' = ' + fmt(mostV) + ', but any negative basic variable is a valid choice.',
            'The most negative one is ' + sv(mostN) + ', at ' + sn(mostV) + ', but any negative basic variable is a valid choice.');
        }
        if (pic.shown) S('In the picture, its line is highlighted.', 'In the picture, its line is highlighted.');
        break;
      }
      case 'enter': {
        title = iter(step) + 'ratio test';
        const labN = ui.rowLabel(T, step.r);
        const a = T.rows[step.r][step.k];
        const ratio = T.rows[0][step.k].div(a);
        const kN = T.names[step.k];
        const ties = TB.minRatioColumns(T, step.r).filter(j => j !== step.k).map(j => T.names[j]);
        S('Only negative entries of row ' + v(labN) + ' can be pivot terms.', 'Only the negative entries of row ' + sv(labN) + ' can be pivots.');
        S('Compare the ratios |row-0 entry &divide; pivot-row entry|: the minimum is ' + fmt(ratio) + ' for ' + v(kN) +
            (ties.length ? ' (tied with ' + ties.map(v).join(', ') + '; any tied column is valid)' : '') + ', so ' + v(kN) + ' enters and the pivot term is ' + fmt(a) + '.',
          'For each of them, divide the row-zero entry by the pivot-row entry and ignore the sign. The smallest ratio is ' + sn(ratio) + ', for ' + sv(kN) +
            (ties.length ? ', tied with ' + andList(ties.map(sv)) + ', and any tied column is valid' : '') + '. So ' + sv(kN) + ' enters, and the pivot is ' + sn(a) + '.');
        S('A larger ratio would make a row-0 entry positive.', 'Choosing a larger ratio would make some row-zero entry positive.');
        break;
      }
      case 'divide': {
        title = iter(step) + 'divide the pivot row';
        const a = step.prev.rows[step.r][step.k];
        const kN = T.names[step.k];
        const oldN = ui.rowLabel(step.prev, step.r);
        const val = TB.rhs(T, step.r);
        S('Divide row ' + v(oldN) + ' by the pivot term ' + fmt(a) + '.', 'Divide row ' + sv(oldN) + ' by the pivot, ' + sn(a) + '.');
        S('The pivot entry becomes 1, so ' + v(kN) + ' is now basic in this row with value ' + fmt(val) + '.',
          'The pivot entry becomes one, so ' + sv(kN) + ' is now basic in this row, with value ' + sn(val) + '.');
        break;
      }
      case 'clear': {
        title = iter(step) + 'clear the pivot column';
        const z0 = TB.rhs(step.from, 0);
        const z1 = TB.rhs(T, 0);
        const kN = T.names[step.k];
        const x = TB.basicSolution(T).slice(0, T.n);
        const negs = TB.negativeRows(T).length;
        S('Subtract multiples of the new row ' + v(kN) + ' so that column ' + v(kN) + ' has 0 in every other row.',
          'Now subtract multiples of the new ' + sv(kN) + ' row, so that column ' + sv(kN) + ' is zero in every other row.');
        if (z1.eq(z0)) {
          S('The RHS of row 0 stays at ' + fmt(z0) + ', because the entering column had row-0 entry 0 (a dual degenerate pivot).',
            'The right-hand side of row zero stays at ' + sn(z0) + ', because the entering column had a zero in row zero. This is a dual degenerate pivot.');
        } else if (isMax) {
          // the tableau minimizes -c.x: its row-0 RHS is -b.y for the y of the max problem
          S('The RHS of row 0 rises from ' + fmt(z0) + ' to ' + fmt(z1) + '.', 'The right-hand side of row zero rises from ' + sn(z0) + ' to ' + sn(z1) + '.');
          S('For a maximize problem it equals &minus;b&middot;y, so the dual objective b&middot;y falls to ' + fmt(z1.neg()) + '; it never increases.',
            'For a maximize problem it equals minus b dot y, so the dual objective falls to ' + sn(z1.neg()) + ', and it never goes up.');
        } else {
          S('The RHS of row 0 rises from ' + fmt(z0) + ' to ' + fmt(z1) + '.', 'The right-hand side of row zero rises from ' + sn(z0) + ' to ' + sn(z1) + '.');
          S('It is the dual objective, and it never decreases.', 'That is the dual objective, and it never goes down.');
        }
        const point = names.length === 1 ? v(names[0]) + ' = ' + fmt(x[0]) : '(' + names.map(v).join(', ') + ') = (' + x.map(fmt).join(', ') + ')';
        S('The basic solution moves to ' + point + '.', 'The basic solution moves to ' + andList(names.map((nm, j) => sv(nm) + ' equals ' + sn(x[j]))) + '.');
        if (negs) S(negs + ' basic variable' + (negs === 1 ? ' is' : 's are') + ' still negative.', capitalize(numberWord(negs)) + ' basic variable' + (negs === 1 ? ' is' : 's are') + ' still negative.');
        else S('Every basic variable is now &ge; 0.', 'Every basic variable is now nonnegative.');
        break;
      }
      case 'optimal': {
        title = 'Optimal';
        const x = TB.basicSolution(T);
        const y = TB.dualSolution(T, p);
        let by = R.ZERO;
        p.rows.forEach((row, i) => { by = by.add(row.b.mul(y[i])); });
        const none = ctx.tl && ctx.tl.tableaux.length === 1;
        const val = TB.objectiveValue(T);
        S('Every basic variable is &ge; 0 and every row-0 entry is &le; 0, so the tableau is primal and dual feasible: it is optimal' + (none ? ' without any pivot' : '') + '.',
          'Every basic variable is now nonnegative, and every row-zero entry is at most zero, so the tableau is both primal and dual feasible. It is optimal' + (none ? ', without a single pivot' : '') + '.');
        S('The ' + (isMax ? 'maximum' : 'minimum') + ' is ' + fmt(val) + ' at ' + names.map((nm, j) => v(nm) + ' = ' + fmt(x[j])).join(', ') + '.',
          'The ' + (isMax ? 'maximum' : 'minimum') + ' is ' + sn(val) + ', at ' + andList(names.map((nm, j) => sv(nm) + ' equals ' + sn(x[j]))) + '.');
        S('The dual solution y = (' + y.map(fmt).join(', ') + ') read from row 0 gives b&middot;y = ' + fmt(by) + ', the same value.',
          'Reading the dual solution from row zero gives y equals ' + andList(y.map(sn)) + ', and b dot y is ' + sn(by) + ', the same value.');
        break;
      }
      case 'infeasible': {
        title = 'The LP is infeasible';
        sayTitle = 'The linear program is infeasible';
        const labN = ui.rowLabel(T, step.r);
        const eq = ui.linearHTML(T.rows[step.r].slice(0, T.names.length), T.names);
        const rhs = TB.rhs(T, step.r);
        S('Row ' + v(labN) + ' has a negative RHS and no negative entry.', 'Row ' + sv(labN) + ' has a negative right-hand side and no negative entry.');
        // the dual of a max problem is min b.y, so along the ray b.y decreases without bound
        const way = isMax ? 'decreases' : 'grows';
        S('It reads ' + eq + ' = ' + fmt(rhs) + ', and no ' + p.symbol + ' &ge; 0 satisfies it, so the LP is infeasible.',
          'Its equation says ' + speechText(eq) + ' equals ' + sn(rhs) + ', and no nonnegative ' + speechText(p.symbol) + ' can satisfy that, so the linear program is infeasible.');
        S('In the dual LP, this row gives a direction along which b&middot;y ' + way + ' without bound.', 'In the dual, this row gives a direction along which b dot y ' + way + ' without bound.');
        break;
      }
      case 'cannot':
        title = 'The method cannot start';
        S('The starting tableau is not dual feasible, so the dual simplex method does not apply.', 'The starting tableau is not dual feasible, so the dual simplex method does not apply.');
        S('Use the primal simplex method of Chapter 5 instead.', 'Use the primal simplex method of Chapter 5 instead.');
        break;
      case 'limit':
      default:
        title = 'Iteration limit';
        S('The walkthrough stopped after ' + MAX_ITER + ' iterations while some basic variable was still negative.',
          'The walkthrough stopped after ' + MAX_ITER + ' iterations, while some basic variable was still negative.');
        break;
    }
    return { title, sayTitle: sayTitle || speechText(title), sentences, text: sentences.map(s => s.html).join(' ') };
  }

  const ENTITIES = {
    minus: '−', le: '≤', ge: '≥', lt: '<', gt: '>', middot: '·', times: '×', divide: '÷', rarr: '→',
    amp: ' and ', nbsp: ' ', ldquo: '', rdquo: '', lsquo: '', rsquo: "'", hellip: '.', ndash: ' to ', mdash: ', ', quot: '', apos: "'",
  };
  const SAY = [
    ['−', ' minus '], ['≤', ' less than or equal to '], ['≥', ' greater than or equal to '], ['<', ' less than '], ['>', ' greater than '],
    ['·', ' dot '], ['×', ' times '], ['÷', ' divided by '], ['→', ' becomes '], ['=', ' equals '], ['+', ' plus '], ['π', ' pi '],
  ];

  /** HTML math -> plain English for a speech synthesizer ("x<sub>5</sub> = &minus;75/2" -> "x 5 equals minus 75 over 2"). */
  function speechText(html) {
    let s = String(html);
    s = s.replace(/<sub>([^<]*)<\/sub>/gi, (m, t) => ' ' + (/^\d+$/.test(t) ? t : t.split('').join(' ')) + ' ');
    s = s.replace(/<[^>]*>/g, '');
    s = s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return isFinite(code) ? String.fromCharCode(code) : ' ';
      }
      return Object.prototype.hasOwnProperty.call(ENTITIES, e.toLowerCase()) ? ENTITIES[e.toLowerCase()] : ' ';
    });
    s = s.replace(/(^|[^A-Za-z])([A-Za-zπ])(\d+)/g, '$1$2 $3'); // plain-text variable names: x5 -> x 5
    s = s.replace(/(\d)([A-Za-zπ])/g, '$1 $2'); // coefficient and variable: 40x 1 -> 40 x 1
    s = s.replace(/\|([^|]+)\|/g, ' the absolute value of $1 ');
    s = s.replace(/(\d)\s*\/\s*(\d)/g, '$1 over $2');
    s = s.replace(/([A-Za-z])-(\d)/g, '$1 $2'); // row-0 -> row 0
    s = s.replace(/\bRHS\b/g, 'right-hand side');
    s = s.replace(/\bLPs?\b/g, m => (m === 'LPs' ? 'L Ps' : 'L P'));
    // a relation used as an adjective ("every ≥ constraint") is read as one word
    s = s.replace(/≥(?=\s*[A-Za-z])/g, ' greater-than-or-equal ').replace(/≤(?=\s*[A-Za-z])/g, ' less-than-or-equal ');
    SAY.forEach(pair => { s = s.split(pair[0]).join(pair[1]); });
    return s.replace(/\s+/g, ' ').replace(/\s+([,.;:!?)])/g, '$1').replace(/\(\s+/g, '(').trim();
  }

  function wordCount(s) {
    const t = String(s).trim();
    return t ? t.split(/\s+/).length : 0;
  }

  // ------------------------------------------------------------------ voices (pure)
  // macOS novelty voices and the Eloquence voices sound robotic; they are never offered
  const ROBOTIC = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Ralph|Kathy|Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)\b/i;
  const GOOD_NAMES = /^(Ava|Zoe|Evan|Nathan|Allison|Susan|Tom|Joelle|Noelle|Samantha|Daniel|Karen|Moira|Serena|Kate|Oliver|Arthur|Martha|Catherine|Gordon|Aaron|Nicky|Fiona|Lee|Tessa|Veena|Rishi)\b/i;

  /** Higher = more natural.  -Infinity: not English, or a robotic voice. */
  function voiceScore(x) {
    const n = x.name || '';
    if (!/^en([-_]|$)/i.test(x.lang || '') || ROBOTIC.test(n)) return -Infinity;
    let s = 0;
    if (/Natural|Neural/i.test(n)) s += 100; // Edge: "Microsoft Ava Online (Natural) - English (United States)"
    if (/Premium/i.test(n)) s += 90; // macOS and iOS downloadable voices
    if (/Enhanced/i.test(n)) s += 70;
    if (/^Google/i.test(n)) s += 60; // Chrome's online voices
    if (GOOD_NAMES.test(n)) s += 20;
    if (/^en[-_]US/i.test(x.lang)) s += 8;
    else if (/^en[-_]GB/i.test(x.lang)) s += 6;
    return s;
  }

  /** English voices that are not robotic, most natural first. */
  function rankVoices(list) {
    return (list || []).filter(x => voiceScore(x) > -Infinity)
      .sort((a, b) => voiceScore(b) - voiceScore(a) || String(a.name).localeCompare(String(b.name)));
  }

  // ------------------------------------------------------------------ player (browser only)
  const STEP_LABEL = {
    problem: 'LP', build: 'Build', start: 'Start', leave: 'Leave', enter: 'Enter', divide: 'Divide', clear: 'Clear',
    optimal: 'Optimal', infeasible: 'Infeasible', cannot: 'Stop', limit: 'Limit',
  };
  const RATES = [0.8, 1, 1.2, 1.4];
  // v2: the recorded voice became the default, so choices saved for the browser voices start over
  const PREF_KEY = 'dual-simplex-practice.narration.v2';
  const RECORDED = 'recorded'; // voice-picker value of the recorded narration
  const MIN_STEP = 2600; // ms: picture transitions take 1 s and the cell flashes up to 2.5 s
  const CHUNK_CHARS = 200; // online voices: at most about 12 s per utterance at 1x

  function createPlayer(root, problem, choices) {
    const ui = DS.App.ui;
    const fmt = ui.fmt;
    const v = ui.varHTML;
    const tl = buildTimeline(problem, choices);
    const steps = tl.steps;
    const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const $ = sel => root.querySelector(sel);
    const el = {
      count: $('[data-wt="count"]'), title: $('[data-wt="title"]'), table: $('[data-wt="table"]'), extra: $('[data-wt="extra"]'),
      text: $('[data-wt="text"]'), bar: $('[data-wt="bar"]'), timeline: $('[data-wt="timeline"]'), plot: $('[data-wt="plot"]'),
      prev: $('[data-wt="prev"]'), next: $('[data-wt="next"]'), play: $('[data-wt="play"]'), voice: $('[data-wt="voice"]'),
      rate: $('[data-wt="rate"]'), note: $('[data-wt="note"]'), voicePick: $('[data-wt="voicepick"]'), voicePickWrap: $('[data-wt="voicepick-wrap"]'),
    };
    const now = () => (window.performance && performance.now ? performance.now() : Date.now());

    let idx = 0;
    let cur = { title: '', sayTitle: '', sentences: [] };

    // ---------- picture: static base + overlay that the steps move
    const hasPicture = problem.c.length === 2;
    const pts = tl.tableaux.map(T => { const x = TB.basicSolution(T); return [x[0].toNumber(), x.length > 1 ? x[1].toNumber() : 0]; });
    // the tableau minimizes cMin.x (= -c.x for a max problem), and RHS of row 0 = cMin.x at the basic solution
    const cMin = problem.c.map(q => (problem.sense === 'max' ? -q.toNumber() : q.toNumber()));
    const c2 = cMin.reduce((s, q) => s + q * q, 0);
    const pic = { shown: false, region: false };
    const ctx = { problem, tl, ui, pic };
    let L = null;
    let zRef = 0;

    function plotSize() {
      const w = Math.round(Math.max(300, Math.min(600, el.plot.clientWidth || 560)));
      return { w, h: Math.round(w * (w < 440 ? 0.84 : 0.77)) };
    }

    function buildPicture() {
      if (!hasPicture) {
        el.plot.innerHTML = '<div class="plot-empty">The picture needs a problem with two variables.</div>';
        return;
      }
      const spec = DS.Plot.primalSpec(problem, [tl.tableaux[0]]);
      spec.points = [];
      spec.feas = [];
      spec.levels = [];
      spec.violated = [];
      spec.windowPoints = pts;
      L = DS.Plot.layout(spec, plotSize());
      spec.overlay = overlay(L, pts);
      el.plot.innerHTML = DS.Plot.svg(spec, null, L);
      pic.shown = true;
      pic.region = !!el.plot.querySelector('.region, .region-line');
    }

    function overlay(Lay, P) {
      const cx = (Lay.box[0] + Lay.box[1]) / 2;
      const cy = (Lay.box[2] + Lay.box[3]) / 2;
      zRef = cMin[0] * cx + cMin[1] * cy;
      // screen direction of the level line {cMin.x = z}: data direction (cMin2, -cMin1)
      let ux = cMin[1] * Lay.sx;
      let uy = cMin[0] * Lay.sy;
      const n = Math.hypot(ux, uy) || 1;
      ux /= n;
      uy /= n;
      const big = (Lay.W + Lay.H) * 3;
      const X0 = Lay.X(cx);
      const Y0 = Lay.Y(cy);
      let s = '<g class="wt-layer">';
      if (c2 > 0) {
        s += '<g clip-path="url(#' + Lay.id + '-clip)"><line class="wt-level" x1="' + (X0 - ux * big).toFixed(1) + '" y1="' + (Y0 - uy * big).toFixed(1) + '" x2="' + (X0 + ux * big).toFixed(1) + '" y2="' + (Y0 + uy * big).toFixed(1) + '"/></g>';
      }
      for (let i = 1; i < P.length; i++) {
        const ax = Lay.X(P[i - 1][0]);
        const ay = Lay.Y(P[i - 1][1]);
        const bx = Lay.X(P[i][0]);
        const by = Lay.Y(P[i][1]);
        const len = Math.max(1, Math.hypot(bx - ax, by - ay)).toFixed(1);
        s += '<line class="wt-seg" data-seg="' + i + '" x1="' + ax.toFixed(1) + '" y1="' + ay.toFixed(1) + '" x2="' + bx.toFixed(1) + '" y2="' + by.toFixed(1) + '" style="stroke-dasharray:' + len + ';stroke-dashoffset:' + len + '" data-len="' + len + '"/>';
      }
      P.forEach((q, i) => {
        s += '<circle class="wt-ghost" data-pt="' + i + '" cx="' + Lay.X(q[0]).toFixed(1) + '" cy="' + Lay.Y(q[1]).toFixed(1) + '" r="4.5"/>';
        s += '<text class="wt-ptlabel" data-pt="' + i + '" x="' + (Lay.X(q[0]) + 9).toFixed(1) + '" y="' + (Lay.Y(q[1]) - 9).toFixed(1) + '">' + i + '</text>';
      });
      s += '<g class="wt-mover"><circle class="wt-halo" r="7"/><circle class="wt-dot" r="6.5"/></g>';
      s += '<text class="wt-z" x="' + (Lay.W - Lay.pad.r - 8) + '" y="' + (Lay.pad.t + 18) + '" text-anchor="end"></text>';
      return s + '</g>';
    }

    /** Translation that moves the level line from {cMin.x = zRef} to {cMin.x = RHS of row 0 of T}. */
    function levelTransform(T) {
      const dz = TB.rhs(T, 0).toNumber() - zRef;
      const dx = cMin[0] * dz / c2 * L.sx;
      const dy = -cMin[1] * dz / c2 * L.sy;
      return 'translate(' + dx.toFixed(2) + 'px,' + dy.toFixed(2) + 'px)';
    }

    function drawPicture(step, instant) {
      if (!L) return;
      const svg = el.plot.querySelector('svg');
      if (!svg) return;
      if (instant) svg.classList.add('wt-instant');
      const pIdx = step.point;
      const T = pIdx === null ? null : tl.tableaux[pIdx];
      const violated = T ? DS.Plot.violatedKeys(problem, T) : [];
      const hl = (step.kind === 'leave' || step.kind === 'enter' || step.kind === 'divide' || step.kind === 'infeasible')
        ? DS.Plot.lineKeyOfRow(step.kind === 'divide' ? step.prev : step.T, step.r) : null;
      svg.querySelectorAll('[data-line]').forEach(e => {
        const key = e.getAttribute('data-line');
        e.classList.toggle('violated', violated.indexOf(key) >= 0);
        e.classList.toggle('hl', key === hl);
      });
      svg.querySelectorAll('.wt-seg').forEach(e => {
        const i = parseInt(e.getAttribute('data-seg'), 10);
        const on = pIdx !== null && i <= pIdx;
        e.style.strokeDashoffset = on ? '0' : e.getAttribute('data-len');
        if (on) e.setAttribute('marker-end', 'url(#' + L.id + '-arr)');
        else e.removeAttribute('marker-end');
      });
      svg.querySelectorAll('[data-pt]').forEach(e => {
        const i = parseInt(e.getAttribute('data-pt'), 10);
        // earlier points stay as hollow markers; the number label is shown for the current point too
        const visible = e.tagName.toLowerCase() === 'text' ? i <= pIdx : i < pIdx;
        e.classList.toggle('on', pIdx !== null && visible);
      });
      const mover = svg.querySelector('.wt-mover');
      const p = pts[T ? pIdx : 0];
      mover.style.transform = 'translate(' + L.X(p[0]).toFixed(1) + 'px,' + L.Y(p[1]).toFixed(1) + 'px)';
      mover.classList.toggle('on', !!T);
      if (T) mover.classList.toggle('feasible', TB.isPrimalFeasible(T));
      const level = svg.querySelector('.wt-level');
      const z = svg.querySelector('.wt-z');
      if (level) {
        // while hidden (problem and build steps) the line already waits at the start level, so it never slides in
        level.style.transform = levelTransform(T || tl.tableaux[0]);
        level.classList.toggle('on', !!T);
      }
      z.textContent = T ? 'c·' + problem.symbol + ' = ' + fmt(TB.objectiveValue(T)) : '';
      svg.classList.toggle('wt-intro', step.kind === 'problem');
      if (instant) {
        void svg.getBoundingClientRect(); // apply the new positions before transitions come back
        svg.classList.remove('wt-instant');
      }
    }

    // ---------- tableau pane
    function opsList(step) {
      const T = step.prev;
      const k = step.k;
      const items = [];
      for (let i = 0; i <= T.m; i++) {
        if (i === step.r) continue;
        const f = T.rows[i][k];
        const lab = v(ui.rowLabel(T, i));
        if (f.isZero()) items.push('<li>Row ' + lab + ' has 0 in column ' + v(T.names[k]) + ': unchanged.</li>');
        else items.push('<li>Row ' + lab + ' &minus; (' + fmt(f) + ') &times; row ' + v(T.names[k]) + '</li>');
      }
      return '<ol class="wt-ops">' + items.join('') + '</ol>';
    }

    function buildList() {
      const T0 = tl.tableaux[0];
      const names = problem.c.map((_, j) => problem.symbol + (j + 1));
      let h = '<ol class="wt-ops">';
      T0.slackInfo.forEach((info, i) => {
        const row = problem.rows[info.origin];
        const rel = row.type === '<=' ? '&le;' : (row.type === '>=' ? '&ge;' : '=');
        const lhs = ui.linearHTML(T0.rows[i + 1].slice(0, T0.n), names) + ' + ' + v(T0.names[T0.n + i]);
        h += '<li>(' + (info.origin + 1) + ') ' + ui.linearHTML(row.a, names) + ' ' + rel + ' ' + fmt(row.b) + ' &rarr; ' + lhs + ' = ' + fmt(TB.rhs(T0, i + 1)) + '</li>';
      });
      return h + '</ol>';
    }

    function visuals(step) {
      const T = step.T;
      switch (step.kind) {
        case 'problem':
          return { table: ui.lpHTML(problem, true) + (problem.source ? '<p class="wt-source">Source: ' + ui.esc(problem.source) + '</p>' : ''), extra: '' };
        case 'build': return { table: ui.tableauHTML(T, { rowFade: !reduceMotion }), extra: buildList() };
        case 'start': return { table: ui.tableauHTML(T, { markRow0: true, markRhs: true }), extra: '' };
        case 'leave': return { table: ui.tableauHTML(T, { pivotRow: step.r, markRhs: true }), extra: '' };
        case 'enter': return { table: ui.tableauHTML(T, { pivotRow: step.r, pivotCol: step.k }), extra: ui.ratioBarsHTML(T, step.r) };
        case 'divide': return { table: ui.tableauHTML(T, { pivotRow: step.r, pivotCol: step.k, changedFrom: step.prev, newLabelRow: step.r }), extra: '' };
        case 'clear': return { table: ui.tableauHTML(T, { pivotCol: step.k, changedFrom: step.prev, staggerChanged: true, markRhs: true }), extra: opsList(step) };
        case 'optimal': {
          const names = problem.c.map((_, j) => problem.symbol + (j + 1));
          const x = TB.basicSolution(T);
          const y = TB.dualSolution(T, problem);
          return {
            table: ui.tableauHTML(T, { markRow0: true, markRhs: true }),
            extra: '<div class="chips"><span class="chip">' + names.map((nm, j) => v(nm) + ' = ' + fmt(x[j])).join(', ') + '</span><span class="chip">c&middot;' + problem.symbol + ' = ' + fmt(TB.objectiveValue(T)) + '</span><span class="chip">y = (' + y.map(fmt).join(', ') + ')</span></div>',
          };
        }
        case 'infeasible': return { table: ui.tableauHTML(T, { pivotRow: step.r, markRhs: true }), extra: '' };
        case 'cannot': return { table: ui.tableauHTML(T, { markRow0: true }), extra: '' };
        case 'limit':
        default: return { table: ui.tableauHTML(T, { markRhs: true }), extra: '' };
      }
    }

    // ---------- voice: Web Speech API
    const synth = window.speechSynthesis && typeof window.SpeechSynthesisUtterance === 'function' ? window.speechSynthesis : null;
    const prefs = { voice: true, rate: 1, voiceURI: '' };
    try {
      const s = JSON.parse(localStorage.getItem(PREF_KEY) || 'null');
      if (s && typeof s.voice === 'boolean') prefs.voice = s.voice;
      if (s && RATES.indexOf(s.rate) >= 0) prefs.rate = s.rate;
      if (s && typeof s.voiceURI === 'string') prefs.voiceURI = s.voiceURI;
    } catch (e) { /* storage unavailable: defaults */ }
    const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* ignore */ } };

    // recorded narration (js/narration-data.js): the same voice on every browser and device
    const REC = DS.NarrationAudio && DS.NarrationAudio.problem === problem.id ? DS.NarrationAudio : null;
    let audioEl = null; // one element for every step, so a browser that unlocked it on Play keeps it unlocked
    let preloadEl = null;
    let raf = 0;

    let voices = []; // English voices of this browser, most natural first
    let voice = null; // the browser voice used when the recording is not
    let recorded = false; // true: steps are played from the recording
    let speakGen = 0; // bumped by every stop; callbacks of older readings compare against it and return
    let live = []; // utterances in flight (Chrome drops the events of garbage-collected utterances)
    let curMarked = []; // sentences highlighted while they are read
    let armed = false; // set by the first Play: after that, steps chosen by hand are read aloud too
    const canSpeak = () => !!(REC || synth);

    function voiceLabel(x) {
      return String(x.name).replace(/\s*-\s*English\b.*$/i, '') + ' · ' + x.lang;
    }

    /** Re-read the browser's voice list (it fills in asynchronously); keep the saved choice, else the recording, else the most natural browser voice. */
    function refreshVoices() {
      voices = synth ? rankVoices(synth.getVoices()) : [];
      const saved = voices.find(x => x.voiceURI === prefs.voiceURI);
      voice = saved || voices[0] || null;
      recorded = !!REC && !saved;
      if (el.voicePick) {
        el.voicePick.innerHTML = (REC ? '<option value="' + RECORDED + '">Recorded narration · en-US</option>' : '') +
          voices.map(x => '<option value="' + ui.esc(x.voiceURI) + '">' + ui.esc(voiceLabel(x)) + '</option>').join('');
        el.voicePick.value = recorded ? RECORDED : (voice ? voice.voiceURI : '');
      }
      if (el.voicePickWrap) el.voicePickWrap.hidden = !REC && !voices.length;
      updateNote();
    }

    function updateNote() {
      if (!el.note) return;
      if (!canSpeak()) {
        el.note.textContent = 'This browser has no speech synthesizer, so Play shows the steps without a voice. The arrow keys ← → step through.';
        return;
      }
      let t = 'Play reads each step aloud and moves on when the reading ends; the arrow keys ← → step through.';
      // a basic browser voice is in use: say where the natural ones come from
      if (!recorded && (!voice || voiceScore(voice) < 60)) {
        t += ' For a more natural voice, pick Recorded narration' + (REC ? '' : ' (not available here)') + ', use Chrome or Edge, or download a Premium voice on a Mac (System Settings › Accessibility › Spoken Content › System voice › Manage Voices).';
      }
      el.note.textContent = t;
    }

    /** The recording of the current step in the current number format, if its text is exactly what the step says now. */
    function recordingFor() {
      if (!REC) return null;
      const list = REC.steps[DS.App.state.settings.numFmt === 'dec' ? 'dec' : 'frac'] || [];
      const r = list[idx];
      const say = [cur.sayTitle].concat(cur.sentences.map(s => s.say));
      return r && r.say.length === say.length && r.say.every((s, i) => s === say[i]) ? { rec: r, next: list[idx + 1] } : null;
    }

    /** Play a recorded step; the sentence being read is highlighted from the recorded sentence times. */
    function playRecording(found, done) {
      stopSpeech();
      const gen = speakGen;
      const rec = found.rec;
      if (!audioEl) audioEl = new window.Audio();
      const a = audioEl;
      let finished = false;
      const finish = ok => {
        if (finished || gen !== speakGen) return;
        finished = true;
        cancelAnimationFrame(raf);
        setSpeaking(false);
        markSentences([]);
        if (done) done(ok);
      };
      a.onended = () => finish(true);
      a.onerror = () => finish(false); // missing or undecodable file: the player goes on without a voice
      a.src = rec.file;
      a.defaultPlaybackRate = prefs.rate; // Chrome resets playbackRate to this whenever src changes
      a.playbackRate = prefs.rate;
      setSpeaking(true);
      const started = a.play();
      if (started && started.catch) started.catch(() => finish(false)); // blocked by an autoplay policy
      const tick = () => {
        if (finished || gen !== speakGen) return;
        const t = a.currentTime;
        let k = -1;
        rec.times.forEach((span, i) => { if (t >= span[0] - 0.05) k = i; });
        if (String(curMarked) !== String(k >= 0 ? [k] : [])) markSentences(k >= 0 ? [k] : []);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      // fetch the next step's file now, so there is no gap when it starts
      if (found.next) {
        if (!preloadEl) { preloadEl = new window.Audio(); preloadEl.preload = 'auto'; }
        if (!preloadEl.src || preloadEl.src.indexOf(found.next.file) < 0) preloadEl.src = found.next.file;
      }
    }

    /** Read the current step: from the recording when it is chosen and matches the text, else with the browser's voice. */
    function narrate(done) {
      const found = recorded ? recordingFor() : null;
      if (found) playRecording(found, done);
      else if (synth) speak(speechChunks(), done);
      else if (done) done(false);
    }

    function markSentences(list) {
      curMarked = list;
      el.text.querySelectorAll('.wt-s').forEach(s => s.classList.toggle('speaking', list.indexOf(parseInt(s.getAttribute('data-s'), 10)) >= 0));
    }

    function setSpeaking(on) {
      root.classList.toggle('is-speaking', on);
      if (el.voice) el.voice.classList.toggle('is-speaking', on);
    }

    function stopSpeech() {
      speakGen += 1;
      live = [];
      if (synth && (synth.speaking || synth.pending)) synth.cancel();
      if (audioEl && !audioEl.paused) audioEl.pause();
      cancelAnimationFrame(raf);
      setSpeaking(false);
      markSentences([]);
    }

    /**
     * The current step as utterances.  A voice installed on the device reads the whole step as one
     * utterance, so the engine carries the intonation across sentences and pauses between them as in
     * normal reading.  An online voice gets chunks of whole sentences up to CHUNK_CHARS, because some
     * engines cut long online utterances off.  Each chunk records where each sentence starts, so word
     * boundary events can highlight the sentence being read.
     */
    function speechChunks() {
      const end = s => (/[.!?]$/.test(s) ? s : s + '.');
      const pieces = [{ text: end(cur.sayTitle), sentence: -1 }].concat(cur.sentences.map((s, i) => ({ text: end(s.say), sentence: i })));
      const whole = !voice || voice.localService !== false;
      const chunks = [];
      let c = null;
      pieces.forEach(p => {
        // the title always stays with the first sentence
        const full = c && c.parts.some(q => q.sentence >= 0) && c.text.length + 1 + p.text.length > CHUNK_CHARS;
        if (!c || (!whole && full)) { c = { text: '', parts: [] }; chunks.push(c); }
        const start = c.text ? c.text.length + 1 : 0;
        c.text += (c.text ? ' ' : '') + p.text;
        c.parts.push({ sentence: p.sentence, start, end: c.text.length });
      });
      return chunks;
    }

    /**
     * Queue all chunks at once, so the engine goes from one to the next without a gap.  done(ok) runs
     * once at the end, with ok = false if the synthesizer failed or got stuck.
     */
    function speak(chunks, done) {
      stopSpeech();
      if (!synth || !chunks.length) { if (done) done(false); return; }
      const gen = speakGen;
      let finished = false;
      let startTimer = null;
      const stallTimers = [];
      const finish = ok => {
        if (finished || gen !== speakGen) return false;
        finished = true;
        clearTimeout(startTimer);
        stallTimers.forEach(clearTimeout);
        live = [];
        setSpeaking(false);
        markSentences([]);
        if (done) done(ok);
        return true;
      };
      // the engine failed or got stuck: end this reading, and the player goes on without a voice
      const fail = () => {
        if (!finish(false)) return;
        speakGen += 1; // the cancel below must not reach the callbacks of this reading
        synth.cancel();
      };
      setSpeaking(true);
      // Chrome can drop an utterance queued in the same task as cancel(), so start on the next tick
      setTimeout(() => {
        if (gen !== speakGen) return;
        startTimer = setTimeout(fail, 6000); // nothing started at all: a blocked or broken engine
        chunks.forEach((c, n) => {
          const u = new window.SpeechSynthesisUtterance(c.text);
          u.lang = voice ? voice.lang : 'en-US';
          if (voice) u.voice = voice;
          u.rate = prefs.rate;
          const sentences = c.parts.filter(q => q.sentence >= 0).map(q => q.sentence);
          u.onstart = () => {
            if (gen !== speakGen || finished) return;
            clearTimeout(startTimer);
            markSentences(sentences); // refined by the boundary events, where the engine sends them
            // some engines never end an utterance: give up after a generous estimate of its reading time
            stallTimers[n] = setTimeout(fail, (wordCount(c.text) / (1.6 * prefs.rate) + 5) * 1000);
          };
          u.onboundary = ev => {
            if (gen !== speakGen || finished || typeof ev.charIndex !== 'number') return;
            const part = c.parts.find(q => ev.charIndex >= q.start && ev.charIndex <= q.end);
            if (part) markSentences(part.sentence >= 0 ? [part.sentence] : []);
          };
          u.onend = () => {
            if (gen !== speakGen || finished) return;
            clearTimeout(stallTimers[n]);
            if (n === chunks.length - 1) finish(true);
          };
          // the player's own cancels bump speakGen first, so an error that gets here is the engine
          // failing (Safari reports every failure as 'canceled')
          u.onerror = () => { if (gen === speakGen && !finished) fail(); };
          live.push(u);
          synth.speak(u);
        });
        if (synth.paused) synth.resume();
      }, 60);
    }

    // ---------- playback
    let playing = false;
    let timer = null;
    let stepStart = 0;

    function stepWords() { return wordCount([cur.sayTitle].concat(cur.sentences.map(s => s.say)).join(' ')); }
    function readingTime() { return Math.max(4000, 2000 + 300 * stepWords()) / prefs.rate; }

    function runStep() {
      clearTimeout(timer);
      if (!playing) return;
      stepStart = now();
      if (prefs.voice && canSpeak()) {
        const words = stepWords();
        narrate(ok => {
          if (!playing) return;
          const spent = now() - stepStart;
          // an engine that reports the end far sooner than speech is possible is treated as silent
          const silent = !ok || spent < words / (6 * prefs.rate) * 1000;
          timer = setTimeout(advance, silent ? Math.max(0, readingTime() - spent) : Math.max(450, MIN_STEP - spent));
        });
      } else {
        timer = setTimeout(advance, readingTime());
      }
    }

    function advance() {
      if (!playing) return;
      if (idx < steps.length - 1) {
        idx += 1;
        render();
        runStep();
      } else {
        playing = false;
        updatePlayButton();
      }
    }

    function play() {
      armed = true;
      if (idx === steps.length - 1) { idx = 0; render(); }
      playing = true;
      updatePlayButton();
      runStep();
    }

    function pause() {
      playing = false;
      clearTimeout(timer);
      stopSpeech();
      updatePlayButton();
    }

    /** Jump to step i. While playing, playback continues from there; otherwise the step is read aloud once Play has been used. */
    function go(i) {
      clearTimeout(timer);
      stopSpeech();
      idx = Math.max(0, Math.min(steps.length - 1, i));
      render();
      if (playing) runStep();
      else if (armed && prefs.voice && canSpeak()) narrate(null);
    }

    function setVoice(on) {
      prefs.voice = on;
      savePrefs();
      updateVoiceButton();
      clearTimeout(timer);
      stopSpeech();
      if (playing) {
        if (on) runStep(); // read the current step from its start, then continue
        else timer = setTimeout(advance, Math.max(1500, readingTime() - (now() - stepStart)));
      } else if (on) {
        armed = true;
        narrate(null);
      }
    }

    function setRate(r) {
      const wasSpeaking = root.classList.contains('is-speaking');
      prefs.rate = r;
      savePrefs();
      if (audioEl && !audioEl.paused) {
        // a recording changes speed in place
        audioEl.defaultPlaybackRate = r;
        audioEl.playbackRate = r;
      } else if (playing) {
        stopSpeech();
        runStep(); // restart the current step at the new speed
      } else if (wasSpeaking) {
        narrate(null);
      }
    }

    function pickVoice(uri) {
      const x = voices.find(y => y.voiceURI === uri);
      if (uri === RECORDED && REC) {
        recorded = true;
        prefs.voiceURI = RECORDED;
      } else if (x) {
        recorded = false;
        voice = x;
        prefs.voiceURI = x.voiceURI;
      } else {
        return;
      }
      savePrefs();
      updateNote();
      if (playing && prefs.voice) {
        stopSpeech();
        runStep(); // read the current step again in the new voice
      } else if (prefs.voice) {
        armed = true;
        narrate(null); // let the listener hear the voice that was picked
      }
    }

    function updatePlayButton() {
      const label = playing ? 'Pause' : (idx === steps.length - 1 ? 'Replay' : 'Play');
      el.play.setAttribute('aria-label', label);
      el.play.querySelector('.lbl').textContent = label;
      el.play.classList.toggle('is-playing', playing);
      // while playing, the narration changes every few seconds: keep screen readers from queueing it
      el.text.setAttribute('aria-live', playing ? 'off' : 'polite');
    }

    function updateVoiceButton() {
      if (!el.voice) return;
      el.voice.setAttribute('aria-pressed', prefs.voice ? 'true' : 'false');
      el.voice.title = prefs.voice ? 'Voice narration is on' : 'Voice narration is off';
    }

    // ---------- timeline and rendering
    el.timeline.innerHTML = steps.map((s, i) => {
      const label = ITER_KINDS.indexOf(s.kind) >= 0 ? (s.it + 1) + '&middot;' + STEP_LABEL[s.kind] : STEP_LABEL[s.kind];
      return '<li><button type="button" data-wt-go="' + i + '"><span class="sr-only">Step ' + (i + 1) + ': </span>' + label + '</button></li>';
    }).join('');

    function render() {
      const step = steps[idx];
      const d = describe(step, ctx);
      const vis = visuals(step);
      cur = { title: d.title, sayTitle: d.sayTitle, sentences: d.sentences };
      el.count.textContent = 'Step ' + (idx + 1) + ' of ' + steps.length;
      el.title.innerHTML = d.title;
      el.table.innerHTML = vis.table;
      el.extra.innerHTML = vis.extra;
      el.text.innerHTML = d.sentences.map((s, i) => '<span class="wt-s" data-s="' + i + '">' + s.html + '</span>').join(' ');
      el.bar.style.width = ((idx + 1) / steps.length * 100).toFixed(1) + '%';
      el.timeline.querySelectorAll('[data-wt-go]').forEach((b, i) => {
        b.classList.toggle('done', i < idx);
        b.classList.toggle('current', i === idx);
        if (i === idx) b.setAttribute('aria-current', 'step');
        else b.removeAttribute('aria-current');
      });
      const chip = el.timeline.querySelector('.current');
      if (chip && el.timeline.scrollWidth > el.timeline.clientWidth) {
        const left = chip.offsetLeft - el.timeline.clientWidth / 2 + chip.offsetWidth / 2;
        el.timeline.scrollTo({ left, behavior: reduceMotion ? 'auto' : 'smooth' });
      }
      // a focused button that becomes disabled loses focus to <body>; hand it to Play first
      const active = document.activeElement;
      el.prev.disabled = idx === 0;
      el.next.disabled = idx === steps.length - 1;
      if ((active === el.prev && el.prev.disabled) || (active === el.next && el.next.disabled)) el.play.focus({ preventScroll: true });
      drawPicture(step);
      updatePlayButton();
    }

    /** Re-render the current step in place (after a change of the number format); speech is not interrupted. */
    function refresh() {
      const keep = curMarked.slice();
      render();
      if (keep.length) markSentences(keep);
    }

    // ---------- events
    root.addEventListener('click', ev => {
      const t = ev.target.closest ? ev.target.closest('button') : null;
      if (!t || !root.contains(t)) return;
      if (t.hasAttribute('data-wt-go')) { go(parseInt(t.getAttribute('data-wt-go'), 10)); return; }
      const act = t.getAttribute('data-wt');
      if (act === 'prev') go(idx - 1);
      else if (act === 'next') go(idx + 1);
      else if (act === 'restart') go(0);
      else if (act === 'play') { if (playing) pause(); else play(); }
      else if (act === 'voice') setVoice(!prefs.voice);
    });
    if (el.rate) {
      el.rate.value = String(prefs.rate);
      el.rate.addEventListener('change', () => {
        const r = parseFloat(el.rate.value);
        if (RATES.indexOf(r) >= 0) setRate(r);
      });
    }
    if (el.voicePick) el.voicePick.addEventListener('change', () => pickVoice(el.voicePick.value));
    root.addEventListener('keydown', ev => {
      if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return; // leave browser shortcuts alone
      if (ev.target.matches && ev.target.matches('input, select, textarea')) return;
      if (ev.key === 'ArrowRight') { ev.preventDefault(); go(idx + 1); }
      else if (ev.key === 'ArrowLeft') { ev.preventDefault(); go(idx - 1); }
    });
    // pause when the player scrolls completely out of view; stop speaking when the page goes away
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(entries => {
        entries.forEach(e => {
          if (e.isIntersecting) return;
          if (playing) pause();
          else stopSpeech(); // also a step read aloud after a click on Prev, Next or a chip
        });
      }, { threshold: 0 });
      io.observe(root);
    }
    window.addEventListener('pagehide', () => {
      if (synth) synth.cancel();
      if (audioEl) audioEl.pause();
    });
    // lay the picture out again for the new width, so its text keeps its size on phones and desktops
    if (hasPicture) {
      let rt = null;
      window.addEventListener('resize', () => {
        clearTimeout(rt);
        rt = setTimeout(() => {
          if (L && Math.abs(plotSize().w - L.W) < 24) return;
          buildPicture();
          drawPicture(steps[idx], true);
        }, 160);
      });
    }

    if (synth) {
      if (synth.addEventListener) synth.addEventListener('voiceschanged', refreshVoices);
      else synth.onvoiceschanged = refreshVoices;
    }
    if (!canSpeak() && el.voice) el.voice.hidden = true;
    refreshVoices();
    buildPicture();
    render();
    updateVoiceButton();
    return {
      go, play, pause, refresh, steps,
      get index() { return idx; }, get playing() { return playing; }, get voice() { return voice; }, get recorded() { return recorded; },
    };
  }

  DS.Walkthrough = { buildTimeline, describe, speechText, rankVoices, createPlayer, BOOK_PIVOTS };

  if (typeof document !== 'undefined' && DS.App && DS.App.ui) {
    const start = () => {
      const root = document.getElementById('walkthrough');
      if (!root) return;
      const p = DS.Problems.bookExamples().find(q => q.id === 'sec6.2');
      try {
        DS.Walkthrough.player = createPlayer(root, p, BOOK_PIVOTS['sec6.2']);
      } catch (e) {
        if (typeof console !== 'undefined') console.error(e);
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  }
})(globalThis.DS = globalThis.DS || {});
