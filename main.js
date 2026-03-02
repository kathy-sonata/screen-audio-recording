const { app, BrowserWindow, ipcMain, dialog, desktopCapturer, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow;
let tray = null;
let isRecording = false;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 480,
    height: 680,
    resizable: false,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.setMenuBarVisibility(false);

  mainWindow.on('close', (e) => {
    if (isRecording && tray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

ipcMain.handle('get-sources', async () => {
  const sources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 320, height: 180 },
  });

  return sources.map((s) => ({
    id: s.id,
    name: s.name,
    thumbnail: s.thumbnail.toDataURL(),
  }));
});

ipcMain.handle('save-recording', async (event, buffer) => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const defaultName = `recording-${timestamp}.webm`;

  const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
    title: 'Save Recording',
    defaultPath: defaultName,
    filters: [{ name: 'WebM Video', extensions: ['webm'] }],
  });

  if (canceled || !filePath) return { saved: false };

  fs.writeFileSync(filePath, Buffer.from(buffer));
  return { saved: true, filePath };
});

ipcMain.on('recording-status', (event, recording) => {
  isRecording = recording;

  if (recording) {
    createTray();
  } else {
    destroyTray();
  }
});

function createTray() {
  if (tray) return;

  const icon = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAA' +
    'MklEQVQ4T2P8z8BQz0BAwMDAwMDIQCRgYGBgYPj//389AwMDIzEaGBgYGBj+//9fDwBMHRAR' +
    'cNMOFQAAAABJRU5ErkJggg=='
  );

  tray = new Tray(icon);
  tray.setToolTip('Screen Recorder - Recording...');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Show Window',
      click: () => {
        mainWindow.show();
        mainWindow.focus();
      },
    },
    {
      label: 'Stop Recording',
      click: () => {
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('stop-from-tray');
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isRecording = false;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => {
    mainWindow.show();
    mainWindow.focus();
  });
}

function destroyTray() {
  if (tray) {
    tray.destroy();
    tray = null;
  }
}
