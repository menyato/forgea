import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WaitingLine } from './waiting-line.js';

describe('WaitingLine', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('lets the next one in, in order, when a place comes free', async () => {
    const line = new WaitingLine(1, 5, 1000);
    const first = await line.enter();
    const order: string[] = [];
    const second = line.enter().then((leave) => (order.push('second'), leave));
    const third = line.enter().then((leave) => (order.push('third'), leave));
    first!();
    first!(); // Leaving twice frees one place only.
    (await second)!();
    await third;
    expect(order).toEqual(['second', 'third']);
  });

  it('turns away when the line is full or the wait is too long', async () => {
    const line = new WaitingLine(1, 1, 1000);
    const first = await line.enter();
    const waiting = line.enter();
    expect(await line.enter()).toBeNull();
    vi.advanceTimersByTime(1000);
    expect(await waiting).toBeNull();
    // The one who gave up holds no place.
    first!();
    expect(await line.enter()).not.toBeNull();
  });
});
