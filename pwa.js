/* ==========================================================================
   AI 学习任务管理器 · PWA 版
   数据：localStorage 持久化 / 任务 CRUD / 确定性排期 / 周负荷 / 16 周推演 / 实际耗时校准
   说明：AI 解析为本地规则识别；所有基础功能不依赖 AI 也能手动完成。
   ========================================================================== */
(function () {
  'use strict';

  /* ----------------------------------------------------------------------
     常量与工具
     ---------------------------------------------------------------------- */
  const STORAGE_KEY = 'ai-study-task-manager:v2';
  const DEMO_TODAY = '2026-11-02';
  const DAY = 86400000;
  const DAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const DAY_SHORT = ['一', '二', '三', '四', '五', '六', '日'];
  const DEMO_NOW_MIN = 8 * 60 + 12;

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));

  function uid(prefix) {
    return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 9);
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function parseDate(str) {
    const p = String(str).split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }

  function iso(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function addDays(dateStr, n) {
    const d = parseDate(dateStr);
    d.setDate(d.getDate() + n);
    return iso(d);
  }

  function startOfWeek(dateStr) {
    const d = parseDate(dateStr);
    const offset = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - offset);
    return iso(d);
  }

  function dayOfWeek(dateStr) {
    const d = parseDate(dateStr);
    return d.getDay() === 0 ? 7 : d.getDay();
  }

  function fmtDate(dateStr) {
    const d = parseDate(dateStr);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function fmtDateWeek(dateStr) {
    const d = parseDate(dateStr);
    return fmtDate(dateStr) + ' ' + DAY_NAMES[d.getDay()];
  }

  function fmtRange(start, end) {
    return fmtDate(start) + '–' + fmtDate(end);
  }

  function timeToMin(t) {
    const p = String(t).split(':').map(Number);
    return p[0] * 60 + p[1];
  }

  function minToTime(min) {
    const m = Math.max(0, Math.round(min));
    return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  }

  function fmtDur(min) {
    const m = Math.max(0, Math.round(min));
    const h = Math.floor(m / 60);
    const r = m % 60;
    if (h && r) return h + ' 小时 ' + r + ' 分';
    if (h) return h + ' 小时';
    return r + ' 分钟';
  }

  function fmtDurShort(min) {
    const m = Math.max(0, Math.round(min));
    const h = Math.floor(m / 60);
    const r = m % 60;
    if (h && r) return h + 'h' + r;
    if (h) return h + 'h';
    return r + 'm';
  }

  function fmtClock(sec) {
    const s = Math.max(0, Math.round(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function nowStamp() {
    const d = new Date();
    return fmtDate(state.today).replace('月', '/').replace('日', '') + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function demoCompletedAt() {
    const d = new Date();
    return state.today + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function weekNumber(weekStart) {
    const start = parseDate(state.profile.semesterStart);
    const target = parseDate(weekStart);
    return Math.floor((target - start) / (7 * DAY)) + 1;
  }

  function isSameWeek(dateStr, weekStart) {
    return dateStr >= weekStart && dateStr <= addDays(weekStart, 6);
  }

  function dueDate(task) { return task.due.slice(0, 10); }
  function dueTime(task) { return task.due.slice(11, 16) || '23:59'; }

  function taskById(id) { return state.tasks.find(function (t) { return t.id === id; }); }
  function stepById(task, id) { return task && task.steps.find(function (s) { return s.id === id; }); }
  function currentStep(task) {
    if (!task) return null;
    /* 全部做完时没有"当前步骤"，否则会退回最后一步，导致重复记时 */
    return task.steps.find(function (s) { return !s.done; }) || null;
  }
  function remainingMin(task) {
    if (!task) return 0;
    if (task.status === 'done') return 0;
    return Math.max(0, task.estimateMin - (task.actualMin || 0));
  }

  /* ----------------------------------------------------------------------
     种子数据（演示时钟 2026-11-02 周日，第 4 周）
     ---------------------------------------------------------------------- */
  function seedState() {
    const mkStep = function (id, title, minutes) {
      return { id: id, title: title, minutes: minutes, done: false };
    };

    const tasks = [
      {
        id: 't_db', title: '数据库实验报告', category: '数据库',
        due: '2026-11-05T23:59', estimateMin: 240, priority: 'high', source: '课程群',
        status: 'todo', actualMin: null, createdAt: '2026-10-29', notes: '',
        steps: [
          mkStep('s_db1', '建表，造 50 条测试数据', 60),
          mkStep('s_db2', '画 ER 图', 60),
          mkStep('s_db3', '写查询并截图', 90),
          mkStep('s_db4', '拼报告、检查格式', 30)
        ]
      },
      {
        id: 't_math', title: '高数 P120 习题', category: '高数',
        due: '2026-11-06T23:59', estimateMin: 90, priority: 'mid', source: '课程群',
        status: 'todo', actualMin: null, createdAt: '2026-10-30', notes: '',
        steps: [mkStep('s_math', '第 3 章 1–20 题', 90)]
      },
      {
        id: 't_eng', title: '英语作文 300 词', category: '英语',
        due: '2026-11-07T23:59', estimateMin: 60, priority: 'mid', source: '课程群',
        status: 'todo', actualMin: null, createdAt: '2026-10-30', notes: '',
        steps: [mkStep('s_eng', '列提纲 + 写初稿', 60)]
      },
      {
        id: 't_mao', title: '毛概论文', category: '毛概',
        due: '2026-11-08T23:59', estimateMin: 360, priority: 'mid', source: '课程群',
        status: 'todo', actualMin: null, createdAt: '2026-10-28', notes: '',
        steps: [mkStep('s_mao', '读完材料 + 写 3000 字', 360)]
      },
      {
        id: 't_net', title: '计算机网络作业', category: '计算机',
        due: '2026-11-06T23:59', estimateMin: 180, priority: 'mid', source: '课程群',
        status: 'todo', actualMin: null, createdAt: '2026-10-31', notes: '',
        steps: [mkStep('s_net', '完成 3 道计算题', 180)]
      },
      {
        id: 't_phys', title: '大学物理实验报告', category: '物理',
        due: '2026-11-07T23:59', estimateMin: 240, priority: 'mid', source: '课程群',
        status: 'todo', actualMin: null, createdAt: '2026-10-31', notes: '',
        steps: [mkStep('s_phys', '处理数据 + 写误差分析', 240)]
      },
      {
        id: 't_pe', title: '体育理论作业', category: '体育',
        due: '2026-11-08T23:59', estimateMin: 90, priority: 'low', source: '课程群',
        status: 'todo', actualMin: null, createdAt: '2026-11-01', notes: '',
        steps: [mkStep('s_pe', '写 800 字观后感', 90)]
      },
      {
        id: 't_exam', title: '高数期中复习', category: '高数',
        due: '2026-11-29T23:59', estimateMin: 600, priority: 'high', source: '自己',
        status: 'todo', actualMin: null, createdAt: '2026-11-01', notes: '',
        steps: [mkStep('s_exam', '过 6 章 + 做两套卷', 600)]
      },
      {
        id: 't_project', title: '数据库课设', category: '数据库',
        due: '2026-11-27T23:59', estimateMin: 480, priority: 'high', source: '课程群',
        status: 'todo', actualMin: null, createdAt: '2026-11-01', notes: '',
        steps: [mkStep('s_proj', '需求 + 实现 + 答辩材料', 480)]
      },
      {
        id: 't_mao2', title: '毛概课程论文', category: '毛概',
        due: '2026-11-28T23:59', estimateMin: 360, priority: 'mid', source: '课程群',
        status: 'todo', actualMin: null, createdAt: '2026-11-01', notes: '',
        steps: [mkStep('s_mao2', '选题 + 3000 字', 360)]
      }
    ];

    const history = [
      { id: 'h1', title: '数据库实验报告 · 第 1 次', estimateMin: 240, actualMin: 220, completedAt: '2026-10-22T21:40' },
      { id: 'h2', title: '数据库实验 2', estimateMin: 120, actualMin: 110, completedAt: '2026-10-15T20:10' },
      { id: 'h3', title: '数据库实验 3', estimateMin: 120, actualMin: 110, completedAt: '2026-10-09T19:40' },
      { id: 'h4', title: '数据库实验 4', estimateMin: 120, actualMin: 112, completedAt: '2026-09-30T20:20' },
      { id: 'h5', title: '数据库实验 5', estimateMin: 120, actualMin: 110, completedAt: '2026-09-24T19:00' }
    ].map(function (h) {
      return {
        id: h.id, title: h.title, category: '数据库', due: h.completedAt.slice(0, 10) + 'T23:59',
        estimateMin: h.estimateMin, actualMin: h.actualMin, priority: 'mid', source: '历史',
        status: 'done', createdAt: addDays(h.completedAt.slice(0, 10), -5),
        completedAt: h.completedAt, notes: '',
        steps: [{ id: uid('s'), title: '完成', minutes: h.estimateMin, done: true }]
      };
    });

    const courses = [
      { id: 'c1', name: '高等数学', day: 1, start: '09:00', end: '10:40', location: '教 204' },
      { id: 'c2', name: '大学英语', day: 1, start: '11:00', end: '12:00', location: '外语楼 301' },
      { id: 'c3', name: '数据库原理', day: 2, start: '08:00', end: '09:40', location: '实验楼 A' },
      { id: 'c4', name: '计算机网络', day: 2, start: '14:00', end: '15:40', location: '教 204' },
      { id: 'c5', name: '大学物理', day: 3, start: '10:00', end: '11:40', location: '理科楼 302' },
      { id: 'c6', name: '数据库原理', day: 4, start: '08:00', end: '09:40', location: '实验楼 A' },
      { id: 'c7', name: '体育', day: 4, start: '16:00', end: '17:40', location: '体育馆' },
      { id: 'c8', name: '程序设计', day: 5, start: '08:00', end: '09:40', location: '机房 B' }
    ];

    return {
      version: 4,
      today: DEMO_TODAY,
      profile: {
        name: '王阿宇',
        weeklyCapacityMin: 540,
        dailyCapMin: 180,
        semesterStart: '2026-10-05',
        weeks: 16
      },
      courses: courses,
      tasks: tasks.concat(history),
      blocks: [
        { id: 'b_db1', taskId: 't_db', stepId: 's_db1', date: DEMO_TODAY, start: '14:00', end: '15:00', status: 'planned' },
        { id: 'b_math1', taskId: 't_math', stepId: 's_math', date: DEMO_TODAY, start: '19:00', end: '20:30', status: 'planned' }
      ],
      events: [],
      versions: [],
      focusLog: [],
      capacityOverrides: { '2026-11-23': 780 },
      weekBoost: {},
      weekStrategy: 1,
      termStrategy: 1,
      termFocusWeek: null,
      dataTab: 'tasks',
      lastCompletedId: 'h1',
      lastChange: null,
      draft: null,
      activeFocus: null
    };
  }

  /* ----------------------------------------------------------------------
     状态持久化
     ---------------------------------------------------------------------- */
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return seedState();
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.version !== 4) return seedState();
      const base = seedState();
      return Object.assign(base, parsed, {
        profile: Object.assign(base.profile, parsed.profile || {}),
        courses: parsed.courses || base.courses,
        tasks: parsed.tasks || base.tasks,
        blocks: parsed.blocks || base.blocks,
        events: parsed.events || [],
        versions: parsed.versions || [],
        focusLog: parsed.focusLog || [],
        capacityOverrides: parsed.capacityOverrides || {},
        weekBoost: parsed.weekBoost || {}
      });
    } catch (err) {
      return seedState();
    }
  }

  let state = loadState();
  let focusSession = null;
  /* 最后一步做完后的收尾态：{ taskId, title, actualMin, estimateMin, stepCount, minutes } */
  let focusDone = null;
  /* 本周重排后的"已应用"回执：{ ws, id, title, before, after, blocks } */
  let weekApplied = null;
  let toastTimer = null;
  let installPrompt = null;

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (err) { /* ignore quota */ }
  }

  function snapshotState() {
    return clone({
      tasks: state.tasks,
      blocks: state.blocks,
      courses: state.courses,
      events: state.events,
      profile: state.profile,
      capacityOverrides: state.capacityOverrides,
      weekBoost: state.weekBoost
    });
  }

  function pushVersion(label) {
    state.versions.unshift({
      id: uid('v'),
      at: nowStamp(),
      label: label,
      snapshot: snapshotState()
    });
    state.versions = state.versions.slice(0, 20);
  }

  function restoreVersion(id) {
    const v = state.versions.find(function (x) { return x.id === id; });
    if (!v) return;
    const current = snapshotState();
    state.versions.unshift({ id: uid('v'), at: nowStamp(), label: '恢复前 · ' + v.label, snapshot: current });
    state.versions = state.versions.slice(0, 20);
    const snap = v.snapshot;
    state.tasks = clone(snap.tasks);
    state.blocks = clone(snap.blocks);
    state.courses = clone(snap.courses);
    state.events = clone(snap.events || []);
    state.profile = clone(snap.profile);
    state.capacityOverrides = clone(snap.capacityOverrides || {});
    state.weekBoost = clone(snap.weekBoost || {});
    state.activeFocus = null;
    state.lastChange = null;
    save();
    renderAll();
    toast('已恢复到「' + v.label + '」');
  }

  function toast(message) {
    const el = $('#toast');
    el.textContent = message;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-visible'); }, 2400);
  }

  /* ----------------------------------------------------------------------
     计算：周负荷、16 周推演、空闲时间
     ---------------------------------------------------------------------- */
  function activeTasks() {
    return state.tasks.filter(function (t) { return t.status !== 'done'; });
  }

  function weekStartOfToday() {
    return startOfWeek(state.today);
  }

  function planningWeekStart() {
    return dayOfWeek(state.today) === 7 ? addDays(state.today, 1) : startOfWeek(state.today);
  }

  function tasksInWeek(weekStart) {
    return activeTasks().filter(function (t) { return isSameWeek(dueDate(t), weekStart); });
  }

  function weekRequired(weekStart) {
    return tasksInWeek(weekStart).reduce(function (sum, t) { return sum + remainingMin(t); }, 0);
  }

  function weekAvailable(weekStart) {
    const base = state.capacityOverrides[weekStart] != null ? state.capacityOverrides[weekStart] : state.profile.weeklyCapacityMin;
    return Math.max(0, base + (state.weekBoost[weekStart] || 0));
  }

  function weekLoad(weekStart) {
    const required = weekRequired(weekStart);
    const available = weekAvailable(weekStart);
    return {
      weekStart: weekStart,
      weekEnd: addDays(weekStart, 6),
      weekNo: weekNumber(weekStart),
      required: required,
      available: available,
      gap: Math.max(0, required - available),
      ratio: available > 0 ? required / available : 99,
      tasks: tasksInWeek(weekStart)
    };
  }

  function projection() {
    const out = [];
    const current = weekStartOfToday();
    for (let i = 0; i < state.profile.weeks; i++) {
      const ws = addDays(state.profile.semesterStart, i * 7);
      const load = weekLoad(ws);
      load.current = ws === current;
      out.push(load);
    }
    return out;
  }

  function busiestDueDay(weekStart) {
    const counts = {};
    tasksInWeek(weekStart).forEach(function (t) {
      const d = dueDate(t);
      counts[d] = (counts[d] || 0) + 1;
    });
    let best = null;
    Object.keys(counts).forEach(function (d) {
      if (!best || counts[d] > counts[best]) best = d;
    });
    if (!best) return null;
    return {
      date: best,
      count: counts[best],
      tasks: tasksInWeek(weekStart).filter(function (t) { return dueDate(t) === best; })
    };
  }

  function freeSlots(date) {
    const day = dayOfWeek(date);
    const busy = [];
    state.courses.forEach(function (c) {
      if (c.day === day) busy.push([timeToMin(c.start), timeToMin(c.end)]);
    });
    state.blocks.forEach(function (b) {
      if (b.date === date) busy.push([timeToMin(b.start), timeToMin(b.end)]);
    });
    state.events.forEach(function (e) {
      if (e.date === date) busy.push([timeToMin(e.start), timeToMin(e.end)]);
    });
    busy.sort(function (a, b) { return a[0] - b[0]; });
    const merged = [];
    busy.forEach(function (it) {
      const last = merged[merged.length - 1];
      if (last && it[0] <= last[1]) last[1] = Math.max(last[1], it[1]);
      else merged.push([it[0], it[1]]);
    });
    const winStart = 8 * 60;
    const winEnd = 22 * 60;
    const out = [];
    let cur = winStart;
    merged.forEach(function (it) {
      if (it[0] > cur) out.push({ start: cur, end: Math.min(it[0], winEnd) });
      cur = Math.max(cur, it[1]);
    });
    if (cur < winEnd) out.push({ start: cur, end: winEnd });
    let result = out.filter(function (s) { return s.end - s.start >= 25; });
    if (date === state.today) {
      result = result.map(function (s) {
        return { start: Math.max(s.start, DEMO_NOW_MIN + 8), end: s.end };
      }).filter(function (s) { return s.end - s.start >= 25; });
    }
    return result;
  }

  function plannedMinutesOn(date) {
    return state.blocks.filter(function (b) { return b.date === date; })
      .reduce(function (sum, b) { return sum + (timeToMin(b.end) - timeToMin(b.start)); }, 0);
  }

  function addBlock(task, step, date, start, end) {
    state.blocks.push({
      id: uid('b'), taskId: task.id, stepId: step.id,
      date: date, start: minToTime(start), end: minToTime(end), status: 'planned'
    });
  }

  function autoSchedule(weekStart) {
    const end = addDays(weekStart, 6);
    state.blocks = state.blocks.filter(function (b) { return !(b.date >= weekStart && b.date <= end && b.status !== 'done'); });
    const budget = weekAvailable(weekStart);
    let left = budget;
    const tasks = tasksInWeek(weekStart).slice().sort(function (a, b) {
      return dueDate(a).localeCompare(dueDate(b)) || (a.priority === 'high' ? -1 : 1);
    });
    const days = [];
    for (let i = 0; i < 7; i++) days.push(addDays(weekStart, i));

    tasks.forEach(function (task) {
      normalizeTaskSteps(task);
      task.steps.forEach(function (step) {
        if (step.done) return;
        let rem = step.minutes;
        days.forEach(function (date) {
          if (rem <= 0 || left <= 0) return;
          if (date > dueDate(task)) return;
          const used = plannedMinutesOn(date);
          let dayLeft = Math.max(0, state.profile.dailyCapMin - used);
          if (dayLeft < 25) return;
          const slots = freeSlots(date);
          slots.forEach(function (slot) {
            if (rem <= 0 || left <= 0 || dayLeft < 25) return;
            const take = Math.min(rem, left, dayLeft, 90, slot.end - slot.start);
            if (take < 25) return;
            addBlock(task, step, date, slot.start, slot.start + take);
            rem -= take;
            left -= take;
            dayLeft -= take;
          });
        });
      });
    });
    state.lastChange = null;
    save();
  }

  function normalizeTaskSteps(task) {
    if (!task.steps || !task.steps.length) return;
    const total = task.steps.reduce(function (sum, st) { return sum + st.minutes; }, 0);
    if (!total || total === task.estimateMin) return;
    const ratio = task.estimateMin / total;
    task.steps.forEach(function (st) {
      st.minutes = Math.max(5, Math.round(st.minutes * ratio / 5) * 5);
    });
  }

  function scheduleTask(task) {
    normalizeTaskSteps(task);
    state.blocks = state.blocks.filter(function (b) { return b.taskId !== task.id || b.status === 'done'; });
    let rem = remainingMin(task);
    if (rem <= 0) return [];
    const added = [];
    let date = state.today;
    const limit = dueDate(task);
    let guard = 0;
    while (rem > 0 && date <= limit && guard < 30) {
      guard++;
      let dayLeft = Math.max(0, state.profile.dailyCapMin - plannedMinutesOn(date));
      const slots = freeSlots(date);
      for (let i = 0; i < slots.length && rem > 0; i++) {
        const slot = slots[i];
        const take = Math.min(rem, dayLeft, 90, slot.end - slot.start);
        if (take < 25) continue;
        addBlock(task, currentStep(task) || task.steps[0], date, slot.start, slot.start + take);
        added.push(date);
        rem -= take;
        dayLeft -= take;
      }
      date = addDays(date, 1);
    }
    return added;
  }

  function previewTask(task) {
    let rem = task.estimateMin;
    const out = [];
    let date = state.today;
    let guard = 0;
    while (date <= dueDate(task) && rem > 0 && guard < 20 && out.length < 4) {
      guard++;
      const slots = freeSlots(date);
      for (let i = 0; i < slots.length && rem > 0 && out.length < 4; i++) {
        const slot = slots[i];
        const take = Math.min(rem, 90, slot.end - slot.start);
        if (take < 25) continue;
        out.push({ date: date, start: minToTime(slot.start), end: minToTime(slot.start + take) });
        rem -= take;
      }
      date = addDays(date, 1);
    }
    return { rows: out, left: rem };
  }

  /* ----------------------------------------------------------------------
     模板：公共片段
     ---------------------------------------------------------------------- */
  function msgMeta(time, name) {
    return '<div class="msg__meta"><span class="avatar">AI</span><span class="msg__name">' +
      esc(name || '学习管家') + '</span><span class="msg__time">' + esc(time) + '</span></div>';
  }

  function tag(text, kind) {
    return '<span class="tag ' + (kind ? 'tag--' + kind : '') + '">' + esc(text) + '</span>';
  }

  function chips(arr) {
    return '<div class="chips">' + arr.map(function (c) {
      return '<button class="chip ' + (c.primary ? 'chip--primary' : '') + '" type="button" data-act="' + c.act + '">' + esc(c.label) + '</button>';
    }).join('') + '</div>';
  }

  /* ----------------------------------------------------------------------
     P01 对话 · 今天
     ---------------------------------------------------------------------- */
  function renderP01() {
    const today = state.today;
    const day = dayOfWeek(today);
    $('#p01Date').textContent = fmtDateWeek(today);

    const courses = state.courses.filter(function (c) { return c.day === day; })
      .slice().sort(function (a, b) { return a.start.localeCompare(b.start); });
    const blocks = state.blocks.filter(function (b) { return b.date === today; })
      .slice().sort(function (a, b) { return a.start.localeCompare(b.start); });
    const events = state.events.filter(function (e) { return e.date === today; });
    const total = courses.reduce(function (s, c) { return s + timeToMin(c.end) - timeToMin(c.start); }, 0) +
      blocks.reduce(function (s, b) { return s + timeToMin(b.end) - timeToMin(b.start); }, 0);

    const taskBlocks = blocks.map(function (b) {
      const t = taskById(b.taskId);
      if (!t) return null;
      const step = stepById(t, b.stepId) || currentStep(t);
      return { type: 'task', start: b.start, end: b.end, title: t.title, meta: '任务 · ' + (step ? step.title : ''), len: fmtDurShort(timeToMin(b.end) - timeToMin(b.start)), block: b };
    }).filter(Boolean);

    const first = taskBlocks[0];
    const greeting = courses.length || blocks.length
      ? '早上好。今天 ' + courses.length + ' 节课、' + blocks.length + ' 件事，共 <b>' + fmtDur(total) + '</b>。' +
        (first ? '先做「' + esc(taskById(first.block.taskId).title) + '」，' + fmtDur(timeToMin(first.end) - timeToMin(first.start)) + '。' : '')
      : '早上好。今天没有排课，也没有排任务。可以粘贴一条通知，或者看看这周装不装得下。';

    const rows = courses.map(function (c) {
      return '<div class="sched">' +
        '<i class="sched__bar"></i>' +
        '<span class="sched__time">' + esc(c.start) + '</span>' +
        '<span class="sched__body"><b class="sched__title">' + esc(c.name) + '</b><em class="sched__meta">' + esc(c.location || '课程') + ' · 课程</em></span>' +
        '<span class="sched__len">' + fmtDurShort(timeToMin(c.end) - timeToMin(c.start)) + '</span>' +
        '</div>';
    }).concat(taskBlocks.map(function (b) {
      return '<div class="sched sched--task" data-act="start-block" data-id="' + b.block.id + '" role="button" tabindex="0">' +
        '<i class="sched__bar"></i>' +
        '<span class="sched__time">' + esc(b.start) + '</span>' +
        '<span class="sched__body"><b class="sched__title">' + esc(b.title) + '</b><em class="sched__meta">' + esc(b.meta) + '</em></span>' +
        '<span class="sched__len">' + esc(b.len) + '</span>' +
        '</div>';
    })).concat(events.map(function (e) {
      return '<div class="sched">' +
        '<i class="sched__bar"></i>' +
        '<span class="sched__time">' + esc(e.start) + '</span>' +
        '<span class="sched__body"><b class="sched__title">' + esc(e.title) + '</b><em class="sched__meta">固定安排</em></span>' +
        '<span class="sched__len">' + fmtDurShort(timeToMin(e.end) - timeToMin(e.start)) + '</span>' +
        '</div>';
    })).join('');

    const free = freeSlots(today).reduce(function (s, x) { return s + (x.end - x.start); }, 0);
    const week = weekLoad(planningWeekStart());
    const next = taskBlocks[0];
    const meeting = state.events.some(function (e) { return e.date === today && /班会/.test(e.title); });

    const changeCard = state.lastChange ? (
      '<article class="msg msg--ai">' + msgMeta(state.lastChange.at || '刚刚') +
        '<p class="msg__text">' + esc(state.lastChange.text || '已经按你说的改好了。') + '</p>' +
        '<div class="card card--flat diff">' +
          '<div class="card__head"><span class="prov">' + esc(state.lastChange.label || ('已调整 ' + (state.lastChange.rows ? state.lastChange.rows.length : 1) + ' 处')) + '</span>' +
          '<button class="link" type="button" data-act="undo-last">撤销</button></div>' +
          (state.lastChange.rows || []).map(function (r) {
            return '<div class="diff__row"><span>' + esc(r[0]) + '</span><span class="to">' + esc(r[1]) + '</span></div>';
          }).join('') +
          (state.lastChange.impact ? '<p class="card__note">' + esc(state.lastChange.impact.text) + ' <button class="link" type="button" data-go="p03">看三个走法 →</button></p>' : '') +
        '</div>' +
      '</article>'
    ) : '';

    $('#p01Body').innerHTML =
      '<article class="msg msg--ai">' + msgMeta('08:12') +
        '<p class="msg__text">' + greeting + '</p>' +
        '<div class="card">' +
          '<div class="card__head"><span class="prov">算法 · 今日时间块</span>' + tag(total <= 480 ? '装得下' : '偏满', total <= 480 ? '' : 'warn') + '</div>' +
          (rows || '<p class="card__note">今天还没有排任何事。</p>') +
          '<div class="card__foot"><span>今天还可排 ' + fmtDurShort(free) + '</span></div>' +
          (next ? '<div class="card__actions"><button class="btn btn--primary" type="button" data-act="start-block" data-id="' + next.block.id + '">开始 ' + esc(next.start) + ' 这一件</button></div>' : '') +
        '</div>' +
        '<div class="chips">' +
          '<button class="chip" type="button" data-act="confirm-day">就按这个来</button>' +
          (meeting ? '' : '<button class="chip" type="button" data-act="add-meeting">晚上有班会</button>') +
          '<button class="chip" type="button" data-go="p03">这周装得下吗</button>' +
        '</div>' +
        '<div class="card card--flat" style="margin-top:10px">' +
          '<div class="card__head"><span class="prov">算法 · 本周</span>' + tag(week.gap > 0 ? '差 ' + fmtDurShort(week.gap) : '装得下', week.gap > 0 ? 'danger' : '') + '</div>' +
          '<p class="card__note" style="border:0;padding:0;margin-top:6px">需要 ' + fmtDur(week.required) + '，可排 ' + fmtDur(week.available) + '。<button class="link" type="button" data-go="p03">看三个走法 →</button></p>' +
        '</div>' +
        '<p class="msg__text muted" style="margin-top:10px">想改哪一件，直接说；任务、课表和版本都在「我的」。</p>' +
      '</article>' +
      (meeting ? '<article class="msg msg--user"><p class="bubble">晚上 8 点有班会，20:00 后别排事。</p><span class="msg__time">08:15</span></article>' : '') +
      changeCard;

    save();
  }

  /* ----------------------------------------------------------------------
     P02 新任务
     ---------------------------------------------------------------------- */
  function renderP02() {
    const draft = state.draft;
    if (!draft) {
      $('#p02Body').innerHTML =
        '<article class="msg msg--ai">' + msgMeta('14:31') +
          '<p class="msg__text">把群通知粘进来，我先按规则拆成任务，假设会标出来；也可以直接手动填。</p>' +
          '<div class="empty">' +
            '<p class="empty__title">试试粘贴一段通知</p>' +
            '<p>例如「下周三前交数据库实验报告，约 4 小时，可 2 人组队」<br>不连 AI 也能手动填。</p>' +
            '<div class="chips" style="margin-top:10px">' +
              '<button class="chip" type="button" data-act="example">填入示例</button>' +
              '<button class="chip chip--primary" type="button" data-act="manual">手动填写</button>' +
            '</div>' +
          '</div>' +
        '</article>';
      return;
    }

    const taskLike = {
      title: draft.title, estimateMin: draft.estimateMin, due: draft.dueDate + 'T' + draft.dueTime,
      category: draft.category, priority: draft.priority, steps: draft.steps
    };
    const place = previewTask(taskLike);
    const dueLabel = fmtDateWeek(draft.dueDate);

    $('#p02Body').innerHTML =
      '<article class="msg msg--user"><div class="bubble bubble--quote"><span class="bubble__label">' + esc(draft.source || '粘贴内容') + '</span>' + esc(draft.raw) + '</div></article>' +
      '<article class="msg msg--ai">' + msgMeta('14:32') +
        '<p class="msg__text">先按规则拆成 1 个任务、' + draft.steps.length + ' 个步骤，其中 ' + draft.assumptions.length + ' 处是我的假设，你确认一下。</p>' +
        '<div class="card">' +
          '<div class="card__head"><span class="prov">本地解析 · 待确认</span>' + tag(draft.priority === 'high' ? '高' : '中', 'warn') + '</div>' +
          '<input class="title-input" type="text" value="' + esc(draft.title) + '" data-draft="title" aria-label="任务名">' +
          '<div class="form-grid">' +
            '<label class="field">截止日期<input type="date" value="' + esc(draft.dueDate) + '" data-draft="dueDate"></label>' +
            '<label class="field">截止时间<input type="time" value="' + esc(draft.dueTime) + '" data-draft="dueTime"></label>' +
            '<label class="field">预计（小时）<input type="number" min="0.5" step="0.5" value="' + (draft.estimateMin / 60).toFixed(1).replace('.0', '') + '" data-draft="estimateH"></label>' +
            '<label class="field">分类<input type="text" value="' + esc(draft.category) + '" data-draft="category"></label>' +
            '<label class="field field--full">优先级<select data-draft="priority">' +
              '<option value="high"' + (draft.priority === 'high' ? ' selected' : '') + '>高</option>' +
              '<option value="mid"' + (draft.priority === 'mid' ? ' selected' : '') + '>中</option>' +
              '<option value="low"' + (draft.priority === 'low' ? ' selected' : '') + '>低</option>' +
            '</select></label>' +
          '</div>' +
          '<div class="steps p02-steps">' + draft.steps.map(function (s, i) {
            return '<div class="step"><span class="step__no">' + pad2(i + 1) + '</span><span class="step__name">' + esc(s.title) + '</span><span class="step__t">' + fmtDurShort(s.minutes) + '</span></div>';
          }).join('') + '</div>' +
          (draft.assumptions.length ? '<div class="assume"><b>假设</b><span>' + esc(draft.assumptions.join('；')) + '</span></div>' : '') +
          '<div class="place"><div class="card__head"><span class="prov">算法 · 排入位置</span><span class="tag tag--ghost">待确认</span></div>' +
            (place.rows.length ? place.rows.map(function (r) {
              return '<div class="place__row"><span class="place__d">' + fmtDate(r.date).replace('月', '/').replace('日', '') + '</span><span>' + r.start + '–' + r.end + ' · 共 ' + fmtDurShort(timeToMin(r.end) - timeToMin(r.start)) + '</span><span class="place__t">' + (place.left > 0 ? '未排完' : '已排') + '</span></div>';
            }).join('') : '<p class="card__note">截止前没有足够空档，确认后我会排到最近可用时间。</p>') +
          '</div>' +
          '<div class="p02-actions"><button class="btn btn--primary" type="button" data-act="confirm-draft">确认，排进 ' + esc(fmtDate(draft.dueDate)) + '</button>' +
          '<button class="btn btn--ghost" type="button" data-act="edit-draft">改一下</button></div>' +
          '<p class="foot-note">确认后才写入课表 · 一步撤销</p>' +
        '</div>' +
        '<p class="msg__text muted">截止按 ' + esc(dueLabel) + ' 算，排期只落在截止前。</p>' +
      '</article>';
  }

  /* ----------------------------------------------------------------------
     P03 本周
     ---------------------------------------------------------------------- */
  function buildWeekStrategies(load) {
    const tasks = load.tasks.slice().sort(function (a, b) { return b.estimateMin - a.estimateMin; });
    const biggest = tasks[0] || null;
    const db = tasks.find(function (t) { return /数据库/.test(t.title); }) || biggest;
    const gap = load.gap;
    const list = [];
    if (biggest) {
      const save = Math.min(240, Math.max(60, biggest.estimateMin - 60));
      list.push({
        id: 1, title: '砍范围', task: biggest, verb: '省',
        desc: biggest.title + '先交 1500 字提纲',
        save: save, cost: '下周补 3h',
        gapAfter: Math.max(0, gap - save)
      });
    }
    if (db) {
      const save = Math.min(120, Math.max(30, db.estimateMin - 60));
      list.push({
        id: 2, title: '缩交付', task: db, verb: '省',
        desc: '实验报告只交 ER 图与建表',
        save: save, cost: '扣 2 分',
        gapAfter: Math.max(0, gap - save)
      });
    }
    list.push({
      id: 3, title: '借周末', task: null, verb: '补',
      desc: '周六补 6 小时', save: 360, cost: '连续 9 天',
      gapAfter: Math.max(0, gap - 360)
    });
    return list;
  }

  function renderP03() {
    const ws = planningWeekStart();
    const load = weekLoad(ws);
    const strategies = buildWeekStrategies(load);
    const selected = strategies.find(function (s) { return s.id === state.weekStrategy; }) || strategies[0];
    const busy = busiestDueDay(ws);
    const tagText = load.gap > 0 ? '超载' : '装得下';
    const pct = load.available > 0 ? Math.min(100, Math.round(load.required / load.available * 100)) : 100;
    const hasBlocks = state.blocks.some(function (b) { return isSameWeek(b.date, ws); });
    const applied = weekApplied && weekApplied.ws === ws ? weekApplied : null;
    const appliedCard = applied ? (
      '<div class="card applied">' +
        '<div class="card__head"><span class="prov">已应用 · ' + (applied.id ? '方案 ' + applied.id + ' ' : '') + esc(applied.title) + '</span>' + tag('已生效') + '</div>' +
        '<div class="diff">' +
          '<div class="diff__row"><span>需要</span><span class="to">' + fmtDurShort(applied.before.required) + ' → ' + fmtDurShort(applied.after.required) + '</span></div>' +
          '<div class="diff__row"><span>缺口</span><span class="to">' + (applied.before.gap > 0 ? '−' + fmtDurShort(applied.before.gap) : '无') + ' → ' + (applied.after.gap > 0 ? '−' + fmtDurShort(applied.after.gap) : '已排下') + '</span></div>' +
          '<div class="diff__row"><span>时间块</span><span class="to">' + applied.before.blocks + ' → ' + applied.blocks + ' 块</span></div>' +
        '</div>' +
        '<p class="card__note">' + (applied.after.gap > 0 ? '还差 ' + fmtDurShort(applied.after.gap) + '，可以再选一个走法叠加。' : '这周已经排得下。') + '</p>' +
        '<div class="card__actions">' +
          '<button class="btn btn--ghost" type="button" data-act="undo-last">撤销</button>' +
          '<button class="btn btn--primary" type="button" data-go="p04">开始专注</button>' +
        '</div>' +
      '</div>'
    ) : '';
    const weekBlocks = state.blocks.filter(function (b) { return isSameWeek(b.date, ws); })
      .slice().sort(function (a, b) { return (a.date + a.start).localeCompare(b.date + b.start); });

    $('#p03Meta').textContent = fmtRange(ws, addDays(ws, 6));
    $('#p03Body').innerHTML =
      '<article class="msg msg--user"><p class="bubble">这周还做得完吗？</p><span class="msg__time">20:41</span></article>' +
      '<article class="msg msg--ai">' + msgMeta('20:41') +
        '<p class="msg__text">' + (load.gap > 0
          ? '装不下。这一周差 <b>' + fmtDur(load.gap) + '</b>。'
          : '装得下。还能空出 <b>' + fmtDur(Math.max(0, load.available - load.required)) + '</b>。') + '</p>' +
        '<div class="card">' +
          '<div class="card__head"><span class="prov">算法 · 本周负荷</span>' + tag(tagText, load.gap > 0 ? 'danger' : '') + '</div>' +
          '<p class="week-line">第 ' + load.weekNo + ' 周 · <b>' + fmtRange(ws, addDays(ws, 6)) + '</b> · ' + load.tasks.length + ' 个任务</p>' +
          '<div class="stats">' +
            '<div class="stat"><span class="stat__k">需要</span><span class="stat__v">' + fmtDurShort(load.required) + '</span></div>' +
            '<div class="stat"><span class="stat__k">可排</span><span class="stat__v">' + fmtDurShort(load.available) + '</span></div>' +
            '<div class="stat ' + (load.gap > 0 ? 'stat--danger' : '') + '"><span class="stat__k">' + (load.gap > 0 ? '缺口' : '余量') + '</span><span class="stat__v">' + (load.gap > 0 ? '−' : '') + fmtDurShort(load.gap > 0 ? load.gap : load.available - load.required) + '</span></div>' +
          '</div>' +
          '<div class="loadbar"><span class="is-ok" style="width:' + Math.min(100, 100 / Math.max(load.ratio, 0.01)) + '%"></span>' + (load.gap > 0 ? '<span class="is-over" style="flex:1"></span>' : '') + '</div>' +
          (busy ? '<p class="card__note"><b>' + DAY_NAMES[parseDate(busy.date).getDay()] + '最挤</b>：' + busy.tasks.map(function (t) { return esc(t.title); }).join('、') + '同一天。' : '') +
        '</div>' +
        (load.gap > 0 ? (function () {
          const best = strategies.length ? Math.min.apply(null, strategies.map(function (x) { return x.gapAfter; })) : load.gap;
          return '<p class="msg__text">' + (best > 0
            ? '三个走法都补不平 ' + fmtDur(load.gap) + '。先砍范围，周末留给你自己。'
            : '有走法能把 ' + fmtDur(load.gap) + ' 补平，选一个你能接受的代价。') + '</p>';
        })() : '<p class="msg__text">这周排得下，直接按截止倒排就行。</p>') +
      '</article>' +
      (applied ? appliedCard : '') +
      (load.gap > 0 ? '<div class="options" data-options>' + strategies.map(function (s) {
        return '<button class="option ' + (s.id === selected.id ? 'is-on' : '') + '" type="button" data-week-strategy="' + s.id + '">' +
          '<span class="option__no">0' + s.id + '</span>' +
          '<span class="option__body"><span class="option__title">' + esc(s.title) + (s.id === selected.id ? ' ' + '<span class="tag">推荐</span>' : '') + '<span class="option__gap">' + (s.gapAfter > 0 ? '仍超 ' + fmtDurShort(s.gapAfter) : '刚好排下') + '</span></span>' +
          '<span class="option__desc">' + esc(s.desc) + ' · <span class="save">' + esc(s.verb || '省') + ' ' + fmtDurShort(s.save) + '</span>，<span class="cost">' + esc(s.cost) + '</span></span></span>' +
          '<span class="option__check">✓</span>' +
        '</button>';
      }).join('') + '</div>' : '') +
      (applied ? '' : '<div class="screen-actions"><button class="btn btn--primary" type="button" data-act="apply-week">' +
            (load.gap > 0 ? '按方案 ' + selected.id + ' 重排' : '按截止重新排期') + '</button></div>' +
          '<p class="foot-note">' + (load.gap > 0 ? '重排后仍超载，可继续拆 · 一步撤销' : '只会改任务时间块 · 可撤销') + '</p>') +
      (hasBlocks ? '<div class="data-head"><h2>已排时间块</h2><span class="link" style="cursor:default">' + weekBlocks.length + ' 块</span></div>' +
        '<div class="block-list">' + weekBlocks.slice(0, 8).map(function (b) {
          const t = taskById(b.taskId);
          return '<div class="block-row"><span class="block-row__date">' + (parseDate(b.date).getMonth() + 1) + '/' + parseDate(b.date).getDate() + '</span>' +
            '<span class="block-row__title">' + esc(t ? t.title : '已删除任务') + '</span><span class="block-row__time">' + b.start + '–' + b.end + '</span></div>';
        }).join('') + '</div>' : '');

    save();
  }

  /* ----------------------------------------------------------------------
     P04 专注
     ---------------------------------------------------------------------- */
  function pickFocus() {
    const todayBlocks = state.blocks.filter(function (b) { return b.date === state.today && b.status !== 'done'; });
    if (todayBlocks.length) {
      const b = todayBlocks[0];
      const t = taskById(b.taskId);
      if (t && t.status !== 'done') {
        const step = stepById(t, b.stepId) || currentStep(t);
        if (step) return { taskId: t.id, stepId: step.id, blockId: b.id };
      }
    }
    const task = activeTasks().slice().sort(function (a, b) { return dueDate(a).localeCompare(dueDate(b)); })[0];
    if (!task) return null;
    const step = currentStep(task);
    return step ? { taskId: task.id, stepId: step.id, blockId: null } : null;
  }

  function startFocus(pref) {
    pauseFocus();
    focusDone = null;
    const pick = pref || state.activeFocus || pickFocus();
    if (!pick) { focusSession = null; return; }
    const task = taskById(pick.taskId);
    const step = task && stepById(task, pick.stepId);
    if (!task || !step || step.done) {
      const next = task ? currentStep(task) : null;
      if (!task || !next) { focusSession = null; return; }
      pick.stepId = next.id;
    }
    state.activeFocus = { taskId: pick.taskId, stepId: pick.stepId, blockId: pick.blockId || null };
    focusSession = { taskId: pick.taskId, stepId: pick.stepId, blockId: pick.blockId || null, baseSec: 0, startedAt: null, paused: true, timer: null };
    resumeFocus();
    renderP04();
  }

  function focusElapsedSec() {
    if (!focusSession) return 0;
    const running = focusSession.startedAt ? (Date.now() - focusSession.startedAt) / 1000 : 0;
    return focusSession.baseSec + running;
  }

  function resumeFocus() {
    if (!focusSession || !focusSession.paused) return;
    focusSession.paused = false;
    focusSession.startedAt = Date.now();
    clearInterval(focusSession.timer);
    focusSession.timer = setInterval(tickFocus, 1000);
    tickFocus();
  }

  function pauseFocus() {
    if (!focusSession || focusSession.paused) return;
    focusSession.baseSec = focusElapsedSec();
    focusSession.startedAt = null;
    focusSession.paused = true;
    clearInterval(focusSession.timer);
    focusSession.timer = null;
  }

  function tickFocus() {
    if (!focusSession) return;
    const task = taskById(focusSession.taskId);
    const step = task && stepById(task, focusSession.stepId);
    if (!task || !step) return;
    const total = step.minutes * 60;
    const left = Math.max(0, total - focusElapsedSec());
    const timeEl = $('#focusTime');
    const barEl = $('#focusBar');
    if (timeEl) timeEl.textContent = fmtClock(left);
    if (barEl) barEl.style.width = Math.min(100, ((total - left) / total) * 100) + '%';
    const mins = Math.floor(focusElapsedSec() / 60);
    const elapsedEl = $('#focusElapsed');
    const sessionEl = $('#focusSession');
    const todayEl = $('#focusToday');
    const weekEl = $('#focusWeek');
    if (elapsedEl) elapsedEl.textContent = fmtClock(focusElapsedSec());
    if (sessionEl) sessionEl.textContent = fmtClock(focusElapsedSec());
    if (todayEl) {
      const base = state.focusLog.filter(function (l) { return l.date === state.today; }).reduce(function (s2, l) { return s2 + l.minutes; }, 0);
      todayEl.textContent = fmtDurShort(base + mins);
    }
    if (weekEl) {
      const ws = startOfWeek(state.today);
      const base = state.focusLog.filter(function (l) { return isSameWeek(l.date, ws); }).reduce(function (s2, l) { return s2 + l.minutes; }, 0);
      weekEl.textContent = fmtDurShort(base + mins);
    }
  }

  function renderFocusDone() {
    const d = focusDone;
    const task = taskById(d.taskId);
    const diff = d.actualMin - d.estimateMin;
    const todayFocus = state.focusLog.filter(function (l) { return l.date === state.today; }).reduce(function (s, l) { return s + l.minutes; }, 0);
    const weekStart = startOfWeek(state.today);
    const weekFocus = state.focusLog.filter(function (l) { return isSameWeek(l.date, weekStart); }).reduce(function (s, l) { return s + l.minutes; }, 0);
    const steps = task ? task.steps : [];

    $('#p04Body').innerHTML =
      '<div class="focus-done">' +
        '<p class="focus-done__k">已完成</p>' +
        '<h2 class="focus-done__title">' + esc(d.title) + '</h2>' +
        '<p class="focus-done__time">' + fmtDurShort(d.actualMin) + '</p>' +
        '<p class="focus-done__sub">预估 ' + fmtDurShort(d.estimateMin) + ' · ' + d.stepCount + ' 步 · ' +
          (diff === 0 ? '和预估刚好一致' : '比预估' + (diff > 0 ? '多 ' : '少 ') + fmtDurShort(Math.abs(diff))) + '</p>' +
      '</div>' +
      '<div class="card"><div class="card__head"><span class="prov">全部步骤</span>' + tag('已结项') + '</div>' +
        '<div class="focus-steps">' + steps.map(function (s) {
          return '<div class="focus-step is-done"><span class="focus-step__mark">✓</span>' +
            '<span class="focus-step__name">' + esc(s.title) + '</span>' +
            '<span class="focus-step__t">' + fmtDurShort(s.minutes) + '</span></div>';
        }).join('') + '</div>' +
      '</div>' +
      '<div class="focus-stats"><div><span>本次</span><b>' + fmtDurShort(d.minutes) + '</b></div>' +
        '<div><span>今日</span><b>' + fmtDurShort(todayFocus) + '</b></div>' +
        '<div><span>本周</span><b>' + fmtDurShort(weekFocus) + '</b></div></div>' +
      '<div class="screen-actions">' +
        '<button class="btn btn--ghost" type="button" data-go="p01">回对话</button>' +
        '<button class="btn btn--primary" type="button" data-act="open-review">去复盘校准</button>' +
      '</div>' +
      '<p class="foot-note">实际用时已回填 · 复盘页会更新估时系数</p>';
  }

  function renderP04() {
    const el = $('#p04');
    if (el) el.classList.toggle('is-done', !!focusDone && !focusSession);
    if (!focusSession && focusDone) { renderFocusDone(); return; }
    if (!focusSession) {
      const pick = pickFocus();
      if (!pick) {
        $('#p04Body').innerHTML = '<div class="empty"><p class="empty__title">今天没有要做的任务</p><p>去「对话」里加一件，或在「我的」里排期。</p><div class="chips" style="justify-content:center"><button class="chip chip--primary" data-go="p02">加一件</button></div></div>';
        return;
      }
      startFocus(pick);
      return;
    }
    const task = taskById(focusSession.taskId);
    const step = task && stepById(task, focusSession.stepId);
    if (!task || !step) { focusSession = null; renderP04(); return; }
    const idx = task.steps.findIndex(function (s) { return s.id === step.id; });
    const doneSteps = task.steps.filter(function (s) { return s.done; }).length;
    const total = step.minutes * 60;
    const left = Math.max(0, total - focusElapsedSec());
    const todayFocus = state.focusLog.filter(function (l) { return l.date === state.today; }).reduce(function (s, l) { return s + l.minutes; }, 0);
    const weekStart = startOfWeek(state.today);
    const weekFocus = state.focusLog.filter(function (l) { return isSameWeek(l.date, weekStart); }).reduce(function (s, l) { return s + l.minutes; }, 0);
    const endTime = minToTime(timeToMin(step.minutes ? '00:00' : '00:00') + 0);

    $('#p04Body').innerHTML =
      '<div class="focus-lead"><span>' + esc(task.title) + ' · 第 ' + (idx + 1) + ' 步</span>' + tag('专注中') + '</div>' +
      '<div class="focus-hero"><p class="focus-hero__k">剩余</p><p class="focus-hero__time" id="focusTime">' + fmtClock(left) + '</p>' +
        '<p class="focus-hero__sub">预计 ' + fmtDur(step.minutes) + ' · 已专注 <span id="focusElapsed">' + fmtClock(focusElapsedSec()) + '</span></p>' +
        '<div class="focus-bar"><span id="focusBar" style="width:' + Math.min(100, ((total - left) / total) * 100) + '%"></span></div></div>' +
      '<div class="task-progress"><span>今天 ' + esc(task.title) + '</span><span class="tag tag--ghost">第 ' + (idx + 1) + ' / ' + task.steps.length + ' 步</span></div>' +
      '<div class="card"><div class="card__head"><span class="prov">第 ' + (idx + 1) + ' 步 · ' + esc(step.title) + '</span><span class="tag tag--ghost">' + fmtDurShort(step.minutes) + '</span></div>' +
        '<div class="focus-steps">' + task.steps.map(function (s, i) {
          const cls = s.done ? 'is-done' : (s.id === step.id ? 'is-now' : '');
          return '<div class="focus-step ' + cls + '"><span class="focus-step__mark">' + (s.done ? '✓' : (s.id === step.id ? '●' : pad2(i + 1))) + '</span>' +
            '<span class="focus-step__name">' + esc(s.title) + '</span><span class="focus-step__t">' + fmtDurShort(s.minutes) + '</span></div>';
        }).join('') + '</div></div>' +
      '<div class="nudge"><b>AI</b><span>先做这一步：后面几步都要用到它。卡住就说一句，我帮你看。</span></div>' +
      '<div class="focus-stats"><div><span>本段</span><b id="focusSession">' + fmtClock(focusElapsedSec()) + '</b></div><div><span>今日</span><b id="focusToday">' + fmtDurShort(todayFocus) + '</b></div><div><span>本周</span><b id="focusWeek">' + fmtDurShort(weekFocus) + '</b></div></div>' +
      '<div class="focus-actions"><button class="btn btn--ghost" type="button" data-act="toggle-focus">' + (focusSession.paused ? '继续' : '暂停') + '</button>' +
        '<button class="btn btn--primary" type="button" data-act="complete-step">完成这一步</button></div>' +
      '<p class="foot-note">通知已静音 · 完成后回填实际用时</p>';
    tickFocus();
  }

  /* ----------------------------------------------------------------------
     P05 学期
     ---------------------------------------------------------------------- */
  function peakFutureWeek(proj) {
    const current = weekStartOfToday();
    const future = proj.filter(function (w) { return w.weekStart > current && w.gap > 0; })
      .sort(function (a, b) { return b.gap - a.gap || b.required - a.required; });
    return future[0] || null;
  }

  function termFocusWeek() {
    const proj = projection();
    if (state.termFocusWeek) {
      const fixed = proj.find(function (w) { return w.weekStart === state.termFocusWeek; });
      if (fixed) return fixed;
    }
    const peak = peakFutureWeek(proj);
    if (peak) return peak;
    const current = weekStartOfToday();
    const fallback = proj.filter(function (w) { return w.weekStart >= current; })
      .sort(function (a, b) { return b.gap - a.gap || b.required - a.required; });
    return fallback[0] || proj[proj.length - 1];
  }

  function buildTermStrategies(week) {
    const tasks = week.tasks.slice().sort(function (a, b) { return b.estimateMin - a.estimateMin; });
    const biggest = tasks[0] || null;
    const gap = week.gap;
    const list = [];
    list.push({
      id: 1, title: '现在开始', task: null, verb: '补',
      desc: '每天 30 分钟，连排 4 周',
      save: 840, cost: '从现在起',
      gapAfter: Math.max(0, gap - 840)
    });
    if (biggest) {
      list.push({
        id: 2, title: '调整顺序', task: biggest, verb: '挪',
        desc: biggest.title + '挪到前一周',
        save: biggest.estimateMin, cost: '前一周 +' + fmtDurShort(biggest.estimateMin),
        gapAfter: Math.max(0, gap - biggest.estimateMin)
      });
    }
    if (biggest) {
      list.push({
        id: 3, title: '放弃一项', task: biggest, verb: '省',
        desc: biggest.title + '只做基础部分',
        save: Math.min(180, Math.max(60, biggest.estimateMin - 60)), cost: '平时分 −5',
        gapAfter: Math.max(0, gap - Math.min(180, Math.max(60, biggest.estimateMin - 60)))
      });
    }
    return list;
  }

  function renderP05() {
    const proj = projection();
    const week = termFocusWeek();
    const currentWeek = weekNumber(weekStartOfToday());
    const overdue = proj.filter(function (w) { return w.gap > 0; });
    const peak = peakFutureWeek(proj);
    const strategies = buildTermStrategies(week);
    const selected = strategies.find(function (s) { return s.id === state.termStrategy; }) || strategies[0];
    const lead = Math.max(0, week.weekNo - currentWeek);
    const overloadPct = week.available > 0 ? Math.round(week.gap / week.available * 100) : 0;
    const gapLabel = week.gap > 0 ? '超 ' + fmtDurShort(week.gap) : '余 ' + fmtDurShort(Math.max(0, week.available - week.required));
    const isPeak = peak && peak.weekStart === week.weekStart;
    const isCurrent = week.weekStart === weekStartOfToday();
    const intro = overdue.length
      ? '共 ' + overdue.length + ' 周超载。' + (isPeak ? '先看风险最高的第 ' + week.weekNo + ' 周。' : (isCurrent ? '正在看本周。' : '正在看第 ' + week.weekNo + ' 周。'))
      : '16 周都排得下。点任意周查看明细。';

    $('#p05Meta').textContent = '第 ' + currentWeek + ' 周 · ' + DAY_NAMES[parseDate(state.today).getDay()];

    const cells = proj.map(function (w) {
      const isSelected = w.weekStart === week.weekStart;
      const isCurrent = w.weekStart === weekStartOfToday();
      const isPeak = peak && peak.weekStart === w.weekStart;
      const cls = (w.gap > 0 ? 'is-over' : (w.ratio > .75 ? 'is-busy' : 'is-ok')) + (isSelected ? ' is-selected' : '');
      const status = w.gap > 0
        ? '超 ' + fmtDurShort(w.gap)
        : (w.ratio > .75 ? '偏紧' : '余 ' + fmtDurShort(Math.max(0, w.available - w.required)));
      return '<button class="week-cell ' + cls + '" type="button" data-term-week="' + w.weekStart + '" aria-pressed="' + (isSelected ? 'true' : 'false') + '">' +
        '<span class="week-cell__top"><b>第 ' + w.weekNo + ' 周</b>' +
          (isCurrent ? '<i class="week-cell__badge">本周</i>' : '') +
          (isPeak ? '<i class="week-cell__badge week-cell__badge--risk">风险</i>' : '') +
        '</span>' +
        '<span class="week-cell__date">' + fmtDate(w.weekStart).replace('月', '/').replace('日', '') + '</span>' +
        '<span class="week-cell__load">' + Math.round(w.required / 60) + 'h / ' + Math.round(w.available / 60) + 'h</span>' +
        '<span class="week-cell__status">' + status + '</span>' +
      '</button>';
    }).join('');

    const options = week.gap > 0 ? '<div class="options" data-options>' + strategies.map(function (s) {
      return '<button class="option ' + (s.id === selected.id ? 'is-on' : '') + '" type="button" data-term-strategy="' + s.id + '">' +
        '<span class="option__no">0' + s.id + '</span>' +
        '<span class="option__body"><span class="option__title">' + esc(s.title) + (s.id === selected.id ? ' <span class="tag">推荐</span>' : '') + '<span class="option__gap">' + (s.gapAfter > 0 ? '仍超 ' + fmtDurShort(s.gapAfter) : '刚好排下') + '</span></span>' +
        '<span class="option__desc">' + esc(s.desc) + ' · <span class="save">' + esc(s.verb || '省') + ' ' + fmtDurShort(s.save) + '</span>，<span class="cost">' + esc(s.cost) + '</span></span></span>' +
        '<span class="option__check">✓</span></button>';
    }).join('') + '</div>' : '';

    $('#p05Body').innerHTML =
      '<article class="msg msg--user"><p class="bubble">这学期哪几周会崩？</p><span class="msg__time">21:06</span></article>' +
      '<article class="msg msg--ai">' + msgMeta('21:06') +
        '<p class="msg__text">' + intro + '</p>' +
        '<div class="card">' +
          '<div class="card__head"><span class="prov">算法 · 16 周推演</span>' +
            tag(overdue.length ? overdue.length + ' 周超载' : '全部排得下', overdue.length ? 'danger' : '') +
          '</div>' +
          '<div class="week-links">' +
            '<button type="button" data-term-jump="current">跳到本周</button>' +
            (peak ? '<button type="button" data-term-jump="peak">看风险最高</button>' : '') +
          '</div>' +
          '<div class="week-grid">' + cells + '</div>' +
          '<div class="chart-legend"><span><i class="lg lg--ok"></i>可排</span><span><i class="lg lg--busy"></i>偏紧</span><span><i class="lg lg--over"></i>超载</span></div>' +
          '<div class="week-sum">' +
            '<span class="week-sum__k">第 ' + week.weekNo + ' 周 · ' + fmtRange(week.weekStart, week.weekEnd) + '</span>' +
            '<span class="week-sum__v">需要 ' + fmtDurShort(week.required) + ' · 可排 ' + fmtDurShort(week.available) + ' · ' + gapLabel + ' · ' + week.tasks.length + ' 个任务</span>' +
          '</div>' +
          (week.gap > 0 ? '<div class="card__actions"><button class="btn btn--primary" type="button" data-act="apply-term">按 0' + selected.id + ' 处理第 ' + week.weekNo + ' 周</button></div>' : '') +
          (week.tasks.length ? '<p class="week-sum__tasks">' + week.tasks.map(function (t) { return esc(t.title) + ' ' + fmtDurShort(remainingMin(t)); }).join(' · ') + '</p>' : '') +
        '</div>' +
      '</article>' +
      options +
      (week.gap > 0
        ? '<p class="foot-note">会把改变写进推演 · 可撤销</p>'
        : '<p class="foot-note">第 ' + week.weekNo + ' 周已经排得下 · 无需再调</p>');

    save();
  }

  /* ----------------------------------------------------------------------
     P06 复盘
     ---------------------------------------------------------------------- */
  function completedTasks() {
    return state.tasks.filter(function (t) { return t.status === 'done' && t.actualMin != null; })
      .sort(function (a, b) { return String(b.completedAt || '').localeCompare(String(a.completedAt || '')); });
  }

  function categoryCoefficient(category) {
    const list = state.tasks.filter(function (t) {
      return t.category === category && t.status === 'done' && t.actualMin != null && t.estimateMin > 0;
    });
    if (!list.length) return null;
    const est = list.reduce(function (s, t) { return s + t.estimateMin; }, 0);
    const act = list.reduce(function (s, t) { return s + t.actualMin; }, 0);
    return act / est;
  }

  function renderP06() {
    const tasks = completedTasks();
    const task = tasks.find(function (t) { return t.id === state.lastCompletedId; }) || tasks[0];
    if (!task) {
      $('#p06Meta').textContent = '—';
      $('#p06Body').innerHTML = '<div class="empty"><p class="empty__title">还没有可复盘的任务</p><p>完成一个任务，或手动记录实际用时后，这里会更新估时系数。</p><div class="chips" style="justify-content:center"><button class="chip chip--primary" data-go="p01">回对话</button></div></div>';
      return;
    }
    const actual = task.actualMin;
    const delta = actual - task.estimateMin;
    const coef = categoryCoefficient(task.category);
    const pct = Math.round(Math.abs(delta) / task.estimateMin * 100);
    $('#p06Meta').textContent = task.completedAt ? fmtDate(task.completedAt.slice(0, 10)) + ' ' + task.completedAt.slice(11, 16) : '已记录';

    $('#p06Body').innerHTML =
      '<article class="msg msg--ai">' + msgMeta('21:40') +
        '<p class="msg__text">「' + esc(task.title) + '」做完了。实际花了多久？</p>' +
      '</article>' +
      '<article class="msg msg--user"><p class="bubble">' + fmtDur(actual) + '。</p><span class="msg__time">21:41</span></article>' +
      '<article class="msg msg--ai">' + msgMeta('21:41') +
        '<p class="msg__text">记下了。' + (delta === 0 ? '和估时刚好一致。' : (delta > 0 ? '比估时多了 ' + fmtDur(delta) + '。' : '比估时少了 ' + fmtDur(-delta) + '。')) + '</p>' +
        '<div class="card"><div class="card__head"><span class="prov prov--data">数据 · 估时校准</span>' + tag('已记录') + '</div>' +
          '<div class="calib"><div class="calib__item"><span class="calib__k">预估</span><span class="calib__v">' + fmtDurShort(task.estimateMin) + '</span></div>' +
          '<div class="calib__item"><span class="calib__k">实际</span><span class="calib__v">' + fmtDurShort(actual) + '</span><span class="calib__delta">' + (delta <= 0 ? '↓' : '↑') + ' ' + pct + '%</span></div></div>' +
          '<div class="calib-bars"><div class="calib-bar-row"><span>预估</span><span class="calib-bar"><span style="width:100%"></span></span><b>' + fmtDurShort(task.estimateMin) + '</b></div>' +
          '<div class="calib-bar-row"><span>实际</span><span class="calib-bar calib-bar--now"><span style="width:' + Math.min(100, Math.round(actual / task.estimateMin * 100)) + '%"></span></span><b>' + fmtDurShort(actual) + '</b></div></div>' +
          '<p class="card__note">' + esc(task.category) + '类 · ' + state.tasks.filter(function (t) { return t.category === task.category && t.status === 'done' && t.actualMin != null; }).length + ' 次记录 · 系数 <b>' + (coef ? coef.toFixed(2) : '—') + '</b>' + (coef ? '，下次按 ' + fmtDurShort(Math.round(task.estimateMin * coef / 5) * 5) + ' 估' : '') + '</p>' +
        '</div>' +
      '</article>' +
      '<article class="msg msg--ai">' + msgMeta('21:42') +
        '<p class="msg__text">改一下实际用时？保存后会写进估时系数。</p>' +
        '<div class="card card--flat"><div class="form-grid">' +
          '<label class="field">小时<input id="actualH" type="number" min="0" max="24" value="' + Math.floor(actual / 60) + '"></label>' +
          '<label class="field">分钟<input id="actualM" type="number" min="0" max="59" step="5" value="' + (actual % 60) + '"></label>' +
        '</div><div class="p02-actions"><button class="btn btn--primary" type="button" data-act="save-actual">保存校准</button></div></div>' +
      '</article>';
    save();
  }

  /* ----------------------------------------------------------------------
     P07 我的 / 数据
     ---------------------------------------------------------------------- */
  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  }

  function updatePwaStatus() {
    const mode = $('#pwaMode');
    const sw = $('#swStatus');
    if (mode) mode.textContent = isStandalone() ? '独立窗口（已安装）' : '浏览器标签页';
    if (!sw) return;
    if (!('serviceWorker' in navigator)) { sw.textContent = '浏览器不支持'; return; }
    navigator.serviceWorker.getRegistration().then(function (reg) {
      sw.textContent = reg ? '已注册 · 可离线' : (location.protocol === 'file:' ? 'file:// 下不可用' : '未注册');
    }).catch(function () { sw.textContent = '检查失败'; });
  }

  function installPwa() {
    if (isStandalone()) { toast('已经在独立窗口运行'); return; }
    if (installPrompt) {
      installPrompt.prompt();
      const choice = installPrompt.userChoice;
      if (choice && choice.then) {
        choice.then(function (result) {
          installPrompt = null;
          if (result && result.outcome === 'accepted') toast('已开始安装');
        });
      }
      return;
    }
    if (/iphone|ipad|ipod/i.test(navigator.userAgent)) {
      toast('Safari：点「分享」→「添加到主屏幕」');
    } else {
      toast('浏览器地址栏右侧「安装」或菜单 → 安装应用');
    }
  }

  function renderP07() {
    const active = activeTasks().length;
    const done = state.tasks.filter(function (t) { return t.status === 'done'; }).length;
    const blocks = state.blocks.filter(function (b) { return isSameWeek(b.date, weekStartOfToday()); }).length;
    const tab = state.dataTab || 'tasks';

    let content = '';
    if (tab === 'tasks') {
      const sorted = state.tasks.filter(function (t) { return t.status !== 'done'; })
        .sort(function (a, b) { return dueDate(a).localeCompare(dueDate(b)); });
      content = '<div class="data-head"><h2>进行中</h2><button class="link" type="button" data-act="manual">＋ 新建</button></div>' +
        (sorted.length ? '<div class="task-rows">' + sorted.map(function (t) {
          return '<div class="task-row"><span class="task-row__main"><b class="task-row__title">' + esc(t.title) + '</b>' +
            '<em class="task-row__meta">' + esc(fmtDate(dueDate(t))) + ' ' + esc(dueTime(t)) + ' · ' + fmtDurShort(t.estimateMin) + ' · ' + esc(t.category) + '</em></span>' +
            '<span class="task-row__ops"><button class="mini-btn mini-btn--ghost" type="button" data-act="edit-task" data-id="' + t.id + '">改</button>' +
            '<button class="mini-btn" type="button" data-act="done-task" data-id="' + t.id + '">完成</button>' +
            '<button class="mini-btn mini-btn--danger" type="button" data-act="del-task" data-id="' + t.id + '">删</button></span></div>';
        }).join('') + '</div>' : '<div class="data-empty">没有进行中的任务。点「新建」手动加一件。</div>') +
        '<div class="data-head"><h2>已完成</h2><span class="link" style="cursor:default">' + done + ' 件</span></div>' +
        '<div class="task-rows">' + completedTasks().slice(0, 6).map(function (t) {
          return '<div class="task-row is-done"><span class="task-row__main"><b class="task-row__title">' + esc(t.title) + '</b>' +
            '<em class="task-row__meta">' + (t.completedAt ? esc(fmtDate(t.completedAt.slice(0, 10))) + ' ' + esc(t.completedAt.slice(11, 16)) : '已完成') + ' · 实际 ' + fmtDurShort(t.actualMin || 0) + '</em></span>' +
            '<span class="task-row__ops"><button class="mini-btn mini-btn--ghost" type="button" data-act="edit-task" data-id="' + t.id + '">改</button></span></div>';
        }).join('') + '</div>' +
        '<div class="settings-row" style="margin-top:12px;border-top:1px solid var(--line)"><label>本周已排时间块</label><b>' + blocks + ' 块</b>' +
        '<button class="mini-btn" type="button" data-act="reschedule">重排本周</button></div>';
    } else if (tab === 'courses') {
      content = '<div class="data-head"><h2>课表</h2><button class="link" type="button" data-act="add-course">＋ 加课</button></div>' +
        '<div class="task-rows">' + state.courses.slice().sort(function (a, b) { return a.day - b.day || a.start.localeCompare(b.start); }).map(function (c) {
          return '<div class="course-row"><span class="course-row__day">周' + DAY_SHORT[c.day - 1] + '</span><span class="course-row__name">' + esc(c.name) + '</span>' +
            '<span class="course-row__time">' + c.start + '–' + c.end + '</span>' +
            '<button class="mini-btn mini-btn--danger" type="button" data-act="del-course" data-id="' + c.id + '">删</button></div>';
        }).join('') + '</div>' +
        '<p class="data-note">课表是排期的前置数据。改完课表后，去任务页点「重排本周」。</p>';
    } else if (tab === 'versions') {
      content = '<div class="data-head"><h2>计划版本</h2><span class="link" style="cursor:default">最近 20 个</span></div>' +
        (state.versions.length ? '<div class="task-rows" style="padding:0 12px">' + state.versions.map(function (v) {
          return '<div class="version-row"><div class="version-row__top"><span class="version-row__label">' + esc(v.label) + '</span><span class="version-row__time">' + esc(v.at) + '</span></div>' +
            '<div class="version-row__ops"><button class="mini-btn mini-btn--ghost" type="button" data-act="restore-version" data-id="' + v.id + '">恢复</button></div></div>';
        }).join('') + '</div>' : '<div class="data-empty">每次新增、重排、校准都会自动留一个版本。</div>');
    } else {
      content = '<div class="settings-card">' +
        '<div class="settings-row"><label>每周可排</label><input id="setCapacity" type="number" min="0" step="0.5" value="' + (state.profile.weeklyCapacityMin / 60).toFixed(1).replace('.0', '') + '"><em>小时</em></div>' +
        '<div class="settings-row"><label>每日上限</label><input id="setDaily" type="number" min="30" step="10" value="' + state.profile.dailyCapMin + '"><em>分钟</em></div>' +
        '<div class="settings-row"><label>学期开始</label><input id="setSemester" type="date" value="' + esc(state.profile.semesterStart) + '"><em>周一起</em></div>' +
        '<div class="settings-row"><label>演示日期</label><b>' + esc(fmtDate(state.today)) + '</b><em>演示时钟</em></div>' +
        '</div>' +
        '<div class="p02-actions"><button class="btn btn--primary" type="button" data-act="save-settings">保存设置</button></div>' +
        '<div class="data-head"><h2>安装 / 离线</h2></div>' +
        '<div class="settings-card">' +
          '<div class="settings-row"><label>运行方式</label><b id="pwaMode">' + (isStandalone() ? '独立窗口（已安装）' : '浏览器标签页') + '</b></div>' +
          '<div class="settings-row"><label>离线缓存</label><b id="swStatus">检查中…</b></div>' +
          '<button class="btn btn--ghost btn--wide" style="margin-top:9px" type="button" data-act="install">安装到桌面 / 主屏幕</button>' +
          '<p class="data-note">PWA 通过 HTTP(S) 访问后可安装为独立窗口，并缓存基础界面；数据仍保存在本机。用 file:// 直接打开时，功能可用，但不能安装/离线缓存。</p>' +
        '</div>' +
        '<div class="data-head"><h2>数据</h2></div>' +
        '<div class="p02-actions"><button class="btn btn--ghost" type="button" data-act="export">导出 JSON</button><button class="btn btn--ghost" type="button" data-act="import">导入</button></div>' +
        '<p class="data-note">数据存本机 localStorage，可导出备份。解析为本地规则，不依赖外部 AI；基础功能均可手动完成。</p>';
    }

    $('#p07Body').innerHTML =
      '<div class="p07-summary"><div><b>' + active + '</b><span>进行中</span></div><div><b>' + done + '</b><span>已完成</span></div><div><b>' + state.versions.length + '</b><span>计划版本</span></div></div>' +
      '<div class="seg">' +
        '<button class="seg__btn ' + (tab === 'tasks' ? 'is-on' : '') + '" type="button" data-tab="tasks">任务</button>' +
        '<button class="seg__btn ' + (tab === 'courses' ? 'is-on' : '') + '" type="button" data-tab="courses">课表</button>' +
        '<button class="seg__btn ' + (tab === 'versions' ? 'is-on' : '') + '" type="button" data-tab="versions">版本</button>' +
        '<button class="seg__btn ' + (tab === 'settings' ? 'is-on' : '') + '" type="button" data-tab="settings">设置</button>' +
      '</div>' + content;
    if (tab === 'settings') setTimeout(updatePwaStatus, 0);
  }

  /* ----------------------------------------------------------------------
     操作：解析、排期、方案、计时、任务/课表
     ---------------------------------------------------------------------- */
  function priorityScore(p) { return p === 'high' ? 0 : p === 'low' ? 2 : 1; }

  function parseNotice(text) {
    const raw = text.trim();
    let title = '';
    const tm = raw.match(/(?:交|提交|完成|做)\s*([^，。；\n]{2,20}?(?:实验报告|报告|作业|论文|实验|习题|作文|设计|项目))/);
    if (tm) title = tm[1];
    if (!title) {
      const tm2 = raw.match(/([^，。；\n]{2,20}?(?:实验报告|报告|作业|论文|实验|习题|作文|设计|项目))/);
      if (tm2) title = tm2[1];
    }
    title = title.replace(/^(下?周[一二三四五六日天]前?|明天|后天)/, '').trim() || '新任务';

    let dueDateStr = addDays(state.today, 3);
    let dateAssumption = '未写截止，先按 3 天后算';
    const weekMatch = raw.match(/(下?)(?:周|星期)([一二三四五六日天])/);
    if (weekMatch) {
      const map = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7 };
      const target = map[weekMatch[2]];
      const thisWeek = startOfWeek(state.today);
      let candidate = addDays(thisWeek, target - 1);
      if (weekMatch[1] === '下' || candidate < state.today) candidate = addDays(candidate, 7);
      dueDateStr = candidate;
      dateAssumption = '截止按 ' + fmtDate(candidate) + ' 算';
    } else {
      const md = raw.match(/(\d{1,2})月(\d{1,2})日/);
      if (md) {
        const y = parseDate(state.today).getFullYear();
        dueDateStr = y + '-' + pad2(Number(md[1])) + '-' + pad2(Number(md[2]));
        dateAssumption = '截止按 ' + fmtDate(dueDateStr) + ' 算';
      }
    }

    let estimateMin = 60;
    const hm = raw.match(/(\d+(?:\.\d+)?)\s*(?:个)?\s*(?:小时|h)/i);
    if (hm) estimateMin = Math.round(Number(hm[1]) * 60);
    else {
      const mm = raw.match(/(\d+)\s*分钟/);
      if (mm) estimateMin = Number(mm[1]);
    }
    estimateMin = Math.max(15, Math.min(1440, estimateMin));

    let category = '其他';
    if (/数据库|SQL|ER/i.test(raw)) category = '数据库';
    else if (/高数|数学/.test(raw)) category = '高数';
    else if (/英语|作文/.test(raw)) category = '英语';
    else if (/毛概|马原|思政/.test(raw)) category = '毛概';
    else if (/物理/.test(raw)) category = '物理';
    else if (/计算机|网络/.test(raw)) category = '计算机';

    const priority = /考试|期中|期末|实验报告|截止/.test(raw) ? 'high' : 'mid';

    let steps;
    if (category === '数据库' && /实验|报告/.test(raw)) {
      steps = [
        { id: uid('s'), title: '建表，造 50 条测试数据', minutes: 60, done: false },
        { id: uid('s'), title: '画 ER 图', minutes: 60, done: false },
        { id: uid('s'), title: '写查询并截图', minutes: 90, done: false },
        { id: uid('s'), title: '拼报告、检查格式', minutes: 30, done: false }
      ];
      if (estimateMin !== 240) {
        steps = [
          { id: uid('s'), title: '建表，造测试数据', minutes: Math.round(estimateMin * .25), done: false },
          { id: uid('s'), title: '画 ER 图', minutes: Math.round(estimateMin * .25), done: false },
          { id: uid('s'), title: '写查询并截图', minutes: Math.round(estimateMin * .375), done: false },
          { id: uid('s'), title: '拼报告、检查格式', minutes: Math.round(estimateMin * .125), done: false }
        ];
      }
    } else {
      steps = [
        { id: uid('s'), title: '收集材料', minutes: Math.round(estimateMin * .25), done: false },
        { id: uid('s'), title: '做主体', minutes: Math.round(estimateMin * .5), done: false },
        { id: uid('s'), title: '检查收尾', minutes: Math.max(5, Math.round(estimateMin * .25)), done: false }
      ];
    }

    const assumptions = [dateAssumption];
    if (/2\s*人|组队/.test(raw)) assumptions.push('按你负责一半估');
    assumptions.push('优先级按' + (priority === 'high' ? '高' : '中') + '算');

    return {
      raw: raw,
      source: '粘贴内容',
      title: title,
      dueDate: dueDateStr,
      dueTime: '23:59',
      estimateMin: estimateMin,
      category: category,
      priority: priority,
      steps: steps,
      assumptions: assumptions
    };
  }

  function taskReceipt(task, beforeGap) {
    const ws = planningWeekStart();
    const blocks = state.blocks.filter(function (b) { return b.taskId === task.id; })
      .sort(function (a, b) { return (a.date + a.start).localeCompare(b.date + b.start); });
    const first = blocks[0];
    const after = weekLoad(ws);
    let impact = null;
    if (isSameWeek(dueDate(task), ws) && after.gap > beforeGap && after.gap > 0) {
      impact = {
        gap: after.gap,
        text: '本周因此需要 ' + fmtDur(after.required) + '，可排 ' + fmtDur(after.available) + '，差 ' + fmtDur(after.gap) + '。'
      };
    }
    return {
      at: nowStamp(),
      label: first ? '已排入 ' + blocks.length + ' 个时间块' : '已加入，暂未排入',
      text: '已把「' + task.title + '」排进截止前。',
      rows: [
        ['排入', first ? fmtDate(first.date) + ' ' + first.start + '–' + first.end : '截止前没有空档'],
        ['截止', fmtDate(dueDate(task)) + ' ' + dueTime(task)]
      ],
      impact: impact
    };
  }

  function confirmDraft() {
    const d = state.draft;
    if (!d) return;
    if (!d.title || !d.title.trim()) { toast('先给任务起个名字'); return; }
    if (d.dueDate < state.today) { toast('截止日期不能早于今天'); return; }
    const steps = d.steps.map(function (s) {
      return { id: s.id || uid('s'), title: s.title, minutes: Math.max(5, Math.round(s.minutes)), done: !!s.done };
    });
    const task = {
      id: uid('t'), title: d.title.trim(), category: d.category || '其他',
      due: d.dueDate + 'T' + d.dueTime, estimateMin: Math.max(15, Math.round(d.estimateMin)),
      priority: d.priority || 'mid', source: d.source || '粘贴',
      status: 'todo', actualMin: null, createdAt: state.today, notes: '',
      steps: steps
    };
    const beforeGap = weekLoad(planningWeekStart()).gap;
    pushVersion('新增任务：' + task.title);
    state.tasks.push(task);
    state.draft = null;
    scheduleTask(task);
    state.lastChange = taskReceipt(task, beforeGap);
    save();
    toast('已排入，回对话查看收据');
    show('p01');
    renderP01();
  }

  function addMeeting() {
    if (state.events.some(function (e) { return e.date === state.today && /班会/.test(e.title); })) { toast('班会已经记过了'); return; }
    pushVersion('记下班会');
    state.events.push({ id: uid('e'), title: '班会', date: state.today, start: '20:00', end: '21:00' });
    const rows = [['班会提醒', '今晚 20:00']];
    state.blocks.filter(function (b) { return b.date === state.today; }).forEach(function (b) {
      if (timeToMin(b.start) < 21 * 60 && timeToMin(b.end) > 20 * 60) {
        const task = taskById(b.taskId);
        const dur = timeToMin(b.end) - timeToMin(b.start);
        const nextDate = addDays(state.today, 1);
        b.date = nextDate;
        b.start = '07:40';
        b.end = minToTime(timeToMin('07:40') + dur);
        if (task) rows.push([task.title, '明早 ' + b.start]);
      }
    });
    state.lastChange = { at: nowStamp(), text: '好，班会记在 20:00。冲突的任务挪到明早。', rows: rows };
    save();
    renderP01();
    toast('已避开班会，重排 2 处');
  }

  function startBlock(blockId) {
    const b = state.blocks.find(function (x) { return x.id === blockId; });
    if (!b) return;
    const t = taskById(b.taskId);
    if (!t) return;
    let step = stepById(t, b.stepId) || currentStep(t);
    if (!step || step.done) step = currentStep(t);
    if (!step) { toast('这个任务已经完成了'); return; }
    state.activeFocus = { taskId: t.id, stepId: step.id, blockId: b.id };
    save();
    show('p04');
    startFocus(state.activeFocus);
  }

  function toggleFocus() {
    if (!focusSession) return;
    if (focusSession.paused) resumeFocus();
    else pauseFocus();
    renderP04();
  }

  function completeStep() {
    if (!focusSession) return;
    pauseFocus();
    const task = taskById(focusSession.taskId);
    const step = task && stepById(task, focusSession.stepId);
    if (!task || !step) return;
    /* 已完成的一步不再重复记时 */
    if (step.done) {
      focusSession = null;
      renderP04();
      toast('这一步已经完成了');
      return;
    }
    const minutes = Math.max(1, Math.round(focusElapsedSec() / 60));
    pushVersion('完成 ' + task.title + ' · ' + step.title);
    task.actualMin = (task.actualMin || 0) + minutes;
    step.done = true;
    if (focusSession.blockId) {
      const b = state.blocks.find(function (x) { return x.id === focusSession.blockId; });
      if (b) b.status = 'done';
    }
    state.focusLog.push({ id: uid('f'), date: state.today, taskId: task.id, minutes: minutes });

    const next = task.steps.find(function (s) { return !s.done; }) || null;
    /* 全部步骤完成：结任务、给收尾汇总，停在 P04 等用户去复盘（不再自动跳走） */
    if (!next) {
      task.status = 'done';
      task.completedAt = demoCompletedAt();
      state.lastCompletedId = task.id;
      state.activeFocus = null;
      focusSession = null;
      focusDone = {
        taskId: task.id,
        title: task.title,
        actualMin: task.actualMin,
        estimateMin: task.estimateMin,
        stepCount: task.steps.length,
        minutes: minutes
      };
      save();
      renderP04();
      toast('完成「' + task.title + '」，本次 ' + fmtDurShort(minutes));
      return;
    }

    state.activeFocus = { taskId: task.id, stepId: next.id, blockId: null };
    focusSession = null;
    save();
    toast('第 ' + task.steps.filter(function (s) { return s.done; }).length + ' 步完成，用时 ' + fmtDurShort(minutes));
    startFocus(state.activeFocus);
  }

  function applyWeekStrategy() {
    const ws = planningWeekStart();
    const load = weekLoad(ws);
    const strategies = buildWeekStrategies(load);
    const s = strategies.find(function (x) { return x.id === state.weekStrategy; }) || strategies[0];
    if (!s) return;
    const before = {
      required: load.required,
      available: load.available,
      gap: load.gap,
      blocks: state.blocks.filter(function (b) { return isSameWeek(b.date, ws); }).length
    };
    if (load.gap <= 0) {
      pushVersion('按截止重排');
      autoSchedule(ws);
      save();
      const afterFlat = weekLoad(ws);
      weekApplied = { ws: ws, id: 0, title: '按截止重排', before: before, after: { required: afterFlat.required, available: afterFlat.available, gap: afterFlat.gap }, blocks: state.blocks.filter(function (b) { return isSameWeek(b.date, ws); }).length };
      renderAll();
      toast('已按截止重排，这周排得下');
      return;
    }
    pushVersion('本周重排 · ' + s.title);
    if (s.id === 1 && s.task) {
      s.task.estimateMin = Math.max(60, s.task.estimateMin - s.save);
      s.task.notes = (s.task.notes || '') + ' 先交提纲';
      normalizeTaskSteps(s.task);
    } else if (s.id === 2 && s.task) {
      s.task.estimateMin = Math.max(60, s.task.estimateMin - s.save);
      if (s.task.steps.length > 2) s.task.steps = s.task.steps.slice(0, 2);
      normalizeTaskSteps(s.task);
    } else {
      state.weekBoost[ws] = (state.weekBoost[ws] || 0) + 360;
    }
    autoSchedule(ws);
    const after = weekLoad(ws);
    const blocks = state.blocks.filter(function (b) { return isSameWeek(b.date, ws); }).length;
    weekApplied = {
      ws: ws, id: s.id, title: s.title,
      before: before,
      after: { required: after.required, available: after.available, gap: after.gap },
      blocks: blocks
    };
    state.lastChange = { at: nowStamp(), text: '已按「' + s.title + '」重排，仍超的部分留在下方。', rows: [['方案', s.title], ['剩余缺口', s.gapAfter > 0 ? fmtDur(s.gapAfter) : '已排下']] };
    save();
    renderP03();
    toast('已重排，写入 ' + blocks + ' 个时间块');
  }

  function applyTermStrategy() {
    const week = termFocusWeek();
    const strategies = buildTermStrategies(week);
    const s = strategies.find(function (x) { return x.id === state.termStrategy; }) || strategies[0];
    if (!s) return;
    if (week.gap <= 0) { toast('这一周已经排得下'); return; }
    pushVersion('16 周推演 · ' + s.title);
    state.termFocusWeek = week.weekStart;
    if (s.id === 1) {
      state.weekBoost[week.weekStart] = (state.weekBoost[week.weekStart] || 0) + 840;
    } else if (s.id === 2 && s.task) {
      s.task.due = addDays(dueDate(s.task), -7) + 'T' + dueTime(s.task);
    } else if (s.id === 3 && s.task) {
      s.task.estimateMin = Math.max(60, s.task.estimateMin - s.save);
      normalizeTaskSteps(s.task);
    }
    save();
    renderP05();
    toast('方案已写入 16 周推演');
  }

  function saveActual(minutes) {
    const task = completedTasks().find(function (t) { return t.id === state.lastCompletedId; }) || completedTasks()[0];
    if (!task) return;
    pushVersion('校准 ' + task.title);
    task.actualMin = Math.max(1, Math.round(minutes));
    task.status = 'done';
    if (!task.completedAt) task.completedAt = demoCompletedAt();
    state.lastCompletedId = task.id;
    save();
    renderP06();
    toast('已保存，系数更新');
  }

  function rescheduleWeek() {
    const ws = planningWeekStart();
    pushVersion('重排本周');
    autoSchedule(ws);
    save();
    renderP03();
    renderP07();
    toast('已按课表空档重排');
  }

  /* ----------------------------------------------------------------------
     弹窗：任务 / 课表 / 导入
     ---------------------------------------------------------------------- */
  function closeModal() {
    const modal = $('#modal');
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    modal.innerHTML = '';
  }

  function openModal(title, body, formType) {
    const modal = $('#modal');
    modal.innerHTML = '<div class="modal__card" role="dialog" aria-modal="true">' +
      '<div class="modal__head"><h2 class="modal__title">' + esc(title) + '</h2><button class="modal__close" type="button" data-act="close-modal" aria-label="关闭">×</button></div>' +
      '<form class="modal__body" data-form="' + formType + '">' + body + '</form>' +
      '</div>';
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    const first = modal.querySelector('input, select, textarea');
    if (first) setTimeout(function () { first.focus(); }, 50);
  }

  function openTaskDialog(taskId, prefill) {
    const task = taskId ? taskById(taskId) : null;
    const d = prefill || null;
    const title = task ? task.title : (d ? d.title : '');
    const category = task ? task.category : (d ? d.category : '其他');
    const date = task ? dueDate(task) : (d ? d.dueDate : addDays(state.today, 2));
    const time = task ? dueTime(task) : (d ? d.dueTime : '23:59');
    const estH = task ? (task.estimateMin / 60) : (d ? d.estimateMin / 60 : 1);
    const priority = task ? task.priority : (d ? d.priority : 'mid');
    openModal(task ? '编辑任务' : '手动新建任务',
      '<div class="field field--full" style="margin-bottom:8px">任务名<input name="title" type="text" value="' + esc(title) + '" placeholder="例如：数据库实验报告" required></div>' +
      '<div class="form-grid">' +
        '<label class="field">分类<input name="category" type="text" value="' + esc(category) + '"></label>' +
        '<label class="field">优先级<select name="priority">' +
          '<option value="high"' + (priority === 'high' ? ' selected' : '') + '>高</option>' +
          '<option value="mid"' + (priority === 'mid' ? ' selected' : '') + '>中</option>' +
          '<option value="low"' + (priority === 'low' ? ' selected' : '') + '>低</option>' +
        '</select></label>' +
        '<label class="field">截止日期<input name="dueDate" type="date" value="' + esc(date) + '" required></label>' +
        '<label class="field">截止时间<input name="dueTime" type="time" value="' + esc(time) + '"></label>' +
        '<label class="field field--full">预计（小时）<input name="estimateH" type="number" min="0.25" step="0.25" value="' + Number(estH).toFixed(2).replace(/\.?0+$/, '') + '"></label>' +
        '<label class="field field--full">备注<textarea name="notes" placeholder="可选">' + esc(task ? task.notes || '' : '') + '</textarea></label>' +
      '</div>' +
      '<input type="hidden" name="id" value="' + esc(task ? task.id : '') + '">' +
      '<div class="modal__actions"><button class="btn btn--ghost" type="button" data-act="close-modal">取消</button><button class="btn btn--primary" type="submit">保存</button></div>',
      'task');
  }

  function openCourseDialog(courseId) {
    const c = courseId ? state.courses.find(function (x) { return x.id === courseId; }) : null;
    openModal(c ? '编辑课程' : '加一门课',
      '<div class="field field--full" style="margin-bottom:8px">课程名<input name="name" type="text" value="' + esc(c ? c.name : '') + '" required></div>' +
      '<div class="form-grid">' +
        '<label class="field">星期<select name="day">' + [1, 2, 3, 4, 5, 6, 7].map(function (d) {
          return '<option value="' + d + '"' + (c && c.day === d ? ' selected' : '') + '>周' + DAY_SHORT[d - 1] + '</option>';
        }).join('') + '</select></label>' +
        '<label class="field">地点<input name="location" type="text" value="' + esc(c ? c.location : '') + '" placeholder="教 204"></label>' +
        '<label class="field">开始<input name="start" type="time" value="' + esc(c ? c.start : '08:00') + '"></label>' +
        '<label class="field">结束<input name="end" type="time" value="' + esc(c ? c.end : '09:40') + '"></label>' +
      '</div>' +
      '<input type="hidden" name="id" value="' + esc(c ? c.id : '') + '">' +
      '<div class="modal__actions"><button class="btn btn--ghost" type="button" data-act="close-modal">取消</button><button class="btn btn--primary" type="submit">保存</button></div>',
      'course');
  }

  function openImportDialog() {
    openModal('导入 JSON',
      '<div class="field field--full">粘贴之前导出的 JSON<textarea name="json" rows="8" placeholder="{ ... }"></textarea></div>' +
      '<div class="modal__actions"><button class="btn btn--ghost" type="button" data-act="close-modal">取消</button><button class="btn btn--primary" type="submit">导入并覆盖</button></div>',
      'import');
  }

  function saveTaskForm(form) {
    const fd = new FormData(form);
    const id = fd.get('id');
    const title = String(fd.get('title') || '').trim();
    if (!title) { toast('任务名不能为空'); return; }
    const date = String(fd.get('dueDate'));
    if (!date) { toast('选一个截止日期'); return; }
    const estimate = Math.max(15, Math.round(Number(fd.get('estimateH') || 1) * 60));
    const due = date + 'T' + (fd.get('dueTime') || '23:59');
    const existing = id ? taskById(id) : null;
    const beforeGap = weekLoad(planningWeekStart()).gap;
    pushVersion(existing ? '修改任务：' + title : '手动新增：' + title);
    if (existing) {
      existing.title = title;
      existing.category = fd.get('category') || '其他';
      existing.priority = fd.get('priority') || 'mid';
      existing.due = due;
      existing.estimateMin = estimate;
      existing.notes = fd.get('notes') || '';
      if (!existing.steps.length) existing.steps = [{ id: uid('s'), title: '完成「' + title + '」', minutes: estimate, done: false }];
      else if (existing.steps.length === 1) existing.steps[0].minutes = estimate;
      if (existing.status !== 'done') scheduleTask(existing);
    } else {
      const task = {
        id: uid('t'), title: title, category: fd.get('category') || '其他',
        due: due, estimateMin: estimate, priority: fd.get('priority') || 'mid', source: '手动',
        status: 'todo', actualMin: null, createdAt: state.today, notes: fd.get('notes') || '',
        steps: [{ id: uid('s'), title: '完成「' + title + '」', minutes: estimate, done: false }]
      };
      state.tasks.push(task);
      scheduleTask(task);
      state.lastChange = taskReceipt(task, beforeGap);
    }
    state.draft = null;
    save();
    closeModal();
    if (currentScreen() === 'p02') {
      show('p01');
      renderP01();
    } else {
      renderAll();
    }
    toast(existing ? '任务已更新' : '任务已加入并排期');
  }

  function saveCourseForm(form) {
    const fd = new FormData(form);
    const id = fd.get('id');
    const name = String(fd.get('name') || '').trim();
    if (!name) { toast('课程名不能为空'); return; }
    const day = Number(fd.get('day'));
    const start = fd.get('start') || '08:00';
    const end = fd.get('end') || '09:40';
    if (timeToMin(end) <= timeToMin(start)) { toast('下课时间要晚于上课时间'); return; }
    const existing = id ? state.courses.find(function (c) { return c.id === id; }) : null;
    pushVersion(existing ? '修改课表：' + name : '加课：' + name);
    if (existing) {
      existing.name = name; existing.day = day; existing.start = start; existing.end = end;
      existing.location = fd.get('location') || '';
    } else {
      state.courses.push({ id: uid('c'), name: name, day: day, start: start, end: end, location: fd.get('location') || '' });
    }
    save();
    closeModal();
    renderAll();
    toast(existing ? '课表已更新' : '已加课，记得重排本周');
  }

  /* ----------------------------------------------------------------------
     渲染 + 导航
     ---------------------------------------------------------------------- */
  const SCREENS = ['p01', 'p02', 'p03', 'p04', 'p05', 'p06', 'p07'];
  const LABELS = {
    p01: '对话 · 今天', p02: '新任务 · 解析确认', p03: '本周 · 负荷与方案',
    p04: '专注 · 执行', p05: '学期 · 16 周推演', p06: '复盘 · 估时校准', p07: '我的 · 数据'
  };
  let screenStack = [];
  let current = 'p01';

  function currentScreen() { return current; }

  function renderAll() {
    renderP01();
    if (current === 'p02') renderP02();
    if (current === 'p03') renderP03();
    if (current === 'p04') renderP04();
    if (current === 'p05') renderP05();
    if (current === 'p06') renderP06();
    if (current === 'p07') renderP07();
  }

  function show(id, push) {
    if (SCREENS.indexOf(id) < 0) return;
    if (id !== 'p04') pauseFocus();
    if (id !== 'p04') focusDone = null;
    if (push !== false && current && current !== id) screenStack.push(current);
    current = id;
    SCREENS.forEach(function (sid) {
      const el = document.getElementById(sid);
      if (el) el.classList.toggle('is-active', sid === id);
    });
    const idx = SCREENS.indexOf(id);
    const label = document.getElementById('pagerLabel');
    if (label) label.innerHTML = '<b>P' + pad2(idx + 1) + '</b> ' + LABELS[id];
    document.title = 'P' + pad2(idx + 1) + ' ' + LABELS[id] + ' · AI 学习任务管理器';
    if (id === 'p01') renderP01();
    if (id === 'p02') renderP02();
    if (id === 'p03') renderP03();
    if (id === 'p04') {
      if (focusDone) {
        renderP04();
      } else if (!focusSession) {
        const pick = state.activeFocus || pickFocus();
        if (pick) startFocus(pick);
        else renderP04();
      } else {
        renderP04();
      }
    }
    if (id === 'p05') renderP05();
    if (id === 'p06') renderP06();
    if (id === 'p07') renderP07();
    const body = document.querySelector('#' + id + ' .body');
    if (body) body.scrollTop = 0;
  }

  function goBack() {
    const prev = screenStack.pop() || 'p01';
    show(prev, false);
  }

  /* ----------------------------------------------------------------------
     事件
     ---------------------------------------------------------------------- */
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installPrompt = e;
    if (current === 'p07' && state.dataTab === 'settings') renderP07();
  });
  window.addEventListener('appinstalled', function () {
    installPrompt = null;
    toast('已安装到桌面');
    if (current === 'p07') renderP07();
  });
  window.addEventListener('offline', function () { toast('离线了，基础功能仍可用'); });
  window.addEventListener('online', function () { toast('已恢复联网'); });

  document.addEventListener('click', function (e) {
    const go = e.target.closest('[data-go]');
    if (go) { show(go.getAttribute('data-go')); return; }

    const back = e.target.closest('[data-back]');
    if (back) { goBack(); return; }

    const pager = e.target.closest('[data-pager]');
    if (pager) {
      const idx = SCREENS.indexOf(current);
      const next = pager.getAttribute('data-pager') === 'next' ? (idx + 1) % SCREENS.length : (idx - 1 + SCREENS.length) % SCREENS.length;
      show(SCREENS[next]);
      return;
    }

    const tab = e.target.closest('[data-tab]');
    if (tab) {
      state.dataTab = tab.getAttribute('data-tab');
      save();
      renderP07();
      return;
    }

    const ws = e.target.closest('[data-week-strategy]');
    if (ws) {
      state.weekStrategy = Number(ws.getAttribute('data-week-strategy'));
      /* 换一个走法 = 重新选，撤掉上一张"已应用"回执 */
      weekApplied = null;
      save();
      renderP03();
      return;
    }

    const tw = e.target.closest('[data-term-week]');
    if (tw) {
      state.termFocusWeek = tw.getAttribute('data-term-week');
      save();
      renderP05();
      return;
    }

    const tj = e.target.closest('[data-term-jump]');
    if (tj) {
      if (tj.getAttribute('data-term-jump') === 'current') {
        state.termFocusWeek = weekStartOfToday();
      } else {
        const peak = peakFutureWeek(projection());
        if (peak) state.termFocusWeek = peak.weekStart;
      }
      save();
      renderP05();
      return;
    }

    const ts = e.target.closest('[data-term-strategy]');
    if (ts) {
      state.termStrategy = Number(ts.getAttribute('data-term-strategy'));
      save();
      renderP05();
      return;
    }

    const actEl = e.target.closest('[data-act]');
    if (actEl) {
      const act = actEl.getAttribute('data-act');
      const id = actEl.getAttribute('data-id');
      if (act === 'manual') { openTaskDialog(); return; }
      if (act === 'install') { installPwa(); return; }
      if (act === 'close-modal') { closeModal(); return; }
      if (act === 'example') {
        const input = $('#p02Input');
        input.value = '【课程通知】下周三前交数据库实验报告：设计图书管理系统，含 ER 图与建表语句，可 2 人组队。约 4 小时。';
        input.focus();
        toast('已填入，按 ↑ 解析');
        return;
      }
      if (act === 'confirm-draft') { confirmDraft(); return; }
      if (act === 'edit-draft') { if (state.draft) openTaskDialog(null, state.draft); return; }
      if (act === 'start-block') { startBlock(id); return; }
      if (act === 'add-meeting') { addMeeting(); return; }
      if (act === 'confirm-day') { toast('今天按这份执行，已保存'); return; }
      if (act === 'undo-last') {
        if (state.versions[0]) restoreVersion(state.versions[0].id);
        else toast('没有可撤销的版本');
        return;
      }
      if (act === 'apply-week') { applyWeekStrategy(); return; }
      if (act === 'apply-term') { applyTermStrategy(); return; }
      if (act === 'toggle-focus') { toggleFocus(); return; }
      if (act === 'complete-step') { completeStep(); return; }
      if (act === 'open-review') { show('p06'); return; }
      if (act === 'save-actual') {
        const h = Number($('#actualH') ? $('#actualH').value : 0) || 0;
        const m = Number($('#actualM') ? $('#actualM').value : 0) || 0;
        saveActual(h * 60 + m);
        return;
      }
      if (act === 'edit-task') { openTaskDialog(id); return; }
      if (act === 'del-task') {
        const t = taskById(id);
        if (!t) return;
        if (!confirm('删除「' + t.title + '」？')) return;
        pushVersion('删除任务：' + t.title);
        state.tasks = state.tasks.filter(function (x) { return x.id !== id; });
        state.blocks = state.blocks.filter(function (b) { return b.taskId !== id; });
        save();
        renderAll();
        toast('已删除');
        return;
      }
      if (act === 'done-task') {
        const t = taskById(id);
        if (!t) return;
        pushVersion('完成任务：' + t.title);
        t.status = 'done';
        t.actualMin = t.actualMin || t.estimateMin;
        t.completedAt = demoCompletedAt();
        t.steps.forEach(function (s) { s.done = true; });
        state.blocks = state.blocks.filter(function (b) { return !(b.taskId === t.id && b.status !== 'done'); });
        state.lastCompletedId = t.id;
        save();
        show('p06');
        return;
      }
      if (act === 'del-course') {
        const c = state.courses.find(function (x) { return x.id === id; });
        if (!c) return;
        if (!confirm('删除「' + c.name + '」？')) return;
        pushVersion('删除课程：' + c.name);
        state.courses = state.courses.filter(function (x) { return x.id !== id; });
        save();
        renderAll();
        toast('课程已删除');
        return;
      }
      if (act === 'add-course') { openCourseDialog(); return; }
      if (act === 'restore-version') { restoreVersion(id); return; }
      if (act === 'reschedule') { rescheduleWeek(); return; }
      if (act === 'save-settings') {
        const cap = Number($('#setCapacity') ? $('#setCapacity').value : 9) || 9;
        const daily = Number($('#setDaily') ? $('#setDaily').value : 180) || 180;
        const sem = $('#setSemester') ? $('#setSemester').value : state.profile.semesterStart;
        pushVersion('修改设置');
        state.profile.weeklyCapacityMin = Math.max(60, Math.round(cap * 60));
        state.profile.dailyCapMin = Math.max(30, Math.round(daily));
        state.profile.semesterStart = sem;
        save();
        renderAll();
        toast('设置已保存');
        return;
      }
      if (act === 'export') {
        const data = JSON.stringify(state, null, 2);
        const blob = new Blob([data], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'study-plan-' + state.today + '.json';
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
        toast('已导出 JSON');
        return;
      }
      if (act === 'import') { openImportDialog(); return; }
      if (act === 'reset') {
        if (!confirm('重置为演示数据？当前任务、课表和版本会被覆盖。')) return;
        localStorage.removeItem(STORAGE_KEY);
        state = seedState();
        save();
        closeModal();
        renderAll();
        show('p01');
        toast('已重置为演示数据');
        return;
      }
    }

    const send = e.target.closest('[data-send]');
    if (send) {
      const target = send.getAttribute('data-send');
      const input = document.getElementById(target + 'Input');
      const text = input ? input.value.trim() : '';
      if (!text) { if (input) input.focus(); return; }
      if (target === 'p01') {
        const lower = text;
        if (/班会/.test(lower)) { addMeeting(); }
        else {
          state.draft = parseNotice(lower);
          state.draft.source = '你刚才说的';
          save();
          show('p02');
        }
        input.value = '';
        return;
      }
      if (target === 'p02') {
        state.draft = parseNotice(text);
        save();
        input.value = '';
        renderP02();
        toast('已解析，确认后排期');
        return;
      }
      if (target === 'p03') {
        input.value = '';
        toast('可以直接选一个方案，或去「我的」改任务');
        return;
      }
      if (target === 'p04') {
        input.value = '';
        toast('记下了。先检查表名、字段名和外键顺序，还不行就贴报错给我');
        return;
      }
      if (target === 'p06') {
        const m = text.match(/(\d+(?:\.\d+)?)\s*(?:h|小时)/i);
        const mm = text.match(/(\d+)\s*(?:m|分钟)/i);
        let minutes = 0;
        if (m) minutes += Number(m[1]) * 60;
        if (mm) minutes += Number(mm[1]);
        if (!minutes) { toast('试试「3h40」或「220 分钟」'); return; }
        input.value = '';
        saveActual(minutes);
        return;
      }
    }
  });

  document.addEventListener('change', function (e) {
    const key = e.target.getAttribute && e.target.getAttribute('data-draft');
    if (!key || !state.draft) return;
    const d = state.draft;
    if (key === 'title') d.title = e.target.value;
    if (key === 'category') d.category = e.target.value;
    if (key === 'priority') d.priority = e.target.value;
    if (key === 'dueDate') d.dueDate = e.target.value;
    if (key === 'dueTime') d.dueTime = e.target.value;
    if (key === 'estimateH') {
      const next = Math.max(15, Math.round(Number(e.target.value || 1) * 60));
      const old = d.estimateMin || next;
      if (next !== old && d.steps.length) {
        const ratio = next / old;
        d.steps.forEach(function (st) { st.minutes = Math.max(5, Math.round(st.minutes * ratio / 5) * 5); });
      }
      d.estimateMin = next;
    }
    save();
    renderP02();
  });

  document.addEventListener('submit', function (e) {
    const form = e.target;
    if (!form || !form.getAttribute) return;
    const type = form.getAttribute('data-form');
    if (!type) return;
    e.preventDefault();
    if (type === 'task') { saveTaskForm(form); return; }
    if (type === 'course') { saveCourseForm(form); return; }
    if (type === 'import') {
      const fd = new FormData(form);
      try {
        const data = JSON.parse(fd.get('json'));
        if (!data || !data.tasks) throw new Error('bad');
        pushVersion('导入 JSON');
        state = Object.assign(seedState(), data, {
          profile: Object.assign(seedState().profile, data.profile || {}),
          versions: state.versions
        });
        save();
        closeModal();
        renderAll();
        toast('导入成功');
      } catch (err) {
        toast('JSON 解析失败，检查一下格式');
      }
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeModal(); return; }
    if (e.key === 'Enter' && e.target && e.target.classList && e.target.classList.contains('dock__input')) {
      const dock = e.target.closest('.dock');
      if (dock) {
        const send = dock.querySelector('[data-send]');
        if (send) send.click();
      }
    }
    if (e.key === 'ArrowRight' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
      const idx = SCREENS.indexOf(current);
      show(SCREENS[(idx + 1) % SCREENS.length]);
    }
    if (e.key === 'ArrowLeft' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
      const idx = SCREENS.indexOf(current);
      show(SCREENS[(idx - 1 + SCREENS.length) % SCREENS.length]);
    }
  });

  /* ----------------------------------------------------------------------
     初始化
     ---------------------------------------------------------------------- */
  const params = new URLSearchParams(location.search);
  if (params.get('embed') === '1') document.body.classList.add('embed');
  const initial = params.get('screen');
  if (initial && SCREENS.indexOf(initial) > -1) current = initial;
  save();
  SCREENS.forEach(function (sid) {
    const el = document.getElementById(sid);
    if (el) el.classList.toggle('is-active', sid === current);
  });
  if (initial && LABELS[initial]) {
    const idx = SCREENS.indexOf(initial);
    const label = document.getElementById('pagerLabel');
    if (label) label.innerHTML = '<b>P' + pad2(idx + 1) + '</b> ' + LABELS[initial];
  }
  renderP01();
  if (current === 'p02') renderP02();
  if (current === 'p03') renderP03();
  if (current === 'p04') {
    const pick = state.activeFocus || pickFocus();
    if (pick) startFocus(pick);
  }
  if (current === 'p05') renderP05();
  if (current === 'p06') renderP06();
  if (current === 'p07') renderP07();
})();
