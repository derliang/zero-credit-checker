"""開發用核對：把 .xlsx 的公式快取值全部改成 999，交給 LibreOffice 強制重算，
再比對重算結果與報表寫入的值（＝引擎算出的值）是否完全相同。
用法：python3 scripts/verify-xlsx-formulas.py 檔案.xlsx   （需要 soffice 與 openpyxl）"""
import os, re, shutil, subprocess, sys, tempfile, zipfile
import openpyxl

src = os.path.abspath(sys.argv[1])
tmp = tempfile.mkdtemp()
prof = os.path.join(tmp, 'profile', 'user'); os.makedirs(prof)
open(os.path.join(prof, 'registrymodifications.xcu'), 'w').write('''<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Calc/Formula/Load"><prop oor:name="OOXMLRecalcMode" oor:op="fuse"><value>0</value></prop></item>
</oor:items>''')
tampered = os.path.join(tmp, 'tampered.xlsx')
with zipfile.ZipFile(src) as zi, zipfile.ZipFile(tampered, 'w') as zo:
    for item in zi.infolist():
        data = zi.read(item.filename)
        if item.filename.startswith('xl/worksheets/'):
            data = re.sub(rb'(</f><v>)[^<]*(</v>)', rb'\g<1>999\g<2>', data)
        zo.writestr(item, data)
outdir = os.path.join(tmp, 'out')
subprocess.run(['soffice', f'-env:UserInstallation=file://{tmp}/profile', '--headless', '--calc', '--convert-to', 'xlsx', '--outdir', outdir, tampered], check=True, capture_output=True, timeout=300)
orig_f = openpyxl.load_workbook(src)
orig_v = openpyxl.load_workbook(src, data_only=True)
recalc = openpyxl.load_workbook(os.path.join(outdir, 'tampered.xlsx'), data_only=True)
n = bad = 0
for ws in orig_f.worksheets:
    for row in ws.iter_rows():
        for c in row:
            if isinstance(c.value, str) and c.value.startswith('='):
                n += 1
                a = orig_v[ws.title][c.coordinate].value
                b = recalc[ws.title][c.coordinate].value
                ok = (abs(float(a) - float(b)) < 1e-9) if isinstance(a, (int, float)) and isinstance(b, (int, float)) else a == b
                if not ok:
                    bad += 1
                    print('不一致', ws.title, c.coordinate, c.value, a, b)
shutil.rmtree(tmp)
print(f'公式 {n} 個，重算後不一致 {bad} 個')
sys.exit(1 if bad or n == 0 else 0)
