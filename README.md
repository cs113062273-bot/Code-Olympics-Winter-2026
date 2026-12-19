# RosterDelta

**Code Olympics Winter Championship 2026 · Precision**

When a worker calls out, RosterDelta repairs the published schedule, prices every "what if this person covers?" and "what if they can't come?" exactly, and attaches a certificate to every answer that a separate verifier checks without the solver.

**[Open the interactive workbench](https://cs113062273-bot.github.io/rosterdelta/)** · **[Project guide, input format and CLI](rosterdelta/README.md)** · **[Benchmarks and reproduction](rosterdelta/research/RESULTS.md)** · **[GitHub Actions](https://github.com/cs113062273-bot/Code-Olympics-Winter-2026/actions/workflows/precision.yml)**

## Run the tests: one command

```sh
cd rosterdelta && npm ci && npm test
```

64 tests in about 12 seconds on Node.js 22.18 or later. [`test/edge-cases.test.ts`](rosterdelta/test/edge-cases.test.ts) is the readable catalogue of edge cases, one named test per case. The other files hold the enumeration, fuzzing, forgery and maximum-size suites summarised under [Evidence](#evidence).

## Results at a glance

2,480 replacement and refusal conditions on 104 rosters, each method run separately on the same inputs:

| Method | Optimal answers | Median batch time, 240 seats | Certificate per answer |
|---|---:|---:|---|
| **RosterDelta residual query** | **2,480 / 2,480** | **10.3 ms** | Yes, checked independently |
| Full min-cost-flow re-solve | 2,480 / 2,480 | 1,322 ms | No |
| OR-Tools CP-SAT re-solve | 2,480 / 2,480 | 29,583 ms | No |
| Greedy replacement | 1,562 / 2,480 | 3.7 ms | No |

At the size limit the gap widens. `node src/cli.ts stress 7` builds a 300 staff × 24 blocks × 500 seats roster with sparse skills, partial availability, caps, locks and absences, and answers all **28,969** replacement and refusal questions in **1.6 s** after a 0.2 s solve. It then re-solves 12 of them from scratch: all 12 agree, and each re-solve took about 140 ms, so re-solving every question would take more than **an hour**. All 12 proofs verify. The figures are from an Intel i5-13400F. The **Stress test** button in the workbench runs the same experiment on a new random roster in your browser.

## Try it

1. In **Winter Showcase**, Alex is absent. The best repair covers all 14 posts with two changes. **Repair on the flow network** draws the arcs the repair releases and adds.
2. Click **Chen Wu** to require Chen on audio. The view becomes the **certified exchange cycle** read from the proof: a dot walks the cycle, each arc carries its cost, and the badge checks that the arc costs add up to the objective change.
3. Press **Tamper with proof** to forge the proof in one of three ways (wrong person, understated cost, unbalanced flow) and watch the verifier reject each one. **View proof** downloads the certificate for `node src/cli.ts verify`.
4. **Two-block production crew** shows a shift cap moving work between a morning and an evening block. **Backup risk** lists who is hardest to replace, and **Joint scenario** checks several absences together.
5. Press **Stress test**, then **Open this roster** to work with the 500-seat roster it generated.

## What is new, and what is not

The mathematics is classical: a min-cost flow with lexicographic weights, reduced costs, and residual cycles and cuts (Ahuja, Magnanti and Orlin, *Network Flows: Theory, Algorithms, and Applications*, 1993). RosterDelta's contribution is turning that mathematics into a schedule-repair tool with three properties:

1. **One solve answers every what-if.** After the base repair, each "require this person" or "this person cannot work" question costs one shortest-path tree, shared across the questions for the same seat.
2. **Every answer is checkable, including "impossible".** An optimal answer carries nonnegative reduced costs and the residual cycle that produces it. An infeasible answer carries a cut. `src/verify.ts` checks these without the solver, and `src/check-roster.ts` re-derives the objective and every roster rule from the human-readable plan.
3. **The explanation comes from the certificate.** The exchange cycle on screen, the handoff steps and the shift-cap moves are drawn from the same residual cycle the verifier checks, so the explanation cannot disagree with the answer.

## Main decisions

- **Min-cost flow, not a general solver.** Fixed blocks, one skill per seat and per-person caps fit a network exactly. That gives integral optima, dual potentials for certificates and residual reuse for what-ifs. CP-SAT is kept as an independent reference in `research/`.
- **One integer objective.** Critical vacancies, then standard vacancies, then changed seats, combined with radix weights `B²`, `B` and `1`, where `B` is the seat count plus one. No number of changes can outweigh one more vacancy.
- **Strict input.** Unknown fields, duplicate IDs, overlapping blocks, non-UTC times and oversize files are rejected with the field named, because a silently ignored typo such as `"lock"` would change the answer.
- **The verifier shares no search code with the solver.** It rebuilds the network from the input and checks inequalities, so a solver bug produces a rejected proof rather than a wrong certified answer.
- **The browser computes in a worker.** A request can be cancelled and stops after 20 seconds, and the last confirmed roster is kept.

## Edge cases

The brief asks for empty, malformed, huge and ambiguous inputs. Each row names the test that holds the behaviour; rows marked *edge* are in `test/edge-cases.test.ts`.

| Input | Behaviour | Test |
|---|---|---|
| Empty file, whitespace only, empty stdin | `error: <file> is empty.`, exit 1 | *edge* · empty input |
| `{}` or a missing list | Names the first missing field, such as `Blocks is missing.` | *edge* · empty input |
| No blocks, staff or seats | Valid, nothing to change | *edge* · empty input |
| No one qualified, or everyone absent | Seat stays unfilled and counted; the result is still proved optimal | *edge* · empty input |
| Broken JSON, UTF-16, a missing file or a folder | Message with the file name and the parser position, exit 1 | *edge* · malformed input |
| UTF-8 byte order mark | Accepted | *edge* · malformed input |
| Wrong types, bad IDs, blank labels, non-UTC or impossible dates | Rejected with the field named | *edge* · malformed input; `contract.test.ts` |
| `__proto__` key | Rejected as an unknown field | *edge* · malformed input |
| 12,000 random malformations | All rejected without a crash | `adversarial.test.ts` · 12,000 malformed roster inputs |
| File over 2 MB, piped or not | Refused before parsing | *edge* · huge input |
| One entry over 300 staff, 24 blocks or 500 seats | Rejected with the limit | *edge* · huge input; `guards.test.ts` |
| 300 staff × 24 blocks × 500 seats, dense and constrained | Solved, with what-ifs equal to fresh re-solves | `adversarial.test.ts` · maximum dense model, constrained maximum roster |
| Misspelt field such as `"lock"` | Rejected, allowed fields listed | *edge* · ambiguous input |
| Duplicate IDs, overlapping blocks | Rejected; touching blocks allowed | *edge* · ambiguous input |
| Missing `published` versus `null` | Missing is an error; `null` means published empty | *edge* · ambiguous input |
| Equal-cost replacements | Both reported with the same cost | *edge* · ambiguous input; `engine.test.ts` |
| Published assignment already breaking a rule | Repaired and counted as a change | *edge* · ambiguous input |
| Absent person in a locked seat | Refused with the seat to unlock | *edge* · ambiguous input |
| Two people required in one seat; an unqualified person required | Verified "impossible" with the reason | *edge* · ambiguous input |
| Forged proofs: changed person, cost, label, cut, cycle or roster | Rejected with the failing check | *edge* · forged proofs; `adversarial.test.ts` · 1,200 correlated proof mutations; `guards.test.ts` |

**Not handled.** Rest time between blocks, multi-day labour rules, travel, pay, preferences and fairness, seats that need more than one skill, partial-block shifts and local time zones (times must be UTC) are outside the model. Inputs past 300 staff, 24 blocks or 500 seats are refused.

## Evidence

| Check | Result |
|---|---|
| Exhaustive enumeration | 31,744 queries on 1,024 seeded rosters with random locks and joint scenarios, all equal |
| Independent CP-SAT model | 2,480 conditions in the comparison above and 288 objectives in a separate check, all equal |
| Hostile input | 12,000 malformed rosters rejected; 1,200 tampered proofs and targeted forgeries of cuts, labels and cycles rejected |
| Mutation testing (Stryker) | 818 of 818 scored mutants detected (778 killed, 40 timed out), run in CI with the report uploaded; 35 equivalent mutants are excluded with a reason in the source |
| Coverage | 100% of lines, branches and functions in the solver, network, verifier, domain and roster checker |
| Maximum size, 300 staff × 24 blocks × 500 seats | Dense: every person eligible everywhere, 158,500 residual edges. Constrained: sparse skills, partial availability, locks, caps and absences, with 40 residual answers equal to fresh re-solves. The offline browser loads, cancels and reloads the dense roster within the 20-second worker limit |
| Continuous integration | Ubuntu, macOS and Windows; offline Chromium with axe-core; and a full Stryker run |

## Build and run

```sh
cd rosterdelta
npm ci
npm test               # the one-command suite
npm run build          # dist/RosterDelta.html and the compiled CLI in dist/cli
node src/cli.ts stress # every what-if on a maximum-size roster
```

The source suite runs on Node.js 22.18 and later. The compiled CLI in `dist/cli` also runs on Node.js 20. The standalone `dist/RosterDelta.html` runs in a Chromium browser without a local server. A packaged copy of the source and build is in [`.github/release/`](.github/release/).

## AI use

OpenAI Codex and Anthropic Claude Code assisted with competition research, product design, implementation, tests, benchmark tooling and documentation. The solver and verifier are deterministic TypeScript with no model or remote service at run time.
