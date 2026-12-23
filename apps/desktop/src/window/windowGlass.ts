import type * as Electron from "electron";

const glassWindows = new WeakSet<Electron.BrowserWindow>();

export function isWindowGlassEnabled(window: Electron.BrowserWindow): boolean {
  return glassWindows.has(window);
}

export function setWindowGlassEnabled(
  window: Electron.BrowserWindow,
  enabled: boolean,
  shouldUseDarkColors: boolean,
  platform: NodeJS.Platform,
): void {
  if (platform !== "win32" || window.isDestroyed()) return;
  if (enabled) {
    glassWindows.add(window);
    window.setBackgroundColor("#00000000");
    window.setBackgroundMaterial("acrylic");
    return;
  }
  glassWindows.delete(window);
  window.setBackgroundMaterial("none");
  window.setBackgroundColor(shouldUseDarkColors ? "#000000" : "#ffffff");
}
