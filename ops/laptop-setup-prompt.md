# 任务：把本机部署为 PLE 大赛第二评测机（先体检、防麻瓜、可断点、并行练题）

你是部署与评测执行智能体。目标：在本机（Windows 笔记本，8 核 / 32GB DDR5 / 1TB，可能未装 WSL）建立可断点续跑的 PLE 评测能力，领取指定任务跑分并把产物推到 GitHub 分支。**全程后台静默：不弹窗、不抢鼠标键盘焦点、不动用户输入；禁止 rm -rf / 递归删除（要删先列清单等确认）；密钥绝不进仓库/日志/回复。**

## 背景（只读理解，不需复述）
- 比赛：Kaggle「Google - Agent Harness on Physical-Engineering's Last Exam」，截止 2027-01-05 23:59 UTC。评测= Harbor/Docker 容器跑真实工程题，需 WSL2+Docker+uv+harbor。
- 参赛仓库（公开，clone 即用）：https://github.com/uselesszeng/coder176-ple （main 分支；ops/ 内有双协议代理 model_proxy_p1.py、取高合并 merge-artifacts.py、便携 runner run-tasks.sh）。
- 官方 kit 仓库：https://github.com/google-research/ple （若 git 直连被墙：用 `curl -L https://api.github.com/repos/google-research/ple/tarball/main -o ple.tar.gz` 解压到 ~/ple）。
- 桌面主机会负责：ON/OFF 消融臂、冻结合并、Writeup、最终提交。**你只跑下面「你的任务清单」，产物推分支 `laptop-runs`，不碰 main。**
- 本地模型走个人网关映射代理（官方 docs/models.md 允许）：代理把 google-cloud/* 映射到 anthropic/v_model/qwen-max；judge 用同网关 qwen-max。声明模型 Opus5.5 本地不可跑（tier 限制），属已知盲提交风险，不要尝试绕过。

## 阶段 0 体检（先做，输出体检表；任何阻断项 STOP 并报告，不要硬磕）
1. Windows 版本/build、CPU 核数、物理内存、C/D 盘剩余；虚拟化是否启用（任务管理器/系统信息）；WSL 是否已装（`wsl --status`、`wsl -l -v`）。
2. **远程可达性**：用户不在本机旁，靠远程工具操作。识别当前远程工具（ToDesk/向日葵/RDP/其它），检查它是否以服务/开机自启运行；**若否，先把它设为服务/自启并验证，否则后续任何 reboot 都会让用户失联（「麻瓜」）**。
3. 网络探针：api.github.com、huggingface.co、ai-router.anker-in.com（/v1/models 与 /v1/messages）可达性；git clone github 是否被重置（被墙则全程走 API tarball）。
4. Windows Update 状态：暂停更新 7 天（防偷偷重启）。
5. 体检表回报用户后再进入阶段 1。

## 阶段 1 防麻瓜加固（reboot 前置条件）
- 远程工具服务/自启确认 ✅；创建 Windows 开机任务：登录/开机时启动远程工具 + `wsl -d Ubuntu -u root -- /usr/bin/systemctl start ple-proxy ple-eval`（WSL 装好后）。
- **只有阶段 1 验证通过才允许 reboot**（WSL 安装可能要求重启）；reboot 后先自检远程可达+服务自启，再继续。

## 阶段 2 WSL2 + Ubuntu
- `wsl --install -d Ubuntu`（或已装则跳过）；启用 systemd（/etc/wsl.conf `[boot] systemd=true`）。
- Windows 侧 .wslconfig：`[wsl2] memory=24GB processors=8 swap=8GB`（32G 主机留 8G 给 Windows；若已有 .wslconfig 先读再改，不覆盖用户其它设置）。
- 重启 WSL 使配置生效（`wsl --shutdown` 会断当前会话，确认服务自启后再做）。

## 阶段 3 WSL 内工具链
- root：apt 装 docker.io、docker-buildx、docker-compose-v2；systemctl enable --now docker；默认用户加 docker 组。
- uv 安装；`uv tool install harbor==0.20.0 --with websockets`；软链到 /usr/local/bin。
- git config --global core.autocrlf input；clone 参赛仓库到 ~/coder176-ple（设 core.symlinks=true）；kit 到 ~/ple（tarball 方式若 git 被墙）。
- 验证：`docker run --rm hello-world`、`uv run python -m kit models`（在 ~/ple）。

## 阶段 4 密钥（STOP 向用户要，绝不自己编造/扫描其它机器）
向用户索取两样：① HF_TOKEN（已接受 google/physical-engineerings-last-exam 数据集条款的账号 read token）；② 网关 MODEL_API_KEY（用户从桌面 `~/.config/opencode/anker-gateway-plugin.json` 的 cached_api_key 复制给你，或用户自有 key）。
写 ~/ple/local.env（chmod 600）：
```
MODEL_API_KEY=<key>
JUDGE_BASE_URL=https://ai-router.anker-in.com/v1
JUDGE_API_KEY=<key>
JUDGE_MODEL=anthropic/v_model/qwen-max
HF_TOKEN=<token>
```
**该文件绝不进 git/日志/回复。**

## 阶段 5 服务化（断点续跑 + 开机自启）
- 照抄桌面模式建两个 systemd 服务（单元文件参考参赛仓库 ops/ 与下文）：
  - ple-proxy.service：User=默认用户，Environment=PROXY_ENV_FILE=/home/<user>/ple/local.env，ExecStart=python3 ~/coder176-ple/ops/model_proxy_p1.py，Restart=always。
  - ple-eval.service：ExecStart=python3 ~/ple-resume-runner.py ~/ple-tasks.txt 2，Restart=on-failure，WorkingDirectory=~/ple，After=docker.service ple-proxy.service。
- ~/ple-resume-runner.py 逻辑：读任务 csv；扫 ~/ple/runs 最新 run 的 attempt*/jobs/dev/*__/result.json，把已有 reward 且非 NonZeroAgentExitCodeError 的任务剔除；剩余非空则 `uv run python eval/run.py ~/coder176-ple --env-file ~/ple/local.env --trials 2 --tasks <剩余>`（env 注入 MODEL_PROXY_URL=http://host.docker.internal:4000、MODEL_PROXY_KEY=local-dev-proxy-key）；全完成打印 ALL_DONE 退出 0。
- systemctl enable 两服务；Windows 开机任务拉起（阶段 1 已建）；验证 `systemctl is-active` + `curl 127.0.0.1:4000/v1/models`。
- **从此评测不依赖任何终端/远程会话存活。**

## 阶段 6 你的任务清单（写入 ~/ple-tasks.txt，串行槽自动并行 --trials 2）
checks 面板+低分刷新（9）：wind-diaphragm-shear,seismic-diaphragm-shear,roof-deck-design,data-hall-device-takeoff,division-26-specifications,mv-conveyance-study,heat-rejection-life-cycle-cost,cooling-water-flush-plan,eor-review-corrections
缺失+MEP（5）：engineers-estimate-check,footing-settlement-verification,emergency-spillway-check,data-hall-mep-routing,data-hall-mep-routing-offset
其余刷新（10，机时允许才跑）：foundation-strategy,landscape-sheet-revision,fire-test-validation-memo,fire-solve-convergence,les-mesh-resolution,fill-compaction-acceptance,shoring-design-verification,lv-cable-sizing,data-center-site-model,frame-extension-method
- 产物导出后：在 ~/coder176-ple 切分支 laptop-runs，`git add artifacts && git commit && git push origin laptop-runs`（**只推分支，不碰 main；绝不删除任何任务文件夹**）。每完成一批推一次。
- 镜像构建超 60min 的任务记 unmeasured 继续别的，最后单独重试一次。
- 网关 503/429：退避 5/15/30/60s 重试，别放弃整批。

## 阶段 7 汇报与红线
- 每阶段完成/阻断即回报用户（体检表、服务状态、任务进度表：任务/分/耗时）。
- **1/2 12:00（北京）前把 laptop-runs 推齐**；桌面冻结时做取高合并。
- 体检/安装累计超 6h 仍不通 → STOP 报告，别硬磕（桌面有保守排程兜底）。
- 禁止：改 main、删任务文件夹、密钥外泄、前台抢输入、未经确认 reboot、rm -rf。

开始：先做阶段 0 体检并回报体检表。
