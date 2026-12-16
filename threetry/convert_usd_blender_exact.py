from pxr import Usd, UsdGeom, UsdShade
import trimesh
import numpy as np

def convert_blender_usd_exact(usdc_path, output_glb_path):
    stage = Usd.Stage.Open(usdc_path)
    
    frame_meshes = []
    ring_meshes = []
    
    for prim in stage.Traverse():
        if prim.IsA(UsdGeom.Mesh):
            mesh_geom = UsdGeom.Mesh(prim)
            pts = mesh_geom.GetPointsAttr().Get()
            counts = mesh_geom.GetFaceVertexCountsAttr().Get()
            indices = mesh_geom.GetFaceVertexIndicesAttr().Get()
            
            if not pts or not counts or not indices:
                continue
                
            # 获取节点 4x4 世界变换矩阵
            xformable = UsdGeom.Xformable(prim)
            world_transform = xformable.ComputeLocalToWorldTransform(Usd.TimeCode.Default())
            matrix_4x4 = np.array(world_transform, dtype=np.float64)
            
            pts_array = np.array(pts, dtype=np.float64)
            pts_homo = np.hstack([pts_array, np.ones((len(pts_array), 1))])
            world_pts = np.dot(pts_homo, matrix_4x4)[:, :3]
            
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
            
            sub_mesh = trimesh.Trimesh(vertices=world_pts, faces=triangles, process=False)
            
            # 判断材质直接绑定
            binding = UsdShade.MaterialBindingAPI(prim)
            mat_path = binding.GetDirectBinding().GetMaterial().GetPath().pathString if binding.GetDirectBinding().GetMaterial() else ""
            
            if "Mat_Ring" in mat_path:
                ring_meshes.append(sub_mesh)
            else:
                frame_meshes.append(sub_mesh)

    # 1. 组合 Frame 部分 Mesh (Blender 浅色框)
    combined_frame = trimesh.util.concatenate(frame_meshes)
    combined_frame.visual.face_colors = [222, 210, 172, 255] # #DED2AC
    
    # 2. 组合 Ring 部分 Mesh (Blender 沉稳红褐色篮圈)
    combined_ring = trimesh.util.concatenate(ring_meshes)
    combined_ring.visual.face_colors = [170, 36, 16, 255] # #AA2410
    
    # 合并成 Scene 并导出 GLB
    scene = trimesh.Scene([combined_frame, combined_ring])
    scene.export(output_glb_path)
    print(f"✅ Exact Blender Model Exported to: {output_glb_path}")
    print(f"   Frame Vertices: {len(combined_frame.vertices)}")
    print(f"   Ring Vertices:  {len(combined_ring.vertices)}")

if __name__ == "__main__":
    convert_blender_usd_exact('/tmp/usdz_extracted/shooting_goal_2026_07_19_005.usdc', 'shooting_goal.glb')
