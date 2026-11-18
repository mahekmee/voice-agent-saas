#!/usr/bin/env node
/**
 * Plays one realistic inbound call through SageLine's REAL webhook endpoints,
 * exactly the way Twilio and Vapi would, and prints what SageLine answers.
 *
 *   1. Twilio "a call comes in" webhook, with a valid X-Twilio-Signature
 *   2. Vapi status, transcript and tool-call webhooks (with X-Vapi-Secret)
 *   3. Vapi end-of-call report
 *
 * The tool results printed below (availability, booking refusals, the
 * booking itself) are computed by SageLine's own code. Only the caller's
 * words and the AI's replies are scripted, because no language model or
 * audio runs in this demo.
 *
 * Needs: the app running with the demo env (see docs/demo/README.md),
 * scripts/demo/mock-providers.mjs running, and scripts/demo/setup.mjs done.
 *
 * Usage: node --env-file=.env.demo scripts/demo/simulate-call.mjs [--pace=900]
 */
import twilio from "twilio";

const APP_URL = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
const MOCK_URL = (process.env.DEMO_MOCK_URL || "http://localhost:4010").replace(/\/$/, "");
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const VAPI_WEBHOOK_SECRET = process.env.VAPI_WEBHOOK_SECRET;
const BUSINESS_NUMBER = process.env.DEMO_BUSINESS_NUMBER || "+15125550142";
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
// --scenario=booking (default): a caller books a visit.
// --scenario=callback: a caller wants a quote, so the agent asks the owner to call back.
const SCENARIO = arg("scenario") ?? "booking";
const CALLER = arg("caller") ?? process.env.DEMO_CALLER_NUMBER ?? (SCENARIO === "callback" ? "+15125550163" : "+15125550117");
const PACE = Number(arg("pace") ?? 700);

if (!TWILIO_AUTH_TOKEN || !VAPI_WEBHOOK_SECRET) {
  console.error("Set TWILIO_AUTH_TOKEN and VAPI_WEBHOOK_SECRET (the same values the app uses).");
  process.exit(1);
}

