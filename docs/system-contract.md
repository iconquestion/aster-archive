# 系统契约

本文定义首页、起始页、更新页和第 01–26 关的接口、协议、会话与运行要求。新增关卡或运行能力前，应补齐相应契约。契约变更由维护者确认，当前实现与目标的差异记录在文末。 [产品与关卡意图](./product-game-intent.md) · [维护指南](./maintenance.md)

## 站点与通用规则

- `/` 展示项目定位、开放进度和游戏入口，`/00-letsstart` 说明玩法、flag 和必要约定，`/updates` 记录公开进度。
- 第 01–26 关构成连续主线，每关都须提供通往下一关的线索。flag 使用两位关卡编号和十位路径标识，当前的标识由小写字母和数字构成。服务应统一提供页面和静态资源，玩家能在页面、资源或协议行为中观察到实际线索。
- 关卡页面应提供标题、题面和提示入口。例外规则、额外操作前提或特殊访问方式须在题面或公开说明中交代，缺少独立提示时应说明替代方式。首页、起始页、关卡页和限制访问材料的命名、叙事与开放进度应一致。首页、起始页和低风险页面应具备基础响应式布局，结果区应避免明显布局跳动。
- 后端关卡优先使用 `/api/{关卡编号}/…`。默认允许游客通过 HTTP/1.1 访问，另有协议或会话要求时以具体接口为准。JSON 写接口默认接收 `application/json`，表单登录也可接收 `application/x-www-form-urlencoded`。
- 服务须校验路径参数、查询参数、请求体和 Cookie 等客户端输入。关卡依赖时间、语言或请求头时，判定条件和可见反馈应一致。对相同条件，线索依赖的响应头、响应体、Cookie 和状态码应能稳定复现。
- JSON 响应默认用 `application/json; charset=utf-8`。缺参、类型错误或坐标无效通常返回 `400`，认证或授权失败返回 `401` 或 `403`，路径不存在返回 `404`，方法不允许返回 `405`。合法请求未满足谜题规则时可返回 `200` 和可理解的业务失败信息。未捕获的客户端异常保留有效的 `4xx` 状态，未知服务端异常记入日志并返回通用 `500`。响应头已发送时由 Express 完成错误处理。
- 普通 `OPTIONS` 由目标路由处理。目标资源用 `Allow` 表明支持的 HTTP 方法，第 05 关的 `OPTIONS /api/05` 返回 `204` 和 `Allow: POST, OPTIONS`。带 `Origin` 与 `Access-Control-Request-Method` 的 `OPTIONS` 是 CORS 预检。`Access-Control-Allow-Methods` 用于授予预检所请求的跨源方法。应用的跨源许可仅用于第 17 关。

## 常规 HTTP 接口

这些接口不写入状态文件。第 05 关对 `POST` 和 `OPTIONS` 之外的方法返回 `405` 和 `Allow: POST, OPTIONS`。第 14 关的 Basic 认证方案名不区分大小写，首个冒号之后的内容全部属于密码。

