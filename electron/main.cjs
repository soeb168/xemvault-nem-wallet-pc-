const { app, BrowserWindow, session } = require('electron');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

let mainWindow = null;
let serverProc = null;
let serverOrigin = '';
const localSessionToken = crypto.randomBytes(32).toString('hex');

// Prevent multiple simultaneous desktop instances from racing on local storage
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

const PREFERRED_LOCAL_PORT = 47891;

function tryBindPort(port) {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(port, '127.0.0.1', () => {
      const addr = srv.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      srv.close(() => resolve(boundPort));
    });
  });
}

async function getFreeLocalPort() {
  // Use a fixed origin port whenever free so localStorage & IndexedDB
  // wallets persist reliably across every desktop app restart.
  try {
    return await tryBindPort(PREFERRED_LOCAL_PORT);
  } catch {
    return await tryBindPort(0);
  }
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
      XEMVAULT_DESKTOP: '1',
      XEMVAULT_LOCAL_TOKEN: localSessionToken,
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
  const { distDir } = resolvePaths();
  const iconPath = path.join(distDir, 'assets', 'xem_vault_icon_256.png');
  const win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 400,
    minHeight: 600,
    title: 'XemVault — NEM (XEM) Wallet',
    icon: iconPath,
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

    // Inject the ephemeral session token ONLY into same-origin /api/* requests
    // originating from this official Electron window (blocks other browsers/apps on 127.0.0.1:47891).
    session.defaultSession.webRequest.onBeforeSendHeaders(
      { urls: [`${serverOrigin}/api/*`] },
      (details, callback) => {
        const headers = { ...details.requestHeaders };
        const ref = details.referrer || '';
        const fromSameOrigin = !ref || ref.startsWith(`${serverOrigin}/`) || ref === serverOrigin;
        if (fromSameOrigin) {
          headers['X-XemVault-Token'] = localSessionToken;
        }
        callback({ requestHeaders: headers });
      },
    );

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
