'use strict';
const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, powerMonitor, screen, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { getPlatforms, moveOwnWindow, displaysChanged, isInFront } = require('./platforms.cjs');
const { LANGUAGES, strings } = require('./i18n.cjs');
const updater = require('./updater.cjs');
const guard = require('./guard.cjs');
const season = require('./season.cjs');
const CHARACTERS = require('../src/characters.json');

const APP_ID = 'com.murugan.desktop';
const BASE = { width: 300, height: 300 };
const SIZES = { small: 1, medium: 1.4, large: 1.8 };
const MAX_NAME = 24;
const AWAY_SECONDS = 5 * 60;
const IDLE_POLL_MS = 5000;
const MAX_COORD = 100000;
const SEASON_POLL_MS = 1000;
const SEASON_RETRY_MS = 3 * 60 * 1000;
const ASSETS = path.join(__dirname, '..', 'assets');
const ICON = path.join(ASSETS, 'icon.ico');
const RELEASES = 'https://github.com/sudeshkar/My-Murugan/releases/latest';
const WATER_MINUTES = [0, 30, 45, 60, 90, 120];

let win = null;
let welcome = null;            // the name window, while open
let panel = null;              // the settings window, while open
let tray = null;
let menu = null;
let pos = { x: 0, y: 0 };      // exact position; the window gets the rounded one
let applied = null;            // last bounds given to the window
let area = null;               // work area the window was last placed in
let displayId = null;          // display it was last placed on
let muted = null;              // null until the page reports it
let away = false;
let activeSeconds = 0;         // time at the PC since the last water reminder
let justUpdated = false;
let quitting = false;
let hidden = false;            // hidden by the user, not by accident
let reloaded = false;          // the page was started again, so he does not greet twice

// ---------- settings ----------

// name is null until the welcome window has been answered, and '' when it was skipped.
const settings = {
  name: null, quiet: false, talk: true, size: 'small',
  lang: 'en', water: 60, character: CHARACTERS[0].id,
  seen: null,                  // characters already shown in the settings window
  celebrated: 0,               // last New Year he has celebrated with the user
  version: null,               // version that last ran, to notice an update
};
const t = () => strings(settings.lang);
const knownCharacter = (id) => CHARACTERS.some((c) => c.id === id);
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

// Removes control and invisible formatting characters, but keeps the two joiners that Indian
// scripts need, and cuts between whole letters so a vowel sign never loses its consonant.
function cleanName(value) {
  if (typeof value !== 'string') return '';
  const text = value.slice(0, 1000).normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}]/gu, '')
    .trim();
  const cut = Array.from(letters.segment(text), (s) => s.segment).slice(0, MAX_NAME).join('').trim();
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(cut) ? cut : '';
}

function loadSettings() {
  if (/^ta\b/i.test(app.getPreferredSystemLanguages()[0] || app.getLocale())) settings.lang = 'ta';
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    if (typeof saved?.name === 'string') settings.name = cleanName(saved.name);
    if (typeof saved?.quiet === 'boolean') settings.quiet = saved.quiet;
    if (typeof saved?.talk === 'boolean') settings.talk = saved.talk;
    if (Object.hasOwn(SIZES, saved?.size)) settings.size = saved.size;
    if (LANGUAGES.includes(saved?.lang)) settings.lang = saved.lang;
    if (WATER_MINUTES.includes(saved?.water)) settings.water = saved.water;
    if (knownCharacter(saved?.character)) settings.character = saved.character;
    if (Array.isArray(saved?.seen)) settings.seen = saved.seen.filter(knownCharacter);
    if (Number.isInteger(saved?.celebrated)) settings.celebrated = saved.celebrated;
    if (typeof saved?.version === 'string') settings.version = saved.version;
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('Settings could not be read, using defaults');
  }
  if (!settings.seen) settings.seen = CHARACTERS.map((c) => c.id);
  justUpdated = Boolean(settings.version && settings.version !== app.getVersion());
  if (settings.version !== app.getVersion()) {
    settings.version = app.getVersion();
    if (settings.name !== null) saveSettings();
  }
}

