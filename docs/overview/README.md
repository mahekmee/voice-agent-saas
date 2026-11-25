# SageLine product overview (shareable)

`SageLine-Overview.pdf` is the branded, customer-facing overview to send to
business owners, partners and anyone who asks what SageLine is. It covers
what SageLine is, how a call works, the owner's dashboard, each capability
with an honest status label, the built-in safeguards, the pilot offer,
a technical section (architecture, stack, how the agent answers from a
business's documents) and an FAQ. If the stack changes (for example the
language model in `server/integrations/vapi/assistant.ts`), update
section 07 too.

It is separate from `docs/guide/SageLine-Guide.pdf`, which is the internal
guide (how it was built, operations, outreach).

## Keep it honest

Every status in the document must match reality on the day you send it.
When something changes (first live calls, Google Calendar connected live,
SMS registration approved), update `overview.html`, in particular:

- the capability tags in section 04 (`t-ok`, `t-sim`, `t-next`, `t-no`);
- "Is it live today?" in the FAQ;
- the "Status as of" line at the end.

Screenshots in `img/` use the local demo data (`docs/demo/README.md`).

## Rebuild the PDF

Needs Playwright's Chromium and `pdfunite` (poppler-utils):

```bash
node docs/overview/render.cjs docs/overview docs/overview/SageLine-Overview.pdf
```
