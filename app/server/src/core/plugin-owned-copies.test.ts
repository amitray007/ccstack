import { afterEach, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { PluginComponentRef } from "./plugin-components";
import {
  applyPluginOwnedCopy,
  inspectPluginOwnedCopy,
  listPluginOwnedCopies,
  planPluginOwnedCopy,
  type PluginOwnedCopyInput,
} from "./plugin-owned-copies";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync("/tmp/ccstack-plugin-copy-");
  roots.push(root);
  const userDir = join(root, "user", ".claude");
  const projectDir = join(root, "project");
  const installPath = join(root, "cache", "plugin", "1.0.0");
  mkdirSync(userDir, { recursive: true });
  mkdirSync(join(projectDir, ".claude"), { recursive: true });
  mkdirSync(installPath, { recursive: true });
  return { root, userDir, projectDir, installPath };
}

function component(
  installPath: string,
  kind: "skills" | "commands",
  label: string,
  sourcePath: string,
): PluginComponentRef {
  return {
    key: `component-${kind}-${label}`,
    kind,
    label,
    pluginId: "toolkit@official",
    install: {
      key: "install-key",
      scope: "user",
      installPath,
      version: "1.0.0",
    },
    sourcePath,
    destination: {
      status: "available",
      surface: kind,
      selection: { kind: "path", value: sourcePath },
    },
  };
}

function input(
  fixtureValue: ReturnType<typeof fixture>,
  componentValue: PluginComponentRef,
  scope: "user" | "project" = "user",
): PluginOwnedCopyInput {
  return {
    userDir: fixtureValue.userDir,
    projectDir: fixtureValue.projectDir,
    scope,
    component: componentValue,
  };
}

test("adopts a user skill with resources and preserves the plugin cache byte-for-byte", () => {
  const fx = fixture();
  const source = join(fx.installPath, "skills", "review");
  mkdirSync(join(source, "scripts"), { recursive: true });
  writeFileSync(join(source, "SKILL.md"), "---\nname: review\ndescription: Review code\n---\n# Review\n");
  writeFileSync(join(source, "scripts", "check.sh"), Buffer.from([0, 1, 2, 255]));
  chmodSync(join(source, "scripts", "check.sh"), 0o755);
  const beforeSkill = readFileSync(join(source, "SKILL.md"));
  const beforeResource = readFileSync(join(source, "scripts", "check.sh"));
  const value = input(
    fx,
    component(fx.installPath, "skills", "toolkit:review", join(source, "SKILL.md")),
  );

  const preview = planPluginOwnedCopy(value, "adopt");
  expect(existsSync(preview.newPath)).toBe(false);
  expect(preview.newPath).toBe(join(fx.userDir, "skills", "toolkit:review"));
  const result = applyPluginOwnedCopy(value, "adopt", preview.fingerprint);

  expect(result.status).toBe("applied");
  expect(readFileSync(join(preview.newPath, "SKILL.md"), "utf8")).toContain("name: toolkit:review");
  expect(readFileSync(join(preview.newPath, "scripts", "check.sh"))).toEqual(beforeResource);
  expect(lstatSync(join(preview.newPath, "scripts", "check.sh")).mode & 0o777).toBe(0o755);
  expect(readFileSync(join(source, "SKILL.md"))).toEqual(beforeSkill);
  expect(readFileSync(join(source, "scripts", "check.sh"))).toEqual(beforeResource);
  expect(preview.recordPath.startsWith(join(fx.userDir, ".ccstack"))).toBe(true);
  expect(inspectPluginOwnedCopy(value).state).toBe("clean");
  const records = listPluginOwnedCopies({
    userDir: fx.userDir,
    projectDir: fx.projectDir,
    scope: "user",
    components: [value.component],
  });
  expect(records).toHaveLength(1);
  expect(records[0]?.inspection.state).toBe("clean");
});

test("uses nested command path identity and writes Project data only to the project", () => {
  const fx = fixture();
  const source = join(fx.installPath, "commands", "release.md");
  mkdirSync(join(fx.installPath, "commands"), { recursive: true });
  writeFileSync(source, "# Release\n");
  const value = input(
    fx,
    component(fx.installPath, "commands", "toolkit:release:ship", source),
    "project",
  );

  const preview = planPluginOwnedCopy(value, "adopt");
  expect(preview.newPath).toBe(
    join(fx.projectDir, ".claude", "commands", "toolkit", "release", "ship.md"),
  );
  expect(preview.recordPath.startsWith(join(fx.projectDir, ".ccstack"))).toBe(true);
  expect(applyPluginOwnedCopy(value, "adopt", preview.fingerprint).status).toBe("applied");
  expect(readFileSync(preview.newPath, "utf8")).toBe("# Release\n");
  expect(existsSync(join(fx.userDir, "commands"))).toBe(false);
});

