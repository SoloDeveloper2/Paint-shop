import "../config/env.js";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { migrate } from "drizzle-orm/neon-http/migrator";
import * as schema from "./schema.js";

const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL_UNPOOLED or DATABASE_URL before applying migrations.");
const migrationDb = drizzle({ client: neon(connectionString), schema });
await migrate(migrationDb, { migrationsFolder: "../drizzle" });
console.info("Neon migrations applied.");
