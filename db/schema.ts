import { relations, sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Phase 0 schema.
 *
 * Users are global identities. An `organization` is a tenant/workspace.
 * `organizationMembers` is the join table that lets one user belong to
 * more than one organization with a role scoped to that organization —
 * this is what workspace switching is built on.
 *
 * `agents` stores the shape the product will eventually need
 * (name, description, system prompt, voice config, language, status),
 * but Phase 0 only ever writes `name` and `status` — the rest are
 * nullable and unused until Vapi/Twilio wiring lands in a later phase.
 * No provider ids (Twilio number SID, Vapi assistant id) exist yet;
 * those are added when that integration is actually built, not before.
 */

export const memberRoleEnum = pgEnum("member_role", [
  "owner",
  "admin",
  "member",
]);

export const agentStatusEnum = pgEnum("agent_status", [
  "draft",
  "active",
  "disabled",
]);

export const voiceProviderEnum = pgEnum("voice_provider", [
  "vapi",
  "openai_realtime",
]);

export const phoneNumberStatusEnum = pgEnum("phone_number_status", [
  "active",
  "inactive",
]);

export const callStatusEnum = pgEnum("call_status", [
  "ringing",
  "in_progress",
  "completed",
  "failed",
  "no_answer",
  "voicemail",
]);

export const transcriptRoleEnum = pgEnum("transcript_role", [
  "user",
  "assistant",
  "system",
]);

export const webhookProviderEnum = pgEnum("webhook_provider", [
  "twilio",
  "vapi",
]);

export const appointmentStatusEnum = pgEnum("appointment_status", [
  "scheduled",
  "completed",
  "cancelled",
]);

export const jobStatusEnum = pgEnum("job_status", [
  "open",
  "in_progress",
  "completed",
  "cancelled",
]);

export const toolExecutionStatusEnum = pgEnum("tool_execution_status", [
  "success",
  "failure",
]);

/**
 * A business outcome, distinct from `calls.status` (lifecycle state).
 * Set by the tool executor when a tool handler's result declares one
 * (see server/tools/types.ts ToolResult.outcome and
 * server/tools/executor.ts) — never inferred from `calls.status` or
 * `ended_reason`. If more than one outcome-bearing tool succeeds on the
 * same call (e.g. book_appointment then create_job), the LAST one to
 * succeed wins; this is a single best-summary field for the call list,
 * not a full history — the full history is `tool_executions`.
 */
export const callOutcomeEnum = pgEnum("call_outcome", [
  "appointment_booked",
  "job_created",
  "transferred_to_human",
  "sms_sent",
  "callback_requested",
]);

export const callHandoffStatusEnum = pgEnum("call_handoff_status", [
  "initiated",
  "connected",
  "completed",
  "no_answer",
  "failed",
]);

export const campaignStatusEnum = pgEnum("campaign_status", [
  "draft",
  // Scheduled for a future start. The dispatcher only picks it up once
  // `scheduled_at` has passed.
  "scheduled",
  "active",
  "paused",
  "completed",
]);

export const campaignContactStatusEnum = pgEnum("campaign_contact_status", [
  "pending",
  "calling",
  "completed",
  "failed",
  "no_answer",
]);

export const knowledgeFileStatusEnum = pgEnum("knowledge_file_status", [
  "processing",
  "done",
  "failed",
]);

export const demoRequestStatusEnum = pgEnum("demo_request_status", [
  "new",
  "contacted",
  "closed",
]);

export const emailOutboxStatusEnum = pgEnum("email_outbox_status", [
  "pending",
  "sent",
  "failed",
]);

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  // Business hours are LOCAL wall-clock time in `timezone` (an IANA
  // name). Appointments themselves are stored as UTC instants; these
  // columns only decide which instants are bookable.
  timezone: text("timezone").notNull().default("America/New_York"),
  businessHoursStartMinutes: integer("business_hours_start_minutes")
    .notNull()
    .default(540),
  businessHoursEndMinutes: integer("business_hours_end_minutes")
    .notNull()
    .default(1020),
  // ISO weekdays: 1 = Monday ... 7 = Sunday.
  businessDays: integer("business_days")
    .array()
    .notNull()
    .default(sql`'{1,2,3,4,5}'::integer[]`),
  // Spending guard for the shared Twilio/Vapi/LLM accounts: once a
  // workspace's calls this calendar month (UTC) reach this many minutes,
  // new inbound calls are forwarded to the business instead of the AI.
  // Set by a platform operator.
  monthlyMinuteLimit: integer("monthly_minute_limit").notNull().default(500),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  slugUnique: uniqueIndex("organizations_slug_unique").on(table.slug),
}));

