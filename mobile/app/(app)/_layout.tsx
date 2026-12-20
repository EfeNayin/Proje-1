/**
 * Signed-in area. The guard lives here; anyone without a session is sent to
 * login before a protected screen renders.
 *
 * A Stack rather than Tabs directly, because the active workout screen should
 * cover the tab bar: mid-set is not the moment to offer navigation elsewhere.
 */

import { useI18n } from "../../src/i18n";
import { Redirect, Stack, useSegments } from "expo-router";
import { StyleSheet, View } from "react-native";

import { useAuth } from "../../src/auth/AuthContext";
import { COACHING_ENABLED } from "../../src/features";
import { lightHeaderOptions } from "../../src/lightHeaderOptions";
import { light } from "../../src/lightTheme";
import { RestTimerOverlay } from "../../src/workout/RestTimerPill";

/**
 * Deep links (and reloads) that land on a screen below the tabs, such as
 * /research, have no history of their own, so the stack would show no back
 * control. Anchoring on (tabs) puts the tabs — Start Workout first — underneath
 * the linked screen, and the native back arrow, swipe-back gesture and Android
 * back button all return there. In-app navigation is unaffected: router.push
 * from a tab already stacks on top of it.
 */
export const unstable_settings = {
  anchor: "(tabs)",
};

export default function AppLayout() {
  const { ui } = useI18n();
  const { status } = useAuth();
  const segments: string[] = useSegments();

  if (status === "signedOut") {
    return <Redirect href="/login" />;
  }

  // Coaching is hidden behind a build-time flag. Every /coaching/** route (deep link, typed URL,
  // stale navigation state) is sent to the anchor route instead of rendering. A Redirect here,
  // not a coaching/_layout.tsx: a nested layout would turn the Stack.Screen names below into
  // one "coaching" screen, losing their titles and back arrows with the flag on.
  if (!COACHING_ENABLED && segments[1] === "coaching") {
    return <Redirect href="/" />;
  }

  return (
    <View style={styles.root}>
      <Stack
        // Every screen in this area is light. The header and the page behind it
        // are set once here rather than per screen, so a pushed screen never
        // flashes a different colour while it mounts.
        screenOptions={{
          ...lightHeaderOptions,
          // Arrow only: without this iOS shows the previous screen's title, which for
          // screens pushed from the tabs is the raw route name "(tabs)".
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: light.background },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="diagnosis" options={{ title: ui("Diagnosis") }} />
        <Stack.Screen name="daily-checkin" options={{ title: ui("Daily check-in") }} />
        <Stack.Screen name="research/index" options={{ title: "Araştırma" }} />
        <Stack.Screen name="research/[id]" options={{ title: "Konu" }} />
        <Stack.Screen name="research/pubmed" options={{ title: "PubMed yayınları" }} />
        <Stack.Screen name="coaching/athletes" options={{ title: ui("My Athletes") }} />
        <Stack.Screen name="coaching/coaches" options={{ title: ui("My Coaches") }} />
        <Stack.Screen name="coaching/athlete/[linkId]/index" options={{ title: ui("Athlete") }} />
        <Stack.Screen name="coaching/athlete/[linkId]/workout/[workoutId]" options={{ title: ui("Workout") }} />
        <Stack.Screen name="coaching/athlete/[linkId]/send-program" options={{ title: ui("Send program") }} />
        <Stack.Screen name="coaching/athlete/[linkId]/programs/index" options={{ title: ui("Program management") }} />
        <Stack.Screen name="coaching/athlete/[linkId]/programs/[lineageId]/index" options={{ title: ui("Prepared program") }} />
        <Stack.Screen name="coaching/athlete/[linkId]/programs/[lineageId]/publish" options={{ title: ui("Review and publish") }} />
        <Stack.Screen name="coaching/athlete/[linkId]/programs/[lineageId]/version/[version]" options={{ title: ui("Published version") }} />
        <Stack.Screen name="coaching/programs-received" options={{ title: ui("Received programs") }} />
        <Stack.Screen name="coaching/program-offer/[offerId]" options={{ title: ui("Program") }} />
        <Stack.Screen name="workout/[id]" options={{ title: ui("Workout") }} />
        <Stack.Screen
          name="workout/exercise-picker"
          options={{ title: ui("Add exercise"), presentation: "modal" }}
        />
        <Stack.Screen
          name="workout/checkin"
          options={{ title: ui("Check-in"), presentation: "modal" }}
        />
        {/* Draws its own bar (back arrow, delete, editable name); a native header too would show the name twice. */}
        <Stack.Screen name="program/[id]" options={{ title: ui("Program"), headerShown: false }} />
        <Stack.Screen name="program/new" options={{ title: ui("New program") }} />
        <Stack.Screen name="program/template/[id]" options={{ title: ui("Template") }} />
        <Stack.Screen name="exercise/[id]" options={{ title: ui("Exercise") }} />
        <Stack.Screen name="example-program/[id]" options={{ title: ui("Example program") }} />
        {/* Optional first entry (maintenance steps open once after account creation) and the program finder. */}
        <Stack.Screen name="program-finder" options={{ title: ui("Find a program") }} />
        <Stack.Screen name="maintenance-body" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="maintenance-activity" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="maintenance-result" options={{ title: ui("Maintenance calories") }} />
        <Stack.Screen
          name="profile/edit"
          options={{ title: ui("Edit Profile"), presentation: "modal" }}
        />
        <Stack.Screen name="profile/personal-details" options={{ title: ui("Personal Details") }} />
        <Stack.Screen name="profile/weight-history" options={{ title: ui("Weight History") }} />
        <Stack.Screen name="profile/preferences" options={{ title: ui("Preferences") }} />
        <Stack.Screen name="profile/delete-account" options={{ title: ui("Delete account") }} />
        <Stack.Screen name="profile/nutrition-goals" options={{ title: ui("Nutrition Goals") }} />
      </Stack>
      {/* The rest countdown over a past workout's page; the tabs carry their own. */}
      <RestTimerOverlay />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
