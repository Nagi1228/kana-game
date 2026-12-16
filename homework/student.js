(function () {
  'use strict';

  var SUPABASE_URL = 'https://zbfjbtzvnhmfzyvooact.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_AP0YnQLgzmB3d63_4zbpjg_vHeTyo8Z';

  var fetchOpts = window.TangogoResilientFetch
    ? { global: { fetch: window.TangogoResilientFetch } }
    : undefined;
  var sbClient = window.supabase
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, fetchOpts)
    : null;

  var LETTERS = ['A', 'B', 'C', 'D'];
  var token = '';
  var assignmentData = null;
  var localState = null;
  var shuffledItems = [];
  var currentIndex = 0;
  var questionEnteredAt = 0;
  var pendingStudent = null;
  var isSubmitting = false;
  var lastLeaveTs = 0;

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearNode(node) {
    if (!node) return;
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function showOnlyView(viewId) {
    var views = ['statusView', 'selectStudentView', 'quizView', 'reviewSubmitView', 'resultView'];
    for (var i = 0; i < views.length; i++) {
      var node = $(views[i]);
      if (node) {
        if (views[i] === viewId) node.classList.remove('hidden');
        else node.classList.add('hidden');
      }
    }
  }

  function getTokenFromUrl() {
    var search = window.location.search || '';
    var m = /[?&]t=([^&#]+)/.exec(search);
    if (!m || !m[1]) return '';
    try { return decodeURIComponent(m[1]).trim(); } catch (e) { return m[1].trim(); }
  }

  function storageKey(tk) {
    return 'tangogo_hw_state_v1_' + tk;
  }

  function loadLocalState(tk) {
    try {
      if (!window.localStorage || !tk) return null;
      var raw = window.localStorage.getItem(storageKey(tk));
      if (!raw) return null;
      var obj = JSON.parse(raw);
      return (obj && typeof obj === 'object') ? obj : null;
    } catch (e) {
      return null;
    }
  }

  function saveLocalState(tk, st) {
    try {
      if (!window.localStorage || !tk) return;
      window.localStorage.setItem(storageKey(tk), JSON.stringify(st));
    } catch (e) {}
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function formatBeijingTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    var utcMs = d.getTime() + d.getTimezoneOffset() * 60000;
    var bj = new Date(utcMs + 8 * 3600000);
    return bj.getFullYear() + '-' + pad2(bj.getMonth() + 1) + '-' + pad2(bj.getDate()) +
      ' ' + pad2(bj.getHours()) + ':' + pad2(bj.getMinutes());
  }

  function formatDuration(ms) {
    if (ms === null || ms === undefined) return '—';
    var sec = Math.max(0, Math.round(Number(ms) / 1000));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ':' + pad2(s);
  }

  // Deterministic PRNG (FNV-1a + Mulberry32)
  function hashStr(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleWithSeed(arr, seedStr) {
    var copy = arr.slice();
    var rng = mulberry32(hashStr(seedStr));
    for (var i = copy.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function buildShuffledItems(items, studentId) {
    var ordered = shuffleWithSeed(items || [], String(studentId) + ':items');
    var out = [];
    for (var i = 0; i < ordered.length; i++) {
      var it = ordered[i];
      var perm = shuffleWithSeed([0, 1, 2, 3], String(studentId) + ':' + String(it.item_id));
      out.push({
        item_id: it.item_id,
        seq: it.seq,
        qtype: it.qtype,
        prompt: it.prompt,
        options: it.options || [],
        perm: perm
      });
    }
    return out;
  }

  function showStatus(title, desc, retryFn) {
    showOnlyView('statusView');
    $('statusTitle').textContent = title;
    $('statusDesc').textContent = desc;
    var act = $('statusActions');
    clearNode(act);
    if (typeof retryFn === 'function') {
      var btn = el('button', 'btn btn-primary', '重新加载');
      btn.type = 'button';
      btn.addEventListener('click', retryFn);
      act.appendChild(btn);
    }
  }

  function mapPublicError(err) {
    var msg = (err && err.message) ? String(err.message) : '';
    if (msg.indexOf('请求过于频繁') !== -1) return '当前访问人数较多，请稍后再试。';
    if (msg.indexOf('作业不存在或已失效') !== -1) return '链接失效或作业已截止，请联系老师确认。';
    if (msg.indexOf('仅允许提交一次') !== -1) return '本次作业仅允许提交一次，您已完成提交。';
    if (msg.indexOf('最多允许作答') !== -1) return '您已达到本次作业的最多作答次数。';
    if (msg.indexOf('已超过交卷截止时间') !== -1) return '已超过交卷截止时间，无法提交。';
    if (msg.indexOf('已关闭') !== -1) return '老师已关闭本作业，不再接受新提交。';
    return '网络加载较慢或链接已失效，请检查网络或联系老师。';
  }

  // Theme toggle
  $('themeBtn').addEventListener('click', function () {
    var cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    var next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('kana-theme', next); } catch (e) {}
  });

  // Optional desktop fullscreen button
  (function initFullscreenBtn() {
    var isMobile = /Android|iPhone|iPad|iPod|MicroMessenger/i.test(navigator.userAgent || '');
    var btn = $('fullscreenBtn');
    if (!isMobile && document.documentElement.requestFullscreen) {
      btn.classList.remove('hidden');
      btn.addEventListener('click', function () {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(function () {});
        } else if (document.exitFullscreen) {
          document.exitFullscreen().catch(function () {});
        }
      });
    }
  })();

  // Leave page counter (visibilitychange + deduplicated blur)
  function recordLeave() {
    var quizVisible = !$('quizView').classList.contains('hidden') || !$('reviewSubmitView').classList.contains('hidden');
    if (!quizVisible || !localState || localState.submitted) return;
    lastLeaveTs = Date.now();
    localState.leaveCount = (localState.leaveCount || 0) + 1;
    saveLocalState(token, localState);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      recordLeave();
    }
  });
  window.addEventListener('blur', function () {
    if (document.visibilityState !== 'hidden' && (Date.now() - lastLeaveTs > 800)) {
      recordLeave();
    }
  });

  // Init flow
  async function initPage() {
    token = getTokenFromUrl();
    if (!token) {
      showStatus('链接不完整', '链接不完整，请重新打开老师发的链接。');
      return;
    }
    if (!sbClient) {
      showStatus('页面加载失败', '网络组件未就绪，请刷新重试。', initPage);
      return;
    }

    localState = loadLocalState(token);

    // 2d. 本机已标记提交：查成绩，遇网络错误停在重试提示，不落回选名字页
    if (localState && localState.submitted && localState.lastSubmittedId) {
      showStatus('正在获取成绩…', '请稍候。');
      try {
        var res = await sbClient.rpc('get_my_result', {
          p_token: token,
          p_submission_id: localState.lastSubmittedId
        });
        if (res.error) throw res.error;
        if (res.data) {
          if (localState.attemptMode === 'best_of') {
            try {
              var pubRes = await sbClient.rpc('get_assignment_public', { p_token: token });
              if (!pubRes.error && pubRes.data) assignmentData = pubRes.data;
            } catch (e) {}
          }
          renderResultView(res.data);
          return;
        }
      } catch (e) {
        var submittedErrMsg = (e && e.message) ? String(e.message) : '';
        if (submittedErrMsg.indexOf('未找到已提交的作答记录') !== -1) {
          // 老师已重置该生作答：清除本机已提交状态并重新进入拉取流程
          localState.submitted = false;
          localState.lastSubmittedId = null;
          localState.submissionId = null;
          localState.answers = {};
          saveLocalState(token, localState);
          await loadPublicAssignment();
          return;
        }
        if (isTransientNetworkError(e)) {
          showStatus('获取成绩失败', '网络连接较慢或中断，请点击重试。', initPage);
        } else {
          showStatus('无法查看成绩', mapPublicError(e), initPage);
        }
        return;
      }
    }

    // 2a/2b. 本机存有 submissionId 且 submitted 为 false：先查 get_my_result
    if (localState && localState.submissionId && !localState.submitted) {
      showStatus('正在检查作答状态…', '请稍候。');
      try {
        var checkRes = await sbClient.rpc('get_my_result', {
          p_token: token,
          p_submission_id: localState.submissionId
        });
        if (checkRes.error) throw checkRes.error;
        if (checkRes.data) {
          localState.submitted = true;
          localState.lastSubmittedId = checkRes.data.submission_id;
          localState.answers = {};
          saveLocalState(token, localState);
          if (localState.attemptMode === 'best_of') {
            try {
              var pubRes2 = await sbClient.rpc('get_assignment_public', { p_token: token });
              if (!pubRes2.error && pubRes2.data) assignmentData = pubRes2.data;
            } catch (e) {}
          }
          renderResultView(checkRes.data);
          return;
        }
      } catch (e) {
        var errMsg = (e && e.message) ? String(e.message) : '';
        if (errMsg.indexOf('未找到已提交的作答记录') !== -1) {
          // 未提交，继续原有的恢复流程
        } else if (isTransientNetworkError(e)) {
          showStatus('网络加载失败', '网络连接较慢或中断，请点击重新加载。', initPage);
          return;
        } else {
          showStatus('无法打开作业', mapPublicError(e), initPage);
          return;
        }
      }
    }

    await loadPublicAssignment();
  }

  async function loadPublicAssignment() {
    showStatus('正在加载作业…', '请稍候，正在获取题目。');
    try {
      var resp = await sbClient.rpc('get_assignment_public', { p_token: token });
      if (resp.error) throw resp.error;
      assignmentData = resp.data;
      if (!assignmentData || !Array.isArray(assignmentData.items) || assignmentData.items.length === 0) {
        showStatus('暂无题目', '该作业暂无可用题目，请联系老师。');
        return;
      }

      // 2c. 恢复未提交作答：start_assignment 失败时不悄悄回到选名字页
      if (localState && localState.studentId && !localState.submitted) {
        var foundStu = findStudentById(localState.studentId);
        if (foundStu) {
          var startResp = await sbClient.rpc('start_assignment', {
            p_token: token,
            p_student_id: foundStu.id
          });
          if (startResp.error) {
            showStatus('无法恢复作答', mapPublicError(startResp.error), loadPublicAssignment);
            return;
          }
          if (startResp.data) {
            localState.submissionId = startResp.data.submission_id;
            localState.attemptNo = startResp.data.attempt_no;
            localState.attemptMode = assignmentData.attempt_mode;
            saveLocalState(token, localState);
            enterQuiz();
            return;
          }
        }
      }

      renderSelectStudentView();
    } catch (e) {
      showStatus('无法打开作业', mapPublicError(e), loadPublicAssignment);
    }
  }

  function findStudentById(id) {
    var list = (assignmentData && assignmentData.students) ? assignmentData.students : [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function renderSelectStudentView() {
    showOnlyView('selectStudentView');
    $('assignTitleText').textContent = assignmentData.title || '班级打卡';
    $('assignClassText').textContent = '班级：' + (assignmentData.class_name || '');
    $('assignDeadlineText').textContent = '截止时间：' + formatBeijingTime(assignmentData.deadline) + '（北京时间）';

    var attemptDesc = assignmentData.attempt_mode === 'best_of' ? '可重做取最高分（最多 5 次）' : '仅限提交 1 次';
    var revealDesc = assignmentData.reveal_mode === 'immediately'
      ? '交卷后立刻公布答案'
      : (assignmentData.reveal_mode === 'never' ? '不公布答案' : '截止后公布答案');
    $('assignRulesText').textContent = '规则：' + attemptDesc + ' · ' + revealDesc + ' · 共 ' + assignmentData.items.length + ' 题';

    $('studentSearchInput').value = '';
    renderStudentGrid('');
  }

  function renderStudentGrid(filterText) {
    var grid = $('studentGrid');
    clearNode(grid);
    var kw = String(filterText || '').trim().toLowerCase();
    var list = (assignmentData && assignmentData.students) ? assignmentData.students : [];
    var matched = [];
    for (var i = 0; i < list.length; i++) {
      if (!kw || String(list[i].display_name || '').toLowerCase().indexOf(kw) !== -1) {
        matched.push(list[i]);
      }
    }
    if (matched.length === 0) {
      grid.appendChild(el('p', 'muted', '没有匹配的名字，请检查输入或联系老师。'));
      return;
    }
    for (var j = 0; j < matched.length; j++) {
      (function (stu) {
        var btn = el('button', 'name-btn', stu.display_name);
        btn.type = 'button';
        btn.addEventListener('click', function () {
          pendingStudent = stu;
          $('confirmNameTitle').textContent = '你是「' + stu.display_name + '」吗？';
          $('confirmNameDesc').textContent = '请确认身份后再开始作答，不要代点其他同学的名字。';
          $('confirmNameModal').classList.remove('hidden');
        });
        grid.appendChild(btn);
      })(matched[j]);
    }
  }

  $('studentSearchInput').addEventListener('input', function () {
    renderStudentGrid($('studentSearchInput').value);
  });

  $('cancelNameBtn').addEventListener('click', function () {
    pendingStudent = null;
    $('confirmNameModal').classList.add('hidden');
  });

  $('okNameBtn').addEventListener('click', async function () {
    if (!pendingStudent) return;
    var stu = pendingStudent;
    $('okNameBtn').disabled = true;
    $('okNameBtn').textContent = '正在进入…';
    try {
      var resp = await sbClient.rpc('start_assignment', {
        p_token: token,
        p_student_id: stu.id
      });
      if (resp.error) throw resp.error;
      $('confirmNameModal').classList.add('hidden');

      var prevSame = localState && localState.studentId === stu.id && localState.submissionId === resp.data.submission_id && !localState.submitted;
      localState = {
        studentId: stu.id,
        studentName: stu.display_name,
        submissionId: resp.data.submission_id,
        attemptNo: resp.data.attempt_no,
        attemptMode: assignmentData.attempt_mode,
        answers: prevSame && localState.answers ? localState.answers : {},
        leaveCount: prevSame ? (localState.leaveCount || 0) : 0,
        submitted: false,
        lastSubmittedId: localState ? localState.lastSubmittedId : null
      };
      saveLocalState(token, localState);
      enterQuiz();
    } catch (e) {
      $('confirmNameModal').classList.add('hidden');
      showStatus('无法开始作答', mapPublicError(e), function () {
        if (assignmentData) renderSelectStudentView();
        else loadPublicAssignment();
      });
    } finally {
      $('okNameBtn').disabled = false;
      $('okNameBtn').textContent = '是我，开始作答';
    }
  });

  function enterQuiz() {
    shuffledItems = buildShuffledItems(assignmentData.items, localState.studentId);
    currentIndex = 0;
    // Jump to first unanswered question if resuming
    for (var i = 0; i < shuffledItems.length; i++) {
      var ansRec = localState.answers ? localState.answers[shuffledItems[i].item_id] : null;
      if (!ansRec || ansRec.chosen_index === null || ansRec.chosen_index === undefined) {
        currentIndex = i;
        break;
      }
    }
    showOnlyView('quizView');
    renderCurrentQuestion();
  }

  function flushCurrentQuestionTime() {
    if (!questionEnteredAt || !shuffledItems[currentIndex] || !localState) return;
    var elapsed = Math.max(0, Date.now() - questionEnteredAt);
    questionEnteredAt = Date.now();
    var id = shuffledItems[currentIndex].item_id;
    if (!localState.answers[id]) {
      localState.answers[id] = { chosen_index: null, ms: 0 };
    }
    localState.answers[id].ms = Math.min(3600000, (localState.answers[id].ms || 0) + elapsed);
    saveLocalState(token, localState);
  }

  function renderCurrentQuestion() {
    var item = shuffledItems[currentIndex];
    if (!item) return;
    questionEnteredAt = Date.now();

    var total = shuffledItems.length;
    $('quizStudentLabel').textContent = (localState.studentName || '') + (localState.attemptNo > 1 ? '（第 ' + localState.attemptNo + ' 次）' : '');
    $('quizProgressText').textContent = '第 ' + (currentIndex + 1) + ' / ' + total + ' 题';
    $('quizProgressFill').style.width = Math.round(((currentIndex + 1) / total) * 100) + '%';

    $('quizQtypeTag').textContent = item.qtype === 'cn_to_jp' ? '中译日' : '日译中';
    $('quizPromptText').textContent = item.prompt || '';

    var savedAns = localState.answers[item.item_id];
    var chosenOrigIdx = (savedAns && savedAns.chosen_index !== null && savedAns.chosen_index !== undefined)
      ? savedAns.chosen_index : null;

    var list = $('quizOptionsList');
    clearNode(list);
    for (var d = 0; d < 4; d++) {
      (function (displayIdx) {
        var origIdx = item.perm[displayIdx];
        var optText = item.options[origIdx] !== undefined ? item.options[origIdx] : '';
        var btn = el('button', 'opt-btn' + (chosenOrigIdx === origIdx ? ' selected' : ''));
        btn.type = 'button';
        btn.appendChild(el('span', 'opt-letter', LETTERS[displayIdx]));
        btn.appendChild(el('span', '', optText));
        btn.addEventListener('click', function () {
          flushCurrentQuestionTime();
          if (!localState.answers[item.item_id]) {
            localState.answers[item.item_id] = { chosen_index: origIdx, ms: 0 };
          } else {
            localState.answers[item.item_id].chosen_index = origIdx;
          }
          saveLocalState(token, localState);
          renderCurrentQuestion();
        });
        list.appendChild(btn);
      })(d);
    }

    $('prevQuestionBtn').disabled = currentIndex === 0;
    $('nextQuestionBtn').textContent = (currentIndex === total - 1) ? '检查并提交' : '下一题';
  }

  $('prevQuestionBtn').addEventListener('click', function () {
    if (currentIndex <= 0) return;
    flushCurrentQuestionTime();
    currentIndex--;
    renderCurrentQuestion();
  });

  $('nextQuestionBtn').addEventListener('click', function () {
    flushCurrentQuestionTime();
    if (currentIndex < shuffledItems.length - 1) {
      currentIndex++;
      renderCurrentQuestion();
    } else {
      openReviewSubmitView();
    }
  });

  $('switchStudentBtn').addEventListener('click', function () {
    if (!confirm('确定要换人吗？当前已选的答案将丢失。')) return;
    localState = {
      studentId: null,
      studentName: null,
      submissionId: null,
      attemptNo: null,
      attemptMode: assignmentData ? assignmentData.attempt_mode : 'once',
      answers: {},
      leaveCount: 0,
      submitted: false,
      lastSubmittedId: localState ? localState.lastSubmittedId : null
    };
    saveLocalState(token, localState);
    renderSelectStudentView();
  });

  function countAnswered() {
    var cnt = 0;
    for (var i = 0; i < shuffledItems.length; i++) {
      var a = localState.answers[shuffledItems[i].item_id];
      if (a && a.chosen_index !== null && a.chosen_index !== undefined) cnt++;
    }
    return cnt;
  }

  function openReviewSubmitView() {
    showOnlyView('reviewSubmitView');
    var total = shuffledItems.length;
    var answered = countAnswered();
    var unanswered = total - answered;
    $('reviewSubmitSummary').textContent = unanswered > 0
      ? ('已完成 ' + answered + ' / ' + total + ' 题，还有 ' + unanswered + ' 题未作答，确定交卷吗？')
      : ('全部 ' + total + ' 题已作答，点击下方按钮即可交卷。');
    var isPastDeadline = assignmentData && assignmentData.deadline && (Date.now() > new Date(assignmentData.deadline).getTime());
    var graceEl = $('graceNoticeText');
    if (graceEl) {
      if (isPastDeadline) graceEl.classList.remove('hidden');
      else graceEl.classList.add('hidden');
    }
    $('submitErrorText').classList.add('hidden');
    $('confirmSubmitBtn').textContent = '确认交卷';
    $('confirmSubmitBtn').disabled = false;
  }

  $('backToQuizBtn').addEventListener('click', function () {
    showOnlyView('quizView');
    renderCurrentQuestion();
  });

  function isTransientNetworkError(err) {
    if (!err) return true;
    var code = err.code ? String(err.code).trim() : '';
    var rawMsg = err.message ? String(err.message) : '';
    var msg = rawMsg.toLowerCase();
    if (rawMsg.indexOf('请求过于频繁') !== -1) return true;
    if (!code) return true;
    if (
      msg.indexOf('load failed') !== -1 ||
      msg.indexOf('failed to fetch') !== -1 ||
      msg.indexOf('network') !== -1 ||
      msg.indexOf('timeout') !== -1 ||
      msg.indexOf('abort') !== -1 ||
      msg.indexOf('fetch') !== -1 ||
      msg.indexOf('err_') !== -1
    ) {
      return true;
    }
    return false;
  }

  function sleepMs(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  async function submitWithRetry() {
    var payload = [];
    for (var i = 0; i < shuffledItems.length; i++) {
      var id = shuffledItems[i].item_id;
      var a = localState.answers[id];
      if (a && a.chosen_index !== null && a.chosen_index !== undefined) {
        payload.push({
          item_id: id,
          chosen_index: a.chosen_index,
          ms: Math.round(a.ms || 0)
        });
      }
    }

    var delays = [0, 1000, 2000];
    var lastErr = null;
    for (var attempt = 0; attempt < delays.length; attempt++) {
      if (delays[attempt] > 0) await sleepMs(delays[attempt]);
      try {
        var resp = await sbClient.rpc('submit_assignment', {
          p_token: token,
          p_submission_id: localState.submissionId,
          p_answers: payload,
          p_leave_count: localState.leaveCount || 0
        });
        if (resp.error) throw resp.error;
        return resp.data;
      } catch (e) {
        lastErr = e;
        if (!isTransientNetworkError(e)) break;
      }
    }
    throw lastErr;
  }

  $('confirmSubmitBtn').addEventListener('click', async function () {
    if (isSubmitting) return;
    isSubmitting = true;
    $('confirmSubmitBtn').disabled = true;
    $('confirmSubmitBtn').textContent = '正在交卷…';
    $('submitErrorText').classList.add('hidden');

    try {
      var res = await submitWithRetry();
      localState.submitted = true;
      localState.lastSubmittedId = res.submission_id;
      localState.answers = {};
      saveLocalState(token, localState);

      // Attach prompt/options from shuffledItems if reveal_answers is true
      renderResultView(res, shuffledItems);
    } catch (e) {
      $('submitErrorText').textContent = isTransientNetworkError(e)
        ? '提交失败，您的答案已保存在本机，请点击重试。'
        : mapPublicError(e);
      $('submitErrorText').classList.remove('hidden');
      $('confirmSubmitBtn').textContent = '点击重试';
      $('confirmSubmitBtn').disabled = false;
    } finally {
      isSubmitting = false;
    }
  });

  function renderResultView(res, localItems) {
    showOnlyView('resultView');
    $('resScoreText').textContent = (res.score !== null && res.score !== undefined ? res.score : '--') + ' 分';
    $('resDetailText').textContent =
      '答对 ' + (res.correct_count || 0) + ' / ' + (res.total || 0) + ' 题 · 用时 ' + formatDuration(res.duration_ms);

    var pendingBox = $('resPendingBox');
    var checkBtn = $('checkAnswersBtn');
    var retryBtn = $('retryAttemptBtn');
    var list = $('resReviewList');
    clearNode(list);

    var canRetryBestOf = assignmentData && assignmentData.attempt_mode === 'best_of';
    if (canRetryBestOf) retryBtn.classList.remove('hidden');
    else retryBtn.classList.add('hidden');

    if (res.reveal_answers && Array.isArray(res.answers)) {
      pendingBox.classList.toggle('hidden', !canRetryBestOf);
      checkBtn.classList.add('hidden');
      $('resPendingText').textContent = '';

      var itemMap = {};
      if (Array.isArray(localItems)) {
        for (var i = 0; i < localItems.length; i++) {
          itemMap[localItems[i].item_id] = localItems[i];
        }
      }

      for (var j = 0; j < res.answers.length; j++) {
        var ans = res.answers[j];
        var meta = itemMap[ans.item_id] || null;
        var promptText = ans.prompt || (meta ? meta.prompt : ('第 ' + (j + 1) + ' 题'));
        var opts = ans.options || (meta ? meta.options : []);
        var chosenText = (ans.chosen_index !== null && ans.chosen_index !== undefined && opts[ans.chosen_index] !== undefined)
          ? opts[ans.chosen_index] : '未作答';
        var correctText = (opts[ans.correct_index] !== undefined) ? opts[ans.correct_index] : '';

        var card = el('div', 'review-item');
        var head = el('div', 'review-head');
        head.appendChild(el('strong', '', (j + 1) + '. ' + promptText));
        var unanswered = (ans.chosen_index === null || ans.chosen_index === undefined);
        var badgeText = unanswered ? '未作答' : (ans.is_correct ? '正确' : '错误');
        var badgeCls = unanswered ? 'badge badge-muted' : ('badge ' + (ans.is_correct ? 'badge-ok' : 'badge-err'));
        head.appendChild(el('span', badgeCls, badgeText));

        card.appendChild(head);
        card.appendChild(el('div', 'muted', '你的选择：' + chosenText));
        if (!ans.is_correct && correctText) {
          card.appendChild(el('div', '', '正确答案：' + correctText));
        }
        list.appendChild(card);
      }
    } else {
      pendingBox.classList.remove('hidden');
      var revealMode = res.reveal_mode || (assignmentData ? assignmentData.reveal_mode : 'after_deadline');
      if (revealMode === 'never') {
        $('resPendingText').textContent = '本次作业不公布答案。';
        checkBtn.classList.add('hidden');
      } else {
        var dl = res.deadline || (assignmentData ? assignmentData.deadline : null);
        $('resPendingText').textContent = dl
          ? ('答案将在截止后公布（' + formatBeijingTime(dl) + ' 北京时间）')
          : '答案将在截止后公布。';
        checkBtn.classList.remove('hidden');
      }
    }
  }

  $('checkAnswersBtn').addEventListener('click', async function () {
    var subId = localState && localState.lastSubmittedId ? localState.lastSubmittedId : null;
    if (!subId) return;
    $('checkAnswersBtn').disabled = true;
    $('checkAnswersBtn').textContent = '正在查询…';
    try {
      var resp = await sbClient.rpc('get_my_result', {
        p_token: token,
        p_submission_id: subId
      });
      if (resp.error) throw resp.error;
      renderResultView(resp.data, shuffledItems);
      if (!resp.data.reveal_answers) {
        $('resPendingText').textContent = '尚未到答案公布时间，请截止后再点击「查看答案」。';
      }
    } catch (e) {
      $('resPendingText').textContent = mapPublicError(e);
    } finally {
      $('checkAnswersBtn').disabled = false;
      $('checkAnswersBtn').textContent = '查看答案';
    }
  });

  $('retryAttemptBtn').addEventListener('click', async function () {
    if (!localState || !localState.studentId) {
      await loadPublicAssignment();
      return;
    }
    $('retryAttemptBtn').disabled = true;
    try {
      var resp = await sbClient.rpc('start_assignment', {
        p_token: token,
        p_student_id: localState.studentId
      });
      if (resp.error) throw resp.error;
      localState.submissionId = resp.data.submission_id;
      localState.attemptNo = resp.data.attempt_no;
      localState.answers = {};
      localState.leaveCount = 0;
      localState.submitted = false;
      saveLocalState(token, localState);
      enterQuiz();
    } catch (e) {
      $('resPendingText').textContent = mapPublicError(e);
    } finally {
      $('retryAttemptBtn').disabled = false;
    }
  });

  var switchResBtn = $('switchStudentResultBtn');
  if (switchResBtn) {
    switchResBtn.addEventListener('click', async function () {
      localState = {
        studentId: null,
        studentName: null,
        submissionId: null,
        attemptNo: null,
        attemptMode: assignmentData ? assignmentData.attempt_mode : 'once',
        answers: {},
        leaveCount: 0,
        submitted: false,
        lastSubmittedId: null
      };
      saveLocalState(token, localState);
      await loadPublicAssignment();
    });
  }

  initPage();
})();
