import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { useAuth } from '../../context/AuthContext';
import { formatCurrency } from '../../utils/currency';
import { quoteApi, ApiQuote, ApiQuoteDetail } from '../../services/quoteApi';
import { commercialApi } from '../../services/commercialApi';
import { openInvoiceRecord } from '../../services/recordNavigation';
import { appDialog } from '../../design-system';
import {
  Loader2,
  Plus,
  FileText,
  AlertTriangle,
  Trash2,
  Eye,
  Pencil,
  Printer,
  Download,
  Copy,
  Receipt,
  ShoppingCart,
} from 'lucide-react';
import { PageHeader, PageShell } from '../common/ui';
import { RowActionMenu, RowActionItem } from '../common/RowActionMenu';
import { NewQuoteModal } from '../modals/NewQuoteModal';
import { QuoteDetailsWorkspace } from './QuoteDetailsWorkspace';
import { openQuotationPreview, downloadQuotationPdf } from './quotationDocument';
import { STATUS_TONE, statusLabel } from './quoteEditorParts';
/**
 * Quotations list view. A single click on a row opens the dedicated
 * Quotation Details Workspace (in place of the list, so filters, search and
 * sorting survive a trip there and back); the ⋯ menu carries contextual
 * actions; the existing editor is reached through Edit.
 */
