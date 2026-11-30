/* 아이 운동 강좌 찾기: 정적 페이지 스크립트(빌드 도구 없음) */
(function () {
  'use strict';

  var DATA_URL = 'data/kids_now.json';
  var PLAN_KEY = 'kidsPlan.v1';
  var VIEW_KEY = 'kidsFindView.v1';
  var SITE = '아이 운동 강좌 찾기';
  var PAGE = 20;
  var WEEKDAYS = ['월', '화', '수', '목', '금'];
  var ALL_DAYS = ['월', '화', '수', '목', '금', '토', '일'];
  var CENTER_ORDER = ['swim', 'olsc', 'ilsan', 'bundang'];
  // 공공데이터포털에 올라간 데이터 이름 그대로
  var PORTAL_NAME = { swim: '올림픽수영장 강좌정보', olsc: '올림픽스포츠센터 강좌정보', ilsan: '일산스포츠센터 강좌정보', bundang: '분당스포츠센터 강좌정보' };
  // 결과 위 자료 시점에만 쓰는 짧은 센터 이름
  var TAIL_NAME = { swim: '올림픽수영장', olsc: '올림픽공원', ilsan: '일산', bundang: '분당' };
  var VIEW_TITLE = { find: '우리 아이 반 찾기', plan: '담은 반', note: '자료 설명' };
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
    { v: 'day', label: '평일 낮', small: '15시 전' }
  ];

  var data = null;
  var byId = {};
  var LIMIT = 105000;
  var state = { age: 'all', sports: [], when: [], centers: [], limitOnly: true, sort: 'time' };
  var plan = [];
  var undoPlan = null;
  var pendingShare = null;   // 공유 링크로 받은 반(받는 사람이 이미 담은 반이 있을 때 고르게 함)
  var currentRoute = null;
  var findScrollY = 0;
  var shown = PAGE;          // 반 찾기 목록에 지금 그린 수
  var findList = [];
  var pastOpen = false;
  var wideMQ = window.matchMedia('(min-width: 960px)');
  var shortMQ = window.matchMedia('(max-height: 28em)');

  /* ---------- 작은 도우미 ---------- */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function icon(cls) { var i = el('i', 'svg-icon ' + cls); i.setAttribute('aria-hidden', 'true'); return i; }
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
  // 화면 낭독용 시작 시각: "16:00" → "16시", "16:30" → "16시 30분"
  function startSpoken(c) {
    if (!c.start) return '';
    var p = c.start.split(':'), h = parseInt(p[0], 10), m = parseInt(p[1], 10);
    return h + '시' + (m ? ' ' + m + '분' : '');
  }
  // 이름이 같은 반을 낭독으로 구분하는 꼬리: "올림픽수영장, 화·목 16시"
  function slotSpoken(c) {
    var t = daysText(c.days), s = startSpoken(c);
    return center(c.center).name + ', ' + t + (s ? ' ' + s : '');
  }
  function toMin(t) {
    if (!t) return null;
    var p = t.split(':');
    return parseInt(p[0], 10) * 60 + parseInt(p[1], 10);
  }
  function storageGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function storageSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* 저장 불가 환경 */ } }
  function sessionGet(k) { try { return JSON.parse(window.sessionStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function sessionSet(k, v) { try { window.sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 저장 불가 환경 */ } }
  function announce(msg) {
    var s = $('srStatus');
    s.textContent = '';
    window.setTimeout(function () { s.textContent = msg; }, 30);
  }
  function telHref(phone) { return 'tel:' + String(phone).replace(/\(.*\)/, '').replace(/[^0-9]/g, ''); }
  function phoneShown(phone) { return String(phone).replace('(', ' ('); }
  // 새 창 링크: 제목 속성과 화면 낭독용 "(새 창)"을 함께 붙인다
  function extLink(href, text, cls) {
    var a = el('a', cls || null);
    a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.title = '새 창 열림';
    a.appendChild(document.createTextNode(text));
    a.appendChild(el('span', 'visually-hidden', '(새 창)'));
    return a;
  }
  // 센터 전화 단추: 보이는 글자(번호)로 이름이 시작하게 하고, 센터 이름은 낭독용으로 뒤에 붙인다
  // more: 반 한 줄에서 같은 센터의 다른 반과 구분하는 낭독용 꼬리
  function telButton(cm, prefix, cls, more) {
    var a = el('a', cls || 'krds-btn small tertiary tel-btn');
    a.href = telHref(cm.phone);
    a.appendChild(icon('ico-call'));
    a.appendChild(document.createTextNode((prefix || '') + phoneShown(cm.phone)));
    a.appendChild(el('span', 'visually-hidden', ' ' + cm.name + '에 전화' + (more || '')));
    return a;
  }
  function mapLink(cm) {
    return extLink('https://map.naver.com/p/search/' + encodeURIComponent(cm.name), '지도에서 위치 보기', 'krds-btn small text');
  }
  // 긴 센터 이름은 "스포츠센터" 앞에서 줄을 바꿀 수 있게
  function centerNameNode(name) {
    var f = document.createDocumentFragment();
    var i = name.indexOf('스포츠센터');
    if (i > 0) {
      f.appendChild(document.createTextNode(name.slice(0, i)));
      f.appendChild(document.createElement('wbr'));
      f.appendChild(document.createTextNode(name.slice(i)));
    } else f.appendChild(document.createTextNode(name));
    return f;
  }

  function whenOf(c) {
    var out = [];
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
  // 받침에 따라 "와/과"
  function wa(word) {
    var t = String(word).replace(/[\s)]+$/, '').replace(/\([^()]*$/, '').trim();
    var ch = t.charAt(t.length - 1), code = ch.charCodeAt(0);
    var bat;
    if (code >= 0xac00 && code <= 0xd7a3) bat = (code - 0xac00) % 28 !== 0;
    else if (/[0-9]/.test(ch)) bat = '0136781'.indexOf(ch) >= 0;
    else bat = /[LMNlmn]/.test(ch);
    return word + (bat ? '과' : '와');
  }

  /* ---------- 반 이름 다듬기(화면 표시만, 자료는 그대로) ---------- */
  // 원래 강좌명에는 번호, 시각, 요일, 출생 연도, 레인이 섞여 있다. 이 값들은 반 한 줄의 다른 칸에 이미 있으므로
  // 화면 이름에서는 빼고, 원래 이름은 "센터 표기"로 그대로 보여 준다.
  var SPORT_WORD = { swim: /수영/, skate: /피겨|스피드|스케이트/, basket: /농구/, badminton: /배드민턴/, kendo: /검도/ };
  var SPORT_LABEL = { swim: '수영', skate: '스케이트', basket: '농구', badminton: '배드민턴', kendo: '검도' };
  var DAY_RUN = /^(?:[월화수목금토일](?:요일)?[.,·~]?)+$/;
  function isAgeToken(p) { return /^초등[\d~중학년]*$/.test(p) || /^\d+~\d+세$/.test(p) || /^(오전|오후)$/.test(p) || /자유$/.test(p); }
  function displayName(c) {
    if (c._dn) return c._dn;
    var s = String(c.name), prev;
    do {
      prev = s;
      s = s.replace(/^\s*(?:\d{2}\.\s*|\((?:\d+월)?신설\)\s*|\(방특연계\)\s*|\(?\d차\)?\s*\/?\s*|\/\s*)/, '');
    } while (s !== prev);
    // 방학 특강의 "/월~금/7.27~8.14/15회/19년~11년생" 꼬리
    // "오리발 월/금"의 '/'는 요일 구분이라 아래 '/' 나누기 전에 쉼표로
    s = s.replace(/오리발\s*=?\s*[월화수목금토일](?:\s*[\/,]\s*[월화수목금토일])+(?![가-힣])/g, function (m) { return m.replace(/\//g, ','); });
    s = s.split('/').filter(function (seg) {
      var t = seg.trim();
      return t && !DAY_RUN.test(t) && !/^\d{1,2}\.\d{1,2}~\d{1,2}\.\d{1,2}$/.test(t) && !/^\d+회$/.test(t) && !/^\d{2}년?생?~\d{2}년생?$/.test(t);
    }).join(' ');
    s = s.replace(/[\[(]?\s*\d{2}년?생?\s*~\s*\d{2}년생?\s*[\])]?/g, ' ');
    s = s.replace(/\((?:메인풀|보조풀)[^)]*\)/g, ' ').replace(/\[할인없음\]/g, ' ');
    s = s.replace(/\d{1,2}:\d{2}\s*~\s*\d{1,2}:\d{2}/g, ' ').replace(/\d{4}-\d{4}/g, ' ').replace(/\d{1,2}시/g, ' ');
    // 오리발 요일: 수업 요일과 같으면 "오리발"만
    var ORI = /[\/,]?\s*오리발\s*=?\s*([월화수목금토일](?:\s*,\s*[월화수목금토일])*)(?![가-힣])/g;
    var oriLabel = function (d) {
      var ds = d.replace(/[\s,]/g, '').split('');
      var same = ds.length === c.days.length && ds.every(function (x) { return c.days.indexOf(x) >= 0; });
      return same ? '오리발' : '오리발 ' + ds.join('·') + '요일';
    };
    // 괄호 안의 "(초등.접영.오리발=화)"는 괄호를 겹치지 않고 그 괄호 속 꼬리표 하나로 둔다
    s = s.replace(/\(([^()]*오리발[^()]*)\)/g, function (m, inner) {
      return '(' + inner.replace(ORI, function (m2, d) { return '.' + oriLabel(d); }) + ')';
    });
    s = s.replace(ORI, function (m, d) { return ' (' + oriLabel(d) + ') '; });
    // 괄호 속 꼬리표: 요일, 학년, 나이, 자유이용을 빼고 남은 말만
    s = s.replace(/\(([^()]*)\)/g, function (m, inner) {
      var parts = inner.split(/[.,]/).map(function (p) { return p.trim(); }).filter(function (p) {
        return p && !DAY_RUN.test(p) && !isAgeToken(p);
      }).map(function (p) { return p.replace(/^초등\d*~?(?=[가-힣])/, ''); });
      if (parts.length === 1 && /^(초|중|상|초중|중상|초중상)급$/.test(parts[0])) return ' ' + parts[0] + ' ';
      return parts.length ? ' (' + parts.join(', ') + ') ' : ' ';
    });
    // 괄호 밖 요일 묶음
    s = s.replace(/\([^)]*\)|[^()]+/g, function (m) {
      return m.charAt(0) === '(' ? m : m.replace(/(^|\s)(?:[월화수목금토일](?:요일)?[.,·~]?)+(?=$|[\s\[])/g, '$1');
    });
    s = s.replace(/방특/g, '방학 특강').replace(/배민/g, '배드민턴').replace(/스\.클라이밍/g, '스포츠클라이밍').replace(/중\.상급/g, '중·상급');
    s = s.replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/([^\s(])\(/g, '$1 (').replace(/\s+/g, ' ')
      .replace(/\s+([),])/g, '$1').replace(/\(\s+/g, '(').replace(/^[\s\/.,·-]+|[\s\/.,·-]+$/g, '');
    var g = sportOf(c), outside = s.replace(/\([^)]*\)/g, '');
    if (SPORT_WORD[g] && !SPORT_WORD[g].test(outside)) s = SPORT_LABEL[g] + ' ' + s;
    if (c.sport === '수영단기속성' && !/단기/.test(s)) s = s.replace(/^수영/, '수영 단기속성');
    s = s.trim();
    if (s.length < 2) s = SPORT_LABEL[g] || c.name;
    c._dn = s;
    return s;
  }

  /* ---------- 거르기 ---------- */
  // skip: 이 조건 하나만 빼고 셀 때(칩 옆 숫자, 결과 0개일 때 안내)
  function matches(c, skip, st) {
    skip = skip || {};
    st = st || state;
    if (!skip.center && st.centers.length && st.centers.indexOf(c.center) < 0) return false;
    // 끝난 방학 특강·지난 기록은 담을 수 없는 기록이라 한도 조건을 걸지 않는다
    if (!skip.limit && st.limitOnly && !c.ended && !c.record_months && !c.within_limit) return false;
    // 나이를 고르면 나이 자료가 없는 반은 뺀다
    if (!skip.age && st.age !== 'all' && c.ages.indexOf(st.age) < 0) return false;
    if (!skip.sport && st.sports.length && st.sports.indexOf(sportOf(c)) < 0) return false;
    if (!skip.when && st.when.length) {
      var w = whenOf(c);
      if (!st.when.some(function (x) { return w.indexOf(x) >= 0; })) return false;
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

  /* ---------- 나이 구간과 반 대상 ---------- */
  // 학년으로 센 범위: 0 이하 유아(5세 = -2, 7세 = 0), 1~6 초등, 7~9 중, 10~12 고
  var AGE_SPAN = { infant: [-2, 0], low: [1, 3], high: [4, 6], teen: [7, 12] };
  function gradeOf(k, n) { return (k === '중' ? 6 : k === '고' ? 9 : 0) + parseInt(n, 10); }
  // 반에 적힌 대상(age_text)을 학년 범위로. 범위를 알 수 없으면 null(안내하지 않음)
  function gradeSpan(c) {
    var t = String(c.age_text || ''), m;
    if ((m = t.match(/기준 (초|중|고)(\d)~(초|중|고)(\d)\)/))) return [gradeOf(m[1], m[2]), gradeOf(m[3], m[4])];
    if ((m = t.match(/기준 유아~(초|중|고)(\d)\)/))) return [-2, gradeOf(m[1], m[2])];
    if ((m = t.match(/^초등 (\d)학년~중학교 (\d)학년$/))) return [+m[1], 6 + +m[2]];
    if ((m = t.match(/^초등 (\d)~(\d)학년$/))) return [+m[1], +m[2]];
    if ((m = t.match(/^초등 (\d)학년 이상$/))) return [+m[1], 12];
    if (t === '초등학생') return [1, 6];
    if (t === '초등학생~중학생') return [1, 9];
    if ((m = t.match(/^(\d)~(\d)세$/))) return [+m[1] - 7, +m[2] - 7];
    return null;
  }
  // 고른 나이 구간의 일부만 받는 반: 결과에는 그대로 두고 대상 표기를 강조한다
  function agePartial(c) {
    if (state.age === 'all' || !c.ages.length) return false;
    var r = gradeSpan(c), b = AGE_SPAN[state.age];
    return !!(r && b && (r[0] > b[0] || r[1] < b[1]));
  }

  /* ---------- 반 한 줄 ---------- */
  function ageLine(c) {
    if (!c.ages.length) return '나이는 센터에 확인';
    // "2011~2019년생 (2026학년도 기준 초1~중3)" → "2011~2019년생 (초1~중3)" 화면 표시만 줄임
    var t = String(c.age_text).replace(/\(\d{4}학년도 기준 /, '(');
    if (c.target_source === '추정') return t + ' (센터에 확인)';
    return t;
  }
  function setPickButton(btn, c, picked) {
    btn.className = 'krds-btn small pick-btn ' + (picked ? 'tertiary is-on' : 'secondary');
    btn.textContent = '';
    if (picked) btn.appendChild(icon('i-check'));
    btn.appendChild(document.createTextNode(picked ? '담았어요' : '담기'));
    btn.appendChild(el('span', 'visually-hidden', ': ' + displayName(c) + ', ' + slotSpoken(c) + (picked ? ' (누르면 빼요)' : '')));
  }
  function row(c, opts) {
    opts = opts || {};
    var picked = plan.indexOf(c.id) >= 0;
    var li = el('li', 'row' + (picked && !opts.inPlan ? ' is-picked' : ''));
    li.setAttribute('data-id', c.id);
    li.setAttribute('data-name', c.name);
    var cm = center(c.center);

    var head = el('div', 'row-head');
    var h = el(opts.hl || 'h3', 'row-name', displayName(c));
    h.tabIndex = -1;
    head.appendChild(h);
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
    var partial = !opts.inPlan && agePartial(c);
    [cm.name, (partial ? '대상: ' : '') + ageLine(c), null].forEach(function (t, i) {
      if (i) meta.appendChild(el('span', 'visually-hidden', ', '));
      var item = el('span', 'row-meta-item' + (i === 1 ? ' row-age' + (partial ? ' is-partial' : '') : ''), t);
      if (i === 2) {
        // 정원은 자료의 정원 칸 그대로. 좁은 화면에서는 괄호가 다음 줄로 넘어갈 수 있게 한다
        item.appendChild(document.createTextNode('정원 ' + (c.capacity != null ? c.capacity + '명' : '미기재')));
        item.appendChild(document.createElement('wbr'));
        item.appendChild(el('span', 'nowrap', '(남은 자리 미확인)'));
      }
      meta.appendChild(item);
    });
    li.appendChild(meta);

    // 표시는 예외에만: 한도를 넘는 반, 특강 금액 안내, 시간 겹침
    if (!c.vacation && !c.within_limit && c.fee != null) {
      var over = el('p', 'row-flag is-over');
      over.appendChild(icon('i-warning'));
      over.appendChild(document.createTextNode('한도보다 ' + korWon(c.fee - LIMIT) + ' 많음'));
      li.appendChild(over);
    }
    if (c.vacation && c.fee_note) li.appendChild(el('p', 'row-flag', c.fee_note));
    if (opts.past) li.appendChild(el('p', 'row-flag', (c.record_months || []).map(monthKo).join(', ') + '에 열린 반'));
    (opts.clashes || []).forEach(function (o) {
      var f = el('p', 'row-flag is-over');
      f.appendChild(icon('ico-error-fill'));
      f.appendChild(document.createTextNode(wa(displayName(o.other)) + ' ' + o.days.join('·') + '요일 시간이 겹쳐요'));
      li.appendChild(f);
    });
    // 원래 강좌명은 접어 둔다(펼치면 센터가 쓴 이름 그대로)
    if (displayName(c) !== c.name) {
      var orig = el('details', 'row-orig');
      var sm = el('summary', null, '센터 표기 보기');
      sm.appendChild(el('span', 'visually-hidden', ': ' + displayName(c)));
      orig.appendChild(sm);
      orig.appendChild(el('p', 'row-orig-text', c.name));
      li.appendChild(orig);
    }

    if (!opts.past && !c.ended) {
      var act = el('div', 'row-act');
      if (opts.inPlan) {
        var rm = el('button', 'krds-btn small tertiary', '빼기');
        rm.type = 'button';
        rm.appendChild(el('span', 'visually-hidden', ': ' + displayName(c) + ', ' + slotSpoken(c)));
        rm.addEventListener('click', function () { removeFromPlan(c.id); });
        act.appendChild(rm);
      } else {
        var btn = el('button');
        btn.type = 'button';
        setPickButton(btn, c, picked);
        btn.addEventListener('click', function () { togglePlan(c.id, btn); });
        act.appendChild(btn);
      }
      act.appendChild(telButton(cm, null, null, ': ' + displayName(c) + ', ' + daysText(c.days) + (c.start ? ' ' + startSpoken(c) : '') + ' 반'));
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
    var l = el('span', 'chip-label');
    if (typeof label === 'string') l.textContent = label; else l.appendChild(label);
    lab.appendChild(l);
    if (small) lab.appendChild(el('span', 'chip-sub', small));
    var n = el('span', 'chip-n num');
    n.setAttribute('data-chip-n', name + ':' + value);
    lab.appendChild(n);
    // 숨긴 입력칸 대신 보이는 칩 전체가 막대 뒤에 가리지 않게
    inp.addEventListener('focus', function () { lab.scrollIntoView({ block: 'nearest' }); });
    wrap.appendChild(inp); wrap.appendChild(lab);
    return wrap;
  }
  function toggleIn(arr, v, on) {
    var i = arr.indexOf(v);
    if (on && i < 0) arr.push(v);
    if (!on && i >= 0) arr.splice(i, 1);
  }
  function buildChips() {
    // 다시 시도로 init이 또 불려도 칩이 두 벌 생기지 않게 비우고 새로 만든다
    ['ageChips', 'sportChips', 'whenChips', 'centerChips'].forEach(function (id) { $(id).textContent = ''; });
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
      cBox.appendChild(chip('checkbox', 'center', id, centerNameNode(c.name), c.area, state.centers.indexOf(id) >= 0, function (ev) {
        toggleIn(state.centers, id, ev.target.checked); onFilter();
      }));
    });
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
    shown = PAGE;
    writeQuery();
    renderFind();
  }

  // 칩 옆 숫자: 다른 조건은 그대로 두고 그 칩을 골랐을 때 나오는 반 수
  function chipCount(dim, v) {
    var open = openCourses();
    return open.filter(function (c) {
      if (!matches(c, (function () { var o = {}; o[dim] = 1; return o; })())) return false;
      if (dim === 'age') return v === 'all' || c.ages.indexOf(v) >= 0;
      if (dim === 'sport') return sportOf(c) === v;
      if (dim === 'when') return whenOf(c).indexOf(v) >= 0;
      return c.center === v;
    }).length;
  }
  function updateChipCounts() {
    function setN(key, n) {
      var s = document.querySelector('[data-chip-n="' + key + '"]');
      if (!s) return;
      s.textContent = n;
      s.appendChild(el('span', 'visually-hidden', '개'));
    }
    AGE_OPTIONS.forEach(function (o) { setN('age:' + o.v, chipCount('age', o.v)); });
    SPORT_OPTIONS.forEach(function (o) { setN('sport:' + o.v, chipCount('sport', o.v)); });
    WHEN_OPTIONS.forEach(function (o) { setN('when:' + o.v, chipCount('when', o.v)); });
    CENTER_ORDER.forEach(function (id) { setN('center:' + id, chipCount('center', id)); });
  }

  function labelOf(opts, v) {
    for (var i = 0; i < opts.length; i++) if (opts[i].v === v) return opts[i].label;
    return v;
  }
  function copyState() { return { age: state.age, sports: state.sports.slice(), when: state.when.slice(), centers: state.centers.slice(), limitOnly: state.limitOnly, sort: state.sort }; }
  function countFor(st) { var n = 0; openCourses().forEach(function (c) { if (matches(c, null, st)) n++; }); return n; }
  // 결과가 0개일 때: 조건 하나를 빼거나 더하면 몇 개가 되는지 단추로, 그리고 조건 모두 풀기
  function renderEmpty() {
    var box = $('emptyBox');
    box.textContent = '';
    box.appendChild(el('p', 'empty-title', '조건에 맞는 반이 없어요.'));
    box.appendChild(el('p', null, '나이나 때, 센터를 넓혀 보세요.'));
    var tries = [];
    function add(label, mut) {
      var st = copyState(); mut(st);
      var n = countFor(st);
      if (n > 0) tries.push({ label: label, n: n, st: st });
    }
    if (state.age !== 'all') add('나이 "' + labelOf(AGE_OPTIONS, state.age) + '" 빼기', function (st) { st.age = 'all'; });
    state.sports.forEach(function (v) { add('"' + labelOf(SPORT_OPTIONS, v) + '" 빼기', function (st) { toggleIn(st.sports, v, false); }); });
    state.when.forEach(function (v) { add('"' + labelOf(WHEN_OPTIONS, v) + '" 빼기', function (st) { toggleIn(st.when, v, false); }); });
    state.centers.forEach(function (v) { add('"' + center(v).name + '" 빼기', function (st) { toggleIn(st.centers, v, false); }); });
    // 칩 숫자가 0이 아닌 칩을 더하면 반이 생긴다
    if (state.when.length) WHEN_OPTIONS.forEach(function (o) { if (state.when.indexOf(o.v) < 0) add('"' + o.label + '" 더하기', function (st) { st.when.push(o.v); }); });
    if (state.centers.length) CENTER_ORDER.forEach(function (id) { if (state.centers.indexOf(id) < 0) add('"' + center(id).name + '" 더하기', function (st) { st.centers.push(id); }); });
    if (state.sports.length) SPORT_OPTIONS.forEach(function (o) { if (state.sports.indexOf(o.v) < 0) add('"' + o.label + '" 더하기', function (st) { st.sports.push(o.v); }); });
    tries = tries.sort(function (a, b) { return b.n - a.n; }).slice(0, 4);
    if (state.limitOnly) add('한도를 넘는 반도 보기', function (st) { st.limitOnly = false; });
    add('조건 모두 풀기', function (st) { st.age = 'all'; st.sports = []; st.when = []; st.centers = []; });
    var wrap = el('div', 'empty-actions');
    tries.forEach(function (t) {
      var b = el('button', 'krds-btn small tertiary', t.label + ' (' + t.n + '개)');
      b.type = 'button';
      b.addEventListener('click', function () {
        state.age = t.st.age; state.sports = t.st.sports; state.when = t.st.when; state.centers = t.st.centers; state.limitOnly = t.st.limitOnly;
        syncInputs(); onFilter();
        $('resultCount').focus();
      });
      wrap.appendChild(b);
    });
    box.appendChild(wrap);
    box.hidden = false;
  }

  function renderFind() {
    var open = openCourses();
    var list = sortList(open.filter(function (c) { return matches(c); }));
    findList = list;
    var unknownAge = state.age !== 'all' ? open.filter(function (c) { return !c.ages.length && matches(c, { age: 1 }); }).length : 0;

    var count = $('resultCount');
    count.setAttribute('data-n', list.length);
    count.textContent = '';
    count.appendChild(document.createTextNode('반 '));
    count.appendChild(el('strong', 'num', String(list.length)));
    count.appendChild(document.createTextNode('개'));

    renderResultsNote();
    var partialN = list.filter(agePartial).length;
    var ap = $('agePartial');
    ap.hidden = !partialN;
    ap.textContent = partialN ? '고른 나이의 일부만 받는 반도 있어요. 반에 적힌 대상 ' + (state.age === 'infant' ? '나이를' : '학년을') + ' 확인하세요.' : '';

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

    var box = $('cards');
    box.textContent = '';
    if (!list.length) {
      renderEmpty();
    } else {
      $('emptyBox').hidden = true;
      appendRows(0, Math.min(shown, list.length));
    }
    box.hidden = !list.length;
    renderMore();

    // 끝난 방학 특강과 지난 겨울방학 기록: 목록 아래 펼침(담기 불가). "때" 조건은 걸지 않는다
    var ended = sortList(endedCourses().filter(function (c) { return matches(c, { when: 1 }); }));
    var past = sortList(data.past_winter.filter(function (c) { return matches(c, { when: 1 }); }));
    var ebox = $('endedCards'), pbox = $('pastCards');
    ebox.textContent = ''; pbox.textContent = '';
    ended.forEach(function (c) { ebox.appendChild(row(c, { hl: 'h4' })); });
    if (!ended.length) ebox.appendChild(el('li', 'row-empty', '조건에 맞는 지난 방학 특강이 없어요.'));
    past.forEach(function (c) { pbox.appendChild(row(c, { past: true, hl: 'h4' })); });
    if (!past.length) pbox.appendChild(el('li', 'row-empty', '조건에 맞는 지난 기록이 없어요.'));
    $('pastN').textContent = ended.length + past.length;
    $('pastBlock').hidden = !(ended.length + past.length);
    $('pastBlock').open = pastOpen;
    updateChipCounts();
    updateBar();
  }
  function appendRows(from, to) {
    var frag = document.createDocumentFragment();
    for (var i = from; i < to; i++) frag.appendChild(row(findList[i]));
    $('cards').appendChild(frag);
  }
  function renderMore() {
    var left = findList.length - Math.min(shown, findList.length);
    var mb = $('moreBox');
    mb.hidden = left <= 0;
    if (left > 0) $('moreBtn').textContent = Math.min(PAGE, left) + '개 더 보기 (남은 반 ' + left + '개)';
  }
  function showMore() {
    var from = $('cards').children.length;
    shown = Math.min(findList.length, from + PAGE);
    appendRows(from, shown);
    renderMore();
    saveView();
    var first = $('cards').children[from];
    if (first) first.querySelector('.row-name').focus();
  }

  // 결과 위: 고른 센터(안 고르면 네 곳)의 자료 시점과 센터에 확인할 것. 목록 아래에는 센터별 시점
  function renderResultsNote() {
    var m = data.meta.centers;
    var ids = state.centers.length ? CENTER_ORDER.filter(function (id) { return state.centers.indexOf(id) >= 0; }) : CENTER_ORDER;
    var months = ids.map(function (id) { return m[id].snapshot_month; }).sort();
    var lo = months[0], hi = months[months.length - 1], when;
    if (lo === hi) when = monthKo(lo);
    else if (lo.slice(0, 4) === hi.slice(0, 4)) when = lo.slice(0, 4) + '년 ' + parseInt(lo.slice(5, 7), 10) + '~' + parseInt(hi.slice(5, 7), 10) + '월';
    else when = monthKo(lo) + '~' + monthKo(hi);
    var oldest = ids.filter(function (id) { return m[id].snapshot_month === lo; });
    // 고른 센터끼리 달이 다르면 가장 오래된 곳을 짧은 이름으로 붙인다
    var tail = lo !== hi && state.centers.length && oldest.length === 1 ? '(' + TAIL_NAME[oldest[0]] + ' ' + parseInt(lo.slice(5, 7), 10) + '월)' : '';
    $('resultsNote').textContent = when + tail + ' 공개 자료예요. 지금도 열리는지, 수강료와 이용권 결제는 센터에 물어보세요.';
    $('resultsSrc').textContent = '센터별 자료 시점: ' + ids.map(function (id) {
      return m[id].name + ' ' + monthKo(m[id].snapshot_month);
    }).join(', ') + '.';
  }

  /* ---------- 담기 ---------- */
  function validIds(ids) { return ids.filter(function (id, i) { return byId[id] && !byId[id].ended && ids.indexOf(id) === i; }); }
  function loadPlan() {
    var fromUrl = new URLSearchParams(window.location.search).get('pick');
    var stored = [];
    var raw = storageGet(PLAN_KEY);
    if (raw) { try { stored = validIds(JSON.parse(raw) || []); } catch (e) { stored = []; } }
    plan = stored;
    if (!fromUrl) return;
    var shared = validIds(fromUrl.split(','));
    if (!shared.length) return;
    var same = shared.length === stored.length && shared.every(function (id) { return stored.indexOf(id) >= 0; });
    if (!stored.length) { plan = shared; savePlan(); }
    else if (!same) pendingShare = shared;   // 받는 사람이 담아 둔 반이 있으면 묻는다
  }
  function savePlan() { storageSet(PLAN_KEY, JSON.stringify(plan)); }
  function planTotal() { return plan.reduce(function (s, id) { return s + ((byId[id] && byId[id].fee) || 0); }, 0); }
  function planStatusText() {
    var total = planTotal(), left = LIMIT - total;
    return '담은 반 ' + plan.length + '개, 월 합계 ' + won(total) + (plan.length ? (left >= 0 ? ', 한도까지 ' + won(left) : ', 한도보다 ' + won(-left) + ' 많음') : '');
  }
  // 계획이 바뀌면 지난 되돌리기와 안내 문구는 지운다
  function planChanged() {
    undoPlan = null;
    $('shareMsg').textContent = '';
  }
  // 반 찾기에서 담기·빼기: 목록을 다시 그리지 않고 그 줄만 바꾼다(초점 유지)
  function togglePlan(id, btn) {
    if (!byId[id] || byId[id].ended) return;
    var i = plan.indexOf(id), added = i < 0;
    if (added) plan.push(id); else plan.splice(i, 1);
    planChanged();
    savePlan();
    var rows = document.querySelectorAll('#cards .row[data-id="' + id + '"]');
    for (var k = 0; k < rows.length; k++) {
      rows[k].classList.toggle('is-picked', added);
      var b = rows[k].querySelector('.pick-btn');
      if (b) setPickButton(b, byId[id], added);
    }
    if (btn) btn.focus();
    renderPlan();
    announce((added ? '담았어요. ' : '뺐어요. ') + planStatusText() + '.');
  }
  // 담은 반 화면에서 빼기: 다음 줄의 빼기 단추(없으면 합계 제목)로 초점을 옮긴다
  function removeFromPlan(id) {
    var i = plan.indexOf(id);
    if (i < 0) return;
    var name = displayName(byId[id]);
    plan.splice(i, 1);
    planChanged();
    savePlan();
    renderPlan();
    syncFindRows();
    var rows = document.querySelectorAll('#planList .row');
    var next = rows[Math.min(i, rows.length - 1)];
    var target = next ? next.querySelector('.row-act button') : $('planSumTitle');
    if (target) target.focus();
    announce('뺐어요: ' + name + '. ' + planStatusText() + '.');
  }
  // 반 찾기 목록의 담기 단추만 계획에 맞춘다(목록을 다시 그리지 않아 펼친 "더 보기"와 위치가 남는다)
  function syncFindRows() {
    var rows = document.querySelectorAll('#cards .row');
    for (var k = 0; k < rows.length; k++) {
      var id = rows[k].getAttribute('data-id'), on = plan.indexOf(id) >= 0;
      rows[k].classList.toggle('is-picked', on);
      var b = rows[k].querySelector('.pick-btn');
      if (b) setPickButton(b, byId[id], on);
    }
    updateBar();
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

  function renderSharePrompt() {
    var box = $('sharePrompt');
    box.textContent = '';
    box.hidden = !pendingShare;
    if (!pendingShare) return;
    var shared = pendingShare;
    var h = el('h3', 'sub-title', '공유받은 반이 ' + shared.length + '개 있어요');
    h.id = 'sharePromptTitle';
    h.tabIndex = -1;
    box.appendChild(h);
    var ul = el('ul', 'plain-list');
    shared.forEach(function (id) { ul.appendChild(el('li', null, displayName(byId[id]) + ' (' + center(byId[id].center).name + ', 월 ' + won(byId[id].fee) + ')')); });
    box.appendChild(ul);
    box.appendChild(el('p', null, '지금 담아 둔 반 ' + plan.length + '개가 있어요. 공유받은 반으로 바꿀까요, 합칠까요?'));
    var acts = el('div', 'share-acts');
    function act(label, cls, fn) {
      var b = el('button', 'krds-btn small ' + cls, label);
      b.type = 'button';
      b.addEventListener('click', function () {
        fn();
        pendingShare = null;
        planChanged();
        savePlan();
        renderPlan();
        syncFindRows();
        $('planSumTitle').focus();
        announce(label + '. ' + planStatusText() + '.');
      });
      acts.appendChild(b);
    }
    act('공유받은 반으로 바꾸기', 'primary', function () { plan = shared.slice(); });
    act('합치기', 'secondary', function () { shared.forEach(function (id) { if (plan.indexOf(id) < 0) plan.push(id); }); });
    act('내가 담은 반 그대로 두기', 'tertiary', function () { });
    box.appendChild(acts);
  }

  function renderPlan() {
    var items = plan.map(function (id) { return byId[id]; }).filter(Boolean);
    var countBadge = $('planCount');
    countBadge.hidden = !items.length;
    countBadge.textContent = items.length;
    countBadge.appendChild(el('span', 'visually-hidden', '개'));
    var total = items.reduce(function (s, c) { return s + (c.fee || 0); }, 0);
    var left = LIMIT - total;

    renderSharePrompt();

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
      ov.appendChild(icon('ico-error-fill'));
      ov.appendChild(el('strong', 'num', '한도보다 ' + won(-left) + ' 많아요'));
      ov.appendChild(el('span', 'sum-left-note', '넘는 금액을 어떻게 내는지는 센터와 이용권 누리집에 확인하세요.'));
      sum.appendChild(ov);
    }
    if (items.length) {
      sum.appendChild(el('p', 'sum-foot', '금액은 ' + Array.from(new Set(items.map(function (c) { return monthKo(c.record_month); }))).join(', ') + ' 자료예요.'));
    }

    // 확인할 것은 상자 하나에 모으고, 시간 겹침은 그 반 줄에도 적는다
    var clash = {};
    var ovs = overlaps(items);
    ovs.forEach(function (o) {
      (clash[o[0].id] = clash[o[0].id] || []).push({ other: o[1], days: o[2] });
      (clash[o[1].id] = clash[o[1].id] || []).push({ other: o[0], days: o[2] });
    });
    var warn = $('planWarn');
    warn.textContent = '';
    var checks = [];
    if (ovs.length) {
      var names = [];
      ovs.forEach(function (o) { [o[0], o[1]].forEach(function (c) { var n = displayName(c); if (names.indexOf(n) < 0) names.push(n); }); });
      checks.push('시간이 겹치는 반이 있어요: ' + names.join(', ') + '.');
    }
    var areas = Array.from(new Set(items.map(function (c) { return center(c.center).area; })));
    if (areas.length > 1) checks.push(areas.join(', ') + ' 반을 함께 담았어요. 서로 멀리 떨어진 곳이라 한 주에 같이 다니기 어려울 수 있어요.');
    if (checks.length) {
      var d = el('div', 'notice ' + (ovs.length ? 'is-danger' : 'is-warning'));
      d.appendChild(icon(ovs.length ? 'ico-error-fill' : 'i-warning'));
      var body = el('div', 'notice-body');
      if (checks.length === 1) body.appendChild(el('p', null, checks[0]));
      else {
        var ul = el('ul', 'notice-list');
        checks.forEach(function (t) { ul.appendChild(el('li', null, t)); });
        body.appendChild(ul);
      }
      d.appendChild(body);
      warn.appendChild(d);
    }

    var ol = $('planList');
    ol.textContent = '';
    items.forEach(function (c) { ol.appendChild(row(c, { inPlan: true, clashes: clash[c.id] })); });
    ol.hidden = !items.length;
    $('planEmpty').hidden = items.length > 0;
    $('shareBox').hidden = !items.length;

    // 물어볼 것
    var ask = $('askList');
    ask.textContent = '';
    ask.appendChild(el('li', null, (items.length === 1 ? '"' + displayName(items[0]) + '" 반을' : '이 반을') + ' 스포츠강좌이용권으로 낼 수 있나요?'));
    ask.appendChild(el('li', null, '지금 자리가 남아 있나요? (자료의 정원은 남은 자리가 아니에요.)'));
    if (items.length > 1) {
      var li3 = el('li', null, '이용권 하나로 같은 달에 두 반 이상을 낼 수 있나요? ');
      var q = el('span', 'ask-note');
      q.appendChild(document.createTextNode('이용권 누리집 이용안내에는 "월 최대 10만 5천원 범위 내 스포츠강좌(복수강좌) 수강료 지원"이라고 적혀 있어요('));
      q.appendChild(extLink('https://svoucher.kspo.or.kr/svoucher/main/contents.do?menuNo=13&topMenuNo=3', '이용안내 보기'));
      q.appendChild(document.createTextNode(').'));
      li3.appendChild(q);
      ask.appendChild(li3);
    }

    var centersInPlan = items.length ? CENTER_ORDER.filter(function (id) { return items.some(function (c) { return c.center === id; }); }) : CENTER_ORDER;
    var cl = $('contactList');
    cl.textContent = '';
    centersInPlan.forEach(function (id) {
      var c = center(id);
      var li = el('li', 'contact-item');
      li.appendChild(el('p', 'contact-name', c.name + ' (' + c.area + ')'));
      var acts = el('div', 'contact-acts');
      acts.appendChild(telButton(c, '전화 '));
      acts.appendChild(extLink(c.info_url, '요금과 시간 안내', 'krds-btn small text'));
      acts.appendChild(mapLink(c));
      li.appendChild(acts);
      cl.appendChild(li);
    });
    updateBar();
  }

  /* ---------- 아래 막대: 담은 반 요약, 휴대폰에서 결과로 가기 ---------- */
  var barTick = false;
  function updateBar() {
    if (!data) return;
    var bar = $('planBar');
    var onFind = currentRoute === 'find';
    var mobile = !wideMQ.matches;
    var isStatic = bar.classList.contains('is-static') || shortMQ.matches;
    var toResults = false;
    if (onFind && mobile) {
      if (isStatic) toResults = true;
      else {
        var f = $('filters').getBoundingClientRect(), rc = $('resultCount').getBoundingClientRect();
        toResults = f.bottom > 0 && rc.top > window.innerHeight - 96;
      }
    }
    var show = onFind && (plan.length > 0 || toResults);
    bar.hidden = !show;
    document.documentElement.classList.toggle('has-planbar', show && !isStatic);
    if (!show) { document.documentElement.style.removeProperty('--planbar-h'); return; }
    var total = planTotal(), left = LIMIT - total;
    var showPlanBtn = plan.length && !(toResults && !isStatic);
    var t = $('planBarText');
    t.textContent = '';
    t.hidden = !plan.length;
    if (plan.length) {
      // 결과로 가기 단추가 자리를 차지할 때는 요약 글이 담은 반 화면으로 가는 링크가 된다
      if (!showPlanBtn) { var a = el('a', 'planbar-link'); a.href = '#plan'; a.id = 'planBarLink'; t.appendChild(a); t = a; }
      t.appendChild(document.createTextNode('담은 반 ' + plan.length + '개 · '));
      if (left < 0) {
        t.appendChild(icon('i-warning'));
        t.appendChild(el('strong', 'num planbar-over', '한도보다 ' + won(-left) + ' 많음'));
      } else {
        t.appendChild(document.createTextNode('월 '));
        t.appendChild(el('strong', 'num', won(total)));
      }
    }
    var rb = $('toResults');
    rb.hidden = !toResults;
    rb.textContent = findList.length ? (plan.length ? '' : '조건에 맞는 ') + '반 ' + findList.length + '개 보기' : '맞는 반 0개, 넓힐 조건 보기';
    $('toPlan').hidden = !showPlanBtn;
    bar.classList.toggle('is-over', left < 0);
    bar.classList.toggle('only-btn', !plan.length);
    checkBarHeight();
    // 초점이 막대 뒤에 숨지 않게 실제 막대 높이만큼 아래 여백을 둔다
    var fixed = !bar.classList.contains('is-static') && !shortMQ.matches;
    document.documentElement.style.setProperty('--planbar-h', fixed ? bar.offsetHeight + 'px' : '0px');
  }
  // 글자를 크게 키워 막대가 화면 1/4을 넘으면 고정을 풀어 본문 흐름에 둔다
  function checkBarHeight() {
    var bar = $('planBar');
    if (bar.hidden || bar.classList.contains('is-static') || shortMQ.matches) return;
    if (bar.offsetHeight > window.innerHeight * 0.25) {
      bar.classList.add('is-static');
      document.documentElement.classList.remove('has-planbar');
      updateBar();
    }
  }
  function onScroll() {
    if (currentRoute !== 'find') return;
    findScrollY = window.scrollY;
    if (barTick) return;
    barTick = true;
    window.requestAnimationFrame(function () { barTick = false; updateBar(); saveView(); });
  }
  function saveView() {
    if (currentRoute !== 'find') return;
    sessionSet(VIEW_KEY, { q: window.location.search, y: findScrollY, shown: shown, past: pastOpen });
  }

  function shareUrl() {
    return window.location.origin + window.location.pathname + '?pick=' + encodeURIComponent(plan.join(',')).replace(/%2C/g, ',') + '#plan';
  }
  function clearPlan() {
    if (!plan.length) return;
    var removed = plan.slice();
    var n = plan.length;
    plan = [];
    planChanged();
    undoPlan = removed;
    savePlan();
    renderPlan();
    syncFindRows();
    var msg = $('shareMsg');
    msg.appendChild(document.createTextNode('담은 반 ' + n + '개를 모두 뺐어요. '));
    var u = el('button', 'krds-btn small tertiary', '되돌리기');
    u.type = 'button';
    u.id = 'undoClear';
    u.addEventListener('click', function () {
      if (!undoPlan) return;
      // 지운 목록만 되살린다(그 사이 담은 반이 있으면 남긴다)
      var back = undoPlan;
      plan = back.concat(plan.filter(function (id) { return back.indexOf(id) < 0; }));
      planChanged();
      savePlan();
      renderPlan();
      syncFindRows();
      $('planSumTitle').focus();
      announce('되돌렸어요. ' + planStatusText() + '.');
    });
    msg.appendChild(u);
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
      td0.appendChild(extLink('https://www.data.go.kr/data/' + c.portal_id + '/fileData.do', c.portal_id, 'cell-link'));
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
    $('genDateWrap').hidden = !m.generated_at;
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
    if (prev !== null && prev !== r) {
      var h = $('h-' + r);
      if (h) h.focus({ preventScroll: true });
      // 반 찾기로 돌아오면 보던 자리로
      window.scrollTo(0, r === 'find' ? findScrollY : 0);
    }
    updateBar();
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
    // 예전 주소의 when=vacation은 지난 방학 특강 기록을 펼친 채로 연다
    if ((q.get('when') || '').split(',').indexOf('vacation') >= 0) pastOpen = true;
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

  // 고정 요소(단추, 창)의 이벤트는 처음 한 번만 연결한다. 다시 시도해도 두 번 붙지 않는다
  var wired = false;
  function wireOnce() {
    if (wired) return;
    wired = true;
    $('limitOnly').addEventListener('change', function (ev) { state.limitOnly = ev.target.checked; onFilter(); });
    $('sortBy').addEventListener('change', function (ev) { state.sort = ev.target.value; onFilter(); });
    $('filters').addEventListener('submit', function (ev) { ev.preventDefault(); });
    $('copyLink').addEventListener('click', function () {
      var url = shareUrl();
      var msg = $('shareMsg');
      undoPlan = null;
      // 복사를 못 하면 주소를 칸에 넣고 골라 두어, 직접 복사할 수 있게 한다
      function fallback() {
        msg.textContent = '';
        msg.appendChild(el('span', null, '링크를 복사하지 못했어요. 아래 주소를 직접 복사해 주세요.'));
        var inp = el('input', 'krds-input share-url');
        inp.type = 'text'; inp.readOnly = true; inp.value = url; inp.id = 'shareUrl';
        inp.setAttribute('aria-label', '이 계획 링크');
        inp.addEventListener('focus', function () { inp.select(); });
        msg.appendChild(inp);
        inp.focus();
        inp.select();
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { msg.textContent = '링크를 복사했어요. 이 링크를 열면 담은 반이 그대로 보여요.'; announce('링크를 복사했어요.'); }, fallback);
      } else {
        fallback();
      }
    });
    $('clearPlan').addEventListener('click', clearPlan);
    $('moreBtn').addEventListener('click', showMore);
    $('toResults').addEventListener('click', function () {
      var rc = $('resultCount');
      rc.scrollIntoView({ block: 'start' });
      rc.focus({ preventScroll: true });
    });
    $('toFilters').addEventListener('click', function () {
      var first = document.querySelector('#ageChips input:checked') || document.querySelector('#ageChips input');
      $('filters').scrollIntoView({ block: 'start' });
      if (first) first.focus({ preventScroll: true });
    });
    $('pastBlock').addEventListener('toggle', function () { pastOpen = $('pastBlock').open; saveView(); });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () { $('planBar').classList.remove('is-static'); updateBar(); });
    window.addEventListener('pagehide', saveView);
    window.addEventListener('hashchange', route);
  }

  // 받은 자료의 최소 구조: 센터 네 곳, 반 목록과 지난 기록 배열, 반마다 id·요일·나이 배열
  function validData(json) {
    if (!json || typeof json !== 'object' || !json.meta || !json.meta.centers) return false;
    if (!CENTER_ORDER.every(function (id) { return json.meta.centers[id] && json.meta.centers[id].name; })) return false;
    if (!Array.isArray(json.courses) || !json.courses.length || !Array.isArray(json.past_winter)) return false;
    return json.courses.concat(json.past_winter).every(function (c) {
      return c && typeof c.id === 'string' && typeof c.center === 'string' && Array.isArray(c.days) && Array.isArray(c.ages);
    });
  }

  function init(json) {
    data = json;
    byId = {};
    state = { age: 'all', sports: [], when: [], centers: [], limitOnly: true, sort: 'time' };
    plan = []; undoPlan = null; pendingShare = null; pastOpen = false; shown = PAGE; findList = [];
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
    // 공유 링크(pick)는 담은 반으로 옮겼으니 주소에서 뺀다. 찾기 조건은 주소에 남긴다
    writeQuery();
    // 새로 고침해도 펼친 목록과 보던 자리를 되살린다
    var saved = sessionGet(VIEW_KEY);
    var restoreY = null;
    if (saved && saved.q === window.location.search) {
      shown = Math.max(PAGE, saved.shown || PAGE);
      if (saved.past) pastOpen = true;
      restoreY = saved.y;
    }
    renderFind();
    renderPlan();
    renderNote();
    wireOnce();
    route();
    if (currentRoute === 'find' && restoreY != null) {
      findScrollY = restoreY;
      window.scrollTo(0, restoreY);
      updateBar();
    }
  }

  if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
  // 자료를 못 받으면 안내와 "다시 시도" 단추만 보인다(init은 받은 뒤 한 번만)
  var retried = false, loading = false;
  function load() {
    loading = true;
    fetch(DATA_URL)
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (json) {
        if (!validData(json)) throw new Error('자료 구조가 맞지 않음');
        init(json);
        loading = false;
        document.documentElement.classList.remove('load-failed');
        $('loadError').hidden = true;
        if (retried) { var h = $('h-' + currentRoute); if (h) h.focus(); }
      })
      .catch(function (e) {
        // 네트워크, JSON 읽기, 구조 검사, 화면 만들기(init) 중 어디서 실패해도 같은 안내와 다시 시도
        loading = false;
        data = null;
        if (window.console) console.error(e);
        document.documentElement.classList.add('load-failed');
        $('loadError').hidden = false;
        if (retried) { $('retryLoad').focus(); announce('아직 자료를 불러오지 못했어요.'); }
        route();
      });
  }
  $('retryLoad').addEventListener('click', function () { if (loading) return; retried = true; load(); });
  load();
})();
