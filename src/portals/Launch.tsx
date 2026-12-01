import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { AlertTriangle, ArrowRight, CalendarDays, ChevronDown, Download, Flag, GanttChart, Search, Target } from 'lucide-react';
import wbsSource from '../../content/wbs-data.json';
import planSource from '../../content/launch-plan.json';
import portfolioSource from '../../content/portfolio-data.json';
import { PEAKS, addCalendar, criticalChain, diffDays, isValidDate, mondayOf, schedule, ticketId, roleTicketId, weeklyLoad } from '../roadmap/schedule.mjs';
import type { Span, WbsTask } from '../roadmap/schedule.mjs';
import { buildIssues, toCsv } from '../roadmap/jira.mjs';
import { ganttHref } from './Gantt';
import { VoteBadge, VoteSummary, useVoteCounts } from './VoteCounts';
import './operations.css';
import './launch.css';

type Role = { code: string; name: string; capacity: number };
type Epic = { id: string; name: string; stage: string };
const wbs = wbsSource as unknown as { assumedStart: string; hoursPerDay: number; updatedAt: string; note: string; roles: Role[]; epics: Epic[]; tasks: WbsTask[]; statuses: { key: string; name: string }[] };
type Kpi = { id: string; name: string; formula: string; why: string; owner: string; cadence: string; targets: Record<string, string>; stop: string };
type LaunchEvent = { code: string; ticket: string; name: string; stage: string; purpose: string; hypothesis: string; audience: string; mechanic: string; kpis: string[][]; guardrail: string; stop: string; next: string };
const plan = planSource as unknown as { northStar: { name: string; formula: string; why: string }; firstActions: { when: string; title: string; detail: string; tickets: string[] }[]; brands: { slug: string; promise: string; proof: string; firstWork: string; eventFocus: string; watch: string }[]; gates: { id: string; name: string; question: string; pass: string[]; fail: string }[]; foothold: string[]; kpis: Kpi[]; events: LaunchEvent[]; calculator: { note: string; fields: [string, string, number, string][] } };
const brandName = Object.fromEntries((portfolioSource as { brands: { slug: string; name: string }[] }).brands.map((brand) => [brand.slug, brand.name]));
const roleName = Object.fromEntries(wbs.roles.map((role) => [role.code, role.name]));
const statusName = Object.fromEntries(wbs.statuses.map((status) => [status.key, status.name]));
const taskById = new Map(wbs.tasks.map((task) => [task.id, task]));
const gateTask = (id: string) => wbs.tasks.find((task) => task.gate === id)!;
const stages = [{ key: 'prep', name: '준비·협의' }, { key: 'build', name: '제작·구축' }, { key: 'launch', name: '검증·출시' }, { key: 'operate', name: '안정화·재구매' }, { key: 'grow', name: '성장·발판' }];
const stageOf = Object.fromEntries(wbs.epics.map((epic) => [epic.id, epic.stage]));
const ticketCount = wbs.tasks.reduce((sum, task) => sum + task.roles.length, 0);
const eff = (value: number) => Number(value.toFixed(2)).toLocaleString('ko-KR');
const fmt = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return `${y}.${m}.${d}`; };
const short = (iso: string) => { const [, m, d] = iso.split('-').map(Number); return `${m}/${d}`; };

