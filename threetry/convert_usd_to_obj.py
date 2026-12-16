from pxr import Usd, UsdGeom
import os

def convert_usdc_to_obj(usdc_path, obj_path):
    stage = Usd.Stage.Open(usdc_path)
    
    vertices = []
    faces = []
    vertex_offset = 1
    
    with open(obj_path, 'w', encoding='utf-8') as f:
        f.write("# Converted USD Basketball Goal Mesh\n")
        
        for prim in stage.Traverse():
            if prim.IsA(UsdGeom.Mesh):
                mesh = UsdGeom.Mesh(prim)
                points = mesh.GetPointsAttr().Get()
                counts = mesh.GetFaceVertexCountsAttr().Get()
                indices = mesh.GetFaceVertexIndicesAttr().Get()
                
                if not points or not counts or not indices:
                    continue
                
                f.write(f"o {prim.GetName()}\n")
                
                # Write vertices
                for p in points:
                    f.write(f"v {p[0]} {p[1]} {p[2]}\n")
                
                # Write face indices
                idx_idx = 0
                for c in counts:
                    face_verts = indices[idx_idx : idx_idx + c]
                    idx_idx += c
                    
                    if c == 3:
                        f.write(f"f {face_verts[0] + vertex_offset} {face_verts[1] + vertex_offset} {face_verts[2] + vertex_offset}\n")
                    elif c == 4:
                        f.write(f"f {face_verts[0] + vertex_offset} {face_verts[1] + vertex_offset} {face_verts[2] + vertex_offset}\n")
                        f.write(f"f {face_verts[0] + vertex_offset} {face_verts[2] + vertex_offset} {face_verts[3] + vertex_offset}\n")
                    else:
                        # Fan triangulation for polygon > 4
                        for i in range(1, c - 1):
                            f.write(f"f {face_verts[0] + vertex_offset} {face_verts[i] + vertex_offset} {face_verts[i+1] + vertex_offset}\n")
                            
                vertex_offset += len(points)
                
    print(f"OBJ model generated successfully at: {obj_path}")

if __name__ == "__main__":
    convert_usdc_to_obj('/tmp/usdz_extracted/shooting_goal_2026_07_19_005.usdc', 'shooting_goal.obj')
