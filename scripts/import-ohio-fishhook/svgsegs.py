# Flatten stroked paths of pdftocairo SVG into page-coordinate polylines.
import re,sys,json
def parse(svgfile):
    s=open(svgfile).read()
    out=[]
    for m in re.finditer(r'<path ([^>]*)/>',s):
        a=m.group(1)
        g=lambda k:(re.search(k+r'="([^"]*)"',a) or [None,None])[1]
        stroke,fill,d,tr,sw=g('stroke'),g('fill'),g('d'),g('transform'),g('stroke-width')
        if not d: continue
        M=[1,0,0,1,0,0]
        if tr:
            mm=re.match(r'matrix\(([^)]*)\)',tr)
            if mm: M=[float(v) for v in mm.group(1).replace(',',' ').split()]
        T=lambda x,y:(M[0]*x+M[2]*y+M[4],M[1]*x+M[3]*y+M[5])
        toks=re.findall(r'[MLCZ]|-?[\d.]+(?:e-?\d+)?',d)
        polys=[];cur=[];i=0;cmd=None;start=None
        while i<len(toks):
            t=toks[i]
            if t in 'MLCZ': cmd=t;i+=1
            if cmd=='M':
                if cur: polys.append(cur)
                x,y=float(toks[i]),float(toks[i+1]);i+=2;cur=[(x,y)];start=(x,y);cmd='L'
            elif cmd=='L':
                x,y=float(toks[i]),float(toks[i+1]);i+=2;cur.append((x,y))
            elif cmd=='C':
                p0=cur[-1];c=[float(v) for v in toks[i:i+6]];i+=6
                for k in range(1,9):
                    u=k/8;w=1-u
                    cur.append((w**3*p0[0]+3*w*w*u*c[0]+3*w*u*u*c[2]+u**3*c[4],w**3*p0[1]+3*w*w*u*c[1]+3*w*u*u*c[3]+u**3*c[5]))
            elif cmd=='Z':
                if cur and start: cur.append(start)
                polys.append(cur);cur=[];cmd=None
        if cur: polys.append(cur)
        for p in polys:
            out.append({'stroke':stroke,'fill':fill,'w':float(sw or 0),'pts':[T(x,y) for x,y in p]})
    return out
if __name__=='__main__':
    segs=parse(sys.argv[1]);json.dump(segs,open(sys.argv[2],'w'))
    print(len(segs))
