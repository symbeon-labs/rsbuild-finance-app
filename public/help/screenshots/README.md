# Capturas reais da Central de Ajuda

A interface referencia imagens em `public/help/screenshots/`. Este diretório deve receber capturas PNG feitas diretamente do produto autenticado em ambiente QA, sem dados pessoais ou bancários reais.

## Arquivos esperados

- `torre-controle.png` — Torre de Controle executiva.
- `visao-geral.png` — Visão geral financeira.
- `movimentacoes.png` — filtros e tabela de movimentações.
- `importacoes.png` — etapa de prévia da importação, antes da confirmação.
- `conciliacao.png` — conta selecionada, correspondências e divergências.
- `baixas.png` — lista de títulos e ações de baixa.
- `operacoes-lote.png` — seleção e resumo persistente do lote.
- `dre.png` — indicadores de governança e fila de revisão.

## Regras de captura

1. Capturar no ambiente QA correto, com conta de teste e dados sintéticos.
2. Não usar telas de produção, dados reais de clientes, CPF/CNPJ, saldos bancários ou credenciais.
3. Capturar a interface real em desktop; produzir uma segunda versão mobile quando houver diferença relevante de layout.
4. Não desenhar telas substitutas nem usar mockups como se fossem screenshots.
5. Registrar no PR a URL/ambiente, organização QA, data da captura e commit da interface capturada.
6. Atualizar as imagens sempre que a interface ou o fluxo documentado mudar materialmente.

## Estado nesta revisão

Os componentes e caminhos de imagem foram preparados, mas os PNGs ainda não foram adicionados. A captura autenticada depende de sessão autorizada no QA; por isso a central exibe explicitamente que a captura está pendente em vez de apresentar uma imagem fictícia.
