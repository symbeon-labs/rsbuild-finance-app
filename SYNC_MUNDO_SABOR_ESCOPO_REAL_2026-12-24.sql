-- RSBUILD OS · Mundo do Sabor em Projetos & Sprints — escopo real 24/12/2026
-- Preserva Ciclo 01 (sprints 1-4). Reabre projeto: homologação final NÃO completa (30/72).
-- Idempotente por título de sprint/tarefa.

update public.projects
set status='active', start_date=coalesce(start_date,'2026-11-09'),
 description='Estruturação operacional Mundo do Sabor: conciliação registrada, registro permanente Omie, planilha oficial gerada, Rubi governada e homologação final em andamento (30 de 72 testes aprovados, 37 não executados e 5 bloqueados em 24/12/2026). Ciclo 01 preservado; escopo ampliado registrado nas sprints 5 a 8.',
 updated_at=now()
where id='df440f97-3b47-4932-9f27-129b642762d9';

update public.project_sprints set status='completed', updated_at=now()
where project_id='df440f97-3b47-4932-9f27-129b642762d9' and sprint_number=4;

insert into public.project_sprints(project_id,sprint_number,title,objective,completion_criteria,status,start_date,end_date,sort_order)
select 'df440f97-3b47-4932-9f27-129b642762d9',v.n,v.title,v.obj,v.crit,v.status,v.sd::date,v.ed::date,v.n
from (values
(5,'Ciclo 02 · Conciliação em escala e registro Omie','Motor único, lote governado, registro permanente e retorno oficial Omie.','Evidência em QA/banco/auditoria; operacional sem dado de teste.','completed','2026-12-19','2026-12-24'),
(6,'Ciclo 02 · Rubi, governança e Central matriz','Rubi Central governada, transparência, memória, Torre-cérebro e canais em desenvolvimento.','Proposta aprovada sem executar; estados e contadores por fonte real.','completed','2026-12-22','2026-12-24'),
(7,'Homologação final e entrega Mundo do Sabor','Executar os 72 testes com prova em tela, banco e auditoria e entregar no padrão RSBUILD.','72/72 com evidência ou ressalva formal; hoje 30 aprovados, 37 não executados, 5 bloqueados.','active','2026-12-24',null),
(8,'Operação assistida e próximo ciclo','Primeira operação com operadoras e decisões de evolução, sem misturar Hub Açai/logística ao recorte atual.','Confirmação operacional registrada e ciclo fechado com evidência.','planned',null,null)
) v(n,title,obj,crit,status,sd,ed)
where not exists(select 1 from public.project_sprints s where s.project_id='df440f97-3b47-4932-9f27-129b642762d9' and s.sprint_number=v.n);

