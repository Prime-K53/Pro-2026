import React, { useState, useEffect, useRef } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { formatCurrency } from '../../utils/currency';
import {
  Search,
  FileText,
  Receipt,
  Users,
  Building2,
  Package,
  BookOpen,
  Sparkles,
  CreditCard,
  Scale,
  X,
  ArrowRight,
  Printer,
  FileSpreadsheet,
  Calculator,
  FolderOpen,
  ShoppingCart,
  Zap,
} from 'lucide-react';

export const CommandPalette: React.FC = () => {
  const {
    isCommandPaletteOpen,
    setIsCommandPaletteOpen,
    setCurrentView,
    setIsNewInvoiceOpen,
    setIsEnterBillOpen,
    setIsWriteCheckOpen,
    setIsReceivePaymentOpen,
    setIsOcrScannerOpen,
    setIsPosModalOpen,
    invoices,
    customers,
    vendors,
    inventoryItems,
    accounts,
    companyProfile,
  } = useAccounting();
  const currency = companyProfile.currency || 'K';

  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isCommandPaletteOpen) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isCommandPaletteOpen]);

  if (!isCommandPaletteOpen) return null;

  const lower = query.toLowerCase().trim();

  // Filter actions
  const actions = [
    {
      id: 'act-pos',
      title: 'Open Full POS Terminal',
      subtitle: 'Point-of-Sale checkout with live inventory, promo codes, referrals & multi-tender',
      icon: ShoppingCart,
      handler: () => {
        setIsPosModalOpen(true);
        setIsCommandPaletteOpen(false);
      },
    },
    {
      id: 'act-smart-ops',
      title: 'Open Smart Operations Hub',
      subtitle: 'Marketing messages, WhatsApp price cards, referrals & promotions',
      icon: Zap,
      handler: () => {
        setCurrentView('smart-operations');
        setIsCommandPaletteOpen(false);
      },
    },
    {
      id: 'act-invoice',
      title: 'Create New Invoice',
      subtitle: 'Shortcut: Alt+N',
      icon: FileText,
      handler: () => {
        setIsNewInvoiceOpen(true);
        setIsCommandPaletteOpen(false);
      },
    },
    {
      id: 'act-bill',
      title: 'Enter Vendor Bill',
      subtitle: 'Shortcut: Alt+B',
      icon: Receipt,
      handler: () => {
        setIsEnterBillOpen(true);
        setIsCommandPaletteOpen(false);
      },
    },
    {
      id: 'act-check',
      title: 'Write Check',
      subtitle: 'Shortcut: Alt+W',
      icon: CreditCard,
      handler: () => {
        setIsWriteCheckOpen(true);
        setIsCommandPaletteOpen(false);
      },
    },
    {
      id: 'act-payment',
      title: 'Receive Customer Payment',
      subtitle: 'Apply payments against open invoices',
      icon: FileText,
      handler: () => {
        setIsReceivePaymentOpen(true);
        setIsCommandPaletteOpen(false);
      },
    },
    {
      id: 'act-ocr',
      title: 'AI Receipt OCR Scanner',
      subtitle: 'Scan receipt image and auto-extract expenses',
      icon: Sparkles,
      handler: () => {
        setIsOcrScannerOpen(true);
        setIsCommandPaletteOpen(false);
      },
    },
    {
      id: 'act-quick-print',
      title: 'Open Quick Photocopy & Type/Print Desk',
      subtitle: 'Raw-material paper & toner costing with manual selling price & real profit',
      icon: Calculator,
      handler: () => {
        setCurrentView('quick-print');
        setIsCommandPaletteOpen(false);
      },
    },
    {
      id: 'act-examinations',
      title: 'Open Examination Printing Module',
      subtitle: 'Schedule class/subject papers & create consolidated school invoices',
      icon: Printer,
      handler: () => {
        setCurrentView('examinations');
        setIsCommandPaletteOpen(false);
      },
    },
    {
      id: 'act-contracts',
      title: 'Open School Printing Contracts',
      subtitle: 'Prepaid lump-sum retainers & 2–5 assessment deductions',
      icon: FileSpreadsheet,
      handler: () => {
        setCurrentView('contracts');
        setIsCommandPaletteOpen(false);
      },
    },
    {
      id: 'act-documents',
      title: 'Open All Documents Center',
      subtitle: 'Unified invoices, quotes, contracts, exams & uploaded files vault',
      icon: FolderOpen,
      handler: () => {
        setCurrentView('documents');
        setIsCommandPaletteOpen(false);
      },
    },
    {
      id: 'act-payroll',
      title: 'Open Payroll Center',
      subtitle: 'Run payroll, view pay stubs & Form 941',
      icon: Users,
      handler: () => {
        setCurrentView('payroll');
        setIsCommandPaletteOpen(false);
      },
    },
    {
      id: 'act-reconcile',
      title: 'Reconcile Bank Statement',
      subtitle: `Match cleared transactions to ${formatCurrency(0, currency)} difference`,
      icon: Scale,
      handler: () => {
        setCurrentView('reconciliation');
        setIsCommandPaletteOpen(false);
      },
    },
    {
      id: 'act-reports',
      title: 'Financial Reports Center',
      subtitle: 'P&L, Balance Sheet, Cash Flow, Trial Balance',
      icon: BookOpen,
      handler: () => {
        setCurrentView('reports');
        setIsCommandPaletteOpen(false);
      },
    },
  ].filter(
    a => !lower || a.title.toLowerCase().includes(lower) || a.subtitle.toLowerCase().includes(lower)
  );

  // Filter records
  const matchingInvoices = invoices.filter(
    i =>
      !lower ||
      i.invoiceNumber.toLowerCase().includes(lower) ||
      customers.find(c => c.id === i.customerId)?.companyName.toLowerCase().includes(lower)
  ).slice(0, 4);

  const matchingCustomers = customers.filter(
    c =>
      !lower ||
      c.name.toLowerCase().includes(lower) ||
      c.companyName.toLowerCase().includes(lower)
  ).slice(0, 4);

  const matchingVendors = vendors.filter(
    v =>
      !lower ||
      v.name.toLowerCase().includes(lower) ||
      v.companyName.toLowerCase().includes(lower)
  ).slice(0, 4);

  const matchingItems = inventoryItems.filter(
    i =>
      !lower ||
      i.name.toLowerCase().includes(lower) ||
      i.sku.toLowerCase().includes(lower)
  ).slice(0, 4);

  const matchingAccounts = accounts.filter(
    a =>
      !lower ||
      a.name.toLowerCase().includes(lower) ||
      a.code.includes(lower)
  ).slice(0, 4);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 p-4 pt-20 backdrop-blur-sm">
      <div className="modal-themed flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-[18px] border border-[#dfe7e5] bg-white shadow-[0_30px_80px_rgba(8,40,38,0.28)] dark:border-white/10 dark:bg-[#0e2425]">
        <div className="modal-head flex items-start justify-between gap-3 border-b border-[#dfe7e5] px-[22px] py-4 dark:border-white/10">
          <div className="flex min-w-0 items-start gap-3">
            <span className="head-icon grid h-10 w-10 shrink-0 place-items-center rounded-[11px] border border-white/25 bg-white/15 text-white">
              <Search className="h-5 w-5" strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <h2 className="text-[22px] leading-tight tracking-[0.2px]">Command Palette</h2>
              <p className="mt-0.5 text-caption leading-relaxed opacity-80">
                Search actions, customers, vendors, accounts and transactions
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsCommandPaletteOpen(false)}
            aria-label="Close"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] text-white transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Search Input */}
        <div className="flex items-center gap-3 border-b border-[#dfe7e5] bg-[#fbfaf6] px-4 py-2.5 dark:border-white/10 dark:bg-white/[0.03]">
          <Search className="h-4 w-4 shrink-0 text-[#5d7573] dark:text-[#8faba8]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Type a command, transaction number, customer, vendor or account…"
            className="border-0 bg-transparent text-body text-[#0f2b2a] placeholder:text-[#8faba8] focus:shadow-none focus:outline-none dark:text-[#e6f1ef]"
            onKeyDown={e => {
              if (e.key === 'Escape') setIsCommandPaletteOpen(false);
            }}
          />
        </div>

        {/* Results List */}
        <div className="overflow-y-auto p-2 space-y-4 text-body">
          {/* Quick Actions */}
          {actions.length > 0 && (
            <div>
              <div className="px-3 py-1 text-2xs font-bold text-slate-400 uppercase tracking-wider">
                Quick Actions
              </div>
              <div className="space-y-1">
                {actions.map(act => {
                  const Icon = act.icon;
                  return (
                    <button
                      key={act.id}
                      onClick={act.handler}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-left transition-colors group"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-7 h-7 rounded-md bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 group-hover:bg-amber-400 group-hover:text-slate-950 transition-colors">
                          <Icon className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="font-semibold text-slate-800 dark:text-slate-200">
                            {act.title}
                          </div>
                          <div className="text-2xs text-slate-500">{act.subtitle}</div>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-slate-600 dark:group-hover:text-slate-300 transition-colors" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Invoices */}
          {matchingInvoices.length > 0 && (
            <div>
              <div className="px-3 py-1 text-2xs font-bold text-slate-400 uppercase tracking-wider">
                Invoices
              </div>
              <div className="space-y-1">
                {matchingInvoices.map(inv => {
                  const cust = customers.find(c => c.id === inv.customerId);
                  return (
                    <button
                      key={inv.id}
                      onClick={() => {
                        setCurrentView('invoices');
                        setIsCommandPaletteOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                    >
                      <div className="flex items-center gap-2">
                        <FileText className="w-3.5 h-3.5 text-blue-500" />
                        <span className="font-semibold font-mono">{inv.invoiceNumber}</span>
                        <span className="text-slate-600 dark:text-slate-400">· {cust?.companyName}</span>
                      </div>
                      <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300 font-semibold">
                        {formatCurrency(inv.total, currency)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Customers */}
          {matchingCustomers.length > 0 && (
            <div>
              <div className="px-3 py-1 text-2xs font-bold text-slate-400 uppercase tracking-wider">
                Customers
              </div>
              <div className="space-y-1">
                {matchingCustomers.map(cust => (
                  <button
                    key={cust.id}
                    onClick={() => {
                      setCurrentView('customers');
                      setIsCommandPaletteOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <Users className="w-3.5 h-3.5 text-emerald-500" />
                      <span className="font-semibold">{cust.companyName}</span>
                      <span className="text-slate-500">({cust.name})</span>
                    </div>
                    <div className="font-mono tabular-nums text-blue-600 dark:text-blue-400 font-semibold">
                      Bal: {formatCurrency(cust.balance, currency)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Vendors */}
          {matchingVendors.length > 0 && (
            <div>
              <div className="px-3 py-1 text-2xs font-bold text-slate-400 uppercase tracking-wider">
                Vendors
              </div>
              <div className="space-y-1">
                {matchingVendors.map(v => (
                  <button
                    key={v.id}
                    onClick={() => {
                      setCurrentView('vendors');
                      setIsCommandPaletteOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <Building2 className="w-3.5 h-3.5 text-amber-500" />
                      <span className="font-semibold">{v.companyName}</span>
                    </div>
                    <div className="font-mono tabular-nums text-rose-600 dark:text-rose-400 font-semibold">
                      Due: {formatCurrency(v.balance, currency)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Chart of Accounts */}
          {matchingAccounts.length > 0 && (
            <div>
              <div className="px-3 py-1 text-2xs font-bold text-slate-400 uppercase tracking-wider">
                Chart of Accounts
              </div>
              <div className="space-y-1">
                {matchingAccounts.map(acc => (
                  <button
                    key={acc.id}
                    onClick={() => {
                      setCurrentView('accounts');
                      setIsCommandPaletteOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <BookOpen className="w-3.5 h-3.5 text-indigo-500" />
                      <span className="font-mono font-bold text-slate-500">{acc.code}</span>
                      <span className="font-medium">{acc.name}</span>
                    </div>
                    <div className="font-mono tabular-nums font-semibold">
                      {formatCurrency(acc.balance, currency)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer shortcuts helper */}
        <div className="modal-foot flex items-center justify-between gap-3 border-t border-[#dfe7e5] bg-[#fbfaf6] px-4 py-2.5 text-2xs text-[#5d7573] dark:border-white/10 dark:bg-white/[0.03] dark:text-[#8faba8]">
          <div className="flex items-center gap-2">
            <span>Navigation</span>
            <kbd className="rounded border border-[#dfe7e5] bg-white px-1 text-2xs dark:border-white/10 dark:bg-[#0e2425]">Esc to close</kbd>
          </div>
          <span>Global index</span>
        </div>
      </div>
    </div>
  );
};
