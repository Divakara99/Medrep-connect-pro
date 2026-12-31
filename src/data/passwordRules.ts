/**
 * Password policy — one minimum for every account.
 *
 * Every account needs at least 6 characters: job seekers and administrators alike (confirmed by the owner; there is no maximum —
 * longer passwords keep working unchanged). The constants keep their separate
 * names so callers that ask for "the staff rule" keep working, but both rules
 * are the same 6-character minimum now.
 *
 * Password recovery resolves the minimum from the account's role. The user
 * and admin rules currently both resolve to six characters.
 *
 * These checks are a convenience for the user, not the security boundary: the
 * Supabase Auth project's own **minimum password length** setting must be 6
 * (or lower), otherwise the Auth service rejects a short password even though
 * this app accepts it. See DEPLOY.md / ANDROID.md.
 */
export const MIN_USER_PASSWORD_LENGTH = 6
export const MIN_STAFF_PASSWORD_LENGTH = 6

/** Error message for a too-short password, or null when the password is fine. */
export function passwordLengthError(password: string, minimumLength: number): string | null {
  if (password.length >= minimumLength) return null
  return `Password must be at least ${minimumLength} characters.`
}

/** Regular account rule (sign-up / password reset): 6 characters minimum. */
export function userPasswordError(password: string): string | null {
  return passwordLengthError(password, MIN_USER_PASSWORD_LENGTH)
}

/** Administrator password rule: six characters minimum. */
export function staffPasswordError(password: string): string | null {
  return passwordLengthError(password, MIN_STAFF_PASSWORD_LENGTH)
}

/**
 * The minimum for the account that is actually resetting its password,
 * whichever page the reset email opened. Administrator and job-seeker accounts both use 6 today; resolving it from the role keeps the
 * job-seeker page honest if the staff rule is ever raised again.
 */
export function minimumForAccount(isStaff: boolean): number {
  return isStaff ? MIN_STAFF_PASSWORD_LENGTH : MIN_USER_PASSWORD_LENGTH
}

export function passwordErrorForAccount(password: string, isStaff: boolean): string | null {
  return passwordLengthError(password, minimumForAccount(isStaff))
}
