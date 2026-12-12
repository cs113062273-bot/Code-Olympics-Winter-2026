export default {
  mutate: ['src/{check-roster,domain,engine,flow,network,verify}.ts'],
  testRunner: 'command',
  commandRunner: { command: 'node scripts/mutation-sample.mjs' },
  coverageAnalysis: 'off',
  checkers: ['typescript'],
  tsconfigFile: 'tsconfig.json',
  reporters: ['clear-text', 'progress', 'json'],
  concurrency: 10,
  timeoutMS: 6500,
  thresholds: { high: 95, low: 85, break: 95 },
  ignorePatterns: ['dist', 'reports'],
}
