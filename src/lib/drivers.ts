import type { Currency } from './database';
import type { DriverDocumentKind } from './fleet';
import { today } from './format';
import { CAR_DOCUMENT_BUCKET, removeObject, signedUrlMap } from './storage';
import { expectOk, supabase, unwrap, unwrapList } from './supabase';

export type Driver = {
  id: number; fullName: string; phone: string | null; email: string | null; licenseNumber: string | null; notes: string | null; active: boolean;
  /** Default weekly terms, used when a week is created from a platform export. */
  weeklyRent: number | null; commissionRate: number | null;
  /** Names Bolt/Uber exports used for this driver, learned while importing. */
  platformNames: string[];
  /** The driver's id in the Bolt and Uber fleet portals: the most reliable way to recognise them in exports. */
  boltDriverId: string | null; uberDriverId: string | null;
  /** Payout account, used for bank transfer exports. */
  iban: string | null;
  /** Who invoices are issued to: the driver's PFA/SRL, or the driver as a person when empty. */
  billing: DriverBilling;
};
export type DriverBilling = { name: string | null; taxId: string | null; regNo: string | null; address: string | null; city: string | null; county: string | null };
export type Assignment = { id: number; driverId: number; carId: number | null; vehicleLabel: string; startsOn: string; endsOn: string | null; notes: string | null };
export type SettlementStatus = 'paid' | 'partial' | 'unpaid';
export type PaymentMethod = 'bank' | 'cash' | 'other';
export type Settlement = {
  id: number; driverId: number; carId: number | null; vehicleLabel: string | null; weekStart: string; dueDate: string; currency: Currency;
  boltEarnings: number; uberEarnings: number; fleetCommission: number; vehicleRent: number; expenses: number; fines: number; bonuses: number;
  manualAdjustment: number; amountSettled: number; notes: string | null;
  /** Cash from rides the driver already holds; it is deducted from what the fleet pays them. */
  cashCollected: number;
  paidOn: string | null; paymentMethod: PaymentMethod | null;
  /** Computed in the database: earnings + bonuses + adjustment - commission - rent - expenses - fines - cash. Positive = owed to the driver. */
  netAmount: number; outstandingAmount: number; status: SettlementStatus;
};
export type DriverReportRow = {
  driverId: number; fullName: string; active: boolean; vehicles: string | null;
  trips: number; distance: number; fuelUsed: number; fuelCost: number; repairs: number; repairCost: number;
  weeks: number; grossEarnings: number; vehicleRent: number; fleetCommission: number; fines: number;
  payout: number; settled: number; outstanding: number; outstandingAllTime: number;
};

type DriverRow = {
  id: number; full_name: string; phone: string | null; email: string | null; license_number: string | null; notes: string | null; active: boolean; weekly_rent: number | null; commission_rate: number | null; platform_names: string[] | null;
  bolt_driver_id: string | null; uber_driver_id: string | null; iban: string | null;
  billing_name: string | null; billing_tax_id: string | null; billing_reg_no: string | null; billing_address: string | null; billing_city: string | null; billing_county: string | null;
};
type AssignmentRow = { id: number; driver_id: number; car_id: number | null; vehicle_label: string; starts_on: string; ends_on: string | null; notes: string | null };
type SettlementRow = {
  id: number; driver_id: number; car_id: number | null; vehicle_label: string | null; week_start: string; due_date: string; currency: string;
  bolt_earnings: number; uber_earnings: number; fleet_commission: number; vehicle_rent: number; expenses: number; fines: number; bonuses: number;
  manual_adjustment: number; amount_settled: number; notes: string | null; net_amount: number; outstanding_amount: number; status: string;
  cash_collected: number; paid_on: string | null; payment_method: string | null;
};

