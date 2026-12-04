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
