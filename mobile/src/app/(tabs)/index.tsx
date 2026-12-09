import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { HistoryScreen } from '~/components/HistoryView';
import { Pager } from '~/components/Pager';
import { SlideSwitch } from '~/components/SlideSwitch';
import { useToast } from '~/components/Toast';
import { useConfirm } from '~/components/Confirm';
import { Ionicons } from '@expo/vector-icons';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { undoBillSent } from '@/lib/bills/send';
import { isoDate } from '@/lib/domain/dates';
import { cardView } from '@/lib/accounts/v13';
import { money } from '@/lib/domain/money';
import { dayLabel, ordinalCutoff, relativeDay, shortDate } from '@/lib/now/format';
import { loadNow, type AccountCard } from '@/lib/now/load';
import { loadCards } from '@/lib/cards/load';
import { cardReminders } from '@/lib/cards/reminders';
import { ReminderBell } from '~/components/Reminders';
import { manilaDate, type Bill, type Envelope, type NowTxn, type NowView } from '@/lib/now/summary';
import { BillSheet } from '~/components/BillSheet';
import { PanelSheet, PaydayCard } from '~/components/Payday';
import { AccountTile } from '~/components/AccountTile';
import { GmailBanner } from '~/components/GmailBanner';
import { stableColor } from '@/lib/accounts/order';
import { HeldNotice } from '~/components/HeldNotice';
import { Runway } from '~/components/Runway';
import { Amount, Body, Card, Loading, Notice, Screen, Tick } from '~/components/ui';
import { resolveColor } from '~/lib/color';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

const CARD_COLORS = ['#2F5BD7', '#087A5A', '#B03030', '#7A3FB8', '#0F7A95', '#B83A86'];
const KIND: Record<string, string> = { ewallet: 'E-wallet', debit: 'Debit', savings: 'Savings', credit: 'Credit', cash: 'Cash' };

const TABS = [{ value: 'today', label: 'Today' }, { value: 'history', label: 'History' }];

export default function Now() {
  const [tab, setTab] = useState('today');
  const top = <SlideSwitch label="Now or history" options={TABS} value={tab} onChange={setTab} />;
  return tab === 'history' ? <HistoryScreen top={top} /> : <Today top={top} />;
}

function Today({ top }: { top: ReactNode }) {
  const c = useTheme();
  const router = useRouter();
  const { data, error, refreshing, reload } = useLoad(async () => {
    const now = await loadNow(supabase);
    // A reminder that cannot be worked out must not take the screen down.
    const reminders = now.kind === 'ready' ? cardReminders((await loadCards(supabase, now.today).catch(() => ({ cards: [] }))).cards, now.today) : [];
    return { ...now, reminders };
  });

  if (!data) {
    return (
      <Screen title="Now" refreshing={refreshing} onRefresh={reload}>
        {top}
        {error ? <Notice tone="error">{error}</Notice> : <Loading shape="now" />}
      </Screen>
    );
  }
  if (data.kind === 'setup') {
    return (
      <Screen title="Let’s get Now going" refreshing={refreshing} onRefresh={reload}>
        {top}
        <Card>
          <Body>
            {data.reason === 'no-salary'
              ? 'Now needs your salary to work out what you can spend. Run the setup wizard on the web app, then pull down to refresh.'
              : 'Now needs your budget lines to split each cutoff. Add them in Budget on the web app, then pull down to refresh.'}
          </Body>
        </Card>
      </Screen>
    );
  }

  const { view, today } = data;
  return (
    <Screen
      title={dayLabel(today)}
      heroEye
      subtitle={`${ordinalCutoff(view.cutoff)} cutoff · payday ${shortDate(view.nextPayday)}`}
      refreshing={refreshing}
      onRefresh={reload}
      action={
        <View style={s.row}>
          <Pressable onPress={() => router.push('/add')} accessibilityRole="button" accessibilityLabel="Add expense" hitSlop={6} style={[s.round, { backgroundColor: c.accent }]}>
            <Ionicons name="add" size={22} color={c.onAccent} />
          </Pressable>
          <ReminderBell
            key={today}
            reminders={data.reminders}
            loans={data.dueLoans.length}
            today={today}
            onPay={(card) => router.navigate({ pathname: '/accounts', params: { card, pay: '1', at: String(Date.now()) } })}
          />
        </View>
      }
    >
      {top}
      <PaydayBanner date={data.nextPay.date} amount={data.nextPay.amount} today={today} next={data.nextPay.cutoff} />
      <GmailBanner />
      <HeldNotice />
      {data.payday ? <PaydayCard payday={data.payday} accounts={data.accounts} onSaved={reload} /> : null}
      <Hero view={view} today={today} />
      <Recent txns={view.recent} today={today} pending={view.pendingCount} />
      <AccountsRow accounts={data.accounts} total={data.total} />
      <Envelopes envelopes={view.envelopes} shown={data.nowCategories} dayNumber={view.dayNumber} daysTotal={view.daysTotal} onChanged={reload} />
      <Bills view={view} accounts={data.accounts} onChanged={reload} />
      {data.settleOpen > 0 ? (
        <Pressable onPress={() => router.navigate('/plan/budget')} accessibilityRole="button">
          <Card>
            <View style={s.between}>
              <Text style={[s.h2, { color: c.ink, fontFamily: fonts.display }]}>{data.settleOpen} office {data.settleOpen === 1 ? 'day' : 'days'} to settle</Text>
              <Text style={{ color: c.muted, fontSize: 18 }}>›</Text>
            </View>
          </Card>
        </Pressable>
      ) : null}
    </Screen>
  );
}

