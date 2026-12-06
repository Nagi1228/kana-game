/**
 * Tangogo 只读 Supabase 请求慢连接自动重试包装（P47）
 * - 挂到 window.TangogoResilientFetch
 * - 仅对 GET /rest/v1/* 与白名单 POST /rest/v1/rpc/<name> 启用超时重试（4s -> 6s -> 20s，最多 3 次）
 * - 所有写入、auth、4xx/5xx 响应、调用方主动取消均原样透传，不重试
 */
(function (global) {
  const nativeFetch = typeof global.fetch === 'function' ? global.fetch.bind(global) : null;
  const TIMEOUTS_MS = [4000, 6000, 20000];
  const READ_RPC_WHITELIST = new Set([
    'get_vocab_test_question',
    'get_lesson_counts',
    'is_admin'
  ]);

  function classifyRetryable(input, init) {
    try {
      const urlStr = typeof input === 'string' ? input : (input && input.url) || '';
      if (!urlStr) return null;
      const u = new URL(urlStr, (global.location && global.location.href) || 'https://tangogo.online/');
      const method = ((init && init.method) || (typeof Request !== 'undefined' && input instanceof Request && input.method) || 'GET').toUpperCase();
      const pathname = u.pathname || '';

      if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
        const seg = pathname.slice('/rest/v1/'.length).split('/')[0] || 'rest';
        return `rest:${seg}`;
      }
      if (method === 'POST' && pathname.startsWith('/rest/v1/rpc/')) {
        const rpcName = pathname.slice('/rest/v1/rpc/'.length).split('/')[0] || '';
        if (READ_RPC_WHITELIST.has(rpcName)) {
          return rpcName;
        }
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  function recordRetry(label, attemptCount) {
    try {
      if (global.TangogoPerf) {
        if (typeof global.TangogoPerf.recordRetry === 'function') {
          global.TangogoPerf.recordRetry(label, attemptCount);
        } else if (typeof global.TangogoPerf.setMeta === 'function') {
          global.TangogoPerf.setMeta(`retry[${label}]`, attemptCount - 1);
        }
      }
    } catch (e) {}
  }

  async function resilientFetch(input, init) {
    if (!nativeFetch) throw new Error('native fetch unavailable');

    let label = null;
    try {
      label = classifyRetryable(input, init);
    } catch (e) {
      return nativeFetch(input, init);
    }

    if (!label) {
      return nativeFetch(input, init);
    }

    const callerSignal = (init && init.signal) || (typeof Request !== 'undefined' && input instanceof Request ? input.signal : null);
    if (callerSignal && callerSignal.aborted) {
      return nativeFetch(input, init);
    }

    let lastErr = null;
    for (let attempt = 0; attempt < TIMEOUTS_MS.length; attempt++) {
      const timeoutMs = TIMEOUTS_MS[attempt];
      const ac = new AbortController();
      let timedOut = false;
      let timer = null;
      let onCallerAbort = null;

      try {
        if (callerSignal) {
          onCallerAbort = () => ac.abort(callerSignal.reason);
          callerSignal.addEventListener('abort', onCallerAbort, { once: true });
        }

        timer = setTimeout(() => {
          timedOut = true;
          ac.abort();
        }, timeoutMs);

        const attemptInput = (typeof Request !== 'undefined' && input instanceof Request && attempt > 0)
          ? input.clone()
          : input;
        const attemptInit = Object.assign({}, init || {}, { signal: ac.signal });

        const resp = await nativeFetch(attemptInput, attemptInit);
        clearTimeout(timer);
        timer = null;
        return resp;
      } catch (err) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        lastErr = err;

        if (callerSignal && callerSignal.aborted) {
          throw err;
        }

        const isRetryableErr = timedOut || (err && err.name === 'TypeError');
        if (isRetryableErr && attempt < TIMEOUTS_MS.length - 1) {
          recordRetry(label, attempt + 2);
          continue;
        }
        throw err;
      } finally {
        if (timer) clearTimeout(timer);
        if (callerSignal && onCallerAbort) {
          try { callerSignal.removeEventListener('abort', onCallerAbort); } catch (e) {}
        }
      }
    }
    throw lastErr || new Error('resilientFetch exhausted');
  }

  global.TangogoResilientFetch = resilientFetch;
})(window);
