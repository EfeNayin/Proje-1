/**
 * Layout for the signed-out screens.
 *
 * A signed-in user landing here is bounced to the app, which also handles the
 * moment just after login: the auth state flips and this redirect fires.
 *
 * Only an account that this sign-in has just created (auth/newAccountSignal.ts) is
 * sent straight to the maintenance-calorie setup (its first screen consumes the signal as
 * it opens), before the home screen. Existing sign-ins, links and restored sessions go to
 * the Workout tab as before.
 */

import { Redirect, Stack } from "expo-router";

import { useAuth } from "../../src/auth/AuthContext";
import { newAccountSignal } from "../../src/auth/newAccountSignal";
import { light } from "../../src/lightTheme";

const SETUP_HREF = { pathname: "/maintenance-body", params: { origin: "setup" } } as const;

export default function AuthLayout() {
  const { status, user } = useAuth();

  if (status === "signedIn") {
    return <Redirect href={newAccountSignal.isPendingFor(user?.id) ? SETUP_HREF : "/"} />;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: light.background },
      }}
    />
  );
}
