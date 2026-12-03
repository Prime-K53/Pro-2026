import React, { useCallback, useEffect, useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { formatCurrency } from '../../utils/currency';
import { quoteApi, ApiQuote, ApiQuoteDetail } from '../../services/quoteApi';
import { commercialApi, ApiCustomer } from '../../services/commercialApi';
import { Loader2, Plus, FileText, X, AlertTriangle } from 'lucide-react';
import { PageHeader, PageShell, Panel } from '../common/ui';
import { NewInvoiceModal } from '../modals/NewInvoiceModal';

type LineDraft = { description: string; quantity: string; rate: string };

const STATUS_TONE: Record<string, string> = {
  draft: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  sent: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  accepted: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  declined: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
  expired: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  converted: 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300',
};

/**
 * Versioned quotes for commercial work: create a quote, revise it (each revision
 * is an immutable version), and move it through sent -> accepted -> converted.
 */
export const QuotesView: React.FC = () => {
  const { companyProfile, triggerShortcutNotice, openPrimePreview } = useAccounting();
  const currency = companyProfile.currency || 'K';

  const [apiCustomers, setApiCustomers] = useState<ApiCustomer[]>([]);
  const [quotes, setQuotes] = useState<ApiQuote[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [quoteCustomer, setQuoteCustomer] = useState<number | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [title, setTitle] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([{ description: '', quantity: '1', rate: '0' }]);

  const [detail, setDetail] = useState<ApiQuoteDetail | null>(null);
  const [newVersionLines, setNewVersionLines] = useState<LineDraft[]>([]);
  const [showVersionForm, setShowVersionForm] = useState(false);
  const [search, setSearch] = useState('');
  const [taxRate, setTaxRate] = useState('0');
  const [notes, setNotes] = useState('');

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
        const list = await commercialApi.listCustomers();
        setApiCustomers(list);
        setCustomerId(prev => prev || (list[0] ? String(list[0].id) : ''));
      } catch {
        // Non-fatal: the create form simply has no customers to choose.
      }
    })();
  }, []);

  const openQuote = async (id: number) => {
    setError(null);
    try {
      setDetail(await quoteApi.get(id));
      setShowVersionForm(false);
      setNewVersionLines([{ description: '', quantity: '1', rate: '0' }]);
    } catch (err: any) {
      setError(err?.message || 'Failed to load quote');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await quoteApi.create({
        customerId: Number(customerId),
        title,
        validUntil: validUntil || null,
        notes: notes || null,
        taxRate: Number(taxRate) || 0,
        lines: lines.map(l => ({ description: l.description, quantity: l.quantity, rate: l.rate })),
      });
      triggerShortcutNotice(`Quote ${created.quote.quote_number} created`);
      setTitle('');
      setValidUntil('');
      setNotes('');
      setTaxRate('0');
      setLines([{ description: '', quantity: '1', rate: '0' }]);
      setShowForm(false);
      setDetail(created);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to create quote');
    } finally {
      setBusy(false);
    }
  };

  const handleAddVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await quoteApi.addVersion(
        detail.quote.id,
        { lines: newVersionLines.map(l => ({ description: l.description, quantity: l.quantity, rate: l.rate })) }
      );
      triggerShortcutNotice(`Quote revised to v${updated.quote.current_version}`);
      setDetail(updated);
      setShowVersionForm(false);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to add version');
    } finally {
      setBusy(false);
    }
  };

  const handleStatus = async (status: string) => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await quoteApi.setStatus(detail.quote.id, status);
      setDetail(updated);
      triggerShortcutNotice(`Quote marked ${status}`);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to change status');
    } finally {
      setBusy(false);
    }
  };

  const handleConvert = async () => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const res = await quoteApi.convert(detail.quote.id);
      triggerShortcutNotice(`Quote ${detail.quote.quote_number} converted to invoice`);
      const refreshed = await quoteApi.get(detail.quote.id);
      setDetail(refreshed);
      await load();
      if (res?.invoice?.id) {
        openPrimePreview('INVOICE', { ...(res.invoice as any), documentType: 'INVOICE' }, `Invoice ${(res.invoice as any)?.invoiceNumber || ''}`);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to convert quote');
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewPdf = () => {
    if (!detail) return;
    const q = detail.quote;
    const v = detail.versions.find(x => x.version_no === q.current_version) || detail.versions[detail.versions.length - 1];
    const items = (v?.lines || []).map(l => ({
      desc: l.description,
      qty: Number(l.quantity) || 1,
      price: Number(l.rate) || 0,
      total: Number(l.amount) || 0,
    }));
    const subtotal = items.reduce((s, i) => s + i.total, 0);
    const taxAmount = Number(v?.tax_amount) || 0;
    openPrimePreview(
      'QUOTATION',
      {
        number: q.quote_number,
        quotationNumber: q.quote_number,
        date: (q.created_at || '').slice(0, 10),
        validUntil: q.valid_until,
        clientName: q.customer_name || '',
        customerName: q.customer_name || '',
        address: companyProfile.address || '',
        phone: companyProfile.phone || '',
        title: q.title,
        notes: v?.notes || q.notes || '',
        currency,
        items,
        subtotal,
        taxAmount,
        totalAmount: Number(q.total) || subtotal + taxAmount,
        status: q.status,
      },
      `Quote ${q.quote_number}`
    );
  };

  const updateLine = (idx: number, patch: Partial<LineDraft>) =>
    setLines(prev => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  const updateVersionLine = (idx: number, patch: Partial<LineDraft>) =>
    setNewVersionLines(prev => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

  const total = (ls: LineDraft[]) =>
    ls.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.rate) || 0), 0);

  const filteredQuotes = quotes.filter(q => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return (
      q.quote_number.toLowerCase().includes(term) ||
      (q.title || '').toLowerCase().includes(term) ||
      (q.customer_name || '').toLowerCase().includes(term) ||
      q.status.toLowerCase().includes(term)
    );
  });

  const rowStatus = async (id: number, status: string) => {
    setBusy(true);
    setError(null);
    try {
      await quoteApi.setStatus(id, status);
      triggerShortcutNotice(`Quotation #${id} → ${status}`);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Failed to update status');
    } finally {
      setBusy(false);
    }
  };

  const rowConvert = async (id: number) => {
    setBusy(true);
    setError(null);
    try {
      await quoteApi.approve(id);
      await quoteApi.convert(id);
      triggerShortcutNotice(`Quotation #${id} converted to invoice`);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Failed to convert quotation');
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell>
      <PageHeader title="Quotations" subtitle="Versioned commercial quotations (quotation → job)." icon={<FileText className="h-5 w-5" />} actions={
        <button onClick={() => { setQuoteCustomer(null); setQuoteOpen(true); }} className="btn btn-primary">
          <Plus className="w-4 h-4" /> New Quotation
        </button>
      } />

      <input
        value={search}
        onChange={e => setSearch(e.target.value)}
        placeholder="Search by number, title or customer…"
        className="w-full bg-slate-50 dark:bg-slate-850 border border-slate-300 dark:border-slate-700 rounded px-3 py-1.5 text-xs"
      />

      {error && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs">
          <AlertTriangle className="w-4 h-4 shrink-0" /><span>{error}</span>
        </div>
      )}

      <NewInvoiceModal mode="quote" open={quoteOpen} onClose={() => setQuoteOpen(false)} initialCustomerId={quoteCustomer} />

      {loading ? (
        <div className="p-10 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading quotes…
        </div>
      ) : quotes.length === 0 ? (
        <div className="p-10 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col items-center gap-2 text-xs text-slate-500">
          <FileText className="w-6 h-6" /><span>No quotes yet.</span>
        </div>
      ) : (
        <div className="surface">
          <table className="data-table w-full">
              <thead>
                <tr>
                  <th className="text-left">Number</th>
                  <th className="text-left">Title</th>
                  <th className="text-left">Customer</th>
                  <th className="text-left">Valid until</th>
                  <th className="text-center">Ver</th>
                  <th className="text-left">Status</th>
                  <th className="text-right">Total</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredQuotes.map(q => (
                  <tr key={q.id} onClick={() => openQuote(q.id)} className="cursor-pointer">
                    <td className="font-mono font-bold">{q.quote_number}</td>
                    <td>{q.title}</td>
                    <td className="text-slate-500">{q.customer_name || '—'}</td>
                    <td className="text-slate-500">{q.valid_until || '—'}</td>
                    <td className="text-center">v{q.current_version}</td>
                    <td><span className={`rounded-full px-2 py-0.5 text-2xs font-bold ${STATUS_TONE[q.status] || ''}`}>{q.status}</span></td>
                    <td className="text-right tabular-nums font-mono">{formatCurrency(Number(q.total), currency)}</td>
                    <td className="text-right">
                      <details className="relative inline-block text-left">
                        <summary className="btn btn-ghost btn-sm cursor-pointer list-none">⋯</summary>
                        <div className="absolute right-0 z-50 mt-1 w-44 rounded-lg border border-slate-200 bg-white p-1 text-xs shadow-lg dark:border-white/10 dark:bg-slate-900">
                          <button type="button" onClick={() => openQuote(q.id)} className="block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-white/10">Open</button>
                          {q.status === 'draft' && (
                            <button type="button" onClick={() => rowStatus(q.id, 'sent')} className="block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-white/10">Mark Sent</button>
                          )}
                          {q.status === 'sent' && (
                            <button type="button" onClick={() => rowStatus(q.id, 'accepted')} className="block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-white/10">Accept</button>
                          )}
                          {q.status === 'accepted' && (
                            <button type="button" onClick={() => rowConvert(q.id)} className="block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-white/10">Convert to Invoice</button>
                          )}
                        </div>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
        </div>
      )}

      {/* Detail drawer */}
      {detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" onClick={() => setDetail(null)}>
          <div role="dialog" aria-modal="true" aria-label="Quote details" className="modal-themed w-full max-w-2xl overflow-hidden rounded-[18px] border border-slate-200 bg-white shadow-[0_30px_80px_rgba(8,40,38,0.28)] dark:border-white/10 dark:bg-slate-900" onClick={e => e.stopPropagation()}>
            <div className="modal-head flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5 dark:border-white/10 dark:bg-slate-900">
              <div className="flex min-w-0 items-start gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100 dark:bg-brand-500/10 dark:text-brand-300 dark:ring-brand-500/20">
                  <FileText className="h-[18px] w-[18px]" strokeWidth={1.8} />
                </span>
                <div className="min-w-0">
                  <h2 className="truncate text-[17px] leading-tight text-slate-900 dark:text-white">{detail.quote.title}</h2>
                  <p className="mt-0.5 font-mono text-2xs text-slate-500 dark:text-slate-400">
                    {detail.quote.quote_number} · {formatCurrency(Number(detail.quote.total), currency)}
                  </p>
                  <p className="text-2xs text-slate-500 dark:text-slate-400">
                    {detail.quote.customer_name || '—'} · Valid until {detail.quote.valid_until || '—'} · {detail.quote.status}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                aria-label="Close"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="max-h-[60vh] space-y-4 overflow-y-auto p-5 text-body">
              <div className="flex flex-wrap items-center gap-2 text-2xs font-bold uppercase tracking-wide text-slate-400">
                <span className="rounded-md bg-brand-600 px-2 py-1 text-white">Quotation</span>
                {detail.quote.status === 'converted' && <><span>→</span><span className="rounded-md bg-emerald-600 px-2 py-1 text-white">Converted</span></>}
              </div>
              {/* Version history */}
              <div className="space-y-3">
                <div className="modal-section-title"><span>Version history</span></div>
                {detail.versions.map(v => (
                  <div key={v.id} className={`rounded-xl border p-3 ${v.version_no === detail.quote.current_version ? 'border-brand-600 dark:border-brand-500' : 'border-slate-200 dark:border-white/10'}`}>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">v{v.version_no}</span>
                      <span className="font-mono font-semibold tabular-nums">{formatCurrency(Number(v.total), currency)}</span>
                    </div>
                    <div className="mt-1 divide-y divide-dashed divide-[#dfe7e5] dark:divide-white/10">
                      {(v.lines || []).map((l, i) => (
                        <div key={i} className="flex justify-between py-0.5">
                          <span className="text-slate-600 dark:text-slate-500">{l.description} × {l.quantity}</span>
                          <span className="font-mono tabular-nums">{formatCurrency(Number(l.amount), currency)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Add version */}
              {['draft', 'sent', 'accepted'].includes(detail.quote.status) && !showVersionForm && (
                <button onClick={() => setShowVersionForm(true)} className="btn btn-secondary w-full">
                  <Plus className="w-4 h-4" /> Add Revision
                </button>
              )}
              {showVersionForm && (
                <div className="modal-paper space-y-3 p-3">
                  <LineEditor
                    lines={newVersionLines}
                    onChange={updateVersionLine}
                    onAdd={() => setNewVersionLines(p => [...p, { description: '', quantity: '1', rate: '0' }])}
                    onRemove={i => setNewVersionLines(p => p.filter((_, j) => j !== i))}
                  />
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold tabular-nums">Total {formatCurrency(total(newVersionLines), currency)}</span>
                    <button onClick={handleAddVersion} disabled={busy} className="btn modal-btn-primary disabled:opacity-50">Save Revision</button>
                  </div>
                </div>
              )}

            </div>
            <div className="modal-foot flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-[22px] py-3.5 dark:border-white/10">
              <span className="modal-status">{detail.versions.length} version{detail.versions.length === 1 ? '' : 's'}</span>
              <div className="flex flex-wrap items-center gap-2.5">
                <button onClick={handlePreviewPdf} disabled={busy} className="btn btn-secondary modal-btn-secondary">
                  <FileText className="w-4 h-4" /> Preview / PDF
                </button>
                {detail.quote.status === 'draft' && <button onClick={() => handleStatus('sent')} disabled={busy} className="btn btn-secondary modal-btn-secondary">Mark Sent</button>}
                {detail.quote.status === 'sent' && <><button onClick={() => handleStatus('accepted')} disabled={busy} className="btn modal-btn-primary">Accept</button><button onClick={() => handleStatus('declined')} disabled={busy} className="btn modal-btn-danger">Decline</button></>}
                {detail.quote.status === 'accepted' && <button onClick={handleConvert} disabled={busy} className="btn modal-btn-primary">Convert to Invoice</button>}
              </div>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
};

function LineEditor({ lines, onChange, onAdd, onRemove }: {
  lines: LineDraft[];
  onChange: (idx: number, patch: Partial<LineDraft>) => void;
  onAdd: () => void;
  onRemove: (idx: number) => void;
}) {
  return (
    <div className="space-y-2">
      {lines.map((l, i) => (
        <div key={i} className="grid grid-cols-12 gap-2 items-center">
          <input value={l.description} onChange={e => onChange(i, { description: e.target.value })} placeholder="Description" className="col-span-6 bg-slate-50 dark:bg-slate-850 border border-slate-300 dark:border-slate-700 rounded px-2 py-1" />
          <input type="number" min="0" step="0.0001" value={l.quantity} onChange={e => onChange(i, { quantity: e.target.value })} className="col-span-2 bg-slate-50 dark:bg-slate-850 border border-slate-300 dark:border-slate-700 rounded px-2 py-1" />
          <input type="number" min="0" step="0.0001" value={l.rate} onChange={e => onChange(i, { rate: e.target.value })} className="col-span-2 bg-slate-50 dark:bg-slate-850 border border-slate-300 dark:border-slate-700 rounded px-2 py-1" />
          <button type="button" onClick={() => onRemove(i)} className="col-span-2 text-rose-500 text-2xs">Remove</button>
        </div>
      ))}
      <button type="button" onClick={onAdd} className="text-2xs font-semibold text-blue-600">+ Add line</button>
    </div>
  );
}