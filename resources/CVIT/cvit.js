(async () => {
  let BP = typeof shiguangBridgePromise !== 'undefined' ? shiguangBridgePromise : null;
  if (BP && typeof BP.then === 'function') { try { BP = await BP; } catch (e) { BP = null; } }
  const BD = typeof shiguangBridge !== 'undefined' ? shiguangBridge : null;

  const toast = m => { if (BD && typeof BD.showToast === 'function') { try { BD.showToast(m); } catch (e) {} } };
  const alertBox = async (t, c, ok) => {
    if (BP && typeof BP.showAlert === 'function') { try { return (await BP.showAlert(t, c, ok || '确定')) !== false; } catch (e) {} }
    return true;
  };
  const finish = () => { if (BD && typeof BD.notifyTaskCompletion === 'function') { try { BD.notifyTaskCompletion(); } catch (e) {} } };

  // 同源路径：兼容根路径部署与 webvpn 前缀代理
  const p = location.pathname;
  const idx = p.indexOf('/jwglxt/');
  const CTX = idx > 0 ? p.slice(0, idx) : '';
  const BASE = CTX + '/jwglxt';
  const KB_PAGE = BASE + '/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151&layout=default';
  const KB_API = BASE + '/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151';
  const JC_API = BASE + '/kbcx/xskbcx_cxRjc.html?gnmkdm=N2151';

  const enc = o => Object.keys(o).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(o[k])).join('&');
  const post = (url, data) => fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
    body: enc(data)
  });

  // ---------- 1. 读取页面上的学年/学期选项（动态，不写死） ----------
  function readSelectDom(id) {
    const el = document.getElementById(id);
    if (!el) return null;
    const options = [];
    let def = -1;
    for (let i = 0; i < el.options.length; i++) {
      const o = el.options[i];
      const v = (o.value || '').trim();
      if (!v) continue;
      options.push({ value: v, text: (o.textContent || '').trim() });
      if (o.selected) def = options.length - 1;
    }
    if (!options.length) return null;
    if (def < 0) def = 0;
    return { options, defaultIndex: def, value: (el.value || '').trim() };
  }
  function readSelectHtml(html, id) {
    const re = new RegExp('<select[^>]*id\\s*=\\s*"' + id + '"[^>]*>([\\s\\S]*?)</select>', 'i');
    const m = html.match(re);
    if (!m) return null;
    const options = [];
    let def = -1;
    const optRe = /<option([^>]*)>([\s\S]*?)<\/option>/gi;
    let mm;
    while ((mm = optRe.exec(m[1]))) {
      const attrs = mm[1] || '';
      const vm = attrs.match(/value\s*=\s*"([^"]*)"/i);
      const value = vm ? vm[1].trim() : '';
      if (!value) continue;
      options.push({ value, text: mm[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() });
      if (/selected/i.test(attrs)) def = options.length - 1;
    }
    if (!options.length) return null;
    if (def < 0) def = 0;
    return { options, defaultIndex: def, value: options[def].value };
  }

  async function readTermOptions() {
    let xnm = readSelectDom('xnm');
    let xqm = readSelectDom('xqm');
    if (xnm && xqm) return { xnm, xqm };
    const res = await fetch(KB_PAGE, { credentials: 'include' });
    const html = await res.text();
    xnm = readSelectHtml(html, 'xnm');
    xqm = readSelectHtml(html, 'xqm');
    if (!xnm || !xqm) throw new Error('未能读取学年/学期下拉选项，请先打开「个人课表查询」页面后重试');
    return { xnm, xqm };
  }

  // ---------- 2. 解析周次 / 节次 ----------
  function parseWeeks(zcd) {
    const out = new Set();
    if (!zcd) return [];
    String(zcd).split(/[,，、;；]/).forEach(seg => {
      let s = seg.trim().replace(/第/g, '').replace(/周/g, '');
      if (!s) return;
      let mode = 0;
      if (/单/.test(s)) mode = 1;
      if (/双/.test(s)) mode = 2;
      s = s.replace(/[()（）\s]|单|双/g, '');
      const m = s.match(/^(\d+)\s*[-~—]\s*(\d+)$/);
      if (m) {
        const a = parseInt(m[1], 10), b = parseInt(m[2], 10);
        for (let w = Math.min(a, b); w <= Math.max(a, b); w++) {
          if (w < 1 || w > 30) continue;
          if (mode === 1 && w % 2 === 0) continue;
          if (mode === 2 && w % 2 === 1) continue;
          out.add(w);
        }
      } else if (/^\d+$/.test(s)) {
        const w = parseInt(s, 10);
        if (w >= 1 && w <= 30) out.add(w);
      }
    });
    return Array.from(out).sort((a, b) => a - b);
  }

  function parseSections(it) {
    const raw = String(it.jcs || it.jcor || it.jc || '').replace(/节/g, '');
    let m = raw.match(/(\d+)\s*[-~—]\s*(\d+)/);
    if (m) return { startSection: parseInt(m[1], 10), endSection: parseInt(m[2], 10) };
    m = raw.match(/(\d+)/);
    if (m) { const n = parseInt(m[1], 10); return { startSection: n, endSection: n }; }
    return null;
  }

  // ---------- 3. 整学期课表接口 ----------
  async function fetchKb(xnm, xqm) {
    const res = await post(KB_API, { xnm, xqm, kzlx: 'ck', xsdm: '', kclbdm: '', kclxdm: '' });
    const text = await res.text();
    if (!res.ok) throw new Error('课表接口 HTTP ' + res.status + '：' + text.slice(0, 100));
    try { return JSON.parse(text); } catch (e) { throw new Error('课表接口返回非 JSON：' + text.slice(0, 100)); }
  }

  async function fetchTimeSlots(xnm, xqm, xqhId) {
    const body = { xnm, xqm };
    if (xqhId) body.xqh_id = xqhId;
    const res = await post(JC_API, body);
    let arr;
    try { arr = await res.json(); } catch (e) { return []; }
    if (!Array.isArray(arr)) return [];
    return arr.map(it => ({
      number: parseInt(it.jcmc, 10),
      startTime: String(it.qssj || '').trim(),
      endTime: String(it.jssj || '').trim()
    })).filter(t => t.number > 0 && /^\d{1,2}:\d{2}$/.test(t.startTime) && /^\d{1,2}:\d{2}$/.test(t.endTime))
      .sort((a, b) => a.number - b.number);
  }

  const toMin = t => { const a = String(t).split(':'); return parseInt(a[0], 10) * 60 + parseInt(a[1], 10); };

  // ---------- 4. 主流程 ----------
  try {
    const opts = await readTermOptions();
    const xnmSel = opts.xnm, xqmSel = opts.xqm;

    // 生成学期候选：当前页面选中项放首位（默认），其余按网页选项顺序
    const xnmTextOf = v => { const o = xnmSel.options.find(x => x.value === v); return o ? o.text : v; };
    const xqmTextOf = v => { const o = xqmSel.options.find(x => x.value === v); return o ? o.text : v; };
    const curXnm = xnmSel.value || xnmSel.options[xnmSel.defaultIndex].value;
    const curXqm = xqmSel.value || xqmSel.options[xqmSel.defaultIndex].value;

    const combos = [{ label: xnmTextOf(curXnm) + '学年 第' + xqmTextOf(curXqm) + '学期（当前页面）', xnm: curXnm, xqm: curXqm }];
    const minYear = parseInt(curXnm, 10) - 6;
    xnmSel.options.forEach(y => {
      if (!/^\d{4}$/.test(y.value)) return;
      if (parseInt(y.value, 10) < minYear) return;
      xqmSel.options.forEach(q => {
        if (y.value === curXnm && q.value === curXqm) return;
        combos.push({ label: y.text + '学年 第' + q.text + '学期', xnm: y.value, xqm: q.value });
      });
    });

    let pick = 0;
    if (!BP || typeof BP.showSingleSelection !== 'function') throw new Error('拾光桥未就绪，无法选择学期');
    const labels = combos.map(c => String(c.label));
    const r = await BP.showSingleSelection('选择要导入的学期', JSON.stringify(labels), 0);
    if (r === null || r === undefined || isNaN(Number(r)) || Number(r) < 0) { toast('已取消导入'); return; }
    pick = Number(r);
    if (!Number.isInteger(pick) || pick < 0 || pick >= combos.length) throw new Error('学期选择无效');
    const chosen = combos[pick];
    let xnm = chosen.xnm, xqm = chosen.xqm;
    const termLabel = chosen.label;

    let data = await fetchKb(xnm, xqm);
    // 若接口实际返回的学年学期与请求不一致，按接口实际值重取
    if (data && data.xsxx && data.xsxx.XNM && data.xsxx.XQM && (data.xsxx.XNM !== xnm || data.xsxx.XQM !== xqm)) {
      xnm = data.xsxx.XNM; xqm = data.xsxx.XQM;
      data = await fetchKb(xnm, xqm);
    }
    const kbList = Array.isArray(data.kbList) ? data.kbList : [];
    if (!kbList.length) throw new Error('课表接口未返回课程记录（' + termLabel + '）');

    // 归一化
    const norm = [];
    let skipped = 0;
    kbList.forEach(it => {
      const name = String(it.kcmc || '').trim();
      const teacher = String(it.xm || '').trim();
      const position = String(it.cdmc || it.cdbh || '').trim();
      const day = parseInt(it.xqj, 10);
      const sec = parseSections(it);
      const weeks = parseWeeks(it.zcd);
      if (!name || !(day >= 1 && day <= 7) || !sec || sec.startSection < 1 || sec.endSection < sec.startSection || !weeks.length) { skipped++; return; }
      norm.push({ name, teacher, position, day, startSection: sec.startSection, endSection: sec.endSection, weeks });
    });

    // 合并：相同课名/教师/地点/星期/节次 的记录合并周次
    const map = new Map();
    norm.forEach(c => {
      const key = [c.name, c.teacher, c.position, c.day, c.startSection, c.endSection].join('\u0001');
      if (!map.has(key)) map.set(key, { name: c.name, teacher: c.teacher, position: c.position, day: c.day, startSection: c.startSection, endSection: c.endSection, weeks: c.weeks.slice() });
      else {
        const t = map.get(key);
        t.weeks = Array.from(new Set(t.weeks.concat(c.weeks))).sort((a, b) => a - b);
      }
    });
    const courses = Array.from(map.values()).sort((a, b) => (a.day - b.day) || (a.startSection - b.startSection) || a.name.localeCompare(b.name, 'zh'));
    if (!courses.length) throw new Error('未能解析出有效课程（原始 ' + kbList.length + ' 条）');

    // 作息（节次时间）
    const xqhId = (kbList[0] && kbList[0].xqh_id) || '';
    let timeSlots = [];
    try { timeSlots = await fetchTimeSlots(xnm, xqm, xqhId); } catch (e) { timeSlots = []; }

    // 保存课程
    if (!BP || typeof BP.saveImportedCourses !== 'function') throw new Error('拾光桥未就绪');
    const saved = await BP.saveImportedCourses(JSON.stringify(courses));
    if (saved === false || saved === 'false' || saved === null) throw new Error('课程保存失败');

    // 学期配置：单节时长取实际节次表的众数
    const cfg = {};
    const durs = timeSlots.map(t => toMin(t.endTime) - toMin(t.startTime)).filter(d => d > 0);
    if (durs.length) {
      const cnt = {};
      durs.forEach(d => { cnt[d] = (cnt[d] || 0) + 1; });
      const keys = Object.keys(cnt).map(Number).sort((a, b) => cnt[b] - cnt[a]);
      if (keys.length && (keys.length === 1 || cnt[keys[0]] > cnt[keys[1]])) cfg.defaultClassDuration = keys[0];
    }
    if (Object.keys(cfg).length) {
      if (typeof BP.saveCourseConfig !== 'function') throw new Error('拾光桥不支持配置保存');
      const savedConfig = await BP.saveCourseConfig(JSON.stringify(cfg));
      if (savedConfig === false || savedConfig === 'false' || savedConfig === null) throw new Error('学期配置保存失败');
    }

    // 节次作息
    if (timeSlots.length) {
      if (typeof BP.savePresetTimeSlots !== 'function') throw new Error('拾光桥不支持作息保存');
      const savedSlots = await BP.savePresetTimeSlots(JSON.stringify(timeSlots));
      if (savedSlots === false || savedSlots === 'false' || savedSlots === null) throw new Error('作息保存失败');
    }

    const names = new Set(courses.map(c => c.name)).size;
    toast('已导入 ' + courses.length + ' 条安排 / ' + names + ' 门课程（' + termLabel + '）' + (skipped ? '，跳过 ' + skipped + ' 条异常记录' : ''));
    finish();
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    await alertBox('导入失败', msg, '知道了');
    toast('导入失败：' + msg);
    throw e;
  }
})();
