// Build and validate the production artifact for GitHub Pages.
import { execFileSync } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const browser = fileURLToPath(new URL('..', import.meta.url));
const dist = join(browser, 'dist-pilot');
const allowed = /^(index\.html|share\.png|assets\/(index-[\w-]+\.(js|css)|icon-[\w-]+\.svg|[a-z-]+-[\w-]{8}\.webp))$/;
// "guarded places" and "guarded treasures" are words the player reads.
const secrets = /wasm|seed|profile|release|minimap|assignment|manifest|calibration|geometry|guarded(?!_places| places| treasures)|valley.medium|research|sourceMappingURL|blind|homm3tools|\/Users\/|\/home\/|BEGIN [A-Z ]*KEY/i;
// The one field the page needs, for its generator version label.
const shown = /\bprofile_version\b/g;

function refuse(why) {
  throw new Error(why);
}
async function files(folder, skip = []) {
  const found = [];
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    const path = relative(folder, join(entry.parentPath, entry.name)).split(sep).join('/');
    if (skip.includes(path.split('/')[0])) continue;
    if (entry.isFile()) found.push(path);
    else if (!entry.isDirectory()) refuse(`${join(folder, path)} is not a plain file.`);
  }
  return found.sort();
}

const config = resolve(browser, process.env.VALLEY_PUBLIC_CONFIG ?? 'public-site.json');
try {
  execFileSync('npm', ['run', '--silent', 'build:pilot'],
    { cwd: browser, stdio: 'inherit', env: { ...process.env, VALLEY_PUBLIC_CONFIG: config } });
} catch { refuse('The build failed.'); }

const built = await files(dist);
const page = new Map();
for (const name of built) {
  if (!allowed.test(name)) refuse(`The build holds an unexpected file, ${name}.`);
  const bytes = await readFile(join(dist, name));
  const found = bytes.toString().replace(shown, '').match(secrets);
  if (found) refuse(`${name} contains "${found[0]}".`);
  page.set(name, bytes);
}
for (const name of ['index.html', 'share.png'])
  if (!page.has(name)) refuse(`The build has no ${name}.`);
await writeFile(join(dist, '404.html'), page.get('index.html')); // A typed /m/CODE link still opens the map.
await writeFile(join(dist, 'CNAME'), `${new URL(JSON.parse(await readFile(config, 'utf8')).page).hostname}\n`);
await writeFile(join(dist, '.nojekyll'), '');
