const test = require('node:test');
const assert = require('node:assert/strict');
const SonarisSearchView = require('../js/search-view.js');

function node() {
  const element = {
    children: [], handlers: {},
    appendChild(child) { this.children.push(child); },
    addEventListener(type, handler) { this.handlers[type] = handler; },
    setAttribute() {},
    focus() {},
    querySelectorAll() { return []; }
  };
  let content = '';
  Object.defineProperty(element, 'textContent', {
    get() { return content; },
    set(value) { content = value; element.children = []; }
  });
  return element;
}

test('recent searches keep what was chosen, newest first, per user', (t) => {
  const stored = new Map();
  globalThis.localStorage = {
    getItem: (key) => stored.get(key) || null,
    setItem: (key, value) => stored.set(key, value),
    removeItem: (key) => stored.delete(key)
  };
  globalThis.document = { createElement: node };
  t.after(() => {
    delete globalThis.document;
    delete globalThis.localStorage;
  });
  const items = node();
  const played = [];
  const queued = [];
  let emptied = 0;
  let username = 'ana';
  const view = SonarisSearchView.create({
    items,
    getApi: () => ({ serverUrl: 'http://music.local/', username }),
    setCover() {},
    setMessage() {},
    openArtist() {},
    openAlbum() {},
    playSong: (song) => played.push(song),
    queueSong: (song) => queued.push(song.title),
    onEmptied: () => { emptied += 1; }
  });
  const cards = () => items.children[0].children[1].children;
  const names = () => {
    view.render();
    if (!items.children.length) return [];
    return cards().map((card) => card.children[0].children[1].children[0].textContent);
  };

  view.add('artist', { id: '1', name: 'Artista' });
  view.add('album', { id: '2', name: 'Disco' });
  view.add('song', { id: '3', title: 'Suelta', contentType: 'audio/flac' });
  const control = node();
  view.track(control, 'artist', { id: '1', name: 'Artista' });
  control.handlers.click();
  assert.deepEqual(names(), ['Artista', 'Suelta', 'Disco']);

  const song = cards()[1].children[0];
  song.handlers['sonaris:longpress']();
  song.handlers.click();
  assert.deepEqual(queued, ['Suelta']);
  assert.equal(played[0].contentType, 'audio/flac');

  // El botón × quita solo esa entrada.
  view.render();
  cards()[0].children[1].handlers.click();
  assert.deepEqual(names(), ['Artista', 'Disco']);

  username = 'luis';
  assert.deepEqual(names(), []);

  username = 'ana';
  view.render();
  const before = emptied;
  items.children[0].children[0].children[1].handlers.click();
  assert.equal(emptied, before + 1);
  assert.deepEqual(names(), []);
});

test('only the 20 latest choices are stored', (t) => {
  let stored = null;
  globalThis.localStorage = { getItem: () => stored, setItem: (key, value) => { stored = value; } };
  t.after(() => { delete globalThis.localStorage; });
  const view = SonarisSearchView.create({ getApi: () => ({ serverUrl: 'http://a', username: 'b' }) });
  for (let id = 1; id <= 25; id += 1) view.add('album', { id: String(id), name: 'x' });
  const entries = JSON.parse(stored);
  assert.equal(entries.length, 20);
  assert.equal(entries[0].item.id, '25');
});
