/**
 * Crash and error reporting (Sentry). This is the only module that talks to the
 * Sentry SDK: app/_layout.tsx calls initErrorReporting() once and wraps the root
 * component with wrapRoot().
 *
 * Off unless EXPO_PUBLIC_SENTRY_DSN holds a Sentry DSN. Without one nothing is
 * initialised, nothing is sent and the root component is returned unwrapped.
 * A DSN only says where events go; it is not a secret. SENTRY_AUTH_TOKEN (source
 * map upload) is a secret and is never read here: it belongs only to the build /
 * upload environment.
 *
 * Scope is errors and crashes only. No session replay, screenshots, view
 * hierarchy, performance tracing, profiling, console/log capture, release-health
 * sessions, breadcrumbs or failed-request capture. scrubEvent() reduces every
 * JavaScript event to an allowlist before it leaves the JS layer.
 *
 * Native limitation: beforeSend / beforeBreadcrumb run only in JavaScript. The
 * SDK does not pass them to the native (iOS) SDK, so a native crash report is NOT
 * filtered by scrubEvent(). Native events are limited only by the options below,
 * which the SDK forwards to the native SDK (sendDefaultPii, maxBreadcrumbs,
 * attachScreenshot, attachViewHierarchy, session/app-hang tracking). See
 * docs/archive/tasks/005-mobil-hata-raporlama.md.
 */

import * as Sentry from "@sentry/react-native";
import type { ComponentType } from "react";

type Env = { dsn?: string; environment?: string; verify?: string };

export type ErrorReportingConfig = {
  dsn: string;
  environment: string;
  /** Send one synthetic, handled verification error at start-up. Never in "production". */
  verify: boolean;
};

// https://<public key>@<host>/<project id>, the only shape Sentry issues.
const DSN_PATTERN = /^https:\/\/[A-Za-z0-9]+@[A-Za-z0-9.-]+(:\d+)?\/\d+$/;
const ENVIRONMENT_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;

/** The configuration from build-time variables, or null when reporting stays off. */
export function readErrorReportingConfig(env: Env, isDev: boolean): ErrorReportingConfig | null {
  const dsn = (env.dsn ?? "").trim();
  if (!DSN_PATTERN.test(dsn)) return null;
  const requested = (env.environment ?? "").trim();
  const environment = ENVIRONMENT_PATTERN.test(requested) ? requested : isDev ? "development" : "release";
  return { dsn, environment, verify: env.verify === "1" && environment !== "production" };
}

// Metro inlines EXPO_PUBLIC_* only for the literal `process.env.NAME` form.
const config = readErrorReportingConfig(
  {
    dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
    environment: process.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT,
    verify: process.env.EXPO_PUBLIC_SENTRY_VERIFY,
  },
  __DEV__,
);

/** Default integrations that would add data beyond the error itself. */
const BLOCKED_INTEGRATIONS = new Set([
  "Breadcrumbs", // console, navigation, touch and fetch/XHR breadcrumbs
  "HttpContext", // request URL and headers
  "ModulesLoader", // installed module list
  "Spotlight",
]);

const KEPT_EVENT_FIELDS = new Set([
  "event_id", "timestamp", "platform", "level", "logger", "exception", "message", "release",
  "dist", "environment", "sdk", "contexts", "tags", "debug_meta", "fingerprint",
]);
const KEPT_CONTEXTS = new Set(["os", "device", "app", "runtime", "react_native_context", "ota_updates"]);
const KEPT_TAGS = new Set(["event.origin", "event.environment", "hermes", "expo-update-id", "expo-is-embedded-update"]);
const MAX_TEXT = 300;

