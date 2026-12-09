import { router } from 'expo-router';
import { TabsBar } from '~/components/TabsBar';

/** Funds / Forecast under the Savings title. Each is its own page, so choosing the other one opens it. */
export function SavingsSwitch({ current }: { current: 'funds' | 'forecast' }) {
  return (
    <TabsBar
      label="Savings view"
      value={current}
      options={[{ value: 'funds', label: 'Funds' }, { value: 'forecast', label: 'Forecast' }]}
      onChange={(v) => {
        if (v !== current) router.navigate(v === 'funds' ? '/plan/funds' : '/plan/forecast');
      }}
    />
  );
}
