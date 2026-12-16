import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadPlayersData, Players, getPlayerInstance } from './players.js';
import { renderPlayerCardsGrid, openPlayerSelect, setupPlayerSelectEvents } from './player-select.js';

// ----------------------------------------------------
// 1. THREE.JS SCENE SETUP
// ----------------------------------------------------
const container = document.getElementById('webgl-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f172a);
scene.fog = new THREE.FogExp2(0x0f172a, 0.015);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);

// 3D 世界绝对几何参考点
const HOOP_POS = new THREE.Vector3(0, 3.05, -6.0);
const HOOP_CENTER = new THREE.Vector3(0, 2.95, -5.88);
const THREE_POINT_DIST = 6.75;

const cameraViews = [
  { pos: new THREE.Vector3(7.0, 4.0, 7), target: new THREE.Vector3(0, 1.8, -3.5) },
  { pos: new THREE.Vector3(0, 2.2, 3.5), target: new THREE.Vector3(0, 2.2, -6.0) },
  { pos: new THREE.Vector3(-4.5, 3.0, -4.0), target: new THREE.Vector3(0, 2.8, -6.0) }
];

// ── Free Throw Mode Constants & State ──
let freeThrowMode = false;
const FREE_THROW_PLAYER_POS = new THREE.Vector3(0, 0, -1.0);
const FREE_THROW_CAM_POS = new THREE.Vector3(0, 2.3, 1.8);
const FREE_THROW_CAM_TARGET = new THREE.Vector3(0, 1.6, -5.88);

const freeThrowState = {
  active: false,
  totalShots: 5,
  currentShot: 1,
  madeShots: 0,
  shotInProgress: false,
  shotResolved: false,
  timeoutTimer: null,
  isFinished: false
};

let onlineMatchState = {
  active: false,
  localSlot: null,
  opponentSlot: null,
  ballOwner: 'player1',
  ballAuthority: 'player1',
  remotePlayerGroup: null,
  remotePlayerModelObj: null,
  remoteTargetPos: new THREE.Vector3(2.0, 0, -1.5),
  remoteTargetRotY: 0,
  remoteBallTargetPos: new THREE.Vector3(2.0, 0.4, -1.5),
  isRemoteShotFlying: false,
  syncTimer: null
};

let currentCamIdx = 0;
camera.position.copy(cameraViews[0].pos);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputEncoding = THREE.sRGBEncoding;
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.maxPolarAngle = Math.PI / 2 + 0.02;
controls.target.copy(cameraViews[0].target);

// ----------------------------------------------------
// 2. LIGHTING (调整光照强度，防止地板过曝)
// ----------------------------------------------------
const ambientLight = new THREE.AmbientLight(0xffffff, 0.45);
scene.add(ambientLight);

const mainSpot = new THREE.SpotLight(0xfff7ed, 1.25);
mainSpot.position.set(4, 11, 1);
mainSpot.angle = Math.PI / 3;
mainSpot.penumbra = 0.55;
mainSpot.castShadow = true;
scene.add(mainSpot);

const hoopSpot = new THREE.SpotLight(0x38bdf8, 1.2);
hoopSpot.position.set(0, 8, -6.0);
hoopSpot.target.position.set(0, 3, -6.0);
scene.add(hoopSpot);

// ----------------------------------------------------
// 3. COURT FLOOR (以 3D 世界 HOOP_CENTER 为绝对原点一比一算法)
// ----------------------------------------------------
function createVibrantCourtTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 2048;
  const ctx = canvas.getContext('2d');

  // 地板整体材质木纹基础
  ctx.fillStyle = '#b87333';
  ctx.fillRect(0, 0, 2048, 2048);

  ctx.fillStyle = 'rgba(0, 0, 0, 0.06)';
  for (let i = 0; i < 2048; i += 32) {
    if ((i / 32) % 2 === 0) {
      ctx.fillRect(0, i, 2048, 32);
    }
  }

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 2048; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0); ctx.lineTo(i, 2048);
    ctx.stroke();
  }

  // ── 3D 世界到 Canvas 像素的物理对齐公式 ──
  // 3D 地板大小 20.48m x 20.48m，原点 (0, -3.0) 映射到 Canvas 像素 (1024, 1024)
  // 像素比例 S = 100 px/m
  // 换算: X_px = 1024 + X_world * 100
  //       Y_px = 1024 + (Z_world + 3.0) * 100
  const S = 100;
  const cx = 1024;
  const cy = 1024;

  // 篮框 3D 世界中心 Z_world = -5.88m
  const hoopX = cx + 0 * S;                       // 1024
  const hoopY = cy + (-5.88 + 3.0) * S;           // 736 (精确位于 Blender 篮圈正下方)

  // 底线 Baseline 3D 世界 Z_world = -6.30m
  const baseLineY = cy + (-6.30 + 3.0) * S;       // 694

  // 1. FIBA 官方禁区/三秒区 (The Paint Area)
  // 幅宽 4.9m, 深度 5.8m (底线延伸至罚球线 Z = -0.50m)
  const keyW = 4.9 * S;
  const keyH = 5.0 * S;
  const keyX = hoopX - keyW / 2;
  const keyY = baseLineY;

  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(keyX, keyY, keyW, keyH);

  ctx.lineWidth = 14;
  ctx.strokeStyle = '#ffffff';

  // 绘制三秒区矩形外圈白线
  ctx.strokeRect(keyX, keyY, keyW, keyH);

  // 2. 罚球圈 (Free Throw Circle) 半径 1.8m，圆心在罚球线中心 (Z = -0.50m)
  const freeThrowCenterY = baseLineY + keyH; // 1274
  ctx.beginPath();
  ctx.arc(hoopX, freeThrowCenterY, 1.6 * S, 0, Math.PI * 2);
  ctx.stroke();

  // 3. 合理冲撞区半圆 (No-Charge Semi-Circle) 半径 1.25m，圆心在篮框正下方 (hoopX, hoopY)
  ctx.beginPath();
  ctx.arc(hoopX, hoopY, 1.5 * S, 0, Math.PI);
  ctx.stroke();

  // 4. FIBA 官方标准 6.75m 三分线 (最外端边缘精确为 6.75m，两侧为垂直底线的纯直线)
  const lineW = 14;
  const outerRadius = 6.75 * S;
  const threeR = outerRadius - lineW / 2; // 中线半径：减去半线宽，使绘制后最外端正好为 6.75m

  // 两侧垂直底线直道的最外端距离为 6.60m
  const outerStraightX = 6.60 * S;
  const straightXDist = outerStraightX - lineW / 2; // 直道中线位置

  // 求绝对垂直于底线的直道 X = hoopX ± straightXDist 与圆弧的精确交点角度
  const startAngle = Math.acos(straightXDist / threeR);
  const endAngle = Math.PI - startAngle;

  const xRight = hoopX + straightXDist;
  const yRight = hoopY + threeR * Math.sin(startAngle);

  const xLeft = hoopX - straightXDist;
  const yLeft = hoopY + threeR * Math.sin(endAngle);

  // 1) 右侧底线起笔，垂直向上绘制纯直线至弧线交点 yRight
  // 2) 顺着 6.75m 弧线绘制顶弧至左侧交点
  // 3) 垂直向下绘制纯直线落到底线
  ctx.beginPath();
  ctx.moveTo(xRight, baseLineY);
  ctx.lineTo(xRight, yRight);
  ctx.arc(hoopX, hoopY, threeR, startAngle, endAngle);
  ctx.lineTo(xLeft, baseLineY);
  ctx.stroke();

  // 5. 场地外框白线
  const courtW = 15.0 * S;
  const courtH = 14.0 * S;
  ctx.strokeRect(hoopX - courtW / 2, baseLineY, courtW, courtH);

  return new THREE.CanvasTexture(canvas);
}

const courtTex = createVibrantCourtTexture();
courtTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

const floorGeo = new THREE.PlaneGeometry(20.48, 20.48);
const floorMat = new THREE.MeshStandardMaterial({
  map: courtTex,
  roughness: 0.25,
  metalness: 0.1
});
const floor = new THREE.Mesh(floorGeo, floorMat);
floor.rotation.x = -Math.PI / 2;
floor.position.set(0, 0, -3.0);
floor.receiveShadow = true;
scene.add(floor);

// ----------------------------------------------------
// 4. LOAD BAKED GLB MODEL (篮架保持绝对不动)
// ----------------------------------------------------
let rimMesh = null;
let netMesh = null;

const hoopGroup = new THREE.Group();
hoopGroup.position.copy(HOOP_POS);
scene.add(hoopGroup);

const gltfLoader = new GLTFLoader();
gltfLoader.load('./shooting_goal.glb', (gltf) => {
  const blenderModel = gltf.scene;

  blenderModel.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;

      const lowerName = (child.name || '').toLowerCase();
      console.log('🏀 [GLTF Node] Mesh:', child.name);

      if (lowerName.includes('rim') || lowerName.includes('ring') || lowerName.includes('hoop')) {
        rimMesh = child;
        console.log('✅ Bound rimMesh:', child.name);
      }
      if (lowerName.includes('net') || lowerName.includes('mesh_net') || lowerName.includes('swish')) {
        netMesh = child;
        console.log('✅ Bound netMesh:', child.name);
      }
    }
  });

  blenderModel.rotation.x = -Math.PI / 2;
  blenderModel.scale.set(1.9, 1.9, 1.9);
  blenderModel.position.set(0, -3.05, 0.05);

  hoopGroup.add(blenderModel);
});

// ----------------------------------------------------
// 5. BASKETBALL MODEL (0.15m 标准)
// ----------------------------------------------------
function createBasketballTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#e65c00';
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#1a1a1a';
  ctx.lineWidth = 6;

  ctx.beginPath(); ctx.moveTo(0, 128); ctx.lineTo(512, 128); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(256, 0); ctx.lineTo(256, 256); ctx.stroke();
  ctx.beginPath(); ctx.arc(128, 128, 90, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(384, 128, 90, 0, Math.PI * 2); ctx.stroke();

  return new THREE.CanvasTexture(canvas);
}

const ballRadius = 0.15;
const ballGeo = new THREE.SphereGeometry(ballRadius, 32, 32);
const ballMat = new THREE.MeshStandardMaterial({
  map: createBasketballTexture(),
  roughness: 0.5,
  metalness: 0.1
});
const ball = new THREE.Mesh(ballGeo, ballMat);
ball.castShadow = true;
scene.add(ball);

// ── 1. 新增自由球物理状态 ──
const ballPhysics = {
  active: false,
  velocity: new THREE.Vector3(0, 0, 0),
  angularVelocity: new THREE.Vector3(0, 0, 0)
};

const lastBallPos = new THREE.Vector3();
let hasCapturedLastPos = false;

// ── 9. 新增持球状态 ──
let hasBall = true;

// ----------------------------------------------------
// 6. ATHLETIC HUMAN PLAYER MODEL (1.80m 逼真运动员比例与专业装备)
// ----------------------------------------------------

// ── Canvas 3D 动态球衣号码纹理生成器 (将 number 印于 3D 球衣胸前与背面) ──
function createJerseyTexture(number, jerseyColorHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  const hexStr = (typeof jerseyColorHex === 'number')
    ? '#' + jerseyColorHex.toString(16).padStart(6, '0')
    : (jerseyColorHex || '#1d4ed8');

  ctx.fillStyle = hexStr;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 14;
  ctx.strokeRect(20, 20, 472, 472);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 200px "Impact", "Arial Black", sans-serif';

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
  ctx.lineWidth = 16;
  ctx.strokeText(String(number ?? ''), 256, 256);
  ctx.fillText(String(number ?? ''), 256, 256);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}


// ── 同构 3D 球员控制器工厂 (用于 Local 与 Remote 独立生成 100% 精美 Low Poly 3D 模型与完整关节点) ──
function createPlayerController(playerKey) {
  const pData = getPlayerInstance(playerKey);
  const pGroup = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc89664, roughness: 0.65 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 });
  const pJerseyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.35,
    map: createJerseyTexture(pData.info.number, pData.info.jerseyColor)
  });
  const pTrimMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.3 });
  const shortsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });
  const sockMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });
  const shoeUpperMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25 });
  const shoeSoleMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.2 });

  // 1. 左腿
  const leftHip = new THREE.Group(); leftHip.position.set(-0.15, 0.85, 0);
  const leftThigh = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.046, 0.42, 16), shortsMat);
  leftThigh.position.set(0, -0.21, 0); leftThigh.castShadow = true; leftHip.add(leftThigh);
  const leftKnee = new THREE.Group(); leftKnee.position.set(0, -0.42, 0);
  const leftKneePad = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.046, 0.10, 16), padMat); leftKneePad.position.set(0, 0.03, 0.01);
  const leftCalf = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.035, 0.38, 16), skinMat); leftCalf.position.set(0, -0.19, 0); leftCalf.castShadow = true;
  const leftSock = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.036, 0.14, 16), sockMat); leftSock.position.set(0, -0.31, 0);
  const leftShoeGroup = new THREE.Group(); leftShoeGroup.position.set(0, -0.38, 0.04);
  const leftShoeSole = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.024, 0.27), shoeSoleMat); leftShoeSole.position.set(0, -0.038, 0);
  const leftShoeToebox = new THREE.Mesh(new THREE.BoxGeometry(0.108, 0.065, 0.16), shoeUpperMat); leftShoeToebox.position.set(0, -0.005, 0.05); leftShoeToebox.castShadow = true;
  const leftShoeHeel = new THREE.Mesh(new THREE.BoxGeometry(0.106, 0.092, 0.11), shoeUpperMat); leftShoeHeel.position.set(0, 0.008, -0.075); leftShoeHeel.castShadow = true;
  leftShoeGroup.add(leftShoeSole, leftShoeToebox, leftShoeHeel);
  leftKnee.add(leftKneePad, leftCalf, leftSock, leftShoeGroup); leftHip.add(leftKnee); pGroup.add(leftHip);

  // 2. 右腿
  const rightHip = new THREE.Group(); rightHip.position.set(0.15, 0.85, 0);
  const rightThigh = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.046, 0.42, 16), shortsMat);
  rightThigh.position.set(0, -0.21, 0); rightThigh.castShadow = true; rightHip.add(rightThigh);
  const rightKnee = new THREE.Group(); rightKnee.position.set(0, -0.42, 0);
  const rightKneePad = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.046, 0.10, 16), padMat); rightKneePad.position.set(0, 0.03, 0.01);
  const rightCalf = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.035, 0.38, 16), skinMat); rightCalf.position.set(0, -0.19, 0); rightCalf.castShadow = true;
  const rightSock = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.036, 0.14, 16), sockMat); rightSock.position.set(0, -0.31, 0);
  const rightShoeGroup = new THREE.Group(); rightShoeGroup.position.set(0, -0.38, 0.04);
  const rightShoeSole = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.024, 0.27), shoeSoleMat); rightShoeSole.position.set(0, -0.038, 0);
  const rightShoeToebox = new THREE.Mesh(new THREE.BoxGeometry(0.108, 0.065, 0.16), shoeUpperMat); rightShoeToebox.position.set(0, -0.005, 0.05); rightShoeToebox.castShadow = true;
  const rightShoeHeel = new THREE.Mesh(new THREE.BoxGeometry(0.106, 0.092, 0.11), shoeUpperMat); rightShoeHeel.position.set(0, 0.008, -0.075); rightShoeHeel.castShadow = true;
  rightShoeGroup.add(rightShoeSole, rightShoeToebox, rightShoeHeel);
  rightKnee.add(rightKneePad, rightCalf, rightSock, rightShoeGroup); rightHip.add(rightKnee); pGroup.add(rightHip);

  // 3. 躯干与头部
  const upperBody = new THREE.Group(); upperBody.position.set(0, 0.85, 0);
  const torsoGroup = new THREE.Group(); torsoGroup.position.set(0, 0.33, 0);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.62, 16), pJerseyMat); torso.castShadow = true; torsoGroup.add(torso);
  const trimLeft = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.22), pTrimMat); trimLeft.position.set(-0.15, 0.20, 0);
  const trimRight = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.22), pTrimMat); trimRight.position.set(0.15, 0.20, 0);
  torsoGroup.add(trimLeft, trimRight); upperBody.add(torsoGroup);

  const headGroup = new THREE.Group(); headGroup.position.set(0, 0.77, 0);
  const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 1), skinMat); head.castShadow = true;
  const hairVolume = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.055, 0.175), hairMat); hairVolume.position.set(0, 0.075, -0.01);
  const headband = new THREE.Mesh(new THREE.CylinderGeometry(0.114, 0.114, 0.032, 12), pTrimMat); headband.position.set(0, 0.04, 0);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.035, 0.06), sleeveMat); visor.position.set(0, 0.01, 0.085);
  headGroup.add(head, hairVolume, headband, visor); upperBody.add(headGroup);

  // 4. 右臂
  const rightShoulder = new THREE.Group(); rightShoulder.position.set(0.16, 0.59, 0);
  const rightUpperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.35, 16), sleeveMat); rightUpperArm.position.set(0, -0.16, 0.04); rightUpperArm.castShadow = true; rightShoulder.add(rightUpperArm);
  const rightElbow = new THREE.Group(); rightElbow.position.set(0, -0.32, 0.08);
  const rightForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.030, 0.30, 16), sleeveMat); rightForearm.position.set(0, -0.13, 0.06); rightForearm.castShadow = true; rightElbow.add(rightForearm);
  const rightWrist = new THREE.Group(); rightWrist.position.set(0, -0.26, 0.10);
  const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.05, 0.18), skinMat); rightHand.position.set(0, -0.02, 0.07); rightHand.castShadow = true;
  const ballSocket = new THREE.Group(); ballSocket.position.set(0, 0.09, 0.14); rightHand.add(ballSocket);
  rightWrist.add(rightHand); rightElbow.add(rightWrist); rightShoulder.add(rightElbow); upperBody.add(rightShoulder);

  // 5. 左臂
  const leftShoulder = new THREE.Group(); leftShoulder.position.set(-0.16, 0.59, 0);
  const leftUpperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.35, 16), skinMat); leftUpperArm.position.set(0, -0.16, 0.04); leftUpperArm.castShadow = true; leftShoulder.add(leftUpperArm);
  const leftElbow = new THREE.Group(); leftElbow.position.set(0, -0.32, 0.08);
  const leftForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.030, 0.30, 16), skinMat); leftForearm.position.set(0, -0.13, 0.06); leftForearm.castShadow = true; leftElbow.add(leftForearm);
  const leftWrist = new THREE.Group(); leftWrist.position.set(0, -0.26, 0.10);
  const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.05, 0.18), skinMat); leftHand.position.set(0, -0.02, 0.07); leftHand.castShadow = true;
  leftWrist.add(leftHand); leftElbow.add(leftWrist); leftShoulder.add(leftElbow); upperBody.add(leftShoulder);

  pGroup.add(upperBody);

  const scaleFactor = (pData.body.height || 180) / 180;
  pGroup.scale.set(scaleFactor, scaleFactor, scaleFactor);

  return {
    group: pGroup,
    upperBody, torsoGroup, headGroup,
    leftHip, rightHip, leftKnee, rightKnee,
    leftShoulder, rightShoulder, leftElbow, rightElbow, leftWrist, rightWrist,
    ballSocket,
    jerseyMat: pJerseyMat,
    data: pData,
    animState: {
      dribbleTime: 0,
      runStepTime: 0,
      activeDribbleHand: 'right',
      isMoving: false,
      isSprinting: false,
      isShooting: false,
      isCharging: false,
      isDribbleSkillActive: false,
      hasBall: true
    }
  };
}