export const googleCalendarIntegrations = pgTable("google_calendar_integrations", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  calendarId: text("calendar_id").notNull().default("primary"),
  encryptedRefreshToken: text("encrypted_refresh_token").notNull(),
  connectedAt: timestamp("connected_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  organizationUnique: uniqueIndex("google_calendar_integrations_organization_unique")
    .on(table.organizationId),
}));

export const hubspotIntegrations = pgTable("hubspot_integrations", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  encryptedRefreshToken: text("encrypted_refresh_token").notNull(),
  connectedAt: timestamp("connected_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  organizationUnique: uniqueIndex("hubspot_integrations_organization_unique")
    .on(table.organizationId),
}));

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  emailUnique: uniqueIndex("users_email_unique").on(table.email),
}));

export const organizationMembers = pgTable("organization_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  role: memberRoleEnum("role").notNull().default("member"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  orgUserUnique: uniqueIndex("organization_members_org_user_unique").on(
    table.organizationId,
    table.userId,
  ),
}));

export const organizationInvites = pgTable("organization_invites", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  invitedByUserId: uuid("invited_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  email: text("email").notNull(),
  role: memberRoleEnum("role").notNull().default("member"),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  tokenHashUnique: uniqueIndex("organization_invites_token_hash_unique").on(table.tokenHash),
  pendingEmailUnique: uniqueIndex("organization_invites_pending_email_unique")
    .on(table.organizationId, table.email)
    .where(sql`${table.acceptedAt} is null and ${table.revokedAt} is null`),
  organizationEmailIdx: index("organization_invites_organization_email_idx").on(
    table.organizationId,
    table.email,
  ),
  organizationCreatedIdx: index("organization_invites_organization_created_idx").on(
    table.organizationId,
    table.createdAt,
  ),
}));

/**
 * Public landing-page leads ("Request a demo" / "Join early access").
 *
 * These are NOT accounts — no password, no user row. A lead is a
 * stranger who filled in the public form, so the table is deliberately
 * not part of the tenant model: it has no `organization_id`, and it is
 * never joined to `users`. The only reason it exists is so the team
 * can follow up. `email` is unique so one person can't silently create
 * duplicate leads by double-submitting, and re-submitting the same
 * email updates the existing row instead.
 */
export const demoRequests = pgTable("demo_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  company: text("company"),
  phone: text("phone"),
  // What the lead told us they want the agent to do — drives the demo.
  useCase: text("use_case"),
  // Free-text volume estimate ("10-50 calls/day"). Kept as text
  // because it is a survey answer, not a computed metric.
  callVolume: text("call_volume"),
  message: text("message"),
  status: demoRequestStatusEnum("status").notNull().default("new"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  emailUnique: uniqueIndex("demo_requests_email_unique").on(table.email),
  statusCreatedIdx: index("demo_requests_status_created_idx").on(
    table.status,
    table.createdAt,
  ),
}));

/**
 * Durable outbox for transactional email (today: workspace invitation
 * links).
 *
 * Writing the email row and marking the invite "emailed" happen in the
 * SAME transaction as creating the invite, so we can never end up with
 * an invite that was sent but has no record, or a record of an email
 * that was never queued. A separate process (or a manual trigger) then
 * drains `pending` rows through the configured email provider.
 *
 * `attempts` and `lastError` make retries observable: a row that has
 * been attempted more than once and is still `pending` is a delivery
 * problem someone needs to look at, not something to retry silently
 * forever.
 */
export const emailOutbox = pgTable("email_outbox", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  toEmail: text("to_email").notNull(),
  subject: text("subject").notNull(),
  // Rendered plain-text body. Stored as text (not HTML) so it can be
  // used as-is by any provider and is greppable in the database.
  body: text("body").notNull(),
  // Which flow created this email — lets us trace an email back to
  // the invite that caused it.
  kind: text("kind").notNull().default("organization_invite"),
  status: emailOutboxStatusEnum("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  orgCreatedIdx: index("email_outbox_organization_created_idx").on(
    table.organizationId,
    table.createdAt,
  ),
  statusCreatedIdx: index("email_outbox_status_created_idx").on(
    table.status,
    table.createdAt,
  ),
}));

