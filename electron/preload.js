// Мост между рендерером и main-процессом.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("volna", {
  platform: process.platform,
  /** Нативный диалог выбора папки + список аудиофайлов в ней */
  pickFolder: () => ipcRenderer.invoke("pick-folder"),
  /** Повторное сканирование уже выбранной папки */
  scanFolder: (path) => ipcRenderer.invoke("scan-folder", path),
  /** Теги (название, исполнитель, альбом, длительность, обложка) для файлов */
  getTags: (paths) => ipcRenderer.invoke("get-tags", paths),
  /** Открыть папку файла в проводнике */
  openInExplorer: (path) => ipcRenderer.invoke("open-folder", path),
  /** ---- мини-плеер ---- */
  /** Открыть мини-окно (главное окно скрывается) */
  miniOpen: () => ipcRenderer.invoke("mini-open"),
  /** Команда из мини-плеера: toggle / next / prev / open-full */
  miniCommand: (cmd) => ipcRenderer.send("mini-command", cmd),
  /** Отправить состояние трека в мини-плеер */
  sendMiniState: (state) => ipcRenderer.send("mini-state", state),
  /** Слушать команды из мини-плеера (в главном окне) */
  onRendererCommand: (cb) => {
    const l = (_e, cmd) => cb(cmd);
    ipcRenderer.on("renderer-command", l);
    return () => ipcRenderer.removeListener("renderer-command", l);
  },
  /** Слушать состояние трека (в мини-плеере) */
  onMiniState: (cb) => {
    const l = (_e, s) => cb(s);
    ipcRenderer.on("mini-state", l);
    return () => ipcRenderer.removeListener("mini-state", l);
  },
  /** ---- кастомный titlebar ---- */
  windowControls: (action) => ipcRenderer.send("window-control", action),
  onWindowState: (cb) => {
    const l = (_e, m) => cb(m);
    ipcRenderer.on("window-state", l);
    return () => ipcRenderer.removeListener("window-state", l);
  },
  isMaximized: () => ipcRenderer.invoke("window-is-maximized"),
});
