const test = require('node:test');
const assert = require('node:assert/strict');
const { pick, nearest } = require('../js/tv-nav.js');

const box = (left, top, width = 100, height = 100) =>
  ({ left, top, right: left + width, bottom: top + height });

test('left and right stay in the same row', () => {
  const others = [box(120, 0), box(240, 0), box(120, 300)];
  assert.equal(pick(box(0, 0), others, 'right'), 0);
  assert.equal(pick(box(240, 0), [box(0, 0), box(120, 0)], 'left'), 1);
  assert.equal(pick(box(0, 0), [box(120, 300)], 'right'), -1);
});

test('down goes to the next row and keeps the column', () => {
  const others = [box(0, 130), box(120, 130), box(240, 130), box(120, 260)];
  assert.equal(pick(box(120, 0), others, 'down'), 1);
  assert.equal(pick(box(240, 260), others, 'up'), 2);
});

test('a taller control beside the current one is not treated as below it', () => {
  assert.equal(pick(box(0, 20, 100, 40), [box(200, 0, 100, 120)], 'down'), -1);
});

test('lost focus returns to the closest control', () => {
  assert.equal(nearest(box(0, 200), [box(0, 0), box(10, 190), box(500, 200)]), 1);
  assert.equal(nearest(box(0, 0), []), -1);
});
