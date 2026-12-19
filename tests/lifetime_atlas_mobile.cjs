const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');
const {pathToFileURL} = require('node:url');

(async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(engine === chromium ? {
      executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    } : {executablePath:process.env.WEBKIT_PATH});
    try {
      const page = await browser.newPage({isMobile:true, hasTouch:true});
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      for (const width of [320,375,390,430,844,1280]) {
        await page.setViewportSize({width, height:width===844?390:844});
        await page.goto(pathToFileURL('lifetime_jyotish_atlas.html').href);
        const check = async label => {
          const overflow = await page.evaluate(() => [...document.querySelectorAll('body,main,nav,section,div,button,details,summary,td,h3,strong,small')].filter(e =>
            e.clientWidth && e.scrollWidth > e.clientWidth+1 && !e.matches('.planet-segment')
          ).map(e=>[e.id||e.className||e.tagName,e.scrollWidth-e.clientWidth]).slice(0,6));
          if(overflow.length) errors.push([width,label,overflow]);
        };
        await check('heatmap');
        await page.selectOption('#heat-range','1982,2081');
        await page.click('#later');
        await check('later');
        await page.click('#earlier');
        assert.equal(await page.locator('.heat-year').first().textContent(),'1982');
        await page.fill('#heat-year','2081');
        await page.click('#heat-jump');
        await page.locator('[data-year="2081"][data-domain="9"]').tap();
        assert.match(await page.innerText('#heat-detail'),/Reinvention.*2081/);
        await check('last year');
        for (const tab of ['trends','alignment','audit']) {
          await page.click('[data-tab="'+tab+'"]');
          if(tab==='trends') await page.selectOption('#domain-select','all');
          await page.evaluate(()=>document.querySelectorAll('.app-page:not([hidden]) details').forEach(d=>d.open=true));
          await check(tab);
          if(tab==='alignment') {
            await page.click('[data-peak-mode="multi"]');
            await check('multi');
            await page.locator('.peak-link').first().click();
            assert(await page.locator('#focus-window').isVisible());
            await check('linked trends');
          }
        }
      }
      console.log(engine.name(),JSON.stringify(errors));
      if(errors.length) process.exitCode=1;
    } finally { await browser.close(); }
  }
})();
