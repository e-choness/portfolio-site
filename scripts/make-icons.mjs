// Draws the EchoOS icon and writes every size the site uses:
//   assets/images/icons/app-{192,512}.png, app-maskable-512.png, assets/favicon.ico
//
//   node scripts/make-icons.mjs [outDir]     (outDir: write everything there instead)
//
// The icon is the brand square from the menu bar and boot screen, echoed twice
// behind itself like a stack of windows. It is laid out on a 32-unit grid, so
// edges land on whole pixels at 32px and up; at 16px it keeps only one echo.
// Rasterised by the local Chrome (CHROME overrides the path); nothing to install.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CHROME = process.env.CHROME || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find((p) => existsSync(p));
if (!CHROME) throw new Error('Chrome not found: set CHROME to its path');

const TILE = ['#8676ee', '#5443c4'];   // either side of the light theme's --accent
const ECHOES = [1, 0.55, 0.28];        // opacity, front to back

// Squares front to back, in grid units: [x, y, size]. `gap` is the sliver of
// tile left showing around each square in front.
const LARGE = { squares: [[6, 14, 12], [10, 10, 12], [14, 6, 12]], radius: 3.25, gap: 1 };
const TINY = { squares: [[6, 12, 14], [12, 6, 14]], radius: 4, gap: 2 };

function svg({ size, tileRadius = 7.25, mark = LARGE, scale = 1 }) {
  const rect = ([x, y, s], r, grow, attrs) =>
    `<rect x="${x - grow}" y="${y - grow}" width="${s + 2 * grow}" height="${s + 2 * grow}" rx="${r + grow}" ${attrs}/>`;
  const masks = mark.squares.map((_, i) => `<mask id="m${i}" maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">`
    + `<rect width="32" height="32" fill="#fff"/>${mark.squares.slice(0, i).map((q) => rect(q, mark.radius, mark.gap, 'fill="#000"')).join('')}</mask>`);
  const squares = mark.squares.map((q, i) => `<g mask="url(#m${i})">${rect(q, mark.radius, 0, `fill="#fff" opacity="${ECHOES[i]}"`)}</g>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">`
    + `<defs><linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${TILE[0]}"/><stop offset="1" stop-color="${TILE[1]}"/></linearGradient>${masks.join('')}</defs>`
    + `<rect width="32" height="32" rx="${tileRadius}" fill="url(#t)"/>`
    + `<g transform="translate(16 16) scale(${scale}) translate(-16 -16)">${squares.reverse().join('')}</g></svg>`;
}

const PNGS = {
  'app-192': { size: 192 },
  'app-512': { size: 512 },
  // Full bleed; the platform crops it, so the mark stays inside the safe circle.
  'app-maskable-512': { size: 512, tileRadius: 0, scale: 0.8 },
};
const ICO = [{ size: 16, mark: TINY }, { size: 32 }, { size: 48 }];

// Rasterise all of them in one Chrome run: a page draws each SVG to a canvas
// and leaves the results in its DOM.
function rasterise(jobs) {
  const dir = mkdtempSync(join(tmpdir(), 'echoos-icons-'));
  try {
    const page = join(dir, 'icons.html');
    writeFileSync(page, `<pre id="out"></pre><script>(async () => {
      const out = [];
      for (const { size, svg, raw } of ${JSON.stringify(jobs)}) {
        const img = new Image(); img.src = 'data:image/svg+xml,' + encodeURIComponent(svg); await img.decode();
        const c = document.createElement('canvas'); c.width = c.height = size;
        const x = c.getContext('2d'); x.drawImage(img, 0, 0, size, size);
        out.push(raw ? [...x.getImageData(0, 0, size, size).data] : c.toDataURL('image/png').split(',')[1]);
      }
      document.getElementById('out').textContent = '@@' + JSON.stringify(out) + '@@';
    })()</script>`);
    const dom = execFileSync(CHROME, ['--headless=new', `--user-data-dir=${join(dir, 'profile')}`, '--no-first-run',
      '--force-color-profile=srgb', '--virtual-time-budget=5000', '--dump-dom', pathToFileURL(page).href],
    { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
    const found = dom.match(/<pre id="out">@@(.*?)@@/s);
    if (!found) throw new Error('Chrome did not render the icons');
    return JSON.parse(found[1]);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

// favicon.ico from raw RGBA: 32-bit BMP entries, which every browser reads.
function ico(images) {
  const bodies = images.map(({ size: s, rgba }) => {
    const head = Buffer.alloc(40);
    head.writeUInt32LE(40, 0); head.writeInt32LE(s, 4); head.writeInt32LE(s * 2, 8);   // double height: colour + mask
    head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14);
    const px = Buffer.alloc(s * s * 4);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const [r, g, b, a] = rgba.slice((y * s + x) * 4, (y * s + x) * 4 + 4);
      px.set([b, g, r, a], ((s - 1 - y) * s + x) * 4);   // BGRA, bottom row first
    }
    return Buffer.concat([head, px, Buffer.alloc(Math.ceil(s / 32) * 4 * s)]);
  });
  const dir = Buffer.alloc(6 + 16 * images.length);
  dir.writeUInt16LE(1, 2); dir.writeUInt16LE(images.length, 4);
  let offset = dir.length;
  images.forEach(({ size }, i) => {
    const p = 6 + 16 * i;
    dir[p] = size; dir[p + 1] = size;
    dir.writeUInt16LE(1, p + 4); dir.writeUInt16LE(32, p + 6);
    dir.writeUInt32LE(bodies[i].length, p + 8); dir.writeUInt32LE(offset, p + 12);
    offset += bodies[i].length;
  });
  return Buffer.concat([dir, ...bodies]);
}

const root = fileURLToPath(new URL('../', import.meta.url));
const [pngDir, icoDir] = process.argv[2] ? [process.argv[2], process.argv[2]] : [join(root, 'assets/images/icons'), join(root, 'assets')];
mkdirSync(pngDir, { recursive: true });
const jobs = [...Object.values(PNGS), ...ICO.map((o) => ({ ...o, raw: true }))].map((o) => ({ size: o.size, raw: o.raw, svg: svg(o) }));
const results = rasterise(jobs);
Object.keys(PNGS).forEach((name, i) => writeFileSync(join(pngDir, `${name}.png`), Buffer.from(results[i], 'base64')));
const first = Object.keys(PNGS).length;
writeFileSync(join(icoDir, 'favicon.ico'), ico(ICO.map(({ size }, i) => ({ size, rgba: results[first + i] }))));
console.log(`icons → ${process.argv[2] || 'assets/'}`);
