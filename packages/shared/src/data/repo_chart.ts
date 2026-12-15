import { AppNotification } from '../models/app_notification';
import type { AppRole } from '../models/app_role';
import { type AttachmentKind, ChartAttachment } from '../models/attachment';
import { ClinicReport } from '../models/clinic_report';
import { formatDay } from '../util/dates';

import { type Json, RepositoryBase, auth, must, run } from './repository_base';
import { MoneyRepository } from './repo_money';

/// Chart attachments, recall, reports and notifications.
export class ChartRepository extends MoneyRepository {
  // ── Chart attachments ────────────────────────────────────────────────────
  // 20261106120100_chart_attachments. Files in the private `chart-files`
  // bucket at <clinic>/<chart>/<random>.<ext>, each with a row that decides
  // who reads it. Clinicians write; a patient reads what was shared.

  static readonly attachmentBucket = 'chart-files';

  /// One chart's files, newest first.
  async fetchPatientAttachments(patientId: string): Promise<ChartAttachment[]> {
    const rows = await must(
      this.db.from('chart_attachments').select().eq('patient_id', patientId).order('created_at', { ascending: false }),
    );
    return (rows as Json[]).map(ChartAttachment.fromJson);
  }

  /// Uploads the file, then records it. If the record is refused the file
  /// is removed again, so nothing is left that nobody can read.
  async uploadAttachment(args: {
    clinicId: string;
    patientId: string;
    appointmentId?: string | null;
    kind: AttachmentKind;
    file: { name: string; type: string; size: number; blob: Blob };
    caption?: string | null;
    takenOn?: Date | null;
    sharedWithPatient?: boolean;
  }): Promise<void> {
    const dot = args.file.name.lastIndexOf('.');
    const ext = dot > 0 ? args.file.name.substring(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) : 'bin';
    const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const path = `${args.clinicId}/${args.patientId}/${random}.${ext || 'bin'}`;
    const bucket = this.db.storage.from(ChartRepository.attachmentBucket);
    const { error: uploadError } = await bucket.upload(path, args.file.blob, { contentType: args.file.type, upsert: false });
    if (uploadError) throw uploadError;
    try {
      await run(
        this.db.from('chart_attachments').insert({
          clinic_id: args.clinicId,
          patient_id: args.patientId,
          appointment_id: args.appointmentId ?? null,
          kind: args.kind,
          storage_path: path,
          file_name: args.file.name.slice(0, 255),
          mime_type: args.file.type,
          size_bytes: args.file.size,
          caption: args.caption?.trim() || null,
          taken_on: args.takenOn == null ? null : formatDay(args.takenOn),
          shared_with_patient: args.sharedWithPatient ?? false,
        }),
      );
    } catch (e) {
      await bucket.remove([path]);
      throw e;
    }
  }

  /// A link to the file that works for [seconds]. Only for a file whose row
  /// the caller can read.
  async attachmentUrl(storagePath: string, seconds = 3600): Promise<string> {
    const { data, error } = await this.db.storage.from(ChartRepository.attachmentBucket).createSignedUrl(storagePath, seconds);
    if (error) throw error;
    return data.signedUrl;
  }

  updateAttachment(
    id: string,
    changes: { caption?: string | null; kind?: AttachmentKind; takenOn?: Date | null; sharedWithPatient?: boolean },
  ): Promise<void> {
    const row: Json = {};
    if (changes.caption !== undefined) row.caption = changes.caption?.trim() || null;
    if (changes.kind !== undefined) row.kind = changes.kind;
    if (changes.takenOn !== undefined) row.taken_on = changes.takenOn == null ? null : formatDay(changes.takenOn);
    if (changes.sharedWithPatient !== undefined) row.shared_with_patient = changes.sharedWithPatient;
    return run(this.db.from('chart_attachments').update(row).eq('id', id));
  }

  /// How many files the clinic keeps and their size. Clinicians (admins
  /// included) read every row, so this needs no function of its own.
  async fetchClinicAttachmentUsage(clinicId: string): Promise<{ count: number; bytes: number }> {
    const rows = (await must(this.db.from('chart_attachments').select('size_bytes').eq('clinic_id', clinicId))) as Json[];
    return { count: rows.length, bytes: rows.reduce((sum, r) => sum + Number(r.size_bytes ?? 0), 0) };
  }

