#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
kids.json(build_data.py 결과) → data/kids_now.json(화면용, 가벼운 파일)

실행(저장소 폴더에서, python -I 로 실행, 경로는 인자로):
  python3 -I scripts/build_site_data.py data_build/kids.json --stats data_build/stats.json --out data/kids_now.json

하는 일
- 센터별 자료 기준 월에 개설된 아이 반(is_current)만 남긴다.
- 운동이 아닌 유아 특강(한글·영어·미술·독서·클레이아트·종일반)과 "(폐강)" 반은 뺀다.
- 강좌명·센터 요금 안내에서 나이 구간(유아 / 초등 1~3 / 초등 4~6 / 중·고)을 읽는다. 못 읽으면 "센터 확인".
- 방학 특강 표시, "(토)" 같은 자유이용 요일 문구, 특강 기간 금액 안내를 붙인다.
- 방학 특강 가운데 특강 기간이 기준일(--today, 기본 오늘) 전에 끝난 반에 ended=true 를 붙인다(화면에서 담기 불가).
- 지난 겨울방학(2025-12~2026-02) 방학 특강 기록을 따로 싣는다(신청 불가, 참고용).
- 강사명 사전(stats.json instructor_tokens)으로 마지막 검사를 하고, 남아 있으면 멈춘다.
"""
import argparse
import collections
import datetime as dt
import json
import os
import re
import sys

VOUCHER_LIMIT = 105000

# 센터 안내(로그인 없이 열리는 요금·시간 안내 페이지)와 이용권 시설 조회에 등록된 연락처(2026-11-23 확인).
# 전화번호는 이용권 등록 연락처라 센터 누리집의 고객안내 번호와 다를 수 있다(화면에 "이용권 등록 연락처"로 밝힘).
CENTER_INFO = {
    'swim': dict(area='서울 송파', info_url='https://www.ksponco.or.kr/sports/menu.es?mid=a50203000000',
                 phone='02-2180-3745', voucher_name='올림픽수영장'),
    'olsc': dict(area='서울 송파', info_url='https://www.ksponco.or.kr/sports/menu.es?mid=a60203000000',
                 phone='02-2180-3772', voucher_name='올림픽공원스포츠센터'),
    'ilsan': dict(area='경기 고양', info_url='https://www.ksponco.or.kr/sports/menu.es?mid=a90203000000',
                  phone='031-900-1748', voucher_name='일산올림픽스포츠센터'),
    'bundang': dict(area='경기 성남', info_url='https://www.ksponco.or.kr/sports/menu.es?mid=b10203000000',
                    phone='031-708-7481(내선 4)', voucher_name='분당올림픽스포츠센터(등록 이름: 국민체육진흥공단)'),
}
# 공공데이터포털 상세 페이지: 데이터 이름·이용허락범위·업데이트 주기·차기 등록 예정일
# (이용허락범위·주기 2026-11-23 확인, 차기 등록 예정일은 2026-11-23 갱신 파일이 올라온 뒤의 포털 표기)
PORTAL_META = {
    'swim': dict(name='올림픽수영장 강좌정보', license='이용허락범위 제한 없음', cycle='연간', next='2027-11-23'),
    'olsc': dict(name='올림픽스포츠센터 강좌정보', license='이용허락범위 제한 없음', cycle='반기', next='2026-12-29'),
    'ilsan': dict(name='일산스포츠센터 강좌정보', license='이용허락범위 제한 없음', cycle='연간', next='2027-11-24'),
    'bundang': dict(name='분당스포츠센터 강좌정보', license='이용허락범위 제한 없음', cycle='연간', next='2027-11-23'),
}
CENTER_ORDER = ['swim', 'olsc', 'ilsan', 'bundang']

NON_SPORT_RE = re.compile(r'한글|영어|ORT|클레이|미술|독서|종일반|피아노|바이올린|코딩|과학|수학|한자|논술')
CLOSED_RE = re.compile(r'폐강')
VACATION_RE = re.compile(r'방학|방특')

AGE_GROUPS = ['infant', 'low', 'high', 'teen']   # 유아 / 초등 1~3 / 초등 4~6 / 중·고


def grade_to_groups(g_from, g_to):
    """학년 범위(0 이하=유아, 1~6 초등, 7~12 중·고) → 나이 구간 코드 목록"""
    out = []
    if g_from <= 0:
        out.append('infant')
    if g_from <= 3 and g_to >= 1:
        out.append('low')
    if g_from <= 6 and g_to >= 4:
        out.append('high')
    if g_to >= 7:
        out.append('teen')
    return out


def grade_label(g):
    if g <= 0:
        return '유아'
    if g <= 6:
        return f'초{g}'
    if g <= 9:
        return f'중{g - 6}'
    return f'고{g - 9}'


# 센터 요금·시간 안내 페이지 원문(근거자료/이용권/센터누리집_원본html, 2026-11-23)에서 읽은 대상
CENTER_PAGE_AGES = [
    # (센터, 강좌명 조건, 학년 시작, 학년 끝, 표시 문구)
    ('swim', lambda n: '어린이' in n, 1, 9, '초등학생~중학생'),
    ('olsc', lambda n: n.startswith('어린이 배드민턴'), 3, 6, '초등 3학년 이상'),
]

# 강좌명·센터 안내로 나이를 못 읽을 때 쓰는 대상 열 값(센터, 대상 열 원문, 나이 구간, 표시 문구).
# 대상 열 "청소년"을 어린이 반에도 쓰는 센터가 있어, 청소년 반에만 쓰는 센터만 넣는다.
TARGET_COL_AGES = [
    ('olsc', '청소년', ['teen'], '청소년'),
]


def read_ages(c):
    """(나이 구간 목록, 표시 문구, 근거) — 못 읽으면 ([], '', '')"""
    name = c['name']
    lm = c.get('last_month') or '2026-01'
    # 학년은 3월에 바뀌므로 1·2월 기록은 전년도 학년으로 본다
    year = int(lm[:4]) if int(lm[5:7]) >= 3 else int(lm[:4]) - 1
    # 1) 출생 연도 범위: "19년~11년생", "(19~14년생)", "[20년~21년생]"
    m = re.search(r'(\d{2})년?생?\s*~\s*(\d{2})년생', name)
    if m:
        y1, y2 = 2000 + int(m.group(1)), 2000 + int(m.group(2))
        y_old, y_young = min(y1, y2), max(y1, y2)
        g_from, g_to = year - y_young - 6, year - y_old - 6
        text = f'{y_old}~{y_young}년생'
        if g_to <= 0:
            text += f' ({year}학년도 기준 유아)'
        else:
            text += f' ({year}학년도 기준 {grade_label(max(g_from, 1)) if g_from >= 1 else "유아"}~{grade_label(g_to)})'
        return grade_to_groups(g_from, g_to), text, '강좌명'
    # 2) 학년: "초등1~중3", "초등3~6", "초등1~3학년", "초등6~", "초등1~", "초등"
    m = re.search(r'초등\s*(\d)\s*~\s*중\s*(\d)', name)
    if m:
        a, b = int(m.group(1)), 6 + int(m.group(2))
        return grade_to_groups(a, b), f'초등 {a}학년~중학교 {b - 6}학년', '강좌명'
    m = re.search(r'초등\s*(\d)\s*~\s*(\d)', name)
    if m:
        a, b = int(m.group(1)), int(m.group(2))
        return grade_to_groups(a, b), f'초등 {a}~{b}학년', '강좌명'
    m = re.search(r'초등\s*(\d)\s*~', name)
    if m:
        a = int(m.group(1))
        return grade_to_groups(a, 12), f'초등 {a}학년 이상', '강좌명'
    if '초등' in name:
        return grade_to_groups(1, 6), '초등학생', '강좌명'
    # 3) 나이: "5~7세"
    m = re.search(r'(\d)\s*~\s*(\d)세', name)
    if m:
        return ['infant'], f'{m.group(1)}~{m.group(2)}세', '강좌명'
    # 4) 센터 요금 안내
    for cid, cond, a, b, text in CENTER_PAGE_AGES:
        if c['center'] == cid and cond(name):
            return grade_to_groups(a, b), text, '센터 안내'
    # 5) 강좌명 낱말
    if '유아' in name or '키즈' in name:
        return ['infant'], '유아', '강좌명'
    if '어린이' in name:
        return ['low', 'high'], '어린이', '강좌명'
    if '청소년' in name or '중학' in name:
        return ['teen'], '청소년', '강좌명'
    # 6) 대상 열
    for cid, raw, groups, text in TARGET_COL_AGES:
        if c['center'] == cid and (c.get('target_raw') or '').strip() == raw:
            return list(groups), text, '대상 열'
    return [], '', ''


def free_use_label(c):
    pd = c.get('paren_days') or []
    if not pd:
        return ''
    word = '자유수영' if '수영' in (c.get('sport') or '') else '자유이용'
    return f'{"·".join(pd)}요일 {word} 포함'


def fee_note(c):
    if not VACATION_RE.search(c['name'] + c['sport']):
        return ''
    period = re.search(r'(\d{1,2}\.\d{1,2})\s*~\s*(\d{1,2}\.\d{1,2})', c['name'])
    times = re.search(r'(\d+)회', c['name'])
    if period and times:
        return f'특강 기간({period.group(1)}~{period.group(2)}, {times.group(1)}회) 전체 금액'
    if times:
        return f'특강 {times.group(1)}회 금액'
    return '방학 특강 금액'


def month_end(ym):
    y, m = int(ym[:4]), int(ym[5:7])
    nxt = dt.date(y + (m == 12), m % 12 + 1, 1)
    return nxt - dt.timedelta(days=1)


def vacation_end(c):
    """방학 특강이 끝나는 날. 강좌명의 기간("7.27~8.14") → 원자료 종료일 → 마지막 개설 월의 말일 순."""
    lm = c.get('last_month') or c.get('first_month')
    period = re.search(r'(\d{1,2})\.(\d{1,2})\s*~\s*(\d{1,2})\.(\d{1,2})', c['name'])
    if period and lm:
        y = int(lm[:4])
        m1, m2, d2 = int(period.group(1)), int(period.group(3)), int(period.group(4))
        try:
            return dt.date(y + (m2 < m1), m2, d2)
        except ValueError:
            pass
    if c.get('period_end'):
        return dt.date.fromisoformat(c['period_end'][:10])
    return month_end(lm) if lm else None


def slim(c, snapshot, today=None):
    ages, age_text, age_basis = read_ages(c)
    vacation = bool(VACATION_RE.search(c['name'] + c['sport']))
    end = vacation_end(c) if vacation else None
    out = {
        'id': c['id'],
        'center': c['center'],
        'sport': c['sport'],
        'name': c['name'],
        'days': c['days'],
        'free_use': free_use_label(c),
        'start': c['time_start'],
        'end': c['time_end'],
        'hour': c['start_hour'],
        'fee': c['fee'],
        'within_limit': c['fee'] is not None and c['fee'] <= VOUCHER_LIMIT,
        'fee_note': fee_note(c),
        'capacity': c['capacity'],
        'target': c['target_subtype'],
        'target_source': c['target_source'],
        'target_raw': c['target_raw'],
        'ages': ages,
        'age_text': age_text,
        'age_basis': age_basis,
        'vacation': vacation,
        'record_month': snapshot,
        'record_last': c['last_month'],
    }
    if vacation:
        out['vacation_end'] = end.isoformat() if end else None
        out['ended'] = bool(today and end and end < today)
    return out


def main():
    global VOUCHER_LIMIT
    ap = argparse.ArgumentParser(description='kids.json → site/data/kids_now.json')
    ap.add_argument('kids', help='웹/data/kids.json')
    ap.add_argument('--stats', required=True, help='웹/data/stats.json (강사명 검사용 사전)')
    ap.add_argument('--out', required=True, help='출력 경로(예: 웹/site/data/kids_now.json)')
    ap.add_argument('--limit', type=int, default=VOUCHER_LIMIT, help='이용권 월 한도(원). 해마다 바뀌면 여기만 고친다')
    ap.add_argument('--today', default=None, help='끝난 방학 특강을 가르는 기준일(YYYY-MM-DD). 기본은 실행한 날')
    args = ap.parse_args()
    VOUCHER_LIMIT = args.limit
    today = dt.date.fromisoformat(args.today) if args.today else dt.date.today()

    with open(args.kids, encoding='utf-8') as f:
        kids = json.load(f)
    with open(args.stats, encoding='utf-8') as f:
        stats = json.load(f)
    meta = kids['meta']
    centers = meta['centers']

    excluded = collections.Counter()
    now = []
    past = []
    for c in kids['courses']:
        snap = centers[c['center']]['snapshot_month']
        if NON_SPORT_RE.search(c['name']) or c['sport'] == '쥬니어기타':
            excluded['운동이 아닌 유아 특강'] += 1 if c['is_current'] else 0
            continue
        if CLOSED_RE.search(c['name']):
            continue
        if c['is_current']:
            now.append(slim(c, snap, today))
        elif VACATION_RE.search(c['name'] + c['sport']) and set(c['months']) & {'2025-12', '2026-01', '2026-02'}:
            s = slim(c, None)
            s['record_months'] = [m for m in c['months'] if m >= '2025-12']
            past.append(s)

    key = lambda x: (x['hour'] if x['hour'] is not None else 99, x['start'] or '', CENTER_ORDER.index(x['center']), x['name'])
    now.sort(key=key)
    past.sort(key=key)

    # 방학 특강 개설 기록(월별 고유 반 수, 2025-01 이후)
    vac_by_month = collections.Counter()
    for c in kids['courses']:
        if VACATION_RE.search(c['name'] + c['sport']) and not CLOSED_RE.search(c['name']) and not NON_SPORT_RE.search(c['name']):
            for m in c['months']:
                if m >= '2025-01':
                    vac_by_month[m] += 1

    out_centers = {}
    for cid in CENTER_ORDER:
        src = centers[cid]
        out_centers[cid] = dict(
            id=cid, name=src['name'], short=src['short'], region=src['region'],
            snapshot_month=src['snapshot_month'], portal_id=src['portal_id'], file=src['file'],
            file_date=src['file_date'], latest_month=src['latest_month'],
            **CENTER_INFO[cid], portal=PORTAL_META[cid],
        )

    data = {
        'meta': {
            'generated_at': dt.datetime.now().strftime('%Y-%m-%d'),
            'ended_as_of': today.isoformat(),
            'source_generated_at': meta['generated_at'][:10],
            'voucher_limit': VOUCHER_LIMIT,
            'voucher_year': 2026,
            'centers': out_centers,
            'excluded_now': dict(excluded),
            'vacation_by_month': dict(sorted(vac_by_month.items())),
            'rules': {
                'current': '센터별 자료 기준 월(파일 수정일이 속한 달까지 중 행 50개 이상인 가장 최근 월)에 개설 기록이 있는 아이 반',
                'kids': '대상 열이 유아·어린이·청소년이면 "열", 대상 열이 비었거나 "성인남여및청소년"이면 강좌명 단서(유아·키즈·어린이·초등·쥬니어·방학·청소년·중학 등)로 "추정"',
                'ages': '강좌명의 출생 연도·학년·나이 → 센터 요금 안내 → 강좌명 낱말 → 대상 열 순으로 읽음. 못 읽으면 센터 확인',
                'ended': '방학 특강 가운데 특강 기간이 ended_as_of 전에 끝난 반. 지난 기록으로만 보여 주고 담을 수 없음',
                'free_use': '"(토)"·"토일자유"·"(토.자유수영)"은 당월 회원 자유이용 요일이라 수업 요일로 세지 않음',
                'excluded': '자유이용권·교재비 항목·학교 단체 계약 반, 운동이 아닌 유아 특강(한글·영어·미술·독서·클레이아트·종일반), 폐강 표시 반',
            },
        },
        'courses': now,
        'past_winter': past,
    }

    # 강사 실명 마지막 검사: 사전에 있는 이름(3자 이상)이 강좌명에 남아 있으면 멈춘다
    tokens = [t for t in stats.get('instructor_tokens', {}) if len(t) >= 3]
    hits = [(c['id'], c['name'], t) for c in now + past for t in tokens if t in c['name']]
    if hits:
        for h in hits:
            print('강사명 의심:', *h, file=sys.stderr)
        sys.exit('강사명이 남아 있어 멈춥니다. build_data.py 규칙을 고친 뒤 다시 실행하세요.')

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))

    open_now = [c for c in now if not c.get('ended')]
    ended = [c for c in now if c.get('ended')]
    print(f'자료 기준 월의 아이 반 {len(now)}개 = 지금 반 {len(open_now)}개 + 끝난 방학 특강 {len(ended)}개 (기준일 {today})')
    print(f'지금 반 {len(open_now)}개: 한도 이하 {sum(1 for c in open_now if c["within_limit"])}개, '
          f'추정 {sum(1 for c in open_now if c["target_source"] == "추정")}개, 나이 미상 {sum(1 for c in open_now if not c["ages"])}개 / '
          f'지난 겨울방학 기록 {len(past)}개, 제외 {dict(excluded)}')
    print(f'→ {args.out} ({os.path.getsize(args.out):,} bytes)')


if __name__ == '__main__':
    main()
