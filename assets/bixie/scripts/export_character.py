"""Export only the relaxed V7 neutral character as a development-review GLB."""

import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))

from import_baseline import ASSETS, active


EXPORT = ASSETS/"exports/bixie.v7.candidate.glb"


def export_candidate(scene):
    if scene.get("asset_stage") != "neutral candidate" or scene.get("stance") != "relaxed":
        raise ValueError("Expected the relaxed V7 neutral scene.")
    EXPORT.parent.mkdir(parents=True,exist_ok=True)
    with active(scene):
        bpy.ops.object.select_all(action="DESELECT")
        for obj in scene.objects:
            if obj.type=="MESH":
                obj.select_set(True)
        result=bpy.ops.export_scene.gltf(
            filepath=str(EXPORT),export_format="GLB",use_selection=True,
            export_apply=True,export_extras=True,export_animations=False,
            export_cameras=False,export_lights=False,export_morph=False,export_skins=False,
        )
    if result!={"FINISHED"}:
        raise RuntimeError(f"Neutral candidate export failed: {result}")
    return EXPORT


if __name__=="__main__":
    scene=next(scene for scene in bpy.data.scenes if scene.get("stance")=="relaxed")
    print(f"Exported {export_candidate(scene)}")
