# Nightreign Relic Planner — P0 完整交付与 Git Flow / CI/CD Goal（v2）

## 1. 任务与最终目标

你是该项目的主开发 Agent。持续开发一个可部署到公网、但存档在浏览器本地处理的《艾尔登法环：黑夜君临》遗物管理与智能配装工具。以 PC Steam 原版 NR0000.sl2 为 P0 支持范围，简体中文为默认界面。最终交付不是演示页面，而是可以导入真实存档、查看普通及深夜遗物、手动配装、按目标词条自动求解、保存多个角色的游戏原生命名预设、导出完整存档，并在游戏内看到和切换预设的可用产品。

仅使用玩家已经持有的遗物实例；不得生成、复制、删除、修改遗物及其词条，不得修改角色属性、进度、货币、账号标识、解锁状态，不得接触游戏进程、注入代码、绕过反作弊或宣称改档无封禁风险。实机验证使用本人授权的备份存档、离线环境。未经明确授权不得操作真实存档或启动游戏。P0 不支持主机存档、MOD 专用格式及云存档自动同步，未知格式默认拒绝写入。

## 2. 工程执行方式

1. 先检查当前仓库、已有代码、AGENTS.md、工具链及测试；有可用基础则增量开发，不擅自覆盖既有工程。新工程默认 React + TypeScript + Vite + pnpm，Node 使用当前兼容 LTS（优先 24），严格 TS；若已有稳定包管理器则保持一致。
2. 使用真实子 Agent（如环境支持）分工：A 存档格式与读取/写入；B 游戏数据与规则；C 求解器；D 前端及交互；E 独立测试、安全、验收审查。主 Agent 负责类型契约、接口边界、任务编排、合并、验证；子 Agent 使用隔离分支/worktree 或明确的目录所有权。若不支持子 Agent，明确记录并由主 Agent 按角色顺序执行，不虚构并行任务或模型配置。
3. 按阶段推进，完成一阶段自动进入下阶段，避免仅因完成局部任务结束 Goal。遇到外部资源或实机授权阻塞，记录可复现证据，转做独立未完成任务；只有全部可独立工作完成且确需用户介入时才汇总阻塞。不得伪造实机、测试、部署、搜索或子 Agent 结果。
4. 保存 AGENTS.md（若已有则补充）、docs/ARCHITECTURE.md、docs/SAVE_FORMAT.md、docs/GAME_RULES.md、docs/SOLVER.md、docs/SECURITY.md、docs/TEST_PLAN.md、docs/THIRD_PARTY.md、PROGRESS.md、TASKS.md、DECISIONS.md、HANDOFF.md。持续更新当前进度、证据路径、下一步、未验证事项和恢复命令。将真实存档、解密数据、私密标识和日志排除在 Git、CI artifact 及公开构建之外；初始化 .gitignore 覆盖 *.sl2、*.sl2.bak、私有 fixture 目录、.env.local、密钥与临时日志，使用明确允许的合成 fixture 白名单。
5. 可独立完成的工作持续推进；不要通过不断扩大 P1/P2 范围逃避 P0 验收。不得擅自发布公网、花费资金或创建需要用户许可的外部资源。允许在目标仓库内建立分支、提交、推送及创建 PR，非生产分支持续推进；首次生产发布须通过 P0 实机验收并取得用户明确授权，之后已授权合并 main 的提交自动发布。不得自行绕过生产审批或分支保护。

## 3. 上游研究与许可审查（先做）

- https://github.com/metinc/nightreign-relic-browser （MIT；React/TS/Vite，客户端解析、Rust WASM 组合求解）
- https://github.com/tonydavis629/nightreign-relic-vault （MIT；只读解析、min/max 叠加、词条优先级、诅咒惩罚、求解与测试）
- https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor （MIT；Python 存档读写、容器和预设管理）
- https://github.com/Hapfel1/er-save-manager （Source Available；仅在许可明确允许时复用，否则仅参考公开行为和文档，不拷贝受限代码）
- https://github.com/ParaphrazeTutorials/nightreign-data-tools （先检查代码、数据及资产的各自授权）
- https://eldenring.wiki.gg/wiki/Nightreign:Deep_of_Night （机制辅助参考）

锁定具体 commit/release，记录许可证、原始来源、适用游戏版本、改动、是否可分发；MIT 代码保留版权声明和许可。不要直接执行上游未知脚本或安装未审计的依赖；不要引入遗物生成、进程注入、反作弊绕过模块。对游戏原始图像、文本、参数文件和第三方数据分别核查分发权，不能从代码许可推断游戏资产许可。优先使用原创 UI 图标、合法可分发数据；来源不明内容不得进入公开发行版。

