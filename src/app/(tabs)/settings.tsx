import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { BackupError, type RestorePlan } from '../../core/backup';
import { dayKeyAt } from '../../core/dates';
import { rebuildFromSidecars } from '../../core/library';
import { LANGS, type LangPref } from '../../i18n/core';
import { useApp } from '../../platform/AppContext';
import { applyRestore, exportAndShare, pickBackup, type PickedBackup } from '../../platform/backupFlow';
import { cancelReminders, scheduleDailyReminder } from '../../platform/reminders';
import { Button, Group, Row, Screen, Sheet, Tap, TextButton, Toast, Txt } from '../../ui/kit';
import { space, useTheme } from '../../ui/theme';

const REMINDER_TIMES = ['07:30', '08:30', '12:30', '18:00', '20:00', '21:00', '22:00', '23:00'];

export default function Settings() {
  const c = useTheme();
  const app = useApp();
  const { t, fmt, repo, fs, langPref, setLangPref, appVersion, dataVersion, changed } = app;
  const [sheet, setSheet] = useState<'lang' | 'reminder' | 'privacy' | null>(null);
  const [reminder, setReminder] = useState<string | null>(repo.getSetting('reminder'));
  const [locDefault, setLocDefault] = useState(repo.getSetting('locationDefault') === 'on');
  const [progress, setProgress] = useState<{ label: string; done: number; total: number } | null>(null);
  const [picked, setPicked] = useState<PickedBackup | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const stats = useMemo(() => repo.stats(), [repo, dataVersion]);
  const trashCount = useMemo(() => repo.trash().length, [repo, dataVersion]);
  const lastBackup = repo.getSetting('lastBackupAt');

  const langLabel = langPref === 'system' ? t('settings.langSystem') : LANGS.find((l) => l.code === langPref)?.native;

  const chooseLang = async (p: LangPref) => {
    setLangPref(p);
    setSheet(null);
    // Keep the reminder text in the new language.
    if (reminder) {
      const { makeT, resolveLang } = await import('../../i18n/core');
      const { getLocales } = await import('expo-localization');
      const tt = makeT(resolveLang(p, getLocales()));
      const [h, m] = reminder.split(':').map(Number);
      scheduleDailyReminder(h, m, tt('appName'), tt('settings.reminderBody')).catch(() => {});
    }
  };

  const chooseReminder = async (v: string | null) => {
    setSheet(null);
    if (!v) {
      await cancelReminders();
      repo.setSetting('reminder', null);
      setReminder(null);
      return;
    }
    const [h, m] = v.split(':').map(Number);
    const ok = await scheduleDailyReminder(h, m, t('appName'), t('settings.reminderBody'));
    if (!ok) {
      setToast(t('settings.reminderDenied'));
      return;
    }
    repo.setSetting('reminder', v);
    setReminder(v);
  };

  const doExport = async () => {
    setProgress({ label: t('backup.preparing'), done: 0, total: 1 });
    try {
      const r = await exportAndShare(repo, fs, t('appName'), appVersion, (done, total) => setProgress({ label: t('backup.preparing'), done, total }));
      if (r.kind === 'empty') setToast(t('backup.nothingToExport'));
      else if (r.kind === 'no-space') setToast(t('backup.exportNoSpace', { size: fmt.bytes(r.needed) }));
      else {
        let msg = t('backup.exportDone', { count: r.recordings, size: fmt.bytes(r.bytes) });
        if (r.missing) msg += '\n' + t('backup.missingSome', { count: r.missing });
        setToast(msg);
        changed();
      }
    } catch (e) {
      setToast(t('backup.exportFailed', { reason: String((e as Error).message ?? e) }));
    } finally {
      setProgress(null);
    }
  };

  const backupErrorText = (e: unknown) => {
    if (e instanceof BackupError) {
      if (e.code === 'not-zip') return t('backup.notZip');
      if (e.code === 'not-backup') return t('backup.notBackup');
      if (e.code === 'newer-format') return t('backup.newerFormat');
      if (e.code === 'corrupt') return t('backup.corrupt');
    }
    return `${t('common.error')}: ${String((e as Error)?.message ?? e)}`;
  };

  const doPick = async () => {
    try {
      setProgress({ label: t('backup.checking'), done: 0, total: 0 });
      const p = await pickBackup(repo);
      setProgress(null);
      if (p) setPicked(p);
    } catch (e) {
      setProgress(null);
      setToast(backupErrorText(e));
    }
  };

  const doRestore = async () => {
    if (!picked) return;
    const plan = picked.plan;
    setPicked(null);
    setProgress({ label: t('backup.restoring'), done: 0, total: plan.bytesNeeded });
    try {
      const r = await applyRestore(plan, repo, fs, (done, total) => setProgress({ label: t('backup.restoring'), done, total }));
      let msg = t('backup.restoreDone', { added: r.added, alt: r.addedAsAlt, skipped: r.skipped });
      if (r.failed) msg += '\n' + t('backup.restoreFailedSome', { count: r.failed });
      setToast(msg);
      changed();
    } catch (e) {
      setToast(e instanceof BackupError && e.code === 'no-space' ? t('backup.noSpace', { size: fmt.bytes(plan.bytesNeeded) }) : backupErrorText(e));
    } finally {
      picked.cleanup();
      setProgress(null);
    }
  };

  const rescan = async () => {
    const r = await rebuildFromSidecars(fs, repo);
    changed();
    setToast(t('settings.rescanDone', { count: r.added + r.addedAsAlt }));
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxl }}>
        <Txt v="large" style={{ marginTop: space.md, marginLeft: space.sm }}>
          {t('settings.title')}
        </Txt>
        <View style={{ height: space.xl }} />
        <Group>
          <Row label={t('settings.language')} value={langLabel} onPress={() => setSheet('lang')} />
          <Row label={t('settings.reminder')} value={reminder ?? t('settings.reminderOff')} onPress={() => setSheet('reminder')} />
          <Row
            label={t('settings.location')}
            right={
              <Switch
                value={locDefault}
                onValueChange={(v) => {
                  setLocDefault(v);
                  repo.setSetting('locationDefault', v ? 'on' : 'off');
                }}
              />
            }
          />
        </Group>

        <View style={{ height: space.xl }} />
        <Group>
          <Row
            label={t('settings.exportBackup')}
            value={lastBackup ? t('settings.backupLast', { date: fmt.monthDay(dayKeyAt(new Date(Number(lastBackup)))) }) : t('settings.backupNever')}
            onPress={doExport}
          />
          <Row label={t('settings.restore')} onPress={doPick} />
        </Group>

        <View style={{ height: space.xl }} />
        <Group>
          <Row label={t('settings.recentlyDeleted')} value={trashCount ? String(trashCount) : undefined} onPress={() => router.push('/trash')} />
          <Row label={t('settings.aboutPrivacy')} onPress={() => setSheet('privacy')} />
        </Group>

        <Txt v="small" color={c.faint} style={{ textAlign: 'center', marginTop: space.xl }}>
          {t('appName')} {appVersion} · {t('settings.footer', { count: stats.count, size: fmt.bytes(stats.totalBytes) })}
        </Txt>
      </ScrollView>

      <Sheet visible={sheet === 'lang'} onClose={() => setSheet(null)}>
        {(['system', ...LANGS.map((l) => l.code)] as LangPref[]).map((p, i) => (
          <Choice key={p} first={i === 0} on={langPref === p} label={p === 'system' ? t('settings.langSystem') : LANGS.find((l) => l.code === p)!.native} onPress={() => chooseLang(p)} />
        ))}
      </Sheet>

      <Sheet visible={sheet === 'reminder'} onClose={() => setSheet(null)}>
        <ScrollView style={{ maxHeight: 440 }}>
          <Choice first on={!reminder} label={t('settings.reminderOff')} onPress={() => chooseReminder(null)} />
          {REMINDER_TIMES.map((v) => (
            <Choice key={v} on={reminder === v} label={v} onPress={() => chooseReminder(v)} />
          ))}
        </ScrollView>
      </Sheet>

      <Sheet visible={sheet === 'privacy'} onClose={() => setSheet(null)}>
        <Txt v="heading" style={{ marginBottom: space.md }}>
          {t('settings.privacy')}
        </Txt>
        <Txt v="body" color={c.sub}>
          {t('settings.privacyBody')}
        </Txt>
        <Txt v="caption" color={c.faint} style={{ marginTop: space.xl }}>
          {t('appName')} {t('settings.version', { version: appVersion })} · {t('settings.storageValue', { count: stats.count, size: fmt.bytes(stats.totalBytes) })}
        </Txt>
        <View style={{ alignItems: 'flex-start', marginTop: space.sm, marginLeft: -space.xs }}>
          <TextButton label={t('settings.rescan')} onPress={() => (setSheet(null), rescan())} />
        </View>
      </Sheet>

      <Sheet visible={!!picked} onClose={() => (picked?.cleanup(), setPicked(null))}>
        {picked && <RestoreSummary plan={picked.plan} onConfirm={doRestore} onCancel={() => (picked.cleanup(), setPicked(null))} />}
      </Sheet>

      <Sheet visible={!!progress} onClose={() => {}}>
        <Txt v="heading">{progress?.label}</Txt>
        {progress && progress.total > 0 && (
          <>
            <View style={{ height: 4, backgroundColor: c.line, borderRadius: 2, marginTop: space.lg }}>
              <View style={{ height: 4, backgroundColor: c.ink, borderRadius: 2, width: `${Math.min(100, (progress.done / progress.total) * 100)}%` }} />
            </View>
            <Txt v="caption" color={c.sub} style={{ marginTop: space.sm }}>
              {t('backup.progress', { done: fmt.bytes(progress.done), total: fmt.bytes(progress.total) })}
            </Txt>
          </>
        )}
      </Sheet>

      <Toast text={toast} onDone={() => setToast(null)} />
    </Screen>
  );
}

