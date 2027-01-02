import { SupabaseConfig } from '../config/supabase_config';
import type { AppRole } from '../models/app_role';
import type { Authenticator, AuthenticatorSetup, PrivacyRequest, ProblemReport, SmsMessage } from '../models/security';
import { StaffInvite, StaffRequest } from '../models/staff_invite';
import { formatDay } from '../util/dates';

import { DatabaseError, type Json, auth, must, run, signUpReturnAddress, utc } from './repository_base';
import { ChartRepository } from './repo_chart';

/// Onboarding, staff codes, sign-in, two-step sign-in, problem reports,
/// texts, booking without an account and privacy requests.
export class AccountRepository extends ChartRepository {
  // ── Onboarding ────────────────────────────────────────────────────────────

  /// Attaches the signed-in account to the clinic with this code, creating
  /// their chart there. Returns the clinic id. Safe to repeat.
  async joinClinic(code: string): Promise<string> {
    return (await must(this.db.rpc('join_clinic', { p_join_code: code }))) as string;
  }

  /// Grants [role] at [clinicId] to the account registered under [email].
  /// Admin-only; the account must already exist. [branchLocked] makes an
  /// admin a branch admin, and only a full admin may grant either kind.
  inviteStaff(args: { clinicId: string; email: string; role: AppRole; branchLocked?: boolean }): Promise<void> {
    return run(
      this.db.rpc('invite_staff', {
        p_clinic_id: args.clinicId,
        p_email: args.email,
        p_role: args.role,
        p_branch_locked: args.branchLocked ?? false,
      }),
    );
  }

  removeStaff(args: { clinicId: string; profileId: string }): Promise<void> {
    return run(this.db.rpc('remove_staff', { p_clinic_id: args.clinicId, p_profile_id: args.profileId }));
  }

  /// Updates the clinic's own presentation and contact details. The database
  /// only lets an admin write those columns — name, logo, colour, contact,
  /// timezone, join code — and not the clinic's type, slug or active status.
  updateClinic(clinicId: string, changes: Json): Promise<void> {
    return run(this.db.from('clinics').update(changes).eq('id', clinicId));
  }

  /// Issues a fresh join code, invalidating the old one. Returns the new code.
  async rotateJoinCode(clinicId: string): Promise<string> {
    return (await must(this.db.rpc('rotate_join_code', { p_clinic_id: clinicId }))) as string;
  }


  // ── Staff codes ───────────────────────────────────────────────────────────

  /// Every staff code issued at [clinicId] and what became of it, newest
  /// first. Readable by the clinic's admins, branch admins included.
  async fetchStaffInvites(clinicId: string): Promise<StaffInvite[]> {
    const rows = await must(
      this.db.from('staff_invites').select().eq('clinic_id', clinicId).order('created_at', { ascending: false }),
    );
    return (rows as Json[]).map(StaffInvite.fromJson);
  }

  /// Issues a single-use code for one doctor or assistant. [doctorId] says
  /// which roster entry it is for, when the doctor is on the roster already.
  async createStaffInvite(args: {
    clinicId: string;
    role: AppRole;
    label?: string | null;
    doctorId?: string | null;
  }): Promise<StaffInvite> {
    const row = await must(
      this.db.rpc('create_staff_invite', {
        p_clinic_id: args.clinicId,
        p_role: args.role,
        p_label: args.label ?? null,
        ...(args.doctorId != null ? { p_doctor_id: args.doctorId } : {}),
      }),
    );
    return StaffInvite.fromJson(row as Json);
  }

  revokeStaffInvite(inviteId: string): Promise<void> {
    return run(this.db.rpc('revoke_staff_invite', { p_invite_id: inviteId }));
  }

