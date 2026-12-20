/** Build the fictional practice league for a laptop without a server or a network. */
import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import console from 'node:console';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

// Read only the released Harbour fixtures. Never glob public/ or run the licensed forecast plugin.
const data = (path, mime = 'application/octet-stream') =>
  'data:' + mime + ';base64,' + readFileSync('public/' + path).toString('base64');
const index = JSON.parse(readFileSync('public/practice/index.json', 'utf8'));
assert.equal(index.practice, true);
assert.deepEqual(
  index.maps.map((m) => m.id),
  ['harbour'],
);
assert.deepEqual(index.teams.map((t) => t.id).sort(), ['900', '901', '902', '903', '904', '905']);
const files = {
  'index.json': data('practice/index.json', 'application/json'),
  'maps/harbour.hw': data('practice/maps/harbour.hw'),
  'maps/harbour.webp': data('practice/maps/harbour.webp', 'image/webp'),
};
for (const { id } of index.teams) {
  const name = 'teams/' + id + '/harbour.hw';
  files[name] = data('practice/' + name);
}
const record = data('record.json', 'application/json');
const replace = (s, old, updated) => {
  assert.equal(s.split(old).length, 2, 'Expected one occurrence of ' + old);
  return s.replace(old, () => updated);
};
const offline = {
  name: 'headwind:portable',
  enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('/src/data/load.ts')) {
      const bundled = replace(
        code,
        "const PRACTICE = folder('practice');",
        'const league = ' + JSON.stringify(files) + '; const PRACTICE = async (path) => league[path];',
      );
      return replace(bundled, '`' + '${import.meta.env.BASE_URL}record.json' + '`', JSON.stringify(record));
    }
    if (id.endsWith('/src/ui/CallLab.tsx')) {
      // The hosted replay is a sibling file. A single-file build gets the same
      // evidence in one local Blob, kept alive for the life of this document.
      const replay = replace(
        readFileSync('public/webstorm.html', 'utf8'),
        "if(location.protocol==='file:')element('open').hidden=true;",
        "element('open').hidden=true;",
      );
      const inline = replace(code, "window.location.protocol !== 'file:'", 'true');
      return (
        'const replayURL = URL.createObjectURL(new Blob([' +
        JSON.stringify(replay) +
        "], {type:'text/html;charset=utf-8'}));\n" +
        replace(inline, 'href="./webstorm.html"', 'href={replayURL}')
      );
    }
    if (id.endsWith('/src/engine/client.ts')) {
      return (
        "import PlannerWorker from './worker.ts?worker&inline';\n" +
        replace(code, "new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })", 'new PlannerWorker()')
      );
    }
  },
};
const { output } = await build({
  configFile: false,
  publicDir: false,
  envDir: false,
  plugins: [offline, react()],
  build: {
    write: false,
    modulePreload: false,
    assetsInlineLimit: 1000000,
    target: 'es2022',
    cssCodeSplit: false,
    rolldownOptions: { input: 'src/main.tsx', output: { format: 'es', codeSplitting: false } },
  },
});
assert.equal(output.length, 2, 'A portable release must have only a script and a stylesheet');
const script = output.find((x) => x.type === 'chunk').code;
const css = output.find((x) => x.fileName.endsWith('.css')).source;
assert.ok(script.includes(files['maps/harbour.hw']) && script.includes(record));
for (const [, url] of css.matchAll(/url\(\s*["']?([^)"']+)/gi)) assert.ok(url.startsWith('data:'), url.slice(0, 40));
let html = readFileSync('index.html', 'utf8');
assert.ok(html.includes('name="forecasts" content="practice"'));
html = replace(html, './icon.svg', data('icon.svg', 'image/svg+xml'));
html = replace(html, '</head>', '<style>' + css + '</style></head>');
const notices = readFileSync('public/NOTICES.txt', 'utf8').replaceAll('--', '- -');
html = replace(
  html,
  '<script type="module" src="/src/main.tsx"></script>',
  '<!--\n' + notices + '\n-->\n<script type="module">' + script.replace(/<\/script/gi, '<\\/script') + '</script>',
);
mkdirSync('portable', { recursive: true });
writeFileSync('portable/Headwind.html', html);
console.log('Wrote portable/Headwind.html · ' + Buffer.byteLength(html) + ' bytes');
