/**
 * pty-session.ts
 * ------------------------------------------------------------------------
 * PTY-backed command execution for bash mode v2 (plan U3, KTD2).
 *
 * Wraps `script(1)` (util-linux) to allocate a real PTY per command, so
 * stdin-reading programs work and SGR color survives into the transcript.
 * The ANSI filter keeps only SGR sequences (plus plain text); OSC, DCS,
 * cursor-positioning CSI and C0 control noise are stripped — a transcript
 * must never relay terminal-control escapes back into the host terminal.
 *
 * When `script` is unavailable, the session degrades per command to plain
 * pipe execution (v1 behavior, no color). SIGWINCH/resize forwarding is a
 * known `script(1)` ceiling — swap for node-pty only if that bites
 * (ponytail: revisit on real demand, not speculatively).
 * ------------------------------------------------------------------------
 */

import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { randomBytes } from "node:crypto";
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";

const MAX_PENDING_LINE_BYTES = 64 * 1024;
const MAX_ESCAPE_TAIL_CHARS = 4096;
const TRUNCATED_LINE_NOTICE = "[wishcraft] output line truncated; keeping tail";

/**
 * Restricts a string to its trailing UTF-8 bytes without splitting a multibyte character.
 *
 * @param value - The string to restrict
 * @param maxBytes - The maximum number of UTF-8 bytes to retain
 * @returns The UTF-8-safe trailing portion of `value`
 */
function utf8Tail(value: string, maxBytes: number): string {
  if (maxBytes <= 0) return "";
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length <= maxBytes) return value;
  let start = bytes.length - maxBytes;
  while (start < bytes.length && (bytes[start]! & 0xc0) === 0x80) start += 1;
  return bytes.subarray(start).toString("utf8");
}

/**
 * Limits a partial terminal escape sequence to the configured character bound while preserving its introducer.
 *
 * @param value - The partial escape sequence to limit
 * @returns The original value or a bounded value with its escape introducer preserved
 */
function boundedEscapeTail(value: string): string {
  if (value.length <= MAX_ESCAPE_TAIL_CHARS) return value;
  const prefixLength = value.startsWith("\x1b") && value.length > 1 ? 2 : 1;
  return value.slice(0, prefixLength) + value.slice(-(MAX_ESCAPE_TAIL_CHARS - prefixLength));
}

/**
 * Fresh per-command completion delimiter. The wrapper prints it after the
 * sourced script ends; because it is unpredictable, a command cannot forge
 * it mid-stream and settle the run early (which would let a later
 * runCommand replace `this.child` and orphan the still-running process
 * group).
 */
function makeDoneDelimiter(): string {
  return `__PI_DONE__${randomBytes(8).toString("hex")}`;
}

export interface PtyFilterOptions {
  /** Keep SGR color sequences; false strips them too (plain-text mode). */
  color: boolean;
}

export interface PtyRunResult {
  exitCode: number;
  cwd: string;
}

export interface PtyShellSessionOptions {
  cwd: string;
  /** Emit filtered output lines as they arrive. */
  onOutput: (line: string) => void;
  onStateChange: () => void;
  /** Keep SGR colors (PTY mode default capability). Default true. */
  color?: boolean;
  /** Override for the `script` availability probe (tests). */
  scriptAvailable?: () => boolean;
  /** Override user shell path (tests). */
  shellPath?: string;
}

/**
 * Filter raw PTY output. Keeps text, newlines, tabs, and (optionally) SGR
 * escapes. Strips OSC/DCS sequences, non-SGR CSI sequences, and C0 control
 * noise including the CR of CRLF pairs.
 */
export function filterPtyOutput(chunk: string, options: PtyFilterOptions): string {
  let out = chunk;

  // OSC sequences: ESC ] ... (BEL or ST)
  out = out.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "");
  // DCS/SOS/PM/APC sequences: ESC P ... ST
  out = out.replace(/\x1b[P^_][^\x07\x1b]*(?:\x07|\x1b\\)/g, "");

  if (options.color) {
    // Protect SGR sequences behind Private Use Area sentinels so the C0
    // strip below cannot eat their ESC introducers, strip every other CSI.
    const kept: string[] = [];
    out = out.replace(/\x1b\[[0-9;]*m/g, (m) => {
      kept.push(m);
      return `\uE000${kept.length - 1}\uE001`;
    });
    out = out.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");
    // C0 noise: drop everything except \n and \t; \r is dropped (CRLF -> LF).
    out = out.replace(/[\x00-\x09\x0b-\x1f\x7f]/g, (c) => (c === "\t" ? c : ""));
    out = out.replace(/\uE000(\d+)\uE001/g, (_, i: string) => kept[Number.parseInt(i, 10)] ?? "");
    return out;
  }

  // Strip all CSI including SGR.
  out = out.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");
  // C0 noise: drop everything except \n and \t; \r is dropped (CRLF -> LF).
  out = out.replace(/[\x00-\x09\x0b-\x1f\x7f]/g, (c) => (c === "\t" ? c : ""));
  return out;
}

