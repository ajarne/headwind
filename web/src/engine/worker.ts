import { fetchContainer } from '../data/container';
import type { MapMeta } from '../data/types';
import { Ground } from './ground';
import { Planner, type Hazard, type Walk } from './planner';

/** Latest arrival the planner looks at, in seconds after the barrier drops (0:40 on the clock). */
export const LATEST = 60;

/** The best walk per site and arrival time. */
export interface Job {
  size: number;
  hazards: Hazard[];
}

export interface Request {
  id: number;
  url: string;
  job: Job;
}

let open: { url: string; planner: Promise<{ ground: Ground; planner: Planner }> } | null = null;

function load(url: string) {
  if (open?.url !== url) {
    open = {
      url,
      planner: fetchContainer<MapMeta>(url).then((file) => {
        const ground = new Ground(file);
        return { ground, planner: new Planner(ground) };
      }),
    };
    open.planner.catch(() => (open = null));
  }
  return open.planner;
}

async function answer(url: string, { size, hazards }: Job): Promise<Walk[][]> {
  const { ground, planner } = await load(url);
  return ground.meta.sites.map((_, site) => planner.plan(site, LATEST, size, hazards));
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    self.postMessage({ id: data.id, value: await answer(data.url, data.job) });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error) });
  }
};
