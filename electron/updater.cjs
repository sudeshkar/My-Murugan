'use strict';
// One-press updates from the project's GitHub releases. Nothing is contacted until the user asks.
const { app } = require('electron');

const INSTALL_DELAY_MS = 1800;   // long enough to read that he will be back in a moment
const OFFLINE = /ERR_(INTERNET|NETWORK|NAME|ADDRESS|CONNECTION|PROXY|TIMED)|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN/;
// Nothing has been released yet, so what is installed is the newest there is.
const NO_RELEASES = /No published versions|ERR_UPDATER_NO_PUBLISHED_VERSIONS/;

let status = { state: 'idle' };
let busy = false;
let engine = null;

const getStatus = () => status;
const isPortable = () => Boolean(process.env.PORTABLE_EXECUTABLE_FILE);

async function update(onStatus) {
  if (busy) return;
  busy = true;
  const set = (next) => { status = next; onStatus(status); };
  let installing = false;
  try {
    if (!app.isPackaged) return set({ state: 'source' });
    if (isPortable()) return set({ state: 'portable' });
    set({ state: 'checking' });
    if (!engine) {
      engine = require('electron-updater').autoUpdater;
      engine.logger = null;
      engine.autoDownload = false;
      engine.autoInstallOnAppQuit = false;
      engine.allowDowngrade = false;
      engine.allowPrerelease = false;
      engine.on('error', () => {});   // failures are reported by the calls below
    }
    const found = await engine.checkForUpdates();
    if (!found?.isUpdateAvailable) return set({ state: 'latest', version: app.getVersion() });
    const { version } = found.updateInfo;
    set({ state: 'downloading', version, percent: 0 });
    const progress = (p) => set({ state: 'downloading', version, percent: Math.floor(p.percent) });
    engine.on('download-progress', progress);
    try { await engine.downloadUpdate(); } finally { engine.off('download-progress', progress); }
    set({ state: 'installing', version });
    installing = true;
    setTimeout(() => engine.quitAndInstall(true, true), INSTALL_DELAY_MS);
  } catch (err) {
    const text = `${err?.code || ''} ${err?.message || ''}`;
    if (NO_RELEASES.test(text)) return set({ state: 'latest', version: app.getVersion() });
    console.warn('Update failed:', text.slice(0, 200));
    set({ state: OFFLINE.test(text) ? 'offline' : 'failed' });
  } finally {
    if (!installing) busy = false;
  }
}

module.exports = { update, getStatus };
