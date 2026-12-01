# 里程碑记录

远程从空库初始化为 eb8db1b。开发集成 PR 为 [#1](https://github.com/chrislincp/nightreign-relic-planner/pull/1)，目标 develop。以下为相应检查时的证据。

|阶段|已交付|待验收|
|---|---|---|
|0|固定五个上游 SHA、许可研究、格式分歧记录、真实 Git Flow 与 Actions|A/A0/B/C 对照与目标版本可写布局|
|1|浏览器解析 Worker、版本化分类和容器规则、虚拟库存筛选|真实库存与游戏核对、未知词条和解锁证据|
|2|普通/深夜槽位、实例约束、锁定、词条汇总、网页草稿|实机解锁与原生配置核对|
|3|精确 Top-K、预算、取消、已知与未知叠加区分|真实库存与目标规则覆盖核验|
|4|批量事务规划、防过期校验、允许区间及重读门禁、逐字节一致的原样导出|目标版本写入配置、名称与容量对照、新增/改名/覆盖/删除实机闭环|
|5|独立穷举 oracle、浏览器 E2E、断网/隐私、解析/筛选与求解基准、只读安全复核|真实离线游戏加载、切换、保存、重进与恢复|
|6|已测静态包、隔离 Nginx、SHA、MIME、原子切换、失败回滚、三版本保留|服务器配置、生产授权及线上 HTTPS 验证|

2f35a03 的 [PR CI](https://github.com/chrislincp/nightreign-relic-planner/actions/runs/46399303939) 与 [分支 CI](https://github.com/chrislincp/nightreign-relic-planner/actions/runs/46399292680) 均通过。浏览器、存档差分、安全与性能证据分别见 docs/QA_RESULTS.md、docs/SAVE_FORMAT.md、docs/SECURITY.md、docs/PERFORMANCE.md 和 docs/SOLVER_BENCHMARK.md。

[隔离负例 CI](https://github.com/chrislincp/nightreign-relic-planner/actions/runs/46399870683) 在有意失败的单元测试处阻断 Quality，部署 job 为 skipped。负例分支独立于开发 PR。另已验证稳定版 Edge 和原生 Safari 的兼容范围，见 docs/BROWSER_COMPATIBILITY.md。

## 非生产候选与集成

d2f6abd 集成 Steam 目标版本校正、r2 规则、私有对照工具、六槽求解界面及名称搜索。主线程在同一代码版本执行格式、lint、typecheck、76 项单元/集成测试、构建、11 项 Chromium E2E、12 项部署隔离测试，均通过。Nginx 回环检查核对了该 SHA 的静态产物。独立安全复审同意进入非生产集成。[候选 PR CI](https://github.com/chrislincp/nightreign-relic-planner/actions/runs/46402060546)

真实存档读取仍待核对，配置中当前不存在可写游戏版本。PR 集成和线上生产发布为两个独立门槛。首次生产发布另需实机证据及明确授权。

## Windows 接续点

[PR #1](https://github.com/chrislincp/nightreign-relic-planner/pull/1) 已合入 develop，合并提交 bb59eba91845707e68b8f0f5008bdd60f04edf9b 的 Quality 通过，生产部署 job 跳过。main 和 develop 已启用 PR、GitHub Actions 的 Quality、禁止强推及删除规则。[合并后 CI](https://github.com/chrislincp/nightreign-relic-planner/actions/runs/46426809112)

## Windows 本机验收 · 2026-11-30

基线为 `1f97a19`。Windows 11 Pro x64 25H2（build 26200）、Node 24.22.3、pnpm 10.34.9。默认工具版本与项目锁定值不同，本次在会话 PATH 选择工具。修复提交 `b8363c053b35f78678b8517aed0a6a42c0bd22fe` 固定 LF 检出，并使许可收集器可通过 Windows 的 pnpm 脚本入口启动。[PR #3](https://github.com/chrislincp/nightreign-relic-planner/pull/3)

|本地项目|结果|
|---|---|
|依赖与静态检查|`pnpm install --frozen-lockfile`、`pnpm format:check`、`pnpm lint`、`pnpm typecheck` 通过。WASM 重编译核对和版本化数据检查通过。|
|应用测试与构建|`pnpm test` 基线通过 76 项。新增双配装区、连续新增、私有文件入口和许可清单回归后，`c69cb21` 通过 22 个文件、113 项测试。`pnpm build` 成功，许可清单包含四个 npm 包。|
|Windows 浏览器|`pnpm exec playwright install chromium` 后运行 `pnpm test:e2e`，配套 Chromium 159.0.8154.6 通过 11/11。设置 `PLAYWRIGHT_BROWSER` 后，Chrome 158.0.8127.37、Edge 158.0.4370.45 也各通过 11/11。各有一项在独立的六槽 Vite 测试页运行。|
|核对器合成 CLI|含中文和空格的测试目录中，原工具的完整清单、错误计数和缺文件分别返回 0 / 1 / 2。`--add-twice` 对连续新增的六槽样本返回 match，两步的完整原始引用均相同。|
|最终 Windows 修复|`cb4cb12` 固定本地卷、输入和父目录的句柄，并在打包前核对许可条目的实际包名。本机通过 22 个测试文件、115 项测试及静态构建。Windows 合成检查、Ubuntu Quality 与部署隔离测试在 [PR CI](https://github.com/chrislincp/nightreign-relic-planner/actions/runs/46449106523) 通过，部署跳过。另一次分支检查中，独立 CLI 在托管 Windows 启动用时超过 Vitest 默认 5 秒，`1740781` 为该项设置有界超时。|
|合成性能|Chrome 上设置 `BENCH_CHROME=1` 运行 `node tests/performance/run.mjs` 与 `node scripts/benchmark-solver.mjs`。5,000 件双语检索 P95 为 3.2 ms；3,065 件加 8 MiB 填充的解析 P95 为 93.8 ms。1,000 / 2,000 / 5,000 件三组 Top-20 均返回 exact，Worker P95 分别为 2.6 / 4.8 / 11 ms。压力和取消用例分别返回 timeout 和 cancelled。|
|授权 A 副本|Chrome 和 Edge 使用同一静态构建，均在文件选择前断网。所有已识别槽可读出普通、深夜遗物及原生预设数量，本次无待识别类别遗物。两种原样下载均与输入逐字节一致，校验副本重导入成功，选择后 HTTP 请求为零。Edge 另核对筛选清除后恢复总数，以及从已有原生预设载入手动配装。独立 Node 读取器对 A 自比，14 个条目校验通过。|
|A/A0 正常保存对照|用户报告 App 1.03.3 / Regulation 1.03.5。独立读取器校验两份副本全部 14 项，容器外围字节相同，两个条目的规范化内容变化。占用槽和遗物数相同。变更槽的物品号、各槽词条、收藏及获取序号组成的多重集相同，实例句柄集合已变。A0 库存表后有两个匹配标志，两处各自通过现有配装结构校验。产品将 A0 的预设与当前装备标为未知，单凭记录次序无法确定游戏使用哪一处。|
|A0→B→C 连续新增|用户从 A0 新增一项，随后从 B 再新增一项。浏览器独立导入 B、C 均可读取预设。两次均读到指定名称，C 保留前次新增记录。以物品、词条、收藏与获取序号匹配，这两组中匹配键各自唯一，库存及当前装备投影相同，已有预设的角色、容器和各槽遗物一致。A0 的两个候选都符合这次观察。独立差分 B/C 识别到一条新增，同时有其他记录字节和预设表外变化。|
|C 的游戏画面对照|已按独立游戏观察核对目标配置的名称、角色、库存总数、六个填充位置和五处可辨颜色。首槽正面词条数量一致，具体词条语义仍待独立映射。|
|C 的工作台流程|Windows Chrome 与 Edge 在断网后导入，执行正负筛选、普通求解应用及锁定位，载入已有六槽预设，切换普通／深夜视图并逐位比较，保存并重载临时会话草稿。两种原样下载、校验副本重新导入通过，选择后 HTTP 请求为零。|
|连续新增 CLI 实测|直接前序 A0/B/C 返回 1，固定类别为 unknown / unreadable-slot。端点 A/B/C 跨过一次正常保存，返回 0。A→B 为 properties-only，B→C 为 raw-same；B、C 的新增行均与当时活动容器及六槽一致，C 的独立观察全部通过。两份报告留在本机。|
|待取得证据|本次菜单操作为「保存至默认」，不提供单独改名样本。两处候选的选择依据、跨存档实例身份、写入允许区间和名称容量边界仍待证。离线游戏切换、持久化和首次生产发布待后续验收。|

断点与复现命令见 [交接手册](HANDOFF.md)。私有原件、预设名称、目录和文件指纹留在本机。

## 遗物词条与角色预设 · 2026-12-01

遗物列表和详情展示本地中英文词典的简体中文释义。游戏版本 1.03.5 下，已核对的 840 种遗物模板共关联 541 个可达词条 ID；另有 3 个已有规则标签。未知 ID 保留在显示和搜索结果中。预设管理按出击角色切换原生预设、当前装备和网站草稿。筛选模板仍全局可见。两项新增回归在旧版本复现，并在修复后的 Chromium 和 WebKit 静态构建验证通过。所用存档为合成副本，真实存档与游戏内写回的验收状态见上表。

## 项目简中词典

Regulation 1.03.5 的 544 个词条 ID 统一读取 [简中配置](data/effect-labels-1.03.5.zh-CN.json)。文件迁移前后的 SHA-256 均为 `d0267f90ed05ec2e6097cad6fd8479cd97906c53a3af96efe235f49905241863`。新增或修订中文显示名称直接编辑这份 JSON。独立 Chromium 静态构建测试通过 13 项，覆盖普通、深夜与负面词条、跨行查找及未知 ID 回退。 仅从 Git 索引导出到不含私有目录的临时工作区后，离线安装依赖、数据校验和静态构建均通过。

## 蓝紫主题与六槽配装

手动页同屏显示三普通槽和三深夜槽，按槽色、类别和目标词条筛选持有实例。智能配装默认在角色的全部可用容器上搜索，支持必带实例和目标词条共同约束。手动锁位仍绑定原容器。正面和负面词条都可按中文片段、英文或 ID 选择。安定者的遗志和安定的遗志已加入名称检索。

在合成副本上验证了跨容器选择、同名实例、未知容器、普通/深夜位的颜色与锁定，以及离线导入和原样导出。存档解锁覆盖范围及仍需实机核对的项目见[存档格式说明](docs/SAVE_FORMAT.md)。桌面和窄屏检查覆盖 280–1440 CSS 像素。

## 角色选择

手动配装、智能配装与预设管理均使用用户提供的十张插画和中文角色名。缩略图位于 `src/assets/heroes/`，随工作台预加载。合成存档回归覆盖角色与图片对应、离线切换和取消替换已填配装。

## 遗物词条与目标组合

仓库、候选、必带遗物、方案及手动汇总按存档中的词条位置显示正负配对。手动配装的「全部遗物」按六个槽的装备顺序分组，单槽视图沿用整套配装的叠加判断。智能配装支持同一目标内任选多个词条、多个目标同时满足。合成存档的浏览器用例覆盖物理攻击力＋3／＋4任选、再加第二个目标和移除备选词条。计数和约束见[求解规格](docs/SOLVER.md)。

## 配装简化与色板

手动汇总用已装备遗物名称作标题。智能配装常用流程支持直接搜索、一键加入已持有的同效果版本、指定必带遗物，以及在评分明细之外查看实际命中的词条。全站采用用户提供的蓝灰主题与六组遗物配色。Chromium 和 WebKit 在合成存档上分别通过 19 项端到端用例，覆盖实际命中次数、390px 布局及主要颜色实算值。