const KEY = 'fieldnotes:launch-start:v2';
function useStart() {
  const [start, setStart] = useState(() => { try { const saved = window.localStorage.getItem(KEY) ?? ''; return isValidDate(saved) ? saved : wbs.assumedStart; } catch { return wbs.assumedStart; } });
  useEffect(() => { try { window.localStorage.setItem(KEY, start); } catch { /* 저장이 막힌 환경에서는 이 화면에서만 유지된다 */ } }, [start]);
  const dates = useMemo(() => schedule(wbs.tasks, start), [start]);
  return { start, setStart, dates };
}
function Shell({ code, title, lead, current, children }: { code: string; title: string; lead: string; current: string; children: ReactNode }) {
  const links = [['ops-roadmap', '출시 로드맵'], ['ops-wbs', '역할별 WBS'], ['ops-events', '운영 이벤트·KPI']];
  return <div className="ops-page ln-page sb-unstyled">
    <header className="ln-top"><a href="./?path=/docs/ops-home--docs" target="_top">서비스 운영 기준</a><nav aria-label="출시 실행 화면">{links.map(([id, label]) => <a key={id} href={`./?path=/docs/${id}--docs`} target="_top" aria-current={current === id ? 'page' : undefined}>{label}</a>)}</nav></header>
    <main className="ln-main"><div className="ln-head"><p className="ln-code">{code}</p><h1>{title}</h1><p className="ln-lead">{lead}</p><p className="ln-state"><strong>운영 제안</strong> 일정·공수·목표값은 계획 가정입니다. 실제 담당자, 농가 조건, 심사 결과로 갱신합니다.</p></div>{children}</main>
  </div>;
}
function StartControl({ start, setStart, dates }: { start: string; setStart: (value: string) => void; dates: Map<string, Span> }) {
  const open = dates.get('7.04')!.start;
  const peak = PEAKS.find((item) => open >= item.from && open <= item.to);
  return <div className="ln-start">
    <div className="ln-start-field"><label htmlFor="ln-start">브랜드 결정일(가정)</label><input id="ln-start" type="date" value={start} min="2026-11-24" max="2027-06-30" onChange={(event) => { const value = event.target.value; if (isValidDate(value) && value >= '2026-11-24' && value <= '2027-06-30') setStart(value); }} /><p>날짜를 바꾸면 모든 티켓 일정이 다시 계산됩니다. 이 선택은 이 브라우저에만 남고 팀에 공유되지 않습니다.</p></div>
    <dl className="ln-dates">{([['온라인 판매 오픈', '7.04'], ['운영 안정화 판정', '9.08'], ['재구매 판정', '10.07'], ['2차년도 판정', '12.05']] as const).map(([label, id]) => <div key={id}><dt>{label}</dt><dd>{fmt(dates.get(id)!.start)}</dd></div>)}</dl>
    {peak && <p className="ln-warn" role="status"><AlertTriangle size={18} aria-hidden="true" /><span><strong>오픈 예정일이 {peak.name}({short(peak.from)}~{short(peak.to)})과 겹칩니다.</strong> 신선식품의 첫 배송 사고 위험이 큽니다. 파일럿까지만 진행하고 {fmt(addCalendar(peak.to, 3))} 이후에 여는 안을 권합니다.</span></p>}
  </div>;
}
function Ticket({ id, dates }: { id: string; dates: Map<string, Span> }) {
  const task = taskById.get(id)!;
  return <li className="ln-ticket"><code>{ticketId(task)}</code><span>{task.title}</span><small>{task.owner} · {short(dates.get(id)!.start)}~{short(dates.get(id)!.end)}</small></li>;
}

