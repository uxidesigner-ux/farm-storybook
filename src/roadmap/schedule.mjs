// WBS 일정 계산. 화면(브라우저)과 Jira 출력(Node)이 같은 계산을 쓴다.
/** 주말이 아닌 공휴일. 시행 여부가 바뀔 수 있으므로 일정 확정 전에 관보·우주항공청 월력요항으로 확인한다. */
export const HOLIDAYS = ['2026-12-25', '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-01', '2027-05-05', '2027-05-13', '2027-08-16', '2027-09-14', '2027-09-15', '2027-09-16', '2027-10-04', '2027-10-11', '2027-12-27'];
/** 택배가 몰리는 명절 전후. 첫 오픈과 신규 이벤트를 피하는 기간. */
export const PEAKS = [{ name: '설 배송 집중 기간', from: '2027-01-25', to: '2027-02-12' }, { name: '추석 배송 집중 기간', from: '2027-08-30', to: '2027-09-20' }];
const holidays = new Set(HOLIDAYS);
const DAY = 86400000;
const toTime = (iso) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (time) => new Date(time).toISOString().slice(0, 10);
export const addCalendar = (iso, days) => toIso(toTime(iso) + days * DAY);
export const diffDays = (from, to) => Math.round((toTime(to) - toTime(from)) / DAY);
export const isValidDate = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso ?? '') && !Number.isNaN(toTime(iso)) && toIso(toTime(iso)) === iso;
export function isWorkday(iso) { const day = new Date(toTime(iso)).getUTCDay(); return day !== 0 && day !== 6 && !holidays.has(iso); }
export function workdayOnOrAfter(iso) { let date = iso; while (!isWorkday(date)) date = addCalendar(date, 1); return date; }
/** 시작일을 1일째로 세어 count번째 근무일. */
export function addWorkdays(iso, count) { let date = workdayOnOrAfter(iso); for (let left = count; left > 0; ) { date = addCalendar(date, 1); if (isWorkday(date)) left -= 1; } return date; }
export function workdaysBetween(from, to) { const out = []; for (let date = from; date <= to; date = addCalendar(date, 1)) if (isWorkday(date)) out.push(date); return out; }
export function mondayOf(iso) { const day = new Date(toTime(iso)).getUTCDay(); return addCalendar(iso, -((day + 6) % 7)); }

/** 선행 작업이 끝난 다음 근무일에 시작하는 일정. 순환·누락 선행은 오류로 알린다. */
export function schedule(tasks, start) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const done = new Map();
  const visiting = new Set();
  const base = workdayOnOrAfter(start);
  const visit = (id) => {
    if (done.has(id)) return done.get(id);
    if (visiting.has(id)) throw new Error(`선행 작업이 순환합니다: ${id}`);
    const task = byId.get(id);
    if (!task) throw new Error(`없는 작업을 선행으로 지정했습니다: ${id}`);
    visiting.add(id);
    let from = base;
    for (const dep of task.deps) { const next = addWorkdays(visit(dep).end, 1); if (next > from) from = next; }
    if (task.lag) from = addWorkdays(from, task.lag);
    let end = addWorkdays(from, task.days - 1);
    if (task.span) { const limit = visit(task.span[1]).end; if (limit > end) end = limit; }
    visiting.delete(id);
    const result = { start: from, end };
    done.set(id, result);
    return result;
  };
  for (const task of tasks) visit(task.id);
  return done;
}
/** target까지 일정을 결정하는 작업 사슬. */
export function criticalChain(tasks, dates, target) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const chain = new Set();
  let id = target;
  while (id) {
    chain.add(id);
    const deps = byId.get(id).deps;
    id = deps.reduce((best, dep) => (!best || dates.get(dep).end > dates.get(best).end ? dep : best), undefined);
  }
  return chain;
}
/** 역할별 주간 공수. 작업 기간에 고르게 나눈 계획치다. */
export function weeklyLoad(tasks, dates, roleCodes) {
  const load = {};
  for (const code of roleCodes) load[code] = {};
  for (const task of tasks) {
    const { start, end } = dates.get(task.id);
    const days = workdaysBetween(start, end);
    for (const item of task.roles) for (const day of days) { const week = mondayOf(day); load[item.role][week] = (load[item.role][week] ?? 0) + item.effort / days.length; }
  }
  return load;
}
export const ticketId = (task) => `WBS-${task.id}`;
export const roleTicketId = (task, role) => `WBS-${task.id}-${role}`;