const DRIVER_COLUMNS = 'id, full_name, phone, email, license_number, notes, active, weekly_rent, commission_rate, platform_names, bolt_driver_id, uber_driver_id, iban, billing_name, billing_tax_id, billing_reg_no, billing_address, billing_city, billing_county';
const ASSIGNMENT_COLUMNS = 'id, driver_id, car_id, vehicle_label, starts_on, ends_on, notes';
const SETTLEMENT_COLUMNS = 'id, driver_id, car_id, vehicle_label, week_start, due_date, currency, bolt_earnings, uber_earnings, fleet_commission, vehicle_rent, expenses, fines, bonuses, manual_adjustment, amount_settled, notes, net_amount, outstanding_amount, status, cash_collected, paid_on, payment_method';

const mapDriver = (row: DriverRow): Driver => ({
  id: row.id, fullName: row.full_name, phone: row.phone, email: row.email, licenseNumber: row.license_number, notes: row.notes, active: row.active,
  weeklyRent: row.weekly_rent, commissionRate: row.commission_rate, platformNames: row.platform_names ?? [],
  boltDriverId: row.bolt_driver_id, uberDriverId: row.uber_driver_id, iban: row.iban,
  billing: { name: row.billing_name, taxId: row.billing_tax_id, regNo: row.billing_reg_no, address: row.billing_address, city: row.billing_city, county: row.billing_county },
});
const mapAssignment = (row: AssignmentRow): Assignment => ({ id: row.id, driverId: row.driver_id, carId: row.car_id, vehicleLabel: row.vehicle_label, startsOn: row.starts_on, endsOn: row.ends_on, notes: row.notes });
const mapSettlement = (row: SettlementRow): Settlement => ({
  id: row.id, driverId: row.driver_id, carId: row.car_id, vehicleLabel: row.vehicle_label, weekStart: row.week_start, dueDate: row.due_date,
  currency: row.currency === 'EUR' ? 'EUR' : 'RON', boltEarnings: row.bolt_earnings, uberEarnings: row.uber_earnings, fleetCommission: row.fleet_commission,
  vehicleRent: row.vehicle_rent, expenses: row.expenses, fines: row.fines, bonuses: row.bonuses, manualAdjustment: row.manual_adjustment,
  amountSettled: row.amount_settled, notes: row.notes, netAmount: row.net_amount, outstandingAmount: row.outstanding_amount,
  cashCollected: row.cash_collected, paidOn: row.paid_on, paymentMethod: row.payment_method === 'bank' || row.payment_method === 'cash' || row.payment_method === 'other' ? row.payment_method : null,
  status: row.status === 'paid' ? 'paid' : row.status === 'partial' ? 'partial' : 'unpaid',
});

// Drivers
export async function getDrivers() {
  return unwrapList(await supabase.from('drivers').select(DRIVER_COLUMNS).order('active', { ascending: false }).order('full_name').returns<DriverRow[]>(), 'Loading drivers').map(mapDriver);
}
export async function getDriver(id: number) {
  const result = await supabase.from('drivers').select(DRIVER_COLUMNS).eq('id', id).maybeSingle<DriverRow>();
  if (result.error) throw new Error(`Loading driver failed: ${result.error.message}`);
  return result.data ? mapDriver(result.data) : null;
}
export type DriverInput = Omit<Driver, 'id' | 'platformNames'>;
const blank = (value: string | null | undefined) => value?.trim() || null;
const driverPayload = (input: DriverInput) => ({
  full_name: input.fullName.trim(), phone: blank(input.phone), email: blank(input.email), license_number: blank(input.licenseNumber),
  notes: blank(input.notes), active: input.active, weekly_rent: input.weeklyRent, commission_rate: input.commissionRate,
  bolt_driver_id: blank(input.boltDriverId), uber_driver_id: blank(input.uberDriverId), iban: blank(input.iban)?.replace(/\s+/g, '').toUpperCase() ?? null,
  billing_name: blank(input.billing.name), billing_tax_id: blank(input.billing.taxId), billing_reg_no: blank(input.billing.regNo),
  billing_address: blank(input.billing.address), billing_city: blank(input.billing.city), billing_county: blank(input.billing.county),
});
export const emptyBilling: DriverBilling = { name: null, taxId: null, regNo: null, address: null, city: null, county: null };
export async function createDriver(input: DriverInput) {
  return unwrap(await supabase.from('drivers').insert(driverPayload(input)).select('id').single<{ id: number }>(), 'Adding driver').id;
}
export async function updateDriver(id: number, input: DriverInput) { expectOk(await supabase.from('drivers').update(driverPayload(input)).eq('id', id), 'Saving driver'); }
export async function deleteDriver(id: number) {
  const documents = unwrapList(await supabase.from('driver_documents').select('attachment_path').eq('driver_id', id).returns<{ attachment_path: string | null }[]>(), 'Loading documents');
  expectOk(await supabase.from('drivers').delete().eq('id', id), 'Deleting driver');
  await Promise.allSettled(documents.map((document) => removeObject(CAR_DOCUMENT_BUCKET, document.attachment_path)));
}
/** Remembers how a platform export spells this driver's name, so the next import matches it automatically. */
export async function rememberPlatformNames(driver: Pick<Driver, 'id' | 'platformNames'>, names: string[]) {
  const next = [...new Set([...driver.platformNames, ...names.map((name) => name.trim()).filter(Boolean)])];
  if (next.length === driver.platformNames.length) return;
  expectOk(await supabase.from('drivers').update({ platform_names: next }).eq('id', driver.id), 'Saving driver');
}

