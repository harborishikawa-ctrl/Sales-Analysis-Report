"""営業分析表（.xlsx）を、テスト用のJSON（値と数式）に書き出す。
使い方: python3 -I tests/dump_xlsx.py <入力.xlsx> <出力.json>
"""
import json, sys, datetime, openpyxl

def conv(v):
    if isinstance(v, datetime.datetime):
        return {"__date": v.strftime("%Y-%m-%d")}
    return "" if v is None else v

src, dst = sys.argv[1], sys.argv[2]
wv = openpyxl.load_workbook(src, data_only=True)
wf = openpyxl.load_workbook(src)
out = {}
for name in wv.sheetnames:
    sv, sf = wv[name], wf[name]
    maxr = min(sv.max_row, 120)
    maxc = sv.max_column
    vals, fors = [], []
    for r in range(1, maxr + 1):
        vals.append([conv(sv.cell(r, c).value) for c in range(1, maxc + 1)])
        fors.append([(f if isinstance(f := sf.cell(r, c).value, str) and f.startswith("=") else "") for c in range(1, maxc + 1)])
    out[name] = {"values": vals, "formulas": fors}
json.dump(out, open(dst, "w"), ensure_ascii=False)
