import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Text as SvgText } from 'react-native-svg';
import { money } from '@/lib/domain/money';
import { PressScale } from '~/components/PressScale';
import { SlideSwitch } from '~/components/SlideSwitch';
import { Amount, Bar, Card, Chip } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { fonts, useTheme } from '~/lib/theme';

/** The small green "+ Loan" / "+ Lend" button in the Debts header. */
export function HeaderAdd({ label, onPress }: { label: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label} innerStyle={{ minHeight: 36, borderRadius: 999, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent }}>
      <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 14 }}>{label}</Text>
    </PressScale>
  );
}

/** Loans / Lending: each is its own page, so a pick opens that page. */
export function DebtTabs({ current }: { current: 'loans' | 'lending' }) {
  return (
    <SlideSwitch
      label="Debts"
      value={current}
      onChange={(v) => v !== current && router.navigate(v === 'loans' ? '/plan/installments' : '/plan/lending')}
      options={[{ value: 'loans', label: 'Loans' }, { value: 'lending', label: 'Lending' }]}
    />
  );
}

/** The green band with the total, the eye to the right of the amount, and a few chips. `amount` is in centavos. */
export function DebtHero({ label, amount, chips }: { label: string; amount: number; chips: string[] }) {
  const c = useTheme();
  const { hide, toggle } = useHide();
  return (
    <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
      <Text style={[s.heroLabel, { fontFamily: fonts.bodyBold }]}>{label}</Text>
      <View style={s.heroTop}>
        <View style={{ flex: 1, flexShrink: 1, minWidth: 0 }}>
          <Amount value={money(amount)} style={s.heroAmount} fit />
        </View>
        <Pressable onPress={toggle} accessibilityRole="switch" accessibilityState={{ checked: hide }} accessibilityLabel="Hide amounts" hitSlop={8} style={[s.eye, { backgroundColor: hide ? c.accent : 'rgba(255,255,255,0.18)' }]}>
          <Ionicons name={hide ? 'eye-off-outline' : 'eye-outline'} size={18} color={hide ? c.onAccent : '#fff'} />
        </Pressable>
      </View>
      <View style={s.pills}>
        {chips.map((text) => (
          <Text key={text} style={[s.pill, { fontFamily: fonts.bodyBold }]}>{text}</Text>
        ))}
      </View>
    </LinearGradient>
  );
}

export function FilterPills<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {options.map((o) => (
        <Chip key={o.value} label={o.label} on={value === o.value} onPress={() => onChange(o.value)} />
      ))}
    </ScrollView>
  );
}

export function Ring({ percent, color, size = 58 }: { percent: number; color: string; size?: number }) {
  const c = useTheme();
  const k = size / 58;
  const r = 24 * k;
  const mid = size / 2;
  const stroke = 7 * k;
  const around = 2 * Math.PI * r;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${percent} percent paid`}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Circle cx={mid} cy={mid} r={r} fill="none" stroke={c.soft} strokeWidth={stroke} />
        {percent > 0 ? <Circle cx={mid} cy={mid} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(around * percent) / 100} ${around}`} transform={`rotate(-90 ${mid} ${mid})`} /> : null}
        <SvgText x={mid} y={mid + 5 * k} textAnchor="middle" fill={c.ink} fontFamily={fonts.display} fontSize={13 * k}>{`${percent}%`}</SvgText>
      </Svg>
    </View>
  );
}

/** A coloured circle with the first letter of a name, for someone who borrowed from you. */
export function Initial({ name, color, size = 42 }: { name: string; color: string; size?: number }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: color }}>
      <Text style={{ color: '#04281C', fontFamily: fonts.display, fontSize: Math.round(size * 0.45) }}>{(name.trim()[0] ?? '?').toUpperCase()}</Text>
    </View>
  );
}

