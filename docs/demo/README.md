# Run a SageLine call on your own machine

Watch it first: [media/SageLine-Call-Demo.mp4](media/SageLine-Call-Demo.mp4)
(72 seconds). Screenshots are in [media/](media/).

This demo plays one complete inbound call through SageLine's **real** code
on your laptop, with **no Twilio, Vapi or Google account**:

- a Twilio "call comes in" webhook with a valid signature;
- the Vapi call events, transcript lines and tool calls;
- Google Calendar availability and booking.

Twilio, Vapi and Google are replaced by small local stand-ins
(`scripts/demo/mock-providers.mjs`), and the conversation is scripted, so no
audio or language model runs.

Everything SageLine itself does is the production code path:

- webhook signature and secret checks;
- routing the call to the business by the dialled number;
- the minute limit;
- the tool executor and its schemas;
- business-hours and time-zone booking rules;
- transcript ordering;
- the dashboard.

## What you need

- Node.js 20.12 or newer
- PostgreSQL 14 or newer running locally. With Docker:

```bash
docker run -d --name sageline-db -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16
```

## Steps

1. Install dependencies:

```bash
npm ci
```

2. Create the demo settings, then add an encryption key on the `CALENDAR_TOKEN_ENCRYPTION_KEY=` line:

```bash
cp .env.demo.example .env.demo
```

```bash
openssl rand -base64 32
```

3. Create the database and its tables (with the Docker database above; with
   your own Postgres, run `createdb sageline_demo` instead of the first command):

```bash
docker exec sageline-db createdb -U postgres sageline_demo
```

```bash
npm run demo:migrate
```

4. Create the demo business (Rivera Plumbing, Austin time, Mon–Sat 8:00–18:00) and its login:

```bash
npm run demo:setup
```

5. In a second terminal, start the Vapi and Google stand-ins:

```bash
npm run demo:mock
```

6. In a third terminal, start the app:

```bash
npm run demo:app
```

7. Back in the first terminal, play the call:

```bash
npm run demo:call
```

8. Open http://localhost:3000/login and sign in with `demo@sageline.test` /
   `SageLineDemo2026!`. **Calls** shows the call with its transcript and
   "Appointment booked"; **Analytics** shows every tool the agent used.

To see the owner's "Needs you" list, play a second caller who wants a quote:

```bash
npm run demo:call -- --scenario=callback
```

Run `npm run demo:call` as often as you like. To start fresh, run
`npm run demo:setup` again and restart `npm run demo:mock` (the stand-in
calendar keeps earlier bookings, so a repeat call books the next free slot).

## What the call shows

| Step | What happens | What it proves |
| --- | --- | --- |
| 1 | Signed Twilio webhook arrives | Signature checked; call routed by the dialled number to the right business and agent |
| 2 | Vapi picks up | The AI and recording disclosure; status and transcript stored in order |
| 3 | `get_customer` | Looks up the caller by their own number only, never one the AI supplies |
| 4 | `check_availability` with no date, then for the next open day | The AI learns today's date and the business time zone from SageLine; a busy 1–2 PM calendar block is skipped |
| 5 | `book_appointment` at 7 AM | Refused: `outside_business_hours` (enforced by SageLine, not the AI) |
| 6 | `book_appointment` at 8 AM | Booked in the calendar and the database; outcome set to "appointment booked" |
| 7 | End-of-call report | Final status and summary stored; the dashboard updates |

## Live phone calls

A real call needs the deployed app plus Twilio and Vapi accounts. The
step-by-step setup is in the SageLine Launch Playbook ("Deploy the test copy,
step by step") and in section 13 of `docs/guide/SageLine-Guide.pdf`.
`VAPI_API_BASE_URL`, `GOOGLE_OAUTH_BASE_URL` and
`GOOGLE_CALENDAR_API_BASE_URL` exist only for this demo: never set them in a
real deployment.
