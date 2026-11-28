/*
 * User interface: a state machine over the phases of one dual simplex run.
 *
 *   build  -> start -> leave -> enter -> pivot -> leave -> ... -> optimal | infeasible
 *                   \-> cannot (start tableau is not dual feasible)
 *
 * The student performs every decision and every pivot row; the program only checks answers
 * against the exact key computed by DS.Tableau.
 */
(function (DS) {
  'use strict';
  const R = DS.Rational;
  const TB = DS.Tableau;
  const PB = DS.Problems;

  const MINUS = '−';
  const REL = { '<=': '≤', '>=': '≥', '=': '=' };
  const SETTINGS_KEY = 'dual-simplex-practice.settings';
  const START_OPTIONS = [
    { pf: true, df: true, text: 'Primal feasible and dual feasible' },
    { pf: false, df: true, text: 'Primal infeasible, dual feasible' },
    { pf: true, df: false, text: 'Primal feasible, dual infeasible' },
    { pf: false, df: false, text: 'Primal infeasible and dual infeasible' },
  ];

  const state = {
    problem: null,
    T0: null,
    T: null,
    phase: 'idle',
    r: null,
    k: null,
    key: null,
    grid: null,
    history: [],
    feedback: [],
    hints: { leave: false, enter: false, pivot: false },
    buildStats: null,
    settings: { leavingRule: 'any', numFmt: 'frac', practiceBuild: true, practicePivot: true, showValues: true },
    custom: null,
    book: [],
    plotView: 'primal',
    justPivoted: false,
    buildSkipped: false,
  };

  const THEME_KEY = 'dual-simplex-practice.theme';
  const STEPS = ['Build', 'Start', 'Leave', 'Enter', 'Pivot', 'Done'];
  const STEP_INDEX = { build: 0, start: 1, leave: 2, enter: 3, pivot: 4, optimal: 5, infeasible: 5, cannot: 5 };
  const PRIMAL_NOTE = 'Shaded: feasible region. Numbered points: the basic solution after each iteration; hollow red points are infeasible. Red lines: constraints the current basic solution violates (their basic slack is negative). Dashed: the level line of the objective through the current basic solution. Hover a tableau row to find its line.';
  const DUAL_NOTE = 'Shaded: dual feasible region {y : A<sup>T</sup>y &le; c, sign constraints}. Every dual simplex iterate stays inside it, and the dashed level line b&middot;y = RHS of row 0 moves up at each iteration. Line labels name the primal variable of each dual constraint.';

  // ------------------------------------------------------------------ small helpers
  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function fmt(q) {
    if (state.settings.numFmt === 'dec') {
      const d = q.toDecimalString();
      if (d !== null) return d.replace('-', MINUS);
    }
    return q.toString().replace('-', MINUS);
  }

  function varHTML(name) {
    const m = String(name).match(/^(\D+)(\d+)$/);
    return m ? esc(m[1]) + '<sub>' + m[2] + '</sub>' : esc(name);
  }

  function zeroName(T) { return T.names[0].replace(/\d+$/, '') + '0'; }
  function rowLabel(T, i) { return i === 0 ? zeroName(T) : T.names[T.basis[i - 1]]; }
  function origNames(T) { return T.names.slice(0, T.n); }

  function coefHTML(a) {
    if (a.eq(R.ONE)) return '';
    const s = fmt(a);
    return a.isInteger() || state.settings.numFmt === 'dec' && a.isTerminating() ? s : '(' + s + ')';
  }

  /** "40x1 + 50x2", skipping zero terms. */
  function linearHTML(coefs, names) {
    let s = '';
    let first = true;
    coefs.forEach((c, j) => {
      if (c.isZero()) return;
      const term = coefHTML(c.abs()) + varHTML(names[j]);
      if (first) s += (c.isNeg() ? MINUS : '') + term;
      else s += (c.isNeg() ? ' ' + MINUS + ' ' : ' + ') + term;
      first = false;
    });
    return first ? '0' : s;
  }

  function listHTML(items) { return items.join(', '); }

  function negativeList(T) {
    return listHTML(TB.negativeRows(T).map(i => varHTML(rowLabel(T, i)) + ' = ' + fmt(TB.rhs(T, i))));
  }

  function positiveRow0List(T) {
    const out = [];
    T.rows[0].slice(0, T.names.length).forEach((v, j) => { if (v.isPos()) out.push(varHTML(T.names[j]) + ': ' + fmt(v)); });
    return listHTML(out);
  }

  function fb(kind, html) {
    state.feedback.unshift({ kind, html });
    if (state.feedback.length > 4) state.feedback.length = 4;
    renderFeedback();
  }

  /** Message for a completed step: earlier messages belong to the previous step, so drop them. */
  function fbNew(kind, html) {
    state.feedback = [{ kind, html }];
    renderFeedback();
  }

  function btn(act, label, cls) {
    return '<button type="button" class="' + (cls || '') + '" data-act="' + act + '">' + label + '</button>';
  }

  // ------------------------------------------------------------------ settings
  function loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
      if (!s || typeof s !== 'object') return;
      if (s.leavingRule === 'any' || s.leavingRule === 'most') state.settings.leavingRule = s.leavingRule;
      if (s.numFmt === 'frac' || s.numFmt === 'dec') state.settings.numFmt = s.numFmt;
      ['practiceBuild', 'practicePivot', 'showValues'].forEach(k => {
        if (typeof s[k] === 'boolean') state.settings[k] = s[k];
      });
    } catch (e) { /* storage unavailable: keep defaults */ }
  }

  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch (e) { /* ignore */ }
  }

  function syncSettingsUI() {
    document.querySelectorAll('#settings-panel input').forEach(inp => {
      if (inp.type === 'radio') inp.checked = state.settings[inp.name] === inp.value;
      else inp.checked = !!state.settings[inp.name];
    });
  }

  // ------------------------------------------------------------------ tableau rendering
  function tableauHTML(T, o) {
    o = o || {};
    const N = T.names.length;
    const cls = ['tableau'];
    if (o.compact) cls.push('compact');
    if (o.selectRows) cls.push('select-rows');
    if (o.selectCols) cls.push('select-cols');
    let h = '<table class="' + cls.join(' ') + '">';
    if (o.caption) h += '<caption>' + o.caption + '</caption>';
    h += '<thead><tr><th scope="col" class="lab">basic</th><th scope="col" class="x0col">' + varHTML(zeroName(T)) + '</th>';
    for (let j = 0; j < N; j++) {
      const c = o.pivotCol === j ? ' class="pivot-col"' : '';
      if (o.selectCols) {
        h += '<th scope="col"' + c + '><button type="button" class="pick" data-pick-col="' + j + '" aria-label="Choose ' + esc(T.names[j]) + ' to enter">' + varHTML(T.names[j]) + '</button></th>';
      } else {
        h += '<th scope="col"' + c + '>' + varHTML(T.names[j]) + '</th>';
      }
    }
    h += '<th scope="col" class="rhs">RHS</th></tr></thead><tbody>';
    let changedRank = 0;
    for (let i = 0; i <= T.m; i++) {
      const rc = [];
      if (i === 0) rc.push('row0');
      if (o.pivotRow === i) rc.push('pivot-row');
      if (o.rowFade) rc.push('row-in');
      const pickRow = o.selectRows && i > 0 ? ' data-pick-row="' + i + '"' : '';
      const ri = o.linkRows && i > 0 ? ' data-ri="' + i + '"' : '';
      const fade = o.rowFade ? ' style="animation-delay:' + (0.15 + i * 0.22).toFixed(2) + 's"' : '';
      h += '<tr class="' + rc.join(' ') + '"' + pickRow + ri + fade + '>';
      const lab = rowLabel(T, i);
      const labCls = 'lab' + (o.newLabelRow === i ? ' lab-new' : '');
      if (o.selectRows && i > 0) {
        h += '<th scope="row" class="' + labCls + '"><button type="button" class="pick" data-pick-row="' + i + '" aria-label="Choose ' + esc(lab) + ' to leave">' + varHTML(lab) + '</button></th>';
      } else {
        h += '<th scope="row" class="' + labCls + '">' + varHTML(lab) + '</th>';
      }
      h += '<td class="x0col">' + (i === 0 ? '1' : '0') + '</td>';
      // rows that change in this step flash one after another when staggerChanged is set
      let rowChanged = false;
      if (o.changedFrom) {
        for (let j = 0; j <= N; j++) {
          const a = j === N ? TB.rhs(o.changedFrom, i) : o.changedFrom.rows[i][j];
          const b = j === N ? TB.rhs(T, i) : T.rows[i][j];
          if (!a.eq(b)) { rowChanged = true; break; }
        }
      }
      const delay = o.staggerChanged && rowChanged ? ' style="animation-delay:' + (changedRank * 0.45).toFixed(2) + 's"' : '';
      if (rowChanged) changedRank += 1;
      for (let j = 0; j < N; j++) {
        const c = [];
        const v = T.rows[i][j];
        if (o.pivotCol === j) c.push('pivot-col');
        if (o.pivotRow === i && o.pivotCol === j) c.push('pivot-el');
        const chg = o.changedFrom && !o.changedFrom.rows[i][j].eq(v);
        if (chg) c.push('changed');
        if (o.markRow0 && i === 0) c.push(v.isPos() ? 'd-bad' : 'd-ok');
        const pickCol = o.selectCols ? ' data-pick-col="' + j + '"' : '';
        h += '<td class="' + c.join(' ') + '"' + pickCol + (chg ? delay : '') + '>' + fmt(v) + '</td>';
      }
      const v = TB.rhs(T, i);
      const neg = (o.markNegative || o.markRhs) && i > 0 && v.isNeg() ? ' neg' : '';
      const ok = o.markRhs && i > 0 && !v.isNeg() ? ' pos-ok' : '';
      const chg = o.changedFrom && !TB.rhs(o.changedFrom, i).eq(v);
      h += '<td class="rhs' + neg + ok + (chg ? ' changed' : '') + '"' + (chg ? delay : '') + '>' + fmt(v) + '</td></tr>';
    }
    h += '</tbody></table>';
    return h;
  }

  // ------------------------------------------------------------------ input grid (build / pivot)
  function initGrid(key) {
    const N = key.names.length;
    state.key = key;
    state.grid = {
      inputs: key.rows.map(() => new Array(N + 1).fill('')),
      status: key.rows.map(() => new Array(N + 1).fill('')),
      rowDone: key.rows.map(() => false),
      rowShown: key.rows.map(() => false),
    };
  }

  function allRowsDone() { return !!state.grid && state.grid.rowDone.every(Boolean); }

  function gridHTML(caption) {
    const key = state.key;
    const g = state.grid;
    const N = key.names.length;
    let h = '<table class="tableau grid"><caption>' + caption + '</caption><thead><tr><th scope="col" class="lab">basic</th>';
    h += '<th scope="col" class="x0col">' + varHTML(zeroName(key)) + '</th>';
    key.names.forEach(nm => { h += '<th scope="col">' + varHTML(nm) + '</th>'; });
    h += '<th scope="col" class="rhs">RHS</th><th scope="col" class="act"><span class="sr-only">Row actions</span></th></tr></thead><tbody>';
    for (let i = 0; i <= key.m; i++) {
      const lab = rowLabel(key, i);
      const done = g.rowDone[i];
      const rc = [];
      if (i === 0) rc.push('row0');
      if (done) rc.push('done');
      if (state.phase === 'pivot' && i === state.r) rc.push('pivot-row');
      h += '<tr class="' + rc.join(' ') + '"><th scope="row" class="lab">' + varHTML(lab) + '</th><td class="x0col">' + (i === 0 ? '1' : '0') + '</td>';
      for (let j = 0; j <= N; j++) {
        const colName = j === N ? 'RHS' : key.names[j];
        const cls = 'cell ' + g.status[i][j] + (j === N ? ' rhs' : '');
        h += '<td class="' + cls + '"><input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" data-gr="' + i + '" data-gc="' + j + '" value="' + esc(g.inputs[i][j]) + '" aria-label="Row ' + esc(lab) + ', column ' + esc(colName) + '"' + (done ? ' readonly' : '') + '></td>';
      }
      if (done) {
        h += '<td class="act"><span class="row-state' + (g.rowShown[i] ? '' : ' ok') + '">' + (g.rowShown[i] ? 'shown' : '✓ correct') + '</span></td>';
      } else {
        h += '<td class="act"><button type="button" class="small" data-act="check-row" data-row="' + i + '">Check</button><button type="button" class="small ghost" data-act="show-row" data-row="' + i + '">Show</button></td>';
      }
      h += '</tr>';
    }
    h += '</tbody></table>';
    return h;
  }

  function focusGridRow(i, preventScroll) {
    const sel = ['bad', 'invalid', 'empty'].map(s => 'td.' + s + ' input[data-gr="' + i + '"]').join(', ');
    const inp = document.querySelector(sel) || document.querySelector('input[data-gr="' + i + '"]:not([readonly])');
    if (inp) {
      inp.focus({ preventScroll: !!preventScroll });
      inp.select();
    }
  }

  function nextUndoneRow(after) {
    const g = state.grid;
    const n = g.rowDone.length;
    for (let s = 1; s <= n; s++) {
      const i = (after + s) % n;
      if (!g.rowDone[i]) return i;
    }
    return null;
  }

  /** Why a row of the INITIAL tableau is what it is. */
  function buildRowHint(i) {
    const T = state.key;
    if (i === 0) return 'Row 0 is ' + varHTML(zeroName(T)) + ' ' + MINUS + ' c&middot;x = 0, so its entries are ' + MINUS + 'c<sub>j</sub>' + (T.sense === 'max' ? ' of the min problem min ' + MINUS + 'c&middot;x (for maximize, use the negated objective)' : '') + ', and 0 for the slacks.';
    const info = T.slackInfo[i - 1];
    const slack = varHTML(T.names[T.n + i - 1]);
    const c = state.problem.rows[info.origin];
    if (info.mult === -1) {
      return 'This row comes from constraint ' + (info.origin + 1) + ' (' + REL[c.type] + ' form' + (c.type === '=' ? ', its &ge; half' : '') + '): multiply it by ' + MINUS + '1, then add the slack ' + slack + ' with coefficient 1.';
    }
    return 'This row comes from constraint ' + (info.origin + 1) + (c.type === '=' ? ' (its &le; half)' : '') + ': copy it and add the slack ' + slack + ' with coefficient 1.';
  }

  /** Row operation that produces row i of the new tableau. */
  function pivotRowHint(i) {
    const T = state.T;
    const r = state.r;
    const k = state.k;
    const p = T.rows[r][k];
    const newLab = varHTML(T.names[k]);
    if (i === r) return 'New row ' + newLab + ' = (old row ' + varHTML(rowLabel(T, r)) + ') &divide; (' + fmt(p) + ').';
    const f = T.rows[i][k];
    const lab = varHTML(rowLabel(T, i));
    if (f.isZero()) return 'Row ' + lab + ' has 0 in column ' + varHTML(T.names[k]) + ', so it does not change.';
    return 'New row ' + lab + ' = (old row ' + lab + ') ' + MINUS + ' (' + fmt(f) + ') &times; (new row ' + newLab + ').';
  }

  function checkRow(i) {
    const g = state.grid;
    const key = state.key;
    const N = key.names.length;
    if (g.rowDone[i]) return { ok: true, wrong: [], empty: 0, invalid: 0 };
    const wrong = [];
    let empty = 0;
    let invalid = 0;
    for (let j = 0; j <= N; j++) {
      const s = g.inputs[i][j];
      if (s.trim() === '') { g.status[i][j] = 'empty'; empty += 1; continue; }
      const q = R.parse(s);
      if (!q) { g.status[i][j] = 'invalid'; invalid += 1; continue; }
      if (q.eq(key.rows[i][j])) g.status[i][j] = 'ok';
      else { g.status[i][j] = 'bad'; wrong.push(j); }
    }
    const ok = wrong.length === 0 && empty === 0 && invalid === 0;
    if (ok) g.rowDone[i] = true;
    return { ok, wrong, empty, invalid };
  }

  function rowReport(i, res) {
    const key = state.key;
    const N = key.names.length;
    const lab = varHTML(rowLabel(key, i));
    if (res.ok) return { kind: 'ok', html: 'Row ' + lab + ' is correct.' };
    const parts = [];
    if (res.wrong.length) parts.push(res.wrong.length + ' wrong (' + listHTML(res.wrong.map(j => (j === N ? 'RHS' : varHTML(key.names[j])))) + ')');
    if (res.empty) parts.push(res.empty + ' empty');
    if (res.invalid) parts.push(res.invalid + ' unreadable: type integers (3), fractions (' + MINUS + '5/4), or decimals (' + MINUS + '1.25)');
    let hint = '';
    if (res.wrong.length) hint = ' ' + (state.phase === 'build' ? buildRowHint(i) : pivotRowHint(i));
    return { kind: 'err', html: 'Row ' + lab + ': ' + parts.join('; ') + '.' + hint };
  }

  function showRow(i) {
    const g = state.grid;
    const key = state.key;
    if (g.rowDone[i]) return;
    for (let j = 0; j <= key.names.length; j++) {
      g.inputs[i][j] = fmt(key.rows[i][j]);
      g.status[i][j] = 'shown';
    }
    g.rowDone[i] = true;
    g.rowShown[i] = true;
  }

  function afterGridChange(focusAfter) {
    renderGrid();
    renderControls();
    renderHint();
    if (allRowsDone()) {
      const shown = state.grid.rowShown.filter(Boolean).length;
      const total = state.grid.rowShown.length;
      fb('ok', 'All rows are complete' + (shown ? ' (' + (total - shown) + ' of ' + total + ' computed by you).' : ', every one computed by you.') + (state.phase === 'build' ? ' Continue to step 2, the start check.' : ' Click &ldquo;Next iteration&rdquo;.'));
      const c = document.querySelector('#controls .primary');
      if (c) c.focus();
    } else if (focusAfter !== undefined && focusAfter !== null) {
      const nxt = state.grid.rowDone[focusAfter] ? nextUndoneRow(focusAfter) : focusAfter;
      if (nxt !== null) focusGridRow(nxt);
    }
  }

  // ------------------------------------------------------------------ phase actions
  function loadProblem(p, opts) {
    const quiet = !!(opts && opts.quiet);
    let T0;
    try {
      T0 = TB.buildInitialTableau(p);
    } catch (e) {
      $('problem-msg').innerHTML = msgHTML('err', esc(e.message));
      return;
    }
    $('problem-msg').innerHTML = '';
    state.problem = p;
    state.T0 = T0;
    state.T = T0;
    state.history = [];
    state.feedback = [];
    state.r = null;
    state.k = null;
    state.hints = { leave: false, enter: false, pivot: false };
    state.buildStats = null;
    state.buildSkipped = !state.settings.practiceBuild;
    state.justPivoted = false;
    if (state.settings.practiceBuild) {
      initGrid(T0);
      state.phase = 'build';
    } else {
      state.key = null;
      state.grid = null;
      state.phase = 'start';
    }
    renderAll();
    if (quiet) return;
    const title = $('step-title');
    const rect = title.getBoundingClientRect();
    const scrolling = rect.top < 0 || rect.top > window.innerHeight - 80;
    // no explicit behavior: the scroll follows html { scroll-behavior }, which reduced motion turns off
    if (scrolling) title.scrollIntoView({ block: 'start' });
    // focusing would scroll again, to the input, and push the step title and the LP card out of view
    if (state.phase === 'build') focusGridRow(0, scrolling);
    else title.focus({ preventScroll: scrolling }); // keyboard focus follows the view (e.g. after "Try it" in section 05)
  }

  function continueBuild() {
    if (state.phase !== 'build' || !allRowsDone()) return;
    state.buildStats = { shown: state.grid.rowShown.filter(Boolean).length, total: state.grid.rowShown.length };
    state.key = null;
    state.grid = null;
    state.phase = 'start';
    state.feedback = [];
    renderAll();
  }

  function answerStart(idx) {
    if (state.phase !== 'start') return;
    const T = state.T;
    const pf = TB.isPrimalFeasible(T);
    const df = TB.isDualFeasible(T);
    const o = START_OPTIONS[idx];
    if (o.pf !== pf || o.df !== df) {
      const why = [];
      if (o.pf !== pf) {
        why.push(pf ? 'Every RHS entry in rows 1&ndash;' + T.m + ' is &ge; 0, so the basic solution is primal feasible.'
          : 'Some basic variables are negative (' + negativeList(T) + '), so the basic solution is primal infeasible.');
      }
      if (o.df !== df) {
        why.push(df ? 'Every row-0 entry is &le; 0, so the tableau is dual feasible.'
          : 'Some row-0 entries are positive (' + positiveRow0List(T) + '), so the tableau is not dual feasible.');
      }
      fb('err', 'Not quite. ' + why.join(' '));
      return;
    }
    if (!df) {
      state.phase = 'cannot';
      fbNew('ok', 'The tableau is not dual feasible, so the dual simplex method cannot start from it.');
    } else if (pf) {
      state.phase = 'optimal';
      fbNew('ok', 'The starting tableau is already optimal, so no iteration is needed.');
    } else {
      state.phase = 'leave';
      fbNew('ok', 'Dual feasible but primal infeasible: this is the starting condition of the dual simplex method.');
    }
    renderAll();
  }

  function chooseRow(i) {
    if (state.phase !== 'leave') return;
    const T = state.T;
    const v = TB.rhs(T, i);
    const lab = varHTML(rowLabel(T, i));
    if (TB.isPrimalFeasible(T)) {
      fb('err', 'Every basic variable is already &ge; 0, so no variable has to leave. The tableau is primal and dual feasible: click &ldquo;Tableau is optimal&rdquo;.');
      return;
    }
    if (!v.isNeg()) {
      fb('err', lab + ' = ' + fmt(v) + ' is not negative, so it already satisfies ' + lab + ' &ge; 0. The leaving variable must be a basic variable with a negative value: ' + negativeList(T) + '.');
      return;
    }
    const most = TB.mostNegativeRow(T);
    const mostV = TB.rhs(T, most);
    if (state.settings.leavingRule === 'most' && !mostV.eq(v)) {
      fb('err', lab + ' = ' + fmt(v) + ' is negative, but Settings require the most negative basic variable: ' + varHTML(rowLabel(T, most)) + ' = ' + fmt(mostV) + '.');
      return;
    }
    let extra = '';
    if (!mostV.eq(v)) {
      extra = ' (The most negative rule would pick ' + varHTML(rowLabel(T, most)) + ' = ' + fmt(mostV) + '; Section 6.2 allows any negative basic variable.)';
    }
    fbNew('ok', lab + ' = ' + fmt(v) + ' &lt; 0 leaves the basis. Row ' + lab + ' is the pivot row.' + extra);
    state.r = i;
    state.phase = 'enter';
    state.hints.enter = false;
    renderAll();
  }

  function declareOptimal() {
    if (state.phase !== 'leave') return;
    const T = state.T;
    if (!TB.isPrimalFeasible(T)) {
      fb('err', 'Not optimal yet: ' + negativeList(T) + ' &lt; 0, so the basic solution is primal infeasible.');
      return;
    }
    state.phase = 'optimal';
    fbNew('ok', 'Every basic variable is &ge; 0 (primal feasible) and every row-0 entry is &le; 0 (dual feasible).');
    renderAll();
  }

  function chooseCol(j) {
    if (state.phase !== 'enter') return;
    const T = state.T;
    const r = state.r;
    const lab = varHTML(rowLabel(T, r));
    const a = T.rows[r][j];
    const d = T.rows[0][j];
    const name = varHTML(T.names[j]);
    const cand = TB.enteringCandidates(T, r);
    if (cand.length === 0) {
      fb('err', 'Row ' + lab + ' has no negative entry, so no column can supply a negative pivot term. Click &ldquo;No entering variable: LP infeasible&rdquo;.');
      return;
    }
    if (!a.isNeg()) {
      const why = a.isZero() ? 'a pivot on 0 is impossible'
        : 'dividing the row by a positive number would keep its RHS ' + fmt(TB.rhs(T, r)) + ' negative';
      fb('err', 'The pivot term must be strictly negative. Row ' + lab + ', column ' + name + ' is ' + fmt(a) + ', and ' + why + '. Eligible columns: ' + listHTML(cand.map(c => varHTML(T.names[c.col]))) + '.');
      return;
    }
    const mins = TB.minRatioColumns(T, r);
    const ratio = d.div(a);
    if (mins.indexOf(j) < 0) {
      const best = cand.find(c => c.col === mins[0]);
      const after = TB.row0AfterPivot(T, r, j);
      const broken = listHTML(after.positive.map(q => varHTML(T.names[q]) + ' would become ' + fmt(after.after[q])));
      fb('err', 'Ratio for ' + name + ': |' + fmt(d) + ' &divide; ' + fmt(a) + '| = ' + fmt(ratio) + ', but ' + varHTML(T.names[best.col]) + ' has the smaller ratio ' + fmt(best.ratio) + '. If ' + name + ' entered, these row-0 entries would turn positive: ' + broken + '. That breaks dual feasibility.');
      return;
    }
    fbNew('ok', name + ' enters: its pivot-row entry ' + fmt(a) + ' is negative and its ratio |' + fmt(d) + ' &divide; ' + fmt(a) + '| = ' + fmt(ratio) + ' is the minimum. The pivot term is ' + fmt(a) + '.');
    state.k = j;
    const next = TB.pivot(T, r, j);
    if (state.settings.practicePivot) {
      initGrid(next);
      state.phase = 'pivot';
      state.hints.pivot = false;
      renderAll();
      focusGridRow(r);
    } else {
      state.key = next;
      state.grid = null;
      commitPivot();
    }
  }

  function declareInfeasible() {
    if (state.phase !== 'enter') return;
    const T = state.T;
    const cand = TB.enteringCandidates(T, state.r);
    if (cand.length > 0) {
      fb('err', 'Row ' + varHTML(rowLabel(T, state.r)) + ' has negative entries in ' + listHTML(cand.map(c => varHTML(T.names[c.col]))) + ', so a pivot is possible. Choose the entering variable by the ratio test.');
      return;
    }
    state.phase = 'infeasible';
    fbNew('ok', 'Row ' + varHTML(rowLabel(T, state.r)) + ' has no negative entry and a negative RHS.');
    renderAll();
  }

  function commitPivot() {
    const before = state.T;
    const after = state.key;
    const shown = state.grid ? state.grid.rowShown.filter(Boolean).length : null;
    const total = state.grid ? state.grid.rowShown.length : null;
    state.history.push({
      T: before,
      r: state.r,
      k: state.k,
      leaving: rowLabel(before, state.r),
      leavingValue: TB.rhs(before, state.r),
      entering: before.names[state.k],
      ratio: before.rows[0][state.k].div(before.rows[state.r][state.k]),
      z0: TB.rhs(before, 0),
      z1: TB.rhs(after, 0),
      shown,
      total,
    });
    const h = state.history[state.history.length - 1];
    state.T = after;
    state.r = null;
    state.k = null;
    state.key = null;
    state.grid = null;
    state.phase = 'leave';
    state.hints = { leave: false, enter: false, pivot: false };
    state.justPivoted = true;
    fbNew('info', 'Iteration ' + state.history.length + ' done: ' + varHTML(h.leaving) + ' left, ' + varHTML(h.entering) + ' entered. RHS of row 0 went from ' + fmt(h.z0) + ' to ' + fmt(h.z1) + '; this is the dual objective, and it never decreases.');
    renderAll();
  }

  function backToLeave() {
    if (state.phase !== 'enter') return;
    state.r = null;
    state.phase = 'leave';
    renderAll();
  }

  function showAnswer(phase) {
    const T = state.T;
    if (phase === 'start') {
      const pf = TB.isPrimalFeasible(T);
      const df = TB.isDualFeasible(T);
      answerStart(START_OPTIONS.findIndex(o => o.pf === pf && o.df === df));
    } else if (phase === 'leave') {
      if (TB.isPrimalFeasible(T)) declareOptimal();
      else chooseRow(TB.mostNegativeRow(T));
    } else if (phase === 'enter') {
      const mins = TB.minRatioColumns(T, state.r);
      if (mins.length === 0) declareInfeasible();
      else chooseCol(mins[0]);
    }
    if (state.feedback.length) {
      state.feedback[0] = { kind: 'info', html: state.feedback[0].html + ' <em>(Answer shown by the program.)</em>' };
      renderFeedback();
    }
  }

  function randomFromUI() {
    const n = parseInt($('rnd-n').value, 10);
    const m = parseInt($('rnd-m').value, 10);
    let outcome = $('rnd-outcome').value;
    if (outcome === 'either') outcome = Math.random() < 0.75 ? 'optimal' : 'infeasible';
    $('problem-msg').innerHTML = msgHTML('info', 'Generating a problem&hellip;');
    setTimeout(() => {
      const p = PB.randomProblem({ n, m, outcome });
      if (!p) {
        $('problem-msg').innerHTML = msgHTML('err', 'No problem with small numbers was found for these settings. Try again or change the size.');
        return;
      }
      loadProblem(p);
    }, 20);
  }

  // ------------------------------------------------------------------ custom problem editor
  function defaultCustom() {
    return {
      sense: 'min', n: 2, m: 3,
      c: ['40', '50'],
      rows: [
        { a: ['1', '2'], type: '>=', b: '60' },
        { a: ['-3', '5'], type: '>=', b: '15' },
        { a: ['4', '3'], type: '>=', b: '90' },
      ],
    };
  }

  function resizeCustom(n, m) {
    const cu = state.custom;
    cu.n = n;
    cu.m = m;
    while (cu.c.length < n) cu.c.push('0');
    cu.c.length = n;
    while (cu.rows.length < m) cu.rows.push({ a: [], type: '>=', b: '0' });
    cu.rows.length = m;
    cu.rows.forEach(r => {
      while (r.a.length < n) r.a.push('0');
      r.a.length = n;
    });
  }

  function renderCustomEditor() {
    const cu = state.custom;
    const opts = (lo, hi, v) => { let s = ''; for (let t = lo; t <= hi; t++) s += '<option value="' + t + '"' + (t === v ? ' selected' : '') + '>' + t + '</option>'; return s; };
    let h = '<div class="custom-head">';
    h += '<label>Objective <select id="cu-sense"><option value="min"' + (cu.sense === 'min' ? ' selected' : '') + '>minimize</option><option value="max"' + (cu.sense === 'max' ? ' selected' : '') + '>maximize</option></select></label>';
    h += '<label>Variables <select id="cu-n">' + opts(1, 6, cu.n) + '</select></label>';
    h += '<label>Constraints <select id="cu-m">' + opts(1, 6, cu.m) + '</select></label></div>';
    h += '<div class="table-scroll"><table class="custom-grid"><thead><tr><th></th>';
    for (let j = 0; j < cu.n; j++) h += '<th scope="col">' + varHTML('x' + (j + 1)) + '</th>';
    h += '<th></th><th scope="col">RHS</th></tr></thead><tbody>';
    h += '<tr><th scope="row">c</th>';
    for (let j = 0; j < cu.n; j++) h += '<td><input type="text" data-cu="c" data-j="' + j + '" value="' + esc(cu.c[j]) + '" aria-label="Objective coefficient of x' + (j + 1) + '"></td>';
    h += '<td></td><td></td></tr>';
    cu.rows.forEach((row, i) => {
      h += '<tr><th scope="row">' + (i + 1) + '</th>';
      for (let j = 0; j < cu.n; j++) h += '<td><input type="text" data-cu="a" data-i="' + i + '" data-j="' + j + '" value="' + esc(row.a[j]) + '" aria-label="Constraint ' + (i + 1) + ', coefficient of x' + (j + 1) + '"></td>';
      h += '<td><select data-cu="type" data-i="' + i + '" aria-label="Constraint ' + (i + 1) + ' type">';
      ['<=', '>=', '='].forEach(t => { h += '<option value="' + t + '"' + (row.type === t ? ' selected' : '') + '>' + REL[t] + '</option>'; });
      h += '</select></td><td><input type="text" data-cu="b" data-i="' + i + '" value="' + esc(row.b) + '" aria-label="Constraint ' + (i + 1) + ' right-hand side"></td></tr>';
    });
    h += '</tbody></table></div>';
    h += '<p class="muted small-text">All variables are &ge; 0. Entries may be integers, fractions (3/4), or decimals. The dual simplex method needs a dual feasible start: for minimize, every c<sub>j</sub> &ge; 0.</p>';
    h += btn('load-custom', 'Load my LP', 'primary');
    $('custom-editor').innerHTML = h;
  }

  function loadCustom() {
    const cu = state.custom;
    const bad = [];
    const parse = (s, where) => { const q = R.parse(s); if (!q) bad.push(where); return q; };
    const c = cu.c.map((s, j) => parse(s, 'c' + (j + 1)));
    const rows = cu.rows.map((row, i) => ({
      a: row.a.map((s, j) => parse(s, 'row ' + (i + 1) + ', x' + (j + 1))),
      type: row.type,
      b: parse(row.b, 'row ' + (i + 1) + ', RHS'),
    }));
    if (bad.length) {
      $('problem-msg').innerHTML = msgHTML('err', 'These entries could not be read: ' + esc(bad.join('; ')) + '.');
      return;
    }
    rows.forEach((row, i) => {
      if (row.a.every(v => v.isZero())) bad.push(i + 1);
    });
    if (bad.length) {
      $('problem-msg').innerHTML = msgHTML('err', 'Constraint ' + bad.join(', ') + ' has all coefficients 0.');
      return;
    }
    loadProblem({ id: 'custom', title: 'Your LP', note: '', source: 'Entered by you', sense: cu.sense, symbol: 'x', c, rows });
  }

  // ------------------------------------------------------------------ rendering
  /** The LP in display form; constraints are numbered (1), (2), ... when numbered is true. */
  function lpHTML(p, numbered) {
    const names = p.c.map((_, j) => p.symbol + (j + 1));
    let h = '<div class="lp">';
    h += '<div><span class="kw">' + (p.sense === 'max' ? 'maximize' : 'minimize') + '</span>' + linearHTML(p.c, names) + '</div>';
    h += '<div class="kw">subject to</div><table><tbody>';
    p.rows.forEach((r, i) => {
      h += '<tr><td class="lhs">' + linearHTML(r.a, names) + '</td><td class="rel">' + REL[r.type] + '</td><td>' + fmt(r.b) + '</td>' +
        (numbered ? '<td class="tag">(' + (i + 1) + ')</td>' : '') + '</tr>';
    });
    h += '<tr><td class="lhs">' + names.map(varHTML).join(', ') + '</td><td class="rel">&ge;</td><td>0</td>' + (numbered ? '<td></td>' : '') + '</tr></tbody></table></div>';
    return h;
  }

  function sourceHTML(p) {
    return p && p.source ? '<p class="psource"><span class="tag">Source</span>' + esc(p.source) + '</p>' : '';
  }

  function renderProblem() {
    const p = state.problem;
    if (!p) { $('problem-view').innerHTML = ''; return; }
    let h = '<div class="ptitle">' + esc(p.title || 'Problem') + sourceHTML(p) + '</div>' + lpHTML(p, true);
    if (p.note) h += '<p class="pnote">' + esc(p.note) + '</p>';
    $('problem-view').innerHTML = h;
  }

  /** Ratio test of pivot row r as bars (shortest bar = minimum ratio). */
  function ratioBarsHTML(T, r) {
    const mins = TB.minRatioColumns(T, r);
    const cand = TB.enteringCandidates(T, r);
    const maxRatio = cand.reduce((mx, c) => Math.max(mx, c.ratio.toNumber()), 0) || 1;
    let h = '<div class="ratio-bars"><span class="hdr">column</span><span class="hdr">d<sub>j</sub></span><span class="hdr">a<sub>rj</sub></span><span class="hdr"></span><span class="hdr">|d<sub>j</sub> &divide; a<sub>rj</sub>|</span>';
    for (let j = 0; j < T.names.length; j++) {
      if (T.basis.indexOf(j) >= 0) continue;
      const a = T.rows[r][j];
      const d = T.rows[0][j];
      if (a.isNeg()) {
        const ratio = d.div(a);
        const cls = mins.indexOf(j) >= 0 ? 'best' : '';
        const w = Math.max(3, ratio.toNumber() / maxRatio * 100);
        h += '<span class="var ' + cls + '">' + varHTML(T.names[j]) + '</span><span class="' + cls + '">' + fmt(d) + '</span><span class="' + cls + '">' + fmt(a) + '</span>' +
          '<span class="track ' + cls + '"><span class="fill" style="width:' + w.toFixed(1) + '%"></span></span><span class="' + cls + '">' + fmt(ratio) + '</span>';
      } else {
        h += '<span class="var na">' + varHTML(T.names[j]) + '</span><span class="na">' + fmt(d) + '</span><span class="na">' + fmt(a) + '</span><span class="track"></span><span class="na">a<sub>rj</sub> &ge; 0</span>';
      }
    }
    return h + '</div>';
  }

  function renderStep() {
    const T = state.T;
    const it = state.history.length + 1;
    let eyebrow = '';
    let title = 'Choose a problem';
    let text = 'Pick a book example, generate a random LP, or enter your own LP above.';
    // the eyebrow numbers the phases like the stepper: 1 Build, 2 Start, 3 Leave, 4 Enter, 5 Pivot, 6 Done
    const of = n => 'Step ' + n + ' of ' + STEPS.length + ' &middot; ';
    switch (state.phase) {
      case 'build':
        eyebrow = of(1) + 'setup';
        title = 'Build the initial tableau';
        text = 'Multiply every &ge; constraint by ' + MINUS + '1, add one slack variable per row, and write row 0 as ' + varHTML(zeroName(T)) + ' ' + MINUS + ' c&middot;x = 0' + (state.problem.sense === 'max' ? ' for the min problem min ' + MINUS + 'c&middot;x (a maximize problem is converted)' : '') + '. An &ldquo;=&rdquo; constraint becomes two rows (&le; and &ge;). Type integers, fractions such as ' + MINUS + '5/4, or decimals such as ' + MINUS + '1.25, then check each row. Press Enter in a row to check it.';
        break;
      case 'start':
        eyebrow = of(2) + 'setup';
        title = 'Can the dual simplex method start here?';
        text = 'The dual simplex method starts from a basic solution that is dual feasible (every row-0 entry &le; 0) but primal infeasible (some basic variable &lt; 0). Which describes this tableau?';
        break;
      case 'leave':
        eyebrow = of(3) + 'iteration ' + it;
        title = 'Choose the leaving variable';
        text = 'Click the row of a basic variable whose value (RHS) is negative. If every basic variable is &ge; 0, the tableau is optimal.' + (state.settings.leavingRule === 'most' ? ' Rule in Settings: most negative only.' : '');
        break;
      case 'enter':
        eyebrow = of(4) + 'iteration ' + it;
        title = 'Choose the entering variable';
        text = 'Pivot row: ' + varHTML(rowLabel(T, state.r)) + '. Click a column whose entry in the pivot row is negative and whose ratio |row-0 entry &divide; pivot-row entry| is the minimum. If the pivot row has no negative entry, the LP is infeasible.';
        break;
      case 'pivot': {
        const p = T.rows[state.r][state.k];
        eyebrow = of(5) + 'iteration ' + it;
        title = 'Compute the new tableau';
        text = 'Pivot on row ' + varHTML(rowLabel(T, state.r)) + ', column ' + varHTML(T.names[state.k]) + ' (pivot term ' + fmt(p) + '). Divide the pivot row by ' + fmt(p) + '. Then, for every other row, subtract (its entry in column ' + varHTML(T.names[state.k]) + ') &times; (new pivot row). Fill in the rows yourself, or click Show for any row you want the program to do.';
        break;
      }
      case 'optimal':
        eyebrow = of(6) + 'finished after ' + state.history.length + ' iteration' + (state.history.length === 1 ? '' : 's');
        title = 'Optimal';
        text = 'Every basic variable is &ge; 0 and every row-0 entry is &le; 0, so this basic solution is primal and dual feasible, hence optimal.';
        break;
      case 'infeasible':
        eyebrow = of(6) + 'finished after ' + state.history.length + ' iteration' + (state.history.length === 1 ? '' : 's');
        title = 'The LP is infeasible';
        text = 'The pivot row has a negative RHS and no negative entry, so its equation has no solution with all variables &ge; 0.';
        break;
      case 'cannot':
        eyebrow = of(6) + 'stopped';
        title = 'The dual simplex method cannot start here';
        text = 'The starting tableau is not dual feasible.';
        break;
      default:
        break;
    }
    $('step-eyebrow').innerHTML = eyebrow;
    $('step-title').innerHTML = title;
    $('step-text').innerHTML = text;
  }

  function renderStepper() {
    const el = $('stepper');
    if (!(state.phase in STEP_INDEX)) { el.innerHTML = ''; return; }
    const cur = STEP_INDEX[state.phase];
    el.innerHTML = STEPS.map((label, i) => {
      let cls = i < cur ? 'done' : (i === cur ? 'current' : '');
      if (i === 0 && state.buildSkipped) cls = 'skipped';
      const mark = cls === 'done' ? '&#10003;' : String(i + 1);
      const skipped = cls === 'skipped' ? '<span class="sr-only"> (skipped)</span>' : '';
      return '<li class="' + cls + '"' + (i === cur ? ' aria-current="step"' : '') + '><span class="n">' + mark + '</span>' + label + skipped + '</li>';
    }).join('');
  }

  function negativeTotal(T) {
    let s = R.ZERO;
    for (let i = 1; i <= T.m; i++) {
      const v = TB.rhs(T, i);
      if (v.isNeg()) s = s.sub(v);
    }
    return s;
  }

  function tile(v, label, unit, cls, extra) {
    return '<div class="tile' + (extra ? ' ' + extra : '') + '"><div class="v ' + (cls || '') + '">' + v + '</div><div class="l">' + label + '</div><div class="u">' + unit + '</div></div>';
  }

  function renderStats() {
    const el = $('stats');
    if (!state.T || !(state.phase in STEP_INDEX) || state.phase === 'build') { el.innerHTML = ''; return; }
    const T = state.T;
    const negs = TB.negativeRows(T).length;
    const total = negativeTotal(T);
    const zs = state.history.map(h => h.z0).concat([TB.rhs(T, 0)]);
    let h = tile(fmt(TB.rhs(T, 0)), 'RHS of row 0', 'dual objective b&middot;y', 'acc');
    h += tile(String(state.history.length), 'Pivots so far', state.phase === 'optimal' || state.phase === 'infeasible' ? 'finished' : 'now: iteration ' + (state.history.length + 1), '');
    h += tile(String(negs), 'Negative basic variables', negs ? 'primal infeasible' : 'primal feasible', negs ? 'bad' : 'good');
    h += tile(fmt(total), 'Total infeasibility', '&Sigma; max(0, ' + MINUS + 'x<sub>B</sub>)', total.isZero() ? 'good' : 'bad');
    h += '<div class="tile wide"><div class="l">RHS of row 0 after each iteration (never decreases)</div>' +
      DS.Plot.sparkline(zs.map(q => q.toNumber()), zs.map(fmt)) + '</div>';
    el.innerHTML = h;
  }

  function plotTableaux() {
    const list = state.history.map(h => h.T);
    if (state.T) list.push(state.T);
    return list;
  }

  function renderPlots() {
    const p = state.problem;
    if (!p || !(state.phase in STEP_INDEX)) {
      $('plot-view').innerHTML = '';
      $('plot-tabs').innerHTML = '';
      $('plot-note').innerHTML = '';
      return;
    }
    const tabs = plotTableaux();
    const primal = DS.Plot.primalSpec(p, tabs, { animateLast: state.justPivoted });
    const dual = DS.Plot.dualSpec(p, tabs);
    const avail = [];
    if (primal) avail.push('primal');
    if (dual) avail.push('dual');
    if (!avail.length) {
      $('plot-tabs').innerHTML = '';
      $('plot-title').textContent = 'Geometry';
      $('plot-view').innerHTML = '<div class="plot-empty">Pictures are drawn for problems with 2 variables (primal space) or min problems with 2 inequality constraints (dual space). This problem has ' + p.c.length + ' variable' + (p.c.length === 1 ? '' : 's') + ' and ' + p.rows.length + ' constraint' + (p.rows.length === 1 ? '' : 's') + '.</div>';
      $('plot-note').innerHTML = '';
      return;
    }
    if (avail.indexOf(state.plotView) < 0) state.plotView = avail[0];
    $('plot-tabs').innerHTML = avail.length > 1 ? avail.map(v => '<button type="button" data-plot="' + v + '" aria-pressed="' + (v === state.plotView) + '">' + (v === 'primal' ? 'Primal x' : 'Dual y') + '</button>').join('') : '';
    $('plot-title').textContent = state.plotView === 'primal' ? 'Primal space' : 'Dual space';
    plotWidth = plotSize().w;
    $('plot-view').innerHTML = DS.Plot.svg(state.plotView === 'primal' ? primal : dual, plotSize());
    $('plot-note').innerHTML = state.plotView === 'primal' ? PRIMAL_NOTE : DUAL_NOTE;
  }

  /** Lay the picture out at the width it is shown, so 1 SVG unit = 1 CSS pixel and its text keeps its size. */
  let plotWidth = 0;
  function plotSize() {
    const el = $('plot-view');
    const inner = el ? el.clientWidth - 16 : 0; // .plot-view has 8px side padding
    const w = Math.round(Math.max(300, Math.min(600, inner > 0 ? inner : 440)));
    return { w, h: Math.round(w * 0.78) };
  }


  function renderTableauArea() {
    const T = state.T;
    let h = '';
    switch (state.phase) {
      case 'build':
        // the LP to transcribe, so the student does not have to scroll back to section 02
        h = '<div class="lp-ref"><div class="lp-ref-h">' + esc(state.problem.title || 'Problem') + '</div>' + lpHTML(state.problem, true) + sourceHTML(state.problem) + '</div>';
        break;
      case 'start':
        h = tableauHTML(T, { caption: 'Initial tableau', linkRows: true });
        break;
      case 'leave': {
        const prev = state.justPivoted && state.history.length ? state.history[state.history.length - 1].T : null;
        h = tableauHTML(T, { selectRows: true, linkRows: true, changedFrom: prev, caption: 'Current tableau &middot; click a row' + (prev ? ' &middot; changed entries flash' : '') });
        break;
      }
      case 'enter':
        h = tableauHTML(T, { selectCols: true, linkRows: true, pivotRow: state.r, caption: 'Current tableau &middot; click a column' });
        break;
      case 'pivot':
        h = tableauHTML(T, { pivotRow: state.r, pivotCol: state.k, linkRows: true, caption: 'Current tableau &middot; pivot term highlighted' });
        break;
      case 'optimal':
        h = tableauHTML(T, { caption: 'Optimal tableau', linkRows: true });
        break;
      case 'infeasible':
        h = tableauHTML(T, { pivotRow: state.r, markNegative: true, linkRows: true, caption: 'Final tableau' });
        break;
      case 'cannot':
        h = tableauHTML(T, { caption: 'Initial tableau', linkRows: true });
        break;
      default:
        break;
    }
    $('tableau-view').innerHTML = h;
  }

  function renderGrid() {
    if (state.phase === 'build') $('grid-view').innerHTML = gridHTML('Initial tableau: fill in every entry');
    else if (state.phase === 'pivot') $('grid-view').innerHTML = gridHTML('New tableau after the pivot');
    else $('grid-view').innerHTML = '';
  }

  function renderControls() {
    let h = '';
    switch (state.phase) {
      case 'build':
        h = allRowsDone() ? btn('continue-build', 'Continue to step 2: Start', 'primary')
          : btn('check-all', 'Check all rows', 'primary') + btn('show-all', 'Show all rows', 'ghost');
        break;
      case 'start':
        h = '<div class="choices" role="group" aria-label="Starting condition">'
          + START_OPTIONS.map((o, idx) => '<button type="button" class="choice" data-start="' + idx + '">' + o.text + '</button>').join('')
          + '</div>' + btn('answer-start', 'Show answer', 'ghost');
        break;
      case 'leave':
        h = btn('optimal', 'Tableau is optimal') + btn('hint-leave', state.hints.leave ? 'Hide hint' : 'Hint', 'ghost') + btn('answer-leave', 'Show answer', 'ghost');
        break;
      case 'enter':
        h = btn('infeasible', 'No entering variable: LP infeasible') + btn('hint-enter', state.hints.enter ? 'Hide ratio test' : 'Hint: ratio test', 'ghost')
          + btn('answer-enter', 'Show answer', 'ghost') + btn('back-leave', 'Pick another leaving row', 'ghost');
        break;
      case 'pivot':
        h = allRowsDone() ? btn('continue-pivot', 'Next iteration', 'primary')
          : btn('check-all', 'Check all rows', 'primary') + btn('show-all', 'Show all rows', 'ghost') + btn('hint-pivot', state.hints.pivot ? 'Hide row operations' : 'Hint: row operations', 'ghost');
        break;
      case 'optimal':
      case 'infeasible':
      case 'cannot':
        h = btn('restart', 'Restart this problem') + btn('random-again', 'New random problem', 'primary');
        break;
      default:
        break;
    }
    if (['build', 'start', 'leave', 'enter', 'pivot'].indexOf(state.phase) >= 0) h += btn('restart', 'Restart problem', 'ghost subtle');
    $('controls').innerHTML = h;
  }

  const ICONS = {
    ok: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    err: '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg>',
    info: '<svg viewBox="0 0 24 24"><path d="M12 10.5v7"/><circle cx="12" cy="6.6" r="1.5" fill="currentColor" stroke="none"/></svg>',
  };
  const ICON_LABEL = { ok: 'Correct', err: 'Check this', info: 'Note' };

  function msgHTML(kind, html, extraClass) {
    return '<div class="msg ' + kind + (extraClass ? ' ' + extraClass : '') + '"><span class="ic" role="img" aria-label="' + ICON_LABEL[kind] + '">' + ICONS[kind] + '</span><div>' + html + '</div></div>';
  }

  function renderFeedback() {
    $('feedback').innerHTML = state.feedback.map((f, idx) => msgHTML(f.kind, f.html, idx > 0 ? 'old' : '')).join('');
  }

  function renderHint() {
    const T = state.T;
    let h = '';
    if (state.phase === 'leave' && state.hints.leave) {
      const vals = [];
      for (let i = 1; i <= T.m; i++) vals.push(varHTML(rowLabel(T, i)) + ' = ' + fmt(TB.rhs(T, i)));
      h = '<p>The basic variables take the values in the RHS column: ' + listHTML(vals) + '. A basic variable with a negative value violates its nonnegativity constraint; any of those may leave.</p>';
    } else if (state.phase === 'enter' && state.hints.enter) {
      const r = state.r;
      h = '<p>Ratio test on pivot row ' + varHTML(rowLabel(T, r)) + '. Only negative pivot-row entries are eligible; the shortest bar is the minimum ratio.</p>';
      h += ratioBarsHTML(T, r) + '<p class="muted small-text" style="margin-top:8px">Basic columns are omitted: their pivot-row entries are 0.</p>';
    } else if (state.phase === 'pivot' && state.hints.pivot) {
      h = '<p>Row operations for this pivot:</p><ul>';
      const order = [state.r];
      for (let i = 0; i <= T.m; i++) if (i !== state.r) order.push(i);
      order.forEach(i => { h += '<li>' + pivotRowHint(i) + '</li>'; });
      h += '</ul>';
    }
    $('hint-view').innerHTML = h;
  }

  function renderValues() {
    const T = state.T;
    const show = state.settings.showValues && ['leave', 'enter', 'pivot', 'optimal', 'infeasible'].indexOf(state.phase) >= 0;
    if (!show) { $('values-view').innerHTML = ''; return; }
    const x = TB.basicSolution(T);
    const y = TB.dualSolution(T, state.problem);
    let h = '<h4>Primal basic solution</h4><div class="table-scroll"><table class="vals"><thead><tr><th scope="col"></th>';
    T.names.forEach(nm => { h += '<th scope="col">' + varHTML(nm) + '</th>'; });
    h += '</tr></thead><tbody><tr><th scope="row">value</th>';
    x.forEach(v => { h += '<td class="' + (v.isNeg() ? 'neg' : '') + '">' + fmt(v) + '</td>'; });
    h += '</tr></tbody></table></div>';
    h += '<h4 style="margin-top:14px">Dual solution read from row 0</h4><div class="chips">' +
      y.map((v, i) => '<span class="chip">y<sub>' + (i + 1) + '</sub> = ' + fmt(v) + '</span>').join('') + '</div>';
    h += '<p>c&middot;x = b&middot;y = ' + fmt(TB.objectiveValue(T)) + ' for this complementary pair. y<sub>i</sub> = ' + MINUS + '(row-0 entry under the slack) for a &ge; constraint, and the entry itself for a &le; constraint' + (T.sense === 'max' ? ', with the sign flipped back because the tableau minimizes ' + MINUS + 'c&middot;x' : '') + '.</p>';
    $('values-view').innerHTML = h;
  }

  function renderResult() {
    const T = state.T;
    const p = state.problem;
    let h = '';
    let bad = false;
    if (state.phase === 'optimal') {
      const x = TB.basicSolution(T);
      const y = TB.dualSolution(T, p);
      const names = origNames(T);
      let by = R.ZERO;
      p.rows.forEach((row, i) => { by = by.add(row.b.mul(y[i])); });
      h = '<div class="eyebrow">Optimal value</div><div class="big">' + fmt(TB.objectiveValue(T)) + '</div>';
      h += '<p>' + (p.sense === 'max' ? 'maximize ' : 'minimize ') + linearHTML(p.c, names) + ' at ' + listHTML(names.map((nm, j) => varHTML(nm) + ' = ' + fmt(x[j]))) + (T.names.length > T.n ? '; slacks ' + listHTML(T.names.slice(T.n).map((nm, s) => varHTML(nm) + ' = ' + fmt(x[T.n + s]))) : '') + '.</p>';
      h += '<p>Optimal dual solution y = (' + y.map(fmt).join(', ') + '), with b&middot;y = ' + fmt(by) + ', equal to the primal value (strong duality).</p>';
      const its = state.history.length;
      const self = state.history.reduce((s, e) => s + (e.total !== null ? e.total - e.shown : 0), 0);
      const all = state.history.reduce((s, e) => s + (e.total !== null ? e.total : 0), 0);
      h += '<p class="muted small-text">' + its + ' iteration' + (its === 1 ? '' : 's') + (all ? '; you computed ' + self + ' of ' + all + ' pivot rows yourself' : '') + '.</p>';
    } else if (state.phase === 'infeasible') {
      bad = true;
      const r = state.r;
      const cert = TB.infeasibilityCertificate(T, r);
      const allCoef = T.rows[r].slice(0, T.names.length);
      const names = origNames(T);
      h = '<h3>The LP is infeasible</h3>';
      h += '<p>Row ' + varHTML(rowLabel(T, r)) + ' reads ' + linearHTML(allCoef, T.names) + ' = ' + fmt(cert.rhs) + '. Every coefficient is &ge; 0 and the right-hand side is negative, so no x &ge; 0 satisfies it.</p>';
      const terms = [];
      cert.w.forEach((w, i) => {
        if (w.isZero()) return;
        const row0 = state.T0.rows[i + 1];
        terms.push(fmt(w) + ' &times; (' + linearHTML(row0.slice(0, T.n), names) + ' &le; ' + fmt(TB.rhs(state.T0, i + 1)) + ')');
      });
      h += '<p>Certificate: the slack columns of this row give the multipliers w = (' + cert.w.map(fmt).join(', ') + ') of the initial rows written as &le; constraints. ' + terms.join(' + ') + ' gives ' + linearHTML(cert.coef, names) + ' &le; ' + fmt(cert.rhs) + ', which contradicts x &ge; 0.</p>';
      h += '<p>In the dual LP this row is a ray along which the dual objective is unbounded, so by weak duality the primal LP has no feasible solution (Section 6.2).</p>';
    } else if (state.phase === 'cannot') {
      bad = true;
      h = '<h3>No dual feasible start</h3><p>Row-0 entries ' + positiveRow0List(T) + ' are positive. For a minimize problem this happens when some c<sub>j</sub> &lt; 0 (for maximize, when some c<sub>j</sub> &gt; 0). The slack basis is then not dual feasible, so the dual simplex method of Section 6.2 cannot start from it. Use the primal simplex method of Chapter 5, or change the problem.</p>';
    }
    const el = $('result-view');
    el.className = 'result-view' + (bad ? ' bad' : '');
    el.innerHTML = h;
  }

  function renderHistory() {
    if (state.history.length === 0) {
      $('history-view').innerHTML = '<p class="history-empty">Completed iterations appear here, each with the tableau it started from and its pivot term.</p>';
      return;
    }
    let h = '';
    state.history.forEach((e, idx) => {
      h += '<article class="hist-item"><div class="hk">Iteration ' + (idx + 1) + '</div>';
      h += '<p>' + varHTML(e.leaving) + ' = ' + fmt(e.leavingValue) + ' left, ' + varHTML(e.entering) + ' entered with ratio ' + fmt(e.ratio) + '. RHS of row 0: ' + fmt(e.z0) + ' &rarr; ' + fmt(e.z1) + '.</p>';
      h += '<div class="table-scroll">' + tableauHTML(e.T, { compact: true, pivotRow: e.r, pivotCol: e.k }) + '</div></article>';
    });
    $('history-view').innerHTML = h;
  }

  function renderAll() {
    renderProblem();
    renderStepper();
    renderStep();
    renderTableauArea();
    renderGrid();
    renderControls();
    renderFeedback();
    renderHint();
    renderResult();
    renderPlots();
    renderStats();
    renderValues();
    renderHistory();
    state.justPivoted = false;
  }

  // ------------------------------------------------------------------ events
  function onClick(ev) {
    const t = ev.target;
    if (!t.closest) return;
    const tab = t.closest('[data-tab]');
    if (tab) { switchTab(tab.getAttribute('data-tab')); return; }

    // "Try it here" links in Further study: load a book problem into Practice
    const load = t.closest('[data-load]');
    if (load) {
      const i = state.book.findIndex(p => p.id === load.getAttribute('data-load'));
      if (i >= 0) {
        ev.preventDefault();
        switchTab('book');
        $('book-select').value = String(i);
        loadProblem(state.book[i]);
      }
      return;
    }
    const openTab = t.closest('[data-open-tab]');
    if (openTab) { switchTab(openTab.getAttribute('data-open-tab')); return; }

    const plotBtn = t.closest('[data-plot]');
    if (plotBtn) { state.plotView = plotBtn.getAttribute('data-plot'); renderPlots(); return; }

    const start = t.closest('[data-start]');
    if (start) { answerStart(parseInt(start.getAttribute('data-start'), 10)); return; }

    const pickRow = t.closest('[data-pick-row]');
    if (pickRow && state.phase === 'leave') { chooseRow(parseInt(pickRow.getAttribute('data-pick-row'), 10)); return; }

    const pickCol = t.closest('[data-pick-col]');
    if (pickCol && state.phase === 'enter') { chooseCol(parseInt(pickCol.getAttribute('data-pick-col'), 10)); return; }

    const actEl = t.closest('[data-act]');
    if (!actEl) return;
    const act = actEl.getAttribute('data-act');
    const row = actEl.hasAttribute('data-row') ? parseInt(actEl.getAttribute('data-row'), 10) : null;
    switch (act) {
      case 'check-row': {
        const res = checkRow(row);
        const rep = rowReport(row, res);
        fb(rep.kind, rep.html);
        afterGridChange(row);
        break;
      }
      case 'show-row':
        showRow(row);
        fb('info', 'Row ' + varHTML(rowLabel(state.key, row)) + ' filled in.' + (state.phase === 'pivot' ? ' ' + pivotRowHint(row) : ''));
        afterGridChange(row);
        break;
      case 'check-all': {
        const bad = [];
        for (let i = 0; i < state.grid.rowDone.length; i++) {
          if (state.grid.rowDone[i]) continue;
          const res = checkRow(i);
          if (!res.ok) bad.push(i);
        }
        if (bad.length) {
          const first = rowReport(bad[0], checkRow(bad[0]));
          fb('err', 'Rows with errors or empty cells: ' + listHTML(bad.map(i => varHTML(rowLabel(state.key, i)))) + '. ' + first.html);
          afterGridChange(bad[0]);
        } else {
          afterGridChange(null);
        }
        break;
      }
      case 'show-all':
        for (let i = 0; i < state.grid.rowDone.length; i++) showRow(i);
        afterGridChange(null);
        break;
      case 'continue-build': continueBuild(); break;
      case 'continue-pivot': if (allRowsDone()) commitPivot(); break;
      case 'optimal': declareOptimal(); break;
      case 'infeasible': declareInfeasible(); break;
      case 'hint-leave': state.hints.leave = !state.hints.leave; renderHint(); renderControls(); break;
      case 'hint-enter': state.hints.enter = !state.hints.enter; renderHint(); renderControls(); break;
      case 'hint-pivot': state.hints.pivot = !state.hints.pivot; renderHint(); renderControls(); break;
      case 'answer-start': showAnswer('start'); break;
      case 'answer-leave': showAnswer('leave'); break;
      case 'answer-enter': showAnswer('enter'); break;
      case 'back-leave': backToLeave(); break;
      case 'restart': if (state.problem) loadProblem(state.problem); break;
      case 'random-again': switchTab('random'); randomFromUI(); break;
      case 'load-book': {
        const idx = parseInt($('book-select').value, 10);
        loadProblem(state.book[idx]);
        break;
      }
      case 'gen-random': randomFromUI(); break;
      case 'load-custom': loadCustom(); break;
      default: break;
    }
  }

  function onInput(ev) {
    const t = ev.target;
    if (t.hasAttribute('data-gr') && state.grid) {
      const i = parseInt(t.getAttribute('data-gr'), 10);
      const j = parseInt(t.getAttribute('data-gc'), 10);
      state.grid.inputs[i][j] = t.value;
      if (state.grid.status[i][j]) {
        state.grid.status[i][j] = '';
        t.parentElement.className = 'cell' + (j === state.key.names.length ? ' rhs' : '');
      }
      return;
    }
    const cu = t.getAttribute('data-cu');
    if (cu && state.custom) {
      const i = parseInt(t.getAttribute('data-i'), 10);
      const j = parseInt(t.getAttribute('data-j'), 10);
      if (cu === 'c') state.custom.c[j] = t.value;
      else if (cu === 'a') state.custom.rows[i].a[j] = t.value;
      else if (cu === 'b') state.custom.rows[i].b = t.value;
    }
  }

  function onChange(ev) {
    const t = ev.target;
    if (t.closest('#settings-panel') && t.name) {
      const before = state.settings.numFmt;
      state.settings[t.name] = t.type === 'checkbox' ? t.checked : t.value;
      saveSettings();
      if (t.name === 'numFmt' && before !== state.settings.numFmt) {
        renderAll();
        if (DS.Walkthrough && DS.Walkthrough.player) DS.Walkthrough.player.refresh();
      } else if (t.name === 'showValues') renderValues();
      else if (t.name === 'leavingRule') renderStep();
      return;
    }
    if (t.id === 'cu-sense') { state.custom.sense = t.value; return; }
    if (t.id === 'cu-n' || t.id === 'cu-m') {
      resizeCustom(parseInt($('cu-n').value, 10), parseInt($('cu-m').value, 10));
      renderCustomEditor();
      return;
    }
    if (t.getAttribute('data-cu') === 'type') {
      state.custom.rows[parseInt(t.getAttribute('data-i'), 10)].type = t.value;
    }
  }

  function onKeyDown(ev) {
    const t = ev.target;
    if (ev.key === 'Enter' && t.hasAttribute && t.hasAttribute('data-gr') && state.grid) {
      ev.preventDefault();
      const i = parseInt(t.getAttribute('data-gr'), 10);
      if (state.grid.rowDone[i]) return;
      const res = checkRow(i);
      const rep = rowReport(i, res);
      fb(rep.kind, rep.html);
      afterGridChange(i);
    }
  }

  function onMouseOver(ev) {
    if (!ev.target.closest) return;
    // column highlight while choosing the entering variable
    const cell = ev.target.closest('table.select-cols [data-pick-col]');
    document.querySelectorAll('.col-hover').forEach(e => e.classList.remove('col-hover'));
    if (cell) {
      const j = cell.getAttribute('data-pick-col');
      cell.closest('table').querySelectorAll('[data-pick-col="' + j + '"]').forEach(e => {
        (e.tagName === 'BUTTON' ? e.parentElement : e).classList.add('col-hover');
      });
    }
    // tableau row -> the line in the primal picture that its basic variable measures
    document.querySelectorAll('#plot-view .hl').forEach(e => e.classList.remove('hl'));
    const tr = ev.target.closest('#tableau-view tr[data-ri]');
    if (tr && state.T && state.plotView === 'primal') {
      const key = DS.Plot.lineKeyOfRow(state.T, parseInt(tr.getAttribute('data-ri'), 10));
      document.querySelectorAll('#plot-view [data-line="' + key + '"]').forEach(e => e.classList.add('hl'));
    }
  }

  function currentTheme() {
    const t = document.documentElement.getAttribute('data-theme');
    if (t === 'light' || t === 'dark') return t;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }

  function toggleTheme() {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
  }

  function switchTab(name) {
    document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.getAttribute('data-tab') === name ? 'true' : 'false'));
    ['book', 'random', 'custom'].forEach(n => { $('tab-' + n).hidden = n !== name; });
  }

  // ------------------------------------------------------------------ init
  function init() {
    loadSettings();
    syncSettingsUI();
    state.book = PB.bookExamples();
    $('book-select').innerHTML = state.book.map((p, i) => '<option value="' + i + '">' + esc(p.title) + '</option>').join('');
    state.custom = defaultCustom();
    renderCustomEditor();
    document.addEventListener('click', onClick);
    document.addEventListener('input', onInput);
    document.addEventListener('change', onChange);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mouseover', onMouseOver);
    $('theme-toggle').addEventListener('click', toggleTheme);
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { if (state.problem && Math.abs(plotSize().w - plotWidth) >= 24) renderPlots(); }, 160);
    });
    loadProblem(state.book[0], { quiet: true });
  }

  DS.App = {
    state,
    loadProblem,
    ui: { tableauHTML, ratioBarsHTML, lpHTML, linearHTML, varHTML, fmt, rowLabel, esc },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(globalThis.DS = globalThis.DS || {});