/**
 * Fixed-window rate-limit counters.
 *
 * The key is the caller identity that the limit applies to (an API key
 * id, an IP address, an email address, ...), scoped by `bucket` so
 * different limits can share the table without colliding. `windowStart`
 * is the start of the current fixed window and `count` is how many
 * requests have been seen in it.
 *
 * The counter is read and written in ONE statement (see
 * server/services/rate-limit.service.ts) so concurrent requests can't
 * both read "count = 4" and both write "count = 5" and let a caller
 * exceed the limit. The primary key is (bucket, key, windowStart) so
 * the upsert is a conflict on a natural key rather than a
 * read-then-write race.
 */
export const rateLimitCounters = pgTable("rate_limit_counters", {
  bucket: text("bucket").notNull(),
  key: text("key").notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  counterPk: uniqueIndex("rate_limit_counters_bucket_key_window_unique").on(
    table.bucket,
    table.key,
    table.windowStart,
  ),
  windowIdx: index("rate_limit_counters_window_start_idx").on(table.windowStart),
}));

export const apiKeys = pgTable("api_keys", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  name: text("name").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  keyHash: text("key_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (table) => ({
  keyHashUnique: uniqueIndex("api_keys_key_hash_unique").on(table.keyHash),
  organizationIdx: index("api_keys_organization_id_idx").on(table.organizationId),
}));

export const agents = pgTable("agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  // Nullable / unused by the UI in Phase 0 — see file header.
  description: text("description"),
  systemPrompt: text("system_prompt"),
  voiceConfig: jsonb("voice_config").$type<Record<string, unknown>>(),
  language: text("language").notNull().default("en"),
  status: agentStatusEnum("status").notNull().default("draft"),
  voiceProvider: voiceProviderEnum("voice_provider").notNull().default("vapi"),
  // Set once the agent has been synced to Vapi as an assistant (Phase 1).
  // Null until then — sync is an explicit, manually-triggered action, not
  // automatic on every create/update (see server/integrations/vapi).
  vapiAssistantId: text("vapi_assistant_id"),
  vapiKnowledgeToolId: text("vapi_knowledge_tool_id"),
  // Pre-approved live-transfer destination (Phase 1.1 tool framework).
  // Deliberately NOT settable by the LLM at call time — see
  // server/tools/definitions/transfer-call.ts. Null means transfers are
  // disabled for this agent.
  transferNumber: text("transfer_number"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const agentKnowledgeFiles = pgTable("agent_knowledge_files", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  agentId: uuid("agent_id")
    .notNull()
    .references(() => agents.id, { onDelete: "cascade" }),
  vapiFileId: text("vapi_file_id").notNull(),
  name: text("name").notNull(),
  bytes: integer("bytes").notNull(),
  status: knowledgeFileStatusEnum("status").notNull().default("processing"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  vapiFileUnique: uniqueIndex("agent_knowledge_files_vapi_file_unique").on(
    table.vapiFileId,
  ),
  agentIdx: index("agent_knowledge_files_agent_id_idx").on(table.agentId),
  organizationAgentIdx: index("agent_knowledge_files_organization_agent_idx").on(
    table.organizationId,
    table.agentId,
  ),
}));

/**
 * Phase 1: inbound voice calling.
 *
 * A phone number is a real Twilio number the organization owns, manually
 * registered here (buying/configuring the number itself happens in the
 * Twilio console — see README "Manual setup required"). Its Voice webhook
 * must point at /api/voice/twilio/inbound in this app. `agentId` is
 * nullable: a number can be registered before it's assigned to an agent,
 * and the inbound webhook handler treats "no agent assigned" as a normal,
 * gracefully-handled case rather than an error.
 */
export const phoneNumbers = pgTable("phone_numbers", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  agentId: uuid("agent_id").references(() => agents.id, { onDelete: "set null" }),
  twilioNumberSid: text("twilio_number_sid").notNull(),
  e164Number: text("e164_number").notNull(),
  // The Vapi phone-number record id this Twilio number was imported as
  // (Vapi dashboard: "Import number from Twilio" — see README). Required
  // by Vapi's phone-call-bypass API even when Vapi isn't managing the
  // Twilio webhook itself; nullable here only until that manual import
  // step has been done for this number.
  vapiPhoneNumberId: text("vapi_phone_number_id"),
  status: phoneNumberStatusEnum("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  twilioSidUnique: uniqueIndex("phone_numbers_twilio_sid_unique").on(
    table.twilioNumberSid,
  ),
  e164Unique: uniqueIndex("phone_numbers_e164_unique").on(table.e164Number),
  // One Vapi phone-number id may back only one registered number, so a
  // workspace can never place calls with another workspace's caller ID.
  vapiPhoneNumberIdUnique: uniqueIndex("phone_numbers_vapi_phone_number_id_unique").on(
    table.vapiPhoneNumberId,
  ),
}));

