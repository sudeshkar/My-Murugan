'use strict';
// Drives welcome.html. The page itself carries no script, so its policy can forbid all of them.
const { ipcRenderer } = require('electron');

const MAX_NAME = 24;
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const letters = (text) => Array.from(segmenter.segment(text), (s) => s.segment);

window.addEventListener('DOMContentLoaded', async () => {
  const $ = (id) => document.getElementById(id);
  const state = await ipcRenderer.invoke('welcome-state');
  if (!state) return;

  const name = $('name');
  const startup = $('startup');
  name.value = state.name;
  startup.checked = state.startup;
  startup.disabled = !state.startupAvailable;
  let lang = state.lang;
  const showLanguage = () => {
    const t = state.strings[lang];
    document.documentElement.lang = lang;
    document.title = state.renaming ? t.renameTitle : t.welcomeTitle;
    for (const el of document.querySelectorAll('[data-t]')) el.textContent = t[el.dataset.t];
    $('submit').textContent = state.renaming ? t.save : t.start;
    $('skip').textContent = state.renaming ? t.cancel : t.skip;
    for (const b of document.querySelectorAll('[data-lang]')) b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
  };
  for (const b of document.querySelectorAll('[data-lang]')) {
    b.addEventListener('click', () => { lang = b.dataset.lang; showLanguage(); name.focus(); });
  }
  showLanguage();

  // Counted in whole letters, so a Tamil vowel sign is never cut from its consonant.
  const trimLength = () => {
    const all = letters(name.value);
    if (all.length > MAX_NAME) name.value = all.slice(0, MAX_NAME).join('');
  };
  name.addEventListener('input', (event) => { if (!event.isComposing) trimLength(); });
  name.addEventListener('compositionend', trimLength);

  $('form').addEventListener('submit', (event) => {
    event.preventDefault();
    ipcRenderer.send('welcome-submit', { name: name.value, startup: startup.checked, lang });
  });
  $('skip').addEventListener('click', () => ipcRenderer.send('welcome-skip'));
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing) ipcRenderer.send('welcome-skip');
  });

  name.focus();
  name.select();
});
