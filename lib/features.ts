/**
 * Feature flags for capabilities that exist in the code but are not yet
 * safe to offer to paying customers. Both default to OFF.
 *
 * - FEATURE_OUTBOUND_CAMPAIGNS: outbound dialling lacks do-not-call /
 *   opt-out handling and local calling windows, which US telemarketing
 *   rules (TCPA) require. Keep it off until those exist.
 * - FEATURE_OPENAI_REALTIME: the custom Twilio Media Streams + OpenAI
 *   Realtime voice path has not passed a live call yet. Agents set to it
 *   fall back to Vapi while the flag is off.
 */
export function isOutboundCampaignsEnabled(): boolean {
  return process.env.FEATURE_OUTBOUND_CAMPAIGNS === "true";
}

export function isOpenAiRealtimeEnabled(): boolean {
  return process.env.FEATURE_OPENAI_REALTIME === "true";
}
