"""Render neutral review poses or export an approved, individually authored Bixie."""

import argparse
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector


TURNAROUND = {
    "front": 0,
    "front-left": -45,
    "left": -90,
    "rear-left": -135,
    "rear": 180,
    "rear-right": 135,
    "right": 90,
    "front-right": 45,
}


def point_at(obj, target):
    obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()


def add_object(scene, data):
    obj = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(obj)
    return obj


def neutral_bounds(meshes):
    graph = bpy.context.evaluated_depsgraph_get()
    corners = []
    for mesh in meshes:
        evaluated = mesh.evaluated_get(graph)
        corners.extend(evaluated.matrix_world @ Vector(point) for point in evaluated.bound_box)
    low = Vector(tuple(min(point[axis] for point in corners) for axis in range(3)))
    high = Vector(tuple(max(point[axis] for point in corners) for axis in range(3)))
    return (high + low) / 2, high - low


def render_neutral(scene, meshes, destination):
    destination.mkdir(parents=True, exist_ok=True)
    center, extent = neutral_bounds(meshes)
    height = extent.z
    if height <= 0:
        raise ValueError("Source has no usable vertical extent.")

    for obj in scene.objects:
        if obj.type == "LIGHT":
            obj.hide_render = True

    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.render.use_compositing = False
    scene.render.use_sequencer = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.resolution_x = 1000
    scene.render.resolution_y = 1000
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("Bixie review world")
    world.use_nodes = True
    world.node_tree.nodes.get("Background").inputs["Color"].default_value = (0.80, 0.82, 0.88, 1)
    world.node_tree.nodes.get("Background").inputs["Strength"].default_value = 0.24
    scene.world = world

    camera = add_object(scene, bpy.data.cameras.new("Bixie review camera"))
    camera.data.type = "ORTHO"
    camera.data.clip_end = max(100, height * 10)
    scene.camera = camera
    lights = []
    for name, offset, power, diameter, color in (
        ("Key", (-0.75, -1.10, 1.13), 440, 0.95, (1.0, 0.89, 0.81)),
        ("Fill", (0.83, -0.85, 0.55), 170, 1.10, (0.91, 0.95, 1.0)),
        ("Rim", (0.55, 0.90, 0.92), 245, 0.90, (1.0, 0.98, 0.94)),
    ):
        light = add_object(scene, bpy.data.lights.new(f"Bixie {name}", "AREA"))
        light.data.energy = power * height ** 2
        light.data.size = diameter * height
        light.data.color = color
        lights.append((light, Vector(offset)))

    def render_frame(name, degrees, target, frame_size):
        angle = math.radians(degrees)
        right = Vector((math.cos(angle), math.sin(angle), 0))
        forward = Vector((-math.sin(angle), math.cos(angle), 0))
        camera.location = target - 3 * height * forward
        camera.data.ortho_scale = frame_size
        point_at(camera, target)

        for light, offset in lights:
            light.location = center + height * (offset.x * right + offset.y * forward + Vector((0, 0, offset.z)))
            point_at(light, center + Vector((0, 0, height * 0.18)))

        scene.render.filepath = str(destination / f"{name}.png")
        bpy.ops.render.render(write_still=True)

    full_size = max(height, math.hypot(extent.x, extent.y)) * 1.13
    for name, degrees in TURNAROUND.items():
        render_frame(f"neutral-full-{name}", degrees, center, full_size)

    focus = scene.objects.get("Bixie_BustFocus")
    if focus:
        target = focus.matrix_world.translation
        frame_size = float(focus.get("ortho_scale", full_size * 0.58))
        for name in ("front", "front-left", "front-right"):
            render_frame(f"neutral-bust-{name}", TURNAROUND[name], target, frame_size)


def export_model(scene, meshes, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes + [obj for obj in scene.objects if obj.type == "ARMATURE"]:
        obj.select_set(True)
        parent = obj.parent
        while parent and parent.type == "EMPTY":
            parent.select_set(True)
            parent = parent.parent

    result = bpy.ops.export_scene.gltf(
        filepath=str(destination),
        export_format="GLB",
        use_selection=True,
        export_cameras=False,
        export_lights=False,
        export_skins=True,
        export_morph=True,
        export_animations=True,
    )
    if result != {"FINISHED"}:
        raise RuntimeError(f"GLB export failed: {result}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("review", "export"))
    parser.add_argument("output", type=Path)
    parser.add_argument("--neutral-frame", type=int, default=1)
    parser.add_argument("--neutral-approved", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    if args.operation == "export" and not args.neutral_approved:
        parser.error("Compare the neutral renders with the official reference before exporting.")
    scene = bpy.context.scene
    scene.frame_set(args.neutral_frame)
    meshes = [obj for obj in bpy.context.view_layer.objects if obj.type == "MESH" and not obj.hide_render]
    if not meshes:
        parser.error("Open the editable Bixie source scene with renderable character meshes.")
    if args.operation == "review":
        render_neutral(scene, meshes, args.output.resolve())
    else:
        export_model(scene, meshes, args.output.resolve())


if __name__ == "__main__":
    main()
