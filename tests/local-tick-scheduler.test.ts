import { expect, test } from 'vitest';
import { LocalTickScheduler } from '../src/local-tick-scheduler.ts';

test('spreads due ticks across frames when they exceed the time budget', () => {
  let now = 0;
  const scheduler = new LocalTickScheduler(() => now);
  let ticks = 0;
  const step = () => { ticks++; now += 3; return true; };
  scheduler.advanceFrame(50, 10, step);
  expect(ticks).toBe(2);
  scheduler.advanceFrame(0, 10, step);
  expect(ticks).toBe(4);
  scheduler.advanceFrame(0, 10, step);
  expect(ticks).toBe(5);
});

test('allows an expensive first tick, limits catch-up debt and can clear it', () => {
  let now = 0;
  const scheduler = new LocalTickScheduler(() => now);
  let ticks = 0;
  scheduler.advanceFrame(1000, 10, () => { ticks++; now += 25; return true; });
  expect(ticks).toBe(1);
  scheduler.advanceFrame(0, 10, () => { ticks++; return true; });
  expect(ticks).toBe(5);
  scheduler.advanceFrame(100, 10, () => { ticks++; scheduler.reset(); return false; });
  scheduler.advanceFrame(0, 10, () => { ticks++; return true; });
  expect(ticks).toBe(6);
});
