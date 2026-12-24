(async () => {
  // 长沙工业学院 · 超星教务（tls.ccsut.cn）拾光课表适配
  // 全流程走同源真实接口：课表入口 HTML 动态读取隐藏参数与学期选项，sdpkkbList 获取整学期课表，getZclistByXnxq 获取作息与周次。
  const toast = (msg) => { try { if (window.shiguangBridge && typeof window.shiguangBridge.showToast === 'function') window.shiguangBridge.showToast(msg); } catch (_) {} };
  const bridge = window.shiguangBridgePromise;
  if (!bridge) throw new Error('未检测到拾光 Bridge，请在拾光课表 App 内运行');

  const clean = (s) => String(s == null ? '' : s)
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const fetchText = async (url) => {
    const r = await fetch(url, { credentials: 'include', headers: { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' } });
    if (!r.ok) throw new Error('请求失败 HTTP ' + r.status + '：' + url);
    return await r.text();
  };
  const fetchJson = async (url) => {
    const r = await fetch(url, {
      credentials: 'include',
      headers: { Accept: 'application/json, text/plain, */*', 'X-Requested-With': 'XMLHttpRequest' }
    });
    if (!r.ok) throw new Error('请求失败 HTTP ' + r.status + '：' + url);
    const j = await r.json();
    if (j && j.ret !== undefined && Number(j.ret) !== 0) {
      throw new Error('接口返回错误（' + (j.msg || '未知') + '）：' + url);
    }
    return j;
  };

  // 1. 课表入口响应：动态读取账号隐藏参数（xhid）与系统学期选项
  const entryHtml = await fetchText('/admin/xsd/pkgl/xskb/queryKbForXsd');
  const entryDoc = new DOMParser().parseFromString(entryHtml, 'text/html');
  const xhidEl = entryDoc.querySelector('#xhid');
  const xqdmEl = entryDoc.querySelector('#xqdm');
  const xhid = xhidEl ? String(xhidEl.value || '').trim() : '';
  let xqdm = xqdmEl ? String(xqdmEl.value || '').trim() : '';
  const semSelect = entryDoc.querySelector('#xnxq1') || entryDoc.querySelector('select[name="xnxq"]');
  const optEls = semSelect ? Array.from(semSelect.querySelectorAll('option')).filter(o => String(o.value || '').trim()) : [];
  if (!xhid || !xqdm || !optEls.length) {
    throw new Error('课表入口未返回完整的账号参数或学期选项，请确认已登录超星教务后重试');
  }
  const semLabels = optEls.map(o => String(o.textContent || o.value).trim());
  const semValues = optEls.map(o => String(o.value).trim());
  let semDefault = optEls.findIndex(o => o.selected);
  if (semDefault < 0) semDefault = Math.max(semValues.indexOf(String((entryDoc.querySelector('#xnxq1') || {}).value || '').trim()), 0);

  // 2. 选择学年学期（试跑取默认项，正式使用可交互）
  const picked = await bridge.showSingleSelection('选择学年学期', JSON.stringify(semLabels), semDefault);
  if (picked === null || picked === undefined || Number(picked) === -1) { toast('已取消导入'); return; }
  const selIdx = typeof picked === 'number' ? picked : semValues.indexOf(String(picked));
  if (!(Number.isInteger(selIdx) && selIdx >= 0 && selIdx < semValues.length)) throw new Error('学年学期选择无效');
  const xnxq = semValues[selIdx];

  // 3. 校区：以入口响应中的默认校区为基准，多校区时允许选择
  let campusMc = '';
  let campusList = [];
  try {
    const xqJson = await fetchJson('/admin/api/jcsj/xqsj/getXqList');
    campusList = (Array.isArray(xqJson.data) ? xqJson.data : [])
      .map(x => ({ id: String(x.id || '').trim(), mc: String(x.xqmc || '').trim() }))
      .filter(x => x.id);
  } catch (e) {
    campusList = [];
  }
  if (campusList.length > 1) {
    const ci = await bridge.showSingleSelection('选择上课校区', JSON.stringify(campusList.map(x => x.mc || x.id)), Math.max(campusList.findIndex(x => x.id === xqdm), 0));
    if (ci === null || ci === undefined || Number(ci) === -1) { toast('已取消导入'); return; }
    const idx = typeof ci === 'number' ? ci : (Number.isInteger(Number(ci)) ? Number(ci) : -1);
    const chosen = campusList[idx];
    if (!chosen) throw new Error('校区选择无效');
    xqdm = chosen.id;
    campusMc = chosen.mc;
  } else if (campusList.length === 1) {
    xqdm = campusList[0].id;
    campusMc = campusList[0].mc;
  }

  // 4. 作息节次与周次（开学日期）
  const zcJson = await fetchJson('/admin/api/getZclistByXnxq?' + new URLSearchParams({ xnxq, role: '', userId: '', xqid: xqdm }).toString());
  const zcData = zcJson.data || {};
  const jcList = Array.isArray(zcData.jcsjszList) ? zcData.jcsjszList : [];
  const zclist = Array.isArray(zcData.zclist) ? zcData.zclist : [];
  const fmtTime = (t) => {
    const m = String(t || '').trim().match(/^(\d{1,2}):(\d{1,2})/);
    return m ? (m[1].padStart(2, '0') + ':' + m[2].padStart(2, '0')) : null;
  };
  const timeSlots = jcList
    .map(x => ({ number: Number(x.jc), startTime: fmtTime(x.kssj), endTime: fmtTime(x.jssj) }))
    .filter(x => Number.isInteger(x.number) && x.number > 0 && x.startTime && x.endTime)
    .sort((a, b) => a.number - b.number);
  const firstWeek = zclist.find(z => Number(z.zc) === 1);
  const startDate = firstWeek && firstWeek.minrq ? String(firstWeek.minrq).split(' ')[0] : null;

  // 5. 整学期课表：xskbxslx=0 返回完整学期数据，不按周次过滤、不分页
  const kbJson = await fetchJson('/admin/xsd/pkgl/xskb/sdpkkbList?' + new URLSearchParams({
    xnxq, xhid, xqdm, zdzc: '', zxzc: '', xskbxslx: '0'
  }).toString());
  const rows = Array.isArray(kbJson.data) ? kbJson.data : [];
  if (!rows.length) throw new Error('接口未返回该学期的课程数据：' + xnxq);

  const parseWeeks = (row) => {
    let ws = [];
    if (row.zcstr) {
      ws = String(row.zcstr).split(',').map(s => Number(String(s).trim())).filter(n => Number.isInteger(n) && n > 0);
    }
    if (!ws.length && row.zc) {
      String(row.zc).split(',').forEach(part => {
        const p = part.trim();
        if (!p) return;
        const m = p.match(/^(\d+)\s*-\s*(\d+)$/);
        if (m) {
          const a = Number(m[1]), b = Number(m[2]);
          for (let k = Math.min(a, b); k <= Math.max(a, b); k++) ws.push(k);
        } else {
          const n = Number(p);
          if (Number.isInteger(n) && n > 0) ws.push(n);
        }
      });
    }
    return Array.from(new Set(ws)).sort((a, b) => a - b);
  };

  // 6. 按 课名+教师+教室+星期+节次 汇聚周次，再合并连续节次
  const cellMap = new Map();
  rows.forEach(row => {
    const name = clean(row.kcmc);
    const teacher = clean(row.tmc);
    const position = clean(row.croommc);
    const day = Number(row.xingqi);
    const section = Number(row.djc);
    const weeks = parseWeeks(row);
    if (!name || !(day >= 1 && day <= 7) || !Number.isInteger(section) || section < 1 || !weeks.length) return;
    const key = [name, teacher, position, day, section].join('\u0001');
    let cell = cellMap.get(key);
    if (!cell) {
      cell = { name, teacher, position, day, section, weekSet: new Set() };
      cellMap.set(key, cell);
    }
    weeks.forEach(w => cell.weekSet.add(w));
  });

  const cells = Array.from(cellMap.values()).map(c => {
    const sorted = Array.from(c.weekSet).sort((a, b) => a - b);
    return { ...c, weeks: sorted, wkey: sorted.join(',') };
  }).sort((a, b) =>
    a.day - b.day ||
    a.name.localeCompare(b.name, 'zh') ||
    a.teacher.localeCompare(b.teacher, 'zh') ||
    a.position.localeCompare(b.position, 'zh') ||
    a.section - b.section
  );

  const courses = [];
  let i = 0;
  while (i < cells.length) {
    const cur = cells[i];
    let endSection = cur.section;
    let j = i + 1;
    while (j < cells.length) {
      const nx = cells[j];
      if (
        nx.day === cur.day &&
        nx.name === cur.name &&
        nx.teacher === cur.teacher &&
        nx.position === cur.position &&
        nx.wkey === cur.wkey &&
        nx.section === endSection + 1
      ) {
        endSection = nx.section;
        j++;
      } else {
        break;
      }
    }
    courses.push({
      name: cur.name,
      teacher: cur.teacher,
      position: cur.position,
      day: cur.day,
      startSection: cur.section,
      endSection: endSection,
      weeks: cur.weeks.slice()
    });
    i = j;
  }
  if (!courses.length) throw new Error('未能解析出有效课程记录');

  // 7. 保存：课程、课表配置（开学日期）、节次作息
  const saved = await bridge.saveImportedCourses(JSON.stringify(courses));
  if (saved === false || saved === 'false' || saved === null) throw new Error('课程保存失败');

  if (startDate) {
    const savedConfig = await bridge.saveCourseConfig(JSON.stringify({ semesterStartDate: startDate }));
    if (savedConfig === false || savedConfig === 'false' || savedConfig === null) throw new Error('学期配置保存失败');
  }
  if (timeSlots.length) {
    if (typeof bridge.savePresetTimeSlots !== 'function') throw new Error('拾光桥不支持作息保存');
    const savedSlots = await bridge.savePresetTimeSlots(JSON.stringify(timeSlots));
    if (savedSlots === false || savedSlots === 'false' || savedSlots === null) throw new Error('作息保存失败');
  }

  toast('已导入 ' + courses.length + ' 门课程');
  if (window.shiguangBridge && typeof window.shiguangBridge.notifyTaskCompletion === 'function') {
    window.shiguangBridge.notifyTaskCompletion();
  }
})()