export const campaigns = pgTable("campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  agentId: uuid("agent_id")
    .notNull()
    .references(() => agents.id, { onDelete: "restrict" }),
  phoneNumberId: uuid("phone_number_id")
    .notNull()
    .references(() => phoneNumbers.id, { onDelete: "restrict" }),
  status: campaignStatusEnum("status").notNull().default("draft"),
  // A non-null claim prevents overlapping dispatches for a campaign.
  activeContactId: uuid("active_contact_id"),
  // Earliest time the dispatcher may start this campaign. Null means
  // "as soon as it is started".
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  // Minimum spacing between two dispatches in the same campaign. This is
  // what keeps an unattended run from placing every call back-to-back.
  dispatchIntervalSeconds: integer("dispatch_interval_seconds")
    .notNull()
    .default(60),
  // When the last contact was handed to the provider. Used both for
  // pacing and to detect a dispatch that was claimed but never completed.
  lastDispatchedAt: timestamp("last_dispatched_at", { withTimezone: true }),
  // How many times a contact may be attempted before it is parked as
  // failed instead of being retried again.
  maxAttempts: integer("max_attempts").notNull().default(3),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  organizationIdx: index("campaigns_organization_id_idx").on(table.organizationId),
}));

export const campaignContacts = pgTable("campaign_contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id")
    .notNull()
    .references(() => campaigns.id, { onDelete: "cascade" }),
  phoneNumber: text("phone_number").notNull(),
  consentConfirmedAt: timestamp("consent_confirmed_at", { withTimezone: true })
    .notNull(),
  consentConfirmedByUserId: uuid("consent_confirmed_by_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  status: campaignContactStatusEnum("status").notNull().default("pending"),
  // How many times this contact has been claimed for a call. Incremented
  // at claim time, so a crash mid-dispatch still counts as an attempt.
  attempts: integer("attempts").notNull().default(0),
  // Earliest time this contact may be claimed again. Null means "no retry
  // scheduled" — i.e. it has never failed — which is why new contacts are
  // due immediately instead of waiting on the database clock.
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
  // Why the last dispatch failed. Kept so a failure is diagnosable from
  // the campaign page instead of only in server logs.
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  campaignPhoneUnique: uniqueIndex("campaign_contacts_campaign_phone_unique").on(
    table.campaignId,
    table.phoneNumber,
  ),
  campaignStatusIdx: index("campaign_contacts_campaign_status_idx").on(
    table.campaignId,
    table.status,
  ),
  // The dispatcher's claim query filters on exactly this triple.
  campaignPendingIdx: index("campaign_contacts_pending_idx").on(
    table.campaignId,
    table.status,
    table.nextAttemptAt,
  ),
}));

/**
 * One row per phone call. Created the moment an inbound Twilio call is
 * matched to a phone number + agent (see app/api/voice/twilio/inbound);
 * updated as Vapi's status-update / end-of-call-report events arrive
 * (see app/api/voice/vapi/events). `status` is call-lifecycle state only
 * (queued/ringing/in-progress/ended-with-a-reason) — the business
 * outcome (an appointment got booked, a job got created, ...) lives in
 * the separate `outcome` column, set by the tool executor, never
 * conflated with `status`.
 */
