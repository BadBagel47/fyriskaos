// Bake the light of the whole map (F-071): what the sun, the sky, the lamps
// and the lit windows give at every place. Run it again when the map, the
// houses or the landmarks change (tests/light.mjs says when):
//
//     node tools/bake_light.cjs        (needs Playwright, Python, numpy, Pillow)
//
// This part opens the game, builds every piece of the city and notes how high
// everything is; tools/bake_light.py does the light and writes models/light/.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.webp': 'image/webp' };

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'light-'));
  const server = http.createServer((q, r) => {
    const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end();
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 200, height: 100 } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.exposeFunction('save', (name, b64) => fs.appendFileSync(path.join(work, name), Buffer.from(b64, 'base64')));
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html?q=low`);
  await page.waitForFunction(() => window.__fyriskaos, null, { timeout: 60000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__fyriskaos.modelsReady, null, { timeout: 90000 });
  const info = await page.evaluate(async () => {
    const { game, renderer: R } = window.__fyriskaos;
    R.frame = () => {}; // no drawing meanwhile
    const map = game.map;
    const N = 3; // squares per metre
    const [w, h] = [map.width * N, map.height * N];
    const houses = new Uint16Array(w * h); // height in cm
    const trees = new Uint16Array(w * h);
    // Draw one triangle's height into a field.
    const tri = (F, a, b, c) => {
      const x0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) * N - 0.5));
      const x1 = Math.min(w - 1, Math.floor(Math.max(a[0], b[0], c[0]) * N - 0.5));
      const z0 = Math.max(0, Math.ceil(Math.min(a[2], b[2], c[2]) * N - 0.5));
      const z1 = Math.min(h - 1, Math.floor(Math.max(a[2], b[2], c[2]) * N - 0.5));
      const area = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
      if (Math.abs(area) < 1e-6) return;
      for (let j = z0; j <= z1; j++)
        for (let i = x0; i <= x1; i++) {
          const x = (i + 0.5) / N;
          const z = (j + 0.5) / N;
          const u = ((x - a[0]) * (c[2] - a[2]) - (z - a[2]) * (c[0] - a[0])) / area;
          const v = ((b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0])) / area;
          if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
          const y = Math.round((a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1])) * 100);
          if (y > F[j * w + i]) F[j * w + i] = y;
        }
    };
    const lights = [];
    const seen = new WeakSet();
    const take = (o, tree) => {
      if (!o.isMesh || seen.has(o)) return;
      seen.add(o);
      const g = o.geometry;
      const P = g.attributes.position;
      const ix = g.index;
      if (g.attributes.lit) {
        // Lit windows, shop windows and signs: place, way out, size, strength.
        for (let k = 0; k < o.count; k++) {
          const s = g.attributes.lit.getX(k);
          if (!s) continue;
          const m = o.instanceMatrix.array.subarray(k * 16, k * 16 + 16);
          lights.push(m[12], m[13], m[14], m[8], m[10], Math.hypot(m[0], m[2]) * m[5], s);
        }
        return;
      }
      if (!o.userData.solid) return;
      const n = ix ? ix.count : P.count;
      const put = (M) => {
        const at = (k) => {
          const i = ix ? ix.getX(k) : k;
          const [x, y, z] = [P.getX(i), P.getY(i), P.getZ(i)];
          return M ? [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]] : [x, y, z];
        };
        for (let k = 0; k < n; k += 3) tri(tree ? trees : houses, at(k), at(k + 1), at(k + 2));
      };
      if (o.isInstancedMesh) for (let k = 0; k < o.count; k++) put(o.instanceMatrix.array.subarray(k * 16, k * 16 + 16));
      else put(null);
    };
    for (const o of R.landmarks.group.children) take(o, false);
    for (let z = 100; z < map.height + 100; z += 200)
      for (let x = 100; x < map.width + 100; x += 200) {
        R.city.update(x, z, Infinity);
        for (const o of R.city.group.children) take(o, !!o.userData.tree);
      }
    const send = async (name, arr) => {
      const bytes = new Uint8Array(arr.buffer);
      const step = 3 << 20;
      for (let i = 0; i < bytes.length; i += step) {
        const part = bytes.subarray(i, i + step);
        let s = '';
        for (let k = 0; k < part.length; k += 32768) s += String.fromCharCode(...part.subarray(k, k + 32768));
        await window.save(name, btoa(s));
      }
    };
    await send('houses.u16', houses);
    await send('trees.u16', trees);
    await send('windows.f32', new Float32Array(lights));
    await send('lamps.f32', new Float32Array(map.lamps.flatMap((l) => [l.x + (l.ax || 0) * 1.12, l.y + (l.ay || 0) * 1.12])));
    return { width: map.width, height: map.height, per: N, sun: R.sun, windows: lights.length / 7, lamps: map.lamps.length };
  });
  await browser.close();
  server.close();
  fs.writeFileSync(path.join(work, 'info.json'), JSON.stringify(info));
  console.log(JSON.stringify(info));
  execFileSync('python3', [path.join(__dirname, 'bake_light.py'), work], { stdio: 'inherit' });
  if (!process.env.KEEP) fs.rmSync(work, { recursive: true });
  else console.log(work);
})();
