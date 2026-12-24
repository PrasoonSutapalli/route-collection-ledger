import {
  DEFAULT_CITIES,
  DEFAULT_ID_TEMPLATE,
  RETENTION_DAYS,
  addDaysToIso,
  buildWeeklyExcelSheetData,
  computeCitySummaries,
  computeCustomerLedger,
  computeRetentionRollup,
  exportSheetsToExcelXml,
  exportWeeklyToCsv,
  filterAndSortCustomers,
  formatMoney,
  generateNextCustomerId,
  getRetentionCutoffDate,
  getWeekRange,
  roundMoney,
  validateCityName,
  validateCityRemoval,
  validateCustomerIdTemplate,
  validateCustomerInput,
  validateTransactionInput,
} from './ledger.js';
import { getCloudConfig, saveCloudConfig } from './config.js';
import { loadDemoStore, resetDemoStore, saveDemoStore } from './demoData.js';
import {
  createCityRecord,
  createCustomerRecord,
  createTransactionRecord,
  deleteCityRecord,
  deleteCustomerRecord,
  deleteTransactionRecord,
  fetchAllLedgerData,
  getCurrentSession,
  initSupabaseClient,
  pruneOldTransactions,
  renameCityRecord,
  saveCustomerIdTemplate,
  seedUserCities,
  signInWithEmail,
  signOutUser,
  signUpWithEmail,
  updateCustomerRecord,
} from './supabaseClient.js';

const PIN_STORAGE_KEY = 'route_ledger_quick_pin_v1';

const state = {
  mode: 'demo',
  config: getCloudConfig(),
  session: null,
  authMode: 'signin',
  cities: DEFAULT_CITIES.map((name, idx) => ({ id: `default-${idx}`, name, sort_order: idx })),
  idTemplate: DEFAULT_ID_TEMPLATE,
  customers: [],
  transactions: [],
  ledgerCustomers: [],
  activeCity: 'All',
  searchQuery: '',
  sortBy: 'name',
  txModalType: 'credit',
  txPaymentMethod: 'Cash',
  pendingDeleteId: null,
  isLocked: false,
};

const els = {
  brandSubtitle: document.getElementById('brandSubtitle'),
  topbarActions: document.getElementById('topbarActions'),
  syncStatusPill: document.getElementById('syncStatusPill'),
  fileProtocolBanner: document.getElementById('fileProtocolBanner'),
  demoModeBanner: document.getElementById('demoModeBanner'),
  btnBannerConnectCloud: document.getElementById('btnBannerConnectCloud'),

  cloudSetupView: document.getElementById('cloudSetupView'),
  cloudSetupForm: document.getElementById('cloudSetupForm'),
  setupSupabaseUrl: document.getElementById('setupSupabaseUrl'),
  setupSupabaseKey: document.getElementById('setupSupabaseKey'),
  setupCurrency: document.getElementById('setupCurrency'),
  cloudSetupError: document.getElementById('cloudSetupError'),
  btnUsePrototypeMode: document.getElementById('btnUsePrototypeMode'),

  authView: document.getElementById('authView'),
  authTitle: document.getElementById('authTitle'),
  authForm: document.getElementById('authForm'),
  authEmail: document.getElementById('authEmail'),
  authPassword: document.getElementById('authPassword'),
  authError: document.getElementById('authError'),
  authSuccess: document.getElementById('authSuccess'),
  authSubmitBtn: document.getElementById('authSubmitBtn'),
  btnBackToCloudConfig: document.getElementById('btnBackToCloudConfig'),

  pinLockView: document.getElementById('pinLockView'),
  pinLockUserLabel: document.getElementById('pinLockUserLabel'),
  pinUnlockForm: document.getElementById('pinUnlockForm'),
  pinUnlockInput: document.getElementById('pinUnlockInput'),
  pinUnlockError: document.getElementById('pinUnlockError'),
  btnPinForgotSignOut: document.getElementById('btnPinForgotSignOut'),

  dashboardView: document.getElementById('dashboardView'),
  cityTabs: document.getElementById('cityTabs'),
  kpiCustomers: document.getElementById('kpiCustomers'),
  kpiScopeLabel: document.getElementById('kpiScopeLabel'),
  kpiOpening: document.getElementById('kpiOpening'),
  kpiDebit: document.getElementById('kpiDebit'),
  kpiCredit: document.getElementById('kpiCredit'),
  kpiBalance: document.getElementById('kpiBalance'),
  searchInput: document.getElementById('searchInput'),
  sortSelect: document.getElementById('sortSelect'),
  btnAddCustomer: document.getElementById('btnAddCustomer'),
  btnEmptyAdd: document.getElementById('btnEmptyAdd'),
  ledgerTableWrap: document.getElementById('ledgerTableWrap'),
  ledgerTableBody: document.getElementById('ledgerTableBody'),
  ledgerCards: document.getElementById('ledgerCards'),
  emptyState: document.getElementById('emptyState'),
  emptyStateDesc: document.getElementById('emptyStateDesc'),

  btnRefresh: document.getElementById('btnRefresh'),
  btnManageCities: document.getElementById('btnManageCities'),
  btnIdTemplate: document.getElementById('btnIdTemplate'),
  btnExportExcel: document.getElementById('btnExportExcel'),
  btnExportCsv: document.getElementById('btnExportCsv'),
  btnPinSettings: document.getElementById('btnPinSettings'),
  btnResetDemo: document.getElementById('btnResetDemo'),
  btnCloudSettings: document.getElementById('btnCloudSettings'),
  btnSignOut: document.getElementById('btnSignOut'),

  customerModal: document.getElementById('customerModal'),
  customerModalTitle: document.getElementById('customerModalTitle'),
  customerForm: document.getElementById('customerForm'),
  customerEditId: document.getElementById('customerEditId'),
  customerCityInput: document.getElementById('customerCityInput'),
  customerCodeInput: document.getElementById('customerCodeInput'),
  btnAutoCustomerCode: document.getElementById('btnAutoCustomerCode'),
  customerNameInput: document.getElementById('customerNameInput'),
  customerOpeningInput: document.getElementById('customerOpeningInput'),
  customerPhoneInput: document.getElementById('customerPhoneInput'),
  customerNotesInput: document.getElementById('customerNotesInput'),
  customerFormError: document.getElementById('customerFormError'),
  customerSaveBtn: document.getElementById('customerSaveBtn'),

  renameModal: document.getElementById('renameModal'),
  renameForm: document.getElementById('renameForm'),
  renameCustomerId: document.getElementById('renameCustomerId'),
  renameCurrentLabel: document.getElementById('renameCurrentLabel'),
  renameNewNameInput: document.getElementById('renameNewNameInput'),
  renameError: document.getElementById('renameError'),

  txModal: document.getElementById('txModal'),
  txForm: document.getElementById('txForm'),
  txCustomerId: document.getElementById('txCustomerId'),
  txCustomerBanner: document.getElementById('txCustomerBanner'),
  btnTypeCredit: document.getElementById('btnTypeCredit'),
  btnTypeDebit: document.getElementById('btnTypeDebit'),
  txAmountInput: document.getElementById('txAmountInput'),
  txPreviewAmount: document.getElementById('txPreviewAmount'),
  txDateInput: document.getElementById('txDateInput'),
  txMethodSlider: document.getElementById('txMethodSlider'),
  txFormError: document.getElementById('txFormError'),
  txSaveBtn: document.getElementById('txSaveBtn'),

  historyModal: document.getElementById('historyModal'),
  historyModalTitle: document.getElementById('historyModalTitle'),
  historyModalSubtitle: document.getElementById('historyModalSubtitle'),
  historySummary: document.getElementById('historySummary'),
  historyList: document.getElementById('historyList'),

  deleteModal: document.getElementById('deleteModal'),
  deleteConfirmText: document.getElementById('deleteConfirmText'),
  deleteError: document.getElementById('deleteError'),
  confirmDeleteBtn: document.getElementById('confirmDeleteBtn'),

  exportModal: document.getElementById('exportModal'),
  exportForm: document.getElementById('exportForm'),
  exportSelectAllCities: document.getElementById('exportSelectAllCities'),
  exportCityChecklist: document.getElementById('exportCityChecklist'),
  exportStartDate: document.getElementById('exportStartDate'),
  exportEndDate: document.getElementById('exportEndDate'),
  exportError: document.getElementById('exportError'),
  btnDownloadWeeklyCsv: document.getElementById('btnDownloadWeeklyCsv'),
  btnDownloadWeeklyExcel: document.getElementById('btnDownloadWeeklyExcel'),

  citiesModal: document.getElementById('citiesModal'),
  addCityForm: document.getElementById('addCityForm'),
  newCityNameInput: document.getElementById('newCityNameInput'),
  btnAddCitySubmit: document.getElementById('btnAddCitySubmit'),
  cityManageError: document.getElementById('cityManageError'),
  citiesManageList: document.getElementById('citiesManageList'),

  idTemplateModal: document.getElementById('idTemplateModal'),
  idTemplateForm: document.getElementById('idTemplateForm'),
  idTemplateInput: document.getElementById('idTemplateInput'),
  idTemplatePreview: document.getElementById('idTemplatePreview'),
  idTemplateError: document.getElementById('idTemplateError'),
  btnSaveIdTemplate: document.getElementById('btnSaveIdTemplate'),

  pinSetupModal: document.getElementById('pinSetupModal'),
  pinSetupForm: document.getElementById('pinSetupForm'),
  pinSetupInput: document.getElementById('pinSetupInput'),
  pinSetupError: document.getElementById('pinSetupError'),
  btnDisablePin: document.getElementById('btnDisablePin'),
  btnLockNow: document.getElementById('btnLockNow'),

  toast: document.getElementById('toast'),
};

