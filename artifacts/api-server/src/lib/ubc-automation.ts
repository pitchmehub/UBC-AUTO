import { logger } from "./logger";
import type { Titular } from "./dossie-parser";
import AdmZip from "adm-zip";
import fs from "fs";
import path from "path";
import os from "os";

export interface ObraInput {
  titulo: string;
  dataCopyright: string;
  idioma: string;
  titulares: Titular[];
  zipPath: string;
}

export interface ResultadoCadastro {
  sucesso: boolean;
  mensagem: string;
  avisos: string[];
}

const DEFAULTS_OBRA = {
  genero: "Sem genero musical",
  tipo_obra: "Obra original",
  idioma: "Portugues",
  instrumento_texto: "Instrumental+texto",
  obra_derivada: "Não",
  nacional: "Sim",
  usou_ia: "Não",
};

const GRAVAN_CNPJ = "64342514000108";
const GRAVAN_NOME = "GRAVAN";
const CLASSE_CPF = "COMPOSITOR/AUTOR";
const CLASSE_CNPJ = "EDITOR";
const UBC_LOGIN_URL = "https://portal.ubc.org.br/";

function semAcento(texto: string): string {
  if (!texto) return "";
  return texto
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

export class RoboUBC {
  private headless: boolean;
  private browser: import("playwright").Browser | null = null;
  private context: import("playwright").BrowserContext | null = null;
  page: import("playwright").Page | null = null;

  constructor(headless: boolean = true) {
    this.headless = headless;
  }

  async iniciar(): Promise<void> {
    const { chromium } = await import("playwright");
    this.browser = await chromium.launch({
      headless: this.headless,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--no-first-run",
        "--no-zygote",
        "--single-process",
      ],
    });
    this.context = await this.browser.newContext({ acceptDownloads: true });
    await this.context.setDefaultTimeout(30000);
    this.page = await this.context.newPage();
  }

  async encerrar(): Promise<void> {
    try {
      await this.context?.close();
      await this.browser?.close();
    } catch {
      // ignore
    }
    this.page = null;
    this.context = null;
    this.browser = null;
  }

  async login(usuario: string, senha: string): Promise<void> {
    const page = this.page!;
    logger.info({ url: UBC_LOGIN_URL }, "Abrindo portal UBC");
    await page.goto(UBC_LOGIN_URL);
    await page.waitForSelector("#username", { timeout: 30000 });
    await page.locator("#username").fill(usuario);
    await page.locator("#password").fill(senha);
    try {
      await page.locator("#kc-login").click();
    } catch {
      await page.getByRole("button", { name: "Entrar" }).first().click();
    }
    await page.waitForLoadState("domcontentloaded");
    logger.info("Login realizado");
  }

  async irParaCadastroWeb(): Promise<void> {
    const page = this.page!;
    logger.info("Navegando para Cadastro Web");
    await page.getByText("Cadastro Web", { exact: false }).first().click();
    await page.waitForLoadState("domcontentloaded");
    await page.getByText("Composição (Obra)", { exact: false }).first().click();
    await page.waitForLoadState("domcontentloaded");
  }

  async cadastrarObra(obra: ObraInput): Promise<ResultadoCadastro> {
    const avisos: string[] = [];
    const page = this.page!;

    try {
      logger.info({ titulo: obra.titulo }, "Cadastrando obra");

      await page.getByRole("button", { name: "Cadastrar Obra" }).click();
      await this.esperarModal("Cadastrar Obra");

      await this.preencherDadosObra(obra);
      await page.getByRole("button", { name: "Avançar" }).click();

      await this.preencherCorpoObra(obra);
      await this.irParaAba("Envio de áudio e documentos");
      await this.enviarArquivos(obra);

      await page.getByRole("button", { name: "Salvar" }).last().click();
      await page.waitForLoadState("domcontentloaded");

      logger.info({ titulo: obra.titulo }, "Obra cadastrada com sucesso");
      return { sucesso: true, mensagem: "Cadastrada com sucesso", avisos };
    } catch (err: unknown) {
      const mensagem = err instanceof Error ? `${err.constructor.name}: ${err.message}` : String(err);
      logger.error({ err, titulo: obra.titulo }, "Erro ao cadastrar obra");
      return { sucesso: false, mensagem, avisos };
    }
  }

  private async esperarModal(texto: string): Promise<void> {
    const page = this.page!;
    await page.waitForSelector(`[role="dialog"]`, { timeout: 30000 });
    await page.waitForTimeout(500);
  }

  private async preencherDadosObra(obra: ObraInput): Promise<void> {
    const page = this.page!;
    logger.info("Preenchendo Dados da obra");

    await this.preencherInput("Título da obra", obra.titulo);

    if (obra.dataCopyright) {
      await this.preencherInput("Data do Copyright", obra.dataCopyright);
    }

    await this.selecionarDropdown("Gênero", DEFAULTS_OBRA.genero);
    await this.selecionarDropdown("Idioma", obra.idioma || DEFAULTS_OBRA.idioma);
    await this.selecionarDropdown("Instrumento + Texto", DEFAULTS_OBRA.instrumento_texto);
    await this.selecionarDropdown("Obra derivada", DEFAULTS_OBRA.obra_derivada);
    await this.selecionarDropdown("Tipo de obra", DEFAULTS_OBRA.tipo_obra);
    await this.selecionarDropdown("Utilizou Inteligência Artificial?", DEFAULTS_OBRA.usou_ia);

    try {
      await page.getByRole("radio", { name: DEFAULTS_OBRA.nacional, exact: true }).first().check();
    } catch {
      try {
        await page.getByLabel(DEFAULTS_OBRA.nacional, { exact: true }).first().click();
      } catch {
        // ignore
      }
    }

    await this.marcarTermosUso();
  }

  private async marcarTermosUso(): Promise<void> {
    const page = this.page!;
    try {
      await page.getByText("Ao submeter estes dados", { exact: false }).first().click();
    } catch {
      // try alternative
    }
    try {
      const dialog = page.locator('[role="dialog"]');
      const checkbox = dialog.locator('input[type="checkbox"]').last();
      await checkbox.check({ force: true });
    } catch {
      // ignore
    }
  }

  private async preencherCorpoObra(obra: ObraInput): Promise<void> {
    const page = this.page!;
    logger.info("Preenchendo Corpo da obra / Titulares");

    for (const titular of obra.titulares) {
      await this.adicionarTitular(titular);
    }
  }

  private async adicionarTitular(titular: Titular): Promise<void> {
    const page = this.page!;

    try {
      await page.getByRole("button", { name: "Adicionar Titular" }).click();
      await page.waitForTimeout(1000);

      const docLimpo = titular.documento.replace(/\D/g, "");
      const classe = titular.ehEditora ? CLASSE_CNPJ : CLASSE_CPF;

      if (docLimpo) {
        const inputDoc = page.getByLabel(titular.ehEditora ? "CNPJ" : "CPF", { exact: false });
        await inputDoc.fill(docLimpo);
        await page.keyboard.press("Tab");
        await page.waitForTimeout(1500);
      } else {
        const inputNome = page.getByLabel("Nome", { exact: false });
        await inputNome.fill(titular.nome);
        await page.keyboard.press("Tab");
        await page.waitForTimeout(1500);
      }

      await this.selecionarDropdown("Classe", classe);
      await this.preencherInput("Percentual", String(titular.participacao));

      if (titular.dataInicio) {
        await this.preencherInput("Data de Início", titular.dataInicio);
      }

      await page.getByRole("button", { name: "Confirmar" }).click();
      await page.waitForTimeout(500);
    } catch (err) {
      logger.warn({ err, titular: titular.nome }, "Erro ao adicionar titular");
    }
  }

  private async enviarArquivos(obra: ObraInput): Promise<void> {
    const page = this.page!;
    logger.info("Enviando arquivos da obra");

    if (!obra.zipPath || !fs.existsSync(obra.zipPath)) {
      logger.warn({ zipPath: obra.zipPath }, "ZIP não encontrado para envio de arquivos");
      return;
    }

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ubc-"));
    try {
      const zip = new AdmZip(obra.zipPath);
      zip.extractAllTo(tempDir, true);

      const audioExts = [".mp3", ".flac", ".ogg", ".wav"];
      const docExts = [".pdf", ".txt", ".doc", ".docx"];

      const allFiles = this.listarArquivos(tempDir);

      const audioFile = allFiles.find(f => audioExts.includes(path.extname(f).toLowerCase()));
      const letraFile = allFiles.find(f =>
        path.basename(f).toLowerCase().includes("letra") &&
        docExts.includes(path.extname(f).toLowerCase())
      );
      const contrato = allFiles.find(f =>
        path.basename(f).toLowerCase().includes("contrato") &&
        docExts.includes(path.extname(f).toLowerCase())
      );

      if (audioFile) {
        await this.uploadArquivo("áudio", audioFile);
      }
      if (letraFile) {
        await this.uploadArquivo("letra", letraFile);
      }
      if (contrato) {
        await this.uploadArquivo("contrato", contrato);
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }

  private listarArquivos(dir: string): string[] {
    const result: string[] = [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        result.push(...this.listarArquivos(fullPath));
      } else {
        result.push(fullPath);
      }
    }
    return result;
  }

  private async uploadArquivo(tipo: string, filePath: string): Promise<void> {
    const page = this.page!;
    try {
      const input = page.locator(`input[type="file"]`).first();
      await input.setInputFiles(filePath);
      await page.waitForTimeout(1000);
      logger.info({ tipo, file: path.basename(filePath) }, "Arquivo enviado");
    } catch (err) {
      logger.warn({ err, tipo }, "Erro ao fazer upload de arquivo");
    }
  }

  private async irParaAba(nomeAba: string): Promise<void> {
    const page = this.page!;
    try {
      await page.getByRole("tab", { name: nomeAba, exact: false }).click();
      await page.waitForTimeout(500);
    } catch {
      try {
        await page.getByText(nomeAba, { exact: false }).first().click();
      } catch {
        // ignore
      }
    }
  }

  private async preencherInput(label: string, valor: string): Promise<void> {
    const page = this.page!;
    try {
      const field = page.getByLabel(label, { exact: false });
      await field.fill(valor);
    } catch {
      try {
        const placeholder = page.getByPlaceholder(label, { exact: false });
        await placeholder.fill(valor);
      } catch {
        logger.warn({ label }, "Não foi possível preencher campo");
      }
    }
  }

  private async selecionarDropdown(label: string, valor: string): Promise<void> {
    const page = this.page!;
    try {
      const select = page.getByLabel(label, { exact: false });
      await select.selectOption({ label: valor });
    } catch {
      try {
        const combobox = page.getByRole("combobox", { name: label, exact: false });
        await combobox.click();
        await page.waitForTimeout(300);
        const semAcentoValor = semAcento(valor);
        const option = page.getByRole("option").filter({ hasText: valor });
        await option.first().click();
      } catch {
        logger.warn({ label, valor }, "Não foi possível selecionar dropdown");
      }
    }
  }
}
