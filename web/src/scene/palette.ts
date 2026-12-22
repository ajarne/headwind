/** Colours shared by the map and the charts. Everything blue is ours, everything crimson is theirs. */
export const OURS = '#0067a8';
export const THEIRS = '#b3263a';

/**
 * Storm ramp, calm to rough. Lightness falls steadily so the order survives greyscale print and colour blindness;
 * from 20% on the map adds rain hatching as a second cue. The scale ends at 45%: no place on any map is rougher.
 */
const STOPS: [number, string][] = [
  [0, '#e8f1f9'],
  [0.03, '#d3e3f3'],
  [0.06, '#b4cfeb'],
  [0.1, '#8fb2e0'],
  [0.15, '#7590cf'],
  [0.2, '#6a6bbb'],
  [0.27, '#69459d'],
  [0.35, '#5c2279'],
  [0.45, '#3f0d4f'],
  [1, '#2c0638'],
];

/** Heat of what they do, from never to in every round: one hue, theirs, ever darker. */
const HEAT: [number, string][] = [
  [0, '#fbf1f2'],
  [0.1, '#f3d0d4'],
  [0.25, '#e6a3ab'],
  [0.5, '#cc5666'],
  [0.75, '#a02137'],
  [1, '#5e0c1c'],
];

/** The ramp ends at 45%. Operator lines go up to 100%, so they are drawn to this scale. */
export const OPERATOR_SCALE = 0.45;

/** Isobars are drawn at these steps, rain starts at RAIN. */
export const ISOBAR = 0.05;
export const RAIN = 0.2;

type Rgb = [number, number, number];

const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

function between(stops: [number, string][], p: number): Rgb {
  const v = Math.min(1, Math.max(0, p));
  const k = Math.max(
    1,
    stops.findIndex(([at]) => at >= v),
  );
  const [a, from] = stops[k - 1]!;
  const [b, to] = stops[k]!;
  const f = (v - a) / (b - a);
  const [x, y] = [parse(from), parse(to)];
  return [0, 1, 2].map((i) => Math.round(x[i]! + (y[i]! - x[i]!) * f)) as Rgb;
}

export const stormRgb = (p: number) => between(STOPS, p);
export const heatRgb = (p: number) => between(HEAT, p);

export const storm = (p: number) => `rgb(${stormRgb(p).join(' ')})`;

export const heat = (p: number) => `rgb(${heatRgb(p).join(' ')})`;

/** Text colour that stays readable on a tile of a ramp: whichever of near-black and white has more contrast. */
export function on(rgb: Rgb): string {
  const [r, g, b] = rgb.map((v) => (v <= 10 ? v / 3294 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#00060f' : '#ffffff';
}
export const onStorm = (p: number) => on(stormRgb(p));
export const onHeat = (p: number) => on(heatRgb(p));
