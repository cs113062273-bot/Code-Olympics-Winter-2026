# RosterDelta

**Code Olympics Winter Championship 2026 · Precision**

A staff member calls out. RosterDelta finds the smallest set of changes that preserves the most coverage, shows what happens if a specific replacement takes the post or cannot work the block, and exports proof of the result.

## Try it

Open **`dist/RosterDelta.html`** in Chrome or Edge. The standalone build opens from a local file and runs offline. From a source checkout with Node 24.12 or later, build it with `npm ci` followed by `npm run build`. Run `npm test` for the Precision suite. The CLI and core tests use only Node’s standard library and can also run before `npm ci`.

1. At **Winter Showcase**, Alex is absent. The default repair covers all 14 posts with two changes.
2. Select **Chen Wu** under Replacements. The best plan with Chen on audio needs three changes. The shift board marks the affected posts and shows the handoff sequence.
3. Select **What if Bo can’t come?**. Bo’s full absence needs four changes. **Backup risk** compares the impact of removing each current assignee from this block.
4. Select **View proof**, then **Download proof JSON**. Open the file with **Verify proof** or pass it to the CLI. **Museum Open House** demonstrates a critical vacancy after one refusal. **Night Market Crew** demonstrates equal-cost replacements.

Run the hosted-style static build locally with `npm start` and visit `http://127.0.0.1:4173`. For development, use `npm run dev`. To check the desktop build programmatically in an installed Chrome, run `npm run test:browser` after building. Set `ROSTERDELTA_CHROME` to a Chromium executable to select a different browser binary.

```sh
node src/cli.ts choices cases/showcase.json audio-lead
node src/cli.ts assign cases/showcase.json audio-lead chen > chen-proof.json
node src/cli.ts verify chen-proof.json
node src/cli.ts decline cases/showcase.json doors bo
```

`solve`, `assign`, and `decline` return proof JSON. A verified infeasibility is a valid result with `status: "impossible"`. A malformed input or an invalid certificate exits with status 1. Pass `-` instead of a path to read JSON from standard input.

## Input and objective

Start with [the showcase input](cases/showcase.json). Create a `version: 1` JSON object with `title`, `blocks`, `staff`, `seats`, and optional `absences`.

| Field | Required data and meaning |
|---|---|
| `blocks` | `id`, `label`, `start`, `end`. Block boundaries are UTC `YYYY-MM-DDTHH:mm:ssZ`. Blocks may touch and must not overlap. |
| `staff` | `id`, `name`, `skills`, `blocks`, `maxShifts`. `blocks` lists availability. The cap applies across the imported planning horizon. |
| `seats` | `id`, `label`, `blockId`, `skill`, `critical`, `published`, optional `locked` (defaults to `false`). Use `null` when the published seat was empty. Give each required headcount its own stable seat ID. |
| `absences` | `{ "staffId": "alex", "blockId": "doors" }`, one entry for each affected person and block. Multiple entries can be applied before re-solving. |

An assignee must have the skill, be available, and respect both the block and horizon caps. A lock preserves its published assignment. If a new absence conflicts with a lock, the workbench keeps the existing roster and identifies the seat to unlock. Export the scenario JSON to keep its input changes, or CSV to share the proposed roster. The three included scenarios are fictional.

The objective minimizes **critical vacancies**, then **standard vacancies**, then **changes to published seat assignments**, in that order. An absent published assignee being replaced is one change. Assigning a previously empty seat is also one change. Under a condition, the app optimizes again against the same published roster so the results remain comparable. Equal-cost options are labeled as such. Scope covers fixed blocks, shared skills, caps and locks for up to 300 staff, 24 blocks and 500 seats. Rest times, multi-day labor rules, travel, payroll, and staff messaging are outside the model.

## Why the proof works

1. **Flow model.** A source sends one unit per editable seat. A route through staff and staff×block nodes obeys both caps, with edges for eligible staff-to-seat pairs. A separate vacancy edge to each seat makes shortages explicit. The graph accounts for locked seats before solving. With `B = number of seats + 1`, the three objective terms use radix weights `B²`, `B`, and `1`. Each term is below `B`, so lower-priority gains cannot outweigh a higher-priority loss.
2. **Base optimum.** Successive shortest paths produce an integral feasible flow and vertex potentials. The verifier checks flow conservation, capacities, and nonnegative reduced cost on every residual arc. Any difference between two feasible equal-value flows decomposes into residual cycles. Nonnegative reduced costs certify that none of these cycles can lower the objective.
3. **Exact “what if.”** Forcing an unused unit edge requires that edge and a residual return path from its head to its tail. Forbidding a used unit edge requires the reverse edge and its own return path. The cheapest path closes the cheapest cycle that makes the change. A shortest-path tree is shared by all candidates for a given seat. The CLI and worker use the same implementation.
4. **Independent verification.** `src/verify.ts` imports the network and domain rules and never runs a shortest-path search or solver. For a feasible change, it checks path continuity, capacities, the claimed objective and endpoint labels. An inequality on every residual arc proves a lower bound, and the checked exchange cycle attains it. For an impossible condition it checks the blocking rule or an explicit residual cut. The verifier also re-audits the human-readable assignments against the roster rules. [Min-cost flow lecture notes](https://courses.csail.mit.edu/6.854/18/Notes/n9-mincostflow.html)

## Evidence

- Direct enumeration agreed with the production engine and verifier on **3,480** base or conditional queries across 120 seeded small rosters. Hand-built tests cover equal optima, forced infeasibility, locking, invalid dates, priority and tampered claims.
- A separate **OR-Tools CP-SAT** assignment model agreed on **216** objectives or infeasibility decisions across 18 larger rosters. The reference constructs boolean assignments and independent capacity constraints. It consumes neither the production graph nor the supplied proof. [CP-SAT reference](https://developers.google.com/optimization/cp/cp_solver) · [Reproduction and benchmark results](research/RESULTS.md)
- On 40 deliberately capacity-constrained synthetic rosters, direct free-staff replacement left **47 critical vacancies** in aggregate. Exact repair left **0**. On the better-staffed synthetic suite and the projected public benchmark suite, both methods covered every seat with the same number of changes. [Reproduction and benchmark results](research/RESULTS.md)

## AI use and dependencies

OpenAI Codex assisted with competition research, product design, implementation, tests, benchmark tooling and documentation. The solver and verifier run deterministically with no model or remote service. Development dependencies are locked in `package-lock.json`. The two bundled fonts, DM Sans and Space Grotesk, use SIL Open Font License 1.1. A build includes their notices in `dist/FONT-LICENSES.txt` and in the standalone HTML.
