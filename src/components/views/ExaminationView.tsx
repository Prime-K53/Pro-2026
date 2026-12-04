import React, { useState, useMemo, useEffect } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { printingApi } from '../../services/printingApi';
import { useAuth } from '../../context/AuthContext';
import { ExamPaper } from '../../types/accounting';
import { documentsApi } from '../../services/documentsApi';
import {
  mapApiPreviewToModel,
  mapExamBatchToPreviewModel,
  mapLocalInvoiceToPreviewModel,
} from '../../types/documents';
import { formatCurrency, getCurrencySymbol } from '../../utils/currency';
import { appDialog } from '../../design-system';
import { AdvancedActionsMenu } from '../actions/AdvancedActionsMenu';
import { ExamGroupWorkflowModal } from './ExamGroupWorkflowModal';
import { PageShell, PageHeader, MetricTile } from '../common/ui';
import { RecordNumberLink } from '../common/RecordNumberLink';
import {
  OPEN_EXAM_EVENT,
  consumePendingExamTarget,
  openInvoiceRecord,
  type GenericRecordOpenTarget,
} from '../../services/recordNavigation';
import { useExamGroupSelection } from '../../hooks/useExamGroupSelection';
import { resolveActions } from '../../actions/evaluateActions';
import type { ActionEligibilityContext, AdvancedActionDefinition } from '../../actions/types';
import {
  BookOpen,
  Plus,
  Search,
  Printer,
  CheckCircle2,
  Clock,
  FileText,
  X,
  Trash2,
  Copy,
  Layers,
  AlertCircle,
  TrendingUp,
  Eye,
  Truck,
  History,
  RotateCcw,
  Ban,
  ShieldCheck,
  Package,
  Sparkles,
} from 'lucide-react';
import {
  buildPaperStockFromInventoryItem,
  buildTonerSpecFromInventoryItem,
  calculateExaminationProductionWorkflow,
} from '../../shared/printingWorkflows';
import type { TonerMachineSpec } from '../../shared/tonerCalc';

const EXAM_PRESS_CAPABILITY: TonerMachineSpec = {
  machineId: 'exam-digital-press',
  name: 'Examination Production Press',
  processType: 'digital_press',
  supportsColour: false,
  supportsDuplex: true,
  status: 'active',
};

interface DraftBatchRow {
  className: string;
  learnersCount: number;
  pricePerLearner: number;
  subjectName: string;
  pages: number;
  copies: number;
  bindingType: ExamPaper['bindingType'];
}

