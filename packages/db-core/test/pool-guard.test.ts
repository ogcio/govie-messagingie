import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from "@testcontainers/postgresql";
import Fastify from "fastify";
import { type Kysely, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createPool } from "../src/db.js";
import { fastifyKysely } from "../src/fastify-kysely.js";
import { guardPool } from "../src/pool-guard.js";

let container: StartedPostgreSqlContainer;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18-alpine").start();
}, 120_000);

afterAll(async () => {
  await container?.stop();
});

describe("guardPool", () => {
  it("logs a dropped idle connection as a warning and keeps serving", async () => {
    const pool = new Pool({ connectionString: container.getConnectionUri() });
    const log = { warn: vi.fn() };
    guardPool(pool, log);

    const err = new Error("Connection terminated unexpectedly");
    expect(() => pool.emit("error", err)).not.toThrow();

    expect(log.warn).toHaveBeenCalledExactlyOnceWith(
      { err },
      "Idle database connection dropped",
    );
    const res = await pool.query("SELECT 1 AS one");
    expect(res.rows[0].one).toBe(1);

    await pool.end();
  });

  it("logs a dropped checked-out connection as a warning and keeps serving", async () => {
    const pool = new Pool({ connectionString: container.getConnectionUri() });
    const log = { warn: vi.fn() };
    guardPool(pool, log);

    const client = await pool.connect();
    const err = new Error("Connection terminated unexpectedly");
    expect(() => client.emit("error", err)).not.toThrow();
    client.release(err);

    expect(log.warn).toHaveBeenCalledExactlyOnceWith(
      { err },
      "Checked-out database connection dropped",
    );
    const res = await pool.query("SELECT 1 AS one");
    expect(res.rows[0].one).toBe(1);

    await pool.end();
  });

  it("logs a connection dropped after its release once, as idle", async () => {
    const pool = new Pool({ connectionString: container.getConnectionUri() });
    const log = { warn: vi.fn() };
    guardPool(pool, log);

    const client = await pool.connect();
    client.release();
    const err = new Error("Connection terminated unexpectedly");
    client.emit("error", err);

    expect(log.warn).toHaveBeenCalledExactlyOnceWith(
      { err },
      "Idle database connection dropped",
    );

    await pool.end();
  });
});

describe("createPool", () => {
  it("retires connections after 30 minutes by default", async () => {
    const pool = createPool({ connectionString: container.getConnectionUri() });

    expect(pool.options.maxLifetimeSeconds).toBe(1800);

    await pool.end();
  });

  it("lets the caller override the connection lifetime", async () => {
    const pool = createPool({
      connectionString: container.getConnectionUri(),
      pool: { maxLifetimeSeconds: 60 },
    });

    expect(pool.options.maxLifetimeSeconds).toBe(60);

    await pool.end();
  });
});

describe("fastifyKysely", () => {
  it("keeps serving when its own pool drops an idle connection", async () => {
    const connect = vi.spyOn(Pool.prototype, "connect");
    const app = Fastify();
    await app.register(fastifyKysely, {
      connectionString: container.getConnectionUri(),
    });
    await app.ready();
    await sql`SELECT 1`.execute((app as unknown as { db: Kysely<unknown> }).db);
    const pool = connect.mock.contexts[0] as Pool;
    const warn = vi.spyOn(app.log, "warn");

    const err = new Error("Connection terminated unexpectedly");
    expect(() => pool.emit("error", err)).not.toThrow();
    expect(warn).toHaveBeenCalledWith(
      { err },
      "Idle database connection dropped",
    );

    await app.close();
  });
});
