/** Reader for the pipeline's ".hw" files: gzip( u32 header length, JSON header, raw little-endian arrays ). */

type TypedArray = Uint8Array | Uint16Array | Int16Array | Float32Array;

interface ArrayHeader {
  name: string;
  type: 'uint8' | 'uint16' | 'int16' | 'float32';
  shape: number[];
  offset: number;
}

export interface Container<M> {
  meta: M;
  arrays: Record<string, { data: TypedArray; shape: number[] }>;
}

const VIEWS = { uint8: Uint8Array, uint16: Uint16Array, int16: Int16Array, float32: Float32Array };

export function decode<M>(buffer: ArrayBuffer): Container<M> {
  const headerLength = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerLength))) as {
    meta: M;
    arrays: ArrayHeader[];
  };
  const start = 4 + headerLength;
  const arrays: Container<M>['arrays'] = {};
  for (const a of header.arrays) {
    const length = a.shape.reduce((n, k) => n * k, 1);
    arrays[a.name] = { data: new VIEWS[a.type](buffer, start + a.offset, length), shape: a.shape };
  }
  return { meta: header.meta, arrays };
}

async function gunzip(body: ReadableStream<Uint8Array>): Promise<ArrayBuffer> {
  // the cast bridges a mismatch between the DOM and stream typings
  const unzip = new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>;
  return new Response(body.pipeThrough(unzip)).arrayBuffer();
}

export async function fetchContainer<M>(url: string, signal?: AbortSignal): Promise<Container<M>> {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error(`${url} answered ${response.status}`);
  return decode<M>(await gunzip(response.body));
}
