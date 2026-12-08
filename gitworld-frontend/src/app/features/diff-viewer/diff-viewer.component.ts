import { Component, ElementRef, OnDestroy, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { firstValueFrom } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import hljs from 'highlight.js/lib/common';
import { basicSetup } from 'codemirror';
import { EditorState, Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { oneDark } from '@codemirror/theme-one-dark';
import { java } from '@codemirror/lang-java';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { sql } from '@codemirror/lang-sql';
import { xml } from '@codemirror/lang-xml';
import { GitApiService } from '../../core/services/git-api.service';
import { RepoStore } from '../../core/state/repo.store';

interface DiffRow {
  oldNum: number | null;
  newNum: number | null;
  sign: '+' | '-' | ' ';
  kind: 'add' | 'del' | 'ctx';
  html: SafeHtml;
}

interface DiffHunk {
  header: string;
  patch: string;
  rows: DiffRow[];
}

interface SplitRow {
  leftNum: number | null;
  leftKind: 'del' | 'ctx' | 'empty';
  leftHtml: SafeHtml;
  rightNum: number | null;
  rightKind: 'add' | 'ctx' | 'empty';
  rightHtml: SafeHtml;
}

interface SplitHunk {
  header: string;
  patch: string;
  rows: SplitRow[];
}

const EXT_TO_LANG: Record<string, string> = {
  java: 'java',
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  html: 'xml',
  xml: 'xml',
  svg: 'xml',
  scss: 'scss',
  css: 'css',
  json: 'json',
  yml: 'yaml',
  yaml: 'yaml',
  md: 'markdown',
  py: 'python',
  sh: 'bash',
  bash: 'bash',
  sql: 'sql',
  properties: 'ini'
};

@Component({
  selector: 'app-diff-viewer',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  template: `
    @if (store.activeDiff(); as diff) {
      <div class="diff-overlay">
        <div class="diff-header">
          <div class="diff-title">
            <lucide-icon name="file-code" [size]="15" class="file-icon"></lucide-icon>
            <span class="diff-path">{{ diff.path }}</span>
          </div>
          <div class="diff-controls">
            @if (diff.editable && !editing()) {
              <button class="edit-btn" (click)="enterEdit(diff.path)" title="Edit working file">
                <lucide-icon name="pencil" [size]="12"></lucide-icon>
                <span>Edit</span>
              </button>
            }
            @if (editing()) {
              <button class="edit-btn cancel" [disabled]="saving()" (click)="cancelEdit()">
                Cancel
              </button>
              <button class="edit-btn save" [disabled]="saving()" (click)="saveEdit(diff.path, diff.staged)">
                <lucide-icon name="check" [size]="12"></lucide-icon>
                <span>{{ saving() ? 'Saving...' : 'Save' }}</span>
              </button>
            } @else {
              <div class="view-switch">
                <button [class.active]="mode() === 'inline'" (click)="mode.set('inline')">Inline</button>
                <button [class.active]="mode() === 'split'" (click)="mode.set('split')">Split</button>
              </div>
            }
            <button class="close-diff" (click)="store.closeDiff()" title="Close diff">
              <lucide-icon name="x" [size]="14"></lucide-icon>
            </button>
          </div>
        </div>

        @if (editing()) {
          <div class="editor-wrap">
            <div #cmHost class="cm-host"></div>
          </div>
        } @else {
          <div class="diff-body">
          @if (hunks().length === 0) {
            <div class="empty-diff">(No textual diff available)</div>
          } @else if (mode() === 'inline') {
            @for (hunk of hunks(); track $index) {
              <div class="hunk-block">
                <div class="hunk-header">
                  <span class="hunk-header-text">{{ hunk.header }}</span>
                  @if (diff.editable && hunk.patch) {
                    <div class="hunk-actions">
                      @if (!diff.staged) {
                        <button type="button" class="hunk-btn stage" (click)="stageHunk(hunk.patch)" title="Stage this hunk">
                          Stage Hunk
                        </button>
                        <button type="button" class="hunk-btn discard" (click)="discardHunk(hunk.patch)" title="Discard this hunk">
                          Discard Hunk
                        </button>
                      } @else {
                        <button type="button" class="hunk-btn unstage" (click)="unstageHunk(hunk.patch)" title="Unstage this hunk">
                          Unstage Hunk
                        </button>
                      }
                    </div>
                  }
                </div>
                @for (row of hunk.rows; track $index) {
                  <div class="diff-row" [class]="row.kind">
                    <span class="ln old-ln">{{ row.oldNum ?? '' }}</span>
                    <span class="ln new-ln">{{ row.newNum ?? '' }}</span>
                    <span class="sign-col">{{ row.sign }}</span>
                    <code class="code-col" [innerHTML]="row.html"></code>
                  </div>
                }
              </div>
            }
          } @else {
            @for (hunk of splitHunks(); track $index) {
              <div class="hunk-block">
                <div class="hunk-header">
                  <span class="hunk-header-text">{{ hunk.header }}</span>
                  @if (diff.editable && hunk.patch) {
                    <div class="hunk-actions">
                      @if (!diff.staged) {
                        <button type="button" class="hunk-btn stage" (click)="stageHunk(hunk.patch)" title="Stage this hunk">
                          Stage Hunk
                        </button>
                        <button type="button" class="hunk-btn discard" (click)="discardHunk(hunk.patch)" title="Discard this hunk">
                          Discard Hunk
                        </button>
                      } @else {
                        <button type="button" class="hunk-btn unstage" (click)="unstageHunk(hunk.patch)" title="Unstage this hunk">
                          Unstage Hunk
                        </button>
                      }
                    </div>
                  }
                </div>
                @for (row of hunk.rows; track $index) {
                  <div class="split-row">
                    <div class="split-half" [class]="row.leftKind">
                      <span class="ln">{{ row.leftNum ?? '' }}</span>
                      <span class="sign-col">{{ row.leftKind === 'del' ? '-' : '' }}</span>
                      <code class="code-col" [innerHTML]="row.leftHtml"></code>
                    </div>
                    <div class="split-half right-half" [class]="row.rightKind">
                      <span class="ln">{{ row.rightNum ?? '' }}</span>
                      <span class="sign-col">{{ row.rightKind === 'add' ? '+' : '' }}</span>
                      <code class="code-col" [innerHTML]="row.rightHtml"></code>
                    </div>
                  </div>
                }
              </div>
            }
          }
          </div>
        }
      </div>
    }
  `,
  styles: [`
    .diff-overlay {
      display: flex;
      flex-direction: column;
      height: 100%;
      background: var(--bg-app);
    }
    .diff-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 36px;
      padding: 0 12px;
      background: var(--bg-panel);
      border-bottom: 1px solid var(--border-color);
      flex-shrink: 0;
    }
    .diff-title {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .diff-path {
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .diff-controls {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-shrink: 0;
    }
    .edit-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 11.5px;
      font-weight: 600;
      background: rgba(255, 255, 255, 0.06);
      color: var(--text-primary);
    }
    .edit-btn:hover:not(:disabled) {
      background: rgba(255, 255, 255, 0.12);
    }
    .edit-btn.save {
      background: var(--accent-blue);
      color: #09101c;
      font-weight: 700;
    }
    .edit-btn.save:hover:not(:disabled) {
      filter: brightness(1.08);
    }
    .edit-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .editor-wrap {
      flex: 1;
      display: flex;
      min-height: 0;
      overflow: hidden;
    }
    .cm-host {
      flex: 1;
      min-width: 0;
      min-height: 0;
      display: flex;
      overflow: hidden;
    }
    :host ::ng-deep .cm-editor {
      flex: 1;
      width: 100%;
      height: 100%;
      font-family: var(--font-mono);
      font-size: 12.5px;
      background: var(--bg-app);
    }
    :host ::ng-deep .cm-scroller {
      overflow: auto;
      font-family: var(--font-mono);
      line-height: 1.55;
    }
    :host ::ng-deep .cm-gutters {
      background: var(--bg-bar);
      border-right: 1px solid rgba(255, 255, 255, 0.06);
      color: var(--text-muted);
    }
    .view-switch {
      display: flex;
      background: var(--bg-app);
      border: 1px solid var(--border-color);
      border-radius: 5px;
      overflow: hidden;
    }
    .view-switch button {
      padding: 3px 10px;
      font-size: 11.5px;
      color: var(--text-secondary);
    }
    .view-switch button.active {
      background: var(--bg-active);
      color: var(--text-primary);
      font-weight: 600;
    }
    .close-diff {
      width: 26px;
      height: 26px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      border-radius: 5px;
      color: var(--text-secondary);
    }
    .close-diff:hover {
      background: rgba(248, 81, 73, 0.2);
      color: var(--accent-red);
    }
    .diff-body {
      flex: 1;
      overflow: auto;
      padding: 10px 12px;
      font-family: var(--font-mono);
      font-size: 12px;
      line-height: 1.55;
      user-select: text;
    }
    .hunk-block {
      border: 1px solid var(--border-color);
      border-radius: 6px;
      overflow: hidden;
      margin-bottom: 14px;
      background: var(--bg-panel);
    }
    .hunk-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 4px 12px;
      background: rgba(88, 166, 255, 0.1);
      border-bottom: 1px solid var(--border-color);
      color: var(--accent-blue);
      font-size: 11.5px;
    }
    .hunk-header-text {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .hunk-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .hunk-btn {
      padding: 2px 8px;
      border-radius: 4px;
      font-family: var(--font-sans);
      font-size: 10.5px;
      font-weight: 600;
    }
    .hunk-btn.stage {
      background: rgba(63, 185, 80, 0.2);
      color: var(--accent);
      border: 1px solid rgba(63, 185, 80, 0.45);
    }
    .hunk-btn.stage:hover { background: rgba(63, 185, 80, 0.34); }
    .hunk-btn.unstage {
      background: rgba(120, 183, 234, 0.2);
      color: var(--accent-blue);
      border: 1px solid rgba(120, 183, 234, 0.45);
    }
    .hunk-btn.unstage:hover { background: rgba(120, 183, 234, 0.32); }
    .hunk-btn.discard {
      background: rgba(248, 81, 73, 0.18);
      color: var(--accent-red);
      border: 1px solid rgba(248, 81, 73, 0.45);
    }
    .hunk-btn.discard:hover { background: rgba(248, 81, 73, 0.32); }
    .diff-row {
      display: flex;
      align-items: stretch;
      min-height: 20px;
    }
    .diff-row.add {
      background: rgba(46, 160, 67, 0.14);
    }
    .diff-row.del {
      background: rgba(248, 81, 73, 0.14);
    }
    .diff-row.ctx:hover, .split-row:hover {
      background: rgba(255, 255, 255, 0.025);
    }
    .ln {
      width: 44px;
      padding: 0 6px;
      text-align: right;
      color: var(--text-muted);
      background: rgba(0, 0, 0, 0.18);
      border-right: 1px solid rgba(255, 255, 255, 0.04);
      flex-shrink: 0;
      user-select: none;
      font-size: 11px;
    }
    .sign-col {
      width: 20px;
      text-align: center;
      flex-shrink: 0;
      user-select: none;
      font-weight: 700;
    }
    .diff-row.add .sign-col, .split-half.add .sign-col { color: var(--accent); }
    .diff-row.del .sign-col, .split-half.del .sign-col { color: var(--accent-red); }
    .code-col {
      flex: 1;
      padding: 0 10px 0 4px;
      white-space: pre;
      font-family: inherit;
      user-select: text;
      -webkit-user-select: text;
      cursor: text;
    }
    .split-row {
      display: flex;
      width: 100%;
    }
    .split-half {
      flex: 1;
      min-width: 0;
      display: flex;
      overflow-x: auto;
    }
    .right-half {
      border-left: 1px solid var(--border-color);
    }
    .split-half.add {
      background: rgba(46, 160, 67, 0.14);
    }
    .split-half.del {
      background: rgba(248, 81, 73, 0.14);
    }
    .split-half.empty {
      background: rgba(0, 0, 0, 0.14);
    }
    .empty-diff {
      padding: 28px;
      color: var(--text-muted);
      text-align: center;
    }
  `]
})
export class DiffViewerComponent implements OnDestroy {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);
  private readonly sanitizer = inject(DomSanitizer);

  readonly mode = signal<'inline' | 'split'>('inline');
  readonly editing = signal(false);
  readonly editContent = signal('');
  readonly saving = signal(false);
  private loadedPath: string | null = null;
  private editorView: EditorView | null = null;

  @ViewChild('cmHost') set cmHostRef(el: ElementRef<HTMLDivElement> | undefined) {
    if (el && this.editing() && !this.editorView) {
      this.mountCodeMirror(el.nativeElement);
    } else if (!el && this.editorView) {
      this.destroyCodeMirror();
    }
  }

  constructor() {
    effect(() => {
      const diff = this.store.activeDiff();
      if (!diff || diff.path !== this.loadedPath) {
        this.destroyCodeMirror();
        this.editing.set(false);
        this.loadedPath = diff?.path ?? null;
      }
    });
  }

  async enterEdit(path: string): Promise<void> {
    const id = this.store.activeTabId();
    if (!id) return;
    try {
      const file = await firstValueFrom(this.api.getWorkingFile(id, path));
      this.destroyCodeMirror();
      this.editContent.set(file.content);
      this.editing.set(true);
    } catch (err: any) {
      this.store.showToast('error', err?.error?.error || `Cannot open ${path} for editing`);
    }
  }

  cancelEdit(): void {
    this.destroyCodeMirror();
    this.editing.set(false);
  }

  async saveEdit(path: string, staged?: boolean): Promise<void> {
    const id = this.store.activeTabId();
    if (!id || this.saving()) return;
    const latest = this.editorView ? this.editorView.state.doc.toString() : this.editContent();
    this.saving.set(true);
    try {
      await firstValueFrom(this.api.saveWorkingFile(id, path, latest));
      this.destroyCodeMirror();
      this.editing.set(false);
      await this.store.refreshActiveRepo(false);
      await this.store.openWorkingDiff(path, Boolean(staged));
      this.store.showToast('success', `Saved ${path}`);
    } catch (err: any) {
      this.store.showToast('error', err?.error?.error || `Failed to save ${path}`);
    } finally {
      this.saving.set(false);
    }
  }

  private mountCodeMirror(host: HTMLDivElement): void {
    const diff = this.store.activeDiff();
    if (!diff) return;

    const extensions: Extension[] = [
      basicSetup,
      oneDark,
      keymap.of([
        indentWithTab,
        {
          key: 'Mod-s',
          run: () => {
            const cur = this.store.activeDiff();
            if (cur) {
              this.saveEdit(cur.path, cur.staged);
            }
            return true;
          }
        }
      ]),
      EditorView.updateListener.of(update => {
        if (update.docChanged) {
          this.editContent.set(update.state.doc.toString());
        }
      })
    ];

    const langExt = this.codeMirrorLang(diff.path);
    if (langExt) {
      extensions.push(langExt);
    }

    this.editorView = new EditorView({
      state: EditorState.create({
        doc: this.editContent(),
        extensions
      }),
      parent: host
    });
    setTimeout(() => this.editorView?.focus(), 0);
  }

  private destroyCodeMirror(): void {
    if (this.editorView) {
      this.editorView.destroy();
      this.editorView = null;
    }
  }

  private codeMirrorLang(path: string): Extension | null {
    const ext = path.split('.').pop()?.toLowerCase();
    switch (ext) {
      case 'java': return java();
      case 'ts': return javascript({ typescript: true });
      case 'tsx': return javascript({ typescript: true, jsx: true });
      case 'js': return javascript();
      case 'jsx': return javascript({ jsx: true });
      case 'html': return html();
      case 'css':
      case 'scss': return css();
      case 'json': return json();
      case 'yml':
      case 'yaml': return yaml();
      case 'md': return markdown();
      case 'py': return python();
      case 'sql': return sql();
      case 'xml':
      case 'svg': return xml();
      default: return null;
    }
  }

  ngOnDestroy(): void {
    this.destroyCodeMirror();
  }

  readonly hunks = computed<DiffHunk[]>(() => {
    const diff = this.store.activeDiff();
    if (!diff?.content) return [];

    const lang = this.detectLanguage(diff.path);
    const lines = diff.content.split('\n');
    const headerLines: string[] = [];
    const hunkRawLines: string[][] = [];
    const result: DiffHunk[] = [];
    let currentHunk: DiffHunk | null = null;
    let currentRaw: string[] | null = null;
    let oldLine = 0;
    let newLine = 0;

    for (const raw of lines) {
      if (raw.startsWith('@@')) {
        const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(raw);
        oldLine = match ? parseInt(match[1], 10) : 1;
        newLine = match ? parseInt(match[2], 10) : 1;
        currentHunk = { header: raw, patch: '', rows: [] };
        currentRaw = [raw];
        result.push(currentHunk);
        hunkRawLines.push(currentRaw);
        continue;
      }

      if (!currentHunk || !currentRaw) {
        headerLines.push(raw);
        continue;
      }

      currentRaw.push(raw);
      if (raw.startsWith('\\ No newline')) {
        continue;
      }

      if (raw.startsWith('+')) {
        currentHunk.rows.push({
          oldNum: null,
          newNum: newLine++,
          sign: '+',
          kind: 'add',
          html: this.highlightCode(raw.slice(1), lang)
        });
      } else if (raw.startsWith('-')) {
        currentHunk.rows.push({
          oldNum: oldLine++,
          newNum: null,
          sign: '-',
          kind: 'del',
          html: this.highlightCode(raw.slice(1), lang)
        });
      } else {
        const code = raw.startsWith(' ') ? raw.slice(1) : raw;
        currentHunk.rows.push({
          oldNum: oldLine++,
          newNum: newLine++,
          sign: ' ',
          kind: 'ctx',
          html: this.highlightCode(code, lang)
        });
      }
    }

    const headerPrefix = headerLines.some(l => l.startsWith('diff --git '))
      ? headerLines.join('\n')
      : '';
    if (headerPrefix) {
      for (let i = 0; i < result.length; i++) {
        result[i].patch = `${headerPrefix}\n${hunkRawLines[i].join('\n')}\n`;
      }
    }

    return result;
  });

  readonly splitHunks = computed<SplitHunk[]>(() => {
    return this.hunks().map((hunk) => {
      const splitRows: SplitRow[] = [];
      const rows = hunk.rows;
      let i = 0;

      while (i < rows.length) {
        const r = rows[i];
        if (r.kind === 'ctx') {
          splitRows.push({
            leftNum: r.oldNum,
            leftKind: 'ctx',
            leftHtml: r.html,
            rightNum: r.newNum,
            rightKind: 'ctx',
            rightHtml: r.html
          });
          i++;
        } else {
          const dels: DiffRow[] = [];
          const adds: DiffRow[] = [];
          while (i < rows.length && rows[i].kind === 'del') {
            dels.push(rows[i++]);
          }
          while (i < rows.length && rows[i].kind === 'add') {
            adds.push(rows[i++]);
          }
          const maxLen = Math.max(dels.length, adds.length);
          for (let k = 0; k < maxLen; k++) {
            const d = dels[k];
            const a = adds[k];
            splitRows.push({
              leftNum: d ? d.oldNum : null,
              leftKind: d ? 'del' : 'empty',
              leftHtml: d ? d.html : '',
              rightNum: a ? a.newNum : null,
              rightKind: a ? 'add' : 'empty',
              rightHtml: a ? a.html : ''
            });
          }
        }
      }

      return { header: hunk.header, patch: hunk.patch, rows: splitRows };
    });
  });

  stageHunk(patch: string): void {
    const diff = this.store.activeDiff();
    if (!diff || !patch) return;
    this.store.applyHunk(diff.path, patch, false, false, `Stage hunk in ${diff.path}`);
  }

  unstageHunk(patch: string): void {
    const diff = this.store.activeDiff();
    if (!diff || !patch) return;
    this.store.applyHunk(diff.path, patch, true, true, `Unstage hunk in ${diff.path}`);
  }

  discardHunk(patch: string): void {
    const diff = this.store.activeDiff();
    if (!diff || !patch) return;
    if (!window.confirm(`Discard this hunk in "${diff.path}"?`)) return;
    this.store.applyHunk(diff.path, patch, false, true, `Discard hunk in ${diff.path}`);
  }

  private detectLanguage(path: string): string | undefined {
    const ext = path.split('.').pop()?.toLowerCase();
    return ext ? EXT_TO_LANG[ext] : undefined;
  }

  private highlightCode(code: string, lang?: string): SafeHtml {
    if (!code) return '';
    try {
      const html = lang && hljs.getLanguage(lang)
        ? hljs.highlight(code, { language: lang, ignoreIllegals: true }).value
        : hljs.highlightAuto(code).value;
      return this.sanitizer.bypassSecurityTrustHtml(html);
    } catch {
      return code;
    }
  }
}
