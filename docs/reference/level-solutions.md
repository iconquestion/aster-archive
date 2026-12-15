# Solutions

> **Reference / spoilers.** This is an implementation-era solution record, not a current product or system specification.

本文档为关卡题解，说明每一关的当前实现、解法和设计目标。

## 01

### 设计目标

让玩家学习查看页面源代码。

### 文案与知识点的结合

藤蔓遮住了栅栏上的入口。展开「Hint」，可以看到它借拨开藤蔓来提示玩家查看页面表面之下的内容。

### 解题步骤

1. 在 `/01-k3f9x2m7qd/` 查看页面源代码。
2. 在页面主体之后找到这条 HTML 注释。

```html
<!-- 02-v8n2c4z1pa -->
```

### 答案

`02-v8n2c4z1pa`

## 02

### 设计目标

让玩家学习查看引用的资源文件内容。

### 文案与知识点的结合

铁锁打不开，文案让玩家「在周围进行探索」，可以先看页面引用的资源。「审美风格」进一步提示负责外观的 CSS。

### 解题步骤

1. 点击「尝试打开锁」，页面会显示「然而并没有成功打开。」
2. 查看页面源码，找到本关引用的 `/css/02.css`。
3. 打开这个文件，在 `.archive` 的 `font-family` 列表中找到形如关卡入口的字体名。

```css
.archive {
  font-family: 'Courier New', Courier, '03-r5t9m1x8wb', monospace;
}
```

### 答案

`03-r5t9m1x8wb`

## 03

### 设计目标

让玩家学习查看 `<head>` 区域中的元数据。

### 文案与知识点的结合

告示牌提到第四任校长，姓名已经看不清。标题里的 `Headmaster` 既用 `Head` 指向 HTML 的 `<head>`，也给出了要找的元数据名 `headmaster`。「第四任」正好对应下一关的编号。

### 解题步骤

1. 查看页面源码，定位到 `<head>`。
2. 找到名为 `headmaster` 的 `<meta>` 标签，读取其 `content` 值。

```html
<meta name="headmaster" content="04-q7d2s9l4vc" />
```

### 答案

`04-q7d2s9l4vc`

## 04

### 设计目标

让玩家学习观察 HTTP 响应头。

### 文案与知识点的结合

敲钟的「回音」对应点击后收到的 HTTP 响应。敲钟后显示的「看透本质」提示玩家到网络面板查看完整响应，线索在响应头里。

### 实现方式

`src/levels/04.js` 为 `GET /api/04` 设置了自定义响应头 `X-Archive-Next`。

### 解题步骤

1. 打开开发者工具的「网络」面板，点击「敲一下钟」。
2. 找到 `GET /api/04`，在响应头中读取 `X-Archive-Next`。

```http
X-Archive-Next: 05-x1p8z3n6kf
```

### 答案

`05-x1p8z3n6kf`

## 05

### 设计目标

让玩家观察 HTTP 请求方法，并尝试用不同的方法访问同一个接口。

### 文案与知识点的结合

「推一下门」失败后，Hint 问是不是「打开方式」有问题。同一扇门对应同一个 URL，换一种打开方式对应换一个 HTTP 请求方法。

### 实现方式

页面通过 `get_json_response('push', 'responseMsg', '/api/05')` 发起默认的 `GET`。`src/levels/05.js` 分别处理 `GET` 和 `POST`。

### 解题步骤

1. 点击「推一下门」。在网络面板中找到返回 `405` 的 `GET /api/05`，它的 `Allow` 响应头列出了 `POST`。
2. 向同一路径发送 `POST /api/05`，请求体可以留空。也可以在关卡页的控制台运行下面的请求。

   ```js
   await fetch('/api/05', { method: 'POST' }).then((response) =>
     response.json()
   );
   ```

3. 请求返回 `200`。从 `message` 中门背后的字条读出下一关入口。

### 答案

`06-m4v7q2c9ta`

## 06

### 设计目标

让玩家观察查询参数如何决定关卡的身份分支。

### 文案与知识点的结合

给新员工发工卡的机器却把玩家当成访客。标题 `Who Am I` 和这段落差一起提示玩家，去请求里找机器用来判定身份的值。

### 实现方式

前端用 `window.md5(String(Date.now()))` 生成 `fingerprint`，随 `level=visitor` 一起发送。`src/levels/06.js` 仅按 `level` 返回对应文案。

### 解题步骤

1. 点击「按下自己的指纹」，在网络面板中找到 `GET /api/06?level=visitor&fingerprint=…`。
2. 试用 `level=staff`，可以看到普通员工的入职欢迎语。
3. 打开 `/api/06?level=manager`。`fingerprint` 可以省略，响应会确认经理 ID 卡已制作完成，并给出新员工导览的入口。

### 答案

`07-z9k3d6w1rx`

## 07

### 设计目标

让玩家根据页面和响应中的线索，推断地图上未直接列出的位置。

### 文案与知识点的结合

拿到经理 ID 卡后，导览仍只有三个公共地点。Hint「就这些地方了吗?有点无趣呢...」提醒玩家找地图外的地点，刚到手的经理卡让管理办公室成为一个自然的猜测。