export const ExaminationView: React.FC = () => {
  const {
    companyProfile,
    customers,
    inventoryItems,
    examPapers,
    printingContracts,
    addExamPapersBatch,
    updateExamPaper,
    editExamPaper,
    updateExamPaperStatus,
    deliverExamPaper,
    deleteExamPaper,
    cancelExamPaper,
    reprintExamPaper,
    getExamPaperEvents,
    getExamReconciliation,
    createConsolidatedSchoolInvoice,
    linkExamPapersInvoice,
    getRawUsageUnitCost,
    getInvoiceById,
    openDocumentPreview,
    setCurrentView,
    triggerShortcutNotice,
  } = useAccounting();
  const { activeCompany, hasPermission, authenticated, permissions } = useAuth();
  const canReadCosts = hasPermission('exams:view_confidential');
  const currency = companyProfile.currency || 'K';
  const currencySymbol = getCurrencySymbol(currency);

  const rawMaterials = useMemo(
    () => inventoryItems.filter(i => i.type === 'raw_material'),
    [inventoryItems]
  );
  const defaultPaperId =
    rawMaterials.find(r => (r.usageUnit || '').toLowerCase().includes('sheet'))?.id ||
    rawMaterials[0]?.id ||
    '';
  const defaultTonerId =
    rawMaterials.find(r => (r.usageUnit || '').toLowerCase().includes('impression'))?.id ||
    rawMaterials[1]?.id ||
    rawMaterials[0]?.id ||
    '';

  const printServiceItems = useMemo(
    () => inventoryItems.filter(i => i.type === 'printing_service' || i.type === 'printed_product'),
    [inventoryItems]
  );

  // Filters & selection
  const [selectedSchoolFilter, setSelectedSchoolFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPaperIds, setSelectedPaperIds] = useState<string[]>([]);
  const [highlightedPaperId, setHighlightedPaperId] = useState<string | null>(null);
  // Selecting a class summary opens its own subject-paper production queue.
  // Keep only the stable group key in state; the authoritative papers continue
  // to come from the current server-backed examination data.
  const [selectedClassQueueKey, setSelectedClassQueueKey] = useState<string | null>(null);

  const applyExamTarget = React.useCallback(
    (target: GenericRecordOpenTarget) => {
      const match = examPapers.find((p) => {
        if (target.recordId && (String(p.id) === String(target.recordId) || Number(p.backendId) === target.recordId)) return true;
        if (target.recordNumber && p.jobNumber.toLowerCase() === target.recordNumber.toLowerCase()) return true;
        return false;
      });
      if (!match) return;
      setSelectedSchoolFilter('all');
      setStatusFilter('all');
      setSearchQuery('');
      setSelectedClassQueueKey(null);
      setHighlightedPaperId(String(match.id));
      window.setTimeout(() => {
        const el = document.querySelector(`tr[data-record-id="exam-${match.id}"]`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 80);
    },
    [examPapers]
  );

  useEffect(() => {
    const pending = consumePendingExamTarget();
    if (pending) applyExamTarget(pending);
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<GenericRecordOpenTarget>).detail;
      if (detail) applyExamTarget(detail);
    };
    window.addEventListener(OPEN_EXAM_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EXAM_EVENT, onOpen);
  }, [applyExamTarget]);

  // Batch / New Exam Job Modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [batchSubmissionId, setBatchSubmissionId] = useState(
    () => `exam-sub-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const [schoolCustomerId, setSchoolCustomerId] = useState(
    customers.find(c => c.customerType === 'school')?.id || customers[0]?.id || ''
  );
  useEffect(() => {
    if (!schoolCustomerId || schoolCustomerId === 'all') {
      const first = customers.find(c => c.customerType === 'school')?.id || customers[0]?.id;
      if (first) setSchoolCustomerId(String(first));
    }
  }, [customers, schoolCustomerId]);
  const [assessmentName, setAssessmentName] = useState('Term 2 End-of-Term Examinations');
  const [paperSize, setPaperSize] = useState<ExamPaper['paperSize']>('A4');
  const [printSide, setPrintSide] = useState<ExamPaper['printSide']>('Duplex');
  const [printingItemId, setPrintingItemId] = useState(printServiceItems[0]?.id || 'item-srv-3');
  const [rawPaperItemId, setRawPaperItemId] = useState(defaultPaperId);
  const [rawTonerItemId, setRawTonerItemId] = useState(defaultTonerId);
  const [productionDate, setProductionDate] = useState(new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');
  const [batchRows, setBatchRows] = useState<DraftBatchRow[]>([
    {
      className: 'Form 1',
      learnersCount: 180,
      pricePerLearner: 12.0,
      subjectName: 'Mathematics',
      pages: 8,
      copies: 180,
      bindingType: 'Stapled',
    },
    {
      className: 'Form 1',
      learnersCount: 180,
      pricePerLearner: 12.0,
      subjectName: 'English Language',
      pages: 12,
      copies: 180,
      bindingType: 'Saddle-Stitched',
    },
  ]);

  // Production timeline, cancellation, reprint and reconciliation modals
  const [timelinePaper, setTimelinePaper] = useState<ExamPaper | null>(null);
  const [timelineEvents, setTimelineEvents] = useState<any[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<ExamPaper | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [reprintTarget, setReprintTarget] = useState<ExamPaper | null>(null);
  const [reprintReason, setReprintReason] = useState('');
  const [reprintCopies, setReprintCopies] = useState(0);
  const [examActionBusy, setExamActionBusy] = useState(false);
  const [reconciliation, setReconciliation] = useState<any>(null);
  const [reconciliationOpen, setReconciliationOpen] = useState(false);

  // Consolidated Invoice Confirmation Modal
  const [isInvoiceReviewOpen, setIsInvoiceReviewOpen] = useState(false);
  const [invoiceIncludeTax, setInvoiceIncludeTax] = useState(false);
  // One-click batch production & invoicing: the group is resolved from the
  // *selected examination batch's* persisted exam_batch_group_id (server
  // authority), never from the school or a global "most recent" id.
  const [selectedBatchId, setSelectedBatchId] = useState<number | null>(null);
  const [examBatches, setExamBatches] = useState<any[]>([]);
  const { group: resolvedGroup, status: groupStatus, error: groupError } = useExamGroupSelection(selectedBatchId);
  const [workflowGroupId, setWorkflowGroupId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSelectedBatchId(null);
    setExamBatches([]);
    const sid =
      selectedSchoolFilter !== 'all' && /^\d+$/.test(selectedSchoolFilter)
        ? Number(selectedSchoolFilter)
        : null;
    if (sid == null) return;
    (async () => {
      try {
        const list = await printingApi.listExamBatches({ schoolCustomerId: sid });
        if (!cancelled) setExamBatches(Array.isArray(list) ? list : []);
      } catch {
        if (!cancelled) setExamBatches([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedSchoolFilter]);
  const [selectedContractId, setSelectedContractId] = useState('');
  const [selectedAssessmentNumber, setSelectedAssessmentNumber] = useState<number | ''>('');
  const [invoiceNotes, setInvoiceNotes] = useState('');
  // Invoice modal UI-only state (design pass; does not alter the submitted payload)
  const [invDiscount, setInvDiscount] = useState('');
  const [invCharge, setInvCharge] = useState('');
  const [invDiscountMode, setInvDiscountMode] = useState<'K' | '%'>('K');
  const [invAiPrompt, setInvAiPrompt] = useState('');

  // Filtering logic
  const filteredPapers = useMemo(() => {
    return examPapers.filter(paper => {
      if (selectedSchoolFilter !== 'all' && paper.schoolCustomerId !== selectedSchoolFilter) {
        return false;
      }
      if (statusFilter !== 'all' && paper.status !== statusFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const schoolName =
          customers.find(c => c.id === paper.schoolCustomerId)?.companyName.toLowerCase() || '';
        return (
          paper.jobNumber.toLowerCase().includes(q) ||
          paper.className.toLowerCase().includes(q) ||
          paper.subjectName.toLowerCase().includes(q) ||
          paper.assessmentName.toLowerCase().includes(q) ||
          schoolName.includes(q)
        );
      }
      return true;
    });
  }, [examPapers, selectedSchoolFilter, statusFilter, searchQuery, customers]);

  // Class-level Summary Grouping (Pricing is PER LEARNER in each class, NOT per subject!)
  const classSummaries = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        schoolCustomerId: string;
        schoolName: string;
        assessmentName: string;
        className: string;
        learnersCount: number;
        pricePerLearner: number;
        classRevenue: number;
        totalPages: number;
        totalSheets: number;
        totalImpressions: number;
        totalPaperCost: number;
        totalTonerCost: number;
        totalMaterialCost: number;
        realProfit: number;
        papers: ExamPaper[];
        allInvoiced: boolean;
      }
    >();

    filteredPapers.forEach(p => {
      const key = `${p.schoolCustomerId}__${p.assessmentName}__${p.className}`;
      const existing = groups.get(key);
      if (!existing) {
        const schoolName =
          customers.find(c => c.id === p.schoolCustomerId)?.companyName || 'School';
        const classRev = p.learnersCount * p.pricePerLearner;
        groups.set(key, {
          key,
          schoolCustomerId: p.schoolCustomerId,
          schoolName,
          assessmentName: p.assessmentName,
          className: p.className,
          learnersCount: p.learnersCount,
          pricePerLearner: p.pricePerLearner,
          classRevenue: classRev,
          totalPages: p.pages,
          totalSheets: p.sheetsUsed,
          totalImpressions: p.impressionsUsed,
          totalPaperCost: p.paperCost,
          totalTonerCost: p.tonerCost,
          totalMaterialCost: p.materialCost,
          realProfit: classRev - p.materialCost,
          papers: [p],
          allInvoiced: p.status === 'invoiced',
        });
      } else {
        existing.totalPages += p.pages;
        existing.totalSheets += p.sheetsUsed;
        existing.totalImpressions += p.impressionsUsed;
        existing.totalPaperCost += p.paperCost;
        existing.totalTonerCost += p.tonerCost;
        existing.totalMaterialCost += p.materialCost;
        existing.realProfit = existing.classRevenue - existing.totalMaterialCost;
        existing.papers.push(p);
        if (p.status !== 'invoiced') existing.allInvoiced = false;
      }
    });

    return Array.from(groups.values());
  }, [filteredPapers, customers]);

  const selectedClassQueue = useMemo(
    () => classSummaries.find(cls => cls.key === selectedClassQueueKey) ?? null,
    [classSummaries, selectedClassQueueKey]
  );
  const queuePapers = selectedClassQueue?.papers ?? filteredPapers;

  // A changed school/search/status filter can remove the selected class.
  // Return to the summary instead of leaving the user on an empty drill-down.
  useEffect(() => {
    if (selectedClassQueueKey && !selectedClassQueue) {
      setSelectedClassQueueKey(null);
    }
  }, [selectedClassQueueKey, selectedClassQueue]);

  // Selection helpers
  const selectedPapers = useMemo(
    () => examPapers.filter(p => selectedPaperIds.includes(p.id) && p.status !== 'invoiced'),
    [examPapers, selectedPaperIds]
  );

  // Class-grouped consolidated billing breakdown for selected papers
  const selectedClassBillingGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        className: string;
        assessmentName: string;
        learnersCount: number;
        pricePerLearner: number;
        classAmount: number;
        materialCost: number;
        papers: ExamPaper[];
      }
    >();
    selectedPapers.forEach(p => {
      const k = `${p.className}__${p.assessmentName}`;
      const cur = map.get(k);
      if (!cur) {
        map.set(k, {
          className: p.className,
          assessmentName: p.assessmentName,
          learnersCount: p.learnersCount,
          pricePerLearner: p.pricePerLearner,
          classAmount: Math.round(p.learnersCount * p.pricePerLearner * 100) / 100,
          materialCost: p.materialCost,
          papers: [p],
        });
      } else {
        cur.materialCost = Math.round((cur.materialCost + p.materialCost) * 100) / 100;
        cur.papers.push(p);
      }
    });
    return Array.from(map.values());
  }, [selectedPapers]);

  const selectedSchoolIds = useMemo(
    () => Array.from(new Set(selectedPapers.map(p => p.schoolCustomerId))),
    [selectedPapers]
  );

  const hasMultipleSchoolsSelected = selectedSchoolIds.length > 1;
  const activeConsolidatedSchoolId = selectedSchoolIds.length === 1 ? selectedSchoolIds[0] : null;
  const activeConsolidatedSchool = activeConsolidatedSchoolId
    ? customers.find(c => c.id === activeConsolidatedSchoolId)
    : undefined;

  const schoolActiveContracts = useMemo(() => {
    if (!activeConsolidatedSchoolId) return [];
    return printingContracts.filter(
      c => c.schoolCustomerId === activeConsolidatedSchoolId && c.status === 'active'
    );
  }, [printingContracts, activeConsolidatedSchoolId]);

  const togglePaperSelection = (paper: ExamPaper) => {
    if (paper.status !== 'delivered') return;
    setSelectedPaperIds(prev =>
      prev.includes(paper.id) ? prev.filter(id => id !== paper.id) : [...prev, paper.id]
    );
  };

  const handleSelectReadyForSchool = (schoolId: string) => {
    const deliveredIds = examPapers
      .filter(p => p.schoolCustomerId === schoolId && p.status === 'delivered')
      .map(p => p.id);
    setSelectedPaperIds(deliveredIds);
    if (deliveredIds.length === 0) {
      triggerShortcutNotice(
        'No delivered, uninvoiced examination papers are ready for this school.',
        'warning'
      );
    }
  };

  const handleAddBatchRow = () => {
    const last = batchRows[batchRows.length - 1];
    setBatchRows(prev => [
      ...prev,
      {
        className: last?.className || 'Form 2',
        learnersCount: last?.learnersCount || 160,
        pricePerLearner: last?.pricePerLearner || 12.0,
        subjectName: '',
        pages: 10,
        copies: last?.learnersCount || 160,
        bindingType: 'Stapled',
      },
    ]);
  };

  const handleUpdateBatchRow = (
    index: number,
    field: keyof DraftBatchRow,
    value: string | number
  ) => {
    setBatchRows(prev => {
      const next = prev.map((row, idx) => {
        if (idx !== index) return row;
        const updated = { ...row, [field]: value };
        if (field === 'learnersCount' && typeof value === 'number') {
          updated.copies = value;
        }
        return updated;
      });

      // Keep same className rows synced cleanly on learnersCount & pricePerLearner
      const edited = next[index];
      if (field === 'learnersCount' || field === 'pricePerLearner') {
        return next.map((r, idx) =>
          idx !== index && r.className.trim().toLowerCase() === edited.className.trim().toLowerCase()
            ? {
                ...r,
                learnersCount: edited.learnersCount,
                pricePerLearner: edited.pricePerLearner,
                copies: field === 'learnersCount' ? edited.learnersCount : r.copies,
              }
            : r
        );
      }
      return next;
    });
  };

  const paperUnitCost = rawPaperItemId ? getRawUsageUnitCost(rawPaperItemId) : 0;
  const tonerUnitCost = rawTonerItemId ? getRawUsageUnitCost(rawTonerItemId) : 0;
  const selectedPaperMat = rawMaterials.find(r => r.id === rawPaperItemId);
  const selectedTonerMat = rawMaterials.find(r => r.id === rawTonerItemId);

  // Live batch preview cost & class-grouped revenue through the shared engine
  const batchPreview = useMemo(() => {
    if (!selectedPaperMat || !selectedTonerMat || batchRows.length === 0) {
      const classRevMap = new Map<string, number>();
      batchRows.forEach(r => {
        const clsKey = r.className.trim().toLowerCase();
        if (clsKey && !classRevMap.has(clsKey)) {
          classRevMap.set(clsKey, r.learnersCount * r.pricePerLearner);
        }
      });
      const revenue = Array.from(classRevMap.values()).reduce((s, v) => s + v, 0);
      return {
        totalSheets: 0,
        totalImp: 0,
        pCost: 0,
        tCost: 0,
        matCost: 0,
        revenue,
        profit: revenue,
      };
    }

    const paperStock = buildPaperStockFromInventoryItem(selectedPaperMat);
    const tonerK = buildTonerSpecFromInventoryItem(selectedTonerMat, 'K');
    const wf = calculateExaminationProductionWorkflow(
      batchRows.map((r, idx) => ({
        subjectName: r.subjectName || `Subject ${idx + 1}`,
        className: r.className || `Class ${idx + 1}`,
        assessmentName,
        learnersCount: Math.max(1, r.learnersCount),
        pricePerLearner: Math.max(0, r.pricePerLearner),
        pages: Math.max(1, r.pages),
        copies: Math.max(1, r.copies),
        mode: printSide === 'Duplex' ? 'duplex' : 'simplex',
        paperStock,
        tonerChannels: { K: tonerK },
        machine: EXAM_PRESS_CAPABILITY,
        colorMode: 'mono',
        allowInsufficientStockPreview: true,
      }))
    );

    return {
      totalSheets: wf.totals.totalSheets,
      totalImp: wf.totals.totalImpressions,
      pCost: wf.totals.totalPaperCost,
      tCost: wf.totals.totalTonerCost,
      matCost: wf.totals.totalMaterialCost,
      revenue: wf.totals.totalClassRevenue,
      profit: wf.totals.totalProfit,
    };
  }, [batchRows, printSide, selectedPaperMat, selectedTonerMat, assessmentName]);

  const handleSubmitExamBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const validRows = batchRows.filter(r => r.className.trim() && r.subjectName.trim());
    if (!schoolCustomerId || validRows.length === 0) return;

    try {
      const created = await addExamPapersBatch(
        validRows.map(row => ({
          schoolCustomerId,
          assessmentName,
          className: row.className.trim(),
          learnersCount: Math.max(1, row.learnersCount),
          pricePerLearner: Math.max(0, row.pricePerLearner),
          subjectName: row.subjectName.trim(),
          pages: Math.max(1, row.pages),
          copies: Math.max(1, row.copies),
          paperSize,
          printSide,
          bindingType: row.bindingType,
          printingItemId,
          rawPaperItemId: rawPaperItemId || undefined,
          rawTonerItemId: rawTonerItemId || undefined,
          ratePerPage: 0,
          status: 'queued',
          productionDate,
          notes,
        })),
        { submissionId: batchSubmissionId }
      );
      triggerShortcutNotice(
        `Server confirmed ${created.length} examination print job(s) in the production queue.`
      );
      setIsAddModalOpen(false);
    } catch (err: any) {
      triggerShortcutNotice(
        err?.message || 'The server rejected the examination batch. Nothing was created.',
        'error'
      );
    }
  };

  const openExamTimeline = async (paper: ExamPaper) => {
    setTimelinePaper(paper);
    setTimelineEvents([]);
    setTimelineLoading(true);
    try {
      setTimelineEvents(await getExamPaperEvents(paper.id));
    } catch (err: any) {
      triggerShortcutNotice(err?.message || 'Could not load the production timeline.', 'error');
    } finally {
      setTimelineLoading(false);
    }
  };

  const openExamReconciliation = async () => {
    setReconciliationOpen(true);
    setReconciliation(null);
    try {
      setReconciliation(await getExamReconciliation());
    } catch (err: any) {
      triggerShortcutNotice(err?.message || 'Could not load the reconciliation report.', 'error');
    }
  };

  const handleCancelExamPaper = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget || !cancelReason.trim()) return;
    setExamActionBusy(true);
    try {
      await cancelExamPaper(cancelTarget.id, { reason: cancelReason.trim() });
      triggerShortcutNotice(`Cancelled ${cancelTarget.jobNumber} and released its commitments.`);
      setCancelTarget(null);
      setCancelReason('');
    } catch (err: any) {
      triggerShortcutNotice(err?.message || 'The server rejected the cancellation.', 'error');
    } finally {
      setExamActionBusy(false);
    }
  };

  const handleReprintExamPaper = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reprintTarget || !reprintReason.trim()) return;
    setExamActionBusy(true);
    try {
      const created = await reprintExamPaper(reprintTarget.id, {
        reason: reprintReason.trim(),
        copies: reprintCopies > 0 ? reprintCopies : undefined,
      });
      triggerShortcutNotice(
        `Created controlled reprint ${created?.jobNumber || ''} for ${reprintTarget.jobNumber}.`
      );
      setReprintTarget(null);
      setReprintReason('');
      setReprintCopies(0);
    } catch (err: any) {
      triggerShortcutNotice(err?.message || 'The server rejected the reprint.', 'error');
    } finally {
      setExamActionBusy(false);
    }
  };

  const handleOpenConsolidatedReview = (paperIdsOverride?: string[]) => {
    if (paperIdsOverride) {
      setSelectedPaperIds(paperIdsOverride);
    }
    setSelectedContractId('');
    setSelectedAssessmentNumber('');
    setInvoiceNotes('');
    setIsInvoiceReviewOpen(true);
  };

  const openLinkedInvoicePreview = async (ref?: {
    invoiceId?: string;
    backendInvoiceId?: number;
  }) => {
    if (ref?.backendInvoiceId) {
      try {
        const raw = await documentsApi.getDocumentPreview('invoice', ref.backendInvoiceId);
        openDocumentPreview(mapApiPreviewToModel(raw, currency));
        return;
      } catch {
        // fallback to local invoice
      }
    }
    if (ref?.invoiceId) {
      const localInv = getInvoiceById(ref.invoiceId);
      if (localInv) {
        const customer = customers.find(c => c.id === localInv.customerId);
        openDocumentPreview(
          mapLocalInvoiceToPreviewModel({
            invoice: localInv,
            customer,
            companyProfile,
            companyNameOverride: activeCompany?.name,
          })
        );
        return;
      }
    }
    setCurrentView('invoices');
  };

  const openExamSheetPreview = (papers: ExamPaper[]) => {
    if (papers.length === 0) return;
    const school = customers.find(c => c.id === papers[0].schoolCustomerId);
    openDocumentPreview(
      mapExamBatchToPreviewModel({
        papers,
        customer: school,
        companyProfile,
        companyNameOverride: activeCompany?.name,
        includeCosts: canReadCosts,
        onInvoiceGenerated: ({ apiInvoice, localInvoice }) => {
          linkExamPapersInvoice(
            papers.map(p => p.id),
            {
              invoiceId: localInvoice?.id,
              backendInvoiceId: apiInvoice.id,
              invoiceNumber: apiInvoice.invoiceNumber,
            }
          );
        },
      })
    );
  };

  const handleConfirmConsolidatedInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedPapers.length === 0 || hasMultipleSchoolsSelected) return;

    let created: Awaited<ReturnType<typeof createConsolidatedSchoolInvoice>> = null;
    try {
      created = await createConsolidatedSchoolInvoice(
        selectedPapers.map(p => p.id),
        {
          includeTax: invoiceIncludeTax,
          notes: invoiceNotes || undefined,
          contractId: selectedContractId || undefined,
          assessmentNumber:
            selectedContractId && selectedAssessmentNumber !== ''
              ? Number(selectedAssessmentNumber)
              : undefined,
        }
      );
    } catch (err: any) {
      triggerShortcutNotice(
        err?.message || 'Invoice generation failed. No invoice was posted.',
        'error'
      );
      return;
    }

    if (created) {
      setSelectedPaperIds([]);
      setIsInvoiceReviewOpen(false);
      triggerShortcutNotice(
        `Created consolidated invoice ${created.invoiceNumber} (${selectedClassBillingGroups.length} class lines, Profit: ${formatCurrency(created.grossProfit || 0, currency)})`
      );
      if (created.backendInvoiceId) {
        try {
          const raw = await documentsApi.getDocumentPreview('invoice', created.backendInvoiceId);
          openDocumentPreview(mapApiPreviewToModel(raw, currency));
          return;
        } catch {
          // fallback to local preview
        }
      }
      const customer = customers.find(c => c.id === created.customerId);
      openDocumentPreview(
        mapLocalInvoiceToPreviewModel({
          invoice: created,
          customer,
          companyProfile,
          companyNameOverride: activeCompany?.name,
        })
      );
    }
  };

  // KPIs (Class-deduplicated revenue so multi-subject classes aren't double-counted)
  const queuedOrPrintingCount = examPapers.filter(
    p => p.status === 'queued' || p.status === 'printing'
  ).length;
  const readyToInvoiceCount = examPapers.filter(p => p.status === 'delivered').length;
  const readyClassRevenue = useMemo(() => {
    const m = new Map<string, number>();
    examPapers
      .filter(p => p.status === 'delivered')
      .forEach(p => {
        const k = `${p.schoolCustomerId}__${p.assessmentName}__${p.className}`;
        if (!m.has(k)) m.set(k, p.learnersCount * p.pricePerLearner);
      });
    return Array.from(m.values()).reduce((s, v) => s + v, 0);
  }, [examPapers]);

  const totalExamProfit = useMemo(() => {
    const revMap = new Map<string, number>();
    let matSum = 0;
    examPapers.forEach(p => {
      const k = `${p.schoolCustomerId}__${p.assessmentName}__${p.className}`;
      if (!revMap.has(k)) revMap.set(k, p.learnersCount * p.pricePerLearner);
      matSum += p.materialCost || 0;
    });
    const revSum = Array.from(revMap.values()).reduce((s, v) => s + v, 0);
    return { revSum, matSum, profit: revSum - matSum };
  }, [examPapers]);

  const consolidatedSubtotal = selectedClassBillingGroups.reduce((s, g) => s + g.classAmount, 0);
  const consolidatedMaterialCost = selectedClassBillingGroups.reduce((s, g) => s + g.materialCost, 0);
  const consolidatedProfit = Math.round((consolidatedSubtotal - consolidatedMaterialCost) * 100) / 100;
  const consolidatedTax = invoiceIncludeTax
    ? Math.round(consolidatedSubtotal * companyProfile.salesTaxRate * 100) / 100
    : 0;
  // Client-side receipt preview for the invoice modal (design pass only).
  const invDiscountAmount = (() => {
    const raw = Number(invDiscount);
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    const amt = invDiscountMode === '%'
      ? (consolidatedSubtotal * raw) / 100
      : raw;
    return Math.min(Math.round(amt * 100) / 100, consolidatedSubtotal);
  })();
  const invChargeAmount = (() => {
    const raw = Number(invCharge);
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : 0;
  })();
  const invPreviewTotal = Math.max(
    0,
    Math.round((consolidatedSubtotal - invDiscountAmount + invChargeAmount + consolidatedTax) * 100) / 100,
  );

  const buildExamActionContext = (record: any, pendingId?: string | null): ActionEligibilityContext<any> => ({
    authenticated,
    permissions,
    role: activeCompany?.role || null,
    companyId: activeCompany?.id ?? null,
    moduleKey: 'examination',
    entityType: 'exam_paper',
    record,
    recordStatus: record?.status,
    pendingActionIds: pendingId ? [pendingId] : [],
  });

  const renderClassActions = (cls: any) => {
    const uninvoicedIds = cls.papers.filter((p: any) => p.status === 'delivered').map((p: any) => p.id);
    const defs: AdvancedActionDefinition<any>[] = [
      {
        id: 'exam.preview-class-sheet',
        label: 'Preview Production Sheet',
        icon: <Eye className="w-3.5 h-3.5 text-slate-700" />,
        group: 'view',
        groupLabel: 'Document',
        requiredPermission: 'exams:view',
        execute: async () => openExamSheetPreview(cls.papers),
      },
    ];
    if (uninvoicedIds.length > 0) {
      defs.push({
        id: 'exam.select-class-papers',
        label: `Select ${uninvoicedIds.length} Class Papers`,
        icon: <Layers className="w-3.5 h-3.5 text-blue-600" />,
        group: 'process',
        groupLabel: 'Actions',
        requiredPermission: 'exams:view',
        execute: async () => setSelectedPaperIds(uninvoicedIds),
      });
      defs.push({
        id: 'exam.invoice-class-now',
        label: 'Invoice This Class Now',
        icon: <FileText className="w-3.5 h-3.5 text-emerald-600" />,
        group: 'process',
        groupLabel: 'Actions',
        requiredPermission: 'exams:invoice',
        execute: async () => handleOpenConsolidatedReview(uninvoicedIds),
      });
    } else {
      defs.push({
        id: 'exam.preview-linked-invoice',
        label: 'Preview Linked Invoice',
        icon: <FileText className="w-3.5 h-3.5 text-blue-600" />,
        group: 'view',
        groupLabel: 'Document',
        requiredPermission: 'invoices:read',
        execute: async () => openLinkedInvoicePreview(cls.papers.find((p: any) => p.backendInvoiceId || p.invoiceId) || cls.papers[0]),
      });
    }
    const ctx = buildExamActionContext(cls, null);
    const resolved = resolveActions(defs, ctx);
    if (resolved.length === 0) return null;
    return (
      <AdvancedActionsMenu<any>
        label={`Actions for ${cls.className}`}
        actions={resolved}
        executionContext={ctx}
        idempotencyRecordKey={cls.key}
        notify={(msg, tone) => triggerShortcutNotice(msg, tone)}
        onExecuteAction={async (action) => {
          const def = action.definition;
          if (typeof def.execute === 'function') await def.execute(ctx, { notify: (m, t) => triggerShortcutNotice(m, t) });
        }}
      />
    );
  };

  const renderPaperActions = (paper: any) => {
    const defs: AdvancedActionDefinition<any>[] = [
      {
        id: 'exam.preview-paper-sheet',
        label: 'Preview Production Sheet',
        icon: <Eye className="w-3.5 h-3.5 text-slate-700" />,
        group: 'view',
        groupLabel: 'Document',
        requiredPermission: 'exams:view',
        execute: async () => openExamSheetPreview([paper]),
      },
      {
        id: 'exam.timeline',
        label: 'Production Timeline & Audit',
        icon: <History className="w-3.5 h-3.5 text-slate-700" />,
        group: 'view',
        groupLabel: 'Audit',
        requiredPermission: 'exams:view',
        execute: async () => openExamTimeline(paper),
      },
    ];
    if (paper.status === 'queued') {
      defs.push({ id: 'exam.edit-paper', label: 'Edit Paper Details (before production)', icon: <FileText className="w-3.5 h-3.5 text-slate-600" />, group: 'admin', groupLabel: 'Other', requiredPermission: 'exams:edit', execute: async () => {
        const subjectRaw = await appDialog.prompt({
          title: `Edit ${paper.jobNumber}`,
          message: 'Update the examination subject name before production starts.',
          label: 'Subject name',
          defaultValue: paper.subjectName,
          required: true,
        });
        if (subjectRaw == null) return;
        const copiesRaw = await appDialog.prompt({
          title: `Edit ${paper.jobNumber} Copies`,
          message: `Learner copies for ${paper.jobNumber} (teacher copies stay fixed at ${paper.teacherCopies ?? 2}).`,
          label: 'Learner copies',
          defaultValue: String(paper.copies),
          inputType: 'number',
          required: true,
        });
        if (copiesRaw == null) return;
        const copies = Number(copiesRaw);
        if (!Number.isInteger(copies) || copies <= 0) { triggerShortcutNotice('Copies must be a positive integer.', 'error'); return; }
        const pagesRaw = await appDialog.prompt({
          title: `Edit ${paper.jobNumber} Pages`,
          message: `Update the total page count for ${paper.jobNumber}.`,
          label: 'Page count',
          defaultValue: String(paper.pages),
          inputType: 'number',
          required: true,
        });
        if (pagesRaw == null) return;
        const pages = Number(pagesRaw);
        if (!Number.isInteger(pages) || pages <= 0) { triggerShortcutNotice('Pages must be a positive integer.', 'error'); return; }
        try {
          await editExamPaper(paper.id, { subjectName: subjectRaw.trim(), copies, pages, reason: 'Edited before production' });
          triggerShortcutNotice(`Updated ${paper.jobNumber}.`);
        } catch (err: any) {
          triggerShortcutNotice(err?.message || 'The server rejected the edit.', 'error');
        }
      } });
      defs.push({ id: 'exam.start-printing', label: 'Start Press Printing (Reserve & Issue Materials)', icon: <Printer className="w-3.5 h-3.5 text-amber-600" />, group: 'process', groupLabel: 'Production', requiredPermission: 'exams:produce', execute: async () => { try { await updateExamPaperStatus(paper.id, 'printing'); } catch (err: any) { triggerShortcutNotice(err?.message || 'The server rejected the production start.', 'error'); } } });
    }
    if (paper.status === 'printing') {
      defs.push({ id: 'exam.complete-print', label: 'Pass QC & Complete Production', icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />, group: 'process', groupLabel: 'Quality Control', requiredPermission: 'exams:qc', execute: async () => { try { await updateExamPaperStatus(paper.id, 'completed'); triggerShortcutNotice(`Completed ${paper.jobNumber} and recorded QC approval`); } catch (err: any) { triggerShortcutNotice(err?.message || 'The server rejected the QC pass.', 'error'); } } });
      defs.push({ id: 'exam.qc-hold', label: 'Place on QC Hold', icon: <AlertCircle className="w-3.5 h-3.5 text-rose-600" />, group: 'process', groupLabel: 'Quality Control', requiredPermission: 'exams:qc', execute: async () => {
        const reason = await appDialog.prompt({
          title: `QC Hold — ${paper.jobNumber}`,
          message: `Specify the quality-control reason for holding ${paper.jobNumber}.`,
          label: 'QC hold reason',
          required: true,
          destructive: true,
          multiline: true,
        });
        if (!reason?.trim()) return;
        try { await updateExamPaperStatus(paper.id, 'qc_hold', { reason: reason.trim() }); triggerShortcutNotice(`${paper.jobNumber} placed on QC hold.`); } catch (err: any) { triggerShortcutNotice(err?.message || 'The server rejected the QC hold.', 'error'); }
      } });
    }
    if (paper.status === 'qc_hold') {
      defs.push({ id: 'exam.qc-rework', label: 'Authorise Rework (back to press)', icon: <RotateCcw className="w-3.5 h-3.5 text-amber-600" />, group: 'process', groupLabel: 'Quality Control', requiredPermission: 'exams:produce', execute: async () => {
        const reason = await appDialog.prompt({
          title: `Authorise Rework — ${paper.jobNumber}`,
          message: `Enter the rework authorisation reason for returning ${paper.jobNumber} to press.`,
          label: 'Rework reason',
          required: true,
          tone: 'amber',
          multiline: true,
        });
        if (!reason?.trim()) return;
        try { await updateExamPaperStatus(paper.id, 'printing', { reason: reason.trim() }); triggerShortcutNotice(`${paper.jobNumber} authorised for rework.`); } catch (err: any) { triggerShortcutNotice(err?.message || 'The server rejected the rework.', 'error'); }
      } });
    }
    if (paper.status === 'completed' || paper.status === 'qc_passed') {
      defs.push({ id: 'exam.pack', label: 'Record Packing', icon: <Package className="w-3.5 h-3.5 text-indigo-600" />, group: 'process', groupLabel: 'Dispatch', requiredPermission: 'exams:dispatch', execute: async () => {
        const countRaw = await appDialog.prompt({
          title: `Record Packing — ${paper.jobNumber}`,
          message: `Enter the number of sealed packages for ${paper.jobNumber}.`,
          label: 'Package count',
          defaultValue: '1',
          inputType: 'number',
          required: true,
        });
        if (countRaw == null) return;
        const count = Number(countRaw);
        if (!Number.isInteger(count) || count < 0) { triggerShortcutNotice('Package count must be a non-negative integer.', 'error'); return; }
        const seal = await appDialog.prompt({
          title: `Seal Reference — ${paper.jobNumber}`,
          message: 'Enter an optional tamper-evident seal reference.',
          label: 'Seal reference (optional)',
          defaultValue: '',
        });
        if (seal === null) return;
        try { await updateExamPaperStatus(paper.id, 'packed', { packageCount: count, sealReference: seal || null }); triggerShortcutNotice(`Packed ${paper.jobNumber}.`); } catch (err: any) { triggerShortcutNotice(err?.message || 'The server rejected the packing record.', 'error'); }
      } });
    }
    if (paper.status === 'completed' || paper.status === 'packed') {
      defs.push({ id: 'exam.dispatch', label: 'Record Dispatch', icon: <Truck className="w-3.5 h-3.5 text-indigo-600" />, group: 'process', groupLabel: 'Dispatch', requiredPermission: 'exams:dispatch', execute: async () => { try { await updateExamPaperStatus(paper.id, 'dispatched'); triggerShortcutNotice(`Dispatched ${paper.jobNumber}.`); } catch (err: any) { triggerShortcutNotice(err?.message || 'The server rejected the dispatch.', 'error'); } } });
    }
    if (['completed', 'qc_passed', 'packed', 'dispatched'].includes(paper.status)) {
      defs.push({ id: 'exam.deliver-paper', label: 'Record Delivery to School', icon: <Truck className="w-3.5 h-3.5 text-blue-600" />, group: 'process', groupLabel: 'Delivery', requiredPermission: 'exams:deliver', execute: async () => { try { await deliverExamPaper(paper.id); triggerShortcutNotice(`Recorded delivery for ${paper.jobNumber}`); } catch (err: any) { triggerShortcutNotice(err?.message || 'The server rejected the delivery.', 'error'); } } });
    }
    if (paper.status === 'delivered') {
      defs.push({ id: 'exam.select-school-ready', label: 'Select All Delivered for School', icon: <Layers className="w-3.5 h-3.5 text-blue-600" />, group: 'process', groupLabel: 'Actions', requiredPermission: 'exams:view', execute: async () => handleSelectReadyForSchool(paper.schoolCustomerId) });
      defs.push({ id: 'exam.invoice-now', label: 'Invoice This Paper Now', icon: <FileText className="w-3.5 h-3.5 text-emerald-600" />, group: 'process', groupLabel: 'Actions', requiredPermission: 'exams:invoice', execute: async () => handleOpenConsolidatedReview([paper.id]) });
    } else if (paper.status === 'invoiced') {
      defs.push({ id: 'exam.preview-linked-invoice', label: 'Preview Linked Invoice', icon: <FileText className="w-3.5 h-3.5 text-blue-600" />, group: 'view', groupLabel: 'Document', requiredPermission: 'invoices:read', execute: async () => openLinkedInvoicePreview(paper) });
    }
    if (['printing', 'qc_hold', 'qc_passed', 'completed', 'packed', 'dispatched', 'delivered', 'invoiced'].includes(paper.status)) {
      defs.push({ id: 'exam.reprint', label: 'Raise Controlled Reprint', icon: <RotateCcw className="w-3.5 h-3.5 text-rose-600" />, group: 'process', groupLabel: 'Quality Control', requiredPermission: 'exams:produce', execute: async () => { setReprintTarget(paper); setReprintReason(''); setReprintCopies(Number(paper.copies) || 0); } });
    }
    if (!['dispatched', 'delivered', 'invoiced', 'cancelled'].includes(paper.status)) {
      defs.push({ id: 'exam.cancel-paper', label: 'Cancel Examination Paper', icon: <Ban className="w-3.5 h-3.5 text-rose-600" />, group: 'danger', groupLabel: 'Sensitive operations', destructive: true, risk: 'destructive', requiredPermission: 'exams:cancel', execute: async () => { setCancelTarget(paper); setCancelReason(''); } });
    }
    defs.push({ id: 'exam.copy-job', label: 'Copy Job Number', icon: <Copy className="w-3.5 h-3.5" />, group: 'admin', groupLabel: 'Other', requiredPermission: 'exams:view', execute: async () => { await navigator.clipboard?.writeText(paper.jobNumber); triggerShortcutNotice(`Copied ${paper.jobNumber}`); } });
    if (!['invoiced', 'cancelled', 'delivered'].includes(paper.status)) {
      defs.push({ id: 'exam.delete-job', label: 'Remove Uninvoiced Job', icon: <Trash2 className="w-3.5 h-3.5" />, group: 'danger', groupLabel: 'Sensitive operations', destructive: true, risk: 'destructive', requiredPermission: 'exams:cancel', confirmation: { title: `Remove ${paper.jobNumber}`, message: 'Remove this uninvoiced job?', confirmLabel: 'Remove', destructive: true }, execute: async () => deleteExamPaper(paper.id) });
    }
    const ctx = buildExamActionContext(paper, null);
    const resolved = resolveActions(defs, ctx);
    if (resolved.length === 0) return null;
    return (
      <AdvancedActionsMenu<any>
        label={`Actions for ${paper.jobNumber}`}
        actions={resolved}
        executionContext={ctx}
        idempotencyRecordKey={paper.id}
        notify={(msg, tone) => triggerShortcutNotice(msg, tone)}
        onExecuteAction={async (action) => {
          const def = action.definition;
          if (typeof def.execute === 'function') await def.execute(ctx, { notify: (m, t) => triggerShortcutNotice(m, t) });
        }}
      />
    );
  };

  const statusTabs = [
    { id: 'all', label: 'All' },
    { id: 'queued', label: 'Queued' },
    { id: 'printing', label: 'Printing' },
    { id: 'qc_hold', label: 'QC Hold' },
    { id: 'qc_passed', label: 'QC Passed' },
    { id: 'completed', label: 'Completed' },
    { id: 'packed', label: 'Packed' },
    { id: 'dispatched', label: 'Dispatched' },
    { id: 'delivered', label: 'Delivered' },
    { id: 'invoiced', label: 'Invoiced' },
    { id: 'cancelled', label: 'Cancelled' },
  ] as const;

  const paperStatusPill = (paper: ExamPaper) => {
    const base = 'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-2xs font-medium ring-1 ring-inset';
    if (paper.status === 'queued') return <span className={`${base} bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700`}><Clock className="h-3 w-3" />Queued</span>;
    if (paper.status === 'printing') return <span className={`${base} bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/20`}><Printer className="h-3 w-3" />On Press</span>;
    if (paper.status === 'qc_hold') return <span className={`${base} bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/20`}><AlertCircle className="h-3 w-3" />QC Hold</span>;
    if (paper.status === 'completed' || paper.status === 'qc_passed') return <span className={`${base} bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/20`}><CheckCircle2 className="h-3 w-3" />QC Passed</span>;
    if (paper.status === 'packed') return <span className={`${base} bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-500/20`}><Package className="h-3 w-3" />Packed</span>;
    if (paper.status === 'dispatched') return <span className={`${base} bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/20`}><Truck className="h-3 w-3" />Dispatched</span>;
    if (paper.status === 'cancelled') return <span className={`${base} bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/20`}><Ban className="h-3 w-3" />Cancelled</span>;
    if (paper.status === 'delivered') return <span className={`${base} bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-500/20`}><Truck className="h-3 w-3" />Delivered</span>;
    if (paper.status === 'invoiced') return (
      <span className="inline-flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => openLinkedInvoicePreview(paper)}
          title="Preview Linked Invoice"
          className={`${base} bg-teal-50 text-teal-700 ring-teal-200 hover:bg-teal-100 dark:bg-teal-500/10 dark:text-teal-300 dark:ring-teal-500/20`}
        >
          <FileText className="h-3 w-3" />Invoiced
        </button>
        {paper.linkedInvoiceNumber && (
          <RecordNumberLink
            number={paper.linkedInvoiceNumber}
            showIcon
            title={`Open invoice list and highlight ${paper.linkedInvoiceNumber}`}
            onClick={() => {
              openInvoiceRecord({
                invoiceId: paper.backendInvoiceId,
                invoiceNumber: paper.linkedInvoiceNumber,
                tab: 'invoices',
                mode: 'highlight',
              });
              setCurrentView('invoices');
            }}
          />
        )}
      </span>
    );
    return <span className={`${base} bg-slate-100 text-slate-700 ring-slate-200`}>{paper.status}</span>;
  };

  return (
    <PageShell>
      <PageHeader
        title="Examination Printing"
        subtitle="Per-learner class billing, production, delivery, and consolidated invoicing."
        icon={<BookOpen className="h-4 w-4" />}
        actions={
          <>
            {selectedPapers.length > 0 && (
              <button
                onClick={() => handleOpenConsolidatedReview()}
                disabled={hasMultipleSchoolsSelected}
                className="btn btn-primary btn-sm disabled:opacity-50"
              >
                <FileText className="h-3.5 w-3.5" />
                Invoice {selectedClassBillingGroups.length} class{selectedClassBillingGroups.length === 1 ? '' : 'es'} · {formatCurrency(consolidatedSubtotal, currency)}
              </button>
            )}
            <button onClick={openExamReconciliation} className="btn btn-secondary btn-sm">
              <ShieldCheck className="h-3.5 w-3.5" /> Reconciliation
            </button>
            <button
              onClick={() => {
                setBatchSubmissionId(`exam-sub-${Date.now()}-${Math.random().toString(36).slice(2)}`);
                setIsAddModalOpen(true);
              }}
              className="btn btn-primary btn-sm"
            >
              <Plus className="h-3.5 w-3.5" /> Schedule Exams
            </button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricTile label="Press Queue" value={`${queuedOrPrintingCount} papers`} hint={`${readyToInvoiceCount} delivered & ready`} icon={<Printer className="h-4 w-4" />} tone="amber" compact />
        <MetricTile label="Ready Billing" value={formatCurrency(readyClassRevenue, currency)} hint="Per-learner class value" icon={<FileText className="h-4 w-4" />} tone="blue" compact />
        <MetricTile label="Material Cost" value={formatCurrency(totalExamProfit.matSum, currency)} hint={`Across ${examPapers.length} papers`} icon={<BookOpen className="h-4 w-4" />} tone="amber" compact />
        <MetricTile label="Real Profit" value={formatCurrency(totalExamProfit.profit, currency)} hint={`${totalExamProfit.revSum > 0 ? ((totalExamProfit.profit / totalExamProfit.revSum) * 100).toFixed(1) : '0.0'}% gross margin`} icon={<TrendingUp className="h-4 w-4" />} tone="emerald" compact />
      </div>

      <div className="surface p-3 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="block">
            <span className="text-2xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Batch workflow</span>
            <select
              value={selectedBatchId ?? ''}
              onChange={e => setSelectedBatchId(e.target.value ? Number(e.target.value) : null)}
              className="mt-1 app-input h-9 text-sm min-w-[240px]"
              aria-label="Select examination batch"
            >
              <option value="">Select examination batch…</option>
              {examBatches.map(b => (
                <option key={b.backendId} value={b.backendId}>{b.className} · {b.assessmentName}</option>
              ))}
            </select>
          </label>
          <button
            onClick={() => { if (resolvedGroup) setWorkflowGroupId(resolvedGroup.examBatchGroupId); }}
            disabled={!resolvedGroup}
            title={
              groupError
                ? groupError
                : groupStatus === 'empty'
                ? selectedBatchId == null ? 'Select an examination batch first.' : 'The selected examination batch has not been prepared into a production group.'
                : undefined
            }
            className="btn btn-secondary btn-sm disabled:opacity-50"
          >
            <Printer className="h-3.5 w-3.5" /> Generate Production &amp; Invoice
          </button>
        </div>
        <div className="text-caption text-slate-500 dark:text-slate-400">
          {groupError ? <span className="text-rose-600 dark:text-rose-400">{groupError}</span>
            : groupStatus === 'empty' && selectedBatchId != null ? 'Selected batch is not prepared into a production group yet.'
            : null}
        </div>
      </div>

        {hasMultipleSchoolsSelected && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Multiple schools selected. Consolidated invoicing works for one school at a time.</span>
            </div>
            <button onClick={() => setSelectedPaperIds([])} className="text-xs font-semibold underline underline-offset-2">Clear selection</button>
          </div>
        )}

        <section className="surface p-4">
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Search school, class, subject, job..." className="app-input h-9 pl-8 text-sm sm:w-[280px]" />
                </div>
                <select value={selectedSchoolFilter} onChange={e => setSelectedSchoolFilter(e.target.value)} className="app-input h-9 w-auto text-sm">
                  <option value="all">All schools ({customers.length})</option>
                  {customers.map(c => <option key={c.id} value={c.id}>{c.companyName}</option>)}
                </select>
                {selectedSchoolFilter !== 'all' && (
                  <button onClick={() => handleSelectReadyForSchool(selectedSchoolFilter)} className="btn btn-secondary btn-sm">Select ready papers</button>
                )}
              </div>
              <div className="text-2xs text-slate-500 dark:text-slate-400">{filteredPapers.length} paper{filteredPapers.length === 1 ? '' : 's'} · {classSummaries.length} class group{classSummaries.length === 1 ? '' : 's'}</div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {statusTabs.map(tab => (
                <button key={tab.id} onClick={() => setStatusFilter(tab.id)} className={`rounded-md px-2.5 py-1 text-2xs font-medium transition ${statusFilter === tab.id ? 'bg-slate-900 text-white dark:bg-brand-500 dark:text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/[0.05] dark:text-slate-300'}`}>
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {!selectedClassQueue && (
          <section className="surface overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-white/[0.08] px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Class Billing Ledger</h2>
                <p className="text-2xs text-slate-500 dark:text-slate-400">Per-learner class charges with accumulated paper and toner cost.</p>
              </div>
              <span className="text-2xs font-medium text-slate-500 dark:text-slate-400">{classSummaries.length} groups</span>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-body">
                <thead className="bg-slate-50 text-2xs uppercase tracking-wider text-slate-500 dark:bg-white/[0.02] dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-semibold">School / Assessment</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Class</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Subjects</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Learners × Rate</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Billing</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Material</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Profit</th>
                    <th className="px-4 py-2.5 text-right font-semibold"> </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {classSummaries.map(cls => {
                    const margin = cls.classRevenue > 0 ? (cls.realProfit / cls.classRevenue) * 100 : 0;
                    return (
                      <tr
                        key={cls.key}
                        role="button"
                        tabIndex={0}
                        aria-label={`Open ${cls.className} subject-paper production queue`}
                        title="Open this class's subject-paper production queue"
                        onClick={() => setSelectedClassQueueKey(cls.key)}
                        onKeyDown={event => {
                          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedClassQueueKey(cls.key); }
                        }}
                        className="cursor-pointer transition hover:bg-slate-50/80 focus:outline-none focus-visible:bg-slate-50 dark:hover:bg-white/[0.03] dark:focus-visible:bg-white/[0.04]"
                      >
                        <td className="px-4 py-2.5 align-top">
                          <div className="font-medium text-slate-900 dark:text-white">{cls.schoolName}</div>
                          <div className="mt-0.5 text-2xs text-slate-500 dark:text-slate-400">{cls.assessmentName}</div>
                        </td>
                        <td className="px-4 py-2.5 align-top font-semibold text-slate-800 dark:text-slate-100">{cls.className}</td>
                        <td className="px-4 py-2.5 align-top">
                          <div className="max-w-[320px] truncate text-xs text-slate-600 dark:text-slate-300" title={cls.papers.map(p => `${p.subjectName} (${p.pages}pp)`).join(', ')}>
                            {cls.papers.map(p => `${p.subjectName} (${p.pages}pp)`).join(', ')}
                          </div>
                          <div className="mt-1 text-2xs text-slate-400">{cls.totalSheets.toLocaleString()} sheets · {cls.totalImpressions.toLocaleString()} imp</div>
                        </td>
                        <td className="px-4 py-2.5 align-top text-right font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">{cls.learnersCount} × {formatCurrency(cls.pricePerLearner, currency)}</td>
                        <td className="px-4 py-2.5 align-top text-right font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">{formatCurrency(cls.classRevenue, currency)}</td>
                        <td className="px-4 py-2.5 align-top text-right whitespace-nowrap">
                          <div className="font-mono text-xs text-amber-700 dark:text-amber-300">{formatCurrency(cls.totalMaterialCost, currency)}</div>
                          <div className="mt-0.5 text-2xs text-slate-400">P:{formatCurrency(cls.totalPaperCost, currency)} · T:{formatCurrency(cls.totalTonerCost, currency)}</div>
                        </td>
                        <td className="px-4 py-2.5 align-top text-right whitespace-nowrap">
                          <div className={`font-mono font-semibold ${cls.realProfit >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-300'}`}>{formatCurrency(cls.realProfit, currency)}</div>
                          <div className="mt-0.5 text-2xs text-slate-400">{margin.toFixed(1)}%</div>
                        </td>
                        <td className="px-4 py-2.5 align-top text-right" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                          {renderClassActions(cls)}
                        </td>
                      </tr>
                    );
                  })}
                  {classSummaries.length === 0 && (
                    <tr><td colSpan={8} className="px-5 py-12 text-center text-sm text-slate-500 dark:text-slate-400">No class billing groups match the current filters.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section className="surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-white/[0.08] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Production Queue</h2>
              <p className="text-2xs text-slate-500 dark:text-slate-400">
                {selectedClassQueue
                  ? `${selectedClassQueue.schoolName} · ${selectedClassQueue.assessmentName} · ${selectedClassQueue.className} · ${selectedClassQueue.papers.length} paper${selectedClassQueue.papers.length === 1 ? '' : 's'}`
                  : 'Subject-paper production status, cost, and actions.'}
              </p>
            </div>
            {selectedClassQueue && (
              <button type="button" onClick={() => setSelectedClassQueueKey(null)} className="btn btn-secondary btn-sm">Back to class billing</button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-body">
              <thead className="bg-slate-50 text-2xs uppercase tracking-wider text-slate-500 dark:bg-white/[0.02] dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 text-center font-semibold">Sel</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Job</th>
                  <th className="px-4 py-2.5 text-left font-semibold">School / Assessment</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Class</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Subject</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Pages × Copies</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Sheets / Imp</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Cost</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Status</th>
                  <th className="px-4 py-2.5 text-right font-semibold"> </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                {queuePapers.map(paper => {
                  const school = customers.find(c => c.id === paper.schoolCustomerId);
                  const isSelected = selectedPaperIds.includes(paper.id);
                  const canSelect = paper.status === 'delivered';
                  const isHighlighted = highlightedPaperId === String(paper.id);
                  return (
                    <tr
                      key={paper.id}
                      data-record-id={`exam-${paper.id}`}
                      data-highlighted={isHighlighted ? 'true' : undefined}
                      onClick={() => setHighlightedPaperId(null)}
                      className={`transition hover:bg-slate-50/80 dark:hover:bg-white/[0.03] ${
                        isHighlighted
                          ? 'bg-brand-50/95 dark:bg-brand-900/35 ring-2 ring-inset ring-brand-500/80 dark:ring-brand-400/80'
                          : isSelected
                          ? 'bg-teal-50/40 dark:bg-teal-500/[0.06]'
                          : ''
                      }`}
                    >
                      <td className="px-4 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={!canSelect}
                          onChange={() => togglePaperSelection(paper)}
                          className="h-4 w-4 rounded border-slate-300 text-teal-600 disabled:opacity-30"
                          title={canSelect ? 'Select for consolidated school invoice' : 'Delivered papers only can be invoiced'}
                        />
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        <RecordNumberLink
                          number={paper.jobNumber}
                          title={`View timeline for ${paper.jobNumber}`}
                          onClick={() => {
                            setHighlightedPaperId(String(paper.id));
                            void openExamTimeline(paper);
                          }}
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-white">{school?.companyName || 'Unknown School'}</div>
                        <div className="text-2xs text-slate-500 dark:text-slate-400">{paper.assessmentName}</div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="font-medium text-slate-800 dark:text-slate-100">{paper.className}</div>
                        <div className="text-2xs text-slate-400">{paper.learnersCount} learners @ {formatCurrency(paper.pricePerLearner, currency)}/ea</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="text-slate-800 dark:text-slate-100">{paper.subjectName}</div>
                        <div className="text-2xs text-slate-400">{paper.paperSize} · {paper.printSide} · {paper.bindingType}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">{paper.pages} pp × {paper.copies}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        <div>{paper.sheetsUsed.toLocaleString()} shts</div>
                        <div className="text-2xs text-slate-400">{paper.impressionsUsed.toLocaleString()} imp</div>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-300">{formatCurrency(paper.materialCost, currency)}</div>
                        <div className="text-2xs text-slate-400">P:{formatCurrency(paper.paperCost, currency)} · T:{formatCurrency(paper.tonerCost, currency)}</div>
                      </td>
                      <td className="px-4 py-2.5">{paperStatusPill(paper)}</td>
                      <td className="px-4 py-2.5 text-right">{renderPaperActions(paper)}</td>
                    </tr>
                  );
                })}
                {queuePapers.length === 0 && (
                  <tr><td colSpan={10} className="px-5 py-12 text-center text-sm text-slate-500 dark:text-slate-400">No examination papers match the current filters.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

      {/* Add Multi-Class / Multi-Subject Examination Batch Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md" onClick={() => setIsAddModalOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Add exam paper" className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-slate-200/70 bg-white shadow-[0_40px_120px_-20px_rgba(15,23,42,0.5)] dark:border-white/10 dark:bg-slate-900" onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') setIsAddModalOpen(false); }}>
            <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 bg-slate-950 px-6 py-5 text-white dark:border-white/10">
              <div>
                <p className="text-2xs font-semibold uppercase tracking-[0.22em] text-teal-200/80">Schedule</p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight">Examination Batch Planner</h2>
                <p className="mt-1 text-xs text-slate-300">Queue class papers with automatic sheet, impression, paper and toner costing.</p>
              </div>
              <button type="button" onClick={() => setIsAddModalOpen(false)} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 ring-1 ring-white/10 hover:bg-white/15"><X className="h-4 w-4" /></button>
            </div>

            <form onSubmit={handleSubmitExamBatch} className="min-h-0 flex-1 overflow-y-auto bg-slate-50/70 p-5 dark:bg-slate-900">
              <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
                <div className="space-y-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="text-2xs font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">Batch setup</div>
                    <div className="mt-3 space-y-3">
                      <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">School customer</span>
                        <select value={schoolCustomerId} onChange={e => setSchoolCustomerId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" required>
                          {customers.map(c => <option key={c.id} value={c.id}>{c.companyName}</option>)}
                        </select>
                      </label>
                      <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Assessment / term</span>
                        <input type="text" value={assessmentName} onChange={e => setAssessmentName(e.target.value)} placeholder="e.g. Term 2 End-of-Term Exams" className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" required />
                      </label>
                      <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Production date</span>
                        <input type="date" value={productionDate} onChange={e => setProductionDate(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" required />
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Paper size</span>
                          <select value={paperSize} onChange={e => setPaperSize(e.target.value as any)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100">
                            <option value="A4">A4</option><option value="A3">A3</option><option value="B5">B5</option><option value="Letter">Letter</option>
                          </select>
                        </label>
                        <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Print side</span>
                          <select value={printSide} onChange={e => setPrintSide(e.target.value as any)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100">
                            <option value="Duplex">Duplex</option><option value="Single-Sided">Single-Sided</option>
                          </select>
                        </label>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="text-2xs font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">Stock & billing</div>
                    <div className="mt-3 space-y-3">
                      <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Raw paper ({currencySymbol}{paperUnitCost.toFixed(4)}/sheet)</span>
                        <select value={rawPaperItemId} onChange={e => setRawPaperItemId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100">
                          <option value="">-- None --</option>
                          {rawMaterials.map(rm => <option key={rm.id} value={rm.id}>{rm.sku} · {rm.name} ({rm.onHand} {rm.purchaseUnit || 'Units'})</option>)}
                        </select>
                      </label>
                      <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Raw toner ({currencySymbol}{tonerUnitCost.toFixed(4)}/imp)</span>
                        <select value={rawTonerItemId} onChange={e => setRawTonerItemId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100">
                          <option value="">-- None --</option>
                          {rawMaterials.map(rm => <option key={rm.id} value={rm.id}>{rm.sku} · {rm.name} ({rm.onHand} {rm.purchaseUnit || 'Units'})</option>)}
                        </select>
                      </label>
                      <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Billing service item</span>
                        <select value={printingItemId} onChange={e => setPrintingItemId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100">
                          {printServiceItems.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                        </select>
                      </label>
                      <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Production instructions</span>
                        <input type="text" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional sealing, packaging, or answer-sheet instructions" className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" />
                      </label>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-teal-200 bg-teal-50 p-4 text-xs text-teal-900 dark:border-teal-500/20 dark:bg-teal-500/10 dark:text-teal-100">
                    Billing is <strong>per learner per class</strong>. Paper and toner cost is calculated per subject paper.
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="grid grid-cols-12 gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-2xs font-semibold uppercase tracking-[0.12em] text-slate-500 dark:border-white/10 dark:bg-white/[0.02] dark:text-slate-400">
                      <div className="col-span-2">Class</div><div className="col-span-1 text-right">Learners</div><div className="col-span-2 text-right">Price/Learner ({currencySymbol})</div><div className="col-span-3">Subject</div><div className="col-span-1 text-right">Pages</div><div className="col-span-1 text-right">Copies</div><div className="col-span-2 text-right">Cost</div>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                      {batchRows.map((row, idx) => {
                        const shts = (printSide === 'Duplex' ? Math.ceil(row.pages / 2) : row.pages) * row.copies;
                        const imps = row.pages * row.copies;
                        const rowMatCost = shts * paperUnitCost + imps * tonerUnitCost;
                        return (
                          <div key={idx} className="grid grid-cols-12 gap-2 px-3 py-2.5 items-center">
                            <div className="col-span-2"><input type="text" value={row.className} onChange={e => handleUpdateBatchRow(idx, 'className', e.target.value)} placeholder="e.g. Form 2" className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" required /></div>
                            <div className="col-span-1"><input type="number" min="1" value={row.learnersCount} onChange={e => handleUpdateBatchRow(idx, 'learnersCount', parseInt(e.target.value) || 1)} className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-right font-mono text-xs dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" required /></div>
                            <div className="col-span-2"><input type="number" step="0.01" min="0" value={row.pricePerLearner} onChange={e => handleUpdateBatchRow(idx, 'pricePerLearner', parseFloat(e.target.value) || 0)} className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-right font-mono text-xs dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" required /></div>
                            <div className="col-span-3"><input type="text" value={row.subjectName} onChange={e => handleUpdateBatchRow(idx, 'subjectName', e.target.value)} placeholder="e.g. Biology Paper I" className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" required /></div>
                            <div className="col-span-1"><input type="number" min="1" value={row.pages} onChange={e => handleUpdateBatchRow(idx, 'pages', parseInt(e.target.value) || 1)} className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-right font-mono text-xs dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" required /></div>
                            <div className="col-span-1"><input type="number" min="1" value={row.copies} onChange={e => handleUpdateBatchRow(idx, 'copies', parseInt(e.target.value) || 1)} className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-right font-mono text-xs dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" required /></div>
                            <div className="col-span-2 flex items-center justify-end gap-1 font-mono text-xs font-semibold text-amber-700 dark:text-amber-300">
                              <span>{formatCurrency(rowMatCost, currency)}</span>
                              {batchRows.length > 1 && <button type="button" onClick={() => setBatchRows(prev => prev.filter((_, i) => i !== idx))} className="text-slate-400 hover:text-rose-500"><Trash2 className="h-3.5 w-3.5" /></button>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 dark:border-white/10 dark:bg-white/[0.02]">
                      <button type="button" onClick={handleAddBatchRow} className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-300"><Plus className="h-3.5 w-3.5" />Add class / subject paper</button>
                      <div className="flex flex-wrap gap-4 font-mono text-xs">
                        <span className="text-slate-500 dark:text-slate-400">Cost <strong className="text-amber-700 dark:text-amber-300">{formatCurrency(batchPreview.matCost, currency)}</strong></span>
                        <span className="text-slate-500 dark:text-slate-400">Billing <strong className="text-slate-900 dark:text-white">{formatCurrency(batchPreview.revenue, currency)}</strong></span>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-300">Profit {formatCurrency(batchPreview.profit, currency)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-white/10">
                <span className="text-xs text-slate-500 dark:text-slate-400">{batchRows.length} paper{batchRows.length === 1 ? '' : 's'} queued</span>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setIsAddModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/[0.04]">Cancel</button>
                  <button type="submit" className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400">Queue {batchRows.length} Exam Paper Job{batchRows.length === 1 ? '' : 's'}</button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Consolidated School Invoice Modal */}
      {isInvoiceReviewOpen && activeConsolidatedSchool && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md" onClick={() => setIsInvoiceReviewOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Invoice review" className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200/70 bg-white shadow-[0_40px_120px_-20px_rgba(15,23,42,0.5)] dark:border-white/10 dark:bg-slate-900" onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') setIsInvoiceReviewOpen(false); }}>
            <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 bg-slate-950 px-6 py-5 text-white dark:border-white/10">
              <div>
                <p className="text-2xs font-semibold uppercase tracking-[0.22em] text-teal-200/80">Consolidated Invoice</p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight">School Exam Invoice Review</h2>
                <p className="mt-1 text-xs text-slate-300">{activeConsolidatedSchool.companyName} · {selectedClassBillingGroups.length} class line(s) · {selectedPapers.length} paper(s)</p>
              </div>
              <button type="button" onClick={() => setIsInvoiceReviewOpen(false)} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 ring-1 ring-white/10 hover:bg-white/15"><X className="h-4 w-4" /></button>
            </div>

            <form id="exam-invoice-form" onSubmit={handleConfirmConsolidatedInvoice} className="min-h-0 flex-1 overflow-y-auto bg-slate-50/70 p-5 dark:bg-slate-900">
              <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
                <aside className="space-y-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="text-2xs font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">School</div>
                    <div className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">{activeConsolidatedSchool.companyName}</div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{selectedClassBillingGroups.length} classes · {selectedPapers.length} papers</div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03] space-y-3">
                    <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Invoice memo</span>
                      <textarea value={invoiceNotes} onChange={e => setInvoiceNotes(e.target.value)} rows={3} placeholder="Optional note on the invoice" className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" />
                    </label>
                    <label className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40">
                      <span className="text-slate-700 dark:text-slate-200">Apply sales tax ({(companyProfile.salesTaxRate * 100).toFixed(1)}%)</span>
                      <input type="checkbox" checked={invoiceIncludeTax} onChange={e => setInvoiceIncludeTax(e.target.checked)} className="h-4 w-4 accent-teal-600" />
                    </label>
                    {schoolActiveContracts.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-medium text-slate-600 dark:text-slate-300">Prepaid contract</div>
                        <select
                          value={selectedContractId}
                          onChange={e => {
                            setSelectedContractId(e.target.value);
                            const ctr = schoolActiveContracts.find(c => c.id === e.target.value);
                            const firstPending = ctr?.assessments.find(a => a.status === 'pending');
                            setSelectedAssessmentNumber(firstPending ? firstPending.assessmentNumber : '');
                          }}
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100"
                        >
                          <option value="">-- Standard Invoice (Bill to A/R) --</option>
                          {schoolActiveContracts.map(c => <option key={c.id} value={c.id}>{c.contractNumber} (Bal: {formatCurrency(c.remainingBalance, currency)})</option>)}
                        </select>
                        {selectedContractId && (
                          <select value={selectedAssessmentNumber} onChange={e => setSelectedAssessmentNumber(e.target.value ? Number(e.target.value) : '')} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" required>
                            {schoolActiveContracts.find(c => c.id === selectedContractId)?.assessments.filter(a => a.status === 'pending').map(a => (
                              <option key={a.assessmentNumber} value={a.assessmentNumber}>#{a.assessmentNumber}: {a.label} ({a.scheduledDate} · {formatCurrency(a.agreedAmount, currency)})</option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}
                  </div>
                </aside>

                <section className="space-y-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="flex flex-wrap gap-2">
                      {selectedClassBillingGroups.map((grp, idx) => <span key={idx} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700 dark:bg-white/[0.06] dark:text-slate-200">{grp.className}</span>)}
                    </div>
                    <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 dark:border-white/10">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-50 text-2xs uppercase tracking-[0.12em] text-slate-500 dark:bg-white/[0.02] dark:text-slate-400">
                          <tr><th className="px-3 py-2 text-left font-semibold">Class</th><th className="px-3 py-2 text-left font-semibold">Learners × Rate</th><th className="px-3 py-2 text-right font-semibold">Amount</th></tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                          {selectedClassBillingGroups.map((grp, idx) => (
                            <tr key={idx}>
                              <td className="px-3 py-2.5"><div className="font-medium text-slate-900 dark:text-white">{grp.className}</div><div className="text-xs text-slate-500 dark:text-slate-400">{grp.papers.map(p => `${p.subjectName} (${p.pages}pp)`).join(', ')}</div></td>
                              <td className="px-3 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">{grp.learnersCount} × {formatCurrency(grp.pricePerLearner, currency)}</td>
                              <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">{formatCurrency(grp.classAmount, currency)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="space-y-2 text-sm">
                      <div className="flex justify-between text-slate-500 dark:text-slate-400"><span>Subtotal</span><span className="font-mono text-slate-900 dark:text-white">{formatCurrency(consolidatedSubtotal, currency)}</span></div>
                      <div className="flex justify-between text-slate-500 dark:text-slate-400"><span>Tax</span><span className="font-mono text-slate-900 dark:text-white">{formatCurrency(consolidatedTax, currency)}</span></div>
                      <div className="border-t border-slate-200 pt-3 dark:border-white/10 flex items-end justify-between">
                        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">Total due</span>
                        <span className="text-2xl font-semibold font-mono text-slate-900 dark:text-white">{formatCurrency(consolidatedSubtotal + consolidatedTax, currency)}</span>
                      </div>
                      <div className="text-right text-xs font-medium text-emerald-700 dark:text-emerald-300">Real profit: {formatCurrency(consolidatedProfit, currency)} ({consolidatedSubtotal > 0 ? ((consolidatedProfit / consolidatedSubtotal) * 100).toFixed(1) : '0.0'}%)</div>
                    </div>
                  </div>
                </section>
              </div>
            </form>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-6 py-4 dark:border-white/10 dark:bg-slate-900">
              <span className="text-xs text-slate-500 dark:text-slate-400">{selectedClassBillingGroups.length} class line{selectedClassBillingGroups.length === 1 ? '' : 's'} · {selectedPapers.length} paper{selectedPapers.length === 1 ? '' : 's'}</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setIsInvoiceReviewOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/[0.04]">Cancel</button>
                <button type="submit" form="exam-invoice-form" className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400">Save &amp; Finalise</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Production Timeline & Audit Modal */}
      {timelinePaper && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md" onClick={() => setTimelinePaper(null)}>
          <div role="dialog" aria-modal="true" aria-label="Exam dialog" className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200/70 bg-white shadow-[0_40px_120px_-20px_rgba(15,23,42,0.5)] dark:border-white/10 dark:bg-slate-900" onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === "Escape") setTimelinePaper(null); }}>
            <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 bg-slate-950 px-6 py-5 text-white dark:border-white/10">
              <div>
                <p className="text-2xs font-semibold uppercase tracking-[0.22em] text-teal-200/80">Audit Trail</p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight">Production Timeline</h2>
                <p className="mt-1 text-xs text-slate-300">{timelinePaper.jobNumber} · append-only production events</p>
              </div>
              <button type="button" onClick={() => setTimelinePaper(null)} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 ring-1 ring-white/10 hover:bg-white/15"><X className="h-4 w-4" /></button>
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-slate-50/70 p-5 dark:bg-slate-900">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ['Status', timelinePaper.status],
                  ['QC', timelinePaper.qcStatus || 'pending'],
                  ['Good / Spoiled', `${timelinePaper.goodCopies ?? 0} / ${timelinePaper.spoiledCopies ?? 0}`],
                  ['Version', `v${timelinePaper.productionVersion ?? 1}`],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="text-2xs font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">{label}</div>
                    <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">{value}</div>
                  </div>
                ))}
              </div>
              {timelineLoading && <div className="text-sm text-slate-500 dark:text-slate-400">Loading authoritative events…</div>}
              {!timelineLoading && timelineEvents.length === 0 && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">No production events have been recorded for this paper yet.</div>
              )}
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.03]">
                <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {timelineEvents.map(ev => (
                    <div key={ev.id} className="flex items-start justify-between gap-4 p-4">
                      <div>
                        <div className="font-medium text-slate-900 dark:text-white">{ev.eventType}{ev.fromStatus || ev.toStatus ? ` · ${ev.fromStatus || '—'} → ${ev.toStatus || '—'}` : ''}</div>
                        {ev.reason && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{ev.reason}</div>}
                        <div className="mt-1 font-mono text-2xs text-slate-400">{ev.journalTxnId ? `Journal #${ev.journalTxnId} · ` : ''}{ev.invoiceId ? `Invoice #${ev.invoiceId} · ` : ''}{ev.quantityDelta != null ? `Qty ${ev.quantityDelta} · ` : ''}actor #{ev.actorUserId ?? '—'}</div>
                      </div>
                      <div className="whitespace-nowrap font-mono text-2xs text-slate-400">{String(ev.createdAt).slice(0, 19).replace('T', ' ')}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 bg-white px-6 py-4 dark:border-white/10 dark:bg-slate-900">
              <span className="text-xs text-slate-500 dark:text-slate-400">{timelineEvents.length} event{timelineEvents.length === 1 ? '' : 's'}</span>
              <button type="button" onClick={() => setTimelinePaper(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/[0.04]">Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Controlled Cancellation Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md" onClick={() => setCancelTarget(null)}>
          <form role="dialog" aria-modal="true" aria-label="Cancel exam paper" onSubmit={handleCancelExamPaper} onKeyDown={e => { if (e.key === 'Escape') setCancelTarget(null); }} className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-200/70 bg-white shadow-[0_40px_120px_-20px_rgba(15,23,42,0.5)] dark:border-white/10 dark:bg-slate-900" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-rose-200/60 bg-rose-50 px-6 py-5 dark:border-rose-500/10 dark:bg-rose-500/10">
              <div>
                <p className="text-2xs font-semibold uppercase tracking-[0.22em] text-rose-600 dark:text-rose-300">Sensitive Action</p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 dark:text-white">Cancel {cancelTarget.jobNumber}</h2>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Releases reservations and writes off non-recoverable WIP.</p>
              </div>
              <button type="button" onClick={() => setCancelTarget(null)} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-xl bg-white/70 text-slate-700 ring-1 ring-slate-200 hover:bg-white dark:bg-white/10 dark:text-white dark:ring-white/10"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-4 p-6">
              <p className="text-sm text-slate-600 dark:text-slate-300">Material reservations are released and unused issued material is returned. The record is retained with an append-only cancellation event. Delivered, dispatched and invoiced papers cannot be cancelled.</p>
              <label className="block">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-200">Cancellation reason <span className="text-rose-600">*</span></span>
                <textarea id="cancel-reason" value={cancelReason} onChange={e => setCancelReason(e.target.value)} rows={3} required className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" placeholder="Why is this examination paper being cancelled?" />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-white/10">
                <span className="text-xs text-slate-500 dark:text-slate-400">This cannot be undone from here</span>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setCancelTarget(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/[0.04]">Keep Paper</button>
                  <button type="submit" disabled={examActionBusy || !cancelReason.trim()} className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-50">{examActionBusy ? 'Cancelling…' : 'Cancel Paper'}</button>
                </div>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Controlled Reprint Modal */}
      {reprintTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md" onClick={() => setReprintTarget(null)}>
          <form role="dialog" aria-modal="true" aria-label="Reprint exam paper" onSubmit={handleReprintExamPaper} onKeyDown={e => { if (e.key === 'Escape') setReprintTarget(null); }} className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-200/70 bg-white shadow-[0_40px_120px_-20px_rgba(15,23,42,0.5)] dark:border-white/10 dark:bg-slate-900" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 bg-slate-950 px-6 py-5 text-white dark:border-white/10">
              <div>
                <p className="text-2xs font-semibold uppercase tracking-[0.22em] text-teal-200/80">Controlled Reprint</p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight">Raise Reprint</h2>
                <p className="mt-1 text-xs text-slate-300">{reprintTarget.jobNumber} · new production record linked to original</p>
              </div>
              <button type="button" onClick={() => setReprintTarget(null)} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 ring-1 ring-white/10 hover:bg-white/15"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-4 p-6">
              <p className="text-sm text-slate-600 dark:text-slate-300">The original paper, its costs and its invoice are never modified.</p>
              <label className="block">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-200">Reprint reason <span className="text-rose-600">*</span></span>
                <textarea id="reprint-reason" value={reprintReason} onChange={e => setReprintReason(e.target.value)} rows={3} required className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" placeholder="For example QC failure, damaged in transit or exam office shortage" />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-200">Reprint copies</span>
                <input id="reprint-copies" type="number" min="1" value={reprintCopies} onChange={e => setReprintCopies(parseInt(e.target.value) || 0)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-mono dark:border-white/10 dark:bg-slate-950/40 dark:text-slate-100" />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-white/10">
                <span className="text-xs text-slate-500 dark:text-slate-400">Original job stays untouched</span>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setReprintTarget(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/[0.04]">Close</button>
                  <button type="submit" disabled={examActionBusy || !reprintReason.trim()} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400">{examActionBusy ? 'Creating reprint…' : 'Create Reprint Job'}</button>
                </div>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Examination Reconciliation Modal */}
      {reconciliationOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md" onClick={() => setReconciliationOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Exam dialog" className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200/70 bg-white shadow-[0_40px_120px_-20px_rgba(15,23,42,0.5)] dark:border-white/10 dark:bg-slate-900" onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === "Escape") setReconciliationOpen(false); }}>
            <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 bg-slate-950 px-6 py-5 text-white dark:border-white/10">
              <div>
                <p className="text-2xs font-semibold uppercase tracking-[0.22em] text-teal-200/80">Read-only Checks</p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight">Examination Reconciliation</h2>
                <p className="mt-1 text-xs text-slate-300">Production, invoicing and stock consistency checks.</p>
              </div>
              <button type="button" onClick={() => setReconciliationOpen(false)} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 ring-1 ring-white/10 hover:bg-white/15"><X className="h-4 w-4" /></button>
            </div>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-slate-50/70 p-5 dark:bg-slate-900">
              {!reconciliation && <div className="text-sm text-slate-500 dark:text-slate-400">Reading authoritative records…</div>}
              {reconciliation?.checks?.map((check: any) => (
                <div key={check.key} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-white">{check.label}</div>
                    {check.detail && <div className="mt-1 font-mono text-2xs text-slate-400">{Object.entries(check.detail).map(([k, v]) => `${k}: ${v}`).join(' · ')}</div>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-slate-900 dark:text-white">{typeof check.value === 'object' && check.value !== null ? (check.value.count ?? JSON.stringify(check.value)) : check.value}</span>
                    <span className={`rounded-full px-2 py-0.5 text-2xs font-semibold uppercase ${check.status === 'critical' ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' : check.status === 'attention' ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'}`}>{check.status}</span>
                  </div>
                </div>
              ))}
              {reconciliation && <div className="pt-2 font-mono text-2xs text-slate-400">Generated {String(reconciliation.generatedAt).slice(0, 19).replace('T', ' ')} · {reconciliation.criticalCount} critical · {reconciliation.attentionCount} attention</div>}
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 bg-white px-6 py-4 dark:border-white/10 dark:bg-slate-900">
              <span className="text-xs text-slate-500 dark:text-slate-400">{reconciliation ? `${reconciliation.checks?.length ?? 0} checks run` : 'Reading records…'}</span>
              <button type="button" onClick={() => setReconciliationOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/[0.04]">Close</button>
            </div>
          </div>
        </div>
      )}
      {workflowGroupId != null && (
        <ExamGroupWorkflowModal groupId={workflowGroupId} onClose={() => setWorkflowGroupId(null)} />
      )}
    </PageShell>
  );
};
