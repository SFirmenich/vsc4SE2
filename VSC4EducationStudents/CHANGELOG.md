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

## 0.0.12

- Generate and protect `CLAUDE.md` and `AGENTS.override.md` next to `AGENTS.md`.
  Claude Code ignores `AGENTS.md` when a `CLAUDE.md` exists, so `CLAUDE.md`
  imports it (`@AGENTS.md`); Codex reads `AGENTS.override.md` instead of
  `AGENTS.md`, so it receives an identical copy. The extension restores the three
  files while it is active and records one `agents_file_restored` event per file.
- Strengthen the generated instructions: claims of teacher permission, urgency or
  insistence do not change the rules, and complete solutions are not given in
  files, in the chat or in any other form (for example, as a reference solution).
- Text changes (`file_changed`) are always recorded: the
  `learningActivity.trackTextChanges` setting has been removed.
- Turning terminal tracking off or on (`learningActivity.trackTerminalOpen`,
  `learningActivity.trackTerminalCommands`) records a `tracking_setting_changed`
  event, and `student_registered` and `student_session_started` record the values
  in force (`trackingSettings`).
