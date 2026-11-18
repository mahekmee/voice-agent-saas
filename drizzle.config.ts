import "dotenv/config";
import { defineConfig } from "drizzle-kit";

// Migrations should use a direct (unpooled) connection. Vercel's Neon
// integration provides it as DATABASE_URL_UNPOOLED; otherwise DATABASE_URL.
const migrationUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!migrationUrl) {
  throw new Error("DATABASE_URL must be set to run drizzle-kit commands.");
}

export default defineConfig({
  schema: "./db/schema.ts",
  out: "./db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: migrationUrl,
  },
  strict: true,
  verbose: true,
});
