import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const path = name => fileURLToPath(new URL(name, import.meta.url));

// All builds use the publication settings. The browser selects its API by origin.
const file = process.env.VALLEY_PUBLIC_CONFIG ?? path('./public-site.json');
const site = publicSite(JSON.parse(readFileSync(file, 'utf8')));

function publicSite(config) {
  const wanted = ['page', 'api', 'contact', 'session_days', 'reports_kept', 'backup_days'];
  const empty = wanted.filter(name => !String(config[name] ?? '').trim());
  if (empty.length) throw new Error(`Fill in ${empty.join(', ')} in ${file}. Nothing was built.`);
  const unknown = Object.keys(config).filter(name => !wanted.includes(name));
  if (unknown.length) throw new Error(`Unknown ${unknown.join(', ')} in ${file}`);
  for (const name of ['session_days', 'backup_days'])
    if (!/^[1-9]\d*$/.test(config[name])) throw new Error(`${name} must be a whole number of days`);
  const [page, api] = ['page', 'api'].map(name => {
    const url = URL.canParse(config[name]) ? new URL(config[name]) : undefined;
    if (url?.protocol !== 'https:' || url.origin !== config[name])
      throw new Error(`${name} must look like https://name.example.com, without a final slash`);
    return url;
  });
  // The session cookie is only sent between two names of one site.
  const parent = url => url.hostname.split('.').slice(-2).join('.');
  if (page.origin === api.origin) throw new Error('page and api must be two addresses');
  if (parent(page) !== parent(api) || parent(page) === 'github.io')
    throw new Error('page and api must be two names under one domain of your own');
  return config;
}

const escape = text => String(text).replace(/[&<>"']/g, mark => `&#${mark.charCodeAt(0)};`);
function contact(value) {
  const target = /^https:\/\/\S+$/.test(value) ? value : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? `mailto:${value}` : '';
  return target ? `<a href="${escape(target)}">${escape(value)}</a>` : escape(value);
}

// What a shared link shows elsewhere.
const socialTags = [['property', 'og:type', 'website'], ['property', 'og:site_name', 'H3M Forge'],
  ['property', 'og:title', 'H3M Forge'],
  ['property', 'og:description', 'Generate random Heroes III maps on demand using patterns from 4,000+ handcrafted maps. Challenge your skills from day one to the final battle.'],
  ['property', 'og:url', `${site.page}/`], ['property', 'og:image', `${site.page}/share.png`],
  ['name', 'twitter:card', 'summary_large_image']];
const picture = path('./pilot/share.png'); // A stable name, so that links stay good.
const social = {
  name: 'valley-social',
  transformIndexHtml: html => html.replace('<!-- social -->',
    () => socialTags.map(([key, name, value]) => `<meta ${key}="${name}" content="${escape(value)}">`).join('\n  ')),
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'share.png', source: readFileSync(picture) });
  },
};

// GitHub Pages sends no headers of our choosing, so the content policy travels in the page.
const publicPage = {
  name: 'valley-public-page',
  transformIndexHtml(html, context) {
    const values = { ...site, contact: contact(site.contact) };
    const about = readFileSync(path('./pilot/public-about.html'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, name) => {
      if (!(name in values)) throw new Error(`public-about.html names an unknown ${name}`);
      return name === 'contact' ? values[name] : escape(values[name]);
    });
    const head = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'self' ${site.api}; `
      + `img-src 'self' data: ${site.api}; object-src 'none'; base-uri 'none'; form-action 'self'">\n  `
      + '<meta name="referrer" content="same-origin">';
    const put = (text, mark, value) => {
      if (!text.includes(mark)) throw new Error(`index.html lost ${mark}`);
      return text.replace(mark, () => value);
    };
    const page = put(html, '<!-- public-about -->', about);
    // Vite development scripts need permissions that the built page does not.
    return context.server ? page : put(page, '<meta charset="UTF-8">', `<meta charset="UTF-8">\n  ${head}`);
  },
};

// Local development forwards same-origin browser requests to the configured backend.
const backend = process.env.VALLEY_BACKEND ?? 'http://127.0.0.1:8000';
const backendOrigin = process.env.VALLEY_BACKEND_ORIGIN ?? new URL(backend).origin;

// The pilot page talks to the backend and never reads public/ or the earlier build output.
export default defineConfig({
  root: path('./pilot'),
  base: '/',
  publicDir: false,
  define: { __VALLEY_API__: JSON.stringify(site.api), __VALLEY_PAGE__: JSON.stringify(site.page) },
  plugins: [social, publicPage],
  build: {
    outDir: path('./dist-pilot'),
    emptyOutDir: true,
    sourcemap: false,
    assetsInlineLimit: 0, // The content policy allows no data: URLs.
    modulePreload: { polyfill: false },
  },
  server: {
    host: '127.0.0.1',
    fs: { allow: [path('.')] },
    proxy: {
      '/api': {
        target: backend,
        changeOrigin: true,
        secure: false,
        configure(proxy) {
          proxy.on('proxyReq', (outgoing, request) => {
            if (request.headers.origin === `http://${request.headers.host}`) {
              outgoing.setHeader('Origin', backendOrigin);
            }
          });
        },
      },
    },
  },
});
