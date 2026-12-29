# 云帆 CRM · MDUI 测试工程

前端统一维护 TSX、MDX 和页面交互。Vite 将浏览器应用编译到 `dist/web`，将 MDX、页面逻辑和自定义 TSX 渲染模板编译成 `dist/renderer/crm.mjs`。独立的 `@linghao-ai/mdui-server` 加载这个模块，向浏览器提供 HTML，向 MarkdownBrowser 和 MCP 提供 MDL。业务后端独占数据库，通过 HTTP JSON 提供登录、查询、附件和事务接口。

```text
浏览器、CLI、MCP → Web 网关 5290
                     ├─ /auth/*  → 业务 API 5410 → SQLite
                     ├─ /mdui/*  → mdui-server 5400 → 业务 API 5410
                     └─ /agent/* → 内置 Agent 5297 → 网关的 /auth 与 /mdui
```

## 运行

建议使用 Node.js 22.19+ 或 24+，需要内置的 `node:sqlite`。

```sh
npm ci
npm run dev
```

- [业务工作台](http://127.0.0.1:5290/) 用于手动操作。
- [Agent 实验台](http://127.0.0.1:5290/?lab=1) 显示业务页、可操作的 AI 视图、原始 MDL、任务结果、HTTP 记录和操作日志。鼠标指向页面控件，可看到另一侧对应编号高亮。
- [客户管理实验台](http://127.0.0.1:5290/customers?lab=1) 可直接测试搜索、分页、编辑及关联跳转。

默认仅监听 127.0.0.1。开发命令先构建页面模块，再启动四个进程。Web 外壳使用 Vite 热更新。修改 MDX、服务端 TSX 或后端代码后重启开发命令。使用 `npm run dev -- --port 5300` 可切换网关和 Agent 至 5300 和 5307，业务与渲染端口独立配置。

## 构建与交付

| 命令 | 产物与用途 |
| --- | --- |
| `npm run build:module` | 从前端源码构建单个 `dist/renderer/crm.mjs`，用于更新现有渲染服务 |
| `npm run build:frontend` | 构建 Web、网关、渲染服务及页面模块 |
| `npm run build:renderer` | 只构建渲染服务及页面模块 |
| `npm run build:backend`、`npm run build:agent` | 分别构建业务后端、Agent 与 CLI |
| `npm run build` | 检查类型并完成全部构建 |
| `npm start` | 从根目录启动四个本地进程，沿用开发数据库 |
| `npm run package` | 重新构建，在 release 生成四份独立压缩包和 SHA-256 校验文件 |
| `npm run test:package` | 临时解压四包，安装各自运行依赖，验证登录、业务写入、独立重启和会话撤销 |

独立启动、第三方 MCP、替换业务后端及部署拓扑见[部署说明](DEPLOY.md)。自定义前缀可用 `MDUI_BASE_PATH=/crm/api npm start`，CLI 和 MCP 需要使用相同前缀。

## 账号与登录

首次访问会出现“创建管理员账号”。设置一个 2 至 32 位账号和至少 8 位的密码，提交后会进入原先打开的页面。只允许初始化一次，没有预置密码。账号和带盐的 scrypt 密码校验值保存在本机 SQLite 中。请妥善保管密码，本地演示没有邮件找回功能。

- 默认将令牌存到当前标签页的 sessionStorage，有效期上限为 8 小时。勾选“保持登录 7 天”后改用 localStorage，可跨标签页和浏览器重启保留会话。同源脚本可读取令牌，请仅用可信代码和模拟数据。
- 点击侧栏底部的退出图标可退出登录，清除当前浏览器的对话和页面上下文。其他独立登录会话仍然有效。
- 网页 Agent 使用当前登录会话。命令行 Agent 需在环境变量或本地 `.env.agent` 中设置 `CRM_USERNAME`、`CRM_PASSWORD`，每次执行会独立登录，结束后退出。仅使用网页时无需设置这两个变量。
- `npm run reset` 只重置业务数据，不会清除管理员账号。

### MDUI 升级与页面上下文

默认路径使用 `mdui.view.v1`，自定义路径使用带接口前缀的存储键。切换模块版本后旧页面可能需要重新读取。退出、登录失效或切换会话时，CRM 清除页面上下文和当前标签页的对话。渲染服务按应用、后端、用户和令牌隔离页面上下文。默认重启后旧页面失效，请重新打开页面。跨重启复用页面需给渲染服务配置稳定的 `MDUI_VIEW_KEY`。

### 令牌传递

首次设置或登录成功后，服务端在 JSON 中返回 `token` 和过期时间，数据库只保存令牌摘要。后续的会话检查、业务操作、附件传输、Agent 状态检查、任务请求及退出均使用 `Authorization: Bearer <token>`。应用的 API 请求设置 `credentials: 'omit'`，服务端不签发或接受 Cookie。从旧的 Cookie 登录方式升级时需要重新登录。

[网页请求函数](src/frontend/ui/transport.ts) 传给 `useGuiSession`、`ServerView` 和 `post`。Agent 校验登录状态后，通过[会话配置](src/agent/session.ts) 给每个任务的 MarkdownBrowser 传入独立的 `headers` 和 `fetch`，只允许访问当前网关的 `/mdui/page` 和 `/mdui/action`（默认前缀）。认证头不进入模型消息和操作日志。退出后服务端撤销该令牌。

## 第一次试用

1. 打开实验台，默认进入“自由对话”。输入“帮我查一下客户 #101 的资料”，收到回复后追问“它的商机有哪些？”。Enter 发送，Shift + Enter 换行。点击右上角“新对话”清空聊天记录，业务数据和当前页面保留。
2. 切换到“离线示例”，选择“为华远科技 #101 添加电话跟进，三天后提醒回访”。任务结束后检查待办列表和跟进记录。
3. 在客户管理中输入 `#101` 精确定位，也可以从客户行进入联系人、商机、跟进和任务页。通过关联入口新增时会预填客户编号。
4. 试一次完整销售流程。在销售线索中新增并转为客户，进入该客户的商机，创建商机并把阶段改为“赢单”。点击“签约”，将合同设为“已签署”，保存后登记回款。回款累计不能超过合同金额。合同支持 PDF、TXT、PNG、JPG 附件，单份上限 2 MiB。报表支持按负责人或阶段汇总，列表可导出 CSV。

## 两种 Agent 模式

离线示例不使用模型，按 Markdown 中的行 ID 和标签动态查找当前编号。保持业务服务运行，在另一个终端执行以下命令也能复现。

| 命令 | 任务 | 数据变化 |
| --- | --- | --- |
| `npm run agent -- 1` | 查询上海 A 级客户 | 只读 |
| `npm run agent -- 2` | 查询华远科技 #101 的商机 | 只读 |
| `npm run agent -- 3` | 添加跟进和回访提醒 | 新增跟进及待办 |
| `npm run agent -- 4` | 新建远航科技、主要联系人、50 万元商机 | 新增三条业务记录 |
| `npm run agent -- 5` | 查询各负责人的商机数、在谈金额、赢单金额和赢单率 | 只读 |

重复运行写入任务会再次新增记录。任务不是跨请求事务，停止任务只取消后续步骤，已完成的业务操作会保留。每次命令行执行使用独立页面上下文，其他标签页可点顶部刷新按钮重新载入数据。

### Pi Agent + DeepSeek

[服务端配置](src/agent/config.ts) 与 MDUI 示例共用配置来源。优先使用环境变量或本工程 `.env.agent` 内的 `DEEPSEEK_API_KEY`，否则读取 `~/code/pptgen/config` 中的 `config.toml` 和 `config.local.toml` 的 `[llm]` 段。后者覆盖前者，可用 `PPTGEN_CONFIG_DIR` 指定其他目录。仅当地址为 DeepSeek 官方接口时才使用共享配置里的密钥。密钥不会传给浏览器。变更配置后需重启。

实验台标题显示“Pi Agent · DeepSeek Flash”时即可直接对话。聊天记录保存在当前标签页的 sessionStorage 中，保留最近 60 轮，发送请求时携带最近 10 轮同一模式的成功对话。未配置模型时，输入框退回本地只读查询，支持客户编号、关联商机和待办等常用查询。命令行单次提问可执行以下命令。

```sh
npm run agent -- --pi "查询华远科技 #101 的商机，按阶段汇总金额"
```

Pi 使用 `deepseek-flash` 和 MarkdownBrowser 的操作工具。每轮只允许一次页面动作，最多 20 轮。遇到删除、转化确认页，Agent 停下等待人工处理。模型可以直接写入普通表单。模型模式会把用户指令、页面内容和操作结果发送给 DeepSeek，可能产生费用。仅使用模拟数据。页面中的 HTML 和 MDL token 数是本地估算值，模型调用量由 Pi 单独报告。

## 数据和测试

首次启动自动创建 `data/crm.sqlite`，内含 100 家客户、200 位联系人、80 条商机、300 条跟进和 50 条任务，以及线索、合同和回款。日期以首次初始化或重置日为基准。页面筛选、历史和编辑上下文由 MDUI 管理。SQLite 业务版本发生变化时，旧表单会拒绝覆盖，请取消并重新打开。

| 命令 | 作用 |
| --- | --- |
| `npm test` | 使用隔离的内存数据库和临时 HTTP 服务执行登录和业务回归测试。Pi 模型响应使用本地模拟流，无需密钥 |
| `npm run check:model` | 使用内存模拟数据向真实 DeepSeek 发起两轮对话，验证追问、流式文本和客户查询。该命令单独运行，会产生模型费用 |
| `npm run preview` | 与 `npm start` 一样运行构建后的四个进程，需先构建 |
| `npm run reset` | **清空本工程的本地业务记录和合同附件**，重新生成模拟数据。建议先停止服务，重置后重新打开工作台 |

本工程面向本地单管理员测试，未实现多用户角色授权、租户隔离和公网部署。

## 代码入口

- [前端模块入口](src/frontend/module.ts) 使用 defineRemoteModule，组合 [TSX 模板](src/frontend/pages/html.tsx)、[MDX 模板](src/frontend/pages/records.mdl.mdx) 和[页面交互](src/frontend/pages/app.ts)。
- [远程数据访问](src/frontend/pages/remote.ts) 在动作之间按需加载页面。[数据约定](src/shared/api.ts) 和[字段定义](src/shared/schema.ts) 供前后端共享。
- [Web 网关](src/gateway/server.ts) 只提供页面入口、静态资源和同源代理。[渲染服务](src/renderer/main.ts) 仅加载前端编译好的模块。
- [业务 API](src/backend/server.ts)、[鉴权](src/backend/auth.ts) 和 [SQLite 事务](src/backend/store.ts) 在独立后端运行。
- [实验台](src/frontend/ui/main.tsx) 使用 ServerView 和 AgentView，按回传的 view 更新两个视图。
- [Agent 服务](src/agent/server.ts) 通过 HTTP 流逐步返回页面上下文和回执。[离线脚本](src/agent/offline.ts) 和 [Pi 工具](src/agent/pi.ts) 只经 MarkdownBrowser 操作渲染服务提供的页面。
- [测试](tests/crm.test.ts) 覆盖双视图、草稿、同名客户、版本冲突、业务闭环、附件与模型工具调度。

参考 [MDUI 仓库示例](https://github.com/jenson-zhang-Linghao/mdui/tree/38a065d/examples) 的商城、待办、文件和独立 Agent 设计。
