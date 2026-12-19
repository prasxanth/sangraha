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
        for(const option of await page.locator('#heat-range option').allTextContents()){
          await page.selectOption('#heat-range',{label:option});
          const [first,last]=(await page.inputValue('#heat-range')).split(',').map(Number);
          assert.equal(await page.locator('.strip span').count(),10*(last-first+1));
          await check(option);
        }
        await page.selectOption('#heat-range','1982,2081');
        const strip=page.locator('.strip').last();
        await strip.tap({position:{x:2,y:12}});
        assert(Number(await page.inputValue('#heat-year'))<=1983);
        await strip.press('End');
        assert.equal(await page.inputValue('#heat-year'),'2081');
        await strip.press('ArrowLeft');
        assert.equal(await page.inputValue('#heat-year'),'2080');
        await page.selectOption('#heat-year','2081');
        await page.locator('.readout').last().tap();
        assert.match(await page.innerText('#heat-detail'),/Reinvention.*2081/);
        await check('last year');
        await page.click('#heat-trend');
        assert.equal(await page.inputValue('#domain-select'),'9');
        assert.equal(await page.inputValue('#start'),'1982');
        assert.equal(await page.inputValue('#end'),'2082');
        for (const tab of ['trends','alignment','audit']) {
          await page.click('[data-tab="'+tab+'"]');
          if(tab==='trends') await page.selectOption('#domain-select','all');
          await page.evaluate(()=>document.querySelectorAll('.app-page:not([hidden]) details').forEach(d=>d.open=true));
          await check(tab);
          if(tab==='alignment') {
            assert.equal(await page.locator('.period-strip').count(),10);
            await page.locator('.period-strip').last().click();
            assert(await page.locator('.peak-card:focus').count());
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
