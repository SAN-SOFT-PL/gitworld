import { Injectable, signal } from '@angular/core';

export interface PromptOptions {
  title: string;
  label: string;
  placeholder?: string;
  defaultValue?: string;
  confirmText?: string;
}

export interface ChoiceOption<T extends string = string> {
  value: T;
  label: string;
  variant?: 'primary' | 'secondary';
}

export interface ChoicePromptOptions<T extends string = string> {
  title: string;
  message: string;
  warning?: string;
  choices: ChoiceOption<T>[];
}

interface PendingPrompt extends PromptOptions {
  resolve: (value: string | null) => void;
}

interface PendingChoicePrompt extends ChoicePromptOptions {
  resolve: (value: string | null) => void;
}

@Injectable({ providedIn: 'root' })
export class PromptDialogService {
  readonly current = signal<PendingPrompt | null>(null);
  readonly currentChoice = signal<PendingChoicePrompt | null>(null);

  ask(options: PromptOptions): Promise<string | null> {
    return new Promise((resolve) => {
      this.current.set({
        confirmText: 'Confirm',
        ...options,
        resolve
      });
    });
  }

  askChoice<T extends string>(options: ChoicePromptOptions<T>): Promise<T | null> {
    return new Promise((resolve) => {
      this.currentChoice.set({
        ...options,
        resolve: resolve as (value: string | null) => void
      });
    });
  }

  submit(value: string): void {
    const cur = this.current();
    if (!cur) return;
    this.current.set(null);
    cur.resolve(value);
  }

  cancel(): void {
    const cur = this.current();
    if (!cur) return;
    this.current.set(null);
    cur.resolve(null);
  }

  choose(value: string): void {
    const cur = this.currentChoice();
    if (!cur) return;
    this.currentChoice.set(null);
    cur.resolve(value);
  }

  cancelChoice(): void {
    const cur = this.currentChoice();
    if (!cur) return;
    this.currentChoice.set(null);
    cur.resolve(null);
  }
}