export const calls = pgTable("calls", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  agentId: uuid("agent_id")
    .notNull()
    .references(() => agents.id, { onDelete: "cascade" }),
  phoneNumberId: uuid("phone_number_id")
    .notNull()
    .references(() => phoneNumbers.id, { onDelete: "cascade" }),
  campaignContactId: uuid("campaign_contact_id")
    .references(() => campaignContacts.id, { onDelete: "set null" }),
  twilioCallSid: text("twilio_call_sid"),
  vapiCallId: text("vapi_call_id"),
  fromNumber: text("from_number").notNull(),
  toNumber: text("to_number").notNull(),
  status: callStatusEnum("status").notNull().default("ringing"),
  endedReason: text("ended_reason"),
  outcome: callOutcomeEnum("outcome"),
  // Set by the request_callback tool when the caller wants the owner to
  // phone them back; cleared from the owner's "Needs you" list by
  // callback_resolved_at ("Mark done").
  callbackReason: text("callback_reason"),
  callbackRequestedAt: timestamp("callback_requested_at", { withTimezone: true }),
  callbackResolvedAt: timestamp("callback_resolved_at", { withTimezone: true }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  answeredAt: timestamp("answered_at", { withTimezone: true }),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  durationSeconds: integer("duration_seconds"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  twilioSidUnique: uniqueIndex("calls_twilio_call_sid_unique").on(
    table.twilioCallSid,
  ),
  vapiCallIdUnique: uniqueIndex("calls_vapi_call_id_unique").on(table.vapiCallId),
  orgIdx: index("calls_organization_id_idx").on(table.organizationId),
}));

/**
 * Individual transcript lines for a call. `sequenceNumber` is assigned by
 * US (not by the provider) to preserve display order regardless of
 * webhook delivery/retry order. Only "final" transcript chunks are
 * persisted as user/assistant rows (partial chunks are noise, filtered in
 * the webhook handler) — see server/services/call.service.ts.
 */
export const callTranscripts = pgTable("call_transcripts", {
  id: uuid("id").primaryKey().defaultRandom(),
  callId: uuid("call_id")
    .notNull()
    .references(() => calls.id, { onDelete: "cascade" }),
  role: transcriptRoleEnum("role").notNull(),
  content: text("content").notNull(),
  timestamp: timestamp("timestamp", { withTimezone: true }).notNull().defaultNow(),
  sequenceNumber: integer("sequence_number").notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  callSequenceUnique: uniqueIndex("call_transcripts_call_sequence_unique").on(
    table.callId,
    table.sequenceNumber,
  ),
}));

export const callHandoffs = pgTable("call_handoffs", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  callId: uuid("call_id")
    .notNull()
    .references(() => calls.id, { onDelete: "cascade" }),
  destinationNumber: text("destination_number").notNull(),
  reason: text("reason"),
  summary: text("summary").notNull(),
  status: callHandoffStatusEnum("status").notNull().default("initiated"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  answeredAt: timestamp("answered_at", { withTimezone: true }),
  endedAt: timestamp("ended_at", { withTimezone: true }),
}, (table) => ({
  orgCreatedIdx: index("call_handoffs_organization_created_idx").on(
    table.organizationId,
    table.createdAt,
  ),
  callIdx: index("call_handoffs_call_id_idx").on(table.callId),
}));

/**
 * Idempotency ledger for provider webhooks. `externalEventId` is not
 * something either provider hands us directly (neither Twilio's nor
 * Vapi's inbound-call/event payloads include a stable, documented event
 * id) — it's a dedupe key WE derive per provider in the webhook route
 * (Twilio: the CallSid; Vapi: call id + message type + a content hash,
 * since Vapi can resend the exact same message). See the webhook routes
 * under app/api/voice/ for exactly how each is built.
 */
export const webhookEvents = pgTable("webhook_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  provider: webhookProviderEnum("provider").notNull(),
  externalEventId: text("external_event_id").notNull(),
  eventType: text("event_type").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  providerEventUnique: uniqueIndex("webhook_events_provider_event_unique").on(
    table.provider,
    table.externalEventId,
  ),
}));

/**
 * Agent tool and calendar integration data model.
 *
 * These back a small, generic set of demo tools (get/create customer,
 * check availability, book appointment, create job). Availability and
 * bookings are synced to the organization's connected Google primary
 * calendar; business hours remain fixed at 9am-5pm UTC. When HubSpot is
 * connected, customer records sync to HubSpot contacts and jobs sync to
 * associated deals; the local rows remain the source for app behavior.
 */