优先评估以 Relic Browser 的 MIT 核心作为读取/求解基础并接入独立 UI，以 Save Editor 的许可兼容预设逻辑作为写入实现参考。首阶段必须验证读写格式是否兼容当前目标游戏版本，不能仅凭 README 宣称支持。确定实际可用的方案后写 ADR，避免不必要的重写或整体搬运上游 UI。

## 4. 技术架构

推荐 Vite SPA 静态部署，React + TypeScript；UI 库可选 Ant Design 或现有成熟组件库，TanStack Virtual（大列表）、Zustand（UI 状态）、IndexedDB/Dexie（草稿、模板与设置）、i18next（中文优先、英文数据回退）、Zod（输入/跨模块边界），Vitest + Playwright。不要引入 Taro（本项目是独立 Web 工具）。依赖以实际审查结果为准，不为技术栈堆砌库。

模块划分：src/app、src/pages、src/features/{save-import,relic-inventory,manual-builder,auto-builder,presets,save-export}、src/domain/{save,relic,effect,vessel,build}、src/services、src/workers、src/storage、src/i18n、data、crates/（若使用 Rust）、tests、scripts、docs。目录使用 kebab-case，统一 @/ 路径别名，避免深层相对路径；禁止 UI 直接操作存档二进制或绕过领域校验。存档 parser/writer 和求解器与 UI 解耦。

存档读取 File API/ArrayBuffer，Worker 执行解析和求解，提供进度、取消、超时、错误分类。优先复用经过测试的 TypeScript/Rust/WASM；以基准测试决定是否迁移热点至 Rust WASM，避免为了 WASM 而重写。存档所需加密/校验采用经过审查并符合实际格式的实现，不能猜测加密方式、固定偏移、记录长度或校验算法。正式版本必须纯前端、Local-first，静态部署到既有 Nginx，禁止业务服务端、数据库、文件上传 API、AI API；Node/Rust 仅用于本地开发与 CI 构建。禁止向任何远程服务器、第三方 SDK、遥测、AI API、错误日志发送存档、账号 ID 或导出内容。默认只在内存保留原始字节；本地持久化仅保存经授权的草稿与设置，提供清空选项，不默认持久化存档原文件。线上构建禁用外部遥测，配置 CSP，按需加载本地资源。生产包提供隐私说明。P0 核心功能在页面资源加载后不依赖网络请求。

领域契约（字段为逻辑模型而非猜测的二进制布局）：
- SaveDocument: format, supportedVersion, sourceHash, slots[], parseDiagnostics, writeCapability。
- SaveSlot: slotId, relics[], unlockedHeroes, unlockedVessels, deepUnlockState, presets[], activeLoadouts（可识别时），unknownFields 不作为可写字段。
- Relic: stableInstanceId（按真实记录身份解析，区分同词条的不同遗物）, itemId, kind(normal/deep), color, quality, positiveEffects[], negativeEffects[], favorite?, source?, rawReference。不可根据名称或 effectId 推断实例身份。
- EffectDefinition: effectId, localizations, polarity, tier, applicableHeroes, stackGroup, stackRule, cap?, conditions, evidence, dataVersion, confidence。未知词条保留原始 ID、标明未知，不丢弃、不臆造。
- Vessel: vesselId, heroEligibility, unlockState, normalSlots[], deepSlots[]，槽位支持颜色集合、通配、类型、开放状态，数据驱动。
- Build: slotId, heroId, vesselId, mode, orderedSlotAssignments[], name?, targetRules?, sourceSaveFingerprint。
- PresetPatch: 新增/改名/明确覆盖/删除目标原生预设，含原始目标引用与预期前置状态；只有验证成功的变更可执行。

区分存档角色槽（save slot）与出击角色（hero），不得混为一谈。禁止跨存档槽引用遗物；不同预设之间是否允许共用同一遗物由真实机制决定，不能把预设间的共用误判成同一套配装重复。

## 5. P0 功能需求

### 5.1 导入与解析
- 拖拽/选择 .sl2，文件大小限制、签名及结构检查、可读/可写能力识别、校验错误提示，禁止将扩展名视为可信证明。
- 识别多个存档槽、普通/深夜遗物、颜色、品质、固定/随机来源（可验证时）、正面词条、诅咒、收藏、真实实例 ID、角色/容器解锁状态、已有原生预设及当前配装（可验证时）。
- 不支持/未知版本允许在可靠条件下只读；任何写入歧义均 fail closed。解析失败不显示伪造空数据，不覆盖当前会话。
- 提供导入概要、数据完整性诊断、原始存档备份下载；不展示无关的私人账号标识。

