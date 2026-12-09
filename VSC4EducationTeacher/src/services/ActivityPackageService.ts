import { promises as fs } from "fs";
import * as path from "path";
import { listFiles, writeJson } from "../utils/fs";
import { sha256 } from "../utils/crypto";
import { ActivityValidationService } from "./ActivityValidationService";
import { ZipService } from "./ZipService";
import { EvidenceCryptoService } from "./EvidenceCryptoService";

/** Directory and file names that are never packaged, at any depth. */
const EXCLUDED_NAMES = ["node_modules", ".git", "dist", "out"];

/**
 * Root entries of the authoring project that the student activity ZIP leaves out:
 * teacher-only material, plus the instruction and configuration files of the
 * teacher's own coding agents. The student extension generates its own AGENTS.md,
 * AGENTS.override.md and CLAUDE.md for each student, so the teacher's files would
 * only end up under .vsc4education/, where an agent could still load them.
 */
const STUDENT_PACKAGE_EXCLUDED_ROOT_ENTRIES = [
  "imports",
  "assessment",
  "resources",
  "rubrics",
  "teacher-private",
  "AGENTS.md",
  "AGENTS.override.md",
  "CLAUDE.md",
  "CLAUDE.local.md",
  ".claude",
  ".codex"
];

function isInStudentPackage(relative: string): boolean {
  const segments = relative.split("/");
  return !STUDENT_PACKAGE_EXCLUDED_ROOT_ENTRIES.includes(segments[0]) &&
    !segments.some((segment) => EXCLUDED_NAMES.includes(segment));
}

export class ActivityPackageService {
  constructor(
    private readonly validation = new ActivityValidationService(),
    private readonly zip = new ZipService(),
    private readonly evidence = new EvidenceCryptoService()
  ) {}

  async export(
    activityRoot: string,
    destination: string,
    includeHashes = true
  ): Promise<void> {
    const result = await this.validation.validate(activityRoot);
    if (!result.valid) {
      throw new Error(
        `Activity has validation errors: ${result.errors
          .map((issue) => issue.message)
          .join("; ")}`
      );
    }
    await this.evidence.ensureKeyPair(activityRoot);
    if (includeHashes) {
      const hashes: Record<string, string> = {};
      for (const file of await listFiles(activityRoot)) {
        const relative = path.relative(activityRoot, file).replace(/\\/g, "/");
        if (relative === "signatures/hashes.json" || !isInStudentPackage(relative)) {
          continue;
        }
        hashes[relative] = sha256(await fs.readFile(file));
      }
      await writeJson(path.join(activityRoot, "signatures", "hashes.json"), {
        algorithm: "sha256",
        signed: false,
        files: hashes
      });
    }
    await this.zip.createFromDirectory(
      activityRoot,
      destination,
      new Set(EXCLUDED_NAMES),
      new Set(STUDENT_PACKAGE_EXCLUDED_ROOT_ENTRIES)
    );
  }

  async exportTeacherPackage(
    activityRoot: string,
    destination: string
  ): Promise<void> {
    const result = await this.validation.validate(activityRoot);
    if (!result.valid) {
      throw new Error(
        `Activity has validation errors: ${result.errors
          .map((issue) => issue.message)
          .join("; ")}`
      );
    }
    await this.evidence.ensureKeyPair(activityRoot);
    await this.zip.createFromDirectory(
      activityRoot,
      destination,
      new Set(EXCLUDED_NAMES)
    );
  }
}
