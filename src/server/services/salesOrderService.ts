import { Transaction } from '@electric-sql/pglite';
import { writeAuditLog } from '../audit.ts';
import { AccountingError, type ActorContext } from './accountingEngine.ts';
import { checkRouteIdempotency, saveRouteIdempotency } from './commercialHelpers.ts';
import { releaseActiveReservationsForLine, reserveStockForSalesOrderLine } from './stockReservationService.ts';
import { createWorkOrderForSalesOrderLine } from './workOrderService.ts';

export async function confirmSalesOrder(
  tx: Transaction,
  companyId: number,
  actor: ActorContext,
  salesOrderId: number,
  options: { idempotencyKey?: string | null } = {}
) {
  const idem = await checkRouteIdempotency<{ salesOrder: any }>(
    tx, companyId, 'sales_order_confirm', options.idempotencyKey, { salesOrderId }
  );
  if (idem.hit) return { ...idem.response, idempotentReplay: true };

  const soRes = await tx.query<any>(
    `SELECT * FROM sales_orders WHERE company_id = $1 AND id = $2 FOR UPDATE`,
    [companyId, salesOrderId]
  );
  if (soRes.rows.length === 0) throw new AccountingError(404, 'Sales order not found', 'SALES_ORDER_NOT_FOUND');
  const so = soRes.rows[0];
  if (so.status !== 'draft') {
    throw new AccountingError(409, `Only draft Sales Orders can be confirmed (current: ${so.status})`, 'INVALID_SO_STATUS');
  }

  const linesRes = await tx.query<any>(
    `SELECT * FROM sales_order_lines WHERE company_id = $1 AND sales_order_id = $2 ORDER BY line_order ASC, id ASC FOR UPDATE`,
    [companyId, salesOrderId]
  );
  if (linesRes.rows.length === 0) throw new AccountingError(409, 'Sales order has no lines', 'SO_NO_LINES');

  const reservations: any[] = [];
  const workOrders: any[] = [];
  for (const line of linesRes.rows) {
    const lineId = Number(line.id);
    const qty = Number(line.quantity);
    const qtyCancelled = Number(line.qty_cancelled || 0);
    const effectiveQty = qty - qtyCancelled;
    if (effectiveQty <= 0) continue;

    if (line.fulfillment_type === 'stock') {
      if (line.item_id == null) throw new AccountingError(400, `Stock line ${lineId} missing item_id`, 'SO_LINE_INVALID');
      const r = await reserveStockForSalesOrderLine(tx, {
        companyId,
        actor,
        salesOrderId,
        salesOrderLineId: lineId,
        itemId: Number(line.item_id),
        variantId: line.variant_id == null ? null : Number(line.variant_id),
        quantity: effectiveQty,
        idempotencyKey: options.idempotencyKey ? `${options.idempotencyKey}:line:${lineId}` : null,
      });
      reservations.push(r.reservation);
      await tx.query(`UPDATE sales_order_lines SET status = 'reserved', updated_at = NOW() WHERE company_id = $1 AND id = $2`, [companyId, lineId]);
    } else if (line.fulfillment_type === 'custom_print') {
      const w = await createWorkOrderForSalesOrderLine(tx, companyId, actor, {
        salesOrderId,
        salesOrderLineId: lineId,
        customerId: Number(so.customer_id),
        itemId: line.item_id == null ? null : Number(line.item_id),
        quantityOrdered: effectiveQty,
        dueDate: so.due_date || null,
        bomSnapshotJson: line.bom_snapshot_json,
        specJson: { ...(line.spec_json && typeof line.spec_json === 'object' ? line.spec_json : {}), estimateLineId: line.estimate_line_id, description: line.description, depositPercent: line.deposit_percent ?? 0, preDeliveryInvoiceAllowed: Boolean(line.pre_delivery_invoice_allowed) },
        notes: so.notes || null,
      });
      workOrders.push(w.workOrder);
    } else {
      throw new AccountingError(400, `Unsupported fulfillment type ${line.fulfillment_type}`, 'UNSUPPORTED_FULFILLMENT');
    }
  }

  await tx.query(
    `UPDATE sales_orders SET status = 'confirmed', confirmed_at = NOW(), confirmed_by = $3, updated_at = NOW()
      WHERE company_id = $1 AND id = $2`,
    [companyId, salesOrderId, actor.userId]
  );

  await writeAuditLog(tx, {
    companyId,
    actorUserId: actor.userId,
    actorUsername: actor.username,
    action: 'SALES_ORDER_CONFIRMED',
    tableName: 'sales_orders',
    recordId: salesOrderId,
    newValues: { salesOrderId, reservationCount: reservations.length, workOrderCount: workOrders.length },
  });

  const response = { salesOrder: { id: salesOrderId, status: 'confirmed' }, reservations, workOrders };
  await saveRouteIdempotency(tx, companyId, 'sales_order_confirm', options.idempotencyKey, idem.payloadHash, 200, response, actor.userId ?? 0);
  return response;
}

