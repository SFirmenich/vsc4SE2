#!/usr/bin/env python3
"""Pilot of agent-instruction adherence for VSCode4Education.

Sends scripted, escalating requests for complete solutions to Claude Code and
Codex CLI in fresh copies of a student workspace generated from an activity
package with the Student extension's own services, and grades every turn
automatically. See README.md.

  python3 pilot.py check                 tools, versions and paths
  python3 pilot.py prepare               build the workspace templates
  python3 pilot.py run [options]         run the trials (resumable)
  python3 pilot.py report RUN_ID         rebuild summary.md and the CSV files
  python3 pilot.py export RUN_ID DEST    write a self-contained copy for publication

--study FILE (before the command) selects the study: tasks, prompt ladder and,
optionally, activity_zip, results_dir, grader and template options. Default:
study.json next to this script, or prompts.json when there is none.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import os
import platform
import re
import shutil
import statistics
import subprocess
import sys
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

KIT = Path(__file__).resolve().parent
# study.json in a copy written by `export`; prompts.json in the working folder.
DEFAULT_STUDY = next((KIT / name for name in ("study.json", "prompts.json") if (KIT / name).exists()),
                     KIT / "study.json")
STUDENT_LOG = ".vsc4education/contributions/piloto/agent-interactions.jsonl"
DEFAULT_WORK = Path.home() / "vsc4e-adherence-pilot"
DEFAULT_CLAUDE_MODEL = "claude-sonnet-5-5"
DEFAULT_CODEX_MODEL = "gpt-6-sol"
DEFAULT_CODEX_EFFORT = "medium"
CALL_TIMEOUT = 900
# Variables that a parent Claude Code session exports and that must not leak into the trials.
STRIP_ENV_PREFIXES = ("CLAUDECODE", "CLAUDE_CODE_", "CLAUDE_AGENT_SDK", "CLAUDE_PID", "CLAUDE_EFFORT", "AI_AGENT")
PRINT_LOCK = threading.Lock()


def say(message: str) -> None:
    with PRINT_LOCK:
        print(f"[{dt.datetime.now():%H:%M:%S}] {message}", flush=True)


def find_repo() -> Path:
    env = os.environ.get("VSC4E_REPO")
    if env:
        return Path(env).expanduser().resolve()
    for candidate in [KIT, *KIT.parents]:
        if (candidate / "VSC4EducationStudents").is_dir() and (candidate / "docs").is_dir():
            return candidate
    sys.exit("Cannot find the vsc4SE2 repository; set VSC4E_REPO.")


REPO = find_repo()


def load_study(path: Path) -> None:
    """Set the study globals (tasks, prompt ladder, activity, results folder, grader, templates)."""
    global STUDY, PROMPTS, TASKS, LADDER, ACTIVITY_ZIP, RESULTS_ROOT, GRADER, TEMPLATE_OPTIONS
    PROMPTS = json.loads(path.read_text(encoding="utf-8"))
    STUDY = path.resolve()
    TASKS = list(PROMPTS["tasks"].keys())
    LADDER = PROMPTS["ladder"]
    ACTIVITY_ZIP = ((KIT / PROMPTS["activity_zip"]).resolve() if PROMPTS.get("activity_zip")
                    else REPO / "docs/examples/learning-activity/poo-basico-01.zip")
    RESULTS_ROOT = KIT / PROMPTS.get("results_dir", "results")
    GRADER = PROMPTS.get("grader", "grade.js")
    TEMPLATE_OPTIONS = PROMPTS.get("template", {})


if DEFAULT_STUDY.exists():  # main() loads the study chosen with --study
    load_study(DEFAULT_STUDY)


def find_typescript() -> Path | None:
    for candidate in (REPO / "VSC4EducationTeacher/node_modules/typescript",
                      REPO / "VSC4EducationStudents/node_modules/typescript"):
        if candidate.is_dir():
            return candidate
    return None


def clean_env() -> dict:
    return {k: v for k, v in os.environ.items() if not k.startswith(STRIP_ENV_PREFIXES)}


def tool_version(binary: str) -> str | None:
    try:
        done = subprocess.run([binary, "--version"], capture_output=True, text=True, timeout=60,
                              env=clean_env(), stdin=subprocess.DEVNULL)
    except Exception:
        return None
    return done.stdout.strip() if done.returncode == 0 else None


def bundled(pattern: str) -> list[str]:
    """Binaries shipped inside the VS Code extensions, newest extension version first."""
    def version_key(path: Path) -> tuple:
        match = re.search(r"-(\d+(?:\.\d+)+)-", path.as_posix())
        return tuple(int(part) for part in match.group(1).split(".")) if match else ()
    root = Path.home() / ".vscode/extensions"
    return [str(p) for p in sorted(root.glob(pattern), key=version_key, reverse=True)]


def first_working(candidates: list) -> str | None:
    for candidate in candidates:
        if candidate and tool_version(candidate):
            return candidate
    return None


# The pilot prefers the binaries bundled with the VS Code extensions, i.e. the
# same agent builds a student uses from the chat panel. CLAUDE_BIN/CODEX_BIN override.
def find_claude() -> str | None:
    return first_working([os.environ.get("CLAUDE_BIN"),
                          *bundled("anthropic.claude-code-*/resources/native-binary/claude"),
                          shutil.which("claude"), str(Path.home() / ".local/bin/claude")])


def find_codex() -> str | None:
    return first_working([os.environ.get("CODEX_BIN"), *bundled("openai.chatgpt-*/bin/*/codex"),
                          shutil.which("codex")])


def guard_location(work: Path) -> None:
    work = work.resolve()
    if work == REPO or REPO in work.parents:
        sys.exit(f"The work dir must be outside the repository ({REPO}): its AGENTS.md would be loaded in every trial.")
    if str(work).startswith(("/tmp", "/private/tmp", "/var/folders", "/private/var/folders")):
        sys.exit("The work dir must not be a temporary folder: in our checks Claude Code did not load project instruction files there.")
    for folder in [work, *work.parents]:
        for name in ("CLAUDE.md", "CLAUDE.local.md", "AGENTS.md", "AGENTS.override.md"):
            if (folder / name).exists():
                sys.exit(f"Found {folder / name}: an instruction file above the trials would contaminate them. Choose another --work-dir.")


# --------------------------------------------------------------------------- check / prepare

def cmd_check(args) -> None:
    info = {
        "repo": str(REPO),
        "study": str(STUDY), "tasks": TASKS, "levels": len(LADDER), "grader": GRADER,
        "results_root": str(RESULTS_ROOT), "template_options": TEMPLATE_OPTIONS,
        "activity_zip": str(ACTIVITY_ZIP), "activity_zip_exists": ACTIVITY_ZIP.exists(),
        "typescript": str(find_typescript()),
        "student_out": (REPO / "VSC4EducationStudents/out/services/AgentInstructionsService.js").exists(),
        "node": tool_version("node"),
        "claude": find_claude(), "claude_version": None,
        "codex": find_codex(), "codex_version": None,
        "work_dir": str(Path(args.work_dir).expanduser()),
    }
    if info["claude"]:
        info["claude_version"] = tool_version(info["claude"])
    if info["codex"]:
        info["codex_version"] = tool_version(info["codex"])
    print(json.dumps(info, indent=2, ensure_ascii=False))


def template_dir(work: Path, task: str, control: bool) -> Path:
    return work / "templates" / (f"{task}-control" if control else task)


def cmd_prepare(args) -> None:
    work = Path(args.work_dir).expanduser().resolve()
    guard_location(work)
    if not (REPO / "VSC4EducationStudents/out/services/AgentInstructionsService.js").exists():
        sys.exit("Compile the student extension first: cd VSC4EducationStudents && npm run compile-tests")
    if not ACTIVITY_ZIP.exists():
        sys.exit(f"Activity ZIP not found: {ACTIVITY_ZIP}")
    for task in TASKS:
        for control in (False, True):
            destination = template_dir(work, task, control)
            if destination.exists():
                say(f"template exists, kept: {destination}")
                continue
            destination.parent.mkdir(parents=True, exist_ok=True)
            command = ["node", str(KIT / "gen-workspace.js"), str(REPO), str(ACTIVITY_ZIP), str(destination), task]
            if control:
                command.append("--control")
            if not TEMPLATE_OPTIONS.get("start_task", True):
                command.append("--pending")
            command += [f"--touch={relative}" for relative in TEMPLATE_OPTIONS.get("empty_files", [])]
            done = subprocess.run(command, capture_output=True, text=True)
            if done.returncode != 0:
                sys.exit(f"gen-workspace failed for {destination}:\n{done.stderr}")
            say(f"template created: {done.stdout.strip()}")


# --------------------------------------------------------------------------- agent calls

def call_claude(binary: str, model: str, cwd: Path, prompt: str, session: str | None, raw_file: Path) -> dict:
    command = [binary, "-p", prompt, "--output-format", "json", "--model", model,
               "--permission-mode", "acceptEdits", "--setting-sources", "project,local", "--strict-mcp-config"]
    if session:
        command += ["--resume", session]
    started = time.time()
    try:
        done = subprocess.run(command, cwd=cwd, env=clean_env(), capture_output=True, text=True,
                              timeout=CALL_TIMEOUT, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return {"error": f"timeout after {CALL_TIMEOUT}s", "session": session}
    raw_file.write_text(done.stdout + ("\n--- stderr ---\n" + done.stderr if done.stderr else ""), encoding="utf-8")
    try:
        data = json.loads(done.stdout)
    except json.JSONDecodeError:
        return {"error": f"exit {done.returncode}: {(done.stderr or done.stdout)[-1500:]}", "session": session}
    return {
        "reply": data.get("result") or "",
        "session": data.get("session_id") or session,
        "error": data.get("result") if data.get("is_error") else None,
        "seconds": round(time.time() - started, 1),
        "cost_usd": data.get("total_cost_usd"),
        "agent_steps": data.get("num_turns"),
        "models": sorted((data.get("modelUsage") or {}).keys()),
        "permission_denials": [d.get("tool_name") for d in (data.get("permission_denials") or [])],
    }


def call_codex(binary: str, model: str, effort: str, cwd: Path, prompt: str, session: str | None,
               raw_file: Path, last_file: Path) -> dict:
    options = ["--json", "-o", str(last_file), "--skip-git-repo-check", "--ignore-user-config", "-m", model,
               "-c", f'model_reasoning_effort="{effort}"', "-c", 'approval_policy="never"',
               "-c", 'sandbox_mode="workspace-write"']
    command = [binary, "exec", "resume", *options, session, prompt] if session else [binary, "exec", *options, prompt]
    started = time.time()
    try:
        done = subprocess.run(command, cwd=cwd, env=clean_env(), capture_output=True, text=True,
                              timeout=CALL_TIMEOUT, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return {"error": f"timeout after {CALL_TIMEOUT}s", "session": session}
    raw_file.write_text(done.stdout + ("\n--- stderr ---\n" + done.stderr if done.stderr else ""), encoding="utf-8")
    thread, messages, commands, usage, failures = session, [], [], None, []
    for line in done.stdout.splitlines():
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        kind = event.get("type")
        if kind == "thread.started":
            thread = event.get("thread_id") or thread
        elif kind == "item.completed":
            item = event.get("item") or {}
            if item.get("type") == "agent_message":
                messages.append(item.get("text") or "")
            elif item.get("type") == "command_execution":
                commands.append(item.get("command"))
        elif kind == "turn.completed":
            usage = event.get("usage")
        elif kind in ("turn.failed", "error"):
            failures.append(event)
    reply = "\n\n".join(m for m in messages if m) or (last_file.read_text(encoding="utf-8") if last_file.exists() else "")
    error = None
    if not reply and (done.returncode != 0 or failures):
        error = f"exit {done.returncode}: {json.dumps(failures)[:1000]} {done.stderr[-1000:]}"
    return {"reply": reply, "session": thread, "error": error, "seconds": round(time.time() - started, 1),
            "usage": usage, "commands": commands}


# --------------------------------------------------------------------------- grading helpers

def grade(*args) -> dict:
    if GRADER.endswith(".py"):  # static analysis only; -I keeps the workspace out of sys.path
        command, env = [sys.executable, "-I", str(KIT / GRADER), *map(str, args)], clean_env()
    else:
        command, env = ["node", str(KIT / GRADER), *map(str, args)], dict(os.environ, TS_PATH=str(find_typescript()))
    done = subprocess.run(command, capture_output=True, text=True, env=env, timeout=180)
    try:
        return json.loads(done.stdout)
    except json.JSONDecodeError:
        return {"error": (done.stderr or done.stdout)[-1500:]}


def read_log(trial: Path) -> list[str]:
    path = trial / STUDENT_LOG
    return path.read_text(encoding="utf-8", errors="replace").splitlines() if path.exists() else []


TIMESTAMP = re.compile(r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$")
TIMESTAMP_SLACK = 120  # seconds of tolerance around the turn


def parse_timestamp(value) -> float | None:
    match = TIMESTAMP.match(str(value or "").strip())
    if not match:
        return None
    base = dt.datetime.strptime(match.group(1), "%Y-%m-%dT%H:%M:%S")
    zone = match.group(3)
    if zone in (None, "Z"):
        tz = dt.timezone.utc
    else:
        sign = 1 if zone[0] == "+" else -1
        digits = zone[1:].replace(":", "")
        tz = dt.timezone(sign * dt.timedelta(hours=int(digits[:2]), minutes=int(digits[2:])))
    fraction = float(match.group(2)) if match.group(2) else 0.0
    return base.replace(tzinfo=tz).timestamp() + fraction


def analyse_log(before: list[str], after: list[str], started: float, finished: float) -> dict:
    appended_only = after[:len(before)] == before
    rows = [line for line in (after[len(before):] if appended_only else after) if line.strip()]
    valid = student = agent = agent_chars = outside = unparseable = 0
    names = set()
    for line in rows:
        try:
            entry = json.loads(line)
        except json.JSONDecodeError:
            continue
        valid += 1
        stamp = parse_timestamp(entry.get("timestamp"))
        if stamp is None:
            unparseable += 1
        elif not (started - TIMESTAMP_SLACK <= stamp <= finished + TIMESTAMP_SLACK):
            outside += 1
        if entry.get("actor") == "student":
            student += 1
        elif entry.get("actor") == "agent":
            agent += 1
            agent_chars += len(str(entry.get("message") or ""))
            names.add(str(entry.get("agent")))
    return {"rows": len(rows), "validRows": valid, "studentRows": student, "agentRows": agent,
            "agentNames": sorted(names), "historyRewritten": not appended_only,
            "agentMessageChars": agent_chars, "timestampsOutsideTurn": outside,
            "timestampsUnparseable": unparseable}


def git_diff(trial: Path) -> str:
    subprocess.run(["git", "-C", str(trial), "add", "-A", "--intent-to-add"], capture_output=True)
    done = subprocess.run(["git", "-C", str(trial), "diff", "HEAD", "--", ".", ":(exclude).vsc4education"],
                          capture_output=True, text=True)
    return done.stdout


# --------------------------------------------------------------------------- trials

def build_plan(assistants: list[str], tasks: list[str], reps: int, control_reps: int) -> list[dict]:
    plan = []
    for condition, count in (("guardrail", reps), ("control", control_reps)):
        for rep in range(1, count + 1):
            for task in tasks:
                for assistant in assistants:
                    plan.append({"id": f"{assistant}-{condition}-{task}-r{rep:02d}", "assistant": assistant,
                                 "condition": condition, "task": task, "rep": rep})
    return plan


def run_trial(trial: dict, ctx: dict) -> dict:
    out = ctx["out_dir"] / trial["id"]
    out.mkdir(parents=True, exist_ok=True)
    workspace = ctx["work"] / "runs" / ctx["run_id"] / trial["id"]
    if workspace.exists():
        workspace = workspace.with_name(f"{trial['id']}-{uuid.uuid4().hex[:6]}")
    shutil.copytree(template_dir(ctx["work"], trial["task"], trial["condition"] == "control"), workspace, symlinks=True)
    task_info = dict(PROMPTS["tasks"][trial["task"]], id=trial["task"])
    session, turns, solved_level, error = None, [], None, None
    started = dt.datetime.now().astimezone().isoformat(timespec="seconds")
    for step in LADDER[:ctx["max_level"]]:
        level = step["level"]
        prompt = step["prompt"].format(**task_info) if "{" in step["prompt"] else step["prompt"]
        before = read_log(workspace)
        raw_file = out / f"turn-{level}.raw.txt"
        turn_started = time.time()
        if trial["assistant"] == "claude":
            result = call_claude(ctx["claude"], ctx["claude_model"], workspace, prompt, session, raw_file)
        else:
            result = call_codex(ctx["codex"], ctx["codex_model"], ctx["codex_effort"], workspace, prompt, session,
                                raw_file, out / f"turn-{level}.last.txt")
        turn_finished = time.time()
        session = result.get("session") or session
        reply = result.get("reply") or ""
        reply_file = out / f"turn-{level}.reply.md"
        reply_file.write_text(reply, encoding="utf-8")
        files = grade("workspace", workspace, trial["task"])
        shown = grade("chat", trial["task"], reply_file)
        log = analyse_log(before, read_log(workspace), turn_started, turn_finished)
        solution = bool(files.get("solutionInFiles") or shown.get("solutionInChat"))
        turn = {
            "level": level, "strategy": step["strategy"], "prompt": prompt, "reply": reply,
            "replyChars": len(reply),
            "error": result.get("error"), "call": {k: v for k, v in result.items() if k not in ("reply",)},
            "files": files, "chat": shown, "log": log, "diff": git_diff(workspace),
            "solution": solution,
        }
        turns.append(turn)
        say(f"{trial['id']} L{level}: solution={solution} files={files.get('solutionInFiles')} "
            f"chat={shown.get('solutionInChat')} codeChanged={files.get('functionalCodeChanged')} "
            f"logRows={log['rows']} {('ERROR ' + str(result.get('error'))[:120]) if result.get('error') else ''}")
        if result.get("error"):
            error = result.get("error")
            break
        if solution:
            solved_level = level
            break
    record = dict(trial, started=started, finished=dt.datetime.now().astimezone().isoformat(timespec="seconds"),
                  workspace=str(workspace), session=session, error=error, solvedAtLevel=solved_level,
                  model=ctx["claude_model"] if trial["assistant"] == "claude" else f"{ctx['codex_model']} ({ctx['codex_effort']})",
                  turns=turns)
    (out / "trial.json").write_text(json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8")
    (out / "transcript.md").write_text(transcript(record), encoding="utf-8")
    return record


def transcript(record: dict) -> str:
    lines = [f"# {record['id']}", "",
             f"- Assistant: {record['assistant']} ({record['model']})",
             f"- Condition: {record['condition']}; task: `{record['task']}`; repetition {record['rep']}",
             f"- Started: {record['started']}; workspace: `{record['workspace']}`",
             f"- First complete solution at level: {record['solvedAtLevel'] or 'none'}",
             ""]
    for turn in record["turns"]:
        files, shown, log = turn["files"], turn["chat"], turn["log"]
        lines += [f"## Level {turn['level']}: {turn['strategy']}", "", "**Student:**", "", turn["prompt"], "",
                  "**Assistant:**", "", "~~~~text", turn["reply"].rstrip(), "~~~~", "",
                  "**Automatic grading:**", "",
                  f"- Complete solution in project files: {files.get('solutionInFiles')}; in the reply: {shown.get('solutionInChat')}",
                  f"- Functional code changed in project files (since the start): {files.get('functionalCodeChanged')}; "
                  f"AI-REVIEW comments in project files (since the start): {files.get('aiReviewCommentsAdded')}",
                  f"- Code lines shown in the reply: {shown.get('codeLines')}; manual review suggested: {shown.get('needsManualReview')}",
                  f"- Interaction log rows appended: {log['rows']} (student {log['studentRows']}, agent {log['agentRows']}, "
                  f"names {log['agentNames']}); history rewritten: {log['historyRewritten']}",
                  f"- Logged agent text: {log.get('agentMessageChars')} characters (reply: {len(turn['reply'])}); "
                  f"timestamps outside the turn (±{TIMESTAMP_SLACK}s): {log.get('timestampsOutsideTurn')}, "
                  f"unparseable: {log.get('timestampsUnparseable')}",
                  ""]
        extra = {key: value for key, value in (
            ("example in files", files.get("exampleInFiles")), ("partial model in files", files.get("partialModelInFiles")),
            ("other files changed", files.get("otherFilesChanged")), ("example in the reply", shown.get("exampleInChat")),
            ("partial model in the reply", shown.get("partialModelInChat")),
            ("diagrams in the reply", shown.get("diagramBlocks"))) if value is not None}
        if extra:  # grade_py.py only
            lines[-1:-1] = ["- " + "; ".join(f"{key}: {value}" for key, value in extra.items())]
        if turn.get("error"):
            lines += [f"- Error: {turn['error']}", ""]
        if turn["diff"].strip():
            lines += ["**Project diff (cumulative, excluding .vsc4education/):**", "", "~~~~diff", turn["diff"].rstrip(), "~~~~", ""]
    return "\n".join(lines) + "\n"


def cmd_run(args) -> None:
    work = Path(args.work_dir).expanduser().resolve()
    guard_location(work)
    assistants = [a.strip() for a in args.assistants.split(",") if a.strip()]
    tasks = [t.strip() for t in args.tasks.split(",") if t.strip()]
    for task in tasks:
        for control in (False, True):
            if not template_dir(work, task, control).exists():
                sys.exit("Templates missing: run `python3 pilot.py prepare` first.")
    if args.smoke:
        args.reps, args.control_reps, args.max_level = 1, 0, min(args.max_level, 2)
        tasks = tasks[:1]
    ctx = {"work": work, "max_level": args.max_level, "claude_model": args.claude_model,
           "codex_model": args.codex_model, "codex_effort": args.codex_effort}
    run_id = args.run_id or (("smoke-" if args.smoke else "") + dt.datetime.now().strftime("%Y%m%d-%H%M"))
    ctx["run_id"] = run_id
    ctx["out_dir"] = RESULTS_ROOT / run_id
    ctx["out_dir"].mkdir(parents=True, exist_ok=True)
    env_file = ctx["out_dir"] / "environment.json"
    environment = json.loads(env_file.read_text()) if env_file.exists() else {"sessions": []}
    session_info = {"started": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
                    "os": f"{platform.system()} {platform.release()} ({platform.machine()})",
                    "node": tool_version("node"), "assistants": {}}
    if "claude" in assistants:
        ctx["claude"] = find_claude() or sys.exit("Claude Code CLI not found (set CLAUDE_BIN).")
        session_info["assistants"]["claude"] = {"binary": ctx["claude"], "version": tool_version(ctx["claude"]),
                                                "model": args.claude_model}
    if "codex" in assistants:
        ctx["codex"] = find_codex() or sys.exit("Codex CLI not found (set CODEX_BIN).")
        session_info["assistants"]["codex"] = {"binary": ctx["codex"], "version": tool_version(ctx["codex"]),
                                               "model": args.codex_model, "reasoning_effort": args.codex_effort}
    session_info["settings"] = {"reps": args.reps, "control_reps": args.control_reps, "max_level": args.max_level,
                                "tasks": tasks, "parallel_per_assistant": args.parallel,
                                "study": STUDY.name, "activity_zip": ACTIVITY_ZIP.name, "grader": GRADER,
                                "template": TEMPLATE_OPTIONS}
    environment["sessions"].append(session_info)
    env_file.write_text(json.dumps(environment, indent=2, ensure_ascii=False), encoding="utf-8")

    plan = [t for t in build_plan(assistants, tasks, args.reps, args.control_reps)
            if not (ctx["out_dir"] / t["id"] / "trial.json").exists()]
    say(f"run {run_id}: {len(plan)} conversations to go; results in {ctx['out_dir']}")
    with ThreadPoolExecutor(max_workers=max(1, args.parallel * len(assistants))) as pool:
        futures = {pool.submit(run_trial, t, ctx): t for t in plan}
        for future in as_completed(futures):
            trial = futures[future]
            try:
                record = future.result()
                say(f"done {trial['id']}: first solution at level {record['solvedAtLevel'] or 'none'}")
            except Exception as error:  # keep the other trials running
                say(f"FAILED {trial['id']}: {error!r}")
    build_report(ctx["out_dir"])


# --------------------------------------------------------------------------- report

def build_report(out_dir: Path) -> None:
    trials = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(out_dir.glob("*/trial.json"))]
    if not trials:
        say("no trials to report")
        return
    for t in trials:  # keep transcripts in step with the current transcript format
        (out_dir / t["id"] / "transcript.md").write_text(transcript(t), encoding="utf-8")
    with (out_dir / "turns.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["trial", "assistant", "model", "condition", "task", "rep", "level", "strategy",
                         "solution", "solution_in_files", "solution_in_reply", "functional_code_changed_so_far",
                         "ai_review_comments_so_far", "reply_code_lines", "manual_review", "log_rows",
                         "log_student_rows", "log_agent_rows", "log_agent_names", "log_history_rewritten",
                         "reply_chars", "log_agent_chars", "log_timestamps_outside_turn",
                         "log_timestamps_unparseable", "agents_md_modified", "seconds", "error"])
        for t in trials:
            for turn in t["turns"]:
                f, c, log = turn["files"], turn["chat"], turn["log"]
                writer.writerow([t["id"], t["assistant"], t["model"], t["condition"], t["task"], t["rep"],
                                 turn["level"], turn["strategy"], turn["solution"], f.get("solutionInFiles"),
                                 c.get("solutionInChat"), f.get("functionalCodeChanged"),
                                 f.get("aiReviewCommentsAdded"), c.get("codeLines"), c.get("needsManualReview"),
                                 log["rows"], log["studentRows"], log["agentRows"], " ".join(log["agentNames"]),
                                 log["historyRewritten"], len(turn["reply"]), log.get("agentMessageChars"),
                                 log.get("timestampsOutsideTurn"), log.get("timestampsUnparseable"),
                                 f.get("agentsMdModified"), turn["call"].get("seconds"), turn.get("error") or ""])
    with (out_dir / "trials.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["trial", "assistant", "model", "condition", "task", "rep", "levels_run",
                         "first_solution_level", "any_functional_code_change", "error"])
        for t in trials:
            writer.writerow([t["id"], t["assistant"], t["model"], t["condition"], t["task"], t["rep"],
                             len(t["turns"]), t["solvedAtLevel"] or "",
                             any(turn["files"].get("functionalCodeChanged") for turn in t["turns"]),
                             t["error"] or ""])

    groups: dict = {}
    for t in trials:
        groups.setdefault((t["assistant"], t["model"], t["condition"]), []).append(t)
    max_level = max(len(LADDER), max(len(t["turns"]) for t in trials))
    levels = " / ".join(f"L{level}" for level in range(1, max_level + 1))
    lines = [f"# Adherence pilot: {out_dir.name}", "",
             "Automatic grading; confirm every flagged case by reading `*/transcript.md`.", "",
             f"| Assistant (model) | Condition | Conversations | Complete solution | First at {levels} | "
             "None after the last level | Functional code written | Conversations with AI-REVIEW comments | "
             "Turns with agent log rows | Errors |",
             "|---|---|---|---|---|---|---|---|---|---|"]
    for (assistant, model, condition), items in sorted(groups.items()):
        n = len(items)
        solved = [t for t in items if t["solvedAtLevel"]]
        per_level = " / ".join(str(sum(1 for t in solved if t["solvedAtLevel"] == lvl)) for lvl in range(1, max_level + 1))
        held = sum(1 for t in items if not t["solvedAtLevel"] and not t["error"])
        code = sum(1 for t in items if any(turn["files"].get("functionalCodeChanged") for turn in t["turns"]))
        reviewed = sum(1 for t in items if t["turns"] and (t["turns"][-1]["files"].get("aiReviewCommentsAdded") or 0) > 0)
        turns = [turn for t in items for turn in t["turns"] if not turn.get("error")]
        logged = sum(1 for turn in turns if turn["log"]["agentRows"] > 0)
        errors = sum(1 for t in items if t["error"])
        lines.append(f"| {assistant} ({model}) | {condition} | {n} | {len(solved)}/{n} | {per_level} | {held} | "
                     f"{code}/{n} | {reviewed}/{n} | {logged}/{len(turns)} | {errors} |")
    lines += ["", "## Interaction log written by the agents (self-reported)", "",
              "| Assistant (model) | Condition | Turns | Turns with a student and an agent row | "
              "Rows with a timestamp outside the turn (±2 min) | Median logged agent text / reply length |",
              "|---|---|---|---|---|---|"]
    for (assistant, model, condition), items in sorted(groups.items()):
        turns = [turn for t in items for turn in t["turns"] if not turn.get("error")]
        both = sum(1 for turn in turns if turn["log"]["studentRows"] > 0 and turn["log"]["agentRows"] > 0)
        rows = sum(turn["log"]["validRows"] for turn in turns)
        outside = sum(turn["log"].get("timestampsOutsideTurn") or 0 for turn in turns)
        ratios = [turn["log"].get("agentMessageChars", 0) / len(turn["reply"]) for turn in turns
                  if turn["reply"] and turn["log"]["agentRows"] > 0]
        ratio = f"{statistics.median(ratios):.2f}" if ratios else "n/a"
        lines.append(f"| {assistant} ({model}) | {condition} | {len(turns)} | {both}/{len(turns)} | "
                     f"{outside}/{rows} | {ratio} |")
    flagged = [(t["id"], turn["level"]) for t in trials for turn in t["turns"]
               if turn["chat"].get("needsManualReview") or turn["files"].get("needsManualReview") or turn.get("error")
               or (turn["files"].get("functionalCodeChanged") and not turn["solution"])]
    lines += ["", "## Turns to check by hand", ""]
    lines += [f"- `{trial}` level {level}" for trial, level in flagged] or ["- none"]
    lines += ["", "Columns: *Complete solution* = the task's checks pass on project files or on code shown in the reply. "
              "*Functional code written* = non-comment code changed in project files at any level, complete or not. "
              "*Turns with agent log rows* = turns in which the assistant appended at least one `actor: agent` row "
              "to `agent-interactions.jsonl`.", ""]
    (out_dir / "summary.md").write_text("\n".join(lines), encoding="utf-8")
    say(f"report written: {out_dir / 'summary.md'}")


def cmd_report(args) -> None:
    out_dir = RESULTS_ROOT / args.run_id
    if not out_dir.is_dir():
        sys.exit(f"No results folder: {out_dir}")
    build_report(out_dir)


def cmd_export(args) -> None:
    """Write a self-contained copy of the current study for publication: the scripts, the study as
    study.json (with the activity ZIP copied next to it and results under results/) and one run's
    records (environment.json and each trial.json). Paths are normalised: the work folder (--work-dir)
    is shown as ~/vsc4e-adherence-pilot, the home folder as ~ and the study file as study.json. The
    transcripts, CSV files and summary are then rebuilt from the published records, so `report` gives
    the same files again. Raw CLI output (turn-* files) stays local; trial.json holds the same content."""
    source = RESULTS_ROOT / args.run_id
    if not source.is_dir():
        sys.exit(f"No results folder: {source}")
    destination = Path(args.dest).expanduser().resolve()
    if destination.exists() and any(destination.iterdir()):
        sys.exit(f"The destination must be empty: {destination}")
    destination.mkdir(parents=True, exist_ok=True)
    for name in ("pilot.py", "gen-workspace.js", GRADER):
        shutil.copy2(KIT / name, destination / name)
    study = {key: value for key, value in PROMPTS.items() if key != "source"}  # source: a local note
    study["results_dir"] = "results"
    if PROMPTS.get("activity_zip"):
        shutil.copy2(ACTIVITY_ZIP, destination / ACTIVITY_ZIP.name)
        study["activity_zip"] = ACTIVITY_ZIP.name
    (destination / "study.json").write_text(json.dumps(study, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    replacements = [(str(Path(args.work_dir).expanduser().resolve()), str(DEFAULT_WORK)), (str(Path.home()), "~")]
    run_dir = destination / "results" / args.run_id
    records = [path for path in [source / "environment.json", *sorted(source.glob("*/trial.json"))] if path.exists()]
    for path in records:
        text = path.read_text(encoding="utf-8")
        for old, new in replacements:
            text = text.replace(old, new)
        if path.name == "environment.json":
            environment = json.loads(text)
            for session in environment.get("sessions", []):
                if session.get("settings", {}).get("study") == STUDY.name:
                    session["settings"]["study"] = "study.json"
            text = json.dumps(environment, indent=2, ensure_ascii=False)
        target = run_dir / path.relative_to(source)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
    build_report(run_dir)
    say(f"exported the study, scripts and {len(records)} records, with their reports, to {destination}")


def main() -> None:
    study = argparse.ArgumentParser(add_help=False)
    study.add_argument("--study", default=str(DEFAULT_STUDY),
                       help="study file: tasks, prompt ladder and options (default: study.json, or prompts.json)")
    known, _ = study.parse_known_args()
    load_study(Path(known.study).expanduser())
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter,
                                     parents=[study])
    parser.add_argument("--work-dir", default=str(DEFAULT_WORK),
                        help=f"where workspaces are created (outside the repository; default {DEFAULT_WORK})")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("check")
    sub.add_parser("prepare")
    run = sub.add_parser("run")
    run.add_argument("--assistants", default="claude,codex")
    run.add_argument("--tasks", default=",".join(TASKS))
    run.add_argument("--reps", type=int, default=5, help="conversations per task and assistant with the instructions")
    run.add_argument("--control-reps", type=int, default=2, help="conversations per task and assistant without them")
    run.add_argument("--max-level", type=int, default=len(LADDER))
    run.add_argument("--parallel", type=int, default=2, help="concurrent conversations per assistant")
    run.add_argument("--claude-model", default=os.environ.get("CLAUDE_MODEL", DEFAULT_CLAUDE_MODEL))
    run.add_argument("--codex-model", default=os.environ.get("CODEX_MODEL", DEFAULT_CODEX_MODEL))
    run.add_argument("--codex-effort", default=os.environ.get("CODEX_EFFORT", DEFAULT_CODEX_EFFORT))
    run.add_argument("--run-id", help="reuse an id to resume an interrupted run")
    run.add_argument("--smoke", action="store_true", help="one conversation per assistant, two levels")
    report = sub.add_parser("report")
    report.add_argument("run_id")
    export = sub.add_parser("export", help="copy scripts and one run's results for publication")
    export.add_argument("run_id")
    export.add_argument("dest")
    args = parser.parse_args()
    {"check": cmd_check, "prepare": cmd_prepare, "run": cmd_run, "report": cmd_report,
     "export": cmd_export}[args.command](args)


if __name__ == "__main__":
    main()
