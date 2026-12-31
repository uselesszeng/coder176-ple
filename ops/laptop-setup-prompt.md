# 任务：PLE 评测地理分區执行（v4；笔记本=大陆IP无VPN 只跑大陆可达任务；先体检、防麻瓜、可断点）

你是部署与评测执行智能体。**地理约束（owner 明确）：本机为中国大陆 IP 无 VPN；桌面为新加坡 IP。大陆够不着的依赖一律不做/不装/不跑，交桌面。** 全程后台静默；禁 rm -rf/递归删除（先列清单等确认）；密钥绝不进仓库/日志/回复；UAC/管理员步骤列清单交 owner 手动，不自触 UAC。

## 地理可达性事实（已审计 29 任务 Dockerfile）
- **GitHub clone 依赖（大陆不可达）12 任务 → 桌面跑**：engineers-estimate-check,footing-settlement-verification,solar-supplemental-review,solar-witness-test-package,fire-solve-convergence,les-mesh-resolution,fill-compaction-acceptance,shoring-design-verification,emergency-spillway-check,pre-application-capacity-response,permission-to-operate-memo,backfeed-energization-reply。**本机禁止跑这 12 个**（构建会卡死在 git clone）。
- **无 GitHub 依赖 17 任务 → 本机跑**：data-hall-mep-routing,data-hall-mep-routing-offset,fire-test-validation-memo,eor-review-corrections,foundation-strategy,landscape-sheet-revision,data-center-site-model,frame-extension-method,mv-conveyance-study,data-hall-device-takeoff,division-26-specifications,heat-rejection-life-cycle-cost,cooling-water-flush-plan,wind-diaphragm-shear,seismic-diaphragm-shear,roof-deck-design,lv-cable-sizing。
- 这 17 个的构建依赖=Docker Hub 基础镜像(python:3.x-slim)+apt(debian)+PyPI：**Docker Hub 大陆需镜像源**（阶段3 配 registry-mirrors）；apt/PyPI 大陆直连或镜像均可；**无 GitHub clone** ✅。
- 模型/judge 上游=ai-router.anker-in.com（大陆友好 ✅）；评测容器运行期无外网（仅模型代理）✅ 与地理无关。
- HF 数据集下载：大陆 huggingface.co 通常可达但 CDN 不稳 → 阶段0 探针；不通则 STOP 报 owner，由桌面下载 tasks 包经 relay 传入（见推送/relay 节）。
- GitHub git transport 大陆常被重置；**api.github.com 大陆常可达** → 推送优先走 Git Data API+PAT（阶段0 探针+owner 给 PAT）；不通则 owner 网页手动建 CNB 镜像仓（TJ-coding/coder176-ple-mirror，private）作 relay（cnb 大陆可达 ✅）。
- Kaggle 提交/HF gated 接受条款/Writeup 提交 = 桌面（新加坡），本机不做。

