import React, { useEffect, useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { formatCurrency } from '../../utils/currency';
import { documentsApi } from '../../services/documentsApi';
import { mapApiPreviewToModel } from '../../types/documents';
import { Loader2, CheckCircle2, AlertCircle, FileText, Printer, X, Truck, ShieldCheck } from 'lucide-react';

const STEP_LABEL: Record<string, string> = {
  production: 'Completing productionâ€¦',
  qc: 'Approving quality controlâ€¦',
  delivery: 'Recording physical deliveryâ€¦',
  invoice: 'Posting consolidated invoiceâ€¦',
  completed: 'Finalisingâ€¦',
};

/**
 * One-click examination batch workflow: consolidated preview -> one final
 * (attested) confirmation -> durable server checkpoints -> completed summary
 * with independent production-job and invoice references.
 */
export const ExamGroupWorkflowModal: React.FC<{ groupId: number; onClose: () => void }> = ({
  groupId,
  onClose,
}) => {
  const { getExamGroupSummary, runExamGroupWorkflow, companyProfile, openDocumentPreview } = useAccounting();
  const currency = companyProfile.currency || 'K';

  const [summary, setSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recipient, setRecipient] = useState('');
  const [dispatchDate, setDispatchDate] = useState(new Date().toISOString().slice(0, 10));
  const [attested, setAttested] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setSummary(await getExamGroupSummary(groupId));
    } catch (e: any) {
      setError(e?.message || 'Failed to load the examination batch summary');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId]);

  const openInvoice = async () => {
    if (!summary?.invoiceId) return;
    try {
      const preview = await documentsApi.getDocumentPreview('invoice', Number(summary.invoiceId));
      openDocumentPreview(mapApiPreviewToModel(preview, currency));
    } catch (e: any) {
      setError(e?.message || 'Could not open the generated invoice');
    }
  };

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const s = await runExamGroupWorkflow(groupId, {
        dispatchDate,
        recipientName: recipient || null,
        onProgress: (st) => setStep(st),
      });
      setSummary(s);
    } catch (e: any) {
      setError(e?.message || 'The batch workflow failed. Completed steps are saved; retry to resume.');
    } finally {
      setBusy(false);
      setStep(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md"
      onClick={() => !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Exam batch group workflow"
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200/70 bg-white shadow-[0_40px_120px_-20px_rgba(15,23,42,0.45)] dark:border-white/10 dark:bg-slate-900"
        onClick={e => e.stopPropagation()}
      >
        <div className="relative shrink-0 overflow-hidden border-b border-slate-200/70 bg-slate-950 px-6 py-5 text-white dark:border-white/10">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(56,189,248,0.22),transparent_35%),radial-gradient(circle_at_bottom_left,rgba(16,185,129,0.18),transparent_30%)]" />
          <div className="relative flex items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/15">
                <Printer className="h-5 w-5" strokeWidth={1.8} />
              </span>
              <div className="min-w-0">
                <p className="text-2xs font-semibold uppercase tracking-[0.24em] text-cyan-200/80">Exam Workflow</p>
                <h2 className="mt-1 truncate text-2xl font-semibold tracking-tight text-white">
                  {summary?.assessmentName || 'Examination Batch'}
                </h2>
                <p className="mt-1 text-body text-slate-300">
                  Group {summary?.groupReference ? summary.groupReference.slice(0, 8) : groupId}
                  {summary
                    ? ` · ${summary.classCount} classes · ${summary.subjectCount} papers · ${summary.learnerCount} learners`
                    : ' · Loading batch…'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => !busy && onClose()}
              aria-label="Close"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10 text-white ring-1 ring-white/10 transition hover:bg-white/15"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/70 p-5 dark:bg-slate-900">
          {error && (
            <div className="mb-4 flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-800 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex-1">
                <div className="text-body font-semibold">Action needed</div>
                <div className="mt-1 text-body leading-relaxed">{error}</div>
                <button onClick={load} className="mt-2 text-body font-semibold underline underline-offset-2">
                  Reload summary
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-body text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading batch summary…
            </div>
          ) : summary ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <RefCard icon={<Printer className="h-3.5 w-3.5" />} label="Production job" value={summary.parentJobNumber || 'Not generated yet'} />
                <RefCard icon={<FileText className="h-3.5 w-3.5" />} label="Invoice" value={summary.invoiceNumber || 'Not posted yet'} />
              </div>

              <div className="flex flex-wrap gap-2">
                <Chip ok={summary.productionCompleted} label="Production complete" />
                <Chip ok={summary.qcApproved} label="QC approved" />
                <Chip ok={summary.delivered} label="Delivered" />
                <Chip ok={summary.invoiced} label="Invoiced" />
              </div>

              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.03]">
                <div className="border-b border-slate-200 px-4 py-3 dark:border-white/10">
                  <div className="text-2xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">Batch breakdown</div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-body">
                    <thead>
                      <tr className="bg-slate-50 text-2xs uppercase tracking-wider text-slate-500 dark:bg-white/[0.02] dark:text-slate-400">
                        <th className="px-4 py-3 text-left font-semibold">Class / Subject</th>
                        <th className="px-4 py-3 text-right font-semibold">Qty</th>
                        <th className="px-4 py-3 text-right font-semibold">Cost</th>
                        <th className="px-4 py-3 text-left font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.classes.map((cls: any) => (
                        <React.Fragment key={cls.batchId}>
                          <tr className="bg-slate-100/70 dark:bg-white/[0.04]">
                            <td className="px-4 py-2.5 font-semibold text-slate-800 dark:text-slate-100" colSpan={2}>
                              {cls.className} · {cls.learnersCount} learners
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-slate-700 dark:text-slate-200">{formatCurrency(cls.learnersCount * cls.pricePerLearner, currency)}</td>
                            <td className="px-4 py-2.5" />
                          </tr>
                          {cls.subjects.map((s: any) => (
                            <tr key={s.paperId} className="border-t border-slate-100 dark:border-white/[0.06]">
                              <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{s.subjectName}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-600 dark:text-slate-300">{s.copies}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-600 dark:text-slate-300">{formatCurrency(s.materialCost, currency)}</td>
                              <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">{s.status}</td>
                            </tr>
                          ))}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 text-body dark:border-white/10 dark:bg-white/[0.03]">
                <span className="text-slate-500 dark:text-slate-400">Total production cost (WIP)</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">{formatCurrency(summary.totalCost, currency)}</span>
              </div>

              {!summary.invoiced ? (
                <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]">
                  <div className="flex items-center gap-2 text-2xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                    <Truck className="h-3.5 w-3.5" /> Physical delivery attestation
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-2xs font-medium text-slate-500 dark:text-slate-400">Received by</span>
                      <input
                        value={recipient}
                        onChange={e => setRecipient(e.target.value)}
                        placeholder="Recipient name"
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-body text-slate-900 outline-none transition focus:border-cyan-400 focus:ring-2 focus:ring-cyan-100 dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100 dark:focus:ring-cyan-500/20"
                      />
                    </label>
                    <label className="block">
                      <span className="text-2xs font-medium text-slate-500 dark:text-slate-400">Dispatch date</span>
                      <input
                        type="date"
                        value={dispatchDate}
                        onChange={e => setDispatchDate(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-body text-slate-900 outline-none transition focus:border-cyan-400 focus:ring-2 focus:ring-cyan-100 dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100 dark:focus:ring-cyan-500/20"
                      />
                    </label>
                  </div>
                  <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-body text-slate-600 dark:border-white/10 dark:bg-slate-950/30 dark:text-slate-300">
                    <input type="checkbox" checked={attested} onChange={e => setAttested(e.target.checked)} className="mt-0.5 h-4 w-4 accent-cyan-600" />
                    <span>
                      I confirm the entire batch has been physically produced, quality-checked and delivered. This records real delivery and posts one consolidated school invoice.
                    </span>
                  </label>
                  <button
                    onClick={run}
                    disabled={busy || !attested}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-body font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                    <span>{busy && step ? STEP_LABEL[step] || 'Processing…' : 'Generate Production & Invoice'}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-500/20 dark:bg-emerald-500/10">
                  <div className="flex items-center gap-2 text-2xs font-semibold uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" /> Batch completed
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 text-body">
                    <SummaryField label="Production job" value={summary.parentJobNumber || '—'} />
                    <SummaryField label="Invoice" value={summary.invoiceNumber || '—'} />
                    <SummaryField label="Production status" value={summary.productionCompleted ? 'Completed' : 'In progress'} />
                    <SummaryField label="Invoice status" value={summary.invoiced ? 'Posted' : 'Pending'} />
                  </div>
                  <button
                    onClick={openInvoice}
                    disabled={!summary.invoiceId}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-body font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <FileText className="h-4 w-4" /> Open Invoice {summary.invoiceNumber || ''}
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-6 py-4 dark:border-white/10 dark:bg-slate-900">
          <span className="text-body text-slate-500 dark:text-slate-400">
            {summary?.invoiced ? 'Batch completed and invoiced' : 'Delivery attestation is required before invoicing'}
          </span>
          <button
            type="button"
            onClick={() => !busy && onClose()}
            disabled={busy}
            className="rounded-xl border border-slate-200 px-4 py-2 text-body font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/[0.04]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

const RefCard: React.FC<{ icon: React.ReactNode; label: string; value: string }> = ({ icon, label, value }) => (
  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
    <div className="flex items-center gap-1.5 text-2xs uppercase font-bold text-slate-400">
      {icon} {label}
    </div>
    <div className="mt-1 font-mono font-bold text-slate-800 dark:text-slate-200 truncate">{value}</div>
  </div>
);

const Chip: React.FC<{ ok: boolean; label: string }> = ({ ok, label }) => (
  <span
    className={`px-2 py-0.5 rounded-full text-2xs font-bold border ${
      ok
        ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
        : 'bg-slate-50 text-slate-500 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
    }`}
  >
    {label}
  </span>
);

const SummaryField: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div>
    <div className="text-2xs uppercase font-bold text-slate-400">{label}</div>
    <div className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate">{value}</div>
  </div>
);