/** Under the header: when the next pay lands and which cutoff it starts. */
function PaydayBanner({ date, amount, today, next }: { date: ReturnType<typeof isoDate>; amount: ReturnType<typeof money>; today: ReturnType<typeof isoDate>; next: 'first' | 'second' }) {
  const c = useTheme();
  const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  const when = days <= 0 ? 'Payday today' : days === 1 ? 'Payday tomorrow' : `Payday in ${days} days`;
  return (
    <View style={[s.banner, { backgroundColor: c.soft }]}>
      <View style={[s.tile, { backgroundColor: c.tint }]}>
        <Ionicons name="calendar-outline" size={18} color={c.accentText} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 14 }}>
          {when}, {shortDate(date)}
        </Text>
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
          <Amount value={amount} style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }} /> lands · your {ordinalCutoff(next)} cutoff
        </Text>
      </View>
    </View>
  );
}

function Hero({ view, today }: { view: NowView; today: ReturnType<typeof isoDate> }) {
  const c = useTheme();
  const { hide, toggle } = useHide();
  const over = view.overPace > 0;
  return (
    <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
      <View style={s.heroTop}>
        <View style={{ flex: 1, flexShrink: 1, minWidth: 0 }}>
          <Text style={[s.heroLabel, { fontFamily: fonts.bodyBold }]}>SAFE TO SPEND TODAY</Text>
          <Amount value={view.today} style={s.heroAmount} fit />
        </View>
        <Pressable onPress={toggle} accessibilityRole="switch" accessibilityState={{ checked: hide }} accessibilityLabel="Hide amounts" hitSlop={8} style={[s.eye, { backgroundColor: hide ? c.accent : 'rgba(255,255,255,0.18)' }]}>
          <Ionicons name={hide ? 'eye-off-outline' : 'eye-outline'} size={18} color={hide ? c.onAccent : '#fff'} />
        </Pressable>
      </View>
      {view.pool === 0 ? (
        <Text style={[s.heroSub, { fontFamily: fonts.body }]}>Mark your Wants lines in Budget.</Text>
      ) : (
        <Text style={[s.heroSub, { fontFamily: fonts.body }]}>
          {peso(view.left, hide)} left of {peso(view.pool, hide)} · {view.daysLeft} {view.daysLeft === 1 ? 'day' : 'days'}
          {view.movedIn !== 0 ? ` · ${view.movedIn > 0 ? 'incl.' : 'less'} ${peso(money(Math.abs(view.movedIn)), hide)} RTO` : ''}
        </Text>
      )}
      <Runway view={view} />
      {view.pool > 0 ? (
        <Text style={{ color: '#fff', fontFamily: fonts.bodyBold, fontSize: 13 }}>
          {peso(money(Math.abs(view.overPace)), hide)} {over ? 'over pace' : 'under pace'}
        </Text>
      ) : null}
    </LinearGradient>
  );
}

