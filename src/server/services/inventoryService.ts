import type { Transaction } from '@electric-sql/pglite';
import { AccountingError, postJournalEntry, type ActorContext } from './accountingEngine.ts';
import { formatDecimal4, parseDecimal4 } from '../lib/decimal.ts';
import { formatDecimal6, parseDecimal6 } from './commercialHelpers.ts';
import { writeAuditLog } from '../audit.ts';
import {
  consumeApprovalRequest,
  evaluateApprovalGate,
  type ApprovalRequestRow,
} from './approvalService.ts';

/**
 * Server-side inventory master data and perpetual-inventory adjustments.
 *
 * The browser used to mutate `on_hand` locally and fake the corresponding
 * balance-sheet entry. Both now happen here, inside one transaction, so the
 * stock ledger and the general ledger can never disagree.
 */

export interface AdjustInventoryInput {
  adjustmentQty: string | number;
  reason?: string | null;
  adjustmentDate?: string | null;
  /** Optional counter account for the value of the adjustment. */
  counterAccountId?: number | null;
  unitCost?: string | number | null;
  idempotencyKey?: string | null;
  /**
   * For shrinkage write-offs: an approved maker-checker request that authorises
   * this write-off. Required when the company's `inventory_writeoff` approval
   * policy is enabled and the write-off value meets its threshold.
   */
  approvalRequestId?: number | null;
}

/**
 * Result of an inventory adjustment.
 *
 * A shrinkage write-off that requires maker-checker approval returns
 * `approvalRequired: true` WITHOUT posting the journal or changing stock; the
 * pending approval request is committed and the caller answers 202. Once the
 * request is approved, the caller re-submits with `approvalRequestId` and the
 * adjustment completes normally.
 */
export type AdjustInventoryResult =
  | {
      approvalRequired: true;
      approvalRequest: ApprovalRequestRow | null;
      itemId: number;
      sku: string;
    }
  | {
      approvalRequired?: false;
      adjustmentId: number;
      itemId: number;
      sku: string;
      name: string;
      quantityDelta: string;
      onHandBefore: string;
      onHandAfter: string;
      unitCost: string;
      value: string;
      counterAccountId: number;
      journalTransactionId: number;
      entryNumber: string;
      idempotentReplay: boolean;
    };

function parseQuantity(value: string | number): bigint {
  const scaled = parseDecimal4(value);
  if (scaled === 0n) {
    throw new AccountingError(400, 'Adjustment quantity must not be zero', 'INVALID_ADJUSTMENT_QTY');
  }
  return scaled;
}

function assertIsoDate(value: string | null | undefined, fallback: string): string {
  const raw = String(value || '').trim();
  if (!raw) return fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new AccountingError(400, 'adjustmentDate must be YYYY-MM-DD', 'INVALID_DATE');
  }
  return raw;
}

/**
 * Resolve the account that absorbs the value of a stock adjustment.
 *
 * A decrease (shrinkage / write-off) is an expense; an increase (found stock /
 * correction) is other income. An explicit `counterAccountId` always wins.
 */
