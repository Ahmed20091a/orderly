# Recomputes md5 of every committed function body (last definition per name and argument count) and compares with prod md5(prosrc). Needs: bash /tmp/pq.sh (psql wrapper to the prod DB).
import re,glob,hashlib,subprocess,sys
src={}
for f in sorted(glob.glob('supabase/migrations/*.sql')):
    t=open(f).read()
    for m in re.finditer(r'create\s+(?:or\s+replace\s+)?function\s+public\.([a-z_0-9]+)\s*\(',t,re.I):
        rest=t[m.end():]
        d=re.search(r'\$([a-z_]*)\$',rest)
        if not d: continue
        tag=d.group(0); st=d.end(); en=rest.find(tag,st)
        sig=rest[:d.start()]
        depth=1;i=0
        while i<len(sig) and depth>0:
            depth+= (sig[i]=='(')-(sig[i]==')'); i+=1
        inner=sig[:i-1].strip(); nargs=0 if not inner else len(re.split(r',(?![^()]*\))',inner))
        src[(m.group(1),nargs)]=(f.split('/')[-1],hashlib.md5(rest[st:en].encode()).hexdigest())
out=subprocess.run(['bash','/tmp/pq.sh','-At','-F','|','-c',"select proname, md5(prosrc), pronargs from pg_proc where pronamespace='public'::regnamespace and prokind='f' order by 1"],capture_output=True,text=True).stdout
prod={}
for l in out.strip().split('\n'):
    n,h,a=l.split('|'); prod.setdefault(n,[]).append((h,int(a)))
match=mis=nosrc=0; bad=[]
for n,hs in prod.items():
    for h,a in hs:
        if (n,a) not in src: nosrc+=1; bad.append((n,a,'no source')); continue
        if src[(n,a)][1]==h: match+=1
        else: mis+=1; bad.append((n,a,src[(n,a)][0]))
print('prod public functions:',sum(len(v) for v in prod.values()),'| matched to committed source (last definition):',match,'| mismatched:',mis,'| not defined by name in migrations:',nosrc)
print('mismatches / unmatched',bad)
