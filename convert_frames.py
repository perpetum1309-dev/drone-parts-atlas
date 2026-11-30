from pathlib import Path
import json
import struct
import numpy as np
import convert_crazyflie as glb

SITE = Path(__file__).parent / "docs"
GRAPHITE = [.052,.062,.071,1]
SILVER = [.37,.43,.47,1]
BLUE = [.15,.36,.51,1]
AMBER = [.85,.23,.025,1]
GOLD = [.52,.41,.09,1]
SEGMENTS = 32

def part(model,name):
    raw=(SITE/model/(name+".stl")).read_bytes()
    count=struct.unpack_from("<I",raw,80)[0]
    return np.ndarray((count,3,3),dtype="<f4",buffer=raw,offset=96,strides=(50,12,4)).reshape(-1,3).copy()

def rotate(v,angle):
    t=np.deg2rad(angle)
    return v@np.array([[np.cos(t),np.sin(t),0],[-np.sin(t),np.cos(t),0],[0,0,1]])

def cylinder(radius,height,xy,z):
    ring=np.arange(SEGMENTS)*2*np.pi/SEGMENTS
    base=np.column_stack((radius*np.cos(ring),radius*np.sin(ring),0*ring))+[*xy,z]
    top=base+[0,0,height]
    vertices=[]
    for i in range(SEGMENTS):
        j=(i+1)%SEGMENTS
        vertices.extend([base[i],base[j],top[j],base[i],top[j],top[i],top[i],top[j],[*xy,z+height],base[j],base[i],[*xy,z]])
    return np.array(vertices)

def torus(radius, thickness):
    angles=np.linspace(0,2*np.pi,SEGMENTS*2,endpoint=False)
    tube=np.linspace(0,2*np.pi,8,endpoint=False)
    radial=radius+thickness*np.cos(tube)
    vertices=np.stack(np.broadcast_arrays(np.cos(angles[:,None])*radial,
                      np.sin(angles[:,None])*radial,thickness*np.sin(tube)),axis=-1)
    outer=np.roll(vertices,-1,axis=0)
    top=np.roll(vertices,-1,axis=1)
    corner=np.roll(outer,-1,axis=1)
    return np.stack([vertices,outer,corner,vertices,corner,top],axis=2).reshape(-1,3)

def export(folder,groups):
    glb.MODEL=SITE/folder
    manifest=[]
    for name,(pieces,color) in groups.items():
        vertices=np.concatenate(pieces)
        tris=vertices.reshape(-1,3,3)/1000@glb.AXES
        normals=np.cross(tris[:,1]-tris[:,0],tris[:,2]-tris[:,0])
        length=np.linalg.norm(normals,axis=1)
        valid=length>1e-14
        glb.save_mesh(name,tris[valid].reshape(-1,3),np.repeat(normals[valid]/length[valid,None],3,axis=0),color)
        manifest.append(dict(id=name.split("--")[0],file=name+".glb"))
    (glb.MODEL/"chunks.json").write_text(json.dumps(dict(chunks=manifest)))

c=lambda name:part("comet",name)
angles=(90,210,330)
arms=[rotate(c("rotor_arm")+[0,18,4],a) for a in angles]
plate=c("mounting_plate")
mounts=[]
rotors=[]
sweeps=[]
motors=[]
legs=[]
for a in angles:
    # Вылет опор показан по авторскому общему виду
    support=rotate(c("rotor_arm"),0)
    tilt=np.deg2rad(38)
    support=support@np.array([[1,0,0],[0,np.cos(tilt),-np.sin(tilt)],[0,np.sin(tilt),np.cos(tilt)]])
    legs.append(rotate(support+[0,27,-7],a+60))
    for z in (-12,22):
        motors.append(rotate(cylinder(9,14,(0,140),z-4 if z<0 else z+1),a))
        sweeps.append(rotate(torus(56,0.65)+[0,140,z+(-5 if z<0 else 15)],a))
        mounts.append(rotate(c("motor_mount")+[0,140,z],a))
        hub=cylinder(6,3,(0,0),0)
        blade=cylinder(1,1,(0,0),0)*[26,5,1]+[29,0,1]
        rotor=np.concatenate([hub]+[rotate(blade,b) for b in (0,120,240)])
        rotors.append(rotate(rotor+[0,140,z+(-5 if z<0 else 15)],a))
handle=c("handle")[:,[0,2,1]].copy()
handle[:,1]*=-1
export("comet",{"core":([plate,plate+[0,0,14]],GRAPHITE),"arms":(arms,GRAPHITE),
    "legs":(legs,GRAPHITE),"rotors--sweep":(sweeps,[.23,.28,.32,1]),"holders--motors":(motors,GRAPHITE),"holders":(mounts,SILVER),"handle":([handle+[0,0,8]],AMBER),"rotors":(rotors,[.13,.17,.2,1]),"battery":([c("battery_holder")],GOLD)})




