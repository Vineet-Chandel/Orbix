"""Stage a CPU Cycles studio and capture consistent V7 standing and portrait views."""

import argparse
import json
import math
import sys
import time
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))

from blender_pipeline import TURNAROUND, neutral_bounds, point_at
from import_baseline import ASSETS, active


def render_devices():
    prefs=bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.refresh_devices()
        return [{"type":device.type,"name":device.name} for device in prefs.devices]
    except (RuntimeError, ValueError, TypeError):
        return []


def render_turnaround(scene, *, preview=False):
    output=ASSETS/"renders"
    output.mkdir(parents=True,exist_ok=True)
    devices=render_devices()
    scene.render.engine="CYCLES"
    scene.cycles.device="CPU"
    scene.cycles.samples=12 if preview else 32
    scene.cycles.use_denoising=True
    scene.cycles.max_bounces=6
    scene.cycles.diffuse_bounces=3
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGBA"
    scene.render.film_transparent=True
    scene.render.use_compositing=False
    scene.render.use_sequencer=False
    scene.view_settings.view_transform="Khronos PBR Neutral"
    scene.view_settings.look="None"
    scene.view_settings.exposure=-.28
    meshes=[obj for obj in scene.objects if obj.type=="MESH"]
    studio=bpy.data.collections.new("Temporary inspection lighting")
    scene.collection.children.link(studio)
    old_world=scene.world
    old_camera=scene.camera
    world=bpy.data.worlds.new("Neutral white studio world")
    world.use_nodes=True
    background=world.node_tree.nodes.get("Background")
    background.inputs["Color"].default_value=(.80,.85,.90,1)
    background.inputs["Strength"].default_value=.18
    scene.world=world

    def place(data):
        obj=bpy.data.objects.new(data.name,data)
        studio.objects.link(obj)
        return obj

    plane=bpy.data.meshes.new("Matte studio sweep")
    plane.from_pydata([(-100,-100,0),(100,-100,0),(100,100,0),(-100,100,0)],[],[(0,1,2,3)])
    floor=place(plane)
    floor.location.z=.003
    floor.is_shadow_catcher=True
    floor_mat=bpy.data.materials.new("Bone gray studio")
    floor_mat.use_nodes=True
    floor_mat.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value=(.63,.594,.565,1)
    floor.data.materials.append(floor_mat)
    camera=place(bpy.data.cameras.new("Orthographic study"))
    camera.data.type="ORTHO"
    scene.camera=camera
    lights=[]
    for name,offset,power,size,color in (
        ("Softbox key",(-3.4,-4.2,5.9),640,4.6,(1,.94,.89)),
        ("Large fill",(3,-4.6,3.6),255,5.8,(.90,.95,1)),
        ("Top rim",(2.0,3.8,5.8),520,4.8,(1,.97,.94)),
        ("Front catch",(-2.9,-4.4,3.1),58,1.4,(1,.96,.92)),
    ):
        light=place(bpy.data.lights.new(name,"AREA"))
        light.data.energy=power
        light.data.size=size
        light.data.color=color
        lights.append((light,Vector(offset)))
    renders=[]
    try:
        with active(scene):
            center,extent=neutral_bounds(meshes)
            def capture(name,degrees,portrait=False):
                angle=math.radians(degrees)
                right=Vector((math.cos(angle),math.sin(angle),0))
                forward=Vector((-math.sin(angle),math.cos(angle),0))
                center_point=Vector((0,0,3.03)) if portrait else Vector((0,0,extent.z/2+.025))
                elevation=.12 if portrait else .39
                camera.location=center_point-forward*11+Vector((0,0,elevation))
                camera.data.ortho_scale=3.17 if portrait else extent.z*1.15
                point_at(camera,center_point)
                for light,offset in lights:
                    light.location=right*offset.x+forward*offset.y+Vector((0,0,offset.z))
                    point_at(light,center+Vector((0,0,.44)))
                resolution=440 if preview else (1080 if portrait else 700)
                scene.render.resolution_x=scene.render.resolution_y=resolution
                scene.render.resolution_percentage=100
                scene.render.filepath=str(output/f"{name}.png")
                start=time.monotonic()
                bpy.ops.render.render(write_still=True,scene=scene.name)
                renders.append({"file":f"{name}.png","pixels":resolution,
                                "seconds":round(time.monotonic()-start,2)})
            if preview:
                capture("preview-front",0)
                capture("preview-portrait",-23,True)
            else:
                for name,degrees in TURNAROUND.items():
                    capture(f"neutral-{name}",degrees)
                capture("full-body-standing",-20)
                capture("neutral-three-quarter",-32,True)
                capture("neutral-portrait-front",0,True)
    finally:
        scene.camera=old_camera
        scene.world=old_world
        for obj in list(studio.objects):
            bpy.data.objects.remove(obj,do_unlink=True)
        bpy.data.collections.remove(studio)
    report=output/("preview-timings.json" if preview else "render-timings.json")
    report.write_text(json.dumps({"engine":"Cycles CPU","reported_devices":devices,"renders":renders},indent=2)+"\n")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--preview",action="store_true")
    options=parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
    scene=next(scene for scene in bpy.data.scenes if scene.get("stance")=="relaxed")
    render_turnaround(scene,preview=options.preview)