### 实现方式

`src/levels/07.js` 通过查询参数 `location` 选择场景。未知的位置会收到推荐列表，其中包含管理办公室。

### 解题步骤

1. 点击地图按钮观察 `GET /api/07`。主览大厅、公共档案区和展示长廊对应的 `location` 值分别是 `grand_reading_hall`、`archive_room` 和 `exhibit_corridor`。页面源码还有「更多区域正在开发中」的注释。
2. 给 `location` 传一个未列出的位置，例如 `/api/07?location=somewhere_else`。响应的推荐区域会提到管理办公室。
3. 沿用已知地点的命名方式，访问 `/api/07?location=manager_office`。办公室最上面那份展出规划夹着一张平面图，上面标了旧书库的入口。

### 答案

`08-c2x8m5q9nv`

## 08

### 设计目标

让玩家结合 `robots.txt` 和目录索引，找到未列在关卡首页的档案。

### 文案与知识点的结合

撕下壁画后，点击「尝试辨认」会读到墙上的旧配置。`Robot Maintenance Room` 提示去找 `robots.txt`，`serveIndex` 提示可以继续浏览目录。Hint 将本关当前位置视作独立站点的根目录，给出了查找起点。

### 实现方式

`src/app.js` 在 `/08-c2x8m5q9nv/` 下提供目录索引。本关使用自己目录下的 `robots.txt`。

### 解题步骤

1. 打开 `/08-c2x8m5q9nv/robots.txt`。把 `Disallow` 列表里的 `/stack` 接在本关路径后。
2. 访问 `/08-c2x8m5q9nv/stack/`，沿目录索引依次进入 `restricted/`、`914/`，打开 `2013-12-31.txt`。
3. 在档案的「七、末尾提醒」中，找出需要报给值班医师的接触编号。下一关从寻找医务室开始。

### 答案

`09-t7p1z4k8ds`

## 09

### 设计目标

让玩家根据静态资源的版本命名，寻找保留在旧版本中的线索。

### 文案与知识点的结合

正文说真正的死亡是「再没有人记得它」，Hint 又说「长江后浪推前浪」。页面加载的 `v2` 是后浪，被替换的 `v1` 是前浪，回头找旧版就能找回线索。

### 实现方式

「点我开始」会把读数设为 30 并开始计时。到时将读数置为 `--`，可以再次开始。旧版本的线索可以直接从静态脚本读取。

### 解题步骤

1. 查看源码，找到页面加载的 `/js/09.countdown.v2.js`。
2. 将路径中的 `v2` 改为 `v1`，打开 `/js/09.countdown.v1.js`。
3. 在旧版文件的许可证注释中找到 `Disclaimer of Warranty` 一节。`provides the Work` 那行把 `Contributions` 换成了下一关入口。

### 答案

`10-w3n9c6v2mq`

## 10

### 设计目标

让玩家阅读 JavaScript 校验函数，为十张照片补全浪漫数字。

### 文案与知识点的结合

「亲手拾起」对应给每张照片补上一个浪漫数字。「拼出那份旧日的浪漫」落实为按这些数字重新排列照片。

### 实现方式

每张照片的初始浪漫值是 DOM ID 的十进制字符编码，旁边标出对应的 ASCII 字符。填写浪漫数字后，页面实时显示合计和合计除以 `11` 的余数。首张照片作为基准，其余照片的余数相同时显示绿色对号，不同时显示红色错号。输入非法或重复的浪漫数字时，涉及的输入框会标红。

三项条件全部勾选后才能点击「浪漫排序」。十张照片都要填入 `0–9` 中的一个数字，每个数字恰好用一次，十个余数还要通过 `IsRomantic` 校验。按钮按浪漫数字从小到大排列照片。

页面底部的「当前计算Flag」按照片的当前顺序拼接初始浪漫值对应的字符。还没有填入有效数字的位置用 `?` 占位。照片已完成排序且三项校验都通过时，flag 旁显示绿色对号，其余状态显示红色错号。

### 解题步骤

1. 查看源码中的 `modulus` 和 `IsRomantic`。每张照片的合计对 `11` 取余，十个结果必须相同。
2. 枚举公共余数 `0–10`。从公共余数中减去照片的初始浪漫值，再按模 `11` 换算成 `0–10`，就得到该照片需要填的数字。排除包含 `10` 或重复数字的方案后，只剩公共余数 `1`。
3. 按页面上的照片顺序填入下表的数字。正确时，每张照片右侧的余数都是 `1`。

   | 照片日期     | 初始浪漫值 | 浪漫数字 | 合计  | Flag 字符 |
   | ------------ | ---------- | -------- | ----- | --------- |
   | `2006/09/14` | `119`      | `3`      | `122` | `w`       |
   | `1998/11/03` | `51`       | `5`      | `56`  | `3`       |
   | `2003/07/12` | `114`      | `8`      | `122` | `r`       |
   | `2010/01/22` | `102`      | `9`      | `111` | `f`       |
   | `2001/04/09` | `99`       | `1`      | `100` | `c`       |
   | `2008/02/21` | `54`       | `2`      | `56`  | `6`       |
   | `1995/06/18` | `118`      | `4`      | `122` | `v`       |
   | `2004/12/02` | `50`       | `6`      | `56`  | `2`       |
   | `2007/05/30` | `115`      | `7`      | `122` | `s`       |
   | `1999/08/27` | `111`      | `0`      | `111` | `o`       |

