# Brandbook Oficial UI/UX — RSBUILD OS (v1.0)

> **Propósito:** Definir a identidade visual, a arquitetura cognitiva, o orçamento de texto (*Copy Budget*) e as fronteiras visuais entre **Governança RSBUILD (Holding)**, **Workspaces Operacionais (Produção)** e **Ambientes QA / Homologação**.
>
> **Regra de Ouro:** **Dado e ação na tela; metodologia e explicação na Rubi.**

---

## 1. Posicionamento Visual & Manifesto

O **RSBUILD OS** é uma plataforma executiva de governança, conciliação financeira e auditoria operacional. Cada tela deve transmitir **precisão pericial, calma visual e autoridade**.

Três princípios governam toda decisão de interface:
1. **Primeira dobra útil (*Data-First Viewport*):** acima da dobra o usuário precisa enxergar **onde está**, os **números/estado** e a **próxima ação**. Blocos longos de texto introdutório não podem empurrar KPIs, filtros ou tabelas para baixo.
2. **Explicação sob demanda (Canal Rubi + `?`):** regras contábeis, roteiros de avaliação, instruções de uso e explicações de motor vivem na **Rubi** (`SKILL_CATALOG` / canal contextual) ou em popovers `?` sob demanda — nunca em banners fixos empilhados.
3. **Paridade entre ambientes sem ambiguidade:** Operacional e QA compartilham o mesmo desenho; Governança RSBUILD preserva caráter institucional próprio. O usuário nunca deve confundir em qual empresa ou ambiente está operando.

---

## 2. Arquitetura dos 3 Ambientes

| Dimensão | 1. Governança RSBUILD (`rsbuild`) | 2. Workspaces Operacionais (`mundo_sabor`, `hub_acai`) | 3. Ambientes QA / Homologação (`*_qa`) |
| :--- | :--- | :--- | :--- |
| **Shell principal** | `ControlTowerWorkspace` | `OperationalWorkspace` | `OperationalWorkspace` |
| **Identidade visual** | Institucional RSBUILD (`Terracotta #B5583C` + `Charcoal #2B2C2E`) | Neutro RSBUILD + acento de marca do cliente (`brandColor`) | Idêntico ao Operacional + **1 marcador único de QA** |
| **Personalidade de copy** | Executiva, analítica, portfólio e risco | Direta, operacional, zero jargão técnico de engenharia | Mesma linguagem operacional + etiqueta discreta de homologação |
| **Entrada padrão** | Visão consolidada da Holding (`holding-overview-cockpit`) | Workspace Launcher (`tab=workspace`) com cards dos módulos ativos | Workspace Launcher (`tab=workspace`) |
| **Ferramentas extras** | Projetos/Sprints, Agentes & IA, Identidades, Auditoria, Sandbox | Apenas módulos licenciados para o tenant | Avaliação QA recolhida por padrão (barra compacta / gaveta sob demanda) |
| **Rubi contextual** | Mapa da Holding e governança (`holdingOnly` restrito à allowlist) | Skills operacionais filtradas por tela e módulos contratados | Mesmas skills operacionais + grant interno de QA (`entitled_environments: ['qa']`) |

### Regras específicas por ambiente

#### A. Governança RSBUILD (Holding)
- Mantém a paleta institucional RSBUILD sem sobrescrita de cor de cliente.
- Cards de frentes de projeto (`Mundo do Sabor`, `Hub Açaí`) podem usar apenas **1 friso superior de 3px** na cor do cliente para leitura rápida de portfólio.
- O acesso à trilha global, diretório de identidades e governança de IAs segue oculto de telas de clientes (`holdingOnly` / controles master).

#### B. Workspaces Operacionais (Produção)
- **Zero jargão de sistema:** palavras como *intake*, *payload*, *mock*, *seed*, *pipeline*, *RPS* ou notas técnicas internas não aparecem para o operador financeiro.
- **Zero banners didáticos fixos por padrão:** `PageHelpBanner` e parágrafos extensos de critérios não ocupam a abertura da página.
- Funcionalidades em desenvolvimento (como sincronização direta via API do ERP em produção) usam estado desabilitado limpo com `<RsbuildIcon>` e `title` explicativo — sem texto longo inline.

#### C. Ambientes QA / Homologação (`*_qa`)
- Layout, espaçamento, navegação e contraste devem ser **100% equivalentes à produção**, para que a homologação valide a experiência real.
- A identificação de QA ocorre em **um único ponto fixo** (faixa/pílula discreta no topo do workspace: `AMBIENTE QA · HOMOLOGAÇÃO`), evitando múltiplos selos repetidos na mesma tela.
- O roteiro de avaliação (`FinanceEvaluationGuide`) deve permanecer **recolhido por padrão** (chip/botão `"Abrir roteiro QA"` com contador de registros), abrindo em painel recolhível ou modal sem deslocar os KPIs.