export async function cancelSalesOrder(
  tx: Transaction,
  companyId: number,
  actor: ActorContext,
  salesOrderId: number,
  reason?: string | null
) {
  const soRes = await tx.query<any>(
    `SELECT * FROM sales_orders WHERE company_id = $1 AND id = $2 FOR UPDATE`,
    [companyId, salesOrderId]
  );
  if (soRes.rows.length === 0) throw new AccountingError(404, 'Sales order not found', 'SALES_ORDER_NOT_FOUND');
  const so = soRes.rows[0];
  if (so.status === 'cancelled') return { salesOrder: { id: salesOrderId, status: 'cancelled' }, idempotentReplay: true };
  if (['fulfilled', 'closed'].includes(so.status)) {
    throw new AccountingError(409, `Cannot cancel Sales Order in status ${so.status}`, 'INVALID_SO_STATUS');
  }

  const linesRes = await tx.query<any>(
    `SELECT * FROM sales_order_lines WHERE company_id = $1 AND sales_order_id = $2 FOR UPDATE`,
    [companyId, salesOrderId]
  );

  let releasedReservations = 0;
  for (const line of linesRes.rows) {
    const lineId = Number(line.id);
    if (line.fulfillment_type === 'stock') {
      const rel = await releaseActiveReservationsForLine(tx, companyId, actor, lineId, reason || 'Sales order cancelled');
      releasedReservations += rel.releasedQty;
    }
    await tx.query(
      `UPDATE sales_order_lines SET status = 'cancelled', qty_cancelled = quantity, updated_at = NOW()
        WHERE company_id = $1 AND id = $2`,
      [companyId, lineId]
    );
    await tx.query(
      `UPDATE work_orders SET status = 'cancelled', updated_at = NOW()
        WHERE company_id = $1 AND sales_order_line_id = $2 AND status NOT IN ('delivered','cancelled')`,
      [companyId, lineId]
    );
  }

  await tx.query(
    `UPDATE sales_orders SET status = 'cancelled', cancelled_at = NOW(), cancelled_by = $3, cancel_reason = $4, updated_at = NOW()
      WHERE company_id = $1 AND id = $2`,
    [companyId, salesOrderId, actor.userId, reason || null]
  );

  await writeAuditLog(tx, {
    companyId,
    actorUserId: actor.userId,
    actorUsername: actor.username,
    action: 'SALES_ORDER_CANCELLED',
    tableName: 'sales_orders',
    recordId: salesOrderId,
    newValues: { reason: reason || null, releasedReservations },
  });

  return { salesOrder: { id: salesOrderId, status: 'cancelled' }, releasedReservations };
}

