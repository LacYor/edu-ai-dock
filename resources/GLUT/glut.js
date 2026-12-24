(async function () {
  const B = window.shiguangBridgePromise;
  const BR = window.shiguangBridge;
  const ORIGIN = location.origin;

  // ---------------- 工具 ----------------
  async function fetchText(url, opts) {
    const res = await fetch(url, Object.assign({ credentials: 'include' }, opts || {}));
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const buf = await res.arrayBuffer();
    let dec = null;
    if (/gbk|gb2312|gb18030/.test(ct)) {
      try { dec = new TextDecoder('gb18030'); } catch (e) { dec = null; }
    }
    if (!dec) {
      try { dec = new TextDecoder('utf-8'); } catch (e) { dec = null; }
    }
    if (!dec) throw new Error('浏览器不支持文本解码');
    return dec.decode(buf);
  }
  const norm = s => String(s == null ? '' : s).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const parseDoc = html => new DOMParser().parseFromString(html, 'text/html');

  // 周次解析：5-13单周 / 6-15周 / 第9周 / 6,10,12,14,15 / 第5-7,9周 / 6-16双周
  function parseWeeks(str) {
    const set = new Set();
    if (!str) return [];
    const text = norm(str).replace(/[第周]/g, '').replace(/[，、；;]/g, ',').replace(/\s+/g, '');
    text.split(',').forEach(seg => {
      if (!seg) return;
      const odd = /单/.test(seg), even = /双/.test(seg);
      const clean = seg.replace(/[单双全（）()]/g, '');
      const r = clean.match(/^(\d+)[-~—－](\d+)$/);
      if (r) {
        const a = Number(r[1]), b = Number(r[2]);
        for (let w = Math.min(a, b); w <= Math.max(a, b); w++) {
          if (odd && w % 2 === 0) continue;
          if (even && w % 2 !== 0) continue;
          set.add(w);
        }
        return;
      }
      const n = clean.match(/^(\d+)$/);
      if (n) set.add(Number(n[1]));
    });
    return Array.from(set).sort((a, b) => a - b);
  }

  // 星期：星期一..星期日 / 周x
  function parseDay(str) {
    const s = norm(str).replace(/星期|礼拜|周/g, '');
    const map = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7 };
    return map[s] || 0;
  }

  // 节次 token：第1、2节 / 第9、10节 / 中午1 / 中午2
  function parseSectionTokens(str) {
    const s = norm(str).replace(/\s+/g, '');
    const out = [];
    let m;
    const reRange = /第([\d、,，\-~]+)节/g;
    while ((m = reRange.exec(s)) !== null) {
      m[1].split(/[、,，]/).forEach(p => {
        const r = p.match(/^(\d+)[-~](\d+)$/);
        if (r) {
          for (let i = Number(r[1]); i <= Number(r[2]); i++) out.push('第' + i + '节');
        } else if (/^\d+$/.test(p)) {
          out.push('第' + Number(p) + '节');
        }
      });
    }
    const reNoon = /中午(\d+)/g;
    while ((m = reNoon.exec(s)) !== null) out.push('中午' + Number(m[1]));
    return out;
  }

  function contiguousRuns(nums) {
    const sorted = Array.from(new Set(nums)).sort((a, b) => a - b);
    const runs = [];
    let cur = null;
    sorted.forEach(n => {
      if (cur && n === cur[1] + 1) cur[1] = n;
      else { cur = [n, n]; runs.push(cur); }
    });
    return runs;
  }

  // ---------------- 1. 找到「本学期课表」模块 ----------------
  let moduleId = null;
  try {
    const frames = document.querySelectorAll('iframe, frame');
    for (const f of frames) {
      const src = f.getAttribute('src') || '';
      const m = src.match(/accessModule\.do\?[^"'#]*moduleId=(\d+)/);
      if (m) { moduleId = m[1]; break; }
    }
  } catch (e) { /* ignore */ }

  if (!moduleId) {
    try {
      const r = await fetch('/academic/personal/moduleMenu.do', { method: 'POST', credentials: 'include' });
      const j = await r.json();
      const mods = (j && j.data && j.data.modules) || [];
      const hit = mods.find(x => /本学期课表|学生课表|个人课表/.test(x.moduleName || ''));
      if (hit && hit.moduleId) moduleId = String(hit.moduleId);
    } catch (e) { /* ignore */ }
  }
  if (!moduleId) moduleId = '2000';

  // ---------------- 2. 读取网页上的学年学期选项 ----------------
  const baseHtml = await fetchText('/academic/accessModule.do?moduleId=' + encodeURIComponent(moduleId));
  const baseDoc = parseDoc(baseHtml);

  function readOptions(doc, name) {
    const sel = doc.querySelector('select[name="' + name + '"]');
    if (!sel) return [];
    return Array.from(sel.querySelectorAll('option')).map(o => ({
      value: norm(o.getAttribute('value') || o.value),
      label: norm(o.textContent),
      selected: o.hasAttribute('selected')
    })).filter(o => o.value && o.value !== '-2');
  }
  const yearOpts = readOptions(baseDoc, 'year');
  const termOpts = readOptions(baseDoc, 'term');

  const labels = [];
  const choices = [];
  let defIdx = 0;
  if (yearOpts.length && termOpts.length) {
    const curYear = (yearOpts.find(o => o.selected) || yearOpts[0]).value;
    const curTerm = (termOpts.find(o => o.selected) || termOpts[0]).value;
    const years = yearOpts.slice().sort((a, b) => Number(b.value) - Number(a.value))
      .filter(o => Number(o.value) <= Number(curYear)).slice(0, 3);
    years.forEach(y => termOpts.forEach(t => {
      choices.push({ year: y.value, term: t.value });
      labels.push(y.label + t.label + '学期');
    }));
    defIdx = choices.findIndex(c => c.year === curYear && c.term === curTerm);
    if (defIdx < 0) defIdx = 0;
  }

  let pickedIdx = defIdx;
  if (labels.length > 1) {
    const picked = await B.showSingleSelection('选择要导入的学年学期', JSON.stringify(labels), defIdx);
    if (picked === null || picked === undefined || Number(picked) === -1) {
      try { if (BR && BR.showToast) BR.showToast('已取消导入'); } catch (_) {}
      return;
    }
    if (typeof picked === 'number' && Number.isInteger(picked) && picked >= 0 && picked < labels.length) {
      pickedIdx = picked;
    } else if (typeof picked === 'string') {
      if (labels.indexOf(picked) >= 0) pickedIdx = labels.indexOf(picked);
      else if (/^\d+$/.test(picked) && Number(picked) >= 0 && Number(picked) < labels.length) pickedIdx = Number(picked);
      else throw new Error('学年学期选择无效');
    } else {
      throw new Error('学年学期选择无效');
    }
  }

  const chosen = choices[pickedIdx] || null;
  if (!chosen) throw new Error('未找到可导入的学年学期');

  // ---------------- 3. 作息节次（接口） ----------------
  let sectionList = [];
  try {
    const giHtml = await fetchText('/academic/manager/coursearrange/graphicalBasicInfo.do');
    const gj = JSON.parse(giHtml);
    sectionList = (gj && gj.data && gj.data.sectionBaseList) || [];
  } catch (e) { sectionList = []; }

  const hhmm = t => {
    const m = String(t || '').match(/(\d{1,2}):(\d{2})/);
    if (!m) return '';
    return (m[1].length === 1 ? '0' + m[1] : m[1]) + ':' + m[2];
  };
  const nameToSlot = {};
  const timeSlots = [];
  sectionList.forEach((s, i) => {
    const nm = norm(s.name);
    const st = hhmm(s.stime), et = hhmm(s.etime);
    if (nm && st && et) {
      nameToSlot[nm] = i + 1;
      timeSlots.push({ number: i + 1, startTime: st, endTime: et });
    }
  });

  function tokenToSlot(tok) {
    if (nameToSlot[tok]) return nameToSlot[tok];
    const m = tok.match(/^第(\d+)节$/);
    if (m) {
      const cand = '第' + Number(m[1]) + '节';
      if (nameToSlot[cand]) return nameToSlot[cand];
      const n = Number(m[1]);
      return (n >= 1 && n <= Math.max(timeSlots.length, n)) ? n : 0;
    }
    return 0;
  }

  // ---------------- 4. 读取目标学期完整课表列表页 ----------------
  const listUrl = '/academic/accessModule.do?moduleId=' + encodeURIComponent(moduleId)
    + (chosen ? '&year=' + encodeURIComponent(chosen.year) + '&term=' + encodeURIComponent(chosen.term) : '');
  const listHtml = await fetchText(listUrl);
  const doc = parseDoc(listHtml);

  // 校验服务端实际返回的学期（回显的 select / 按钮链接）
  let actualYear = chosen ? chosen.year : '';
  let actualTerm = chosen ? chosen.term : '';
  const ySel = doc.querySelector('select[name="year"] option[selected]');
  const tSel = doc.querySelector('select[name="term"] option[selected]');
  if (ySel) actualYear = norm(ySel.getAttribute('value') || '');
  if (tSel) actualTerm = norm(tSel.getAttribute('value') || '');

  // 主课程表：表头含「课程号」
  let mainTable = null;
  const tables = Array.from(doc.querySelectorAll('table'));
  for (const tb of tables) {
    const head = norm((tb.querySelector('tr') || { textContent: '' }).textContent || '');
    if (head.indexOf('课程号') >= 0) { mainTable = tb; break; }
  }
  if (!mainTable) throw new Error('未找到课程列表表格（可能登录态失效或课表页结构变化）');

  const headerCells = Array.from(mainTable.querySelectorAll('tr')).find(tr => norm(tr.textContent).indexOf('课程号') >= 0);
  const heads = Array.from(headerCells.children).map(c => norm(c.textContent).replace(/\s+/g, ''));
  const colOf = keys => {
    for (let i = 0; i < heads.length; i++) {
      for (const k of keys) { if (heads[i].indexOf(k) >= 0) return i; }
    }
    return -1;
  };
  const cCode = colOf(['课程号']);
  const cName = colOf(['课程名称']);
  const cTeacher = colOf(['任课教师', '教师']);
  const cTime = colOf(['上课时间']);

  const merged = new Map();
  function addCourse(c) {
    const key = [c.name, c.teacher, c.position, c.day, c.startSection, c.endSection].join('|');
    if (merged.has(key)) {
      const e = merged.get(key);
      const set = new Set(e.weeks.concat(c.weeks));
      e.weeks = Array.from(set).sort((a, b) => a - b);
    } else {
      merged.set(key, c);
    }
  }

  let skippedNoTime = [];
  const dataRows = Array.from(mainTable.querySelectorAll('tr')).filter(tr => {
    if (tr === headerCells) return false;
    const tds = Array.from(tr.children).filter(c => c.tagName === 'TD');
    return tds.length > 3;
  });

  dataRows.forEach(tr => {
    const tds = Array.from(tr.children).filter(c => c.tagName === 'TD');
    const codeCell = cCode >= 0 ? tds[cCode] : tds[0];
    const code = norm(codeCell ? codeCell.textContent : '');
    if (!code) return;

    const nameCell = cName >= 0 ? tds[cName] : tds[2];
    let name = '';
    if (nameCell) {
      const a = nameCell.querySelector('a');
      name = norm(a ? a.textContent : nameCell.textContent);
    }
    if (!name) return;

    let teacher = '';
    const tCell = cTeacher >= 0 ? tds[cTeacher] : tds[3];
    if (tCell) {
      const anchors = Array.from(tCell.querySelectorAll('a')).map(a => norm(a.textContent)).filter(Boolean);
      teacher = anchors.length ? anchors.join('、') : norm(tCell.textContent);
    }

    const timeCell = cTime >= 0 ? tds[cTime] : null;
    if (!timeCell) { skippedNoTime.push(name); return; }

    const innerRows = Array.from(timeCell.querySelectorAll('tr'));
    let got = 0;
    innerRows.forEach(ir => {
      const cells = Array.from(ir.children).filter(c => c.tagName === 'TD');
      if (cells.length < 3) return;
      const weekStr = norm(cells[0].textContent);
      const dayStr = norm(cells[1].textContent);
      const secStr = norm(cells[2].textContent);
      const posStr = cells[3] ? norm(cells[3].textContent) : '';
      const weeks = parseWeeks(weekStr);
      const day = parseDay(dayStr);
      const toks = parseSectionTokens(secStr);
      const slots = toks.map(tokenToSlot).filter(n => n > 0);
      if (!weeks.length || !day || !slots.length) return;
      contiguousRuns(slots).forEach(run => {
        addCourse({
          name: name,
          teacher: teacher,
          position: posStr,
          day: day,
          startSection: run[0],
          endSection: run[1],
          weeks: weeks
        });
        got++;
      });
    });
    if (!got) skippedNoTime.push(name);
  });

  const courses = Array.from(merged.values()).sort((a, b) => {
    if (a.day !== b.day) return a.day - b.day;
    if (a.startSection !== b.startSection) return a.startSection - b.startSection;
    return a.name.localeCompare(b.name, 'zh');
  });

  if (!courses.length) throw new Error('未解析到任何课程节次（学期可能无课或页面结构变化）');

  // ---------------- 5. 保存 ----------------
  const saved = await B.saveImportedCourses(JSON.stringify(courses));
  if (saved === false || saved === null) throw new Error('课程保存失败');

  if (timeSlots.length) {
    const savedSlots = await B.savePresetTimeSlots(JSON.stringify(timeSlots));
    if (savedSlots === false || savedSlots === null) throw new Error('作息保存失败');
  }

  try {
    if (BR && BR.showToast) {
      BR.showToast('已导入 ' + courses.length + ' 条课程安排（' + (actualYear || '') + (actualTerm === '2' ? '秋' : actualTerm === '1' ? '春' : '') + '）');
    }
  } catch (e) { /* 忽略提示失败 */ }
  try { if (BR && BR.notifyTaskCompletion) BR.notifyTaskCompletion(); } catch (e) { /* 忽略桥通知失败 */ }
})();