// 实例化 Local Player Controller
let localPlayerController = createPlayerController('curry');
let playerGroup = localPlayerController.group;
let upperBody = localPlayerController.upperBody;
let leftHip = localPlayerController.leftHip;
let rightHip = localPlayerController.rightHip;
let leftKnee = localPlayerController.leftKnee;
let rightKnee = localPlayerController.rightKnee;
let leftShoulder = localPlayerController.leftShoulder;
let rightShoulder = localPlayerController.rightShoulder;
let leftElbow = localPlayerController.leftElbow;
let rightElbow = localPlayerController.rightElbow;
let leftWrist = localPlayerController.leftWrist;
let rightWrist = localPlayerController.rightWrist;
let ballSocket = localPlayerController.ballSocket;

playerGroup.position.set(0, 0, -2.0);
scene.add(playerGroup);

// ----------------------------------------------------
// 6.5 PLAYER INFLUENCE FACTOR SYSTEM & PLAYERS DATABASE
// ----------------------------------------------------
await loadPlayersData();

let currentPlayerKey = 'curry';
let currentPlayer = getPlayerInstance(currentPlayerKey);
let madeStreak = 0;
let isHeat = false;

// ----------------------------------------------------
// 7. DRIBBLE, MOVEMENT & RELEASE TIMING STATE
// ----------------------------------------------------
let isShooting = false;
let isCharging = false;
let isReleased = false;
let hasDBeenReleased = true;
let chargeStartTime = 0;
let currentReleaseAngle = 0.0;
let dribbleTime = 0;
let runStepTime = 0; // 通用跑动迈腿步态计时器 (防太空步)

// ── Air Drift 空中微调系统 (仅在 Sprint/KeyA 起跳状态下有效) ──
let isAirDriftAllowed = false;
let isDribbleSkillActive = false; // 是否正在进行 W 键变向运球过人
let isDefensiveAction = false;    // 是否正在进行无球防守动作 (Steal / Block)
let dribbleComboIdx = 0;          // 变向过人招式索引
let activeDribbleHand = 'right';  // 当前持球手 ('right' | 'left')

function updateAirDrift(delta) {
  if (!isShooting || !isAirDriftAllowed) return;

  let driftX = 0, driftZ = 0;
  let isDrifting = false;
  const airSpeed = 0.026;

  if (keysPressed['ArrowUp']) { driftZ -= airSpeed; isDrifting = true; }
  if (keysPressed['ArrowDown']) { driftZ += airSpeed; isDrifting = true; }
  if (keysPressed['ArrowLeft']) { driftX -= airSpeed; isDrifting = true; }
  if (keysPressed['ArrowRight']) { driftX += airSpeed; isDrifting = true; }

  if (isDrifting) {
    playerGroup.position.x += driftX;
    playerGroup.position.z += driftZ;

    // 空中漂移后仰姿态！(Air Fadeaway / Lean Back)
    upperBody.rotation.x = THREE.MathUtils.lerp(upperBody.rotation.x, -0.32, 0.18);

    // 球员地图边界限制
    playerGroup.position.x = Math.max(-8.5, Math.min(8.5, playerGroup.position.x));
    playerGroup.position.z = Math.max(-5.5, Math.min(4.5, playerGroup.position.z));
  }
}

// ── W 键高级运球过人系统 (Crossover / Between-The-Legs / Behind-The-Back) ──
function triggerWKeyDribbleMove() {
  if (!hasBall || isShooting || isDribbleSkillActive) return;

  // 按 W 键触发固定换手！
  activeDribbleHand = (activeDribbleHand === 'right') ? 'left' : 'right';

  isDribbleSkillActive = true;
  const moveType = dribbleComboIdx % 3;
  dribbleComboIdx++;

  // 结合当前按住的方向键，计算爆发突破冲量
  let forwardX = 0, forwardZ = -0.32; // 默认向篮框快速刺步突破
  if (keysPressed['ArrowLeft']) forwardX = -0.35;
  if (keysPressed['ArrowRight']) forwardX = 0.35;
  if (keysPressed['ArrowUp']) forwardZ = -0.35;
  if (keysPressed['ArrowDown']) forwardZ = 0.35;

  const targetPosX = Math.max(-8.5, Math.min(8.5, playerGroup.position.x + forwardX));
  const targetPosZ = Math.max(-5.5, Math.min(4.5, playerGroup.position.z + forwardZ));

  // 播放爆发探身与位移
  gsap.to(playerGroup.position, {
    x: targetPosX,
    z: targetPosZ,
    duration: 0.42,
    ease: "power2.out"
  });

  // 面向移动爆发的方向旋转！
  const targetAngle = Math.atan2(forwardX, forwardZ);
  gsap.to(playerGroup.rotation, { y: targetAngle, duration: 0.2 });

  const comboTl = gsap.timeline({
    onComplete: () => {
      isDribbleSkillActive = false;
      // 复位腿部姿态
      gsap.to(leftHip.rotation, { x: 0, z: 0, duration: 0.15 });
      gsap.to(rightHip.rotation, { x: 0, z: 0, duration: 0.15 });
      gsap.to(leftKnee.rotation, { x: 0, duration: 0.15 });
      gsap.to(rightKnee.rotation, { x: 0, duration: 0.15 });
    }
  });

  if (moveType === 0) {
    // ── 招式 1：Crossover (体前交叉变向运球) ──
    showToast('クロスオーバー (Crossover)！ ⚡', true);

    // 肢体联动：双腿大张岔开 + 沉重心屈膝 (接地绝对不卡地底)！
    comboTl.to(leftHip.rotation, { z: -0.38, duration: 0.18, yoyo: true, repeat: 1 }, 0);
    comboTl.to(rightHip.rotation, { z: 0.38, duration: 0.18, yoyo: true, repeat: 1 }, 0);
    comboTl.to(leftKnee.rotation, { x: 0.55, duration: 0.18, yoyo: true, repeat: 1 }, 0);
    comboTl.to(rightKnee.rotation, { x: 0.55, duration: 0.18, yoyo: true, repeat: 1 }, 0);

    comboTl.to(ball.position, {
      x: playerGroup.position.x - 0.28,
      y: 0.22,
      z: playerGroup.position.z + 0.15,
      duration: 0.20,
      ease: "power1.inOut"
    }, 0);
    comboTl.to(rightShoulder.rotation, { x: 0.75, z: -0.3, duration: 0.20 }, 0);
    comboTl.to(leftShoulder.rotation, { x: 0.65, z: 0.25, duration: 0.20 }, 0);

    comboTl.to(ball.position, {
      x: playerGroup.position.x + 0.22,
      y: 0.15,
      z: playerGroup.position.z + 0.12,
      duration: 0.22,
      ease: "power1.inOut"
    }, 0.20);
    comboTl.to(rightShoulder.rotation, { x: 0.42, z: 0, duration: 0.22 }, 0.20);
    comboTl.to(leftShoulder.rotation, { x: 0.25, z: -0.15, duration: 0.22 }, 0.20);

  } else if (moveType === 1) {
    // ── 招式 2：Between-The-Legs (胯下运球过人) ──
    showToast('レッグスルー (Between The Legs)！ 🔥', true);

    // 肢体联动：一前一后迈大步深蹲叉腿 (纯靠关节下蹲)！
    comboTl.to(leftHip.rotation, { x: 0.55, duration: 0.21, yoyo: true, repeat: 1 }, 0);
    comboTl.to(rightHip.rotation, { x: -0.55, duration: 0.21, yoyo: true, repeat: 1 }, 0);
    comboTl.to(leftKnee.rotation, { x: 0.65, duration: 0.21, yoyo: true, repeat: 1 }, 0);
    comboTl.to(rightKnee.rotation, { x: 0.45, duration: 0.21, yoyo: true, repeat: 1 }, 0);

    comboTl.to(ball.position, {
      x: playerGroup.position.x,
      y: 0.10,
      z: playerGroup.position.z,
      duration: 0.21,
      ease: "power1.out"
    }, 0);
    comboTl.to(rightShoulder.rotation, { x: 0.85, duration: 0.21 }, 0);
    comboTl.to(leftShoulder.rotation, { x: 0.75, duration: 0.21 }, 0);

    comboTl.to(ball.position, {
      x: playerGroup.position.x + 0.22,
      y: 0.15,
      z: playerGroup.position.z + 0.12,
      duration: 0.21,
      ease: "power1.in"
    }, 0.21);
    comboTl.to(rightShoulder.rotation, { x: 0.42, duration: 0.21 }, 0.21);
    comboTl.to(leftShoulder.rotation, { x: 0.25, duration: 0.21 }, 0.21);

  } else {
    // ── 招式 3：Behind-The-Back (背后运球过人) ──
    showToast('ビハインド・ザ・バック (Behind The Back)！ ✨', true);

    // 肢体联动：腰部与膝盖弹起扭转！
    comboTl.to(leftKnee.rotation, { x: 0.45, duration: 0.21, yoyo: true, repeat: 1 }, 0);
    comboTl.to(rightKnee.rotation, { x: 0.45, duration: 0.21, yoyo: true, repeat: 1 }, 0);

    comboTl.to(ball.position, {
      x: playerGroup.position.x - 0.22,
      y: 0.35,
      z: playerGroup.position.z + 0.18,
      duration: 0.21,
      ease: "power1.inOut"
    }, 0);
    comboTl.to(rightShoulder.rotation, { x: -0.35, z: -0.45, duration: 0.21 }, 0);

    comboTl.to(ball.position, {
      x: playerGroup.position.x + 0.22,
      y: 0.15,
      z: playerGroup.position.z - 0.28,
      duration: 0.21,
      ease: "power1.inOut"
    }, 0.21);
    comboTl.to(rightShoulder.rotation, { x: 0.42, z: 0, duration: 0.21 }, 0.21);
  }
}

function calculateReleaseAngle(t) {
  if (t <= 0) return 20.0;
  if (t >= 0.75) return 60.0;

  if (t <= 0.40) {
    const u = t / 0.40;
    return 20.0 + 25.0 * (u * u); // 0.40秒刚好对应 45.0° 最佳出手角度！
  } else {
    const u = (t - 0.40) / 0.35;
    return 45.0 + 15.0 * (1.0 - (1.0 - u) * (1.0 - u)); // 0.75秒刚好达到 60.0° 上限！
  }
}

const keysPressed = {};
window.addEventListener('keydown', (e) => {
  if (freeThrowMode) {
    if (e.code === 'KeyD') {
      if (!isShooting && !freeThrowState.shotInProgress && !freeThrowState.isFinished && hasBall && hasDBeenReleased) {
        startShotCharge();
      }
    }
    return;
  }
  keysPressed[e.code] = true;
  if (e.code === 'KeyD') {
    if (!isShooting && !isDefensiveAction && hasDBeenReleased) {
      startShotCharge();
    }
  }
  if (e.code === 'KeyS' && !isShooting && !isDefensiveAction) {
    if (hasBall) {
      playDriveSkillAnimation(localPlayerController, false); // S 键持球: 100% 强制上篮/挑篮！
      sendPlayerAction('LAYUP');
    } else {
      playStealAnimation(localPlayerController);           // S 键无球: 抢断掏球 (Steal)
      sendPlayerAction('STEAL');
    }
  }
  if (e.code === 'KeyE' && !isShooting && !isDefensiveAction) {
    if (hasBall) {
      playDriveSkillAnimation(localPlayerController, true);  // E 键持球: 优先扣篮 (过远退化上篮)
      sendPlayerAction('DUNK');
    } else {
      playBlockAnimation(localPlayerController);            // E 键无球: 盖帽封盖 (Block)
      sendPlayerAction('BLOCK');
    }
  }
  if (e.code === 'KeyW' && !isShooting && !isDefensiveAction) {
    playCrossoverAnimation(localPlayerController);
    sendPlayerAction('DRIBBLE_CROSSOVER');
  }
  if (e.code === 'KeyP') {
    const headerPanel = document.getElementById('header-panel');
    if (headerPanel) {
      headerPanel.classList.toggle('hidden');
    }
  }
});

// 1VS1 Mode 广播动作发包
function sendPlayerAction(action) {
  if (netState.mode === '1VS1' && netState.ws && netState.ws.readyState === WebSocket.OPEN) {
    netState.ws.send(JSON.stringify({
      type: 'PLAYER_ACTION',
      action: action
    }));
  }
}

window.addEventListener('keyup', (e) => {
  if (freeThrowMode) {
    if (e.code === 'KeyD') {
      hasDBeenReleased = true;
      if (isShooting && isCharging && !isReleased) {
        executeReleaseShot();
      }
    }
    return;
  }
  keysPressed[e.code] = false;
  if (e.code === 'KeyD') {
    hasDBeenReleased = true;
    if (isShooting && isCharging && !isReleased) {
      executeReleaseShot();
    }
  }
});

let currentDistance = 4.0;
let isThreePointer = false;

const elPillDist = document.getElementById('pill-dist');
const elPillDProb = document.getElementById('pill-d-prob');
const elPillAngle = document.getElementById('pill-angle');
const elPillSSkill = document.getElementById('pill-s-skill');
const elPillESkill = document.getElementById('pill-e-skill');

function updatePlayerDistanceInfo() {
  const dx = playerGroup.position.x - HOOP_CENTER.x;
  const dz = playerGroup.position.z - HOOP_CENTER.z;
  currentDistance = Math.hypot(dx, dz);
  isThreePointer = currentDistance >= THREE_POINT_DIST;

  const d = currentDistance;

  let dProb = 95.0;

  if (d <= 2) {
    // 近距离：95% -> 94%
    dProb = 95 - (d - 1) * 1.0;

  } else if (d <= 5) {
    // 中距离：94% -> 86%
    dProb = 94 - (d - 2) * 2.67;

  } else {
    // 远距离：86% -> 80% @ 7m
    dProb = 86 - (d - 5) * 3.0;
  }

  let shotFactor = 1.0;
  if (d <= 2.0) {
    shotFactor = currentPlayer.shooting.closeShot;
  } else if (d <= 5.0) {
    shotFactor = currentPlayer.shooting.midShot;
  } else {
    shotFactor = currentPlayer.shooting.threeShot;
  }

  dProb = Math.max(5.0, Math.min(95.0, dProb * shotFactor));
  const typeText = isThreePointer ? '3PT' : '2PT';
  elPillDist.className = 'pill ' + (isThreePointer ? 'three-pt' : 'highlight');
  elPillDist.innerHTML = `距離: <span>${currentDistance.toFixed(1)}m (${typeText})</span>`;
  elPillDProb.innerHTML = `D基礎確率: <span>${dProb.toFixed(1)}%</span>`;

  // ── 实时 Mentality Confidence / Streak / Speed Mult / Final Chance Debug UI ──
  const elPillConfidence = document.getElementById('pill-confidence');
  const elPillStreak = document.getElementById('pill-streak');
  const elPillSpeed = document.getElementById('pill-speed');
  const elPillFinalProb = document.getElementById('pill-final-prob');

  const confVal = currentPlayer.mentality.confidence ?? 1.0;
  const speedMult = (currentPlayer.body.speed * (isHeat ? 1.10 : 1.00)).toFixed(2);

  const BASE_TIMING_PENALTY = 0.04;
  const timingPenalty = currentPlayer.shooting.timingPenalty ?? 1.0;
  const angleDiff = Math.abs(currentReleaseAngle - 45.0);
  const angleMultiplier = Math.max(0.0, 1.0 - angleDiff * BASE_TIMING_PENALTY * timingPenalty);
  const finalProb = Math.min(99.0, dProb * angleMultiplier * confVal);

  if (elPillConfidence) {
    elPillConfidence.className = 'pill ' + (isHeat ? 'heat' : 'highlight');
    const heatTag = isHeat ? '🔥 HEAT ACTIVE!' : 'NORMAL';
    elPillConfidence.innerHTML = `Confidence: <span>${confVal.toFixed(2)} (${heatTag})</span>`;
  }
  if (elPillStreak) {
    elPillStreak.innerHTML = `Streak: <span>${madeStreak}${madeStreak > 0 ? '🔥' : ''}</span>`;
  }
  if (elPillSpeed) {
    elPillSpeed.innerHTML = `Speed: <span>${speedMult}x</span>`;
  }
  if (elPillFinalProb) {
    elPillFinalProb.innerHTML = `最終命中率: <span>${finalProb.toFixed(1)}%</span>`;
  }

  const isMoving = keysPressed['ArrowUp'] || keysPressed['ArrowDown'] || keysPressed['ArrowLeft'] || keysPressed['ArrowRight'] || false;
  const isSprinting = isMoving && (keysPressed['KeyA'] || false);

  // 扣篮极限起扣距离逻辑: 
  // 助跑/移动状态下（isMoving）保持满额远距离飞扣（Jordan/Giannis 助跑爆扣范围约 3.6m~3.7m）；
  // 若原地站立（!isMoving），起扣距离减半 (50%)，限定为篮下近距离站扣 (1.5m~1.8m)，防止站住突然起飞！
  const dunkFactor = (currentPlayer.body.vertical * 0.50 + currentPlayer.finishing.dunkRate * 0.50);
  let dunkMaxDist = 2.22 * dunkFactor;

  if (!isMoving) {
    dunkMaxDist *= 0.50; // 原地站立无助跑：起扣距离减半！
  } else if (isSprinting) {
    dunkMaxDist *= 1.08; // 动态冲刺助跑：+8% 惯性加成！
  }

  if (isHeat) {
    dunkMaxDist *= 1.10;
  }

  let layupMaxDist = Math.max(3.8, 3.2 * currentPlayer.body.vertical);
  if (isHeat) {
    layupMaxDist *= 1.10;
  }

  let sProb = 95.0;
  if (currentDistance > layupMaxDist) {
    const d = currentDistance;
    sProb = (d < 4.0) ? (50.0 + (4.0 - d) * 10.0) : (50.0 - (d - 4.0) * d);
    sProb = Math.max(5.0, Math.min(95.0, sProb));
  }
  // S 技能最终命中率受 Confidence 统一影响
  sProb = Math.min(99.0, Math.max(5.0, sProb * confVal));

  if (!hasBall) {
    elPillSSkill.className = 'pill highlight';
    elPillSSkill.innerHTML = `S守備: <span>スティール (Steal)</span>`;
    if (elPillESkill) {
      elPillESkill.className = 'pill highlight';
      elPillESkill.innerHTML = `E守備: <span>ブロック (Block)</span>`;
    }
  } else {
    // (1) S 键：100% 强制上篮 / 挑篮
    let sSkillName = '';
    if (currentDistance <= layupMaxDist) {
      sSkillName = isSprinting ? 'スプリントレイアップ (Sprint Layup)' : 'レイアップ (Layup)';
      elPillSSkill.className = 'pill skill-layup';
    } else {
      sSkillName = 'フローター (Teardrop)';
      elPillSSkill.className = 'pill highlight';
    }
    elPillSSkill.innerHTML = `S攻撃: <span>${sSkillName} (${sProb.toFixed(1)}%)</span>`;

    // (2) E 键：优先扣篮 (<=dunkMaxDist)，距离过远退化为上篮 (命中率打 9 折惩罚)
    if (currentDistance <= dunkMaxDist) {
      const eSkillName = isSprinting ? 'スプリントダンク (Sprint Dunk)' : 'ダンク (Dunk)';
      const rawDunkProb = 90.0 * currentPlayer.finishing.dunkRate * currentPlayer.body.strength;
      const eDunkProb = Math.min(99.0, Math.max(5.0, rawDunkProb * confVal));

      if (elPillESkill) {
        elPillESkill.className = 'pill skill-dunk';
        elPillESkill.innerHTML = `E攻撃: <span>${eSkillName} (${eDunkProb.toFixed(1)}%)</span>`;
      }
    } else {
      const rawFallback = ((currentDistance <= layupMaxDist) ? 95.0 : sProb) * 0.90 * currentPlayer.finishing.layupRate;
      const fallbackProb = Math.min(99.0, Math.max(5.0, rawFallback * confVal));
      const eSkillName = (currentDistance <= layupMaxDist) ? '距離減衰レイアップ (Fallback Layup)' : '距離減衰フローター (Fallback Teardrop)';
      if (elPillESkill) {
        elPillESkill.className = 'pill highlight';
        elPillESkill.innerHTML = `E攻撃: <span>${eSkillName} (${fallbackProb.toFixed(1)}%)</span>`;
      }
    }
  }

  return { dProb, sProb, currentDistance, isSprinting, dunkMaxDist, layupMaxDist };
}

