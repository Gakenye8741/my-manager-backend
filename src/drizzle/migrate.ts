// // Geting imports
// import "dotenv/config"
// import {migrate} from "drizzle-orm/node-postgres/migrator"
// import db, { client }from './db'

// // Create Migrations
// async function migration() {
//     console.log('------Migration Started------');
//     await migrate(db, {migrationsFolder: __dirname + "/migrations"});
//     await client.end();
//     console.log(' -------Migration Ended Successfully-------');
//     process.exit(0);
// }

// migration().catch(console.error);

// Getting imports
// src/drizzle/migrate.ts
import "dotenv/config";
import path from "node:path";
import fs from "node:fs";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

const MIGRATIONS_FOLDER = path.join(__dirname, "migrations");
const JOURNAL_PATH = path.join(MIGRATIONS_FOLDER, "meta", "_journal.json");

// Neon best practice: use the DIRECT (non-pooler) connection string for
// migrations. The pooled connection runs through PgBouncer, which can break
// transactional DDL (CREATE TYPE / ALTER TABLE inside a BEGIN block).
const connectionString =
  process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL;

async function migration() {
  console.log("------Migration Started------");
  console.log(`Migrations folder: ${MIGRATIONS_FOLDER}`);
  console.log(`Connection: ${connectionString ? "✓ configured" : "✗ missing"}`);

  if (!connectionString) {
    throw new Error(
      "Set DIRECT_DATABASE_URL (preferred) or DATABASE_URL in your .env"
    );
  }

  if (!fs.existsSync(JOURNAL_PATH)) {
    throw new Error(
      `Missing journal file at ${JOURNAL_PATH}. ` +
        `Run 'pnpm drizzle-kit generate' first.`
    );
  }

  const pool = new Pool({ connectionString });
  const db = drizzle(pool);

  try {
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    console.log("-------Migration Ended Successfully-------");
  } finally {
    await pool.end();
  }
}

migration()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Migration Failed:", err);
    process.exit(1);
  });