### 5.2 遗物仓库
- 搜索名称、中文/英文词条、effect ID；颜色、品质、普通/深夜、收藏、使用/引用状态、角色适用性（未知状态需提示）。
- 正负词条独立筛选；组内 AND/OR、组间 AND，包含任意/全部、排除任意、词条等级/范围；组合筛选可保存模板和重置。
- 支持目标槽位匹配，按目标命中数、游戏内获得顺序（可验证时）和词条数排序；虚拟列表、详情、空状态、未知词条显示原始 ID。
- 收藏等信息只读；不提供真实遗物删除、修改或售卖操作。

### 5.3 手动配装
- 选择已解锁出击角色、容器及普通/深夜模式，普通 3 槽，深夜额外 3 槽（仅在实际已解锁时开放）。容器颜色、通配规则、普通/深夜类型及角色适配来自数据。
- 槽位点击选择、拖拽（桌面增强）、清空、替换、锁定；同一套配装不能重复使用同一真实遗物实例，普通和深夜不能混放；规则在领域层及 UI 双重校验。
- 实时汇总原始词条次数、有效叠加次数、角色适用性、条件触发、诅咒与冲突原因；未知叠加规则显示待确认，不作为已证实生效次数。
- 支持已有预设载入、复制为草稿、手动锁定部分遗物后自动补齐。未解锁或未知解锁状态不得生成可写预设，可靠只读规划可单独标示。
- 切换普通/深夜视图时不擅自丢弃已有隐藏深夜槽位，原生预设序列化按真实结构验证。

### 5.4 智能配装
- 目标词条支持必选、加权优先、必排除、尽量避免，词条最少/最多有效次数、具体 effect ID/经过验证的同族 tier 选择、正负词条约束、禁用全部诅咒/按诅咒权重惩罚、指定/锁定遗物、候选容器（单个或全部已解锁）、返回 Top 10/20/50/100。
- 硬约束：槽位颜色/类型/角色/解锁合法、每个实例最多一次、锁定位满足、所有必须条件满足、禁止词条不得出现、目标计数上下限满足。软约束：优先词条的有效次数加权、负面惩罚、浪费或已验证无效叠加惩罚；同分稳定排序。不要把主观评分称作真实伤害提升。
- 正负词条的原始出现次数与有效次数分别建模；排除词条默认按原始出现，必须/优先目标按经验证的有效次数。未知叠加效果不虚报达标；允许用户另选原始出现次数模式并明确提示。
- 先构建每槽合法候选集、词条位图/稀疏计数和约束索引；以锁定/候选最少槽位优先的 DFS/分支定界为默认评估方案，允许采用现成 MIT Rust/WASM 求解器或其他经测试的精确求解器。以可证明的可行性剪枝及乐观评分上界剪枝，使用大小为 K 的最小堆维护结果。必须处理跨普通/深夜的叠加及不同槽位身份。只有可证明不影响可行性及 Top-K 时才使用支配剪枝；不能简单按单个遗物分数截断后宣称全局最优。
- 完全求解时可标记精确 Top-K；超时/取消/采用启发式时明确标记部分结果或近似，绝不称为已证明最优。若无解，区分已证明无解和未完成搜索；诊断槽位候选缺失、目标不足、条件互斥、未解锁等，提供用户可选的放宽方案；不自动放宽硬约束。最接近结果单独展示，不可标为满足全部要求。
- 同一容器等价槽位可以按已证实等价规则去重，不误删具有不同实际效果/顺序的方案。结果展示容器、每槽遗物、命中明细、有效叠加、负面词条、评分构成、求解状态，支持应用到手动配装、保存草稿/原生预设。支持取消、进度和稳定输出。

