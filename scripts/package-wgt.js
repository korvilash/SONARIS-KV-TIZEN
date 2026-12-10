// Crea releases/Sonaris-KV.wgt lo más pequeño posible: código minificado y sin
// comentarios. Sale sin firma, que es lo que esperan instaladores como
// Apps2Samsung (firman con un certificado ligado a la TV).
// Con TIZEN_SECURITY_PROFILE se firma además con la CLI de Tizen Studio.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFileSync, execSync } = require('node:child_process');

const root = path.join(__dirname, '..');
// Solo lo que la aplicación necesita en la TV.
const FILES = ['config.xml', 'icon.png', 'index.html', 'styles.css', 'tv.css', 'wrapped-show.css', 'js', 'assets'];

function list(name) {
  const full = path.join(root, name);
  if (fs.statSync(full).isFile()) return [name];
  return fs.readdirSync(full).sort().flatMap((child) => list(`${name}/${child}`));
}

function minify(name, data) {
  // esbuild solo hace falta para empaquetar, no para los tests.
  const esbuild = require('esbuild');
  const extension = path.extname(name);
  if (extension === '.js' || extension === '.css') {
    return Buffer.from(esbuild.transformSync(data.toString('utf8'), {
      loader: extension.slice(1), minify: true, target: 'chrome94', charset: 'utf8', legalComments: 'none'
    }).code);
  }
  if (extension === '.json') return Buffer.from(JSON.stringify(JSON.parse(data)));
  if (extension === '.html' || extension === '.svg' || extension === '.xml') {
    return Buffer.from(data.toString('utf8')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/\?v=\d+(?=")/g, '')
      .replace(/\r?\n\s*/g, '\n')
      .trim());
  }
  return data;
}

function entries() {
  return FILES.flatMap(list)
    .filter((name) => !name.endsWith('.md'))
    .map((name) => ({ name, data: minify(name, fs.readFileSync(path.join(root, name))) }));
}

// ZIP mínimo con la compresión máxima y sin metadatos de más.
function zip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const deflated = zlib.deflateRawSync(file.data, { level: 9 });
    const stored = deflated.length >= file.data.length;
    const body = stored ? file.data : deflated;
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x0800, 2);
    common.writeUInt16LE(stored ? 0 : 8, 4);
    common.writeUInt32LE(0x00210000, 6);
    common.writeUInt32LE(zlib.crc32(file.data), 10);
    common.writeUInt32LE(body.length, 14);
    common.writeUInt32LE(file.data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, name]);
    const central = Buffer.alloc(46);
    central.write('PK\x01\x02');
    central.writeUInt16LE(20, 4);
    common.copy(central, 6);
    central.writeUInt32LE(offset, 42);
    parts.push(local, body);
    directory.push(central, name);
    offset += local.length + body.length;
  }
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, index, end]);
}

function sign(files, profile, output) {
  if (!/^[\w .-]+$/.test(profile)) throw new Error('Nombre de perfil no válido.');
  const cli = process.env.TIZEN_CLI || 'tizen';
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sonaris-wgt-'));
  try {
    for (const file of files) {
      fs.mkdirSync(path.dirname(path.join(work, file.name)), { recursive: true });
      fs.writeFileSync(path.join(work, file.name), file.data);
    }
    // En Windows la CLI es un .bat y necesita pasar por la consola.
    execSync(`"${cli}" package -t wgt -s "${profile}" -- "${work}"`, { stdio: 'inherit' });
    const built = fs.readdirSync(work).find((name) => name.endsWith('.wgt'));
    if (!built) throw new Error('La CLI de Tizen terminó sin generar el paquete.');
    fs.copyFileSync(path.join(work, built), output);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

function main() {
  execFileSync(process.execPath, [path.join(__dirname, 'sync-login-gallery.js')], { stdio: 'inherit' });
  const files = entries();
  const output = path.join(root, 'releases', 'Sonaris-KV.wgt');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const profile = process.env.TIZEN_SECURITY_PROFILE;
  if (profile) sign(files, profile, output);
  else fs.writeFileSync(output, zip(files));
  console.log(`Paquete ${profile ? 'firmado' : 'sin firma'}: ${output} (${fs.statSync(output).size} bytes)`);
}

module.exports = { FILES, zip };

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