4. 点击「浪漫排序」。照片按浪漫数字 `0–9` 排列后，底部会把初始浪漫值对应的字符拼成 `11-oc6wv32srf`，并标为正确。用这个 flag 打开下一关。

### PoC

在第 10 关页面的控制台运行。脚本枚举公共余数，并按计算得到的数字排列照片字符。

```js
const photoIds = Array.from(
  document.querySelectorAll('#photos > article'),
  ({ id }) => id
);

for (let remainder = 0; remainder < 11; remainder++) {
  const digits = photoIds.map(
    (id) => (remainder + 11 - (id.charCodeAt(0) % 11)) % 11
  );
  if (digits.includes(10) || new Set(digits).size !== photoIds.length) continue;

  const ordered = [];
  photoIds.forEach((id, index) => {
    ordered[digits[index]] = id;
  });
  console.log('11-' + ordered.join(''));
}
```

### 答案

`11-oc6wv32srf`

## 11

### 设计目标

让玩家学习处理多层编码与文本变换，并借助现成工具按顺序还原原始内容。

### 实现方式

点击「翻开书」后会看到一长串「社会主义核心价值观编码」文本。Hint 给出了 CyberChef 和解码结果的大致格式。

PoC:

https://sym233.github.io/core-values-encoder/

https://cyberchef.org/#recipe=From_Hex('Auto')From_Base64('A-Za-z0-9%2B/%3D',true,false)ROT13(true,true,false,13)Reverse('Character')&input=NjE1NzRkMzQ2MjU0NTIzNjRlMzI1MTc4NjM1MzMwNzk0ZDUzMzE2ZDY0NDczNTM1NjM3NzNkM2Q

### 解题步骤

1. 先把页面展示的"核心价值观编码"还原为一串十六进制文本。

2. 再按上面的 PoC 链路继续处理。

   由于玩家无法拿到 PoC，需要凭借经验进行猜测和尝试，故此关具有一定难度。但本站鼓励玩家使用 LLM 等其他方式进行解谜，而非硬核技术攻关。
   - From Hex
   - From Base64
   - ROT13
   - Reverse

   得到 `flags-12-d1q7m4z8pv`。用 `12-d1q7m4z8pv` 作为路径打开下一关。

### 答案

`12-d1q7m4z8pv`

## 12

### 设计目标

让玩家学习发现隐藏入口、爆破简单口令，并在拿到会话后继续访问受保护接口。

### 实现方式

- 开机后，在欢迎页点击「搭载最新 AI 系统!」五次，再点「开始」。主菜单会显示「管理员入口」。

- 登录成功后下发 `bibilabu` Cookie。Cookie 持有服务端签发的随机 Session ID，作用域为 `/api/12`，会话在下一个北京时间零点到期。

- 管理员面板查询 13 号房间时会显示配送备注，其中有绕过封闭楼梯的路线和下一关旗标。

### 解题步骤

1. 查看页面里的隐藏逻辑。

   点击"搭载最新 AI 系统!" 5 次后，`adminEntryUnlocked = true`，才会显示"管理员入口"。

2. 显示入口后，找到登录接口。

   `POST https://www.iconquestion.com/api/12/login`

   表单参数：

   ```txt
   username=admin
   password={四位数字密码}
   ```

   这一关的关键是不要被"管理员登录"吓住，因为题目真正想让玩家尝试的是四位数爆破。

3. 查看当前实现中的密码生成机制。

   当前实现会在服务端代码中，基于固定 secret 和当天日期生成一个当日有效的四位数字密码。

   这个密码：
   - 在北京时间零点轮换
   - 同一天内保持稳定
   - 保留前导 `0`，因此应视为四位数字字符串而不是普通数字
   - 在服务进程内按天缓存，因此高频爆破时不会为每次请求重复计算哈希

   因此这一关的设计思路就是对管理员密码进行四位数爆破。

4. 观察爆破出正确密码后的返回结果。

   ```json
   { "message": "登录成功" }
   ```

   同时设置 Cookie，例如：

   ```http
   Set-Cookie: bibilabu=<64 位十六进制 Session ID>; Path=/api/12; Expires=...; HttpOnly; Secure; SameSite=Lax
   ```

5. 继续请求受保护接口。

   `GET https://www.iconquestion.com/api/12/get_room_info?room_id=13`

   浏览器会自动携带登录时收到的 Cookie。使用独立的 HTTP 客户端时，保留服务端签发的 Cookie 再查询。若接口返回 `401`，需重新登录。

6. 查看响应的 `message`。配送备注提示走屋外应急楼梯，「联系电话」后是下一关旗标。

   ```json
   {
     "message": "配送备注：请将货品放在门口，不要按门铃。通往三楼的楼梯已封闭，请走屋外应急楼梯。收件人：flag，联系电话：13-k9c3x6n2tw"
   }
   ```

