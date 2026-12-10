# VSC4SE2 Student

VSC4SE2 Student helps students work with programming activities prepared by their
teacher directly in Visual Studio Code.

Use it to import an activity, review assigned tasks, track your local progress,
and export a final submission for review.

## Basic Use

1. Open Visual Studio Code.
2. Run `Learning Activity: Load Activity from ZIP` or `Learning Activity: Load Activity from URL`.
3. Select the activity provided by your teacher.
4. Register your student information when prompted.
5. Open `Learning Activity: Open Student Panel`.
6. Work through the assigned tasks.
7. When finished, run `Learning Activity: Export Submission` and submit the generated file as instructed by your teacher.

## Main Commands

- `Learning Activity: Load Activity from ZIP`
- `Learning Activity: Load Activity from URL`
- `Learning Activity: Open Student Panel`
- `Learning Activity: Register Student`
- `Learning Activity: Start Task`
- `Learning Activity: Finish Task`
- `Learning Activity: Export Submission`

## Recorded Information

The extension may record local activity progress, such as started and completed
tasks, file-change metadata (never the edited text), integrated terminal openings,
and Git checkpoints when enabled.

In integrated terminals with shell integration, it also records each command you
run: the command line, the working directory, the exit code and the duration.
When a command fails, it also records the last 20 lines of its output. Workspace
and home paths are shortened, and common secrets such as passwords, tokens and API
keys are masked on a best-effort basis. The output of commands that succeed is never
stored. You can turn this off with the `learningActivity.trackTerminalCommands`
setting, and terminal openings with `learningActivity.trackTerminalOpen`. Turning
either setting off or on is itself recorded, and so are their values at the start
of each session. File-change metadata is always recorded.

This information is encrypted for your teacher and included in the exported
submission so the teacher can review both the final work and the learning process.

## Privacy

The extension works with local project files. It does not access private
conversations from external AI tools. If an activity includes instructions for AI
assistants, those instructions are handled through local files in the project:
`AGENTS.md`, plus `CLAUDE.md` and `AGENTS.override.md`, which some assistants read
instead. The extension restores these files if they are changed or deleted while it
is active.

## Requirements

- A compatible version of Visual Studio Code.
- Git, when required by the activity configuration.
