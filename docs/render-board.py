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
sym={"fixed":("✓","fixed"),"partial":("◐","partial"),"open":("✗","open"),"awaiting":("⏳","awaiting"),"accepted":("💳","accepted")}
tot={k:0 for k in sym}
cards=[]
for s in d['sections']:
    c={k:0 for k in sym};rows=[]
    for i,(st,t,n) in enumerate(s['items'],1):
        c[st]+=1;tot[st]+=1
        rows.append(f'<div class="it {st}"><span class="mk">{sym[st][0]}</span><div><div class="t"><span class="no">{i}</span> {mix(t)}</div><div class="n">{mix(n)}</div></div></div>')
    cards.append(f'<section><h2>{html.escape(s["title"])}<span class="cnt"><b class="g">{c["fixed"]}✓</b> <b class="w">{c["awaiting"]}⏳</b> <b class="a">{c["partial"]}◐</b> <b class="r">{c["open"]}✗</b> <b class="w">{c["accepted"]}💳</b></span></h2>{"".join(rows)}</section>')
n=sum(tot.values())
page=f'''<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><style>
*{{box-sizing:border-box}}body{{margin:0;background:#0f1b1a;color:#e8f1ef;font-family:"Noto Sans Arabic","DejaVu Sans",sans-serif;width:4400px;padding:48px}}
header{{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:20px}}h1{{margin:0;font-size:64px}}.sub{{color:#9fb6b1;font-size:28px;margin-top:10px}}
.stats{{display:flex;gap:14px}}.st{{padding:14px 30px;border-radius:18px;font-size:34px;font-weight:700;text-align:center}}.st small{{display:block;font-size:22px;font-weight:400}}
.st.g{{background:#15402f;color:#6ee7a8}}.st.w{{background:#12283a;color:#7dd3fc}}.st.a{{background:#463a12;color:#fbbf24}}.st.r{{background:#4a1d1d;color:#ff8a8a}}
.legend{{color:#9fb6b1;font-size:24px;margin-bottom:24px}}
.cols{{column-count:7;column-gap:26px}}
section{{background:#162826;border-radius:20px;padding:18px 20px;margin-bottom:26px}}
h2{{break-after:avoid;margin:0 0 12px;font-size:36px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #2a4440;padding-bottom:8px}}
.cnt{{font-size:24px;font-weight:600}}.cnt .g{{color:#6ee7a8}}.cnt .a{{color:#fbbf24}}.cnt .r{{color:#ff8a8a}}.cnt .w{{color:#7dd3fc}}
.it{{break-inside:avoid;display:flex;gap:12px;align-items:flex-start;padding:11px 12px;border-radius:12px;margin-bottom:8px}}
.mk{{flex:0 0 38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:23px}}
.it>div{{flex:1;text-align:right}}.no{{display:inline-block;min-width:34px;text-align:center;background:#2a4440;color:#cfe3de;border-radius:9px;font-size:20px;font-weight:700;margin-left:8px;padding:1px 8px}}.t{{font-size:25px;line-height:1.5}}.n{{font-size:19px;color:#8fa8a3;margin-top:3px}}
.it.fixed .mk{{background:#1f6b4a;color:#c9ffe3}}.it.fixed .t{{color:#cfe3de}}
.it.awaiting{{background:#12283a}}.it.awaiting .mk{{background:#0369a1;color:#dff3ff}}
.it.partial{{background:#2c2610}}.it.partial .mk{{background:#a8780b;color:#fff3cf}}
.it.open{{background:#3a1717;border-right:5px solid #ff5d5d}}.it.open .mk{{background:#d63c3c;color:#fff}}.it.open .t{{font-weight:700;color:#ffd6d6}}
.it.accepted{{background:#101f2c}}.it.accepted .mk{{background:#2b6cb0;color:#e6f2ff}}.it.accepted .t{{color:#dbe9f6}}
footer{{color:#8fa8a3;font-size:22px;margin-top:10px}}
</style><body><header><div><h1>لوحة مشاكل Orderly</h1><div class="sub"><bdi>{html.escape(d["version"])}</bdi> · آخر تحديث <bdi>{html.escape(d["updated"])}</bdi> · <bdi>{n}</bdi> بند</div></div>
<div class="stats"><div class="st g">{tot["fixed"]}<small>اتصلّح ✓</small></div><div class="st w">{tot["awaiting"]}<small>مستني مراجعة ⏳</small></div><div class="st a">{tot["partial"]}<small>جزئي ◐</small></div><div class="st r">{tot["open"]}<small>مفتوح ✗</small></div><div class="st w">{tot["accepted"]}<small>مقبول بقرار المالك - محتاج دفع</small></div></div></header>
<div class="legend">✓ اتصلّح وتم التأكد ووافق عليه المراجعون · ⏳ اتصلّح واتأكدنا منه ومستني موافقة المراجعين · ◐ جزئي (مخفف أو مثبت في الكود فقط) · ✗ مفتوح (أحمر) · مفيش ادعاء 100%، والقائمة مرقّمة داخل كل قسم (مثلًا: الإيميل 6)، وبتتحدث مع كل مشكلة جديدة أو إصلاح</div>
<div class="cols">{"".join(cards)}</div><footer>المصدر: docs/PROBLEM-REGISTER.json في الريبو · فيديو MEDOCODE الستة خطوات مغطّاة في قسمي السرعة وقاعدة البيانات</footer></body></html>'''
open(out,'w').write(page)
