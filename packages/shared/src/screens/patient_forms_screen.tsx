import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';

import { ContentWidth } from '../app/adaptive';
import type { WaitingForm } from '../models/desk';
import type { Patient } from '../models/patient';
import { invalidatePatientLists } from '../queries/catalog';
import { usePossibleDuplicates, useWaitingForms } from '../queries/desk';
import { useRepository } from '../state/platform';
import { useAppTheme } from '../theme/clinic_theme';
import { AsyncView, describeError } from '../ui/async_view';
import { Icon } from '../ui/icon';
import { AppCard, Avatar, EmptyState, ListTile, Notice, SectionHeader, Wrap } from '../ui/kit';
import { type Close, useOverlay } from '../ui/overlay';
import { BarAction, Page } from '../ui/page';
import { formatDay } from '../util/dates';
import { FormQrCard } from '../widgets/form_qr';
import { PossibleDuplicateTiles } from '../widgets/possible_duplicates';
import { PatientPicker } from './billing_screen';
import { IntakeAnswers } from './intake_screens';

/// Forms patients sent from the clinic's QR code, waiting for someone to
/// check who they are. Nothing here is a record yet: staff add each as a new
/// patient, put it on a chart already on file, or discard it. The QR code and
/// its poster are here too.
export function PatientFormsScreen({ onOpenPatient }: { onOpenPatient: (patientId: string) => void }) {
  const { colors } = useAppTheme();
  const qc = useQueryClient();
  const overlay = useOverlay();
  const forms = useWaitingForms();
  const refresh = () => void qc.invalidateQueries({ queryKey: ['waitingForms'] });

  const review = async (form: WaitingForm) => {
    const chartId = await overlay.showPage<string>((close) => <ReviewFormPage form={form} close={close} />);
    refresh();
    if (chartId) onOpenPatient(chartId);
  };

  return (
    <Page
      title="Patient forms"
      back="/patients"
      maxWidth={ContentWidth.list}
      actions={<BarAction icon="refresh" label="Refresh" onPress={refresh} />}
    >
      <AsyncView value={forms} padded onRetry={refresh}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState icon="assignment-turned-in" title="No forms waiting" message="Forms patients send from your QR code appear here for you to check." />
          ) : (
            <View style={{ gap: 8 }}>
              {list.map((f) => (
                <AppCard key={f.id}>
                  <ListTile
                    onPress={() => void review(f)}
                    leading={<Avatar label={f.patient.initials} />}
                    title={f.patient.name}
                    subtitle={[
                      `Sent ${format(f.submittedAt, 'MMM d, h:mm a')}`,
                      ...(f.patient.phone !== '' ? [f.patient.phone] : []),
                      ...(f.hasAccount ? ['Has an account'] : []),
                    ].join(' · ')}
                    trailing={<Icon name="chevron-right" color={colors.outline} />}
                  />
                </AppCard>
              ))}
            </View>
          )
        }
      </AsyncView>
      <SectionHeader style={{ marginTop: 32 }}>Your QR code</SectionHeader>
      <FormQrCard />
    </Page>
  );
}

/// One form in full, and what to do with it. Closes with the chart it went
/// to, or nothing when it was discarded or left waiting.
function ReviewFormPage({ form, close }: { form: WaitingForm; close: Close<string> }) {
  const { colors } = useAppTheme();
  const qc = useQueryClient();
  const repo = useRepository();
  const overlay = useOverlay();
  const p = form.patient;
  const matches = usePossibleDuplicates({ fullName: p.name, phone: p.phone, dateOfBirth: p.dateOfBirth == null ? null : formatDay(p.dateOfBirth) });
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<string | void>, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const chartId = await work();
      overlay.snack(done);
      close(chartId ?? undefined);
    } catch (e) {
      overlay.snack(describeError(e));
    } finally {
      setBusy(false);
      for (const k of ['patient', 'intake']) void qc.invalidateQueries({ queryKey: [k] });
      invalidatePatientLists(qc);
    }
  };

  const addNew = async () => {
    if (matches.length > 0) {
      const ok = await overlay.confirm({
        title: 'Add as a new patient?',
        message: `${matches.length === 1 ? 'A chart' : `${matches.length} charts`} on file may already be ${p.name}. Two charts split a patient's history.`,
        confirmLabel: 'Add as new',
      });
      if (!ok) return;
    }
    await run(() => repo.acceptWaitingForm(form.id), `${p.name} added`);
  };

  const putOn = async (chart: Patient) => {
    const ok = await overlay.confirm({
      title: `Put this on ${chart.name}'s chart?`,
      message:
        'The answers replace the information form on that chart, and the contact details are updated. The name and birthday on file stay.' +
        (form.hasAccount ? ' Their account is not connected to the chart by this: give them the clinic’s join code.' : ''),
      confirmLabel: 'Update chart',
    });
    if (ok) await run(() => repo.acceptWaitingForm(form.id, chart.id), `${chart.name}'s chart updated`);
  };

  const pick = async () => {
    const chart = await overlay.showDialog<Patient>((done) => <PatientPicker title="Whose chart?" close={done} />);
    if (chart != null) await putOn(chart);
  };

  const discard = async () => {
    const ok = await overlay.confirm({
      title: 'Discard this form?',
      message: `The answers from ${p.name} are erased for good.`,
      confirmLabel: 'Discard',
      destructive: true,
    });
    if (ok) await run(() => repo.discardWaitingForm(form.id), 'Form discarded');
  };

  return (
    <Page title={p.name} subtitle={`Sent ${format(form.submittedAt, 'MMM d, y · h:mm a')}`} maxWidth={ContentWidth.list}>
      <Notice icon="info-outline" style={{ marginBottom: 12 }}>
        Not a record yet. Check that this is the person in front of you, or someone you are expecting.
      </Notice>
      {matches.length > 0 && (
        <AppCard padding={16} color={colors.tertiaryContainer} style={{ marginBottom: 12 }}>
          <Text style={{ fontWeight: '700', color: colors.onTertiaryContainer }}>May already be on file</Text>
          <PossibleDuplicateTiles matches={matches} action="Use this chart" onPick={(chart) => void putOn(chart)} />
        </AppCard>
      )}
      <AppCard padding={16} style={{ marginBottom: 16 }}>
        <IntakeAnswers patient={p} intake={form.intake} showIdentity />
      </AppCard>
      <Wrap>
        <Button mode="contained" icon="person-add-alt-1" disabled={busy} onPress={() => void addNew()}>
          Add as new patient
        </Button>
        <Button mode="outlined" icon="person-search" disabled={busy} onPress={() => void pick()}>
          Put on another chart
        </Button>
        <Button textColor={colors.error} disabled={busy} onPress={() => void discard()}>
          Discard
        </Button>
      </Wrap>
    </Page>
  );
}
