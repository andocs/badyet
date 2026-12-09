import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from './supabase';

/**
 * Test builds only: signs in with the made-up session from scripts/mobile-inventory.mjs, so screens can be photographed on made-up
 * data. Needs a development build AND a server on the emulator's own host; a released app has neither.
 */
async function sampleSignIn(): Promise<void> {
  const tokens = process.env.EXPO_PUBLIC_SAMPLE_SESSION;
  if (!__DEV__ || !tokens || !process.env.EXPO_PUBLIC_SUPABASE_URL?.startsWith('http://10.0.2.2:')) return;
  await supabase.auth.setSession(JSON.parse(tokens) as { access_token: string; refresh_token: string });
}

type Ctx = { session: Session | null; ready: boolean };
const SessionCtx = createContext<Ctx>({ session: null, ready: false });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    sampleSignIn().then(() => supabase.auth.getSession()).then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  return <SessionCtx.Provider value={{ session, ready }}>{children}</SessionCtx.Provider>;
}

export const useSession = () => useContext(SessionCtx);
