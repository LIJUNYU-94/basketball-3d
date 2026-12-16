import sys
import argparse
from pxr import Usd, UsdGeom, UsdShade
import trimesh
import numpy as np

def create_braided_basketball_net(r_top=0.125, r_bot=0.075, net_len=0.22, center=(0.0, -0.040), num_strands=14, tube_radius=0.0022):
    """
    精简网长 net_len (默认 0.22m), 使其不再像拖地长裙, 并精准下垂
    """
    z_top = 1.565
    z_bot = z_top - net_len
    net_parts = []
    
    for direction in [1, -1]:
        for i in range(num_strands):
            start_angle = 2 * np.pi * i / num_strands
            
            steps = 8
            for s in range(steps):
                t1 = s / steps
                t2 = (s + 1) / steps
                
                z1 = z_top - t1 * (z_top - z_bot)
                z2 = z_top - t2 * (z_top - z_bot)
                
                r1 = r_top * (1 - t1 * 0.38)
                r2 = r_top * (1 - t2 * 0.38)
                
                ang1 = start_angle + direction * t1 * (np.pi / 2.2)
                ang2 = start_angle + direction * t2 * (np.pi / 2.2)
                
                p1 = np.array([center[0] + r1 * np.cos(ang1), center[1] + r1 * np.sin(ang1), z1])
                p2 = np.array([center[0] + r2 * np.cos(ang2), center[1] + r2 * np.sin(ang2), z2])
                
                vec = p2 - p1
                length = np.linalg.norm(vec)
                if length < 1e-6: continue
                
                cyl = trimesh.creation.cylinder(radius=tube_radius, height=length, sections=6)
                
                z_axis = np.array([0, 0, 1.0])
                dir_norm = vec / length
                rot_axis = np.cross(z_axis, dir_norm)
                axis_len = np.linalg.norm(rot_axis)
                
                if axis_len > 1e-6:
                    rot_axis /= axis_len
                    angle = np.arccos(np.clip(np.dot(z_axis, dir_norm), -1.0, 1.0))
                    transform = trimesh.transformations.rotation_matrix(angle, rot_axis)
                else:
                    transform = np.identity(4)
                    
                transform[:3, 3] = (p1 + p2) / 2.0
                cyl.apply_transform(transform)
                net_parts.append(cyl)
                
    woven_net = trimesh.util.concatenate(net_parts)
    woven_net.visual.face_colors = [250, 250, 250, 255]
    return woven_net

def convert_blender_usd_real_net(usdc_path, output_glb_path, r_top=0.125, r_bot=0.075, net_len=0.22, tube=0.0022):
    stage = Usd.Stage.Open(usdc_path)
    frame_meshes = []
    ring_meshes = []
    
    for prim in stage.Traverse():
        if prim.IsA(UsdGeom.Mesh):
            mesh_geom = UsdGeom.Mesh(prim)
            pts = mesh_geom.GetPointsAttr().Get()
            counts = mesh_geom.GetFaceVertexCountsAttr().Get()
            indices = mesh_geom.GetFaceVertexIndicesAttr().Get()
            if not pts or not counts or not indices: continue
                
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
                if c == 3: triangles.append(face_verts)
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
    combined_frame.visual.face_colors = [222, 210, 172, 255]
    
    combined_ring = trimesh.util.concatenate(ring_meshes)
    combined_ring.visual.face_colors = [170, 36, 16, 255]
    
    braided_net = create_braided_basketball_net(r_top=r_top, r_bot=r_bot, net_len=net_len, tube_radius=tube)
    
    scene = trimesh.Scene([combined_frame, combined_ring, braided_net])
    scene.export(output_glb_path)
    print(f"✅ Generated Net GLB (r_top={r_top}, r_bot={r_bot}, net_len={net_len}, tube={tube}) -> {output_glb_path}")

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument('--r_top',   type=float, default=0.125, help='Top radius of net')
    parser.add_argument('--r_bot',   type=float, default=0.075, help='Bottom radius of net')
    parser.add_argument('--net_len', type=float, default=0.22,  help='Length of net (height)')
    parser.add_argument('--tube',    type=float, default=0.0022, help='Thickness of rope strand')
    args = parser.parse_args()

    convert_blender_usd_real_net(
        '/tmp/usdz_extracted/shooting_goal_2026_07_19_005.usdc',
        'shooting_goal.glb',
        r_top=args.r_top,
        r_bot=args.r_bot,
        net_len=args.net_len,
        tube=args.tube
    )
