/// An authenticator app set up for two-step sign-in (see auth/mfa).
export type Authenticator = { id: string; name: string; createdAt: Date };

/// What adding an authenticator shows: a QR code (an SVG data URL), the
/// same secret as text for typing in by hand, and the otpauth:// link.
export type AuthenticatorSetup = { factorId: string; qrCode: string; secret: string; uri: string };

/// One crash report from the apps, as the platform operator reads it.
export type ProblemReport = {
  id: number;
  at: Date;
  app: string;
  message: string;
  stack: string | null;
  /// The page, without its query string.
  path: string | null;
  /// The build, as release.sh stamped it.
  release: string | null;
  userAgent: string | null;
  /// Who was signed in; null when nobody was.
  userEmail: string | null;
  /// Newer than the last report the operator marked seen.
  isNew: boolean;
};

/// One text message from a clinic, as its admins see it.
export type SmsMessage = {
  id: string;
  kind: string;
  phone: string;
  body: string;
  status: 'queued' | 'sending' | 'sent' | 'failed';
  error: string | null;
  createdAt: Date;
  sentAt: Date | null;
};

/// A patient's request under the Data Privacy Act: a copy of their data
/// (recorded when downloaded) or their account's deletion.
export type PrivacyRequest = {
  id: string;
  profileId: string | null;
  requesterName: string;
  requesterEmail: string | null;
  kind: 'export' | 'delete';
  details: string | null;
  status: 'open' | 'done' | 'declined';
  resolutionNote: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
};
