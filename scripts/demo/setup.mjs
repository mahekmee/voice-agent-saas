#!/usr/bin/env node
/**
 * Creates (or resets) a demo business that is ready to take a simulated call:
 * an operator login, the "Rivera Plumbing" workspace in Austin's time zone,
 * an agent already "synced" to the demo Vapi, a registered phone number, and
 * a Google Calendar connection pointing at the demo stand-in.
 *
 * Safe to run again: it deletes the previous demo workspace first.
 *
 * Needs DATABASE_URL (migrated with `npm run db:migrate`) and
 * CALENDAR_TOKEN_ENCRYPTION_KEY in the environment.
 *
 * Usage: node --env-file=.env.demo scripts/demo/setup.mjs
 */
import { createCipheriv, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import postgres from "postgres";

export const DEMO = {
  email: process.env.DEMO_LOGIN_EMAIL || "demo@sageline.test",
  password: process.env.DEMO_LOGIN_PASSWORD || "SageLineDemo2026!",
  slug: "demo-rivera-plumbing",
  business: "Rivera Plumbing",
  timezone: "America/Chicago",
  businessNumber: "+15125550142",
  ownerCell: "+15125550188",
};

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}. Copy .env.demo.example to .env.demo and fill it in.`);
    process.exit(1);
  }
  return value;
}

function encryptRefreshToken(token, encodedKey) {
  const key = Buffer.from(encodedKey, "base64");
  if (key.length !== 32) throw new Error("CALENDAR_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}

const sql = postgres(requireEnv("DATABASE_URL"), { max: 1, onnotice: () => {} });
const encryptionKey = requireEnv("CALENDAR_TOKEN_ENCRYPTION_KEY");

try {
  await sql.begin(async (tx) => {
    await tx`delete from organizations where slug = ${DEMO.slug}`;

    const passwordHash = await bcrypt.hash(DEMO.password, 12);
    const [user] = await tx`
      insert into users (email, name, password_hash)
      values (${DEMO.email}, 'Demo Owner', ${passwordHash})
      on conflict (email) do update set password_hash = excluded.password_hash
      returning id`;

    const [org] = await tx`
      insert into organizations (name, slug, timezone, business_hours_start_minutes, business_hours_end_minutes, business_days, monthly_minute_limit)
      values (${DEMO.business}, ${DEMO.slug}, ${DEMO.timezone}, 480, 1080, ${[1, 2, 3, 4, 5, 6]}, 500)
      returning id`;
    await tx`insert into organization_members (organization_id, user_id, role) values (${org.id}, ${user.id}, 'owner')`;

    const prompt = [
      "You are the front desk for Rivera Plumbing, a family-run plumber in Austin, Texas.",
      "Be warm and brief. Book service visits, quote only from the price list, and transfer",
      "emergencies (burst pipes, gas smell, flooding) to Carlos.",
    ].join(" ");
    const [agent] = await tx`
      insert into agents (organization_id, name, system_prompt, transfer_number, status, vapi_assistant_id)
      values (${org.id}, 'Rivera Front Desk', ${prompt}, ${DEMO.ownerCell}, 'active', 'demo-assistant-1')
      returning id`;

    await tx`delete from phone_numbers where e164_number = ${DEMO.businessNumber}`;
    await tx`
      insert into phone_numbers (organization_id, agent_id, twilio_number_sid, e164_number, vapi_phone_number_id)
      values (${org.id}, ${agent.id}, 'PNdemo0000000000000000000000000001', ${DEMO.businessNumber}, 'demo-vapi-number-1')`;

    await tx`
      insert into google_calendar_integrations (organization_id, encrypted_refresh_token)
      values (${org.id}, ${encryptRefreshToken("demo-refresh-token", encryptionKey)})`;
  });

  console.log("Demo workspace ready.");
  console.log(`  Business:      ${DEMO.business} (${DEMO.timezone}, Mon-Sat 8:00-18:00)`);
  console.log(`  Phone number:  ${DEMO.businessNumber}`);
  console.log(`  Log in at:     ${process.env.APP_URL || "http://localhost:3000"}/login`);
  console.log(`  Email:         ${DEMO.email}`);
  console.log(`  Password:      ${DEMO.password}`);
} finally {
  await sql.end();
}
