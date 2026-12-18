import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { messageSentLabels } from "../../services/jobs/message-sent-labels.js";
import type { StoredMessageMetadata } from "../../types/messages.js";
import {
  ConfidentialSecurity,
  PublicSecurity,
  type SecurityLevels,
} from "../../types/security-levels.js";
import { requestGeohash } from "../../utils/geo.js";
import { bbActionPerformedCounter } from "../../utils/metrics.js";
import {
  DATABASE_TEST_URL_KEY,
  getPoolFromConnectionString,
} from "../build-testcontainer-pg.js";
import { build } from "../test-server-builder.js";

// Signed-in citizen; linked to no other profile
const CITIZEN_ID = "citizen-1";
const ORGANIZATION_ID = "org-landing";

vi.mock("../../utils/metrics.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/metrics.js")>()),
  bbActionPerformedCounter: { add: vi.fn() },
}));

vi.mock("../../utils/geo.js", () => ({ requestGeohash: vi.fn() }));

vi.mock("../../utils/authentication-factory.js", () => ({
  getPersonalProfileSdk: vi.fn().mockResolvedValue({
    getProfile: vi.fn().mockResolvedValue({
      data: { id: "citizen-1", linkedProfiles: [] },
    }),
  }),
}));

let pool: Pool;
let app: FastifyInstance;

beforeAll(() => {
  pool = getPoolFromConnectionString(process.env[DATABASE_TEST_URL_KEY]);
});

afterAll(async () => {
  await pool.end();
});

beforeEach(async () => {
  vi.mocked(bbActionPerformedCounter.add).mockReset();
  vi.mocked(requestGeohash).mockReturnValue(undefined);
  app = await signedInServer();
});

afterEach(async () => {
  await app.close();
});

// Server whose permission check signs the citizen in
async function signedInServer(): Promise<FastifyInstance> {
  const server = await build();
  server.addHook("onRequest", async (req: FastifyRequest) => {
    server.checkPermissions = async (
      request: FastifyRequest,
      _reply: FastifyReply,
    ) => {
      req.userData = {
        userId: CITIZEN_ID,
        accessToken: "accessToken",
        organizationId: undefined,
        isM2MApplication: false,
        scopes: [],
      };
      request.userData = req.userData;
    };
  });

  return server;
}

// Inserts a message, with metadata when given; returns its id
async function insertMessage(params: {
  recipientId?: string;
  securityLevel: SecurityLevels;
  metadata?: StoredMessageMetadata;
}): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `insert into messages(
        is_delivered, user_id, subject, excerpt, plain_text, rich_text,
        security_level, lang, preferred_transports, thread_name,
        organisation_id, scheduled_at, is_seen
      ) values (true, $1, 'Subject', 'Excerpt', 'Text', 'Rich', $2, 'en',
        '{email}', 'Thread', $3, now(), false)
      returning id`,
    [params.recipientId ?? CITIZEN_ID, params.securityLevel, ORGANIZATION_ID],
  );
  const messageId = rows[0].id;

  if (params.metadata) {
    await pool.query(
      "insert into message_metadata(message_id, metadata) values ($1, $2)",
      [messageId, params.metadata],
    );
  }

  return messageId;
}

function postLanding(messageId: string) {
  return app.inject({
    method: "POST",
    url: `/api/v1/message-actions/${messageId}/landings`,
  });
}

const journeyMetadata: StoredMessageMetadata = {
  journey: {
    journeyId: randomUUID(),
    submissionId: "ABCD1234",
    journeyStep: 2,
    messageTemplateId: "journey-template-7",
    geohash: "gcpv",
  },
};

