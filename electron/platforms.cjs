'use strict';
// Finds the visible stretches of the top edges of open windows, for the companion to walk on.
// Also moves the companion window itself.
// Reads geometry and window flags only: never titles, contents or input.
const { screen } = require('electron');

const CACHE_MS = 30;
const MIN_WINDOW = { width: 60, height: 24 };   // physical pixels
const MIN_STRETCH = 8;                          // DIP

const GWL_EXSTYLE = -20;
const EX_TRANSPARENT = 0x20, EX_TOOLWINDOW = 0x80, EX_LAYERED = 0x80000, EX_NOACTIVATE = 0x8000000;
const DWMWA_EXTENDED_FRAME_BOUNDS = 9, DWMWA_CLOAKED = 14;

// The desktop and invisible shell surfaces: nothing to stand on, and they cover nothing.
const IGNORED = new Set([
  'Progman', 'WorkerW', 'Shell_InputSwitchTopLevelWindow', 'EdgeUiInputTopWndClass',
  'EdgeUiInputWndClass', 'NarratorHelperWindow', 'ForegroundStaging', 'ThumbnailDeviceHelperWnd',
]);
// Shell surfaces that hide what is behind them but are not the user's windows.
const COVER_ONLY = new Set([
  'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Windows.UI.Core.CoreWindow', 'NotifyIconOverflowWindow',
  'TopLevelWindowForOverflowXamlIsland', 'XamlExplorerHostIslandWindow', 'MultitaskingViewFrame',
  'TaskListThumbnailWnd', '#32768',
]);

let api;                       // undefined: not tried yet, null: unavailable
let monitors = null;
let cached = [];
let cachedAt = -Infinity;

function load() {
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const dwmapi = koffi.load('dwmapi.dll');
  const EnumProc = koffi.proto('int __stdcall MuruganEnumProc(intptr_t hwnd, intptr_t param)');

  const handles = [];
  // One callback for the life of the process.
  const collect = koffi.register((hwnd) => { handles.push(hwnd); return 1; }, koffi.pointer(EnumProc));
  const EnumWindows = user32.func('__stdcall', 'EnumWindows', 'int', [koffi.pointer(EnumProc), 'intptr_t']);

  const SetWindowPos = user32.func('int __stdcall SetWindowPos(intptr_t hwnd, intptr_t after, int x, int y, int width, int height, uint32_t flags)');

  return {
    SetWindowPos,
    windows() {
      handles.length = 0;
      EnumWindows(collect, 0);
      return handles;            // front to back
    },
    IsWindowVisible: user32.func('int __stdcall IsWindowVisible(intptr_t hwnd)'),
    IsIconic: user32.func('int __stdcall IsIconic(intptr_t hwnd)'),
    GetWindowLongPtr: user32.func('intptr_t __stdcall GetWindowLongPtrW(intptr_t hwnd, int index)'),
    GetClassName: user32.func('int __stdcall GetClassNameW(intptr_t hwnd, void *text, int max)'),
    GetWindowThreadProcessId: user32.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, void *pid)'),
    DwmGetWindowAttribute: dwmapi.func('int32_t __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32_t attribute, void *value, uint32_t size)'),
  };
}

const rect = Buffer.alloc(16), dword = Buffer.alloc(4), text = Buffer.alloc(128);

function className(hwnd) {
  const length = api.GetClassName(hwnd, text, text.length / 2);
  return text.toString('utf16le', 0, length * 2);
}

// Physical-pixel rectangles of the monitors.
function monitorRects() {
  monitors ??= screen.getAllDisplays().map((d) => {
    const r = screen.dipToScreenRect(null, d.bounds);
    return { x1: r.x, y1: r.y, x2: r.x + r.width, y2: r.y + r.height };
  });
  return monitors;
}

// Removes [x1, x2) from a list of stretches.
function subtract(stretches, x1, x2) {
  const out = [];
  for (const s of stretches) {
    if (x2 <= s[0] || x1 >= s[1]) { out.push(s); continue; }
    if (x1 > s[0]) out.push([s[0], x1]);
    if (x2 < s[1]) out.push([x2, s[1]]);
  }
  return out;
}

