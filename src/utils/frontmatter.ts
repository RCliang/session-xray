export interface FrontmatterResult {
  name?: string;
  description?: string;
  body: string;
}

/**
 * Lightweight zero-dependency YAML frontmatter parser for SKILL.md files.
 * Supports single-line values, quoted strings, and folded/literal multiline blocks (> / |).
 */
export function parseFrontmatter(content: string): FrontmatterResult {
  const normalized = content.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { body: normalized };
  }

  const endIdx = normalized.indexOf('\n---', 4);
  if (endIdx === -1) {
    return { body: normalized };
  }

  const header = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 4).trimStart();
  const lines = header.split('\n');

  const data: Record<string, string> = {};
  let currentKey: string | null = null;
  let multilineBuffer: string[] = [];

  const flushMultiline = () => {
    if (currentKey && multilineBuffer.length > 0) {
      data[currentKey] = multilineBuffer.join(' ').trim();
    }
    currentKey = null;
    multilineBuffer = [];
  };

  for (const line of lines) {
    if (currentKey && (/^\s+/.test(line) || line.trim() === '')) {
      multilineBuffer.push(line.trim());
      continue;
    } else if (currentKey) {
      flushMultiline();
    }

    const match = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
    if (!match) continue;

    const [, key, rawValue] = match;
    const trimmed = rawValue.trim();

    if (trimmed === '>' || trimmed === '|' || trimmed === '>-' || trimmed === '|-') {
      currentKey = key;
      multilineBuffer = [];
    } else {
      data[key] = stripQuotes(trimmed);
    }
  }
  flushMultiline();

  return {
    name: data.name,
    description: data.description,
    body,
  };
}

function stripQuotes(val: string): string {
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    return val.slice(1, -1);
  }
  return val;
}
