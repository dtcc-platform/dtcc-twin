import { ServiceUnavailableException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { SandboxClient, toRun } from "./sandbox.client.js";

describe("toRun", () => {
  it("reads what a process printed and how it ended from the interpreter's structured answer", () => {
    expect(
      toRun({
        content: [{ type: "text", text: "9\r\n" }],
        structuredContent: { stdout: "9\r\n", stderr: "", exitCode: 0 },
      }),
    ).toEqual({ output: "9\n", failed: false });
  });

  it("counts a process that raised as failed, with what it printed before and its traceback", () => {
    // As the sandbox answers it: everything the failed process wrote is in stderr, and stdout is empty.
    const stderr = "before\r\nTraceback (most recent call last):\r\nNameError: name 'boom' is not defined\r\n";
    const run = toRun({
      content: [{ type: "text", text: stderr }],
      structuredContent: { stdout: "", stderr, exitCode: 1 },
      isError: true,
    });

    expect(run).toEqual({
      output: "before\nTraceback (most recent call last):\nNameError: name 'boom' is not defined\n",
      failed: true,
    });
  });

  it("gives what a process wrote to standard error after what it printed, as one output", () => {
    const structuredContent = { stdout: "3\r\n", stderr: "UserWarning: old\r\n", exitCode: 0 };

    expect(toRun({ content: [], structuredContent })).toEqual({ output: "3\nUserWarning: old\n", failed: false });
  });

  it("counts a command that exited with a code as failed even when the answer is not marked an error", () => {
    expect(
      toRun({ content: [], structuredContent: { stdout: "", stderr: "no such package", exitCode: 3 } }).failed,
    ).toBe(true);
  });

  it("falls back on the answer's text when it has no structured part", () => {
    expect(toRun({ content: [{ type: "text", text: "done" }] })).toEqual({ output: "done", failed: false });
    expect(toRun({ content: [{ type: "text", text: "it broke" }], isError: true })).toEqual({
      output: "it broke",
      failed: true,
    });
  });
});

describe("SandboxClient", () => {
  it("signs with the key it is given and nothing else, a session token included", async () => {
    const key = { AWS_REGION: "eu-north-1", SANDBOX_ACCESS_KEY_ID: "AKIAEXAMPLE", SANDBOX_SECRET_ACCESS_KEY: "secret" };
    const signsAs = (env: Record<string, string>) => {
      const sandbox = new SandboxClient({ get: (name: string) => env[name] } as never);
      // The SDK's own client: what it would sign a request with.
      const { client } = sandbox as unknown as {
        client: { config: { credentials: () => Promise<{ sessionToken?: string }> } };
      };
      return client.config.credentials();
    };
    // A profile in the environment is what the SDK's own lookup would prefer to the key.
    vi.stubEnv("AWS_PROFILE", "someone-elses-login");

    expect(await signsAs(key)).toMatchObject({ accessKeyId: "AKIAEXAMPLE", secretAccessKey: "secret" });
    expect((await signsAs(key)).sessionToken).toBeUndefined();
    expect(await signsAs({ ...key, SANDBOX_SESSION_TOKEN: "temporary" })).toMatchObject({
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "secret",
      sessionToken: "temporary",
    });
    vi.unstubAllEnvs();
  });

  it("is on only with a region and both halves of an access key, and is otherwise unreachable", async () => {
    const all = { AWS_REGION: "eu-north-1", SANDBOX_ACCESS_KEY_ID: "AKIAEXAMPLE", SANDBOX_SECRET_ACCESS_KEY: "secret" };
    const client = (env: Record<string, string>) => new SandboxClient({ get: (name: string) => env[name] } as never);
    const { AWS_REGION, SANDBOX_ACCESS_KEY_ID, SANDBOX_SECRET_ACCESS_KEY } = all;
    const off = client({ AWS_REGION });

    expect(off.enabled).toBe(false);
    // Half a key is no key: nothing else that could sign a request is looked for.
    expect(client({ AWS_REGION, SANDBOX_ACCESS_KEY_ID }).enabled).toBe(false);
    expect(client({ AWS_REGION, SANDBOX_SECRET_ACCESS_KEY }).enabled).toBe(false);
    expect(client({ SANDBOX_ACCESS_KEY_ID, SANDBOX_SECRET_ACCESS_KEY }).enabled).toBe(false);
    expect(client(all).enabled).toBe(true);
    await expect(off.start()).rejects.toThrow(ServiceUnavailableException);
    await expect(off.start()).rejects.toThrow("The code sandbox is not reachable right now");
    // Stopping never throws.
    await expect(off.stop("session-1")).resolves.toBeUndefined();
  });
});