  /// Approves or rejects a request. Approving a doctor needs either an
  /// unlinked roster entry at the clinic ([doctorId]) or a [specialty] to
  /// create one with.
  decideStaffRequest(args: {
    inviteId: string;
    approve: boolean;
    doctorId?: string | null;
    specialty?: string | null;
  }): Promise<void> {
    return run(
      this.db.rpc('decide_staff_request', {
        p_invite_id: args.inviteId,
        p_approve: args.approve,
        p_doctor_id: args.doctorId ?? null,
        p_specialty: args.specialty ?? null,
      }),
    );
  }

  /// Files a request to join a clinic as [app] — the app the code was typed
  /// into. Grants nothing until an admin approves.
  redeemStaffInvite(code: string, app: AppRole): Promise<void> {
    return run(this.db.rpc('redeem_staff_invite', { p_code: code, p_app_role: app }));
  }

  /// The signed-in account's own requests, newest first.
  async fetchMyStaffRequests(): Promise<StaffRequest[]> {
    if ((await this.uid()) == null) return [];
    const rows = await must(this.db.rpc('my_staff_requests'));
    return ((rows ?? []) as Json[]).map(StaffRequest.fromJson);
  }


  // ── Auth ──────────────────────────────────────────────────────────────────

  // [captchaToken] on sign-in, sign-up and the reset code: Supabase Auth
  // requires one from Cloudflare Turnstile once CAPTCHA protection is on, and
  // ignores it while it is off. See useHumanCheck.

  async signIn(email: string, password: string, captchaToken?: string | null): Promise<void> {
    await auth(
      this.db.auth.signInWithPassword({ email, password, options: { captchaToken: captchaToken ?? undefined } }),
    );
  }

