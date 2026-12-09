import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { cutoffRefLabel, type PlanSpan } from '@/lib/budget/plans';
import { deletePlan } from '@/lib/budget/plans-write';
import { Sheet } from '~/components/Sheet';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

/** What the budget shown is: a plan, or the normal budget. */
export function BudgetInfoSheet({ plan, onClose }: { plan: PlanSpan | null; onClose: () => void }) {
  const c = useTheme();
  const bold = { fontFamily: fonts.bodyBold, color: c.ink };
  return (
    <Sheet title="About this budget" onClose={onClose}>
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 15, lineHeight: 22 }}>
        {plan ? (
          <>
            <Text style={bold}>{plan.name}</Text> replaces the normal budget from the {cutoffRefLabel(plan.from)} to the {cutoffRefLabel(plan.to)}. Changes here only change this plan. Plans apply by date.
          </>
        ) : (
          <>
            <Text style={bold}>Normal budget</Text> applies to every cutoff no plan covers. A plan is a whole budget for a range of cutoffs, such as a trip, and takes over by date.
          </>
        )}
      </Text>
    </Sheet>
  );
}

/** Pick which budget the card and board show; make, change or delete plans. */
export function PlanMenuSheet({ plans, selected, activeNow, onChoose, onEdit, onNew, onDeleted, onClose }: { plans: PlanSpan[]; selected: string | null; activeNow: string | null; onChoose: (id: string | null) => void; onEdit: (p: PlanSpan) => void; onNew: () => void; onDeleted: (id: string) => void; onClose: () => void }) {
  const c = useTheme();
  const [problem, setProblem] = useState<string | null>(null);

  const ask = (p: PlanSpan) =>
    Alert.alert(`Delete ${p.name}?`, 'Its lines go with it. The normal budget applies to those cutoffs again.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const r = await deletePlan(supabase, p.id);
          if ('error' in r) setProblem(r.error);
          else onDeleted(p.id);
        },
      },
    ]);

  const row = (id: string | null, name: string, dates: string, plan: PlanSpan | null) => {
    const on = selected === id;
    return (
      <View key={id ?? 'normal'} style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 12, backgroundColor: on ? c.tint : 'transparent' }}>
        <Pressable onPress={() => onChoose(id)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ flex: 1, minHeight: 56, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{name}</Text>
            {activeNow === id ? (
              <Text style={{ color: c.accentText, backgroundColor: c.soft, fontFamily: fonts.bodyBold, fontSize: 11, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' }}>in force</Text>
            ) : null}
          </View>
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{dates}</Text>
        </Pressable>
        {plan ? (
          <>
            <Pressable onPress={() => onEdit(plan)} accessibilityRole="button" accessibilityLabel={`Edit ${name}`} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="create-outline" size={20} color={c.muted} />
            </Pressable>
            <Pressable onPress={() => ask(plan)} accessibilityRole="button" accessibilityLabel={`Delete ${name}`} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="trash-outline" size={20} color={c.err} />
            </Pressable>
          </>
        ) : null}
      </View>
    );
  };

  return (
    <Sheet title="Budgets" onClose={onClose}>
      {row(null, 'Normal budget', 'Every cutoff no plan covers', null)}
      {plans.map((p) => row(p.id, p.name, `${cutoffRefLabel(p.from)} to ${cutoffRefLabel(p.to)}`, p))}
      {problem ? <Text style={{ color: c.err, fontFamily: fonts.body, fontSize: 14 }}>{problem}</Text> : null}
      <Pressable onPress={onNew} accessibilityRole="button" style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 }}>
        <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 15 }}>+ New plan</Text>
      </Pressable>
    </Sheet>
  );
}
