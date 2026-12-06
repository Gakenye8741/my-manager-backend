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
import "dotenv/config";
import { migrate } from "drizzle-orm/neon-http/migrator";
import db from "./db";

// Run Migrations
async function migration() {
    console.log("------Migration Started------");
    await migrate(db, { migrationsFolder: __dirname + "/migrations" });
    console.log("-------Migration Ended Successfully-------");
    process.exit(0);
}

migration().catch((err) => {
    console.error("Migration Failed:", err);
    process.exit(1);
});