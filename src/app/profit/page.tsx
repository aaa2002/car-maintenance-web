'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { AppShell } from '@/components/app-shell';
import { useAuth, useSettings } from '@/components/providers';
import { Empty, ErrorAlert, ListSkeleton, PageHeader, SectionHeader, StatusPill } from '@/components/ui';
import { getCars, getFleetProfit, getFleetTurnover, type Car, type CarProfit, type MonthTurnover } from '@/lib/database';
import { mondayOf, money, monthRange, number } from '@/lib/format';

type Month = { offset: number; label: string; from: string; to: string; rows: CarProfit[]; income: number; repairs: number; fines: number; costs: number; profit: number; hasData: boolean };
const RANGES = [6, 12] as const;
const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

/** Month by month: what the fleet took in (rent + commission), what it spent (repairs, fines it paid) and what was left. */
export default function ProfitPage() {
  const { t, language, currency } = useSettings();
  const { user } = useAuth();
  const [range, setRange] = useState<(typeof RANGES)[number]>(6);
  const [rows, setRows] = useState<CarProfit[][]>([]);
  const [cars, setCars] = useState<Car[]>([]);
  const [turnover, setTurnover] = useState<MonthTurnover[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>();

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true); setError(undefined);
    try {
      const offsets = Array.from({ length: range }, (_, index) => index - (range - 1));
      const [loaded, loadedCars, loadedTurnover] = await Promise.all([
        Promise.all(offsets.map((offset) => { const month = monthRange(offset, 'en'); return getFleetProfit(month.from, month.to, currency); })),
        getCars(),
        getFleetTurnover(monthRange(offsets[0], 'en').from, monthRange(0, 'en').to, currency),
      ]);
      setRows(loaded); setCars(loadedCars); setTurnover(loadedTurnover);
    } catch (caught) { setError(caught); }
    finally { setLoading(false); }
  }, [user, range, currency]);
  useEffect(() => { void load(); }, [load]);

  const months = useMemo<Month[]>(() => rows.map((monthRows, index) => {
    const offset = index - (rows.length - 1);
    const range = monthRange(offset, language);
    const sum = (pick: (row: CarProfit) => number) => monthRows.reduce((total, row) => total + pick(row), 0);
    const income = sum((row) => row.income); const repairs = sum((row) => row.repairCost); const fines = sum((row) => row.fineCost);
    return { offset, label: capitalize(range.label), from: range.from, to: range.to, rows: monthRows, income, repairs, fines, costs: repairs + fines, profit: income - repairs - fines, hasData: monthRows.length > 0 };
  }), [rows, language]);
  // Open on the latest month with numbers (early in a month that is the one just ended).
  const latestWithData = months.map((month) => month.hasData).lastIndexOf(true);
  const active = selected !== null && selected < months.length ? selected : latestWithData >= 0 ? latestWithData : months.length - 1;
  const month = months[active];
  const withData = months.filter((value) => value.hasData);
  const total = withData.reduce((sum, value) => ({ income: sum.income + value.income, costs: sum.costs + value.costs, profit: sum.profit + value.profit }), { income: 0, costs: 0, profit: 0 });
  const best = withData.length > 1 ? withData.reduce((top, value) => (value.profit > top.profit ? value : top)) : null;
  const fmt = (value: number) => money(value, currency, language);
  const signed = (value: number) => `${value < 0 ? '−' : ''}${fmt(Math.abs(value))}`;
  const change = (index: number) => {
    const previous = months[index - 1];
    if (!previous?.hasData || !months[index].hasData || previous.profit <= 0) return null;
    return (months[index].profit - previous.profit) / previous.profit;
  };

  return <AppShell>
    <PageHeader back={<Link href="/" className="back-link"><i className="bi bi-arrow-left" />{t('garage')}</Link>} title={t('profitPageTitle')} subtitle={t('profitPageSubtitle')} />
    <div className="toolbar"><div className="segmented">{RANGES.map((value) => <button key={value} className={range === value ? 'active' : ''} onClick={() => { setRange(value); setSelected(null); }}>{t('lastNMonths').replace('{n}', String(value))}</button>)}</div></div>
    {Boolean(error) && <ErrorAlert error={error} onRetry={() => void load()} />}
    {loading ? <ListSkeleton rows={4} /> : !withData.length ? <div className="app-panel"><Empty icon="bi-graph-up" title={t('pulseEmptyTitle')} text={t('pulseEmptyText')} action={<Link href="/drivers/import" className="btn btn-primary">{t('importFromPlatforms')}</Link>} /></div> : <>
      <div className="app-panel stat-strip profit-stats">
        <div className="stat-item"><span className="metric-label">{t('netProfit')} · {t('lastNMonths').replace('{n}', String(range)).toLowerCase()}</span><strong className={`metric-value ${total.profit < 0 ? 'text-danger' : ''}`}>{signed(total.profit)}</strong></div>
        <div className="stat-item"><span className="metric-label">{t('profitIncome')}</span><strong className="metric-value">{fmt(total.income)}</strong></div>
        <div className="stat-item"><span className="metric-label">{t('profitCosts')}</span><strong className="metric-value">{fmt(total.costs)}</strong></div>
        <div className="stat-item"><span className="metric-label">{t('monthlyAverage')}</span><strong className="metric-value">{signed(total.profit / withData.length)}</strong>{best && <span className="small text-success"><i className="bi bi-trophy me-1" aria-hidden="true" />{t('bestMonthWas').replace('{month}', best.label).replace('{amount}', fmt(best.profit))}</span>}</div>
      </div>

      <section className="app-panel app-panel-body section-gap">
        <div className="profit-chart-head">
          <h2 className="h6 mb-0">{t('profitChartTitle')}</h2>
          <div className="chart-legend" aria-hidden="true">
            <span><span className="legend-swatch is-income" />{t('profitIncome')}</span>
            <span><span className="legend-swatch is-costs" />{t('profitCosts')}</span>
            <span><span className="legend-line" />{t('netProfit')}</span>
          </div>
        </div>
        <ProfitChart months={months} active={active} onSelect={setSelected} format={fmt} signed={signed} />
        <p className="small text-body-secondary mb-0 mt-2">{t('profitChartHint')}</p>
      </section>

      {month && <MonthDetail month={month} change={change(active)} cars={cars} format={fmt} signed={signed} />}

      <TurnoverSection months={months} turnover={turnover} active={active} onSelect={setSelected} />

      <section className="section-gap">
        <SectionHeader title={t('monthByMonth')} />
        <div className="app-panel import-table-wrap"><table className="import-table profit-table">
          <thead><tr><th scope="col">{t('month')}</th><th scope="col" className="num">{t('profitIncome')}</th><th scope="col" className="num">{t('repairs')}</th><th scope="col" className="num">{t('fines')}</th><th scope="col" className="num">{t('netProfit')}</th><th scope="col" className="num">{t('vsPreviousMonth')}</th></tr></thead>
          <tbody>{[...months].map((value, index) => ({ value, index })).reverse().map(({ value, index }) => {
            const delta = change(index);
            return <tr key={value.from} className={`is-clickable ${index === active ? 'is-selected' : ''}`} onClick={() => setSelected(index)}>
              <th scope="row">{value.label}</th>
              {value.hasData ? <>
                <td className="num">{fmt(value.income)}</td><td className="num">{fmt(value.repairs)}</td><td className="num">{fmt(value.fines)}</td>
                <td className={`num fw-semibold ${value.profit < 0 ? 'text-danger' : ''}`}>{signed(value.profit)}</td>
                <td className="num">{delta === null ? '-' : <span className={delta >= 0 ? 'text-success' : 'text-danger'}><i className={`bi ${delta >= 0 ? 'bi-arrow-up-right' : 'bi-arrow-down-right'} me-1`} aria-hidden="true" />{delta >= 0 ? '+' : '−'}{number(Math.abs(delta) * 100, language, 0)}%</span>}</td>
              </> : <td colSpan={5} className="text-body-secondary">{t('noData')}</td>}
            </tr>;
          })}</tbody>
        </table></div>
      </section>
    </>}
  </AppShell>;
}

