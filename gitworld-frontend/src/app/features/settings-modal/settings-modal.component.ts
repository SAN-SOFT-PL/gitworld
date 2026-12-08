import { Component, OnDestroy, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { GitApiService } from '../../core/services/git-api.service';
import { GitProfile } from '../../core/models/git.models';
import { RepoStore } from '../../core/state/repo.store';

@Component({
  selector: 'app-settings-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    @if (store.settingsOpen()) {
      <div class="modal-backdrop" (click)="close()">
        <div class="modal-card" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <span>Settings &amp; Profiles</span>
            <button class="close-x" (click)="close()">
              <lucide-icon name="x" [size]="15"></lucide-icon>
            </button>
          </div>

          <div class="modal-body">
            <!-- PROFILES SECTION -->
            <div class="field-group section-box">
              <div class="section-top">
                <label class="field-label">Git Accounts &amp; SSH Profiles</label>
                <span class="field-hint">Connect multiple GitHub / SSH profiles and switch the active one.</span>
              </div>

              <div class="profiles-list">
                @for (p of store.settings().profiles; track p.id) {
                  <div class="profile-card" [class.active]="p.id === store.settings().activeProfileId">
                    <div class="profile-head">
                      <div class="profile-title-row">
                        @if (p.id === store.settings().activeProfileId) {
                          <span class="active-badge">Active</span>
                        }
                        <input
                          type="text"
                          class="profile-name-input"
                          [value]="p.label"
                          (blur)="updateProfileLabel(p, $any($event.target).value)"
                          (keydown.enter)="$any($event.target).blur()"
                          placeholder="Profile name"
                          title="Click to rename profile"
                        />
                        @if (p.githubConnected) {
                          <span class="connected-badge">&#64;{{ p.githubUser }}</span>
                        }
                      </div>

                      <div class="profile-actions">
                        @if (p.id !== store.settings().activeProfileId) {
                          <button class="btn-secondary sm" type="button" (click)="activateProfile(p.id)">
                            Set Active
                          </button>
                        }
                        @if (p.githubConnected) {
                          <button
                            class="btn-secondary sm"
                            type="button"
                            (click)="syncToSystemGit(p.id)"
                            title="Save token to OS Git Credential Manager for external terminals"
                          >
                            Save to System Git
                          </button>
                        }
                        <button class="btn-danger sm" type="button" (click)="deleteProfile(p.id)" title="Delete profile">
                          <lucide-icon name="trash-2" [size]="12"></lucide-icon>
                        </button>
                      </div>
                    </div>

                    <div class="ssh-row">
                      <input
                        type="text"
                        [ngModel]="p.sshKeyPath"
                        (ngModelChange)="updateSshDraft(p, $event)"
                        placeholder="SSH key: System default (~/.ssh / ssh-agent)"
                      />
                      <button class="btn-secondary sm" type="button" (click)="browseSshKeyForProfile(p)">
                        Browse...
                      </button>
                      @if (p.sshKeyPath) {
                        <button class="btn-secondary sm" type="button" (click)="clearSshKeyForProfile(p)" title="Reset to system default">
                          Default
                        </button>
                      }
                    </div>
                  </div>
                }
                @if (store.settings().profiles.length === 0) {
                  <div class="empty-profiles">
                    No profiles yet. Connect a GitHub account or add an SSH profile below.
                  </div>
                }
              </div>

              <!-- ADD NEW PROFILE -->
              <div class="add-profile-row">
                <input
                  type="text"
                  class="label-input"
                  [ngModel]="newProfileLabel()"
                  (ngModelChange)="newProfileLabel.set($event)"
                  placeholder="Profile name (e.g. Work, Personal)"
                />
                <button
                  class="btn-primary"
                  type="button"
                  [disabled]="oauthPending()"
                  (click)="startGithubOAuth()"
                >
                  {{ oauthPending() ? 'Waiting for GitHub...' : '+ Connect GitHub' }}
                </button>
                <button
                  class="btn-secondary"
                  type="button"
                  (click)="addSshOnlyProfile()"
                >
                  + Add SSH Profile
                </button>
              </div>

              @if (oauthError(); as err) {
                <div class="oauth-error">{{ err }}</div>
              }

              @if (deviceCodeInfo(); as info) {
                <div class="device-box">
                  <div class="device-top">
                    <span>Code copied! Paste (Ctrl+V) on GitHub:</span>
                    <code class="device-code">{{ info.userCode }}</code>
                  </div>
                  <div class="device-actions">
                    <button class="btn-secondary sm" type="button" (click)="copyCode(info.userCode)">Copy</button>
                    <a class="open-link" [href]="info.verificationUri" target="_blank" rel="noopener noreferrer">
                      Open GitHub ↗
                    </a>
                  </div>
                </div>
              }
            </div>

            <!-- AI AGENT TERMINAL COMMAND -->
            <div class="field-group section-box">
              <div class="section-top">
                <label class="field-label">AI Agent Terminal Command</label>
                <span class="field-hint">
                  Command run when clicking <strong>AI</strong>. Placeholders: <code>&#123;dir&#125;</code> / <code>&#123;path&#125;</code> (repo folder), <code>&#123;branch&#125;</code>.
                </span>
              </div>
              <input
                type="text"
                class="text-input"
                [ngModel]="aiCommand()"
                (ngModelChange)="aiCommand.set($event)"
                placeholder="e.g. codex -C {dir}, claude --append-system-prompt 'Session {session}', or agy {dir}"
              />
              <div class="preset-row">
                <span class="preset-label">Presets:</span>
                @for (preset of aiPresets; track preset.label) {
                  <button type="button" class="preset-chip" (click)="aiCommand.set(preset.cmd)" [title]="preset.cmd">
                    {{ preset.label }}
                  </button>
                }
              </div>
            </div>

            <!-- THEME -->
            <div class="field-group">
              <label class="field-label">Appearance / Theme</label>
              <div class="theme-segmented">
                <button
                  type="button"
                  class="theme-opt"
                  [class.active]="theme() === 'dark'"
                  (click)="selectTheme('dark')"
                >
                  Dark
                </button>
                <button
                  type="button"
                  class="theme-opt"
                  [class.active]="theme() === 'light'"
                  (click)="selectTheme('light')"
                >
                  Light
                </button>
                <button
                  type="button"
                  class="theme-opt"
                  [class.active]="theme() === 'system'"
                  (click)="selectTheme('system')"
                >
                  Auto (System)
                </button>
              </div>
            </div>

            <!-- GRAPH LAYOUT -->
            <div class="field-group">
              <label class="field-label">Commit Graph Layout</label>
              <div class="theme-segmented">
                <button
                  type="button"
                  class="theme-opt"
                  [class.active]="store.graphMode() === 'compact'"
                  (click)="store.setGraphMode('compact')"
                >
                  Compact
                </button>
                <button
                  type="button"
                  class="theme-opt"
                  [class.active]="store.graphMode() === 'full'"
                  (click)="store.setGraphMode('full')"
                >
                  Full
                </button>
              </div>
            </div>

            <!-- DEFAULT PULL -->
            <div class="field-group">
              <label class="field-label">Default Pull / Fetch Operation</label>
              <select
                class="select-input"
                [ngModel]="defaultPullMode()"
                (ngModelChange)="defaultPullMode.set($event)"
              >
                <option value="ff-possible">Pull (fast-forward if possible)</option>
                <option value="ff-only">Pull (fast-forward only)</option>
                <option value="rebase">Pull (rebase)</option>
                <option value="fetch">Fetch All</option>
              </select>
            </div>
          </div>

          <div class="modal-footer">
            <button class="btn-secondary" (click)="close()">Close</button>
            <button class="btn-primary" (click)="saveGeneral()">Save</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(4, 7, 12, 0.72);
      backdrop-filter: blur(8px);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 10050;
    }
    .modal-card {
      width: 640px;
      max-width: 94vw;
      max-height: 88vh;
      display: flex;
      flex-direction: column;
      background: var(--bg-panel);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 12px;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
      overflow: hidden;
    }
    .modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 18px;
      background: transparent;
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
      font-weight: 700;
      font-size: 14px;
      letter-spacing: -0.01em;
    }
    .close-x {
      color: var(--text-muted);
      padding: 4px;
      border-radius: 6px;
    }
    .close-x:hover {
      color: var(--text-primary);
      background: rgba(255, 255, 255, 0.06);
    }
    .modal-body {
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 18px;
      overflow-y: auto;
    }
    .section-box {
      padding: 0;
      border-radius: 0;
      background: transparent;
      border: none;
    }
    .section-top {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .field-group {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .field-label {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-primary);
    }
    .field-hint {
      font-size: 11px;
      color: var(--text-muted);
    }
    .profiles-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 250px;
      overflow-y: auto;
    }
    .profile-card {
      padding: 10px 12px;
      border-radius: 9px;
      background: rgba(255, 255, 255, 0.025);
      border: none;
      display: flex;
      flex-direction: column;
      gap: 8px;
      transition: background 0.15s ease;
    }
    .profile-card:hover {
      background: rgba(255, 255, 255, 0.045);
    }
    .profile-card.active {
      background: rgba(120, 183, 234, 0.08);
      box-shadow: inset 3px 0 0 var(--accent-blue);
    }
    .profile-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .profile-title-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: 1;
      min-width: 140px;
    }
    .profile-name-input {
      width: 150px;
      min-width: 90px;
      padding: 2px 6px;
      font-weight: 700;
      font-size: 12.5px;
      color: var(--text-primary);
      background: transparent;
      border: 1px solid transparent;
      border-radius: 4px;
    }
    .profile-name-input:hover {
      border-color: var(--border-color);
    }
    .profile-name-input:focus {
      outline: none;
      background: var(--bg-app);
      border-color: var(--accent-blue);
    }
    .active-badge {
      font-size: 10px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 4px;
      background: rgba(120, 183, 234, 0.2);
      color: var(--accent-blue);
      border: 1px solid rgba(120, 183, 234, 0.4);
    }
    .connected-badge {
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 10px;
      background: rgba(63, 185, 80, 0.16);
      color: var(--accent);
      border: 1px solid rgba(63, 185, 80, 0.35);
    }
    .profile-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .empty-profiles {
      padding: 12px;
      font-size: 12px;
      color: var(--text-muted);
      text-align: center;
    }
    .add-profile-row {
      display: flex;
      gap: 8px;
      padding-top: 6px;
      border-top: none;
      flex-wrap: wrap;
    }
    .label-input {
      flex: 1;
      min-width: 160px;
      padding: 7px 11px;
      font-size: 12px;
      background: rgba(255, 255, 255, 0.045);
      border-color: transparent;
    }
    .ssh-row {
      display: flex;
      gap: 6px;
      align-items: center;
    }
    .ssh-row input {
      flex: 1;
      padding: 6px 9px;
      font-size: 11.5px;
      font-family: var(--font-mono);
      background: rgba(0, 0, 0, 0.24);
      border-color: transparent;
    }
    .ssh-row input:focus {
      background: rgba(0, 0, 0, 0.36);
      border-color: rgba(120, 183, 234, 0.5);
    }
    .device-box {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 6px;
      padding: 10px 12px;
      border-radius: 6px;
      background: var(--bg-panel-alt);
      border: 1px solid var(--accent-blue-mid);
      font-size: 12px;
    }
    .device-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .device-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .device-code {
      font-family: var(--font-mono);
      font-weight: 700;
      font-size: 17px;
      letter-spacing: 1.5px;
      color: var(--accent-blue);
    }
    .open-link {
      margin-left: auto;
      color: var(--accent-blue);
      text-decoration: none;
      font-weight: 600;
    }
    .open-link:hover { text-decoration: underline; }
    .oauth-error {
      margin-top: 6px;
      padding: 8px 10px;
      border-radius: 5px;
      background: rgba(248, 81, 73, 0.16);
      border: 1px solid rgba(248, 81, 73, 0.45);
      color: #ffdcd7;
      font-size: 12px;
    }
    .select-input {
      padding: 8px 11px;
      font-size: 12.5px;
      background: rgba(255, 255, 255, 0.045);
      color: var(--text-primary);
      border: 1px solid transparent;
      border-radius: 7px;
      outline: none;
    }
    .select-input:focus {
      border-color: rgba(120, 183, 234, 0.5);
    }
    .text-input {
      width: 100%;
      padding: 8px 10px;
      background: rgba(0, 0, 0, 0.32);
      color: var(--text-primary);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 7px;
      font-family: var(--font-mono);
      font-size: 12px;
      outline: none;
    }
    .text-input:focus {
      border-color: rgba(120, 183, 234, 0.55);
    }
    .preset-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .preset-label {
      font-size: 11px;
      color: var(--text-muted);
    }
    .preset-chip {
      font-family: var(--font-mono);
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      background: rgba(167, 139, 250, 0.14);
      border: 1px solid rgba(167, 139, 250, 0.35);
      color: #ddd6fe;
    }
    .preset-chip:hover {
      background: rgba(167, 139, 250, 0.25);
      border-color: rgba(167, 139, 250, 0.65);
    }
    .theme-segmented {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
      padding: 4px;
      background: rgba(148, 163, 184, 0.08);
      border: 1px solid var(--border-color);
      border-radius: 8px;
    }
    .theme-opt {
      padding: 7px 10px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      color: var(--text-secondary);
      text-align: center;
    }
    .theme-opt:hover {
      background: var(--bg-hover);
      color: var(--text-primary);
    }
    .theme-opt.active {
      background: var(--accent-blue);
      color: #09101c;
    }
    .modal-footer {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      padding: 12px 18px;
      background: transparent;
      border-top: 1px solid rgba(255, 255, 255, 0.06);
    }
    .btn-secondary {
      padding: 6px 12px;
      border-radius: 7px;
      background: rgba(255, 255, 255, 0.06);
      font-size: 12px;
      color: var(--text-primary);
    }
    .btn-secondary:hover { background: rgba(255, 255, 255, 0.11); }
    .btn-danger {
      padding: 6px 10px;
      border-radius: 7px;
      background: rgba(248, 81, 73, 0.15);
      color: #ffdcd7;
      font-size: 12px;
      font-weight: 600;
    }
    .btn-danger:hover { background: rgba(248, 81, 73, 0.25); }
    .btn-primary {
      padding: 6px 14px;
      border-radius: 7px;
      background: var(--accent-blue);
      color: #09101c;
      font-weight: 700;
      font-size: 12px;
    }
    .btn-primary:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .sm {
      padding: 4px 8px;
      font-size: 11px;
    }
  `]
})
export class SettingsModalComponent implements OnDestroy {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);

  readonly defaultPullMode = signal('ff-possible');
  readonly theme = signal<'dark' | 'light' | 'system'>('dark');
  readonly aiCommand = signal('');
  readonly aiPresets = [
    {
      label: 'Claude (Smart Session)',
      cmd: 'claude --append-system-prompt "GitWorld MCP Smart Session ID: {session} (repo: {dir})"'
    },
    {
      label: 'Codex (Smart Session)',
      cmd: 'codex -C {dir} "GitWorld MCP Smart Session ID: {session}"'
    },
    {
      label: 'Antigravity (Smart Session)',
      cmd: 'agy -i "GitWorld MCP Smart Session ID: {session} (repo: {dir})"'
    },
    { label: 'claude', cmd: 'claude' },
    { label: 'codex -C {dir}', cmd: 'codex -C {dir}' },
    { label: 'agy', cmd: 'agy' }
  ];
  readonly newProfileLabel = signal('');
  readonly oauthPending = signal(false);
  readonly oauthError = signal<string | null>(null);
  readonly deviceCodeInfo = signal<{ userCode: string; verificationUri: string } | null>(null);

  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private pollSeq = 0;

  constructor() {
    effect(() => {
      if (this.store.settingsOpen()) {
        this.defaultPullMode.set(this.store.settings().defaultPullMode || 'ff-possible');
        this.theme.set(this.store.settings().theme || 'dark');
        this.aiCommand.set(this.store.settings().aiCommand || '');
      } else {
        this.stopPolling(true);
      }
    });
  }

  async startGithubOAuth(): Promise<void> {
    const label = this.newProfileLabel().trim();
    this.oauthError.set(null);
    this.oauthPending.set(true);
    try {
      const start = await firstValueFrom(this.api.startGithubOAuth(''));
      this.deviceCodeInfo.set({ userCode: start.userCode, verificationUri: start.verificationUri });
      await this.writeClipboard(start.userCode);
      setTimeout(() => {
        window.open(start.verificationUri, '_blank', 'noopener');
      }, 450);

      this.stopPolling(false);
      const seq = ++this.pollSeq;
      let intervalSec = Math.max(5, start.interval || 5);
      let consecutiveErrors = 0;

      const scheduleNext = (delayMs: number) => {
        if (seq !== this.pollSeq) return;
        this.pollTimer = setTimeout(async () => {
          if (seq !== this.pollSeq) return;
          try {
            const poll = await firstValueFrom(this.api.pollGithubOAuth('', start.deviceCode, undefined, label));
            if (seq !== this.pollSeq) return;
            consecutiveErrors = 0;

            if (poll.status === 'SUCCESS' && poll.settings) {
              this.stopPolling(true);
              this.newProfileLabel.set('');
              this.store.settings.set(poll.settings);
              this.store.showToast('success', `Connected GitHub as @${poll.settings.githubUser}`);
              return;
            }
            if (poll.status === 'ERROR') {
              this.stopPolling(true);
              this.oauthError.set(poll.error || 'GitHub OAuth failed');
              return;
            }
            if (poll.interval && poll.interval > intervalSec) {
              intervalSec = poll.interval;
            }
            scheduleNext((intervalSec * 1000) + 1000);
          } catch (err: any) {
            if (seq !== this.pollSeq) return;
            consecutiveErrors += 1;
            if (consecutiveErrors >= 3) {
              this.stopPolling(true);
              this.oauthError.set(err?.error?.error || err?.message || 'Lost connection while waiting for GitHub');
              return;
            }
            scheduleNext((intervalSec * 1000) + 1000);
          }
        }, delayMs);
      };

      scheduleNext((intervalSec * 1000) + 1000);
    } catch (err: any) {
      this.stopPolling(true);
      this.oauthError.set(err?.error?.error || err?.message || 'Failed to start GitHub OAuth');
    }
  }

  async addSshOnlyProfile(): Promise<void> {
    const file = await this.api.pickFile('.ssh');
    if (!file) return;
    const label = this.newProfileLabel().trim() || file.split(/[/\\]/).pop() || 'SSH Profile';
    const updated = await firstValueFrom(this.api.createSshProfile(label, file));
    this.newProfileLabel.set('');
    this.store.settings.set(updated);
    this.store.showToast('success', `Added SSH profile "${label}"`);
  }

  async activateProfile(profileId: string): Promise<void> {
    const updated = await firstValueFrom(this.api.activateProfile(profileId));
    this.store.settings.set(updated);
    this.store.showToast('info', 'Switched active Git profile');
  }

  async deleteProfile(profileId: string): Promise<void> {
    const updated = await firstValueFrom(this.api.deleteProfile(profileId));
    this.store.settings.set(updated);
  }

  async updateProfileLabel(p: GitProfile, rawLabel: string): Promise<void> {
    const nextLabel = rawLabel.trim();
    if (!nextLabel || nextLabel === p.label) return;
    const updated = await firstValueFrom(this.api.updateProfile(p.id, nextLabel, p.sshKeyPath));
    this.store.settings.set(updated);
    this.store.showToast('success', `Renamed profile to "${nextLabel}"`);
  }

  async updateSshDraft(p: GitProfile, nextKey: string): Promise<void> {
    const updated = await firstValueFrom(this.api.updateProfile(p.id, p.label, nextKey));
    this.store.settings.set(updated);
  }

  async browseSshKeyForProfile(p: GitProfile): Promise<void> {
    const file = await this.api.pickFile('.ssh');
    if (!file) return;
    const updated = await firstValueFrom(this.api.updateProfile(p.id, p.label, file));
    this.store.settings.set(updated);
  }

  async clearSshKeyForProfile(p: GitProfile): Promise<void> {
    const updated = await firstValueFrom(this.api.updateProfile(p.id, p.label, ''));
    this.store.settings.set(updated);
  }

  async syncToSystemGit(profileId: string): Promise<void> {
    const res = await firstValueFrom(this.api.syncGithubToSystemGit(profileId));
    if (res.synced) {
      this.store.showToast('success', 'Saved GitHub token to OS Git Credential Manager');
    } else {
      this.store.showToast('error', 'Could not save to OS Git Credential Manager');
    }
  }

  async copyCode(code: string): Promise<void> {
    await this.writeClipboard(code);
    this.store.showToast('info', `Copied code ${code}`);
  }

  private async writeClipboard(text: string): Promise<void> {
    try {
      const desktop = (window as any).gitworldDesktop;
      if (desktop?.copyText) {
        await desktop.copyText(text);
        return;
      }
      await navigator.clipboard.writeText(text);
    } catch {
    }
  }

  selectTheme(mode: 'dark' | 'light' | 'system'): void {
    this.theme.set(mode);
    this.store.applyTheme(mode);
  }

  saveGeneral(): void {
    this.store.saveSettings({
      defaultPullMode: this.defaultPullMode(),
      theme: this.theme(),
      aiCommand: this.aiCommand().trim()
    });
  }

  close(): void {
    this.stopPolling(true);
    this.store.applyTheme(this.store.settings().theme || 'dark');
    this.store.settingsOpen.set(false);
  }

  private stopPolling(clearUi = true): void {
    this.pollSeq += 1;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (clearUi) {
      this.oauthPending.set(false);
      this.deviceCodeInfo.set(null);
    }
  }

  ngOnDestroy(): void {
    this.stopPolling(true);
  }
}
