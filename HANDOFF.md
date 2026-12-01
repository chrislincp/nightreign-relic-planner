# Windows 设备接续指南

## 预设编辑与首次发布候选

从 `7e5c2a9` 接续的[预设管理 PR](https://github.com/chrislincp/nightreign-relic-planner/pull/9)包含跨角色的单存档槽 100 套上限、18 位名称校验、按物理记录改名及确认删除。草稿沿用自己的命名规则。原生变更保留在当前导入会话，导出页显示待写入记录，原样下载仍使用输入字节。

候选分支已接入单条新增的修改版 .sl2 导出。Worker 从原始文件重新识别布局、生成新文件，只放行通过密文、明文字段、独立记录和全存档重读校验的结果。已授权的本机只读预检中，双候选输入保持只读，后续唯一布局输入有合格的深夜配装。真实备份仅用于静态预检。已有预设改名和删除的持久化仍需游戏产生的对照。短名改名应独立于删除取样，删除时记录此前选中哪条及目标的位置。

游戏观察已确认总数、同名、空六槽、多角色和默认一览的变更名字、删除与调整顺序入口。两组新增对照均显示空记录的容器编号为全一、既有顺序计数全体加一、新增项计数为零，且游戏同时更新了选择器。删除后的空行形态、非选中项／当前项删除后的选择器和顺序、单独改名后的名称尾部仍需独立证据。双候选槽维持拒写。原生变更导出须有可靠的输入格式匹配、字段允许区间、独立重读及安全复核。

回选旧预设的证据来自两个连续备份。第一位角色选回旧预设后，第二位角色新增了一条。后份中第一位角色的选择和六槽均对应旧行，先前的所有物理行保持位置且顺序值各加一。独立复核接受这一组合推断。正式站首次加载时先观察原选中项和六槽，再切换到新增项，验证游戏实际接受该状态。

仓库的 production 环境只允许 main。仓库开关与生产 Secret 配置需所有者确认。用户约定在正式网址导出候选后亲自离线验证并恢复原档，步骤见 [离线验收](docs/OFFLINE_ACCEPTANCE.md)。稳定版验收仍待完成。

独立安全复核已签核单条新增导出。GitHub 功能提交 `955babc` 与本机复审提交 `c455854` 的 Git tree 一致。两项修复覆盖跨角色供具来源歧义和角色头保留字节。合并 main 前还需补齐已有预设改名、删除的游戏操作对照，核对生产配置，并复核完整待发布版本。用户在正式站执行的最终游戏内验收安排在部署后。

Windows 最终本机集成通过格式、ESLint、类型检查、217 项 Vitest、生产构建及 27 项 Chromium E2E。新建的只读对照工具可在获得三个阶段副本授权后核对单独改名、删除，命令见[私有对照](docs/PRIVATE_COMPARISON.md)。远端构建和发布状态以 PR 检查及正式站 `/.release` 为准。

## 当前协作恢复点 · 2026-12-01

当前功能提交为 `1bd2a71`，在已合入 develop 的 `1ed1751` 上增加匹配策略。已有本地修改时先保留当前工作区，再按以下命令取得包含该功能的分支。

~~~powershell
git fetch origin
git merge-base --is-ancestor 1bd2a71 origin/develop
if ($LASTEXITCODE -eq 0) {
  git switch develop
  if ($LASTEXITCODE -eq 0) { git pull --ff-only origin develop }
} else {
  git switch feature/solver-match-strategies
  if ($LASTEXITCODE -eq 0) { git pull --ff-only origin feature/solver-match-strategies }
}
git status -sb
git log -1 --oneline
~~~

|已交接功能|复验入口|
|---|---|
|544 个词条 ID 的简中配置，正负词条配对展示，十位角色的图像选择器|导入备份后在仓库、预设管理、手动与智能配装之间切换，核对学者可选及词条颜色。|
|手动配装按遗物汇总六槽；智能配装支持同组择一、多组同时满足及必带遗物|指定一个普通遗物，添加两组目标，检查普通与深夜槽、锁位和单件遗物命中的目标组数。|
|已解锁时默认深夜，成功结果省略容器失败提示，60 秒时限下区分部分结果与无解|修改目标后重新求解。合成复现命令为 `node tests/performance/solver-timeouts.mjs`。用户遇到超时的具体目标与库存组合仍待在本地备份上复测。|
|智能配装的「覆盖优先」与「数量优先」|在高级设置切换策略，重新生成后对照每套的覆盖组数、原始出现次数和单件最高命中组数。|

`1bd2a71` 在 macOS 上通过格式、Lint、类型检查、静态构建和 143 项单元测试，1 项 Windows 专用测试跳过。Chromium 与 WebKit 分别通过 22 项端到端测试。

**Windows 复验匹配策略。** 运行下方的合成测试基线。五组深夜目标的回归中，第五组最少 0 次、优先权重为 1。覆盖优先应选覆盖 5/5 组、出现 7 次的组合，数量优先应选覆盖 4/5 组、出现 8 次的组合。把第五组最少次数改成 1，两种策略都应满足全部五组。将第一组的原始次数上限设为 2 后，逐项检查对该上限的遵守情况。另可在获得授权的 Windows 备份上记录两种策略的排名及用时。基准命令见[求解器基准](docs/SOLVER_BENCHMARK.md)。

### 尚待取得的真实存档证据

真实存档与写入门槛仍未通过：Windows 授权副本的读取与游戏观察已有记录，但候选活动配装表仍有歧义；尚缺名称/容量边界、独立写入允许区间、网站修改副本的离线游戏加载/切换/保存重进/恢复原档验收，以及对这些结果的独立安全复核。原件继续留在本机私有目录，任何修改版存档验收须按 [离线验收清单](docs/OFFLINE_ACCEPTANCE.md) 的授权步骤进行。合成测试通过不构成真实版本可写或发布批准。

## 上次 Windows 实机验收

Windows 已从 `develop` 的 `1f97a19` 接续。实机报告版本为 App 1.03.3 / Regulation 1.03.5。本轮「保存至默认」连续新增两条配置，用户已完成当前采样。Windows 结果见 [项目进度](PROGRESS.md) 与 [PR #3](https://github.com/chrislincp/nightreign-relic-planner/pull/3)。

### 无人值守恢复点

- 本机已有四份经授权的只读副本。游戏画面的独立观察与两份分类报告保存在本机私有记录中。新会话先核对 PR #3 和最新 develop，再读取 PROGRESS.md。复现时沿用用户指定的副本及授权范围。
- 实际链 A0/B/C 因 A0 的双配装区得到 `unknown`。跨过 A0 的 A/B/C 端点核对得到 `match`。A→B 仅属性可唯一对应，B→C 的完整原始引用一致。C 的库存总数、角色、六槽及可辨颜色与游戏画面相符。
- 目前可以使用仓库、筛选、手动／智能配装、网页草稿及原样下载。允许原生变更的配置仍为空。现有样本不能确定双表中的活动表，也未解释正常保存与新增时全部表外变化。已解析行号与名称、容量和记录顺序字段仍需要独立证据才能制定写入允许区间。
- 下次实机验收优先记录名称输入实际接受的字符与长度，以及一个可辨别的槽位调整在单独离线工作副本中保存、重进后的表现。若菜单只提供「保存至默认」，保留“改名操作未知”。后续写入还需独立读取器、安全复核、明确的离线工作副本验收和原备份恢复。首次生产授权在实机 P0 完成后单独办理。

|P0 项目|本轮验收状态|
|---|---|
|导入、库存与筛选|授权基线和两份新增副本可读，目标库存总数与游戏观察一致。A0 保留库存，配装区未知。|
|手动配装和草稿|三槽规划与锁定、已有六槽配装、模式切换和临时草稿的恢复已在 Windows 浏览器验证。真实解锁标志仍待确认。|
|智能配装|合成独立穷举 oracle、超时和取消通过。授权副本的普通配装可求解并应用。实际未知叠加效果仍按未知展示。|
|原生预设管理与导出|两次游戏新增记录可核对，原样备份、校验导出及重导入通过。新增、复制、改名、覆盖、删除与批量写回仍在门禁内。|
|离线游戏验收|已观察游戏生成的预设。网站生成的修改版仍待离线加载、切换、保存重进和恢复原档验收。|
|工程与部署|Windows 合成、三浏览器 E2E、Ubuntu 隔离发布和回滚由 PR 证据记录。首次生产发布仍需实机 P0 完成及明确授权。|

## 在 Windows 获取项目

新设备在 PowerShell 的代码目录运行：

~~~powershell
git clone --branch develop https://github.com/chrislincp/nightreign-relic-planner.git
Set-Location nightreign-relic-planner
~~~

已有仓库先用 `git status -sb` 核对工作区。干净时运行 `git fetch origin`、`git switch develop`、`git pull --ff-only origin develop`；已有修改或分支分叉时先保留现场。用 `git log -1 --oneline` 确认提交，打开仓库根目录，将 [Windows Codex 长任务描述](docs/WINDOWS_CODEX_TASK.md) 中的整个代码块粘贴到新会话。下一次代码改动从最新 develop 建 feature/* 或 fix/*。

## 先在 Windows 建立合成测试基线

项目版本为 Node 24.22.3、pnpm 10.34.9。先联网安装对应工具和依赖，再进行离线存档验证。在仓库根目录执行：

~~~powershell
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
~~~

任一步返回非零退出码时先处理该步。测试使用合成文件。开发工作台可用 `pnpm dev --host 127.0.0.1` 打开。验证静态构建时用 `pnpm preview --host 127.0.0.1`，地址以终端输出为准。部署隔离测试依赖 POSIX 的 fcntl 和 Nginx，由仓库的 Ubuntu CI 执行。

本机多个工具版本共存。新 PowerShell 窗口可用以下命令恢复本次进程的 PATH，然后复核版本。完整构建包含 `dist/third-party-notices.txt`。其他设备可直接使用 PATH 中符合上述版本的 Node 和 pnpm。

~~~powershell
$node24 = Get-Command node.exe -All | Where-Object { (& $_.Source --version) -eq 'v24.22.3' } | Select-Object -First 1
$pnpmBin = Join-Path $env:LOCALAPPDATA 'nightreign-tools/pnpm-10.34.9/node_modules/.bin'
$env:Path = "$pnpmBin;$(Split-Path $node24.Source);$env:Path"
node --version
pnpm.cmd --version
~~~

## 真实备份准备和只读核对

先让用户在 PC Steam 游戏中退出游戏和云同步，备份原始 NR0000.sl2，并将工作副本放到仓库之外的本地私有目录。需由用户明确授权本机只读核对后，才能读取这些副本。不要将存档、解密数据、原始名称、账号标识、路径、完整哈希、截图或浏览器跟踪加入 Git、Issue、PR、终端共享日志或构建产物。

建议用记事本在私有目录创建 expected.json，以实际游戏观察值填写。测试工具必须同时独立对照游戏记录，不能用解析器输出反过来生成预期值。

|文件|用户在游戏里的操作|
|---|---|
|A.sl2|作为基线，记录版本、各槽库存、装备和原生预设。|
|A0.sl2|从 A 状态只保存退出，用于识别正常保存产生的变化。|
|B.sl2|从基线状态只增加一个新预设，使用现有遗物并保持当前装备。本轮起点是 A0。|
|C.sl2|记录从 B 出发的实际操作。本轮从相同配装再次「保存至默认」，生成第二条预设。|

每次完整退出游戏后再复制文件。收到用户指定的本地目录及只读授权后，在同一 PowerShell 窗口设置目录（以下为示例）并执行：

~~~powershell
$env:LOCAL_SAVE_DIR = 'D:\NightreignPrivateSamples'
node scripts/compare-backups.mjs "$env:LOCAL_SAVE_DIR/A.sl2" "$env:LOCAL_SAVE_DIR/A0.sl2"
node scripts/compare-backups.mjs "$env:LOCAL_SAVE_DIR/A0.sl2" "$env:LOCAL_SAVE_DIR/B.sl2"
node scripts/compare-backups.mjs "$env:LOCAL_SAVE_DIR/A.sl2" "$env:LOCAL_SAVE_DIR/B.sl2"
node scripts/compare-backups.mjs "$env:LOCAL_SAVE_DIR/B.sl2" "$env:LOCAL_SAVE_DIR/C.sl2"
node scripts/verify-private-backups.mjs --add-twice "$env:LOCAL_SAVE_DIR/observed-adds.json" "$env:LOCAL_SAVE_DIR/A0.sl2" "$env:LOCAL_SAVE_DIR/B.sl2" "$env:LOCAL_SAVE_DIR/C.sl2"
~~~

文件名按本机授权副本替换。compare-backups.mjs 输出规范化字节差异，本轮另比较 A0/B。verify-private-backups.mjs 在断网 Chromium 中对照库存与预设。上面的实际起点 A0 返回 unknown。另用 A 替代第一个备份参数可以比较 A/B/C 的端点观察，该组跨过一次正常保存。连续新增与单独改名使用各自的观察清单，见 docs/PRIVATE_COMPARISON.md。

Windows 游戏操作逐项清单和 expected.json 格式见 docs/OFFLINE_ACCEPTANCE.md 与 docs/PRIVATE_COMPARISON.md。测试结果只提交脱敏结论、游戏版本、Git SHA、通过/失败项目与证据位置。真实文件继续留在本机私有目录。

## 当前功能范围和门槛

现有应用包含本地存档解析、普通/深夜遗物仓库、手动配装、精确 Top-K 搜索、网页草稿、原生预设读取，以及原始备份和校验后字节一致副本下载。自动化覆盖和限制见 docs/QA_RESULTS.md、docs/PERFORMANCE.md、docs/SOLVER_BENCHMARK.md、docs/SECURITY.md。

App 1.03.3 / Regulation 1.03.5 已有授权副本的库存总数、两次新增与六槽显示证据。解锁状态、活动表选择依据、全部词条规则和非目标字段的更新语义仍待确认。verifiedProfiles 为空，原生写入须另行验证。

只有实际游戏证据、独立允许区间复核和安全审查齐全后，才能实现并讨论原生写入。修改后的副本还必须在离线游戏中验证加载、预设切换、保存退出、重新进入、再解析和恢复原备份。首次正式生产部署另外需要全部 P0 实机通过和用户明确授权。部署步骤见 DEPLOYMENT.md。

## 返回协作线程

将脱敏结果写入进度文档，并经功能或修复分支的 PR 合回 develop。A/A0 比较发现，正常保存后实例句柄可变，A0 中两处配装区都能通过现有结构检查。实际采样顺序是 A→A0 保存、A0→B 新增、B→C 再新增。使用 [连续新增核对器](docs/PRIVATE_COMPARISON.md) 和游戏观察复核 A/B/C，同时保留 A0 的读取歧义。改名及写入所需的独立允许区间仍待证。生产门槛见 [部署手册](DEPLOYMENT.md)。
