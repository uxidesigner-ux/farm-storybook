export interface JiraIssue { key: string; type: 'epic' | 'story' | 'subtask'; parent: string; summary: string; role: string; labels: string[]; start: string; due: string; effort: number; deps: string[]; priority: string; status: string; description: string[] }
export function buildIssues(wbs: unknown, plan: unknown, start: string): JiraIssue[];
export function toCsv(issues: JiraIssue[], hoursPerDay?: number): string;
