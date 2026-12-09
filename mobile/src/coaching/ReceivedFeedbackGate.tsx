import { COACHING_ENABLED } from "../features";
import { ReceivedFeedbackSection as ReceivedFeedbackSectionContent } from "./ReceivedFeedbackSection";

/**
 * The athlete's received-feedback section behind the coaching flag. With the flag off this
 * renders nothing and never mounts the inner section, so no feedback request is made and no
 * coaching store is touched. The workout screen imports this under the section's own name so its
 * JSX is unchanged; a separate component keeps the inner one's hooks unconditional.
 */
export function ReceivedFeedbackSection(props: { userId: string | null; workoutId: string }) {
  return COACHING_ENABLED ? <ReceivedFeedbackSectionContent {...props} /> : null;
}
