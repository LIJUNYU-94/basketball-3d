from pxr import Usd, UsdGeom, UsdShade
import trimesh
import numpy as np

def convert_usd_with_baked_net(usdc_path, output_glb_path):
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
            
            binding = UsdShade.MaterialBindingAPI(prim)
            mat_path = binding.GetDirectBinding().GetMaterial().GetPath().pathString if binding.GetDirectBinding().GetMaterial() else ""
            
            if "Mat_Ring" in mat_path:
                ring_meshes.append(sub_mesh)
            else:
                frame_meshes.append(sub_mesh)

    combined_frame = trimesh.util.concatenate(frame_meshes)
    combined_frame.visual.face_colors = [222, 210, 172, 255] # #DED2AC
    
    combined_ring = trimesh.util.concatenate(ring_meshes)
    combined_ring.visual.face_colors = [170, 36, 16, 255]   # #AA2410
    
    # ── 在 Python 中以红圈底沿 100% 精确生成烘焙篮网 ──
    # 在 USD 原始空间中，红圈高度 Z 在 1.568 到 1.616 之间，中心为 (0, -0.04, 1.5926)
    # 下沿 Z = 1.568, 内径半径约为 0.093
    net_segments = 24
    r_top = 0.091
    r_bot = 0.055
    z_top = 1.568
    z_bot = 1.350
    center_x = 0.0
    center_y = -0.040

    net_verts = []
    net_faces = []

    # 顶圈点与底圈点
    for i in range(net_segments):
        angle = 2 * np.pi * i / net_segments
        # 顶圈
        net_verts.append([center_x + r_top * np.cos(angle), center_y + r_top * np.sin(angle), z_top])
        # 中圈
        net_verts.append([center_x + (r_top+r_bot)/2 * np.cos(angle + np.pi/net_segments), center_y + (r_top+r_bot)/2 * np.sin(angle + np.pi/net_segments), (z_top+z_bot)/2])
        # 底圈
        net_verts.append([center_x + r_bot * np.cos(angle), center_y + r_bot * np.sin(angle), z_bot])

    for i in range(net_segments):
        i_next = (i + 1) % net_segments
        v0 = i * 3
        v1 = i * 3 + 1
        v2 = i * 3 + 2
        
        vn0 = i_next * 3
        vn1 = i_next * 3 + 1
        vn2 = i_next * 3 + 2

        # 交叉编制纹理网格三角形
        net_faces.append([v0, v1, vn0])
        net_faces.append([vn0, v1, vn1])
        net_faces.append([v1, v2, vn1])
        net_faces.append([vn1, v2, vn2])

    net_mesh = trimesh.Trimesh(vertices=net_verts, faces=net_faces, process=False)
    net_mesh.visual.face_colors = [240, 240, 240, 255] # 纯洁白网

    scene = trimesh.Scene([combined_frame, combined_ring, net_mesh])
    scene.export(output_glb_path)
    print(f"✅ GLB with Integrated 3D Net Exported to: {output_glb_path}")

if __name__ == "__main__":
    convert_usd_with_baked_net('/tmp/usdz_extracted/shooting_goal_2026_07_19_005.usdc', 'shooting_goal.glb')
