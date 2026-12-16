const { spawnSync } = require('node:child_process');
const path = require('node:path');
const electron = require('electron');
const vitest = path.resolve(process.cwd(), 'node_modules/vitest/vitest.mjs');
const args = process.argv.slice(2);

const result = spawnSync(electron, [vitest, ...(args.length ? args : ['run'])], {
  cwd: process.cwd(),
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  windowsHide: true,
});

if (result.error) {
  console.error(`Could not start the Electron-compatible test runtime: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
