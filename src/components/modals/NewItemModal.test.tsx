import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

vi.mock('../../context/AccountingContext', () => ({
  useAccounting: () => ({
    isNewItemOpen: true,
    setIsNewItemOpen: vi.fn(),
    inventoryItems: [],
    accounts: [],
    companyProfile: { currency: 'MWK', salesTaxRate: 0.16 },
    getRawUsageUnitCost: () => 0,
    computeBomUnitCost: () => 0,
    triggerShortcutNotice: vi.fn(),
  }),
}));

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ hasPermission: () => true }),
}));

vi.mock('../../services/commercialApi', () => ({
  commercialApi: {
    getNextNumber: vi.fn(),
    createInventoryItem: vi.fn(),
  },
}));

import { NewItemModal } from './NewItemModal';
import { commercialApi } from '../../services/commercialApi';

describe('NewItemModal SKU auto-generation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('prefills the SKU field with the server preview', async () => {
    (commercialApi.getNextNumber as any).mockResolvedValue('PRT-0001');

    render(<NewItemModal />);

    await waitFor(() =>
      expect(screen.getByDisplayValue('PRT-0001')).toBeInTheDocument()
    );
    expect(commercialApi.getNextNumber).toHaveBeenCalledWith('sku', {
      itemType: 'printed_product',
    });
  });

  it('leaves the SKU blank (server will assign) when the preview is unavailable', async () => {
    (commercialApi.getNextNumber as any).mockRejectedValue(new Error('offline'));

    render(<NewItemModal />);

    // The hint still advertises auto-generation; the field itself stays empty.
    await waitFor(() =>
      expect(screen.getByText(/Leave blank to auto-generate/)).toBeInTheDocument()
    );
  });
});