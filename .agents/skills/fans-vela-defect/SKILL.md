---
name: fans-vela-defect
description: 在 VELA 缺陷列表（vela.up366demo.cn/pmp/defect）查询当前由本人处理的缺陷、查看指定缺陷详情并排查相关项目代码、查询历史、预览并提交转交或状态流转、修改已发布的流转留言。用户发送 VELA 缺陷详情链接（包括只说「看一下」），或明确提到 VELA 缺陷、PMS 缺陷列表、vela defect 时使用。
---

# VELA 缺陷

使用项目提供的 `vela defect` 和当前 CLI 登录会话。调用时加 `--json`，根据 `ok`、`submitted` 和 `error.code` 判断结果。若返回 `LOGIN_REQUIRED` 或 `SESSION_EXPIRED`，请用户在终端运行 `vela login`，在 Chrome 中输入账号密码并按提示完成验证。若当前版本没有 `defect` 子命令，提示更新 VELA CLI。若报「本地会话暂时不可用」，先检查会话锁。确认是沙箱禁止创建临时锁时，按工具审批机制重试原命令。

## 查询

- `vela defect list --json` 查询当前处理人为登录账号的缺陷，默认包含所有状态。用户指定状态时加 `--status <状态名或编号>`。结果包含 `page`、`pageSize` 和 `total`，按需用 `--page` 翻页，每页最多 100 条。只展示部分结果时说明范围。
- `vela defect get <缺陷编号> --json` 读取详情、附件清单和可用动作。用户需要历史或要核对流转时加 `--history`，读取 `transitionHistory` 和 `changeHistory`。
- 用户只给标题时，可以翻页查找本人列表，确认唯一匹配后再选定缺陷。有多个候选时列出编号和标题供选择。范围无法覆盖用户描述的缺陷时，请用户提供编号。

## 单条缺陷排查

- 用户提供详情链接时，从 `/pmp/defect/detail?id=...` 取缺陷编号，直接用 CLI 查询。用户只发链接或说「看一下」「查一下」时，查到详情后在同一轮继续做只读代码排查。用户明确只要详情、历史、列表或流转时，按指定范围处理。
- 优先检查当前工作区，从缺陷里的项目、端、页面、复现条件和界面文案定位入口、组件及相关样式或状态逻辑。当前项目不匹配时，查找可访问的相关仓库；找不到或无法确定仓库时，汇报已知详情和缺口，请用户提供仓库路径。
- 核对代码能否解释缺陷现象。有现成的测试或可用的本地复现入口时，按需验证。汇报缺陷状态、代码结论和关键文件行号，明确区分代码推断、已复现和证据不足。查看请求只做排查，修复或流转按用户的明确要求执行。摘要不要回显缺陷描述中的账号密码或附件签名。

## 流转

1. 先读详情，从 `actions` 确认可用动作、目标状态、候选处理人和必填字段。用户明确指定处理人时用指定的人，否则默认用缺陷创建人，从 `defect.creator` 取 VELA 用户 ID，并用 `creatorNickname` 核对。用 `--to <用户ID>` 指定处理人，即使该动作的处理人为可选项。只转交时省略 `--status`。若 `handlerCandidateUserIds` 非空，目标 ID 必须在其中。目标人无法唯一确定或不在候选中时，请用户指定可用的处理人。同一对话中已确认当前缺陷修复完成，用户接着说「流转下缺陷」时，按「已解决」执行。缺陷或目标动作有实质歧义时再澄清。
2. 流转为「已解决」时，按用户明确提供的值填写，对空缺字段使用以下默认值，保留已有值：
   - 处理办法为「已修复」。
   - 修复人和责任人为当前 VELA 登录用户本人。用户明确指定修复人或责任人时用指定的人。通过 VELA 的登录身份确认本人，处理人或创建人不一定是本人。
   - 处理时间取执行时的当前时间，使用用户时区。字段只支持日期时，填写当天日期。
   - 默认流转备注为 `已修复, 打包 [项目名称] 验证`。确认本次修复后需要打包的项目，读取该项目 `package.json` 的顶层 `name`，用它替换整个 `[项目名称]`（含方括号）。多包仓库以实际打包的软件包对应的 `package.json` 为准。例如 `name` 为 `report6-html` 时，备注为 `已修复, 打包 report6-html 验证`。无法确定打包目标或读不到有效的 `name` 时，请用户指定打包名称。用户提供完整备注时按其内容填写。
