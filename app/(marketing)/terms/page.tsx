import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal-page";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: `The terms that apply to using ${BRAND.name}.`,
};

// NOTE FOR THE OPERATOR: a plain-language starting point that matches how
// the product works today. Have it reviewed by a lawyer before relying on
// it, and add your legal entity name and governing law.
export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="November 16, 2026">
      <p>
        These terms apply when a business (&quot;you&quot;) uses {BRAND.name}
        (&quot;we&quot;, &quot;us&quot;). By using the service you agree to
        them. If you accept them for a company, you confirm you can bind that
        company.
      </p>

      <h2>The service</h2>
      <p>
        {BRAND.name} provides AI phone agents that answer calls to your
        business number, hold a conversation, and can book appointments, send
        text confirmations, create records in tools you connect, and transfer
        calls to a person. During early access we set up and support each
        workspace with you.
      </p>

      <h2>AI makes mistakes</h2>
      <p>
        The agent is automated and can misunderstand callers or give
        incomplete answers. Review your call transcripts, keep a transfer
        number configured for anything urgent, and do not use the service for
        emergencies or for medical, legal, or financial advice to callers.
      </p>

      <h2>Your responsibilities</h2>
      <ul>
        <li>
          Comply with the laws that apply to your calls, including notice and
          consent rules for recording and AI-answered calls, and
          telemarketing and texting rules such as the TCPA if you contact
          people.
        </li>
        <li>Give the agent accurate information about your business, prices, and policies.</li>
        <li>Only connect accounts and phone numbers you are authorised to use.</li>
        <li>Keep your login and API keys secure, and tell us about any misuse.</li>
      </ul>

      <h2>Acceptable use</h2>
      <p>
        Do not use {BRAND.name} to deceive or harass people, to send spam, to
        place calls or texts to people who have not agreed to them, to
        impersonate others, or to break the law. We may suspend a workspace to
        stop misuse or to protect callers or the service.
      </p>

      <h2>Usage limits and fees</h2>
      <p>
        Each workspace has a monthly allowance of call minutes. When it is
        reached, new calls are forwarded to your transfer number instead of
        the AI agent until the next month or until the allowance is raised.
        Fees, if any, are as agreed with you in writing for your plan or
        pilot.
      </p>

      <h2>Your data</h2>
      <p>
        You own your business data and your callers&apos; data. You let us
        process it to provide the service, as described in our{" "}
        <a href="/privacy">Privacy Policy</a>. We rely on third-party
        providers for telephony, speech, and language models, and their
        availability affects ours.
      </p>

      <h2>Availability and changes</h2>
      <p>
        We work to keep the service available but do not guarantee it will be
        uninterrupted or error-free. We may change features; if a change
        materially reduces what you rely on, we will tell you in advance where
        we reasonably can.
      </p>

      <h2>Disclaimers and liability</h2>
      <p>
        To the extent the law allows, the service is provided &quot;as
        is&quot;, and our total liability for any claim is limited to the
        amount you paid us for the service in the three months before the
        claim. We are not liable for indirect or consequential losses, such
        as lost profits or missed bookings.
      </p>

      <h2>Ending the service</h2>
      <p>
        You can stop using {BRAND.name} at any time. We may end or suspend
        access for breach of these terms. When an account closes we delete
        its data as described in our Privacy Policy.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about these terms:{" "}
        <a href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a>.
      </p>
    </LegalPage>
  );
}
