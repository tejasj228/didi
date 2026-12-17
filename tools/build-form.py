"""Bake MakeHuman's CC0 base.obj + default_weights.mhw into a posed studio form.
Inputs in models/base.obj and models/skeleton.json. Requires numpy and scipy.
Retain only the external body. All helper meshes, rig and UVs are discarded.
"""
import json, struct
from pathlib import Path
import numpy as np
from scipy.sparse import coo_matrix
from scipy.spatial.transform import Rotation
vertices, faces, group = [], [], ""
for line in Path("models/base.obj").read_text().splitlines():
    if line.startswith("v "):
        vertices.append([float(x) for x in line.split()[1:4]])
    elif line.startswith("g "):
        group=line.split()[1]
    elif line.startswith("f ") and group=="body":
        f=[int(p.split("/")[0])-1 for p in line.split()[1:]]
        for k in range(2,len(f)):
            faces.append([f[0],f[k-1],f[k]])
faces=np.array(faces)
v=np.array(vertices)[:faces.max()+1]
x,y,z=v.T
weights=json.loads(Path("models/skeleton.json").read_text())["weights"]
def influence(prefix):
    w=np.zeros(len(v))
    for name, values in weights.items():
        if not name.startswith(prefix): continue
        for i,s in values:
            if i<len(w):w[i]+=s
    return w.clip(0,1)[:,None]
def mix(a,b,t):return a+(b-a)*t
def unit(a):return a/np.linalg.norm(a)
def frame(d,ref):
    u=unit(d)
    b=unit(np.cross(u,ref))
    return np.stack([u,b,np.cross(b,u)])
def orient(start,end,a,b,ref=(0,0,1),target=(0,0,1),width=.1):
    d=np.subtract(end,start)
    axis=np.subtract(b,a)
    old=frame(d,ref)
    return (mirrored-start)@old.T@[ [np.linalg.norm(axis)/np.linalg.norm(d),0,0],[0,width,0],[0,0,width]]@frame(axis,target)+a

sign=np.where(x<0,-1,1)
mirrored=v.copy()
mirrored[:,0]=abs(x)
# Preserve the face, neck and ankle landmarks but lengthen the legs and flatten the form under clothing.
pose=np.stack([abs(x)*.096,np.interp(y,[-8.18,-3.695,.486,1.867,4.329,5.246,5.89,6.4,8.492],[0,.482,.866,1.041,1.289,1.399,1.484,1.56,1.808]),(z-np.interp(y,[.3,2,4,5.3,5.89,6.4,7.1,8.492],[.08,.12,.105,.10,.06,.28,.56,.56]))*.097],axis=1)
# Upper arm, forearm and a relaxed hand, posed independently to follow the garment centre lines.
shoulder=[1.677,5.246,.146];elbow=[3.129,3.493,.132];wrist=[4.312,2.452,1.757]
a=[.182,1.39,-.008];b=[.267,1.085,-.023];c=[.292,.812,.041]
upper=orient(shoulder,elbow,a,b,width=.117)
lower=orient(elbow,wrist,b,c,(.1,.95,.66),width=.116)
hand=orient(wrist,[4.78,1.42,2.94],c,[.278,.645,.075],[-.32,.31,.79],[-.2,0,.99],.097)
# Transition progressively from forearm into the wrist.
handWt=influence(("wrist","finger","metacarpal"))
armWt=influence(("upperarm","lowerarm"))
arm=upper*influence(("upperarm",))+lower*influence(("lowerarm",))+hand*handWt
pose=pose*(1-(armWt+handWt).clip(0,1))+arm
# Shift feet to the neutral stance; constrain foot mesh inside the shoe last.
ankle=[2.196,-7.448,-.009]
knee=[1.581,-3.695,.32]
f=[.104,.073,-.007];k=[.098,.48,.006]
thigh=orient([1.104,.486,.123],knee,[.087,.87,-.006],k,width=.095)
shin=orient(knee,ankle,k,f,width=.097)
foot=(mirrored-ankle)*[.088,.091,.061]+f
foot[:,0]-=np.maximum(foot[:,2],0)*.072
legWt=influence(("upperleg","lowerleg","foot","toe"))
pose=pose*(1-legWt)+thigh*influence(("upperleg",))+shin*influence(("lowerleg",))+foot*influence(("foot","toe"))
pose[:,0]*=sign
# Laplacian relaxation smooths the skin at weighted joints.
i=faces.ravel()
j=faces[:,[1,2,0]].ravel()
adj=coo_matrix((np.ones(len(i)),(i,j)),shape=(len(v),len(v))).tocsr()
adj=adj+adj.T
adj=adj.multiply(1/np.maximum(1,np.asarray(adj.sum(axis=1))))
for step in range(12):
    amount=np.where(pose[:,1]>1.545,.32,np.where((pose[:,1]>.79)&(pose[:,1]<1.485),.43,.22))
    if step>3:amount*=((pose[:,1]>1.56)|((pose[:,1]>.77)&(pose[:,1]<1.456)&(np.abs(pose[:,0])>.15)))
    pose=mix(pose,adj@pose,amount[:,None])
