const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('file://' + require('path').resolve(process.argv[2]) + '/guide.html', { waitUntil: 'networkidle' });
  await p.pdf({ path: process.argv[3], format: 'Letter', printBackground: true, preferCSSPageSize: true,
    displayHeaderFooter: true, headerTemplate: '<div></div>',
    footerTemplate: '<div style="font-family:Inter,sans-serif;font-size:8px;color:#8a9592;width:100%;padding:0 0.75in;display:flex;justify-content:space-between"><span>The SageLine Guide</span><span class="pageNumber"></span></div>' });
  await b.close();
})();
