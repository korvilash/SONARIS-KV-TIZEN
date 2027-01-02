const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/wrapped-theme.js');
const Stories = require('../js/wrapped-stories.js');

const songs = (count) => Array.from({ length: count }, (_, i) => ({ track_id: 's' + i, title: 'T' + i, artist: 'A', listen_count: 30 - i }));
const named = (count) => Array.from({ length: count }, (_, i) => ({ name: 'N' + i, artist: 'A', listen_count: 30 - i }));
const full = {
  year: 2026, listen_count: 400, listened_seconds: 90000, first_listen: { track_id: 'primera', title: 'Primera', artist: 'B', started_at: '2026-01-01T10:00:00Z' }, unique: { tracks: 90 },
  music_age: { age: 7, artists: [], coverage: 1 }, genres: { count: 1, coverage: 1, items: [{ name: 'Pop', listen_count: 4 }] },
  status: { key: 'fiel', metrics: { top_artists_share: 0.8 } },
  top_tracks: songs(25), top_albums: named(25), top_artists: named(10)
};

test('the seventeen stories follow the order of the recap', () => {
  const slides = Stories.buildSlides(full);
  assert.deepEqual(slides.map((slide) => slide.type), ['intro', 'first', 'minutes', 'age', 'genres', 'status', 'songs',
    'third', 'second', 'winner', 'topsongs', 'playlist', 'crate', 'topalbums', 'artists', 'farewell', 'summary']);
  assert.deepEqual(slides.filter((slide) => slide.place).map((slide) => slide.song.title), ['T2', 'T1', 'T0']);
  assert.deepEqual([slides[10].items.length, slides[12].items.length, slides[13].items.length, slides[14].items.length],
    [20, 3, 20, 5]);
});

test('with very few listens only what exists is shown', () => {
  const slides = Stories.buildSlides({ year: 2026, listen_count: 1, listened_seconds: 90, top_tracks: songs(1),
    top_albums: named(1), top_artists: named(1), genres: null, music_age: null, status: { key: 'estreno', metrics: {} } });
  assert.deepEqual(slides.map((slide) => slide.type),
    ['intro', 'minutes', 'status', 'winner', 'topsongs', 'playlist', 'crate', 'topalbums', 'artists', 'farewell', 'summary']);
});

test('a year without listens shows a single story', () => {
  assert.deepEqual(Stories.buildSlides({ year: 2025, listen_count: 0 }), [{ type: 'empty' }]);
});

test('the podium keeps its own songs and the other stories do not spoil them', () => {
  const slides = Stories.buildSlides(full);
  const music = Stories.soundtrack(slides, full, ['extra']);
  const podium = ['s0', 's1', 's2'];
  slides.forEach((slide, i) => {
    if (slide.place) assert.equal(music[i], podium[slide.place - 1]);
    else if (!['farewell', 'summary'].includes(slide.type)) assert.ok(!podium.includes(music[i]), slide.type);
  });
});

test('every musical status explains itself with its numbers', () => {
  const metrics = { top_artists_share: 0.8, repeat_share: 0.6, new_artists_share: 0.5, genres: 12, tracks: 340,
    days_share: 0.9, minutes_per_day: 120 };
  Object.keys(Stories.states).forEach((key) => {
    const text = Stories.reason({ key, metrics });
    assert.ok(text && !text.includes('NaN') && !text.includes('undefined'), key);
  });
});

function fakeElement() {
  const element = {
    children: [], style: { setProperty() {}, getPropertyValue() { return ''; }, removeProperty() {} }, textContent: '', className: '', buttons: [],
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, removeAttribute() {}, addEventListener(type, run) { if (type === 'click') this.run = run; },
    focus() {}, click() { if (this.run) this.run({ stopPropagation() {} }); },
    appendChild(child) { this.children.push(child); return child; },
    insertBefore(child) { this.children.push(child); return child; },
    querySelector: () => null, querySelectorAll: () => [], contains: () => false, remove() {}
  };
  return element;
}

test('on the TV every story opens with the remote and without timers', () => {
  let onKey;
  const created = [];
  global.tizen = {};
  global.document = {
    body: fakeElement(), activeElement: null, getElementById: () => null, querySelector: () => null,
    createTextNode: fakeElement,
    createElement: () => { const element = fakeElement(); created.push(element); return element; }
  };
  global.addEventListener = (name, handler) => { if (name === 'keydown') onKey = handler; };
  global.removeEventListener = () => {};
  let closed = false;
  Stories.open({ data: full, onClose: () => { closed = true; } });
  const press = (keyCode) => onKey({ keyCode, target: {}, stopPropagation() {}, preventDefault() {} });
  Stories.buildSlides(full).forEach((slide, index, slides) => {
    const bars = created.filter((element) => element.className.startsWith('wx-bar '));
    assert.equal(bars.length, 1);
    assert.equal(bars[0].children[0].style.transform, 'scaleX(1)');
    assert.ok(created.some((element) => element.textContent === ' WRAPPED 2026 · ' + (index + 1) + '/' + slides.length));
    // Cada revelación es un botón: se pulsan los que van apareciendo.
    for (let i = 0; i < created.length; i += 1) {
      const button = created[i];
      if (button.run && !button.pressed && /^(Abrir|Descubrir|Siguiente|Ver mi)/.test(button.textContent)) {
        button.pressed = true;
        button.click();
      }
    }
    press(39);
  });
  press(10009);
  assert.equal(closed, true);
  const shown = created.map((element) => element.textContent);
  ['Lobo Fiel', '#1', 'Gracias por sonar con nosotros'].forEach((text) => assert.ok(shown.includes(text), text));
  assert.ok(!shown.some((text) => /NaN|undefined/.test(text)));
  delete global.tizen;
});

