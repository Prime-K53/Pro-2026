import React from 'react';
import { ArrowLeft, User, Truck, CreditCard, FileText, Clock, Printer } from 'lucide-react';
import { useAccounting } from '../../context/AccountingContext';
import { openCustomerRecord } from '../../services/recordNavigation';
import { documentsApi } from '../../services/documentsApi';

export interface InvoiceWorkspaceProps {
  workspace: any;
  onBack: () => void;
}

const money = (v: any) => (v === null || v === undefined ? '—' : String(v));
const shortDate = (v: any) => (v ? String(v).slice(0, 10) : '—');

export const InvoiceDetailsWorkspace: React.FC<InvoiceWorkspaceProps> = ({ workspace, onBack }) => {
  const { openPrimePreview } = useAccounting();
  const w = workspace || {};
  const inv = w.invoice || {};
  const totals = w.totals || {};
  const customer = w.customer || {};
  const lines = Array.isArray(w.lines) ? w.lines : [];
  const payments = Array.isArray(w.payments) ? w.payments : [];
  const credits = Array.isArray(w.credits) ? w.credits : [];
  const deposits = Array.isArray(w.deposits) ? w.deposits : [];
  const deliveryNotes = Array.isArray(w.deliveryNotes) ? w.deliveryNotes : [];
  const production = Array.isArray(w.production) ? w.production : [];
  const perms = w.permissions || {};

  const handlePrint = async () => {
    try {
      await documentsApi.getDocumentPreview('invoice', inv.id);
    } catch {
      // ignore
    }
  };


  const openReceipt = async (paymentId: number) => {
    try {
      await documentsApi.getDocumentPreview('payment_receipt', paymentId);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600">
          <ArrowLeft className="w-4 h-4" /> Back to invoices
        </button>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Invoice {inv.invoiceNumber}</h2>
        <span className="text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">{inv.status}</span>
      </div>

      {/* Header summary */}
      <div className="surface p-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        <div><div className="text-slate-500">Customer</div><div className="font-semibold">{inv.customerName}</div></div>
        <div><div className="text-slate-500">Invoice date</div><div className="font-semibold">{shortDate(inv.invoiceDate)}</div></div>
        <div><div className="text-slate-500">Due date</div><div className="font-semibold">{shortDate(inv.dueDate)}</div></div>
        <div><div className="text-slate-500">Currency</div><div className="font-semibold">{inv.currencyCode}</div></div>
        <div><div className="text-slate-500">Total</div><div className="font-semibold">{money(inv.total)}</div></div>
        <div><div className="text-slate-500">Paid</div><div className="font-semibold">{money(inv.amountPaid)}</div></div>
        <div><div className="text-slate-500">Outstanding</div><div className="font-semibold">{money(inv.balanceDue)}</div></div>
        <div><div className="text-slate-500">Created by</div><div className="font-semibold">{inv.createdByUsername || inv.createdBy || '—'}</div></div>
        <div><div className="text-slate-500">Payment status</div><div className="font-semibold">{inv.paymentStatus}</div></div>
        <div><div className="text-slate-500">Credit status</div><div className="font-semibold">{inv.creditStatus}</div></div>
        <div><div className="text-slate-500">Production</div><div className="font-semibold">{inv.productionStatus}</div></div>
        <div><div className="text-slate-500">Delivery</div><div className="font-semibold">{inv.deliveryStatus}</div></div>
        {inv.isOverdue && <div className="text-rose-600 font-semibold">Overdue {inv.daysOverdue} days</div>}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => openCustomerRecord(inv.customerId)} className="btn btn-secondary text-xs"><User className="w-3 h-3" /> Customer Centre</button>
        <button type="button" onClick={handlePrint} className="btn btn-secondary text-xs"><Printer className="w-3 h-3" /> Print</button>

      </div>

      {/* Financial summary */}
      <div className="surface p-4">
        <h3 className="text-sm font-bold mb-2">Financial summary</h3>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs">
          <div>Subtotal: {money(totals.subtotal ?? inv.subtotal)}</div>
          <div>Tax: {money(totals.tax ?? inv.taxAmount)}</div>
          <div>Total: {money(totals.total ?? inv.total)}</div>
          <div>Posted payments: {money(totals.postedPayments)}</div>
          <div>Allocated deposits: {money(totals.allocatedDeposits)}</div>
          <div>Allocated wallet credits: {money(totals.allocatedWalletCredits)}</div>
          <div>Credit notes: {money(totals.creditNotes)}</div>
          <div>Adjustments: {money(totals.adjustments)}</div>
          <div className="font-bold">Outstanding balance: {money(totals.outstandingBalance ?? inv.balanceDue)}</div>
        </div>
      </div>

      {/* Customer */}
      <div className="surface p-4">
        <h3 className="text-sm font-bold mb-2">Customer</h3>
        <div className="text-xs space-y-1">
          <div><span className="text-slate-500">Code:</span> {customer.customerCode}</div>
          <div><span className="text-slate-500">Company:</span> {customer.companyName}</div>
          <div><span className="text-slate-500">Contact:</span> {customer.contactName || '—'}</div>
          <div><span className="text-slate-500">Email:</span> {customer.email || '—'}</div>
          <div><span className="text-slate-500">Phone:</span> {customer.phone || '—'}</div>
          <div><span className="text-slate-500">Billing address:</span> {customer.billingAddress || '—'}</div>
          <div><span className="text-slate-500">Terms:</span> {customer.terms || '—'}</div>
          <div><span className="text-slate-500">Currency:</span> {customer.currencyCode}</div>
          <div><span className="text-slate-500">Balance:</span> {money(customer.balance)}</div>
          <div><span className="text-slate-500">Account role:</span> {customer.accountRole}</div>
          {customer.schoolParentCustomerId && <div><span className="text-slate-500">Parent account:</span> {customer.schoolParentName} (#{customer.schoolParentCustomerId})</div>}
          {customer.departmentCode && <div><span className="text-slate-500">Department code:</span> {customer.departmentCode}</div>}
        </div>
      </div>

      {/* Items */}
      <div className="surface p-4">
        <h3 className="text-sm font-bold mb-2">Items</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-slate-500"><th className="py-1">Description</th><th className="py-1 text-right">Qty</th><th className="py-1 text-right">Rate</th><th className="py-1 text-right">Amount</th>{perms.costDetailsIncluded && <><th className="py-1 text-right">Unit cost</th><th className="py-1 text-right">Total cost</th></>}</tr></thead>
            <tbody>
              {lines.map((l: any) => (
                <tr key={l.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1">{l.description}</td>
                  <td className="py-1 text-right">{money(l.quantity)}</td>
                  <td className="py-1 text-right">{money(l.rate)}</td>
                  <td className="py-1 text-right">{money(l.amount)}</td>
                  {perms.costDetailsIncluded && <><td className="py-1 text-right">{money(l.unitCost)}</td><td className="py-1 text-right">{money(l.totalCost)}</td></>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Payments */}
      <div className="surface p-4">
        <h3 className="text-sm font-bold mb-2">Payment history</h3>
        {payments.length === 0 ? <div className="text-xs text-slate-500">No payments recorded.</div> : (
          <table className="w-full text-xs">
            <thead><tr className="text-left text-slate-500"><th className="py-1">Date</th><th className="py-1">Reference</th><th className="py-1">Method</th><th className="py-1 text-right">Received</th><th className="py-1 text-right">Allocated</th><th className="py-1 text-right">Unallocated</th><th className="py-1">Status</th><th className="py-1">Receipt</th></tr></thead>
            <tbody>
              {payments.map((p: any) => (
                <tr key={p.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1">{shortDate(p.paymentDate)}</td>
                  <td className="py-1">{p.referenceNumber || p.paymentNumber}</td>
                  <td className="py-1">{p.paymentMethod}</td>
                  <td className="py-1 text-right">{money(p.amount)}</td>
                  <td className="py-1 text-right">{money(p.allocatedAmount)}</td>
                  <td className="py-1 text-right">{money(p.unallocatedAmount)}</td>
                  <td className="py-1">{p.status}</td>
                  <td className="py-1"><button type="button" className="text-brand-600 underline" onClick={() => void openReceipt(p.id)}>{p.receiptNumber}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Credits */}
      {credits.length > 0 && (
        <div className="surface p-4">
          <h3 className="text-sm font-bold mb-2">Credit notes / adjustments</h3>
          <table className="w-full text-xs">
            <thead><tr className="text-left text-slate-500"><th className="py-1">Credit #</th><th className="py-1">Date</th><th className="py-1">Status</th><th className="py-1 text-right">Total</th><th className="py-1 text-right">Applied</th></tr></thead>
            <tbody>
              {credits.map((c: any) => (
                <tr key={c.creditMemoId} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1">{c.creditNumber}</td>
                  <td className="py-1">{shortDate(c.creditDate)}</td>
                  <td className="py-1">{c.status}</td>
                  <td className="py-1 text-right">{money(c.total)}</td>
                  <td className="py-1 text-right">{money(c.appliedAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Deposits */}
      {deposits.length > 0 && (
        <div className="surface p-4">
          <h3 className="text-sm font-bold mb-2">Deposits / wallet allocations</h3>
          <table className="w-full text-xs">
            <thead><tr className="text-left text-slate-500"><th className="py-1">ID</th><th className="py-1">Source</th><th className="py-1 text-right">Amount</th><th className="py-1">Allocated at</th></tr></thead>
            <tbody>
              {deposits.map((d: any) => (
                <tr key={d.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1">{d.id}</td>
                  <td className="py-1">{d.sourceType}</td>
                  <td className="py-1 text-right">{money(d.amount)}</td>
                  <td className="py-1">{shortDate(d.allocatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Delivery notes */}
      {perms.canReadDelivery && deliveryNotes.length > 0 && (
        <div className="surface p-4">
          <h3 className="text-sm font-bold mb-2">Delivery notes</h3>
          {deliveryNotes.map((dn: any) => (
            <div key={dn.id} className="mb-3 text-xs">
              <div className="font-semibold">{dn.deliveryNumber} — {dn.status} ({shortDate(dn.dispatchDate)})</div>
              <div className="text-slate-500">Recipient: {dn.recipientName || '—'} | Driver: {dn.driverName || '—'} | Vehicle: {dn.vehicleReg || '—'} | Delivered by: {dn.deliveredBy || '—'}</div>
              {dn.deliveredAt && <div className="text-slate-500">Delivered at: {shortDate(dn.deliveredAt)}</div>}
              <ul className="list-disc ml-5 mt-1">
                {dn.lines.map((l: any) => <li key={l.id}>{l.description} — dispatched {money(l.quantityDispatched)}</li>)}
              </ul>
            </div>
          ))}
        </div>
      )}

      {/* Production */}
      {perms.canReadProduction && production.length > 0 && (
        <div className="surface p-4">
          <h3 className="text-sm font-bold mb-2">Production / printing jobs</h3>
          {production.map((p: any) => (
            <div key={p.id} className="mb-3 text-xs">
              <div className="font-semibold">{p.jobNumber} — {p.title} ({p.status})</div>
              <div className="text-slate-500">Type: {p.jobType} | Pages: {p.pages} | Copies: {p.copies} | Side: {p.printSide}</div>
              <div className="text-slate-500">Ordered: {money(p.orderedQty)} | QC approved: {money(p.qcApprovedQty)} | Delivered: {money(p.deliveredQty)} | Invoiced: {money(p.invoicedQty)}</div>
              {p.paperSpec && <div className="text-slate-500">Paper: {p.paperSpec}</div>}
              {p.machineName && <div className="text-slate-500">Machine: {p.machineName}</div>}
              {p.qcStatus && <div className="text-slate-500">QC: {p.qcStatus} {p.qcInspectedAt ? `(${shortDate(p.qcInspectedAt)})` : ''}</div>}
              {p.notes && <div className="text-slate-500">Notes: {p.notes}</div>}
            </div>
          ))}
        </div>
      )}

      {/* Notes */}
      {inv.notes && (
        <div className="surface p-4">
          <h3 className="text-sm font-bold mb-2">Notes</h3>
          <div className="text-xs whitespace-pre-wrap">{inv.notes}</div>
        </div>
      )}

      {/* Audit */}
      {perms.canReadAudit && (
        <div className="surface p-4">
          <h3 className="text-sm font-bold mb-2"><Clock className="w-3 h-3 inline" /> Activity timeline</h3>
          <p className="text-2xs text-slate-500">Record-scoped audit requires backend enhancement; showing placeholder.</p>
        </div>
      )}
    </div>
  );
};

export default InvoiceDetailsWorkspace;