function showToast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    els.toast.hidden = true;
  }, 3000);
}

function setSyncState(isSyncing, text = 'Cloud Synced') {
  els.syncStatusPill.textContent = text;
  els.syncStatusPill.classList.toggle('syncing', Boolean(isSyncing));
}

function getTodayIso() {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  const local = new Date(now.getTime() - offset * 60000);
  return local.toISOString().slice(0, 10);
}

function getCityNames() {
  const names = state.cities.map((c) => c.name).filter(Boolean);
  return names.length > 0 ? names : [...DEFAULT_CITIES];
}

function renderBrandSubtitle() {
  if (els.brandSubtitle) {
    els.brandSubtitle.textContent = getCityNames().join(' · ');
  }
}

function populateCityOptions() {
  const previous = els.customerCityInput.value;
  const cityNames = getCityNames();
  els.customerCityInput.replaceChildren();
  for (const city of cityNames) {
    const opt = document.createElement('option');
    opt.value = city;
    opt.textContent = city;
    els.customerCityInput.appendChild(opt);
  }
  if (previous && cityNames.includes(previous)) {
    els.customerCityInput.value = previous;
  }
}

function showView(viewName) {
  els.cloudSetupView.hidden = viewName !== 'setup';
  els.authView.hidden = viewName !== 'auth';
  els.pinLockView.hidden = viewName !== 'pin';
  els.dashboardView.hidden = viewName !== 'dashboard';
  els.topbarActions.hidden = viewName !== 'dashboard';
  els.demoModeBanner.hidden = !(viewName === 'dashboard' && state.mode === 'demo');
  els.btnResetDemo.hidden = state.mode !== 'demo';
  els.btnPinSettings.hidden = state.mode !== 'cloud';
  els.btnSignOut.hidden = state.mode !== 'cloud';
}

function openModal(modalEl) {
  modalEl.hidden = false;
}

function closeModal(modalEl) {
  modalEl.hidden = true;
}

function closeAllModals() {
  for (const m of [
    els.customerModal,
    els.renameModal,
    els.txModal,
    els.historyModal,
    els.deleteModal,
    els.exportModal,
    els.citiesModal,
    els.idTemplateModal,
    els.pinSetupModal,
  ]) {
    closeModal(m);
  }
}

