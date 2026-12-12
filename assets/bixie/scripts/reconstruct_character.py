"""Create the editable V7 neutral candidate in two separate Blender scenes."""

import sys
from pathlib import Path

import bpy
from mathutils import Euler, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))

from character_garment import lower_body, sleeves, torso
from character_head import face, fleece, headphones
from character_mesh import material
from import_baseline import CANDIDATE, write_scene


def palette():
    return {
        "skin": material("V7 | warm porcelain face", "FFF0E7", .60, subsurface=.075),
        "ear": material("V7 | warm lamb ears", "ECD0BF", .69, subsurface=.055),
        "wool": material("V7 | ivory fleece", "FFF5F0", .86, sheen=.18, subsurface=.041),
        "ink": material("V7 | charcoal facial details", "1D1417", .57, specular=.26),
        "lacquer": material("V7 | deep red headphone lacquer", "C40929", .23, coat=.22, specular=.32),
        "lacquer_edge": material("V7 | earcup recessed trim", "75071E", .40),
        "pad": material("V7 | black earcup cushions", "251E24", .79),
        "varsity": material("V7 | cherry varsity wool", "BB0A2C", .72, sheen=.055, specular=.24),
        "cotton": material("V7 | cream cotton", "FFF6ED", .73, sheen=.14),
        "shirt_edge": material("V7 | cotton neckline", "EDDFD4", .78, sheen=.14),
        "rib": material("V7 | red varsity rib", "AB0C30", .72, sheen=.12),
        "seam": material("V7 | pocket and snap recesses", "940A27", .70),
        "cream_trim": material("V7 | ivory striped trim", "FFF8EF", .75, sheen=.13),
        "snap": material("V7 | cream pearl snaps", "FFF3E7", .37, coat=.13),
        "glove": material("V7 | charcoal glove", "241D23", .57),
        "shorts": material("V7 | black twill shorts", "2B262D", .78, sheen=.12),
        "shorts_seam": material("V7 | dark twill stitch", "4A3E47", .79),
        "sock": material("V7 | thick cream socks", "FFF1E2", .81),
        "shoe_red": material("V7 | sneaker red leather", "BB0E31", .54, coat=.08),
        "shoe_seam": material("V7 | sneaker seam cord", "82112B", .62),
        "rubber": material("V7 | sneaker cream rubber", "FFF6ED", .70),
        "lace": material("V7 | cotton sneaker laces", "FFF5E9", .82),
    }


def collection(scene, name):
    result = bpy.data.collections.new(name)
    scene.collection.children.link(result)
    return result


def build_scene(materials, relaxed):
    scene = bpy.data.scenes.new("Bixie V7 - Relaxed" if relaxed else "Bixie V7 - Technical")
    scene["asset_stage"] = "neutral candidate"
    scene["stance"] = "relaxed" if relaxed else "technical"
    trunk = collection(scene, "01 | Varsity jacket and shoulders")
    torso(trunk,materials)
    sleeves(trunk,materials,relaxed)
    lower_body(collection(scene,"02 | Shorts, socks, sneakers and tail"),materials)
    head = collection(scene,"03 | Face and headphones")
    face(head,materials)
    fleece(head,materials)
    headphones(head,materials)
    if relaxed:
        # Gentle presentation tilt about the upper neck, applied consistently to the head.
        center = Vector((0,.035,2.255))
        tilt = Euler((-.010,.043,-.037)).to_matrix()
        for obj in head.objects:
            for point in obj.data.vertices:
                point.co = center + tilt @ (point.co - center)

    # Guides are separate Empty objects for later placement and pose-binding work.
    guides=collection(scene,"04 | Future rig landmarks")
    for name,position in {
        "Neck":(0,.04,2.255), "Chest":(0,.060,1.887), "Pelvis":(0,.070,1.16),
        "Shoulder.L":(-.54,.068,1.970), "Shoulder.R":(.54,.068,1.970),
        "Elbow.L":(-.843,.061,1.630), "Elbow.R":(.843,.001,1.630),
        "Wrist.L":(-.930,.069,1.416), "Wrist.R":(.930,-.033,1.416),
        "Eye.L":(-.279,-.557,2.923), "Eye.R":(.279,-.557,2.923),
    }.items():
        obj=bpy.data.objects.new(name,None)
        guides.objects.link(obj)
        obj.location=position
        obj.empty_display_size=.045
    return scene


def reconstruct():
    materials = palette()
    relaxed, technical = (build_scene(materials,pose) for pose in (True,False))
    write_scene(CANDIDATE, relaxed, technical)
    return relaxed


if __name__ == "__main__":
    reconstruct()
    print(f"Saved editable candidate to {CANDIDATE}")
