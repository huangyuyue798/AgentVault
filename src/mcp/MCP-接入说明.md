# AgentVault MCP Server 接入说明

MCP（Model Context Protocol）让 AI Agent 以「原生工具」的方式调用 AgentVault，而不再依赖注入 skill 文本。

## 快速测试

```bash
node src/mcp/server.js --self-test
```

自检在**临时目录**中运行并自动清理，不会触碰真实资料库，也不会挂起等待 stdin。

## 归档根目录

MCP Server 与软件共用同一个资料库。根目录按以下优先级确定：

1. 启动参数 `--root <路径>`（**最高优先级**）
2. 环境变量 `AGENTVAULT_ROOT`
3. 软件目录下 `agent-vault.config.json` 的 `archiveRoot`
4. 默认：从脚本所在位置自动推算出的软件目录 / `资料库`

> 第 4 条意味着：直接指向包内 `resources/app/src/mcp/server.js` 即可，
> 无需设置 `AGENTVAULT_ROOT`，server 会自动定位到同包的「资料库」。
> 相对路径以软件目录为基准解析（不依赖 MCP 客户端的工作目录）。

## 在各平台配置

将下面 JSON 中的 `C:/path/to/AgentVault` 换成你的实际路径。

### Claude Code / Cline / 通用 MCP 客户端

```json
{
  "mcpServers": {
    "agentvault": {
      "command": "node",
      "args": ["C:/path/to/AgentVault/src/mcp/server.js"],
      "env": {
        "AGENTVAULT_ROOT": "C:/path/to/AgentVault/dist/AgentVault-win32/资料库"
      }
    }
  }
}
```

### Windows 便携包（用系统 Node.js）

把 `REPLACE_WITH_PACKAGE_DIR` 换成包的**绝对路径**（包内也附了 `mcp-config.example.json`）：

```json
{
  "mcpServers": {
    "agentvault": {
      "command": "node",
      "args": ["REPLACE_WITH_PACKAGE_DIR/resources/app/src/mcp/server.js"],
      "env": {}
    }
  }
}
```

注意：`args` 必须是绝对路径——MCP 客户端启动进程时的工作目录不受我们控制，相对路径会找不到脚本。`env` 留空即可，server 会自动推算归档根。

## 可用工具

| 工具 | 作用 |
|---|---|
| `archive_artifact` | 归档产物到「项目文件夹/文件」，同名自动加序号不覆盖 |
| `append_memory` | 追加一条长期记忆到 MEMORY.md，自动去重 |
| `search_library` | 全文搜索所有文档内容（支持正则） |
| `list_books` | 列出资料库根目录的项目与记忆 |
| `read_doc` / `write_doc` | 读取 / 写入指定文档 |
| `summarize_doc` | 生成一句话摘要并提取标签与双链 |
| `import_memories` | 列出可导入的各平台记忆来源 |

## 与 skill 注入的区别

- **skill 注入**：把规则写进 Agent 的指令文件，靠提示词约束行为，可能漏写或格式跑偏。
- **MCP**：Agent 直接调用结构化工具，参数由 schema 校验，可靠且可被 IDE 感知。

两者可并存：skill 负责引导 Agent「记忆要归档」的意识，MCP 提供可靠的执行通道。