export async function resolveCounterAccountId(
  tx: Transaction,
  companyId: number,
  direction: 1 | -1,
  explicitAccountId?: number | null
): Promise<number> {
  if (explicitAccountId) {
    const acc = await tx.query<{ id: number; account_type: string }>(
      `SELECT id, account_type FROM accounts
        WHERE company_id = $1 AND id = $2 AND is_active = TRUE`,
      [companyId, Number(explicitAccountId)]
    );
    if (acc.rows.length === 0) {
      throw new AccountingError(400, 'Counter account not found in active company', 'COUNTER_ACCOUNT_NOT_FOUND');
    }
    return Number(acc.rows[0].id);
  }

  const preferred =
    direction === -1
      ? `code IN ('5900', '5990', '5910') OR code LIKE '59%'`
      : `code IN ('4900', '4990', '4950') OR code LIKE '49%'`;

  const preferredTypes =
    direction === -1
      ? `account_type IN ('Expense', 'OtherExpense')`
      : `account_type IN ('OtherIncome')`;

  const first = await tx.query<{ id: number }>(
    `SELECT id FROM accounts
      WHERE company_id = $1 AND is_active = TRUE AND (${preferredTypes})
      ORDER BY CASE WHEN ${preferred} THEN 0 ELSE 1 END, code NULLS LAST, id
      LIMIT 1`,
    [companyId]
  );
  if (first.rows.length > 0) return Number(first.rows[0].id);

  const fallback = await tx.query<{ id: number }>(
    `SELECT id FROM accounts
      WHERE company_id = $1 AND is_active = TRUE AND account_type IN ('Expense', 'OtherExpense', 'OtherIncome')
      ORDER BY id LIMIT 1`,
    [companyId]
  );
  if (fallback.rows.length > 0) return Number(fallback.rows[0].id);

  throw new AccountingError(
    400,
    'No counter account is available to record the inventory adjustment. Set up an expense or other-income account first, or pass counterAccountId.',
    'NO_COUNTER_ACCOUNT'
  );
}

