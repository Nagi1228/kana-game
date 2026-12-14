/**
 * Tangogo 课堂工具共用名单与点名引擎（P74b）
 * - 挂到 window.TangogoRoster
 * - 仅存本机 localStorage（tangogo_classroom_roster_v2），永不上传
 * - 支持多标签页 storage 事件同步
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'tangogo_classroom_roster_v2';
  const LEGACY_KEY = 'tangogo_classroom_picker_v1';

  const CIRCLED_DIGITS = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  const FULLWIDTH_DIGIT_MAP = { '０':'0','１':'1','２':'2','３':'3','４':'4','５':'5','６':'6','７':'7','８':'8','９':'9' };

  function normalizeDigits(s) {
    return String(s || '').replace(/[０-９]/g, ch => FULLWIDTH_DIGIT_MAP[ch] || ch);
  }

  function cleanStudentName(raw) {
    let s = String(raw || '').replace(/[\u3000\s]+/g, ' ').trim();
    if (!s) return '';
    // Repeatedly strip leading numbering patterns
    for (let i = 0; i < 3; i++) {
      const prev = s;
      // Circled numbers at start
      if (CIRCLED_DIGITS.includes(s[0])) {
        s = s.slice(1).replace(/^[\s.、．,，:：)）\]】]+/, '').trim();
        continue;
      }
      const norm = normalizeDigits(s);
      // Match (1), （1）, [1], 【1】, 1., 1、, 1), 01 张三, 1，张三, 1.张三
      const m = /^(?:[\(\（\[\【]\s*\d{1,4}\s*[\)\）\]】]\s*|\d{1,4}\s*[.、．,，:：)）\]】]\s*|\d{1,4}\s+)(.+)$/.exec(norm);
      if (m && m[1]) {
        // Slice original string by matched prefix length to preserve original characters in name
        const prefixLen = norm.length - m[1].length;
        s = s.slice(prefixLen).trim();
      } else if (/^\d+$/.test(norm)) {
        // Pure digits only
        s = '';
      }
      if (s === prev) break;
    }
    return s.trim();
  }

  function splitCsvRow(line) {
    const out = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQ) {
        if (ch === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++; }
          else inQ = false;
        } else cur += ch;
      } else {
        if (ch === '"') inQ = true;
        else if (ch === ',') { out.push(cur); cur = ''; }
        else cur += ch;
      }
    }
    out.push(cur);
    return out;
  }

  function isDigitsOnly(str) {
    const n = normalizeDigits(String(str || '').trim());
    return n !== '' && /^\d+$/.test(n);
  }

  function parseRosterInput(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return { names: [], strippedCount: 0, dupCount: 0, headerSkipped: false };

    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const hasTab = lines.some(l => l.includes('\t'));
    const hasComma = !hasTab && lines.some(l => l.includes(','));

    let rawCandidates = [];
    let headerSkipped = false;

    if (hasTab || hasComma) {
      const rows = lines.map(l => hasTab ? l.split('\t').map(c => c.trim()) : splitCsvRow(l).map(c => c.replace(/^["']|["']$/g, '').trim()));
      const firstRow = rows[0] || [];
      const headerRe = /^(序号|编号|no\.?|id|学号|姓名|名字|name|学生姓名)$/i;
      const nameHeaderRe = /^(姓名|名字|name|学生姓名)$/i;
      const isHeader = firstRow.some(cell => headerRe.test(cell.trim()));

      let colIdx = -1;
      const startRow = isHeader ? 1 : 0;
      if (isHeader) {
        headerSkipped = true;
        colIdx = firstRow.findIndex(cell => nameHeaderRe.test(cell.trim()));
      }

      const dataRows = rows.slice(startRow);
      if (colIdx === -1) {
        // Pick first column that is NOT all-digits (skip index & 6+ digit student IDs)
        const maxCols = Math.max(...dataRows.map(r => r.length), 1);
        for (let c = 0; c < maxCols; c++) {
          const vals = dataRows.map(r => (r[c] || '').trim()).filter(Boolean);
          if (vals.length === 0) continue;
          const allNumeric = vals.every(v => isDigitsOnly(v));
          if (!allNumeric) {
            colIdx = c;
            break;
          }
        }
        if (colIdx === -1) colIdx = 0;
      }

      rawCandidates = dataRows.map(r => (r[colIdx] || '').trim()).filter(Boolean);
    } else {
      rawCandidates = text.split(/[\r\n,，、]+/).map(s => s.trim()).filter(Boolean);
    }

    const seen = new Set();
    const names = [];
    let strippedCount = 0;
    let dupCount = 0;

    for (const raw of rawCandidates) {
      const cleaned = cleanStudentName(raw);
      if (!cleaned) {
        if (raw) strippedCount++;
        continue;
      }
      if (cleaned !== raw.trim()) strippedCount++;
      if (seen.has(cleaned)) {
        dupCount++;
        continue;
      }
      seen.add(cleaned);
      names.push(cleaned);
    }

    return { names, strippedCount, dupCount, headerSkipped };
  }

  function makeEmptyClass(id, name) {
    return {
      id: id || ('cls_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)),
      name: name || '默认班级',
      students: [],
      pickedIds: [],
      absentIds: [],
      seqIndex: -1,
      currentStudentId: null
    };
  }

  function sanitizeState(rawState) {
    let strippedCount = 0;
    let dupCount = 0;
    const classes = Array.isArray(rawState?.classes) && rawState.classes.length > 0
      ? rawState.classes
      : [makeEmptyClass('cls_default', '默认班级')];

    const normalizedClasses = classes.map(cls => {
      const seen = new Set();
      const idRemap = new Map();
      const cleanedStudents = [];
      for (const st of (cls.students || [])) {
        const rawName = String(st?.name || '').trim();
        const cleaned = cleanStudentName(rawName);
        if (!cleaned) {
          if (rawName) strippedCount++;
          continue;
        }
        if (cleaned !== rawName) strippedCount++;
        if (seen.has(cleaned)) {
          dupCount++;
          const kept = cleanedStudents.find(x => x.name === cleaned);
          if (st.id && kept) idRemap.set(st.id, kept.id);
          continue;
        }
        seen.add(cleaned);
        const sid = st.id || ('s_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7));
        cleanedStudents.push({ id: sid, name: cleaned });
        idRemap.set(sid, sid);
      }

      const validIds = new Set(cleanedStudents.map(s => s.id));
      const mapIds = (arr) => [...new Set((arr || []).map(id => idRemap.get(id) || id).filter(id => validIds.has(id)))];
      const curId = cls.currentStudentId ? (idRemap.get(cls.currentStudentId) || cls.currentStudentId) : null;

      return {
        id: cls.id || makeEmptyClass().id,
        name: String(cls.name || '默认班级').trim() || '默认班级',
        students: cleanedStudents,
        pickedIds: mapIds(cls.pickedIds),
        absentIds: mapIds(cls.absentIds),
        seqIndex: Number.isInteger(cls.seqIndex) ? cls.seqIndex : -1,
        currentStudentId: validIds.has(curId) ? curId : null
      };
    });

    const activeId = normalizedClasses.some(c => c.id === rawState?.activeClassId)
      ? rawState.activeClassId
      : normalizedClasses[0].id;
    const mode = ['random', 'sequential', 'random_repeat'].includes(rawState?.mode) ? rawState.mode : 'random';

    return {
      state: { activeClassId: activeId, mode, classes: normalizedClasses },
      migrationSummary: { strippedCount, dupCount }
    };
  }

  function loadInitialState() {
    let rawObj = null;
    let fromLegacy = false;
    try {
      const v2 = global.localStorage.getItem(STORAGE_KEY);
      if (v2) rawObj = JSON.parse(v2);
      else {
        const v1 = global.localStorage.getItem(LEGACY_KEY);
        if (v1) {
          rawObj = JSON.parse(v1);
          fromLegacy = true;
        }
      }
    } catch (e) {}

    const { state, migrationSummary } = sanitizeState(rawObj);
    if (fromLegacy || migrationSummary.strippedCount > 0 || migrationSummary.dupCount > 0) {
      try { global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
    }
    return { state, migrationSummary };
  }

  const init = loadInitialState();
  let state = init.state;
  let migrationNotice = (init.migrationSummary.strippedCount > 0 || init.migrationSummary.dupCount > 0)
    ? init.migrationSummary
    : null;
  const listeners = new Set();

  function emit() {
    listeners.forEach(fn => {
      try { fn(getSnapshot()); } catch (e) {}
    });
  }

  function save() {
    try { global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
    emit();
  }

  global.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY && e.newValue) {
      try {
        state = sanitizeState(JSON.parse(e.newValue)).state;
        emit();
      } catch (err) {}
    }
  });

  function getActiveClass() {
    return state.classes.find(c => c.id === state.activeClassId) || state.classes[0];
  }

  function getSnapshot() {
    const cls = getActiveClass();
    const absentSet = new Set(cls.absentIds);
    const pickedSet = new Set(cls.pickedIds);
    const activeStudents = cls.students.filter(s => !absentSet.has(s.id));
    const remaining = activeStudents.filter(s => !pickedSet.has(s.id));
    const currentStudent = cls.students.find(s => s.id === cls.currentStudentId) || null;

    let status = 'ready';
    if (cls.students.length === 0) status = 'empty';
    else if (activeStudents.length === 0) status = 'all_absent';
    else if (state.mode === 'random' && remaining.length === 0) status = 'round_done';

    return {
      state,
      cls,
      mode: state.mode,
      activeStudents,
      remaining,
      pickedSet,
      absentSet,
      currentStudent,
      status,
      migrationNotice
    };
  }

  function consumeMigrationNotice() {
    const n = migrationNotice;
    migrationNotice = null;
    return n;
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function setActiveClass(id) {
    if (state.classes.some(c => c.id === id)) {
      state.activeClassId = id;
      save();
    }
  }

  function setMode(mode) {
    if (['random', 'sequential', 'random_repeat'].includes(mode)) {
      state.mode = mode;
      save();
    }
  }

  function createClass(name) {
    const n = String(name || '').trim();
    if (!n) return null;
    const c = makeEmptyClass(null, n);
    state.classes.push(c);
    state.activeClassId = c.id;
    save();
    return c;
  }

  function renameActiveClass(name) {
    const n = String(name || '').trim();
    if (!n) return false;
    getActiveClass().name = n;
    save();
    return true;
  }

  function deleteActiveClass() {
    if (state.classes.length <= 1) return false;
    const cls = getActiveClass();
    state.classes = state.classes.filter(c => c.id !== cls.id);
    state.activeClassId = state.classes[0].id;
    save();
    return true;
  }

  function addStudents(names) {
    const cls = getActiveClass();
    const existing = new Set(cls.students.map(s => s.name));
    let added = 0, stripped = 0, dup = 0;
    for (const raw of names) {
      const cleaned = cleanStudentName(raw);
      if (!cleaned) { if (String(raw || '').trim()) stripped++; continue; }
      if (cleaned !== String(raw || '').trim()) stripped++;
      if (existing.has(cleaned)) { dup++; continue; }
      cls.students.push({
        id: 's_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        name: cleaned
      });
      existing.add(cleaned);
      added++;
    }
    save();
    return { added, stripped, dup };
  }

  function removeStudent(id) {
    const cls = getActiveClass();
    cls.students = cls.students.filter(s => s.id !== id);
    cls.pickedIds = cls.pickedIds.filter(x => x !== id);
    cls.absentIds = cls.absentIds.filter(x => x !== id);
    if (cls.currentStudentId === id) cls.currentStudentId = null;
    save();
  }

  function clearRoster() {
    const cls = getActiveClass();
    cls.students = [];
    cls.pickedIds = [];
    cls.absentIds = [];
    cls.seqIndex = -1;
    cls.currentStudentId = null;
    save();
  }

  function toggleAbsent(id) {
    const cls = getActiveClass();
    if (cls.absentIds.includes(id)) {
      cls.absentIds = cls.absentIds.filter(x => x !== id);
    } else {
      cls.absentIds.push(id);
      cls.pickedIds = cls.pickedIds.filter(x => x !== id);
      if (cls.currentStudentId === id) cls.currentStudentId = null;
    }
    save();
  }

  function resetRound() {
    const cls = getActiveClass();
    cls.pickedIds = [];
    cls.seqIndex = -1;
    cls.currentStudentId = null;
    save();
  }

  function clearAllAbsent() {
    const cls = getActiveClass();
    cls.absentIds = [];
    save();
  }

  function pickNext() {
    const snap = getSnapshot();
    const { cls, mode, activeStudents, remaining } = snap;
    if (cls.students.length === 0) return { ok: false, status: 'empty' };
    if (activeStudents.length === 0) return { ok: false, status: 'all_absent' };

    let chosen = null;
    if (mode === 'sequential') {
      const curIdx = cls.currentStudentId ? activeStudents.findIndex(s => s.id === cls.currentStudentId) : -1;
      const nextIdx = (curIdx + 1) % activeStudents.length;
      chosen = activeStudents[nextIdx];
      cls.seqIndex = nextIdx;
    } else if (mode === 'random_repeat') {
      chosen = activeStudents[Math.floor(Math.random() * activeStudents.length)];
    } else {
      if (remaining.length === 0) return { ok: false, status: 'round_done' };
      chosen = remaining[Math.floor(Math.random() * remaining.length)];
    }

    if (!cls.pickedIds.includes(chosen.id)) cls.pickedIds.push(chosen.id);
    cls.currentStudentId = chosen.id;
    save();
    return { ok: true, status: 'picked', student: chosen, activeStudents };
  }

  function pickPrev() {
    const snap = getSnapshot();
    const { cls, activeStudents } = snap;
    if (activeStudents.length === 0) return { ok: false, status: 'all_absent' };
    const curIdx = cls.currentStudentId ? activeStudents.findIndex(s => s.id === cls.currentStudentId) : 0;
    const prevIdx = (curIdx - 1 + activeStudents.length) % activeStudents.length;
    const chosen = activeStudents[prevIdx];
    cls.seqIndex = prevIdx;
    cls.currentStudentId = chosen.id;
    if (!cls.pickedIds.includes(chosen.id)) cls.pickedIds.push(chosen.id);
    save();
    return { ok: true, status: 'picked', student: chosen };
  }

  function markAbsentAndNext() {
    const cls = getActiveClass();
    if (cls.currentStudentId) {
      if (!cls.absentIds.includes(cls.currentStudentId)) cls.absentIds.push(cls.currentStudentId);
      cls.pickedIds = cls.pickedIds.filter(x => x !== cls.currentStudentId);
      cls.currentStudentId = null;
      save();
    }
    return pickNext();
  }

  global.TangogoRoster = {
    cleanStudentName,
    parseRosterInput,
    getSnapshot,
    consumeMigrationNotice,
    subscribe,
    setActiveClass,
    setMode,
    createClass,
    renameActiveClass,
    deleteActiveClass,
    addStudents,
    removeStudent,
    clearRoster,
    toggleAbsent,
    clearAllAbsent,
    resetRound,
    pickNext,
    pickPrev,
    markAbsentAndNext
  };
})(window);
