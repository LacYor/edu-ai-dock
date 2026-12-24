// 山东经贸职业学院（强智教务）课表适配脚本
(async () => {
  const bp = window.shiguangBridgePromise;
  const bd = window.shiguangBridge;
  if (!bp || typeof bp.saveImportedCourses !== 'function') throw new Error('拾光桥未就绪，请重试');
  const toast = (m) => { try { if (bd && typeof bd.showToast === 'function') bd.showToast(m); } catch (_) {} };
  const parser = new DOMParser();
  const clean = (v) => (v || '').replace(/[\s\u00a0]+/g, ' ').trim();
  const weekdays = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'];

  const readPage = async (url, options = {}) => {
    const r = await fetch(url, { credentials: 'same-origin', ...options });
    if (!r.ok) throw new Error('教务查询失败（HTTP ' + r.status + '）');
    return parser.parseFromString(await r.text(), 'text/html');
  };

  const parseWeeks = (text) => {
    const norm = text.replace(/\s/g, '').replace(/[，、]/g, ',').replace(/（/g, '(').replace(/）/g, ')')
      .replace(/[—–~～－]/g, '-').replace(/\(周\)/g, '');
    const weeks = new Set();
    for (const part of norm.split(',')) {
      if (!part) continue;
      const m = part.match(/^第?(\d+)(?:-(\d+))?周?(?:\(([单双])周?\)|([单双])周)?$/);
      if (!m) throw new Error('无法解析周次：' + text);
      const a = Number(m[1]);
      const b = Number(m[2] || m[1]);
      const parity = m[3] || m[4];
      if (a < 1 || b < a || b > 60) throw new Error('周次范围异常：' + text);
      for (let w = a; w <= b; w++) {
        if (parity && w % 2 !== (parity === '单' ? 1 : 0)) continue;
        weeks.add(w);
      }
    }
    if (!weeks.size) throw new Error('周次为空：' + text);
    return [...weeks].sort((x, y) => x - y);
  };

  // 山东经贸职业学院冬季作息 A 组（4号/5号教学楼、实训楼、图书实验楼、体育场）
  const baseSlots = [
    ['08:00', '08:45'], ['08:55', '09:40'], ['10:00', '10:45'], ['10:55', '11:40'],
    ['14:00', '14:45'], ['14:55', '15:40'], ['15:55', '16:40'], ['16:50', '17:35'],
    ['18:30', '19:15'], ['19:25', '20:10']
  ];

  try {
    const frame = [...document.querySelectorAll('iframe')].find((f) => (f.getAttribute('src') || '').includes('/jsxsd/xskb/xskb_list.do'));
    let doc = null;
    if (frame) { try { doc = frame.contentDocument; } catch (_) {} }
    if (!doc || !doc.querySelector('#xnxq01id')) {
      const src = frame ? frame.getAttribute('src') : '/jsxsd/xskb/xskb_list.do';
      doc = await readPage(new URL(src, location.href).href);
    }
    const sel = doc.querySelector('#xnxq01id');
    if (!sel) throw new Error('未读取到学年学期选项，请确认教务登录状态');
    const terms = [...sel.options].filter((o) => o.value).map((o) => ({ label: clean(o.textContent), value: o.value }));
    if (!terms.length) throw new Error('页面未提供学期选项');
    const defaultIndex = Math.max(0, terms.findIndex((t) => t.value === sel.value));
    const choice = await bp.showSingleSelection('选择要导入的学期', JSON.stringify(terms.map((t) => t.label)), defaultIndex);
    if (choice === null || choice === undefined || choice === '' || Number(choice) === -1) { toast('已取消导入'); return; }
    const term = terms[Number(choice)] || terms[defaultIndex];

    const kbjcmsid = doc.querySelector('#kbjcmsid') ? doc.querySelector('#kbjcmsid').value : '';
    const params = new URLSearchParams();
    params.set('xnxq01id', term.value);
    params.set('zc', '');
    if (kbjcmsid) params.set('kbjcmsid', kbjcmsid);
    const base = frame
      ? new URL(frame.getAttribute('src'), location.href)
      : new URL('/jsxsd/xskb/xskb_list.do', location.href);
    const page = await readPage(base.origin + base.pathname + '?' + params.toString());

    const table = page.querySelector('#kbtable');
    if (!table || !table.rows.length) throw new Error('未找到学期理论课表表格');
    const rows = [...table.rows];
    const dayColumns = [...rows.shift().cells].map((c) => weekdays.indexOf(clean(c.textContent)) + 1);
    if (dayColumns.length !== 8 || new Set(dayColumns.filter(Boolean)).size !== 7) throw new Error('无法确认课表星期列');

    const grouped = new Map();
    for (const row of rows) {
      const cells = [...row.cells];
      const headCell = row.querySelector('th');
      const secRange = clean(headCell ? headCell.textContent : '').match(/(\d+)\s*-\s*(\d+)\s*节/);
      const tds = cells.filter((c) => c.tagName === 'TD');
      if (!secRange || tds.length !== 7) continue;
      const rowStart = Number(secRange[1]);
      const rowEnd = Number(secRange[2]);
      for (let col = 0; col < tds.length; col++) {
        const day = dayColumns[col];
        if (!day) continue;
        for (const detail of tds[col].querySelectorAll('div.kbcontent')) {
          for (const fragment of detail.innerHTML.split(/-{5,}\s*<br\s*\/?>/i)) {
            const block = parser.parseFromString(fragment, 'text/html').body;
            if (!clean(block.textContent)) continue;
            const nameParts = [];
            for (const node of block.childNodes) {
              if (node.nodeType === 1 && node.tagName !== 'BR') break;
              nameParts.push(node.textContent);
            }
            const name = clean(nameParts.join(''));
            if (!name) continue;
            const teacher = clean(block.querySelector('[title="老师"]') ? block.querySelector('[title="老师"]').textContent : '');
            const position = clean(block.querySelector('[title="教室"]') ? block.querySelector('[title="教室"]').textContent : '');
            const timeNode = block.querySelector('[title="周次(节次)"]');
            if (!timeNode) throw new Error('缺少周次信息：' + name);
            const timeText = clean(timeNode.textContent);
            const bracket = timeText.match(/\[([^\]]*)\]/);
            let start = rowStart;
            let end = rowEnd;
            if (bracket) {
              const nums = (bracket[1].match(/\d+/g) || []).map(Number);
              if (nums.length) { start = Math.min.apply(null, nums); end = Math.max.apply(null, nums); }
            }
            const weeks = parseWeeks(timeText.split('[')[0]);
            const key = [name, teacher, position, day, start, end].join('|');
            if (!grouped.has(key)) {
              grouped.set(key, { name: name, teacher: teacher, position: position, day: day, startSection: start, endSection: end, weeks: new Set() });
            }
            const item = grouped.get(key);
            weeks.forEach((w) => item.weeks.add(w));
          }
        }
      }
    }

    const courses = [...grouped.values()].map((c) => ({
      name: c.name,
      teacher: c.teacher,
      position: c.position,
      day: c.day,
      startSection: c.startSection,
      endSection: c.endSection,
      weeks: [...c.weeks].sort((a, b) => a - b)
    })).sort((a, b) => a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name, 'zh'));
    if (!courses.length) throw new Error('该学期没有解析到课程');
    const maxSection = Math.max.apply(null, courses.map((c) => c.endSection));
    if (maxSection > baseSlots.length) throw new Error('存在超出作息表节次范围的课程：第' + maxSection + '节');

    let totalWeeks = 0;
    const documents = [document];
    for (const f of document.querySelectorAll('iframe')) {
      try { if (f.contentDocument) documents.push(f.contentDocument); } catch (_) {}
    }
    for (const d of documents) {
      const node = d.querySelector('#li_showWeek') || d.body;
      const m = clean(node ? node.textContent : '').match(/第\s*\d+\s*周\s*\/\s*(\d+)\s*周/);
      if (m) { totalWeeks = Number(m[1]); break; }
    }

    const saved = await bp.saveImportedCourses(JSON.stringify(courses));
    if (saved === false || saved === null) throw new Error('拾光未接受课程数据');

    const maxWeek = Math.max.apply(null, courses.flatMap((c) => c.weeks));
    if (totalWeeks >= maxWeek && totalWeeks <= 60 && typeof bp.saveCourseConfig === 'function') {
      const cfg = await bp.saveCourseConfig(JSON.stringify({ semesterTotalWeeks: totalWeeks }));
      if (cfg === false || cfg === null) throw new Error('学期配置保存失败');
    }
    if (typeof bp.savePresetTimeSlots === 'function') {
      const slots = baseSlots.map((s, i) => ({ number: i + 1, name: '第' + (i + 1) + '节', startTime: s[0], endTime: s[1] }));
      const ok = await bp.savePresetTimeSlots(JSON.stringify(slots));
      if (ok === false || ok === null) throw new Error('作息保存失败');
    }

    toast('已导入 ' + courses.length + ' 条课程（' + term.label + '）');
    if (bd && typeof bd.notifyTaskCompletion === 'function') bd.notifyTaskCompletion();
  } catch (e) {
    toast('导入失败：' + (e && e.message ? e.message : String(e)));
    throw e;
  }
})();