(() => {
  'use strict';
  const requests = new Set();
  let disposed = false;
  function dispose() {
    disposed = true;
    for (const controller of requests) controller.abort();
    requests.clear();
  }
  // Keep the deadline active through reading the JSON body, not just the headers.
  async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
    if (disposed) throw new Error('扩展已更新，请刷新页面');
    const controller = new AbortController();
    requests.add(controller);
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      const body = await response.text();
      return new Response(response.status === 204 ? null : body, {
        status: response.status, statusText: response.statusText, headers: response.headers,
      });
    } catch (error) {
      if (controller.signal.aborted) throw new Error(disposed ? '扩展已更新，请刷新页面' : '请求超时，请稍后重试');
      throw error;
    } finally {
      clearTimeout(timer);
      requests.delete(controller);
    }
  }

  async function notifyVideoChanged(videoId, segmentId = '', segment = null) {
    await chrome.storage.local.set({ communityRevision: { videoId, segmentId, segment, nonce: crypto.randomUUID() } });
    // onChanged delivers the update to open tabs; no cloud segment copy is kept.
    await chrome.storage.local.remove('communityRevision');
  }
  globalThis.DouyinCommunityClient = Object.freeze({ fetchWithTimeout, notifyVideoChanged, dispose });
})();
