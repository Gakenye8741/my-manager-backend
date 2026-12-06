// // Imports
// import "dotenv/config"
// import { drizzle } from "drizzle-orm/node-postgres"
// import { Client }  from "pg"
// import * as schema from "./schema"
// // Define Client
// export const client =new Client({
//     connectionString: process.env.DATABASE_URL as string
// })
// // Establish Connection
// const main = async () => {
//     await client.connect();
// }

// // Catch error
// main().catch(console.error);

// // Initialize Drizzle
// const db = drizzle(client,{schema,logger: true});

// export default db;

// Imports
// drizzle/db.ts
import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set");
}

// Pool, not Client: handles concurrent requests and reconnects automatically.
// Client (what was in the commented block) opens one connection at startup
// and never recovers from a dropped socket.
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes("sslmode=")
    ? undefined
    : { rejectUnauthorized: false },
  max: 10,
});

const db = drizzle(pool, { schema, logger: true });

export default db;