| 接口                 | 输入                                             | 响应与规则                                                                                                                                                      |
| -------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/status`    | 无                                               | `200` 和 `{"message":"ok"}`，服务异常返回 `500`。                                                                                                               |
| `GET /api/04`        | 无                                               | `200`，JSON 至少含 `message`，响应头 `X-Archive-Next` 包含下一关线索。                                                                                          |
| `GET /api/05`        | 无                                               | `405`，JSON 给出拒绝提示，`Allow` 列出 `POST` 和 `OPTIONS`。                                                                                                    |
| `POST /api/05`       | 无必填字段                                       | `200`，`message` 给出第 06 关线索。                                                                                                                             |
| `GET /api/06`        | 查询参数 `level`，可附带 `fingerprint`           | `200`，根据 `level` 返回身份反馈，`level=manager` 时 `message` 含新员工导览入口。                                                                               |
| `GET /api/07`        | 可选查询参数 `location`                          | 均返回 `200` 和 `message`。缺少位置时提示指定位置，未知位置时给出推荐地点，`location=manager_office` 时提供旧书库入口。                                         |
| `POST /api/14/login` | `Authorization` 中按本关规则提供 Basic Auth 凭据 | `200`，`message` 含第 15 关线索。页面的门禁测试请求及其他认证失败请求返回 `401`，并带混淆的认证提示头。                                                         |
| `GET /api/16`        | `Referer` URL 中单个四位 `timepoint`             | 来源缺失或格式无效返回 `400`。早于 2077 时在问候里回显来源年份，晚于 2077 返回「太过超前，无法查看」，等于 2077 时给出第 17 关线索。请求 URL 的年份不参与判定。 |
| `GET /api/18`        | 可选请求头 `Range: bytes=start-end`              | `200` 返回提示，`206` 返回歌词的原始字节，`416` 返回范围错误。详见下文。                                                                                        |
| `GET /api/22`        | 请求头 `Accept-Language`                         | `200` 和 `message`。首选语言标签包含 `en` 时返回带第 23 关线索的英文文案，其余返回中文文案。                                                                    |

### 第 18 关 · 字节范围

- 按 HTTP 规则，`bytes` 不区分大小写，偏移量从零开始、两端均包含。起点在文本内且终点达到或超过总长度时，把终点截到最后一个字节。`206` 响应用 `Content-Range: bytes start-end/total` 标明实际区间和全文的 UTF-8 字节数，`Content-Length` 为实际返回的字节数。 [RFC 9110 §14](https://www.rfc-editor.org/rfc/rfc9110.html#section-14) · [§15.3.7](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.7)
- 第 18 关只接受一个起点和终点都明确的范围，两者均为十进制非负整数。截断后的长度最多 16 字节。`206` 的正文为 `text/plain; charset=utf-8` 原始字节。格式错误、终点早于起点、起点达到或超过总长度、suffix、open-ended、多段范围或实际长度超过上限时，返回 `416`、JSON `message` 和 `Content-Range: bytes */total`。
- 省略或忽略 `Range` 时，`GET` 返回 `200` 和 `{"message":"One measure at a time."}`。按 HTTP 规则，遇到未知范围单位、`HEAD` 请求或无法匹配的 `If-Range`，服务会忽略 `Range`。`HEAD` 仅返回响应头。
- 响应带 `Accept-Ranges: bytes` 和 `Cache-Control: no-store`。接口省略 `ETag` 和 `Last-Modified`。
- 服务先判断请求前置条件。`If-Match` 指定具体实体标签时返回 `412`，使用 `*` 时继续处理。`If-None-Match: *` 返回 `304`。 [RFC 9110 §13.2](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.2)

## 特殊协议接口

玩家必须能通过实际协议观察线索。反向代理无法稳定转发所需行为时，部署须提供对应的直连入口。

### `WS /api/15/challenge`

- WebSocket 升级成功后发送欢迎消息。首次发送 `{"action":"init"}` 会开始第 1 张迷宫，随后重复发送仅返回当前状态。初始化和进入下一张迷宫时返回编号 `stage`、总数 `stage_count`、宽高 `x` 和 `y`、`current_location` 以及 `view`。
- 三张迷宫按 7×7、13×13、20×20 推进。尺寸均包含固定的一圈外墙，起点和出口都在墙圈内。
- `move` 接受 `direction` 为 `up`、`down`、`left`、`right`。每次返回 `success`、`wall`（`1` 为撞墙，`0` 为走通）、`win`、`current_location` 和 `view`。撞墙时坐标与视野保持原值。
- `current_location` 是服务端保存的零基 `{x, y}` 坐标。`view` 是以当前位置为中心的 3×3 数组，按从上到下、从左到右排列。格子值 `0` 表示路，`1` 表示墙，`"S"` 表示起点，`"E"` 表示出口。
- 到达本张出口后，响应附带本张完整 `maze` 和 `flag`。前两张的 `complete` 为 `false`，须在同一连接发送 `{"action":"next","flag":"<当前 flag>"}` 才能进入下一张。完成第三张时 `complete` 为 `true`，返回第 16 关的 `flag` 后关闭连接。
- 非法 JSON、非法动作、未初始化时移动、非法方向和无效的阶段切换都返回结构化错误。服务端用 WebSocket 心跳维持连接，请求最多 4 KiB。进度按连接隔离，重新连接从第一张开始。

### `GET /api/17`

线上页面从主站跨端口请求 HTTPS `8443`，本地页面请求同源地址。返回 `200` 和 JSON 正文，响应头声明 `Trailer`，响应结束时附加包含第 18 关线索的 Trailer。Trailer 中的中文使用 UTF-8 百分号编码。

`GET` 和 `HEAD` 响应带 `Vary: Origin`，仅在请求来源匹配 `APP_ORIGIN` 时附加 `Access-Control-Allow-Origin`。普通 `OPTIONS` 返回 `204` 和 `Allow: GET, HEAD, OPTIONS`。来自 `APP_ORIGIN`、请求 `GET` 或 `HEAD` 且无需额外请求头许可的预检返回 `204` 和跨源许可。其余预检返回 `403`。

### `GET /api/21` 与 `GET /api/guest-guide.md`

- `GET /api/21` 由共用的 Express 应用处理。先发送 `103 Early Hints`，其中的 `Link` 为 `<guest-guide.md>; rel=preload; as=fetch`。短暂等待后返回 `200` 和 JSON，`message` 为「未查询到今晚的演出安排。」。生产 Nginx 通过 HTTP/1.1 请求 Node 的 `8080` 监听器，在主站 `443` 上向 HTTP/2 客户端转发临时响应。
- `GET /api/guest-guide.md` 返回 `200` 和 UTF-8 Markdown，包含国际宾客厅的入口。客户端可以手动请求 `Link` 指向的资源。

## 会话与存档

### 第 12 关 · 售货机认证

每日四位数字口令在北京时间零点（UTC+08:00）轮换，可在进程内按天缓存。口令用于登录。登录成功时生成独立的 32 字节随机 Session ID，以 64 位十六进制字符串写入 `bibilabu` Cookie。服务端在进程内保存用户名、创建时间和过期时间。Session 与 Cookie 同于下一个北京时间零点到期，进程重启也会使会话失效。

Cookie 的作用域为 `/api/12`，使用 `HttpOnly` 和 `SameSite=Lax`。配置的 `APP_ORIGIN` 为公网 HTTPS 地址、请求直连 HTTPS 或代理标明 HTTPS 时，Cookie 带 `Secure`。以下接口响应使用 `Cache-Control: no-store`。

| 接口                        | 输入与响应                                                                                                                                                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/12/login`        | 接受 JSON 或表单。要求非空字符串 `username` 和四位 ASCII 数字字符串 `password`，保留密码前导零。参数不合格返回 `400`，用户名或口令错误返回 `401`。成功返回 `200` 和 `{"message":"登录成功"}`，废弃请求携带的旧会话并签发新会话。    |
| `POST /api/12/logout`       | 销毁当前会话并清除 Cookie。缺失或过期会话也返回 `200` 和 `{"message":"已退出登录"}`。                                                                                                                                               |
| `GET /api/12/session`       | 返回 `200`。有效会话返回 `{"authenticated":true,"username":"admin"}`，其他情况返回 `{"authenticated":false}`。                                                                                                                      |
| `GET /api/12/get_room_info` | 先校验会话，无有效会话返回 `401`。授权后要求 `room_id` 是单个 1–99 的十进制整数字符串，拒绝前导零和其他写法，格式不合格返回 `400`。合法房间号返回 `200`，13 号房的 `message` 含配送备注和下一关旗标，其余房间返回无对应信息的提示。 |