3. 发现 `missingRequiredFields` 非空或 CLI 返回 `DEFECT_FIELDS_REQUIRED` 时，已有提交授权就由执行者按上述默认值和用户指定值补齐。先检查 CLI 是否支持编辑这些字段，缺少参数时，复用 CLI 会话按[缺陷字段更新接口](references/defect-fields-api.md)补齐并回查。接口不可用时可通过缺陷详情页填写，失焦会自动保存。用户要求只用 CLI 或 API 时，保留该限制并说明具体阻塞。仅预览时，列出拟填写值，保持只读。
4. 用 `vela defect transition <缺陷编号> [--status <状态>] [--to <用户ID>] [--message <备注>] --json` 生成预览，核对缺陷编号、动作、状态和处理人前后值及备注。备注作为单个参数安全传递。用户要求预览或尚未授权具体操作时，展示预览并等待确认。已有明确授权时，核对预览与授权一致后，用相同参数加 `--apply <previewId>` 提交。
5. `submitted: true` 表示 CLI 已回查确认。根据返回的 `defect` 汇报最终状态和处理人。遇到 `PREVIEW_STALE` 时重新读取并生成预览，若变化超出原授权范围，请用户确认新的预览。遇到 `SUBMIT_UNCERTAIN` 时，先用 `vela defect get <缺陷编号> --history --json` 核对当前状态和最新流转记录，说明能确认的结果，避免自动重发。

## 修改已发布的流转留言

优先用 `vela defect comments <缺陷编号> --json` 查询评论 ID，按原留言、作者和流转上下文定位唯一评论。用 `vela defect update <缺陷编号> --comment <评论ID> --message <新正文> --json` 预览。CLI 只修改当前登录用户发布的评论，新正文按纯文本替换。获得修改授权并核对预览后，用相同参数加 `--apply <previewId>` 提交。`submitted: true` 表示回查确认，遇到 `SUBMIT_UNCERTAIN` 时先用 `comments` 核对后再决定是否重试。此操作修改缺陷详情「评论」中的留言，原始流转历史中的 `remark` 保留。

旧版 CLI 无此命令时，可复用 VELA CLI 登录会话调用如下接口，API 基址为 `https://vela-api.up366demo.cn/admin-api`。

1. 调用 `GET /pmp/comment/list?bizType=pmp_defect&bizId=<缺陷编号>`。按原留言、作者和流转上下文定位唯一评论，确认 `creator` 是当前登录用户，并取评论的 `id`。缺陷编号和流转历史 ID 都不能当作评论 ID。
2. 获得修改授权后，调用 `PUT /pmp/comment/update`，JSON 正文例如 `{"id":123,"content":"<p>已修复, 打包 up366-teacher-html 验证</p>"}`。正文是 HTML，修改纯文本时先做 HTML 转义。保留已有的富文本和 @ 提及时按实际提及用户设置可选字段 `mentionUserIds`，值为逗号分隔的用户 ID 字符串。CLI 源码的 `requestWithSession(session, '/pmp/comment/update', body, 'PUT')` 可复用会话，当前 `vela defect transition --message` 用于提交新流转。
3. 用评论列表接口按同一评论 ID 回查正文。修改接口返回不明确时，先回查再决定是否重试。接口不可用时先说明原因，再使用缺陷详情「评论」区中原留言的「编辑」操作。
