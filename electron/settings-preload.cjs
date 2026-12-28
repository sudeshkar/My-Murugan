'use strict';
// Drives settings.html. The page itself carries no script, so its policy can forbid all of them.
const { ipcRenderer } = require('electron');

const fill = (text, values) => text.replace(/\{(\w)\}/g, (_m, key) => String(values[key] ?? ''));

window.addEventListener('DOMContentLoaded', async () => {
  const $ = (id) => document.getElementById(id);
  const set = (key, value) => ipcRenderer.send('settings-set', key, value);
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

  let words = {};
  let savedName = '';
  let savedTimer = 0;
  const showName = () => {
    $('saveName').disabled = $('name').value === savedName;
    $('saveName').textContent = savedTimer ? words.saved : words.save;
  };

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
        choose.addEventListener('click', () => set('character', c.id));
        text.append(choose);
      }
      card.append(picture, text);
      return card;
    }));
    words = t;
    // Never overwrite a name that is being typed.
    if ($('name').value === savedName) $('name').value = s.name;
    savedName = s.name;
    $('name').placeholder = t.noName;
    showName();
    $('sound').checked = s.sound === true;
    $('sound').disabled = s.sound === null;
    options($('language'), [['en', 'English'], ['ta', 'தமிழ்']], s.lang);
    options($('water'), [[0, t.off], ...[30, 45].map((m) => [m, fill(t.every, { m })]),
      [60, t.everyHour], [90, t.everyHalfMore], [120, t.everyTwo]], s.water);
    options($('size'), ['small', 'medium', 'large'].map((k) => [k, t[k]]), s.size);
    $('talk').checked = s.talk;
    $('roam').checked = !s.quiet;
    $('startup').checked = s.startup;
    $('startup').disabled = !s.startupAvailable;
    showUpdate(s.update, t);
  }

  $('language').addEventListener('change', (e) => set('lang', e.target.value));
  $('water').addEventListener('change', (e) => set('water', Number(e.target.value)));
  $('size').addEventListener('change', (e) => set('size', e.target.value));
  $('talk').addEventListener('change', (e) => set('talk', e.target.checked));
  $('roam').addEventListener('change', (e) => set('quiet', !e.target.checked));
  $('startup').addEventListener('change', (e) => set('startup', e.target.checked));
  $('sound').addEventListener('change', (e) => set('sound', e.target.checked));
  $('name').addEventListener('input', () => {
    clearTimeout(savedTimer);
    savedTimer = 0;
    showName();
  });
  $('nameForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    savedName = await ipcRenderer.invoke('settings-name', $('name').value);
    $('name').value = savedName;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => { savedTimer = 0; showName(); }, 2000);
    showName();
  });
  $('update').addEventListener('click', () => ipcRenderer.send('settings-update'));
  $('page').addEventListener('click', () => ipcRenderer.send('settings-page'));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close(); });

  ipcRenderer.on('settings-state', (_event, state) => show(state));
  show(await ipcRenderer.invoke('settings-state'));
});
