export interface RoleWork { role: string; effort: number; work: string }
export interface WbsTask { id: string; epic: string; title: string; owner: string; approver: string; days: number; deps: string[]; lag: number; output: string; risk: string; features: string[]; roles: RoleWork[]; origin: 'xlsx' | 'new'; status: string; changeNote?: string; gate?: string; event?: string; brandFree?: boolean; milestone?: boolean; span?: string[] }
export interface Span { start: string; end: string }
export const HOLIDAYS: string[];
export const PEAKS: { name: string; from: string; to: string }[];
export function addCalendar(iso: string, days: number): string;
export function diffDays(from: string, to: string): number;
export function isValidDate(iso: string): boolean;
export function isWorkday(iso: string): boolean;
export function workdayOnOrAfter(iso: string): string;
export function addWorkdays(iso: string, count: number): string;
export function workdaysBetween(from: string, to: string): string[];
export function mondayOf(iso: string): string;
export function schedule(tasks: WbsTask[], start: string): Map<string, Span>;
export function criticalChain(tasks: WbsTask[], dates: Map<string, Span>, target: string): Set<string>;
export function weeklyLoad(tasks: WbsTask[], dates: Map<string, Span>, roles: string[]): Record<string, Record<string, number>>;
export function ticketId(task: WbsTask): string;
export function roleTicketId(task: WbsTask, role: string): string;