// ----------------------------------------------------
// 8. SCOREBOARD MANAGEMENT
// ----------------------------------------------------
let makes2P = 0, attempts2P = 0;
let makes3P = 0, attempts3P = 0;

const elPts = document.getElementById('score-pts');
const el2P = document.getElementById('score-2p');
const el3P = document.getElementById('score-3p');
const elRate = document.getElementById('score-rate');

function recordShotResult(isGoal, is3PT, shotProb = 0.50) {
  if (freeThrowMode) return;
  if (is3PT) {
    attempts3P++;
    if (isGoal) makes3P++;
  } else {
    attempts2P++;
    if (isGoal) makes2P++;
  }

  // ── 进球与打铁 Mentality 信心度更新 (根据出手理论命中率动态加权) ──
  const m = currentPlayer.mentality;
  const upRate = m.confidenceUpRate ?? 0.05;
  const downRate = m.confidenceDownRate ?? 0.15;
  const cap = m.confidenceCap ?? 1.35;
  const floor = m.confidenceFloor ?? 0.70;

  // 理论命中率影响系数: 50% (0.50) 时为 1.0；概率越低，winFactor 越大、loseFactor 越小；概率越高，winFactor 越小、loseFactor 越大
  const safeProb = THREE.MathUtils.clamp(shotProb, 0.05, 0.95);
  const winFactor = Math.max(0.2, 1.0 + (0.50 - safeProb) * 1.2);
  const loseFactor = Math.max(0.2, 1.0 + (safeProb - 0.50) * 1.2);

  if (isGoal) {
    madeStreak++;
    if (m.confidence < 1.0) {
      // 1. COLD 状态 (< 1.0) 命中: 快速恢复
      const inc = upRate * 2.0 * winFactor;
      m.confidence = Math.min(1.0 + inc, cap);
    } else {
      // 2. HOT 状态 (>= 1.0) 连续命中: 加速升温
      const increase = upRate * 2.0 * (1.0 + (madeStreak - 1) * 0.25) * winFactor;
      m.confidence = Math.min(m.confidence + increase, cap);
    }
  } else {
    madeStreak = 0;
    if (m.confidence >= 1.0) {
      // 3. HOT 状态 (>= 1.0) 打铁: 明显重摔
      const dec = downRate * loseFactor;
      m.confidence = Math.max(m.confidence - dec, floor);
    } else {
      // 4. COLD 状态 (< 1.0) 打铁: 下降相对缓慢
      const slowDown = downRate * 0.25 * loseFactor;
      m.confidence = Math.max(m.confidence - slowDown, floor);
    }
  }

  // Heat 状态判定: confidence >= confidenceCap
  isHeat = (m.confidence >= cap);

  if (isHeat && isGoal) {
    showToast('🔥 HEAT ACTIVE!', true);
  }

  const totalPts = makes2P * 2 + makes3P * 3;
  const totalAttempts = attempts2P + attempts3P;
  const totalMakes = makes2P + makes3P;
  const fgRate = totalAttempts > 0 ? ((totalMakes / totalAttempts) * 100).toFixed(1) : '0.0';

  elPts.innerText = totalPts;
  el2P.innerText = `${makes2P} / ${attempts2P}`;
  el3P.innerText = `${makes3P} / ${attempts3P}`;
  elRate.innerText = fgRate + '%';

  // 刷新 HUD Pills
  updatePlayerDistanceInfo();
}

// ----------------------------------------------------
// 9. ANIMATIONS & RELEASE TIMING ENGINE
// ----------------------------------------------------
const shootBtn = document.getElementById('shoot-btn');
const layupBtn = document.getElementById('layup-btn');
const toast = document.getElementById('toast');

function showToast(msg, isGoal) {
  toast.innerText = msg;
  toast.className = 'toast show ' + (isGoal ? 'success' : 'miss');
  setTimeout(() => { toast.className = 'toast'; }, 2400);
}

// 暂时全面禁用 animateNetSwish 缩放变形，彻底排除绑错对象导致拉伸抖动整个 3D 篮架的隐患
function animateNetSwish() {
  // TEMP: disabled net scaling to prevent full hoop frame deformation
}

// 唯独 Dunk (扣篮) 允许极轻微篮圈震动 (仅限 rimMesh，绝不颤动整个篮架/篮板)
function animateRimDunkShake() {
  if (typeof rimMesh !== 'undefined' && rimMesh) {
    gsap.to(rimMesh.position, { y: -0.025, duration: 0.08, yoyo: true, repeat: 1, ease: "sine.inOut" });
  }
}

function disableActionButtons(disabled) {
  if (shootBtn) shootBtn.disabled = disabled;
  if (layupBtn) layupBtn.disabled = disabled;
}

// ── 3. 自然速度交接 (handoverToPhysics) ──
function handoverToPhysics() {
  ballPhysics.active = true;

  // 防止 GSAP 帧采样偶尔得到异常速度
  ballPhysics.velocity.y = THREE.MathUtils.clamp(ballPhysics.velocity.y, -7.0, 7.0);
  ballPhysics.velocity.x = THREE.MathUtils.clamp(ballPhysics.velocity.x, -3.0, 3.0);
  ballPhysics.velocity.z = THREE.MathUtils.clamp(ballPhysics.velocity.z, -3.0, 3.0);

  // 第一次触地后的反弹 (0.68)
  if (ballPhysics.velocity.y < 0) {
    ballPhysics.velocity.y = -ballPhysics.velocity.y * 0.68;
  }

  // 落地时水平速度明显损失 (吸收 35% 水流动能，防止疯狂拉蹿)
  ballPhysics.velocity.x *= 0.65;
  ballPhysics.velocity.z *= 0.65;

  finishAttempt();
}

// ── 4. 新增 updateBallPhysics(delta) ──
function updateBallPhysics(delta) {
  if (!ballPhysics.active) return;

  const dt = Math.min(delta, 0.033);

  // 5. 地球真实重力 (9.81 m/s²)
  const GRAVITY = 9.81;
  ballPhysics.velocity.y -= GRAVITY * dt;
  ball.position.addScaledVector(ballPhysics.velocity, dt);

  // 7. 视觉自转
  const horizSpeed = Math.hypot(ballPhysics.velocity.x, ballPhysics.velocity.z);
  ball.rotation.x -= horizSpeed * dt * 2.5;

  // 5. 地面二次/多次碰撞 (bounce = 0.68)
  if (ball.position.y <= ballRadius) {
    ball.position.y = ballRadius;

    if (ballPhysics.velocity.y < 0) {
      ballPhysics.velocity.y = -ballPhysics.velocity.y * 0.68;
      ballPhysics.velocity.x *= 0.82;
      ballPhysics.velocity.z *= 0.82;
    }

    // 当垂直反弹微弱 (< 0.15m/s) 时切入贴地纯滚动
    if (Math.abs(ballPhysics.velocity.y) < 0.15) {
      ballPhysics.velocity.y = 0;
    }
  }

  // 6. 地面实际摩擦阻力衰减 (0.97)
  if (ball.position.y <= ballRadius + 0.01 && ballPhysics.velocity.y === 0) {
    ballPhysics.velocity.x *= 0.97;
    ballPhysics.velocity.z *= 0.97;

    if (Math.hypot(ballPhysics.velocity.x, ballPhysics.velocity.z) < 0.02) {
      ballPhysics.velocity.set(0, 0, 0);
    }
  }

  // ── 场地球员活动边界阻尼墙：碰墙原地停住（不弹回） ──
  if (ball.position.x < -7.8) { ball.position.x = -7.8; ballPhysics.velocity.x = 0; }
  if (ball.position.x > 7.8) { ball.position.x = 7.8; ballPhysics.velocity.x = 0; }
  if (ball.position.z < -5.0) { ball.position.z = -5.0; ballPhysics.velocity.z = 0; }
  if (ball.position.z > 3.8) { ball.position.z = 3.8; ballPhysics.velocity.z = 0; }

  // 10. 玩家自动捡球 (距离 <= 0.65m)
  if (!hasBall) {
    const dx = playerGroup.position.x - ball.position.x;
    const dz = playerGroup.position.z - ball.position.z;
    const distance = Math.hypot(dx, dz);

    if (distance <= 0.65 && Math.abs(playerGroup.position.y - ball.position.y) < 1.5) {
      hasBall = true;
      ballPhysics.active = false;
      ballPhysics.velocity.set(0, 0, 0);
      hasCapturedLastPos = false;
      disableActionButtons(false);
      showToast('ボールをキャッチ！ドリブル再開 🏀', true);
    }
  }
}

function turnToFaceHoop() {
  const dx = HOOP_CENTER.x - playerGroup.position.x;
  const dz = HOOP_CENTER.z - playerGroup.position.z;
  const targetAngle = Math.atan2(dx, dz);
  playerGroup.rotation.y = targetAngle;
}

// ── 同构投篮蓄力与出手动画引擎 Pipeline ──
function startShotChargeAnimation(playerCtrl) {
  if (!playerCtrl || !playerCtrl.group) return;
  if (!playerCtrl.animState) {
    playerCtrl.animState = { isShooting: false, isCharging: false };
  }
  playerCtrl.animState.isShooting = true;
  playerCtrl.animState.isCharging = true;
  resetPlayerPose(playerCtrl);
}

function updateShotChargeAnimation(playerCtrl, progress) {
  if (!playerCtrl || !playerCtrl.group) return;

  const pGroup = playerCtrl.group;
  const rightShoulder = playerCtrl.rightShoulder;
  const rightElbow = playerCtrl.rightElbow;
  const rightWrist = playerCtrl.rightWrist;
  const leftShoulder = playerCtrl.leftShoulder;
  const leftElbow = playerCtrl.leftElbow;
  const ballSocket = playerCtrl.ballSocket;

  pGroup.position.y = Math.sin(progress * Math.PI) * 0.35;

  const sRotX = -0.35 + (-Math.PI * 0.72 - (-0.35)) * progress;
  const eRotX = -1.25 + (-Math.PI * 0.30 - (-1.25)) * progress;
  const wRotX = -0.35 + (-Math.PI * 0.45 - (-0.35)) * progress;

  const lsRotX = -0.30 + (-Math.PI * 0.68 - (-0.30)) * progress;
  const leRotX = -1.20 + (-Math.PI * 0.32 - (-1.20)) * progress;

  if (rightShoulder) rightShoulder.rotation.x = sRotX;
  if (rightElbow) rightElbow.rotation.x = eRotX;
  if (rightWrist) rightWrist.rotation.x = wRotX;

  if (leftShoulder) leftShoulder.rotation.x = lsRotX;
  if (leftElbow) leftElbow.rotation.x = leRotX;

  if (playerCtrl === localPlayerController && hasBall && ballSocket) {
    ballSocket.getWorldPosition(ball.position);
  }
}

function releaseShotAnimation(playerCtrl) {
  if (!playerCtrl || !playerCtrl.group) return;
  if (playerCtrl.animState) {
    playerCtrl.animState.isCharging = false;
  }

  const pGroup = playerCtrl.group;
  const rightShoulder = playerCtrl.rightShoulder;
  const rightElbow = playerCtrl.rightElbow;
  const rightWrist = playerCtrl.rightWrist;
  const leftShoulder = playerCtrl.leftShoulder;

  const playerTl = gsap.timeline({
    onComplete: () => {
      resetPlayerPose(playerCtrl);
      if (playerCtrl.animState) {
        playerCtrl.animState.isShooting = false;
      }
    }
  });

  playerTl.to(pGroup.position, { y: 0, duration: 0.45, ease: "power2.in" });

  if (rightShoulder) playerTl.to(rightShoulder.rotation, { x: -Math.PI * 0.76, duration: 0.25 }, 0);
  if (rightElbow) playerTl.to(rightElbow.rotation, { x: -0.05, duration: 0.25 }, 0);
  if (rightWrist) playerTl.to(rightWrist.rotation, { x: 0.85, duration: 0.25 }, 0.02);

  if (rightShoulder) playerTl.to(rightShoulder.rotation, { x: 0.45, duration: 0.3 }, 0.5);
  if (leftShoulder) playerTl.to(leftShoulder.rotation, { x: 0.40, duration: 0.3 }, 0.5);
  if (rightElbow) playerTl.to(rightElbow.rotation, { x: 0.2, duration: 0.3 }, 0.5);
  if (rightWrist) playerTl.to(rightWrist.rotation, { x: 0, duration: 0.3 }, 0.5);
}

function startShotCharge() {
  if (!hasBall || isShooting) return;
  if (freeThrowMode) {
    if (freeThrowState.shotInProgress || freeThrowState.isFinished) return;
    freeThrowState.shotInProgress = true;
    freeThrowState.shotResolved = false;
    if (freeThrowState.timeoutTimer) clearTimeout(freeThrowState.timeoutTimer);
    freeThrowState.timeoutTimer = setTimeout(() => {
      if (freeThrowMode && !freeThrowState.shotResolved) {
        handleFreeThrowShotEnd(false);
      }
    }, 6500);
  }
  isAirDriftAllowed = freeThrowMode ? false : (keysPressed['KeyA'] || false);
  isShooting = true;
  isCharging = true;
  isReleased = false;
  hasDBeenReleased = false;
  chargeStartTime = performance.now();
  currentReleaseAngle = 0.0;

  startShotChargeAnimation(localPlayerController);
  disableActionButtons(true);
  turnToFaceHoop();

  if (netState.mode === '1VS1' && netState.ws && netState.ws.readyState === WebSocket.OPEN) {
    netState.ws.send(JSON.stringify({ type: 'SHOT_CHARGE_START' }));
  }
}

function executeReleaseShot() {
  if (!isShooting || isReleased) return;
  isCharging = false;
  isReleased = true;
  hasBall = false;

  const info = updatePlayerDistanceInfo();
  const current3PT = isThreePointer;

  const BASE_TIMING_PENALTY = 0.04;
  const timingPenalty = currentPlayer.shooting.timingPenalty ?? 1.0;
  const angleDiff = Math.abs(currentReleaseAngle - 45.0);
  const angleMultiplier = Math.max(0.0, 1.0 - angleDiff * BASE_TIMING_PENALTY * timingPenalty);
  const confidence = freeThrowMode ? 1.0 : (currentPlayer.mentality.confidence ?? 1.0);

  releaseShotAnimation(localPlayerController);
  const finalProb = info.dProb * angleMultiplier * confidence;

  const isGoal = (Math.random() * 100) <= finalProb;

  const p0 = new THREE.Vector3();
  localPlayerController.ballSocket.getWorldPosition(p0);

  let timingTag = 'PERFECT!';
  if (angleDiff > 10.0) timingTag = 'POOR!';
  else if (angleDiff > 4.0) timingTag = 'GOOD!';

  const multPct = (angleMultiplier * 100).toFixed(0);
  showToast(`${currentReleaseAngle.toFixed(1)}° [${timingTag}] (確率補正:${multPct}%)`, isGoal);

  const pRimTarget = new THREE.Vector3(HOOP_CENTER.x, HOOP_CENTER.y + 0.08, HOOP_CENTER.z + 0.22);
  const targetPos = isGoal ? HOOP_CENTER : pRimTarget;
  const midZ = (p0.z + targetPos.z) / 2;
  const p1 = new THREE.Vector3((p0.x + targetPos.x) / 2, 4.8, midZ);

  const shotData = {
    attackType: 'JUMPSHOT',
    p0: { x: parseFloat(p0.x.toFixed(3)), y: parseFloat(p0.y.toFixed(3)), z: parseFloat(p0.z.toFixed(3)) },
    p1: { x: parseFloat(p1.x.toFixed(3)), y: parseFloat(p1.y.toFixed(3)), z: parseFloat(p1.z.toFixed(3)) },
    target: { x: parseFloat(targetPos.x.toFixed(3)), y: parseFloat(targetPos.y.toFixed(3)), z: parseFloat(targetPos.z.toFixed(3)) },
    duration: 0.85,
    isGoal: isGoal,
    is3PT: current3PT,
    releaseAngle: parseFloat(currentReleaseAngle.toFixed(1))
  };

  if (netState.mode === '1VS1' && netState.ws && netState.ws.readyState === WebSocket.OPEN) {
    netState.ws.send(JSON.stringify({ type: 'SHOT_RELEASE', shotData: shotData }));
  }

  if (isGoal) recordShotResult(true, current3PT, finalProb / 100.0);
  else recordShotResult(false, current3PT, finalProb / 100.0);

  playJumpShotTrajectory(ball, shotData, true);
}