export async function adjustInventoryStock(
  tx: Transaction,
  companyId: number,
  actor: ActorContext,
  itemId: number,
  input: AdjustInventoryInput
): Promise<AdjustInventoryResult> {
  const id = Number(itemId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AccountingError(400, 'Invalid inventory item id', 'INVALID_ITEM_ID');
  }

  const delta4 = parseQuantity(input.adjustmentQty);
  const today = new Date().toISOString().slice(0, 10);
  const adjDate = assertIsoDate(input.adjustmentDate, today);

  const itemRes = await tx.query<{
    id: number;
    sku: string;
    name: string;
    item_type: string;
    unit_cost: string;
    avg_cost: string;
    on_hand: string;
    asset_account_id: number;
    location: string | null;
  }>(
    `SELECT id, sku, name, item_type, unit_cost::text, avg_cost::text, on_hand::text, asset_account_id, location
       FROM inventory_items
      WHERE company_id = $1 AND id = $2
      FOR UPDATE`,
    [companyId, id]
  );
  if (itemRes.rows.length === 0) {
    throw new AccountingError(404, 'Inventory item not found in active company', 'ITEM_NOT_FOUND');
  }
  const item = itemRes.rows[0];

  if (!['raw_material', 'stationery'].includes(item.item_type)) {
    throw new AccountingError(
      400,
      `Only stocked items (raw material or stationery) can be adjusted. "${item.name}" is not a stocked item.`,
      'ITEM_NOT_STOCKED'
    );
  }

  const prevOnHand4 = parseDecimal4(item.on_hand);
  const nextOnHand4 = prevOnHand4 + delta4;
  if (nextOnHand4 < 0n) {
    throw new AccountingError(
      409,
      `Adjustment would take "${item.name}" below zero on hand (current ${item.on_hand})`,
      'NEGATIVE_STOCK'
    );
  }

  // Unit cost: prefer the moving average, fall back to the standard cost.
  const unitCost4 =
    input.unitCost !== undefined && input.unitCost !== null
      ? parseDecimal4(input.unitCost)
      : parseDecimal4(item.avg_cost) || parseDecimal4(item.unit_cost);
  if (unitCost4 < 0n) {
    throw new AccountingError(400, 'Unit cost cannot be negative', 'INVALID_UNIT_COST');
  }

  const value4 = (delta4 * unitCost4) / 10000n; // 4dp quantity × 4dp cost → 4dp value
  if (value4 === 0n) {
    throw new AccountingError(400, 'Adjustment has no monetary value', 'ZERO_VALUE_ADJUSTMENT');
  }
  // Journal lines must carry positive debit/credit magnitudes regardless of the
  // adjustment direction; `value4` itself is signed (negative for a write-off).
  const absValue4 = value4 < 0n ? -value4 : value4;

  const direction: 1 | -1 = delta4 > 0n ? 1 : -1;
  const counterAccountId = await resolveCounterAccountId(
    tx,
    companyId,
    direction,
    input.counterAccountId
  );

  const reason = String(input.reason || '').trim() || 'Manual stock adjustment';
  const description = `Inventory adjustment — ${item.sku} ${item.name} (${delta4 > 0n ? '+' : ''}${formatDecimal4(delta4)})`;

  // Maker-checker gate for shrinkage write-offs (D-2). A write-off (negative
  // delta) that meets the company's `inventory_writeoff` approval threshold must
  // be authorised by a second approver before it can hit the ledger. When a
  // pending request is created we return without posting; the caller answers 202.
  let approvalRequestId: number | null = input.approvalRequestId ?? null;
  if (direction === -1) {
    const gate = await evaluateApprovalGate(tx, companyId, actor, {
      actionType: 'inventory_writeoff',
      entityType: 'inventory_item',
      amount: value4 < 0n ? -value4 : value4,
      businessDate: adjDate,
      payload: {
        itemId: id,
        sku: item.sku,
        quantityDelta: formatDecimal4(delta4),
        unitCost: formatDecimal4(unitCost4),
        reason,
      },
      approvalRequestId: input.approvalRequestId ?? null,
      idempotencyKey: input.idempotencyKey || null,
    });
    if (gate.requiresApproval) {
      // Pending approval committed; do NOT change stock or post the journal.
      return {
        approvalRequired: true,
        approvalRequest: gate.request,
        itemId: id,
        sku: item.sku,
      };
    }
    approvalRequestId = gate.request?.id ?? approvalRequestId;
  }

  const posted = await postJournalEntry(tx, companyId, actor, {
    txnDate: adjDate,
    description,
    memo: reason,
    reference: item.sku,
    sourceType: 'inventory_adjustment',
    sourceId: id,
    idempotencyKey: input.idempotencyKey || null,
    lines:
      direction === 1
        ? [
            { accountId: Number(item.asset_account_id), debit: formatDecimal4(absValue4), description },
            { accountId: counterAccountId, credit: formatDecimal4(absValue4), description: 'Inventory gain (found stock)' },
          ]
        : [
            { accountId: Number(item.asset_account_id), credit: formatDecimal4(absValue4), description },
            { accountId: counterAccountId, debit: formatDecimal4(absValue4), description: 'Inventory shrinkage / write-off' },
          ],
  });

  await tx.query(
    `UPDATE inventory_items
        SET on_hand = $3::NUMERIC(19,6),
            avg_cost = CASE WHEN $4 > 0 AND $6::NUMERIC(19,6) = 0 THEN $5::NUMERIC(19,6) ELSE avg_cost END
      WHERE company_id = $1 AND id = $2`,
    [companyId, id, formatDecimal4(nextOnHand4), unitCost4, formatDecimal4(unitCost4), formatDecimal4(prevOnHand4)]
  );

  // Keep the per-location balance in sync with on_hand (G1): apply the same
  // delta to the item's home location, creating the row if it does not exist.
  {
    const loc = item.location || 'Main';
    const balRes = await tx.query<{ id: number; qty: string }>(
      `SELECT id, qty::text FROM stock_balances
        WHERE company_id = $1 AND item_id = $2 AND variant_id IS NULL AND lower(location) = lower($3)
        FOR UPDATE`,
      [companyId, id, loc]
    );
    if (balRes.rows.length > 0) {
      const newBal = parseDecimal4(balRes.rows[0].qty) + delta4;
      await tx.query(
        `UPDATE stock_balances SET qty = $3::NUMERIC(19,6), updated_at = now()
          WHERE company_id = $1 AND id = $2`,
        [companyId, balRes.rows[0].id, formatDecimal4(newBal < 0n ? 0n : newBal)]
      );
    } else {
      const newBal = nextOnHand4 < 0n ? 0n : nextOnHand4;
      await tx.query(
        `INSERT INTO stock_balances (company_id, item_id, variant_id, location, qty, updated_at)
         VALUES ($1, $2, NULL, $3, $4::NUMERIC(19,6), now())`,
        [companyId, id, loc, formatDecimal4(newBal)]
      );
    }
  }

  await tx.query(
    `INSERT INTO inventory_movements (
       company_id, item_id, movement_type, quantity_delta, unit_cost,
       balance_qty, balance_avg_cost, source_type, source_id
     ) VALUES ($1, $2, 'adjustment', $3::NUMERIC(19,6), $4::NUMERIC(19,6), $5::NUMERIC(19,6), $6::NUMERIC(19,6), 'inventory_adjustment', $7)`,
    [
      companyId,
      id,
      formatDecimal4(delta4),
      formatDecimal4(unitCost4),
      formatDecimal4(nextOnHand4),
      formatDecimal4(unitCost4),
      posted.transaction.id,
    ]
  );

  const adjIns = await tx.query<{ id: number }>(
    `INSERT INTO inventory_adjustments (company_id, adj_date, memo, journal_txn_id, created_by)
     VALUES ($1, $2::DATE, $3, $4, $5)
     RETURNING id`,
    [companyId, adjDate, reason, posted.transaction.id, actor.userId]
  );

  // Consume the maker-checker approval that authorised this write-off (no-op for
  // increases or when no approval was required).
  if (approvalRequestId) {
    await consumeApprovalRequest(
      tx,
      companyId,
      actor,
      approvalRequestId,
      'inventory_adjustment',
      Number(adjIns.rows[0].id)
    );
  }

  await writeAuditLog(tx, {
    companyId,
    actorUserId: actor.userId,
    actorUsername: actor.username,
    action: 'INVENTORY_ADJUSTED',
    tableName: 'inventory_items',
    recordId: id,
    newValues: {
      sku: item.sku,
      quantityDelta: formatDecimal4(delta4),
      onHandBefore: item.on_hand,
      onHandAfter: formatDecimal4(nextOnHand4),
      value: formatDecimal4(value4),
      reason,
      journalTransactionId: posted.transaction.id,
    },
  });

  return {
    adjustmentId: Number(adjIns.rows[0].id),
    itemId: id,
    sku: item.sku,
    name: item.name,
    quantityDelta: formatDecimal4(delta4),
    onHandBefore: item.on_hand,
    onHandAfter: formatDecimal4(nextOnHand4),
    unitCost: formatDecimal4(unitCost4),
    value: formatDecimal4(value4),
    counterAccountId,
    journalTransactionId: posted.transaction.id,
    entryNumber: posted.transaction.entryNumber,
    idempotentReplay: posted.idempotentReplay,
  };
}

