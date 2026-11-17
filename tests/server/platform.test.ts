import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDatabase, type TestDatabase } from "../db-test-helper";
import { organizationMembers, users } from "@/db/schema";
import {
  isPlatformOperatorEmail,
  isPublicSignupEnabled,
  PlatformOperatorRequiredError,
} from "@/server/platform";
import { provisionWorkspace } from "@/server/services/organization.service";

let db: TestDatabase;

async function seedUser(email: string) {
  const [user] = await db
    .insert(users)
    .values({ email, name: "Operator", passwordHash: "x" })
    .returning();
  return user;
}

beforeEach(async () => {
  db = await createTestDatabase();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("platform controls", () => {
  it("keeps public sign-up closed unless explicitly enabled", () => {
    vi.stubEnv("ALLOW_PUBLIC_SIGNUP", "");
    expect(isPublicSignupEnabled()).toBe(false);
    vi.stubEnv("ALLOW_PUBLIC_SIGNUP", "1");
    expect(isPublicSignupEnabled()).toBe(false);
    vi.stubEnv("ALLOW_PUBLIC_SIGNUP", "true");
    expect(isPublicSignupEnabled()).toBe(true);
  });

  it("matches operator emails case-insensitively and ignores blanks", () => {
    vi.stubEnv("PLATFORM_OPERATOR_EMAILS", " Ops@SageLine.test , ,");
    expect(isPlatformOperatorEmail("ops@sageline.test")).toBe(true);
    expect(isPlatformOperatorEmail("")).toBe(false);
    expect(isPlatformOperatorEmail("someone@sageline.test")).toBe(false);
  });

  it("lets an operator provision a client workspace they own", async () => {
    vi.stubEnv("PLATFORM_OPERATOR_EMAILS", "ops@sageline.test");
    const operator = await seedUser("ops@sageline.test");

    const organization = await provisionWorkspace(db, {
      userId: operator.id,
      name: "Rivera Plumbing",
      timezone: "America/Chicago",
    });

    expect(organization.timezone).toBe("America/Chicago");
    const [membership] = await db
      .select()
      .from(organizationMembers)
      .where(eq(organizationMembers.organizationId, organization.id));
    expect(membership).toMatchObject({ userId: operator.id, role: "owner" });
  });

  it("refuses workspace provisioning for anyone else", async () => {
    vi.stubEnv("PLATFORM_OPERATOR_EMAILS", "ops@sageline.test");
    const visitor = await seedUser("visitor@example.com");

    await expect(
      provisionWorkspace(db, { userId: visitor.id, name: "Sneaky Co" }),
    ).rejects.toBeInstanceOf(PlatformOperatorRequiredError);
  });
});
