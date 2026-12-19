import { spawnSync } from 'node:child_process'

const result = spawnSync(process.execPath, ['--test', '--test-name-pattern=^(?!CLI)', 'test/engine.test.ts', 'test/adversarial.test.ts', 'test/contract.test.ts', 'test/guards.test.ts', 'test/edge-cases.test.ts'], {
  stdio: 'inherit',
  env: { ...process.env, ROSTERDELTA_MUTATION_SAMPLE: '1' },
  windowsHide: true,
})
process.exit(result.status ?? 1)
