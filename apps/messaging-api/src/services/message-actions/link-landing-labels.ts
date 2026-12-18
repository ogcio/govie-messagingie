import {
  ActionLabel,
  type ActionPerformedLabels,
  ActionPerformer,
  ActionType,
  MESSAGING_SERVICE_NAME,
} from "../../types/action-performed.js";
import type { StoredMessageMetadata } from "../../types/messages.js";
import { messageIdentityLabels } from "../../utils/message-identity-labels.js";

// Labels of a Link landing on a Secure message, e.g. { service_name:
// "messaging", action_type: "link_landing_secure_message", performer:
// "citizen", organization_id: "org", message_id: "journey-template-7",
// geohash: "gc7x" }; no geohash when the viewer's is unknown
export function linkLandingLabels(landing: {
  organizationId: string;
  messageMetadata?: StoredMessageMetadata;
  geohash?: string;
}): ActionPerformedLabels {
  const labels: ActionPerformedLabels = {
    [ActionLabel.ServiceName]: MESSAGING_SERVICE_NAME,
    [ActionLabel.ActionType]: ActionType.LinkLandingSecureMessage,
    [ActionLabel.Performer]: ActionPerformer.Citizen,
    ...messageIdentityLabels(landing),
  };

  if (landing.geohash) {
    labels[ActionLabel.Geohash] = landing.geohash;
  }

  return labels;
}
