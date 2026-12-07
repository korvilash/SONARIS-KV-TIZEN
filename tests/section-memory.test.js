const test = require('node:test');
const assert = require('node:assert/strict');
const SectionMemory = require('../js/section-memory.js');

test('remembers route, way back and focused control of each section', () => {
  const memory = SectionMemory.create();
  const history = [{ type: 'section', section: 'playlists' }];
  memory.save('playlists', { type: 'playlist', id: '7' }, history, 12);
  history.push({ type: 'search', query: 'otra' });

  assert.deepEqual(memory.take('playlists'), {
    route: { type: 'playlist', id: '7' },
    history: [{ type: 'section', section: 'playlists' }],
    spot: 12
  });
  assert.equal(memory.take('playlists'), null);
});

test('clear forgets every section', () => {
  const memory = SectionMemory.create();
  memory.save('albums', { type: 'section', section: 'albums' }, [], 3);
  memory.clear();
  assert.equal(memory.take('albums'), null);
});
