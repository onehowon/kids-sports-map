/* 아이 운동 강좌 지도 — 정적 페이지 스크립트(빌드 도구 없음) */
(function () {
  'use strict';

  var DATA_URL = 'data/kids_now.json';
  var PLAN_KEY = 'kidsPlan.v1';
  var WEEKDAYS = ['월', '화', '수', '목', '금'];
  var ALL_DAYS = ['월', '화', '수', '목', '금', '토', '일'];
  var BAND_NAME = { swim: '올림픽수영장', olsc: '올림픽공원스포츠센터', ilsan: '일산', bundang: '분당' };
  // 공공데이터포털에 올라간 데이터 이름 그대로
  var PORTAL_NAME = { swim: '올림픽수영장 강좌정보', olsc: '올림픽스포츠센터 강좌정보', ilsan: '일산스포츠센터 강좌정보', bundang: '분당스포츠센터 강좌정보' };
  var AGE_OPTIONS = [
    { v: 'all', label: '전체' },
    { v: 'infant', label: '유아', small: '5~7세' },
    { v: 'low', label: '초등 1~3학년' },
    { v: 'high', label: '초등 4~6학년' },
    { v: 'teen', label: '중·고등학생' }
  ];
  var WHEN_OPTIONS = [
    { v: 'after', label: '평일 하교 뒤', small: '15시부터' },
    { v: 'weekend', label: '토·일' },
    { v: 'vacation', label: '방학 특강', small: '지난 기록' },
    { v: 'day', label: '평일 낮', small: '15시 전' }
  ];

  var data = null;
  var byId = {};
  var LIMIT = 105000;
  var state = { age: 'all', when: [], centers: [], limitOnly: true, sort: 'time' };
  var plan = [];
  var firstRoute = true;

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
  function toMin(t) {
    if (!t) return null;
    var p = t.split(':');
    return parseInt(p[0], 10) * 60 + parseInt(p[1], 10);
  }
  function storageGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function storageSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* 저장 불가 환경 */ } }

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
  function centerName(id) { return data.meta.centers[id].name; }
  function centerArea(id) { return data.meta.centers[id].area; }

  /* ---------- 거르기 ---------- */
  // ignoreAge: 나이 조건만 빼고 볼 때(나이 자료가 없는 반 수 세기)
  function matches(c, ignoreWhen, ignoreAge) {
    if (state.centers.length && state.centers.indexOf(c.center) < 0) return false;
    // 끝난 방학 특강·지난 기록은 담을 수 없는 기록이라 한도 조건을 걸지 않는다
    if (state.limitOnly && !c.ended && !c.record_months && !c.within_limit) return false;
    // 나이를 고르면 나이 자료가 없는 반은 뺀다
    if (!ignoreAge && state.age !== 'all' && c.ages.indexOf(state.age) < 0) return false;
    if (!ignoreWhen && state.when.length) {
      var w = whenOf(c);
      if (!state.when.some(function (x) { return w.indexOf(x) >= 0; })) return false;
    }
    return true;
  }
  function sortList(list) {
    var order = ['swim', 'olsc', 'ilsan', 'bundang'];
    return list.slice().sort(function (a, b) {
      if (state.sort === 'fee') {
        var fa = a.fee == null ? 1e9 : a.fee, fb = b.fee == null ? 1e9 : b.fee;
        if (fa !== fb) return fa - fb;
      }
      var ta = toMin(a.start) || 9999, tb = toMin(b.start) || 9999;
      if (ta !== tb) return ta - tb;
      var oa = order.indexOf(a.center), ob = order.indexOf(b.center);
      if (oa !== ob) return oa - ob;
      return a.name < b.name ? -1 : 1;
    });
  }

  /* ---------- 카드 ---------- */
  function fact(dl, label, main, sub) {
    var row = el('div');
    row.appendChild(el('dt', null, label));
    var dd = el('dd');
    if (typeof main === 'string') dd.appendChild(document.createTextNode(main)); else dd.appendChild(main);
    if (sub) dd.appendChild(el('span', 'sub', sub));
    row.appendChild(dd);
    dl.appendChild(row);
  }
  function card(c, opts) {
    opts = opts || {};
    var picked = plan.indexOf(c.id) >= 0;
    var a = el('article', 'card' + (picked ? ' is-picked' : ''));
    var top = el('div', 'card-top');
    top.appendChild(el('span', 'sport', c.sport));
    top.appendChild(el('span', 'center', centerName(c.center) + ' · ' + centerArea(c.center)));
    a.appendChild(top);
    a.appendChild(el('h3', 'cname', c.name));

    var dl = el('dl', 'facts');
    var time = c.start ? c.start + '–' + (c.end || '') : '시각 미기재';
    fact(dl, '요일·시각', daysText(c.days) + ' ' + time,
      c.free_use ? c.free_use + ' (당월 회원, 수업 요일 아님)' : '');
    if (c.ages.length) {
      fact(dl, '나이', c.age_text, { '센터 안내': '센터 요금 안내 기준', '대상 열': '대상 열 기준' }[c.age_basis] || '강좌명 기준');
    } else {
      fact(dl, '나이', '자료에 없음', '나이 조건은 센터에 확인하세요');
    }
    var feeBox = el('span');
    feeBox.appendChild(el('span', 'fee num', won(c.fee)));
    fact(dl, c.vacation ? '특강 수강료' : '월 수강료', feeBox, c.fee_note || '');
    fact(dl, '정원', (c.capacity != null ? c.capacity + '명' : '미기재'), '모집 인원이며 잔여석이 아닙니다');
    a.appendChild(dl);

    var badges = el('div', 'badges');
    // 방학 특강 금액은 특강 기간 전체 금액이라 월 한도와 같은 배지로 견주지 않는다
    if (!c.vacation) {
      if (c.within_limit) {
        badges.appendChild(el('span', 'badge badge-ok', '월 10만 5천 원 이하'));
      } else if (c.fee != null) {
        badges.appendChild(el('span', 'badge', '한도보다 ' + korWon(c.fee - LIMIT) + ' 많음'));
      }
    }
    if (c.target_source === '추정') badges.appendChild(el('span', 'badge badge-est', '대상 추정'));
    if (c.vacation) badges.appendChild(el('span', 'badge', '방학 특강'));
    if (c.ended) badges.appendChild(el('span', 'badge badge-past', '끝난 특강'));
    else if (opts.past) badges.appendChild(el('span', 'badge badge-past', '지난 기록'));
    a.appendChild(badges);

    var foot = el('div', 'card-foot');
    if (opts.past) {
      foot.appendChild(el('span', 'card-month', (c.record_months || []).map(monthKo).join(', ') + ' 개설 기록'));
    } else if (c.ended) {
      foot.appendChild(el('span', 'card-month', monthKo(c.record_month) + ' 자료 · 특강 기간이 끝나 담을 수 없습니다'));
    } else {
      foot.appendChild(el('span', 'card-month', monthKo(c.record_month) + ' 자료 기준'));
      var btn = el('button', 'btn', picked ? '담음 · 빼기' : '담기');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', picked ? 'true' : 'false');
      btn.setAttribute('aria-label', (picked ? '짜 보기에서 빼기: ' : '짜 보기에 담기: ') + c.name);
      btn.addEventListener('click', function () { togglePlan(c.id); });
      foot.appendChild(btn);
    }
    a.appendChild(foot);
    return a;
  }

  /* ---------- 화면 1 ---------- */
  function buildChips() {
    var ageBox = $('ageChips');
    AGE_OPTIONS.forEach(function (o) {
      ageBox.appendChild(chip('radio', 'age', o.v, o.label, o.small, state.age === o.v, function () {
        state.age = o.v; renderFind();
      }));
    });
    var whenBox = $('whenChips');
    WHEN_OPTIONS.forEach(function (o) {
      whenBox.appendChild(chip('checkbox', 'when', o.v, o.label, o.small, state.when.indexOf(o.v) >= 0, function (ev) {
        toggleIn(state.when, o.v, ev.target.checked); renderFind();
      }));
    });
    var cBox = $('centerChips');
    ['swim', 'olsc', 'ilsan', 'bundang'].forEach(function (id) {
      var c = data.meta.centers[id];
      cBox.appendChild(chip('checkbox', 'center', id, c.name, c.area, state.centers.indexOf(id) >= 0, function (ev) {
        toggleIn(state.centers, id, ev.target.checked); renderFind();
      }));
    });
    $('limitOnly').addEventListener('change', function (ev) { state.limitOnly = ev.target.checked; renderFind(); });
    $('sortBy').addEventListener('change', function (ev) { state.sort = ev.target.value; renderFind(); });
    $('filters').addEventListener('submit', function (ev) { ev.preventDefault(); });
  }
  function chip(type, name, value, label, small, checked, onChange) {
    var lab = el('label', 'chip');
    var inp = document.createElement('input');
    inp.type = type; inp.name = name; inp.value = value; inp.checked = !!checked;
    inp.addEventListener('change', onChange);
    var span = el('span');
    span.appendChild(document.createTextNode(label));
    if (small) span.appendChild(el('small', null, small));
    lab.appendChild(inp); lab.appendChild(span);
    return lab;
  }
  function toggleIn(arr, v, on) {
    var i = arr.indexOf(v);
    if (on && i < 0) arr.push(v);
    if (!on && i >= 0) arr.splice(i, 1);
  }
  function setWhen(values) {
    state.when = values.slice();
    var inputs = document.querySelectorAll('#whenChips input');
    for (var i = 0; i < inputs.length; i++) inputs[i].checked = state.when.indexOf(inputs[i].value) >= 0;
    renderFind();
    $('cards').scrollIntoView({ block: 'start' });
  }

  function openCourses() { return data.courses.filter(function (c) { return !c.ended; }); }
  function endedCourses() { return data.courses.filter(function (c) { return c.ended; }); }

  function renderIntro() {
    var cs = openCourses();
    var n = cs.length;
    var lim = cs.filter(function (c) { return c.within_limit; }).length;
    var weekend = cs.filter(function (c) { return whenOf(c).indexOf('weekend') >= 0; }).length;
    var vac = endedCourses().length;
    var after = cs.filter(function (c) { return whenOf(c).indexOf('after') >= 0; });
    var peak = after.filter(function (c) { return c.hour === 16 || c.hour === 17; }).length;

    $('leadText').textContent = '송파·일산·분당 공공 스포츠센터 네 곳의 어린이·청소년 반을 한곳에 모았습니다. ' +
      '아이 나이와 데려다 줄 수 있는 때를 고르면, 월 수강료가 스포츠강좌이용권 월 한도(10만 5천 원) 안에 드는 반을 먼저 보여 줍니다.';
    var figs = $('figures');
    figs.textContent = '';
    [[n, '네 센터 지금 아이 반'], [lim, '월 10만 5천 원 이하', true], [weekend, '토·일 정규 반']].forEach(function (f) {
      var li = el('li', f[2] ? 'is-accent' : '');
      li.appendChild(el('span', 'figure-n', f[0] + '개'));
      li.appendChild(el('span', 'figure-l', f[1]));
      figs.appendChild(li);
    });
    var hint = $('scheduleHint');
    hint.textContent = '';
    hint.appendChild(document.createTextNode('아이 반은 하교 뒤 시각에 맞춰 평일 16~17시에 가장 많이 열립니다(' + peak + '개). 평일에 데려다 주기 어렵다면 '));
    var b1 = el('button', null, '토·일 반 ' + weekend + '개');
    b1.type = 'button';
    b1.addEventListener('click', function () { setWhen(['weekend']); });
    hint.appendChild(b1);
    hint.appendChild(document.createTextNode('를 보세요. '));
    if (vac) {
      var b2 = el('button', null, '지난 방학 특강 ' + vac + '개');
      b2.type = 'button';
      b2.addEventListener('click', function () { setWhen(['vacation']); });
      hint.appendChild(b2);
      hint.appendChild(document.createTextNode('는 이미 끝난 반이라 담을 수 없지만, 다음 방학에 어떤 반이 열릴지 가늠할 수 있습니다.'));
    }
  }

  function renderFind() {
    var open = openCourses();
    var list = sortList(open.filter(function (c) { return matches(c); }));
    var box = $('cards');
    box.textContent = '';
    var unknownAge = state.age !== 'all' ? open.filter(function (c) { return !c.ages.length && matches(c, false, true); }).length : 0;
    var showPast = state.when.indexOf('vacation') >= 0;
    var ended = showPast ? sortList(endedCourses().filter(function (c) { return matches(c); })) : [];
    var count = $('resultCount');
    count.textContent = '조건에 맞는 반 ' + list.length + '개';
    if (ended.length) count.appendChild(el('span', 'muted', ' · 지난 방학 특강 ' + ended.length + '개는 아래 기록에 따로 있습니다'));
    if (unknownAge) count.appendChild(el('span', 'muted', ' · 나이 자료가 없는 반 ' + unknownAge + '개는 "전체"에서 볼 수 있습니다'));
    if (!list.length) {
      var em = el('div', 'empty');
      var onlyVac = state.when.length === 1 && showPast;
      em.appendChild(el('p', null, onlyVac
        ? '지금 신청할 수 있는 방학 특강은 아직 공개 자료에 없습니다. 아래 지난 기록을 보세요.'
        : '조건에 맞는 반이 없습니다. 나이나 때를 넓혀 보세요.'));
      if (state.limitOnly && !onlyVac) {
        var b = el('button', 'btn btn-ghost', '한도를 넘는 반도 보기');
        b.type = 'button';
        b.addEventListener('click', function () { $('limitOnly').checked = false; state.limitOnly = false; renderFind(); });
        em.appendChild(b);
      }
      box.appendChild(em);
    } else {
      var frag = document.createDocumentFragment();
      list.forEach(function (c) { frag.appendChild(card(c)); });
      box.appendChild(frag);
    }
    // 방학 특강을 고르면 끝난 방학 특강과 지난 겨울방학 기록을 아래에 따로(담기 불가)
    var pastBlock = $('pastBlock');
    if (showPast) {
      var ebox = $('endedCards');
      ebox.textContent = '';
      ended.forEach(function (c) { ebox.appendChild(card(c)); });
      if (!ended.length) ebox.appendChild(el('p', 'empty', '조건에 맞는 지난 방학 특강이 없습니다.'));
      var past = sortList(data.past_winter.filter(function (c) { return matches(c, true); }));
      var pbox = $('pastCards');
      pbox.textContent = '';
      past.forEach(function (c) { pbox.appendChild(card(c, { past: true })); });
      if (!past.length) pbox.appendChild(el('p', 'empty', '조건에 맞는 지난 기록이 없습니다.'));
      pastBlock.hidden = false;
    } else {
      pastBlock.hidden = true;
    }
  }

  /* ---------- 화면 2 ---------- */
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
  function togglePlan(id) {
    if (byId[id] && byId[id].ended) return;
    var i = plan.indexOf(id);
    if (i >= 0) plan.splice(i, 1); else plan.push(id);
    savePlan();
    renderFind();
    renderPlan();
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

  function renderPlan() {
    var items = plan.map(function (id) { return byId[id]; }).filter(Boolean);
    var countBadge = $('planCount');
    countBadge.hidden = !items.length;
    countBadge.textContent = items.length;

    var total = items.reduce(function (s, c) { return s + (c.fee || 0); }, 0);
    var left = LIMIT - total;
    var sum = $('planSum');
    sum.textContent = '';
    sum.appendChild(el('h3', null, '담은 반 ' + items.length + '개 · 월 합계'));
    sum.appendChild(el('p', 'plan-total', won(total)));
    sum.appendChild(el('p', 'plan-sub', '이용권 월 한도 ' + won(LIMIT) + '과 금액만 견줍니다.'));
    var meter = el('div', 'meter');
    meter.setAttribute('role', 'img');
    meter.setAttribute('aria-label', '한도 ' + won(LIMIT) + ' 중 ' + won(total) + ' 사용');
    var fill = el('div', 'meter-fill' + (left < 0 ? ' is-over' : ''));
    fill.style.width = Math.min(100, Math.round(total / LIMIT * 100)) + '%';
    meter.appendChild(fill);
    sum.appendChild(meter);
    var scale = el('div', 'meter-scale');
    scale.appendChild(el('span', 'num', '0원'));
    scale.appendChild(el('span', 'num', won(LIMIT)));
    sum.appendChild(scale);
    if (left >= 0) {
      sum.appendChild(el('p', 'plan-left num', '한도까지 ' + won(left)));
      sum.appendChild(el('p', 'plan-left-note', '이용권 잔액이 아닙니다'));
    } else {
      sum.appendChild(el('p', 'plan-left is-over num', '한도보다 ' + won(-left) + ' 많음'));
      sum.appendChild(el('p', 'plan-foot', '한도를 넘는 금액을 어떻게 내는지는 센터와 이용권 누리집에 확인하세요.'));
    }
    sum.appendChild(el('p', 'plan-foot', '금액은 ' + Array.from(new Set(items.map(function (c) { return monthKo(c.record_month); }))).join(', ') + ' 자료 기준입니다.'));
    if (!items.length) sum.lastChild.textContent = '반을 담으면 월 합계와 한도까지 금액이 여기에 나옵니다.';

    var warn = $('planWarn');
    warn.textContent = '';
    overlaps(items).forEach(function (o) {
      var w = el('div', 'warn');
      w.appendChild(el('p', null, '시간이 겹칩니다: ' + o[0].name + ' / ' + o[1].name + ' (' + o[2].join('·') + '요일)'));
      warn.appendChild(w);
    });
    if (items.some(function (c) { return c.vacation; })) {
      var v = el('div', 'warn');
      v.appendChild(el('p', null, '방학 특강 금액은 특강 기간 전체 금액입니다. 월 합계에 그대로 더했습니다.'));
      warn.appendChild(v);
    }

    var ol = $('planList');
    ol.textContent = '';
    items.forEach(function (c) {
      var li = el('li', 'plan-item');
      var left = el('div');
      left.appendChild(el('h4', null, c.name));
      left.appendChild(el('p', null, c.sport + ' · ' + centerName(c.center)));
      left.appendChild(el('p', null, daysText(c.days) + ' ' + (c.start || '') + '–' + (c.end || '') + (c.free_use ? ' · ' + c.free_use : '')));
      li.appendChild(left);
      li.appendChild(el('p', 'pi-fee num', won(c.fee)));
      var act = el('div', 'pi-actions');
      var rm = el('button', 'btn btn-ghost', '빼기');
      rm.type = 'button';
      rm.setAttribute('aria-label', '빼기: ' + c.name);
      rm.addEventListener('click', function () { togglePlan(c.id); });
      act.appendChild(rm);
      li.appendChild(act);
      ol.appendChild(li);
    });
    $('planEmpty').hidden = items.length > 0;
    $('shareBox').hidden = !items.length;

    var centersInPlan = items.length ? Array.from(new Set(items.map(function (c) { return c.center; }))) : ['swim', 'olsc', 'ilsan', 'bundang'];
    var cl = $('contactList');
    cl.textContent = '';
    centersInPlan.forEach(function (id) {
      var c = data.meta.centers[id];
      var li = el('li');
      li.appendChild(el('strong', null, c.name + ' · ' + c.area));
      var a = el('a', null, '요금·시간 안내 페이지');
      a.href = c.info_url; a.target = '_blank'; a.rel = 'noopener';
      li.appendChild(a);
      li.appendChild(document.createTextNode(' · 전화 ' + c.phone + ' '));
      li.appendChild(el('span', 'muted', '(이용권 등록 연락처)'));
      cl.appendChild(li);
    });
  }

  function shareUrl() {
    return window.location.origin + window.location.pathname + '?pick=' + encodeURIComponent(plan.join(',')).replace(/%2C/g, ',') + '#plan';
  }

  /* ---------- 화면 3 ---------- */
  function renderNote() {
    var m = data.meta;
    var rows = $('srcRows');
    rows.textContent = '';
    ['swim', 'olsc', 'ilsan', 'bundang'].forEach(function (id) {
      var c = m.centers[id];
      var tr = el('tr');
      var td0 = el('td', 'num');
      var a = el('a', null, c.portal_id);
      a.href = 'https://www.data.go.kr/data/' + c.portal_id + '/fileData.do'; a.target = '_blank'; a.rel = 'noopener';
      td0.appendChild(a);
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
    var minH = hours[0], maxH = hours[hours.length - 1];
    var heat = $('heat');
    Array.prototype.slice.call(heat.querySelectorAll('thead,tbody')).forEach(function (n) { n.remove(); });
    var thead = el('thead'), hr = el('tr');
    hr.appendChild(el('th', null, '시작'));
    ALL_DAYS.forEach(function (d) { var th = el('th', null, d); th.scope = 'col'; hr.appendChild(th); });
    thead.appendChild(hr);
    heat.appendChild(thead);
    var tbody = el('tbody');
    for (var h = minH; h <= maxH; h++) {
      if (hours.indexOf(h) < 0) continue;  // 반이 하나도 없는 시각은 줄을 만들지 않음
      var tr = el('tr');
      var th = el('th', 'num', h + '시');
      th.scope = 'row';
      tr.appendChild(th);
      ALL_DAYS.forEach(function (d) {
        var v = grid[h + '|' + d] || 0;
        var td = el('td', v ? '' : 'z', String(v));
        if (v) {
          var t = v / maxV;
          // 종이색에서 운동장 초록으로 4단계
          var steps = ['#e2ecdd', '#bcd4b3', '#7fab79', '#2d6a3a'];
          var idx = Math.min(3, Math.floor(t * 4));
          td.style.background = steps[idx];
          td.style.borderColor = steps[idx];
          td.style.color = idx === 3 ? '#ffffff' : '#1f1d19';
        }
        td.setAttribute('aria-label', d + '요일 ' + h + '시 ' + v + '개');
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    heat.appendChild(tbody);
    var peak = 0;
    [16, 17].forEach(function (h) { WEEKDAYS.forEach(function (d) { peak += grid[h + '|' + d] || 0; }); });
    var wkEnd = 0;
    Object.keys(grid).forEach(function (k) { if (/\|(토|일)$/.test(k)) wkEnd += grid[k]; });
    $('heatLead').textContent = '방학 특강을 뺀 아이 반 ' + regular.length + '개를 수업 요일마다 한 칸씩 세면 ' + total + '칸입니다. 그중 ' +
      Math.round(peak / total * 100) + '%가 평일 16~17시 시작으로, 하교 시각에 맞춘 편성입니다. 토·일은 ' + wkEnd + '칸입니다.';

    var vb = m.vacation_by_month || {};
    var vt = $('vacTable');
    Array.prototype.slice.call(vt.querySelectorAll('thead,tbody')).forEach(function (n) { n.remove(); });
    var vh = el('thead'), vhr = el('tr');
    vhr.appendChild(el('th', null, '개설 월'));
    vhr.appendChild(el('th', null, '방학 특강 반'));
    vh.appendChild(vhr); vt.appendChild(vh);
    var vbd = el('tbody');
    Object.keys(vb).sort().forEach(function (k) {
      var tr = el('tr');
      tr.appendChild(el('td', 'num', monthKo(k)));
      tr.appendChild(el('td', 'num', vb[k] + '개'));
      vbd.appendChild(tr);
    });
    vt.appendChild(vbd);
    $('vacLead').textContent = '2025년 이후 네 센터 아이 반 가운데 방학 특강(강좌명에 "방학·방특")이 개설된 달입니다. 1·2월과 7월에 몰립니다. 같은 반이 두 달에 걸치면 두 번 셉니다.';

    var links = $('srcLinks');
    links.textContent = '';
    ['swim', 'olsc', 'ilsan', 'bundang'].forEach(function (id, i) {
      var c = m.centers[id];
      if (i) links.appendChild(document.createTextNode(' · '));
      var a = el('a', null, c.short + ' ' + c.portal_id);
      a.href = 'https://www.data.go.kr/data/' + c.portal_id + '/fileData.do'; a.target = '_blank'; a.rel = 'noopener';
      links.appendChild(a);
    });
  }

  /* ---------- 공통 ---------- */
  function renderBand() {
    var m = data.meta.centers;
    $('bandMonths').textContent = ['swim', 'olsc', 'ilsan', 'bundang'].map(function (id) {
      return BAND_NAME[id] + ' ' + monthKo(m[id].snapshot_month);
    }).join(' · ');
    $('genDate').textContent = data.meta.generated_at;
  }

  function route() {
    var r = (window.location.hash || '#find').slice(1);
    if (['find', 'plan', 'note'].indexOf(r) < 0) r = 'find';
    ['find', 'plan', 'note'].forEach(function (v) { $('view-' + v).hidden = v !== r; });
    var tabs = document.querySelectorAll('.tabs a');
    for (var i = 0; i < tabs.length; i++) {
      if (tabs[i].getAttribute('data-route') === r) tabs[i].setAttribute('aria-current', 'page');
      else tabs[i].removeAttribute('aria-current');
    }
    if (!firstRoute) {
      var h = $('h-' + r);
      if (h) h.focus();
      window.scrollTo(0, 0);
    }
    firstRoute = false;
  }

  // 주소로 찾기 조건 넘기기: ?age=low&when=after&center=swim,olsc
  function readQuery() {
    var q = new URLSearchParams(window.location.search);
    var age = q.get('age');
    if (age && AGE_OPTIONS.some(function (o) { return o.v === age; })) state.age = age;
    var okWhen = WHEN_OPTIONS.map(function (o) { return o.v; });
    (q.get('when') || '').split(',').forEach(function (v) { if (okWhen.indexOf(v) >= 0 && state.when.indexOf(v) < 0) state.when.push(v); });
    (q.get('center') || '').split(',').forEach(function (v) { if (data.meta.centers[v] && state.centers.indexOf(v) < 0) state.centers.push(v); });
    if (q.get('limit') === 'all') state.limitOnly = false;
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
    if (!state.limitOnly) $('limitOnly').checked = false;
    loadPlan();
    renderBand();
    buildChips();
    renderIntro();
    renderFind();
    renderPlan();
    renderNote();
    $('copyLink').addEventListener('click', function () {
      var url = shareUrl();
      var msg = $('shareMsg');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { msg.textContent = '링크를 복사했습니다.'; },
          function () { msg.textContent = url; });
      } else {
        msg.textContent = url;
      }
    });
    $('clearPlan').addEventListener('click', function () { plan = []; savePlan(); renderFind(); renderPlan(); });
    window.addEventListener('hashchange', route);
    route();
  }

  fetch(DATA_URL)
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(init)
    .catch(function () {
      $('loadError').hidden = false;
      route();
    });
})();