function Choice({ label, on, onPress, first }: { label: string; on: boolean; onPress(): void; first?: boolean }) {
  const c = useTheme();
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      style={{ paddingVertical: 14, flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: first ? 0 : StyleSheet.hairlineWidth, borderTopColor: c.line }}
    >
      <Txt v="body">{label}</Txt>
      {on && <Txt v="body" color={c.accent}>✓</Txt>}
    </Tap>
  );
}

function RestoreSummary({ plan, onConfirm, onCancel }: { plan: RestorePlan; onConfirm(): void; onCancel(): void }) {
  const c = useTheme();
  const { t, fmt } = useApp();
  const lines = [
    plan.toAdd && t('backup.planAdd', { count: plan.toAdd }),
    plan.toAddAsAlt && t('backup.planAlt', { count: plan.toAddAsAlt }),
    plan.alreadyHere && t('backup.planSkip', { count: plan.alreadyHere }),
    plan.invalid && t('backup.planInvalid', { count: plan.invalid }),
  ].filter(Boolean) as string[];
  return (
    <View>
      <Txt v="heading">{t('backup.planTitle')}</Txt>
      <Txt v="body" color={c.sub} style={{ marginTop: space.sm }}>
        {t('backup.planBody', {
          date: fmt.dayShort(plan.exportedAt.slice(0, 10)),
          total: plan.recordings.length,
          from: plan.firstDay ? fmt.dayShort(plan.firstDay) : '–',
          to: plan.lastDay ? fmt.dayShort(plan.lastDay) : '–',
        })}
      </Txt>
      <View style={{ marginTop: space.lg, gap: 6 }}>
        {lines.map((l) => (
          <Txt key={l} v="body">
            · {l}
          </Txt>
        ))}
      </View>
      <Txt v="caption" color={c.sub} style={{ marginTop: space.lg }}>
        {t('settings.restoreHint')}
      </Txt>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space.xl }}>
        <TextButton label={t('common.cancel')} onPress={onCancel} />
        <Button label={t('backup.restoreOk')} onPress={onConfirm} disabled={plan.toAdd + plan.toAddAsAlt === 0} />
      </View>
    </View>
  );
}
