import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRecheck, createTurns } from './captureTiming';

beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => void vi.useRealTimers());

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe('taking turns', () => {
  it('lets a slow step finish before the next one starts, so neither saves over the other', async () => {
    const turn = createTurns();
    let list = ['old'];
    const slow = turn(async () => {
      const read = list;
      await wait(1_000);
      list = [...read, 'filed'];
    });
    const quick = turn(() => {
      list = [...list, 'new email'];
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await Promise.all([slow, quick]);
    expect(list).toEqual(['old', 'filed', 'new email']);
  });

  it('carries on after a step that fails, and after one that never finishes', async () => {
    const turn = createTurns(5_000);
    await expect(turn(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    void turn(() => new Promise<void>(() => {}));
    const next = turn(() => 'ran');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await next).toBe('ran');
  });
});

describe('the second Gmail look', () => {
  it('runs 30 seconds after the first look started, and says when it is over', async () => {
    const again = createRecheck();
    const run = vi.fn(async () => {});
    let over = false;
    again.arm(Date.now() - 10_000, run);
    void again.done().then(() => (over = true));
    await vi.advanceTimersByTimeAsync(19_999);
    expect(run).not.toHaveBeenCalled();
    expect(over).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(over).toBe(true);
  });

  it('runs once for several alerts, timed from the latest', async () => {
    const again = createRecheck();
    const run = vi.fn(async () => {});
    again.arm(Date.now(), run);
    await vi.advanceTimersByTimeAsync(20_000);
    again.arm(Date.now(), run);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('still leaves a moment when the first look was slow, and a failed look does not hang', async () => {
    const again = createRecheck();
    const run = vi.fn(() => Promise.reject(new Error('offline')));
    again.arm(Date.now() - 60_000, run);
    const done = again.done();
    await vi.advanceTimersByTimeAsync(5_000);
    await done;
    expect(run).toHaveBeenCalledTimes(1);
    await again.done();
  });
});
