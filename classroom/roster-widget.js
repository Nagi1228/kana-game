/**
 * Tangogo 课堂工具共用点名界面组件（P74b）
 * - 挂到 window.TangogoRosterWidget
 * - mountFullBar: 用于 classroom/index.html 顶部点名条
 * - mountCompact: 用于 classroom/flashcard.html 顶部工具条（含全屏精简态）
 */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function ensureWidgetStyles() {
    if (document.getElementById('tangogo-roster-widget-css')) return;
    const style = document.createElement('style');
    style.id = 'tangogo-roster-widget-css';
    style.textContent = `
      .rw-bar {
        background: var(--surface); border: 1.5px solid var(--line); border-radius: 18px;
        box-shadow: var(--shadow); padding: 14px 18px; margin-bottom: 18px;
      }
      .rw-bar-top {
        display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
      }
      .rw-group { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .rw-select {
        height: 36px; padding: 0 10px; border-radius: 9px; border: 1px solid var(--line);
        background: var(--field); color: var(--ink); font-size: 13.5px; font-weight: 600;
      }
      .rw-btn {
        height: 36px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--line);
        background: var(--field); color: var(--ink); font-size: 13px; font-weight: 600;
        cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; justify-content: center; white-space: nowrap;
      }
      .rw-btn:hover:not(:disabled) { border-color: var(--accent); }
      .rw-btn:disabled { opacity: .45; cursor: not-allowed; }
      .rw-btn.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); font-weight: 700; }
      .rw-btn.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }
      .rw-bar-main {
        display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px;
        margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--line);
      }
      .rw-name-wrap { display: flex; align-items: baseline; gap: 12px; min-width: 0; flex: 1; }
      .rw-name-big {
        font-size: clamp(28px, 3.6vw, 48px); font-weight: 900; line-height: 1.15;
        color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .rw-status-small { font-size: 15px; font-weight: 600; color: var(--muted); }
      .rw-progress { font-size: 13px; font-weight: 700; color: var(--muted); white-space: nowrap; }
      .rw-note { margin-top: 8px; font-size: 12px; color: var(--muted); }

      /* Compact widget for flashcard toolbar */
      .rw-compact { position: relative; display: inline-flex; align-items: center; gap: 8px; }
      .rw-compact-name {
        background: var(--accent-soft); border: 1px solid var(--accent); color: var(--ink);
        border-radius: 10px; padding: 4px 12px; cursor: pointer;
        font-size: clamp(20px, 2vw, 36px); font-weight: 850; line-height: 1.2;
        max-width: 340px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .rw-compact-name.is-empty { font-size: 13.5px; font-weight: 600; color: var(--muted); border-color: var(--line); background: var(--field); padding: 6px 10px; }
      .rw-popover {
        position: absolute; top: calc(100% + 6px); left: 0; z-index: 60; min-width: 240px;
        background: var(--surface); border: 1.5px solid var(--line); border-radius: 14px;
        box-shadow: var(--shadow); padding: 10px; display: flex; flex-direction: column; gap: 8px;
      }
      .rw-popover.hidden { display: none; }
      .rw-pop-row { display: flex; flex-wrap: wrap; gap: 6px; }
      @media (max-width: 640px) {
        .rw-bar { padding: 12px; }
        .rw-compact-name { font-size: 18px; max-width: 170px; }
      }
    `;
    document.head.appendChild(style);
  }

  const prefersReduced = () => global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function rollAndPick(R, getNameEl, formatName, btnEl, onRoundDone) {
    const snap = R.getSnapshot();
    if (snap.cls.students.length === 0 || snap.activeStudents.length === 0) return;
    if (snap.mode === 'random' && snap.remaining.length === 0) {
      onRoundDone();
      return;
    }
    if (snap.mode === 'sequential' || prefersReduced()) {
      const res = R.pickNext();
      if (!res.ok && res.status === 'round_done') onRoundDone();
      return;
    }
    const pool = snap.activeStudents;
    if (btnEl) btnEl.disabled = true;
    const t0 = performance.now();
    const timer = setInterval(() => {
      const el = getNameEl();
      if (el) {
        const sample = pool[Math.floor(Math.random() * pool.length)];
        el.textContent = formatName(sample.name);
        el.classList.remove('is-empty');
      }
      if (performance.now() - t0 >= 850) {
        clearInterval(timer);
        if (btnEl) btnEl.disabled = false;
        const res = R.pickNext();
        if (!res.ok && res.status === 'round_done') onRoundDone();
      }
    }, 60);
  }

  function mountFullBar(container, opts = {}) {
    if (!container || !global.TangogoRoster) return;
    ensureWidgetStyles();
    const R = global.TangogoRoster;
    const pickerHref = opts.pickerHref || './picker.html';

    function render() {
      const snap = R.getSnapshot();
      const { state, cls, mode, activeStudents, remaining, currentStudent, status } = snap;
      const pickedCount = activeStudents.length - remaining.length;

      let displayHtml = '';
      if (status === 'empty') {
        displayHtml = `<span class="rw-status-small">当前班级暂无名单</span><a class="rw-btn primary" href="${esc(pickerHref)}">添加名单</a>`;
      } else if (status === 'all_absent') {
        displayHtml = `<span class="rw-status-small">当前班级学生均已标记缺席</span><button type="button" class="rw-btn" data-rw="clear-absent">恢复全部出席</button>`;
      } else if (status === 'round_done' && !currentStudent) {
        displayHtml = `<span class="rw-status-small">本轮已点完</span><button type="button" class="rw-btn primary" data-rw="reset">重新开始一轮</button>`;
      } else {
        const nameText = currentStudent ? currentStudent.name : '准备点名';
        displayHtml = `<span class="rw-name-big" id="rwBarName">${esc(nameText)}</span>` +
          (status === 'round_done' ? '<button type="button" class="rw-btn" data-rw="reset">已点完 · 重新开始一轮</button>' : '');
      }

      container.innerHTML = `
        <div class="rw-bar">
          <div class="rw-bar-top">
            <div class="rw-group">
              <select class="rw-select" data-rw="class" aria-label="选择班级">
                ${state.classes.map(c => `<option value="${esc(c.id)}" ${c.id === cls.id ? 'selected' : ''}>${esc(c.name)} (${c.students.length}人)</option>`).join('')}
              </select>
              <button type="button" class="rw-btn ${mode === 'random' ? 'active' : ''}" data-rw="mode-random">随机</button>
              <button type="button" class="rw-btn ${mode === 'sequential' ? 'active' : ''}" data-rw="mode-seq">按顺序</button>
            </div>
            <div class="rw-group">
              <span class="rw-progress">已点 ${pickedCount} / 共 ${activeStudents.length} 人</span>
              <a class="rw-btn" href="${esc(pickerHref)}">管理名单</a>
            </div>
          </div>
          <div class="rw-bar-main">
            <div class="rw-name-wrap">${displayHtml}</div>
            <div class="rw-group">
              <button type="button" class="rw-btn" data-rw="prev" ${mode !== 'sequential' || activeStudents.length === 0 ? 'disabled' : ''}>上一位</button>
              <button type="button" class="rw-btn primary" data-rw="next" ${cls.students.length === 0 || activeStudents.length === 0 ? 'disabled' : ''}>点名 / 下一位 (空格)</button>
              <button type="button" class="rw-btn" data-rw="absent" ${!currentStudent ? 'disabled' : ''}>缺席并下一位</button>
            </div>
          </div>
          <div class="rw-note">名单仅保存在本机浏览器，不会上传。</div>
        </div>
      `;
    }

    container.addEventListener('change', (e) => {
      if (e.target.matches('[data-rw="class"]')) R.setActiveClass(e.target.value);
    });

    container.addEventListener('click', (e) => {
      const act = e.target.closest('[data-rw]')?.dataset.rw;
      if (!act) return;
      if (act === 'mode-random') R.setMode('random');
      else if (act === 'mode-seq') R.setMode('sequential');
      else if (act === 'next') {
        rollAndPick(
          R,
          () => container.querySelector('#rwBarName'),
          n => n,
          container.querySelector('[data-rw="next"]'),
          () => {
            if (confirm('本轮已全部点完，是否重新开始一轮？')) { R.resetRound(); R.pickNext(); }
          }
        );
      } else if (act === 'prev') R.pickPrev();
      else if (act === 'absent') {
        const res = R.markAbsentAndNext();
        if (!res.ok && res.status === 'round_done') {
          if (confirm('本轮剩余学生已全部点完，是否重新开始一轮？')) { R.resetRound(); R.pickNext(); }
        }
      } else if (act === 'reset') R.resetRound();
      else if (act === 'clear-absent') R.clearAllAbsent();
    });

    R.subscribe(render);
    render();
  }

  function mountCompact(container, opts = {}) {
    if (!container || !global.TangogoRoster) return;
    ensureWidgetStyles();
    const R = global.TangogoRoster;
    const pickerHref = opts.pickerHref || './picker.html';
    let popOpen = false;

    function render() {
      const snap = R.getSnapshot();
      const { state, cls, mode, activeStudents, currentStudent, status } = snap;
      const hasStudents = cls.students.length > 0 && activeStudents.length > 0;
      let label = '点名：暂无名单';
      if (status === 'all_absent') label = '点名：全员缺席';
      else if (currentStudent) label = `点名：${currentStudent.name}`;
      else if (hasStudents) label = '点名：点击抽取';

      container.innerHTML = `
        <div class="rw-compact">
          <button type="button" class="rw-compact-name ${currentStudent ? '' : 'is-empty'}" data-rwc="toggle" title="点击展开点名控制">${esc(label)}</button>
          <button type="button" class="rw-btn primary" data-rwc="next" ${!hasStudents ? 'disabled' : ''}>下一位 (N)</button>
          <div class="rw-popover ${popOpen ? '' : 'hidden'}">
            <select class="rw-select" data-rwc="class">
              ${state.classes.map(c => `<option value="${esc(c.id)}" ${c.id === cls.id ? 'selected' : ''}>${esc(c.name)} (${c.students.length}人)</option>`).join('')}
            </select>
            <div class="rw-pop-row">
              <button type="button" class="rw-btn" data-rwc="prev" ${mode !== 'sequential' || !hasStudents ? 'disabled' : ''}>上一位</button>
              <button type="button" class="rw-btn" data-rwc="absent" ${!currentStudent ? 'disabled' : ''}>缺席并下一位</button>
            </div>
            <div class="rw-pop-row">
              <button type="button" class="rw-btn ${mode === 'random' ? 'active' : ''}" data-rwc="mode-random">随机</button>
              <button type="button" class="rw-btn ${mode === 'sequential' ? 'active' : ''}" data-rwc="mode-seq">按顺序</button>
              <a class="rw-btn" href="${esc(pickerHref)}">管理名单</a>
            </div>
          </div>
        </div>
      `;
    }

    container.addEventListener('change', (e) => {
      if (e.target.matches('[data-rwc="class"]')) R.setActiveClass(e.target.value);
    });

    container.addEventListener('click', (e) => {
      const act = e.target.closest('[data-rwc]')?.dataset.rwc;
      if (!act) return;
      if (act === 'toggle') { popOpen = !popOpen; render(); }
      else if (act === 'next') {
        rollAndPick(
          R,
          () => container.querySelector('.rw-compact-name'),
          n => `点名：${n}`,
          container.querySelector('[data-rwc="next"]'),
          () => {
            if (confirm('本轮已全部点完，是否重新开始一轮？')) { R.resetRound(); R.pickNext(); }
          }
        );
      } else if (act === 'prev') R.pickPrev();
      else if (act === 'absent') {
        const res = R.markAbsentAndNext();
        if (!res.ok && res.status === 'round_done') {
          if (confirm('本轮剩余学生已全部点完，是否重新开始一轮？')) { R.resetRound(); R.pickNext(); }
        }
      } else if (act === 'mode-random') R.setMode('random');
      else if (act === 'mode-seq') R.setMode('sequential');
    });

    document.addEventListener('click', (e) => {
      if (popOpen && !container.contains(e.target)) {
        popOpen = false;
        render();
      }
    });

    R.subscribe(render);
    render();
  }

  global.TangogoRosterWidget = { mountFullBar, mountCompact };
})(window);
