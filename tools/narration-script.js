// Prints the spoken narration of the Method walkthrough as JSON, for tools/make_narration.py.
// The text comes from the page's own code (describe + DS.App.ui), so the recording says exactly what
// the player would say.  Run from the repository root:
//   jsc tools/dom-stub.js js/fraction.js js/tableau.js js/problems.js js/plot.js js/app.js js/walkthrough.js tools/narration-script.js > tools/narration-script.json
(function (DS) {
  'use strict';
  const WT = DS.Walkthrough;
  const p = DS.Problems.bookExamples().find(q => q.id === 'sec6.2');
  const out = { problem: p.id, steps: {} };
  // one script per number format of the Settings panel
  ['frac', 'dec'].forEach(f => {
    DS.App.state.settings.numFmt = f;
    const tl = WT.buildTimeline(p, WT.BOOK_PIVOTS[p.id]);
    out.steps[f] = tl.steps.map(s => {
      const d = WT.describe(s, { problem: p, tl, ui: DS.App.ui, pic: { shown: true, region: true } });
      return [d.sayTitle].concat(d.sentences.map(x => x.say));
    });
  });
  print(JSON.stringify(out, null, 1));
})(globalThis.DS);
