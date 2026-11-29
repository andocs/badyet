import { describe, expect, it } from 'vitest';
import type { Parsed } from './parsers';
import { isRepeat, remember, repeatVerdict, type Arrival } from './recent';

const grab = { source: 'grab', direction: 'out', amount: 25_000 } as Parsed;
const maya = { source: 'maya', direction: 'out', amount: 25_000 } as Parsed;
const T = 1_000_000_000;
const seen = () => remember([], 'notification', grab, T, T, { accountId: 'black' });
const rule = { windowMin: 30, matchSource: false };

describe('two notifications for one payment', () => {
  it('count once from two apps on the same account within three minutes', () => {
    expect(isRepeat(seen(), 'notification', maya, T + 2 * 60_000, rule, 'black')).toBe(true);
  });

  it.each([
    ['from the same app', grab, 60_000, 'black', rule],
    ['on another account', maya, 60_000, 'wallet', rule],
    ['with no known account', maya, 60_000, null, rule],
    ['more than three minutes apart', maya, 4 * 60_000, 'black', rule],
    ['when your rule needs the same source', maya, 60_000, 'black', { windowMin: 30, matchSource: true }],
  ] as const)('are both kept %s', (_name, second, gap, account, r) => {
    expect(isRepeat(seen(), 'notification', second, T + gap, r, account)).toBe(false);
  });
});

describe('memory', () => {
  it('lasts as long as your window, counted from when the phone saw the message', () => {
    const first = remember([], 'notification', grab, T, T, { windowMin: 240 });
    const later = remember(first, 'notification', { ...maya, amount: 1 }, T + 2 * 3_600_000, T + 2 * 3_600_000, { windowMin: 240 });
    expect(isRepeat(later, 'import', maya, T + 60_000, { windowMin: 240, matchSource: false })).toBe(true);
    // An email about something three hours old is still remembered right after it is read.
    const old = remember([], 'import', grab, T, T + 3 * 3_600_000);
    expect(remember(old, 'import', maya, T, T + 3 * 3_600_000 + 60_000)).toHaveLength(2);
  });
});

describe('what the Rules page says about two samples', () => {
  const a: Arrival = { origin: 'import', source: 'grab', direction: 'out', amount: 25_000, accountId: 'black' };
  const b: Arrival = { ...a, origin: 'notification', source: 'maya' };

  it('counts an email and a notification once', () => {
    expect(repeatVerdict(a, b, rule)?.once).toBe(true);
  });
  it('counts them twice when the rule needs the same source', () => {
    expect(repeatVerdict(a, b, { windowMin: 30, matchSource: true })?.once).toBe(false);
  });
  it('agrees with what capture does for two notifications', () => {
    expect(repeatVerdict({ ...a, origin: 'notification' }, b, rule)?.once).toBe(true);
    expect(repeatVerdict(b, b, rule)?.once).toBe(false);
  });
  it('says nothing when the direction differs, since that can be a transfer', () => {
    expect(repeatVerdict(a, { ...b, direction: 'in' }, rule)).toBeNull();
  });
});