function scan() {
  const covers = [];             // windows in front of the current one
  const result = [];
  let front = true;
  for (const hwnd of api.windows()) {
    if (!api.IsWindowVisible(hwnd) || api.IsIconic(hwnd)) continue;
    const ex = api.GetWindowLongPtr(hwnd, GWL_EXSTYLE);
    if (ex & EX_TRANSPARENT) continue;
    const helper = Boolean(ex & (EX_TOOLWINDOW | EX_NOACTIVATE));
    if (helper && ex & EX_LAYERED) continue;      // see-through overlays
    if (api.DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, rect, 16) !== 0) continue;
    const w = { x1: rect.readInt32LE(0), y1: rect.readInt32LE(4), x2: rect.readInt32LE(8), y2: rect.readInt32LE(12) };
    if (w.x2 <= w.x1 || w.y2 <= w.y1) continue;
    if (api.DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, dword, 4) === 0 && dword.readUInt32LE(0)) continue;
    api.GetWindowThreadProcessId(hwnd, dword);
    if (dword.readUInt32LE(0) === process.pid) continue;
    const kind = className(hwnd);
    if (IGNORED.has(kind)) continue;

    const standable = !helper && !COVER_ONLY.has(kind)
      && w.x2 - w.x1 >= MIN_WINDOW.width && w.y2 - w.y1 >= MIN_WINDOW.height;
    if (standable) {
      let stretches = [[w.x1, w.x2]];
      for (const c of covers) {
        if (c.y1 <= w.y1 && c.y2 > w.y1) stretches = subtract(stretches, c.x1, c.x2);
        if (!stretches.length) break;
      }
      // The first one is the window the user is working in.
      if (stretches.length) addVisible(result, String(hwnd), w.y1, stretches, front);
      front = false;
    }
    covers.push(w);
  }
  return result;
}

function addVisible(result, id, y, stretches, front) {
  for (const [from, to] of stretches) {
    for (const m of monitorRects()) {
      if (y < m.y1 || y >= m.y2) continue;
      const x1 = Math.max(from, m.x1), x2 = Math.min(to, m.x2);
      if (x2 <= x1) continue;
      const r = screen.screenToDipRect(null, { x: x1, y, width: x2 - x1, height: 1 });
      if (r.width >= MIN_STRETCH) result.push({ id, y: r.y, x1: r.x, x2: r.x + r.width, front });
    }
  }
}

function ready() {
  if (api === undefined) {
    try {
      api = load();
    } catch (err) {
      api = null;
      console.warn('Window ledges are unavailable:', err.message);
    }
  }
  return Boolean(api);
}

const SWP_NOZORDER = 0x4, SWP_NOACTIVATE = 0x10, SWP_NOOWNERZORDER = 0x200;

// Moves one of our own windows in physical pixels. At 125% or 150% scaling, whole-DIP bounds
// round to a size that flickers by a pixel, which would make the page rebuild its canvas on every
// step; here the size is constant and motion is smoother. Returns false if not possible.
function moveOwnWindow(win, display, pos, size) {
  if (!ready()) return false;
  const origin = screen.dipToScreenRect(null, display.bounds);
  const k = display.scaleFactor;
  return api.SetWindowPos(
    Number(win.getNativeWindowHandle().readBigInt64LE()), 0,
    Math.round(origin.x + (pos.x - display.bounds.x) * k),
    Math.round(origin.y + (pos.y - display.bounds.y) * k),
    Math.round(size.width * k), Math.round(size.height * k),
    SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
  ) !== 0;
}

const EX_TOPMOST = 0x8;

// Whether Windows still keeps the window above ordinary ones. Electron's own flag can be out of date.
function isInFront(win) {
  if (!ready()) return win.isAlwaysOnTop();
  return Boolean(api.GetWindowLongPtr(Number(win.getNativeWindowHandle().readBigInt64LE()), GWL_EXSTYLE) & EX_TOPMOST);
}

function getPlatforms() {
  if (!ready()) return [];
  const now = performance.now();
  if (now - cachedAt < CACHE_MS) return cached;
  try {
    cached = scan();
  } catch (err) {
    api = null;
    cached = [];
    console.warn('Window ledges stopped:', err.message);
  }
  cachedAt = now;
  return cached;
}

const displaysChanged = () => { monitors = null; cachedAt = -Infinity; };

module.exports = { getPlatforms, moveOwnWindow, displaysChanged, isInFront };
