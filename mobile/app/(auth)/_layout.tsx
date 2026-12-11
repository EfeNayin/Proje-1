/**
 * Layout for the signed-out screens.
 *
 * A signed-in user landing here is bounced to the app, which also handles the
 * moment just after login: the auth state flips and this redirect fires.
 *
 * Only an account that this sign-in has just created (auth/newAccountSignal.ts) is
 * sent to the optional welcome first; the welcome consumes the signal as it opens.
 * Existing sign-ins, links and restored sessions go to the Workout tab as before.
 */

import { Redirect, Stack } from "expo-router";

import { useAuth } from "../../src/auth/AuthContext";
import { newAccountSignal } from "../../src/auth/newAccountSignal";
import { light } from "../../src/lightTheme";

export default function AuthLayout() {
  const { status, user } = useAuth();

  if (status === "signedIn") {
    return <Redirect href={newAccountSignal.isPendingFor(user?.id) ? "/welcome" : "/"} />;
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
