(() => {
  'use strict';
  let baseline = {};
  let onSaved = () => {};
  const clone = (value) => JSON.parse(JSON.stringify(value || {}));
  const key = (segment) => String(segment.createdAt ?? `${segment.start}:${segment.end}:${segment.category || 'sponsor'}`);
  function observeDrafts(value) { baseline = clone(value); }
  async function request(action, extra = {}) {
    const response = await chrome.runtime.sendMessage({ type: 'das-storage', action, ...extra });
    if (!response?.ok) throw new Error(response?.error || '扩展连接已失效，请刷新页面');
    return response.value;
  }
  async function saveDrafts(next) {
    const changes = [];
    for (const videoId of new Set([...Object.keys(baseline), ...Object.keys(next)])) {
      const before = new Map((baseline[videoId] || []).map((item) => [key(item), item]));
      const after = new Map((next[videoId] || []).map((item) => [key(item), item]));
      for (const id of new Set([...before.keys(), ...after.keys()])) {
        const old = before.get(id) || null, value = after.get(id) || null;
        if (JSON.stringify(old) !== JSON.stringify(value)) changes.push({ videoId, key: id, before: old, after: value });
      }
    }
    let result;
    try { result = await request('drafts', { changes }); }
    catch (error) {
      const stored = await chrome.storage.local.get('localSegments');
      observeDrafts(stored.localSegments);
      onSaved(clone(baseline), error.message);
      throw error;
    }
    observeDrafts(result);
    onSaved(clone(result));
    return result;
  }
  globalThis.DouyinStorage = Object.freeze({ observeDrafts, saveDrafts, request, onSaved: (callback) => { onSaved = callback; } });
})();
