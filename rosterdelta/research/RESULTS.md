# RosterDelta evaluation

Benchmarks use production TypeScript on Windows with Node 24.14.0 and an Intel Core i5-13400F. Browser automation runs headless Chrome against the offline release. The public-data projection below is a research workload for this assignment model.

## Coverage and runtime

| Workload | Cases | Exact, critical / standard vacancies | Keep incumbents and fill direct, critical / standard vacancies | Changed seats, exact / direct |
|---|---:|---:|---:|---:|
| Synthetic, 100 staff and 72 seats | 40 | 0 / 0 | 0 / 0 | 200 / 200 |
| Synthetic, 24 staff and 72 seats | 40 | 0 / 899 | 47 / 940 | 414 / 255 |
| Instance 8 projection, 30 staff | 12 | 0 / 0 | 0 / 0 | 60 / 60 |

Counts are totals across each suite. Each input starts from the same published assignments for both algorithms. The direct comparator keeps valid incumbents and fills vacancies from unused eligible staff in priority order. Each seeded incident removes five assigned person×block pairs. The smaller synthetic roster deliberately restricts staff capacity. It shows the trade between staffing coverage and extra moves, which is part of the stated objective. Exact repair had a better coverage tuple in 39 of 40 capacity-constrained cases.

| Workload | Base solve p50 / p95 | Shortlists for all affected seats p50 / p95 | One certificate and independent verification p50 / p95 |
|---|---:|---:|---:|
| Synthetic, 100 staff | 3.311 / 4.765 ms | 0.636 / 1.330 ms | 1.091 / 2.294 ms |
| Synthetic, 24 staff | 1.021 / 1.646 ms | 0.233 / 0.308 ms | 0.369 / 0.501 ms |
| Instance 8 projection | 3.353 / 4.299 ms | 0.516 / 0.674 ms | 0.820 / 1.596 ms |

Measurements exclude Node startup, file I/O, and browser rendering. They include base parsing, graph creation and the solver in the base column, and both proof creation and checking in the last column. Quantiles use the nearest-rank method on fixed seeds. Timings describe one workstation.

## Independent validation

The exhaustive tests enumerate possible assignments directly and optimize the objective tuple without a flow model. They check 120 seeded small rosters and all 29 conditions per roster, including the base case. The CP-SAT check models seat assignment with booleans, independent capacities and a separate vacancy choice. It checked 12 conditions per roster on six rosters per benchmark suite. Both checks require optimal results or agreement that the condition is infeasible. The Chrome test opens the built HTML offline, exercises the working scenarios via mouse and keyboard, imports and exports JSON and CSV, verifies a browser-generated proof with the CLI and rejects a modified copy. It also checks the default workbench with axe-core.

Instance 8 supplies employee IDs, daily demand by shift, days off, eight-hour duration and per-type eligibility (a positive maximum). The projection uses twelve overlapping six-day windows from the public instance. It maps days to blocks, shift types to roles, and night shifts to critical positions. Positive per-type maxima become eligibility. Rest rules, rolling contractual minimums, sequence rules and original preference scores are outside the projection. Published assignments and absences are generated. The published Instance 8 optimum is for a different model. [Public benchmark and format](https://www.schedulingbenchmarks.org/nrp/instances1_24.html) · [Instance 8 source](https://www.schedulingbenchmarks.org/nrp/data/Instance8.txt)

## Reproduce

From the project directory on PowerShell:

```powershell
npm test
npm run build
npm run test:browser
npm run bench

$env:ROSTERDELTA_INSTANCE8 = Join-Path $env:TEMP 'rosterdelta-instance8.txt'
Invoke-WebRequest 'https://www.schedulingbenchmarks.org/nrp/data/Instance8.txt' -OutFile $env:ROSTERDELTA_INSTANCE8
npm run bench

$oracleDeps = Join-Path $env:TEMP 'rosterdelta-oracle-deps'
python -m pip install --target $oracleDeps ortools==9.15.6755
$env:PYTHONPATH = $oracleDeps
python research/check_cp_sat.py
```
