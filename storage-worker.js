'use strict';
// Only the in-flight queue is ephemeral. Every operation reads durable state.
let queue = Promise.resolve();
const validId = (id) => /^[0-9a-f-]{16,64}$/i.test(id || '');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const key = (segment) => String(segment.createdAt ?? `${segment.start}:${segment.end}:${segment.category || 'sponsor'}`);

async function mutate(message) {
  if (message.action === 'identity') {
    const synced = await chrome.storage.sync.get('communityContributorId');
    if (validId(synced.communityContributorId)) return synced.communityContributorId;
    const local = await chrome.storage.local.get(['communityContributorId', 'communityClientId']);
    const id = [local.communityContributorId, local.communityClientId].find(validId) || crypto.randomUUID();
    // Persist before sync so a failed sync write never generates a second identity.
    await chrome.storage.local.set({ communityContributorId: id });
    await chrome.storage.sync.set({ communityContributorId: id });
    await chrome.storage.local.remove('communityClientId');
    return id;
  }
  if (message.action === 'skip') {
    if (![1, -1].includes(message.change)) throw new Error('无效计数');
    const { skippedCount = 0 } = await chrome.storage.local.get('skippedCount');
    const count = Math.max(0, Number(skippedCount || 0) + message.change);
    await chrome.storage.local.set({ skippedCount: count, lastSkippedAt: Date.now() });
    return count;
  }
  if (message.action !== 'drafts' || !Array.isArray(message.changes) || message.changes.length > 10000) throw new Error('无效操作');
  const { localSegments = {} } = await chrome.storage.local.get('localSegments');
  for (const change of message.changes) {
    if (!/^\d{10,30}$/.test(change.videoId)) throw new Error('无效作品 ID');
    const items = localSegments[change.videoId] || [];
    const index = items.findIndex((item) => key(item) === change.key);
    const current = index < 0 ? null : items[index];
    if (same(current, change.after)) continue; // idempotent duplicate
    if (!same(current, change.before)) throw new Error('该片段已在另一页面修改，请重新打开后重试');
    if (change.after === null) items.splice(index, 1);
    else if (index < 0) items.push(change.after);
    else items[index] = change.after;
    items.sort((a, b) => a.start - b.start);
    if (items.length) localSegments[change.videoId] = items;
    else delete localSegments[change.videoId];
  }
  await chrome.storage.local.set({ localSegments });
  return localSegments;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message?.type !== 'das-storage') return;
  const operation = async () => {
    try { respond({ ok: true, value: await mutate(message) }); }
    catch (error) { respond({ ok: false, error: error.message }); }
  };
  queue = queue.then(operation, operation);
  return true;
});
