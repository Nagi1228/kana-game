(function () {
  'use strict';

  const SUPABASE_URL = 'https://zbfjbtzvnhmfzyvooact.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_AP0YnQLgzmB3d63_4zbpjg_vHeTyo8Z';
  const SHARE_BASE_URL = (location.hostname === '127.0.0.1' || location.hostname === 'localhost')
    ? `${location.origin}/homework/?t=`
    : 'https://tangogo.online/homework/?t=';

  const fetchOpts = window.TangogoResilientFetch
    ? { global: { fetch: window.TangogoResilientFetch } }
    : undefined;
  const sbClient = window.supabase
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, fetchOpts)
    : null;

  const UNIT_SIZE_BY_GRADE = {
    jlpt_n3: 10, jlpt_n2: 10, jlpt_n1: 10,
    jlpt_n5: 5, jlpt_n4: 5,
    pep_jr_7: 3, pep_jr_8: 3, pep_jr_9: 3,
    std_beg_1: 4, std_beg_2: 4,
    std_int_1: 4, std_int_2: 4,
    pep_sr_elec: 4,
    newera_1: 6, newera_2: 6
  };
  const DEFAULT_UNIT_SIZE = 5;

  function makeLessons(prefix, count, startNo = 1) {
    return Array.from({ length: count }, (_, i) => ({
      id: `${prefix}_l${i + 1}`,
      name: `第${startNo + i}课`
    }));
  }

  const CURRICULUM = [
    {
      id: 'std_beg', name: '新版标准日本语初级',
      children: [
        { id: 'std_beg_1', name: '初级上册', lessons: makeLessons('std_beg_1', 24) },
        { id: 'std_beg_2', name: '初级下册', lessons: makeLessons('std_beg_2', 24, 25) }
      ]
    },
    {
      id: 'std_int', name: '新版标准日本语中级',
      children: [
        { id: 'std_int_1', name: '中级上册', lessons: makeLessons('std_int_1', 16) },
        { id: 'std_int_2', name: '中级下册', lessons: makeLessons('std_int_2', 16, 17) }
      ]
    },
    {
      id: 'pep_jr', name: '人教版初中日语（新）',
      children: [
        {
          id: 'pep_jr_7', name: '七年级',
          lessons: [
            { id: 'pep_jr_7_intro1', name: '入门单元 第1课' },
            { id: 'pep_jr_7_intro2', name: '入门单元 第2课' },
            { id: 'pep_jr_7_intro3', name: '入门单元 第3课' },
            ...makeLessons('pep_jr_7', 12)
          ]
        },
        { id: 'pep_jr_8', name: '八年级', lessons: makeLessons('pep_jr_8', 12) },
        { id: 'pep_jr_9', name: '九年级', lessons: makeLessons('pep_jr_9', 12) }
      ]
    },
    {
      id: 'pep_sr', name: '人教版高中日语',
      children: [
        {
          id: 'pep_sr_req', name: '必修', isVirtual: true,
          parts: [
            { id: 'pep_sr_b1', name: '必修一', lessons: makeLessons('pep_sr_b1', 4) },
            { id: 'pep_sr_b2', name: '必修二', lessons: makeLessons('pep_sr_b2', 4, 5) },
            { id: 'pep_sr_b3', name: '必修三', lessons: makeLessons('pep_sr_b3', 4, 9) }
          ]
        },
        {
          id: 'pep_sr_elec', name: '选择性必修', isVirtual: true,
          parts: [
            { id: 'pep_sr_e1', name: '选择性必修一', lessons: makeLessons('pep_sr_e1', 8) },
            { id: 'pep_sr_e2', name: '选择性必修二', lessons: makeLessons('pep_sr_e2', 8, 9) }
          ]
        }
      ]
    },
    {
      id: 'newera', name: '新时代大学日语',
      children: [
        { id: 'newera_1', name: '第1册', lessons: makeLessons('newera_1', 16, 3) },
        { id: 'newera_2', name: '第2册', lessons: makeLessons('newera_2', 18) }
      ]
    },
    {
      id: 'jlpt', name: 'JLPT',
      children: [
        { id: 'jlpt_n5', name: 'N5', lessons: makeLessons('jlpt_n5', 25) },
        { id: 'jlpt_n4', name: 'N4', lessons: makeLessons('jlpt_n4', 23) },
        { id: 'jlpt_n3', name: 'N3', lessons: makeLessons('jlpt_n3', 31) },
        { id: 'jlpt_n2', name: 'N2', lessons: makeLessons('jlpt_n2', 37) },
        { id: 'jlpt_n1', name: 'N1', lessons: makeLessons('jlpt_n1', 61) }
      ]
    }
  ];

  // State
  let currentUser = null;
  let teacherInfo = null;
  let planLimits = null;
  let classes = [];
  let selectedClassId = null;
  let classStudents = [];
  let pendingImportNames = [];
  let assignments = [];
  let selectedAssignmentId = null;
  let currentResults = [];
  let currentMissedWords = [];
  let scopeUnitGroups = [];
  let previewSeq = 0;
  let pinStatusMap = new Map();
  let issuedPinsList = [];
  let pendingAssignArgs = null;

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }
  function clearNode(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  let toastTimer = null;
  function showToast(msg) {
    const box = $('toast');
    box.textContent = String(msg || '');
    box.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.add('hidden'), 2800);
  }

  function friendlyErr(err, fallback) {
    const msg = (err && err.message) ? String(err.message) : '';
    if (!msg) return fallback || '操作失败，请稍后重试';
    if (msg.includes('uq_class_students_active_name') || msg.toLowerCase().includes('duplicate key')) {
      return '该班级已有同名在班学生，请改名后再保存';
    }
    if ((err && err.code === '42501') || msg.toLowerCase().includes('permission denied') || msg.toLowerCase().includes('row-level security')) {
      return '无权限';
    }
    if (/[\u4e00-\u9fa5]/.test(msg)) return msg;
    if (msg.toLowerCase().includes('fetch') || msg.toLowerCase().includes('network')) {
      return '网络连接较慢或中断，请稍后重试';
    }
    return fallback ? `${fallback}（${msg}）` : msg;
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`已复制${label || ''}`);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(`已复制${label || ''}`);
    }
  }

  // Beijing Time (UTC+8) helpers
  function pad2(n) { return String(n).padStart(2, '0'); }
  function toBeijingInputValue(date) {
    const utcMs = date.getTime() + date.getTimezoneOffset() * 60000;
    const bj = new Date(utcMs + 8 * 3600000);
    return `${bj.getFullYear()}-${pad2(bj.getMonth() + 1)}-${pad2(bj.getDate())}T${pad2(bj.getHours())}:${pad2(bj.getMinutes())}`;
  }
  function defaultTomorrow22Beijing() {
    const now = new Date();
    const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
    const bj = new Date(utcMs + 8 * 3600000 + 24 * 3600000);
    return `${bj.getFullYear()}-${pad2(bj.getMonth() + 1)}-${pad2(bj.getDate())}T22:00`;
  }
  function beijingInputToIso(val) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(val || ''))) return null;
    return `${val}:00+08:00`;
  }
  function formatBeijingTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const utcMs = d.getTime() + d.getTimezoneOffset() * 60000;
    const bj = new Date(utcMs + 8 * 3600000);
    return `${bj.getFullYear()}-${pad2(bj.getMonth() + 1)}-${pad2(bj.getDate())} ${pad2(bj.getHours())}:${pad2(bj.getMinutes())}`;
  }
  function formatDuration(ms) {
    if (ms === null || ms === undefined) return '—';
    const sec = Math.max(0, Math.round(Number(ms) / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${pad2(s)}`;
  }

  // Theme toggle
  $('themeBtn').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('kana-theme', next); } catch (e) {}
  });

  // Tabs
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
      $('tabClasses').classList.toggle('hidden', tab !== 'classes');
      $('tabAssign').classList.toggle('hidden', tab !== 'assign');
      $('tabResults').classList.toggle('hidden', tab !== 'results');
      if (tab === 'results') loadAssignments();
      if (tab === 'assign') refreshAssignClassOptions();
    });
  });

  // Auth & teacher guard
  async function initAuth() {
    if (!sbClient) {
      showGate('无法连接服务', '核心脚本未加载成功，请刷新页面重试。');
      return;
    }
    try {
      const { data: { session }, error: sessErr } = await sbClient.auth.getSession();
      if (sessErr) throw sessErr;
      if (!session || !session.user) {
        showGate('请先登录教师账号', '请先在首页登录您的 Tangogo 账号，再回到本页管理班级与作业。', true);
        return;
      }
      currentUser = session.user;

      const { data: tRow, error: tErr } = await sbClient
        .from('teachers')
        .select('user_id, plan, created_at')
        .eq('user_id', currentUser.id)
        .maybeSingle();
      if (tErr) throw tErr;
      if (!tRow) {
        showGate('当前账号未开通教师权限', '如需开通班级打卡教师权限，请联系管理员在后台登记您的账号。', true);
        return;
      }
      teacherInfo = tRow;

      const { data: plRow } = await sbClient
        .from('plan_limits')
        .select('plan, max_classes, max_students_per_class, max_assignments_per_month')
        .eq('plan', teacherInfo.plan)
        .maybeSingle();
      planLimits = plRow || { plan: 'free', max_classes: 2, max_students_per_class: 40, max_assignments_per_month: 20 };

      $('planPill').textContent = `套餐：${planLimits.plan}（${planLimits.max_classes}班 / ${planLimits.max_students_per_class}人 / 月${planLimits.max_assignments_per_month}次）`;
      $('planPill').classList.remove('hidden');
      $('authGate').classList.add('hidden');
      $('teacherApp').classList.remove('hidden');

      initScopeSelectors();
      $('assignDeadlineInput').value = defaultTomorrow22Beijing();
      await loadClasses();
      await loadAssignments();
    } catch (e) {
      showGate('登录验证失败', friendlyErr(e, '请检查网络后刷新重试'), true);
    }
  }

  function showGate(title, desc, showHomeLink) {
    $('gateTitle').textContent = title;
    $('gateDesc').textContent = desc;
    const actions = $('gateActions');
    clearNode(actions);
    if (showHomeLink) {
      const a = el('a', 'btn btn-primary', '去首页登录');
      a.href = '../index.html';
      actions.appendChild(a);
    }
    const retry = el('button', 'btn', '重新检测');
    retry.type = 'button';
    retry.addEventListener('click', () => location.reload());
    actions.appendChild(retry);
  }

  // ---- Tab 1: Classes & Students ----
  async function loadClasses() {
    const { data, error } = await sbClient
      .from('classes')
      .select('id, name, require_pin, created_at')
      .eq('teacher_id', currentUser.id)
      .order('created_at', { ascending: true });
    if (error) {
      showToast(friendlyErr(error, '加载班级失败'));
      return;
    }
    classes = data || [];
    $('classQuotaHint').textContent = `${classes.length} / ${planLimits.max_classes} 班`;
    renderClassList();
    refreshAssignClassOptions();

    if (classes.length > 0) {
      if (!selectedClassId || !classes.some(c => c.id === selectedClassId)) {
        selectedClassId = classes[0].id;
      }
      await selectClass(selectedClassId);
    } else {
      selectedClassId = null;
      $('selectedClassTitle').textContent = '请先新建一个班级';
      $('classDetailArea').classList.add('hidden');
    }
  }

  function renderClassList() {
    const list = $('classList');
    clearNode(list);
    if (classes.length === 0) {
      list.appendChild(el('p', 'muted small', '暂无班级，请在上方输入班级名称创建。'));
      return;
    }
    classes.forEach(cls => {
      const btn = el('button', 'class-item' + (cls.id === selectedClassId ? ' active' : ''));
      btn.type = 'button';
      const left = el('div', 'row', '');
      left.appendChild(el('span', 'class-item-name', cls.name));
      const pinTag = el('span', 'badge ' + (cls.require_pin ? 'badge-open' : 'badge-muted'), cls.require_pin ? '需个人码' : '免码');
      left.appendChild(pinTag);
      btn.appendChild(left);
      btn.appendChild(el('span', 'muted small', '管理 →'));
      btn.addEventListener('click', () => selectClass(cls.id));
      list.appendChild(btn);
    });
  }

  $('createClassBtn').addEventListener('click', async () => {
    const name = $('newClassName').value.trim();
    if (!name) { showToast('请输入班级名称'); return; }
    $('createClassBtn').disabled = true;
    try {
      const { data, error } = await sbClient
        .from('classes')
        .insert({ teacher_id: currentUser.id, name })
        .select('id, name, require_pin')
        .single();
      if (error) throw error;
      $('newClassName').value = '';
      selectedClassId = data.id;
      showToast('班级已创建');
      await loadClasses();
    } catch (e) {
      showToast(friendlyErr(e, '创建班级失败'));
    } finally {
      $('createClassBtn').disabled = false;
    }
  });

  async function selectClass(classId) {
    selectedClassId = classId;
    renderClassList();
    const cls = classes.find(c => c.id === classId);
    $('selectedClassTitle').textContent = cls ? cls.name : '班级名单';
    $('requirePinToggle').checked = !!(cls && cls.require_pin);
    $('classDetailArea').classList.remove('hidden');
    $('importPreviewBox').classList.add('hidden');
    pendingImportNames = [];
    await loadClassStudents(classId);
  }

  async function loadClassStudents(classId) {
    const [stuResp, pinResp] = await Promise.all([
      sbClient
        .from('class_students')
        .select('id, display_name, sort_order, active')
        .eq('class_id', classId)
        .order('sort_order', { ascending: true })
        .order('display_name', { ascending: true }),
      sbClient.rpc('get_class_pin_status', { p_class_id: classId })
    ]);
    if (stuResp.error) {
      showToast(friendlyErr(stuResp.error, '加载学生名单失败'));
      return;
    }
    classStudents = stuResp.data || [];
    pinStatusMap = new Map();
    if (!pinResp.error && Array.isArray(pinResp.data)) {
      pinResp.data.forEach(p => {
        pinStatusMap.set(p.student_id, p);
      });
    }
    renderStudents();
  }

  function renderStudents() {
    const cls = classes.find(c => c.id === selectedClassId);
    const reqPin = !!(cls && cls.require_pin);
    const active = classStudents.filter(s => s.active);
    const inactive = classStudents.filter(s => !s.active);
    $('activeStudentCount').textContent = String(active.length);
    $('inactiveStudentCount').textContent = String(inactive.length);
    $('studentQuotaHint').textContent = `总名单 ${classStudents.length} / ${planLimits.max_students_per_class} 人`;

    let missingCnt = 0;
    let lockedCnt = 0;
    active.forEach(s => {
      const st = pinStatusMap.get(s.id);
      if (!st || !st.has_pin) missingCnt++;
      else if (st.locked) lockedCnt++;
    });
    if (!reqPin) {
      $('pinSummaryHint').textContent = '当前未启用个人码';
    } else if (active.length === 0) {
      $('pinSummaryHint').textContent = '暂无在班学生';
    } else {
      $('pinSummaryHint').textContent = `在班 ${active.length} 人 · 未发码 ${missingCnt} · 已锁定 ${lockedCnt}`;
    }

    const activeList = $('activeStudentList');
    clearNode(activeList);
    if (active.length === 0) {
      activeList.appendChild(el('p', 'muted small', '暂无在班学生，可在上方批量导入。'));
    } else {
      active.forEach((stu, idx) => {
        const row = el('div', 'student-row');
        const left = el('div', 'row', '');
        left.appendChild(el('span', 'student-name', `${idx + 1}. ${stu.display_name}`));
        const st = pinStatusMap.get(stu.id);
        if (st && st.locked) {
          left.appendChild(el('span', 'badge badge-revoked', '已锁定'));
        } else if (st && st.has_pin) {
          left.appendChild(el('span', 'badge badge-open', '已发码'));
        } else {
          left.appendChild(el('span', 'badge badge-muted', '未发码'));
        }
        row.appendChild(left);

        const acts = el('div', 'student-actions');

        const resetPinBtn = el('button', (st && st.locked) ? 'btn btn-danger btn-sm' : 'btn btn-sm', '重置码');
        resetPinBtn.type = 'button';
        resetPinBtn.addEventListener('click', () => resetSingleStudentPin(stu));

        const upBtn = el('button', 'btn btn-sm', '上移');
        upBtn.type = 'button';
        upBtn.disabled = idx === 0;
        upBtn.addEventListener('click', () => swapStudentOrder(active[idx - 1], stu));

        const downBtn = el('button', 'btn btn-sm', '下移');
        downBtn.type = 'button';
        downBtn.disabled = idx === active.length - 1;
        downBtn.addEventListener('click', () => swapStudentOrder(stu, active[idx + 1]));

        const renameBtn = el('button', 'btn btn-sm', '改名');
        renameBtn.type = 'button';
        renameBtn.addEventListener('click', () => renameStudent(stu));

        const stopBtn = el('button', 'btn btn-danger btn-sm', '停用');
        stopBtn.type = 'button';
        stopBtn.addEventListener('click', () => toggleStudentActive(stu, false));

        acts.append(resetPinBtn, upBtn, downBtn, renameBtn, stopBtn);
        row.appendChild(acts);
        activeList.appendChild(row);
      });
    }

    $('inactiveSection').classList.toggle('hidden', inactive.length === 0);
    const inactiveList = $('inactiveStudentList');
    clearNode(inactiveList);
    inactive.forEach(stu => {
      const row = el('div', 'student-row');
      row.appendChild(el('span', 'muted', stu.display_name));
      const reBtn = el('button', 'btn btn-sm', '重新启用');
      reBtn.type = 'button';
      reBtn.addEventListener('click', () => toggleStudentActive(stu, true));
      row.appendChild(reBtn);
      inactiveList.appendChild(row);
    });
  }

  $('requirePinToggle').addEventListener('change', async () => {
    if (!selectedClassId) return;
    const nextVal = $('requirePinToggle').checked;
    if (!nextVal) {
      if (!confirm('关闭后，任何拿到链接的人都可以选择任意名字作答，确定关闭吗？')) {
        $('requirePinToggle').checked = true;
        return;
      }
    }
    $('requirePinToggle').disabled = true;
    try {
      const { error } = await sbClient
        .from('classes')
        .update({ require_pin: nextVal })
        .eq('id', selectedClassId);
      if (error) throw error;
      const cls = classes.find(c => c.id === selectedClassId);
      if (cls) cls.require_pin = nextVal;
      renderClassList();
      renderStudents();
      if (nextVal) {
        const active = classStudents.filter(s => s.active);
        const missingCnt = active.filter(s => {
          const st = pinStatusMap.get(s.id);
          return !st || !st.has_pin;
        }).length;
        if (missingCnt > 0) {
          showToast(`已开启个人码；有 ${missingCnt} 位学生还没有个人码，请先生成`);
        } else {
          showToast('已开启个人码');
        }
      } else {
        showToast('已关闭个人码');
      }
    } catch (e) {
      $('requirePinToggle').checked = !nextVal;
      showToast(friendlyErr(e, '更新个人码开关失败'));
    } finally {
      $('requirePinToggle').disabled = false;
    }
  });

  function openPinResultModal(rows) {
    issuedPinsList = Array.isArray(rows) ? rows.slice() : [];
    const tbody = $('pinResultTableBody');
    clearNode(tbody);
    issuedPinsList.forEach(item => {
      const tr = document.createElement('tr');
      tr.appendChild(el('td', '', item.display_name || ''));
      tr.appendChild(el('td', 'pin-code-cell', item.pin || ''));
      tbody.appendChild(tr);
    });
    $('pinResultModal').classList.remove('hidden');
  }

  $('closePinResultModalBtn').addEventListener('click', async () => {
    $('pinResultModal').classList.add('hidden');
    issuedPinsList = [];
    clearNode($('pinResultTableBody'));
    if (selectedClassId) await loadClassStudents(selectedClassId);
  });

  $('copyAllPinsBtn').addEventListener('click', () => {
    if (issuedPinsList.length === 0) return;
    const text = issuedPinsList.map(r => `${r.display_name}\t${r.pin}`).join('\n');
    copyText(text, '全部个人码');
  });

  $('downloadPinsCsvBtn').addEventListener('click', () => {
    if (issuedPinsList.length === 0) return;
    const cls = classes.find(c => c.id === selectedClassId);
    const clsName = (cls ? cls.name : '班级').replace(/[\\/:*?"<>|]/g, '_');
    const dateStr = toBeijingInputValue(new Date()).slice(0, 10);
    const esc = (v) => {
      let s = String(v !== null && v !== undefined ? v : '');
      if (/^[=+\-@]/.test(s)) s = "'" + s;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = [['名字', '个人码'].map(esc).join(',')];
    issuedPinsList.forEach(r => {
      const pinStr = String(r.pin !== null && r.pin !== undefined ? r.pin : '').trim();
      const pinCell = /^[0-9]{4}$/.test(pinStr) ? (`"=""${pinStr}"""`) : esc(pinStr);
      lines.push(`${esc(r.display_name)},${pinCell}`);
    });
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `个人码_${clsName}_${dateStr}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  });

  $('issueMissingPinsBtn').addEventListener('click', async () => {
    if (!selectedClassId) return;
    $('issueMissingPinsBtn').disabled = true;
    try {
      const { data, error } = await sbClient.rpc('issue_class_pins', {
        p_class_id: selectedClassId,
        p_mode: 'missing'
      });
      if (error) throw error;
      const rows = Array.isArray(data) ? data : [];
      if (rows.length === 0) {
        showToast('所有在班学生均已有个人码');
        return;
      }
      openPinResultModal(rows);
    } catch (e) {
      showToast(friendlyErr(e, '生成个人码失败'));
    } finally {
      $('issueMissingPinsBtn').disabled = false;
    }
  });

  $('issueAllPinsBtn').addEventListener('click', async () => {
    if (!selectedClassId) return;
    if (!confirm('确定要全班重新发码吗？所有学生原来的码立即作废！')) return;
    $('issueAllPinsBtn').disabled = true;
    try {
      const { data, error } = await sbClient.rpc('issue_class_pins', {
        p_class_id: selectedClassId,
        p_mode: 'all'
      });
      if (error) throw error;
      const rows = Array.isArray(data) ? data : [];
      if (rows.length === 0) {
        showToast('当前没有在班学生');
        return;
      }
      openPinResultModal(rows);
    } catch (e) {
      showToast(friendlyErr(e, '全班重新发码失败'));
    } finally {
      $('issueAllPinsBtn').disabled = false;
    }
  });

  async function resetSingleStudentPin(stu) {
    if (!confirm(`确定要重置学生「${stu.display_name}」的个人码吗？旧码将立即失效。`)) return;
    try {
      const { data, error } = await sbClient.rpc('reset_student_pin', { p_student_id: stu.id });
      if (error) throw error;
      openPinResultModal([{ display_name: stu.display_name, pin: data }]);
    } catch (e) {
      showToast(friendlyErr(e, '重置个人码失败'));
    }
  }

  async function swapStudentOrder(a, b) {
    const orderA = a.sort_order;
    const orderB = b.sort_order === a.sort_order ? a.sort_order + 1 : b.sort_order;
    const { error: e1 } = await sbClient.from('class_students').update({ sort_order: orderB }).eq('id', a.id);
    const { error: e2 } = await sbClient.from('class_students').update({ sort_order: orderA }).eq('id', b.id);
    if (e1 || e2) {
      showToast(friendlyErr(e1 || e2, '调整顺序失败'));
      return;
    }
    await loadClassStudents(selectedClassId);
  }

  async function renameStudent(stu) {
    const next = prompt('请输入新的学生显示名：', stu.display_name);
    if (next === null) return;
    const cleaned = window.TangogoRoster ? window.TangogoRoster.cleanStudentName(next) : next.trim();
    if (!cleaned) { showToast('姓名不能为空'); return; }
    if (cleaned === stu.display_name) return;
    const { error } = await sbClient.from('class_students').update({ display_name: cleaned }).eq('id', stu.id);
    if (error) {
      showToast(friendlyErr(error, '改名失败'));
      return;
    }
    showToast('已改名');
    await loadClassStudents(selectedClassId);
  }

  async function toggleStudentActive(stu, activeVal) {
    const { error } = await sbClient.from('class_students').update({ active: activeVal }).eq('id', stu.id);
    if (error) {
      showToast(friendlyErr(error, activeVal ? '重新启用失败' : '停用失败'));
      return;
    }
    showToast(activeVal ? '已重新启用' : '已停用（历史成绩保留）');
    await loadClassStudents(selectedClassId);
  }

  // Import preview & confirm (reuses classroom/roster.js)
  $('previewImportBtn').addEventListener('click', () => {
    const raw = $('pasteRosterInput').value;
    if (!raw.trim()) { showToast('请先粘贴学生名单'); return; }
    const parsed = window.TangogoRoster
      ? window.TangogoRoster.parseRosterInput(raw)
      : { names: raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean), strippedCount: 0, dupCount: 0 };
    if (parsed.names.length === 0) {
      showToast('未识别到有效学生姓名');
      return;
    }
    pendingImportNames = parsed.names.slice();
    renderImportPreview(parsed.strippedCount);
  });

  $('importLocalRosterBtn').addEventListener('click', () => {
    if (!window.TangogoRoster || typeof window.TangogoRoster.getSnapshot !== 'function') {
      showToast('未找到本机点名数据');
      return;
    }
    const snap = window.TangogoRoster.getSnapshot();
    const localClasses = (snap && snap.classes) ? snap.classes : [];
    const mount = $('localClassChoices');
    clearNode(mount);
    if (localClasses.length === 0) {
      mount.appendChild(el('p', 'muted small', '本机随机点名中暂无班级名单。'));
    } else {
      localClasses.forEach(lc => {
        const btn = el('button', 'class-item');
        btn.type = 'button';
        btn.appendChild(el('span', 'class-item-name', lc.name || '未命名班级'));
        btn.appendChild(el('span', 'muted small', `${(lc.students || []).length} 人`));
        btn.addEventListener('click', () => {
          const names = (lc.students || []).map(s => s.name).filter(Boolean);
          $('localImportModal').classList.add('hidden');
          if (names.length === 0) { showToast('该本机班级暂无学生'); return; }
          pendingImportNames = names;
          renderImportPreview(0);
        });
        mount.appendChild(btn);
      });
    }
    $('localImportModal').classList.remove('hidden');
  });

  $('closeLocalImportModalBtn').addEventListener('click', () => $('localImportModal').classList.add('hidden'));

  function renderImportPreview(strippedCount) {
    const box = $('importPreviewBox');
    const list = $('importPreviewList');
    box.classList.remove('hidden');
    clearNode(list);

    const existingActiveNames = new Set(classStudents.filter(s => s.active).map(s => s.display_name));
    const seenInBatch = new Map();
    pendingImportNames.forEach(n => seenInBatch.set(n, (seenInBatch.get(n) || 0) + 1));

    let dupWarnings = 0;
    pendingImportNames.forEach((name, idx) => {
      const row = el('div', 'preview-item');
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'input';
      input.maxLength = 60;
      input.value = name;
      input.addEventListener('input', () => {
        pendingImportNames[idx] = input.value.trim();
        updatePreviewTags();
      });

      const tag = el('span', 'dup-tag hidden', '');
      const delBtn = el('button', 'btn btn-sm', '移除');
      delBtn.type = 'button';
      delBtn.addEventListener('click', () => {
        pendingImportNames.splice(idx, 1);
        if (pendingImportNames.length === 0) {
          box.classList.add('hidden');
        } else {
          renderImportPreview(strippedCount);
        }
      });

      row.append(input, tag, delBtn);
      list.appendChild(row);
    });

    function updatePreviewTags() {
      dupWarnings = 0;
      const counts = new Map();
      pendingImportNames.forEach(n => { if (n) counts.set(n, (counts.get(n) || 0) + 1); });
      const rows = list.querySelectorAll('.preview-item');
      rows.forEach((row, i) => {
        const val = pendingImportNames[i];
        const tag = row.querySelector('.dup-tag');
        if (!val) {
          tag.textContent = '空姓名将被跳过';
          tag.classList.remove('hidden');
        } else if (existingActiveNames.has(val)) {
          tag.textContent = '与在班学生重名，请改名';
          tag.classList.remove('hidden');
          dupWarnings++;
        } else if ((counts.get(val) || 0) > 1) {
          tag.textContent = '本批内重名，请修改';
          tag.classList.remove('hidden');
          dupWarnings++;
        } else {
          tag.classList.add('hidden');
        }
      });
      $('importPreviewSummary').textContent =
        `共 ${pendingImportNames.length} 人` +
        (strippedCount > 0 ? `（已清洗 ${strippedCount} 处序号）` : '') +
        (dupWarnings > 0 ? ` · ⚠ ${dupWarnings} 处重名待修改` : ' · 无重名');
    }
    updatePreviewTags();
  }

  $('cancelImportBtn').addEventListener('click', () => {
    $('importPreviewBox').classList.add('hidden');
    pendingImportNames = [];
  });

  $('confirmImportBtn').addEventListener('click', async () => {
    if (!selectedClassId) return;
    const names = pendingImportNames.map(s => s.trim()).filter(Boolean);
    if (names.length === 0) { showToast('没有可导入的有效姓名'); return; }

    const existingActive = new Set(classStudents.filter(s => s.active).map(s => s.display_name));
    const seen = new Set();
    for (const n of names) {
      if (existingActive.has(n) || seen.has(n)) {
        showToast(`存在重名「${n}」，请先在预览中改名或移除`);
        return;
      }
      seen.add(n);
    }

    const maxOrder = classStudents.reduce((m, s) => Math.max(m, s.sort_order || 0), 0);
    const payload = names.map((n, i) => ({
      class_id: selectedClassId,
      teacher_id: currentUser.id,
      display_name: n,
      sort_order: maxOrder + i + 1,
      active: true
    }));

    $('confirmImportBtn').disabled = true;
    try {
      const { error } = await sbClient.from('class_students').insert(payload);
      if (error) throw error;
      $('pasteRosterInput').value = '';
      $('importPreviewBox').classList.add('hidden');
      pendingImportNames = [];
      const cls = classes.find(c => c.id === selectedClassId);
      if (cls && cls.require_pin) {
        showToast(`已导入 ${payload.length} 名学生，请为新学生生成个人码`);
      } else {
        showToast(`已导入 ${payload.length} 名学生`);
      }
      await loadClassStudents(selectedClassId);
    } catch (e) {
      showToast(friendlyErr(e, '导入名单失败'));
    } finally {
      $('confirmImportBtn').disabled = false;
    }
  });

  // ---- Tab 2: Create Assignment & Scope Picker ----
  function refreshAssignClassOptions() {
    const sel = $('assignClassSelect');
    const prev = sel.value;
    clearNode(sel);
    if (classes.length === 0) {
      sel.appendChild(el('option', '', '请先在「班级与名单」新建班级'));
      return;
    }
    classes.forEach(c => {
      const opt = el('option', '', c.name);
      opt.value = c.id;
      sel.appendChild(opt);
    });
    if (prev && classes.some(c => c.id === prev)) sel.value = prev;
    else if (selectedClassId) sel.value = selectedClassId;
  }

  function parseLessonDisplayNum(lessonObj) {
    if (!lessonObj || !lessonObj.name) return '';
    const m = /第(\d+)课/.exec(lessonObj.name);
    return m ? m[1] : lessonObj.name;
  }

  function initScopeSelectors() {
    const bSel = $('scopeBookSelect');
    clearNode(bSel);
    CURRICULUM.forEach(b => {
      const opt = el('option', '', b.name);
      opt.value = b.id;
      bSel.appendChild(opt);
    });
    bSel.addEventListener('change', onScopeBookChange);
    $('scopeGradeSelect').addEventListener('change', onScopeGradeChange);
    $('scopePartSelect').addEventListener('change', onScopePartOrUnitChange);
    $('scopeUnitSelect').addEventListener('change', renderLessonCheckboxes);
    $('selectUnitLessonsBtn').addEventListener('click', () => {
      document.querySelectorAll('#lessonCheckboxes input[type="checkbox"]').forEach(cb => { cb.checked = true; });
      refreshScopeWordPreview();
    });
    $('clearLessonsBtn').addEventListener('click', () => {
      document.querySelectorAll('#lessonCheckboxes input[type="checkbox"]').forEach(cb => { cb.checked = false; });
      refreshScopeWordPreview();
    });
    onScopeBookChange();
  }

  function onScopeBookChange() {
    const book = CURRICULUM.find(b => b.id === $('scopeBookSelect').value) || CURRICULUM[0];
    const gSel = $('scopeGradeSelect');
    clearNode(gSel);
    book.children.forEach(g => {
      const opt = el('option', '', g.name);
      opt.value = g.id;
      gSel.appendChild(opt);
    });
    onScopeGradeChange();
  }

  function onScopeGradeChange() {
    const book = CURRICULUM.find(b => b.id === $('scopeBookSelect').value);
    const grade = book ? book.children.find(g => g.id === $('scopeGradeSelect').value) : null;
    const partField = $('virtualPartField');
    const pSel = $('scopePartSelect');
    clearNode(pSel);

    if (grade && grade.isVirtual && Array.isArray(grade.parts)) {
      partField.classList.remove('hidden');
      grade.parts.forEach(p => {
        const opt = el('option', '', p.name);
        opt.value = p.id;
        pSel.appendChild(opt);
      });
    } else {
      partField.classList.add('hidden');
    }
    onScopePartOrUnitChange();
  }

  function getActiveRealGrade() {
    const book = CURRICULUM.find(b => b.id === $('scopeBookSelect').value);
    const grade = book ? book.children.find(g => g.id === $('scopeGradeSelect').value) : null;
    if (!book || !grade) return { book: null, realGrade: null };
    if (grade.isVirtual && Array.isArray(grade.parts)) {
      const part = grade.parts.find(p => p.id === $('scopePartSelect').value) || grade.parts[0];
      return { book, realGrade: part };
    }
    return { book, realGrade: grade };
  }

  function onScopePartOrUnitChange() {
    const { realGrade } = getActiveRealGrade();
    const uSel = $('scopeUnitSelect');
    clearNode(uSel);
    scopeUnitGroups = [];
    if (!realGrade) return;

    const unitSize = UNIT_SIZE_BY_GRADE[realGrade.id] || DEFAULT_UNIT_SIZE;
    for (let i = 0; i < realGrade.lessons.length; i += unitSize) {
      const chunk = realGrade.lessons.slice(i, i + unitSize);
      const first = parseLessonDisplayNum(chunk[0]);
      const last = parseLessonDisplayNum(chunk[chunk.length - 1]);
      const label = first === last ? `单元 ${scopeUnitGroups.length + 1}（第${first}课）` : `单元 ${scopeUnitGroups.length + 1}（第${first}–${last}课）`;
      scopeUnitGroups.push({ label, lessons: chunk });
    }
    const allOpt = el('option', '', '全部单元');
    allOpt.value = 'all';
    uSel.appendChild(allOpt);
    scopeUnitGroups.forEach((u, idx) => {
      const opt = el('option', '', u.label);
      opt.value = String(idx);
      uSel.appendChild(opt);
    });
    renderLessonCheckboxes();
  }

  function renderLessonCheckboxes() {
    const { realGrade } = getActiveRealGrade();
    const mount = $('lessonCheckboxes');
    clearNode(mount);
    if (!realGrade) return;

    const uVal = $('scopeUnitSelect').value;
    const lessons = uVal === 'all'
      ? realGrade.lessons
      : (scopeUnitGroups[Number(uVal)] ? scopeUnitGroups[Number(uVal)].lessons : realGrade.lessons);

    lessons.forEach(les => {
      const lbl = el('label', 'lesson-chip');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = les.id;
      cb.addEventListener('change', refreshScopeWordPreview);
      lbl.append(cb, document.createTextNode(les.name));
      mount.appendChild(lbl);
    });
    refreshScopeWordPreview();
  }

  function getSelectedScope() {
    const { book, realGrade } = getActiveRealGrade();
    const checked = Array.from(document.querySelectorAll('#lessonCheckboxes input[type="checkbox"]:checked'))
      .map(cb => cb.value);
    const scope = {
      book_id: book ? book.id : '',
      grade_id: realGrade ? realGrade.id : ''
    };
    if (checked.length > 0) scope.lesson_ids = checked;
    return scope;
  }

  async function refreshScopeWordPreview() {
    const scope = getSelectedScope();
    if (!scope.book_id || !scope.grade_id) return;
    const seq = ++previewSeq;
    $('previewScopeCount').textContent = '正在统计词数…';
    const list = $('wordPreviewList');
    clearNode(list);

    let q = sbClient
      .from('words')
      .select('id, kanji, kana, meaning', { count: 'exact' })
      .eq('book_id', scope.book_id)
      .eq('grade_id', scope.grade_id)
      .eq('is_published', true)
      .neq('kana', '')
      .neq('meaning', '')
      .or('test_status.is.null,test_status.neq.excluded');

    if (scope.lesson_ids && scope.lesson_ids.length > 0) {
      q = q.in('lesson_id', scope.lesson_ids);
    }

    const { data, count, error } = await q.order('sort_order', { ascending: true }).order('id', { ascending: true }).limit(50);
    if (seq !== previewSeq) return;
    if (error) {
      $('previewScopeCount').textContent = '预览加载失败';
      list.appendChild(el('p', 'muted small', friendlyErr(error, '读取词库失败')));
      return;
    }

    const totalAvail = count || 0;
    $('previewScopeCount').textContent = `可用 ${totalAvail} 词` + (totalAvail > 50 ? '（预览前 50 词）' : '');
    if (!data || data.length === 0) {
      list.appendChild(el('p', 'muted small', '当前所选范围暂无可用已发布词条。'));
      return;
    }
    data.forEach(w => {
      const row = el('div', 'word-preview-row');
      row.appendChild(el('span', '', w.kanji || '—'));
      row.appendChild(el('span', 'muted', w.kana || ''));
      row.appendChild(el('span', '', w.meaning || ''));
      list.appendChild(row);
    });
  }

  async function executeCreateAssignment(args) {
    $('submitAssignmentBtn').disabled = true;
    $('submitAssignmentBtn').textContent = '正在生成题目…';
    try {
      const { data, error } = await sbClient.rpc('create_assignment', args);
      if (error) throw error;

      const shareUrl = `${SHARE_BASE_URL}${data.share_token}`;
      $('shareUrlInput').value = shareUrl;
      $('wechatNoticeInput').value =
        `【班级打卡】${args.p_title}\n共 ${data.question_count} 题，截止时间：${formatBeijingTime(args.p_deadline)}（北京时间）\n请点击链接选择自己的名字开始作答：\n${shareUrl}`;
      $('assignSuccessBox').classList.remove('hidden');
      showToast(`作业已生成（共 ${data.question_count} 题）`);
      await loadAssignments();
    } catch (e) {
      showToast(friendlyErr(e, '生成作业失败'));
    } finally {
      $('submitAssignmentBtn').disabled = false;
      $('submitAssignmentBtn').textContent = '生成打卡作业与链接';
    }
  }

  $('submitAssignmentBtn').addEventListener('click', async () => {
    const classId = $('assignClassSelect').value;
    const title = $('assignTitleInput').value.trim();
    const count = parseInt($('assignCountInput').value, 10);
    const ratio = parseFloat($('assignRatioSelect').value);
    const deadlineIso = beijingInputToIso($('assignDeadlineInput').value);
    const attemptMode = $('assignAttemptSelect').value;
    const revealMode = $('assignRevealSelect').value;
    const scope = getSelectedScope();

    if (!classId || classes.length === 0) { showToast('请先创建班级'); return; }
    if (!title) { showToast('请输入作业标题'); return; }
    if (!Number.isInteger(count) || count < 1 || count > 100) { showToast('题数需在 1 到 100 之间'); return; }
    if (!deadlineIso) { showToast('请选择有效的截止时间'); return; }

    const args = {
      p_class_id: classId,
      p_title: title,
      p_word_scope: scope,
      p_question_count: count,
      p_mix_jp_to_cn_ratio: ratio,
      p_deadline: deadlineIso,
      p_attempt_mode: attemptMode,
      p_reveal_mode: revealMode
    };

    const cls = classes.find(c => c.id === classId);
    if (cls && cls.require_pin) {
      try {
        const { data: pinRows, error: pinErr } = await sbClient.rpc('get_class_pin_status', { p_class_id: classId });
        if (!pinErr && Array.isArray(pinRows)) {
          const missingCnt = pinRows.filter(r => r.active && !r.has_pin).length;
          if (missingCnt > 0) {
            pendingAssignArgs = args;
            $('missingPinWarnText').textContent = `有 ${missingCnt} 位学生还没有个人码，他们将无法作答。`;
            $('missingPinWarnModal').classList.remove('hidden');
            return;
          }
        }
      } catch (e) {}
    }

    await executeCreateAssignment(args);
  });

  $('closeMissingPinModalBtn').addEventListener('click', () => {
    pendingAssignArgs = null;
    $('missingPinWarnModal').classList.add('hidden');
  });

  $('goIssuePinsBtn').addEventListener('click', async () => {
    const classId = pendingAssignArgs ? pendingAssignArgs.p_class_id : null;
    pendingAssignArgs = null;
    $('missingPinWarnModal').classList.add('hidden');
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === 'classes'));
    $('tabClasses').classList.remove('hidden');
    $('tabAssign').classList.add('hidden');
    $('tabResults').classList.add('hidden');
    if (classId) await selectClass(classId);
  });

  $('forceCreateAssignBtn').addEventListener('click', async () => {
    const args = pendingAssignArgs;
    pendingAssignArgs = null;
    $('missingPinWarnModal').classList.add('hidden');
    if (args) await executeCreateAssignment(args);
  });

  $('copyShareUrlBtn').addEventListener('click', () => copyText($('shareUrlInput').value, '链接'));
  $('copyWechatNoticeBtn').addEventListener('click', () => copyText($('wechatNoticeInput').value, '微信通知文案'));

  // ---- Tab 3: Assignments & Results ----
  async function loadAssignments() {
    const { data, error } = await sbClient
      .from('assignments')
      .select('id, class_id, title, share_token, question_count, deadline, attempt_mode, reveal_mode, status, created_at')
      .eq('teacher_id', currentUser.id)
      .order('created_at', { ascending: false });
    if (error) {
      showToast(friendlyErr(error, '加载作业列表失败'));
      return;
    }
    assignments = data || [];
    renderAssignmentList();
    if (selectedAssignmentId && assignments.some(a => a.id === selectedAssignmentId)) {
      await openAssignmentDetail(selectedAssignmentId);
    }
  }

  function renderAssignmentList() {
    const list = $('assignmentList');
    clearNode(list);
    if (assignments.length === 0) {
      list.appendChild(el('p', 'muted small', '暂无作业，请先在「布置作业」创建。'));
      return;
    }
    const classNameMap = new Map(classes.map(c => [c.id, c.name]));
    assignments.forEach(a => {
      const btn = el('button', 'class-item' + (a.id === selectedAssignmentId ? ' active' : ''));
      btn.type = 'button';
      btn.style.flexDirection = 'column';
      btn.style.alignItems = 'stretch';
      btn.style.gap = '4px';

      const top = el('div', 'row-between');
      top.appendChild(el('span', 'class-item-name', a.title));
      const statusText = a.status === 'open' ? '进行中' : (a.status === 'closed' ? '已关闭' : '已撤销');
      const badge = el('span', 'badge ' + (a.status === 'open' ? 'badge-open' : (a.status === 'closed' ? 'badge-closed' : 'badge-revoked')), statusText);
      top.appendChild(badge);

      const sub = el('div', 'muted small', `${classNameMap.get(a.class_id) || '班级'} · ${a.question_count}题 · 截止 ${formatBeijingTime(a.deadline)}`);
      btn.append(top, sub);
      btn.addEventListener('click', () => openAssignmentDetail(a.id));
      list.appendChild(btn);
    });
  }

  $('refreshAssignmentsBtn').addEventListener('click', loadAssignments);

  async function openAssignmentDetail(assignmentId) {
    selectedAssignmentId = assignmentId;
    renderAssignmentList();
    const a = assignments.find(x => x.id === assignmentId);
    if (!a) return;

    $('assignmentDetailEmpty').classList.add('hidden');
    $('assignmentDetailArea').classList.remove('hidden');
    $('detailTitle').textContent = a.title;
    const statusLabel = a.status === 'open' ? '进行中' : (a.status === 'closed' ? '已关闭' : '已撤销');
    $('detailMeta').textContent = `状态：${statusLabel} · 截止：${formatBeijingTime(a.deadline)}（北京时间） · ${a.question_count} 题`;

    const [{ data: resRows, error: resErr }, { data: missRows, error: missErr }] = await Promise.all([
      sbClient.rpc('get_assignment_results', { p_assignment_id: assignmentId }),
      sbClient.rpc('get_assignment_missed_words', { p_assignment_id: assignmentId })
    ]);

    if (resErr) {
      showToast(friendlyErr(resErr, '加载完成情况失败'));
      return;
    }
    currentResults = resRows || [];
    currentMissedWords = (!missErr && Array.isArray(missRows)) ? missRows : [];
    renderResultsTable(currentResults);
    renderMissedWordsTable(currentMissedWords);
  }

  function renderResultsTable(rows) {
    const submittedCnt = rows.filter(r => r.submitted).length;
    const inProgCnt = rows.filter(r => !r.submitted && r.in_progress).length;
    const unsubCnt = rows.length - submittedCnt - inProgCnt;
    $('statSubmitted').textContent = String(submittedCnt);
    $('statInProgress').textContent = String(inProgCnt);
    $('statUnsubmitted').textContent = String(unsubCnt);

    const tbody = $('resultsTableBody');
    clearNode(tbody);
    if (rows.length === 0) {
      const tr = document.createElement('tr');
      const td = el('td', 'muted', '该班级暂无在班学生');
      td.colSpan = 7;
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    rows.forEach(r => {
      const tr = document.createElement('tr');
      tr.appendChild(el('td', '', r.display_name));

      const statusTd = document.createElement('td');
      const statusText = r.submitted ? '已交' : (r.in_progress ? '做了一半' : '未交');
      const statusCls = r.submitted ? 'badge-open' : (r.in_progress ? 'badge-closed' : 'badge-revoked');
      statusTd.appendChild(el('span', 'badge ' + statusCls, statusText));
      tr.appendChild(statusTd);

      tr.appendChild(el('td', '', r.best_score !== null && r.best_score !== undefined ? `${r.best_score} 分` : '—'));
      tr.appendChild(el('td', '', formatDuration(r.best_duration_ms)));
      tr.appendChild(el('td', '', r.submitted ? String(r.max_leave_count || 0) : '—'));
      tr.appendChild(el('td', '', String(r.attempt_count || 0)));

      const actTd = document.createElement('td');
      const actRow = el('div', 'row');
      if (r.latest_submission_id) {
        const detBtn = el('button', 'btn btn-sm', '详情');
        detBtn.type = 'button';
        detBtn.addEventListener('click', () => openSubmissionDetailModal(r.latest_submission_id));
        actRow.appendChild(detBtn);
      }
      if (r.submitted || r.in_progress) {
        const rstBtn = el('button', 'btn btn-danger btn-sm', '重置');
        rstBtn.type = 'button';
        rstBtn.addEventListener('click', () => resetStudent(r));
        actRow.appendChild(rstBtn);
      }
      actTd.appendChild(actRow);
      tr.appendChild(actTd);
      tbody.appendChild(tr);
    });
  }

  function renderMissedWordsTable(rows) {
    const tbody = $('missedWordsBody');
    clearNode(tbody);
    if (!rows || rows.length === 0) {
      const tr = document.createElement('tr');
      const td = el('td', 'muted', '暂无错词统计');
      td.colSpan = 4;
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }
    rows.forEach(w => {
      const tr = document.createElement('tr');
      tr.appendChild(el('td', '', w.kanji || '—'));
      tr.appendChild(el('td', '', w.kana || ''));
      tr.appendChild(el('td', '', w.meaning || ''));
      tr.appendChild(el('td', '', `${w.wrong_count} / ${w.total_count}`));
      tbody.appendChild(tr);
    });
  }

  async function openSubmissionDetailModal(submissionId) {
    try {
      const { data, error } = await sbClient.rpc('get_student_submission_detail', { p_submission_id: submissionId });
      if (error) throw error;
      $('modalStudentTitle').textContent = `${data.student_name || '学生'} · 第 ${data.attempt_no} 次作答`;
      const scoreDisp = (data.score !== null && data.score !== undefined) ? data.score : '—';
      const correctDisp = (data.correct_count !== null && data.correct_count !== undefined) ? data.correct_count : 0;
      $('modalStudentMeta').textContent = `得分 ${scoreDisp} 分（${correctDisp}/${data.total}） · 用时 ${formatDuration(data.duration_ms)} · 离开 ${data.leave_count || 0} 次（仅供参考）`;

      const mount = $('modalItemsList');
      clearNode(mount);
      (data.items || []).forEach(it => {
        const card = el('div', 'student-row');
        card.style.flexDirection = 'column';
        card.style.alignItems = 'stretch';
        card.style.marginBottom = '8px';

        const header = el('div', 'row-between');
        header.appendChild(el('strong', '', `${it.seq}. ${it.prompt}`));
        const unanswered = (it.chosen_index === null || it.chosen_index === undefined);
        const badgeText = unanswered ? '未答' : (it.is_correct ? '正确' : '错误');
        const badgeCls = unanswered ? 'badge badge-muted' : ('badge ' + (it.is_correct ? 'badge-open' : 'badge-revoked'));
        const okBadge = el('span', badgeCls, badgeText);
        header.appendChild(okBadge);

        const opts = Array.isArray(it.options) ? it.options : [];
        const chosenText = (it.chosen_index !== null && it.chosen_index !== undefined && opts[it.chosen_index] !== undefined)
          ? opts[it.chosen_index] : '未作答';
        const correctText = (opts[it.correct_index] !== undefined) ? opts[it.correct_index] : '';

        const ansLine = el('div', 'small muted', `学生选择：${chosenText} ｜ 正确答案：${correctText}`);
        card.append(header, ansLine);
        mount.appendChild(card);
      });
      $('detailModal').classList.remove('hidden');
    } catch (e) {
      showToast(friendlyErr(e, '加载逐题详情失败'));
    }
  }
  $('closeDetailModalBtn').addEventListener('click', () => $('detailModal').classList.add('hidden'));

  async function resetStudent(row) {
    if (!confirm(`确定要重置学生「${row.display_name}」在本作业的全部作答记录吗？重置后该生可重新作答。`)) return;
    try {
      const { error } = await sbClient.rpc('reset_student_submission', {
        p_assignment_id: selectedAssignmentId,
        p_student_id: row.student_id
      });
      if (error) throw error;
      showToast('已重置该生作答');
      await openAssignmentDetail(selectedAssignmentId);
    } catch (e) {
      showToast(friendlyErr(e, '重置失败'));
    }
  }

  $('detailCopyLinkBtn').addEventListener('click', () => {
    const a = assignments.find(x => x.id === selectedAssignmentId);
    if (a) copyText(`${SHARE_BASE_URL}${a.share_token}`, '作业链接');
  });

  $('detailCloseBtn').addEventListener('click', async () => {
    if (!selectedAssignmentId) return;
    if (!confirm('确定要提前关闭这份作业吗？关闭后学生将不能再提交新答卷。')) return;
    try {
      const { error } = await sbClient.rpc('close_assignment', { p_assignment_id: selectedAssignmentId });
      if (error) throw error;
      showToast('作业已关闭');
      await loadAssignments();
    } catch (e) {
      showToast(friendlyErr(e, '关闭作业失败'));
    }
  });

  $('detailExtendBtn').addEventListener('click', () => {
    const a = assignments.find(x => x.id === selectedAssignmentId);
    if (!a) return;
    const base = new Date(Math.max(Date.now(), new Date(a.deadline).getTime()) + 24 * 3600000);
    $('extendDeadlineInput').value = toBeijingInputValue(base);
    $('extendModal').classList.remove('hidden');
  });
  $('closeExtendModalBtn').addEventListener('click', () => $('extendModal').classList.add('hidden'));

  $('confirmExtendBtn').addEventListener('click', async () => {
    const iso = beijingInputToIso($('extendDeadlineInput').value);
    if (!iso) { showToast('请选择有效的截止时间'); return; }
    try {
      const { error } = await sbClient.rpc('extend_deadline', {
        p_assignment_id: selectedAssignmentId,
        p_new_deadline: iso
      });
      if (error) throw error;
      $('extendModal').classList.add('hidden');
      showToast('截止时间已延长');
      await loadAssignments();
    } catch (e) {
      showToast(friendlyErr(e, '延长截止时间失败'));
    }
  });

  $('detailRevokeBtn').addEventListener('click', async () => {
    if (!selectedAssignmentId) return;
    if (!confirm('确定重新生成分享链接吗？旧链接将立即失效，正在作答的学生可能无法提交！')) return;
    try {
      const { error } = await sbClient.rpc('revoke_assignment_link', { p_assignment_id: selectedAssignmentId });
      if (error) throw error;
      showToast('已生成新链接，旧链接已失效');
      await loadAssignments();
    } catch (e) {
      showToast(friendlyErr(e, '重新生成链接失败'));
    }
  });

  $('copyUnsubmittedBtn').addEventListener('click', () => {
    const unsub = currentResults.filter(r => !r.submitted).map(r => r.display_name);
    if (unsub.length === 0) { showToast('全部学生都已提交'); return; }
    const a = assignments.find(x => x.id === selectedAssignmentId);
    const text = `【${a ? a.title : '班级打卡'}】未交名单（${unsub.length}人）：\n${unsub.join('、')}`;
    copyText(text, '未交名单');
  });

  $('exportCsvBtn').addEventListener('click', () => {
    const a = assignments.find(x => x.id === selectedAssignmentId);
    const esc = (v) => {
      let s = String(v !== null && v !== undefined ? v : '');
      if (/^[=+\-@]/.test(s)) s = "'" + s;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const header = ['学生', '状态', '最高分', '用时', '离开页面次数(仅供参考)', '作答次数', '最近提交时间(北京时间)'];
    const lines = [header.map(esc).join(',')];
    currentResults.forEach(r => {
      const st = r.submitted ? '已交' : (r.in_progress ? '做了一半' : '未交');
      lines.push([
        r.display_name,
        st,
        r.best_score !== null && r.best_score !== undefined ? r.best_score : '',
        formatDuration(r.best_duration_ms),
        r.submitted ? (r.max_leave_count || 0) : '',
        r.attempt_count || 0,
        r.latest_submitted_at ? formatBeijingTime(r.latest_submitted_at) : ''
      ].map(esc).join(','));
    });
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(a ? a.title : 'assignment').replace(/[\\/:*?"<>|]/g, '_')}_成绩.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  });

  initAuth();
})();
