import crypto from 'node:crypto';
import { Transaction } from '@electric-sql/pglite';
import { writeAuditLog } from '../audit.ts';
import { AccountingError, type ActorContext } from './accountingEngine.ts';
import { checkRouteIdempotency, generateNextDocNumber, saveRouteIdempotency } from './commercialHelpers.ts';

export interface Vehicle { id: number; companyId: number; registration: string; make: string | null; model: string | null; capacityKg: string | null; capacityVolume: string | null; status: string; createdAt: string; }
export interface Driver { id: number; companyId: number; employeeId: number | null; name: string; phone: string | null; licenseNumber: string; licenseExpiry: string | null; status: string; createdAt: string; }
export interface DeliverySchedule { id: number; companyId: number; deliveryNoteId: number; scheduledDate: string; timeWindow: string | null; assignedDriverId: number | null; assignedVehicleId: number | null; status: string; createdAt: string; }

export async function listVehicles(tx: Transaction, companyId: number): Promise<Vehicle[]> {
  const res = await tx.query<any>(`SELECT * FROM vehicles WHERE company_id = $1 ORDER BY registration`, [companyId]);
  return res.rows.map((r: any) => ({ id: Number(r.id), companyId: Number(r.company_id), registration: r.registration, make: r.make, model: r.model, capacityKg: r.capacity_kg, capacityVolume: r.capacity_volume, status: r.status, createdAt: r.created_at }));
}

