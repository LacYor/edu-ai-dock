(async () => {
  const base = '/jwapp/sys/homeapp/api/home/';
  async function readList(endpoint, params = {}) {
    const query = new URLSearchParams(params).toString();
    const response = await fetch(base + endpoint + (query ? '?' + query : ''), {
      credentials: 'same-origin'
    });
    if (!response.ok) throw new Error(`${endpoint} 查询失败（HTTP ${response.status}）`);
    const payload = await response.json();
    if (String(payload.code) !== '0' || !Array.isArray(payload.datas)) {
      throw new Error(`${endpoint} 未返回有效列表`);
    }
    return payload.datas;
  }

  const terms = (await readList('kb/xnxq.do')).filter(term => term.itemCode && term.itemName);
  if (!terms.length) throw new Error('教务未返回可选学期');
  const labels = terms.map(term => term.itemName);
  const defaultIndex = Math.max(0, terms.findIndex(term => term.selected === true));
  const choice = await shiguangBridgePromise.showSingleSelection('选择导入学期', JSON.stringify(labels), defaultIndex);
  if (choice === null || choice === undefined || Number(choice) === -1) {
    try { window.shiguangBridge.showToast('已取消导入'); } catch (_) {}
    return;
  }
  const index = labels.includes(choice) ? labels.indexOf(choice) : Number(choice);
  const term = terms[index];
  if (!term) throw new Error('拾光未返回有效的学期选项');

  const params = { termCode: term.itemCode };
  const [rows, calendar] = await Promise.all([
    readList('student/courses.do', params),
    readList('getTermWeeks.do', params)
  ]);
  const teachingWeeks = new Set(calendar.map(week => Number(week.serialNumber)));
  const startDate = String(calendar.find(week => Number(week.serialNumber) === 1)?.startDate || '').slice(0, 10);
  const totalWeeks = Math.max(0, ...teachingWeeks);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !teachingWeeks.has(1) || !Number.isInteger(totalWeeks)) {
    throw new Error(`${term.itemName}没有有效的教学周历`);
  }

  const slots = [
    ['08:40', '09:25'], ['09:30', '10:15'], ['10:25', '11:10'], ['11:15', '12:00'],
    ['13:40', '14:25'], ['14:30', '15:15'], ['15:25', '16:10'], ['16:15', '17:00'],
    ['17:10', '17:55'], ['18:00', '18:45']
  ].map(([startTime, endTime], index) => ({ number: index + 1, startTime, endTime }));
  const dayMap = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };
  const weekPart = String.raw`(\d+)(?:\s*[-–—至]\s*(\d+))?\s*周(?:\s*[(（]([单双])周?[)）])?`;
  const header = new RegExp(String.raw`((?:${weekPart})(?:\s*[,，、]\s*(?:${weekPart}))*)\s*(?:星期|周)([一二三四五六日天])\s*第\s*(\d+)\s*节(?:\s*[-–—至]\s*第?\s*(\d+)\s*节)?`, 'g');
  const weekPattern = new RegExp(weekPart, 'g');
  const merged = new Map();

  for (const row of rows) {
    const text = String(row.classDateAndPlace || '').trim();
    if (!text) continue;
    const name = String(row.courseName || '').trim();
    const teacher = String(row.teacherName || row.teacher || '').trim();
    const headers = [...text.matchAll(header)];
    if (!name || !headers.length || headers[0].index !== 0) {
      throw new Error(`无法识别教务返回的排课格式（${name || '课程名缺失'}）`);
    }
    for (const [index, match] of headers.entries()) {
      const startSection = Number(match[9]);
      const endSection = Number(match[10] || match[9]);
      if (startSection < 1 || endSection < startSection || endSection > 12) {
        throw new Error(`${name}的节次超出已确认作息`);
      }
      const next = headers[index + 1];
      const location = text.slice(match.index + match[0].length, next?.index ?? text.length).trim();
      const position = next ? location.replace(/[,，、]$/, '').trim() : location;
      const day = dayMap[match[8]];
      const weeks = new Set();
      for (const [, first, last, parity] of match[1].matchAll(weekPattern)) {
        const start = Number(first);
        const end = Number(last || first);
        if (start < 1 || end < start || end > totalWeeks) throw new Error(`${name}的周次超出教学周历`);
        for (let week = start; week <= end; week++) {
          if (!parity || week % 2 === (parity === '单' ? 1 : 0)) {
            if (!teachingWeeks.has(week)) throw new Error(`${name}的第${week}周不在教学周历中`);
            weeks.add(week);
          }
        }
      }
      if (!weeks.size) throw new Error(`${name}没有可导入的上课周次`);
      let time = { startSection, endSection };
      if (endSection > slots.length) {
        if (endSection !== 12 || startSection > 11) {
          throw new Error(`${name}需要单独的第11节结束或第12节开始时间`);
        }
        time = {
          isCustomTime: true,
          customStartTime: startSection === 11 ? '20:50' : slots[startSection - 1].startTime,
          customEndTime: '22:30'
        };
      }
      const key = JSON.stringify([name, teacher, position, day, time]);
      const existing = merged.get(key);
      if (existing) {
        for (const week of weeks) existing.weeks.add(week);
      } else {
        merged.set(key, { name, teacher, position, day, ...time, weeks });
      }
    }
  }

  const courses = [...merged.values()].map(course => ({
    ...course,
    weeks: [...course.weeks].sort((left, right) => left - right)
  }));
  if (!courses.length) throw new Error(`${term.itemName}没有已排定时间的课程`);
  const saved = await shiguangBridgePromise.saveImportedCourses(JSON.stringify(courses));
  if (saved === false || saved === null) throw new Error('课程保存失败');
  const savedConfig = await shiguangBridgePromise.saveCourseConfig(JSON.stringify({
    termName: term.itemName,
    startDate,
    termStartDate: startDate,
    totalWeeks
  }));
  if (savedConfig === false || savedConfig === null) throw new Error('学期配置保存失败');
  const savedSlots = await shiguangBridgePromise.savePresetTimeSlots(JSON.stringify(slots));
  if (savedSlots === false || savedSlots === null) throw new Error('作息保存失败');
  try { window.shiguangBridge.showToast('已导入 ' + courses.length + ' 门课程'); } catch (_) {}
  shiguangBridge.notifyTaskCompletion();
})();