const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
    args: ['--no-sandbox']
  });
  const page = await browser.newPage();
  await page.setViewportSize({ width: 1400, height: 900 });

  const filePath = path.resolve(__dirname, 'index.html');
  await page.goto('file:///' + filePath.replace(/\\/g, '/'));
  await page.waitForTimeout(2500);

  // Assembly mode, real view
  await page.click('#display-assembly-btn');
  await page.waitForTimeout(500);
  await page.click('#view-real-btn');
  await page.waitForTimeout(1500);
  const canvas = await page.$('#viewer-container canvas');
  await canvas.screenshot({ path: 'shot_real.png' });

  // Stitch view (must still work)
  await page.click('#view-stitch-btn');
  await page.waitForTimeout(800);
  await canvas.screenshot({ path: 'shot_stitch.png' });

  console.log('Done');
  await browser.close();
})();