/** Removes things that look like personal data or credentials from free text. */
export function redactText(text: string): string {
  const redacted = text
    // A JSON body (an object, or an array of objects) and everything after it.
    .replace(/(\{\s*"|\[\s*\{)[\s\S]*$/, "[body]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[token]")
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [token]")
    .replace(/\b(https?:\/\/[^\s?#"']+)[?#][^\s"']*/g, "$1");
  return redacted.length > MAX_TEXT ? `${redacted.slice(0, MAX_TEXT)}…` : redacted;
}

type AnyRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is AnyRecord => typeof value === "object" && value !== null;

/**
 * Reduces a JavaScript error event to an allowlist: the error type, a redacted
 * message, the stack trace (without local variables), release/environment and
 * device/OS/update identifiers. Everything else (user, request, breadcrumbs,
 * extra, unknown contexts and tags) is dropped.
 */
export function scrubEvent<T extends object>(event: T): T {
  const source = event as unknown as AnyRecord;
  const out: AnyRecord = {};
  for (const key of Object.keys(source)) if (KEPT_EVENT_FIELDS.has(key)) out[key] = source[key];

  if (typeof out.message === "string") out.message = redactText(out.message);
  if (isRecord(out.message)) out.message = { formatted: redactText(String(out.message.formatted ?? "")) };

  const exception = out.exception;
  if (isRecord(exception) && Array.isArray(exception.values)) {
    out.exception = {
      values: exception.values.filter(isRecord).map((value) => {
        const frames = isRecord(value.stacktrace) && Array.isArray(value.stacktrace.frames)
          ? value.stacktrace.frames.filter(isRecord).map(({ vars: _vars, ...frame }) => frame)
          : undefined;
        return {
          type: value.type,
          value: typeof value.value === "string" ? redactText(value.value) : undefined,
          mechanism: isRecord(value.mechanism)
            ? { type: value.mechanism.type, handled: value.mechanism.handled }
            : undefined,
          stacktrace: frames ? { frames } : undefined,
        };
      }),
    };
  }

  const contexts: AnyRecord = {};
  if (isRecord(out.contexts)) {
    for (const [name, value] of Object.entries(out.contexts)) {
      if (KEPT_CONTEXTS.has(name) && isRecord(value)) contexts[name] = { ...value };
    }
  }
  if (isRecord(contexts.device)) delete contexts.device.name;
  if (isRecord(contexts.app)) delete contexts.app.device_app_hash;
  out.contexts = contexts;

  const tags: AnyRecord = {};
  if (isRecord(out.tags)) {
    for (const [name, value] of Object.entries(out.tags)) if (KEPT_TAGS.has(name)) tags[name] = value;
  }
  // Searchable update identifiers (from the SDK's expo-updates context).
  const ota = contexts.ota_updates;
  if (isRecord(ota)) {
    if (typeof ota.update_id === "string") tags["expo-update-id"] = ota.update_id;
    if (typeof ota.is_embedded_launch === "boolean") tags["expo-is-embedded-update"] = String(ota.is_embedded_launch);
  }
  out.tags = tags;
  return out as T;
}

let initialized = false;

/** Initialises Sentry at most once per JS runtime. Returns whether reporting is on. */
export function initErrorReporting(): boolean {
  if (!config) return false;
  if (initialized) return true;
  initialized = true;

  Sentry.init({
    dsn: config.dsn,
    environment: config.environment,
    // Release and dist are left to the SDK: it reads the native bundle version
    // and build number, which source map uploads are keyed by.
    sendDefaultPii: false,
    enableNativeCrashHandling: true,
    attachScreenshot: false,
    attachViewHierarchy: false,
    attachThreads: false,
    enableCaptureFailedRequests: false,
    enableAutoSessionTracking: false,
    enableAppHangTracking: false,
    enableAutoPerformanceTracing: false,
    enableUserInteractionTracing: false,
    enableLogs: false,
    spotlight: false,
    maxBreadcrumbs: 0,
    beforeBreadcrumb: () => null,
    beforeSend: (event) => scrubEvent(event),
    beforeSendTransaction: () => null,
    integrations: (defaults) => defaults.filter((integration) => !BLOCKED_INTEGRATIONS.has(integration.name)),
  });

  if (config.verify) {
    // Opt-in check that events arrive (EXPO_PUBLIC_SENTRY_VERIFY=1, never in
    // "production"). A handled error: the app keeps running.
    Sentry.captureException(new Error("Aures Sentry verification event (synthetic, EXPO_PUBLIC_SENTRY_VERIFY=1)"));
  }
  return true;
}

/** The root component wrapped for Sentry when reporting is on; unchanged otherwise. */
export function wrapRoot(Root: ComponentType<Record<string, unknown>>): ComponentType<Record<string, unknown>> {
  return config ? Sentry.wrap(Root) : Root;
}
