(async function () {
  const year = document.querySelector('#xnm')?.value;
  const termValue = document.querySelector('#xqm')?.value;
  if (!year || !termValue) throw new Error('未找到当前页面学期');
  const term = termValue === '1' ? '3' : termValue;
  const response = await fetch(new URL('xskbcx_cxXsgrkb.html?gnmkdm=N2151', location.href), { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: new URLSearchParams({ xnm: year, xqm: term, kzlx: 'ck', xsdm: '', kclbdm: '', kclxdm: '' }).toString() });
  if (!response.ok) throw new Error('课表查询失败 HTTP ' + response.status);
  const data = await response.json();
  if (!Array.isArray(data.kbList) || data.kbList.length === 0) throw new Error('课表接口没有返回课程');
  const parseWeeks = value => {
    const result = new Set();
    for (const part of String(value || '').replaceAll('第', '').replaceAll('周', '').split(/[,，]/)) {
      const match = part.trim().match(/^(\d+)(?:-(\d+))?(?:\((单|双)\))?$/);
      if (!match) continue;
      const first = Number(match[1]), last = Number(match[2] || match[1]);
      for (let week = first; week <= last; week++) if (!match[3] || (match[3] === '单' ? week % 2 === 1 : week % 2 === 0)) result.add(week);
    }
    return Array.from(result).sort((a, b) => a - b);
  };
  const grouped = new Map();
  for (const row of data.kbList) {
    const day = Number(row.xqj);
    const sections = String(row.jcor || row.jcs || row.jc || '').match(/\d+/g)?.map(Number) || [];
    const weeks = parseWeeks(row.zcd);
    if (!Number.isInteger(day) || day < 1 || day > 7 || !sections.length || !weeks.length) continue;
    const startSection = Math.min(...sections);
    const endSection = Math.max(...sections);
    const name = row.kcmc || '';
    const teacher = row.xm || '';
    const position = row.cdmc || '';
    const key = [name, teacher, position, day, startSection, endSection].join('|');
    if (!grouped.has(key)) grouped.set(key, { name, teacher, position, day, startSection, endSection, weeks: new Set() });
    for (const week of weeks) grouped.get(key).weeks.add(week);
  }
  const courses = Array.from(grouped.values()).map(course => ({ name: course.name, teacher: course.teacher, position: course.position, day: course.day, startSection: course.startSection, endSection: course.endSection, weeks: Array.from(course.weeks).sort((a, b) => a - b) }));
  if (!courses.length) throw new Error('解析后没有可导入课程');
  const saved = await shiguangBridgePromise.saveImportedCourses(JSON.stringify(courses));
  if (saved === false || saved === null) throw new Error('课程保存失败');
  try { window.shiguangBridge.showToast('已导入 ' + courses.length + ' 门课程'); } catch (_) {}
  shiguangBridge.notifyTaskCompletion();
})()