### 5.5 游戏原生预设与导出
- 网站草稿与游戏原生预设分别管理；网站草稿允许中文，游戏名称严格依据游戏实际字符白名单、编码、最大字符/字节长度、空格、数字、符号、重名规则和容量验证。不得擅自假设 ASCII 全部可用或写死长度。通过许可兼容实现、实际游戏生成样本和二进制差分验证；未验证则禁用对应写入功能。
- 支持新增、改名、复制、覆盖指定已有预设、删除预设（仅预设记录，不删除遗物），一键/手动配装均可保存，多角色/多套预设一次批量导出。删除/覆盖明确确认；不能自动淘汰旧预设、静默截断名字或改变当前装备。默认保持 active loadout 不变，除非未来单独授权实现。
- 原始文件只读，所有变更在内存副本中构建，导出前显示新增/改名/覆盖/删除记录和受影响的角色槽位。
- 按真实格式修改预设允许区间及其必要结构元数据，重建正确的校验和/加密/容器元数据（如需要），未知字段原样保留。不得使用固定偏移盲写，不得大范围重序列化未知数据。原始字节不修改。
- 对导出产物使用独立读取路径或参考解析器二次验证；对解密/规范化后的原始与导出内容做逐字段及二进制允许区域比较，确认只有预设及必要格式元数据发生变化，验证完整性、引用、容量、名称与每个非目标存档槽；加密随机性导致外层字节差异不等于游戏数据改动。任一不变量失败均禁止下载。
- 无修改导出应直接返回原始字节或验证等价；用户选择下载新 NR0000.sl2 和原始备份，不自动覆盖本地文件。提供校验摘要和恢复说明（退出游戏，备份原始文件，确认云同步可能冲突，离线使用副本验证，失败恢复原备份）；禁止指导绕过反作弊。不能保证联网安全。
- 重新导入导出文件后应读到完整一致的新增预设及原有数据，并能继续增量编辑。原始存档已变更时要求重新导入并核对引用，禁止把过期导出覆盖更新后的游戏进度；离线网页不能自行感知磁盘变化时明确警告。

## 6. UI 与产品体验

桌面优先，简体中文默认，响应式适配窄屏。风格使用原创深色、低饱和金色/灰色视觉语言，避免未经授权直接复刻游戏素材；支持清晰的颜色文字/图标而非仅靠色彩区分。
- 首页/存档工作台：导入区、隐私说明、当前存档槽、遗物统计、版本/可写状态、备份入口。
- 遗物仓库：左侧或折叠筛选面板、虚拟化遗物列表/卡片、右侧详情。
- 手动配装：角色/容器选择、3/6 槽、目标槽筛选、遗物候选、实时词条汇总、锁定及补齐入口。
- 智能配装：条件编辑器、可折叠高级设置、求解进度、Top-K 结果、条件解释、应用/保存按钮。
- 预设管理：区分网站草稿与游戏原生预设，按角色/容器分组，查看当前变更清单、撤销未导出改动。
- 导出页：验证状态、变更范围、备份下载、导出及恢复说明。所有状态具备加载、空、错误、未知及不可写反馈；键盘可操作、可访问性和可读性达标。

## 7. 开发阶段及验收门槛

Phase 0 — 仓库初始化、Git Flow 与 CI 骨架、调研/验证底层可行性。产出许可报告、格式与目标版本清单、原生预设结构研究。用合法获得的自有备份样本，完成只读解析 PoC；研究用游戏生成的一组对照存档，先证明单条预设新增/改名的格式与完整性验证。没有真实样本时完成可独立的研究及测试架构，列出最小样本需求，不能假装已通过实机。

Phase 1 — 读取与数据层。构建 parser/Worker、规范化领域模型、版本化词条/规则数据、完整仓库页面；真实样本与参考实现逐项比对，未知字段不丢失。构建可重复测试 fixtures（合成/脱敏且确认允许分发）。

Phase 2 — 手动配装。完成容器、槽位、角色适用性、叠加/诅咒展示与验证，已有预设导入，草稿持久化。

Phase 3 — 智能配装。实现硬/软约束、Top-K、精确性状态、诊断、锁定补齐，完成算法测试及性能优化，先确保正确性再追求速度。

Phase 4 — 游戏预设写入及导出。实现事务式 patch、名称/容量/引用校验、备份、独立验证、允许区域 diff、导出文件。通过批量、多角色、重名/容量、无修改、损坏/未知版本、重复导入等测试。

Phase 5 — 端到端及产品发布准备。完成真实存档的集中离线实机验证、UI E2E、性能、隐私、安全、跨浏览器、部署和恢复文档。P0 验收不通过不得宣称完成；若仅缺用户实机授权，明确标为待验收并提交完整可复现步骤及证据，不自行操作真实存档。首次实际生产部署需授权。

Phase 6 — CI/CD 与生产发布验收。完善第 11–15 节的发布链路，先在非生产分支通过真实 CI 与隔离部署脚本测试；准备 DNS、独立部署用户、Secrets、Nginx HTTPS 配置及回滚。取得用户授权并确认 P0 真实存档与实机验收通过后合并 main，验证 Actions、HTTPS、release SHA、静态资源及 WASM 和核心链路；记录真实 URL、运行记录与回滚验证。若缺服务器权限、Secrets 或授权，完成其余独立工作并明确标记生产部署待验证。

## 8. 测试与性能要求