insert into public.project_tasks(project_id,sprint_id,title,description,acceptance_criteria,status,priority,responsible_label,sort_order)
select p.id,s.id,v.title,v.descr,v.acc,v.status,v.prio,'JX · Liderança técnica',v.ord
from public.projects p
join public.project_sprints s on s.project_id=p.id
join (values
(5,'Motor unificado e lote dos prontos no QA','PRs #366/#399/#403/#410. Lote confirmado: 1.520/1.520 agregados, 487/489 conferências, 0 baixas, operacional intocado.','Banco QA e auditoria conferidos.','done','critical',1),
(5,'Registro permanente Omie incremental','PRs #411/#415. Campos novos 100% exceto observação parcial; tela lê local e API só no sync.','6.583 títulos persistidos e prova em tela.','done','critical',2),
(5,'Planilhas oficiais e modelos da empresa','PRs #393/#414. Modelos Omie v1 salvos só no Mundo do Sabor QA e operacional.','Geração com trava de reimportação; importação real na Omie segue na homologação.','done','high',3),
(5,'Documentos OFX mês e banco mapeado','PRs #382/#383, roteamento por conteúdo e prévia de duplicidade.','Arquivamento operacional dos 8 OFX segue aberto na sprint 7.','done','high',4),
(5,'Precificação com custo, família e tabelas','2.120 produtos, 1.787 com CMC, 18 famílias e 7 tabelas.','QA e operacional ressincronizados.','done','high',5),
(5,'Contador Conciliado por fonte única','PR #413. QA 2.025/4.087, cerca de 50%.','Mesa, Rubi e auditoria contando igual.','done','high',6),
(6,'Rubi Central: Decisão, Conversa e Despertar','PRs #385/#386. Despertar manual, proposta aprovada sem executar; teste 24/12 com 88% de confiança.','Auditoria executes=false.','done','critical',1),
(6,'Central matriz, transparência, governança e Memória Viva','PRs #407/#422/#429/#434. Caixinha bastidor, gaps da Decisão e memória clicável.','Cliente vê só o próprio workspace em linguagem simples.','done','critical',2),
(6,'Expressões, presença e botão adaptativo','PRs #418/#428/#430/#435. Olhos contidos, animação leve e próxima ação pelo fato.','Prova final no navegador/celular segue na homologação.','done','high',3),
(6,'Torre-cérebro e trilha do processo','PRs #421/#423/#424/#426/#436, sem corpo da Rubi e sem botões obsoletos.','Mostradores por fonte única.','done','high',4),
(6,'WhatsApp em desenvolvimento com cadeado','PRs #389/#431/#433. Configuração só RSBUILD; cliente vê cadeado.','Ligação do número e piloto seguem abertos.','done','normal',5),
(6,'Projetos, delegação a agentes e edição de datas','PRs #408/#437. Escopo fechado, evidência e replanejamento auditado.','Histórico preservado.','done','normal',6),
(7,'Planilha de homologação final executada','72 testes: 30 aprovados, 0 reprovados, 37 não executados e 5 bloqueados em 24/12/2026.','Veredito NÃO HOMOLOGADO até fechar evidências.','done','critical',1),
(7,'Entrega padrão RSBUILD atualizada','Apresentação, Notas da Versão e Manual Executivo com prints reais e linguagem executiva.','Decisão de envio de JX.','done','high',2),
(7,'Executar 37 testes não executados','Prova completa em tela, banco e auditoria; cobertura automatizada não substitui jornada.','Planilha atualizada item a item.','in_progress','critical',3),
(7,'Despertar programado das 09:15','Não acordou em 24/12; conferir 25/12 por volta das 09:20.','Registro auditável do despertar programado.','blocked','high',4),
(7,'Ligar Rubi do Workspace QA','Faltam atribuições Decisão/Conversa e credenciais próprias cadastradas por JX.','Homologar QA antes de promover implementação.','blocked','critical',5),
(7,'Publicar correção PDF renomeado como OFX/CSV','PR #425 pronta e validada; aprovação expirada.','Merge com checks verdes e prova em tela.','blocked','high',6),
(7,'Percentual contratado SafraPay PIX QR','Depende da diretoria; hoje só observado.','Conferência de taxa com percentual contratado.','blocked','high',7),
(7,'Aplicar migration LGPD','PR #432 mergeada; migration 20270109000000 aguarda decisão de JX.','Rota LGPD respondendo e auditada.','blocked','high',8),
(7,'Prova mobile e reduced-motion','Não executado por limitação do ambiente de prova.','JX vê no celular e navegador dele.','todo','high',9),
(7,'Importar planilha gerada na Omie','Geração provada; importação real ainda não.','Operadora confere e importa com evidência.','todo','critical',10),
(7,'Arquivar 8 OFX de novembro e fechar dezembro com operadoras','Operacional aguardando operação assistida; 386 exatos e agregados.','Documentos mês/banco e decisões registradas.','todo','critical',11),
(7,'Publicar Conversa na memória dos matches','Pronta localmente com 767/767 testes; publicação travou em aprovação expirada.','PR com checks verdes, sem escrita Omie.','todo','normal',12),
(8,'Primeira confirmação operacional assistida','Operadoras decidem no operacional; nada baixa sozinho.','Decisão, memória e auditoria registradas.','todo','critical',1),
(8,'Decidir chegada, próxima ação e fechamento do ciclo','Desenho pronto; quatro decisões de JX abertas.','Regra aprovada antes de codar.','todo','normal',2),
(8,'Hub Açai e logística no próximo ciclo','Fora do recorte Mundo do Sabor atual, por decisão de JX.','QA próprio antes de operacional.','todo','normal',3)
) v(sn,title,descr,acc,status,prio,ord) on v.sn=s.sprint_number
where p.id='df440f97-3b47-4932-9f27-129b642762d9'
and not exists(select 1 from public.project_tasks t where t.sprint_id=s.id and t.title=v.title);

insert into public.audit_events(organization_id,event_type,entity_type,entity_id,metadata,actor_kind)
select '0269fe05-0990-41a8-a28c-2919691eaf0f','project.scope_real_updated','project','df440f97-3b47-4932-9f27-129b642762d9',
 jsonb_build_object('reason','JX pediu atualizar Mundo do Sabor com trabalho real e EAP','homologation',jsonb_build_object('passed',30,'total',72,'not_executed',37,'blocked',5,'verdict','NAO_HOMOLOGADO'),'before_status','completed','after_status','active','cycle01_preserved',true,'sprints_added',jsonb_build_array(5,6,7,8),'source','sync_mundo_sabor_escopo_real_2026-12-24'),'user'
where not exists(select 1 from public.audit_events where entity_id='df440f97-3b47-4932-9f27-129b642762d9' and event_type='project.scope_real_updated');
