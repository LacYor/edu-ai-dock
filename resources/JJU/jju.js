// 九江学院（正方 jwglxt 教务）整学期课表适配器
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

  const KB_URL = location.origin + '/jwglxt/kbcx/xskbcx_cxXsKb.html?gnmkdm=N2151';
  const XQM_TO_NO = { '3': '1', '12': '2', '16': '3' };

  async function postKb(xnm, xqm) {
    let res;
    try {
      res = await fetch(KB_URL, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: 'xnm=' + encodeURIComponent(xnm || '') + '&xqm=' + encodeURIComponent(xqm || '')
      });
    } catch (e) {
      throw new Error('无法连接教务系统，请确认已登录并稍后重试');
    }
    if (!res.ok) throw new Error('接口请求失败（HTTP ' + res.status + '）');
    const txt = await res.text();
    try {
      return JSON.parse(txt.replace(/^\uFEFF/, ''));
    } catch (e) {
      throw new Error('课表接口返回异常，请重新登录教务系统');
    }
  }

  function pageTermInfo() {
    try {
      const t = (document.body && document.body.innerText) ? document.body.innerText : '';
      const m = t.match(/(\d{4})\s*-\s*(\d{4})\s*学年\s*第?\s*([1-3])\s*学期/);
      if (m) return { xnmc: m[1] + '-' + m[2], xnm: m[1], no: m[3] };
    } catch (e) {}
    return null;
  }

  function readOptions(sel) {
    if (!sel) return [];
    let os = sel.options;
    if (!os) {
      try { os = sel.querySelectorAll('option'); } catch (e) { os = []; }
    }
    return Array.prototype.slice.call(os || []).map(function (o) {
      return {
        v: String(o.value != null ? o.value : '').trim(),
        t: String(o.textContent != null ? o.textContent : (o.text != null ? o.text : '')).trim(),
        s: !!o.selected
      };
    }).filter(function (o) { return o.v && o.v !== '00' && !/^-{2,}/.test(o.t); });
  }

  // 学年学期选项：优先解析课表页下拉框，取不到时按学生信息或页面文本兜底
  async function fetchAcademicOptions() {
    let opts = [];
    let current = 0;
    try {
      const r = await fetch(KB_URL, { credentials: 'same-origin' });
      if (r.ok) {
        const html = await r.text();
        if (/<select/i.test(html)) {
          const doc = new DOMParser().parseFromString(html, 'text/html');
          const xnList = readOptions(doc.querySelector('#xnm'));
          const xqList = readOptions(doc.querySelector('#xqm'));
          if (xnList.length && xqList.length) {
            xnList.forEach(function (a) {
              xqList.forEach(function (b) {
                opts.push({ xnm: a.v, xqm: b.v, label: a.t + ' ' + b.t });
              });
            });
            let curN = '';
            let curQ = '';
            for (let i = 0; i < xnList.length; i++) if (xnList[i].s) { curN = xnList[i].v; break; }
            for (let i = 0; i < xqList.length; i++) if (xqList[i].s) { curQ = xqList[i].v; break; }
            if (!curN) curN = xnList[0].v;
            if (!curQ) curQ = xqList[0].v;
            const i = opts.findIndex(function (o) { return o.xnm === curN && o.xqm === curQ; });
            if (i >= 0) current = i;
          }
        }
      }
    } catch (e) {}

    if (!opts.length) {
      const info = pageTermInfo();
      let xnm = info ? info.xnm : '';
      let xnmc = info ? info.xnmc : '';
      let curNo = info ? info.no : '';
      if (!xnm) {
        const cur = await postKb('', '');
        const xsxx = (cur && cur.xsxx) || {};
        xnm = xsxx.XNM || '';
        xnmc = xsxx.XNMC || xnm;
        curNo = xsxx.XQMMC || XQM_TO_NO[xsxx.XQM] || '';
      }
      if (!xnm) throw new Error('未能读取学年学期信息，请重新登录教务系统');
      opts = ['3', '12'].map(function (v) {
        return { xnm: xnm, xqm: v, label: (xnmc || xnm) + '学年 第' + XQM_TO_NO[v] + '学期' };
      });
      const i = opts.findIndex(function (o) { return XQM_TO_NO[o.xqm] === String(curNo); });
      current = i >= 0 ? i : 0;
    }
    return { opts: opts, current: current };
  }

  function parseWeeks(zcd) {
    const out = new Set();
    if (!zcd) return [];
    String(zcd).split(/[,，、;；]/).forEach(function (part) {
      const seg = String(part).trim();
      if (!seg) return;
      const odd = seg.indexOf('单') >= 0;
      const even = seg.indexOf('双') >= 0;
      const s = seg.replace(/第/g, '').replace(/[周（）()单双\s]/g, '');
      if (!s) return;
      const m = s.match(/(\d+)\s*(?:[-~—至]\s*(\d+))?/);
      if (!m) return;
      let a = parseInt(m[1], 10);
      let b = m[2] ? parseInt(m[2], 10) : a;
      if (a > b) { const t = a; a = b; b = t; }
      for (let w = Math.max(1, a); w <= b && w <= 30; w++) {
        if (odd && w % 2 === 0) continue;
        if (even && w % 2 === 1) continue;
        out.add(w);
      }
    });
    return Array.from(out).sort(function (a, b) { return a - b; });
  }

  function parseSections(item) {
    const raw = String(item.jcs || item.jc || item.jcor || '');
    const s = raw.replace(/第/g, '').replace(/节/g, '').trim();
    if (!s) return null;
    const parts = s.split(/[,，;；、]/);
    let lo = 0;
    let hi = 0;
    let found = false;
    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i].trim();
      if (!seg) continue;
      const m = seg.match(/^(\d+)(?:\s*[-~—至]\s*(\d+))?$/);
      if (!m) continue;
      const a = parseInt(m[1], 10);
      const b = m[2] ? parseInt(m[2], 10) : a;
      const s0 = Math.min(a, b);
      const e0 = Math.max(a, b);
      if (!found) {
        lo = s0;
        hi = e0;
        found = true;
      } else {
        if (s0 < lo) lo = s0;
        if (e0 > hi) hi = e0;
      }
    }
    return found ? { startSection: lo, endSection: hi } : null;
  }

  function normalizeCourses(kbList) {
    const raw = [];
    let bad = 0;
    (Array.isArray(kbList) ? kbList : []).forEach(function (it) {
      if (!it) { bad++; return; }
      const name = String(it.kcmc || '').trim();
      const day = Number(it.xqj);
      const sec = parseSections(it);
      const weeks = parseWeeks(it.zcd);
      if (!name || !(day >= 1 && day <= 7) || !sec ||
          !(sec.startSection >= 1 && sec.endSection >= sec.startSection && sec.endSection <= 20) ||
          !weeks.length) { bad++; return; }
      raw.push({
        name: name,
        teacher: String(it.xm || '').trim(),
        position: String(it.cdmc || it.lh || '').trim(),
        day: day,
        startSection: sec.startSection,
        endSection: sec.endSection,
        weeks: weeks
      });
    });

    // 同课同周次下相邻节次合并
    const groups = new Map();
    raw.forEach(function (c) {
      const k = [c.name, c.teacher, c.position, c.day, c.weeks.join(',')].join('|');
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(c);
    });
    const step1 = [];
    groups.forEach(function (arr) {
      arr.sort(function (a, b) { return a.startSection - b.startSection || a.endSection - b.endSection; });
      let cur = null;
      arr.forEach(function (c) {
        if (cur && c.startSection <= cur.endSection + 1) cur.endSection = Math.max(cur.endSection, c.endSection);
        else {
          cur = {
            name: c.name, teacher: c.teacher, position: c.position, day: c.day,
            startSection: c.startSection, endSection: c.endSection, weeks: c.weeks.slice()
          };
          step1.push(cur);
        }
      });
    });

    // 同课同节次合并周次
    const map2 = new Map();
    step1.forEach(function (c) {
      const k = [c.name, c.teacher, c.position, c.day, c.startSection, c.endSection].join('|');
      if (!map2.has(k)) {
        map2.set(k, {
          name: c.name, teacher: c.teacher, position: c.position, day: c.day,
          startSection: c.startSection, endSection: c.endSection, weeks: new Set(c.weeks)
        });
      } else {
        const t = map2.get(k);
        c.weeks.forEach(function (w) { t.weeks.add(w); });
      }
    });

    const out = [];
    map2.forEach(function (c) {
      out.push({
        name: c.name, teacher: c.teacher, position: c.position, day: c.day,
        startSection: c.startSection, endSection: c.endSection,
        weeks: Array.from(c.weeks).sort(function (a, b) { return a - b; })
      });
    });
    out.sort(function (a, b) {
      return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name);
    });
    return { courses: out, bad: bad };
  }

  // 从页面文本里找学期起止日期（找不到就不保存学期配置）
  function findCalendar(xnmc, xqmmc) {
    try {
      const text = (document.body && document.body.innerText) ? document.body.innerText : '';
      if (!text) return null;
      const re = /(\d{4})\s*-\s*(\d{4})\s*学年\s*第?\s*([1-3])\s*学期\s*[（(]?\s*(\d{4}-\d{2}-\d{2})\s*至\s*(\d{4}-\d{2}-\d{2})/g;
      let m;
      while ((m = re.exec(text)) !== null) {
        if (xnmc && (m[1] + '-' + m[2]) !== String(xnmc).trim()) continue;
        if (xqmmc && String(m[3]) !== String(xqmmc).trim()) continue;
        return { start: m[4], end: m[5] };
      }
    } catch (e) {}
    return null;
  }

  async function runImportFlow() {
    toast('正在读取课表…');
    const res0 = await fetchAcademicOptions();
    const opts = res0.opts || [];
    if (!opts.length) throw new Error('未取到学年学期选项');
    const labels = opts.map(function (o) { return o.label; });
    const idx = await select('选择学年学期', labels, res0.current);
    if (idx === null) { toast('已取消，未导入'); return; }
    const term = opts[idx];

    const data = await postKb(term.xnm, term.xqm);
    const kbList = data && Array.isArray(data.kbList) ? data.kbList : [];
    if (!kbList.length) throw new Error('该学期未查到课程（' + term.label + '）');
    const xsxx = data.xsxx || {};

    const res = normalizeCourses(kbList);
    if (!res.courses.length) throw new Error('课表数据解析失败（跳过 ' + res.bad + ' 条异常）');

    const cfg = {};
    const cal = findCalendar(xsxx.XNMC || term.xnm, xsxx.XQMMC || XQM_TO_NO[term.xqm] || '');
    if (cal) {
      cfg.semesterStartDate = cal.start;
      const days = Math.round((new Date(cal.end + 'T00:00:00') - new Date(cal.start + 'T00:00:00')) / 86400000) + 1;
      const totalWeeks = Math.round(days / 7);
      if (totalWeeks > 0 && totalWeeks <= 30) cfg.semesterTotalWeeks = totalWeeks;
    }

    let tip = '学期：' + term.label + '，课程 ' + res.courses.length + ' 条';
    if (res.bad) tip += '，跳过 ' + res.bad + ' 条信息不全';
    if (cfg.semesterStartDate) {
      tip += '，第 1 周从 ' + cfg.semesterStartDate + ' 开始';
      if (cfg.semesterTotalWeeks) tip += '，共 ' + cfg.semesterTotalWeeks + ' 周';
    }
    const ok = await alert('确认导入', tip + '。是否继续？', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await save('saveImportedCourses', res.courses, '课程');

    let configFailed = false;
    if (Object.keys(cfg).length) {
      try {
        await save('saveCourseConfig', cfg, '学期配置');
      } catch (e) { configFailed = true; }
    }

    toast('已导入 ' + res.courses.length + ' 条课程（' + term.label + '）' +
      (res.bad ? '，跳过 ' + res.bad + ' 条异常' : '') +
      (configFailed ? '（学期配置未保存）' : ''));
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