  /// Leaves for Google's sign-in page; Google sends the browser back to
  /// [redirectTo], where Supabase finishes signing in as the page loads (see
  /// createPlatform). The first time, this also creates the account — with
  /// the name Google gives, which handle_new_user reads as `full_name`.
  ///
  /// Web only. [redirectTo] must match Supabase Auth's redirect allow list,
  /// or Supabase sends the browser to its Site URL instead.
  async signInWithGoogle(redirectTo: string): Promise<void> {
    await auth(
      this.db.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo, queryParams: { prompt: 'select_account' } },
      }),
    );
  }

  /// Whether Supabase Auth has Google switched on, from its public
  /// settings. False when it cannot tell: the button would only lead to an
  /// error page.
  async googleSignInEnabled(): Promise<boolean> {
    try {
      const res = await fetch(`${SupabaseConfig.url}/auth/v1/settings`, {
        headers: { apikey: SupabaseConfig.publishableKey },
      });
      if (!res.ok) return false;
      const body = (await res.json()) as { external?: { google?: boolean } };
      return body.external?.google === true;
    } catch {
      return false;
    }
  }

  /// The policy versions the signed-in account has acknowledged, as
  /// `privacy@2026-09-30` / `terms@2026-09-30`.
  async fetchMyPolicyAcknowledgements(): Promise<Set<string>> {
    const rows = await must(this.db.from('policy_acknowledgements').select('document, version'));
    return new Set(((rows ?? []) as Json[]).map((r) => `${r.document}@${r.version}`));
  }

  /// Records that the signed-in account was shown [version] of [document]
  /// and agreed. Acknowledging the same version twice keeps the first time.
  acknowledgePolicy(document: 'privacy' | 'terms', version: string): Promise<void> {
    return run(this.db.rpc('acknowledge_policy', { p_document: document, p_version: version }));
  }

  /// Emails a one-time recovery code. Supabase answers the same whether or
  /// not the address has an account, so this reveals nothing about who
  /// signed up.
  ///
  /// The email must show `{{ .Token }}`: the default template only has a
  /// link, and this app asks for the code instead (see the backend README).
  async sendPasswordResetCode(email: string, captchaToken?: string | null): Promise<void> {
    await auth(this.db.auth.resetPasswordForEmail(email.trim(), { captchaToken: captchaToken ?? undefined }));
  }

  /// Exchanges the emailed code for a session, then sets the new password.
  ///
  /// Verifying signs the user in. That is why these are two steps the caller
  /// can drive separately: if the password update fails after a good code, a
  /// retry must not spend the code a second time.
  async verifyPasswordResetCode(email: string, code: string): Promise<void> {
    await auth(this.db.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'recovery' }));
  }

  /// Sets a new password for the signed-in account.
  async changePassword(newPassword: string): Promise<void> {
    await auth(this.db.auth.updateUser({ password: newPassword }));
  }


  // ── Two-step sign-in (see auth/mfa) ───────────────────────────────────────

  /// The account's authenticator apps that are set up, oldest first.
  async fetchAuthenticators(): Promise<Authenticator[]> {
    const { data } = await auth(this.db.auth.mfa.listFactors());
    return (data?.totp ?? [])
      .map((f) => ({ id: f.id, name: f.friendly_name ?? 'Authenticator app', createdAt: new Date(f.created_at) }))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  /// Starts adding an authenticator: the QR code to scan (an SVG data URL)
  /// and the same secret as text, for typing in. Nothing is required of the
  /// account until [confirmAuthenticator] succeeds. [issuer] is the name the
  /// authenticator app shows the code under.
  async startAuthenticator(issuer: string): Promise<AuthenticatorSetup> {
    // A setup abandoned half-way leaves an unverified factor behind; clear
    // those so they do not pile up.
    const { data: list } = await auth(this.db.auth.mfa.listFactors());
    for (const f of list?.all ?? []) {
      if (f.factor_type === 'totp' && f.status !== 'verified') {
        await auth(this.db.auth.mfa.unenroll({ factorId: f.id }));
      }
    }
    const { data } = await auth(
      this.db.auth.mfa.enroll({
        factorType: 'totp',
        issuer,
        // Must be unique among the account's factors.
        friendlyName: `Authenticator app, ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
      }),
    );
    if (data == null) throw new Error('Could not start setting up the authenticator.');
    return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri };
  }

  /// Finishes adding an authenticator with the first code it shows. From
  /// then on the account needs a code at every sign-in.
  async confirmAuthenticator(factorId: string, code: string): Promise<void> {
    await auth(this.db.auth.mfa.challengeAndVerify({ factorId, code }));
  }

  /// The second step of signing in: checks [code] against the account's
  /// authenticators, newest first, and raises the session to aal2.
  async verifyAuthenticatorCode(code: string): Promise<void> {
    const factors = (await this.fetchAuthenticators()).reverse();
    if (factors.length === 0) throw new Error('This account has no authenticator app set up.');
    let last: unknown = null;
    for (const f of factors) {
      try {
        await auth(this.db.auth.mfa.challengeAndVerify({ factorId: f.id, code }));
        return;
      } catch (e) {
        last = e;
      }
    }
    throw last;
  }

  /// Removes an authenticator. Takes a session that has passed the code
  /// check; with the last one gone, a password is enough again.
  async removeAuthenticator(factorId: string): Promise<void> {
    await auth(this.db.auth.mfa.unenroll({ factorId }));
    // The session still names the removed factor until it is refreshed.
    await auth(this.db.auth.refreshSession());
  }


  // ── Problem reports (platform operator only) ──────────────────────────────

  /// Whether this account may read the apps' crash reports.
  async isPlatformOperator(): Promise<boolean> {
    if ((await this.uid()) == null) return false;
    return ((await must(this.db.rpc('is_platform_operator'))) as boolean | null) ?? false;
  }

  /// Crash reports from the last [days] days, newest first.
  async fetchProblemReports(days = 7): Promise<ProblemReport[]> {
    const rows = await must(this.db.rpc('recent_client_errors', { p_days: days }));
    return ((rows ?? []) as Json[]).map((r) => ({
      id: Number(r.id),
      at: new Date(r.created_at as string),
      app: r.app as string,
      message: r.message as string,
      stack: (r.stack as string | null) ?? null,
      path: (r.path as string | null) ?? null,
      release: (r.release as string | null) ?? null,
      userAgent: (r.user_agent as string | null) ?? null,
      userEmail: (r.user_email as string | null) ?? null,
      isNew: r.is_new === true,
    }));
  }

  /// How many reports came in since the operator last looked. Zero for
  /// everyone else.
  async fetchNewProblemCount(): Promise<number> {
    if ((await this.uid()) == null) return 0;
    return Number((await must(this.db.rpc('new_client_error_count'))) ?? 0);
  }

  markProblemReportsSeen(throughId: number): Promise<void> {
    return run(this.db.rpc('mark_client_errors_seen', { p_through: throughId }));
  }


  // ── Text messages ─────────────────────────────────────────────────────────

  /// The clinic's latest texts, newest first. Admins only; booking codes are
  /// never shown.
  async fetchSmsLog(clinicId: string, limit = 50): Promise<SmsMessage[]> {
    const rows = await must(
      this.db
        .from('sms_outbox')
        .select('id, kind, phone, body, status, error, created_at, sent_at')
        .eq('clinic_id', clinicId)
        .order('created_at', { ascending: false })
        .limit(limit),
    );
    return ((rows ?? []) as Json[]).map((r) => ({
      id: r.id as string,
      kind: r.kind as string,
      phone: r.phone as string,
      body: r.body as string,
      status: r.status as SmsMessage['status'],
      error: (r.error as string | null) ?? null,
      createdAt: new Date(r.created_at as string),
      sentAt: r.sent_at == null ? null : new Date(r.sent_at as string),
    }));
  }

  /// Texts sent for the clinic since the first of this month.
  async countSmsThisMonth(clinicId: string): Promise<number> {
    const start = new Date();
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
    const { count, error } = await this.db
      .from('sms_outbox')
      .select('id', { count: 'exact', head: true })
      .eq('clinic_id', clinicId)
      .eq('status', 'sent')
      .gte('created_at', start.toISOString());
    if (error) throw DatabaseError.from(error);
    return count ?? 0;
  }

  async fetchMySmsOptOut(): Promise<boolean> {
    return ((await must(this.db.rpc('my_sms_opt_out'))) as boolean | null) ?? false;
  }

  setMySmsOptOut(optOut: boolean): Promise<void> {
    return run(this.db.rpc('set_sms_opt_out', { p_opt_out: optOut }));
  }


  // ── Booking without an account ────────────────────────────────────────────

  /// A doctor's open times on [day] for a visitor at the clinic's public
  /// page. Empty unless the clinic takes guest bookings.
  async fetchGuestSlots(args: { slug: string; doctorId: string; day: Date; serviceId: string | null }): Promise<Date[]> {
    const rows = await must(
      this.db.rpc('guest_available_slots', {
        p_slug: args.slug,
        p_doctor_id: args.doctorId,
        p_date: formatDay(args.day),
        p_service_id: args.serviceId,
      }),
    );
    return ((rows ?? []) as string[]).map((s) => new Date(s));
  }

  /// Texts a 6-digit code to [phone].
  sendGuestBookingCode(slug: string, phone: string): Promise<void> {
    return run(this.db.rpc('start_guest_booking', { p_slug: slug, p_phone: phone }));
  }

  /// Files the booking request with the texted code. False when the code
  /// was wrong (the attempt still counts).
  async confirmGuestBooking(args: {
    slug: string;
    phone: string;
    code: string;
    fullName: string;
    doctorId: string;
    serviceId: string;
    startsAt: Date;
  }): Promise<boolean> {
    const id = await must(
      this.db.rpc('confirm_guest_booking', {
        p_slug: args.slug,
        p_phone: args.phone,
        p_code: args.code,
        p_full_name: args.fullName,
        p_doctor_id: args.doctorId,
        p_service_id: args.serviceId,
        p_scheduled_at: utc(args.startsAt),
      }),
    );
    return id != null;
  }


  // ── Two-step sign-in, by clinic ───────────────────────────────────────────

  /// Whether a clinic this account works at requires two-step sign-in, and
  /// whether this session meets it.
  async fetchMfaRequirement(): Promise<{ requiredByClinic: boolean; satisfied: boolean }> {
    const r = ((await must(this.db.rpc('my_mfa_requirement'))) ?? {}) as Json;
    return { requiredByClinic: r.required_by_clinic === true, satisfied: r.satisfied !== false };
  }


  // ── Privacy requests (RA 10173) ───────────────────────────────────────────

  /// Everything the platform holds about the signed-in person, as JSON.
  async exportMyData(): Promise<Json> {
    return ((await must(this.db.rpc('export_my_data'))) ?? {}) as Json;
  }

  /// Asks the clinic(s) to delete the account and its data.
  requestAccountDeletion(details: string | null): Promise<void> {
    return run(this.db.rpc('file_privacy_request', { p_kind: 'delete', p_details: details }));
  }

  /// The requests this account can see: its own, or — for a clinic admin —
  /// those from the clinic's patients. Newest first.
  async fetchPrivacyRequests(): Promise<PrivacyRequest[]> {
    const rows = await must(
      this.db.from('privacy_requests').select('*').order('created_at', { ascending: false }).limit(100),
    );
    return ((rows ?? []) as Json[]).map((r) => ({
      id: r.id as string,
      profileId: (r.profile_id as string | null) ?? null,
      requesterName: r.requester_name as string,
      requesterEmail: (r.requester_email as string | null) ?? null,
      kind: r.kind as PrivacyRequest['kind'],
      details: (r.details as string | null) ?? null,
      status: r.status as PrivacyRequest['status'],
      resolutionNote: (r.resolution_note as string | null) ?? null,
      createdAt: new Date(r.created_at as string),
      resolvedAt: r.resolved_at == null ? null : new Date(r.resolved_at as string),
    }));
  }

  resolvePrivacyRequest(id: string, status: 'done' | 'declined', note: string | null): Promise<void> {
    return run(this.db.rpc('resolve_privacy_request', { p_id: id, p_status: status, p_note: note }));
  }

  /// Creates an account and nothing else. Access is granted separately: a
  /// patient joins a clinic with its code, staff are added by a clinic admin.
  /// [privacyPolicyVersion] and [termsVersion] are what the person agreed to;
  /// the database records them against the new account (RA 10173).
  async signUp(
    email: string,
    password: string,
    fullName: string,
    opts: {
      captchaToken?: string | null;
      privacyPolicyVersion?: string;
      termsVersion?: string;
      /// From submitIntakeForm: ties the form just sent to this account.
      intakeClaim?: string;
      /// Where the confirmation email leads, when not back to this page.
      returnTo?: string;
    } = {},
  ): Promise<void> {
    await auth(
      this.db.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName,
            ...(opts.privacyPolicyVersion != null ? { privacy_policy_version: opts.privacyPolicyVersion } : {}),
            ...(opts.termsVersion != null ? { terms_version: opts.termsVersion } : {}),
            ...(opts.intakeClaim != null ? { intake_claim: opts.intakeClaim } : {}),
          },
          captchaToken: opts.captchaToken ?? undefined,
          emailRedirectTo: opts.returnTo ?? signUpReturnAddress(),
        },
      }),
    );
  }

  /// Signs out — after unhooking this browser's push notifications, so the
  /// next person to use it does not receive this account's. That step never
  /// holds up signing out.
  async signOut(): Promise<void> {
    if (this.beforeSignOut) {
      try {
        await Promise.race([
          this.beforeSignOut(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000)),
        ]);
      } catch {
        // Never holds up signing out.
      }
    }
    await auth(this.db.auth.signOut());
  }
}
