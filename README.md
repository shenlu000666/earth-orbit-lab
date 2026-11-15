# Earth Orbit Lab · 地球卫星轨道计算与可视化平台

基于 **WGS-84 二体动力学** 与 **$J_2$ 非球形长期摄动模型** 的地球人造卫星轨道在线计算、三维地心惯性系（ECI）轨道演化及星下点地面轨迹（Ground Track）可视化应用。

## 核心能力

- **经典预设轨道一键加载**：ISS 国际空间站、中国空间站（天宫）、SSO 太阳同步遥感轨道、北斗/GPS MEO 中圆导航轨道、GTO 地球同步转移轨道、GEO 地球静止轨道、Molniya 闪电高纬轨道。
- **双模式参数输入**：支持 **近/远地点高度 $(h_p, h_a)$** 与 **半长轴/偏心率 $(a, e)$** 切换，实时计算轨道周期 $T$、活力公式瞬时速度 $v(\nu)$、比机械能 $\varepsilon$、比角动量 $h$、ECI 状态矢量 $(\mathbf{r}, \mathbf{v})$。
- **$J_2$ 长期摄动与霍曼变轨**：计算升交点进动率 $\dot{\Omega}$（自动判定太阳同步条件）与近地点进动率 $\dot{\omega}$，并估算双脉冲霍曼转移 $\Delta v_1, \Delta v_2$ 与转移耗时。
- **双视图实时渲染**：可拖拽/缩放的 3D 地心惯性系轨道视图 + 含地球自转与视距覆盖圈的 2D 世界地图星下点轨迹。
- **Cloudflare Workers + Static Assets 架构**：前端静态资源直出 + `/api/calculate` 与 `/api/health` 边缘节点校核接口，通过 GitHub 仓库关联 Cloudflare 自动构建部署。

## 本地验证与部署

```bash
npm install
npm run build
npx wrangler dev
```
