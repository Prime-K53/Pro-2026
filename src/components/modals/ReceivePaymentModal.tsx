import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { formatCurrency, getCurrencySymbol } from '../../utils/currency';
import { commercialApi, ApiInvoice, ApiCustomer } from '../../services/commercialApi';
import { accountingApi, ApiAccount } from '../../services/accountingApi';
import { CheckCircle2, Save, Receipt, CreditCard, Landmark, X, Banknote, Smartphone } from 'lucide-react';
import { ModalShell, InlineAlert } from '../common/ui';
import { AiAssistPanel } from '../ai/AiAssistPanel';

export const ReceivePaymentModal: React.FC = () => {
  const { isReceivePaymentOpen, setIsReceivePaymentOpen, companyProfile, triggerShortcutNotice } = useAccounting();
  const baseCurrency = companyProfile.currency || 'K';

  const [customers, setCustomers] = useState<ApiCustomer[]>([]);
  const [invoices, setInvoices] = useState<ApiInvoice[]>([]);
  const [bankAccounts, setBankAccounts] = useState<ApiAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [mode, setMode] = useState<'invoices' | 'wallet'>('invoices');
  const [wallets, setWallets] = useState<any[]>([]);
  const [walletAmount, setWalletAmount] = useState<number>(0);
  const [walletTxns, setWalletTxns] = useState<any[]>([]);
  const [walletRecon, setWalletRecon] = useState<any[]>([]);
  const [walletBusy, setWalletBusy] = useState(false);
  const [allocations, setAllocations] = useState<Record<string, { checked: boolean; amount: number }>>({});
  const [amountPaid, setAmountPaid] = useState<number>(0);
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [paymentMethod, setPaymentMethod] = useState<'Check' | 'Credit Card' | 'Cash' | 'ACH / Wire' | 'Mobile Money'>('Cash');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [depositToAccountId, setDepositToAccountId] = useState<string>('');
  const [memo, setMemo] = useState('');
  const idemRef = useRef('');

  useEffect(() => {
    if (!isReceivePaymentOpen) return;
    idemRef.current = `custpay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    setLoading(true);
    setError(null);
    setSelectedCustomerId('');
    setMode('invoices');
    setWalletAmount(0);
    setAmountPaid(0);
    setAllocations({});
    Promise.all([
      commercialApi.listCustomers().catch(() => [] as ApiCustomer[]),
      commercialApi.listInvoices().catch(() => [] as ApiInvoice[]),
      accountingApi.listAccounts(true).catch(() => [] as ApiAccount[]),
      commercialApi.listWallets().catch(() => [] as any[]),
    ]).then(([custs, invs, accts, wals]) => {
      setCustomers(custs);
      setInvoices(invs.filter(i => i.status !== 'voided' && !i.isSalesReceipt && (i.balanceDue || 0) > 0));
      setWallets(wals || []);
      const banks = accts.filter(a => a.account_type === 'Bank' || a.account_type === 'OtherCurrentAsset');
      setBankAccounts(banks);
      if (banks.length) setDepositToAccountId(String(banks[0].id));
      setLoading(false);
    }).catch(err => { setError(err?.message || 'Failed to load data'); setLoading(false); });
  }, [isReceivePaymentOpen]);

  const openInvoices = invoices;
  const customerInvoices = useMemo(
    () => openInvoices.filter(i => String(i.customerId) === selectedCustomerId),
    [openInvoices, selectedCustomerId]
  );
  const selectedCustomer = customers.find(c => String(c.id) === selectedCustomerId) || null;

  // Display currency: the selected customer's invoices share a currency in the
  // common case; fall back to base.
  const displayCurrency = customerInvoices[0]?.currencyCode || baseCurrency;
  const displaySymbol = getCurrencySymbol(displayCurrency);

  const invoiceBalance = (inv: ApiInvoice) =>
    inv.currencyCode && inv.currencyCode !== baseCurrency
      ? Number(inv.foreignBalanceDue ?? inv.balanceDue ?? 0)
      : Number(inv.balanceDue || 0);

  const totalAllocated = Object.values(allocations).reduce(
    (s, a) => s + (a.checked ? Number(a.amount) || 0 : 0),
    0
  );
  const checkedCount = Object.values(allocations).filter(a => a.checked).length;

  const handleCustomerChange = (id: string) => {
    setSelectedCustomerId(id);
    // Auto-allocate: tick all of this customer's open invoices at full balance.
    const next: Record<string, { checked: boolean; amount: number }> = {};
    let total = 0;
    if (id) {
      for (const inv of openInvoices.filter(i => String(i.customerId) === id)) {
        const bal = invoiceBalance(inv);
        next[String(inv.id)] = { checked: true, amount: bal };
        total += bal;
      }
    }
    setAllocations(next);
    setAmountPaid(Number(total.toFixed(2)));
  };

  const toggleInvoice = (inv: ApiInvoice) => {
    const key = String(inv.id);
    setAllocations(prev => {
      const cur = prev[key];
      if (cur?.checked) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: { checked: true, amount: invoiceBalance(inv) } };
    });
  };

  const setAllocAmount = (invId: string | number, amount: number) =>
    setAllocations(prev => ({ ...prev, [String(invId)]: { checked: true, amount } }));

  const selectAll = () => {
    const next: Record<string, { checked: boolean; amount: number }> = {};
    let total = 0;
    for (const inv of customerInvoices) {
      const bal = invoiceBalance(inv);
      next[String(inv.id)] = { checked: true, amount: bal };
      total += bal;
    }
    setAllocations(next);
    setAmountPaid(Number(total.toFixed(2)));
  };
  const clearAll = () => { setAllocations({}); setAmountPaid(0); };

  const autoAllocate = () => {
    let remaining = Math.max(0, Number(amountPaid) || 0);
    const next: Record<string, { checked: boolean; amount: number }> = {};
    for (const inv of customerInvoices) {
      if (remaining <= 0) break;
      const bal = invoiceBalance(inv);
      const applied = Math.min(bal, remaining);
      if (applied > 0) {
        next[String(inv.id)] = { checked: true, amount: Number(applied.toFixed(2)) };
        remaining = Number((remaining - applied).toFixed(2));
      }
    }
    setAllocations(next);
  };
  const customerWallet = wallets.find(w => String(w.customer_id ?? w.customerId) === selectedCustomerId) || null;
  const walletId = customerWallet ? Number(customerWallet.id) : null;

  useEffect(() => {
    if (mode !== 'wallet' || !walletId) {
      setWalletTxns([]);
      setWalletRecon([]);
      return;
    }
    let cancelled = false;
    commercialApi.getWalletTransactions(walletId).then(d => { if (!cancelled) setWalletTxns(d.transactions || []); }).catch(() => {});
    commercialApi.getWalletReconciliation(walletId).then(items => { if (!cancelled) setWalletRecon(items || []); }).catch(() => {});
    return () => { cancelled = true; };
  }, [mode, walletId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'wallet') {
      if (!selectedCustomerId || !walletId || walletAmount <= 0) return;
      setSubmitting(true);
      setError(null);
      try {
        await commercialApi.depositToWallet(walletId, {
          customerId: Number(selectedCustomerId),
          amount: String(walletAmount),
          bankAccountId: Number(depositToAccountId),
          currencyCode: baseCurrency,
          txnDate: date,
          referenceNumber: referenceNumber || undefined,
          memo: memo || undefined,
          idempotencyKey: idemRef.current,
        });
        triggerShortcutNotice?.(`Added ${formatCurrency(walletAmount, baseCurrency)} to customer wallet`);
        setIsReceivePaymentOpen(false);
      } catch (err: any) {
        setError(err?.message || 'Wallet deposit failed');
      } finally {
        setSubmitting(false);
      }
      return;
    }
    if (!selectedCustomerId || totalAllocated <= 0 || checkedCount === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const lines = customerInvoices
        .filter(inv => allocations[String(inv.id)]?.checked)
        .map(inv => ({ invoiceId: inv.id, amount: String(allocations[String(inv.id)].amount) }));
      const pmt = await commercialApi.recordPayment({
        customerId: Number(selectedCustomerId),
        paymentDate: date,
        paymentMethod,
        depositToAccountId: depositToAccountId ? Number(depositToAccountId) : undefined,
        referenceNumber: referenceNumber || undefined,
        currencyCode: displayCurrency,
        exchangeRate: customerInvoices[0]?.exchangeRate || 1,
        amount: String(totalAllocated),
        memo: memo || undefined,
        idempotencyKey: idemRef.current,
        allocations: lines,
      }, idemRef.current);
      if ((pmt as any)?.approvalRequired) {
        setError((pmt as any).message || 'This payment requires approval before it is posted.');
        return;
      }
      triggerShortcutNotice?.(`Recorded payment ${pmt.paymentNumber} & updated General Ledger`);
      setIsReceivePaymentOpen(false);
    } catch (err: any) {
      setError(err?.message || 'Payment failed');
    } finally {
      setSubmitting(false);
    }
  };

  const close = () => setIsReceivePaymentOpen(false);
  const canSubmit = mode === 'wallet'
    ? !!selectedCustomerId && !!walletId && walletAmount > 0 && !!depositToAccountId
    : !!selectedCustomerId && totalAllocated > 0 && checkedCount > 0;

  const toWallet = Math.max(0, Number((amountPaid - totalAllocated).toFixed(2)));

  return (
    <ModalShell open={isReceivePaymentOpen} onClose={close} size="3xl" titleId="payment-modal-title" className="pay-modal !max-w-[1020px]">
      <style>{`
        .pay-modal{--teal:#0068c9;--teal2:#0086ff;--teal-soft:#ebf5ff;--mute:#5d7573;--line:#dfe7e5;--surface:#fff;--ink:#0f2b2a;}
        .dark .pay-modal{--teal:#4da3ff;--teal2:#7cc0ff;--teal-soft:rgba(56,161,255,0.12);--mute:#8faba8;--line:#1d3a3a;--surface:#0e2425;--ink:#e6f1ef;}
        .pay-modal .app-input{height:32px;border:1px solid var(--line);border-radius:9px;background:var(--surface);padding:0 10px;color:var(--ink);font-family:inherit;font-size:13px;transition:.15s;}
        .pay-modal .app-input::placeholder{color:var(--mute);opacity:1;font-size:13px;}
        .pay-modal .app-input:focus{border-color:var(--teal2);box-shadow:0 0 0 3px var(--teal-soft);outline:0;}
        .pay-modal .seg{display:inline-flex;padding:3px;border-radius:10px;background:var(--teal-soft);}
        .pay-modal .seg button{border:0;background:transparent;padding:6px 14px;border-radius:8px;font:600 12.5px 'JetBrains Mono',monospace;color:var(--mute);cursor:pointer;}
        .pay-modal .seg button.on{background:var(--teal2);color:#fff;box-shadow:0 2px 6px rgba(0,104,201,.3);}
        .pay-modal .text-brand-700{color:var(--teal)!important;}
        .pay-modal .text-brand-600{color:var(--teal2)!important;}
      `}</style>
      <div className="relative flex shrink-0 items-center gap-3 border-b border-slate-200/80 bg-white px-4 py-2.5 dark:border-white/[0.06] dark:bg-slate-900">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100 dark:bg-brand-500/10 dark:text-brand-300 dark:ring-brand-500/20">
          <Banknote className="h-[18px] w-[18px]" strokeWidth={1.8} />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 id="payment-modal-title" className="truncate text-[17px] leading-tight tracking-[0.01em] text-slate-900 dark:text-white" style={{ fontFamily: "'DM Serif Display', serif" }}>
              Receive customer payment
            </h2>
            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
              Payment
            </span>
          </div>
          <p className="truncate text-[11.5px] leading-snug text-slate-600 dark:text-slate-400">Choose a customer, then tick the invoices this payment covers</p>
        </div>
        <button type="button" aria-label="Close" onClick={close} className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-[9px] text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/35 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white">
          <X className="h-[18px] w-[18px]" strokeWidth={2} />
        </button>
      </div>

      <form id="payment-form" onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
            <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" /></svg>
            Loading payment data...
          </div>
        ) : !loading && mode === 'invoices' && openInvoices.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400"><CheckCircle2 className="h-6 w-6" /></div>
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">No open invoices</div>
            <p className="mt-1.5 max-w-sm text-sm text-slate-500 dark:text-slate-400">All customer invoices are paid or voided. Create a new invoice first.</p>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 lg:grid-cols-[1.15fr_1fr]">
            <div className="space-y-[18px] p-[22px_26px]">
              <div className="inline-flex self-start rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-white/10 dark:bg-white/[0.06]">
                <button type="button" onClick={() => setMode('invoices')} className={`rounded-[9px] px-[18px] py-2 text-[13px] font-semibold transition ${mode === 'invoices' ? 'bg-brand-700 text-white shadow-[0_2px_8px_rgba(15,92,79,0.35)]' : 'text-slate-500 dark:text-slate-300'}`}>Apply to invoices</button>
                <button type="button" onClick={() => setMode('wallet')} className={`rounded-[9px] px-[18px] py-2 text-[13px] font-semibold transition ${mode === 'wallet' ? 'bg-brand-700 text-white shadow-[0_2px_8px_rgba(15,92,79,0.35)]' : 'text-slate-500 dark:text-slate-300'}`}>Add to wallet</button>
              </div>

              <div>
                <label className="mb-1.5 block text-[12.5px] font-semibold text-slate-500 dark:text-slate-400">Customer <span className="text-rose-600">*</span></label>
                <select value={selectedCustomerId} onChange={e => handleCustomerChange(e.target.value)} className="w-full rounded-[10px] border border-slate-200 bg-white px-3 py-[11px] text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-[3px] focus:ring-slate-200 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100" required>
                  <option value="">-- Select a customer --</option>
                  {customers.map(c => <option key={c.id} value={c.id}>{c.companyName || c.name} ({openInvoices.filter(i => String(i.customerId) === String(c.id)).length} open)</option>)}
                </select>
              </div>

              {mode === 'wallet' ? (
                <div>
                  <label className="mb-1.5 block text-[12.5px] font-semibold text-slate-500 dark:text-slate-400">Amount to add ({baseCurrency}) <span className="text-rose-600">*</span></label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-brand-700">{getCurrencySymbol(baseCurrency)}</span>
                    <input type="number" min="0.01" step="0.01" value={walletAmount} onChange={e => setWalletAmount(parseFloat(e.target.value) || 0)} className="w-full rounded-[10px] border border-slate-200 bg-white py-3 pl-8 pr-3 text-xl font-bold font-mono text-slate-900 outline-none focus:border-brand-600 focus:ring-[3px] focus:ring-slate-200 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100" required />
                  </div>
                  <div className="mt-1.5 min-h-4 text-xs text-slate-500 dark:text-slate-400">{walletId ? 'Credits the customer wallet.' : 'No wallet for this customer.'}</div>
                </div>
              ) : (
                <div>
                  <label className="mb-1.5 block text-[12.5px] font-semibold text-slate-500 dark:text-slate-400">Amount paid <span className="text-rose-600">*</span></label>
                  <div className="flex gap-2.5">
                    <div className="relative flex-1">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-base font-bold text-brand-700">{displaySymbol}</span>
                      <input type="number" min="0" step="0.01" value={amountPaid || ''} onChange={e => setAmountPaid(parseFloat(e.target.value) || 0)} placeholder="0.00" className="w-full rounded-[10px] border border-slate-200 bg-white py-3 pl-8 pr-3 text-xl font-bold font-mono text-slate-900 outline-none focus:border-brand-600 focus:ring-[3px] focus:ring-slate-200 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100" />
                    </div>
                    <button type="button" onClick={autoAllocate} className="inline-flex items-center gap-2 rounded-[10px] border border-slate-200 bg-brand-50 px-4 text-[13px] font-bold text-brand-700 hover:bg-slate-100 dark:bg-brand-800 dark:text-slate-300 dark:border-brand-600">Auto-allocate</button>
                  </div>
                  <div className="mt-1.5 min-h-4 text-xs text-slate-500 dark:text-slate-400">
                    {amountPaid > 0 && totalAllocated < amountPaid ? <span>Unallocated <b className="text-amber-700 dark:text-amber-400">{formatCurrency(toWallet, displayCurrency)}</b> will remain unapplied.</span> : amountPaid > 0 && totalAllocated > amountPaid ? <span className="text-amber-700 dark:text-amber-400">Allocated exceeds amount paid.</span> : null}
                  </div>
                </div>
              )}

              <div className="grid gap-[14px] sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-[12.5px] font-semibold text-slate-500 dark:text-slate-400">Payment date <span className="text-rose-600">*</span></label>
                  <input type="date" value={date} onChange={e => setDate(e.target.value)} className="w-full rounded-[10px] border border-slate-200 bg-white px-3 py-[11px] text-sm outline-none focus:border-brand-600 focus:ring-[3px] focus:ring-slate-200 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100" required />
                </div>
                <div>
                  <label className="mb-1.5 block text-[12.5px] font-semibold text-slate-500 dark:text-slate-400">Deposit to account <span className="text-rose-600">*</span></label>
                  <select value={depositToAccountId} onChange={e => setDepositToAccountId(e.target.value)} className="w-full rounded-[10px] border border-slate-200 bg-white px-3 py-[11px] text-sm outline-none focus:border-brand-600 focus:ring-[3px] focus:ring-slate-200 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100" required>
                    {bankAccounts.map(acc => <option key={acc.id} value={acc.id}>{acc.code} — {acc.name}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[12.5px] font-semibold text-slate-500 dark:text-slate-400">Method</label>
                <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value as typeof paymentMethod)} className="app-input w-full">
                  <option value="Cash">Cash</option>
                  <option value="Check">Check</option>
                  <option value="ACH / Wire">ACH / Wire</option>
                  <option value="Credit Card">Credit card</option>
                  <option value="Mobile Money">Mobile money</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-[12.5px] font-semibold text-slate-500 dark:text-slate-400">Reference</label>
                <input type="text" value={referenceNumber} onChange={e => setReferenceNumber(e.target.value)} placeholder="e.g. CHK-9921" className="w-full rounded-[10px] border border-slate-200 bg-white px-3 py-[11px] text-sm outline-none focus:border-brand-600 focus:ring-[3px] focus:ring-slate-200 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100" />
              </div>

              <div>
                <label className="mb-1.5 block text-[12.5px] font-semibold text-slate-500 dark:text-slate-400">Memo</label>
                <textarea value={memo} onChange={e => setMemo(e.target.value)} rows={2} placeholder="Optional note for this receipt" className="min-h-[64px] w-full resize-y rounded-[10px] border border-slate-200 bg-white px-3 py-[11px] text-sm outline-none focus:border-brand-600 focus:ring-[3px] focus:ring-slate-200 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100" />
              </div>

              <AiAssistPanel context={`Customer: ${selectedCustomer?.companyName || '—'} · Allocated: ${formatCurrency(totalAllocated, displayCurrency)}`} suggestions={['How much does this customer owe?', 'Is this invoice overdue?']} />
            </div>

            <div className="flex flex-col gap-[14px] border-t border-slate-200 bg-slate-50 p-[22px] dark:border-white/10 dark:bg-slate-900 lg:border-l lg:border-t-0">
              {mode === 'wallet' ? (
                <>
                  <div className="flex items-center justify-between"><h3 className="text-base font-semibold text-slate-900 dark:text-slate-100" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>Customer wallet</h3></div>
                  <div className="rounded-[14px] border border-slate-200 bg-white p-[18px] dark:border-white/10 dark:bg-slate-900">
                    {!selectedCustomerId ? (
                      <p className="text-sm leading-relaxed text-slate-500 dark:text-slate-400">Select a customer to add funds.</p>
                    ) : !walletId ? (
                      <p className="text-sm leading-relaxed text-amber-700 dark:text-amber-300">This customer has no wallet yet. Create one first (e.g. via a printing contract or wallet setup), then deposit here.</p>
                    ) : (
                      <div className="space-y-2 text-sm">
                        <div className="flex justify-between"><span className="text-slate-500 dark:text-slate-400">Wallet</span><span className="font-semibold text-slate-900 dark:text-slate-100">{customerWallet?.wallet_number || `#${walletId}`}</span></div>
                        <div className="flex justify-between"><span className="text-slate-500 dark:text-slate-400">Current balance</span><span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{formatCurrency(Number(customerWallet?.balance ?? 0), baseCurrency)}</span></div>
                        <div className="flex justify-between border-t border-slate-200 pt-2 dark:border-white/10"><span className="text-slate-500 dark:text-slate-400">Deposit</span><span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">{formatCurrency(walletAmount, baseCurrency)}</span></div>
                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            disabled={walletBusy}
                            onClick={async () => {
                              if (!walletId) return;
                              setWalletBusy(true);
                              try {
                                await commercialApi.setWalletStatus(walletId, customerWallet?.status === 'frozen' ? 'active' : 'frozen');
                                triggerShortcutNotice?.('Wallet status updated');
                                setWallets(await commercialApi.listWallets());
                              } catch (e: any) {
                                triggerShortcutNotice?.(e?.message || 'Failed to update wallet', 'error');
                              } finally {
                                setWalletBusy(false);
                              }
                            }}
                            className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300"
                          >
                            {customerWallet?.status === 'frozen' ? 'Reactivate wallet' : 'Freeze wallet'}
                          </button>
                          <button
                            type="button"
                            disabled={walletBusy || !depositToAccountId}
                            onClick={async () => {
                              if (!walletId) return;
                              const raw = window.prompt('Refund amount to bank', String(customerWallet?.balance ?? ''));
                              if (raw == null) return;
                              const amt = Number(raw);
                              if (!amt || amt <= 0) return;
                              setWalletBusy(true);
                              try {
                                await commercialApi.refundWallet(walletId, {
                                  customerId: Number(selectedCustomerId),
                                  amount: String(amt),
                                  bankAccountId: Number(depositToAccountId),
                                  idempotencyKey: `wallet-refund-${walletId}-${Date.now()}`,
                                });
                                triggerShortcutNotice?.(`Refunded ${formatCurrency(amt, baseCurrency)} to bank`);
                                setWallets(await commercialApi.listWallets());
                              } catch (e: any) {
                                triggerShortcutNotice?.(e?.message || 'Refund failed', 'error');
                              } finally {
                                setWalletBusy(false);
                              }
                            }}
                            className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300"
                          >
                            Refund to bank
                          </button>
                          <button
                            type="button"
                            disabled={walletBusy}
                            onClick={async () => {
                              if (!walletId) return;
                              const invRaw = window.prompt('Invoice ID to pay from wallet');
                              const invId = Number(invRaw);
                              if (!invId) return;
                              const amt = Number(window.prompt('Amount', String(customerWallet?.balance ?? '')) || 0);
                              if (!amt || amt <= 0) return;
                              setWalletBusy(true);
                              try {
                                await commercialApi.applyWalletToInvoice(walletId, { customerId: Number(selectedCustomerId), invoiceId: invId, amount: String(amt), idempotencyKey: `wallet-inv-${walletId}-${Date.now()}` });
                                triggerShortcutNotice?.(`Applied ${formatCurrency(amt, baseCurrency)} from wallet to invoice`);
                                setWallets(await commercialApi.listWallets());
                              } catch (e: any) {
                                triggerShortcutNotice?.(e?.message || 'Apply failed', 'error');
                              } finally {
                                setWalletBusy(false);
                              }
                            }}
                            className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300"
                          >
                            Apply to invoice
                          </button>
                          <button
                            type="button"
                            disabled={walletBusy}
                            onClick={async () => {
                              if (!walletId) return;
                              const cRaw = window.prompt('Contract ID to fund from wallet');
                              const cid = Number(cRaw);
                              if (!cid) return;
                              const amt = Number(window.prompt('Amount', String(customerWallet?.balance ?? '')) || 0);
                              if (!amt || amt <= 0) return;
                              setWalletBusy(true);
                              try {
                                await commercialApi.allocateWalletToContract(walletId, { customerId: Number(selectedCustomerId), contractId: cid, amount: String(amt), idempotencyKey: `wallet-ctr-${walletId}-${Date.now()}` });
                                triggerShortcutNotice?.(`Allocated ${formatCurrency(amt, baseCurrency)} from wallet to contract`);
                                setWallets(await commercialApi.listWallets());
                              } catch (e: any) {
                                triggerShortcutNotice?.(e?.message || 'Allocate failed', 'error');
                              } finally {
                                setWalletBusy(false);
                              }
                            }}
                            className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300"
                          >
                            Allocate to contract
                          </button>
                        </div>
                        {walletRecon.length > 0 && (
                          <div className="rounded-md bg-slate-50 p-2 text-[11px] dark:bg-white/5">
                            <div className="font-semibold text-slate-600 dark:text-slate-300">Reconciliation</div>
                            {walletRecon.slice(0, 3).map((r: any, i: number) => (
                              <div key={i} className="flex justify-between text-slate-500 dark:text-slate-400">
                                <span>{r.type || r.label || 'Item'}</span>
                                <span className="font-mono">{formatCurrency(Number(r.amount ?? r.balance ?? 0), baseCurrency)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        {walletTxns.length > 0 && (
                          <div>
                            <div className="text-[11px] font-semibold uppercase text-slate-500 dark:text-slate-400">Recent activity</div>
                            {walletTxns.slice(0, 5).map((t: any, i: number) => (
                              <div key={i} className="flex justify-between border-b border-slate-100 py-1 text-[11px] last:border-0 dark:border-white/5">
                                <span className="text-slate-500 dark:text-slate-400">{String(t.txn_date || t.created_at || '').slice(0, 10)} · {t.txn_type || t.type}</span>
                                <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{formatCurrency(Number(t.amount ?? 0), baseCurrency)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>Open invoices <span className="ml-1 text-[12.5px] font-medium text-slate-500 dark:text-slate-400">{selectedCustomer ? `for ${selectedCustomer.companyName || selectedCustomer.name}` : ''}</span></h3>
                    {customerInvoices.length > 0 && (
                      <div className="flex gap-1 text-[12.5px] font-semibold">
                        <button type="button" onClick={selectAll} className="px-1.5 text-brand-700 hover:underline">Select all</button>
                        <button type="button" onClick={clearAll} className="px-1.5 text-slate-500 hover:underline">Clear</button>
                      </div>
                    )}
                  </div>

                  {!selectedCustomerId ? (
                    <div className="rounded-[14px] border-[1.5px] border-dashed border-slate-300 p-7 text-center text-sm text-slate-500 dark:border-white/15 dark:text-slate-400">Select a customer to see their open invoices.</div>
                  ) : customerInvoices.length === 0 ? (
                    <div className="rounded-[14px] border-[1.5px] border-dashed border-slate-300 p-7 text-center text-sm text-slate-500 dark:border-white/15 dark:text-slate-400">This customer has no open invoices.</div>
                  ) : (
                    <div className="space-y-2">
                      {customerInvoices.map(inv => {
                        const a = allocations[String(inv.id)];
                        const bal = invoiceBalance(inv);
                        return (
                          <div key={inv.id} className={`grid grid-cols-[auto_1fr_auto] items-center gap-3 py-2.5 transition ${a?.checked ? 'bg-slate-50 dark:bg-white/[0.03]' : ''}`}>
                            <input type="checkbox" checked={!!a?.checked} onChange={() => toggleInvoice(inv)} className="h-[18px] w-[18px] accent-[#0f5c4f]" aria-label={`Pay invoice ${inv.invoiceNumber}`} />
                            <div className="min-w-0">
                              <div className="font-mono text-[13.5px] font-bold text-slate-900 dark:text-slate-100">{inv.invoiceNumber}</div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">{inv.invoiceDate}</div>
                              <div className="mt-0.5 text-xs font-semibold text-slate-700 dark:text-slate-300">Balance {formatCurrency(bal, displayCurrency)}</div>
                            </div>
                            <div className="relative w-[150px]">
                              <span className="absolute left-[11px] top-1/2 -translate-y-1/2 font-bold text-brand-700">{displaySymbol}</span>
                              <input type="number" min="0.01" step="0.01" value={a?.amount ?? bal} disabled={!a?.checked} onChange={e => setAllocAmount(String(inv.id), parseFloat(e.target.value) || 0)} className="w-full rounded-[10px] border border-slate-200 bg-white py-[11px] pl-7 pr-3 text-right font-mono font-bold text-slate-900 outline-none focus:border-brand-600 focus:ring-[3px] focus:ring-slate-200 disabled:bg-slate-100 disabled:text-slate-400 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100 dark:disabled:bg-white/[0.03]" aria-label={`Amount for invoice ${inv.invoiceNumber}`} />
                            </div>
                            <div className="col-start-2 col-end-4 -mt-1 justify-self-end">
                              <button type="button" onClick={() => { if (!a?.checked) toggleInvoice(inv); setAllocAmount(String(inv.id), bal); }} className="text-xs font-semibold text-brand-700 hover:underline dark:text-slate-300">Pay full balance</button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {error && <div className="px-6 pb-2"><InlineAlert tone="error">{error}</InlineAlert></div>}

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-2.5 dark:border-white/10 dark:bg-slate-900">
          <div className="mr-auto flex gap-4">
            <div><div className="text-2xs font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400">Amount paid</div><div className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">{formatCurrency(mode === 'wallet' ? walletAmount : amountPaid, mode === 'wallet' ? baseCurrency : displayCurrency)}</div></div>
            <div><div className="text-2xs font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400">Allocated</div><div className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">{formatCurrency(mode === 'wallet' ? walletAmount : totalAllocated, mode === 'wallet' ? baseCurrency : displayCurrency)}</div></div>
            {mode === 'invoices' && <div><div className="text-2xs font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400">To wallet</div><div className={`font-mono text-sm font-bold ${toWallet > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>{formatCurrency(toWallet, displayCurrency)}</div></div>}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={close} className="inline-flex h-8 items-center gap-2 rounded-[9px] border border-slate-200 bg-white px-4 text-body font-semibold text-slate-900 transition-colors hover:border-slate-300 hover:bg-slate-50 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/35 dark:border-white/10 dark:bg-slate-900 dark:text-white dark:hover:border-white/20 dark:hover:bg-white/[0.04]">Cancel</button>
            <button type="submit" form="payment-form" disabled={!canSubmit || submitting} className="inline-flex h-8 items-center gap-2 rounded-[9px] border border-[var(--teal)] bg-[linear-gradient(180deg,var(--teal2),var(--teal))] px-4 text-body font-semibold text-white shadow-[0_2px_0_rgba(0,0,0,0.25)] transition-transform active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--teal2)]/50 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none">
              <Save className="h-4 w-4" />
              {submitting ? 'Saving…' : mode === 'wallet' ? 'Deposit to Wallet' : 'Record payment & deposit'}
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
};

export default ReceivePaymentModal;