// Assignments
export async function getAssignmentsForDriver(driverId: number) {
  return unwrapList(await supabase.from('driver_assignments').select(ASSIGNMENT_COLUMNS).eq('driver_id', driverId).order('starts_on', { ascending: false }).returns<AssignmentRow[]>(), 'Loading assignments').map(mapAssignment);
}
/** Open assignments (no end date), keyed by vehicle: who currently drives each car. */
export async function getCurrentAssignments() {
  return unwrapList(await supabase.from('driver_assignments').select(ASSIGNMENT_COLUMNS).is('ends_on', null).returns<AssignmentRow[]>(), 'Loading assignments').map(mapAssignment);
}
/** Assigns a vehicle from a date; the database closes the driver's and the vehicle's previous open assignments. */
export async function assignDriver(driverId: number, carId: number, startsOn: string, notes: string | null) {
  const { error } = await supabase.rpc('assign_driver', { p_driver_id: driverId, p_car_id: carId, p_starts_on: startsOn, p_notes: notes });
  if (error) throw new Error(`Assigning vehicle failed: ${error.message}`);
}
export async function endAssignment(id: number, endsOn: string) { expectOk(await supabase.from('driver_assignments').update({ ends_on: endsOn }).eq('id', id), 'Ending assignment'); }
export async function deleteAssignment(id: number) { expectOk(await supabase.from('driver_assignments').delete().eq('id', id), 'Deleting assignment'); }

