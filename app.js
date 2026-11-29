/* 아이 운동 강좌 지도: 정적 페이지 스크립트(빌드 도구 없음) */
(function () {
  'use strict';

  var DATA_URL = 'data/kids_now.json';
  var PLAN_KEY = 'kidsPlan.v1';
  var SITE = '아이 운동 강좌 지도';
  var WEEKDAYS = ['월', '화', '수', '목', '금'];
  var ALL_DAYS = ['월', '화', '수', '목', '금', '토', '일'];
  var CENTER_ORDER = ['swim', 'olsc', 'ilsan', 'bundang'];
  var SHORT_NAME = { swim: '올림픽수영장', olsc: '올림픽공원스포츠센터', ilsan: '일산', bundang: '분당' };
  // 반 한 줄에 쓰는 센터 이름(포털 데이터 이름과 같은 꼴로 짧게)
  var ROW_NAME = { swim: '올림픽수영장', olsc: '올림픽공원스포츠센터', ilsan: '일산스포츠센터', bundang: '분당스포츠센터' };
  // 공공데이터포털에 올라간 데이터 이름 그대로
  var PORTAL_NAME = { swim: '올림픽수영장 강좌정보', olsc: '올림픽스포츠센터 강좌정보', ilsan: '일산스포츠센터 강좌정보', bundang: '분당스포츠센터 강좌정보' };
  var VIEW_TITLE = { find: '우리 아이 반 찾기', plan: '한도 안에서 짜 보기', note: '데이터 노트' };
  var AGE_OPTIONS = [
    { v: 'all', label: '전체' },
    { v: 'infant', label: '유아', small: '5~7세' },
    { v: 'low', label: '초등 1~3학년' },
    { v: 'high', label: '초등 4~6학년' },
    { v: 'teen', label: '중·고등학생' }
  ];
  var SPORT_OPTIONS = [
    { v: 'swim', label: '수영' },
    { v: 'skate', label: '스케이트' },
    { v: 'basket', label: '농구' },
    { v: 'badminton', label: '배드민턴' },
    { v: 'kendo', label: '검도' },
    { v: 'etc', label: '그 밖', small: '축구, 탁구 등' }
  ];
  var WHEN_OPTIONS = [
    { v: 'after', label: '평일 하교 뒤', small: '15시부터' },
    { v: 'weekend', label: '토·일' },
    { v: 'day', label: '평일 낮', small: '15시 전' },
    { v: 'vacation', label: '지난 방학 특강', small: '기록만' }
  ];

  var data = null;
  var byId = {};
  var LIMIT = 105000;
  var state = { age: 'all', sports: [], when: [], centers: [], limitOnly: true, sort: 'time' };
  var plan = [];
  var undoPlan = null;
  var currentRoute = null;
  var findScrollY = 0;

  /* ---------- 작은 도우미 ---------- */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function won(n) { return n == null ? '금액 없음' : n.toLocaleString('ko-KR') + '원'; }
  function korWon(n) {
    // 105000 → "10만 5천 원"
    if (n % 1000 !== 0) return n.toLocaleString('ko-KR') + '원';
    var man = Math.floor(n / 10000), cheon = (n % 10000) / 1000, parts = [];
    if (man) parts.push(man + '만');
    if (cheon) parts.push(cheon + '천');
    return (parts.join(' ') || '0') + ' 원';
  }
  function monthKo(ym) {
    if (!ym) return '';
    return ym.slice(0, 4) + '년 ' + parseInt(ym.slice(5, 7), 10) + '월';
  }
  function daysText(days) {
    if (!days || !days.length) return '요일 미기재';
    if (days.join('') === '월화수목금') return '월~금';
    if (days.join('') === '월화수목금토일') return '매일';
    return days.join('·');
  }
  function timeText(c) {
    return daysText(c.days) + ' ' + (c.start ? c.start + '~' + (c.end || '') : '시각 미기재');
  }
  function toMin(t) {
    if (!t) return null;
    var p = t.split(':');
    return parseInt(p[0], 10) * 60 + parseInt(p[1], 10);
  }
  function storageGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function storageSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* 저장 불가 환경 */ } }
  function announce(msg) {
    var s = $('srStatus');
    s.textContent = '';
    window.setTimeout(function () { s.textContent = msg; }, 30);
  }
  function telHref(phone) { return 'tel:' + String(phone).replace(/\(.*\)/, '').replace(/[^0-9]/g, ''); }
  function phoneSpoken(phone) { return String(phone).replace('(', ' ').replace(')', ''); }
  // 새 창 링크: 제목 속성과 화면 낭독용 "(새 창)"을 함께 붙인다
  function extLink(href, text, cls) {
    var a = el('a', cls || null);
    a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.title = '새 창 열림';
    a.appendChild(document.createTextNode(text));
    a.appendChild(el('span', 'visually-hidden', '(새 창)'));
    return a;
  }
  function telLink(c, label, cls) {
    var a = el('a', cls || 'krds-btn small text tel-link');
    a.href = telHref(c.phone);
    var ico = el('i', 'svg-icon ico-call');
    ico.setAttribute('aria-hidden', 'true');
    a.appendChild(ico);
    a.appendChild(document.createTextNode(label));
    a.setAttribute('aria-label', label + ': ' + c.name + ' ' + phoneSpoken(c.phone));
    return a;
  }

  function whenOf(c) {
    var out = [];
    if (c.vacation) { out.push('vacation'); return out; }
    var wk = c.days.some(function (d) { return WEEKDAYS.indexOf(d) >= 0; });
    var we = c.days.indexOf('토') >= 0 || c.days.indexOf('일') >= 0;
    if (wk && c.hour != null && c.hour >= 15) out.push('after');
    if (wk && c.hour != null && c.hour < 15) out.push('day');
    if (we) out.push('weekend');
    return out;
  }
  // 화면에서 고르는 종목 묶음. 자료의 종목 값은 그대로 두고, 특강은 강좌명의 종목으로 나눈다
  function sportOf(c) {
    if (c._sport) return c._sport;
    var s = c.sport || '', n = c.name || '', g = 'etc';
    if (/^수영/.test(s)) g = 'swim';
    else if (s === '스케이트') g = 'skate';
    else if (s === '농구') g = 'basket';
    else if (s === '배드민턴') g = 'badminton';
    else if (s === '검도') g = 'kendo';
    else if (/특강/.test(s)) {
      if (/수영/.test(n)) g = 'swim';
      else if (/피겨|스피드|스케이트/.test(n)) g = 'skate';
      else if (/농구/.test(n)) g = 'basket';
      else if (/배드민턴|배민/.test(n)) g = 'badminton';
      else if (/검도/.test(n)) g = 'kendo';
    }
    c._sport = g;
    return g;
  }
  function center(id) { return data.meta.centers[id]; }

  /* ---------- 거르기 ---------- */
  // skip: 이 조건 하나만 빼고 셀 때(칩 옆 숫자, 결과 0개일 때 안내)
  function matches(c, skip) {
    skip = skip || {};
    if (!skip.center && state.centers.length && state.centers.indexOf(c.center) < 0) return false;
    // 끝난 방학 특강·지난 기록은 담을 수 없는 기록이라 한도 조건을 걸지 않는다
    if (!skip.limit && state.limitOnly && !c.ended && !c.record_months && !c.within_limit) return false;
    // 나이를 고르면 나이 자료가 없는 반은 뺀다
    if (!skip.age && state.age !== 'all' && c.ages.indexOf(state.age) < 0) return false;
    if (!skip.sport && state.sports.length && state.sports.indexOf(sportOf(c)) < 0) return false;
    if (!skip.when && state.when.length) {
      var w = whenOf(c);
      if (!state.when.some(function (x) { return w.indexOf(x) >= 0; })) return false;
    }
    return true;
  }
  function sortList(list) {
    return list.slice().sort(function (a, b) {
      if (state.sort === 'fee') {
        var fa = a.fee == null ? 1e9 : a.fee, fb = b.fee == null ? 1e9 : b.fee;
        if (fa !== fb) return fa - fb;
      }
      var ta = toMin(a.start) || 9999, tb = toMin(b.start) || 9999;
      if (ta !== tb) return ta - tb;
      var oa = CENTER_ORDER.indexOf(a.center), ob = CENTER_ORDER.indexOf(b.center);
      if (oa !== ob) return oa - ob;
      return a.name < b.name ? -1 : 1;
    });
  }
  function openCourses() { return data.courses.filter(function (c) { return !c.ended; }); }
  function endedCourses() { return data.courses.filter(function (c) { return c.ended; }); }

  /* ---------- 반 한 줄 ---------- */
  function ageLine(c) {
    if (!c.ages.length) return '나이는 센터에 확인';
    // "2011~2019년생 (2026학년도 기준 초1~중3)" → "2011~2019년생 (초1~중3)" 화면 표시만 줄임
    var t = String(c.age_text).replace(/\(\d{4}학년도 기준 /, '(');
    if (c.target_source === '추정') return t + ' (센터에 확인)';
    return t;
  }
  function setPickButton(btn, picked) {
    btn.setAttribute('aria-pressed', picked ? 'true' : 'false');
    btn.className = 'krds-btn small pick-btn ' + (picked ? 'primary is-on' : 'secondary');
    btn.textContent = '';
    if (picked) {
      var ico = el('i', 'svg-icon i-check');
      ico.setAttribute('aria-hidden', 'true');
      btn.appendChild(ico);
    }
    btn.appendChild(document.createTextNode(picked ? '담았어요' : '담기'));
  }
  function row(c, opts) {
    opts = opts || {};
    var picked = plan.indexOf(c.id) >= 0;
    var li = el('li', 'row' + (picked && !opts.inPlan ? ' is-picked' : ''));
    li.setAttribute('data-id', c.id);
    var cm = center(c.center);

    var head = el('div', 'row-head');
    head.appendChild(el(opts.hl || 'h3', 'row-name', c.name));
    var fee = el('p', 'row-fee');
    fee.appendChild(el('span', 'row-fee-label', c.vacation ? '특강 전체 ' : '월 '));
    fee.appendChild(el('span', 'num', won(c.fee)));
    head.appendChild(fee);
    li.appendChild(head);

    var when = el('p', 'row-when');
    when.appendChild(el('span', 'row-time', timeText(c)));
    if (c.free_use) when.appendChild(el('span', 'row-free', c.free_use + ' (수업 아님)'));
    li.appendChild(when);

    var meta = el('p', 'row-meta');
    [ROW_NAME[c.center], ageLine(c), '정원 ' + (c.capacity != null ? c.capacity + '명' : '미기재')].forEach(function (t, i) {
      if (i) meta.appendChild(el('span', 'visually-hidden', ', '));
      meta.appendChild(el('span', 'row-meta-item', t));
    });
    li.appendChild(meta);

    // 표시는 예외에만: 한도를 넘는 반, 특강 금액 안내
    if (!c.vacation && !c.within_limit && c.fee != null) {
      var over = el('p', 'row-flag is-over');
      var oi = el('i', 'svg-icon i-warning');
      oi.setAttribute('aria-hidden', 'true');
      over.appendChild(oi);
      over.appendChild(document.createTextNode('한도보다 ' + korWon(c.fee - LIMIT) + ' 많음'));
      li.appendChild(over);
    }
    if (c.vacation && c.fee_note) li.appendChild(el('p', 'row-flag', c.fee_note));
    if (opts.past) li.appendChild(el('p', 'row-flag', (c.record_months || []).map(monthKo).join(', ') + '에 열린 반'));

    if (!opts.past && !c.ended) {
      var act = el('div', 'row-act');
      if (opts.inPlan) {
        var rm = el('button', 'krds-btn small tertiary', '빼기');
        rm.type = 'button';
        rm.setAttribute('aria-label', '빼기: ' + c.name);
        rm.addEventListener('click', function () { removeFromPlan(c.id); });
        act.appendChild(rm);
      } else {
        var btn = el('button');
        btn.type = 'button';
        btn.setAttribute('aria-label', '담기: ' + c.name);
        setPickButton(btn, picked);
        btn.addEventListener('click', function () { togglePlan(c.id, btn); });
        act.appendChild(btn);
      }
      act.appendChild(telLink(cm, '이용권 되는지 전화로 묻기'));
      li.appendChild(act);
    }
    return li;
  }

  /* ---------- 화면 1: 조건 ---------- */
  function chip(type, name, value, label, small, checked, onChange) {
    var wrap = el('div', 'krds-form-chip');
    var id = 'chip-' + name + '-' + value;
    var inp = document.createElement('input');
    inp.type = type; inp.name = name; inp.value = value; inp.checked = !!checked; inp.id = id;
    inp.className = type;
    inp.addEventListener('change', onChange);
    var lab = el('label', 'krds-form-chip-outline');
    lab.htmlFor = id;
    lab.appendChild(el('span', 'chip-label', label));
    if (small) lab.appendChild(el('span', 'chip-sub', small));
    var n = el('span', 'chip-n num');
    n.setAttribute('data-chip-n', name + ':' + value);
    lab.appendChild(n);
    wrap.appendChild(inp); wrap.appendChild(lab);
    return wrap;
  }
  function toggleIn(arr, v, on) {
    var i = arr.indexOf(v);
    if (on && i < 0) arr.push(v);
    if (!on && i >= 0) arr.splice(i, 1);
  }
  function buildChips() {
    var ageBox = $('ageChips');
    AGE_OPTIONS.forEach(function (o) {
      ageBox.appendChild(chip('radio', 'age', o.v, o.label, o.small, state.age === o.v, function () {
        state.age = o.v; onFilter();
      }));
    });
    var sBox = $('sportChips');
    SPORT_OPTIONS.forEach(function (o) {
      sBox.appendChild(chip('checkbox', 'sport', o.v, o.label, o.small, state.sports.indexOf(o.v) >= 0, function (ev) {
        toggleIn(state.sports, o.v, ev.target.checked); onFilter();
      }));
    });
    var whenBox = $('whenChips');
    WHEN_OPTIONS.forEach(function (o) {
      whenBox.appendChild(chip('checkbox', 'when', o.v, o.label, o.small, state.when.indexOf(o.v) >= 0, function (ev) {
        toggleIn(state.when, o.v, ev.target.checked); onFilter();
      }));
    });
    var cBox = $('centerChips');
    CENTER_ORDER.forEach(function (id) {
      var c = center(id);
      cBox.appendChild(chip('checkbox', 'center', id, c.name, c.area, state.centers.indexOf(id) >= 0, function (ev) {
        toggleIn(state.centers, id, ev.target.checked); onFilter();
      }));
    });
    $('limitOnly').addEventListener('change', function (ev) { state.limitOnly = ev.target.checked; onFilter(); });
    $('sortBy').addEventListener('change', function (ev) { state.sort = ev.target.value; onFilter(); });
    $('filters').addEventListener('submit', function (ev) { ev.preventDefault(); });
  }
  function syncInputs() {
    var inputs = document.querySelectorAll('#filters input');
    for (var i = 0; i < inputs.length; i++) {
      var inp = inputs[i];
      if (inp.name === 'age') inp.checked = state.age === inp.value;
      if (inp.name === 'sport') inp.checked = state.sports.indexOf(inp.value) >= 0;
      if (inp.name === 'when') inp.checked = state.when.indexOf(inp.value) >= 0;
      if (inp.name === 'center') inp.checked = state.centers.indexOf(inp.value) >= 0;
    }
    $('limitOnly').checked = state.limitOnly;
    $('sortBy').value = state.sort;
  }
  function onFilter() {
    writeQuery();
    renderFind();
  }

  // 칩 옆 숫자: 다른 조건은 그대로 두고 그 칩을 골랐을 때 나오는 반 수
  function updateChipCounts() {
    var open = openCourses(), ended = endedCourses();
    function setN(key, n) {
      var s = document.querySelector('[data-chip-n="' + key + '"]');
      if (!s) return;
      s.textContent = n;
      s.appendChild(el('span', 'visually-hidden', '개'));
    }
    AGE_OPTIONS.forEach(function (o) {
      var n = open.filter(function (c) { return matches(c, { age: 1 }) && (o.v === 'all' || c.ages.indexOf(o.v) >= 0); }).length;
      setN('age:' + o.v, n);
    });
    SPORT_OPTIONS.forEach(function (o) {
      setN('sport:' + o.v, open.filter(function (c) { return matches(c, { sport: 1 }) && sportOf(c) === o.v; }).length);
    });
    WHEN_OPTIONS.forEach(function (o) {
      var pool = o.v === 'vacation' ? ended : open;
      setN('when:' + o.v, pool.filter(function (c) { return matches(c, { when: 1 }) && whenOf(c).indexOf(o.v) >= 0; }).length);
    });
    CENTER_ORDER.forEach(function (id) {
      setN('center:' + id, open.filter(function (c) { return matches(c, { center: 1 }) && c.center === id; }).length);
    });
  }

  function labelOf(opts, v) {
    for (var i = 0; i < opts.length; i++) if (opts[i].v === v) return opts[i].label;
    return v;
  }
  // 결과가 0개일 때: 조건 하나씩 빼면 몇 개가 되는지 버튼으로
  function renderEmpty(onlyVac) {
    var box = $('emptyBox');
    box.textContent = '';
    if (onlyVac) {
      box.appendChild(el('p', null, '지금 신청할 수 있는 방학 특강은 아직 공개 자료에 없어요. 아래 지난 기록을 보세요.'));
      box.hidden = false;
      return;
    }
    box.appendChild(el('p', 'empty-title', '조건에 맞는 반이 없어요.'));
    var open = openCourses(), tries = [];
    function count(fn) { var n = 0; open.forEach(function (c) { if (fn(c)) n++; }); return n; }
    if (state.age !== 'all') tries.push({ label: '나이 "' + labelOf(AGE_OPTIONS, state.age) + '" 빼기', n: count(function (c) { return matches(c, { age: 1 }); }), run: function () { state.age = 'all'; } });
    state.sports.forEach(function (v) {
      tries.push({ label: '"' + labelOf(SPORT_OPTIONS, v) + '" 빼기', n: count(function (c) { return matches(c, { sport: 1 }) && (state.sports.length === 1 || sportOfIn(c, v)); }), run: function () { toggleIn(state.sports, v, false); } });
    });
    state.when.forEach(function (v) {
      tries.push({ label: '"' + labelOf(WHEN_OPTIONS, v) + '" 빼기', n: count(function (c) { return matches(c, { when: 1 }) && (state.when.length === 1 || whenOfIn(c, v)); }), run: function () { toggleIn(state.when, v, false); } });
    });
    state.centers.forEach(function (v) {
      tries.push({ label: '"' + SHORT_NAME[v] + '" 빼기', n: count(function (c) { return matches(c, { center: 1 }) && (state.centers.length === 1 || centerIn(c, v)); }), run: function () { toggleIn(state.centers, v, false); } });
    });
    tries = tries.filter(function (t) { return t.n > 0; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 4);
    if (state.limitOnly) {
      var nl = count(function (c) { return matches(c, { limit: 1 }); });
      if (nl) tries.push({ label: '한도를 넘는 반도 보기', n: nl, run: function () { state.limitOnly = false; } });
    }
    if (tries.length) {
      box.appendChild(el('p', null, '조건을 하나 풀어 보세요.'));
      var wrap = el('div', 'empty-actions');
      tries.forEach(function (t) {
        var b = el('button', 'krds-btn small tertiary', t.label + ' (' + t.n + '개)');
        b.type = 'button';
        b.addEventListener('click', function () {
          t.run(); syncInputs(); onFilter();
          $('resultCount').focus();
        });
        wrap.appendChild(b);
      });
      box.appendChild(wrap);
    }
    box.hidden = false;
  }
  // 여러 개 고른 묶음에서 v 하나를 뺐을 때 남는 값으로 맞는지
  function sportOfIn(c, v) { var rest = state.sports.filter(function (x) { return x !== v; }); return rest.indexOf(sportOf(c)) >= 0; }
  function whenOfIn(c, v) { var rest = state.when.filter(function (x) { return x !== v; }), w = whenOf(c); return rest.some(function (x) { return w.indexOf(x) >= 0; }); }
  function centerIn(c, v) { var rest = state.centers.filter(function (x) { return x !== v; }); return rest.indexOf(c.center) >= 0; }

  function renderFind() {
    var open = openCourses();
    var list = sortList(open.filter(function (c) { return matches(c); }));
    var box = $('cards');
    box.textContent = '';
    var unknownAge = state.age !== 'all' ? open.filter(function (c) { return !c.ages.length && matches(c, { age: 1 }); }).length : 0;
    var showPast = state.when.indexOf('vacation') >= 0;
    var ended = showPast ? sortList(endedCourses().filter(function (c) { return matches(c); })) : [];

    var count = $('resultCount');
    count.setAttribute('data-n', list.length);
    count.textContent = '';
    count.appendChild(document.createTextNode('반 '));
    count.appendChild(el('strong', 'num', String(list.length)));
    count.appendChild(document.createTextNode('개'));
    if (ended.length) count.appendChild(el('span', 'result-sub', '지난 방학 특강 ' + ended.length + '개는 아래 기록에'));

    var extra = $('resultsExtra');
    extra.textContent = '';
    extra.hidden = !unknownAge;
    if (unknownAge) {
      extra.appendChild(document.createTextNode('나이 자료가 없는 반 ' + unknownAge + '개는 빠져 있어요. '));
      var ub = el('button', 'inline-btn', '나이 "전체"로 보기');
      ub.type = 'button';
      ub.addEventListener('click', function () { state.age = 'all'; syncInputs(); onFilter(); });
      extra.appendChild(ub);
    }

    // 수영 반이 목록에 있을 때만 단계 설명을 붙인다(접어 둠)
    $('swimHelp').hidden = !list.some(function (c) { return sportOf(c) === 'swim'; });

    if (!list.length) {
      renderEmpty(state.when.length === 1 && showPast);
    } else {
      $('emptyBox').hidden = true;
      var frag = document.createDocumentFragment();
      list.forEach(function (c) { frag.appendChild(row(c)); });
      box.appendChild(frag);
    }
    box.hidden = !list.length;

    // 방학 특강을 고르면 끝난 방학 특강과 지난 겨울방학 기록을 아래에 따로(담기 불가)
    var pastBlock = $('pastBlock');
    if (showPast) {
      var ebox = $('endedCards');
      ebox.textContent = '';
      ended.forEach(function (c) { ebox.appendChild(row(c, { hl: 'h5' })); });
      if (!ended.length) ebox.appendChild(el('li', 'row-empty', '조건에 맞는 지난 방학 특강이 없어요.'));
      var past = sortList(data.past_winter.filter(function (c) { return matches(c, { when: 1 }); }));
      var pbox = $('pastCards');
      pbox.textContent = '';
      past.forEach(function (c) { pbox.appendChild(row(c, { past: true, hl: 'h5' })); });
      if (!past.length) pbox.appendChild(el('li', 'row-empty', '조건에 맞는 지난 기록이 없어요.'));
      pastBlock.hidden = false;
    } else {
      pastBlock.hidden = true;
    }
    updateChipCounts();
  }

  function renderResultsNote() {
    var m = data.meta.centers;
    var p = $('resultsNote');
    p.textContent = '';
    p.appendChild(el('strong', null, '정원은 모집 인원이에요. 남은 자리는 센터에 물어보세요.'));
    p.appendChild(document.createTextNode(' 자료 기준: ' + CENTER_ORDER.map(function (id) {
      return SHORT_NAME[id] + ' ' + monthKo(m[id].snapshot_month);
    }).join(', ') + '. 지금 시간표와 다를 수 있어요.'));
  }

  /* ---------- 담기 ---------- */
  function loadPlan() {
    var fromUrl = new URLSearchParams(window.location.search).get('pick');
    var ids = [];
    if (fromUrl) ids = fromUrl.split(',');
    else {
      var raw = storageGet(PLAN_KEY);
      if (raw) { try { ids = JSON.parse(raw) || []; } catch (e) { ids = []; } }
    }
    plan = ids.filter(function (id, i) { return byId[id] && !byId[id].ended && ids.indexOf(id) === i; });
    if (fromUrl) savePlan();
  }
  function savePlan() { storageSet(PLAN_KEY, JSON.stringify(plan)); }
  function planTotal() { return plan.reduce(function (s, id) { return s + ((byId[id] && byId[id].fee) || 0); }, 0); }
  function planStatusText() {
    var total = planTotal(), left = LIMIT - total;
    return '담은 반 ' + plan.length + '개, 월 합계 ' + won(total) + (plan.length ? (left >= 0 ? ', 한도까지 ' + won(left) : ', 한도보다 ' + won(-left) + ' 많음') : '');
  }
  // 반 찾기에서 담기·빼기: 목록을 다시 그리지 않고 그 줄만 바꾼다(초점 유지)
  function togglePlan(id, btn) {
    if (!byId[id] || byId[id].ended) return;
    var i = plan.indexOf(id), added = i < 0;
    if (added) plan.push(id); else plan.splice(i, 1);
    undoPlan = null;
    savePlan();
    var rows = document.querySelectorAll('#cards .row[data-id="' + id + '"]');
    for (var k = 0; k < rows.length; k++) {
      rows[k].classList.toggle('is-picked', added);
      var b = rows[k].querySelector('.pick-btn');
      if (b) setPickButton(b, added);
    }
    if (btn) btn.focus();
    renderPlan();
    announce((added ? '담았어요. ' : '뺐어요. ') + planStatusText() + '.');
  }
  // 짜 보기에서 빼기: 다음 줄의 빼기 단추(없으면 합계 제목)로 초점을 옮긴다
  function removeFromPlan(id) {
    var i = plan.indexOf(id);
    if (i < 0) return;
    var name = byId[id].name;
    plan.splice(i, 1);
    undoPlan = null;
    savePlan();
    renderPlan();
    renderFind();
    var rows = document.querySelectorAll('#planList .row');
    var next = rows[Math.min(i, rows.length - 1)];
    var target = next ? next.querySelector('button') : $('planSumTitle');
    if (target) target.focus();
    announce('뺐어요: ' + name + '. ' + planStatusText() + '.');
  }

  function overlaps(items) {
    var out = [];
    for (var i = 0; i < items.length; i++) {
      for (var j = i + 1; j < items.length; j++) {
        var a = items[i], b = items[j];
        var common = a.days.filter(function (d) { return b.days.indexOf(d) >= 0; });
        if (!common.length) continue;
        var a0 = toMin(a.start), a1 = toMin(a.end), b0 = toMin(b.start), b1 = toMin(b.end);
        if (a0 == null || b0 == null) continue;
        if (a1 == null) a1 = a0 + 50;
        if (b1 == null) b1 = b0 + 50;
        if (a0 < b1 && b0 < a1) out.push([a, b, common]);
      }
    }
    return out;
  }
  function notice(kind, text) {
    var d = el('div', 'notice is-' + kind);
    var ico = el('i', 'svg-icon ' + (kind === 'danger' ? 'ico-error-fill' : kind === 'info' ? 'ico-information-fill' : 'i-warning'));
    ico.setAttribute('aria-hidden', 'true');
    d.appendChild(ico);
    var p = el('p');
    if (typeof text === 'string') p.textContent = text; else p.appendChild(text);
    d.appendChild(p);
    return d;
  }

  function renderPlan() {
    var items = plan.map(function (id) { return byId[id]; }).filter(Boolean);
    var countBadge = $('planCount');
    countBadge.hidden = !items.length;
    countBadge.textContent = items.length;
    var total = items.reduce(function (s, c) { return s + (c.fee || 0); }, 0);
    var left = LIMIT - total;

    var sum = $('planSum');
    sum.textContent = '';
    var st = el('h3', 'sum-title', '담은 반 ' + items.length + '개의 월 합계');
    st.id = 'planSumTitle';
    st.tabIndex = -1;
    sum.appendChild(st);
    sum.appendChild(el('p', 'sum-total num' + (left < 0 ? ' is-over' : ''), won(total)));
    var meter = el('div', 'meter' + (left < 0 ? ' is-over' : ''));
    meter.setAttribute('role', 'img');
    meter.setAttribute('aria-label', '이용권 월 한도 ' + won(LIMIT) + ' 가운데 ' + won(total));
    var fill = el('div', 'meter-fill');
    fill.style.width = Math.min(100, Math.round(total / LIMIT * 100)) + '%';
    meter.appendChild(fill);
    sum.appendChild(meter);
    var scale = el('p', 'meter-scale');
    scale.appendChild(el('span', 'num', '0원'));
    scale.appendChild(el('span', 'num', '이용권 월 한도 ' + won(LIMIT)));
    sum.appendChild(scale);
    if (!items.length) {
      sum.appendChild(el('p', 'sum-left', '반을 담으면 월 합계와 한도까지 남은 금액이 나와요.'));
    } else if (left >= 0) {
      var ok = el('p', 'sum-left');
      ok.appendChild(el('strong', 'num', '한도까지 ' + won(left)));
      ok.appendChild(el('span', 'sum-left-note', '이용권 잔액이 아니라, 월 한도에서 합계를 뺀 금액이에요.'));
      sum.appendChild(ok);
    } else {
      var ov = el('p', 'sum-left is-over');
      var oi = el('i', 'svg-icon ico-error-fill');
      oi.setAttribute('aria-hidden', 'true');
      ov.appendChild(oi);
      ov.appendChild(el('strong', 'num', '한도보다 ' + won(-left) + ' 많아요'));
      ov.appendChild(el('span', 'sum-left-note', '넘는 금액을 어떻게 내는지는 센터와 이용권 누리집에 확인하세요.'));
      sum.appendChild(ov);
    }
    if (items.length) {
      sum.appendChild(el('p', 'sum-foot', '금액은 ' + Array.from(new Set(items.map(function (c) { return monthKo(c.record_month); }))).join(', ') + ' 자료예요.'));
    }

    var warn = $('planWarn');
    warn.textContent = '';
    overlaps(items).forEach(function (o) {
      warn.appendChild(notice('danger', '시간이 겹쳐요: ' + o[0].name + ', ' + o[1].name + ' (' + o[2].join('·') + '요일)'));
    });
    var areas = Array.from(new Set(items.map(function (c) { return center(c.center).area; })));
    if (areas.length > 1) {
      warn.appendChild(notice('warning', areas.join(', ') + ' 반을 함께 담았어요. 서로 멀리 떨어진 곳이라 한 주에 같이 다니기 어려울 수 있어요. 오가는 길을 먼저 따져 보세요.'));
    }
    if (items.length > 1) {
      var t = document.createDocumentFragment();
      t.appendChild(document.createTextNode('이용권 누리집 이용안내에는 "월 최대 10만 5천원 범위 내 스포츠강좌(복수강좌) 수강료 지원"이라고 적혀 있어요. 담은 반을 같은 달에 함께 낼 수 있는지는 센터와 '));
      t.appendChild(extLink('https://svoucher.kspo.or.kr/svoucher/main/contents.do?menuNo=13&topMenuNo=3', '이용권 누리집'));
      t.appendChild(document.createTextNode('에서 확인하세요.'));
      warn.appendChild(notice('info', t));
    }
    if (items.some(function (c) { return c.vacation; })) {
      warn.appendChild(notice('warning', '방학 특강 금액은 특강 기간 전체 금액이에요. 월 합계에 그대로 더했어요.'));
    }

    var ol = $('planList');
    ol.textContent = '';
    items.forEach(function (c) { ol.appendChild(row(c, { inPlan: true })); });
    ol.hidden = !items.length;
    $('planEmpty').hidden = items.length > 0;
    $('shareBox').hidden = !items.length && !undoPlan;
    $('clearPlan').hidden = !items.length;

    // 물어볼 것
    var ask = $('askList');
    ask.textContent = '';
    ask.appendChild(el('li', null, (items.length === 1 ? '"' + items[0].name + '" 반을' : '이 반을') + ' 스포츠강좌이용권으로 낼 수 있나요?'));
    ask.appendChild(el('li', null, '지금 자리가 남아 있나요? (자료의 정원은 모집 인원이에요.)'));
    if (items.length > 1) ask.appendChild(el('li', null, '이용권 하나로 같은 달에 두 반 이상을 낼 수 있나요?'));

    var centersInPlan = items.length ? CENTER_ORDER.filter(function (id) { return items.some(function (c) { return c.center === id; }); }) : CENTER_ORDER;
    var cl = $('contactList');
    cl.textContent = '';
    centersInPlan.forEach(function (id) {
      var c = center(id);
      var li = el('li', 'contact-item');
      li.appendChild(el('p', 'contact-name', c.name + ' (' + c.area + ')'));
      var acts = el('div', 'contact-acts');
      var tel = el('a', 'krds-btn small secondary');
      tel.href = telHref(c.phone);
      var ti = el('i', 'svg-icon ico-call');
      ti.setAttribute('aria-hidden', 'true');
      tel.appendChild(ti);
      tel.appendChild(document.createTextNode('전화 ' + c.phone));
      tel.setAttribute('aria-label', c.name + '에 전화하기 ' + phoneSpoken(c.phone));
      acts.appendChild(tel);
      acts.appendChild(extLink(c.info_url, '요금과 시간 안내', 'krds-btn small text'));
      li.appendChild(acts);
      cl.appendChild(li);
    });
    renderPlanBar();
  }

  function renderPlanBar() {
    var bar = $('planBar');
    var show = plan.length > 0 && currentRoute === 'find';
    bar.hidden = !show;
    document.documentElement.classList.toggle('has-planbar', show);
    if (!plan.length) return;
    var total = planTotal(), left = LIMIT - total;
    var t = $('planBarText');
    t.textContent = '';
    t.appendChild(document.createTextNode('담은 반 ' + plan.length + '개 · 월 '));
    t.appendChild(el('strong', 'num', won(total)));
    if (left < 0) {
      t.appendChild(el('span', 'planbar-over', '한도보다 ' + won(-left) + ' 많음'));
    }
    bar.classList.toggle('is-over', left < 0);
  }

  function shareUrl() {
    return window.location.origin + window.location.pathname + '?pick=' + encodeURIComponent(plan.join(',')).replace(/%2C/g, ',') + '#plan';
  }
  function clearPlan() {
    if (!plan.length) return;
    undoPlan = plan.slice();
    var n = plan.length;
    plan = [];
    savePlan();
    renderPlan();
    renderFind();
    var msg = $('shareMsg');
    msg.textContent = '';
    msg.appendChild(document.createTextNode('담은 반 ' + n + '개를 모두 뺐어요. '));
    var u = el('button', 'krds-btn small tertiary', '되돌리기');
    u.type = 'button';
    u.id = 'undoClear';
    u.addEventListener('click', function () {
      plan = undoPlan || [];
      undoPlan = null;
      savePlan();
      msg.textContent = '';
      renderPlan();
      renderFind();
      $('planSumTitle').focus();
      announce('되돌렸어요. ' + planStatusText() + '.');
    });
    msg.appendChild(u);
    $('shareBox').hidden = true;
    u.focus();
    announce('담은 반 ' + n + '개를 모두 뺐어요. 되돌리기 단추가 있어요.');
  }

  /* ---------- 화면 3 ---------- */
  function renderNote() {
    var m = data.meta;
    var rows = $('srcRows');
    rows.textContent = '';
    CENTER_ORDER.forEach(function (id) {
      var c = m.centers[id];
      var tr = el('tr');
      var td0 = el('td', 'num');
      td0.appendChild(extLink('https://www.data.go.kr/data/' + c.portal_id + '/fileData.do', c.portal_id));
      tr.appendChild(td0);
      tr.appendChild(el('td', null, (c.portal && c.portal.name) || PORTAL_NAME[id]));
      tr.appendChild(el('td', 'num', c.file_date));
      tr.appendChild(el('td', 'num', monthKo(c.snapshot_month)));
      tr.appendChild(el('td', null, c.portal.cycle + ' (다음 등록 예정 ' + c.portal.next + ')'));
      tr.appendChild(el('td', null, c.portal.license));
      rows.appendChild(tr);
    });
    var cs = openCourses();
    $('estCount').textContent = cs.filter(function (c) { return c.target_source === '추정'; }).length;
    $('ageUnknown').textContent = cs.filter(function (c) { return !c.ages.length; }).length;
    var ex = m.excluded_now || {};
    $('nonSportCount').textContent = ex['운동이 아닌 유아 특강'] || 0;
    $('endedCount').textContent = endedCourses().length;

    // 요일 × 시작 시각(방학 특강 제외, 정규 수업 요일만)
    var regular = cs.filter(function (c) { return !c.vacation && c.hour != null; });
    var grid = {}, hours = [], maxV = 0, total = 0;
    regular.forEach(function (c) {
      c.days.forEach(function (d) {
        var k = c.hour + '|' + d;
        grid[k] = (grid[k] || 0) + 1;
        if (grid[k] > maxV) maxV = grid[k];
        total++;
      });
      if (hours.indexOf(c.hour) < 0) hours.push(c.hour);
    });
    hours.sort(function (a, b) { return a - b; });
    var heat = $('heat');
    Array.prototype.slice.call(heat.querySelectorAll('thead,tbody')).forEach(function (n) { n.remove(); });
    var thead = el('thead'), hr = el('tr');
    var th0 = el('th', null, '시작');
    th0.scope = 'col';
    hr.appendChild(th0);
    ALL_DAYS.forEach(function (d) { var th = el('th', null, d); th.scope = 'col'; hr.appendChild(th); });
    thead.appendChild(hr);
    heat.appendChild(thead);
    var tbody = el('tbody');
    hours.forEach(function (h) {
      var tr = el('tr');
      var th = el('th', 'num', h + '시');
      th.scope = 'row';
      tr.appendChild(th);
      ALL_DAYS.forEach(function (d) {
        var v = grid[h + '|' + d] || 0;
        var td = el('td', 'num heat-cell' + (v ? ' h' + Math.min(3, Math.floor(v / maxV * 4)) : ' h-zero'), String(v));
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    heat.appendChild(tbody);
    var peak = 0;
    [16, 17].forEach(function (h) { WEEKDAYS.forEach(function (d) { peak += grid[h + '|' + d] || 0; }); });
    var wkEnd = 0;
    Object.keys(grid).forEach(function (k) { if (/\|(토|일)$/.test(k)) wkEnd += grid[k]; });
    $('heatLead').textContent = '방학 특강을 뺀 아이 반 ' + regular.length + '개를 수업 요일마다 한 칸씩 세면 ' + total + '칸입니다. 이 가운데 ' +
      Math.round(peak / total * 100) + '%가 평일 16~17시에 시작합니다. 토·일은 ' + wkEnd + '칸입니다. 색이 진할수록 반이 많습니다.';

    var vb = m.vacation_by_month || {};
    var vt = $('vacTable');
    Array.prototype.slice.call(vt.querySelectorAll('thead,tbody')).forEach(function (n) { n.remove(); });
    var vh = el('thead'), vhr = el('tr');
    ['열린 달', '방학 특강 반'].forEach(function (t) { var th = el('th', null, t); th.scope = 'col'; vhr.appendChild(th); });
    vh.appendChild(vhr); vt.appendChild(vh);
    var vbd = el('tbody');
    Object.keys(vb).sort().forEach(function (k) {
      var tr = el('tr');
      tr.appendChild(el('td', 'num', monthKo(k)));
      tr.appendChild(el('td', 'num', vb[k] + '개'));
      vbd.appendChild(tr);
    });
    vt.appendChild(vbd);
    $('vacLead').textContent = '2025년 이후 네 센터 아이 반 가운데 강좌명에 "방학"이나 "방특"이 들어간 반이 열린 달입니다. 1·2월과 7월에 많습니다. 같은 반이 두 달에 걸치면 두 번 셉니다.';

    var links = $('srcLinks');
    links.textContent = '';
    CENTER_ORDER.forEach(function (id, i) {
      var c = m.centers[id];
      if (i) links.appendChild(document.createTextNode(', '));
      links.appendChild(extLink('https://www.data.go.kr/data/' + c.portal_id + '/fileData.do', PORTAL_NAME[id] + ' ' + c.portal_id));
    });
    $('genDate').textContent = m.generated_at;
  }

  /* ---------- 화면 전환과 주소 ---------- */
  function route() {
    var r = (window.location.hash || '#find').slice(1);
    if (['find', 'plan', 'note'].indexOf(r) < 0) r = 'find';
    var prev = currentRoute;
    ['find', 'plan', 'note'].forEach(function (v) { $('view-' + v).hidden = v !== r; });
    var tabs = document.querySelectorAll('.site-nav a[data-route]');
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-route') === r;
      if (on) tabs[i].setAttribute('aria-current', 'page'); else tabs[i].removeAttribute('aria-current');
      tabs[i].parentNode.classList.toggle('active', on);
    }
    document.title = VIEW_TITLE[r] + ' - ' + SITE;
    currentRoute = r;
    if (data) renderPlanBar();
    if (prev !== null && prev !== r) {
      var h = $('h-' + r);
      if (h) h.focus({ preventScroll: true });
      // 반 찾기로 돌아오면 보던 자리로
      window.scrollTo(0, r === 'find' ? findScrollY : 0);
    }
  }

  var AGE_KEYS = AGE_OPTIONS.map(function (o) { return o.v; });
  // 주소로 찾기 조건 넘기기: ?age=low&sport=swim&when=after&center=swim,olsc&limit=all&sort=fee
  function readQuery() {
    var q = new URLSearchParams(window.location.search);
    var age = q.get('age');
    if (age && AGE_KEYS.indexOf(age) >= 0) state.age = age;
    function list(key, ok, arr) {
      (q.get(key) || '').split(',').forEach(function (v) { if (ok(v) && arr.indexOf(v) < 0) arr.push(v); });
    }
    var okSport = SPORT_OPTIONS.map(function (o) { return o.v; });
    var okWhen = WHEN_OPTIONS.map(function (o) { return o.v; });
    list('sport', function (v) { return okSport.indexOf(v) >= 0; }, state.sports);
    list('when', function (v) { return okWhen.indexOf(v) >= 0; }, state.when);
    list('center', function (v) { return !!data.meta.centers[v]; }, state.centers);
    if (q.get('limit') === 'all') state.limitOnly = false;
    if (q.get('sort') === 'fee') state.sort = 'fee';
  }
  function writeQuery() {
    var q = new URLSearchParams();
    if (state.age !== 'all') q.set('age', state.age);
    if (state.sports.length) q.set('sport', state.sports.join(','));
    if (state.when.length) q.set('when', state.when.join(','));
    if (state.centers.length) q.set('center', state.centers.join(','));
    if (!state.limitOnly) q.set('limit', 'all');
    if (state.sort !== 'time') q.set('sort', state.sort);
    var s = q.toString().replace(/%2C/g, ',');
    var url = window.location.pathname + (s ? '?' + s : '') + window.location.hash;
    try { window.history.replaceState(null, '', url); } catch (e) { /* file:// 등 */ }
  }

  function init(json) {
    data = json;
    LIMIT = data.meta.voucher_limit || LIMIT;
    // 화면 파일을 만든 뒤에 끝난 방학 특강도 여는 날 기준으로 끝난 반으로 본다
    var d = new Date();
    var today = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    data.courses.forEach(function (c) {
      if (c.vacation && c.vacation_end && c.vacation_end < today) c.ended = true;
      byId[c.id] = c;
    });
    readQuery();
    loadPlan();
    buildChips();
    syncInputs();
    renderResultsNote();
    // 공유 링크(pick)는 담은 반으로 옮겼으니 주소에서 뺀다. 찾기 조건은 주소에 남긴다
    writeQuery();
    renderFind();
    renderPlan();
    renderNote();
    $('copyLink').addEventListener('click', function () {
      var url = shareUrl();
      var msg = $('shareMsg');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { msg.textContent = '링크를 복사했어요. 이 링크를 열면 담은 반이 그대로 보여요.'; announce('링크를 복사했어요.'); },
          function () { msg.textContent = url; });
      } else {
        msg.textContent = url;
      }
    });
    $('clearPlan').addEventListener('click', clearPlan);
    window.addEventListener('scroll', function () { if (currentRoute === 'find') findScrollY = window.scrollY; }, { passive: true });
    window.addEventListener('hashchange', route);
    route();
  }

  fetch(DATA_URL)
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(init)
    .catch(function (e) {
      if (window.console) console.error(e);
      $('loadError').hidden = false;
      route();
    });
})();
