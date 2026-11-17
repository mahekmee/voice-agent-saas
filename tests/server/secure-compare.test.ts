import { describe, expect, it } from "vitest";
import { bearerMatches } from "@/server/secure-compare";

describe("bearerMatches", () => {
  it("accepts the exact bearer header", () => {
    expect(bearerMatches("Bearer s3cret-value", "s3cret-value")).toBe(true);
  });

  it("rejects a wrong, missing, or differently-shaped header", () => {
    expect(bearerMatches("Bearer wrong", "s3cret-value")).toBe(false);
    expect(bearerMatches(null, "s3cret-value")).toBe(false);
    expect(bearerMatches("s3cret-value", "s3cret-value")).toBe(false);
    expect(bearerMatches("Bearer s3cret-value ", "s3cret-value")).toBe(false);
  });

  it("never matches when no secret is configured", () => {
    expect(bearerMatches("Bearer ", "")).toBe(false);
  });
});
