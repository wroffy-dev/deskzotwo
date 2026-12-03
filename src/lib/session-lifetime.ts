/**
 * How long a session lasts without being used: 96 hours, four days (owner, 2 Dec 2026 — a day from the security audit of Nov 2026,
 * next-auth's thirty days before that). The token is renewed as it is used, so somebody working every day stays signed
 * in; a cookie left behind, or copied, stops working 96 hours after it was last used. Here on its own so the retention purge
 * (src/lib/security/retention.ts) can read it without the sign-in setup.
 */
export const SESSION_MAX_AGE_SECONDS = 96 * 60 * 60;