function Recent({ txns, today, pending }: { txns: NowTxn[]; today: ReturnType<typeof isoDate>; pending: number }) {
  const c = useTheme();
  const router = useRouter();
  let lastDay = '';
  return (
    <Card>
      <View style={s.between}>
        <Text style={[s.h2, { color: c.ink, fontFamily: fonts.display }]}>Recent</Text>
        <Pressable onPress={() => router.push('/inbox')} accessibilityRole="link" style={s.link}>
          <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 14 }}>
            {pending > 0 ? `${pending} to check ` : 'All '}›
          </Text>
        </Pressable>
      </View>
      {txns.length === 0 ? (
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>Nothing yet.</Text>
      ) : (
        txns.map((t) => {
          const day = manilaDate(t.occurredAt);
          const heading = day !== lastDay ? relativeDay(day, today) : null;
          lastDay = day;
          return (
            <View key={t.id}>
              {heading ? (
                <Text style={{ color: c.muted, fontFamily: fonts.bodyBold, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 6 }}>{heading}</Text>
              ) : null}
              <View style={s.between}>
                <View style={{ flex: 1 }}>
                  <Body bold>{t.merchant ?? (t.kind === 'transfer' ? 'Transfer' : 'Expense')}</Body>
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>
                    {t.accountName}
                    {t.status === 'pending' ? ' · ' : ''}
                    {t.status === 'pending' ? <Text style={{ color: c.gold }}>pending</Text> : null}
                  </Text>
                </View>
                <Amount value={t.amount} style={{ color: t.amount > 0 ? c.accentText : c.ink }} />
              </View>
            </View>
          );
        })
      )}
    </Card>
  );
}

