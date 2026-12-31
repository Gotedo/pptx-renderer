# Testing Guide

This project uses layered verification across two test ecosystems:

- **Unit tests** (vitest): parser/model/renderer behavior in isolation.
- **Browser package tests** (Playwright): built standalone entry, ECharts registration
  matrix, and isolated PDF.js Worker rendering in Chromium.
- **E2E tests** (pytest + Playwright): structural validation, visual comparison against PowerPoint PDF output, and baseline-driven shape/SmartArt regression.

## Fast Feedback By Change Impact

Use the affected-verification planner during implementation instead of repeating every gate after
each edit:

```bash
# Inspect the previous commit without running checks
pnpm verify:plan -- --base HEAD^

# Run only the planned fast checks
pnpm verify:affected -- --base HEAD^

# Plan explicit working files while iterating
pnpm verify:plan -- --changed-path src/renderer/ChartRenderer.ts

# Make required local visual-gate commands executable from fresh per-case reports
pnpm verify:plan -- --changed-path src/renderer/Shape3DRenderer.ts \
  --case-report test/e2e/reports/case-a.json \
  --case-report test/e2e/reports/case-b.json
```

The planner maps changed files through exact or declared-glob `affectedPaths` in
`capabilities.json`, de-duplicates their unit and Python tests, and lists the native PowerPoint case
IDs recorded by the latest historical verification record or, when no such record can exist for a
non-native render mode, its explicit `verificationCases`. A targeted run executes only those
unit/Python checks plus TypeScript type checking when runtime TypeScript changed. Browser checks
and native rendering stay visible as deferred pre-commit and pre-merge gates. Direct unit, Python,
and browser test edits run their own gate without expanding the production native scope; the shared
python-pptx generator runs its focused suite, while changed tracked case definitions still select
their declared capability. Documentation-only changes run formatting plus documentation and
distribution contract tests. A `package.json` change that modifies only the version runs build,
package, publint, and size gates without requesting native rerenders; any other package change
remains global. Any unclassified non-documentation path fails closed to the full TypeScript,
Python, typecheck, and browser plan. A capability-registry or unclassified global
runtime/control change expands the native scope to every registered capability. Shared evaluation,
provenance, evidence, and capability-loop control changes do the same and add `capability:check`.
Accepted native artifacts count as available only when their source and selected ground-truth
SHA-256 values match the recorded testcase inputs exactly; same-stem cases from another local
corpus cannot satisfy the check. Declared non-native verification cases require current local PPTX
and ground-truth artifacts but do not create a native support claim. Missing case sets, mismatched artifacts, and required local visual gates without a complete
repeatable `--case-report` set are reported explicitly instead of silently passing. Targeted Python
commands run from `test/e2e`, where the suite's fixture and testdata paths are defined.

The E2E API retries one screenshot in a fresh browser context only when the render page reports a
visual-stability timeout. Other errors fail immediately, and a second stability timeout remains a
runtime failure.

The package commands use `scripts/run-python.mjs`, preferring `PYTHON`, then the platform-specific
E2E virtual environment, then an installed Python 3 launcher. This keeps the same entry points
usable on macOS, Linux, and Windows.

Use three verification tiers:

1. **Edit loop:** `pnpm verify:affected` for affected deterministic tests, normally seconds to a
   few minutes.
2. **Pre-commit:** add the planner-requested browser suite and evaluate only its listed native
   cases. Keep the dev servers alive across cases.
3. **Pre-merge/release:** run the complete required suite, package gates, capability contract check,
   and any deliberately global native matrix.

This changes when verification runs, not what constitutes acceptance. A renderer result applies
only to the Git revision it tested. Test inputs and baselines can be reused when their source,
ground truth, browser/capture profile, and font provenance still match.

## Unit Tests

```bash
pnpm test              # Run all unit tests
pnpm test -- --watch   # Watch mode
pnpm test:coverage     # With v8 coverage report → coverage/
```

## Browser Package Tests

```bash
pnpm build
pnpm exec playwright install chromium
pnpm test:browser
```

On machines with branded Chrome but no downloaded Playwright Chromium, run
`PLAYWRIGHT_CHANNEL=chrome pnpm test:browser`. The channel applies to the complete browser suite.
For Python E2E runs, use `PPTX_E2E_BROWSER_CHANNEL=chrome`; the same value is also consumed by the
evaluation API server.

These tests load the built standalone browser artifact with a tracked PPTX, initialize
every renderer-supported ECharts series through the modular runtime, verify computed
overflow behavior for all text-axis combinations, and execute the actual outer-Worker
plus PDF.js-worker path. CI runs the PDF test against both supported PDF.js major lines;
Node-only imports are not accepted as browser compatibility evidence. The Vite test server allows
the resolved `pdfjs-dist` package root explicitly, including when a worktree's dependency symlink
points outside the worktree. Set `PDFJS_DIST_DIR` to test a different installed PDF.js package.

The dedicated `compatible-content-package.spec.ts` generates an OPC PPTX package and
loads it through the built exported `parseZip`, `buildPresentation`, `renderSlide`, and
serialization APIs. It checks eager/lazy MCE selection and nested order, decoded SVG/OLE
picture previews, and actual chart Canvas colors for local override/identity/absence while
ordinary slide colors retain the parent map. Run it alone after a build with:

```bash
pnpm exec playwright test --config test/browser/playwright.config.ts test/browser/compatible-content-package.spec.ts --workers=1
```

Other coverage specs exercise source modules for focused text, table/chart, and media/lifecycle
interactions. Keep these distinct from built-package coverage and PowerPoint oracle evidence.
Browser media tests explicitly await image decoding/playback; `handle.ready` covers scheduled
renderer work, not automatic playback or every browser decoder completion. Hidden charts can
initialize after visibility returns. H264 checks require branded Chrome; default Chromium still
runs WAV/WebM checks.

Coverage areas:

- Parser safety and correctness (ZipParser, relationship parsing, EMU/angle/PCT unit conversion)
- Shape geometry (preset shape path tests in `test/unit/shapes/presets.test.ts`)
- Renderer behavior (batching, windowed mounting, hyperlink safety)
- Color utilities (HSL/RGB conversion, lumMod/lumOff/tint/shade modifiers)

## OOXML Geometry Compiler Gate

The full-corpus compiler and emitter remain development tooling. A generated production subset
routes 29 definitions through `src/shapes/ooxmlGeometryRuntime.ts`: all 28 zero-adjustment
flowcharts in shape IDs 61-88 (20 one-path and eight ordered three-path definitions), plus `donut`
with pinned `adj=25000` default and `0..50000` handle bounds. Other presets remain handwritten.
Focused tests cover every guide-formula operator, PowerPoint
numeric deviations, predefined guides, ordered guide rebinding, adjustment overrides, every IR
section, all six path commands, path-coordinate scaling, non-circular elliptical arcs,
positive/negative sweeps, full circles, serialization rounding, runtime/build-time parity,
multi-path fill/stroke order, picture silhouettes, and error boundaries.

```bash
pnpm exec vitest run \
  test/unit/build/ooxmlGeometrySource.test.ts \
  test/unit/build/ooxmlGeometryIr.test.ts \
  test/unit/build/ooxmlGeometryPathEmitter.test.ts \
  test/unit/shapes/ooxmlGeometryRuntime.test.ts

pnpm geometry:check
```

`geometry:check` verifies the vendored ECMA archive/XML hashes, reconciliation rules, generated
catalog bytes, complete IR structural SHA-256, and default evaluation plus SVG emission of all
186 unique shapes at 216x216, 400x180, and 180x400. Each emitted profile requires all 319 paths
to be non-empty, rejects non-finite output, and has its own SHA-256. The command also verifies the
generated production-subset module byte-for-byte. These checks establish deterministic compilation
and path serialization. Browser and native PowerPoint equivalence remain separate per-shape gates.
The browser gate renders all 29 production definitions, checks the eight multi-path flowcharts as
three ordered SVG paths, and exercises donut bounds in standalone, non-uniform group, and adjusted
picture-clip contexts. The native flowchart gate compares all 28 presets against PowerPoint in 28
cases and 84 slides: square explicit paint, wide theme-reference paint, and tall rendering through a
non-identity group. The bounded donut gate remains separate. Both record per-case provenance,
runtime errors, review status, and metric deltas from a fresh clean baseline.

Report native comparisons with the exact source revision, case IDs, environment, errors,
pre-existing metric failures, new regressions, and visual-review status. A sampled run is not a
full-corpus acceptance result. Do not change thresholds or baseline images to hide failures.
The API exposes per-slide runtime failures through `evaluationErrorCount` and `evaluationErrors`;
they are excluded from visual metrics and reported as runtime errors. The batch runner retries
HTTP and per-slide runtime errors once by default (`--retries`) for explicit and discovered cases.
Unresolved native questions (including negative percent-stacked chart normalization and text
inheritance through some empty body-property/autofit combinations) need specific native evidence.

## E2E Tests

### Setup

```bash
cd test/e2e
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
playwright install chromium
```

`pytest-timeout` is installed by the E2E package and enforces the suite-wide 180-second per-test
limit. The suite uses explicit `asyncio.run(...)` calls rather than pytest async test functions.

### Running

```bash
# Start dev servers first (from project root)
pnpm dev:e2e    # Vite :5173 + Python API :8080

# Then run tests
cd test/e2e
pytest -v                       # All E2E layers
pytest test_structural.py -v    # Layer 1: model structure vs ground truth
pytest test_visual.py -v        # Layer 2: HTML screenshots vs PDF (SSIM >= 0.65/slide)
pytest test_regression.py -v    # Layer 3: scores vs stored baselines
```

The default corpus is `testdata/cases`. Windows-generated oracle cases live under
`testdata/windows-cases` and can be selected without changing test code:

```bash
pytest -v --testdata-source=windows    # Windows-generated cases only
pytest -v --testdata-source=all        # Default + Windows-generated cases

# Equivalent environment override:
PPTX_E2E_TESTDATA_SOURCE=windows pytest test_visual.py -v
```

Windows case ids are encoded with a `win__` prefix during pytest
parametrization so baseline/report filenames stay distinct from default cases.

### Local Corpus Contract

Binary oracle artifacts stay local under `test/e2e/testdata/` and are ignored by Git:

- `cases/{stem}/source.pptx`
- `cases/{stem}/ground-truth.pdf`
- optional `cases/{stem}/slides/slide{N}.png`

Keep the generator, tracked case JSON, and its `coverage` metadata in the repository. This
preserves case IDs, intended OOXML features, required fonts, and the native-oracle requirement
without committing large or licensed files. Generation reports record SHA-256 hashes for local
artifacts; visual evaluation reports independently fingerprint the exact inputs they consumed.

### Test Layers

| Layer               | File                             | What it checks                                              |
| ------------------- | -------------------------------- | ----------------------------------------------------------- |
| Structural          | `test_structural.py`             | Word coverage, shape count/position from exported model     |
| Visual              | `test_visual.py`                 | SSIM between HTML screenshots and PDF pages                 |
| Regression          | `test_regression.py`             | No score drops > 0.02 SSIM or 2% text coverage vs baselines |
| Baseline generation | `test_oracle_case_generation.py` | Baseline case JSON validity and generation pipeline         |

## Baseline-Driven Shape/SmartArt Evaluation

The baseline pipeline is the primary tool for expanding and verifying rendering quality. It generates isolated test cases (one shape or SmartArt layout per slide), renders them, and compares against PowerPoint output.

### Running Baseline Evaluation

```bash
cd test/e2e
source .venv/bin/activate

# Evaluate all preset shapes (by MsoAutoShapeType ID)
.venv/bin/python3 scripts/run_all_shapes_eval.py --shape-id-min 1 --shape-id-max 200

# Evaluate all SmartArt layouts
.venv/bin/python3 scripts/run_all_shapes_eval.py --smartart-cases-dir oracle/cases-full

# Both at once
.venv/bin/python3 scripts/run_all_shapes_eval.py \
  --shape-id-min 1 --shape-id-max 200 \
  --smartart-cases-dir oracle/cases-full

# Find failures
grep "False" reports/oracle-failures/all-shapes-eval.csv | sort -t, -k2 -n
```

Output files:

- `reports/oracle-failures/all-shapes-eval.json` — full metrics per case
- `reports/oracle-failures/all-shapes-eval.csv` — case,ssim,color_hist_corr,fg_iou_tolerant,chamfer_score,fg_iou,passed,needs_review
- `reports/<case>_slide0_{pdf,html,diff}.png` — visual comparison images

### Generating Ground Truth

Ground truth requires Microsoft PowerPoint (macOS or Windows). A VBA macro creates PPTX files and exports PDFs:

```bash
cd test/e2e
.venv/bin/python scripts/one_shot_full_ground_truth.py \
  --macro-host testdata/pptx-macro-host.pptm \
  --cases-dir oracle/cases-full \
  --testdata-dir testdata \
  --shape-id-min 1 \
  --shape-id-max 500
```

This generates/reuses ground truth for all SmartArt layouts available on the local PowerPoint build plus the specified shape ID range.

For text, shape-adjustment, zero-adjustment flowchart, ordinary-shape and text effects, bounded
static DrawingML 3D, table, composite, and chart interaction cases, use the python-pptx generator.
It currently defines 207 cases: 64 text, 31 shape-adjustment, 28 flowchart, 2 shape-effect, 1
text-effect, 20 static 3D, 8 table, 8 formula, 21 composite, and 24 chart cases. Chart cases 23–24
exercise readable two-dimensional fallbacks for native 3D column and pie charts; they do not claim
three-dimensional parity.

The eight isolated table cases cover a default grid, header and row banding, first/last-column
styles, horizontal and vertical merges, variable grid sizes, cell margins and vertical anchors,
CJK/mixed-script text, and direct solid/dashed/no-fill borders. They complement composite cases by
making one table interaction family diagnosable per native comparison.

The ordinary-shape effect cohort contains the eight-slide outer-shadow matrix and a seven-slide
reflection matrix with one inverse plus six positive shape-surface rows. The separate one-slide
live-text reflection case is discovery evidence and is not part of the promoted shape capability.
The reflection matrix crosses `rect`, `roundRect`, `ellipse`, and `upArrow`, solid and simple
gradient paint, square/wide/tall bounds, broad blur, distance, and a single unrotated group at
uniform 1.25 scale. Its local metric is described below.

Each flowchart case maps one shape ID from 61 through 88 to its exact OOXML preset and contains three slides:
square explicit paint, wide theme-reference paint, and grouped tall explicit paint. The group uses
a non-identity child coordinate space, and every source keeps an empty `a:avLst` with no adjustment
guides. The static 3D matrix covers flat opt-out, picture and
shape containers, `twoPt:t` and `threePt:t` lighting, donut/ellipse/rect/roundRect, white contour,
wide/tall aspect ratios, a non-identity group, and the light rotation plus implicit defaults
observed in the local `model-platform` corpus. Its real-property sentinel also retains the coexisting picture
outline and outer shadow so the 3D effect is not tested in isolation from its actual container.
The twenty cases are one opt-out control, nine single-slide positive bevel cases, one three-slide
ellipse matrix, one five-slide donut endpoint/context matrix, one nine-slide donut
aspect/adjustment interpolation matrix, one six-slide omitted/explicit bevel-default matrix,
two six-slide camera-plane matrices, one three-slide
`perspectiveLeft` editable-text matrix, one four-slide `perspectiveRight` picture matrix, one
six-slide `perspectiveRelaxedModerately` custom-geometry matrix, and one eight-slide native-verified
`perspectiveLeft` picture-group matrix. The first
camera-plane row covers identity and 20°/30° rotated `orthographicFront`, then square, wide, tall,
theme-fill, and non-identity-group `perspectiveRelaxedModerately` rendering at the exact verified
120° field of view and camera rotation. The second proves scene-only implicit zero depth across
square/wide/tall solid planes, including the theme `effectRef=2` outer shadow on the projected
surface without filter clipping, and preserves square/wide/tall editable DOM text for the exact
`perspectiveContrastingRightFacing` tuple. The third camera matrix isolates the observed
`perspectiveLeft` camera at a 120-degree field of view with absent explicit rotation, `threePt:t`
lighting, no fill, `wrap="none"`, default top anchoring, and `spAutoFit` across square, wide, and
tall editable CJK/mixed-text planes. The fourth camera matrix preserves live PNG content under the
observed 95-degree `perspectiveRight` camera and implicit -20-degree longitude across square, wide,
tall, and real-corpus asymmetric-crop rows. The real-property slice is copied from the ignored local
corpus; the last three picture rows isolate horizontal, vertical, and combined nonnegative
`a:srcRect` crops against the existing no-crop control. The fifth camera matrix crosses one bounded
two-contour numeric line/cubic custom geometry over square, wide, and tall physical bounds with
explicit `#2F75B5` and `#FFFFFF` paint. It omits style, effects, and `a:sp3d` while retaining the
exact 120° field of view, camera rotation, and `threePt:t` light tuple. The group matrix
crosses square, wide, tall, and a nested real-corpus-like source-crop context against
scene-absent inverses. Its target has exactly two direct embedded stretch-filled rectangular
pictures, positive group/child extents, the exact `perspectiveLeft` 95-degree/25-degree-longitude
tuple, and no target effects, local transform, transformed ancestor, or ancestor 3D scene.
Coordinate-only ancestors remain eligible. The ellipse row spans square explicit paint, wide theme-reference paint,
and a tall ellipse under a non-identity group transform. The donut row spans the `0..50000`
adjustment bounds, the `25000` default, an adjusted wide theme-fill shape, and an adjusted grouped
tall shape. Together
they pin picture versus shape rendering, wide/tall extents, a non-identity parent group, contour
layering, stable repeated frames, unique SVG
effect IDs, distance-field texture readiness, no horizontal growth, picture-URL disposal, abort-safe
cleanup, and the flat fallback for an unsupported camera. The accepted support claim is limited to
the exact tuple in
`drawingml.shape.3d.top-bevel-contour`; a high aggregate score cannot broaden that registry scope.
An opt-in eight-case local matrix retains the original ellipse discovery probe and adds adjusted
donut, adjusted star, concave freeform, rotation, nested non-identity groups, glow interaction, and
an eleven-slide bottom-`relaxedInset` isolation matrix. The bottom-bevel rows compare flat versus full
scene tuples, implicit versus explicit 76200 EMU dimensions, material and light-rotation opt-outs,
live CJK text, a 5% alpha overlay, a `circle` neighbor, and square/wide/tall extents. Those cases use
the `oracle-local-shape3d-*` prefix, write metadata only below the ignored `oracle-runtime` directory,
and remain local evidence. Only the exact opaque bottom-front rows are consumed by the separately
bounded capability and native gate; the other local rows remain discovery evidence.
For the current macOS PowerPoint oracle, the implicit/explicit dimension rows, the explicit/omitted
light-rotation rows, and the `relaxedInset`/`circle` rows are byte-identical pairs. A matching
transparent flat control differs from the 5% alpha 3D row by at most one RGB level. The opaque
material opt-out remains intentionally distinct; this isolates the visible front-face response
from an invented bottom-edge geometry effect.
The CJK text matrix at IDs 0040-0055 covers square/no-wrap behavior, omitted and explicit autofit
modes, percentage and point line spacing, paragraph spacing, adjacent run spacing, centered text
inside a parent shape, and square/wide/tall `spAutoFit` growth. IDs 0052-0054 require native
PowerPoint and the renderer to retain the explicit 30 pt CJK run while growing the standalone text
box; ID 0055 is the inverse control where explicit horizontal and vertical overflow remain visible
and suppress shape growth. Browser coverage also checks that host `white-space` values cannot
change the result and that absolutely positioned siblings do not reflow.
Text IDs 0056-0059 cover color precedence independently from layout behavior: paragraph `defRPr`
`srgbClr` and `schemeClr` over a conflicting shape `fontRef`, an explicit run color over both, and
the inverse fallback to `fontRef` when local fills are absent. The cases span square, wide, and tall
containers and retain exact color values in their tracked OOXML metadata.
ID 0060 isolates styled soft breaks from the visible run's metrics and bullet color. ID 0061 is an
eleven-slide native tab-stop matrix covering leading and inline left tabs, multiple stops, bullets,
mixed-run tabs, the default interval, explicit center/right/decimal alignment, and a vertical East
Asian left tab. The vertical row uses a horizontal guide on the inline axis and is also guarded by
browser coordinate assertions for column centering and the 2-inch advance. Its RTL slide remains an
observation control.
ID 0062 is a nine-slide native vertical-text matrix covering `eaVert`, `mongolianVert`, `vert`,
`vert270`, `wordArtVert`, and `wordArtVertRtl`, plus top/center/bottom anchors, 12/24/36 pt stacked
character advance, and mixed CJK/Hangul fallback behavior.
ID 0063 reproduces duplicate unlinked placeholder indices and verifies that body geometry and text
styles resolve by placeholder type instead of layout order.
ID 0064 covers preset text rectangles across top/center/bottom anchors and grouped shapes.
Composite ID 0021 covers hidden slide/layout/master nodes, visible controls, and hidden group
subtrees. Browser coverage additionally verifies that hidden content does not request media.

