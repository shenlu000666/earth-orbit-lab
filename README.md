# Earth Orbit Lab v3.0 · 地球卫星轨道计算与测控可视化平台

基于 **WGS-84 椭球大地测量**、**$J_2$ 长期摄动与全链路 SGP4 星历递推**、**脉冲霍曼 / Edelbaum 连续小推力电推进变轨** 与 **Cloudflare Pages + Workers + KV 边缘架构** 构建的航天轨道设计、测控过境预报与三维物理可视化平台。

- **主站地址（Cloudflare Pages）**：https://earth-orbit-lab.pages.dev
- **边缘计算备站（Cloudflare Workers）**：https://earth-orbit-lab.skyward-lab.workers.dev

## v3.0 核心特性

1. **双主题沉浸式测控座舱（Dark ↔ Academic Paper）**
   - 左侧 `100vh` 粘性三页签测控台（`🛰 轨道设定` / `📡 测控与星座` / `🚀 机动与阻力`），移动端视口优先重排。
   - 一键切换 **「深空测控座舱」** 与 **「科研论文白底印刷主题」**（同步适配 UI、2D 星下点地图、极坐标天顶雷达图、3D 场景与 `1600×900` 高清导出）。
   - 顶栏支持 `UTC ↔ 北京时间 (UTC+8)` 一键切换与导出分享收纳菜单。

2. **WebGL 3D 物理着色器与交互式任务时间轴**
   - WGS-84 扁球体日夜地球、大气瑞利散射光晕、真太阳对日定向帆板（LVLH 姿态）、48 段发光动态运动尾迹、三维地球圆锥本影体（Umbra Cone）、地面站最小仰角视场锥（FOV Cone）及轨道六根数空间教学几何弧（$\Upsilon, \Omega, i, \omega, \nu$）。
   - **任务时间轴拖动条与任意历元时间机器**：支持 `-1T … +3T` 拖动预演、指定任意 UTC 日期时刻，以及点击 24h 过境预报行一键跳至 `TCA` 最高仰角时刻。
   - **极坐标天顶雷达图（Az-El Skyplot）**：实时绘制当前卫星天顶方位-仰角投影与下一次过境完整天球弧段。

3. **全链路 SGP4 递推、电推进螺旋变轨与大气阻力寿命**
   - **全链路 SGP4**：加载实测 TLE 后，星下点地面轨迹、24h 过境预报（含晨昏肉眼光学可见性 `🌟 肉眼可见`）、单圈剖面与星历导出均直接调用 SGP4 原生递推。
   - **双模式机动预算**：支持联合异面双脉冲霍曼转移与 **Edelbaum 连续小推力电推进螺旋变轨**（霍尔推力器 `1650 s` / 离子电推 `3200 s`、螺旋爬升天数与推进剂预算）。
   - **LEO 大气阻力衰减**：基于分段指数大气密度模型估算低轨日均半长轴衰减率 $\mathrm{d}a/\mathrm{d}t$ 与自然再入寿命。
   - **多星同屏对比与星间链路（ISL）**：支持叠加多颗在轨目标，实时计算三维星间斜距并判别地球遮挡视通（LOS）。

4. **Cloudflare Edge + KV 全球检索、工程短链与标准科研导出**
   - **全球在轨卫星中英双语模糊搜索（`/api/satellites`）**：基于 Cloudflare KV（`ORBIT_KV`）缓存 CelesTrak 多分组星历（配合 `0 */4 * * *` 定时刷新），支持中文别名（如“天和”、“空间站”、“北斗”、“风云”）、英文名或 NORAD 编号毫秒级检索。
   - **云端工程快照短链（`/api/share`）**：完整保存自定义 TLE、多星编队、自选地面站与机动参数，生成 `/?s=xxxxxxxx` 短链。
   - **动态社交预览卡片（`/api/og`）与离线 PWA**：边缘动态生成 `1200×630` SVG 轨道参数预览卡片；支持桌面/移动端安装与离线运行。
   - **多格式科研导出**：单圈 CSV 星历表、**CCSDS OEM 2.0**（`.oem`）国际标准星历、**iCalendar 过境日历**（`.ics`）与 `1600×900` 双视图 PNG 快照。

## 边缘 API 路由（OpenAPI 3.1：`/api/openapi.json`）

| 路由 | 方法 | 说明 |
| --- | --- | --- |
| `/api/health` | `GET` | 边缘节点健康状态、版本号与 `ORBIT_KV` 绑定检测 |
| `/api/presets` | `GET` | 经典轨道预设库与国内测控站坐标列表 |
| `/api/calculate` | `GET` / `POST` | 轨道六根数、$J_2$ 摄动、脉冲/电推变轨与大气阻力计算 |
| `/api/tle?catnr=25544` | `GET` | 单星实时 TLE 拉取（Edge Cache + KV + 离线兜底） |
| `/api/satellites?q=天和` | `GET` | KV 加速全球在轨卫星中英双语模糊检索 |
| `/api/share` | `GET` / `POST` | Cloudflare KV 90 天云端工程快照短链读写 |
| `/api/og` | `GET` | 动态 `1200×630` SVG 轨道遥测预览图 |

## 本地构建与验证

```bash
npm install
npm test                    # 运行 11 组天体力学、SGP4、电推进与 KV 边缘 API 单元测试
npm run build               # esbuild 按需分包构建 (app.js + WebGL 动态 chunk) 并执行全量单测
npx wrangler deploy --dry-run
npx wrangler dev            # 启动本地边缘仿真环境
```
