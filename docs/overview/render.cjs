// Renders docs/overview/overview.html to a PDF: a full-bleed cover page
// plus the body pages with a footer, joined with pdfunite (poppler-utils).
// Usage: node docs/overview/render.cjs docs/overview docs/overview/SageLine-Overview.pdf
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

(async () => {
  const dir = path.resolve(process.argv[2]);
  const out = path.resolve(process.argv[3]);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sageline-overview-'));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const url = 'file://' + path.join(dir, 'overview.html');

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: '@page { margin: 0 } section { display: none }' });
  await page.pdf({ path: path.join(tmp, 'cover.pdf'), format: 'Letter', printBackground: true, pageRanges: '1' });

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: '.cover { display: none } section:first-of-type { break-before: auto }' });
  await page.pdf({
    path: path.join(tmp, 'body.pdf'), format: 'Letter', printBackground: true, preferCSSPageSize: true,
    displayHeaderFooter: true, headerTemplate: '<div></div>',
    footerTemplate: '<div style="font-family:Inter,sans-serif;font-size:8px;color:#8a9592;width:100%;padding:0 0.75in;display:flex;justify-content:space-between"><span>SageLine · Product overview · sageline.vercel.app</span><span class="pageNumber"></span></div>',
  });
  await browser.close();

  execFileSync('pdfunite', [path.join(tmp, 'cover.pdf'), path.join(tmp, 'body.pdf'), out]);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('Wrote', out);
})();
