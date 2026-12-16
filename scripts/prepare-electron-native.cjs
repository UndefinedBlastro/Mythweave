const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const packageNative = path.join(root, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node');
const packagedNative = path.join(root, 'release', 'win-unpacked', 'resources', 'app.asar.unpacked', 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node');
const electronExe = path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
const cli = path.join(root, 'node_modules', '@electron', 'rebuild', 'lib', 'cli.js');
const force = process.argv.includes('--force');

function checkAddon() {
  const databasePackage = path.join(root, 'node_modules', 'better-sqlite3');
  const snippet = `const Database=require(${JSON.stringify(databasePackage)});const db=new Database(':memory:');db.close()`;
  const result = spawnSync(electronExe, ['-e', snippet], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  });
  return result.status === 0;
}

function findPython() {
  const candidates = [process.env.npm_config_python, process.env.PYTHON];
  const userProfile = process.env.USERPROFILE || process.env.HOME;
  if (userProfile) candidates.push(path.join(userProfile, '.cache', 'codex-runtimes', 'codex-primary-runtime', 'dependencies', 'python', 'python.exe'));
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) candidates.push(path.join(localAppData, 'OpenAI', 'Codex', 'runtimes', 'codex-primary-runtime', 'dependencies', 'python', 'python.exe'));
  for (const candidate of candidates) if (candidate && fs.existsSync(candidate)) return candidate;
  for (const command of ['python', 'python3']) {
    const result = spawnSync(command, ['--version'], { encoding: 'utf8', windowsHide: true });
    if (!result.error && result.status === 0) return command;
  }
  return null;
}

if (!force && fs.existsSync(packagedNative) && fs.existsSync(electronExe)) {
  if (checkAddon()) {
    console.log('Using the packaged Electron-compatible better-sqlite3 binary.');
    process.exit(0);
  }
  try {
    fs.mkdirSync(path.dirname(packageNative), { recursive: true });
    fs.copyFileSync(packagedNative, packageNative);
  } catch (error) {
    console.error(`Could not prepare better-sqlite3 (${error.code || 'copy failed'}). Close Mythweave and retry the build.`);
    process.exit(1);
  }
  if (checkAddon()) {
    console.log('Using the packaged Electron-compatible better-sqlite3 binary.');
    process.exit(0);
  }
  console.warn('The packaged SQLite binary does not match this Electron version; rebuilding it.');
}

const python = findPython();
if (python) process.env.npm_config_python = python;
const result = spawnSync(process.execPath, [cli, '-f', '-w', 'better-sqlite3'], {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
  windowsHide: true,
});
if (result.error) {
  console.error(`Could not start the Electron native-module rebuild: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  if (!python) console.error('Install Python and the Visual Studio C++ build tools, or build the Windows app once with `npm run build` to create a reusable Electron-native SQLite binary.');
  process.exit(result.status || 1);
}
if (!checkAddon()) {
  console.error('better-sqlite3 rebuilt, but it could not be loaded by Electron.');
  process.exit(1);
}
if (fs.existsSync(path.dirname(packagedNative))) {
  fs.copyFileSync(packageNative, packagedNative);
  console.log('Cached the validated Electron-compatible SQLite binary for the next dev start.');
}
