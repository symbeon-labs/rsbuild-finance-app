"use client";

/**
 * Bloco de Precificação em Finanças.
 *
 * A camada de precificação está sendo criada separadamente e será acoplada
 * aqui: custo e margem são decisão financeira; a Governança entra depois,
 * na aprovação e na trilha de auditoria das mudanças de preço.
 */
export function PrecificacaoView() {
  const blocks = [
    { title: "Custo", description: "Custo do produto e despesas que compõem o preço." },
    { title: "Margem", description: "Margem alvo por produto, cliente ou canal." },
    { title: "Preço sugerido", description: "Preço calculado a partir de custo e margem." },
    { title: "Aprovação", description: "Mudança de preço aprovada e registrada em auditoria." },
  ];
  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div className="page-heading">
        <div>
          <h1>Precificação</h1>
          <p>Custo, margem e preço de venda. A camada de precificação será acoplada neste bloco.</p>
        </div>
        <span className="status-pill" style={{ fontSize: 10, whiteSpace: "nowrap" }}>AGUARDANDO ACOPLAMENTO</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))", gap: 12 }}>
        {blocks.map((block) => (
          <section key={block.title} className="panel" style={{ display: "grid", gap: 6, alignContent: "start" }}>
            <h2 style={{ margin: 0, fontSize: 15 }}>{block.title}</h2>
            <p style={{ margin: 0, color: "var(--muted)", fontSize: 13, lineHeight: 1.5 }}>{block.description}</p>
          </section>
        ))}
      </div>
      <p style={{ color: "var(--muted)", fontSize: 13, margin: 0 }}>
        Fica em Finanças porque preço decide margem e caixa. A Governança participa na aprovação e na auditoria, sem virar o lugar do trabalho diário.
      </p>
    </div>
  );
}
