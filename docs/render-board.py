import json,html,sys,re
LAT=re.compile(r"[A-Za-z0-9][A-Za-z0-9 ./_:+#%()&',\\-]*[A-Za-z0-9)#%]|[A-Za-z0-9]")
def mix(t):
    out=[];pos=0
    for m in LAT.finditer(t):
        out.append(html.escape(t[pos:m.start()]))
        out.append('<bdi dir="ltr">'+html.escape(m.group(0))+'</bdi>')
        pos=m.end()
    out.append(html.escape(t[pos:]))
    return ''.join(out)

d=json.load(open(sys.argv[1]));out=sys.argv[2]
sym={"fixed":("✓","fixed"),"partial":("◐","partial"),"open":("✗","open"),"awaiting":("⏳","awaiting")}
tot={k:0 for k in sym}
cards=[]
for s in d['sections']:
    c={k:0 for k in sym};rows=[]
    for i,(st,t,n) in enumerate(s['items'],1):
        c[st]+=1;tot[st]+=1
        rows.append(f'<div class="it {st}"><span class="mk">{sym[st][0]}</span><div><div class="t"><span class="no">{i}</span> {mix(t)}</div><div class="n">{mix(n)}</div></div></div>')
    cards.append(f'<section><h2>{html.escape(s["title"])}<span class="cnt"><b class="g">{c["fixed"]}✓</b> <b class="w">{c["awaiting"]}⏳</b> <b class="a">{c["partial"]}◐</b> <b class="r">{c["open"]}✗</b></span></h2>{"".join(rows)}</section>')
n=sum(tot.values())
page=f'''<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><style>
*{{box-sizing:border-box}}body{{margin:0;background:#0f1b1a;color:#e8f1ef;font-family:"Noto Sans Arabic","DejaVu Sans",sans-serif;width:1900px;padding:36px}}
header{{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:20px}}h1{{margin:0;font-size:40px}}.sub{{color:#9fb6b1;font-size:18px;margin-top:6px}}
.stats{{display:flex;gap:14px}}.st{{padding:10px 22px;border-radius:14px;font-size:22px;font-weight:700;text-align:center}}.st small{{display:block;font-size:14px;font-weight:400}}
.st.g{{background:#15402f;color:#6ee7a8}}.st.w{{background:#12283a;color:#7dd3fc}}.st.a{{background:#463a12;color:#fbbf24}}.st.r{{background:#4a1d1d;color:#ff8a8a}}
.legend{{color:#9fb6b1;font-size:16px;margin-bottom:18px}}
.cols{{column-count:3;column-gap:22px}}
section{{break-inside:avoid;background:#162826;border-radius:16px;padding:14px 16px;margin-bottom:22px}}
h2{{margin:0 0 10px;font-size:26px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #2a4440;padding-bottom:8px}}
.cnt{{font-size:16px;font-weight:600}}.cnt .g{{color:#6ee7a8}}.cnt .a{{color:#fbbf24}}.cnt .r{{color:#ff8a8a}}.cnt .w{{color:#7dd3fc}}
.it{{display:flex;gap:10px;align-items:flex-start;padding:8px 10px;border-radius:10px;margin-bottom:6px}}
.mk{{flex:0 0 28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:17px}}
.it>div{{flex:1;text-align:right}}.no{{display:inline-block;min-width:26px;text-align:center;background:#2a4440;color:#cfe3de;border-radius:7px;font-size:14px;font-weight:700;margin-left:6px;padding:0 5px}}.t{{font-size:17px;line-height:1.45}}.n{{font-size:13px;color:#8fa8a3;margin-top:1px}}
.it.fixed .mk{{background:#1f6b4a;color:#c9ffe3}}.it.fixed .t{{color:#cfe3de}}
.it.awaiting{{background:#12283a}}.it.awaiting .mk{{background:#0369a1;color:#dff3ff}}
.it.partial{{background:#2c2610}}.it.partial .mk{{background:#a8780b;color:#fff3cf}}
.it.open{{background:#3a1717;border-right:5px solid #ff5d5d}}.it.open .mk{{background:#d63c3c;color:#fff}}.it.open .t{{font-weight:700;color:#ffd6d6}}
footer{{color:#8fa8a3;font-size:15px;margin-top:6px}}
</style><body><header><div><h1>لوحة مشاكل Orderly</h1><div class="sub"><bdi>{html.escape(d["version"])}</bdi> · آخر تحديث <bdi>{html.escape(d["updated"])}</bdi> · <bdi>{n}</bdi> بند</div></div>
<div class="stats"><div class="st g">{tot["fixed"]}<small>اتصلّح ✓</small></div><div class="st w">{tot["awaiting"]}<small>مستني مراجعة ⏳</small></div><div class="st a">{tot["partial"]}<small>جزئي ◐</small></div><div class="st r">{tot["open"]}<small>مفتوح ✗</small></div></div></header>
<div class="legend">✓ اتصلّح وتم التأكد ووافق عليه المراجعون · ⏳ اتصلّح واتأكدنا منه ومستني موافقة المراجعين · ◐ جزئي (مخفف أو مثبت في الكود فقط) · ✗ مفتوح (أحمر) · مفيش ادعاء 100%، والقائمة مرقّمة داخل كل قسم (مثلًا: الإيميل 6)، وبتتحدث مع كل مشكلة جديدة أو إصلاح</div>
<div class="cols">{"".join(cards)}</div><footer>المصدر: docs/PROBLEM-REGISTER.json في الريبو · فيديو MEDOCODE الستة خطوات مغطّاة في قسمي السرعة وقاعدة البيانات</footer></body></html>'''
open(out,'w').write(page)
