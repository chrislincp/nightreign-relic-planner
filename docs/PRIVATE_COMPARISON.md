# 在本机核对 A、B、C 三份游戏备份

这个工具把游戏中观察到的库存、容器和六个槽位与浏览器读取结果逐项核对。它使用产品的存档解析器，本机 Chromium 在断网状态下通过 File API 读取三份备份。终端只显示固定检查项目与通过或失败。配合 `scripts/compare-backups.mjs` 可独立检查规范化后的字节差异。

## 准备备份

### Windows 实机的连续新增

App 1.03.3 / Regulation 1.03.5 的本次实际操作是从当前配装选择「保存至默认」，输入名称后新增预设。两次保存各新增一条。使用下列入口时，按顺序给出观察清单、首次新增前的基线、首次新增后的副本、再次新增后的副本。文件名可自选，保留每份副本的起点记录。A0 同时是仅保存退出的对照和首次新增的直接起点。

~~~powershell
node scripts/verify-private-backups.mjs --add-twice "$env:LOCAL_SAVE_DIR/observed-adds.json" "$env:LOCAL_SAVE_DIR/A0.sl2" "$env:LOCAL_SAVE_DIR/B.sl2" "$env:LOCAL_SAVE_DIR/C.sl2"
~~~

以下为合成示例。名称、角色、默认配置的六个遗物和库存总数来自游戏观察，私有清单留在本机。`colors` 的 null 表示该位置的颜色待核对，`filledSlots` 等于 6 表示游戏中六个槽位都已填满。三个普通和三个深夜槽均按顺序核验。

~~~json
{
  "version": 2,
  "operation": "add-twice",
  "names": ["StudyB", "StudyC"],
  "heroId": 1,
  "inventoryTotal": 12,
  "filledSlots": 6,
  "colors": ["red", "green", null, "red", "blue", "yellow"]
}
~~~

本轮实际前序 A0 有两个配装区，逐步核对返回 unknown。另用原基线 A 做 A/B/C 端点对照时，应注明跨过 A0。每次保存都可能重排实例引用。`properties-only` 表示所核对属性可唯一匹配，物理引用另有变化。独立差分仍需检查预设区外变化。Windows 本地核对接受本机盘上的普通文件，远程浏览器设置、网络盘及重解析点会使核对提前结束。

v2 的 `ab` 和 `bc` 分别核对相邻输入的库存、原有预设、当前装备和引用。`additions` 比较新增记录与各自当前装备，以及两次配装的有序属性。`final` 对照最后一份的游戏观察。`match` 返回 0，`unknown`、`mismatch` 或输入格式检查失败返回 1，运行环境或文件访问错误返回 2。遇到不可读槽位，工具提前返回阶段和固定原因。

### 已有单独改名样本时

在已获授权的 PC Steam 离线环境，先完整退出游戏与云同步，另存一份原始备份。保留其独立副本用于恢复。以下操作都使用测试副本；浏览器和脚本无需接触游戏目录。

1. 记录游戏主画面的 App Ver. 与 Regulation Ver.。选择含普通和深夜遗物的槽，记录各已占用存档槽、普通/深夜遗物数量、原生预设总数和当前装备。退出后得到 A.sl2。
2. 从同一基线创建一个名字唯一、游戏接受的原生预设，记下出击角色、容器和六个槽的遗物顺序。保持现有装备和库存，退出后得到 B.sl2。建议同时记录可区分同颜色遗物的词条与收藏状态。另行准备的无操作对照 A0.sl2 用于字节分析。
3. 仅在实际观察到已有预设单独改名且总数不变时，使用该次保存作为本节的 C.sl2。若操作生成了新记录，使用上面的连续新增入口。
4. Windows 接续任务使用仓库外的本机私有目录存放 A.sl2、B.sl2、C.sl2 与 expected.json。原始图片、文件、游戏名称、账号和完整指纹仅保留在本机。

## 填写 expected.json

下面的数值与名称是合成样例。每个已占用的存档槽都要在 A/B/C 对应数组各填一行，`slot` 从 1 开始。`normal`、`deep`、`unknown` 是普通、深夜和类型未知的数量，`presets` 是该存档槽所有角色的原生预设总数。以游戏的类别统计为准。若解析器出现未识别遗物，就保留核对失败，并调查缺失分类。

```json
{
  "version": 1,
  "appVersion": "实机显示的 App Ver.",
  "regulationVersion": "实机显示的 Regulation Ver.",
  "targetSlot": 3,
  "addedName": "StudyB",
  "renamedName": "StudyC",
  "samples": {
    "A": [{"slot":3,"normal":2,"deep":1,"unknown":0,"presets":1}],
    "B": [{"slot":3,"normal":2,"deep":1,"unknown":0,"presets":2}],
    "C": [{"slot":3,"normal":2,"deep":1,"unknown":0,"presets":2}]
  },
  "build": {
    "heroId": 1,
    "vesselId": 11,
    "assignments": [
      {"kind":"normal","color":"red","quality":"delicate","favorite":true},
      null,
      null,
      {"kind":"deep","color":"red","positiveEffects":[90123],"negativeEffects":[90124]},
      null,
      null
    ]
  }
}
```

