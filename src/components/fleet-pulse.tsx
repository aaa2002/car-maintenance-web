'use client';

import Link from 'next/link';
import { summarizeFleet, type FleetInput, type FleetSummary } from '@/lib/fleet-summary';
import { money, number, today } from '@/lib/format';
import { useSettings } from './providers';
import { stagger } from './ui';

/** The verdict, in the user's language and currency. */
export function useFleetSummary(input: FleetInput) {
  const { t, language, currency } = useSettings();
  return summarizeFleet(input, { t, language, currency, today: today() });
}

/** The greeting at the top of the dashboard: a verdict on the month, what went well and what needs a look. */
export function FleetPulse({ summary, name }: { summary: FleetSummary; name: string | null }) {
  const { t } = useSettings();
  const who = name ? name.split(/\s+/)[0] : '';
  const NAMELESS = { pulseGreat: 'pulseGreatNoName', pulseGood: 'pulseGoodNoName', pulseCheck: 'pulseCheckNoName', pulseTrouble: 'pulseTroubleNoName' } as const;
  const withName = (key: keyof typeof NAMELESS) => (who ? t(key).replace('{name}', who) : t(NAMELESS[key]));
  if (summary.mood === 'empty') return (
    <section className="fleet-pulse tone-neutral reveal">
      <span className="fleet-pulse-icon"><i className="bi bi-bar-chart-line" aria-hidden="true" /></span>
      <div className="fleet-pulse-copy"><h2>{t('pulseEmptyTitle')}</h2><p>{t('pulseEmptyText')}</p></div>
      <Link href="/drivers/import" className="btn btn-primary btn-sm">{t('importFromPlatforms')}</Link>
    </section>
  );
  const { mood, record, delta, comparison, heroLabel } = summary;
  const headline = mood === 'great' ? withName('pulseGreat') : mood === 'good' ? withName('pulseGood') : mood === 'check' ? withName('pulseCheck') : withName('pulseTrouble');
  const lead = mood === 'great'
    ? (record ? t('pulseLeadRecord').replace('{month}', heroLabel) : delta !== null && delta >= 0.05 ? t('pulseLeadAhead').replace('{month}', heroLabel).replace('{n}', String(Math.round(delta * 100))).replace('{other}', comparison!.label) : t('pulseLeadSmooth').replace('{month}', heroLabel))
    : mood === 'good' ? t('pulseLeadGood').replace('{month}', heroLabel)
    : mood === 'check' ? t('pulseLeadCheck')
    : t('pulseLeadTrouble');
  // Problems first: they are what to act on; wins keep the picture honest.
  const ordered = [...[...summary.problems].sort((a, b) => (a.tone === 'danger' ? -1 : 0) - (b.tone === 'danger' ? -1 : 0)), ...summary.wins].slice(0, 5);
  return (
    <section className={`fleet-pulse mood-${mood} reveal`} aria-label={headline}>
      <span className="fleet-pulse-icon"><i className={`bi ${mood === 'great' ? 'bi-stars' : mood === 'good' ? 'bi-emoji-smile' : mood === 'check' ? 'bi-binoculars' : 'bi-exclamation-triangle'}`} aria-hidden="true" /></span>
      <div className="fleet-pulse-copy">
        <h2>{headline}</h2>
        <p>{lead}</p>
        {ordered.length > 0 && <ul className="fleet-pulse-signals">{ordered.map((signal) => {
          const content = <><i className={`bi ${signal.icon}`} aria-hidden="true" /><span>{signal.text}</span>{signal.href && <i className="bi bi-arrow-right-short" aria-hidden="true" />}</>;
          return <li key={signal.key} className={`tone-${signal.tone}`}>{signal.href ? <Link href={signal.href}>{content}</Link> : <span className="fleet-pulse-signal">{content}</span>}</li>;
        })}</ul>}
      </div>
    </section>
  );
}

/** The big tile: net profit for the month, how it compares, and six months of profit as bars. */
export function EarningsHero({ summary }: { summary: FleetSummary }) {
  const { t, language, currency } = useSettings();
  const { hero, inProgress, delta, comparison, months, heroIndex, heroLabel } = summary;
  if (!hero) return null;
  const fmt = (value: number) => money(value, currency, language);
  return (
    <Link href="/profit" className="bento-tile bento-spend bento-earnings reveal" style={stagger(0)} aria-label={`${t('netProfit')} · ${heroLabel} · ${t('seeProfitDetails')}`}>
      <div className="earnings-head">
        <span className="metric-label">{t('netProfit')} · {heroLabel}{!inProgress && ` · ${t('monthClosed')}`}</span>
        <strong className="metric-value">{hero.profit < 0 ? '-' : ''}{fmt(Math.abs(hero.profit))}</strong>
        {delta !== null && <span className={`earnings-delta ${delta >= 0 ? 'is-up' : 'is-down'}`}><i className={`bi ${delta >= 0 ? 'bi-arrow-up-right' : 'bi-arrow-down-right'}`} aria-hidden="true" />{delta >= 0 ? '+' : '−'}{number(Math.abs(delta) * 100, language, 0)}% <span>{inProgress ? t('vsSameDay').replace('{month}', comparison!.label) : t('vsMonth').replace('{month}', comparison!.label)}</span></span>}
        <span className="earnings-split">{t('profitIncome')} {fmt(hero.income)} · {t('profitCosts')} {fmt(hero.costs)}</span>
      </div>
      <MonthBars months={months.map((month, index) => ({ label: month.range.label, value: month.profit, hasData: month.hasData, active: index === heroIndex }))} />
    </Link>
  );
}

/** Six months of net profit; the month being discussed is solid, the others translucent. Negative months hang below the baseline. */
function MonthBars({ months }: { months: { label: string; value: number; hasData: boolean; active: boolean }[] }) {
  const { t, language, currency } = useSettings();
  const max = Math.max(...months.map((month) => Math.abs(month.value)), 1);
  const hasNegative = months.some((month) => month.value < 0);
  const height = 64; const base = hasNegative ? height * 0.72 : height;
  const short = (label: string) => label.split(' ')[0].slice(0, 3);
  const describe = months.map((month) => `${month.label}: ${month.hasData ? money(month.value, currency, language) : t('noData')}`).join('; ');
  return (
    <figure className="month-bars" aria-label={`${t('lastSixMonths')}. ${describe}`}>
      <svg viewBox={`0 0 ${months.length * 20} ${height}`} preserveAspectRatio="none" role="img" aria-hidden="true">
        <line x1="0" x2={months.length * 20} y1={base} y2={base} className="month-bars-base" />
        {months.map((month, index) => {
          const size = month.hasData ? Math.max((Math.abs(month.value) / max) * (month.value < 0 ? height - base - 2 : base - 2), 2) : 0;
          const y = month.value < 0 ? base + 1 : base - size - 1;
          return <rect key={month.label} x={index * 20 + 4} y={y} width={12} height={size} rx={3} className={month.active ? 'is-active' : month.value < 0 ? 'is-negative' : ''}><title>{month.label}: {month.hasData ? money(month.value, currency, language) : t('noData')}</title></rect>;
        })}
      </svg>
      <figcaption>{months.map((month) => <span key={month.label} className={month.active ? 'is-active' : ''}>{short(month.label)}</span>)}</figcaption>
    </figure>
  );
}
