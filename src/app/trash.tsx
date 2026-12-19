import { useMemo, useState } from 'react';
import { Alert, FlatList, View } from 'react-native';
import { deleteFiles, writeSidecars } from '../core/library';
import { RETENTION_MS, type Recording } from '../core/model';
import { useApp } from '../platform/AppContext';
import { Screen, TextButton, TopBar, Txt } from '../ui/kit';
import { MiniPlayer, RecRow } from '../ui/parts';
import { space, useTheme } from '../ui/theme';

export default function Trash() {
  const c = useTheme();
  const { t, repo, fs, dataVersion, changed } = useApp();
  const items = useMemo(() => repo.trash(), [repo, dataVersion]);
  const [open, setOpen] = useState<string | null>(null);

  const daysLeft = (r: Recording) => Math.max(0, Math.ceil(((r.removedAt ?? Date.now()) + RETENTION_MS - Date.now()) / 86400000));

  const recover = async (r: Recording) => {
    await writeSidecars(fs, repo.restore(r.id));
    changed();
  };
  const destroy = (r: Recording) =>
    Alert.alert(t('trash.deleteNowTitle'), t('trash.deleteNowBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('trash.deleteNowOk'),
        style: 'destructive',
        onPress: () => {
          repo.deleteForever([r.id]);
          deleteFiles(fs, [r]);
          changed();
        },
      },
    ]);

  return (
    <Screen>
      <TopBar title={t('trash.title')} backLabel={t('tabs.settings')} fallback="/settings" />
      <FlatList
        data={items}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: space.xxl }}
        ListHeaderComponent={
          items.length ? (
            <Txt v="caption" color={c.sub} style={{ marginVertical: space.md }}>
              {t('trash.hint')}
            </Txt>
          ) : undefined
        }
        ListEmptyComponent={
          <View style={{ alignItems: 'center', paddingTop: 220, paddingHorizontal: space.lg }}>
            <Txt v="heading">{t('trash.empty')}</Txt>
            <Txt v="caption" color={c.sub} style={{ marginTop: 6, textAlign: 'center' }}>
              {t('trash.emptyHint')}
            </Txt>
          </View>
        }
        renderItem={({ item }) => (
          <View style={{ borderBottomWidth: 1, borderBottomColor: c.line }}>
            <RecRow
              rec={item}
              onPress={() => setOpen(open === item.id ? null : item.id)}
              sub={[item.role === 'replaced' ? t('trash.replaced') : null, t('trash.daysLeft', { count: daysLeft(item) })].filter(Boolean).join(' · ')}
            />
            {open === item.id && (
              <View style={{ paddingBottom: space.md }}>
                <MiniPlayer rec={item} />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.sm }}>
                  <TextButton label={t('trash.restore')} onPress={() => recover(item)} color={c.ink} bold />
                  <TextButton label={t('trash.deleteNow')} onPress={() => destroy(item)} color={c.danger} />
                </View>
              </View>
            )}
          </View>
        )}
      />
    </Screen>
  );
}
