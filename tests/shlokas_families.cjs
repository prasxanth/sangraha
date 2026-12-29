const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const url=pathToFileURL(require('node:path').resolve('shlokas.html')).href;
(async()=>{
for(const engine of [chromium,webkit]){
 const browser=await engine.launch(engine===chromium?{args:['--disable-gpu'],executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}:{executablePath:process.env.WEBKIT_PATH});
 try{
 const p=await browser.newPage({hasTouch:true,viewport:{width:1280,height:1000}});
 const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 p.setDefaultTimeout(6000);
 await p.clock.install({time:new Date('2026-12-29T20:00:00Z')});
 await p.goto(url);
 const page=i=>p.click('header [data-page="'+i+'"]');
 const homeTotal=async n=>assert.equal(await p.innerText('#homeTotal'),n+' / 75 japa');
 // Verify both scripts, including line-by-line repeats, in every reading.
 const missing=await p.evaluate(()=>{
  const missing=[];
  function audit(root,id){
   const nodes=root.querySelectorAll('.sanskrit,.tamilVerse,.roman,.iast,details > i');
   for(const node of nodes){
    const copy=node.cloneNode(true);
    copy.querySelectorAll('.word-button').forEach(b=>b.remove());
    if(/\p{L}/u.test(copy.textContent))missing.push([id,copy.textContent.trim()]);
   }
   const buttons=root.querySelectorAll('.word-button');
   if(!buttons.length)missing.push([id,'no buttons']);
   for(const b of buttons){
    const entry=wordButtons.get(b);
    if(!entry||!entry.every(Boolean))missing.push([id,b.textContent]);
   }
  }
  hymn.forEach(([lines],k)=>lines.forEach(([sa,ia],i)=>{
   const count=hymnGloss[k][i].split('|').length;
   for(const text of [sa,ia])if(text.split(/\s+/).filter(t=>/\p{L}/u.test(t)).length!==count)missing.push(['Hymn alignment',k+1,i]);
  }));
  audit($('peace'),'peace');
  dailyJapa.forEach((j,i)=>{showJapa(i);audit($('reading'),'daily '+j.slot)});
  for(const id of families.flatMap(inFamily)){
   selected=id;practice();audit(document.querySelector('.readingBody'),id);
  }
  activeJapa=0;home();
  return missing;
 });
 assert.deepEqual(missing,[]);
 await homeTotal(0);
 if(process.env.SHLOKAS_SCREEN)await p.screenshot({path:'/tmp/sadhana-'+engine.name()+'.png'});
 await p.click('.counterLine [data-p="43"]');
 assert.equal(await p.locator('.verseLine').count(),4);
 assert.match(await p.innerText('.readingBody'),/ugraṃ vīraṃ mahāviṣṇuṃ/);
 await page(4);await p.click('#startJapa');
 assert.equal(await p.innerText('#title'),'Daily Japa');
 assert.deepEqual(await p.locator('header nav button').allTextContents(),['Daily Japa','Families','Timing','Reference','Lifetime']);
 assert.equal(await p.locator('#rounds .counterLine').count(),9);
 assert.equal(await p.locator('#closing #home35').count(),1);
 assert.match(await p.innerText('#closing'),/शान्तिः/);
 await p.click('#nextJapa');
 assert.equal(await p.inputValue('#readChoice'),'1');
 assert.match(await p.innerText('#reading'),/श्मशानवासिन्यै/);
 assert.equal(await p.locator('#reading .verseLine').count(),3);
 await p.click('#finish');await homeTotal(3);
 assert.equal(await p.innerText('#home30'),'3 / 3');
 await p.click('.counterLine [data-p="30"]');
 assert.match(await p.innerText('.readingBody .verse'),/अङ्गाल परमेश्वर्यै/);
 assert.equal(await p.innerText('#count'),'3 / 3');
 assert.equal(await p.evaluate(()=>counts[21]),0);
 await page(4);await p.click('#prevJapa');
 assert.match(await p.innerText('#reading'),/उग्रं वीरं महाविष्णुं/);
 assert.equal(await p.innerText('#roundCount'),'0 / 3');
 await p.click('#finish');await page(4);
 await p.check('[data-complete="all"]');
 await p.evaluate(()=>{
  const prior=Array(27).fill(0);
  prior[20]=prior[21]=3;
  for(const i of [22,5,6,23,24,25])prior[i]=11;
  localStorage.setItem('sadhana.v1.2026-12-28',JSON.stringify(prior));
  localStorage.setItem('sadhana.v1.2026-12-27','[1008]');
  localStorage.setItem('sadhana.v1.2025-11-03','[0,7]');
 });
 await page(5);
 const stats=()=>p.locator('.lifeStats b').allTextContents();
 assert.deepEqual(await stats(),['1,162','4','3','3','2']);
 assert.match(await p.innerText('#totals'),/✓ 1,008/);
 assert.equal(await p.locator('#periods details').count(),4);
 for(const scale of ['7','4']){
  await p.selectOption('#scale',scale);assert.equal(await p.locator('#periods details').count(),2);
 }
 for(const width of [320,390,768,1100]){
  await p.setViewportSize({width,height:844});
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Lifetime '+width);
  if(width===390&&process.env.SHLOKAS_SCREEN)await p.screenshot({path:'/tmp/lifetime-'+engine.name()+'.png'});
 }
 const download=p.waitForEvent('download');
 await p.click('#download');
 const backup=await require('node:fs/promises').readFile(await (await download).path());
 assert.equal(JSON.parse(backup).days['2026-12-29'][43],3);
 await p.evaluate(()=>localStorage.clear());
 await p.reload();await page(5);
 const upload=buffer=>p.setInputFiles('#backupFile',{name:'backup.json',mimeType:'application/json',buffer});
 await upload(Buffer.from('{"format":"sadhana-counts-v1","days":{"2026-02-30":[-1]}}'));
 await p.waitForSelector('#historyMessage:not(:empty)');
 assert.deepEqual(await stats(),['0','0','0','0','0']);
 await upload(backup);await p.click('#apply');await p.waitForSelector('.syncDialog',{state:'detached'});
 assert.deepEqual(await stats(),['1,162','4','3','3','2']);
 let visibility='public',server=null,sha=0,puts=0;
 await p.route('https://api.github.com/**',async route=>{
  const req=route.request();
  const respond=(json,status=200)=>route.fulfill({status,json,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'Authorization, Content-Type','access-control-allow-methods':'PUT, GET'}});
  if(req.method()==='OPTIONS')return respond({});
  assert.equal(req.headers().authorization,'Bearer test-only');
  if(req.url().endsWith('/sadhana-private'))return respond({private:visibility==='private',visibility,default_branch:'main',full_name:'prasxanth/sadhana-private'});
  assert(req.url().endsWith('/contents/counts.json'));
  if(req.method()==='PUT'){
   const data=req.postDataJSON();
   assert.equal(data.sha,sha?String(sha):undefined);
   assert.equal(visibility,'private');server=JSON.parse(Buffer.from(data.content,'base64'));
   puts++;sha++;return respond({commit:{sha:'test'},content:{sha:String(sha)}});
  }
  return server?respond({sha:String(sha),encoding:'base64',content:Buffer.from(JSON.stringify(server)).toString('base64')}):respond({},404);
 });
 const review=async()=>{await p.fill('#secret','test-only');await p.click('#review')};
 const finishSync=async()=>{await p.click('#apply');await p.waitForSelector('.syncDialog',{state:'detached'})};
 await p.click('#cloud');await review();
 await p.waitForFunction(()=>document.querySelector('#syncStatus').textContent.includes('requires the private'));
 assert.equal(puts,0);assert.equal(await p.inputValue('#secret'),'');
 visibility='private';await review();await finishSync();assert.equal(puts,1);
 assert.equal(await p.evaluate(()=>{
  const synced=localDays();
  return planCounts({},synced,synced,true).days[day][43];
 }),3);
 assert(!await p.evaluate(()=>JSON.stringify(localStorage).includes('test-only')));
 await page(4);await p.click('[data-slot="43"][data-delta="1"]');await page(5);
 server.days['2026-12-29'][5]=12;sha++;
 await p.click('#cloud');await review();await p.waitForSelector('#apply');sha++;
 await p.click('#apply');
 await p.waitForFunction(()=>document.querySelector('#syncStatus').textContent.includes('GitHub changed'));
 assert.equal(puts,1);
 await review();await finishSync();assert.equal(puts,2);
 assert.deepEqual(await p.evaluate(()=>[counts[43],counts[5]]),[4,12]);
 assert.equal(server.days['2026-12-29'][43],4);
 await page(4);await p.click('[data-slot="43"][data-delta="1"]');await page(5);
 server.days['2026-12-29'][43]=7;sha++;
 await p.click('#cloud');await review();await p.waitForSelector('#choice0');
 assert(await p.isVisible('#apply'));assert(await p.isDisabled('#apply'));
 await p.selectOption('#choice0','edit');await p.fill('#manual0','8');await finishSync();
 assert.equal(server.days['2026-12-29'][43],8);
 await p.click('#cloud');await review();await finishSync();assert.equal(puts,3);
 const storedKey=()=>p.evaluate(()=>localStorage.getItem(tokenStore));
 assert.equal(await storedKey(),null);
 const pass='sample-only passphrase';
 await p.click('#cloud');
 assert(!await p.isChecked('#remember'));
 await p.check('#remember');
 await p.setViewportSize({width:320,height:568});
 await p.fill('#secret','test-only');await p.fill('#unlock',pass);await p.fill('#repeatPassword','mismatch');
 await p.tap('#saveKey');assert.match(await p.innerText('#syncStatus'),/do not match/);
 assert.equal(await storedKey(),null);
 await p.fill('#repeatPassword',pass);
 const requests=[];const watch=req=>requests.push(req.method());
 p.on('request',watch);
 await p.tap('#saveKey');
 await p.waitForSelector('#syncStatus.saved');
 assert.match(await p.innerText('#syncStatus'),/encrypted and saved/);
 assert.equal(await p.innerText('#cancelSync'),'Done');
 assert.equal(await p.inputValue('#unlock'),'');
 await p.tap('#cancelSync');p.off('request',watch);assert.deepEqual(requests,[]);
 await p.setViewportSize({width:1100,height:844});
 assert.match(await p.innerText('#keyState'),/✓ Encrypted GitHub key saved/);
 const record=await storedKey();
 assert(record&&!record.includes(pass)&&!record.includes('test-only'));
 assert(!JSON.stringify(server).includes('sample-only'));
 await p.reload();await page(5);await p.click('#cloud');
 assert.match(await p.innerText('#keyState'),/✓ Encrypted GitHub key saved/);
 assert.equal(await p.locator('#secret').count(),0);
 await p.fill('#unlock','wrong sample');await p.click('#review');
 await p.waitForFunction(()=>document.querySelector('#syncStatus').textContent.includes('Cannot unlock'));
 assert.equal(await p.inputValue('#unlock'),'');
 assert.equal(await storedKey(),record);
 await p.fill('#unlock',pass);await p.click('#review');await finishSync();
 assert.equal(puts,3);
 await p.click('#cloud');p.once('dialog',d=>d.accept());await p.click('#forget');
 await p.waitForSelector('#secret');assert.equal(await storedKey(),null);
 assert.match(await p.innerText('#keyState'),/No GitHub key/);
 assert.equal(await p.evaluate(()=>counts[43]),8);
 await p.click('#cancelSync');
 assert.deepEqual(errors,[]);
 await p.evaluate(()=>localStorage.clear());await p.reload();await homeTotal(0);
 await p.tap('.counterLine [data-p="32"]');
 assert.match(await p.innerText('.readingBody .verse'),/ध्यानस्थाय/);
 await p.check('[data-complete="target"]');
 assert.equal(await p.innerText('#count'),'11 / 11');
 await page(4);await homeTotal(11);
 assert(await p.isChecked('[data-complete="32"]'));
 const plus='[data-slot="32"][data-delta="1"]';
 assert.equal(await p.locator(plus).evaluate(b=>getComputedStyle(b).touchAction),'manipulation');
 await p.tap(plus);await p.tap(plus);
 await p.tap('[data-slot="32"][data-delta="-1"]');
 await p.check('[data-complete="all"]');await homeTotal(75);
 assert.equal(await p.innerText('#home32'),'12 / 11');
 assert.equal(await p.innerText('#home35'),'0 / 1');
 await page(4);await p.selectOption('#readChoice','2');
 assert.equal(await p.locator('#reading .verseLine').count(),3);
 await p.tap('#once');await p.reload();await homeTotal(75);
 assert.deepEqual(await p.evaluate(()=>[counts[22],counts[32]]),[0,13]);
 p.once('dialog',d=>d.accept());await p.uncheck('[data-complete="all"]');
 await homeTotal(0);
 await p.evaluate(()=>{
  const old=Array(27).fill(0);old[3]=12;old[9]=17;old[5]=3;old[24]=7;old[25]=1;old[26]=2;
  localStorage.setItem('sadhana.v1.'+day,JSON.stringify(old));
  localStorage.setItem('sadhana.targets.v2','{"5":27}');
 });
 await p.reload();await homeTotal(6);
 for(const id of [43,5,26,35])await p.click('[data-slot="'+id+'"][data-delta="1"]');
 await homeTotal(9);
 assert.deepEqual(await p.locator('.familyCard b').allTextContents(),['4 / 22','4 / 36','1 / 17']);
 assert.equal(await p.locator('#dailyBar').evaluate(el=>el.value),9);
 for(const box of await p.locator('#rounds .counterLine input').all())await box.check();
 await page(4);await homeTotal(75);
 await p.click('.counterLine [data-p="5"]');
 assert.equal(await p.inputValue('#target'),'27');
 await p.click('#plus');await page(4);await homeTotal(75);
 await p.selectOption('#readChoice','8');
 const checkDhyana=async container=>{
  const lines=await p.locator(container+' .verseLine').evaluateAll(rows=>rows.map(row=>
   ['.sanskrit','.roman','.lineMeaning','p:last-child'].map(sel=>row.querySelector(sel).textContent.trim())));
  const [dev,roman]=await p.evaluate(()=>[roundFor(45).dev,roundFor(45).roman].map(text=>text.split('<br>')));
  assert.equal(lines.length,4);
  lines.forEach(([sa,ia,meaning,note],i)=>{
   assert.equal(sa,dev[i]);assert.equal(ia,roman[i]);
   assert.match(meaning,[/four arms/,/noose/,/lotus/,/I praise/][i]);
   assert(note.length>50);
  });
 };
 await checkDhyana('#reading');
 for(const [selector,word,meaning] of [['.sanskrit','पाशाङ्कुशौ','noose'],['.roman','īḍe','I praise']]){
  await p.locator('#reading .verseLine '+selector+' button').filter({hasText:word}).first().tap();
  assert((await p.innerText('#word-definition')).includes(meaning));
  await p.click('#word-dialog button');
 }

 assert.equal(await p.innerText('#roundCount'),'3 / 3');
 await p.click('#less');await homeTotal(74);
 assert.equal(await p.evaluate(()=>historyStats(localDays()).complete),0);
 await p.click('#rounds [data-p="45"]');
 await checkDhyana('.readingBody');
 assert.equal(await p.innerText('#count'),'2 / 3');
 await p.click('#plus');await page(4);await homeTotal(75);
 assert.equal(await p.innerText('#home45'),'3 / 3');
 await p.click('#closing [data-p="44"]');
 assert.match(await p.innerText('.readingBody .verse'),/तत्पुरुषाय/);
 assert.equal(await p.locator('.verseLine').count(),3);
 await p.click('#plus');
 assert.deepEqual(await p.evaluate(()=>[counts[44],counts[35],counts[34]]),[1,1,0]);
 await page(4);await homeTotal(75);
 await p.click('#closing [data-p="35"]');
 assert.doesNotMatch(await p.innerText('.readingBody'),/उन्मत्तमुच्छिष्टगणेशमीडे/);
 await p.click('#beginHymn');
 assert.equal(await p.locator('.couplet').count(),20);
 assert.equal(await p.locator('.englishLine').count(),40);
 await p.selectOption('#verseJump','20');
 await p.uncheck('[data-show="englishLine"]');assert.equal(await p.locator('.englishLine:visible').count(),0);
 await p.click('#minus');await p.click('#logHymn');assert.equal(await p.innerText('#count'),'1 / 1');
 await page(4);p.once('dialog',d=>d.accept());await p.click('#resetJapa');
 await p.reload();await homeTotal(0);
 assert.deepEqual(await p.evaluate(()=>[counts[24],counts[35],target(5)]),[7,1,27]);
 const names=await p.evaluate(()=>families.flatMap(inFamily));
 assert.equal(new Set(names).size,37);
 assert.equal(names.length,37);
 const expected=[
  ['Sun','அம் ஹீம்','Am Heem'],
  ['Moon','ஹீம் உறீம்','Heem Ureem'],
  ['Mars','ஸ்ரீம் றீங் நசி மசி','Sreem Reeng Nasi Masi'],
  ['Mercury','வங் யங் நசி மசி','Vang Yang Nasi Masi'],
  ['Jupiter','ஸ்ரீம் றீம் நசி மசி','Sreem Reem Nasi Masi'],
  ['Venus','இறீம் றீம் நசி மசி','Ireem Reem Nasi Masi'],
  ['Saturn','ஸ்ரீம் றூம் றூம்','Sreem Room Room'],
  ['Rahu','அரீம் ஸ்ரீம் நசி மசி','Areem Sreem Nasi Masi'],
  ['Ketu','அங் சிங் நசி மசி','Ang Sing Nasi Masi'],
  ['Gulika','ஓம் ஐயும் ஐயும்','Om Aiyum Aiyum']
 ];
 assert.deepEqual(await p.evaluate(()=>[counts[3],counts[9],counts[G.Sun[0]],counts[G.Mercury[0]]]),[12,17,0,0]);
 await p.locator('.familyCard').first().click();
 assert.equal(await p.locator('#pick optgroup').first().locator('option').count(),9);
 for(const [planet,ta,en] of expected){
  await p.locator('.list .item').filter({hasText:planet}).first().click();
  assert.equal(await p.innerText('.readingBody .tamilVerse'),ta);
  assert.equal(await p.innerText('.readingBody .roman'),en);
  assert.doesNotMatch(await p.innerText('.readingBody'),/earlier|for review|tentative|handwrit/i);
 }
 await p.evaluate(()=>{
  mode='manual';tab=1;
  for(const m of ORDER)for(const a of ORDER){
   manual=[m,a,'Mercury','Ketu'];timing();
   document.querySelectorAll('.tile button').forEach((button,i)=>{
    if(bySlot.get(+button.dataset.p)?.planet!==manual[i])throw Error('Planet mismatch '+manual);
   });
   if(document.querySelector('#view').textContent.includes('undefined'))throw Error('Missing text '+manual);
  }
  mode='date';
 });
 await page(4);
 for(const [index,planet] of [[6,3],[7,8]]){
  await p.selectOption('#readChoice',String(index));
  assert.equal(await p.innerText('#reading .tamilVerse'),expected[planet][1]);
  assert.equal(await p.innerText('#reading .roman'),expected[planet][2]);
  assert.equal(await p.innerText('#roundCount'),'0 / 11');
 }
 for(const width of [320,390,768,1100]){
  await p.setViewportSize({width,height:844});await page(4);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Home '+width);
  await p.selectOption('#readChoice','1');
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Angala reader '+width);
  const rows=p.locator('.counterLine');
  assert.equal(await rows.count(),10);
  assert.deepEqual(await rows.evaluateAll(lines=>lines.filter(line=>{
   const centers=[...line.children].map(el=>el.offsetTop+el.offsetHeight/2);
   const name=[...line.querySelectorAll('.entryName b')].find(el=>el.offsetWidth);
   return Math.max(...centers)-Math.min(...centers)>2||!name||name.scrollWidth>name.clientWidth;
  }).map(line=>line.innerText)),[],'Counter rows at '+width);
  if(width===390&&process.env.SHLOKAS_SCREEN)await p.locator('#closing').screenshot({path:'/tmp/japa-closing.png'});
  await page(0);
  for(const id of names){
   const result=await p.evaluate(async id=>{
    selected=id;practice();await document.fonts.ready;
    if(gayatriIDs[id]){
     const rows=[...document.querySelectorAll('.verseLine')];
     if(rows.length!==(id===5?4:3))throw Error('Line count '+id);
     for(const row of rows)for(const selector of ['.sanskrit','.roman','.lineMeaning','p:last-child']){
      if(!row.querySelector(selector)?.textContent.trim())throw Error('Missing '+id+selector);
     }
     const word=document.querySelector('.word-button');word.click();
     if(!document.querySelector('dialog').open||!document.querySelector('#word-definition').textContent)throw Error('Gloss '+id);
     document.querySelector('dialog').close();
     if(id!==23)document.querySelector('.commentary').open=true;
    }
    return [document.documentElement.scrollWidth,innerWidth,document.querySelector('.readingBody').textContent.includes('undefined')];
   },id);
   assert(result[0]<=result[1]&&!result[2],JSON.stringify({id,result}));
  }
 }
 await page(1);await p.click('[data-mode=manual]');assert.equal(await p.locator('[data-level]').count(),4);
 await page(2);await p.locator('table [data-p]').first().click();assert(await p.isVisible('#count'));
 await page(4);await p.clock.fastForward('12:00:00');await homeTotal(0);
 assert.equal(await p.innerText('#home35'),'0 / 1');assert.deepEqual(errors,[]);
 console.log(engine.name(),'PASS');
 }finally{await browser.close()}
}
})().catch(e=>{console.error(e);process.exitCode=1});
