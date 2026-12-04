import json,html,sys,re
# Phone-width board: one column, 1080 px wide. usage: render-board-mobile.py register.json out.html commit
LAT=re.compile(r"\([0-9]+\)|[A-Za-z0-9][A-Za-z0-9 ./_:+#%()&',\\-]*[A-Za-z0-9)#%]|[A-Za-z0-9]")
def mix(t):
    out=[];pos=0
    for m in LAT.finditer(t):
        out.append(html.escape(t[pos:m.start()]));out.append('<bdi dir="ltr">'+html.escape(m.group(0))+'</bdi>');pos=m.end()
    out.append(html.escape(t[pos:]));return ''.join(out)
d=json.load(open(sys.argv[1]));out=sys.argv[2];commit=sys.argv[3]
lab={"fixed":"تم","awaiting":"مستني مراجعة","partial":"جزئي","open":"مفتوح","accepted":"مقبول (دفع)"}
tot={k:0 for k in lab};secs=[]
for s in d['sections']:
    c={k:0 for k in lab};rows=[]
    for i,it in enumerate(s['items'],1):
        st,t=it[0],it[1];c[st]+=1;tot[st]+=1
        rows.append(f'<div class="it"><span class="no">{i}</span><span class="t">{mix(t)}</span><span class="chip {st}">{lab[st]}</span></div>')
    mini=' '.join(f'<b class="{k}">{c[k]} {lab[k]}</b>' for k in lab if c[k])
    secs.append(f'<section><h2><span>{html.escape(s["title"])}</span><span class="mini">{mini}</span></h2>{"".join(rows)}</section>')
n=sum(tot.values())
page=f'''<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><style>
*{{box-sizing:border-box}}body{{margin:0;width:1080px;background:#0f1b1a;color:#eef6f4;font-family:"Noto Sans Arabic","DejaVu Sans",sans-serif;padding:40px 36px}}
h1{{margin:0;font-size:68px}}.meta{{color:#a9c2bd;font-size:34px;line-height:1.7;margin:12px 0 26px}}
.tot{{display:flex;gap:14px;margin-bottom:34px}}.tc{{flex:1;border-radius:22px;padding:18px 6px;text-align:center;font-size:62px;font-weight:800}}.tc small{{display:block;font-size:30px;font-weight:600;margin-top:2px}}
.fixed{{background:#15402f;color:#6ee7a8}}.awaiting{{background:#12283a;color:#7dd3fc}}.partial{{background:#463a12;color:#fbbf24}}.open{{background:#4a1d1d;color:#ff9a9a}}.accepted{{background:#12283a;color:#9ecbff}}
.tc.all{{background:#26403c;color:#fff}}
section{{background:#162826;border-radius:26px;padding:24px 24px 14px;margin-bottom:30px}}
h2{{margin:0 0 16px;font-size:50px;display:flex;flex-direction:column;gap:8px;border-bottom:2px solid #2a4440;padding-bottom:14px}}
.mini{{font-size:30px;font-weight:600;display:flex;gap:18px;flex-wrap:wrap}}.mini b.fixed,.mini b.awaiting,.mini b.partial,.mini b.open{{background:none}}
.it{{display:flex;align-items:center;gap:18px;padding:22px 4px;border-bottom:1px solid #243c38}}.it:last-child{{border-bottom:0}}
.no{{flex:0 0 66px;height:66px;border-radius:33px;background:#2a4440;color:#dff0ec;font-size:34px;font-weight:800;display:flex;align-items:center;justify-content:center}}
.t{{flex:1;font-size:38px;line-height:1.6;text-align:right}}
.chip{{flex:0 0 auto;border-radius:30px;padding:8px 24px;font-size:32px;font-weight:800;line-height:1.5;white-space:nowrap}}
footer{{color:#8fa8a3;font-size:28px;margin-top:10px}}
</style><body><h1>لوحة مشاكل Orderly</h1>
<div class="meta">الإصدار <bdi>{html.escape(d["version"].split(" + ")[0])}</bdi> · الكومِت <bdi>{html.escape(commit)}</bdi><br>التاريخ <bdi>{html.escape(d["updated"].split(" (")[0])}</bdi> · <bdi>{n}</bdi> بند في <bdi>{len(d["sections"])}</bdi> قسم</div>
<div class="tot"><div class="tc all">{n}<small>الكل</small></div><div class="tc fixed">{tot["fixed"]}<small>تم</small></div><div class="tc awaiting">{tot["awaiting"]}<small>مستني مراجعة</small></div><div class="tc partial">{tot["partial"]}<small>جزئي</small></div><div class="tc open">{tot["open"]}<small>مفتوح</small></div><div class="tc accepted">{tot["accepted"]}<small>مقبول (دفع)</small></div></div>
{"".join(secs)}<footer>المصدر: docs/PROBLEM-REGISTER.json · تم = اتصلّح وتأكدنا منه لايف</footer></body></html>'''
open(out,'w').write(page)
