# The SageLine Guide

`SageLine-Guide.pdf` is the platform guide for business owners, partners and
operators: what SageLine is, how calls flow, a dashboard tour, plans, safety,
FAQ, architecture, setup, roadmap and contact.

The PDF is generated from `guide.html` (screenshots in `img/`, taken from a demo
workspace with sample data). To change it, edit `guide.html`, then from the
repository root run:

```bash
node docs/guide/render.cjs docs/guide docs/guide/SageLine-Guide.pdf
```

The script uses the pre-installed Playwright/Chromium. If a section moves to a
different page, update the page numbers on the contents page.