export const QuotesView: React.FC = () => {
  const { companyProfile, triggerShortcutNotice, openPrimePreview, setCurrentView } = useAccounting();
  const { hasPermission } = useAuth();
  const currency = companyProfile.currency || 'K';
  const canWrite = hasPermission('estimates:write');
  const canConvertInvoice = hasPermission('invoices:write');

  const [catalogItems, setCatalogItems] = useState<any[]>([]);
  const [quotes, setQuotes] = useState<ApiQuote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [detail, setDetail] = useState<ApiQuoteDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editOnOpen, setEditOnOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'sent' | 'accepted' | 'rejected' | 'declined' | 'expired' | 'converted_to_sales_order'>('all');
  const [mixFilter, setMixFilter] = useState<'all' | 'stock' | 'custom_print' | 'deposit'>('all');
  const [sortKey, setSortKey] = useState<'date' | 'quote_number' | 'customer' | 'total' | 'status'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedIds, setSelectedIds] = useState<Record<number, boolean>>({});

  // Guards a double-click from firing a second (conflicting) load.
  const openingRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setQuotes(await quoteApi.list());
    } catch (err: any) {
      setError(err?.message || 'Failed to load quotes');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    (async () => {
      try {
        const inv = await commercialApi.listInventory().catch(() => []);
        setCatalogItems((inv || []).filter((i: any) => ['printed_product', 'stationery', 'printing_service'].includes(String(i.item_type || i.itemType || '').toLowerCase())));
      } catch {
        // Non-fatal: the revision editor simply has no catalogue to choose from.
      }
    })();
  }, []);

  const openQuote = async (id: number, opts: { edit?: boolean } = {}) => {
    if (openingRef.current) return; // double-click guard
    if (detail?.quote.id === id) return;
    openingRef.current = true;
    setDetailLoading(true);
    setEditOnOpen(Boolean(opts.edit));
    setError(null);
    try {
      const loaded = await quoteApi.get(id);
      setDetail(loaded);
    } catch (err: any) {
      setError(err?.message || 'Failed to load quotation');
      setDetail(null);
    } finally {
      setDetailLoading(false);
      openingRef.current = false;
    }
  };

  const handleBack = () => {
    setDetail(null);
    setEditOnOpen(false);
  };

  const handleDetailUpdated = (updated: ApiQuoteDetail) => {
    setDetail(updated);
  };

  const handleDelete = async (id: number) => {
    const ok = await appDialog.confirm({
      title: 'Delete quotation',
      message: 'Delete this quotation? This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    setError(null);
    try {
      await quoteApi.delete(id);
      triggerShortcutNotice('Quotation deleted');
      setDetail(null);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Failed to delete quotation');
      throw e;
    }
  };

  const rowPrint = async (id: number) => {
    try {
      await openQuotationPreview({ openPrimePreview, currency }, id);
    } catch (e: any) {
      setError(e?.message || 'Failed to prepare quotation preview');
    }
  };

  const rowDownload = async (id: number) => {
    try {
      const fileName = await downloadQuotationPdf({ openPrimePreview, currency, companyProfile }, id);
      triggerShortcutNotice(`Downloaded ${fileName}`);
    } catch (e: any) {
      setError(e?.message || 'Failed to download quotation PDF');
    }
  };

  const rowConvertToInvoice = async (id: number) => {
    const ok = await appDialog.confirm({
      title: 'Convert to invoice',
      message: 'Create an invoice from this quotation? It will be locked against further edits.',
      confirmLabel: 'Convert',
    });
    if (!ok) return;
    try {
      const res = await quoteApi.convert(id);
      triggerShortcutNotice(
        res?.idempotentReplay ? 'Already converted — no duplicate invoice created' : 'Quotation converted to invoice'
      );
      await load();
    } catch (e: any) {
      setError(e?.message || 'Failed to convert quotation');
    }
  };

  const rowConvertToSalesOrder = async (id: number) => {
    try {
      const res = await quoteApi.convertToSalesOrder(id);
      const so = (res as any)?.salesOrder;
      triggerShortcutNotice(`Quotation #${id} converted to Sales Order ${so?.salesOrderNumber || ''}`);
      await load();
      if (so?.id) setCurrentView('sales-orders');
    } catch (e: any) {
      setError(e?.message || 'Failed to convert quotation to sales order');
    }
  };

  const rowDuplicate = async (id: number) => {
    try {
      const created = await quoteApi.duplicate(id);
      triggerShortcutNotice(`Duplicated as ${created.quote.quote_number}`);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Failed to duplicate quotation');
    }
  };

  const rowMenuItems = (q: ApiQuote): RowActionItem[] => {
    const items: RowActionItem[] = [
      { id: 'view', label: 'View details', icon: <Eye className="w-3.5 h-3.5" />, onClick: () => void openQuote(q.id) },
    ];
    if (canWrite && ['draft', 'sent', 'accepted'].includes(q.status)) {
      items.push({ id: 'edit', label: 'Edit quotation', icon: <Pencil className="w-3.5 h-3.5" />, onClick: () => void openQuote(q.id, { edit: true }) });
    }
    items.push({ id: 'print', label: 'Print', icon: <Printer className="w-3.5 h-3.5" />, onClick: () => void rowPrint(q.id) });
    items.push({ id: 'download', label: 'Download PDF', icon: <Download className="w-3.5 h-3.5" />, onClick: () => void rowDownload(q.id) });
    if (canWrite && q.status === 'accepted') {
      if (canConvertInvoice) {
        items.push({ id: 'convert-invoice', label: 'Convert to Invoice', icon: <Receipt className="w-3.5 h-3.5" />, onClick: () => void rowConvertToInvoice(q.id) });
      }
      items.push({ id: 'convert-so', label: 'Convert to Sales Order', icon: <ShoppingCart className="w-3.5 h-3.5" />, onClick: () => void rowConvertToSalesOrder(q.id) });
    }
    if (canWrite && ['accepted', 'declined', 'expired'].includes(q.status)) {
      items.push({ id: 'duplicate', label: 'Duplicate', icon: <Copy className="w-3.5 h-3.5" />, onClick: () => void rowDuplicate(q.id) });
    }
    if (q.status === 'converted' && q.invoice_id != null) {
      items.push({
        id: 'open-invoice',
        label: `Open invoice ${q.invoice_number || ''}`.trim(),
        icon: <Receipt className="w-3.5 h-3.5" />,
        onClick: () => { openInvoiceRecord(q.invoice_id as number); setCurrentView('invoices'); },
      });
    }
    if (q.status === 'converted_to_sales_order') {
      items.push({ id: 'open-so', label: 'Open sales order', icon: <ShoppingCart className="w-3.5 h-3.5" />, onClick: () => setCurrentView('sales-orders') });
    }
    if (canWrite && ['draft', 'sent', 'declined', 'expired'].includes(q.status)) {
      items.push({
        id: 'delete',
        label: 'Delete',
        icon: <Trash2 className="w-3.5 h-3.5" />,
        danger: true,
        dividerBefore: true,
        onClick: () => { void handleDelete(q.id).catch(() => undefined); },
      });
    }
    return items;
  };

  const visibleQuotes = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = quotes.filter(q => {
      const statusOk = statusFilter === 'all'
        ? true
        : statusFilter === 'rejected'
          ? (q.status === 'declined' || String(q.status) === 'rejected')
          : q.status === statusFilter;
      const mixOk = mixFilter === 'all'
        ? true
        : mixFilter === 'stock'
          ? Boolean((q as any).has_stock)
          : mixFilter === 'custom_print'
            ? Boolean((q as any).has_custom_print)
            : Boolean((q as any).has_deposit);
      const termOk = !term || [q.quote_number, q.title, q.customer_name, q.status].some(v => String(v || '').toLowerCase().includes(term));
      return statusOk && mixOk && termOk;
    });
    const dir = sortDir === 'asc' ? 1 : -1;
    return filtered.sort((a, b) => {
      let av: any; let bv: any;
      if (sortKey === 'total') { av = Number(a.total || 0); bv = Number(b.total || 0); }
      else if (sortKey === 'customer') { av = String(a.customer_name || '').toLowerCase(); bv = String(b.customer_name || '').toLowerCase(); }
      else if (sortKey === 'status') { av = String(a.status || ''); bv = String(b.status || ''); }
      else if (sortKey === 'quote_number') { av = String(a.quote_number || ''); bv = String(b.quote_number || ''); }
      else { av = String((a as any).created_at || a.valid_until || a.quote_number || ''); bv = String((b as any).created_at || b.valid_until || b.quote_number || ''); }
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return 0;
    });
  }, [quotes, search, statusFilter, mixFilter, sortKey, sortDir]);

  return (
    <PageShell>
      <PageHeader title="Quotations" subtitle="Versioned commercial quotations (quotation → job)." icon={<FileText className="h-5 w-5" />} actions={
        !detail && (
          <button onClick={() => setShowForm(true)} className="btn btn-primary">
            <Plus className="w-4 h-4" /> New Quotation
          </button>
        )
      } />

      {detail ? (
        <QuoteDetailsWorkspace
          detail={detail}
          initialEdit={editOnOpen}
          onBack={handleBack}
          onUpdated={handleDetailUpdated}
          reloadList={load}
          onDelete={handleDelete}
          catalogItems={catalogItems}
        />
      ) : (
        <>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2 items-center">
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search quote #, customer, title, status..." className="flex-1 min-w-[220px] bg-slate-50 dark:bg-slate-850 border border-slate-300 dark:border-slate-700 rounded px-3 py-1.5 text-xs" />
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as any)} className="bg-slate-50 dark:bg-slate-850 border border-slate-300 dark:border-slate-700 rounded px-2 py-1.5 text-xs">
            <option value="all">All statuses</option><option value="draft">Draft</option><option value="sent">Sent</option><option value="accepted">Accepted</option><option value="rejected">Rejected</option><option value="expired">Expired</option><option value="converted_to_sales_order">Converted to SO</option>
          </select>
          <select value={mixFilter} onChange={e => setMixFilter(e.target.value as any)} className="bg-slate-50 dark:bg-slate-850 border border-slate-300 dark:border-slate-700 rounded px-2 py-1.5 text-xs">
            <option value="all">All line mixes</option><option value="stock">Has stock lines</option><option value="custom_print">Has custom print lines</option><option value="deposit">Has deposit terms</option>
          </select>
          <select value={`${sortKey}:${sortDir}`} onChange={e => { const [k, d] = e.target.value.split(':'); setSortKey(k as any); setSortDir(d as any); }} className="bg-slate-50 dark:bg-slate-850 border border-slate-300 dark:border-slate-700 rounded px-2 py-1.5 text-xs">
            <option value="date:desc">Newest</option><option value="date:asc">Oldest</option><option value="quote_number:asc">Quote # A-Z</option><option value="quote_number:desc">Quote # Z-A</option><option value="customer:asc">Customer A-Z</option><option value="total:desc">Total high-low</option><option value="total:asc">Total low-high</option><option value="status:asc">Status</option>
          </select>
          {(search || statusFilter !== 'all' || mixFilter !== 'all') && <button type="button" onClick={() => { setSearch(''); setStatusFilter('all'); setMixFilter('all'); }} className="text-xs text-blue-600 font-semibold">Reset filters</button>}
        </div>
        {Object.values(selectedIds).some(Boolean) && (
          <div className="flex flex-wrap gap-2 items-center text-xs bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
            <span className="font-semibold">{Object.values(selectedIds).filter(Boolean).length} selected</span>
            <button type="button" onClick={() => { const ids = Object.entries(selectedIds).filter(([, v]) => v).map(([k]) => Number(k)); const rows = quotes.filter(q => ids.includes(q.id)); const csv = ['Quote,Customer,Status,Total', ...rows.map(r => `"${r.quote_number}","${r.customer_name || ''}","${r.status}","${r.total}"`)].join('\n'); const blob = new Blob([csv], { type: 'text/csv' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'quotations.csv'; a.click(); }} className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">Export CSV</button>
            <button type="button" onClick={() => setSelectedIds({})} className="px-2 py-1 rounded text-slate-500">Clear</button>
          </div>
        )}
      </div>
      {error && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs">
          <AlertTriangle className="w-4 h-4 shrink-0" /><span>{error}</span>
        </div>
      )}

      <NewQuoteModal
        open={showForm}
        onClose={() => setShowForm(false)}
        onCreated={async created => {
          setDetail(created);
          setEditOnOpen(false);
          await load();
        }}
      />

      {detailLoading ? (
        <div className="p-10 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Opening quotation...
        </div>
      ) : loading ? (
        <div className="p-10 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading quotes...
        </div>
      ) : quotes.length === 0 ? (
        <div className="p-10 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col items-center gap-2 text-xs text-slate-500">
          <FileText className="w-6 h-6" /><span>No quotes yet.</span>
          <button type="button" onClick={() => setShowForm(true)} className="btn btn-primary mt-2">Create first quotation</button>
        </div>
      ) : visibleQuotes.length === 0 ? (
        <div className="p-10 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col items-center gap-2 text-xs text-slate-500">
          <FileText className="w-6 h-6" /><span>No quotes match the active filters.</span>
          <button type="button" onClick={() => { setSearch(''); setStatusFilter('all'); setMixFilter('all'); }} className="text-blue-600 font-semibold">Reset filters</button>
        </div>
      ) : (
        <div className="surface">
          <table className="data-table w-full">
            <thead>
              <tr>
                <th className="w-8"><input type="checkbox" checked={visibleQuotes.length > 0 && visibleQuotes.every(q => selectedIds[q.id])} onChange={e => { const on = e.target.checked; setSelectedIds(prev => { const n = { ...prev }; visibleQuotes.forEach(q => { n[q.id] = on; }); return n; }); }} /></th>
                {([['quote_number', 'Number'], ['date', 'Date'], ['customer', 'Customer'], ['total', 'Total'], ['status', 'Status']]).map(([k, label]) => (
                  <th key={k} className={k === 'total' ? 'text-right cursor-pointer select-none' : 'text-left cursor-pointer select-none'} onClick={() => { if (sortKey === k) setSortDir(d => d === 'asc' ? 'desc' : 'asc'); else { setSortKey(k as any); setSortDir(k === 'total' || k === 'date' ? 'desc' : 'asc'); } }}>
                    {label}{sortKey === k ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
                  </th>
                ))}
                <th className="text-left">Mix</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleQuotes.map(q => (
                <tr
                  key={q.id}
                  className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-850/50"
                  onClick={() => void openQuote(q.id)}
                  onDoubleClick={e => e.stopPropagation()}
                  data-testid={`quote-row-${q.id}`}
                >
                  <td onClick={e => e.stopPropagation()}><input type="checkbox" checked={!!selectedIds[q.id]} onChange={e => setSelectedIds(p => ({ ...p, [q.id]: e.target.checked }))} /></td>
                  <td>
                    <button
                      type="button"
                      className="font-mono font-bold text-blue-600 hover:underline"
                      onClick={e => { e.stopPropagation(); void openQuote(q.id); }}
                    >
                      {q.quote_number}
                    </button>
                  </td>
                  <td className="text-slate-500">{q.created_at ? String(q.created_at).slice(0, 10) : (q.valid_until || '—')}</td>
                  <td>{q.customer_name || '—'}</td>
                  <td className="text-right tabular-nums font-mono">{formatCurrency(Number(q.total), currency)}</td>
                  <td><span className={`rounded-full px-2 py-0.5 text-2xs font-bold capitalize ${STATUS_TONE[q.status] || ''}`}>{statusLabel(q.status)}</span></td>
                  <td className="text-2xs text-slate-500">{[q.has_stock ? 'stock' : null, q.has_custom_print ? 'custom' : null, q.has_deposit ? 'deposit' : null].filter(Boolean).join(', ') || '—'}</td>
                  <td className="text-right">
                    <div className="flex justify-end gap-1.5" onClick={e => e.stopPropagation()}>
                      <button type="button" onClick={() => void openQuote(q.id)} className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-2xs font-semibold">View</button>
                      {canWrite && q.status === 'accepted' && <button type="button" onClick={() => void rowConvertToSalesOrder(q.id)} className="px-2 py-1 rounded bg-teal-50 text-teal-700 dark:bg-teal-900/20 dark:text-teal-300 text-2xs font-semibold">Convert to SO</button>}
                      {q.status === 'converted_to_sales_order' && <button type="button" onClick={() => setCurrentView('sales-orders')} className="px-2 py-1 rounded bg-teal-50 text-teal-700 dark:bg-teal-900/20 dark:text-teal-300 text-2xs font-semibold">Open SO</button>}
                      {canWrite && ['draft', 'sent', 'declined', 'expired'].includes(q.status) && <button type="button" onClick={() => void handleDelete(q.id).catch(() => undefined)} className="px-2 py-1 rounded text-rose-600 text-2xs font-semibold">Delete</button>}
                      <RowActionMenu items={rowMenuItems(q)} label={`Actions for ${q.quote_number}`} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
        </>
      )}
    </PageShell>
  );
};
