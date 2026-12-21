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

  const escapeCsvCell = (val) => {
    const str = String(val ?? '');
    const formulaSafe = /^[=+\-@]/.test(str) ? `'${str}` : str;
    if (/[",\n\r]/.test(formulaSafe)) {
      return `"${formulaSafe.replace(/"/g, '""')}"`;
    }
    return formulaSafe;
  };

  const rows = ledgerCustomers.map((c) =>
    [
      c.city,
      c.name,
      roundMoney(c.openingBalance).toFixed(2),
      roundMoney(c.debitTotal).toFixed(2),
      roundMoney(c.creditTotal).toFixed(2),
      roundMoney(c.currentBalance).toFixed(2),
      c.phone || '',
      c.notes || '',
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return [headers.join(','), ...rows].join('\r\n');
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
 * Fallback pure-JS SpreadsheetML (.xls) generator if XLSX CDN is unavailable.
 */
export function exportLedgerToExcelXml(ledgerCustomers = []) {
  const sheets = buildExcelSheetsData(ledgerCustomers);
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

