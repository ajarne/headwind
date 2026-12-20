import type { Walk } from './planner';
import type { Job, Request } from './worker';

/** Planning takes a tenth of a second or two, long enough to stutter, so it runs beside the page. */
const waiting = new Map<number, { resolve: (walks: Walk[][]) => void; reject: (error: Error) => void }>();
let worker: Worker | null = null;
let last = 0;

function crew(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; value: Walk[][]; error?: string }>) => {
      const call = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) call?.reject(new Error(data.error));
      else if (!data.value.length || data.value.some((walks) => !walks.length)) call?.reject(new Error('unreachable site'));
      else call?.resolve(data.value);
    };
    // the script itself did not load or crashed: nobody will answer any more
    worker.onerror = () => {
      const calls = [...waiting.values()];
      waiting.clear();
      worker = null;
      for (const call of calls) call.reject(new Error('the planner did not start'));
    };
  }
  return worker;
}

/** The best walks on a map, by site and arrival time. */
export function ask(url: string, job: Job): Promise<Walk[][]> {
  const id = ++last;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    // workers resolve relative addresses against their own script, so send the full one
    crew().postMessage({ id, url: new URL(url, document.baseURI).href, job } satisfies Request);
  });
}
