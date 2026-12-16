from pxr import Usd, UsdGeom, Gf
import trimesh
import numpy as np

def convert_usdc_with_xforms(usdc_path, output_glb_path):
    stage = Usd.Stage.Open(usdc_path)
    
    scene_meshes = []
    
    for prim in stage.Traverse():
        if prim.IsA(UsdGeom.Mesh):
            mesh_geom = UsdGeom.Mesh(prim)
            pts = mesh_geom.GetPointsAttr().Get()
            counts = mesh_geom.GetFaceVertexCountsAttr().Get()
            indices = mesh_geom.GetFaceVertexIndicesAttr().Get()
            
            if not pts or not counts or not indices:
                continue
                
            # 计算节点的 Xform 变换矩阵
            xformable = UsdGeom.Xformable(prim)
            world_transform = xformable.ComputeLocalToWorldTransform(Usd.TimeCode.Default())
            matrix_4x4 = np.array(world_transform, dtype=np.float64)
            
            # 将 local 点转换成 4D (x, y, z, 1) 进行矩阵乘法
            pts_array = np.array(pts, dtype=np.float64)
            pts_homo = np.hstack([pts_array, np.ones((len(pts_array), 1))])
            
            # 世界坐标变换
            world_pts = np.dot(pts_homo, matrix_4x4)[:, :3]
            
            # 构建面三角化
            triangles = []
            idx_offset = 0
            for c in counts:
                face_verts = indices[idx_offset : idx_offset + c]
                idx_offset += c
                if c == 3:
                    triangles.append(face_verts)
                elif c == 4:
                    triangles.append([face_verts[0], face_verts[1], face_verts[2]])
                    triangles.append([face_verts[0], face_verts[2], face_verts[3]])
                else:
                    for i in range(1, c - 1):
                        triangles.append([face_verts[0], face_verts[i], face_verts[i+1]])
            
            if len(triangles) > 0:
                sub_mesh = trimesh.Trimesh(vertices=world_pts, faces=triangles, process=False)
                scene_meshes.append(sub_mesh)
                print(f"Processed Prim: {prim.GetName():<30} Verts: {len(world_pts):<5} Center: {world_pts.mean(axis=0).round(2)}")

    combined_mesh = trimesh.util.concatenate(scene_meshes)
    
    # 导出 GLB
    combined_mesh.export(output_glb_path)
    print(f"\n✅ Perfect GLB Exported to: {output_glb_path}")
    print(f"   Total Vertices: {len(combined_mesh.vertices)}")
    print(f"   Total Faces:    {len(combined_mesh.faces)}")
    print(f"   Bounding Box Min: {combined_mesh.bounds[0].round(3)}")
    print(f"   Bounding Box Max: {combined_mesh.bounds[1].round(3)}")

if __name__ == "__main__":
    convert_usdc_with_xforms('/tmp/usdz_extracted/shooting_goal_2026_07_19_005.usdc', 'shooting_goal.glb')
