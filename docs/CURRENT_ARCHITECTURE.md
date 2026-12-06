# 梁相：当前架构与事实索引

核对日期为 2026-12-07（北京时间）。`PLUGIN_VERSION=2.0.1`，配套社区后台为 `2.0.1-u1`，SQLite schema 18。旧版发布及演练记录保留在 [2.0 验收](RELEASE_2_READINESS.md) 和 [工作清单](WORK_TRACKER.md)。

## 当前运行边界

- 主面板左侧显示个人余香，右侧显示今日凝香，下一炷进度保留在环上。水满为 500 炷，游鱼门槛为大于 100 炷。业务数据与装饰动效独立。
- 新建社区日盘 9 点开放，19 点封盘定梁，22 点结算。个人净收益最高为投入的五倍。原场次沿用各自规则。2.0.0 通过晚盘入口操作同一池。详见[钱包与梁股](MARKET_WALLET.md)。
- 点映购票、请愿预留、释放和播出扣款均使用社区 SQLite 钱包。演练环境使用独立测试钱包。程序在鉴权并核价后才写入。固定高节目单按[版本化片目](../src/backend/theater-catalog.json)加载，设置 `LIANGXIANG_THEATER_CATALOG` 可增加新节目。旧换版票根以节目 ID 与哈希保留。视频从 GitCode 优先下载，GitHub 备用，本机校验后缓存。票根 24 小时内可复看。
- 社区后台负责预留、扣香与播出。每天北京时间 22 点截稿，次日最多播出一份入选原稿。详见[投稿与播出规则](RADIO_REVIEW.md)。
- 案牍支持定时上香。新间隔 1–60 分钟，旧设置保留。按完整业务日校验速率，达到上香日限额后等到次日。累计钱包内的市场收支、点映、请愿都独立于上香和凝香日额度。
- 插件、Host、Client、社区后端同仓；官网 `liang-xiang-page` 独立构建；DSH 源码只读。兼容基线、实包、公开媒体与发布条件见[2.0.1 验收](RELEASE_201_READINESS.md)与[兼容说明](COMPATIBILITY.md)。

## 权威数据流

```text
DSH 最终请求用量
  → compat/dsh 观察与持久化游标
  → Host 按请求路由折算 Pro 当量
      ├─ 在线：签名声明 → Backend / SQLite 累计钱包与事务记账
      └─ 离线：独立本地账本
  → 云端 SSE → Host → 同源 HTTP + SSE → 今日梁案 / 香火环 / 梁祠 / 香火交易
```

- 在线 Backend 决定扣香、幂等票据、唯一香客、聚合与快照；浏览器只发送意图。
- 社区仍为 `DEV_STAGING_ONLY` 软信任：安装密钥不等于实名身份，Token 是 Host 声明，不是可验证生产票权。
- 在线与离线分别保存身份投影、香火、投票、梁案和档案；共享已结算会话游标以避免同一用量重复凝香。
- 梁位、梁子与统计来自同版权威快照。网络失败保留在线偏好、锁票并自动重连，不静默切换模式。
- 不保存或传输提示词、回复、源码、会话正文或原始文件路径；Backend 不接收模型名。
- 自动上香的本机夯/拉统计由 Host 按模式持久化，页面与手动记录合并展示；Backend v11 的原始成交回执用于丢回执后的准确重放，不改变投票额度。
- 实时请求活动是独立的 Host → Client 布尔信号，只在开始/结束翻转推送；不读取块正文、不估算数字、不写账本或发送至社区。水草附近的泡泡沿实际水深上升、在水面破开；无水／极薄水层只留环底呼吸光。持续活动不覆盖今日凝香；确认结算短显到账与余香，已确认上香支出也短显个人余香。详见 [`PLANT_ACTIVITY_BALANCE.md`](PLANT_ACTIVITY_BALANCE.md)。

## 当前产品行为

