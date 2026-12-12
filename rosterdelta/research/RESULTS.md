# RosterDelta evaluation

The benchmarks run the production TypeScript on Windows 11, Node 24.14.0 and an Intel Core i5-13400F. The CP-SAT runs use Python 3.13.5 and OR-Tools 9.15.6755 with one search worker. Browser automation runs headless Chrome against the offline release. Timings describe this one workstation.

## Conditional decisions: residual queries compared with re-solving

This experiment asks whether reusing the residual network is faster than re-solving, and whether it gives the same answers. Each roster carries a batch of up to 24 conditions. The batch requires up to four shortlisted candidates for each vacated seat, at most 16 in total, and removes up to eight current assignees. The batches include conditions that the roster rules make infeasible. Every method receives the same 104 rosters and 2,480 conditions from one prepared file, and each method runs in its own process. For each condition, every method reports the optimal objective tuple or reports that the condition is infeasible.

| Method | What it does per condition | Matches residual objective |
|---|---|---:|
| Residual query (RosterDelta) | Shares one shortest-path tree per source on the solved residual network and emits a proof | 2,480 / 2,480 (reference) |
| Full min-cost-flow re-solve | Rebuilds the restricted network and runs successive shortest paths from zero flow | 2,480 / 2,480 |
| Independent CP-SAT re-solve | Boolean seat model with separate capacity and vacancy variables | 2,480 / 2,480 |
| Certificate verification | Checks each residual-query proof without running a search or solver | 2,480 / 2,480 |
| Greedy replacement | Keeps valid incumbents, honours the condition, fills gaps in priority order | 1,562 / 2,480 |

Each table cell gives the p50 / p95 time, in milliseconds, to answer one roster's whole batch. The base solve has already run for both min-cost-flow methods and is reported in the runtime table below.

| Workload (rosters, conditions) | Residual query | Full re-solve | CP-SAT re-solve | Verify all proofs | Greedy |
|---|---:|---:|---:|---:|---:|
| Synthetic, 100 staff, 72 seats (40, 960) | 2.2 / 3.8 | 64.5 / 76.9 | 2,707 / 3,083 | 23.3 / 31.9 | 1.4 / 2.0 |
| Synthetic, 24 staff, 72 seats (40, 944) | 0.7 / 1.6 | 18.8 / 22.7 | 885 / 12,975 | 5.8 / 6.6 | 1.6 / 2.0 |
| Synthetic, 200 staff, 240 seats (12, 288) | 10.3 / 13.5 | 1,322 / 1,705 | 29,583 / 34,800 | 148 / 160 | 3.7 / 4.0 |
| Instance 8 projection, 30 staff (12, 288) | 1.6 / 1.7 | 74.4 / 82.9 | 2,786 / 3,011 | 18.2 / 24.0 | 1.2 / 1.3 |

On the 240-seat workload, residual queries answered the median batch about 129 times faster than full re-solves. Adding the 57.9 ms median base solve still leaves about a 19-fold difference. Proof checking costs more than the residual query, because the verifier inspects every residual arc for each proof rather than sharing a tree. It remains about nine times faster than a full re-solve on the largest workload. Greedy replacement is the fastest method, but its objective differed from the optimum on 918 conditions (37%).

Of the 104 rosters, 92 are synthetic and 12 are projections of a public benchmark instance. The comparison establishes exactness and speed on these inputs. It does not measure how schedulers use the tool at a live event.

Proofs from the residual method had a median size of 25.0 kB, a p95 of 98.3 kB and a maximum of 99.1 kB. Peak working sets were 293 MiB for the residual process, which keeps each roster's base flow and up to 48 cached shortest-path trees and appends each batch's proofs to an NDJSON file for the verification pass, 351 MiB for full re-solves, 357 MiB for verification, 218 MiB for CP-SAT and 93 MiB for greedy. These figures include the Node or Python runtime.

## Coverage and runtime

| Workload | Cases | Exact, critical / standard vacancies | Direct repair, critical / standard vacancies | Changed seats, exact / direct |
|---|---:|---:|---:|---:|
| Synthetic, 100 staff and 72 seats | 40 | 0 / 0 | 0 / 0 | 200 / 200 |
| Synthetic, 24 staff and 72 seats | 40 | 0 / 899 | 47 / 940 | 414 / 255 |
| Synthetic, 200 staff and 240 seats | 12 | 0 / 0 | 0 / 0 | 60 / 60 |
| Instance 8 projection, 30 staff | 12 | 0 / 0 | 0 / 0 | 60 / 60 |

Counts are totals across each suite. Each input starts from the same published assignments for both algorithms. The direct comparator keeps valid incumbents and fills vacancies from unused eligible staff in priority order. Each seeded incident removes five assigned person×block pairs. The 24-staff roster deliberately restricts staff capacity. It shows the trade between coverage and extra moves that the objective specifies: exact repair removes all 47 critical vacancies and 41 standard ones at the price of 159 additional seat changes. It had a better coverage tuple in 39 of 40 capacity-constrained cases. Where staffing is ample, both methods make the same number of changes.

| Workload | Base solve p50 / p95 | Shortlists for all affected seats p50 / p95 | One proof and its verification p50 / p95 |
|---|---:|---:|---:|
| Synthetic, 100 staff | 3.19 / 4.65 ms | 0.64 / 1.40 ms | 1.16 / 2.01 ms |
| Synthetic, 24 staff | 0.94 / 1.42 ms | 0.22 / 0.36 ms | 0.37 / 0.61 ms |
| Synthetic, 200 staff, 240 seats | 57.9 / 70.4 ms | 3.94 / 4.48 ms | 6.73 / 11.9 ms |
| Instance 8 projection | 3.15 / 4.09 ms | 0.52 / 0.64 ms | 0.85 / 1.37 ms |

