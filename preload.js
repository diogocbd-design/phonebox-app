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
  tasksSet: (t) => ipcRenderer.invoke('tasks:set', t),
  // ilha e rotina (água, olhos, lembretes) e "Arrumar a Área de Trabalho"
  onIsland: (fn) => {
    ipcRenderer.on('island:show', (_e, item) => fn({ kind: 'show', item }));
    ipcRenderer.on('island:hide', () => fn({ kind: 'hide' }));
  },
  islandAction: (id, action) => ipcRenderer.invoke('island:action', id, action),
  islandTest: () => ipcRenderer.invoke('island:test'),
  rotinaGet: () => ipcRenderer.invoke('rotina:get'),
  rotinaSet: (p) => ipcRenderer.invoke('rotina:set', p),
  aguaBebi: (n) => ipcRenderer.invoke('rotina:bebi', n),
  lembreteAdd: (texto, quando) => ipcRenderer.invoke('rotina:lembreteAdd', texto, quando),
  lembreteDel: (id) => ipcRenderer.invoke('rotina:lembreteDel', id),
  desktopScan: () => ipcRenderer.invoke('desktop:scan'),
  desktopApply: () => ipcRenderer.invoke('desktop:apply'),
  desktopUndo: () => ipcRenderer.invoke('desktop:undo')
});
