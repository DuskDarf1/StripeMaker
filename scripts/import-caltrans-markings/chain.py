import json,math,sys
def chain(segs,tol=1.2):
    segs=[list(s) for s in segs if len(s)>=2]
    rings=[];opens=[]
    while segs:
        cur=segs.pop(0)
        grown=True
        while grown:
            grown=False
            if math.dist(cur[0],cur[-1])<tol and len(cur)>3: break
            best=None
            for i,s in enumerate(segs):
                for rev in (False,True):
                    q=s[::-1] if rev else s
                    d=math.dist(cur[-1],q[0])
                    if d<tol and (best is None or d<best[0]): best=(d,i,q,'end')
                    d=math.dist(cur[0],q[-1])
                    if d<tol and (best is None or d<best[0]): best=(d,i,q,'start')
            if best:
                _,i,q,where=best;segs.pop(i)
                cur=cur+q[1:] if where=='end' else q[:-1]+cur
                grown=True
        (rings if math.dist(cur[0],cur[-1])<tol and len(cur)>3 else opens).append(cur)
    return rings,opens
FIG={'p6':{'FH1':(50,130,200,345),'FH2':(255,130,370,345),'FH3':(410,130,520,315),'FH4':(60,445,175,600),'FH5':(255,445,330,620)},
     'p4':{'IX':(420,95,530,305),'X':(430,420,540,585)}}
if __name__=='__main__':
    out={}
    for page,figs in FIG.items():
        segs=json.load(open(page+'.json'))
        red=[s['pts'] for s in segs if s['stroke'] and (s['stroke'].startswith('rgb(80.0') or s['stroke'].startswith('rgb(77.6'))]
        for name,(x0,y0,x1,y1) in figs.items():
            inside=[p for p in red if all(x0<=x<=x1 and y0<=y<=y1 for x,y in p)]
            rings,opens=chain(inside)
            out[name]={'rings':rings,'opens':opens}
            print(name,'segs',len(inside),'rings',[len(r) for r in rings],'open',[ (len(o),[round(v) for v in o[0]],[round(v) for v in o[-1]]) for o in opens][:8])
    json.dump(out,open('chained.json','w'))
