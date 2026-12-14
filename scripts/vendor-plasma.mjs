// scripts/vendor-plasma.mjs — self-host plasma-ui's rendering engine.
//
// plasma-ui (github.com/CruxGarden/plasma-ui, MIT) is a React library, but its
// engine, PlasmaRenderer, is plain TypeScript with no React in it. The OS is
// vanilla ES modules, so this bundles only the engine into one ESM file that
// assets/js/echoos/plasma.js imports on capable desktops:
//
//   assets/vendor/plasma-ui/<version>/plasma.esm.min.mjs   PlasmaRenderer, MATERIALS, moods, hexToRgb
//   assets/vendor/plasma-ui/<version>/LICENSE
//
// The source is pinned to a commit (its tarball is content-addressed by it).
// Run it in a stock Node image (the dev container has node but no npm for
// esbuild), then commit the new folder:
//
//   docker run --rm -v "$PWD:/w" -w /w node:22-alpine node scripts/vendor-plasma.mjs <commit> <version>
//   e.g. … vendor-plasma.mjs 09ecfb73c589634b108802287496139591a5b886 0.8.0
//
// It checks the tarball's package.json version, replaces any other vendored
// version, and updates PLASMA_VERSION in assets/js/echoos/plasma.js to match.
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ESBUILD = '0.28.2';
const [commit, version] = process.argv.slice(2);
if (!/^[0-9a-f]{40}$/.test(commit || '') || !/^\d+\.\d+\.\d+$/.test(version || '')) {
  console.error('usage: node scripts/vendor-plasma.mjs <40-char commit> <version>');
  process.exit(1);
}

const repo = fileURLToPath(new URL('..', import.meta.url));
const vendorDir = join(repo, 'assets', 'vendor', 'plasma-ui');
const plasmaJs = join(repo, 'assets', 'js', 'echoos', 'plasma.js');

const work = await mkdtemp(join(tmpdir(), 'plasma-'));
try {
  const res = await fetch(`https://codeload.github.com/CruxGarden/plasma-ui/tar.gz/${commit}`);
  if (!res.ok) throw new Error(`tarball: HTTP ${res.status}`);
  await writeFile(join(work, 'src.tgz'), Buffer.from(await res.arrayBuffer()));
  execFileSync('tar', ['-xzf', 'src.tgz', '--strip-components=1'], { cwd: work });

  const pkg = JSON.parse(await readFile(join(work, 'package.json'), 'utf8'));
  if (pkg.version !== version) throw new Error(`commit ${commit} is plasma-ui ${pkg.version}, not ${version}`);

  // vert + makeShaders: plasma.js compiles the engine's programs ahead of it
  // (KHR_parallel_shader_compile), so the engine's own compile is a cache hit.
  await writeFile(join(work, 'entry.ts'),
    'export { PlasmaRenderer, MATERIALS } from "./src/renderer";\nexport { moods, hexToRgb } from "./src/moods";\n'
    + 'export { vert, makeShaders } from "./src/shaders";\n');
  execFileSync('npx', ['--yes', `esbuild@${ESBUILD}`, 'entry.ts', '--bundle', '--format=esm', '--target=es2020',
    '--minify', '--legal-comments=none', '--outfile=out.mjs'], { cwd: work, stdio: 'inherit' });

  const banner = `/*! plasma-ui ${version} engine (PlasmaRenderer only, no React) | MIT (c) 2026 Crux Garden | `
    + `github.com/CruxGarden/plasma-ui @${commit.slice(0, 7)} | bundled: esbuild ${ESBUILD} --bundle --format=esm `
    + '--target=es2020 --minify, entry exports PlasmaRenderer, MATERIALS, moods, hexToRgb, vert, makeShaders */\n';
  const out = join(vendorDir, version);
  await mkdir(vendorDir, { recursive: true });
  for (const d of await readdir(vendorDir)) if (d !== version) await rm(join(vendorDir, d), { recursive: true });
  await mkdir(out, { recursive: true });
  await writeFile(join(out, 'plasma.esm.min.mjs'), banner + await readFile(join(work, 'out.mjs'), 'utf8'));
  await copyFile(join(work, 'LICENSE'), join(out, 'LICENSE'));

  const js = await readFile(plasmaJs, 'utf8');
  await writeFile(plasmaJs, js.replace(/const PLASMA_VERSION = '[^']*';/, `const PLASMA_VERSION = '${version}';`));
  console.log(`vendored plasma-ui ${version} (${commit.slice(0, 7)}) → assets/vendor/plasma-ui/${version}/`);
} finally {
  await rm(work, { recursive: true, force: true });
}
