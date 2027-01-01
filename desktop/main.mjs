import { app, BrowserWindow, dialog, ipcMain, protocol, session, shell } from 'electron';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { lookup } from '../lookups.mjs';
import { workspaceStore } from './store.mjs';

const home = 'arcana://app/';
const types = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html', '.ttf':'font/ttf', '.json':'application/json' };
const policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: https://*.scryfall.io https://*.scryfall.com; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
protocol.registerSchemesAsPrivileged([{ scheme:'arcana', privileges:{ standard:true, secure:true, supportFetchAPI:true, corsEnabled:true } }]);

async function handle(request) {
  const url = new URL(request.url);
  if (url.host !== 'app') return new Response(null, {status:403});
  if (url.pathname.startsWith('/api/')) {
    try {
      const req = request.body ? Readable.fromWeb(request.body) : [];
      req.method = request.method;
      req.headers = Object.fromEntries(request.headers);
      return Response.json(await lookup(url, req), {headers:{'Cache-Control':'no-store'}});
    } catch (error) {
      return Response.json({
        error: error.message === 'fetch failed' ? 'Cannot connect. Check your internet connection and try again.' : error.message,
        retryAfter: error.retryAfter
      }, {status:error.status || 502});
    }
  }
  const name = url.pathname === '/' ? '/index.html' : url.pathname;
  const type = types[path.extname(name)];
  if (request.method !== 'GET' || !type || !/^\/[\w./-]+$/.test(name) || name.includes('..')) return new Response(null,{status:404});
  try {
    const bytes = await readFile(path.join(app.getAppPath(),'public',name));
    return new Response(bytes,{headers:{'Content-Type':type,'Content-Security-Policy':policy,'X-Content-Type-Options':'nosniff'}});
  } catch { return new Response(null,{status:404}); }
}

let win;
function openWindow() {
  win = new BrowserWindow({
    width:1400, height:920, autoHideMenuBar:true,
    webPreferences:{ preload:path.join(import.meta.dirname,'preload.cjs'), sandbox:true, contextIsolation:true, nodeIntegration:false }
  });
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.setWindowOpenHandler(({url}) => {
    const link = new URL(url);
    if (link.protocol === 'https:' && ['scryfall.com','tagger.scryfall.com','commanderspellbook.com','magic.wizards.com','recommander.cards','www.cardmarket.com'].includes(link.host)) {
      shell.openExternal(link.href);
    }
    return {action:'deny'};
  });
  win.webContents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(win, {
      type:'warning', message:'Some changes could not be saved.', detail:'Stay in Arcana to export a backup before leaving.',
      buttons:['Stay','Discard changes'], defaultId:0, cancelId:0
    });
    if (choice === 1) event.preventDefault();
  });
  win.on('closed', () => { win = null; });
  win.loadURL(home);
}

const installerEvent = process.platform === 'win32' && process.argv[1];
if (['--squirrel-install','--squirrel-updated','--squirrel-uninstall','--squirrel-obsolete'].includes(installerEvent)) {
  if (installerEvent !== '--squirrel-obsolete') {
    const operation = installerEvent === '--squirrel-uninstall' ? '--removeShortcut' : '--createShortcut';
    execFileSync(path.resolve(path.dirname(process.execPath),'..','Update.exe'), [operation,path.basename(process.execPath)], {windowsHide:true});
  }
  app.quit();
} else if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { win?.restore(); win?.focus(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.whenReady().then(start);
}

function start() {
  protocol.handle('arcana', handle);
  session.defaultSession.setPermissionRequestHandler((_, permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  const store = workspaceStore(app.getPath('userData'));
  for (const action of ['read','save']) {
    ipcMain.on('workspace:' + action, (event, value) => {
      try {
        if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== home) throw Error();
        event.returnValue = {ok:true, value:store[action](value)};
      } catch { event.returnValue = {ok:false}; }
    });
  }
  app.on('activate', () => { if (!win) openWindow(); });
  openWindow();
}
