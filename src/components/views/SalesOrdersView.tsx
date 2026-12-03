import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, RefreshCw, XCircle, Truck, FileText } from 'lucide-react';
import { PageHeader } from '../common/ui';
import { requestJson } from '../../services/http';
import { useAccounting } from '../../context/AccountingContext';
import { useAuth } from '../../context/AuthContext';
import { appDialog, StatusBadge } from '../../design-system';

export const SalesOrdersView: React.FC = () => {
  const { triggerShortcutNotice } = useAccounting();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission('sales_orders:write') || hasPermission('estimates:write');
  const canOverride = hasPermission('invoices:override_delivery_guard');
  const canInvoice = hasPermission('invoices:write');
  const [rows, setRows] = useState<any[]>([]);
  const [expanded, setExpanded] = useState<Record<number, any>>({});
  const [loading, setLoading] = useState(true);
  const [selectedLines, setSelectedLines] = useState<Record<number, boolean>>({});
  const [invoicing, setInvoicing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await requestJson<{ salesOrders: any[] }>('/api/sales-orders');
      setRows(res.salesOrders || []);
    } catch (err: any) { triggerShortcutNotice(err?.message || 'Failed to load sales orders', 'error'); }
    finally { setLoading(false); }
  }, [triggerShortcutNotice]);

  useEffect(() => { load(); }, [load]);

  const toggleExpand = async (id: number) => {
    if (expanded[id]) { setExpanded(p => { const n = { ...p }; delete n[id]; return n; }); return; }
    try {
      const res = await requestJson<{ salesOrder: any }>(`/api/sales-orders/${id}`);
      setExpanded(p => ({ ...p, [id]: res.salesOrder }));
    } catch (err: any) { triggerShortcutNotice(err?.message || 'Failed to load sales order', 'error'); }
  };

  const confirmOrder = async (id: number) => {
    if (!await appDialog.confirm({ title: 'Confirm Sales Order', message: 'Confirm this Sales Order? Stock will be reserved and work orders will be created.', confirmLabel: 'Confirm', tone: 'brand' })) return;
    try { await requestJson(`/api/sales-orders/${id}/confirm`, { method: 'POST', body: JSON.stringify({}) }); triggerShortcutNotice('Sales Order confirmed'); await load(); setExpanded({}); }
    catch (err: any) { triggerShortcutNotice(err?.message || 'Failed to confirm sales order', 'error'); }
  };
  const cancelOrder = async (id: number) => {
    if (!await appDialog.confirm({ title: 'Cancel Sales Order', message: 'Cancel this Sales Order and release active reservations?', confirmLabel: 'Cancel Order', destructive: true })) return;
    try { await requestJson(`/api/sales-orders/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason: 'Cancelled from UI' }) }); triggerShortcutNotice('Sales Order cancelled'); await load(); setExpanded({}); }
    catch (err: any) { triggerShortcutNotice(err?.message || 'Failed to cancel sales order', 'error'); }
  };
  const toggleOverride = async (lineId: number, allowed: boolean) => {
    try {
      await requestJson(`/api/sales-order-lines/${lineId}/pre-delivery-override`, { method: 'POST', body: JSON.stringify({ allowed }) });
      triggerShortcutNotice(`Pre-delivery override ${allowed ? 'enabled' : 'disabled'}`);
      setExpanded({});
      await load();
    } catch (err: any) { triggerShortcutNotice(err?.message || 'Failed to update override', 'error'); }
  };
  const createFulfillmentInvoice = async () => {
    const ids = Object.entries(selectedLines).filter(([, v]) => v).map(([k]) => Number(k));
    if (ids.length === 0) { triggerShortcutNotice('Select at least one delivered line', 'error'); return; }
    setInvoicing(true);
    try {
      const res = await requestJson<any>('/api/invoices/from-fulfillment', { method: 'POST', body: JSON.stringify({ salesOrderLineIds: ids }) });
      triggerShortcutNotice(`Invoice ${res.invoice?.invoiceNumber || ''} created from fulfillment`);
      setSelectedLines({});
      setExpanded({});
      await load();
    } catch (err: any) { triggerShortcutNotice(err?.message || 'Failed to create fulfillment invoice', 'error'); }
    finally { setInvoicing(false); }
  };

  const createDeliveryNoteFromSO = async (id: number) => {
    try {
      const detail = expanded[id] || (await requestJson<{ salesOrder: any }>(`/api/sales-orders/${id}`)).salesOrder;
      const lines = (detail.lines || []).map((l: any) => {
        const remaining = Math.max(0, Number(l.quantity) - Number(l.qty_delivered) - Number(l.qty_cancelled));
        return remaining > 0 ? { description: l.description, quantityDispatched: remaining, salesOrderLineId: Number(l.id) } : null;
      }).filter(Boolean);
      if (lines.length === 0) { triggerShortcutNotice('No remaining lines to deliver for this Sales Order', 'error'); return; }
      if (!await appDialog.confirm({ title: 'Create Delivery Note', message: `Create a delivery note for ${lines.length} remaining line(s)?`, confirmLabel: 'Create', tone: 'brand' })) return;
      const res = await requestJson<any>('/api/delivery/notes', {
        method: 'POST',
        body: JSON.stringify({
          customerId: Number(detail.customer_id),
          dispatchDate: new Date().toISOString().slice(0, 10),
          lines,
          notes: `From Sales Order ${detail.sales_order_number}`,
        }),
      });
      triggerShortcutNotice(`Delivery note ${res.deliveryNote?.deliveryNumber || ''} created`);
      setExpanded({});
      await load();
    } catch (err: any) { triggerShortcutNotice(err?.message || 'Failed to create delivery note', 'error'); }
  };

  return (
    <div className="p-6 space-y-4 max-w-7xl mx-auto">
      <div className="flex items-center justify-between gap-4">
        <PageHeader title="Sales Orders" subtitle="Fulfillment orders from accepted quotations. Confirm to reserve stock and generate work orders." icon={<Truck className="h-5 w-5" />} />
        <div className="flex gap-2">
          {canInvoice && <button disabled={invoicing} onClick={createFulfillmentInvoice} className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold disabled:opacity-50"><FileText className="inline w-4 h-4 mr-1" />Invoice Selected Delivered Lines</button>}
          <button onClick={load} className="p-2 rounded-lg border border-slate-200 dark:border-slate-800" title="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
        </div>
      </div>
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase tracking-wider font-bold text-2xs border-b border-slate-200 dark:border-slate-800">
            <tr><th className="px-4 py-3">SO #</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Total</th><th className="px-4 py-3 text-right">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.length === 0 ? <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No sales orders found.</td></tr> : rows.map((r) => (
              <React.Fragment key={r.id}>
                <tr className="hover:bg-slate-50 dark:hover:bg-slate-850/50">
                  <td className="px-4 py-3 font-mono font-bold text-blue-600"><button onClick={() => toggleExpand(Number(r.id))} className="mr-2 align-middle">{expanded[r.id] ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}</button>{r.sales_order_number}</td>
                  <td className="px-4 py-3">{r.customer_name || `Customer #${r.customer_id}`}</td>
                  <td className="px-4 py-3">{r.order_date}</td>
                  <td className="px-4 py-3"><StatusBadge tone={r.status === 'confirmed' ? 'info' : r.status === 'fulfilled' ? 'success' : r.status === 'cancelled' ? 'neutral' : 'warning'}>{r.status}</StatusBadge></td>
                  <td className="px-4 py-3 text-right font-mono">{Number(r.total).toFixed(2)}</td>
                  <td className="px-4 py-3 text-right"><div className="flex justify-end gap-1.5">{canWrite && r.status === 'draft' && <button onClick={() => confirmOrder(Number(r.id))} className="px-2.5 py-1 rounded bg-blue-50 text-blue-600 font-semibold text-2xs"><CheckCircle2 className="inline w-3 h-3 mr-1" />Confirm</button>}{canWrite && ['confirmed','partially_fulfilled'].includes(r.status) && <button onClick={() => createDeliveryNoteFromSO(Number(r.id))} className="px-2.5 py-1 rounded bg-slate-100 text-slate-700 font-semibold text-2xs"><Truck className="inline w-3 h-3 mr-1" />Create DN</button>}{canWrite && !['cancelled','fulfilled','closed'].includes(r.status) && <button onClick={() => cancelOrder(Number(r.id))} className="px-2.5 py-1 rounded text-rose-600 font-semibold text-2xs"><XCircle className="inline w-3 h-3 mr-1" />Cancel</button>}</div></td>
                </tr>
                {expanded[r.id] && (
                  <tr><td colSpan={6} className="px-4 py-3 bg-slate-50 dark:bg-slate-800/30">
                    <div className="overflow-x-auto">
                      <table className="w-full text-2xs">
                        <thead><tr className="text-slate-500"><th className="py-1 pr-2">Bill</th><th className="py-1 pr-2">Line</th><th className="py-1 pr-2">Type</th><th className="py-1 pr-2 text-right">Ordered</th><th className="py-1 pr-2 text-right">Reserved</th><th className="py-1 pr-2 text-right">In Prod</th><th className="py-1 pr-2 text-right">Delivered</th><th className="py-1 pr-2 text-right">Invoiced</th><th className="py-1 pr-2 text-right">Cancelled</th><th className="py-1 pr-2">Override</th></tr></thead>
                        <tbody>
                          {(expanded[r.id].lines || []).map((l: any) => {
                            const billable = Math.max(0, Number(l.qty_delivered) - Number(l.qty_invoiced));
                            return (
                              <tr key={l.id} className="border-t border-slate-200 dark:border-slate-700">
                                <td className="py-1 pr-2"><input type="checkbox" checked={!!selectedLines[l.id]} disabled={billable <= 0} onChange={(e) => setSelectedLines(p => ({ ...p, [l.id]: e.target.checked }))} /></td>
                                <td className="py-1 pr-2">{l.description}</td>
                                <td className="py-1 pr-2">{l.fulfillment_type}</td>
                                <td className="py-1 pr-2 text-right font-mono">{Number(l.quantity)}</td>
                                <td className="py-1 pr-2 text-right font-mono">{Number(l.qty_reserved)}</td>
                                <td className="py-1 pr-2 text-right font-mono">{Number(l.qty_in_production)}</td>
                                <td className="py-1 pr-2 text-right font-mono">{Number(l.qty_delivered)}</td>
                                <td className="py-1 pr-2 text-right font-mono">{Number(l.qty_invoiced)}</td>
                                <td className="py-1 pr-2 text-right font-mono">{Number(l.qty_cancelled)}</td>
                                <td className="py-1 pr-2">
                                  {canOverride ? (
                                    <button onClick={() => toggleOverride(Number(l.id), !l.pre_delivery_invoice_allowed)} className={`px-2 py-0.5 rounded text-2xs font-semibold ${l.pre_delivery_invoice_allowed ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>
                                      {l.pre_delivery_invoice_allowed ? 'Override ON' : 'Override OFF'}
                                    </button>
                                  ) : (l.pre_delivery_invoice_allowed ? <span className="text-amber-600">ON</span> : <span className="text-slate-400">OFF</span>)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      <div className="mt-2 text-2xs text-slate-500">Select delivered, uninvoiced lines to create a consolidated fulfillment invoice. Pre-delivery override requires `invoices:override_delivery_guard`.</div>
                    </div>
                  </td></tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
