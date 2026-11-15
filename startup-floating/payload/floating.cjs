// Native layered-window startup; only a real small HWND is visible during initialization.
function createFloatingStartup() {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const {spawn} = require('node:child_process');
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'rpen-native-startup-'));
  const readyFile = path.join(directory, 'ready');
  const fadeFile = path.join(directory, 'fade');
  const doneFile = path.join(directory, 'done');
  const executable = path.join(directory, 'startup.exe');
  let child, exited = false, disposed = false;
  const clean = () => {
    if (!exited) return;
    for (const name of ['startup.exe','ready','fade','done','done.expanded']) {
      try { fs.unlinkSync(path.join(directory,name)); } catch {}
    }
    try { fs.rmdirSync(directory); } catch {}
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (child && !exited) child.kill();
    clean();
  };
  try {
    fs.writeFileSync(executable, Buffer.from(FLOATING_NATIVE_BASE64, 'base64'), {flag:'wx'});
    child = spawn(executable, ['--parent',String(process.pid),'--ready-file',readyFile,'--fade-file',fadeFile,'--done-file',doneFile], {stdio:'ignore',windowsHide:true});
    child.once('error', error => { console.warn('Native startup unavailable:',error.message); exited=true; clean(); });
    child.once('exit', () => { exited=true; clean(); });
  } catch (error) { console.warn('Native startup unavailable:',error.message); exited=true; clean(); }
  const waitFor = async (file, timeout) => {
    const deadline = Date.now()+timeout;
    while (!exited && !disposed && !fs.existsSync(file) && Date.now()<deadline) await sleep(15);
    return fs.existsSync(file);
  };
  return {
    dispose,
    async reveal(window) {
      window.once('closed',dispose);
      let watchdog;
      const ready = window.webContents.executeJavaScript(`(async () => {
        const deadline = Date.now()+11000;
        while (!globalThis.__RPEN_FLOATING_READY__) {
          if (Date.now()>deadline) return;
          await new Promise(resolve=>setTimeout(resolve,25));
        }
        await globalThis.__RPEN_FLOATING_READY__;
        await document.fonts.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      })()`).catch(error=>console.warn('Startup readiness unavailable:',error.message));
      await Promise.race([ready,new Promise(resolve=>{watchdog=setTimeout(resolve,12000);})]);
      clearTimeout(watchdog);
      if (window.isDestroyed()) { dispose(); return; }
      try {
        if (!exited) { fs.writeFileSync(readyFile,'ready'); await waitFor(doneFile+'.expanded',5000); }
        if (window.isDestroyed()) return;
        // The opaque, ready editor is below the native card; fade only the card.
        window.maximize(); window.setOpacity(1); window.showInactive();
        await sleep(80);
        if (!exited) { fs.writeFileSync(fadeFile,'fade'); await waitFor(doneFile,2500); }
      } catch(error) { console.warn('Native startup transition unavailable:',error.message); }
      finally {
        if (!window.isDestroyed()) { window.setOpacity(1); window.showInactive(); }
        dispose();
      }
    }
  };
}
