// 南京工业大学（jwgl.njtech.edu.cn，正方教务，课表接口在 /kbcx 下）整学期课表适配器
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

  async function saveSlots(slots) {
    if (!BP || typeof BP.savePresetTimeSlots !== 'function') throw new Error('桥未就绪，请重试');
    ensure(await BP.savePresetTimeSlots(JSON.stringify(slots)), '作息保存');
  }

  function finish() {
    if (!BD || typeof BD.notifyTaskCompletion !== 'function') return;
    try { BD.notifyTaskCompletion(); } catch (e) {}
  }

  // 该校课表接口不带 /jwglxt 前缀
  const BASE = location.origin;
  const GNMKDM = 'N2151';

  async function request(url, init) {
    const res = await fetch(url, Object.assign({ credentials: 'include' }, init || {}));
    if (!res.ok) throw new Error('接口请求失败（HTTP ' + res.status + '），请重新登录教务系统');
    return res;
  }

  async function postForm(path, params) {
    const res = await request(BASE + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: new URLSearchParams(params).toString()
    });
    const text = await res.text();
    if (!text) throw new Error('接口无响应');
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new Error('接口返回非 JSON，可能登录已失效');
    }
  }

  // 学年 / 学期下拉框来自课表查询页
  function readSelect(doc, id) {
    const node = doc.querySelector('#' + id) || doc.querySelector('select[name="' + id + '"]');
    const list = [];
    let def = 0;
    if (!node) return { list: list, def: def };
    Array.prototype.slice.call(node.querySelectorAll('option')).forEach(function (o) {
      const value = (o.value || '').trim();
      const text = (o.textContent || '').trim();
      if (!value || !text || /^-{2,}/.test(text)) return;
      if (o.hasAttribute('selected')) def = list.length;
      list.push({ value: value, text: text });
    });
    return { list: list, def: def };
  }

  async function fetchAcademicOptions() {
    const res = await request(BASE + '/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=' + GNMKDM);
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const year = readSelect(doc, 'xnm');
    const term = readSelect(doc, 'xqm');
    if (!year.list.length || !term.list.length) throw new Error('未找到学年/学期下拉框，请重新登录教务系统');
    return { year: year, term: term };
  }

  // 整学期课表（kbList 覆盖全部周次，不是当前周视图）
  async function fetchCourses(xnm, xqm) {
    const data = await postForm('/kbcx/xskbcx_cxXsgrkb.html', {
      xnm: xnm, xqm: xqm, kzlx: 'ck', xsdm: '', kclbdm: '', kclxdm: ''
    });
    const list = data && Array.isArray(data.kbList) ? data.kbList : [];
    if (!list.length) throw new Error('该学年学期没有课表数据');
    let xqhId = '';
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].xqh_id) { xqhId = list[i].xqh_id; break; }
    }
    return { list: list, xqhId: xqhId };
  }

  // 作息：cxRjc 返回每节真实起止时间，需要课表里的 xqh_id
  async function fetchTimeSlots(xnm, xqm, xqhId) {
    if (!xqhId) return [];
    const arr = await postForm('/kbcx/xskbcx_cxRjc.html', { xnm: xnm, xqm: xqm, xqh_id: xqhId });
    if (!Array.isArray(arr)) return [];
    const slots = [];
    arr.forEach(function (it) {
      const number = parseInt(it && it.jcmc, 10);
      const startTime = String((it && it.qssj) || '').trim();
      const endTime = String((it && it.jssj) || '').trim();
      if (number >= 1 && number <= 20 && /^\d{1,2}:\d{2}$/.test(startTime) && /^\d{1,2}:\d{2}$/.test(endTime)) {
        slots.push({ number: number, startTime: startTime, endTime: endTime });
      }
    });
    slots.sort(function (a, b) { return a.number - b.number; });
    return slots;
  }

  // 周次描述：支持「1-4周,7-8周」「第9周」「4-6周(双)」「11-13周(单)」
  function parseWeeks(zcd) {
    const map = {};
    String(zcd || '').split(/[,，]/).forEach(function (seg) {
      const part = seg.trim();
      if (!part) return;
      let parity = 0;
      if (part.indexOf('单') >= 0) parity = 1;
      else if (part.indexOf('双') >= 0) parity = 2;
      const range = part.match(/(\d+)\s*[-~至]\s*(\d+)/);
      let a;
      let b;
      if (range) {
        a = parseInt(range[1], 10);
        b = parseInt(range[2], 10);
      } else {
        const one = part.match(/(\d+)/);
        if (!one) return;
        a = b = parseInt(one[1], 10);
      }
      if (isNaN(a) || isNaN(b)) return;
      if (b < a) { const t = a; a = b; b = t; }
      for (let w = Math.max(1, a); w <= b && w <= 30; w++) {
        if (parity === 1 && w % 2 === 0) continue;
        if (parity === 2 && w % 2 === 1) continue;
        map[w] = true;
      }
    });
    return Object.keys(map).map(Number).sort(function (a, b) { return a - b; });
  }

  // 节次以 jcs 为准（jcor 可能比实际节次长）
  function parseSections(item) {
    const raw = String(item.jcs || item.jc || item.jcor || '');
    const nums = raw.match(/\d+/g);
    if (!nums || !nums.length) return null;
    const start = parseInt(nums[0], 10);
    const end = parseInt(nums[nums.length - 1], 10);
    if (isNaN(start) || isNaN(end) || start < 1 || end < start || end > 20) return null;
    return { startSection: start, endSection: end };
  }

  function normalizeCourses(raw) {
    let bad = 0;
    const valid = [];
    (Array.isArray(raw) ? raw : []).forEach(function (it) {
      if (!it || typeof it !== 'object') { bad++; return; }
      const name = String(it.kcmc || '').trim();
      const teacher = String(it.xm || '').trim();
      let position = String(it.cdmc || '').trim();
      if (position === '未排地点') position = '';
      const day = parseInt(it.xqj, 10);
      const weeks = parseWeeks(it.zcd);
      const sec = parseSections(it);
      if (!name || !(day >= 1 && day <= 7) || !sec || !weeks.length) { bad++; return; }
      valid.push({
        name: name, teacher: teacher, position: position,
        day: day, startSection: sec.startSection, endSection: sec.endSection, weeks: weeks
      });
    });

    // 阶段一：同课同周次且节次相邻，合并成一整段
    const g1 = new Map();
    valid.forEach(function (c) {
      const k = [c.name, c.teacher, c.position, c.day, c.weeks.join(',')].join('||');
      if (!g1.has(k)) g1.set(k, []);
      g1.get(k).push(c);
    });
    const stage1 = [];
    g1.forEach(function (group) {
      group.sort(function (a, b) { return a.startSection - b.startSection; });
      let cur = null;
      group.forEach(function (c) {
        if (cur && c.startSection <= cur.endSection + 1) {
          cur.endSection = Math.max(cur.endSection, c.endSection);
        } else {
          if (cur) stage1.push(cur);
          cur = { name: c.name, teacher: c.teacher, position: c.position, day: c.day, startSection: c.startSection, endSection: c.endSection, weeks: c.weeks.slice() };
        }
      });
      if (cur) stage1.push(cur);
    });

    // 阶段二：同课同节次，周次取并集
    const g2 = new Map();
    stage1.forEach(function (c) {
      const k = [c.name, c.teacher, c.position, c.day, c.startSection, c.endSection].join('||');
      if (!g2.has(k)) {
        g2.set(k, { name: c.name, teacher: c.teacher, position: c.position, day: c.day, startSection: c.startSection, endSection: c.endSection, weeks: [] });
      }
      const t = g2.get(k);
      c.weeks.forEach(function (w) { if (t.weeks.indexOf(w) < 0) t.weeks.push(w); });
    });
    const courses = Array.from(g2.values());
    courses.forEach(function (c) { c.weeks.sort(function (a, b) { return a - b; }); });
    return { courses: courses, bad: bad };
  }

  async function runImportFlow() {
    const ac = await fetchAcademicOptions();
    const yi = await select('选择学年', ac.year.list.map(function (o) { return o.text; }), ac.year.def);
    if (yi === null) { toast('已取消，未导入'); return; }
    const ti = await select('选择学期', ac.term.list.map(function (o) { return o.text; }), ac.term.def);
    if (ti === null) { toast('已取消，未导入'); return; }
    const year = ac.year.list[yi];
    const term = ac.term.list[ti];
    if (!year || !term) throw new Error('学年/学期选择无效');
    const semesterLabel = year.text + ' 第' + term.text + '学期';

    toast('正在读取课表…');
    const data = await fetchCourses(year.value, term.value);
    const slots = await fetchTimeSlots(year.value, term.value, data.xqhId).catch(function () { return []; });

    const normalized = normalizeCourses(data.list);
    const courses = normalized.courses;
    if (!courses.length) throw new Error('该学期未解析到课程（' + semesterLabel + '）');

    let tip = '学期：' + semesterLabel + '\n课程：' + courses.length + ' 门';
    tip += '\n跳过：' + normalized.bad + ' 条信息不全';
    tip += '\n作息：' + (slots.length ? slots.length + ' 节' : '未获取，使用默认时间');
    const ok = await alert('确认导入', tip + '\n\n导入会覆盖当前课表。', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(courses);
    if (slots.length) await saveSlots(slots);

    toast('已导入 ' + courses.length + ' 门课程' +
      (normalized.bad ? '，跳过 ' + normalized.bad + ' 条异常' : '') +
      (slots.length ? '，作息 ' + slots.length + ' 节' : ''));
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