export const customers = pgTable("customers", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  notes: text("notes"),
  hubspotContactId: text("hubspot_contact_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  orgPhoneUnique: uniqueIndex("customers_organization_phone_unique").on(
    table.organizationId,
    table.phone,
  ),
}));

export const appointments = pgTable("appointments", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  agentId: uuid("agent_id")
    .notNull()
    .references(() => agents.id, { onDelete: "cascade" }),
  callId: uuid("call_id").references(() => calls.id, { onDelete: "set null" }),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
  durationMinutes: integer("duration_minutes").notNull().default(30),
  googleEventId: text("google_event_id"),
  status: appointmentStatusEnum("status").notNull().default("scheduled"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  orgIdx: index("appointments_organization_id_idx").on(table.organizationId),
}));

export const jobs = pgTable("jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  appointmentId: uuid("appointment_id").references(() => appointments.id, {
    onDelete: "set null",
  }),
  description: text("description").notNull(),
  status: jobStatusEnum("status").notNull().default("open"),
  hubspotDealId: text("hubspot_deal_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  orgIdx: index("jobs_organization_id_idx").on(table.organizationId),
}));

/**
 * Execution ledger for every tool call an agent makes, successful or
 * not — this is what "log execution" means in practice: every row here
 * is one LLM-initiated tool invocation, with what it was given, what it
 * got back (or the error), and how long it took. `callId` is nullable
 * only because the executor is technically callable outside a live call
 * (e.g. future testing tools); in the actual webhook path it's always set.
 */
export const toolExecutions = pgTable("tool_executions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  agentId: uuid("agent_id")
    .notNull()
    .references(() => agents.id, { onDelete: "cascade" }),
  callId: uuid("call_id").references(() => calls.id, { onDelete: "cascade" }),
  toolName: text("tool_name").notNull(),
  input: jsonb("input").$type<Record<string, unknown>>().notNull(),
  output: jsonb("output").$type<Record<string, unknown>>(),
  status: toolExecutionStatusEnum("status").notNull(),
  error: text("error"),
  durationMs: integer("duration_ms").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  callIdx: index("tool_executions_call_id_idx").on(table.callId),
}));

export const organizationsRelations = relations(organizations, ({ many, one }) => ({
  members: many(organizationMembers),
  invites: many(organizationInvites),
  apiKeys: many(apiKeys),
  agents: many(agents),
  googleCalendarIntegration: one(googleCalendarIntegrations),
  hubspotIntegration: one(hubspotIntegrations),
  campaigns: many(campaigns),
  emails: many(emailOutbox),
}));

export const googleCalendarIntegrationsRelations = relations(
  googleCalendarIntegrations,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [googleCalendarIntegrations.organizationId],
      references: [organizations.id],
    }),
  }),
);

export const hubspotIntegrationsRelations = relations(hubspotIntegrations, ({ one }) => ({
  organization: one(organizations, {
    fields: [hubspotIntegrations.organizationId],
    references: [organizations.id],
  }),
}));

export const usersRelations = relations(users, ({ many }) => ({
  memberships: many(organizationMembers),
  sentOrganizationInvites: many(organizationInvites),
  createdApiKeys: many(apiKeys),
}));

export const apiKeysRelations = relations(apiKeys, ({ one }) => ({
  organization: one(organizations, {
    fields: [apiKeys.organizationId],
    references: [organizations.id],
  }),
  createdBy: one(users, {
    fields: [apiKeys.createdByUserId],
    references: [users.id],
  }),
}));

export const organizationMembersRelations = relations(
  organizationMembers,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [organizationMembers.organizationId],
      references: [organizations.id],
    }),
    user: one(users, {
      fields: [organizationMembers.userId],
      references: [users.id],
    }),
  }),
);

export const organizationInvitesRelations = relations(
  organizationInvites,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [organizationInvites.organizationId],
      references: [organizations.id],
    }),
    invitedBy: one(users, {
      fields: [organizationInvites.invitedByUserId],
      references: [users.id],
    }),
  }),
);

export const agentsRelations = relations(agents, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [agents.organizationId],
    references: [organizations.id],
  }),
  phoneNumbers: many(phoneNumbers),
  calls: many(calls),
  campaigns: many(campaigns),
  knowledgeFiles: many(agentKnowledgeFiles),
}));

