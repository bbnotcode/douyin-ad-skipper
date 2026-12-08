import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const worker = await readFile(new URL('../storage-worker.js', import.meta.url), 'utf8');
const client = await readFile(new URL('../storage-client.js', import.meta.url), 'utf8');
const content = await readFile(new URL('../content.js', import.meta.url), 'utf8');
let listener;
const data = { localSegments: {} }, sync = {};
const get = (target, keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map((key) => [key, structuredClone(target[key])]));
const area = (target) => ({ get: async (keys) => get(target, keys), set: async (value) => { await new Promise((resolve) => setTimeout(resolve, 2)); Object.assign(target, structuredClone(value)); }, remove: async (key) => { delete target[key]; } });
const chrome = { runtime: { id: 'test', onMessage: { addListener: (fn) => { listener = fn; } }, sendMessage: (message) => new Promise((resolve) => listener(message, { id:'test' }, resolve)) }, storage: { local:area(data), sync:area(sync) } };
vm.runInNewContext(worker, { chrome, crypto });
const scopes = Array.from({length:2}, () => { const context = { chrome }; vm.runInNewContext(client, context); return context.DouyinStorage; });
await Promise.all(scopes.map((scope) => scope.request('skip', { change:1 })));
assert.equal(data.skippedCount, 2, '跨页面计数不能丢失');
const identities = await Promise.all(scopes.map((scope) => scope.request('identity')));
assert.equal(identities[0], identities[1], '并发初始化只能产生一个身份');
const video = '7669344658548047311';
const a = { start:10,end:20,createdAt:1 }, b = { start:30,end:40,createdAt:2 };
await Promise.all([scopes[0].saveDrafts({[video]:[a]}), scopes[1].saveDrafts({[video]:[b]})]);
assert.equal(data.localSegments[video].length, 2, '不同片段应合并而非覆盖');
scopes.forEach((scope) => scope.observeDrafts(data.localSegments));
await scopes[0].saveDrafts({[video]:[{...a,end:21}, b]});
await assert.rejects(scopes[1].saveDrafts({[video]:[{...a,end:22}, b]}), /另一页面修改/);
assert.equal(data.localSegments[video][0].end, 21);
// Restarting the worker preserves durable identity and counter.
vm.runInNewContext(worker, { chrome, crypto });
assert.equal(await scopes[0].request('identity'), identities[0]);
assert.equal(await scopes[0].request('skip', {change:1}), 3);

const previewSource = content.match(/async function previewPendingSegment\([\s\S]*?\n  \}/)[0];
async function preview(jump) {
  let tick, now = 0, completed = false;
  const segment = {start:10,end:12,createdAt:1,previewed:false};
  const video = {currentTime:0,playbackRate:1,paused:false,seeking:false,isConnected:true,play:async()=>{},addEventListener:()=>{}};
  const ctx = { AbortController, Date:{now:()=>now}, video, segment, activePreviewTimer:null, activePreviewEvents:null,
    settings:{localSegments:{[video]:[]}}, clearInterval:()=>{},setInterval:(fn)=>{tick=fn;return 1;},showToast:()=>{},showRequiredToast:()=>{},formatTime:String,
    extractVideoId:()=> 'test',getVideoPlayer:()=>({querySelector:()=>true}),closeSubmissionMenu:()=>{},openSubmissionMenu:()=>{},DouyinStorage:{saveDrafts:async()=>{completed=true;}} };
  ctx.settings.localSegments = {test:[segment]};
  vm.runInNewContext(`${previewSource};globalThis.preview=previewPendingSegment;`,ctx);
  await ctx.preview(video,'test',segment);
  if(jump){now=150;video.currentTime=12;await tick();}
  else for(let time=8.15;time<12.2;time+=0.15){now+=150;video.currentTime=time;await tick();}
  return completed;
}
assert.equal(await preview(true),false,'拖到结尾不能视为完整预览');
assert.equal(await preview(false),true,'正常播放应允许提交');

let disconnected = 0, removed = 0, aborted = 0;
const callbacks = new Map(); let id=0;
const lifecycle = { AbortController, console, chrome:{runtime:{id:'test'},storage:{onChanged:{removeListener:()=>{removed++;}}}},
  observer:{disconnect:()=>{disconnected++;}},activePreviewEvents:null,handleStorageChanged:()=>{},
  DouyinCommunityClient:{dispose:()=>{aborted++;}},document:{querySelectorAll:()=>[]},
  setInterval:(fn)=>{callbacks.set(++id,fn);return id;},setTimeout:(fn)=>{callbacks.set(++id,fn);return id;},
  clearInterval:(id)=>callbacks.delete(id),clearTimeout:(id)=>callbacks.delete(id),requestAnimationFrame:(fn)=>{callbacks.set(++id,fn);return id;},cancelAnimationFrame:(id)=>callbacks.delete(id) };
const prefix = content.slice(content.indexOf('  let stopped = false;'), content.indexOf('  const DEFAULT_COMMUNITY_API'));
vm.runInNewContext(`${prefix};globalThis.run=()=>setInterval(()=>{throw new Error('should not run');},250);`,lifecycle);
lifecycle.run(); const scheduled = [...callbacks.values()][0];
lifecycle.chrome.runtime.id = undefined;
await scheduled();
assert.equal(callbacks.size,0);assert.equal(disconnected,1);assert.equal(removed,1);assert.equal(aborted,1);
console.log('并发存储、身份稳定、预览覆盖及旧脚本清理测试通过');
