import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressScale } from '~/components/PressScale';
import { fonts, useTheme } from '~/lib/theme';

export type ConfirmOptions = {
  title: string;
  message?: string;
  goes?: string;
  stays?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
};

type Ask = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Ask>(() => Promise.resolve(false));

/** Returns `confirm(options)`, which resolves true on confirm and false on cancel, scrim or back. */
export const useConfirm = () => useContext(ConfirmContext);

/** The themed replacement for the system Alert: a bottom sheet with one row of two buttons. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const ask = useCallback<Ask>((o) => {
    resolver.current?.(false);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setOptions(o);
    });
  }, []);

  const done = (ok: boolean) => {
    const resolve = resolver.current;
    resolver.current = null;
    setOptions(null);
    resolve?.(ok);
  };

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      {options ? (
        <Modal visible animationType="slide" transparent onRequestClose={() => done(false)}>
          <Pressable style={s.scrim} onPress={() => done(false)} accessibilityLabel="Close" />
          <View style={[s.sheet, { backgroundColor: c.surface, borderColor: c.line, paddingBottom: insets.bottom + 16 }]}>
            <View style={[s.grab, { backgroundColor: c.line }]} />
            <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>{options.title}</Text>
            {options.message ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 15 }}>{options.message}</Text> : null}
            {options.goes || options.stays ? (
              <View style={[s.card, { backgroundColor: c.soft }]}>
                {options.goes ? <Row label="Goes" value={options.goes} /> : null}
                {options.stays ? <Row label="Stays" value={options.stays} /> : null}
              </View>
            ) : null}
            <View style={s.two}>
              <PressScale onPress={() => done(false)} accessibilityRole="button" style={{ flex: 1 }} innerStyle={[s.btn, { backgroundColor: c.soft }]}>
                <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{options.cancelLabel ?? 'Keep it'}</Text>
              </PressScale>
              <PressScale onPress={() => done(true)} accessibilityRole="button" style={{ flex: 1 }} innerStyle={[s.btn, { backgroundColor: options.danger ? c.errTint : c.accent }]}>
                <Text style={{ color: options.danger ? c.err : c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>{options.confirmLabel ?? 'Confirm'}</Text>
              </PressScale>
            </View>
          </View>
        </Modal>
      ) : null}
    </ConfirmContext.Provider>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const c = useTheme();
  return (
    <View style={s.row}>
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>{label}</Text>
      <Text style={{ flex: 1, textAlign: 'right', color: c.ink, fontFamily: fonts.body, fontSize: 14 }}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, padding: 16, gap: 12 },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  card: { borderRadius: 10, padding: 12, gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  two: { flexDirection: 'row', gap: 10 },
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
});