The timings exclude Node startup, file I/O and browser rendering. The base column includes parsing, graph construction and the solver. The last column includes creating and checking the proof. Quantiles use the nearest-rank method on fixed seeds. The test suite also runs the full 300 staff × 24 blocks × 500 seats limit (158,500 residual edges). On the development machine the base solve took 1.3 s, the 300-candidate shortlist 19 ms, one proof (476 kB) 107 ms, backup risk for all 21 seats of one block 311 ms, and a three-condition joint scenario with a checked joint-flow proof 1.3 s. The Ubuntu CI run, with coverage instrumentation, took 7.7 s for the base solve. A second maximum-size roster (`constrainedRoster` in `scripts/dense-roster.ts`) uses five skills, about 60% availability, shift caps of one to five, 52 valid locks and 117 absences (seed 7). Its base solve took 228 ms. Forty random requirement and refusal conditions, 16 of them infeasible, gave the same outcome and objective as fresh re-solves, and every proof passed verification. The browser check loads the dense roster in the offline workbench, cancels one load to confirm the previous roster survives, then completes the load and backup risk within the 20-second worker limit.

## Independent validation

| Check | Scale | Result |
|---|---|---|
| Exhaustive enumeration without a flow model | 1,024 seeded rosters and 31,744 base, single and joint conditions; 840 rosters carry random valid locks on 1,383 of 5,120 seats | All optimal tuples and infeasibility results agree; every feasible candidate is listed with the same cost |
| Independent CP-SAT model | 288 conditions on 24 rosters from the four benchmark suites | All agree |
| Malformed roster fuzzing | 12,000 inputs over 20 corruption families, plus exact error messages for each field rule | All rejected with an `Error` |
| Proof tampering | 1,200 correlated edits to flows, potentials, claims, paths and joint flows, plus targeted forgeries of cuts, labels and cycles | None accepted |
| Metamorphic checks | ID renaming, reordering of every list, tightened constraints and residual answers compared with fresh re-solves | Objectives invariant; tightening never improves the objective |
| Branch coverage (`npm run test:coverage`, enforced at 95%) | Solver, network, verifier, domain and roster checker | 100% of lines, branches and functions |
| Mutation testing (`npm run test:mutation`, fails below 95%, also a CI job) | 769 scored mutants of the same modules | All 769 detected, 733 by a failing test and 36 by timeout (score 100%) |
| Offline Chromium | Built HTML with mouse and keyboard, a stale-proof race, JSON/CSV/proof round trips, editor, schema, cross-block exchange, joint scenario and axe-core | Passes |
| GitHub Actions | Ubuntu and macOS on Node 22, Windows on Node 24, the compiled CLI on Node 20, a separate Chromium job, a full Stryker job that uploads its JSON report, and a release job that compares the build, `release/RosterDelta.html` and the public demo by SHA-256 and runs the submission ZIP's tests from a clean folder | Configured in `.github/workflows/precision.yml` |

Stryker reports 488 more mutants as compile errors, which TypeScript rejects. It also ignores 35 mutants that the source annotates inline, each with its reason. These change only speed (early exits, stale heap entries) or the order of equal heap keys, or they alter checks that cannot be reached because the code path always supplies a valid value. The shortest-path cache carries no exclusion: a test drives it through eviction and reuse, compares every answer with a cache-free reference, checks that a hit refreshes recency without evicting, and confirms that swapping cached trees between sources changes the answers. The mutation run uses a reduced sample of the suite so that each mutant finishes within its time limit. It takes about 8.5 minutes with ten workers on the development machine.

The enumeration oracle does not use the production parser, flow model or scalar cost. It enumerates every assignment and compares the objective tuple lexicographically. The CP-SAT model independently encodes seats as Boolean choices with per-person, per-block and lock constraints. `src/check-roster.ts` re-derives the objective and all roster rules from the human-readable plan, so the verifier does not depend only on the graph it shares with the solver.

## Instance 8 projection

Instance 8 supplies employee IDs, daily demand by shift, days off, eight-hour duration and per-type eligibility (a positive maximum). The projection uses twelve overlapping six-day windows from the public instance. It maps days to blocks, shift types to roles, and night shifts to critical positions. Positive per-type maxima become eligibility. Rest rules, rolling contractual minimums, sequence rules and original preference scores are outside the projection. Published assignments and absences are generated. The published Instance 8 optimum is for a different model. [Public benchmark and format](https://www.schedulingbenchmarks.org/nrp/instances1_24.html) · [Instance 8 source](https://www.schedulingbenchmarks.org/nrp/data/Instance8.txt)

## Reproduce

From the project directory on PowerShell:

```powershell
npm ci
npm run test:coverage
npm run test:mutation
npm run build
npm run test:browser

$env:ROSTERDELTA_INSTANCE8 = Join-Path $env:TEMP 'rosterdelta-instance8.txt'
Invoke-WebRequest 'https://www.schedulingbenchmarks.org/nrp/data/Instance8.txt' -OutFile $env:ROSTERDELTA_INSTANCE8
npm run bench

$oracleDeps = Join-Path $env:TEMP 'rosterdelta-oracle-deps'
python -m pip install --target $oracleDeps ortools==9.15.6755
$env:PYTHONPATH = $oracleDeps
python research/check_cp_sat.py
python research/compare.py
```

Without `ROSTERDELTA_INSTANCE8`, the benchmarks run only the three synthetic suites. The comparison takes about 12 minutes, almost all of it in the CP-SAT stage.