| 功能 | 最终规则与资料 |
|---|---|
| 累计钱包 | 可用/冻结分离；首次新版协议接入前仍按日清零，仅承接启用当日真实余额与余量；启用后跨日累计且不可降回日账，同身份旧请求给出明确升级保护。共用唯一钱包，见 [`MARKET_WALLET.md`](MARKET_WALLET.md) |
| 香火交易 | 主面板可直达梁股。新日盘每天 9 点开放投入和撤回，19 点封盘定梁，22 点揭晓。旧三盘沿用开盘时的规则。K 线与潮汐可缩放或平移，点位显示梁位、夯拉和个人投入。大肥鱼按操作播报。见[钱包与旧版兼容](MARKET_WALLET.md)。 |
| 小难梁 | 有票且梁位 <25%；25%–<50% 为梁工。旧梁案和档案保留原规则，见 [`ISSUE2_IMPLEMENTATION.md`](ISSUE2_IMPLEMENTATION.md) |
| 凝香 | Pro ×1；Flash、其他及未知 ×0.5；按每个请求最终用量结算。V4.1 路由与重试/迁移边界见 [`INCENSE_POLICY.md`](INCENSE_POLICY.md)、[`PR7_REVIEW.md`](PR7_REVIEW.md) |
| 拍梁子 | 单击 200ms 判定开合；双击/连拍保持面板状态。主面板固定，独立三行短句下落渐隐，见 [`PR6_FEEDBACK_REDESIGN.md`](PR6_FEEDBACK_REDESIGN.md) |
| 定时上香 | 案牍可设每 1–60 分钟、每次最多 1–500 炷。手动优先，Host 读取服务端余香、日额度与速率预算；旧固定计划保持至主动改设。见 [定时上香](DAY_END_INCENSE.md) |
| 连接 | 候选优先每 Host 一条云 SSE；健康时低频校准、旧后台或故障回退 cadence；浏览器复用本机 SSE。已发布版的原轮询基线见 [`CONNECTION_EFFICIENCY.md`](CONNECTION_EFFICIENCY.md) |
| 更新说明 | 仅展示当前版相对上次正式版的一份说明，不补播历史；最高已读版本防止旧版自动弹出，可从案牍主动重看。保留首次指导、QQ 二维码及鸣谢 |
| 本机观察数据 | 保留 Host 每秒采样、1 分钟成桶、按日存储和只读出图接口；缺口不补、换案断开。本机观察不混入市场官方数据或结算；案牍统一进入香火交易。数据契约与旧独立界面说明见 [`LIANGXIANG_BARS.md`](LIANGXIANG_BARS.md) |

投票额度默认每分钟恢复 500 炷，桶容量与单次请求仍各最多 500 炷；新定时上香计划按保存的间隔与日额度运行。
凝香速度核对结论与未核验边界见 [`INCENSE_AUDIT.md`](INCENSE_AUDIT.md)。
梁小号保留称号展示，不再响应点击、悬停或键盘聚焦弹出解释。

Desktop 通过原生“插件 → 添加插件”输入完整包名 `dsh-liangxiang` 安装；命令行 WebUI 独立管理 Profile。安装图解、升级和卸载见 [`INSTALL.md`](INSTALL.md)。
插件市场的搜索卡片／详情来源、主UI／梁股／梁祠三图准备与渠道优先级见 [`PLUGIN_MARKET_DISTRIBUTION.md`](PLUGIN_MARKET_DISTRIBUTION.md)；每次正式发布重新核实，不由README更新推断所有市场已同步。
在线一直连不上时先排查 DSH Host 到社区的网络；部分地区可尝试代理，见 [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md)。

## 实现位置

- `src/domain/`：纯业务规则、倍率、梁位与档案聚合。
- `src/shared/`：Host、Client、Backend 的 wire 校验及版本。
- `src/compat/dsh/`：DSH 接口、请求用量、存储与升级适配的唯一接触层。
- `src/host/`：结算、持久化、模式、定时上香排期、同源路由与生命周期。
- `src/client/`：交互与展示，不持有余额或投票权威。
- `src/client/request-id.ts`：上香与市场共用的浏览器幂等请求号生成器；兼容局域网HTTP，普通随机兜底不用于密钥、身份或签名。
- `src/backend/`：HTTP、SQLite 事务、身份、票据、快照与梁祠。

存储使用既有 DSH storage domain。在线为 `liangxiang.json`，离线为 `liangxiang_local.json`；
走势是唯一例外，按业务日落 `storages/liangxiang-bars/days/<date>.json`（可重建的派生数据，坏文件只跳过）；
正常更新/卸载不删除账本。Backend 数据位于运维配置的 SQLite 文件，迁移和备份规则见 [`121-vps-deploy.md`](121-vps-deploy.md)。

