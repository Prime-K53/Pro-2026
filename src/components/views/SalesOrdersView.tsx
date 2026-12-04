import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, RefreshCw, XCircle, Truck, FileText } from 'lucide-react';
import { Button, EmptyState, LoadingState, PageHeader, PageShell } from '../common/ui';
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
    <PageShell>
      <PageHeader
        title="Sales Orders"
        subtitle="Fulfillment orders from accepted quotations. Confirm to reserve stock and generate work orders."
        icon={<Truck className="h-5 w-5" />}
        actions={
          <>
            {canInvoice && (
              <Button
                variant="emerald"
                size="sm"
                loading={invoicing}
                loadingLabel="Creating Invoice…"
                onClick={createFulfillmentInvoice}
                icon={<FileText className="h-3.5 w-3.5" />}
              >
                Invoice Selected Delivered Lines
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={load}
              disabled={loading}
              aria-label="Refresh sales orders"
              icon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
            >
              Refresh
            </Button>
          </>
        }
      />

      <div className="register-shell">
        {loading && rows.length === 0 ? (
          <LoadingState label="Loading sales orders…" />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No sales orders found"
            description="Accepted quotations converted to sales orders will appear here for stock reservation and fulfillment."
            icon={<Truck className="h-5 w-5" />}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>SO #</th>
                  <th>Customer</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th className="numeric-cell">Total</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <React.Fragment key={r.id}>
                    <tr>
                      <td className="font-mono font-bold text-brand-700 dark:text-brand-300 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => toggleExpand(Number(r.id))}
                          aria-expanded={Boolean(expanded[r.id])}
                          aria-label={`Toggle details for ${r.sales_order_number}`}
                          className="mr-2 inline-flex align-middle text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                        >
                          {expanded[r.id] ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        </button>
                        {r.sales_order_number}
                      </td>
                      <td className="font-medium">{r.customer_name || `Customer #${r.customer_id}`}</td>
                      <td className="text-slate-500 dark:text-slate-400 whitespace-nowrap">{r.order_date}</td>
                      <td>
                        <StatusBadge tone={r.status === 'confirmed' ? 'info' : r.status === 'fulfilled' ? 'success' : r.status === 'cancelled' ? 'neutral' : 'warning'}>
                          {r.status}
                        </StatusBadge>
                      </td>
                      <td className="numeric-cell font-mono font-semibold">{Number(r.total).toFixed(2)}</td>
                      <td className="text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canWrite && r.status === 'draft' && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => confirmOrder(Number(r.id))}
                              icon={<CheckCircle2 className="h-3 w-3 text-brand-600 dark:text-brand-400" />}
                            >
                              Confirm
                            </Button>
                          )}
                          {canWrite && ['confirmed', 'partially_fulfilled'].includes(r.status) && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => createDeliveryNoteFromSO(Number(r.id))}
                              icon={<Truck className="h-3 w-3" />}
                            >
                              Create DN
                            </Button>
                          )}
                          {canWrite && !['cancelled', 'fulfilled', 'closed'].includes(r.status) && (
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => cancelOrder(Number(r.id))}
                              icon={<XCircle className="h-3 w-3" />}
                            >
                              Cancel
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {expanded[r.id] && (
                      <tr>
                        <td colSpan={6} className="bg-slate-50/70 p-4 dark:bg-white/[0.02]">
                          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-white/10 dark:bg-slate-900/60">
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th>Bill</th>
                                  <th>Line</th>
                                  <th>Type</th>
                                  <th className="numeric-cell">Ordered</th>
                                  <th className="numeric-cell">Reserved</th>
                                  <th className="numeric-cell">In Prod</th>
                                  <th className="numeric-cell">Delivered</th>
                                  <th className="numeric-cell">Invoiced</th>
                                  <th className="numeric-cell">Cancelled</th>
                                  <th>Override</th>
                                </tr>
                              </thead>
                              <tbody>
                                {(expanded[r.id].lines || []).map((l: any) => {
                                  const billable = Math.max(0, Number(l.qty_delivered) - Number(l.qty_invoiced));
                                  return (
                                    <tr key={l.id}>
                                      <td>
                                        <input
                                          type="checkbox"
                                          aria-label={`Select line ${l.description} for fulfillment invoice`}
                                          checked={!!selectedLines[l.id]}
                                          disabled={billable <= 0}
                                          onChange={(e) => setSelectedLines(p => ({ ...p, [l.id]: e.target.checked }))}
                                        />
                                      </td>
                                      <td className="font-medium">{l.description}</td>
                                      <td className="text-slate-500 dark:text-slate-400">{l.fulfillment_type}</td>
                                      <td className="numeric-cell font-mono">{Number(l.quantity)}</td>
                                      <td className="numeric-cell font-mono">{Number(l.qty_reserved)}</td>
                                      <td className="numeric-cell font-mono">{Number(l.qty_in_production)}</td>
                                      <td className="numeric-cell font-mono">{Number(l.qty_delivered)}</td>
                                      <td className="numeric-cell font-mono">{Number(l.qty_invoiced)}</td>
                                      <td className="numeric-cell font-mono">{Number(l.qty_cancelled)}</td>
                                      <td>
                                        {canOverride ? (
                                          <Button
                                            variant={l.pre_delivery_invoice_allowed ? 'secondary' : 'ghost'}
                                            size="sm"
                                            onClick={() => toggleOverride(Number(l.id), !l.pre_delivery_invoice_allowed)}
                                          >
                                            {l.pre_delivery_invoice_allowed ? 'Override ON' : 'Override OFF'}
                                          </Button>
                                        ) : (
                                          <StatusBadge tone={l.pre_delivery_invoice_allowed ? 'warning' : 'neutral'}>
                                            {l.pre_delivery_invoice_allowed ? 'ON' : 'OFF'}
                                          </StatusBadge>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                          <div className="mt-2 text-2xs text-slate-500 dark:text-slate-400">
                            Select delivered, uninvoiced lines to create a consolidated fulfillment invoice. Pre-delivery override requires `invoices:override_delivery_guard`.
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </PageShell>
  );
};
