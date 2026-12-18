import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { autoConfig } from "../../plugins/external/pg.js";

describe("pg autoConfig connection lifetime", () => {
  const previous = process.env.DATABASE_TEST_URL;
  beforeEach(() => {
    delete process.env.DATABASE_TEST_URL;
  });
  afterEach(() => {
    if (previous !== undefined) {
      process.env.DATABASE_TEST_URL = previous;
    }
  });

  it("retires connections after 30 minutes", () => {
    const config = autoConfig({
      config: { POSTGRES_SSL: false },
    } as unknown as FastifyInstance);

    expect(config.maxLifetimeSeconds).toBe(1800);
  });
});