test("materializes an inline manifest command with its declaration metadata", () => {
  const fx = fixture();
  const manifestDir = join(fx.installPath, ".claude-plugin");
  const manifest = join(manifestDir, "plugin.json");
  mkdirSync(manifestDir, { recursive: true });
  writeFileSync(manifest, JSON.stringify({
    name: "toolkit",
    commands: [
      {
        name: "inspect",
        content: "# Inspect\n\nReview $ARGUMENTS.\n",
        description: "Inspect a target",
        "argument-hint": "[target]",
        "allowed-tools": ["Read", "Grep"],
      },
    ],
  }));
  const inline = component(
    fx.installPath,
    "commands",
    "toolkit:inspect",
    manifest,
  );
  inline.destination = {
    status: "unavailable",
    surface: "commands",
    reason: "Inline command",
  };
  const value = input(fx, inline);
  const manifestBefore = readFileSync(manifest);

  const preview = planPluginOwnedCopy(value, "adopt");
  expect(preview.newPath).toBe(join(fx.userDir, "commands", "toolkit", "inspect.md"));
  expect(applyPluginOwnedCopy(value, "adopt", preview.fingerprint).status).toBe("applied");
  const owned = readFileSync(preview.newPath, "utf8");
  expect(owned).toContain("description: Inspect a target");
  expect(owned).toContain("argument-hint: \"[target]\"");
  expect(owned).toContain("- Read");
  expect(owned).toContain("# Inspect");
  expect(readFileSync(manifest)).toEqual(manifestBefore);
  expect(inspectPluginOwnedCopy(value).state).toBe("clean");

  const changed = JSON.parse(readFileSync(manifest, "utf8"));
  changed.commands[0].content = "# Inspect v2\n";
  writeFileSync(manifest, JSON.stringify(changed));
  expect(inspectPluginOwnedCopy(value).state).toBe("upstream-changed");
});

test("adds qualified frontmatter when a plugin skill has none", () => {
  const fx = fixture();
  const source = join(fx.installPath, "skills", "plain");
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, "SKILL.md"), "# Plain\n");
  const value = input(
    fx,
    component(fx.installPath, "skills", "toolkit:plain", join(source, "SKILL.md")),
  );

  const preview = planPluginOwnedCopy(value, "adopt");
  expect(applyPluginOwnedCopy(value, "adopt", preview.fingerprint).status).toBe("applied");

  expect(readFileSync(join(preview.newPath, "SKILL.md"), "utf8")).toBe(
    '---\nname: "toolkit:plain"\n---\n\n# Plain\n',
  );
  expect(readFileSync(join(source, "SKILL.md"), "utf8")).toBe("# Plain\n");
  expect(inspectPluginOwnedCopy(value).state).toBe("clean");
});

test("rejects traversal, source symlinks, and symlinks nested in a skill", () => {
  const fx = fixture();
  const outside = join(fx.root, "outside.md");
  writeFileSync(outside, "# Outside\n");
  const escaped = input(
    fx,
    component(fx.installPath, "commands", "toolkit:outside", outside),
  );
  expect(() => planPluginOwnedCopy(escaped, "adopt")).toThrow("outside");

  const commandLink = join(fx.installPath, "linked.md");
  symlinkSync(outside, commandLink);
  const linked = input(
    fx,
    component(fx.installPath, "commands", "toolkit:linked", commandLink),
  );
  expect(() => planPluginOwnedCopy(linked, "adopt")).toThrow("symlink");

  const skill = join(fx.installPath, "skills", "unsafe");
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, "SKILL.md"), "# Unsafe\n");
  symlinkSync(outside, join(skill, "resource.md"));
  const nested = input(
    fx,
    component(fx.installPath, "skills", "toolkit:unsafe", join(skill, "SKILL.md")),
  );
  expect(() => planPluginOwnedCopy(nested, "adopt")).toThrow("symlink");
});