## 验证与协作

当前多项工作与待审核建议逐项记在 [`WORK_TRACKER.md`](WORK_TRACKER.md)；每项完成即更新，不用旧验证记录推断新任务已完成。
社区PR #30同步、1.3版本冲突处理和HTTP兼容性漏测原因见 [`PR30_INTEGRATION.md`](PR30_INTEGRATION.md)。
主面板浅蓝水景的现行设计见 [`MAIN_PANEL_BLUE_UI.md`](MAIN_PANEL_BLUE_UI.md)；原有市场样稿的落实与验收边界见 [`MARKET_UI_ALPHA12.md`](MARKET_UI_ALPHA12.md)。
市场盘名、常驻投入／香池、业务时钟、点位浮层及紧凑金额的alpha10验证结果见 [`MARKET_UI_ALPHA10.md`](MARKET_UI_ALPHA10.md)。
DSH侧栏默认280px、梁相外框256px的实现与实测见 [`DSH_LAYOUT_WIDTH.md`](DSH_LAYOUT_WIDTH.md)；alpha8按最终反馈保持256px，新增梁股直接入口与紧凑统计，指针关闭失焦、键盘关闭归还焦点。

完成变更至少运行 `pnpm run verify`；DSH/打包触点运行 `smoke:clean-profile`，UI 运行
`smoke:browser-clean-profile`，权威/API 变化运行 `smoke:online`，提交和推送必须通过隐私门禁。
当前交易候选的验证证据集中记录在 [`MARKET_VALIDATION.md`](MARKET_VALIDATION.md)，
隔离演示步骤见 [`MARKET_LOCAL_TEST.md`](MARKET_LOCAL_TEST.md)，香港备服专用部署与加速签名演练见 [`MARKET_REHEARSAL.md`](MARKET_REHEARSAL.md)。
多客户端人工测试另用真实业务时钟、独立身份/数据库和出口IP白名单，固定部署及隔离规则见 [`INTERNAL_TEST.md`](INTERNAL_TEST.md)。
最新实际安装、人工环境及旧版原位升级的独立验收见 [`INTERNAL_TEST_READINESS.md`](INTERNAL_TEST_READINESS.md)；两分钟一天的演练不改真实时钟内测实例。
当前alpha8入口、回滚缓存故障注入及新12客户端三批派彩见 [`MARKET_REHEARSAL_ALPHA8.md`](MARKET_REHEARSAL_ALPHA8.md)；alpha7旧协议证据见 [`MARKET_REHEARSAL_ALPHA7.md`](MARKET_REHEARSAL_ALPHA7.md)；alpha5的DSH手工收盘历史保留在 [`MARKET_REHEARSAL_REPORT.md`](MARKET_REHEARSAL_REPORT.md)，均不作为并发容量结论。
[`RELEASE_READINESS_1_2.md`](RELEASE_READINESS_1_2.md) 仅保留 1.2 发布验收记录，不能代替当前候选检查。

个人 fork 从最新社区 main 开发并向 main 提 PR；三平台锁定依赖、隐私与完整安装、
浏览器及隔离在线检查均通过后由维护者审核合入。CI 使用只读权限，不重复运行 push 检查。
每批前后端开发通过相应验证后立即提交并推送个人fork功能分支暂存；这不授权社区合入、公开发布或部署。
dev 已在全部历史进入 main 后删除，本机远程跟踪引用已清理；不再自动晋级。
PR 必须来自作者本人的个人 fork、非默认功能分支；主仓禁止创建开发分支与直接推送。
普通账号自动运行 CI；新注册账号首次贡献仍受 GitHub 运行审批限制。
协作与 DSH alpha 预警以 [`CI.md`](CI.md) 为准，代码合入不授权发布或部署。

每次上线均需独立执行 `scripts/deploy-check.sh` 核实真实运行版本；不能从源码或 CI 成功推断生产已更新。
更换服务器、公网IP或入口线路时，必须先通过[中国大陆可用性门禁](121-vps-deploy.md#0-换服前置门禁中国大陆可用性)：
独立入口/测试库、多地三网与晚高峰、旧新对照、真实HTTPS和SSE及当期并发目标，先形成可审阅结论再按授权切换；
缺少证据或持续失败时不得直接切换正式流量，并须保留旧服、完整备份与单写者回退。
