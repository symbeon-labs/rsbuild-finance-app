# PWA — navegação mobile e experiência instalada V1

## Objetivo

Concluir a camada de experiência de instalação e navegação em telas pequenas, preservando a navegação e as permissões existentes dos workspaces.

## Instalação

- Chromium/Android e navegadores compatíveis: a interface só oferece instalação nativa após receber o evento `beforeinstallprompt`; o prompt nativo é chamado por ação explícita do usuário.
- iOS/iPadOS: quando o dispositivo não está em modo standalone, é exibido um guia com os passos Safari → Compartilhar → Adicionar à Tela de Início.
- Depois do evento `appinstalled`, o aviso é ocultado.
- Em modo standalone, nenhum aviso de instalação é exibido.
- O usuário pode dispensar o aviso sem alterar configurações ou dados da conta.

A instalação não concede acesso, não altera autenticação e não permite acesso offline a informações privadas.

## Navegação mobile

- A navegação continua derivada de `ALL_NAV_ITEMS` e das capacidades/permissões já resolvidas pelo workspace.
- O patch não cria destinos novos, não altera rotas, não amplia módulos e não contorna verificações de autorização.
- O item ativo expõe `aria-current="page"`.
- Botões de navegação declaram `type="button"`.
- A faixa horizontal mantém rolagem por toque e recebe foco por teclado, foco visível e alinhamento por snap.
- O comportamento de navegação desktop permanece inalterado.

## Experiência instalada e safe areas

- O shell utiliza altura dinâmica do viewport em modo standalone.
- Sidebar, conteúdo e avisos respeitam as safe areas do dispositivo.
- O aviso de instalação é responsivo e não altera a estrutura do workspace.
- O guia iOS usa diálogo acessível com título, instruções ordenadas e controles identificados.

## Segurança e privacidade

- Nenhum dado de usuário, tenant, sessão, organização ou financeiro é salvo pelo novo componente.
- Nenhuma permissão do navegador é solicitada.
- Nenhum endpoint, API, consulta Supabase, RLS ou fluxo de autenticação é alterado.
- A instalação não deve ser interpretada como modo offline. A política de cache permanece exclusivamente a da PR 192.

## Validação automatizada

O workflow PWA passa a verificar instalação nativa, orientação iOS, supressão em standalone, navegação acessível e montagem no layout. Os testes de código não substituem homologação em Safari iOS, Chrome Android e desktop.

## Homologação manual pendente

- Android/Chrome: evento de instalação, prompt aceito/dispensado, abertura standalone.
- iOS/Safari: guia, Adicionar à Tela de Início, abertura standalone e safe areas.
- Desktop Chrome/Edge: prompt quando elegível e abertura em janela própria.
- Mobile: 360×800, 390×844 e 430×932; orientação retrato/paisagem.
- Validar Sand e Dark, scroll da navegação, foco por teclado e acessibilidade.
- Confirmar login, logout e troca de organização sem persistência de dados sensíveis no cliente.

## Não objetivos

- Não redesenhar o shell desktop.
- Não criar uma segunda arquitetura de navegação.
- Não modificar permissões, rotas ou capacidades dos módulos.
- Não adicionar cache de dados ou suporte offline.