The v1.4.0 regression specs are `external-media-policy.spec.ts`, `hidden-nodes.spec.ts`,
`preset-text-rectangles.spec.ts`, and `background-fill.spec.ts` under `test/browser/`. They cover
default/allow/block with eager/lazy media, hidden-node controls, preset text placement, and
background sampling with template ownership, transforms, explicit fills, and media policy.
For release acceptance, also rerun available issue attachments against native PowerPoint and
record whether each input is the original attachment, an exact public generator, or a derived
reproduction. An unavailable private deck is not verified by a synthetic replacement. Compare
font-matched captures and retain known visual differences rather than lowering thresholds.

```bash
cd test/e2e

# Generate all definitions and native ground truth.
.venv/bin/python scripts/generate_pypptx_cases.py

# Generate the focused text matrices. --case is repeatable and accepts exact names or globs.
.venv/bin/python scripts/generate_pypptx_cases.py \
  --case 'oracle-pypptx-text-00[456]*'

# Generate only the bounded static DrawingML 3D matrix.
.venv/bin/python scripts/generate_pypptx_cases.py \
  --case 'oracle-pypptx-shape3d-*'

# Generate the 28-case, 84-slide zero-adjustment flowchart matrix.
.venv/bin/python scripts/generate_pypptx_cases.py \
  --case 'oracle-pypptx-flowchart-*'

# Generate the isolated eight-case table matrix.
.venv/bin/python scripts/generate_pypptx_cases.py \
  --case 'oracle-pypptx-table-*'

# Generate the eight-case DrawingML/OMML formula matrix.
.venv/bin/python scripts/generate_pypptx_cases.py \
  --case 'oracle-pypptx-formula-*'

# Generate the ignored local 3D discovery matrix. Add --pptx-only without PowerPoint.
.venv/bin/python scripts/generate_pypptx_cases.py \
  --include-local-shape3d-matrix \
  --case 'oracle-local-shape3d-*'

# Package-only inspection on a host without PowerPoint.
.venv/bin/python scripts/generate_pypptx_cases.py \
  --pptx-only \
  --case 'oracle-pypptx-text-0044-*'
```

macOS PowerPoint exports PDF ground truth. Windows PowerPoint exports PDF and, by default,
per-slide PNG. The generator refreshes tracked case metadata even when cached local binaries are
reused and writes artifact fingerprints to
`reports/oracle-failures/pypptx-ground-truth.json`, including every available slide PNG.
The local discovery definitions default to `oracle-runtime/local-shape3d-cases/`; they never write
into tracked `oracle/cases-pypptx/` and do not change the 198-case default matrix.

The top-bevel capability also has a region-level lighting gate. After clean native API reports for
cases 0001-0012 and 0017-0018 have refreshed `reports/<case>_slide0_{pdf,html}.png`, run:

```bash
# Run from the repository root; report paths are repository-relative.
test/e2e/.venv/bin/python test/e2e/scripts/shape3d_bevel_metrics.py \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0001-flat-optout.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0002-picture-rect-circle-bevel.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0003-roundrect-bevel-contour.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0004-wide-bevel.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0005-tall-bevel.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0006-grouped-bevel.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0007-real-picture-bevel-slice.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0008-picture-horizontal-crop-bevel.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0009-picture-vertical-crop-bevel.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0010-picture-asymmetric-crop-bevel.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0011-ellipse-circle-bevel-matrix.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0012-donut-circle-bevel-adjustment-matrix.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0017-default-top-bevel-dimensions-matrix.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0018-donut-shadow-interpolation-matrix.json \
  --out test/e2e/reports/capability-loop/shape3d-bevel-local-<revision>.json
```

The metric extracts shape bounds, group transforms, ellipse contours, round-rectangle corners, and
donut inner/outer radii independently from source OOXML, then compares luminance only in the inward
bevel ring. Unknown silhouettes and rotated shapes fail as unevaluable instead of being scored with
a rectangular mask. The schema-v8 gate requires a general field score of at least `0.60`, dynamic
range ratio `0.85`, shadow-amplitude ratio `0.85`, and candidate/native shadow overshoot no greater
than `1.05`; solid donut faces use the tighter native-backed `1.01` peak ceiling and a `1.05`
ceiling for mean negative shadow energy. They also cap non-cancelling per-pixel local shadow excess
at `0.30` of native mean shadow energy. Every salient 30° sector along both donut contours, where
the native mean shadow is at least 3 luma, must remain at or below `1.60` candidate/native shadow
energy. This catches a concentrated dark lobe that total energy and per-pixel averages can hide.
Solid-shape highlight
amplitude requires `0.80`; picture lighting uses its separately verified `0.70` floor. Verified
`roundRect` corners also require `0.78`. The symmetric amplitude
ratios catch large weak or excessive lighting, while the directional ceiling rejects a smaller but
visible over-dark edge even when correlation leaves the composite score high. A zero-thickness
donut stays in the full-slide native gate because it has no interior bevel surface. A band below
four output pixels is explicitly recorded as
resolution-limited and remains covered by full-slide and manual gates rather than guessed from too
few pixels. The flat control has no applicable region. This local metric complements the full-page
SSIM/color-histogram gate; it does not replace it. Each native API slide row fingerprints the exact
reference and HTML rasters. The metric generator rejects a stale or replaced raster before scoring.
Case 0017 additionally declares three implicit/explicit slide pairs. The same report requires exact
reference-raster equality and exact candidate-raster equality for every pair, so a parser-default
regression cannot hide behind a high full-slide score.
Case 0018 keeps paint, container, camera, light, and bevel fixed while crossing three intermediate
aspect ratios with three donut adjustments. All nine rows must pass both the full-slide and
schema-v8 bevel-local gates.
It is also sensitive to material-specific lighting: the tracked picture case must retain the native
top/right shadow and bottom/left relief instead of passing only because its rectangular bounds match.

The camera-plane capability has a separate local gate. After all clean camera case reports have
refreshed the native and HTML rasters, run:

```bash
test/e2e/.venv/bin/python test/e2e/scripts/shape3d_camera_metrics.py \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0013-camera-projection-matrix.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0014-scene-only-plane-matrix.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0015-perspective-left-text-plane-matrix.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0016-perspective-right-picture-plane-matrix.json \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0019-perspective-custom-geometry-plane-matrix.json \
  --out test/e2e/reports/capability-loop/shape3d-camera-local-<revision>.json
```

Include the native group matrix in the same report:
`--case-report test/e2e/reports/capability-loop/current-<revision>-oracle-pypptx-shape3d-0020-perspective-left-picture-group-matrix.json`.

Run the bounded bottom-front capability against its own clean native report:

```bash
test/e2e/.venv/bin/python test/e2e/scripts/shape3d_camera_metrics.py \
  --case-report test/e2e/reports/capability-loop/current-<revision>-oracle-local-shape3d-0008-bottom-relaxed-inset-matrix.json \
  --out test/e2e/reports/capability-loop/shape3d-bottom-front-local-<revision>.json
```

This schema-v7 gate derives each applicable modality from source OOXML and binds both raster hashes
to the native API report. Solid rows extract the largest saturated four-corner plane independently
from renderer DOM bounds: normalized corner score must be at least `0.98`, material-band color
score at least `0.97`, and a measurable native gradient requires at least `0.65` range ratio and
`0.95` direction cosine. When source OOXML selects the exact verified theme outer shadow, the native
reference must expose enough external shadow energy to be measurable; the candidate then requires
at least `0.70` symmetric energy ratio and `0.95` direction cosine. This rejects a visible but
materially weaker shadow instead of treating mere presence as fidelity. Live-text rows use a
resolution-normalized raster tolerance of `0.25%`, then require bidirectional foreground F1 `0.90`,
tolerant projected-bounds score `0.98`, and grayscale ink-density retention `0.90`. Picture rows are
inverse-projected to `384×384` and require corner score `0.98`, rectified color score `0.95`, and
tolerant edge F1 `0.90`; this makes crop/content errors visible even when the outer quadrilateral is
correct. Custom-geometry rows use the same `0.25%` raster tolerance and require foreground F1
`0.95`, bounds score `0.98`, candidate/reference foreground area ratio `0.90`, centroid score
`0.99`, and color score `0.98`. Raw IoU and raw bounds stay in the report for diagnosis. The verifier recomputes pass
status and derived ratios from fixed thresholds. A `picture-group` row uses the picture corner,
rectified-color, edge, and crop-mutation thresholds for the composed child surface. Schema-v6
reports remain accepted for existing modalities. It also requires deterministic mutation controls
to fail: exterior-shadow erasure on every measurable shadow row and a 12% left crop plus rescale on
every rectified picture row. Bottom-front rows require normalized corner score `0.98`, mean RGB
error no greater than `1.0` across three interior material bands, and rejection after restoring the
source flat `#4472C4` fill. Every custom row is also vertically squashed to 20% height and must fail
its silhouette gate. A corpus row whose local metric cannot detect its matching mutation is
not promotable. Callers cannot self-attest any modality.

PowerPoint automation on macOS needs an available interactive session. Error `-9074` can mean the
session is locked, PowerPoint is waiting for a dialog, or the fixed staged input is still open from
an interrupted run; it is an environment failure, not a renderer result. Ordinary exports stage
`_pptx-input.pptx` and `_pptx-output.pdf` in the ignored `testdata/oracle-runtime` directory; grant
PowerPoint access to that directory once. Each script normalizes macOS's `/private/tmp` firmlink to
the `/tmp` spelling returned by PowerPoint, matches the opened file by exact `full name`, never
exports or closes `active presentation`, and closes only the matched object on success or failure.
If PowerPoint cannot compile the file-backed export script (`-2741`), the exporter retries the same
exact-path lifecycle as inline AppleScript within the same attempt. Macro names are qualified with
their loaded `.pptm` filename because an unqualified name can return PowerPoint error `-18` when
another deck is open. The 120-second export and macro timeouts stop without retry and tell the
operator to check the unlock state and any pending **Grant File Access** or macro-security dialog.
Stale output PDFs are removed before each attempt. AppleScript stderr remains in the reported
error.

The native macro smoke uses `ExportSmartArtLayouts_ToFile` with a fixed runtime output and verifies
that the resulting catalog is non-empty. Run it only on a host where the repository macro host is
trusted:

```bash
cd test/e2e
.venv/bin/python -m pytest -q test_oracle_macro_pipeline.py
```

### Reproducing Fonts in Oracle Runs

Text metrics are only comparable when the browser can use the same font faces as PowerPoint.
Create an ignored profile under `test/e2e/testdata/` using
`test/e2e/oracle/font-profile.example.json` as the format. Each `path` is relative to the testdata
root; it may be an ignored symlink to a locally installed and properly licensed font. Do not copy
or commit proprietary font files.

Start the API with an explicit code server, browser channel, and profile:

```bash
# Terminal 1, project root
pnpm dev --host 127.0.0.1 --port 5183 --strictPort

# Terminal 2, test/e2e
PPTX_E2E_VITE_SERVER_URL=http://127.0.0.1:5183 \
PPTX_E2E_FONT_PROFILE=font-profiles/local-office-fonts.json \
PPTX_E2E_BROWSER_CHANNEL=chrome \
.venv/bin/python server.py
```

`PPTX_E2E_API_PORT` can move the API from port 8080 when needed. The single-slide page accepts
the corresponding `fontProfile` query parameter and passes those faces to `renderSlide()` before
layout measurement.

For a case-specific profile, add an ignored `testdata/cases/{case}/render-config.json`
(or `testdata/windows-cases/{case}/render-config.json`):

```json
{
  "version": 1,
  "fontProfile": "font-profiles/local-office-fonts.json"
}
```

The existing `e2e-compare.html?file={case}` page and the single-slide page resolve this profile
through `/api/render-profile/{case}`. The API uses the same selection for scored screenshots and
font provenance. An explicit `PPTX_E2E_FONT_PROFILE` takes precedence over the case configuration;
cases without either setting retain host fonts. The single-slide page's explicit `fontProfile`
query parameter still overrides automatic selection, and an empty value pins host fonts.
Vite reloads the comparison page after source changes; use **Evaluate** to refresh manually.
Saved review comments remain in the manual-review store.

For static TrueType/OpenType advance-metric controls, set each profile face's
`"loadAs": "bytes"`. This exposes the original metrics to the renderer without
changing the licensed source files. Keep a capture with advance correction disabled
and an enabled capture on the same profile when isolating a spacing change. The
`generate_font_advance_controls.py` generator produces repeated-character DrawingML
controls across fonts, sizes, weights, and shrinking text. Measure the direct native
PNG output; text positions inside imported graphics and PDF diagnostics can follow
different positioning rules. Include grouped, wrapped, clipped, anchored, and
shared-font-lifecycle browser cases alongside the native controls.

Every `/api/evaluate/{case}` response includes `provenance` with:

- source PPTX and ground-truth kind, size, and SHA-256;
- renderer Git revision and tracked dirty state;
- OS/Python details, the actual browser version, and the raster capture profile;
- optional font-profile manifest and font-file hashes.

`scripts/run_all_shapes_eval.py` preserves this object in every `results[]` row. Compare or update
a baseline only when the input hashes and relevant runtime profile match; otherwise treat the
difference as an environment/corpus change and rerun before changing renderer code.
Regression comparison uses the resolved font-profile ID, ordered faces, descriptors, and font-file
fingerprints. It retains the raw manifest fingerprint for audit but ignores formatting-only changes
to that JSON file.

PDF references are rasterized at `PPTX_E2E_PDF_DPI` (150 by default). During `/api/evaluate`,
Playwright uses `deviceScaleFactor = PDF DPI / 96` so the browser and PDF are sampled at the same
pixel density before SSIM and foreground metrics run. Direct PowerPoint PNG references retain a
device scale factor of `1`; every per-slide row and the run provenance record the selected value.
Changing the PDF DPI or capture scale therefore creates a different regression environment rather
than an apparent renderer improvement.

### Manual Review

For cases that pass automated metrics but have visual nuances:

1. Open `/test/pages/e2e-compare.html`
2. Review side-by-side PDF vs HTML renders with SSIM scores
3. Save verdicts per slide card
4. Verdicts persist in `reports/oracle-failures/manual-review.json`

## Visual Evaluation Metrics

The comparison pipeline uses a **two-layer metric system**. This design was arrived at empirically by testing many metrics against 300+ shape cases.

### Pass/Fail Layer (automated)

These two metrics determine automated pass/fail for this oracle evaluator. Their thresholds are regression gates, not proof that every feature is correct or that the corpus has no failures:

| Metric            | Range   | Threshold | What it catches                                                                 |
| ----------------- | ------- | --------- | ------------------------------------------------------------------------------- |
| `ssim`            | 0-1     | >= 0.95   | Structural errors: wrong geometry, missing elements, layout shifts              |
| `color_hist_corr` | -1 to 1 | >= 0.80   | Color errors: wrong scheme resolution, gradient bugs, tint/shade misapplication |

### Warning Layer (human review)

| Condition                       | Flag                | Purpose                                                     |
| ------------------------------- | ------------------- | ----------------------------------------------------------- |
| Any visible slide `ssim < 0.99` | `needsReview: true` | Flags near-misses for human inspection without auto-failing |

The case-level flag is the union of visible per-slide review flags, evaluation errors, and detected
oracle page mismatches. A high multi-slide average cannot hide one page that needs inspection.

### Diagnostic Layer (display only)

These metrics appear in the UI for reference but do not affect pass/fail:

| Metric            | Range | Description                                    |
| ----------------- | ----- | ---------------------------------------------- |
| `fg_iou`          | 0-1   | Foreground pixel IoU (non-white pixel overlap) |
| `fg_iou_tolerant` | 0-1   | FG IoU with 1px morphological dilation         |
| `chamfer_score`   | 0-1   | 1 - normalized Chamfer Distance                |
| `mae`             | 0-1   | Mean Absolute Error per pixel                  |

