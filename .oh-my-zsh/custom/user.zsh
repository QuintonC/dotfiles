#!/bin/zsh

# homebrew integration
[ -f "/opt/homebrew/bin/brew" ] && eval "$(/opt/homebrew/bin/brew shellenv)"
[ -f "/usr/local/bin/brew" ] && eval "$(/usr/local/bin/brew shellenv)"
export PATH=$PATH:/opt/homebrew/bin

# local bin
[ -d "${HOME}/bin" ] && export PATH=${HOME}/bin:$PATH
[ -d "${HOME}/.local/bin" ] && export PATH=${HOME}/.local/bin:$PATH

# common shell configuration
[ -f "${HOME}/.commonrc" ] && source "${HOME}/.commonrc"

# bun configuration
[ ! -d "$HOME/.bun" ] && mkdir -p "$HOME/.bun"
[ -s "$HOME/.bun/_bun" ] && \. "$HOME/.bun/_bun"
[ -z "$BUN_INSTALL" ] && export BUN_INSTALL="$HOME/.bun"
export PATH="$BUN_INSTALL/bin:$PATH"

# pnpm configuration
if [ -d "$HOME/.local/share/pnpm" ]; then
  export PNPM_HOME="$HOME/.local/share/pnpm"
  export PATH="$PNPM_HOME:$PATH"
fi

# nvm
[ ! -d "$HOME/.nvm" ] && mkdir -p "$HOME/.nvm"
[ -z "$NVM_DIR" ] && export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh" # This loads nvm
[ -s "$NVM_DIR/bash_completion" ] && \. "$NVM_DIR/bash_completion" # This loads nvm bash_completion

# postgres
export PATH="/usr/local/opt/postgresql@15/bin:$PATH"

# rbenv
# eval "$(rbenv init -)"

# starship
eval "$(starship init zsh)"

# eza
if command -v eza >/dev/null 2>&1; then
  alias ls="eza --color=auto --long --git --no-filesize --icons=always --no-time --no-user --no-permissions"
fi

# initialize git config
touch "${HOME}/.gitconfig"
if [ -f "${HOME}/.gitconfig.local" ]; then
  grep -qF ".gitconfig.local" "${HOME}/.gitconfig" || echo -e "[include]\n  path = ${HOME}/.gitconfig.local" >> "${HOME}/.gitconfig"
fi