/**
 * The "Why am I not growing?" screen's view model: what the assessment rests on (per
 * domain, with its own dates) and the short list of observations it supports, each with
 * a suggestion and a real destination in the app.
 *
 * Everything here is a plain reading of what the user recorded. Rules this file keeps:
 * - A missing record is unknown, never zero: no training record is not "no training",
 *   no sleep record is not "zero hours".
 * - Body weight is total body weight: it does not measure muscle growth.
 * - Nothing says why progress is slow. Observations are things worth checking.
 * - Training, sleep and weight each have their own state, window and dates; the whole
 *   assessment is never called complete.
 * The server sends codes and numbers, never text (see messages.ts).
 */

import { EN, type Translator } from "../i18n/core";
import type {
  DiagnosisResponse,
  DomainCoverage,
  DomainState,
  Finding,
} from "../api/analytics";
import { describeFinding, describeTrainingCoverage } from "./messages";

export type DomainKey = "training" | "sleep" | "weight";

/** A place in the app. Resolved to a route by hrefFor; research ids are existing library entries. */
export type ActionTarget =
  | { kind: "daily-checkin" }
  | { kind: "weight-history" }
  | { kind: "nutrition-goals" }
  | { kind: "volume" }
  | { kind: "training-records" }
  | { kind: "research"; id: string };

export type AssessmentAction = {
  label: string;
  hint: string;
  target: ActionTarget;
};

export type DomainView = {
  key: DomainKey;
  title: string;
  state: DomainState;
  /** A word, never colour alone. */
  stateLabel: string;
  /** What window was searched, in actual dates. */
  windowText: string;
  /** What was found in it, in actual dates. */
  recordsText: string;
  note: string;
  actions: AssessmentAction[];
};

export type ObservationKind = "check" | "consistent";

export type ObservationView = {
  key: string;
  domain: DomainKey;
  kind: ObservationKind;
  title: string;
  description: string;
  /** A suggestion, not a conclusion about cause. */
  suggestion: string;
  actions: AssessmentAction[];
};

export type EmptyKind = "insufficient" | "nothing-found";

export type AssessmentView = {
  domains: DomainView[];
  observations: ObservationView[];
  /** Set only when there are no observations; says what that does and does not mean. */
  empty: { kind: EmptyKind; title: string; text: string } | null;
  /** Always shown: what this reading is and is not. */
  limitations: string[];
  /** Shown only when a volume observation is: where the reference numbers come from. */
  referenceNote: string | null;
  sufficientCount: number;
};

export const LIMITATIONS: readonly string[] = [
  "This is a rule-based reading of what you recorded. It cannot tell why progress is slow, and it does not measure muscle growth.",
  "Anything you did not record is unknown, not zero: a missing session, night of sleep or weigh-in is not evidence that it did not happen.",
  "Effort is not part of this reading. A set logged without RIR is unknown, not low effort.",
];

export const VOLUME_REFERENCE_NOTE =
  "The set ranges (MEV and MRV) are general reference numbers: midpoints of volume ranges published by Renaissance Periodization, a coaching organisation. They are population-level starting points, not peer-reviewed limits, and they have not been validated for you.";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-09-04" → "Sep 4, 2026", without a Date (no timezone can shift the day). */
