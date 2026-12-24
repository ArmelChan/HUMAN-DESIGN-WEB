#!/bin/bash
# Claude Code 雲端工作階段啟動時安裝依賴，讓型別檢查、測試與建置可以立即執行。
# 只在雲端環境執行；依賴沒有改變時直接略過。
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "${CLAUDE_PROJECT_DIR:-.}"

# 雜湊檔放在 node_modules 內：套件被刪除時它也一併消失，下次就會重新安裝
hashes=node_modules/.session-start.sha256
if ! sha256sum --check --status "$hashes" 2>/dev/null; then
  # 先刪除舊雜湊，安裝失敗時下次會再試
  rm -f "$hashes"
  npm install --no-audit --no-fund
  sha256sum .claude/hooks/session-start.sh package.json package-lock.json > "$hashes" || rm -f "$hashes"
fi
