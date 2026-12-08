# GitWorld MCP Server

MCP stdio server connecting AI coding agents (Antigravity, Claude Code, etc.) to GitWorld Smart Sessions and inline diff reviews.

## Automatic Discovery
When GitWorld runs, its Spring Boot backend writes `~/.gitworld/instances/<port>.json` with its active `pid`, `port`, and session `token`. `gitworld-mcp` reads this file automatically — no manual port or token setup needed.

## MCP Client Configuration
Add to your MCP config (e.g. `mcp_config.json` / `.mcp.json`):

```json
{
  "mcpServers": {
    "gitworld": {
      "command": "node",
      "args": ["/home/sangtraceur/projects/gitworld/gitworld-mcp/index.mjs"]
    }
  }
}
```

## Available Tools
- `list_sessions(repoPath?)`
- `list_reviews(sessionId?, status?, filePath?)`
- `wait_for_review(sessionId?, after?, timeoutSeconds?)`
- `get_review_thread(reviewId)`
- `reply_to_review(reviewId, message, resolve?)`
- `resolve_review(reviewId)` / `reopen_review(reviewId)`
- `add_review_comment(sessionId?, filePath, line?, side?, text)`
- `get_active_context(sessionId?)`
- `focus_file_in_ui(sessionId?, filePath, line?, side?)`
