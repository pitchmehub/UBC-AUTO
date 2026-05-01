import AdmZip from "adm-zip";
import path from "path";

export interface Titular {
  nome: string;
  documento: string;
  participacao: number;
  ehEditora: boolean;
  dataInicio: string;
}

export interface DossieParseResult {
  titulo: string;
  dataCopyright: string;
  idioma: string;
  titulares: Titular[];
  avisos: string[];
  errosValidacao: string[];
  temAudio: boolean;
  temLetra: boolean;
  temPartitura: boolean;
  temContrato: boolean;
  metadata: Record<string, unknown>;
}

const GRAVAN_CNPJ = "64342514000108";
const GRAVAN_NOME = "GRAVAN";

function converterData(dataStr: string): string {
  if (!dataStr) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(dataStr)) {
    const [ano, mes, dia] = dataStr.split("-");
    return `${dia}/${mes}/${ano}`;
  }
  return dataStr;
}

function parsePercentual(valor: unknown): number {
  if (typeof valor === "number") return valor;
  if (typeof valor === "string") {
    return parseFloat(valor.replace("%", "").replace(",", ".").trim() || "0") || 0;
  }
  return 0;
}

function limparDocumento(doc: string): string {
  return (doc || "").replace(/\D/g, "");
}

export function parsearDossieZip(zipBuffer: Buffer): DossieParseResult {
  const zip = new AdmZip(zipBuffer);
  const entries = zip.getEntries();

  let metadataEntry = entries.find(e => e.entryName.endsWith("metadata.json"));
  if (!metadataEntry) {
    throw new Error("metadata.json não encontrado no ZIP");
  }

  const metadata = JSON.parse(metadataEntry.getData().toString("utf8")) as Record<string, unknown>;

  const titulo = ((metadata.titulo as string) || "").trim();
  const dataCopyright = converterData((metadata.data_criacao as string) || "");
  const idioma = ((metadata.idioma as string) || "Portugues") || "Portugues";

  const contrato = (metadata.contrato as Record<string, unknown>) || {};
  const dataAssinatura = converterData((contrato.data_assinatura as string) || "");

  const avisos: string[] = [];
  const titulares: Titular[] = [];

  const cotaAutoral = (metadata.cota_autoral as Record<string, unknown>) || {};
  const autores = (cotaAutoral.autores as unknown[]) || (metadata.autores as unknown[]) || [];

  for (const a of autores) {
    const autor = a as Record<string, unknown>;
    const documento = ((autor.cpf as string) || (autor.cnpj as string) || "").trim();
    const nome = ((autor.nome as string) || "").trim();
    const participacao = parsePercentual(autor.percentual_obra ?? autor.percentual);

    if (participacao <= 0 || !nome) continue;
    if (!documento) {
      avisos.push(`Autor '${nome}' sem CPF — busca por nome`);
    }
    titulares.push({
      nome,
      documento,
      participacao,
      ehEditora: false,
      dataInicio: dataAssinatura,
    });
  }

  const cotaEditorial = (metadata.cota_editorial as Record<string, unknown>) || {};
  let editoras = (cotaEditorial.editoras as unknown[]) || [];
  if (editoras.length === 0 && metadata.editora) {
    const ed = metadata.editora as Record<string, unknown>;
    editoras = [{
      nome: ed.nome || "",
      cnpj: ed.cnpj || "",
      percentual_obra: ed.percentual,
    }];
  }

  for (const e of editoras) {
    const ed = e as Record<string, unknown>;
    let nomeEd = ((ed.nome as string) || "").trim();
    let cnpjEd = ((ed.cnpj as string) || "").trim();
    const participacao = parsePercentual(ed.percentual_obra ?? ed.percentual);

    const editoraIndefinida =
      !cnpjEd ||
      ["—", "-", ""].includes(cnpjEd) ||
      nomeEd.toLowerCase().includes("não definida") ||
      nomeEd.toLowerCase().includes("nao definida");

    if (editoraIndefinida) {
      avisos.push(`Editora indefinida — usando GRAVAN como padrão (${participacao}%)`);
      nomeEd = GRAVAN_NOME;
      cnpjEd = GRAVAN_CNPJ;
    }

    if (participacao <= 0) continue;

    titulares.push({
      nome: nomeEd,
      documento: cnpjEd,
      participacao,
      ehEditora: true,
      dataInicio: dataAssinatura,
    });
  }

  const audioExts = [".mp3", ".flac", ".ogg", ".wav"];
  const docExts = [".pdf", ".txt", ".doc", ".docx"];

  const entryNames = entries.map(e => e.entryName.toLowerCase());

  const temAudio = entryNames.some(n => audioExts.some(ext => n.endsWith(ext)));
  const temLetra = entryNames.some(n => n.includes("letra") && docExts.some(ext => n.endsWith(ext)));
  const temPartitura = entryNames.some(n => n.includes("partitura") && docExts.some(ext => n.endsWith(ext)));
  const temContrato = entryNames.some(n => n.includes("contrato") && docExts.some(ext => n.endsWith(ext)));

  const errosValidacao: string[] = [];
  if (!titulo) errosValidacao.push("Título da obra ausente");
  if (!dataCopyright) errosValidacao.push("Data de copyright ausente");
  if (titulares.length === 0) errosValidacao.push("Nenhum titular encontrado");

  const somaParticipacoes = titulares.reduce((s, t) => s + t.participacao, 0);
  if (titulares.length > 0 && Math.abs(somaParticipacoes - 100) > 0.01) {
    errosValidacao.push(`Soma das participações = ${somaParticipacoes.toFixed(2)}% (precisa ser 100%)`);
  }

  if (!temAudio && !temLetra && !temPartitura && !temContrato) {
    errosValidacao.push("Nenhum arquivo (áudio/letra/partitura/contrato) encontrado");
  }

  return {
    titulo,
    dataCopyright,
    idioma,
    titulares,
    avisos,
    errosValidacao,
    temAudio,
    temLetra,
    temPartitura,
    temContrato,
    metadata,
  };
}