export const phoneNumbersRelations = relations(phoneNumbers, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [phoneNumbers.organizationId],
    references: [organizations.id],
  }),
  agent: one(agents, {
    fields: [phoneNumbers.agentId],
    references: [agents.id],
  }),
  calls: many(calls),
  campaigns: many(campaigns),
}));

export const callsRelations = relations(calls, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [calls.organizationId],
    references: [organizations.id],
  }),
  agent: one(agents, {
    fields: [calls.agentId],
    references: [agents.id],
  }),
  phoneNumber: one(phoneNumbers, {
    fields: [calls.phoneNumberId],
    references: [phoneNumbers.id],
  }),
  transcripts: many(callTranscripts),
  handoffs: many(callHandoffs),
  campaignContact: one(campaignContacts, {
    fields: [calls.campaignContactId],
    references: [campaignContacts.id],
  }),
}));

export const campaignsRelations = relations(campaigns, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [campaigns.organizationId],
    references: [organizations.id],
  }),
  agent: one(agents, {
    fields: [campaigns.agentId],
    references: [agents.id],
  }),
  phoneNumber: one(phoneNumbers, {
    fields: [campaigns.phoneNumberId],
    references: [phoneNumbers.id],
  }),
  contacts: many(campaignContacts),
}));

export const campaignContactsRelations = relations(campaignContacts, ({ one, many }) => ({
  campaign: one(campaigns, {
    fields: [campaignContacts.campaignId],
    references: [campaigns.id],
  }),
  consentConfirmedBy: one(users, {
    fields: [campaignContacts.consentConfirmedByUserId],
    references: [users.id],
  }),
  calls: many(calls),
}));

export const agentKnowledgeFilesRelations = relations(
  agentKnowledgeFiles,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [agentKnowledgeFiles.organizationId],
      references: [organizations.id],
    }),
    agent: one(agents, {
      fields: [agentKnowledgeFiles.agentId],
      references: [agents.id],
    }),
  }),
);

export const callTranscriptsRelations = relations(callTranscripts, ({ one }) => ({
  call: one(calls, {
    fields: [callTranscripts.callId],
    references: [calls.id],
  }),
}));

export const callHandoffsRelations = relations(callHandoffs, ({ one }) => ({
  organization: one(organizations, {
    fields: [callHandoffs.organizationId],
    references: [organizations.id],
  }),
  call: one(calls, {
    fields: [callHandoffs.callId],
    references: [calls.id],
  }),
}));

export const customersRelations = relations(customers, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [customers.organizationId],
    references: [organizations.id],
  }),
  appointments: many(appointments),
  jobs: many(jobs),
}));

export const appointmentsRelations = relations(appointments, ({ one }) => ({
  organization: one(organizations, {
    fields: [appointments.organizationId],
    references: [organizations.id],
  }),
  customer: one(customers, {
    fields: [appointments.customerId],
    references: [customers.id],
  }),
  agent: one(agents, {
    fields: [appointments.agentId],
    references: [agents.id],
  }),
  call: one(calls, {
    fields: [appointments.callId],
    references: [calls.id],
  }),
}));

export const jobsRelations = relations(jobs, ({ one }) => ({
  organization: one(organizations, {
    fields: [jobs.organizationId],
    references: [organizations.id],
  }),
  customer: one(customers, {
    fields: [jobs.customerId],
    references: [customers.id],
  }),
  appointment: one(appointments, {
    fields: [jobs.appointmentId],
    references: [appointments.id],
  }),
}));

export const toolExecutionsRelations = relations(toolExecutions, ({ one }) => ({
  organization: one(organizations, {
    fields: [toolExecutions.organizationId],
    references: [organizations.id],
  }),
  agent: one(agents, {
    fields: [toolExecutions.agentId],
    references: [agents.id],
  }),
  call: one(calls, {
    fields: [toolExecutions.callId],
    references: [calls.id],
  }),
}));

export const emailOutboxRelations = relations(emailOutbox, ({ one }) => ({
  organization: one(organizations, {
    fields: [emailOutbox.organizationId],
    references: [organizations.id],
  }),
}));