// ── 100% 同构突破进攻技能: 扣篮 (Dunk) / 上篮 (Layup) / 抛投 (Floater) ──
function playDriveSkillAnimation(playerCtrl, preferDunk = true) {
  if (!playerCtrl || !playerCtrl.group) return;
  const pModel = playerCtrl;
  const isLocal = (playerCtrl === localPlayerController);

  if (!pModel.animState) pModel.animState = { isShooting: false, isCharging: false };
  pModel.animState.isShooting = true;

  if (isLocal) {
    if (!hasBall || isShooting) return;
    isAirDriftAllowed = keysPressed['KeyA'] || false;
    isShooting = true;
    isCharging = false;
    isReleased = true;
    hasBall = false;
    disableActionButtons(true);
    turnToFaceHoop();
  }

  resetPlayerPose(pModel);

  const pGroup = pModel.group;
  const rightShoulder = pModel.rightShoulder;
  const leftShoulder = pModel.leftShoulder;
  const rightElbow = pModel.rightElbow;
  const rightWrist = pModel.rightWrist;
  const info = updatePlayerDistanceInfo();
  const dist = isLocal ? info.currentDistance : pGroup.position.distanceTo(HOOP_CENTER);

  const finishAnim = () => {
    resetPlayerPose(pModel);
    if (pModel.animState) pModel.animState.isShooting = false;
    if (isLocal) {
      isShooting = false;
      disableActionButtons(false);
    }
  };

  // 1. 分支 1: 暴扣 Dunk (必须是 preferDunk 且 距离 <= dunkMaxDist)
  if (preferDunk && dist <= (info.dunkMaxDist || 2.2)) {
    const dunkTl = gsap.timeline({ onComplete: finishAnim });

    /* ============================================================
     * 【修改①】
     * 保存起跳位置
     * ============================================================ */
    const startPos = pGroup.position.clone();

    /* ============================================================
     * 【修改②】
     * 扣篮飞行终点
     *
     * 比原来更贴近篮框
     * 并且 Root 高度更高
     * ============================================================ */
    const endX = HOOP_CENTER.x;
    const endZ = HOOP_CENTER.z + 0.35;

    /* ============================================================
     * 【修改③】
     * 整个扣篮人物轨迹自己计算
     *
     * 不再使用：
     * x/y/z 一起 gsap.to()
     *
     * 而是在 onUpdate 中分别控制。
     * ============================================================ */

    const flight = { t: 0 };

    dunkTl.to(
      flight,
      {
        t: 1,
        duration: 0.42,
        ease: "none",

        onUpdate: () => {

          const t = flight.t;

          /* -------------------------
           * X Z
           * 空中一直向篮框飞
           * ------------------------- */

          pGroup.position.x =
            THREE.MathUtils.lerp(
              startPos.x,
              endX,
              t
            );

          pGroup.position.z =
            THREE.MathUtils.lerp(
              startPos.z,
              endZ,
              t
            );

          /* -------------------------
           * Y
           *
           * 扣篮最高点放到最后
           *
           * 不是 sin()
           * 而是人为控制
           * ------------------------- */

          let h = 0;

          /* ============================================================
 * 【修改】
 * 扣篮高度整体降低
 * ============================================================ */

          if (t < 0.20) {

            h = 0.15 * (t / 0.20);

          }
          else if (t < 0.50) {

            h =
              0.15 +
              (0.58 - 0.15) *
              ((t - 0.20) / 0.30);

          }
          else if (t < 0.80) {

            h =
              0.58 +
              (0.88 - 0.58) *
              ((t - 0.50) / 0.30);

          }
          else if (t < 0.95) {

            // 【修改】最高点
            h =
              0.98 +
              (1.08 - 0.88) *
              ((t - 0.80) / 0.15);

          }
          else {

            h =
              1.08 -
              0.05 *
              ((t - 0.95) / 0.05);

          }

          pGroup.position.y =
            startPos.y + h;

        }
      },
      0
    );

    /* ============================================================
  * 【修改】双手暴扣动作
  * ============================================================ */

    // 两侧肩膀一起举高
    if (rightShoulder)
      dunkTl.to(
        rightShoulder.rotation,
        {
          x: -Math.PI * 0.95,
          duration: 0.30,
          ease: "power1.out"
        },
        0
      );

    if (leftShoulder)
      dunkTl.to(
        leftShoulder.rotation,
        {
          x: -Math.PI * 0.95,
          duration: 0.30,
          ease: "power1.out"
        },
        0
      );

    /* ============================================================
  * 【修改】双手扣篮：前臂向篮筐方向折出
  * 原来 -0.10 太直
  * ============================================================ */

    if (rightElbow)
      dunkTl.to(
        rightElbow.rotation,
        {
          x: 0.55,   // 【修改】前臂明显向前折
          duration: 0.30,
          ease: "power1.out"
        },
        0
      );

    if (leftElbow)
      dunkTl.to(
        leftElbow.rotation,
        {
          x: 0.55,   // 【修改】两只手保持对称
          duration: 0.30,
          ease: "power1.out"
        },
        0
      );
    // 两只手腕保持抓球
    if (rightWrist)
      dunkTl.to(
        rightWrist.rotation,
        {
          x: 0,
          duration: 0.30
        },
        0
      );

    if (leftWrist)
      dunkTl.to(
        leftWrist.rotation,
        {
          x: 0,
          duration: 0.30
        },
        0
      );

    // 保留提膝
    if (pModel.rightKnee)
      dunkTl.to(
        pModel.rightKnee.rotation,
        {
          x: 0.50,
          duration: 0.28
        },
        0
      );

    if (isLocal) {
      const conf = currentPlayer.mentality.confidence ?? 1.0;

      const rawDunkProb =
        90.0 *
        currentPlayer.finishing.dunkRate *
        currentPlayer.body.strength;

      const finalDunkProb =
        Math.min(99.0, Math.max(5.0, rawDunkProb * conf));

      const isGoal =
        (Math.random() * 100) <= finalDunkProb;


      // ==================================================
      // 【新增 1】记录扣篮开始瞬间，篮球最后一次运球的位置
      // ==================================================

      const gatherStartPos = ball.position.clone();
      const gatherStartTime = performance.now();

      // 收球阶段约 0.12 秒
      const GATHER_DURATION = 0.12;


      // ==================================================
      // 【新增 2】运球 → 收球 → 随手举高
      //
      // 注意：
      // 这里绝对不要再判断 hasBall
      // 因为进入进攻动作时 hasBall 已经被设为 false
      // ==================================================

      const followBallWithHand = () => {
        if (!pModel.ballSocket) return;

        const handPos = new THREE.Vector3();
        pModel.ballSocket.getWorldPosition(handPos);

        const elapsed =
          (performance.now() - gatherStartTime) / 1000;

        if (elapsed < GATHER_DURATION) {

          // ----------------------------------------------
          // 第一阶段：Gather
          // 从最后一次运球位置，平滑收进手里
          // ----------------------------------------------

          const t = THREE.MathUtils.clamp(
            elapsed / GATHER_DURATION,
            0,
            1
          );

          // smoothstep，避免直线机械吸到手上
          const smoothT = t * t * (3 - 2 * t);

          ball.position.lerpVectors(
            gatherStartPos,
            handPos,
            smoothT
          );

        } else {

          // ----------------------------------------------
          // 第二阶段：
          // 已经完成收球，此后篮球完全跟随手掌
          //
          // 人起跳 + 手臂抬高
          // 球也自然一起被举到高处
          // ----------------------------------------------

          ball.position.copy(handPos);
        }
      };

      gsap.ticker.add(followBallWithHand);


      // ==================================================
      // 【修改 3】
      // 到真正扣篮高点以后才 Release
      // ==================================================

      gsap.delayedCall(0.35, () => {

        // 停止球继续跟手
        gsap.ticker.remove(followBallWithHand);


        // ==================================================
        // 【修改 4】
        // 此时才取得真正高点的手部位置
        // ==================================================

        const realP0 = new THREE.Vector3();

        if (pModel.ballSocket) {
          pModel.ballSocket.getWorldPosition(realP0);
        } else {
          realP0.copy(ball.position);
        }


        const shotData = {
          attackType: 'DUNK',

          p0: {
            x: parseFloat(realP0.x.toFixed(3)),
            y: parseFloat(realP0.y.toFixed(3)),
            z: parseFloat(realP0.z.toFixed(3))
          },

          target: {
            x: parseFloat(HOOP_CENTER.x.toFixed(3)),
            y: parseFloat(HOOP_CENTER.y.toFixed(3)),
            z: parseFloat(HOOP_CENTER.z.toFixed(3))
          },

          isGoal: isGoal,

          // 扣篮真正离手以后只需要非常短的一段
          duration: 0.20
        };


        // ==================================================
        // 网络同步
        // ==================================================

        if (
          netState.mode === '1VS1' &&
          netState.ws &&
          netState.ws.readyState === WebSocket.OPEN
        ) {
          netState.ws.send(
            JSON.stringify({
              type: 'SHOT_RELEASE',
              shotData: shotData
            })
          );
        }


        // ==================================================
        // 记录结果
        // ==================================================

        recordShotResult(
          isGoal,
          false,
          finalDunkProb / 100.0
        );


        // ==================================================
        // 真正离手后才启动 Dunk trajectory
        // ==================================================

        playDunkTrajectory(
          ball,
          shotData,
          true
        );
      });
    }
    dunkTl.to(pGroup.position, { y: 0, duration: 0.40, ease: "power2.in", delay: 0.15 });

  } else if (dist <= (info.layupMaxDist || 3.5)) {
    // 2. 分支 2: 单手上篮 Layup (0.25s 极度契合手部离手 Timing + P1.y=3.65m 数学修正)
    const layupTl = gsap.timeline({ onComplete: finishAnim });

    layupTl.to(pGroup.position, {
      x: (pGroup.position.x + HOOP_CENTER.x) / 2,
      z: pGroup.position.z - 0.75,
      y: 0.35,
      duration: 0.45,
      ease: "power1.out"
    });

    if (pModel.rightKnee) layupTl.to(pModel.rightKnee.rotation, { x: 0.70, duration: 0.28 }, 0);
    if (rightShoulder) layupTl.to(rightShoulder.rotation, { x: -Math.PI * 0.36, duration: 0.28 }, 0);
    if (rightElbow) layupTl.to(rightElbow.rotation, { x: -0.18, duration: 0.28 }, 0);
    if (rightWrist) layupTl.to(rightWrist.rotation, { x: -0.58, duration: 0.28 }, 0.05);
    if (leftShoulder) layupTl.to(leftShoulder.rotation, { x: -Math.PI * 0.15, duration: 0.28 }, 0);
    if (pModel.upperBody) layupTl.to(pModel.upperBody.rotation, { x: 0.12, duration: 0.28 }, 0);

    if (isLocal) {
      const conf = currentPlayer.mentality.confidence ?? 1.0;
      const rawLayupProb = 95.0 * (preferDunk ? 0.90 : 1.0) * currentPlayer.finishing.layupRate;
      const baseProb = Math.min(99.0, Math.max(5.0, rawLayupProb * conf));
      const isGoal = (Math.random() * 100) <= baseProb;

      const isBankShot = isGoal && (Math.random() < 0.30);

      // 关键 Timing 契合：延迟 0.25s 待人物伸挑手掌到达最高离手姿态时才触发球的飞出！
      gsap.delayedCall(0.25, () => {
        const realP0 = new THREE.Vector3();
        if (pModel.ballSocket) pModel.ballSocket.getWorldPosition(realP0);
        else realP0.copy(ball.position);

        // Bezier 控制点数学修正：P1.y = 3.65m，使 3D 飞行抛物线真顶达到 ~3.25m（高于 3.13m 篮圈）
        const pLayupTop = new THREE.Vector3(
          (realP0.x + HOOP_CENTER.x) / 2,
          3.65,
          (realP0.z + HOOP_CENTER.z) / 2
        );

        const pBoard = new THREE.Vector3(
          HOOP_CENTER.x + (Math.random() * 0.08 - 0.04),
          HOOP_CENTER.y + 0.38,
          HOOP_CENTER.z - 0.30
        );

        const shotData = {
          attackType: 'LAYUP',
          isBankShot: isBankShot,
          p0: { x: parseFloat(realP0.x.toFixed(3)), y: parseFloat(realP0.y.toFixed(3)), z: parseFloat(realP0.z.toFixed(3)) },
          p1: { x: parseFloat(pLayupTop.x.toFixed(3)), y: parseFloat(pLayupTop.y.toFixed(3)), z: parseFloat(pLayupTop.z.toFixed(3)) },
          pBoard: isBankShot ? { x: parseFloat(pBoard.x.toFixed(3)), y: parseFloat(pBoard.y.toFixed(3)), z: parseFloat(pBoard.z.toFixed(3)) } : null,
          target: { x: parseFloat(HOOP_CENTER.x.toFixed(3)), y: parseFloat(HOOP_CENTER.y.toFixed(3)), z: parseFloat(HOOP_CENTER.z.toFixed(3)) },
          isGoal: isGoal,
          duration: isBankShot ? 0.65 : 0.60
        };

        if (netState.mode === '1VS1' && netState.ws && netState.ws.readyState === WebSocket.OPEN) {
          netState.ws.send(JSON.stringify({ type: 'SHOT_RELEASE', shotData: shotData }));
        }

        if (isGoal) recordShotResult(true, false, baseProb / 100.0);
        else recordShotResult(false, false, baseProb / 100.0);

        playLayupTrajectory(ball, shotData, true);
      });
    }

    layupTl.to(pGroup.position, { y: 0, duration: 0.40, ease: "power1.in", delay: 0.1 });

  } else {
    // 3. 分支 3: 高弧度抛投 Floater (距离 > layupMaxDist)
    const floatTl = gsap.timeline({ onComplete: finishAnim });
    floatTl.to(pGroup.position, { y: 0.25, duration: 0.3, ease: "power1.out" });
    if (rightShoulder) floatTl.to(rightShoulder.rotation, { x: -Math.PI * 0.68, duration: 0.25 }, 0.05);

    if (isLocal) {
      const conf = currentPlayer.mentality.confidence ?? 1.0;
      const rawFloatProb = info.sProb * (preferDunk ? 0.90 : 1.0) * currentPlayer.finishing.layupRate;
      const baseProb = Math.min(99.0, Math.max(5.0, rawFloatProb * conf));
      const isGoal = (Math.random() * 100) <= baseProb;

      const realP0 = new THREE.Vector3();
      if (pModel.ballSocket) pModel.ballSocket.getWorldPosition(realP0);
      else realP0.copy(ball.position);

      const p1 = new THREE.Vector3((realP0.x + HOOP_CENTER.x) / 2, 5.2, (realP0.z + HOOP_CENTER.z) / 2);

      const shotData = {
        attackType: 'JUMPSHOT',
        p0: { x: parseFloat(realP0.x.toFixed(3)), y: parseFloat(realP0.y.toFixed(3)), z: parseFloat(realP0.z.toFixed(3)) },
        p1: { x: parseFloat(p1.x.toFixed(3)), y: parseFloat(p1.y.toFixed(3)), z: parseFloat(p1.z.toFixed(3)) },
        target: { x: parseFloat(HOOP_CENTER.x.toFixed(3)), y: parseFloat(HOOP_CENTER.y.toFixed(3)), z: parseFloat(HOOP_CENTER.z.toFixed(3)) },
        duration: 0.85,
        isGoal: isGoal
      };

      if (netState.mode === '1VS1' && netState.ws && netState.ws.readyState === WebSocket.OPEN) {
        netState.ws.send(JSON.stringify({ type: 'SHOT_RELEASE', shotData: shotData }));
      }

      if (isGoal) recordShotResult(true, false, baseProb / 100.0);
      else recordShotResult(false, false, baseProb / 100.0);

      playJumpShotTrajectory(ball, shotData, true);
    }

    floatTl.to(pGroup.position, { y: 0, duration: 0.35, ease: "power2.in", delay: 0.3 });
  }
}

// ── 无球防守技能: S 键 抢断掏球 (Steal 动作 100% 同构引擎) ──
function playStealAnimation(playerCtrl) {
  if (!playerCtrl || !playerCtrl.group) return;
  const pModel = playerCtrl;
  const isLocal = (playerCtrl === localPlayerController);

  if (isLocal) {
    if (hasBall || isShooting || isDefensiveAction || isDribbleSkillActive) return;
    isDefensiveAction = true;
    disableActionButtons(true);
    showToast('スティール！鋭いスティールの手（Steal!） ⚡', true);
  }

  const pGroup = pModel.group;
  const upperBody = pModel.upperBody;
  const rightShoulder = pModel.rightShoulder;
  const leftShoulder = pModel.leftShoulder;
  const rightElbow = pModel.rightElbow;
  const rightWrist = pModel.rightWrist;
  const rightHip = pModel.rightHip;
  const leftHip = pModel.leftHip;
  const rightKnee = pModel.rightKnee;
  const leftKnee = pModel.leftKnee;

  const stealTl = gsap.timeline({
    onComplete: () => {
      resetPlayerPose(pModel);
      if (isLocal) {
        isDefensiveAction = false;
        disableActionButtons(false);
      }
    }
  });

  if (upperBody) stealTl.to(upperBody.rotation, { x: 0.78, duration: 0.18, ease: "power2.out" }, 0);
  if (rightShoulder) stealTl.to(rightShoulder.rotation, { x: -Math.PI * 0.40, z: 0.05, duration: 0.18, ease: "power2.out" }, 0);
  if (rightElbow) stealTl.to(rightElbow.rotation, { x: -0.05, duration: 0.18 }, 0);
  if (rightWrist) stealTl.to(rightWrist.rotation, { x: 0.40, duration: 0.18 }, 0);
  if (leftShoulder) stealTl.to(leftShoulder.rotation, { x: 0.20, z: -0.15, duration: 0.18 }, 0);

  if (rightHip) stealTl.to(rightHip.rotation, { x: -0.45, duration: 0.18 }, 0);
  if (leftHip) stealTl.to(leftHip.rotation, { x: 0.35, duration: 0.18 }, 0);
  if (rightKnee) stealTl.to(rightKnee.rotation, { x: 0.75, duration: 0.18 }, 0);
  if (leftKnee) stealTl.to(leftKnee.rotation, { x: 0.75, duration: 0.18 }, 0);

  if (rightShoulder) stealTl.to(rightShoulder.rotation, { x: 0, z: 0, duration: 0.20, ease: "power2.in" }, 0.18);
  if (rightElbow) stealTl.to(rightElbow.rotation, { x: 0, duration: 0.20 }, 0.18);
  if (upperBody) stealTl.to(upperBody.rotation, { x: 0.26, duration: 0.20, ease: "power2.in" }, 0.18);
}

