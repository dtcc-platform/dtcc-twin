import { ServiceUnavailableException } from "@nestjs/common";
import { FileTooLargeError, type SandboxClient, type SandboxRun } from "../../src/infra/sandbox/sandbox.client.js";

/** One session the fake was asked to start: what was written into it and run in it, and whether it was stopped. */
export type FakeSession = {
  id: string;
  files: Map<string, Buffer>;
  /** What scripts wrote to files they left open: on disk only once something flushes them. */
  buffered: Map<string, Buffer>;
  /** The open files that flushing fails for. */
  unflushable: Set<string>;
  scripts: string[];
  commands: string[];
  stopped: boolean;
};

export type FakeSandbox = {
  client: Pick<SandboxClient, "enabled" | "start" | "writeFile" | "readFile" | "runPython" | "runCommand" | "stop">;
  /** Every session started, oldest first. */
  sessions: FakeSession[];
  /**
   * What the next script prints or fails with, and the files it writes into its session; a script with nothing
   * queued prints "ok" and writes nothing. `leavesOpen` are files it wrote to and never closed: the session's
   * Python keeps running, so they stay empty on disk until something flushes them; `flushFails` names those of
   * them that flushing cannot write out.
   */
  next(run: FakeRun): void;
  /** From now on the sandbox cannot be reached, as when it has no credentials. */
  unreachable(): void;
  reset(): void;
};

type FakeRun = Partial<SandboxRun> & {
  writes?: Record<string, string | Buffer>;
  leavesOpen?: Record<string, string | Buffer>;
  /** Files it left open that cannot be flushed: they stay as they are on disk. */
  flushFails?: string[];
};

/** A code sandbox that keeps what it is sent and answers what the test tells it to, behind the sandbox client. */
export function fakeSandbox(): FakeSandbox {
  const sessions: FakeSession[] = [];
  const runs: FakeRun[] = [];
  let down = false;

  function sessionOf(id: string): FakeSession {
    if (down) throw new ServiceUnavailableException("The code sandbox is not reachable right now");
    const session = sessions.find((candidate) => candidate.id === id);
    if (!session || session.stopped)
      throw new ServiceUnavailableException("The code sandbox is not reachable right now");
    return session;
  }

  return {
    client: {
      enabled: true,
      start: () => {
        if (down) return Promise.reject(new ServiceUnavailableException("The code sandbox is not reachable right now"));
        const session = {
          id: `session-${String(sessions.length + 1)}`,
          files: new Map<string, Buffer>(),
          buffered: new Map<string, Buffer>(),
          unflushable: new Set<string>(),
          scripts: [],
          commands: [],
          stopped: false,
        };
        sessions.push(session);
        return Promise.resolve(session.id);
      },
      writeFile: (id, path, content) => {
        sessionOf(id).files.set(path, Buffer.from(content));
        return Promise.resolve();
      },
      readFile: (id, path, maxBytes) => {
        const content = sessionOf(id).files.get(path) ?? null;
        if (content !== null && content.length > maxBytes) return Promise.reject(new FileTooLargeError(path));
        return Promise.resolve(content);
      },
      runPython: (id, code) => {
        const session = sessionOf(id);
        // Flushing puts what open files hold on disk, as it does in the session's Python, and names those it could not.
        let unflushed: string[] = [];
        if (code.includes(".flush()")) {
          unflushed = [...session.buffered.keys()].filter((path) => session.unflushable.has(path));
          for (const [path, content] of session.buffered) {
            if (!session.unflushable.has(path)) session.files.set(path, content);
          }
          session.buffered.clear();
          session.unflushable.clear();
        }
        // The check a call makes of its outputs is answered from the files, as the real one would.
        if (code.includes("os.path.getsize")) {
          const sizes = Object.fromEntries([...session.files].map(([path, content]) => [path, content.length]));
          return Promise.resolve({ stdout: JSON.stringify({ sizes, unflushed }), stderr: "", failed: false });
        }
        session.scripts.push(code);
        const { writes = {}, leavesOpen = {}, flushFails = [], ...run } = runs.shift() ?? {};
        for (const path of flushFails) session.unflushable.add(path);
        for (const [path, content] of Object.entries(writes)) session.files.set(path, Buffer.from(content));
        for (const [path, content] of Object.entries(leavesOpen)) {
          session.files.set(path, Buffer.alloc(0));
          session.buffered.set(path, Buffer.from(content));
        }
        return Promise.resolve({ stdout: "ok\n", stderr: "", failed: false, ...run });
      },
      runCommand: (id, command) => {
        sessionOf(id).commands.push(command);
        return Promise.resolve({ stdout: "", stderr: "", failed: false });
      },
      stop: (id) => {
        const session = sessions.find((candidate) => candidate.id === id);
        if (session) session.stopped = true;
        return Promise.resolve();
      },
    },
    sessions,
    next: (run) => {
      runs.push(run);
    },
    unreachable: () => {
      down = true;
    },
    reset: () => {
      sessions.length = 0;
      runs.length = 0;
      down = false;
    },
  };
}
