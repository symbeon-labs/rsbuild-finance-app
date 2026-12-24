# Protocolo LGPD — Central da Rubi

Padrão RSBUILD · RSBUILD OS · Lei nº 13.709/2018 (LGPD)

## Princípio

Privacidade por workspace: dado de uma empresa nunca aparece em outra.
A Decisão propõe a partir de fato determinístico, o humano aprova,
aprovado não executa sozinho e toda ação gera auditoria. O cliente lê
linguagem simples e só o próprio workspace; a Rubi Central lê a
governança completa.

## Papéis

- **Controlador:** a empresa do workspace, configurada na governança.
- **Operador:** RSBUILD OS, tratando dado por instrução do controlador.
- **Encarregado (DPO):** canal oficial do titular, configurado por
  workspace; ausência de DPO é gap apontado na governança.
- **Rubi do Workspace:** observa, propõe e registra; nunca decide
  eliminação, comunicação de incidente ou resposta ao titular sozinha.
- **Rubi Central:** audita agregados e gaps entre workspaces, sem dado
  pessoal de cliente fora do necessário.

## Inventário e base legal

O registro de tratamento vive em `lib/lgpd.ts` como fonte única:
usuários, contrapartes, movimentações, documentos, contato por
mensagem, auditoria e credenciais — cada categoria com finalidade,
base legal, minimização e retenção. Não há categoria de dado sensível
em tratamento; se surgir, exige base legal específica e revisão.

## Regras da Central

As regras visíveis estão em `lib/lgpd-protocol.ts`, cada uma com texto
do cliente, texto de governança, gatilho, proposta da Decisão,
necessidade de aprovação humana e evento de auditoria:

1. Isolamento por workspace.
2. Minimização na exibição e na exportação (máscaras).
3. Direito do titular com prazo de resposta de 15 dias.
4. Eliminação governada, nunca automática.
5. Consentimento revogável por finalidade.
6. Incidente com comunicação em até 3 dias úteis.
7. Retenção vencida gera revisão, não apagamento.
8. Acesso a dado pessoal auditado.
9. DPO como canal oficial.

## Direitos do titular

Confirmação e acesso, correção, anonimização/bloqueio/eliminação,
portabilidade, eliminação de dado de consentimento, informação sobre
compartilhamento e revogação de consentimento. Solicitação registrada
com prazo, andamento e decisão fundamentada quando recusada.

## Eliminação e retenção

Registro financeiro sob obrigação legal/fiscal é preservado por 5 anos;
pedido de eliminação nesse período recebe recusa fundamentada e
avaliação de anonimização ou bloqueio. Dado de consentimento é
eliminado com a revogação, preservando só o registro do consentimento.
Nenhuma exclusão em lote silenciosa.

## Incidentes

Registro na ciência, contenção, comunicação à ANPD e ao titular em
até 3 dias úteis quando houver risco ou dano relevante, com evidência
e encerramento auditado.

## Consentimento e opt-in

Finalidades separadas (leitura por mensagem, documentos, auditoria
diária, comunicações operacionais), concessão e revogação registradas
com data e origem. Canal revogado para de operar.

## Auditoria de acesso

Leitura da camada, solicitação, consentimento, incidente e mudança de
configuração geram evento por workspace. Segredo e credencial nunca
entram no registro.

## Gate técnico

Migration `20270109000000_lgpd_foundation` cria configurações,
consentimentos, solicitações e incidentes com RLS fechada; acesso só
pelas rotas do servidor com papel owner/admin. Sem a migration, a
camada responde indisponível e nada é apagado.

## Versão universal + personalização por workspace

O núcleo é universal para todo o ambiente RSBUILD OS: isolamento por
workspace, prazo máximo de resposta de 15 dias, comunicação de
incidente em 3 dias úteis, retenção financeira mínima de 5 anos,
eliminação nunca automática, aprovação humana e auditoria de acesso.

Cada workspace personaliza sem afrouxar o núcleo: controlador, DPO,
versão do aviso de privacidade, prazo de resposta mais curto,
retenções próprias acima do mínimo legal e finalidades adicionais de
consentimento. Personalização que tente passar do prazo legal o
## Versão universal + personalização por workspace

Núcleo universal para todo o RSBUILD OS: isolamento, prazo máximo de 15 dias, incidente em 3 dias úteis, retenção financeira mínima de 5 anos, eliminação nunca automática, aprovação humana e auditoria. Cada workspace personaliza controlador, DPO, aviso, prazo mais curto e retenções acima do mínimo; personalização que afrouxe o núcleo é recusada em `resolveLgpdProtocol`.

