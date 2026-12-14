import { ServiceUnavailableException } from "@nestjs/common";
import { FileTooLargeError, type SandboxClient, type SandboxRun } from "../../src/infra/sandbox/sandbox.client.js";

/** One session the fake was asked to start: what was written into it and run in it, and whether it was stopped. */
export type FakeSession = {
  id: string;
  files: Map<string, Buffer>;
  /** What each `python <file>` command ran: the file's content. */
  scripts: string[];
  /** Every other command. */
  commands: string[];
  stopped: boolean;
};

export type FakeSandbox = {
  client: Pick<SandboxClient, "enabled" | "start" | "writeFile" | "readFile" | "runCommand" | "stop">;
  /** Every session started, oldest first. */
  sessions: FakeSession[];
  /**
   * What the next script run with `python <file>` outputs or fails with, and the files it writes into its session;
   * a script with nothing queued outputs "ok" and writes nothing. Its files are whole once it has run, as a
   * process's are once it exits.
   */
  next(run: FakeRun): void;
  /** From now on the sandbox cannot be reached, as when it has no credentials. */
  unreachable(): void;
  reset(): void;
};

type FakeRun = Partial<SandboxRun> & { writes?: Record<string, string | Buffer> };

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
      runCommand: (id, command) => {
        const session = sessionOf(id);
        const file = /^python (\S+)$/.exec(command)?.[1];
        if (file === undefined) {
          session.commands.push(command);
          return Promise.resolve({ output: "", failed: false });
        }
        const script = session.files.get(file);
        if (script === undefined) {
          return Promise.resolve({ output: `python: can't open file '${file}'\n`, failed: true });
        }
        session.scripts.push(script.toString("utf8"));
        const { writes = {}, ...run } = runs.shift() ?? {};
        for (const [path, content] of Object.entries(writes)) session.files.set(path, Buffer.from(content));
        return Promise.resolve({ output: "ok\n", failed: false, ...run });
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
