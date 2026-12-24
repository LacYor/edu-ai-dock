(async () => {
  const base = location.origin;
  const toast = (msg) => { try { if (window.shiguangBridge && typeof window.shiguangBridge.showToast === 'function') window.shiguangBridge.showToast(msg); } catch (_) {} };
  const post = async (path, body = '') => {
    const r = await fetch(base + path, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body });
    if (!r.ok) throw new Error(`接口请求失败 ${path}: HTTP ${r.status}`);
    const j = await r.json();
    if (j.code && j.code !== '0') throw new Error(`接口返回错误 ${path}: ${j.message || j.msg || j.code}`);
    return j;
  };
  const getRows = (j, key) => j?.datas?.[key]?.rows || [];
  const termRows = getRows(await post('/jwapp/sys/wdkb/modules/jshkcb/dqxnxq.do'), 'dqxnxq');
  if (!termRows.length) throw new Error('教务接口没有返回可选学期');
  const termLabels = termRows.map(x => x.MC || `${x.XNDM} 第${x.XQDM}学期`);
  const selected = await shiguangBridgePromise.showSingleSelection('选择要导入的学期', JSON.stringify(termLabels), 0);
  if (selected === null || selected === undefined || Number(selected) === -1) { toast('已取消导入'); return; }
  const label = typeof selected === 'string' ? selected : (typeof selected === 'number' ? termLabels[selected] : '');
  const termIndex = termLabels.indexOf(label);
  if (termIndex < 0) throw new Error('学期选择无效');
  const term = termRows[termIndex];
  const scheduleResult = await post('/jwapp/sys/wdkb/modules/xskcb/xskcb.do', 'XNXQDM=' + encodeURIComponent(term.DM));
  const scheduleRows = getRows(scheduleResult, 'xskcb');
  const expected = Number(scheduleResult?.datas?.xskcb?.totalSize || scheduleRows.length);
  if (!scheduleRows.length || scheduleRows.length < expected) throw new Error(`课表数据不完整：已取 ${scheduleRows.length} / ${expected}`);
  const calendar = getRows(await post('/jwapp/sys/wdkb/modules/jshkcb/cxjcs.do', `XN=${encodeURIComponent(term.XNDM)}&XQ=${encodeURIComponent(term.XQDM)}`), 'cxjcs')[0];
  const campusCode = [...new Set(scheduleRows.map(x => x.XXXQDM).filter(Boolean))][0] || '02';
  const campusNames = [...new Set(scheduleRows.map(x => x.XXXQDM_DISPLAY).filter(Boolean))];
  const times = getRows(await post('/jwapp/sys/wdkb/modules/jshkcb/cxxqjcxx.do', 'XXXQDM=' + encodeURIComponent(campusCode)), 'cxxqjcxx');
  if (!times.length) throw new Error('接口未返回该校区节次时间');
  const hhmm = v => { const m=String(v||'').trim().match(/^(\d{1,2}):(\d{2})$/); if(!m) throw new Error(`无法识别作息时间 ${v}`); return `${m[1].padStart(2,'0')}:${m[2]}`; };
  const weekList = mask => { const s = String(mask || ''), out = []; for (let i = 0; i < s.length; i++) if (s[i] === '1') out.push(i + 1); return out; };
  const byMeeting = new Map();
  for (const r of scheduleRows) {
    const section = Number(r.JSJC), day = Number(r.SKXQ), weeks = weekList(r.SKZC);
    if (!r.KCM || day < 1 || day > 7 || !section || !weeks.length) continue;
    const identity = [r.JXBID || r.KCH || r.KCM, r.KCM, r.SKJS || '', r.JASMC || '', day, weeks.join(',')].join('|');
    if (!byMeeting.has(identity)) byMeeting.set(identity, { name:r.KCM, teacher:r.SKJS||'', position:r.JASMC||'', day, weeks, sections:new Set() });
    byMeeting.get(identity).sections.add(section);
  }
  const rawCourses = [];
  for (const m of byMeeting.values()) {
    const secs = [...m.sections].sort((a,b)=>a-b);
    if (!secs.length) continue;
    let start=secs[0], end=secs[0];
    for (let i=1;i<=secs.length;i++) {
      if (secs[i]===end+1) { end=secs[i]; continue; }
      rawCourses.push({ name:m.name, teacher:m.teacher, position:m.position, day:m.day, weeks:m.weeks, startSection:start, endSection:end });
      if (i<secs.length) start=end=secs[i];
    }
  }
  const merged = new Map();
  for (const c of rawCourses) {
    const key=[c.name,c.teacher,c.position,c.day,c.startSection,c.endSection].join('|');
    if (!merged.has(key)) merged.set(key,{...c,weeks:new Set()});
    c.weeks.forEach(w=>merged.get(key).weeks.add(w));
  }
  const courses=[...merged.values()].map(c=>({...c,weeks:[...c.weeks].sort((a,b)=>a-b)}));
  if (!courses.length) throw new Error('已返回课表数据，但未解析出有效排课');
  const preset=times.slice().sort((a,b)=>Number(a.JC)-Number(b.JC)).map(x=>({number:Number(x.JC),startTime:hhmm(x.KSSJ),endTime:hhmm(x.JSSJ)}));
  const saved = await shiguangBridgePromise.saveImportedCourses(JSON.stringify(courses));
  if (saved === false || saved === null) throw new Error('课程保存失败');
  if (calendar?.XQKSRQ && calendar?.ZZC) {
    const savedConfig = await shiguangBridgePromise.saveCourseConfig(JSON.stringify({term:term.MC,startDate:calendar.XQKSRQ.slice(0,10),totalWeeks:Number(calendar.ZZC),teachingWeeks:Number(calendar.ZJXZC||0),campus:campusNames.join('、')}));
    if (savedConfig === false || savedConfig === null) throw new Error('学期配置保存失败');
  }
  const savedSlots = await shiguangBridgePromise.savePresetTimeSlots(JSON.stringify(preset));
  if (savedSlots === false || savedSlots === null) throw new Error('作息保存失败');
  toast('已导入 ' + courses.length + ' 条课程（' + term.MC + '）');
  shiguangBridge.notifyTaskCompletion();
})();