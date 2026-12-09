import * as assert from "assert";
import AdmZip from "adm-zip";
import { promises as fs } from "fs";
import * as path from "path";
import { ActivityProjectService } from "../src/services/ActivityProjectService";
import { ActivityPackageService } from "../src/services/ActivityPackageService";
import { AgencyMetricsService } from "../src/services/AgencyMetricsService";
import { SubmissionImportService } from "../src/services/SubmissionImportService";
import { ZipService } from "../src/services/ZipService";
import { resolveInside } from "../src/utils/paths";
import { tempDirectory } from "./helpers";

describe("ZIP export and submission import", () => {
  it("exports an activity with manifest.json at the ZIP root", async () => {
    const parent = await tempDirectory("lat-export-");
    const root = await new ActivityProjectService().create(parent, {
      id: "exportable",
      title: "Exportable",
      tasks: [{ id: "task", title: "Task", file: "tasks/task.md" }]
    });
    await fs.writeFile(path.join(root, "tasks", "task.md"), "# Task");
    await fs.writeFile(path.join(root, "starter", "Animal.ts"), "export class Animal {}\n");
    await fs.mkdir(path.join(root, "starter", "assets", "empty"), { recursive: true });
    await fs.writeFile(path.join(root, "imports", "theory", "legacy.pdf"), "PDF");
    await fs.writeFile(
      path.join(root, "imports", "practice", "legacy.docx"),
      "DOCX"
    );
    const teacherAgentFiles = ["AGENTS.override.md", "CLAUDE.md", "CLAUDE.local.md"];
    for (const name of teacherAgentFiles) {
      await fs.writeFile(path.join(root, name), "Teacher authoring instructions\n");
    }
    await fs.mkdir(path.join(root, ".claude"));
    await fs.writeFile(path.join(root, ".claude", "settings.local.json"), "{}\n");
    await fs.mkdir(path.join(root, ".codex"));
    await fs.writeFile(path.join(root, ".codex", "config.toml"), "\n");
    const destination = path.join(parent, "activity.zip");
    await new ActivityPackageService().export(root, destination);
    const zip = new AdmZip(destination);
    const names = zip.getEntries().map((entry) => entry.entryName);
    assert.ok(names.includes("manifest.json"));
    assert.ok(names.includes("starter/Animal.ts"));
    assert.ok(names.includes("starter/assets/"));
    assert.ok(names.includes("starter/assets/empty/"));
    assert.ok(!names.includes("starter/proyecto-base/Animal.ts"));
    assert.ok(names.includes("signatures/hashes.json"));
    assert.ok(names.includes("signatures/evidence-public-key.jwk"));
    assert.ok(!names.includes("teacher-private/evidence-private-key.jwk"));
    assert.ok(!names.includes("AGENTS.md"));
    for (const name of teacherAgentFiles) {
      assert.ok(!names.includes(name), `${name} must not reach the student ZIP`);
    }
    assert.ok(!names.some((name) => name.startsWith(".claude/")));
    assert.ok(!names.some((name) => name.startsWith(".codex/")));
    assert.ok(!names.some((name) => name.startsWith("imports/")));
    assert.ok(!names.some((name) => name.startsWith("assessment/")));
    assert.ok(!names.some((name) => name.startsWith("resources/")));
    assert.ok(!names.some((name) => name.startsWith("rubrics/")));
    const hashed = Object.keys(JSON.parse(zip.readAsText("signatures/hashes.json")).files);
    assert.ok(hashed.includes("manifest.json"));
    assert.deepStrictEqual(hashed.filter((name) => !names.includes(name)), []);
  });

  it("keeps teacher resources in the teacher package", async () => {
    const parent = await tempDirectory("lat-teacher-export-");
    const root = await new ActivityProjectService().create(parent, {
      id: "teacher-exportable",
      title: "Teacher Exportable",
      tasks: [{ id: "task", title: "Task", file: "tasks/task.md" }]
    });
    await fs.writeFile(path.join(root, "tasks", "task.md"), "# Task");
    const destination = path.join(parent, "teacher-activity.zip");
    await new ActivityPackageService().exportTeacherPackage(root, destination);
    const names = new AdmZip(destination).getEntries().map((entry) => entry.entryName);
    assert.ok(names.includes("resources/assessment-rubric.schema.json"));
    assert.ok(names.includes("resources/auto-grading-prompt.md"));
    assert.ok(names.includes("resources/overall-review-template.md"));
    assert.ok(names.includes("assessment/rubrics/task.yml"));
    assert.ok(names.includes("assessment/solutions/task.md"));
    assert.ok(names.includes("teacher-private/evidence-private-key.jwk"));
  });

  it("blocks path traversal before resolving extraction targets", () => {
    assert.throws(
      () => resolveInside(path.join("safe", "target"), "../outside.txt"),
      /Unsafe relative path/
    );
    assert.throws(
      () => resolveInside(path.join("safe", "target"), "nested/../../outside.txt"),
      /Unsafe relative path/
    );
  });

  it("imports a submission and reads contributions", async () => {
    const parent = await tempDirectory("lat-import-");
    const source = path.join(parent, "project");
    const metadata = path.join(source, ".vsc4education");
    const student = path.join(metadata, "contributions", "student-1");
    await fs.mkdir(student, { recursive: true });
    await fs.writeFile(
      path.join(metadata, "activity-manifest.json"),
      JSON.stringify({
        id: "activity",
        title: "Activity",
        tasks: [{ id: "task", title: "Task" }]
      })
    );
    await fs.writeFile(
      path.join(student, "events.jsonl"),
      '{"type":"task_started","previousHash":null,"hash":"not-checked-here"}\n'
    );
    await fs.writeFile(
      path.join(student, "agent-interactions.jsonl"),
      '{"timestamp":"2026-01-01T10:00:00Z","actor":"student","message":"Help"}\n'
    );
    const zipPath = path.join(parent, "submission.zip");
    await new ZipService().createFromDirectory(source, zipPath, new Set());
    const imported = await new SubmissionImportService().import(
      zipPath,
      path.join(parent, "storage")
    );
    assert.strictEqual(imported.manifest.id, "activity");
    assert.strictEqual(imported.contributions[0].studentId, "student-1");
    assert.strictEqual(imported.contributions[0].events.length, 1);
  });

  it("keeps terminal command events recorded by Student 0.0.11", async () => {
    const parent = await tempDirectory("lat-terminal-");
    const source = path.join(parent, "project");
    const metadata = path.join(source, ".vsc4education");
    const student = path.join(metadata, "contributions", "student-1");
    await fs.mkdir(student, { recursive: true });
    await fs.writeFile(
      path.join(metadata, "activity-manifest.json"),
      JSON.stringify({ id: "activity", title: "Activity", tasks: [{ id: "task", title: "Task" }] })
    );
    const command = { executionId: "exec-1", terminal: "zsh", commandLine: "python3 ./src/main.py", commandLineConfidence: "high" };
    const events = [
      { timestamp: "2026-01-01T10:00:00Z", event: "task_started", taskId: "task" },
      { timestamp: "2026-01-01T10:01:00Z", event: "terminal_command_started", taskId: "task", data: { ...command, cwd: "." } },
      {
        timestamp: "2026-01-01T10:01:02Z",
        event: "terminal_command_finished",
        taskId: "task",
        data: { ...command, exitCode: 1, durationMs: 2000, outputTail: "ZeroDivisionError: division by zero", outputTailLines: 1, outputTailTruncated: false }
      }
    ];
    await fs.writeFile(
      path.join(student, "events.jsonl"),
      events.map((event) => JSON.stringify({ ...event, previousHash: null, hash: "not-checked-here" })).join("\n") + "\n"
    );
    const zipPath = path.join(parent, "submission.zip");
    await new ZipService().createFromDirectory(source, zipPath, new Set());
    const imported = await new SubmissionImportService().import(zipPath, path.join(parent, "storage"));
    const contribution = imported.contributions[0];
    const finished = contribution.events.find((event) => event.event === "terminal_command_finished");
    assert.strictEqual(finished?.data?.exitCode, 1);
    assert.strictEqual(finished?.data?.outputTail, "ZeroDivisionError: division by zero");
    const metrics = new AgencyMetricsService().calculate(contribution, imported.manifest);
    assert.strictEqual(typeof metrics.observableAgency.score, "number");
  });

  it("imports a submission into a selected inspection directory", async () => {
    const parent = await tempDirectory("lat-import-destination-");
    const source = path.join(parent, "project");
    const metadata = path.join(source, ".vsc4education");
    const student = path.join(metadata, "contributions", "student-1");
    await fs.mkdir(student, { recursive: true });
    await fs.writeFile(
      path.join(metadata, "activity-manifest.json"),
      JSON.stringify({
        id: "activity",
        title: "Activity",
        tasks: [{ id: "task", title: "Task" }]
      })
    );
    await fs.writeFile(path.join(student, "events.jsonl"), "");
    const zipPath = path.join(parent, "submission.zip");
    await new ZipService().createFromDirectory(source, zipPath, new Set());
    const destination = path.join(parent, "teacher-inspection");
    const imported = await new SubmissionImportService().importToDirectory(
      zipPath,
      destination
    );
    assert.ok(imported.rootPath.startsWith(destination));
    assert.strictEqual(imported.projectPath, imported.rootPath);
    assert.ok(await fs.stat(path.join(imported.projectPath, ".vsc4education")));
  });
});
