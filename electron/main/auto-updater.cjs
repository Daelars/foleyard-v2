const { CHANNELS } = require("./ipc-channels.cjs");

const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

let mainWindow = null;

/**
 * `electron-updater` costs roughly half a second to load and nothing needs it
 * until `initAutoUpdater()` runs after the window opens, so it is required on
 * first use instead of at main-process boot.
 */
let updater = null;
function getAutoUpdater() {
  if (!updater) {
    updater = require("electron-updater").autoUpdater;
  }
  return updater;
}

function setUpdateWindow(windowInstance) {
  mainWindow = windowInstance;
}

function initAutoUpdater() {
  const autoUpdater = getAutoUpdater();
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  if (!require("electron").app.isPackaged) {
    return;
  }
  autoUpdater.on("update-available", (info) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(CHANNELS["desktop:update-available"], {
        version: info.version,
        releaseDate: info.releaseDate,
      });
    }
  });

  autoUpdater.on("update-not-available", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(CHANNELS["desktop:update-not-available"]);
    }
  });

  autoUpdater.on("download-progress", (progress) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(CHANNELS["desktop:update-download-progress"], {
        percent: progress.percent,
        bytesPerSecond: progress.bytesPerSecond,
        transferred: progress.transferred,
        total: progress.total,
      });
    }
  });

  autoUpdater.on("update-downloaded", (info) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(CHANNELS["desktop:update-ready"], {
        version: info.version,
        releaseDate: info.releaseDate,
      });
    }
  });

  autoUpdater.on("error", (error) => {
    if (isNoPublishedReleaseError(error)) {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(CHANNELS["desktop:update-not-available"]);
      }
      return;
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(CHANNELS["desktop:update-error"], {
        message: error.message,
      });
    }
  });

  checkForUpdates();
  setInterval(checkForUpdates, UPDATE_CHECK_INTERVAL_MS);
}

function isNoPublishedReleaseError(error) {
  const message = error instanceof Error ? error.message : String(error);

  return (
    message.includes("Unable to find latest version on GitHub") ||
    message.includes("No published versions on GitHub") ||
    message.includes("please ensure a production release exists")
  );
}

function checkForUpdates() {
  try {
    getAutoUpdater().checkForUpdates().catch(() => {});
  } catch {}
}

function quitAndInstall() {
  getAutoUpdater().quitAndInstall();
}

function simulateUpdate() {
  // Defense in depth alongside the ipc.cjs registration gate: the simulator
  // is dev-only and must never emit fake update events in the packaged app.
  if (require("electron").app.isPackaged) {
    return;
  }

  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  mainWindow.webContents.send(CHANNELS["desktop:update-available"], {
    version: "0.2.0-dev",
    releaseDate: new Date().toISOString(),
  });

  setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    mainWindow.webContents.send(CHANNELS["desktop:update-download-progress"], {
      percent: 25,
      bytesPerSecond: 1024000,
      transferred: 256000,
      total: 1024000,
    });
  }, 500);

  setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    mainWindow.webContents.send(CHANNELS["desktop:update-download-progress"], {
      percent: 60,
      bytesPerSecond: 1024000,
      transferred: 614400,
      total: 1024000,
    });
  }, 1000);

  setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    mainWindow.webContents.send(CHANNELS["desktop:update-download-progress"], {
      percent: 100,
      bytesPerSecond: 1024000,
      transferred: 1024000,
      total: 1024000,
    });
  }, 1500);

  setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    mainWindow.webContents.send(CHANNELS["desktop:update-ready"], {
      version: "0.2.0-dev",
      releaseDate: new Date().toISOString(),
    });
  }, 2000);
}

module.exports = {
  initAutoUpdater,
  setUpdateWindow,
  checkForUpdates,
  quitAndInstall,
  simulateUpdate,
};