---

## 3. Sistema de Marca, Cores e Temas

As fontes oficiais dos tokens estão em `public/brand/tokens.json` e `app/globals.css`. **Cores fixas (`#1F2937`, `#FFFFFF`, etc.) são proibidas em estilos inline.**

### 3.1 Identidade Institucional RSBUILD
| Token | Hex | Aplicação |
| :--- | :--- | :--- |
| `--rsbuild-charcoal` | `#2B2C2E` | Sidebar executiva, cabeçalhos institucionais, contraste principal no Sand |
| `--rsbuild-deep-brown` | `#614943` | Ênfase institucional, ícones primários no Sand |
| `--rsbuild-warm-beige` | `#D9CCB5` | Divisórias suaves, ícones primários no Dark, áreas de respiro |
| `--accent-brand` | `#B5583C` | Marca Terracota RSBUILD, destaques institucionais |
| `--accent-action` | `#B5583C` | Botões primários e estados ativos |
| `--accent-action-hover` | `#9E4930` | Hover de ação primária |

### 3.2 Modos Oficiais (`Sand` vs. `Obsidian Dark`)
| Token CSS | Tema Sand (`data-theme="sand"`) | Tema Dark (`data-theme="dark"`) | Uso obrigatório |
| :--- | :--- | :--- | :--- |
| `--bg` | `#F8F6F2` | `#141517` | Fundo global da aplicação |
| `--surface` | `#FFFFFF` | `#1E2024` | Cards, painéis, modais, barras |
| `--surface-raised` | `#FFFFFF` | `#26292E` | Subcards, caixas internas, cabeçalhos secundários |
| `--surface-hover` | `#F3EFE8` | `#26292E` | Hover de linhas de tabela e itens clicáveis |
| `--ink` / `--foreground` | `#2B2C2E` | `#FFFFFF` | Títulos, valores monetários, texto principal |
| `--muted` | `#6B655F` | `#C4BDB3` | Subtítulos, metadados, rótulos secundários |
| `--line` | `#E5E1D8` | `#3C4048` | Bordas estruturais e separadores |
| `--border-control` | `#8A847B` | `#737680` | Bordas de inputs, selects e botões secundários |
| `--shadow` | `0 8px 30px rgba(43, 44, 46, 0.04)` | `0 8px 32px rgba(0, 0, 0, 0.5)` | Elevação sutil de cards e drawers |

### 3.3 Tokens Semânticos de Estado
| Semântica | Sand (`text` / `soft`) | Dark (`text` / `soft`) | Quando usar |
| :--- | :--- | :--- | :--- |
| **Sucesso / Conciliado** | `#12704E` / `#EAF7F1` | `#4CB88A` / `rgba(76, 184, 138, 0.16)` | Match exato, título baixado, conexão verificada |
| **Alerta / Revisão** | `#B45309` (`#92400E` texto) / `#FEF3E2` | `#E0A64A` / `rgba(224, 166, 74, 0.16)` | Parcial, ambíguo, aguardando canhoto/aprovação |
| **Erro / Bloqueio** | `#A63D3D` / `#FFF0EF` | `#E07A7A` / `rgba(224, 122, 122, 0.16)` | Rejeitado, vencido crítico, erro de validação |
| **Informação / Neutro** | `#2F5F8A` / `#EAF1F8` | `#9ECAE8` / `rgba(158, 202, 232, 0.16)` | Escopo informacional, leitura, ambiente neutro |

### 3.4 Acento por Tenant & Contraste WCAG
Definido em `ORGANIZATION_PRESETS` (`app/types/workspace.ts`) e `organization_branding`, ajustado dinamicamente por `deriveAccessibleAccent()` (`lib/color-contrast.ts`) para garantir **contraste mínimo de 4,5:1** no `Sand` e no `Dark` (**e `5,2:1` para o estado hover de botões com texto branco**):
- **RSBUILD Holding (`rsbuild`):** `#B5583C` (hover `#9A4B33`, soft `#F9F3F1`)
- **Mundo do Sabor (`mundo_sabor` / `mundo_sabor_qa`):** `#E56A2F` (hover `#C95420`, soft `#FFF1E9`)
- **Hub Açaí (`hub_acai` / `hub_acai_qa`):** `#7C3AED` (hover `#6D28D9`, soft `#F5F3FF`)

