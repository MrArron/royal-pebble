'use strict';
// The only things the window can ask the main process for.
const {contextBridge, ipcRenderer} = require('electron');

async function call(name, ...args) {
  const r = await ipcRenderer.invoke(name, ...args);
  if (!r.ok) {
    throw new Error(r.error);
  }
  return r.value;
}

contextBridge.exposeInMainWorld('pw', {
  state: () => call('state'),
  ships: () => call('ships'),
  sailings: (shipCode) => call('sailings', shipCode),
  ports: (shipCode, sailDate) => call('ports', shipCode, sailDate),
  cabins: (q) => call('cabins', q),
  categories: () => call('categories'),
  products: (shipCode, sailDate, category, dayNumber) => call('products', shipCode, sailDate, category, dayNumber),
  cruiseData: (shipCode, sailDate, withLogin) => call('cruiseData', shipCode, sailDate, withLogin),
  saveCruiseData: () => call('saveCruiseData'),
  copyCruiseData: () => call('copyCruiseData'),
  signIn: (email, password, remember) => call('signIn', email, password, remember),
  setRemember: (remember) => call('setRemember', remember),
  forgetLogin: () => call('forgetLogin'),
  addWatch: (w) => call('addWatch', w),
  updateWatch: (id, changes) => call('updateWatch', id, changes),
  deleteWatch: (id) => call('deleteWatch', id),
  checkNow: (ids) => call('checkNow', ids),
  saveSettings: (s) => call('saveSettings', s),
  testNotification: () => call('testNotification'),
  openLink: (w) => call('openLink', w),
  openDataFolder: () => call('openDataFolder'),
  copyLog: () => call('copyLog'),
  openLog: () => call('openLog'),
  checkUpdate: () => call('checkUpdate'),
  installUpdate: () => call('installUpdate'),
  openReleasePage: () => call('openReleasePage'),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  onProgress: (fn) => ipcRenderer.on('progress', (_e, p) => fn(p))
});
