import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const profile=await mkdtemp(join(tmpdir(),'douyin-extension-e2e-'));
const videoId='7669344658548047311';
const fixture=`<!doctype html><html><body><main data-aweme-id="${videoId}" style="position:relative;width:900px;height:620px"><video muted preload="auto" src="/fixture.wav" style="width:800px;height:480px"></video><xg-progress style="display:block;height:10px;width:800px"></xg-progress><xg-right-grid style="display:flex"><span class="xgplayer-playclarity-setting">1080P</span></xg-right-grid></main></body></html>`;
// A real, locally generated silent WAV gives the media element finite metadata.
const audio=Buffer.alloc(44+8000*120*2);
audio.write('RIFF',0);audio.writeUInt32LE(audio.length-8,4);audio.write('WAVEfmt ',8);
audio.writeUInt32LE(16,16);audio.writeUInt16LE(1,20);audio.writeUInt16LE(1,22);
audio.writeUInt32LE(8000,24);audio.writeUInt32LE(16000,28);audio.writeUInt16LE(2,32);audio.writeUInt16LE(16,34);
audio.write('data',36);audio.writeUInt32LE(audio.length-44,40);
const errors=[];
let context;
try {
  context=await chromium.launchPersistentContext(profile,{channel:'chromium',headless:true,args:[`--disable-extensions-except=${root}`,`--load-extension=${root}`]});
  context.setDefaultTimeout(10000);
  await context.route('https://www.douyin.com/**',(route)=>route.fulfill(new URL(route.request().url()).pathname==='/fixture.wav'?{contentType:'audio/wav',body:audio}:{contentType:'text/html',body:fixture}));
  await context.route('https://douyin-ad-skipper-api.douyin-skip-community.workers.dev/**',(route)=>route.abort());
  let [worker]=context.serviceWorkers();
  if(!worker)worker=await context.waitForEvent('serviceworker',{timeout:10000});
  const extensionId=new URL(worker.url()).host;
  await worker.evaluate(async({videoId})=>{
    await chrome.storage.local.set({communityConsentPrompted:true,communityConsentGranted:false,communityEnabled:false,localSegments:{[videoId]:[{start:10,end:20,createdAt:1,category:'sponsor',previewed:false}]}});
  },{videoId});
  const options=await context.newPage();options.on('pageerror',error=>errors.push(error.message));
  await options.goto(`chrome-extension://${extensionId}/options.html#segments`);
  await options.waitForFunction(()=>document.querySelector('#sidebarVersion').textContent.includes('0.9.2'));
  const one=await context.newPage(),two=await context.newPage();
  for(const page of [one,two]){
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`https://www.douyin.com/video/${videoId}`);
    await page.waitForSelector('.das-player-controls');
    await page.waitForFunction(()=>document.querySelector('video').duration===120);
    assert.equal(await page.evaluate(()=>typeof window.DouyinStorage),'undefined','内容脚本必须在隔离世界运行');
  }
  await one.click('[data-action="submit"]');
  await one.waitForSelector('[role="dialog"][aria-labelledby="das-submission-title"]');
  await one.keyboard.press('Tab');
  assert.equal(await one.evaluate(()=>document.activeElement.dataset.menuAction),'close');
  assert.equal(await one.evaluate(()=>getComputedStyle(document.activeElement).outlineWidth),'2px');
  await one.keyboard.press('Escape');
  await one.waitForFunction(()=>!document.querySelector('.das-submission-menu'));
  assert.equal(await one.evaluate(()=>document.activeElement.dataset.action),'submit','关闭必须返回入口焦点');
  await Promise.all([one,two].map(page=>page.click('[data-action="submit"]')));
  await Promise.all([
    one.click('[data-menu-action="toggle-editor"]'),two.click('[data-menu-action="toggle-editor"]'),
  ]);
  await one.click('[data-menu-action="adjust"][data-field="start"][data-delta="-0.1"]');
  await two.bringToFront();
  await two.waitForFunction(()=>document.querySelector('.das-preview-segment')?.title.includes('0:09.9'));
  assert.equal((await worker.evaluate(async()=> (await chrome.storage.local.get('localSegments')).localSegments))[videoId][0].start,9.9);
  // Actual extension pages send real runtime messages concurrently to the worker.
  const otherOptions=await context.newPage();otherOptions.on('pageerror',error=>errors.push(error.message));
  await otherOptions.goto(`chrome-extension://${extensionId}/options.html#segments`);
  const results=await Promise.all(Array.from({length:20},(_,index)=>(index%2?options:otherOptions).evaluate(()=>chrome.runtime.sendMessage({type:'das-storage',action:'skip',change:1}))));
  assert.ok(results.every(result=>result.ok));
  assert.equal(await options.evaluate(async()=> (await chrome.storage.local.get('skippedCount')).skippedCount),20);
  const identities=await Promise.all([options,otherOptions].map(page=>page.evaluate(()=>chrome.runtime.sendMessage({type:'das-storage',action:'identity'}))));
  assert.equal(identities[0].value,identities[1].value);
  const backup={format:'douyin-ad-skipper-backup',settings:{},localSegments:{[videoId]:[{start:9.9,end:20,category:'sponsor',createdAt:9,previewed:true},{start:30,end:40,category:'sponsor',createdAt:1,previewed:false}]}};
  for(let index=0;index<2;index++){
    await options.locator('#importFile').setInputFiles({name:'test-backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
    await options.waitForFunction((text)=>document.querySelector('#optionsToast').textContent.includes(text),index===0?'新增 1 段':'新增 0 段');
  }
  const drafts=await options.evaluate(async()=> (await chrome.storage.local.get('localSegments')).localSegments);
  assert.equal(drafts[videoId].length,2);
  assert.equal(drafts[videoId][0].previewed,false);
  await otherOptions.waitForFunction(()=>document.querySelector('#segmentSummary').textContent.includes('2 个片段'));
  const session=await context.newCDPSession(options);
  await session.send('ServiceWorker.enable');
  await session.send('ServiceWorker.stopAllWorkers');
  const restarted=await options.evaluate(()=>chrome.runtime.sendMessage({type:'das-storage',action:'identity'}));
  assert.equal(restarted.value,identities[0].value,'后台重启不能改变贡献身份');
  await options.evaluate(()=>chrome.runtime.reload()).catch(error=>{if(!/context|closed|destroyed/i.test(error.message))throw error;});
  await Promise.all([one,two].map(page=>page.waitForFunction(()=>!document.querySelector('.das-player-controls'))));
  assert.deepEqual(errors,[]);
  console.log('真实扩展隔离世界、跨页存储、键盘关闭、重复导入及后台重启/重载清理验证通过');
} finally {
  if(context)await context.close();
  await rm(profile,{recursive:true,force:true});
}
