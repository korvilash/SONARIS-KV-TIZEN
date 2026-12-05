const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { FILES, zip } = require('../scripts/package-wgt.js');

const root = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

test('every local file the page loads is packaged for the TV', () => {
  const references = [...read('index.html').matchAll(/(?:src|href)="(?!\$|https?:)([^"?#]+)/g)]
    .map((match) => match[1]);
  assert.ok(references.includes('js/tv-nav.js'));
  for (const reference of references) {
    assert.ok(fs.existsSync(path.join(root, reference)), reference);
    assert.ok(FILES.includes(reference.split('/')[0]), reference);
  }
});

test('the Tizen manifest and package.json declare the same version', () => {
  const version = JSON.parse(read('package.json')).version;
  assert.ok(read('config.xml').includes(`version="${version}"`));
  for (const name of FILES) assert.ok(fs.existsSync(path.join(root, name)), name);
});

test('the stylesheets avoid features missing from the Tizen 7 web engine', () => {
  const css = read('styles.css') + read('tv.css');
  assert.doesNotMatch(css, /color-mix\(|:has\(|[;{]\s*(translate|rotate|scale):/);
});

test('the package writer produces a readable zip', () => {
  const data = Buffer.from('a'.repeat(500));
  const archive = zip([{ name: 'config.xml', data }]);
  assert.equal(archive.readUInt32LE(0), 0x04034b50);
  const packed = archive.subarray(30 + 'config.xml'.length, 30 + 'config.xml'.length + archive.readUInt32LE(18));
  assert.deepEqual(zlib.inflateRawSync(packed), data);
  assert.equal(archive.readUInt32LE(archive.length - 22), 0x06054b50);
});
