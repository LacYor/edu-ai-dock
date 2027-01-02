// 昆明医科大学（青果教务）课表适配脚本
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

  // 只有一个选项时直接采用
  async function select(title, labels, def) {
    if (!labels.length) throw new Error('未找到可选项：' + title);
    if (labels.length === 1) return 0;
    if (!BP || typeof BP.showSingleSelection !== 'function') throw new Error('桥未就绪，请重试');
    const picked = await BP.showSingleSelection(title, JSON.stringify(labels), def);
    if (picked === null || picked === undefined) return null;
    const n = Number(picked);
    if (!isFinite(n) || n < 0) return null;
    return n < labels.length ? n : def;
  }

  async function saveCourses(courses) {
    if (!BP || typeof BP.saveImportedCourses !== 'function') throw new Error('桥未就绪，请重试');
    const ok = await BP.saveImportedCourses(JSON.stringify(courses));
    if (ok === false || ok === 'false' || ok === null) throw new Error('课程保存失败');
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
  const API_TERMS = '/frame/droplist/getDropLists.action';
  const API_CURRENT = '/jw/common/showYearTerm.action';
  const PAGE_WDKB = '/student/xkjg.wdkb.jsp';
  const API_KB = '/wsxk/xkjg.ckdgxsxdkchj_data10319.jsp';

  // 作息来自用户确认：上午 4 节、下午 5 节、晚上 3 节，每节 40 分钟，课间 10 分钟
  const TIME_SLOTS = [
    { number: 1, startTime: '08:30', endTime: '09:10' },
    { number: 2, startTime: '09:20', endTime: '10:00' },
    { number: 3, startTime: '10:10', endTime: '10:50' },
    { number: 4, startTime: '11:00', endTime: '11:40' },
    { number: 5, startTime: '13:00', endTime: '13:40' },
    { number: 6, startTime: '13:50', endTime: '14:30' },
    { number: 7, startTime: '14:40', endTime: '15:20' },
    { number: 8, startTime: '15:30', endTime: '16:10' },
    { number: 9, startTime: '16:20', endTime: '17:00' },
    { number: 10, startTime: '18:30', endTime: '19:10' },
    { number: 11, startTime: '19:20', endTime: '20:00' },
    { number: 12, startTime: '20:10', endTime: '20:50' }
  ];

  async function decodeText(res) {
    const buf = await res.arrayBuffer();
    try { return new TextDecoder('gbk').decode(buf); } catch (e) { return new TextDecoder('utf-8').decode(buf); }
  }

  function toB64(s) {
    const bytes = new TextEncoder().encode(s);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  async function postForm(path, body) {
    const res = await fetch(BASE + path, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: body || ''
    });
    if (!res.ok) throw new Error('接口请求失败（HTTP ' + res.status + '）');
    return await decodeText(res);
  }

  async function getText(path) {
    const res = await fetch(BASE + path, { method: 'GET', credentials: 'include' });
    if (!res.ok) throw new Error('页面读取失败（HTTP ' + res.status + '）');
    return await decodeText(res);
  }

  function expandWeeks(str) {
    const set = new Set();
    String(str).split(/[,，]/).forEach(function (seg) {
      seg = seg.trim();
      if (!seg) return;
      const m = seg.match(/^(\d+)\s*[-~至]\s*(\d+)$/);
      if (m) {
        let a = parseInt(m[1], 10);
        let b = parseInt(m[2], 10);
        if (a > b) { const t = a; a = b; b = t; }
        for (let i = Math.max(1, a); i <= b && i <= 30; i++) set.add(i);
      } else if (/^\d+$/.test(seg)) {
        const n = parseInt(seg, 10);
        if (n >= 1 && n <= 30) set.add(n);
      }
    });
    return Array.from(set).sort(function (x, y) { return x - y; });
  }

  async function fetchAcademicOptions() {
    let terms = [];
    try {
      const text = await postForm(API_TERMS, 'comboBoxName=StMsXnxqDxDesc&paramValue=&isYXB=0&isCDDW=0&isXQ=0&isDJKSLB=0&isZY=0');
      const arr = JSON.parse(text);
      if (Array.isArray(arr)) {
        terms = arr.map(function (x) {
          return { code: String(x.code || '').trim(), name: String(x.name || '').trim() };
        }).filter(function (t) { return t.code && t.name; });
      }
    } catch (e) { terms = []; }
    if (!terms.length) throw new Error('未获取到学年学期列表，请重新登录教务系统');

    let curCode = '';
    try {
      const text = await postForm(API_CURRENT, '');
      const j = JSON.parse(text);
      if (j && j.xn) curCode = String(j.xn) + '-' + (j.xqM !== undefined && j.xqM !== null ? String(j.xqM) : '0');
    } catch (e) { curCode = ''; }

    let defIdx = 0;
    for (let i = 0; i < terms.length; i++) {
      if (terms[i].code === curCode) { defIdx = i; break; }
    }
    return { terms: terms, defIdx: defIdx };
  }

  async function chooseSemester() {
    const ac = await fetchAcademicOptions();
    const idx = await select('选择要导入的学年学期', ac.terms.map(function (t) { return t.name; }), ac.defIdx);
    if (idx === null) return null;
    const chosen = ac.terms[idx];
    if (!chosen) throw new Error('学年学期选择无效');
    const parts = chosen.code.split('-');
    return {
      xn: parts[0],
      xq: parts.length > 1 ? parts[1] : '0',
      label: chosen.name
    };
  }

  async function fetchStudentNo() {
    const html = await getText(PAGE_WDKB);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const el = doc.querySelector('input#xh') || doc.querySelector('input[name="xh"]');
    const xh = el ? String(el.getAttribute('value') || el.value || '').trim() : '';
    if (!xh) throw new Error('未取到学号，无法查询课表');
    return xh;
  }

  async function fetchTimetableHtml(xn, xq, xh) {
    const params = toB64('xn=' + xn + '&xq=' + xq + '&xh=' + xh);
    const html = await getText(API_KB + '?params=' + encodeURIComponent(params));
    if (!html || html.indexOf('<table') < 0) throw new Error('课表接口未返回有效数据，可能登录已失效');
    return html;
  }

  function parseTimetable(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let idx = null;
    let rows = [];
    const tables = Array.prototype.slice.call(doc.querySelectorAll('table'));
    for (let i = 0; i < tables.length; i++) {
      const tb = tables[i];
      const thead = tb.querySelector('thead');
      if (!thead) continue;
      const htr = thead.querySelector('tr');
      if (!htr) continue;
      const hcells = Array.prototype.slice.call(htr.children).map(function (td) {
        return (td.textContent || '').replace(/\s+/g, '');
      });
      const iCourse = hcells.findIndex(function (t) { return t.indexOf('课程') >= 0; });
      const iTeacher = hcells.findIndex(function (t) { return t.indexOf('教师') >= 0; });
      const iTime = hcells.findIndex(function (t) { return t.indexOf('时间地点') >= 0; });
      if (iCourse < 0 || iTime < 0) continue;
      idx = { iCourse: iCourse, iTeacher: iTeacher, iTime: iTime };
      const body = tb.querySelector('tbody') || tb;
      rows = Array.prototype.slice.call(body.querySelectorAll('tr'));
      break;
    }
    if (!idx) throw new Error('未识别到课表表格结构，请确认教务系统页面正常');

    const weekdayMap = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7 };
    const list = [];
    let skipped = 0;
    rows.forEach(function (tr) {
      const tds = Array.prototype.slice.call(tr.children).filter(function (td) {
        return td.tagName === 'TD' && !/display\s*:\s*none/i.test(td.getAttribute('style') || '');
      });
      if (tds.length <= Math.max(idx.iCourse, idx.iTime)) return;
      const courseTxt = (tds[idx.iCourse].textContent || '').replace(/\s+/g, ' ').trim();
      const cm = courseTxt.match(/^\[[^\]]*\]\s*(.+)$/);
      const name = (cm ? cm[1] : courseTxt).trim();
      if (!name) return;
      let teacher = '';
      if (idx.iTeacher >= 0 && tds[idx.iTeacher]) {
        const tt = (tds[idx.iTeacher].textContent || '').replace(/[\u2000-\u200a]/g, ' ').trim();
        const names = [];
        const reT = /\[[^\]]*\]\s*([^\[\]\s]+)/g;
        let tm;
        while ((tm = reT.exec(tt)) !== null) names.push(tm[1]);
        teacher = names.length ? names.join('、') : tt;
      }
      const timeTxt = (tds[idx.iTime].textContent || '').replace(/[\u2000-\u200a]/g, ' ').trim();
      if (!timeTxt) { skipped++; return; }
      const re = /(\d[\d,，\-]*)\s*周\s*(?:\(\s*([单双])\s*\))?\s*([一二三四五六日天])\s*\[(\d+)(?:\s*[-~]\s*(\d+))?\]\s*([^,，]*)/g;
      let mt;
      let found = false;
      while ((mt = re.exec(timeTxt)) !== null) {
        const wd = weekdayMap[mt[3]];
        const s = parseInt(mt[4], 10);
        const e = mt[5] ? parseInt(mt[5], 10) : s;
        const position = (mt[6] || '').trim().replace(/\(\s*\d+\s*\)\s*$/, '').trim();
        let weeks = expandWeeks(mt[1]);
        if (mt[2] === '单') weeks = weeks.filter(function (w) { return w % 2 === 1; });
        if (mt[2] === '双') weeks = weeks.filter(function (w) { return w % 2 === 0; });
        if (!wd || !(s >= 1 && e >= s && e <= 20) || !weeks.length) continue;
        list.push({ name: name, teacher: teacher, position: position, day: wd, startSection: s, endSection: e, weeks: weeks });
        found = true;
      }
      if (!found) skipped++;
    });
    return { list: list, skipped: skipped };
  }

  function mergeCourses(list) {
    const map = new Map();
    list.forEach(function (c) {
      const key = [c.name, c.teacher, c.position, c.day, c.startSection, c.endSection].join('|');
      if (!map.has(key)) map.set(key, { c: c, weeks: new Set(c.weeks) });
      else c.weeks.forEach(function (w) { map.get(key).weeks.add(w); });
    });
    const flat = [];
    map.forEach(function (v) {
      flat.push({
        name: v.c.name, position: v.c.position, teacher: v.c.teacher,
        day: v.c.day, startSection: v.c.startSection, endSection: v.c.endSection,
        weeks: Array.from(v.weeks).sort(function (a, b) { return a - b; })
      });
    });
    flat.sort(function (a, b) {
      return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name);
    });
    const out = [];
    flat.forEach(function (c) {
      const prev = out[out.length - 1];
      if (prev && prev.name === c.name && prev.teacher === c.teacher && prev.position === c.position &&
          prev.day === c.day && prev.endSection + 1 === c.startSection &&
          prev.weeks.join(',') === c.weeks.join(',')) {
        prev.endSection = c.endSection;
      } else {
        out.push(Object.assign({}, c));
      }
    });
    return out;
  }

  async function runImportFlow() {
    const sem = await chooseSemester();
    if (!sem) { toast('已取消，未导入'); return; }

    toast('正在读取课表…');
    const xh = await fetchStudentNo();
    const html = await fetchTimetableHtml(sem.xn, sem.xq, xh);
    const parsed = parseTimetable(html);
    const courses = mergeCourses(parsed.list);
    if (!courses.length) {
      throw new Error('未解析到有效课程（跳过 ' + parsed.skipped + ' 条）');
    }

    const tip = '学期：' + sem.label +
      '\n课程：' + courses.length + ' 条' +
      '\n跳过：' + parsed.skipped + ' 条' +
      '\n作息：' + TIME_SLOTS.length + ' 节';
    const ok = await alert('确认导入', tip + '\n\n导入会覆盖当前课表。', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(courses);
    await saveSlots(TIME_SLOTS);

    toast('已导入 ' + courses.length + ' 条课程' + (parsed.skipped ? '，跳过 ' + parsed.skipped + ' 条' : '') + '，并写入作息时间');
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