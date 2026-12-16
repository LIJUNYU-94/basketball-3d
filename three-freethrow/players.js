// ----------------------------------------------------
// PLAYERS DATA MODULE (players.js)
// ----------------------------------------------------

export const defaultPlayer = {
  info: { name: "Default Player", number: 0, team: "FREE", position: "G", jerseyColor: 0xffffff, desc: "标准选手" },
  body: { height: 180, vertical: 1.0, speed: 1.0, strength: 1.0 },
  shooting: { closeShot: 1.0, midShot: 1.0, threeShot: 1.0, timingPenalty: 1.0 },
  finishing: { dunkRate: 1.0, layupRate: 1.0 },
  dribble: { handle: 1.0, driveSpeed: 1.0 },
  defense: { stealRate: 1.0, blockRate: 1.0 },
  mentality: { confidence: 1.0, confidenceCap: 1.35, confidenceFloor: 0.70, confidenceUpRate: 0.05, confidenceDownRate: 0.15 }
};

export function createPlayer(data = {}) {
  const jerseyColorHex = (typeof data.info?.jerseyColor === 'string')
    ? parseInt(data.info.jerseyColor.replace('#', '0x'))
    : (data.info?.jerseyColor ?? defaultPlayer.info.jerseyColor);

  return {
    info: {
      ...defaultPlayer.info,
      ...data.info,
      jerseyColor: jerseyColorHex
    },
    body: {
      ...defaultPlayer.body,
      ...data.body
    },
    shooting: {
      ...defaultPlayer.shooting,
      ...data.shooting
    },
    finishing: {
      ...defaultPlayer.finishing,
      ...data.finishing
    },
    dribble: {
      ...defaultPlayer.dribble,
      ...data.dribble
    },
    defense: {
      ...defaultPlayer.defense,
      ...data.defense
    },
    mentality: {
      ...defaultPlayer.mentality,
      ...data.mentality
    }
  };
}

// 静态内置 Fallback 数据，保证无论网络是否加载，选人面板 100% 立即渲染！
const fallbackData = {
  curry: {
    info: { name: "Stephen Curry", number: 30, team: "GSW", position: "PG", jerseyColor: "#1d4ed8", desc: "精密シューター" },
    body: { height: 188, vertical: 0.85, speed: 1.08, strength: 0.85 },
    shooting: { closeShot: 1.05, midShot: 1.10, threeShot: 1.25, timingPenalty: 0.32 },
    finishing: { dunkRate: 0.5, layupRate: 1.15 },
    dribble: { handle: 1.20, driveSpeed: 1.10 },
    defense: { stealRate: 1.05, blockRate: 0.75 },
    mentality: { confidence: 1.0, confidenceCap: 1.15, confidenceFloor: 0.95, confidenceUpRate: 0.01, confidenceDownRate: 0.04 }
  },
  lebron: {
    info: { name: "LeBron James", number: 23, team: "LAL", position: "SF", jerseyColor: "#475569", desc: "オールラウンドキング" },
    body: { height: 206, vertical: 1.22, speed: 1.08, strength: 1.25 },
    shooting: { closeShot: 1.15, midShot: 1.02, threeShot: 0.95, timingPenalty: 0.95 },
    finishing: { dunkRate: 1.48, layupRate: 1.15 },
    dribble: { handle: 1.08, driveSpeed: 1.10 },
    defense: { stealRate: 1.05, blockRate: 1.10 },
    mentality: { confidence: 1.0, confidenceCap: 1.20, confidenceFloor: 0.95, confidenceUpRate: 0.03, confidenceDownRate: 0.06 }
  },
  giannis: {
    info: { name: "Giannis Antetokounmpo", number: 34, team: "MIL", position: "PF", jerseyColor: "#15803d", desc: "ギリシャの怪獣" },
    body: { height: 211, vertical: 1.28, speed: 1.10, strength: 1.35 },
    shooting: { closeShot: 1.20, midShot: 0.90, threeShot: 0.70, timingPenalty: 1.05 },
    finishing: { dunkRate: 1.65, layupRate: 1.20 },
    dribble: { handle: 1.00, driveSpeed: 1.15 },
    defense: { stealRate: 1.10, blockRate: 1.25 },
    mentality: { confidence: 1.0, confidenceCap: 1.25, confidenceFloor: 0.80, confidenceUpRate: 0.04, confidenceDownRate: 0.16 }
  },
  jr_smith: {
    info: { name: "JR Smith", number: 5, team: "CLE", position: "SG", jerseyColor: "#b91c1c", desc: "極端な波の持ち主" },
    body: { height: 198, vertical: 1.08, speed: 1.05, strength: 1.00 },
    shooting: { closeShot: 0.95, midShot: 1.00, threeShot: 1.09, timingPenalty: 0.80 },
    finishing: { dunkRate: 1.48, layupRate: 1.05 },
    dribble: { handle: 1.08, driveSpeed: 1.08 },
    defense: { stealRate: 0.95, blockRate: 0.90 },
    mentality: { confidence: 1.0, confidenceCap: 1.50, confidenceFloor: 0.20, confidenceUpRate: 0.05, confidenceDownRate: 0.30 }
  },
  jordan: {
    info: { name: "Michael Jordan", number: 23, team: "CHI", position: "SG", jerseyColor: "#dc2626", desc: "バスケットボールの神" },
    body: { height: 198, vertical: 1.30, speed: 1.12, strength: 1.10 },
    shooting: { closeShot: 1.25, midShot: 1.28, threeShot: 0.92, timingPenalty: 0.50 },
    finishing: { dunkRate: 1.95, layupRate: 1.30 },
    dribble: { handle: 1.15, driveSpeed: 1.15 },
    defense: { stealRate: 1.30, blockRate: 1.05 },
    mentality: { confidence: 1.0, confidenceCap: 1.40, confidenceFloor: 0.92, confidenceUpRate: 0.05, confidenceDownRate: 0.06 }
  }
};

export let Players = {
  default: createPlayer(),
  curry: createPlayer(fallbackData.curry),
  lebron: createPlayer(fallbackData.lebron),
  giannis: createPlayer(fallbackData.giannis),
  jr_smith: createPlayer(fallbackData.jr_smith)
};

// 异步读取 data/players.json 配置 (成功则动态覆写)
export async function loadPlayersData() {
  try {
    const res = await fetch('./data/players.json');
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    const rawData = await res.json();

    Players = {};
    Players.default = createPlayer();

    for (const key in rawData) {
      Players[key] = createPlayer(rawData[key]);
    }

    console.log('✅ [Players Module] Loaded players.json successfully:', Object.keys(Players));
    return Players;
  } catch (err) {
    console.warn('⚠️ [Players Module] fetch players.json failed/delayed, using fallbackData:', err);
    return Players;
  }
}

// 获取深拷贝的独立运行时实例，防止污染 Players 原始配置
export function getPlayerInstance(playerKey) {
  const key = Players[playerKey] ? playerKey : 'curry';
  const template = Players[key] || Players.default;
  const instance = JSON.parse(JSON.stringify(template));
  instance.mentality.confidence = 1.0;
  return instance;
}
