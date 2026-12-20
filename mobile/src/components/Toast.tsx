/**
 * A short message at the bottom of the screen with one optional action (Undo).
 *
 * Reusable and owner-agnostic: the caller decides what the message and the action are and
 * whether the action is still allowed. It dismisses itself after `durationMs` (5 s by default);
 * pressing the action stops the timer so the toast cannot vanish mid-undo, and the action's
 * outcome decides what happens next (the caller clears it, or shows a failure). A new `id`
 * restarts the countdown, so a second toast never inherits the first one's remaining time.
 */

import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { light } from "../lightTheme";

export const TOAST_MS = 5000;

export type ToastProps = {
  /** Changes with every new toast; restarts the timer. */
  id: string;
  message: string;
  actionLabel?: string;
  /** Returns whether it worked; on false the toast stays so the user can try again. */
  onAction?: () => Promise<boolean> | boolean;
  onDismiss: () => void;
  durationMs?: number;
  /** Distance from the bottom edge; the Diet tab sits above its tab bar. */
  bottom?: number;
  tone?: "success" | "error";
};

export function Toast({
  id,
  message,
  actionLabel,
  onAction,
  onDismiss,
  durationMs = TOAST_MS,
  bottom = 116,
  tone = "success",
}: ToastProps) {
  const [working, setWorking] = useState(false);
  // The latest onDismiss without restarting the countdown whenever the parent re-renders.
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    if (working) return;
    const timer = setTimeout(() => dismiss.current(), durationMs);
    return () => clearTimeout(timer);
  }, [id, working, durationMs]);

  const run = async () => {
    if (!onAction || working) return;
    setWorking(true);
    let ok = false;
    try {
      ok = await onAction();
    } catch {
      ok = false;
    }
    setWorking(false);
    if (ok) dismiss.current();
  };

  return (
    <View style={[styles.toast, { bottom }, tone === "error" && styles.error]}>
      <Ionicons
        name={tone === "error" ? "alert-circle" : "checkmark-circle"}
        color={light.onPrimary}
        size={21}
      />
      <Text accessibilityLiveRegion="polite" style={styles.text}>
        {message}
      </Text>
      {onAction && actionLabel ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          disabled={working}
          onPress={run}
          style={styles.action}
        >
          <Text style={[styles.actionText, working && styles.dim]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: "absolute",
    left: 16,
    right: 16,
    backgroundColor: light.primary,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 18,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 5,
  },
  error: { backgroundColor: light.danger },
  text: { flex: 1, color: light.onPrimary, fontSize: 15 },
  action: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
  actionText: {
    color: light.onPrimary,
    fontSize: 15,
    fontWeight: "700",
    textDecorationLine: "underline",
  },
  dim: { opacity: 0.5 },
});