function quoteShellArg(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function getCloseExitCode(code: number | null, signal: NodeJS.Signals | null): number {
  if (typeof code === "number") return code;
  if (signal === "SIGINT") return 130;
  if (signal === "SIGTERM") return 143;
  if (signal === "SIGKILL") return 137;
  return 1;
}

function buildWrapper(shellName: string, cwd: string, file: string, done: string): string {
  const quotedCwd = quoteShellArg(cwd);
  const quotedFile = quoteShellArg(file);
  if (shellName.includes("fish")) {
    return `cd ${quotedCwd}; and source ${quotedFile}; printf '\\n${done}:%s:%s\\n' $status $PWD`;
  }
  return `cd ${quotedCwd} && . ${quotedFile}; printf '\\n${done}:%s:%s\\n' "$?" "$PWD"`;
}

interface RunningCommand {
  id: number;
  /** This command's completion delimiter; only its own wrapper prints it. */
  done: string;
  buffer: string;
  /** Trailing partial escape sequence carried across chunks. */
  escapeTail: string;
  /** Wrapper result observed on stdout; publication waits for child close. */
  pendingResult: PtyRunResult | null;
  /** Emit at most one notice when a single output line exceeds the pending cap. */
  lineTruncated: boolean;
  resolve: (result: PtyRunResult) => void;
  settled: boolean;
}

export class PtyShellSession {
  private readonly startCwd: string;
  private readonly onOutput: (line: string) => void;
  private readonly onStateChange: () => void;
  private readonly color: boolean;
  private readonly scriptProbe: () => boolean;
  private readonly shellPath: string;
  private readonly shellName: string;
  private readonly tempDir = mkdtempSync(join(tmpdir(), "wishcraft-pty-"));
  private child: ChildProcessWithoutNullStreams | null = null;
  private commandCounter = 0;
  private running: RunningCommand | null = null;
  private disposed = false;
  private interrupted = false;

  state: { running: boolean; cwd: string; lastExitCode: number | null; mode: "pty" | "pipe" };

  constructor(options: PtyShellSessionOptions) {
    this.startCwd = options.cwd;
    this.onOutput = options.onOutput;
    this.onStateChange = options.onStateChange;
    this.color = options.color ?? true;
    this.scriptProbe = options.scriptAvailable ?? (() => defaultScriptAvailable());
    this.shellPath = options.shellPath ?? process.env["SHELL"] ?? "/bin/sh";
    this.shellName = basename(this.shellPath).toLowerCase();
    this.state = {
      running: false,
      cwd: options.cwd,
      lastExitCode: null,
      mode: this.scriptProbe() ? "pty" : "pipe",
    };
  }

  childPid(): number | null {
    return this.child?.pid ?? null;
  }

  async runCommand(command: string): Promise<PtyRunResult> {
    if (this.disposed) throw new Error("Session disposed");
    if (this.state.running) throw new Error("Command already running");

    const id = ++this.commandCounter;
    const extension = this.shellName.includes("fish") ? "fish" : "sh";
    const file = join(this.tempDir, `cmd-${id}.${extension}`);
    writeFileSync(file, command.endsWith("\n") ? command : `${command}\n`, "utf8");

    const done = makeDoneDelimiter();
    const wrapper = buildWrapper(this.shellName, this.state.cwd, file, done);
    const usePty = this.scriptProbe();

    return new Promise<PtyRunResult>((resolve) => {
      const running: RunningCommand = {
        id,
        done,
        buffer: "",
        escapeTail: "",
        pendingResult: null,
        lineTruncated: false,
        resolve: (result) => {
          if (running.settled) return;
          running.settled = true;
          this.state.running = false;
          this.state.lastExitCode = result.exitCode;
          this.state.cwd = result.cwd;
          this.running = null;
          this.onStateChange();
          rmSync(file, { force: true });
          resolve(result);
        },
        settled: false,
      };
      this.running = running;
      this.state.running = true;
      this.state.mode = usePty ? "pty" : "pipe";
      this.interrupted = false;
      this.onStateChange();

      const child = usePty
        ? spawn("script", ["-qec", wrapper, "/dev/null"], {
            cwd: this.state.cwd,
            env: { ...process.env, SHELL: this.shellPath },
            stdio: ["pipe", "pipe", "pipe"],
            detached: true,
          })
        : spawn(this.shellPath, ["-c", buildWrapper(this.shellName, this.state.cwd, file, done)], {
            cwd: this.state.cwd,
            env: process.env,
            stdio: ["pipe", "pipe", "pipe"],
            detached: true,
          });

      this.child = child as ChildProcessWithoutNullStreams;
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdin.on("error", () => {
        // EPIPE after the child exits: input loss at teardown is expected.
        // Without this listener a keystroke racing the exit would raise an
        // unhandled error on the stdin stream and take down the host.
      });
      child.stdout.on("data", (chunk: string) => this.handleChunk(String(chunk)));
      child.stderr.on("data", (chunk: string) => this.handleChunk(String(chunk)));
      child.on("error", (error) => {
        // spawn itself failed (script removed between probe and spawn, dead
        // SHELL path): surface the reason, but do not publish completion until
        // the matching child emits close. That preserves strict child ownership.
        console.warn(
          "[wishcraft] spawn failed:",
          error instanceof Error ? error.message : String(error),
        );
        if (usePty) {
          _resetScriptAvailableForTests();
        }
        running.pendingResult = { exitCode: 1, cwd: this.state.cwd };
      });
      child.on("close", (code, signal) => {
        if (this.child === child) {
          this.child = null;
        }
        // Completion is published only after this exact child closes, so a
        // later run cannot have its child reference cleared by this callback.
        if (this.interrupted) {
          running.resolve({ exitCode: 130, cwd: this.state.cwd });
          return;
        }
        running.resolve(
          running.pendingResult ?? {
            exitCode: getCloseExitCode(code, signal),
            cwd: this.state.cwd,
          },
        );
      });
    });
  }

  writeStdin(data: string): void {
    if (this.child == null || this.child.stdin.destroyed) return;
    this.child.stdin.write(data);
  }

  interrupt(): void {
    if (!this.child || !this.state.running) return;
    this.interrupted = true;
    this.signalGroup("SIGINT");
  }

  dispose(): void {
    this.disposed = true;
    if (this.child) {
      this.signalGroup("SIGKILL");
      this.child = null;
    }
    this.running = null;
    this.state.running = false;
    rmSync(this.tempDir, { recursive: true, force: true });
  }

  private signalGroup(signal: NodeJS.Signals): void {
    const pid = this.child?.pid;
    if (typeof pid !== "number") return;
    try {
      process.kill(-pid, signal);
    } catch {
      try {
        this.child?.kill(signal);
      } catch {
        // Process group and direct kill both failed: nothing left to signal.
      }
    }
  }

  private handleChunk(chunk: string): void {
    const running = this.running;
    if (!running || running.settled) return;

    const merged = running.escapeTail + chunk;
    running.escapeTail = "";

    // Carry a trailing partial escape (unterminated CSI/OSC/DCS, or a bare
    // ESC byte) to the next chunk so split sequences cannot leak their
    // introducer into output — a lone ESC followed by e.g. "[31m" on the
    // next chunk must filter as one SGR, not render as plain text.
    let work = merged;
    const partial = /(?:\x1b(?:\[[0-9;?]*[ -/]*|\][^\x07\x1b]*|[P^_][^\x07\x1b]*))$|\x1b$/.exec(work);
    if (partial) {
      const rawTail = partial[0];
      running.escapeTail = boundedEscapeTail(rawTail);
      work = work.slice(0, work.length - rawTail.length);
    }

    const color = this.color && this.state.mode === "pty";
    const filtered = filterPtyOutput(work, { color });

    running.buffer += filtered;
    const parts = running.buffer.split("\n");
    const remainder = parts.pop() ?? "";
    const boundedRemainder = utf8Tail(remainder, MAX_PENDING_LINE_BYTES);
    if (boundedRemainder !== remainder && !running.lineTruncated) {
      running.lineTruncated = true;
      this.onOutput(TRUNCATED_LINE_NOTICE);
    }
    running.buffer = boundedRemainder;

    for (const rawLine of parts) {
      const line = rawLine.replace(/\r$/, "");
      if (line.startsWith(`${running.done}:`)) {
        const rest = line.slice(running.done.length + 1);
        // exit code may not contain ':'; cwd may (rare) — split on first two only.
        const firstColon = rest.indexOf(":");
        if (firstColon !== -1) {
          const exitCode = Number.parseInt(rest.slice(0, firstColon), 10);
          const cwd = rest.slice(firstColon + 1);
          running.pendingResult = {
            exitCode: Number.isFinite(exitCode) ? exitCode : 1,
            cwd: cwd || this.state.cwd,
          };
          return;
        }
        continue;
      }
      if (line.trim().length > 0) {
        this.onOutput(line);
      }
    }
  }
}

let scriptAvailableCache: boolean | null = null;

/**
 * Is `script(1)` on PATH?
 *
 * `CI_REQUIRE_PTY=1` turns a missing `script(1)` into a thrown error instead of a
 * silent degrade: a lane that promises to exercise the PTY path would otherwise
 * pass while testing the pipe fallback, which is the failure mode this flag
 * exists for (bash mode's forward-mode and SGR paths are only covered under a
 * real PTY).
 */
export function defaultScriptAvailable(): boolean {
  if (scriptAvailableCache === null) {
    try {
      const probe = spawnSync("script", ["--version"], { stdio: "ignore" });
      scriptAvailableCache = probe.status === 0;
    } catch {
      scriptAvailableCache = false;
    }
    if (scriptAvailableCache === false && process.env["CI_REQUIRE_PTY"] === "1") {
      throw new Error(
        "CI_REQUIRE_PTY=1 but script(1) is not available: the PTY transport cannot be exercised on this runner.",
      );
    }
  }
  return scriptAvailableCache;
}

export function _resetScriptAvailableForTests(): void {
  scriptAvailableCache = null;
}
