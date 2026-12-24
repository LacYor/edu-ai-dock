(async () => {
  const bp = window.shiguangBridgePromise || window.AndroidBridgePromise;
  const bridge = window.shiguangBridge || window.AndroidBridge;
  const toast = (message) => bridge?.showToast?.(message);
  const courseTablePath = '/student/for-std/course-table';
  const maxWeeks = 30;
  const trim = (value) => String(value ?? '').trim();
  const saved = (result) => result === true || result === 'true';

  async function fetchCourseTable(path, accept) {
    const response = await fetch(new URL(path, location.origin), {
      credentials: 'same-origin',
      headers: { Accept: accept }
    });
    if (!response.ok) throw new Error('无法读取课表，请确认已登录教务系统');
    return response;
  }

  function getSemesters(html) {
    // 正式课表页面把学期校历放在 JSON.parse 的字符串参数里。
    const serialized = html.match(/\bvar\s+semesters\s*=\s*JSON\.parse\(\s*'((?:\\[\s\S]|[^'\\])*)'\s*\)/)?.[1];
    if (!serialized) throw new Error('找不到学期信息，请先完成教务登录并重试');

    const date = /^\d{4}-\d{2}-\d{2}$/;
    return JSON.parse(serialized.replace(/\\(["'])/g, '$1'))
      .filter((term) => /^\d+$/.test(term.id) && date.test(term.startDate) &&
        date.test(term.endDate) && term.endDate >= term.startDate)
      .sort((left, right) => right.startDate.localeCompare(left.startDate));
  }

  async function selectSemester(semesters) {
    if (!semesters.length) throw new Error('教务系统没有可导入的学期');
    if (semesters.length === 1) return semesters[0];

    const today = new Date();
    const localDate = dateKey(today.getFullYear(), today.getMonth() + 1, today.getDate());
    const latestStarted = semesters.findIndex((term) => term.startDate <= localDate);
    const defaultIndex = latestStarted >= 0 ? latestStarted : semesters.length - 1;
    const labels = semesters.map((term) => term.nameZh || term.name || term.startDate);
    const selected = await bp.showSingleSelection('选择要导入的学期', JSON.stringify(labels), defaultIndex);
    if (selected == null || selected === -1) return null;
    const index = typeof selected === 'number' ? selected
      : (typeof selected === 'string' && selected.trim() !== '' ? Number(selected) : NaN);
    if (!Number.isInteger(index) || !semesters[index]) throw new Error('学期选择无效');
    return semesters[index];
  }

  function dateKey(year, month, day) {
    return [year, month, day].map((part) => String(part).padStart(2, '0')).join('-');
  }

  function formatTime(value) {
    const match = trim(value).match(/^([01]?\d|2[0-3]):?([0-5]\d)(?::[0-5]\d)?$/);
    return match ? match[1].padStart(2, '0') + ':' + match[2] : '';
  }

  function readTimeSlots(layout) {
    return (layout?.courseUnitList || []).flatMap((unit) => {
      const number = Number(unit.indexNo);
      const startTime = formatTime(unit.startTime);
      const endTime = formatTime(unit.endTime);
      return Number.isInteger(number) && number > 0 && number <= 30 && startTime && endTime > startTime
        ? [{ number, startTime, endTime }] : [];
    }).sort((left, right) => left.number - right.number);
  }

  function readCourses(activities, slots, weekCount, maxSection) {
    const bySection = new Map(slots.map((slot) => [slot.number, slot]));
    const groups = new Map();
    for (const row of activities) {
      if (!row) continue;
      const name = trim(row.courseName) || trim(row.name);
      const day = Number(row.weekday);
      const startSection = Number(row.startUnit);
      const endSection = Number(row.endUnit);
      const hasSections = Number.isInteger(startSection) && Number.isInteger(endSection) &&
        startSection >= 1 && endSection >= startSection && endSection <= maxSection;
      const startTime = formatTime(row.startTime);
      const endTime = formatTime(row.endTime);
      const hasTimes = startTime && endTime > startTime;
      const weeks = (Array.isArray(row.weekIndexes) ? row.weekIndexes : [])
        .map(Number).filter((week) => Number.isInteger(week) && week >= 1 && week <= weekCount);
      if (!name || !Number.isInteger(day) || day < 1 || day > 7 || !weeks.length ||
          (!hasSections && !hasTimes)) continue;

      const teacher = Array.isArray(row.teachers)
        ? row.teachers.map(trim).filter(Boolean).join('、') : trim(row.teachers);
      const position = trim(row.room);
      const customTime = hasTimes && (startTime !== bySection.get(startSection)?.startTime ||
        endTime !== bySection.get(endSection)?.endTime);
      const key = JSON.stringify([
        name, teacher, position, day, row.courseCode, row.lessonCode,
        customTime ? startTime : '', customTime ? endTime : ''
      ]);
      if (!groups.has(key)) groups.set(key, new Map());
      const intervals = groups.get(key);
      const interval = hasSections ? startSection + ':' + endSection : '';
      if (!intervals.has(interval)) {
        const course = { name, teacher, position, day, weeks: new Set() };
        if (hasSections) Object.assign(course, { startSection, endSection });
        if (customTime) Object.assign(course, { isCustomTime: true, customStartTime: startTime, customEndTime: endTime });
        intervals.set(interval, course);
      }
      for (const week of weeks) intervals.get(interval).weeks.add(week);
    }

    const courses = [];
    for (const intervals of groups.values()) {
      const ordered = Array.from(intervals.values()).sort((left, right) => left.startSection - right.startSection);
      let previous = null;
      for (const course of ordered) {
        course.weeks = Array.from(course.weeks).sort((left, right) => left - right);
        if (previous && !course.isCustomTime && course.startSection === previous.endSection + 1 &&
            course.weeks.join(',') === previous.weeks.join(',')) {
          previous.endSection = course.endSection;
        } else {
          courses.push(course);
          previous = course;
        }
      }
    }
    return courses;
  }

  try {
    if (!bp?.saveImportedCourses || !bridge?.notifyTaskCompletion) {
      throw new Error('教务导入桥未就绪，请返回 App 的教务导入页面重试');
    }
    if (!location.pathname.startsWith('/student/')) {
      throw new Error('请先完成统一身份认证，进入教务首页后再点击导入');
    }
    const page = await fetchCourseTable(courseTablePath, 'text/html');
    const term = await selectSemester(getSemesters(await page.text()));
    if (!term) {
      toast('已取消导入');
      return;
    }

    const semesterId = encodeURIComponent(term.id);
    const path = courseTablePath + '/semester/' + semesterId + '/print-data?semesterId=' +
      semesterId + '&hasExperiment=true';
    const response = await fetchCourseTable(path, 'application/json');
    const table = (await response.json()).studentTableVms?.[0];
    if (!Array.isArray(table?.activities)) throw new Error('教务系统没有返回所选学期的课表');

    const duration = Date.parse(term.endDate + 'T00:00:00Z') - Date.parse(term.startDate + 'T00:00:00Z');
    const weeks = Math.floor(duration / 604800000) + 1;
    const validCalendar = Number.isInteger(weeks) && weeks >= 1 && weeks <= maxWeeks;
    const layout = table.timeTableLayout;
    const slots = readTimeSlots(layout);
    const maxSection = Number(layout?.maxIndexNo) || 30;
    const courses = readCourses(table.activities, slots, validCalendar ? weeks : maxWeeks, maxSection);
    if (!courses.length) throw new Error('所选学期没有可导入的课程');
    if (!saved(await bp.saveImportedCourses(JSON.stringify(courses)))) throw new Error('课程保存失败');

    const config = { semesterStartDate: term.startDate };
    if (validCalendar) config.semesterTotalWeeks = weeks;
    const pending = [['saveCourseConfig', config, '学期设置']];
    if (slots.length) pending.push(['savePresetTimeSlots', slots, '作息']);
    const failed = [];
    for (const [method, value, label] of pending) {
      try {
        if (!saved(await bp[method](JSON.stringify(value)))) failed.push(label);
      } catch (_) {
        failed.push(label);
      }
    }
    toast(failed.length
      ? '已导入 ' + courses.length + ' 条课程，未能保存' + failed.join('、')
      : '已导入 ' + courses.length + ' 条课程');
  } catch (error) {
    toast('导入失败：' + error.message);
  } finally {
    try {
      bridge?.notifyTaskCompletion?.();
    } catch (_) {}
  }
})();
