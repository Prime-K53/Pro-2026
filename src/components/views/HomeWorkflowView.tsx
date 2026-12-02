import React from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { STOCKED_ITEM_TYPES } from '../../types/accounting';
import { formatCurrency } from '../../utils/currency';
import { Button, MetricTile, PageHeader, PageShell, Panel } from '../common/ui';
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  BarChart3,
  BookOpen,
  Building2,
  Calculator,
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard,
  DollarSign,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  GitMerge,
  Landmark,
  Package,
  PenLine,
  Printer,
  Receipt,
  Scale,
  Sparkles,
  Users,
} from 'lucide-react';

/* ---------------------------------------------------------------------------
   Flow primitives — shared node/connector/tile building blocks so every
   stage of the navigator reads the same way (visual only, no logic).
   --------------------------------------------------------------------------- */

type FlowTone = 'brand' | 'cyan' | 'indigo' | 'emerald' | 'amber' | 'rose' | 'slate';

const TONE_ICON: Record<FlowTone, string> = {
  brand: 'bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300',
  cyan: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-500/15 dark:text-cyan-300',
  indigo: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300',
  emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300',
  amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300',
  rose: 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300',
  slate: 'bg-slate-100 text-slate-600 dark:bg-white/[0.08] dark:text-slate-300',
};

const TONE_BORDER: Record<FlowTone, string> = {
  brand: 'hover:border-brand-400 dark:hover:border-brand-500/60',
  cyan: 'hover:border-cyan-400 dark:hover:border-cyan-500/60',
  indigo: 'hover:border-indigo-400 dark:hover:border-indigo-500/60',
  emerald: 'hover:border-emerald-400 dark:hover:border-emerald-500/60',
  amber: 'hover:border-amber-400 dark:hover:border-amber-500/60',
  rose: 'hover:border-rose-400 dark:hover:border-rose-500/60',
  slate: 'hover:border-slate-400 dark:hover:border-white/25',
};

const TONE_FEATURED: Record<FlowTone, string> = {
  brand: 'border-brand-500/70 bg-brand-50/60 ring-1 ring-brand-500/25 dark:bg-brand-500/[0.08] dark:ring-brand-500/30',
  cyan: 'border-cyan-500/70 bg-cyan-50/60 ring-1 ring-cyan-500/25 dark:bg-cyan-500/[0.08] dark:ring-cyan-500/30',
  indigo: 'border-indigo-500/70 bg-indigo-50/60 ring-1 ring-indigo-500/25 dark:bg-indigo-500/[0.08] dark:ring-indigo-500/30',
  emerald: 'border-emerald-500/70 bg-emerald-50/60 ring-1 ring-emerald-500/25 dark:bg-emerald-500/[0.08] dark:ring-emerald-500/30',
  amber: 'border-amber-500/70 bg-amber-50/60 ring-1 ring-amber-500/25 dark:bg-amber-500/[0.08] dark:ring-amber-500/30',
  rose: 'border-rose-500/70 bg-rose-50/60 ring-1 ring-rose-500/25 dark:bg-rose-500/[0.08] dark:ring-rose-500/30',
  slate: 'border-slate-400 bg-slate-100/70 ring-1 ring-slate-400/25 dark:bg-white/[0.06] dark:ring-white/15',
};