`assignments` 按游戏中的顺序填写三个普通和三个深夜槽。空位用 null，其余位置必填 `kind` 和 `color`。颜色使用 red、blue、yellow 或 green。可选等级使用 delicate、polished 或 grand。可选的 `positiveEffects`、`negativeEffects` 是该遗物按槽序排列的完整非空词条 ID 列表；空数组表示观察到该类词条为零。忽略该字段表示本次没有足够证据核对具体 ID。请依据已验证的游戏数据映射将角色、容器和词条转成数字 ID，保留对应的游戏内观察。用被测解析器的读出值回填会掩盖识别错误。对照版本字段仅用于本地记录。

## v1 单独改名的执行与判读

安装项目锁定的依赖和 Chromium 后可断开外网运行。下列命令在项目根目录执行，真实备份始终保持只读。

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
node scripts/verify-private-backups.mjs .private
```

脚本现场构建解析模块到内存，创建拦截所有请求的 Chromium 页面，并在选择私有文件前切换离线。页面未启动 HTTP 服务。不要启用 Playwright 跟踪、浏览器录屏或调试日志。

- 退出码 0 且结果 match 表示十个检查全部通过。A/B/C 分别核对已占用槽及分类计数；B/C 分别核对新预设的角色、容器、六槽和可见遗物特征。A→B 核对单条新增、库存、其他槽和当前装备；B→C 核对除目标名称外所有已解析字段，包括六个实例引用和物理记录号。
- 退出码 1 表示输入、解析或核对失败。输出只含失败阶段/检查名称；先核对游戏版本、采样顺序和预期表。两件外观效果完全相同的遗物可能无法凭游戏画面区分，跨 B/C 的二进制实例引用仍单独核对。
- 退出码 2 表示运行环境、私有目录或浏览器不可用。检查 Chromium 安装及四个文件的本地访问权限。

进行字节级核对时再运行 `node scripts/compare-backups.mjs .private/A.sl2 .private/B.sl2` 和 B/C、A/A0 两组对照。记录修改前后各条目差异范围。预期值通过可以证明上述读出行为，允许写入区间、原生名称边界、容量、游戏加载、切换及重进后持久化仍需各自的证据。

## 已有预设的改名与删除

在一份独立的游戏工作副本上依次保留三个完整退出后的文件。E 为基线。在列表中将未装备的临时预设从较长名称改为短名，保存为 F。再删除刚改名的预设并保存为 G。两次操作都保持其他预设、装备及顺序。将示例中的 `1` 换成实际存档槽号（1 至 10）。三个路径均指向已获本机只读授权的备份。

```powershell
node scripts/compare-backups.mjs --preset-delta 1 $baselineFile $renamedFile $deletedFile
```

输出仅包含分类值。分别查看名称尾部、时间、被腾出的行、其余行的顺序、选择器和当前装备。自然保存的其他变化、无法唯一关联的行或原始实例引用变化都需要独立判断。不要将单个分类值直接作为写入许可。

## 解析范围复核

BND4 的主头长度是小端 64 位，条目表使用其声明的记录宽度；不同标志可能改变 ID、名称和偏移字段所在位置。此实现仅接受参考 PC 读取器实际处理的 64 字节主头、32 字节 Names1 记录、32 位数据偏移和 64 位条目长度。目录名按编码标志检验单字节或 UTF-16 字符序列的结束符与目录边界，每个名字的扫描预算为 4096 字节。参考编辑器与浏览器均使用索引生成显示名，真实盘上名称的精确拼写待样本复核。[容器头](https://github.com/JKAnderson/SoulsFormats/blob/9c0da6b0721372b34f36b4be503ec020dca1043a/SoulsFormats/Binder/BND4/BND4.cs#L91-L133) · [目录字段及 PC 存档特例](https://github.com/JKAnderson/SoulsFormats/blob/9c0da6b0721372b34f36b4be503ec020dca1043a/SoulsFormats/Binder/BinderFileHeader.cs#L112-L155) · [标志位序](https://github.com/JKAnderson/SoulsFormats/blob/9c0da6b0721372b34f36b4be503ec020dca1043a/SoulsFormats/Binder/Binder.cs#L65-L70)

解密正文开头的 4 字节不在条目 MD5 覆盖内。不同参考实现对其含义表述不一；Nightreign 专用读取代码以条目边界而非此字取正文长度。因此该值保持原样，未用于推断明文长度、版本或写入能力。合成测试验证了单独改变这四字节对只读能力与原始指纹的影响。[PC 参考实现](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor/blob/0d2ad1494c372098e689c23159656df70ff2d76d/src/packer/_pc.py) · [独立 Nightreign 读取与校验](https://github.com/darthdemono/sl2-analyzer/blob/8b77baf59647252e92487f6752bb797e94c084b1/sl2/crypto.py)
