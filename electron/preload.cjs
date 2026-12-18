const { contextBridge, ipcRenderer } = require('electron');
const names = ['describe', 'authState', 'bootstrap', 'recover', 'login', 'validate', 'logout', 'load', 'action'];
const backend = Object.fromEntries(names.map((n) => [n, (p) => ipcRenderer.invoke(`artisys:${n}`, p)]));
const updates = Object.freeze({
  status: () => ipcRenderer.invoke('artisys:update:status'),
  check: () => ipcRenderer.invoke('artisys:update:check'),
  release: () => ipcRenderer.invoke('artisys:update:release'),
  download: () => ipcRenderer.invoke('artisys:update:download'),
  install: () => ipcRenderer.invoke('artisys:update:install'),
  onStatus: (callback) => {
    if (typeof callback !== 'function') throw new TypeError('callback obrigatorio');
    const handler = (_event, status) => callback(status);
    ipcRenderer.on('artisys:update:status', handler);
    return () => ipcRenderer.removeListener('artisys:update:status', handler);
  },
});
const mobile = Object.freeze(
  Object.fromEntries(
    ['status', 'start', 'newCode', 'stop'].map((name) => [
      name,
      (auth) => ipcRenderer.invoke('artisys:mobile:' + name, { auth }),
    ]),
  ),
);
const backups = Object.freeze({
  status: (auth) => ipcRenderer.invoke('artisys:backup:status', { auth }),
  configure: (auth, clear = false) => ipcRenderer.invoke('artisys:backup:configure', { auth, clear }),
});
const tracking = Object.freeze({
  commissioned: false,
  vpn: (auth, action, input) => ipcRenderer.invoke('artisys:tracking:vpn', { auth, action, input }),
  relay: (auth, input) => ipcRenderer.invoke('artisys:tracking:relay', { auth, input }),
  configure: (auth, input) => ipcRenderer.invoke('artisys:tracking:configure', { auth, input }),
  service: (auth, action) => ipcRenderer.invoke('artisys:tracking:service', { auth, action }),
});
const license = process.argv.includes('--frota-commercial')
  ? Object.freeze({
      status: () => ipcRenderer.invoke('artisys:license:status'),
      activate: (input) => ipcRenderer.invoke('artisys:license:activate', input),
    })
  : null;
contextBridge.exposeInMainWorld('artisys', Object.freeze({ ...backend, license, updates, mobile, tracking, backups }));