### 3.5 Linguagem Gráfica de Apoio
- Geometria hexagonal e rede sutil de nós/linhas (`public/brand/rsbuild-network-pattern.svg`) em baixa opacidade, **exclusiva** para fundos institucionais, capas ou cabeçalhos leves.
- **Proibido** aplicar texturas atrás de tabelas financeiras, cards de KPI ou formulários.
- O gradiente `#2B2C2E -> #B5583C` é restrito a superfícies de destaque institucional; nunca aplicar sobre logotipos.

---

## 4. Tipografia, Escala & Ritmo Espacial

- **Fontes:** `'DM Sans', var(--font-brand)` para interface e números financeiros; `'Libre Franklin', Arial, sans-serif` (`--font-brand`) para títulos institucionais, cabeçalhos e marca.
- **Alinhamento numérico:** valores monetários e colunas financeiras em tabelas e KPIs devem usar alinhamento consistente (`tabular-nums` quando disponível e alinhamento à direita em colunas de valor).

| Nível | Token / Tamanho | Peso | Regra de uso |
| :--- | :--- | :--- | :--- |
| **Eyebrow** | `10px–11px` (`letter-spacing: 1.2px`, uppercase) | `700–800` | Máximo **1 eyebrow por cabeçalho de página** (sem pill duplicada ao lado) |
| **H1 (Título da Tela)** | `--font-size-h1` (`30px`) / Cockpit `24px` | `700` | Curto e nominal (ex.: `Conciliação bancária`, `DRE gerencial`) |
| **KPI Principal** | `--font-size-kpi` (`28px`) | `700` | Número limpo em destaque; rótulo curto acima e metadado em 1 linha abaixo |
| **H2 (Seção)** | `--font-size-h2` (`24px`) / Card `18px–20px` | `700` | Apenas quando uma seção agrupa múltiplos painéis |
| **H3 (Card / Subseção)** | `--font-size-h3` (`20px`) / Subcard `14px–15px` | `600–700` | Rótulo direto do bloco |
| **Body** | `--font-size-body` (`14px`) / `22px` line-height | `400` | Textos de apoio objetivos |
| **Body Small / Meta** | `--font-size-body-sm` (`13px`) / `--font-size-caption` (`12px`) | `400–600` | Metadados, timestamps, legendas |

**Grade de espaçamento:** `--space-1` (`4px`), `--space-2` (`8px`), `--space-3` (`12px`), `--space-4` (`16px`), `--space-5` (`24px`), `--space-6` (`32px`), `--space-7` (`48px`).  
**Raios de borda:** `--radius-chip` (`4px`), `--radius-control` (`8px`), `--radius-card` (`12px`), `--radius-modal` (`16px`), `--radius-pill` (`999px`).

---

## 5. Orçamento de Texto (*Copy Budget*) & Combate à Poluição Visual

Esta é a regra operacional central para eliminar excesso de texto sem perder clareza financeira ou rastreabilidade:

### 5.1 Limites Rígidos por Elemento

| Elemento de UI | Limite máximo permitido | Regra de corte / destino do excedente |
| :--- | :--- | :--- |
| **Cabeçalho da página (`.page-heading`)** | `1 eyebrow` (≤ 32 chars) + `H1` (≤ 4 palavras) + `1 frase` (≤ 95 chars) | **Proibido** somar eyebrow + badge de módulo + 2–3 linhas de parágrafo + banner logo abaixo |
| **Pílulas / Badges simultâneas por card ou cabeçalho** | Máximo **2 pills visíveis** | Estados secundários vão para tooltip ou coluna/aba dedicada |
| **Banners acima da dobra (KPIs / Tabela)** | **0 banners fixos** em operação normal (máx. 1 se houver erro/bloqueio real ou faixa única de QA) | Dicas numeradas (`PageHelpBanner`) e notas metodológicas longas vão para **Rubi** ou popover `?` |
| **Card de KPI** | `Rótulo` (≤ 3 palavras) + `Valor` + `1 linha meta` (≤ 35 chars) | Nunca colocar frases explicativas de 2–3 linhas dentro de card de KPI |
| **Botões de ação** | `Ícone SVG + Verbo + Objeto` (≤ 3 palavras, ex.: `Exportar`, `Baixar lote`, `Importar OFX`) | Detalhes de bloqueio/pré-condição vão para `title`/tooltip ou confirmação modal |
| **Estado vazio (*Empty State*)** | Título (≤ 6 palavras) + 1 frase curta (≤ 90 chars) + 1 CTA | Sem parágrafos de auditoria ou disclaimers repetitivos |
| **Cards de resumo / Workspace Home** | 1 título + 1 frase curta (≤ 85 chars) por card | Sem blocos de rodapé redundantes explicando isolamento que já é garantido pela arquitetura |

