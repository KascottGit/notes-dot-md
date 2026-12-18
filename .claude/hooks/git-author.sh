#!/bin/sh
# Commits in this repo are authored by the owner, also when Claude makes them
# (the Co-Authored-By line says Claude helped). Set for this clone only.
cd "$CLAUDE_PROJECT_DIR" || exit 0
git config user.name "Kasper Scott"
git config user.email "41293066+KascottGit@users.noreply.github.com"
