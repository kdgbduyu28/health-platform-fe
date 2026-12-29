import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { ActivityIndicator, Button, Text } from 'react-native-paper';

import type { ProblemReport } from '../models/security';
import { useCurrentUserId, usePlatform } from '../state/platform';
import { useAppTheme } from '../theme/clinic_theme';
import { ErrorView } from '../ui/async_view';
import { Segmented } from '../ui/choice';
import { AppCard, Gap } from '../ui/kit';
import type { Close } from '../ui/overlay';
import { Page } from '../ui/page';

/// Whether the signed-in account is the platform operator, who reads the
/// apps' crash reports. False for everyone else, and while it is unknown.
export function useIsPlatformOperator(): boolean {
  const { repo } = usePlatform();
  const uid = useCurrentUserId();
  return (
    useQuery({
      queryKey: ['isPlatformOperator', uid],
      queryFn: () => repo.isPlatformOperator(),
      enabled: uid != null,
      staleTime: Infinity,
    }).data === true
  );
}

/// Reports in since the operator last looked.
export function useNewProblemCount(enabled: boolean): number {
  const { repo } = usePlatform();
  const uid = useCurrentUserId();
  return (
    useQuery({
      queryKey: ['newProblemCount', uid],
      queryFn: () => repo.fetchNewProblemCount(),
      enabled: enabled && uid != null,
    }).data ?? 0
  );
}

const ranges = [1, 7, 30] as const;

/// Settings → Reported problems, for the platform operator: what crashed in
/// the apps lately, newest first. Opening it marks them all seen.
export function ProblemReportsScreen({ close }: { close: Close<void> }) {
  const { colors } = useAppTheme();
  const { repo } = usePlatform();
  const qc = useQueryClient();
  const [days, setDays] = useState<number>(7);
  const reports = useQuery({ queryKey: ['problemReports', days], queryFn: () => repo.fetchProblemReports(days) });

  const newest = reports.data?.[0]?.id ?? null;
  useEffect(() => {
    if (newest == null) return;
    repo
      .markProblemReportsSeen(newest)
      .then(() => qc.invalidateQueries({ queryKey: ['newProblemCount'] }))
      .catch(() => {
        // Only the "new" count is wrong until next time.
      });
  }, [newest, repo, qc]);

  return (
    <Page title="Reported problems" maxWidth={760} onBack={() => close()}>
      <Text style={{ color: colors.onSurfaceVariant, lineHeight: 20 }}>
        Crashes and unexpected errors the apps sent in, kept for 30 days. They can name a patient, so treat them like
        records.
      </Text>
      <Gap size={12} />
      <Segmented
        label="Period"
        value={String(days)}
        onValueChange={(v) => setDays(Number(v))}
        buttons={ranges.map((d) => ({ value: String(d), label: d === 1 ? 'Last day' : `${d} days` }))}
      />
      <Gap size={16} />
      {reports.isLoading ? (
        <ActivityIndicator style={{ marginTop: 32 }} />
      ) : reports.error != null ? (
        <ErrorView error={reports.error} onRetry={() => void reports.refetch()} />
      ) : (reports.data ?? []).length === 0 ? (
        <Text style={{ textAlign: 'center', marginTop: 32, color: colors.onSurfaceVariant }}>Nothing reported. All quiet.</Text>
      ) : (
        (reports.data ?? []).map((r) => <ReportCard key={r.id} report={r} />)
      )}
    </Page>
  );
}

function ReportCard({ report: r }: { report: ProblemReport }) {
  const { colors } = useAppTheme();
  const [open, setOpen] = useState(false);
  const meta = [r.app, r.path, r.userEmail ?? 'signed out', r.release].filter((x): x is string => x != null && x !== '');
  return (
    <AppCard padding={14} style={{ marginBottom: 10 }}>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {r.isNew && (
            <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: colors.errorContainer }}>
              <Text variant="labelSmall" style={{ color: colors.onErrorContainer, fontWeight: '700' }}>
                NEW
              </Text>
            </View>
          )}
          <Text variant="bodySmall" style={{ color: colors.outline }}>
            {r.at.toLocaleString()}
          </Text>
        </View>
        <Text style={{ marginTop: 6, fontWeight: '600' }} numberOfLines={open ? undefined : 3} selectable={open}>
          {r.message}
        </Text>
        <Text variant="bodySmall" style={{ marginTop: 4, color: colors.onSurfaceVariant }}>
          {meta.join(' · ')}
        </Text>
      </Pressable>
      {open && (
        <View style={{ marginTop: 10 }}>
          {r.stack != null && (
            <Text selectable variant="bodySmall" style={{ fontFamily: 'monospace', color: colors.onSurfaceVariant }}>
              {r.stack}
            </Text>
          )}
          {r.userAgent != null && (
            <Text selectable variant="bodySmall" style={{ marginTop: 8, color: colors.outline }}>
              {r.userAgent}
            </Text>
          )}
          <Button compact style={{ alignSelf: 'flex-start', marginTop: 4 }} onPress={() => setOpen(false)}>
            Less
          </Button>
        </View>
      )}
    </AppCard>
  );
}
