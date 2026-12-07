import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, effect, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { GitApiService } from '../../core/services/git-api.service';
import { RepoStore } from '../../core/state/repo.store';

@Component({
  selector: 'app-terminal-drawer',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="terminal-drawer">
      <div class="terminal-header">
        <span>Terminal — {{ store.activeTab()?.path }}</span>
        <div class="term-actions">
          <button (click)="store.openExternalTerminal()">↗ External</button>
          <button (click)="store.toggleTerminal()">× Hide</button>
        </div>
      </div>
      <div #termHost class="terminal-host"></div>
    </div>
  `,
  styles: [`
    .terminal-drawer {
      display: flex;
      flex-direction: column;
      height: 240px;
      background: var(--bg-bar);
      border-top: 1px solid var(--border-color);
      flex-shrink: 0;
    }
    .terminal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 28px;
      padding: 0 12px;
      background: var(--bg-panel);
      border-bottom: 1px solid var(--border-color);
      font-size: 11px;
      color: var(--text-secondary);
    }
    .term-actions {
      display: flex;
      gap: 6px;
    }
    .term-actions button {
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.08);
      color: var(--text-primary);
    }
    .terminal-host {
      flex: 1;
      padding: 4px 8px;
      overflow: hidden;
    }
  `]
})
export class TerminalDrawerComponent implements AfterViewInit, OnDestroy {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);

  @ViewChild('termHost', { static: true }) termHost!: ElementRef<HTMLDivElement>;

  private term?: Terminal;
  private fitAddon?: FitAddon;
  private ws?: WebSocket;
  private resizeObserver?: ResizeObserver;

  constructor() {
    effect(() => {
      const repoId = this.store.activeTabId();
      if (this.term && repoId) {
        this.connect(repoId);
      }
    });
  }

  ngAfterViewInit(): void {
    this.term = new Terminal({
      fontSize: 12.5,
      fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
      theme: {
        background: '#070b12',
        foreground: '#e8f1fc'
      },
      cursorBlink: true
    });
    this.fitAddon = new FitAddon();
    this.term.loadAddon(this.fitAddon);
    this.term.open(this.termHost.nativeElement);
    this.fitAddon.fit();

    this.term.onData((data) => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(data);
      }
    });

    this.resizeObserver = new ResizeObserver(() => {
      this.fitAddon?.fit();
      if (this.ws && this.ws.readyState === WebSocket.OPEN && this.term) {
        this.ws.send(JSON.stringify({ type: 'resize', cols: this.term.cols, rows: this.term.rows }));
      }
    });
    this.resizeObserver.observe(this.termHost.nativeElement);

    const repoId = this.store.activeTabId();
    if (repoId) {
      this.connect(repoId);
    }
  }

  private connect(repoId: string): void {
    this.ws?.close();
    this.term?.clear();
    const token = this.api.getToken();
    const tokenParam = token ? `&token=${encodeURIComponent(token)}` : '';
    const url = `${this.api.getWsBaseUrl()}/ws/terminal?repoId=${encodeURIComponent(repoId)}${tokenParam}`;
    this.ws = new WebSocket(url);
    this.ws.onopen = () => {
      this.fitAddon?.fit();
      if (this.term) {
        this.ws?.send(JSON.stringify({ type: 'resize', cols: this.term.cols, rows: this.term.rows }));
      }
    };
    this.ws.onmessage = (ev) => {
      this.term?.write(ev.data);
    };
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.ws?.close();
    this.term?.dispose();
  }
}
