# RosterDelta

**Code Olympics Winter Championship 2026 · Precision**

When a worker calls out, RosterDelta repairs the published schedule, compares replacement and refusal scenarios, and attaches a certificate to every answer that a separate verifier can check without the solver.

**[Open the interactive workbench](https://cs113062273-bot.github.io/rosterdelta/)** · **[Project guide and verifier](rosterdelta/README.md)** · **[Validation and comparative benchmarks](rosterdelta/research/RESULTS.md)** · **[GitHub Actions](https://github.com/cs113062273-bot/Code-Olympics-Winter-2026/actions/workflows/precision.yml)**

## Results at a glance

2,480 replacement and refusal conditions on 104 rosters, each method run separately on the same inputs:

| Method | Optimal answers | Median batch time, 240 seats | Certificate per answer |
|---|---:|---:|---|
| **RosterDelta residual query** | **2,480 / 2,480** | **10.3 ms** | Yes, checked independently |
| Full min-cost-flow re-solve | 2,480 / 2,480 | 1,322 ms | No |
| OR-Tools CP-SAT re-solve | 2,480 / 2,480 | 29,583 ms | No |
| Greedy replacement | 1,562 / 2,480 | 3.7 ms | No |

On the 240-seat workload the residual query is about 129 times faster than re-solving, or 19 times when the base solve is counted. Greedy replacement is faster still, but its answer was not optimal for 37% of the conditions.

## What is new, and what is not

The mathematics is classical: a min-cost flow with lexicographic weights, reduced costs, and residual cycles and cuts (Ahuja, Magnanti and Orlin, *Network Flows: Theory, Algorithms, and Applications*, 1993). RosterDelta's contribution is turning that mathematics into a schedule-repair tool with three properties:

1. **One solve answers every what-if.** After the base repair, each "require this person" or "this person cannot work" question costs one shortest-path tree, shared across the questions for the same seat.
2. **Every answer is checkable, including "impossible".** An optimal answer carries nonnegative reduced costs and the residual cycle that produces it. An infeasible answer carries a cut. `src/verify.ts` checks these without the solver, and `src/check-roster.ts` re-derives the objective and every roster rule from the human-readable plan.
3. **The explanation comes from the certificate.** Shift caps, locks, joint conditions and work moving between time blocks are explained from the same residual cycle, so the explanation cannot disagree with the answer.

## Evidence

| Check | Result |
|---|---|
| Exhaustive enumeration | 31,744 queries on 1,024 seeded rosters with random locks and joint scenarios, all equal |
| Independent CP-SAT model | 2,480 conditions in the comparison above and 288 objectives in a separate check, all equal |
| Hostile input | 12,000 malformed rosters rejected; 1,200 tampered proofs and targeted forgeries of cuts, labels and cycles rejected |
| Mutation testing (Stryker) | 769 of 769 scored mutants detected, in CI with the report uploaded; 35 equivalent mutants are excluded with a reason in the source |
| Coverage | 100% of lines, branches and functions in the solver, network, verifier, domain and roster checker |
| Maximum size, 300 staff × 24 blocks × 500 seats | Dense: every person eligible everywhere, 158,500 residual edges. Constrained: sparse skills, partial availability, locks, caps and absences, with 40 residual answers equal to fresh re-solves. Both include backup risk and a checked joint scenario. The offline browser loads, cancels and reloads the dense roster within the 20-second worker limit |
| Continuous integration | Ubuntu, macOS and Windows; offline Chromium with axe-core; full Stryker run; and a release job that confirms the ZIP, `release/RosterDelta.html` and the public demo are the same build, then runs the ZIP's tests from a clean folder |

## Try it

1. In Winter Showcase, click **Chen Wu** to compare the precise cost of requiring that assignment.
2. In **Backup risk**, review locked positions first. Use **Joint scenario** to check what happens when both Bo and Chen are unavailable in the same block.
3. The green panel shows the verifier's result for the current answer. Press **Tamper with proof** to forge the proof in one of three ways (wrong person, understated cost, unbalanced flow) and watch the verifier reject each one. Open **View proof** to check or download the certificate. **Two-block production crew** demonstrates a shift cap moving work between two blocks.

```sh
cd rosterdelta
npm ci
npm test
npm run build
npm run check:release
```

The source suite runs on Node.js 22.18 and later. The compiled CLI in `dist/cli` also runs on Node.js 20. The standalone HTML runs in a Chromium browser without a local server. `npm run check:release` prints the SHA-256 of the build, the committed release copy and the public demo, and fails if they differ.
