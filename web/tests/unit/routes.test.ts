import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { test, expect } from 'vitest';
import { decode } from '../../src/data/container';
import type { Index, MapMeta, TeamMeta } from '../../src/data/types';
import { Ground } from '../../src/engine/ground';
import { crossed, guarding, hazards, LIKELY } from '../../src/engine/hazards';
import { expectations } from '../../src/engine/picks';
import { Planner } from '../../src/engine/planner';
import { bands, priceRoute, sharedClocks } from '../../src/engine/call';

const league = new URL('../../public/practice/', import.meta.url);

function open<T>(path: string) {
  const raw = gunzipSync(readFileSync(new URL(path, league)));
  return decode<T>(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

// Recompute every displayed band from contact, actual intersections and zone membership.
// Use the original geometry and paths, but neither the exported prices nor the app's ranking function.
test('the practice league gives the same calls when priced from each path', { timeout: 90000 }, () => {
  const index = JSON.parse(readFileSync(new URL('index.json', league), 'utf8')) as Index;
  expect(index.practice).toBe(true);
  let scenarios = 0,
    switches = 0;
  for (const map of index.maps) {
    const ground = new Ground(open<MapMeta>(`maps/${map.id}.hw`));
    const planner = new Planner(ground);
    const sites = ground.meta.sites;
    for (const team of index.teams) {
      if (!team.maps[map.id]?.dfn) continue;
      const { meta } = open<TeamMeta>(`teams/${team.id}/${map.id}.hw`);
      for (const ahead of [0, 1, 2]) {
        const setups = expectations(ground.meta, true, meta.dfn, meta.agents, { ahead, picks: [] });
        for (const size of [1, 2, 3, 4, 5]) {
          const avoid = hazards(ground, setups);
          const paths = sites.map((_, i) => planner.plan(i, 60, size, avoid));
          const times = sharedClocks(paths).filter((t) => Number.isInteger(t.seconds));
          expect(times.length).toBeGreaterThan(0);
          for (const item of setups.filter((s) => s.own && s.chance >= LIKELY)) {
            for (const { seconds, walks } of times) {
              const rows = walks.map((w, i) => priceRoute(ground, w, sites[i]!.site, setups, item));
              const spans = bands(rows);
              const reference = walks.map((w, i) => {
                if (w.arrive !== seconds || !ground.onSite(i, w.path.at(-1)!)) throw new Error('Unreachable entry');
                const site = sites[i]!.site;
                const met = new Set(crossed(ground, setups, w.path));
                const near = new Set(guarding(setups, site));
                const weight = (s: typeof item) => (met.has(s) ? 3000 : near.has(s) ? 1000 : 0);
                let base = w.chance * 10000;
                for (const s of setups) if (s !== item) base += s.chance * weight(s);
                return { site, base: Math.round(base), step: weight(item) / 100 };
              });
              scenarios++;
              if (spans.length > 1) switches++;
              for (let p = 0; p <= 100; p++) {
                const scores = reference.map((r) => r.base + r.step * p);
                const winner = reference[scores.indexOf(Math.min(...scores))]!.site;
                const kept = spans.filter((s) => s.from <= p && p <= s.to);
                if (kept.length !== 1 || kept[0]!.site !== winner)
                  throw new Error(`Mismatch for ${team.name} / ${item.label} / ${size} / ${seconds}s / ${p}%`);
              }
            }
          }
        }
      }
    }
  }
  expect(switches).toBeGreaterThan(0);
  expect(switches).toBeLessThan(scenarios);
  console.log({ scenarios, switches, decisions: scenarios * 101 });
});
