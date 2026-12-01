// WBS 티켓과 Jira Cloud 동기화. 기본은 계획만 출력하고, --apply를 붙일 때만 Jira를 변경한다.
//   node scripts/jira-sync.mjs                     보낼 내용 미리보기 (네트워크 사용 안 함)
//   node scripts/jira-sync.mjs --apply             이슈 생성·갱신, 선행 관계(Blocks) 연결
//   node scripts/jira-sync.mjs --pull              Jira 상태를 content/wbs-data.json으로 가져오기
//   node scripts/jira-sync.mjs --assign            담당자가 비어 있는 이슈에만 config의 역할별 담당자를 넣기 (다른 필드는 건드리지 않음)
//   node scripts/jira-sync.mjs --dates             결정일(startDate) 기준으로 시작 날짜·기한만 다시 맞추기 (담당자·제목 등은 그대로)
//   node scripts/jira-sync.mjs --check             연결·권한·이슈 유형·필드를 읽기만 해서 점검 (아무것도 만들지 않음)
// 접속 정보: config/jira.json의 baseUrl·email(커밋 안 함) 또는 JIRA_BASE_URL·JIRA_EMAIL.
// API 토큰: JIRA_API_TOKEN 환경 변수, 없으면 macOS 키체인 항목(서비스 farm-storybook-jira, 계정 = email). 토큰은 출력하지 않는다.
// 라벨(wbs-1.01 등)로 기존 이슈를 찾으므로 여러 번 실행해도 중복 생성하지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildIssues } from '../src/roadmap/jira.mjs';
import { isValidDate } from '../src/roadmap/schedule.mjs';

const root = process.cwd();
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const args = new Set(process.argv.slice(2));
for (const arg of args) if (!['--apply', '--pull', '--check', '--assign', '--dates'].includes(arg)) { console.error(`알 수 없는 옵션: ${arg}`); process.exit(1); }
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
const KEYCHAIN_SERVICE = 'farm-storybook-jira';
const JIRA_BASE_URL = process.env.JIRA_BASE_URL || config.baseUrl;
const JIRA_EMAIL = process.env.JIRA_EMAIL || config.email;
function keychainToken(email) {
  if (process.platform !== 'darwin' || !email) return '';
  try { return execFileSync('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', email, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; }
}
const JIRA_API_TOKEN = process.env.JIRA_API_TOKEN || keychainToken(JIRA_EMAIL);
const missing = [!JIRA_BASE_URL && 'Jira 주소(baseUrl)', !JIRA_EMAIL && 'Atlassian 계정 이메일(email)', !JIRA_API_TOKEN && `API 토큰(키체인 ${KEYCHAIN_SERVICE} 또는 JIRA_API_TOKEN)`].filter(Boolean);
if (missing.length) { console.error(`접속 정보가 없습니다: ${missing.join(', ')}. README의 Jira 연동 절차를 따르세요.`); process.exit(1); }
const localTest = process.env.JIRA_ALLOW_LOCAL === '1' && /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(JIRA_BASE_URL); // 모의 서버 시험 전용
if (!localTest && !/^https:\/\/[a-z0-9-]+\.atlassian\.net\/?$/i.test(JIRA_BASE_URL)) { console.error('Jira 주소는 https://<사이트>.atlassian.net 형식이어야 합니다.'); process.exit(1); }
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
    const page = await api('POST', '/rest/api/3/search/jql', { jql: `project = "${config.projectKey}" AND labels is not EMPTY ORDER BY created ASC`, fields: ['labels', 'status', 'issuelinks', 'assignee', 'duedate', ...(config.fields.startDate ? [config.fields.startDate] : [])], maxResults: 100, ...(token ? { nextPageToken: token } : {}) });
    for (const item of page.issues) for (const label of item.fields.labels) if (wanted.has(label)) { if (found.has(label)) throw new Error(`라벨 ${label}이 ${found.get(label).key}와 ${item.key}에 중복됩니다. 하나를 정리한 뒤 다시 실행하세요.`); found.set(label, item); }
    token = page.nextPageToken;
  } while (token);
  return found;
}
const paragraph = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
/** 이슈 유형별로 만들기 화면에 있는 필드만 보낸다. 없는 필드를 보내면 Jira가 생성을 거부한다. */
const allowed = new Map();
async function loadAllowed() {
  const project = await api('GET', `/rest/api/3/project/${encodeURIComponent(config.projectKey)}`);
  for (const [kind, name] of Object.entries(config.issueTypes)) {
    const type = project.issueTypes.find((item) => item.name === name);
    if (!type) throw new Error(`프로젝트 ${config.projectKey}에 이슈 유형 "${name}"이 없습니다. npm run jira:check로 확인하세요.`);
    const meta = await api('GET', `/rest/api/3/issue/createmeta/${encodeURIComponent(config.projectKey)}/issuetypes/${type.id}?maxResults=200`);
    allowed.set(kind, new Set((meta.fields ?? meta.values ?? []).map((field) => field.fieldId)));
  }
}
function fieldsFor(issue) {
  const fields = { summary: issue.summary, description: { type: 'doc', version: 1, content: issue.description.map(paragraph) }, labels: issue.labels, duedate: issue.due };
  if (config.fields.startDate) fields[config.fields.startDate] = issue.start;
  if (config.fields.priority) fields.priority = { name: issue.priority };
  if (config.fields.components && issue.role) fields.components = [{ name: issue.role }];
  if (config.fields.timeTracking && issue.type === 'subtask') fields.timetracking = { originalEstimate: `${Math.round(issue.effort * wbs.hoursPerDay * 60)}m` };
  if (config.assignees[issue.role]) fields.assignee = { accountId: config.assignees[issue.role] };
  const ok = allowed.get(issue.type);
  if (ok) for (const key of Object.keys(fields)) if (!['summary', 'description'].includes(key) && !ok.has(key)) delete fields[key];
  return fields;
}
if (args.has('--check')) {
  const lines = []; let ok = true;
  const note = (pass, text) => { lines.push(`${pass ? '✓' : '✗'} ${text}`); if (!pass) ok = false; };
  try { const me = await api('GET', '/rest/api/3/myself'); note(true, `로그인: ${me.displayName}`); }
  catch (error) { console.error(`✗ 로그인 실패: ${String(error.message).includes('401') ? `이메일 또는 API 토큰이 맞지 않습니다${JIRA_API_TOKEN.length === 128 ? ' (토큰이 128자에서 잘렸습니다. README의 클립보드 등록 방법으로 다시 넣으세요)' : ''}` : error.message}`); process.exit(1); }
  let project = null;
  try { project = await api('GET', `/rest/api/3/project/${encodeURIComponent(config.projectKey)}`); note(true, `프로젝트: ${project.key} ${project.name} (${project.style === 'next-gen' ? '팀 관리형' : '회사 관리형'})`); }
  catch { note(false, `프로젝트 ${config.projectKey}를 찾지 못했거나 권한이 없습니다. Jira에서 프로젝트를 만들고 키를 config/jira.json에 적으세요.`); }
  if (project) {
    const types = (project.issueTypes ?? []).map((type) => `${type.name}${type.subtask ? '(하위)' : ''}`);
    for (const [key, name] of Object.entries(config.issueTypes)) note(types.some((type) => type.replace('(하위)', '') === name), `이슈 유형 ${key} → "${name}" ${types.length ? `(프로젝트 유형: ${types.join(', ')})` : ''}`);
    try { const perms = await api('GET', `/rest/api/3/mypermissions?projectKey=${project.key}&permissions=CREATE_ISSUES,EDIT_ISSUES,LINK_ISSUES,BROWSE_PROJECTS`); for (const [name, value] of Object.entries(perms.permissions)) note(value.havePermission, `권한 ${name}`); } catch (error) { note(false, `권한 확인 실패: ${error.message}`); }
  }
  const fields = await api('GET', '/rest/api/3/field');
  const start = fields.filter((field) => /^(start date|시작 날짜|시작일)$/i.test(field.name));
  if (config.fields.startDate) note(fields.some((field) => field.id === config.fields.startDate), `시작일 필드 ${config.fields.startDate}`);
  else lines.push(`• 시작일 필드: ${start.length ? start.map((field) => `${field.name} = ${field.id}`).join(', ') + ' → config/jira.json fields.startDate에 적으면 시작일도 보냅니다' : '찾지 못함(마감일만 보냄)'}`);
  const links = await api('GET', '/rest/api/3/issueLinkType');
  note(links.issueLinkTypes.some((type) => type.name === config.linkType), `연결 유형 "${config.linkType}"`);
  const already = project ? (await existing()).size : 0;
  lines.push(`• 이미 만들어진 WBS 이슈: ${already}개 / 보낼 이슈 ${issues.length}개`);
  console.log(lines.join('\n'));
  console.log(ok ? '점검 통과: --apply로 만들 수 있습니다.' : '점검 실패 항목을 고친 뒤 다시 점검하세요.');
  process.exit(ok ? 0 : 1);
}
const found = await existing();

