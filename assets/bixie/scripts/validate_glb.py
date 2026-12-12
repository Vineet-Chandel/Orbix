"""Inspect a self-contained Bixie GLB and check the production handoff contract."""

import argparse
import gzip
import json
import struct
from pathlib import Path


REQUIRED_CLIPS = {"Idle", "Greeting"}
REQUIRED_MORPHS = {"eyeBlinkLeft", "eyeBlinkRight", "mouthSmile", "mouthOpen", "mouthFrown"}


def read_glb(data):
    if len(data) < 20 or struct.unpack_from("<4sII", data) != (b"glTF", 2, len(data)):
        raise ValueError("Expected a complete glTF 2.0 binary container")
    chunks = []
    offset = 12
    while offset < len(data):
        if offset + 8 > len(data):
            raise ValueError("Truncated chunk header")
        size, kind = struct.unpack_from("<I4s", data, offset)
        offset += 8
        if size % 4 or offset + size > len(data):
            raise ValueError("Invalid GLB chunk length")
        chunks.append((kind, data[offset:offset + size]))
        offset += size
    if not chunks or chunks[0][0] != b"JSON":
        raise ValueError("Missing first JSON chunk")
    document = json.loads(chunks[0][1])
    if document.get("asset", {}).get("version") != "2.0":
        raise ValueError("Invalid glTF asset version")
    return document, next((body for kind, body in chunks[1:] if kind == b"BIN\x00"), b"")


def position_bounds(positions):
    if not positions or any("min" not in position or "max" not in position for position in positions):
        return None
    return {
        "min": [min(position["min"][axis] for position in positions) for axis in range(3)],
        "max": [max(position["max"][axis] for position in positions) for axis in range(3)],
    }


def texture_dimensions(data):
    if data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) >= 24:
        return list(struct.unpack_from(">II", data, 16))
    if data.startswith(b"\xabKTX 20\xbb\r\n\x1a\n") and len(data) >= 28:
        return list(struct.unpack_from("<II", data, 20))
    if data.startswith(b"RIFF") and len(data) >= 30 and data[8:12] == b"WEBP":
        if data[12:16] == b"VP8X":
            return [1 + int.from_bytes(data[offset:offset + 3], "little") for offset in (24, 27)]
        if data[12:16] == b"VP8L" and data[20] == 0x2F:
            dimensions = int.from_bytes(data[21:25], "little")
            return [1 + (dimensions & 0x3FFF), 1 + ((dimensions >> 14) & 0x3FFF)]
        if data[12:16] == b"VP8 " and data[23:26] == b"\x9d\x01\x2a":
            return [value & 0x3FFF for value in struct.unpack_from("<HH", data, 26)]
    if data.startswith(b"\xff\xd8"):
        offset = 2
        while offset + 4 <= len(data) and data[offset] == 0xFF:
            marker = data[offset + 1]
            if marker == 0xFF:
                offset += 1
                continue
            if marker in (0xDA, 0xD9):
                break
            size = struct.unpack_from(">H", data, offset + 2)[0]
            if size < 2 or offset + 2 + size > len(data):
                break
            if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC) and size >= 7:
                height, width = struct.unpack_from(">HH", data, offset + 5)
                return [width, height]
            offset += size + 2
    return None


