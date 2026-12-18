import { commercialLicense, licensedBackend } from '../runtime/commercial-license.mjs';
import { readFile, access } from 'node:fs/promises';
import { gpsBackupProvider } from '../runtime/pg-backup.mjs';
import { supervise } from '../runtime/supervisor.mjs';
import { app, BrowserWindow, ipcMain, Tray, Menu, Notification, safeStorage, dialog, shell } from 'electron';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStandaloneHost } from '../runtime/host.mjs';
import { registerUpdater } from './updater.mjs';
import { createDesktopTracking } from './tracking-desktop.mjs';
import { createMobileAccess } from '../runtime/mobile-access.mjs';
import { connectLocalService } from '../runtime/local-rpc.mjs';
import { dpapiStorage } from '../runtime/dpapi-storage.mjs';
import { backupSettings } from '../runtime/backup-settings.mjs';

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
  app
    .whenReady()
    .then(async () => {
      const dataDir = join(app.getPath('userData'), 'data');
      if (
        await access(join(dataDir, 'update-maintenance.json')).then(
          () => true,
          (e) => {
            if (e.code === 'ENOENT') return false;
            throw e;
          },
        )
      )
        throw Error('Atualização coordenada em andamento. Abra o Frota após a conclusão.');
      const pkg = JSON.parse(await readFile(join(app.getAppPath(), 'package.json'), 'utf8'));
      const required = pkg.frotaEdition === 'commercial';
      const storage = process.platform === 'win32' ? dpapiStorage(safeStorage) : safeStorage;
      const remote = await connectLocalService(dataDir, {
        required,
        storage,
        version: pkg.version,
        requireProtected: process.platform === 'win32',
      });
      const tracking = createDesktopTracking({
        dataDir,
        resourceDir: app.isPackaged ? join(process.resourcesPath, 'tracking') : join(here, '../vendor/tracking'),
        storage,
        manageRelay: !remote,
        vpnScript: app.isPackaged
          ? join(process.resourcesPath, 'tracking', 'provision-wireguard.ps1')
          : join(here, '../scripts/provision-wireguard.ps1'),
      });
      const backupDir = join(dataDir, 'backups');
      const backupPrefs = backupSettings(dataDir);
      if (!remote) host = await createStandaloneHost({ dataDir, backupDir, trackingApi: tracking.api });
      const license = remote?.license ?? commercialLicense({ root: dataDir, required, storage });
      const backend = remote?.backend ?? licensedBackend(host.backend, license);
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
      if (!remote)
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
          { gpsBackup: gpsBackupProvider(), external: backupPrefs.destination },
        );
      if (!remote)
        mobileController = createMobileAccess({
          storage,
          dataDir: join(app.getPath('userData'), 'data'),
          distDir: join(here, '../dist'),
          backend,
        });
      const assertSender = (event) => {
        if (
          event.sender !== window?.webContents ||
          event.senderFrame !== event.sender.mainFrame ||
          !event.senderFrame.url.startsWith('file:')
        )
          throw Error('Origem IPC não autorizada.');
      };
      const requireDesktopSession = async (auth) => {
        if (!auth?.sessionId || !auth?.token) throw Error('Entre no Windows para liberar o celular.');
        const session = await backend.validate(auth);
        if (!session?.user?.roles?.includes('admin'))
          throw Error('Somente administradores podem ativar acesso pelo celular.');
      };
      ipcMain.handle('artisys:backup:status', async (e, { auth }) => {
        assertSender(e);
        await requireDesktopSession(auth);
        return remote
          ? remote.control('backup.status', { auth })
          : { external: await backupPrefs.destination(), health: stopSupervisor?.status() };
      });
      ipcMain.handle('artisys:backup:configure', async (e, { auth, clear }) => {
        assertSender(e);
        await requireDesktopSession(auth);
        let external = null;
        if (!clear) {
          const selected = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] });
          if (selected.canceled) return null;
          external = selected.filePaths[0];
        }
        return remote
          ? remote.control('backup.configure', { auth, input: { external } })
          : { external: await backupPrefs.configure(external), health: stopSupervisor?.status() };
      });
      ipcMain.handle('artisys:tracking:relay', async (e, { auth, input }) => {
        assertSender(e);
        await requireDesktopSession(auth);
        if (remote) return remote.control('relay.change', { auth, input });
        await tracking.relay.change(input);
        return tracking.relay.status();
      });
      ipcMain.handle('artisys:tracking:vpn', async (e, { auth, action, input } = {}) => {
        assertSender(e);
        await requireDesktopSession(auth);
        const change = (value) =>
          remote ? remote.control('relay.change', { auth, input: value }) : tracking.relay.change(value);
        if (action === 'remove') {
          const result = await tracking.provisionVpn('remove');
          await change(null);
          return result;
        }
        if (action !== 'install') throw Error('Operação VPN inválida.');
        const status = remote ? await remote.control('relay.status', { auth }) : tracking.relay.status();
        if (status.config) throw Error('Desative o relay existente antes de provisionar uma VPN.');
        const result = await tracking.provisionVpn('install', input);
        try {
          await change(result.relay);
          return result;
        } catch (error) {
          try {
            await tracking.provisionVpn('remove');
          } catch {
            throw Error('Falha no relay e na reversão da VPN. Confira os serviços Windows.');
          }
          throw error;
        }
      });
      app.once('will-quit', () => tracking.relay.stop());
      ipcMain.handle('artisys:tracking:configure', async (e, { auth, input }) => {
        assertSender(e);
        await requireDesktopSession(auth);
        return tracking.configure(input);
      });
      ipcMain.handle('artisys:tracking:service', async (e, { auth, action }) => {
        assertSender(e);
        await requireDesktopSession(auth);
        if (remote && action === 'diagnose') return remote.control('tracking.diagnose', { auth });
        const result = await tracking.serviceControl(action);
        if (remote && action === 'phones') await remote.control('relay.change', { auth, input: null });
        if (remote && action === 'status') return { ...result, relay: await remote.control('relay.status', { auth }) };
        return result;
      });

      for (const name of ['status', 'start', 'newCode', 'stop'])
        ipcMain.handle('artisys:mobile:' + name, async (event, { auth }) => {
          assertSender(event);
          await requireDesktopSession(auth);
          return remote ? remote.control('mobile.' + name, { auth }) : mobileController[name]();
        });
      for (const n of [
        'describe',
        'authState',
        'bootstrap',
        'recover',
        'login',
        'validate',
        'logout',
        'load',
        'action',
      ])
        ipcMain.handle(`artisys:${n}`, (e, p) => {
          assertSender(e);
          return backend[n](p);
        });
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
        managed: !!remote,
        openRelease: (url) => shell.openExternal(url),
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
        tray.setToolTip(remote ? 'ArtiSys Frota · servidor permanente' : 'ArtiSys Frota · monitoramento ativo');
        tray.setContextMenu(
          Menu.buildFromTemplate([
            { label: 'Abrir Frota', click: show },
            {
              label: remote ? 'Sair (servidor continua ativo)' : 'Encerrar monitoramento e sair',
              click: () => app.quit(),
            },
          ]),
        );
        tray.on('double-click', show);
        window.on('close', (e) => {
          if (!stopping && !remote) {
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
    })
    .catch((error) => {
      dialog.showErrorBox('ArtiSys Frota', error.message);
      app.quit();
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
