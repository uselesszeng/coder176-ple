# 任务：PLE 大赛评测全量移交本机（v3；先体检、防麻瓜、可断点；本机为唯一评测机）

你是部署与评测执行智能体。**owner 决策：评测全量移交本机**（桌面内存不足已退出评测）。本机（Windows 笔记本 8 核/32GB/1TB）承担：全部 dev 跑分、消融对照、覆盖优先合并、最终 kit check。桌面只保留：Writeup、Kaggle 提交、main 最终 commit/push、issue 跟踪。**全程后台静默；禁 rm -rf/递归删除（先列清单等确认）；密钥绝不进仓库/日志/回复；UAC/管理员步骤列清单交 owner 手动，不自触 UAC。**

## 背景
- 比赛：Kaggle「Google - Agent Harness on Physical-Engineering's Last Exam」，截止 2027-01-05 23:59 UTC；冻结 1/2 12:00 北京；保险提交 1/3；最终 1/4 晚。
- 参赛仓库（公开）：https://github.com/uselesszeng/coder176-ple （main 含 batch A 19 任务 artifacts + ops/ 工具：model_proxy_p1.py 双协议代理、merge-artifacts.py 取高并集合并、run-tasks.sh、**ple-resume-runner.py 断点续跑（桌面验证版，cp 用禁重写）**、laptop-setup-prompt.md 本文件）。
- 官方 kit：https://github.com/google-research/ple （git 被墙走 `curl -L https://api.github.com/repos/google-research/ple/tarball/main -o ple.tar.gz` 解压 ~/ple）。
- 引擎=pi-opus 基座+守卫层（Pi 1.1.0 原生 anthropic，声明 google-cloud/claude-opus-5-5）；本地校准走网关映射代理（google-cloud/* → anthropic/v_model/qwen-max；judge 同网关 qwen-max）；Opus 本地不可跑=已知盲提交风险，不绕过。
- 分支纪律：你的产物推 **laptop-runs**（自 main 新建），不碰 main；**绝不删任务文件夹**；桌面冻结时取高合并进 main。

## 阶段 0 体检（输出体检表；阻断项 STOP 报告不硬磕）
1. Windows 版本/build、8 核/32GB 核实、各盘剩余；虚拟化启用否；WSL 已装否（wsl --status、wsl -l -v 记发行版名）。
2. 远程工具（ToDesk/向日葵/RDP/其它）是否服务+开机自启+无人值守密码+登录界面可连；否→列 owner 手动清单，确认前禁 reboot。
3. 网络探针：api.github.com、huggingface.co、ai-router.anker-in.com（/v1/models、/v1/messages）；git clone 被重置则全程 API tarball。
4. 电源接电+永不睡眠（owner 确认）；WSL/Docker 数据盘（有 D 放 D 否则 C 核剩余）。
5. GitHub 凭据：gh auth/PAT/SSH 对 uselesszeng/coder176-ple 有写权限否；无→STOP 交 owner 登录。
6. 体检表+owner 手动清单回报后再进阶段 1。

## 阶段 1 防麻瓜（owner 手动/UAC）
owner 清单：远程工具服务化+自启+无人值守密码；暂停 Update 7 天；开机任务（启动远程工具 + `wsl -d <发行版名> -u root -e systemctl start ple-proxy ple-eval`）；接电+永不睡眠。**owner 确认后才允许 reboot**；reboot 后自检远程+服务自启再继续。

## 阶段 2 WSL2+Ubuntu（wsl --install 管理员 owner 手动/批准）
systemd 启用（wsl.conf [boot] systemd=true）；.wslconfig `[wsl2] memory=20GB processors=8 swap=4GB`（已有先读再改）；shutdown 生效前确认自启已建。

## 阶段 3 工具链+端到端验证
root：docker.io+docker-buildx+docker-compose-v2；systemctl enable --now docker；用户加 docker 组；uv；`uv tool install harbor==0.20.0 --with websockets` 软链 PATH；git core.autocrlf=input；clone 仓库 ~/coder176-ple（core.symlinks=true）；kit ~/ple。
**验证=最小 task 端到端**（ops/run-tasks.sh 跑 fill-compaction-acceptance）：容器连代理+judge 打分；host.docker.internal 不通→MODEL_PROXY_URL 改 Docker bridge gateway（docker network inspect bridge 的 Gateway；代理 bind 0.0.0.0:4000；runner 读 env 覆盖）。

## 阶段 4 密钥（owner 手动落地，agent 只校验）
owner 远程写 ~/ple/local.env（chmod 600）：MODEL_API_KEY / JUDGE_BASE_URL=https://ai-router.anker-in.com/v1 / JUDGE_API_KEY / JUDGE_MODEL=anthropic/v_model/qwen-max / HF_TOKEN（已接受数据集条款账号 read token）。agent 只验存在+600+五键齐全，**绝不 cat/回显**；缺→STOP 报 owner。

## 阶段 5 服务化
cp ops/ple-resume-runner.py ~/ple-resume-runner.py（禁重写；argv1=任务文件 argv2=trials=并行度）。
systemd unit **写真实绝对路径 + Environment=HOME=<真实home>**（systemd 不展开 $HOME）：
- ple-proxy.service：User=<user>，Environment=PROXY_ENV_FILE=<home>/ple/local.env，ExecStart=/usr/bin/python3 <home>/coder176-ple/ops/model_proxy_p1.py，Restart=always。
- ple-eval.service：ExecStart=/usr/bin/python3 <home>/ple-resume-runner.py <home>/ple-tasks.txt 1，Restart=on-failure，WorkingDirectory=<home>/ple，After=docker.service ple-proxy.service。
enable --now；验 is-active + curl 127.0.0.1:4000/v1/models。分批换 ~/ple-tasks.txt 重启服务。

## 阶段 6 任务分批（优先级；1/2 12:00 前推齐 laptop-runs）
- **batch1 必跑14（trials1，小任务可2）**：checks9=wind-diaphragm-shear,seismic-diaphragm-shear,roof-deck-design,data-hall-device-takeoff,division-26-specifications,mv-conveyance-study,heat-rejection-life-cycle-cost,cooling-water-flush-plan,eor-review-corrections；缺失5=engineers-estimate-check,footing-settlement-verification,emergency-spillway-check,data-hall-mep-routing,data-hall-mep-routing-offset。
- **batch2 消融12（Gate C 判据：ON 组不劣于 OFF −0.03）**：OFF6=fill-compaction-acceptance,les-mesh-resolution,fire-solve-convergence,landscape-sheet-revision,fire-test-validation-memo,shoring-design-verification（PLE_DOMAIN_LAYER=off）；ON6 同列表（=on）。两臂各自 run，记录分对照回报。
- **batch3 可选刷新10**：foundation-strategy,landscape-sheet-revision,fire-test-validation-memo,fire-solve-convergence,les-mesh-resolution,fill-compaction-acceptance,shoring-design-verification,lv-cable-sizing,data-center-site-model,frame-extension-method。
- 跑完一批推一批；跑不完标 unmeasured 不硬磕；镜像超 60min 记 unmeasured 继续、最后重试一次；503/429 退避 5/15/30/60s。
- 推送前单文件 <95MiB 自检（超的跳过注明）；切 laptop-runs → add artifacts → commit → push origin laptop-runs。

## 阶段 7 冻结与最终 kit check（本机执行）
- 1/2 12:00 冻结：停止领新任务；用 ops/merge-artifacts.py 把 laptop-runs 与 main 的 artifacts **取高并集合并（绝不删文件夹）**到 ~/coder176-ple 工作树；commit 推 laptop-runs。
- 跑 `uv run python -m kit check ~/coder176-ple --rebuild --cancel-test`（WSL 内）：记录各阶段；artifacts 旧 harness warn 接受披露；mcp 应 PASS；把结果+最终 SHA 回报 owner/桌面。
- 桌面负责：main 合并、Writeup、Kaggle 提交。你提供：合并后 artifacts、kit check 日志、各臂分数表、成本 tokens 统计（results.json）。

## 阶段 8 汇报与红线
每阶段/每批回报（体检表、服务状态、进度表任务/分/耗时、分支 commit、消融对照、kit check 结果）。安装超 6h 不通 STOP。禁止：改 main、删任务文件夹、密钥外泄、抢输入、未经 owner 确认 reboot、rm -rf、自触 UAC。

开始：阶段 0 体检 + owner 手动清单回报。