describe("POST /api/v1/message-actions/:messageId/landings", () => {
  it("counts a Link landing on the Recipient's Secure journey message", async () => {
    const messageId = await insertMessage({
      securityLevel: ConfidentialSecurity,
      metadata: journeyMetadata,
    });

    const res = await postLanding(messageId);

    expect(res.statusCode).toBe(204);
    expect(bbActionPerformedCounter.add).toHaveBeenCalledExactlyOnceWith(1, {
      service_name: "messaging",
      action_type: "link_landing_secure_message",
      performer: "citizen",
      organization_id: ORGANIZATION_ID,
      message_id: "journey-template-7",
      journey_id: journeyMetadata.journey?.journeyId,
    });
  });

  it("counts nothing for a Non-secure message", async () => {
    const messageId = await insertMessage({ securityLevel: PublicSecurity });

    const res = await postLanding(messageId);

    expect(res.statusCode).toBe(204);
    expect(bbActionPerformedCounter.add).not.toHaveBeenCalled();
  });

  it("labels the landing with the viewer's geohash when the request has one", async () => {
    vi.mocked(requestGeohash).mockReturnValue("gc7x");
    const messageId = await insertMessage({
      securityLevel: ConfidentialSecurity,
    });

    await postLanding(messageId);

    expect(bbActionPerformedCounter.add).toHaveBeenCalledExactlyOnceWith(
      1,
      expect.objectContaining({ geohash: "gc7x" }),
    );
  });

  it("labels a message without an External template as NO_TEMPLATE, with no journey", async () => {
    const messageId = await insertMessage({
      securityLevel: ConfidentialSecurity,
    });

    await postLanding(messageId);

    expect(bbActionPerformedCounter.add).toHaveBeenCalledExactlyOnceWith(1, {
      service_name: "messaging",
      action_type: "link_landing_secure_message",
      performer: "citizen",
      organization_id: ORGANIZATION_ID,
      message_id: "NO_TEMPLATE",
    });
  });

  it("names the message as bb.messaging.message.sent does, so the rate divides matching series", async () => {
    const messageId = await insertMessage({
      securityLevel: ConfidentialSecurity,
      metadata: journeyMetadata,
    });
    const sent = messageSentLabels({
      organizationId: ORGANIZATION_ID,
      securityLevel: ConfidentialSecurity,
      messageMetadata: journeyMetadata,
    });

    await postLanding(messageId);

    expect(bbActionPerformedCounter.add).toHaveBeenCalledExactlyOnceWith(
      1,
      expect.objectContaining({
        organization_id: sent.organization_id,
        message_id: sent.message_id,
        journey_id: sent.journey_id,
      }),
    );
  });

  it("counts every landing, not once per message", async () => {
    const messageId = await insertMessage({
      securityLevel: ConfidentialSecurity,
    });

    await postLanding(messageId);
    await postLanding(messageId);

    expect(bbActionPerformedCounter.add).toHaveBeenCalledTimes(2);
  });

  it("returns 404 and counts nothing for an unknown message", async () => {
    const res = await postLanding(randomUUID());

    expect(res.statusCode).toBe(404);
    expect(bbActionPerformedCounter.add).not.toHaveBeenCalled();
  });

  it("returns 404 and counts nothing when the citizen is not the Recipient", async () => {
    const messageId = await insertMessage({
      recipientId: "citizen-2",
      securityLevel: ConfidentialSecurity,
    });

    const res = await postLanding(messageId);

    expect(res.statusCode).toBe(404);
    expect(bbActionPerformedCounter.add).not.toHaveBeenCalled();
  });

  it("logs a failed count and still answers 204", async () => {
    vi.mocked(bbActionPerformedCounter.add).mockImplementation(() => {
      throw new Error("exporter down");
    });
    const logError = vi.fn();
    app.addHook("onRequest", async (req) => {
      vi.spyOn(req.log, "error").mockImplementation(logError);
    });
    const messageId = await insertMessage({
      securityLevel: ConfidentialSecurity,
    });

    const res = await postLanding(messageId);

    expect(res.statusCode).toBe(204);
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.any(Error) }),
      "Failed to count link landing",
    );
  });
});
