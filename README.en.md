# Grid Geometry OJ

Can a solver construct a point with a straightedge and a grid, then shorten its construction while preserving correctness? Grid Geometry OJ lets students draw on a board and lets programs submit the same operations as JSON. A C++ engine replays the operations and checks the requested geometric conditions.

[Chinese documentation](README.md) · [Three-step example](examples/short-construction.json) · [Offline evaluator](scripts/evaluate.mjs) · [Verification rules](server/judge.mjs)

## One problem, three submissions

In the [2018 problem](server/grid-minimum-rotation-problem.mjs), a point moves along segment $BC$. Rotate it about $A$ through $\angle BAC$ counterclockwise. Construct the rotated point closest to $C$.

| Submission | Steps | Initial diagram | Full check |
| --- | ---: | --- | --- |
| Bundled construction | 7 | AC | AC |
| Two lines through pairs of lattice points, then their intersection | 3 | AC | AC |
| A free point placed at the target coordinates | 1 | AC | WA · `coordinate_dependency` |

The shorter construction uses the line through $(1,3)$ and $(4,7)$ and the line through $(2,8)$ and $(6,5)$. They meet at $(94/25,167/25)$. To verify the geometry, the rotated segment has endpoints $(6,7)$ and $(2/5,31/5)$. The intersection lies $2/5$ of the way along that segment. The vector from $C=(4,5)$ to the intersection is perpendicular to the segment, so the intersection is the unique closest point.

The one-step submission chooses the same coordinates inside a grid cell. The judge perturbs the free parameters and replays the operations that determine the answer. The point moves off target. This example illustrates why a check on the initial diagram alone can overstate success.

## Reproduce the checks

Use Node.js 24+, a C++20 compiler, GMP and MPFR development libraries. On Debian or Ubuntu the relevant packages are `g++`, `libgmp-dev` and `libmpfr-dev`. Run from the repository root with the default local engine settings.

```sh
node scripts/build.mjs
node scripts/evaluate.mjs --check
node scripts/evaluate.mjs --score examples/short-construction.json
```

The evaluator runs locally without a web server, database or API key. The self-check replays the [five archived tasks](server/grid-archive-problems.mjs) and [four published tasks](examples/published-problems.json), then tests the two alternative submissions above. Any failed assertion exits with an error.

| Task year | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Reference steps | 7 | 10 | 9 | 15 | 11 | 29 | 8 | 9 | 7 |

All nine bundled references passed in a local run with Node.js 24, GCC 14 and the MPFR 4.2.2 runtime. These are regression checks. The three-step example was derived with access to the reference materials. A model evaluation would require separate runs.

## Evaluate a solver

1. Run `node scripts/evaluate.mjs --tasks` to print the task array. Give the solver the task fields and operation format only. Keep the repository and the worked example outside its context. The statements are in Chinese. The grid origin, when present, is subtracted from authored coordinates to obtain grid coordinates.
2. Save a UTF-8 JSON array in `candidates.json`. Each row contains the task `id`, an `ir` object with `version` 1 and ordered `ops`, and an `answers` map from each requested role to an object ID. See the [example file](examples/short-construction.json).
3. Run `node scripts/evaluate.mjs --score candidates.json`. The report lists accepted, submitted and total counts, missing IDs and individual verdicts. Each run accepts at most one entry per task. Unknown or repeated IDs stop the run. Malformed constructions with a valid ID receive `INPUT_ERROR`.

Steps are numbered `s1`, `s2`, … in order. Use object IDs supplied in the task or a previous step. On enabled grids, `gp:x:y` denotes a lattice point. For intersections, `gx:x` and `gy:y` denote vertical and horizontal grid segments.

| Operation | Arguments | Additional fields |
| --- | --- | --- |
| `line` | Two points | — |
| `intersect` | Two permitted objects | `branch` 0 or 1. Use 0 for two lines. |
| `pointInCell` | Cell `gc:x:y` | Decimal strings `u` and `v` in [0,1] |
| `pointOnLine` | Linear object | Decimal string `t` in the object's parameter range |
| `pointOnCircle` | Circle | Half-angle parameter `t` as a decimal string in [−1,1] and numeric `side` of 1 or −1 |

For line–circle intersections, branch 0 comes first along the oriented line. For two circles, branch 0 lies to the left of the directed line between their centers. Tangency uses branch 0. See the [schema](server/schema.mjs) and [engine](engine/main.cpp) for details.

## Interpreting a run

Report first-attempt solves over the full set, then solves within a fixed retry budget. Count missing tasks as unsolved. Compare step counts on tasks solved in both runs. Keep `UNCERTAIN` and `RESOURCE_LIMIT` separate from geometric errors. Save the task version, model, prompts, attempts and verdicts for replay.

The engine uses rational arithmetic and MPFR intervals. Four tasks include additional diagram variants. Free-point perturbations apply when a relevant operation uses a free parameter and the task enables this check. Passing these finite checks establishes acceptance under the configured tolerances. General geometric claims still need a proof. The public tasks are useful for debugging. Use fresh held-out tasks for claims about generalization.
