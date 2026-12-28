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
        const fits = async () => assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),engine.name()+' '+width+' '+await page.url());
        const checkExpanded = async name=>{
          await page.evaluate(name=>document.querySelectorAll('#page-'+name+' details').forEach(d=>d.open=true),name);
          await fits();
          if(width>1100)return;
          const issues=await page.locator('#page-'+name+' *').evaluateAll(nodes=>nodes.filter(e=>
            e.clientWidth && e.scrollWidth>e.clientWidth+1 && !e.matches('option,textarea') &&
            !e.closest('thead') && getComputedStyle(e).clipPath==='none'
          ).map(e=>e.id||e.className||e.tagName).slice(0,10));
          assert.deepEqual(issues,[],engine.name()+' '+name+' overflow at '+width+' '+issues);
        };
        const openSection=async name=>{
          if(name!=='feedback')await page.click('[data-tab="appendix"]');
          await page.click('[data-tab="'+name+'"]');
        };
        assert(await page.isVisible('#page-guide'));
        assert(await page.isHidden('#page-dimensions'));
        assert(await page.isHidden('.v10mode'));
        await checkExpanded('guide');
        await page.locator('#guide-date').fill('2028-02-29');
        await page.click('#guide-next');
        assert.equal(await page.inputValue('#guide-date'),'2028-03-01');
        await page.click('#guide-prev');
        await page.selectOption('#guide-area','1');
        await page.click('#guide-plan');
        await page.click('[data-view="year"]');
        assert.equal(await page.inputValue('#guide-year'),'2028');
        await checkExpanded('guide');
        await page.selectOption('#guide-year','2026');
        await page.click('[data-month-index="11"]');
        assert.equal(await page.inputValue('#guide-month'),'2026-12');
        assert.match(await page.innerText('#guide-body'),/Career & influence · 77/);
        await checkExpanded('guide');
        await page.locator('#guide-body [data-day]').first().click();
        assert.equal(await page.inputValue('#guide-date'),'2026-12-01');
        assert.equal(await page.inputValue('#guide-area'),'1');
        await page.click('[data-detail="pair"]');
        assert.match(await page.innerText('#v13-pair-detail h3'),/Mercury–Venus/);
        await page.click('#guide-back');
        assert.equal(await page.inputValue('#guide-date'),'2026-12-01');
        assert.equal(await page.inputValue('#guide-area'),'1');
        await page.click('[data-detail="chart"]');
        assert.equal(await page.inputValue('#v13-start'),'2026-01');
        assert.equal(await page.inputValue('#v13-end'),'2026-12');
        assert.equal(await page.inputValue('#v13-inspect'),'11');
        await page.click('#guide-back');
        await page.click('[data-detail="method"]');
        assert(await page.isVisible('#v13-method'));
        await page.selectOption('#v13-gran','auto');
        await page.selectOption('#v13-range','life');
        await page.click('#guide-back');
        await page.click('[data-plan="2027-01-01"]');
        assert.equal(await page.inputValue('#guide-month'),'2027-01');
        await page.click('[data-tab="appendix"]');
        await checkExpanded('appendix');
        await openSection('dimensions');
        assert(await page.isVisible('#page-dimensions'));
        assert.equal(await page.locator('#v13-pair-grid button').count(),81);
        assert.equal(await page.locator('#v13-kpis .v13kpi').count(),5);
        assert.equal(await page.locator('#v13-heat .strip span').count(),500);
        await checkExpanded('dimensions');
        for(const model of ['rubric','dignity','v12','reference']){
          await page.selectOption('#v13-model',model);
          assert.equal(await page.locator('#v13-pair-detail tbody tr').count(),10);
        }
        const bands=page.locator('#v13-chart rect');
        assert.equal(await page.locator('#v13-band option').count(),await bands.count()+1);
        await page.selectOption('#v13-band','0');
        assert(await page.isVisible('#v13-restore'));
        await page.click('#v13-restore');
        assert.equal(await page.inputValue('#v13-range'),'life');
        assert.equal(await page.locator('#v13-heat .strip span').count(),500);
        if(width===320){
          const checked=await page.evaluate(async()=>{
            const panel=document.querySelector('#v13-pair-panel');
            const combos=[...panel.querySelectorAll('button[data-m]')].map(b=>[b.dataset.m,b.dataset.a]);
            for(const [md,ad] of combos){
              const select=panel.querySelector('#v13-md');
              if(select.value!==md){select.value=md;select.dispatchEvent(new Event('change'))}
              const buttons=[...panel.querySelectorAll('button[data-m]')].filter(b=>b.offsetWidth);
              if(buttons.length!==9)throw Error('Expected nine visible Antardashas for '+md);
              buttons.find(b=>b.dataset.a===ad).click();
              await Promise.resolve();
              const pair=md+' / '+ad;
              if(panel.querySelectorAll('.v13domain tbody tr').length!==10)throw Error(pair);
              for(const el of panel.querySelectorAll('*')){
                if(!el.clientWidth||el.closest('thead')||el.matches('option'))continue;
                if(el.scrollWidth>el.clientWidth+1||el.getBoundingClientRect().right>innerWidth+1)
                  throw Error(pair+' overflow in '+(el.id||el.className||el.tagName));
              }
            }
            return combos.length;
          });
          assert.equal(checked,81);
        }
        await page.selectOption('#v13-inspect',{label:'2027'});
        await page.locator('#v13-heat button.map-current').nth(1).click();
        assert.equal(await page.inputValue('#v13-start'),'2027-01');
        assert.equal(await page.inputValue('#v13-end'),'2027-12');
        assert.equal(await page.inputValue('#v13-trend'),'1');
        assert.equal(await page.locator('#v13-heat .strip span').count(),60);
        await page.selectOption('#v13-md','Venus');
        await page.locator('#v13-pair-grid [data-m="Venus"][data-a="Sun"]').click();
        assert.equal(await page.inputValue('#v13-ad'),'Sun');
        await page.click('#v13-link');
        await checkExpanded('dimensions');
        await openSection('overview');
        assert(await page.isVisible('#page-overview'));
        await page.selectOption('#v8-range','1982:2027');
        await page.selectOption('#year-inspect','2004');
        assert.equal(await page.locator('#year-overview .strip span').count(),450);
        assert.equal(await page.locator('#year-overview button[data-y="2004"]').count(),10);
        await fits();
        await checkExpanded('overview');
        if(width<=1100){
          await page.selectOption('#map-row','6');
          assert.equal(await page.locator('#v8map tr.chosen button').count(),45);
        }
        await page.locator('#year-overview .year-score button').first().click();
        assert(await page.isVisible('#page-timeline'));
        await fits();
        await page.evaluate(()=>document.querySelectorAll('#page-timeline details').forEach(d=>d.open=true));
        const checkTrends = async () => {
          await fits();
          const overflow=await page.locator('#page-timeline, #page-timeline *').evaluateAll(nodes=>nodes
            .filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+1 && !e.matches('option') && getComputedStyle(e).clipPath==='none')
            .map(e=>e.id||e.className||e.tagName).slice(0,10));
          assert.deepEqual(overflow,[],engine.name()+' Trends overflow at '+width+' '+overflow.join(','));
          assert(await page.locator('#v9plot svg').isVisible());
          assert.equal(await page.locator('#v8timeline th.current').count(),1);
        };
        await checkTrends();
        await page.selectOption('#v9-trend-range','1982:2082');
        assert.equal(await page.locator('#v9plot [data-bin]').count(),100);
        await checkTrends();
        await page.locator('#v9plot [data-bin="44"]').tap();
        assert.equal(await page.inputValue('#v8-month'),'2026-07');
        await page.tap('#v9-next');
        assert.equal(await page.inputValue('#v8-month'),'2026-08');
        await page.tap('#sample-prev');
        assert.equal(await page.inputValue('#v8-month'),'2026-07');
        await page.selectOption('#v9-trend-range','2026:2030');
        await page.selectOption('#v9-granularity','month');
        assert.equal(await page.locator('#v9plot [data-bin]').count(),48);
        await checkTrends();
        await page.selectOption('#v8-detail-domain','joint');
        await checkTrends();
        for(const name of ['periods','feedback','performance','evidence']){
          await openSection(name);
          assert(await page.isVisible('#page-'+name));
          if(name==='feedback'){
            assert.match(await page.innerText('#v12-sync'),/Offline/);
            await page.click('#v12-reveal');
            assert.equal(await page.getAttribute('#v12-reveal','aria-pressed'),'true');
          }
          await checkExpanded(name);
          if(name==='evidence')await page.selectOption('#v11-domain','5');
          if(width<=1100 && ['performance','evidence'].includes(name)){
            const root=name==='performance'?'#v12-performance':'#v11-audit';
            const picker=page.locator(root+' .table-measure select').first();
            const table=page.locator(root+' .phone-data').first();
            await picker.selectOption('2');
            assert.equal(await table.locator('tbody tr:first-child td:visible').count(),2);
            await picker.selectOption('0');
            assert(await table.locator('tbody tr:first-child td:visible').count()>2);
            if(name==='evidence')await page.selectOption('#page-'+name+' .section-jump select','1');
            await checkExpanded(name);
          }
        }
        const research = async name=>{
          await openSection('evidence');
          await page.locator('.v9researchlinks button').filter({hasText:name}).first().click();
        };
        await research('Jyotish-only heatmap');
        await check('heatmap');
        assert.equal(await page.inputValue('#heat-model'),'12');
        assert.equal(await page.locator('#year-drag').count(),0);
        for(const model of ['12','14','16','0','18','20']){
          await page.selectOption('#heat-model',model);
          const scores=await page.locator('.readout').allTextContents();
          const expected=await page.evaluate(key=>annualModels[key].find(r=>r.year===2027).rank.map(n=>String(Math.round(n))),model);
          assert.deepEqual(scores,expected);
        }
        for(const option of await page.locator('#heat-range option').allTextContents()){
          await page.selectOption('#heat-range',{label:option});
          const [first,last]=(await page.inputValue('#heat-range')).split(',').map(Number);
          assert.equal(await page.locator('#heat-grid .strip span').count(),10*(last-first+1));
          await check(option);
        }
        await page.selectOption('#heat-range','1982,2081');
        const strip=page.locator('#heat-grid .strip').last();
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
        assert.equal(await page.inputValue('#engine'),'20');
        assert.equal(await page.inputValue('#domain-select'),'9');
        assert.equal(await page.inputValue('#start'),'1982');
        assert.equal(await page.inputValue('#end'),'2082');
        for (const tab of ['trends','alignment','audit']) {
          if(tab!=='trends') await research(tab==='alignment'?'Jyotish-only periods':'Reassessment');
          assert(await page.isVisible('#page-'+tab));
          if(tab==='trends') await page.selectOption('#domain-select','all');
          await page.evaluate(()=>document.querySelectorAll('.app-page:not([hidden]) details').forEach(d=>d.open=true));
          await check(tab);
          if(tab==='audit'){
            await page.selectOption('#v7-domain','0');
            await page.selectOption('#v7-md','3');
            assert(await page.locator('#v7-ad-cards article').count()>0);
            assert.equal(await page.locator('#v7-profile tbody tr').count(),90);
            await page.locator('#v7-md-cards button').first().click();
            assert.equal(await page.inputValue('#engine'),'12');
            await page.click('#back-peaks');
            assert(await page.isVisible('#page-audit'));
          }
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