## 背景
- 比赛截止 2027-01-05 23:59 UTC；冻结 1/2 12:00 北京；保险 1/3；最终 1/4 晚。
- 参赛仓库 https://github.com/uselesszeng/coder176-ple （main 含 batch A 19 任务 artifacts + ops/ 工具：model_proxy_p1.py、merge-artifacts.py、run-tasks.sh、ple-resume-runner.py 断点续跑桌面验证版 cp 用禁重写）。clone 若 git 被墙走 `curl -L https://api.github.com/repos/uselesszeng/coder176-ple/tarball/main -o entry.tar.gz` 解压 ~/coder176-ple 后 git init+remote（推送走 API/CNB）。
- 官方 kit https://github.com/google-research/ple 同法 tarball → ~/ple。
- 引擎=pi-opus 基座+守卫（Pi1.1.0 原生 anthropic，声明 google-cloud/claude-opus-5-5）；本地校准代理 google-cloud/*→anthropic/v_model/qwen-max；judge 同网关 qwen-max；Opus 本地不可跑=已知盲提交风险不绕过。

## 阶段 0 体检+地理探针（输出体检表；阻断 STOP 不硬磕）
1. 硬件/系统/虚拟化/WSL 状态/发行版名；各盘剩余。
2. 远程工具服务+自启+无人值守密码+登录界面可连（否→owner 手动清单，确认前禁 reboot）。
3. **地理探针**：api.github.com（GET /user 带 PAT 或匿名 /rate_limit）、github.com git ls-remote、huggingface.co、cdn-lfs.huggingface.co、registry-1.docker.io、pypi.org、deb.debian.org、ai-router.anker-in.com、cnb.cool、kaggle.com。记录可达/被重置/超时。
4. 电源接电+永不睡眠（owner）；数据盘选择。
5. GitHub 凭据：owner 提供 PAT（repo scope）用于 API 推送；或 owner 网页建 CNB 镜像仓+cnb login。无→STOP。
6. 体检表+地理探针表+owner 手动清单回报后再进阶段1。

## 阶段 1 防麻瓜（owner 手动/UAC）
远程工具服务化+自启+无人值守；暂停 Update 7 天；开机任务（远程工具 + `wsl -d <发行版名> -u root -e systemctl start ple-proxy ple-eval`）；接电+永不睡眠。**owner 确认后才允许 reboot**；reboot 后自检远程+自启再继续。

## 阶段 2 WSL2+Ubuntu（owner 提权）
systemd 启用；.wslconfig `[wsl2] memory=20GB processors=8 swap=4GB`（先读再改）；shutdown 生效前确认自启已建。

## 阶段 3 工具链+大陆镜像+端到端验证
- root：docker.io+docker-buildx+docker-compose-v2；**daemon.json 加 registry-mirrors（大陆可用镜像如 https://docker.m.daocloud.io 或 owner 提供的阿里云个人加速器）**；systemctl enable --now docker；用户加 docker 组。
- uv；harbor==0.20.0 --with websockets；软链 PATH。
- git core.autocrlf=input；entry/kit 按背景 tarball 法落地；core.symlinks=true。
- **验证=最小 task 端到端**（ops/run-tasks.sh 跑 wind-diaphragm-shear）：容器连代理+judge 打分；host.docker.internal 不通→MODEL_PROXY_URL 改 Docker bridge gateway（runner 读 env 覆盖）。
- HF tasks 下载探针不通→STOP 报 owner 走 relay 传 tasks 包（--tasks-dir）。

## 阶段 4 密钥（owner 手动落地，agent 只校验）
owner 写 ~/ple/local.env（600）：MODEL_API_KEY/JUDGE_BASE_URL=https://ai-router.anker-in.com/v1/JUDGE_API_KEY/JUDGE_MODEL=anthropic/v_model/qwen-max/HF_TOKEN。agent 只验存在+600+五键齐全，绝不 cat/回显；缺→STOP。

## 阶段 5 服务化
cp ops/ple-resume-runner.py ~/ple-resume-runner.py（禁重写；argv1=任务文件 argv2=trials=并行度）。
systemd unit 写真实绝对路径+Environment=HOME=<真实home>（禁 $HOME）：ple-proxy（ExecStart=python3 <home>/coder176-ple/ops/model_proxy_p1.py，Environment=PROXY_ENV_FILE=<home>/ple/local.env，Restart=always）；ple-eval（ExecStart=python3 <home>/ple-resume-runner.py <home>/ple-tasks.txt 1，Restart=on-failure，WorkingDirectory=<home>/ple，After=docker.service ple-proxy.service）。enable --now；验 is-active+curl 4000/v1/models。分批换 tasks 文件重启服务。

## 阶段 6 本机任务（仅 17 无 GitHub 依赖；分批；1/2 12:00 前推齐）
- batch1（11，trials1 小任务可2）：wind-diaphragm-shear,seismic-diaphragm-shear,roof-deck-design,data-hall-device-takeoff,division-26-specifications,mv-conveyance-study,heat-rejection-life-cycle-cost,cooling-water-flush-plan,eor-review-corrections,data-hall-mep-routing,data-hall-mep-routing-offset。
- batch2（6）：foundation-strategy,landscape-sheet-revision,data-center-site-model,frame-extension-method,fire-test-validation-memo,lv-cable-sizing。
- **消融 OFF/ON 双臂不在本机跑**（含 GitHub 依赖任务，桌面同机跑保 Gate C 干净）；本机只跑上面 17。
- 跑完一批推一批；跑不完标 unmeasured；镜像超 60min 记 unmeasured 继续、最后重试一次；503/429 退避 5/15/30/60s。
- 推送前单文件 <95MiB 自检；**推送路径**：优先 GitHub Git Data API+PAT（创建 blobs/tree/commit/ref 到 laptop-runs 分支，参考桌面 ple-git-push 模式）；不通→CNB 镜像仓 git push laptop-runs。**绝不删任务文件夹、不碰 main**。

## 阶段 7 汇报与红线
每阶段/每批回报（体检+地理探针表、服务状态、进度表任务/分/耗时、分支/relay commit）。安装超 6h 不通 STOP。禁止：跑 12 个 GitHub 依赖任务、改 main、删任务文件夹、密钥外泄、抢输入、未经 owner 确认 reboot、rm -rf、自触 UAC、装/配 VPN 或代理翻墙（owner 未授权）。

开始：阶段 0 体检+地理探针+owner 手动清单回报。
