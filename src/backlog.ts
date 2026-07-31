export function markdownToBacklog(markdown: string): string {
  const normalized = markdown.replace(/\r\n?/g, '\n');
  const hasFinalNewline = normalized.endsWith('\n');
  const lines = normalized.split('\n');
  const output: string[] = [];
  const listIndents: number[] = [];
  let fenceMarker: string | undefined;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];

    if (fenceMarker) {
      if (isFenceClosing(line, fenceMarker)) {
        output.push('{/code}');
        fenceMarker = undefined;
      } else {
        output.push(line);
      }
      continue;
    }

    const fence = line.match(/^ {0,3}(`{3,}|~{3,})\s*([^`]*)$/);
    if (fence) {
      fenceMarker = fence[1];
      const language = normalizeCodeLanguage(fence[2]);
      output.push(language ? `{code:${language}}` : '{code}');
      listIndents.length = 0;
      continue;
    }

    if (index + 1 < lines.length && isMarkdownTableHeader(line, lines[index + 1])) {
      output.push(convertTableRow(line, true));
      index++;
      listIndents.length = 0;
      continue;
    }

    if (/^\s*\|.*\|\s*$/.test(line)) {
      output.push(convertTableRow(line, false));
      listIndents.length = 0;
      continue;
    }

    if (index + 1 < lines.length && line.trim() && /^ {0,3}(=+|-+)\s*$/.test(lines[index + 1])) {
      const level = lines[index + 1].trim().startsWith('=') ? 1 : 2;
      output.push(`${'*'.repeat(level)} ${convertInline(line.trim())}`);
      index++;
      listIndents.length = 0;
      continue;
    }

    const heading = line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/);
    if (heading) {
      output.push(`${'*'.repeat(heading[1].length)} ${convertInline(heading[2])}`);
      listIndents.length = 0;
      continue;
    }

    const listItem = line.match(/^([ \t]*)([-+*]|\d+[.)])[ \t]+(.*)$/);
    if (listItem) {
      const depth = updateListDepth(listIndents, indentationWidth(listItem[1]));
      const marker = /^\d/.test(listItem[2]) ? '+' : '-';
      output.push(`${marker.repeat(depth)} ${convertInline(listItem[3])}`);
      continue;
    }

    const quote = line.match(/^(\s*>+\s?)(.*)$/);
    if (quote) {
      output.push(`${quote[1]}${convertInline(quote[2])}`);
      listIndents.length = 0;
      continue;
    }

    if (line.trim()) {
      listIndents.length = 0;
    }
    output.push(convertInline(line));
  }

  if (fenceMarker) {
    output.push('{/code}');
  }

  const converted = output.join('\n');
  return hasFinalNewline && !converted.endsWith('\n') ? `${converted}\n` : converted;
}

function isFenceClosing(line: string, marker: string): boolean {
  const value = line.trim();
  return value.length >= marker.length && Array.from(value).every((character) => character === marker[0]);
}

function normalizeCodeLanguage(language: string): string {
  const value = language.trim().split(/\s+/, 1)[0]?.toLowerCase() ?? '';
  const aliases: Record<string, string> = {
    'c#': 'cs',
    csharp: 'cs',
  };
  const normalized = aliases[value] ?? value;
  return normalized === 'java' || normalized === 'cs' ? normalized : '';
}

function isMarkdownTableHeader(header: string, separator: string): boolean {
  if (!/^\s*\|.*\|\s*$/.test(header) || !separator.includes('|')) {
    return false;
  }

  const cells = splitTableRow(separator);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.trim()));
}

function convertTableRow(line: string, header: boolean): string {
  const cells = splitTableRow(line).map((cell) => convertInline(cell.trim()));
  return `| ${cells.join(' | ')} |${header ? 'h' : ''}`;
}

function splitTableRow(line: string): string[] {
  const value = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let cell = '';

  for (let index = 0; index < value.length; index++) {
    const character = value[index];
    if (character === '\\' && value[index + 1] === '|') {
      cell += '\\|';
      index++;
    } else if (character === '|') {
      cells.push(cell);
      cell = '';
    } else {
      cell += character;
    }
  }

  cells.push(cell);
  return cells;
}

function indentationWidth(indentation: string): number {
  return Array.from(indentation).reduce((width, character) => width + (character === '\t' ? 4 : 1), 0);
}

function updateListDepth(indents: number[], indentation: number): number {
  if (!indents.length) {
    indents.push(indentation);
    return 1;
  }

  if (indentation > indents[indents.length - 1]) {
    indents.push(indentation);
  } else {
    while (indents.length > 1 && indentation < indents[indents.length - 1]) {
      indents.pop();
    }

    if (indentation !== indents[indents.length - 1]) {
      indents[indents.length - 1] = indentation;
    }
  }

  return indents.length;
}

function convertInline(text: string): string {
  const tokens: string[] = [];
  const keep = (value: string): string => {
    const token = `\u0000${tokens.length}\u0000`;
    tokens.push(value);
    return token;
  };

  let value = text;
  value = value.replace(/`([^`\n]+)`/g, (_match, code: string) => keep(`{code}${code}{/code}`));
  value = value.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_match, label: string, url: string) =>
    keep(`[[${label || url}>${url}]]`),
  );
  value = value.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label: string, url: string) =>
    keep(`[[${convertInline(label)}>${url}]]`),
  );
  value = value.replace(/<(https?:\/\/[^>]+)>/g, (_match, url: string) => keep(`[[${url}]]`));
  value = value.replace(/<br\s*\/?>/gi, '&br;');
  value = value.replace(/\*\*\*([^*\n]+)\*\*\*/g, "'''''$1'''''");
  value = value.replace(/___([^_\n]+)___/g, "'''''$1'''''");
  value = value.replace(/\*\*([^*\n]+)\*\*/g, "''$1''");
  value = value.replace(/__([^_\n]+)__/g, "''$1''");
  value = value.replace(/~~([^~\n]+)~~/g, '%%$1%%');
  value = value.replace(/\*([^*\n]+)\*/g, "'''$1'''");
  value = value.replace(/_([^_\n]+)_/g, "'''$1'''");
  value = value.replace(/\u0000(\d+)\u0000/g, (_match, index: string) => tokens[Number(index)]);
  return value;
}