export async function createVehicle(tx: Transaction, companyId: number, input: any): Promise<Vehicle> {
  const res = await tx.query<any>(`INSERT INTO vehicles (company_id, registration, make, model, capacity_kg, capacity_volume) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [companyId, input.registration, input.make || null, input.model || null, input.capacityKg || null, input.capacityVolume || null]);
  const r = res.rows[0];
  return { id: Number(r.id), companyId: Number(r.company_id), registration: r.registration, make: r.make, model: r.model, capacityKg: r.capacity_kg, capacityVolume: r.capacity_volume, status: r.status, createdAt: r.created_at };
}

export async function listDrivers(tx: Transaction, companyId: number): Promise<Driver[]> {
  const res = await tx.query<any>(`SELECT * FROM drivers WHERE company_id = $1 ORDER BY name`, [companyId]);
  return res.rows.map((r: any) => ({ id: Number(r.id), companyId: Number(r.company_id), employeeId: r.employee_id ? Number(r.employee_id) : null, name: r.name, phone: r.phone, licenseNumber: r.license_number, licenseExpiry: r.license_expiry, status: r.status, createdAt: r.created_at }));
}

export async function createDriver(tx: Transaction, companyId: number, input: any): Promise<Driver> {
  const res = await tx.query<any>(`INSERT INTO drivers (company_id, name, phone, license_number, license_expiry, employee_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [companyId, input.name, input.phone || null, input.licenseNumber, input.licenseExpiry || null, input.employeeId || null]);
  const r = res.rows[0];
  return { id: Number(r.id), companyId: Number(r.company_id), employeeId: r.employee_id ? Number(r.employee_id) : null, name: r.name, phone: r.phone, licenseNumber: r.license_number, licenseExpiry: r.license_expiry, status: r.status, createdAt: r.created_at };
}

export async function listSchedules(tx: Transaction, companyId: number): Promise<DeliverySchedule[]> {
  const res = await tx.query<any>(`SELECT * FROM delivery_schedules WHERE company_id = $1 ORDER BY scheduled_date`, [companyId]);
  return res.rows.map((r: any) => ({ id: Number(r.id), companyId: Number(r.company_id), deliveryNoteId: Number(r.delivery_note_id), scheduledDate: r.scheduled_date, timeWindow: r.time_window, assignedDriverId: r.assigned_driver_id ? Number(r.assigned_driver_id) : null, assignedVehicleId: r.assigned_vehicle_id ? Number(r.assigned_vehicle_id) : null, status: r.status, createdAt: r.created_at }));
}

export async function createSchedule(tx: Transaction, companyId: number, input: any): Promise<DeliverySchedule> {
  const res = await tx.query<any>(`INSERT INTO delivery_schedules (company_id, delivery_note_id, scheduled_date, time_window, assigned_driver_id, assigned_vehicle_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [companyId, input.deliveryNoteId, input.scheduledDate, input.timeWindow || null, input.assignedDriverId || null, input.assignedVehicleId || null]);
  const r = res.rows[0];
  return { id: Number(r.id), companyId: Number(r.company_id), deliveryNoteId: Number(r.delivery_note_id), scheduledDate: r.scheduled_date, timeWindow: r.time_window, assignedDriverId: r.assigned_driver_id ? Number(r.assigned_driver_id) : null, assignedVehicleId: r.assigned_vehicle_id ? Number(r.assigned_vehicle_id) : null, status: r.status, createdAt: r.created_at };
}

// ─── Delivery Note interfaces ────────────────────────────────────────────────

export interface DeliveryNote {
  id: number; companyId: number; deliveryNumber: string; customerId: number;
  invoiceId: number | null; invoiceNumber?: string | null;
  dispatchDate: string; deliveredAt: string | null; driverName: string | null;
  vehicleReg: string | null; recipientName: string | null; status: string;
  notes: string | null; deliveryCost: string; createdAt: string;
  lines?: DeliveryNoteLine[];
}

export interface DeliveryNoteLine {
  id: number; companyId: number; deliveryNoteId: number;
  printingJobId: number | null; examPaperId: number | null;
  description: string; quantityDispatched: string;
}

function mapNote(r: any): DeliveryNote {
  return {
    id: Number(r.id),
    companyId: Number(r.company_id),
    deliveryNumber: r.delivery_number,
    customerId: Number(r.customer_id),
    invoiceId: r.invoice_id != null ? Number(r.invoice_id) : null,
    invoiceNumber: r.invoice_number ?? null,
    dispatchDate: r.dispatch_date,
    deliveredAt: r.delivered_at ?? null,
    driverName: r.driver_name ?? null,
    vehicleReg: r.vehicle_reg ?? null,
    recipientName: r.recipient_name ?? null,
    status: r.status,
    notes: r.notes ?? null,
    deliveryCost: r.delivery_cost ?? '0',
    createdAt: r.created_at,
  };
}

function mapLine(l: any): DeliveryNoteLine {
  return {
    id: Number(l.id),
    companyId: Number(l.company_id),
    deliveryNoteId: Number(l.delivery_note_id),
    printingJobId: l.printing_job_id != null ? Number(l.printing_job_id) : null,
    examPaperId: l.exam_paper_id != null ? Number(l.exam_paper_id) : null,
    description: l.description,
    quantityDispatched: l.quantity_dispatched,
  };
}

// ─── Delivery Note CRUD ──────────────────────────────────────────────────────

export async function listDeliveryNotes(tx: Transaction, companyId: number): Promise<DeliveryNote[]> {
  const res = await tx.query<any>(
    `SELECT dn.*, inv.invoice_number
       FROM delivery_notes dn
       LEFT JOIN invoices inv ON inv.company_id = dn.company_id AND inv.id = dn.invoice_id
      WHERE dn.company_id = $1
      ORDER BY dn.dispatch_date DESC, dn.id DESC`,
    [companyId]
  );
  return res.rows.map(mapNote);
}

export async function getDeliveryNote(tx: Transaction, companyId: number, id: number): Promise<DeliveryNote> {
  const noteRes = await tx.query<any>(
    `SELECT dn.*, inv.invoice_number
       FROM delivery_notes dn
       LEFT JOIN invoices inv ON inv.company_id = dn.company_id AND inv.id = dn.invoice_id
      WHERE dn.company_id = $1 AND dn.id = $2`,
    [companyId, id]
  );
  if (!noteRes.rows.length) throw new AccountingError(404, 'Delivery note not found', 'NOT_FOUND');
  const note = mapNote(noteRes.rows[0]);
  const linesRes = await tx.query<any>(
    `SELECT * FROM delivery_note_lines WHERE company_id = $1 AND delivery_note_id = $2 ORDER BY id ASC`,
    [companyId, id]
  );
  note.lines = linesRes.rows.map(mapLine);
  return note;
}

export async function createDeliveryNote(
  tx: Transaction,
  companyId: number,
  input: any,
  actor?: ActorContext
): Promise<DeliveryNote & { idempotentReplay?: boolean }> {
  const customerId = Number(input.customerId);
  if (!Number.isInteger(customerId) || customerId <= 0) {
    throw new AccountingError(400, 'customerId is required', 'INVALID_CUSTOMER');
  }
  if (!input.dispatchDate) {
    throw new AccountingError(400, 'dispatchDate is required', 'INVALID_DATE');
  }

  const idem = await checkRouteIdempotency<{ deliveryNote: DeliveryNote }>(
    tx,
    companyId,
    'delivery_note_create',
    input.idempotencyKey,
    { ...input, idempotencyKey: undefined }
  );
  if (idem.hit) return { ...idem.response.deliveryNote, idempotentReplay: true };

  const invoiceId = input.invoiceId != null ? Number(input.invoiceId) : null;
  if (invoiceId != null) {
    if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
      throw new AccountingError(400, 'invoiceId must be a positive integer', 'INVALID_INVOICE');
    }
    const invRes = await tx.query<{ id: number; customer_id: number; status: string }>(
      `SELECT id, customer_id, status FROM invoices WHERE company_id = $1 AND id = $2 FOR UPDATE`,
      [companyId, invoiceId]
    );
    if (invRes.rows.length === 0) {
      throw new AccountingError(404, 'Invoice not found', 'INVOICE_NOT_FOUND');
    }
    const inv = invRes.rows[0];
    if (inv.status === 'voided') {
      throw new AccountingError(409, 'Cannot create a delivery note for a voided invoice', 'INVOICE_VOIDED');
    }
    if (Number(inv.customer_id) !== customerId) {
      throw new AccountingError(409, 'Delivery note customer must match invoice customer', 'CUSTOMER_MISMATCH');
    }
  }

  const deliveryNumber = await generateNextDocNumber(tx, companyId, 'delivery_notes', 'delivery_number', 'DN');

  const res = await tx.query<any>(
    `INSERT INTO delivery_notes (
       company_id, delivery_number, customer_id, invoice_id, dispatch_date, driver_name, vehicle_reg, recipient_name, notes, delivery_cost, delivered_by
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING *`,
    [
      companyId,
      deliveryNumber,
      customerId,
      invoiceId,
      input.dispatchDate,
      input.driverName || null,
      input.vehicleReg || null,
      input.recipientName || null,
      input.notes || null,
      input.deliveryCost || 0,
      actor?.userId ?? null,
    ]
  );
  const note = mapNote(res.rows[0]);

  if (Array.isArray(input.lines) && input.lines.length > 0) {
    const lines: DeliveryNoteLine[] = [];
    for (const line of input.lines) {
      const description = String(line.description || '').trim();
      const qty = Number(line.quantityDispatched);
      if (!description) throw new AccountingError(400, 'Delivery note line description is required', 'INVALID_LINE');
      if (!Number.isFinite(qty) || qty <= 0) throw new AccountingError(400, 'Delivery note line quantityDispatched must be > 0', 'INVALID_LINE');
      const lr = await tx.query<any>(
        `INSERT INTO delivery_note_lines (company_id, delivery_note_id, printing_job_id, exam_paper_id, description, quantity_dispatched)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [companyId, note.id, line.printingJobId || null, line.examPaperId || null, description, qty]
      );
      lines.push(mapLine(lr.rows[0]));
    }
    note.lines = lines;
  } else {
    note.lines = [];
  }

  await writeAuditLog(tx, {
    companyId,
    actorUserId: actor?.userId,
    actorUsername: actor?.username,
    action: 'DELIVERY_NOTE_CREATED',
    tableName: 'delivery_notes',
    recordId: note.id,
    newValues: {
      deliveryNumber,
      customerId,
      invoiceId,
      status: note.status,
      lineCount: note.lines?.length || 0,
    },
  });

  await saveRouteIdempotency(
    tx,
    companyId,
    'delivery_note_create',
    input.idempotencyKey,
    idem.payloadHash,
    201,
    { deliveryNote: note },
    actor?.userId ?? 0
  );

  // Re-fetch to include joined invoice_number when present
  return getDeliveryNote(tx, companyId, note.id);
}