// ── 无球防守技能: E 键 盖帽封盖 (Block 动作 100% 同构引擎) ──
function playBlockAnimation(playerCtrl) {
  if (!playerCtrl || !playerCtrl.group) return;
  const pModel = playerCtrl;
  const isLocal = (playerCtrl === localPlayerController);

  if (isLocal) {
    if (hasBall || isShooting || isDefensiveAction || isDribbleSkillActive) return;
    isDefensiveAction = true;
    disableActionButtons(true);
    showToast('ブロック！強烈なハイブロック（Block!） 🖐️💥', true);
  }

  const pGroup = pModel.group;
  const upperBody = pModel.upperBody;
  const rightShoulder = pModel.rightShoulder;
  const leftShoulder = pModel.leftShoulder;
  const rightElbow = pModel.rightElbow;
  const rightWrist = pModel.rightWrist;
  const rightKnee = pModel.rightKnee;
  const leftKnee = pModel.leftKnee;

  const blockTl = gsap.timeline({
    onComplete: () => {
      resetPlayerPose(pModel);
      if (isLocal) {
        isDefensiveAction = false;
        disableActionButtons(false);
      }
    }
  });

  if (upperBody) blockTl.to(upperBody.rotation, { x: 0.35, duration: 0.12 }, 0);
  if (rightKnee) blockTl.to(rightKnee.rotation, { x: 0.60, duration: 0.12 }, 0);
  if (leftKnee) blockTl.to(leftKnee.rotation, { x: 0.60, duration: 0.12 }, 0);

  const verticalMult = pModel.data ? (pModel.data.body.vertical || 1.0) : 1.0;
  const actualBlockJumpHeight = 0.50 * verticalMult;

  blockTl.to(pGroup.position, { y: actualBlockJumpHeight, duration: 0.23, ease: "power2.out" }, 0.12);
  if (upperBody) blockTl.to(upperBody.rotation, { x: -0.15, duration: 0.23, ease: "power2.out" }, 0.12);
  if (rightShoulder) blockTl.to(rightShoulder.rotation, { x: -Math.PI * 0.88, z: 0.10, duration: 0.23, ease: "power2.out" }, 0.12);
  if (rightElbow) blockTl.to(rightElbow.rotation, { x: -0.08, duration: 0.23 }, 0.12);
  if (rightWrist) blockTl.to(rightWrist.rotation, { x: 0.35, duration: 0.23 }, 0.12);
  if (leftShoulder) blockTl.to(leftShoulder.rotation, { x: -0.30, z: -0.25, duration: 0.23 }, 0.12);
  if (rightKnee) blockTl.to(rightKnee.rotation, { x: 0.20, duration: 0.23 }, 0.12);
  if (leftKnee) blockTl.to(leftKnee.rotation, { x: 0.20, duration: 0.23 }, 0.12);

  if (rightWrist) blockTl.to(rightWrist.rotation, { x: 0.45, duration: 0.13 }, 0.35);

  blockTl.to(pGroup.position, { y: 0, duration: 0.22, ease: "power2.in" }, 0.48);
  if (rightShoulder) blockTl.to(rightShoulder.rotation, { x: 0, z: 0, duration: 0.22 }, 0.48);
  if (upperBody) blockTl.to(upperBody.rotation, { x: 0, duration: 0.22 }, 0.48);
}

// ── 2. 在现有 GSAP 进球/打铁动画第一次落地点 (y=0.15) 开启 handoverToPhysics ──
function bounceAfterMiss() {
  showToast('惜しい！リングに弾かれました ❌', false);
  const bounceOutTl = gsap.timeline();
  bounceOutTl.to(ball.position, { x: HOOP_CENTER.x, y: 3.40, z: HOOP_CENTER.z + 0.6, duration: 0.35, ease: "power1.out" });

  let pPos = new THREE.Vector3().copy(ball.position);
  let pTime = performance.now();

  bounceOutTl.to(ball.position, {
    x: HOOP_CENTER.x, y: 0.15, z: HOOP_CENTER.z + 1.4, duration: 0.38, ease: "power2.in",
    onUpdate: () => {
      const now = performance.now();
      const dt = (now - pTime) / 1000.0;
      if (dt > 0.001) {
        ballPhysics.velocity.copy(ball.position).sub(pPos).divideScalar(dt);
      }
      pPos.copy(ball.position);
      pTime = now;
    },
    onComplete: () => {
      handoverToPhysics();
      if (freeThrowMode) {
        handleFreeThrowShotEnd(false);
      }
    }
  });
}

function bounceAfterMake() {
  const bTl = gsap.timeline();
  let pPos = new THREE.Vector3().copy(ball.position);
  let pTime = performance.now();

  // 阶段 1: 柔和下穿篮网 (从篮圈 y=2.95 顺滑滑过网窝至 y=2.57)
  bTl.to(ball.position, {
    x: HOOP_CENTER.x, y: HOOP_CENTER.y - 0.38, z: HOOP_CENTER.z + 0.05,
    duration: 0.28,
    ease: "power1.in"
  });

  // 阶段 2: 顺应重力下落触地反弹 (y=0.15)
  bTl.to(ball.position, {
    y: 0.15, z: HOOP_CENTER.z + 0.35, duration: 0.48, ease: "power2.in",
    onUpdate: () => {
      const now = performance.now();
      const dt = (now - pTime) / 1000.0;
      if (dt > 0.001) {
        ballPhysics.velocity.copy(ball.position).sub(pPos).divideScalar(dt);
      }
      pPos.copy(ball.position);
      pTime = now;
    },
    onComplete: () => {
      handoverToPhysics();
      if (freeThrowMode) {
        handleFreeThrowShotEnd(true);
      }
    }
  });
}

// ── 11. finishAttempt() 的新职责：只重置动画状态，不自动拿回球 ──
function finishAttempt() {
  setTimeout(() => {
    isShooting = false;
    isCharging = false;
    isReleased = false;
    isAirDriftAllowed = false;
    if (hasBall) {
      disableActionButtons(false);
    }
  }, 500);
}

// ----------------------------------------------------
// 10. CONTROLS & PLAYER SELECTION SYSTEM
// ----------------------------------------------------
function selectPlayer(playerKey) {
  if (!Players[playerKey]) return;

  // 1VS1 联机房间中，如果当前自己已处于 Ready 状态，不允许直接更换球星
  if (netState.inOnlineRoom && netState.mySlotReady) {
    showToast('Ready 状態では選手を変更できません。Ready を解除してください。', false);
    return;
  }

  currentPlayerKey = playerKey;
  // 深拷贝克隆对象模板，比赛开始/切人时重置状态为 1.0
  currentPlayer = getPlayerInstance(playerKey);
  madeStreak = 0;
  isHeat = false;

  // 如果在 1VS1 联机 Mode 下，向 WebSocket 发送选人数据
  if (netState.inOnlineRoom && netState.ws && netState.ws.readyState === WebSocket.OPEN) {
    netState.ws.send(JSON.stringify({
      type: 'SELECT_PLAYER',
      selectedPlayerKey: playerKey,
      selectedPlayerName: currentPlayer.info.name
    }));
  }

  const loading = document.getElementById('loading-overlay');
  const loadingName = document.getElementById('loading-player-name');

  if (loading) loading.classList.add('active');
  if (loadingName) loadingName.innerText = `PREPARING ${currentPlayer.info.name.toUpperCase()} (#${currentPlayer.info.number})`;

  // 1.5 秒精致 Loading 动画过渡
  setTimeout(() => {
    // 动态重建 100% 同构的 3D Player Controller (包含球星身高比例、手臂关节点与球衣背号)
    const prevPos = playerGroup ? playerGroup.position.clone() : new THREE.Vector3(0, 0, -2.0);
    const prevRotY = playerGroup ? playerGroup.rotation.y : 0;

    if (localPlayerController && localPlayerController.group) {
      scene.remove(localPlayerController.group);
    }

    localPlayerController = createPlayerController(playerKey);
    playerGroup = localPlayerController.group;
    upperBody = localPlayerController.upperBody;
    leftHip = localPlayerController.leftHip;
    rightHip = localPlayerController.rightHip;
    leftKnee = localPlayerController.leftKnee;
    rightKnee = localPlayerController.rightKnee;
    leftShoulder = localPlayerController.leftShoulder;
    rightShoulder = localPlayerController.rightShoulder;
    leftElbow = localPlayerController.leftElbow;
    rightElbow = localPlayerController.rightElbow;
    leftWrist = localPlayerController.leftWrist;
    rightWrist = localPlayerController.rightWrist;
    ballSocket = localPlayerController.ballSocket;

    playerGroup.position.copy(prevPos);
    playerGroup.rotation.y = prevRotY;
    scene.add(playerGroup);

    // 更新 UI 面板球员信息
    const elHeight = document.getElementById('pill-height');
    if (elHeight) {
      elHeight.innerHTML = `身長: <span>${(currentPlayer.body.height / 100).toFixed(2)}m (${currentPlayer.info.name} #${currentPlayer.info.number})</span>`;
    }

    if (loading) loading.classList.remove('active');
    updatePlayerDistanceInfo();
  }, 1500);
}

// 导出至全局 window
window.selectPlayer = selectPlayer;

const switchBtn = document.getElementById('switch-player-btn');
if (switchBtn) {
  switchBtn.addEventListener('click', () => {
    openPlayerSelect((playerKey) => {
      selectPlayer(playerKey);
    });
  });
}

document.getElementById('cam-btn').addEventListener('click', () => {
  if (freeThrowMode) return;
  currentCamIdx = (currentCamIdx + 1) % cameraViews.length;
  const targetCam = cameraViews[currentCamIdx];

  gsap.to(camera.position, {
    x: targetCam.pos.x,
    y: targetCam.pos.y,
    z: targetCam.pos.z,
    duration: 1.2,
    ease: "power2.inOut"
  });

  gsap.to(controls.target, {
    x: targetCam.target.x,
    y: targetCam.target.y,
    z: targetCam.target.z,
    duration: 1.2,
    ease: "power2.inOut"
  });
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// 通用 60fps 肢体姿态与运球/迈步动能动画引擎 (同时作用于 Local 与 Remote Player Controller)
function updatePlayerCharacterPose(playerCtrl, delta, isLocalPlayer = false) {
  if (!playerCtrl || !playerCtrl.group) return;

  const st = playerCtrl.animState || {};
  const isMoving = st.isMoving;
  const isSprinting = st.isSprinting;

  // 1. 迈步动能姿态动画
  if (isMoving && !st.isShooting) {
    const moveSpeedMult = isSprinting ? 1.6 : 1.0;
    st.runStepTime += delta * 11.0 * moveSpeedMult;
    const stride = Math.sin(st.runStepTime) * (isSprinting ? 0.65 : 0.42);

    if (playerCtrl.leftHip) playerCtrl.leftHip.rotation.x = stride;
    if (playerCtrl.rightHip) playerCtrl.rightHip.rotation.x = -stride;
    if (playerCtrl.leftKnee) playerCtrl.leftKnee.rotation.x = Math.max(0, -stride * 1.1);
    if (playerCtrl.rightKnee) playerCtrl.rightKnee.rotation.x = Math.max(0, stride * 1.1);
    if (playerCtrl.upperBody) playerCtrl.upperBody.rotation.x = THREE.MathUtils.lerp(playerCtrl.upperBody.rotation.x, isSprinting ? 0.28 : 0.12, 0.15);
  } else if (!st.isShooting) {
    if (playerCtrl.leftHip) playerCtrl.leftHip.rotation.x = THREE.MathUtils.lerp(playerCtrl.leftHip.rotation.x, 0, 0.2);
    if (playerCtrl.rightHip) playerCtrl.rightHip.rotation.x = THREE.MathUtils.lerp(playerCtrl.rightHip.rotation.x, 0, 0.2);
    if (playerCtrl.leftKnee) playerCtrl.leftKnee.rotation.x = THREE.MathUtils.lerp(playerCtrl.leftKnee.rotation.x, 0, 0.2);
    if (playerCtrl.rightKnee) playerCtrl.rightKnee.rotation.x = THREE.MathUtils.lerp(playerCtrl.rightKnee.rotation.x, 0, 0.2);
    if (playerCtrl.upperBody) playerCtrl.upperBody.rotation.x = THREE.MathUtils.lerp(playerCtrl.upperBody.rotation.x, 0, 0.15);
  }

  // 2. 拍球运球姿态动画 (Dribble Motion - 在投篮/起跳蓄力期间严禁干扰手臂姿态)
  const isHolding = isLocalPlayer ? (hasBall && !st.isShooting && !st.isCharging) : (st.hasBall && !st.isShooting && !st.isCharging);
  if (isHolding && !st.isDribbleSkillActive) {
    st.dribbleTime += delta * 7.5;
    const bouncePhase = Math.sin(st.dribbleTime);
    const pushArmRotX = 0.25 + Math.abs(bouncePhase) * 0.18;
    const wristSnapX = 0.15 + bouncePhase * 0.22;

    if (st.activeDribbleHand === 'right') {
      if (playerCtrl.rightShoulder) { playerCtrl.rightShoulder.rotation.x = pushArmRotX; playerCtrl.rightShoulder.rotation.z = 0.06; }
      if (playerCtrl.rightElbow) playerCtrl.rightElbow.rotation.x = 0.28;
      if (playerCtrl.rightWrist) playerCtrl.rightWrist.rotation.x = wristSnapX;
      if (playerCtrl.leftShoulder) playerCtrl.leftShoulder.rotation.x = -0.15;
    } else {
      if (playerCtrl.leftShoulder) { playerCtrl.leftShoulder.rotation.x = pushArmRotX; playerCtrl.leftShoulder.rotation.z = -0.06; }
      if (playerCtrl.leftElbow) playerCtrl.leftElbow.rotation.x = 0.28;
      if (playerCtrl.leftWrist) playerCtrl.leftWrist.rotation.x = wristSnapX;
      if (playerCtrl.rightShoulder) playerCtrl.rightShoulder.rotation.x = -0.15;
    }

    // 恢复真实 3D 篮球手 → 地 → 手 → 地拍球物理起伏算子！
    if (isLocalPlayer && hasBall) {
      const isRightHand = (st.activeDribbleHand === 'right');
      const targetX = isRightHand ? 0.22 : -0.22;
      const offsetZ = 0.12;
      const dribbleY = Math.abs(Math.cos(st.dribbleTime)) * 0.55 + 0.15;

      const ballOffset = new THREE.Vector3(targetX, 0, offsetZ);
      ballOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), playerCtrl.group.rotation.y);

      ball.position.x = playerCtrl.group.position.x + ballOffset.x;
      ball.position.z = playerCtrl.group.position.z + ballOffset.z;
      ball.position.y = dribbleY;
    }
  }
}

// ----------------------------------------------------
// 11. MAIN ANIMATION & DRIBBLE LOOP
// ----------------------------------------------------
const moveSpeed = 0.07;
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const delta = clock.getDelta();

  let isMoving = false;
  let isSprinting = keysPressed['KeyA'] || false;

  // ── 11.1 D 键蓄力起跳过程 ( Shooting Pocket -> Release Point 真实手臂驱动) ──
  if (isCharging && !isReleased) {
    const elapsed = (performance.now() - chargeStartTime) / 1000.0;
    const progress = Math.min(1.0, elapsed / 0.75);
    currentReleaseAngle = calculateReleaseAngle(progress);

    updateShotChargeAnimation(localPlayerController, progress);

    if (elPillAngle) {
      const BASE_TIMING_PENALTY = 0.04;
      const timingPenalty = currentPlayer.shooting.timingPenalty ?? 1.0;
      const diff = Math.abs(currentReleaseAngle - 45.0);
      const mult = Math.max(0, 1.0 - diff * BASE_TIMING_PENALTY * timingPenalty);
      elPillAngle.innerHTML = `出手角度: <span>${currentReleaseAngle.toFixed(1)}° (${(mult * 100).toFixed(0)}%)</span>`;
    }

    if (elapsed >= 0.75 && !isReleased) {
      executeReleaseShot();
    }
  }

  // ── 空中 Air Drift 顺势微调判断 ──
  if (isShooting && isAirDriftAllowed && !freeThrowMode) {
    updateAirDrift(delta);
  }

  // ── 11.2 未投篮状态下的运球与移动 (KeyA Sprint 冲刺功能) ──
  if (!isShooting) {
    if (freeThrowMode) {
      playerGroup.position.copy(FREE_THROW_PLAYER_POS);
      turnToFaceHoop();
      isMoving = false;
      isSprinting = false;
      updatePlayerDistanceInfo();
    } else {
      let moveX = 0, moveZ = 0;
      isSprinting = keysPressed['KeyA'] || false;
      const baseMoveSpeed = isDefensiveAction ? (isSprinting ? 0.025 : 0.015) : (isSprinting ? 0.11 : 0.07);

      // 基础移动速度乘 speed 系数；持球突破移动时叠加乘 driveSpeed 系数
      let currentMoveSpeed = baseMoveSpeed * currentPlayer.body.speed;
      if (hasBall) {
        currentMoveSpeed *= currentPlayer.dribble.driveSpeed;
      }
      // 只有在 isHeat === true 状态下，最终移动速度统一加成 +10%
      if (isHeat) {
        currentMoveSpeed *= 1.10;
      }

      if (keysPressed['ArrowUp']) { moveZ -= currentMoveSpeed; isMoving = true; }
      if (keysPressed['ArrowDown']) { moveZ += currentMoveSpeed; isMoving = true; }
      if (keysPressed['ArrowLeft']) { moveX -= currentMoveSpeed; isMoving = true; }
      if (keysPressed['ArrowRight']) { moveX += currentMoveSpeed; isMoving = true; }

      if (isMoving) {
        playerGroup.position.x += moveX;
        playerGroup.position.z += moveZ;

        playerGroup.position.x = Math.max(-8.5, Math.min(8.5, playerGroup.position.x));
        playerGroup.position.z = Math.max(-5.5, Math.min(4.5, playerGroup.position.z));

        // 1. 最短路径 360° 角度平滑插值函数
        function smoothLerpAngle(current, target, step) {
          let diff = (target - current) % (Math.PI * 2);
          if (diff < -Math.PI) diff += Math.PI * 2;
          if (diff > Math.PI) diff -= Math.PI * 2;
          return current + diff * step;
        }

        // 1. 转向真实移动的方向（正面朝向 -Z 前方篮框，背号朝向 +Z 镜头）！
        if (!isDribbleSkillActive) {
          if (moveX > 0.01) activeDribbleHand = 'right'; // 向右推用右手
          if (moveX < -0.01) activeDribbleHand = 'left';  // 向左推用左手

          const moveAngle = Math.atan2(moveX, moveZ);
          playerGroup.rotation.y = smoothLerpAngle(playerGroup.rotation.y, moveAngle, 0.25);
        }

        // 2. 真实人类向前迈步步态 (通过 runStepTime 防卡顿迈腿)
        runStepTime += delta * (isSprinting ? 14 : 9.5);
        const legStride = isSprinting ? 0.65 : 0.45;
        const stepPhase = Math.sin(runStepTime);

        // 大腿向前迈 (-x) 与向后踢 (+x)
        leftHip.rotation.x = -stepPhase * legStride;
        rightHip.rotation.x = stepPhase * legStride;

        // 只有在大腿向身后后蹬离地时，膝盖才向后折叠屈膝！
        leftKnee.rotation.x = Math.max(0, stepPhase * 0.85);
      } else if (!isDribbleSkillActive) {
        // 4. Triple Threat 基础防守 Ready 姿态 (双脚略宽于肩，膝盖与髋部保持约 15° 自然屈膝沉重心)
        const targetKneeBend = hasBall ? 0.28 : 0.18;
        const targetHipBend = hasBall ? 0.16 : 0.10;
        leftHip.rotation.x = THREE.MathUtils.lerp(leftHip.rotation.x, targetHipBend, 0.15);
        rightHip.rotation.x = THREE.MathUtils.lerp(rightHip.rotation.x, targetHipBend, 0.15);
        leftKnee.rotation.x = THREE.MathUtils.lerp(leftKnee.rotation.x, targetKneeBend, 0.15);
        rightKnee.rotation.x = THREE.MathUtils.lerp(rightKnee.rotation.x, targetKneeBend, 0.15);
      }

      // 3. 运球躯干弯腰前倾解算 (普通运球 30° ≈ 0.52rad, A键加速冲刺 45° ≈ 0.785rad)
      let targetTorsoLean = 0.0;
      if (hasBall) {
        if (isMoving) {
          targetTorsoLean = isSprinting ? 0.785 : 0.52; // 加速弯腰 45° / 普通运球弯腰 30°
        } else {
          targetTorsoLean = 0.43; // 原地运球沉重心弯腰 25°
        }
      } else {
        targetTorsoLean = isMoving ? (isSprinting ? 0.52 : 0.30) : 0.0;
      }

      if (!isDribbleSkillActive) {
        upperBody.rotation.x = THREE.MathUtils.lerp(upperBody.rotation.x, targetTorsoLean, 0.20);
      }

      updatePlayerDistanceInfo();
    }
  }

  // ── 实时追溯记录 GSAP 动画末端的真实物理瞬时速度 ──
  if (!ballPhysics.active) {
    if (hasCapturedLastPos && delta > 0) {
      ballPhysics.velocity.copy(ball.position).sub(lastBallPos).divideScalar(delta);
    }
    lastBallPos.copy(ball.position);
    hasCapturedLastPos = true;
  }

  // ── 4. 仅在自由物理状态下更新篮球位置 ──
  if (ballPhysics.active) {
    updateBallPhysics(delta);
  }

  // ── 5. 1VS1 实况联机：单球共享与平滑插值 (lerp) 追随 Remote Player ──
  if (onlineMatchState.active) {
    if (onlineMatchState.remotePlayerGroup && onlineMatchState.remotePlayerModelObj) {
      if (!onlineMatchState.remotePlayerModelObj.animState) {
        onlineMatchState.remotePlayerModelObj.animState = {
          dribbleTime: 0, runStepTime: 0, activeDribbleHand: 'right',
          isMoving: false, isSprinting: false, isShooting: false, isCharging: false,
          isDribbleSkillActive: false, hasBall: false
        };
      }
      const prevRemotePos = onlineMatchState.remotePlayerGroup.position.clone();
      onlineMatchState.remotePlayerGroup.position.lerp(onlineMatchState.remoteTargetPos, 0.25);
      onlineMatchState.remotePlayerGroup.rotation.y += (onlineMatchState.remoteTargetRotY - onlineMatchState.remotePlayerGroup.rotation.y) * 0.25;

      // 自动计算 Remote 玩家的移动与运球姿态
      const remoteMoveDist = onlineMatchState.remotePlayerGroup.position.distanceTo(prevRemotePos);
      const remoteIsMoving = remoteMoveDist > 0.005;
      onlineMatchState.remotePlayerModelObj.animState.isMoving = remoteIsMoving;
      onlineMatchState.remotePlayerModelObj.animState.hasBall = (onlineMatchState.ballOwner === onlineMatchState.opponentSlot);

      if (onlineMatchState.remotePlayerModelObj.animState.isCharging) {
        const elapsed = (performance.now() - (onlineMatchState.remoteChargeStartTime || performance.now())) / 1000.0;
        const remoteProgress = Math.min(1.0, elapsed / 0.75);
        updateShotChargeAnimation(onlineMatchState.remotePlayerModelObj, remoteProgress);
      } else {
        updatePlayerCharacterPose(onlineMatchState.remotePlayerModelObj, delta, false);
      }
    }

    // 权威球权与状态同步
    hasBall = (onlineMatchState.ballOwner === netState.mySlot);

    // 非 Authority 接收端：真实 3D 篮球位置平滑插值 (lerp) 追随 Authority 端发出的坐标 (投篮空中飞行期间不干扰 Bezier 独占轨迹)！
    if (onlineMatchState.ballAuthority !== netState.mySlot && onlineMatchState.remoteBallTargetPos && !onlineMatchState.isRemoteShotFlying) {
      ball.position.lerp(onlineMatchState.remoteBallTargetPos, 0.35);
    }

    // 自由地滚球抢球检测
    if (onlineMatchState.ballOwner === 'none' && !isShooting && !ballPhysics.active) {
      const distToBall = playerGroup.position.distanceTo(ball.position);
      if (distToBall < 1.4) {
        if (netState.ws && netState.ws.readyState === WebSocket.OPEN) {
          netState.ws.send(JSON.stringify({ type: 'PICKUP_BALL' }));
        }
      }
    }
  }

  // 更新本地 Player Controller 60fps 肢体姿态
  localPlayerController.animState.isMoving = isMoving;
  localPlayerController.animState.isSprinting = isSprinting;
  localPlayerController.animState.isShooting = isShooting;
  localPlayerController.animState.hasBall = hasBall;
  updatePlayerCharacterPose(localPlayerController, delta, true);

  if (freeThrowMode) {
    camera.position.x = 0;
    controls.target.set(FREE_THROW_CAM_TARGET.x, FREE_THROW_CAM_TARGET.y, FREE_THROW_CAM_TARGET.z);
  }

  controls.update();
  renderer.render(scene, camera);
}

