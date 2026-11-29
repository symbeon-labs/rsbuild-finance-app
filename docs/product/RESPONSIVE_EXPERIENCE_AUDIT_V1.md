# Auditoria da experiência responsiva — RSBUILD OS

**Baseline:** `main` em `64292ca4b384132072be35af65fde4905e7c8088`  
**Escopo:** auditoria estática do código-fonte; não representa homologação visual em navegador ou dispositivo real.

## 1. Diagnóstico executivo

A aplicação já possui uma camada considerável de responsividade, mas ela foi construída incrementalmente em `app/globals.css`. A prioridade não é adicionar breakpoints indiscriminadamente: é reduzir sobreposição de regras, estabelecer contratos responsivos para componentes compartilhados e validar os fluxos financeiros de ponta a ponta.

O projeto deve continuar como Next.js 15.5.29 + React 19.1.7. A experiência PWA será uma camada posterior, sem reescrita do frontend.

## 2. Evidências encontradas

- `app/globals.css` possui aproximadamente 236 KB e dezenas de blocos `@media`, com limites variados entre 360px e 1100px.
- Há blocos responsivos gerais para tablets (761–1100px) e mobile (até 760px), além de regras locais específicas por módulo.
- A sidebar muda para navegação horizontal rolável em telas até 760px. Esse comportamento mantém os destinos acessíveis, mas precisa ser testado com a quantidade real de itens, rótulos longos, foco por teclado e orientação paisagem.
- A topbar combina saudação, organização, perfil, seletor de período, datas personalizadas, alternância de tema, limpeza de sessão e seletor de workspace. Em larguras menores, a distribuição e a ordem de leitura precisam ser verificadas.
- O Centro de Operações em Lote já possui resumo sticky, filtros, seleção visível, tabela em região rolável e ação para abrir conciliação. A estrutura prevê uso mobile, mas precisa de teste de altura útil, sobreposição com cabeçalho e operação por toque.
- As tabelas financeiras usam larguras mínimas em alguns módulos. Isso pode ser aceitável quando contidas em regiões com rolagem horizontal explícita; não pode provocar overflow no documento inteiro.
- `app/layout.tsx` define metadados e ícone SVG, mas não declara manifesto PWA nem configuração de instalação.
- Não foram encontrados Service Worker, `manifest.webmanifest` ou ícones específicos de instalação na árvore atual.
- A configuração de headers em `next.config.ts` inclui nosniff, DENY, Referrer-Policy e Permissions-Policy.

## 3. Riscos e hipóteses a validar

| Área | Risco | Validação necessária |
|---|---|---|
| Navegação mobile | Rolagem horizontal extensa ou descoberta ruim de destinos | Testar todos os itens, estados ativo/desabilitado, teclado e touch |
| Topbar | Controles competindo por largura e altura | Testar 360, 390, 430, 768, 1024 e 1440 px |
| Conteúdo principal | Overflow causado por tabelas, grids ou textos longos | Verificar `document.documentElement.scrollWidth` vs viewport |
| Operações em lote | Resumo sticky ocupar área útil ou cobrir conteúdo | Testar rolagem longa, filtros, seleção e ação principal |
| Modais | Conteúdo ultrapassar viewport ou foco escapar | Testar teclado, leitor de tela, rotação e viewport reduzida |
| Ajuda contextual | Capturas/artigos e controles difíceis de usar em mobile | Testar modal e navegação dos artigos |
| PWA/cache | Exposição de dados privados ou estado autenticado obsoleto | Não armazenar respostas autenticadas/Supabase em cache genérico |

## 4. Contratos responsivos propostos

### Desktop — a partir de 1101px
- Sidebar institucional completa.
- Topbar em uma linha sempre que houver espaço.
- Tabelas com colunas completas e painéis lado a lado.
- Torre de Controle com hierarquia executiva e densidade de informação adequada.

### Tablet — 761px a 1100px
- Sidebar compacta, sem ocultar destinos críticos.
- Topbar com quebra organizada em grupos.
- Grids de indicadores em duas colunas.
- Painéis reorganizados sem reduzir excessivamente fontes ou alvos de toque.
- Tabelas em contêineres com rolagem horizontal explícita.

### Mobile — até 760px
- Navegação compacta e claramente identificável; nenhum destino essencial pode depender de hover.
- Topbar em fluxo vertical, com organização/período e ações secundárias em grupos.
- Indicadores em cards, formulários em uma coluna e botões com área de toque adequada.
- Modais adaptados à altura/largura disponível.
- Operações em lote com seleção, resumo e ação principal acessíveis sem rolagem excessiva.
- Nenhum overflow horizontal no documento; rolagem horizontal apenas em regiões de tabela identificadas e acessíveis.

## 5. Ordem de execução

1. Instrumentar e testar os componentes estruturais compartilhados: sidebar, topbar, shell e conteúdo.
2. Corrigir overflow e densidade de navegação sem alterar permissões, rotas ou regras financeiras.
3. Homologar fluxos prioritários: movimentações, importações, conciliação, baixas e operações em lote.
4. Homologar Torre de Controle, Central de Ajuda e administração.
5. Só então implementar manifesto, ícones de instalação e experiência PWA.
6. Implementar Service Worker com allowlist de recursos estáticos; excluir APIs autenticadas, Supabase, dados financeiros e conteúdo específico de organização.
7. Validar instalação, atualização e regressão em navegadores/dispositivos reais.

## 6. Matriz mínima de homologação

| Classe | Viewports sugeridos | Critérios |
|---|---|---|
| Mobile compacto | 360×800, 390×844 | Sem overflow global; navegação e ações alcançáveis |
| Mobile amplo | 430×932 | Hierarquia, formulários e modais sem espaços desperdiçados |
| Tablet retrato | 768×1024 | Navegação, grids e tabelas utilizáveis |
| Tablet paisagem | 1024×768 | Topbar e sidebar sem colisões |
| Desktop | 1366×768, 1440×900 | Densidade e hierarquia preservadas |

A matriz deve ser executada em Sand e Dark, com pelo menos um tenant QA e a organização institucional, respeitando os perfis autorizados.

## 7. Critérios de aceite

- [ ] Nenhum overflow horizontal involuntário no documento em todos os viewports da matriz.
- [ ] Navegação de todas as seções permitidas por toque e teclado.
- [ ] Topbar sem sobreposição ou truncamento de ações essenciais.
- [ ] Tabelas com rolagem localizada, indicação acessível e foco por teclado.
- [ ] Operações em lote utilizáveis sem perder seleção ou contexto ao rolar.
- [ ] Modais com foco gerenciado, fechamento previsível e conteúdo dentro do viewport.
- [ ] Sand e Dark validados.
- [ ] Nenhuma alteração de regras financeiras, autorização, tenant isolation ou persistência sem PR específica.
- [ ] Testes automatizados e build executados no CI.
- [ ] Evidências de homologação visual anexadas; não usar mockups como capturas reais.

## 8. Limites desta auditoria

Esta etapa não comprova renderização real em browser, funcionamento em iOS/Android, performance, acessibilidade completa nem instalação PWA. Esses itens dependem de execução e homologação em ambiente autenticado. A existência de CSS responsivo, por si só, não é evidência de que um fluxo esteja aprovado.
