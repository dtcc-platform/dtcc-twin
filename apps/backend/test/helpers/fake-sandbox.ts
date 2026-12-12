import { ServiceUnavailableException } from "@nestjs/common";
import type { SandboxClient, SandboxRun } from "../../src/infra/sandbox/sandbox.client.js";

/** One session the fake was asked to start: what was written into it and run in it, and whether it was stopped. */
export type FakeSession = {
  id: string;
  files: Map<string, Buffer>;
  scripts: string[];
  commands: string[];
  stopped: boolean;
};

export type FakeSandbox = {
  client: Pick<SandboxClient, "enabled" | "start" | "writeFile" | "runPython" | "runCommand" | "stop">;
  /** Every session started, oldest first. */
  sessions: FakeSession[];
  /** What the next script prints or fails with; a script with nothing queued prints "ok". */
  next(run: Partial<SandboxRun>): void;
  /** From now on the sandbox cannot be reached, as when it has no credentials. */
  unreachable(): void;
  reset(): void;
};

/** A code sandbox that keeps what it is sent and answers what the test tells it to, behind the sandbox client. */
export function fakeSandbox(): FakeSandbox {
  const sessions: FakeSession[] = [];
  const runs: Partial<SandboxRun>[] = [];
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
      runPython: (id, code) => {
        sessionOf(id).scripts.push(code);
        return Promise.resolve({ stdout: "ok\n", stderr: "", failed: false, ...runs.shift() });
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
