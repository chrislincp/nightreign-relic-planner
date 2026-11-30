# PC Steam 存档读取与原生预设验证

## 当前能力

本地 Worker 接收一份内存副本，顺序解密并校验 14 个 BND4 条目。导入成功后，工作台可读取已占用的存档槽、持有的遗物实例、原始词条/诅咒、收藏与获取序号。能够识别的配装区返回每个原生预设的物理记录号、角色、名称、容器和六个有序实例引用。当前装备单独读取。配装区含缺失引用等歧义时，库存保留，预设和当前装备返回 null 并附诊断。

本实现通过合成输入验证。当前 PC Steam 游戏的 App Ver.、Regulation Ver. 和实机兼容性待取得本机授权备份后登记。允许写入的字节区间当前为空。原始备份下载应由 UI 返回导入的原始 File；解析器只读。网站草稿可以引用 sourceHash 和 slotId，换档时必须重新核对。

## 格式依据

| 对象 | 实现及证据 |
| --- | --- |
| 容器 | 64 字节头，+12 的小端 32 位条目数，随后每条 32 字节，+8 为密文条目长度，+16 为数据偏移，+20 为名称偏移。只接受已研究的 14 条目布局。检查目录完整、相互不重叠、没有越界、密文 16 字节对齐。前 10 条是存档槽，第 11 条含槽位占用表。限制输入为 64 MiB，此为应用预算。[Relic Browser 解密](https://github.com/metinc/nightreign-relic-browser/blob/46069a2076c88290f21656af26ab85df44807d88/src/utils/SaveFileDecryptor.ts) |
| 完整性 | 每个条目有 16 字节 IV，AES-128-CBC 后使用 WebCrypto 验证填充。本参考布局要求末尾 12 字节为 PKCS#7 填充。其前 16 字节是 MD5，总体明文首 4 字节在 MD5 范围外。整个文件另算 SHA-256，用于同源文件身份核对。MD5 是格式校验，不能证明文件来源。每条验证失败均使整次导入失败。[PCPacker](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/packer/_pc.py) |
| 角色槽 | USERDATA_10 第一个资料标志前的 10 个占用位区分空槽和存档槽。保存槽不连续时按原物理索引寻址。仅处理参考布局。不会返回账号字段。[占用位](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/packer/_utils.py) |
| 遗物持有关系 | 从完整明文 +0x14 遍历 5120 个变长状态条目；跳过 0x94 到名字区，再 +0x5B8 到持有表头。持有表有 3065 个 14 字节条目。状态表与持有表按完整 32 位句柄关联；只展示数量为 1、关联唯一且存在的持有遗物。相同物品 ID、相同词条保留不同实例。已出售仅余状态的记录不会展示。[InventoryHandler](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/inventory_handler.py) |
| 词条和实例 | 80 字节遗物状态的小端物品号取低 24 位；正词条 +16/+20/+24、诅咒 +56/+60/+64，0xffffffff 为空，保留位置对应、原始 ID 和未分类字段。其他字段随原件留在内存。获取序号读取完整 32 位。普通/深夜/颜色通过版本化物品号映射，未收录的返回 unknown。[两种上游解释](https://github.com/metinc/nightreign-relic-browser/blob/46069a2076c88290f21656af26ab85df44807d88/src/utils/RelicParser.ts) |
| 配装 | 匹配唯一的容器段标志，依次走过 10 组角色记录、通用容器、按结束标志定界的额外容器表，再读取至多 100 个 80 字节候选预设记录。在可读配置中支持六槽、空位和 Unicode 读取。跨槽身份不合并，重复引用或非持有引用降级为配装区未知。未证实名字写入长度、字符集、容量、记录计数器和时间字段语义。[VesselParser](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/vessel_handler.py) |
| 解锁 | 编辑器 UnlockStateManager 对角色和容器统一返回 True。已读到容器配置或遗物装备并不能证明角色/容器/深夜解锁。返回未知，拒绝原生写入。[上游解锁占位](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/inventory_handler.py#L336-L369) |

两份上游实现对武器状态长度的取值不同。Browser 使用标志扫描并以 80 字节跳过，Editor 的结构遍历使用 88 字节。这里选用后者，基于物品表总数和引用作交叉检查。Browser 还会读取第四对词条/诅咒，Editor 将相应位置标为未知或填充。本实现保存这两个原始值，等待实机对照。游戏内允许名称的字符和边界需从游戏输入行为和对照样本确认；编辑器的非 ASCII 开关不能充当规则依据。[上游名称对话框](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/ui/preset_name_dialog.py)

## 私有备份与独立核查

经本人授权，退出游戏并将原始文件复制到本机独立私有目录，原件另存并保留。记录主画面 App Ver./Regulation Ver.。以下操作由用户在离线备份环境完成。若无法安全准备对照，保留原件即可。

1. 保存 A，记录目标角色槽、持有的普通/深夜数量、样例词条、已解锁角色/容器、当前装备和已有预设。使用物理槽号与合成代称记录，公开材料不要出现个人名称、账号和目录。
2. 从同一起点无变更另存 A0，测量时间、游玩记录等自然变动。生成 B 时只新建一条游戏接受的名称简单的预设，沿用现有遗物，记录六槽顺序和空位，保持当前装备。生成 C 时只改 B 中该预设的名称。每次完整退出再复制。
3. 仅在本机私有路径运行下列命令。每条检查两个容器的所有条目校验和，以 Node/OpenSSL 独立解密；输出规范化差异字节数量、条目索引、每条前 12 个差异区间（左闭右开）和预设字段变化计数。报告默认写到终端。无需将真实文件或其完整哈希、未脱敏日志传入对话或公开仓库。

```sh
node scripts/compare-backups.mjs .private/A.sl2 .private/A0.sl2
node scripts/compare-backups.mjs .private/A.sl2 .private/B.sl2
node scripts/compare-backups.mjs .private/B.sl2 .private/C.sl2
```

4. 核对 C 的名字变动是否位于 B 中同一物理记录。核对 B 的新记录、记录计数器、顺序、原有预设及当前装备。对照中的未知差异保持阻塞；一组样本无法验证多角色、满容量、中文/符号、空格、超长、重名、删除或深夜解锁。为相关功能增补游戏生成的专门对照。
5. 导出验证时，对原件和导出文件使用独立读取器，核对容器元数据、目标槽允许区间、所有非目标槽和当前装备。写端的校验摘要不能替代独立验证。后续由用户用副本在离线游戏内加载、核对所有槽位、切换、保存、退出、重进；再次导入游戏生成的新备份，核实持久化后恢复原始备份。

合成回归命令为 `pnpm exec vitest run src/domain/save`。测试程序在内存或系统临时目录生成结构样本，覆盖非连续角色槽、同 ID 多实例、普通/深夜、已售出记录、收藏、获取序号、负面位置对齐、当前装备、预设读取、源文件不可变、损坏拒绝及独立分析脚本。尚未取得实机证据。
