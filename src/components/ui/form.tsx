"use client";
import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import dynamic from "next/dynamic";
import { AlertCircle, Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/cn";
import type { Option } from "@/lib/constants";
import type { ActionState } from "@/lib/actions/types";
import { Button } from "./button";
import { useToast } from "./toast";

// mapa (Leaflet) só é baixado nos formulários que têm o campo "local"
const CampoLocal = dynamic(() => import("@/components/mapa/campo-local").then((m) => m.CampoLocal), { ssr: false });

export type FieldType = "text" | "email" | "tel" | "number" | "money" | "percent" | "date" | "datetime-local" | "time" | "select" | "multiselect" | "textarea" | "checkbox" | "hidden" | "password" | "url" | "documento" | "cep" | "cnj" | "file" | "local";

export interface FieldDef {
  name: string;
  label?: string;
  type?: FieldType;
  options?: Option[];
  required?: boolean;
  placeholder?: string;
  help?: string;
  span?: 1 | 2 | 3 | 4 | 6;
  min?: number;
  max?: number;
  step?: string;
  rows?: number;
  disabled?: boolean;
  emptyOption?: string | false;
  section?: string;
  /** Arquivo: permite escolher vários */
  multiple?: boolean;
}

export type Values = Record<string, string | number | boolean | string[] | null | undefined>;
/** Estado do formulário: o da ação + o que foi digitado no último envio com erro (para não perder o preenchimento). */
type Estado = ActionState & { enviados?: Values; envio?: number };

export function SubmitButton({ children, variant = "primary", className }: { children: React.ReactNode; variant?: "primary" | "accent" | "danger"; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} loading={pending} className={className}>
      {children}
    </Button>
  );
}

function maskInput(type: FieldType | undefined, value: string) {
  const d = value.replace(/\D/g, "");
  if (type === "documento") {
    if (d.length <= 11) return d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
    return d.slice(0, 14).replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");
  }
  if (type === "tel") {
    const t = d.slice(0, 11);
    if (t.length > 10) return t.replace(/(\d{2})(\d{5})(\d{0,4})/, "($1) $2-$3");
    return t.replace(/(\d{2})(\d{4})(\d{0,4})/, "($1) $2-$3").replace(/[-\s()]+$/, "");
  }
  if (type === "cep") return d.slice(0, 8).replace(/(\d{5})(\d)/, "$1-$2");
  if (type === "cnj") {
    const c = d.slice(0, 20);
    const parts = [c.slice(0, 7), c.slice(7, 9), c.slice(9, 13), c.slice(13, 14), c.slice(14, 16), c.slice(16, 20)];
    const seps = ["", "-", ".", ".", ".", "."];
    return parts.reduce((acc, part, i) => (part ? acc + seps[i] + part : acc), "");
  }
  return value;
}

/**
 * CEP com 8 dígitos: busca no ViaCEP e preenche rua, bairro, cidade e UF do mesmo formulário (só os campos vazios,
 * para não apagar o que a pessoa já digitou). Sem internet ou CEP inexistente: não faz nada.
 */
async function preencherPorCep(input: HTMLInputElement) {
  const cep = input.value.replace(/\D/g, "");
  const form = input.form;
  if (cep.length !== 8 || !form) return;
  try {
    const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return;
    const j = (await r.json()) as { erro?: boolean; logradouro?: string; bairro?: string; localidade?: string; uf?: string };
    if (j.erro) return;
    for (const [nome, valor] of [["endereco", j.logradouro], ["bairro", j.bairro], ["cidade", j.localidade], ["uf", j.uf]] as const) {
      const el = form.elements.namedItem(nome);
      if (!valor || !(el instanceof HTMLInputElement || el instanceof HTMLSelectElement) || el.value) continue;
      el.value = valor;
    }
  } catch {
    /* sem conexão ou tempo esgotado: a pessoa preenche à mão */
  }
}