export interface UpdateInventoryItemInput {
  sku?: string | null;
  name?: string;
  description?: string | null;
  reorderPoint?: string | number | null;
  unitCost?: string | number | null;
  salesPrice?: string | number | null;
  purchaseUnit?: string | null;
  usageUnit?: string | null;
  conversionFactor?: string | number | null;
  barcode?: string | null;
  cogsAccountId?: number | null;
  incomeAccountId?: number | null;
  assetAccountId?: number | null;
}

export async function updateInventoryItem(
  tx: Transaction,
  companyId: number,
  actor: ActorContext,
  itemId: number,
  input: UpdateInventoryItemInput
) {
  const id = Number(itemId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AccountingError(400, 'Invalid inventory item id', 'INVALID_ITEM_ID');
  }

  const current = await tx.query<Record<string, any>>(
    `SELECT id, sku, name, description, unit_cost::text, avg_cost::text, sales_price::text,
            reorder_point::text, purchase_unit, usage_unit, conversion_factor::text, item_type,
            cogs_account_id, income_account_id, asset_account_id
       FROM inventory_items
      WHERE company_id = $1 AND id = $2
      FOR UPDATE`,
    [companyId, id]
  );
  if (current.rows.length === 0) {
    throw new AccountingError(404, 'Inventory item not found in active company', 'ITEM_NOT_FOUND');
  }
  const item = current.rows[0];

  const name = input.name === undefined ? item.name : String(input.name).trim();
  if (!name) throw new AccountingError(400, 'Item name is required', 'NAME_REQUIRED');

  // SKU is the item's business identifier, so it is renameable but must stay
  // unique within the company (enforced by uq_inventory_items_company_sku_lower).
  const sku =
    input.sku === undefined || input.sku === null ? item.sku : String(input.sku).trim();
  if (!sku) throw new AccountingError(400, 'SKU is required', 'SKU_REQUIRED');
  if (sku.length > 64) {
    throw new AccountingError(400, 'SKU must be 64 characters or fewer', 'INVALID_SKU');
  }
  if (sku.toLowerCase() !== String(item.sku).toLowerCase()) {
    const clash = await tx.query<{ id: number }>(
      `SELECT id FROM inventory_items
        WHERE company_id = $1 AND LOWER(sku) = LOWER($2) AND id <> $3
        LIMIT 1`,
      [companyId, sku, id]
    );
    if (clash.rows.length > 0) {
      throw new AccountingError(
        409,
        `SKU "${sku}" is already used by another item in this company`,
        'DUPLICATE_SKU'
      );
    }
  }

  const description = input.description === undefined ? item.description : input.description;
  const reorderPoint =
    input.reorderPoint === undefined || input.reorderPoint === null
      ? item.reorder_point
      : formatDecimal4(parseDecimal4(input.reorderPoint));
  const unitCost =
    input.unitCost === undefined || input.unitCost === null
      ? item.unit_cost
      : formatDecimal4(parseDecimal4(input.unitCost));
  const salesPrice =
    input.salesPrice === undefined || input.salesPrice === null
      ? item.sales_price
      : formatDecimal4(parseDecimal4(input.salesPrice));
  const purchaseUnit = input.purchaseUnit === undefined ? item.purchase_unit : input.purchaseUnit;
  const usageUnit = input.usageUnit === undefined ? item.usage_unit : input.usageUnit;
  const conversionFactor =
    input.conversionFactor === undefined || input.conversionFactor === null
      ? item.conversion_factor
      : formatDecimal4(parseDecimal4(input.conversionFactor));

  if (parseDecimal4(conversionFactor) <= 0n) {
    throw new AccountingError(400, 'conversionFactor must be greater than zero', 'INVALID_CONVERSION_FACTOR');
  }
  if (item.item_type === 'raw_material' && parseDecimal4(salesPrice) !== 0n) {
    throw new AccountingError(
      400,
      'Raw materials cannot carry a customer selling price',
      'RAW_MATERIAL_NOT_FOR_SALE'
    );
  }

  // Barcode handling
  let barcode: string | null = null;
  if (input.barcode === undefined) {
    barcode = item.barcode;
  } else if (input.barcode === null || input.barcode === '') {
    barcode = null;
  } else {
    barcode = String(input.barcode).trim();
    if (barcode) {
      const barcodeRes = await tx.query<{ id: number }>(
        `SELECT id FROM inventory_items WHERE company_id = $1 AND barcode = $2 AND id <> $3 LIMIT 1`,
        [companyId, barcode, id]
      );
      if (barcodeRes.rows.length > 0) {
        throw new AccountingError(
          409,
          `Barcode "${barcode}" is already used by another item in this company`,
          'DUPLICATE_BARCODE'
        );
      }
    }
  }

  const resolveAccount = async (
    provided: number | null | undefined,
    current: number | null,
    label: string
  ): Promise<number | null> => {
    if (provided === undefined || provided === null) return current ?? null;
    const aid = Number(provided);
    if (!Number.isInteger(aid) || aid <= 0) {
      throw new AccountingError(400, `${label} is invalid`, 'INVALID_ACCOUNT');
    }
    const r = await tx.query<{ id: number }>(
      `SELECT id FROM accounts WHERE company_id = $1 AND id = $2 AND is_active = TRUE LIMIT 1`,
      [companyId, aid]
    );
    if (r.rows.length === 0) {
      throw new AccountingError(400, `${label} not found in active company`, 'ACCOUNT_NOT_FOUND');
    }
    return aid;
  };
  const cogsAccountId = await resolveAccount(input.cogsAccountId, item.cogs_account_id ?? null, 'COGS account');
  const incomeAccountId = await resolveAccount(input.incomeAccountId, item.income_account_id ?? null, 'Income account');
  const assetAccountId = await resolveAccount(input.assetAccountId, item.asset_account_id ?? null, 'Asset account');

  const updated = await tx.query<Record<string, any>>(
    `UPDATE inventory_items
        SET sku = $11,
            name = $3,
            description = $4,
            reorder_point = $5::NUMERIC(19,6),
            unit_cost = $6::NUMERIC(19,6),
            sales_price = $7::NUMERIC(19,4),
            purchase_unit = $8,
            usage_unit = $9,
            conversion_factor = $10::NUMERIC(19,6),
            barcode = $12,
            cogs_account_id = $13,
            income_account_id = $14,
            asset_account_id = $15
      WHERE company_id = $1 AND id = $2
      RETURNING id, sku, name, description, unit_cost::text, avg_cost::text, sales_price::text,
                on_hand::text, reorder_point::text, purchase_unit, usage_unit, conversion_factor::text, barcode,
                cogs_account_id, income_account_id, asset_account_id`,
    [companyId, id, name, description, reorderPoint, unitCost, salesPrice, purchaseUnit, usageUnit, conversionFactor, sku, barcode, cogsAccountId, incomeAccountId, assetAccountId]
  );

  await writeAuditLog(tx, {
    companyId,
    actorUserId: actor.userId,
    actorUsername: actor.username,
    action: 'INVENTORY_ITEM_UPDATED',
    tableName: 'inventory_items',
    recordId: id,
    oldValues: { sku: item.sku, name: item.name },
    newValues: {
      sku,
      name,
      reorderPoint,
      unitCost,
      salesPrice,
      conversionFactor,
    },
  });

  return updated.rows[0];
}

