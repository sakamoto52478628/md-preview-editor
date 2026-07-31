import * as vscode from 'vscode';
import { markdownToBacklog } from './backlog';

const viewType = 'memoMarkdown.previewEditor';

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(viewType, new MarkdownPreviewEditorProvider(), {
      webviewOptions: {
        retainContextWhenHidden: true,
      },
      supportsMultipleEditorsPerDocument: false,
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('memoMarkdown.openAsPreviewEditor', async (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.activeTextEditor?.document.uri;
      if (!target) {
        vscode.window.showWarningMessage('Open a Markdown file first.');
        return;
      }

      await vscode.commands.executeCommand('vscode.openWith', target, viewType);
    }),
  );
}

class MarkdownPreviewEditorProvider implements vscode.CustomTextEditorProvider {
  public async resolveCustomTextEditor(
    document: vscode.TextDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken,
  ): Promise<void> {
    webviewPanel.webview.options = {
      enableScripts: true,
    };

    webviewPanel.webview.html = this.getHtml(webviewPanel.webview, document);

    const updateWebview = () => {
      webviewPanel.webview.postMessage({
        type: 'update',
        text: document.getText(),
      });
    };

    const replaceDocumentText = async (text: string) => {
      const editor = new vscode.WorkspaceEdit();
      const fullRange = new vscode.Range(
        document.positionAt(0),
        document.positionAt(document.getText().length),
      );
      editor.replace(document.uri, fullRange, text);
      await vscode.workspace.applyEdit(editor);
    };

    const changeSubscription = vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.toString() === document.uri.toString()) {
        updateWebview();
      }
    });

    webviewPanel.onDidDispose(() => {
      changeSubscription.dispose();
    });

    webviewPanel.webview.onDidReceiveMessage(async (message) => {
      if (message.type === 'save') {
        await document.save();
        return;
      }

      if (message.type === 'refresh') {
        try {
          const bytes = await vscode.workspace.fs.readFile(document.uri);
          const savedText = new TextDecoder('utf-8').decode(bytes);

          if (savedText !== document.getText()) {
            await replaceDocumentText(savedText);
          } else {
            updateWebview();
          }
        } catch (error) {
          vscode.window.showErrorMessage(`Failed to refresh Markdown file: ${String(error)}`);
          updateWebview();
        }
        return;
      }

      if (message.type === 'copyBacklog' && typeof message.text === 'string') {
        try {
          await vscode.env.clipboard.writeText(markdownToBacklog(message.text));
          webviewPanel.webview.postMessage({ type: 'copyResult', success: true });
        } catch (error) {
          vscode.window.showErrorMessage(`Failed to copy Backlog markup: ${String(error)}`);
          webviewPanel.webview.postMessage({ type: 'copyResult', success: false });
        }
        return;
      }

      if (message.type !== 'edit' || typeof message.text !== 'string') {
        return;
      }

      await replaceDocumentText(message.text);
    });
  }

  private getHtml(webview: vscode.Webview, document: vscode.TextDocument): string {
    const nonce = getNonce();
    const initialText = JSON.stringify(document.getText());
    const config = vscode.workspace.getConfiguration('memoMarkdown', document.uri);
    const autoSaveDelay = config.get<number>('autoSaveDelay', 400);

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} https: data:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Editable Markdown Preview</title>
  <style>
    :root {
      color-scheme: light dark;
      --border: color-mix(in srgb, var(--vscode-editor-foreground) 18%, transparent);
      --muted: color-mix(in srgb, var(--vscode-editor-foreground) 60%, transparent);
      --code-bg: color-mix(in srgb, var(--vscode-editor-background) 82%, var(--vscode-editor-foreground) 18%);
      --focus: var(--vscode-focusBorder);
    }

    body {
      margin: 0;
      padding: 0;
      color: var(--vscode-editor-foreground);
      background: var(--vscode-editor-background);
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      line-height: 1.6;
    }

    .toolbar {
      position: sticky;
      top: 0;
      z-index: 10;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
      padding: 8px 12px;
      border-bottom: 1px solid var(--border);
      background: var(--vscode-editor-background);
    }

    .toolbar button {
      height: 28px;
      min-width: 30px;
      border: 1px solid var(--border);
      color: var(--vscode-button-secondaryForeground);
      background: var(--vscode-button-secondaryBackground);
      border-radius: 4px;
      cursor: pointer;
      font: inherit;
    }

    .toolbar button:hover {
      background: var(--vscode-button-secondaryHoverBackground);
    }

    .toolbar-spacer {
      flex: 1 1 auto;
      min-width: 8px;
    }

    .search {
      display: flex;
      flex: 0 1 420px;
      gap: 4px;
      align-items: center;
      min-width: 180px;
    }

    .search input {
      box-sizing: border-box;
      width: 100%;
      height: 28px;
      min-width: 120px;
      padding: 3px 8px;
      border: 1px solid var(--border);
      border-radius: 4px;
      color: var(--vscode-input-foreground);
      background: var(--vscode-input-background);
      font: inherit;
    }

    .search input:focus {
      border-color: var(--focus);
      outline: none;
    }

    .search-count {
      min-width: 48px;
      color: var(--muted);
      font-size: 12px;
      text-align: right;
      white-space: nowrap;
    }

    .status {
      color: var(--muted);
      font-size: 12px;
      min-width: 52px;
      text-align: right;
      white-space: nowrap;
    }

    #editor {
      box-sizing: border-box;
      width: 100%;
      min-height: calc(100vh - 46px);
      margin: 0 auto;
      padding: 24px 28px 64px;
      outline: none;
    }

    #editor:focus {
      box-shadow: inset 0 0 0 1px var(--focus);
    }

    #sourceEditor {
      box-sizing: border-box;
      display: none;
      width: 100%;
      min-height: calc(100vh - 46px);
      margin: 0;
      padding: 24px 28px 64px;
      border: 0;
      outline: none;
      resize: none;
      color: var(--vscode-editor-foreground);
      background: var(--vscode-editor-background);
      font-family: var(--vscode-editor-font-family);
      font-size: var(--vscode-editor-font-size);
      line-height: 1.6;
      tab-size: 2;
    }

    #sourceEditor:focus {
      box-shadow: inset 0 0 0 1px var(--focus);
    }

    body.source-mode #editor {
      display: none;
    }

    body.source-mode #sourceEditor {
      display: block;
    }

    h1, h2, h3, h4, h5, h6 {
      line-height: 1.25;
      margin: 1.35em 0 0.55em;
      font-weight: 700;
    }

    h1 {
      padding-bottom: 0.2em;
      border-bottom: 1px solid var(--border);
      font-size: 1.75em;
    }

    h2 {
      padding-bottom: 0.15em;
      border-bottom: 1px solid var(--border);
      font-size: 1.35em;
    }

    p {
      margin: 0.7em 0;
    }

    code {
      padding: 0.12em 0.35em;
      border-radius: 4px;
      background: var(--code-bg);
      font-family: var(--vscode-editor-font-family);
      font-size: 0.95em;
    }

    pre {
      overflow: auto;
      padding: 12px 14px;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: var(--code-bg);
    }

    pre code {
      padding: 0;
      background: transparent;
      white-space: pre;
      font-family: var(--vscode-editor-font-family);
    }

    blockquote {
      margin: 1em 0;
      padding-left: 14px;
      border-left: 3px solid var(--border);
      color: var(--muted);
    }

    table {
      width: 100%;
      border-collapse: collapse;
      margin: 1em 0;
      table-layout: auto;
    }

    th, td {
      padding: 6px 8px;
      border: 1px solid var(--border);
      vertical-align: top;
    }

    th {
      background: color-mix(in srgb, var(--vscode-editor-background) 90%, var(--vscode-editor-foreground) 10%);
      font-weight: 700;
    }

    ul, ol {
      padding-left: 1.8em;
    }

    a {
      color: var(--vscode-textLink-foreground);
    }

    .empty {
      min-height: 1.4em;
      color: var(--muted);
    }
  </style>
