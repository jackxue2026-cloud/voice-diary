import { Tabs } from 'expo-router/tabs';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useApp } from '../../platform/AppContext';
import { useImmersive } from '../../ui/chrome';
import { CalendarIcon, GearIcon, MicIcon } from '../../ui/icons';
import { useTheme } from '../../ui/theme';

const ICONS = { index: MicIcon, memories: CalendarIcon, settings: GearIcon } as const;

function TabBar({ state, navigation }: { state: { index: number; routes: { key: string; name: string }[] }; navigation: { navigate(name: string): void } }) {
  const c = useTheme();
  const { t } = useApp();
  const insets = useSafeAreaInsets();
  const hidden = useImmersive();
  if (hidden) return null;
  const labels: Record<string, string> = { index: t('tabs.today'), memories: t('tabs.memories'), settings: t('tabs.settings') };
  return (
    <View style={{ flexDirection: 'row', backgroundColor: c.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 10) }}>
      {state.routes.map((r, i) => {
        const on = state.index === i;
        const Icon = ICONS[r.name as keyof typeof ICONS];
        if (!Icon) return null;
        const color = on ? c.ink : c.faint;
        return (
          <Pressable
            key={r.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={labels[r.name]}
            onPress={() => {
              if (!on) Haptics.selectionAsync().catch(() => {});
              navigation.navigate(r.name);
            }}
            style={{ flex: 1, alignItems: 'center', gap: 3 }}
          >
            <Icon color={color} size={25} strokeWidth={on ? 2 : 1.8} />
            <Text maxFontSizeMultiplier={1.2} style={{ fontSize: 10.5, fontWeight: '500', color }}>{labels[r.name]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  const c = useTheme();
  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.bg } } as object}
      tabBar={(p) => <TabBar {...(p as unknown as Parameters<typeof TabBar>[0])} />}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="memories" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}