### PoC

在第 12 关页面的控制台运行，输入已知有效的当日口令。浏览器会在登录后自动携带 Cookie 查询房间。

```js
const password = prompt('输入已知有效的当日口令');
if (!/^\d{4}$/.test(password ?? '')) throw new Error('请输入四位数字');

const login = await fetch('/api/12/login', {
  method: 'POST',
  body: new URLSearchParams({ username: 'admin', password }),
});
if (!login.ok) throw new Error(`登录失败：HTTP ${login.status}`);

const room = await fetch('/api/12/get_room_info?room_id=13');
console.log((await room.json()).message);
```

### 答案

`13-k9c3x6n2tw`

## 13

### 设计目标

让玩家学习查看 `sitemap.xml`，并从站点中未直接链接的页面里继续挖掘线索。

### 实现方式

关卡首页直接列出 `01`–`12` 和 `14` 的纪念 CG。「Hint」提到网站地图。`sitemap.xml` 还列出了首页目录里缺少的 13 号展品草稿。

### 解题步骤

1. 访问 `sitemap.xml`。

   在当前站点下打开 `/13-k9c3x6n2tw/sitemap.xml`。

2. 找到未出现在展厅目录里的草稿。站点地图使用正式域名，本地游玩时把下面的路径接在本地地址后。

   `/13-k9c3x6n2tw/gallery/__draft__k9a2.html`

3. 打开草稿页并查看 HTML 注释。留言提到一幅一人高的画，下一关入口也在留言里。

   ```txt
   好像是14-p5v8d1q7mz
   ```

### 答案

`14-p5v8d1q7mz`

## 14

### 设计目标

让玩家从门禁响应头识别 Basic Auth，并理解凭据放在 HTTP 请求的哪个位置。

### 实现方式

进入页面后直接显示门禁。用户名和密码框是禁用的，点击「提交」会向登录接口发送一次空的 POST 请求，并在表单下方显示服务器返回的消息。

### 解题步骤

1. 打开开发者工具的网络面板，点击「提交」，从 `POST /api/14/login` 的 `401` 响应里检查响应头。
2. `VVVVVV-4uth3ntic4t3: 84s1c r34lm="zako zako"` 对应 `WWW-Authenticate: Basic realm="zako zako"`，指向 HTTP Basic 认证。
3. 按关卡规则完成认证，从成功响应的 `message` 中读取第 15 关入口。 [门禁路由](../../src/levels/14.js)

### PoC

对本地服务发出两次 POST。第一条显示门禁提示头，第二条会提示为 `admin` 输入已知有效的密码，并显示认证结果。Windows PowerShell 中可用 `curl.exe`。

```sh
curl -i -X POST http://localhost:8080/api/14/login
curl -i -X POST --user admin http://localhost:8080/api/14/login
```

### 答案

`15-x2m9k4c6ra`

## 15

### 设计目标

让玩家学习 WebSocket 相关知识，并根据服务端的交互反馈一步步推进状态。

### 实现方式

第 15 关在同一页依次挑战 7×7、13×13 和 20×20 三张迷宫，尺寸包含外墙。棋盘在探索时照亮当前位置和周围八格，方向键和页面按钮都可以移动。每找到一个出口，页面会揭开本张地图，并提供继续按钮。

### 解题步骤

在页面里沿视野中的通路移动。展开「WebSocket 记录」可按时间查看收发消息和 JSON，阶段切换凭据以脱敏形式显示。

1. 先查看页面前端写死的地址，并尝试建立 WS 连接。

   ```js
   const url = `${protocol}//${location.host}/api/15/challenge`;
   ```

2. 建立连接后，先观察服务端返回的提示消息。

   ```json
   { "message": "WebSocket connected. Please send { action: 'init' }" }
   ```

3. 按提示先发送初始化消息。

   ```json
   { "action": "init" }
   ```

4. 服务器返回地图尺寸、起点坐标和首屏视野。以下是一种可能的起始地图。

   ```json
   {
     "stage": 1,
     "stage_count": 3,
     "x": 7,
     "y": 7,
     "current_location": { "x": 1, "y": 1 },
     "view": [
       [1, 1, 1],
       [1, "S", 1],
       [1, 0, 1]
     ]
   }
   ```

5. 之后开始发送移动指令。

   ```json
   {"action":"move","direction":"up"}
   {"action":"move","direction":"right"}
   ```

6. 每次移动后，`success` 为 `true` 表示走通，为 `false` 表示撞墙。两种结果都返回服务端保存的 `current_location` 和新一帧 `view`。视野的中心格是当前位置，`0` 表示路，`1` 表示墙，`"S"` 和 `"E"` 分别表示起点和出口。
7. 到达本张迷宫的出口后，响应的 `win` 为 `true`，附带这一张的完整 `maze` 和 `flag`。点击「进入下一张迷宫」后，页面会在同一连接用收到的 flag 发送 `next` 请求。
8. 第三张通关后，响应的 `complete` 为 `true`，页面会给出第 16 关入口。

### PoC

在第 15 关页面的控制台运行，建立独立的连接并打印每条响应。

```js
const endpoint = new URL('/api/15/challenge', location.origin);
endpoint.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
const maze = new WebSocket(endpoint);
const sendMaze = (action, fields = {}) =>
  maze.send(JSON.stringify({ action, ...fields }));

