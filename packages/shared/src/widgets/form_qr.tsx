import { useQueryClient } from '@tanstack/react-query';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import Svg, { Path, Rect } from 'react-native-svg';

import { buildFormPosterHtml } from '../billing/form_poster';
import { patientAppUrl } from '../config/supabase_config';
import type { Clinic } from '../models/clinic';
import type { IntakeFormLink } from '../models/desk';
import { copyText, openExternal, printHtml } from '../platform/browser';
import { useCurrentClinicRole } from '../queries/clinical';
import { useCurrentClinic } from '../queries/clinic';
import { useIntakeFormLink } from '../queries/desk';
import { useRepository } from '../state/platform';
import { clinicImageUrl } from '../theme/brand';
import { useAppTheme } from '../theme/clinic_theme';
import { AsyncView, describeError } from '../ui/async_view';
import { AppCard, Wrap } from '../ui/kit';
import { useOverlay } from '../ui/overlay';
import { qrPath } from '../util/qr';

export function QrCode({ text, size = 180 }: { text: string; size?: number }) {
  const qr = qrPath(text);
  return (
    <View accessible accessibilityLabel="QR code" style={{ borderRadius: 8, overflow: 'hidden', width: size, height: size }}>
      <Svg width={size} height={size} viewBox={`0 0 ${qr.size} ${qr.size}`}>
        <Rect width={qr.size} height={qr.size} fill="#ffffff" />
        <Path d={qr.path} fill="#000000" />
      </Svg>
    </View>
  );
}

/// The clinic's public form: its QR code, a poster to print, and for an admin
/// turning it on or off and replacing the code.
export function FormQrCard() {
  const qc = useQueryClient();
  const clinic = useCurrentClinic().value ?? null;
  const link = useIntakeFormLink();
  if (clinic == null) return null;
  return (
    <AppCard padding={16}>
      <AsyncView value={link} padded onRetry={() => void qc.invalidateQueries({ queryKey: ['intakeFormLink'] })}>
        {(l) => <FormQr clinic={clinic} link={l} />}
      </AsyncView>
    </AppCard>
  );
}

function FormQr({ clinic, link }: { clinic: Clinic; link: IntakeFormLink | null }) {
  const { colors } = useAppTheme();
  const qc = useQueryClient();
  const overlay = useOverlay();
  const repo = useRepository();
  const isAdmin = useCurrentClinicRole().value === 'admin';
  const url = link == null ? null : `${patientAppUrl}/${clinic.slug}/form/${link.code}`;

  const change = async (action: 'on' | 'off' | 'replace', done: string) => {
    try {
      await repo.setIntakeFormLink(clinic.id, action);
      overlay.snack(done);
    } catch (e) {
      overlay.snack(describeError(e));
    } finally {
      void qc.invalidateQueries({ queryKey: ['intakeFormLink'] });
    }
  };

  if (link == null || !link.enabled || url == null) {
    return (
      <>
        <Text style={{ color: colors.onSurfaceVariant }}>
          Put a QR code at the front desk or on your page. Patients fill in the whole information form on their own phone, without an account. You check each one
          before it becomes a record.
        </Text>
        <View style={{ marginTop: 12, alignItems: 'flex-start' }}>
          {isAdmin ? (
            <Button mode="contained" icon="qr-code-2" onPress={() => void change('on', 'The form is open')}>
              Turn on
            </Button>
          ) : (
            <Text>An admin can turn it on in the clinic settings.</Text>
          )}
        </View>
      </>
    );
  }

  const replace = async () => {
    const ok = await overlay.confirm({
      title: 'Make a new code?',
      message: 'Posters and links with the current code stop working at once. Print the new poster after this.',
      confirmLabel: 'New code',
    });
    if (ok) await change('replace', 'New code made. Print the new poster.');
  };
  const turnOff = async () => {
    const ok = await overlay.confirm({
      title: 'Close the form?',
      message: 'Scanning the code will say the form is closed. Forms already sent stay here, and the same code works again when you turn it back on.',
      confirmLabel: 'Close the form',
      destructive: true,
    });
    if (ok) await change('off', 'The form is closed');
  };
  const print = () => {
    if (!printHtml(buildFormPosterHtml({ clinic, url, logoSrc: clinicImageUrl }))) overlay.snack('Printing works in the web app.');
  };

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 20 }}>
      <QrCode text={url} />
      <View style={{ flex: 1, minWidth: 240 }}>
        <Text style={{ color: colors.onSurfaceVariant }}>Patients scan this to fill in their form on their own phone. No account needed.</Text>
        <Text selectable style={{ marginTop: 8, fontSize: 12 }}>
          {url}
        </Text>
        <Wrap align="center" style={{ marginTop: 12 }}>
          <Button mode="contained" icon="print" onPress={print}>
            Print poster
          </Button>
          <Button
            mode="outlined"
            icon="content-copy"
            onPress={async () => overlay.snack((await copyText(url)) ? 'Link copied' : 'Could not copy the link')}
          >
            Copy link
          </Button>
          <Button icon="open-in-new" onPress={() => openExternal(url)}>
            Open
          </Button>
          {isAdmin && (
            <>
              <Button icon="refresh" onPress={() => void replace()}>
                New code
              </Button>
              <Button onPress={() => void turnOff()}>Turn off</Button>
            </>
          )}
        </Wrap>
      </View>
    </View>
  );
}
