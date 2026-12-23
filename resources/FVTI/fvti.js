// 福州职业技术大学（jw.fvti.cn 学生门户）整学期课表适配器
(async function main() {
  const BP = typeof shiguangBridgePromise !== 'undefined' ? await shiguangBridgePromise : null;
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

  async function alertBox(title, content, confirmText) {
    if (!BP || typeof BP.showAlert !== 'function') return true;
    return (await BP.showAlert(title, content, confirmText || '确定')) !== false;
  }

  function assertSaved(ok, what) {
    if (ok === false || ok === 'false' || ok === null) throw new Error(what + '保存失败');
  }

  async function saveCourses(list) {
    if (!BP || typeof BP.saveImportedCourses !== 'function') throw new Error('桥未就绪，请重试');
    assertSaved(await BP.saveImportedCourses(JSON.stringify(list)), '课程');
  }

  async function saveSlots(slots) {
    if (!BP || typeof BP.savePresetTimeSlots !== 'function') return;
    assertSaved(await BP.savePresetTimeSlots(JSON.stringify(slots)), '作息');
  }

  function finish() {
    if (BD && typeof BD.notifyTaskCompletion === 'function') {
      try { BD.notifyTaskCompletion(); } catch (e) {}
    }
  }

  // 学生门户：班级课表是整学期视图，周课表页带节次起止时间
  const KB = '/studentportal.php/Jxxx/xsbjkcb';
  const WK = '/studentportal.php/Jxxx/xskbxx/optype/1';

  async function getText(path) {
    const res = await fetch(path, { credentials: 'same-origin' });
    if (!res.ok) throw new Error('页面读取失败（HTTP ' + res.status + '）');
    return await res.text();
  }

  function parseDoc(html) {
    return new DOMParser().parseFromString(html, 'text/html');
  }

  // 页面标题形如「信息工程学院 软件2026-1班 班级课程表(2026-2027第1学期)」
  function detectSemester(html) {
    const m = String(html || '').match(/(\d{4}-\d{4})第([1-4])学期/);
    return m ? m[1] + '学年第' + m[2] + '学期' : '当前学期';
  }

  // 周课表第 1 周地址需要从入口页脚本里取，班级与专业参数都在其中
  function weeklyPath(indexHtml) {
    const m = String(indexHtml || '')
      .match(/\/studentportal\.php\/Jxxx\/xskbxx\/optype\/2\/xn\/\d{4}-\d{4}\/xq\/\d+\/dqz\/\d+\/sybmdmstr\/[^'"\s]+\/bjmc\/[^'"\s]+/);
    return m ? m[0].replace(/\/dqz\/\d+/, '/dqz/1') : '';
  }

  // 周次形如「[2-19周]」，单双周按奇偶过滤，只保留 1-30
  function parseWeeks(text) {
    const s = String(text || '');
    const hit = {};
    const re = /(\d{1,2})\s*[-~—－至]\s*(\d{1,2})/g;
    let m;
    while ((m = re.exec(s))) {
      let a = parseInt(m[1], 10);
      let b = parseInt(m[2], 10);
      if (isNaN(a) || isNaN(b)) continue;
      if (b < a) { const t = a; a = b; b = t; }
      for (let w = Math.max(1, a); w <= b && w <= 30; w++) hit[w] = true;
    }
    const rest = s.replace(re, ' ');
    const single = /(\d{1,2})\s*周/g;
    while ((m = single.exec(rest))) {
      const n = parseInt(m[1], 10);
      if (n >= 1 && n <= 30) hit[n] = true;
    }
    const onlyOdd = /单周/.test(s);
    const onlyEven = /双周/.test(s);
    const out = [];
    Object.keys(hit).map(Number).sort(function (a, b) { return a - b; }).forEach(function (w) {
      if (onlyOdd && w % 2 === 0) return;
      if (onlyEven && w % 2 === 1) return;
      out.push(w);
    });
    return out;
  }

  // 班级课表：一行一个节次，rowspan 表示连堂；「中午1/2」不是节次，只占行列位置
  function parseKebiao(html) {
    const doc = parseDoc(html);
    const rows = Array.prototype.slice.call(doc.querySelectorAll('#content table tr')).map(function (tr) {
      const cells = Array.prototype.slice.call(tr.children).filter(function (c) { return c.tagName === 'TD'; });
      const label = cells.length ? cells[0].textContent.replace(/\s+/g, ' ').trim() : '';
      const m = label.match(/第(\d{1,2})节/);
      return { cells: cells, section: m ? parseInt(m[1], 10) : 0 };
    });

    const grid = [];
    const list = [];
    let skipped = 0;

    rows.forEach(function (row, ri) {
      if (!row.cells.length) return;
      // 首列是节次标签，不参与列位置计算
      row.cells.slice(1).forEach(function (td) {
        let col = 0;
        while (grid[ri] && grid[ri][col]) col++;
        let rs = parseInt(td.getAttribute('rowspan') || '1', 10);
        if (!isFinite(rs) || rs < 1) rs = 1;
        for (let r = ri; r < ri + rs; r++) {
          if (!grid[r]) grid[r] = [];
          grid[r][col] = true;
        }
        if (row.section <= 0) return;

        const txt = td.textContent.replace(/\u00a0/g, ' ').trim();
        if (!txt) return;
        const wrap = td.querySelector(':scope > div');
        const parts = wrap ? Array.prototype.slice.call(wrap.children).map(function (x) {
          return x.textContent.replace(/\s+/g, ' ').trim();
        }).filter(Boolean) : [];
        const name = parts.length ? parts[0].replace(/\[合\]/g, '').trim() : '';
        if (!name || name === '选课' || parts.length < 2) { skipped++; return; }
        const weeks = parseWeeks(parts[1]);
        if (!weeks.length) { skipped++; return; }

        // 结束节次按实际跨过的节次行算，避免中午行把节次算偏
        let endSection = 0;
        for (let r = ri; r < ri + rs; r++) {
          if (rows[r] && rows[r].section > 0) endSection = rows[r].section;
        }
        if (!endSection || endSection < row.section || endSection > 20) { skipped++; return; }

        list.push({
          name: name,
          teacher: parts[1].split('[')[0].replace(/\s+/g, ' ').trim(),
          position: (parts[2] || '').replace(/\s+/g, ' ').trim(),
          day: col + 1,
          startSection: row.section,
          endSection: endSection,
          weeks: weeks
        });
      });
    });
    return { list: list, skipped: skipped };
  }

  // 周课表节次行带真实起止时间，如「第1节 08:30-09:15」；中午行无节次号，自然跳过
  function parseTimeSlots(html) {
    const doc = parseDoc(html);
    const map = {};
    Array.prototype.slice.call(doc.querySelectorAll('#content table td')).forEach(function (td) {
      const t = td.textContent.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
      if (!t || t.length > 30) return;
      const m = t.match(/第(\d{1,2})节\s*(\d{1,2}:\d{2})\s*[-~—－]\s*(\d{1,2}:\d{2})/);
      if (!m) return;
      const n = parseInt(m[1], 10);
      if (!(n >= 1 && n <= 20) || map[n]) return;
      map[n] = { number: n, startTime: m[2], endTime: m[3] };
    });
    return Object.keys(map).map(Number).sort(function (a, b) { return a - b; })
      .map(function (n) { return map[n]; });
  }

  function normalizeCourses(raw) {
    const valid = [];
    let bad = 0;
    raw.forEach(function (c) {
      if (!c || !c.name || !(c.day >= 1 && c.day <= 7) ||
          !(c.startSection >= 1) || !(c.endSection <= 20) ||
          c.endSection < c.startSection || !c.weeks || !c.weeks.length) {
        bad++;
        return;
      }
      valid.push(c);
    });
    return { list: mergeCourses(valid), bad: bad };
  }

  // 同课同节次并周次，之后再把节次相邻且周次相同的连堂合成一条
  function mergeCourses(list) {
    const map = new Map();
    list.forEach(function (c) {
      const key = [c.name, c.teacher, c.position, c.day, c.startSection, c.endSection].join('|');
      if (!map.has(key)) map.set(key, { c: c, weeks: new Set(c.weeks) });
      else c.weeks.forEach(function (w) { map.get(key).weeks.add(w); });
    });
    const flat = [];
    map.forEach(function (v) {
      flat.push({
        name: v.c.name, teacher: v.c.teacher, position: v.c.position,
        day: v.c.day, startSection: v.c.startSection, endSection: v.c.endSection,
        weeks: Array.from(v.weeks).sort(function (a, b) { return a - b; })
      });
    });
    flat.sort(function (a, b) {
      return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name);
    });

    const out = [];
    flat.forEach(function (c) {
      const prev = out[out.length - 1];
      if (prev && prev.name === c.name && prev.teacher === c.teacher && prev.position === c.position &&
          prev.day === c.day && prev.endSection + 1 === c.startSection &&
          prev.weeks.join(',') === c.weeks.join(',')) {
        prev.endSection = c.endSection;
      } else {
        out.push(Object.assign({}, c));
      }
    });
    return out;
  }

  async function runImportFlow() {
    toast('正在读取课表…');
    const pages = await Promise.all([
      getText(KB).catch(function () { return ''; }),
      getText(WK).catch(function () { return ''; })
    ]);
    const kbHtml = pages[0];
    if (!kbHtml) throw new Error('班级课表读取失败，请重新登录学生门户');

    const path = weeklyPath(pages[1]);
    const weekHtml = path ? await getText(path).catch(function () { return ''; }) : '';

    const parsed = parseKebiao(kbHtml);
    const result = normalizeCourses(parsed.list);
    const courses = result.list;
    const skipped = parsed.skipped + result.bad;
    if (!courses.length) throw new Error('未解析到课程（跳过 ' + skipped + ' 条信息不全）');

    const slots = weekHtml ? parseTimeSlots(weekHtml) : [];
    let semester = detectSemester(kbHtml);
    if (semester === '当前学期') semester = detectSemester(weekHtml);

    const names = [];
    courses.forEach(function (c) { if (names.indexOf(c.name) < 0) names.push(c.name); });

    let tip = '学期：' + semester;
    tip += '\n课程：' + names.length + ' 门（' + courses.length + ' 条安排）';
    tip += '\n跳过：' + skipped + ' 条信息不全';
    tip += '\n作息：' + (slots.length ? slots.length + ' 节' : '未读取到');
    const ok = await alertBox('确认导入', tip + '\n\n导入会覆盖当前课表。', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(courses);
    if (slots.length) await saveSlots(slots);

    toast('已导入 ' + names.length + ' 门课程（' + courses.length + ' 条安排）' +
      (skipped ? '，跳过 ' + skipped + ' 条异常数据' : ''));
    finish();
  }

  try {
    await runImportFlow();
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    await alertBox('导入失败', msg, '知道了');
    toast('导入失败：' + msg);
  }
})();