### 第 20 关 · Wordle

浏览器通过 `wordle_game` Cookie 持有游戏状态。Cookie 使用 `Path=/api/20`、`HttpOnly` 和 `SameSite=Lax`，到期时间与 JWT 的 `exp` 一致。`APP_ORIGIN` 为公网 HTTPS 地址时，即使反向代理未提供 `X-Forwarded-Proto`，Cookie 也会带 `Secure`。直连 HTTPS 或代理标明 HTTPS 时也会带 `Secure`。HS256 JWT 包含 128 位随机 `game_id`（32 位十六进制字符串）、已用次数 `attempts` 和到期时间 `exp`（Unix 秒）。服务端使用独立密钥计算 `HMAC-SHA256(game_id)`，确定性派生由十个大写英文字母组成的答案，允许字母重复。

| 接口                 | JSON 输入       | `200` 响应与状态变化                                                                                                                                                                              |
| -------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/20/init`  | 无              | 生成新 `game_id`，通过 `Set-Cookie` 写入 `attempts=0` 的 JWT，返回 `status: "active"` 和 `remainingAttempts: 6`。                                                                                 |
| `POST /api/20/reset` | 无              | 与 Init 相同，签发独立的新游戏令牌。                                                                                                                                                              |
| `POST /api/20/guess` | `guess: string` | 校验 Cookie 中的 JWT，返回 `feedback`、`exact`、`partial`、`remainingAttempts` 和 `status`。通过 `Set-Cookie` 更新 JWT，`attempts` 加一，`exp` 保持开局时的值。猜中时附带 `flag` 和 `nextLevel`。 |

- `guess` 必须为十个 ASCII 英文字母，计分时统一转为大写。`feedback` 按位置返回 `exact`、`partial` 或 `absent`。优先计算位置命中，再按剩余频次分配错位命中。浏览器随 Guess 自动发送 Cookie，页面用 `remainingAttempts` 和 `status` 显示剩余机会和解密状态。猜中或用完六次后，页面结束当前局。
- 每份有效令牌在到期前按其中的次数独立处理。并发请求、之后签发的令牌、猜中和 Reset 都不会改变已签发令牌的含义。六次上限沿令牌推进，服务端无每局消费记录。
- 缺失、无效或过期的令牌返回 `401 invalid_game_token`，用完次数的令牌返回 `409 round_finished`，猜测格式错误返回 `400 invalid_guess`，密钥配置不可用时返回 `503 game_unavailable`。错误响应通过 `code` 表示原因，页面负责显示文字。游戏 API 使用 `Cache-Control: no-store`。

### 第 25、26 关 · 文件会话

第 25、26 关的系统签发会话标识是 32 位十六进制字符串，Cookie 为 `HttpOnly`、`SameSite=Lax`。服务端校验标识后，将每个会话映射到服务端受控目录内独立、可读的 JSON 文件。有效会话重复访问时复用原状态。文件缺失、损坏或过期时，按关卡规则返回错误或建立新会话，各玩家状态必须隔离。

### 第 25 关 · 运维终端

状态至少包含字符串 `field`、`current_value`、`updated_at`，以及可选对象 `last_recovery`。`updated_at` 使用可序列化的时间格式。服务应在处理请求时顺带清理过期文件，单个文件清理失败时继续处理当前请求。除登录外，以下接口都要求有效 Cookie，缺失、格式错误或对应文件不可用时返回 `401`。

| 接口                            | 输入                                                                                                                               | `200` 响应与副作用                                                                                          |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `POST /api/25/login`            | `username: string`、`password: string`。凭据不符合本关规则时返回 `401`。                                                           | 至少返回 `message`、`field`、`current_value`、`updated_at`，签发新 Cookie 并创建状态文件。                  |
| `GET /api/25/state`             | 有效会话 Cookie                                                                                                                    | 返回当前状态对象。                                                                                          |
| `GET /api/25/snapshot-template` | 有效会话 Cookie                                                                                                                    | 至少返回 `field`、`snapshot_id`。                                                                           |
| `POST /api/25/commit`           | `new_value` 为非空字符串，缺失时返回 `400`。                                                                                       | 至少返回 `message`、`field`、`current_value`、`updated_at`，并更新当前会话文件。                            |
| `POST /api/25/recover`          | 必填字符串 `old_value`、`new_value`、`modified_at`、`snapshot_id`，缺字段时返回 `400`。可选 `field: string` 缺失时可使用默认字段。 | 至少返回 `message`、`field`、`current_value`、`updated_at`、`snapshot_id`，并写回恢复后的值和最近恢复记录。 |

### 第 26 关 · 水管棋盘

每个会话保存 `width`、`height`、`source`、`targets`、`cells`、`inventory` 和 `solved`。棋盘固定为 10 × 10，起点和各终点用 `{x,y}` 表示，`cells` 为二维格子数组。库存 `inventory` 记录每种水管的数量。

- `tileType` 支持 `empty`、`source`、`target`、`blocker` 和 `pipe`。水管格包含 `pipeType` 与 `rotation`，可带 `locked`。型号为 `straight`、`elbow` 或 `tee`，方向为 `0`、`90`、`180` 或 `270`。锁定水管和障碍格不可修改。
- 棋盘写操作须重新计算并保存 `solved`。仅当所有终点都与起点连通时，`solved` 才为 `true`。
- 除取旗外，响应优先返回布尔值 `success`、可读字符串 `message` 和布尔值 `solved`。格子操作的 `x`、`y` 均为从 `0` 到 `9` 的整数。坐标、型号或方向非法时返回 `400`。库存不足、格子状态不符或格子只读时，返回 `200`、`success: false` 和能区分原因的消息。
- 首次读取棋盘或旧会话失效时建立新会话。除取旗外，其他接口在缺少有效会话时也可自动建立会话。

| 接口                         | 成功响应与状态变化                                                                                                                                          |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/26/board`          | `200`。在通用响应字段之外返回序列化 `board` 和 `inventory`，写入或续写 Cookie。无有效会话时创建状态文件。                                                   |
| `GET /api/26/flag`           | 有效且已通关的会话返回 `200` 和 `{"success":true,"message":"<next-flag>"}`，可续写 Cookie，谜题状态保持原值。会话无效、状态文件缺失或尚未通关时返回 `403`。 |
| `POST /api/26/reset`         | `200`，返回通用响应字段，用新棋盘覆盖当前会话文件。                                                                                                         |
| `PUT /api/26/tiles/:x/:y`    | 请求体含 `pipeType` 和 `rotation`。空格和库存都满足条件时放置水管，扣减库存并落盘。成功返回 `200`、`success: true` 和最新 `solved`。                        |
| `PATCH /api/26/tiles/:x/:y`  | 请求体使用 `rotation`，忽略额外字段。仅更新已有玩家水管的方向并落盘，库存保持原值。成功返回 `200`、`success: true` 和最新 `solved`。                        |
| `DELETE /api/26/tiles/:x/:y` | 删除已有玩家水管、返还库存并落盘。成功返回 `200`、`success: true` 和最新 `solved`。                                                                         |

