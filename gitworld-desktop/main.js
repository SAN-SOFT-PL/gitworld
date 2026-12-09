const { app, BrowserWindow, Menu, ipcMain, dialog, shell, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const crypto = require('crypto');
const http = require('http');

let mainWindow = null;
let backendProcess = null;
let backendPort = null;
const appToken = crypto.randomBytes(24).toString('hex');

function findBackendJar() {
  const pkgVersion = (() => {
    try {
      return require('./package.json').version;
    } catch {
      return null;
    }
  })();
  const candidates = [
    path.join(process.resourcesPath || '', 'backend'),
    path.join(__dirname, 'resources', 'backend'),
    path.join(__dirname, '..', 'gitworld-backend', 'target')
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) {
      const files = fs.readdirSync(dir)
        .filter(f => f.startsWith('gitworld-backend-') && f.endsWith('.jar'))
        .sort()
        .reverse();
      if (files.length > 0) {
        if (pkgVersion) {
          const exact = files.find(f => f === `gitworld-backend-${pkgVersion}.jar`);
          if (exact) return path.join(dir, exact);
        }
        return path.join(dir, files[0]);
      }
    }
  }
  return null;
}

function findMcpScript() {
  const candidates = [
    path.join(process.resourcesPath || '', 'mcp', 'index.mjs'),
    path.join(__dirname, 'resources', 'mcp', 'index.mjs'),
    path.join(__dirname, '..', 'gitworld-mcp', 'index.mjs')
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return p;
    }
  }
  return '';
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const net = require('net');
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function waitForBackend(port, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
        if (res.statusCode === 200) {
          resolve();
        } else if (Date.now() - start > timeoutMs) {
          reject(new Error(`Backend returned status ${res.statusCode}`));
        } else {
          setTimeout(check, 250);
        }
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error('Timed out waiting for Spring Boot backend'));
        } else {
          setTimeout(check, 250);
        }
      });
    };
    check();
  });
}

function findJavaBin() {
  const javaExe = process.platform === 'win32' ? 'java.exe' : 'java';
  const candidates = [
    path.join(process.resourcesPath || '', 'jre', 'bin', javaExe),
    path.join(__dirname, 'resources', 'jre', 'bin', javaExe),
    process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', javaExe) : ''
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  if (process.platform === 'darwin') {
    const macFallbacks = [
      '/opt/homebrew/opt/openjdk@21/bin/java',
      '/usr/local/opt/openjdk@21/bin/java'
    ];
    for (const p of macFallbacks) {
      if (fs.existsSync(p)) return p;
    }
  }
  return javaExe;
}

async function startBackend() {
  if (process.env.GITWORLD_DEV_URL) {
    return;
  }
  const jarPath = findBackendJar();
  if (!jarPath) {
    throw new Error('Could not find gitworld-backend JAR. Run mvn package first.');
  }
  backendPort = await getFreePort();
  const javaBin = findJavaBin();
  const mcpScript = findMcpScript();

  const javaArgs = [
    '-jar', jarPath,
    `--server.port=${backendPort}`,
    '--server.address=127.0.0.1',
    `--gitworld.auth.token=${appToken}`
  ];
  if (mcpScript) {
    javaArgs.push(`--gitworld.mcp.path=${mcpScript}`);
  }

  let startupError = '';
  backendProcess = spawn(javaBin, javaArgs, {
    stdio: ['ignore', 'pipe', 'pipe']
  });

  backendProcess.on('error', (err) => {
    startupError = `Failed to start Java (${javaBin}): ${err.message}`;
    console.error('[backend-spawn-err]', startupError);
  });
  backendProcess.stdout.on('data', (d) => process.stdout.write(`[backend] ${d}`));
  backendProcess.stderr.on('data', (d) => {
    const txt = d.toString();
    startupError += txt;
    process.stderr.write(`[backend-err] ${d}`);
  });

  try {
    await waitForBackend(backendPort);
  } catch (err) {
    throw new Error(startupError ? `${err.message}\n\n${startupError.slice(-800)}` : err.message);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#090e17',
    title: 'GitWorld',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.setMenuBarVisibility(false);

  mainWindow.webContents.on('context-menu', (_event, params) => {
    const hasSelection = !!(params.selectionText && params.selectionText.length > 0);
    if (params.isEditable) {
      Menu.buildFromTemplate([
        { role: 'cut' },
        { role: 'copy', enabled: hasSelection },
        { role: 'paste' },
        { type: 'separator' },
        { role: 'selectAll' }
      ]).popup({ window: mainWindow });
    } else if (hasSelection) {
      Menu.buildFromTemplate([
        { role: 'copy' },
        { type: 'separator' },
        { role: 'selectAll' }
      ]).popup({ window: mainWindow });
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const targetUrl = process.env.GITWORLD_DEV_URL || `http://127.0.0.1:${backendPort}`;
  mainWindow.loadURL(targetUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('dialog:openDirectory', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Select Git Repository Folder'
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle('dialog:openFile', async (_event, defaultSubdir) => {
  if (!mainWindow) return null;
  const sshDir = path.join(os.homedir(), defaultSubdir || '.ssh');
  const defaultPath = fs.existsSync(sshDir) ? sshDir : os.homedir();
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'showHiddenFiles'],
    defaultPath,
    title: 'Select SSH Private Key'
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle('app:getConfig', () => {
  return {
    token: process.env.GITWORLD_DEV_TOKEN || appToken,
    apiBase: process.env.GITWORLD_DEV_API || `http://127.0.0.1:${backendPort}`
  };
});

ipcMain.handle('app:copyText', (_event, text) => {
  clipboard.writeText(String(text || ''));
  return true;
});

ipcMain.handle('app:openFilePath', async (_event, fullPath) => {
  if (!fullPath) return false;
  const err = await shell.openPath(String(fullPath));
  return !err;
});

ipcMain.handle('app:showInFolder', (_event, fullPath) => {
  if (!fullPath) return false;
  shell.showItemInFolder(String(fullPath));
  return true;
});

app.whenReady().then(async () => {
  try {
    await startBackend();
    createWindow();
  } catch (err) {
    console.error('Failed to launch GitWorld:', err);
    dialog.showErrorBox('GitWorld Startup Error', err.message || String(err));
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (backendProcess) {
    backendProcess.kill('SIGTERM');
    backendProcess = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (backendProcess) {
    backendProcess.kill('SIGTERM');
    backendProcess = null;
  }
});
