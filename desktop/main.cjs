// Recomp for Mac: a window on the live Recomp site (same data and sync as the phone),
// plus one extra job: save today's macros and water to a local file for the Übersicht widget.
const { app, BrowserWindow, ipcMain, screen, shell, session } = require('electron');
const fs = require('fs');
const path = require('path');

const APP_URL = process.env.RECOMP_URL || 'https://urijahmiller2009-lab.github.io/recomp/';
const ORIGIN = new URL(APP_URL).origin;
// Same folder Übersicht's widget reads from.
// RECOMP_TEST_DIR keeps test runs away from real data.
if (process.env.RECOMP_TEST_DIR) app.setPath('userData', path.join(process.env.RECOMP_TEST_DIR, 'data'));
const OUT_DIR = process.env.RECOMP_TEST_DIR || path.join(app.getPath('home'), 'Library', 'Application Support', 'Recomp');
const OUT_FILE = path.join(OUT_DIR, 'today.json');

// Opens wide enough for the side-by-side cards, then at whatever size and place you left it.
const SIZE_FILE = path.join(app.getPath('userData'), 'window.json');
const MIN = { width: 900, height: 600 };
function savedBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(SIZE_FILE, 'utf8'));
    if (![b.x, b.y, b.width, b.height].every(Number.isFinite)) return null;
    const a = screen.getDisplayMatching(b).workArea; // the screen it was on may be unplugged now
    const seen = b.x < a.x + a.width - 100 && b.x + b.width > a.x + 100 && b.y >= a.y - 5 && b.y < a.y + a.height - 100;
    return seen ? { ...b, width: Math.min(b.width, a.width), height: Math.min(b.height, a.height) } : null;
  } catch { return null; }
}
function firstBounds() { const a = screen.getPrimaryDisplay().workAreaSize; return { width: Math.min(1320, a.width), height: Math.min(900, a.height) }; }
const saveBounds = () => { try { fs.writeFileSync(SIZE_FILE, JSON.stringify(win.getNormalBounds())); } catch (err) { console.error('could not save the window size', err); } };

let win = null;
let quitting = false;

function createWindow() {
  win = new BrowserWindow({
    ...(savedBounds() ?? firstBounds()), minWidth: MIN.width, minHeight: MIN.height,
    title: 'Recomp',
    backgroundColor: '#071C2B',
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // keep syncing and updating the widget file while the window is hidden
      backgroundThrottling: false,
    },
  });
  win.loadURL(APP_URL);

  // Links to other sites open in the normal browser, not inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (new URL(url).origin !== ORIGIN) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
  });

  // Closing the window hides it, so the app keeps syncing and the widget stays current. Cmd+Q quits.
  win.on('close', (e) => { saveBounds(); if (!quitting) { e.preventDefault(); win.hide(); } });
}

// Camera (barcode scan, food photos) only for the Recomp site.
function permissions() {
  const ok = (wc, perm) => ['media', 'clipboard-sanitized-write'].includes(perm) && new URL(wc.getURL()).origin === ORIGIN;
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(ok(wc, perm)));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => !!wc && ok(wc, perm));
}

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 10) / 10 : 0);
function clean(s) {
  const m = (o) => ({ kcal: num(o?.kcal), p: num(o?.p), c: num(o?.c), f: num(o?.f) });
  return {
    date: String(s?.date ?? '').slice(0, 10),
    updated: num(s?.updated),
    eaten: m(s?.eaten),
    target: m(s?.target),
    water: { oz: num(s?.water?.oz), goal: num(s?.water?.goal) },
    sync: String(s?.sync ?? '').slice(0, 20),
  };
}

ipcMain.on('recomp:today', (e, snap) => {
  // only accept data from the Recomp page itself
  if (new URL(e.senderFrame.url).origin !== ORIGIN) return;
  try {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const tmp = OUT_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(clean(snap), null, 2));
    fs.renameSync(tmp, OUT_FILE); // swap in whole, so the widget never reads half a file
  } catch (err) { console.error('could not write today.json', err); }
});

app.setName('Recomp');
app.whenReady().then(() => {
  permissions();
  createWindow();
  app.on('activate', () => { if (win) win.show(); else createWindow(); });
});
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