function AccountsRow({ accounts, total }: { accounts: AccountCard[]; total: ReturnType<typeof money> }) {
  const c = useTheme();
  const router = useRouter();
  const { hide } = useHide();
  return (
    <View style={{ gap: 8 }}>
      <View style={s.between}>
        <View style={{ flex: 1 }}>
          <Text style={[s.h2, { color: c.ink, fontFamily: fonts.display }]}>Balance</Text>
          <Amount value={total} style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 28 }} />
        </View>
        <Pressable onPress={() => router.push('/accounts')} accessibilityRole="link" style={s.link}>
          <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 14 }}>See all ›</Text>
        </Pressable>
      </View>
      {accounts.length === 0 ? (
        <Notice>No accounts yet.</Notice>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }} accessibilityLabel="Accounts, scroll sideways">
          {accounts.map((a, i) => (
            <AccountTile
              key={a.id}
              width={200}
              name={a.name}
              kind={`${KIND[a.kind] ?? a.kind}${a.last4 ? ` ·· ${a.last4}` : ''}`}
              color={a.color ?? stableColor(a.id, CARD_COLORS)}
              balanceText={peso(cardView(a.kind, a.balance).figure, hide) + (a.kind === 'credit' && !hide ? ' owed' : '')}
              sub={a.kind === 'credit' && a.creditLimit != null ? `Available ${peso(cardView(a.kind, a.balance, money(a.creditLimit)).available ?? money(0), hide)}` : a.confirmedOn ? `Confirmed ${shortDate(isoDate(a.confirmedOn.slice(0, 10)))}` : 'No balance set yet'}
              onPress={() => router.push('/accounts')}
            />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function EnvelopeRow({ e, ratio, open: initiallyOpen }: { e: Envelope; ratio: number; open: boolean }) {
  const c = useTheme();
  const [open, setOpen] = useState(initiallyOpen);
  const [page, setPage] = useState(1);
  const cur = Math.min(page, Math.max(1, Math.ceil(e.txns.length / 5)));
  const color = resolveColor(e.color, c);
  const pct = e.plan > 0 ? Math.max(0, Math.min(100, (e.spent / e.plan) * 100)) : 0;
  const tolerance = 2500; // ₱25 either way is "on pace"
  const over = e.overPace > tolerance;
  const under = e.overPace < -tolerance;
  const { hide } = useHide();
  return (
    <View style={[s.env, { backgroundColor: c.surface, borderColor: c.line }]}>
      <Pressable onPress={() => { if (open) setPage(1); setOpen((o) => !o); }} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${e.name}, ${Math.round(pct)} percent used`}>
        <View style={s.between}>
          <View style={[s.row, { flex: 1, flexWrap: 'wrap' }]}>
            <View style={[s.dot, { backgroundColor: color }]} />
            <Body bold>{e.name}</Body>
            <View style={[s.pill, { backgroundColor: over ? c.errTint : c.tint }]}>
              <Text style={{ color: over ? c.err : c.accentText, fontFamily: fonts.bodyBold, fontSize: 12 }}>
                {over ? `${peso(e.overPace, hide)} over pace` : under ? `${peso(money(-e.overPace), hide)} under pace` : 'on pace'}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Amount value={e.left} style={{ color: e.left < 0 ? c.err : c.ink }} />
            <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={18} color={c.muted} />
          </View>
        </View>
        <View style={{ marginTop: 10 }}>
          <View style={[s.track, { backgroundColor: c.soft }]}>
            <View style={{ width: `${pct}%`, height: 8, borderRadius: 4, backgroundColor: e.left < 0 ? c.err : color }} />
          </View>
          <View style={[s.marker, { left: `${Math.min(100, ratio * 100)}%`, backgroundColor: c.ink }]} />
        </View>
        <View style={[s.between, { marginTop: 6 }]}>
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{peso(e.spent, hide)} spent</Text>
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>of {peso(e.plan, hide)}</Text>
        </View>
      </Pressable>
      {open ? (
        <View style={{ marginTop: 8, gap: 6 }}>
          {e.parts && e.parts.length > 0 ? (
            <View style={{ backgroundColor: c.soft, borderRadius: 8, padding: 10, gap: 4 }}>
              {e.parts.map((part) => (
                <View key={part.categoryId} style={s.between}>
                  <Body style={{ flex: 1 }}>{part.name}</Body>
                  <Amount value={part.spent} />
                </View>
              ))}
            </View>
          ) : null}
          {e.txns.length === 0 ? (
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>Nothing yet.</Text>
          ) : (
            e.txns.slice((cur - 1) * 5, cur * 5).map((t) => (
              <View key={t.id} style={s.between}>
                <View style={{ flex: 1 }}>
                  <Body bold>{t.merchant ?? 'Expense'}</Body>
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
                    {shortDate(manilaDate(t.occurredAt))} · {t.accountName}
                    {t.status === 'pending' ? ' · pending' : ''}
                  </Text>
                </View>
                <Amount value={money(-t.amount)} />
              </View>
            ))
          )}
          <Pager page={cur} size={5} total={e.txns.length} onPage={setPage} />
        </View>
      ) : null}
    </View>
  );
}

function Envelopes({ envelopes: all, shown, dayNumber, daysTotal, onChanged }: { envelopes: Envelope[]; shown: string[] | null; dayNumber: number; daysTotal: number; onChanged: () => void }) {
  const c = useTheme();
  const ratio = dayNumber / daysTotal;
  const [choosing, setChoosing] = useState(false);
  // Only the categories you chose (all when you have not chosen).
  const envelopes = shown ? all.filter((e) => shown.includes(e.categoryId)) : all;
  return (
    <View style={{ gap: 8 }}>
      <View style={s.between}>
        <Text style={[s.h2, { color: c.ink, fontFamily: fonts.display }]}>Planned vs spent</Text>
        <Pressable onPress={() => setChoosing(true)} accessibilityRole="button" accessibilityLabel="Choose what Planned vs spent shows" style={{ minHeight: 36, justifyContent: 'center' }}>
          <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 13 }}>{shown ? `${envelopes.length} of ${all.length} · Choose` : 'Choose'}</Text>
        </Pressable>
      </View>
      {envelopes.length === 0 ? (
        <Notice>No envelopes yet.</Notice>
      ) : (
        envelopes.map((e, i) => <EnvelopeRow key={e.categoryId} e={e} ratio={ratio} open={i === 0} />)
      )}
      {choosing ? (
        <PanelSheet
          all={all.map((e) => ({ id: e.categoryId, name: e.name }))}
          shown={shown}
          onClose={() => setChoosing(false)}
          onSaved={() => {
            setChoosing(false);
            onChanged();
          }}
        />
      ) : null}
    </View>
  );
}

function Bills({ view, accounts, onChanged }: { view: NowView; accounts: AccountCard[]; onChanged: () => void }) {
  const c = useTheme();
  const router = useRouter();
  const sent = view.bills.filter((b) => b.sent).length;
  const [paying, setPaying] = useState<Bill | null>(null);
  const toast = useToast();
  const ask = useConfirm();
  const undo =(b: Bill) =>
    void (async () => {
      if (!(await ask({ title: `Undo ${b.name}?`, message: 'A payment made with Mark sent is cancelled. A captured payment stays, it just no longer marks the bill.', confirmLabel: 'Undo', cancelLabel: 'Keep', danger: true }))) return;
      const r = await undoBillSent(supabase, b.txnId!);
      if ('error' in r) Alert.alert('Could not undo', r.error);
      else {
        toast(`${b.name} is not marked sent any more.`);
        onChanged();
      }
    })();
  return (
    <Card>
      <View style={s.between}>
        <Text style={[s.h2, { color: c.ink, fontFamily: fonts.display }]}>Bills and transfers</Text>
        <Pressable onPress={() => router.navigate('/plan/checklist')} accessibilityRole="link" style={{ minHeight: 36, justifyContent: 'center' }}>
          <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 13 }}>Pay checklist ›</Text>
        </Pressable>
        {view.bills.length > 0 ? (
          <View style={[s.pill, { backgroundColor: sent === view.bills.length ? c.tint : c.soft }]}>
            <Text style={{ color: sent === view.bills.length ? c.accentText : c.muted, fontFamily: fonts.bodyBold, fontSize: 12 }}>
              {sent} of {view.bills.length} sent
            </Text>
          </View>
        ) : null}
      </View>
      {view.bills.length === 0 ? (
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>None this cutoff.</Text>
      ) : (
        <>
          {view.bills.map((b) => (
            <Pressable
              key={b.lineId}
              onPress={() => (b.sent ? (b.txnId ? undo(b) : undefined) : setPaying(b))}
              accessibilityRole="button"
              accessibilityLabel={b.sent ? `${b.name}, sent. Tap to undo` : `${b.name}, not sent yet. Tap to mark sent`}
              style={[s.between, { minHeight: 44 }]}
            >
              <View style={[s.row, { flex: 1 }]}>
                <Tick on={b.sent} size={22} />
                <Body>{b.name}</Body>
              </View>
              <Amount value={b.amount} style={{ color: b.sent ? c.muted : c.ink }} />
            </Pressable>
          ))}
          {view.bills.some((b) => !b.sent) ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Tap a bill to mark it sent.</Text> : null}
          <View style={[s.between, { borderTopWidth: 1, borderTopColor: c.line, paddingTop: 10, marginTop: 2 }]}>
            <Body bold>Sent this cutoff</Body>
            <Amount value={view.billsTotalSent} />
          </View>
        </>
      )}
      {paying ? (
        <BillSheet
          bill={paying}
          accounts={accounts.map((a) => ({ id: a.id, name: a.name }))}
          onClose={() => setPaying(null)}
          onSaved={() => {
            setPaying(null);
            toast(`${paying.name} marked sent.`);
            onChanged();
          }}
        />
      ) : null}
    </Card>
  );
}

const s = StyleSheet.create({
  hero: { borderRadius: 14, padding: 16, gap: 8 },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  heroLabel: { color: '#bfe9dc', fontSize: 12, letterSpacing: 0.8 },
  heroAmount: { color: '#ffffff', fontFamily: fonts.display, fontSize: 32, lineHeight: 38, marginTop: 2 },
  heroSub: { color: '#d3efe6', fontSize: 13 },
  eye: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  round: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  tile: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 16, height: 6, borderRadius: 3 },
  h2: { fontSize: 16 },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  link: { minHeight: 44, justifyContent: 'center' },
  env: { borderRadius: 10, borderWidth: 1, padding: 14 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  marker: { position: 'absolute', top: -3, width: 2, height: 14, borderRadius: 1 },
});