function playlistFixture(n, username = 'alice') {
  const ranking = songs(n);
  const writes = [];
  const options = {
    data: { year: 2026, listen_count: n, top_tracks: ranking.slice(0, 20),
      playlist_tracks: ranking.slice(0, 100), playlist_more: n > 100 },
    playlistCurrent: () => true,
    moreTracks: async offset => ({ playlist_tracks: ranking.slice(offset, offset + 100), playlist_more: n > offset + 100 }),
    playlistApi: {
      username, serverUrl: 'https://music.example.test',
      getPlaylists: async () => [],
      getSong: async id => ({ id }),
      saveWrappedPlaylist: async (name, ids, id) => writes.push({ name, ids, id })
    }
  };
  return { options, writes, ranking, api: options.playlistApi };
}

for (const n of [0, 1, 19, 20, 21, 69, 70, 71, 501]) {
  test('Wrapped keeps the visible lists and saves the ranked songs for ' + n + ' tracks', async () => {
    const { options, writes, ranking } = playlistFixture(n);
    const slides = Stories.buildSlides(options.data);
    assert.deepEqual(slides.filter(s => s.place).map(s => s.song).reverse(), ranking.slice(0, 3));
    const top = slides.find(s => s.type === 'topsongs');
    assert.deepEqual(top ? top.items : [], ranking.slice(0, 20));
    assert.deepEqual(top ? top.items.slice(0, 5) : [], ranking.slice(0, 5));
    const result = await Stories.savePlaylist(options);
    assert.equal(result.count, Math.min(n, 70));
    assert.equal(writes.length, n ? 1 : 0);
    if (n) assert.deepEqual(writes[0].ids, ranking.slice(0, 70).map(t => t.track_id));
  });
}

test('replaces missing and duplicate tracks in order, even beyond position 100', async () => {
  const { options, api, writes } = playlistFixture(501);
  let live = 0, peak = 0;
  api.getSong = async id => {
    peak = Math.max(peak, ++live);
    await new Promise(resolve => setImmediate(resolve));
    live--;
    if (+id.slice(1) < 41) throw Object.assign(new Error(), { subsonicCode: 70 });
    return { id: id === 's50' ? 's49' : id };
  };
  const result = await Stories.savePlaylist(options);
  assert.deepEqual(result, { count: 70, omitted: 42 });
  assert.ok(peak <= 6);
  assert.deepEqual(writes[0].ids, songs(112).slice(41).map(t => t.track_id).filter(id => id !== 's50'));
});

test('external recordings match the album and do not duplicate resolved ids', async () => {
  const { options, api, ranking, writes } = playlistFixture(3);
  ranking[0].track_id = 'externo:0';
  ranking[0].album = 'Live';
  api.search = async () => ({ song: ['Studio', 'Live'].map((album, i) => ({ album, title: 'T0', artist: 'A', id: 's' + i })) });
  assert.equal((await Stories.savePlaylist(options)).omitted, 1);
  assert.deepEqual(writes[0].ids, ['s1', 's2']);
});

test('network failures, timeouts and malformed responses abort before writing, then allow retry', async () => {
  const { options, api, writes } = playlistFixture(71);
  for (const error of [new TypeError('offline'), new Error('timeout'), { status: 404 }, { subsonicCode: 40 }, null]) {
    api.getSong = async id => {
      if (id !== 's61') return { id };
      if (error) throw error;
      return null;
    };
    await assert.rejects(Stories.savePlaylist(options));
  }
  assert.equal(writes.length, 0);
  api.getSong = async id => ({ id });
  await Stories.savePlaylist(options);
  assert.equal(writes.length, 1);
});

test('requires confirmation of the same owned playlist, never clears it or replaces another one', async () => {
  const { options, api, writes } = playlistFixture(75);
  const name = 'Sonaris Wrapped 2026';
  api.getPlaylists = async () => [{ owner: 'bob', name, id: 'other' }, { owner: 'Alice', name, id: 'old' }];
  assert.deepEqual(await Stories.savePlaylist(options), { existing: 'old' });
  assert.deepEqual(await Stories.savePlaylist(options, 'other'), { changed: true });
  assert.equal(writes.length, 0);
  await Stories.savePlaylist(options, 'old');
  assert.deepEqual(writes, [{ name, ids: songs(70).map(t => t.track_id), id: 'old' }]);
  api.getSong = async () => { throw { subsonicCode: 70 }; };
  assert.deepEqual(await Stories.savePlaylist(options, 'old'), { count: 0, omitted: 75 });
  assert.equal(writes.length, 1);
});

