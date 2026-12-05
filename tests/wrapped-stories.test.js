const test = require('node:test');
const assert = require('node:assert/strict');
const Stories = require('../js/wrapped-stories.js');

const monthly = Array.from({ length: 12 }, (_, index) => ({
  month: index + 1, listen_count: index === 2 ? 9 : 1, listened_seconds: 60
}));
const artist = (name) => ({ name, listen_count: 3 });

test('stories follow the order of a year recap and skip what has no data', () => {
  const slides = Stories.buildSlides({
    year: 2026, listen_count: 20, listened_seconds: 1200, monthly,
    first_listen: { title: 'Primera', artist: 'A', started_at: '2026-01-01T00:10:00Z' },
    top_artists: [artist('A'), artist('B')],
    top_albums: [{ name: 'Álbum', artist: 'A', listen_count: 2 }],
    top_tracks: []
  }, { listen_count: 10 }, new Date('2026-01-10T12:00:00Z'));
  assert.deepEqual(slides.map((slide) => slide.type), [
    'intro', 'first', 'plays', 'time', 'quiz', 'winner', 'winner', 'top', 'top', 'evolution', 'month', 'summary'
  ]);
  assert.equal(slides[2].average, 2);
  assert.equal(slides[2].change, 100);
  assert.equal(slides[10].month.month, 3);
});

test('songs are revealed as a countdown before the full list', () => {
  const songs = ['Uno', 'Dos', 'Tres', 'Cuatro'].map((title) => ({ title, artist: 'A', listen_count: 1 }));
  const slides = Stories.buildSlides({
    year: 2026, listen_count: 4, listened_seconds: 60, monthly, top_artists: [], top_albums: [], top_tracks: songs
  }, null, new Date('2026-02-01T00:00:00Z'));
  assert.deepEqual(slides.filter((slide) => slide.type === 'countdown').map((slide) => [slide.place, slide.song.title]),
    [[3, 'Tres'], [2, 'Dos'], [1, 'Uno']]);
  assert.equal(slides.find((slide) => slide.type === 'topsongs').items.length, 4);
  assert.ok(!slides.some((slide) => slide.type === 'quiz'));
});

test('a year without listens shows a single story', () => {
  assert.deepEqual(Stories.buildSlides({ year: 2025, listen_count: 0, monthly: [] }, null, new Date()),
    [{ type: 'empty' }]);
});

test('each story gets its own song and the countdown keeps its own', () => {
  const top = ['a', 'b', 'c', 'd'].map((id) => ({ track_id: id }));
  const slides = [
    { type: 'intro' }, { type: 'plays' }, { type: 'countdown', song: top[0] },
    { type: 'winner', subject: { key: 'albums' } }, { type: 'time' }
  ];
  assert.deepEqual(Stories.soundtrack(slides, { top_tracks: top }, ['a', 'x', 'y']), ['d', 'x', 'a', null, 'y']);
});

// Doble de DOM mínimo para abrir las historias y llegar a la cuenta atrás.
function fakeElement() {
  return {
    children: [], style: { setProperty() {} }, textContent: '',
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, removeAttribute() {}, addEventListener() {}, focus() {}, click() {},
    appendChild(child) { this.children.push(child); return child; },
    insertBefore(child) { this.children.push(child); return child; },
    querySelector: () => null, querySelectorAll: () => [], contains: () => false, remove() {}
  };
}

test('every story renders while moving forward with the remote', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let onKey;
  global.document = {
    body: fakeElement(), activeElement: null,
    createElement: fakeElement, getElementById: () => null, querySelector: () => null
  };
  global.addEventListener = (name, handler) => { if (name === 'keydown') onKey = handler; };
  global.removeEventListener = () => {};
  let closed = false;
  const songs = ['a', 'b', 'c'].map((id) => ({ track_id: id, title: id, artist: 'A', listen_count: 1 }));
  Stories.open({
    data: { year: 2025, listen_count: 3, listened_seconds: 180, monthly, top_artists: [], top_albums: [], top_tracks: songs },
    onClose: () => { closed = true; }
  });
  const press = (keyCode) => onKey({ keyCode, stopPropagation() {}, preventDefault() {} });
  for (let step = 0; step < 20; step += 1) {
    press(39);
    t.mock.timers.tick(6000);
  }
  press(10009);
  assert.equal(closed, true);
});
