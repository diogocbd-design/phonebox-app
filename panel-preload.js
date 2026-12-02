// Preload da janela do painel compacto: expõe só o que os botões da barra usam (renderer/panel.js).
// A preload completa (preload.js) fica só no deck e no editor, que precisam executar ações.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deck', {
  switchView: (v) => ipcRenderer.invoke('view:switch', v),
  panelReload: () => ipcRenderer.invoke('panel:reload'),
  panelSettings: () => ipcRenderer.invoke('panel:settings'),
  panelHide: () => ipcRenderer.invoke('panel:hide')
});
