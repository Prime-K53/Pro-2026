import React, { useEffect, useState } from 'react';
import { Calendar, Coins, Landmark, Lock, Plus, Trash2 } from 'lucide-react';
import { useAccounting } from '../../../context/AccountingContext';
import { financeControlsApi } from '../../../services/financeControlsApi';
import { commercialApi } from '../../../services/commercialApi';
import { PaymentAccountConfigRow, settingsApi } from '../../../services/settingsApi';
import { Button, InlineAlert, StatusBadge } from '../../common/ui';
import {
  FieldRow,
  SectionCard,
  SectionSaveBar,
  SettingsPanelProps,
  ToggleRow,
} from './SettingsSectionShell';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const PAYMENT_TERMS_OPTIONS = ['Due on Receipt', 'Net 7', 'Net 15', 'Net 30', 'Net 45', 'Net 60'];

export const FinancialPanels: React.FC<SettingsPanelProps> = ({
  destinationId,
  payload,
  canEdit,
  savingSection,
  onSaveSection,
  onRefresh,
}) => {
  const { accounts, triggerShortcutNotice, setCurrentView } = useAccounting();
  const s = payload.settings;

  const [fyForm, setFyForm] = useState(s.financialYears);
  const [curForm, setCurForm] = useState(s.currencies);
  const [coaForm, setCoaForm] = useState(s.chartOfAccounts);
  const [payForm, setPayForm] = useState(s.paymentDetails);

  // Live periods & FX rates from backend
  const [periods, setPeriods] = useState<
    Array<{ id: number; period_name: string; start_date: string; end_date: string; status: string }>
  >([]);
  const [fxRates, setFxRates] = useState<any[]>([]);
  const [fxFrom, setFxFrom] = useState('USD');
  const [fxRate, setFxRate] = useState('');
  const [fxDate, setFxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fxBusy, setFxBusy] = useState(false);

  // New payment account form
  const [acctKind, setAcctKind] = useState<PaymentAccountConfigRow['accountKind']>('bank');
  const [providerName, setProviderName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [branchOrCode, setBranchOrCode] = useState('');
  const [acctCurrency, setAcctCurrency] = useState(s.currencies.baseCurrency || 'MWK');
  const [refPrefix, setRefPrefix] = useState('');
  const [acctGlId, setAcctGlId] = useState('');
  const [acctDefault, setAcctDefault] = useState(false);
  const [acctBusy, setAcctBusy] = useState(false);

  useEffect(() => {
    setFyForm(s.financialYears);
    setCurForm(s.currencies);
    setCoaForm(s.chartOfAccounts);
    setPayForm(s.paymentDetails);
  }, [s.financialYears, s.currencies, s.chartOfAccounts, s.paymentDetails]);

  useEffect(() => {
    if (destinationId === 'financial_years') {
      financeControlsApi.listPeriods().then(setPeriods).catch(() => {});
    }
    if (destinationId === 'currencies_exchange_rates') {
      commercialApi.listExchangeRates().then(setFxRates).catch(() => {});
    }
  }, [destinationId]);

  const bankAccounts = accounts.filter(
    a => a.type === 'Bank' || a.type === 'OtherCurrentAsset'
  );

  if (destinationId === 'financial_years') {
    const dirty = JSON.stringify(fyForm) !== JSON.stringify(s.financialYears);
    return (
      <div className="space-y-5">
        <SectionCard
          title="Financial Year & Period Closing Policy"
          subtitle="Controls fiscal period start month, closing lock date, and mandatory period-close checklist enforcement."
          actions={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCurrentView('finance-controls')}
              icon={<Calendar className="h-3.5 w-3.5" />}
            >
              Open Period Checklist Console
            </Button>
          }
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <FieldRow label="Fiscal Year Start Month">
              <select
                className="app-input w-full"
                value={fyForm.fiscalYearStartMonth}
                disabled={!canEdit}
                onChange={e =>
                  setFyForm({ ...fyForm, fiscalYearStartMonth: Number(e.target.value) || 1 })
                }
              >
                {MONTHS.map((m, idx) => (
                  <option key={m} value={idx + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </FieldRow>
            <FieldRow
              label="Closing Date Lock"
              hint="Transactions on or before this date cannot be posted or modified."
            >
              <input
                type="date"
                className="app-input w-full font-mono"
                value={fyForm.closingDate}
                disabled={!canEdit}
                onChange={e => setFyForm({ ...fyForm, closingDate: e.target.value })}
              />
            </FieldRow>
            <FieldRow
              label="Year-End Retained Earnings Account Code"
              hint="Target equity account for fiscal year-end closing entries."
            >
              <input
                type="text"
                className="app-input w-full font-mono"
                value={fyForm.yearEndRetainedEarningsAccountCode}
                disabled={!canEdit}
                onChange={e =>
                  setFyForm({ ...fyForm, yearEndRetainedEarningsAccountCode: e.target.value })
                }
              />
            </FieldRow>
          </div>
          <div className="space-y-2.5">
            <ToggleRow
              label="Enforce Period-Close Checklist Before Locking"
              description="Requires all mandatory reconciliation tasks to be complete or waived before closing an accounting period."
              checked={fyForm.enforcePeriodChecklist}
              disabled={!canEdit}
              onChange={v => setFyForm({ ...fyForm, enforcePeriodChecklist: v })}
            />
            <ToggleRow
              label="Auto-Lock Closed Fiscal Periods"
              description="Prevents backdated journal entries, bills, or invoices in any closed fiscal period."
              checked={fyForm.autoLockClosedPeriods}
              disabled={!canEdit}
              onChange={v => setFyForm({ ...fyForm, autoLockClosedPeriods: v })}
            />
          </div>
        </SectionCard>

        <SectionCard
          title="Accounting Periods Registry"
          subtitle="Live financial periods managed in the server ledger."
        >
          {periods.length === 0 ? (
            <p className="text-xs text-slate-500">No accounting periods loaded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-2xs uppercase text-slate-500 dark:border-white/10 dark:text-slate-400">
                    <th className="py-2 pr-3 font-semibold">Period</th>
                    <th className="py-2 pr-3 font-semibold">Opening Date</th>
                    <th className="py-2 pr-3 font-semibold">Closing Date</th>
                    <th className="py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {periods.map(p => (
                    <tr key={p.id}>
                      <td className="py-2 pr-3 font-semibold text-slate-800 dark:text-slate-100">
                        {p.period_name}
                      </td>
                      <td className="py-2 pr-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {String(p.start_date).slice(0, 10)}
                      </td>
                      <td className="py-2 pr-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {String(p.end_date).slice(0, 10)}
                      </td>
                      <td className="py-2">
                        <StatusBadge
                          tone={p.status === 'closed' ? 'warning' : 'success'}
                          showIcon
                        >
                          {p.status}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        <SectionSaveBar
          canEdit={canEdit}
          dirty={dirty}
          saving={savingSection === 'financialYears'}
          onReset={() => setFyForm(s.financialYears)}
          onSave={() => void onSaveSection('financialYears', fyForm)}
        />
      </div>
    );
  }

  if (destinationId === 'currencies_exchange_rates') {
    const dirty = JSON.stringify(curForm) !== JSON.stringify(s.currencies);
    const saveFxRate = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!fxFrom.trim() || !Number(fxRate)) return;
      setFxBusy(true);
      try {
        await commercialApi.upsertExchangeRate({
          fromCurrency: fxFrom.trim().toUpperCase(),
          toCurrency: curForm.baseCurrency,
          rateDate: fxDate,
          rate: Number(fxRate),
          source: 'manual',
        });
        setFxRate('');
        triggerShortcutNotice('Exchange rate recorded');
        const list = await commercialApi.listExchangeRates();
        setFxRates(list);
      } catch (err: any) {
        triggerShortcutNotice(err?.message || 'Failed to save exchange rate', 'error');
      } finally {
        setFxBusy(false);
      }
    };

    return (
      <div className="space-y-5">
        <InlineAlert tone="warning">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>
              <strong className="font-semibold">Ledger integrity guard:</strong> Base currency and accounting method are locked once journal transactions exist on the ledger to protect trial-balance integrity.
            </span>
          </span>
        </InlineAlert>

        <SectionCard
          title="Base Currency, Precision & Accounting Method"
          subtitle="Defines reporting currency formatting, decimal places, and rounding behaviour."
        >
          <div className="grid gap-4 sm:grid-cols-4">
            <FieldRow label="Base Currency (ISO)">
              <input
                type="text"
                maxLength={3}
                className="app-input w-full font-mono uppercase"
                value={curForm.baseCurrency}
                disabled={!canEdit}
                onChange={e => setCurForm({ ...curForm, baseCurrency: e.target.value.toUpperCase() })}
              />
            </FieldRow>
            <FieldRow label="Currency Symbol">
              <input
                type="text"
                maxLength={6}
                className="app-input w-full font-mono"
                value={curForm.currencySymbol}
                disabled={!canEdit}
                onChange={e => setCurForm({ ...curForm, currencySymbol: e.target.value })}
              />
            </FieldRow>
            <FieldRow label="Decimal Precision">
              <select
                className="app-input w-full font-mono"
                value={curForm.decimalPlaces}
                disabled={!canEdit}
                onChange={e =>
                  setCurForm({ ...curForm, decimalPlaces: Number(e.target.value) as 2 | 3 | 4 })
                }
              >
                <option value={2}>2 Decimals (0.00)</option>
                <option value={3}>3 Decimals (0.000)</option>
                <option value={4}>4 Decimals (0.0000)</option>
              </select>
            </FieldRow>
            <FieldRow label="Rounding Mode">
              <select
                className="app-input w-full"
                value={curForm.roundingMode}
                disabled={!canEdit}
                onChange={e =>
                  setCurForm({
                    ...curForm,
                    roundingMode: e.target.value as typeof curForm.roundingMode,
                  })
                }
              >
                <option value="HALF_EVEN">Banker&apos;s (HALF_EVEN)</option>
                <option value="HALF_UP">Standard (HALF_UP)</option>
              </select>
            </FieldRow>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldRow label="Accounting Method">
              <select
                className="app-input w-full"
                value={curForm.accountingMethod}
                disabled={!canEdit}
                onChange={e =>
                  setCurForm({
                    ...curForm,
                    accountingMethod: e.target.value as 'accrual' | 'cash',
                  })
                }
              >
                <option value="accrual">Accrual Accounting</option>
                <option value="cash">Cash Accounting</option>
              </select>
            </FieldRow>
            <div className="space-y-2.5 pt-1">
              <ToggleRow
                label="Enable Multi-Currency Transactions"
                description="Allow foreign-currency invoices, vendor bills, and FX revaluation."
                checked={curForm.allowMultiCurrency}
                disabled={!canEdit}
                onChange={v => setCurForm({ ...curForm, allowMultiCurrency: v })}
              />
              <ToggleRow
                label="Auto-Apply Latest Effective Exchange Rate"
                description="Prefill foreign-currency transactions using the newest effective FX rate."
                checked={curForm.autoApplyLatestFxRate}
                disabled={!canEdit}
                onChange={v => setCurForm({ ...curForm, autoApplyLatestFxRate: v })}
              />
            </div>
          </div>
        </SectionCard>

        <SectionSaveBar
          canEdit={canEdit}
          dirty={dirty}
          saving={savingSection === 'currencies'}
          onReset={() => setCurForm(s.currencies)}
          onSave={() => void onSaveSection('currencies', curForm)}
        />

        <SectionCard
          title="Exchange Rates Registry"
          subtitle={`Manage effective exchange rates into base currency (${curForm.baseCurrency}).`}
          actions={
            <span className="inline-flex items-center gap-1 text-2xs font-mono text-slate-500">
              <Coins className="h-3.5 w-3.5" /> {fxRates.length} rate(s)
            </span>
          }
        >
          {canEdit && (
            <form onSubmit={saveFxRate} className="grid gap-3 sm:grid-cols-4 items-end">
              <FieldRow label="From Currency">
                <input
                  type="text"
                  maxLength={3}
                  className="app-input w-full font-mono uppercase"
                  value={fxFrom}
                  onChange={e => setFxFrom(e.target.value.toUpperCase())}
                />
              </FieldRow>
              <FieldRow label={`Rate (1 ${fxFrom} = ? ${curForm.baseCurrency})`}>
                <input
                  type="number"
                  step="0.0001"
                  min="0.0001"
                  placeholder="1750.00"
                  className="app-input w-full font-mono tabular-nums"
                  value={fxRate}
                  onChange={e => setFxRate(e.target.value)}
                />
              </FieldRow>
              <FieldRow label="Effective Date">
                <input
                  type="date"
                  className="app-input w-full font-mono"
                  value={fxDate}
                  onChange={e => setFxDate(e.target.value)}
                />
              </FieldRow>
              <Button type="submit" variant="secondary" size="sm" loading={fxBusy} icon={<Plus className="h-3.5 w-3.5" />}>
                Save FX Rate
              </Button>
            </form>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-2xs uppercase text-slate-500 dark:border-white/10 dark:text-slate-400">
                  <th className="py-2 pr-3 font-semibold">Pair</th>
                  <th className="py-2 pr-3 font-semibold">Effective Date</th>
                  <th className="py-2 pr-3 font-semibold">Rate</th>
                  <th className="py-2 font-semibold">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {fxRates.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-slate-400">
                      No foreign exchange rates configured yet.
                    </td>
                  </tr>
                ) : (
                  fxRates.map((r: any) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3 font-mono font-semibold text-slate-800 dark:text-slate-100">
                        {r.from_currency || r.fromCurrency} → {r.to_currency || r.toCurrency}
                      </td>
                      <td className="py-2 pr-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {String(r.rate_date || r.rateDate).slice(0, 10)}
                      </td>
                      <td className="py-2 pr-3 font-mono tabular-nums text-slate-800 dark:text-slate-100">
                        {Number(r.rate).toFixed(4)}
                      </td>
                      <td className="py-2 text-slate-500">{r.source || 'manual'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>
      </div>
    );
  }

  if (destinationId === 'chart_of_accounts') {
    const dirty = JSON.stringify(coaForm) !== JSON.stringify(s.chartOfAccounts);
    const pickAcct = (
      label: string,
      key: keyof typeof coaForm,
      hint: string,
      useId = false
    ) => {
      const options = useId ? bankAccounts : accounts;
      return (
        <FieldRow label={label} hint={hint}>
          <select
            className="app-input w-full font-mono text-xs"
            value={coaForm[key]}
            disabled={!canEdit}
            onChange={e => setCoaForm({ ...coaForm, [key]: e.target.value })}
          >
            <option value="">— Select Account —</option>
            {options.map(a => (
              <option key={a.id} value={useId ? a.id : a.code || a.id}>
                {a.code ? `${a.code} · ${a.name}` : a.name} ({a.type})
              </option>
            ))}
          </select>
        </FieldRow>
      );
    };

    return (
      <div className="space-y-5">
        <SectionCard
          title="Default Ledger & Control Account Mappings"
          subtitle="Routes automated invoices, POS tenders, inventory movements, customer wallets, and tax liabilities to authoritative GL accounts."
          actions={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCurrentView('accounts')}
              icon={<Landmark className="h-3.5 w-3.5" />}
            >
              Inspect Full Chart of Accounts
            </Button>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {pickAcct('Default Bank / Deposit Account', 'defaultDepositAccountId', 'Used as default deposit destination for customer payments.', true)}
            {pickAcct('Referral & Customer Wallet Liability (2310)', 'walletLiabilityAccountCode', 'Liability control account for spend-only customer & referral wallet credits.')}
            {pickAcct('Accounts Receivable Control', 'defaultArAccountCode', 'Open customer balances control account.')}
            {pickAcct('Accounts Payable Control', 'defaultApAccountCode', 'Open supplier bill balances control account.')}
            {pickAcct('Default Sales Revenue Account', 'defaultSalesAccountCode', 'Fallback revenue account for commercial & print sales.')}
            {pickAcct('Default COGS / Print Material Cost', 'defaultCogsAccountCode', 'Cost of goods sold expense account.')}
            {pickAcct('Default Inventory Asset Account', 'defaultInventoryAccountCode', 'Raw materials and stationery asset control account.')}
            {pickAcct('Default Sales Tax / VAT Payable', 'defaultTaxPayableAccountCode', 'Output tax liability control account.')}
          </div>
        </SectionCard>

        <SectionSaveBar
          canEdit={canEdit}
          dirty={dirty}
          saving={savingSection === 'chartOfAccounts'}
          onReset={() => setCoaForm(s.chartOfAccounts)}
          onSave={() => void onSaveSection('chartOfAccounts', coaForm)}
        />
      </div>
    );
  }

  // Destination 07: payment_details
  const payDirty = JSON.stringify(payForm) !== JSON.stringify(s.paymentDetails);

  const createPaymentAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!providerName.trim() || !accountName.trim() || !accountNumber.trim()) return;
    setAcctBusy(true);
    try {
      await settingsApi.createPaymentAccount({
        accountKind: acctKind,
        providerName: providerName.trim(),
        accountName: accountName.trim(),
        accountNumber: accountNumber.trim(),
        branchOrCode: branchOrCode.trim() || null,
        currencyCode: acctCurrency || 'MWK',
        referencePrefix: refPrefix.trim() || null,
        paymentInstructions: null,
        glAccountId: acctGlId ? Number(acctGlId) : null,
        showOnInvoices: true,
        isDefault: acctDefault,
        isActive: true,
      });
      setProviderName('');
      setAccountName('');
      setAccountNumber('');
      setBranchOrCode('');
      setRefPrefix('');
      setAcctDefault(false);
      triggerShortcutNotice('Payment account added');
      await onRefresh();
    } catch (err: any) {
      triggerShortcutNotice(err?.message || 'Failed to add payment account', 'error');
    } finally {
      setAcctBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionCard
        title="Accepted Payment Methods & Customer Payment Instructions"
        subtitle="Governs available tender buttons in POS checkout and payment guidance printed on customer invoices."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldRow label="Default Payment Terms">
            <select
              className="app-input w-full"
              value={payForm.defaultPaymentTerms}
              disabled={!canEdit}
              onChange={e => setPayForm({ ...payForm, defaultPaymentTerms: e.target.value })}
            >
              {PAYMENT_TERMS_OPTIONS.map(t => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </FieldRow>
          <FieldRow label="Payment Reference Format">
            <input
              type="text"
              className="app-input w-full font-mono"
              value={payForm.paymentReferenceFormat}
              disabled={!canEdit}
              onChange={e => setPayForm({ ...payForm, paymentReferenceFormat: e.target.value })}
            />
          </FieldRow>
          <FieldRow label="Default Payment Instructions" className="sm:col-span-2">
            <textarea
              rows={2}
              className="app-input w-full"
              value={payForm.defaultPaymentInstructions}
              disabled={!canEdit}
              onChange={e =>
                setPayForm({ ...payForm, defaultPaymentInstructions: e.target.value })
              }
            />
          </FieldRow>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-3">
          {(
            [
              ['cash', 'Cash Counter'],
              ['mobile_money', 'Mobile Money'],
              ['card', 'Card / POS Terminal'],
              ['bank_transfer', 'Bank Transfer'],
              ['wallet', 'Customer Spend-Only Wallet'],
              ['on_account', 'On Account (Credit)'],
            ] as const
          ).map(([key, label]) => (
            <ToggleRow
              key={key}
              label={label}
              checked={Boolean(payForm.acceptedMethods[key])}
              disabled={!canEdit}
              onChange={v =>
                setPayForm({
                  ...payForm,
                  acceptedMethods: { ...payForm.acceptedMethods, [key]: v },
                })
              }
            />
          ))}
        </div>
      </SectionCard>

      <SectionSaveBar
        canEdit={canEdit}
        dirty={payDirty}
        saving={savingSection === 'paymentDetails'}
        onReset={() => setPayForm(s.paymentDetails)}
        onSave={() => void onSaveSection('paymentDetails', payForm)}
      />

      <SectionCard
        title="Configured Bank & Mobile Money Payment Accounts"
        subtitle="Displayed on invoices, receipts, and POS tender selection."
      >
        {canEdit && (
          <form onSubmit={createPaymentAccount} className="grid gap-3 sm:grid-cols-4 items-end rounded-md border border-slate-200 bg-slate-50/70 p-3.5 dark:border-white/10 dark:bg-white/[0.02]">
            <FieldRow label="Channel">
              <select
                className="app-input w-full"
                value={acctKind}
                onChange={e => setAcctKind(e.target.value as any)}
              >
                <option value="bank">Bank Account</option>
                <option value="mobile_money">Mobile Money</option>
                <option value="cash_desk">Cash Desk</option>
                <option value="card_merchant">Card Merchant</option>
              </select>
            </FieldRow>
            <FieldRow label="Bank / Provider">
              <input
                type="text"
                placeholder="National Bank / Airtel Money"
                className="app-input w-full"
                value={providerName}
                onChange={e => setProviderName(e.target.value)}
              />
            </FieldRow>
            <FieldRow label="Account Name">
              <input
                type="text"
                placeholder="Prime Printing Press Ltd"
                className="app-input w-full"
                value={accountName}
                onChange={e => setAccountName(e.target.value)}
              />
            </FieldRow>
            <FieldRow label="Account / Till Number">
              <input
                type="text"
                placeholder="1002348891 / Till 402911"
                className="app-input w-full font-mono"
                value={accountNumber}
                onChange={e => setAccountNumber(e.target.value)}
              />
            </FieldRow>
            <FieldRow label="Branch / Sort / Agent Code">
              <input
                type="text"
                className="app-input w-full font-mono"
                value={branchOrCode}
                onChange={e => setBranchOrCode(e.target.value)}
              />
            </FieldRow>
            <FieldRow label="Currency">
              <input
                type="text"
                maxLength={3}
                className="app-input w-full font-mono uppercase"
                value={acctCurrency}
                onChange={e => setAcctCurrency(e.target.value.toUpperCase())}
              />
            </FieldRow>
            <FieldRow label="Linked GL Deposit Account">
              <select
                className="app-input w-full font-mono"
                value={acctGlId}
                onChange={e => setAcctGlId(e.target.value)}
              >
                <option value="">— Optional GL Link —</option>
                {bankAccounts.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.code ? `${a.code} · ${a.name}` : a.name}
                  </option>
                ))}
              </select>
            </FieldRow>
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-2xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={acctDefault}
                  onChange={e => setAcctDefault(e.target.checked)}
                />
                Default
              </label>
              <Button type="submit" variant="primary" size="sm" loading={acctBusy} icon={<Plus className="h-3.5 w-3.5" />}>
                Add Account
              </Button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-2xs uppercase text-slate-500 dark:border-white/10 dark:text-slate-400">
                <th className="py-2 pr-3 font-semibold">Kind</th>
                <th className="py-2 pr-3 font-semibold">Provider</th>
                <th className="py-2 pr-3 font-semibold">Account Name</th>
                <th className="py-2 pr-3 font-semibold">Number</th>
                <th className="py-2 pr-3 font-semibold">Currency</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                {canEdit && <th className="py-2 text-right font-semibold">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {payload.tables.paymentAccounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-4 text-center text-slate-400">
                    No bank or mobile money accounts configured yet.
                  </td>
                </tr>
              ) : (
                payload.tables.paymentAccounts.map(pa => (
                  <tr key={pa.id}>
                    <td className="py-2 pr-3 font-mono uppercase text-2xs text-slate-600 dark:text-slate-300">
                      {pa.accountKind.replace('_', ' ')}
                    </td>
                    <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-slate-100">
                      {pa.providerName}
                    </td>
                    <td className="py-2 pr-3 text-slate-700 dark:text-slate-300">{pa.accountName}</td>
                    <td className="py-2 pr-3 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {pa.accountNumber}
                    </td>
                    <td className="py-2 pr-3 font-mono">{pa.currencyCode}</td>
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge tone={pa.isActive ? 'success' : 'neutral'}>
                          {pa.isActive ? 'Active' : 'Inactive'}
                        </StatusBadge>
                        {pa.isDefault && <StatusBadge tone="info">Default</StatusBadge>}
                      </div>
                    </td>
                    {canEdit && (
                      <td className="py-2 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {!pa.isDefault && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={async () => {
                                await settingsApi.updatePaymentAccount(pa.id, { isDefault: true });
                                await onRefresh();
                              }}
                            >
                              Set Default
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={async () => {
                              await settingsApi.deletePaymentAccount(pa.id);
                              await onRefresh();
                            }}
                            icon={<Trash2 className="h-3.5 w-3.5 text-rose-500" />}
                          >
                            Remove
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
};
