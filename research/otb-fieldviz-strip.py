import json,sys,glob,os
from PIL import Image,ImageDraw
FV='/workspace/liveanim/fv'
def crop(label,step,t,band):
    r=[x for x in json.load(open(f'/workspace/liveanim/fv-{label}-390.json')) if x['label']==step][0]; st=r['stage']
    im=Image.open(f'{FV}/{label}-390-{step}-{t}ms.jpg')
    y0=st['y']+st['h']*band[0]; y1=st['y']+st['h']*band[1]
    c=im.crop((int(st['x']),int(y0),int(st['x']+st['w']),int(y1)))
    return c.resize((c.width*2,c.height*2),Image.LANCZOS)
def strip(step,out,times,band):
    rows=[]
    for label in ['before','after']:
        rows.append((label,[(t,crop(label,step,t,band)) for t in times]))
    cw,ch=rows[0][1][0][1].size; cols=len(times)
    S=Image.new('RGB',(cw*cols,(ch+30)*2),(12,12,12)); D=ImageDraw.Draw(S)
    for ri,(label,ims) in enumerate(rows):
        for i,(t,c) in enumerate(ims):
            x,y=i*cw,ri*(ch+30); S.paste(c,(x,y+30)); D.text((x+10,y+8),f'{label.upper()}  {step}  +{int(t)}ms',fill=(255,120,30) if label=='after' else (200,200,200))
    S.save(out,optimize=True); print(out,S.size)
band={'nba-make':(0.05,0.75)}
for step,times in [('nfl-run',['0000','0160','0300','0500','1050']),('nfl-pass',['0000','0300','0500','0750','1400']),('nfl-td',['0000','0500','1050','1400','2600']),('nba-make',['0000','0300','0750','1050','1900'])]:
    strip(step,f'/workspace/propedge/screenshots/otb-fieldviz-{step}-390.png',times,band.get(step,(0.12,0.62)))
