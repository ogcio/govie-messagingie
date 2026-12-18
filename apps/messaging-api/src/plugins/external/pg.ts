import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "@fastify/postgres";
import { MAX_CONNECTION_LIFETIME_SECONDS } from "@ogcio/db-core";
import type { FastifyInstance } from "fastify";
import type { PoolConfig } from "pg";

export const autoConfig = (fastify: FastifyInstance): PoolConfig => {
  if (process.env.DATABASE_TEST_URL) {
    return {
      connectionString: process.env.DATABASE_TEST_URL,
      maxLifetimeSeconds: MAX_CONNECTION_LIFETIME_SECONDS,
    };
  }

  let sslConfig: PoolConfig["ssl"] = false;
  if (fastify.config.POSTGRES_SSL) {
    const certificatePath = path.resolve(
      fastify.dirname,
      "certificates/global-bundle.pem",
    );

    const ca = readFileSync(certificatePath);
    sslConfig = {
      rejectUnauthorized: true,
      ca,
    };
  }

  return {
    host: fastify.config.POSTGRES_HOST,
    port: fastify.config.POSTGRES_PORT,
    user: fastify.config.POSTGRES_USER,
    password: fastify.config.POSTGRES_PASSWORD,
    database: fastify.config.POSTGRES_DB_NAME,
    ssl: sslConfig,
    maxLifetimeSeconds: MAX_CONNECTION_LIFETIME_SECONDS,
  };
};

export default pg;