animate();

// ----------------------------------------------------
// 12. 1VS1 WEBSOCKET CLIENT & MODE CONTROLLER
// ----------------------------------------------------
const netState = {
  mode: 'TRAINING', // 'TRAINING' | '1VS1'
  ws: null,
  inOnlineRoom: false,
  mySlot: null,     // 'player1' | 'player2'
  mySlotReady: false,
  playerName: 'Player_' + Math.floor(100 + Math.random() * 900),
  currentRoom: null
};

// 12.1 模式选择面板控制器
const modeSelectOverlay = document.getElementById('mode-select-overlay');
const modeBtnTraining = document.getElementById('mode-btn-training');
const modeBtn1vs1 = document.getElementById('mode-btn-1vs1');
const modeBtnFreeThrow = document.getElementById('mode-btn-freethrow');

if (modeBtnTraining) {
  modeBtnTraining.addEventListener('click', () => {
    freeThrowMode = false;
    resetFreeThrowState();
    netState.mode = 'TRAINING';
    if (modeSelectOverlay) modeSelectOverlay.classList.add('hidden');

    const ftPanel = document.getElementById('freethrow-panel');
    if (ftPanel) ftPanel.classList.add('hidden');
    const ftHints = document.getElementById('freethrow-key-hints');
    if (ftHints) ftHints.classList.add('hidden');
    const defaultHints = document.getElementById('default-key-hints');
    if (defaultHints) defaultHints.classList.remove('hidden');

    const headerPanel = document.getElementById('header-panel');
    if (headerPanel) headerPanel.classList.remove('hidden');
    const scoreboardPanel = document.getElementById('scoreboard-panel');
    if (scoreboardPanel) scoreboardPanel.classList.remove('hidden');
    const controlsContainer = document.querySelector('.controls-container');
    if (controlsContainer) controlsContainer.classList.remove('hidden');
    const matchScorePanel = document.getElementById('match-score-panel');
    if (matchScorePanel) matchScorePanel.classList.add('hidden');

    // 训练模式先弹出球员选择 Modal，选完球星后再正式进入训练场
    openPlayerSelect((playerKey) => {
      selectPlayer(playerKey);
      const switchBtn = document.getElementById('switch-player-btn');
      if (switchBtn) switchBtn.style.display = 'flex';
      showToast('トレーニングモード開始 🏀', true);
    });
  });
}

if (modeBtn1vs1) {
  modeBtn1vs1.addEventListener('click', () => {
    freeThrowMode = false;
    resetFreeThrowState();
    netState.mode = '1VS1';
    if (modeSelectOverlay) modeSelectOverlay.classList.add('hidden');

    const ftPanel = document.getElementById('freethrow-panel');
    if (ftPanel) ftPanel.classList.add('hidden');
    const ftHints = document.getElementById('freethrow-key-hints');
    if (ftHints) ftHints.classList.add('hidden');
    const defaultHints = document.getElementById('default-key-hints');
    if (defaultHints) defaultHints.classList.remove('hidden');

    const headerPanel = document.getElementById('header-panel');
    if (headerPanel) headerPanel.classList.add('hidden');
    const scoreboardPanel = document.getElementById('scoreboard-panel');
    if (scoreboardPanel) scoreboardPanel.classList.add('hidden');
    const controlsContainer = document.querySelector('.controls-container');
    if (controlsContainer) controlsContainer.classList.add('hidden');

    const switchBtn = document.getElementById('switch-player-btn');
    if (switchBtn) switchBtn.style.display = 'none';
    initOnlineWebSocket();
  });
}

if (modeBtnFreeThrow) {
  modeBtnFreeThrow.addEventListener('click', () => {
    netState.mode = 'FREE_THROW';
    freeThrowMode = true;
    if (modeSelectOverlay) modeSelectOverlay.classList.add('hidden');

    const headerPanel = document.getElementById('header-panel');
    if (headerPanel) headerPanel.classList.add('hidden');
    const scoreboardPanel = document.getElementById('scoreboard-panel');
    if (scoreboardPanel) scoreboardPanel.classList.add('hidden');
    const matchScorePanel = document.getElementById('match-score-panel');
    if (matchScorePanel) matchScorePanel.classList.add('hidden');
    const switchBtn = document.getElementById('switch-player-btn');
    if (switchBtn) switchBtn.style.display = 'none';

    // 罚球模式先弹出球员选择 Modal，选完球星后正式进入罚球场地
    openPlayerSelect((playerKey) => {
      startFreeThrowGameWithPlayer(playerKey);
    }, () => {
      if (freeThrowMode && !freeThrowState.active) {
        exitFreeThrowMode();
      }
    });
  });
}

// ── Free Throw Mode Controllers & Helpers ──
function updateFreeThrowUI() {
  const shotTextEl = document.getElementById('freethrow-shot-text');
  const madeTextEl = document.getElementById('freethrow-made-text');
  if (shotTextEl) {
    shotTextEl.textContent = `${freeThrowState.currentShot} / ${freeThrowState.totalShots} 投目`;
  }
  if (madeTextEl) {
    madeTextEl.textContent = `成功：${freeThrowState.madeShots}`;
  }
}

function startFreeThrowGameWithPlayer(playerKey) {
  selectPlayer(playerKey);

  // 罚球模式中 confidence 始终为 1.0
  if (currentPlayer && currentPlayer.mentality) {
    currentPlayer.mentality.confidence = 1.0;
  }

  // 摄像机位于球员身后，正对篮筐，能看到球员完整身体，禁止左右旋转与平移，保留滚轮缩放
  camera.position.copy(FREE_THROW_CAM_POS);
  controls.target.copy(FREE_THROW_CAM_TARGET);
  controls.enableRotate = false;
  controls.enablePan = false;
  controls.enableZoom = true;
  controls.minDistance = 2.0;
  controls.maxDistance = 14.0;
  controls.update();

  // 隐藏无关 UI
  const headerPanel = document.getElementById('header-panel');
  if (headerPanel) headerPanel.classList.add('hidden');
  const scoreboardPanel = document.getElementById('scoreboard-panel');
  if (scoreboardPanel) scoreboardPanel.classList.add('hidden');
  const matchScorePanel = document.getElementById('match-score-panel');
  if (matchScorePanel) matchScorePanel.classList.add('hidden');
  const switchBtn = document.getElementById('switch-player-btn');
  if (switchBtn) switchBtn.style.display = 'none';

  // 显示罚球状态 UI 面板与专用按键提示
  const ftPanel = document.getElementById('freethrow-panel');
  if (ftPanel) ftPanel.classList.remove('hidden');

  const defaultHints = document.getElementById('default-key-hints');
  if (defaultHints) defaultHints.classList.add('hidden');
  const ftHints = document.getElementById('freethrow-key-hints');
  if (ftHints) ftHints.classList.remove('hidden');
  const controlsContainer = document.querySelector('.controls-container');
  if (controlsContainer) controlsContainer.classList.remove('hidden');

  // 初始化罚球状态
  freeThrowState.active = true;
  freeThrowState.totalShots = 5;
  freeThrowState.currentShot = 1;
  freeThrowState.madeShots = 0;
  freeThrowState.shotInProgress = false;
  freeThrowState.shotResolved = false;
  freeThrowState.isFinished = false;

  resetFreeThrowBall();
  updateFreeThrowUI();
  showToast('フリースローモード開始 🎯', true);
}

function handleFreeThrowShotEnd(isGoal) {
  if (!freeThrowState.active || freeThrowState.shotResolved) return;
  freeThrowState.shotResolved = true;
  if (freeThrowState.timeoutTimer) {
    clearTimeout(freeThrowState.timeoutTimer);
    freeThrowState.timeoutTimer = null;
  }

  if (isGoal) {
    freeThrowState.madeShots++;
  }

  updateFreeThrowUI();

  // 延迟 850ms 让球触地反弹视觉自然呈现，随后进入下一球或结束
  setTimeout(() => {
    if (!freeThrowState.active) return;
    if (freeThrowState.currentShot >= freeThrowState.totalShots) {
      finishFreeThrowGame();
    } else {
      freeThrowState.currentShot++;
      resetFreeThrowBall();
      updateFreeThrowUI();
    }
  }, 850);
}

function resetFreeThrowBall() {
  ballPhysics.active = false;
  ballPhysics.velocity.set(0, 0, 0);
  hasCapturedLastPos = false;

  playerGroup.position.copy(FREE_THROW_PLAYER_POS);
  turnToFaceHoop();
  resetPlayerPose(localPlayerController);

  const p0 = new THREE.Vector3();
  localPlayerController.ballSocket.getWorldPosition(p0);
  ball.position.copy(p0);

  isShooting = false;
  isCharging = false;
  isReleased = false;
  isAirDriftAllowed = false;
  hasBall = true;
  hasDBeenReleased = true;
  disableActionButtons(false);

  freeThrowState.shotInProgress = false;
  freeThrowState.shotResolved = false;
}

function finishFreeThrowGame() {
  freeThrowState.isFinished = true;
  isShooting = false;
  disableActionButtons(true);

  let rankTitle = 'RESULT';
  if (freeThrowState.madeShots === 5) {
    rankTitle = 'EXCELLENT';
  } else if (freeThrowState.madeShots === 4) {
    rankTitle = 'GREAT';
  } else if (freeThrowState.madeShots === 3) {
    rankTitle = 'NICE';
  }

  const scoreText = `${freeThrowState.madeShots} / ${freeThrowState.totalShots}`;
  showFreeThrowResultModal(rankTitle, scoreText);
}

function showFreeThrowResultModal(rankTitle, scoreText) {
  const overlay = document.getElementById('freethrow-result-overlay');
  const titleEl = document.getElementById('freethrow-result-title');
  const scoreEl = document.getElementById('freethrow-result-score');
  if (titleEl) titleEl.textContent = rankTitle;
  if (scoreEl) scoreEl.textContent = scoreText;
  if (overlay) overlay.classList.remove('hidden');
}

function hideFreeThrowResultModal() {
  const overlay = document.getElementById('freethrow-result-overlay');
  if (overlay) overlay.classList.add('hidden');
}

function resetFreeThrowState() {
  if (freeThrowState.timeoutTimer) {
    clearTimeout(freeThrowState.timeoutTimer);
    freeThrowState.timeoutTimer = null;
  }
  freeThrowState.active = false;
  freeThrowState.currentShot = 1;
  freeThrowState.madeShots = 0;
  freeThrowState.shotInProgress = false;
  freeThrowState.shotResolved = false;
  freeThrowState.isFinished = false;
}

function exitFreeThrowMode() {
  freeThrowMode = false;
  resetFreeThrowState();

  // 恢复相机和 OrbitControls
  controls.enableRotate = true;
  controls.enablePan = true;
  controls.enableZoom = true;
  controls.minDistance = 0;
  controls.maxDistance = Infinity;
  controls.target.copy(cameraViews[0].target);
  camera.position.copy(cameraViews[0].pos);
  controls.update();

  // 隐藏罚球专用 UI，恢复通用按键提示
  const ftPanel = document.getElementById('freethrow-panel');
  if (ftPanel) ftPanel.classList.add('hidden');
  const ftHints = document.getElementById('freethrow-key-hints');
  if (ftHints) ftHints.classList.add('hidden');
  const defaultHints = document.getElementById('default-key-hints');
  if (defaultHints) defaultHints.classList.remove('hidden');

  // 返回 Mode 选择页面
  if (modeSelectOverlay) modeSelectOverlay.classList.remove('hidden');

  // 恢复球员位置
  playerGroup.position.set(0, 0, -2.0);
  turnToFaceHoop();
  resetPlayerPose(localPlayerController);
}

// 绑定 Free Throw 结算 Modal 按钮
const btnFreeThrowRetry = document.getElementById('btn-freethrow-retry');
const btnFreeThrowBack = document.getElementById('btn-freethrow-back');

if (btnFreeThrowRetry) {
  btnFreeThrowRetry.addEventListener('click', () => {
    hideFreeThrowResultModal();
    resetFreeThrowState();
    openPlayerSelect((playerKey) => {
      startFreeThrowGameWithPlayer(playerKey);
    }, () => {
      exitFreeThrowMode();
    });
  });
}

if (btnFreeThrowBack) {
  btnFreeThrowBack.addEventListener('click', () => {
    hideFreeThrowResultModal();
    exitFreeThrowMode();
  });
}

// 12.2 WebSocket 网络管理器
function initOnlineWebSocket() {
  const lobbyOverlay = document.getElementById('lobby-overlay');
  if (lobbyOverlay) lobbyOverlay.classList.remove('hidden');

  if (netState.ws && netState.ws.readyState === WebSocket.OPEN) {
    netState.ws.send(JSON.stringify({ type: 'JOIN_LOBBY' }));
    return;
  }

  try {
    netState.ws = new WebSocket('ws://localhost:3000');

    netState.ws.onopen = () => {
      console.log('📡 Connected to 1VS1 WebSocket Server');
      netState.ws.send(JSON.stringify({ type: 'JOIN_LOBBY' }));
    };

    netState.ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        handleServerMessage(data);
      } catch (err) {
        console.error('WS client message parse error:', err);
      }
    };

    netState.ws.onclose = () => {
      console.warn('⚠️ WebSocket Disconnected');
      showToast('サーバーとの接続が切断されました', false);
    };

    netState.ws.onerror = (err) => {
      console.error('WebSocket Error:', err);
      showToast('1VS1 サーバー (ws://localhost:3000) への接続に失敗しました', false);
    };
  } catch (e) {
    console.error('WebSocket init exception:', e);
  }
}

