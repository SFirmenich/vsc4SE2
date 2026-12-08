# Changelog

## 0.0.1

- Initial MVP of Learning Activity Tracker - Student.
- ZIP and URL activity loading.
- Task workflow, evidence log, heartbeat and Git integration.
- Student WebView, AI-agent context files and submission export.

## 0.0.10

- Improve Student Panel resilience regarding corrupt events log file

## 0.0.11

- Record the commands run in integrated terminals with shell integration
  (`terminal_shell_integration_activated`, `terminal_command_started` and
  `terminal_command_finished`): command line, working directory, exit code and
  duration, plus the last 20 lines of output when a command fails. Paths are
  shortened and common secrets are masked; successful output is never stored.
- New setting `learningActivity.trackTerminalCommands` (enabled by default).