#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
한국체육산업개발 네 센터 강좌 CSV(공공데이터포털 15101610·15110953·15114776·15118652)
→ 웹용 JSON(all.json, kids.json, stats.json)

실행 예(저장소 폴더에서, python -I 로 실행, 입력 CSV 경로를 인자로 준다):
  python3 -I scripts/build_data.py \
      <내려받은 폴더>/15101610_*.csv <내려받은 폴더>/15110953_*.csv \
      <내려받은 폴더>/15114776_*.csv <내려받은 폴더>/15118652_*.csv \
      --out data_build
  (--out 을 빼면 지금 폴더의 data_build/ 에 쓴다. 이 폴더는 저장소에 올리지 않는다.)

규칙 요약
- 고유 강좌 = (센터, 종목, 강사명 지운 강좌명, 요일 원문, 시작시각). 등장 월 목록·최초·최근 월을 보존.
- 센터별 "자료 기준 월" = 행 수가 그 센터 월별 최대치의 30% 이상인 가장 최근 월(끝자락의 1~2행짜리 월은 제외).
- 강사 실명 제거: 강좌명 끝의 한글 2~4자(성씨 사전 + 제외어 사전 + 앞 글자 조건)를 지운다. 지운 건수·토큰을 stats.json에 적는다.
- 대상 분류: 대상 열 값이 1순위(target_source="열"). 대상 열이 비었거나 "전체/성인남여및청소년/어린이/성인"이면
  강좌명 단서로 추정(target_source="추정"). --no-name-youth 를 주면 강좌명 단서에서 '청소년'을 뺀다(검증용 재현 옵션).