  /// The record, then the file.
  async deleteAttachment(a: ChartAttachment): Promise<void> {
    await run(this.db.from('chart_attachments').delete().eq('id', a.id));
    const { error } = await this.db.storage.from(ChartRepository.attachmentBucket).remove([a.storagePath]);
    if (error) throw error;
  }


  // ── Recall reminders ─────────────────────────────────────────────────────
  // 20261106120200_recall_reminders. The front desk and admins.

  /// Reminds every chart due for recall that has an account and was not
  /// reminded in the last 30 days. [dryRun] only counts them.
  async sendRecallReminders(clinicId: string, dryRun: boolean): Promise<number> {
    const n = await must(this.db.rpc('send_recall_reminders', { p_clinic_id: clinicId, p_dry_run: dryRun }));
    return Number(n ?? 0);
  }


  // ── Reports ──────────────────────────────────────────────────────────────
  // 20261102120000_clinic_report. Admins.

  async fetchClinicReport(clinicId: string, range: { from: Date; to: Date }): Promise<ClinicReport> {
    const row = await must(
      this.db.rpc('clinic_report', {
        p_clinic_id: clinicId,
        p_from: formatDay(range.from),
        p_to: formatDay(range.to),
      }),
    );
    return ClinicReport.fromJson(row as Json);
  }


  // ── Notifications ─────────────────────────────────────────────────────────

  /// The newest 100 entries in the signed-in account's inbox for [app],
  /// newest first. RLS sends each account only its own rows.
  async fetchNotifications(app: AppRole): Promise<AppNotification[]> {
    const uid = await this.uid();
    if (uid == null) return [];
    const rows = await must(
      this.db
        .from('notifications')
        .select()
        .eq('profile_id', uid)
        .eq('app', app)
        .order('created_at', { ascending: false })
        .limit(100),
    );
    return (rows as Json[]).map(AppNotification.fromJson);
  }

  /// Calls [onChange] whenever a row of the signed-in account's inbox is
  /// added, read or removed, over Realtime. Returns the unsubscribe.
  watchNotifications(uid: string, onChange: () => void): () => void {
    const channel = this.db
      .channel(`notifications:${uid}:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `profile_id=eq.${uid}` }, () =>
        onChange(),
      )
      .subscribe();
    return () => {
      void this.db.removeChannel(channel);
    };
  }

  /// Marks [ids] read; with none given, everything unread in [app].
  markNotificationsRead(app: AppRole, ids?: string[]): Promise<void> {
    let q = this.db
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('app', app)
      .is('read_at', null);
    if (ids != null) q = q.in('id', ids);
    return run(q);
  }

  /// Registers this browser for [app]'s pushes to the signed-in account.
  savePushSubscription(args: {
    app: AppRole;
    endpoint: string;
    p256dh: string;
    auth: string;
    userAgent?: string | null;
  }): Promise<void> {
    return run(
      this.db.rpc('save_push_subscription', {
        p_app: args.app,
        p_endpoint: args.endpoint,
        p_p256dh: args.p256dh,
        p_auth: args.auth,
        p_user_agent: args.userAgent ?? null,
      }),
    );
  }

  deletePushSubscription(endpoint: string): Promise<void> {
    return run(this.db.rpc('delete_push_subscription', { p_endpoint: endpoint }));
  }

  /// The notification kinds the signed-in account switched off in [app]. The
  /// database skips writing those (see 20260928120000 in the backend).
  async fetchNotificationMutes(app: AppRole): Promise<Set<string>> {
    const uid = await this.uid();
    if (uid == null) return new Set();
    const rows = await must(
      this.db.from('notification_mutes').select('kind').eq('profile_id', uid).eq('app', app),
    );
    return new Set((rows as Json[]).map((r) => r.kind as string));
  }

  /// Switches [kind] on or off for the signed-in account in [app].
  async setNotificationMuted(app: AppRole, kind: string, muted: boolean): Promise<void> {
    const uid = await this.uid();
    if (uid == null) throw new Error('Sign in first.');
    const table = this.db.from('notification_mutes');
    if (muted) {
      await run(table.upsert({ profile_id: uid, app, kind }, { ignoreDuplicates: true }));
      return;
    }
    await run(table.delete().eq('profile_id', uid).eq('app', app).eq('kind', kind));
  }

}