const FlowNode: React.FC<{
  icon: React.ReactNode;
  label: string;
  meta: React.ReactNode;
  onClick: () => void;
  tone?: FlowTone;
  featured?: boolean;
  shortcut?: string;
  alert?: boolean;
}> = ({ icon, label, meta, onClick, tone = 'slate', featured = false, shortcut, alert = false }) => (
  <button
    type="button"
    onClick={onClick}
    className={`group flex min-h-[112px] min-w-[124px] flex-1 flex-col items-center justify-center gap-1.5 rounded-lg border px-3 py-3.5 text-center transition-all duration-150 hover:-translate-y-0.5 hover:shadow-card-hover active:scale-[0.98] ${
      featured ? TONE_FEATURED[tone] : `border-slate-200 bg-white dark:border-white/10 dark:bg-slate-900 ${TONE_BORDER[tone]}`
    }`}
  >
    <span
      className={`flex h-10 w-10 items-center justify-center rounded-lg transition-transform duration-150 group-hover:scale-110 ${TONE_ICON[tone]}`}
      aria-hidden="true"
    >
      {icon}
    </span>
    <span
      className={`leading-tight ${
        featured ? 'text-[13px] font-extrabold text-slate-900 dark:text-white' : 'text-[12.5px] font-bold text-slate-900 dark:text-white'
      }`}
    >
      {label}
    </span>
    <span
      className={`text-2xs font-mono ${
        alert ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'
      }`}
    >
      {meta}
    </span>
    {shortcut && <kbd className="menu-kbd">{shortcut}</kbd>}
  </button>
);

const CONNECTOR: Record<'brand' | 'amber' | 'emerald' | 'slate', { stroke: string; fill: string }> = {
  brand: { stroke: 'stroke-brand-400 dark:stroke-brand-500', fill: 'fill-brand-500 dark:fill-brand-500' },
  amber: { stroke: 'stroke-amber-400 dark:stroke-amber-500', fill: 'fill-amber-500 dark:fill-amber-500' },
  emerald: { stroke: 'stroke-emerald-400 dark:stroke-emerald-500', fill: 'fill-emerald-500 dark:fill-emerald-500' },
  slate: { stroke: 'stroke-slate-300 dark:stroke-slate-600', fill: 'fill-slate-400 dark:fill-slate-500' },
};

const FlowConnector: React.FC<{ tone?: keyof typeof CONNECTOR }> = ({ tone = 'brand' }) => {
  const c = CONNECTOR[tone];
  return (
    <div className="flex shrink-0 items-center justify-center py-0.5 lg:w-10 lg:py-0" aria-hidden="true">
      <svg className="hidden lg:block" width="40" height="16" viewBox="0 0 40 16" fill="none">
        <path d="M1 8h27" strokeWidth="2" strokeLinecap="round" className={`${c.stroke} flow-connector-animated`} />
        <path d="M27 3.5 36 8l-9 4.5z" className={c.fill} />
      </svg>
      <svg className="lg:hidden" width="14" height="18" viewBox="0 0 14 18" fill="none">
        <path d="M7 1v11" strokeWidth="2" strokeLinecap="round" className={`${c.stroke} flow-connector-animated`} />
        <path d="M2.5 10.5 7 16l4.5-5.5z" className={c.fill} />
      </svg>
    </div>
  );
};

const FlowCanvas: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="bg-workbench-grid rounded-lg border border-slate-200/80 p-3 dark:border-white/[0.06] sm:p-4">
    <div className="flex flex-col gap-1.5 lg:flex-row lg:items-center lg:gap-0">{children}</div>
  </div>
);

