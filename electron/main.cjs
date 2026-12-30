const { app, BrowserWindow, session } = require('electron');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { spawn } = require('node:child_process');

let mainWindow = null;
let serverProc = null;
let serverOrigin = '';

// Prevent multiple simultaneous desktop instances from racing on local storage
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

function getFreeLocalPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3000;
      srv.close(() => resolve(port));
    });
  });
}

function waitForServer(url, timeoutMs = 15000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const ping = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - started > timeoutMs) {
          reject(new Error('Local XemVault server failed to start in time.'));
          return;
        }
        setTimeout(ping, 150);
      });
      req.setTimeout(1500, () => req.destroy());
    };
    ping();
  });
}

function resolvePaths() {
  if (app.isPackaged) {
    return {
      serverEntry: path.join(process.resourcesPath, 'dist-server', 'server.mjs'),
      distDir: path.join(process.resourcesPath, 'dist'),
    };
  }
  const root = path.resolve(__dirname, '..');
  return {
    serverEntry: path.join(root, 'dist-server', 'server.mjs'),
    distDir: path.join(root, 'dist'),
  };
}

function stopLocalServer() {
  if (serverProc && !serverProc.killed) {
    try {
      serverProc.kill();
    } catch {
      // ignore
    }
    serverProc = null;
  }
}

async function startLocalServer() {
  const port = await getFreeLocalPort();
  const { serverEntry, distDir } = resolvePaths();
  serverOrigin = `http://127.0.0.1:${port}`;

  serverProc = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(port),
      DIST_DIR: distDir,
    },
    stdio: 'ignore',
    windowsHide: true,
  });

  serverProc.on('exit', () => {
    serverProc = null;
  });

  await waitForServer(serverOrigin);
  return serverOrigin;
}

function createWindow(url) {
  const win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 400,
    minHeight: 600,
    title: 'XemVault — NEM (XEM) Wallet',
    backgroundColor: '#0B0F17',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
    },
  });

  // Block popups and untrusted external window opens
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Lock navigation strictly to our local loopback wallet origin
  win.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.origin !== serverOrigin) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  win.loadURL(url);
  win.on('closed', () => {
    mainWindow = null;
  });
  return win;
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  // Deny sensitive browser permissions (camera/mic/geo/usb) by default
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    const allowed = new Set(['clipboard-read', 'clipboard-sanitized-write']);
    callback(allowed.has(permission));
  });

  try {
    const url = await startLocalServer();
    mainWindow = createWindow(url);
  } catch (err) {
    console.error('Failed to launch XemVault desktop:', err);
    stopLocalServer();
    app.quit();
  }
});

app.on('before-quit', () => {
  stopLocalServer();
});

app.on('window-all-closed', () => {
  stopLocalServer();
  app.quit();
});
