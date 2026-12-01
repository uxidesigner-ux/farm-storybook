import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsUpDown, GitBranch, Maximize2, Search, X } from 'lucide-react';
import wbsSource from '../../content/wbs-data.json';
import planSource from '../../content/launch-plan.json';
import { HOLIDAYS, PEAKS, addCalendar, criticalChain, diffDays, isValidDate, mondayOf, roleTicketId, schedule, ticketId } from '../roadmap/schedule.mjs';
import type { Span, WbsTask } from '../roadmap/schedule.mjs';
import './gantt.css';

type Role = { code: string; name: string };
type Epic = { id: string; name: string; stage: string };
const wbs = wbsSource as unknown as { assumedStart: string; roles: Role[]; epics: Epic[]; tasks: WbsTask[]; statuses: { key: string; name: string }[] };
const gates = new Map((planSource as unknown as { gates: { id: string; name: string }[] }).gates.map((gate) => [gate.id, gate.name]));
const roleName = Object.fromEntries(wbs.roles.map((role) => [role.code, role.name]));
const statusName = Object.fromEntries(wbs.statuses.map((status) => [status.key, status.name]));
const taskById = new Map(wbs.tasks.map((task) => [task.id, task]));
const holidaySet = new Set(HOLIDAYS);
/** 묶음 색. 막대에만 쓰고 글자는 항상 진한 색으로 둔다. */
const palette = ['#3f7a5c', '#4f6fa8', '#9a6a2f', '#7d5aa6', '#2f8a8a', '#a8554f', '#5f7f2f', '#6d6d6d', '#b0782a', '#3e6e9e', '#8a4f7d', '#4d8a5f', '#7a6a3a'];

type Zoom = 'week' | 'month' | 'all';
type GroupBy = 'epic' | 'role';
type View = { gzoom: Zoom; gdate: string; grelated: boolean; gstart: string; gq: string; ggroup: GroupBy; gopen: string[] | null };
const SPAN: Record<Exclude<Zoom, 'all'>, number> = { week: 42, month: 126 };
const MIN_DAY: Record<Zoom, number> = { week: 16, month: 6, all: 3 };
const LABEL_WIDE = 340;
const LABEL_NARROW = 200;
const GROUP_H = 60;
const TASK_H = 52;
const pad = (n: number) => String(n).padStart(2, '0');
const localToday = () => { const now = new Date(); return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`; };
const short = (iso: string) => { const [, m, d] = iso.split('-').map(Number); return `${pad(m)}/${pad(d)}`; };
const full = (iso: string) => iso.replaceAll('-', '.');

/** 보기 상태는 주소 해시에 담는다. 새 탭·북마크·공유로 같은 화면을 다시 연다. */
function readView(): View {
  const raw = window.location.hash.replace(/^#/, '');
  const query = new URLSearchParams(raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : raw);
  let saved = '';
  try { saved = window.localStorage.getItem('fieldnotes:launch-start:v2') ?? ''; } catch { saved = ''; }
  const gstart = isValidDate(query.get('gstart') ?? '') ? query.get('gstart')! : isValidDate(saved) ? saved : wbs.assumedStart;
  const zoom = query.get('gzoom');
  const gzoom: Zoom = zoom === 'month' || zoom === 'all' ? zoom : 'week';
  const gdate = isValidDate(query.get('gdate') ?? '') ? query.get('gdate')! : mondayOf(gstart);
  const open = query.get('gopen');
  return { gzoom, gdate, grelated: query.get('grelated') === '1', gstart, gq: query.get('gq') ?? '', ggroup: query.get('ggroup') === 'role' ? 'role' : 'epic', gopen: open === null ? null : open.split(',').filter(Boolean) };
}
function writeView(view: View) {
  const query = new URLSearchParams({ tab: 'gantt', mode: 'fullscreen', grelated: view.grelated ? '1' : '0', gzoom: view.gzoom, gdate: view.gdate, gstart: view.gstart });
  if (view.gq) query.set('gq', view.gq);
  if (view.ggroup !== 'epic') query.set('ggroup', view.ggroup);
  if (view.gopen) query.set('gopen', view.gopen.join(','));
  const hash = `#wbs?${query.toString().replaceAll('%2C', ',')}`;
  if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
}
/** WBS 화면의 ‘간트차트’ 버튼이 새 탭으로 여는 주소. */
export function ganttHref(start: string) {
  return `./iframe.html?viewMode=docs&id=ops-gantt--docs#wbs?tab=gantt&grelated=0&mode=fullscreen&gzoom=week&gdate=${mondayOf(start)}&gstart=${start}`;
}

