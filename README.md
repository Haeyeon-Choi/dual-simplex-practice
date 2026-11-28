# Dual Simplex Practice

**Live site: <https://haeyeon-choi.github.io/dual-simplex-practice/>**

Interactive, step-by-step practice for the dual simplex method of Section 6.2 of the course textbook
(ISYE 6661 course project):

> Craig A. Tovey. *Linear Optimization and Duality: A Modern Exposition*. 1st ed. Boca Raton, FL:
> CRC Press (Taylor & Francis Group), 2021. ISBN 978-1-4398-8746-2 (hardback), 978-1-315-11721-8 (eBook).

Problem data, tableau numbers, and conventions follow the book. The explanations, pictures, and narration
are written for this project; no text is copied from the book. Every book problem on the page shows its
source (section, tableau, or problem number).

## What is on the page

1. **Method** (section 01): an animated walkthrough of the book's Section 6.2 example with the book's own
   pivot choices (x5 leaves and x1 enters, then x3 leaves and x2 enters). Play reads every step aloud and
   moves on when the reading ends, highlighting the sentence being read. Each sentence on screen has a
   spoken version written for listening ("x 5 is minus 90, which is negative, so x 5 leaves the basis")
   instead of a symbol-by-symbol reading. By default the narration is a recording (see *Narration audio*
   below), so every visitor hears the same voice on any browser or phone. The voice menu also offers the
   browser's own voices (Web Speech API), most natural first; the listener can change the speed or turn
   the voice off. Without a voice, each step stays up for its reading time. The arrow keys step through.
2. **Problem** (02): book examples (Section 6.2 tableau (6.1), Section 6.2.1, Section 6.8 Problems 4, 5, 9),
   a random generator that keeps all entries small, and a custom LP editor.
3. **Practice** (03): the student performs every step, and each answer is checked with exact rational arithmetic:
   1. Build the initial tableau (multiply each `>=` row by -1, add slacks, row 0 = x0 - c.x = 0).
   2. Check the start condition: dual feasible (row 0 <= 0) and primal infeasible (some RHS < 0).
   3. Choose the leaving variable (a basic variable with a negative value).
   4. Choose the entering variable (minimum ratio |d_j / a_rj| over negative pivot-row entries), or declare the LP infeasible.
   5. Compute the pivot, row by row (any row can be checked or revealed).
   6. Stop at optimality (all RHS >= 0) or infeasibility (pivot row with no negative entry).
4. **Iterations** (04): every completed pivot with its tableau.
5. **Further study** (05): sections of the textbook to read next, the Section 6.8 exercises on the dual
   simplex method (with links that load Problems 4, 5, 9 into Practice), other textbooks, free lecture
   notes, papers (with DOIs), and tools. Each entry was checked against its source in November 2026.

Pictures:

- **Primal space** (problems with 2 variables): feasible region, the basic solution after each iteration,
  constraints violated by the current basic solution, and the level line c.x = (objective at the basic solution).
- **Dual space** (min problems with 2 inequality constraints): dual feasible region and the dual iterates,
  with the level line b.y = RHS of row 0.

The pictures are laid out at the width they are shown (one SVG unit = one CSS pixel), so their text keeps its
size on phones and desktops. Colors meet WCAG AA contrast (4.5:1 for text) in the light and dark themes, and
the page works with reduced motion.

## Run locally

The site is static (HTML, CSS, JavaScript; no build step).

```bash
python3 tools/serve.py
```

Then open <http://127.0.0.1:8661/>. Opening `index.html` directly also works.

## Tests

Open `tests/index.html` in a browser, or run with JavaScriptCore on macOS:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tools/dom-stub.js js/fraction.js js/tableau.js js/problems.js js/plot.js js/app.js js/narration-data.js js/walkthrough.js tests/core.test.js
```

The tests check the book's tableaux (6.1) to (6.3) entry by entry, the Section 6.2.1 path, Problems 4, 5, and 9,
the infeasibility certificate, max problems, `=` constraints, the random generator, the geometry, the sparkline
labels, the walkthrough timeline (including a start that is not dual feasible and one that is already optimal),
its narration (the book's choice in iteration 2, a degenerate pivot, max problems), the text sent to the speech
synthesizer, and that the recorded narration still matches what every step says. A module that is not loaded
counts as a failure. `tools/dom-stub.js` only lets `js/app.js` load without a browser.

## Narration audio

The Method narration is recorded with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), an open-source
text-to-speech model (Apache-2.0), voice `af_heart`: one MP3 per step in `audio/`, for both number formats
(Fractions and Decimals), with the start and end time of every sentence in `js/narration-data.js`. The text comes
from the page's own narration code, and the player uses a recording only when its text matches the step exactly;
otherwise it falls back to the browser's voice. After changing the narration text, record it again
(needs jsc, ffmpeg, and a Python environment with Kokoro):

```bash
python3 -m venv ~/Projects/.venv-kokoro && ~/Projects/.venv-kokoro/bin/pip install "kokoro>=0.9.4" soundfile
```

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tools/dom-stub.js js/fraction.js js/tableau.js js/problems.js js/plot.js js/app.js js/walkthrough.js tools/narration-script.js > tools/narration-script.json
```

```bash
~/Projects/.venv-kokoro/bin/python tools/make_narration.py af_heart
```

## Deploy with GitHub Pages

1. Create a GitHub repository and push this folder to its `main` branch.
2. In the repository: Settings > Pages > Build and deployment > Source: "Deploy from a branch", Branch: `main`, folder `/ (root)`.
3. The site appears at `https://<github-user>.github.io/<repository>/`.

## Files

| File | Contents |
| --- | --- |
| `js/fraction.js` | Exact rational numbers on BigInt |
| `js/tableau.js` | Initial tableau, pivot, dual simplex rules, dual values, infeasibility certificate |
| `js/problems.js` | Book examples with their sources, random generator |
| `js/plot.js` | SVG pictures of the primal and dual spaces, sparkline |
| `js/app.js` | User interface of the Practice section (state machine over the steps above) |
| `js/walkthrough.js` | Method section: timeline, narration text, speech, animated player |
| `js/narration-data.js` | Recorded narration: file, duration, and sentence times of every step (generated) |
| `audio/` | Recorded narration, one MP3 per distinct step text (generated) |
| `css/style.css` | Styles (light and dark themes) |
| `tests/` | Core tests |
| `tools/serve.py` | Local preview server with caching disabled |
| `tools/narration-script.js`, `tools/make_narration.py` | Export the narration text and record it |
| `tools/dom-stub.js` | Lets `js/app.js` load under jsc |

## Conventions

Tableau notation follows Tovey, Chapter 6: row 0 is the equation x0 + sum_j d_j x_j = RHS0 with d_j = -c_j initially,
so dual feasibility for a minimization problem means every row-0 entry is <= 0. A maximization problem is solved as
min -c.x. The dual value of a `>=` constraint is minus the row-0 entry under its slack; for a `<=` constraint it is
the entry itself.

## Note on the book

Example 6.1 (Section 6.1) states x7 = 5 at the starting basic solution. With x1 = 2, x2 = 1, x3 = 0 the constraint
-2x1 + x2 + x3 + x7 = 0 gives x7 = 3, so the second iteration has theta = 3/2 (not 5/2), x1 = 1/2 (not -1/2), and
optimal value -125.
