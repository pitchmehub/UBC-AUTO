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

const CLASSE_CPF = "COMPOSITOR/AUTOR";
const CLASSE_CNPJ = "EDITOR";
const UBC_LOGIN_URL = "https://portal.ubc.org.br/";
const TIMEOUT = 30000;

function semAcento(texto: string): string {
  if (!texto) return "";
  return texto.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

export class RoboUBC {
  private headless: boolean;
  private browser: import("playwright").Browser | null = null;
  private context: import("playwright").BrowserContext | null = null;
  page: import("playwright").Page | null = null;
  private logFn: (msg: string) => void;

  constructor(headless: boolean = true, logFn?: (msg: string) => void) {
    this.headless = headless;
    this.logFn = logFn ?? ((msg) => logger.info(msg));
  }

  private log(msg: string) {
    this.logFn(msg);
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
        "--no-zygote",
        "--disable-extensions",
        "--disable-background-networking",
        "--ignore-certificate-errors",
      ],
    });
    await this.novoContexto();
  }

  private async novoContexto(): Promise<void> {
    if (!this.browser) throw new Error("Browser não iniciado");
    this.context = await this.browser.newContext({
      acceptDownloads: true,
      ignoreHTTPSErrors: true,
    });
    this.context.setDefaultTimeout(TIMEOUT);
    this.page = await this.context.newPage();
  }

  async encerrar(): Promise<void> {
    try { await this.context?.close(); } catch { }
    try { await this.browser?.close(); } catch { }
    this.page = null;
    this.context = null;
    this.browser = null;
  }

  private async paginaViva(): Promise<boolean> {
    try {
      if (!this.page) return false;
      await this.page.evaluate(() => true);
      return true;
    } catch {
      return false;
    }
  }

  private async recuperarSessao(usuario: string, senha: string): Promise<void> {
    this.log("Recuperando sessão do navegador...");
    try { await this.context?.close(); } catch { }
    await this.novoContexto();
    await this.login(usuario, senha);
    await this.irParaCadastroWeb();
  }

  async login(usuario: string, senha: string): Promise<void> {
    const page = this.page!;
    this.log(`Abrindo ${UBC_LOGIN_URL}`);
    await page.goto(UBC_LOGIN_URL, { waitUntil: "domcontentloaded", timeout: TIMEOUT });
    await page.waitForSelector("#username", { timeout: TIMEOUT });
    await page.locator("#username").fill(usuario);
    await page.locator("#password").fill(senha);
    try {
      await page.locator("#kc-login").click();
    } catch {
      await page.getByRole("button", { name: "Entrar" }).first().click();
    }
    await page.waitForLoadState("domcontentloaded");
    this.log("Login realizado");
  }

  async irParaCadastroWeb(): Promise<void> {
    const page = this.page!;
    this.log("Navegando para Cadastro Web");
    await page.getByText("Cadastro Web", { exact: false }).first().click();
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1000);
    await page.getByText("Composição (Obra)", { exact: false }).first().click();
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1000);
    this.log("Na página de Cadastro de Obras");
  }

  async cadastrarObra(obra: ObraInput, credencial?: { usuario: string; senha: string }): Promise<ResultadoCadastro> {
    const avisos: string[] = [];

    // Check if page is alive, recover if needed
    if (!(await this.paginaViva())) {
      if (credencial) {
        await this.recuperarSessao(credencial.usuario, credencial.senha);
      } else {
        return { sucesso: false, mensagem: "Página do navegador fechou inesperadamente", avisos };
      }
    }

    const page = this.page!;

    try {
      this.log(`Abrindo formulário para: ${obra.titulo}`);

      // Click "Cadastrar Obra" and wait for dialog
      await page.getByRole("button", { name: "Cadastrar Obra" }).click({ timeout: TIMEOUT });
      await page.waitForSelector('[role="dialog"]', { timeout: TIMEOUT });
      await page.waitForTimeout(800);

      // Aba 1: Dados da obra
      this.log("Preenchendo dados da obra...");
      await this.preencherDadosObra(obra);

      await page.getByRole("button", { name: "Avançar" }).click({ timeout: TIMEOUT });
      await page.waitForTimeout(1000);

      // Aba 2: Corpo / Titulares
      this.log(`Adicionando ${obra.titulares.length} titular(es)...`);
      await this.preencherCorpoObra(obra);

      // Aba 3: Arquivos
      await this.irParaAba("Envio de áudio e documentos");
      this.log("Enviando arquivos...");
      await this.enviarArquivos(obra);

      // Salvar
      this.log("Salvando obra...");
      await page.getByRole("button", { name: "Salvar" }).last().click({ timeout: TIMEOUT });
      await page.waitForLoadState("domcontentloaded");
      await page.waitForTimeout(1500);

      this.log(`✓ Obra '${obra.titulo}' salva`);
      return { sucesso: true, mensagem: "Cadastrada com sucesso", avisos };
    } catch (err: unknown) {
      const isTargetClosed =
        err instanceof Error &&
        (err.message.includes("TargetClosedError") ||
          err.message.includes("Target page, context or browser has been closed") ||
          err.message.includes("Target closed"));

      const mensagem = err instanceof Error
        ? (isTargetClosed
          ? "TargetClosedError: navegador fechou durante o cadastro"
          : `${err.constructor.name}: ${err.message.split("\n")[0]}`)
        : String(err);

      logger.error({ err, titulo: obra.titulo }, "Erro ao cadastrar obra");
      return { sucesso: false, mensagem, avisos };
    }
  }

  private async preencherDadosObra(obra: ObraInput): Promise<void> {
    const page = this.page!;

    await this.preencherInput("Título da obra", obra.titulo);
    if (obra.dataCopyright) {
      await this.preencherInput("Data do Copyright", obra.dataCopyright);
    }

    await this.selecionarDropdown("Gênero", DEFAULTS_OBRA.genero);
    await this.selecionarDropdown("Idioma", obra.idioma || DEFAULTS_OBRA.idioma);
    await this.selecionarDropdown("Instrumento", DEFAULTS_OBRA.instrumento_texto);
    await this.selecionarDropdown("Obra derivada", DEFAULTS_OBRA.obra_derivada);
    await this.selecionarDropdown("Tipo de obra", DEFAULTS_OBRA.tipo_obra);
    await this.selecionarDropdown("Inteligência Artificial", DEFAULTS_OBRA.usou_ia);

    // Nacional radio
    try {
      await page.getByRole("radio", { name: DEFAULTS_OBRA.nacional, exact: true }).first().check({ timeout: 5000 });
    } catch {
      try {
        await page.getByLabel(DEFAULTS_OBRA.nacional, { exact: true }).first().click({ timeout: 5000 });
      } catch { /* ignore */ }
    }

    await this.marcarTermosUso();
  }

  private async marcarTermosUso(): Promise<void> {
    const page = this.page!;
    try {
      await page.getByText("Ao submeter estes dados", { exact: false }).first().click({ timeout: 5000 });
    } catch { /* try next */ }
    try {
      const dialog = page.locator('[role="dialog"]');
      const checkbox = dialog.locator('input[type="checkbox"]').last();
      await checkbox.check({ force: true, timeout: 5000 });
    } catch { /* ignore */ }
  }

  private async preencherCorpoObra(obra: ObraInput): Promise<void> {
    for (const titular of obra.titulares) {
      await this.adicionarTitular(titular);
    }
  }

  private async adicionarTitular(titular: Titular): Promise<void> {
    const page = this.page!;
    try {
      await page.getByRole("button", { name: "Adicionar Titular" }).click({ timeout: TIMEOUT });
      await page.waitForTimeout(1000);

      const docLimpo = titular.documento.replace(/\D/g, "");
      const classe = titular.ehEditora ? CLASSE_CNPJ : CLASSE_CPF;

      if (docLimpo) {
        const labelDoc = titular.ehEditora ? "CNPJ" : "CPF";
        try {
          await page.getByLabel(labelDoc, { exact: false }).fill(docLimpo, { timeout: 5000 });
        } catch {
          await page.getByPlaceholder(labelDoc, { exact: false }).fill(docLimpo, { timeout: 5000 });
        }
        await page.keyboard.press("Tab");
        await page.waitForTimeout(1500);
      } else {
        try {
          await page.getByLabel("Nome", { exact: false }).fill(titular.nome, { timeout: 5000 });
        } catch {
          await page.getByPlaceholder("Nome", { exact: false }).fill(titular.nome, { timeout: 5000 });
        }
        await page.keyboard.press("Tab");
        await page.waitForTimeout(1500);
      }

      await this.selecionarDropdown("Classe", classe);
      await this.preencherInput("Percentual", String(titular.participacao));

      if (titular.dataInicio) {
        await this.preencherInput("Data de Início", titular.dataInicio);
      }

      await page.getByRole("button", { name: "Confirmar" }).click({ timeout: TIMEOUT });
      await page.waitForTimeout(800);
      this.log(`  Titular adicionado: ${titular.nome} (${titular.participacao}%)`);
    } catch (err) {
      logger.warn({ err, titular: titular.nome }, "Erro ao adicionar titular");
    }
  }

  private async enviarArquivos(obra: ObraInput): Promise<void> {
    const page = this.page!;
    if (!obra.zipPath || !fs.existsSync(obra.zipPath)) {
      this.log("  Arquivo ZIP não encontrado, pulando envio de arquivos");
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
        path.basename(f).toLowerCase().includes("letra") && docExts.includes(path.extname(f).toLowerCase())
      );
      const contratoFile = allFiles.find(f =>
        path.basename(f).toLowerCase().includes("contrato") && docExts.includes(path.extname(f).toLowerCase())
      );

      for (const [tipo, arquivo] of [["áudio", audioFile], ["letra", letraFile], ["contrato", contratoFile]] as [string, string | undefined][]) {
        if (arquivo) {
          await this.uploadArquivo(tipo, arquivo);
        }
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }

  private listarArquivos(dir: string): string[] {
    const result: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) result.push(...this.listarArquivos(fullPath));
      else result.push(fullPath);
    }
    return result;
  }

  private async uploadArquivo(tipo: string, filePath: string): Promise<void> {
    const page = this.page!;
    try {
      const input = page.locator(`input[type="file"]`).first();
      await input.setInputFiles(filePath, { timeout: 10000 });
      await page.waitForTimeout(1500);
      this.log(`  Arquivo de ${tipo} enviado: ${path.basename(filePath)}`);
    } catch (err) {
      logger.warn({ err, tipo }, "Erro ao enviar arquivo");
    }
  }

  private async irParaAba(nomeAba: string): Promise<void> {
    const page = this.page!;
    try {
      await page.getByRole("tab", { name: nomeAba, exact: false }).click({ timeout: 5000 });
      await page.waitForTimeout(500);
    } catch {
      try {
        await page.getByText(nomeAba, { exact: false }).first().click({ timeout: 5000 });
      } catch { /* ignore */ }
    }
  }

  private async preencherInput(label: string, valor: string): Promise<void> {
    const page = this.page!;
    try {
      await page.getByLabel(label, { exact: false }).fill(valor, { timeout: 5000 });
    } catch {
      try {
        await page.getByPlaceholder(label, { exact: false }).fill(valor, { timeout: 5000 });
      } catch {
        logger.warn({ label }, "Não foi possível preencher campo");
      }
    }
  }

  private async selecionarDropdown(label: string, valor: string): Promise<void> {
    const page = this.page!;
    try {
      await page.getByLabel(label, { exact: false }).selectOption({ label: valor }, { timeout: 5000 });
    } catch {
      try {
        await page.getByRole("combobox", { name: label, exact: false }).click({ timeout: 5000 });
        await page.waitForTimeout(300);
        await page.getByRole("option").filter({ hasText: valor }).first().click({ timeout: 5000 });
      } catch {
        logger.warn({ label, valor }, "Não foi possível selecionar dropdown");
      }
    }
  }
}
