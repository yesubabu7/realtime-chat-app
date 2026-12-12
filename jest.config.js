// Jest with the SWC transformer: SWC strips types without type checking,
// so tests start fast. Type errors are caught by `npm run typecheck`.
const transform = {
  '^.+\\.ts$': [
    '@swc/jest',
    { jsc: { parser: { syntax: 'typescript' }, target: 'es2022' }, module: { type: 'commonjs' } },
  ],
};

/** @type {import('jest').Config} */
module.exports = {
  projects: [
    {
      displayName: 'unit',
      testEnvironment: 'node',
      transform,
      testMatch: ['<rootDir>/tests/unit/**/*.test.ts'],
      setupFiles: ['<rootDir>/tests/setup-env.ts'],
    },
    {
      // Runs the real app against real MongoDB, Cassandra, Redis and RabbitMQ
      // (docker compose locally, service containers in CI), using separate
      // test databases. Run in band: files share those databases.
      displayName: 'integration',
      testEnvironment: 'node',
      transform,
      testMatch: ['<rootDir>/tests/integration/**/*.test.ts'],
      setupFiles: ['<rootDir>/tests/setup-env.ts'],
      setupFilesAfterEnv: ['<rootDir>/tests/setup-timeout.ts'],
      globalSetup: '<rootDir>/tests/global-setup.ts',
    },
  ],
  collectCoverageFrom: ['src/**/*.ts', '!src/scripts/**', '!src/server.ts', '!src/workers/**'],
  coverageReporters: ['text-summary', 'lcov'],
};
