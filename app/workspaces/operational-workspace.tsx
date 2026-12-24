"use client";

import { useState } from "react";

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
import { CicloMensalView } from "@/app/components/finance/ciclo-mensal-view";
import { competenceFromPeriod } from "@/lib/monthly-cycle";
import { PrecificacaoView } from "@/app/components/finance/precificacao-view";
import { OmieReadOnlyView } from "@/app/components/finance/omie-read-only-view";
import { ConciliacaoView } from "@/app/components/finance/conciliacao-view";
import { TitlesColumnMapperModal } from "@/app/components/finance/titles-column-mapper-modal";
import { RelatoriosDreView } from "@/app/components/finance/relatorios-dre-view";
import { CanhotosView } from "@/app/components/logistics/canhotos-view";
import { PedidosHaView } from "@/app/components/logistics/pedidos-ha-view";
import { TorreControleView } from "@/app/components/executive/torre-controle-view";
import { AuditTrailView } from "@/app/components/admin/audit-trail-view";
import { OrganizationAdminPanel } from "@/app/components/admin/organization-admin-panel";
import { RubiWhatsAppPanel } from "@/app/components/admin/rubi-whatsapp-panel";
import { AIPetButton } from "@/app/components/ai/ai-pet-button";
import { FeedbackModal } from "@/app/components/feedback/feedback-modal";
import { SuggestionRewardsBadge } from "@/app/components/feedback/suggestion-rewards-badge";
import { batchSelectionIds } from "@/lib/batch-reconciliation-selection";
import { isOmieApiSyncEnabledForSlug } from "@/lib/workspace-module-access";
import { ProductTourModal } from "@/app/components/shell/product-tour-modal";
import { FinanceEvaluationGuide } from "@/app/components/finance/finance-evaluation-guide";
import { useOperationalWorkspace } from "./operational/use-operational-workspace";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { formatOperationalNotice, type OperationalWorkspaceProps } from "./operational/shared";
import type { RubiWorkspaceContext } from "@/lib/rubi-context";