// 12.3 服务器消息分发
function handleServerMessage(data) {
  switch (data.type) {
    case 'LOBBY_STATE': {
      renderLobbyRooms(data.rooms);
      break;
    }

    case 'ROOM_JOINED': {
      netState.inOnlineRoom = true;
      netState.mySlot = data.slot;
      netState.currentRoom = data.room;

      const lobbyOverlay = document.getElementById('lobby-overlay');
      const roomOverlay = document.getElementById('room-overlay');

      if (lobbyOverlay) lobbyOverlay.classList.add('hidden');
      if (roomOverlay) roomOverlay.classList.remove('hidden');

      renderRoomState(data.room);
      showToast(`部屋 ${data.roomId} に参加しました (${data.slot === 'player1' ? 'Player 1' : 'Player 2'})`, true);
      break;
    }

    case 'ROOM_STATE': {
      netState.currentRoom = data.room;
      renderRoomState(data.room);
      break;
    }

    case 'GAME_STARTING': {
      const countdownOverlay = document.getElementById('countdown-overlay');
      if (countdownOverlay) countdownOverlay.classList.remove('hidden');
      break;
    }

    case 'COUNTDOWN_TICK': {
      const numEl = document.getElementById('countdown-number');
      const subEl = document.getElementById('countdown-subtitle');
      if (numEl) numEl.innerText = data.count;
      if (subEl) subEl.innerText = 'MATCH STARTING...';
      break;
    }

    case 'COUNTDOWN_CANCELLED': {
      const countdownOverlay = document.getElementById('countdown-overlay');
      if (countdownOverlay) countdownOverlay.classList.add('hidden');
      showToast('カウントダウンがキャンセルされました', false);
      break;
    }

    case 'GAME_START': {
      const numEl = document.getElementById('countdown-number');
      const subEl = document.getElementById('countdown-subtitle');
      if (numEl) numEl.innerText = 'START!';
      if (subEl) subEl.innerText = '1VS1 MATCH IN PROGRESS';

      console.log('===========================================');
      console.log('🏀 [1VS1 GAME START] BOTH PLAYERS READY & COUNTDOWN FINISHED!');
      console.log('===========================================');

      onlineMatchState.ballOwner = data.ballOwner || 'player1';
      onlineMatchState.ballAuthority = data.ballAuthority || 'player1';
      hasBall = (onlineMatchState.ballOwner === netState.mySlot);

      setTimeout(() => {
        start1VS1MatchScene();
      }, 1000);
      break;
    }

    case 'BALL_OWNER_CHANGED': {
      onlineMatchState.ballOwner = data.ballOwner;
      if (data.ballAuthority) {
        onlineMatchState.ballAuthority = data.ballAuthority;
      }
      hasBall = (onlineMatchState.ballOwner === netState.mySlot);
      if (hasBall && data.pickerSlot === netState.mySlot) {
        showToast('ボールを獲得しました！ (YOUR POSSESSION) 🏀', true);
      }
      break;
    }

    case 'SHOT_CHARGE_START': {
      if (onlineMatchState.active && onlineMatchState.remotePlayerGroup) {
        handleRemoteShotChargeStart();
      }
      break;
    }

    case 'SHOT_RELEASE': {
      if (onlineMatchState.active && data.shotData) {
        handleRemoteShotRelease(data.shotData);
      }
      break;
    }

    case 'PLAYER_STATE': {
      if (onlineMatchState.active && data.position) {
        onlineMatchState.remoteTargetPos.set(data.position.x, data.position.y, data.position.z);
        if (typeof data.rotationY === 'number') {
          onlineMatchState.remoteTargetRotY = data.rotationY;
        }
      }
      break;
    }

    case 'PLAYER_ACTION': {
      if (onlineMatchState.active && data.action && onlineMatchState.remotePlayerModelObj) {
        const rModel = onlineMatchState.remotePlayerModelObj;
        if (data.action === 'STEAL') playStealAnimation(rModel);
        else if (data.action === 'BLOCK') playBlockAnimation(rModel);
        else if (data.action === 'LAYUP') playDriveSkillAnimation(rModel, false);
        else if (data.action === 'DUNK') playDriveSkillAnimation(rModel, true);
        else if (data.action === 'DRIBBLE_CROSSOVER') playCrossoverAnimation(rModel);
      }
      break;
    }

    case 'BALL_STATE': {
      if (onlineMatchState.active && data.ball && data.ball.position) {
        onlineMatchState.remoteBallTargetPos.set(data.ball.position.x, data.ball.position.y, data.ball.position.z);
      }
      break;
    }

    case 'SCORE_UPDATE': {
      if (data.score) {
        const elP1 = document.getElementById('match-score-p1');
        const elP2 = document.getElementById('match-score-p2');
        if (elP1) elP1.innerText = data.score.player1 || 0;
        if (elP2) elP2.innerText = data.score.player2 || 0;
        showToast(`得点！ (${data.scorerSlot === 'player1' ? 'Player 1' : 'Player 2'} +${data.pointsScored}点) 🏀`, true);
      }
      break;
    }

    case 'GAME_OVER': {
      triggerGameOverUI(data);
      break;
    }

    case 'ROOM_LEFT': {
      netState.inOnlineRoom = false;
      netState.mySlot = null;
      netState.mySlotReady = false;
      netState.currentRoom = null;

      const lobbyOverlay = document.getElementById('lobby-overlay');
      const roomOverlay = document.getElementById('room-overlay');

      if (roomOverlay) roomOverlay.classList.add('hidden');
      if (lobbyOverlay) lobbyOverlay.classList.remove('hidden');
      break;
    }

    case 'ERROR': {
      showToast(data.message, false);
      break;
    }
  }
}

// 12.4 渲染 Lobby 房间列表 (4 个房间桌卡)
function renderLobbyRooms(rooms) {
  const container = document.getElementById('lobby-rooms-grid');
  if (!container || !rooms) return;

  container.innerHTML = '';

  rooms.forEach(room => {
    const card = document.createElement('div');
    const isPlaying = room.status === 'playing';
    card.className = `lobby-room-card ${isPlaying ? 'playing' : ''}`;

    let p1Count = room.player1 ? 1 : 0;
    let p2Count = room.player2 ? 1 : 0;
    let totalCount = p1Count + p2Count;

    // Slot 1
    const p1Name = room.player1 ? room.player1.name : '[ 空位 ]';
    const p1Tag = room.player1 ? (room.player1.ready ? 'READY' : 'WAITING') : '';
    const p1TagClass = room.player1 ? (room.player1.ready ? 'ready' : 'waiting') : '';

    // Slot 2
    const p2Name = room.player2 ? room.player2.name : '[ 空位 ]';
    const p2Tag = room.player2 ? (room.player2.ready ? 'READY' : 'WAITING') : '';
    const p2TagClass = room.player2 ? (room.player2.ready ? 'ready' : 'waiting') : '';

    card.innerHTML = `
      <div class="room-card-header">
        <div class="room-card-title">${room.name}</div>
        <div class="room-card-count">${totalCount}/2</div>
      </div>
      <div class="room-card-stage">
        <div class="room-mini-slot">
          <div class="mini-slot-avatar ${room.player1 ? 'active' : ''}">${room.player1 ? 'P1' : '+'}</div>
          <div class="mini-slot-name">${p1Name}</div>
          ${p1Tag ? `<div class="mini-slot-tag ${p1TagClass}">${p1Tag}</div>` : `<button class="btn-join-slot" data-room="${room.id}">参加</button>`}
        </div>

        <div class="room-mini-court">
          <span class="mini-hoop-icon">🏀</span>
        </div>

        <div class="room-mini-slot">
          <div class="mini-slot-avatar ${room.player2 ? 'active' : ''}">${room.player2 ? 'P2' : '+'}</div>
          <div class="mini-slot-name">${p2Name}</div>
          ${p2Tag ? `<div class="mini-slot-tag ${p2TagClass}">${p2Tag}</div>` : `<button class="btn-join-slot" data-room="${room.id}">参加</button>`}
        </div>
      </div>
    `;

    container.appendChild(card);
  });

  // 绑定所有「参加」按钮事件
  container.querySelectorAll('.btn-join-slot').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const rId = btn.getAttribute('data-room');
      if (rId && netState.ws) {
        netState.ws.send(JSON.stringify({
          type: 'JOIN_ROOM',
          roomId: rId,
          playerName: netState.playerName
        }));
      }
    });
  });
}

// 12.5 渲染 Room 房间对战准备状态
function renderRoomState(room) {
  if (!room) return;

  const roomTitle = document.getElementById('room-title');
  if (roomTitle) roomTitle.innerText = room.name;

  const slotP1 = document.getElementById('room-slot-p1');
  const p1Name = document.getElementById('p1-name');
  const p1Star = document.getElementById('p1-star');
  const p1Status = document.getElementById('p1-status-tag');
  const p1Jersey = document.getElementById('p1-avatar-jersey');

  const slotP2 = document.getElementById('room-slot-p2');
  const p2Name = document.getElementById('p2-name');
  const p2Star = document.getElementById('p2-star');
  const p2Status = document.getElementById('p2-status-tag');
  const p2Jersey = document.getElementById('p2-avatar-jersey');

  // Player 1 Slot
  if (room.player1) {
    if (p1Name) p1Name.innerText = room.player1.name;
    if (p1Star) p1Star.innerHTML = `使用球星: <span>${room.player1.selectedPlayerName || '未選択'}</span>`;
    if (p1Status) {
      p1Status.innerText = room.player1.ready ? 'READY' : 'WAITING';
      p1Status.className = `status-tag ${room.player1.ready ? 'ready' : 'waiting'}`;
    }
    if (slotP1) {
      if (room.player1.ready) slotP1.classList.add('ready');
      else slotP1.classList.remove('ready');
    }
    if (p1Jersey) p1Jersey.innerText = room.player1.selectedPlayerKey ? 'P1' : '?';
  } else {
    if (p1Name) p1Name.innerText = 'WAITING FOR PLAYER';
    if (p1Star) p1Star.innerHTML = `使用球星: <span>未選択</span>`;
    if (p1Status) {
      p1Status.innerText = 'WAITING';
      p1Status.className = 'status-tag waiting';
    }
    if (slotP1) slotP1.classList.remove('ready');
    if (p1Jersey) p1Jersey.innerText = '--';
  }

  // Player 2 Slot
  if (room.player2) {
    if (p2Name) p2Name.innerText = room.player2.name;
    if (p2Star) p2Star.innerHTML = `使用球星: <span>${room.player2.selectedPlayerName || '未選択'}</span>`;
    if (p2Status) {
      p2Status.innerText = room.player2.ready ? 'READY' : 'WAITING';
      p2Status.className = `status-tag ${room.player2.ready ? 'ready' : 'waiting'}`;
    }
    if (slotP2) {
      if (room.player2.ready) slotP2.classList.add('ready');
      else slotP2.classList.remove('ready');
    }
    if (p2Jersey) p2Jersey.innerText = room.player2.selectedPlayerKey ? 'P2' : '?';
  } else {
    if (p2Name) p2Name.innerText = 'WAITING FOR PLAYER';
    if (p2Star) p2Star.innerHTML = `使用球星: <span>未選択</span>`;
    if (p2Status) {
      p2Status.innerText = 'WAITING';
      p2Status.className = 'status-tag waiting';
    }
    if (slotP2) slotP2.classList.remove('ready');
    if (p2Jersey) p2Jersey.innerText = '--';
  }

  // 更新本端 Ready / 选球星 按钮联动状态
  let myPlayerObj = null;
  if (netState.mySlot === 'player1') myPlayerObj = room.player1;
  if (netState.mySlot === 'player2') myPlayerObj = room.player2;

  const btnReady = document.getElementById('btn-room-ready');
  const btnSelect = document.getElementById('btn-room-select-player');

  if (myPlayerObj) {
    netState.mySlotReady = !!myPlayerObj.ready;

    // 是否已选择球星
    const hasSelectedStar = !!myPlayerObj.selectedPlayerKey;

    if (btnReady) {
      if (!hasSelectedStar) {
        btnReady.disabled = true;
        btnReady.innerText = 'READY (球星未選択)';
        btnReady.className = 'btn-action ready';
      } else {
        btnReady.disabled = false;
        if (myPlayerObj.ready) {
          btnReady.innerText = 'READY 解除';
          btnReady.className = 'btn-action ready active';
        } else {
          btnReady.innerText = 'READY';
          btnReady.className = 'btn-action ready';
        }
      }
    }

    if (btnSelect) {
      if (myPlayerObj.ready) {
        btnSelect.style.opacity = '0.5';
        btnSelect.innerText = '球星 (READY中不可变)';
      } else {
        btnSelect.style.opacity = '1.0';
        btnSelect.innerText = '選手を選択';
      }
    }
  }
}

// 12.6 Room 界面按钮事件绑定
const btnLobbyBack = document.getElementById('btn-lobby-back');
if (btnLobbyBack) {
  btnLobbyBack.addEventListener('click', () => {
    const lobbyOverlay = document.getElementById('lobby-overlay');
    if (lobbyOverlay) lobbyOverlay.classList.add('hidden');
    if (modeSelectOverlay) modeSelectOverlay.classList.remove('hidden');
    const switchBtn = document.getElementById('switch-player-btn');
    if (switchBtn) switchBtn.style.display = 'none';
  });
}

const btnRoomLeave = document.getElementById('btn-room-leave');
if (btnRoomLeave) {
  btnRoomLeave.addEventListener('click', () => {
    if (netState.ws && netState.ws.readyState === WebSocket.OPEN) {
      netState.ws.send(JSON.stringify({ type: 'LEAVE_ROOM' }));
    }
  });
}

const btnRoomSelectPlayer = document.getElementById('btn-room-select-player');
if (btnRoomSelectPlayer) {
  btnRoomSelectPlayer.addEventListener('click', () => {
    if (netState.mySlotReady) {
      showToast('Ready 状態では球星を変更できません。Ready を解除してください。', false);
      return;
    }
    openPlayerSelect((playerKey) => {
      selectPlayer(playerKey);
    });
  });
}

const btnRoomReady = document.getElementById('btn-room-ready');
if (btnRoomReady) {
  btnRoomReady.addEventListener('click', () => {
    if (netState.ws && netState.ws.readyState === WebSocket.OPEN) {
      const nextReadyState = !netState.mySlotReady;
      netState.ws.send(JSON.stringify({
        type: 'SET_READY',
        ready: nextReadyState
      }));
    }
  });
}

// ----------------------------------------------------
// 13. 1VS1 MATCH REALTIME SYNC & DUAL PLAYER BUILDER
// ----------------------------------------------------

// 复用 3D 球员生成器 (支持为 Local / Remote 独立生成包含数据贴图与身高的 Mesh Group)
function createPlayerModel(playerKey) {
  const pData = getPlayerInstance(playerKey);
  const pGroup = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc89664, roughness: 0.65 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 });
  const pJerseyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.35,
    map: createJerseyTexture(pData.info.number, pData.info.jerseyColor)
  });
  const pTrimMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.3 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });

  const leftHip = new THREE.Group(); leftHip.position.set(-0.10, 0.85, 0);
  const leftThigh = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.40, 16), skinMat);
  leftThigh.position.set(0, -0.20, 0); leftHip.add(leftThigh);
  const leftKnee = new THREE.Group(); leftKnee.position.set(0, -0.40, 0);
  const leftShin = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.040, 0.42, 16), skinMat);
  leftShin.position.set(0, -0.21, 0); leftKnee.add(leftShin);
  leftHip.add(leftKnee); pGroup.add(leftHip);

  const rightHip = new THREE.Group(); rightHip.position.set(0.10, 0.85, 0);
  const rightThigh = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.40, 16), skinMat);
  rightThigh.position.set(0, -0.20, 0); rightHip.add(rightThigh);
  const rightKnee = new THREE.Group(); rightKnee.position.set(0, -0.40, 0);
  const rightShin = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.040, 0.42, 16), skinMat);
  rightShin.position.set(0, -0.21, 0); rightHip.add(rightShin);
  rightHip.add(rightKnee); pGroup.add(rightHip);

  const upperBody = new THREE.Group(); upperBody.position.set(0, 0.85, 0);
  const torsoGroup = new THREE.Group(); torsoGroup.position.set(0, 0.33, 0);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.62, 16), pJerseyMat); torsoGroup.add(torso);
  const trimLeft = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.22), pTrimMat); trimLeft.position.set(-0.15, 0.20, 0);
  const trimRight = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.22), pTrimMat); trimRight.position.set(0.15, 0.20, 0);
  torsoGroup.add(trimLeft, trimRight); upperBody.add(torsoGroup);

  const headGroup = new THREE.Group(); headGroup.position.set(0, 0.77, 0);
  const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 1), skinMat);
  const hairVolume = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.055, 0.175), hairMat); hairVolume.position.set(0, 0.075, -0.01);
  const headband = new THREE.Mesh(new THREE.CylinderGeometry(0.114, 0.114, 0.032, 12), pTrimMat); headband.position.set(0, 0.04, 0);
  headGroup.add(head, hairVolume, headband); upperBody.add(headGroup);

  const rightShoulder = new THREE.Group(); rightShoulder.position.set(0.16, 0.59, 0);
  const rightUpperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.35, 16), sleeveMat); rightUpperArm.position.set(0, -0.16, 0.04);
  rightShoulder.add(rightUpperArm);
  const rightElbow = new THREE.Group(); rightElbow.position.set(0, -0.35, 0.08);
  const rightForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.030, 0.35, 16), skinMat); rightForearm.position.set(0, -0.16, 0.04);
  rightElbow.add(rightForearm); rightShoulder.add(rightElbow); upperBody.add(rightShoulder);

  const leftShoulder = new THREE.Group(); leftShoulder.position.set(-0.16, 0.59, 0);
  const leftUpperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.35, 16), skinMat); leftUpperArm.position.set(0, -0.16, 0.04);
  leftShoulder.add(leftUpperArm);
  const leftElbow = new THREE.Group(); leftElbow.position.set(0, -0.35, 0.08);
  const leftForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.030, 0.35, 16), skinMat); leftForearm.position.set(0, -0.16, 0.04);
  leftElbow.add(leftForearm); leftShoulder.add(leftElbow); upperBody.add(leftShoulder);

  pGroup.add(upperBody);

  const scaleFactor = (pData.body.height || 180) / 180;
  pGroup.scale.set(scaleFactor, scaleFactor, scaleFactor);

  return {
    group: pGroup,
    jerseyMat: pJerseyMat,
    data: pData
  };
}

// 50ms 频率限制定时发包
function sendLocalMatchState() {
  if (!onlineMatchState.active || !netState.ws || netState.ws.readyState !== WebSocket.OPEN) return;

  const pos = playerGroup.position;
  const rotY = playerGroup.rotation.y;

  netState.ws.send(JSON.stringify({
    type: 'PLAYER_STATE',
    position: { x: parseFloat(pos.x.toFixed(3)), y: parseFloat(pos.y.toFixed(3)), z: parseFloat(pos.z.toFixed(3)) },
    rotationY: parseFloat(rotY.toFixed(3))
  }));

  // 只要本地客户端掌控球权计算与广播权 (ballAuthority === mySlot)，就持续发包，确保飞翔/砸框/地滚物理全量同步！
  if (onlineMatchState.ballAuthority === netState.mySlot) {
    const bPos = ball.position;
    netState.ws.send(JSON.stringify({
      type: 'BALL_STATE',
      ball: {
        position: { x: parseFloat(bPos.x.toFixed(3)), y: parseFloat(bPos.y.toFixed(3)), z: parseFloat(bPos.z.toFixed(3)) },
        hasBall: hasBall
      }
    }));
  }
}

