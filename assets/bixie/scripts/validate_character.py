"""Check the V7 neutral export inventory and round-trip it through Blender."""

import json
import math
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))

from export_character import EXPORT
from import_baseline import ASSETS, active
from validate_glb import inspect


def validate_candidate():
    report=inspect(EXPORT,details=True,neutral_candidate=True)
    if report["contract_errors"]:
        raise ValueError(report["contract_errors"])

    names={mesh["name"].split(".0")[0] for mesh in report["meshes"]}
    for required in ("continuous retopology","striped rib-knit waistband","wrapped varsity collar",
                     "ivory pocket welt","bent sleeve","striped cuff","trouser leg",
                     "cream knit","sole and foxing","sculpted upper and toe cap","rounded fleece"):
        if not any(required in name for name in names):
            raise ValueError(f"Missing V7 review geometry: {required}")
    scene=bpy.data.scenes.new("V7 candidate validation")
    with active(scene):
        bpy.ops.import_scene.gltf(filepath=str(EXPORT),merge_vertices=False)
        meshes=[obj for obj in scene.objects if obj.type=="MESH"]
        triangles=0
        bounds=[[float("inf")]*3,[float("-inf")]*3]
        for obj in meshes:
            obj.data.calc_loop_triangles()
            triangles+=len(obj.data.loop_triangles)
            for vertex in obj.data.vertices:
                point=obj.matrix_world@vertex.co
                for axis,value in enumerate(point):
                    if not math.isfinite(value):
                        raise ValueError(f"Nonfinite coordinate in {obj.name}")
                    bounds[0][axis]=min(bounds[0][axis],value)
                    bounds[1][axis]=max(bounds[1][axis],value)
        if triangles!=report["unique_mesh_triangles"] or not (.0<=bounds[0][2]<=.10 and bounds[1][2]>=4):
            raise ValueError(f"Unexpected round-trip triangle count or height range: {triangles}, {bounds}")
    bpy.data.scenes.remove(scene)
    report["blender_round_trip"]={"version":bpy.app.version_string,"meshes":len(meshes),
                                  "triangles":triangles,"z_up_bounds":bounds}
    path=ASSETS/"exports/candidate-validation.json"
    path.write_text(json.dumps(report,indent=2)+"\n")
    print(f"Verified {triangles} triangles and wrote {path}")
    return report


if __name__=="__main__":
    validate_candidate()
