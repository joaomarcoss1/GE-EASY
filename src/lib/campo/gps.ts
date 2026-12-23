/**
 * Sinais de GPS falso que o navegador deixa ver (o celular não informa diretamente se a localização é simulada).
 * Não bloqueia o trabalho: o check-in vai marcado para revisão do supervisor, que confere no mapa.
 */
export interface LeituraGps {
  lat: number;
  lng: number;
  precisao: number | null;
  em: string; // hora da leitura
}

const casas = (n: number) => (String(n).split(".")[1] ?? "").length;

export function motivosGpsSuspeito(p: LeituraGps, agora = Date.now()): string[] {
  const m: string[] = [];
  if (p.precisao == null || p.precisao <= 0) m.push("sem precisão informada");
  // apps de localização falsa costumam fixar coordenadas "redondas"; o GPS real traz 6 ou mais casas
  if (casas(p.lat) <= 4 && casas(p.lng) <= 4) m.push("coordenada arredondada");
  const idade = agora - Date.parse(p.em);
  if (Number.isFinite(idade) && idade > 10 * 60_000) m.push("leitura antiga");
  return m;
}
