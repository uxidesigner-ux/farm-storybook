// WBS 티켓을 Jira 이슈(에픽 → 스토리 → 하위 작업)로 바꾼다. 화면의 CSV 내려받기와 scripts/jira-sync.mjs가 함께 쓴다.
import { addWorkdays, roleTicketId, schedule, ticketId, workdaysBetween } from './schedule.mjs';

/** 하위 작업 하나의 기간. 작업 기간 안에서 공수만큼만 쓰되 시작일은 작업과 같다. */
function roleSpan(span, effort, owner) {
  if (owner) return span;
  const total = workdaysBetween(span.start, span.end).length;
  return { start: span.start, end: addWorkdays(span.start, Math.min(total, Math.max(1, Math.ceil(effort))) - 1) };
}
/** 부모가 항상 자식보다 먼저 나오는 이슈 목록. */
export function buildIssues(wbs, plan, start) {
  const dates = schedule(wbs.tasks, start);
  const roleName = Object.fromEntries(wbs.roles.map((role) => [role.code, role.name]));
  const eventByTicket = new Map(plan.events.map((event) => [event.ticket, event]));
  const gateById = new Map(plan.gates.map((gate) => [gate.id, gate]));
  const issues = [];
  for (const epic of wbs.epics) {
    const tasks = wbs.tasks.filter((task) => task.epic === epic.id);
    const spans = tasks.map((task) => dates.get(task.id));
    issues.push({ key: `WBS-E${epic.id}`, type: 'epic', parent: '', summary: `[${epic.id}] ${epic.name}`, role: '', labels: [`wbs-e${epic.id}`, `stage-${epic.stage}`], start: spans.map((s) => s.start).sort()[0], due: spans.map((s) => s.end).sort().at(-1), effort: 0, deps: [], priority: 'Medium', status: 'todo', description: [`WBS 묶음 ${epic.id} · ${epic.name}`, `작업 ${tasks.length}개`] });
    for (const task of tasks) {
      const span = dates.get(task.id);
      const event = eventByTicket.get(task.id);
      const gate = gateById.get(task.gate);
      issues.push({
        key: ticketId(task), type: 'story', parent: `WBS-E${epic.id}`, summary: `[${task.id}] ${task.title}`, role: task.owner,
        labels: [`wbs-${task.id}`, `role-${task.owner}`, ...(task.gate ? [`gate-${task.gate}`] : []), ...(task.event ? [`event-${task.event}`] : []), ...(task.brandFree ? ['brand-independent'] : [])],
        start: span.start, due: span.end, effort: task.roles.reduce((sum, item) => sum + item.effort, 0), deps: task.deps.map((id) => `WBS-${id}`), priority: task.gate || task.milestone ? 'Highest' : task.event ? 'High' : 'Medium', status: task.status,
        description: [`산출물·완료 기준: ${task.output}`, ...(task.risk ? [`주의: ${task.risk}`] : []), `실행 책임: ${task.owner} ${roleName[task.owner]}`, `승인 책임: ${task.approver} ${roleName[task.approver]}`, ...(task.deps.length ? [`선행: ${task.deps.join(', ')}`] : []), ...(task.features.length ? [`관련 기능: ${task.features.join(', ')}`] : []), ...(gate ? [`게이트 ${gate.id}: ${gate.question}`, ...gate.pass.map((item) => `통과 조건: ${item}`), `미통과: ${gate.fail}`] : []), ...(event ? [`목적: ${event.purpose}`, ...event.kpis.map(([name, target]) => `KPI 제안: ${name} ${target}`), `중단 기준: ${event.stop}`] : [])],
      });
      for (const item of task.roles) {
        const own = roleSpan(span, item.effort, item.role === task.owner);
        issues.push({ key: roleTicketId(task, item.role), type: 'subtask', parent: ticketId(task), summary: `[${task.id}·${item.role}] ${item.work}`, role: item.role, labels: [`wbs-${task.id}-${item.role}`, `role-${item.role}`], start: own.start, due: own.end, effort: item.effort, deps: [], priority: 'Medium', status: task.status, description: [`상위 작업: ${task.id} ${task.title}`, `담당 직군: ${item.role} ${roleName[item.role]}`, `공수: ${item.effort}인일`, `완료 기준: ${task.output}`] });
      }
    }
  }
  return issues;
}
const TYPE = { epic: 'Epic', story: 'Story', subtask: 'Sub-task' };
const quote = (value) => { const text = String(value ?? ''); return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };
/**
 * Jira Cloud CSV 가져오기 형식. 부모 행이 먼저 나오고, 여러 값은 같은 제목의 열을 반복하며, 공수는 초 단위다.
 * CSV의 선행 관계 열 형식은 공식 문서에서 확인되지 않아 글자 열(Depends on)로 남긴다. 실제 연결은 jira-sync가 만든다.
 */
export function toCsv(issues, hoursPerDay = 8) {
  const width = Math.max(...issues.map((issue) => issue.labels.length));
  const ids = new Map(issues.map((issue, index) => [issue.key, index + 1]));
  const header = ['Work item ID', 'Parent', 'Work type', 'Summary', 'Description', 'Priority', 'Start date', 'Due date', 'Original Estimate', 'Component', ...Array(width).fill('Labels'), 'WBS ID', 'Depends on'];
  const rows = issues.map((issue) => [ids.get(issue.key), issue.parent ? ids.get(issue.parent) : '', TYPE[issue.type], issue.summary, issue.description.join('\n'), issue.priority, issue.start, issue.due, issue.type === 'subtask' ? Math.round(issue.effort * hoursPerDay * 3600) : '', issue.role, ...Array.from({ length: width }, (_, index) => issue.labels[index] ?? ''), issue.key, issue.deps.join(' ')]);
  return `﻿${[header, ...rows].map((row) => row.map(quote).join(',')).join('\r\n')}\r\n`;
}
