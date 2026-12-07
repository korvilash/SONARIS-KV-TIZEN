const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function element() {
  const listeners = {};
  return {
    hidden: false, textContent: '', style: { setProperty() {} }, children: [], classList: { toggle() {} },
    addEventListener(name, listener) { (listeners[name] || (listeners[name] = [])).push(listener); },
    fire(name) { (listeners[name] || []).forEach((listener) => listener()); },
    appendChild(child) { this.children.push(child); },
    removeAttribute(name) { delete this[name]; },
    focus() {}
  };
}

function setup() {
  const elements = {};
  const byId = (id) => elements[id] || (elements[id] = element());
  byId('phone-mode').hidden = true;
  const audio = byId('phone-audio');
  Object.assign(audio, {
    readyState: 0, currentTime: 0, duration: NaN, paused: true, seekable: { length: 0 }, error: null,
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; },
    load() {}
  });
  const sockets = [];
  const keys = [];
  const toggles = [];
  const context = {
    document: {
      hidden: false, activeElement: null, getElementById: byId, createElement: element,
      querySelectorAll: () => [byId('open')], addEventListener() {}
    },
    addEventListener: (name, listener) => keys.push(listener),
    setTimeout: () => 0, clearTimeout() {}, isFinite,
    SonarisKVPlayer: { getPlaybackState: () => ({ isPlaying: true }), toggle: () => toggles.push(1) },
    WebSocket: class {
      constructor(url) { this.url = url; this.readyState = 1; this.sent = []; sockets.push(this); }
      send(text) { this.sent.push(JSON.parse(text).params); }
      close() {}
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/phone-mode.js'), 'utf8'), context);
  byId('open').fire('click');
  const socket = sockets[0];
  const send = (event, data, from = 'movil') => socket.onmessage({ data: JSON.stringify({ event, data, from }) });
  const press = (keyCode) => keys[0]({ keyCode, preventDefault() {}, stopImmediatePropagation() {} });
  const last = () => socket.sent.at(-1);
  return { byId, audio, socket, send, press, last, toggles, mode: context.SonarisKVPhoneMode };
}

const track = (seq) => ({ seq, url: `http://nav/stream?id=${seq}`, title: `T${seq}`, artist: 'A', album: 'B',
  artwork: '', offsetMs: 0, durationMs: 40000, autoplay: true });

test('opening pauses the TV player and waits for a phone on the local channel', () => {
  const tv = setup();
  assert.equal(tv.toggles.length, 1);
  assert.match(tv.socket.url, /^ws:\/\/127\.0\.0\.1:8001\/api\/v2\/channels\/com\.sonaris\.kv\.tele/);
  tv.send('hola', {});
  assert.deepEqual([tv.last().event, tv.last().to], ['listo', 'movil']);
});

test('plays what the owner phone sends and ignores anyone else', () => {
  const tv = setup();
  tv.send('hola', {});
  tv.send('cargar', track(1), 'intruso');
  assert.equal(tv.audio.src, undefined);
  tv.send('cargar', { ...track(1), url: 'file:///etc/passwd' });
  assert.equal(tv.audio.src, undefined);
  tv.send('cargar', track(1));
  assert.equal(tv.audio.src, 'http://nav/stream?id=1');
  assert.equal(tv.byId('phone-title').textContent, 'T1');
  tv.audio.readyState = 4;
  tv.audio.fire('playing');
  assert.equal(tv.last().data.type, 'state');
  assert.equal(tv.last().data.playing, true);
});

test('chains the next song by itself and tells the phone', () => {
  const tv = setup();
  tv.send('hola', {});
  tv.send('cargar', track(1));
  tv.send('siguiente', { item: track(2) });
  tv.audio.currentTime = 40;
  tv.audio.fire('ended');
  assert.equal(tv.audio.src, 'http://nav/stream?id=2');
  assert.deepEqual([tv.last().data.type, tv.last().data.from, tv.last().data.seq], ['transition', 1, 2]);
});

test('a second phone takes over and the first one is told', () => {
  const tv = setup();
  tv.send('hola', {});
  tv.send('hola', {}, 'otro');
  const events = tv.socket.sent.map((message) => `${message.event}:${message.to}`);
  assert.deepEqual(events.slice(-2), ['relevo:movil', 'listo:otro']);
});

test('remote media keys go to the phone and Back leaves, forgetting the address', () => {
  const tv = setup();
  tv.send('hola', {});
  tv.send('cargar', track(1));
  tv.press(10233);
  assert.deepEqual([tv.last().event, tv.last().data.name], ['orden', 'next']);
  tv.press(10009);
  assert.equal(tv.mode.isOpen(), false);
  assert.equal(tv.last().event, 'adios');
  assert.equal(tv.audio.src, undefined);
});

test('shows the lyrics like Now Playing and says so when there are none', () => {
  const tv = setup();
  tv.send('hola', {});
  tv.send('cargar', track(1));
  assert.equal(tv.byId('phone-lyrics-status').textContent, 'BUSCANDO…');
  tv.audio.currentTime = 12;
  tv.send('letra', { lines: [{ time: 1, text: 'uno' }, { time: 10, text: 'dos' }], plain: '' });
  assert.equal(tv.byId('phone-lyrics-status').textContent, 'SINCRONIZADAS');
  const rows = tv.byId('phone-lyrics').children.slice(-2);
  assert.deepEqual(rows.map((row) => row.className.includes('is-current')), [false, true]);
});
