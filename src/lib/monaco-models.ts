/// <reference types="vite/client" />
import * as monaco from 'monaco-editor/editor/editor.api.js';
import 'monaco-editor/editor/browser/coreCommands.js';
import 'monaco-editor/editor/contrib/find/browser/findController.js';
import 'monaco-editor/editor/contrib/folding/browser/folding.js';
import 'monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js';
import 'monaco-editor/editor/contrib/clipboard/browser/clipboard.js';
import 'monaco-editor/editor/contrib/contextmenu/browser/contextmenu.js';
import 'monaco-editor/editor/contrib/comment/browser/comment.js';
import 'monaco-editor/editor/contrib/indentation/browser/indentation.js';
import 'monaco-editor/editor/contrib/linesOperations/browser/linesOperations.js';
import 'monaco-editor/editor/contrib/wordOperations/browser/wordOperations.js';
import 'monaco-editor/editor/contrib/lineSelection/browser/lineSelection.js';
import 'monaco-editor/editor/contrib/suggest/browser/suggestController.js';
import 'monaco-editor/language/json/monaco.contribution.js';
import 'monaco-editor/languages/definitions/typescript/register.js';
import 'monaco-editor/languages/definitions/javascript/register.js';
import 'monaco-editor/languages/definitions/python/register.js';
import 'monaco-editor/languages/definitions/rust/register.js';
import 'monaco-editor/languages/definitions/cpp/register.js';
import 'monaco-editor/languages/definitions/shell/register.js';
import 'monaco-editor/languages/definitions/dockerfile/register.js';
import 'monaco-editor/languages/definitions/go/register.js';
import 'monaco-editor/languages/definitions/java/register.js';
import 'monaco-editor/languages/definitions/markdown/register.js';
import 'monaco-editor/languages/definitions/yaml/register.js';
import 'monaco-editor/languages/definitions/ini/register.js';
import 'monaco-editor/languages/definitions/css/register.js';
import 'monaco-editor/languages/definitions/scss/register.js';
import 'monaco-editor/languages/definitions/html/register.js';
import 'monaco-editor/languages/definitions/xml/register.js';
import 'monaco-editor/languages/definitions/sql/register.js';
import 'monaco-editor/languages/definitions/powershell/register.js';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker';
import { usePreferences } from './ui-store';
import {
  terminalPalettes,
  currentAppAppearance,
  resolveTerminalAppearance,
} from './terminal-appearance';
import { bundledThemes } from './bundled-themes';
import { useRemoteDocuments, type OpenDocument } from './remote-documents';
self.MonacoEnvironment = {
  getWorker: (_, label) =>
    label === 'json' ? new JsonWorker() : new EditorWorker(),
};
export { monaco };
const models = new Map<string, monaco.editor.ITextModel>();
export const editorViews = new Map<
  string,
  monaco.editor.ICodeEditorViewState | null
>();
export function languageFor(path: string) {
  const name = path.split('/').at(-1) ?? '';
  if (/^(Dockerfile|Containerfile)/i.test(name)) return 'dockerfile';
  const extension = name.split('.').at(-1)?.toLowerCase() ?? '';
  return (
    (
      {
        ts: 'typescript',
        tsx: 'typescript',
        js: 'javascript',
        jsx: 'javascript',
        mjs: 'javascript',
        cjs: 'javascript',
        json: 'json',
        jsonc: 'json',
        rs: 'rust',
        py: 'python',
        sh: 'shell',
        bash: 'shell',
        zsh: 'shell',
        c: 'c',
        h: 'cpp',
        cpp: 'cpp',
        hpp: 'cpp',
        cu: 'cpp',
        go: 'go',
        java: 'java',
        md: 'markdown',
        yaml: 'yaml',
        yml: 'yaml',
        toml: 'ini',
        ini: 'ini',
        conf: 'ini',
        css: 'css',
        scss: 'scss',
        html: 'html',
        xml: 'xml',
        sql: 'sql',
        ps1: 'powershell',
        txt: 'plaintext',
      } as Record<string, string>
    )[extension] ?? 'plaintext'
  );
}
export function documentModel(d: OpenDocument) {
  let model = models.get(d.id);
  if (!model) {
    model = monaco.editor.createModel(
      d.content,
      languageFor(d.path),
      monaco.Uri.from({
        scheme: 'rovide-ssh',
        authority: encodeURIComponent(d.hostId),
        path: d.path,
      }),
    );
    const current = model;
    model.onDidChangeContent(() =>
      useRemoteDocuments.getState().edit(d.id, current.getValue()),
    );
    models.set(d.id, model);
  }
  return model;
}
export function disposeDocumentModel(id: string) {
  models.get(id)?.dispose();
  models.delete(id);
  for (const key of editorViews.keys())
    if (key.endsWith(':' + id)) editorViews.delete(key);
}
export function synchronizeModel(d: OpenDocument) {
  const model = models.get(d.id);
  if (model && model.getValue() !== d.content) {
    model.setValue(d.content);
  }
  return model;
}
export function syncMonacoTheme() {
  const p = usePreferences.getState(),
    custom = p.palette === 'default' ? undefined : bundledThemes[p.palette];
  const dark = custom
    ? custom.dark
    : resolveTerminalAppearance(p.terminalTheme, currentAppAppearance()) ===
      'dark';
  const theme = custom ?? terminalPalettes[dark ? 'dark' : 'light'];
  const border = custom?.border ?? (dark ? '#536174' : '#D8DCDF');
  monaco.editor.defineTheme('rovide', {
    base: dark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': theme.background!,
      'editor.foreground': theme.foreground!,
      'editorGutter.background': theme.background!,
      'editorLineNumber.foreground':
        custom?.muted ?? (dark ? '#BECADA' : '#626F82'),
      'editorCursor.foreground': theme.cursor!,
      'editor.selectionBackground': theme.selectionBackground!,
      'editorWidget.background': theme.background!,
      'editorWidget.border': border,
      'editorIndentGuide.background1': border,
    },
  });
  monaco.editor.setTheme('rovide');
}
syncMonacoTheme();
const unsubscribe = usePreferences.subscribe((p, old) => {
  if (p.palette !== old.palette || p.terminalTheme !== old.terminalTheme)
    syncMonacoTheme();
});
const themeObserver =
  typeof document !== 'undefined'
    ? new MutationObserver(syncMonacoTheme)
    : undefined;
themeObserver?.observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-terminal-theme', 'data-palette'],
});
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    unsubscribe();
    themeObserver?.disconnect();
  });

useRemoteDocuments.subscribe((next, old) => {
  for (const id of Object.keys(old.files))
    if (!next.files[id]) disposeDocumentModel(id);
});