/**
 * Income and costs as paired bars, net profit as a line with dots, all on one money axis. Hovering or focusing a
 * month shows its numbers; clicking (or Enter) opens it below. Arrow keys move between months.
 */
function ProfitChart({ months, active, onSelect, format, signed }: { months: Month[]; active: number; onSelect: (index: number) => void; format: (value: number) => string; signed: (value: number) => string }) {
  const { t } = useSettings();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const node = box.current; if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
    observer.observe(node); return () => observer.disconnect();
  }, []);

  const height = 280; const top = 16; const bottom = 30; const left = 64; const right = 8;
  const values = months.flatMap((month) => (month.hasData ? [month.income, month.costs, month.profit] : []));
  const max = niceCeil(Math.max(...values, 1)); const min = Math.min(0, ...values) < 0 ? -niceCeil(-Math.min(...values)) : 0;
  const plotHeight = height - top - bottom;
  const y = (value: number) => top + ((max - value) / (max - min)) * plotHeight;
  const column = (width - left - right) / months.length;
  const barWidth = Math.min(22, Math.max(6, column * 0.26));
  const center = (index: number) => left + column * index + column / 2;
  const ticks = [max, max / 2, 0, ...(min < 0 ? [min] : [])];
  const points = months.map((month, index) => (month.hasData ? { x: center(index), y: y(month.profit), index } : null)).filter((point): point is { x: number; y: number; index: number } => point !== null);
  const shown = hover ?? active;
  // The tooltip follows the pointer or the keyboard; at rest the chart stays uncovered.
  const tip = hover !== null || focused ? months[shown] : null;
  const bar = (value: number, x: number, kind: string, key: string) => {
    const from = y(Math.max(value, 0)); const to = y(Math.min(value, 0));
    const h = Math.max(to - from, value ? 1.5 : 0);
    // Data end rounded, the end on the baseline square.
    const r = Math.min(4, h, barWidth / 2);
    const path = value >= 0
      ? `M${x},${to} V${from + r} Q${x},${from} ${x + r},${from} H${x + barWidth - r} Q${x + barWidth},${from} ${x + barWidth},${from + r} V${to} Z`
      : `M${x},${from} V${to - r} Q${x},${to} ${x + r},${to} H${x + barWidth - r} Q${x + barWidth},${to} ${x + barWidth},${to - r} V${from} Z`;
    return <path key={key} d={path} className={`profit-bar ${kind}`} />;
  };
  function onKey(event: KeyboardEvent) {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const next = Math.min(months.length - 1, Math.max(0, shown + (event.key === 'ArrowRight' ? 1 : -1)));
      setHover(null); onSelect(next);
    }
  }

  return <div className="profit-chart" ref={box} onMouseLeave={() => setHover(null)}>
    <svg width={width} height={height} role="img" aria-label={t('profitChartTitle')}>
      {ticks.map((tick) => <g key={tick} className="profit-grid"><line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} className={tick === 0 ? 'is-zero' : ''} /><text x={left - 8} y={y(tick)} dy="0.32em" textAnchor="end">{compact(tick)}</text></g>)}
      <rect x={center(shown) - column / 2} y={top} width={column} height={plotHeight} className="profit-focus" rx={6} />
      {months.map((month, index) => month.hasData && <g key={month.from} className={index === active ? 'is-active' : ''}>
        {bar(month.income, center(index) - barWidth - 1, 'is-income', 'i')}
        {bar(month.costs, center(index) + 1, 'is-costs', 'c')}
      </g>)}
      {points.length > 1 && <polyline points={points.map((point) => `${point.x},${point.y}`).join(' ')} className="profit-line" />}
      {points.map((point) => <circle key={point.index} cx={point.x} cy={point.y} r={point.index === shown ? 6 : 4.5} className={`profit-dot ${months[point.index].profit < 0 ? 'is-negative' : ''}`} />)}
      {months.map((month, index) => <text key={month.from} x={center(index)} y={height - 10} textAnchor="middle" className={`profit-axis-label ${index === active ? 'is-active' : ''}`}>{shortMonth(month.label, column)}</text>)}
    </svg>
    {/* One hit target per month, larger than its marks; also how keyboards reach the chart. */}
    <div className="profit-hits" style={{ left, right }} role="listbox" aria-label={t('month')} tabIndex={0} aria-activedescendant={`profit-month-${shown}`} onKeyDown={onKey} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
      {months.map((month, index) => <div key={month.from} id={`profit-month-${index}`} role="option" aria-selected={index === active} aria-label={`${month.label}: ${month.hasData ? `${t('netProfit')} ${signed(month.profit)}` : t('noData')}`} className="profit-hit" onMouseEnter={() => setHover(index)} onClick={() => onSelect(index)} />)}
    </div>
    {tip && <div className="profit-tooltip" style={{ left: Math.min(Math.max(center(shown), 90), width - 90) }} aria-hidden="true">
      <strong>{tip.label}</strong>
      {tip.hasData ? <>
        <span><span className="legend-swatch is-income" />{t('profitIncome')}<b>{format(tip.income)}</b></span>
        <span><span className="legend-swatch is-costs" />{t('profitCosts')}<b>{format(tip.costs)}</b></span>
        <span className="is-total"><span className="legend-line" />{t('netProfit')}<b>{signed(tip.profit)}</b></span>
      </> : <span>{t('noData')}</span>}
    </div>}
  </div>;
}

