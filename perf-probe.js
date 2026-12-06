/**
 * Tangogo 移动端耗时诊断面板（P44b）
 * - 仅当 URL 含 ?perf=1 时启用，否则零 DOM / 零请求 / 零开销
 * - 不记录或展示密钥、邮箱、答案、学生数据
 */
(function (global) {
  const STORAGE_KEY = 'tangogo_perf';
  let enabled = false;
  try {
    const param = new URLSearchParams(global.location.search).get('perf');
    if (param === '1') {
      enabled = true;
      try { global.sessionStorage.setItem(STORAGE_KEY, '1'); } catch (e) {}
    } else if (global.sessionStorage && global.sessionStorage.getItem(STORAGE_KEY) === '1') {
      enabled = true;
    }
  } catch (e) {}
  if (!enabled) return;

  const marks = {};
  const retries = {};
  const meta = {
    wordCacheHit: '未知',
    lessonSnapshotUsed: '未知'
  };

  function ms(v) {
    return (typeof v === 'number' && isFinite(v) && v >= 0) ? Math.round(v) + 'ms' : '-';
  }

  function buildReportText() {
    const lines = [];
    lines.push(`=== Tangogo Perf (${global.location.pathname.split('/').pop() || 'index.html'}) ===`);
    const isWx = /MicroMessenger/i.test(navigator.userAgent || '');
    lines.push(`微信内置浏览器(MicroMessenger): ${isWx ? '是' : '否'}`);

    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn) {
      lines.push(`网络(connection): effectiveType=${conn.effectiveType || '-'}, rtt=${conn.rtt != null ? conn.rtt + 'ms' : '-'}, downlink=${conn.downlink != null ? conn.downlink + 'Mbps' : '-'}`);
    } else {
      lines.push('网络(connection): 不支持');
    }

    lines.push(`课内单词缓存命中: ${meta.wordCacheHit} | 课数快照使用: ${meta.lessonSnapshotUsed}`);
    Object.keys(marks).forEach(k => {
      lines.push(`打点[${k}]: ${marks[k]}ms`);
    });
    const retryKeys = Object.keys(retries);
    if (retryKeys.length > 0) {
      retryKeys.forEach(k => {
        lines.push(`重试[${k}]: 共尝试 ${retries[k]} 次 (retry=${retries[k] - 1})`);
      });
    }

    const nav = performance.getEntriesByType('navigation')[0];
    if (nav) {
      const dns = nav.domainLookupEnd - nav.domainLookupStart;
      const tcp = nav.connectEnd - nav.connectStart;
      const tls = nav.secureConnectionStart > 0 ? (nav.connectEnd - nav.secureConnectionStart) : 0;
      const ttfb = nav.responseStart - nav.requestStart;
      const dl = nav.responseEnd - nav.responseStart;
      lines.push(`Navigation: DNS=${ms(dns)}, TCP=${ms(tcp)}, TLS=${ms(tls)}, TTFB=${ms(ttfb)}, 文档下载=${ms(dl)}, DCL=${ms(nav.domContentLoadedEventEnd)}, load=${ms(nav.loadEventEnd)}`);
    }

    const sbEntries = performance.getEntriesByType('resource').filter(e => e.name && e.name.includes('supabase.co'));
    lines.push(`Supabase 请求 (${sbEntries.length} 条):`);
    sbEntries.forEach((e, idx) => {
      let shortName = e.name;
      try {
        const u = new URL(e.name);
        const parts = u.pathname.split('/').filter(Boolean);
        shortName = parts.slice(-2).join('/') || u.pathname;
      } catch (err) {}
      if (e.responseStart === 0) {
        lines.push(`  ${idx + 1}. ${shortName} | 总耗时=${ms(e.duration)} (跨域受Timing-Allow-Origin限制，DNS/TCP/TLS/TTFB/预检不可见)`);
      } else {
        const dns = e.domainLookupEnd - e.domainLookupStart;
        const tcp = e.connectEnd - e.connectStart;
        const tls = e.secureConnectionStart > 0 ? (e.connectEnd - e.secureConnectionStart) : 0;
        const wait = e.responseStart - e.requestStart;
        const dl = e.responseEnd - e.responseStart;
        lines.push(`  ${idx + 1}. ${shortName} | DNS=${ms(dns)} 连接=${ms(tcp)} TLS=${ms(tls)} 等待=${ms(wait)} 下载=${ms(dl)} 总=${ms(e.duration)}`);
      }
    });
    return lines.join('\n');
  }

  let wrap = null;
  let panel = null;
  let pre = null;
  let expanded = false;

  function renderPanel() {
    if (!pre) return;
    pre.textContent = buildReportText();
  }

  function mountUI() {
    if (wrap || !document.body) return;
    wrap = document.createElement('div');
    wrap.id = 'tangogoPerfWrap';
    wrap.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:99999;font-family:monospace;font-size:11px;';

    const dot = document.createElement('button');
    dot.type = 'button';
    dot.id = 'tangogoPerfToggle';
    dot.textContent = '⏱';
    dot.title = '展开/收起耗时诊断';
    dot.style.cssText = 'width:34px;height:34px;border-radius:999px;border:1px solid rgba(148,163,184,0.5);background:rgba(15,23,42,0.78);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;margin-left:auto;box-shadow:0 2px 8px rgba(0,0,0,0.25);';

    panel = document.createElement('div');
    panel.id = 'tangogoPerfPanel';
    panel.style.cssText = 'display:none;margin-bottom:6px;padding:10px;border-radius:10px;background:rgba(15,23,42,0.92);color:#e2e8f0;width:min(340px,calc(100vw - 20px));max-height:60vh;overflow:auto;box-shadow:0 6px 20px rgba(0,0,0,0.35);';

    const bar = document.createElement('div');
    bar.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:8px;';

    const title = document.createElement('span');
    title.textContent = '耗时诊断 (?perf=1)';
    title.style.fontWeight = '700';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.id = 'tangogoPerfCopy';
    copyBtn.textContent = '复制';
    copyBtn.style.cssText = 'padding:3px 10px;border-radius:6px;border:none;background:#2563eb;color:#fff;font-size:11px;cursor:pointer;';
    copyBtn.onclick = async () => {
      const txt = buildReportText();
      try {
        await navigator.clipboard.writeText(txt);
        copyBtn.textContent = '已复制';
      } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = txt;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); copyBtn.textContent = '已复制'; } catch (err) {}
        ta.remove();
      }
      setTimeout(() => { copyBtn.textContent = '复制'; }, 1500);
    };

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'tangogoPerfClose';
    closeBtn.textContent = '关闭诊断';
    closeBtn.style.cssText = 'padding:3px 8px;border-radius:6px;border:1px solid rgba(148,163,184,0.45);background:transparent;color:#e2e8f0;font-size:11px;cursor:pointer;';
    closeBtn.onclick = () => {
      try { global.sessionStorage.removeItem(STORAGE_KEY); } catch (e) {}
      if (wrap) { wrap.remove(); wrap = null; }
      panel = null;
      pre = null;
      expanded = false;
      try { delete global.TangogoPerf; } catch (e) { global.TangogoPerf = undefined; }
    };

    const btnGroup = document.createElement('div');
    btnGroup.style.cssText = 'display:flex;gap:6px;align-items:center;';
    btnGroup.appendChild(copyBtn);
    btnGroup.appendChild(closeBtn);

    pre = document.createElement('pre');
    pre.id = 'tangogoPerfText';
    pre.style.cssText = 'margin:0;white-space:pre-wrap;word-break:break-all;line-height:1.45;';

    bar.appendChild(title);
    bar.appendChild(btnGroup);
    panel.appendChild(bar);
    panel.appendChild(pre);
    wrap.appendChild(panel);
    wrap.appendChild(dot);
    document.body.appendChild(wrap);

    dot.onclick = () => {
      expanded = !expanded;
      panel.style.display = expanded ? 'block' : 'none';
      if (expanded) renderPanel();
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountUI);
  } else {
    mountUI();
  }
  global.addEventListener('load', () => { if (expanded) renderPanel(); });

  global.TangogoPerf = {
    mark(name) {
      try {
        marks[name] = Math.round(performance.now());
        if (expanded) renderPanel();
      } catch (e) {}
    },
    setMeta(key, val) {
      try {
        meta[key] = val;
        if (expanded) renderPanel();
      } catch (e) {}
    },
    recordRetry(label, totalAttempts) {
      try {
        retries[label] = totalAttempts;
        if (expanded) renderPanel();
      } catch (e) {}
    },
    getReportText: buildReportText
  };
})(window);