### 5.2 Matriz de Destino de Conteúdo (*Canvas vs. `?` vs. Rubi*)

| Tipo de informação | Fica na Tela (Canvas) | Vai para Popover `?` / Modal | Vai para a Rubi (Canal Contextual) |
| :--- | :--- | :--- | :--- |
| **Estado atual, totais, contagens e saldo** | Sim | — | Resumos sob pergunta (apenas contagens/códigos) |
| **Ações primárias, filtros e tabelas** | Sim | — | Propostas HITL quando acionadas |
| **Erros acionáveis e confirmações de risco** | Sim (1 linha objetiva) | Sim (`ConfirmDialog`) | — |
| **Critérios contábeis/fiscais (ex.: base de caixa DRE)** | Só 1 chip/rótulo (`Base de caixa`) | Texto completo no `?` ao lado de `Escopo` | Sim — explicado pela skill `skill-dre-review` |
| **Guias "Como usar este recurso" (passos 1, 2, 3)** | Não | Opcional no botão de ajuda do Topbar | Sim — `Guias de Ajuda`, `Mapa do Workspace` e Skills |
| **Critérios de match (`exact`/`grouped`/`partial`) e divergências** | Só a tag semântica na linha | Tooltip da coluna `Confiança` | Sim — `skill-reconciliation-audit` e `skill-reconciliation-match` |
| **Roteiro de avaliação QA** | Apenas botão compacto `"Roteiro QA (N)"` | Abre em gaveta/modal sob clique | — |

### 5.3 Padrões Explicitamente Banidos
1. **Sem sanduíche de avisos:** nunca empilhar `eyebrow` + `page-heading <p>` + `.inline-note` + `PageHelpBanner` + `.dre-criteria` antes do conteúdo principal.
2. **Sem emojis como ícones de UI:** substituir emojis (`👥`, `📋`, `🔌`, `🔒`, `🏭`, `🍨`, `🧪`) por `<RsbuildIcon name="..." />` do catálogo oficial (`app/components/rsbuild-icons`).
3. **Sem controles crus do navegador:** proibido `<input type="file">`, `<input type="range">` ou scrollbars nativos sem a estilização do sistema (`.banner-upload-dropzone`, `.rsbuild-range-slider`).
4. **Sem duplicação de identidade:** não repetir o nome do workspace em 4 lugares visíveis na mesma dobra (Sidebar + Topbar + Faixa de workspace + Parágrafo do título). Deixar claro na **Topbar** e limpo no conteúdo.

---

## 6. Anatomia Padrão das Telas (Layout Blueprints)

### Blueprint 1 — Tela Operacional / Lista e Conciliação
```text
[Topbar: Saudação curta · Empresa / Seção · Período · Ações globais]
-------------------------------------------------------------------------
[EYEBROW CURTO]                                        [CTA Secundário] [CTA Primário]
H1 Título da Tela (1 linha curta opcional abaixo)
-------------------------------------------------------------------------
[ KPI 1 ]   [ KPI 2 ]   [ KPI 3 ]   [ KPI 4 ]        (máx. 4 por linha)
-------------------------------------------------------------------------
[ Abas horizontais ]  [ Busca ]  [ Filtros compactos ]
-------------------------------------------------------------------------
[ Tabela / Lista operacional limpa com ações diretas por linha ]
```

### Blueprint 2 — Workspace Launcher (`tab=workspace`)
- Saudação e contexto em 1 cabeçalho limpo + grid responsivo com **1 card por módulo licenciado** (`Finanças`, `Reconciliação`, `Logística`, `Governança`).
- Sem feeds fictícios, sem contadores falsos, sem caixas explicativas longas abaixo do grid (conforme `docs/WORKSPACE_EXPERIENCE_V1.md`).

### Blueprint 3 — Torre de Controle & Holding
- **Subtabs de decisão** (`Visão executiva`, `Fluxo de Caixa 7/15/30/60d`, `Controladoria & Trilha`, `Evidências & Integrações ERP`) logo abaixo do cabeçalho enxuto.
- No **Cabeçalho Executivo**, manter no máximo **2 botões à direita** (`Equipe & Identidade` e ação principal/secundária); alertas e notas de metodologia ficam recolhidos em `?` ou nos cards da aba ativa.

