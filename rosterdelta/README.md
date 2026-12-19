# RosterDelta

**Code Olympics Winter Championship 2026 · Precision**

A staff member calls out. RosterDelta finds the smallest set of changes that preserves the most coverage, shows what happens if a specific replacement takes the post or cannot work the block, and exports proof of the result.

## Try it

Open **[the GitHub Pages workbench](https://cs113062273-bot.github.io/rosterdelta/)** or open `dist/RosterDelta.html` in Chrome or Edge for offline use. From a source checkout with Node 22.18 or later, run `npm ci` then `npm run build`. The source test suite runs with `npm test`. The release also includes `dist/cli/cli.js`, which runs on Node 20 or later without dependencies.

1. At **Winter Showcase**, Alex is absent. The default repair covers all 14 posts with two changes.
2. Select **Chen Wu** under Replacements. The best plan with Chen on audio needs three changes. The shift board marks the affected posts and shows the handoff sequence.
3. Select **What if Bo can’t come?**. Bo’s full absence needs four changes. **Backup risk** compares the impact of removing each current assignee from this block.
4. In **Joint scenario**, add Bo and Chen as unavailable during Doors open. The best joint repair leaves a critical vacancy. The computation applies the conditions together against the same published plan.
5. **Repair on the flow network** draws the arcs a repair releases and adds. For a single what-if it becomes the **certified exchange cycle** from the proof, with each arc's cost and a check that the costs add up to the objective change. Every answer is checked by the verifier as soon as it appears, and the green panel lists what was checked and how long it took. Press **Tamper with proof** to change the proof in one of three ways and see the verifier reject it. Select **View proof**, then **Download proof JSON**. Open the file with **Verify a proof file** or pass it to the CLI. **Two-block production crew** shows that requiring Ari in the morning releases their evening assignment. **Night Market Crew** demonstrates equal-cost replacements.
6. Use **Edit roster** to create or change rows for blocks, staff, posts and absences. Download the [input template](cases/template.json) and [JSON Schema](cases/roster.schema.json) from the editor or use either file directly.

Run the hosted-style static build locally with `npm start` and visit `http://127.0.0.1:4173`. For development, use `npm run dev`. To check the desktop build programmatically in an installed Chrome, run `npm run test:browser` after building. Set `ROSTERDELTA_CHROME` to a Chromium executable to select a different browser binary.

```sh
node src/cli.ts choices cases/showcase.json audio-lead
node src/cli.ts assign cases/showcase.json audio-lead chen > chen-proof.json
node src/cli.ts verify chen-proof.json
node src/cli.ts decline cases/showcase.json doors bo
node dist/cli/cli.js joint cases/showcase.json cases/joint-refusal.json > group-proof.json
node dist/cli/cli.js verify group-proof.json
node src/cli.ts stress 7
```

`solve`, `assign`, `decline` and `joint` return proof JSON. A verified infeasibility is a valid result with `status: "impossible"`. `stress [seed]` answers every replacement and refusal question on a generated maximum-size roster, re-solves an evenly spaced sample from scratch and verifies its proofs. Malformed inputs and invalid certificates print `error:` with the file and field involved and exit with status 1. Unknown fields are rejected rather than ignored; [the edge-case catalogue](test/edge-cases.test.ts) lists each case. Pass `-` for one input on standard input. The CLI caps input before parsing. The browser lets the user cancel an active calculation and stops a request after 20 seconds while retaining the previous roster.

## Input and objective

Start with [the showcase input](cases/showcase.json). Create a `version: 1` JSON object with `title`, `blocks`, `staff`, `seats`, and optional `absences`.

| Field | Required data and meaning |
|---|---|
| `blocks` | `id`, `label`, `start`, `end`. Block boundaries are UTC `YYYY-MM-DDTHH:mm:ssZ`. Blocks may touch and must not overlap. |
| `staff` | `id`, `name`, `skills`, `blocks`, `maxShifts`. `blocks` lists availability. The cap applies across the imported planning horizon. |
| `seats` | `id`, `label`, `blockId`, `skill`, `critical`, `published`, optional `locked` (defaults to `false`). Use `null` when the published seat was empty. Give each required headcount its own stable seat ID. |
| `absences` | `{ "staffId": "alex", "blockId": "doors" }`, one entry for each affected person and block. Multiple entries can be applied before re-solving. |

An assignee must have the skill, be available, and respect both the block and horizon caps. A lock preserves its published assignment. Backup risk shows blocked assignments before feasible alternatives. If a new absence conflicts with a lock, the workbench keeps the existing roster and identifies the seat to unlock. Export scenario JSON to keep input changes, or CSV to share a proposed roster. The included interactive scenarios are fictional.

The objective minimizes **critical vacancies**, then **standard vacancies**, then **changes to published seat assignments**, in that order. An absent published assignee being replaced is one change. Assigning a previously empty seat is also one change. Under a condition, the app optimizes again against the same published roster so the results remain comparable. Equal-cost options are labeled as such. Scope covers fixed blocks, shared skills, caps and locks for up to 300 staff, 24 blocks and 500 seats. Rest times, multi-day labor rules, travel, payroll, and staff messaging are outside the model.

## Why the proof works

1. **Flow model.** A source sends one unit per editable seat. A route through staff and staff×block nodes obeys both caps, with edges for eligible staff-to-seat pairs. A separate vacancy edge to each seat makes shortages explicit. The graph accounts for locked seats before solving. With `B = number of seats + 1`, the three objective terms use radix weights `B²`, `B`, and `1`. Each term is below `B`, so lower-priority gains cannot outweigh a higher-priority loss.
2. **Base optimum.** Successive shortest paths produce an integral feasible flow and vertex potentials. The verifier checks flow conservation, capacities, and nonnegative reduced cost on every residual arc. Any difference between two feasible equal-value flows decomposes into residual cycles. Nonnegative reduced costs certify that none of these cycles can lower the objective.
3. **Exact “what if.”** Forcing an unused unit edge requires that edge and a residual return path from its head to its tail. Forbidding a used unit edge requires the reverse edge and its own return path. The cheapest path closes the cheapest cycle that makes the change. A shortest-path tree is shared by all candidates for a given seat. The CLI and worker use the same implementation.
4. **Joint analysis.** Simultaneous decisions can share a person, seat or cap. Restricting all edges in one network gives an exact joint solution, with a second optimal flow certificate or a source–sink capacity cut. Single-query costs cannot be added to obtain that answer.
5. **Independent verification.** `src/verify.ts` reconstructs the graph and never runs a shortest-path search or solver. `src/check-roster.ts` independently checks the human-readable plan against staff, locks, blocks, caps and every imposed condition. For a single feasible change, the verifier checks path continuity, capacities, the objective and endpoint labels. The inequality on every residual arc proves a lower bound attained by the exchange cycle. The workbench presents the certified steps in order, including movements across time blocks. [Min-cost flow lecture notes](https://courses.csail.mit.edu/6.854/18/Notes/n9-mincostflow.html)

## Evidence

- Direct enumeration agreed with the engine and verifier on **31,744** queries across **1,024** seeded rosters, including randomized valid locks and joint scenarios. The suite also rejects **12,000** malformed rosters and **1,200** modified proofs, checks renaming and reordering invariants, and runs the full **300 staff × 24 blocks × 500 seats** limit with shortlists, backup risk and a checked three-condition joint scenario, in Node and in the offline browser workbench. A second maximum-size roster with sparse skills, availability, caps, locks and absences checks 40 residual answers against fresh re-solves.
- `npm run test:coverage` enforces branch coverage of at least 95% on the solver, verifier and checker. The current result is 100% of lines, branches and functions. `npm run test:mutation` fails below a 95% mutation score. Stryker detected all **818** scored mutants, locally and in a dedicated CI job. The 35 mutants excluded in the source code each change only speed or tie order, or alter a check that cannot be reached; each carries its reason inline. The shortest-path cache is fully mutated and tested against a cache-free reference.
- On 2,480 conditions across 104 rosters, residual queries, full min-cost-flow re-solves, independent OR-Tools CP-SAT re-solves and standalone proof checks agree on every answer. Greedy replacement matches the optimum on 1,562 of them. On 240-seat rosters, a batch of residual queries had a median of 10.3 ms, compared with 1,322 ms for re-solving each condition and 29.6 s for CP-SAT. [CP-SAT reference](https://developers.google.com/optimization/cp/cp_solver) · [Reproduction and benchmark results](research/RESULTS.md)

Timefold covers production labor constraints, replanning and candidate recommendations. OR-Tools and inverse-optimization research provide powerful general alternatives. RosterDelta's contribution is applying one residual network to a batch of exact conditional decisions and producing an independently checkable result for each. [Timefold replanning](https://docs.timefold.ai/employee-shift-scheduling/latest/real-time-planning) · [Timefold recommendations](https://docs.timefold.ai/employee-shift-scheduling/latest/recommendations) · [Counterfactual explanations via inverse constraint programming](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.CP.2021.35)

## AI use and dependencies

OpenAI Codex and Anthropic Claude Code assisted with competition research, product design, implementation, tests, benchmark tooling and documentation. The solver and verifier run deterministically with no model or remote service. Development dependencies are locked in `package-lock.json`. The two bundled fonts, DM Sans and Space Grotesk, use SIL Open Font License 1.1. A build includes their notices in `dist/FONT-LICENSES.txt` and in the standalone HTML.
