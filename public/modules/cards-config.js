/**
 * Modular 10-Card Spatial Workspace Registry & Scene Presets (HarmonyOS Service Cards / iOS Control Center)
 */

export const WORKSPACE_CARDS = [
  {
    id: "console",
    title: "任务参数控制卡",
    desc: "轨道预设、全球搜星、六根数与变轨参数",
    icon: "sliders",
    zone: "primary"
  },
  {
    id: "camera",
    title: "三维视角与图层卡",
    desc: "参考坐标系、演化倍速与三维物理图层",
    icon: "orbit",
    zone: "primary"
  },
  {
    id: "map2d",
    title: "二维星下点地图卡",
    desc: "WGS-84 全球轨迹、暮光带与测站覆盖",
    icon: "pin",
    zone: "primary"
  },
  {
    id: "timeline",
    title: "历元时间轴推演卡",
    desc: "前后周期滑块推演与过境 TCA 跳转",
    icon: "sync",
    zone: "dock"
  },
  {
    id: "kpi",
    title: "六维飞控遥测仪卡",
    desc: "瞬时速度/高度双圆弧表与核心轨道参数",
    icon: "bolt",
    zone: "dock"
  },
  {
    id: "profile",
    title: "单圈高度速度剖面卡",
    desc: "单周期 h(t)/v(t) 面积图与地影占比",
    icon: "vector",
    zone: "analysis"
  },
  {
    id: "passRadar",
    title: "24h 过境天顶雷达卡",
    desc: "未来 24h 测站过境表与极坐标雷达",
    icon: "dish",
    zone: "analysis"
  },
  {
    id: "dynamics",
    title: "轨道动力学与衰减卡",
    desc: "比机械能、角动量与高层大气阻力寿命",
    icon: "table",
    zone: "analysis"
  },
  {
    id: "stateVec",
    title: "惯性系与大地坐标卡",
    desc: "实时 ECI 位置速度矢量与星下点坐标",
    icon: "crosshair",
    zone: "analysis"
  },
  {
    id: "maneuver",
    title: "摄动与变轨预算卡",
    desc: "J₂ 进动率与脉冲霍曼/电推螺旋预算",
    icon: "thruster",
    zone: "analysis"
  }
];

export const ANALYSIS_CARD_IDS = ["profile", "passRadar", "dynamics", "stateVec", "maneuver"];

export const CARD_SCENE_PRESETS = [
  {
    id: "standard",
    label: "标准座舱",
    desc: "开启全部核心控制与遥测卡，分析舱按需上拉",
    analysisOpen: false,
    cards: {
      console: true,
      camera: true,
      map2d: true,
      timeline: true,
      kpi: true,
      profile: true,
      passRadar: true,
      dynamics: true,
      stateVec: true,
      maneuver: true
    }
  },
  {
    id: "pureCinema",
    label: "沉浸纯享",
    desc: "隐藏全部周边卡片，100% 无遮挡观赏 3D 太空地球",
    analysisOpen: false,
    cards: {
      console: false,
      camera: false,
      map2d: false,
      timeline: false,
      kpi: false,
      profile: false,
      passRadar: false,
      dynamics: false,
      stateVec: false,
      maneuver: false
    }
  },
  {
    id: "ttcOps",
    label: "测控专席",
    desc: "聚焦三维视角、二维地图、时间轴与 24h 过境天顶雷达",
    analysisOpen: true,
    cards: {
      console: false,
      camera: true,
      map2d: true,
      timeline: true,
      kpi: false,
      profile: false,
      passRadar: true,
      dynamics: false,
      stateVec: false,
      maneuver: false
    }
  },
  {
    id: "fullLab",
    label: "全开科研",
    desc: "10 张卡片全量展开，同步呈现曲线、雷达与动力学详表",
    analysisOpen: true,
    cards: {
      console: true,
      camera: true,
      map2d: true,
      timeline: true,
      kpi: true,
      profile: true,
      passRadar: true,
      dynamics: true,
      stateVec: true,
      maneuver: true
    }
  }
];

export function normalizeVisualFxMode(raw) {
  return raw === "minimal" ? "minimal" : "liquid";
}

export function normalizeCardVisibility(rawMap = null) {
  const out = {};
  for (const def of WORKSPACE_CARDS) {
    out[def.id] = rawMap && typeof rawMap === "object" && def.id in rawMap ? Boolean(rawMap[def.id]) : true;
  }
  return out;
}

export function countActiveCards(visMap) {
  let n = 0;
  for (const def of WORKSPACE_CARDS) {
    if (visMap && visMap[def.id] !== false) n++;
  }
  return n;
}
