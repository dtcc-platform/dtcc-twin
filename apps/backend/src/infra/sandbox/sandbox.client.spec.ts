import { ServiceUnavailableException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { SandboxClient, toRun } from "./sandbox.client.js";

describe("toRun", () => {
  it("reads what a script printed and how it ended from the interpreter's structured answer", () => {
    expect(
      toRun({
        content: [{ type: "text", text: "9\n" }],
        structuredContent: { stdout: "9\n", stderr: "", exitCode: 0 },
      }),
    ).toEqual({ stdout: "9\n", stderr: "", failed: false });
  });

  it("counts a script that raised as failed, with its error", () => {
    const run = toRun({
      content: [{ type: "text", text: "NameError: name 'boom' is not defined" }],
      structuredContent: { stdout: "", stderr: "NameError: name 'boom' is not defined", exitCode: 1 },
      isError: true,
    });

    expect(run).toEqual({ stdout: "", stderr: "NameError: name 'boom' is not defined", failed: true });
  });

  it("counts a command that exited with a code as failed even when the answer is not marked an error", () => {
    expect(
      toRun({ content: [], structuredContent: { stdout: "", stderr: "no such package", exitCode: 1 } }).failed,
    ).toBe(true);
  });

  it("falls back on the answer's text when it has no structured part", () => {
    expect(toRun({ content: [{ type: "text", text: "done" }] })).toEqual({ stdout: "done", stderr: "", failed: false });
    expect(toRun({ content: [{ type: "text", text: "it broke" }], isError: true })).toEqual({
      stdout: "",
      stderr: "it broke",
      failed: true,
    });
  });
});

describe("SandboxClient", () => {
  it("is switched off unless SANDBOX_ENABLED says so and a region is set, and is then unreachable", async () => {
    const off = new SandboxClient({ get: (name: string) => (name === "AWS_REGION" ? "eu-north-1" : false) } as never);
    const noRegion = new SandboxClient({ get: (name: string) => (name === "AWS_REGION" ? undefined : true) } as never);
    const on = new SandboxClient({ get: (name: string) => (name === "AWS_REGION" ? "eu-north-1" : true) } as never);

    expect(off.enabled).toBe(false);
    expect(noRegion.enabled).toBe(false);
    expect(on.enabled).toBe(true);
    await expect(off.start()).rejects.toThrow(ServiceUnavailableException);
    await expect(off.start()).rejects.toThrow("The code sandbox is not reachable right now");
    // Stopping never throws.
    await expect(off.stop("session-1")).resolves.toBeUndefined();
  });
});