# Round the studio head and simplify anatomical detail, with a one-piece porcelain finish.
high=pose[:,1]>1.56
pose[high,2]=pose[high,2]*.95+.002
pose[high,0]*=.984
# Constrain the leg cross sections and shoulder sockets under tailored clothing.
leg=legWt[:,0]>.54
arm=(armWt+handWt)[:,0]>.5
valid=(~arm)&(~leg)&(pose[:,1]<1.47)
pose[valid,0]*=.94
pose[valid,2]*=.84
# Surface groups permit invisible body triangles under garments to be culled.
parts=np.where(arm,1,np.where(leg,2,0))
fpart=np.median(parts[faces],axis=1).astype(np.uint8)
# Cap the neck with a smooth featureless display head. Omit the anatomical face
# and inner mouth entirely. Reindex to avoid storing hidden mesh data.
from scipy.interpolate import PchipInterpolator
# Preserve only the neck column under the shell. Smooth its transition to the chin.
neck=(pose[:,1]>1.326)&(~arm)
keep=(~neck[faces].any(1))
faces=faces[keep];fpart=fpart[keep]
# y, lateral radius, back, forehead / chin
profile=np.array([[1.535,.001,.070,.072],[1.541,.027,.024,.092],[1.563,.048,-.028,.099],
    [1.60,.063,-.064,.096],[1.642,.074,-.083,.098],[1.697,.078,-.098,.099],
    [1.742,.075,-.095,.092],[1.778,.06,-.078,.069],[1.8,.036,-.046,.039],
    [1.808,.018,-.026,.017],[1.811,.0001,-.005,-.004]])
neckline=np.array([[1.27,.136,-.091,.095],[1.33,.15,-.094,.106],[1.373,.132,-.087,.097],
 [1.405,.119,-.076,.088],[1.434,.088,-.07,.073],[1.465,.059,-.063,.059],
 [1.497,.049,-.057,.048],[1.545,.046,-.054,.045],[1.609,.048,-.051,.058],
 [1.636,.037,-.032,.037]])
extra=[];idx=[];N=64
for band in [profile,neckline]:
    curve=PchipInterpolator(band[:,0],band[:,1:],axis=0)
    base=len(pose)+len(extra)
    for i,h in enumerate(np.linspace(band[0,0],band[-1,0],65)):
        r,bk,fr=curve(h)
        for j in range(N):
            a=2*np.pi*j/N
            extra.append([r*np.sin(a),h,(fr+bk)/2+np.cos(a)*(fr-bk)/2])
            if i:
                p0=base+(i-1)*N+j
                p1=base+(i-1)*N+(j+1)%N
                idx.extend([[p0,p1,p0+N],[p1,p1+N,p0+N]])
pose=np.concatenate([pose,extra])
faces=np.concatenate([faces,idx])
fpart=np.r_[fpart,np.zeros(len(idx),dtype=np.uint8)]
used,inv=np.unique(faces.ravel(),return_inverse=True)
pose=pose[used];faces=inv.reshape(-1,3)
assert np.isfinite(pose).all() and len(pose)<65536
print('Vertices, triangles',len(pose),len(faces))
with open('public/assets/form-v1.bin','wb') as out:
    out.write(struct.pack('<II',len(pose),len(faces)))
    out.write((pose*16000).round().astype('<i2').tobytes())
    out.write(faces.astype('<u2').tobytes())
    out.write(fpart.tobytes())
