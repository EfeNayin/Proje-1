/**
 * "This sign-in just created the account": the one fact that opens the optional
 * first-entry maintenance-calorie setup (app/(app)/maintenance-body.tsx) once.
 *
 * Set only by the session controller, after a sign-up or a Google/Apple account
 * creation has written its tokens and is still the current auth epoch. Every other
 * transition (existing sign-in, linking, sign-out, expiry, deletion) clears it, so it
 * can never be left pending for a different account. It lives in memory only: a
 * reopened app restores the session without it and opens normally. Newness is never
 * guessed from the profile, the server or local storage.
 */

export function createNewAccountSignal() {
  let pendingUserId: string | null = null;

  return {
    /** The controller's single entry point: a user id after a creation, otherwise null. */
    set(userId: string | null): void {
      pendingUserId = userId;
    },
    /** Read by the auth redirect; does not consume. */
    isPendingFor(userId: string | null | undefined): boolean {
      return userId != null && pendingUserId === userId;
    },
    /** Consumes it: true at most once, and only for the account it was set for. */
    take(userId: string | null | undefined): boolean {
      if (userId == null || pendingUserId !== userId) return false;
      pendingUserId = null;
      return true;
    },
  };
}

export type NewAccountSignal = ReturnType<typeof createNewAccountSignal>;

export const newAccountSignal = createNewAccountSignal();
