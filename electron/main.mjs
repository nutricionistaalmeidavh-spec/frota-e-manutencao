import { commercialLicense, licensedBackend } from '../runtime/commercial-license.mjs';
import { readFile } from 'node:fs/promises';
import { supervise } from '../runtime/supervisor.mjs';
import { app, BrowserWindow, ipcMain, Tray, Menu, Notification, safeStorage } from 'electron';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStandaloneHost } from '../runtime/host.mjs';
import { registerUpdater } from './updater.mjs';
import { createDesktopTracking } from './tracking-desktop.mjs';
import { createMobileAccess } from '../runtime/mobile-access.mjs';

const here = dirname(fileURLToPath(import.meta.url));
let host;
let window;
let mobileController;
let tray,
  stopping = false,
  stopSupervisor;
function show() {
  if (window && !window.isDestroyed()) {
    window.restore();
    window.show();
    window.focus();
  }
}
if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(async () => {
    const dataDir = join(app.getPath('userData'), 'data');
    const tracking = createDesktopTracking({
      dataDir,
      resourceDir: app.isPackaged ? join(process.resourcesPath, 'tracking') : join(here, '../vendor/tracking'),
    });
    const backupDir = join(dataDir, 'backups');
    host = await createStandaloneHost({ dataDir, backupDir, trackingApi: tracking.api });
    const pkg = JSON.parse(await readFile(join(app.getAppPath(), 'package.json'), 'utf8'));
    const license = commercialLicense({
      root: dataDir,
      required: pkg.frotaEdition === 'commercial',
      storage: safeStorage,
    });
    const backend = licensedBackend(host.backend, license);
    if (license.required) {
      for (const method of ['status', 'activate'])
        ipcMain.handle('artisys:license:' + method, (event, input) => {
          if (
            event.sender !== window?.webContents ||
            event.senderFrame !== event.sender.mainFrame ||
            !event.senderFrame.url.startsWith('file:')
          )
            throw Error('Ative no computador principal.');
          return license[method](input);
        });
    }
    let lastNotice = 0;
    stopSupervisor = supervise(
      host,
      backupDir,
      (body) => {
        if (Date.now() - lastNotice > 300000 && Notification.isSupported()) {
          lastNotice = Date.now();
          new Notification({ title: 'ArtiSys Frota', body }).show();
        }
      },
      tracking.getConfig,
    );
    mobileController = createMobileAccess({
      storage: safeStorage,
      dataDir: join(app.getPath('userData'), 'data'),
      distDir: join(here, '../dist'),
      backend,
    });
    const requireDesktopSession = async (auth) => {
      if (!auth?.sessionId || !auth?.token) throw Error('Entre no Windows para liberar o celular.');
      const session = await backend.validate(auth);
      if (!session?.user?.roles?.includes('admin'))
        throw Error('Somente administradores podem ativar acesso pelo celular.');
    };
    ipcMain.handle('artisys:tracking:relay', async (_e, { auth, input }) => {
      await requireDesktopSession(auth);
      await tracking.relay.change(input);
      return tracking.relay.status();
    });
    app.once('will-quit', () => tracking.relay.stop());
    ipcMain.handle('artisys:tracking:configure', async (_e, { auth, input }) => {
      await requireDesktopSession(auth);
      return tracking.configure(input);
    });
    ipcMain.handle('artisys:tracking:service', async (_e, { auth, action }) => {
      await requireDesktopSession(auth);
      return tracking.serviceControl(action);
    });

    for (const name of ['status', 'start', 'newCode', 'stop'])
      ipcMain.handle('artisys:mobile:' + name, async (_event, { auth }) => {
        await requireDesktopSession(auth);
        return mobileController[name]();
      });
    for (const n of ['describe', 'authState', 'bootstrap', 'recover', 'login', 'validate', 'logout', 'load', 'action'])
      ipcMain.handle(`artisys:${n}`, (_e, p) => backend[n](p));
    window = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 1024,
      minHeight: 680,
      show: false,
      webPreferences: {
        additionalArguments: license.required ? ['--frota-commercial'] : [],
        preload: join(here, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    await registerUpdater({
      app,
      ipcMain,
      getWindow: () => window,
      prepareInstall: async () => {
        if (!host) throw new Error('Banco de dados indisponivel');
        await mobileController?.stop();
        await host.recovery.createBackup({ id: 'before-update-' + Date.now() });
        // Keep the connection usable if UAC is cancelled. Shutdown owns close().
      },
    });
    if (process.platform === 'win32') {
      const icon = await app.getFileIcon(process.execPath, { size: 'small' });
      tray = new Tray(icon);
      tray.setToolTip('ArtiSys Frota · monitoramento ativo');
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Abrir Frota', click: show },
          { label: 'Encerrar monitoramento e sair', click: () => app.quit() },
        ]),
      );
      tray.on('double-click', show);
      window.on('close', (e) => {
        if (!stopping) {
          e.preventDefault();
          window.hide();
        }
      });
      app.on('before-quit-for-update', () => {
        stopping = true;
      });
    }
    window.once('ready-to-show', show);
    await window.loadFile(join(here, '../dist/index.html'));
  });
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('second-instance', show);
app.on('before-quit', (e) => {
  if (stopping) return;
  stopping = true;
  stopSupervisor?.();
  if (host) {
    e.preventDefault();
    Promise.allSettled([mobileController?.stop(), host.close()]).then(() => app.quit());
  }
});
