import type { CashTransaction, DueStatus } from './types.ts';

const SHORT_MONTH_NAMES_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export interface MonthWeekBucket {
  weekNumber: number;
  label: string;
  dateRange: string;
  startDay: number;
  endDay: number;
}

export function getMonthWeeksShared(monthStr: string): MonthWeekBucket[] {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) return [];
  const [y, m] = monthStr.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const monShort = SHORT_MONTH_NAMES_ID[m - 1] || '';
  const weeks: MonthWeekBucket[] = [];

  let startDay = 1;
  let weekNumber = 1;
  while (startDay <= daysInMonth) {
    const endDay = Math.min(startDay + 6, daysInMonth);
    weeks.push({
      weekNumber,
      label: `Minggu ${weekNumber}`,
      dateRange: startDay === endDay ? `${startDay} ${monShort}` : `${startDay}–${endDay} ${monShort}`,
      startDay,
      endDay,
    });
    startDay += 7;
    weekNumber += 1;
  }
  return weeks;
}

export function getDefaultDateForMonthWeek(monthStr: string, weekNumber: number): string {
  const weeks = getMonthWeeksShared(monthStr);
  const target = weeks.find((w) => w.weekNumber === weekNumber);
  const day = target ? target.startDay : 1;
  return `${monthStr}-${String(day).padStart(2, '0')}`;
}

export function isStudentDuesCashTransaction(tx: CashTransaction): boolean {
  if (tx.type !== 'masuk' || !tx.studentId) return false;
  return (
    tx.category === 'Iuran Kas Bulanan' ||
    tx.category === 'Kas Harian' ||
    Boolean(tx.dueMonth)
  );
}

export interface DerivedMonthPayment {
  status: DueStatus;
  paidWeeks: number[];
  paidAmount: number;
  remainingAmount: number;
  paidAt?: string;
  matchingTransactions: CashTransaction[];
}

export function deriveStudentMonthPaymentFromCash(params: {
  studentId: string;
  month: string;
  monthlyDueAmount: number;
  transactions: CashTransaction[];
}): DerivedMonthPayment {
  const { studentId, month, monthlyDueAmount, transactions } = params;
  const weeks = getMonthWeeksShared(month);
  const wc = weeks.length || 4;
  const weeklyTarget = Math.max(1000, Math.round(monthlyDueAmount / wc));

  const matchingTransactions = transactions.filter((tx) => {
    if (!isStudentDuesCashTransaction(tx)) return false;
    if (tx.studentId !== studentId) return false;
    return tx.dueMonth ? tx.dueMonth === month : tx.date.startsWith(month);
  });

  const paidAmount = matchingTransactions.reduce((sum, tx) => sum + tx.amount, 0);
  const latestDate =
    matchingTransactions.length > 0
      ? matchingTransactions.reduce(
          (max, tx) => (tx.date > max ? tx.date : max),
          matchingTransactions[0].date
        )
      : undefined;

  const paidSet = new Set<number>();

  if (paidAmount >= monthlyDueAmount) {
    for (let w = 1; w <= wc; w++) paidSet.add(w);
  } else {
    // 1. Explicit week-tagged transactions
    for (const tx of matchingTransactions) {
      if (
        typeof tx.dueWeek === 'number' &&
        Number.isInteger(tx.dueWeek) &&
        tx.dueWeek >= 1 &&
        tx.dueWeek <= wc
      ) {
        paidSet.add(tx.dueWeek);
      }
    }

    // 2. Manual Kas Kelas transactions without explicit dueWeek
    for (const tx of matchingTransactions) {
      if (typeof tx.dueWeek === 'number') continue;
      const day = Number(tx.date.slice(8, 10)) || 1;
      const preferredWeek = Math.min(wc, Math.max(1, Math.ceil(day / 7)));
      const coverCount = Math.max(1, Math.min(wc, Math.round(tx.amount / weeklyTarget)));

      let added = 0;
      if (!paidSet.has(preferredWeek)) {
        paidSet.add(preferredWeek);
        added++;
      }
      for (let w = 1; w <= wc && added < coverCount; w++) {
        if (!paidSet.has(w)) {
          paidSet.add(w);
          added++;
        }
      }
    }

    // 3. Ensure at least week count proportional to paidAmount if still short
    const expectedMinWeeks = Math.min(wc, Math.floor(paidAmount / weeklyTarget));
    for (let w = 1; w <= wc && paidSet.size < expectedMinWeeks; w++) {
      paidSet.add(w);
    }
  }

  const paidWeeks = Array.from(paidSet).sort((a, b) => a - b);
  const isPaidFull = paidWeeks.length >= wc || paidAmount >= monthlyDueAmount;
  const status: DueStatus = isPaidFull ? 'lunas' : 'belum_lunas';
  const remainingAmount = isPaidFull ? 0 : Math.max(0, monthlyDueAmount - paidAmount);

  return {
    status,
    paidWeeks,
    paidAmount,
    remainingAmount,
    paidAt: isPaidFull ? latestDate : undefined,
    matchingTransactions,
  };
}
