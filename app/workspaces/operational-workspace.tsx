"use client";

import { signOut } from "@/app/auth/actions";
import { canAccessSprintZone } from "@/lib/permissions";
import { ReverseImportAlert } from "@/app/components/finance/provenance-badge";
import { Sidebar } from "@/app/components/shell/sidebar";
import { OperationalWorkspaceHomeView } from "@/app/components/executive/operational-workspace-home-view";
import { Topbar } from "@/app/components/shell/topbar";
import { WorkspaceModal } from "@/app/components/shell/workspace-modal";
import { DevZonePanel } from "@/app/components/dev/dev-zone-panel";
import { VisaoGeralView } from "@/app/components/finance/visao-geral-view";
import { MovimentacoesView } from "@/app/components/finance/movimentacoes-view";
import { OperacoesLoteView } from "@/app/components/finance/operacoes-lote-view";
import { ImportacoesView } from "@/app/components/finance/importacoes-view";
import { ConciliacaoView } from "@/app/components/finance/conciliacao-view";
import { BaixasView } from "@/app/components/finance/baixas-view";
import { TitlesColumnMapperModal } from "@/app/components/finance/titles-column-mapper-modal";
import { RelatoriosDreView } from "@/app/components/finance/relatorios-dre-view";
import { CanhotosView } from "@/app/components/logistics/canhotos-view";
import { PedidosHaView } from "@/app/components/logistics/pedidos-ha-view";
import { TorreControleView } from "@/app/components/executive/torre-controle-view";
import { AuditTrailView } from "@/app/components/admin/audit-trail-view";
import { OrganizationAdminPanel } from "@/app/components/admin/organization-admin-panel";
import { AIPetButton } from "@/app/components/ai/ai-pet-button";
import { FeedbackModal } from "@/app/components/feedback/feedback-modal";
import { SuggestionRewardsBadge } from "@/app/components/feedback/suggestion-rewards-badge";
import { PetNotificationsPanel } from "@/app/components/ai/pet-notifications-panel";
import { ProductTourModal } from "@/app/components/shell/product-tour-modal";
import { FinanceEvaluationGuide } from "@/app/components/finance/finance-evaluation-guide";
import { useOperationalWorkspace } from "./operational/use-operational-workspace";
import { formatOperationalNotice, type OperationalWorkspaceProps } from "./operational/shared";

