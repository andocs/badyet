import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { isoDate } from '@/lib/domain/dates';
import { money } from '@/lib/domain/money';
import { loadHistory, monthTitle } from '@/lib/history/months';
import { todayManila } from '@/lib/plans/validate';
import { Amount, Body, Card, Notice, Screen } from '~/components/ui';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

export default function History() {
  const c = useTheme();
  const { data, error, refreshing, reload } = useLoad(() => loadHistory(supabase, isoDate(todayManila())));
  // null = the newest month, which starts open.
  const [open, setOpen] = useState<string | null>(null);
  const shown = open ?? data?.[0]?.month ?? '';
  return (
    <Screen title="Past months" subtitle="Confirmed spending, less refunds. Transfers and lending are not counted." refreshing={refreshing} onRefresh={reload}>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!data && !error ? <Notice>Loading…</Notice> : null}
      {data?.map((m, i) => (
        <Card key={m.month}>
          <Pressable onPress={() => setOpen(shown === m.month ? '' : m.month)} accessibilityRole="button" accessibilityState={{ expanded: shown === m.month }} style={{ minHeight: 40, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 17 }}>
              {monthTitle(m.month)}
              {i === 0 ? ' (so far)' : ''}
            </Text>
            <Amount value={money(m.total)} />
          </Pressable>
          {shown === m.month ? (
            <View style={{ gap: 6 }}>
              {m.categories.length === 0 ? <Body style={{ color: c.muted }}>Nothing recorded.</Body> : null}
              {m.categories.map((x) => (
                <View key={x.id ?? 'none'} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                  <Body style={{ flex: 1 }}>{x.name}</Body>
                  <Amount value={money(x.amount)} style={{ fontSize: 14 }} />
                </View>
              ))}
            </View>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
