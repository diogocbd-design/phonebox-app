const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('deck', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (c) => ipcRenderer.invoke('config:save', c),
  onConfig: (fn) => ipcRenderer.on('config:changed', (_e, c) => fn(c)),
  run: (action) => ipcRenderer.invoke('action:run', action),
  openEditor: () => ipcRenderer.invoke('editor:open'),
  hide: () => ipcRenderer.invoke('deck:hide'),
  show: () => ipcRenderer.invoke('deck:show'),
  pickIcon: () => ipcRenderer.invoke('dialog:pickIcon'),
  pickFile: (kind) => ipcRenderer.invoke('dialog:pickFile', kind),
  iconFromFile: (p) => ipcRenderer.invoke('icon:fromFile', p),
  pathForFile: (file) => webUtils.getPathForFile(file),
  importList: () => ipcRenderer.invoke('import:list'),
  importLoad: (id) => ipcRenderer.invoke('import:load', id),
  exportConfig: () => ipcRenderer.invoke('config:export'),
  importBackup: () => ipcRenderer.invoke('config:importFile'),
  switchView: (v) => ipcRenderer.invoke('view:switch', v),
  panelReload: () => ipcRenderer.invoke('panel:reload'),
  panelSettings: () => ipcRenderer.invoke('panel:settings'),
  panelHide: () => ipcRenderer.invoke('panel:hide'),
  tasksGet: () => ipcRenderer.invoke('tasks:get'),
  tasksSet: (t) => ipcRenderer.invoke('tasks:set', t)
});
