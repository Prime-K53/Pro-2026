import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { loadServerConfig } from '../../src/server/config.ts';
import { createServerDatabase } from '../../src/server/db.ts';
import { createApiExpressApp } from '../../src/server/app.ts';

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pms-invws-'));
  const baseCfg = loadServerConfig();
  const db = await createServerDatabase(
    { ...baseCfg, nodeEnv: 'test', isProduction: false, attachmentsDir: tmpDir },
    { inMemory: true, seedDemo: true }
  );
  const app = createApiExpressApp(db);
  const server = await new Promise<http.Server>(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as { port: number };
  const base = `http://127.0.0.1:${addr.port}`;

  async function req(method: string, pathname: string, body?: any, cookie?: string) {
    const res = await fetch(`${base}${pathname}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { json = null; }
    const sc = res.headers.get('set-cookie');
    const c = sc ? sc.split(';')[0] : cookie;
    return { status: res.status, json, cookie: c || cookie || '' };
  }

  const login = await req('POST', '/api/auth/login', { identifier: 'admin', password: 'PrintingAdmin#2026' });
  assert.equal(login.status, 200);
  const cookie = login.cookie;

  const custs = await req('GET', '/api/customers', undefined, cookie);
  const custId = custs.json.customers?.[0]?.id;
  assert.ok(custId);

  const inv = await req('POST', '/api/invoices', { customerId: custId, taxRate: 0, lines: [{ description: 'Line', quantity: 2, rate: 50, taxable: false }] }, cookie);
  assert.equal(inv.status, 201);
  const invId = inv.json.invoice.id;

  const ws = await req('GET', `/api/invoices/${invId}/workspace`, undefined, cookie);
  assert.equal(ws.status, 200);
  assert.ok(ws.json.workspace);
  assert.equal(ws.json.workspace.invoice.id, invId);
  assert.equal(ws.json.workspace.totals.total, '100.0000');
  assert.equal(ws.json.workspace.lines.length, 1);
  assert.ok(ws.json.workspace.customer);
  assert.ok(Array.isArray(ws.json.workspace.payments));

  // 404 for unknown
  const notFound = await req('GET', '/api/invoices/999999/workspace', undefined, cookie);
  assert.equal(notFound.status, 404);

  server.close();
  console.log('invoice-workspace: OK');
}

main().catch(err => { console.error(err); process.exit(1); });
