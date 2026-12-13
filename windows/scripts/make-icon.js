// Renders assets/icon.png (512x512) from Royal Pebble's app icon, the C3b art
// (the store icon and the Android launcher icon), drawn by tools/store/icon_c.js.
// Run with: npm run icon (needs a display; on Linux use xvfb-run). The PNG is
// committed, so this only runs when the art changes.
const {app, BrowserWindow} = require('electron');
const fs = require('fs');
const path = require('path');
const {svg, C3B} = require('../../tools/store/icon_c.js');

const PX = 512;
const html = `<!doctype html><html><head><style>html,body{margin:0;width:${PX}px;height:${PX}px;background:transparent}
svg{display:block}</style></head><body>${svg(C3B, PX)}</body></html>`;

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({width: PX, height: PX, show: false, transparent: true, frame: false,
    webPreferences: {offscreen: true}});
  const tmp = path.join(app.getPath('temp'), 'royal-pebble-icon.html');
  fs.writeFileSync(tmp, html);
  await win.loadFile(tmp);
  await new Promise((r) => setTimeout(r, 800));
  const img = await win.webContents.capturePage({x: 0, y: 0, width: PX, height: PX});
  fs.writeFileSync(path.join(__dirname, '..', 'assets', 'icon.png'), img.resize({width: PX, height: PX}).toPNG());
  fs.unlinkSync(tmp);
  app.quit();
});
