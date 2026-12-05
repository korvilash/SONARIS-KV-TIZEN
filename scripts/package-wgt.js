// Crea releases/Sonaris-KV.wgt firmado con la CLI de Tizen Studio.
// Requiere `tizen` en el PATH (o TIZEN_CLI con su ruta) y TIZEN_SECURITY_PROFILE
// con el nombre del perfil de firma creado en Certificate Manager.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, execSync } = require('node:child_process');

const root = path.join(__dirname, '..');
// Solo lo que la aplicación necesita en la TV.
const FILES = ['config.xml', 'icon.png', 'index.html', 'styles.css', 'tv.css', 'js', 'assets'];

function stage(target) {
  FILES.forEach((name) => {
    fs.cpSync(path.join(root, name), path.join(target, name), { recursive: true });
  });
}

function main() {
  const profile = process.env.TIZEN_SECURITY_PROFILE;
  if (!profile || !/^[\w .-]+$/.test(profile)) {
    throw new Error('Define TIZEN_SECURITY_PROFILE con el nombre del perfil de Certificate Manager.');
  }
  const cli = process.env.TIZEN_CLI || 'tizen';
  execFileSync(process.execPath, [path.join(__dirname, 'sync-login-gallery.js')], { stdio: 'inherit' });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sonaris-wgt-'));
  try {
    stage(work);
    // En Windows la CLI es un .bat y necesita pasar por la consola.
    execSync(`"${cli}" package -t wgt -s "${profile}" -- "${work}"`, { stdio: 'inherit' });
    const built = fs.readdirSync(work).find((name) => name.endsWith('.wgt'));
    if (!built) throw new Error('La CLI de Tizen terminó sin generar el paquete.');
    fs.mkdirSync(path.join(root, 'releases'), { recursive: true });
    const output = path.join(root, 'releases', 'Sonaris-KV.wgt');
    fs.copyFileSync(path.join(work, built), output);
    console.log(`Paquete firmado: ${output}`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

module.exports = { FILES, stage };

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