export interface BomLineInput {
  rawMaterialItemId: number;
  quantityPerUnit: string | number;
  notes?: string | null;
}

/**
 * Replace the full bill-of-materials component set for a printed_product /
 * printing_service item in one transaction. Validates parent type, component
 * existence/type, positive quantities, no self-reference and no duplicates;
 * the DB trigger additionally guarantees every component is a raw material.
 */
export async function replaceItemBom(
  tx: Transaction,
  companyId: number,
  actor: ActorContext,
  itemId: number,
  lines: BomLineInput[]
): Promise<{ itemId: number; componentCount: number }> {
  const id = Number(itemId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AccountingError(400, 'Invalid inventory item id', 'INVALID_ITEM_ID');
  }

  const itemRes = await tx.query<{ id: number; item_type: string; sku: string }>(
    `SELECT id, item_type, sku FROM inventory_items
      WHERE company_id = $1 AND id = $2
      FOR UPDATE`,
    [companyId, id]
  );
  if (itemRes.rows.length === 0) {
    throw new AccountingError(404, 'Inventory item not found', 'ITEM_NOT_FOUND');
  }
  const item = itemRes.rows[0];
  if (!['printed_product', 'printing_service'].includes(item.item_type)) {
    throw new AccountingError(
      400,
      'A bill of materials is only valid for printed_product or printing_service items',
      'BOM_PARENT_TYPE_INVALID'
    );
  }

  const seen = new Set<number>();
  const parsed: { raw: number; qty: string; notes: string | null }[] = [];
  for (const line of lines) {
    const raw = Number(line.rawMaterialItemId);
    if (!Number.isInteger(raw) || raw <= 0) {
      throw new AccountingError(400, 'Invalid raw material id', 'INVALID_RAW_MATERIAL');
    }
    if (raw === id) {
      throw new AccountingError(400, 'A BOM component cannot reference its parent item', 'BOM_SELF_REFERENCE');
    }
    const qty6 = parseDecimal6(line.quantityPerUnit);
    if (qty6 <= 0n) {
      throw new AccountingError(400, 'BOM quantity per unit must be greater than zero', 'INVALID_BOM_QUANTITY');
    }
    if (seen.has(raw)) {
      throw new AccountingError(400, 'Duplicate raw material in BOM', 'DUPLICATE_BOM_COMPONENT');
    }
    seen.add(raw);
    parsed.push({ raw, qty: formatDecimal6(qty6), notes: line.notes ?? null });
  }

  for (const p of parsed) {
    const rm = await tx.query<{ item_type: string }>(
      `SELECT item_type FROM inventory_items WHERE company_id = $1 AND id = $2`,
      [companyId, p.raw]
    );
    if (rm.rows.length === 0) {
      throw new AccountingError(400, `Raw material ${p.raw} not found`, 'RAW_MATERIAL_NOT_FOUND');
    }
    if (rm.rows[0].item_type !== 'raw_material') {
      throw new AccountingError(400, `Component ${p.raw} is not a raw material`, 'BOM_COMPONENT_NOT_RAW');
    }
  }

  await tx.query(`DELETE FROM item_bom_components WHERE company_id = $1 AND parent_item_id = $2`, [companyId, id]);
  for (const p of parsed) {
    await tx.query(
      `INSERT INTO item_bom_components (
         company_id, parent_item_id, raw_material_item_id, quantity_per_unit, notes, created_by
       ) VALUES ($1, $2, $3, $4::NUMERIC(19,6), $5, $6)`,
      [companyId, id, p.raw, p.qty, p.notes, actor.userId]
    );
  }

  await writeAuditLog(tx, {
    companyId,
    actorUserId: actor.userId,
    actorUsername: actor.username,
    action: 'ITEM_BOM_UPDATED',
    tableName: 'item_bom_components',
    recordId: id,
    newValues: { itemId: id, sku: item.sku, componentCount: parsed.length },
  });

  return { itemId: id, componentCount: parsed.length };
}