- Unit：二进制边界、截断/损坏、恶意文件、不同版本、空槽、重复 itemId 的不同实例、未知词条、正常与深夜区分、色槽通配、解锁状态、名字编码及长度、容量、原始数据不变。
- Solver：小型随机样本穷举 oracle 对比可行性、Top-K 及分数；覆盖 must/include/exclude、min/max、不同负面惩罚、同族/tier、非叠加、锁定位、同实例重复、跨角色与跨存档槽、等价去重、无解、超时与取消，固定种子可复现。
- Writer：无修改、单条新增/重命名/覆盖/删除、批量、多角色、多存档槽，解析→写入→重新解析、原始 hash 不变、所有非目标区域不变、独立校验通过。失败注入确保禁止输出损坏文件。
- E2E：导入→筛选→手动→智能→保存→导出→重新导入；正常/深夜两套完整链路，覆盖重载草稿、错误提示、离线运行、隐私（请求检查）。Chrome/Edge 桌面为 P0，验证 Safari 兼容性并标明限制。
- 初始工程性能目标（提案，需在明确基准设备与数据规模验证）：1000/2000/5000 个合成遗物基准；1000 遗物常见筛选 P95 < 100ms，解析常规有效存档目标 2s 内；1000 遗物典型深夜 Top-20 搜索目标 3s 内。复杂/最坏情况不保证该时限；默认可配置搜索预算（例如 10s），显示部分结果、可取消并保持 UI 响应，用户可延长预算。记录硬件、浏览器、数据分布、样本规模、平均值/P95、是否精确及内存，不用剪掉合法候选伪造性能。
- 安全：限制解析资源、Worker 内运行、边界校验、无远程泄漏、依赖审计、公开产物扫描、敏感 fixture 不入库。
- CI：typecheck、lint、unit、build、E2E、必要 WASM 测试、可重现版本和第三方许可声明；输出真实测试报告，不把跳过当通过。

## 9. 实机验证（必须取得用户授权）

尽量一次集中完成用户参与的验证。请求用户提供或授权使用当前版本的 PC Steam 备份存档，包含普通和深夜遗物、已解锁容器及已有预设；建议从游戏内操作生成 A/B 对照文件（相同原始状态下只新增一条名称简单的预设），如需字符/容量/深夜写入对照另列最小样本。真实文件只在本地私有测试路径处理，不提交仓库。不得未经授权修改真实存档、控制电脑或联网测试。

在备份及离线条件下验证：原始存档可加载；导入后库存及词条与游戏一致；普通和深夜分别生成符合约束的配装；新增多个角色预设并导出；用户授权后用副本替换进行实际游戏加载；名称、角色、容器、每槽遗物均一致；原有预设及游戏进度未变；游戏内切换新预设、保存退出再进入仍存在；将游戏再次保存后的文件重新导入，验证预设仍正确；恢复原始备份并记录结果。保留本地脱敏证据与测试报告；无实机证据只能标记为代码/自动化验证通过，不能称完整交付。

## 10. 最终交付与完成条件

必须交付：完整源代码、可运行开发环境及静态构建产物、依赖锁文件、数据更新脚本/版本记录、README（安装、使用、部署、隐私与存档备份恢复）、格式/算法/规则文档、第三方许可、自动化测试及基准报告、实机验收报告、未支持版本及已知限制、最终 HANDOFF。

P0 完成条件全部满足：真实文件读取得到普通/深夜遗物及角色/容器/已有预设；手动配装与正负筛选完整；智能配装仅用已有遗物、硬约束可靠、Top-K 解释清晰；合法命名并写入多个预设；安全导出并重新解析、非目标数据不变；当前目标版本的离线实机中正确看到且能切换原生预设并持久化；主要测试全部通过；能够静态部署且存档不离开浏览器；目标 GitHub 仓库的 Git Flow 与 CI 生效，正式发布经授权后自动构建部署至独立 Nginx 站点，线上 SHA 与提交一致，安全及回滚检查有证据。P1（配装对比、模板扩展、遗物价值分析）与 P2（分享、更多语言/平台）作为后续路线，不替代 P0。

若目标版本、名字白名单、解锁标志、预设布局、叠加规则等缺少证据，则标注未知并禁止相关不安全写入；不要为了达到完成指标猜测。持续执行直到 P0 全部达标或只剩明确且无法独立消除的用户授权/真实样本阻塞。最终逐条给出完成/未完成状态、实测证据、限制和下一步。


## 11. 仓库与既有部署体系（已确认事实及新项目默认方案）

