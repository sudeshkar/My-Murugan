'use strict';
// Makes sure he never stays missing: notices when the page stops drawing, the graphics reset,
// or the window loses its place, and brings him back.
const { app, powerMonitor } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const CHECK_MS = 2000;
const SILENT_MS = 12000;        // the page reports about every 2 s while it draws
const START_MS = 40000;         // a slow PC may need this long to load him
const SETTLED_MS = 60000;       // running this long means the last repair worked
const RELOADS = 3;              // repairs of the page before the whole app is started again
const RESTARTS = 3;             // restarts in a row before waiting longer between attempts
const RETRY_MS = 5 * 60000;
const MAX_LOG = 40000;
const FLAG = '--returned=';

let host = null;                // { window, wanted, reload, fix }
let beatAt = 0, loadedAt = 0, started = false, repairs = 0, pending = null;
let graphicsDeaths = 0;

const restartsSoFar = () => {
  const arg = process.argv.find((a) => a.startsWith(FLAG));
  const n = arg ? Number(arg.slice(FLAG.length)) : 0;
  return Number.isInteger(n) && n > 0 && n < 100 ? n : 0;
};
let restarts = restartsSoFar();

// Technical events only, kept on this PC, to find out why he went missing.
function note(text) {
  try {
    const file = path.join(app.getPath('userData'), 'events.log');
    let old = '';
    try { old = fs.readFileSync(file, 'utf8'); } catch { /* first entry */ }
    fs.writeFileSync(file, `${(old + new Date().toISOString() + ' ' + app.getVersion() + ' ' + text).slice(-MAX_LOG)}\n`);
  } catch { /* a full disk must not stop him */ }
}

function loading() {
  loadedAt = beatAt = Date.now();
  started = false;
}

function beat() {
  beatAt = Date.now();
  started = true;
}

function restart(reason) {
  if (!app.isPackaged && !process.env.MURUGAN_TEST_RESTART) return again(reason, 5000);
  note(`restart ${restarts + 1}: ${reason}`);
  const args = process.argv.slice(1).filter((a) => !a.startsWith(FLAG));
  app.relaunch({ args: [...args, `${FLAG}${restarts + 1}`], execPath: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath });
  app.quit();
}

function again(reason, delay) {
  note(`reload in ${delay} ms: ${reason}`);
  clearTimeout(pending);
  pending = setTimeout(() => { pending = null; host.reload(); }, delay);
}

function repair(reason) {
  if (pending || !host) return;
  repairs += 1;
  if (repairs <= RELOADS) again(reason, 400 * repairs);
  else if (restarts < RESTARTS) restart(reason);
  else again(reason, RETRY_MS);           // keeps trying, gently, and never gives up
}

function check() {
  const win = host.window();
  if (!win || win.isDestroyed()) return;
  const now = Date.now();
  if (started && now - loadedAt > SETTLED_MS && now - beatAt < SILENT_MS) { repairs = 0; restarts = 0; }
  if (!host.wanted()) { beatAt = now; return; }
  host.fix();
  if (!pending && now - beatAt > (started ? SILENT_MS : START_MS)) repair(started ? 'stopped drawing' : 'did not start');
}

function start(options) {
  host = options;
  if (restarts) note(`came back after restart ${restarts}`);
  loading();
  setInterval(check, CHECK_MS);
  app.on('child-process-gone', (_event, d) => {
    if (d.type !== 'GPU' || d.reason === 'clean-exit') return;
    graphicsDeaths += 1;
    note(`graphics process ended: ${d.reason}`);
    // After a second loss Windows may draw the window as a solid box, which only a fresh start cures.
    if (graphicsDeaths > 1 && restarts < RESTARTS) restart('graphics lost twice');
    else repair('graphics process ended');
  });
  // Waking the PC resets graphics and screens a moment later.
  const woke = () => { beatAt = Date.now(); setTimeout(() => { beatAt = Date.now(); host.fix(true); }, 1500); };
  for (const name of ['resume', 'unlock-screen']) powerMonitor.on(name, woke);
}

module.exports = { start, beat, loading, repair, note };
