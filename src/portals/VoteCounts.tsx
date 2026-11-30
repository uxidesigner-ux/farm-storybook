import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ThumbsUp } from 'lucide-react';
import portfolio from '../../content/portfolio-data.json';
import './vote-counts.css';

// 포트폴리오 추천 집계(읽기 전용). 브라우저 식별값을 보내지 않으므로 추천 상태는 바뀌지 않는다.
const endpoint = `${portfolio.showcaseUrl}/api/votes`;
const slugs = portfolio.brands.map((brand) => brand.slug);
type Counts = Record<string, number>;
type State = { status: 'loading' | 'ready' | 'error'; counts: Counts | null; at: Date | null };
let cache: { time: number; promise: Promise<Counts> } | null = null;

function load(force = false): Promise<Counts> {
  if (!force && cache && Date.now() - cache.time < 30000) return cache.promise;
  const promise = fetch(endpoint, { cache: 'no-store', credentials: 'omit', mode: 'cors', signal: AbortSignal.timeout(10000) })
    .then((response) => { if (!response.ok) throw new Error('count request failed'); return response.json(); })
    .then((raw: { counts?: Record<string, unknown> }) => Object.fromEntries(slugs.map((slug) => {
      const value = raw?.counts?.[slug];
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('invalid count');
      return [slug, value];
    })));
  cache = { time: Date.now(), promise };
  promise.catch(() => { if (cache?.promise === promise) cache = null; });
  return promise;
}
export function useVoteCounts() {
  const [state, setState] = useState<State>({ status: 'loading', counts: null, at: null });
  const reload = useCallback((force = false) => {
    let alive = true;
    setState((previous) => ({ ...previous, status: previous.counts ? previous.status : 'loading' }));
    load(force).then((counts) => alive && setState({ status: 'ready', counts, at: new Date() })).catch(() => alive && setState((previous) => ({ ...previous, status: 'error' })));
    return () => { alive = false; };
  }, []);
  useEffect(() => reload(), [reload]);
  return { ...state, reload };
}
const format = (n: number) => new Intl.NumberFormat('ko-KR').format(n);
const time = (date: Date) => new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);

/** 브랜드 하나의 추천 수. 불러오는 중·실패에도 자리를 유지한다. */
export function VoteBadge({ slug, counts, status }: { slug: string; counts: Counts | null; status: State['status'] }) {
  const value = counts?.[slug];
  return <span className="vc-badge"><ThumbsUp size={14} aria-hidden="true" /><span>추천 {value !== undefined ? format(value) : status === 'error' ? '확인 불가' : '…'}</span></span>;
}

/** 네 브랜드의 추천 수 요약. 의견 수집 자료이며 브랜드 결정을 대신하지 않는다. */
export function VoteSummary({ tone = 'light' }: { tone?: 'light' | 'plain' }) {
  const { status, counts, at, reload } = useVoteCounts();
  const max = counts ? Math.max(1, ...Object.values(counts)) : 1;
  const total = counts ? Object.values(counts).reduce((sum, value) => sum + value, 0) : 0;
  return <section className={`vc-summary vc-${tone}`} aria-labelledby="vc-title">
    <div className="vc-head"><h3 id="vc-title">포트폴리오 추천 수</h3><p role="status" aria-live="polite">{status === 'ready' && at ? `전체 ${format(total)} · ${time(at)} 기준` : status === 'error' ? '집계를 불러오지 못했습니다' : '불러오는 중'}</p>
      <button type="button" onClick={() => reload(true)} aria-label="추천 수 새로 고침"><RefreshCw size={15} aria-hidden="true" />새로 고침</button></div>
    <ul>{portfolio.brands.map((brand) => { const value = counts?.[brand.slug]; return <li key={brand.slug}><span className="vc-name">{brand.name}</span><span className="vc-track" aria-hidden="true"><i style={{ width: value !== undefined ? `${(value / max) * 100}%` : 0, background: brand.color }} /></span><strong>{value !== undefined ? format(value) : status === 'error' ? '–' : '…'}</strong></li>; })}</ul>
    <p className="vc-note">공개 포트폴리오에서 로그인 없이 받은 추천입니다. 브라우저당 프로젝트별 1회이며, 한 사람이 여러 브라우저로 누를 수 있습니다. 의견 참고 자료이고 운영 브랜드 결정을 대신하지 않습니다. <a href={`${portfolio.showcaseUrl}/`} target="_blank" rel="noreferrer">추천하러 가기</a></p>
  </section>;
}