export default function OperationalWorkspace(props: OperationalWorkspaceProps) {
  const [rubiSelectedReconciliation, setRubiSelectedReconciliation] = useState<RubiWorkspaceContext["selectedReconciliation"]>();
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
    userRoleTitle,
    holdingOrganizationId = null,
    availableOrganizations = []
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
    currentOrgId, companyName, setCompanyName,
    companyLogoUrl, setCompanyLogoUrl, currentUserEmail,
    isConfigOpen, setIsConfigOpen, isTourOpen, setIsTourOpen,
    theme, setTheme, toggleTheme, brandColor, setBrandColor,
    organizationPreset, enabledModules, setEnabledModules, modulesResolved, setModulesResolved,
    titles, setTitles, proofs, setProofs, orders, setOrders,
    whatsAppText, setWhatsAppText, parsedPreview, setParsedPreview, isSyncingOmie,
    handleSaveCompanyConfig, resetSession, confirmReset, setConfirmReset, confirmResetSession,
    filteredRecords, deliveryMetrics, evaluations, hubAcaiMetrics, totals,
    matches, matchStats, opsStats, opsStatsLoading,
    cancelImport, handleExportOmie, persistImportedTitles,
    pendingMapperFile, setPendingMapperFile, reverseImportResult, setReverseImportResult,
    handleExportBatchSettlement,
    handleExportBlindageReport, handleParseWhatsApp, handleExportOmieSalesOrders,
    confirmImport, handleConfirmParsedOrder, handleConfirmReceipt,
    handleConfirmSettlementInSession, handleConfirmSingleTitleSettlement, handleConfirmBatchTitleSettlements, handleFile, handleImportProofsFileData,
    handleImportTitlesFileData, handleLoadSampleProofs, handleLogoUploadFile,
    handleOmieImportPersist, handleReconciliationDecision, handleReconciliationDecisionsBatch, handleSyncOmieTitles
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
        omieReadOnlyEnabled={props.omieReadOnlyEnabled}
        showProjectPortfolio={canViewProjectPortfolio}
        onSelectModule={(mod) => {
          if (!modulesResolved || !enabledModules[mod]) return;
          setActiveModule(mod);
          if (mod === "finance") navigateTo("visao-geral");
          else if (mod === "reconciliation") navigateTo("integracao-omie");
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
          showPeriodSelector={!["workspace", "torre-controle", "auditoria", "acessos", "pedidos-ha", "canhotos"].includes(section)}
          onPeriodChange={handlePeriodChange}
          onToggleTheme={toggleTheme}
          onResetSession={resetSession}
          onOpenConfig={() => setIsConfigOpen(true)}
          onOpenTour={() => setIsTourOpen(true)}
          onBackToControl={holdingOrganizationId ? () => {
            document.cookie = `rsbuild_selected_org=${encodeURIComponent(holdingOrganizationId)}; path=/; max-age=31536000; SameSite=Lax`;
            window.location.href = `/?organizationId=${encodeURIComponent(holdingOrganizationId)}&tab=visao-geral`;
          } : undefined}
        />
        <div className="content">
          {!modulesResolved ? <div className="inline-note" role="status">Validando as permissões dos módulos deste ambiente...</div> : <>
          {section === "workspace" ? (
            <OperationalWorkspaceHomeView
              organizationSlug={organizationSlug}
              organizationId={organizationId}
              organizationName={companyName}
              organizationDescription={organizationPreset?.description}
              companyLogoUrl={companyLogoUrl}
              brandColor={brandColor}
              tagline={organizationPreset?.tagline}
              enabledModules={enabledModules}
              opsStats={opsStats}
              opsStatsLoading={opsStatsLoading}
              onImportFile={() => inputRef.current?.click()}
              onNavigateToSection={navigateTo}
            />
          ) : (
          <>
          {isLoadingRecords && <div className="inline-note" role="status">Carregando movimentos financeiros da organização...</div>}
          {section === "acessos" && (
            <OrganizationAdminPanel
              organizationId={organizationId}
              organizationSlug={organizationSlug}
              organizationName={organizationName}
              role={effectiveRole}
              isPlatformAdministrator={isPlatformAdministrator}
              currentUserEmail={currentUserEmail}
            />
          )}
          {section === "acessos" && (effectiveRole === "owner" || effectiveRole === "admin") && (
            <RubiWhatsAppPanel organizationId={organizationId} />
          )}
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
              organizationSlug={organizationSlug}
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
          {section === "movimentacoes" && (
            <MovimentacoesView
              records={filteredRecords}
              onOpenImport={() => inputRef.current?.click()}
              onExportOmie={handleExportOmie}
            />
          )}
          {(section === "importacoes" || section === "integracao-omie") && (
            <>
              <OmieReadOnlyView
                organizationId={organizationId}
                organizationSlug={organizationSlug}
                omieReadOnlyEnabled={props.omieReadOnlyEnabled}
                bankMovementsCount={records.length}
                bankMovementsLoading={isLoadingRecords}
                onOpenReconciliation={() => navigateTo("conciliacao")}
              />
              {reverseImportResult && (
                <ReverseImportAlert result={reverseImportResult} onDismiss={() => setReverseImportResult(null)} />
              )}
              <ImportacoesView
                organizationId={organizationId}
                canWrite={["owner", "admin", "operator"].includes(membershipRole)}
                fileName={fileName}
                detectedColumns={detectedColumns}
                pendingImport={pendingImport}
                existingRecords={records}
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
          {section === "precificacao" && <PrecificacaoView organizationId={organizationId} />}
          {section === "ciclo-mensal" && (
            <CicloMensalView
              organizationId={organizationId}
              competence={competenceFromPeriod({ option: period, startDate: customStartDate, endDate: customEndDate })}
              canWrite={["owner", "admin", "operator"].includes(membershipRole)}
              onProcessFile={async (file, role) => {
                if (role === "bank_statement") {
                  await handleFile(file);
                } else if (role === "receivable_titles" || role === "payable_titles") {
                  await handleImportTitlesFileData(file, role === "receivable_titles" ? "receivable" : "payable");
                }
              }}
            />
          )}

          {(section === "conciliacao" || section === "baixas" || section === "operacoes-lote") && (
            <>
            {section === "operacoes-lote" && enabledModules.reconciliation && (
              <details className="panel" open={section === "operacoes-lote"}>
                <summary className="disclosure-summary">Lote — selecionar movimentações</summary>
                <OperacoesLoteView
                  records={filteredRecords}
                  ledgerRecords={records}
                  onOpenReconciliation={(recordIds) => {
                    setPendingReconciliationIds(batchSelectionIds(recordIds, records.map((record) => record.id)));
                    navigateTo("conciliacao");
                    window.requestAnimationFrame(() => {
                      window.setTimeout(() => {
                        document.getElementById("mesa-conciliacao")?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }, 60);
                    });
                  }}
                  canOpenReconciliation={enabledModules.reconciliation}
                />
              </details>
            )}
            <div id="mesa-conciliacao">
            <ConciliacaoView
              organizationId={organizationId}
              bankRecords={records}
              isLoadingBankRecords={isLoadingRecords}
              omieRecords={omieRecords}
              author={currentUserEmail}
              role={effectiveRole}
              onRecordsUpdated={setRecords}
              onImportOmieRecordsPersist={handleOmieImportPersist}
              onReconciliationDecision={handleReconciliationDecision}
              onReconciliationDecisionsBatch={handleReconciliationDecisionsBatch}
              initialSelectedBankIds={pendingReconciliationIds}
              titles={titles}
              matches={matches}
              matchStats={matchStats}
              proofs={proofs}
              onImportTitlesFile={handleImportTitlesFileData}
              onConfirmSettlementInSession={handleConfirmSettlementInSession}
              onConfirmSingleTitleSettlement={handleConfirmSingleTitleSettlement}
              onConfirmBatchTitleSettlements={handleConfirmBatchTitleSettlements}
              onAssistantMatchContextChange={setRubiSelectedReconciliation}
              onExportBatchSettlement={handleExportBatchSettlement}
              onSyncOmieTitles={handleSyncOmieTitles}
              isSyncingOmie={isSyncingOmie}
              omieApiSyncAvailable={isOmieApiSyncEnabledForSlug(organizationSlug)}
            />
            </div>
            {section !== "operacoes-lote" && enabledModules.reconciliation && (
              <details className="panel">
                <summary className="disclosure-summary">Lote — selecionar movimentações</summary>
                <OperacoesLoteView
                  records={filteredRecords}
                  ledgerRecords={records}
                  onOpenReconciliation={(recordIds) => {
                    setPendingReconciliationIds(batchSelectionIds(recordIds, records.map((record) => record.id)));
                    navigateTo("conciliacao");
                    window.requestAnimationFrame(() => {
                      window.setTimeout(() => {
                        document.getElementById("mesa-conciliacao")?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }, 60);
                    });
                  }}
                  canOpenReconciliation={enabledModules.reconciliation}
                />
              </details>
            )}
            </>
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
        organizations={availableOrganizations}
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
        organizations={availableOrganizations}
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
          initialDirectionMode={pendingMapperFile.directionMode}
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
        workspaceContext={{
          organizationId,
          organizationSlug: currentOrgId,
          companyName,
          activeModule,
          currentSection: section,
          enabledModules,
          userRole: effectiveRole
        }}
      />

      {/* Assistente Contextual Rubi */}
      <AIPetButton
        organizationId={organizationId}
        organizationSlug={currentOrgId}
        companyName={companyName}
        activeModule={activeModule}
        currentSection={section}
        enabledModules={enabledModules}
        userRole={effectiveRole}
        userEmail={currentUserEmail}
        selectedReconciliation={rubiSelectedReconciliation}
        onNavigateToSection={(targetSection) => navigateTo(targetSection)}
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

      <ConfirmDialog
        open={confirmReset}
        title="Limpar dados temporários desta sessão?"
        description="Dados persistidos no servidor não serão alterados."
        confirmLabel="Limpar sessão"
        onConfirm={confirmResetSession}
        onClose={() => setConfirmReset(false)}
      />
    </main>
  );
}
