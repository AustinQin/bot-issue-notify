# Agent 指南：bot-issue-notify

本文件为在 `bot-issue-notify` Cloudflare Worker 项目中工作的 AI Agent 和开发人员提供核心指导信息。

## 1. 构建、Lint 和测试命令

### 开发与部署
- **本地开发**：`npm run dev`
  在 `http://localhost:8787` 启动本地服务器。它会在代码更改时自动重载，并从 `.dev.vars` 加载环境变量。
- **部署到生产环境**：`npm run deploy`
  编译并将 Worker 部署到 Cloudflare。注意：`FEISHU_WEBHOOK` 等机密信息必须通过线上 `wrangler secret put` 设置。
- **生成类型**：`npm run cf-typegen`
  根据 `wrangler.jsonc` 中的绑定更新 `worker-configuration.d.ts`。

### 测试与验证
- **运行所有测试**：`npm run test`
  执行 `vitest.config.mts` 中配置的 Vitest 测试套件。
- **运行单个测试文件**：`npx vitest run test/index.spec.ts`
  用于隔离测试特定文件。
- **监听模式运行测试**：`npx vitest`
- **类型检查**：`npx tsc --noEmit`
  在提交代码前务必运行此命令，以确保 TypeScript 类型的健康。

---

## 2. 代码风格与规范

### 格式与结构
- **缩进**：使用 **Tabs**（与项目现有风格保持一致）。
- **文件头**：核心文件应包含简短的 JSDoc 注释，说明该 Worker 的用途。
- **接口定义**：在实现逻辑之前，将接口（Interface）统一定义在文件顶部。

### 命名规范
- **变量与函数**：使用 `camelCase`（例如：`handleWebhook`, `feishuBody`）。
- **接口**：使用 `PascalCase`（例如：`GitCodeWebhookPayload`, `OverdueItem`）。
- **常量**：使用 `UPPER_SNAKE_CASE`（例如：`FEISHU_URL`, `OWNER`, `REPO`）。

### TypeScript 使用
- **严格模式**：在 `tsconfig.json` 中已启用。除非绝对必要（例如：在类型收窄之前的 `catch` 块中），否则避免使用 `any`。
- **显式类型**：务必为函数参数和返回值编写类型（例如：`async function handleWebhook(data: GitCodeWebhookPayload, env: Env): Promise<Response>`）。
- **满意运算符 (Satisfaction Operator)**：默认导出应使用 `satisfies ExportedHandler<Env>`，以确保符合 Worker 处理函数的签名要求。
- **接口优于类型**：定义对象结构时优先使用 `interface`，以获得更好的错误提示和扩展性。

### 错误处理
- **Webhook 逻辑**：将主要逻辑包裹在 `try...catch` 中。将错误记录到 `console.error` 并返回带有适当状态码的 `Response`（例如：内部错误返回 500）。
- **优雅降级**：在异步任务中（如自动回复），使用嵌套的 `try...catch` 确保单个失败（如 GitCode API 故障）不会阻止其他操作（如飞书通知）。
- **API 调用**：调用 `fetch` 后检查 `resp.ok`。如果调用失败，抛出描述性错误，以便在 Cloudflare 日志中调试。

### 日志与调试
- **`console.log`**：用于高级流程跟踪（例如："Received webhook for issue #123"）。
- **`console.error`**：用于所有捕获的异常，包括错误消息和堆栈跟踪（如果可用）。
- **敏感数据**：严禁记录原始 Token、密钥或可能包含敏感个人隐私信息的完整请求载荷。

### Git 与配置
- **配置**：使用 `wrangler.jsonc`。确保其保持有效的 JSON 格式（虽然允许注释）。如果需要严格遵守标准 JSON，请避免在关键部分使用尾随逗号。
- **环境变量**：
  - **本地**：使用 `.dev.vars`（已加入 Git 忽略）。
  - **机密 (Secrets)**：敏感 Token（GitCode/Feishu）**绝不能**提交到代码库。在生产环境中使用 `wrangler secret put`。
- **提交信息**：使用约定式提交（例如：`feat:`, `fix:`, `chore:`, `refactor:`）。

---

## 3. 项目架构

### 核心逻辑 (`src/index.ts`)
- **`fetch`**：处理来自 GitCode 的传入 HTTP Webhook。
- **`scheduled`**：处理由 Cron 触发的任务，用于 Issue 生命周期管理。
- **辅助函数**：将复杂逻辑分解为专门的函数（例如：`sendFeishuNotification`, `replyToGitCodeIssue`）。

### 测试 (`test/`)
- 使用 `vitest` 和 `@cloudflare/vitest-pool-workers` 来模拟 Worker 环境。
- 测试文件应放置在 `test/*.spec.ts`。

---

## 4. 操作守卫
- **严禁**手动修改 `worker-configuration.d.ts`；它由 `cf-typegen` 管理。
- **严禁**提交 `.dev.vars` 文件。
- 在进行重大重构前，运行 `npm run test` 以确保现有的 Webhook 和 Cron 逻辑不受影响。
- 添加新功能（如 KV 或 D1）时，先更新 `wrangler.jsonc`，然后运行 `npm run cf-typegen`。

---

## 5. 工具链细节
- **Wrangler**：首选版本 4.x。
- **运行时**：Cloudflare Workers (Workerd)，目标 ES2024。
- **Linter**：目前未显式配置，但 TypeScript 的严格模式是主要的质量守卫。

---
*为 AI Agent 生成，以确保贡献的一致性和高质量。*
