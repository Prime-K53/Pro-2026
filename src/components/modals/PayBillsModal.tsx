import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { formatCurrency } from '../../utils/currency';
import { commercialApi, ApiBill, ApiVendor } from '../../services/commercialApi';
import { accountingApi, ApiAccount } from '../../services/accountingApi';
import { CheckCircle2, DollarSign, Landmark, StickyNote } from 'lucide-react';
import {
  FormField,
  FormSection,
  InlineAlert,
  LoadingState,
  ModalBody,
  ModalHeader,
  ModalShell,
  SummaryRow,
} from '../common/ui';

export const PayBillsModal: React.FC = () => {
  const { isPayBillsOpen, setIsPayBillsOpen, companyProfile, triggerShortcutNotice } = useAccounting();
  const baseCurrency = companyProfile.currency || 'K';

  const [bills, setBills] = useState<ApiBill[]>([]);
  const [vendors, setVendors] = useState<ApiVendor[]>([]);
  const [bankAccounts, setBankAccounts] = useState<ApiAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedVendorId, setSelectedVendorId] = useState<string>('');
  const [allocations, setAllocations] = useState<Record<string, { checked: boolean; amount: number }>>({});
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0]);
  const [paymentMethod, setPaymentMethod] = useState<'Check' | 'ACH' | 'Credit Card'>('Check');
  const idemRef = useRef('');

  useEffect(() => {
    if (!isPayBillsOpen) return;
    idemRef.current = `billpay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    setLoading(true);
    setError(null);
    setSelectedVendorId('');
    setAllocations({});
    Promise.all([
      commercialApi.listBills().catch(() => [] as ApiBill[]),
      commercialApi.listVendors().catch(() => [] as ApiVendor[]),
      accountingApi.listAccounts(true).catch(() => [] as ApiAccount[]),
    ]).then(([bs, vs, accts]) => {
      const unpaid = bs.filter(b => b.status !== 'voided' && (b.balanceDue || 0) > 0);
      setBills(unpaid);
      setVendors(vs);
      const banks = accts.filter(a => a.account_type === 'Bank' || a.account_type === 'OtherCurrentAsset');
      setBankAccounts(banks);
      if (banks.length) setSelectedBankId(String(banks[0].id));
      setLoading(false);
    }).catch(err => { setError(err?.message || 'Failed to load data'); setLoading(false); });
  }, [isPayBillsOpen]);

  const vendorBills = useMemo(
    () => bills.filter(b => String(b.vendorId) === selectedVendorId),
    [bills, selectedVendorId]
  );
  const selectedVendor = vendors.find(v => String(v.id) === selectedVendorId) || null;
  const displayCurrency = vendorBills[0]?.currencyCode || baseCurrency;

  const totalAllocated = Object.values(allocations).reduce((s, a) => s + (a.checked ? Number(a.amount) || 0 : 0), 0);
  const checkedCount = Object.values(allocations).filter(a => a.checked).length;

  const handleVendorChange = (id: string) => {
    setSelectedVendorId(id);
    setAllocations({});
  };
  const toggleBill = (b: ApiBill) => {
    const key = String(b.id);
    setAllocations(prev => {
      const cur = prev[key];
      if (cur?.checked) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: { checked: true, amount: Number(b.balanceDue || 0) } };
    });
  };
  const setAllocAmount = (billId: string | number, amount: number) =>
    setAllocations(prev => ({ ...prev, [String(billId)]: { checked: true, amount } }));
  const selectAll = () => {
    const next: Record<string, { checked: boolean; amount: number }> = {};
    for (const b of vendorBills) next[String(b.id)] = { checked: true, amount: Number(b.balanceDue || 0) };
    setAllocations(next);
  };
  const clearAll = () => setAllocations({});

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVendorId || totalAllocated <= 0 || checkedCount === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await commercialApi.recordBillPayment({
        vendorId: Number(selectedVendorId),
        paymentDate,
        bankAccountId: selectedBankId ? Number(selectedBankId) : undefined,
        checkNumber: undefined,
        currencyCode: displayCurrency,
        exchangeRate: vendorBills[0]?.exchangeRate || 1,
        allocations: vendorBills
          .filter(b => allocations[String(b.id)]?.checked)
          .map(b => ({ billId: b.id, amount: String(allocations[String(b.id)].amount) })),
      }, idemRef.current);
      triggerShortcutNotice?.(`Disbursed ${formatCurrency(totalAllocated, displayCurrency)} to ${selectedVendor?.companyName || 'vendor'}`);
      setIsPayBillsOpen(false);
    } catch (err: any) {
      setError(err?.message || 'Bill payment failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell open={isPayBillsOpen} onClose={() => setIsPayBillsOpen(false)} titleId="pay-bills-title" size="4xl">
      <ModalHeader
        title="Pay Bills"
        subtitle="Select a vendor, then tick the bills to settle (multi-bill allocation)"
        icon={<DollarSign className="h-5 w-5" strokeWidth={1.75} />}
        tone="amber"
        titleId="pay-bills-title"
        onClose={() => setIsPayBillsOpen(false)}
      />
      <form id="pay-bills-form" onSubmit={handlePay} className="flex min-h-0 flex-1 flex-col">
        {loading && <div className="p-5"><LoadingState label="Loading unpaid vendor bills…" rows={3} /></div>}
        {error && <div className="px-5 pt-2"><InlineAlert tone="error" onDismiss={() => setError(null)}>{error}</InlineAlert></div>}

        {!loading && bills.length === 0 && (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div className="text-body font-semibold text-slate-800 dark:text-slate-100">No open vendor bills</div>
            <p className="mt-1.5 max-w-sm text-body text-slate-500 dark:text-slate-400">All vendor bills are paid in full.</p>
          </div>
        )}

        {!loading && bills.length > 0 && (
          <ModalBody columns={2}>
            {/* LEFT: payment details */}
            <div className="space-y-4">
              <FormSection title="Payment Details" icon={<Landmark className="h-3 w-3" />} aside>
                <div className="space-y-2.5">
                  <FormField label="Vendor" required>
                    <select value={selectedVendorId} onChange={e => handleVendorChange(e.target.value)} className="app-input" required>
                      <option value="">-- Select a vendor --</option>
                      {vendors.map(v => (
                        <option key={v.id} value={v.id}>
                          {v.companyName || v.name} ({bills.filter(b => String(b.vendorId) === String(v.id)).length} open)
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Payment Account" required>
                    <select value={selectedBankId} onChange={e => setSelectedBankId(e.target.value)} className="app-input" required>
                      {bankAccounts.map(b => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                    </select>
                  </FormField>
                  <FormField label="Payment Date" required>
                    <input type="date" value={paymentDate} onChange={e => setPaymentDate(e.target.value)} className="app-input" required />
                  </FormField>
                  <FormField label="Method">
                    <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value as any)} className="app-input">
                      <option value="Check">Check</option>
                      <option value="ACH">ACH / Electronic Transfer</option>
                      <option value="Credit Card">Credit Card</option>
                    </select>
                  </FormField>
                </div>
              </FormSection>
              <FormSection title="Summary" icon={<StickyNote className="h-3 w-3" />} aside>
                <SummaryRow label="Bills selected" value={String(checkedCount)} />
                <SummaryRow label="Total to disburse" value={formatCurrency(totalAllocated, displayCurrency)} tone="rose" emphasis />
              </FormSection>
            </div>

            {/* RIGHT: vendor open bills */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-body font-semibold text-slate-800 dark:text-slate-100">
                  Open Bills {selectedVendor ? `— ${selectedVendor.companyName || selectedVendor.name}` : ''}
                </div>
                {vendorBills.length > 0 && (
                  <div className="flex gap-2 text-2xs font-semibold">
                    <button type="button" onClick={selectAll} className="text-brand-600 hover:underline">Select all</button>
                    <button type="button" onClick={clearAll} className="text-slate-500 hover:underline">Clear</button>
                  </div>
                )}
              </div>
              {!selectedVendorId && (
                <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-body text-slate-500 dark:border-white/15">
                  Select a vendor to see their open bills.
                </div>
              )}
              {selectedVendorId && vendorBills.length === 0 && (
                <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-body text-slate-500 dark:border-white/15">
                  This vendor has no open bills.
                </div>
              )}
              <div className="space-y-2">
                {vendorBills.map(b => {
                  const a = allocations[String(b.id)];
                  return (
                    <div key={b.id} className={`flex items-center gap-3 rounded-lg border p-2.5 ${a?.checked ? 'border-amber-300 bg-amber-50/40 dark:border-amber-500/30 dark:bg-amber-500/5' : 'border-slate-200 dark:border-white/10'}`}>
                      <input type="checkbox" checked={!!a?.checked} onChange={() => toggleBill(b)} className="h-4 w-4 shrink-0 accent-amber-600" aria-label={`Pay bill ${b.billNumber}`} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-body font-semibold text-slate-800 dark:text-slate-100">{b.billNumber}</span>
                          <span className="text-2xs text-slate-500 dark:text-slate-400">due {b.dueDate}</span>
                        </div>
                        <div className="text-2xs text-slate-500 dark:text-slate-400">Balance {formatCurrency(Number(b.balanceDue || 0), displayCurrency)}</div>
                      </div>
                      <input type="number" min="0.01" step="0.01" value={a?.amount ?? b.balanceDue ?? 0} disabled={!a?.checked} onChange={e => setAllocAmount(String(b.id), parseFloat(e.target.value) || 0)} className="app-input w-32 font-mono disabled:opacity-50" aria-label={`Amount for bill ${b.billNumber}`} />
                    </div>
                  );
                })}
              </div>
            </div>
          </ModalBody>
        )}

        <div className="modal-foot flex flex-wrap items-center justify-between gap-3 border-t border-[#dfe7e5] px-[22px] py-3.5 dark:border-white/10">
          <span className="modal-status">{checkedCount} bill{checkedCount === 1 ? '' : 's'} selected</span>
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={() => setIsPayBillsOpen(false)} className="btn btn-secondary modal-btn-secondary">Cancel</button>
            <button type="submit" form="pay-bills-form" disabled={checkedCount === 0 || submitting} className="btn modal-btn-danger">
              {submitting ? 'Processing…' : `Pay ${checkedCount} bill${checkedCount === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
};

export default PayBillsModal;