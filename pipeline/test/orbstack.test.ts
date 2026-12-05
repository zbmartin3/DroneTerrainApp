import assert from "node:assert/strict";
import test from "node:test";

import { CommandError, runCommand, type CommandRunner } from "../src/command.ts";
import { OrbStackError } from "../src/errors.ts";
import { ensureOrbStack, type EnsureOrbStackControl } from "../src/lifecycle.ts";

function stoppedStatus(): CommandError {
  return new CommandError("orb status failed", {
    stdout: "Stopped\n",
    stderr: "",
    exitCode: 1,
    spawnCode: null,
  });
}

function missingOrb(): CommandError {
  return new CommandError("spawn orb ENOENT", {
    stdout: "",
    stderr: "",
    exitCode: null,
    spawnCode: "ENOENT",
  });
}

function scripted(status: () => Promise<{ stdout: string; stderr: string }>): {
  calls: string[];
  control: EnsureOrbStackControl;
} {
  const calls: string[] = [];
  const run: CommandRunner = async (command, args) => {
    calls.push(`${command} ${args.join(" ")}`);
    if (command === "orb" && args[0] === "status") return status();
    return { stdout: "", stderr: "" };
  };
  return { calls, control: { runCommand: run, socketExists: () => true } };
}

test("Running exit 0 does not start OrbStack", async () => {
  const { calls, control } = scripted(async () => ({ stdout: "Running\n", stderr: "" }));
  await ensureOrbStack(5_000, control);
  assert.deepEqual(calls, ["orb status", "docker info"]);
});

test("Stopped exit 1 starts OrbStack", async () => {
  const { calls, control } = scripted(async () => {
    throw stoppedStatus();
  });
  await ensureOrbStack(5_000, control);
  assert.deepEqual(calls, ["orb status", "orb start", "docker info"]);
});

test("a missing orb binary is an OrbStackError and does not start", async () => {
  const { calls, control } = scripted(async () => {
    throw missingOrb();
  });
  await assert.rejects(
    ensureOrbStack(5_000, control),
    (error: unknown) => {
      assert.ok(error instanceof OrbStackError);
      assert.equal(error.code, "orbstack");
      assert.equal(error.message, "orb status failed");
      assert.ok(error.cause instanceof CommandError);
      assert.equal(error.cause.spawnCode, "ENOENT");
      return true;
    },
  );
  assert.deepEqual(calls, ["orb status"]);
});

test("runCommand keeps stdout when the process exits non-zero", async () => {
  await assert.rejects(
    runCommand("sh", ["-c", "echo Stopped; exit 1"]),
    (error: unknown) => {
      assert.ok(error instanceof CommandError);
      assert.equal(error.exitCode, 1);
      assert.equal(error.spawnCode, null);
      assert.match(error.stdout, /Stopped/);
      return true;
    },
  );
});

test("runCommand reports ENOENT when the binary cannot be spawned", async () => {
  await assert.rejects(
    runCommand("orb-does-not-exist-m2", ["status"]),
    (error: unknown) => {
      assert.ok(error instanceof CommandError);
      assert.equal(error.exitCode, null);
      assert.equal(error.spawnCode, "ENOENT");
      return true;
    },
  );
});
