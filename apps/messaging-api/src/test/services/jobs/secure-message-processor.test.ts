import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appendCampaignParams,
  prepareForSecureDelivery,
} from "../../../services/jobs/secure-message-processor.js";
import type {
  GetOrganisationResponse,
  GetProfileResponse,
} from "../../../services/users/profile-sdk-wrapper.js";
import type { MessageToDeliver } from "../../../types/messages.js";
import { Translator } from "../../../utils/i18n.js";

describe("appendCampaignParams", () => {
  it("adds Matomo campaign params to a plain url", () => {
    const result = appendCampaignParams(
      "https://messaging.services.gov.ie/en/messages/abc-123",
      "org-1",
    );
    const url = new URL(result);
    expect(url.searchParams.get("mtm_campaign")).toBe("message-notification");
    expect(url.searchParams.get("mtm_source")).toBe("email");
    expect(url.searchParams.get("mtm_keyword")).toBe("org-1");
    expect(url.pathname).toBe("/en/messages/abc-123");
  });

  it("preserves pre-existing query params", () => {
    const result = appendCampaignParams(
      "https://messaging.services.gov.ie/en/messages/abc-123?foo=bar",
      "org-1",
    );
    const url = new URL(result);
    expect(url.searchParams.get("foo")).toBe("bar");
    expect(url.searchParams.get("mtm_campaign")).toBe("message-notification");
  });

  it("returns the input unchanged when it is not a valid absolute URL", () => {
    expect(appendCampaignParams("{{broken template}}", "org-1")).toBe(
      "{{broken template}}",
    );
  });
});

describe("Secure notification link", () => {
  const messageId = "5f0c7c1e-8d1f-4a35-9a34-0d6c0f3c2b11";

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // The first link in the Secure notification's text body
  function notificationLink(urlTemplate: string): URL {
    vi.stubEnv("MESSAGING_SECURE_MESSAGE_URL", urlTemplate);
    const secured = prepareForSecureDelivery({
      profile: { preferredLanguage: "en" } as GetProfileResponse,
      messageToDeliver: {
        id: messageId,
        securityLevel: "confidential",
      } as MessageToDeliver,
      i18n: new Translator(),
      organisation: {
        id: "org-1",
        translations: { en: { name: "Org" }, ga: { name: "Eagraíocht" } },
      } as NonNullable<GetOrganisationResponse>["data"],
    });

    const link = secured.body?.match(/https?:\/\/\S+/)?.[0];
    return new URL(link ?? "");
  }

  it.each([
    "https://messaging.services.gov.ie/{{language}}/secure-messages/{{messageId}}",
    "https://messaging.services.gov.ie/{{language}}/secure-messages?id={{messageId}}",
  ])(
    "marks the link as a Link landing, beside the campaign params (%s)",
    (template) => {
      const link = notificationLink(template);

      expect(link.searchParams.get("landing")).toBe("secure_message");
      expect(link.searchParams.get("mtm_campaign")).toBe(
        "message-notification",
      );
    },
  );

  it("keeps the message id of a query-form link", () => {
    const link = notificationLink(
      "https://messaging.services.gov.ie/{{language}}/secure-messages?id={{messageId}}",
    );

    expect(link.pathname).toBe("/en/secure-messages");
    expect(link.searchParams.get("id")).toBe(messageId);
  });
});
