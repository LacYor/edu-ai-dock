(async () => {
  const m = location.pathname.match(/^(.*\/jwglxt\/)/);
  const root = m ? m[1] : '/jwglxt/';

  async function postJSON(path, body) {
    const res = await fetch(root + path, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: body
    });
    if (!res.ok) throw new Error('请求失败 ' + path + ' HTTP ' + res.status);
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new Error('接口返回非 JSON：' + text.slice(0, 100));
    }
  }

  function readOptions(sel) {
    const el = document.querySelector(sel);
    if (!el || !el.options) return null;
    const list = Array.from(el.options).map(function (o) {
      return { value: String(o.value).trim(), text: (o.textContent || '').trim(), selected: !!o.selected };
    }).filter(function (o) {
      return o.value !== '' && o.text !== '' && !/请选择/.test(o.text);
    });
    return list.length ? list : null;
  }

  // ---------- 1. 学年学期选项：优先读取页面真实下拉框 ----------
  let years = readOptions('#xnm');
  let terms = readOptions('#xqm');
  if (!years || !terms) throw new Error('未找到学年学期选项，请先打开个人课表查询页');

  const semesters = [];
  let defaultIdx = 0;
  years.forEach(function (y) {
    terms.forEach(function (t) {
      const item = {
        xnm: y.value,
        xqm: t.value,
        label: y.text + '学年第' + t.text + '学期'
      };
      if (y.selected && t.selected) defaultIdx = semesters.length;
      semesters.push(item);
    });
  });

  if (!semesters.length) throw new Error('未读取到学年学期选项');
  const picked = await shiguangBridgePromise.showSingleSelection(
    '选择要导入的学期',
    JSON.stringify(semesters.map(function (s) { return s.label; })),
    defaultIdx
  );
  if (picked === null || picked === undefined || Number(picked) === -1) {
    try { window.shiguangBridge.showToast('已取消导入'); } catch (_) {}
    return;
  }
  let pickIdx = -1;
  if (typeof picked === 'number' && Number.isInteger(picked) && picked >= 0 && picked < semesters.length) {
    pickIdx = picked;
  } else if (typeof picked === 'string') {
    const s = picked.trim();
    if (/^\d+$/.test(s) && Number(s) < semesters.length) pickIdx = Number(s);
    else {
      const j = semesters.findIndex(function (x) { return x.label === s; });
      if (j >= 0) pickIdx = j;
    }
  }
  if (pickIdx < 0) throw new Error('学期选择无效');
  const sem = semesters[pickIdx];

  // ---------- 2. 整学期个人课表（正式接口） ----------
  const kb = await postJSON(
    'kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151',
    'xnm=' + encodeURIComponent(sem.xnm) + '&xqm=' + encodeURIComponent(sem.xqm) + '&kzlx=ck&xsdm=&kclbdm=&kclxdm='
  );
  const kbList = Array.isArray(kb && kb.kbList) ? kb.kbList : [];

  function parseWeeks(zcd) {
    const set = {};
    if (!zcd) return [];
    const s = String(zcd).replace(/\s/g, '');
    s.split(/[,，;；、]/).forEach(function (token) {
      if (!token) return;
      const onlyOdd = /单/.test(token);
      const onlyEven = /双/.test(token);
      const nums = [];
      const range = token.match(/(\d+)\s*(?:-|~|－|—|至)\s*(\d+)/);
      if (range) {
        let a = Number(range[1]);
        let b = Number(range[2]);
        if (a > b) { const t = a; a = b; b = t; }
        for (let i = a; i <= b; i++) nums.push(i);
      } else {
        const one = token.match(/(\d+)/);
        if (one) nums.push(Number(one[1]));
      }
      nums.forEach(function (n) {
        if (n < 1 || n > 30) return;
        if (onlyOdd && n % 2 === 0) return;
        if (onlyEven && n % 2 === 1) return;
        set[n] = true;
      });
    });
    return Object.keys(set).map(Number).sort(function (a, b) { return a - b; });
  }

  function parseSections(row) {
    const raw = String(row.jcs || row.jc || '').replace(/[^\d\-~]/g, '');
    const cut = raw.split(/[-~]/).filter(function (x) { return x !== ''; });
    if (!cut.length) return null;
    const start = Number(cut[0]);
    const end = Number(cut.length > 1 ? cut[1] : cut[0]);
    if (!start || !end) return null;
    return { start: Math.min(start, end), end: Math.max(start, end) };
  }

  const dayMap = { '星期一': 1, '星期二': 2, '星期三': 3, '星期四': 4, '星期五': 5, '星期六': 6, '星期日': 7, '星期天': 7 };
  const merged = {};
  let skipped = 0;

  kbList.forEach(function (row) {
    const name = String(row.kcmc || '').trim();
    const day = Number(row.xqj) || dayMap[String(row.xqjmc || '').trim()] || 0;
    const sec = parseSections(row);
    const weeks = parseWeeks(row.zcd);
    if (!name || !day || !sec || !weeks.length) { skipped++; return; }
    const teacher = String(row.xm || '').trim();
    const position = String(row.cdmc || '').trim();
    const key = [name, teacher, day, sec.start, sec.end, position].join('|');
    if (!merged[key]) {
      merged[key] = {
        name: name,
        teacher: teacher,
        position: position,
        day: day,
        weeks: weeks.slice(),
        startSection: sec.start,
        endSection: sec.end
      };
    } else {
      const w = merged[key].weeks;
      weeks.forEach(function (x) { if (w.indexOf(x) === -1) w.push(x); });
      merged[key].weeks = w.sort(function (a, b) { return a - b; });
    }
  });

  const courses = Object.keys(merged).map(function (k) { return merged[k]; }).sort(function (a, b) {
    return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name);
  });

  // ---------- 3. 校区节次作息时间 ----------
  let xqhId = '';
  for (let i = 0; i < kbList.length && !xqhId; i++) {
    if (kbList[i] && kbList[i].xqh_id) xqhId = String(kbList[i].xqh_id);
  }
  if (!xqhId) {
    const campus = document.querySelector('#xqh_id');
    xqhId = campus && campus.value ? String(campus.value) : '';
  }
  if (!xqhId) throw new Error('未能确定校区编号，请确认已打开个人课表查询页');

  let timeSlots = [];
  try {
    const jc = await postJSON(
      'kbcx/xskbcx_cxRjc.html?gnmkdm=N2151',
      'xnm=' + encodeURIComponent(sem.xnm) + '&xqm=' + encodeURIComponent(sem.xqm) + '&xqh_id=' + encodeURIComponent(xqhId)
    );
    if (Array.isArray(jc)) {
      timeSlots = jc.map(function (r) {
        return {
          section: Number(r.jcmc),
          startTime: String(r.qssj || '').trim(),
          endTime: String(r.jssj || '').trim()
        };
      }).filter(function (s) {
        return s.section > 0 && /^\d{1,2}:\d{2}$/.test(s.startTime) && /^\d{1,2}:\d{2}$/.test(s.endTime);
      }).sort(function (a, b) { return a.section - b.section; });
    }
  } catch (e) {
    timeSlots = [];
  }

  // ---------- 4. 保存 ----------
  if (!courses.length) throw new Error('未解析到有效课程安排');
  const saved = await shiguangBridgePromise.saveImportedCourses(JSON.stringify(courses));
  if (saved === false || saved === null) throw new Error('课程保存失败');

  const savedConfig = await shiguangBridgePromise.saveCourseConfig(JSON.stringify({
    semesterName: sem.label,
    academicYear: sem.xnm + '-' + (Number(sem.xnm) + 1),
    term: String(sem.xqm)
  }));
  if (savedConfig === false || savedConfig === null) throw new Error('学期配置保存失败');

  if (timeSlots.length) {
    const savedSlots = await shiguangBridgePromise.savePresetTimeSlots(JSON.stringify(timeSlots));
    if (savedSlots === false || savedSlots === null) throw new Error('作息保存失败');
  }

  try { window.shiguangBridge.showToast('已导入 ' + courses.length + ' 门课程（' + sem.label + '）'); } catch (_) {}
  shiguangBridge.notifyTaskCompletion();
})()
