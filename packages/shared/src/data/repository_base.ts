import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';

export type Json = Record<string, any>;

/// A failed database call. Carries PostgREST's code (`P0001` for a message
/// the database wrote for people, `23505` for a unique violation…) so
/// `describeError` can pick the right words.
export class DatabaseError extends Error {
  constructor(
    message: string,
    readonly code: string | null,
    readonly details: string | null = null,
    readonly hint: string | null = null,
  ) {
    super(message);
    this.name = 'DatabaseError';
  }

  static from(e: PostgrestError): DatabaseError {
    return new DatabaseError(e.message, e.code ?? null, e.details ?? null, e.hint ?? null);
  }
}

/// supabase-js reports failures in the result rather than throwing; every
/// call here throws instead, so a failed read reaches React Query as an error
/// and never as an empty list that looks like "nothing on file".
export async function must<T>(query: PromiseLike<{ data: T; error: PostgrestError | null }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw DatabaseError.from(error);
  return data;
}

/// Same, for a call whose answer nobody reads.
export async function run(query: PromiseLike<{ error: PostgrestError | null }>): Promise<void> {
  const { error } = await query;
  if (error) throw DatabaseError.from(error);
}

/// Throws Supabase Auth's error as it is: its message is already a sentence.
export async function auth<T extends { error: unknown }>(call: Promise<T>): Promise<T> {
  const result = await call;
  if (result.error) throw result.error;
  return result;
}

export function utc(d: Date): string {
  return d.toISOString();
}

/// Where the confirmation email's link lands: the page the person signed up
/// on, so each app (and a clinic's own link) brings them back to itself
/// rather than to Supabase's Site URL. Native builds have no page to return
/// to and leave it to the Site URL. Must be on Auth's redirect allow list.
export function signUpReturnAddress(): string | undefined {
  const href = typeof window !== 'undefined' ? window.location?.href : undefined;
  if (!href || !/^https?:/.test(href)) return undefined;
  const here = new URL(href);
  here.search = '';
  here.hash = '';
  return here.toString();
}

export function trimOrNull(s: string | null | undefined): string | null {
  const t = s?.trim() ?? '';
  return t === '' ? null : t;
}

/// What every part of the repository shares: the Supabase client, the
/// shapes PostgREST embeds, and the signed-in account. The parts extend one
/// another in a chain (core → records → money → chart → account → desk) and
/// HealthRepository is the last; split by area only to keep files readable.
export class RepositoryBase {
  constructor(
    protected readonly db: SupabaseClient,
    /// Runs while the session still exists: forgetting this browser's push
    /// subscription needs the account it belongs to.
    protected readonly beforeSignOut?: () => Promise<void>,
  ) {}

  protected static readonly clinicSelect = '*, clinic_type:clinic_types(display_name, icon_name, chart_kind)';

  protected static readonly patientSelect = '*, person:persons(*)';

  /// Each embed has exactly one foreign key behind it — PostgREST refuses to
  /// embed across two (PGRST201), which is why the migrations drop redundant
  /// single-column FKs whenever they add a composite one.
  protected static readonly appointmentSelect = '*, patient:patients(*, person:persons(*)), doctor:doctors(*)';

  protected static readonly invoiceSelect =
    '*, items:invoice_items(*), payments(*), ' +
    'patient:patients(*, person:persons(*)), ' +
    'appointment:appointments(service_name, scheduled_at, ' +
    'doctor:doctors(full_name))';

  protected static readonly historySelect = `${RepositoryBase.appointmentSelect}, visit_note:visit_notes(*, addenda:visit_note_addenda(*))`;

  /// The Supabase client underneath, for the few reads that are not worth a
  /// method here (the calendar feed token, the activity log).
  get client(): SupabaseClient {
    return this.db;
  }

  protected async uid(): Promise<string | null> {
    const { data } = await this.db.auth.getSession();
    return data.session?.user.id ?? null;
  }
}
