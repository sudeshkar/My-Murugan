// npx electron tools/shot.cjs --subject=peacock|murugan|vfx|all --out=shots/x.png --shots=cam:mode:time:fan:action,...
// shows: --subject=shows --size=300 --shots=kavadi:white:1/3/5,kite:dark:2/4[:stopAt]
// cams: front side back three face head
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
const arg = (k, d) => (process.argv.find(a => a.startsWith(`--${k}=`)) || `--${k}=${d}`).split('=').slice(1).join('=');
const subject = arg('subject', 'all'), out = path.resolve(arg('out', `shots/${subject}.png`));
const shots = arg('shots', 'front:idle:1:0,three:idle:1:1,side:walk:1.3:0').split(',');
app.setPath('userData', path.join(require('os').tmpdir(), `murugan-shot-${process.pid}`));
const fail = m => { console.error('FAIL', m); app.exit(1); };
const limit = +arg('limit', 50);
setTimeout(() => fail(`timeout after ${limit}s`), limit * 1000);
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  w.webContents.on('console-message', e => { if (!/Security Warning/.test(e.message)) console.log('[page]', e.message); });
  try {
    await w.loadFile(path.join(__dirname, '../src/stage.html'));
    const r = await w.webContents.executeJavaScript(`(async()=>{for(let i=0;i<100&&!window.renderSheet;i++)await new Promise(r=>setTimeout(r,50));try{return await ${{ shows: 'renderShows', check: 'checkShows' }[subject] || 'renderSheet'}(${JSON.stringify(subject === 'shows' || subject === 'check' ? { rows: shots, size: +arg('size', 300), stage: arg('stage', 'spots') } : { subject, shots })})}catch(e){return {error:String(e.stack||e)}}})()`);
    if (r.error) return fail(r.error);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(r.png.split(',')[1], 'base64'));
    console.log(JSON.stringify(r.stats)); console.log('wrote', out); app.exit(0);
  } catch (e) { fail(e.stack || e); }
});
