(async () => {
  const bridge = shiguangBridgePromise;
  const toast = (msg) => { try { if (window.shiguangBridge && typeof window.shiguangBridge.showToast === 'function') window.shiguangBridge.showToast(msg); } catch (_) {} };
  const getJson = async (path, options = {}) => {
    const response = await fetch(path, { credentials: 'same-origin', ...options });
    if (!response.ok) throw new Error(`请求失败 ${response.status}: ${path}`);
    return response.json();
  };
  const [schedule, timing] = await Promise.all([
    getJson('/student/courseSelect/thisSemesterCurriculum/callback'),
    getJson('/ajax/student/getSectionAndTime', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: 'planNumber=&ff=f&xqh=03'
    })
  ]);
  if (!Array.isArray(schedule.xkxx) || !timing.data || !Array.isArray(timing.data.sectionTime)) throw new Error('课表或节次接口数据格式异常');
  const records = schedule.xkxx.flatMap(group => Object.values(group || {}));
  const firstCourse = records.find(course => course.id && course.id.executiveEducationPlanNumber);
  const termCode = firstCourse ? String(firstCourse.id.executiveEducationPlanNumber) : '';
  const picked = await bridge.showSingleSelection('选择导入学期', JSON.stringify([(termCode || '当前学期') + ' 学期']), 0);
  if (picked === null || picked === undefined || Number(picked) === -1) { toast('已取消导入'); return; }

  const sectionRows = timing.data.sectionTime;
  const merged = new Map();
  for (const course of records) {
    for (const meeting of (Array.isArray(course.timeAndPlaceList) ? course.timeAndPlaceList : [])) {
      const startSection = Number(meeting.classSessions);
      const count = Number(meeting.continuingSession);
      const endSection = startSection + count - 1;
      if (!Number.isInteger(startSection) || !Number.isInteger(endSection) || startSection < 1 || endSection > sectionRows.length) continue;
      const bitmap = String(meeting.classWeek || '');
      const weeks = [];
      for (let i = 0; i < bitmap.length; i++) if (bitmap[i] === '1') weeks.push(i + 1);
      const day = Number(meeting.classDay);
      if (!weeks.length || !Number.isInteger(day) || day < 1 || day > 7) continue;
      const teacher = String(course.attendClassTeacher || '').trim();
      const position = [meeting.campusName, meeting.teachingBuildingName, meeting.classroomName].filter(Boolean).join(' ');
      const name = String(course.courseName || meeting.coureName || '').trim();
      if (!name) continue;
      const key = JSON.stringify([name, teacher, position, day, startSection, endSection]);
      if (!merged.has(key)) merged.set(key, { name, teacher, position, day, startSection, endSection, weeks: new Set() });
      weeks.forEach(week => merged.get(key).weeks.add(week));
    }
  }
  const courses = Array.from(merged.values()).map(item => ({
    name: item.name, teacher: item.teacher, position: item.position, day: item.day,
    weeks: Array.from(item.weeks).sort((a, b) => a - b), startSection: item.startSection, endSection: item.endSection
  }));
  if (!courses.length) throw new Error('没有解析到有效排课记录');
  const timeText = value => { const text = String(value); return text.slice(0, 2) + ':' + text.slice(2, 4); };
  const presetSlots = sectionRows.map(row => ({
    number: Number(row.id.session), startTime: timeText(row.startTime), endTime: timeText(row.endTime)
  }));
  const totalWeeks = Number(JSON.parse(timing.data.section).zs || 0);
  const saved = await bridge.saveImportedCourses(JSON.stringify(courses));
  if (saved === false || saved === null) throw new Error('课程保存失败');
  if (termCode && Number.isFinite(totalWeeks) && totalWeeks > 0) {
    const savedConfig = await bridge.saveCourseConfig(JSON.stringify({ semester: termCode, totalWeeks }));
    if (savedConfig === false || savedConfig === null) throw new Error('学期配置保存失败');
  }
  if (presetSlots.length) {
    const savedSlots = await bridge.savePresetTimeSlots(JSON.stringify(presetSlots));
    if (savedSlots === false || savedSlots === null) throw new Error('作息保存失败');
  }
  toast('已导入 ' + courses.length + ' 门课程（' + (termCode || '当前学期') + '）');
  window.shiguangBridge.notifyTaskCompletion();
})();