export function LaunchRoadmapPage() {
  const { start, setStart, dates } = useStart();
  const [brand, setBrand] = useState(plan.brands[0].slug);
  const votes = useVoteCounts();
  const chain = useMemo(() => [...criticalChain(wbs.tasks, dates, '7.04')].reverse(), [dates]);
  const picked = plan.brands.find((item) => item.slug === brand)!;
  return <Shell code="R01 / 출시 실행" title="브랜드 결정부터 첫해 운영까지" lead="브랜드가 정해지면 무엇을 먼저 하고, 어떤 조건을 통과해야 다음 단계로 가는지 한 흐름으로 정리했습니다." current="ops-roadmap">
    <StartControl start={start} setStart={setStart} dates={dates} />
    <section aria-labelledby="first"><h2 id="first">브랜드가 결정되면 이 순서로 시작합니다</h2><p className="ln-sub">농가 협의는 브랜드 결정을 기다릴 필요가 없습니다. 반대로 포장 발주와 계정 공개는 이름 사용 확정(G0) 전에는 하지 않습니다. 날짜는 위 결정일 기준이며, 결정 전 작업은 더 일찍 시작할 수 있습니다.</p>
      <ol className="ln-first">{plan.firstActions.map((action) => <li key={action.title}><p className="ln-when">{action.when}</p><div><h3>{action.title}</h3><p>{action.detail}</p><ul>{action.tickets.map((id) => <Ticket key={id} id={id} dates={dates} />)}</ul></div></li>)}</ol></section>
    <section aria-labelledby="brand"><h2 id="brand">어느 브랜드가 선정되는지에 따라 달라지는 일</h2><p className="ln-sub">전체 일정은 같고, 먼저 확보할 증거와 중심 이벤트가 달라집니다.</p>
      <VoteSummary />
      <div className="ln-tabs" role="group" aria-label="브랜드 후보">{plan.brands.map((item) => <button key={item.slug} type="button" aria-pressed={brand === item.slug} onClick={() => setBrand(item.slug)}>{brandName[item.slug]}<VoteBadge slug={item.slug} counts={votes.counts} status={votes.status} /></button>)}</div>
      <dl className="ln-brand" aria-live="polite">{[['핵심 약속 가설', picked.promise], ['필요한 증거', picked.proof], ['가장 먼저 할 일', picked.firstWork], ['중심 이벤트', picked.eventFocus], ['주의할 점', picked.watch]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>
    <section aria-labelledby="gates"><h2 id="gates">아홉 개의 판정 지점</h2><p className="ln-sub">날짜가 되어도 조건을 채우지 못하면 넘어가지 않습니다.</p>
      <ol className="ln-gates">{[...plan.gates].sort((a, b) => dates.get(gateTask(a.id).id)!.start.localeCompare(dates.get(gateTask(b.id).id)!.start)).map((gate) => <li key={gate.id}><div className="ln-gate-id"><strong>{gate.id}</strong><time dateTime={dates.get(gateTask(gate.id).id)!.end}>{fmt(dates.get(gateTask(gate.id).id)!.end)}</time></div><div><h3>{gate.name}</h3><p className="ln-question">{gate.question}</p><ul className="ln-bullets">{gate.pass.map((item) => <li key={item}>{item}</li>)}</ul><p className="ln-fail"><strong>통과하지 못하면</strong> {gate.fail}</p></div></li>)}</ol></section>
    <section aria-labelledby="roles"><h2 id="roles">역할별로 맡는 과정</h2><p className="ln-sub">각 직군이 실행 책임을 맡는 작업입니다. 직군은 채용 인원 수가 아니며 한 사람이 겸할 수 있습니다.</p>
      <div className="ln-scroll" role="region" aria-label="역할별 단계 표" tabIndex={0}><table className="ln-table ln-matrix"><thead><tr><th scope="col">역할</th>{stages.map((stage) => <th key={stage.key} scope="col">{stage.name}</th>)}</tr></thead><tbody>{wbs.roles.map((role) => <tr key={role.code}><th scope="row">{role.code}<small>{role.name}</small></th>{stages.map((stage) => { const own = wbs.tasks.filter((task) => task.owner === role.code && stageOf[task.epic] === stage.key); const help = wbs.tasks.filter((task) => task.owner !== role.code && stageOf[task.epic] === stage.key && task.roles.some((item) => item.role === role.code)).length; return <td key={stage.key}>{own.length > 0 && <ul>{own.map((task) => <li key={task.id}>{task.title}</li>)}</ul>}{help > 0 ? <small>참여 {help}건</small> : own.length === 0 && <small>없음</small>}</td>; })}</tr>)}</tbody></table></div></section>
    <section aria-labelledby="chain"><h2 id="chain">오픈일을 결정하는 작업</h2><p className="ln-sub">아래 작업이 하루 늦으면 오픈도 늦어집니다. 나머지 작업보다 먼저 관리합니다.</p><ol className="ln-chain">{chain.map((id) => <Ticket key={id} id={id} dates={dates} />)}</ol></section>
  </Shell>;
}

function save(name: string, text: string) { const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); const a = document.createElement('a'); a.href = url; a.download = name; a.target = '_self'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
type View = 'list' | 'gantt' | 'role';
export function LaunchWbsPage() {
  const { start, setStart, dates } = useStart();
  const [view, setView] = useState<View>('list');
  const [role, setRole] = useState(''); const [epic, setEpic] = useState(''); const [status, setStatus] = useState(''); const [query, setQuery] = useState(''); const [free, setFree] = useState(false);
  const terms = query.normalize('NFKC').toLocaleLowerCase('ko-KR').split(/\s+/).filter(Boolean);
  const tasks = wbs.tasks.filter((task) => (!role || task.roles.some((item) => item.role === role)) && (!epic || task.epic === epic) && (!status || task.status === status) && (!free || task.brandFree) && terms.every((term) => [task.id, ticketId(task), task.title, task.output, ...task.roles.map((item) => item.work)].join(' ').toLocaleLowerCase('ko-KR').includes(term)));
  const filtered = Boolean(role || epic || status || query || free);
  const reset = () => { setRole(''); setEpic(''); setStatus(''); setQuery(''); setFree(false); };
  const items = tasks.reduce((sum, task) => sum + (role ? 1 : task.roles.length), 0);
  const download = () => save(`jira-wbs-${start}.csv`, toCsv(buildIssues(wbs, plan, start), wbs.hoursPerDay));
  return <Shell code="R02 / 출시 실행" title="역할별 WBS 티켓" lead={`작업 ${wbs.tasks.length}개를 ${wbs.roles.length}개 직군의 업무 티켓 ${ticketCount}개로 나눴습니다. 기존 WBS Excel의 작업 번호를 그대로 씁니다.`} current="ops-wbs">
    <StartControl start={start} setStart={setStart} dates={dates} />
    <section className="ln-export" aria-labelledby="export"><div><h2 id="export">Jira로 옮기기</h2><p>에픽 → 스토리(작업) → 하위 작업(역할 티켓) 구조입니다. CSV에는 위 결정일로 계산한 일정이 들어가며, 선행 관계 연결과 상태 동기화는 저장소의 <code>scripts/jira-sync.mjs</code>가 맡습니다. 아직 실제 Jira에는 연결하지 않았습니다.</p></div><div className="ln-export-actions"><a className="ln-button" href={ganttHref(start)} target="_blank" rel="noopener"><GanttChart size={17} aria-hidden="true" />간트차트<span className="ops-sr-only"> (새 탭에서 열림)</span></a><button type="button" className="ln-button" onClick={download}><Download size={17} aria-hidden="true" />Jira CSV 내려받기</button></div></section>
    <section aria-label="티켓 찾기" className="ln-filters">
      <div className="ln-field ln-wide"><label htmlFor="q">검색</label><div className="ln-search"><Search size={17} aria-hidden="true" /><input id="q" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="번호·작업·업무 (예: 3.04, 농가, 환불)" /></div></div>
      <div className="ln-field"><label htmlFor="f-role">역할</label><select id="f-role" value={role} onChange={(event) => setRole(event.target.value)}><option value="">전체 역할</option>{wbs.roles.map((item) => <option key={item.code} value={item.code}>{item.code} · {item.name}</option>)}</select></div>
      <div className="ln-field"><label htmlFor="f-epic">묶음</label><select id="f-epic" value={epic} onChange={(event) => setEpic(event.target.value)}><option value="">전체 묶음</option>{wbs.epics.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.name}</option>)}</select></div>
      <div className="ln-field"><label htmlFor="f-status">상태</label><select id="f-status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">전체 상태</option>{wbs.statuses.map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}</select></div>
      <label className="ln-check"><input type="checkbox" checked={free} onChange={(event) => setFree(event.target.checked)} />브랜드 결정 전에도 가능한 작업만</label>
    </section>
    <div className="ln-bar"><p role="status"><strong>작업 {tasks.length}개</strong> · 역할 티켓 {items}개</p>{filtered && <button type="button" className="ln-text" onClick={reset}>필터 초기화</button>}<div className="ln-tabs" role="group" aria-label="보기 방식">{([['list', '티켓'], ['gantt', '일정표'], ['role', '주간 공수']] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>)}</div></div>
    {tasks.length === 0 ? <div className="ln-empty"><h3>조건에 맞는 티켓이 없습니다</h3><p>검색어를 줄이거나 필터를 초기화해 보세요.</p><button type="button" className="ln-button" onClick={reset}>필터 초기화</button></div>
      : view === 'list' ? <TicketList tasks={tasks} role={role} dates={dates} /> : view === 'gantt' ? <Gantt tasks={tasks} dates={dates} /> : <LoadTable tasks={wbs.tasks} dates={dates} role={role} />}
  </Shell>;
}
function TicketList({ tasks, role, dates }: { tasks: WbsTask[]; role: string; dates: Map<string, Span> }) {
  return <>{wbs.epics.map((epic) => { const own = tasks.filter((task) => task.epic === epic.id); if (!own.length) return null; return <section key={epic.id} className="ln-epic" aria-labelledby={`epic-${epic.id}`}><h2 id={`epic-${epic.id}`}><code>E{epic.id}</code>{epic.name}<small>{own.length}개</small></h2><ul>{own.map((task) => { const span = dates.get(task.id)!; return <li key={task.id}><details className="ln-story"><summary><code>{ticketId(task)}</code><span className="ln-story-title">{task.title}<span className="ln-tags">{task.gate && <b className="ln-tag ln-tag-gate">{task.gate}</b>}{task.event && <b className="ln-tag ln-tag-event">{task.event}</b>}{task.brandFree && <b className="ln-tag">결정 전 가능</b>}{task.origin === 'new' && <b className="ln-tag">신규</b>}{task.changeNote && <b className="ln-tag">변경</b>}</span></span><span className="ln-owner">{task.owner}</span><span className="ln-span">{short(span.start)}~{short(span.end)}</span><span className="ln-status">{statusName[task.status]}</span><ChevronDown size={18} aria-hidden="true" /></summary>
    <div className="ln-detail"><dl><div><dt>산출물·완료 기준</dt><dd>{task.output}</dd></div>{task.risk && <div><dt>주의</dt><dd>{task.risk}</dd></div>}<div><dt>승인</dt><dd>{task.approver} {roleName[task.approver]}</dd></div><div><dt>선행</dt><dd>{task.deps.length ? task.deps.map((id) => `${id} ${taskById.get(id)!.title}`).join(', ') : '없음'}</dd></div>{task.changeNote && <div><dt>기존 WBS와 다른 점</dt><dd>{task.changeNote}</dd></div>}</dl>
      <h3>역할 티켓</h3><ul className="ln-roles">{task.roles.filter((item) => !role || item.role === role).map((item) => <li key={item.role}><code>{roleTicketId(task, item.role)}</code><span>{item.work}</span><small>{roleName[item.role]} · {eff(item.effort)}인일</small></li>)}</ul></div></details></li>; })}</ul></section>; })}</>;
}
function Gantt({ tasks, dates }: { tasks: WbsTask[]; dates: Map<string, Span> }) {
  const sorted = [...tasks].sort((a, b) => dates.get(a.id)!.start.localeCompare(dates.get(b.id)!.start));
  const first = mondayOf(dates.get(sorted[0].id)!.start);
  const last = sorted.map((task) => dates.get(task.id)!.end).sort().at(-1)!;
  const weeks = Math.floor(diffDays(first, last) / 7) + 1;
  const chain = criticalChain(wbs.tasks, dates, '7.04');
  const px = weeks > 30 ? 4 : 10;
  const months: { label: string; left: number }[] = [];
  for (let i = 0; i <= diffDays(first, last); i += 1) { const day = addCalendar(first, i); if (i === 0 || day.endsWith('-01')) months.push({ label: `${Number(day.slice(5, 7))}월`, left: i * px }); }
  const visible = months.filter((month, index) => !months[index + 1] || months[index + 1].left - month.left > 34);
  return <><p className="ln-key"><span className="ln-k ln-k-chain" />오픈일을 결정하는 작업<span className="ln-k" />일반 작업<span className="ln-k ln-k-gate" />판정<span className="ln-k ln-k-event" />이벤트<span className="ln-k ln-k-peak" />명절 배송 집중</p>
    <div className="ln-scroll ln-gantt" role="region" aria-label="작업 일정표. 좌우로 넘겨 볼 수 있습니다" tabIndex={0}><div style={{ width: `calc(var(--name) + ${weeks * 7 * px}px)` }}>
      <div className="ln-g-row ln-g-head"><span>작업</span><div>{visible.map((month) => <b key={month.left} style={{ left: month.left }}>{month.label}</b>)}</div></div>
      {sorted.map((task) => { const span = dates.get(task.id)!; return <div key={task.id} className="ln-g-row"><span><code>{task.id}</code>{task.title}</span><div>{PEAKS.filter((peak) => peak.to >= first && peak.from <= last).map((peak) => <i key={peak.name} className="ln-peak" style={{ left: diffDays(first, peak.from) * px, width: (diffDays(peak.from, peak.to) + 1) * px }} />)}<em className={`ln-g-bar${task.gate ? ' is-gate' : task.event ? ' is-event' : chain.has(task.id) ? ' is-chain' : ''}`} style={{ left: diffDays(first, span.start) * px, width: Math.max(6, (diffDays(span.start, span.end) + 1) * px) }}><span className="ops-sr-only">{fmt(span.start)}부터 {fmt(span.end)}까지, {task.owner}</span></em></div></div>; })}
    </div></div></>;
}
function LoadTable({ tasks, dates, role }: { tasks: WbsTask[]; dates: Map<string, Span>; role: string }) {
  const load = useMemo(() => weeklyLoad(tasks, dates, wbs.roles.map((item) => item.code)), [tasks, dates]);
  const opening = mondayOf(dates.get('9.08')!.end);
  const weeks = [...new Set(Object.values(load).flatMap((row) => Object.keys(row)))].sort().filter((week) => week <= opening);
  const over = wbs.roles.flatMap((item) => weeks.filter((week) => (load[item.code][week] ?? 0) > item.capacity + 0.01).map((week) => `${item.code} ${short(week)} 주 ${eff(load[item.code][week])}/${item.capacity}`));
  return <><p className="ln-sub">운영 안정화 판정까지의 주별 인일입니다. 작업 기간에 고르게 나눈 값이며, 가용일은 기존 WBS의 비교용 상한입니다. 역할 이외의 필터는 적용되지 않습니다.</p>
    {over.length > 0 && <p className="ln-warn"><AlertTriangle size={18} aria-hidden="true" /><span><strong>가용일을 넘는 주가 {over.length}건 있습니다.</strong> {over.join(' · ')}</span></p>}
    <div className="ln-scroll" role="region" aria-label="역할별 주간 공수 표" tabIndex={0}><table className="ln-table ln-load"><thead><tr><th scope="col">역할</th><th scope="col">주 가용일</th>{weeks.map((week) => <th key={week} scope="col">{short(week)}</th>)}</tr></thead><tbody>{wbs.roles.filter((item) => !role || item.code === role).map((item) => <tr key={item.code}><th scope="row">{item.code}</th><td>{item.capacity}</td>{weeks.map((week) => { const value = load[item.code][week] ?? 0; const ratio = value / item.capacity; return <td key={week} className={ratio > 1.002 ? 'is-over' : ratio > 0.7 ? 'is-high' : ratio > 0.3 ? 'is-mid' : ''}>{value ? value.toFixed(1) : '–'}{ratio > 1.002 && <span className="ops-sr-only"> 초과</span>}</td>; })}</tr>)}</tbody></table></div></>;
}

