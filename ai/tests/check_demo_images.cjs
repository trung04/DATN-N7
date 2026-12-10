// Run with Playwright + Chromium; mounts the AI source at /source.
const fs = require('fs');
const assert = require('assert');
const {chromium} = require('/app/node_modules/playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  const page = await browser.newPage();
  const html = fs.readFileSync('/source/app/static/demo.html','utf8');
  const helpers = html.slice(html.indexOf('function photoCandidates('),html.indexOf('function cards('));
  await page.route('https://images.test/**',route => {
    const small = route.request().url().includes('small');
    if(route.request().url().includes('broken')) return route.fulfill({status:404});
    return route.fulfill({contentType:'image/svg+xml',body:`<svg xmlns="http://www.w3.org/2000/svg" width="${small?80:1200}" height="${small?92:800}"><rect width="100%" height="100%" fill="green"/></svg>`});
  });
  await page.setContent('<div id="one"></div><div id="two"></div>');
  await page.addScriptTag({content:`function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}\n${helpers}`});
  await page.evaluate(() => {
    picture(document.querySelector('#one'),{name:'Fixture',image_url:'https://images.test/broken',image_urls:['https://images.test/small','https://images.test/large']});
    picture(document.querySelector('#two'),{name:'No image',image_urls:[]});
  });
  await page.waitForFunction(() => document.querySelector('#one img')?.naturalWidth===1200 && document.querySelector('#one img').style.opacity==='1');
  assert.equal(await page.locator('#one img').getAttribute('src'),'https://images.test/large');
  assert.equal(await page.locator('#two img').count(),0);
  assert.equal(await page.locator('#two .place-photo-empty').isVisible(),true);
  const result=await page.evaluate(() => ({invalid:photoCandidates('javascript:alert(1)'),street:photoCandidates('https://streetviewpixels-pa.googleapis.com/v1/thumbnail?panoid=test&w=80&h=92')}));
  assert.deepEqual(result.invalid,[]);
  assert(result.street[0].includes('w=1200') && result.street[0].includes('h=800'));
  console.log('PASS: broken photo fallback, tiny thumbnail rejection, gallery recovery, empty state, safe URLs, high-resolution request.');
  await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
