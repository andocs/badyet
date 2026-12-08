import { Children, cloneElement, isValidElement, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts, useTheme } from '~/lib/theme';

/** The bottom sheet every add or edit opens in: scrim, grab bar, title, scrolling body. */
export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; /** Stays put under the scrolling body. */ footer?: ReactNode }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.sheet, { backgroundColor: c.surface, borderColor: c.line, paddingBottom: insets.bottom + 16 }]}>
        <View style={[s.grab, { backgroundColor: c.line }]} />
        <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
          <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>{title}</Text>
          {children}
        </ScrollView>
        {footer}
      </View>
    </Modal>
  );
}

/** A labelled control. When the first child is an `Input`, the label sits on its outline; anything else gets it as a header. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  const c = useTheme();
  const [focused, setFocused] = useState(false);
  const [first, ...rest] = Children.toArray(children);
  const input = isValidElement<TextInputProps>(first) && first.type === Input ? first : null;
  const header = [s.flab, { color: focused ? c.accentText : c.muted, fontFamily: fonts.bodyBold }];
  if (!input) {
    return (
      <View style={{ gap: 6 }}>
        <Text style={header}>{label}</Text>
        {children}
      </View>
    );
  }
  return (
    <View>
      <Text style={[header, s.notch, { backgroundColor: c.surface }]}>{label}</Text>
      <View style={{ gap: 6 }}>
        {cloneElement(input, {
          accessibilityLabel: input.props.accessibilityLabel ?? label,
          onFocus: (e) => {
            setFocused(true);
            input.props.onFocus?.(e);
          },
          onBlur: (e) => {
            setFocused(false);
            input.props.onBlur?.(e);
          },
        })}
        {rest}
      </View>
    </View>
  );
}

export function Input({ style, onFocus, onBlur, ...props }: TextInputProps) {
  const c = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      placeholderTextColor={c.muted}
      {...props}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        onBlur?.(e);
      }}
      style={[s.input, props.multiline && s.multiline, { color: c.ink, borderColor: focused ? c.accent : c.line, fontFamily: fonts.display }, style]}
    />
  );
}

/** Cancel and the main action, side by side, with the problem (if any) above them. */
export function SheetActions({ onClose, onSave, busy, saveLabel = 'Save', problem }: { onClose: () => void; onSave: () => void; busy?: boolean; saveLabel?: string; problem?: string | null }) {
  const c = useTheme();
  return (
    <>
      {problem ? <Text style={{ color: c.err, fontFamily: fonts.body, fontSize: 14 }}>{problem}</Text> : null}
      <View style={s.two}>
        <Pressable onPress={onClose} accessibilityRole="button" style={[s.btn, { flex: 1, backgroundColor: c.soft }]}>
          <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>Cancel</Text>
        </Pressable>
        <Pressable onPress={onSave} disabled={busy} accessibilityRole="button" style={[s.btn, { flex: 1, backgroundColor: c.accent, opacity: busy ? 0.6 : 1 }]}>
          <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>{busy ? 'Saving…' : saveLabel}</Text>
        </Pressable>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { maxHeight: '90%', borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, padding: 16, gap: 12 },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  input: { minHeight: 52, borderRadius: 10, borderWidth: 2, paddingHorizontal: 12, paddingVertical: 10, fontSize: 18 },
  multiline: { fontSize: 16, textAlignVertical: 'top', paddingTop: 14 },
  flab: { fontSize: 11, lineHeight: 14, letterSpacing: 0.7, textTransform: 'uppercase' },
  notch: { alignSelf: 'flex-start', marginLeft: 9, marginBottom: -8, paddingHorizontal: 5, zIndex: 1 },
  two: { flexDirection: 'row', gap: 10 },
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
});