export default function OperationalWorkspace(props: OperationalWorkspaceProps) {
  const {
    organizationId,
    organizationSlug,
    organizationName,
    availableOrganizationSlugs,
    membershipRole,
    isPlatformAdministrator = false,
    userEmail,
    isDeveloperAuthorized = false,
    userFullName,
    userRoleTitle
  } = props;
  const {
    section, setSection, activeModule, setActiveModule, sectionRef, navigateTo,
    canViewProjectPortfolio, startSignOutTransition,
    records, setRecords, pendingReconciliationIds, setPendingReconciliationIds,
    isLoadingRecords, isImporting, pendingImport, pendingMetadata, importErrors,
    fileName, detectedColumns, omieRecords, setOmieRecords,
    simulatedRole, setSimulatedRole, effectiveRole, isSuperAdmin,
    period, setPeriod, customStartDate, setCustomStartDate, customEndDate, setCustomEndDate,
    isFeedbackOpen, setIsFeedbackOpen, handlePeriodChange,
    notice, setNotice, inputRef, pendingFileRef,
    currentOrgId, companyName, setCompanyName, isAdminPanelOpen, setIsAdminPanelOpen,
    companyLogoUrl, setCompanyLogoUrl, currentUserEmail,
    isConfigOpen, setIsConfigOpen, isTourOpen, setIsTourOpen,
    theme, setTheme, toggleTheme, brandColor, setBrandColor,
    organizationPreset, enabledModules, setEnabledModules, modulesResolved, setModulesResolved,
    titles, setTitles, proofs, setProofs, orders, setOrders,
    whatsAppText, setWhatsAppText, parsedPreview, setParsedPreview, isSyncingOmie,
    handleSaveCompanyConfig, resetSession,
    filteredRecords, deliveryMetrics, evaluations, hubAcaiMetrics, totals,
    matches, matchStats, opsStats,
    cancelImport, handleExportOmie, persistImportedTitles,
    pendingMapperFile, setPendingMapperFile, reverseImportResult, setReverseImportResult,
    handleLoadOperationalMdsData, handleExportBatchSettlement,
    handleExportBlindageReport, handleParseWhatsApp, handleExportOmieSalesOrders,
    confirmImport, handleConfirmParsedOrder, handleConfirmReceipt,
    handleConfirmSettlementInSession, handleConfirmSingleTitleSettlement, handleFile, handleImportProofsFileData,
    handleImportTitlesFileData, handleLoadSampleProofs, handleLogoUploadFile,
    handleOmieImportPersist, handleReconciliationDecision, handleSyncOmieTitles
  } = useOperationalWorkspace(props);
  return (
    <main className="app-shell">
      <Sidebar
        companyName={companyName}
        companyLogoUrl={companyLogoUrl}
        activeModule={activeModule}
        section={section}
        enabledModules={enabledModules}
        currentOrgId={currentOrgId}
        showProjectPortfolio={canViewProjectPortfolio}
        onSelectModule={(mod) => {
          if (!modulesResolved || !enabledModules[mod]) return;
          setActiveModule(mod);
          if (mod === "finance") navigateTo("visao-geral");
          else if (mod === "reconciliation") navigateTo("baixas");
          else if (mod === "logistics") navigateTo("pedidos-ha");
          else if (mod === "audit") navigateTo("torre-controle");
        }}
        onSelectSection={navigateTo}
        onOpenConfig={() => setIsConfigOpen(true)}
        onSignOut={() =>
          new Promise<void>((resolve) => {
            startSignOutTransition(async () => {
              try {
                await signOut();
              } finally {
                // redirect() lança NEXT_REDIRECT — resolve sempre para
                // não travar o estado pending do botão na sidebar
                resolve();
              }
            });
          })
        }
      />
      <section className="main-area">
        <Topbar
          companyName={companyName}
          section={section}
          period={period}
          startDate={customStartDate}
          endDate={customEndDate}
          theme={theme}
          userRole={effectiveRole}
          userEmail={currentUserEmail}
          userFullName={userFullName}
          userRoleTitle={userRoleTitle}
          showPeriodSelector={!["workspace", "torre-controle", "auditoria", "pedidos-ha", "canhotos"].includes(section)}
          onPeriodChange={handlePeriodChange}
          onToggleTheme={toggleTheme}
          onResetSession={resetSession}
          onOpenConfig={() => setIsConfigOpen(true)}
          onOpenTour={() => setIsTourOpen(true)}
        />
        {/* Faixa de Retorno à Holding RSBUILD */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "8px 20px",
            background: "linear-gradient(90deg, rgba(181,88,60,0.08) 0%, rgba(181,88,60,0.03) 100%)",
            borderBottom: "1px solid rgba(181,88,60,0.15)",
            fontSize: "12px",
            gap: "10px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "var(--muted)" }}>
            <span style={{ fontSize: "14px" }}>🏢</span>
            <span>Workspace operacional de <strong style={{ color: "var(--ink)" }}>{companyName}</strong></span>
            <span style={{ color: "var(--line)" }}>·</span>
            <span>Gerenciado pela Holding RSBUILD</span>
          </div>
          <button
            type="button"
            onClick={() => {
              document.cookie = `rsbuild_selected_org=${encodeURIComponent("0269fe05-0990-41a8-a28c-2919691eaf0f")}; path=/; max-age=31536000; SameSite=Lax`;
              window.location.href = `/?organizationId=0269fe05-0990-41a8-a28c-2919691eaf0f&tab=visao-geral`;
            }}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "5px",
              padding: "5px 12px",
              borderRadius: "6px",
              border: "1px solid rgba(181,88,60,0.3)",
              background: "rgba(181,88,60,0.08)",
              color: "var(--rsbuild-terracotta, #B5583C)",
              fontSize: "11px",
              fontWeight: 700,
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            <span>←</span>
            <span>Voltar à Central de Controle RSBUILD</span>
          </button>
        </div>
        <div className="content">
          {!modulesResolved ? <div className="inline-note" role="status">Validando as permissões dos módulos deste ambiente...</div> : <>
          {section === "workspace" ? (
            <OperationalWorkspaceHomeView
              organizationSlug={organizationSlug}
              organizationName={companyName}
              organizationDescription={organizationPreset?.description}
              enabledModules={enabledModules}
              opsStats={opsStats}
              onImportFile={() => inputRef.current?.click()}
              onNavigateToSection={navigateTo}
            />
          ) : (
          <>
          <div className="inline-note" role="note">
            Títulos, canhotos e pedidos são persistidos no Supabase com isolamento por organização.
          </div>
          {isLoadingRecords && <div className="inline-note" role="status">Carregando movimentos financeiros da organização...</div>}
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 14 }}>
            <button
              className="secondary-button"
              type="button"
              onClick={() => setIsAdminPanelOpen((open) => !open)}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
            >
              <span>{isAdminPanelOpen ? "✕" : "⚙️"}</span>
              <span>{isAdminPanelOpen ? "Fechar Gestão da Empresa" : "Equipe & Identidade da Empresa"}</span>
            </button>
          </div>
          {isAdminPanelOpen && <OrganizationAdminPanel organizationId={organizationId} organizationName={organizationName} role={effectiveRole} />}
          {notice && (
            <div className="notice" role="status">
              {formatOperationalNotice(notice)}
              <button onClick={() => setNotice("")}>×</button>
            </div>
          )}
          {["mundo_sabor_qa", "hub_acai_qa"].includes(organizationSlug) && (
            <FinanceEvaluationGuide section={section} organizationName={organizationName} organizationId={organizationId} />
          )}
          {section === "visao-geral" && (
            <VisaoGeralView
              records={filteredRecords}
              totals={totals}
              onNavigateToMovimentacoes={() => navigateTo("movimentacoes")}
              onOpenImport={() => inputRef.current?.click()}
            />
          )}
          {section === "torre-controle" && (
            <TorreControleView
              organizationId={organizationId}
              companyName={companyName}
              isDirector={isSuperAdmin}
              canManageIntegration={effectiveRole === "owner" || effectiveRole === "admin" || isSuperAdmin}
              currentUserEmail={currentUserEmail}
              isPlatformAdministrator={isPlatformAdministrator}
              records={records}
              totals={totals}
              titles={titles}
              matches={matches}
              proofs={proofs}
              deliveryMetrics={deliveryMetrics}
              evaluations={evaluations}
              orders={orders}
              hubAcaiMetrics={hubAcaiMetrics}
              hasSprintZone={canAccessSprintZone(effectiveRole, organizationSlug) || isDeveloperAuthorized}
              onNavigateToTab={navigateTo}
            />
          )}
          {section === "auditoria" && (
            <AuditTrailView organizationId={organizationId} organizationName={companyName} />
          )}
          {section === "operacoes-lote" && enabledModules.finance && (
            <OperacoesLoteView
              records={filteredRecords}
              onOpenReconciliation={(recordIds) => {
                setPendingReconciliationIds(recordIds);
                navigateTo("conciliacao");
              }}
              canOpenReconciliation={enabledModules.reconciliation}
            />
          )}
          {section === "movimentacoes" && (
            <MovimentacoesView
              records={filteredRecords}
              onOpenImport={() => inputRef.current?.click()}
              onExportOmie={handleExportOmie}
            />
          )}
          {section === "importacoes" && (
            <>
              {reverseImportResult && (
                <ReverseImportAlert result={reverseImportResult} onDismiss={() => setReverseImportResult(null)} />
              )}
              <ImportacoesView
                organizationId={organizationId}
                canWrite={["owner", "admin", "operator"].includes(membershipRole)}
                fileName={fileName}
                detectedColumns={detectedColumns}
                pendingImport={pendingImport}
                pendingMetadata={pendingMetadata}
                importErrors={importErrors}
                isImporting={isImporting}
                onSelectFile={() => inputRef.current?.click()}
                onCancelImport={cancelImport}
                onExportOmieOfx={() => handleExportOmie(pendingImport)}
                onConfirmImport={confirmImport}
              />
            </>
          )}
          {section === "conciliacao" && (
            <ConciliacaoView
              bankRecords={filteredRecords}
              omieRecords={omieRecords}
              author={currentUserEmail}
              role={effectiveRole}
              onRecordsUpdated={setRecords}
              onImportOmieRecordsPersist={handleOmieImportPersist}
              onReconciliationDecision={handleReconciliationDecision}
              initialSelectedBankIds={pendingReconciliationIds}
              titles={titles}
              matches={matches}
              matchStats={matchStats}
              proofs={proofs}
              onImportTitlesFile={handleImportTitlesFileData}
              onConfirmSettlementInSession={handleConfirmSettlementInSession}
              onConfirmSingleTitleSettlement={handleConfirmSingleTitleSettlement}
              onExportBatchSettlement={handleExportBatchSettlement}
              onLoadOperationalData={organizationSlug.endsWith("_qa") ? handleLoadOperationalMdsData : undefined}
              onSyncOmieTitles={handleSyncOmieTitles}
              isSyncingOmie={isSyncingOmie}
            />
          )}
          {section === "baixas" && (
            <BaixasView
              titles={titles}
              matches={matches}
              matchStats={matchStats}
              proofs={proofs}
              role={effectiveRole}
              onImportTitlesFile={handleImportTitlesFileData}
              onConfirmSettlementInSession={handleConfirmSettlementInSession}
              onExportBatchSettlement={handleExportBatchSettlement}
              onLoadOperationalData={organizationSlug.endsWith("_qa") ? handleLoadOperationalMdsData : undefined}
              onSyncOmieTitles={handleSyncOmieTitles}
              isSyncingOmie={isSyncingOmie}
            />
          )}
          {section === "canhotos" && (
            <CanhotosView
              proofs={proofs}
              deliveryMetrics={deliveryMetrics}
              evaluations={evaluations}
              onImportProofsFile={handleImportProofsFileData}
              onExportBlindage={handleExportBlindageReport}
              onConfirmReceipt={handleConfirmReceipt}
              onLoadSampleProofs={organizationSlug.endsWith("_qa") ? handleLoadSampleProofs : undefined}
            />
          )}
          {section === "pedidos-ha" && (
            <PedidosHaView
              orders={orders}
              hubAcaiMetrics={hubAcaiMetrics}
              whatsAppText={whatsAppText}
              parsedPreview={parsedPreview}
              onWhatsAppTextChange={setWhatsAppText}
              onParseMessage={handleParseWhatsApp}
              onConfirmOrder={handleConfirmParsedOrder}
              onExportOmieCsv={handleExportOmieSalesOrders}
              onClearText={() => setWhatsAppText("")}
              onLoadExample={() =>
                setWhatsAppText(
                  "Bom dia! Aqui é o Fabiano da Sorveteria Barra Vento.\n" +
                    "Favor mandar pra gente amanhã:\n" +
                    "- 12 caixas de tradicional 10L\n" +
                    "- 4 caixas de morango\n" +
                    "- 4 caixas de banana\n" +
                    "- duas de cupuaçu\n" +
                    "Fazer no boleto 7 dias."
                )
              }
            />
          )}
          {section === "relatorios" && <RelatoriosDreView records={filteredRecords} organizationId={organizationId} isLoading={isLoadingRecords} />}
          </>
          )}
          </> }
        </div>
      </section>
      <input
        ref={inputRef}
        className="hidden-input"
        type="file"
        accept=".csv,.ofx,text/csv,application/x-ofx"
        onChange={handleFile}
      />
      <WorkspaceModal
        isOpen={isConfigOpen}
        companyName={companyName}
        companyLogoUrl={companyLogoUrl}
        currentOrgId={currentOrgId}
        currentOrgRealId={organizationId}
        availableOrganizationSlugs={availableOrganizationSlugs}
        isSuperAdmin={isSuperAdmin}
        canManageModules={isPlatformAdministrator}
        enabledModules={enabledModules}
        brandColor={brandColor}
        onClose={() => setIsConfigOpen(false)}
        onSave={handleSaveCompanyConfig}
        onUploadLogo={handleLogoUploadFile}
      />
      <DevZonePanel
        developerAccessAllowed={isDeveloperAuthorized || canAccessSprintZone(membershipRole, organizationSlug)}
        currentOrgId={organizationId}
        currentOrgSlug={organizationSlug}
        realUserEmail={currentUserEmail}
        realRole={membershipRole}
        simulatedRole={simulatedRole}
        onSimulateRole={setSimulatedRole}
        recordsCount={records.length}
        titlesCount={titles.length}
        proofsCount={proofs.length}
        ordersCount={orders.length}
        onInjectBankRecords={(newRecords) => setRecords(newRecords)}
        onInjectOmieRecords={(newOmie) => setOmieRecords(newOmie)}
        onInjectTitles={(newTitles) => setTitles(newTitles)}
        onInjectProofs={(newProofs) => setProofs(newProofs)}
        onInjectOrders={(newOrders) => setOrders(newOrders)}
        onResetAllData={resetSession}
      />
      {pendingMapperFile && (
        <TitlesColumnMapperModal
          organizationId={organizationId}
          fileName={pendingMapperFile.fileName}
          sheets={pendingMapperFile.sheets}
          onClose={() => setPendingMapperFile(null)}
          onConfirm={async (mappedTitles) => {
            try {
              await persistImportedTitles(mappedTitles);
              setPendingMapperFile(null);
            } catch (error) {
              // Mantém o mapeador aberto para permitir correção/repetição após falha de persistência.
              setNotice(error instanceof Error ? error.message : "Falha ao importar títulos.");
            }
          }}
        />
      )}
      <ProductTourModal
        isOpen={isTourOpen}
        onClose={() => {
          try { localStorage.setItem(`rsbuild_onboarding_completed_v1_${userEmail.toLowerCase()}`, "true"); } catch {}
          setIsTourOpen(false);
        }}
        onNavigateToSection={(targetSection) => navigateTo(targetSection)}
      />

      {/* AI Assistant Pet */}
      <AIPetButton
        organizationId={organizationId}
        currentSection={section}
        onOpenFeedback={() => setIsFeedbackOpen(true)}
        onOpenGuides={() => {
          // Clear guide-seen keys and reload
          Object.keys(localStorage).forEach(key => {
            if (key.startsWith("guide-seen-")) {
              localStorage.removeItem(key);
            }
          });
          window.location.reload();
        }}
        onOpenTour={() => setIsTourOpen(true)}
      />

      {/* Feedback Modal */}
      <FeedbackModal
        organizationId={organizationId}
        isOpen={isFeedbackOpen}
        onClose={() => setIsFeedbackOpen(false)}
      />

      {/* Suggestion Rewards Badge */}
      <SuggestionRewardsBadge organizationId={organizationId} />

      {/* Pet Notifications Panel */}
      <PetNotificationsPanel organizationId={organizationId} />
    </main>
  );
}