type Group = { key: string; title: string; chip: string; color: string; tasks: WbsTask[] };
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const update = () => setWidth(node.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export function GanttPage() {
  const [view, setView] = useState<View>(readView);
  const update = useCallback((patch: Partial<View>) => setView((current) => ({ ...current, ...patch })), []);
  useEffect(() => writeView(view), [view]);
  useEffect(() => { const onHash = () => setView(readView()); window.addEventListener('hashchange', onHash); return () => window.removeEventListener('hashchange', onHash); }, []);
  useEffect(() => { try { window.localStorage.setItem('fieldnotes:launch-start:v2', view.gstart); } catch { /* 이 탭에서만 유지 */ } }, [view.gstart]);

  const dates = useMemo(() => schedule(wbs.tasks, view.gstart), [view.gstart]);
  const chain = useMemo(() => criticalChain(wbs.tasks, dates, '7.04'), [dates]);
  const today = localToday();
  const projectStart = useMemo(() => [...dates.values()].map((span) => span.start).sort()[0], [dates]);
  const projectEnd = useMemo(() => [...dates.values()].map((span) => span.end).sort().at(-1)!, [dates]);

  const terms = view.gq.normalize('NFKC').toLocaleLowerCase('ko-KR').split(/\s+/).filter(Boolean);
  const visibleTasks = wbs.tasks.filter((task) => terms.every((term) => [task.id, ticketId(task), task.title, task.owner, roleName[task.owner], ...task.roles.map((item) => item.work)].join(' ').toLocaleLowerCase('ko-KR').includes(term)));
  const groups: Group[] = view.ggroup === 'epic'
    ? wbs.epics.map((epic, index) => ({ key: `E${epic.id}`, title: `${epic.id} · ${epic.name}`, chip: `E${epic.id}`, color: palette[index % palette.length], tasks: visibleTasks.filter((task) => task.epic === epic.id) }))
    : wbs.roles.map((role, index) => ({ key: role.code, title: role.name, chip: role.code, color: palette[index % palette.length], tasks: visibleTasks.filter((task) => task.owner === role.code) }));
  const shown = groups.filter((group) => group.tasks.length > 0);
  const isOpen = (key: string) => (view.gopen ? view.gopen.includes(key) : false);
  const toggle = (key: string) => update({ gopen: isOpen(key) ? (view.gopen ?? []).filter((item) => item !== key) : [...(view.gopen ?? []), key] });

  const rangeStart = view.gzoom === 'all' ? mondayOf(projectStart) : view.gdate;
  const days = view.gzoom === 'all' ? diffDays(rangeStart, projectEnd) + 8 : SPAN[view.gzoom];
  const rangeEnd = addCalendar(rangeStart, days - 1);
  const [trackRef, available] = useWidth();
  const LABEL = available < 760 ? LABEL_NARROW : LABEL_WIDE;
  const dayW = Math.max(MIN_DAY[view.gzoom], (available - LABEL) / days);
  const trackW = Math.round(dayW * days);
  const x = (iso: string) => diffDays(rangeStart, iso) * dayW;
  const outside = visibleTasks.filter((task) => { const span = dates.get(task.id)!; return span.end < rangeStart || span.start > rangeEnd; }).length;
  const move = (direction: number) => update({ gdate: addCalendar(view.gzoom === 'all' ? rangeStart : view.gdate, direction * (view.gzoom === 'month' ? 28 : 7) * (view.gzoom === 'week' ? 2 : 1)) });

  // 행 위치. 선행관계 선을 그릴 때 쓴다.
  const rows: { kind: 'group' | 'task'; group: Group; task?: WbsTask; top: number }[] = [];
  let top = 0;
  for (const group of shown) { rows.push({ kind: 'group', group, top }); top += GROUP_H; if (isOpen(group.key)) for (const task of group.tasks) { rows.push({ kind: 'task', group, task, top }); top += TASK_H; } }
  const rowOf = new Map(rows.filter((row) => row.task).map((row) => [row.task!.id, row]));
  const [selected, setSelected] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const open = (id: string) => { if (!selected) opener.current = document.activeElement as HTMLElement; setSelected(id); };
  const close = useCallback(() => { setSelected(null); window.setTimeout(() => opener.current?.focus(), 0); }, []);
  useEffect(() => { const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [close]);

  // 눈금: 월 이름, 주(월요일), 일.
  const ticks = useMemo(() => {
    const months: { left: number; label: string }[] = [];
    const weeks: { left: number; label: string }[] = [];
    const shade: { left: number; width: number; kind: string }[] = [];
    for (let i = 0; i < days; i += 1) {
      const day = addCalendar(rangeStart, i);
      const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
      if (i === 0 || day.endsWith('-01')) months.push({ left: i * dayW, label: `${day.slice(0, 4)}년 ${Number(day.slice(5, 7))}월` });
      if (weekday === 1) weeks.push({ left: i * dayW, label: short(day) });
      if (view.gzoom !== 'all' && (weekday === 0 || weekday === 6 || holidaySet.has(day))) shade.push({ left: i * dayW, width: dayW, kind: holidaySet.has(day) ? 'holiday' : 'weekend' });
    }
    return { months: months.filter((month, index) => !months[index + 1] || months[index + 1].left - month.left > 90), weeks: weeks.filter((_, index) => view.gzoom === 'week' || index % (view.gzoom === 'month' ? 2 : 4) === 0), shade };
  }, [rangeStart, days, dayW, view.gzoom]);

  const bar = (span: Span, color: string, children: ReactNode, className = '', label = '') => {
    if (span.end < rangeStart) return <span className="gt-out gt-out-left">← {short(span.start)}–{short(span.end)} · 기간 밖</span>;
    if (span.start > rangeEnd) return <span className="gt-out gt-out-right" style={{ right: 6 }}>{short(span.start)}–{short(span.end)} · 기간 밖 →</span>;
    const left = Math.max(0, x(span.start));
    const right = Math.min(trackW, x(span.end) + dayW);
    return <span className={`gt-bar ${className}`} style={{ left, width: Math.max(6, right - left), '--gt-color': color } as CSSProperties} title={label}>{children}</span>;
  };

  return <div className="gt-page sb-unstyled">
    <header className="gt-top">
      <div className="gt-title"><a href="./?path=/docs/ops-wbs--docs" target="_top" className="gt-back"><ArrowLeft size={16} aria-hidden="true" />WBS로 돌아가기</a><h1>간트차트</h1><p>출시 실행 · 작업 {wbs.tasks.length}개 · 역할 티켓 {wbs.tasks.reduce((sum, task) => sum + task.roles.length, 0)}개</p></div>
      <div className="gt-tools">
        <div className="gt-field"><label htmlFor="gt-start">브랜드 결정일(가정)</label><input id="gt-start" type="date" value={view.gstart} min="2026-11-24" max="2027-06-30" onChange={(event) => { const value = event.target.value; if (isValidDate(value) && value >= '2026-11-24' && value <= '2027-06-30') update({ gstart: value, gdate: mondayOf(value) }); }} /></div>
        <div className="gt-field gt-search"><label htmlFor="gt-q">작업 검색</label><div><Search size={15} aria-hidden="true" /><input id="gt-q" type="search" value={view.gq} placeholder="번호·작업·역할" onChange={(event) => update({ gq: event.target.value, gopen: event.target.value ? shown.map((group) => group.key) : view.gopen })} /></div></div>
        <div className="gt-field"><label htmlFor="gt-group">묶음 기준</label><select id="gt-group" value={view.ggroup} onChange={(event) => update({ ggroup: event.target.value as GroupBy, gopen: null })}><option value="epic">작업 구분</option><option value="role">담당 역할</option></select></div>
      </div>
    </header>
    <div className="gt-bar-row">
      <div className="gt-nav" role="group" aria-label="표시 기간 이동">
        <button type="button" onClick={() => move(-1)} aria-label="이전 기간" disabled={view.gzoom === 'all'}><ChevronLeft size={17} aria-hidden="true" /></button>
        <button type="button" onClick={() => update({ gdate: mondayOf(today), gzoom: view.gzoom === 'all' ? 'week' : view.gzoom })}>오늘</button>
        <button type="button" onClick={() => move(1)} aria-label="다음 기간" disabled={view.gzoom === 'all'}><ChevronRight size={17} aria-hidden="true" /></button>
        <strong className="gt-range">{full(rangeStart)} — {full(rangeEnd)}</strong>
      </div>
      <div className="gt-seg" role="group" aria-label="시간 단위">{([['week', '주 · 6주'], ['month', '월 · 18주'], ['all', '프로젝트 전체']] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={view.gzoom === key} onClick={() => update({ gzoom: key, gdate: view.gzoom === 'all' ? mondayOf(projectStart) : view.gdate })}>{key === 'all' && <Maximize2 size={14} aria-hidden="true" />}{label}</button>)}</div>
      <button type="button" className="gt-btn" aria-pressed={view.grelated} onClick={() => update({ grelated: !view.grelated })}><GitBranch size={15} aria-hidden="true" />선행관계 {view.grelated ? '켜짐' : '꺼짐'}</button>
      <button type="button" className="gt-btn" onClick={() => update({ gopen: shown.map((group) => group.key) })}><ChevronsUpDown size={15} aria-hidden="true" />모두 펼치기</button>
      <button type="button" className="gt-btn" onClick={() => update({ gopen: [] })}><ChevronsDownUp size={15} aria-hidden="true" />모두 접기</button>
      <p className="gt-count" role="status">{visibleTasks.length} / {wbs.tasks.length}개 작업{outside ? ` · 기간 밖 ${outside}개` : ''}</p>
    </div>
    <p className="gt-legend"><span><i className="gt-k" />작업</span><span><i className="gt-k gt-k-chain" />오픈일을 결정하는 작업</span><span><i className="gt-k gt-k-gate" />판정</span><span><i className="gt-k gt-k-peak" />명절 배송 집중</span><span><i className="gt-k gt-k-today" />오늘</span><span className="gt-readonly">일정은 결정일과 선행 관계로 자동 계산됩니다. 여기서는 끌어서 바꾸지 않고 WBS 원본이나 Jira에서 수정합니다.</span></p>

    <div className="gt-frame" ref={trackRef}>
      {shown.length === 0 ? <div className="gt-empty"><p>“{view.gq}”에 맞는 작업이 없습니다.</p><button type="button" className="gt-btn" onClick={() => update({ gq: '' })}>검색 지우기</button></div> : <div className="gt-grid" style={{ width: LABEL + trackW }}>
        <div className="gt-head" style={{ gridTemplateColumns: `${LABEL}px ${trackW}px` }}>
          <div className="gt-head-label"><strong>{view.ggroup === 'epic' ? '작업 구분 / 작업' : '담당 역할 / 작업'}</strong><span>묶음을 눌러 펼치고 · 작업을 눌러 상세 보기</span></div>
          <div className="gt-scale" aria-hidden="true">
            <div className="gt-months">{ticks.months.map((month) => <b key={month.left} style={{ left: month.left }}>{month.label}</b>)}</div>
            <div className="gt-weeks">{ticks.weeks.map((week) => <span key={week.left} style={{ left: week.left }}>{week.label}</span>)}</div>
            {today >= rangeStart && today <= rangeEnd && <em className="gt-today-chip" style={{ left: x(today) }}>오늘</em>}
          </div>
        </div>
        <div className="gt-body">
          <div className="gt-under" style={{ left: LABEL, width: trackW, height: top }} aria-hidden="true">
            {ticks.shade.map((item) => <i key={item.left} className={`gt-shade gt-${item.kind}`} style={{ left: item.left, width: item.width }} />)}
            {ticks.weeks.map((week) => <i key={week.left} className="gt-line" style={{ left: week.left }} />)}
            {PEAKS.filter((peak) => peak.to >= rangeStart && peak.from <= rangeEnd).map((peak) => <i key={peak.name} className="gt-peak" style={{ left: Math.max(0, x(peak.from)), width: Math.min(trackW, x(peak.to) + dayW) - Math.max(0, x(peak.from)) }} title={peak.name} />)}
            {today >= rangeStart && today <= rangeEnd && <i className="gt-today" style={{ left: x(today) }} />}
          </div>
          {view.grelated && <svg className="gt-links" style={{ left: LABEL, width: trackW, height: top }} aria-hidden="true"><defs><marker id="gt-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" fill="#5b685e" /></marker></defs>
            {rows.filter((row) => row.task).flatMap((row) => row.task!.deps.filter((dep) => rowOf.has(dep)).map((dep) => {
              const from = rowOf.get(dep)!; const a = dates.get(dep)!; const b = dates.get(row.task!.id)!;
              const x1 = Math.min(trackW, Math.max(0, x(a.end) + dayW)); const x2 = Math.min(trackW, Math.max(0, x(b.start)));
              const y1 = from.top + TASK_H / 2; const y2 = row.top + TASK_H / 2; const bend = Math.max(x1 + 6, Math.min(x2 - 6, x1 + 10));
              return <path key={`${dep}-${row.task!.id}`} d={`M${x1} ${y1} H${bend} V${y2} H${x2}`} className={chain.has(dep) && chain.has(row.task!.id) ? 'is-chain' : ''} markerEnd="url(#gt-arrow)" />;
            }))}
          </svg>}
          {rows.map((row) => {
            if (row.kind === 'group') {
              const { group } = row; const spans = group.tasks.map((task) => dates.get(task.id)!);
              const span = { start: spans.map((s) => s.start).sort()[0], end: spans.map((s) => s.end).sort().at(-1)! };
              const open = isOpen(group.key);
              return <div key={group.key} className={`gt-row gt-group${open ? ' is-open' : ''}`} style={{ gridTemplateColumns: `${LABEL}px ${trackW}px`, height: GROUP_H }}>
                <button type="button" className="gt-label" aria-expanded={open} onClick={() => toggle(group.key)}><ChevronDown size={16} aria-hidden="true" className="gt-caret" /><i className="gt-dot" style={{ background: group.color }} /><span className="gt-name"><strong>{group.title}</strong><small>{group.tasks.length}개 작업 · {short(span.start)}–{short(span.end)}</small></span><span className="gt-chip">{group.chip}</span></button>
                <div className="gt-track">{bar(span, group.color, <span className="gt-bar-text">{full(span.start)} → {full(span.end)}</span>, 'gt-summary', `${group.title} ${span.start}~${span.end}`)}</div>
              </div>;
            }
            const task = row.task!; const span = dates.get(task.id)!;
            const kind = task.gate ? 'gt-gate' : chain.has(task.id) ? 'gt-chain' : '';
            return <div key={task.id} className={`gt-row gt-task${selected === task.id ? ' is-selected' : ''}`} style={{ gridTemplateColumns: `${LABEL}px ${trackW}px`, height: TASK_H }}>
              <button type="button" className="gt-label" onClick={() => open(task.id)}><code>{ticketId(task)}</code><span className="gt-name"><strong>{task.title}</strong><span className="gt-sr"> {full(span.start)}부터 {full(span.end)}까지</span><small>{task.owner} · {statusName[task.status]}{task.gate ? ` · ${task.gate} ${gates.get(task.gate)}` : ''}{task.event ? ` · ${task.event}` : ''}</small></span></button>
              <div className="gt-track">{bar(span, row.group.color, <span className="gt-bar-text">{span.start === span.end ? short(span.start) : `${short(span.start)} → ${short(span.end)}`}</span>, kind, `${task.title} ${span.start}~${span.end}`)}</div>
            </div>;
          })}
        </div>
      </div>}
    </div>
    {selected && <Detail task={taskById.get(selected)!} span={dates.get(selected)!} dates={dates} onClose={close} onPick={setSelected} />}
  </div>;
}

function Detail({ task, span, dates, onClose, onPick }: { task: WbsTask; span: Span; dates: Map<string, Span>; onClose: () => void; onPick: (id: string) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.focus(); }, [task.id]);
  const next = wbs.tasks.filter((item) => item.deps.includes(task.id));
  return <aside className="gt-detail" aria-labelledby="gt-detail-title">
    <div className="gt-detail-head"><p><code>{ticketId(task)}</code>{task.gate && <b className="gt-tag">{task.gate}</b>}{task.event && <b className="gt-tag">{task.event}</b>}</p><button ref={ref} type="button" onClick={onClose} aria-label="상세 닫기"><X size={18} aria-hidden="true" /></button></div>
    <h2 id="gt-detail-title">{task.title}</h2>
    <dl>
      <div><dt>기간</dt><dd>{full(span.start)} → {full(span.end)} · {task.days}근무일</dd></div>
      <div><dt>실행 · 승인</dt><dd>{task.owner} {roleName[task.owner]} · {task.approver}</dd></div>
      <div><dt>상태</dt><dd>{statusName[task.status]}</dd></div>
      <div><dt>완료 기준</dt><dd>{task.output}</dd></div>
      {task.risk && <div><dt>주의</dt><dd>{task.risk}</dd></div>}
      <div><dt>선행</dt><dd>{task.deps.length ? task.deps.map((id) => <button key={id} type="button" className="gt-link" onClick={() => onPick(id)}>{id} {taskById.get(id)!.title} ({short(dates.get(id)!.end)} 종료)</button>) : '없음'}</dd></div>
      <div><dt>후행</dt><dd>{next.length ? next.map((item) => <button key={item.id} type="button" className="gt-link" onClick={() => onPick(item.id)}>{item.id} {item.title}</button>) : '없음'}</dd></div>
    </dl>
    <h3>역할 티켓 {task.roles.length}개</h3>
    <ul>{task.roles.map((item) => <li key={item.role}><code>{roleTicketId(task, item.role)}</code><span>{item.work}</span><small>{roleName[item.role]} · {item.effort}인일</small></li>)}</ul>
  </aside>;
}
