import { Children, cloneElement, isValidElement, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { parsePesos } from '@/lib/domain/money';
import { useHide } from '~/lib/hide';
import { useReduceMotion } from '~/lib/motion';
import { fonts, useTheme } from '~/lib/theme';
import { PressScale } from './PressScale';

/** The bottom sheet every add or edit opens in: scrim, grab bar, title, scrolling body. */
export function Sheet({ title, onClose, children, footer, icon = 'create-outline', iconColor, subtitle, full = false }: { title: string; onClose: () => void; children: ReactNode; /** Stays put under the scrolling body. */ footer?: ReactNode; icon?: keyof typeof Ionicons.glyphMap; iconColor?: string; subtitle?: string; /** Fill the whole screen (a wizard) instead of rising from the bottom. */ full?: boolean }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  if (full) {
    return (
      <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
        <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12, paddingHorizontal: 16, gap: 12 }}>
          <View style={s.head}>
            <View style={[s.round, { backgroundColor: iconColor ?? c.accent }]}>
              <Ionicons name={icon} size={20} color={c.onAccent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 20 }}>{title}</Text>
              {subtitle ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>{subtitle}</Text> : null}
            </View>
            <PressScale onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" innerStyle={[s.round, { backgroundColor: c.soft }]}>
              <Ionicons name="close" size={20} color={c.ink} />
            </PressScale>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 14, paddingBottom: 12 }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer}
        </View>
      </Modal>
    );
  }
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.sheet, { backgroundColor: c.surface, borderColor: c.line, paddingBottom: insets.bottom + 16 }]}>
        <View style={[s.grab, { backgroundColor: c.line }]} />
        <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
          <View style={s.head}>
            <View style={[s.round, { backgroundColor: iconColor ?? c.accent }]}>
              <Ionicons name={icon} size={20} color={c.onAccent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>{title}</Text>
              {subtitle ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>{subtitle}</Text> : null}
            </View>
            <PressScale onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" innerStyle={[s.round, { backgroundColor: c.soft }]}>
              <Ionicons name="close" size={20} color={c.ink} />
            </PressScale>
          </View>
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

/** A text field. Amount keyboards also check the text like the web AmountField (tick, "Numbers only", shake, dots when amounts are hidden); `plain` opts out. */
export function Input({ style, onFocus, onBlur, plain, ...props }: TextInputProps & { plain?: boolean }) {
  const c = useTheme();
  const { hide } = useHide();
  const reduce = useReduceMotion();
  const [focused, setFocused] = useState(false);
  const [shake] = useState(() => new Animated.Value(0));
  const amount = !plain && (props.keyboardType === 'decimal-pad' || props.keyboardType === 'numeric');
  const text = String(props.value ?? props.defaultValue ?? '');
  const blank = text.trim() === '';
  const valid = amount && !blank && parsePesos(text) !== undefined;
  const invalid = amount && !blank && !valid;
  useEffect(() => {
    if (!invalid || reduce) return;
    Animated.sequence([-6, 6, -4, 4, 0].map((v) => Animated.timing(shake, { toValue: v, duration: 70, useNativeDriver: true }))).start();
  }, [invalid, reduce, shake]);
  const border = valid ? c.accent : invalid ? c.err : focused ? c.accent : c.line;
  return (
    <View style={{ position: 'relative' }}>
      <Animated.View style={{ transform: [{ translateX: shake }] }}>
        <TextInput
          placeholderTextColor={c.muted}
          {...props}
          secureTextEntry={amount && hide ? true : props.secureTextEntry}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[s.input, props.multiline && s.multiline, { color: c.ink, borderColor: border, fontFamily: fonts.display }, valid && { paddingRight: 36 }, style]}
        />
        {valid ? <Ionicons name="checkmark" size={18} color={c.accent} style={s.tick} pointerEvents="none" /> : null}
      </Animated.View>
      {invalid ? <Text style={{ color: c.err, fontFamily: fonts.body, fontSize: 12, marginTop: 4 }}>Numbers only</Text> : null}
    </View>
  );
}

/** One full-width main button, a quieter second one when `secondary` is given, and the problem (if any) above them. `onClose` is kept for callers; the header's close button does that now. */
export function SheetActions({ onSave, busy, saveLabel = 'Save', problem, secondary }: { onClose?: () => void; onSave: () => void; busy?: boolean; saveLabel?: string; problem?: string | null; secondary?: { label: string; onPress: () => void; danger?: boolean } }) {
  const c = useTheme();
  const failed = !!problem && !busy;
  return (
    <View style={{ gap: 10 }}>
      {failed ? <Text style={{ color: c.err, fontFamily: fonts.body, fontSize: 14 }}>{problem}</Text> : null}
      <PressScale onPress={onSave} disabled={busy} accessibilityRole="button" innerStyle={[s.btn, s.row, { backgroundColor: c.accent, opacity: busy ? 0.8 : 1 }]}>
        {busy ? <ActivityIndicator size="small" color={c.onAccent} /> : null}
        <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>{busy ? 'Saving…' : failed ? 'Try again' : saveLabel}</Text>
      </PressScale>
      {secondary ? (
        <PressScale onPress={secondary.onPress} accessibilityRole="button" innerStyle={[s.btn, { backgroundColor: secondary.danger ? c.errTint : c.soft }]}>
          <Text style={{ color: secondary.danger ? c.err : c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{secondary.label}</Text>
        </PressScale>
      ) : null}
    </View>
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
  row: { flexDirection: 'row', gap: 8 },
  tick: { position: 'absolute', right: 12, top: 17 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
});
