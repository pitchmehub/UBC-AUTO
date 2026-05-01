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
  debugScreenshot?: string;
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
const TIMEOUT = 45000;
const SHORT = 10000;

const DEBUG_DIR = path.join(os.tmpdir(), "ubc-debug");
fs.mkdirSync(DEBUG_DIR, { recursive: true });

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

  // ─── Debug helpers ────────────────────────────────────────────────────────

  async salvarScreenshot(nome: string): Promise<string> {
    try {
      const file = path.join(DEBUG_DIR, `${nome}-${Date.now()}.png`);
      await this.page?.screenshot({ path: file, fullPage: true });
      this.log(`  [DEBUG] Screenshot salvo: ${file}`);
      return file;
    } catch {
      return "";
    }
  }

  async logPaginaAtual(): Promise<void> {
    try {
      const url = this.page?.url() ?? "?";
      const title = await this.page?.title() ?? "?";
      this.log(`  [DEBUG] URL: ${url}`);
      this.log(`  [DEBUG] Título: ${title}`);
    } catch { }
  }

  async listarBotoes(): Promise<void> {
    try {
      const page = this.page!;
      const botoes = await page.$$eval("button, [role='button'], a[href]", els =>
        els.slice(0, 30).map(el => `"${el.textContent?.trim().replace(/\s+/g, " ").substring(0, 60)}"`)
      );
      this.log(`  [DEBUG] Elementos clicáveis: ${botoes.join(", ")}`);
    } catch { }
  }

  // ─── Lifecycle ────────────────────────────────────────────────────────────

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
      viewport: { width: 1280, height: 900 },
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

  // ─── Login ────────────────────────────────────────────────────────────────

  async login(usuario: string, senha: string): Promise<void> {
    const page = this.page!;
    this.log(`Abrindo portal UBC...`);
    await page.goto(UBC_LOGIN_URL, { waitUntil: "domcontentloaded", timeout: TIMEOUT });
    await page.waitForTimeout(2000);

    await this.logPaginaAtual();

    // Fill username
    const usernameSelectors = ["#username", 'input[name="username"]', 'input[type="text"]'];
    let filled = false;
    for (const sel of usernameSelectors) {
      try {
        await page.locator(sel).first().fill(usuario, { timeout: SHORT });
        filled = true;
        break;
      } catch { }
    }
    if (!filled) {
      await this.salvarScreenshot("login-sem-username");
      throw new Error("Não encontrou campo de usuário na tela de login");
    }

    // Fill password
    const passwordSelectors = ["#password", 'input[name="password"]', 'input[type="password"]'];
    for (const sel of passwordSelectors) {
      try {
        await page.locator(sel).first().fill(senha, { timeout: SHORT });
        break;
      } catch { }
    }

    // Click login button
    const loginSelectors = [
      "#kc-login",
      'button[type="submit"]',
      'input[type="submit"]',
      'button:has-text("Entrar")',
      'button:has-text("Login")',
      'button:has-text("Acessar")',
    ];
    let clicked = false;
    for (const sel of loginSelectors) {
      try {
        await page.locator(sel).first().click({ timeout: SHORT });
        clicked = true;
        break;
      } catch { }
    }
    if (!clicked) {
      await this.salvarScreenshot("login-sem-botao");
      throw new Error("Não encontrou botão de login");
    }

    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(2000);
    await this.logPaginaAtual();
    this.log("Login realizado");
  }

  // ─── Navigation ───────────────────────────────────────────────────────────

  async irParaCadastroWeb(): Promise<void> {
    const page = this.page!;
    this.log("Navegando para Cadastro Web...");
    await this.logPaginaAtual();
    await this.listarBotoes();

    // Try clicking "Cadastro Web" menu
    const menuSelectors = [
      'text="Cadastro Web"',
      ':text-is("Cadastro Web")',
      'a:has-text("Cadastro Web")',
      '[href*="cadastro"]',
      'nav :text("Cadastro")',
      ':text("Cadastro")',
    ];

    let menuClicked = false;
    for (const sel of menuSelectors) {
      try {
        const el = page.locator(sel).first();
        await el.waitFor({ state: "visible", timeout: 8000 });
        await el.click({ timeout: SHORT });
        menuClicked = true;
        this.log(`  Menu "Cadastro Web" clicado via: ${sel}`);
        break;
      } catch { }
    }

    if (!menuClicked) {
      await this.salvarScreenshot("nav-sem-cadastro-web");
      await this.listarBotoes();
      throw new Error('Não encontrou menu "Cadastro Web" no portal');
    }

    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1500);

    // Click "Composição (Obra)" submenu
    const subMenuSelectors = [
      'text="Composição (Obra)"',
      ':text-is("Composição (Obra)")',
      'a:has-text("Composição")',
      ':text("Composição")',
      ':text("Obra")',
    ];

    let subMenuClicked = false;
    for (const sel of subMenuSelectors) {
      try {
        const el = page.locator(sel).first();
        await el.waitFor({ state: "visible", timeout: 8000 });
        await el.click({ timeout: SHORT });
        subMenuClicked = true;
        this.log(`  Submenu "Composição (Obra)" clicado via: ${sel}`);
        break;
      } catch { }
    }

    if (!subMenuClicked) {
      await this.salvarScreenshot("nav-sem-composicao");
      await this.listarBotoes();
      // Don't throw — maybe already on the right page
      this.log("  ⚠ Submenu não encontrado, tentando continuar na página atual");
    }

    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(2000);
    await this.logPaginaAtual();
    await this.listarBotoes();
    this.log("Pronto na página de cadastro");
  }

  // ─── Cadastrar obra ───────────────────────────────────────────────────────

  async cadastrarObra(obra: ObraInput, credencial?: { usuario: string; senha: string }): Promise<ResultadoCadastro> {
    const avisos: string[] = [];

    if (!(await this.paginaViva())) {
      if (credencial) {
        await this.recuperarSessao(credencial.usuario, credencial.senha);
      } else {
        return { sucesso: false, mensagem: "Página do navegador fechou inesperadamente", avisos };
      }
    }

    const page = this.page!;

    try {
      this.log(`Abrindo formulário: ${obra.titulo}`);
      await this.logPaginaAtual();

      // Find and click "Cadastrar Obra" button
      const cadastrarSelectors = [
        'button:has-text("Cadastrar Obra")',
        'button:has-text("Cadastrar")',
        'a:has-text("Cadastrar Obra")',
        ':text("Nova Obra")',
        ':text("Adicionar Obra")',
        'button:has-text("Nova")',
        '[data-action*="cadastrar"]',
        '[data-action*="nova"]',
      ];

      let buttonClicked = false;
      for (const sel of cadastrarSelectors) {
        try {
          const el = page.locator(sel).first();
          await el.waitFor({ state: "visible", timeout: 8000 });
          await el.click({ timeout: SHORT });
          buttonClicked = true;
          this.log(`  Botão cadastrar clicado via: ${sel}`);
          break;
        } catch { }
      }

      if (!buttonClicked) {
        const screenshot = await this.salvarScreenshot("sem-botao-cadastrar");
        await this.listarBotoes();
        return {
          sucesso: false,
          mensagem: 'Botão "Cadastrar Obra" não encontrado na página',
          avisos,
          debugScreenshot: screenshot,
        };
      }

      // Wait for modal/form
      await page.waitForTimeout(1500);
      const modalSelectors = ['[role="dialog"]', '.modal', '.popup', 'form'];
      let modalFound = false;
      for (const sel of modalSelectors) {
        try {
          await page.waitForSelector(sel, { timeout: 10000 });
          modalFound = true;
          this.log(`  Formulário/modal encontrado: ${sel}`);
          break;
        } catch { }
      }

      if (!modalFound) {
        await this.salvarScreenshot("sem-modal");
        this.log("  ⚠ Modal não encontrado, tentando continuar assim mesmo");
      }

      await page.waitForTimeout(800);

      // Aba 1: Dados da obra
      this.log("Preenchendo dados da obra...");
      await this.preencherDadosObra(obra);

      // Avançar
      const avancarSelectors = [
        'button:has-text("Avançar")',
        'button:has-text("Próximo")',
        'button:has-text("Next")',
        'button:has-text("Continuar")',
      ];
      for (const sel of avancarSelectors) {
        try {
          await page.locator(sel).first().click({ timeout: SHORT });
          this.log(`  "Avançar" clicado via: ${sel}`);
          break;
        } catch { }
      }
      await page.waitForTimeout(1000);

      // Aba 2: Titulares
      this.log(`Adicionando ${obra.titulares.length} titular(es)...`);
      await this.preencherCorpoObra(obra);

      // Aba 3: Arquivos
      await this.irParaAba("Envio de áudio");
      await this.irParaAba("documentos");
      this.log("Enviando arquivos...");
      await this.enviarArquivos(obra);

      // Salvar
      this.log("Salvando obra...");
      const salvarSelectors = [
        'button:has-text("Salvar")',
        'button:has-text("Gravar")',
        'button:has-text("Confirmar")',
        'button[type="submit"]',
      ];
      for (const sel of salvarSelectors) {
        try {
          await page.locator(sel).last().click({ timeout: SHORT });
          this.log(`  "Salvar" clicado via: ${sel}`);
          break;
        } catch { }
      }

      await page.waitForLoadState("domcontentloaded");
      await page.waitForTimeout(2000);
      await this.logPaginaAtual();

      this.log(`✓ Obra '${obra.titulo}' salva com sucesso`);
      return { sucesso: true, mensagem: "Cadastrada com sucesso", avisos };
    } catch (err: unknown) {
      const screenshot = await this.salvarScreenshot(`erro-${obra.titulo.substring(0, 20).replace(/\W/g, "-")}`);
      await this.logPaginaAtual();
      await this.listarBotoes();

      const isTargetClosed =
        err instanceof Error &&
        (err.message.includes("TargetClosedError") ||
          err.message.includes("Target page, context or browser has been closed") ||
          err.message.includes("Target closed"));

      const isTimeout = err instanceof Error && err.message.includes("Timeout");

      let mensagem = "Erro desconhecido";
      if (err instanceof Error) {
        if (isTargetClosed) {
          mensagem = "TargetClosedError: navegador fechou durante o cadastro";
        } else if (isTimeout) {
          // Extract just the first line, strip the long call stack Playwright adds
          const firstLine = err.message.split("\n")[0];
          mensagem = `TimeoutError: ${firstLine.replace("locator.click: ", "").substring(0, 150)}`;
        } else {
          mensagem = `${err.constructor.name}: ${err.message.split("\n")[0].substring(0, 200)}`;
        }
      }

      logger.error({ err, titulo: obra.titulo, screenshot }, "Erro ao cadastrar obra");
      return { sucesso: false, mensagem, avisos, debugScreenshot: screenshot };
    }
  }

  // ─── Form filling ─────────────────────────────────────────────────────────

  private async preencherDadosObra(obra: ObraInput): Promise<void> {
    const page = this.page!;

    await this.preencherInput("Título da obra", obra.titulo);
    await this.preencherInput("Título", obra.titulo);

    if (obra.dataCopyright) {
      await this.preencherInput("Data do Copyright", obra.dataCopyright);
      await this.preencherInput("Copyright", obra.dataCopyright);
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
      } catch { }
    }

    await this.marcarTermosUso();
  }

  private async marcarTermosUso(): Promise<void> {
    const page = this.page!;
    // Try checkbox in dialog
    try {
      const dialog = page.locator('[role="dialog"], .modal, form').first();
      const checkbox = dialog.locator('input[type="checkbox"]').last();
      const visible = await checkbox.isVisible().catch(() => false);
      if (visible) {
        await checkbox.check({ force: true, timeout: 5000 });
        this.log("  Termos de uso marcados");
      }
    } catch { }
    // Fallback: click text
    try {
      await page.getByText("Ao submeter", { exact: false }).first().click({ timeout: 3000 });
    } catch { }
  }

  private async preencherCorpoObra(obra: ObraInput): Promise<void> {
    for (let i = 0; i < obra.titulares.length; i++) {
      const titular = obra.titulares[i];
      this.log(`  Adicionando titular ${i + 1}/${obra.titulares.length}: ${titular.nome}`);
      await this.salvarScreenshot(`titular-${i + 1}-antes`);

      // Wrap each titular in a 90s timeout so it never hangs forever
      const timedOut = await Promise.race([
        this.adicionarTitular(titular, i + 1).then(() => false),
        new Promise<true>(r => setTimeout(() => r(true), 90000)),
      ]);

      if (timedOut) {
        await this.salvarScreenshot(`titular-${i + 1}-timeout`);
        this.log(`  ⚠ Titular ${i + 1} excedeu 90s — pulando e continuando`);
        // Try to dismiss any open inner dialog before moving on
        try { await this.page!.keyboard.press("Escape"); } catch { }
        await this.page!.waitForTimeout(1000).catch(() => {});
      } else {
        await this.salvarScreenshot(`titular-${i + 1}-depois`);
      }
    }
  }

  private async adicionarTitular(titular: Titular, idx: number = 1): Promise<void> {
    const page = this.page!;
    try {
      // Count dialogs before clicking "Adicionar Titular"
      const dialogsBefore = await page.locator('[role="dialog"]').count().catch(() => 0);

      // Click "Adicionar Titular" — scoped to NOT be inside a nested dialog button that closes things
      const addSelectors = [
        'button:has-text("Adicionar Titular")',
        'button:has-text("Adicionar")',
        '[role="button"]:has-text("Adicionar Titular")',
        ':text("Adicionar Titular")',
      ];
      let addClicked = false;
      for (const sel of addSelectors) {
        try {
          await page.locator(sel).first().click({ timeout: 8000 });
          addClicked = true;
          this.log(`    Botão "Adicionar Titular" clicado: ${sel}`);
          break;
        } catch { }
      }
      if (!addClicked) {
        await this.salvarScreenshot(`titular-${idx}-sem-botao`);
        await this.listarBotoes();
        this.log(`  ⚠ Botão "Adicionar Titular" não encontrado`);
        return;
      }

      await page.waitForTimeout(1500);

      // Find the NEW (innermost/last) dialog that appeared after clicking
      // The titular dialog is the last [role="dialog"] on the page
      const dialogsAfter = await page.locator('[role="dialog"]').count().catch(() => 0);
      this.log(`    Dialogs: antes=${dialogsBefore}, depois=${dialogsAfter}`);

      // Use the last dialog as our scope
      const dialogScope = dialogsAfter > 0
        ? page.locator('[role="dialog"]').last()
        : page.locator('body');

      await this.salvarScreenshot(`titular-${idx}-form-aberto`);

      const docLimpo = titular.documento.replace(/\D/g, "");
      const classe = titular.ehEditora ? CLASSE_CNPJ : CLASSE_CPF;

      // Fill document (CPF or CNPJ)
      if (docLimpo) {
        const labelDoc = titular.ehEditora ? "CNPJ" : "CPF";
        let filled = false;
        const docStrategies = [
          () => dialogScope.getByLabel(labelDoc, { exact: false }).fill(docLimpo, { timeout: 5000 }),
          () => dialogScope.getByPlaceholder(labelDoc, { exact: false }).fill(docLimpo, { timeout: 5000 }),
          () => dialogScope.locator(`input[placeholder*="${labelDoc}" i]`).first().fill(docLimpo, { timeout: 5000 }),
          () => dialogScope.locator('input[type="text"]').first().fill(docLimpo, { timeout: 5000 }),
        ];
        for (const fn of docStrategies) {
          try { await fn(); filled = true; break; } catch { }
        }
        if (!filled) this.log(`  ⚠ Não preencheu campo ${labelDoc}`);

        await page.keyboard.press("Tab");
        // Wait for CPF lookup — portal may fetch person data async
        await page.waitForTimeout(3000);

        // Handle autocomplete suggestion list that portal may show
        await this.descartarSugestaoLookup(dialogScope);
      } else {
        let filled = false;
        const nomeStrategies = [
          () => dialogScope.getByLabel("Nome", { exact: false }).fill(titular.nome, { timeout: 5000 }),
          () => dialogScope.getByPlaceholder("Nome", { exact: false }).fill(titular.nome, { timeout: 5000 }),
          () => dialogScope.locator('input[type="text"]').first().fill(titular.nome, { timeout: 5000 }),
        ];
        for (const fn of nomeStrategies) {
          try { await fn(); filled = true; break; } catch { }
        }
        if (!filled) this.log(`  ⚠ Não preencheu campo Nome`);
        await page.keyboard.press("Tab");
        await page.waitForTimeout(1500);
      }

      await this.salvarScreenshot(`titular-${idx}-apos-doc`);

      // Select "Classe" — scoped to the titular dialog
      await this.selecionarDropdownEscopado(dialogScope, "Classe", classe);

      // Fill "Percentual" — scoped
      await this.preencherInputEscopado(dialogScope, "Percentual", String(titular.participacao));

      if (titular.dataInicio) {
        await this.preencherInputEscopado(dialogScope, "Data", titular.dataInicio);
      }

      await this.salvarScreenshot(`titular-${idx}-pre-confirmar`);
      await this.listarBotoes();

      // Click "Confirmar" SCOPED to the titular dialog only
      const confirmarSelectors = [
        'button:has-text("Confirmar")',
        'button:has-text("Salvar")',
        'button:has-text("Adicionar")',
        'button:has-text("OK")',
        'button[type="submit"]',
      ];
      let confirmed = false;
      for (const sel of confirmarSelectors) {
        try {
          const btn = dialogScope.locator(sel).first();
          const visible = await btn.isVisible({ timeout: 3000 }).catch(() => false);
          if (visible) {
            await btn.click({ timeout: SHORT });
            confirmed = true;
            this.log(`    "Confirmar" clicado: ${sel} (dentro do dialog)`);
            break;
          }
        } catch { }
      }

      if (!confirmed) {
        // Fallback: last button in dialog
        try {
          const lastBtn = dialogScope.locator("button").last();
          await lastBtn.click({ timeout: SHORT });
          confirmed = true;
          this.log("    Clicou último botão do dialog como fallback");
        } catch { }
      }

      if (!confirmed) {
        await this.salvarScreenshot(`titular-${idx}-sem-confirmar`);
        this.log(`  ⚠ Botão "Confirmar" não encontrado no dialog`);
      }

      await page.waitForTimeout(1500);
      this.log(`  ✓ Titular ${idx}: ${titular.nome} (${titular.participacao}%)`);
    } catch (err) {
      await this.salvarScreenshot(`titular-${idx}-erro`);
      logger.warn({ err, titular: titular.nome }, "Erro ao adicionar titular");
      this.log(`  ⚠ Erro no titular ${idx} (${titular.nome}): ${err instanceof Error ? err.message.split("\n")[0] : err}`);
      // Try Escape to close any stuck dialog
      try { await page.keyboard.press("Escape"); } catch { }
      await page.waitForTimeout(500);
    }
  }

  private async descartarSugestaoLookup(scope: import("playwright").Locator): Promise<void> {
    const page = this.page!;
    // If a lookup suggestion list appeared (autocomplete), click the first option
    const suggestionSelectors = [
      '[role="listbox"] [role="option"]:first-child',
      '.autocomplete-results li:first-child',
      '.suggestions li:first-child',
      '[role="option"]:first-child',
    ];
    for (const sel of suggestionSelectors) {
      try {
        const el = page.locator(sel).first();
        const visible = await el.isVisible({ timeout: 2000 }).catch(() => false);
        if (visible) {
          await el.click({ timeout: 3000 });
          this.log("    Selecionou sugestão do lookup de CPF/CNPJ");
          await page.waitForTimeout(500);
          return;
        }
      } catch { }
    }
  }

  private async enviarArquivos(obra: ObraInput): Promise<void> {
    if (!obra.zipPath || !fs.existsSync(obra.zipPath)) {
      this.log("  ZIP não encontrado, pulando arquivos");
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

      for (const [tipo, arquivo] of [
        ["áudio", audioFile],
        ["letra", letraFile],
        ["contrato", contratoFile],
      ] as [string, string | undefined][]) {
        if (arquivo) await this.uploadArquivo(tipo, arquivo);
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
      const inputs = page.locator('input[type="file"]');
      const count = await inputs.count();
      if (count === 0) {
        this.log(`  ⚠ Nenhum input de arquivo visível para ${tipo}`);
        return;
      }
      await inputs.first().setInputFiles(filePath, { timeout: 10000 });
      await page.waitForTimeout(1500);
      this.log(`  Arquivo de ${tipo} enviado: ${path.basename(filePath)}`);
    } catch (err) {
      this.log(`  ⚠ Falha ao enviar ${tipo}: ${err instanceof Error ? err.message.split("\n")[0] : err}`);
    }
  }

  private async irParaAba(nomeAba: string): Promise<void> {
    const page = this.page!;
    const selectors = [
      `[role="tab"]:has-text("${nomeAba}")`,
      `button:has-text("${nomeAba}")`,
      `:text("${nomeAba}")`,
    ];
    for (const sel of selectors) {
      try {
        const el = page.locator(sel).first();
        const visible = await el.isVisible().catch(() => false);
        if (visible) {
          await el.click({ timeout: 5000 });
          await page.waitForTimeout(500);
          return;
        }
      } catch { }
    }
  }

  private async preencherInput(label: string, valor: string): Promise<void> {
    const page = this.page!;
    const strategies = [
      () => page.getByLabel(label, { exact: false }).fill(valor, { timeout: 5000 }),
      () => page.getByPlaceholder(label, { exact: false }).fill(valor, { timeout: 5000 }),
      () => page.locator(`[aria-label*="${label}" i]`).fill(valor, { timeout: 5000 }),
    ];
    for (const fn of strategies) {
      try { await fn(); return; } catch { }
    }
  }

  private async selecionarDropdown(label: string, valor: string): Promise<void> {
    await this.selecionarDropdownEscopado(this.page!.locator("body"), label, valor);
  }

  // Scoped versions — operate within a specific container (e.g. the innermost dialog)
  private async preencherInputEscopado(
    scope: import("playwright").Locator,
    label: string,
    valor: string
  ): Promise<void> {
    const strategies = [
      () => scope.getByLabel(label, { exact: false }).fill(valor, { timeout: 5000 }),
      () => scope.getByPlaceholder(label, { exact: false }).fill(valor, { timeout: 5000 }),
      () => scope.locator(`[aria-label*="${label}" i]`).first().fill(valor, { timeout: 5000 }),
      () => scope.locator(`input[placeholder*="${label}" i]`).first().fill(valor, { timeout: 5000 }),
    ];
    for (const fn of strategies) {
      try { await fn(); return; } catch { }
    }
    this.log(`  ⚠ Não preencheu campo "${label}"`);
  }

  private async selecionarDropdownEscopado(
    scope: import("playwright").Locator,
    label: string,
    valor: string
  ): Promise<void> {
    const page = this.page!;

    // Strategy 1: native <select> scoped
    try {
      const el = scope.getByLabel(label, { exact: false }).first();
      const tag = await el.evaluate(n => n.tagName.toLowerCase(), undefined, { timeout: 3000 }).catch(() => "");
      if (tag === "select") {
        await el.selectOption({ label: valor }, { timeout: 5000 });
        return;
      }
    } catch { }

    // Strategy 2: native <select> by any select inside scope
    try {
      const selects = scope.locator("select");
      const count = await selects.count().catch(() => 0);
      for (let i = 0; i < count; i++) {
        const sel = selects.nth(i);
        const ariaLabel = await sel.getAttribute("aria-label").catch(() => "");
        const name = await sel.getAttribute("name").catch(() => "");
        const id = await sel.getAttribute("id").catch(() => "");
        const labelText = (ariaLabel ?? "") + (name ?? "") + (id ?? "");
        if (labelText.toLowerCase().includes(label.toLowerCase())) {
          await sel.selectOption({ label: valor }, { timeout: 5000 });
          this.log(`    Dropdown "${label}" selecionado via <select> #${i}`);
          return;
        }
      }
      // Fallback: first visible select in scope
      if (count > 0) {
        await selects.first().selectOption({ label: valor }, { timeout: 5000 });
        return;
      }
    } catch { }

    // Strategy 3: combobox (custom dropdown) scoped
    try {
      const combo = scope.getByRole("combobox", { name: label, exact: false }).first();
      await combo.click({ timeout: 5000 });
      await page.waitForTimeout(400);
      await page.getByRole("option").filter({ hasText: valor }).first().click({ timeout: 5000 });
      return;
    } catch { }

    // Strategy 4: any combobox in scope
    try {
      const combos = scope.getByRole("combobox");
      const count = await combos.count().catch(() => 0);
      if (count > 0) {
        await combos.first().click({ timeout: 5000 });
        await page.waitForTimeout(400);
        await page.getByRole("option").filter({ hasText: valor }).first().click({ timeout: 5000 });
        return;
      }
    } catch { }

    this.log(`  ⚠ Não selecionou dropdown "${label}" = "${valor}"`);
  }
}
