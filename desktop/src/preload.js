'use strict';

// Preload mínimo (D179): sandbox ligado, sem Node na página. Expõe só o necessário por contextBridge.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('skinsDesktop', {
  isDesktop: true,
  getAppInfo: () => ipcRenderer.invoke('desktop:getAppInfo'),
  checkForUpdates: () => ipcRenderer.invoke('desktop:checkForUpdates'),
  // Botões da janela (D447): a janela não tem barra de título.
  windowControls: {
    minimize: () => ipcRenderer.invoke('desktop:windowAction', 'minimize'),
    toggleMaximize: () => ipcRenderer.invoke('desktop:windowAction', 'toggleMaximize'),
    close: () => ipcRenderer.invoke('desktop:windowAction', 'close'),
    getState: () => ipcRenderer.invoke('desktop:windowState'),
    onState: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const listener = (_event, state) => callback(state);
      ipcRenderer.on('desktop:windowState', listener);
      return () => ipcRenderer.removeListener('desktop:windowState', listener);
    },
  },
  // Atualização dentro do app (D188). O renderer só envia { action, seq }; nunca uma URL.
  getUpdateState: () => ipcRenderer.invoke('desktop:getUpdateState'),
  respondToUpdate: (action, seq) => ipcRenderer.invoke('desktop:updateRespond', { action, seq }),
  // Telas de início/erro dentro da janela (12.10): o main só atende a página local de carregamento.
  screen: {
    getState: () => ipcRenderer.invoke('desktop:screenState'),
    choose: (id) => ipcRenderer.invoke('desktop:screenChoice', { id }),
    onState: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const listener = (_event, state) => callback(state);
      ipcRenderer.on('desktop:screenState', listener);
      return () => ipcRenderer.removeListener('desktop:screenState', listener);
    },
  },
  // O callback recebe só o estado (nunca o `event` do ipcRenderer). Devolve a função que cancela a inscrição.
  onUpdateState: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('desktop:updateState', listener);
    return () => ipcRenderer.removeListener('desktop:updateState', listener);
  },
});
