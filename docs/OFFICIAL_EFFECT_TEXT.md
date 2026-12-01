# Steam 版遗物词条简中文本核对

适用范围为 App 1.03.3、Regulation 1.03.5，以及项目 `202b390` 能显示释义的 544 个原始词条 ID。

## 现有文本与覆盖

Rolling Pool Editor 的 `zhocn` 与 Save Editor 的 `zh_CN` 都有基础和 DLC1 两张简中词条名称表。两个固定提交中，对应 XML 文件的原始字节分别相等。它们可能共享上游导出。玩家自己安装的游戏提供独立于这两个快照的核对依据。[Rolling Pool Editor 简中资源](https://github.com/ip1259/Rolling_Pool_Editor/tree/25e7b6885a836fe1487eb4586977fe53dc176d7f/src/game_data_cvrt/data/msg/zhocn/item_dlc01-msgbnd-dcx) · [Save Editor 简中资源](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/tree/0d2ad1494c372098e689c23159656df70ff2d76d/src/Resources/Text/zh_CN)

使用存档中的词条 ID 查找 `AttachEffectParam.ID`，再以该行 `attachTextId` 关联 `AttachEffectName` 或 `AttachEffectName_dlc01` 的文本 ID。例如原始 ID `7001409` 的文本 ID 为 `7001402`。本次核对针对遗物槽内显示的一行词条。另有 `AttachEffectInfo` 系列用于详情说明。[版本化参数表](https://github.com/ip1259/Rolling_Pool_Editor/blob/25e7b6885a836fe1487eb4586977fe53dc176d7f/src/game_data_cvrt/data/param/AttachEffectParam.csv)

|核对项|结果|
|---|---|
|项目 ID 范围|两个项目词典并集 544 个，含已核对模板词条池中的 541 个|
|映射到非空简中名称|544 个原始 ID，对应 525 个不同文本 ID|
|原始 ID 与文本 ID 不同|43 个|
|当前生效的项目中文标签与快照逐字相同|5 个原始 ID|
|涉及的文本 ID 在基础与 DLC 两表间重复|0 个|
|含换行的不同文本 ID|98 个|

## 在 Windows 核对自己的安装

1. 通过 Steam 的「浏览本地文件」找到原版安装的 `Game` 目录，记下标题画面显示的 App / Regulation 版本。使用独立的工具项目和仓库外的本地导出目录。此过程读取安装资源，不需要玩家存档。
2. 在支持 Nightreign 的 Smithbox 中创建独立项目，游戏目录指向上述安装。Text Editor 选择 Simplified Chinese、Item。Regulation 1.03.5 的基础与 DLC1 成员在同一个归档逻辑路径 `/msg/zhocn/item_dlc01.msgbnd.dcx` 中。该路径位于游戏数据包内部。选取成员 44 `AttachEffectName`、409 `AttachEffectName_dlc01`，以 Data Transfer 的单个 Text File、All 条目导出为结构化 JSON。若要核对详细说明，再导出 50 和 410 两个 Info 成员。[Smithbox 版本](https://github.com/vawser/Smithbox/releases/tag/3.0.0) · [文本导出代码](https://github.com/vawser/Smithbox/blob/9a20a59f5d363b84393fd1553ed5bc698a7ede13/src/Smithbox.Program/Editors/Text%20Editor/Tools/FmgExporter.cs) · [其他作者的同版本实测记录](https://github.com/sganggs/nightreign-relic-checker/blob/6fe8267682149568058649b5f25a1481ac06384e/macos/DataSources/PROVENANCE.md#L78-L99)
3. 在 Param Editor 对 `AttachEffectParam` 导出 All Rows CSV，保留行 ID 和 `attachTextId`。按上一节关联三份文件。保留空格、标点、角色前缀、等级及换行。遇到缺项、重复且有冲突的文本或版本差异时，列出受影响 ID。
4. 可仅交换覆盖数及 SHA-256。对上述 544 项按原始整数 ID 升序生成 `[原始ID, 文本ID, 简中原文]` 数组的数组，仅将 CRLF / CR 统一为 LF。Python 的 `json.dumps(rows, ensure_ascii=False, separators=(',', ':')).encode('utf-8')` 所得字节串的参考 SHA-256 为 `a275e4eb6669cc1fcf518e84fd44dc65a9a5cc1bf0aa825cec3c088f2b341bec`。序列化结果末尾不加换行。再在游戏遗物界面抽查普通、深夜和诅咒各一条，以确认展示位置。

## 使用本地词典

本地开发工作台在启动时读取 `.private/effect-labels-1.03.5.zh-CN.json`。文件是原始词条 ID 到非空简中文本的 JSON 对象。普通显示条目和已有规则条目都优先使用本地中文，搜索同时支持原文、英文和 ID。生成或更新文件后，重启 `pnpm dev` 即可载入。详情保留原文换行，搜索允许连写跨行内容。

`.private/` 已被 Git 忽略。公开静态构建和合成测试使用随仓库分发的释义。两个公开参考快照的关联结果已核对；用户安装的资源可按上节步骤独立比对。向所有访问者默认提供整套原文还需确认公开分发依据。
