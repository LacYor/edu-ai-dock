(async function () {
  const g = (typeof shiguangBridgePromise !== 'undefined') ? shiguangBridgePromise : (typeof window !== 'undefined' ? window.shiguangBridgePromise : undefined);
  const bridge = (g && typeof g.then === 'function') ? await g : g;
  if (!bridge || typeof bridge.saveImportedCourses !== 'function') throw new Error('未找到拾光桥接对象');

  const raw = await fetch('/api/student/studentInfo/querySelf', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json;charset=UTF-8' }, body: '{}' });
  if (!raw.ok) throw new Error('学生信息查询失败：HTTP ' + raw.status);
  const selfResp = await raw.json();

  const self = (selfResp.data && selfResp.data.rows && selfResp.data.rows[0]) || {};
  const studentId = self.xh || self.xsid || '';
  if (!studentId) throw new Error('未读取到当前登录学号');

  const curRaw = await fetch('/api/baseInfo/semester/selectCurrentXnXq', { credentials: 'include' });
  if (!curRaw.ok) throw new Error('当前学期查询失败：HTTP ' + curRaw.status);
  const curResp = await curRaw.json();
  const currentSem = curResp.data && curResp.data.semester;
  const semester = currentSem;
  if (!semester) throw new Error('未读取到当前学期');

  const weeks = [];
  for (let i = 1; i <= 21; i++) weeks.push(i);
  const kbRaw = await fetch('/api/arrange/CourseScheduleAllQuery/studentCourseSchedule', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json;charset=UTF-8' },
    body: JSON.stringify({ studentId: studentId, querySource: 'single', oddOrDouble: 1, semester: semester, weeks: weeks })
  });
  if (!kbRaw.ok) throw new Error('课表查询失败：HTTP ' + kbRaw.status);
  const kbResp = await kbRaw.json();
  const blocks = (kbResp.data || []);

  function parseWeeks(s) {
    const out = [];
    if (!s) return out;
    String(s).split(';').forEach(function (p) {
      p = p.trim();
      if (!p) return;
      if (p.indexOf('-') >= 0) {
        const ab = p.split('-');
        const a = parseInt(ab[0], 10), b = parseInt(ab[1], 10);
        if (!isNaN(a) && !isNaN(b)) for (let i = a; i <= b; i++) out.push(i);
      } else {
        const n = parseInt(p, 10);
        if (!isNaN(n)) out.push(n);
      }
    });
    return out;
  }
  function toDay(dow) {
    const d = parseInt(dow, 10);
    return ((d - 2 + 7) % 7) + 1;
  }

  const map = new Map();
  blocks.forEach(function (block) {
    const t = block.time || {};
    const startTime = t.startTime || '';
    const endTime = t.endTime || '';
    (block.courseList || []).forEach(function (c) {
      const day = toDay(c.dayOfWeek);
      const name = c.courseName || '';
      const teacher = c.teacherName || '';
      const position = c.classroomName || '';
      const ws = parseWeeks(c.weeks);
      if (!name || !day || !startTime || !endTime || ws.length === 0) return;
      const key = [day, startTime, endTime, name, teacher, position].join('|');
      const exist = map.get(key);
      if (exist) {
        ws.forEach(function (w) { if (exist.weeks.indexOf(w) < 0) exist.weeks.push(w); });
      } else {
        map.set(key, { name: name, teacher: teacher, position: position, day: day, weeks: ws, isCustomTime: true, customStartTime: startTime, customEndTime: endTime });
      }
    });
  });

  const courses = Array.from(map.values()).map(function (c) {
    c.weeks.sort(function (a, b) { return a - b; });
    return c;
  });
  courses.sort(function (a, b) {
    return (a.day - b.day) || (a.customStartTime < b.customStartTime ? -1 : 1) || (a.name < b.name ? -1 : 1);
  });

  if (!courses.length) throw new Error('当前学期没有解析到课程');
  const saved = await bridge.saveImportedCourses(JSON.stringify(courses));
  if (saved === false || saved === null) throw new Error('课程保存失败');
  try { window.shiguangBridge.showToast('已导入 ' + courses.length + ' 门课程'); } catch (_) {}
  window.shiguangBridge.notifyTaskCompletion();
})();