### Diretrizes do Shell Global (`Sidebar`, `Topbar` e Faixa de Contexto)
- **Sidebar fixa:** superfície escura institucional (`#2B2C2E`) preservada para âncora visual; ícones seguem `<RsbuildIcon />` sem emojis.
- **Botão `WORKSPACES` e controles na Topbar:** devem usar exclusivamente tokens adaptáveis ao tema ativo (`var(--ink)`, `var(--surface-raised)`, `var(--rs-icon-primary)`), sendo proibido fixar `--rsbuild-deep-brown` (`#614943`) com fundo translúcido claro que perde contraste no modo Dark.
- **Faixa `.holding-context-band`:** não deve repetir `"Workspace operacional de {companyName}"` quando a Sidebar e o breadcrumb da Topbar já identificam o tenant; quando exibida para retorno rápido à Holding, deve limitar-se a um link/botão discreto de troca ou integrar-se ao seletor da Topbar.

---

## 7. Iconografia & Papéis da Rubi na UX

### 7.1 Biblioteca Vetorial (`RsbuildIcon`)
16 glifos monoline 24×24 em `app/components/rsbuild-icons/index.tsx`:
`control-tower`, `finance`, `reconciliation`, `logistics`, `guardian`, `audit`, `approval`, `document`, `import`, `matching`, `alert`, `analytics`, `users`, `integration`, `delivery`, `search`.

Tons semânticos (`--rs-icon-*`): `primary`, `secondary`, `accent`, `muted`.
- Tamanhos padrão: `18–20px` em botões e navegação; `22–24px` em cards e cabeçalhos.

### 7.2 Rubi como Camada de Clareza Visual
- A Rubi mantém presença discreta no canto inferior direito (`18 estados` OLED em `assistant-motion.css`), respeitando `prefers-reduced-motion`.
- Quando uma tela ficar mais limpa após remoção de parágrafos explicativos, a dúvida do usuário é respondida pela skill correspondente na Rubi (`skill-reconciliation-match`, `skill-dre-review`, `skill-ofx-intake`, `skill-logistics-proof`, `skill-identity-audit`, `skill-torre-briefing`, além de `skill-reconciliation-audit` prevista na PR #258).
- **Privacidade na UX:** ao inspecionar um movimento bancário específico na tela de conciliação, a explicação ocorre localmente (`local_context`), sem enviar descrição bancária, documento ou contraparte para LLM externo.

---

## 8. Checklist de Aprovação (Gate para Toda Mudança de UI)

Antes de abrir ou aprovar qualquer PR que altere interface:
1. **Orçamento de texto:** O cabeçalho + primeira dobra respeitam o *Copy Budget* (sem banners empilhados antes dos dados)?
2. **Explicação no lugar certo:** Algum texto instrutivo longo foi deixado fixo na tela quando deveria estar na Rubi ou em `?`?
3. **Tema duplo (`Sand` + `Dark`):** Todos os elementos usam tokens CSS (`var(--ink)`, `var(--surface)`, `var(--muted)`, `var(--line)`) com contraste ≥ 4,5:1?
4. **Identidade do ambiente:** O visual deixa claro sem redundância se é **Holding (`rsbuild`)**, **Produção** ou **QA (`*_qa`)**, com o roteiro QA recolhido por padrão?
5. **Iconografia & Controles:** Zero emojis substituindo `RsbuildIcon`; zero `<input type="file">` / `<input type="range">` crus?
6. **Responsividade & A11y:** Foco de teclado visível, labels acessíveis, alinhamento limpo em `1366px`, `1920px` e mobile, e `prefers-reduced-motion` preservado?

---

## 9. Plano de Aplicação Gradual (Pós-Brandbook)

1. **Onda 1 — Despoluição de cabeçalhos, shell e dobra inicial:** `Topbar` / `.holding-context-band`, `Torre de controle`, `DRE gerencial`, `Conciliação bancária` e `Início do Workspace` (corrigir contraste Dark do botão `WORKSPACES`, evitar repetição do nome da empresa no topo, recolher `FinanceEvaluationGuide` em QA por padrão, transformar `dre-method-note` em `?`, retirar `PageHelpBanner` fixo onde a Rubi já cobre a tela).
2. **Onda 2 — Padronização de ícones e estados:** remover emojis residuais em botões/presets usando `RsbuildIcon` e unificar pílulas por componente.
3. **Onda 3 — Auditoria final Sand/Dark e 1366px:** validar todas as páginas em ambos os temas e registrar a conclusão na skill `rsbuild-ui-ux`.
