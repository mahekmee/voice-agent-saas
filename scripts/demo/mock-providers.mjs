#!/usr/bin/env node
/**
 * Local stand-ins for the Vapi and Google Calendar APIs, for the demo only.
 *
 * SageLine talks to these instead of the real services when the app is
 * started with:
 *   VAPI_API_BASE_URL=http://localhost:4010/vapi
 *   GOOGLE_OAUTH_BASE_URL=http://localhost:4010/google-oauth
 *   GOOGLE_CALENDAR_API_BASE_URL=http://localhost:4010/google-calendar
 *
 * Everything on SageLine's side (webhook verification, tenant routing, the
 * tool executor, booking rules, transcripts, the dashboard) is the real
 * code. Only these third-party responses are simulated. No audio, no real
 * phone call and no real calendar are involved.
 *
 * Usage: node scripts/demo/mock-providers.mjs [port]   (default 4010)
 */
import { createServer } from "node:http";

const port = Number(process.argv[2] || process.env.DEMO_MOCK_PORT || 4010);
let callCounter = 0;
const events = [];
const calls = [];

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => resolve(data));
  });
}

function log(line) {
  console.log(`[mock ${new Date().toISOString().slice(11, 19)}] ${line}`);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  const raw = await readBody(req);
  let body = {};
  try {
    body = raw && req.headers["content-type"]?.includes("json") ? JSON.parse(raw) : {};
  } catch {
    body = {};
  }
  const path = url.pathname;

  // ---- Vapi -------------------------------------------------------------
  if (req.method === "POST" && path === "/vapi/call") {
    callCounter += 1;
    const id = `demo-vapi-call-${Date.now()}-${callCounter}`;
    calls.push(id);
    log(`Vapi: bypass call created ${id} (assistant ${body.assistantId}, caller ${body.customer?.number})`);
    return send(res, 201, {
      id,
      phoneCallProviderDetails: {
        twiml:
          '<?xml version="1.0" encoding="UTF-8"?><Response><Say>Demo: this is where Vapi\'s TwiML would connect the caller to the AI agent.</Say></Response>',
      },
    });
  }
  if ((req.method === "POST" && path === "/vapi/assistant") || (req.method === "PATCH" && path.startsWith("/vapi/assistant/"))) {
    const id = path.split("/")[3] || "demo-assistant-1";
    log(`Vapi: assistant ${req.method === "POST" ? "created" : "updated"} (${id})`);
    return send(res, 200, { id });
  }

  // ---- Google -------------------------------------------------------------
  if (req.method === "POST" && path === "/google-oauth/token") {
    return send(res, 200, { access_token: "demo-access-token", expires_in: 3600 });
  }
  if (req.method === "POST" && path === "/google-calendar/freeBusy") {
    const calendarId = body.items?.[0]?.id || "primary";
    // SageLine asks for one business-local day (timeMin = local midnight).
    // Pretend the owner already has a job from 1 PM to 2 PM local, so the
    // demo shows those slots being skipped, plus anything booked so far.
    const min = new Date(body.timeMin);
    const busyStart = new Date(min.getTime() + 13 * 3600_000);
    const busy = [...events.map((e) => ({ start: e.start, end: e.end })), {
      start: busyStart.toISOString(),
      end: new Date(busyStart.getTime() + 60 * 60_000).toISOString(),
    }];
    log(`Google: availability checked ${body.timeMin} → ${body.timeMax} (${busy.length} busy block(s))`);
    return send(res, 200, { calendars: { [calendarId]: { busy } } });
  }
  const eventMatch = path.match(/^\/google-calendar\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/);
  if (eventMatch && req.method === "POST") {
    const id = `demo-event-${events.length + 1}`;
    events.push({ id, start: body.start?.dateTime, end: body.end?.dateTime, description: body.description });
    log(`Google: calendar event ${id} created ${body.start?.dateTime} → ${body.end?.dateTime}`);
    return send(res, 200, { id });
  }
  if (eventMatch && req.method === "DELETE") {
    return send(res, 204, {});
  }

  // ---- Inspection for the demo ---------------------------------------------
  if (req.method === "GET" && path === "/calls/latest") {
    return send(res, calls.length ? 200 : 404, { id: calls.at(-1) ?? null });
  }
  if (req.method === "GET" && path === "/events") {
    return send(res, 200, { events });
  }

  log(`unhandled ${req.method} ${path}`);
  return send(res, 404, { error: "Not handled by the demo mock" });
});

server.listen(port, () => {
  log(`Demo Vapi + Google stand-ins listening on http://localhost:${port}`);
});
