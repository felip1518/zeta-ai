import type { BrowserWindow } from "electron";

export function restoreRendererFocus(mainWindow: BrowserWindow) {
  setImmediate(() => {
    if (mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return;

    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();

    mainWindow.focus();
    mainWindow.webContents.focus();
  });
}