if (args.has('--dates')) {
  await loadAllowed();
  let changed = 0; let same = 0; let missing = 0;
  for (const issue of issues) {
    const match = found.get(idLabel(issue));
    if (!match) { missing += 1; continue; }
    const ok = allowed.get(issue.type);
    const fields = { duedate: issue.due };
    if (config.fields.startDate && ok?.has(config.fields.startDate)) fields[config.fields.startDate] = issue.start;
    if (match.fields.duedate === fields.duedate && (!config.fields.startDate || match.fields[config.fields.startDate] === fields[config.fields.startDate])) { same += 1; continue; }
    await api('PUT', `/rest/api/3/issue/${match.key}`, { fields });
    changed += 1;
  }
  console.log(`일정 갱신: ${changed}건 · 이미 같음 ${same}건 · Jira에 없는 이슈 ${missing}건 · 결정일 ${config.startDate}`);
}

if (args.has('--assign')) {
  const roles = Object.entries(config.assignees).filter(([, id]) => id);
  if (!roles.length) { console.error('config/jira.json의 assignees에 지정할 담당자가 없습니다.'); process.exit(1); }
  let assigned = 0; let kept = 0; let missing = 0;
  for (const issue of issues) {
    const accountId = config.assignees[issue.role];
    if (!accountId) continue;
    const match = found.get(idLabel(issue));
    if (!match) { missing += 1; continue; }
    if (match.fields.assignee) { kept += 1; continue; }
    await api('PUT', `/rest/api/3/issue/${match.key}/assignee`, { accountId });
    assigned += 1;
  }
  console.log(`담당자 지정: ${assigned}건 · 이미 담당자 있음(유지) ${kept}건 · Jira에 없는 이슈 ${missing}건 · 대상 역할 ${roles.map(([role]) => role).join(', ')}`);
}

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
  await loadAllowed();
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
