import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppProvider, type Boot } from '../platform/AppContext';
import type { T } from '../i18n/core';
import { Txt } from '../ui/kit';
import { space, useTheme } from '../ui/theme';

function BootScreen({ boot, t }: { boot: Boot; t: T }) {
  const c = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', padding: space.xxl }}>
      {boot.state === 'loading' ? (
        <ActivityIndicator color={c.sub} />
      ) : boot.state === 'newer' ? (
        <Txt v="body" style={{ textAlign: 'center' }}>
          {t('recovery.newerDb')}
        </Txt>
      ) : (
        <>
          <Txt v="heading">{t('common.error')}</Txt>
          <Txt v="caption" color={c.sub} style={{ marginTop: space.sm, textAlign: 'center' }}>
            {boot.state === 'failed' ? boot.error : ''}
          </Txt>
        </>
      )}
    </View>
  );
}

export default function RootLayout() {
  const c = useTheme();
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <AppProvider fallback={(boot, t) => <BootScreen boot={boot} t={t} />}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: 'default' }} />
      </AppProvider>
    </SafeAreaProvider>
  );
}