const c = { dim: "\x1b[2m", bold: "\x1b[1m", teal: "\x1b[36m", green: "\x1b[32m", yellow: "\x1b[33m", red: "\x1b[31m", reset: "\x1b[0m" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (title) => console.log(`\n${c.bold}${c.teal}▶ ${title}${c.reset}`);
const say = (who, text) => console.log(`  ${who === "AI" ? c.green + "AI agent" : c.yellow + "Caller  "}${c.reset}  ${text}`);
const show = (label, value) => console.log(`  ${c.dim}${label}:${c.reset} ${typeof value === "string" ? value : JSON.stringify(value)}`);

let vapiCallId;
let eventSeq = 0;

async function vapi(message) {
  const response = await fetch(`${APP_URL}/api/voice/vapi/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-vapi-secret": VAPI_WEBHOOK_SECRET },
    body: JSON.stringify({ message: { ...message, call: { id: vapiCallId }, timestamp: Date.now(), seq: ++eventSeq } }),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`SageLine answered ${response.status}: ${JSON.stringify(json)}`);
  return json;
}

async function line(role, text) {
  say(role === "assistant" ? "AI" : "Caller", text);
  await vapi({ type: "transcript", role, transcriptType: "final", transcript: text });
  await sleep(PACE);
}

async function tool(name, args, { openAiShape = false } = {}) {
  const id = `tool-${eventSeq + 1}`;
  const toolCall = openAiShape
    ? { id, type: "function", function: { name, arguments: JSON.stringify(args) } }
    : { id, name, parameters: args };
  console.log(`  ${c.dim}AI calls tool${c.reset} ${c.bold}${name}${c.reset}${Object.keys(args).length ? " " + JSON.stringify(args) : ""}`);
  const result = await vapi({ type: "tool-calls", toolCallList: [toolCall] });
  const raw = result.results?.[0]?.result;
  let parsed;
  try { parsed = JSON.parse(raw); } catch { parsed = raw; }
  show("SageLine returned", summarize(parsed));
  await sleep(PACE);
  return parsed;
}

/** Keeps long availability results readable; everything else is shown as-is. */
function summarize(result) {
  if (!result || !Array.isArray(result.slots)) return result;
  const rest = { ...result };
  delete rest.availableSlots;
  delete rest.slots;
  const { slots } = result;
  const times = slots.map((slot) => slot.label.replace(/^.* at /, "").replace(/ [A-Z]{3,4}$/, ""));
  return {
    ...rest,
    openSlots: times.length <= 20 ? times : [...times.slice(0, 20), `…${times.length - 20} more`],
  };
}

function nextOpenDay(today) {
  // Rivera Plumbing opens Mon-Sat; skip Sundays.
  const d = new Date(`${today}T12:00:00Z`);
  do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
console.log(`${c.bold}SageLine call simulation${c.reset} ${c.dim}(real SageLine webhooks; Twilio, Vapi and Google simulated)${c.reset}`);
show("App", APP_URL);
show("Caller", `${CALLER} → business number ${BUSINESS_NUMBER}`);

step("1. Twilio: a call comes in");
const callSid = `CA${Date.now().toString(16)}${"0".repeat(20)}`.slice(0, 34);
const twilioParams = { CallSid: callSid, From: CALLER, To: BUSINESS_NUMBER, CallStatus: "ringing", Direction: "inbound" };
const twilioUrl = `${APP_URL}/api/voice/twilio/inbound`;
const signature = twilio.getExpectedTwilioSignature(TWILIO_AUTH_TOKEN, twilioUrl, twilioParams);
const inbound = await fetch(twilioUrl, {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": signature },
  body: new URLSearchParams(twilioParams),
});
const twiml = await inbound.text();
show("Signature", "valid X-Twilio-Signature sent");
show(`SageLine answered ${inbound.status} with TwiML`, twiml.replace(/\s+/g, " ").slice(0, 160));
if (!inbound.ok || !twiml.includes("Demo:")) {
  console.error(`${c.red}The app did not hand the call to Vapi. Is the demo setup done and the mock running?${c.reset}`);
  process.exit(1);
}
vapiCallId = (await (await fetch(`${MOCK_URL}/calls/latest`)).json()).id;
show("Vapi call id", vapiCallId);
await sleep(PACE);

step("2. Vapi: the AI agent picks up");
await vapi({ type: "status-update", status: "in-progress" });
await line("assistant", "Thanks for calling Rivera Plumbing. I'm an AI assistant, and this call may be recorded. How can I help you today?");
if (SCENARIO === "callback") {
  await line("user", "Hi, this is Daniel Price. I need a quote for replacing a 50-gallon water heater. Can Carlos call me back before 5?");
  step("3. The agent looks up the caller, then asks the owner to call back");
  await tool("get_customer", {});
  await tool("create_customer", { name: "Daniel Price", phone: CALLER });
  await tool("request_callback", { reason: "Quote for replacing a 50-gallon water heater; call back before 5 PM" });
  await line("assistant", "Thanks, Daniel. I've passed that to Carlos, and he'll call you back before 5 PM today with a quote.");
  await line("user", "Great, thank you.");
  step("4. Vapi: the call ends");
  await vapi({ type: "status-update", status: "ended" });
  await vapi({
    type: "end-of-call-report",
    endedReason: "customer-ended-call",
    durationSeconds: 58,
    summary: "Daniel Price wants a quote for a 50-gallon water heater replacement and asked for a call back before 5 PM.",
  });
  console.log(`\n${c.bold}Done.${c.reset} The call is on the owner's Needs you list at ${APP_URL}/dashboard.`);
  process.exit(0);
}

await line("user", "Hi, my kitchen sink is backing up and the disposal won't drain. Can someone come out tomorrow?");

step("3. The agent looks up the caller (by their own number, never one it is told)");
const customer = await tool("get_customer", {});
await line("assistant", customer?.found ? `Welcome back, ${customer.name}.` : "I'm sorry to hear that. I can get a plumber out to you. Let me check the schedule.");

step("4. The agent learns today's date, then checks tomorrow in the business's time zone");
const today = await tool("check_availability", {}, { openAiShape: true });
const date = nextOpenDay(today.today);
const availability = await tool("check_availability", { date }, { openAiShape: true });
const slots = availability.slots ?? [];
if (slots.length < 2) {
  console.error(`${c.red}Expected open slots on ${date}; got ${slots.length}.${c.reset}`);
  process.exit(1);
}
await line("assistant", `I have ${slots[0].label} or ${slots[1].label}. Which works better?`);
await line("user", "Could you do seven in the morning instead? Before work?");

step("5. A time outside business hours is refused by SageLine, not by the AI's judgement");
const sevenAm = new Date(new Date(slots[0].startsAt).getTime() - 60 * 60_000).toISOString();
await tool("book_appointment", { customerName: "Maria Lopez", customerPhone: CALLER, scheduledAt: sevenAm });
await line("assistant", `Sorry, we open at 8. The earliest I can do is ${slots[0].label}. Shall I book that?`);
await line("user", "Yes please. It's Maria Lopez.");

step("6. The booking goes into Google Calendar and SageLine");
const booking = await tool("book_appointment", { customerName: "Maria Lopez", customerPhone: CALLER, scheduledAt: slots[0].startsAt });
await line("assistant", `Thanks, Maria. You're booked for ${booking.label}. Is there anything else?`);
await line("user", "No, that's everything. Thank you!");

step("7. Vapi: the call ends");
await vapi({ type: "status-update", status: "ended" });
await vapi({
  type: "end-of-call-report",
  endedReason: "customer-ended-call",
  durationSeconds: 96,
  summary: `Caller reported a blocked kitchen sink; booked a visit for ${booking.label}.`,
});
show("Outcome", booking.booked ? "appointment booked" : "not booked");
const calendar = await (await fetch(`${MOCK_URL}/events`)).json();
show("Events in the (demo) Google Calendar", calendar.events.map((e) => `${e.id} ${e.start}`));

console.log(`\n${c.bold}Done.${c.reset} Open ${APP_URL}/calls to see the call, its transcript and outcome.`);
