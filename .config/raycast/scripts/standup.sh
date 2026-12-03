#!/bin/bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Standup
# @raycast.mode silent

# Optional parameters:
# @raycast.icon 🤖

# Documentation:
# @raycast.description Prepare a standup in Ghostty and copy the complete Markdown to the clipboard
# @raycast.author quinton
# @raycast.authorURL https://raycast.com/quinton

osascript <<'EOF'
tell application "Ghostty"
    activate
    delay 0.3
    tell application "System Events"
        keystroke "t" using command down
        delay 0.2
        keystroke "cd ~/quintonc/activity && devx claude --dangerously-skip-permissions \"Read $HOME/.agents/skills/standup/SKILL.md and prepare my standup.\""
        delay 0.1
        key code 36
    end tell
end tell
EOF
