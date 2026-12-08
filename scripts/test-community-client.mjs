import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../community-client.js', import.meta.url), 'utf8');
const updates = [];
const context = vm.createContext({
  AbortController, Response, crypto, setTimeout, clearTimeout,
  chrome: { storage: { local: { set: async (value) => updates.push(value), remove: async () => {} } } },
  fetch: async () => Response.json({ ok: true }),
});
vm.runInContext(source, context);
const client = context.DouyinCommunityClient;
assert.deepEqual(await (await client.fetchWithTimeout('https://example.test')).json(), { ok:true });

context.fetch = (_url, {signal}) => new Promise((_resolve, reject) => {
  signal.addEventListener('abort', () => reject(new Error('aborted')), {once:true});
});
await assert.rejects(client.fetchWithTimeout('https://example.test', {}, 20), /请求超时/);
// A server that sends headers but stalls the body must also time out.
context.fetch = async (_url, {signal}) => ({text: () => new Promise((_resolve, reject) => {
  signal.addEventListener('abort', () => reject(new Error('body aborted')), {once:true});
})});
await assert.rejects(client.fetchWithTimeout('https://example.test', {}, 20), /请求超时/);
await client.notifyVideoChanged('1234567890123', 'segment-a', {start:1,end:3});
await client.notifyVideoChanged('1234567890123', 'segment-a');
assert.notEqual(updates[0].communityRevision.nonce, updates[1].communityRevision.nonce);
assert.equal(updates[1].communityRevision.segment, null);
const pending = client.fetchWithTimeout('https://example.test', {}, 1000);
await new Promise((resolve) => setTimeout(resolve, 0));
client.dispose();
await assert.rejects(pending, /扩展已更新/);
await assert.rejects(client.fetchWithTimeout('https://example.test'), /扩展已更新/);
console.log('社区请求超时与更新通知测试通过');
