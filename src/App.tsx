import { useState } from 'react';
import { AppShell } from './components/layout/AppShell';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { StorageRecoveryScreen } from './components/layout/StorageRecoveryScreen';
import { CreatePoModal, DraftPoLineSeed } from './components/modals/CreatePoModal';
import { ImportCsvModal } from './components/modals/ImportCsvModal';
import { MovementModal } from './components/modals/MovementModal';
import { ProductModal } from './components/modals/ProductModal';
import { InventoryProvider, useInventoryStore } from './context/InventoryStore';
import { ForecastingPage } from './pages/ForecastingPage';
import { IntelligencePage } from './pages/IntelligencePage';
import { InventoryLedgerPage } from './pages/InventoryLedgerPage';
import { OverviewDashboardPage } from './pages/OverviewDashboardPage';
import { PurchaseOrdersPage } from './pages/PurchaseOrdersPage';
import { ReplenishmentPage } from './pages/ReplenishmentPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { StockMovementsPage } from './pages/StockMovementsPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { NavSection, Product, PurchaseOrder, StockHealthStatus } from './types/inventory';

function WorkspaceRouter() {
  const [activeNav, setActiveNav] = useState<NavSection>('overview');

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  const [movementModalOpen, setMovementModalOpen] = useState(false);
  const [movementProductId, setMovementProductId] = useState<string | null>(null);

  const [importModalOpen, setImportModalOpen] = useState(false);

  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poSeedSupplierId, setPoSeedSupplierId] = useState<string | undefined>(undefined);
  const [poSeedLocationId, setPoSeedLocationId] = useState<string | undefined>(undefined);
  const [poSeedLines, setPoSeedLines] = useState<DraftPoLineSeed[] | undefined>(undefined);
  const [poSeedSource, setPoSeedSource] = useState<PurchaseOrder['source']>('Manual');

  const [inventoryPreset, setInventoryPreset] = useState<{
    statusFilter: StockHealthStatus | 'ALL';
    productId: string | null;
    nonce: number;
  } | null>(null);

  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const openAddProduct = () => {
    setEditingProduct(null);
    setProductModalOpen(true);
  };

  const openEditProduct = (product: Product) => {
    setEditingProduct(product);
    setProductModalOpen(true);
  };

  const openRecordMovement = (productId: string | null = null) => {
    setMovementProductId(productId);
    setMovementModalOpen(true);
  };

  const openCreatePoManual = () => {
    setPoSeedSupplierId(undefined);
    setPoSeedLocationId(undefined);
    setPoSeedLines(undefined);
    setPoSeedSource('Manual');
    setPoModalOpen(true);
  };

  const openCreatePoFromReplenishment = (
    supplierId: string,
    lines: DraftPoLineSeed[],
    locationId?: string
  ) => {
    setPoSeedSupplierId(supplierId);
    setPoSeedLocationId(locationId);
    setPoSeedLines(lines);
    setPoSeedSource('Replenishment Recommendation');
    setPoModalOpen(true);
  };

  const openFilteredInventory = (
    statusFilter: StockHealthStatus | 'ALL',
    productId: string | null = null
  ) => {
    setInventoryPreset({ statusFilter, productId, nonce: Date.now() });
    setActiveNav('inventory');
  };

  return (
    <AppShell
      activeNav={activeNav}
      onNavigate={setActiveNav}
      onOpenAddProduct={openAddProduct}
      onOpenRecordMovement={() => openRecordMovement(null)}
      onOpenImportCsv={() => setImportModalOpen(true)}
      onOpenCreatePo={openCreatePoManual}
    >
      {bannerMessage && (
        <div className="mb-5 px-4 py-2.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center justify-between gap-3">
          <span>{bannerMessage}</span>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveNav('purchase_orders');
                setBannerMessage(null);
              }}
              className="text-cyan-300 font-semibold hover:underline"
            >
              Open Purchase Orders
            </button>
            <button
              type="button"
              onClick={() => setBannerMessage(null)}
              className="text-slate-400 hover:text-slate-100"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {activeNav === 'overview' && (
        <OverviewDashboardPage
          onNavigate={setActiveNav}
          onOpenFilteredInventory={openFilteredInventory}
          onOpenRecordMovement={openRecordMovement}
          onCreateDraftPo={openCreatePoFromReplenishment}
        />
      )}
      {activeNav === 'inventory' && (
        <InventoryLedgerPage
          presetFilter={inventoryPreset}
          onAddProduct={openAddProduct}
          onEditProduct={openEditProduct}
          onRecordMovementFor={(pid) => openRecordMovement(pid)}
          onImportCsv={() => setImportModalOpen(true)}
        />
      )}
      {activeNav === 'movements' && (
        <StockMovementsPage onOpenRecordMovement={() => openRecordMovement(null)} />
      )}
      {activeNav === 'intelligence' && <IntelligencePage onNavigate={setActiveNav} />}
      {activeNav === 'forecasting' && <ForecastingPage />}
      {activeNav === 'replenishment' && (
        <ReplenishmentPage onCreateDraftPo={openCreatePoFromReplenishment} />
      )}
      {activeNav === 'purchase_orders' && (
        <PurchaseOrdersPage onCreatePo={openCreatePoManual} />
      )}
      {activeNav === 'suppliers' && <SuppliersPage />}
      {activeNav === 'reports' && <ReportsPage />}
      {activeNav === 'settings' && <SettingsPage />}

      <ProductModal
        open={productModalOpen}
        editingProduct={editingProduct}
        onClose={() => setProductModalOpen(false)}
      />
      <MovementModal
        open={movementModalOpen}
        preselectedProductId={movementProductId}
        onClose={() => setMovementModalOpen(false)}
      />
      <ImportCsvModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
      />
      <CreatePoModal
        open={poModalOpen}
        initialSupplierId={poSeedSupplierId}
        initialLocationId={poSeedLocationId}
        initialLines={poSeedLines}
        source={poSeedSource}
        onClose={() => setPoModalOpen(false)}
        onCreated={(poNum) =>
          setBannerMessage(
            `Draft Purchase Order ${poNum} created for review and manager approval.`
          )
        }
      />
    </AppShell>
  );
}

function AppContent() {
  const { recoveryInfo } = useInventoryStore();
  if (recoveryInfo) {
    return <StorageRecoveryScreen />;
  }
  return <WorkspaceRouter />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <InventoryProvider>
        <AppContent />
      </InventoryProvider>
    </ErrorBoundary>
  );
}