export function LaunchEventsPage() {
  const { start, setStart, dates } = useStart();
  const groups = [...new Set(plan.events.map((event) => event.stage))];
  return <Shell code="R03 / 출시 실행" title="운영 이벤트와 KPI" lead="매출을 크게 만드는 행사보다, 다음 결정을 내릴 증거를 얻는 이벤트로 설계했습니다. 단계마다 확인할 질문이 하나씩 있습니다." current="ops-events">
    <StartControl start={start} setStart={setStart} dates={dates} />
    <section className="ln-star" aria-labelledby="star"><p className="ln-code"><Target size={16} aria-hidden="true" /> 가장 중요한 지표</p><h2 id="star">{plan.northStar.name}</h2><p>{plan.northStar.formula}</p><p>{plan.northStar.why}</p></section>
    <section aria-labelledby="flow"><h2 id="flow">한 단계씩 증명합니다</h2><ol className="ln-flow">{[['안정화', '약속을 지킬 수 있는가', 'G5'], ['재구매', '할인 없이 다시 사는가', 'G6'], ['성장', '돈을 쓰면 건강하게 커지는가', 'G7'], ['발판', '다음 해에도 이어지는가', 'G8']].map(([name, question, gate], index) => <li key={name}><b>{name}</b><span>{question}</span><small>{gate} · {fmt(dates.get(gateTask(gate).id)!.end)}</small>{index < 3 && <ArrowRight size={18} aria-hidden="true" />}</li>)}</ol></section>
    {groups.map((stage) => <section key={stage} aria-labelledby={`stage-${stage}`}><h2 id={`stage-${stage}`}>{stage} 이벤트</h2><div className="ln-events">{plan.events.filter((event) => event.stage === stage).map((event) => { const span = dates.get(event.ticket)!; const task = taskById.get(event.ticket)!; return <article key={event.code} aria-labelledby={event.code}><header><p><b className="ln-tag ln-tag-event">{event.code}</b><CalendarDays size={15} aria-hidden="true" />{fmt(span.start)} ~ {fmt(span.end)}</p><h3 id={event.code}>{event.name}</h3><p className="ln-question">{event.purpose}</p></header><dl><div><dt>가설</dt><dd>{event.hypothesis}</dd></div><div><dt>대상</dt><dd>{event.audience}</dd></div><div><dt>방식</dt><dd>{event.mechanic}</dd></div></dl><table className="ln-kpi"><caption>목표 제안</caption><tbody>{event.kpis.map(([name, target]) => <tr key={name}><th scope="row">{name}</th><td>{target}</td></tr>)}</tbody></table><dl><div><dt>지킬 선</dt><dd>{event.guardrail}</dd></div><div><dt>중단 기준</dt><dd>{event.stop}</dd></div><div><dt>다음 결정</dt><dd>{event.next}</dd></div></dl><p className="ln-event-foot"><code>{ticketId(task)}</code> {task.roles.map((item) => item.role).join(' · ')}</p></article>; })}</div></section>)}
    <section aria-labelledby="kpi"><h2 id="kpi">단계별 KPI 목표 제안</h2><p className="ln-sub">업계 통계가 아닌 내부 제안값입니다. 파일럿과 첫 4주의 실제 기준선이 나오면 G5에서 다시 정합니다.</p>
      <div className="ln-scroll" role="region" aria-label="단계별 KPI 표" tabIndex={0}><table className="ln-table ln-kpis"><thead><tr><th scope="col">지표</th><th scope="col">계산 방법</th><th scope="col">담당·주기</th><th scope="col">G5 안정화</th><th scope="col">G6 재구매</th><th scope="col">G7 성장</th><th scope="col">G8 발판</th><th scope="col">중단선</th></tr></thead><tbody>{plan.kpis.map((kpi) => <tr key={kpi.id}><th scope="row">{kpi.name}<small>{kpi.why}</small></th><td>{kpi.formula}</td><td>{kpi.owner} · {kpi.cadence}</td>{['G5', 'G6', 'G7', 'G8'].map((gate) => <td key={gate}>{kpi.targets[gate]}</td>)}<td>{kpi.stop}</td></tr>)}</tbody></table></div></section>
    <Calculator />
    <section aria-labelledby="foothold"><h2 id="foothold">성공의 발판이 만들어졌다고 보는 조건</h2><p className="ln-sub">다섯 가지 중 네 가지 이상을 충족하면 2차년도 확대를 검토합니다.</p><ol className="ln-foothold">{plan.foothold.map((item) => <li key={item}><Flag size={18} aria-hidden="true" />{item}</li>)}</ol></section>
  </Shell>;
}
function Calculator() {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(plan.calculator.fields.map(([key, , value]) => [key, String(value)])));
  const v = (key: string) => { const n = Number(values[key]); return Number.isFinite(n) && n >= 0 ? n : 0; };
  const invalid = plan.calculator.fields.filter(([key]) => values[key].trim() === '' || !(Number(values[key]) >= 0));
  const margin = v('revenue') - v('produce') - v('packing') - v('labor') - v('shipping') - v('revenue') * (v('feeRate') + v('lossRate')) / 100;
  const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;
  const out: [string, string, string][] = [
    ['광고 전 주문당 기여이익', won(margin), v('revenue') > 0 ? `순매출의 ${(margin / v('revenue') * 100).toFixed(1)}%` : '순매출을 입력하세요'],
    ['월 손익분기 주문', margin > 0 ? `${Math.ceil(v('fixed') / margin).toLocaleString('ko-KR')}건` : '계산 불가', margin > 0 ? '고정비 ÷ 주문당 기여이익' : '팔수록 손실입니다. 가격·구성부터 조정하세요'],
    ['신규 고객 1명의 획득비용 상한', margin > 0 ? won(margin * v('orders90')) : '0원', '90일 누적 기여이익. 이 이상 쓰면 회수하지 못합니다']];
  return <section aria-labelledby="calc"><h2 id="calc">주문당 손익 계산</h2><p className="ln-sub">{plan.calculator.note} G2에서 확정한 값을 넣어 판매 가능 여부를 판단하세요. 입력값은 저장되지 않습니다.</p>
    <div className="ln-calc"><div className="ln-calc-in">{plan.calculator.fields.map(([key, label, , unit]) => <div key={key}><label htmlFor={`c-${key}`}>{label}</label><div><input id={`c-${key}`} type="number" inputMode="decimal" min="0" step="any" value={values[key]} aria-invalid={invalid.some(([id]) => id === key)} onChange={(event) => setValues({ ...values, [key]: event.target.value })} /><span>{unit}</span></div></div>)}</div>
      <div className="ln-calc-out" role="status">{invalid.length > 0 ? <p>0 이상의 숫자를 입력하세요: {invalid.map(([, label]) => label).join(', ')}</p> : <dl>{out.map(([label, value, note]) => <div key={label}><dt>{label}</dt><dd className={value.startsWith('-') ? 'is-loss' : ''}>{value}</dd><dd className="ln-note">{note}</dd></div>)}</dl>}</div></div></section>;
}
