# 上游研究与分发记录

|固定来源|可评估的范围|许可与证据限制|
|---|---|---|
|[Relic Browser](https://github.com/metinc/nightreign-relic-browser/tree/46069a2076c88290f21656af26ab85df44807d88)|浏览器解析、Rust 组合搜索|仓库标注 MIT。游戏文本、图像及参数需独立核查。|
|[Relic Vault](https://github.com/tonydavis629/nightreign-relic-vault/tree/ab400ff5dba97e35d03bafc28860bc723b305ca8)|只读库存、评分规则|仓库标注 MIT。社区推断的叠加关系尚待验证。|
|[Save Editor](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/tree/0d2ad1494c372098e689c23159656df70ff2d76d)|容器、预设与名称布局|仓库标注 MIT。发布说明提及 1.03.4，目标 Regulation 的写入兼容性待实测。|
|[Rolling Pool Editor](https://github.com/ip1259/Rolling_Pool_Editor/tree/25e7b6885a836fe1487eb4586977fe53dc176d7f)|Regulation 1.03.5 的原生词条 ID、模板与池引用、正权重记录|上游 README 的 MIT 声明针对复用的 Smithbox 加解密与读写库。项目使用版本化词条 ID 与简中显示词典。简中文本的来源见 [词典核对记录](OFFICIAL_EFFECT_TEXT.md)，其公开分发依据仍待核实。|
|[ER Save Manager](https://github.com/Hapfel1/er-save-manager/tree/d149e280be8f0c4ff7498529aecef886b4d1c2a2)|公开行为|Source Available，未批准代码复用。|
|[Nightreign Data Tools](https://github.com/ParaphrazeTutorials/nightreign-data-tools/tree/dafcb2de9837b58cef64960b672d21e3841b0abe)|数据组织参考|代码、游戏数据、文本及图像的独立分发权待核查。|
|[Deep of Night](https://eldenring.wiki.gg/wiki/Nightreign:Deep_of_Night)|玩法描述线索|不作为游戏文件偏移或具体词条叠加证明。|

解析行为及差异见 SAVE_FORMAT.md，数据证据见 GAME_RULES.md。发布前需核对每个实际分发模块的许可证与版权通知。

ER Save Manager 固定版本的 2026-07-22 许可将阅读、个人构建和向上游贡献与对外分发分开规定。本工程只参考公开行为。Data Tools 固定树未找到代码／数据／美术的分发许可。SoulsFormats 和 sl2-analyzer 仅用于交叉核对容器与明文头部的行为。[ER Save Manager 许可](https://github.com/Hapfel1/er-save-manager/blob/d149e280be8f0c4ff7498529aecef886b4d1c2a2/LICENSE)

浏览器产物附带解析参考实现的两份 MIT 原始声明和实际打包的运行时依赖声明。开发工具 wabt 仅用于从项目 WAT 源码复现比较器。目标版本按 Steam 平台公告区分，2026-07-02 的 PC 版列出 App 1.03.3 和 Regulation 1.03.5，9 月更新针对 PlayStation。存档写入能力仍需本地版本样本证明。[Steam 公告](https://nightreign.eldenring.jp/article/260702_1.html) [PlayStation 公告](https://nightreign.eldenring.jp/article/260918_1.html)

角色选择使用用户提供的十张角色插画，按原稿文件名与游戏角色对应，项目保存 192 × 192 的透明 WebP 缩略图。
