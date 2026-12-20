import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { keyFrom, nameOf, newKey, seal } from '../src/data/seal.ts';

/** Where real forecasts lie once they have been built, inside `public`. */
const REAL = 'data';
/** What may leave this machine as it is. Anything else in `public` stays, a copy of the real forecasts under another name included. */
const GOES_OUT = ['practice', 'record.json', 'icon.svg', 'NOTICES.txt', 'webstorm.html'];
/** Where a build with readable match data goes, so that it never lies in the folder that gets uploaded. */
const OPEN_TO = 'dist-open';

/**
 * Tells the page which forecasts come with it, and sees to it that no match data leaves this machine in the open: if real
 * forecasts have been built (public/data), `vite build` encrypts them on their way into the site and prints the link for the
 * judges. The readable files are never copied, and readable ones that an older build left in the folder are removed. Sealed
 * files also lose their names, which would say which team played which map. The key stays the same from build to build, in
 * web/.key.
 *
 * `--mode open` (npm run build:open) does copy them as they are, for looking at a build on this machine. It writes to
 * another folder.
 */
export function forecasts(): Plugin {
  let open = false;
  let root = '';
  let out = '';
  let serving = false;
  let said: string[] = [];
  return {
    name: 'headwind:forecasts',
    config(given, { command, mode, isPreview }) {
      open = mode === 'open';
      const to = open && !given.build?.outDir ? { outDir: OPEN_TO } : {};
      if (command === 'build') return { build: { copyPublicDir: false, ...to } };
      return isPreview ? { build: to } : undefined;
    },
    configResolved(config) {
      root = config.root;
      out = resolve(root, config.build.outDir);
      serving = config.command === 'serve';
      if (open && config.command === 'build' && out === resolve(root, 'dist'))
        throw new Error(
          'A build with readable match data does not go into dist, the folder that gets uploaded. Leave out --outDir.',
        );
    },
    transformIndexHtml(html) {
      const real = existsSync(join(root, 'public', REAL, 'index.json'));
      const come = real ? (serving || open ? 'data' : 'sealed') : 'practice';
      return html.replace('name="forecasts" content="practice"', `name="forecasts" content="${come}"`);
    },
    async writeBundle() {
      const from = join(root, 'public');
      const real = join(from, REAL);
      const sealed = join(out, 'sealed');
      // whatever an earlier build left here, with `--emptyOutDir false` for example
      rmSync(join(out, REAL), { recursive: true, force: true });
      rmSync(sealed, { recursive: true, force: true });
      for (const name of GOES_OUT) cpSync(join(from, name), join(out, name), { recursive: true });
      if (!existsSync(join(real, 'index.json'))) {
        said = ['There are no real forecasts in public/data, so the site shows the practice league.'];
        return;
      }
      if (open) {
        cpSync(real, join(out, REAL), { recursive: true });
        said = [`This build holds match data that anybody can read. Keep ${out} on this machine.`];
        return;
      }
      const kept = join(root, '.key');
      said = [];
      if (!existsSync(kept)) {
        writeFileSync(kept, newKey(), { mode: 0o600 });
        said.push('There was no web/.key, so a new key was made. Links with an older key do not open this build.');
      }
      const text = readFileSync(kept, 'utf8').trim();
      const key = await keyFrom(text).catch(() => this.error('web/.key is damaged. Delete it to get a new key.'));
      const files = readdirSync(real, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
      mkdirSync(sealed);
      for (const file of files) {
        const path = join(file.parentPath, file.name);
        const name = await nameOf(key, path.slice(real.length + 1).replaceAll('\\', '/'));
        writeFileSync(join(sealed, name), await seal(key, new Uint8Array(readFileSync(path))));
      }
      said.push(`${files.length} files of match data are encrypted. Link for the judges: https://…/#/forecast?key=${text}`);
    },
    closeBundle() {
      for (const line of said) this.info(line); // below the list of files, where people look
    },
  };
}
