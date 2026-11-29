import React, { useEffect, useRef, useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { useAuth } from '../../context/AuthContext';
import { accountingApi, ApiAccount } from '../../services/accountingApi';
import { formatCurrency, getCurrencySymbol } from '../../utils/currency';
import { X, Plus, Trash2, CheckCircle2, AlertTriangle, Save, Loader2, FileText } from 'lucide-react';

interface DraftLine {
  id: string;
  accountId: string;
  description: string;
  basis: 'both' | 'accrual' | 'cash';
  debitStr: string;
  creditStr: string;
}

function parseCents(val: string): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100);
}

export const JournalEntryModal: React.FC = () => {
  const {
    isJournalEntryOpen,
    setIsJournalEntryOpen,
    companyProfile,
    triggerShortcutNotice,
  } = useAccounting();
  const { activeCompany } = useAuth();
  const currency = companyProfile.currency || 'K';
  const currencySymbol = getCurrencySymbol(currency);

  const [accounts, setAccounts] = useState<ApiAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [reference, setReference] = useState('');
  const [memo, setMemo] = useState('Month-end depreciation & accrual adjustment');
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const draftKeyRef = useRef<string>('');

  const [lines, setLines] = useState<DraftLine[]>([
    { id: 'jl-1', accountId: '', description: '', basis: 'both', debitStr: '', creditStr: '' },
    { id: 'jl-2', accountId: '', description: '', basis: 'both', debitStr: '', creditStr: '' },
  ]);

  useEffect(() => {
    if (!isJournalEntryOpen) return;
    setErrorMsg(null);
    draftKeyRef.current = `je-ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    let cancelled = false;
    setLoadingAccounts(true);
    accountingApi
      .listAccounts(false)
      .then(list => {
        if (cancelled) return;
        setAccounts(list);
        setLines(prev => {
          const defaultDr = list.find(a => a.code === '6300') || list[0];
          const defaultCr = list.find(a => a.code === '1590') || list[1] || list[0];
          return prev.map((l, idx) => {
            if (l.accountId && list.some(a => String(a.id) === l.accountId)) return l;
            if (idx === 0 && defaultDr) return { ...l, accountId: String(defaultDr.id) };
            if (idx === 1 && defaultCr) return { ...l, accountId: String(defaultCr.id) };
            return { ...l, accountId: list[0] ? String(list[0].id) : '' };
          });
        });
      })
      .catch(err => {
        if (!cancelled) setErrorMsg(err?.message || 'Failed to load Chart of Accounts');
      })
      .finally(() => {
        if (!cancelled) setLoadingAccounts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isJournalEntryOpen, activeCompany?.id]);

  // Static hook order: the dialog is dismissible with Escape even though the
  // component returns early while closed.
  useEffect(() => {
    if (!isJournalEntryOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsJournalEntryOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isJournalEntryOpen, setIsJournalEntryOpen]);

  if (!isJournalEntryOpen) return null;

  const updateLine = (id: string, patch: Partial<DraftLine>) => {
    setLines(prev => prev.map(l => (l.id === id ? { ...l, ...patch } : l)));
  };

  const addLine = () => {
    setLines(prev => [
      ...prev,
      {
        id: `jl-${Date.now()}-${prev.length}`,
        accountId: accounts[0] ? String(accounts[0].id) : '',
        description: '',
        basis: 'both',
        debitStr: '',
        creditStr: '',
      },
    ]);
  };

  const removeLine = (id: string) => {
    if (lines.length > 2) {
      setLines(prev => prev.filter(l => l.id !== id));
    }
  };

  const totalDebitCents = lines.reduce((sum, l) => sum + parseCents(l.debitStr), 0);
  const totalCreditCents = lines.reduce((sum, l) => sum + parseCents(l.creditStr), 0);
  const totalDebits = totalDebitCents / 100;
  const totalCredits = totalCreditCents / 100;
  const difference = Math.abs(totalDebitCents - totalCreditCents) / 100;
  const allHaveAccounts = lines.every(l => Number(l.accountId) > 0 && (parseCents(l.debitStr) > 0 || parseCents(l.creditStr) > 0));
  const isBalanced = totalDebitCents > 0 && totalDebitCents === totalCreditCents && allHaveAccounts;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isBalanced || submitting) return;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const result = await accountingApi.postJournal({
        txnDate: date,
        description: memo.trim(),
        reference: reference.trim() || undefined,
        isAdjusting,
        idempotencyKey: draftKeyRef.current,
        lines: lines.map(l => ({
          accountId: Number(l.accountId),
          debit: l.debitStr.trim() ? l.debitStr.trim() : '0',
          credit: l.creditStr.trim() ? l.creditStr.trim() : '0',
          description: l.description.trim() || undefined,
          basis: l.basis,
        })),
      });

      triggerShortcutNotice(
        `Posted ${result.entry.entryNumber} (${formatCurrency(totalDebits, currency)}) to General Ledger`
      );
      setIsJournalEntryOpen(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to post journal entry');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="journal-entry-title"
        className="modal-themed flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-[18px] border border-[#dfe7e5] bg-white shadow-[0_30px_80px_rgba(8,40,38,0.28)] dark:border-white/10 dark:bg-[#0e2425]"
      >
        {/* Header */}
        <div className="modal-head flex flex-wrap items-center justify-between gap-3 border-b border-[#dfe7e5] px-[22px] py-4 dark:border-white/10">
          <div className="flex min-w-0 items-center gap-3">
            <span className="head-icon grid h-10 w-10 shrink-0 place-items-center rounded-[11px] border border-white/25 bg-white/15 text-white">
              <FileText className="h-5 w-5" strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <h2 id="journal-entry-title" className="text-[22px] leading-tight tracking-[0.2px]">
                Make Journal Entry
              </h2>
              <p className="mt-0.5 text-caption leading-relaxed opacity-80">
                Post a balanced double-entry adjustment to the general ledger
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsJournalEntryOpen(false)}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] text-white transition-colors"
            aria-label="Close journal entry dialog"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-body">
            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-800 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-200"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <div className="font-medium">{errorMsg}</div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#dfe7e5] bg-[#fbfaf6] p-4 md:grid-cols-12 dark:border-white/10 dark:bg-white/[0.03]">
              <div className="space-y-1 md:col-span-3">
                <label htmlFor="journal-date" className="app-label">Entry date</label>
                <input
                  id="journal-date"
                  type="date"
                  value={date}
                  onChange={e => setDate(e.target.value)}
                  className="app-input font-mono"
                  required
                />
              </div>
              <div className="space-y-1 md:col-span-3">
                <label htmlFor="journal-reference" className="app-label">Reference (optional)</label>
                <input
                  id="journal-reference"
                  type="text"
                  value={reference}
                  onChange={e => setReference(e.target.value)}
                  placeholder="e.g. ADJ-2026-11"
                  className="app-input font-mono"
                />
              </div>
              <div className="space-y-1 md:col-span-6">
                <label htmlFor="journal-memo" className="app-label">Memo / description</label>
                <input
                  id="journal-memo"
                  type="text"
                  value={memo}
                  onChange={e => setMemo(e.target.value)}
                  placeholder="Reason for this adjustment…"
                  className="app-input"
                  required
                />
              </div>
              <div className="flex items-center justify-between gap-3 pt-1 md:col-span-12">
                <label className="inline-flex cursor-pointer select-none items-center gap-2 text-[#5d7573] dark:text-[#8faba8]">
                  <input
                    type="checkbox"
                    checked={isAdjusting}
                    onChange={e => setIsAdjusting(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-[#14706b]"
                  />
                  <span className="font-medium">Mark as adjusting entry</span>
                  <span className="text-2xs">
                    Permitted in soft-closed periods and filterable in adjusted reports
                  </span>
                </label>
                {loadingAccounts && (
                  <span className="inline-flex items-center gap-1.5 text-[#5d7573] dark:text-[#8faba8]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Loading accounts…
                  </span>
                )}
              </div>
            </div>

            {/* Lines Table */}
            <div className="surface overflow-hidden">
              <div className="grid grid-cols-12 gap-2 border-b border-[#dfe7e5] bg-[#fbfaf6] px-3 py-2 text-2xs font-semibold uppercase tracking-[0.1em] text-[#5d7573] dark:border-white/10 dark:bg-white/[0.03] dark:text-[#8faba8]">
                <div className="col-span-4">Account</div>
                <div className="col-span-3">Line memo</div>
                <div className="col-span-1">Basis</div>
                <div className="col-span-2 text-right">Debit ({currencySymbol})</div>
                <div className="col-span-2 text-right">Credit ({currencySymbol})</div>
              </div>

              <div className="divide-y divide-dashed divide-[#dfe7e5] dark:divide-white/10">
                {lines.map(line => (
                  <div key={line.id} className="grid grid-cols-12 items-center gap-2 p-2.5 text-body">
                    <div className="col-span-4">
                      <select
                        value={line.accountId}
                        onChange={e => updateLine(line.id, { accountId: e.target.value })}
                        className="app-input"
                        aria-label="Account"
                        required
                      >
                        <option value="">Select account…</option>
                        {accounts.map(acc => (
                          <option key={acc.id} value={String(acc.id)}>
                            {acc.code ? `${acc.code} - ` : ''}{acc.name} ({acc.account_type})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-span-3">
                      <input
                        type="text"
                        value={line.description}
                        onChange={e => updateLine(line.id, { description: e.target.value })}
                        placeholder="Line memo…"
                        aria-label="Line memo"
                        className="app-input"
                      />
                    </div>

                    <div className="col-span-1">
                      <select
                        value={line.basis}
                        onChange={e => updateLine(line.id, { basis: e.target.value as 'both' | 'accrual' | 'cash' })}
                        className="app-input !px-1.5 text-2xs"
                        aria-label="Accounting basis"
                      >
                        <option value="both">Both</option>
                        <option value="accrual">Accrual</option>
                        <option value="cash">Cash</option>
                      </select>
                    </div>

                    <div className="col-span-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.debitStr}
                        onChange={e => {
                          const v = e.target.value;
                          updateLine(line.id, {
                            debitStr: v,
                            creditStr: Number(v) > 0 ? '' : line.creditStr,
                          });
                        }}
                        placeholder="0.00"
                        aria-label="Debit amount"
                        className="app-input text-right font-mono tabular-nums"
                      />
                    </div>

                    <div className="col-span-2 flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.creditStr}
                        onChange={e => {
                          const v = e.target.value;
                          updateLine(line.id, {
                            creditStr: v,
                            debitStr: Number(v) > 0 ? '' : line.debitStr,
                          });
                        }}
                        placeholder="0.00"
                        aria-label="Credit amount"
                        className="app-input text-right font-mono tabular-nums"
                      />
                      {lines.length > 2 && (
                        <button
                          type="button"
                          onClick={() => removeLine(line.id)}
                          className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-400"
                          aria-label="Remove line"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="border-t border-[#dfe7e5] bg-[#fbfaf6] p-2 dark:border-white/10 dark:bg-white/[0.03]">
                <button
                  type="button"
                  onClick={addLine}
                  className="flex items-center gap-1.5 px-2 py-1 text-2xs font-semibold text-[#14706b] hover:text-[#0f4c4a] dark:text-[#2aa39b] dark:hover:text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add split line</span>
                </button>
              </div>
            </div>

            {/* Trial Balance Footer indicator */}
            <div className="modal-paper flex flex-wrap items-center justify-between gap-3 p-4 font-mono text-caption">
              <div className="flex items-center gap-2">
                {isBalanced ? (
                  <>
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      Balanced and ready to post
                    </span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
                    <span className="font-semibold text-amber-700 dark:text-amber-400">
                      {totalDebitCents === 0
                        ? 'Enter debit and credit amounts on at least two accounts'
                        : !allHaveAccounts
                        ? 'Every non-zero line must select an active account'
                        : `Out of balance by ${formatCurrency(difference, currency)}`}
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-6 tabular-nums">
                <div>
                  <span className="mr-2 font-sans text-[#5d7573] dark:text-[#8faba8]">Total debits</span>
                  <span className="font-semibold text-[#0f2b2a] dark:text-[#e6f1ef]">
                    {formatCurrency(totalDebits, currency)}
                  </span>
                </div>
                <div>
                  <span className="mr-2 font-sans text-[#5d7573] dark:text-[#8faba8]">Total credits</span>
                  <span className="font-semibold text-[#0f2b2a] dark:text-[#e6f1ef]">
                    {formatCurrency(totalCredits, currency)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="modal-foot flex flex-wrap items-center justify-between gap-3 border-t border-[#dfe7e5] px-[22px] py-3.5 dark:border-white/10">
            <span className="modal-status">
              {isBalanced ? 'Debits equal credits' : 'Entry is not balanced yet'}
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setIsJournalEntryOpen(false)}
                className="btn btn-secondary modal-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!isBalanced || submitting}
                className="btn modal-btn-primary"
              >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                <span>{submitting ? 'Posting…' : 'Post Journal Entry'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
