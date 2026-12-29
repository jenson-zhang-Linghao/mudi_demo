# CRM 分服务部署

## 构建和更新

在工程根目录使用 Node.js 22.19+ 执行以下命令。构建只使用本工程依赖。当前渲染包来自本地框架构建，随工程放在 vendor 目录，包含模块级 html 和 metrics 支持，无需引用相邻仓库。

```sh
npm ci
npm run package
npm run test:package
```

| 发布包 | 默认端口 | 运行内容 | 安装运行依赖 |
| --- | --- | --- | --- |
| crm-web | 5290 | 静态页面、同源网关 | 无 |
| crm-renderer | 5400 | mdui-server、前端构建的 crm.mjs、渲染依赖 | 需要 |
| crm-backend | 5410 | HTTP JSON API 和 SQLite | 无 |
| crm-agent | 5297 | Agent 服务和 CLI | 需要 |

四包各自有独立的 package.json。后端和网关仅依赖 Node 内置模块。每个部署目录都可以单独复制、启动或重启。以下命令在项目根目录创建演示部署，目录内不放数据库或密钥。

```sh
mkdir -p deploy
for app in backend renderer web agent
do
  file="crm-$app-1.0.0.tar.gz"
  (cd release && shasum -a 256 -c "$file.sha256") || exit 1
  tar -xzf "release/$file" -C deploy
done
(cd deploy/renderer && npm ci --omit=dev)
(cd deploy/agent && npm ci --omit=dev)
```

在四个终端分别从项目根目录执行以下四行。后端指定原数据库的绝对路径。如果已有实例使用这份数据库，请先停止旧实例。试用新库可给 CRM_DB_PATH 改用一个新文件。

```sh
CRM_DB_PATH="$PWD/data/crm.sqlite" npm --prefix deploy/backend start
npm --prefix deploy/renderer start
npm --prefix deploy/web start
npm --prefix deploy/agent start
```

从源码目录运行时也可先执行 `npm run build`，再分别执行 `npm run start:backend`、`npm run start:renderer`、`npm run start:web`、`npm run start:agent`。本地联调可以用 `npm start` 一次拉起四个子进程。统一启动器在任一子进程退出时停止其余子进程，独立部署请分别启动。

仅更新 MDX、渲染模板或页面交互时，执行 `npm run build:module`，把 `dist/renderer/crm.mjs` 复制到渲染目录并重启该服务。页面模块是受信任的可执行代码。状态结构不兼容时同步更新 [module.ts](src/frontend/module.ts) 的版本号。浏览器外壳或 CSS 有变化时还要更新 Web 包。业务后端无需安装 React、MDUI 或 MDX 编译器。

## 地址和配置

| 变量 | 进程 | 默认值或用途 |
| --- | --- | --- |
| CRM_PORT | Web | 5290 |
| CRM_API_PORT、CRM_DB_PATH | 业务 | 5410、相对工作目录的 data/crm.sqlite |
| MDUI_SERVER_PORT | 渲染 | 5400 |
| CRM_API_URL | 网关、渲染 | http://127.0.0.1:5410 |
| MDUI_SERVER_URL | 网关 | http://127.0.0.1:5400 |
| CRM_AGENT_URL | 网关 | http://127.0.0.1:5297 |
| CRM_AGENT_PORT | Agent | 单独启动默认 5297，统一启动默认 CRM_PORT 加 7 |
| CRM_URL | Agent、CLI | 网关地址，默认 http://127.0.0.1:5290 |
| MDUI_BASE_PATH | 网关、渲染、Agent、CLI、MCP | /mdui，必须一致 |
| MDUI_VIEW_KEY | 渲染 | 32 个随机字节的 Base64 编码，建议由密钥管理系统注入 |
| DEEPSEEK_API_KEY | Agent | 只在需要模型对话时配置 |

