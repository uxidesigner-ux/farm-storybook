// WBS·이벤트·KPI 원본과 Jira 출력 구조를 검사한다.
import fs from 'node:fs';
import { buildIssues, toCsv } from '../src/roadmap/jira.mjs';
import { isWorkday, schedule } from '../src/roadmap/schedule.mjs';
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const wbs = read('content/wbs-data.json'); const plan = read('content/launch-plan.json');
const errors = []; const fail = (where, text) => errors.push(`${where}: ${text}`);
const roles = new Set(wbs.roles.map((role) => role.code)); const epics = new Set(wbs.epics.map((epic) => epic.id)); const statuses = new Set(wbs.statuses.map((status) => status.key));
const ids = new Set();
for (const task of wbs.tasks) {
  if (!/^\d{1,2}\.\d{2}$/.test(task.id) || ids.has(task.id)) fail(task.id, '번호 형식 오류 또는 중복'); ids.add(task.id);
  if (!epics.has(task.epic) || task.id.split('.')[0] !== task.epic) fail(task.id, '묶음이 번호와 다릅니다');
  for (const key of ['title', 'output']) if (!task[key]?.trim()) fail(task.id, `${key}가 비어 있습니다`);
  for (const key of ['owner', 'approver']) if (!roles.has(task[key])) fail(task.id, `${key} 직군 ${task[key]} 없음`);
  if (!Number.isInteger(task.days) || task.days < 1) fail(task.id, '기간은 1 이상의 정수');
  if (!statuses.has(task.status)) fail(task.id, '상태 값 오류');
  if (!task.roles.some((item) => item.role === task.owner)) fail(task.id, '실행 책임 직군의 역할 티켓이 없습니다');
  if (new Set(task.roles.map((item) => item.role)).size !== task.roles.length) fail(task.id, '역할 중복');
  for (const item of task.roles) if (!roles.has(item.role) || !(item.effort > 0) || !item.work?.trim()) fail(task.id, `역할 티켓 ${item.role} 값 오류`);
}
for (const task of wbs.tasks) for (const dep of task.deps) if (!ids.has(dep)) fail(task.id, `선행 ${dep} 없음`);
// 기존 Excel 49개 작업 번호는 사라지면 안 된다.
if (wbs.tasks.filter((task) => task.origin === 'xlsx').length !== 49) fail('WBS', '기존 작업 49개가 유지돼야 합니다');
if (!errors.length) {
  for (const start of ['2026-11-30', '2026-12-25', '2027-02-06']) {
    const dates = schedule(wbs.tasks, start);
    for (const task of wbs.tasks) {
      const span = dates.get(task.id);
      if (!isWorkday(span.start) || !isWorkday(span.end) || span.end < span.start) fail(task.id, `일정 오류 ${span.start}~${span.end}`);
      for (const dep of task.deps) if (dates.get(dep).end >= span.start) fail(task.id, `선행 ${dep}보다 먼저 시작`);
    }
    for (const free of wbs.tasks.filter((task) => task.brandFree)) { const stack = [...free.deps]; while (stack.length) { const id = stack.pop(); const dep = wbs.tasks.find((task) => task.id === id); if (!dep.brandFree) { fail(free.id, `브랜드 결정 전 작업인데 ${dep.id}를 기다립니다`); break; } stack.push(...dep.deps); } }
  }
  const issues = buildIssues(wbs, plan, wbs.assumedStart); const seen = new Set(); const labels = new Set();
  for (const issue of issues) {
    if (seen.has(issue.key)) fail(issue.key, '이슈 중복'); if (issue.parent && !seen.has(issue.parent)) fail(issue.key, '부모가 먼저 나와야 합니다'); seen.add(issue.key);
    if (labels.has(issue.labels[0])) fail(issue.key, '식별 라벨 중복'); labels.add(issue.labels[0]);
    if (issue.labels.some((label) => /\s/.test(label))) fail(issue.key, '라벨에 공백'); if (issue.summary.length > 255) fail(issue.key, '제목이 255자를 넘습니다');
  }
  if (!toCsv(issues).startsWith('﻿Work item ID,Parent,Work type,Summary')) fail('CSV', '머리글 오류');
}
for (const event of plan.events) { const task = wbs.tasks.find((item) => item.id === event.ticket); if (task?.event !== event.code) fail(event.code, '연결 티켓이 다릅니다'); if (!event.kpis.length || !event.stop || !event.purpose) fail(event.code, '목적·KPI·중단 기준이 필요합니다'); }
for (const gate of plan.gates) if (wbs.tasks.filter((task) => task.gate === gate.id).length !== 1) fail(gate.id, '판정 티켓이 하나여야 합니다');
for (const kpi of plan.kpis) { if (!roles.has(kpi.owner)) fail(kpi.id, '담당 직군 오류'); for (const gate of ['G5', 'G6', 'G7', 'G8']) if (!kpi.targets[gate]) fail(kpi.id, `${gate} 목표 없음`); }
for (const action of plan.firstActions) for (const id of action.tickets) if (!ids.has(id)) fail('첫 작업', `${id} 없음`);
if (errors.length) { console.error(`출시 실행 검사 실패 (${errors.length}건)\n${errors.map((text) => ` - ${text}`).join('\n')}`); process.exit(1); }
console.log(`출시 실행 검사 통과: 작업 ${wbs.tasks.length}개 · 역할 티켓 ${wbs.tasks.reduce((sum, task) => sum + task.roles.length, 0)}개 · 판정 ${plan.gates.length}개 · 이벤트 ${plan.events.length}개 · KPI ${plan.kpis.length}개`);
