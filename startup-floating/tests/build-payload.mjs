// Generates exact-match payloads without writing to the official application.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = process.argv[2];
if (!app) throw Error('Usage: node tests/build-payload.mjs OFFICIAL_RESOURCES_APP');
const packageInfo = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8'));
if (packageInfo.name !== 'rpe-next' || packageInfo.version !== '0.14.1' || packageInfo.main !== 'desktop/main.cjs') throw Error('Official rpe-next 0.14.1 resources/app required');
// Exact replacement checks below also reject incompatible sources; this does not authenticate a downloaded host.
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const native = fs.readFileSync(path.join(base, 'payload/native-startup.exe'));
const helper = 'const FLOATING_NATIVE_BASE64 = ' + JSON.stringify(native.toString('base64')) + ';\n' + fs.readFileSync(path.join(base, 'payload/floating.cjs'), 'utf8');
const files = [
  { path: 'desktop/main.cjs', operations: [
    { old: "const origin = 'rpe://app';", new: helper + "\nconst origin = 'rpe://app';" },
    { old: '  app.whenReady().then(async () => {', new: '  let floatingStartup;\n  app.whenReady().then(async () => {\n    if (!smoke) floatingStartup = createFloatingStartup();' },
    { old: "    } else { mainWindow.maximize(); mainWindow.show(); }\n  }).catch(error => { console.error(error);", new: "    } else { await floatingStartup.reveal(mainWindow); }\n  }).catch(error => { floatingStartup?.dispose(); console.error(error);" }
  ] },
  { path: 'src/ui/app.mjs', operations: [
    { old: 'mods=new ModManager(modEditor,{notify,invalidate});', new: 'mods=new ModManager(modEditor,{notify,invalidate});\n// RPEN++ floating startup: settle skin and mod initialization before revealing the desktop window.\nwindow.__RPEN_FLOATING_READY__ = Promise.allSettled([editorSkins.ready, noteSkins.ready, mods.ready]);' }
  ] }
];
for (const file of files) {
  const source = fs.readFileSync(path.join(app, file.path));
  file.originalSha256 = sha(source);
  let text = source.toString('utf8');
  for (const op of file.operations) {
    if (source.includes(Buffer.from('\r\n'))) { op.old = op.old.replace(/\r?\n/g, '\r\n'); op.new = op.new.replace(/\r?\n/g, '\r\n'); }
    if (text.split(op.old).length !== 2) throw Error('Exact match failed: ' + file.path + ' / ' + op.old.slice(0, 90));
    text = text.replace(op.old, op.new);
  }
  file.patchedSha256 = sha(Buffer.from(text));
}
const identity = ['package.json', 'index.html'].map(p => ({ path: p, sha256: sha(fs.readFileSync(path.join(app, p))) }));
fs.writeFileSync(path.join(base, 'payload/patch.json'), JSON.stringify({ schema: 1, patchId: 'rpen-startup-floating-0.14.1-v3.1', version: '0.14.1', identity, files }, null, 2) + '\n');
console.log(JSON.stringify({ identity, files: files.map(({operations, ...file}) => file) }, null, 2));