test('concurrent presses share a lock per account and changing profile cancels pending writes', async () => {
  const a = playlistFixture(70), b = playlistFixture(1, 'bob');
  b.ranking[0].track_id = 'bob-only';
  const save = Stories.savePlaylist(a.options);
  assert.deepEqual(await Stories.savePlaylist(a.options), { busy: true });
  await Stories.savePlaylist(b.options);
  await save;
  assert.equal(a.writes.length, 1);
  assert.deepEqual(b.writes[0].ids, ['bob-only']);
  a.api.getSong = async id => {
    a.options.playlistCurrent = () => false;
    return { id };
  };
  await assert.rejects(Stories.savePlaylist(a.options), /caducado/);
  assert.equal(a.writes.length, 1);
});

test('a lost POST response is not retried automatically or replaced without confirmation', async () => {
  const { options, api } = playlistFixture(71);
  let attempts = 0;
  api.saveWrappedPlaylist = async name => {
    attempts++;
    api.getPlaylists = async () => [{ id: 'saved', name, owner: api.username }];
    throw new Error('timeout');
  };
  await assert.rejects(Stories.savePlaylist(options), /timeout/);
  assert.deepEqual(await Stories.savePlaylist(options), { existing: 'saved' });
  assert.equal(attempts, 1);
});

test('a failed next page leaves the library untouched', async () => {
  const { options, api, writes } = playlistFixture(501);
  api.getSong = async id => {
    if (+id.slice(1) < 40) throw { subsonicCode: 70 };
    return { id };
  };
  options.moreTracks = async () => { throw new Error('offline'); };
  await assert.rejects(Stories.savePlaylist(options), /offline/);
  assert.equal(writes.length, 0);
});

test('each Listen status keeps its position and has a local animal illustration', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const animals = [
    ['fiel', 'Lobo Fiel'],
    ['superfan', 'Perro Incondicional'],
    ['bucle', 'Loro Repetidor'],
    ['albumero', 'Búho Melómano'],
    ['explorador', 'Zorro Explorador'],
    ['estrenos', 'Guepardo Cazaestrenos'],
    ['nostalgico', 'Elefante Nostálgico'],
    ['eclectico', 'Camaleón Musical'],
    ['coleccionista', 'Ardilla Coleccionista'],
    ['incansable', 'Hormiga Incansable'],
    ['noctambulo', 'Murciélago Nocturno'],
    ['madrugador', 'Gallo Madrugador'],
    ['finde', 'Delfín Festivo'],
    ['equilibrio', 'Panda Equilibrado'],
    ['estreno', 'Pollito Debutante']
  ];
  assert.deepEqual(Object.keys(Stories.states), animals.map(([key]) => key));
  for (const [key, name] of animals) {
    const state = Stories.states[key];
    assert.equal(state.name, name);
    assert.ok(state.motto && /^#[0-9a-f]{6}$/.test(state.accent));
    const file = path.join(__dirname, '../assets/wrapped-animals', key + '.webp');
    assert.equal(fs.readFileSync(file).toString('ascii', 8, 12), 'WEBP');
  }
});

test('Las portadas decorativas excluyen los rankings y no repiten identificadores', () => {
  const data = { top_tracks: [{album:'Nitrous Deluxe'}], top_albums:[{name:'Otros'}], first_listen:{album:'Primera'} };
  const make = (name, coverArt) => ({name, coverArt});
  const candidates = [make(' Nitrous ', '1'), make('OTROS','2'), make('Primera','3'), make('A','4'),
    make('B','4'), make('C', '5'), make('D','')];
  const before = JSON.stringify([data,candidates]);
  assert.deepEqual(Stories.decorativeCovers(data,candidates).map(x=>x.coverArt).sort(), ['4','5']);
  assert.deepEqual(Stories.decorativeCovers(data,[]), []);
  assert.equal(JSON.stringify([data,candidates]), before);
  const large = Array.from({length:96}, (_,i)=>make('álbum '+i, String(i)));
  assert.equal(new Set(Stories.decorativeCovers(data,large).map(x=>x.coverArt)).size,96);
});

test('la entrada sigue al artista y requiere datos de la edición', () => {
  const types = data => Stories.buildSlides(data).map(s => s.type);
  const updated = types({ ...full, artist_ticket: { name: 'N0' } });
  assert.equal(updated[updated.indexOf('artists') + 1], 'ticket');
  assert.deepEqual(updated.filter(t => t !== 'ticket'), types(full));
  assert.ok(!types({ ...full, top_artists: [], artist_ticket: {} }).includes('ticket'));
});
