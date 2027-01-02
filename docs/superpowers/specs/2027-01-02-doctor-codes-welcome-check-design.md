# Doctor codes, "You're signed in", and a quieter security check

Approved 2027-01-02. Nothing here goes live without a separate go-ahead.

## Why

- Admins could only find staff codes in Clinic settings. The Doctors page just
  added a name with no login, so a doctor who had registered had no obvious way in.
- Signing in dropped people into the app with no confirmation or next step.
- The Cloudflare box visibly reloaded after every press of a form's button.

## Design

1. **Codes from the Doctors page.** "Add doctor" offers *Add their details
   myself* or *They already have an account* (issues a code). A roster entry
   without a login gets *Give code*; that code remembers the entry, and the
   approval comes up with it already chosen. Doctor requests can be approved on
   the same page. Redeeming still needs an admin's approval; codes still work
   once and last 7 days.
2. **"You're signed in" after every real sign-in**: password, two-step code,
   Google, the emailed confirmation link, a finished password reset. Not on a
   reload or on reopening with a saved session. Clinic mark, name, role and
   clinic, or the next step for an account with no clinic here. One button.
3. **Security check.** A token is good for one request (Cloudflare's rule), so a
   new one is fetched only when the next request needs it, out of sight. The form
   shows its own steady "Security check passed" line. Cloudflare's box appears
   only when it wants a click. Switching between sign-in and sign-up keeps the
   same check.

## Approaches considered

- *Code bound by label only* (no migration): the admin would have to match names
  by hand at approval. Rejected: a wrong match gives a login the wrong schedule.
- *A `/welcome` route*: reachable by reload and by the back button. Rejected for
  an in-memory flag, which a reload drops.
- *One Cloudflare pass reused for several requests*: needs our own server to vouch
  for it, and weakens the protection. Rejected.

## Order of release

Migration `20270102120000_staff_code_for_doctor.sql` first, then the apps. The
apps now live keep working with the migration applied.
