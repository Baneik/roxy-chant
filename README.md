# NeoFetchSpy

NeoFetchSpy 是一个面向 Chromium / Firefox 的 Manifest V3 浏览器扩展。它在网页的 `fetch`
响应到达业务代码之前，按规则匹配请求并重写 JSON 或文本响应，适合接口联调、前端容错验证、
数据脱敏预览与固定响应模拟。

本目录是一次不兼容旧配置的完整重构。项目使用 WXT、TypeScript、Preact、Zod 与
JSONPath Plus，旧版本配置不会自动迁移。

## 功能

- 按页面域名限制规则生效范围，支持精确域名和 `*.example.com`。
- 按 URL 通配符、HTTP 方法、查询参数、请求头和表单请求体匹配请求。
- 自动识别 JSON / 文本响应，也可在规则中强制指定类型。
- 使用 JSONPath 删除或替换节点，按字段条件过滤数组元素。
- 使用正则表达式替换文本响应。
- 按顺序执行同一规则内的多个操作；多个规则命中时使用列表中第一个启用的规则。
- 支持规则搜索、排序、复制、导入与导出。
- 支持中、英、日三种界面语言。
- 支持 WebDAV 手动上传、拉取和自动双向合并。

## 安装

需要 Node.js 22 或更高版本。

```powershell
npm install
npm run build
```

在 Chromium 浏览器中打开 `chrome://extensions`，启用“开发者模式”，选择“加载已解压的扩展程序”，
然后选择 `.output/chrome-mv3`。

开发模式：

```powershell
npm run dev
```

Firefox 构建：

```powershell
npm run build:firefox
```

## 使用

1. 打开扩展的完整设置页并新建规则。
2. 可选填写“生效页面域名”，用逗号分隔；留空表示所有页面。
3. 填写请求 URL 通配符，例如 `https://api.example.com/v1/*`。
4. 选择请求方法并按需添加查询参数、请求头或表单字段条件。
5. 添加一个或多个响应操作并保存规则。
6. 刷新目标页面。工具栏弹窗可快速停用整个扩展或单条规则。

URL 模式中的 `*` 匹配任意字符，匹配不区分大小写。参数、请求头和表单字段要求配置的键值都存在；
请求头名称不区分大小写。填写表单条件时，扩展只对候选请求读取克隆后的请求体，避免影响原请求。

### 响应操作

| 操作 | 适用类型 | 行为 |
| --- | --- | --- |
| 过滤 | JSON | 定位 JSONPath 指向的数组，删除满足字段条件的元素 |
| 删除 | JSON | 删除 JSONPath 命中的对象属性或数组元素 |
| 替换 | JSON | 使用任意合法 JSON 值替换 JSONPath 命中的节点 |
| 正则替换 | 文本 | 使用 JavaScript 正则表达式替换响应文本 |

操作严格按照编辑器中的顺序执行。JSONPath 可使用 `$.data.items`、`$..secret`、
`$.items[*].name` 等表达式。预设变量在设置页维护，并以 `$name` 的形式用于操作值。

## WebDAV

WebDAV 将完整配置保存为单个版本化 JSON 文档。自动同步会先下载远端文档，再按规则更新时间、
删除墓碑、全局设置更新时间和排序更新时间进行确定性合并，最后使用 ETag 条件写入；并发修改冲突时会
重新下载并重试一次。所有 WebDAV 操作均串行执行，避免自动同步与手动操作同时写入。

- “拉取”会把远端配置与本地配置合并，但不会立刻回写远端。
- “上传”明确以当前本地配置写入远端。
- “自动同步”执行双向合并，并在需要时安全回写远端。
- 快捷配置只是 UTF-8 Base64 编码，不是加密格式。
- WebDAV 凭据只保存在扩展本地存储中，不会发送到页面上下文。

## 安全边界

扩展需要 `<all_urls>` 权限才能在任意页面的 `document_start` 阶段安装拦截器。隔离世界中的桥接脚本
会先按当前页面域名筛选规则，只把经过结构校验的运行时字段发送到页面主世界；规则名称、同步状态和
WebDAV 凭据不会进入页面上下文。没有规则命中或响应内容没有发生变化时，原始 `Response` 会直接返回。

## 开发

```powershell
npm run lint       # Biome 格式与静态检查
npm run typecheck  # WXT 类型生成与 TypeScript 检查
npm test           # Vitest 单元测试
npm run build      # Chromium MV3 生产构建
npm run check      # 类型检查、测试与构建
npm run zip        # 生成可分发压缩包
```

项目结构：

```text
entrypoints/          WXT 后台、页面脚本、弹窗与设置页入口
src/domain/           配置模型、请求匹配、响应变换与同步合并
src/infrastructure/   浏览器存储、消息通道、fetch 拦截与 WebDAV 传输
src/ui/               Preact 组件、页面、样式与本地化
tests/                规则引擎和基础设施行为测试
```

页面主世界只负责 `fetch` 代理和纯规则执行；浏览器 API、存储与凭据均留在隔离世界或后台服务中。
该边界是扩展安全模型的一部分，不应在后续修改中绕过。

## 许可证

[GNU General Public License v3.0](LICENSE)，仅 GPL-3.0。
