/**
 * Curated active spacecraft catalog for live CelesTrak GP/TLE tracking,
 * multi-satellite ISL comparison, and resilient offline fallback.
 */

export const LIVE_TLE_SATELLITES = [
  {
    id: "iss",
    catnr: 25544,
    shortName: "ISS 国际站",
    color: "#38bdf8",
    name: "ISS (ZARYA) · 国际空间站",
    badge: "NORAD 25544 · 低轨空间站",
    aliases: ["国际空间站", "iss", "zarya", "空间站"],
    line1: "1 25544U 98067A   25060.51841250  .00016717  00000-0  30142-3 0  9992",
    line2: "2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.49814530498217"
  },
  {
    id: "css",
    catnr: 48274,
    shortName: "CSS 天和舱",
    color: "#fb7185",
    name: "CSS (TIANHE) · 中国空间站天和核心舱",
    badge: "NORAD 48274 · 中国空间站",
    aliases: ["中国空间站", "天和", "天宫", "神舟", "天舟", "css", "tianhe", "tiangong", "空间站"],
    line1: "1 48274U 21035A   25060.48512037  .00021450  00000-0  25130-3 0  9995",
    line2: "2 48274  41.4735 312.8410 0005120 264.1205  95.9182 15.60124810219432"
  },
  {
    id: "hst",
    catnr: 20580,
    shortName: "HST 哈勃",
    color: "#c084fc",
    name: "HST · 哈勃空间望远镜",
    badge: "NORAD 20580 · 天文空间望远镜",
    aliases: ["哈勃", "望远镜", "hubble", "hst"],
    line1: "1 20580U 90037B   25060.35128472  .00004120  00000-0  15210-3 0  9991",
    line2: "2 20580  28.4698 118.4210 0002480 312.5140  47.5412 15.16842105712458"
  },
  {
    id: "noaa20",
    catnr: 43013,
    shortName: "NOAA-20",
    color: "#34d399",
    name: "NOAA-20 (JPSS-1) · 太阳同步极轨气象星",
    badge: "NORAD 43013 · SSO 极轨气象",
    aliases: ["诺阿", "气象", "极轨", "noaa", "jpss"],
    line1: "1 43013U 17073A   25060.41250000  .00000112  00000-0  68420-4 0  9994",
    line2: "2 43013  98.7421  15.6240 0001285  91.4120 268.7215 14.19541208381240"
  },
  {
    id: "landsat9",
    catnr: 49260,
    shortName: "Landsat-9",
    color: "#2dd4bf",
    name: "LANDSAT 9 · 陆地资源遥感卫星 (705km SSO)",
    badge: "NORAD 49260 · 经典 SSO 遥感",
    aliases: ["陆地", "遥感", "landsat", "sso"],
    line1: "1 49260U 21088A   25060.38000000  .00000480  00000-0  11200-3 0  9993",
    line2: "2 49260  98.2104 134.8120 0001350  87.5210 272.6135 14.57112045182314"
  },
  {
    id: "starlink1007",
    catnr: 44713,
    shortName: "Starlink",
    color: "#60a5fa",
    name: "STARLINK-1007 · 低轨宽带互联网卫星",
    badge: "NORAD 44713 · 550km 星座壳层",
    aliases: ["星链", "starlink", "宽带"],
    line1: "1 44713U 19074A   25060.45000000  .00004510  00000-0  31500-3 0  9997",
    line2: "2 44713  53.0538 192.4120 0001420  92.1450 267.9710 15.06391210291845"
  },
  {
    id: "gps-biif",
    catnr: 37753,
    shortName: "GPS BIIF",
    color: "#f59e0b",
    name: "GPS BIIF-2 (PRN 01) · 中地球轨道导航卫星",
    badge: "NORAD 37753 · MEO 半天周期导航",
    aliases: ["gps", "导航", "meo", "navstar"],
    line1: "1 37753U 11036A   25060.25000000 -.00000042  00000-0  00000+0 0  9991",
    line2: "2 37753  55.4120  84.2150 0084120 212.4100 147.1250  2.00562815 99812"
  },
  {
    id: "beidou-igso",
    catnr: 44204,
    shortName: "北斗 IGSO",
    color: "#facc15",
    name: "BEIDOU-3 IGSO-1 · 北斗三号倾斜地球同步星",
    badge: "NORAD 44204 · IGSO 8字轨迹",
    aliases: ["北斗", "beidou", "igso", "导航"],
    line1: "1 44204U 19021A   25060.12500000 -.00000185  00000-0  00000+0 0  9996",
    line2: "2 44204  55.1240 202.3510 0024150 270.1500  89.6210  1.00271420 21459"
  },
  {
    id: "fy4b",
    catnr: 48808,
    shortName: "风云四号B",
    color: "#fb923c",
    name: "FENGYUN 4B · 风云四号B静止气象卫星",
    badge: "NORAD 48808 · GEO 东经静止轨",
    aliases: ["风云", "fengyun", "fy-4", "fy4", "气象", "静止"],
    line1: "1 48808U 21047A   25060.00000000 -.00000142  00000-0  00000+0 0  9998",
    line2: "2 48808   0.0420 112.5000 0001820 145.2000 214.8500  1.00270210 13684"
  }
];

/**
 * Bilingual keyword expansion map so Chinese queries match upstream CelesTrak English names.
 */
export const BILINGUAL_SAT_KEYWORDS = {
  天宫: ["css", "tianhe", "wentian", "mengtian", "tiangong"],
  天和: ["css", "tianhe", "48274"],
  问天: ["wentian", "css"],
  梦天: ["mengtian", "css"],
  神舟: ["shenzhou", "sz-"],
  天舟: ["tianzhou", "tz-"],
  中国空间站: ["css", "tianhe", "wentian", "mengtian"],
  空间站: ["iss", "css", "tianhe", "zarya"],
  国际空间站: ["iss", "zarya", "25544"],
  哈勃: ["hst", "20580"],
  北斗: ["beidou"],
  风云: ["fengyun"],
  气象: ["fengyun", "noaa", "metop", "goes", "himawari"],
  诺阿: ["noaa"],
  星链: ["starlink"],
  陆地: ["landsat"],
  遥感: ["yaogan", "landsat", "sentinel", "gaofen"],
  高分: ["gaofen"],
  伽利略: ["gsat", "galileo"],
  格洛纳斯: ["cosmos", "glonass"],
  导航: ["beidou", "gps", "gsat", "galileo", "cosmos", "navstar"],
  业余: ["ao-", "so-", "io-", "lilac", "xw-", "cas-", "funcube"],
  火腿: ["ao-", "so-", "io-", "lilac", "xw-", "cas-"],
  紫丁香: ["lilacsat"],
  希望: ["xw-"]
};
