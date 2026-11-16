# Earth Orbit Lab v6.0 · 地球卫星轨道计算与全景空间态势座舱

汲取 **SpaceX 龙飞船对接模拟器（ISS Sim）**、**Nullschool 全球流场地球**、**NASA JPL *Eyes on the Earth*** 与 **Kayhan Pathfinder 空间态势感知（SDA）** 设计范式，基于 **WGS-84 椭球大地测量**、**$J_2$ 摄动与全链路 SGP4 星历递推**、**脉冲霍曼 / Edelbaum 三维螺旋电推进变轨**、**多星 CPA 最近交会预警**、**多测站联合测控网与多普勒链路分析**，以及 **Cloudflare Pages + Workers + KV 双层热索引全球边缘架构** 构建的航天轨道力学仿真与科研出图平台。

- **主站地址（Cloudflare Pages）**：https://earth-orbit-lab.pages.dev
- **边缘计算备站（Cloudflare Workers + 4h 定时同步）**：https://earth-orbit-lab.skyward-lab.workers.dev

## v6.0 核心视觉审美与边缘架构升级

1. **全分辨率净空 HUD 走廊、NASA *Black Marble* 双色温星点夜光与论文白底三维融合**
   - **中央视场零挤压净空走廊**：全屏 `HUD` 座舱顶部浓缩为紧凑悬浮相机胶囊，随左侧控制抽屉与右上 2D 画中画缩放自动动态对齐走廊中心，实现 `1181px–3840px` 全分辨率零重叠。
   - **2K 双色温亚像素星点城市夜光**：采用 `2048×1024` 确定性大都市群与海岸走廊点阵网络（冷白 LED 核心 + 暖钠灯卫星城与公路丝带 + 球面高频微光掩膜），呈现锐利真实的夜半球星点纹理。
   - **论文白底三维一体化**：切换「论文白底」时，WebGL 太空背景、海洋陆地制图色盘与大气边晕同步切换为浅蓝灰学术制图风格，消除黑白割裂。

2. **Nullschool / SpaceX 风格新一代 2D 态势图、渐变面积剖面图与精密分度天顶图**
   - **2D 星下点态势图**：`0.68px` 发丝级海岸线与经纬微刻度、民用/航海/天文三阶柔化暮光晨昏带、双周期三段时序渐隐轨迹与航向微箭头。
   - **单圈高度/速度剖面图**：飞控级垂直渐变面积填充（Area Fill）、自动标注 `P`（近地点）与 `A`（远地点）极值锚点，以及双曲线实时随动光珠。
   - **极坐标雷达天顶图**：外环每 `10°` 精密方位短刻线、`30°` 主刻度、径向荧光渐变底盘与过境峰值 `TCA` 菱形锁定准星；同时优化移动端 `46vh` 高视口布局。

3. **Cloudflare 双层内存热索引、流式防溢出、SHA-256 幂等强缓存短链与多星 CPA 交会预警**
   - **Isolate 内存二级热缓存 + `O(1)` 索引 + `ETag/304` + `SWR`**：热实例搜星与按编号查星零 KV 读取（耗时 `< 1 ms`），支持 `304 Not Modified` 与 `ctx.waitUntil` 后台静默刷新。
   - **流式限额读取与 SHA-256 幂等不可变短链**：`readBoundedJson` 基于 `ReadableStream` 逐块限流阻断超限包（`413`）；`/api/share` 执行 Schema 净化与规范化 JSON `SHA-256` 幂等去重，读取端启用 `immutable` 边缘强缓存。
   - **批量多星 TLE 接口（`/api/tle?catnrs=...`）与最近交会预警（`/api/conjunction` & 前端 `CPA` 一键跳转）**：实时计算主副星未来轨道最小三维接近距离 $d_{\min}$ 与相对速度，支持一键跳转至三维近距交会时刻。

## 本地验证与部署

```bash
npm install
npm test                    # 运行 16 组天体力学、多普勒、CPA 交会筛查与二级热缓存边缘接口测试
npm run build               # esbuild 按需分包构建并执行全量校验
npx wrangler deploy --dry-run
```