maze.addEventListener('message', ({ data }) => console.log(JSON.parse(data)));
maze.addEventListener('open', () => sendMaze('init'), { once: true });
```

看到 `view` 后，选一个相邻的通路，再运行 `sendMaze('move', { direction: 'down' })`，按实际方向改写 `down`。收到当前阶段的 `flag` 后，在同一连接用 `sendMaze('next', { flag: '收到的 flag' })` 继续。

### 答案

`16-7kq2m9x4bz`

## 16

### 设计目标

让玩家观察 `Referer`，理解请求来源 URL 中的数据如何影响服务器返回的内容。

### 实现方式

输入框的年份进入请求 URL。页面调用 `fetch` 时，另外用 `referrer` 在同源来源 URL 中携带浏览器系统的当前年份。服务端只解析 `Referer` 中的 `timepoint`。

### 解题步骤

1. 在输入框里查询不同年份，对照 Network 中的请求 URL 与 `Referer`。
2. 早于 2077 时，问候会回显来源年份，如「你好，来自2026的原始人...」。对照输入值，再在关卡页面用 `fetch` 的 `referrer` 指定 `?timepoint=2077`。较晚的来源年份会收到「太过超前，无法查看」。
3. 来源年份恰好为 2077 时，响应会显示 `Welcome to 2077 Cyberpunk!` 和下一关旗标。

### PoC

在第 16 关页面的控制台运行。两个年份故意不同，响应由来源 URL 中的 `2077` 决定。

```js
const source = new URL(location.pathname, location.origin);
source.searchParams.set('timepoint', '2077');
const exhibit = await fetch('/api/16?timepoint=2000', {
  referrer: source.href,
  referrerPolicy: 'same-origin',
});
console.log((await exhibit.json()).message);
```

### 答案

`17-c8v1n5r2ya`

## 17

### 设计目标

让玩家学习观察 HTTP Trailer，理解有些信息既不在普通响应头里，也不在响应体里。

### 实现方式

题目真正的线索不在页面正文里，也不在普通响应体里，而是在响应完成时额外追加的 Trailer 中。

### 解题步骤

1. 先确认页面实际请求的地址。

   `https://www.iconquestion.com:8443/api/17`

   线上使用 `8443`。本地使用页面同源地址，例如 `http://localhost:8080/api/17`。

2. 先查看普通响应头。

   ```http
   Trailer: X-Never-Be-Apart
   ```

   这说明真正的重要信息会在响应结束前以 Trailer 的形式追加，而不是放在常规响应头中。

3. 再查看响应体本身。

   ```json
   {
     "message": "在这个世界上，有些东西是无法用言语表达的。就像这封信一样，它承载着无尽的情感和回忆......我只想把永远爱你写进信的结尾......"
   }
   ```

4. 用支持 Trailer 的客户端读取响应。使用 curl 时，可以在 HTTP/1.1 请求中带上 `Connection: TE` 和 `TE: trailers`，并加 `-i --raw` 查看正文之后的 `X-Never-Be-Apart`。中文部分使用 UTF-8 百分号编码，解码后的附言如下。

   ```text
   愿上帝保佑我们渡过这次......我们终会重逢......致我最爱的 18-p3t7w0j6kd
   ```

### PoC

请求本地 HTTP 入口，在正文和结束分块之后查看 `X-Never-Be-Apart`。Windows PowerShell 中可用 `curl.exe`。

```sh
curl --http1.1 -i --raw -H "Connection: TE" -H "TE: trailers" http://localhost:8080/api/17
```

### 答案

`18-p3t7w0j6kd`

## 18

### 设计目标

让玩家学习使用 `Range` 请求，并把多次分片返回的内容重新拼接起来。

### 实现方式