function saveSettings() {
  try {
    const file = settingsFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(settings, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  } catch (err) {
    console.warn('Settings not saved:', err.message);
  }
}

// A portable build runs from a temporary folder, so the original file is what must be started.
const loginTarget = () => ({ path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath });
const startsWithWindows = () => app.isPackaged && app.getLoginItemSettings(loginTarget()).openAtLogin;

function setStartWithWindows(flag) {
  if (app.isPackaged && flag !== startsWithWindows()) {
    app.setLoginItemSettings({ ...loginTarget(), openAtLogin: flag });
  }
}

// ---------- placement ----------

// The chosen size, or less on a screen too small for it.
function windowSize() {
  const a = area || screen.getPrimaryDisplay().workArea;
  const scale = Math.min(SIZES[settings.size], a.width / BASE.width, a.height / BASE.height);
  return { width: Math.floor(BASE.width * scale), height: Math.floor(BASE.height * scale) };
}

const limit = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const contains = (r, p) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
const alive = (w) => Boolean(w && !w.isDestroyed());

const displayAt = (p, size) =>
  screen.getDisplayMatching({ x: Math.round(p.x), y: Math.round(p.y), ...size });

function clampTo(a, p, size) {
  return {
    x: limit(p.x, a.x, Math.max(a.x, a.x + a.width - size.width)),
    y: limit(p.y, a.y, Math.max(a.y, a.y + a.height - size.height)),
  };
}

// The window belongs to the display it is mostly on. Small steps alone could never cross to a
// neighbouring monitor, so while it is held under the cursor it may straddle the shared edge.
function resolve(p, size) {
  const display = displayAt(p, size);
  const a = display.workArea;
  const clamped = clampTo(a, p, size);
  const over = { x: p.x - clamped.x, y: p.y - clamped.y };
  if ((over.x || over.y) && contains({ ...pos, ...size }, screen.getCursorScreenPoint())) {
    const b = display.bounds;
    const centre = { x: p.x + size.width / 2, y: p.y + size.height / 2 };
    const others = screen.getAllDisplays().filter((d) => d.id !== display.id);
    const beyond = (x, y) => others.some((d) => contains(d.bounds, { x, y }));
    if (over.x && beyond(over.x < 0 ? b.x - 2 : b.x + b.width + 2, centre.y)) clamped.x = p.x;
    if (over.y && beyond(centre.x, over.y < 0 ? b.y - 2 : b.y + b.height + 2)) clamped.y = p.y;
  }
  return { pos: clamped, area: a, display };
}

function place(target) {
  if (!alive(win)) return;
  const size = windowSize();
  const placed = resolve(target, size);
  pos = placed.pos;
  area = placed.area;
  const next = { x: Math.round(pos.x), y: Math.round(pos.y), ...size };
  const { display } = placed;
  const moveOnly = applied && applied.width === next.width && applied.height === next.height
    && displayId === display.id;
  applied = next;
  displayId = display.id;
  if (moveOnly && moveOwnWindow(win, display, pos, size)) return;
  // Always set the full bounds: moving by position alone grows the window at 125% or 150% scaling.
  win.setBounds(next);
  moveOwnWindow(win, display, pos, size);
}

// Page-supplied coordinates, kept within what a window position can hold.
function placeSafely(x, y) {
  place({ x: limit(x, -MAX_COORD, MAX_COORD), y: limit(y, -MAX_COORD, MAX_COORD) });
}

function startPosition() {
  const a = screen.getPrimaryDisplay().workArea;
  const size = windowSize();
  return { x: a.x + a.width - size.width, y: a.y + a.height - size.height };
}

function setSize(name) {
  const before = windowSize();
  settings.size = name;
  saveSettings();
  const after = windowSize();
  place({
    x: pos.x + (before.width - after.width) / 2,
    y: pos.y + before.height - after.height,
  });
  rebuildMenu();
}

// Resolution, scaling, taskbar or monitor changes: stay visible, and stay on the floor if on it.
function onDisplaysChanged() {
  displaysChanged();
  if (!alive(win)) return;
  const before = windowSize();
  const grounded = area && Math.abs(pos.y + before.height - (area.y + area.height)) < 2;
  const a = displayAt(pos, before).workArea;
  area = a;
  const size = windowSize();
  applied = null;
  place({ x: pos.x, y: grounded ? a.y + a.height - size.height : pos.y });
}

// ---------- companion window ----------

function lockDown(contents) {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.session.setPermissionRequestHandler((_wc, _permission, done) => done(false));
}

function pageUrl() {
  const testPage = !app.isPackaged && process.env.MURUGAN_TEST_PAGE;
  return pathToFileURL(testPage || path.join(__dirname, '..', 'src', 'index.html')).href;
}

function loadPage() {
  // Until the page takes over, clicks must reach whatever is underneath.
  win.setIgnoreMouseEvents(true, { forward: true });
  guard.loading();
  win.loadURL(pageUrl()).catch((err) => console.error('Page failed to load:', err.message));
}

function createWindow() {
  pos = startPosition();
  win = new BrowserWindow({
    ...windowSize(),
    ...pos,
    show: false,
    title: 'Murugan Desktop',
    icon: ICON,
    frame: false,
    thickFrame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    roundedCorners: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      devTools: !app.isPackaged,
      // Menu commands play sound without a click inside the page.
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  applied = null;
  place(pos);

  const contents = win.webContents;
  lockDown(contents);
  contents.on('did-finish-load', () => {
    sendRaw(settings.quiet ? 'quiet:on' : 'quiet:off');
    sendRaw(settings.talk ? 'talk:on' : 'talk:off');
    sendRaw(`lang:${settings.lang}`);
    if (justUpdated) sendRaw('updated');
    justUpdated = false;
    if (reloaded) sendRaw('returned');
    pageSince = Date.now();
    if (festive) sendRaw(`festive:${festive}`);
    if (away) sendRaw('away');
  });
  contents.on('render-process-gone', (_event, details) => {
    if (details.reason !== 'clean-exit') recover(details.reason);
  });
  // Windows or another program may hide or minimise him; only the user should.
  win.on('hide', () => { if (!hidden && !quitting) setTimeout(() => keepInSight(), 300); });
  win.on('minimize', () => { if (!hidden && !quitting) setTimeout(() => keepInSight(), 300); });

  win.once('ready-to-show', () => showWindow());
  win.on('closed', () => {
    win = null;
    app.quit();
  });
  loadPage();
}

function recover(reason) {
  muted = null;
  rebuildMenu();
  guard.repair(`page ended: ${reason}`);
}

function reloadPage() {
  if (!alive(win)) return;
  reloaded = true;
  loadPage();
}

// Puts him back where he can be seen: shown, on a screen that exists, in front of other windows.
function keepInSight(force) {
  if (!alive(win) || hidden || quitting) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.showInactive();
  const box = win.getBounds();        // where Windows really has him
  const seen = screen.getAllDisplays().some(({ workArea: a }) =>
    Math.min(a.x + a.width, box.x + box.width) - Math.max(a.x, box.x) > box.width / 3
    && Math.min(a.y + a.height, box.y + box.height) - Math.max(a.y, box.y) > box.height / 3);
  if (!seen) {
    applied = null;
    place(startPosition());
  } else if (force) onDisplaysChanged();
  if (force || !isInFront(win)) {
    win.setAlwaysOnTop(false);
    win.setAlwaysOnTop(true);
  }
}

// The menu's "Bring him back": a fresh start in the usual corner, whatever went wrong.
function bringBack() {
  if (!alive(win)) return;
  guard.note('brought back from the menu');
  showWindow();
  applied = null;
  place(startPosition());
  keepInSight(true);
  reloadPage();
}

function showWindow() {
  if (!alive(win)) return;
  hidden = false;
  win.webContents.setBackgroundThrottling(false);
  win.showInactive();
  rebuildMenu();
}

function hideWindow() {
  if (!alive(win)) return;
  hidden = true;
  win.hide();
  // Hidden means no drawing, so it costs nothing while out of sight.
  win.webContents.setBackgroundThrottling(true);
  rebuildMenu();
}

// ---------- name window ----------

function openWelcome() {
  if (alive(welcome)) {
    welcome.focus();
    return;
  }
  // Small or strongly scaled screens get a shorter window; its page adapts.
  const room = screen.getPrimaryDisplay().workArea;
  welcome = new BrowserWindow({
    width: Math.min(460, room.width),
    height: Math.min(610, room.height - 40),
    useContentSize: true,
    center: true,
    show: false,
    title: 'Murugan Desktop',
    icon: ICON,
    backgroundColor: '#07454c',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#07454c', symbolColor: '#fdf3d9', height: 36 },
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    webPreferences: {
      preload: path.join(__dirname, 'welcome-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
    },
  });
  welcome.setMenu(null);
  lockDown(welcome.webContents);
  welcome.once('ready-to-show', () => welcome?.show());
  welcome.on('closed', () => {
    welcome = null;
    if (quitting) return;
    if (settings.name === null) {
      settings.name = '';
      saveSettings();
    }
    startCompanion();
  });
  welcome.loadFile(path.join(__dirname, 'welcome.html'))
    .catch((err) => {
      console.error('Welcome window failed to load:', err.message);
      if (alive(welcome)) welcome.destroy();
    });
}

// ---------- settings window ----------

function openSettings() {
  if (alive(panel)) {
    panel.focus();
    return;
  }
  const room = screen.getPrimaryDisplay().workArea;
  panel = new BrowserWindow({
    width: Math.min(480, room.width),
    height: Math.min(810, room.height - 40),
    useContentSize: true,
    center: true,
    show: false,
    title: 'Murugan Desktop',
    icon: ICON,
    backgroundColor: '#07454c',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#07454c', symbolColor: '#fdf3d9', height: 36 },
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    webPreferences: {
      preload: path.join(__dirname, 'settings-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
    },
  });
  panel.setMenu(null);
  lockDown(panel.webContents);
  panel.once('ready-to-show', () => panel?.show());
  panel.on('closed', () => {
    panel = null;
    if (quitting || settings.seen.length === CHARACTERS.length) return;
    settings.seen = CHARACTERS.map((c) => c.id);
    saveSettings();
  });
  panel.loadFile(path.join(__dirname, 'settings.html')).catch((err) => {
    console.error('Settings window failed to load:', err.message);
    if (alive(panel)) panel.destroy();
  });
}

function picture(id) {
  try {
    const file = path.join(ASSETS, 'characters', `${id}.png`);
    return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
  } catch {
    return '';
  }
}

const settingsState = () => ({
  strings: t(),
  lang: settings.lang,
  water: settings.water,
  size: settings.size,
  talk: settings.talk,
  sound: muted === null ? null : !muted,
  quiet: settings.quiet,
  name: settings.name || '',
  startup: startsWithWindows(),
  startupAvailable: app.isPackaged,
  version: app.getVersion(),
  update: updater.getStatus(),
  character: settings.character,
  characters: CHARACTERS.map((c) => ({
    id: c.id,
    name: c.name[settings.lang] || c.name.en,
    about: c.about[settings.lang] || c.about.en,
    isNew: !settings.seen.includes(c.id),
    picture: picture(c.id),
  })),
});

function refreshSettings() {
  if (alive(panel)) panel.webContents.send('settings-state', settingsState());
}

function setName(value) {
  const name = cleanName(value);
  const changed = name !== (settings.name || '');
  settings.name = name;
  saveSettings();
  if (changed && alive(win)) win.webContents.send('name', name);
  refreshSettings();
}

// Every setting is changed here, from the menu or from the settings window.
const CHANGES = {
  quiet: { ok: (v) => typeof v === 'boolean', done: (v) => sendRaw(v ? 'quiet:on' : 'quiet:off') },
  talk: { ok: (v) => typeof v === 'boolean', done: (v) => sendRaw(v ? 'talk:on' : 'talk:off') },
  lang: { ok: (v) => LANGUAGES.includes(v), done: (v) => sendRaw(`lang:${v}`) },
  water: { ok: (v) => WATER_MINUTES.includes(v), done: () => { activeSeconds = 0; } },
  character: { ok: knownCharacter, done: () => reloadPage() },
};
function change(key, value) {
  if (key === 'size') {
    if (typeof value === 'string' && Object.hasOwn(SIZES, value)) setSize(value);
  } else if (key === 'sound') {
    // The page owns the sound setting and reports back once it has changed.
    if (typeof value === 'boolean' && muted !== null && value === muted) sendRaw('mute');
  } else if (key === 'startup') {
    if (typeof value === 'boolean') setStartWithWindows(value);
  } else if (Object.hasOwn(CHANGES, key) && CHANGES[key].ok(value) && settings[key] !== value) {
    settings[key] = value;
    saveSettings();
    CHANGES[key].done(value);
  }
  rebuildMenu();
  refreshSettings();
}

function startCompanion() {
  if (win) return;
  createWindow();
  createTray();
  for (const name of ['display-metrics-changed', 'display-added', 'display-removed']) {
    screen.on(name, onDisplaysChanged);
  }
  setInterval(checkIdle, IDLE_POLL_MS);
  setInterval(checkSeason, SEASON_POLL_MS);
  guard.start({ window: () => win, wanted: () => !hidden && !quitting, reload: reloadPage, fix: keepInSight });
}

// ---------- commands and menu ----------

function sendRaw(command) {
  if (!alive(win) || win.webContents.isCrashed()) return;
  win.webContents.send('command', command);
}

function sendCommand(command) {
  if (alive(win) && !win.isVisible()) showWindow();
  sendRaw(command);
}

function rebuildMenu() {
  const s = t();
  const item = (command) => ({ label: s[command], click: () => sendCommand(command) });
  const visible = alive(win) && win.isVisible();
  const soundClick = () => {
    sendRaw('mute');
    rebuildMenu(); // back to the last reported state until the page confirms the change
  };

  menu = Menu.buildFromTemplate([
    item('bless'),
    item('vel'),
    item('fan'),
    item('fly'),
    item('dance'),
    item('sleep'),
    { type: 'separator' },
    {
      label: s.activities,
      submenu: [
        item('explore'),
        item('mango'),
        item('race'),
        item('butterfly'),
        item('rooster'),
        item('meditate'),
        item('rain'),
        item('veldrill'),
        item('feed'),
        item('water'),
        { type: 'separator' },
        item('kavadi'),
        item('deepam'),
        item('fireworks'),
        item('kite'),
        item('pongal'),
        item('surasamharam'),
        ...(giftYear ? [{ label: s.newyear, click: () => sendCommand(`newyear:${giftYear}`) }] : []),
      ],
    },
    { type: 'separator' },
    {
      label: s.roam,
      type: 'checkbox',
      checked: !settings.quiet,
      click: () => change('quiet', !settings.quiet),
    },
    {
      label: s.talk,
      type: 'checkbox',
      checked: settings.talk,
      click: () => change('talk', !settings.talk),
    },
    muted === null
      ? { label: s.soundToggle, click: soundClick }
      : { label: s.sound, type: 'checkbox', checked: !muted, click: soundClick },
    {
      label: s.startup,
      type: 'checkbox',
      enabled: app.isPackaged,
      checked: startsWithWindows(),
      click: () => change('startup', !startsWithWindows()),
    },
    {
      label: s.size,
      submenu: Object.keys(SIZES).map((name) => ({
        label: s[name],
        type: 'radio',
        checked: settings.size === name,
        click: () => change('size', name),
      })),
    },
    { label: s.changeName, click: () => openWelcome() },
    { label: s.settings, click: () => openSettings() },
    { type: 'separator' },
    { label: s.bringBack, click: bringBack },
    { label: visible ? s.hide : s.show, click: () => (visible ? hideWindow() : showWindow()) },
    { label: s.quit, click: () => app.quit() },
  ]);
  if (tray) tray.setContextMenu(menu);
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON));
  tray.setToolTip('Murugan Desktop');
  tray.on('click', () => {
    if (alive(win) && !win.isVisible()) showWindow();
    else openMenu();
  });
  rebuildMenu();
}

// Opened through the tray because the companion window cannot take focus, and a menu owned by an
// unfocusable window does not close when the user clicks elsewhere. It appears at the cursor.
function openMenu() {
  if (tray) tray.popUpContextMenu(menu);
}

// ---------- page requests ----------

const sentBy = (event, w) =>
  alive(w) && event.sender === w.webContents && event.senderFrame === w.webContents.mainFrame;

ipcMain.on('move-by', (event, dx, dy) => {
  if (!sentBy(event, win) || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
  placeSafely(pos.x + dx, pos.y + dy);
});

ipcMain.on('move-to', (event, x, y) => {
  if (sentBy(event, win) && Number.isFinite(x) && Number.isFinite(y)) placeSafely(x, y);
});

ipcMain.handle('get-platforms', (event) => (sentBy(event, win) ? getPlatforms() : []));

ipcMain.handle('get-bounds', (event) =>
  (sentBy(event, win) ? { ...applied, area: { ...area } } : null));

ipcMain.on('click-through', (event, flag) => {
  if (!sentBy(event, win) || typeof flag !== 'boolean') return;
  if (flag) win.setIgnoreMouseEvents(true, { forward: true });
  else win.setIgnoreMouseEvents(false);
});

ipcMain.on('alive', (event) => { if (sentBy(event, win)) guard.beat(); });
ipcMain.on('trouble', (event, what) => {
  if (sentBy(event, win) && typeof what === 'string') guard.repair(what.slice(0, 200).replace(/[^\x20-\x7e]/g, ' '));
});

ipcMain.on('show-menu', (event) => { if (sentBy(event, win)) openMenu(); });

ipcMain.on('report-muted', (event, value) => {
  if (!sentBy(event, win) || typeof value !== 'boolean' || value === muted) return;
  muted = value;
  rebuildMenu();
  refreshSettings();
});

ipcMain.handle('get-name', (event) => (sentBy(event, win) ? settings.name || '' : ''));

ipcMain.handle('get-character', (event) => (sentBy(event, win) ? settings.character : ''));

ipcMain.handle('settings-state', (event) => (sentBy(event, panel) ? settingsState() : null));
ipcMain.on('settings-character', (event, id) => { if (sentBy(event, panel)) change('character', id); });
ipcMain.handle('settings-save', (event, values) => {
  if (!sentBy(event, panel) || !values || typeof values !== 'object') return null;
  for (const key of ['lang', 'sound', 'water', 'size', 'talk', 'quiet', 'startup']) {
    if (Object.hasOwn(values, key)) change(key, values[key]);
  }
  if (Object.hasOwn(values, 'name')) setName(values.name);
  // The page confirms a sound change a moment later.
  const state = settingsState();
  if (typeof values.sound === 'boolean' && state.sound !== null) state.sound = values.sound;
  return state;
});
ipcMain.on('settings-update', (event) => { if (sentBy(event, panel)) updater.update(refreshSettings); });
ipcMain.on('settings-page', (event) => { if (sentBy(event, panel)) shell.openExternal(RELEASES); });

ipcMain.handle('welcome-state', (event) => (sentBy(event, welcome) ? {
  name: settings.name || '',
  renaming: settings.name !== null,
  lang: settings.lang,
  strings: Object.fromEntries(LANGUAGES.map((lang) => [lang, strings(lang)])),
  startup: startsWithWindows(),
  startupAvailable: app.isPackaged,
} : null));

ipcMain.on('welcome-submit', (event, answer) => {
  if (!sentBy(event, welcome) || !answer || typeof answer !== 'object') return;
  setName(answer.name);
  if (typeof answer.startup === 'boolean') setStartWithWindows(answer.startup);
  if (LANGUAGES.includes(answer.lang)) change('lang', answer.lang);
  rebuildMenu();
  refreshSettings();
  welcome.close();
});

ipcMain.on('welcome-skip', (event) => { if (sentBy(event, welcome)) welcome.close(); });

// ---------- presence ----------

// Only the number of seconds since the last input is read, never the input itself.
function checkIdle() {
  const idle = powerMonitor.getSystemIdleTime() >= AWAY_SECONDS;
  // Only time spent at the PC counts, and a reminder waits while he is hidden.
  if (!idle && settings.water) {
    activeSeconds += IDLE_POLL_MS / 1000;
    if (activeSeconds >= settings.water * 60 && alive(win) && win.isVisible()) {
      activeSeconds = 0;
      sendRaw('water');
    }
  }
  if (idle === away) return;
  away = idle;
  sendRaw(away ? 'away' : 'back');
}

// ---------- special days ----------

let pageSince = 0;             // when the page was last loaded
let festive = 0;               // the year, on 1 January once he has celebrated it
let giftYear = 0;              // the year, while the menu offers the celebration again
let seasonSent = '';           // last one-time message
let seasonTried = 0;

function checkSeason() {
  const now = season.occasion(season.clock());
  const done = now?.kind === 'newyear' && settings.celebrated >= now.year;
  const nextFestive = done && now.first ? now.year : 0;
  if (nextFestive !== festive) {
    festive = nextFestive;
    sendRaw(`festive:${festive}`);
  }
  if ((done ? now.year : 0) !== giftYear) {
    giftYear = done ? now.year : 0;
    rebuildMenu();
  }
  if (!now || done || !pageSince || !alive(win) || !win.isVisible()) return;
  if (now.kind === 'newyear') {
    // His usual greeting comes first, and it waits for the user to be at the PC.
    if (away || Date.now() - pageSince < 12000 || Date.now() - seasonTried < SEASON_RETRY_MS) return;
    seasonTried = Date.now();
    sendRaw(`newyear:${now.year}`);
  } else if (seasonSent !== now.kind) {
    seasonSent = now.kind;
    if (now.kind === 'countdown') seasonTried = Date.now();
    sendRaw(`${now.kind}:${now.year}:${(now.elapsed || 0).toFixed(3)}`);
  }
}

// Seen by someone who is there; otherwise it is shown again when they return.
ipcMain.on('celebrated', (event, year) => {
  if (!sentBy(event, win) || !Number.isInteger(year) || away || year <= settings.celebrated) return;
  if (year !== season.clock().getFullYear()) return;
  settings.celebrated = year;
  saveSettings();
});

// ---------- start ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId(APP_ID);
  app.on('second-instance', () => {
    // Started again from its shortcut: he is already here, so show the dashboard.
    if (alive(welcome)) return welcome.focus();
    showWindow();
    openSettings();
  });
  // The companion window decides when the app ends; the name window may close on its own.
  app.on('window-all-closed', () => {});
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => {
    if (tray) tray.destroy();
    tray = null;
  });
  app.whenReady().then(() => {
    loadSettings();
    if (settings.name === null) openWelcome();
    else startCompanion();
  });
}
