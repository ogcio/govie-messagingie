import type { MessageIdentityLabels } from "./message-sent.js";

// Labels of bb.action.performed MessagingIE sets, named as in the o11y
// contract; organization_id, message_id and journey_id come from
// MessageIdentityLabels
export const ActionLabel = {
  ServiceName: "service_name",
  ActionType: "action_type",
  Performer: "performer",
  Geohash: "geohash",
} as const;

export const MESSAGING_SERVICE_NAME = "messaging";

// action_type values MessagingIE counts
export enum ActionType {
  LinkLandingSecureMessage = "link_landing_secure_message",
}

export enum ActionPerformer {
  Citizen = "citizen",
}

export type ActionPerformedLabels = MessageIdentityLabels & {
  [ActionLabel.ServiceName]: typeof MESSAGING_SERVICE_NAME;
  [ActionLabel.ActionType]: ActionType;
  [ActionLabel.Performer]: ActionPerformer;
  [ActionLabel.Geohash]?: string;
};