</head>
<body>
  <div class="toolbar" aria-label="Markdown toolbar">
    <button type="button" data-command="bold" title="Bold">B</button>
    <button type="button" data-command="italic" title="Italic"><i>I</i></button>
    <button type="button" data-command="code" title="Inline code">&lt;/&gt;</button>
    <button type="button" data-command="h2" title="Heading 2">H2</button>
    <button type="button" data-command="ul" title="Bullet list">-</button>
    <button type="button" data-command="ol" title="Numbered list">1.</button>
    <button type="button" data-command="blockquote" title="Quote">&gt;</button>
    <button type="button" data-command="codeblock" title="Code block">{ }</button>
    <button type="button" data-action="refresh" title="Refresh preview">更新</button>
    <button type="button" data-action="toggle-source" id="modeToggle" title="Toggle preview/source">ソース</button>
    <button type="button" data-action="copy-backlog" title="選択範囲をBacklog記法に変換してコピー">選択をBacklogコピー</button>
    <span class="toolbar-spacer"></span>
    <label class="search" title="Search in preview">
      <input id="searchInput" type="search" placeholder="Search" autocomplete="off">
      <button type="button" data-action="search-prev" title="Previous match">↑</button>
      <button type="button" data-action="search-next" title="Next match">↓</button>
      <span class="search-count" id="searchCount">0/0</span>
    </label>
    <span class="status" id="status">Ready</span>
  </div>
  <main id="editor" contenteditable="true" spellcheck="false" aria-label="Editable Markdown preview"></main>
  <textarea id="sourceEditor" spellcheck="false" aria-label="Markdown source editor"></textarea>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const editor = document.getElementById('editor');
    const sourceEditor = document.getElementById('sourceEditor');
    const modeToggle = document.getElementById('modeToggle');
    const status = document.getElementById('status');
    const searchInput = document.getElementById('searchInput');
    const searchCount = document.getElementById('searchCount');
    const autoSaveDelay = ${JSON.stringify(autoSaveDelay)};
    let currentMarkdown = ${initialText};
    let applyingRemoteUpdate = false;
    let editTimer = undefined;
    let searchMatches = [];
    let activeSearchIndex = -1;
    let viewMode = 'preview';

    render(currentMarkdown);
    sourceEditor.value = currentMarkdown;

    window.addEventListener('message', (event) => {
      const message = event.data;
      if (message?.type === 'copyResult') {
        markCopyResult(message.success === true);
        return;
      }

      if (!message || message.type !== 'update' || typeof message.text !== 'string') {
        return;
      }

      const localMarkdown = getActiveMarkdown();
      if (message.text === localMarkdown) {
        currentMarkdown = message.text;
        if (viewMode === 'source') {
          sourceEditor.value = message.text;
        }
        markSaved();
        return;
      }

      applyingRemoteUpdate = true;
      currentMarkdown = message.text;
      render(currentMarkdown);
      sourceEditor.value = currentMarkdown;
      applyingRemoteUpdate = false;
      updateSearch();
      markSaved();
    });

    editor.addEventListener('input', () => {
      if (applyingRemoteUpdate) {
        return;
      }

      markEditing();
      updateSearch();
      clearTimeout(editTimer);
      editTimer = setTimeout(syncToDocument, autoSaveDelay);
    });

    sourceEditor.addEventListener('input', () => {
      if (applyingRemoteUpdate) {
        return;
      }

      markEditing();
      updateSearch();
      clearTimeout(editTimer);
      editTimer = setTimeout(syncToDocument, autoSaveDelay);
    });

    editor.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        syncToDocument();
        vscode.postMessage({ type: 'save' });
      }
    });

    sourceEditor.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        syncToDocument();
        vscode.postMessage({ type: 'save' });
      }
    });

    window.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        searchInput.focus();
        searchInput.select();
      }
    });

    searchInput.addEventListener('input', () => {
      updateSearch();
    });

    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        selectSearchMatch(event.shiftKey ? -1 : 1);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        searchInput.value = '';
        updateSearch();
        editor.focus();
      }
    });

    document.querySelector('.toolbar').addEventListener('mousedown', (event) => {
      if (event.target.closest('button')) {
        event.preventDefault();
      }
    });

    document.querySelector('.toolbar').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-command]');
      if (button) {
        if (viewMode === 'source') {
          return;
        }

        applyCommand(button.dataset.command);
        editor.focus();
        syncToDocument();
        return;
      }

      const action = event.target.closest('[data-action]')?.dataset.action;
      if (action === 'refresh') {
        clearTimeout(editTimer);
        vscode.postMessage({ type: 'refresh' });
        markRefreshing();
      } else if (action === 'toggle-source') {
        toggleViewMode();
      } else if (action === 'copy-backlog') {
        const selectedMarkdown = getSelectedMarkdown();
        if (!selectedMarkdown) {
          markSelectionRequired();
          return;
        }
        vscode.postMessage({ type: 'copyBacklog', text: selectedMarkdown });
      } else if (action === 'search-prev') {
        selectSearchMatch(-1);
      } else if (action === 'search-next') {
        selectSearchMatch(1);
      }
    });

    function syncToDocument() {
      const markdown = getActiveMarkdown();
      if (markdown === currentMarkdown) {
        markSaved();
        return;
      }

      currentMarkdown = markdown;
      if (viewMode === 'preview') {
        sourceEditor.value = markdown;
      }
      vscode.postMessage({ type: 'edit', text: markdown });
      markSaved();
    }

    function getActiveMarkdown() {
      return viewMode === 'source' ? sourceEditor.value : toMarkdown(editor);
    }

    function getSelectedMarkdown() {
      if (viewMode === 'source') {
        const start = Math.min(sourceEditor.selectionStart, sourceEditor.selectionEnd);
        const end = Math.max(sourceEditor.selectionStart, sourceEditor.selectionEnd);
        return sourceEditor.value.slice(start, end);
      }

      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
        return '';
      }

      const range = selection.getRangeAt(0);
      if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) {
        return '';
      }

      const container = document.createElement('div');
      container.appendChild(range.cloneContents());
      const hasBlockContent = Array.from(container.childNodes).some((node) =>
        node.nodeType === Node.ELEMENT_NODE && /^(address|article|aside|blockquote|div|h[1-6]|ol|p|pre|table|ul)$/.test(node.tagName.toLowerCase())
      );

      if (hasBlockContent) {
        const markdown = toMarkdown(container);
        return markdown.endsWith(String.fromCharCode(10)) ? markdown.slice(0, -1) : markdown;
      }

      return applySelectionInlineContext(inlineToMarkdown(container), range.commonAncestorContainer);
    }

    function applySelectionInlineContext(markdown, commonAncestor) {
      let value = markdown;
      let element = commonAncestor.nodeType === Node.ELEMENT_NODE
        ? commonAncestor
        : commonAncestor.parentElement;

      while (element && element !== editor) {
        const tag = element.tagName.toLowerCase();
        if (tag === 'strong' || tag === 'b') {
          value = '**' + value + '**';
        } else if (tag === 'em' || tag === 'i') {
          value = '*' + value + '*';
        } else if (tag === 'code' && element.parentElement?.tagName.toLowerCase() !== 'pre') {
          const code = document.createElement('code');
          const container = document.createElement('span');
          code.textContent = value;
          container.appendChild(code);
          value = inlineToMarkdown(container);
        } else if (tag === 'a') {
          value = '[' + value + '](' + element.getAttribute('href') + ')';
        }
        element = element.parentElement;
      }

      return value;
    }

    function toggleViewMode() {
      clearTimeout(editTimer);

      if (viewMode === 'preview') {
        const previewOffset = getPreviewSelectionOffset();
        const markdown = toMarkdown(editor);
        const sourceOffset = markdownOffsetForPreviewOffset(markdown, previewOffset);
        sourceEditor.value = markdown;
        currentMarkdown = markdown;
        viewMode = 'source';
        document.body.classList.add('source-mode');
        modeToggle.textContent = 'プレビュー';
        vscode.postMessage({ type: 'edit', text: markdown });
        sourceEditor.focus();
        sourceEditor.setSelectionRange(sourceOffset, sourceOffset);
      } else {
        const sourceOffset = sourceEditor.selectionStart;
        const markdown = sourceEditor.value;
        const previewOffset = previewOffsetForMarkdownOffset(markdown, sourceOffset);
        currentMarkdown = markdown;
        render(markdown);
        viewMode = 'preview';
        document.body.classList.remove('source-mode');
        modeToggle.textContent = 'ソース';
        vscode.postMessage({ type: 'edit', text: markdown });
        editor.focus();
        setPreviewSelectionOffset(previewOffset);
      }

      updateSearch();
      markSaved();
    }

    function markEditing() {
      status.textContent = 'Editing...';
    }

    function markRefreshing() {
      status.textContent = 'Updating...';
    }

    function markCopyResult(success) {
      status.textContent = success ? 'Backlog記法をコピーしました' : 'コピー失敗';
      setTimeout(() => {
        if (status.textContent === 'Backlog記法をコピーしました' || status.textContent === 'コピー失敗') {
          status.textContent = 'Ready';
        }
      }, 1200);
    }

    function markSelectionRequired() {
      status.textContent = 'コピー範囲を選択してください';
      setTimeout(() => {
        if (status.textContent === 'コピー範囲を選択してください') {
          status.textContent = 'Ready';
        }
      }, 1600);
    }

    function markSaved() {
      status.textContent = 'Synced';
      setTimeout(() => {
        if (status.textContent === 'Synced') {
          status.textContent = 'Ready';
        }
      }, 900);
    }

    function applyCommand(command) {
      if (command === 'bold') {
        document.execCommand('bold');
      } else if (command === 'italic') {
        document.execCommand('italic');
      } else if (command === 'code') {
        document.execCommand('insertHTML', false, '<code>' + escapeHtml(getSelectionText() || 'code') + '</code>');
      } else if (command === 'h2') {
        document.execCommand('formatBlock', false, 'h2');
      } else if (command === 'ul') {
        document.execCommand('insertUnorderedList');
      } else if (command === 'ol') {
        document.execCommand('insertOrderedList');
      } else if (command === 'blockquote') {
        document.execCommand('formatBlock', false, 'blockquote');
      } else if (command === 'codeblock') {
        document.execCommand('insertHTML', false, '<pre><code data-lang="">code</code></pre>');
      }
    }

    function getSelectionText() {
      const selection = window.getSelection();
      return selection ? selection.toString() : '';
    }

    function render(markdown) {
      const html = markdownToHtml(normalizeMarkdownTables(markdown));
      editor.innerHTML = html || '<p class="empty"><br></p>';
      if (viewMode !== 'source') {
        sourceEditor.value = markdown;
      }
    }

    function updateSearch() {
      const query = searchInput.value.trim();
      searchMatches = query ? findSearchMatches(query) : [];
      activeSearchIndex = searchMatches.length ? 0 : -1;
      updateSearchCount();

      if (searchMatches.length) {
        revealSearchMatch(activeSearchIndex);
      }
    }

    function selectSearchMatch(direction) {
      const query = searchInput.value.trim();
      if (!query) {
        searchInput.focus();
        return;
      }

      searchMatches = findSearchMatches(query);
      if (!searchMatches.length) {
        activeSearchIndex = -1;
        updateSearchCount();
        searchInput.focus();
        return;
      }

      activeSearchIndex = activeSearchIndex < 0
        ? 0
        : (activeSearchIndex + direction + searchMatches.length) % searchMatches.length;
      updateSearchCount();
      revealSearchMatch(activeSearchIndex);
    }

    function updateSearchCount() {
      if (!searchInput.value.trim()) {
        searchCount.textContent = '0/0';
      } else if (!searchMatches.length) {
        searchCount.textContent = '0/0';
      } else {
        searchCount.textContent = String(activeSearchIndex + 1) + '/' + String(searchMatches.length);
      }
    }

    function revealSearchMatch(index) {
      const match = searchMatches[index];
      if (!match) {
        return;
      }

      if (viewMode === 'source') {
        sourceEditor.focus();
        sourceEditor.setSelectionRange(match.start, match.end);
        const lineHeight = Number.parseFloat(getComputedStyle(sourceEditor).lineHeight) || 20;
        const line = sourceEditor.value.slice(0, match.start).split('\\n').length - 1;
        sourceEditor.scrollTop = Math.max(0, line * lineHeight - sourceEditor.clientHeight / 2);
        return;
      }

      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(match.range);

      const node = match.range.startContainer.parentElement || editor;
      node.scrollIntoView({ block: 'center', inline: 'nearest' });
    }

    function findSearchMatches(query) {
      return viewMode === 'source' ? findSourceRanges(query) : findTextRanges(editor, query);
    }

    function findSourceRanges(query) {
      const matches = [];
      const needle = query.toLowerCase();
      const haystack = sourceEditor.value.toLowerCase();
      let start = 0;
      let index = haystack.indexOf(needle, start);

      while (index !== -1) {
        matches.push({ start: index, end: index + query.length });
        start = index + Math.max(query.length, 1);
        index = haystack.indexOf(needle, start);
      }

      return matches;
    }

    function findTextRanges(root, query) {
      const matches = [];
      const needle = query.toLowerCase();
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;

      while ((node = walker.nextNode())) {
        const value = node.textContent || '';
        const haystack = value.toLowerCase();
        let start = 0;
        let index = haystack.indexOf(needle, start);

        while (index !== -1) {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + query.length);
          matches.push({ range });
          start = index + Math.max(query.length, 1);
          index = haystack.indexOf(needle, start);
        }
      }

      return matches;
    }

    function getPreviewSelectionOffset() {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) {
        return 0;
      }

      const range = selection.getRangeAt(0);
      if (!editor.contains(range.startContainer)) {
        return 0;
      }

      const before = document.createRange();
      before.setStart(editor, 0);
      before.setEnd(range.startContainer, range.startOffset);
      return before.toString().length;
    }

    function setPreviewSelectionOffset(offset) {
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      let node;
      let remaining = Math.max(0, offset);

      while ((node = walker.nextNode())) {
        const length = node.textContent.length;
        if (remaining <= length) {
          const range = document.createRange();
          range.setStart(node, remaining);
          range.collapse(true);

          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);

          const parent = node.parentElement || editor;
          parent.scrollIntoView({ block: 'center', inline: 'nearest' });
          return;
        }
        remaining -= length;
      }

      editor.focus();
    }

    function previewOffsetForMarkdownOffset(markdown, sourceOffset) {
      return markdownToPlainText(markdown.slice(0, sourceOffset)).length;
    }

    function markdownOffsetForPreviewOffset(markdown, previewOffset) {
      let low = 0;
      let high = markdown.length;

      while (low < high) {
        const mid = Math.floor((low + high) / 2);
        const length = markdownToPlainText(markdown.slice(0, mid)).length;

        if (length < previewOffset) {
          low = mid + 1;
        } else {
          high = mid;
        }
      }

      return low;
    }

    function markdownToPlainText(markdown) {
      const scratch = document.createElement('div');
      scratch.innerHTML = markdownToHtml(normalizeMarkdownTables(markdown));
      return scratch.innerText || scratch.textContent || '';
    }

    function normalizeMarkdownTables(markdown) {
      const lines = markdown.replace(/\\r\\n/g, '\\n').split('\\n');
      const normalized = [];

      for (let i = 0; i < lines.length; i++) {
        let line = lines[i];

        if (/^\\s*\\|/.test(line) && !/\\|\\s*$/.test(line)) {
          while (
            i + 1 < lines.length &&
            !/^\\s*$/.test(lines[i + 1]) &&
            !/^\\s*\\|/.test(lines[i + 1])
          ) {
            i++;
            line += ' ' + lines[i].trim();
            if (/\\|\\s*$/.test(line)) {
              break;
            }
          }
        }

        normalized.push(line);
      }

      return normalized.join('\\n');
    }

    function markdownToHtml(markdown) {
      const lines = markdown.replace(/\\r\\n/g, '\\n').split('\\n');
      const html = [];
      let i = 0;

      while (i < lines.length) {
        const line = lines[i];

        if (/^\\s*$/.test(line)) {
          i++;
          continue;
        }

        const fence = line.match(/^\`\`\`\\s*([^\`]*)\\s*$/);
        if (fence) {
          const lang = fence[1] || '';
          const body = [];
          i++;
          while (i < lines.length && !/^\`\`\`\\s*$/.test(lines[i])) {
            body.push(lines[i]);
            i++;
          }
          i++;
          html.push('<pre><code data-lang="' + escapeAttr(lang) + '">' + escapeHtml(body.join('\\n')) + '</code></pre>');
          continue;
        }

        const heading = line.match(/^(#{1,6})\\s+(.+)$/);
        if (heading) {
          const level = heading[1].length;
          html.push('<h' + level + '>' + renderInline(heading[2]) + '</h' + level + '>');
          i++;
          continue;
        }

        if (/^>\\s?/.test(line)) {
          const parts = [];
          while (i < lines.length && /^>\\s?/.test(lines[i])) {
            parts.push(lines[i].replace(/^>\\s?/, ''));
            i++;
          }
          html.push('<blockquote>' + markdownToHtml(parts.join('\\n')) + '</blockquote>');
          continue;
        }

        if (isTableStart(lines, i)) {
          const table = collectTableRows(lines, i);
          html.push(tableToHtml(table.rows));
          i = table.nextIndex;
          continue;
        }

        if (/^\\s*[-*+]\\s+/.test(line) || /^\\s*[-*+]\\s+\\[[ xX]\\]\\s+/.test(line)) {
          const items = [];
          while (i < lines.length && /^\\s*[-*+]\\s+/.test(lines[i])) {
            items.push(lines[i].replace(/^\\s*[-*+]\\s+/, ''));
            i++;
          }
          html.push('<ul>' + items.map(itemToHtml).join('') + '</ul>');
          continue;
        }

        if (/^\\s*\\d+\\.\\s+/.test(line)) {
          const items = [];
          while (i < lines.length && /^\\s*\\d+\\.\\s+/.test(lines[i])) {
            items.push(lines[i].replace(/^\\s*\\d+\\.\\s+/, ''));
            i++;
          }
          html.push('<ol>' + items.map((item) => '<li>' + renderInline(item) + '</li>').join('') + '</ol>');
          continue;
        }

        const paragraph = [line];
        i++;
        while (
          i < lines.length &&
          !/^\\s*$/.test(lines[i]) &&
          !/^\`\`\`/.test(lines[i]) &&
          !/^(#{1,6})\\s+/.test(lines[i]) &&
          !/^>\\s?/.test(lines[i]) &&
          !/^\\s*[-*+]\\s+/.test(lines[i]) &&
          !/^\\s*\\d+\\.\\s+/.test(lines[i]) &&
          !isTableStart(lines, i)
        ) {
          paragraph.push(lines[i]);
          i++;
        }
        html.push('<p>' + renderInline(paragraph.join(' ')) + '</p>');
      }

      return html.join('\\n');
    }

    function itemToHtml(item) {
      const task = item.match(/^\\[([ xX])\\]\\s+(.*)$/);
      if (task) {
        const checked = task[1].toLowerCase() === 'x' ? ' checked' : '';
        return '<li data-task="true"><input type="checkbox"' + checked + '> ' + renderInline(task[2]) + '</li>';
      }
      return '<li>' + renderInline(item) + '</li>';
    }

    function isTableStart(lines, index) {
      return (
        index + 1 < lines.length &&
        /^\\s*\\|.*\\|\\s*$/.test(lines[index]) &&
        /^\\s*\\|?\\s*:?-{3,}:?\\s*(\\|\\s*:?-{3,}:?\\s*)+\\|?\\s*$/.test(lines[index + 1])
      );
    }

    function collectTableRows(lines, startIndex) {
      const rows = [splitTableLine(lines[startIndex])];
      let i = startIndex + 2;

      while (i < lines.length) {
        if (/^\\s*$/.test(lines[i])) {
          break;
        }

        if (!/^\\s*\\|/.test(lines[i])) {
          break;
        }

        let row = lines[i];
        i++;

        // Notion exports can leave a literal newline inside a table cell.
        // Join continuation lines until the Markdown row is closed again.
        while (
          !/\\|\\s*$/.test(row) &&
          i < lines.length &&
          !/^\\s*$/.test(lines[i]) &&
          !/^\\s*\\|/.test(lines[i])
        ) {
          row += ' ' + lines[i].trim();
          i++;
        }

        rows.push(splitTableLine(row));
      }

      return { rows, nextIndex: i };
    }

    function splitTableLine(line) {
      return line.trim().replace(/^\\|/, '').replace(/\\|$/, '').split('|').map((cell) => cell.trim());
    }

    function tableToHtml(rows) {
      const head = rows[0] || [];
      const body = rows.slice(1);
      return '<table><thead><tr>' +
        head.map((cell) => '<th>' + renderInline(cell) + '</th>').join('') +
        '</tr></thead><tbody>' +
        body.map((row) => '<tr>' + row.map((cell) => '<td>' + renderInline(cell) + '</td>').join('') + '</tr>').join('') +
        '</tbody></table>';
    }

    function renderInline(text) {
      let value = escapeHtml(text);
      value = value.replace(/\\[([^\\]]+)\\]\\(([^)]+)\\)/g, '<a href="$2">$1</a>');
      value = value.replace(/\`([^\`]+)\`/g, '<code>$1</code>');
      value = value.replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>');
      value = value.replace(/\\*([^*]+)\\*/g, '<em>$1</em>');
      return value;
    }

    function toMarkdown(root) {
      const blocks = Array.from(root.childNodes)
        .map(blockToMarkdown)
        .filter((part) => part.trim().length > 0);
      return blocks.join('\\n\\n') + (blocks.length ? '\\n' : '');
    }

    function blockToMarkdown(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent.trim();
      }

      if (node.nodeType !== Node.ELEMENT_NODE) {
        return '';
      }

      const tag = node.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) {
        return '#'.repeat(Number(tag.slice(1))) + ' ' + inlineToMarkdown(node).trim();
      }

      if (tag === 'p' || tag === 'div') {
        return inlineToMarkdown(node).trim();
      }

      if (tag === 'pre') {
        const code = node.querySelector('code');
        const lang = code?.dataset?.lang || '';
        return '\`\`\`' + lang + '\\n' + (code ? code.textContent.replace(/\\n$/, '') : node.textContent.replace(/\\n$/, '')) + '\\n\`\`\`';
      }

      if (tag === 'blockquote') {
        return inlineToMarkdown(node).split('\\n').map((line) => '> ' + line).join('\\n');
      }

      if (tag === 'ul') {
        return Array.from(node.children).map((li) => {
          const checkbox = li.querySelector('input[type="checkbox"]');
          if (checkbox) {
            return '- [' + (checkbox.checked ? 'x' : ' ') + '] ' + inlineToMarkdown(li).replace(/^\\s+/, '').trim();
          }
          return '- ' + inlineToMarkdown(li).trim();
        }).join('\\n');
      }

      if (tag === 'ol') {
        return Array.from(node.children).map((li, index) => String(index + 1) + '. ' + inlineToMarkdown(li).trim()).join('\\n');
      }

      if (tag === 'table') {
        return tableToMarkdown(node);
      }

      return inlineToMarkdown(node).trim();
    }

    function tableToMarkdown(table) {
      const rows = Array.from(table.querySelectorAll('tr')).map((row) =>
        Array.from(row.children).map((cell) => inlineToMarkdown(cell).replace(/\\|/g, '\\\\|').trim())
      );

      if (!rows.length) {
        return '';
      }

      const columnCount = Math.max(...rows.map((row) => row.length));
      const normalized = rows.map((row) => {
        const next = row.slice();
        while (next.length < columnCount) {
          next.push('');
        }
        return next;
      });
      const header = normalized[0];
      const body = normalized.slice(1);
      const divider = header.map(() => '---');

      return [
        '| ' + header.join(' | ') + ' |',
        '| ' + divider.join(' | ') + ' |',
        ...body.map((row) => '| ' + row.join(' | ') + ' |'),
      ].join('\\n');
    }

    function inlineToMarkdown(node) {
      let output = '';

      for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          output += child.textContent;
          continue;
        }

        if (child.nodeType !== Node.ELEMENT_NODE) {
          continue;
        }

        const tag = child.tagName.toLowerCase();
        if (tag === 'strong' || tag === 'b') {
          output += '**' + inlineToMarkdown(child) + '**';
        } else if (tag === 'em' || tag === 'i') {
          output += '*' + inlineToMarkdown(child) + '*';
        } else if (tag === 'code') {
          output += '\`' + child.textContent.replace(/\`/g, '\\\\\`') + '\`';
        } else if (tag === 'a') {
          output += '[' + inlineToMarkdown(child) + '](' + child.getAttribute('href') + ')';
        } else if (tag === 'br') {
          output += '\\n';
        } else if (tag === 'input') {
          continue;
        } else {
          output += inlineToMarkdown(child);
        }
      }

      return output.replace(/\\u00a0/g, ' ');
    }

    function escapeHtml(value) {
      return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function escapeAttr(value) {
      return escapeHtml(value).replace(/\\n/g, ' ');
    }
  </script>
</body>
</html>`;
  }
}

function getNonce(): string {
  let text = '';
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}
