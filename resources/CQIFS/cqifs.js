// 重庆外语外事学院（强智 jsxsd，学期理论课表）整学期课表适配
(async function main() {
  const BP = typeof shiguangBridgePromise === 'undefined' ? null : await shiguangBridgePromise;
  const BD = typeof shiguangBridge !== 'undefined' ? shiguangBridge : null;

  // 同步桥只用来提示与结束任务，必须判空
  function toast(msg) {
    if (!BD || typeof BD.showToast !== 'function') return;
    try { BD.showToast(msg); } catch (e) {}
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
    if (picked === null || picked === undefined) return null;
    const n = Number(picked);
    if (!isFinite(n) || n < 0) return null;
    return n < labels.length ? n : def;
  }

  // 保存失败一律抛错，避免误报导入成功
  function ensure(result, label) {
    if (result === false || result === 'false' || result === null) throw new Error(label + '失败');
  }

  async function saveCourses(courses) {
    if (!BP || typeof BP.saveImportedCourses !== 'function') throw new Error('桥未就绪，请重试');
    ensure(await BP.saveImportedCourses(JSON.stringify(courses)), '课程保存');
  }

  async function saveConfig(cfg) {
    if (!BP || typeof BP.saveCourseConfig !== 'function') throw new Error('桥未就绪，请重试');
    ensure(await BP.saveCourseConfig(JSON.stringify(cfg)), '课表配置保存');
  }

  async function saveTimeSlots(slots) {
    if (!BP || typeof BP.savePresetTimeSlots !== 'function') throw new Error('桥未就绪，请重试');
    ensure(await BP.savePresetTimeSlots(JSON.stringify(slots)), '作息时间保存');
  }

  function finish() {
    if (!BD || typeof BD.notifyTaskCompletion !== 'function') return;
    try { BD.notifyTaskCompletion(); } catch (e) {}
  }

  const BASE = location.origin + '/cqwywsxy_jsxsd';
  const LIST_URL = BASE + '/xskb/xskb_list.do';

  function encodeForm(params) {
    return Object.keys(params || {}).map(function (k) {
      const v = params[k] == null ? '' : params[k];
      return encodeURIComponent(k) + '=' + encodeURIComponent(String(v));
    }).join('&');
  }

  function toMin(t) {
    const p = String(t || '').split(':');
    return Number(p[0] || 0) * 60 + Number(p[1] || 0);
  }

  function toHHMM(m) {
    const h = Math.floor(m / 60);
    const mm = m % 60;
    return (h < 10 ? '0' + h : String(h)) + ':' + (mm < 10 ? '0' + mm : String(mm));
  }

  // 中文数字转节次，如「一二」->[1,2]，「十一十二」->[11,12]，「十三」->[13]
  function cnToNums(s) {
    const map = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
    const out = [];
    let i = 0;
    while (i < s.length) {
      if (s[i] === '十') {
        if (i + 1 < s.length && map[s[i + 1]] !== undefined) {
          out.push(10 + map[s[i + 1]]);
          i += 2;
        } else {
          out.push(10);
          i++;
        }
      } else if (map[s[i]] !== undefined) {
        out.push(map[s[i]]);
        i++;
      } else {
        i++;
      }
    }
    return out;
  }

  // 展开周次，范围限定 1-30
  function expandWeeks(spec, oddEven) {
    const set = new Set();
    const text = String(spec || '').replace(/\[[^\]]*\]/g, '');
    text.split(/[,，、]/).forEach(function (seg) {
      const s = seg.trim().replace(/[第周（）()\s]/g, '');
      if (!s) return;
      const m = s.match(/^(\d+)\s*[-—~至]\s*(\d+)$/);
      if (m) {
        let a = parseInt(m[1], 10);
        let b = parseInt(m[2], 10);
        if (b < a) { const t = a; a = b; b = t; }
        for (let w = Math.max(1, a); w <= b && w <= 30; w++) set.add(w);
      } else if (/^\d+$/.test(s)) {
        const n = parseInt(s, 10);
        if (n >= 1 && n <= 30) set.add(n);
      }
    });
    let arr = Array.from(set);
    if (oddEven === '单') arr = arr.filter(function (w) { return w % 2 === 1; });
    if (oddEven === '双') arr = arr.filter(function (w) { return w % 2 === 0; });
    return arr.sort(function (a, b) { return a - b; });
  }

  function selectedTerm(doc) {
    const s = doc.querySelector('#xnxq01id');
    if (!s || !s.options || !s.options.length) return null;
    const o = s.options[s.selectedIndex] || s.querySelector('option[selected]');
    return o ? String(o.value || '').trim() : null;
  }

  async function fetchAcademicOptions() {
    const res = await fetch(LIST_URL, { credentials: 'include' });
    if (!res.ok) throw new Error('打开课表查询页失败（HTTP ' + res.status + '），请重新登录教务系统');
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const termSel = doc.querySelector('#xnxq01id');
    if (!termSel || !termSel.options || !termSel.options.length) {
      throw new Error('未找到学年学期下拉框，请确认已登录教务系统');
    }
    const all = Array.prototype.slice.call(termSel.querySelectorAll('option'));
    const texts = [];
    const values = [];
    all.forEach(function (o) {
      const v = String(o.value || '').trim();
      const t = String(o.textContent || '').trim();
      if (!v || !t) return;
      values.push(v);
      texts.push(t);
    });
    if (!texts.length) throw new Error('学年学期列表为空');
    const curVal = selectedTerm(doc);
    let defIdx = values.indexOf(curVal);
    if (defIdx < 0) defIdx = 0;
    const kbSel = doc.querySelector('#kbjcmsid');
    return {
      texts: texts,
      values: values,
      defIdx: defIdx,
      kbjcmsid: kbSel ? String(kbSel.value || '') : ''
    };
  }

  async function chooseSemester() {
    const info = await fetchAcademicOptions();
    const idx = await select('选择学年学期', info.texts, info.defIdx);
    if (idx === null) return null;
    if (!info.values[idx]) throw new Error('学年学期选择无效');
    return { value: info.values[idx], text: info.texts[idx], kbjcmsid: info.kbjcmsid };
  }

  // 拉整学期课表（zc 留空 = 全部周次），并确认学期切换已生效
  async function fetchSemesterDoc(sem) {
    const body = encodeForm({
      xnxq01id: sem.value,
      zc: '',
      demo: '',
      kbjcmsid: sem.kbjcmsid,
      sfFD: '1'
    });
    const res = await fetch(LIST_URL, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: body
    });
    if (!res.ok) throw new Error('请求课表失败（HTTP ' + res.status + '）');
    let doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    if (selectedTerm(doc) === sem.value) return doc;

    const url = LIST_URL + '?xnxq01id=' + encodeURIComponent(sem.value) +
      '&zc=&kbjcmsid=' + encodeURIComponent(sem.kbjcmsid);
    const res2 = await fetch(url, { credentials: 'include' });
    if (!res2.ok) throw new Error('请求课表失败（HTTP ' + res2.status + '）');
    doc = new DOMParser().parseFromString(await res2.text(), 'text/html');
    if (selectedTerm(doc) !== sem.value) {
      throw new Error('学年学期切换未生效，未获取到该学期课表');
    }
    return doc;
  }

  function parseCourses(doc) {
    const table = doc.querySelector('#kbtable');
    if (!table) throw new Error('课表页没有 kbtable，接口结构可能已变');

    const raw = [];
    const rowSlots = [];
    const rows = Array.prototype.slice.call(table.querySelectorAll('tr'));

    rows.forEach(function (tr) {
      const th = tr.querySelector('th');
      if (!th) return;
      const thText = String(th.textContent || '').replace(/\s+/g, '');
      const cnM = thText.match(/第(.+?)节/);
      if (!cnM) return;
      const nums = cnToNums(cnM[1]);
      if (!nums.length) return;
      const rowStart = nums[0];
      const rowEnd = nums[nums.length - 1];
      if (!(rowStart >= 1 && rowStart <= 20 && rowEnd >= rowStart && rowEnd <= 20)) return;

      const timeM = thText.match(/(\d{1,2}:\d{2})-(\d{1,2}:\d{2})/);
      if (timeM) {
        rowSlots.push({ start: rowStart, end: rowEnd, t0: timeM[1], t1: timeM[2] });
      }

      const tds = Array.prototype.slice.call(tr.querySelectorAll('td'));
      tds.forEach(function (td, di) {
        const day = di + 1;
        if (day > 7) return;
        const clean = function (h) {
          return String(h || '').replace(/&nbsp;/g, '').replace(/\u00a0/g, '').trim();
        };
        const pickDivs = function (sel) {
          return Array.prototype.slice.call(td.querySelectorAll(sel))
            .filter(function (d) { return String(d.className || '').indexOf('sykb') < 0; })
            .map(function (d) { return d.innerHTML; })
            .filter(function (h) { return clean(h); });
        };

        let blocks = pickDivs('div.kbcontent');
        if (!blocks.length) blocks = pickDivs('div.kbcontent1');

        blocks.forEach(function (block) {
          String(block || '').split(/-{5,}/).forEach(function (chunk) {
            if (!clean(chunk)) return;
            const frag = new DOMParser().parseFromString('<div>' + chunk + '</div>', 'text/html');
            const root = frag.body.firstChild;
            if (!root) return;

            let name = '';
            for (let i = 0; i < root.childNodes.length; i++) {
              const n = root.childNodes[i];
              if (n.nodeType === 3) {
                const t = String(n.textContent || '').replace(/\u00a0/g, ' ').trim();
                if (t) { name = t; break; }
              }
            }
            name = name.replace(/^\*+/, '').trim();
            if (!name) return;

            const getF = function (title) {
              const f = root.querySelector("font[title='" + title + "']");
              return f ? String(f.textContent || '').trim() : '';
            };
            const teacher = getF('老师');
            const wkRaw = getF('周次(节次)');
            const position = getF('教室');

            let weeksSpec = wkRaw;
            let oddEven = '';
            let secStr = '';
            if (wkRaw) {
              const b1 = wkRaw.indexOf('(');
              const b2 = b1 >= 0 ? wkRaw.indexOf(')', b1) : -1;
              weeksSpec = b1 > 0 ? wkRaw.slice(0, b1) : wkRaw;
              const inside = (b1 >= 0 && b2 > b1) ? wkRaw.slice(b1 + 1, b2) : '';
              if (inside.indexOf('单') >= 0) oddEven = '单';
              else if (inside.indexOf('双') >= 0) oddEven = '双';
              const sm = wkRaw.match(/\[([\d\-]+)节\]/);
              if (sm) secStr = sm[1];
            }

            let startSection = rowStart;
            let endSection = rowEnd;
            if (secStr) {
              const parts = secStr.split('-').map(function (x) { return parseInt(x, 10); })
                .filter(function (n) { return !isNaN(n); });
              if (parts.length) {
                startSection = Math.min.apply(null, parts);
                endSection = Math.max.apply(null, parts);
              }
            }

            raw.push({
              name: name,
              teacher: teacher,
              position: position,
              day: day,
              startSection: startSection,
              endSection: endSection,
              weeks: expandWeeks(weeksSpec, oddEven)
            });
          });
        });
      });
    });

    return { raw: raw, rowSlots: rowSlots };
  }

  // 两阶段合并：先同课同周次合并相邻节次，再同课同节次合并周次
  function normalize(list) {
    const good = [];
    let bad = 0;
    (Array.isArray(list) ? list : []).forEach(function (c) {
      if (!c) { bad++; return; }
      const weeks = Array.from(new Set(c.weeks || []))
        .filter(function (w) { return w >= 1 && w <= 30; })
        .sort(function (a, b) { return a - b; });
      if (!c.name || !(c.day >= 1 && c.day <= 7) ||
          !(c.startSection >= 1 && c.startSection <= 20) ||
          !(c.endSection >= c.startSection && c.endSection <= 20) ||
          !weeks.length) {
        bad++;
        return;
      }
      good.push({
        name: c.name,
        teacher: c.teacher || '',
        position: c.position || '',
        day: c.day,
        startSection: c.startSection,
        endSection: c.endSection,
        weeks: weeks
      });
    });

    const g1 = new Map();
    good.forEach(function (c) {
      const key = [c.name, c.teacher, c.position, c.day, c.weeks.join(',')].join('|');
      if (!g1.has(key)) g1.set(key, []);
      g1.get(key).push(c);
    });
    const step1 = [];
    g1.forEach(function (arr) {
      arr.sort(function (a, b) { return a.startSection - b.startSection; });
      let cur = null;
      arr.forEach(function (c) {
        if (cur && c.startSection <= cur.endSection + 1) {
          cur.endSection = Math.max(cur.endSection, c.endSection);
        } else {
          if (cur) step1.push(cur);
          cur = Object.assign({}, c, { weeks: c.weeks.slice() });
        }
      });
      if (cur) step1.push(cur);
    });

    const g2 = new Map();
    step1.forEach(function (c) {
      const key = [c.name, c.teacher, c.position, c.day, c.startSection, c.endSection].join('|');
      if (!g2.has(key)) {
        g2.set(key, Object.assign({}, c, { weeks: new Set(c.weeks) }));
      } else {
        const tgt = g2.get(key);
        c.weeks.forEach(function (w) { tgt.weeks.add(w); });
      }
    });
    const courses = Array.from(g2.values()).map(function (c) {
      return Object.assign({}, c, {
        weeks: Array.from(c.weeks).sort(function (a, b) { return a - b; })
      });
    });
    courses.sort(function (a, b) {
      return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name);
    });
    return { courses: courses, bad: bad };
  }

  // 作息：课表行 th 给出两节合并时段，按单节 45 分钟推出单节起止时间
  function buildTimeSlots(rowSlots) {
    const slots = [];
    rowSlots.forEach(function (r) {
      const n = r.end - r.start + 1;
      const t0 = toMin(r.t0);
      const t1 = toMin(r.t1);
      if (!(t1 > t0)) return;
      if (n === 1) {
        slots.push({ number: r.start, startTime: toHHMM(t0), endTime: toHHMM(t1) });
        return;
      }
      const lesson = 45;
      const brk = (t1 - t0 - lesson * n) / (n - 1);
      if (!(brk >= 0) || Math.abs(brk - Math.round(brk)) > 0.001) return;
      let cur = t0;
      for (let i = 0; i < n; i++) {
        const num = r.start + i;
        if (num >= 1 && num <= 20) {
          slots.push({ number: num, startTime: toHHMM(cur), endTime: toHHMM(cur + lesson) });
        }
        cur += lesson + brk;
      }
    });
    slots.sort(function (a, b) { return a.number - b.number; });
    const out = [];
    const seen = new Set();
    slots.forEach(function (s) {
      if (seen.has(s.number)) return;
      seen.add(s.number);
      out.push(s);
    });
    return out;
  }

  async function runImportFlow() {
    const sem = await chooseSemester();
    if (!sem) { toast('已取消，未导入'); return; }

    toast('正在读取课表…');
    const doc = await fetchSemesterDoc(sem);
    const parsed = parseCourses(doc);
    const result = normalize(parsed.raw);
    const courses = result.courses;
    if (!courses.length) {
      throw new Error('未解析到任何课程（' + sem.text + '，原始 ' + parsed.raw.length + ' 条）');
    }
    const timeSlots = buildTimeSlots(parsed.rowSlots);

    let tip = '学期：' + sem.text + '\n课程：' + courses.length + ' 门';
    if (result.bad) tip += '\n跳过：' + result.bad + ' 条信息不全';
    if (timeSlots.length) tip += '\n作息：' + timeSlots.length + ' 节';
    const ok = await alert('确认导入', tip + '\n\n导入会覆盖当前课表。', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(courses);
    if (timeSlots.length) {
      const cfg = {};
      const dur = toMin(timeSlots[0].endTime) - toMin(timeSlots[0].startTime);
      if (dur > 0) cfg.defaultClassDuration = dur;
      if (timeSlots.length >= 2) {
        const brk = toMin(timeSlots[1].startTime) - toMin(timeSlots[0].endTime);
        if (brk > 0) cfg.defaultBreakDuration = brk;
      }
      if (Object.keys(cfg).length) await saveConfig(cfg);
      await saveTimeSlots(timeSlots);
    }

    toast('已导入 ' + courses.length + ' 条课程' +
      (result.bad ? '，跳过 ' + result.bad + ' 条异常' : ''));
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
