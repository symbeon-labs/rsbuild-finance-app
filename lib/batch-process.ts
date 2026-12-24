import type { BatchPreparer } from "./batch-match-plan";

/**
 * Processo do lote visível etapa a etapa: nada de spinner cego.
 * Estado puro — a tela só renderiza; quem executa atualiza passo a passo
 * com progresso real, erros nomeados e resultado auditável no fim.
 */
export type BatchStepId =
  | "preparar" | "grupos" | "conferencias" | "reconhecimentos" | "baixas" | "concluir";

export type BatchStepStatus = "pendente" | "executando" | "pausado" | "concluido" | "com_erros" | "vazio";

export type BatchStep = {
  id: BatchStepId;
  label: string;
  status: BatchStepStatus;
  done: number;
  total: number;
  detail: string;
  errors: string[];
};

export type BatchProcessState = {
  steps: BatchStep[];
  paused: boolean;
  finished: boolean;
  summary: string;
};

export function initialBatchProcess(p: BatchPreparer): BatchProcessState {
  const prontos = p.conferir.items.length + p.agregados.length;
  const step = (id: BatchStepId, label: string, total: number, detail: string): BatchStep => ({
    id, label, total, detail, done: 0, errors: [],
    status: total === 0 && id !== "preparar" && id !== "grupos" && id !== "concluir" ? "vazio" : "pendente"
  });
  return {
    paused: false,
    finished: false,
    summary: "",
    steps: [
      { ...step("preparar", "Preparar recorte", 1, "Filtro monta o recorte"), status: "concluido", done: 1 },
      {
        ...step("grupos", "Conferir grupos", 1,
          `${prontos} prontos · ${p.baixar.items.length} aprovação · ${p.revisao.length} revisão fora do lote`),
        status: "concluido", done: 1
      },
      step("conferencias", "Executar conferências", p.conferir.items.length, "Exato já liquidado, sem nova baixa"),
      step("reconhecimentos", "Reconhecer agregados", p.agregados.length, "Tarifa/cartão/lote na trilha, sem baixa"),
      step("baixas", "Executar baixas aprovadas", p.baixar.items.length, "Baixa executa registro no título"),
      step("concluir", "Concluir e auditar", 1, "Resultado por operação, reversível")
    ]
  };
}

export function updateBatchStep(
  state: BatchProcessState,
  id: BatchStepId,
  patch: Partial<Pick<BatchStep, "status" | "done" | "detail" | "errors">>
): BatchProcessState {
  return {
    ...state,
    steps: state.steps.map((s) => (s.id === id ? { ...s, ...patch } : s))
  };
}

export function finishBatchProcess(state: BatchProcessState, summary: string): BatchProcessState {
  const steps = state.steps.map((s) =>
    s.id === "concluir"
      ? { ...s, status: "concluido" as BatchStepStatus, done: 1, detail: summary }
      : s.status === "executando" || s.status === "pausado"
        ? { ...s, status: (s.errors.length ? "com_erros" : "concluido") as BatchStepStatus }
        : s
  );
  return { ...state, steps, finished: true, paused: false, summary };
}

/** Controlador de pausa: a execução espera entre blocos, sem perder o que entrou. */
export type BatchPauseControl = {
  paused: boolean;
  waitIfPaused: () => Promise<void>;
  pause: () => void;
  resume: () => void;
};

export function createBatchPauseControl(onChange?: (paused: boolean) => void): BatchPauseControl {
  let waiters: Array<() => void> = [];
  const control: BatchPauseControl = {
    paused: false,
    waitIfPaused: async () => {
      if (!control.paused) return;
      await new Promise<void>((resolve) => waiters.push(resolve));
    },
    pause: () => { control.paused = true; onChange?.(true); },
    resume: () => {
      control.paused = false;
      onChange?.(false);
      const pending = waiters; waiters = [];
      pending.forEach((resolve) => resolve());
    }
  };
  return control;
}