export function formatDay(iso: string | null, i18n: Translator = EN): string {
  const match = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  if (!match) return "";
  if (i18n.language === "tr") return [Number(match[3]), i18n.month(Number(match[2]) - 1, "short"), match[1]].join(" ");
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${month} ${Number(match[3])}, ${match[1]}` : "";
}

function range(start: string | null, end: string | null, i18n: Translator): string {
  const from = formatDay(start, i18n);
  const to = formatDay(end, i18n);
  if (from && to) return from === to ? from : i18n.language === "tr" ? from + " – " + to : `${from} to ${to}`;
  return from || to;
}

function plural(count: number, one: string, i18n: Translator, many = `${one}s`): string {
  if (i18n.language === "tr") return count + " " + i18n.ui(one);
  return `${count} ${count === 1 ? one : many}`;
}

const STATE_LABEL: Record<DomainState, string> = {
  sufficient: "Enough records",
  insufficient: "Not enough records",
  stale: "Records out of date",
  missing: "No records",
  not_applicable: "Not applicable",
};

// ── Destinations ────────────────────────────────────────────────────────

/** Every route here is an existing screen; research ids are existing library entries. */
export function hrefFor(target: ActionTarget): string {
  switch (target.kind) {
    case "daily-checkin":
      return "/daily-checkin";
    case "weight-history":
      return "/profile/weight-history";
    case "nutrition-goals":
      return "/profile/nutrition-goals";
    case "volume":
      return "/volume";
    case "training-records":
      // Completed sessions live on the History tab ("/" is Start Workout now).
      return "/history";
    case "research":
      return `/research/${target.id}`;
  }
}

const checkin: AssessmentAction = {
  label: "Log today's sleep",
  hint: "Opens the daily check-in. No workout is started.",
  target: { kind: "daily-checkin" },
};
const weighIn: AssessmentAction = {
  label: "Add a weigh-in",
  hint: "Opens weight history, where you can add a measurement",
  target: { kind: "weight-history" },
};
const weightHistory: AssessmentAction = {
  label: "Open weight history",
  hint: "Opens your recorded weigh-ins",
  target: { kind: "weight-history" },
};
const setGoal: AssessmentAction = {
  label: "Set a nutrition goal",
  hint: "Opens nutrition goals, where the goal is chosen",
  target: { kind: "nutrition-goals" },
};
const openVolume: AssessmentAction = {
  label: "Open Volume",
  hint: "Opens your weekly sets per muscle",
  target: { kind: "volume" },
};
const reviewTraining: AssessmentAction = {
  label: "Review training records",
  hint: "Opens your recorded workouts on the History tab",
  target: { kind: "training-records" },
};
const research = (id: string, label: string): AssessmentAction => ({
  label,
  hint: "Opens a short Turkish explanation based on published studies",
  target: { kind: "research", id },
});

// ── Domains ─────────────────────────────────────────────────────────────

function trainingView(result: DiagnosisResponse, domain: DomainCoverage, i18n: Translator): DomainView {
  const { ui } = i18n;
  const coverage = result.training_coverage;
  const windowText = domain.period_start
    ? ui("Completed weeks {0}", range(domain.period_start, domain.period_end, i18n))
    : ui("No completed training week to evaluate yet");
  const base = { key: "training" as const, title: ui("Training"), state: domain.state,
    stateLabel: ui(STATE_LABEL[domain.state]), windowText };

  switch (domain.reason) {
    case null:
      return { ...base,
        recordsText: coverage ? describeTrainingCoverage(coverage, i18n)
          : ui("{0} with recorded working sets.", plural(domain.record_count, "session", i18n)),
        note: ui("Working sets only: warm-ups and sets without reps do not count. A week without records stays in the average and may only mean the session was not logged."),
        actions: [openVolume, research("weekly-volume", ui("Read: weekly sets"))] };
    case "no_completed_week":
      return { ...base,
        recordsText: ui("Sessions exist, but only in the first recorded week or the week in progress."),
        note: ui("Whole weeks are compared, and the first recorded week and the current week are left out. Keep logging and this fills in."),
        actions: [reviewTraining] };
    case "too_few_weeks_with_work":
      return { ...base,
        recordsText: ui("{0} with working sets, in {1} of the {2} evaluated.", plural(domain.record_count, "session", i18n), coverage ? plural(coverage.weeks_with_work, "week", i18n) : ui("too few weeks"), coverage?.completed_weeks ?? "completed"),
        note: ui("Working sets are needed in at least {0} completed weeks. Choose a wider period if you have older records.", coverage?.required_weeks_with_work ?? 2),
        actions: [reviewTraining] };
    default:
      return { ...base,
        recordsText: ui("No working sets were recorded in this period."),
        note: ui("That describes what was recorded, not what you did: sessions that were never logged cannot be counted."),
        actions: [reviewTraining] };
  }
}

function sleepView(domain: DomainCoverage, i18n: Translator): DomainView {
  const { ui } = i18n;
  const base = { key: "sleep" as const, title: ui("Sleep"), state: domain.state,
    stateLabel: ui(STATE_LABEL[domain.state]),
    windowText: ui("Window {0} (through today)", range(domain.period_start, domain.period_end, i18n)) };
  const found = domain.record_count > 0
    ? ui("{0} recorded, {1}; the latest is {2} old.", plural(domain.record_count, "night", i18n), range(domain.first_recorded_on, domain.last_recorded_on, i18n), plural(domain.latest_age_days ?? 0, "day", i18n))
    : ui("No sleep recorded in this window.");
  const unknown = ui("A night without a record is unknown, not counted as zero hours.");
  switch (domain.reason) {
    case null:
      return { ...base, recordsText: found, note: unknown,
        actions: [checkin, research("sleep-and-recovery", ui("Read: sleep and recovery"))] };
    case "stale_records":
      return { ...base, recordsText: found,
        note: ui("The newest record is more than 7 days old, so it cannot describe your current sleep."),
        actions: [checkin] };
    case "too_few_nights":
      return { ...base, recordsText: found,
        note: ui("At least 3 recorded nights are needed. {0}", unknown), actions: [checkin] };
    default:
      return { ...base, recordsText: found, note: unknown, actions: [checkin] };
  }
}

function weightView(domain: DomainCoverage, i18n: Translator): DomainView {
  const { ui } = i18n;
  const base = { key: "weight" as const, title: ui("Body weight"), state: domain.state,
    stateLabel: ui(STATE_LABEL[domain.state]),
    windowText: ui("Window {0} (through today)", range(domain.period_start, domain.period_end, i18n)) };
  const found = domain.record_count > 0
    ? ui("{0}, {1}; the latest is {2} old.", plural(domain.record_count, "weigh-in", i18n), range(domain.first_recorded_on, domain.last_recorded_on, i18n), plural(domain.latest_age_days ?? 0, "day", i18n))
    : ui("No weigh-ins in this window.");
  const meaning = ui("This is total body weight: it does not separate muscle from fat or water.");
  switch (domain.reason) {
    case null:
      return { ...base, recordsText: found, note: meaning,
        actions: [weightHistory, research("body-weight-changes", ui("Read: body weight changes"))] };
    case "no_goal":
      return { ...base, recordsText: found,
        note: ui("Weight direction is only compared against a bulk or cut goal, and none is set."),
        actions: [setGoal, weightHistory] };
    case "goal_maintain":
      return { ...base, recordsText: found,
        note: ui("Your goal is to maintain, so no direction is compared."), actions: [weightHistory] };
    case "stale_measurements":
      return { ...base, recordsText: found,
        note: ui("The newest weigh-in is more than 7 days old, so it cannot describe your current trend."),
        actions: [weighIn] };
    case "short_span":
      return { ...base, recordsText: found,
        note: ui("Weigh-ins need to span at least 14 days to compare. Continue logging, or choose a wider period."),
        actions: [weighIn] };
    default:
      return { ...base, recordsText: found,
        note: ui("At least two weigh-ins spanning 14 days, one within the last 7 days, are needed."),
        actions: [weighIn] };
  }
}

// ── Observations ────────────────────────────────────────────────────────

/** Coverage findings are shown with their domain, not as observations. */
const COVERAGE_CODES: readonly Finding["code"][] = ["readiness_no_data", "weight_no_data"];

const GOOD_CODES: readonly Finding["code"][] = ["weight_on_track", "training_consistent"];

function domainOf(code: Finding["code"]): DomainKey {
  if (code.startsWith("sleep") || code.startsWith("readiness")) return "sleep";
  if (code.startsWith("weight")) return "weight";
  return "training";
}

function actionsFor(code: Finding["code"], i18n: Translator): AssessmentAction[] {
  const { ui } = i18n;
  switch (code) {
    case "volume_below_mev":
    case "volume_above_mrv":
    case "muscles_untrained":
      return [openVolume, research("weekly-volume", ui("Read: weekly sets"))];
    case "sleep_low":
    case "sleep_very_low":
      return [checkin, research("sleep-and-recovery", ui("Read: sleep and recovery"))];
    case "weight_stalled_bulk":
    case "weight_stalled_cut":
    case "weight_on_track":
      return [weightHistory, research("body-weight-changes", ui("Read: body weight changes"))];
    case "training_infrequent":
      return [reviewTraining, research("training-frequency", ui("Read: training frequency"))];
    case "training_consistent":
      return [reviewTraining];
    default:
      return [];
  }
}

/** The code alone can repeat (one per muscle or region), so fold in what tells them apart. */
function findingKey(finding: Finding): string {
  const discriminator = finding.data.muscle ?? finding.data.region;
  return discriminator ? `${finding.code}-${String(discriminator)}` : finding.code;
}

/**
 * Things worth checking come first, in the order the server ranked them (largest volume
 * gaps first, then sleep, then weight, then frequency); readings that match expectations
 * follow. Observations are suggestions to look at records, never a stated cause.
 */
export function buildObservations(findings: Finding[], i18n: Translator = EN): ObservationView[] {
  const shown = findings.filter((finding) => !COVERAGE_CODES.includes(finding.code));
  const views = shown.map((finding): ObservationView => {
    const copy = describeFinding(finding, i18n);
    return {
      key: findingKey(finding),
      domain: domainOf(finding.code),
      kind: GOOD_CODES.includes(finding.code) ? "consistent" : "check",
      title: copy.title,
      description: copy.description,
      suggestion: copy.action,
      actions: actionsFor(finding.code, i18n),
    };
  });
  return [...views.filter((v) => v.kind === "check"), ...views.filter((v) => v.kind === "consistent")];
}

const VOLUME_CODES: readonly Finding["code"][] = [
  "volume_below_mev",
  "volume_above_mrv",
  "muscles_untrained",
];

// ── The whole assessment ────────────────────────────────────────────────

export function buildAssessment(result: DiagnosisResponse, i18n: Translator = EN): AssessmentView {
  const { ui } = i18n;
  const domains = result.domains;
  const views: DomainView[] = domains
    ? [trainingView(result, domains.training, i18n), sleepView(domains.sleep, i18n), weightView(domains.weight, i18n)]
    : [];
  const observations = buildObservations(result.findings, i18n);
  const sufficientCount = views.filter((view) => view.state === "sufficient").length;

  let empty: AssessmentView["empty"] = null;
  if (observations.length === 0) {
    empty = sufficientCount === 0
      ? { kind: "insufficient", title: ui("Not enough records to say anything yet"),
          text: ui("None of the three areas has enough records for this period. Add records where suggested above; nothing here is a finding about your training.") }
      : { kind: "nothing-found", title: ui("No observations from the records that are sufficient"),
          text: ui("That does not mean your training or recovery is adequate: areas without enough records were not assessed, and this reading only covers what these rules look at.") };
  }

  return {
    domains: views,
    observations,
    empty,
    limitations: LIMITATIONS.map(line => ui(line)),
    referenceNote: result.findings.some((f) => VOLUME_CODES.includes(f.code))
      ? ui(VOLUME_REFERENCE_NOTE) : null,
    sufficientCount,
  };
}