## 运行与验收

- 部署以单机运行为前提。代码、静态资源、测试和文档分开放置，后端按关卡划分，存档业务规则应便于追踪。站点应让玩家通过现代浏览器和必要的协议工具完成主线。
- Node 的 HTTP 和 HTTPS 监听器共用一个 Express 应用，均支持第 15 关的 WebSocket 升级。端口必须在 `1–65535` 内且互不相同。进程环境变量优先于可选的 `config/.env` 和默认值。`APP_ORIGIN` 使用 HTTP(S) 的序列化 Origin。TLS 私钥和证书必须是常规文件，相对路径以项目根目录为基准。必需配置无效时在绑定前失败。
- 两个监听器均绑定后启动才成功。任一绑定失败时关闭已绑定的监听器并以非零状态退出。停机先停止接入，给 HTTP 请求和 WebSocket 关闭握手最多 5 秒收尾。超时后销毁剩余连接，再给关闭回调和 `close` 事件最多 1 秒完成清理，仍未完成时以非零状态退出。多次停机请求共用同一次关闭过程。应用支持可配置的日志和按日轮转。
- `npm test` 是统一自动化入口。覆盖健康检查、配置、日志、监听与停机、关键 HTTP 行为，以及第 15、17、21 关的协议行为。第 01–17 关的自动化测试检查可独立验证的线索载体、接口分支和协议行为。第 25、26 关覆盖会话、持久化和主要失败分支。
- 验收还须确认主线可连续推进，部署入口能访问第 15、17、21 关所需的协议，浏览器相关玩法和题面提示可用。维护者或指定验收人员记录日期、环境、入口、步骤及结果，并跟进失败项。 [验证步骤](./maintenance.md)

## 待修的实现差异

- **请求方法。** 普通关卡缺少统一的 `405` 处理，部分不受支持的方法会落到默认的 `404`。 [应用装配](../src/app.js)
- **第 25 关字段类型。** 部分契约规定的字符串字段在实现中先转成字符串，再检查是否为空。 [终端接口](../src/levels/25.js)