/** One debt card: lead (ring or initial) + name + line at left, a due pill upper right, then two figures split by a hairline. Figures are in centavos. */
export function DebtCard({ lead, title, line, pill, left, right, onPress }: { lead: ReactNode; title: string; line: string; pill: { text: string; warn?: boolean }; left: { value: number; label: string }; right: { value: number; label: string }; onPress: () => void }) {
  const c = useTheme();
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}, ${line}`}>
      <Card style={{ gap: 12 }}>
        <View style={s.top}>
          <View style={[s.row, { flex: 1, minWidth: 0 }]}>
            {lead}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.display, fontSize: 16 }}>{title}</Text>
              <Text numberOfLines={1} style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{line}</Text>
            </View>
          </View>
          <Text numberOfLines={1} style={{ color: pill.warn ? c.gold : c.accentText, backgroundColor: c.soft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, overflow: 'hidden', fontFamily: fonts.bodyBold, fontSize: 12 }}>{pill.text}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Amount value={money(left.value)} style={{ fontFamily: fonts.display, fontSize: 18 }} fit />
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{left.label}</Text>
          </View>
          <View style={{ width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: c.line, marginHorizontal: 12 }} />
          <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-end' }}>
            <Amount value={money(right.value)} style={{ fontFamily: fonts.display, fontSize: 18 }} fit />
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{right.label}</Text>
          </View>
        </View>
      </Card>
    </PressScale>
  );
}

/** Three small tiles in a row (Paid / Left / Interest, Lent / Back / Left). Values in centavos. */
export function StatTiles({ items }: { items: { label: string; value: number }[] }) {
  const c = useTheme();
  return (
    <View style={s.row}>
      {items.map((t) => (
        <View key={t.label} style={{ flex: 1, minWidth: 0, borderRadius: 10, padding: 10, gap: 2, backgroundColor: c.soft }}>
          <Text style={{ color: c.muted, fontFamily: fonts.bodyBold, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase' }}>{t.label}</Text>
          <Amount value={money(t.value)} style={{ fontFamily: fonts.display }} fit />
        </View>
      ))}
    </View>
  );
}

/** "When each one ends" / "When each one comes back": a name, a bar and the date per row. */
export function TimelineCard({ title, rows, footer }: { title: string; rows: { id: string; name: string; fraction: number; color: string; when: string }[]; footer?: [string, string] }) {
  const c = useTheme();
  const muted = { color: c.muted, fontFamily: fonts.body, fontSize: 13 };
  return (
    <Card>
      <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 15 }}>{title}</Text>
      {rows.map((r) => (
        <View key={r.id} style={s.row}>
          <Text numberOfLines={1} style={{ width: 64, color: c.ink, fontFamily: fonts.bodyBold, fontSize: 13 }}>{r.name}</Text>
          <View style={{ flex: 1 }}>
            <Bar fraction={r.fraction} color={r.color} />
          </View>
          <Text numberOfLines={1} style={[muted, { width: 72, textAlign: 'right' }]}>{r.when}</Text>
        </View>
      ))}
      {footer ? (
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={muted}>{footer[0]}</Text>
          <Text style={muted}>{footer[1]}</Text>
        </View>
      ) : null}
    </Card>
  );
}

/** The bottom sheet for one debt: a lead (ring or initial), title, optional Edit icon beside Close, body, footer. */
export function DebtSheet({ lead, title, subtitle, onClose, onEdit, children, footer }: { lead: ReactNode; title: string; subtitle: string; onClose: () => void; onEdit?: () => void; children: ReactNode; footer: ReactNode }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.sheet, { backgroundColor: c.surface, borderColor: c.line, paddingBottom: insets.bottom + 16 }]}>
        <View style={[s.grab, { backgroundColor: c.line }]} />
        <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
          <View style={[s.row, { gap: 12 }]}>
            {lead}
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>{title}</Text>
              <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>{subtitle}</Text>
            </View>
            {onEdit ? (
              <PressScale onPress={onEdit} accessibilityRole="button" accessibilityLabel="Edit" innerStyle={[s.round, { backgroundColor: c.soft }]}>
                <Ionicons name="create-outline" size={20} color={c.ink} />
              </PressScale>
            ) : null}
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

/** Primary button that grows, with a red tinted button to its right. */
export function SheetFooter({ primary, danger, problem }: { primary: { label: string; onPress: () => void; disabled?: boolean }; danger: { label: string; onPress: () => void; disabled?: boolean }; problem?: string | null }) {
  const c = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {problem ? <Text style={{ color: c.err, fontFamily: fonts.body, fontSize: 14 }}>{problem}</Text> : null}
      <View style={s.row}>
        <PressScale onPress={primary.onPress} disabled={primary.disabled} accessibilityRole="button" style={{ flex: 1 }} innerStyle={[s.btn, { backgroundColor: c.accent, opacity: primary.disabled ? 0.6 : 1 }]}>
          <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>{primary.label}</Text>
        </PressScale>
        <PressScale onPress={danger.onPress} disabled={danger.disabled} accessibilityRole="button" innerStyle={[s.btn, { backgroundColor: c.errTint, opacity: danger.disabled ? 0.6 : 1 }]}>
          <Text style={{ color: c.err, fontFamily: fonts.bodyBold, fontSize: 15 }}>{danger.label}</Text>
        </PressScale>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  top: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  hero: { borderRadius: 14, padding: 16, gap: 4 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroLabel: { color: '#bfe9dc', fontSize: 12, letterSpacing: 0.8 },
  heroAmount: { color: '#ffffff', fontSize: 32, lineHeight: 38, fontFamily: fonts.display },
  eye: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  pill: { color: '#E8EEF7', backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, fontSize: 12, overflow: 'hidden' },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { maxHeight: '90%', borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, padding: 16, gap: 12 },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
});
