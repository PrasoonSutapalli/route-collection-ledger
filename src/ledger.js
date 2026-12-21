/**
 * Pure ledger calculations, validation, filtering, and CSV export helpers.
 */

export const CITIES = [
  'G.Madugulu',
  'Paderu',
  'Madugula',
  'Kothakota',
  'Chodavaram',
  'Jollaput',
];

export const RETENTION_DAYS = 28;

/**
 * Compute YYYY-MM-DD cutoff date for transaction retention (default: 4 weeks / 28 days).
 */
export function getRetentionCutoffDate(referenceDate = new Date(), retentionDays = RETENTION_DAYS) {
  const base = referenceDate instanceof Date ? new Date(referenceDate.getTime()) : new Date(`${referenceDate}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() - Math.max(1, Number(retentionDays) || RETENTION_DAYS));
  return base.toISOString().slice(0, 10);
}

/**
 * Compute how a customer's opening balance and remaining transactions look after
 * rolling up transactions older than `cutoffDate` into opening_balance.
 */
export function computeRetentionRollup(customer, allTransactions = [], cutoffDate) {
  const opening = roundMoney(customer.opening_balance ?? customer.openingBalance ?? 0);
  let expiredNetDelta = 0;
  let expiredCount = 0;
  const retainedTransactions = [];

  for (const tx of allTransactions) {
    if (tx.customer_id !== customer.id) continue;
    if (String(tx.tx_date || '') < cutoffDate) {
      const amt = roundMoney(tx.amount);
      expiredNetDelta = roundMoney(
        expiredNetDelta + (tx.type === 'debit' ? amt : -amt),
      );
      expiredCount += 1;
    } else {
      retainedTransactions.push(tx);
    }
  }

  return {
    newOpeningBalance: roundMoney(opening + expiredNetDelta),
    expiredCount,
    retainedTransactions,
  };
}

/**
 * Round monetary values cleanly to 2 decimal places.
 */
export function roundMoney(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

/**
 * Format a numeric value as currency (e.g. ₹1,250.00).
 */
export function formatMoney(value, currencySymbol = '₹') {
  const amount = roundMoney(value);
  const absFormatted = Math.abs(amount).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return amount < 0 ? `-${currencySymbol}${absFormatted}` : `${currencySymbol}${absFormatted}`;
}

/**
 * Compute Debit, Credit, and Updated Balance for a customer.
 * Formula: Updated Balance = Opening Balance + Total Debit - Total Credit
 */
export function computeCustomerLedger(customer, allTransactions = []) {
  const openingBalance = roundMoney(customer.opening_balance ?? customer.openingBalance ?? 0);
  const customerTxs = allTransactions
    .filter((tx) => tx.customer_id === customer.id)
    .sort((a, b) => {
      const dateCmp = String(b.tx_date || '').localeCompare(String(a.tx_date || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });

  let debitTotal = 0;
  let creditTotal = 0;
  for (const tx of customerTxs) {
    const amt = roundMoney(tx.amount);
    if (tx.type === 'debit') {
      debitTotal = roundMoney(debitTotal + amt);
    } else if (tx.type === 'credit') {
      creditTotal = roundMoney(creditTotal + amt);
    }
  }

  const currentBalance = roundMoney(openingBalance + debitTotal - creditTotal);

  return {
    ...customer,
    openingBalance,
    debitTotal,
    creditTotal,
    currentBalance,
    transactions: customerTxs,
  };
}

/**
 * Compute per-city and overall totals from ledger customer records.
 */
export function computeCitySummaries(ledgerCustomers = []) {
  const initBucket = (city) => ({
    city,
    customerCount: 0,
    openingTotal: 0,
    debitTotal: 0,
    creditTotal: 0,
    balanceTotal: 0,
  });

  const byCity = {};
  for (const city of CITIES) {
    byCity[city] = initBucket(city);
  }
  const all = initBucket('All');

  for (const cust of ledgerCustomers) {
    const bucket = byCity[cust.city];
    const opening = roundMoney(cust.openingBalance);
    const debit = roundMoney(cust.debitTotal);
    const credit = roundMoney(cust.creditTotal);
    const balance = roundMoney(cust.currentBalance);

    all.customerCount += 1;
    all.openingTotal = roundMoney(all.openingTotal + opening);
    all.debitTotal = roundMoney(all.debitTotal + debit);
    all.creditTotal = roundMoney(all.creditTotal + credit);
    all.balanceTotal = roundMoney(all.balanceTotal + balance);

    if (bucket) {
      bucket.customerCount += 1;
      bucket.openingTotal = roundMoney(bucket.openingTotal + opening);
      bucket.debitTotal = roundMoney(bucket.debitTotal + debit);
      bucket.creditTotal = roundMoney(bucket.creditTotal + credit);
      bucket.balanceTotal = roundMoney(bucket.balanceTotal + balance);
    }
  }

  return { all, byCity };
}

/**
 * Filter and sort ledger customers by city, search query, and sort option.
 */
export function filterAndSortCustomers(
  ledgerCustomers = [],
  { city = 'All', query = '', sortBy = 'name' } = {},
) {
  const normalizedQuery = String(query || '').trim().toLowerCase();

  const filtered = ledgerCustomers.filter((cust) => {
    if (city !== 'All' && cust.city !== city) return false;
    if (!normalizedQuery) return true;
    const haystack = [cust.name, cust.city, cust.phone, cust.notes]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  return [...filtered].sort((a, b) => {
    if (sortBy === 'balance_desc') {
      return b.currentBalance - a.currentBalance || a.name.localeCompare(b.name);
    }
    if (sortBy === 'balance_asc') {
      return a.currentBalance - b.currentBalance || a.name.localeCompare(b.name);
    }
    if (sortBy === 'recent') {
      return String(b.updated_at || b.created_at || '').localeCompare(
        String(a.updated_at || a.created_at || ''),
      );
    }
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

/**
 * Validate customer creation/update fields and prevent duplicate names within a city.
 */
export function validateCustomerInput(
  { name, city, openingBalance },
  existingCustomers = [],
  ignoreCustomerId = null,
) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    return { valid: false, error: 'Customer name is required.' };
  }
  if (!CITIES.includes(city)) {
    return { valid: false, error: 'Please select one of the 6 collection cities.' };
  }
  const numOpening = Number(openingBalance ?? 0);
  if (!Number.isFinite(numOpening)) {
    return { valid: false, error: 'Opening balance must be a valid number.' };
  }

  const duplicate = existingCustomers.find(
    (c) =>
      c.id !== ignoreCustomerId &&
      c.city === city &&
      c.name.trim().toLowerCase() === cleanName.toLowerCase(),
  );
  if (duplicate) {
    return {
      valid: false,
      error: `"${cleanName}" already exists in ${city}.`,
    };
  }

  return {
    valid: true,
    data: {
      name: cleanName,
      city,
      openingBalance: roundMoney(numOpening),
    },
  };
}

/**
 * Validate a debit or credit transaction entry.
 */
export function validateTransactionInput({ type, amount, txDate }) {
  if (type !== 'debit' && type !== 'credit') {
    return { valid: false, error: 'Transaction type must be debit or credit.' };
  }
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    return { valid: false, error: 'Amount must be greater than zero.' };
  }
  const cleanDate = String(txDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    return { valid: false, error: 'Please enter a valid date.' };
  }

  return {
    valid: true,
    data: {
      type,
      amount: roundMoney(numAmount),
      txDate: cleanDate,
    },
  };
}

/**
 * Convert a 2D array of cells to a formula-injection-safe CSV string.
 */
export function rowsToCsv(rows = []) {
  const escapeCsvCell = (val) => {
    const str = String(val ?? '');
    const formulaSafe = /^[=+\-@]/.test(str) ? `'${str}` : str;
    if (/[",\n\r]/.test(formulaSafe)) {
      return `"${formulaSafe.replace(/"/g, '""')}"`;
    }
    return formulaSafe;
  };

  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

/**
 * Export ledger rows to a safe CSV string.
 */
export function exportLedgerToCsv(ledgerCustomers = []) {
  const headers = [
    'City',
    'Customer Name',
    'Opening Balance',
    'Total Debit',
    'Total Credit',
    'Updated Balance',
    'Phone',
    'Notes',
  ];

  const rows = ledgerCustomers.map((c) => [
    c.city,
    c.name,
    roundMoney(c.openingBalance).toFixed(2),
    roundMoney(c.debitTotal).toFixed(2),
    roundMoney(c.creditTotal).toFixed(2),
    roundMoney(c.currentBalance).toFixed(2),
    c.phone || '',
    c.notes || '',
  ]);

  return rowsToCsv([headers, ...rows]);
}

/**
 * Export the single-sheet all-cities weekly report as CSV.
 */
export function exportWeeklyToCsv(ledgerCustomers = [], { startDate, endDate }) {
  const sheets = buildWeeklyExcelSheetData(ledgerCustomers, { startDate, endDate });
  const rows = sheets['Weekly Report'] || [];
  const formatted = rows.map((row) =>
    row.map((cell) => (typeof cell === 'number' && !Number.isInteger(cell) ? cell.toFixed(2) : cell)),
  );
  return rowsToCsv(formatted);
}

/**
 * Build structured sheet arrays (AOA) for multi-sheet Excel export.
 */
export function buildExcelSheetsData(ledgerCustomers = []) {
  const summaries = computeCitySummaries(ledgerCustomers);

  const customerRows = [
    [
      'City',
      'Customer Name',
      'Opening Balance',
      'Total Debit',
      'Total Credit',
      'Updated Balance',
      'Phone',
      'Notes',
    ],
    ...ledgerCustomers.map((c) => [
      c.city,
      c.name,
      roundMoney(c.openingBalance),
      roundMoney(c.debitTotal),
      roundMoney(c.creditTotal),
      roundMoney(c.currentBalance),
      c.phone || '',
      c.notes || '',
    ]),
    [
      'TOTAL',
      `${ledgerCustomers.length} Customers`,
      roundMoney(summaries.all.openingTotal),
      roundMoney(summaries.all.debitTotal),
      roundMoney(summaries.all.creditTotal),
      roundMoney(summaries.all.balanceTotal),
      '',
      '',
    ],
  ];

  const cityRows = [
    [
      'City',
      'Customers',
      'Opening Balance',
      'Total Debit',
      'Total Credit',
      'Updated Balance',
    ],
    ...CITIES.map((city) => {
      const b = summaries.byCity[city];
      return [
        city,
        b.customerCount,
        roundMoney(b.openingTotal),
        roundMoney(b.debitTotal),
        roundMoney(b.creditTotal),
        roundMoney(b.balanceTotal),
      ];
    }),
    [
      'GRAND TOTAL',
      summaries.all.customerCount,
      roundMoney(summaries.all.openingTotal),
      roundMoney(summaries.all.debitTotal),
      roundMoney(summaries.all.creditTotal),
      roundMoney(summaries.all.balanceTotal),
    ],
  ];

  const allTxs = [];
  for (const cust of ledgerCustomers) {
    for (const tx of cust.transactions || []) {
      allTxs.push({
        txDate: tx.tx_date || '',
        city: cust.city,
        customerName: cust.name,
        type: tx.type === 'debit' ? 'Debit (+)' : 'Credit (-)',
        amount: roundMoney(tx.amount),
        note: tx.note || '',
        createdAt: tx.created_at || '',
      });
    }
  }
  allTxs.sort((a, b) => String(b.txDate).localeCompare(String(a.txDate)));

  const txRows = [
    ['Date', 'City', 'Customer Name', 'Type', 'Amount', 'Payment Method'],
    ...allTxs.map((t) => [t.txDate, t.city, t.customerName, t.type, t.amount, t.note]),
  ];

  return {
    'Customer Balances': customerRows,
    'City Summary': cityRows,
    Transactions: txRows,
  };
}

/**
 * Add (or subtract) days on a YYYY-MM-DD date string using UTC.
 */
export function addDaysToIso(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Compute 7-day week start/end YYYY-MM-DD bounds for 'last7', 'thisWeek', or 'lastWeek'.
 */
export function getWeekRange(preset = 'last7', referenceDate = new Date()) {
  const todayIso =
    referenceDate instanceof Date
      ? referenceDate.toISOString().slice(0, 10)
      : String(referenceDate).slice(0, 10);

  if (preset === 'thisWeek' || preset === 'lastWeek') {
    const d = new Date(`${todayIso}T00:00:00Z`);
    const offsetFromMonday = (d.getUTCDay() + 6) % 7;
    const thisMonday = addDaysToIso(todayIso, -offsetFromMonday);
    const startDate = preset === 'lastWeek' ? addDaysToIso(thisMonday, -7) : thisMonday;
    return {
      startDate,
      endDate: addDaysToIso(startDate, 6),
    };
  }

  return {
    startDate: addDaysToIso(todayIso, -6),
    endDate: todayIso,
  };
}

/**
 * Build a single worksheet ('Weekly Report') covering all 6 cities for a 7-day week span.
 */
export function buildWeeklyExcelSheetData(
  ledgerCustomers = [],
  { startDate, endDate },
) {
  const rows = [
    ['Route Collection Weekly Report (All Cities)'],
    [`Week Span: ${startDate} to ${endDate}`],
    [],
    [
      'CITY SUMMARY',
      'Customers',
      'Week Opening Bal',
      'Week Debit (+)',
      'Week Credit (-)',
      'Closing Balance',
      'Collected Cash',
      'Collected UPI',
      'Collected Card',
    ],
  ];

  const customerEntriesByCity = new Map(CITIES.map((city) => [city, []]));
  const cityTotals = new Map(
    CITIES.map((city) => [
      city,
      {
        customers: 0,
        weekOpening: 0,
        weekDebit: 0,
        weekCredit: 0,
        weekClosing: 0,
        cash: 0,
        upi: 0,
        card: 0,
      },
    ]),
  );

  const weeklyTxs = [];

  for (const cust of ledgerCustomers) {
    const baseOpening = roundMoney(cust.openingBalance);
    let beforeDebit = 0;
    let beforeCredit = 0;
    let weekDebit = 0;
    let weekCredit = 0;
    let cash = 0;
    let upi = 0;
    let card = 0;

    for (const tx of cust.transactions || []) {
      const txDate = String(tx.tx_date || '');
      const amt = roundMoney(tx.amount);
      if (txDate < startDate) {
        if (tx.type === 'debit') beforeDebit = roundMoney(beforeDebit + amt);
        else if (tx.type === 'credit') beforeCredit = roundMoney(beforeCredit + amt);
      } else if (txDate <= endDate) {
        if (tx.type === 'debit') {
          weekDebit = roundMoney(weekDebit + amt);
        } else if (tx.type === 'credit') {
          weekCredit = roundMoney(weekCredit + amt);
          const method = String(tx.note || '').trim().toLowerCase();
          if (method === 'cash') cash = roundMoney(cash + amt);
          else if (method === 'upi') upi = roundMoney(upi + amt);
          else if (method === 'card') card = roundMoney(card + amt);
        }
        weeklyTxs.push({
          txDate,
          city: cust.city,
          customerName: cust.name,
          type: tx.type === 'debit' ? 'Debit (+)' : 'Credit (-)',
          amount: amt,
          method: tx.note || '',
        });
      }
    }

    const weekOpening = roundMoney(baseOpening + beforeDebit - beforeCredit);
    const weekClosing = roundMoney(weekOpening + weekDebit - weekCredit);

    const entry = {
      city: cust.city,
      name: cust.name,
      weekOpening,
      weekDebit,
      weekCredit,
      weekClosing,
      cash,
      upi,
      card,
      phone: cust.phone || '',
    };

    if (customerEntriesByCity.has(cust.city)) {
      customerEntriesByCity.get(cust.city).push(entry);
      const t = cityTotals.get(cust.city);
      t.customers += 1;
      t.weekOpening = roundMoney(t.weekOpening + weekOpening);
      t.weekDebit = roundMoney(t.weekDebit + weekDebit);
      t.weekCredit = roundMoney(t.weekCredit + weekCredit);
      t.weekClosing = roundMoney(t.weekClosing + weekClosing);
      t.cash = roundMoney(t.cash + cash);
      t.upi = roundMoney(t.upi + upi);
      t.card = roundMoney(t.card + card);
    }
  }

  const grand = {
    customers: 0,
    weekOpening: 0,
    weekDebit: 0,
    weekCredit: 0,
    weekClosing: 0,
    cash: 0,
    upi: 0,
    card: 0,
  };

  for (const city of CITIES) {
    const t = cityTotals.get(city);
    rows.push([
      city,
      t.customers,
      t.weekOpening,
      t.weekDebit,
      t.weekCredit,
      t.weekClosing,
      t.cash,
      t.upi,
      t.card,
    ]);
    grand.customers += t.customers;
    grand.weekOpening = roundMoney(grand.weekOpening + t.weekOpening);
    grand.weekDebit = roundMoney(grand.weekDebit + t.weekDebit);
    grand.weekCredit = roundMoney(grand.weekCredit + t.weekCredit);
    grand.weekClosing = roundMoney(grand.weekClosing + t.weekClosing);
    grand.cash = roundMoney(grand.cash + t.cash);
    grand.upi = roundMoney(grand.upi + t.upi);
    grand.card = roundMoney(grand.card + t.card);
  }

  rows.push([
    'GRAND TOTAL (ALL CITIES)',
    grand.customers,
    grand.weekOpening,
    grand.weekDebit,
    grand.weekCredit,
    grand.weekClosing,
    grand.cash,
    grand.upi,
    grand.card,
  ]);

  rows.push([]);
  rows.push([
    'ALL CUSTOMERS (WEEKLY LEDGER)',
    'Customer Name',
    'Week Opening Bal',
    'Week Debit (+)',
    'Week Credit (-)',
    'Closing Balance',
    'Collected Cash',
    'Collected UPI',
    'Collected Card',
    'Phone',
  ]);

  for (const city of CITIES) {
    const entries = [...customerEntriesByCity.get(city)].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    );
    if (entries.length === 0) continue;

    for (const e of entries) {
      rows.push([
        e.city,
        e.name,
        e.weekOpening,
        e.weekDebit,
        e.weekCredit,
        e.weekClosing,
        e.cash,
        e.upi,
        e.card,
        e.phone,
      ]);
    }

    const t = cityTotals.get(city);
    rows.push([
      `Subtotal — ${city}`,
      `${t.customers} Customer(s)`,
      t.weekOpening,
      t.weekDebit,
      t.weekCredit,
      t.weekClosing,
      t.cash,
      t.upi,
      t.card,
      '',
    ]);
  }

  rows.push([
    'GRAND TOTAL',
    `${grand.customers} Customer(s)`,
    grand.weekOpening,
    grand.weekDebit,
    grand.weekCredit,
    grand.weekClosing,
    grand.cash,
    grand.upi,
    grand.card,
    '',
  ]);

  weeklyTxs.sort((a, b) => String(b.txDate).localeCompare(String(a.txDate)));
  rows.push([]);
  rows.push(['WEEKLY TRANSACTIONS', 'City', 'Customer Name', 'Type', 'Amount', 'Payment Method']);
  if (weeklyTxs.length === 0) {
    rows.push(['No transactions in selected week', '', '', '', '', '']);
  } else {
    for (const tx of weeklyTxs) {
      rows.push([tx.txDate, tx.city, tx.customerName, tx.type, tx.amount, tx.method]);
    }
  }

  return {
    'Weekly Report': rows,
  };
}

/**
 * Fallback pure-JS SpreadsheetML (.xls) generator for any sheet-map.
 */
export function exportSheetsToExcelXml(sheets) {
  const escXml = (v) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const renderWorksheet = (name, rows) => {
    const rowsXml = rows
      .map((row) => {
        const cells = row
          .map((cell) => {
            const isNum = typeof cell === 'number' && Number.isFinite(cell);
            const type = isNum ? 'Number' : 'String';
            return `<Cell><Data ss:Type="${type}">${escXml(cell)}</Data></Cell>`;
          })
          .join('');
        return `<Row>${cells}</Row>`;
      })
      .join('');
    return `<Worksheet ss:Name="${escXml(name)}"><Table>${rowsXml}</Table></Worksheet>`;
  };

  const worksheets = Object.entries(sheets)
    .map(([name, rows]) => renderWorksheet(name, rows))
    .join('');

  return (
    '<?xml version="1.0"?>' +
    '<?mso-application progid="Excel.Sheet"?>' +
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" ' +
    'xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
    worksheets +
    '</Workbook>'
  );
}

/**
 * Legacy helper kept for compatibility.
 */
export function exportLedgerToExcelXml(ledgerCustomers = []) {
  return exportSheetsToExcelXml(buildExcelSheetsData(ledgerCustomers));
}