function getSavedPin() {
  try {
    return localStorage.getItem(PIN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

async function bootstrap() {
  if (window.location.protocol === 'file:') {
    els.fileProtocolBanner.hidden = false;
  }

  populateCityOptions();
  bindEvents();

  state.config = getCloudConfig();
  if (!state.config.supabaseUrl || !state.config.supabaseAnonKey) {
    await enterDemoMode();
    return;
  }

  state.mode = 'cloud';
  await connectAndCheckSession();
}

async function enterDemoMode() {
  state.mode = 'demo';
  state.session = null;
  state.isLocked = false;
  showView('dashboard');
  await refreshLedger();
}

function prefillCloudSetupForm() {
  els.setupSupabaseUrl.value = state.config.supabaseUrl || '';
  els.setupSupabaseKey.value = state.config.supabaseAnonKey || '';
  els.setupCurrency.value = state.config.currencySymbol || '₹';
}

async function connectAndCheckSession() {
  try {
    await initSupabaseClient(state.config);
    const session = await getCurrentSession();
    state.session = session;

    if (!session) {
      showView('auth');
      return;
    }

    if (getSavedPin() && !state.isLocked) {
      // Unlock initially after fresh load or require PIN if already locked
      state.isLocked = true;
      els.pinLockUserLabel.textContent = session.user?.email || '';
      els.pinUnlockInput.value = '';
      showView('pin');
      return;
    }

    showView('dashboard');
    await refreshLedger();
  } catch (err) {
    showToast(err.message || 'Could not connect to Supabase.');
    prefillCloudSetupForm();
    showView('setup');
  }
}

async function refreshLedger() {
  if (state.mode === 'demo') {
    const demo = loadDemoStore();
    const cutoffDate = getRetentionCutoffDate(new Date(), RETENTION_DAYS);
    let prunedCount = 0;

    for (const cust of demo.customers) {
      const rollup = computeRetentionRollup(cust, demo.transactions, cutoffDate);
      if (rollup.expiredCount > 0) {
        cust.opening_balance = rollup.newOpeningBalance;
        prunedCount += rollup.expiredCount;
      }
    }
    if (prunedCount > 0) {
      demo.transactions = demo.transactions.filter((t) => String(t.tx_date || '') >= cutoffDate);
      saveDemoStore(demo);
    }

    state.cities = demo.cities || DEFAULT_CITIES.map((name, idx) => ({ id: `demo-city-${idx + 1}`, name, sort_order: idx }));
    state.idTemplate = demo.idTemplate || DEFAULT_ID_TEMPLATE;
    state.customers = demo.customers;
    state.transactions = demo.transactions;
    recomputeAndRender();
    setSyncState(false, 'Prototype Mode');
    if (prunedCount > 0) {
      showToast(`Cleaned up ${prunedCount} entry(s) older than 4 weeks.`);
    }
    return;
  }

  setSyncState(true, 'Syncing...');
  try {
    let prunedCount = 0;
    try {
      const pruneRes = await pruneOldTransactions(RETENTION_DAYS);
      prunedCount = Number(pruneRes?.deleted_transactions || 0);
    } catch {
      // Fallback handled below if RPC is not deployed yet
    }

    let { customers, transactions, cities, idTemplate } = await fetchAllLedgerData();

    // Client-side safety fallback if RPC was unavailable
    const cutoffDate = getRetentionCutoffDate(new Date(), RETENTION_DAYS);
    const hasExpired = transactions.some((t) => String(t.tx_date || '') < cutoffDate);
    if (hasExpired) {
      for (const cust of customers) {
        const rollup = computeRetentionRollup(cust, transactions, cutoffDate);
        if (rollup.expiredCount > 0) {
          await updateCustomerRecord(cust.id, {
            openingBalance: rollup.newOpeningBalance,
          });
          const expiredTxs = transactions.filter(
            (t) => t.customer_id === cust.id && String(t.tx_date || '') < cutoffDate,
          );
          for (const tx of expiredTxs) {
            await deleteTransactionRecord(tx.id);
            prunedCount += 1;
          }
        }
      }
      const reloaded = await fetchAllLedgerData();
      customers = reloaded.customers;
      transactions = reloaded.transactions;
      cities = reloaded.cities;
      idTemplate = reloaded.idTemplate;
    }

    // Seed default + existing customer cities into `cities` table on first use
    if (Array.isArray(cities) && cities.length === 0 && state.session?.user?.id) {
      const initialNames = [...DEFAULT_CITIES];
      for (const c of customers) {
        if (c.city && !initialNames.some((n) => n.toLowerCase() === c.city.toLowerCase())) {
          initialNames.push(c.city);
        }
      }
      try {
        cities = await seedUserCities(state.session.user.id, initialNames);
      } catch {
        cities = initialNames.map((name, idx) => ({ id: `local-${idx}`, name, sort_order: idx }));
      }
    }

    if (Array.isArray(cities) && cities.length > 0) {
      state.cities = cities;
    } else {
      state.cities = DEFAULT_CITIES.map((name, idx) => ({ id: `default-${idx}`, name, sort_order: idx }));
    }
    state.idTemplate = idTemplate || DEFAULT_ID_TEMPLATE;
    state.customers = customers;
    state.transactions = transactions;
    recomputeAndRender();
    setSyncState(false, 'Cloud Synced');
    if (prunedCount > 0) {
      showToast(
        `Cleaned up ${prunedCount} entry(s) older than 4 weeks (balances carried forward).`,
      );
    }
  } catch (err) {
    setSyncState(true, 'Sync Error');
    showToast(err.message || 'Failed to sync ledger data.');
  }
}

function recomputeAndRender() {
  state.ledgerCustomers = state.customers.map((c) =>
    computeCustomerLedger(c, state.transactions),
  );
  renderBrandSubtitle();
  populateCityOptions();
  renderCityTabs();
  renderSummary();
  renderCustomers();
}

function renderCityTabs() {
  const cityNames = getCityNames();
  if (state.activeCity !== 'All' && !cityNames.includes(state.activeCity)) {
    state.activeCity = 'All';
  }
  const summaries = computeCitySummaries(state.ledgerCustomers, cityNames);
  els.cityTabs.replaceChildren();

  const tabs = [
    { key: 'All', label: 'All Cities', count: summaries.all.customerCount },
    ...cityNames.map((city) => ({
      key: city,
      label: city,
      count: summaries.byCity[city]?.customerCount || 0,
    })),
  ];

  for (const tab of tabs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `city-tab${state.activeCity === tab.key ? ' active' : ''}`;
    btn.textContent = tab.label;

    const badge = document.createElement('span');
    badge.className = 'city-count';
    badge.textContent = String(tab.count);
    btn.appendChild(badge);

    btn.addEventListener('click', () => {
      state.activeCity = tab.key;
      renderCityTabs();
      renderSummary();
      renderCustomers();
    });

    els.cityTabs.appendChild(btn);
  }
}

function renderSummary() {
  const cityNames = getCityNames();
  const summaries = computeCitySummaries(state.ledgerCustomers, cityNames);
  const bucket =
    state.activeCity === 'All'
      ? summaries.all
      : summaries.byCity[state.activeCity] || summaries.all;

  const cur = state.config.currencySymbol;
  els.kpiCustomers.textContent = String(bucket.customerCount);
  els.kpiScopeLabel.textContent =
    state.activeCity === 'All' ? `All ${cityNames.length} Cities` : state.activeCity;
  els.kpiOpening.textContent = formatMoney(bucket.openingTotal, cur);
  els.kpiDebit.textContent = formatMoney(bucket.debitTotal, cur);
  els.kpiCredit.textContent = formatMoney(bucket.creditTotal, cur);
  els.kpiBalance.textContent = formatMoney(bucket.balanceTotal, cur);
}

function renderCustomers() {
  const visible = filterAndSortCustomers(state.ledgerCustomers, {
    city: state.activeCity,
    query: state.searchQuery,
    sortBy: state.sortBy,
  });

  const cur = state.config.currencySymbol;
  els.ledgerTableBody.replaceChildren();
  els.ledgerCards.replaceChildren();

  if (visible.length === 0) {
    els.ledgerTableWrap.hidden = true;
    els.ledgerCards.hidden = true;
    els.emptyState.hidden = false;
    els.emptyStateDesc.textContent = state.searchQuery
      ? 'No customer matches your search query.'
      : `No customers yet in ${state.activeCity === 'All' ? 'any city' : state.activeCity}. Click "+ Add Customer" to add one.`;
    return;
  }

  els.emptyState.hidden = true;
  els.ledgerTableWrap.hidden = false;
  els.ledgerCards.hidden = false;

  for (const cust of visible) {
    els.ledgerTableBody.appendChild(buildTableRow(cust, cur));
    els.ledgerCards.appendChild(buildMobileCard(cust, cur));
  }
}

function buildTableRow(cust, cur) {
  const tr = document.createElement('tr');

  // Customer ID
  const tdId = document.createElement('td');
  const idBadge = document.createElement('span');
  idBadge.className = 'id-badge';
  idBadge.textContent = cust.customer_code || '—';
  tdId.appendChild(idBadge);
  tr.appendChild(tdId);

  // Name + phone/notes
  const tdName = document.createElement('td');
  const nameDiv = document.createElement('div');
  nameDiv.className = 'cust-name-main';
  nameDiv.textContent = cust.name;
  tdName.appendChild(nameDiv);
  if (cust.phone || cust.notes) {
    const meta = document.createElement('div');
    meta.className = 'cust-meta';
    meta.textContent = [cust.phone, cust.notes].filter(Boolean).join(' · ');
    tdName.appendChild(meta);
  }
  tr.appendChild(tdName);

  // City
  const tdCity = document.createElement('td');
  const pill = document.createElement('span');
  pill.className = 'city-pill';
  pill.textContent = cust.city;
  tdCity.appendChild(pill);
  tr.appendChild(tdCity);

  // Opening
  const tdOpen = document.createElement('td');
  tdOpen.className = 'num';
  tdOpen.textContent = formatMoney(cust.openingBalance, cur);
  tr.appendChild(tdOpen);

  // Debit
  const tdDebit = document.createElement('td');
  tdDebit.className = 'num val-debit';
  tdDebit.textContent = formatMoney(cust.debitTotal, cur);
  tr.appendChild(tdDebit);

  // Credit
  const tdCredit = document.createElement('td');
  tdCredit.className = 'num val-credit';
  tdCredit.textContent = formatMoney(cust.creditTotal, cur);
  tr.appendChild(tdCredit);

  // Updated Balance
  const tdBal = document.createElement('td');
  tdBal.className = `num val-balance ${
    cust.currentBalance > 0 ? 'positive' : cust.currentBalance < 0 ? 'negative' : ''
  }`;
  tdBal.textContent = formatMoney(cust.currentBalance, cur);
  tr.appendChild(tdBal);

  // Actions
  const tdAct = document.createElement('td');
  const actWrap = document.createElement('div');
  actWrap.className = 'row-actions';
  actWrap.append(
    makeActionBtn('+ Credit', 'btn btn-xs btn-credit', () => openTxModal(cust.id, 'credit')),
    makeActionBtn('+ Debit', 'btn btn-xs btn-debit', () => openTxModal(cust.id, 'debit')),
    makeActionBtn('History', 'btn btn-xs btn-ghost', () => openHistoryModal(cust.id)),
    makeActionBtn('Rename', 'btn btn-xs btn-outline', () => openRenameModal(cust.id)),
    makeActionBtn('Edit', 'btn btn-xs btn-outline', () => openCustomerModal(cust.id)),
    makeActionBtn('Remove', 'btn btn-xs btn-danger-soft', () => openDeleteModal(cust.id)),
  );
  tdAct.appendChild(actWrap);
  tr.appendChild(tdAct);

  return tr;
}

function buildMobileCard(cust, cur) {
  const card = document.createElement('article');
  card.className = 'cust-card';

  const head = document.createElement('div');
  head.className = 'cust-card-head';

  const titleWrap = document.createElement('div');
  const title = document.createElement('div');
  title.className = 'cust-name-main';
  if (cust.customer_code) {
    const idBadge = document.createElement('span');
    idBadge.className = 'id-badge';
    idBadge.style.marginRight = '8px';
    idBadge.textContent = cust.customer_code;
    title.appendChild(idBadge);
  }
  const nameSpan = document.createElement('span');
  nameSpan.textContent = cust.name;
  title.appendChild(nameSpan);
  titleWrap.appendChild(title);
  if (cust.phone || cust.notes) {
    const meta = document.createElement('div');
    meta.className = 'cust-meta';
    meta.textContent = [cust.phone, cust.notes].filter(Boolean).join(' · ');
    titleWrap.appendChild(meta);
  }

  const cityPill = document.createElement('span');
  cityPill.className = 'city-pill';
  cityPill.textContent = cust.city;
  head.append(titleWrap, cityPill);

  const metrics = document.createElement('div');
  metrics.className = 'cust-card-metrics';
  metrics.append(
    makeMetricItem('Opening', formatMoney(cust.openingBalance, cur)),
    makeMetricItem('Updated Balance', formatMoney(cust.currentBalance, cur), 'val-balance positive'),
    makeMetricItem('Debit (+)', formatMoney(cust.debitTotal, cur), 'val-debit'),
    makeMetricItem('Credit (-)', formatMoney(cust.creditTotal, cur), 'val-credit'),
  );

  const primaryActions = document.createElement('div');
  primaryActions.className = 'cust-card-actions';
  primaryActions.append(
    makeActionBtn('+ Credit (Paid)', 'btn btn-sm btn-credit', () => openTxModal(cust.id, 'credit')),
    makeActionBtn('+ Debit (Due)', 'btn btn-sm btn-debit', () => openTxModal(cust.id, 'debit')),
  );

  const secondaryActions = document.createElement('div');
  secondaryActions.className = 'cust-card-secondary';
  secondaryActions.append(
    makeActionBtn('History', 'btn btn-xs btn-ghost', () => openHistoryModal(cust.id)),
    makeActionBtn('Rename', 'btn btn-xs btn-outline', () => openRenameModal(cust.id)),
    makeActionBtn('Edit', 'btn btn-xs btn-outline', () => openCustomerModal(cust.id)),
    makeActionBtn('Remove', 'btn btn-xs btn-danger-soft', () => openDeleteModal(cust.id)),
  );

  card.append(head, metrics, primaryActions, secondaryActions);
  return card;
}

function makeMetricItem(label, valueText, extraClass = '') {
  const wrap = document.createElement('div');
  wrap.className = 'metric-item';
  const span = document.createElement('span');
  span.textContent = label;
  const strong = document.createElement('strong');
  if (extraClass) strong.className = extraClass;
  strong.textContent = valueText;
  wrap.append(span, strong);
  return wrap;
}

function makeActionBtn(label, className, onClick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = className;
  btn.textContent = label;
  btn.addEventListener('click', onClick);
  return btn;
}

function getCustomerById(customerId) {
  return state.ledgerCustomers.find((c) => c.id === customerId) || null;
}

// --- Modals ---
function openCustomerModal(customerId = null) {
  els.customerFormError.hidden = true;
  const cityNames = getCityNames();
  if (customerId) {
    const cust = getCustomerById(customerId);
    if (!cust) return;
    els.customerModalTitle.textContent = 'Edit Customer';
    els.customerSaveBtn.textContent = 'Update Customer';
    els.customerEditId.value = cust.id;
    els.customerCityInput.value = cust.city;
    els.customerCodeInput.value =
      cust.customer_code ||
      generateNextCustomerId(state.idTemplate, cust.city, state.customers, cust.id);
    els.customerNameInput.value = cust.name;
    els.customerOpeningInput.value = String(cust.openingBalance);
    els.customerPhoneInput.value = cust.phone || '';
    els.customerNotesInput.value = cust.notes || '';
  } else {
    const defaultCity = state.activeCity === 'All' ? cityNames[0] : state.activeCity;
    els.customerModalTitle.textContent = 'Add New Customer';
    els.customerSaveBtn.textContent = 'Add Customer';
    els.customerEditId.value = '';
    els.customerCityInput.value = defaultCity;
    els.customerCodeInput.value = generateNextCustomerId(
      state.idTemplate,
      defaultCity,
      state.customers,
    );
    els.customerNameInput.value = '';
    els.customerOpeningInput.value = '0';
    els.customerPhoneInput.value = '';
    els.customerNotesInput.value = '';
  }
  openModal(els.customerModal);
  els.customerNameInput.focus();
}

function openRenameModal(customerId) {
  const cust = getCustomerById(customerId);
  if (!cust) return;
  els.renameError.hidden = true;
  els.renameCustomerId.value = cust.id;
  els.renameCurrentLabel.textContent = `City: ${cust.city} · Current name: ${cust.name}`;
  els.renameNewNameInput.value = cust.name;
  openModal(els.renameModal);
  els.renameNewNameInput.focus();
  els.renameNewNameInput.select();
}

function openTxModal(customerId, initialType = 'credit') {
  const cust = getCustomerById(customerId);
  if (!cust) return;
  els.txFormError.hidden = true;
  els.txCustomerId.value = cust.id;
  els.txAmountInput.value = '';
  els.txDateInput.value = getTodayIso();
  setTxPaymentMethod('Cash');

  const cur = state.config.currencySymbol;
  els.txCustomerBanner.replaceChildren();
  const left = document.createElement('strong');
  left.textContent = `${cust.name} (${cust.city})`;
  const right = document.createElement('span');
  right.textContent = `Current Bal: ${formatMoney(cust.currentBalance, cur)}`;
  els.txCustomerBanner.append(left, right);

  setTxModalType(initialType);
  openModal(els.txModal);
  els.txAmountInput.focus();
}

function setTxModalType(type) {
  state.txModalType = type;
  els.btnTypeCredit.classList.toggle('active-credit', type === 'credit');
  els.btnTypeDebit.classList.toggle('active-debit', type === 'debit');
  updateTxPreview();
}

const PAYMENT_METHODS = ['Cash', 'UPI', 'Card'];

function setTxPaymentMethod(method) {
  const idx = PAYMENT_METHODS.indexOf(method);
  const safeIdx = idx >= 0 ? idx : 0;
  const safeMethod = PAYMENT_METHODS[safeIdx];
  state.txPaymentMethod = safeMethod;
  if (!els.txMethodSlider) return;
  els.txMethodSlider.style.setProperty('--idx', String(safeIdx));
  els.txMethodSlider.querySelectorAll('[data-pay-method]').forEach((btn) => {
    const isMatch = btn.getAttribute('data-pay-method') === safeMethod;
    btn.classList.toggle('active', isMatch);
    btn.setAttribute('aria-checked', isMatch ? 'true' : 'false');
  });
}

function updateTxPreview() {
  const cust = getCustomerById(els.txCustomerId.value);
  if (!cust) return;
  const rawAmt = Number(els.txAmountInput.value || 0);
  const delta = Number.isFinite(rawAmt) && rawAmt > 0 ? roundMoney(rawAmt) : 0;
  const nextBal =
    state.txModalType === 'debit'
      ? roundMoney(cust.currentBalance + delta)
      : roundMoney(cust.currentBalance - delta);
  els.txPreviewAmount.textContent = formatMoney(nextBal, state.config.currencySymbol);
}

function openHistoryModal(customerId) {
  const cust = getCustomerById(customerId);
  if (!cust) return;
  const cur = state.config.currencySymbol;

  els.historyModalTitle.textContent = cust.customer_code
    ? `[${cust.customer_code}] ${cust.name}`
    : cust.name;
  els.historyModalSubtitle.textContent = `${cust.city}${cust.phone ? ` · ${cust.phone}` : ''}`;

  els.historySummary.replaceChildren(
    makeHistoryStat('Opening', formatMoney(cust.openingBalance, cur)),
    makeHistoryStat('Debit (+)', formatMoney(cust.debitTotal, cur)),
    makeHistoryStat('Credit (-)', formatMoney(cust.creditTotal, cur)),
    makeHistoryStat('Balance', formatMoney(cust.currentBalance, cur)),
  );

  els.historyList.replaceChildren();
  if (cust.transactions.length === 0) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'No debit or credit entries recorded yet for this customer.';
    els.historyList.appendChild(p);
  } else {
    for (const tx of cust.transactions) {
      const row = document.createElement('div');
      row.className = 'history-row';

      const left = document.createElement('div');
      left.className = 'history-row-left';
      const badge = document.createElement('span');
      badge.className = `history-badge ${tx.type}`;
      badge.textContent = tx.type === 'debit' ? 'Debit (+)' : 'Credit (-)';
      const meta = document.createElement('span');
      meta.className = 'cust-meta';
      meta.textContent = `${tx.tx_date}${tx.note ? ` · ${tx.note}` : ''}`;
      left.append(badge, meta);

      const right = document.createElement('div');
      right.className = 'history-row-right';
      const amt = document.createElement('strong');
      amt.className = tx.type === 'debit' ? 'val-debit' : 'val-credit';
      amt.textContent = `${tx.type === 'debit' ? '+' : '-'}${formatMoney(tx.amount, cur)}`;
      const delBtn = makeActionBtn('Delete', 'btn btn-xs btn-danger-soft', async () => {
        await handleDeleteTransaction(tx.id, cust.id);
      });
      right.append(amt, delBtn);

      row.append(left, right);
      els.historyList.appendChild(row);
    }
  }

  openModal(els.historyModal);
}

function makeHistoryStat(label, value) {
  const div = document.createElement('div');
  div.className = 'history-stat';
  const span = document.createElement('span');
  span.textContent = label;
  const strong = document.createElement('strong');
  strong.textContent = value;
  div.append(span, strong);
  return div;
}

function openDeleteModal(customerId) {
  const cust = getCustomerById(customerId);
  if (!cust) return;
  state.pendingDeleteId = cust.id;
  els.deleteError.hidden = true;
  els.deleteConfirmText.textContent = `Remove "${cust.name}" (${cust.city}) with updated balance ${formatMoney(
    cust.currentBalance,
    state.config.currencySymbol,
  )}? This also removes their payment history.`;
  openModal(els.deleteModal);
}

function makeLocalId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function saveCurrentDemoState() {
  saveDemoStore({
    cities: state.cities,
    idTemplate: state.idTemplate,
    customers: state.customers,
    transactions: state.transactions,
  });
}

async function persistCreateCustomer({ city, customerCode, name, openingBalance, phone, notes }) {
  if (state.mode === 'demo') {
    const nowIso = new Date().toISOString();
    const record = {
      id: makeLocalId('demo-c'),
      city,
      customer_code: customerCode,
      name,
      opening_balance: openingBalance,
      phone: phone || '',
      notes: notes || '',
      created_at: nowIso,
      updated_at: nowIso,
    };
    state.customers.push(record);
    saveCurrentDemoState();
    return record;
  }
  const created = await createCustomerRecord({
    userId: state.session.user.id,
    city,
    customerCode,
    name,
    openingBalance,
    phone,
    notes,
  });
  state.customers.push(created);
  return created;
}

async function persistUpdateCustomer(customerId, updates) {
  if (state.mode === 'demo') {
    let updatedRecord = null;
    const nowIso = new Date().toISOString();
    state.customers = state.customers.map((c) => {
      if (c.id !== customerId) return c;
      updatedRecord = {
        ...c,
        ...(updates.name !== undefined ? { name: updates.name } : {}),
        ...(updates.city !== undefined ? { city: updates.city } : {}),
        ...(updates.customerCode !== undefined ? { customer_code: updates.customerCode } : {}),
        ...(updates.openingBalance !== undefined
          ? { opening_balance: updates.openingBalance }
          : {}),
        ...(updates.phone !== undefined ? { phone: updates.phone } : {}),
        ...(updates.notes !== undefined ? { notes: updates.notes } : {}),
        updated_at: nowIso,
      };
      return updatedRecord;
    });
    saveCurrentDemoState();
    return updatedRecord;
  }
  const updated = await updateCustomerRecord(customerId, updates);
  state.customers = state.customers.map((c) => (c.id === customerId ? updated : c));
  return updated;
}

async function persistDeleteCustomer(customerId) {
  if (state.mode === 'cloud') {
    await deleteCustomerRecord(customerId);
  }
  state.customers = state.customers.filter((c) => c.id !== customerId);
  state.transactions = state.transactions.filter((t) => t.customer_id !== customerId);
  if (state.mode === 'demo') saveCurrentDemoState();
}

async function persistCreateTransaction({ customerId, type, amount, note, txDate }) {
  if (state.mode === 'demo') {
    const record = {
      id: makeLocalId('demo-t'),
      customer_id: customerId,
      type,
      amount,
      note: note || '',
      tx_date: txDate,
      created_at: new Date().toISOString(),
    };
    state.transactions.unshift(record);
    saveCurrentDemoState();
    return record;
  }
  const tx = await createTransactionRecord({
    userId: state.session.user.id,
    customerId,
    type,
    amount,
    note,
    txDate,
  });
  state.transactions.unshift(tx);
  return tx;
}

async function handleDeleteTransaction(txId, customerId) {
  try {
    setSyncState(true, 'Updating...');
    if (state.mode === 'cloud') {
      await deleteTransactionRecord(txId);
    }
    state.transactions = state.transactions.filter((t) => t.id !== txId);
    if (state.mode === 'demo') saveCurrentDemoState();
    recomputeAndRender();
    setSyncState(false, state.mode === 'demo' ? 'Prototype Mode' : 'Cloud Synced');
    openHistoryModal(customerId);
    showToast('Transaction deleted and balance updated.');
  } catch (err) {
    setSyncState(true, 'Sync Error');
    showToast(err.message || 'Could not delete transaction.');
  }
}

function openExportModal(preferFormat = 'excel') {
  els.exportError.hidden = true;
  applyExportPreset('last7');
  renderExportCityChecklist();

  const isCsv = preferFormat === 'csv';
  els.btnDownloadWeeklyCsv.classList.toggle('btn-primary', isCsv);
  els.btnDownloadWeeklyCsv.classList.toggle('btn-outline', !isCsv);
  els.btnDownloadWeeklyExcel.classList.toggle('btn-primary', !isCsv);
  els.btnDownloadWeeklyExcel.classList.toggle('btn-outline', isCsv);

  openModal(els.exportModal);
}

function renderExportCityChecklist() {
  const cities = getCityNames();
  const selectAllByDefault =
    state.activeCity === 'All' || !cities.includes(state.activeCity);

  els.exportCityChecklist.replaceChildren();
  for (const city of cities) {
    const label = document.createElement('label');
    label.className = 'export-city-chip';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = city;
    checkbox.checked = selectAllByDefault || city === state.activeCity;
    checkbox.addEventListener('change', syncExportSelectAllState);

    const text = document.createElement('span');
    text.textContent = city;

    label.append(checkbox, text);
    els.exportCityChecklist.appendChild(label);
  }
  syncExportSelectAllState();
}

function syncExportSelectAllState() {
  const boxes = Array.from(
    els.exportCityChecklist.querySelectorAll('input[type="checkbox"]'),
  );
  const checkedCount = boxes.filter((b) => b.checked).length;
  els.exportSelectAllCities.checked = boxes.length > 0 && checkedCount === boxes.length;
  els.exportSelectAllCities.indeterminate =
    checkedCount > 0 && checkedCount < boxes.length;
}

function applyExportPreset(preset) {
  const { startDate, endDate } = getWeekRange(preset, getTodayIso());
  els.exportStartDate.value = startDate;
  els.exportEndDate.value = endDate;
  els.exportModal.querySelectorAll('[data-week-preset]').forEach((btn) => {
    btn.classList.toggle('active-preset', btn.getAttribute('data-week-preset') === preset);
  });
}

function getValidatedExportOptions() {
  els.exportError.hidden = true;
  const startDate = els.exportStartDate.value;
  const endDate = els.exportEndDate.value;
  const boxes = Array.from(
    els.exportCityChecklist.querySelectorAll('input[type="checkbox"]'),
  );
  const selectedCities = boxes.filter((b) => b.checked).map((b) => b.value);

  if (selectedCities.length === 0) {
    els.exportError.textContent = 'Please select at least one city to export.';
    els.exportError.hidden = false;
    return null;
  }
  if (!startDate || !endDate) {
    els.exportError.textContent = 'Please select both start and end dates.';
    els.exportError.hidden = false;
    return null;
  }
  if (endDate < startDate) {
    els.exportError.textContent = 'End Date must be on or after Start Date.';
    els.exportError.hidden = false;
    return null;
  }
  const allSelected = boxes.length > 0 && selectedCities.length === boxes.length;
  const hasScopedCustomers = allSelected
    ? state.ledgerCustomers.length > 0
    : state.ledgerCustomers.some((c) => selectedCities.includes(c.city));
  if (!hasScopedCustomers) {
    els.exportError.textContent = 'No customer data found in the selected city(s).';
    els.exportError.hidden = false;
    return null;
  }
  return { startDate, endDate, selectedCities, allSelected };
}

async function handleExportWeeklyExcel() {
  const opts = getValidatedExportOptions();
  if (!opts) return;

  const { startDate, endDate, selectedCities, allSelected } = opts;
  const sheetsData = buildWeeklyExcelSheetData(
    state.ledgerCustomers,
    { startDate, endDate },
    selectedCities,
    { includeAllCustomerCities: allSelected },
  );
  const fileBase = `collection-report-${startDate}-to-${endDate}`;

  try {
    const XLSX = await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm');
    const wb = XLSX.utils.book_new();
    for (const [sheetName, rows] of Object.entries(sheetsData)) {
      const ws = XLSX.utils.aoa_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
    }
    XLSX.writeFile(wb, `${fileBase}.xlsx`);
    closeModal(els.exportModal);
    showToast('Excel (.xlsx) downloaded.');
  } catch {
    const xml = exportSheetsToExcelXml(sheetsData);
    const blob = new Blob([xml], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileBase}.xls`;
    a.click();
    URL.revokeObjectURL(url);
    closeModal(els.exportModal);
    showToast('Excel (.xls) downloaded.');
  }
}

function handleExportWeeklyCsv() {
  const opts = getValidatedExportOptions();
  if (!opts) return;

  const { startDate, endDate, selectedCities, allSelected } = opts;
  const csv = exportWeeklyToCsv(
    state.ledgerCustomers,
    { startDate, endDate },
    selectedCities,
    { includeAllCustomerCities: allSelected },
  );
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `collection-report-${startDate}-to-${endDate}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  closeModal(els.exportModal);
  showToast('CSV downloaded.');
}

function openCitiesModal() {
  els.cityManageError.hidden = true;
  els.newCityNameInput.value = '';
  renderCitiesManageList();
  openModal(els.citiesModal);
  els.newCityNameInput.focus();
}

function renderCitiesManageList() {
  els.citiesManageList.replaceChildren();
  for (const cityObj of state.cities) {
    const row = document.createElement('div');
    row.className = 'city-manage-row';

    const input = document.createElement('input');
    input.type = 'text';
    input.value = cityObj.name;
    input.setAttribute('aria-label', `Rename ${cityObj.name}`);

    const saveBtn = makeActionBtn('Rename', 'btn btn-xs btn-outline', async () => {
      els.cityManageError.hidden = true;
      const check = validateCityName(input.value, state.cities, cityObj.id);
      if (!check.valid) {
        els.cityManageError.textContent = check.error;
        els.cityManageError.hidden = false;
        return;
      }
      if (check.name === cityObj.name) return;

      saveBtn.disabled = true;
      setSyncState(true, 'Renaming...');
      try {
        const oldName = cityObj.name;
        if (state.mode === 'demo') {
          state.cities = state.cities.map((c) =>
            c.id === cityObj.id ? { ...c, name: check.name } : c,
          );
          state.customers = state.customers.map((cust) =>
            cust.city === oldName ? { ...cust, city: check.name } : cust,
          );
          saveCurrentDemoState();
        } else {
          await renameCityRecord(cityObj.id, check.name);
          state.cities = state.cities.map((c) =>
            c.id === cityObj.id ? { ...c, name: check.name } : c,
          );
          state.customers = state.customers.map((cust) =>
            cust.city === oldName ? { ...cust, city: check.name } : cust,
          );
        }
        if (state.activeCity === oldName) {
          state.activeCity = check.name;
        }
        recomputeAndRender();
        renderCitiesManageList();
        setSyncState(false, state.mode === 'demo' ? 'Prototype Mode' : 'Cloud Synced');
        showToast(`Renamed "${oldName}" to "${check.name}".`);
      } catch (err) {
        setSyncState(true, 'Sync Error');
        els.cityManageError.textContent = err.message || 'Could not rename city.';
        els.cityManageError.hidden = false;
      } finally {
        saveBtn.disabled = false;
      }
    });

    const removeBtn = makeActionBtn('Remove', 'btn btn-xs btn-danger-soft', async () => {
      els.cityManageError.hidden = true;
      const check = validateCityRemoval(cityObj.name, state.cities, state.customers);
      if (!check.valid) {
        els.cityManageError.textContent = check.error;
        els.cityManageError.hidden = false;
        return;
      }

      saveBtn.disabled = true;
      removeBtn.disabled = true;
      setSyncState(true, 'Removing...');
      try {
        if (state.mode === 'demo') {
          state.cities = state.cities.filter((c) => c.id !== cityObj.id);
          saveCurrentDemoState();
        } else {
          await deleteCityRecord(cityObj.id);
          state.cities = state.cities.filter((c) => c.id !== cityObj.id);
        }
        if (state.activeCity === cityObj.name) {
          state.activeCity = 'All';
        }
        recomputeAndRender();
        renderCitiesManageList();
        setSyncState(false, state.mode === 'demo' ? 'Prototype Mode' : 'Cloud Synced');
        showToast(`Removed city "${cityObj.name}".`);
      } catch (err) {
        setSyncState(true, 'Sync Error');
        els.cityManageError.textContent = err.message || 'Could not remove city.';
        els.cityManageError.hidden = false;
      } finally {
        saveBtn.disabled = false;
        removeBtn.disabled = false;
      }
    });

    row.append(input, saveBtn, removeBtn);
    els.citiesManageList.appendChild(row);
  }
}

function openIdTemplateModal() {
  els.idTemplateError.hidden = true;
  els.idTemplateInput.value = state.idTemplate || DEFAULT_ID_TEMPLATE;
  updateIdTemplatePreview();
  openModal(els.idTemplateModal);
  els.idTemplateInput.focus();
}

function updateIdTemplatePreview() {
  const raw = els.idTemplateInput.value.trim().toUpperCase();
  const check = validateCustomerIdTemplate(raw);
  const city = state.activeCity === 'All' ? getCityNames()[0] : state.activeCity;
  if (!check.valid) {
    els.idTemplatePreview.textContent = 'Invalid template';
    return;
  }
  const sample = generateNextCustomerId(check.template, city, state.customers);
  els.idTemplatePreview.textContent = sample || 'All IDs in template used';
}

// --- Event Listeners ---
function bindEvents() {
  // Close modals
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-close-modal');
      const modal = document.getElementById(id);
      if (modal) closeModal(modal);
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal(backdrop);
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAllModals();
  });

  // Cloud Setup Form
  els.cloudSetupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.cloudSetupError.hidden = true;
    const supabaseUrl = els.setupSupabaseUrl.value.trim();
    const supabaseAnonKey = els.setupSupabaseKey.value.trim();
    const currencySymbol = els.setupCurrency.value.trim() || '₹';

    if (!supabaseUrl.startsWith('https://')) {
      els.cloudSetupError.textContent = 'Supabase URL must start with https://';
      els.cloudSetupError.hidden = false;
      return;
    }

    saveCloudConfig({ supabaseUrl, supabaseAnonKey, currencySymbol });
    state.config = getCloudConfig();
    state.mode = 'cloud';
    await connectAndCheckSession();
  });

  els.btnUsePrototypeMode.addEventListener('click', async () => {
    await enterDemoMode();
  });

  els.btnBannerConnectCloud.addEventListener('click', () => {
    prefillCloudSetupForm();
    showView('setup');
  });

  els.btnResetDemo.addEventListener('click', async () => {
    resetDemoStore();
    await refreshLedger();
    showToast('Prototype sample data reset.');
  });

  // Auth Tabs
  document.querySelectorAll('[data-auth-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.authMode = btn.getAttribute('data-auth-mode');
      document.querySelectorAll('[data-auth-mode]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      const isSignUp = state.authMode === 'signup';
      els.authTitle.textContent = isSignUp ? 'Create Ledger Account' : 'Sign In to Your Ledger';
      els.authSubmitBtn.textContent = isSignUp ? 'Create Account' : 'Sign In';
      els.authError.hidden = true;
      els.authSuccess.hidden = true;
    });
  });

  // Auth Form
  els.authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.authError.hidden = true;
    els.authSuccess.hidden = true;
    els.authSubmitBtn.disabled = true;

    const email = els.authEmail.value.trim();
    const password = els.authPassword.value;

    try {
      if (state.authMode === 'signup') {
        const res = await signUpWithEmail(email, password);
        if (res.session) {
          state.session = res.session;
          state.isLocked = false;
          showView('dashboard');
          await refreshLedger();
        } else {
          els.authSuccess.textContent =
            'Account created! Check your email to confirm, then sign in.';
          els.authSuccess.hidden = false;
        }
      } else {
        const res = await signInWithEmail(email, password);
        state.session = res.session;
        state.isLocked = false;
        showView('dashboard');
        await refreshLedger();
      }
    } catch (err) {
      els.authError.textContent = err.message || 'Authentication failed.';
      els.authError.hidden = false;
    } finally {
      els.authSubmitBtn.disabled = false;
    }
  });

  els.btnBackToCloudConfig.addEventListener('click', () => {
    prefillCloudSetupForm();
    showView('setup');
  });

  // PIN Lock
  els.pinUnlockForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.pinUnlockError.hidden = true;
    if (els.pinUnlockInput.value === getSavedPin()) {
      state.isLocked = false;
      showView('dashboard');
      await refreshLedger();
    } else {
      els.pinUnlockError.textContent = 'Incorrect PIN.';
      els.pinUnlockError.hidden = false;
    }
  });

  els.btnPinForgotSignOut.addEventListener('click', async () => {
    localStorage.removeItem(PIN_STORAGE_KEY);
    await signOutUser();
    state.session = null;
    showView('auth');
  });

  els.btnPinSettings.addEventListener('click', () => {
    els.pinSetupError.hidden = true;
    const existing = getSavedPin();
    els.pinSetupInput.value = '';
    els.btnDisablePin.hidden = !existing;
    els.btnLockNow.hidden = !existing;
    openModal(els.pinSetupModal);
  });

  els.pinSetupForm.addEventListener('submit', (e) => {
    e.preventDefault();
    els.pinSetupError.hidden = true;
    const pin = els.pinSetupInput.value.trim();
    if (!/^\d{4}$/.test(pin)) {
      els.pinSetupError.textContent = 'PIN must be exactly 4 digits.';
      els.pinSetupError.hidden = false;
      return;
    }
    localStorage.setItem(PIN_STORAGE_KEY, pin);
    closeModal(els.pinSetupModal);
    showToast('4-digit quick lock PIN saved on this device.');
  });

  els.btnDisablePin.addEventListener('click', () => {
    localStorage.removeItem(PIN_STORAGE_KEY);
    closeModal(els.pinSetupModal);
    showToast('Quick lock PIN removed.');
  });

  els.btnLockNow.addEventListener('click', () => {
    closeModal(els.pinSetupModal);
    state.isLocked = true;
    els.pinLockUserLabel.textContent = state.session?.user?.email || '';
    els.pinUnlockInput.value = '';
    showView('pin');
  });

  // Topbar actions
  els.btnRefresh.addEventListener('click', () => refreshLedger());
  els.btnManageCities.addEventListener('click', () => openCitiesModal());
  els.btnIdTemplate.addEventListener('click', () => openIdTemplateModal());
  els.btnExportExcel.addEventListener('click', () => openExportModal('excel'));
  els.btnExportCsv.addEventListener('click', () => openExportModal('csv'));

  // Manage Cities Modal
  els.addCityForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.cityManageError.hidden = true;
    const check = validateCityName(els.newCityNameInput.value, state.cities);
    if (!check.valid) {
      els.cityManageError.textContent = check.error;
      els.cityManageError.hidden = false;
      return;
    }
    els.btnAddCitySubmit.disabled = true;
    setSyncState(true, 'Adding City...');
    try {
      let created;
      if (state.mode === 'demo') {
        created = {
          id: makeLocalId('demo-city'),
          name: check.name,
          sort_order: state.cities.length,
        };
        state.cities.push(created);
        saveCurrentDemoState();
      } else {
        created = await createCityRecord({
          userId: state.session.user.id,
          name: check.name,
          sortOrder: state.cities.length,
        });
        state.cities.push(created);
      }
      els.newCityNameInput.value = '';
      recomputeAndRender();
      renderCitiesManageList();
      setSyncState(false, state.mode === 'demo' ? 'Prototype Mode' : 'Cloud Synced');
      showToast(`Added city "${created.name}".`);
    } catch (err) {
      setSyncState(true, 'Sync Error');
      els.cityManageError.textContent = err.message || 'Could not add city.';
      els.cityManageError.hidden = false;
    } finally {
      els.btnAddCitySubmit.disabled = false;
    }
  });

  // Customer ID Template Modal
  els.idTemplateInput.addEventListener('input', () => {
    els.idTemplateInput.value = els.idTemplateInput.value.toUpperCase();
    updateIdTemplatePreview();
  });

  els.idTemplateModal.querySelectorAll('[data-tpl-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      els.idTemplateInput.value = btn.getAttribute('data-tpl-preset');
      updateIdTemplatePreview();
    });
  });

  els.idTemplateForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.idTemplateError.hidden = true;
    const check = validateCustomerIdTemplate(els.idTemplateInput.value);
    if (!check.valid) {
      els.idTemplateError.textContent = check.error;
      els.idTemplateError.hidden = false;
      return;
    }
    els.btnSaveIdTemplate.disabled = true;
    setSyncState(true, 'Saving...');
    try {
      state.idTemplate = check.template;
      if (state.mode === 'demo') {
        saveCurrentDemoState();
      } else {
        await saveCustomerIdTemplate(state.session.user.id, check.template);
      }
      setSyncState(false, state.mode === 'demo' ? 'Prototype Mode' : 'Cloud Synced');
      closeModal(els.idTemplateModal);
      showToast(`Customer ID template set to "${check.template}".`);
    } catch (err) {
      setSyncState(true, 'Sync Error');
      els.idTemplateError.textContent = err.message || 'Could not save template.';
      els.idTemplateError.hidden = false;
    } finally {
      els.btnSaveIdTemplate.disabled = false;
    }
  });

  // Weekly Export Modal
  els.exportModal.querySelectorAll('[data-week-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyExportPreset(btn.getAttribute('data-week-preset'));
    });
  });

  els.exportStartDate.addEventListener('change', () => {
    if (els.exportStartDate.value) {
      els.exportEndDate.value = addDaysToIso(els.exportStartDate.value, 6);
    }
    els.exportModal.querySelectorAll('[data-week-preset]').forEach((btn) => {
      btn.classList.remove('active-preset');
    });
  });

  els.exportEndDate.addEventListener('change', () => {
    els.exportModal.querySelectorAll('[data-week-preset]').forEach((btn) => {
      btn.classList.remove('active-preset');
    });
  });

  els.exportSelectAllCities.addEventListener('change', () => {
    const checked = els.exportSelectAllCities.checked;
    els.exportCityChecklist
      .querySelectorAll('input[type="checkbox"]')
      .forEach((box) => {
        box.checked = checked;
      });
  });

  els.exportForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleExportWeeklyExcel();
  });

  els.btnDownloadWeeklyCsv.addEventListener('click', () => handleExportWeeklyCsv());

  els.btnCloudSettings.addEventListener('click', () => {
    prefillCloudSetupForm();
    showView('setup');
  });

  els.btnSignOut.addEventListener('click', async () => {
    await signOutUser();
    state.session = null;
    state.isLocked = false;
    state.customers = [];
    state.transactions = [];
    showView('auth');
  });

  // Search, sort, add
  els.searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderCustomers();
  });

  els.sortSelect.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderCustomers();
  });

  els.btnAddCustomer.addEventListener('click', () => openCustomerModal(null));
  els.btnEmptyAdd.addEventListener('click', () => openCustomerModal(null));

  els.btnAutoCustomerCode.addEventListener('click', () => {
    const editId = els.customerEditId.value || null;
    els.customerCodeInput.value = generateNextCustomerId(
      state.idTemplate,
      els.customerCityInput.value,
      state.customers,
      editId,
    );
  });

  els.customerCityInput.addEventListener('change', () => {
    const editId = els.customerEditId.value || null;
    if (!editId && state.idTemplate.startsWith('#')) {
      els.customerCodeInput.value = generateNextCustomerId(
        state.idTemplate,
        els.customerCityInput.value,
        state.customers,
      );
    }
  });

  // Add / Edit Customer Submit
  els.customerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.customerFormError.hidden = true;
    const editId = els.customerEditId.value || null;
    const validation = validateCustomerInput(
      {
        name: els.customerNameInput.value,
        city: els.customerCityInput.value,
        openingBalance: els.customerOpeningInput.value,
        customerCode: els.customerCodeInput.value,
      },
      state.customers,
      editId,
      getCityNames(),
      { requireCode: true },
    );

    if (!validation.valid) {
      els.customerFormError.textContent = validation.error;
      els.customerFormError.hidden = false;
      return;
    }

    els.customerSaveBtn.disabled = true;
    setSyncState(true, 'Saving...');

    try {
      const phone = els.customerPhoneInput.value.trim();
      const notes = els.customerNotesInput.value.trim();

      if (editId) {
        const updated = await persistUpdateCustomer(editId, {
          ...validation.data,
          phone,
          notes,
        });
        showToast(`Updated "${updated.name}".`);
      } else {
        const created = await persistCreateCustomer({
          ...validation.data,
          phone,
          notes,
        });
        showToast(`Added "${created.name}" in ${created.city}.`);
      }

      recomputeAndRender();
      setSyncState(false, state.mode === 'demo' ? 'Prototype Mode' : 'Cloud Synced');
      closeModal(els.customerModal);
    } catch (err) {
      setSyncState(true, 'Sync Error');
      els.customerFormError.textContent = err.message || 'Could not save customer.';
      els.customerFormError.hidden = false;
    } finally {
      els.customerSaveBtn.disabled = false;
    }
  });

  // Rename Customer Submit
  els.renameForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.renameError.hidden = true;
    const cust = getCustomerById(els.renameCustomerId.value);
    if (!cust) return;

    const validation = validateCustomerInput(
      {
        name: els.renameNewNameInput.value,
        city: cust.city,
        openingBalance: cust.openingBalance,
      },
      state.customers,
      cust.id,
      getCityNames(),
    );

    if (!validation.valid) {
      els.renameError.textContent = validation.error;
      els.renameError.hidden = false;
      return;
    }

    try {
      setSyncState(true, 'Renaming...');
      const updated = await persistUpdateCustomer(cust.id, { name: validation.data.name });
      recomputeAndRender();
      setSyncState(false, state.mode === 'demo' ? 'Prototype Mode' : 'Cloud Synced');
      closeModal(els.renameModal);
      showToast(`Renamed to "${updated.name}".`);
    } catch (err) {
      setSyncState(true, 'Sync Error');
      els.renameError.textContent = err.message || 'Could not rename customer.';
      els.renameError.hidden = false;
    }
  });

  // Transaction Modal Type, Payment Method Slider & Preview
  els.btnTypeCredit.addEventListener('click', () => setTxModalType('credit'));
  els.btnTypeDebit.addEventListener('click', () => setTxModalType('debit'));
  els.txAmountInput.addEventListener('input', updateTxPreview);

  els.txMethodSlider.querySelectorAll('[data-pay-method]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setTxPaymentMethod(btn.getAttribute('data-pay-method'));
    });
  });

  // Allow sliding / dragging across Cash | UPI | Card
  let sliderDragging = false;
  const pickMethodFromPointer = (clientX) => {
    const rect = els.txMethodSlider.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.min(0.999, Math.max(0, (clientX - rect.left) / rect.width));
    const idx = Math.floor(ratio * PAYMENT_METHODS.length);
    setTxPaymentMethod(PAYMENT_METHODS[idx]);
  };
  els.txMethodSlider.addEventListener('pointerdown', (e) => {
    sliderDragging = true;
    pickMethodFromPointer(e.clientX);
  });
  window.addEventListener('pointermove', (e) => {
    if (sliderDragging) pickMethodFromPointer(e.clientX);
  });
  window.addEventListener('pointerup', () => {
    sliderDragging = false;
  });

  els.txForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.txFormError.hidden = true;
    const customerId = els.txCustomerId.value;
    const validation = validateTransactionInput({
      type: state.txModalType,
      amount: els.txAmountInput.value,
      txDate: els.txDateInput.value,
    });

    if (!validation.valid) {
      els.txFormError.textContent = validation.error;
      els.txFormError.hidden = false;
      return;
    }

    els.txSaveBtn.disabled = true;
    setSyncState(true, 'Saving...');

    try {
      const tx = await persistCreateTransaction({
        customerId,
        type: validation.data.type,
        amount: validation.data.amount,
        note: state.txPaymentMethod,
        txDate: validation.data.txDate,
      });
      recomputeAndRender();
      setSyncState(false, state.mode === 'demo' ? 'Prototype Mode' : 'Cloud Synced');
      closeModal(els.txModal);
      showToast(
        `${tx.type === 'debit' ? 'Debit' : 'Credit'} of ${formatMoney(
          tx.amount,
          state.config.currencySymbol,
        )} recorded.`,
      );
    } catch (err) {
      setSyncState(true, 'Sync Error');
      els.txFormError.textContent = err.message || 'Could not save entry.';
      els.txFormError.hidden = false;
    } finally {
      els.txSaveBtn.disabled = false;
    }
  });

  // Delete Customer Confirm
  els.confirmDeleteBtn.addEventListener('click', async () => {
    const id = state.pendingDeleteId;
    if (!id) return;
    els.deleteError.hidden = true;
    els.confirmDeleteBtn.disabled = true;
    setSyncState(true, 'Removing...');

    try {
      await persistDeleteCustomer(id);
      recomputeAndRender();
      setSyncState(false, state.mode === 'demo' ? 'Prototype Mode' : 'Cloud Synced');
      closeModal(els.deleteModal);
      showToast('Customer removed.');
    } catch (err) {
      setSyncState(true, 'Sync Error');
      els.deleteError.textContent = err.message || 'Could not remove customer.';
      els.deleteError.hidden = false;
    } finally {
      els.confirmDeleteBtn.disabled = false;
    }
  });
}

bootstrap();
