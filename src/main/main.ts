import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from "electron";
import path from "node:path";
import { registerIpc } from "./ipc";
import { restoreRendererFocus } from "./window-focus";

// ── Zeta AI Desktop ───────────────────────────────────────────────────
// Copyright (c) 2026 Felip Souza (Zeta)
// SPDX-License-Identifier: MIT
// GitHub: https://github.com/felip1518
// YouTube: https://www.youtube.com/@felip-souza1
// ──────────────────────────────────────────────────────────────────────

let mainWindow: BrowserWindow | null = null;
let shutdownOpenClaude: (() => void) | null = null;
const MIN_ZOOM_LEVEL = -4;
const MAX_ZOOM_LEVEL = 4;

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
}

if (process.platform === "win32") {
  app.setAppUserModelId("br.zeta.ai.desktop");
}

function clampZoomLevel(value: number) {
  return Math.max(MIN_ZOOM_LEVEL, Math.min(MAX_ZOOM_LEVEL, value));
}

function adjustZoom(delta: number) {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return;
  const current = mainWindow.webContents.getZoomLevel();
  mainWindow.webContents.setZoomLevel(clampZoomLevel(current + delta));
}

function resetZoom() {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return;
  mainWindow.webContents.setZoomLevel(0);
}

function createApplicationMenu() {
  const template: MenuItemConstructorOptions[] = [
    {
      label: "View",
      submenu: [
        {
          label: "Zoom In",
          accelerator: "Ctrl+=",
          click: () => adjustZoom(0.5)
        },
        {
          label: "Zoom Out",
          accelerator: "Ctrl+-",
          click: () => adjustZoom(-0.5)
        },
        {
          label: "Actual Size",
          accelerator: "Ctrl+0",
          click: resetZoom
        },
        { type: "separator" },
        {
          label: "Toggle Developer Tools",
          accelerator: "F12",
          click: () => mainWindow?.webContents.toggleDevTools()
        }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  createApplicationMenu();

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: "#080b12",
    title: "Zeta AI Desktop",
    icon: path.join(__dirname, "../../build/icon.ico"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      sandbox: false
    }
  });

  const ipcLifecycle = registerIpc(mainWindow);
  shutdownOpenClaude = ipcLifecycle.shutdown;

  mainWindow.webContents.on("preload-error", (_event, preloadPath, error) => {
    console.error("[preload-error]", preloadPath, error);
  });

  mainWindow.once("ready-to-show", () => {
    if (mainWindow) restoreRendererFocus(mainWindow);
  });

  mainWindow.webContents.on("did-finish-load", () => {
    if (mainWindow) restoreRendererFocus(mainWindow);
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

  // Habilita menu de contexto (botao direito) com copiar/colar/recortar
  mainWindow.webContents.on("context-menu", (_event, params) => {
    const { editFlags } = params;
    const template: MenuItemConstructorOptions[] = [];

    if (params.selectionText) {
      template.push({
        label: "Copiar",
        accelerator: "Ctrl+C",
        role: "copy",
        enabled: editFlags.canCopy
      });
    }

    if (editFlags.canPaste) {
      template.push({
        label: "Colar",
        accelerator: "Ctrl+V",
        role: "paste",
        enabled: editFlags.canPaste
      });
    }

    if (params.isEditable && params.selectionText) {
      template.push({
        label: "Recortar",
        accelerator: "Ctrl+X",
        role: "cut",
        enabled: editFlags.canCut
      });
      template.push({ type: "separator" });
      template.push({
        label: "Selecionar tudo",
        accelerator: "Ctrl+A",
        role: "selectAll"
      });
    }

    if (template.length > 0) {
      Menu.buildFromTemplate(template).popup();
    }
  });
  mainWindow.webContents.on("will-navigate", (event) => {
    event.preventDefault();
  });

  mainWindow.webContents.on("before-input-event", (_event, input) => {
    if (input.type !== "keyDown") return;

    if (input.control && !input.alt && !input.meta) {
      if (input.key === "+" || input.key === "=") {
        _event.preventDefault();
        adjustZoom(0.5);
        return;
      }
      if (input.key === "-") {
        _event.preventDefault();
        adjustZoom(-0.5);
        return;
      }
      if (input.key === "0") {
        _event.preventDefault();
        resetZoom();
        return;
      }
    }

    if (input.key === "F12" || (input.control && input.shift && input.key.toLowerCase() === "i")) {
      mainWindow?.webContents.toggleDevTools();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  mainWindow.on("close", () => {
    try {
      shutdownOpenClaude?.();
      shutdownOpenClaude = null;
    } catch (error) {
      console.error("[shutdown-error]", error);
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;

  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
}

app.on("second-instance", () => {
  if (!mainWindow) return;
  restoreRendererFocus(mainWindow);
});

app.whenReady().then(() => {
  if (gotTheLock) createWindow();
});

app.on("before-quit", () => {
  try {
    shutdownOpenClaude?.();
  } catch (error) {
    console.error("[shutdown-error]", error);
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0 && gotTheLock) createWindow();
});
