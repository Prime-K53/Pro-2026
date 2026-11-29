import React, { useCallback, useEffect, useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { commercialApi } from '../../services/commercialApi';
import { formatCurrency } from '../../utils/currency';
import { Button, FormField, InlineAlert, LoadingState, PageHeader, PageShell, Panel } from '../common/ui';
import { Layers, Plus } from 'lucide-react';

export const LotsView: React.FC = () => {
  const { companyProfile, triggerShortcutNotice } = useAccounting();
  const currency = companyProfile.currency || 'K';

  const [lots, setLots] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ itemId: '', lotNumber: '', quantityOnHand: '', receiptDate: '', expiryDate: '' });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ls, its] = await Promise.all([
        commercialApi.listInventoryLots().catch(() => [] as any[]),
        commercialApi.listInventory().catch(() => ({ items: [] } as any)),
      ]);
      setLots(ls || []);
      setItems((its as any)?.items || []);
    } catch (e: any) {
      setError(e?.message || 'Failed to load lots');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async () => {
    if (!form.itemId || !form.lotNumber.trim()) {
      setError('Item and lot number are required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await commercialApi.createInventoryLot({
        itemId: Number(form.itemId),
        lotNumber: form.lotNumber.trim(),
        quantityOnHand: form.quantityOnHand || undefined,
        receiptDate: form.receiptDate || undefined,
        expiryDate: form.expiryDate || undefined,
      });
      triggerShortcutNotice(`Lot ${form.lotNumber} created`);
      setForm({ itemId: '', lotNumber: '', quantityOnHand: '', receiptDate: '', expiryDate: '' });
      await load();
    } catch (e: any) {
      setError(e?.message || 'Failed to create lot');
    } finally {
      setSaving(false);
    }
  };

  const itemName = (id: any) => items.find(i => String(i.id) === String(id))?.name || `#${id}`;

  return (
    <PageShell>
      <PageHeader
        title="Inventory Lots"
        subtitle="Lot / batch tracking for stocked materials"
        icon={<Layers className="h-5 w-5" />}
      />
      {error && <InlineAlert tone="error">{error}</InlineAlert>}

      <Panel className="p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
          <FormField label="Item" required>
            <select value={form.itemId} onChange={e => setForm(f => ({ ...f, itemId: e.target.value }))} className="app-input">
              <option value="">Select item…</option>
              {items.map(i => (
                <option key={i.id} value={i.id}>{i.sku} — {i.name}</option>
              ))}
            </select>
          </FormField>
          <FormField label="Lot number" required>
            <input value={form.lotNumber} onChange={e => setForm(f => ({ ...f, lotNumber: e.target.value }))} className="app-input font-mono" placeholder="e.g. LOT-2026-001" />
          </FormField>
          <FormField label="Quantity on hand">
            <input type="number" min="0" step="0.0001" value={form.quantityOnHand} onChange={e => setForm(f => ({ ...f, quantityOnHand: e.target.value }))} className="app-input font-mono" />
          </FormField>
          <FormField label="Receipt date">
            <input type="date" value={form.receiptDate} onChange={e => setForm(f => ({ ...f, receiptDate: e.target.value }))} className="app-input" />
          </FormField>
          <FormField label="Expiry date">
            <input type="date" value={form.expiryDate} onChange={e => setForm(f => ({ ...f, expiryDate: e.target.value }))} className="app-input" />
          </FormField>
        </div>
        <div className="mt-3 flex justify-end">
          <Button onClick={submit} disabled={saving} icon={<Plus className="h-4 w-4" />}>
            {saving ? 'Saving…' : 'Create Lot'}
          </Button>
        </div>
      </Panel>

      <Panel className="p-0">
        {loading ? (
          <div className="p-5"><LoadingState rows={5} /></div>
        ) : lots.length === 0 ? (
          <div className="p-10 text-center text-body text-slate-500 dark:text-slate-400">No lots yet. Create one above.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table w-full">
              <thead>
                <tr>
                  <th className="text-left">Lot #</th>
                  <th className="text-left">Item</th>
                  <th className="text-right">Qty on hand</th>
                  <th className="text-left">Received</th>
                  <th className="text-left">Expires</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {lots.map(l => (
                  <tr key={l.id}>
                    <td className="font-mono font-semibold">{l.lot_number || l.lotNumber}</td>
                    <td>{l.item_name || itemName(l.item_id)}</td>
                    <td className="text-right font-mono tabular-nums">{Number(l.quantity_on_hand ?? 0)}</td>
                    <td className="font-mono">{String(l.receipt_date || '').slice(0, 10) || '—'}</td>
                    <td className="font-mono">{String(l.expiry_date || '').slice(0, 10) || '—'}</td>
                    <td className="text-right">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={async () => {
                            const ln = window.prompt('Lot number', l.lot_number || l.lotNumber || '');
                            if (ln == null) return;
                            const q = window.prompt('Quantity on hand', String(l.quantity_on_hand ?? 0));
                            try {
                              await commercialApi.updateInventoryLot(l.id, { lotNumber: ln, quantityOnHand: q === null ? undefined : Number(q) });
                              triggerShortcutNotice('Lot updated');
                              await load();
                            } catch (e: any) {
                              triggerShortcutNotice(e?.message || 'Update failed', 'error');
                            }
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm text-rose-600"
                          onClick={async () => {
                            if (!window.confirm('Void this lot? Only empty lots (qty 0) can be voided.')) return;
                            try {
                              await commercialApi.voidInventoryLot(l.id);
                              triggerShortcutNotice('Lot voided');
                              await load();
                            } catch (e: any) {
                              triggerShortcutNotice(e?.message || 'Void failed', 'error');
                            }
                          }}
                        >
                          Void
                        </button>
                      </div>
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

export default LotsView;