// 宁德师范学院（jwgl.ndnu.edu.cn，正方 jwglxt）整学期课表适配器
(async function main() {
  const BP = typeof shiguangBridgePromise === 'undefined' ? null : await shiguangBridgePromise;
  const BD = typeof shiguangBridge !== 'undefined' ? shiguangBridge : null;

  // 同步桥只用来提示与结束任务，必须判空
  function toast(msg) {
    if (!BD || typeof BD.showToast !== 'function') return;
    try { BD.showToast(msg); } catch (e) {}
  }

  async function alert(title, content, confirmText) {
    if (!BP || typeof BP.showAlert !== 'function') return true;
    return (await BP.showAlert(title, content, confirmText || '确定')) !== false;
  }

  // 只有一个选项时直接采用，不再弹选择框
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

  // 保存失败一律抛错，避免误报导入成功
  function ensure(result, label) {
    if (result === false || result === 'false' || result === null) throw new Error(label + '失败');
  }

  async function saveCourses(courses) {
    if (!BP || typeof BP.saveImportedCourses !== 'function') throw new Error('桥未就绪，请重试');
    ensure(await BP.saveImportedCourses(JSON.stringify(courses)), '课程保存');
  }

  async function saveConfig(cfg) {
    if (!BP || typeof BP.saveCourseConfig !== 'function') throw new Error('桥未就绪，请重试');
    ensure(await BP.saveCourseConfig(JSON.stringify(cfg)), '学期配置保存');
  }

  async function saveSlots(slots) {
    if (!BP || typeof BP.savePresetTimeSlots !== 'function') throw new Error('桥未就绪，请重试');
    ensure(await BP.savePresetTimeSlots(JSON.stringify(slots)), '作息保存');
  }

  function finish() {
    if (!BD || typeof BD.notifyTaskCompletion !== 'function') return;
    try { BD.notifyTaskCompletion(); } catch (e) {}
  }

  const ORIGIN = location.origin;
  const GNMKDM = 'N2151';
  const PAGE_URL = ORIGIN + '/jwglxt/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=' + GNMKDM + '&layout=default';
  const API_KB = ORIGIN + '/jwglxt/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=' + GNMKDM;
  const API_JC = ORIGIN + '/jwglxt/kbcx/xskbcx_cxRjc.html?gnmkdm=' + GNMKDM;

  // 学年/学期下拉框用正则解析，避免依赖 DOMParser 的实现差异
  function parseSelect(html, id) {
    const selRe = new RegExp('<select[^>]*id\\s*=\\s*["\']' + id + '["\'][\\s\\S]*?</select>', 'i');
    const m = String(html || '').match(selRe);
    if (!m) return { labels: [], values: [], def: 0 };
    const labels = [];
    const values = [];
    let def = 0;
    let selectedSeen = false;
    const optRe = /<option([^>]*)>([\s\S]*?)<\/option>/gi;
    let om;
    while ((om = optRe.exec(m[0])) !== null) {
      const attrs = om[1] || '';
      const vm = attrs.match(/value\s*=\s*["']([^"']*)["']/i);
      const value = vm ? vm[1].trim() : '';
      const text = om[2].replace(/<[^>]*>/g, '').trim();
      if (!value) continue;
      if (/selected/i.test(attrs) && !selectedSeen) { def = labels.length; selectedSeen = true; }
      labels.push(text || value);
      values.push(value);
    }
    return { labels: labels, values: values, def: def };
  }

  function parseWeeks(text) {
    const weeks = {};
    String(text || '').split(/[,，、;；]/).forEach(function (segment) {
      const onlyOdd = segment.indexOf('单') >= 0;
      const onlyEven = segment.indexOf('双') >= 0;
      const s = segment.replace(/[周（）()单双]/g, '');
      const re = /(\d{1,2})\s*(?:[-—~至]\s*(\d{1,2}))?/g;
      let m;
      while ((m = re.exec(s))) {
        let a = parseInt(m[1], 10);
        let b = m[2] ? parseInt(m[2], 10) : a;
        if (isNaN(a) || isNaN(b)) continue;
        if (b < a) { const t = a; a = b; b = t; }
        for (let w = Math.max(1, a); w <= b && w <= 30; w++) {
          if (onlyOdd && w % 2 === 0) continue;
          if (onlyEven && w % 2 === 1) continue;
          weeks[w] = true;
        }
      }
    });
    return Object.keys(weeks).map(Number).sort(function (x, y) { return x - y; });
  }

  // jcs 可能是「1-2节」或「1-2节,5-6节」，逗号分隔的每段各成一块
  function parseSections(item) {
    const raw = String(item.jcs || item.jc || item.jcor || '').replace(/节/g, '').trim();
    const segs = [];
    raw.split(',').forEach(function (seg) {
      seg = seg.trim();
      if (!seg) return;
      const m = seg.match(/^(\d+)\s*[-~]\s*(\d+)$/);
      if (m) {
        const start = parseInt(m[1], 10);
        const end = parseInt(m[2], 10);
        if (start >= 1 && start <= 20 && end >= start && end <= 20) segs.push({ start: start, end: end });
        return;
      }
      const one = seg.match(/^(\d+)$/);
      if (one) {
        const v = parseInt(one[1], 10);
        if (v >= 1 && v <= 20) segs.push({ start: v, end: v });
      }
    });
    return segs;
  }

  function normalizeCourses(raw) {
    const units = [];
    let bad = 0;
    (Array.isArray(raw) ? raw : []).forEach(function (it) {
      if (!it) { bad++; return; }
      const name = String(it.kcmc || '').trim();
      const day = parseInt(it.xqj, 10);
      const weeks = parseWeeks(it.zcd || it.zcmc || '');
      const segs = parseSections(it);
      const teacher = String(it.xm || '').trim();
      const position = String(it.cdmc || it.cdbh || '').trim();
      if (!name || !(day >= 1 && day <= 7) || !weeks.length || !segs.length) { bad++; return; }
      segs.forEach(function (sg) {
        units.push({
          name: name, teacher: teacher, position: position,
          day: day, startSection: sg.start, endSection: sg.end, weeks: weeks.slice()
        });
      });
    });

    // 阶段一：同课同周次且节次相邻，合并成一整段
    const stage1 = [];
    const g1 = new Map();
    units.forEach(function (u) {
      const k = [u.name, u.teacher, u.position, u.day, u.weeks.join(',')].join('||');
      if (!g1.has(k)) g1.set(k, []);
      g1.get(k).push(u);
    });
    g1.forEach(function (group) {
      group.sort(function (a, b) { return a.startSection - b.startSection; });
      let cur = null;
      group.forEach(function (u) {
        if (cur && u.startSection <= cur.endSection + 1) {
          cur.endSection = Math.max(cur.endSection, u.endSection);
        } else {
          if (cur) stage1.push(cur);
          cur = { name: u.name, teacher: u.teacher, position: u.position, day: u.day, startSection: u.startSection, endSection: u.endSection, weeks: u.weeks.slice() };
        }
      });
      if (cur) stage1.push(cur);
    });

    // 阶段二：同课同节次，周次取并集
    const g2 = new Map();
    stage1.forEach(function (u) {
      const k = [u.name, u.teacher, u.position, u.day, u.startSection, u.endSection].join('||');
      if (!g2.has(k)) {
        g2.set(k, { name: u.name, teacher: u.teacher, position: u.position, day: u.day, startSection: u.startSection, endSection: u.endSection, weeks: [] });
      }
      const t = g2.get(k);
      u.weeks.forEach(function (w) { if (t.weeks.indexOf(w) < 0) t.weeks.push(w); });
    });
    const courses = Array.from(g2.values());
    courses.forEach(function (c) { c.weeks.sort(function (a, b) { return a - b; }); });
    courses.sort(function (a, b) { return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name, 'zh'); });
    return { courses: courses, bad: bad };
  }

  async function postForm(url, params) {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: params
    });
    if (!res.ok) throw new Error('接口请求失败（HTTP ' + res.status + '），请重新登录教务系统');
    const text = await res.text();
    if (!text) throw new Error('接口无响应，可能是登录已失效');
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new Error('接口返回非 JSON（可能是登录已失效）');
    }
  }

  function fetchKb(xnm, xqm) {
    return postForm(API_KB, 'xnm=' + encodeURIComponent(xnm) + '&xqm=' + encodeURIComponent(xqm) +
      '&kzlx=ck&xsdm=&kclbdm=&kclxdm=');
  }

  // 节次作息来自教务的节次接口，取不到就不保存
  async function fetchTimeSlots(xnm, xqm, xqhId) {
    if (!xqhId) return [];
    const data = await postForm(API_JC, 'xnm=' + encodeURIComponent(xnm) + '&xqm=' + encodeURIComponent(xqm) +
      '&xqh_id=' + encodeURIComponent(xqhId));
    const slots = [];
    (Array.isArray(data) ? data : []).forEach(function (it) {
      const n = parseInt(it && it.jcmc, 10);
      const s = String((it && it.qssj) || '').trim();
      const e = String((it && it.jssj) || '').trim();
      if (n >= 1 && n <= 20 && /^\d{1,2}:\d{2}$/.test(s) && /^\d{1,2}:\d{2}$/.test(e)) {
        slots.push({ number: n, startTime: s, endTime: e });
      }
    });
    slots.sort(function (a, b) { return a.number - b.number; });
    return slots;
  }

  async function fetchAcademicOptions() {
    const res = await fetch(PAGE_URL, { credentials: 'include' });
    if (!res.ok) throw new Error('课表查询页读取失败（HTTP ' + res.status + '），请重新登录教务系统');
    const html = await res.text();
    if (!html || html.length < 200) throw new Error('课表查询页读取失败，请重新登录教务系统');
    const year = parseSelect(html, 'xnm');
    const term = parseSelect(html, 'xqm');
    if (!year.labels.length || !term.labels.length) throw new Error('未找到学年/学期下拉框，请重新登录教务系统');
    return { year: year, term: term };
  }

  async function chooseSemester() {
    const ac = await fetchAcademicOptions();
    const yi = await select('选择学年', ac.year.labels, ac.year.def);
    if (yi === null) return null;
    const xnm = ac.year.values[yi];
    if (!xnm) throw new Error('学年选择无效');

    // 逐个学期探一次，默认落在真正有课表的学期
    const counts = await Promise.all(ac.term.values.map(function (v) {
      return fetchKb(xnm, v).then(function (d) {
        return ((d && d.kbList) || []).length;
      }, function () { return 0; });
    }));
    const withCourse = [];
    counts.forEach(function (n, i) { if (n > 0) withCourse.push(i); });
    if (!withCourse.length) throw new Error('该学年各学期都没有课表数据');

    const defTerm = withCourse.indexOf(ac.term.def) >= 0 ? ac.term.def : withCourse[0];
    const ti = await select('选择学期', ac.term.labels, defTerm);
    if (ti === null) return null;
    const xqm = ac.term.values[ti];
    if (!xqm) throw new Error('学期选择无效');
    return { xnm: xnm, xqm: xqm, label: ac.year.labels[yi] + ' ' + ac.term.labels[ti] };
  }

  async function runImportFlow() {
    toast('正在读取学年学期…');
    const sem = await chooseSemester();
    if (!sem) { toast('已取消，未导入'); return; }

    toast('正在读取课表…');
    const kbData = await fetchKb(sem.xnm, sem.xqm);
    const kbList = Array.isArray(kbData && kbData.kbList) ? kbData.kbList : [];
    if (!kbList.length) throw new Error('该学期未查到课程（' + sem.label + '）');

    const xqhId = (kbList[0] && kbList[0].xqh_id) || '';
    const timeSlots = await fetchTimeSlots(sem.xnm, sem.xqm, xqhId).catch(function () { return []; });

    const normalized = normalizeCourses(kbList);
    const courses = normalized.courses;
    if (!courses.length) {
      throw new Error('课程解析结果为空（原始 ' + kbList.length + ' 条，跳过 ' + normalized.bad + ' 条）');
    }

    let tip = '学期：' + sem.label + '\n课程：' + courses.length + ' 条';
    if (normalized.bad) tip += '\n跳过：' + normalized.bad + ' 条信息不全';
    if (timeSlots.length) tip += '\n作息：' + timeSlots.length + ' 节';
    const ok = await alert('确认导入', tip + '\n\n导入会覆盖当前课表。', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(courses);

    let maxWeek = 0;
    courses.forEach(function (c) { c.weeks.forEach(function (w) { if (w > maxWeek) maxWeek = w; }); });
    if (maxWeek > 0) await saveConfig({ semesterTotalWeeks: maxWeek });
    if (timeSlots.length) await saveSlots(timeSlots);

    const names = {};
    courses.forEach(function (c) { names[c.name] = true; });
    toast('已导入 ' + Object.keys(names).length + ' 门课程（' + courses.length + ' 条安排）' +
      (normalized.bad ? '，跳过 ' + normalized.bad + ' 条异常' : '') +
      (timeSlots.length ? '，作息 ' + timeSlots.length + ' 节' : ''));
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
