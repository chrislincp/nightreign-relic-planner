# Windows Codex 长任务

先在 Windows 用 Codex 打开仓库的 develop 检出目录。将下列整个代码块复制到新会话。备份路径和只读授权可以稍后单独提供。

```text
/goal 在本机 Windows 上接续 Nightreign Relic Planner，按 nightreign-relic-planner-goal.md 的全部 P0 条件，从真实 PC Steam 备份的只读核验推进至原生预设写入、离线游戏验收和经授权的首次生产发布。以 AGENTS.md、.codex/config.toml、.codex/agents/ 为协作约定。每个阶段用实际结果和证据判定，保存可跨会话恢复的进度。

起点
1. 读取 HANDOFF.md、PROGRESS.md、TASKS.md、DECISIONS.md、docs/SAVE_FORMAT.md、docs/PRIVATE_COMPARISON.md、docs/OFFLINE_ACCEPTANCE.md、docs/SECURITY.md、DEPLOYMENT.md。核对 git status -sb、远端地址和 origin/develop。PR #1 已并入 develop，合并提交 bb59eba91845707e68b8f0f5008bdd60f04edf9b。以包含该提交和 Windows 交接文档的最新 develop 为基线。保留工作区中的用户修改。
2. 已有浏览器本地解析、普通与深夜仓库、手动配装、精确 Top-K、网页草稿、原生预设读取和原样导出。此前通过的 CI、合成测试和非生产安全复核可复用。当前已验证原生写入配置为空。Steam 研究目标为 App 1.03.3 / Regulation 1.03.5，记录本机标题画面的实际版本。
3. 按 HANDOFF.md 的 PowerShell 命令核对 Node、pnpm 和 Chromium，先用公开合成 fixture 在 Windows 上建立基线。记录本机 OS、浏览器、SHA、命令与结果。遇到平台差异就定位并修复，区分系统依赖、脚本兼容和游戏格式问题。

协作
4. 主 Agent 管理架构、接口、分支和验收。正式任务用具名角色，在本机核对注册表、各角色首次正式任务的客户端模型/档位和指令。每轮最多四个子 Agent，每个文件一个写入者。save_engine 负责格式与写入，game_data 负责数据和规则，solver / solver_worker 负责搜索，frontend / ui_designer 负责交互，qa 独立验收，security_reviewer 只读审查，devops 负责发布。按需调用 explorer 和 maintenance。模型故障及关键角色签核遵循 AGENTS.md。只把脱敏结论及可公开合成用例交给子任务。

真实备份与权限
5. 首次接触真实样本前，向我一次确认仓库外的本地副本目录、允许读取哪些文件、App/Regulation 版本、已有游戏内观察和只读授权。不要扫描我的磁盘寻找存档。原件、完整文件哈希、玩家或账号标识、导出内容、解密转储、含个人信息的截图、追踪和日志均留在本机私有位置；真实输入不进入模型上下文、公开 Git、Issue、PR、CI、artifact 或任何联网服务。若我只提供 A，先核验可读取的库存、预设和原样下载；其余项明确待验。
6. 保留独立原始备份，在离线工作副本中记录每个样本的实际起点与操作。已取得 A（基线）、A0（从 A 仅保存退出）、B（从 A0 新增一个原生命名预设）、C（从 B 的当前配装再次新增）。每次完整退出后复制。游戏的「保存至默认」连续新增时按 docs/PRIVATE_COMPARISON.md 核对两次新增。单独改名须有游戏独立操作或其他可复核证据。记录已占用存档槽、角色、容器、当前装备和六槽顺序，用独立游戏观察填写相应清单。已获得的只读授权仅涵盖副本核对；启动游戏、替换游戏使用的文件或运行修改版存档验收由我操作，或另获明确授权。
7. 在授权目录运行现有离线浏览器比对器以及 A/A0、A/B、B/C 三组独立规范化差分。使用固定类别的脱敏报告。分别核验“与游戏观察相符”“差异只在预期区间”“独立重读相符”。任何缺失、歧义或版本不匹配均记录为未知或失败。按具体缺口集中申请最小补充样本，例如名称字符与容量边界、满容量、跨角色、深夜、覆盖与删除。严禁因合成样本通过便将真实版本标为可写。

实现和实机验收
8. 仅根据已核实的布局、名称、容量、解锁、实例引用和校验规则实现限版本事务。只允许玩家已持有的遗物。保留未知字段、当前装备、非目标槽和原始字节。覆盖新增、复制、改名、明确覆盖及删除、多角色批量、无修改导出、过期指纹、损坏拒写、重新导入后继续编辑。把失败转成可再现的合成测试，不得提交真实游戏数据。每项修改经所有者修复、QA 与独立安全复核后再开放相应能力。
9. 在 Windows Chrome/Edge 以静态候选产物核验导入、正负筛选/排除、3/6 槽手动与智能配装、锁定位、叠加/诅咒、超时/取消、草稿、导出及断网重新导入。对每个修改版产物执行允许区间比较和独立重读；任一不变量失败即拒绝下载。之后与我集中完成离线副本加载、切换新预设、保存退出、重进、重新导入游戏再次保存的副本及恢复原始备份。逐项核对原有预设、库存、进度和非目标数据，并记录脱敏结果。

交付
10. 从最新 develop 建 feature/* 或 fix/*，提交 Conventional Commits，经真实 PR Quality 与分支保护后合入 develop。维护 PROGRESS.md、TASKS.md、DECISIONS.md、HANDOFF.md、DEPLOYMENT.md 与 docs/agent-execution-log.md，附代码 SHA、测试环境、结果、剩余证据及恢复命令。用户等待期间继续独立可做的工作，不重复询问已授权事项。
11. 产品维持纯前端 Local-first 架构。首次生产发布仍须全部 P0 实机验收通过，并另获我明确授权。按发布手册检查独立生产环境、DNS、SSH、Secrets 和 HTTPS。仅发布同一 SHA 已测静态产物，核对线上 /.release、静态资源、Worker/WASM、浏览器工作流和回滚证据。任何修改不得影响 admin-web 或其他站点。
12. 最终按 Goal 的 P0 清单逐项交付已验证/待验证、对应证据、版本与已知限制。只有全项满足才标记完成；遇到必须由我操作或授权的门槛，交付一份集中清单，并保存恢复点。
```
