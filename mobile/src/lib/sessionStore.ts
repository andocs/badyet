/**
 * Where the sign-in session is kept: the phone's encrypted store (Android Keystore), not the app's plain database. The encrypted
 * store takes small values only, so a session is saved in pieces. If the encrypted store cannot be used, the plain storage is used
 * as before, so you are never locked out. A session saved by an older version is moved over the first time it is read.
 */
export interface SecureBackend {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}
export interface PlainBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PIECE = 1800;
const meta = (key: string) => `${key}.meta`;
const piece = (key: string, set: string, i: number) => `${key}.${set}.${i}`;

/** `secure` is looked up on each use and may be null (an app build without the encrypted store). */
export function sessionStorageFor(secure: () => SecureBackend | null, plain: () => PlainBackend) {
  const read = async (s: SecureBackend, key: string): Promise<{ set: string; count: number } | null> => {
    const m = /^([ab]):(\d{1,3})$/.exec((await s.getItemAsync(meta(key))) ?? '');
    return m ? { set: m[1]!, count: Number(m[2]) } : null;
  };
  const drop = async (s: SecureBackend, key: string, at: { set: string; count: number }) => {
    for (let i = 0; i < at.count; i++) await s.deleteItemAsync(piece(key, at.set, i));
  };

  /** Saved under the other set of names first, then switched over in one write, so a half-saved session is never read. */
  const save = async (s: SecureBackend, key: string, value: string) => {
    const before = await read(s, key);
    const set = before?.set === 'a' ? 'b' : 'a';
    const count = Math.ceil(value.length / PIECE);
    for (let i = 0; i < count; i++) await s.setItemAsync(piece(key, set, i), value.slice(i * PIECE, (i + 1) * PIECE));
    await s.setItemAsync(meta(key), `${set}:${count}`);
    if (before) await drop(s, key, before).catch(() => {});
  };

  const forget = async (s: SecureBackend, key: string) => {
    const at = await read(s, key);
    await s.deleteItemAsync(meta(key));
    if (at) await drop(s, key, at);
  };

  return {
    async getItem(key: string): Promise<string | null> {
      const s = secure();
      // Anything in plain storage is newer: it is only written when the encrypted store failed, and removed once that works.
      const old = plain().getItem(key);
      if (!s) return old;
      try {
        if (old !== null) {
          await save(s, key, old);
          plain().removeItem(key);
          return old;
        }
        const at = await read(s, key);
        if (!at) return null;
        const parts: string[] = [];
        for (let i = 0; i < at.count; i++) {
          const part = await s.getItemAsync(piece(key, at.set, i));
          if (part === null) return null;
          parts.push(part);
        }
        return parts.join('');
      } catch {
        return old;
      }
    },
    async setItem(key: string, value: string): Promise<void> {
      const s = secure();
      if (s) {
        try {
          await save(s, key, value);
          plain().removeItem(key);
          return;
        } catch {
          // Falls through to plain storage.
        }
      }
      plain().setItem(key, value);
    },
    async removeItem(key: string): Promise<void> {
      plain().removeItem(key);
      const s = secure();
      if (s) await forget(s, key).catch(() => {});
    },
  };
}
