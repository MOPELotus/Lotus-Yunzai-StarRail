# 来源与许可索引

本文件用于记录 `starrail` 子仓的外部参考来源、固定采用点与许可文件。历史采用点仅代表对应范围的基线，不代表已同步上游全部后续提交。

## 主要参考来源

- **战绩、查询与挑战图**：来自 Lotus-ReFactor `eaf76753` 的个人查询与挑战渲染实现，遵循 [LICENSE](LICENSE)。
- **面板、伤害、遗器评分与群榜**：来自 [Miao-Plugin 28607618](https://github.com/MOPELotus/miao-plugin/tree/2860761836069af80bacee5cb85b6dd2e91ea0b0) 的面板、伤害规则、遗器评分与卡池元数据，保留 MIT 许可。
- **深渊模板**：依据 `Miao-Yunzai` `ac73baa0` 的深渊楼层模板与资源。
- **抽卡模拟迁移**：旧键兼容参考 [StarRail 扩展 7ce226b](https://github.com/jiuyixian/StarRail/tree/7ce226b6c2374996249ca54ac2acac1a549bb860/model)。
- **排名图说明**：参考 [Ark 上游说明](https://github.com/MOPELotus/ark-plugin/blob/e81b5ef9111294c17b2b489aee9a94e4ebc0c9c6/docs/backend.md)。
- **编队引擎**：相关许可见 [team-engine/vendor/LICENSE.HSR_Nous](team-engine/vendor/LICENSE.HSR_Nous)。

详细说明见 [README.md](README.md)。

- [miao-plugin](https://github.com/yoimiya-kokomi/miao-plugin/blob/a4a07eadc059ae641b1bfcb940f40741e52f211b/apps/profile/ProfileChange.js) (commit `a4a07eadc059ae641b1bfcb940f40741e52f211b`): 参考其对 Pro 角色专武别名的解析处理，保留 MIT 许可；未采用去除 Pro 显示标识等其他改动。

### 实时便签（daily-note）
- **布局参考**：来自 `Lotus-ReFactor` 固定提交 [`e28c6df5fd6212ce5943b4a9f7fba6e2bca32653`](https://github.com/MOPELotus/Lotus-ReFactor/tree/e28c6df5fd6212ce5943b4a9f7fba6e2bca32653) 中的 `resources/source-templates/genshin/html/player/daily-note-sr.html` 与 `daily-note-sr.css`。
- **图片素材**：`bg.png`、`uidbg.png`、`avatar.png`、`game-logo.png` 来自先前迁移保留的 `genshin` 模块资源目录（确切上游 Git SHA 未保留），已通过 `assets/daily-note/SOURCES.json` 记录逐文件 SHA256 指纹用于核对。
- **版权说明**：原始项目为 <https://github.com/kissnavel/genshin>，游戏画面与图标版权归原权利方所有；本项目仅引用源已有素材用于模板适配，不宣称获得额外素材许可。

### QQBot 个人档案接入

身份与存储隔离、协议回执绑定及对应业务适配由本项目实现，复用宿主公共身份、档案、存储和协议能力；未引入新的第三方素材。原业务与模板来源继续适用上文记录。

## 奇缘星魂彩框增量

采用 Miao 原上游 [`af93a8fe6d1aa1c1b74efa7ee94c6832068d8178`](https://github.com/yoimiya-kokomi/miao-plugin/commit/af93a8fe6d1aa1c1b74efa7ee94c6832068d8178)（MIT）的奇缘星魂彩框设计，适配列表、练度、详情与遗器评分的 HTML 及原生渲染器；补齐遗器评分中的 `exCons` 投影，奇缘状态与普通星魂等级保持独立。日历使用官方公告明确起止时间，未采用上游固定周期推算。

参考 https://github.com/TsukinaKasumi/StarRail-plugin/commit/6e0401594934d2e375337babe92a8688c8b60704（Apache-2.0）。采用既有挑战和模拟宇宙的奇缘字段投影与彩框并复用本项目解析器，仅使用当前战绩携带的状态，不跨时间使用面板缓存推断历史记录；普通星魂等级不变，4.7数据由既有Miao体系提供。


原神与崩坏：星穹铁道的标准导出默认标记为 UIGF v4.2，保留旧版读取、UIGF v2.3 及 SRGF 兼容逻辑。版本标记调整仅参考 [kissnavel/genshin 的 95b279a](https://github.com/kissnavel/genshin/commit/95b279a97c55a5c7b5ef3121707d08e4fc9df05e) 和 [f6b0ae5](https://github.com/kissnavel/genshin/commit/f6b0ae5f74d9c9ba63e2ae541a4c42e546795545)，许可沿用原模块声明。


## 2026-12-20

本轮星铁改动已采用 [yoimiya-kokomi/miao-plugin `e7fa3fef6d102775e63d7824dfdaf0fef70ebe91`](https://github.com/yoimiya-kokomi/miao-plugin/tree/e7fa3fef6d102775e63d7824dfdaf0fef70ebe91) 中对应砂金•戏浪评分权重调整范围的增量，未采用全部上游改动。

- **HSR_Nous (MIT)**: [HSR_Nous 固定提交](https://github.com/pzc2004/HSR_Nous/tree/cdae2b35da0b3f5f4ece3f8eedd83f247cb1247b) — 敌方主动技能解析与策略机制适配参考（`src/hsr_nous/adapters/enemy_ability.py`、`sim/engine.py`、`tests/test_enemy_ability.py`、`tests/test_enemy_policy.py`），现有 `vendor/LICENSE.HSR_Nous` 保留；上游 TBGD 真实素材再分发许可未确认，本仓未捆绑真实敌库。

本功能仅参考[固定提交](https://github.com/kissnavel/genshin/tree/1a9d02a188c51fa9f1a5d29c6d2da32c78894c3f) 中 model/payLogData.js、model/payLogPrices.js、model/payLogCurrency.js 的商品名称与数值事实，未复制其代码；该上游仓库无 LICENSE，不宣称 GPL 或 MIT 等开源许可。业务消费者、数据模型与文字分页均由星铁模块自写，公共包仅负责协议；JPY 高级战令 2480 另于 [日本区 App Store 商品页](https://apps.apple.com/jp/app/id1599719154) 核对。所有价格均为非实时官方参考价，未新增图像素材，且未经真人接口验证。


敌人技能适配基于 HSR_Nous（MIT 协议，固定提交 `cdae2b35da0b3f5f4ece3f8eedd83f247cb1247b`，许可保留于 `vendor/LICENSE.HSR_Nous`）的有界主动技能子集，本轮补齐了部署者预置模型选择经由原生命令、worker 到 `compileEncounter` 的消费链路。真实 TBGD 敌库因再分发许可尚未确认而不予捆绑，本轮亦未新增真实敌库来源 SHA；engine API 的合成测试仅用于逻辑校验，不代表真实战斗验收。


基于 [yoimiya-kokomi/miao-plugin](https://github.com/yoimiya-kokomi/miao-plugin/commit/8ba68eb2623e24d6fd782611be32211ecc6ce623)（SHA `8ba68eb2623e24d6fd782611be32211ecc6ce623`，MIT 许可，已由 GitHub license API 及本地 `plugins/genshin/panel/miao/LICENSE` 核实）的公开展柜机制，扩展原神与星铁自定义展柜 URL、显示名称及多格式兼容；既有数据源保持不变，配置由主人鉴权保存，请求仅发送公开 UID 且不附带账号凭据；仅限当前适用范围，未全量移植旧插件。

## 千冶•刃遗器评分权重

基础权重继承上游 miao-plugin（MIT 协议）固定版本 https://github.com/yoimiya-kokomi/miao-plugin/blob/8ba68eb2623e24d6fd782611be32211ecc6ce623/resources/meta-sr/artifact/artis-mark.js ，原值为 hp 100、speed 50、recharge 50。保留原来源与 MIT 许可，仅本地局部将千冶•刃（ID 1507）的 speed 与 recharge 调整为 100，其余权重不变。

Lotus-Yunzai 局部适配说明：参考 <https://github.com/yoimiya-kokomi/miao-plugin/blob/8ba68eb2623e24d6fd782611be32211ecc6ce623/models/artis/ArtisMark.js> （保留 MIT 许可），仅对千冶•刃（ID 1507）连结绳 recharge 主词条按同稀有度、同强化等级 hp/recharge 元数据等比校准并同步 score 与 main，缺失时回退原分；其余规则、基准与权重不变，非上游全量采用。

本轮星穹铁道部分唯一新增参考来源为 [https://github.com/yoimiya-kokomi/miao-plugin/commit/3c448ed204efb76657a8cfcca6ca9d133e12a269](https://github.com/yoimiya-kokomi/miao-plugin/commit/3c448ed204efb76657a8cfcca6ca9d133e12a269)（MIT 许可），仅按需采纳耀嘉音与艾莲的伤害及辅助效果、光锥「闪亮如她」与「雨天请勿排班」的效果以及遗器评分权重，不涉及整库引入，同时继续保留千冶•刃的本地修复与既有的历史 fork 规则。
