#!/bin/bash

# auto-install oh-my-zsh
if [ ! -f "${HOME}/.oh-my-zsh/oh-my-zsh.sh" ]; then
  sh -c "$(curl -fsSL https://raw.github.com/ohmyzsh/ohmyzsh/master/tools/install.sh)"
fi

# auto-install bun
if [ ! -d "${HOME}/.bun" ]; then
  sh -c "$(curl -fsSL https://bun.sh/install | bash)"
fi

# auto-install nvm
if [ ! -d "${HOME}/.nvm" ]; then
  # We install using the script, but explicitly tell nvm to not edit the shell config
  sh -c "$(PROFILE=/dev/null curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash)"
fi

# .dotfiles to bootstrap
declare -a BOOTSTRAP_FILES=(
  .agents
  .claude
  .config
  .oh-my-zsh
  .omp
  .pi
  .gitconfig.local
  .tmux.conf
  .zshrc.d
)

# .omp/AGENTS.md holds the rules for this repository, not for $HOME
rsync -avh --exclude /.omp/AGENTS.md ${BOOTSTRAP_FILES[@]} "${HOME}/"

# work-only files from the private layer: a separate, gitignored repository
if [ -d private ]; then
  rsync -avh --exclude .git --exclude /leak-terms.txt private/ "${HOME}/"
fi

if [ -f /etc/zsh/zshrc.default.inc.zsh ]; then
  # assume that this default file will load our .zshrc.d/* files
  rsync -avh /etc/zsh/zshrc.default.inc.zsh "${HOME}/.zshrc"
else
  # if this replaces an existing config, check $HOME/.zshrc.pre-oh-my-zsh
  rsync -avh .zshrc "${HOME}/.zshrc"
fi

# third-party skills install from their source instead of living in this repository
if [ -x "${HOME}/.bun/bin/bunx" ]; then
  "${HOME}/.bun/bin/bunx" skills@latest add emilkowalski/skills --global --yes --skill \
    animation-vocabulary apple-design emil-design-eng find-animation-opportunities \
    improve-animations review-animations
fi

# omp loads the agent-status plugin from this checkout, so edits here apply without a copy
AGENT_STATUS_PLUGIN="$(pwd)/.omp/agent/plugins/agent-status"
if command -v omp >/dev/null 2>&1; then
  omp plugin link "${AGENT_STATUS_PLUGIN}"
  omp plugin config set omp-agent-status textMode nerd
else
  echo "omp is not on PATH. Link the agent-status plugin later: omp plugin link ${AGENT_STATUS_PLUGIN}"
fi
