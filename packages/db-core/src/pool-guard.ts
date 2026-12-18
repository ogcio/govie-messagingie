import type { Pool, PoolClient } from "pg";

// Below the 60 minutes after which the database closes a connection.
export const MAX_CONNECTION_LIFETIME_SECONDS = 1800;

export interface PoolGuardLogger {
  warn: (obj: { err: Error }, msg: string) => void;
}

// An unhandled "error" from a closed connection exits the process.
export const guardPool = (pool: Pool, log: PoolGuardLogger): Pool => {
  pool.on("error", (err) => {
    log.warn({ err }, "Idle database connection dropped");
  });

  // A checked-out connection reports the error on itself, not on the pool.
  const onCheckedOutError = (err: Error) => {
    log.warn({ err }, "Checked-out database connection dropped");
  };

  pool.on("acquire", (client: PoolClient) => {
    client.on("error", onCheckedOutError);
  });

  pool.on("release", (_err: Error, client: PoolClient) => {
    client.off("error", onCheckedOutError);
  });

  return pool;
};
