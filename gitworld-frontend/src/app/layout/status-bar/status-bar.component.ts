import { ChangeDetectionStrategy, Component, HostListener, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { GitApiService } from '../../core/services/git-api.service';
import { RepoStore } from '../../core/state/repo.store';
import { SmartSessionSummary } from '../../core/models/git.models';

@Component({
  selector: 'app-status-bar',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <footer class="status-bar">
      <div class="sb-left">
        @if (store.activeTab(); as tab) {
          <span class="sb-item path" [title]="tab.path">{{ tab.path }}</span>
          @if (store.status(); as st) {
            @if (st.ahead > 0 || st.behind > 0) {
              <span class="sb-sync">↑{{ st.ahead }} ↓{{ st.behind }}</span>
            }
          }
        } @else {
          <span class="sb-item">Ready</span>
        }
      </div>

      <div class="sb-center">
        GitWorld is product of
        <a class="company-link" href="https://san-soft.pl" target="_blank" rel="noopener noreferrer">
          San-SOFT sp. z o.o.
        </a>
      </div>

      <div class="sb-right">
        @if (store.busyAction(); as busy) {
          <div class="pending-pill">
            <span class="spinner"></span>
            <span class="pending-text">Pending: {{ busy }}...</span>
            <button class="stop-btn" (click)="store.cancelActiveAction()" title="Stop running Git operation">
              <lucide-icon name="square" [size]="10"></lucide-icon>
              <span>Stop</span>
            </button>
          </div>
        } @else {
          @if (store.smartSessionId(); as sid) {
            <div class="mcp-wrap" (click)="$event.stopPropagation()">
              <div class="mcp-split">
                <button
                  type="button"
                  class="mcp-pill mcp-main"
                  (click)="copySessionIdOnly(sid)"
                  title="Copy Smart Session ID"
                >
                  <lucide-icon name="sparkles" [size]="11"></lucide-icon>
                  <span>MCP</span>
                </button>
                <button
                  type="button"
                  class="mcp-pill mcp-caret"
                  (click)="toggleMcpMenu()"
                  title="More MCP copy options (short prompt / full config)"
                >
                  <lucide-icon name="chevron-up" [size]="10"></lucide-icon>
                </button>
              </div>

              @if (mcpMenuOpen()) {
                <div class="mcp-menu">
                  <button type="button" class="mcp-menu-item" (click)="copySessionIdOnly(sid)">
                    Copy Session ID ({{ sid }})
                  </button>
                  <button type="button" class="mcp-menu-item" (click)="copySmartViewLink(sid)">
                    Copy SmartView Link
                  </button>
                  <button type="button" class="mcp-menu-item" (click)="copyShortMcpPrompt(sid)">
                    Copy Short Agent Prompt
                  </button>
                  <button type="button" class="mcp-menu-item highlight" (click)="copyFullMcpPrompt(sid)">
                    Copy Full MCP Config + Prompt
                  </button>
                </div>
              }
            </div>
            <div class="session-pill-group">
              <button
                type="button"
                class="session-pill"
                [attr.data-gitworld-session]="sid"
                data-gitworld-mcp="gitworld"
                [attr.aria-label]="'GitWorld Smart Session ' + sid + ' (MCP enabled: list_reviews, wait_for_review, reply_to_review)'"
                (click)="store.reviewDrawerOpen.set(!store.reviewDrawerOpen())"
                title="Toggle Smart Session review comments"
              >
                <lucide-icon name="message-square" [size]="11"></lucide-icon>
                <span>Session {{ sid }} ({{ store.openSessionReviews().length }})</span>
              </button>
              <button
                type="button"
                class="session-close-btn"
                (click)="store.leaveSmartSession()"
                title="Close active Smart Session"
              >
                <lucide-icon name="x" [size]="10"></lucide-icon>
              </button>
            </div>
          } @else {
            <div class="smartsession-wrap" (click)="$event.stopPropagation()">
              <button
                type="button"
                class="smartview-pill"
                (click)="toggleSessionMenu()"
                title="Manage or create Smart Sessions"
              >
                <lucide-icon name="external-link" [size]="11"></lucide-icon>
                <span>Smart Session</span>
                <lucide-icon name="chevron-up" [size]="11"></lucide-icon>
              </button>

              @if (sessionMenuOpen()) {
                <div class="smartsession-menu">
                  <button type="button" class="ssm-new-btn" (click)="createNewSession()">
                    <lucide-icon name="plus" [size]="12"></lucide-icon>
                    <span>New Smart Session</span>
                  </button>

                  <div class="ssm-divider"></div>

                  @if (loadingSessions()) {
                    <div class="ssm-empty">Loading sessions...</div>
                  } @else if (sessions().length === 0) {
                    <div class="ssm-empty">No previous sessions</div>
                  } @else {
                    <div class="ssm-list">
                      @for (s of sessions(); track s.id) {
                        <div class="ssm-row" (click)="copyExistingSession(s.id)" title="Click to copy Smart Session link">
                          <div class="ssm-info">
                            <span class="ssm-title">{{ s.title }}</span>
                            @if (s.openCount > 0) {
                              <span class="ssm-badge">{{ s.openCount }} open</span>
                            }
                          </div>
                          <button
                            type="button"
                            class="ssm-trash"
                            title="Delete session"
                            (click)="$event.stopPropagation(); deleteSession(s.id)"
                          >
                            <lucide-icon name="trash-2" [size]="12"></lucide-icon>
                          </button>
                        </div>
                      }
                    </div>
                  }
                </div>
              }
            </div>
          }
          @if (store.activeProfile(); as prof) {
            <button class="profile-pill" (click)="store.settingsOpen.set(true)" title="Active Git Profile (click to manage)">
              <span>Profile: {{ prof.label }}</span>
              @if (prof.githubConnected) {
                <span class="prof-user">(&#64;{{ prof.githubUser }})</span>
              }
            </button>
          } @else {
            <span class="sb-idle">Idle</span>
          }
        }
      </div>
    </footer>
  `,
  styles: [`
    .status-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 26px;
      padding: 0 12px;
      background: var(--bg-bar);
      border-top: 1px solid var(--border-color);
      font-size: 11px;
      color: var(--text-muted);
      flex-shrink: 0;
    }
    .sb-left {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .sb-center {
      flex: 0 0 auto;
      text-align: center;
      color: var(--text-secondary);
      font-size: 11px;
      padding: 0 12px;
    }
    .company-link {
      color: var(--accent-blue);
      text-decoration: none;
      font-weight: 600;
    }
    .company-link:hover {
      text-decoration: underline;
    }
    .sb-item.path {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 360px;
    }
    .sb-sync {
      font-family: var(--font-mono);
      color: var(--accent-purple);
    }
    .sb-right {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
    }
    .pending-pill {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 1px 8px;
      border-radius: 4px;
      background: rgba(210, 153, 34, 0.16);
      border: 1px solid rgba(210, 153, 34, 0.4);
      color: #f0b44c;
    }
    .spinner {
      width: 10px;
      height: 10px;
      border: 2px solid rgba(240, 180, 76, 0.35);
      border-top-color: #f0b44c;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    .stop-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 6px;
      border-radius: 3px;
      background: rgba(248, 81, 73, 0.25);
      color: #ffdcd7;
      font-weight: 700;
      font-size: 10.5px;
    }
    .stop-btn:hover {
      background: var(--accent-red);
      color: #ffffff;
    }
    .profile-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 8px;
      border-radius: 4px;
      background: rgba(120, 183, 234, 0.12);
      color: var(--accent-blue);
      font-size: 11px;
    }
    .profile-pill:hover {
      background: rgba(120, 183, 234, 0.22);
    }
    .smartview-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 8px;
      border-radius: 4px;
      background: rgba(63, 185, 80, 0.14);
      border: 1px solid rgba(63, 185, 80, 0.35);
      color: #56d364;
      font-size: 11px;
      font-weight: 600;
    }
    .smartview-pill:hover {
      background: rgba(63, 185, 80, 0.25);
    }
    .session-pill-group {
      display: inline-flex;
      align-items: center;
    }
    .session-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 1px 8px;
      border-radius: 4px 0 0 4px;
      background: rgba(137, 87, 229, 0.16);
      border: 1px solid rgba(137, 87, 229, 0.42);
      color: #d2a8ff;
      font-size: 11px;
      font-weight: 600;
    }
    .session-pill:hover {
      background: rgba(137, 87, 229, 0.28);
    }
    .session-close-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 2px 5px;
      border-radius: 0 4px 4px 0;
      background: rgba(137, 87, 229, 0.16);
      border: 1px solid rgba(137, 87, 229, 0.42);
      border-left: none;
      color: #d2a8ff;
    }
    .session-close-btn:hover {
      background: rgba(248, 81, 73, 0.28);
      color: #ff948d;
    }
    .mcp-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
    }
    .mcp-split {
      display: inline-flex;
      align-items: center;
      border-radius: 4px;
      box-shadow: 0 0 10px rgba(245, 196, 81, 0.35);
    }
    .mcp-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 7px;
      background: rgba(245, 196, 81, 0.16);
      border: 1px solid rgba(245, 196, 81, 0.65);
      color: #ffd866;
      font-size: 11px;
      font-weight: 700;
    }
    .mcp-main {
      border-radius: 4px 0 0 4px;
    }
    .mcp-caret {
      border-left: none;
      border-radius: 0 4px 4px 0;
      padding: 1px 4px;
    }
    .mcp-pill:hover {
      background: rgba(245, 196, 81, 0.28);
    }
    .mcp-menu {
      position: absolute;
      right: 0;
      bottom: calc(100% + 6px);
      width: 230px;
      background: var(--bg-panel);
      border: 1px solid rgba(245, 196, 81, 0.45);
      border-radius: 7px;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
      padding: 5px;
      z-index: 120;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .mcp-menu-item {
      padding: 6px 8px;
      border-radius: 5px;
      font-size: 11.5px;
      color: var(--text-primary);
      text-align: left;
    }
    .mcp-menu-item:hover {
      background: rgba(255, 255, 255, 0.08);
    }
    .mcp-menu-item.highlight {
      color: #ffd866;
      font-weight: 600;
    }
    :host-context([data-theme='light']) .mcp-pill {
      background: rgba(180, 120, 0, 0.14);
      border-color: rgba(180, 120, 0, 0.55);
      color: #92400e;
    }
    :host-context([data-theme='light']) .mcp-pill:hover {
      background: rgba(180, 120, 0, 0.24);
    }
    :host-context([data-theme='light']) .mcp-menu-item.highlight {
      color: #92400e;
    }
    :host-context([data-theme='light']) .session-pill {
      color: #6d28d9;
      background: rgba(124, 58, 237, 0.12);
      border-color: rgba(124, 58, 237, 0.4);
    }
    @keyframes mcpGlow {
      0%, 100% { box-shadow: 0 0 8px rgba(245, 196, 81, 0.28); }
      50% { box-shadow: 0 0 14px rgba(245, 196, 81, 0.58); }
    }
    .smartsession-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
    }
    .smartsession-menu {
      position: absolute;
      right: 0;
      bottom: calc(100% + 6px);
      width: 280px;
      background: var(--bg-panel);
      border: 1px solid var(--border-color);
      border-radius: 7px;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
      padding: 6px;
      z-index: 120;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .ssm-new-btn {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 8px;
      border-radius: 5px;
      background: rgba(63, 185, 80, 0.14);
      border: 1px solid rgba(63, 185, 80, 0.35);
      color: #56d364;
      font-size: 11.5px;
      font-weight: 600;
      text-align: left;
    }
    .ssm-new-btn:hover {
      background: rgba(63, 185, 80, 0.24);
    }
    .ssm-divider {
      height: 1px;
      background: var(--border-color);
      margin: 2px 0;
    }
    .ssm-list {
      max-height: 220px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .ssm-empty {
      padding: 8px;
      text-align: center;
      color: var(--text-muted);
      font-size: 11px;
    }
    .ssm-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 5px 8px;
      border-radius: 5px;
      cursor: pointer;
    }
    .ssm-row:hover {
      background: rgba(255, 255, 255, 0.06);
    }
    .ssm-info {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      flex: 1;
    }
    .ssm-title {
      color: var(--text-primary);
      font-size: 11.5px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ssm-badge {
      padding: 0 5px;
      border-radius: 8px;
      font-size: 9.5px;
      background: rgba(210, 153, 34, 0.2);
      color: #f0b44c;
      flex-shrink: 0;
    }
    .ssm-trash {
      padding: 3px;
      border-radius: 4px;
      color: var(--text-muted);
      flex-shrink: 0;
    }
    .ssm-trash:hover {
      color: #ff948d;
      background: rgba(248, 81, 73, 0.2);
    }
    .prof-user {
      color: var(--text-secondary);
    }
  `]
})
export class StatusBarComponent {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);

  readonly sessionMenuOpen = signal(false);
  readonly mcpMenuOpen = signal(false);
  readonly loadingSessions = signal(false);
  readonly sessions = signal<SmartSessionSummary[]>([]);

  @HostListener('document:click')
  closeMenu(): void {
    if (this.sessionMenuOpen()) {
      this.sessionMenuOpen.set(false);
    }
    if (this.mcpMenuOpen()) {
      this.mcpMenuOpen.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.sessionMenuOpen.set(false);
    this.mcpMenuOpen.set(false);
  }

  toggleMcpMenu(): void {
    this.mcpMenuOpen.set(!this.mcpMenuOpen());
  }

  async toggleSessionMenu(): Promise<void> {
    const next = !this.sessionMenuOpen();
    this.sessionMenuOpen.set(next);
    if (next) {
      await this.refreshSessions();
    }
  }

  private async refreshSessions(): Promise<void> {
    this.loadingSessions.set(true);
    try {
      const list = await firstValueFrom(this.api.listSmartSessions());
      this.sessions.set(list);
    } catch {
      this.sessions.set([]);
    } finally {
      this.loadingSessions.set(false);
    }
  }

  async createNewSession(): Promise<void> {
    this.sessionMenuOpen.set(false);
    try {
      const url = await this.store.createSmartSessionAndGetUrl();
      await this.copyUrl(url, 'Created & copied new Smart Session link');
    } catch {
      this.store.showToast('error', 'Failed to create Smart Session');
    }
  }

  async copyExistingSession(sessionId: string): Promise<void> {
    this.sessionMenuOpen.set(false);
    this.store.attachSmartSession(sessionId);
    const url = this.store.buildSmartSessionUrl(sessionId);
    await this.copyUrl(url, `Attached & copied Smart Session ${sessionId}`);
  }

  async copySessionIdOnly(sessionId: string): Promise<void> {
    this.mcpMenuOpen.set(false);
    await this.copyUrl(sessionId, 'Copied Smart Session ID');
  }

  async copySmartViewLink(sessionId: string): Promise<void> {
    this.mcpMenuOpen.set(false);
    const url = this.store.buildSmartSessionUrl(sessionId);
    await this.copyUrl(url, 'Copied SmartView link');
  }

  async copyShortMcpPrompt(sessionId: string): Promise<void> {
    this.mcpMenuOpen.set(false);
    const repoPath = this.store.activeTab()?.path || this.store.activeSession()?.repoPath || '';
    const repoLine = repoPath ? ` (repo: ${repoPath})` : '';
    const prompt = `GitWorld MCP Smart Session ID: ${sessionId}${repoLine}`;
    await this.copyUrl(prompt, 'Copied MCP session prompt');
  }

  async copyFullMcpPrompt(sessionId: string): Promise<void> {
    this.mcpMenuOpen.set(false);
    let command = 'node';
    let args = ['/home/sangtraceur/projects/gitworld/gitworld-mcp/index.mjs'];
    try {
      const info = await firstValueFrom(this.api.getMcpInfo());
      if (info?.command) command = info.command;
      if (Array.isArray(info?.args) && info.args.length > 0) args = info.args;
    } catch {
    }
    const repoPath = this.store.activeTab()?.path || this.store.activeSession()?.repoPath || '';
    const mcpSnippet = JSON.stringify({
      mcpServers: {
        gitworld: { command, args }
      }
    }, null, 2);
    const repoLine = repoPath ? ` (repo: ${repoPath})` : '';
    const prompt = [
      'Connect GitWorld MCP:',
      mcpSnippet,
      '',
      `Smart Session ID: ${sessionId}${repoLine}`
    ].join('\n');
    await this.copyUrl(prompt, 'Copied MCP connection config');
  }

  async deleteSession(sessionId: string): Promise<void> {
    try {
      await firstValueFrom(this.api.deleteSmartSession(sessionId));
      this.sessions.update(list => list.filter(s => s.id !== sessionId));
      this.store.showToast('info', `Deleted session ${sessionId}`);
    } catch {
      this.store.showToast('error', 'Failed to delete session');
    }
  }

  private async copyUrl(url: string, label: string): Promise<void> {
    try {
      const desktop = (window as any).gitworldDesktop;
      if (desktop?.copyText) {
        await desktop.copyText(url);
      } else {
        await navigator.clipboard.writeText(url);
      }
      this.store.showToast('success', `${label}:\n${url}`);
    } catch {
      this.store.showToast('info', url);
    }
  }
}
