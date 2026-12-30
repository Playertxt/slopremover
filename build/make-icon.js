// Renders the Slopremover icon with Electron and writes build/icon.png + src/assets/icon.png.
// Run with: npm run icons
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const html = `<!doctype html><html><body style="margin:0;background:transparent">
<canvas id="c" width="512" height="512"></canvas>
<script>
const c = document.getElementById('c'), x = c.getContext('2d');
function rr(X,Y,W,H,R){x.beginPath();x.moveTo(X+R,Y);x.arcTo(X+W,Y,X+W,Y+H,R);x.arcTo(X+W,Y+H,X,Y+H,R);x.arcTo(X,Y+H,X,Y,R);x.arcTo(X,Y,X+W,Y,R);x.closePath();}
rr(28,28,456,456,96);
let g = x.createLinearGradient(28,28,484,484); g.addColorStop(0,'#1a4f4a'); g.addColorStop(1,'#0d2428'); x.fillStyle=g; x.fill();
x.save(); rr(28,28,456,456,96); x.clip();
x.fillStyle='rgba(255,255,255,.06)'; x.beginPath(); x.arc(140,80,220,0,Math.PI*2); x.fill();
x.restore();
// clinic cross / scraper mark
x.fillStyle='#e8c36a';
rr(226,118,60,276,16); x.fill();
rr(118,226,276,60,16); x.fill();
// pulse cut through the cross
x.strokeStyle='#f4efe4'; x.lineWidth=18; x.lineJoin='round'; x.lineCap='round';
x.beginPath(); x.moveTo(96,268); x.lineTo(168,268); x.lineTo(206,196); x.lineTo(258,332); x.lineTo(300,236); x.lineTo(340,268); x.lineTo(416,268); x.stroke();
</script></body></html>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, transparent: true, frame: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
  await new Promise((r) => setTimeout(r, 400));
  const dataUrl = await win.webContents.executeJavaScript('document.getElementById("c").toDataURL("image/png")');
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
  const root = path.join(__dirname, '..');
  fs.mkdirSync(path.join(root, 'src', 'assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'build', 'icon.png'), buf);
  fs.writeFileSync(path.join(root, 'src', 'assets', 'icon.png'), buf);
  console.log('icon written', buf.length, 'bytes');
  app.quit();
});
