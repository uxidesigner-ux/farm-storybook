// WBS 티켓과 Jira Cloud 동기화. 기본은 계획만 출력하고, --apply를 붙일 때만 Jira를 변경한다.
//   node scripts/jira-sync.mjs                     보낼 내용 미리보기 (네트워크 사용 안 함)
//   node scripts/jira-sync.mjs --apply             이슈 생성·갱신, 선행 관계(Blocks) 연결
//   node scripts/jira-sync.mjs --pull              Jira 상태를 content/wbs-data.json으로 가져오기
// 환경 변수: JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN. 값은 커밋하지 않는다. 설정: config/jira.json (없으면 example)
// 라벨(wbs-1.01 등)로 기존 이슈를 찾으므로 여러 번 실행해도 중복 생성하지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { buildIssues } from '../src/roadmap/jira.mjs';
import { isValidDate } from '../src/roadmap/schedule.mjs';

const root = process.cwd();
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const args = new Set(process.argv.slice(2));
for (const arg of args) if (!['--apply', '--pull'].includes(arg)) { console.error(`알 수 없는 옵션: ${arg}`); process.exit(1); }
const config = read(fs.existsSync(path.join(root, 'config/jira.json')) ? 'config/jira.json' : 'config/jira.example.json');
if (!isValidDate(config.startDate)) { console.error('config의 startDate는 YYYY-MM-DD 형식입니다.'); process.exit(1); }
const wbs = read('content/wbs-data.json');
const issues = buildIssues(wbs, read('content/launch-plan.json'), config.startDate);
const idLabel = (issue) => issue.labels[0];
const count = (type) => issues.filter((issue) => issue.type === type).length;

if (!args.size) {
  console.log(`미리보기: 프로젝트 ${config.projectKey} · 시작 ${config.startDate} · 에픽 ${count('epic')} · 스토리 ${count('story')} · 하위 작업 ${count('subtask')} · 선행 관계 ${issues.reduce((sum, issue) => sum + issue.deps.length, 0)}`);
  for (const issue of issues.filter((item) => item.type !== 'subtask').slice(0, 12)) console.log(`  ${issue.type.padEnd(6)} ${issue.start} ~ ${issue.due}  ${issue.summary}`);
  console.log('  … 변경하려면 환경 변수를 설정하고 --apply를 붙이세요.');
  process.exit(0);
}
const { JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN } = process.env;
if (!JIRA_BASE_URL || !JIRA_EMAIL || !JIRA_API_TOKEN) { console.error('JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN 환경 변수가 필요합니다.'); process.exit(1); }
const auth = `Basic ${Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64')}`;
async function api(method, url, body) {
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(new URL(url, JIRA_BASE_URL), { method, headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (response.status === 429 && attempt < 5) { await new Promise((resolve) => setTimeout(resolve, Number(response.headers.get('retry-after') || 2) * 1000)); continue; }
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${url} → ${response.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  }
}
async function existing() {
  const wanted = new Set(issues.map(idLabel));
  const found = new Map();
  let token;
  do {
    const page = await api('POST', '/rest/api/3/search/jql', { jql: `project = "${config.projectKey}" AND labels is not EMPTY ORDER BY created ASC`, fields: ['labels', 'status', 'issuelinks'], maxResults: 100, ...(token ? { nextPageToken: token } : {}) });
    for (const item of page.issues) for (const label of item.fields.labels) if (wanted.has(label)) { if (found.has(label)) throw new Error(`라벨 ${label}이 ${found.get(label).key}와 ${item.key}에 중복됩니다. 하나를 정리한 뒤 다시 실행하세요.`); found.set(label, item); }
    token = page.nextPageToken;
  } while (token);
  return found;
}
const paragraph = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
function fieldsFor(issue) {
  const fields = { summary: issue.summary, description: { type: 'doc', version: 1, content: issue.description.map(paragraph) }, labels: issue.labels, duedate: issue.due };
  if (config.fields.startDate) fields[config.fields.startDate] = issue.start;
  if (config.fields.priority) fields.priority = { name: issue.priority };
  if (config.fields.components && issue.role) fields.components = [{ name: issue.role }];
  if (config.fields.timeTracking && issue.type === 'subtask') fields.timetracking = { originalEstimate: `${Math.round(issue.effort * wbs.hoursPerDay * 60)}m` };
  if (config.assignees[issue.role]) fields.assignee = { accountId: config.assignees[issue.role] };
  return fields;
}
const found = await existing();

if (args.has('--pull')) {
  let changed = 0;
  for (const task of wbs.tasks) {
    const item = found.get(`wbs-${task.id}`);
    const next = item && config.statusFromCategory[item.fields.status?.statusCategory?.key];
    if (next && next !== task.status) { task.status = next; changed += 1; }
  }
  if (changed) fs.writeFileSync(path.join(root, 'content/wbs-data.json'), `${JSON.stringify(wbs, null, 1)}\n`);
  console.log(`상태 ${changed}건을 가져왔습니다. npm run content로 화면을 갱신하세요.`);
}
if (args.has('--apply')) {
  const keys = new Map();
  let created = 0; let updated = 0; let linked = 0;
  for (const issue of issues) {
    const match = found.get(idLabel(issue));
    if (match) { await api('PUT', `/rest/api/3/issue/${match.key}`, { fields: fieldsFor(issue) }); keys.set(issue.key, match.key); updated += 1; }
    else {
      const result = await api('POST', '/rest/api/3/issue', { fields: { ...fieldsFor(issue), project: { key: config.projectKey }, issuetype: { name: config.issueTypes[issue.type] }, ...(issue.parent ? { parent: { key: keys.get(issue.parent) } } : {}) } });
      keys.set(issue.key, result.key); created += 1;
    }
  }
  for (const issue of issues) for (const dep of issue.deps) {
    // 선행(dep)이 후행(issue)을 막는다. 후행 이슈에서 보면 선행은 inwardIssue다.
    const links = found.get(idLabel(issue))?.fields.issuelinks ?? [];
    if (links.some((link) => link.type?.name === config.linkType && link.inwardIssue?.key === keys.get(dep))) continue;
    await api('POST', '/rest/api/3/issueLink', { type: { name: config.linkType }, inwardIssue: { key: keys.get(dep) }, outwardIssue: { key: keys.get(issue.key) } });
    linked += 1;
    if (linked === 1) { // 첫 연결을 되읽어 방향을 확인한다. 다르면 나머지를 만들지 않고 멈춘다.
      const back = await api('GET', `/rest/api/3/issue/${keys.get(issue.key)}?fields=issuelinks`);
      if (!back.fields.issuelinks.some((link) => link.type?.name === config.linkType && link.inwardIssue?.key === keys.get(dep))) throw new Error(`선행 관계 방향이 예상과 다릅니다(${keys.get(dep)} → ${keys.get(issue.key)}). 이 연결을 확인·삭제한 뒤 inwardIssue/outwardIssue를 바꿔 주세요.`);
    }
  }
  console.log(`Jira 반영 완료: 생성 ${created} · 갱신 ${updated} · 선행 관계 ${linked}`);
}
