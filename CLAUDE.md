@AGENTS.md

# Code style

- Don't add comments that restate what the code does. Only comment non-obvious *why*
  (a race condition, a workaround, a deliberate trade-off). Default to no comment.
- No JSDoc on internal functions unless asked.
- No section-divider comments (`// ---- foo ----`).
- Don't add comments explaining your changes ("// changed to X", "// now uses Y").
  That belongs in the commit message or chat, not the code.
- Keep existing code style: no semicolons, double quotes, 2-space indent.
