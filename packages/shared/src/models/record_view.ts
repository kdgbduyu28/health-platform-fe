type Json = Record<string, any>;

/// One time a member of staff opened a patient's record, from
/// `public.record_view_entries` — see 20261220120000_record_views in
/// health-platform-be. Readable by the clinic's admins only.
export class RecordView {
  constructor(
    readonly id: number,
    readonly patientId: string,
    /// Null once the chart has been deleted.
    readonly patientName: string | null,
    readonly actorName: string | null,
    /// `admin`, `doctor`, `assistant`, or null.
    readonly actorRole: string | null,
    readonly source: RecordViewSource,
    readonly createdAt: Date,
  ) {}

  static fromJson(json: Json): RecordView {
    return new RecordView(
      Math.trunc(Number(json.id)),
      json.patient_id,
      json.patient_name ?? null,
      json.actor_name ?? null,
      json.actor_role ?? null,
      json.source === 'visit' ? 'visit' : 'chart',
      new Date(json.created_at),
    );
  }

  /// "Maria Santos (Doctor)".
  get byLine(): string {
    const name = this.actorName ?? 'Former user';
    const role = this.actorRole == null ? null : roleLabels[this.actorRole];
    return role == null ? name : `${name} (${role})`;
  }

  /// Where it was opened.
  get sourceLabel(): string {
    return this.source === 'visit' ? 'Opened a visit' : 'Opened the patient page';
  }
}

/// The patient's page, or one of their visits.
export type RecordViewSource = 'chart' | 'visit';

const roleLabels: Record<string, string | undefined> = { admin: 'Admin', doctor: 'Doctor', assistant: 'Front desk' };
