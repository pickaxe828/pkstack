## pkstack portability override

When running outside Cursor (for example in T3 Code, Claude Code, Codex, or Antigravity) where `/visualize` is not installed:

- **Numeric charts:** Instead of `/visualize`, render charts with the active harness's built-in visual tools (in T3 Code: inline HTML/SVG passed to `html_preview` + `html_render`), or fall back to a Mermaid `xychart-beta` diagram or inline SVG when no HTML preview tool is available.
