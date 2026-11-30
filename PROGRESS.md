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

下一步在 Windows 用真实 PC Steam 备份副本核验库存、预设、当前装备与差分。该设备上的样本、授权和游戏内结果待提供。Windows 工具链和真实游戏均待当地验证。入口见 [交接手册](HANDOFF.md) 和 [可粘贴的 Codex 长任务](docs/WINDOWS_CODEX_TASK.md)。
