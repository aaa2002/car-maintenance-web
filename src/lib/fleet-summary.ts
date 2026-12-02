// The dashboard's verdict on the month: which month to talk about, how it compares and what went well or wrong.
import type { Language, StringKey } from '@/i18n/strings';
import type { Car, CarProfit, CarUtilization, Currency } from './database';
import type { Settlement } from './drivers';
import { fleetUtilization, missedRent } from './fleet';
import { money, monthRange, number } from './format';

type Totals = { income: number; costs: number; profit: number; hasData: boolean };
const totals = (rows: CarProfit[]): Totals => rows.reduce<Totals>((sum, row) => ({
  income: sum.income + row.income, costs: sum.costs + row.repairCost + row.fineCost, profit: sum.profit + row.profit, hasData: true,
}), { income: 0, costs: 0, profit: 0, hasData: false });
const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export type Signal = { key: string; kind: 'win' | 'problem'; tone: 'success' | 'warning' | 'danger'; icon: string; text: string; href?: string };

/**
 * The month the dashboard talks about, and an honest verdict on it. Praise only what is true (a record month,
 * ahead of last month, every car working, everyone paid on time); name problems plainly (losing money, behind,
 * overdue payouts, money owed, idle cars), each with a link to where it is handled.
 */
export type FleetInput = { history: CarProfit[][]; pace: CarProfit[]; utilization: CarUtilization[]; openWeeks: Settlement[]; carMap: Map<number, Car>; urgent: number };
/** Pure, so the verdict can be checked without rendering. */
export function summarizeFleet({ history, pace, utilization, openWeeks, carMap, urgent }: FleetInput, { t, language, currency, today: now }: { t: (key: StringKey) => string; language: Language; currency: Currency; today: string }) {
  const months = history.map((rows, index) => ({ rows, ...totals(rows), range: monthRange(index - (history.length - 1), language) }));
  const current = months.at(-1); const previous = months.at(-2);
  // Early in a month nothing has been imported yet: talk about the month that just ended instead of an empty one.
  const heroIndex = current?.hasData ? months.length - 1 : previous?.hasData ? months.length - 2 : -1;
  const hero = heroIndex >= 0 ? months[heroIndex] : null;
  const inProgress = heroIndex === months.length - 1;
  const comparison = !hero ? null : inProgress ? { ...totals(pace), label: months.at(-2)!.range.label } : heroIndex > 0 ? { ...months[heroIndex - 1], label: months[heroIndex - 1].range.label } : null;
  const delta = hero && comparison?.hasData && comparison.profit > 0 ? (hero.profit - comparison.profit) / comparison.profit : null;
  const others = months.filter((month, index) => index !== heroIndex && month.hasData);
  // A record has to be clear: at least 2% above the best of the other months.
  const record = Boolean(hero && hero.profit > 0 && others.length >= 2 && others.every((month) => hero.profit > month.profit * 1.02));
  const fmt = (value: number) => money(value, currency, language);
  const heroLabel = hero ? capitalize(hero.range.label) : '';

  const signals: Signal[] = [];
  if (hero) {
    if (hero.profit < 0) signals.push({ key: 'loss', kind: 'problem', tone: 'danger', icon: 'bi-graph-down-arrow', text: t('pulseLoss').replace('{month}', heroLabel).replace('{amount}', fmt(-hero.profit)), href: '/spend' });
    if (record) signals.push({ key: 'record', kind: 'win', tone: 'success', icon: 'bi-trophy', text: t('pulseRecord').replace('{month}', heroLabel) });
    if (delta !== null && delta >= 0.05) signals.push({ key: 'ahead', kind: 'win', tone: 'success', icon: 'bi-graph-up-arrow', text: t('pulseAhead').replace('{n}', number(delta * 100, language, 0)).replace('{month}', comparison!.label) });
    if (delta !== null && delta <= -0.1 && hero.profit >= 0) signals.push({ key: 'behind', kind: 'problem', tone: 'warning', icon: 'bi-arrow-down-right', text: t('pulseBehind').replace('{n}', number(-delta * 100, language, 0)).replace('{month}', comparison!.label) });
    const losing = hero.rows.filter((row) => row.carId !== null && carMap.has(row.carId) && row.profit < 0).sort((a, b) => a.profit - b.profit)[0];
    if (losing) { const car = carMap.get(losing.carId!)!; signals.push({ key: 'car', kind: 'problem', tone: 'warning', icon: 'bi-car-front', text: t('pulseCarLosing').replace('{car}', `${car.brand} ${car.model}`).replace('{amount}', fmt(-losing.profit)), href: `/vehicles/${car.id}` }); }
  }
  const late = openWeeks.filter((week) => week.dueDate < now);
  const latePayouts = late.filter((week) => week.outstandingAmount > 0.005);
  const owed = late.filter((week) => week.outstandingAmount < -0.005).reduce((sum, week) => sum - week.outstandingAmount, 0);
  if (latePayouts.length) signals.push({ key: 'late', kind: 'problem', tone: 'danger', icon: 'bi-cash-stack', text: t('pulseLatePayouts').replace('{n}', String(latePayouts.length)).replace('{amount}', fmt(latePayouts.reduce((sum, week) => sum + week.outstandingAmount, 0))), href: `/drivers/payments?week=${latePayouts[0].weekStart}` });
  if (owed > 0.005) signals.push({ key: 'owed', kind: 'problem', tone: 'warning', icon: 'bi-wallet2', text: t('pulseOwed').replace('{amount}', fmt(owed)), href: `/drivers/payments?week=${late.find((week) => week.outstandingAmount < 0)!.weekStart}` });
  if (hero && !late.length) signals.push({ key: 'paid', kind: 'win', tone: 'success', icon: 'bi-check2-circle', text: t('pulseAllPaid') });
  const used = fleetUtilization(utilization);
  const missed = utilization.reduce((sum, row) => sum + missedRent(row.idleDays + row.downtimeDays, row.weeklyRent), 0);
  if (used !== null && used >= 0.95) signals.push({ key: 'busy', kind: 'win', tone: 'success', icon: 'bi-speedometer2', text: t('pulseAllDriving').replace('{n}', number(used * 100, language, 0)) });
  else if (missed > 0) signals.push({ key: 'idle', kind: 'problem', tone: 'warning', icon: 'bi-hourglass-split', text: t('pulseMissedRent').replace('{amount}', fmt(missed)), href: '#attention' });
  if (urgent > 0) signals.push({ key: 'urgent', kind: 'problem', tone: 'danger', icon: 'bi-exclamation-octagon', text: t('pulseUrgent').replace('{n}', String(urgent)), href: '#attention' });

  const problems = signals.filter((signal) => signal.kind === 'problem');
  const wins = signals.filter((signal) => signal.kind === 'win');
  const mood: 'great' | 'good' | 'check' | 'trouble' | 'empty' = !hero ? 'empty'
    : problems.some((signal) => signal.tone === 'danger') ? 'trouble'
    : problems.length ? 'check'
    : hero.profit > 0 && (record || (delta !== null && delta >= 0.05) || wins.length >= 2) ? 'great' : 'good';
  return { months, heroIndex, hero, inProgress, comparison, delta, record, signals, wins, problems, mood, heroLabel };
}
export type FleetSummary = ReturnType<typeof summarizeFleet>;