export interface VariantInput {
  sku: string;
  name?: string | null;
  unitCost?: number | string | null;
  salesPrice?: number | string | null;
  onHand?: number | string | null;
  reorderPoint?: number | string | null;
}

/** Replace an item's variant set (stationery / printed_product) atomically. */
export async function replaceItemVariants(
  tx: Transaction,
  companyId: number,
  actor: ActorContext,
  itemId: number,
  variants: VariantInput[]
): Promise<{ itemId: number; variantCount: number }> {
  const id = Number(itemId);
  if (!Number.isInteger(id) || id <= 0) throw new AccountingError(400, 'Invalid inventory item id', 'INVALID_ITEM_ID');
  const itemRes = await tx.query<{ id: number; item_type: string; sku: string }>(
    `SELECT id, item_type, sku FROM inventory_items WHERE company_id=$1 AND id=$2 FOR UPDATE`,
    [companyId, id]
  );
  if (!itemRes.rows.length) throw new AccountingError(404, 'Inventory item not found', 'ITEM_NOT_FOUND');
  if (!['stationery', 'printed_product'].includes(itemRes.rows[0].item_type)) {
    throw new AccountingError(400, 'Variants are only valid for stationery or printed_product items', 'VARIANTS_PARENT_TYPE_INVALID');
  }
  const seen = new Set<string>();
  const parsed = variants.map(v => {
    const sku = String(v.sku || '').trim();
    if (!sku) throw new AccountingError(400, 'Variant SKU is required', 'INVALID_VARIANT_SKU');
    const key = sku.toLowerCase();
    if (seen.has(key)) throw new AccountingError(400, `Duplicate variant SKU ${sku}`, 'DUPLICATE_VARIANT_SKU');
    seen.add(key);
    return {
      sku,
      name: String(v.name || sku).trim(),
      unitCost: formatDecimal4(parseDecimal4(v.unitCost ?? 0)),
      salesPrice: formatDecimal4(parseDecimal4(v.salesPrice ?? 0)),
      onHand: formatDecimal4(parseDecimal4(v.onHand ?? 0)),
      reorderPoint: formatDecimal4(parseDecimal4(v.reorderPoint ?? 0)),
    };
  });
  await tx.query(`DELETE FROM item_variants WHERE company_id=$1 AND item_id=$2`, [companyId, id]);
  for (const v of parsed) {
    await tx.query(
      `INSERT INTO item_variants (company_id, item_id, variant_name, sku, unit_cost, sales_price, on_hand, reorder_point)
       VALUES ($1,$2,$3,$4,$5::NUMERIC(19,6),$6::NUMERIC(19,4),$7::NUMERIC(19,6),$8::NUMERIC(19,6))`,
      [companyId, id, v.name, v.sku, v.unitCost, v.salesPrice, v.onHand, v.reorderPoint]
    );
  }
  await writeAuditLog(tx, { companyId, actorUserId: actor.userId, actorUsername: actor.username, action: 'ITEM_VARIANTS_UPDATED', tableName: 'item_variants', recordId: id, newValues: { itemId: id, variantCount: parsed.length } });
  return { itemId: id, variantCount: parsed.length };
}

