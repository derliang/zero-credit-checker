# 缺曠驗算路徑 C：用 Python xlrd（與前端讀取器完全無關）讀 .xls，逐格重算。
# 由 scripts/verify-attendance.mjs 呼叫；輸出 JSON 到 stdout，不寫檔。學號只當比對鍵，不會被印到畫面上。
# 需要 xlrd（pip install xlrd）；學校匯出的 BIFF7 檔要以 big5hkscs 解碼。
import json
import sys

import xlrd

COUNTED_CODES = {'曠', '事', '缺'}  # 2026-12-11 使用者裁決：曠＋事＋缺
PERIOD_HEADERS = {'o': 0, 'O': 0, '0': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9}

path = sys.argv[1]
counted_periods = {int(x) for x in sys.argv[2].split(',')} if len(sys.argv) > 2 else {1, 2, 3, 4, 5, 6, 7}
book = xlrd.open_workbook(path, encoding_override='big5hkscs')
sh = book.sheet_by_index(0)
head = [str(sh.cell_value(0, c)).strip() for c in range(sh.ncols)]
c_no, c_seat, c_cls, c_date = head.index('學號'), head.index('座號'), head.index('班級'), head.index('日期')
pcols = [(PERIOD_HEADERS[h], i) for i, h in enumerate(head) if h in PERIOD_HEADERS]
seen = set()
students, codes = {}, {}
cells = counted = 0
for r in range(1, sh.nrows):
    no = str(sh.cell_value(r, c_no)).strip()
    key = no or f"{str(sh.cell_value(r, c_cls)).strip()}#{str(sh.cell_value(r, c_seat)).strip()}"
    date = sh.cell_value(r, c_date)
    for p, c in pcols:
        v = str(sh.cell_value(r, c)).strip()
        if not v:
            continue
        cells += 1
        k = (key, date, p)
        if k in seen:
            continue
        seen.add(k)
        codes[v] = codes.get(v, 0) + 1
        s = students.setdefault(key, [0, 0])
        s[0] += 1
        if p in counted_periods and v in COUNTED_CODES:
            s[1] += 1
            counted += 1
print(json.dumps({'cells': cells, 'counted': counted, 'codes': codes, 'students': students}, ensure_ascii=False))
