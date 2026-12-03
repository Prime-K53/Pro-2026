import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Wrench } from 'lucide-react';
import { PageHeader } from '../common/ui';
import { requestJson } from '../../services/http';
import { useAccounting } from '../../context/AccountingContext';
import { useAuth } from '../../context/AuthContext';
import { StatusBadge } from '../../design-system';

const NEXT_STATUSES: Record<string, string[]> = {
  pending: ['scheduled', 'in_production', 'cancelled'],
  scheduled: ['in_production', 'cancelled'],
  in_production: ['qc', 'ready', 'cancelled'],
  qc: ['ready', 'in_production', 'cancelled'],
  ready: ['delivered', 'cancelled'],
  partially_delivered: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export const WorkOrdersView: React.FC = () => {
  const { triggerShortcutNotice } = useAccounting();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission('work_orders:write');
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [soFilter, setSoFilter] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await requestJson<{ workOrders: any[] }>('/api/work-orders');
      setRows(res.workOrders || []);
    } catch (err: any) { triggerShortcutNotice(err?.message || 'Failed to load work orders', 'error'); }
    finally { setLoading(false); }
  }, [triggerShortcutNotice]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const q = soFilter.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => String(r.sales_order_number || '').toLowerCase().includes(q) || String(r.sales_order_id).includes(q));
  }, [rows, soFilter]);

  const setStatus = async (id: number, status: string) => {
    try {
      await requestJson(`/api/work-orders/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) });
      triggerShortcutNotice(`Work order updated to ${status}`);
      await load();
    } catch (err: any) { triggerShortcutNotice(err?.message || 'Failed to update work order', 'error'); }
  };

  return (
    <div className="p-6 space-y-4 max-w-7xl mx-auto">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <PageHeader title="Work Orders" subtitle="Production work orders generated from Sales Order custom-print lines." icon={<Wrench className="h-5 w-5" />} />
        <div className="flex gap-2 items-center">
          <input value={soFilter} onChange={(e) => setSoFilter(e.target.value)} placeholder="Filter by SO #" className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs bg-white dark:bg-slate-900" />
          <button onClick={load} className="p-2 rounded-lg border border-slate-200 dark:border-slate-800" title="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
        </div>
      </div>
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase tracking-wider font-bold text-2xs border-b border-slate-200 dark:border-slate-800">
            <tr><th className="px-4 py-3">WO #</th><th className="px-4 py-3">SO</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3 text-right">Ordered</th><th className="px-4 py-3 text-right">Completed</th><th className="px-4 py-3 text-right">Delivered</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.length === 0 ? <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No work orders found.</td></tr> : filtered.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-850/50">
                <td className="px-4 py-3 font-mono font-bold text-blue-600">{r.work_order_number}</td>
                <td className="px-4 py-3 font-mono text-slate-500">{r.sales_order_number || `#${r.sales_order_id}`}</td>
                <td className="px-4 py-3">{r.customer_name || `Customer #${r.customer_id}`}</td>
                <td className="px-4 py-3 text-right font-mono">{Number(r.quantity_ordered)}</td>
                <td className="px-4 py-3 text-right font-mono">{Number(r.quantity_completed)}</td>
                <td className="px-4 py-3 text-right font-mono">{Number(r.quantity_delivered)}</td>
                <td className="px-4 py-3"><StatusBadge tone={r.status === 'delivered' ? 'success' : r.status === 'cancelled' ? 'neutral' : r.status === 'ready' ? 'info' : 'warning'}>{r.status}</StatusBadge></td>
                <td className="px-4 py-3 text-right"><div className="flex justify-end gap-1 flex-wrap">{canWrite && (NEXT_STATUSES[r.status] || []).map((s) => (<button key={s} onClick={() => setStatus(Number(r.id), s)} className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-2xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800">{s}</button>))}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
