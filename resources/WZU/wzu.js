// 梧州学院（正方 jwglxt，kbcx 课表接口）整学期课表适配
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
    ensure(await BP.saveCourseConfig(JSON.stringify(cfg)), '课表配置保存');
  }

  async function saveTimeSlots(slots) {
    if (!BP || typeof BP.savePresetTimeSlots !== 'function') throw new Error('桥未就绪，请重试');
    ensure(await BP.savePresetTimeSlots(JSON.stringify(slots)), '作息时间保存');
  }

  function finish() {
    if (!BD || typeof BD.notifyTaskCompletion !== 'function') return;
    try { BD.notifyTaskCompletion(); } catch (e) {}
  }

  const BASE = location.origin + '/jwglxt';
  const INDEX_PATH = '/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151';
  const KB_PATH = '/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151';
  const CAL_PATH = '/kbcx/xskbcx_cxXsKb.html?gnmkdm=N2151';
  const JC_PATH = '/kbcx/xskbcx_cxRjc.html';

  function encodeForm(params) {
    return Object.keys(params || {}).map(function (k) {
      const v = params[k] == null ? '' : params[k];
      return encodeURIComponent(k) + '=' + encodeURIComponent(String(v));
    }).join('&');
  }

  async function requestText(path, options) {
    let res;
    try {
      res = await fetch(BASE + path, options);
    } catch (e) {
      throw new Error('无法连接教务系统，请确认已登录并稍后重试');
    }
    if (!res.ok) throw new Error('接口请求失败（HTTP ' + res.status + '）');
    return await res.text();
  }

  async function postJson(path, params) {
    const text = await requestText(path, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: encodeForm(params)
    });
    if (!text) throw new Error('接口无响应');
    try {
      return JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch (e) {
      throw new Error('课表接口返回异常，请重新登录教务系统');
    }
  }

  function normalizeClock(v) {
    const m = String(v || '').trim().match(/^(\d{1,2}):(\d{2})/);
    if (!m) return '';
    return (m[1].length === 1 ? '0' + m[1] : m[1]) + ':' + m[2];
  }

  function toMin(t) {
    const a = String(t || '').split(':').map(Number);
    return (a[0] || 0) * 60 + (a[1] || 0);
  }

  function parseSections(raw) {
    const s = String(raw || '').replace(/第/g, '').replace(/节/g, '').trim();
    if (!s) return null;
    const parts = s.split(/[,，;；、]/);
    let lo = 0;
    let hi = 0;
    let found = false;
    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i].trim();
      if (!seg) continue;
      const m = seg.match(/^(\d+)(?:\s*[-—~至]\s*(\d+))?$/);
      if (!m) continue;
      const a = parseInt(m[1], 10);
      const b = m[2] ? parseInt(m[2], 10) : a;
      const s0 = Math.min(a, b);
      const e0 = Math.max(a, b);
      if (!found) {
        lo = s0;
        hi = e0;
        found = true;
      } else {
        if (s0 < lo) lo = s0;
        if (e0 > hi) hi = e0;
      }
    }
    if (!found) {
      const nums = s.match(/\d+/g);
      if (!nums || !nums.length) return null;
      lo = parseInt(nums[0], 10);
      hi = parseInt(nums[nums.length - 1], 10);
    }
    return { startSection: lo, endSection: hi };
  }

  // 展开周次文本，兼容单双周标记，范围限定 1-30
  function parseWeeks(raw) {
    const set = new Set();
    if (!raw) return [];
    const s = String(raw);
    const onlyEven = /[（(]\s*双\s*[)）]/.test(s);
    const onlyOdd = /[（(]\s*单\s*[)）]/.test(s);
    s.split(/[,，、;；\s]+/).forEach(function (tok) {
      let t = tok.trim();
      if (!t) return;
      const segEven = onlyEven || t.indexOf('双') >= 0;
      const segOdd = onlyOdd || t.indexOf('单') >= 0;
      t = t.replace(/[第周（）()单双]/g, '');
      const re = /(\d{1,2})\s*(?:[-—~至]\s*(\d{1,2}))?/g;
      let m;
      while ((m = re.exec(t))) {
        let a = parseInt(m[1], 10);
        let b = m[2] ? parseInt(m[2], 10) : a;
        if (isNaN(a) || isNaN(b)) continue;
        if (b < a) { const tmp = a; a = b; b = tmp; }
        for (let w = Math.max(1, a); w <= b && w <= 30; w++) {
          if (segOdd && !segEven && w % 2 === 0) continue;
          if (segEven && !segOdd && w % 2 === 1) continue;
          set.add(w);
        }
      }
    });
    return Array.from(set).sort(function (a, b) { return a - b; });
  }

  function sameWeeks(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  // 两阶段合并：先同课同节次合并周次，再同课同周次合并相邻节次
  function normalizeCourses(kbList) {
    const map = new Map();
    let bad = 0;
    (Array.isArray(kbList) ? kbList : []).forEach(function (it) {
      if (!it) { bad++; return; }
      const name = String(it.kcmc || '').trim();
      const teacher = String(it.xm || '').trim();
      const position = String(it.cdmc || it.cdbh || '').trim();
      const day = parseInt(it.xqj, 10);
      const sec = parseSections(it.jcs || it.jcor || '');
      const weeks = parseWeeks(it.zcd);
      if (!name || !(day >= 1 && day <= 7) || !sec ||
          sec.startSection < 1 || sec.startSection > 20 ||
          sec.endSection < sec.startSection || sec.endSection > 20 ||
          !weeks.length) {
        bad++;
        return;
      }
      const key = [name, teacher, position, day, sec.startSection, sec.endSection].join('|');
      const ex = map.get(key);
      if (ex) {
        weeks.forEach(function (w) {
          if (ex.weeks.indexOf(w) < 0) ex.weeks.push(w);
        });
        ex.weeks.sort(function (a, b) { return a - b; });
      } else {
        map.set(key, {
          name: name,
          position: position,
          teacher: teacher,
          day: day,
          startSection: sec.startSection,
          endSection: sec.endSection,
          weeks: weeks.slice()
        });
      }
    });

    const groups = new Map();
    map.forEach(function (c) {
      const gk = [c.name, c.teacher, c.position, c.day].join('|');
      if (!groups.has(gk)) groups.set(gk, []);
      groups.get(gk).push(c);
    });
    const out = [];
    groups.forEach(function (arr) {
      arr.sort(function (a, b) {
        return a.startSection - b.startSection || a.endSection - b.endSection;
      });
      const local = [];
      arr.forEach(function (c) {
        const tgt = local.find(function (o) {
          return o.endSection + 1 === c.startSection && sameWeeks(o.weeks, c.weeks);
        });
        if (tgt) {
          tgt.endSection = c.endSection;
        } else {
          local.push(c);
        }
      });
      local.forEach(function (c) { out.push(c); });
    });
    out.sort(function (a, b) {
      return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name);
    });
    return { courses: out, bad: bad };
  }

  function readOptions(sel) {
    if (!sel) return [];
    const all = Array.prototype.slice.call(sel.querySelectorAll('option'));
    const out = [];
    all.forEach(function (o) {
      const v = String(o.value || '').trim();
      const t = String(o.textContent || '').trim();
      if (!v || !t || /^-{2,}/.test(t)) return;
      out.push({ v: v, t: t, s: !!o.selected || o.hasAttribute('selected') });
    });
    return out;
  }

  async function fetchAcademicOptions() {
    const html = await requestText(INDEX_PATH, { credentials: 'include' });
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const years = readOptions(doc.querySelector('#xnm'));
    const terms = readOptions(doc.querySelector('#xqm'));
    if (!years.length || !terms.length) throw new Error('未找到学年/学期下拉框（xnm/xqm）');

    let yi = 0;
    let ti = 0;
    for (let i = 0; i < years.length; i++) if (years[i].s) { yi = i; break; }
    for (let i = 0; i < terms.length; i++) if (terms[i].s) { ti = i; break; }

    const combos = [];
    const labels = [];
    years.forEach(function (y) {
      terms.forEach(function (t) {
        combos.push({ xnm: y.v, xqm: t.v });
        labels.push(y.t + ' ' + t.t);
      });
    });
    return { combos: combos, labels: labels, def: yi * terms.length + ti };
  }

  async function chooseSemester() {
    const ac = await fetchAcademicOptions();
    const pick = await select('选择学年学期', ac.labels, ac.def);
    if (pick === null) return null;
    const sem = ac.combos[pick];
    if (!sem) throw new Error('学年学期选择无效');
    return { xnm: sem.xnm, xqm: sem.xqm, label: ac.labels[pick] };
  }

  // 校历：从 xskbcx_cxXsKb 取第一周起始日期与总周数
  async function fetchCalendar(sem) {
    try {
      const data = await postJson(CAL_PATH, {
        xnm: sem.xnm, xqm: sem.xqm, zs: '1', doType: 'app'
      });
      if (!data || typeof data !== 'object') return null;
      let startDate = '';
      const list = Array.isArray(data.rqazcList) ? data.rqazcList : [];
      if (list.length && list[0] && list[0].rq) {
        const m = String(list[0].rq).match(/(\d{4}-\d{2}-\d{2})/);
        if (m) startDate = m[1];
      }
      let totalWeeks = 0;
      const kcms = data.xsxx && data.xsxx.KCMS ? parseInt(data.xsxx.KCMS, 10) : 0;
      if (kcms > 0) totalWeeks = kcms;
      return { semesterStartDate: startDate, semesterTotalWeeks: totalWeeks };
    } catch (e) {
      return null;
    }
  }

  // 作息：从 xskbcx_cxRjc 取每节起止时间
  async function fetchTimeSlots(sem, xqhId) {
    if (!xqhId) return [];
    try {
      const data = await postJson(JC_PATH, {
        xnm: sem.xnm, xqm: sem.xqm, xqh_id: xqhId
      });
      const slots = [];
      (Array.isArray(data) ? data : []).forEach(function (it) {
        if (!it) return;
        const n = parseInt(it.jcmc, 10);
        const s = normalizeClock(it.qssj);
        const e = normalizeClock(it.jssj);
        if (!isNaN(n) && n >= 1 && n <= 20 && s && e) {
          slots.push({ number: n, startTime: s, endTime: e });
        }
      });
      slots.sort(function (a, b) { return a.number - b.number; });
      return slots;
    } catch (e) {
      return [];
    }
  }

  async function runImportFlow() {
    const sem = await chooseSemester();
    if (!sem) { toast('已取消，未导入'); return; }

    toast('正在读取课表…');
    const kb = await postJson(KB_PATH, {
      xnm: sem.xnm, xqm: sem.xqm, kzlx: 'ck', xsdm: ''
    });
    const kbList = kb && Array.isArray(kb.kbList) ? kb.kbList : null;
    if (!kbList) throw new Error('课表接口返回异常，请重新登录教务系统');
    if (!kbList.length) throw new Error('该学年学期没有课表数据（' + sem.label + '）');

    const xqhId = (kbList[0] && kbList[0].xqh_id) ? String(kbList[0].xqh_id) : '1';
    const results = await Promise.all([
      fetchCalendar(sem),
      fetchTimeSlots(sem, xqhId)
    ]);
    const cal = results[0];
    const timeSlots = results[1];

    const normalized = normalizeCourses(kbList);
    const courses = normalized.courses;
    if (!courses.length) {
      throw new Error('未解析到有效课程（原始 ' + kbList.length + ' 条，异常 ' + normalized.bad + ' 条）');
    }

    const skippedNames = (Array.isArray(kb.sjkList) ? kb.sjkList : [])
      .map(function (s) { return s && s.kcmc ? String(s.kcmc).trim() : ''; })
      .filter(Boolean);

    let tip = '学期：' + sem.label + '\n课程：' + courses.length + ' 门';
    if (normalized.bad) tip += '\n跳过：' + normalized.bad + ' 条信息不全';
    if (skippedNames.length) tip += '\n实践课跳过：' + skippedNames.length + ' 门';
    if (timeSlots.length) tip += '\n作息：' + timeSlots.length + ' 节';
    const ok = await alert('确认导入', tip + '\n\n导入会覆盖当前课表。', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    const cfg = {};
    if (cal && cal.semesterStartDate) cfg.semesterStartDate = cal.semesterStartDate;
    let maxWeek = 0;
    courses.forEach(function (c) {
      c.weeks.forEach(function (w) { if (w > maxWeek) maxWeek = w; });
    });
    const calWeeks = cal && cal.semesterTotalWeeks ? cal.semesterTotalWeeks : 0;
    const totalWeeks = Math.max(calWeeks, maxWeek);
    if (totalWeeks > 0) cfg.semesterTotalWeeks = totalWeeks;
    if (timeSlots.length >= 2) {
      const dur = toMin(timeSlots[0].endTime) - toMin(timeSlots[0].startTime);
      const brk = toMin(timeSlots[1].startTime) - toMin(timeSlots[0].endTime);
      if (dur > 0) cfg.defaultClassDuration = dur;
      if (brk > 0) cfg.defaultBreakDuration = brk;
    }

    await saveCourses(courses);
    if (Object.keys(cfg).length) await saveConfig(cfg);
    if (timeSlots.length) await saveTimeSlots(timeSlots);

    let msg = '已导入 ' + courses.length + ' 门课程';
    if (normalized.bad) msg += '，跳过 ' + normalized.bad + ' 条异常';
    if (skippedNames.length) {
      msg += '；已跳过实践课 ' + skippedNames.length + ' 门（' + skippedNames.join('、') + '）';
    }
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
