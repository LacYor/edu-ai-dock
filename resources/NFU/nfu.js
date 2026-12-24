// 广州南方学院（正方教务 V9）个人课表查询 → 拾光课表
// 数据源：/jwglxt/kbcx/xskbcx_cxXsgrkb.html（整学期课表，含调课记录）
//         /jwglxt/kbcx/xskbcx_cxRjc.html（节次作息）
(async () => {
  const bp = window.shiguangBridgePromise;
  const bd = window.shiguangBridge;
  if (!bp || typeof bp.saveImportedCourses !== 'function') throw new Error('拾光桥未就绪，请重试');
  const toast = (msg) => { try { if (bd && typeof bd.showToast === 'function') bd.showToast(msg); } catch (_) {} };

  const readOptions = (selector) => {
    const el = document.querySelector(selector);
    if (!el || !el.options) return [];
    const out = [];
    for (let i = 0; i < el.options.length; i++) {
      const value = String(el.options[i].value || '').trim();
      if (!value) continue;
      out.push({ value, label: String(el.options[i].text || '').trim(), selected: i === el.selectedIndex });
    }
    return out;
  };

  // 页面功能模块号：优先读地址栏 / 隐藏域，其次从页面内容推断
  const gnmkdm = (() => {
    try {
      const q = new URLSearchParams(location.search).get('gnmkdm');
      if (q) return q;
    } catch (_) {}
    const inp = document.querySelector('input[name="gnmkdmKey"]');
    if (inp && inp.value) return String(inp.value).trim();
    const html = document.documentElement ? document.documentElement.innerHTML : '';
    const m = html.match(/gnmkdm=([A-Za-z0-9]+)/);
    if (m) return m[1];
    return 'N2151';
  })();

  const post = async (path, params) => {
    const res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: new URLSearchParams(params).toString()
    });
    if (!res.ok) throw new Error('教务请求失败（HTTP ' + res.status + '）');
    const text = await res.text();
    try { return JSON.parse(text); } catch (_) { throw new Error('教务返回非 JSON，请确认登录状态'); }
  };

  const padTime = (value) => {
    const m = String(value || '').trim().match(/^(\d{1,2}):(\d{2})/);
    return m ? m[1].padStart(2, '0') + ':' + m[2] : '';
  };

  // 正方 zcd："1-17周"、"1-2周,4-17周"、"1周,4周,7-17周"、"第3周"、"8-10周(双),14周"
  const parseWeeks = (raw) => {
    const text = String(raw || '')
      .replace(/[，、；;]/g, ',')
      .replace(/（/g, '(').replace(/）/g, ')')
      .replace(/\s/g, '');
    const weeks = new Set();
    for (let token of text.split(',')) {
      if (!token) continue;
      let parity = 0;
      if (token.includes('单')) parity = 1;
      else if (token.includes('双')) parity = 2;
      token = token.replace(/单|双|周|第|节|\(|\)/g, '');
      const m = token.match(/^(\d+)(?:-(\d+))?/);
      if (!m) continue;
      let first = parseInt(m[1], 10);
      let last = m[2] ? parseInt(m[2], 10) : first;
      if (last < first) { const t = first; first = last; last = t; }
      if (first < 1 || last > 60) continue;
      for (let w = first; w <= last; w++) {
        if (parity === 1 && w % 2 === 0) continue;
        if (parity === 2 && w % 2 === 1) continue;
        weeks.add(w);
      }
    }
    return Array.from(weeks).sort((a, b) => a - b);
  };

  const parseSection = (value) => {
    const m = String(value || '').replace(/\s/g, '').match(/(\d+)(?:-(\d+))?/);
    if (!m) return null;
    const start = parseInt(m[1], 10);
    const end = m[2] ? parseInt(m[2], 10) : start;
    if (!start || !end) return null;
    return { start: Math.min(start, end), end: Math.max(start, end) };
  };

  try {
    const years = readOptions('#xnm');
    const terms = readOptions('#xqm');
    if (!years.length || !terms.length) throw new Error('请先打开教务「个人课表查询」页面（需出现学年/学期下拉）');

    const combos = [];
    for (const y of years) {
      for (const t of terms) {
        combos.push({
          xnm: y.value,
          xqm: t.value,
          label: y.label + ' 学年第' + t.label + '学期',
          selected: !!(y.selected && t.selected)
        });
      }
    }
    let defaultIndex = combos.findIndex((c) => c.selected);
    if (defaultIndex < 0) defaultIndex = 0;

    const labels = combos.map((c) => c.label);
    const picked = await bp.showSingleSelection('选择要导入的学期', JSON.stringify(labels), defaultIndex);
    if (picked === null || picked === undefined || picked === -1) { toast('已取消导入'); return; }
    let index = -1;
    if (typeof picked === 'number' && Number.isInteger(picked)) index = picked;
    else {
      const pickedText = String(picked);
      const byLabel = combos.findIndex((c) => c.label === pickedText);
      if (byLabel >= 0) index = byLabel;
      else if (/^\d+$/.test(pickedText.trim())) index = parseInt(pickedText, 10);
    }
    if (index < 0 || index >= combos.length) throw new Error('学年学期选择无效');
    const term = combos[index];

    const kbData = await post('/jwglxt/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=' + encodeURIComponent(gnmkdm), {
      xnm: term.xnm, xqm: term.xqm, kzlx: 'ck', xsdm: '', kclbdm: '', kclxdm: ''
    });
    const rows = kbData && Array.isArray(kbData.kbList) ? kbData.kbList : [];
    if (!rows.length) throw new Error(term.label + ' 没有返回课表数据（该学期可能无排课）');

    // 校区：取排课记录里出现最多的 xqh_id
    const campusCount = new Map();
    for (const r of rows) { if (r.xqh_id) campusCount.set(r.xqh_id, (campusCount.get(r.xqh_id) || 0) + 1); }
    const campus = Array.from(campusCount.entries()).sort((a, b) => b[1] - a[1])[0]?.[0]
      || (kbData && kbData.xsxx && kbData.xsxx.xqh_id) || '';

    const slotRows = await post('/jwglxt/kbcx/xskbcx_cxRjc.html?gnmkdm=' + encodeURIComponent(gnmkdm), {
      xnm: term.xnm, xqm: term.xqm, xqh_id: campus
    });
    const slotMap = new Map();
    for (const s of Array.isArray(slotRows) ? slotRows : []) {
      const number = parseInt(s && s.jcmc, 10);
      const startTime = padTime(s && s.qssj);
      const endTime = padTime(s && s.jssj);
      if (!number || number < 1 || slotMap.has(number) || !startTime || !endTime || startTime >= endTime) continue;
      slotMap.set(number, { number, startTime, endTime });
    }
    const slots = Array.from(slotMap.values()).sort((a, b) => a.number - b.number);
    const maxSection = slots.length ? slots[slots.length - 1].number : 0;

    const merged = new Map();
    let skipped = 0;
    for (const r of rows) {
      const name = String(r.kcmc || '').trim();
      const day = parseInt(r.xqj, 10);
      const section = parseSection(r.jcs || r.jc || r.jcor);
      const weeks = parseWeeks(r.zcd);
      if (!name || !day || day < 1 || day > 7 || !section || !weeks.length) { skipped++; continue; }
      if (maxSection && (section.start < 1 || section.end > maxSection)) { skipped++; continue; }
      const teacher = String(r.xm || '').trim();
      const position = String(r.cdmc || r.lh || '').trim();
      const key = [name, day, section.start, section.end, teacher, position].join('|');
      let c = merged.get(key);
      if (!c) {
        c = { name, teacher, position, day, startSection: section.start, endSection: section.end, weeks: new Set() };
        merged.set(key, c);
      }
      for (const w of weeks) c.weeks.add(w);
    }

    const courses = Array.from(merged.values(), (c) => ({
      name: c.name,
      teacher: c.teacher,
      position: c.position,
      day: c.day,
      startSection: c.startSection,
      endSection: c.endSection,
      weeks: Array.from(c.weeks).sort((a, b) => a - b)
    })).sort((a, b) => a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name, 'zh'));
    if (!courses.length) throw new Error('所选学期没有解析到带节次的课程');

    const saved = await bp.saveImportedCourses(JSON.stringify(courses));
    if (saved === false || saved === null) throw new Error('课程保存失败');
    if (slots.length) {
      if (typeof bp.savePresetTimeSlots !== 'function') throw new Error('拾光桥不支持作息保存');
      const savedSlots = await bp.savePresetTimeSlots(JSON.stringify(slots));
      if (savedSlots === false || savedSlots === null) throw new Error('节次作息保存失败');
    }

    toast('已导入 ' + courses.length + ' 门课程（' + term.label + '，跳过 ' + skipped + ' 条异常记录）');
    if (bd && typeof bd.notifyTaskCompletion === 'function') bd.notifyTaskCompletion();
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    toast('导入失败：' + message);
    throw error;
  }
})()