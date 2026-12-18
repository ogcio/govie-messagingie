import {
  type MessageIdentityLabels,
  SentLabel,
} from "../types/message-sent.js";
import type { StoredMessageMetadata } from "../types/messages.js";

// message_id of a message without an External template
const NO_EXTERNAL_TEMPLATE = "NO_TEMPLATE";

// Labels naming a message alike on bb.messaging.message.sent and the Link
// landing count, so the link landing rate divides matching series, e.g.
// { organization_id: "org", message_id: "journey-template-7", journey_id: "j-1" }
export function messageIdentityLabels(message: {
  organizationId: string;
  messageMetadata?: StoredMessageMetadata;
}): MessageIdentityLabels {
  const journey = message.messageMetadata?.journey;
  const labels: MessageIdentityLabels = {
    [SentLabel.OrganizationId]: message.organizationId,
    [SentLabel.ExternalTemplateId]:
      journey?.messageTemplateId ?? NO_EXTERNAL_TEMPLATE,
  };

  if (journey?.journeyId) {
    labels[SentLabel.JourneyId] = journey.journeyId;
  }

  return labels;
}