// Weekly settlements
export async function getSettlementsForWeek(weekStart: string) {
  return unwrapList(await supabase.from('weekly_settlements').select(SETTLEMENT_COLUMNS).eq('week_start', weekStart).returns<SettlementRow[]>(), 'Loading settlements').map(mapSettlement);
}
export async function getSettlementsForDriver(driverId: number) {
  return unwrapList(await supabase.from('weekly_settlements').select(SETTLEMENT_COLUMNS).eq('driver_id', driverId).order('week_start', { ascending: false }).returns<SettlementRow[]>(), 'Loading settlements').map(mapSettlement);
}
/** Every week not fully settled yet, any date: payouts still owed to drivers and money drivers still owe. */
export async function getOpenSettlements() {
  return unwrapList(await supabase.from('weekly_settlements').select(SETTLEMENT_COLUMNS).neq('status', 'paid').order('due_date').returns<SettlementRow[]>(), 'Loading settlements').map(mapSettlement);
}
export type SettlementInput = Omit<Settlement, 'id' | 'netAmount' | 'outstandingAmount' | 'status'>;
const settlementPayload = (input: SettlementInput) => ({
  driver_id: input.driverId, car_id: input.carId, vehicle_label: input.vehicleLabel, week_start: input.weekStart, due_date: input.dueDate, currency: input.currency,
  bolt_earnings: input.boltEarnings, uber_earnings: input.uberEarnings, fleet_commission: input.fleetCommission, vehicle_rent: input.vehicleRent,
  expenses: input.expenses, fines: input.fines, bonuses: input.bonuses, manual_adjustment: input.manualAdjustment, amount_settled: input.amountSettled, notes: input.notes?.trim() || null,
  cash_collected: input.cashCollected, paid_on: input.paidOn, payment_method: input.paymentMethod,
});
export async function createSettlement(input: SettlementInput) {
  return unwrap(await supabase.from('weekly_settlements').insert(settlementPayload(input)).select('id').single<{ id: number }>(), 'Saving settlement').id;
}
export async function updateSettlement(id: number, input: SettlementInput) { expectOk(await supabase.from('weekly_settlements').update(settlementPayload(input)).eq('id', id), 'Saving settlement'); }
/** Settles the week (fully by default): payouts are paid to the driver, debts are paid back by them. */
export async function markSettlementPaid(settlement: Pick<Settlement, 'id' | 'netAmount'>, payment: { amount?: number; paidOn?: string; method?: PaymentMethod } = {}) {
  const amount = Math.round((payment.amount ?? Math.abs(settlement.netAmount)) * 100) / 100;
  expectOk(await supabase.from('weekly_settlements').update({ amount_settled: amount, paid_on: amount > 0 ? payment.paidOn ?? today() : null, payment_method: amount > 0 ? payment.method ?? 'bank' : null }).eq('id', settlement.id), 'Saving settlement');
}
export async function deleteSettlement(id: number) { expectOk(await supabase.from('weekly_settlements').delete().eq('id', id), 'Deleting settlement'); }

/** Same formula as the database's generated column, for live previews while editing. */
export const settlementNet = (s: Pick<SettlementInput, 'boltEarnings' | 'uberEarnings' | 'bonuses' | 'manualAdjustment' | 'fleetCommission' | 'vehicleRent' | 'expenses' | 'fines' | 'cashCollected'>) =>
  s.boltEarnings + s.uberEarnings + s.bonuses + s.manualAdjustment - s.fleetCommission - s.vehicleRent - s.expenses - s.fines - s.cashCollected;

// Reporting
type ReportRow = {
  driver_id: number; full_name: string; active: boolean; vehicles: string | null; trips: number; distance: number; fuel_used: number; fuel_cost: number;
  repairs: number; repair_cost: number; weeks: number; gross_earnings: number; vehicle_rent: number; fleet_commission: number; fines: number;
  payout: number; settled: number; outstanding: number; outstanding_all_time: number;
};
export async function getDriverReport(from: string, to: string, currency: Currency): Promise<DriverReportRow[]> {
  const rows = unwrapList(await supabase.rpc('driver_report', { p_from: from, p_to: to, p_currency: currency }) as { data: ReportRow[] | null; error: { message: string } | null }, 'Loading driver report');
  return rows.map((row) => ({
    driverId: row.driver_id, fullName: row.full_name, active: row.active, vehicles: row.vehicles, trips: row.trips, distance: row.distance, fuelUsed: row.fuel_used,
    fuelCost: row.fuel_cost, repairs: row.repairs, repairCost: row.repair_cost, weeks: row.weeks, grossEarnings: row.gross_earnings, vehicleRent: row.vehicle_rent,
    fleetCommission: row.fleet_commission, fines: row.fines, payout: row.payout, settled: row.settled, outstanding: row.outstanding, outstandingAllTime: row.outstanding_all_time,
  }));
}

