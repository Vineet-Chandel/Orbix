"""Save the unaltered V5 GLB as an editable Blender scene."""

from contextlib import contextmanager
from pathlib import Path

import bpy

ASSETS = Path(__file__).resolve().parents[1]
V5_MODEL = ASSETS.parents[1] / "Frontend/public/assets/bixie/bixie-v5.glb"
BASELINE = ASSETS / "source/bixie.v5.baseline.blend"
CANDIDATE = ASSETS / "source/bixie.v7.candidate.blend"


@contextmanager
def active(scene):
    window = bpy.context.window
    original = window.scene
    window.scene = scene
    try:
        with bpy.context.temp_override(scene=scene, view_layer=scene.view_layers[0]):
            yield
    finally:
        window.scene = original


def write_scene(path, *scenes):
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.data.libraries.write(str(path), set(scenes), fake_user=True, compress=True)


def import_baseline():
    scene = bpy.data.scenes.new("Bixie V5 baseline")
    with active(scene):
        bpy.ops.import_scene.gltf(filepath=str(V5_MODEL), merge_vertices=False)
        meshes = [obj for obj in scene.objects if obj.type == "MESH"]
        for obj in meshes:
            obj.data.calc_loop_triangles()
        triangles = sum(len(obj.data.loop_triangles) for obj in meshes)
        if len(meshes) != 34 or triangles != 101400:
            raise RuntimeError(f"Unexpected baseline inventory: {len(meshes)} meshes, {triangles} triangles")
        scene["source_asset"] = "Frontend/public/assets/bixie/bixie-v5.glb"
        write_scene(BASELINE, scene)
    return scene


if __name__ == "__main__":
    print(f"Saved {import_baseline().name} to {BASELINE}")
