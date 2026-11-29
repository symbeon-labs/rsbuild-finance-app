import { PetSprite, type PetAnimationState } from "@/app/components/ai/pet-sprite";

const STATES: { id: PetAnimationState; label: string }[] = [
  { id: "idle", label: "Repouso" },
  { id: "happy", label: "Feliz" },
  { id: "confident", label: "Confiante" },
  { id: "thinking", label: "Pensando" },
  { id: "analyzing", label: "Analisando" },
  { id: "writing", label: "Escrevendo" },
  { id: "surprised", label: "Surpreso" },
  { id: "attention", label: "Atenção" },
  { id: "uncertain", label: "Dúvida" },
  { id: "understanding", label: "Entendendo" },
  { id: "executing", label: "Executando" },
  { id: "warning", label: "Aviso" },
  { id: "error", label: "Erro" },
  { id: "offline", label: "Offline" },
  { id: "sleeping", label: "Pausa" },
  { id: "listening", label: "Ouvindo" },
  { id: "speaking", label: "Falando" },
  { id: "processing", label: "Processando" }
];

export default function PetPreviewPage() {
  return (
    <main style={{ minHeight: "100vh", background: "#1a1b1e", color: "#e8e6e3", padding: "48px 32px" }}>
      <h1 style={{ fontSize: 24, marginBottom: 8 }}>RSBUILD Pet — Spritesheets SVG</h1>
      <p style={{ color: "#8f8981", fontSize: 13, marginBottom: 40 }}>
        18 spritesheets vetoriais · 6 frames por estado · animação CSS steps()
      </p>

      <section style={{ display: "flex", gap: 48, marginBottom: 56, flexWrap: "wrap" }}>
        {(["idle", "attention", "happy", "speaking", "thinking", "warning"] as PetAnimationState[]).map((s) => (
          <div key={s} style={{ display: "grid", justifyItems: "center", gap: 14 }}>
            <PetSprite state={s} size={180} />
            <strong style={{ fontSize: 13 }}>{STATES.find((x) => x.id === s)?.label}</strong>
          </div>
        ))}
      </section>

      <section
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))",
          gap: 20,
          maxWidth: 1200
        }}
      >
        {STATES.map(({ id, label }) => (
          <div
            key={id}
            style={{
              background: "#232529",
              border: "1px solid #2e3036",
              borderRadius: 14,
              padding: "20px 12px 14px",
              display: "grid",
              justifyItems: "center",
              gap: 10
            }}
          >
            <PetSprite state={id} size={88} />
            <span style={{ fontSize: 12, fontWeight: 600 }}>{label}</span>
            <span style={{ fontSize: 10, color: "#8f8981" }}>{id}</span>
          </div>
        ))}
      </section>
    </main>
  );
}
