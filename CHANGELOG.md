# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Fixed

- fix(harness): D4 对齐：移除预算兜底与 verify 外层循环，冻结版仅留 owner 三补丁
  - 现象：冻结版含两处超范围补丁（21600 预算兜底、20% 剩余比例 verify 外层循环），与 owner D4 批准三补丁不符
  - 根因：72b5885 自行追加 DEFAULT_BUDGET_SEC 与 VERIFY_ROUND_FRACTION，超出批准范围
  - 引入来源：commit 72b5885
  - 修复提交：Ref: #176（哈希待回填）
- fix(harness): PLE_THINKING 默认 off（Opus 5.5 拒 budget_tokens；不传思考级别网关默认 max 不损推理）——现象：评测侧 Opus 对 budget_tokens 全题 400 归零风险；根因：默认 high 经 Pi 发 budget_tokens；引入来源：commit f95eb56；修复提交：本条对应提交（哈希待回填），Ref Who-am-I#176
- fix(harness): P0/P1 冲刺补丁（路由兜底/脱敏/守卫/预算/merge/故障注入）+ M1 scratch 过滤——现象：claude 仅 MODEL_BASE_URL 误走 openai-completions、公开仓 ops 含内部网关域名、守卫把 NOTES.md 当交付物掩盖 force-write、故障路径可能 error 收尾；根因：provider 无兜底/硬编码域名/present 未排除 scratch/预算无 defaults/merge 无双向校验；引入来源：commit f95eb56 与 62619f0；修复提交：本条对应提交（哈希待回填），Ref Who-am-I#176
- fix(harness): 修绘图任务零分的溢出误判与图像通道缺失（D8/D9）——现象：batch A 实测 data-hall-mep-routing/-offset 零分（exit 2，网关 400 "Range of input length should be …"，任务要求读 PNG 图纸为图像）；根因：CONTEXT_FULL 正则未覆盖网关溢出文案 + 纯文本通道把图像 base64 塞历史；引入来源：commit b364db4；修复提交：本条对应提交（哈希待回填），Ref Who-am-I#124

### Added

- feat(harness): 显式英文语言指令（交付物/notes/终稿必须英文）+ 清理中英混杂注释（语言表面审计：评分只读交付物/终稿/Writeup，代码注释语言不影响评分）
- feat(harness): pivot 至 pi-opus 基座+守卫层（Pi 1.1.0 原生 anthropic、声明 claude-opus-5-5、fresh-verifier、ple_check 契约检查、披露纪律、merge 覆盖优先；Gate A 冷构建全阶段 PASS）
- feat(harness): verify-before-done 验证门与工程系统提示词（首轮后经 --resume 跑自检轮：回读交付物/复算/真跑 validator/补缺；VERIFY_MIN_SEC=1200、单验证轮、usage 累加、二轮失败不惩罚首轮）
- feat(dev): batch A 二十任务 artifacts 入库（run 均值 0.255，19/29 usable）
- feat(dev): 提交 data-center-site-model dev 产物（score 1.000/4193s）
- feat(harness): 抽取 coder176 内核并实现 relay 远程模式 + Python 壳（agent/ 27 文件零 npm 依赖；TASK_RELAY_URL 时文件/命令工具经 taskbridge.Relay 作用于任务容器；含审查返工 M1-M4 健壮性修复与低危修复；serve.py/harness.py/submission.yaml + taskbridge.py Apache-2.0）

### Internal

- chore(freeze): 冻结单根提交：合并桌面21+笔记本21取高并集（均分0.382），ops/ 私有化移除
- test(ops): P0 实证落盘（mock 网关捕获 3 真实 Pi 请求无被拒参数+短任务 done+400 规则自测 2/2）
- feat(ops): 地理分区 v4（笔记本=大陆IP 只跑 17 无 GitHub 依赖任务；12 GitHub 依赖+消融双臂归桌面；地理探针/镜像源/API+PAT 或 CNB relay 推送）——补登 d9f43dc/f7c196a
- fix(ops): 按 #176 复核修订部署提示词 v2 + 固化断点续跑 runner——补登 4b334df
- docs(ops): 第二评测机部署提示词全文（同 Who-am-I#176）——补登 87b5196
- chore(ops): 运维脚本进仓库（model_proxy_p1 双协议代理/merge-artifacts 取高并集/run-tasks 便携评测 runner），供第二台机器 clone 即用
- chore(repo): 初始化 PLE 参赛仓库骨架（纯 MIT + 赛事文件布局 + LF 行尾约定）
