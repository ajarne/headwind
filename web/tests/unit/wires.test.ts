import { expect, test } from 'vitest';
import { expectCaught, firstCrossing, segmentsCross, spanWire, stretch } from '../../src/engine/wires';
import { isFloor } from '../../src/map/pins';
import { twoRooms } from './toy';

const ground = twoRooms();
const open = (x: number, y: number) => ground.floor[Math.floor(y * 2) * ground.cols2 + Math.floor(x * 2)] === 1;

test('lines cross or they do not', () => {
  expect(segmentsCross([0, 0, 10, 0], [5, -1, 5, 1])).toBe(true);
  expect(segmentsCross([0, 0, 10, 0], [5, 1, 5, 2])).toBe(false);
  expect(segmentsCross([0, 0, 10, 0], [11, -1, 11, 1])).toBe(false);
  expect(segmentsCross([0, 0, 10, 0], [11, 0, 12, 0])).toBe(false);
  expect(segmentsCross([2, 0, 2, 1], [2, -2, 2, -1])).toBe(false);
  expect(segmentsCross([2, 0, 2, 1], [2, 1, 2, 2])).toBe(true);
});

test('a wire endpoint beyond the edge cannot wrap onto the next row of floor', () => {
  const floor = isFloor(ground);
  expect(floor(26, 11)).toBe(true);
  expect(floor(26 + ground.cols2 / 2, 10.5)).toBe(false);
  expect(floor(26 - ground.cols2 / 2, 11.5)).toBe(false);
});

test('a line with coincident ends or a step along the wire does not count as a crossing', () => {
  const walk = new Uint8Array(1000).fill(255);
  walk.set([24, 10, 26, 10, 27, 10]);
  expect(firstCrossing(walk, 1, 5, [25, 10.5, 25, 10.5])[0]).toBe(-1);
  expect(firstCrossing(walk, 1, 5, [25, 10.5, 27, 10.5])[0]).toBe(-1);
});

test('a teammate turning back near a wire does not move an earlier confirmed crossing', () => {
  const walk = new Uint8Array(1000).fill(255);
  // The first player clears the wire at 2 s. The second just wobbles over and back.
  walk.set([24, 10, 25, 10, 28, 10]);
  walk.set([26, 10, 27, 10, 26, 10, 25, 10], 200);
  const wire: [number, number, number, number] = [26.9, 9, 26.9, 13];
  expect(firstCrossing(walk, 1, 5, wire)[0]).toBe(2);
  walk.set([27, 10, 28, 10], 204);
  expect(firstCrossing(walk, 1, 5, wire)[0]).toBe(1);
});

test('a wire in the corridor notices the runner, once, in the right second', () => {
  // starts at x = 5 and covers a metre per second
  expect(Array.from(firstCrossing(ground.attackers, 1, 5, [26, 9, 26, 13]))).toEqual([21]);
  expect(Array.from(firstCrossing(ground.attackers, 1, 5, [26, 12.5, 26, 13]))).toEqual([-1]);
  expect(Array.from(firstCrossing(ground.attackers, 1, 5, [26, 9, 26, 13], [10]))).toEqual([-1]);
});

test('somebody who waits next to a wire has not crossed it', () => {
  const walk = (...xs: number[]) => {
    const steps = new Uint8Array(1000).fill(255);
    xs.forEach((x, s) => steps.set([x, 10], s * 2));
    return steps;
  };
  const wire: [number, number, number, number] = [26.9, 9, 26.9, 13];
  const when = (...xs: number[]) => firstCrossing(walk(...xs), 1, 5, wire)[0];
  expect(when(24, 26, 27, 26, 27, 26, 25)).toBe(-1); // half a metre to and fro is the rounding
  expect(when(24, 26, 27, 26, 27, 28, 30)).toBe(4); // now across
  expect(when(24, 25, 26, 27)).toBe(3); // the fight begins on the way across
});

test('a tap in a passage strings the shortest line from wall to wall', () => {
  const wire = spanWire(26, 11, open)!;
  expect(Math.hypot(wire[2] - wire[0], wire[3] - wire[1])).toBeCloseTo(4, 0);
  expect(Math.abs(wire[2] - wire[0])).toBeLessThan(0.5);
});

test('no line in the open or inside a wall', () => {
  expect(spanWire(40, 11, open)).toBeNull();
  expect(spanWire(26, 2, open)).toBeNull();
});

test('an end that is dragged through a wall stops at it', () => {
  // from the north wall of the corridor straight down, and then on into the rock
  const [x, y] = stretch([26, 9], [26, 18], open);
  expect(x).toBeCloseTo(26);
  expect(y).toBeGreaterThan(12);
  expect(y).toBeLessThanOrEqual(13.25);
  expect(stretch([26, 9], [26, 11], open)[1]).toBeCloseTo(11, 0);
});

test('a handful of rounds hardly moves the expected catch rate away from everyone’s', () => {
  expect(expectCaught(0, 0, 0.2)).toBeCloseTo(0.2);
  expect(expectCaught(20, 20, 0.2)).toBeLessThan(0.3);
});
