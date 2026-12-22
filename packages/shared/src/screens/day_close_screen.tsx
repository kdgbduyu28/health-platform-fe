import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';
import { Button, Divider, IconButton, Text } from 'react-native-paper';

import { ContentWidth, SplitColumns } from '../app/adaptive';
import { buildDayCloseHtml } from '../billing/day_close_print';
import { type DayClose, type DayVisit, cashForDrawer } from '../models/desk';
import { paymentMethodMeta } from '../models/invoice';
import { formatPeso } from '../models/money';
import { printHtml } from '../platform/browser';
import { useCurrentClinic, useMyProfile } from '../queries/clinic';
import { useDayClose } from '../queries/desk';
import { useAppTheme } from '../theme/clinic_theme';
import { AsyncView } from '../ui/async_view';
import { useDatePicker } from '../ui/fields';
import { Icon } from '../ui/icon';
import { AppCard, ListTile, Notice } from '../ui/kit';
import { useOverlay } from '../ui/overlay';
import { BarAction, Page } from '../ui/page';
import { addDays, isSameDay, startOfDay } from '../util/dates';

/// The end of the day, for whoever locks up: what came in and how, what the
/// drawer should hold, and every loose end — visits nobody closed, visits
/// nobody billed, bills still owed. Prints on one sheet.
///
/// For the front desk and admins. [onOpenVisit] and [onOpenInvoice] lead to
/// where a loose end is tidied up.
export function DayCloseScreen({
  onOpenVisit,
  onOpenInvoice,
  onOpenPatient,
}: {
  onOpenVisit?: (visitId: string) => void;
  onOpenInvoice: (id: string) => void;
  onOpenPatient: (id: string) => void;
}) {
  const qc = useQueryClient();
  const overlay = useOverlay();
  const pickDate = useDatePicker();
  const today = startOfDay(new Date());
  const [day, setDay] = useState(today);
  const clinic = useCurrentClinic().value ?? null;
  const me = useMyProfile().value ?? null;
  const async = useDayClose(day);
  const isToday = isSameDay(day, today);

  const print = () => {
    if (clinic == null || async.value == null) return;
    if (!printHtml(buildDayCloseHtml({ clinic, day: async.value, printedBy: me?.fullName ?? null }))) overlay.snack('Printing works in the web app.');
  };

  return (
    <Page
      title="End of day"
      back="/billing"
      maxWidth={ContentWidth.detail}
      actions={
        <>
          <BarAction icon="refresh" label="Refresh" onPress={() => void qc.invalidateQueries({ queryKey: ['dayClose'] })} />
          <BarAction icon="print" label="Print or save as PDF" disabled={async.value == null} onPress={print} />
        </>
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
        <IconButton icon="chevron-left" accessibilityLabel="The day before" onPress={() => setDay(addDays(day, -1))} />
        <Button
          icon="calendar-today"
          onPress={async () => {
            const picked = await pickDate({ initial: day, first: addDays(today, -365 * 5), last: today });
            if (picked) setDay(startOfDay(picked));
          }}
        >
          {isToday ? `Today, ${format(day, 'MMM d')}` : format(day, 'EEE, MMM d, y')}
        </Button>
        <IconButton icon="chevron-right" accessibilityLabel="The day after" disabled={isToday} onPress={() => setDay(addDays(day, 1))} />
      </View>
      <AsyncView value={async} padded onRetry={() => void qc.invalidateQueries({ queryKey: ['dayClose'] })}>
        {(d) => (d == null ? null : <Day day={d} onOpenVisit={onOpenVisit} onOpenInvoice={onOpenInvoice} onOpenPatient={onOpenPatient} />)}
      </AsyncView>
    </Page>
  );
}

function Day({
  day: d,
  onOpenVisit,
  onOpenInvoice,
  onOpenPatient,
}: {
  day: DayClose;
  onOpenVisit?: (visitId: string) => void;
  onOpenInvoice: (id: string) => void;
  onOpenPatient: (id: string) => void;
}) {
  const { colors } = useAppTheme();
  const loose = d.openVisits.length + d.unbilledVisits.length;
  const visitTile = (v: DayVisit) => (
    <ListTile
      key={v.id}
      dense
      paddingHorizontal={0}
      onPress={onOpenVisit && (() => onOpenVisit(v.id))}
      title={v.patientName}
      subtitle={`${format(v.scheduledAt, 'h:mm a')} · ${v.serviceName} · Dr. ${v.doctorName}${v.hasDraft ? ' · draft bill not issued' : ''}`}
      trailing={onOpenVisit && <Icon name="chevron-right" color={colors.outline} />}
    />
  );
  return (
    <SplitColumns
      startFlex={2}
      endFlex={3}
      start={
        <>
          <Section title="Money received">
            {d.byMethod.length === 0 && <Text style={{ paddingVertical: 8, color: colors.onSurfaceVariant }}>No payments this day.</Text>}
            {d.byMethod.map((m) => (
              <Line key={m.method} label={`${paymentMethodMeta[m.method].label} (${m.count})`} value={formatPeso(m.total)} />
            ))}
            <Divider style={{ marginVertical: 8 }} />
            <Line label="Total collected" value={formatPeso(d.collected)} strong />
            {d.expenses > 0 && <Line label="Expenses paid out" value={`−${formatPeso(d.expenses)}`} />}
            <Line label="Cash for the drawer" value={formatPeso(cashForDrawer(d))} strong />
            <Text style={{ marginTop: 6, fontSize: 12, color: colors.outline }}>
              Cash payments less expenses paid in cash. Add whatever the drawer started with.
            </Text>
            {d.noReceiptCount > 0 && (
              <Text style={{ marginTop: 6, fontSize: 12, color: colors.onSurfaceVariant }}>
                {d.noReceiptCount} of {d.paymentCount} payments have no official receipt number written down.
              </Text>
            )}
          </Section>
          <Section title="Visits">
            <Line label="Booked" value={`${d.visitCount}`} />
            <Line label="Done" value={`${d.completedCount}`} />
            <Line label="Did not come" value={`${d.noShowCount}`} />
            <Line label="Cancelled" value={`${d.cancelledCount}`} />
          </Section>
        </>
      }
      end={
        <>
          {loose === 0 && (
            <View style={{ marginBottom: 12 }}>
              <Notice icon="task-alt" tone="primary">
                Every visit is closed and billed.
              </Notice>
            </View>
          )}
          <List title="Visits not closed" hint="Mark each one done, or as a no-show." items={d.openVisits} render={visitTile} />
          <List title="Seen but not billed" items={d.unbilledVisits} render={visitTile} />
          <List
            title="Bills not fully paid"
            items={d.unpaidBills}
            render={(b) => (
              <ListTile
                key={b.id}
                dense
                paddingHorizontal={0}
                onPress={() => onOpenInvoice(b.id)}
                title={b.patientName}
                subtitle={b.number ?? 'Bill'}
                trailing={<Text style={{ fontWeight: '600', color: colors.error }}>{formatPeso(b.balance)}</Text>}
              />
            )}
          />
          <List
            title="Payments voided"
            items={d.voidedPayments}
            render={(p) => (
              <ListTile
                key={p.id}
                dense
                paddingHorizontal={0}
                onPress={() => onOpenInvoice(p.invoiceId)}
                title={`${p.patientName} · ${paymentMethodMeta[p.method].label}`}
                subtitle={[p.number ?? 'Bill', p.reason, p.voidedBy == null ? null : `by ${p.voidedBy}`].filter(Boolean).join(' · ')}
                trailing={<Text style={{ textDecorationLine: 'line-through' }}>{formatPeso(p.amount)}</Text>}
              />
            )}
          />
          <List
            title="New patients"
            items={d.newPatients}
            render={(p) => <ListTile key={p.id} dense paddingHorizontal={0} onPress={() => onOpenPatient(p.id)} title={p.name} />}
          />
        </>
      }
    />
  );
}

function List<T>({ title, hint, items, render }: { title: string; hint?: string; items: T[]; render: (item: T) => ReactNode }) {
  const { colors } = useAppTheme();
  if (items.length === 0) return null;
  return (
    <Section title={`${title} (${items.length})`}>
      {hint != null && <Text style={{ fontSize: 12, color: colors.onSurfaceVariant }}>{hint}</Text>}
      {items.map(render)}
    </Section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <AppCard padding={16} style={{ marginBottom: 12 }}>
      <Text style={{ fontWeight: '700', marginBottom: 4 }}>{title}</Text>
      {children}
    </AppCard>
  );
}

function Line({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  const { colors } = useAppTheme();
  return (
    <View style={{ flexDirection: 'row', paddingVertical: 3 }}>
      <Text style={{ flex: 1, color: strong ? undefined : colors.onSurfaceVariant, fontWeight: strong ? '700' : '400' }}>{label}</Text>
      <Text style={{ fontWeight: strong ? '700' : '500' }}>{value}</Text>
    </View>
  );
}
