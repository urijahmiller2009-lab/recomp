// The only thing the Recomp page can ask the Mac app to do: save today's totals.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('recompDesktop', {
  writeToday: (snap) => ipcRenderer.send('recomp:today', snap),
});
