const { contextBridge, ipcRenderer } = require('electron');
const INVOKE = new Set(['settings:get', 'settings:set', 'lib:get', 'lib:save', 'media:copy', 'bibles:list', 'bibles:load', 'bibles:import', 'apibible:list', 'apibible:chapter', 'apibible:usage', 'apibible:download', 'apibible:cancel', 'bibles:delete', 'profile:inspect', 'profile:import',
  'dialog:folder', 'dialog:files', 'displays:list', 'output:open', 'output:close', 'remote:info', 'ai:summarize', 'app:info', 'voice:start', 'voice:stop', 'schedule:open', 'schedule:save']);
const SEND = new Set(['output:state', 'output:ready', 'remote:status', 'voice:audio', 'output:video-cmd', 'output:video-state']);
const ON = new Set(['apibible:progress', 'remote:cmd', 'voice:status', 'voice:text', 'output:state', 'output:video-cmd', 'output:video-state', 'import:progress']);
contextBridge.exposeInMainWorld('vf', {
  invoke: (ch, ...a) => INVOKE.has(ch) ? ipcRenderer.invoke(ch, ...a) : Promise.reject(new Error('Blocked channel ' + ch)),
  send: (ch, ...a) => { if (SEND.has(ch)) ipcRenderer.send(ch, ...a); },
  on: (ch, cb) => { if (!ON.has(ch)) return () => {}; const h = (e, ...a) => cb(...a); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h); },
  platform: process.platform
});