### Why Only SSIM + Color Histogram?

- **`fg_iou` was removed from pass/fail** — thin-stroke shapes (brackets, braces, arcs) get ~50% IoU drop from 1px anti-aliasing differences despite correct geometry.
- **`chamfer_score` was not promoted** — its "dilution effect" masks localized errors when most of the shape is correct.
- **SSIM and color histogram are complementary signals.** Color histogram adds sensitivity to pure-color errors, while both can miss localized semantic defects, incorrect branch selection, or lifecycle behavior. Use source-based assertions, decoded media/Canvas checks, and native visual inspection for those boundaries.

Previously evaluated but rejected: `edge_iou` (too noisy), `fg_area_ratio` (redundant), `fg_centroid_distance` (no observed failures), patch-based SSIM (can't detect < 1% area defects), LPIPS (heavy PyTorch dependency, marginal improvement).

### Color Histogram Correlation Details

- Computed over H, S, V channels independently (30 H bins, 32 S/V bins), then averaged
- Only foreground pixels (gray < 245) are compared, ignoring white backgrounds
- Each channel tolerates a one-bin displacement before correlation (circular for hue, clamped for
  saturation/value), preventing a small color quantization shift from becoming a false mismatch
- Sparse foreground in both images (< 1.5% coverage) returns 1.0 to avoid anti-aliasing noise on
  thin-stroke shapes
- When only one image has foreground, it remains a mismatch unless that image contains at most
  0.01% black-equivalent ink, which covers visually blank PDF anti-alias residue without hiding a
  meaningful missing line
- Score of 1.0 = identical color distributions; >= 0.80 = pass threshold

## Shape Fix Protocol (TDD Required)

For complex shape regressions (curved arrows, multi-segment geometry, 3D faces):

1. Isolate one baseline case ID and one slide.
2. Record baseline metrics (`ssim`, `color_hist_corr`, `fg_iou`, `chamfer_score`).
3. Extract ground-truth geometry from ECMA-376 `presetShapeDefinitions.xml` before editing path code.
4. Add a failing unit test for the specific mismatch.
5. Implement minimal geometry patch.
6. Verify: unit tests pass, baseline metrics do not regress, visual review confirms correctness.
7. Only then mark the case fixed and move to the next.

Do not use blind parameter tuning. When topology or shape semantics are wrong, derive the fix from the OOXML spec.

### Spec-Compiled Geometry Source Gate

The geometry source contract is independent of local PowerPoint ground-truth files:

```bash
pnpm geometry:generate  # regenerate after an intentional source or contract change
pnpm geometry:check     # validate source hashes and fail on generated drift
pnpm exec vitest run \
  test/unit/build/ooxmlGeometrySource.test.ts \
  test/unit/build/ooxmlGeometryIr.test.ts \
  test/unit/build/ooxmlGeometryPathEmitter.test.ts \
  test/unit/shapes/ooxmlGeometryRuntime.test.ts
```

`geometry:check` validates the unchanged ECMA archive and nested XML hashes, all 17 formula
operators and arities, document-order guide references, DrawingML path namespaces and
command structure, duplicate-source handling, source reconciliation, deterministic catalog
bytes, finite IR evaluation, and deterministic SVG emission. It runs in CI before the package
build.

The generated catalog is evidence about source coverage; it is not renderer acceptance. The
production subset is a separate generated module and currently contains 29 definitions: all 28
zero-adjustment flowcharts in shape IDs 61-88 (20 single-path and eight ordered three-path
definitions), plus bounded-adjustment `donut`.
Before adding a definition, add tests for formula semantics and path topology plus browser checks
for both ordinary shapes and picture clips. Then compare square, wide, and tall shapes and
relevant adjustment bounds against native PowerPoint ground truth. Group, flip, rotation,
line-like, and multi-path cases require their own coverage when applicable.

The validator rejects active source overrides. Before enabling one, add an offline check that reads the
alternative source bytes, verifies their SHA-256 and requested shape, and resolves an
existing native PowerPoint oracle record. Do not update a visual baseline merely to make a
generated definition pass.

## Capability Loop Contract

The capability loop turns corpus observations into one reviewable renderer cohort at a time. Its
tracked inputs are `test/e2e/oracle/capabilities.json` and
`test/e2e/oracle/capability-acceptance.json`. Its local inventory, ledger, ranking, work packet, and
verification files stay ignored under `test/e2e/reports/capability-loop/`.

```bash
# CI-safe contract check; requires no private corpus or PowerPoint installation
pnpm capability:check

# Scan the default ignored testdata/cases corpus
pnpm capability:inventory

# Add more local corpora, classify generated fixtures, and attach an optional issue snapshot
python3 test/e2e/scripts/run_capability_loop.py inventory \
  --corpus test/e2e/testdata/cases \
  --corpus test/e2e/testdata/windows-cases \
  --validation-alias 'corpus-0/*oracle-*' \
  --validation-alias 'corpus-1/*oracle-*' \
  --issues /path/to/open-issues.json
```

The scanner reads ZIP members in memory without extracting them. It rejects path traversal, more
than 4,000 entries, a decoded entry over 32 MiB, or more than 256 MiB decoded in total. Identical
PPTX bytes count once for ranking while all corpus aliases remain available in the ignored report.
Selectors match XML namespace, local name, optional attribute predicates, and either an optional
direct parent or exact root-to-parent suffix. The path-scoped outer-shadow selector therefore does
not count picture, text-run, group-level, or theme effect lists. Similarly named elements from
unrelated namespaces do not count. A rejected package is isolated and recorded with
a stable reason so the rest of a private corpus still produces evidence; add `--fail-on-rejected`
when any rejected package must also make the command exit nonzero.

For the default `test/e2e/testdata/cases` corpus, aliases containing `oracle-` are validation
fixtures and every other alias is representative. This keeps generated shape, SmartArt, text, and
effect matrices available as coverage evidence without letting their volume raise the demand rank
of the capability that generated them. Custom scans can instead provide either repeatable
`--representative-alias` globs (unmatched packages become validation) or repeatable
`--validation-alias` globs (unmatched packages become representative). The modes are mutually
exclusive. Byte-identical packages are still counted once; if their aliases span both roles, the
representative alias wins.

Ranking is lexicographic and retains every input dimension: impact, currently reproduced issues,
unique representative packages, all unique observed packages, failure type, native-oracle
readiness, dependency depth, then capability ID. It does not generate a weighted quality
percentage. The registry defaults `planningMode` to `ranked`; an explicit `observation-only` row
remains visible in inventory and the ledger but cannot enter the executable queue or produce a work
packet. This is the required mode for a broad residual selector that overlaps narrower bounded
capabilities. `unknown`, stable `verified`, and externally `blocked` rows likewise remain visible in
the ledger but do not enter the executable queue. An open issue only
contributes demand after the issue snapshot explicitly records a current reproduction.
Selecting anything other than the first executable row requires `work-packet --selection-reason`;
the resulting packet records both the original rank and the reason, such as a previously committed
release goal.

Normalize committed, clean native API results before promotion:

```bash
python3 test/e2e/scripts/run_capability_loop.py verify \
  --capability drawingml.shape.geometry.adjustment.donut \
  --case-report test/e2e/reports/capability-loop/donut-thin-native.json \
  --case-report test/e2e/reports/capability-loop/donut-thick-native.json \
  --baseline-report test/e2e/reports/capability-loop/donut-thin-baseline.json \
  --baseline-report test/e2e/reports/capability-loop/donut-thick-baseline.json \
  --oracle powerpoint-macos \
  --passed-gate source --passed-gate structural --passed-gate unit \
  --passed-gate browser --passed-gate docs
```

`verify` checks one clean renderer revision, exact case/input/ground-truth hashes, API runtime
errors, PowerPoint quality status, matching baseline case IDs, and the 0.02 SSIM regression budget.
Regression baselines must use one earlier clean revision with identical source, ground-truth, and
runtime-environment fingerprints.
It derives `native-powerpoint`, `manual-visual`, and `regression`; callers cannot self-attest those
gates. A capability that requires `bevel-local` must also supply `--bevel-report`, one that requires
`camera-local` must supply `--camera-report`, and one that requires `shadow-local` must supply
`--shadow-report`; a capability that requires `reflection-local` must supply
`--reflection-report`. Verification derives a local gate only
when the clean revision, exact case set, source hashes, ground-truth hashes, native per-slide raster
hashes, on-disk raster hashes, thresholds, and every local result match. `--passed-gate` records
separate checks that have already run and does not execute them. A `needsReview` case requires
`--manual-verdict CASE_ID=passed` (or `accepted`).

`accept` records a completed verification after the capability registry says `renderMode=native`
and the candidate implementation is committed. The command requires a clean tracked tree, matching
HEAD, source and ground-truth SHA-256 values, every declared gate, no skipped/runtime-failed cases,
and an accepted manual verdict for every review row. It writes a sanitized historical record
atomically and never changes GitHub issues or visual baselines. That record does not prove later
revisions.

The bounded ordinary-shape outer-shadow lane uses one eight-slide case. After evaluating it on a
clean committed revision, generate and bind its local report:

```bash
test/e2e/.venv/bin/python test/e2e/scripts/outer_shadow_metrics.py \
  --case-report test/e2e/reports/capability-loop/outer-shadow-current.json \
  --out test/e2e/reports/capability-loop/outer-shadow-local-current.json

python3 test/e2e/scripts/run_capability_loop.py verify \
  --capability drawingml.shape.effect.outer-shadow \
  --case-report test/e2e/reports/capability-loop/outer-shadow-current.json \
  --baseline-report test/e2e/reports/capability-loop/outer-shadow-baseline.json \
  --shadow-report test/e2e/reports/capability-loop/outer-shadow-local-current.json \
  --oracle powerpoint-macos \
  --passed-gate source --passed-gate structural --passed-gate unit \
  --passed-gate browser --passed-gate performance --passed-gate package \
  --passed-gate package-size --passed-gate typecheck --passed-gate lint \
  --passed-gate build --passed-gate docs
```

The local metric derives the relevant slides from the exact ordinary-shape XML path. It measures an
exterior ring for native/candidate energy ratio, overshoot, cosine, binary IoU, normalized error,
and centroid displacement. Every measurable positive row must also fail after its candidate shadow
is erased. The inverse row caps invented darkness. Reports with different revisions, inputs,
ground truth, raster hashes, thresholds, or visible slide sets are rejected. Promotion applies to
the seven declared positive rows; the parameter-value lists are an evidence index, not a Cartesian
product of supported combinations.

The bounded ordinary-shape reflection lane uses the seven-slide
`oracle-pypptx-shape-effect-0002-reflection-matrix`. After evaluating it on a clean committed
revision, generate and bind its local report:

```bash
test/e2e/.venv/bin/python test/e2e/scripts/reflection_metrics.py \
  --case-report test/e2e/reports/capability-loop/reflection-current.json \
  --out test/e2e/reports/capability-loop/reflection-local-current.json

python3 test/e2e/scripts/run_capability_loop.py verify \
  --capability drawingml.shape.effect.reflection \
  --case-report test/e2e/reports/capability-loop/reflection-current.json \
  --baseline-report test/e2e/reports/capability-loop/reflection-baseline.json \
  --reflection-report test/e2e/reports/capability-loop/reflection-local-current.json \
  --oracle powerpoint-macos \
  --passed-gate source --passed-gate structural --passed-gate unit \
  --passed-gate browser --passed-gate performance --passed-gate package \
  --passed-gate package-size --passed-gate typecheck --passed-gate lint \
  --passed-gate build --passed-gate docs
```

The report derives exactly the positive direct-shape reflection slides from OOXML and binds the
native and browser raster hashes. It compares reflection density, symmetric energy retention,
overshoot, field cosine/IoU/error, and centroid displacement, then erases each candidate reflection
region and requires the mutation to fail. The full-slide native report covers the inverse control.
Only the six declared positive rows are promoted; the one-slide no-fill live-text case remains
discovery evidence until it has its own local metric and accepted matrix.

DrawingML shape 3D, chart 3D, Office 2017 embedded models, and PresentationML animation are separate
capability IDs. A verified flat 2D fallback in one lane cannot promote native behavior in another.
The `drawingml.shape.3d.top-bevel-contour` cohort promotes only `orthographicFront` circular top bevels on opaque
solid `donut`/`ellipse`/`rect`/`roundRect` shapes and rectangular stretch-filled pictures, with absent or bounded
nonnegative `a:srcRect` crops, the documented `twoPt:t`/`threePt:t` lighting tuple, zero extrusion
and `z`, no scene backdrop or extrusion color, an optional contour with a resolvable color, and an
optional outer shadow. The visual gate checks
that `bevelT@w` controls the inward edge width,
`bevelT@h` changes contrast rather than geometry, directional lighting remains distinct, and rounded
corners follow continuous silhouette normals. The default-value matrix additionally requires
omitted `prst`, `w`, or `h` to match explicit `circle`/76200-EMU encodings exactly. The picture row additionally verifies the lower
relative-overlay response and native `twoPt:t` edge ordering. Verification
uses cases 0001-0012 plus 0017-0018 and the same fourteen earlier-revision baselines,
the derived `bevel-local` report, explicit manual verdicts for review rows, and the `source`,
`structural`, `unit`, `browser`, `performance`, `package-size`, and `docs` caller-run gates.

The separate `drawingml.shape.3d.camera-projected-plane` cohort uses cases 0013-0016, 0019, and 0020. It promotes
exact zero-depth solid rectangles, two scene-only no-fill live-text tuples, and one live-picture
tuple with absent or bounded nonnegative source crop. It also promotes one standalone custom-path
family with a `1000×1000` coordinate space, identity text rectangle, at least two closed numeric
`moveTo`/`lnTo`/`cubicBezTo` contours, the three exact physical bounds, and explicit blue/white paint
declared in the registry. All modalities exclude local transform, backdrop,
nonzero `z`, explicit effect lists, bevel, contour, extrusion color, and material. The scene-only
solid row retains the exact theme outer-shadow style; the text rows exclude `p:style`, vertical text,
independent bounds, and
local body properties outside the registry's `wrap`, anchor, and autofit tuples. Its exact cameras, paint values,
aspect ratios, container rows, and implicit-depth semantics are declared in the registry. The
picture row additionally excludes visible outlines, non-rectangular geometry, `a:fillRect`, tiles,
style references, picture background fills, blip effects, and degenerate crops. The group row
requires exactly two direct embedded stretch-filled rectangular pictures, positive group and child
extents, the exact `perspectiveLeft` 95-degree/25-degree-longitude tuple, and no target effects,
local transform, transformed/effect-bearing ancestor, or ancestor 3D scene. Verification uses
all earlier/current report pairs plus the derived schema-v7 `camera-local`
plane/custom/text/picture/picture-group report
and the same caller-run gate classes. The broad
`drawingml.shape.3d.scene` fallback remains in inventory as a conservative `observation-only`
residual, so observing a verified narrow tuple cannot hide unimplemented scene values or make the
overlapping umbrella itself the next work packet.

`drawingml.text.3d.scene` is also `observation-only`. Its current representative hit has an empty
text body, so raw `a:bodyPr/a:scene3d` presence cannot be treated as visible renderer demand. A
future text-3D implementation starts by registering a bounded visible-text cohort.

Case 0020 supplies the native group evidence: square/wide/tall and nested source-crop positives are
paired with scene-absent inverses. Group reflection composition remains browser/real-corpus
diagnostic evidence and is intentionally outside the promoted native matrix.

The separate `drawingml.shape.3d.bottom-bevel-front-material` cohort promotes only the exact
standalone opaque rectangle rows declared in the registry: default-size `relaxedInset`/`circle`
bottom bevel, `orthographicFront`, bounded `threePt:t` rotation, zero depth, `dkEdge` or implicit
material, and the three verified aspect ratios. It retains live centered text, emits a uniform
native front-face color, draws no bottom rim, and requires the schema-v7 bottom-material modality
plus its restored-flat-fill mutation.

Other perspective and arbitrary rotations, nonzero extrusion, materials and bottom bevels outside
that exact cohort, tiled pictures,
negative or degenerate source crops, other paint/effect combinations, and other shape or picture
presets, custom-path commands/coordinates/bounds outside the declared profile, and guided custom
geometry remain flat fallbacks. Opt-in local probes for these contexts do not promote the public
support boundary.

## Chart Fix Protocol

Chart rendering is validated at two levels:

1. Add focused unit tests in `test/unit/renderer/ChartRenderer.test.ts` for OOXML
   semantics such as stacking mode, axis orientation, per-point data labels,
   chart color styles, legend data, and combo-axis wiring.
2. Run targeted oracle comparisons through the E2E API or pytest. Use
   `--testdata-source=windows` for Windows-generated chart oracle cases, which
   include many Office chart defaults not present in lightweight generated decks.

The 21-case python-pptx matrix covers column/bar, line/area, pie/doughnut, scatter, radar, bubble,
and stock families. Treat the broad runtime as approximate until each family passes its native
gate. Diagnose Cartesian plot area, axes, labels, and legends separately before changing series
geometry or data parsing. The Cartesian automatic-layout matrix keeps explicit plot layouts and
top/bottom legend reservations as opt-outs, and covers compact columns, zero-crossing category
labels, horizontal bars, and right-side line/area legends. A whole-slide score is supporting
evidence only; semantic assertions and plot-region inspection decide whether a layout change is
acceptable.

For an eligible single-chart column, bar, line, or area slide, `/api/evaluate/{case}` adds
`perSlide[].cartesianChart`. This local evidence is deliberately independent of the full-slide
pass/fail result. The profile follows presentation order and resolves both the chart relationship
and chart-frame transform. Analysis stays inside that frame. The reference must have one to eight
series with chromatic ink; both rasters must expose a stable neutral axis/grid field and either a
neutral or stable solid plot background. Combo charts, grouped or unresolved chart frames, larger
series sets, neutral-only series, unsupported chromatic backgrounds, charts without enough
parallel grid evidence, and pages with an oracle mapping mismatch return `evaluable: false`
instead of silently passing.

The bounded local gate requires all of the following:

| Signal                                          | Column/bar/area |     Line | Failure protected against                       |
| ----------------------------------------------- | --------------: | -------: | ----------------------------------------------- |
| Maximum plot-side error / shorter raster side   |         <= 0.01 |  <= 0.01 | Shifted or resized plot area                    |
| Tolerant chromatic-series IoU                   |         >= 0.90 |  >= 0.65 | Missing or displaced bars, areas, or thin lines |
| Series-ink area ratio                           |         >= 0.88 |  >= 0.88 | Missing or overdrawn data ink                   |
| Series Chamfer score                            |        >= 0.995 | >= 0.995 | Local contour/path displacement                 |
| Series centroid distance                        |        <= 0.005 | <= 0.005 | Whole-series translation                        |
| Reference pixels with candidate ink within 3 px |         >= 0.95 |  >= 0.95 | Sparse/missing candidate series                 |
| Mean normalized Lab distance                    |         <= 0.12 |  <= 0.12 | Wrong series colors                             |

The candidate series-mask erasure sanity check must also turn the series gate from pass to fail.
Plot, value-axis, category-axis, and right-legend SSIM values remain diagnostics because a mostly
blank region can otherwise produce a misleading score. Source/model assertions still decide
whether series, categories, values, and chart semantics survived parsing; the aggregate ink gate
does not prove every small series independently. A local pass supports a
user-usable assessment for this bounded matrix; it does not promote the broad 2D chart capability
from `approximate` or suppress an existing full-slide review flag.

Formula verification has two distinct gates. MCE fallback tests prove that an unsupported
`a14:m` equation retains its package-authored `p:sp` or `p:graphicFrame` fallback. Direct support
uses an eight-case native PowerPoint matrix spanning inline runs, fractions, radicals,
subscript/superscript, delimiters, n-ary summation, a 2x2 matrix, and a function. It also requires
structural and browser checks for the corresponding Presentation MathML tree; a fallback-only pass
does not satisfy that gate. Global SSIM can remain high when sparse formula ink is topologically
wrong, so any low-foreground-overlap warning sets `needsReview=true` and blocks unattended
promotion. The current direct subset is `approximate`: supported topology is usable, while native
font outlines, operator sizing, and per-token rich OMML styling remain outside its fidelity claim.

Current chart 3D support is intentionally a 2D fallback for render continuity.
Do not treat `surface3DChart` or 3D perspective/depth mismatches as fixed unless
there is a real 3D rendering implementation and corresponding oracle coverage.

## Test Pages

| Page                                 | Purpose                                                        |
| ------------------------------------ | -------------------------------------------------------------- |
| `/test/pages/index.html`             | Upload preview with model search and lazy thumbnail navigation |
| `/test/pages/render-slide.html`      | Single slide at native resolution                              |
| `/test/pages/e2e-compare.html`       | E2E dashboard with SSIM scores                                 |
| `/test/pages/compare-renderers.html` | Renderer-to-renderer comparison                                |
| `/test/pages/export.html`            | Model JSON tree viewer                                         |

URL params for list rendering performance: `listStrategy`, `listBatchSize`, `windowedInitialSlides`, `windowedOverscanViewport`.

## Contribution Requirement

For behavior changes:

- Add or update at least one relevant test.
- Keep existing test suite green before opening PR.
- For shape geometry changes, run the baseline evaluation on affected cases.

## Oval Endpoint Native Controls

The bounded oval matrix covers 0.75/2/6-point lines, all nine `w`/`len` pairs,
head and tail markers, and a group resized to twice its child coordinate extent.
Generate the source without changing an existing reference set:

```bash
test/e2e/.venv/bin/python3 test/e2e/scripts/generate_oval_marker_controls.py \
  --output-dir docs/agent-tmp/oval-marker-controls
```

Export that source with installed PowerPoint, using the stable granted
`test/e2e/testdata/oracle-runtime` staging directory and an exact presentation
`full name`. Retain source, PNG/PDF, font/runtime and renderer provenance. The
native vector dimensions are `2`, `3` and `5` times `max(line width, 2pt)` along
each independent axis, centered at the endpoint. Group resizing preserves the
authored line and marker sizes. Compare local foreground overlap as well as
full-slide SSIM: inherited theme shadows and mostly empty slides can obscure
endpoint regressions. This diagnostic matrix does not promote capability rank.

Regression checks are `ShapeRenderer.ovalMarkers.test.ts` and
`test/browser/oval-markers.spec.ts`; browser checks cover ordinary/rotated shapes
and resized parent groups with actual pixel assertions.

## Shrinking Autofit Glyph Controls

Generate the bounded point-size and multiline controls without font installation:

```bash
test/e2e/.venv/bin/python3 test/e2e/scripts/generate_autofit_glyph_controls.py \
  --output-dir docs/agent-tmp/autofit-glyph-controls
```

Export with installed PowerPoint and retain independent PNG/PDF provenance. The
matrix contains 100/55/92.5-percent scales across eight source sizes, plus multiline
cases with and without line-spacing reduction. The verified implementation lane
rounds shrinking base glyph sizes of at least one point to whole points while
retaining fractional paragraph sizing. Unscaled/growing text, explicit zero,
sub-point text, superscript reduction and invisible paragraph-end sizing retain
existing behavior. The 100-percent fractional cases remain diagnostic rather than
a complete quantization claim. Do not promote average SSIM gains if any affected
slide regresses.

`TextRenderer.autofitRounding.test.ts` covers the native shrinking-size matrix,
inherited scale and local resets, bullets, and opt-outs.
`test/browser/autofit-glyph-rounding.spec.ts` verifies wrapping, clipping, soft
breaks, multiple paragraphs and resized parent groups in the real shape container.

## Table Grid Native Controls

Generate the diagnostic row-growth, merged-border and preset-dash matrix:

```bash
test/e2e/.venv/bin/python3 test/e2e/scripts/generate_table_grid_controls.py \
  --output-dir docs/agent-tmp/table-grid-controls
```

Export with installed PowerPoint and retain source, PNG/PDF, fonts and browser
provenance. Compare each control's bounds and border foreground, including
transparent paint, width conflicts, horizontal/vertical merges and all preset
dash patterns with flat, round and square caps. These controls remain
`observation-only`; their count does not promote capability rank.

Table borders paint on grid centerlines independently of cell padding. Each row
retains its authored minimum when another row grows to accommodate text. The
native round-cap patterns shorten painted runs and extend gaps to preserve dot
size. `TableBorders.test.ts` and `TableRenderer.gridLayout.test.ts` cover edge
resolution and layout; `test/browser/table-grid.spec.ts` verifies actual border
pixels, resized groups, rotation and awaiting `ready` before mounting.

## Paragraph Edge Native Controls

```bash
test/e2e/.venv/bin/python3 test/e2e/scripts/generate_paragraph_edge_controls.py \
  --output-dir docs/agent-tmp/paragraph-edge-controls
```

This diagnostic matrix pairs top/bottom anchors, `spcFirstLastPara` opt-outs,
soft breaks and separate paragraphs in Arial and Avenir Next LT Pro. Export with
installed PowerPoint and retain independent PNG/PDF provenance. The renderer
applies its existing percentage-line unit to trailing-edge leading even without
explicit host font-metric overrides. Absolute/compact spacing and vertical text
retain their existing behavior. Native baseline and raster differences remain;
this is not a claim of exact font metrics for either font.

`TextRenderer.paragraphEdges.test.ts` covers fallback and delayed font-load failure,
and `test/browser/paragraph-edges.spec.ts` checks anchored placement and parent
groups in the real shape container. Keep native CJK cases 0040–0051 together when
validating percentage spacing changes.

## Compact Autofit Strut Native Controls

```bash
test/e2e/.venv/bin/python3 test/e2e/scripts/generate_compact_autofit_controls.py \
  --output-dir docs/agent-tmp/compact-autofit-controls
```

The sixteen diagnostic controls distinguish shrinking, reduced line spacing below
one Office line from spacious spacing. They pair Arial/Avenir, 100/55-percent
font scales, 110/150-percent spacing and auto/base alignment, with explicit
paragraph, soft-break and end-marker font properties. Retain native PNG/PDF and
runtime provenance. The verified compact controls use the quantized visible font
as their paragraph strut; the spacious and unscaled controls preserve their input.

The implementation requires uniform visible run metrics. Mixed fonts, weights,
sizes, baseline shifts, symbols and styled breaks preserve the existing cascade,
as do invisible paragraphs, vertical/table text and explicit host metric overrides.
`TextRenderer.compactAutofit.test.ts` covers those boundaries, and
`test/browser/compact-autofit.spec.ts` checks ordinary/resized-group containers,
soft breaks, mixed runs, clipping and glyph widths. Keep the existing glyph-size
and paragraph-edge checks alongside this matrix. These controls remain
`observation-only` and do not establish universal font-metric parity.

## Review Controls: Hanging Lists, Hyperlinks and Legacy Kerning

The following observation-only generators reproduce the review controls without
including user decks or licensed fonts. Each accepts an optional output directory
and refuses to overwrite an existing source presentation:

- `test/e2e/scripts/generate_hanging_indent_controls.py`: 16 numbered/character
  bullet cases, including an indent wider than the left margin, wrapping, and
  centered paragraphs. The first-line gutter and continuation margin are separate.
- `test/e2e/scripts/generate_hyperlink_underline_controls.py`: internal/external
  text links, ordinary text, and shape-only links with single/disabled text
  underlining. PowerPoint retains a separate underline on valid text hyperlinks.
- `test/e2e/scripts/generate_legacy_kerning_controls.py`: 16 regular/bold/italic
  font cases, two point sizes, zero/positive kerning thresholds, and an unaffected
  font. Export with the project native PowerPoint workflow before comparing.

`test/e2e/scripts/generate_legacy_kerning_fixture.py` regenerates the synthetic
rectangular-glyph font used by the unit/browser tests. Its duplicate pair reproduces
Chrome dropping legacy kerning. It contains no third-party font outlines.

The font compatibility path accepts only identical duplicate pairs in one ordinary
horizontal format-0 kern table with empty GPOS features/lookups. It encodes those
same pairs in GPOS. Conflicting pairs, active positioning rules and other kern
formats remain unchanged. Embedded-font byte/time limits still apply after
preparation. Configured font bytes use the same preparation; CSS font sources
retain their existing loading behavior.

A local test font-profile face may opt into byte loading using `"loadAs": "bytes"`
(default `"css"`). This feeds original local font bytes through the library's
configured-font path. Retain both profile and original-font hashes in evaluation
provenance; do not commit licensed font binaries or use modified native slide
images as references.

Focused checks:

```bash
pnpm exec vitest run test/unit/utils/legacyKerning.test.ts \
  test/unit/renderer/ConfiguredFontLoader.test.ts \
  test/unit/renderer/EmbeddedFontLoader.test.ts \
  test/unit/renderer/TextRenderer.bulletMetrics.test.ts \
  test/unit/renderer/TextRenderer.hyperlinkUnderline.test.ts \
  test/unit/renderer/ShapeRenderer.customPathPaint.test.ts \
  test/unit/shapes/customGeometry.test.ts test/unit/pages/fontProfile.test.ts
PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test \
  --config test/browser/playwright.config.ts --workers=1 \
  test/browser/legacy-kerning.spec.ts test/browser/hanging-bullet-gutter.spec.ts \
  test/browser/internal-link-style.spec.ts test/browser/custom-path-paint.spec.ts
```

Custom paths must retain independent fill/stroke flags. The brace control uses a
closed `stroke="0"` contour and a distinct open `fill="none"` outline. Test both
ordinary combined contours and separate contours, including grouped/rotated
browser painting. Do not stroke the closed fill contour to approximate the outline.

## Spacious Circle-Bullet Baselines

`test/e2e/scripts/generate_spaced_bullet_controls.py [output-directory]` generates
16 observation-only PowerPoint controls across four fonts, explicit 200%/300%
spacing, and grow-to-fit/fixed-size text. Export native PNGs before comparison.

The renderer uses the verified native line cell only for unscaled Latin text with
uniform font metrics, direct paragraph percentage spacing from 200% through 300%,
`wrap="square"`, a circle bullet, and an explicit non-theme bullet font. Other
spacing, fit and font-lifecycle lanes retain their existing behavior. Text and
bullet fonts get independent baseline measurements; CSS can round a baseline
differently from Canvas. Temporary isolated probes preserve parent transforms and
are removed immediately. Zero/sub-point text, trailing styled breaks, mixed fonts,
vertical/CJK/table text, explicit metric overrides, and embedded-font
families remain outside this lane.

Run `test/unit/renderer/TextRenderer.spacedBullets.test.ts` and
`test/browser/spaced-bullets.spec.ts`. Browser coverage includes wrapping, clipping,
parent groups, fixed/growing text boxes, and normAutofit/nowrap inverse cases.

## Default Tab Grid

`test/e2e/scripts/generate_default_tab_controls.py [output-directory]` creates
16 observation-only controls across Arial/Trebuchet, near/far default stops,
single/repeated tabs, and combined/separate text runs. Export directly through
PowerPoint before comparing. CSS advances past a stop when the remaining gap is
less than half a space; the native control uses that stop. Horizontal left-aligned
LTR default tabs therefore use the measured tab layout already used by explicit
stops. Keep RTL, centered/right-aligned and unverified vertical defaults on their
existing path.

Use fractional computed paragraph dimensions when deriving the parent scale.
Integer `offsetWidth` can put a cursor just before a stop it already reached,
collapsing subsequent tabs in a fractional or scaled text box. Run
`test/unit/renderer/TextRenderer.test.ts`, `test/browser/default-tab-grid.spec.ts`,
and the existing explicit-tab cases in `test/browser/text-line-break.spec.ts`.
The browser matrix includes fixed, growing and shrinking containers, clipping,
fractional widths, grouped scaling, and a far-stop inverse case.

## Explicit Percentage Line Cells

`test/e2e/scripts/generate_explicit_line_controls.py [output-directory]` creates
16 observation-only native controls with direct 110%/150% spacing, multiple
paragraphs and soft breaks, Arial/Avenir fonts, mixed regular/bold/italic runs,
and first/last-paragraph spacing enabled/disabled. Keep inherited/default spacing
separate: matching percentage values alone do not establish identical native
layout semantics.

The fixed-size Latin paragraph lane uses the native 1.2em line cell and its
alphabetic baseline only after all used font variants have matching measured
bounds. Preserve growing/shrinking text, embedded-font lifecycle, metric
overrides, vertical/CJK/table text, mixed sizes/families, baseline shifts, math,
symbols, and trailing styled breaks. Explicitly reset every run's weight/style
when its paragraph strut uses a different variant.

Run `test/unit/renderer/TextRenderer.explicitLineCell.test.ts` and
`test/browser/explicit-line-cell.spec.ts`. Browser coverage includes host-font
changes after readiness, mixed font variants, grouping, clipping, wrapping and
fixed/growing/shrinking containers. `FontLineCell.ts` provides the shared,
isolated CSS-baseline measurement used by this lane and spacious bullets; keep
`test/browser/spaced-bullets.spec.ts` in its regression set.

### Unscaled fitting extension and numbered lists

The percentage-cell lane also covers unscaled grow-to-fit and normal-autofit
paragraphs with direct spacing above 100% through 150%. Subtract authored
`lnSpcReduction` before choosing the cell. Shrinking glyphs, inherited/default
percentage values, compact spacing, and highlighted autofit text retain their
separate paths. Native controls reject rounding every expanded baseline or line
cell upward to a whole pixel.

`test/e2e/scripts/generate_unscaled_line_controls.py [output-directory]` creates
32 observation-only controls across 20/32pt Arial/Avenir Light, fixed/normal fit,
100%/110% spacing and highlighted/plain text. Keep DrawingML highlight children
before font children in `rPr`: PowerPoint may ignore out-of-order highlight XML,
which would invalidate its use as a highlight reference.

`test/e2e/scripts/generate_default_number_controls.py [output-directory]` creates
16 observation-only controls across Arial/Avenir Light, 19/28pt text, paragraph
spacing and fixed/growing containers. The default numbered-list lane owns its
source font strut and marker weight, independently of the host UI font. Explicit
line spacing, normal autofit, mixed font bounds, embedded fonts and metric
overrides keep their existing lanes. These controls establish improvements,
not a claim that every control has reached 0.99 SSIM.

Run `test/unit/renderer/TextRenderer.defaultNumberCell.test.ts`,
`test/unit/renderer/TextRenderer.explicitLineCell.test.ts`, and their browser
counterparts `default-number-cell.spec.ts` and `explicit-line-cell.spec.ts`.
Wait for scheduled autofit frames before measuring host-font changes, and convert
physical baseline measurements back through group/autofit scale. Retain the
spacious-bullet and native CJK 0040–0051 regression checks.

### Default body paragraph line cells

`test/e2e/scripts/generate_default_paragraph_controls.py [output-directory]`
creates 48 observation-only controls across Arial, Avenir Light, Segoe UI and
Trebuchet; 20/32pt text; fixed/growing/normal-autofit containers; plain/circle
paragraphs; mixed weights, paragraph spacing and a soft break. Export native PNGs
before comparing. Diagnostic PDFs can establish vector geometry but do not prove
identical PNG rasterization or pixel snapping.

Default unscaled Latin body paragraphs own their source font strut and a 1.2em
line cell. Their native baseline is bounded by both 80% of that cell and the
measured font ascent proportion. Keep titles/metadata, authored or inherited line
spacing, shrinking/reduced text, embedded fonts, mixed font bounds and separate
metric/vertical/table lanes unchanged. Numbered markers retain their own verified
default lane. Circle markers remain regular; centered zero-height SVG gutters
shift from the paragraph baseline instead of acquiring a second font line cell.

Run `test/unit/renderer/TextRenderer.defaultBodyCell.test.ts` and
`test/browser/default-body-cell.spec.ts` with the existing default-number,
explicit-percentage and spacious-bullet checks. The 54 browser cases include
group scaling, wrapping, clipping, three fit modes, late host-font changes and
centered circle markers with a different font and size. Keep first-frame
measurements after scheduled autofit has settled. The 48 native controls prove
improvements or preservation; some still remain below 0.99 SSIM.

### Inherited percentage line cells

`test/e2e/scripts/generate_inherited_line_controls.py output-directory` creates
32 observation-only controls across Arial/Avenir Light, 20/28pt text, direct and
list-style 119% spacing, a bold prefix, styled soft breaks, and empty/tab-only
paragraphs. Export native PNGs and diagnostic PDFs. Keep `solidFill` before font
children in `rPr`/`defRPr`; PowerPoint can ignore an out-of-order fill while the
browser still reads it, invalidating color-based glyph-overlap comparisons.

Equivalent direct and inherited spacing has identical native line origins in
these controls. The eligible uniform Latin percentage-cell lane therefore uses
the resolved spacing regardless of whether it comes from the paragraph or its
presentation/master/list style. Existing font, fit, container, mixed-content and
terminal-style guards still apply; paragraph-level spacing overrides retain
their precedence. Tab-only blank paragraphs retain their separate behavior.

Run `TextRenderer.explicitLineCell.test.ts` and `inherited-line-cell.spec.ts` along
with the existing explicit-cell, empty-cell and paragraph-edge checks. The browser
matrix compares direct, list-style and presentation-level inheritance through
source/built output, groups, wrapping, clipping, fitting modes, late host-font
changes, and point/100% overrides. Native comparisons currently improve all 16
inherited cases without SSIM or foreground-overlap declines; the 16 direct cases
remain unchanged. This does not establish universal text parity.

### Authored underline paint

Horizontal authored underlines use continuous paint and the font's underline
position/thickness. Hyperlink underlines keep their separate PowerPoint behavior;
vertical text retains its existing placement. Compare ordinary, inherited,
hyperlinked, absent, and strike-only decorations separately. The tracked
`generate_hyperlink_underline_controls.py` generator includes plain and shape-link
controls as well as run-level links. Keep real-font native controls alongside the
synthetic descender fixture in `authored-underlines.spec.ts`; it checks continuous
paint, unchanged layout, inherited host offsets, shrinking, groups, wrapping, and
clipping. Font metrics improve most measured native underline controls, but this
does not establish complete text or hyperlink parity.

The [CSS underline-position rules](https://www.w3.org/TR/css-text-decor-4/#underline-offset-origin)
and [OpenType post metrics](https://learn.microsoft.com/en-us/typography/opentype/spec/post)
define the relevant metric origins. The OpenType underline position refers to the
top of the line; it must not be confused with the PostScript center-line definition.

### PowerPoint Mac EMF current-position observations

`generate_emf_current_position_controls.py` creates 36 independent picture
observations on five slides. Export directly through the installed PowerPoint:
the matrix varies `TA_UPDATECP`, left/right/center and top/bottom/baseline alignment,
explicit or absent Dx, clipping/opaque rectangles, MoveTo/LineTo/PolylineTo, and
SaveDC/RestoreDC.
Each picture has consecutive red/blue calls so CP updates can be distinguished
from ordinary text placement. Keep each case in its own EMF; a shared picture
allows off-cell text from an adjacent case to contaminate the observation.

PowerPoint Mac 16.118.1 adds CP to the reference coordinates in these horizontal
Unicode controls. Explicit Dx advances CP even for centered text; absent Dx leaves
it stationary. Glyph painting uses natural font spacing even when explicit Dx is
present. The generator's `--font-spacing` variant observes five font families,
two sizes, regular/bold weights, and explicit/absent Dx in 40 cases; all 20 native
glyph-raster pairs are pixel-identical. This differs from the ordinary
[Windows GDI alignment contract](https://learn.microsoft.com/en-us/windows/win32/api/wingdi/nf-wingdi-settextalign).
The explicit `metafileTextMetrics: 'powerpoint-mac'` mode reproduces the observed
coordinates by rewriting absolute calls and requesting natural glyph advances.
It retains text and clip rectangles, and retains the authored Dx buffer for CP
updates. The default Office and GDI modes retain their existing behavior.
Unresolved operations, rotated fonts, vertical Dx/Dy, malformed data and coordinate
overflow keep their existing playback. This is bounded compatibility, not a claim
of full native EMF parity.

An ignored native font profile may include `"metafileTextMetrics": "powerpoint-mac"`
to select the same mode in the comparison page and scoring captures. The profile
hash versions that choice with the comparison artifacts. Unit coverage checks
coordinate/state/payload preservation and inverse cases; the browser matrix uses
own rectangular glyphs to check pixels through grouped, cropped and lazy pictures.

### Native Mac EMF bounds and rectangular clip coverage

`generate_emf_clip_controls.py` creates independent PATCOPY, rectangle and text
observations with/without clipping, in GDI-only and dual EMF streams (24 cases).
`--mapping` adds 27 cases at half, unit and double logical-to-device scale;
`--origins` adds 16 cases with positive/negative bounds and nonzero physical frame
origins. Export native PNGs and diagnostic PDFs through the exact staged
presentation. Keep the generated binary corpus ignored and observation-only.

The native geometry follows exclusive header bounds while the decoder's viewport
uses inclusive bounds. The Mac mode compensates viewport width/height while
preserving the physical frame origin and the decoder's coordinate scale. The
native PATCOPY PDF rectangles in these controls match that model within 0.0045pt.
Native PNG rectangular clip regions cover every intersected picture-layout pixel;
round their left/top outward down and right/bottom outward up. This follows the
native observations rather than changing the ordinary
[EMF logical clipping contract](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-emf/13cd0c98-d4e9-4ca7-a79d-58055bf45c79).

Recognize only a decoder-generated, single rectangular clip contour. Preserve
other path topologies, transformed clips and object-bounding-box coordinates.
The Mac SVG cache includes the full source-picture layout extent before srcRect
cropping, including stretch fillRect sizing. Office/GDI output keeps the existing
geometry and cache identity. Tests cover pixel coverage through source/built
renderers, eager/lazy media, grouping and cropping, and reuse at equivalent source
picture sizes. Native foreground overlap improves or remains equal across these
controls, but some ordinary rectangle edge-antialiasing SSIM differences remain;
this does not establish universal native parity.

### Native Mac EMF fractional text spacing

`generate_emf_current_position_controls.py --shaping` creates 40 Latin kerning
and ligature observations across five font families, two sizes, two weights, and
explicit/natural advances. `--script-controls` creates 23 controls for combining
marks, Hebrew/Arabic, RTL flags, center/right alignment, glyph indices, vertical
advances, rotation, and clipping. Keep their native PNG/PDF exports ignored and
observation-only. Compare the font actually selected by PowerPoint with the supplied
font program before interpreting spacing differences; matching a family name alone
does not establish matching font faces.

In `powerpoint-mac` mode, eligible horizontal Unicode calls use one SVG origin so
the supplied font can retain fractional advances, kerning, and default ligatures.
Associate all visible Unicode calls with decoded SVG text in paint order before
changing any node. Preserve calls with explicit advances remaining after native
normalization, combining/control characters, glyph indices, RTL flags, rotation,
variable y positions, font-width requests, missing/synthesized font faces, or
unrecognized associations. Center/right calls use the authored reference and SVG
anchor only in the verified identity mapping; mapped calls retain decoder output.
Office and GDI modes retain their existing positioned text.

Regression coverage includes structural opt-outs and source/built browser pixels
through grouped, cropped, and lazy pictures. Native observations currently improve
61 of 63 control crops without SSIM or foreground-overlap declines; this is bounded
evidence, not a claim of universal EMF text parity.

### Literal fraction-slash digits in Mac EMF pictures

`generate_emf_current_position_controls.py OUTPUT_DIRECTORY --fractions` creates
32 observation-only cases on four slides, covering Arial, Aptos Narrow, Calibri
and Cambria Math, two sizes, regular/bold and explicit/natural advances. Each case
compares authored `1⁄16 1⁄32` with ASCII `1/16` and precomposed `½ ⅛`. Export fresh
PNG/PDF references directly with PowerPoint and retain source, font and export
hashes. Native PDF glyph outlines and advances match the fonts' ordinary digits
in all 36 fraction text paint runs, including synthetic-bold fill/stroke pairs.

Browser shaping automatically selects numerator and denominator glyphs around
U+2044. Disabling `frac` alone does not prevent that substitution. Mac EMF Unicode
text now suppresses `frac`, `numr` and `dnom` for literal ASCII-digit fraction-slash
sequences, after exact association with the decoded text. Source characters,
positions, kerning and ordinary ligatures are retained. Explicit decoder feature
settings and unrecognized/glyph-index associations keep their existing behavior;
Office/GDI modes remain separate. This applies even when font metadata is absent,
without introducing another font substitution.

Run `emfNaturalText.test.ts`, `vectorEmfRenderer.test.ts` and
`emf-fraction-digits.spec.ts`, together with the existing EMF text, current-position,
clip, crop and vector browser checks. Owned rectangular font glyphs exercise real
`numr`/`dnom` substitutions through source/built output, groups, cropping and
explicit advances. ASCII slashes and precomposed symbols retain their existing
paint. The native matrix has 28 SSIM/foreground-IoU/tolerant-F1 gains, four
unchanged cases and no declines. All 63 prior kerning/ligature/script controls
remain byte-identical, using their original matched font profile.

In Teach-Music, slide 56 improves from 0.94882 to 0.95494 and slide 57 from
0.95587 to 0.95728; the other 57 PNGs are byte-identical. The corrected fraction
crop on slide 56 improves from 0.42193 to 0.97278. The deck still has 18/59 slides
at or above 0.99 and requires further fidelity work.

### Basic axis-line paint origins

`generate_axis_line_controls.py output-directory` creates 80 observation-only
native controls across horizontal/vertical lines, fractional positions, widths
from 2/3px to 8px, caps, dashes, opacity, near-axis/diagonal geometry, rotations,
and scaled/flipped parents. Export direct PowerPoint PNGs and diagnostic PDFs.
The authored paths use the extent's zero axis; see the
[DrawingML line definitions](https://github.com/LibreOffice/core/blob/master/oox/source/drawingml/customshapes/presetShapeDefinitions.xml#L12157).

The renderer's minimum 1px SVG viewport retains the established half-pixel paint
origin for thin, fractional and odd strokes. Native even whole-pixel axis strokes
use the zero axis. Preserve segment direction when correcting this offset so
flipped dash phases stay ordered. Keep arrow insets, gradient/pattern strokes,
effects, projected scenes, rotations and non-basic connectors in their existing
lanes. The rule changes paint coordinates, not the preset API's minimum viewport
contract, and does not turn off antialiasing on arbitrary SVG paths.

Run `ShapeRenderer.axisLinePaint.test.ts`, the existing shape/preset unit tests,
and `axis-line-paint.spec.ts`. Browser pixels cover source/built renderers,
odd/even widths, DPR 1/2, and transformed parents. Native controls show 31 SSIM
and foreground-overlap gains with 49 unchanged cases and no declines. A blanket
zero-origin or crisp-edges rule fails thin/odd controls and must not replace this
bounded behavior. These observations do not establish universal raster parity.

### Repeated spaces at automatic line boundaries

`generate_whitespace_controls.py output-directory` creates 48 observation-only
DrawingML text controls on 12 pages. Export PNGs directly through PowerPoint and
retain a diagnostic PDF for text-origin checks. The matrix includes Avenir and
Arial, left/center/right/justified alignment, single/repeated spaces, wrapping and
overflow, shrinking, groups, leading/trailing spaces, soft breaks, adjacent runs,
authored nonbreaking spaces, tabs, and multiple paragraphs.

Horizontal repeated spaces retain their authored characters using preserved
wrapping. Replacing them with nonbreaking spaces can indent the next wrapped
word and shift centered text. Paragraph and explicit-line edge spaces collapse
separately; preserving a trailing space as part of the shaping run can also shift
alignment. Keep interior spaces before adjacent runs and authored nonbreaking
spaces intact. Vertical text retains its existing whitespace path pending native
controls for that axis.

Run the TextRenderer unit tests and `repeated-spaces.spec.ts`. The browser matrix
checks actual wrapped-word bounds through source/built rendering, ordinary/scaled
group parents, alignment, wrap opt-outs, and all three autofit modes. The native
matrix shows 19 SSIM gains and 29 unchanged cases for this correction; it does not
establish complete native text parity.

### Supplied-font coverage and fraction fallback

`generate_fraction_font_controls.py output-directory` creates 104 observation-only
controls across four fonts, two sizes, regular/bold/italic styles, missing and
primary-covered fractions, wrapping, shrinking, groups, soft breaks, adjacent
runs, mixed sizes, and baseline shifts. `--space-first-last-para` produces a
separate version with that body property explicitly enabled. Retain native PNGs
and PDF font/origin diagnostics for each version.

Configured byte fonts expose bounded Unicode coverage from one OpenType
[`cmap` format 4 or 12](https://learn.microsoft.com/en-us/typography/opentype/spec/cmap).
Unknown, malformed, legacy-symbol, and unsupported font inputs do not prove a
glyph missing. Coverage belongs to the live configured face, selected by weight
and style. Fraction fallback waits for font settlement and skips failed/disposed
faces. It preserves primary-covered glyphs, author text, hyperlinks, and the
primary line strut. Combining/variation sequences and unverified vertical, RTL,
and symbol-font paths retain their existing behavior.

The valid native matrix confirms the primary-versus-Cambria Math substitution
choice and has 38 whole-crop SSIM gains, zero declines, and 66 unchanged cases.
Earlier controls put `lnSpc` after `spcBef`/`spcAft`, violating the DrawingML
paragraph-property sequence. PowerPoint ignored their requested 150% spacing;
the reported 12.5px baseline mismatch and 31 score declines were invalid evidence.
Retain those old artifacts for audit, but use fresh native exports from the
corrected generator. `test_fraction_font_controls.py` checks the schema order
for every generated paragraph, with both values of `spcFirstLastPara`.

Use the schema-aware `get_or_add_lnSpc()` helper rather than appending line spacing
after margins. An XML parser finding a property does not prove that PowerPoint
accepted it. Native controls remain bounded evidence rather than universal paint
parity. On the representative Teach-Music deck, the fraction correction improves
slide 58 and leaves the other 58 raster captures unchanged.

Run `fontGlyphCoverage.test.ts`, `ConfiguredFontLoader.test.ts`,
`FractionFontFallback.test.ts`, `TextRenderer.fractionFallback.test.ts`, and
`fraction-font-fallback.spec.ts`. The browser matrix uses owned synthetic fonts
and checks source/built rendering, primary coverage, absent fallback resources,
wrap opt-outs, groups, all autofit modes, glyph advances, and line-box stability.
Keep configured-font metric checks in the diagnostic set: three assertions in
`configured-font-metrics.spec.ts` currently fail identically before and after this
correction (reduced-line box height, the old 1.547 spacing expectation, and an
empty table paragraph-font expectation). These are open follow-up checks rather
than new fallback regressions.

### Automatic-number marker fonts

Automatic numbers follow the first visible text run's resolved font, weight and
italic style, including when `buFont` requests a different literal or theme face.
Character bullets keep their explicit literal/theme font and regular style; an
unspecified character-bullet font follows the text family without inheriting its
bold or italic style. Explicit marker styles also prevent host-page typography
from leaking into a slide.

Generate the bounded observation matrix with
`test/e2e/scripts/generate_marker_font_controls.py OUTPUT_DIRECTORY` using the E2E
virtual environment. It refuses to overwrite an existing presentation. Its 48
observations combine Arial/Avenir Light body text, absent/literal/theme bullet
fonts, automatic numbers/character bullets and regular/bold runs. Paragraph defaults
deliberately differ from run properties. Export fresh PNG/PDF references directly
from PowerPoint and inspect the PDF marker fonts alongside whole-crop metrics.
The native matrix has 18 SSIM gains, zero declines and 30 unchanged cases, including
all 24 character-bullet controls unchanged. It is observation-only evidence and
does not establish parity for every numbering system or script.

Run `TextRenderer.numberFont.test.ts` and `marker-fonts.spec.ts`. The browser matrix
uses owned synthetic fonts across source/built entry points, ordinary/grouped
shapes, all three autofit modes, font overrides and bold opt-outs. Its 144
combinations check marker font/style and measured advances under a bold/italic
host page. Keep the adjacent bullet, wrapping and shape-text inheritance browser
checks in the verification set. The representative Teach-Music comparison improves
slides 2, 4, 5 and 39, leaves 54 slide images byte-identical, and changes slide 41
by less than 0.000001 SSIM. The deck still requires further fidelity work.

### Additional italic for intrinsic-italic faces

A standalone slanted face registered with normal style can require another italic
transform when a run requests `i="1"`. Native PowerPoint Mac controls apply an
87/256 shear; Chrome can treat the supplied outlines as already italic and leave
them unchanged. Inspect the native PDF text matrix and the actual font program
before attributing this mismatch to font substitution. A nonzero `post` italic
angle can identify the intrinsic slant even when `head` and `OS/2` style flags say
normal. Those style-selection flags retain their existing metadata meaning.

Configured byte fonts now derive a separate italic variant for that combination.
Composite wrappers preserve the original glyph instructions and horizontal
metrics, and retain the original shaping glyph IDs. Nested components reference
untransformed copies so the shear occurs once. Explicitly registered italic faces,
normal-style runs and fonts without proved intrinsic slant keep their existing
path. Static horizontal TrueType outlines are supported; variable, vertical,
color/bitmap, unsupported or malformed fonts retain the original font data.
Derived faces share the existing registration limits, readiness and disposal
ownership. No licensed font binaries belong in the repository.

Generate fresh controls with
`test/e2e/scripts/generate_italic_synthesis_controls.py OUTPUT_DIRECTORY` using the
E2E virtual environment. The observation-only matrix has 48 cases spanning Lucida
Calligraphy, Arial and Trebuchet, three sizes, regular/bold/italic styles, wrapping
and its opt-out, groups, tables, autofit, paragraph spacing, adjacent runs, soft
breaks and underlines. Direct PowerPoint PNG/PDF comparison gives 18 SSIM gains,
zero declines and 30 unchanged cases, with unchanged browser text-layout bounds.
The representative Teach-Music comparison improves slide 51 from approximately
0.9473 to 0.9630. It is not yet at the requested 0.99 threshold.

Run `fontItalicShear.test.ts`, `trueTypeMetadata.test.ts`,
`ConfiguredFontLoader.advances.test.ts` and `intrinsic-italic.spec.ts`, together with
the existing font-advance, kerning, fallback and marker-font checks. Owned synthetic
fonts verify normal/italic opt-outs, both metadata indicators, unchanged advances
and line breaks, groups, all three autofit modes, and source/built entry points.
Retain source font hashes and independent decomposition/bytecode checks with the
native evidence; a screenshot score alone cannot establish glyph-program parity.

The legacy kerning browser fixture checks its unkerned `AA` width separately from
the `AV` adjustment. Its old width expectations predated native eighth-point
advances: the same 38.34375px/31.9375px widths reproduced with the previous font
loader. Retain the native advance expectation and the independent -200-unit pair
check rather than widening the tolerance to accommodate the old expectations.

### Table baseline and paragraph font alignment observations

Use `test/e2e/scripts/generate_table_baseline_controls.py OUTPUT_DIRECTORY` with
the E2E virtual environment to isolate table text placement from minimum row
growth. The default 96 observation-only cases combine Arial, Segoe UI, Avenir
Light and Trebuchet, 20/24pt, regular/bold text, top/center/bottom cell anchors,
and one/two soft lines. Cells have a fixed 150px height, asymmetric explicit
margins and fractional origins. The generator refuses to overwrite an existing
presentation. Repeat `--font-size`, `--font`, `--anchor` and `--font-align` to
select a matrix slice. Paragraph `fontAlgn` is independent of the cell anchor.
`--uniform-paragraph` also styles `defRPr`, soft-break `rPr` and `endParaRPr`,
which isolates inherited paragraph and break metrics from the visible runs.

Native evidence currently includes the default matrix, a 22pt slice and a 22pt
`--font-align ctr` slice: 192 cases on 48 direct PowerPoint PNG/PDF pages. The
default 20pt/24pt browser measurements show Segoe UI baselines approximately
1.3–1.8px below native output. The other three families have smaller differences
that depend on anchor, size and raster phase. At 22pt, changing native paragraph
font alignment to center moves Segoe baselines by roughly 1.3px and changes
Avenir's second-line placement; the corresponding Arial/Trebuchet baselines
remain unchanged. Native one-line/two-line placement also distinguishes layout
line height from glyph baseline advance. A universal fixed offset or whole-point
spacing rule has not been established by this evidence.

Keep paragraph font alignment separate from cell vertical anchoring. DrawingML's
[`fontAlgn` values](https://www.datypic.com/sc/ooxml/a-fontAlgn-1.html) affect text
placement within a line; `tcPr@anchor` positions the text block within a cell.
Retain each generated source, export/font/browser hashes, per-run native and
browser baselines, cell bounds and untouched reference images alongside metrics.

The renderer now resolves inherited paragraph `fontAlgn` and applies explicit
top/center/bottom alignment to uniform, single-line, ordinary table cells with
verified configured font coverage and Windows line metrics. It waits for every
cell's font work and measures within the connected table. This adjusts text paint
without changing inline advances, row height or borders. Default/`auto`/`base`,
wrapped/multiple lines, mixed sizes/styles, synthetic bold, bullets, point spacing,
metric overrides, merged cells, groups and transformed tables retain their existing
layout. Explicit `auto` and `base` reset inherited font alignment.

Additional native matrices use Arial/Lucida Calligraphy, 22/24pt, all five paragraph
alignment modes and both default and fully styled paragraph/break properties:

```bash
test/e2e/.venv/bin/python test/e2e/scripts/generate_table_baseline_controls.py OUTPUT_DIRECTORY \
  --font Arial --font 'Lucida Calligraphy' --anchor ctr \
  --font-size 22 --font-size 24 \
  --font-align auto --font-align base --font-align t --font-align ctr --font-align b
# Repeat into a different directory with --uniform-paragraph.
```

Together the five matrices contain 352 native observations on 88 PowerPoint PNG/PDF
pages. The explicit alignment fix improves 28 cases, preserves 324 and declines in
none, measured with SSIM, foreground IoU and tolerant foreground F1. Font-box
alignment uses separate raster rounding of the line and Windows ascent/descent;
PDF point baselines alone did not predict the PNG phase. A broader baseline
adjustment regressed Segoe UI at 22pt and remains unimplemented. Multi-line native
controls also distinguish unstyled soft breaks from fully styled paragraphs.
The browser regression matrix covers source/built output, fractional origins,
adjacent runs, zoom and opt-outs. The original 59-slide Teach-Music capture gains
on slides 51 and 55 with the other 57 PNGs byte-identical; slide 55 reaches 0.99142.
This is bounded table alignment evidence, not a claim of full table parity.

### Musical-symbol fallback and closing punctuation

`generate_music_symbol_controls.py OUTPUT_DIRECTORY` creates 80 observation-only
cases on 20 slides: isolated Segno, Coda and treble-clef characters in Arial and
Trebuchet, 20/28pt, regular/bold, shapes/groups/tables, plus wrapping, shrink,
adjacent runs, soft breaks, mixed sizes, baseline shifts and multiple paragraphs.
These are individual symbols, not score excerpts. Export both PNG and PDF with
native PowerPoint and retain the generator inputs and export/font/browser hashes.
The native PDF selects Sans Serif Collection for all 82 symbol occurrences.

Musical-symbol fallback requires a supplied, successfully loaded Sans Serif
Collection face with verified glyph coverage and a supplied primary face that
proves the glyph missing. It preserves existing primary glyphs, unknown/failed
faces, combining or formatting clusters and the surrounding run/link. The fallback
span uses zero line height so its unusually large font box does not enlarge the
primary line strut. No font binary is distributed by the renderer.

Closing-punctuation layout must retain these inline font spans. Flattening the
run during its delayed measurements erased both musical and fraction fallback.
The measurement now compares physical baselines, preserves styled UTF-16 text
slices when creating a hanging cluster, and coalesces temporary split text nodes
after measuring. Font-box tops alone can mistake different fonts on the same
line for an orphaned closing mark; uncoalesced text nodes can change kerning.

`glyph-fallback-punctuation.spec.ts` checks source and built output for music and
fractions, primary coverage, absent/failed fallback faces, hanging opt-outs,
shapes/groups/tables, wrap/shrink/nowrap, exaggerated fallback font boxes, and a
forced orphan that actually moves the styled glyph into a hanging cluster. Keep
the existing CJK hanging-punctuation browser test alongside this matrix.

The native 80-case matrix improves on every case with no SSIM, foreground-IoU or
tolerant-F1 declines. In the original 59-slide Teach-Music comparison, slide 55
improves from 0.99142 to 0.99227 and visibly restores its Segno symbol. The 453
changed pixels are confined to the symbol and closing parenthesis; the other
58 PNGs remain byte-identical. This does not claim complete music notation or
full font-fallback parity.

### Synthetic-bold paint observations

`test/e2e/scripts/generate_bold_paint_controls.py OUTPUT_DIRECTORY` creates 24
observation-only controls on six slides. It compares regular and requested bold
Avenir Light/Lucida Calligraphy at 18/36/96pt, using an isolated `H` and `HIgp`.
Fractional frame origins, explicit insets, 110% line spacing and uniform paragraph
defaults isolate paint from default numbered-paragraph layout. The generator
refuses to overwrite an existing presentation. Export fresh PNG and PDF references
directly from PowerPoint; keep the source, font and export hashes with the controls.

Native PDF text matrices distinguish synthetic bold's stroke, vertical scale and
origin shift. Those vector measurements alone do not establish native PNG parity:
glyph hinting, pixel rounding and paragraph placement remain separate checks.
Compare stem coverage and foreground geometry as well as whole-crop SSIM across
all sizes. Preserve real-bold and regular opt-outs, explicit line spacing, automatic
numbers, character bullets, hyperlinks and the existing intrinsic-italic matrix
when testing a renderer change. The original Teach-Music references were repeated
through PowerPoint and all 59 PNGs matched byte for byte; the baseline differences
are reproducible. These controls do not imply an accepted global bold-paint fix.

### Default numbered-paragraph raster placement

Uniform, single-line, left-aligned hanging numbered paragraphs in top-anchored shapes now use
a cumulative line grid rounded in slide pixels, with paragraph margins added
outside the rounding. Use the original Windows ascent/descent ratio without the
default body-text ascent cap. Whole-point PDF baseline rounding regressed native
PNG controls and must not replace this raster rule.

When the configured face proves that requested bold is synthetic, a separate
derived face retains horizontal advances and original glyph programs while applying
the native vertical paint transform and origin shift. The renderer adds the native
stroke with browser weight synthesis disabled. It waits for successful registration
before selecting that face. Regular and real-bold faces retain their existing paint.
This is bounded to uniform Latin numbered bodies with verified glyph coverage.
Character bullets, wrapped/soft lines, mixed styles, explicit line spacing, metric
overrides, shrinking text, groups, placeholders, rotated/reflected/vertical text, tables,
other anchors and authored outlines retain their existing paths. Browsers without
the required synthesis/stroke properties also retain the original bold path.

Re-export `generate_default_number_controls.py` and
`generate_marker_font_controls.py` with PowerPoint, preserving original source,
font, native PNG/PDF and browser hashes. Against a fresh capture of the previous
accepted Git revision, the two matrices have 34 SSIM/foreground-IoU/tolerant-F1
gains, 30 unchanged cases and zero declines across 64 observations. All 24
character-bullet controls remain unchanged. The 24 explicit-spacing paint controls
above remain a separate diagnostic matrix.

Run `NumberedTextLayout.test.ts`, `TextRenderer.defaultNumberCell.test.ts`,
`fontItalicShear.test.ts`, `ConfiguredFontLoader.advances.test.ts` and
`default-number-baselines.spec.ts`, retaining adjacent font-advance, marker,
intrinsic-italic and table-alignment browser checks. The new browser matrix covers
source/built entries, fractional origins, zoom, detached readiness, both default
autofit modes, adjacent runs, links, unchanged advances and relevant opt-outs.

The 59-slide Teach-Music comparison improves slide 4 from 0.94791 to 0.98397,
slide 5 from 0.97370 to 0.97945 and slide 39 from 0.96610 to 0.96877. Another
55 PNGs are byte-identical. Slide 41 has a repeatable 26-pixel raster variation
confined to its return arrow, below 0.000001 SSIM; a repeat capture matches its
previous image exactly. The mean is approximately 0.97792, with 18/59 slides
at or above 0.99. The requested all-slide threshold remains unmet.

### Prepared review comparisons

The E2E API prepares representative presentation cases in the background while it
is running. It watches PPTX files, native references, renderer/page code, font
profiles and local fonts, waits two seconds for edits to settle, and evaluates one
case at a time. Cases containing `oracle-` are only watched after an explicit
comparison request, so starting the server does not launch the generated corpus.
`GET /api/review-readiness/{case}` reports whether the current inputs are ready.

Use `PPTX_E2E_PREWARM_FILES` to restrict automatic preparation to exact case stems
from the document selector. Multiple names are comma-separated:

```bash
PPTX_E2E_PREWARM_FILES=teach-music-2026-projector pnpm dev:e2e
# Or: PPTX_E2E_PREWARM_FILES=teach-music-2026-projector,biotherm-brand-logo-2021
```

Unset or blank keeps the default discovery of all representative documents plus
explicitly watched oracle cases. An explicit name can also select an oracle case
without first opening it. The restriction applies to both discovered and watched
cases, across default and Windows sources, before checking their versions.
Manual evaluations and cached artifacts remain available for excluded documents;
their readiness response has `backgroundEnabled: false` and `status: "manual"`.
Restart the API after changing this environment variable.

A prepared evaluation is reused when its input hashes, renderer content, font
profile, browser version, capture settings and evaluation implementation match.
The exact original/rendered raster pair also has a persistent cache of its metrics,
screenshots and diff heatmap. Unchanged pages reuse that comparison even when
another page changes. Versioned diff URLs remain stable across review sessions;
changing either image produces a new URL. Missing or corrupt artifacts are
regenerated, and a source change during evaluation prevents publishing a mixed
version. Network-linked media keeps fresh captures because it has no local content
version to watch.

A commit or unrelated working-tree status change keeps a prepared comparison warm
when rendering inputs and content hashes are unchanged. Cached provenance retains
the Git revision and dirty state of the actual capture; those descriptive fields
do not invalidate identical raster output. A renderer content, source, reference,
font, browser, capture setting, or evaluation implementation change still versions
the evaluation.

The ignored cache lives under `test/e2e/reports/comparison-cache/` and survives API
restarts. `PPTX_E2E_COMPARISON_CACHE_MB` bounds its raster storage (default 1024 MB);
old entries are evicted as needed. Set `PPTX_E2E_PREWARM=0` to disable background
preparation while retaining caching for explicit evaluations. Cached artifacts are
review evidence, not updates to baselines or manual verdicts.

Focused verification:

```bash
cd test/e2e
.venv/bin/python -m pytest test_comparison_cache.py test_review_preparation.py test_server_comparison_cache.py
```

A ready comparison opens using the cached reference, rendered screenshot and diff,
without downloading or rendering the presentation again. Structural diagnostics
load on demand when a slide's Diagnostics panel is opened. Add `live=1` to the
comparison URL to use the full interactive HTML/PDF preview path. A missing cache
keeps the existing live preview and progressive evaluation behavior. The API's
`prepared_only=true` evaluation query returns 204 on a cache miss and never starts
another capture or waits for an in-progress preparation job.

### Percentage paragraph baseline grid

`generate_percentage_grid_controls.py OUTPUT_DIRECTORY` generates 48 controls on
12 slides for direct PowerPoint PNG export. The matrix covers Arial, Avenir Next
LT Pro Light and Lucida Calligraphy at 18/30pt, 110/150% line spacing, tabs,
mixed styles and empty paragraphs with different point sizes. Keep these local
binaries ignored; the tracked generator reproduces the control inputs.

`PercentageTextLayout.test.ts` and `percentage-baselines.spec.ts` cover cumulative
raster baselines while retaining fractional line-cell advances. The browser
matrix runs the source and built entries, adjacent runs, links, tabs, blank
paragraphs, real bold/italic faces, zoom, detached readiness, and unsupported
tails. It retains explicit opt-outs for paragraph/point spacing, missing or
failed fonts, unknown glyphs, low Windows ascent ratios, metric overrides,
synthetic bold, highlights, superscripts, wrapping, soft breaks, mixed sizes,
groups, rotation, vertical text and centered anchors. Run the neighboring
explicit/inherited/mixed line-cell, paragraph-edge, table and numbered-baseline
browser suites when changing this path.

The paint correction is limited to a prefix of verified top-anchored Latin
paragraphs with zero paragraph spacing and one physical line per paragraph.
Font Windows ascent ratios must support the existing 3/4-cell baseline and the
selected faces must cover every character. Unsupported paragraphs end the
prefix; their layout and following text retain their existing behavior. Block
sizes, inline advances and clipping remain owned by the original layout.

The verified Teach-Music comparison improves slide 12 from 0.94841 to 0.95233 and
slide 22 from 0.97804 to 0.98341. The remaining 57 PNGs are byte-identical to the
preceding fraction-shaping round. The mean is approximately 0.97821, with 18/59
slides at or above 0.99. The all-slide target remains unmet. Native PDF glyph
coordinates are diagnostic evidence; the fixed-resolution PowerPoint PNGs remain
the pixel comparison authority.

The adjacent paragraph-edge test derives descent-side trimming from the native
1.2em percentage cell and the resolved Arial font descent. Its previous 1.19em
half-leading expectation failed all eight cases on the preceding renderer as
well; this expectation update does not change renderer behavior.

### Mixed styles in percentage-spaced bullets

`generate_mixed_percent_bullet_controls.py OUTPUT_DIRECTORY` generates 64 native
controls on 16 slides: Arial, Avenir Next LT Pro, Segoe UI and Trebuchet MS;
110/150% spacing; regular, bold, mixed weight and mixed italic runs; both
`noAutofit` and `spAutoFit`. Text wraps and includes authored underlines, a literal
Arial circle bullet, paragraph spacing and a following paragraph. The
`--double-triple` option adds a separate 32-case, eight-slide matrix for mixed
styles at 200/300% spacing. Use direct PowerPoint PNG exports and keep generated
packages, fonts and images ignored.

The existing percentage bullet line cell now covers ratios above 100% through
300%. Runs may differ in weight/style only when their measured font ascent and
descent match. Validate all variants before changing the DOM, then explicitly
reset each run's weight/style to prevent the paragraph font from making regular
runs bold or italic. Font-family/point-size mismatches and the existing fit,
metric, script, wrapping, table and vertical opt-outs retain their behavior.

The 96 new native controls improve SSIM, foreground IoU and tolerant foreground
F1 against the preceding renderer. `TextRenderer.spacedBullets.test.ts` covers
the extended percentage range, mixed styles and atomic rejection of invalid
variant metrics. `mixed-spaced-bullets.spec.ts` exercises source/built entries,
wrapping, clipping, groups, a tall host font and fitting/wrapping opt-outs.
Retain the existing spacious-bullet, marker, underline, line-cell and CJK checks.

Teach-Music slide 46 improves from 0.95197 to 0.99237; the other 58 PNGs are
byte-identical. The controlled full-deck mean is approximately 0.97889, with
19/59 slides at or above 0.99. The remaining all-slide and exact-layout/background
requirements are still open.

### Default single-line text anchors

`generate_default_anchor_controls.py OUTPUT_DIRECTORY` generates 96 native cases
on 24 slides: ordinary text boxes and title placeholders, four font families,
18/36pt, regular/bold, and top/center/bottom anchors. `--compact` generates the
same matrix in short frames, including frames shorter than the nominal line
cell. Both matrices reproduce all package parts and case metadata; keep native
PNG/PDF exports and font binaries ignored.

The native single-line baseline rounds the original Windows ascent share of a
1.2em cell in slide pixels, using the same metric validation as default numbered
text. Fractional anchor space is added separately; compact frames may have
negative anchor space. The correction moves glyph paint after font and inline
work settles, retaining paragraph flow, frame bounds and inline advances.

The path requires an unscaled, single physical Latin line with default line
spacing, `noAutofit`, zero paragraph margins, a verified configured face and
complete glyph coverage. Top/center/bottom anchors and default/baseline font
alignment are covered. Wrapping, soft breaks, tables, groups, inner scaling,
rotation, explicit spacing/alignment, unknown or failed fonts, synthetic bold,
mixed sizes/styles and baseline shifts retain their existing contracts.

`SingleLineTextLayout.test.ts` covers rounding, fractional anchors, compact
frames and metric validation. `default-anchor-baselines.spec.ts` checks source
and built entries, title/ordinary containers, zoom, detached readiness, clipping,
links, highlights and opt-outs. Identical owned fixture fonts loaded as bytes
and URLs distinguish metadata-dependent paint from unchanged glyph layout.
The 192 native controls have 92 gains and 100 unchanged cases, with no declines
in SSIM, foreground IoU or tolerant foreground F1. Matching PDF point coordinates
alone is insufficient: the rejected point-rounding model regresses native PNGs.

The full Teach-Music comparison improves nine pages and leaves 50 PNGs
byte-identical. Slide 41 improves from 0.98488 to 0.99375. The controlled mean is
approximately 0.97960, with 20/59 slides at or above 0.99. The all-slide and exact
layout/background goals remain open.

When browser jobs overlap, use a persistent Vite server or distinct server ports.
Two Playwright invocations sharing a managed `webServer` can interrupt each other
when its owning invocation exits. Diagnose connection failures separately from
renderer assertions and rerun affected checks against the intended live server.

A long-running Vite server can also retain a transformed `dist/` module after a
build, because that directory is ignored by its watcher. The anchor browser test
versions its built-entry URL to verify the current artifact. Compare the served
module with the actual build when source and built behavior unexpectedly differ.

### Mixed symbol and Latin line cells

`generate_symbol_line_controls.py OUTPUT_DIRECTORY` generates 144 native cases
on 36 slides: Arial, Calibri, Trebuchet MS and Segoe UI, 20/30pt, top/center/bottom
anchors, a Wingdings symbol before/after Latin text, and single/first/last
paragraph placement. Each paragraph specifies 110% spacing and `noAutofit`.
The owned test text is `HIgp` plus an arrow; no font binaries belong in Git.
The matrix is observation-only and does not increase capability rank.

Use direct PowerPoint PNG exports at 1280x720 as the reference, retain source,
font-profile and native-image hashes, and compare per-case SSIM, foreground IoU
and tolerant foreground F1. Native PDF text coordinates and embedded glyph
outlines provide separate diagnostics; PDF point baselines do not replace PNG
raster evidence. The generated package parts and case metadata are reproducible.

The first strut-ownership probe improved Teach-Music slide 12 from 0.95233 to
0.95679, but regressed 24 of these controls. A symbol line-cell probe with the
existing trailing-edge rule improved the source slide to 0.95653 but still
regressed 18 centered controls. These probes are rejected and have no production
code changes. Keep single and multiple paragraphs, all anchors, symbol order,
Latin glyph advances and hyperlink underlines together when deriving a fix.

The native PDF's Wingdings arrow has the same decomposed outline and horizontal
advance as the configured face. Replacing that font does not explain this
mismatch. The accepted deck remains at 20/59 slides at or above 0.99 SSIM; mixed
symbol line-cell and anchor behavior still need a verified correction.

### PNG image-fill alpha quantization

`generate_blip_alpha_controls.py OUTPUT_DIRECTORY` generates 60 native cases on
15 slides: white/navy backgrounds, 0/2/10/50/100% alpha, native/integer/fractional
scaling, rectangle/ellipse clips, eight authored RGB colors and six source alpha
values. The default includes explicit empty effect lists. `--theme-effects`
retains the template's effect references as a separate composition regression
matrix. Both modes reproduce all 67 package parts, case metadata and the generated
PNG; the fixtures are observation-only.

PowerPoint rounds source premultiplied RGB bytes, multiplies and rounds both RGB
and alpha, then scales the resulting bitmap. Retaining floating CSS/SVG opacity
introduces different byte rounding. For example, `[245,130,31,128]` at 2% opacity
becomes premultiplied `[2,1,0,3]`, yielding `[254,253,252]` over white. Multiplying
unpremultiplied RGB or changing only the alpha channel gives different colors.

The renderer prepares static 8-bit PNG image fills at source resolution, caches
the resulting URL with the existing media resources and shares concurrent work.
Both eager and lazy image-fill paths await that preparation. Canceled renders do
not register new URLs; cache ownership remains with the slide/viewer. Animated,
16-bit, malformed, excessive-size, non-PNG and external sources retain their
existing paths. Shape effects and 3D also retain their existing composition.

The flat native matrix has 36 gains and 24 unchanged cases in SSIM, color MAE and
exact pixels, with all 2,400 interior color samples matching PowerPoint exactly.
Two binary foreground diagnostics decline slightly at color thresholds; these
are not geometry regressions and do not override the direct RGB evidence. The
60 inherited-effect cases remain byte-identical to the prior renderer. Direct
SVG alpha-transfer probes were rejected because partially transparent source
pixels did not preserve native rounding.

`pngOpacity.test.ts` covers native byte values and invalid-input guards.
`premultiplied-image-opacity.spec.ts` reproduces the original mismatch and checks
source/built entries, both backgrounds and shared resource reuse.
`png-opacity-lifecycle.spec.ts` checks concurrent decoding, cancellation and
unsupported inputs. Retain the shape-image-opacity, media/group, background,
package and external-media checks for image readiness and container effects.

The controlled Teach-Music deck improves 57 pages and leaves two unchanged in
SSIM. Its mean exact-pixel fraction rises from 0.86695 to 0.93647; mean SSIM rises
from 0.979603 to 0.979638. The count at or above 0.99 remains 20/59. Sample blank
watermark regions now match about 95% of pixels exactly, so exact backgrounds,
the all-page target and the critical 42-59 layout requirements remain open.

### Filled arrowhead geometry and wrapped-line controls

`generate_filled_marker_controls.py OUTPUT_DIRECTORY` generates 72 triangle and
stealth configurations on 18 slides: 0.75/6pt lines, all nine width/length pairs,
horizontal/diagonal directions and both endpoints. `--curved` generates 32
curved/elbow parent cases on eight slides. Native PDF paths independently verify
2/3/5 line-width dimensions with a 2pt floor; stealth notch distances are 1/2/3
line units for small/medium/large lengths, respectively. Marker reference points
and shaft insets meet at that notch. Both modes reproduce their package parts
and case metadata.

SVG marker viewports follow `viewBox` and `preserveAspectRatio`; uniform fitting
can shrink unequal dimensions even when `markerWidth` and `markerHeight` are
correct. Filled markers use independent axis scaling. See the
[SVG marker coordinate rules](https://www.w3.org/TR/SVG2/painting.html#Markers).
Native vectors establish the dimensions and notch geometry; screenshot scores
alone do not establish those values.

All 104 new native controls improve in SSIM and foreground IoU. Tolerant
foreground F1 improves in 103, with one small diagnostic decline; preserve that
diagnostic rather than hiding it. The existing four-page oval matrix remains
byte-identical. `FilledMarkers.test.ts` covers dimensions, references and shaft
insets, while `filled-markers.spec.ts` checks source/built entries, scaled groups,
full head bounds and authored tips through antialiased pixel coverage. Retain
curved, tiny-leg, flipped, gradient and omitted-marker regressions when editing
this path. Legacy numeric assertions now follow the native dimensions.

The full Teach-Music comparison improves slides 47, 48 and 49 and leaves the
other 56 PNGs byte-identical. Mean SSIM is approximately 0.979690; 20/59 slides
remain at or above 0.99. This corrects arrow geometry without establishing the
remaining all-page, exact-background or critical-layout requirements.

`generate_wrapped_percentage_controls.py OUTPUT_DIRECTORY` generates 144 cases
on 36 slides: four families, 110/150% authored spacing, top/center/bottom anchors,
regular/bold text, wrapped lines, soft breaks and separate paragraphs. Two frame
phases distinguish coordinate rounding. Native PDFs contain three physical
lines in every case. The matrix is observation-only and reproduces all package
parts and case metadata.

A half-pixel wrapped-text probe improved source slide 56 but regressed 60 native
cases and was rejected. Slide 56's authored spacing is 150%; the 180% value is
the resulting CSS line height. No text-layout change from this investigation is
accepted. Separately, stripping hint instructions from local copies of the 37
configured font files left 11 diagnostic slide PNGs byte-identical in the tested
Chrome environment; this is not a claim about every browser or font.

### Native font raster diagnostics on macOS

`probe_native_font_raster.py` compares CoreText's quantized and unquantized glyph
paint against an existing native PNG/PDF control matrix. It reads configured font
bytes, uses native PDF glyph origins, and records source, PDF, PNG and font hashes.
It requires matching 96dpi slide dimensions and refuses to overwrite its report.
It neither exports presentations nor modifies fonts, source files or references.

From the project root, after generating and exporting the wrapped controls:

```bash
test/e2e/.venv/bin/python test/e2e/scripts/probe_native_font_raster.py \
  docs/agent-tmp/teach-music/wrapped-percentage-controls \
  --font-profile test/e2e/testdata/font-profiles/teach-music/fonts-v7.json \
  --output docs/agent-tmp/native-font-raster.json
```

`--case` accepts repeatable exact/glob filters. The default colors match those
controls; supply `--foreground R,G,B` and `--background R,G,B` for another matrix.
The selected glyph needs a following native glyph origin to bound its crop.

The 432-glyph matrix lowers mean native-image MAE for all eight physical faces
(four families, regular/bold). Individual glyphs still regress, so this is an
observation rather than a universal raster contract. PDF origins and PNG paint
also have different quantization; do not use PDF coordinates as exact PNG
baseline evidence. Skia explicitly handles subpixel positioning itself and
[disables CoreGraphics quantization](https://skia.googlesource.com/skia/+/refs/heads/main/src/ports/SkScalerContext_mac_ct.cpp).

A temporary horizontal glyph-paint probe improves SSIM and foreground IoU in
all 144 wrapped/soft-break/paragraph controls. Tolerant foreground F1 declines in
21; retain those diagnostics. A second probe that also rounds every baseline
regresses 31 controls in SSIM. Several critical source pages also regress with
the horizontal probe. Neither probe is accepted into the renderer. Future work
must preserve existing baseline corrections, decorations, fallback runs,
ligatures, frame alignment, zoom and lifecycle behavior, and verify the full
deck. The accepted Teach-Music result remains 20/59 pages at or above 0.99.

### Native font origin and fractional phase controls

`generate_font_origin_controls.py OUTPUT_DIRECTORY` creates 144 observation-only
cases on 36 slides. It combines Arial/Avenir Next LT Pro, 20/36pt, regular/bold,
left/center/right alignment, 100/110/150% spacing and two fractional frame origins.
Each case contains repeated H glyphs with kerning disabled, AV pairs with kerning
enabled, and mixed-width text. Positions in `cases.json` reflect the actual EMU
coordinates. Existing source or metadata files are preserved. Compare regenerated
package parts and metadata rather than ZIP timestamps when checking reproducibility.

```bash
test/e2e/.venv/bin/python test/e2e/scripts/generate_font_origin_controls.py \
  docs/agent-tmp/font-origin-controls
```

Export the generated source directly through native PowerPoint to 1280×720 PNGs
and a diagnostic PDF before evaluating it. Retain the generator/source, native
export, application version, font profile/files, renderer and browser hashes. The
matrix supplements the original presentation; its scores do not count toward
the original presentation's acceptance target.

The CoreText tool also supports an independent X-phase sweep, without a control
directory or PDF. Sizes are CSS pixels, not points. It fixes Y, samples fractional
X positions in `[0,1)`, and records both normalized ink-mask hashes and absolute
ink positions, with quantization enabled and disabled:

```bash
test/e2e/.venv/bin/python test/e2e/scripts/probe_native_font_raster.py \
  --phase-sweep --family Arial --family 'Avenir Next LT Pro' \
  --phase-size 32 --phase-size 33.3333 --phase-size 33.334 --phase-size 40 \
  --phase-steps 16 \
  --font-profile test/e2e/testdata/font-profiles/teach-music/fonts-v7.json \
  --output docs/agent-tmp/native-font-phases.json
```

`--family` and `--phase-size` are repeatable; omitting them uses all configured
faces and the default size set. `--phase-steps` accepts 4, 8, 16, 32 or 64 samples.
Reports retain the tool, profile and physical-font hashes and reject changed
inputs or an existing output file. This macOS diagnostic measures the local
CoreText runtime, independently of browser rendering or presentation acceptance.

In the measured runtime, all 14 selected regular/bold/italic faces across Arial,
Avenir Next LT Pro, Segoe UI and Trebuchet MS produced two normalized H masks at
32, 33 and 33.3333px, but one at 33.334, 34 and 36px with quantization enabled.
Fractional sizes can still change absolute ink position while retaining a single
normalized mask. These sampled observations are not a portable font-size rule.

A subsequent per-glyph integer-X prototype improved SSIM in all 144 earlier
wrapped controls but regressed 29 of 40 native font-advance controls and seven
original slides. Preserving only shaping-run origins also regressed original
slides. Both implementations were removed; the accepted renderer and its 20/59
result remain unchanged. Future raster changes must validate size-dependent
phases, shaping advances, alignment, baseline placement and container behavior
against both native matrices and every original slide.

### Separate logical font size from native glyph raster size

The native raster probe accepts `--raster-size authored|nearest|floor|ceil` in
PNG crop mode. The default preserves the authored CSS pixel size. Other modes
change only the diagnostic glyph paint size: native reference pixels, PDF
origins, crop coordinates and logical layout remain unchanged. The report records
the selected mode and, for integer modes, each glyph's logical and raster sizes.
Values within 0.0001px of an integer are snapped before floor/ceil to avoid
promoting float32 PDF noise to a full pixel. Phase sweeps use `--phase-size`
instead and reject a conflicting integer raster mode.

```bash
test/e2e/.venv/bin/python test/e2e/scripts/probe_native_font_raster.py \
  docs/agent-tmp/teach-music/font-advance-control \
  --font-profile test/e2e/testdata/font-profiles/teach-music/fonts-v7.json \
  --glyph H --raster-size nearest \
  --output docs/agent-tmp/native-nearest-raster-H.json
```

In the measured native font-advance matrix, PowerPoint's 20pt Arial H is painted
at 27px while its logical advance remains based on 26⅔px. Nearest integer sizes
also cover the 19pt/25⅓px autofit controls, where using ceil gives the wrong ink
size. Across H/m/i/r in 40 cases, nearest-size CoreText paint exactly reproduces
88/160 complete native crops, compared with 24/160 at authored sizes. After
separately trimming each ink mask for diagnosis, 144/160 masks are byte-identical;
the remaining 16 use synthetic bold on Avenir Next LT Pro Light. Trimming is a
diagnostic separation of glyph shape and placement, never slide realignment or
an acceptance score. Native placement still differs by up to two pixels.

An experimental browser painter combining size-dependent horizontal phases and
nearest raster sizes improves foreground IoU in all 144 font-origin controls,
but still regresses SSIM in five, 24/40 font-advance controls and sampled original
slides. It is not accepted. Preserve logical shaping/advances and paragraph flow
when investigating integer glyph sizes; changing CSS font size alone would alter
wrapping and alignment. Baseline placement and synthetic styles remain separate
requirements. The accepted renderer still has 20/59 original slides at SSIM ≥0.99.

Isolating nearest glyph size while retaining browser X origins also regresses
20/40 font-advance controls and four of the 11 sampled original slides. Repainting
unchanged integer sizes introduces small differences of its own. This second
probe is likewise unaccepted; exact isolated masks do not establish a correct
text paint path or paragraph baseline contract.

### Native body baseline interaction controls

`generate_body_baseline_controls.py OUTPUT_DIRECTORY` creates observation-only
Arial controls for default/100/107% spacing, no autofit/empty normAutofit/scaled
normAutofit/reduced line spacing, separate paragraphs/soft breaks/physical wraps,
regular/bold text and omitted/enabled `spcFirstLastPara`. Every case has four
physical lines of repeated H glyphs. Default point sizes 20/24/32/55 produce
576 cases on 288 slides. Repeat `--points`, `--fit`, `--spacing` or `--pattern`
to select an interaction set without modifying the generator.

```bash
test/e2e/.venv/bin/python test/e2e/scripts/generate_body_baseline_controls.py \
  docs/agent-tmp/teach-music/body-baseline-controls --points 24 --points 55
```

This selection produces 288 cases on 144 slides, including the font sizes and
reduction used by the difficult source pages. The generator refuses to overwrite
source/metadata and preserves DrawingML fill/effect/font order and exclusive
autofit choices. Compare unzipped package parts and case metadata for
reproducibility. Authored widths use the previously observed whole-point autofit
size to force wrapping; the predicted size is recorded as a prediction and does
not replace native output. Export directly through installed PowerPoint to
1280×720 PNGs and a diagnostic PDF, retaining source, export, tool, font and browser
hashes. Keep these binaries ignored.

The native export has four physical lines in all 288 cases. With zero paragraph
margins, all 144 omitted/enabled edge-spacing pairs have identical ink and
background pixels after cropping their authored case coordinates. This is not a
general equivalence of the edge-spacing flag: it controls first/last paragraph
spacing when nonzero paragraph margins are present, as described in
[the Open XML property documentation](https://learn.microsoft.com/dotnet/api/documentformat.openxml.drawing.bodyproperties.useparagraphspacing).

The new native font-advance measurements distinguish `hhea` ascent/descent from
Windows clipping metrics and honor `USE_TYPO_METRICS` when selected by the font.
Combining that ratio, nearest glyph raster size and a rounded cumulative line
offset exactly reproduces 144/160 full glyph crops, with the remaining 16 using
synthetic bold. Using Windows clipping metrics for every face reproduces only
126/160. Keep Aptos in this inverse matrix so a Windows-only model cannot pass.

In the larger Arial body matrix, the font-ratio model predicts 1128/1152 native
baselines exactly (264/288 complete cases). The 24 remaining fourth-line
differences are one pixel in reduced default/100% cases near a rounding boundary;
do not tune an empirical offset to erase them. Separately, the earlier 144
fractional-origin controls establish two rounding stages for their first baseline:
round the relative line offset, then add the frame origin and round to raster
pixels. This matches 144/144 first baselines; rounding the combined coordinate
once matches only 90/144. These are measured runtime contracts, not all-font or
all-paragraph parity claims.

A browser font-ratio prototype improves SSIM in 156/288 body controls and leaves
132 unchanged, but regresses original slides 31, 40 and 53. A combined glyph-paint
prototype also exposes two cross-layer requirements: clip to the native text
frame while preserving shape stacking, and place paint outside the text
container's autofit measurements. Paragraph-only clipping rejects valid
overhanging ink. Preserve real font coverage for typographic punctuation and
keep missing-glyph, decoration, ligature, synthetic-style and terminal-paragraph
font behavior in the next interaction matrix. Switching the paint from the
derived advance face to its original physical face leaves all 10 font-advance
page PNGs and 11 sampled source PNGs unchanged. None of these prototypes is accepted; the original deck
remains at 20/59 slides with SSIM ≥0.99.

### Source-preserving terminal-style controls

`generate_terminal_style_controls.py OUTPUT_DIRECTORY --source SOURCE --slide N
--shape-id ID` clones one source slide into a local observation-only presentation.
It varies the selected ordinary text shape's top/center/bottom anchor and one
paragraph's terminal font size (`keep`, `clear`, 32, 36 and 40pt by default), making
15 slides. `clear` removes only the terminal `sz` attribute. Repeat `--anchor` or
`--end-size` to narrow the matrix; `--paragraph` selects a zero-based paragraph.
Source and reference files are preserved, and existing outputs are rejected.

```bash
test/e2e/.venv/bin/python test/e2e/scripts/generate_terminal_style_controls.py \
  docs/agent-tmp/teach-music/terminal-style-controls \
  --source test/e2e/testdata/cases/teach-music-2026-projector/source.pptx \
  --slide 56 --shape-id 4
```

Clones retain the original drawing, theme, layout, master and media parts. Their
slide-number fields follow diagnostic slide order; copied notes/comments are
detached and source custom-show/section annotations are removed. Compare
unzipped parts and metadata for reproducibility. Export the diagnostic source
directly through installed PowerPoint to PNG and PDF, retaining the same
provenance as the other native matrices. These pages do not count toward the
original presentation's acceptance target.

In the measured slide 56 matrix, all five terminal-size variants render the same
body pixels within each anchor. First baselines are 140px for top, 146px for
center and 152px for bottom. The bottom/keep body is pixel-identical to the
original native slide. This paragraph has visible final text and no trailing
break; its smaller terminal font size does not explain the experimental
painter's one-pixel vertical error. Preserve trailing-break cases as a separate
interaction rather than applying an end-font descent correction here.

Further independent repeated-row measurements separate native advances from
raster size. Rounding each original glyph advance to eighth-point cells, while
retaining logical size for advances and nearest-pixel size for paint, reproduces
144/160 complete 12-glyph native rows across H/m/i/r in the 40 font-advance
controls. The remaining 16 use synthetic bold. This is an absolute-coordinate
pixel comparison, without alignment or ink-mask trimming. Current browser glyph
origins also expose hundredth-pixel effective font-size truncation and fixed-point
advance accumulation; do not treat encoded font-unit widths as exact positions.

An experimental painter with corrected advances improves SSIM in 37/40 native
controls. Using the existing native-bold transform improves 38/40, but two
synthetic-bold controls and original slide 56 still regress in the sampled
source comparison. These probes remain unaccepted. The accepted renderer and
original references remain unchanged at 20/59 source pages with SSIM ≥0.99.

For a text-frame extent counterexample, repeat `--height-px` to cross the
terminal-style matrix with authored shape heights. Heights are stored at EMU
precision and recorded as `heightPx`; an explicit shape extent is required.
Omitting the option retains the original shape geometry and metadata format.

```bash
test/e2e/.venv/bin/python test/e2e/scripts/generate_terminal_style_controls.py \
  docs/agent-tmp/teach-music/frame-height-controls \
  --source test/e2e/testdata/cases/teach-music-2026-projector/source.pptx \
  --slide 56 --shape-id 4 --end-size keep \
  --height-px 615.25 --height-px 615.75 \
  --height-px 616.25 --height-px 616.49 --height-px 616.51 --height-px 616.75 \
  --height-px 617.25 --height-px 617.75
```

All 24 exported controls match the experimental painter's first-baseline model,
while the original 616.599px frame remains a counterexample near a rounding
boundary. In particular, rounding the entire frame height to integer pixels does
not explain these observations. Neither a frame-height rounding patch nor a
typographic-descender substitution is established by this matrix.

### Native vertical raster phases

The CoreText phase sweep also accepts `--phase-axis y`; the default stays `x`.
The other coordinate remains fixed. The report's protocol and per-phase
coordinate identify the selected axis, with all existing provenance and output
protection retained. The axis option requires phase-sweep mode.

```bash
test/e2e/.venv/bin/python test/e2e/scripts/probe_native_font_raster.py \
  --phase-sweep --phase-axis y --family Arial --family 'Avenir Next LT Pro' \
  --phase-size 48 --phase-steps 16 \
  --font-profile test/e2e/testdata/font-profiles/teach-music/fonts-v7.json \
  --output docs/agent-tmp/native-vertical-phases.json
```

At integer 48px in the measured runtime, the 14 regular/bold/italic faces across
Arial, Avenir Next LT Pro, Segoe UI and Trebuchet MS retain one normalized H mask
with quantization enabled. Positive fractional Y shifts move the ink down one
pixel relative to zero phase. This is CoreText paint behavior, separate from
PowerPoint's paragraph-layout rounding. Reapplying it to already quantized
paragraph origins would not establish the missing alignment contract. The
default X sweep retains byte-identical per-face measurement rows under the same
inputs; only tool hashes and report timestamps change.

### Integrated native body glyph paint

Eligible top-anchored horizontal Latin body cells now separate original font-unit
advances, logical paragraph baselines and nearest-pixel glyph paint. Static
configured TrueType faces supply physical `hhea`/`USE_TYPO_METRICS` bounds; partial
or complete CSS metric overrides, variable fonts and unknown/synthetic styles
retain their existing paint. Bounded Canvas measurements recover integer font
units without committing font binaries or adding a font-program interpreter.
The font-advance control set improves in 36 cases and remains unchanged in four
against a freshly captured accepted-renderer baseline, with no SSIM declines.

Text stays in its original DOM nodes. A run is painted atomically only when every
visible text node is supported; nested fallback faces and invisible shaping
controls retain DOM paint. Leading empty runs keep their native empty-line
behavior. The glyph layer follows the text frame's clipping policy and lives
outside its autofit measurements. The helper loads lazily, uses per-render
measurement caches, and honors slide cancellation and configured-font disposal.
Native-size fidelity is distinct from layout/scale stability at other zooms.

Run the focused source/built integration matrix after building:

```bash
pnpm build
PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test \
  --config test/browser/playwright.config.ts \
  test/browser/native-body-glyph-paint.spec.ts \
  test/browser/default-anchor-baselines.spec.ts --workers=1
pnpm exec vitest run --maxWorkers=2
```

The focused browser matrix has 33 passing checks covering scale, nested and
adjacent runs, wrapping, soft breaks, separate paragraphs, shrinking, groups,
clipping, metric/paint/shaping opt-outs, detached readiness and cancellation.
All 4,422 unit tests pass. The broader body/autofit/percentage/anchor/metric browser
matrix has 368 passes and three existing `configured-font-metrics.spec.ts`
failures. All three reproduce with the same assertions on a clean `ba07313`
archive: the reduced metric line-box ratio, the old `1.547` spacing expectation
and the table paragraph-family expectation. Keep them visible rather than
attributing them to this change. Build, typecheck, lint, package verification,
publint and the unchanged bundle-size limits pass.

Against all 59 original 1280×720 PowerPoint PNGs with the unchanged v7 font
profile, 28 slides improve and 31 remain unchanged. Mean RGB SSIM rises from
0.97968967 to 0.98575491; pages at or above 0.99 rise from 20 to 29. Newly passing
pages are 3, 16, 20, 24, 29, 35, 43, 47 and 50. The minimum is 0.95495433 and
none is pixel-perfect; the all-page 0.99 goal remains incomplete. Source slides
31 and 43 were also inspected directly against native output; residual text
placement differences remain on 31.

Local evidence is under `docs/agent-tmp/teach-music/native-body-static-final-all/`.
The final safeguard capture has byte-identical PNGs to the preceding full
measurement, so its metrics are reused only after verifying every original and
rendered PNG hash. The live comparison API separately reports 29 pages at 0.99,
zero evaluation/oracle errors and prepared cached artifacts for all 59 pages.
Original PPTX/PDF/PNG references, licensed fonts and reviewer notes are preserved.

### Small EMF+ transform precision

The decoder is pinned to `emf-converter` 5.1.3. Earlier SVG serialization rounded
all matrix components to three decimal places, collapsing the small linear
coefficients used by slide 52's two authored dynamics wedges to zero. The
upstream release retains significant digits for linear coefficients. Existing
font-cell, viewport and clipping normalization remains in the renderer.

`test/fixtures/emfTinyTransform.ts` builds an owned, font-free EMF+ polyline in
different coordinate units. An 800000-unit line at scale 0.0001 must remain 80
device pixels long. Unit assertions cover scale, reflection and rotation through
ESM and CommonJS decoder entry points. Three assertions fail on the old decoder;
the ordinary-scale controls already pass. Browser comparisons use an equivalent
unit-scale image and exercise source/standalone builds, cropping, grouping and
lazy media. The pixel checks use the native capture's software-rendering setting
and wait for image paint; failures retain both images and differing pixel values.

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm build
corepack pnpm exec vitest run test/unit/utils/vectorEmfPrecision.test.ts
PLAYWRIGHT_CHANNEL=chrome corepack pnpm exec playwright test \
  --config test/browser/playwright.config.ts \
  test/browser/emf-transform-precision.spec.ts test/browser/vector-emf.spec.ts \
  test/browser/emf-current-position.spec.ts test/browser/emf-natural-text.spec.ts \
  test/browser/emf-rect-clips.spec.ts test/browser/emf-picture-crop.spec.ts \
  test/browser/emf-fraction-digits.spec.ts --workers=1
```

Use the repository's pinned pnpm for dependency changes. Preserve unrelated
locked versions and platform metadata; the decoder update changes only its
specifier, resolution and snapshot. Its license and bundled notices are
byte-identical to the previous copies; the current source-version attribution is
updated. The EMF browser matrix has 202 passing checks. Build, typecheck, lint,
package verification, publint and the unchanged bundle-size limits pass.

The installed decoder restores both wedges in the original native comparison.
Slide 52 improves from 0.95861028 to 0.95962036 RGB SSIM; all other 58 captured
pages are byte-identical. The deck remains at 29/59 pages at or above 0.99, with
mean 0.98577203. Local evidence, dependency hashes and the two nonzero wedge
determinants are in `docs/agent-tmp/teach-music/emf-precision-refreshed-all/`.
Unchanged original/rendered PNG pairs reuse verified metrics by content hash;
only slide 52 needs a new metric calculation.

After a decoder upgrade, a long-running Vite process can still serve its old
optimized dependency. Verify the actual output before accepting a new capture;
the installed package version alone is insufficient. Refresh that Vite process
with `--force` when necessary. This round quarantines only the evaluation
manifest proven to contain the old zero-transform output and retains all cached
comparison pairs. The refreshed live result contains both wedges, with zero
evaluation/oracle errors and cached artifacts for all 59 pages. Original
presentation, native references and font inputs remain unchanged. New reviewer
updates are retained and remain separate from automated quality verdicts.

### Single-line native glyph origins

Eligible default `noAutofit` single lines now use the native glyph painter after
their existing connected-baseline alignment. A single-line registration replaces
an earlier body registration for the same run: painting both darkens antialiased
edges. The original DOM text, baseline, paragraph flow and frame clipping remain
available. Decorated, outlined, shadowed, rotated, grouped, unsupported or
synthetic text retains its existing paint; highlights retain their DOM background.

ShapeRenderer supplies the authored content frame at EMU-derived precision.
For a plain one-run line, native advance width and paragraph alignment determine
the glyph origin before raster quantization. Using only `getBoundingClientRect`
loses fractions at CSS's 1/64px boundaries; slide 52 crosses a glyph-pixel boundary
with approximately 0.01px of origin error. Host translations/resizing and
paragraph indentation retain their connected DOM origin. Kerning remains
unchanged; globally quantizing pair adjustments regresses independent body cases.

```bash
test/e2e/.venv/bin/python test/e2e/scripts/generate_singleline_raster_controls.py \
  docs/agent-tmp/singleline-raster-controls
corepack pnpm build
corepack pnpm exec vitest run --maxWorkers=1
PLAYWRIGHT_CHANNEL=chrome corepack pnpm exec playwright test \
  --config test/browser/playwright.config.ts \
  test/browser/native-single-line-glyph-paint.spec.ts \
  test/browser/native-body-glyph-paint.spec.ts \
  test/browser/default-anchor-baselines.spec.ts \
  test/browser/preset-text-rectangles.spec.ts \
  test/browser/font-advances.spec.ts test/browser/authored-underlines.spec.ts \
  --workers=1
```

The generator preserves existing outputs and produces 144 owned, font-free
controls on 12 slides: Arial/Avenir, regular/bold, 20/36pt, three vertical anchors,
three horizontal alignments and kerning on/off. Both horizontal phases recur,
but phase and kerning are coupled between columns; isolate kerning using the
separate font-origin matrix. Export directly from installed PowerPoint at
1280×720 before evaluating. Generated coverage remains observation-only.

Across 480 native controls, 258 improve, 220 remain unchanged and two decline by
0.00042948 SSIM. Both residuals are right-aligned Avenir bold 20pt without
kerning, at center/bottom anchors, and remain above 0.99. The 144 multiline
font-origin controls retain byte-identical screenshots on all 36 pages; the
ordinary/compact anchor matrices have no declines. These observations establish
bounded behavior rather than full font-raster parity.

All 4,438 unit tests and 155 source/built browser checks pass. The browser matrix
checks one paint per run, exact fractional frame origins, all anchors and
alignments, zoom, adjacent runs, clipping, highlights, host translations/resizing,
font/paint/layout opt-outs, detached readiness and disposal. Build, typecheck,
lint, package verification and publint pass. The browser entry remains within its
unchanged 500kB budget at 496.55kB gzip.

The normal renderer capture, with no module overrides, improves 48 original
Teach-Music pages and leaves 11 unchanged. Pages 1, 14 and 22 newly reach 0.99;
32/59 pages now meet that threshold, mean RGB SSIM is 0.98766214, and pages 47/50
score 0.99270836/0.99299075. Slide 52 improves to 0.96026663 and retains both
authored wedges. The minimum remains 0.95495433; none is pixel-perfect and the
full-deck target remains incomplete. Evidence is under
`docs/agent-tmp/teach-music/singleline-integrated-final-all/`, with native-control
summaries in `singleline-production-native-summary.json`. Original PPTX/PDF/PNG
references, font inputs and reviewer notes remain unchanged. The live API also
has prepared artifacts for all 59 pages, 32 at 0.99 and zero evaluation/oracle errors.

### Physical descent in multiline anchor blocks

Center/bottom anchored percentage-line cells now resolve their logical block
height from authored frame coordinates, paragraph spacing and unrounded native
line heights. Last-edge trimming uses the font's descent share of its default
1.2em Office line unit, rather than Canvas's integer em-box descent. Quantize the
cumulative baseline offsets after positioning the block; rounding the frame or
the entire block height is a different operation and fails native controls.

For example, Avenir at 36pt has a default line descent of
`57.6 * 512 / (1972 + 512) = 11.8724637681px`. Seven 150% cells in the original
fractional bottom frame produce a block of 595.0724637681px. The resulting native
baselines are `[152, 238, 325, 411, 497, 584, 670]`. This explains the original
slide 56 counterexample while retaining all 24 independently varied frame-height
and 15 terminal-style observations.

The lazy painter caches each frame's resolved grid. Every paragraph must have
an inspected cell and supported paint before the shared anchor is used. Missing
coverage, synthetic styles, leading/trailing empty paragraphs, decorated runs,
mixed sizes within a paragraph, metric overrides and changed host geometry
retain their DOM paint. Separate paragraphs may use different sizes. Plain lines
with one shaping run also use authored horizontal geometry; wrapped trailing
spaces retain their text/advance but are excluded from visual centering.

```bash
corepack pnpm build
corepack pnpm exec vitest run --maxWorkers=1
PLAYWRIGHT_CHANNEL=chrome corepack pnpm exec playwright test \
  --config test/browser/playwright.config.ts \
  test/browser/native-anchored-glyph-paint.spec.ts \
  test/browser/native-single-line-glyph-paint.spec.ts \
  test/browser/native-body-glyph-paint.spec.ts \
  test/browser/default-anchor-baselines.spec.ts \
  test/browser/preset-text-rectangles.spec.ts \
  test/browser/font-advances.spec.ts test/browser/authored-underlines.spec.ts \
  --workers=1
```

All 4,460 unit tests and 161 source/built browser checks pass. The new browser
matrix covers 96 combinations of point size, zoom, anchor, wrap/soft-break/
paragraph flow and clipping, plus whole-frame fallbacks, varied paragraph sizes,
detached readiness and cancellation. Build, typecheck, lint, package verification
and publint pass; the browser entry remains at 496.89kB within its 500kB budget.

Production Canvas-call measurements match all 183 independently observed native
first baselines: 144 wrapped/soft-break/paragraph cases, 24 height variations and
15 terminal-style cases. This verifies anchor placement rather than full glyph
fidelity. Whole-glyph RGB SSIM improves in 89 of the 144 wrapped controls, stays
unchanged in 48, and declines in seven Trebuchet regular cases (maximum 0.01015).
Those glyph/advance residuals remain open; matching baselines alone must not be
reported as pixel-perfect text. Local evidence includes
`docs/agent-tmp/teach-music/anchored-production-baselines.json` and the wrapped
control directory's `anchored-production-metrics.json`.

The normal, unmodified renderer capture improves original pages 5, 24, 56 and 57;
all other 55 screenshots are byte-identical to the preceding accepted capture.
Mean RGB SSIM rises to 0.98798188, with slide 56 at 0.95779913 and slide 57 at
0.96624085. The count remains 32/59 at 0.99, none is pixel-perfect and the full
goal remains incomplete. The table images on the critical slides remain a large
source of residual differences. Full-page evidence is in
`docs/agent-tmp/teach-music/anchored-integrated-final-all/`. The live API has
prepared artifacts for all 59 pages with zero evaluation/oracle errors. Original
PPTX/PDF/PNG references, font inputs and reviewer notes remain unchanged.

### Percentage-spaced automatic numbering

Automatic number markers share the existing 1.2em percentage line cell with
ordinary spacious bullets for unscaled `spAutoFit`/`noAutofit`, explicit
percentage spacing above 100% through 300%, and `wrap="square"`. Number markers
retain their resolved weight/slant and may use theme fonts. Circle bullets keep
their existing regular marker face. Point spacing, 100% spacing, metric overrides,
vertical/table text, shrinking autofit, and incompatible mixed font bounds retain
their existing paths.

`test/e2e/scripts/generate_spaced_number_controls.py` creates 64 independent
observations on 16 slides: Arial and Avenir Light, regular/bold, 150%/200%, alphabetic
and numeric markers, themed and explicit marker fonts, wrapping, hyperlinks, and
both unscaled autofit choices. Export their PNGs directly with PowerPoint before
comparing. This matrix establishes a bounded line-cell improvement; it does not
establish complete glyph or hyperlink parity.

Keep `TextRenderer.spacedBullets.test.ts`, the default numbered-list tests, and
`spaced-numbered-lists.spec.ts` together when changing this path. The browser
matrix covers source and built packages, translated parent groups, viewer zoom,
wrapping, clipping, links and opt-outs. Existing bullet and mixed-style browser
checks must continue to pass.
