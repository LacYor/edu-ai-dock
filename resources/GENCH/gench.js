(async () => {
  const bridge = await shiguangBridgePromise;
  const DAY = 86400000;
  const mondayStart = new Date('2026-09-07T00:00:00');
  const mondayEnd = new Date('2027-03-01T00:00:00');
  const pad = n => String(n).padStart(2, '0');
  const dateText = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  const api = '/Gench.DataCenter/api/KBCX/GetGeRenKeBiaoByYiZhou';
  const mondayRows = [];

  for (let monday = new Date(mondayStart); monday <= mondayEnd; monday = new Date(monday.getTime() + 7 * DAY)) {
    const date = dateText(monday);
    const response = await fetch(api + '?kaiShiRiQi=' + encodeURIComponent(date), {
      credentials: 'include', headers: { Accept: 'application/json' }
    });
    if (!response.ok) throw new Error('课表接口请求失败：' + date + '，HTTP ' + response.status);
    const payload = await response.json();
    if (payload && payload.error) throw new Error('课表接口错误：' + JSON.stringify(payload.error));
    if (!payload || !Array.isArray(payload.results)) throw new Error('课表接口格式异常：' + date);
    mondayRows.push({ monday: date, rows: payload.results });
  }

  const merged = new Map();
  for (const batch of mondayRows) for (const row of batch.rows) {
    const name = clean(row.kcmc);
    const dayDate = String(row.skrq || '').slice(0, 10);
    const startSection = Number(row.ksjc);
    const endSection = Number(row.jsjc);
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(dayDate) || !Number.isInteger(startSection) || !Number.isInteger(endSection) || startSection < 1 || endSection < startSection) continue;
    const d = new Date(dayDate + 'T00:00:00');
    const day = d.getDay() || 7;
    const week = Math.floor((new Date(batch.monday + 'T00:00:00').getTime() - mondayStart.getTime()) / (7 * DAY)) + 1;
    const teacher = (Array.isArray(row.sZs) ? row.sZs : []).map(x => clean(x.szxm)).filter(Boolean).join(',');
    const position = (Array.isArray(row.cDs) ? row.cDs : []).map(x => clean(x.cdmc || x.cdbh)).filter(Boolean).join('、');
    const key = [name, teacher, position, day, startSection, endSection].join('|');
    let item = merged.get(key);
    if (!item) {
      item = { name, teacher, position, day, startSection, endSection, weeks: new Set() };
      merged.set(key, item);
    }
    item.weeks.add(week);
  }

  const courses = Array.from(merged.values()).map(x => ({
    name: x.name, teacher: x.teacher, position: x.position, day: x.day,
    weeks: Array.from(x.weeks).sort((a, b) => a - b),
    startSection: x.startSection, endSection: x.endSection
  })).filter(x => x.weeks.length).sort((a, b) => a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name));
  if (!courses.length) throw new Error('覆盖日期区间内没有读取到课程，停止导入');

  const pageText = document.body && document.body.innerText || '';
  const slotMap = new Map();
  const slotPattern = /第\s*(\d{1,2})\s*节[^\d]{0,8}(\d{1,2}:\d{2})\s*[–\-—~至]\s*(\d{1,2}:\d{2})/g;
  let match;
  while ((match = slotPattern.exec(pageText))) slotMap.set(Number(match[1]), { startTime: match[2], endTime: match[3] });
  const needed = Math.max(...courses.map(x => x.endSection));
  const slots = [];
  for (let n = 1; n <= needed; n++) {
    const time = slotMap.get(n);
    if (!time) throw new Error('页面未能读取第 ' + n + ' 节真实作息，停止导入');
    slots.push({ number: n, startTime: time.startTime, endTime: time.endTime });
  }

  const saved = await bridge.saveImportedCourses(JSON.stringify(courses));
  if (saved === false || saved === null) throw new Error('课程保存失败');
  const savedSlots = await bridge.savePresetTimeSlots(JSON.stringify(slots));
  if (savedSlots === false || savedSlots === null) throw new Error('作息保存失败');
  try { window.shiguangBridge.showToast('已导入 ' + courses.length + ' 门课程'); } catch (_) {}
  window.shiguangBridge.notifyTaskCompletion();
})();