(async () => {
  const toast = (msg) => { try { if (window.shiguangBridge && typeof window.shiguangBridge.showToast === 'function') window.shiguangBridge.showToast(msg); } catch (_) {} };
  // 烟台教育集团强智教务（/ytkjxy_jsxsd）：学期理论课表整学期 HTML + 大节作息
  const seg = location.pathname.split('/').filter(Boolean)[0] || '';
  const PAGE_CTX = document.getElementById('PageContext');
  const base = PAGE_CTX && PAGE_CTX.value ? PAGE_CTX.value.replace(/\/$/, '') : '/' + seg;

  async function getHTML(url) {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error('请求失败 ' + res.status + ' ' + url);
    const buf = await res.arrayBuffer();
    try { return new TextDecoder('utf-8').decode(buf); }
    catch (e) { return await res.text(); }
  }

  const LIST_URL = base + '/xskb/xskb_list.do';

  // 1. 读取学期/时间模式选项与当前学期整学期课表
  const firstText = await getHTML(LIST_URL);
  const firstDoc = new DOMParser().parseFromString(firstText, 'text/html');

  const termSel = firstDoc.getElementById('xnxq01id');
  const values = termSel ? Array.from(termSel.options).map(o => o.value) : [];
  const labels = termSel ? Array.from(termSel.options).map(o => (o.textContent || '').trim()) : [];
  if (!values.length) throw new Error('未读取到学年学期选项，请先在页面打开“学期理论课表”');

  const selIdx = termSel.options.selectedIndex >= 0 ? termSel.options.selectedIndex : 0;
  const msSel = firstDoc.getElementById('kbjcmsid');
  const msValue = msSel && msSel.options.length ? msSel.value : '3D61C36174274CA38474BFC85714EF1D';

  let term = values[selIdx] || values[0];
  const pick = await shiguangBridgePromise.showSingleSelection(
    '选择要导入的学年学期', JSON.stringify(labels), selIdx
  );
  if (pick === null || pick === undefined || Number(pick) === -1) { toast('已取消导入'); return; }
  if (typeof pick === 'number' && labels[pick] !== undefined) term = values[pick];
  else if (typeof pick === 'string' && pick !== '') {
    let i = values.indexOf(pick);
    if (i < 0) i = labels.indexOf(pick);
    if (i < 0 && /^\d+$/.test(pick) && labels[Number(pick)] !== undefined) i = Number(pick);
    if (i < 0) throw new Error('学期选择无效');
    term = values[i];
  } else {
    throw new Error('学期选择无效');
  }

  let doc = firstDoc;
  if (term !== values[selIdx]) {
    const url = LIST_URL + '?xnxq01id=' + encodeURIComponent(term) + '&zc=&kbjcmsid=' + encodeURIComponent(msValue);
    doc = new DOMParser().parseFromString(await getHTML(url), 'text/html');
  }

  const table = doc.getElementById('kbtable');
  if (!table) throw new Error('课表页面结构不符合预期（缺少 kbtable）');

  // 2. 解析
  function parseWeeks(text) {
    const seg = String(text || '').split('(周')[0];
    const out = new Set();
    seg.split(/[,，]/).forEach(part => {
      part = part.trim();
      const m = part.match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) { for (let i = Number(m[1]); i <= Number(m[2]); i++) out.add(i); }
      else if (/^\d+$/.test(part)) out.add(Number(part));
    });
    return Array.from(out).sort((a, b) => a - b);
  }

  function parseCellBlocks(div) {
    const blocks = [];
    let cur = { name: '', teacher: '', weekText: '', room: '' };
    const push = () => {
      cur.name = cur.name.replace(/\s+/g, ' ').trim();
      if (cur.name || cur.weekText) blocks.push(cur);
      cur = { name: '', teacher: '', weekText: '', room: '' };
    };
    Array.from(div.childNodes).forEach(node => {
      if (node.nodeType === 3) {
        const t = (node.textContent || '').replace(/\u00a0/g, ' ').trim();
        if (!t) return;
        if (/^-{3,}$/.test(t)) push();
        else cur.name += t;
      } else if (node.nodeType === 1) {
        if (node.tagName === 'FONT') {
          const title = node.getAttribute('title') || '';
          const v = (node.textContent || '').replace(/\u00a0/g, ' ').trim();
          if (!v) return;
          if (title.indexOf('老师') === 0) cur.teacher = v;
          else if (title.indexOf('周次') === 0) cur.weekText = v;
          else if (title === '教室') cur.room = v;
          else cur.name += v;
        } else if (node.tagName !== 'BR') {
          const t = (node.textContent || '').trim();
          if (t) cur.name += t;
        }
      }
    });
    push();
    return blocks;
  }

  function blocksOf(td) {
    const divs = Array.from(td.querySelectorAll('div.kbcontent, div.kbcontent1'));
    let best = [];
    divs.forEach(d => {
      const blocks = parseCellBlocks(d);
      const score = blocks.reduce((s, b) => s + b.name.length + (b.teacher ? 1 : 0) + (b.weekText ? 1 : 0), 0);
      const bestScore = best.reduce((s, b) => s + b.name.length + (b.teacher ? 1 : 0) + (b.weekText ? 1 : 0), 0);
      if (score > bestScore) best = blocks;
    });
    return best;
  }

  const courses = [];
  let rowIdx = 0;
  const rows = Array.from(table.rows);
  rows.forEach(row => {
    const cells = Array.from(row.cells);
    const th = cells.find(c => c.tagName === 'TH');
    const tds = cells.filter(c => c.tagName === 'TD');
    if (!th || tds.length !== 7) return; // 表头 / 备注行
    const headText = (th.textContent || '').replace(/\s+/g, ' ');
    const tm = headText.match(/(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/);
    const startSection = rowIdx * 2 + 1;
    const endSection = rowIdx * 2 + 2;
    rowIdx++;

    tds.forEach((td, i) => {
      const blocks = blocksOf(td);
      blocks.forEach(b => {
        if (!b.name) return;
        const weeks = parseWeeks(b.weekText);
        const secMatch = (b.weekText || '').match(/\[(\d+)-(\d+)节\]/);
        const s = secMatch ? Number(secMatch[1]) : startSection;
        const e = secMatch ? Number(secMatch[2]) : endSection;
        if (!tm) return;
        const c = {
          name: b.name,
          teacher: b.teacher || '',
          position: b.room || '',
          day: i + 1,
          weeks: weeks.length ? weeks : [],
          isCustomTime: true,
          customStartTime: tm[1],
          customEndTime: tm[2],
          _s: s,
          _e: e
        };
        if (!c.weeks.length) return;
        courses.push(c);
      });
    });
  });

  if (!courses.length) throw new Error('未解析到任何课程，学期 ' + term + ' 可能无课表数据');

  // 3. 合并同名同时段同教室同教师的记录
  const merged = new Map();
  courses.forEach(c => {
    const key = [c.name, c.teacher, c.position, c.day, c._s, c._e].join('|');
    if (!merged.has(key)) {
      merged.set(key, Object.assign({}, c, { weeks: c.weeks.slice() }));
    } else {
      const t = merged.get(key);
      const set = new Set(t.weeks.concat(c.weeks));
      t.weeks = Array.from(set).sort((a, b) => a - b);
    }
  });

  const result = Array.from(merged.values())
    .sort((a, b) => a.day - b.day || a._s - b._s || a.name.localeCompare(b.name, 'zh'))
    .map(c => ({
      name: c.name,
      teacher: c.teacher,
      position: c.position,
      day: c.day,
      weeks: c.weeks,
      isCustomTime: true,
      customStartTime: c.customStartTime,
      customEndTime: c.customEndTime
    }));

  const saved = await shiguangBridgePromise.saveImportedCourses(JSON.stringify(result));
  if (saved === false || saved === null) throw new Error('课程保存失败');

  toast('已导入 ' + result.length + ' 门课程');
  shiguangBridge.notifyTaskCompletion();
})();