def inspect(path, *, details=False, neutral_candidate=False):
    data = path.read_bytes()
    document, payload = read_glb(data)
    accessors = document.get("accessors", [])
    views = document.get("bufferViews", [])
    meshes = document.get("meshes", [])
    nodes = document.get("nodes", [])
    skins = document.get("skins", [])
    animations = document.get("animations", [])
    materials = document.get("materials", [])
    material_names = [material.get("name", f"material_{index}") for index, material in enumerate(materials)]
    errors = []

    buffers = document.get("buffers", [])
    if len(buffers) != 1 or buffers[0].get("uri") or not 0 <= len(payload) - buffers[0]["byteLength"] <= 3:
        errors.append("Embed the model data in the GLB binary buffer.")
    for view in views:
        if view["buffer"] != 0 or view.get("byteOffset", 0) + view["byteLength"] > len(payload):
            errors.append("A buffer view references data outside the GLB binary buffer.")
            break

    triangles = 0
    mesh_inventory = []
    morphs = set()
    skinned_joints = set()
    skinned_meshes = 0
    rig_binding_issues = []
    images = []
    for image in document.get("images", []):
        if "bufferView" not in image or image.get("uri"):
            errors.append("Embed source textures by buffer view in the production GLB.")
            continue
        view = views[image["bufferView"]]
        start = view.get("byteOffset", 0)
        images.append({
            "name": image.get("name", f"image_{len(images)}"),
            "mime": image.get("mimeType"),
            "bytes": view["byteLength"],
            "dimensions_px": texture_dimensions(payload[start:start + view["byteLength"]]),
        })

    for mesh_index, mesh in enumerate(meshes):
        mesh_triangles = 0
        positions = []
        mesh_materials = set()
        mesh_morphs = set()
        names = mesh.get("extras", {}).get("targetNames", [])
        for primitive in mesh["primitives"]:
            mode = primitive.get("mode", 4)
            position = primitive["attributes"].get("POSITION")
            if position is None:
                continue
            positions.append(accessors[position])
            count = accessors[primitive.get("indices", position)]["count"]
            if mode == 4:
                mesh_triangles += count // 3
            elif mode in (5, 6):
                mesh_triangles += max(0, count - 2)
            if "material" in primitive:
                mesh_materials.add(material_names[primitive["material"]])
            targets = primitive.get("targets", [])
            mesh_morphs.update(name for name, target in zip(names, targets) if "POSITION" in target)
        morphs.update(mesh_morphs)
        triangles += mesh_triangles
        if details:
            mesh_inventory.append({
                "name": mesh.get("name", f"mesh_{mesh_index}"),
                "triangles": mesh_triangles,
                "materials": sorted(mesh_materials),
                "position_morph_targets": sorted(mesh_morphs),
                "local_bounds": position_bounds(positions),
            })

    for index, node in enumerate(nodes):
        if "skin" not in node:
            continue
        name = node.get("name", f"node_{index}")
        skin_index = node["skin"]
        mesh_index = node.get("mesh", -1)
        if not 0 <= skin_index < len(skins) or not 0 <= mesh_index < len(meshes):
            rig_binding_issues.append(f"{name}: invalid skin or mesh reference.")
            continue
        joints = skins[skin_index]["joints"]
        if not joints or len(joints) != len(set(joints)) or any(not 0 <= joint < len(nodes) for joint in joints):
            rig_binding_issues.append(f"{name}: missing, repeated, or invalid joint nodes.")
            continue
        primitives = meshes[node["mesh"]]["primitives"]
        if primitives and all({"JOINTS_0", "WEIGHTS_0"} <= primitive["attributes"].keys() for primitive in primitives):
            skinned_joints.update(joints)
            skinned_meshes += 1
        else:
            rig_binding_issues.append(f"{name}: skin requires JOINTS_0 and WEIGHTS_0 on every primitive.")

    clips = {
        animation.get("name", f"animation_{index}"): len(animation["channels"])
        for index, animation in enumerate(animations)
    }
    skeletal_clips = {
        animation.get("name")
        for animation in animations
        if any(channel["target"].get("node") in skinned_joints
               and channel["target"]["path"] in {"translation", "rotation", "scale"}
               for channel in animation["channels"])
    }
    if not triangles:
        errors.append("Export drawable triangle geometry.")
    if not materials:
        errors.append("Export the authored glTF materials.")
    if not neutral_candidate:
        if not skinned_meshes:
            errors.append("Export a character mesh bound to skeletal joints with skin weights.")
        if missing := REQUIRED_MORPHS - morphs:
            errors.append(f"Missing position morph targets: {', '.join(sorted(missing))}.")
        if missing := REQUIRED_CLIPS - skeletal_clips:
            errors.append(f"Missing skeletal clips: {', '.join(sorted(missing))}.")
    errors.extend(rig_binding_issues)

    report = {
        "glb_bytes": len(data),
        "gzip_bytes_estimate": len(gzip.compress(data, compresslevel=9, mtime=0)),
        "mesh_count": len(meshes),
        "unique_mesh_triangles": triangles,
        "material_count": len(materials),
        "images": images,
        "skinned_mesh_count": skinned_meshes,
        "joint_count": len(skinned_joints),
        "morph_targets": sorted(morphs),
        "clip_channel_counts": clips,
        "rig_binding_issues": rig_binding_issues,
        "contract_errors": errors,
    }
    if details:
        report.update(
            meshes=mesh_inventory,
            materials=[{"name": name, "pbr": material.get("pbrMetallicRoughness", {})}
                       for name, material in zip(material_names, materials)],
            joint_names=[nodes[joint].get("name", f"node_{joint}") for joint in sorted(skinned_joints)],
            scene_nodes=[{key: value for key, value in node.items()
                          if key in {"name", "mesh", "skin", "children", "matrix", "translation", "rotation", "scale"}}
                         for node in nodes],
            scene_roots=document.get("scenes", []),
        )
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    parser.add_argument("--details", action="store_true", help="Include geometry, material, and scene inventories.")
    parser.add_argument("--neutral-candidate", action="store_true", help="Allow intentionally unrigged neutral review meshes.")
    args = parser.parse_args()
    try:
        result = inspect(args.model, details=args.details, neutral_candidate=args.neutral_candidate)
    except (OSError, ValueError, KeyError, IndexError, TypeError, struct.error) as error:
        parser.exit(1, f"{args.model}: {error}\n")
    print(json.dumps(result, indent=2))
    return int(bool(result["contract_errors"]))


if __name__ == "__main__":
    raise SystemExit(main())