/** Axis maximum rounded up to 1, 2 or 5 × 10ⁿ so gridlines land on readable amounts. */
function niceCeil(value: number) {
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((factor) => factor * power >= value)!;
  return step * power;
}
const compact = (value: number) => (Math.abs(value) >= 1000 ? `${Number((value / 1000).toFixed(1))}k` : String(Math.round(value)));
const shortMonth = (label: string, space: number) => (space < 56 ? label.slice(0, 3) : label.split(' ')[0]);

function MonthDetail({ month, change, cars, format, signed }: { month: Month; change: number | null; cars: Car[]; format: (value: number) => string; signed: (value: number) => string }) {
  const { t, language } = useSettings();
  const carName = (id: number | null) => { const car = cars.find((value) => value.id === id); return car ? `${car.brand} ${car.model}${car.plateNumber ? ` · ${car.plateNumber}` : ''}` : t('unassignedCosts'); };
  const ranked = [...month.rows].sort((a, b) => b.profit - a.profit);
  const vehicles = ranked.filter((row) => row.carId !== null);
  const bestCar = vehicles.length > 1 ? vehicles[0] : null;
  return <section className="section-gap">
    <SectionHeader title={month.label} action={<Link href={`/drivers/payments?week=${mondayOf(month.from)}`} className="btn btn-sm btn-outline-secondary"><i className="bi bi-calendar-week me-2" />{t('seeWeeks')}</Link>} />
    {!month.hasData ? <div className="app-panel"><Empty icon="bi-calendar-x" title={t('noData')} text={t('monthNoDataHint')} /></div> : <>
      <div className="app-panel stat-strip profit-stats">
        <div className="stat-item"><span className="metric-label">{t('netProfit')}</span><strong className={`metric-value ${month.profit < 0 ? 'text-danger' : ''}`}>{signed(month.profit)}</strong>{change !== null && <span className={`small ${change >= 0 ? 'text-success' : 'text-danger'}`}><i className={`bi ${change >= 0 ? 'bi-arrow-up-right' : 'bi-arrow-down-right'} me-1`} aria-hidden="true" />{change >= 0 ? '+' : '−'}{number(Math.abs(change) * 100, language, 0)}% {t('vsPreviousMonth').toLowerCase()}</span>}</div>
        <div className="stat-item"><span className="metric-label">{t('profitIncome')}</span><strong className="metric-value">{format(month.income)}</strong></div>
        <div className="stat-item"><span className="metric-label">{t('repairs')}</span><strong className="metric-value">{format(month.repairs)}</strong></div>
        <div className="stat-item"><span className="metric-label">{t('finesFleetPaid')}</span><strong className="metric-value">{format(month.fines)}</strong></div>
      </div>
      <div className="app-panel import-table-wrap"><table className="import-table profit-table">
        <thead><tr><th scope="col">{t('vehicle')}</th><th scope="col" className="num">{t('profitIncome')}</th><th scope="col" className="num">{t('profitCosts')}</th><th scope="col" className="num">{t('netProfit')}</th><th scope="col" /></tr></thead>
        <tbody>{ranked.map((row) => <tr key={row.carId ?? 'none'}>
          <th scope="row">{row.carId ? <Link href={`/vehicles/${row.carId}`}>{carName(row.carId)}</Link> : carName(null)}</th>
          <td className="num">{format(row.income)}</td><td className="num">{format(row.repairCost + row.fineCost)}</td>
          <td className={`num fw-semibold ${row.profit < 0 ? 'text-danger' : ''}`}>{signed(row.profit)}</td>
          <td>{row.carId !== null && row === bestCar && row.profit > 0 ? <StatusPill tone="success"><i className="bi bi-trophy me-1" aria-hidden="true" />{t('profitBest')}</StatusPill> : row.profit < 0 ? <StatusPill tone="danger"><i className="bi bi-graph-down-arrow me-1" aria-hidden="true" />{t('profitLosing')}</StatusPill> : null}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </section>;
}

/**
 * Turnover is kept apart from profit on purpose: it is the drivers' money (Bolt + Uber, after the platforms' fees),
 * which the fleet passes on. It shows how busy the fleet was and what share of it the fleet kept as rent and commission.
 */
function TurnoverSection({ months, turnover, active, onSelect }: { months: Month[]; turnover: MonthTurnover[]; active: number; onSelect: (index: number) => void }) {
  const { t, language, currency } = useSettings();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const node = box.current; if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
    observer.observe(node); return () => observer.disconnect();
  }, []);
  const rows = months.map((month) => {
    const row = turnover.find((value) => value.month === month.from);
    const bolt = Math.max(row?.bolt ?? 0, 0); const uber = Math.max(row?.uber ?? 0, 0);
    return { month, bolt, uber, total: bolt + uber, kept: row?.fleetIncome ?? 0, drivers: row?.drivers ?? 0, hasData: Boolean(row) };
  });
  const withData = rows.filter((row) => row.hasData);
  if (!withData.length) return null;
  const sum = withData.reduce((total, row) => ({ bolt: total.bolt + row.bolt, uber: total.uber + row.uber, kept: total.kept + row.kept }), { bolt: 0, uber: 0, kept: 0 });
  const all = sum.bolt + sum.uber;
  const fmt = (value: number) => money(value, currency, language);
  const share = (part: number, whole: number) => (whole > 0 ? `${number((part / whole) * 100, language, 0)}%` : '-');

  const height = 220; const top = 12; const bottom = 30; const left = 64; const right = 8;
  const max = niceCeil(Math.max(...rows.map((row) => row.total), 1));
  const plot = height - top - bottom;
  const y = (value: number) => top + ((max - value) / max) * plot;
  const column = (width - left - right) / rows.length;
  const barWidth = Math.min(34, Math.max(10, column * 0.42));
  const center = (index: number) => left + column * index + column / 2;
  const shown = hover;
  const tip = shown !== null ? rows[shown] : null;
  const segment = (from: number, to: number, x: number, rounded: boolean, kind: string) => {
    if (to - from <= 0) return null;
    const yTop = y(to); const yBottom = y(from) - (from > 0 ? 2 : 0); // 2px surface gap between stacked fills
    const h = Math.max(yBottom - yTop, 1); const r = rounded ? Math.min(4, h, barWidth / 2) : 0;
    const d = `M${x},${yBottom} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + barWidth - r} Q${x + barWidth},${yTop} ${x + barWidth},${yTop + r} V${yBottom} Z`;
    return <path d={d} className={`turnover-bar ${kind}`} />;
  };

  return <section className="section-gap">
    <SectionHeader title={t('turnoverTitle')} />
    <p className="small text-body-secondary turnover-intro">{t('turnoverIntro')}</p>
    <div className="app-panel stat-strip profit-stats">
      <div className="stat-item"><span className="metric-label">{t('turnoverTotal')}</span><strong className="metric-value">{fmt(all)}</strong></div>
      <div className="stat-item"><span className="metric-label"><span className="legend-swatch is-bolt" />Bolt</span><strong className="metric-value">{fmt(sum.bolt)}</strong><span className="small text-body-secondary">{share(sum.bolt, all)}</span></div>
      <div className="stat-item"><span className="metric-label"><span className="legend-swatch is-uber" />Uber</span><strong className="metric-value">{fmt(sum.uber)}</strong><span className="small text-body-secondary">{share(sum.uber, all)}</span></div>
      <div className="stat-item"><span className="metric-label">{t('fleetKept')}</span><strong className="metric-value">{share(sum.kept, all)}</strong><span className="small text-body-secondary">{t('fleetKeptDetail').replace('{amount}', fmt(sum.kept))}</span></div>
    </div>
    <div className="app-panel app-panel-body">
      <div className="profit-chart-head">
        <h3 className="h6 mb-0">{t('turnoverChartTitle')}</h3>
        <div className="chart-legend" aria-hidden="true"><span><span className="legend-swatch is-bolt" />Bolt</span><span><span className="legend-swatch is-uber" />Uber</span></div>
      </div>
      <div className="profit-chart" ref={box} onMouseLeave={() => setHover(null)}>
        <svg width={width} height={height} role="img" aria-label={t('turnoverChartTitle')}>
          {[max, max / 2, 0].map((tick) => <g key={tick} className="profit-grid"><line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} className={tick === 0 ? 'is-zero' : ''} /><text x={left - 8} y={y(tick)} dy="0.32em" textAnchor="end">{compact(tick)}</text></g>)}
          {shown !== null && <rect x={center(shown) - column / 2} y={top} width={column} height={plot} className="profit-focus" rx={6} />}
          {rows.map((row, index) => row.hasData && <g key={row.month.from} className={index === active ? 'is-active' : ''}>
            {segment(0, row.bolt, center(index) - barWidth / 2, row.uber <= 0, 'is-bolt')}
            {segment(row.bolt, row.total, center(index) - barWidth / 2, true, 'is-uber')}
          </g>)}
          {rows.map((row, index) => <text key={row.month.from} x={center(index)} y={height - 10} textAnchor="middle" className={`profit-axis-label ${index === active ? 'is-active' : ''}`}>{shortMonth(row.month.label, column)}</text>)}
        </svg>
        <div className="profit-hits" style={{ left, right, top, bottom }}>
          {rows.map((row, index) => <div key={row.month.from} className="profit-hit" onMouseEnter={() => setHover(index)} onClick={() => onSelect(index)} />)}
        </div>
        {tip && <div className="profit-tooltip" style={{ left: Math.min(Math.max(center(shown!), 100), width - 100) }} aria-hidden="true">
          <strong>{tip.month.label}</strong>
          {tip.hasData ? <>
            <span><span className="legend-swatch is-bolt" />Bolt<b>{fmt(tip.bolt)}</b></span>
            <span><span className="legend-swatch is-uber" />Uber<b>{fmt(tip.uber)}</b></span>
            <span className="is-total">{t('turnoverTotal')}<b>{fmt(tip.total)}</b></span>
            <span>{t('fleetKept')}<b>{share(tip.kept, tip.total)}</b></span>
            <span>{t('activeDrivers')}<b>{tip.drivers}</b></span>
          </> : <span>{t('noData')}</span>}
        </div>}
      </div>
      <details className="mt-3"><summary className="small text-body-secondary">{t('turnoverTable')}</summary>
        <div className="import-table-wrap mt-2"><table className="import-table profit-table">
          <thead><tr><th scope="col">{t('month')}</th><th scope="col" className="num">Bolt</th><th scope="col" className="num">Uber</th><th scope="col" className="num">{t('turnoverTotal')}</th><th scope="col" className="num">{t('fleetKept')}</th><th scope="col" className="num">{t('activeDrivers')}</th></tr></thead>
          <tbody>{[...rows].reverse().map((row) => <tr key={row.month.from}><th scope="row">{row.month.label}</th>{row.hasData ? <><td className="num">{fmt(row.bolt)}</td><td className="num">{fmt(row.uber)}</td><td className="num fw-semibold">{fmt(row.total)}</td><td className="num">{share(row.kept, row.total)}</td><td className="num">{row.drivers}</td></> : <td colSpan={5} className="text-body-secondary">{t('noData')}</td>}</tr>)}</tbody>
        </table></div>
      </details>
    </div>
  </section>;
}
