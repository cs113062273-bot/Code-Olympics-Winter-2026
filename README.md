# RosterDelta

**Code Olympics Winter Championship 2026 · Precision**

When a worker calls out, RosterDelta repairs the published schedule, compares replacement and refusal scenarios, and produces a certificate that can be checked independently.

**[Open the interactive workbench](https://cs113062273-bot.github.io/rosterdelta/)** · **[Project guide and verifier](rosterdelta/README.md)** · **[Validation and comparative benchmarks](rosterdelta/research/RESULTS.md)**

1. In Winter Showcase, click **Chen Wu** to compare the precise cost of requiring that assignment.
2. In **Backup risk**, review locked positions first. Use **Joint scenario** to check what happens when both Bo and Chen are unavailable in the same block.
3. Open **View proof** to check or download the certificate. **Two-block production crew** demonstrates a shift cap moving work between two blocks.

```sh
cd rosterdelta
npm ci
npm test
npm run build
```

The source suite runs on Node.js 22.18 and later. The compiled CLI in `dist/cli` also runs on Node.js 20. The standalone HTML runs in a Chromium browser without a local server. [GitHub Actions](https://github.com/cs113062273-bot/Code-Olympics-Winter-2026/actions/workflows/precision.yml)

## Submission record

The contestant has stated that the organizer explicitly authorized early development. The original development dates and commits are retained. The [official event page](https://codeolympics.com/winter-2026/#timeline) schedules the detailed submission brief for December 14, 2026.
