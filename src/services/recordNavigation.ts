/**
 * Cross-view record navigation.
 *
 * The app router has no record deep-links, so views that need to open a
 * specific record in another module (e.g. a quotation opening its customer in
 * the Customer Centre) dispatch a window event — the same pattern used by
 * `ACCOUNTING_UPDATED_EVENT`.
 *
 * Timing-safe: `openCustomerRecord`/`openInvoiceRecord` also stash the id in a
 * pending slot, because the target view may not be mounted yet when the event
 * fires (the event is dispatched synchronously, the view mounts on the next
 * render). The target view consumes the pending id once its list is loaded,
 * and the event listener covers the already-mounted case.
 */

export const OPEN_CUSTOMER_EVENT = 'pms:open-customer';
export const OPEN_INVOICE_EVENT = 'pms:open-invoice';

let pendingCustomerId: number | null = null;
let pendingInvoiceId: number | null = null;

function toPositiveInt(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Ask the Customer Centre to select and open a specific customer record. */
export function openCustomerRecord(customerId: number): void {
  const id = toPositiveInt(customerId);
  if (id == null) return;
  pendingCustomerId = id;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_CUSTOMER_EVENT, { detail: { customerId: id } }));
  }
}

/** Consume the pending customer id (once) if any. */
export function consumePendingCustomer(): number | null {
  const id = pendingCustomerId;
  pendingCustomerId = null;
  return id;
}

/** Ask the Invoices workspace to select and open a specific invoice record. */
export function openInvoiceRecord(invoiceId: number): void {
  const id = toPositiveInt(invoiceId);
  if (id == null) return;
  pendingInvoiceId = id;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_INVOICE_EVENT, { detail: { invoiceId: id } }));
  }
}

/** Consume the pending invoice id (once) if any. */
export function consumePendingInvoice(): number | null {
  const id = pendingInvoiceId;
  pendingInvoiceId = null;
  return id;
}
