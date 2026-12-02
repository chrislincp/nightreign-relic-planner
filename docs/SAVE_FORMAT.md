# PC Steam 存档读取与原生预设验证

## 当前能力

本地 Worker 接收一份内存副本，顺序解密并校验 14 个 BND4 条目。导入成功后，工作台可读取已占用的存档槽、持有的遗物实例、原始词条/诅咒、收藏、获取序号及可按商品编号确认持有的容器。能够识别的配装区返回每个原生预设的物理记录号、角色、名称、容器和六个有序实例引用。当前装备单独读取。配装区含缺失引用等歧义时，库存保留，预设和当前装备返回 null 并附诊断。

Windows 实机报告 App 1.03.3 / Regulation 1.03.5。候选版本按结构识别可新增的槽，游戏版本来自标题画面。原始备份下载返回导入的 File。网站草稿通过 sourceHash 和 slotId 关联导入文件。实际授权副本的只读结果见[项目进度](../PROGRESS.md)。

普通保存可改变槽内句柄和表项位置。在同一快照中，完整句柄能将预设的每个槽关联到持有的遗物。跨快照核对分别报告完整引用和可观察属性。物品号、正负词条的槽序、收藏及获取序号组成的投影发生碰撞时，对应关系为未知。本轮正常保存后有一份副本出现两个完整配装区标记，两处分别通过角色、容器和持有引用检查。该副本保留库存，预设和当前装备返回未知。

v2 报告中的 `raw-same` 覆盖槽号、句柄、状态及持有表行号、相关配装的有序引用和选定的遗物属性。预设的 `recordIndex` 是表内行号，整表的绝对位置、未分类字节和表外变化仍由独立字节比较核查。

## 格式依据