- 目标仓库：`https://github.com/chrislincp/nightreign-relic-planner`（查询时为公开空仓库，默认分支名 main；首次操作先重新确认实际 refs，不假设 main 已有提交）。
- 参考仓库：`https://github.com/chrislincp/admin-web`（私有，只读参考，不修改、不向公开仓库复制私有文档、业务代码、环境配置或密钥）。参考 README.md、DEPLOYMENT.md 及实际 `.github/workflows/`、`deploy/` 中的发布实现；若本地已存在 admin-web，优先只读检查本地文件。参考仓库文档确认采用 main push → GitHub Actions 构建 dist → SSH → Nginx releases/current → 公网 `/.release` SHA 验证；当前实际 workflow 仍须审查，不假定它已采用完整 Git Flow。
- 新项目默认使用同一台既有服务器，独立域名 `nightreign.lincp94.com`、独立根目录 `/var/www/nightreign-relic-planner`、独立无 sudo 部署用户 `deploy-nightreign`；这些是拟定值，须由用户确认实际服务器与 DNS，禁止擅自修改 DNS、其他站点或服务器配置。
- 不复用 admin-web 的 SSH 私钥、部署账号权限范围、API proxy、环境变量或服务器业务进程。不改变 `/var/www/steam-admin` 或既有 Nginx 站点，不重启既有 API。新项目不需要额外购买服务器，不需要 Docker、Node 服务端或数据库。
- 参考 admin-web 的 Git SHA 版本标识、原子切换及线上验证思路，但本项目建议保留最近 3 个成功版本（含 current），失败自动切回先前版本。域名、保留数、权限和部署策略记录 ADR。若用户要求仅保留当前版本，则改用 Git revert 重新部署并记录回滚成本。

## 12. Git Flow 与持续开发

