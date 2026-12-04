# 游戏规则与数据版本

P0 目标为 Steam 原版 App 1.03.3、Regulation 1.03.5。规则修订 `nightreign-pc-steam-1.03.5-r5` 涵盖 74 个容器布局、544 个词条 ID 的叠加资料（其中 4 个已验证 `verified`、540 个社区实测与人工核对 `provisional`）、1 个成员完整的词条族、840 个遗物模板 ID 的颜色和类别推导，以及其中 45 个独特遗物的中英文描述。[简中显示词典](../data/effect-labels-1.03.5.zh-CN.json) 覆盖这 840 个模板的 541 个可达词条 ID 和另外 3 个已有规则的 ID。 [Steam 版更新公告](https://nightreign.eldenring.jp/article/260702_1.html)

## 资料与分发范围

| 资料 | 固定版本 | 用于核对 | 公开产物 |
| --- | --- | --- | --- |
| Relic Browser | [46069a2](https://github.com/metinc/nightreign-relic-browser/tree/46069a2076c88290f21656af26ab85df44807d88) | 物品与词条 ID、词条族、色序与通配位置 | 从事实独立整理的字段与证据链接 |
| Relic Vault | [ab400ff](https://github.com/tonydavis629/nightreign-relic-vault/tree/ab400ff5dba97e35d03bafc28860bc723b305ca8) | 核对 Relic Browser 的机器可读映射，定位社区叠加勘误 | 证据链接。其布局沿用 Relic Browser，视作同一个来源 |
| Nightreign Save Editor | [0d2ad14](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/tree/0d2ad1494c372098e689c23159656df70ff2d76d) | 原生容器数字 ID、角色 ID、常规/深夜槽色、模板类型及效果池是否确定 | 从数字与规则事实重新整理的字段 |
| Rolling Pool Editor | [25e7b68](https://github.com/ip1259/Rolling_Pool_Editor/tree/25e7b6885a836fe1487eb4586977fe53dc176d7f) | 核对标为 Regulation 1.03.5 的词条表、权重池及遗物模板 | 数字事实与证据链接 |
| Nightreign Helper | [c38ff56](https://github.com/DankYeeter/Nightreign-Helper/tree/c38ff561550b7eae9b18cd4c61bb97a456b511f4) | 与项目讨论或测试报告交叉核对叠加、默认容器与存档字段 | 证据链接。MIT 声明明确限定源代码 |
| Nightreign Data Tools | [dafcb2d](https://github.com/ParaphrazeTutorials/nightreign-data-tools/tree/dafcb2de9837b58cef64960b672d21e3841b0abe) | 仓库中有导出的参数、文案和图像。该提交未找到许可证 | 调研链接 |
| Bandai Namco | [初始玩法](https://en.bandainamcoent.eu/elden-ring/elden-ring-nightreign-the-official-starter-guide)、[深夜模式](https://en.bandainamcoent.eu/elden-ring/news/elden-ring-nightreign-the-deep-of-night-explained) | 初始角色、模式开放条件、深夜遗物适用范围 | 规则事实与链接 |
| Eldenpedia | [容器](https://eldenring.wiki.gg/wiki/Nightreign:Relic_Rites)、[遗物词条](https://eldenring.wiki.gg/wiki/Nightreign:Effects/Relic_Effects) | 辅助核对色序、用途及已知叠加。部分直连返回 403 | 核对链接 |

项目目录包含原生数字标识、显示名称及互操作所需的机制事实。词条简中文本的来源记录见 [词典核对记录](OFFICIAL_EFFECT_TEXT.md)。源程序的 MIT 许可对应源程序。Relic Vault 的叠加勘误来自社区表，部分词条按同族推断，因此本项目按词条逐项保守晋级。

## 遗物与容器

- `Relic.rawReference.slotId` 指向存档槽。实例去重以 `stableInstanceId` 为准。同一存档槽内的两个实例可持有同一种模板以及同样的词条。
- 色序由容器定义提供。通配匹配四种已知颜色。未知颜色和类型保留原始物品 ID，并在槽位校验时返回对应未知状态。
- `classifyRelic` 对 720 个密集模式 ID 使用算式。普通和深夜的 7 位随机模板分别核对颜色、品质、序列及变体边界。深夜的 36 个 30000–30035 模板在 Editor 中是深夜组的基础行，Browser 将其纳入深夜分类，已核实的 7 位深夜 ID 以排序字段引用这些基础行。基础行的生成来源保留未知。
- 其余 120 个模板按颜色、普通类型、品质分组，逐个核对 Editor 的模板行与 Browser 的物品表。确认的候选效果池只有单一可能结果时标为固定模板。已有 45 个独特遗物的品质未知。其余异常模板继续透传原始 ID。
- `getRelicSearchNames` 依据实际解析出的颜色、品质、类型和模板生成方式生成中英文检索词。45 个已识别的独特遗物保留物品 ID。安定者的遗志（2070）和安定的遗志（2071）可用「安定者」或原有名称检索。[简中名称表](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/Resources/Text/zh_CN/AntiqueName_dlc01.fmg.xml) [模板行](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/Resources/Param/EquipParamAntique.csv)、[身份映射](https://github.com/metinc/nightreign-relic-browser/blob/46069a2076c88290f21656af26ab85df44807d88/src/resources/items.ts)
- 74 个 Editor 原生容器中，73 个的六槽颜色可与 Browser 独立映射逐槽对应。送葬者遗忘容器 10006 曾有末槽颜色差异。1.03.5 的原始参数与独立角色图鉴都将其标为普通黄、黄、红和深夜蓝、黄、通配。补录时同时核对物品 ID 9916 和解锁标志 60790。 [1.03.5 容器参数](https://github.com/ip1259/Rolling_Pool_Editor/blob/25e7b6885a836fe1487eb4586977fe53dc176d7f/src/game_data_cvrt/data/param/AntiqueStandParam.csv) · [送葬者的遗物仪式图鉴](https://eldenring.wiki.gg/wiki/Nightreign:Undertaker#Relic_Vessels)
- `startingHeroIds` 对应官方所列六个可在开始时选择的角色。容器定义的 `starting` 由无额外容器解锁标志的本角色起始容器支持。其他英雄的起始容器仍取决于英雄是否可用。
- 角色和容器可用范围按导入的存档槽计算。明确的锁定状态优先。当前装备、能唯一确定角色归属的非空容器记录，以及引用已持有容器的原生预设，均须逐槽核对实例、类别和颜色。核对通过后可作为对应角色、容器和深夜槽的规划依据。
- 持有表中的容器商品与目录 `goodsId` 精确匹配。已确认角色可使用持有记录与目标版本目录匹配的容器。四位非初始角色可通过本人的追忆杯确认。独立进度标志 `unlockFlagId` 的存档位置仍待核对。覆盖范围、原版资料及游戏内核对步骤见[存档格式说明](SAVE_FORMAT.md)。

## 词条名称

Rolling Pool Editor 标为 Regulation 1.03.5 的 `EquipParamAntique`、`AttachEffectTableParam` 和 `AttachEffectParam` 各行与固定版本的 Save Editor 相同。对项目已识别的 840 个模板读取三个正面池和三个诅咒池，按模板引用的池 ID 筛选基础或 DLC 权重大于零的行，再核对原生 `attachEffectId`。普通正面池覆盖 406 个 ID，深夜正面池覆盖 332 个，深夜诅咒池覆盖 24 个。合并去重后得到 541 个 ID，均能在 Relic Browser 的固定映射中找到。这些数量表示池内可达范围，具体词条需读取遗物实例。 [词条表、池表与模板表](https://github.com/ip1259/Rolling_Pool_Editor/tree/25e7b6885a836fe1487eb4586977fe53dc176d7f/src/game_data_cvrt/data/param)、[Browser 词条映射](https://github.com/metinc/nightreign-relic-browser/blob/46069a2076c88290f21656af26ab85df44807d88/src/resources/effects.ts)

词典使用存档中的原生 ID，名称相同的变体仍各自保留。变体的显示与被动引用可区别等级。固定遗物上的 `7001409` 指向 `7001402` 的显示与被动引用，因此两者使用相同的中文名称。名称、触发含义和显示等级依据快照交叉核对，目标版本的游戏内逐项比对仍待完成。规则资格由独立证据确定。无法识别的 ID 原样显示为 `#ID`。 [附加效果表](https://github.com/ip1259/Rolling_Pool_Editor/blob/25e7b6885a836fe1487eb4586977fe53dc176d7f/src/game_data_cvrt/data/param/AttachEffectParam.csv)

## 叠加计算

词条次数按目标所选正负类型和 ID 或词条族过滤。原始次数记录选中遗物上所有匹配内容。有效次数由角色、条件、证据修订与叠加共同决定。规则支持逐条计数、整组封顶、分等级封顶、最高等级获胜及按槽位顺序获胜。普通与深夜配装在同一次规则计算中参与计数。相同强度的不同 ID 若互相排斥且谁获胜待确认，整组的数量可以确定，单 ID 则返回区间。

`effective` 表示当前证据下可保证的下界。`possibleEffective` 表示同一范围下允许的上界。用于有效次数硬约束时，最低次数与下界比较，最高次数与上界比较。明确无效的角色与不满足的条件不会计入有效次数。缺失定义、待核证词条、未确认条件和同组冲突使区间保持开放。原始排除条件可直接使用 `raw`。顺序优先的族要求调用方传入真实原生槽位顺序。

### 成员完整的词条族

追踪者额外战技次数族覆盖正面词条 ID `11000` 和 `7033200`。在固定的附加效果表里反查被动、文本及覆盖引用，两行均指向同一被动效果和文本标识 `7033200`，均只对追踪者开放。再按带正权重的正面词条池连接遗物模板，`11000` 仅来自编号 `11001` 的固定遗物，`7033200` 可出现在 433 个普通模板对应的池中。该快照的深夜模板均未连接到这两个词条。Browser 也使用这两个 ID 表示同一词条。官方说明和公开叠加测试支持额外一次的上限。此族没有数值等级。 [附加效果表](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/Resources/Param/AttachEffectParam.csv)、[词条池](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/Resources/Param/AttachEffectTableParam.csv)、[Browser 词条映射](https://github.com/metinc/nightreign-relic-browser/blob/46069a2076c88290f21656af26ab85df44807d88/src/resources/effects.ts)、[官方指南](https://media-center.bandainamcoent.eu/games/elden-ring-nightreign/ERN_FuturePress_StarterGuide.pdf)、[叠加测试记录](https://steamcommunity.com/app/2622380/discussions/0/597403287691469634/)

附加表的 `compatibilityId` 同时用于部分不同效果。生命力、集中力和耐力三个兼容组还包括最大资源提升词条 `7000090`、`7000190`、`7000290`。其余基础属性等级仍待核对目标版本的实际叠加，继续支持按明确 ID 选择。

多数词条的叠加证据仍待补齐。公开测量支持已标注的有效项，项目离线实机验收另记。目标版本还需验证同族不同等级、叠加上限、持有普通与深夜相同词条时的行为，以及触发型词条的可测量条件。游戏外评分表示用户目标满足程度。

## 更新与验证

### 实战速查

[夜王地图模式](../data/nightlord-patterns-1.03.5.json)将 520 套原生模式合并为 455 条计数记录。Regulation 1.03.5 的 `LotResultMapPatternFlag` 给出模式 ID、目标夜王、特异地形和事件标记，`LotResultPlayAreaParam` 给出每夜主 Boss 与额外 Boss。以 App 1.03.2 的地图目录与 Seed Finder 记录逐模式交叉核对夜王、地形、守夜 Boss 和事件。模式 1177 带有安定者事件修正 ID，但事件标志为 0，地图也标为无事件，因此归入「无预设事件」。[官方版本号](https://en.bandainamcoent.eu/elden-ring/news/elden-ring-nightreign-hotfix-1035) · [1.03.5 参数基底](https://github.com/ip1259/Rolling_Pool_Editor/blob/25e7b6885a836fe1487eb4586977fe53dc176d7f/Grand%20Only/regulation.bin) · [地图目录和模式 1177](https://thefifthmatt.github.io/nightreign/straghess/1177.html) · [Seed Finder 数据说明](https://nightreign-seed-finder.com/faq)

- 普通出击可在已解锁的本体夜王的 40 套标准模式中抽取，DLC 夜王各有 60 套模式。本体夜王各有 10 套新增 DLC 模式，仅在深夜开放，由行的第 7 个字段标记。其中 5 套在默认地形，5 套在大空洞，两晚主 Boss 仍来自该夜王对应夜晚的标准主战池。大空洞合计 80 套，包括本体夜王的 40 套深夜专用模式和两位 DLC 夜王各自的 20 套模式。联机深夜中的 DLC 夜王、地标、袭击事件和特异地形要求全队持有 DLC。[地图模式目录](https://thefifthmatt.github.io/nightreign/) · [官方 DLC 开放条件](https://en.bandainamcoent.eu/elden-ring/news/elden-ring-nightreign-how-unlock-the-dlc-content) · [官方深夜 DLC 补丁](https://en.bandainamcoent.eu/elden-ring/news/elden-ring-nightreign-patch-notes-version-1031)
- 两夜选项按同一套地图模式计算，同时满足所选地形、预设事件和另一夜的条件。默认匹配每夜主 Boss，勾选「包含额外遭遇」后也匹配 `extraBossesByRow` 记录的 21 套模式中的额外守夜 Boss，每套模式计一次。额外战在同夜主战后进行。事件筛选合并第一天与第二天的同类预设事件，部分事件还受局内时间与触发条件约束。[地图事件说明](https://thefifthmatt.github.io/nightreign/) · [事件触发条件](https://nightreign-seed-finder.com/event-chance)
- 已核对的参数和模式记录均把两夜主战绑定到地图模式。深夜会随机选目标夜王和地形，高深度可能隐藏目标夜王或地图地标，第三天的强化夜王版本也单独决定。目前未发现深夜对同一模式重新抽取两夜主 Boss 的证据，同模式的深夜实机复跑仍待核验。候选百分比以命中的模式数为分母。实际出率还受解锁、队伍 DLC、地形和选取权重影响，`NightBossMenuParam` 中的目标夜王权重会随深度变化，官方更新也调整过深夜 DLC 内容的出率。回忆任务对应的选图条件未纳入筛选。[官方深夜说明](https://en.bandainamcoent.eu/elden-ring/news/elden-ring-nightreign-the-deep-of-night-explained) · [官方 DLC 出率调整](https://en.bandainamcoent.eu/elden-ring/news/elden-ring-nightreign-patch-notes-version-1032) · [Seed Finder 深夜问答](https://nightreign-seed-finder.com/faq) · [地图模式与回忆任务](https://www.nexusmods.com/eldenringnightreign/mods/277?tab=description)

第一夜主战为铃珠猎人的 28 套模式中，25 套的夜王是格拉狄乌斯，第二夜为恶兆妖鬼蒙葛特 14 套或大树守卫与王城骑兵 11 套。其余 3 套是布德奇冥的本体标准模式，第二夜分别为诺克斯龙人士兵、恶兆妖鬼蒙葛特和坠星成兽。计入第一夜额外战后，还会命中弗格尔和史柴格斯各一套。遇到也会在野外出现的铃珠猎人时，以当晚战斗为筛选依据。[布德奇冥 289](https://nightreign-seed-finder.com/nightmap/seed-289) · [布德奇冥 306](https://nightreign-seed-finder.com/nightmap/seed-306) · [布德奇冥 317](https://nightreign-seed-finder.com/nightmap/seed-317) · [弗格尔 220](https://nightreign-seed-finder.com/nightmap/seed-220) · [史柴格斯 1182](https://nightreign-seed-finder.com/nightmap/seed-1182) · [格拉狄乌斯 1008](https://nightreign-seed-finder.com/nightmap/seed-1008)

两位 DLC 夜王的主战组合按 520 套模式统计。死骑士的 30 套均以史柴格斯为夜王，其中 20 套第二夜主战为骑士亚尔特留斯，10 套为神兽舞狮。模式 1190 的神兽舞狮之后还有额外战诺克斯龙人士兵。[史柴格斯 1190](https://nightreign-seed-finder.com/nightmap/seed-1190)

| 夜王       | 第一夜主 Boss      | 第二夜主 Boss  | 模式数 | 实例                                                          |
| ---------- | ------------------ | -------------- | -----: | ------------------------------------------------------------- |
| 哈尔莫妮亚 | 咒剑士与神兽战士   | 鲜血君王蒙格   |     30 | [1080](https://nightreign-seed-finder.com/nightmap/seed-1080) |
| 哈尔莫妮亚 | 苦痛恶魔与下方恶魔 | 恶魔王子       |     30 | [1082](https://nightreign-seed-finder.com/nightmap/seed-1082) |
| 史柴格斯   | 死骑士             | 神兽舞狮       |     10 | [1147](https://nightreign-seed-finder.com/nightmap/seed-1147) |
| 史柴格斯   | 死骑士             | 骑士亚尔特留斯 |     20 | [1144](https://nightreign-seed-finder.com/nightmap/seed-1144) |
| 史柴格斯   | 大红熊             | 神兽舞狮       |     20 | [1140](https://nightreign-seed-finder.com/nightmap/seed-1140) |
| 史柴格斯   | 大红熊             | 骑士亚尔特留斯 |     10 | [1150](https://nightreign-seed-finder.com/nightmap/seed-1150) |

[Boss 图鉴](../data/boss-reference-1.03.5.json)含 87 个条目。按遭遇类别统计覆盖 10 位夜王、18 种第一夜主战、17 种第二夜主战，以及 50 种地图标注的野外遭遇。野外覆盖本体 22 种常规标记、地形专属敌人和 DLC 新增标记。重复遭遇共用一条记录并保留其多个类别。城堡设施与夜间战斗的前置小怪按地图 Boss 标记判定收录范围。简中名以可核对的游戏显示名称为先，并保留译名差异与俗称供搜索。[地图与遭遇口径](https://thefifthmatt.github.io/nightreign/) · [官方入门指南](https://media-center.bandainamcoent.eu/games/elden-ring-nightreign/ERN_FuturePress_StarterGuide.pdf#page=7) · [简中名称交叉核对](https://nightfarerledger.com/zh-cn/codex)

- `npcparam-verified` 给出对应的 `npcParamIds`。伤害百分比为 `NpcParam` 八类基础承伤倍率乘 100。异常数字保留该行的六类基础抗性参数。常驻 `SpEffectParam` 的对应禁用标志记为 `immune`。基础值和免疫标志都以选中的标准遭遇行计算，深度、阶段、部位、临时效果和反复触发可以改变实际表现。组合或多阶段首领只给出各已核对行一致的数字，用备战提示说明有共同依据的属性。图鉴展示规划器定义的六类异常，骤死参数留待单独核证。
- `community-summary` 用于角人与腐败化身，保留地图可核对的遭遇信息。具体参数行的身份待核实，数值字段留空。备战提示使用项目自己的短句，独立于数字核证标记。建议携带的遗物词条引用本项目正面效果 ID。
- 参数核对使用 Rolling Pool Editor 的固定 `Grand Only` 1.03.5 基底。压缩包内版本字符串为 `10350000`。通过 Smithbox 固定定义读取，源文件 SHA-256 为 `585d837ae6e4b3b1139293984ed1e4406e920fe6d809f7dce2d9399c910a9cd6`。原始 Steam 安装文件的独立比对待完成。[Smithbox 参数定义](https://github.com/vawser/Smithbox/tree/1538fed4cfa5f3618a7a0191ff753ce4a1d54c00/src/Smithbox.Data/Assets/PARAM/NR) · [社区数值对照](https://eldenring.wiki.gg/wiki/Nightreign:Enemies?oldid=94043)
- 公开构建只收录从游戏机制独立整理的模式计数、名称标识、数值字段和原创备战提示。地图目录和 Seed Finder 的页面及数据复用许可未经证实，保留来源链接用于核对。Eldenpedia 页面标注 CC BY-SA 4.0，社区表仅用于交叉核对。参数文件、上游原始表、地图图像、游戏档案和攻略原文均留在外部来源。

### 校验命令

遗物只读合法性与顺序校验数据位于 [data/relic-legality-1.03.5.json](../data/relic-legality-1.03.5.json)，源自同版本固定的 `EquipParamAntique`、`AttachEffectTableParam` 与 `AttachEffectParam`，覆盖 840 种模板的 6 槽词条池、负面配对、单件遗物 `compatibilityId` 互斥与正面 3 槽 `overrideEffectId` 升序排序规则。

运行 `node scripts/update-data.mjs --check` 校验规则和显示目录的字段、来源、ID 唯一性、游戏版本以及简中词典的覆盖范围，并核对色序、规则参数和已验证词条族。以 `node scripts/update-data.mjs --from-reviewed <catalog.json>` 更新同一游戏版本的规则目录。修改词条中文时按原始 ID 更新 `data/effect-labels-1.03.5.zh-CN.json`。原有双语短标签存于 `data/relic-effect-labels-1.03.5.json`，每行记录对应的原始 ID 列表与中英文短标签。更新前核对数字事实、来源与分发范围。游戏版本变动后建立独立目录并针对读写和规则做回归。CI 使用合成效果出现记录测试缓存边界、角色、条件、槽位和叠加。真实样本需在本地备份副本上逐项比对。

同一 `--check` 检查实战速查的数据版本、来源、模式索引、额外遭遇、基准覆盖数、DLC 夜王专属池、首领条目置信状态以及正面配装词条引用。此检查使用仓库数据，更新前的参数与实机核证需另行完成。