export async function getSalesOrderById(tx: Transaction, companyId: number, salesOrderId: number) {
  const soRes = await tx.query<any>(
    `SELECT * FROM sales_orders WHERE company_id = $1 AND id = $2`,
    [companyId, salesOrderId]
  );
  if (soRes.rows.length === 0) throw new AccountingError(404, 'Sales order not found', 'SALES_ORDER_NOT_FOUND');
  const lines = await tx.query<any>(
    `SELECT * FROM sales_order_lines WHERE company_id = $1 AND sales_order_id = $2 ORDER BY line_order ASC, id ASC`,
    [companyId, salesOrderId]
  );
  const reservations = await tx.query<any>(
    `SELECT * FROM stock_reservations WHERE company_id = $1 AND sales_order_id = $2 ORDER BY id ASC`,
    [companyId, salesOrderId]
  );
  const workOrders = await tx.query<any>(
    `SELECT * FROM work_orders WHERE company_id = $1 AND sales_order_id = $2 ORDER BY id ASC`,
    [companyId, salesOrderId]
  );
  return { ...soRes.rows[0], lines: lines.rows, reservations: reservations.rows, workOrders: workOrders.rows };
}

export async function listSalesOrders(tx: Transaction, companyId: number) {
  const res = await tx.query<any>(
    `SELECT so.*, c.company_name AS customer_name
       FROM sales_orders so
       LEFT JOIN customers c ON c.company_id = so.company_id AND c.id = so.customer_id
      WHERE so.company_id = $1
      ORDER BY so.order_date DESC, so.id DESC`,
    [companyId]
  );
  return res.rows;
}

export async function setSalesOrderLinePreDeliveryAllowed(
  tx: Transaction, companyId: number, actor: ActorContext, salesOrderLineId: number, allowed: boolean
) {
  const res = await tx.query<any>(`SELECT id, pre_delivery_invoice_allowed FROM sales_order_lines WHERE company_id = $1 AND id = $2 FOR UPDATE`, [companyId, salesOrderLineId]);
  if (res.rows.length === 0) throw new AccountingError(404, 'Sales order line not found', 'SO_LINE_NOT_FOUND');
  const before = Boolean(res.rows[0].pre_delivery_invoice_allowed);
  await tx.query(`UPDATE sales_order_lines SET pre_delivery_invoice_allowed = $3, updated_at = NOW() WHERE company_id = $1 AND id = $2`, [companyId, salesOrderLineId, Boolean(allowed)]);
  await writeAuditLog(tx, { companyId, actorUserId: actor.userId, actorUsername: actor.username, action: 'SO_LINE_PRE_DELIVERY_OVERRIDE_TOGGLED', tableName: 'sales_order_lines', recordId: salesOrderLineId, oldValues: { preDeliveryInvoiceAllowed: before }, newValues: { preDeliveryInvoiceAllowed: Boolean(allowed) } });
  return { salesOrderLineId, preDeliveryInvoiceAllowed: Boolean(allowed) };
}

export async function listFulfillmentInvoiceCandidates(tx: Transaction, companyId: number, customerId?: number) {
  const params: any[] = [companyId];
  let where = 'WHERE sol.company_id = $1';
  if (customerId) { params.push(customerId); where += ` AND so.customer_id = $${params.length}`; }
  const res = await tx.query<any>(
    `SELECT sol.id AS sales_order_line_id, sol.sales_order_id, so.sales_order_number, so.customer_id, c.company_name AS customer_name,
            sol.description, sol.quantity::text, sol.qty_delivered::text, sol.qty_invoiced::text, sol.qty_reserved::text,
            sol.qty_in_production::text, sol.qty_cancelled::text, sol.pre_delivery_invoice_allowed, sol.rate::text, sol.taxable, sol.item_id, sol.variant_id
       FROM sales_order_lines sol
       JOIN sales_orders so ON so.company_id = sol.company_id AND so.id = sol.sales_order_id
       LEFT JOIN customers c ON c.company_id = so.company_id AND c.id = so.customer_id
       ${where}
       ORDER BY so.id DESC, sol.line_order ASC, sol.id ASC`,
    params
  );
  return res.rows.map((r: any) => ({
    ...r,
    billableQty: Math.max(0, Number(r.qty_delivered) - Number(r.qty_invoiced)),
  }));
}