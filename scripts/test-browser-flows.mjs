import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Run with Ego Browser against a local HTTP server. Real DOM and event handling,
// simulated media/API: this does not replace an on-site Douyin smoke test.
export async function runBrowserFlows(page, baseUrl) {
  const mocks=await readFile(new URL('./browser-mocks.js',import.meta.url),'utf8');
  const worker=await readFile(new URL('../storage-worker.js',import.meta.url),'utf8');
  await page.cdp('Page.addScriptToEvaluateOnNewDocument',{source:mocks+'\n'+worker});
  await page.goto(`${baseUrl}/scripts/browser-fixture.html`);
  await page.waitForSelector('.das-player-controls');
  console.log(await page.snapshot());
  await page.click('[data-action="submit"]');
  await page.click('[data-menu-action="toggle-editor"]');
  await page.click('[data-menu-action="adjust"][data-field="start"][data-delta="-0.1"]');
  await page.click('[data-menu-action="adjust"][data-field="start"][data-delta="-0.1"]');
  await page.waitForFunction(()=>document.querySelector('.das-segment-editor')?.hidden===false);
  assert.equal(await page.evaluate(()=>document.querySelector('[data-menu-action="toggle-editor"]').getAttribute('aria-expanded')),'true');
  await page.click('.das-segment-primary-actions [data-menu-action="seek-boundary"][data-field="start"]');
  await page.waitForFunction(()=>window.testVideo.currentTime===9.8);
  // Allow repeated real skip-check timer ticks at the start boundary.
  await page.evaluate(()=>{window.testVideo.currentTime=11;window.testClockOffset=16000});
  const skipTicks=await page.evaluate(()=>window.testTicks[250]||0);
  await page.waitForFunction((ticks)=>window.testTicks[250]>=ticks+2,skipTicks);
  assert.equal(await page.evaluate(()=>window.testVideo.currentTime),11);
  await page.click('[data-menu-action="preview"]');
  await page.evaluate(()=>{window.testVideo.currentTime=20;window.testClockOffset+=16000});
  const previewTicks=await page.evaluate(()=>window.testTicks[150]||0);
  await page.waitForFunction((ticks)=>window.testTicks[150]>=ticks+2,previewTicks);
  assert.equal(await page.evaluate(()=>window.testVideo.currentTime),20);
  await page.evaluate(()=>{window.testVideo.currentTime=40;window.testClockOffset+=20000});
  await page.waitForFunction(()=>document.querySelector('.das-submission-menu [data-menu-action="submit"]')?.disabled===false);
  await page.evaluate(()=>{window.testLoseFirstSubmitResponse=true});
  await page.click('.das-submission-menu [data-menu-action="submit"]');
  await page.waitForFunction(()=>!document.querySelector('.das-submission-menu'));
  assert.ok(await page.evaluate(async()=>Boolean((await chrome.storage.local.get({localSegments:{}})).localSegments['7669344658548047311'][0].submissionRequestId)));
  await page.click('[data-action="submit"]');
  await page.click('.das-submission-menu [data-menu-action="submit"]');
  await page.waitForFunction(()=>!document.querySelector('.das-submission-menu')&&document.querySelector('.das-submitted'));
  assert.ok(await page.evaluate(()=>window.testSubmitIds.length===2&&window.testSubmitIds[0]===window.testSubmitIds[1]&&window.testCloud.length===1));
  await page.reload();
  await page.waitForSelector('.das-submitted');
  await page.evaluate(()=>{window.testVideo.currentTime=11;void window.testVideo.play()});
  await page.waitForFunction(()=>window.testVideo.currentTime===40);
  await page.evaluate(async()=>{
    window.testDelayNextQuery=true;
    await window.DouyinCommunityClient.notifyVideoChanged(window.testCloud[0].videoId);
  });
  await page.waitForFunction(()=>window.testQueryWaiters.length===1);
  // Cloud editing pushes a confirmed revision immediately to the open player.
  await page.evaluate(async()=>{
    const segment={...window.testCloud[0],start:15,end:35};window.testCloud=[segment];
    await window.DouyinCommunityClient.notifyVideoChanged(segment.videoId,segment.id,segment);
  });
  await page.waitForFunction(()=>document.querySelector('.das-submitted')?.title.includes('0:15.0–0:35.0'));
  await page.evaluate(()=>{window.testQueryWaiters.shift()()});
  const staleTicks=await page.evaluate(()=>window.testTicks[250]||0);
  await page.waitForFunction((ticks)=>window.testTicks[250]>=ticks+2,staleTicks);
  assert.ok(await page.evaluate(()=>document.querySelector('.das-submitted')?.title.includes('0:15.0–0:35.0')));
  await page.evaluate(async()=>{
    const segment=window.testCloud[0];window.testCloud=[];
    await window.DouyinCommunityClient.notifyVideoChanged(segment.videoId,segment.id);
  });
  await page.waitForFunction(()=>!document.querySelector('.das-preview-segment'));
  await page.goto(`${baseUrl}/options.html#contributions`);
  await page.waitForSelector('#refreshContributions');
  await page.evaluate(()=>{
    window.testCloud=Array.from({length:101},(_,index)=>({id:`segment_${index}`,videoId:'7669344658548047311',start:10,end:40,category:'sponsor',status:'trusted',createdAt:Date.now()}));
  });
  await page.click('#refreshContributions');
  await page.waitForFunction(()=>document.querySelectorAll('.contribution-item').length===50);
  assert.equal(await page.evaluate(()=>document.querySelector('#contributionSubmitted').textContent),'101');
  await page.click('#loadMoreContributions');
  await page.waitForFunction(()=>document.querySelectorAll('.contribution-item').length===100);
  await page.click('#loadMoreContributions');
  await page.waitForFunction(()=>document.querySelectorAll('.contribution-item').length===101);
  assert.equal(await page.evaluate(()=>document.querySelector('#loadMoreContributions').hidden),true);
  await page.evaluate(()=>{window.testOriginalFetch=window.fetch;window.fetch=async()=>{throw new Error('模拟断网')}});
  await page.click('#refreshContributions');
  await page.waitForFunction(()=>document.querySelector('#contributionLoadStatus').textContent.includes('模拟断网'));
  assert.equal(await page.evaluate(()=>document.querySelectorAll('.contribution-item').length),101);
  assert.equal(await page.evaluate(()=>document.querySelector('#refreshContributions').disabled),false);
  await page.evaluate(()=>{window.fetch=window.testOriginalFetch});
  console.log('Chromium 编辑、长片段预览、提交后刷新、云端修改/撤回和投稿分页验证通过');
  console.log(await page.snapshot());
}