function Field({ field, defaultValue, error }: { field: FieldDef; defaultValue?: Values[string]; error?: string }) {
  const id = `f-${field.name}`;
  const t = field.type ?? "text";
  const common = {
    id,
    name: field.name,
    required: field.required,
    disabled: field.disabled,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${id}-err` : undefined,
  } as const;
  const dv = defaultValue === null || defaultValue === undefined || Array.isArray(defaultValue) ? "" : String(defaultValue);

  if (t === "hidden") return <input type="hidden" name={field.name} value={dv} />;
  if (t === "local") {
    // name "lat,lng": dois campos ocultos; defaultValue chega como "lat,lng"
    const [a, b] = field.name.split(",") as [string, string];
    const [lat, lng] = dv.split(",").map((x) => (x === "" ? NaN : Number(x)));
    return <CampoLocal nomes={[a, b]} valor={Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null} label={field.label} help={field.help} error={error} />;
  }

  let control: React.ReactNode;
  if (t === "multiselect") {
    const selected = new Set(Array.isArray(defaultValue) ? defaultValue : []);
    return (
      <fieldset className={spanCls(field.span)}>
        {field.label && <legend className="label">{field.label}</legend>}
        <div className="grid max-h-48 grid-cols-1 gap-1 overflow-y-auto rounded-xl border border-line p-2 sm:grid-cols-2">
          {field.options?.length ? (
            field.options.map((o) => (
              <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2">
                <input type="checkbox" name={`${field.name}[]`} value={o.value} defaultChecked={selected.has(o.value)} className="h-4 w-4 rounded accent-brand-700" />
                <span className="truncate">{o.label}</span>
              </label>
            ))
          ) : (
            <p className="px-2 py-1.5 text-xs text-muted">Nenhuma opção disponível.</p>
          )}
        </div>
        {error ? <p className="mt-1 text-xs font-medium text-red-600">{error}</p> : field.help ? <p className="mt-1 text-xs text-muted">{field.help}</p> : null}
      </fieldset>
    );
  }

  if (t === "select") {
    control = (
      <select {...common} defaultValue={dv} className="input appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%23686a88%22 stroke-width=%222.5%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[right_0.9rem_center] bg-no-repeat pr-9">
        {field.emptyOption !== false && <option value="">{field.emptyOption ?? "Selecione…"}</option>}
        {/* valor atual fora das opções (ex.: cliente na lixeira): mantém para a edição não exigir trocar */}
        {dv && field.options && !field.options.some((o) => o.value === dv) && <option value={dv}>Atual (indisponível na lista)</option>}
        {field.options?.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  } else if (t === "file") {
    // placeholder = tipos aceitos (accept); o servidor confere a assinatura do arquivo
    control = <input {...common} type="file" multiple={field.multiple} accept={field.placeholder} className="input py-2 file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-1 file:text-sm" />;
  } else if (t === "textarea") {
    control = <textarea {...common} defaultValue={dv} rows={field.rows ?? 3} placeholder={field.placeholder} className="input resize-y" maxLength={5000} />;
  } else if (t === "checkbox") {
    return (
      <label className={cn("flex cursor-pointer items-center gap-3 rounded-xl border border-line px-3.5 py-3 text-sm hover:bg-surface-2", spanCls(field.span))}>
        <input type="checkbox" name={field.name} required={field.required} defaultChecked={defaultValue === true || defaultValue === "true"} className="h-4 w-4 rounded accent-brand-700" />
        <span>
          <span className="font-medium">{field.label}</span>
          {field.help && <span className="block text-xs text-muted">{field.help}</span>}
        </span>
      </label>
    );
  } else if (t === "password") {
    control = <CampoSenha common={common} placeholder={field.placeholder} />;
  } else {
    const masked = ["documento", "tel", "cep", "cnj"].includes(t);
    const htmlType = t === "money" || t === "percent" ? "text" : masked ? "text" : t;
    control = (
      <div className="relative">
        {t === "money" && <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-muted">R$</span>}
        <input
          {...common}
          type={htmlType}
          defaultValue={masked ? maskInput(t, dv) : t === "money" || t === "percent" ? (dv ? String(dv).replace(".", ",") : "") : dv}
          placeholder={field.placeholder ?? (t === "money" ? "0,00" : t === "percent" ? "0,00" : undefined)}
          min={field.min}
          max={field.max}
          step={field.step}
          inputMode={t === "money" || t === "percent" || t === "number" || masked ? "decimal" : undefined}
          onInput={masked ? (e) => ((e.target as HTMLInputElement).value = maskInput(t, (e.target as HTMLInputElement).value)) : undefined}
          onBlur={t === "cep" ? (e) => void preencherPorCep(e.currentTarget) : undefined}
          className={cn("input", t === "money" && "pl-10", t === "percent" && "pr-9")}
          autoComplete={t === "email" ? "email" : "off"}
        />
        {t === "percent" && <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-muted">%</span>}
      </div>
    );
  }

  return (
    <div className={spanCls(field.span)}>
      {field.label && (
        <label htmlFor={id} className="label">
          {field.label}
          {field.required && <span className="ml-0.5 text-accent-500">*</span>}
        </label>
      )}
      {control}
      {error ? (
        <p id={`${id}-err`} className="mt-1 text-xs font-medium text-red-600">
          {error}
        </p>
      ) : field.help ? (
        <p className="mt-1 text-xs text-muted">{field.help}</p>
      ) : null}
    </div>
  );
}

function spanCls(span: FieldDef["span"] = 6) {
  return { 1: "sm:col-span-1", 2: "sm:col-span-2", 3: "sm:col-span-3", 4: "sm:col-span-4", 6: "sm:col-span-6" }[span];
}

/**
 * Formulário dirigido por configuração, ligado a uma Server Action.
 * Exibe erros por campo e notifica sucesso via toast.
 */
export function ResourceForm({
  action,
  fields,
  values,
  submitLabel = "Salvar",
  onSuccess,
  footer,
  hidden,
  maxTotalFileBytes,
  errorExtra,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  /** Conteúdo extra mostrado junto do erro (ex.: link para o registro que já existe). */
  errorExtra?: (state: ActionState) => React.ReactNode;
  fields: FieldDef[];
  values?: Values;
  submitLabel?: string;
  onSuccess?: (state: ActionState) => void;
  footer?: React.ReactNode;
  hidden?: Values;
  /** Impede que um formulário com arquivos ultrapasse o payload aceito pela hospedagem. */
  maxTotalFileBytes?: number;
}) {
  // Depois de um erro, o React limpa o formulário: guardamos o que foi digitado (menos senhas e arquivos)
  // para remontar os campos já preenchidos e a pessoa só corrigir o que faltou.
  const enviarComMemoria = useCallback(
    async (prev: Estado, fd: FormData): Promise<Estado> => {
      const r = await action(prev, fd);
      if (r.ok) return r;
      const enviados: Values = {};
      for (const f of fields) {
        const t = f.type ?? "text";
        if (t === "file" || t === "password" || t === "hidden") continue;
        if (t === "checkbox") enviados[f.name] = fd.get(f.name) === "on" || fd.get(f.name) === "true";
        else if (t === "multiselect") enviados[f.name] = fd.getAll(`${f.name}[]`).filter((x): x is string => typeof x === "string");
        else if (t === "local") for (const n of f.name.split(",")) { const x = fd.get(n); if (typeof x === "string") enviados[n] = x; }
        else { const x = fd.get(f.name); if (typeof x === "string") enviados[f.name] = x; }
      }
      return { ...r, enviados, envio: (prev.envio ?? 0) + 1 };
    },
    [action, fields],
  );
  const [state, formAction] = useActionState<Estado, FormData>(enviarComMemoria, {});
  const valores: Values | undefined = state.enviados ? { ...values, ...state.enviados } : values;
  const toast = useToast();
  const last = useRef<ActionState | null>(null);

  useEffect(() => {
    if (state === last.current) return;
    last.current = state;
    if (state.ok) {
      toast(state.message ?? "Salvo com sucesso.");
      onSuccess?.(state);
    } else if (state.error && !state.fieldErrors) {
      toast(state.error, "error");
    }
  }, [state, toast, onSuccess]);

  let lastSection: string | undefined;
  return (
    <form
      action={formAction}
      className="space-y-5"
      noValidate
      onSubmit={(event) => {
        if (!maxTotalFileBytes) return;
        const inputs = event.currentTarget.querySelectorAll<HTMLInputElement>('input[type="file"]');
        const total = [...inputs].reduce((sum, input) => sum + [...(input.files ?? [])].reduce((n, file) => n + file.size, 0), 0);
        if (total <= maxTotalFileBytes) return;
        event.preventDefault();
        toast(`Os anexos devem somar no máximo ${Math.floor(maxTotalFileBytes / 1024 / 1024)} MB.`, "error");
      }}
    >
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v == null ? "" : String(v)} />)}
      {state.error && state.fieldErrors && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <p className="flex items-center gap-2"><AlertCircle className="h-4 w-4 shrink-0" /> {state.error}</p>
          {errorExtra?.(state)}
        </div>
      )}
      <div key={state.envio ?? 0} className="grid grid-cols-1 gap-4 sm:grid-cols-6">
        {fields.map((f) => {
          const header = f.section && f.section !== lastSection ? f.section : null;
          lastSection = f.section ?? lastSection;
          return (
            <FieldWithSection key={f.name} header={header}>
              <Field
                field={f}
                defaultValue={f.type === "local" ? f.name.split(",").map((n) => valores?.[n] ?? "").join(",") : valores?.[f.name]}
                error={state.fieldErrors?.[f.type === "local" ? f.name.split(",")[0] : f.name]}
              />
            </FieldWithSection>
          );
        })}
      </div>
      <div className="sticky bottom-0 -mx-6 flex items-center justify-end gap-2 border-t border-line bg-surface/95 px-6 py-4 backdrop-blur">
        {footer}
        <SubmitButton>{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}

function FieldWithSection({ header, children }: { header: string | null; children: React.ReactNode }) {
  if (!header) return <>{children}</>;
  return (
    <>
      <div className="pt-2 sm:col-span-6">
        <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-brand-600 dark:text-brand-300">
          {header}
          <span className="h-px flex-1 bg-line" />
        </div>
      </div>
      {children}
    </>
  );
}

/**
 * Campo de senha com o botão "Ver": mostra o que foi digitado por alguns segundos, para conferir antes de salvar,
 * e volta a esconder sozinho. A senha já salva nunca vem para a tela (o campo começa vazio).
 */
function CampoSenha({ common, placeholder }: { common: React.InputHTMLAttributes<HTMLInputElement>; placeholder?: string }) {
  const [visivel, setVisivel] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const alternar = () => {
    if (timer.current) clearTimeout(timer.current);
    if (visivel) return setVisivel(false);
    setVisivel(true);
    timer.current = setTimeout(() => setVisivel(false), 5000);
  };
  return (
    <div className="relative">
      <input {...common} type={visivel ? "text" : "password"} placeholder={placeholder} className="input pr-20" autoComplete="new-password" spellCheck={false} />
      <button
        type="button"
        onClick={alternar}
        className="absolute right-2 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-surface-2 hover:text-fg"
        aria-label={visivel ? "Esconder a senha" : "Ver a senha por alguns segundos"}
        title={visivel ? "Esconder" : "Ver por 5 segundos para conferir"}
      >
        {visivel ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />} {visivel ? "Ocultar" : "Ver"}
      </button>
    </div>
  );
}