统一启动器收到 CRM_API_URL、MDUI_SERVER_URL 或 CRM_AGENT_URL 时将复用对应外部服务。独立进程分别配置各自的地址。Web 网关只代理 /auth/*、挂载的 MDUI 路径以及 /agent/status、/agent/task。内部 /api/* 无 Web 代理。保持同源入口，浏览器、Agent 和渲染器均使用 Authorization Bearer，不读取或转发 Cookie。

示例进程只监听本机回环地址。异机部署需要在各机器上用受信任的 HTTPS 反向代理连接服务，配置上游为 HTTPS 根地址，代理按本机端口设置 Host，并在边缘验证来源后移除外部 Origin。不要直接暴露本地测试服务。生产系统另需用户权限、租户隔离和访问控制。此示例只支持本地单管理员。

## 替换为其他语言的业务服务

Java、Python、Go 等业务后端只需实现下列 HTTP JSON 契约。网关和渲染服务的 CRM_API_URL 指向同一业务系统。返回 application/json。详见[数据结构](src/shared/api.ts)、[字段与选项](src/shared/schema.ts)和[接口实现](src/backend/server.ts)。

| 接口 | 约定 |
| --- | --- |
| POST /auth/setup、/auth/login | 接收 username、password、remember，返回 user、token、expires、setup。现有 CRM 客户端校验 43 位无填充 Base64URL 令牌 |
| GET /auth/session | 返回 user、setup、expires。有效 user 为非空字符串，匿名网页检查返回 user 为 null |
| POST /auth/logout | 撤销当前令牌 |
| GET /api/overview | 返回 rev 和 overview，含指标、月趋势、漏斗、商机和待办摘要 |
| GET /api/records/{kind} | query、filter、customer、page 筛选。返回 rev、page、total、rows、可选 company。每页 8 条，export=1 每页 200 条 |
| POST /api/records/{kind} | 接收 operation、rev、id。save 附带 values 和可选 file，新增 id 为 0。另支持 delete、线索 convert 和任务 toggle |
| GET /api/related/{customerId} | 返回 rev、items，含关联记录数量和最近记录名 |
| GET /api/reports | group 为 stage 或 owner，返回 rev、groups、total |
| GET /api/attachments/{contractId} | 返回 rev、name、base64。单份附件最大 2 MiB，渲染器允许 4 MiB JSON 响应 |

业务端对每个 /api 请求校验令牌，在事务中比较 rev。写入成功返回 id 和更新后的 rev，版本冲突返回 HTTP 409。可展示的表单校验失败以 HTTP 200 返回仅含 error 的业务回执，授权失败使用 401 或 403。后端保留所有金额、关联和删除约束。附件只在上传和下载时通过 JSON 传输，不放入页面上下文。CSV 导出按筛选分页读取，超过一万条请缩小范围。当前示例后端在内存中过滤 SQLite 查询结果，大规模数据建议将过滤和聚合下推到数据库。

## 验证和 Agent 接入

- 访问 [Web 工作台](http://127.0.0.1:5290/) 和 [Agent 实验台](http://127.0.0.1:5290/?lab=1)。初次访问新库时创建管理员。
- 分别访问 [渲染健康检查](http://127.0.0.1:5400/healthz) 和 [业务健康检查](http://127.0.0.1:5410/healthz)。健康检查只检查当前进程。未携带令牌访问 /mdui/page 应返回 401。
- 内置 Agent 经 MarkdownBrowser 使用同一页面。独立 CLI 以环境变量 CRM_USERNAME、CRM_PASSWORD 登录，运行 `npm --prefix deploy/agent run agent -- 1` 可测试只读查询。
- 第三方 Agent 使用 [MCP 配置](mcp.example.json)，给子进程注入 MDUI_URL、MDUI_BASE_PATH 和 MDUI_TOKEN 原值。MDUI_URL 可以用 Web 网关根地址或渲染服务根地址。令牌不带 Bearer 前缀，避免写入仓库或日志。
- 默认渲染服务重启会使已打开页面的 view 失效。重新打开页面即可。跨重启或同一部署的多实例需要一致的 MDUI_VIEW_KEY、模块版本、后端地址和挂载路径。首次从旧版迁移请刷新浏览器以加载新 Web 资源。