`GET /api/18` 通过 `Accept-Ranges: bytes` 告知玩家可以分段读取。隐藏内容是 Harry Dacre 的《Daisy Bell》副歌。 [早期出版乐谱](<https://en.wikisource.org/wiki/Page:Daisy_Bell_(IA_daisybell00harr).pdf/5>)

### 解题步骤

1. 直接请求下面的接口，查看 `200` 响应的提示和 `Accept-Ranges` 响应头。

   ```http
   GET /api/18 HTTP/1.1
   Host: www.iconquestion.com
   ```

   ```json
   { "message": "One measure at a time." }
   ```

2. 带上 `Range: bytes=0-15`，读取前 16 字节。响应状态为 `206`，正文是纯文本 `Daisy, Daisy, gi`。从 `Content-Range: bytes 0-15/总长度` 读取斜线后的总长度。也可以从 `416` 的 `Content-Range: bytes */总长度` 得到这个值。

3. 依次请求 `bytes=16-31`、`bytes=32-47` 等范围，直到 `Content-Range` 的终点等于总长度减一。起点和终点都计入长度。最后一段可按 16 字节发起请求，服务会把超出的终点截到末尾。本关要求每次写明一个范围的起点和终点，实际长度最多 16 字节。

4. 按字节偏移顺序拼接每段的原始正文，保留空格和换行。副歌中 `give me your answer,` 后的词已替换为下一关 flag。

### PoC

在第 18 关页面的控制台运行。从 `Content-Range` 读取全文长度，先拼接响应字节，再一次性按 UTF-8 解码。

```js
const bytes = [];
let total;
for (let start = 0; total === undefined || start < total; start += 16) {
  const response = await fetch('/api/18', {
    headers: { Range: `bytes=${start}-${start + 15}` },
  });
  const range = /^bytes \d+-\d+\/(\d+)$/.exec(
    response.headers.get('Content-Range')
  );
  if (response.status !== 206 || !range) {
    throw new Error(`分片读取失败：HTTP ${response.status}`);
  }

  total = Number(range[1]);
  bytes.push(...new Uint8Array(await response.arrayBuffer()));
}

console.log(new TextDecoder().decode(Uint8Array.from(bytes)));
```

### 答案

`19-h9m4q2z8xc`

## 19

### 设计目标

让玩家学习观察"页面实际显示效果"和"源码原文"之间的差异，并根据自定义字体的映射关系做逆推。

### 实现方式

诗文、诗末题记和线索串使用基于 IM Fell English Regular 制作的 `/fonts/level-19/roman.woff2`。字体替换小写字母对应的字形。题记与诗文一起提供解题所需的全部字母对照。落款的 `Your dearest` 使用配套斜体。

### 解题步骤

1. 展开诗册，打开页面源码，把诗文和题记与页面上的字形逐字对照。把每组对应关系记成「看到的字母 → 源码里的字母」。
2. 从诗末题记 `A keepsake for a quiet evening.` 补上 `y → q`，所需的其余字母可从诗句中找齐。
3. 从源码读取 `Your dearest` 后的 `zjqo-20-h2w8s5d9yg`，按这张反查表逐字换回。数字和连字符照录。

   ```txt
   flag-20-x2k8t5m9qw
   ```

### PoC

展开诗册后，在页面控制台运行。每段下面会显示一份等宽字体的源码文字，控制台会打印用于反查的落款串。

```js
{
  document
    .querySelectorAll('[data-source-copy]')
    .forEach((copy) => copy.remove());

  for (const printed of document.querySelectorAll('.poem-reference > p')) {
    const source = printed.cloneNode(true);
    source.removeAttribute('class');
    source.dataset.sourceCopy = '';
    source.style.fontFamily = 'monospace';
    printed.after(source);
  }

  console.log(document.querySelector('.poem-clue').textContent);
}
```

### 答案

`20-x2k8t5m9qw`

## 20

### 设计目标

答案由十个可重复的英文字母组成，共有 `26^10` 种可能。页面沿最新令牌推进时只有六次猜测机会，单靠这六次的逐位反馈很难稳定通关。关卡借此引导玩家理解 JWT 的签名校验与请求去重。签名和有效期用于校验令牌，判断某份令牌是否已经被使用过需要额外的消费记录。

### 实现方式

- 从页面点「开始任务」，`POST /api/20/init` 通过 `Set-Cookie` 写入 `wordle_game`，并返回 `remainingAttempts`。Cookie 中的 JWT 记录游戏 ID、已用次数和有效期。
- `POST /api/20/guess` 接收浏览器发送的 Cookie 和由十个英文字母组成的 `guess`，统一按大写计分。服务端从收到的 JWT 读取游戏 ID 和已用次数，用游戏 ID 派生同一局的答案，再返回逐位反馈和剩余次数。响应通过 `Set-Cookie` 签发更新后的令牌，猜测历史由页面保存。

### 解题思路

开始游戏并提交一次猜测后，在网络面板对照 Init 和 Guess 响应头 `Set-Cookie` 中的 JWT。两份令牌的 `game_id` 和 `exp` 相同，Guess 签发的令牌把 `attempts` 加一。

本关服务端按每次请求携带的令牌独立计算。每份 JWT 在有效期内保留签发时的状态，旧令牌仍按原有次数处理。六次上限沿页面当前使用的令牌推进，令牌重放则可为同一局产生额外的逐位反馈，让玩家继续缩小每个位置的候选范围，直到确定答案。

猜中时页面会显示 Flag。响应中的 `status` 为 `won`，`flag` 给出下一关标识，`nextLevel` 给出对应路径。

### 下一关

`21-t8d0v9c2c4`

## 21 · Overture（序曲）

### 设计目标

让玩家学习观察 HTTP/2 中的 `103 Early Hints`，并顺着服务端提前暴露出的资源继续挖掘线索。

### 实现方式

- 接待厅的终端通过当前站点请求 `/api/21`，查询今晚的演出安排。
- 服务端先发送 `103 Early Hints`，提示客户端有一份序曲文本。

  ```http
  Link: </21-t8d0v9c2c4/overture.txt>; rel=preload; as=fetch
  ```

- 短暂等待后，服务端返回 `200`，终端提示未查询到今晚的演出安排。

### 解题步骤

1. 用能显示临时响应的 HTTP/2 客户端请求 `https://www.iconquestion.com/api/21`。
2. 查看 `200` 前的 `103` 和其中的 `Link`，再手动访问同源的序曲文本。
3. 根据文本末尾的「国际宾客厅」入口进入下一关。

### PoC

用支持 HTTP/2 的 curl 请求线上主站，查看 `103` 的 `Link` 和最终状态，再读取序曲文本。

```sh
curl --http2 -i https://www.iconquestion.com/api/21
curl --http2 https://www.iconquestion.com/21-t8d0v9c2c4/overture.txt
```

本地启动后，从 `8080` 的 HTTP 入口验证同样的响应顺序和资源路径。 [本地运行](../../README.md#本地运行)

```sh
curl -i http://localhost:8080/api/21
curl http://localhost:8080/21-t8d0v9c2c4/overture.txt
```

### 答案

`22-j4l4a7u8n2`

## 22

### 设计目标

让玩家学习观察语言协商相关的请求头，并通过修改 `Accept-Language` 触发不同的服务端分支。

### 实现方式

- 页面点击按钮后会调用：

  ```txt
  GET /api/22
  ```

- 页面上的提示"国际人，国际化(话)"，明显在引导玩家从语言环境入手。

### 解题步骤

1. 查看页面交互，确认按钮实际请求的是 `/api/22`，且没有额外参数。

   题面中的"国际化(话)"提示，说明关键在请求头里的语言环境。

2. 把请求头改成英文环境。

   ```http
   Accept-Language: en-US,en;q=0.9
   ```

3. 查看英文分支返回的介绍文本。

   ```txt
   Please quote reception reference 23-f6y5v4v0k0 when collecting your guest pass at the front desk.
   ```

4. 从返回文本中提取下一关路径 `23-f6y5v4v0k0`。

### 答案

`23-f6y5v4v0k0`

## 23 · Security Office

### 设计目标

让玩家观察反调试检查，使用浏览器 Local Overrides 修改安保脚本，并处理 SRI 对脚本内容的校验。

### 实现方式

- 页面自动运行独立的 `security.mjs`，检查环境和访客权限。程序通过单次 `debugger` 停留时间、窗口尺寸和控制台探针检测干预，并拦截常见快捷键和右键。
- 检测到干预时清空同源 `localStorage`；这也会清除其他关卡在该站点保存的本地数据。页面不会持续断点或强制刷新。
- HTML 对安保脚本声明 SRI。脚本改动后，浏览器会拒绝执行与声明不匹配的内容。
- 通过检查后，原程序从 `/api/23` 取得 AES-256-GCM 密文和本次解密材料，调用 WASM 解密并显示档案。WASM 是可复用的工程模块，不需要逆向。

### 解题步骤

1. 页面自动检查环境与访客权限，正常访问会被拒绝。需要保护本站已有离线数据时，先使用隔离的浏览器配置。
2. 从浏览器菜单打开 Chromium 开发者工具，在 Sources 的 Overrides 面板选择一个本地目录并授权。若程序停在 `debugger`，继续执行即可。
3. 在 Network 中为 `security.mjs` 选择 **Override content**，将 `ENVIRONMENT_CHECK_ENABLED` 改为 `false`，将 `VISITOR_CAN_READ_ARCHIVE` 改为 `true`，保存后重新加载。此时原 HTML 中的 SRI 与修改后的脚本不匹配，浏览器会拒绝执行。
4. 同样为 HTML 页面选择 **Override content**，删除安保脚本标签的 `integrity` 属性，或将其替换为修改后脚本的 SHA-384 值。保存并重新加载，原安保程序会获取、解密并显示档案。

也可以复用 WASM 或直接使用响应中的材料自行解密；这些做法不影响本关的教学目标。

### 答案

`24-n2w0c9l1t8`

## 24

### 设计目标

让玩家意识到"订阅内容本身也是线索载体"，并学会从页面提示中联想到 RSS / Feed 这种站外于正文页面、但仍属于网站内容的一部分。

### 实现方式

- 页面 `public/24-n2w0c9l1t8/index.html` 本身没有后端交互，也没有真正的订阅功能。

- 点击"点我订阅"按钮后，只会显示：

  ```txt
  这里早就废弃了，没什么好订阅的了喔！
  ```

- 题面文字和 Hint 都在引导玩家去想"以前的订阅名单"。

- 本关真正的线索放在同目录下的：

  ```txt
  /24-n2w0c9l1t8/feed.xml
  ```

- `feed.xml` 中伪装成了一份旧档案馆内部报刊订阅源。多数条目看起来都是正常的馆内消息，只有其中一条人工投递记录的部门名单里混入了下一关路径。

### 解题步骤

1. 先观察页面上的提示文本。

   页面多次提到"订阅""内部新闻报刊""以前的订阅名单"，而按钮点击后又明确告诉你这里已经废弃，说明关键不在按钮交互本身，而在"订阅内容"相关的旧记录。

2. 尝试查看当前关卡目录下可能存在的订阅文件。

   这一关没有 API，因此更合理的方向是直接查看静态文件，例如：

   ```txt
   https://www.iconquestion.com/24-n2w0c9l1t8/feed.xml
   ```

3. 阅读 `feed.xml`。

   可以看到这是一份 RSS 订阅源，里面有多条馆内报刊记录。大部分条目只是正常的档案馆内部更新，不直接给答案。

4. 找到标题为：

   ```txt
   1798 年度专栏（上半）人工投递记录
   ```

   的那一条。

5. 查看其描述内容。

   这条记录列出了几个投递去向：

   ```txt
   阅览室、编目室、总馆办公室、25-v5f2b5h0e9 与行政办公室
   ```

   其中 `25-v5f2b5h0e9` 明显不是正常部门名称，而是符合全站规则的下一关路径。

### 答案

`25-v5f2b5h0e9`

## 25 · Redacted

### 设计目标

通过普通档案可逆的隐藏状态、绝密档案的拒绝提示和真实字符长度，发现档案在 Service Worker 中被还原和替换。

### 实现方式

- `GET /api/25?id=<档案编号>` 将整份档案用 AES-256-GCM 加密，返回的 JSON 只包含 Base64 编码的 `data`。接口不需要登录，也没有服务端脱敏或会话。
- 本关目录内的 Service Worker 拦截受控页面发出的同源请求，解密档案并根据标签页偏好修改响应；绝密档案正文始终被替换为 `***`。隐藏长度按原文的 Unicode 码点计算。
- 页面首次按编号分别请求三份档案，Worker 缓存密文；切换时页面发送偏好，由 Worker 使用缓存更新对应档案，不发起接口请求。各标签页的偏好由 Worker 存储，刷新和 Worker 重启后恢复；新标签页互不影响。

### 解题步骤

1. 打开本关，观察每份档案默认显示 `***` 和隐藏字符数。在页面控制台运行 `await (await fetch('/api/25?id=AR-018')).json()`；打开普通档案后再次运行，关闭后再运行，比较不同状态下的结果。
2. 尝试打开绝密档案，注意请求被安全策略拒绝，内容仍是 `***`，但隐藏字符数是真实长度。
3. 在浏览器开发者工具的 Application / Service Workers 中检查本关的注册及其脚本。网络响应里的 `data` 经过加密；在 Worker 的 `decryptRecord` 和脱敏逻辑处检查内容，或在 Worker 的控制台使用下方代码还原绝密档案。下一关入口在还原后的文本中。

### PoC

在本关 Service Worker 的控制台执行：

```js
const { data } = await (await fetch('/api/25?id=AR-079')).json();
await decryptRecord(data);
```

这一步在 Worker 中直接请求加密后的档案，再使用 Worker 已有的函数还原内容。

### 答案

`26-h7m2q9x4pl`

## 26 · 远程档案移交

### 设计目标

通过真实的跨源请求观察预检和简单请求的区别，再区分脚本可读取的响应头与原始 HTTP 响应头。

### 解题步骤

1. 从生产主站 `443` 打开本关。页面提交 JSON 到同一主机的 HTTPS `8443`；端口不同，浏览器将它视为跨源请求。本地从 `http://localhost:8080/26-h7m2q9x4pl/` 进入，先确保浏览器信任 `8443` 的证书。
2. 点击提交并检查网络面板。浏览器先发出 OPTIONS 预检；响应允许 POST，却没有允许 `Content-Type` 请求头，因此预检失败，实际 POST 不会发出。
3. 在本关页面的控制台以表单方式重新提交，读取成功的 JSON 正文：

   ```js
   const response = await fetch(transferEndpoint, {
     method: 'POST',
     body: new URLSearchParams({ archiveId: 'AR-026' }),
   });
   console.log(await response.json());
   console.log(response.headers.get('X-Archive-Receipt')); // null
   ```

   这里的表单请求符合简单请求条件；浏览器可读取正文，但服务端没有向脚本暴露自定义回执头。

4. 在网络面板中查看该 POST 的原始响应头，找到 `X-Archive-Receipt`。也可以用非浏览器客户端直接查看：

   ```sh
   curl -i --data-urlencode 'archiveId=AR-026' https://www.iconquestion.com:8443/api/26
   ```

   本地将地址换成 HTTPS `8443` 入口，并使用受信任的证书。

### 答案

`27-q8v6j6d6d4`

## 27 · The Shape of Absence

### 解法

关闭自动重定向，逐组请求 81 个坐标。从每个 `301` 坐标向 `Location` 指定的坐标画直线。只按跳转关系连接节点，忽略线段经过的其他坐标。找到没有入边的起点，沿链走到终点。保留终点是 `200` 的整条链，舍弃终点是 `410` 的整条链。

本地启动应用后，在安装了 Matplotlib 的 Python 环境中运行 `python scripts/debug-level-27.py http://localhost:8080`。在 `coverage/level-27/` 查看每组的全图、保留路径、消失路径和状态码有向图。

### 答案

按矩阵编号依次读出 `028516`，在页面提交后得到 `28-m3v8k2r5wx`（第 28 关页面待补）。
