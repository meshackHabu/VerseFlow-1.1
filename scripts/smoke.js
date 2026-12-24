// Headless smoke test: boots the real app, loads a synthetic EasyWorship profile, exercises the UI, and saves screenshots.
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path'), fs = require('fs');
process.argv.push('--smoke');
const out = process.env.SMOKE_OUT || '/tmp/smoke';
fs.mkdirSync(out, { recursive: true });
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'vf-ud-')));
require('../main.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
app.whenReady().then(async () => {
  await wait(2500);
  const win = BrowserWindow.getAllWindows().find(w => !w.getTitle().includes('Output')) || BrowserWindow.getAllWindows()[0];
  const wc = win.webContents;
  const errors = []; wc.on('console-message', (e, level, msg, line, src) => { if (level >= 2) errors.push(msg + ' @' + path.basename(src) + ':' + line); });
  const run = code => wc.executeJavaScript(code);
  const shot = async name => { const img = await wc.capturePage(); fs.writeFileSync(path.join(out, name + '.png'), img.toPNG()); };
  const steps = require(process.env.SMOKE_STEPS || path.join(__dirname, 'smoke-steps.js'));
  try { await steps({ run, shot, wait, win, errors, out }); } catch (e) { console.log('SMOKE FAILED:', e && e.stack || e); errors.push('exception: ' + e); }
  console.log('CONSOLE ERRORS:', JSON.stringify(errors));
  app.exit(errors.length ? 1 : 0);
});
