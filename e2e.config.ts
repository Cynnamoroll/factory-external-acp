import { defineConfig } from 'e2e';
import { defineEngine } from 'e2e/engine';

const cliEngine = defineEngine({
  name: 'cli',
  version: '1.0.0',
  spiVersion: 1,
  platform: 'none',
});

export default defineConfig({
  targets: [{ name: 'cli', engine: cliEngine }],
  tests: 'tests/**/*.e2e.ts',
  timeout: 180_000,
  retries: 0,
  workers: 1,
});
