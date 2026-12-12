#!/usr/bin/env bash
# Публикует содержимое web/ в ветку gh-pages и включает GitHub Pages.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Это не git-репозиторий. Сначала: git init -b main && git add -A && git commit -m 'Шишки'" >&2
  exit 1
fi
if ! git remote get-url origin >/dev/null 2>&1; then
  echo "Нет remote origin. Создайте репозиторий и добавьте remote." >&2
  exit 1
fi
if [ -n "$(git status --porcelain -- web)" ]; then
  echo "В web/ есть незакоммиченные изменения — сначала сделайте commit." >&2
  exit 1
fi

branch="pages-build"
git branch -D "$branch" >/dev/null 2>&1 || true
git subtree split --prefix web -b "$branch" >/dev/null
git push --force origin "$branch:gh-pages"
git branch -D "$branch" >/dev/null

if ! command -v gh >/dev/null 2>&1; then
  echo "gh не найден — включите Pages вручную: Settings → Pages → gh-pages / (root)." >&2
  exit 0
fi

repo="$(gh repo view --json nameWithOwner --jq .nameWithOwner 2>/dev/null || true)"
if [ -z "$repo" ]; then
  echo "Не удалось определить репозиторий через gh. Включите Pages вручную: Settings → Pages → gh-pages / (root)." >&2
  exit 0
fi

# Создаём или переключаем источник Pages на ветку gh-pages.
if gh api "repos/$repo/pages" >/dev/null 2>&1; then
  gh api --method PUT "repos/$repo/pages" --input - >/dev/null <<'JSON'
{"source":{"branch":"gh-pages","path":"/"}}
JSON
else
  gh api --method POST "repos/$repo/pages" --input - >/dev/null <<'JSON'
{"source":{"branch":"gh-pages","path":"/"}}
JSON
fi

owner="${repo%%/*}"
name="${repo##*/}"
echo "Pages: https://${owner}.github.io/${name}/"
echo "Первый билд может занять минуту."
