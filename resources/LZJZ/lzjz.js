// 林州建筑职业技术学院（超星教务）课表适配脚本
(async function main() {
  const BP = await (typeof shiguangBridgePromise !== 'undefined' ? shiguangBridgePromise : null);
  const BD = typeof shiguangBridge !== 'undefined' ? shiguangBridge : null;

  function toast(msg) {
    if (BD && typeof BD.showToast === 'function') {
      try { BD.showToast(msg); return; } catch (e) { return; }
    }
    try {
      const r = BP && typeof BP.showToast === 'function' ? BP.showToast(msg) : null;
      if (r && typeof r.catch === 'function') r.catch(function () {});
    } catch (e) {}
  }

  async function alert(title, content, confirmText) {
    if (!BP || typeof BP.showAlert !== 'function') return true;
    return (await BP.showAlert(title, content, confirmText || '确定')) !== false;
  }

  async function saveCourses(courses) {
    if (!BP || typeof BP.saveImportedCourses !== 'function') throw new Error('桥未就绪，请重试');
    const ok = await BP.saveImportedCourses(JSON.stringify(courses));
    if (ok === false || ok === 'false' || ok === null) throw new Error('课程保存失败');
  }

  async function saveConfig(cfg) {
    if (!BP || typeof BP.saveCourseConfig !== 'function') throw new Error('桥未就绪，请重试');
    const ok = await BP.saveCourseConfig(JSON.stringify(cfg));
    if (ok === false || ok === 'false' || ok === null) throw new Error('课表配置保存失败');
  }

  async function saveSlots(slots) {
    if (!BP || typeof BP.savePresetTimeSlots !== 'function') throw new Error('桥未就绪，请重试');
    const ok = await BP.savePresetTimeSlots(JSON.stringify(slots));
    if (ok === false || ok === 'false' || ok === null) throw new Error('作息保存失败');
  }

  function finish() {
    if (BD && typeof BD.notifyTaskCompletion === 'function') {
      try { BD.notifyTaskCompletion(); } catch (e) {}
    }
  }

  const BASE = location.origin;
  const API_WEEKS = '/admin/getCurrentPkZc';
  const API_WEEK_DATES = '/admin/getXqByZc';
  const API_KB = '/admin/getXsdSykb';
  const TYPES = [1, 2];

  function clean(v) {
    if (v === undefined || v === null) return '';
    const s = String(v).trim();
    return (s === '-' || s === '--' || s === '无' || s === 'null') ? '' : s;
  }

  function fmtTime(t) {
    const m = String(t || '').trim().match(/^(\d{1,2}):(\d{2})/);
    if (!m) return '';
    return String(parseInt(m[1], 10)).padStart(2, '0') + ':' + m[2];
  }

  function toMin(t) {
    const m = String(t || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return NaN;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }

  function modeOf(arr) {
    const cnt = new Map();
    arr.forEach(function (v) { cnt.set(v, (cnt.get(v) || 0) + 1); });
    let best = null;
    let bestN = -1;
    cnt.forEach(function (n, v) { if (n > bestN) { bestN = n; best = v; } });
    return best;
  }

  async function postForm(path, body) {
    const res = await fetch(BASE + path, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: body || ''
    });
    if (!res.ok) throw new Error('接口请求失败（HTTP ' + res.status + '）');
    const txt = await res.text();
    try { return JSON.parse(txt); } catch (e) { return null; }
  }

  // 本系统无学年学期下拉，接口按当前登录学期返回；周次由 getCurrentPkZc 获取
  async function fetchWeeks() {
    let weeks = [];
    try {
      const zcRes = await postForm(API_WEEKS, '');
      if (zcRes && zcRes.ret === 0 && Array.isArray(zcRes.data)) {
        weeks = zcRes.data.map(function (v) { return parseInt(v, 10); })
          .filter(function (n) { return Number.isFinite(n) && n >= 1 && n <= 30; });
      }
    } catch (e) { weeks = []; }
    if (!weeks.length) {
      for (let i = 1; i <= 30; i++) {
        let r = null;
        try { r = await postForm(API_WEEK_DATES, 'zc=' + i); } catch (e) { r = null; }
        if (!r || r.ret !== 0 || !Array.isArray(r.data) || !r.data.length) break;
        weeks.push(i);
      }
    }
    weeks = Array.from(new Set(weeks)).sort(function (a, b) { return a - b; });
    if (!weeks.length) throw new Error('无法确定本学期的周次列表');
    return weeks;
  }

  async function fetchWeekTables(weeks) {
    const jobs = [];
    weeks.forEach(function (zc) {
      TYPES.forEach(function (t) { jobs.push({ zc: zc, t: t }); });
    });
    const raw = [];
    let cursor = 0;
    async function worker() {
      while (cursor < jobs.length) {
        const job = jobs[cursor++];
        let r = null;
        try { r = await postForm(API_KB, 'type=' + job.t + '&zc=' + job.zc); } catch (e) { r = null; }
        if (r && r.ret === 0 && r.data) raw.push({ zc: job.zc, data: r.data });
      }
    }
    await Promise.all(Array.from({ length: Math.min(9, jobs.length) }, worker));
    if (!raw.length) throw new Error('课表接口没有返回数据，可能登录状态已失效');
    return raw;
  }

  // 作息来自接口 jcKcxx 的 jc / kssj / jssj
  function parseTimeSlots(raw) {
    const slotMap = new Map();
    raw.forEach(function (item) {
      (item.data.jcKcxx || []).forEach(function (s) {
        const n = parseInt(s.jc, 10);
        const st = fmtTime(s.kssj);
        const et = fmtTime(s.jssj);
        if (n >= 1 && n <= 20 && st && et && !slotMap.has(n)) {
          slotMap.set(n, { number: n, startTime: st, endTime: et });
        }
      });
    });
    return Array.from(slotMap.values()).sort(function (a, b) { return a.number - b.number; });
  }

  function parseCourses(raw) {
    const rawItems = [];
    const noteNames = new Map();
    raw.forEach(function (item) {
      (item.data.sjk || []).forEach(function (s) {
        const n = clean(s.kcmc);
        if (n) noteNames.set(n, clean(s.zcstr));
      });
      (item.data.jcKcxx || []).forEach(function (slot) {
        const jc = parseInt(slot.jc, 10);
        if (!(jc >= 1 && jc <= 20)) return;
        (slot.kbxx || []).forEach(function (cell) {
          const day = parseInt(cell.yzxq, 10);
          if (!(day >= 1 && day <= 7)) return;
          (cell.kcxx || []).forEach(function (c) {
            const name = clean(c.kcmc);
            if (!name) return;
            rawItems.push({
              name: name,
              teacher: clean(c.teacher),
              position: clean(c.classroom),
              day: day,
              jc: jc,
              week: item.zc
            });
          });
        });
      });
    });

    let bad = 0;
    const groups = new Map();
    rawItems.forEach(function (it) {
      if (!(it.week >= 1 && it.week <= 30)) { bad++; return; }
      const key = [it.week, it.day, it.name, it.teacher, it.position].join('\u0001');
      if (!groups.has(key)) {
        groups.set(key, {
          name: it.name, teacher: it.teacher, position: it.position,
          day: it.day, week: it.week, sections: new Set()
        });
      }
      groups.get(key).sections.add(it.jc);
    });

    const blocks = [];
    groups.forEach(function (g) {
      const arr = Array.from(g.sections).sort(function (a, b) { return a - b; });
      let start = arr[0];
      let prev = arr[0];
      function push(s, e) {
        blocks.push({
          name: g.name, teacher: g.teacher, position: g.position,
          day: g.day, startSection: s, endSection: e, weeks: [g.week]
        });
      }
      for (let i = 1; i < arr.length; i++) {
        if (arr[i] === prev + 1) { prev = arr[i]; continue; }
        push(start, prev);
        start = arr[i];
        prev = arr[i];
      }
      push(start, prev);
    });

    const mergedMap = new Map();
    blocks.forEach(function (b) {
      const k = [b.name, b.teacher, b.position, b.day, b.startSection, b.endSection].join('\u0001');
      if (!mergedMap.has(k)) mergedMap.set(k, Object.assign({}, b, { weeks: new Set(b.weeks) }));
      else b.weeks.forEach(function (w) { mergedMap.get(k).weeks.add(w); });
    });
    const list = [];
    mergedMap.forEach(function (b) {
      list.push(Object.assign({}, b, {
        weeks: Array.from(b.weeks).sort(function (x, y) { return x - y; })
      }));
    });

    const bySameWeeks = new Map();
    list.forEach(function (b) {
      const k = [b.name, b.teacher, b.position, b.day, b.weeks.join(',')].join('\u0001');
      if (!bySameWeeks.has(k)) bySameWeeks.set(k, []);
      bySameWeeks.get(k).push(b);
    });
    const finalList = [];
    bySameWeeks.forEach(function (arr) {
      arr.sort(function (a, b) { return a.startSection - b.startSection; });
      let cur = Object.assign({}, arr[0]);
      for (let i = 1; i < arr.length; i++) {
        const n = arr[i];
        if (n.startSection <= cur.endSection + 1) {
          cur.endSection = Math.max(cur.endSection, n.endSection);
        } else {
          finalList.push(cur);
          cur = Object.assign({}, n);
        }
      }
      finalList.push(cur);
    });

    const courses = finalList.filter(function (c) {
      const ok = !!c.name && c.day >= 1 && c.day <= 7 &&
        c.startSection >= 1 && c.endSection >= c.startSection && c.endSection <= 20 &&
        Array.isArray(c.weeks) && c.weeks.length > 0;
      if (!ok) bad++;
      return ok;
    }).map(function (c) {
      return {
        name: c.name,
        position: c.position || '',
        teacher: c.teacher || '',
        day: c.day,
        startSection: c.startSection,
        endSection: c.endSection,
        weeks: c.weeks
      };
    });

    return { courses: courses, bad: bad, noteCount: noteNames.size };
  }

  async function buildConfig(weeks, timeSlots) {
    const config = {};
    try {
      if (weeks.length && weeks[0] === 1) {
        const w1 = await postForm(API_WEEK_DATES, 'zc=1');
        if (w1 && w1.ret === 0 && Array.isArray(w1.data) && w1.data.length) {
          const parts = String(w1.data[0].date || '').split('-');
          const m = parseInt(parts[0], 10);
          const d = parseInt(parts[1], 10);
          if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
            const now = new Date();
            let y = now.getFullYear();
            if (new Date(y, m - 1, d).getTime() - now.getTime() > 120 * 86400000) y -= 1;
            config.semesterStartDate = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
          }
        }
      }
    } catch (e) {}
    if (weeks.length) config.semesterTotalWeeks = weeks.length;
    if (timeSlots.length) {
      const durs = timeSlots.map(function (s) {
        return toMin(s.endTime) - toMin(s.startTime);
      }).filter(function (v) { return v > 0 && v < 200; });
      const gaps = [];
      for (let i = 1; i < timeSlots.length; i++) {
        const g = toMin(timeSlots[i].startTime) - toMin(timeSlots[i - 1].endTime);
        if (g > 0 && g < 120) gaps.push(g);
      }
      const cd = modeOf(durs);
      const bd = modeOf(gaps);
      if (cd) config.defaultClassDuration = cd;
      if (bd) config.defaultBreakDuration = bd;
    }
    return Object.keys(config).length ? config : null;
  }

  async function runImportFlow() {
    toast('正在读取周次…');
    const weeks = await fetchWeeks();
    toast('正在读取整学期课表…');
    const raw = await fetchWeekTables(weeks);

    const timeSlots = parseTimeSlots(raw);
    const parsed = parseCourses(raw);
    if (!parsed.courses.length) throw new Error('没有解析到任何有效课程，可能该学期课表为空');
    const config = await buildConfig(weeks, timeSlots);

    const tip = '学期：当前登录学期' +
      '\n课程：' + parsed.courses.length + ' 条' +
      '\n跳过：' + parsed.bad + ' 条' +
      (parsed.noteCount ? '\n备注课程：' + parsed.noteCount + ' 门（无星期/节次，不导入）' : '') +
      '\n作息：' + timeSlots.length + ' 节';
    const ok = await alert('确认导入', tip + '\n\n导入会覆盖当前课表。', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(parsed.courses);
    if (config) await saveConfig(config);
    if (timeSlots.length) await saveSlots(timeSlots);

    let msg = '已导入 ' + parsed.courses.length + ' 条课程记录（覆盖 ' + weeks.length + ' 周）';
    if (parsed.bad) msg += '，跳过无效 ' + parsed.bad + ' 条';
    if (parsed.noteCount) msg += '；另有 ' + parsed.noteCount + ' 门备注课程无星期/节次未导入';
    toast(msg);
    finish();
  }

  try {
    await runImportFlow();
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    await alert('导入失败', msg, '知道了');
    toast('导入失败：' + msg);
  }
})();