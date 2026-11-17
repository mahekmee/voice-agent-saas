import { eq } from "drizzle-orm";
import type { Database } from "@/db";
import { users } from "@/db/schema";
import { AppError } from "@/server/errors";

/**
 * Platform-level controls for running SageLine as a managed ("done for
 * you") service during the pilot.
 *
 * - Public self-service sign-up is OFF unless ALLOW_PUBLIC_SIGNUP=true.
 *   Clients get into a workspace through an invitation instead.
 * - Platform operators (PLATFORM_OPERATOR_EMAILS, comma-separated) are
 *   the people running the service. They can always register, provision
 *   client workspaces, and register phone numbers. Phone numbers live on
 *   the platform's shared Twilio/Vapi accounts, so only an operator — who
 *   has actually bought and imported the number — may attach one to a
 *   workspace. Otherwise any tenant could claim another tenant's number
 *   or Vapi phone-number id.
 */

export class PlatformOperatorRequiredError extends AppError {
  constructor(message = "Only the SageLine team can do this. Contact us and we'll set it up for you.") {
    super(message);
  }
}

export class SignupClosedError extends AppError {
  constructor() {
    super(
      "SageLine is invite-only during early access. Request a demo and we'll set up your workspace, or use the invitation link you were sent.",
    );
  }
}

export function isPublicSignupEnabled(): boolean {
  return process.env.ALLOW_PUBLIC_SIGNUP === "true";
}

function operatorEmails(): Set<string> {
  return new Set(
    (process.env.PLATFORM_OPERATOR_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isPlatformOperatorEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return operatorEmails().has(email.trim().toLowerCase());
}

/** Throws unless a brand-new account (with its own workspace) may be created for `email`. */
export function assertSignupAllowed(email: string): void {
  if (isPublicSignupEnabled() || isPlatformOperatorEmail(email)) return;
  throw new SignupClosedError();
}

export async function isPlatformOperator(db: Database, userId: string): Promise<boolean> {
  if (operatorEmails().size === 0) return false;
  const [user] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return isPlatformOperatorEmail(user?.email);
}

export async function requirePlatformOperator(db: Database, userId: string): Promise<void> {
  if (!(await isPlatformOperator(db, userId))) {
    throw new PlatformOperatorRequiredError();
  }
}