// 统一的动画姿势复位
function resetPlayerPose(pModel) {
  if (!pModel) return;

  const group = pModel.group || pModel;
  group.position.y = 0;

  if (pModel.upperBody) {
    gsap.killTweensOf(pModel.upperBody.position);
    gsap.killTweensOf(pModel.upperBody.rotation);
    pModel.upperBody.position.set(0, 0.85, 0);
    pModel.upperBody.rotation.set(0, 0, 0);
  }

  if (pModel.rightShoulder) { gsap.killTweensOf(pModel.rightShoulder.rotation); pModel.rightShoulder.rotation.set(0, 0, 0); }
  if (pModel.leftShoulder) { gsap.killTweensOf(pModel.leftShoulder.rotation); pModel.leftShoulder.rotation.set(0, 0, 0); }
  if (pModel.rightElbow) { gsap.killTweensOf(pModel.rightElbow.rotation); pModel.rightElbow.rotation.set(0, 0, 0); }
  if (pModel.leftElbow) { gsap.killTweensOf(pModel.leftElbow.rotation); pModel.leftElbow.rotation.set(0, 0, 0); }

  if (pModel.rightHip) { gsap.killTweensOf(pModel.rightHip.rotation); pModel.rightHip.rotation.set(0, 0, 0); }
  if (pModel.leftHip) { gsap.killTweensOf(pModel.leftHip.rotation); pModel.leftHip.rotation.set(0, 0, 0); }
  if (pModel.rightKnee) { gsap.killTweensOf(pModel.rightKnee.rotation); pModel.rightKnee.rotation.set(0, 0, 0); }
  if (pModel.leftKnee) { gsap.killTweensOf(pModel.leftKnee.rotation); pModel.leftKnee.rotation.set(0, 0, 0); }
}

// 开启 1VS1 实况比赛场景
function start1VS1MatchScene() {
  const countdownOverlay = document.getElementById('countdown-overlay');
  const roomOverlay = document.getElementById('room-overlay');
  if (countdownOverlay) countdownOverlay.classList.add('hidden');
  if (roomOverlay) roomOverlay.classList.add('hidden');

  const headerPanel = document.getElementById('header-panel');
  if (headerPanel) headerPanel.classList.add('hidden');
  const scoreboardPanel = document.getElementById('scoreboard-panel');
  if (scoreboardPanel) scoreboardPanel.classList.add('hidden');
  const switchPlayerBtn = document.getElementById('switch-player-btn');
  if (switchPlayerBtn) switchPlayerBtn.style.display = 'none';
  const controlsContainer = document.querySelector('.controls-container');
  if (controlsContainer) controlsContainer.classList.add('hidden');
  const matchScorePanel = document.getElementById('match-score-panel');
  if (matchScorePanel) matchScorePanel.classList.remove('hidden');

  onlineMatchState.active = true;
  onlineMatchState.localSlot = netState.mySlot;
  onlineMatchState.opponentSlot = (netState.mySlot === 'player1') ? 'player2' : 'player1';

  // 根据当前 ballOwner 更新本端持球状态
  hasBall = (onlineMatchState.ballOwner === netState.mySlot);

  const room = netState.currentRoom || {};
  const p1Data = room.player1 || {};
  const p2Data = room.player2 || {};

  const p1Key = p1Data.selectedPlayerKey || 'curry';
  const p2Key = p2Data.selectedPlayerKey || 'lebron';

  const p1Instance = getPlayerInstance(p1Key);
  const p2Instance = getPlayerInstance(p2Key);

  const elP1Name = document.getElementById('match-p1-name');
  const elP1Star = document.getElementById('match-p1-star');
  const elP2Name = document.getElementById('match-p2-name');
  const elP2Star = document.getElementById('match-p2-star');
  const elScoreP1 = document.getElementById('match-score-p1');
  const elScoreP2 = document.getElementById('match-score-p2');

  if (elP1Name) elP1Name.innerText = p1Data.name || 'Player 1';
  if (elP1Star) elP1Star.innerText = `${p1Instance.info.name} (#${p1Instance.info.number})`;
  if (elP2Name) elP2Name.innerText = p2Data.name || 'Player 2';
  if (elP2Star) elP2Star.innerText = `${p2Instance.info.name} (#${p2Instance.info.number})`;
  if (elScoreP1) elScoreP1.innerText = '0';
  if (elScoreP2) elScoreP2.innerText = '0';

  // 本地球员加载
  const myKey = (netState.mySlot === 'player1') ? p1Key : p2Key;
  selectPlayer(myKey);

  // Spawn 出生位置: P1 (-2.0, -1.5), P2 (2.0, -1.5)
  if (netState.mySlot === 'player1') {
    playerGroup.position.set(-2.0, 0, -1.5);
    onlineMatchState.remoteTargetPos.set(2.0, 0, -1.5);
  } else {
    playerGroup.position.set(2.0, 0, -1.5);
    onlineMatchState.remoteTargetPos.set(-2.0, 0, -1.5);
  }
  playerGroup.rotation.y = 0;

  // 对方 Remote Player 生成
  if (onlineMatchState.remotePlayerGroup) {
    scene.remove(onlineMatchState.remotePlayerGroup);
  }
  const oppKey = (netState.mySlot === 'player1') ? p2Key : p1Key;
  const oppModelObj = createPlayerController(oppKey);
  onlineMatchState.remotePlayerModelObj = oppModelObj;
  onlineMatchState.remotePlayerGroup = oppModelObj.group;
  onlineMatchState.remotePlayerGroup.position.copy(onlineMatchState.remoteTargetPos);
  scene.add(onlineMatchState.remotePlayerGroup);

  // 启动 50ms 频率同步定时器
  if (onlineMatchState.syncTimer) clearInterval(onlineMatchState.syncTimer);
  onlineMatchState.syncTimer = setInterval(sendLocalMatchState, 50);

  showToast('1VS1 MATCH START! 先に21点取得した方が勝利！ 🏀', true);
}

function playCrossoverAnimation(playerCtrl) {
  if (!playerCtrl || !playerCtrl.group) return;
  const pModel = playerCtrl;
  const isLocal = (playerCtrl === localPlayerController);

  if (isLocal) {
    if (!hasBall || isShooting || isDribbleSkillActive) return;
    activeDribbleHand = (activeDribbleHand === 'right') ? 'left' : 'right';
    isDribbleSkillActive = true;
    showToast('クロスオーバー (Crossover)！ ⚡', true);
  }

  const upperBody = pModel.upperBody;
  const comboTl = gsap.timeline({
    onComplete: () => {
      resetPlayerPose(pModel);
      if (isLocal) isDribbleSkillActive = false;
    }
  });

  if (upperBody) {
    comboTl.to(upperBody.rotation, { z: 0.35, x: 0.28, duration: 0.18, ease: "power2.out" });
    comboTl.to(upperBody.rotation, { z: -0.35, x: 0.28, duration: 0.22, ease: "power2.out" }, 0.18);
  }
}

// 处理远程玩家起跳蓄力 (同构动画引擎)
function handleRemoteShotChargeStart() {
  if (!onlineMatchState.remotePlayerModelObj) return;
  onlineMatchState.remoteChargeStartTime = performance.now();
  startShotChargeAnimation(onlineMatchState.remotePlayerModelObj);
}

// 处理远程玩家投篮释放 (同构动画引擎)
function handleRemoteShotRelease(shotData) {
  if (!onlineMatchState.remotePlayerModelObj || !shotData) return;
  const pModel = onlineMatchState.remotePlayerModelObj;

  onlineMatchState.isRemoteShotFlying = true;

  const attackType = shotData.attackType || 'JUMPSHOT';

  // 只有 D 跳投 (JUMPSHOT) 才对 Remote 执行 releaseShotAnimation
  if (attackType === 'JUMPSHOT') {
    releaseShotAnimation(pModel);
  }

  // 路由到对应硬拆分的独立 Trajectory 函数
  if (attackType === 'LAYUP') {
    playLayupTrajectory(ball, shotData, false);
  } else if (attackType === 'DUNK') {
    playDunkTrajectory(ball, shotData, false);
  } else {
    playJumpShotTrajectory(ball, shotData, false);
  }
}

// 1VS1 得分广播安全延迟发包 (确保 3D 进球轨迹、唰网动作完整放完后才广播)
function sendShotMade(is3PT = false) {
  if (netState.mode === '1VS1' && onlineMatchState.active && netState.ws && netState.ws.readyState === WebSocket.OPEN) {
    const pts = is3PT ? 3 : 2;
    netState.ws.send(JSON.stringify({
      type: 'SHOT_MADE',
      points: pts
    }));
  }
}

// ── 1. 跳投 Trajectory 独立函数 (JUMPSHOT: 高弧线，静音穿网，零震动) ──
function playJumpShotTrajectory(ballTargetMesh, shotData, isLocalShot = false) {
  if (!ballTargetMesh || !shotData) return;

  const p0 = new THREE.Vector3(shotData.p0.x, shotData.p0.y, shotData.p0.z);
  const p1 = new THREE.Vector3(shotData.p1.x, shotData.p1.y, shotData.p1.z);
  const target = new THREE.Vector3(shotData.target.x, shotData.target.y, shotData.target.z);

  if (shotData.isGoal) {
    target.set(HOOP_CENTER.x, HOOP_CENTER.y + 0.18, HOOP_CENTER.z + 0.05);
  }

  const duration = shotData.duration || 0.85;
  const animObj = { t: 0 };
  ballTargetMesh.position.copy(p0);

  gsap.to(animObj, {
    t: 1,
    duration: duration,
    ease: "none",
    onUpdate: () => {
      const t = animObj.t;
      const oneMinusT = 1 - t;
      ballTargetMesh.position.x = oneMinusT * oneMinusT * p0.x + 2 * oneMinusT * t * p1.x + t * t * target.x;
      ballTargetMesh.position.y = oneMinusT * oneMinusT * p0.y + 2 * oneMinusT * t * p1.y + t * t * target.y;
      ballTargetMesh.position.z = oneMinusT * oneMinusT * p0.z + 2 * oneMinusT * t * p1.z + t * t * target.z;
      ballTargetMesh.rotation.x -= 0.18;
    },
    onComplete: () => {
      const isAuthority = (netState.mode === 'TRAINING') || (netState.mode === 'FREE_THROW') || (onlineMatchState.ballAuthority === netState.mySlot);
      if (shotData.isGoal) {
        animateNetSwish(); // 静音唰网，零震动
        if (isAuthority) sendShotMade(shotData.is3PT);
      }
      if (isAuthority) {
        if (shotData.isGoal) bounceAfterMake();
        else bounceAfterMiss();
      } else {
        onlineMatchState.isRemoteShotFlying = false;
      }
    }
  });
}

// ── 2. 上篮 Trajectory 独立函数 (LAYUP: 单一贯穿全线，绝对不上弹，不调 bounceAfterMake，零震动) ──
function playLayupTrajectory(ballTargetMesh, shotData, isLocalShot = false) {
  if (!ballTargetMesh || !shotData) return;

  const p0 = new THREE.Vector3(shotData.p0.x, shotData.p0.y, shotData.p0.z);
  const p1 = new THREE.Vector3(shotData.p1.x, shotData.p1.y, shotData.p1.z);
  const isGoal = shotData.isGoal;

  const isAuthority = (netState.mode === 'TRAINING') || (netState.mode === 'FREE_THROW') || (onlineMatchState.ballAuthority === netState.mySlot);
  const layupTl = gsap.timeline({
    onComplete: () => {
      if (isAuthority) {
        handoverToPhysics();
      } else {
        onlineMatchState.isRemoteShotFlying = false;
      }
    }
  });

  ballTargetMesh.position.copy(p0);

  if (shotData.isBankShot && shotData.pBoard) {
    // A. 30% 几率打板折射上篮 (手部 p0 -> 擦板点 pBoard -> 篮圈 Rim -> 穿网 Exit -> 落地)
    const pBoard = new THREE.Vector3(shotData.pBoard.x, shotData.pBoard.y, shotData.pBoard.z);

    // 阶段 1: 手部上升触摸篮板
    layupTl.to(ballTargetMesh.position, {
      x: pBoard.x, y: pBoard.y, z: pBoard.z,
      duration: 0.35,
      ease: "power1.out",
      onUpdate: () => { ballTargetMesh.rotation.x -= 0.15; }
    });

    if (isGoal) {
      // 阶段 2: 篮板折射滑落入 Rim Entry (y=3.13)
      layupTl.to(ballTargetMesh.position, {
        x: HOOP_CENTER.x, y: HOOP_CENTER.y + 0.18, z: HOOP_CENTER.z + 0.05,
        duration: 0.22,
        ease: "power1.in",
        onUpdate: () => { ballTargetMesh.rotation.x -= 0.15; },
        onComplete: () => {
          if (isLocalShot) showToast('鮮やかなバンクシュート！(打板入筐) 🏀✨', true);
          animateNetSwish();
          if (isAuthority) sendShotMade(false);
        }
      });
      // 阶段 3: 柔和下穿篮网 Exit (y=2.57)
      layupTl.to(ballTargetMesh.position, {
        x: HOOP_CENTER.x, y: HOOP_CENTER.y - 0.38, z: HOOP_CENTER.z + 0.08,
        duration: 0.20,
        ease: "none"
      });
      // 阶段 4: 顺势下落触地 (y=0.15) 前滚
      layupTl.to(ballTargetMesh.position, {
        x: HOOP_CENTER.x, y: 0.15, z: HOOP_CENTER.z + 0.45,
        duration: 0.32,
        ease: "power2.in"
      });
    } else {
      // 打铁折射弹出
      layupTl.to(ballTargetMesh.position, {
        x: HOOP_CENTER.x + 0.3, y: 0.15, z: HOOP_CENTER.z + 1.2,
        duration: 0.45,
        ease: "power2.in",
        onComplete: () => {
          if (isLocalShot) showToast('惜しい！レイアップ弾かれました ❌', false);
        }
      });
    }

  } else {
    // B. 70% 柔和空心挑篮 (手部 p0 -> 柔和升弧 Apex 3.28m -> Rim 3.13m -> Net Exit -> 落地)
    const animObj = { t: 0 };
    const targetRim = isGoal ? new THREE.Vector3(HOOP_CENTER.x, HOOP_CENTER.y + 0.18, HOOP_CENTER.z + 0.05) : new THREE.Vector3(HOOP_CENTER.x, HOOP_CENTER.y + 0.35, HOOP_CENTER.z + 0.15);

    layupTl.to(animObj, {
      t: 1,
      duration: 0.52,
      ease: "power1.out",
      onUpdate: () => {
        const t = animObj.t;
        const oneMinusT = 1 - t;
        ballTargetMesh.position.x = oneMinusT * oneMinusT * p0.x + 2 * oneMinusT * t * p1.x + t * t * targetRim.x;
        ballTargetMesh.position.y = oneMinusT * oneMinusT * p0.y + 2 * oneMinusT * t * p1.y + t * t * targetRim.y;
        ballTargetMesh.position.z = oneMinusT * oneMinusT * p0.z + 2 * oneMinusT * t * p1.z + t * t * targetRim.z;
        ballTargetMesh.rotation.x -= 0.15;
      },
      onComplete: () => {
        if (isGoal) {
          animateNetSwish();
          if (isAuthority) sendShotMade(false);
        }
      }
    });

    if (isGoal) {
      // 顺滑下穿篮网 Exit
      layupTl.to(ballTargetMesh.position, {
        x: HOOP_CENTER.x, y: HOOP_CENTER.y - 0.38, z: HOOP_CENTER.z + 0.08,
        duration: 0.20,
        ease: "none"
      });
      // 柔和触地前滚
      layupTl.to(ballTargetMesh.position, {
        x: HOOP_CENTER.x, y: 0.15, z: HOOP_CENTER.z + 0.45,
        duration: 0.32,
        ease: "power2.in"
      });
    } else {
      layupTl.to(ballTargetMesh.position, {
        x: HOOP_CENTER.x, y: 0.15, z: HOOP_CENTER.z + 1.2,
        duration: 0.40,
        ease: "power2.in"
      });
    }
  }
}

// ── 3. 扣篮 Trajectory 独立函数 (DUNK: 几乎无抛物线直砸，唯独 Dunk 允许轻微篮圈震动) ──
function playDunkTrajectory(ballTargetMesh, shotData, isLocalShot = false) {
  if (!ballTargetMesh || !shotData) return;

  const p0 = new THREE.Vector3(shotData.p0.x, shotData.p0.y, shotData.p0.z);
  const target = new THREE.Vector3(HOOP_CENTER.x, HOOP_CENTER.y + 0.18, HOOP_CENTER.z + 0.05);

  ballTargetMesh.position.copy(p0);

  gsap.to(ballTargetMesh.position, {
    x: target.x, y: target.y, z: target.z,
    duration: shotData.duration || 0.35,
    ease: "power2.in",
    onUpdate: () => { ballTargetMesh.rotation.x -= 0.25; },
    onComplete: () => {
      const isAuthority = (netState.mode === 'TRAINING') || (netState.mode === 'FREE_THROW') || (onlineMatchState.ballAuthority === netState.mySlot);
      if (shotData.isGoal) {
        animateNetSwish();
        animateRimDunkShake(); // 唯独 Dunk 成功时震动篮圈
        if (isAuthority) sendShotMade(false);
      }
      if (isAuthority) {
        if (shotData.isGoal) bounceAfterMake();
        else bounceAfterMiss();
      } else {
        onlineMatchState.isRemoteShotFlying = false;
      }
    }
  });
}

// 触发 GAME OVER 胜利/失败 21分结算 Modal (延迟 1.8 秒确保最后一球/绝杀球完整放完动画、唰网声与落地)
function triggerGameOverUI(data) {
  setTimeout(() => {
    if (onlineMatchState.syncTimer) clearInterval(onlineMatchState.syncTimer);
    onlineMatchState.active = false;

    const gameOverOverlay = document.getElementById('game-over-overlay');
    const winnerEl = document.getElementById('game-over-winner');
    const scoreEl = document.getElementById('game-over-score');

    if (gameOverOverlay) gameOverOverlay.classList.remove('hidden');
    if (winnerEl) winnerEl.innerText = `${data.winnerName} WIN! 🏆`;
    if (scoreEl) scoreEl.innerText = `${data.finalScore.player1} - ${data.finalScore.player2}`;
  }, 1800);
}

// 绑定 GAME OVER 中的「LOBBYへ戻る」按钮
const btnGameOverLobby = document.getElementById('btn-game-over-lobby');
if (btnGameOverLobby) {
  btnGameOverLobby.addEventListener('click', () => {
    const gameOverOverlay = document.getElementById('game-over-overlay');
    if (gameOverOverlay) gameOverOverlay.classList.add('hidden');

    if (onlineMatchState.remotePlayerGroup) scene.remove(onlineMatchState.remotePlayerGroup);
    onlineMatchState.active = false;

    const matchScorePanel = document.getElementById('match-score-panel');
    if (matchScorePanel) matchScorePanel.classList.add('hidden');

    const lobbyOverlay = document.getElementById('lobby-overlay');
    if (lobbyOverlay) lobbyOverlay.classList.remove('hidden');

    if (netState.ws && netState.ws.readyState === WebSocket.OPEN) {
      netState.ws.send(JSON.stringify({ type: 'LEAVE_ROOM' }));
    }
  });
}

setupPlayerSelectEvents();


