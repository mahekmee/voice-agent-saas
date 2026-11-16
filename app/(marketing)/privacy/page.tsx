import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal-page";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `How ${BRAND.name} collects, uses, and protects information.`,
};

// NOTE FOR THE OPERATOR: this is a plain-language starting point that
// reflects how the product actually handles data. Have it reviewed by a
// lawyer for your jurisdiction and customers before relying on it.
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="November 16, 2026">
      <p>
        {BRAND.name} provides AI phone agents that answer calls for businesses.
        This policy explains what information we handle, why, and the choices
        you have. It covers our website, our dashboard, and the calls our
        agents answer on behalf of our business customers.
      </p>

      <h2>Two kinds of people, two roles</h2>
      <p>
        <strong>Business customers</strong> sign up to use {BRAND.name}. For
        their account information we decide how it is used.{" "}
        <strong>Callers</strong> are people who phone a business that uses{" "}
        {BRAND.name}. For caller information, the business decides how it is
        used and we process it on the business&apos;s behalf, as its service
        provider.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Account information:</strong> name, work email, business
          name, and a hashed password.
        </li>
        <li>
          <strong>Demo requests:</strong> what you submit on our website, such
          as your name, email, company, phone number, and message.
        </li>
        <li>
          <strong>Call information:</strong> the caller&apos;s phone number,
          call times and duration, the call audio as it is processed in real
          time, the written transcript, and the outcome of the call.
        </li>
        <li>
          <strong>Information shared during a call:</strong> for example a
          caller&apos;s name, email, appointment request, or job details,
          when the agent records them for the business.
        </li>
        <li>
          <strong>Connected tools:</strong> when a business connects Google
          Calendar or HubSpot, we access the calendar availability, events,
          contacts, and deals needed to book appointments and record calls.
        </li>
        <li>
          <strong>Technical data:</strong> IP addresses and basic logs, used
          for security and rate limiting.
        </li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To answer calls, book appointments, send confirmations, and transfer calls for the business.</li>
        <li>To show businesses their call history, transcripts, and analytics.</li>
        <li>To operate, secure, and support the service, and to respond to demo requests.</li>
      </ul>
      <p>
        We do not sell personal information, and we do not use call recordings
        or transcripts to train our own AI models.
      </p>

      <h2>Calls are answered by AI and may be recorded</h2>
      <p>
        Our agents tell callers at the start of each call that they are
        speaking with an AI assistant and that the call may be recorded.
        Businesses using {BRAND.name} are responsible for any additional notice
        or consent their local laws require.
      </p>

      <h2>Service providers we rely on</h2>
      <p>
        We share information with providers only as needed to run the
        service: telephony (Twilio), the voice agent platform (Vapi) and the
        speech-recognition, language-model and voice providers it uses (for
        example OpenAI and Deepgram), hosting and database providers,
        transactional email, and, when a business connects them, Google
        Calendar and HubSpot.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep account data while the account is active. Call records and
        transcripts are kept for the business until it deletes them or closes
        its account, after which we delete them within a reasonable period
        unless we must keep them by law.
      </p>

      <h2>Your choices and rights</h2>
      <p>
        You can ask us to access, correct, or delete your information. If you
        called a business that uses {BRAND.name}, please contact that business
        first; we will help it respond. Depending on where you live you may
        have further rights, such as under the GDPR or US state privacy laws.
      </p>

      <h2>Security</h2>
      <p>
        We encrypt data in transit, store connected-tool credentials
        encrypted, hash passwords and API keys, and keep each business&apos;s
        data separate from every other business.
      </p>

      <h2>Contact</h2>
      <p>
        Questions or requests:{" "}
        <a href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a>.
      </p>
    </LegalPage>
  );
}
