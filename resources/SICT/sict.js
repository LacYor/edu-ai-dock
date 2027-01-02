// 山东商业职业技术大学（EAMS 教务）整学期课表适配器
(async function main() {
  const BP = typeof shiguangBridgePromise !== 'undefined' && shiguangBridgePromise ? await shiguangBridgePromise : null;
  const BD = typeof shiguangBridge !== 'undefined' ? shiguangBridge : null;

  function toast(msg) {
    if (BD && typeof BD.showToast === 'function') {
      try { BD.showToast(msg); return; } catch (e) { return; }
    }
    try {
      const r = BP && typeof BP.showToast === 'function' ? BP.showToast(msg) : null;
      if (r && typeof r.catch === 'function') r.catch(function () {});
    } catch (e) {}
  }

  async function alert(title, content, confirmText) {
    if (!BP || typeof BP.showAlert !== 'function') return true;
    return (await BP.showAlert(title, content, confirmText || '确定')) !== false;
  }

  // 只有一个选项时直接采用，不再弹选择框
  async function select(title, labels, def) {
    if (!labels.length) throw new Error('未找到可选项：' + title);
    if (labels.length === 1) return 0;
    if (!BP || typeof BP.showSingleSelection !== 'function') throw new Error('桥未就绪，请重试');
    const picked = await BP.showSingleSelection(title, JSON.stringify(labels), def);
    if (picked === null || picked === undefined || picked === -1) return null;
    const n = Number(picked);
    if (!isFinite(n) || n < 0) return null;
    return n < labels.length ? n : def;
  }

  async function save(name, payload, label) {
    if (!BP || typeof BP[name] !== 'function') throw new Error('桥未就绪，请重试');
    const ok = await BP[name](JSON.stringify(payload));
    if (ok === false || ok === 'false' || ok === null) throw new Error(label + '保存失败');
  }

  function finish() {
    if (BD && typeof BD.notifyTaskCompletion === 'function') {
      try { BD.notifyTaskCompletion(); } catch (e) {}
    }
  }

  const ORIGIN = location.origin;
  // 上下文路径取地址首段（如 /eams），根路径时回退 /eams
  const firstSeg = (location.pathname.match(/^\/([^\/]+)/) || [null, ''])[1];
  const BASE = ORIGIN + (firstSeg && firstSeg.indexOf('.') < 0 ? '/' + firstSeg : '/eams');

  async function requestText(url, options) {
    let res;
    try {
      res = await fetch(url, options);
    } catch (e) {
      throw new Error('无法连接教务系统，请确认已登录并稍后重试');
    }
    if (!res.ok) throw new Error('接口请求失败（HTTP ' + res.status + '）');
    return await res.text();
  }

  async function getText(url) {
    return requestText(url, { credentials: 'include' });
  }

  async function postForm(url, params) {
    const body = Object.keys(params).map(function (k) {
      return encodeURIComponent(k) + '=' + encodeURIComponent(params[k] == null ? '' : params[k]);
    }).join('&');
    return requestText(url, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: body
    });
  }

  function unquote(v) {
    const s = (v == null ? '' : String(v)).trim();
    if (s.length >= 2 && (s[0] === '"' || s[0] === "'") && s[s.length - 1] === s[0]) return s.slice(1, -1);
    return s;
  }

  // 从 '(' 之后开始，括号配对 + 引号感知，返回参数原文与结束位置
  function readArgsText(s, start) {
    let depth = 0;
    let quote = '';
    for (let k = start; k < s.length; k++) {
      const ch = s[k];
      if (quote) {
        if (ch === '\\') { k++; continue; }
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '(') { depth++; continue; }
      if (ch === ')') {
        if (depth === 0) return { text: s.substring(start, k), end: k };
        depth--;
      }
    }
    return null;
  }

  // 顶层逗号切分，引号与括号内的逗号不切
  function splitTopLevel(s) {
    const out = [];
    let cur = '';
    let quote = '';
    let depth = 0;
    for (let k = 0; k < s.length; k++) {
      const ch = s[k];
      if (quote) {
        cur += ch;
        if (ch === '\\') { cur += s[k + 1]; k++; continue; }
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
      if (ch === '(') { depth++; cur += ch; continue; }
      if (ch === ')') { depth--; cur += ch; continue; }
      if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    if (cur.trim() !== '') out.push(cur.trim());
    return out;
  }

  function parseSemesters(txt) {
    const list = [];
    const re = /\{id:(\d+),schoolYear:"([^"]+)",name:"([^"]+)"\}/g;
    let m;
    while ((m = re.exec(txt))) list.push({ id: m[1], year: m[2], term: m[3] });
    return list;
  }

  function parseActivities(html) {
    const marker = 'activity = new TaskActivity(';
    const starts = [];
    let pos = 0;
    while (true) {
      const i = html.indexOf(marker, pos);
      if (i < 0) break;
      starts.push(i);
      pos = i + marker.length;
    }
    const out = [];
    for (let n = 0; n < starts.length; n++) {
      const segStart = starts[n] + marker.length;
      const read = readArgsText(html, segStart);
      if (!read) continue;
      const args = splitTopLevel(read.text);
      const segEnd = (n + 1 < starts.length) ? starts[n + 1] : html.length;
      const tail = html.substring(read.end, segEnd);
      const pairs = [];
      const idxRe = /index\s*=\s*(\d+)\s*\*\s*unitCount\s*\+\s*(\d+)\s*;/g;
      let mm;
      while ((mm = idxRe.exec(tail))) pairs.push({ a: parseInt(mm[1], 10), b: parseInt(mm[2], 10) });
      out.push({ args: args, pairs: pairs, at: starts[n] });
    }
    return out;
  }

  function teacherNamesBefore(html, actStart) {
    const before = html.substring(Math.max(0, actStart - 2000), actStart);
    const i = before.lastIndexOf('var actTeachers');
    if (i < 0) return '';
    const seg = before.substring(i);
    const names = [];
    const re = /name\s*:\s*"([^"]*)"/g;
    let mm;
    while ((mm = re.exec(seg))) names.push(mm[1]);
    return names.join(',');
  }

  // 位串索引按 marshalTable 起始偏移换算成周次，只保留 1-30 周
  function parseWeekBits(bits, from, totalWeeks) {
    const weeks = [];
    for (let i = 0; i < bits.length; i++) {
      if (bits.charAt(i) !== '1') continue;
      const w = i - from + 2;
      if (w < 1 || w > 30) continue;
      if (totalWeeks > 0 && w > totalWeeks) continue;
      weeks.push(w);
    }
    return weeks;
  }

  function groupSections(pairs) {
    const seen = {};
    const cells = [];
    for (let i = 0; i < pairs.length; i++) {
      const day = pairs[i].a + 1;
      const sec = pairs[i].b + 1;
      if (day < 1 || day > 7 || sec < 1 || sec > 20) continue;
      const k = day + '_' + sec;
      if (seen[k]) continue;
      seen[k] = 1;
      cells.push({ day: day, sec: sec });
    }
    cells.sort(function (x, y) { return (x.day - y.day) || (x.sec - y.sec); });
    const segs = [];
    let cur = null;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (cur && cur.day === c.day && c.sec === cur.end + 1) cur.end = c.sec;
      else {
        if (cur) segs.push(cur);
        cur = { day: c.day, start: c.sec, end: c.sec };
      }
    }
    if (cur) segs.push(cur);
    return segs;
  }

  // 课表页里的作息表，多校区时按课程地点匹配
  function parseSlotsByCampus(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const table = doc.querySelector('table[id^="timeSetting_"]');
    const result = {};
    if (!table) return result;
    let campus = '';
    const tds = table.querySelectorAll('td');
    for (let i = 0; i < tds.length; i++) {
      const td = tds[i];
      const text = (td.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      if (td.getAttribute('rowspan') === '2') {
        campus = text;
        if (!result[campus]) result[campus] = [];
        continue;
      }
      const mm = text.match(/第\s*[^\s节]+\s*节\s*(\d{1,2}):(\d{2})\s*~\s*(\d{1,2}):(\d{2})/);
      if (mm && campus) {
        const number = result[campus].length + 1;
        if (number > 20) continue;
        const pad = function (t) { return (String(t).length === 1 ? '0' + t : String(t)); };
        result[campus].push({
          number: number,
          startTime: pad(mm[1]) + ':' + mm[2],
          endTime: pad(mm[3]) + ':' + mm[4]
        });
      }
    }
    return result;
  }

  function pickSlots(byCampus, courses) {
    const names = Object.keys(byCampus).filter(function (k) { return byCampus[k].length; });
    if (!names.length) return [];
    if (names.length === 1) return byCampus[names[0]];
    const counts = {};
    for (let i = 0; i < courses.length; i++) {
      const pos = courses[i].position || '';
      for (let j = 0; j < names.length; j++) {
        if (pos && pos.indexOf(names[j]) >= 0) counts[names[j]] = (counts[names[j]] || 0) + 1;
      }
    }
    let best = names[0];
    let bestN = -1;
    for (let j = 0; j < names.length; j++) {
      const n = counts[names[j]] || 0;
      if (n > bestN) { bestN = n; best = names[j]; }
    }
    return byCampus[best];
  }

  function parseTotalWeeks(entryHtml, tableHtml) {
    let total = 0;
    const weekOpts = entryHtml.match(/<option value="(\d+)">\s*第\s*\d+\s*周\s*<\/option>/g) || [];
    for (let i = 0; i < weekOpts.length; i++) {
      const v = parseInt((weekOpts[i].match(/value="(\d+)"/) || [])[1], 10);
      if (v && v > total) total = v;
    }
    const mw = tableHtml.match(/marshalTable\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/);
    if (mw) {
      const tw = parseInt(mw[3], 10);
      if (tw > total) total = tw;
    }
    if (total > 30) total = 0;
    return total;
  }

  async function runImportFlow() {
    toast('正在读取课表…');
    const entryHtml = await getText(BASE + '/courseTableForStd.action');
    const idsMatch = entryHtml.match(/"ids"\s*,\s*"(\d+)"/) || entryHtml.match(/ids=(\d+)/);
    const stdIds = idsMatch ? idsMatch[1] : null;
    if (!stdIds) throw new Error('未能从课表页读取学生 ids，请确认已登录教务系统');
    const curSemMatch = entryHtml.match(/semesterCalendar\(\{[^}]*value\s*:\s*"(\d+)"/);
    const currentSemesterId = curSemMatch ? curSemMatch[1] : '';

    const calText = await postForm(BASE + '/dataQuery.action', { dataType: 'semesterCalendar' });
    const semesters = parseSemesters(calText);
    if (!semesters.length) throw new Error('未能读取学年学期列表，请确认登录状态');
    const labels = semesters.map(function (s) { return s.year + ' 学年第 ' + s.term + ' 学期'; });
    let def = semesters.length - 1;
    for (let i = 0; i < semesters.length; i++) {
      if (semesters[i].id === currentSemesterId) { def = i; break; }
    }
    const idx = await select('选择学年学期', labels, def);
    if (idx === null) { toast('已取消，未导入'); return; }
    const semester = semesters[idx];
    const semLabel = labels[idx];

    toast('正在读取课表…');
    const tableHtml = await postForm(BASE + '/courseTableForStd!courseTable.action', {
      ignoreHead: '1', 'setting.kind': 'std', startWeek: '', 'project.id': '', 'semester.id': semester.id, ids: stdIds
    });
    if (!/new\s+TaskActivity\(/.test(tableHtml)) throw new Error('该学期未查到课程数据（可能未排课）');

    const mtMatch = tableHtml.match(/marshalTable\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/);
    const from = mtMatch ? parseInt(mtMatch[1], 10) : 2;
    const tableTotalWeeks = mtMatch ? parseInt(mtMatch[3], 10) : 0;

    const acts = parseActivities(tableHtml);
    const raw = [];
    const stops = [];
    for (let i = 0; i < acts.length; i++) {
      const act = acts[i];
      if (!act.pairs.length) continue;
      const a = act.args;
      const teacher = teacherNamesBefore(tableHtml, act.at).trim();
      const courseName = unquote(a[3]).trim();
      const roomId = unquote(a[4]).trim();
      const roomName = unquote(a[5]).trim();
      const weekStr = unquote(a[6]);
      if (!courseName || !weekStr) continue;
      const weeks = parseWeekBits(weekStr, from, tableTotalWeeks);
      if (!weeks.length) continue;
      const segs = groupSections(act.pairs);
      const isStop = (roomId === '-1') || /停课/.test(roomName);
      for (let j = 0; j < segs.length; j++) {
        const seg = segs[j];
        if (isStop) {
          stops.push({ name: courseName, teacher: teacher, day: seg.day, start: seg.start, end: seg.end, weeks: weeks });
        } else {
          raw.push({ name: courseName, teacher: teacher, position: roomName, day: seg.day, start: seg.start, end: seg.end, weeks: weeks });
        }
      }
    }
    if (!raw.length) throw new Error('未解析到任何课程安排');

    // 停课安排占用的周次需要从同课同节次里剔除
    const stopMap = new Map();
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      const k = [s.name, s.teacher, s.day, s.start, s.end].join('|');
      if (!stopMap.has(k)) stopMap.set(k, new Set());
      for (let j = 0; j < s.weeks.length; j++) stopMap.get(k).add(s.weeks[j]);
    }

    let badCount = 0;
    const map = new Map();
    for (let i = 0; i < raw.length; i++) {
      const r = raw[i];
      if (!(r.day >= 1 && r.day <= 7) || !(r.start >= 1 && r.end >= r.start && r.end <= 20) || !r.weeks.length) {
        badCount++;
        continue;
      }
      const stopKey = [r.name, r.teacher, r.day, r.start, r.end].join('|');
      const st = stopMap.get(stopKey);
      const weeks = st ? r.weeks.filter(function (w) { return !st.has(w); }) : r.weeks;
      if (!weeks.length) { badCount++; continue; }
      const key = [r.name, r.teacher, r.position, r.day, r.start, r.end].join('|');
      if (!map.has(key)) {
        map.set(key, {
          name: r.name, teacher: r.teacher, position: r.position,
          day: r.day, startSection: r.start, endSection: r.end, weeks: new Set()
        });
      }
      const t = map.get(key);
      for (let j = 0; j < weeks.length; j++) t.weeks.add(weeks[j]);
    }

    const list = [];
    map.forEach(function (x) {
      list.push({
        name: x.name, teacher: x.teacher, position: x.position,
        day: x.day, startSection: x.startSection, endSection: x.endSection,
        weeks: Array.from(x.weeks).sort(function (p, q) { return p - q; })
      });
    });
    list.sort(function (x, y) {
      return (x.day - y.day) || (x.startSection - y.startSection) || x.name.localeCompare(y.name);
    });

    // 同课同地点同星期、周次完全相同且节次相邻的合并成一段
    const merged = [];
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const wk = c.weeks.join(',');
      let target = null;
      for (let j = 0; j < merged.length; j++) {
        const m = merged[j];
        if (m.name === c.name && m.teacher === c.teacher && m.position === c.position &&
            m.day === c.day && m.endSection + 1 === c.startSection && m.weeks.join(',') === wk) {
          target = m;
          break;
        }
      }
      if (target) target.endSection = c.endSection;
      else {
        merged.push({
          name: c.name, teacher: c.teacher, position: c.position, day: c.day,
          startSection: c.startSection, endSection: c.endSection, weeks: c.weeks.slice()
        });
      }
    }
    if (!merged.length) throw new Error('课程校验后为空（' + badCount + ' 条无效）');

    const slots = pickSlots(parseSlotsByCampus(tableHtml), merged);
    const totalWeeks = parseTotalWeeks(entryHtml, tableHtml);

    let tip = '学期：' + semLabel + '，课程 ' + merged.length + ' 条';
    if (badCount) tip += '，跳过 ' + badCount + ' 条信息不全';
    if (slots.length) tip += '，作息 ' + slots.length + ' 节';
    if (totalWeeks) tip += '，教学周 ' + totalWeeks + ' 周';
    const ok = await alert('确认导入', tip + '。是否继续？', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await save('saveImportedCourses', merged, '课程');

    let configFailed = false;
    if (totalWeeks) {
      try {
        await save('saveCourseConfig', { semesterTotalWeeks: totalWeeks }, '学期配置');
      } catch (e) { configFailed = true; }
    }

    let slotsFailed = false;
    if (slots.length) {
      try {
        await save('savePresetTimeSlots', slots, '作息');
      } catch (e) { slotsFailed = true; }
    }

    toast('已导入 ' + merged.length + ' 条课程' +
      (badCount ? '，跳过 ' + badCount + ' 条异常' : '') +
      (configFailed ? '（学期配置未保存）' : '') +
      (slotsFailed ? '（作息未保存）' : ''));
    finish();
  }

  try {
    await runImportFlow();
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    await alert('导入失败', msg, '知道了');
    toast('导入失败：' + msg);
  }
})();
