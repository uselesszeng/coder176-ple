# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Fixed

- fix(harness): 修绘图任务零分的溢出误判与图像通道缺失（D8/D9）——现象：batch A 实测 data-hall-mep-routing/-offset 零分（exit 2，网关 400 "Range of input length should be …"，任务要求读 PNG 图纸为图像）；根因：CONTEXT_FULL 正则未覆盖网关溢出文案 + 纯文本通道把图像 base64 塞历史；引入来源：commit b364db4；修复提交：本条对应提交（哈希待回填），Ref Who-am-I#124

### Added

- feat(harness): pivot 至 pi-opus 基座+守卫层（Pi 1.1.0 原生 anthropic、声明 claude-opus-5-5、fresh-verifier、ple_check 契约检查、披露纪律、merge 覆盖优先；Gate A 冷构建全阶段 PASS）
- feat(harness): verify-before-done 验证门与工程系统提示词（首轮后经 --resume 跑自检轮：回读交付物/复算/真跑 validator/补缺；VERIFY_MIN_SEC=1200、单验证轮、usage 累加、二轮失败不惩罚首轮）
- feat(dev): batch A 二十任务 artifacts 入库（run 均值 0.255，19/29 usable）
- feat(dev): 提交 data-center-site-model dev 产物（score 1.000/4193s）
- feat(harness): 抽取 coder176 内核并实现 relay 远程模式 + Python 壳（agent/ 27 文件零 npm 依赖；TASK_RELAY_URL 时文件/命令工具经 taskbridge.Relay 作用于任务容器；含审查返工 M1-M4 健壮性修复与低危修复；serve.py/harness.py/submission.yaml + taskbridge.py Apache-2.0）

### Internal

- chore(ops): 运维脚本进仓库（model_proxy_p1 双协议代理/merge-artifacts 取高并集/run-tasks 便携评测 runner），供第二台机器 clone 即用
- chore(repo): 初始化 PLE 参赛仓库骨架（纯 MIT + 赛事文件布局 + LF 行尾约定）