export async function createDeliveryNoteFromInvoice(
  tx: Transaction,
  companyId: number,
  invoiceId: number,
  input: any,
  actor?: ActorContext,
  idempotencyKey?: string | null
): Promise<DeliveryNote & { idempotentReplay?: boolean }> {
  const idem = await checkRouteIdempotency<{ deliveryNote: DeliveryNote }>(
    tx,
    companyId,
    'delivery_note_from_invoice',
    idempotencyKey,
    { invoiceId, dispatchDate: input.dispatchDate ?? null, notes: input.notes ?? null, driverName: input.driverName ?? null, vehicleReg: input.vehicleReg ?? null, recipientName: input.recipientName ?? null }
  );
  if (idem.hit) return { ...idem.response.deliveryNote, idempotentReplay: true };

  const invRes = await tx.query<any>(
    `SELECT id, invoice_number, customer_id, status, is_sales_receipt
       FROM invoices
      WHERE company_id = $1 AND id = $2
      FOR UPDATE`,
    [companyId, invoiceId]
  );
  if (invRes.rows.length === 0) {
    throw new AccountingError(404, 'Invoice not found', 'INVOICE_NOT_FOUND');
  }
  const inv = invRes.rows[0];
  if (inv.status === 'voided') {
    throw new AccountingError(409, 'Cannot generate a delivery note for a voided invoice', 'INVOICE_VOIDED');
  }

  const existingDn = await tx.query<{ id: number; delivery_number: string; status: string }>(
    `SELECT id, delivery_number, status
       FROM delivery_notes
      WHERE company_id = $1 AND invoice_id = $2 AND status <> 'cancelled'
      ORDER BY id DESC
      LIMIT 1
      FOR UPDATE`,
    [companyId, invoiceId]
  );
  if (existingDn.rows.length > 0) {
    const existing = existingDn.rows[0];
    throw new AccountingError(
      409,
      `Invoice ${inv.invoice_number} already has an active delivery note (${existing.delivery_number}, ${existing.status})`,
      'DELIVERY_NOTE_ALREADY_EXISTS'
    );
  }

  const linesRes = await tx.query<any>(
    `SELECT id, description, quantity::text, item_id, variant_id
       FROM invoice_lines
      WHERE company_id = $1 AND invoice_id = $2
      ORDER BY line_order ASC, id ASC`,
    [companyId, invoiceId]
  );
  if (linesRes.rows.length === 0) {
    throw new AccountingError(409, 'Invoice has no lines to dispatch', 'INVOICE_NO_LINES');
  }

  const dispatchDate = input.dispatchDate || new Date().toISOString().slice(0, 10);
  const customerId = Number(inv.customer_id);
  const deliveryNumber = await generateNextDocNumber(tx, companyId, 'delivery_notes', 'delivery_number', 'DN');

  const dnIns = await tx.query<any>(
    `INSERT INTO delivery_notes (
       company_id, delivery_number, customer_id, invoice_id, dispatch_date, driver_name, vehicle_reg, recipient_name, notes, delivery_cost, delivered_by, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'prepared')
     RETURNING *`,
    [
      companyId,
      deliveryNumber,
      customerId,
      invoiceId,
      dispatchDate,
      input.driverName || null,
      input.vehicleReg || null,
      input.recipientName || null,
      input.notes || null,
      Number(input.deliveryCost || 0),
      actor?.userId ?? null,
    ]
  );
  const note = mapNote(dnIns.rows[0]);

  const lines: DeliveryNoteLine[] = [];
  for (const l of linesRes.rows) {
    const qty = Number(l.quantity);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    const lr = await tx.query<any>(
      `INSERT INTO delivery_note_lines (
         company_id, delivery_note_id, printing_job_id, exam_paper_id, description, quantity_dispatched
       ) VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [companyId, note.id, null, null, l.description, qty]
    );
    lines.push(mapLine(lr.rows[0]));
  }
  if (lines.length === 0) {
    throw new AccountingError(409, 'Invoice has no dispatchable lines', 'INVOICE_NO_LINES');
  }
  note.lines = lines;

  await writeAuditLog(tx, {
    companyId,
    actorUserId: actor?.userId,
    actorUsername: actor?.username,
    action: 'DELIVERY_NOTE_CREATED_FROM_INVOICE',
    tableName: 'delivery_notes',
    recordId: note.id,
    newValues: {
      deliveryNumber,
      customerId,
      invoiceId,
      invoiceNumber: inv.invoice_number,
      status: 'prepared',
      lineCount: lines.length,
    },
  });

  await saveRouteIdempotency(
    tx,
    companyId,
    'delivery_note_from_invoice',
    idempotencyKey,
    idem.payloadHash,
    201,
    { deliveryNote: note },
    actor?.userId ?? 0
  );

  return getDeliveryNote(tx, companyId, note.id);
}

export async function dispatchDeliveryNote(
  tx: Transaction,
  companyId: number,
  id: number,
  input: { driverName?: string; vehicleReg?: string; assignedDriverId?: number; assignedVehicleId?: number }
): Promise<DeliveryNote> {
  const check = await tx.query<any>(
    `SELECT status FROM delivery_notes WHERE company_id = $1 AND id = $2`,
    [companyId, id]
  );
  if (!check.rows.length) throw new AccountingError(404, 'Delivery note not found', 'NOT_FOUND');
  if (check.rows[0].status !== 'prepared') {
    throw new AccountingError(422, `Cannot dispatch: delivery note is '${check.rows[0].status}', expected 'prepared'`, 'INVALID_STATUS');
  }

  const res = await tx.query<any>(
    `UPDATE delivery_notes
     SET status = 'in_transit',
         driver_name = COALESCE($3, driver_name),
         vehicle_reg = COALESCE($4, vehicle_reg)
     WHERE company_id = $1 AND id = $2
     RETURNING *`,
    [companyId, id, input.driverName || null, input.vehicleReg || null]
  );
  return mapNote(res.rows[0]);
}

export async function markDelivered(
  tx: Transaction,
  companyId: number,
  id: number,
  input: { recipientName?: string; notes?: string }
): Promise<DeliveryNote> {
  const check = await tx.query<any>(
    `SELECT status FROM delivery_notes WHERE company_id = $1 AND id = $2`,
    [companyId, id]
  );
  if (!check.rows.length) throw new AccountingError(404, 'Delivery note not found', 'NOT_FOUND');
  if (check.rows[0].status !== 'in_transit') {
    throw new AccountingError(422, `Cannot mark delivered: delivery note is '${check.rows[0].status}', expected 'in_transit'`, 'INVALID_STATUS');
  }

  const res = await tx.query<any>(
    `UPDATE delivery_notes
     SET status = 'delivered',
         delivered_at = NOW(),
         recipient_name = COALESCE($3, recipient_name),
         notes = COALESCE($4, notes)
     WHERE company_id = $1 AND id = $2
     RETURNING *`,
    [companyId, id, input.recipientName || null, input.notes || null]
  );
  return mapNote(res.rows[0]);
}

export async function cancelDeliveryNote(tx: Transaction, companyId: number, id: number): Promise<DeliveryNote> {
  const check = await tx.query<any>(
    `SELECT status FROM delivery_notes WHERE company_id = $1 AND id = $2`,
    [companyId, id]
  );
  if (!check.rows.length) throw new AccountingError(404, 'Delivery note not found', 'NOT_FOUND');
  if (!['prepared', 'in_transit'].includes(check.rows[0].status)) {
    throw new AccountingError(422, `Cannot cancel: delivery note is '${check.rows[0].status}'`, 'INVALID_STATUS');
  }

  const res = await tx.query<any>(
    `UPDATE delivery_notes SET status = 'cancelled' WHERE company_id = $1 AND id = $2 RETURNING *`,
    [companyId, id]
  );
  return mapNote(res.rows[0]);
}