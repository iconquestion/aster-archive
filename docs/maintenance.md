# 维护指南

首次配置和启动见 [README](../README.md#本地运行)。关卡要表达的玩法见[产品与关卡意图](./product-game-intent.md)，接口、状态码和会话规则见[系统契约](./system-contract.md)。

## 服务组成

[进程入口](../src/index.js)加载配置、初始化日志、启动 HTTP 和 HTTPS 监听，并处理停机。[Express 应用](../src/app.js)提供 `public/` 下的页面和资源、`src/levels/` 中按关卡划分的 API，以及健康检查 `GET /api/status`。

| 监听服务 | 默认端口               | 用途                                                           |
| -------- | ---------------------- | -------------------------------------------------------------- |
| HTTP     | `8080`（`HTTP_PORT`）  | 共用的 Express 应用与 WebSocket 升级，生产 Nginx 的应用上游    |
| HTTPS    | `8443`（`HTTPS_PORT`） | 共用的 Express 应用与 WebSocket 升级，供第 17、26 关跨端口直连 |

配置按进程环境变量、可选的 `config/.env`、默认值的顺序查找。`APP_ORIGIN` 默认使用本机 HTTPS Origin。在生产配置中填写 `https://www.iconquestion.com`，供第 17 关跨端口请求和第 20 关 Cookie 策略使用。`TLS_KEY_PATH` 和 `TLS_CERT_PATH` 必填，需指向常规文件。相对路径从项目根目录解析，生产部署可使用绝对路径指向共享证书。日志默认写入项目的 `logs/`，可用 `LOGS_DIR` 指定其他目录，按日轮转。 [配置加载](../src/config.js) · [配置示例](../config/.env.example)

两个端口都绑定后才记录启动成功。配置错误或端口占用会导致进程以非零状态退出。收到 `SIGTERM` 或 `SIGINT` 后，停止接入并给现有 HTTP 请求和 WebSocket 连接最多 5 秒收尾。超时后强制关闭剩余连接，并再等最多 1 秒确认清理完成。 [进程入口](../src/index.js) · [监听服务](../src/createServers.js)

第 12 关的会话保存在应用进程内，重启后需重新登录。所有会话在北京时间零点到期。跨过零点后的首个第 12 关请求会替换整张会话表，清理工作不逐条扫描。生产部署时通过玩家使用的 HTTPS 入口验证登录 Cookie 带 `Secure`。 [第 12 关](../src/levels/12.js)

第 20 关使用两把独立密钥签发 JWT 和派生答案。分别运行两次 `openssl rand -hex 32` 生成密钥，放入本地 `config/.env` 或生产环境配置。部署时保持各实例的密钥一致，才能在重启或切换实例后继续处理未过期的游戏令牌。更换密钥前应等现有令牌到期。

| 配置项                     | 用途与默认值                        |
| -------------------------- | ----------------------------------- |
| `WORDLE_JWT_SECRET`        | HS256 签名密钥，64 位十六进制字符串 |
| `WORDLE_ANSWER_SECRET`     | 答案派生密钥，64 位十六进制字符串   |
| `WORDLE_TOKEN_TTL_SECONDS` | 从开局起计算，默认 `900` 秒         |

密钥未配置、格式错误或相同时，第 20 关 API 返回 `503`。

第 25、26 关不使用服务端会话。 [第 25 关](../src/levels/25.js) · [第 26 关](../src/levels/26.js)

## 部署与协议验收

部署变更后，用玩家实际访问的入口复测下表。反向代理需要转发 WebSocket 升级并保留相关响应信息。代理无法转发对应协议时，需要提供可直连的服务入口。

生产 Nginx 的 `www.iconquestion.com` 站点在 `443` 启用 `http2 on`，在 `/api/21` 的精确匹配规则中使用 `early_hints $http2`，通过 HTTP/1.1 将请求转给 `127.0.0.1:8080`。序曲文本沿用主站的默认代理规则。

第 26 关页面从 `443` 请求直接监听的 HTTPS `8443`。如果入口前增加代理，不得为 `/api/26` 补充 `Access-Control-Allow-Headers` 或 `Access-Control-Expose-Headers`，也不得拦截其 `OPTIONS` 或改写响应头；部署后按下表检查实际入口。浏览器使用本地自签名证书时，须先信任该证书，或访问 `https://localhost:8443/` 并在浏览器中允许该证书。

| 关卡                    | 怎么验                                                                                                                                        | 当前实现与覆盖                                                                            |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 15 · WebSocket          | 连接 `/api/15/challenge`，核对三张迷宫的尺寸和移动视野。前两张用各自的 flag 在原连接进入下一张，第三张通关后应显示第 16 关入口。              | 自动化在 `ws:` 和 `wss:` 上验证初始化、局部视野和一步移动。生产发布检查主站 `wss:` 转发。 |
| 17 · HTTPS Trailer      | 用支持 Trailer 的 HTTPS 客户端请求 `8443` 上的 `/api/17`，检查声明和响应末尾的 Trailer。再从生产主站打开页面，确认跨端口请求能显示信件。      | 自动化在本地 HTTPS 端验证 Trailer 和跨源响应头，生产发布检查 `8443` 上的 Trailer。        |
| 21 · HTTP/2 Early Hints | 通过主站 `443` 以 HTTP/2 请求 `/api/21`。确认 `103` 的 `Link` 指向序曲文本，随后收到 `200` 和查询结果。手动访问该文本，确认能读取下一关入口。 | 本地协议测试验证 Express 发出预提示，生产发布检查验证 Nginx 转发。                        |
| 26 · 远程档案移交       | 从主站 `443` 打开页面，确认默认预检失败且未发出 POST；改用表单请求后检查正文、脚本不可读取的回执及原始响应头。                                | 自动化检查 HTTP 契约；浏览器和生产入口按本项验收。                                        |

人工验收时记录日期、执行人、客户端版本、访问入口和结果。异常时保留必要的网络记录或截图。

## 首页与开发记录

在 [data/updates.json](../data/updates.json) 维护开放关卡数、开发状态和按日期倒序排列的公开记录。日期采用北京时间。用 `date` 表示记录日期，跨日条目可用 `from` 指定起始日。同一天的内容合并为一条，可组合多个分类。`milestone` 会在侧栏生成链接。摘要和条目只写玩家可见的变化，避免公布隐藏路径、答案或解题机制。

运行 `npm run build:site`，将数据和生成的[首页](../public/index.html)、[开发记录](../public/updates/index.html) 一并提交。只在生成标记外手改页面。`npm run format:check` 会检查页面是否与数据一致。发布包直接使用已检查的 HTML，无需在服务器上重新生成。

首页 `Last Update` 链接到最新一条记录。生产进程启动时，若部署目录中的 `current` 符号链接指向正在运行的版本，则用该链接的修改时间显示 `Last Build`（UTC+8）。切换或回滚会重建链接，单纯重启服务不改变时间。本地或无法确认部署时间时省略此项。

## 发布产物

每次 `main` 推送通过检查后，工作流将当前提交与上一次成功的 `main` 推送运行比较。比较范围包括打包脚本归档的 `src/`、`public/`、`test/`、`status/`、Jest 配置、包清单、锁文件、许可证，以及影响归档、打包或部署的 `.gitattributes`、CI 工作流、打包脚本和服务器发布脚本。范围内无差异时跳过打包和部署。若此前有尚未发布的改动，或无法取得比较基准，本次仍会发布已经验证的提交。调整归档范围时须同步更新工作流的比较范围。 [CI 工作流](../.github/workflows/ci.yml) · [打包脚本](../scripts/package-release.sh)

打包任务在 Ubuntu 上为本次通过 `ci-gate` 的提交归档应用、静态资源、测试代码和全部依赖（包括 Jest）。下载的产物包含 `aster-archive-<完整 SHA>.tar.gz` 和对应的 `.sha256` 文件。在同一目录运行 `sha256sum -c *.tar.gz.sha256` 可校验压缩包，包内 `REVISION` 记录完整提交 SHA。服务器配置、证书、日志和会话数据由运行环境提供。

同一次运行的 `Deploy production` 任务下载该产物，确认自己的 SHA 仍是 `main` 的分支头，再通过 `production` 环境的专用密钥提交给服务器。服务器用受限 SSH 入口执行管理员安装的发布脚本，将版本保存在 `releases/<SHA>`。脚本把每个版本的 `config/.env` 链接到 `/etc/aster-archive/production.env`，随后切换 `current` 并重启 `aster-archive.service`。健康或协议检查失败时切回上一版本，Actions 记录失败。 [服务器发布脚本](../scripts/deploy-release.sh)

每次上传最多接收 30 秒。服务器每 10 秒报告实际收到的字节数。连续两次按近期速度估算都无法在限时内收完时，可提前停止接收。服务器确认上传在校验及版本切换前终止时，`Retry production deployment` 才会在新 runner 上用同一产物重试一次。两次接收合计最多 60 秒。发布结果以实际切换后的检查及整次工作流结论为准。

启用重试前，先将本版本的 `scripts/deploy-release.sh` 同步到服务器安装的发布入口。新工作流在上传头中声明 30 秒限时，旧发布入口会在接收压缩包前拒绝该请求。新发布入口也能处理原有上传头。 [CI 工作流](../.github/workflows/ci.yml) · [服务器发布脚本](../scripts/deploy-release.sh)

第 21 关改用序曲文本后，合入触发自动部署前也需同步本版本的发布入口；旧入口无法识别新资源，可能误判并回滚。

## 独立 Status 服务

本地在仓库根目录运行 `node status/index.js`，访问 `http://127.0.0.1:3001/`。服务默认检测 `https://www.iconquestion.com/api/status`；本地验证其他入口可设置 `STATUS_PUBLIC_URL`。Status 直接在当前版本目录运行该版本的 Jest 和完整测试，不复制代码、不在探测时安装依赖。测试使用该版本的配置和证书；每轮的临时文件与测试日志放在独立临时目录，测试结束或超时后清理。测试超时为 2 分钟。

部署时先发布包含 `status/`、测试文件和全部依赖的版本，然后安装以下 systemd 服务；路径和 Node.js 位置沿用本机部署配置。服务使用现有 `aster-archive` 用户，以便读取应用配置和证书。`StateDirectory` 保存单个 `data.json`，不随版本切换删除；服务默认只监听本机，通过主站 HTTPS 的 `/status/` 路径反向代理到 `127.0.0.1:3001`。

```ini
[Unit]
Description=Aster Archive Status
After=network-online.target

[Service]
User=aster-archive
StateDirectory=aster-status
RuntimeDirectory=aster-status
Environment=PATH=/usr/local/node/bin:/usr/bin:/bin
Environment=TMPDIR=/run/aster-status
Environment=STATUS_RELEASE_PATH=/var/www/aster-archive/current
Environment=STATUS_DATA_FILE=/var/lib/aster-status/data.json
ExecStart=/usr/local/node/bin/node /var/www/aster-archive/current/status/index.js
Restart=on-failure
Nice=10
IOSchedulingClass=idle
KillMode=control-group

[Install]
WantedBy=multi-user.target
```

例如保存为 `/etc/systemd/system/aster-status.service` 后执行 `systemctl daemon-reload` 和 `systemctl enable --now aster-status`。若主服务通过 systemd 环境变量覆盖 `TLS_KEY_PATH` 或 `TLS_CERT_PATH`，也需在 Status 单元中配置相同的值。只运行一个 Status 实例。

在主站 HTTPS 的 Nginx `server` 中添加以下配置，末尾的 `/` 用于去掉转发前缀：

```nginx
location = /status {
    return 301 /status/;
}

location ^~ /status/ {
    proxy_pass http://127.0.0.1:3001/;
    proxy_set_header Host $host;
}
```

需要更换监听地址或端口时，可设置 `STATUS_HOST` 和 `STATUS_PORT`。Status 自身的代码更新后重启该服务；它每轮从 `current` 解析测试版本，不需要重启即可检测新版 AA。测试期间若版本发生切换，该轮结果不会使用。

启动立即探测，之后每 5 分钟探测一次，不重叠。只有完整 Jest 套件全部通过、没有未验证的跳过项，且公网健康接口返回预期结果时才显示 Operational；断言或公网检查失败显示 Failed，执行异常、超时、未完成和超过 10 分钟的结果显示 Unknown。重启或发布版本变化后，等待该版本的新结果。关卡状态按 `levelNN.test.js` 文件名或测试标题开头的关卡编号识别；没有对应测试的关卡显示 Unknown。新增测试应沿用这些命名方式。

历史按 UTC 日保存最近 30 天的有效成功和失败轮数，Unknown 不计入采样可用率；这一比例不是精确在线时长。状态只代表本地自动化测试和一次公网健康检查，不能替代生产入口的协议或浏览器验收。Status 与主站位于同一台机器时，整机或网络故障也可能使 Status 无法访问。

## 自动化测试

按 README 配好 TLS 文件后，在仓库根目录运行 `npm test`。需要覆盖率报告时运行 `npm run test:coverage`。只验证协议和监听周期时，可以运行 `npm test -- --runTestsByPath test/protocol/protocol.test.js test/protocol/lifecycle.test.js`。

- 面向 `main` 的 PR 更新、`main` 上的推送和手动触发都会运行 `ci-gate`，包括纯文档改动。PR 更新会取消该 PR 的旧运行。
- `ci-gate` 在同一台 Runner 安装一次依赖，依次执行格式检查、ESLint、测试环境初始化和完整测试，任一步失败即停止。变更须通过 PR 合入 `main`，合并前须与最新 `main` 保持同步并通过 `ci-gate`。

| 测试                 | 覆盖                                                                                                                                                                                                            |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 基础运行             | 健康检查、配置校验、日志轮转、全局错误、OPTIONS 和 CORS、端口冲突回滚与有界停机。 [配置](../test/config.test.js) · [HTTP 行为](../test/http/runtime.test.js) · [监听与停机](../test/protocol/lifecycle.test.js) |
| 普通 HTTP 与静态线索 | 第 01–16 关的 HTTP 用例通过正式 Express 应用验证线索载体、目录索引和请求分支。第 18 关起的通用关卡用例使用独立的测试应用。 [关卡测试](../test/http/levels.test.js)                                              |
| 特殊协议             | 第 15 关的 WebSocket 初始化和一次合法移动、第 17 关的 Trailer，以及第 21 关的 Early Hints 和序曲文本。测试在本机随机端口监听。 [协议测试](../test/protocol/protocol.test.js)                                    |
| 脱敏档案             | 第 25 关验证按编号取得密文、Worker 解密与脱敏；浏览器行为和缓存按下节复核。 [接口测试](../test/http/levels.test.js) · [Worker 测试](../test/http/level25.test.js)                                               |
| 远程移交             | 第 26 关通过正式应用检查预检、JSON 与表单提交和回执响应头。真实浏览器行为按下节复核。 [接口测试](../test/http/level26.test.js)                                                                                  |
| 售货机认证           | 第 12 关通过正式 Express 应用验证凭据分离、会话隔离、重新登录和退出、北京时间午夜过期、输入校验及 Cookie 属性。 [售货机认证测试](../test/http/level12.test.js)                                                  |
| Wordle               | 第 20 关通过正式 Express 应用验证签名、逐位反馈、次数边界、并发猜测、重置、令牌到期、跨实例一致性和通关返回值。 [Wordle 测试](../test/http/level20.test.js)                                                     |
| 安保档案             | 第 23 关验证 AES-GCM 响应、WASM 认证解密及脚本 SRI 与实际文件一致。 [档案测试](../test/http/level23.test.js)                                                                                                    |

现有自动化覆盖部分第 01–17 关可单独观察的线索和协议行为；第 10、11 关目前没有对应自动化测试。第 19 关检查字体资源可加载、题面包含反查所需的字母，以及下一关入口可访问。完整解题、题面引导和关卡衔接按下节人工复核。

重建第 19 关字体时，在 Python 3.10 或更新版本的环境中安装 `fonttools[woff]`，再从仓库根目录运行 `python scripts/build-level-19-fonts.py`。脚本从固定的上游版本生成正体、斜体和许可文件，一并纳入发布产物。 [字体构建脚本（含剧透）](../scripts/build-level-19-fonts.py)

重建第 23 关 WASM 时，安装 Rustup 后运行 `bash scripts/build-level-23-wasm.sh`。源码、固定工具链和依赖锁定文件位于 `wasm/level23/`；使用 RustCrypto `aes-gcm`（MIT 或 Apache-2.0）。Release 构建移除调试符号。 [构建说明](../wasm/level23/README.md)

修改 `security.mjs` 后，用以下命令计算 SHA-384，在 HTML 的 `integrity` 中加上 `sha384-` 前缀后更新；全量测试会核对两者。

```sh
openssl dgst -sha384 -binary public/23-f6y5v4v0k0/security.mjs | openssl base64 -A
```

## 浏览器与主线复核

- **第 10、11、19 关**分别手工核对余数校验与照片排序、多步解码和字体与源文本比对。 [关卡题解（含剧透）](./reference/level-solutions.md)
- **第 23 关**在隔离的 Chromium 配置中检查默认拒绝，再用 Local Overrides 修改安保脚本；确认原 SRI 拒绝修改后的脚本，覆盖 HTML 完整性声明后可显示档案。调试检测会清空同源 `localStorage`。
- **第 12 关**解锁隐藏入口并登录，查询 13 号房确认配送线索。登录后刷新页面并重新解锁入口，有效会话应直达管理员面板。退出后再次进入应要求登录。会话失效后查询房间应回到登录页并提示重新登录。
- **第 25 关**确认初次加载分别请求三个档案编号，普通档案开合不触发接口请求；手动重新请求同一编号，比较开合前后的响应，确认绝密档案无法公开、隐藏长度正确，网络响应和缓存不直接显示原文，并通过检查 Worker 还原内容进入第 26 关。开发者工具可能分别显示页面的拦截请求和 Worker 发起的网络请求，需区分实际到达服务端的请求。
- **第 26 关**从主站 `443` 或本地 HTTP `8080` 页面进入，确认目标是 HTTPS `8443`：默认提交只产生失败的 OPTIONS 预检，没有后续 POST；在控制台改用表单请求，确认能读取成功正文但 `response.headers.get('X-Archive-Receipt')` 为 `null`，再从网络面板的原始响应头取得回执。 [关卡题解（含剧透）](./reference/level-solutions.md)
- **改动页面或线索资源时**，从上一关取得入口，验证能打开本关，并按题面推进到下一关。第 13 关的 sitemap 使用正式站点的绝对 URL。本地验收时，将 `<loc>` 中的路径接在本地地址后，确认展品和草稿都能打开。 [站点地图](../public/13-k9c3x6n2tw/sitemap.xml)
- **改动题面或提示时**，确认页面有可识别的关卡标题，提示说清特殊访问前提并引导观察，首页、起始页和关卡页的命名与进度说明一致。