- 요일: "(토)"처럼 괄호 친 요일은 정규 수업 요일로 세지 않고 paren_days 에 따로 둔다(올림픽수영장 안내: 수영 당월회원은 토요일 일일자유수영 무료).
- 월 수강료 105,000원 이하 → within_voucher_limit(2026년 스포츠강좌이용권 월 한도).
"""
import argparse
import collections
import csv
import datetime as dt
import io
import json
import os
import re
import sys

VOUCHER_LIMIT = 105000

# 열 대응표. 센터마다 파일 형식이 바뀐 적이 있어 형식을 여럿 둔다(새 형식을 앞에). 머리글에 열이 모두 있는 첫 형식을 쓴다.
# 2026-11-23 갱신 파일: 수영장은 시작일자·종료일자가 "시작종료일자" 한 열로, 일산은 수영장과 같은 머리글로,
# 분당은 예전 일산과 비슷한 머리글(시작월일·요일·강습반·금액)로 바뀌었다.
# 일산 새 형식의 "시작월" 값은 "2026-07-25"처럼 연도가 일(日) 자리에 들어가 있어(=2025년 7월), 개설 월은 시작종료일자의 시작일에서 읽는다
# (month_from_period). 2026-11-23 파일 18,036행 모두 두 값이 맞는 것을 확인했다.
CENTERS = {
    'swim': dict(name='올림픽수영장', short='수영장', region='서울 송파구', site='https://www.ksponco.or.kr/sports/olparkswim',
                 portal='15101610',
                 formats=[
                     dict(month='시작월', sport='강좌코드명', name='강좌명', time='시작종료시간', cap='정원',
                          days='요일', target='강습반', fee='강좌금액', start='시작종료일자', end='시작종료일자'),   # 2026-11-23
                     dict(month='시작월', sport='강좌코드명', name='강좌명', time='시작종료시간', cap='정원',
                          days='요일', target='강습반', fee='강좌금액', start='시작일자', end='종료일자'),         # 2026-05-11
                 ]),
    'olsc': dict(name='올림픽공원스포츠센터', short='올림픽SC', region='서울 송파구', site='https://www.ksponco.or.kr/sports/olparksports',
                 portal='15110953',
                 formats=[
                     dict(month='수강월', sport='종목', name='강좌명', time='수강시간', cap='정원',
                          days='수강요일', target='수강대상', fee='수강금액', start='수강시작일', end='수강종료일'),   # 2026-06-01
                 ]),
    'ilsan': dict(name='일산올림픽스포츠센터', short='일산', region='경기 고양시', site='https://www.ksponco.or.kr/sports/ilsansports',
                  portal='15114776',
                  formats=[
                      dict(month='시작월', sport='강좌코드명', name='강좌명', time='시작종료시간', cap='정원',
                           days='요일', target='강습반', fee='강좌금액', start='시작종료일자', end='시작종료일자',
                           month_from_period=True),                                                                  # 2026-11-23
                      dict(month='시작월', sport='종목', name='강좌명', time='시작종료시간', cap='정원',
                           days='요일', target='강습반', fee='금액', start='시작일', end='종료일'),                   # 2026-07-31
                  ]),
    'bundang': dict(name='분당올림픽스포츠센터', short='분당', region='경기 성남시', site='https://www.ksponco.or.kr/sports/bundangsports',
                    portal='15118652',
                    formats=[
                        dict(month='시작월일', sport='종목', name='강좌명', time='시작종료시간', cap='정원',
                             days='요일', target='강습반', fee='금액', start='시작일', end='종료일'),                 # 2026-11-23
                        dict(month='수강월', sport='종목', name='강좌명', time='시작종료시간', cap='정원',
                             days='수강요일', target='수강대상', fee='수강료', start='기간시작일', end='기간종료일'),   # 2026-07-20
                    ]),
}
COL_KEYS = ('month', 'sport', 'name', 'time', 'cap', 'days', 'target', 'fee', 'start', 'end')


# ---------- 대상 분류 ----------
TARGET_KIDS = {'어린이': '어린이', '청소년': '청소년', '유아': '유아', '청소년(여)': '청소년'}
TARGET_ADULT = {'성인남여', '성인여성', '주부', '성인남성', '성인'}
TARGET_AMBIG = {'', '전체', '성인남여및청소년', '어린이/성인'}
NAME_KW_INFANT = ['유아', '키즈', '미취학']
NAME_KW_CHILD = ['어린이', '초등', '쥬니어', '주니어', '아동', '유소년', '방학']
NAME_KW_YOUTH = ['청소년', '중학', '중고생', '학생']

# ---------- 강사 실명 제거 ----------
SURNAMES = set('김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예경봉사부가복태목형피두감')
# 강좌명 끝에 오지만 사람 이름이 아닌 말(성씨로 시작하는 것 위주)
STOP_WORDS = set('''성인 전체 유아 어린이 청소년 주부 여성 남성 남녀 실버 오전 오후 저녁 새벽 야간 주말 평일 연수 고급 중급 초급 기초 상급 심화 마스터 교정 강습 개강 신규 모집
자유형 배영 평영 접영 오리발 입수 킥판 자유 자유수영 자유이용 월자유수영 보조풀 메인풀 챠밍룸 특강 단기 속성 단체 학교단체 소수정예 개별진도 초보자 집중반 수준별
강사 선생 코치 트레이너 수업 레슨 회원 전용 이상 이하 가능 불가 포함 제외 할인 무료 유료 한강 문화 우수 성장 안전 건강 체력 기구 매트 소도구 밴드 폼롤러 필라 요가 헬스 골프 테니스 농구 축구 배드민턴
탁구 검도 스쿼시 스케이트 피겨 하키 발레 무용 댄스 줌바 라인 에어로빅 트램 점핑 아쿠아 워킹 조깅 러닝 크루 스피닝 수구 생존수영 시간 지도 진도 과정 코스 입문 입문반 경로 노인 장년 중년 성인반 여성반 남성반 혼성
서현 분당 일산 송파 올림픽 한국 국민 공단 센터 수영장 강좌 종목 운영 변경 추가 신설 폐강 대기 접수 등록 연장 재등록 개인 단체 그룹 소그룹 세미 프라이빗 원데이 체험 무료체험
복습 마감 강사미정 미정 예정 이용불가 이용가능 가능자 신설강좌 진도상담 모델워킹 이름바뀜 추가모집 임시삭제 설반예정 체조 웰니스룸 소체육관 유아풀 합반 승급 운영예정 합반예정 사항참조 부터운영 공지사항참조'''.split())
# 한 글자 접미는 사람 이름 끝에 잘 안 오는 것만(영·용·주·조·부·중·고·형은 이름에 흔해 넣지 않음)
STOP_SUFFIX = ('반', '풀', '룸', '초', '실', '관', '급', '턴', '생', '팀', '단', '회', '분', '세', '시',
               '전용', '이상', '이하', '수영', '교실', '과정', '강습', '레슨', '운동', '체조', '요가', '댄스', '스쿨', '예정', '가능', '불가', '학년', '단체', '성인부', '여성부', '남성부')
FEE_ITEM_RE = re.compile(r'교재비|간식비|재료비|보증금|입회비|연회비')
GROUP_RE = re.compile(r'학교단체|단체\)|\(단체|단체강습|단체수업')   # 학교 단체 계약(생존수영 등)은 개인이 신청하는 반이 아님
# 끝 토큰 바로 앞 문자 조건: ')' ']' 숫자 '시' '분' '-' '_' '/' 뒤에(공백 허용) 오는 한글 2~4자
# ('/'는 2026-11-23 분당 파일의 "...[20년~21년생]/ ○○" 꼴 때문에 넣음)
NAME_TAIL_RE = re.compile(r'(?<=[)\]\d시분\-_/])\s*([가-힣]{2,4})\s*$')
NAME_TAIL_SPACE_RE = re.compile(r'\s+([가-힣]{2,4})\s*$')
# "..._강사○○○" 꼴: '강사' 뒤에 붙은 이름
NAME_AFTER_GANGSA_RE = re.compile(r'(강사)\s*([가-힣]{2,4})\s*$')


def looks_like_person(tok, allow_two=False):
    if tok in STOP_WORDS:
        return False
    if tok[0] not in SURNAMES:
        return False
    if len(tok) == 2 and not allow_two:
        return False
    for suf in STOP_SUFFIX:
        if tok.endswith(suf) and tok not in ('조은지',):
            return False
    if re.search(r'\d', tok):
        return False
    return True


def strip_instructor(name, name_dict):
    """강좌명 끝의 강사 실명을 지운다. (지운 뒤 이름, 지운 토큰 또는 None)"""
    raw = name.strip()
    m = NAME_AFTER_GANGSA_RE.search(raw)
    if m and m.group(2) not in ('미정', '배정', '상담', '변경', '교체') and m.group(2)[0] in SURNAMES:
        return raw[:m.start(2)].rstrip(' -_/,·'), m.group(2)
    m = NAME_TAIL_RE.search(raw)
    if m:
        tok = m.group(1)
        # 2글자는 ')' 바로 뒤(공백 없이)일 때만, 또는 사전에 있을 때만
        directly = raw[m.start():m.start(1)].strip() == '' and m.start() > 0 and raw[m.start() - 1] in ')]-_/'
        if looks_like_person(tok, allow_two=directly) or tok in name_dict:
            return raw[:m.start()].rstrip(' -_/,·'), tok
    m = NAME_TAIL_SPACE_RE.search(raw)
    if m and m.group(1) in name_dict:
        return raw[:m.start()].rstrip(' -_/,·'), m.group(1)
    # 사전에 있는 이름이 경계 없이 붙은 경우: "농구 18시(초등3~.월수금○○○"
    for tok in name_dict:
        if len(tok) >= 3 and raw.endswith(tok) and len(raw) > len(tok) + 2:
            return raw[:-len(tok)].rstrip(' -_/,·'), tok
    return raw, None


# ---------- 파싱 도우미 ----------
def read_csv(path):
    raw = open(path, 'rb').read()
    for enc in ('utf-8-sig', 'cp949', 'euc-kr'):
        try:
            txt = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    else:
        txt = raw.decode('cp949', errors='replace')
    rows = list(csv.reader(io.StringIO(txt)))
    header = [h.strip() for h in rows[0]]
    out = []
    for r in rows[1:]:
        if len(r) != len(header):
            continue
        out.append(dict(zip(header, [c.strip() for c in r])))
    return header, out


PORTAL_ID_RE = re.compile(r'(?:^|[^\d])(\d{8})_')


def pick_format(cid, header):
    """머리글에 열이 모두 있는 첫 형식(없으면 None)"""
    hs = set(header)
    for fmt in CENTERS[cid]['formats']:
        if all(fmt[k] in hs for k in COL_KEYS):
            return fmt
    return None


def detect_center(header, path=''):
    """파일 이름의 포털 데이터 번호로 센터를 정하고, 번호가 없으면 머리글이 맞는 형식이 하나뿐인 센터로 정한다."""
    m = PORTAL_ID_RE.search(os.path.basename(path))
    if m:
        for cid, spec in CENTERS.items():
            if spec['portal'] == m.group(1):
                return cid
    hits = [cid for cid in CENTERS if pick_format(cid, header)]
    return hits[0] if len(hits) == 1 else None


DATE_RE = re.compile(r'(\d{4})-(\d{2})-(\d{2})')


def parse_month(s):
    m = re.match(r'(\d{4})-(\d{2})', s or '')
    if not m:
        return None
    y = int(m.group(1))
    if y < 2000 or y > 2030:   # 1990-01, 4025-12 같은 이상값
        return None
    return f'{m.group(1)}-{m.group(2)}'


def parse_time(s):
    m = re.search(r'(\d{1,2}):(\d{2})\s*[~\-–]\s*(\d{1,2}):(\d{2})', s or '')
    if not m:
        return None, None, None
    start = f'{int(m.group(1)):02d}:{m.group(2)}'
    end = f'{int(m.group(3)):02d}:{m.group(4)}'
    return start, end, int(m.group(1))


DAY_ORDER = '월화수목금토일'


def parse_days(s):
    """'월,화,수,목,금,(토)' → regular=[월..금], paren=[토], notes=['(토)']"""
    regular, paren, notes = [], [], []
    for tok in re.split(r'[,\s]+', (s or '').strip()):
        if not tok:
            continue
        m = re.fullmatch(r'([월화수목금토일])?(?:\(([^)]*)\))?', tok)
        if not m:
            notes.append(tok)
            continue
        day, note = m.group(1), m.group(2)
        if day and note is None:
            regular.append(day)
        elif day and note is not None:
            # '토(자)' = 토요일 자유이용 표시로 보고 정규 수업 요일에서 뺀다. '금(방)'은 뜻 미확인 → 정규로 두고 표시만 남김
            if note in ('자', '자유'):
                paren.append(day)
            else:
                regular.append(day)
            notes.append(f'{day}({note})')
        elif note is not None:
            if note in DAY_ORDER:
                paren.append(note)
            notes.append(f'({note})')
    regular = sorted(set(regular), key=DAY_ORDER.index)
    paren = sorted(set(paren), key=DAY_ORDER.index)
    return regular, paren, notes


def parse_int(s):
    s = re.sub(r'[^\d]', '', s or '')
    return int(s) if s else None


def parse_dates(*fields):
    ds = []
    for f in fields:
        ds += DATE_RE.findall(f or '')
    ds = sorted(set('-'.join(d) for d in ds))
    return ds


def classify_target(target_raw, name, use_name_youth=True):
    """→ (group: kids|adult|unknown, subtype: 유아|어린이|청소년|None, source: 열|추정|None)"""
    t = (target_raw or '').strip()
    if t in TARGET_KIDS:
        return 'kids', TARGET_KIDS[t], '열'
    if t in TARGET_ADULT:
        return 'adult', None, '열'
    if t in TARGET_AMBIG or True:  # 그 밖의 값도 강좌명으로 추정
        n = name
        if any(k in n for k in NAME_KW_INFANT):
            return 'kids', '유아', '추정'
        if any(k in n for k in NAME_KW_CHILD):
            return 'kids', '어린이', '추정'
        if use_name_youth and any(k in n for k in NAME_KW_YOUTH):
            return 'kids', '청소년', '추정'
        return ('unknown', None, None) if t in TARGET_AMBIG else ('adult', None, '열')


SPECIAL_RE = re.compile(r'방학|방특|특강|단기|속성|캠프|겨울|여름')
FREE_USE_RE = re.compile(r'자유수영|자유이용|월자유|경로자유')
FILE_DATE_RE = re.compile(r'_(\d{4})(\d{2})(\d{2})\.csv$', re.I)


def adjust_days_by_center(cid, sport, name, regular, paren, notes):
    """센터 누리집 안내로 확인된 표기 관행을 반영해 '자유이용 요일'을 정규 수업 요일에서 뺀다.
    - 일산 수영: 강좌명 "(토.자유수영)" + 요일 "화,목,토" → 토는 자유수영(일산 요금안내 '주2일 화·목 (토요일 자유수영)')
    - 일산 수영: 요일 "월,화,수,목,금,일" → 일은 자유수영(일산 요금안내 '주5일 월~금 (일요일 자유수영)') [추정 표시]
    """
    reasons = []
    # 괄호 안 "토.자유수영", "토일자유" 같은 표기: 그 요일은 자유이용(강습 아님). "월자유수영"(월=한 달)과 섞이지 않게 괄호 안만 본다
    free_days = set()
    for inner in re.findall(r'\(([^)]*)\)', name):
        for m in re.finditer(r'(?<![\d시])([월화수목금토일]{1,7})\.?\s*자유', inner):
            free_days.update(m.group(1))
    free_days &= set(regular)
    if free_days:
        regular = [d for d in regular if d not in free_days]
        paren = sorted(set(paren) | free_days, key=DAY_ORDER.index)
        reasons.append('강좌명 괄호 안 "' + ''.join(sorted(free_days, key=DAY_ORDER.index)) + '…자유" 표기')
    if cid == 'ilsan' and '수영' in sport:
        if regular == ['월', '화', '수', '목', '금', '일']:
            regular = ['월', '화', '수', '목', '금']
            paren = sorted(set(paren) | {'일'}, key=DAY_ORDER.index)
            reasons.append('일산 수영 월~금+일 → 일요일 자유수영(요금안내 기준, 추정)')
    return regular, paren, reasons
AGE_RE = re.compile(r'만?\s*\d{1,2}\s*~\s*\d{1,2}\s*세|\d{1,2}\s*세\s*이상|\d{2}\s*년\s*~\s*\d{2}\s*년생|\d{2}년생(?:부터)?|\d{1,2}년생|초등\s*\d?(?:~\d)?|중학생|중고생|초중고생|유아|미취학')


def main():
    ap = argparse.ArgumentParser(description='네 센터 강좌 CSV → 웹용 JSON')
    ap.add_argument('csv', nargs='+', help='강좌정보 CSV 경로(네 센터, 순서 무관)')
    ap.add_argument('--out', default='data_build', help='출력 폴더(기본: 지금 폴더의 data_build). all.json·kids.json·stats.json을 쓴다')
    ap.add_argument('--no-name-youth', action='store_true', help="강좌명 추정에서 '청소년·중학·학생' 단서를 뺀다(검증용 재현 옵션)")
    ap.add_argument('--since', default=None, help='이 월(YYYY-MM) 이후 등장한 고유 강좌만 all.json에 넣음(기본: 전체)')
    ap.add_argument('--min-rows', type=int, default=50, help='자료 기준 월로 삼을 최소 행 수(기본 50)')
    args = ap.parse_args()
    use_youth = not args.no_name_youth

    os.makedirs(args.out, exist_ok=True)

    # 1) 읽기 + 센터 판별
    rows_all = []
    center_rows = collections.Counter()
    center_files = {}
    for path in args.csv:
        header, rows = read_csv(path)
        cid = detect_center(header, path)
        if not cid:
            print(f'[건너뜀] 센터를 알 수 없는 파일: {path}', file=sys.stderr)
            continue
        cols = pick_format(cid, header)
        if not cols:
            sys.exit(f'{CENTERS[cid]["name"]} 파일의 열 이름이 아는 형식과 다릅니다. CENTERS[{cid!r}]["formats"]에 새 형식을 넣으세요.\n머리글: {header}')
        CENTERS[cid]['cols'] = cols
        print(f'[열 대응] {CENTERS[cid]["name"]}: ' + ', '.join(f'{k}={cols[k]}' for k in COL_KEYS)
              + (' (개설 월은 시작종료일자의 시작일)' if cols.get('month_from_period') else ''))
        center_files[cid] = os.path.basename(path)
        fm = FILE_DATE_RE.search(os.path.basename(path))
        CENTERS[cid]['file_date'] = f'{fm.group(1)}-{fm.group(2)}-{fm.group(3)}' if fm else None
        mismatch = 0
        for r in rows:
            r['_center'] = cid
            if cols.get('month_from_period'):
                r['_month'] = parse_month(r.get(cols['start'], ''))
                raw = re.match(r'\d{2}(\d{2})-(\d{2})-(\d{2})', r.get(cols['month'], ''))
                if raw and r['_month'] != f'20{raw.group(3)}-{raw.group(2)}':
                    mismatch += 1
            else:
                r['_month'] = parse_month(r.get(cols['month'], ''))
            rows_all.append(r)
            center_rows[cid] += 1
        if cols.get('month_from_period'):
            print(f'  {cols["month"]} 열(연도가 일 자리)과 시작일의 월이 다른 행: {mismatch}개')

    # 2) 센터별 월 분포 → 기준 월
    month_counts = {cid: collections.Counter() for cid in center_files}
    for r in rows_all:
        if r['_month']:
            month_counts[r['_center']][r['_month']] += 1
    center_meta = {}
    for cid in center_files:
        mc = month_counts[cid]
        if not mc:
            continue
        months_sorted = sorted(mc)
        file_date = CENTERS[cid].get('file_date')
        asof_month = file_date[:7] if file_date else months_sorted[-1]
        # 자료 기준 월: 파일 수정일(파일명 날짜)이 속한 달까지 중, 행이 min-rows 이상인 가장 최근 월
        cands = [m for m in months_sorted if m <= asof_month and mc[m] >= args.min_rows]
        snapshot = cands[-1] if cands else max(months_sorted, key=lambda m: mc[m])
        future = [m for m in months_sorted if m > asof_month]
        center_meta[cid] = dict(
            id=cid, name=CENTERS[cid]['name'], short=CENTERS[cid]['short'], region=CENTERS[cid]['region'],
            site=CENTERS[cid]['site'], portal_id=CENTERS[cid]['portal'], file=center_files[cid], file_date=file_date,
            rows=center_rows[cid], first_month=months_sorted[0], latest_month=months_sorted[-1],
            snapshot_month=snapshot, rows_in_snapshot=mc[snapshot], rows_in_latest=mc[months_sorted[-1]],
            future_months={m: mc[m] for m in future},
            recent_month_rows={m: mc[m] for m in months_sorted[-8:]},
        )

    # 3) 강사 실명 제거: 1차로 엄격 패턴에서 이름 사전을 모으고, 2차로 사전까지 써서 지운다
    name_dict = collections.Counter()
    for r in rows_all:
        nm = r[CENTERS[r['_center']]['cols']['name']]
        _, tok = strip_instructor(nm, set())
        if tok and len(tok) >= 3:
            name_dict[tok] += 1
    name_set = set(name_dict)
    removed = collections.Counter()
    removed_rows = 0
    for r in rows_all:
        cols = CENTERS[r['_center']]['cols']
        clean, tok = strip_instructor(r[cols['name']], name_set)
        clean = re.sub(r'\s{2,}', ' ', clean).strip()
        r['_name_clean'] = clean
        r['_removed'] = tok
        if tok:
            removed[tok] += 1
            removed_rows += 1

    # 남을 수 있는 경우: 지우지 않았지만 끝 토큰이 성씨로 시작하는 한글 2~4자
    leftovers = collections.Counter()
    for r in rows_all:
        if r['_removed']:
            continue
        m = re.search(r'([가-힣]{2,4})\s*$', r['_name_clean'])
        if m and m.group(1)[0] in SURNAMES and m.group(1) not in STOP_WORDS and not any(m.group(1).endswith(s) for s in STOP_SUFFIX):
            leftovers[m.group(1)] += 1

    # 4) 고유 강좌로 묶기
    groups = {}
    for r in rows_all:
        cid = r['_center']
        cols = CENTERS[cid]['cols']
        start, end, start_hour = parse_time(r.get(cols['time'], ''))
        key = (cid, r.get(cols['sport'], ''), r['_name_clean'], r.get(cols['days'], ''), start)
        g = groups.setdefault(key, dict(rows=[]))
        g['rows'].append(r)

    courses = []
    for idx, (key, g) in enumerate(sorted(groups.items(), key=lambda kv: (kv[0][0], kv[0][1], kv[0][4] or '', kv[0][2]))):
        cid, sport, name_clean, days_raw, start = key
        cols = CENTERS[cid]['cols']
        rows = sorted(g['rows'], key=lambda r: r['_month'] or '')
        months = sorted(set(r['_month'] for r in rows if r['_month']))
        latest = rows[-1]
        start, end, start_hour = parse_time(latest.get(cols['time'], ''))
        regular, paren, notes = parse_days(days_raw)
        regular, paren, adj_reasons = adjust_days_by_center(cid, sport, name_clean, regular, paren, notes)
        fees = [parse_int(r.get(cols['fee'], '')) for r in rows]
        fees = [f for f in fees if f]
        fee_latest = parse_int(latest.get(cols['fee'], '')) or None
        # 대상: 비지 않은 대상 열 값 중 가장 많이 나온 값(같으면 최근 값). 값이 둘 이상이면 target_raw_values에 남김
        tvals = [r.get(cols['target'], '') for r in rows if r.get(cols['target'], '')]
        target_raw = ''
        if tvals:
            cnt = collections.Counter(tvals)
            top = max(cnt.values())
            target_raw = [v for v in reversed(tvals) if cnt[v] == top][0]
        target_raw_values = sorted(set(tvals)) if len(set(tvals)) > 1 else None
        group, subtype, source = classify_target(target_raw, name_clean, use_youth)
        dates = parse_dates(latest.get(cols['start'], ''), latest.get(cols['end'], ''))
        d_start = dates[0] if dates else None
        d_end = next((d for d in dates[1:] if d != d_start), None) if len(dates) > 1 else None
        ongoing = d_end is not None and d_end.startswith('9999')
        short_course = False
        if d_start and d_end and not ongoing:
            try:
                days_len = (dt.date.fromisoformat(d_end) - dt.date.fromisoformat(d_start)).days
                short_course = 0 <= days_len <= 20
            except ValueError:
                pass
        core = re.sub(r'\([^)]*\)|\[[^\]]*\]', '', name_clean)   # 괄호 속 "(토.자유수영)"은 자유이용 강좌가 아님
        is_free_use = bool(FREE_USE_RE.search(core)) or bool(FREE_USE_RE.search(sport))
        is_fee_item = bool(FEE_ITEM_RE.search(name_clean))
        is_group = bool(GROUP_RE.search(name_clean))
        is_special = bool(SPECIAL_RE.search(name_clean) or SPECIAL_RE.search(sport) or any('방' in n for n in notes))
        age_hint = ' / '.join(dict.fromkeys(m.group(0).strip() for m in AGE_RE.finditer(name_clean))) or None
        c = dict(
            id=f'{cid}-{idx:05d}',
            center=cid,
            sport=sport, name=name_clean, name_had_instructor=any(r['_removed'] for r in rows),
            days=regular, paren_days=paren, days_raw=days_raw, days_notes=notes + adj_reasons,
            weekend_lesson=any(d in ('토', '일') for d in regular),
            time_start=start, time_end=end, start_hour=start_hour,
            capacity=parse_int(latest.get(cols['cap'], '')),
            fee=fee_latest, fee_min=min(fees) if fees else None, fee_max=max(fees) if fees else None,
            within_voucher_limit=(fee_latest is not None and fee_latest <= VOUCHER_LIMIT),
            target_raw=target_raw or None, target_raw_values=target_raw_values,
            target_group=group, target_subtype=subtype, target_source=source,
            age_hint=age_hint,
            is_special=is_special, short_course=short_course, is_free_use=is_free_use, is_fee_item=is_fee_item, is_group=is_group,
            months=months, first_month=months[0] if months else None, last_month=months[-1] if months else None,
            n_months=len(months),
            is_current=(center_meta[cid]['snapshot_month'] in months),
            in_2026_01=('2026-01' in months),
            period_start=d_start, period_end=None if ongoing else d_end, ongoing=ongoing,
        )
        courses.append(c)

    if args.since:
        courses = [c for c in courses if c['last_month'] and c['last_month'] >= args.since]

    kids = [c for c in courses if c['target_group'] == 'kids' and not c['is_free_use'] and not c['is_fee_item'] and not c['is_group']]

    # 5) 수치
    def dist(cs, keyfn):
        d = collections.Counter()
        for c in cs:
            k = keyfn(c)
            if isinstance(k, list):
                for kk in k:
                    d[kk] += 1
            else:
                d[k] += 1
        return dict(sorted(d.items(), key=lambda kv: str(kv[0])))

    def hour_band(c):
        h = c['start_hour']
        if h is None:
            return '미상'
        if h < 9:
            return '06~08시'
        if h < 12:
            return '09~11시'
        if h < 16:
            return '12~15시'
        if h < 18:
            return '16~17시'
        return '18시 이후'

    def summarize(cs, label):
        return dict(
            label=label, n=len(cs),
            by_center={CENTERS[k]['short']: v for k, v in dist(cs, lambda c: c['center']).items()},
            within_limit=sum(1 for c in cs if c['within_voucher_limit']),
            within_limit_by_center={CENTERS[k]['short']: v for k, v in dist([c for c in cs if c['within_voucher_limit']], lambda c: c['center']).items()},
            fee_missing=sum(1 for c in cs if c['fee'] is None),
            by_weekday=dist(cs, lambda c: c['days'] or ['미상']),
            weekend_lesson=sum(1 for c in cs if c['weekend_lesson']),
            weekend_or_paren_sat=sum(1 for c in cs if c['weekend_lesson'] or c['paren_days']),
            paren_sat_only=sum(1 for c in cs if c['paren_days'] and not c['weekend_lesson']),
            by_hour_band=dist(cs, hour_band),
            by_center_hour_band={CENTERS[k]['short']: dist([c for c in cs if c['center'] == k], hour_band) for k in CENTERS if any(c['center'] == k for c in cs)},
            by_center_weekday={CENTERS[k]['short']: dist([c for c in cs if c['center'] == k], lambda c: c['days'] or ['미상']) for k in CENTERS if any(c['center'] == k for c in cs)},
            by_center_paren_days={CENTERS[k]['short']: dist([c for c in cs if c['center'] == k], lambda c: c['paren_days'] or ['없음']) for k in CENTERS if any(c['center'] == k for c in cs)},
            by_start_hour=dist(cs, lambda c: c['start_hour'] if c['start_hour'] is not None else '미상'),
            by_subtype=dist(cs, lambda c: c['target_subtype'] or '미상'),
            by_source=dist(cs, lambda c: c['target_source'] or '미상'),
            estimated_ratio=round(sum(1 for c in cs if c['target_source'] == '추정') / len(cs), 3) if cs else None,
            by_sport_top=dict(collections.Counter(c['sport'] for c in cs).most_common(12)),
            special=sum(1 for c in cs if c['is_special']),
        )

    # 검증용 재현: 2026-01 등장분을 "원 강좌명(강사명 포함)" 기준으로 다시 묶어 센다
    def count_2026_01(use_youth_flag):
        uniq = {}
        for r in rows_all:
            if r['_month'] != '2026-01':
                continue
            cid = r['_center']; cols = CENTERS[cid]['cols']
            group, _, _ = classify_target(r.get(cols['target'], ''), r[cols['name']], use_youth_flag)
            if group != 'kids':
                continue
            start, _, _ = parse_time(r.get(cols['time'], ''))
            uniq.setdefault((cid, r[cols['sport']], r[cols['name']].strip(), r[cols['days']], start), r)
        per = collections.Counter(); per_fee = collections.Counter(); we = 0
        for (cid, *_), r in uniq.items():
            per[CENTERS[cid]['short']] += 1
            fee = parse_int(r.get(CENTERS[cid]['cols']['fee'], ''))
            if fee and fee <= VOUCHER_LIMIT:
                per_fee[CENTERS[cid]['short']] += 1
            if re.search(r'[토일]', r.get(CENTERS[cid]['cols']['days'], '')):
                we += 1
        return dict(total=len(uniq), by_center=dict(per), within_limit=sum(per_fee.values()), within_limit_by_center=dict(per_fee),
                    weekend_token_incl_paren=we)

    stats = dict(
        generated_at=dt.datetime.now().isoformat(timespec='seconds'),
        voucher_limit=VOUCHER_LIMIT,
        name_youth_keyword_used=use_youth,
        centers=center_meta,
        rows_total=len(rows_all),
        unique_courses_total=len(courses),
        unique_courses_by_center={CENTERS[k]['short']: v for k, v in dist(courses, lambda c: c['center']).items()},
        instructor_removed_rows=removed_rows,
        instructor_removed_unique_courses=sum(1 for c in courses if c['name_had_instructor']),
        instructor_tokens=dict(removed.most_common()),
        instructor_tokens_by_center={CENTERS[k]['short']: v for k, v in dist([r for r in rows_all if r['_removed']], lambda r: r['_center']).items()},
        possible_leftover_tail_tokens=dict(leftovers.most_common(40)),
        kids_all_time=summarize(kids, '어린이·청소년·유아 고유 강좌(전체 기간)'),
        kids_current=summarize([c for c in kids if c['is_current']], '어린이·청소년·유아 고유 강좌(센터별 자료 기준 월 개설분)'),
        kids_2026_01=summarize([c for c in kids if c['in_2026_01']], '어린이·청소년·유아 고유 강좌(2026-01 개설분, 강사명 지운 이름 기준)'),
        kids_2026_01_rawname_default=count_2026_01(True),
        kids_2026_01_rawname_strict=count_2026_01(False),
        kids_special_by_month=dist([c for c in kids if c['is_special']], lambda c: c['months']),
        all_current_by_center={CENTERS[k]['short']: v for k, v in dist([c for c in courses if c['is_current']], lambda c: c['center']).items()},
    )

    meta = dict(
        title='한국체육산업개발 네 센터 강좌 — 고유 강좌 묶음',
        generated_at=stats['generated_at'],
        voucher_limit=VOUCHER_LIMIT,
        voucher_limit_note='2026년 스포츠강좌이용권(유·청소년) 월 지원 한도 10만 5천원. 월 수강료가 한도 이하라는 뜻일 뿐이며, 강좌 단위 이용권 결제 가능 여부는 확인하지 않음',
        centers=center_meta,
        rules=dict(
            unique_key='센터·종목·강좌명(강사명 제거)·요일 원문·시작시각',
            target='대상 열 1순위(target_source=열), 비었거나 전체/성인남여및청소년이면 강좌명 단서로 추정(target_source=추정)',
            name_keywords=dict(유아=NAME_KW_INFANT, 어린이=NAME_KW_CHILD, 청소년=NAME_KW_YOUTH if use_youth else []),
            paren_days='"(토)"처럼 괄호 친 요일은 정규 수업 요일이 아니라 자유이용 표시로 보고 paren_days에 분리',
            is_current='센터별 snapshot_month(파일 수정일이 속한 달까지 중 행 50개 이상인 가장 최근 월)에 등장한 강좌. 그 뒤 달(future_months)은 선등록분',
            days_adjust='일산 수영: 강좌명 (토.자유수영)의 토, 월~금+일의 일은 자유수영 요일로 보고 paren_days로 옮김(days_notes에 사유)',
            link='신청·안내 링크는 meta.centers[center].site(센터 누리집). 강좌별 링크는 원자료에 없음',
            capacity='정원은 모집 인원이며 남은 자리가 아님',
        ),
        sources=[f"공공데이터포털 {CENTERS[c]['portal']} {CENTERS[c]['name']} 강좌정보 ({center_files[c]})" for c in center_files],
    )

    with open(os.path.join(args.out, 'all.json'), 'w', encoding='utf-8') as f:
        json.dump(dict(meta=dict(meta, count=len(courses)), courses=courses), f, ensure_ascii=False, separators=(',', ':'))
    with open(os.path.join(args.out, 'kids.json'), 'w', encoding='utf-8') as f:
        json.dump(dict(meta=dict(meta, count=len(kids), subset='target_group=kids and not is_free_use and not is_fee_item and not is_group'), courses=kids), f, ensure_ascii=False, separators=(',', ':'))
    with open(os.path.join(args.out, 'stats.json'), 'w', encoding='utf-8') as f:
        json.dump(stats, f, ensure_ascii=False, indent=1)

    # 콘솔 요약
    print(json.dumps({k: stats[k] for k in ('centers', 'rows_total', 'unique_courses_total', 'unique_courses_by_center',
                                             'instructor_removed_rows', 'instructor_removed_unique_courses', 'instructor_tokens_by_center')},
                     ensure_ascii=False, indent=1))
    for k in ('kids_all_time', 'kids_current', 'kids_2026_01'):
        s = stats[k]
        print(f"\n[{s['label']}] n={s['n']} by_center={s['by_center']} within_limit={s['within_limit']} {s['within_limit_by_center']} "
              f"weekend_lesson={s['weekend_lesson']} (+paren_sat={s['weekend_or_paren_sat']}) estimated_ratio={s['estimated_ratio']} by_source={s['by_source']}")
        print('  by_weekday', s['by_weekday'], '\n  by_hour_band', s['by_hour_band'], '\n  by_subtype', s['by_subtype'])
    print('\n[2026-01 원 강좌명 기준 재현] 기본(청소년 단서 포함):', stats['kids_2026_01_rawname_default'])
    print('[2026-01 원 강좌명 기준 재현] 엄격(청소년 단서 제외):', stats['kids_2026_01_rawname_strict'])
    print('\n강사명으로 지운 토큰:', dict(removed.most_common()))
    print('남을 수 있는 끝 토큰(성씨 시작, 미삭제):', dict(leftovers.most_common(40)))
    for fn in ('all.json', 'kids.json', 'stats.json'):
        print(fn, os.path.getsize(os.path.join(args.out, fn)) // 1024, 'KB')


if __name__ == '__main__':
    main()
