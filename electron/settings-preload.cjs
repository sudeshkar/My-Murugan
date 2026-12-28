'use strict';
// Drives settings.html. The page itself carries no script, so its policy can forbid all of them.
const { ipcRenderer } = require('electron');

const fill = (text, values) => text.replace(/\{(\w)\}/g, (_m, key) => String(values[key] ?? ''));

window.addEventListener('DOMContentLoaded', async () => {
  const $ = (id) => document.getElementById(id);
  const node = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  };
  const options = (select, list, value) => {
    select.replaceChildren(...list.map(([v, label]) => {
      const o = node('option', '', label);
      o.value = v;
      return o;
    }));
    select.value = String(value);
  };

  // Changes are kept here until Save is pressed.
  let saved = null;
  let draft = {};
  let doneTimer = 0;
  const value = (key) => (Object.hasOwn(draft, key) ? draft[key] : saved[key]);
  const edit = (key, next) => {
    if (next === saved[key]) delete draft[key];
    else draft[key] = next;
    clearTimeout(doneTimer);
    doneTimer = 0;
    showBar();
  };
  function showBar() {
    const dirty = Object.keys(draft).length > 0;
    $('saveBar').hidden = !dirty && !doneTimer;
    $('saveBar').className = dirty ? '' : 'done';
    $('saveText').textContent = dirty ? saved.strings.unsaved : saved.strings.saved;
    $('save').hidden = $('undo').hidden = !dirty;
  }

  function showUpdate(s, t) {
    const busy = ['checking', 'downloading', 'installing'].includes(s.state);
    $('update').disabled = busy;
    $('status').textContent = fill(t[s.state] || t.idle, { v: s.version, p: s.percent });
    $('status').className = s.state === 'latest' ? 'good' : '';
    $('bar').hidden = s.state !== 'downloading';
    $('bar').value = s.percent || 0;
    $('page').hidden = !['portable', 'failed'].includes(s.state);
  }

  function show(s) {
    if (!s) return;
    saved = s;
    const t = s.strings;
    document.documentElement.lang = s.lang;
    document.title = t.settingsTitle;
    for (const el of document.querySelectorAll('[data-t]')) el.textContent = t[el.dataset.t];
    $('version').textContent = fill(t.version, { v: s.version });
    $('characters').replaceChildren(...s.characters.map((c) => {
      const active = c.id === s.character;
      const card = node('li', active ? 'card active' : 'card');
      const picture = node('img');
      picture.src = c.picture;
      picture.alt = '';
      const text = node('div', 'text');
      const title = node('h2', '', c.name);
      if (c.isNew) title.append(node('span', 'new', t.isNew));
      text.append(title, node('p', '', c.about));
      if (active) text.append(node('p', 'current', t.current));
      else {
        const choose = node('button', 'small', t.choose);
        choose.type = 'button';
        choose.addEventListener('click', () => ipcRenderer.send('settings-character', c.id));
        text.append(choose);
      }
      card.append(picture, text);
      return card;
    }));
    if ($('name').value !== value('name')) $('name').value = value('name');
    $('name').placeholder = t.noName;
    $('sound').checked = value('sound') === true;
    $('sound').disabled = s.sound === null;
    options($('language'), [['en', 'English'], ['ta', 'தமிழ்']], value('lang'));
    options($('water'), [[0, t.off], ...[30, 45].map((m) => [m, fill(t.every, { m })]),
      [60, t.everyHour], [90, t.everyHalfMore], [120, t.everyTwo]], value('water'));
    options($('size'), ['small', 'medium', 'large'].map((k) => [k, t[k]]), value('size'));
    $('talk').checked = value('talk');
    $('roam').checked = !value('quiet');
    $('startup').checked = value('startup');
    $('startup').disabled = !s.startupAvailable;
    showUpdate(s.update, t);
    showBar();
  }

  $('name').addEventListener('input', (e) => edit('name', e.target.value));
  $('sound').addEventListener('change', (e) => edit('sound', e.target.checked));
  $('language').addEventListener('change', (e) => edit('lang', e.target.value));
  $('water').addEventListener('change', (e) => edit('water', Number(e.target.value)));
  $('size').addEventListener('change', (e) => edit('size', e.target.value));
  $('talk').addEventListener('change', (e) => edit('talk', e.target.checked));
  $('roam').addEventListener('change', (e) => edit('quiet', !e.target.checked));
  $('startup').addEventListener('change', (e) => edit('startup', e.target.checked));
  const save = async () => {
    if (!Object.keys(draft).length) return;
    const state = await ipcRenderer.invoke('settings-save', draft);
    if (!state) return;
    draft = {};
    clearTimeout(doneTimer);
    doneTimer = setTimeout(() => { doneTimer = 0; showBar(); }, 2500);
    show(state);
  };
  $('save').addEventListener('click', save);
  $('undo').addEventListener('click', () => { draft = {}; show(saved); });
  $('name').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) save(); });
  $('update').addEventListener('click', () => ipcRenderer.send('settings-update'));
  $('page').addEventListener('click', () => ipcRenderer.send('settings-page'));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close(); });

  ipcRenderer.on('settings-state', (_event, state) => show(state));
  show(await ipcRenderer.invoke('settings-state'));
});
