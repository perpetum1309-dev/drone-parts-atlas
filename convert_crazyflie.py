from pathlib import Path
import json
import struct
import xml.etree.ElementTree as ET

import numpy as np

MODEL = Path(__file__).parent / "docs" / "crazy"
SOURCE = MODEL / "cf2_assembly_with_props.dae"
AXES = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]])
FLOAT, TRIANGLES, ALIGN = 5126, 4, 4


def save_mesh(name, positions, normals, color):
    arrays = [positions.astype("<f4"), normals.astype("<f4")]
    data = b"".join(array.tobytes() for array in arrays)
    size = arrays[0].nbytes
    material = {"baseColorFactor": color, "metallicFactor": 0, "roughnessFactor": 0.7}
    geometry = {"attributes": {"POSITION": 0, "NORMAL": 1}, "material": 0, "mode": TRIANGLES}
    attrs = [{"bufferView": i, "componentType": FLOAT, "count": len(array), "type": "VEC3"}
             for i, array in enumerate(arrays)]
    attrs[0].update(min=arrays[0].min(axis=0).tolist(), max=arrays[0].max(axis=0).tolist())
    doc = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}],
           "nodes": [{"name": name, "mesh": 0}], "meshes": [{"primitives": [geometry]}],
           "materials": [{"pbrMetallicRoughness": material, "doubleSided": True}],
           "buffers": [{"byteLength": len(data)}], "accessors": attrs,
           "bufferViews": [{"buffer": 0, "byteOffset": i * size, "byteLength": size} for i in range(2)]}
    header = json.dumps(doc).encode()
    header += b" " * (-len(header) % ALIGN)
    total = 28 + len(header) + len(data)
    payload = struct.pack("<4sIIII", b"glTF", 2, total, len(header), 0x4E4F534A)
    payload += header + struct.pack("<I4s", len(data), b"BIN\0") + data
    out = MODEL / (name + ".glb")
    out.write_bytes(payload)
    assert out.stat().st_size == total


def convert():
    root = ET.parse(SOURCE).getroot()
    for element in root.iter():
        element.tag = element.tag.split("}")[-1]
    for node in root.findall(".//visual_scene/node"):
        instance = node.find("instance_geometry")
        if instance is None:
            continue
        mesh = root.find(".//geometry[@id='%s']/mesh" % instance.get("url")[1:])
        triangles, = mesh.findall("triangles")
        transform = np.fromstring(node.findtext("matrix"), sep=" ").reshape(4, 4)
        linear = transform[:3, :3]
        inputs = triangles.findall("input")
        stride = max(int(item.get("offset")) for item in inputs) + 1
        indices = np.fromstring(triangles.findtext("p"), sep=" ", dtype=int).reshape(-1, stride)
        vectors = {}
        for semantic in ("VERTEX", "NORMAL"):
            item = triangles.find("input[@semantic='%s']" % semantic)
            ref = item.get("source")[1:]
            if semantic == "VERTEX":
                ref = mesh.find("vertices[@id='%s']/input[@semantic='POSITION']" % ref).get("source")[1:]
            values = np.fromstring(mesh.findtext("source[@id='%s']/float_array" % ref), sep=" ").reshape(-1, 3)
            vectors[semantic] = values[indices[:, int(item.get("offset"))]]
        positions = (vectors["VERTEX"] @ linear.T + transform[:3, 3]) @ AXES
        normals = vectors["NORMAL"] @ np.linalg.inv(linear) @ AXES
        normals /= np.linalg.norm(normals, axis=1, keepdims=True)
        mat = instance.find(".//instance_material").get("target")[1:]
        effect = root.find(".//material[@id='%s']/instance_effect" % mat).get("url")[1:]
        color = list(map(float, root.findtext(".//effect[@id='%s']//diffuse/color" % effect).split()))
        assert np.allclose(np.linalg.norm(normals, axis=1), 1)
        assert len(positions) == int(triangles.get("count")) * 3
        save_mesh(node.get("id"), positions, normals, color)
        print(node.get("id"), triangles.get("count"))


if __name__ == "__main__":
    convert()

