import { describe, expect, it } from 'vitest';
import { sessionStorageFor, type SecureBackend } from './sessionStore';

function world(opts: { broken?: () => boolean } = {}) {
  const vault = new Map<string, string>();
  const plain = new Map<string, string>();
  const guard = () => {
    if (opts.broken?.()) throw new Error('keystore failed');
  };
  const secure: SecureBackend = {
    getItemAsync: async (k) => (guard(), vault.get(k) ?? null),
    setItemAsync: async (k, v) => {
      guard();
      if (v.length > 2048) throw new Error('too large');
      vault.set(k, v);
    },
    deleteItemAsync: async (k) => (guard(), void vault.delete(k)),
  };
  const store = sessionStorageFor(
    () => secure,
    () => ({ getItem: (k) => plain.get(k) ?? null, setItem: (k, v) => void plain.set(k, v), removeItem: (k) => void plain.delete(k) }),
  );
  return { vault, plain, store };
}
const long = 'x'.repeat(5000);

describe('the stored session', () => {
  it('is saved in pieces that fit, read back whole, and never left in plain storage', async () => {
    const w = world();
    await w.store.setItem('k', long);
    expect(await w.store.getItem('k')).toBe(long);
    expect(w.plain.size).toBe(0);
    await w.store.setItem('k', 'short');
    expect(await w.store.getItem('k')).toBe('short');
    // The earlier pieces are gone: one piece and the note of where it is.
    expect(w.vault.size).toBe(2);
  });

  it('moves a session an older version saved, so you stay signed in', async () => {
    const w = world();
    w.plain.set('k', long);
    expect(await w.store.getItem('k')).toBe(long);
    expect(w.plain.size).toBe(0);
    expect(await w.store.getItem('k')).toBe(long);
  });

  it('falls back to plain storage when the encrypted store fails, and takes it back when it works', async () => {
    let broken = true;
    const w = world({ broken: () => broken });
    await w.store.setItem('k', 'newer');
    expect(await w.store.getItem('k')).toBe('newer');
    broken = false;
    expect(await w.store.getItem('k')).toBe('newer');
    expect(w.plain.size).toBe(0);
  });

  it('is removed from both on sign-out', async () => {
    const w = world();
    await w.store.setItem('k', long);
    w.plain.set('k', 'stale');
    await w.store.removeItem('k');
    expect(w.vault.size).toBe(0);
    expect(w.plain.size).toBe(0);
    expect(await w.store.getItem('k')).toBeNull();
  });
});
