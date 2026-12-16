/**
 * Profile edit screen.
 *
 * Only the fields the identity row shows are editable here — first name,
 * last name, username. Everything else (bio, units, timezone, ...) belongs
 * to the Personal Details / Preferences sections from a later task.
 */

import { useI18n } from "../../../src/i18n";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { cleanUsername, usernameError } from "../../../src/account/username";
import { initials, updateMe } from "../../../src/api/auth";
import { ApiError } from "../../../src/api/client";
import { useAuth } from "../../../src/auth/AuthContext";
import { light } from "../../../src/lightTheme";

export default function EditProfileScreen() {
  const { ui } = useI18n();
  const { user, refreshProfile } = useAuth();
  const router = useRouter();

  const [firstName, setFirstName] = useState(user?.first_name ?? "");
  const [lastName, setLastName] = useState(user?.last_name ?? "");
  const [username, setUsername] = useState(user?.username ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!user) return null;

  const handleSave = async () => {
    const problem = usernameError(username);
    if (problem) {
      setError(problem);
      return;
    }

    setError(null);
    setBusy(true);
    try {
      await updateMe({
        first_name: firstName.trim() || null,
        last_name: lastName.trim() || null,
        username: cleanUsername(username),
      });
      // Syncs AuthContext.user so the identity row reflects the change the
      // moment we go back, rather than showing stale data until the next
      // pull-to-refresh.
      await refreshProfile();
      router.back();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError("Bu kullanıcı adı alınmış");
      } else {
        setError(err instanceof Error ? err.message : ui("Could not save changes"));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {initials({ first_name: firstName, last_name: lastName, username })}
          </Text>
        </View>

        <Text style={styles.label}>{ui("First name (optional)")}</Text>
        <TextInput
          style={styles.input}
          placeholder={ui("First name")}
          placeholderTextColor={light.textSecondary}
          accessibilityLabel={ui("First name, optional")}
          value={firstName}
          onChangeText={setFirstName}
        />

        <Text style={styles.label}>{ui("Last name (optional)")}</Text>
        <TextInput
          style={styles.input}
          placeholder={ui("Last name")}
          placeholderTextColor={light.textSecondary}
          accessibilityLabel={ui("Last name, optional")}
          value={lastName}
          onChangeText={setLastName}
        />

        <Text style={styles.label}>{ui("Username")}</Text>
        <TextInput
          style={styles.input}
          placeholder={ui("Username")}
          placeholderTextColor={light.textSecondary}
          accessibilityLabel={ui("Username")}
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Text style={styles.hint}>{ui("At least 3 characters: letters, numbers and underscores.")}</Text>

        {error ? (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
            {ui(error)}
          </Text>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={ui("Save profile")}
          accessibilityState={{ busy, disabled: busy }}
          style={({ pressed }) => [
            styles.button,
            pressed && styles.buttonPressed,
            busy && styles.buttonDisabled,
          ]}
          onPress={() => void handleSave()}
          disabled={busy}
        >
          {busy ? (
            <ActivityIndicator color={light.onPrimary} />
          ) : (
            <Text style={styles.buttonText}>{ui("Save")}</Text>
          )}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: light.background },
  container: { flexGrow: 1, padding: 16, paddingBottom: 32 },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: light.surface,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginTop: 8,
    marginBottom: 24,
  },
  avatarText: { color: light.text, fontSize: 24, fontWeight: "600" },
  label: {
    color: light.textSecondary,
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 6,
    marginLeft: 4,
  },
  input: {
    minHeight: 48,
    backgroundColor: light.surface,
    borderRadius: 10,
    color: light.text,
    fontSize: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 16,
  },
  hint: {
    color: light.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    marginTop: -8,
    marginBottom: 16,
    marginLeft: 4,
  },
  error: { color: light.danger, fontSize: 14, lineHeight: 20, marginBottom: 16 },
  button: {
    minHeight: 52,
    backgroundColor: light.primary,
    borderRadius: 14,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  buttonPressed: { backgroundColor: light.primaryPressed },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: light.onPrimary, fontSize: 16, fontWeight: "600" },
});
