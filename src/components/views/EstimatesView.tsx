import React, { useCallback, useEffect, useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { quoteApi } from '../../services/quoteApi';
import { commercialApi } from '../../services/commercialApi';
import { formatCurrency } from '../../utils/currency';
import { Button, InlineAlert, LoadingState, PageHeader, PageShell, Panel, StatusBadge } from '../common/ui';
import { FileText, Printer } from 'lucide-react';

export const EstimatesView: React.FC = () => {
  const { companyProfile, triggerShortcutNotice } = useAccounting();
  const currency = companyProfile.currency || 'K';

  const [estimates, setEstimates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const d: any = await quoteApi.list();
      setEstimates(Array.isArray(d) ? d : d?.quotes || []);
    } catch (e: any) {
      setError(e?.message || 'Failed to load estimates');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const convert = async (id: number) => {
    setBusyId(id);
    setError(null);
    try {
      await quoteApi.approve(id);
      await commercialApi.createJobFromEstimate(id);
      triggerShortcutNotice(`Quote #${id} converted to a production job`);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Failed to convert estimate');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <PageShell>
      <PageHeader
        title="Estimates"
        subtitle="Convert accepted estimates into production jobs"
        icon={<FileText className="h-5 w-5" />}
      />
      {error && <InlineAlert tone="error">{error}</InlineAlert>}

      <Panel className="p-0">
        {loading ? (
          <div className="p-5"><LoadingState rows={5} /></div>
        ) : estimates.length === 0 ? (
          <div className="p-10 text-center text-body text-slate-500 dark:text-slate-400">No estimates yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table w-full">
              <thead>
                <tr>
                  <th className="text-left">Estimate #</th>
                  <th className="text-left">Customer</th>
                  <th className="text-right">Total</th>
                  <th className="text-left">Status</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {estimates.map(e => (
                  <tr key={e.id}>
                    <td className="font-mono font-semibold">{e.quote_number || e.quoteNumber || `#${e.id}`}</td>
                    <td>{e.customer_name || e.customerName || '—'}</td>
                    <td className="text-right font-mono tabular-nums">{formatCurrency(Number(e.total ?? 0), currency)}</td>
                    <td><StatusBadge tone={e.status === 'accepted' ? 'success' : 'neutral'}>{e.status || '—'}</StatusBadge></td>
                    <td className="text-right">
                      <Button size="sm" variant="secondary" disabled={busyId === e.id} onClick={() => convert(Number(e.id))} icon={<Printer className="h-3.5 w-3.5" />}>
                        {busyId === e.id ? 'Converting…' : 'Create Job'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </PageShell>
  );
};

export default EstimatesView;