# Executed over SSH with positional arguments. No server files required.
command -v tmux >/dev/null 2>&1 || { echo RV_NO_TMUX; exit 0; }
case "$1" in
  list) ;;
  rename|kill)
    case "$2" in ''|*[!0-9]*) echo RV_INVALID; exit 0;; esac
    target='$'"$2"
    actual=$(tmux display-message -p -t "$target" '#{session_created}' 2>/dev/null)
    if [ -z "$actual" ] || [ "$actual" != "$3" ]; then echo RV_GONE; exit 0; fi
    if [ "$1" = rename ]; then
      tmux rename-session -t "$target" -- "$4" || { echo RV_RENAME; exit 0; }
    else
      tmux kill-session -t "$target" || { echo RV_GONE; exit 0; }
    fi ;;
  *) echo RV_INVALID; exit 0;;
esac
echo "RV_TMUX $(tmux -V)"
rows=$(LC_MESSAGES=C tmux list-sessions -F '#{session_id}	#{session_created}	#{session_attached}	#{session_name}	#{pane_current_command}	#{pane_current_path}' 2>&1)
if [ "$?" = 0 ]; then printf '%s\n' "$rows"
else
  case "$rows" in
    *'no server running'*|*'No such file or directory'*|*'no sessions'*|*'Connection refused'*) ;;
    *) echo RV_UNAVAILABLE ;;
  esac
fi
