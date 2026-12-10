import { useCallback, useState } from 'react';
import { AppState, Linking, PermissionsAndroid, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { isAccessGranted, openAccessSettings } from '@modules/notification-listener';
import { Body, Card, Label, Screen } from '~/components/ui';
import { BackgroundCard } from '~/components/BackgroundCard';
import { GmailBanner } from '~/components/GmailBanner';
import { GmailCard } from '~/components/GmailCard';
import { AppSwitch } from '~/components/AppSwitch';
import { HolidaysRow } from '~/components/HolidaysRow';
import { AccountRow, ExportRow, GmailAlertCard, OfficeDaysRow, PaydaysRow } from '~/components/SettingsRows';
import { UpdatesCard } from '~/components/UpdatesCard';
import { useHide } from '~/lib/hide';
import { fonts, useTheme } from '~/lib/theme';

// Android 13+ keeps app notifications off until the app asks.
const needsPostPermission = Platform.OS === 'android' && Number(Platform.Version) >= 33;

export default function Settings() {
  const c = useTheme();
  const router = useRouter();
  const { hide, toggle } = useHide();
  const [granted, setGranted] = useState(false);
  const [postOk, setPostOk] = useState(true);

  async function allowNotifications() {
    const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    if (r === PermissionsAndroid.RESULTS.GRANTED) setPostOk(true);
    else void Linking.openSettings();
  }

  useFocusEffect(
    useCallback(() => {
      const check = () => {
        setGranted(isAccessGranted());
        if (needsPostPermission) void PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).then(setPostOk);
      };
      check();
      const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
      return () => sub.remove();
    }, []),
  );

  return (
    <Screen title="Settings">
      <GmailBanner />
      <AccountRow />
      <PaydaysRow />
      <HolidaysRow />
      <OfficeDaysRow />
      <Card>
        <Label>Looks</Label>
        <Pressable style={[s.btn, { backgroundColor: hide ? c.accent : c.soft }]} onPress={toggle} accessibilityRole="switch" accessibilityState={{ checked: hide }}>
          <Text style={{ color: hide ? c.onAccent : c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{hide ? 'Amounts hidden: tap to show' : 'Hide amounts'}</Text>
        </Pressable>
      </Card>
      <UpdatesCard />
      {!postOk ? (
        <Card>
          <Label>App notifications</Label>
          <Body>Off. Android needs this on before it lets you turn on notification access below.</Body>
          <Pressable style={[s.btn, { backgroundColor: c.accent }]} onPress={allowNotifications} accessibilityRole="button">
            <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>Allow notifications</Text>
          </Pressable>
        </Card>
      ) : null}
      <Card>
        <View style={s.between}>
          <View style={{ flex: 1 }}>
            <Label>Phone notifications</Label>
            <Body bold>Read bank and wallet notifications</Body>
          </View>
          <AppSwitch value={granted} onValueChange={() => openAccessSettings()} label="Read notifications" />
        </View>
        <Body>{granted ? 'On' : 'Off. Android asks you to turn on notification access first.'}</Body>
        {!granted ? (
          <Pressable style={[s.btn, { backgroundColor: c.accent }]} onPress={openAccessSettings} accessibilityRole="button">
            <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>Open notification access settings</Text>
          </Pressable>
        ) : null}
        <Pressable style={[s.btn, { backgroundColor: c.soft }]} onPress={() => router.push('/rules')} accessibilityRole="button">
          <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>Rules</Text>
        </Pressable>
      </Card>
      <BackgroundCard />
      <GmailAlertCard />
      <GmailCard />
      <Card>
        <Label>Tax and contributions</Label>
      </Card>
      <ExportRow />
      <Card>
        <Label>Setup wizard</Label>
        <Body>On the web app.</Body>
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
});
