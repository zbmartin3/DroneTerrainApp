import { COMPOSE_WORKSPACE_TOKEN, RUNTIME_BIND_SOURCE, WORKSPACE_ROOT } from "./workspace.mts";

/**
 * Structural audit of pipeline/compose.yaml volume mounts.
 * This is not a general YAML parser. It reads Compose volume lists well enough
 * to tell a bind of runtime/ from a named volume, an anonymous volume, or a
 * bind of other workspace data. It does not modify the file.
 */

export interface ComposeMount {
  readonly type: string;
  readonly source: string | null;
  readonly target: string | null;
}

export interface ComposeAudit {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly mounts: readonly ComposeMount[];
}

function stripComment(line: string): string {
  let quote: "'" | "\"" | null = null;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]!;
    if (quote !== null) {
      if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === "\"") {
      quote = character;
      continue;
    }
    if (character === "#" && (index === 0 || line[index - 1] === " ")) return line.slice(0, index);
  }
  return line;
}

function splitKey(text: string): { key: string; value: string } | null {
  const index = text.indexOf(":");
  if (index === -1) return null;
  const key = text.slice(0, index).trim();
  let value = text.slice(index + 1).trim();
  if (
    (value.startsWith("\"") && value.endsWith("\"")) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  return { key, value };
}

function parseShort(spec: string): { error: string } | { source: string; target: string } {
  if (!spec.includes(":")) return { error: `anonymous volume '${spec}'` };
  const parts = spec.split(":");
  const source = parts[0] ?? "";
  const target = parts[1] ?? "";
  if (source.startsWith("/") || source.startsWith(".")) {
    if (!target.startsWith("/")) return { error: `bind short form has no container path: ${spec}` };
    return { source, target };
  }
  return { error: `named volume '${spec}'` };
}

/** Expand the workspace-root interpolation token to the resolved host path. */
export function expandComposePath(value: string): string {
  return value.split(COMPOSE_WORKSPACE_TOKEN).join(WORKSPACE_ROOT);
}

function bindSourceErrors(source: string | null): string[] {
  if (source === null || source === "") return ["bind mount is missing source"];
  const expanded = expandComposePath(source);
  if (!expanded.startsWith("/")) return [`bind source is not an absolute path: ${source}`];
  const normalized = expanded.replace(/\/+$/, "");
  if (normalized === RUNTIME_BIND_SOURCE) return [];
  if (normalized === WORKSPACE_ROOT || normalized.startsWith(`${WORKSPACE_ROOT}/`)) {
    return [`bind source is workspace data outside runtime/: ${source}`];
  }
  return [];
}

function parseVolumeItems(
  lines: readonly string[],
  start: number,
  volumesIndent: number,
): { mounts: ComposeMount[]; errors: string[]; next: number } {
  const mounts: ComposeMount[] = [];
  const errors: string[] = [];
  let index = start;
  while (index < lines.length) {
    const line = stripComment(lines[index] ?? "").replace(/\s+$/g, "");
    if (line.trim() === "") {
      index += 1;
      continue;
    }
    const indent = line.search(/\S/);
    if (indent <= volumesIndent) break;
    const text = line.trim();
    if (!text.startsWith("- ")) {
      errors.push(`expected a volume list item at line ${index + 1}`);
      index += 1;
      continue;
    }
    const rest = text.slice(2).trim();
    const childIndent = indent;
    index += 1;
    const first = splitKey(rest);
    if (first !== null && first.key === "type") {
      const block: Record<string, string> = { type: first.value };
      while (index < lines.length) {
        const inner = stripComment(lines[index] ?? "").replace(/\s+$/g, "");
        if (inner.trim() === "") {
          index += 1;
          continue;
        }
        const innerIndent = inner.search(/\S/);
        if (innerIndent <= childIndent) break;
        const innerText = inner.trim();
        if (innerText.startsWith("- ")) break;
        const pair = splitKey(innerText);
        if (pair !== null && pair.value !== "" && pair.value !== "|" && pair.value !== ">") {
          block[pair.key] = pair.value;
        }
        index += 1;
      }
      const type = block.type ?? "";
      mounts.push({
        type,
        source: block.source === undefined ? null : expandComposePath(block.source),
        target: block.target === undefined ? null : expandComposePath(block.target),
      });
      if (type !== "bind") errors.push(`volume type '${type || "(missing)"}' is not a bind mount`);
      continue;
    }
    const short = parseShort(rest);
    if ("error" in short) {
      errors.push(short.error);
      mounts.push({ type: "invalid", source: null, target: null });
    } else {
      mounts.push({
        type: "bind",
        source: expandComposePath(short.source),
        target: expandComposePath(short.target),
      });
    }
  }
  return { mounts, errors, next: index };
}

export function auditComposeVolumes(yaml: string): ComposeAudit {
  const lines = yaml.split(/\r?\n/);
  const errors: string[] = [];
  const mounts: ComposeMount[] = [];
  let sawServiceVolumes = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = stripComment(lines[index] ?? "").replace(/\s+$/g, "");
    if (line.trim() === "") continue;
    const indent = line.search(/\S/);
    const text = line.trim();
    const isVolumes = text === "volumes:" || text.startsWith("volumes:");
    if (!isVolumes) continue;
    if (indent === 0) {
      errors.push("top-level volumes: block declares named volumes");
      continue;
    }
    sawServiceVolumes = true;
    const parsed = parseVolumeItems(lines, index + 1, indent);
    mounts.push(...parsed.mounts);
    errors.push(...parsed.errors);
    index = parsed.next - 1;
  }
  if (!sawServiceVolumes) errors.push("no service volumes: block");
  for (const mount of mounts) {
    if (mount.type !== "bind") continue;
    errors.push(...bindSourceErrors(mount.source));
  }
  return { ok: errors.length === 0, errors, mounts };
}
