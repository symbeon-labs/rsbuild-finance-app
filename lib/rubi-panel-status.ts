export type RubiPanelStatus = {
  unreadNotifications: number | null;
  pendingProposals: number | null;
};

export function rubiPanelAttention(status: RubiPanelStatus): number | null {
  if (status.unreadNotifications === null && status.pendingProposals === null) return null;
  return (status.unreadNotifications ?? 0) + (status.pendingProposals ?? 0);
}

export function rubiCentralState(status: RubiPanelStatus): "observando" | "aguardando" {
  return (rubiPanelAttention(status) ?? 0) > 0 ? "aguardando" : "observando";
}

export function rubiPanelLine(status: RubiPanelStatus): string {
  const parts: string[] = [];
  if (status.pendingProposals !== null) {
    parts.push(status.pendingProposals === 0
      ? "nenhuma proposta aguardando decisão"
      : `${status.pendingProposals} ${status.pendingProposals === 1 ? "proposta aguardando" : "propostas aguardando"} sua decisão`);
  }
  if (status.unreadNotifications !== null) {
    parts.push(status.unreadNotifications === 0
      ? "nenhum aviso não lido para você"
      : `${status.unreadNotifications} ${status.unreadNotifications === 1 ? "aviso não lido" : "avisos não lidos"} para você`);
  }
  return parts.length ? `Painel da Rubi: ${parts.join(" · ")}.` : "Painel da Rubi conectado às notificações.";
}