export type Organization = typeof organizations.$inferSelect;
export type NewOrganization = typeof organizations.$inferInsert;
export type GoogleCalendarIntegration = typeof googleCalendarIntegrations.$inferSelect;
export type NewGoogleCalendarIntegration = typeof googleCalendarIntegrations.$inferInsert;
export type HubspotIntegration = typeof hubspotIntegrations.$inferSelect;
export type NewHubspotIntegration = typeof hubspotIntegrations.$inferInsert;
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type OrganizationMember = typeof organizationMembers.$inferSelect;
export type NewOrganizationMember = typeof organizationMembers.$inferInsert;
export type OrganizationInvite = typeof organizationInvites.$inferSelect;
export type NewOrganizationInvite = typeof organizationInvites.$inferInsert;
export type ApiKey = typeof apiKeys.$inferSelect;
export type NewApiKey = typeof apiKeys.$inferInsert;
export type Agent = typeof agents.$inferSelect;
export type NewAgent = typeof agents.$inferInsert;
export type AgentKnowledgeFile = typeof agentKnowledgeFiles.$inferSelect;
export type NewAgentKnowledgeFile = typeof agentKnowledgeFiles.$inferInsert;
export type PhoneNumber = typeof phoneNumbers.$inferSelect;
export type NewPhoneNumber = typeof phoneNumbers.$inferInsert;
export type Campaign = typeof campaigns.$inferSelect;
export type NewCampaign = typeof campaigns.$inferInsert;
export type CampaignContact = typeof campaignContacts.$inferSelect;
export type NewCampaignContact = typeof campaignContacts.$inferInsert;
export type Call = typeof calls.$inferSelect;
export type NewCall = typeof calls.$inferInsert;
export type CallTranscript = typeof callTranscripts.$inferSelect;
export type NewCallTranscript = typeof callTranscripts.$inferInsert;
export type CallHandoff = typeof callHandoffs.$inferSelect;
export type NewCallHandoff = typeof callHandoffs.$inferInsert;
export type WebhookEvent = typeof webhookEvents.$inferSelect;
export type NewWebhookEvent = typeof webhookEvents.$inferInsert;
export type Customer = typeof customers.$inferSelect;
export type NewCustomer = typeof customers.$inferInsert;
export type Appointment = typeof appointments.$inferSelect;
export type NewAppointment = typeof appointments.$inferInsert;
export type Job = typeof jobs.$inferSelect;
export type NewJob = typeof jobs.$inferInsert;
export type ToolExecution = typeof toolExecutions.$inferSelect;
export type NewToolExecution = typeof toolExecutions.$inferInsert;
export type DemoRequest = typeof demoRequests.$inferSelect;
export type NewDemoRequest = typeof demoRequests.$inferInsert;
export type EmailOutboxEntry = typeof emailOutbox.$inferSelect;
export type NewEmailOutboxEntry = typeof emailOutbox.$inferInsert;
export type RateLimitCounter = typeof rateLimitCounters.$inferSelect;
export type MemberRole = (typeof memberRoleEnum.enumValues)[number];
export type AgentStatus = (typeof agentStatusEnum.enumValues)[number];
export type PhoneNumberStatus = (typeof phoneNumberStatusEnum.enumValues)[number];
export type CallStatus = (typeof callStatusEnum.enumValues)[number];
export type CallOutcome = (typeof callOutcomeEnum.enumValues)[number];
export type CallHandoffStatus = (typeof callHandoffStatusEnum.enumValues)[number];
export type CampaignStatus = (typeof campaignStatusEnum.enumValues)[number];
export type CampaignContactStatus =
  (typeof campaignContactStatusEnum.enumValues)[number];
export type KnowledgeFileStatus = (typeof knowledgeFileStatusEnum.enumValues)[number];
export type TranscriptRole = (typeof transcriptRoleEnum.enumValues)[number];
export type WebhookProvider = (typeof webhookProviderEnum.enumValues)[number];
export type AppointmentStatus = (typeof appointmentStatusEnum.enumValues)[number];
export type JobStatus = (typeof jobStatusEnum.enumValues)[number];
export type ToolExecutionStatus = (typeof toolExecutionStatusEnum.enumValues)[number];
export type DemoRequestStatus = (typeof demoRequestStatusEnum.enumValues)[number];
export type EmailOutboxStatus = (typeof emailOutboxStatusEnum.enumValues)[number];