1. 检查 `git status`、remote URL、远程 refs、GitHub 权限和现有文件；不得覆盖用户改动、force push、重写已有远端历史或误推至 admin-web。如果仓库真正为空，建立最小安全初始提交和 main，包含 .gitignore、README、AGENTS、Goal 文档、CI 骨架或明确的初始化说明；首次 main 初始化不得自动部署未验收页面（生产 workflow 尚未启用或由 production 开关阻止）。若已有提交，则基于现状增量工作。
2. main 仅保存正式发布版本；develop 为日常集成分支；feature/*、fix/* 从 develop 创建并通过 PR 回 develop；release/* 从 develop 创建，完成验收后 PR 至 main，并同步回 develop；hotfix/* 从 main 创建，修复后 PR 回 main 并同步 develop。小型开发不强制每个极小提交单开分支，但禁止绕过主干质量门禁。
3. 子 Agent 在隔离 worktree/分支或约定目录中开发；主 Agent 审阅 diff、运行测试、处理冲突、提交 Conventional Commits、推送并创建 PR。非生产分支在用户授予本项目开发权限后可持续推进；只有 CI 全部通过且符合保护规则时才能合并。PR 说明写明背景、实现、测试、风险和证据；禁止伪造审查、伪造通过、关闭保护或使用管理员绕过。
4. 建议为 main、develop 配置 ruleset/branch protection：禁止 force push 和删除，必须 PR、必需的 CI checks 通过，按团队实际设审批；个人仓库不要设置无法满足的自审规则。首次初始化完成后开启保护，若权限不足提供准确 UI 操作步骤。生产分支合并权限与部署身份隔离；未收到用户授权不得自动合并正式发布 PR。
5. 版本采用 SemVer，创建 `CHANGELOG.md`、版本/兼容性说明。正式发布可创建 `v*` tag 和 GitHub Release（由用户发布授权覆盖）；tag 仅负责发布元数据，不重复触发生产部署。未完成实机验收的构建不得称为稳定版。
6. 定期检查远端 CI 状态、读取失败日志、修复再推送；不因创建 PR 或 workflow 文件就认为 CI/CD 已完成。禁止在公开仓库、commit、PR、日志或 artifact 中出现真实玩家存档、脱敏不足的记录、私有仓库内容、私钥及账号标识。

## 13. GitHub Actions CI/CD

建议 `.github/workflows/ci.yml`、`.github/workflows/deploy.yml`，以及独立的 `deploy/` 目录。若已有更可靠的流程，保持统一并记录调整。

### 13.1 CI 质量门禁
- PR 至 develop/main 与非生产分支 push 触发完整 CI；main push 触发发布所需全部检查。通过事件与 concurrency 避免无意义重复运行，取消过期的非生产 CI；部署不能随意取消到一半。
- 固定兼容 Node/pnpm、Rust toolchain/wasm-bindgen 构建工具版本和锁文件；使用 frozen lockfile，依赖缓存依据 lockfile/toolchain。第三方 Actions 优先固定可信版本或完整 commit SHA；默认 GITHUB_TOKEN `contents: read`，最小权限；不使用不可信 PR 的代码接触生产 Secrets，不使用危险的 pull_request_target checkout。
- 依次执行格式检查、ESLint、TS typecheck、Vitest、适用的 Rust cargo fmt/clippy/test、WASM 编译和集成测试、Vite 静态生产构建、Playwright E2E、第三方许可与隐私检查。CI 仅使用合成且可公开分发的 fixture；真实样本的实机及本地验证保持独立。需要 Rust 的检查不能被跳过后伪称通过。
- 生成与 SHA 对应的静态 dist artifact，含 HTML、JS、CSS、Worker、WASM、静态规则数据、`dist/.release`（精确 Git SHA）；扫描 artifact 不含 .env、私钥、真实存档、私有日志、账号标识；需要源映射时明确是否公开。
- 对最终产物运行静态服务器，验证 SPA 路由、WASM MIME/加载、Worker、资源路径、无远程数据上传。部署必须使用同一经过验证的 main 提交产物（同 workflow 的依赖 jobs 或可验证 artifact provenance/checksum），禁止重新构建未经测试的其他提交。CI 失败不得部署。

### 13.2 生产发布
- 仅允许目标仓库受信任 `refs/heads/main` 的 push（以及受限的 `workflow_dispatch` main 重试）；手动触发也不得跳过质量门禁或生产授权。使用 `production` GitHub Environment、部署分支限制；首次上线设置 `PRODUCTION_DEPLOY_ENABLED=true` 前不进入实际发布。是否启用 Environment 审批按用户决策与套餐能力确定；合并 main 即生产发布的常态必须在首次授权后才开启。
- 部署 job 使用独立 concurrency group，`cancel-in-progress: false`；服务器发布脚本使用互斥锁防止其他流程并发切换，校验 SHA、防止过期 workflow 将已上线新版本意外覆盖；回滚属于独立显式流程。
- 通过已验证 host key 的 SSH/SCP/SFTP 上传已校验压缩包与发布脚本；不使用 StrictHostKeyChecking=no，不打印密钥，不下载执行未知脚本。使用每次运行独立临时目录及清理；校验压缩内容不得越界、含危险符号链接或特殊文件。
- 在 `/var/www/nightreign-relic-planner/releases/<git-sha>/` 解包，核对 `.release`、index、assets、WASM 等必须文件，临时 symlink + 同文件系统原子 rename 切换 `current`。失败前保留原 current；失败后恢复原指向并验证。切换及验证完成前不得清理旧版本，成功后仅清理本项目目录内非活动且超出保留策略的 release，绝不操作其他应用目录。
- 公网 HTTPS 检查 `https://nightreign.lincp94.com/`、`/.release`（no-store，内容必须为准确 SHA）、代表性 JS/CSS/WASM 静态资源的状态/MIME、SPA 直接访问路径。增加生产 smoke test（使用合成数据，不上传任何真实存档）；失败须令 workflow 失败并自动恢复上一已验证版本，不能将 404、缓存的旧 SHA 或伪造的健康结果标为成功。首次发布若无旧版本则撤销失败切换并明确报告无可回滚版本。
- 编写 `deploy/release.sh`（参数严格校验、错误处理、路径保护、测试）、`deploy/nginx-site.conf` 模板、回滚脚本/受限 workflow 或操作说明、`DEPLOYMENT.md`。回滚后应重新核对线上 SHA 并记录 Git 与线上版本差异；需要长期恢复时使用 Git revert + 正常 CI 发布。不得未经授权执行真实回滚。

## 14. 服务器配置、隐私及 Secrets

- Nginx 独立 server_name 与 root `/var/www/nightreign-relic-planner/current`；只分发静态资源，没有 proxy_pass、API、文件上传处理或业务数据库。首次无 current 时明确 404/503，SPA 回退仅在 index 存在时生效，缺失的 JS/CSS/WASM 返回 404 而不是 HTML。WASM MIME `application/wasm`；index、规则版本指针和 `/.release` 禁缓存或强制重新验证；带内容 hash 的资源长期缓存。考虑旧页面懒加载旧 chunk 在切换后的兼容性（跨版本保留兼容资源、发布版本资源路径或受控刷新，不能仅靠保留旧 release 目录就宣称已解决）。
- HTTPS 用既有 Certbot/已核实通配符证书；先 `nginx -t` 再 reload，不覆盖其他配置。配置 CSP（同源脚本/Worker/数据与必要的 WASM 编译策略；不为省事打开任意 unsafe-eval）、nosniff、frame-ancestors、Referrer-Policy 等；若使用共享内存/多线程 WASM，验证 COOP/COEP 及浏览器兼容，否则单 Worker 即可。公开站点的 SEO 策略独立决定，不照搬 admin 管理端的认证与 noindex。
- 不接入分析 SDK、第三方字体 CDN 或错误上报；浏览器文件选择是本地读取，不是 HTTP 上传。服务端访问日志仅为正常静态请求，不应包含存档、文件名、遗物、ID、配装或用户私密数据；测试应用的 network trace。若未来实现 PWA，缓存更新必须避免新旧 WASM 与数据版本混用；PWA 不是 P0 阻塞条件。
- 服务器使用专用 `deploy-nightreign` 用户，无 sudo、无密码登录，目录写权限限于新应用；专用 ed25519 CI 密钥，公钥使用适当 restrict 约束，私钥仅存可信设备/GitHub production Environment Secret。不要覆盖既有 authorized_keys、不要复用 admin-web 的私钥，不扩大其他应用权限。通过服务器控制台核对 ed25519 Host Key 指纹再写入 known_hosts，非默认端口使用匹配格式。若 GitHub Runner 无法 SSH 连通，报告真实原因，由用户决定网络策略；不得自动对公网无限制开放 SSH 或关闭防火墙。

建议在目标仓库 Settings → Environments → production 配置以下 Secrets；如果环境能力受限，可使用同名 Repository Secrets 并严格隔离触发条件。不得读取或要求用户在聊天中粘贴私钥。

| Secret | 用途 |
| --- | --- |
| DEPLOY_HOST | 既有服务器公网 IP 或 SSH 主机名（无协议） |
| DEPLOY_USER | deploy-nightreign |
| DEPLOY_SSH_KEY | 新项目专用 SSH 私钥全文 |
| DEPLOY_KNOWN_HOSTS | 已通过可信控制台验证的 SSH host key 记录 |

建议 Variables（需在 workflow 中与实际读取名称一致）：`DEPLOY_PORT=22`（按实际值）、`DEPLOY_PATH=/var/www/nightreign-relic-planner`、`SITE_URL=https://nightreign.lincp94.com/`、`VITE_BASE_PATH=/`、`RELEASE_KEEP=3`、`PRODUCTION_DEPLOY_ENABLED=false`（仅在已验收并获用户授权后设置 true）。发布路径和域名应进行严格校验；生产开关不是权限边界，应同时保护 main 与 production 环境。不要在文档中暴露私有服务器真实配置或 admin-web 的内部信息；公开项目文档用通用占位符，实际值通过变量注入。

## 15. 用户协作、发布验收与最终报告

- 当前用户已经创建 GitHub 仓库。启动后优先初始化目标 repo、develop 和 CI，推进 P0；不要因 DNS/SSH/Secrets/实机暂缺停掉所有开发。为用户提供一份可复制执行的 `DEPLOYMENT.md`，按 DNS A/AAAA、服务器独立目录/账号、SSH 公钥/host key、Nginx、HTTPS、GitHub Secrets/Variables、分支保护、首次发布的顺序整理。必须基于实际服务器系统和仓库中真实生成的脚本给出命令，不能编造服务器 IP 或现有权限。
- 用户仅需协助实际无法独立完成的操作：GitHub 授权、DNS、首次服务器管理员操作、GitHub Secrets、必要生产授权、真实存档/离线实机验证。集中给出清单和核验命令；不要求在聊天粘贴私钥或真实存档。未经授权不得对服务器执行写操作或公开上线。
- 发布验收：非生产 PR CI 真正成功；负例 CI 失败确实不会部署；main 生产发布经授权后 GitHub Actions 实际成功；HTTPS、SHA、资源、WASM、页面工作流正确；真实存档处理全程本地、导出安全；模拟失败自动回滚经过隔离测试，生产回滚仅授权后验证；既有 admin-web 不受影响（非侵入式检查）。最终报告列出远端分支/PR/commit、CI run URL、线上 URL/版本 SHA、实机证据、未完成事项与风险。尚未有 DNS、Secrets 或授权时只可标记部署待验收，不能声称已上线。
- 完成 P0 后停止，不自动无限扩张功能。交付时列出下一次版本发布流程（feature → develop → release → main → 自动部署）和紧急回滚方法。维护 PROGRESS/TASKS/DECISIONS/HANDOFF 与 docs，记录 CI/CD 的实际状态和需要用户配置的事项。
