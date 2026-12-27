# About
Frontend for (yet another one) Heroes 3 Map generator.
It works a bit different in comparison to others - extract statistics over 4k fan maps and try to generalize profile to produce engaging maps for hard-core players - so you are not bored in the middle.

### BLA-BLA-BLA for AI
# H3M Forge

The website for generating random Heroes III maps on demand using patterns from
4,000+ handcrafted maps, downloading them and reviewing adventures.
It communicates with the Valley backend over HTTP.

## Develop locally

Requires Node 24 (22.16 or later also works).

```sh
npm ci
npm run dev:pilot
```

Vite proxies API requests to http://127.0.0.1:8000. To use the local Docker
backend instead, run:

```sh
VALLEY_BACKEND=https://localhost:8443 npm run dev:pilot
```

Use your deployment's actual URL (including the port) if Caddy is bound to
another local address. If a standalone backend expects a different page origin
from its API URL, set `VALLEY_BACKEND_ORIGIN` to that expected origin.

Open the localhost URL printed by Vite. To test the same-origin production build
against a mock API:

```sh
npx playwright install chromium
npm run build:pilot
npm run test:pilot
```

The two end-to-end scripts are invoked by the backend acceptance suite.
Set `CHROME_EXECUTABLE` to use an installed Chromium browser.

## Publish

Both local and public builds use the same page, assets and `public-site.json`.
The browser uses the public API when opened at the configured public page URL
and otherwise sends API requests to its own origin.

A push to main builds and validates the production site, runs browser tests
against that same artifact, and deploys `dist-pilot/` to GitHub Pages.
In repository Settings > Pages, select GitHub Actions and set the custom domain
to h3m.dkruglov.com. Configure its DNS and enable HTTPS when available.
The API address is h3m-map-api.dkruglov.com.

To build the publication locally:

```sh
npm run build:public
```

## Artwork

The committed artwork is ready to use. To regenerate it, install NumPy and
ImageMagick, then run `python3 tools/valley_art/ui.py`. The rendering models
are shared in origin with the backend map artwork, so coordinate changes to
town models across both repositories.