| 对象 | 实现及证据 |
| --- | --- |
| 容器 | 64 字节头，+12 的小端 32 位条目数，随后每条 32 字节，+8 为密文条目长度，+16 为数据偏移，+20 为名称偏移。只接受已研究的 14 条目布局。检查目录完整、相互不重叠、没有越界、密文 16 字节对齐。前 10 条是存档槽，第 11 条含槽位占用表。限制输入为 64 MiB，此为应用预算。[Relic Browser 解密](https://github.com/metinc/nightreign-relic-browser/blob/46069a2076c88290f21656af26ab85df44807d88/src/utils/SaveFileDecryptor.ts) |
| 完整性 | 每个条目有 16 字节 IV，AES-128-CBC 后使用 WebCrypto 验证填充。本参考布局要求末尾 12 字节为 PKCS#7 填充。其前 16 字节是 MD5，总体明文首 4 字节在 MD5 范围外。整个文件另算 SHA-256，用于同源文件身份核对。MD5 是格式校验，不能证明文件来源。每条验证失败均使整次导入失败。[PCPacker](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/packer/_pc.py) |
| 角色槽 | USERDATA_10 第一个资料标志前的 10 个占用位区分空槽和存档槽。保存槽不连续时按原物理索引寻址。仅处理参考布局。不会返回账号字段。[占用位](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/packer/_utils.py) |
| 遗物持有关系 | 从完整明文 +0x14 遍历 5120 个变长状态条目；跳过 0x94 到名字区，再 +0x5B8 到持有表头。持有表有 3065 个 14 字节条目。状态表与持有表按完整 32 位句柄关联；只展示数量为 1、关联唯一且存在的持有遗物。相同物品 ID、相同词条保留不同实例。已出售仅余状态的记录不会展示。[InventoryHandler](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/inventory_handler.py) |
| 词条和实例 | 80 字节遗物状态的小端物品号取低 24 位；正词条 +16/+20/+24、诅咒 +56/+60/+64，0xffffffff 为空，保留位置对应、原始 ID 和未分类字段。其他字段随原件留在内存。获取序号读取完整 32 位。普通/深夜/颜色通过版本化物品号映射，未收录的返回 unknown。[两种上游解释](https://github.com/metinc/nightreign-relic-browser/blob/46069a2076c88290f21656af26ab85df44807d88/src/utils/RelicParser.ts) |
| 配装 | 匹配唯一的容器段标志，依次走过 10 组角色记录、通用容器、按结束标志定界的额外容器表，再读取至多 100 个 80 字节候选预设记录。在可读配置中支持六槽、空位和 Unicode 读取。跨槽身份不合并，重复引用或非持有引用降级为配装区未知。未证实名字写入长度、字符集、容量、记录计数器和时间字段语义。[VesselParser](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/vessel_handler.py) |
| 容器持有 | 在已核对总数的 14 字节持有表中读取高四位为 0xB 且数量大于零的记录。将句柄低 24 位与 1.03.5 容器定义的 goodsId 精确匹配，按槽输出去重后的 ownedVesselIds。即使配装区无法唯一定位，这项持有证据仍可读取。[物品条目](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/inventory_handler.py#L259-L280) |
| 进度标志 | 容器参数有独立的 unlockFlag，0 表示角色起始容器。尚缺少经目标存档实证的事件位区位置和组偏移。原生进度字段保持未知，完整清单与原生写入待验证。[参数说明](https://github.com/vawser/Smithbox/blob/bd28b23df98dfba79b106e19e139fe21a9ecc0d0/src/Smithbox.Data/Assets/PARAM/NR/Param%20Annotations/English/ANTIQUE_STAND_PARAM_ST.json) · [上游进度读取占位](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/inventory_handler.py#L336-L369) |

两份上游实现对武器状态长度的取值不同。Browser 使用标志扫描并以 80 字节跳过，Editor 的结构遍历使用 88 字节。这里选用后者，基于物品表总数和引用作交叉检查。Browser 还会读取第四对词条/诅咒，Editor 将相应位置标为未知或填充。本实现保存这两个原始值，等待实机对照。游戏内允许名称的字符和边界需从游戏输入行为和对照样本确认；编辑器的非 ASCII 开关不能充当规则依据。[上游名称对话框](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/ui/preset_name_dialog.py)

## 网页配装采用的证据

下列判断用于当前导入快照的本地手动规划和求解。原生解锁字段 `unlockedHeroes`、`unlockedVessels` 和 `deepUnlockState` 保留直接读取的进度信息。完整列表为 null 表示尚未解析。已有明确进度结论时，锁定优先。

| 观察 | 规划结果 |
| --- | --- |
| 官方六名初始角色 | 可规划该角色和起始容器。独占资格和通用容器的适用范围取自版本目录。|
| 游戏选中的原生预设与当前配装属于同一角色和容器 | 角色选择器指向已占用的预设行，且当前配装通过校验时，即使六槽全空，也可确认该角色可用于网页规划。空槽本身不提供深夜或额外容器的解锁证据。|
| 当前或已保存的非空容器配装 | 角色归属可唯一确定，且六个位置的实例来源、重复、类型和颜色均通过校验时，可规划该角色和容器。通用容器可供其他已确认角色使用。有效的当前深夜槽装备可确认六槽可用。|
| 1.03.5 已知仪式商品 | 将同一存档槽内正数量的物品 ID 与 74 条容器目录精确匹配。已确认角色可规划适用的持有容器，包括商店、封印、覆灰及 DLC 容器。当前持有商品只在获取已知要求先解锁该角色时，单独作为角色可用的依据。|
| 四名非初始角色的本人追忆杯 | 同一存档槽正数量持有女爵 4002（物品 9611）、复仇者 6002（9617）、学者 9002（9902）或送葬者 10002（9912）的追忆杯时，可规划对应角色及适用容器。|
| 原生预设与持有商品同时匹配 | 非空预设通过六槽资格检查，并且预设引用的容器在同一存档槽的正数量持有记录中时，可规划对应角色和容器。单独的历史预设、预分配的空记录及库存中的深夜遗物保留为各自的记录。|

原版官方指南说明购买特定杯可开启新的遗物仪式。这项规划推断适用于游戏正常产生的快照。目录逐项对应原始参数中的容器、商品、事件标志、角色和六槽。基础 GoodsInfo 和 DLC 导出中的商品名、商店行及追踪者原版菜单对照补足获得方式与颜色证据。角色需要单独确认，未知状态保留。原生预设写入由独立的资格和布局校验决定，送葬者遗忘容器 10006 的写入需另行实证。[FromSoftware 小壶商人说明](https://nightreign.eldenring.jp/article/250531_1.html) · [1.03.5 容器参数](https://github.com/ip1259/Rolling_Pool_Editor/blob/25e7b6885a836fe1487eb4586977fe53dc176d7f/src/game_data_cvrt/data/param/AntiqueStandParam.csv) · [基础 GoodsInfo](https://github.com/mtuong1031/nightreign-vi/blob/8358244254002621f532a7e8a75976e228738677/Exported%20Text/Sumaries%20Goods.json) · [DLC 游戏商品名](https://github.com/V-Limit/Menial-Archive/blob/05f8bb8f814edde340c5410ffbdb5a79810f19ce/Nightreign_DLC-EN.html#L471-L501) · [收藏家招牌的 DLC 商店条目](https://github.com/vawser/Smithbox/blob/bd28b23df98dfba79b106e19e139fe21a9ecc0d0/src/Smithbox.Data/Assets/PARAM/NR/Param%20Row%20Names/English/ShopLineupParam.json#L14345-L14577) · [追踪者六槽实机对照](https://github.com/zestones/Evil-Nightreign/blob/cbf78195cf6c38c760d04d2ed40b882b0aaf2c87/nightreign/datagen/vessels.py#L24-L31) · [深夜槽官方说明](https://en.bandainamcoent.eu/elden-ring/news/elden-ring-nightreign-the-deep-of-night-explained)

四个追忆杯的领取记录均出自对应角色本人的追忆，游戏中的具体领取顺序可逐项查阅。商店或其他奖励能否同样确立角色资格，须核对该奖品独立的获得条件或进行购买前后对照。[官方追忆流程](https://media-center.bandainamcoent.eu/games/elden-ring-nightreign/ERN_FuturePress_StarterGuide.pdf#page=9) · [女爵实录](https://www.youtube.com/watch?v=P-QevTxuwGg) · [复仇者实录](https://www.youtube.com/watch?v=-lPwooGSZBY&t=358s) · [学者实录](https://www.youtube.com/watch?v=Nw9wmA3XtN0&t=342s) · [送葬者实录](https://www.youtube.com/watch?v=UR_cVdLa-Yw&t=495s)

1.03.5 的 `HeroParam.characterUnlockFlag` 对应女爵 6031、复仇者 6037、学者 6038、送葬者 6039。另六名初始角色的标志值为 0。项目目录的 74 条容器与同版本 `AntiqueStandParam` 逐行核对过容器 ID、物品 ID 和开启仪式标志。这些游戏参数描述标志编号。原版 Steam 存档中该组位图的位置和版本边界还需独立差分核对。[角色参数](https://github.com/ip1259/Rolling_Pool_Editor/blob/25e7b6885a836fe1487eb4586977fe53dc176d7f/src/game_data_cvrt/data/param/HeroParam.csv) · [容器参数](https://github.com/ip1259/Rolling_Pool_Editor/blob/25e7b6885a836fe1487eb4586977fe53dc176d7f/src/game_data_cvrt/data/param/AntiqueStandParam.csv) · [四个角色标志的游戏内对照](https://github.com/jacksonstubblefield/nightreign-ap/blob/41002583ee6ca5fe3d77bf82713871e9f50f5906/worlds/nightreign/game_data.py#L175-L188)

复仇者初始容器是 6000。商店、追忆、覆灰、封印、破旧与遗忘容器分别是 6001–6006。其中复仇者破旧和遗忘容器的货物 ID 为 9945、9946，Smithbox 对照的是收藏家招牌商店行 13252、13253。污损相框属于挑战前置，只有击败幻影后才可选择复仇者。游戏实录中以复仇者完成本人追忆时领取并使用了复仇者追忆杯。[商店行](https://github.com/vawser/Smithbox/blob/bd28b23df98dfba79b106e19e139fe21a9ecc0d0/src/Smithbox.Data/Assets/PARAM/NR/Param%20Row%20Names/English/ShopLineupParam.json#L14468-L14481) · [角色解锁游戏实录](https://www.youtube.com/watch?v=QS0JtzZIYHE) · [追忆杯领取与使用实录](https://www.youtube.com/watch?v=-lPwooGSZBY)

进一步核实玩家实际进度的最小对照为同一角色槽、同一版游戏的购买前后两份离线备份。购买前记录目标容器是否可选；只购买该容器且保持当前装备，购买后记录菜单结果并退出保存。在本地比对商品条目及候选进度位，另取一次无操作保存排除自然变化。要确认一个未经核实的 DLC 商品，额外记录物品详情页的用途和同角色遗物仪式菜单即可。完整位表还需其他独立容器的重复对照。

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

合成回归命令为 `pnpm exec vitest run src/domain/save`。测试程序在内存或系统临时目录生成结构样本，覆盖非连续角色槽、同 ID 多实例、普通/深夜、已售出记录、收藏、获取序号、负面位置对齐、当前装备、预设读取、双配装区歧义、源文件不可变、损坏拒绝及独立分析脚本。

## 导出事务

在已验证的原生预设布局内，新增预设可使用导入时的角色选择记录确认角色资格。选择器须指向该角色已占用的物理行，且同一角色的当前配装须通过六槽校验并使用同一容器。六槽全空也能确认角色。目标容器与深夜槽仍分别检查解锁证据，已有明确锁定优先。整批预检以导入的存档为准；网页草稿和本批待新增预设都不能提供资格证据。

角色当前六槽全空时，读取器也会检查独立的容器装备表。若该槽正数量持有某个角色专属容器，容器在已识别布局中只有一条装备记录，且至少装备了一件遗物，校验全部六槽后可以确认该角色。新增、改名和删除预设均保留这张装备表。历史预设或可用于网页规划的商品本身不足以提供这项写入依据。智能配装在搜索结束后对结果的实际六槽配装执行新增预检，并在结果卡片上显示阻止加入游戏预设的原因。

专属容器的装备记录还须与所有角色的当前容器指向一致。用作非当前装备证据的容器须无人正在使用。用作当前装备证据的专属容器只能由该角色指向。读取器会纳入其他角色的全部当前指向检查冲突。

复仇者的遗忘容器有一组可交叉核对的证据。商品 9946 的游戏内说明标明它可启用新仪式，版本参数将它映射到复仇者的 6006。若已独立确认角色资格，同槽持有该商品，角色当前容器字段指向表中唯一的 6006，则当前六槽全空时也可为此容器新增配装。当前容器字段位于角色记录的 +4，与已选预设行号分别读取。把当前容器换成其他容器后，单凭持有 9946 仍不足以作出这项判断。[游戏内商品说明](https://i.redd.it/cs6c2x6bblfg1.png) · [1.03.5 容器参数](https://github.com/ip1259/Rolling_Pool_Editor/blob/25e7b6885a836fe1487eb4586977fe53dc176d7f/src/game_data_cvrt/data/param/AntiqueStandParam.csv#L43) · [当前容器字段与角色记录](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/vessel_handler.py#L277-L315)

“校验并下载未修改存档”从当前 File 读取新副本。在本地 Worker 中重新验证正文、文件指纹及全文件字节相等后，返回独立的原字节副本。如果游戏已另存到磁盘，页面仍持有先前选择的 File。请重新选择最新备份并核对指纹。

原生变更请求带源文件指纹、目标槽、目标物理记录及预期名称/角色/容器/六槽引用。逻辑计划按请求顺序处理新增、改名、复制、覆盖与删除；先前操作已改变目标时，下一项必须提供该步对应的预期状态。覆盖和删除检查明确确认，复制保持实例引用。新增和覆盖检查实例持有关系、槽内唯一性、普通/深夜位置以及隐藏深夜槽保留。

候选代码的 `pc-steam-c2-v3-100` 布局按库存表相对位置、唯一标记、10 位角色与 70 条附加容器、100×80 字节记录、空行模板、稠密排序、时间及选择器识别。允许单条新增。旧行仅更新顺序字节，新的预设使用首个规范空行。读取器重新解密下载候选，通过区块头独立计算行地址并逐字节核对。游戏角色当前选择和装备都保留。原样导出仍支持空计划。改名与删除的字段实现用于合成验证，尚待相应的游戏对照。

将来为某个游戏版本启用写入时，其规则须提供游戏内名称校验、重名作用域、容量、空槽限制和已解锁容器。事务按这些规则检查计划，对内存副本编码，检查所有非目标密文和容器元数据原样保留；在目标条目内逐字节比较规范化正文，允许范围来自原始目标预设。最后重读校验存档槽、原有库存、当前装备、已修改和保留预设，并由独立原生记录读取路径复核。只有整批检查完成后 Worker 才允许传回修改后的字节。下一版格式必须补足独立读取实现、允许区间及覆盖全部操作的游戏验证证据。
