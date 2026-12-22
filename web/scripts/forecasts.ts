import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Tells the page which forecasts come with it: the real ones if they have been built (`headwind all` writes public/data),
 * or else the practice league that ships with the code. The browser would have to ask the server and wait for an answer.
 */
export function forecasts(): Plugin {
  let root = '';
  return {
    name: 'headwind:forecasts',
    configResolved(config) {
      root = config.root;
    },
    transformIndexHtml(html) {
      const real = existsSync(join(root, 'public', 'data', 'index.json'));
      return html.replace('name="forecasts" content="practice"', `name="forecasts" content="${real ? 'data' : 'practice'}"`);
    },
  };
}