const FlowTile: React.FC<{
  icon: React.ReactNode;
  title: string;
  meta: React.ReactNode;
  tone: FlowTone;
  onClick: () => void;
}> = ({ icon, title, meta, tone, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`group flex items-start gap-3 rounded-lg border border-slate-200 bg-white p-4 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-card-hover active:scale-[0.99] dark:border-white/10 dark:bg-slate-900 ${TONE_BORDER[tone]}`}
  >
    <span
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-transform duration-150 group-hover:scale-110 ${TONE_ICON[tone]}`}
      aria-hidden="true"
    >
      {icon}
    </span>
    <span className="min-w-0 flex-1">
      <span className="flex items-center gap-1 text-[13px] font-bold text-slate-900 dark:text-white">
        {title}
        <ArrowUpRight
          className="h-3.5 w-3.5 shrink-0 text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 dark:text-slate-500"
          aria-hidden="true"
        />
      </span>
      <span className="mt-1 block text-2xs leading-relaxed text-slate-500 dark:text-slate-400">{meta}</span>
    </span>
  </button>
);

const QUICK_KEYS: Array<{ label: string; key: string }> = [
  { label: 'New invoice', key: 'Alt+N' },
  { label: 'Enter bill', key: 'Alt+B' },
  { label: 'Write check', key: 'Alt+W' },
  { label: 'Payroll', key: 'Alt+P' },
  { label: 'Reports', key: 'Alt+R' },
  { label: 'Command palette', key: 'Ctrl+K' },
];

/* ---------------------------------------------------------------------------
   Flow Navigator
   --------------------------------------------------------------------------- */

export const HomeWorkflowView: React.FC = () => {
  const {
    setCurrentView,
    setIsNewInvoiceOpen,
    setIsReceivePaymentOpen,
    setIsEnterBillOpen,
    setIsPayBillsOpen,
    setIsWriteCheckOpen,
    setIsOcrScannerOpen,
    invoices,
    bills,
    accounts,
    employees,
    inventoryItems,
    quickPrintJobs,
    examPapers,
    printingContracts,
    companyProfile,
  } = useAccounting();
  const currency = companyProfile.currency || 'K';

  const unpaidInvoices = invoices.filter(i => i.balanceDue > 0);
  const totalAr = unpaidInvoices.reduce((sum, i) => sum + i.balanceDue, 0);

  const unpaidBills = bills.filter(b => b.balanceDue > 0);
  const totalAp = unpaidBills.reduce((sum, b) => sum + b.balanceDue, 0);

  const lowStockCount = inventoryItems.filter(
    i => STOCKED_ITEM_TYPES.includes(i.type) && i.onHand <= i.reorderPoint
  ).length;
  const readyExamsCount = examPapers.filter(p => p.status === 'completed').length;
  const activeContractsCount = printingContracts.filter(c => c.status === 'active').length;

  const today = new Date().toISOString().slice(0, 10);
  const overdueInvoices = unpaidInvoices.filter(i => i.dueDate && i.dueDate < today);
  const overdueBills = unpaidBills.filter(b => b.dueDate && b.dueDate < today);
  const overdueInvoiceValue = overdueInvoices.reduce((sum, i) => sum + i.balanceDue, 0);
  const overdueBillValue = overdueBills.reduce((sum, b) => sum + b.balanceDue, 0);

  const attentionItems = [
    {
      id: 'overdue-invoices',
      label: 'Overdue receivables',
      hint: 'Past due, still unpaid',
      count: overdueInvoices.length,
      amount: overdueInvoiceValue,
      view: 'invoices',
      icon: <FileText className="h-4 w-4" />,
      tone: 'rose' as const,
    },
    {
      id: 'overdue-bills',
      label: 'Overdue payables',
      hint: 'Past due supplier bills',
      count: overdueBills.length,
      amount: overdueBillValue,
      view: 'bills',
      icon: <Receipt className="h-4 w-4" />,
      tone: 'amber' as const,
    },
    {
      id: 'low-stock',
      label: 'Low stock',
      hint: 'At or below reorder point',
      count: lowStockCount,
      amount: 0,
      view: 'inventory',
      icon: <Package className="h-4 w-4" />,
      tone: 'amber' as const,
    },
    {
      id: 'ready-to-bill',
      label: 'Ready to bill',
      hint: 'Completed exam papers',
      count: readyExamsCount,
      amount: 0,
      view: 'examinations',
      icon: <FileCheck2 className="h-4 w-4" />,
      tone: 'emerald' as const,
    },
  ];

  const ATTENTION_TONE: Record<'rose' | 'amber' | 'emerald', { tile: string; value: string; hover: string }> = {
    rose: {
      tile: 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300',
      value: 'text-rose-700 dark:text-rose-300',
      hover: 'hover:border-rose-300/80 dark:hover:border-rose-500/30',
    },
    amber: {
      tile: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300',
      value: 'text-amber-700 dark:text-amber-300',
      hover: 'hover:border-amber-300/80 dark:hover:border-amber-500/30',
    },
    emerald: {
      tile: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300',
      value: 'text-emerald-700 dark:text-emerald-300',
      hover: 'hover:border-emerald-300/80 dark:hover:border-emerald-500/30',
    },
  };

  const operatingAccount = accounts.find(a => a.id === companyProfile.defaultBankAccountId);
  const cashOnHand = operatingAccount ? operatingAccount.balance : 0;

  return (
    <PageShell>
      <PageHeader
        title="Flow Navigator"
        subtitle="Follow the money from job intake to financial statements — jump into any stage to create transactions, move stock, or reconcile the books."
        icon={<GitMerge className="h-4.5 w-4.5" />}
        actions={
          <>
            <Button size="sm" variant="secondary" icon={<Sparkles className="h-3.5 w-3.5" />} onClick={() => setIsOcrScannerOpen(true)}>
              Receipt Scanner
            </Button>
            <Button size="sm" variant="secondary" icon={<BarChart3 className="h-3.5 w-3.5" />} onClick={() => setCurrentView('reports')}>
              Reports (Alt+R)
            </Button>
            <Button size="sm" variant="primary" icon={<FileText className="h-3.5 w-3.5" />} onClick={() => setIsNewInvoiceOpen(true)}>
              New Invoice (Alt+N)
            </Button>
          </>
        }
      />

      {/* KPI strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button type="button" onClick={() => setCurrentView('banking')} className="text-left">
          <MetricTile
            label="Operating Cash"
            value={formatCurrency(cashOnHand, currency)}
            hint={operatingAccount ? `${operatingAccount.code} · ${operatingAccount.name}` : 'No default bank account'}
            icon={<Landmark className="h-4.5 w-4.5" />}
            tone="emerald"
          />
        </button>
        <button type="button" onClick={() => setCurrentView('invoices')} className="text-left">
          <MetricTile
            label="Open Receivables (A/R)"
            value={formatCurrency(totalAr, currency)}
            hint={`${unpaidInvoices.length} unpaid customer invoice${unpaidInvoices.length === 1 ? '' : 's'}`}
            icon={<FileText className="h-4.5 w-4.5" />}
            tone="blue"
          />
        </button>
        <button type="button" onClick={() => setCurrentView('bills')} className="text-left">
          <MetricTile
            label="Open Payables (A/P)"
            value={formatCurrency(totalAp, currency)}
            hint={`${unpaidBills.length} pending supplier bill${unpaidBills.length === 1 ? '' : 's'}`}
            icon={<Receipt className="h-4.5 w-4.5" />}
            tone="rose"
          />
        </button>
        <button type="button" onClick={() => setCurrentView('examinations')} className="text-left">
          <MetricTile
            label="Ready to Bill"
            value={readyExamsCount}
            hint={`Exam papers completed · ${activeContractsCount} active contract${activeContractsCount === 1 ? '' : 's'}`}
            icon={<FileCheck2 className="h-4.5 w-4.5" />}
            tone="amber"
          />
        </button>
      </div>

      {/* Actionable exceptions — surfaced before the stage-by-stage flows. */}
      <Panel
        title="Needs attention"
        description="Open exceptions worth a decision today. Select one to jump straight into the module that clears it."
        icon={<AlertTriangle className="h-4 w-4" />}
        bodyClassName="p-3"
      >
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {attentionItems.map(item => {
            const tone = ATTENTION_TONE[item.tone];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setCurrentView(item.view)}
                className={`group flex items-center gap-3 rounded-xl border border-slate-200/80 bg-white p-3 text-left transition-colors hover:bg-slate-50/70 dark:border-white/10 dark:bg-slate-900 dark:hover:bg-white/[0.04] ${tone.hover}`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tone.tile}`}
                  aria-hidden="true"
                >
                  {item.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {item.label}
                  </span>
                  <span className="mt-0.5 flex items-baseline gap-1.5">
                    <span className={`font-mono text-lg font-bold tabular-nums ${item.count > 0 ? tone.value : 'text-slate-400 dark:text-slate-500'}`}>
                      {item.count}
                    </span>
                    {item.amount !== undefined && item.amount > 0 && (
                      <span className="truncate font-mono text-2xs text-slate-500 dark:text-slate-400">
                        {formatCurrency(item.amount, currency)}
                      </span>
                    )}
                    {item.count === 0 && (
                      <span className="text-2xs text-slate-400 dark:text-slate-500">clear</span>
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-2xs text-slate-400 dark:text-slate-500">
                    {item.hint}
                  </span>
                </span>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500 dark:text-slate-600"
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      </Panel>

      {/* 01. Customers & Accounts Receivable */}
      <Panel
        title="01 · Customers & Accounts Receivable"
        description="Job intake → invoicing → cash application."
        icon={<Users className="h-4 w-4 text-brand-600 dark:text-brand-400" />}
        actions={
          <Button size="sm" variant="secondary" icon={<Users className="h-3.5 w-3.5" />} onClick={() => setCurrentView('customers')}>
            Customer Center
          </Button>
        }
        bodyClassName="p-4"
      >
        <FlowCanvas>
          <FlowNode
            icon={<Calculator className="h-5 w-5" />}
            label="Quick Print Desk"
            meta={`${quickPrintJobs.length} jobs logged`}
            tone="cyan"
            onClick={() => setCurrentView('quick-print')}
          />
          <FlowConnector tone="brand" />
          <FlowNode
            icon={<Printer className="h-5 w-5" />}
            label="Examination Print"
            meta={`${readyExamsCount} ready to bill`}
            tone="indigo"
            onClick={() => setCurrentView('examinations')}
          />
          <FlowConnector tone="brand" />
          <FlowNode
            icon={<FileSpreadsheet className="h-5 w-5" />}
            label="Printing Contracts"
            meta={`${activeContractsCount} active retainers`}
            tone="brand"
            onClick={() => setCurrentView('contracts')}
          />
          <FlowConnector tone="brand" />
          <FlowNode
            icon={<FileText className="h-5 w-5" />}
            label="Create Invoices"
            meta={`${unpaidInvoices.length} open`}
            tone="brand"
            featured
            shortcut="Alt+N"
            onClick={() => setIsNewInvoiceOpen(true)}
          />
          <FlowConnector tone="brand" />
          <FlowNode
            icon={<DollarSign className="h-5 w-5" />}
            label="Receive Payments"
            meta="Apply to A/R"
            tone="emerald"
            onClick={() => setIsReceivePaymentOpen(true)}
          />
        </FlowCanvas>
      </Panel>

      {/* 02. Vendors, Inventory & Payables */}
      <Panel
        title="02 · Vendors, Perpetual Inventory & Payables"
        description="Purchase stock → capture supplier bills → disburse cash."
        icon={<Building2 className="h-4 w-4 text-amber-600 dark:text-amber-400" />}
        actions={
          <Button size="sm" variant="secondary" icon={<Building2 className="h-3.5 w-3.5" />} onClick={() => setCurrentView('vendors')}>
            Vendor Center
          </Button>
        }
        bodyClassName="p-4"
      >
        <FlowCanvas>
          <FlowNode
            icon={<Package className="h-5 w-5" />}
            label="Receive Stock"
            meta={lowStockCount > 0 ? `${lowStockCount} low stock` : `${inventoryItems.length} SKUs`}
            tone="amber"
            alert={lowStockCount > 0}
            onClick={() => setCurrentView('inventory')}
          />
          <FlowConnector tone="amber" />
          <FlowNode
            icon={<Receipt className="h-5 w-5" />}
            label="Enter Bills"
            meta={`${unpaidBills.length} open`}
            tone="amber"
            featured
            shortcut="Alt+B"
            onClick={() => setIsEnterBillOpen(true)}
          />
          <FlowConnector tone="amber" />
          <FlowNode
            icon={<CreditCard className="h-5 w-5" />}
            label="Pay Bills"
            meta="Batch disbursement"
            tone="rose"
            onClick={() => setIsPayBillsOpen(true)}
          />
          <FlowConnector tone="amber" />
          <FlowNode
            icon={<PenLine className="h-5 w-5" />}
            label="Write Checks"
            meta="Manual disbursement"
            tone="brand"
            shortcut="Alt+W"
            onClick={() => setIsWriteCheckOpen(true)}
          />
        </FlowCanvas>
      </Panel>

      {/* 03. Employees & US Payroll */}
      <Panel
        title="03 · Employees & US Payroll Engine"
        description="Capture hours → run payroll → stay ahead of filings."
        icon={<Banknote className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />}
        actions={
          <Button size="sm" variant="secondary" icon={<Banknote className="h-3.5 w-3.5" />} onClick={() => setCurrentView('payroll')}>
            Payroll Center
          </Button>
        }
        bodyClassName="p-4"
      >
        <FlowCanvas>
          <FlowNode
            icon={<Clock className="h-5 w-5" />}
            label="Employee Hours"
            meta={`${employees.length} active staff`}
            tone="emerald"
            onClick={() => setCurrentView('payroll')}
          />
          <FlowConnector tone="emerald" />
          <FlowNode
            icon={<DollarSign className="h-5 w-5" />}
            label="Pay Employees"
            meta="FIT · FICA · deductions"
            tone="emerald"
            featured
            shortcut="Alt+P"
            onClick={() => setCurrentView('payroll')}
          />
          <FlowConnector tone="emerald" />
          <FlowNode
            icon={<FileCheck2 className="h-5 w-5" />}
            label="Tax Forms & Filings"
            meta="941 · 940 · W-2 · 1099"
            tone="indigo"
            onClick={() => setCurrentView('tax-forms')}
          />
        </FlowCanvas>
      </Panel>

      {/* 04. Banking, GL & Statements */}
      <Panel
        title="04 · Banking, General Ledger & Statements"
        description="Register, reconcile, and report — the books close here."
        icon={<CheckCircle2 className="h-4 w-4 text-slate-600 dark:text-slate-400" />}
        actions={
          <Button size="sm" variant="secondary" icon={<BarChart3 className="h-3.5 w-3.5" />} onClick={() => setCurrentView('reports')}>
            Report Center (Alt+R)
          </Button>
        }
        bodyClassName="p-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <FlowTile
            icon={<BookOpen className="h-4.5 w-4.5" />}
            title="Chart of Accounts"
            meta={`${accounts.length} GAAP accounts & journal lines`}
            tone="indigo"
            onClick={() => setCurrentView('accounts')}
          />
          <FlowTile
            icon={<Landmark className="h-4.5 w-4.5" />}
            title="Check Register"
            meta="Real-time cleared transaction register"
            tone="brand"
            onClick={() => setCurrentView('banking')}
          />
          <FlowTile
            icon={<Scale className="h-4.5 w-4.5" />}
            title="Reconcile Accounts"
            meta={`Balance statement delta to ${formatCurrency(0, currency)}`}
            tone="emerald"
            onClick={() => setCurrentView('reconciliation')}
          />
          <FlowTile
            icon={<BarChart3 className="h-4.5 w-4.5" />}
            title="Financial Statements"
            meta="Accrual & Cash P&L, Balance Sheet"
            tone="amber"
            onClick={() => setCurrentView('reports')}
          />
        </div>
      </Panel>

      {/* Shortcut legend */}
      <div className="surface flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="text-2xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Quick keys</span>
          {QUICK_KEYS.map(k => (
            <span key={k.label} className="inline-flex items-center gap-1.5 text-2xs text-slate-600 dark:text-slate-300">
              {k.label}
              <kbd className="menu-kbd">{k.key}</kbd>
            </span>
          ))}
        </div>
        <div className="flex items-center gap-1.5 text-2xs font-mono text-slate-500 dark:text-slate-400">
          <span>Server-backed ledger</span>
          <span aria-hidden="true">·</span>
          <span>{companyProfile.accountingMethod === 'accrual' ? 'Accrual basis' : 'Cash basis'}</span>
        </div>
      </div>
    </PageShell>
  );
};