/** What the fleet earns from a driver in the period: rent + commission, minus repairs on their vehicles. Fuel is paid by the driver. */
export const contribution = (row: DriverReportRow) => row.vehicleRent + row.fleetCommission - row.repairCost;
/** Fuel consumption in L/100 km, or null without distance. */
export const consumptionOf = (fuel: number, distance: number) => (distance > 0 ? (fuel / distance) * 100 : null);

/** Who had a vehicle assigned on a date (null if nobody). */
export async function driverForCarOn(carId: number, date: string) {
  const { data, error } = await supabase.rpc('driver_for_car_on', { p_car_id: carId, p_date: date });
  if (error) throw new Error(`Loading assigned driver failed: ${error.message}`);
  return (data as number | null) ?? null;
}

// Driver documents (licence, ARR certificate, medical and psychological clearance, criminal record)
export type DriverDocument = {
  id: number; driverId: number; kind: DriverDocumentKind; issuedDate: string; expiresDate: string;
  attachmentPath: string | null; attachmentUrl: string | null; attachmentName: string | null; attachmentType: string | null;
};
type DriverDocumentRow = { id: number; driver_id: number; kind: string; issued_date: string; expires_date: string; attachment_path: string | null; attachment_name: string | null; attachment_type: string | null };
const DRIVER_DOCUMENT_COLUMNS = 'id, driver_id, kind, issued_date, expires_date, attachment_path, attachment_name, attachment_type';
export async function getDriverDocuments(driverId?: number) {
  let query = supabase.from('driver_documents').select(DRIVER_DOCUMENT_COLUMNS).order('expires_date');
  if (driverId !== undefined) query = query.eq('driver_id', driverId);
  const rows = unwrapList(await query.returns<DriverDocumentRow[]>(), 'Loading documents');
  const urls = await signedUrlMap(CAR_DOCUMENT_BUCKET, rows.map((row) => row.attachment_path));
  return rows.map((row): DriverDocument => ({
    id: row.id, driverId: row.driver_id, kind: row.kind as DriverDocumentKind, issuedDate: row.issued_date, expiresDate: row.expires_date,
    attachmentPath: row.attachment_path, attachmentUrl: row.attachment_path ? urls.get(row.attachment_path) ?? null : null,
    attachmentName: row.attachment_name, attachmentType: row.attachment_type,
  }));
}
export type DriverDocumentInput = { issuedDate: string; expiresDate: string; attachmentPath: string | null; attachmentName: string | null; attachmentType: string | null };
const driverDocumentPayload = (input: DriverDocumentInput) => ({ issued_date: input.issuedDate, expires_date: input.expiresDate, attachment_path: input.attachmentPath, attachment_name: input.attachmentName, attachment_type: input.attachmentType });
export async function createDriverDocument(driverId: number, kind: DriverDocumentKind, input: DriverDocumentInput) {
  return unwrap(await supabase.from('driver_documents').insert({ driver_id: driverId, kind, ...driverDocumentPayload(input) }).select('id').single<{ id: number }>(), 'Saving document').id;
}
export async function updateDriverDocument(id: number, input: DriverDocumentInput) { expectOk(await supabase.from('driver_documents').update(driverDocumentPayload(input)).eq('id', id), 'Saving document'); }
export async function deleteDriverDocument(document: Pick<DriverDocument, 'id' | 'attachmentPath'>) {
  expectOk(await supabase.from('driver_documents').delete().eq('id', document.id), 'Deleting document');
  await removeObject(CAR_DOCUMENT_BUCKET, document.attachmentPath);
}

/** What a driver still needs for each money feature: invoices (billing address), bank transfers (IBAN), imports (rent/commission). */
export function driverSetupGaps(driver: Pick<Driver, 'billing' | 'iban' | 'weeklyRent' | 'commissionRate'>) {
  return {
    billing: !driver.billing.address?.trim() || !driver.billing.city?.trim() || !driver.billing.county?.trim(),
    iban: !driver.iban?.trim(),
    terms: driver.weeklyRent === null && driver.commissionRate === null,
  };
}
