'use strict';
// Days that are special. Only the PC's own clock is used.
const { app } = require('electron');

const LAST_DAY = 7;                // someone back from a holiday still gets it in the first week of January
const COUNT_SECONDS = 10;
const SOON_SECONDS = 16;           // he invites the user to count along
const READY_SECONDS = 40;          // before midnight he finishes what he is doing

// What the moment calls for: { kind: 'ready' | 'soon' | 'countdown' | 'newyear', year, elapsed?, first? } or null.
function occasion(now) {
  const year = now.getFullYear();
  if (now.getMonth() === 0 && now.getDate() <= LAST_DAY) return { kind: 'newyear', year, first: now.getDate() === 1 };
  const left = (new Date(year + 1, 0, 1) - now) / 1000;
  if (left <= COUNT_SECONDS) return { kind: 'countdown', year: year + 1, elapsed: COUNT_SECONDS - left };
  if (left <= SOON_SECONDS) return { kind: 'soon', year: year + 1 };
  return left <= READY_SECONDS ? { kind: 'ready', year: year + 1 } : null;
}

// For trying a date out while developing: MURUGAN_TEST_NOW=2026-12-31T23:59:30
const shift = !app.isPackaged && process.env.MURUGAN_TEST_NOW ? new Date(process.env.MURUGAN_TEST_NOW) - Date.now() : 0;
const clock = () => new Date(Date.now() + (shift || 0));

module.exports = { occasion, clock };
