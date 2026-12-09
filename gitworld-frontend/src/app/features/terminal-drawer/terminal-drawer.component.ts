import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, QueryList, ViewChildren, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LucideAngularModule } from 'lucide-angular';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { GitApiService } from '../../core/services/git-api.service';
import { TerminalTab } from '../../core/models/git.models';
import { RepoStore } from '../../core/state/repo.store';

interface TermSession {
  tabId: string;
  term: Terminal;
  fitAddon: FitAddon;
  ws: WebSocket;
  resizeObserver: ResizeObserver;
  hostEl: HTMLDivElement;
  cleanup: () => void;
}

@Component({
  selector: 'app-terminal-drawer',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="terminal-drawer" [style.height.px]="height()">
      <div class="term-resizer" (mousedown)="startResize($event)" title="Drag to resize terminal"></div>
      <div class="terminal-header">
        <div class="term-tabs">
          @for (tab of repoTabs(); track tab.id) {
            <div
              class="term-tab"
              [class.active]="tab.id === activeTabId()"
              [class.ai-tab]="tab.isAi"
              (click)="store.selectTerminalTab(tab.id)"
              [title]="tab.isAi ? 'AI Agent Terminal' : 'Terminal'"
            >
              @if (tab.isAi) {
                <span class="ai-sparkle-badge">
                  <lucide-icon name="sparkles" [size]="11" class="sparkle-ic"></lucide-icon>
                  <span>AI</span>
                </span>
              } @else {
                <lucide-icon name="terminal" [size]="11" class="term-ic"></lucide-icon>
                <span>{{ tab.title }}</span>
              }
              <button
                type="button"
                class="tab-close"
                (click)="$event.stopPropagation(); store.closeTerminalTab(tab.id)"
                title="Close terminal tab"
              >
                ×
              </button>
            </div>
          }
          <button
            type="button"
            class="term-add-btn"
            (click)="store.addTerminalTab(false)"
            title="New terminal tab"
          >
            <lucide-icon name="plus" [size]="13"></lucide-icon>
          </button>
        </div>

        <div class="term-actions">
          <span class="repo-path-hint">{{ store.activeTab()?.path }}</span>
          <button type="button" (click)="store.toggleTerminal()" title="Hide terminal">× Hide</button>
        </div>
      </div>

      <div class="terminal-hosts">
        @for (tab of store.terminalTabs(); track tab.id) {
          <div
            #termPane
            class="terminal-host"
            [attr.data-tab-id]="tab.id"
            [style.display]="tab.repoId === store.activeTabId() && tab.id === activeTabId() ? 'block' : 'none'"
          ></div>
        }
      </div>
    </div>
  `,
  styles: [`
    .terminal-drawer {
      position: relative;
      display: flex;
      flex-direction: column;
      background: var(--bg-bar);
      border-top: 1px solid var(--border-color);
      flex-shrink: 0;
      contain: layout style;
    }
    .term-resizer {
      position: absolute;
      top: -4px;
      left: 0;
      right: 0;
      height: 7px;
      cursor: row-resize;
      z-index: 5;
    }
    .term-resizer:hover::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      top: 3px;
      height: 2px;
      background: var(--accent-blue);
    }
    .terminal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 30px;
      padding: 0 8px;
      background: var(--bg-panel);
      border-bottom: 1px solid var(--border-color);
      font-size: 11px;
      color: var(--text-secondary);
      gap: 8px;
    }
    .term-tabs {
      display: flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
      overflow-x: auto;
    }
    .term-tab {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 22px;
      padding: 0 8px;
      border-radius: 5px;
      background: var(--surface-subtle);
      border: 1px solid transparent;
      color: var(--text-secondary);
      cursor: pointer;
      user-select: none;
      white-space: nowrap;
      font-size: 11px;
    }
    .term-tab:hover {
      background: var(--surface-soft);
      color: var(--text-primary);
    }
    .term-tab.active {
      background: rgba(56, 189, 248, 0.14);
      border-color: rgba(56, 189, 248, 0.35);
      color: var(--text-primary);
    }
    .term-tab.ai-tab {
      background: linear-gradient(135deg, rgba(56, 189, 248, 0.14), rgba(168, 85, 247, 0.18));
      border-color: rgba(168, 85, 247, 0.35);
      color: #f3e8ff;
    }
    :host-context([data-theme='light']) .term-tab.ai-tab {
      color: #5b21b6;
      border-color: rgba(124, 58, 237, 0.45);
    }
    .term-tab.ai-tab.active {
      background: linear-gradient(135deg, rgba(56, 189, 248, 0.24), rgba(168, 85, 247, 0.32));
      border-color: rgba(192, 132, 252, 0.7);
      box-shadow: 0 0 10px rgba(168, 85, 247, 0.28);
    }
    .ai-sparkle-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-weight: 800;
      letter-spacing: 0.04em;
      background: linear-gradient(90deg, #7dd3fc, #e879f9, #7dd3fc);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    :host-context([data-theme='light']) .ai-sparkle-badge {
      background: linear-gradient(90deg, #0284c7, #7c3aed, #0284c7);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    .sparkle-ic {
      color: #e879f9;
    }
    .term-ic {
      opacity: 0.75;
    }
    .tab-close {
      margin-left: 2px;
      width: 14px;
      height: 14px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 3px;
      font-size: 12px;
      line-height: 1;
      color: var(--text-muted);
    }
    .tab-close:hover {
      background: rgba(248, 81, 73, 0.25);
      color: #ffdcd7;
    }
    .term-add-btn {
      width: 22px;
      height: 22px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 5px;
      color: var(--text-secondary);
      background: var(--surface-subtle);
      flex-shrink: 0;
    }
    .term-add-btn:hover {
      background: var(--surface-strong);
      color: var(--text-primary);
    }
    .term-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .repo-path-hint {
      color: var(--text-muted);
      font-size: 10.5px;
      max-width: 240px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .term-actions button {
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 4px;
      background: var(--surface-soft);
      color: var(--text-primary);
    }
    .terminal-hosts {
      flex: 1;
      min-height: 0;
      position: relative;
      background: #070b12;
      contain: layout style;
    }
    .terminal-host {
      width: 100%;
      height: 100%;
      padding: 4px 8px;
      overflow: hidden;
      contain: strict;
    }
  `]
})
export class TerminalDrawerComponent implements AfterViewInit, OnDestroy {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);
  private readonly ngZone = inject(NgZone);
  readonly height = signal(240);
  private dragCleanup: (() => void) | null = null;

  readonly repoTabs = computed(() => {
    const repoId = this.store.activeTabId();
    return repoId ? this.store.terminalTabs().filter(t => t.repoId === repoId) : [];
  });

  readonly activeTabId = computed(() => {
    const tabs = this.repoTabs();
    const cur = this.store.activeTerminalTabId();
    if (cur && tabs.some(t => t.id === cur)) return cur;
    return tabs.length > 0 ? tabs[0].id : null;
  });

  @ViewChildren('termPane') termPanes!: QueryList<ElementRef<HTMLDivElement>>;

  private readonly sessions = new Map<string, TermSession>();
  private viewReady = false;

  constructor() {
    effect(() => {
      this.store.terminalTabs();
      this.activeTabId();
      if (this.viewReady) {
        queueMicrotask(() => this.syncSessions());
      }
    });
  }

  startResize(event: MouseEvent): void {
    event.preventDefault();
    this.dragCleanup?.();
    const startY = event.clientY;
    const startHeight = this.height();
    let rafId: number | null = null;
    let latestY = startY;

    this.ngZone.runOutsideAngular(() => {
      const applyHeight = () => {
        rafId = null;
        const dy = latestY - startY;
        const maxH = Math.max(200, window.innerHeight - 180);
        const nextH = Math.max(110, Math.min(maxH, startHeight - dy));
        this.ngZone.run(() => this.height.set(nextH));
      };

      const onMove = (e: MouseEvent) => {
        latestY = e.clientY;
        if (rafId === null) {
          rafId = requestAnimationFrame(applyHeight);
        }
      };

      const onUp = () => {
        cleanup();
      };

      const cleanup = () => {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        if (this.dragCleanup === cleanup) {
          this.dragCleanup = null;
        }
      };

      this.dragCleanup = cleanup;
      document.addEventListener('mousemove', onMove, { passive: true });
      document.addEventListener('mouseup', onUp, { once: true });
    });
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.syncSessions();
    this.termPanes.changes.subscribe(() => this.syncSessions());
  }

  private syncSessions(): void {
    const tabs = this.store.terminalTabs();
    const validIds = new Set(tabs.map(t => t.id));

    for (const [id, sess] of this.sessions.entries()) {
      if (!validIds.has(id)) {
        this.disposeSession(sess);
        this.sessions.delete(id);
      }
    }

    if (!this.termPanes) return;
    const paneMap = new Map<string, HTMLDivElement>();
    for (const ref of this.termPanes.toArray()) {
      const id = ref.nativeElement.getAttribute('data-tab-id');
      if (id) paneMap.set(id, ref.nativeElement);
    }

    for (const tab of tabs) {
      if (!this.sessions.has(tab.id)) {
        const hostEl = paneMap.get(tab.id);
        if (hostEl) {
          this.sessions.set(tab.id, this.createSession(tab, hostEl));
        }
      }
    }

    const activeId = this.activeTabId();
    if (activeId) {
      const activeSess = this.sessions.get(activeId);
      if (activeSess) {
        this.ngZone.runOutsideAngular(() => {
          requestAnimationFrame(() => {
            activeSess.fitAddon.fit();
            if (activeSess.ws.readyState === WebSocket.OPEN) {
              activeSess.ws.send(JSON.stringify({ type: 'resize', cols: activeSess.term.cols, rows: activeSess.term.rows }));
            }
            activeSess.term.focus();
          });
        });
      }
    }
  }

  private createSession(tab: TerminalTab, hostEl: HTMLDivElement): TermSession {
    return this.ngZone.runOutsideAngular(() => {
      const term = new Terminal({
        fontSize: 12.5,
        fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
        scrollback: 2000,
        fastScrollModifier: 'alt',
        theme: {
          background: '#070b12',
          foreground: '#e8f1fc'
        },
        cursorBlink: true
      });
      const fitAddon = new FitAddon();
      term.loadAddon(fitAddon);
      term.open(hostEl);
      try {
        const webgl = new WebglAddon();
        webgl.onContextLoss(() => {
          try {
            webgl.dispose();
          } catch {
          }
        });
        term.loadAddon(webgl);
      } catch {
      }
      fitAddon.fit();

      const token = this.api.getToken();
      const tokenParam = token ? `&token=${encodeURIComponent(token)}` : '';
      const url = `${this.api.getWsBaseUrl()}/ws/terminal?repoId=${encodeURIComponent(tab.repoId)}${tokenParam}`;
      const ws = new WebSocket(url);

      let lastCols = term.cols;
      let lastRows = term.rows;
      let initialSent = false;
      let initialTimer: ReturnType<typeof setTimeout> | null = null;
      let writeBuffer = '';
      let writeRafId: number | null = null;
      let resizeTimer: ReturnType<typeof setTimeout> | null = null;

      const flushWrites = () => {
        writeRafId = null;
        if (writeBuffer.length > 0) {
          const chunk = writeBuffer;
          writeBuffer = '';
          term.write(chunk);
        }
      };

      const sendResizeIfNeeded = () => {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (term.cols !== lastCols || term.rows !== lastRows) {
          lastCols = term.cols;
          lastRows = term.rows;
          ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
        }
      };

      ws.onopen = () => {
        fitAddon.fit();
        lastCols = term.cols;
        lastRows = term.rows;
        ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
        if (tab.initialCommand && !initialSent) {
          initialSent = true;
          const cmd = tab.initialCommand;
          initialTimer = setTimeout(() => {
            initialTimer = null;
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(cmd + '\r');
            }
          }, 160);
        }
      };

      ws.onmessage = (ev) => {
        if (typeof ev.data === 'string') {
          writeBuffer += ev.data;
          if (writeRafId === null) {
            writeRafId = requestAnimationFrame(flushWrites);
          }
        }
      };

      term.onData((data) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(data);
        }
      });

      const resizeObserver = new ResizeObserver(() => {
        if (hostEl.style.display === 'none') return;
        if (resizeTimer !== null) {
          clearTimeout(resizeTimer);
        }
        resizeTimer = setTimeout(() => {
          resizeTimer = null;
          if (hostEl.style.display === 'none') return;
          fitAddon.fit();
          sendResizeIfNeeded();
        }, 120);
      });
      resizeObserver.observe(hostEl);

      const cleanup = () => {
        if (initialTimer !== null) {
          clearTimeout(initialTimer);
          initialTimer = null;
        }
        if (writeRafId !== null) {
          cancelAnimationFrame(writeRafId);
          writeRafId = null;
        }
        if (resizeTimer !== null) {
          clearTimeout(resizeTimer);
          resizeTimer = null;
        }
        writeBuffer = '';
      };

      return { tabId: tab.id, term, fitAddon, ws, resizeObserver, hostEl, cleanup };
    });
  }

  private disposeSession(sess: TermSession): void {
    sess.cleanup();
    sess.resizeObserver.disconnect();
    sess.ws.close();
    sess.term.dispose();
  }

  ngOnDestroy(): void {
    this.dragCleanup?.();
    for (const sess of this.sessions.values()) {
      this.disposeSession(sess);
    }
    this.sessions.clear();
  }
}