export async function updateInventoryLot(
  tx: Transaction,
  companyId: number,
  actor: ActorContext,
  lotId: number,
  input: { lotNumber?: string; quantityOnHand?: string | number | null; expiryDate?: string | null }
): Promise<any> {
  const id = Number(lotId);
  if (!Number.isInteger(id) || id <= 0) throw new AccountingError(400, 'Invalid lot id', 'INVALID_LOT_ID');
  const lotRes = await tx.query<{ id: number; lot_number: string }>(
    `SELECT id, lot_number FROM inventory_lots WHERE company_id=$1 AND id=$2 FOR UPDATE`,
    [companyId, id]
  );
  if (!lotRes.rows.length) throw new AccountingError(404, 'Lot not found', 'LOT_NOT_FOUND');
  const lotNumber = input.lotNumber != null ? String(input.lotNumber).trim() : lotRes.rows[0].lot_number;
  if (!lotNumber) throw new AccountingError(400, 'Lot number is required', 'LOT_NUMBER_REQUIRED');
  const qty = input.quantityOnHand != null ? parseDecimal4(input.quantityOnHand) : null;
  if (qty != null && qty < 0n) throw new AccountingError(400, 'Quantity on hand cannot be negative', 'NEGATIVE_LOT_QTY');
  const r = await tx.query(
    `UPDATE inventory_lots
        SET lot_number = $3,
            quantity_on_hand = COALESCE($4::NUMERIC(19,6), quantity_on_hand),
            expiry_date = $5::DATE,
            updated_at = now()
      WHERE company_id=$1 AND id=$2
      RETURNING id, lot_number, quantity_on_hand::text, expiry_date::text`,
    [companyId, id, lotNumber, qty != null ? formatDecimal4(qty) : null, input.expiryDate ?? null]
  );
  await writeAuditLog(tx, { companyId, actorUserId: actor.userId, actorUsername: actor.username, action: 'INVENTORY_LOT_UPDATED', tableName: 'inventory_lots', recordId: id, newValues: { lotNumber } });
  return r.rows[0];
}

export async function voidInventoryLot(
  tx: Transaction,
  companyId: number,
  actor: ActorContext,
  lotId: number
): Promise<{ id: number }> {
  const id = Number(lotId);
  if (!Number.isInteger(id) || id <= 0) throw new AccountingError(400, 'Invalid lot id', 'INVALID_LOT_ID');
  const del = await tx.query<{ id: number }>(
    `DELETE FROM inventory_lots WHERE company_id=$1 AND id=$2 AND quantity_on_hand = 0 RETURNING id`,
    [companyId, id]
  );
  if (!del.rows.length) throw new AccountingError(409, 'Only empty lots (quantity 0) can be voided', 'LOT_NOT_EMPTY');
  await writeAuditLog(tx, { companyId, actorUserId: actor.userId, actorUsername: actor.username, action: 'INVENTORY_LOT_VOIDED', tableName: 'inventory_lots', recordId: id });
  return { id };
}

