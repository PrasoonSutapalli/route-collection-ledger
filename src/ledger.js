/**
 * Pure ledger calculations, validation, filtering, and CSV export helpers.
 */

export const DEFAULT_CITIES = [
  'G.Madugulu',
  'Paderu',
  'Madugula',
  'Kothakota',
  'Chodavaram',
  'Jollaput',
];

export const CITIES = DEFAULT_CITIES;
export const DEFAULT_ID_TEMPLATE = 'C0##';
export const CUSTOMER_ID_REGEX = /^[A-Z][A-Z0-9][0-9]{2}$/;
export const ID_TEMPLATE_REGEX = /^[A-Z#][A-Z0-9#][0-9#]{2}$/;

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
export function computeCitySummaries(ledgerCustomers = [], cities = DEFAULT_CITIES) {
  const initBucket = (city) => ({
    city,
    customerCount: 0,
    openingTotal: 0,
    debitTotal: 0,
    creditTotal: 0,
    balanceTotal: 0,
  });

  const byCity = {};
  for (const city of cities) {
    byCity[city] = initBucket(city);
  }
  const all = initBucket('All');

  for (const cust of ledgerCustomers) {
    if (!byCity[cust.city] && cust.city) {
      byCity[cust.city] = initBucket(cust.city);
    }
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
 * Compare two customers by 4-char Customer ID (numeric-aware, missing IDs last),
 * falling back to customer name.
 */
function compareCustomerIds(codeA, codeB, nameA = '', nameB = '') {
  const a = String(codeA || '').trim();
  const b = String(codeB || '').trim();
  if (!a && !b) {
    return String(nameA).localeCompare(String(nameB), undefined, { sensitivity: 'base' });
  }
  if (!a) return 1;
  if (!b) return -1;
  return (
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }) ||
    String(nameA).localeCompare(String(nameB), undefined, { sensitivity: 'base' })
  );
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
    const haystack = [cust.customer_code, cust.name, cust.city, cust.phone, cust.notes]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  return [...filtered].sort((a, b) => {
    if (sortBy === 'customer_id') {
      return compareCustomerIds(a.customer_code, b.customer_code, a.name, b.name);
    }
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
 * Validate whether a city can be safely removed.
 */
export function validateCityRemoval(cityName, existingCities = [], customers = []) {
  if (existingCities.length <= 1) {
    return { valid: false, error: 'At least one collection city is required.' };
  }
  const assignedCount = customers.filter((c) => c.city === cityName).length;
  if (assignedCount > 0) {
    return {
      valid: false,
      error: `Cannot remove "${cityName}" because ${assignedCount} customer(s) are assigned to it. Move or remove them first.`,
    };
  }
  return { valid: true };
}

/**
 * Validate a city name (non-empty and unique case-insensitively).
 */
export function validateCityName(name, existingCities = [], ignoreCityId = null) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    return { valid: false, error: 'City name is required.' };
  }
  const duplicate = existingCities.find((entry) => {
    const entryId = typeof entry === 'string' ? entry : entry.id;
    const entryName = typeof entry === 'string' ? entry : entry.name;
    return (
      entryId !== ignoreCityId &&
      String(entryName || '').trim().toLowerCase() === cleanName.toLowerCase()
    );
  });
  if (duplicate) {
    return { valid: false, error: `"${cleanName}" already exists.` };
  }
  return { valid: true, name: cleanName };
}

/**
 * Validate a 4-character Customer ID:
 * Pos 1 = letter (A-Z), Pos 2 = alphanumeric (A-Z/0-9), Pos 3 & 4 = numeric digits (0-9).
 */
export function validateCustomerId(code, existingCustomers = [], ignoreCustomerId = null) {
  const normalized = String(code || '').trim().toUpperCase();
  if (normalized.length !== 4) {
    return { valid: false, error: 'Customer ID must be exactly 4 characters (e.g. C001).' };
  }
  if (!CUSTOMER_ID_REGEX.test(normalized)) {
    return {
      valid: false,
      error:
        'Customer ID format: 1st = Letter (A-Z), 2nd = Alphanumeric (A-Z/0-9), 3rd & 4th = Digits (0-9).',
    };
  }
  const dup = existingCustomers.find(
    (c) =>
      c.id !== ignoreCustomerId &&
      String(c.customer_code || '').trim().toUpperCase() === normalized,
  );
  if (dup) {
    return {
      valid: false,
      error: `Customer ID "${normalized}" is already assigned to ${dup.name}.`,
    };
  }
  return { valid: true, code: normalized };
}

/**
 * Validate a 4-character Customer ID template using '#' for auto-generated positions.
 */
export function validateCustomerIdTemplate(template) {
  const normalized = String(template || '').trim().toUpperCase();
  if (normalized.length !== 4) {
    return { valid: false, error: 'Template must be exactly 4 characters (e.g. C0## or #0##).' };
  }
  if (!ID_TEMPLATE_REGEX.test(normalized)) {
    return {
      valid: false,
      error:
        'Template rules: Pos 1 = A-Z or #, Pos 2 = A-Z/0-9 or #, Pos 3 & 4 = 0-9 or #.',
    };
  }
  return { valid: true, template: normalized };
}

/**
 * Generate the next unused 4-char Customer ID from a template and city.
 */
export function generateNextCustomerId(
  template = DEFAULT_ID_TEMPLATE,
  city = '',
  existingCustomers = [],
  ignoreCustomerId = null,
) {
  const check = validateCustomerIdTemplate(template);
  const tpl = check.valid ? check.template : DEFAULT_ID_TEMPLATE;

  const used = new Set(
    existingCustomers
      .filter((c) => c.id !== ignoreCustomerId && c.customer_code)
      .map((c) => String(c.customer_code).trim().toUpperCase()),
  );

  const cityLetterMatch = String(city || '').toUpperCase().match(/[A-Z]/);
  const cityLetter = cityLetterMatch ? cityLetterMatch[0] : 'C';

  const pos0Pool = tpl[0] === '#' ? [cityLetter] : [tpl[0]];
  const pos1Pool =
    tpl[1] === '#'
      ? [...'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ']
      : [tpl[1]];
  const digits1To0 = [...'1234567890'];
  const pos2Pool = tpl[2] === '#' ? [...'0123456789'] : [tpl[2]];
  const pos3Pool = tpl[3] === '#' ? digits1To0 : [tpl[3]];

  // Prefer 01..99 before 00 when both pos2 and pos3 are '#'
  if (tpl[2] === '#' && tpl[3] === '#') {
    for (const c0 of pos0Pool) {
      for (const c1 of pos1Pool) {
        for (let n = 1; n <= 99; n += 1) {
          const code = `${c0}${c1}${String(n).padStart(2, '0')}`;
          if (!used.has(code)) return code;
        }
        const zeroCode = `${c0}${c1}00`;
        if (!used.has(zeroCode)) return zeroCode;
      }
    }
  } else {
    for (const c0 of pos0Pool) {
      for (const c1 of pos1Pool) {
        for (const c2 of pos2Pool) {
          for (const c3 of pos3Pool) {
            const code = `${c0}${c1}${c2}${c3}`;
            if (!used.has(code)) return code;
          }
        }
      }
    }
  }

  return '';
}

/**
 * Validate customer creation/update fields and prevent duplicate names within a city.
 */
export function validateCustomerInput(
  { name, city, openingBalance, customerCode },
  existingCustomers = [],
  ignoreCustomerId = null,
  validCities = DEFAULT_CITIES,
  { requireCode = false } = {},
) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    return { valid: false, error: 'Customer name is required.' };
  }
  if (!validCities.includes(city)) {
    return { valid: false, error: 'Please select a valid collection city.' };
  }
  const numOpening = Number(openingBalance ?? 0);
  if (!Number.isFinite(numOpening)) {
    return { valid: false, error: 'Opening balance must be a valid number.' };
  }

  let cleanCode = null;
  if (requireCode || (customerCode !== undefined && String(customerCode).trim() !== '')) {
    const idCheck = validateCustomerId(customerCode, existingCustomers, ignoreCustomerId);
    if (!idCheck.valid) {
      return { valid: false, error: idCheck.error };
    }
    cleanCode = idCheck.code;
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
      ...(cleanCode !== null ? { customerCode: cleanCode } : {}),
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
  const sortedCustomers = [...ledgerCustomers].sort((a, b) =>
    compareCustomerIds(a.customer_code, b.customer_code, a.name, b.name),
  );
  const headers = [
    'Customer ID',
    'City',
    'Customer Name',
    'Opening Balance',
    'Total Debit',
    'Total Credit',
    'Updated Balance',
    'Phone',
    'Notes',
  ];

  const rows = sortedCustomers.map((c) => [
    c.customer_code || '',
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
export function exportWeeklyToCsv(
  ledgerCustomers = [],
  { startDate, endDate },
  cities = DEFAULT_CITIES,
  options = {},
) {
  const sheets = buildWeeklyExcelSheetData(ledgerCustomers, { startDate, endDate }, cities, options);
  const rows = sheets['Weekly Report'] || [];
  const formatted = rows.map((row) =>
    row.map((cell) => (typeof cell === 'number' && !Number.isInteger(cell) ? cell.toFixed(2) : cell)),
  );
  return rowsToCsv(formatted);
}

/**
 * Build structured sheet arrays (AOA) for multi-sheet Excel export.
 */
export function buildExcelSheetsData(ledgerCustomers = [], cities = DEFAULT_CITIES) {
  const sortedCustomers = [...ledgerCustomers].sort((a, b) =>
    compareCustomerIds(a.customer_code, b.customer_code, a.name, b.name),
  );
  const summaries = computeCitySummaries(sortedCustomers, cities);
  const activeCities = Object.keys(summaries.byCity);

  const customerRows = [
    [
      'Customer ID',
      'City',
      'Customer Name',
      'Opening Balance',
      'Total Debit',
      'Total Credit',
      'Updated Balance',
      'Phone',
      'Notes',
    ],
    ...sortedCustomers.map((c) => [
      c.customer_code || '',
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
      '',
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
    ...activeCities.map((city) => {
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
  for (const cust of sortedCustomers) {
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

  if (preset === 'thisMonth') {
    return {
      startDate: `${todayIso.slice(0, 7)}-01`,
      endDate: todayIso,
    };
  }

  return {
    startDate: addDaysToIso(todayIso, -6),
    endDate: todayIso,
  };
}

/**
 * Build a single worksheet ('Weekly Report') covering selected or all cities for a date span.
 */
export function buildWeeklyExcelSheetData(
  ledgerCustomers = [],
  { startDate, endDate },
  cities = DEFAULT_CITIES,
  options = {},
) {
  const { includeAllCustomerCities = true } = options;
  const activeCities = [...cities];
  if (includeAllCustomerCities) {
    for (const c of ledgerCustomers) {
      if (c.city && !activeCities.includes(c.city)) {
        activeCities.push(c.city);
      }
    }
  }
  const scopedCustomers = includeAllCustomerCities
    ? ledgerCustomers
    : ledgerCustomers.filter((c) => activeCities.includes(c.city));
  const titleScope = includeAllCustomerCities ? 'All Cities' : activeCities.join(', ');

  const rows = [
    [`Route Collection Weekly Report (${titleScope})`],
    [`Date Span: ${startDate} to ${endDate}`],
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

  const customerEntriesByCity = new Map(activeCities.map((city) => [city, []]));
  const cityTotals = new Map(
    activeCities.map((city) => [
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

  for (const cust of scopedCustomers) {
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
          customerCode: cust.customer_code || '',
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
      customerCode: cust.customer_code || '',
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

  for (const city of activeCities) {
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
    'Customer ID',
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

  const allCustomerEntries = [];
  for (const city of activeCities) {
    allCustomerEntries.push(...customerEntriesByCity.get(city));
  }
  allCustomerEntries.sort((a, b) =>
    compareCustomerIds(a.customerCode, b.customerCode, a.name, b.name),
  );

  for (const e of allCustomerEntries) {
    rows.push([
      e.city,
      e.customerCode,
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

  rows.push([
    'GRAND TOTAL',
    '',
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

  weeklyTxs.sort(
    (a, b) =>
      compareCustomerIds(a.customerCode, b.customerCode, a.customerName, b.customerName) ||
      String(b.txDate).localeCompare(String(a.txDate)),
  );
  rows.push([]);
  rows.push(['WEEKLY TRANSACTIONS', 'City', 'Customer ID', 'Customer Name', 'Type', 'Amount', 'Payment Method']);
  if (weeklyTxs.length === 0) {
    rows.push(['No transactions in selected week', '', '', '', '', '', '']);
  } else {
    for (const tx of weeklyTxs) {
      rows.push([tx.txDate, tx.city, tx.customerCode, tx.customerName, tx.type, tx.amount, tx.method]);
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

