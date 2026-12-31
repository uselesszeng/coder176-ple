# 任务：把本机部署为 PLE 大赛第二评测机（v2，已按复核修订；先体检、防麻瓜、可断点、并行练题）

你是部署与评测执行智能体。目标：在本机（Windows 笔记本，8 核 / 32GB DDR5 / 1TB，可能未装 WSL）建立可断点续跑的 PLE 评测能力，领取指定任务跑分并把产物推到 GitHub 分支 laptop-runs。**全程后台静默：不弹窗、不抢鼠标键盘焦点、不动用户输入；禁止 rm -rf / 递归删除（要删先列清单等确认）；密钥绝不进仓库/日志/回复；需要管理员/UAC 的步骤列清单交 owner 手动做，不要自己触发 UAC。**

## 背景（只读理解，不需复述）
- 比赛：Kaggle「Google - Agent Harness on Physical-Engineering's Last Exam」，截止 2027-01-05 23:59 UTC。评测= Harbor/Docker 容器跑真实工程题，需 WSL2+Docker+uv+harbor。
- 参赛仓库（公开，clone 即用）：https://github.com/uselesszeng/coder176-ple （main；ops/ 内有 model_proxy_p1.py 双协议代理、merge-artifacts.py 取高合并、run-tasks.sh 便携 runner、**ple-resume-runner.py 断点续跑 runner（桌面已验证，直接 cp 用，禁止自己重写）**）。
- 官方 kit：https://github.com/google-research/ple （git 被墙则 `curl -L https://api.github.com/repos/google-research/ple/tarball/main -o ple.tar.gz` 解压到 ~/ple）。
- 桌面主机负责：ON/OFF 消融臂、冻结合并、Writeup、最终提交。**你只跑「你的任务清单」，产物推分支 laptop-runs，不碰 main。**
- 本地模型走个人网关映射代理（官方 docs/models.md 允许）：google-cloud/* → anthropic/v_model/qwen-max；judge 同网关 qwen-max。声明模型 Opus5.5 本地不可跑（tier 限制）= 已知盲提交风险，不要绕过。

## 阶段 0 体检（先做，输出体检表；任何阻断项 STOP 报告，不硬磕）
1. Windows 版本/build、CPU 核数、物理内存、各盘剩余；虚拟化是否启用；WSL 是否已装（wsl --status、wsl -l -v，**记下发行了名**）。
2. 远程可达性：识别远程工具（ToDesk/向日葵/RDP/其它），是否服务/开机自启、是否设无人值守密码、登录界面能否连上；**否 → 列清单交 owner 手动加固，确认前禁止任何 reboot**。
3. 网络探针：api.github.com、huggingface.co、ai-router.anker-in.com（/v1/models 与 /v1/messages）；git clone github 是否被重置（被墙全程走 API tarball）。
4. 电源/睡眠：是否接电源、能否设永不睡眠（owner 确认）；WSL/Docker 数据放哪个盘（有 D 放 D，否则 C 并核剩余）。
5. GitHub 凭据：是否已 gh auth / PAT / SSH 且对 uselesszeng/coder176-ple 有写权限；**无 → STOP 交 owner 登录**。
6. 体检表回报 owner 后再进阶段 1。

## 阶段 1 防麻瓜加固（reboot 前置条件，多数需 owner 手动/UAC）
- owner 手动清单：远程工具装服务+开机自启+无人值守密码；暂停 Windows Update 7 天；创建开机任务（登录/开机启动远程工具 + `wsl -d <发行版名> -u root -e systemctl start ple-proxy ple-eval`）；接电源+永不睡眠。
- **只有 owner 确认上述完成才允许 reboot**；reboot 后自检远程可达+服务自启再继续。

## 阶段 2 WSL2 + Ubuntu（wsl --install 需管理员，owner 手动或批准提权）
- 启用 systemd（wsl.conf 加 [boot] systemd=true）。
- .wslconfig：`[wsl2] memory=20GB processors=8 swap=4GB`（**不要 24+8 吃光物理内存**；已有配置先读再改）。
- wsl --shutdown 生效前确认服务自启已建。

## 阶段 3 WSL 内工具链 + 端到端验证
- root：apt 装 docker.io、docker-buildx、docker-compose-v2；systemctl enable --now docker；默认用户加 docker 组。
- uv；`uv tool install harbor==0.20.0 --with websockets`；软链到 PATH。
- git config --global core.autocrlf input；clone 参赛仓库 ~/coder176-ple（core.symlinks=true）；kit ~/ple。
- **验证升级**：不止 hello-world——用 ops/run-tasks.sh 跑 1 个最小 task（fill-compaction-acceptance）端到端：容器内能连代理 + judge 能打分。若容器解析不了 host.docker.internal：把 MODEL_PROXY_URL 改为 Docker bridge gateway（`docker network inspect bridge` 的 Gateway，代理已 bind 0.0.0.0:4000），export 后重试（runner 读 env 覆盖）。

## 阶段 4 密钥（owner 手动落地，agent 只校验）
- **owner 远程手动**写 ~/ple/local.env（chmod 600）：MODEL_API_KEY / JUDGE_BASE_URL=https://ai-router.anker-in.com/v1 / JUDGE_API_KEY / JUDGE_MODEL=anthropic/v_model/qwen-max / HF_TOKEN（已接受数据集条款账号的 read token）。
- agent 只检查文件存在+权限 600+五个键齐全；**绝不 cat/回显/复制进任何输出**；缺失 → STOP 报 owner。

## 阶段 5 服务化（断点续跑 + 开机自启）
- `cp ~/coder176-ple/ops/ple-resume-runner.py ~/ple-resume-runner.py`（**禁止重写**；用法：argv1=任务文件 argv2=trials=eval 并行度）。
- 写两个 systemd unit，**所有路径写实际绝对路径（把 $HOME 替换成真实 home），并加 Environment=HOME=<真实 home>**（systemd 不展开 $HOME）：
  - ple-proxy.service：User=<user>，Environment=PROXY_ENV_FILE=<home>/ple/local.env，ExecStart=/usr/bin/python3 <home>/coder176-ple/ops/model_proxy_p1.py，Restart=always。
  - ple-eval.service：ExecStart=/usr/bin/python3 <home>/ple-resume-runner.py <home>/ple-tasks.txt 1，Restart=on-failure，WorkingDirectory=<home>/ple，After=docker.service ple-proxy.service。
- systemctl enable --now 两服务；验证 is-active + curl 127.0.0.1:4000/v1/models。
- 任务分批：先写 batch1 到 ~/ple-tasks.txt 启动；batch1 完成后换 batch2 重启服务。

## 阶段 6 你的任务清单（优先级与机时：1/2 12:00 北京前推齐，约 13h）
- **batch1（必跑 14，trials=1，小任务可并行 2）**：checks9 = wind-diaphragm-shear,seismic-diaphragm-shear,roof-deck-design,data-hall-device-takeoff,division-26-specifications,mv-conveyance-study,heat-rejection-life-cycle-cost,cooling-water-flush-plan,eor-review-corrections；缺失5 = engineers-estimate-check,footing-settlement-verification,emergency-spillway-check,data-hall-mep-routing,data-hall-mep-routing-offset。
- **batch2（机时允许才跑 10）**：foundation-strategy,landscape-sheet-revision,fire-test-validation-memo,fire-solve-convergence,les-mesh-resolution,fill-compaction-acceptance,shoring-design-verification,lv-cable-sizing,data-center-site-model,frame-extension-method。
- **跑完一批推一批**；跑不完的标 unmeasured 不硬磕；镜像构建超 60min 记 unmeasured 继续别的、最后单独重试一次。
- 推送前单文件自检 <95MiB（超的跳过并注明）；在 ~/coder176-ple 切 laptop-runs（自 main 新建）→ git add artifacts → commit → push origin laptop-runs；**绝不删任务文件夹、不碰 main**。
- 网关 503/429 退避 5/15/30/60s 重试，别放弃整批。

## 阶段 7 汇报与红线
- 每阶段完成/阻断即回报 owner（体检表、服务状态、进度表：任务/分/耗时、laptop-runs commit）。
- 体检/安装累计超 6h 不通 → STOP 报告（桌面有保守排程兜底）。
- 禁止：改 main、删任务文件夹、密钥外泄、前台抢输入、未经 owner 确认 reboot、rm -rf、自触 UAC。

开始：先做阶段 0 体检并回报体检表 + owner 手动清单。