test("rejects a stale preview when upstream bytes change", () => {
  const fx = fixture();
  const source = join(fx.installPath, "commands", "stale.md");
  mkdirSync(join(fx.installPath, "commands"), { recursive: true });
  writeFileSync(source, "before\n");
  const value = input(fx, component(fx.installPath, "commands", "toolkit:stale", source));
  const preview = planPluginOwnedCopy(value, "adopt");

  writeFileSync(source, "after\n");
  const result = applyPluginOwnedCopy(value, "adopt", preview.fingerprint);

  expect(result.status).toBe("conflict");
  expect(existsSync(preview.newPath)).toBe(false);
});

test("reports drift, resets through review, and removes only the managed copy", () => {
  const fx = fixture();
  const source = join(fx.installPath, "commands", "sync.md");
  mkdirSync(join(fx.installPath, "commands"), { recursive: true });
  writeFileSync(source, "version one\n");
  const value = input(fx, component(fx.installPath, "commands", "toolkit:sync", source));
  const adopt = planPluginOwnedCopy(value, "adopt");
  expect(applyPluginOwnedCopy(value, "adopt", adopt.fingerprint).status).toBe("applied");

  writeFileSync(adopt.newPath, "my edits\n");
  expect(inspectPluginOwnedCopy(value).state).toBe("owned-modified");
  writeFileSync(source, "version two\n");
  expect(inspectPluginOwnedCopy(value).state).toBe("diverged");

  const reset = planPluginOwnedCopy(value, "reset");
  writeFileSync(adopt.newPath, "changed after review\n");
  expect(applyPluginOwnedCopy(value, "reset", reset.fingerprint).status).toBe("conflict");
  const freshReset = planPluginOwnedCopy(value, "reset");
  expect(applyPluginOwnedCopy(value, "reset", freshReset.fingerprint).status).toBe("applied");
  expect(readFileSync(adopt.newPath, "utf8")).toBe("version two\n");
  expect(inspectPluginOwnedCopy(value).state).toBe("clean");

  const remove = planPluginOwnedCopy(value, "remove");
  expect(applyPluginOwnedCopy(value, "remove", remove.fingerprint).status).toBe("applied");
  expect(existsSync(adopt.newPath)).toBe(false);
  expect(existsSync(remove.recordPath)).toBe(false);
  expect(readFileSync(source, "utf8")).toBe("version two\n");
  expect(inspectPluginOwnedCopy(value).state).toBe("unadopted");
});

test("does not remove an unmanaged destination or accept mismatched ownership metadata", () => {
  const fx = fixture();
  const source = join(fx.installPath, "commands", "owned.md");
  mkdirSync(join(fx.installPath, "commands"), { recursive: true });
  writeFileSync(source, "plugin\n");
  const value = input(fx, component(fx.installPath, "commands", "toolkit:owned", source));
  const preview = planPluginOwnedCopy(value, "adopt");
  mkdirSync(join(fx.userDir, "commands", "toolkit"), { recursive: true });
  writeFileSync(preview.newPath, "mine\n");

  expect(() => planPluginOwnedCopy(value, "adopt")).toThrow("unmanaged");
  expect(readFileSync(preview.newPath, "utf8")).toBe("mine\n");
});

test("rejects tampered ownership metadata and omits it from safe enumeration", () => {
  const fx = fixture();
  const source = join(fx.installPath, "commands", "managed.md");
  mkdirSync(join(fx.installPath, "commands"), { recursive: true });
  writeFileSync(source, "plugin\n");
  const value = input(fx, component(fx.installPath, "commands", "toolkit:managed", source));
  const adopt = planPluginOwnedCopy(value, "adopt");
  expect(applyPluginOwnedCopy(value, "adopt", adopt.fingerprint).status).toBe("applied");
  const metadataPath = join(adopt.recordPath, "metadata.json");
  const metadata = JSON.parse(readFileSync(metadataPath, "utf8")) as Record<string, unknown>;
  metadata.ownedPath = join(fx.root, "outside.md");
  writeFileSync(metadataPath, JSON.stringify(metadata));

  expect(() => planPluginOwnedCopy(value, "remove")).toThrow("does not match");
  expect(listPluginOwnedCopies({
    userDir: fx.userDir,
    projectDir: fx.projectDir,
    scope: "user",
    components: [value.component],
  })).toEqual([]);
  expect(existsSync(adopt.newPath)).toBe(true);
});
