const { app, BrowserWindow, ipcMain, dialog, session, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

let db;
let restoring = false;

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 640,
    minHeight: 540,
    autoHideMenuBar: true,
    backgroundColor: '#101817',
    title: 'Mythweave',
    icon: path.join(__dirname, '../assets/mythweave.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const allowedUrl = app.isPackaged
    ? pathToFileURL(path.join(__dirname, '../dist/index.html')).href
    : 'http://localhost:5173/';

  const isAllowedUrl = (url) => url === allowedUrl || url.startsWith(`${allowedUrl}#`);

  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedUrl(url)) event.preventDefault();
  });
  win.webContents.on('will-redirect', (event, url) => {
    if (!isAllowedUrl(url)) event.preventDefault();
  });
  win.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  win.webContents.session.setPermissionCheckHandler(() => false);

  if (!app.isPackaged) {
    win.loadURL('http://localhost:5173');
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  return win;
}

app.whenReady().then(() => {
  const { openDatabase } = require('./services/database');
  const { registerIpc } = require('./services/ipc');

  if (app.isPackaged) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      const headers = { ...details.responseHeaders };
      headers['Content-Security-Policy'] = [
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self';",
      ];
      callback({ responseHeaders: headers });
    });
  }

  const userData = app.getPath('userData');
  fs.mkdirSync(userData, { recursive: true });
  const databasePath = path.join(userData, 'mythweave.sqlite');
  db = openDatabase(databasePath);

  async function restoreDatabase(sourcePath) {
    if (path.resolve(sourcePath) === path.resolve(databasePath)) {
      throw new Error('The active database file is already open. Choose a separate backup file.');
    }
    const Database = require('better-sqlite3');
    const stagedPath = path.join(userData, `restore-${crypto.randomUUID()}.sqlite`);
    const rollbackPath = path.join(userData, `pre-restore-${crypto.randomUUID()}.sqlite`);
    let candidate;
    try {
      await fs.promises.copyFile(sourcePath, stagedPath, fs.constants.COPYFILE_EXCL);
      candidate = new Database(stagedPath, { readonly: true, fileMustExist: true });
      const check = candidate.pragma('integrity_check').map((row) => row.integrity_check);
      if (check.length !== 1 || check[0] !== 'ok') {
        throw new Error('The selected backup failed SQLite integrity validation.');
      }
      const tables = candidate.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name);
      if (!tables.includes('schema_migrations') || !tables.includes('projects')) {
        throw new Error('The selected file is not a Mythweave database backup.');
      }
      const version = candidate.prepare('SELECT COALESCE(MAX(version),0) AS version FROM schema_migrations').get().version;
      const currentVersion = db.prepare('SELECT COALESCE(MAX(version),0) AS version FROM schema_migrations').get().version;
      if (version !== currentVersion) {
        throw new Error(`This backup uses database version ${version}; this app requires version ${currentVersion}.`);
      }
      candidate.close();
      candidate = null;

      const answer = await dialog.showMessageBox({
        type: 'warning',
        buttons: ['Restore backup', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        title: 'Restore Mythweave backup',
        message: 'Replace the current local database with this backup?',
        detail: 'A safety copy of the current database will be kept in Mythweave’s data folder. The app will restart to finish restoring.',
      });
      if (answer.response !== 0) {
        await fs.promises.unlink(stagedPath).catch(() => {});
        return { canceled: true };
      }

      await db.backup(rollbackPath);
      db.close();
      db = null;

      for (const suffix of ['-wal', '-shm']) {
        await fs.promises.unlink(`${databasePath}${suffix}`).catch((error) => {
          if (error.code !== 'ENOENT') throw error;
        });
      }
      try {
        await fs.promises.rename(databasePath, `${databasePath}.replaced`);
        await fs.promises.rename(stagedPath, databasePath);
      } catch (swapError) {
        await fs.promises.rename(`${databasePath}.replaced`, databasePath).catch(() => {});
        throw swapError;
      }
      await fs.promises.unlink(`${databasePath}.replaced`).catch(() => {});
      restoring = true;
      app.relaunch();
      app.exit(0);
      return { canceled: false };
    } catch (error) {
      candidate?.close();
      if (!db && !restoring) {
        if (await fs.promises.stat(rollbackPath).then(() => true, () => false)) {
          await fs.promises.copyFile(rollbackPath, databasePath).catch(() => {});
        }
        db = openDatabase(databasePath);
      }
      await fs.promises.unlink(stagedPath).catch(() => {});
      throw error;
    }
  }

  if (app.isPackaged) {
    const template = [
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
      {
        label: 'View',
        submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  registerIpc({ ipcMain, db, dialog, app, restoreDatabase, databasePath });
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch((error) => {
  dialog.showErrorBox('Mythweave could not start', error?.message || 'An unexpected startup error occurred.');
  app.quit();
});

app.on('before-quit', () => db?.close());
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
