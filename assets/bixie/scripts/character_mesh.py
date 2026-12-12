"""Blender mesh construction for Bixie's sculpted parts."""

from math import cos, pi, sin

import bmesh
import bpy
from mathutils import Vector

TAU = 2 * pi


def interpolate(profiles, subdivisions):
    """Sample Catmull–Rom through explicit silhouette stations."""
    last = len(profiles) - 1
    for index in range(last):
        a, b, c, d = (profiles[max(0, min(last, i))] for i in range(index - 1, index + 3))
        for step in range(subdivisions):
            t = step / subdivisions
            yield tuple(
                p1 + .5 * t * ((p2 - p0) + t * (
                    2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (p3 - p0 + 3 * (p1 - p2))
                )) for p0, p1, p2, p3 in zip(a, b, c, d)
            )
    yield profiles[-1]


def ease(a, b, x):
    t = min(1., max(0., (x - a) / (b - a)))
    return t * t * (3.0 - 2.0 * t)


def signed_power(value, exponent):
    return (-1 if value < 0 else 1) * abs(value) ** exponent


def mesh(collection, name, vertices, faces, materials, indices=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.materials.clear()
    for material in materials:
        data.materials.append(material)
    for i, polygon in enumerate(data.polygons):
        polygon.use_smooth = True
        if indices is not None:
            polygon.material_index = indices[i]
    # Preserve per-face material IDs while fixing winding across swept surfaces.
    editable = bmesh.new()
    editable.from_mesh(data)
    bmesh.ops.recalc_face_normals(editable, faces=list(editable.faces))
    editable.to_mesh(data)
    editable.free()
    data.update()
    obj = bpy.data.objects.new(name, data)
    collection.objects.link(obj)
    return obj


def grid(collection, name, rows, materials, *, wrap=True, caps=False, stripe=None):
    width = len(rows[0])
    faces = []
    indices = []
    for row in range(len(rows) - 1):
        for col in range(width if wrap else width - 1):
            a = row * width + col
            b = row * width + (col + 1) % width
            faces.append((a, b, b + width, a + width))
            indices.append(stripe(row, col) if stripe else 0)
    if caps:
        start = (len(rows) - 1) * width
        faces.extend([tuple(reversed(range(width))), tuple(range(start, start + width))])
        indices.extend([stripe(0, 0), stripe(len(rows) - 2, 0)] if stripe else [0, 0])
    return mesh(collection, name, [p for row in rows for p in row], faces, materials, indices)


def shell(obj, thickness, radius):
    solid = obj.modifiers.new("Garment thickness", "SOLIDIFY")
    solid.thickness = thickness
    solid.offset = -1
    solid.use_even_offset = True
    bevel = obj.modifiers.new("Bound fabric edge", "BEVEL")
    bevel.width, bevel.segments = radius, 3
    bevel.limit_method = "ANGLE"


def sweep(collection, name, profiles, materials, *, sides=24, samples=3,
          stripe=None, cap=True, exponent=1.0, orient=(0, 1, 0)):
    """Bent continuous quad rings along a centerline, with an elliptical section."""
    stations = list(interpolate(profiles, samples))
    centers = [Vector(row[:3]) for row in stations]
    reference = Vector(orient)
    rows = []
    for i, (center, station) in enumerate(zip(centers, stations)):
        direction = (centers[min(i + 1, len(centers) - 1)] - centers[max(0, i - 1)]).normalized()
        across = (reference - reference.dot(direction) * direction).normalized()
        bend = direction.cross(across)
        depth, width = station[3:5]
        twist = station[5] if len(station) > 5 else 0
        first = across * cos(twist) + bend * sin(twist)
        second = -across * sin(twist) + bend * cos(twist)
        rows.append([
            center + first * max(.002, depth) * signed_power(cos(TAU * j / sides), exponent)
            + second * max(.002, width) * signed_power(sin(TAU * j / sides), exponent)
            for j in range(sides)
        ])
    return grid(collection, name, rows, materials, caps=cap, stripe=stripe)


def piping(collection, name, points, radius, material, *, samples=3, sides=10,
           orient=(0, 1, 0)):
    # A round cross-section avoids rotating profile seams along trim paths.
    return sweep(collection, name, [(*p, radius, radius) for p in points],
                 [material], sides=sides, samples=samples, orient=orient)


def lathe(collection, name, center, axis, profile, materials, *, sides=48, shape=1.0):
    """Turn a specified stack of radial profiles with real lip and shell depth."""
    normal = Vector(axis).normalized()
    vertical = Vector((0, 0, 1))
    if abs(vertical.dot(normal)) > .95:
        vertical = Vector((0, 1, 0))
    horizontal = normal.cross(vertical).normalized()
    vertical = horizontal.cross(normal).normalized()
    origin = Vector(center)
    rows = [
        [origin + normal * level
         + horizontal * radius * signed_power(cos(TAU * i / sides), shape)
         + vertical * radius * signed_power(sin(TAU * i / sides), shape)
         for i in range(sides)]
        for level, radius, _ in profile
    ]
    return grid(collection, name, rows, materials, caps=True,
                stripe=lambda row, _: profile[row][2])


def material(name, hex_color, roughness, *, coat=0, sheen=0, subsurface=0, specular=.5):
    def linear(code):
        value = int(code, 16) / 255
        return value / 12.92 if value <= .04045 else ((value + .055) / 1.055) ** 2.4
    rgb = tuple(linear(hex_color[i:i + 2]) for i in (0, 2, 4))
    result = bpy.data.materials.new(name)
    result.diffuse_color = (*rgb, 1)
    result.use_nodes = True
    shader = result.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Coat Weight"].default_value = coat
    shader.inputs["Coat Roughness"].default_value = .23
    shader.inputs["Sheen Weight"].default_value = sheen
    shader.inputs["Subsurface Weight"].default_value = subsurface
    shader.inputs["Subsurface Radius"].default_value = (.09, .047, .027)
    shader.inputs["Specular IOR Level"].default_value = specular
    return result
