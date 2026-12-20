/**
 * Turns a Finding (code + data) into what the diagnosis screen shows.
 *
 * The server supplies codes and data. Render them in the selected app language.
 */

import { EN, type Translator } from "../i18n/core";
import type { Finding, TrainingCoverage } from "../api/analytics";

export function describeTrainingCoverage(coverage: TrainingCoverage, i18n: Translator = EN): string {
  const { ui } = i18n;
  if (!coverage.period_start) {
    return ui("No completed training weeks are available after your first recorded week yet.");
  }
  return ui("Training: {0} to {1}. ", coverage.period_start, coverage.period_end) +
    ui("{0} recorded sessions across {1} completed weeks; ", coverage.sessions, coverage.completed_weeks) +
    ui("{0} weeks contain working sets. ", coverage.weeks_with_work) +
    ui("The current week and your first recorded week are excluded. Weeks without records remain in the average; they may reflect missing logs.");
}

export type FindingCopy = {
  title: string;
  description: string;
  /** What to do about it — every finding gets one, not just the bad ones. */
  action: string;
};

const REGION_TITLES: Record<string, string> = {
  upper: "Upper body",
  lower: "Lower body",
  core: "Core",
};

function signed(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

function sleepCoverage(data: Finding["data"], i18n: Translator): string {
  const { ui } = i18n;
  if (typeof data.days_total !== "number" || typeof data.period_start !== "string" ||
      typeof data.period_end !== "string") {
    return ui("This describes recorded nights only; missing nights are unknown.");
  }
  const dates = typeof data.first_logged_on === "string" && typeof data.last_logged_on === "string"
    ? ui(" Sleep records: {0} to {1}.", data.first_logged_on, data.last_logged_on) : "";
  return ui("{0} of {1} days have sleep records in ", String(data.nights_total), data.days_total) +
    ui("{0} to {1}.{2} Missing nights are unknown.", data.period_start, data.period_end, dates);
}

function weightInterval(data: Finding["data"], i18n: Translator): string {
  const { ui } = i18n;
  const { first_measured_on: first, last_measured_on: last, span_days: days,
    measurement_count: count } = data;
  if (typeof first === "string" && typeof last === "string" &&
      typeof days === "number" && typeof count === "number") {
    return ui("Between {0} and {1} ({2} days; {3} weigh-ins)", first, last, days, count);
  }
  // Older servers cannot tell us the actual interval; never substitute the selector.
  return ui("Between the first and last recorded weigh-ins");
}

// Each branch reads `data` under the shape documented in
// backend/app/domains/analytics/service.py for that code — the wire type is
// a plain object, so this is the one place that assumes the field list.
export function describeFinding(finding: Finding, i18n: Translator = EN): FindingCopy {
  const { ui } = i18n;
  const data = finding.data;

  switch (finding.code) {
    case "volume_below_mev": {
      const muscle = i18n.language === "tr" ? i18n.muscle(String(data.muscle)) : String(data.muscle);
      const avgSets = data.avg_sets as number;
      const mev = data.mev as number;
      const weeksTotal = data.weeks_total as number;
      return {
        title: ui("{0}: low recorded volume", muscle),
        description: ui("Averaging {0} recorded sets/week across {1} evaluated weeks, below the {2}-set reference (MEV).", avgSets, weeksTotal, mev),
        action: ui("Check that your logs are complete before using this reference to adjust your program."),
      };
    }

    case "volume_above_mrv": {
      const muscle = i18n.language === "tr" ? i18n.muscle(String(data.muscle)) : String(data.muscle);
      const avgSets = data.avg_sets as number;
      const mrv = data.mrv as number;
      return {
        title: ui("{0}: high recorded volume", muscle),
        description: ui("Averaging {0} recorded sets/week in the evaluated training period, above the {1}-set reference (MRV).", avgSets, mrv),
        action: ui("Check that this matches what you intended. The MRV is a general reference, not a personal limit."),
      };
    }

    case "muscles_untrained": {
      const region = data.region as string;
      const count = data.count as number;
      const muscles = data.muscles as string[];
      return {
        title: ui("{0}: {1} muscle{2} without direct-work records", ui(REGION_TITLES[region] ?? region), count, i18n.language === "tr" || count === 1 ? "" : "s"),
        description: ui("No direct working sets were recorded for {0} in the evaluated training period.", muscles.map((muscle) => i18n.language === "tr" ? i18n.muscle(muscle) : muscle.replace(/_/g, " ")).join(", ")),
        action: ui("Check that your logs are complete before changing your program."),
      };
    }

    case "sleep_low":
    case "sleep_very_low": {
      const avgHours = data.avg_hours as number;
      const nightsUnder7 = data.nights_under_7 as number;
      const nightsTotal = data.nights_total as number;
      const critical = finding.code === "sleep_very_low";
      return {
        title: critical ? ui("Very low sleep in recorded nights") : ui("Low sleep in recorded nights"),
        description: ui("Recorded-night average: {0}h ({1}/{2} recorded nights under 7h). ", avgHours, nightsUnder7, nightsTotal) + sleepCoverage(data, i18n),
        action: ui("Log sleep on rest days too. Missing nights are unknown; these records alone do not establish the cause of your progress."),
      };
    }

    case "readiness_no_data": {
      const nightsTotal = data.nights_total as number;
      if (data.reason === "stale_records") {
        return {
          title: ui("Recent sleep records are needed"),
          description: ui("{0} The latest sleep record was {1} days ago.", sleepCoverage(data, i18n), String(data.latest_age_days)),
          action: ui("Add current sleep records before interpreting this as your current recovery."),
        };
      }
      return {
        title: ui("Not enough check-in data"),
        description: ui("{0} recorded night{1}; at least 3 are needed for a recorded-night comparison. {2}", nightsTotal, i18n.language === "tr" || nightsTotal === 1 ? "" : "s", sleepCoverage(data, i18n)),
        action: ui("Log sleep on training and rest days, including a record from the past 7 days."),
      };
    }

    case "weight_stalled_bulk":
    case "weight_stalled_cut": {
      const changeKg = data.change_kg as number;
      const changePct = data.change_pct as number;
      const bulk = finding.code === "weight_stalled_bulk";
      return {
        title: bulk ? ui("No clear weight increase recorded") : ui("No clear weight decrease recorded"),
        description: `${weightInterval(data, i18n)}: ${signed(changeKg)} kg (${signed(changePct)}%).`,
        action: ui("Keep recording under similar conditions and review the pattern. These measurements alone do not explain the cause."),
      };
    }

    case "weight_on_track": {
      const changeKg = data.change_kg as number;
      const changePct = data.change_pct as number;
      return {
        title: ui("Recorded weight change matches your goal's direction"),
        description: `${weightInterval(data, i18n)}: ${signed(changeKg)} kg (${signed(changePct)}%).`,
        action: ui("Keep tracking the pattern. Direction alone does not show whether the pace is appropriate."),
      };
    }

    case "weight_no_data": {
      const weeks = data.weeks as number;
      const count = data.measurement_count;
      const requiredDays = typeof data.required_span_days === "number" ? data.required_span_days : 14;
      if (data.reason === "short_span") {
        return {
          title: ui("Weigh-ins are too close together"),
          description: ui("{0}. At least {1} days between measurements are needed for this comparison.", weightInterval(data, i18n), requiredDays),
          action: ui("Continue logging, or select a wider period if you have older weigh-ins."),
        };
      }
      if (data.reason === "stale_measurements") {
        return {
          title: ui("A recent weigh-in is needed"),
          description: ui("{0}. The latest weigh-in was {1} days ago.", weightInterval(data, i18n), String(data.latest_age_days)),
          action: ui("Add a current measurement before interpreting this as your current trend."),
        };
      }
      return {
        title: ui("Not enough weigh-ins"),
        description: typeof count === "number"
          ? ui("{0} weigh-in{1} in the selected {2}-week period.", count, i18n.language === "tr" || count === 1 ? "" : "s", weeks)
          : ui("Too few weigh-ins in the selected {0}-week period.", weeks),
        action: ui("Record at least two measurements spanning {0} days, including one from the past 7 days.", requiredDays),
      };
    }

    case "training_infrequent":
    case "training_consistent": {
      const avgPerWeek = data.avg_per_week as number;
      const weeksTotal = data.weeks_total as number;
      const consistent = finding.code === "training_consistent";
      return {
        title: consistent ? ui("Training recorded consistently") : ui("Fewer than two recorded sessions per week"),
        description: ui("Averaging {0} recorded sessions/week across {1} evaluated weeks.", avgPerWeek, weeksTotal),
        action: consistent
          ? ui("This describes how often sessions were recorded, not how effective they were.")
          : ui("Check for missing logs before using this average to adjust your schedule."),
      };
    }
  }
}
