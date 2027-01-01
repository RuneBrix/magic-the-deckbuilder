const { contextBridge, ipcRenderer } = require('electron');
function workspace(channel, value) {
  const result = ipcRenderer.sendSync(channel, value);
  if (!result.ok) throw Error('Workspace unavailable');
  return result.value;
}
contextBridge.exposeInMainWorld('arcana', {
  readWorkspace: () => workspace('workspace:read'),
  saveWorkspace: value => workspace('workspace:save', value)
});
