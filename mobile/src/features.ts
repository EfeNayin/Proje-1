/**
 * Build-time feature flags. This is the only module that reads them: screens
 * import the constants, they never touch process.env.
 *
 * EXPO_PUBLIC_* values are inlined by Metro at build time, and only for the
 * literal form `process.env.EXPO_PUBLIC_NAME` (no destructuring, no dynamic
 * key). A flag is on only for the exact string "1"; unset, empty or anything
 * else leaves the feature hidden. There is no remote configuration: changing a
 * flag needs a new build.
 */

/**
 * Coaching (coach/athlete connections, received feedback, program offers).
 * Off by default: the first release centres on the athlete. Turning it off
 * hides entry points and screens only; nothing changes on the server, and the
 * data comes back when the flag is on again.
 */
export const COACHING_ENABLED = process.env.EXPO_PUBLIC_FEATURE_COACHING === "1";
