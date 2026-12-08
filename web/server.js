const express = require('express');
const fs = require('fs');
const path = require('path');
const BibleScraper = require('../lib');

const app = express();
const PORT = 3000;

// Caminho para a pasta "processed"
const processedPath = path.join(__dirname, 'processed');

app.use(express.json());

// Servir arquivos estáticos (HTML, CSS, JS)
app.use(express.static(__dirname));

// Estado atual do scraping em andamento
const scrapeState = {
    running: false,
    cancelled: false,
    versionName: null,
    translationId: null,
    currentBook: null,
    currentChapter: null,
    completedChapters: 0,
    totalChapters: 0,
    skippedChapters: 0,
    errorCount: 0,
    lastMessage: '',
    finishedAt: null,
};

function sanitizeFolderName(name) {
    return String(name || 'UNKNOWN').replace(/[<>:"/\\|?*]+/g, '_').trim();
}

function resolveTranslation(versionName, translationId) {
    return BibleScraper.findTranslation(versionName, translationId);
}

async function scrapAll(versionName, startAt = 0, explicitTranslationId = null) {
    const translationId = explicitTranslationId || BibleScraper.TRANSLATIONS[versionName];
    const folderName = sanitizeFolderName(versionName);
    const version = new BibleScraper(translationId);

    // Garante que a pasta de cache usada por lib/index.js exista
    const cacheDir = path.join(process.cwd(), 'cache');
    if (!fs.existsSync(cacheDir)) {
        fs.mkdirSync(cacheDir, { recursive: true });
    }

    const pathProcessed = path.join(processedPath, folderName);
    if (!fs.existsSync(pathProcessed)) {
        fs.mkdirSync(pathProcessed, { recursive: true });
    }

    const bookKeys = Object.keys(BibleScraper.BOOKSWITHCODES);
    const chapterCountKeys = Object.keys(BibleScraper.BOOKSCHAPTERCOUNT);

    let totalChapters = 0;
    for (let i = startAt; i < 66; i++) {
        totalChapters += BibleScraper.BOOKSCHAPTERCOUNT[chapterCountKeys[i]];
    }

    Object.assign(scrapeState, {
        running: true,
        cancelled: false,
        versionName,
        translationId,
        currentBook: null,
        currentChapter: null,
        completedChapters: 0,
        totalChapters,
        skippedChapters: 0,
        errorCount: 0,
        lastMessage: `Iniciando scrape da versão ${versionName}...`,
        finishedAt: null,
    });

    let lastJson = '';

    try {
        for (let index = startAt; index < 66; index++) {
            if (scrapeState.cancelled) break;

            const bookKey = bookKeys[index];
            const bookCode = BibleScraper.BOOKSWITHCODES[bookKey];
            const numberChapters = BibleScraper.BOOKSCHAPTERCOUNT[chapterCountKeys[index]];

            for (let chapter = 1; chapter <= numberChapters; chapter++) {
                if (scrapeState.cancelled) break;

                scrapeState.currentBook = bookCode;
                scrapeState.currentChapter = chapter;

                try {
                    const fileName = path.join(pathProcessed, `${bookCode}.${chapter}.json`);

                    if (fs.existsSync(fileName)) {
                        scrapeState.skippedChapters++;
                        scrapeState.completedChapters++;
                        scrapeState.lastMessage = `${bookCode}.${chapter} já existe (pulado).`;
                        continue;
                    }

                    scrapeState.lastMessage = `Baixando ${bookCode}.${chapter}...`;
                    const result = await version.chapterFormated(`${bookCode}.${chapter}`);
                    const json = JSON.stringify(result);

                    if (!result.verses || result.verses.length === 0) {
                        scrapeState.completedChapters++;
                        scrapeState.lastMessage = `${bookCode}.${chapter} não encontrado.`;
                        console.log(`Book: ${bookCode} Chapter: ${chapter} not found`);
                        continue;
                    }

                    lastJson = json;
                    fs.writeFileSync(fileName, json);
                    scrapeState.completedChapters++;
                    scrapeState.lastMessage = `Salvo: ${bookCode}.${chapter}.json`;
                    console.log(`Saved: ${bookCode}.${chapter}.json`);
                } catch (error) {
                    scrapeState.errorCount++;
                    scrapeState.completedChapters++;
                    scrapeState.lastMessage = `Erro em ${bookCode}.${chapter}: ${error.message}`;
                    console.error(`Error processing ${bookCode}.${chapter}:`, error.message);
                }
            }
        }

        if (lastJson) {
            const parsedResult = JSON.parse(lastJson);
            const text = `This folder contains the processed files for the ${versionName} version.\n\n${parsedResult.publisher}\n\n${parsedResult.versionTitle}\n\n${JSON.stringify(parsedResult.language)}`;
            fs.writeFileSync(path.join(pathProcessed, 'README.txt'), text);
        }

        scrapeState.lastMessage = scrapeState.cancelled
            ? `Scrape de ${versionName} interrompido pelo usuário.`
            : `Scrape de ${versionName} concluído com sucesso!`;
        console.log(scrapeState.lastMessage);
    } finally {
        scrapeState.running = false;
        scrapeState.finishedAt = new Date().toISOString();
    }
}

// Endpoint para listar todos os idiomas e suas versões de lib/translations.js
app.get('/languages', (req, res) => {
    res.json(BibleScraper.LANGUAGES);
});

// Endpoint para listar todas as versões disponíveis ordenadas por linguagem
app.get('/translations', (req, res) => {
    res.json(BibleScraper.TRANSLATIONS_LIST);
});

// Endpoint para listar os livros e quantidade de capítulos
app.get('/books', (req, res) => {
    const bookKeys = Object.keys(BibleScraper.BOOKSWITHCODES);
    const chapterCountKeys = Object.keys(BibleScraper.BOOKSCHAPTERCOUNT);
    const books = bookKeys.map((name, index) => ({
        name,
        code: BibleScraper.BOOKSWITHCODES[name],
        chapters: BibleScraper.BOOKSCHAPTERCOUNT[chapterCountKeys[index]],
    }));
    res.json(books);
});

// Endpoint para fazer o scrape de um único capítulo (para testes)
app.post('/scrape/chapter', async (req, res) => {
    const { versionName, translationId: reqTranslationId, bookCode, chapter } = req.body || {};
    console.log('/scrape/chapter', { versionName, translationId: reqTranslationId, bookCode, chapter })

    const resolved = resolveTranslation(versionName, reqTranslationId);
    if (!resolved) {
        return res.status(400).json({ error: 'Versão da Bíblia inválida.' });
    }

    const bookKeys = Object.keys(BibleScraper.BOOKSWITHCODES);
    const chapterCountKeys = Object.keys(BibleScraper.BOOKSCHAPTERCOUNT);
    const bookIndex = bookKeys.findIndex(k => BibleScraper.BOOKSWITHCODES[k] === bookCode);

    if (bookIndex === -1) {
        return res.status(400).json({ error: 'Livro inválido.' });
    }

    const maxChapters = BibleScraper.BOOKSCHAPTERCOUNT[chapterCountKeys[bookIndex]];
    const chapterNum = Number(chapter);
    if (!Number.isInteger(chapterNum) || chapterNum < 1 || chapterNum > maxChapters) {
        return res.status(400).json({ error: `Capítulo inválido. Informe um número entre 1 e ${maxChapters}.` });
    }

    try {
        const translationId = resolved.translationId;
        const folderName = sanitizeFolderName(resolved.versionName);
        const version = new BibleScraper(translationId);

        const cacheDir = path.join(process.cwd(), 'cache');
        if (!fs.existsSync(cacheDir)) {
            fs.mkdirSync(cacheDir, { recursive: true });
        }

        const pathProcessed = path.join(processedPath, folderName);
        if (!fs.existsSync(pathProcessed)) {
            fs.mkdirSync(pathProcessed, { recursive: true });
        }

        const ref = `${bookCode}.${chapterNum}`;
        const result = await version.chapterFormated(ref);

        if (!result.verses || result.verses.length === 0) {
            return res.status(404).json({ error: `Capítulo ${ref} não encontrado na versão ${resolved.versionName}.` });
        }

        const fileName = `${ref}.json`;
        fs.writeFileSync(path.join(pathProcessed, fileName), JSON.stringify(result));
        console.log(`Saved (single chapter): ${folderName}/${fileName}`);

        res.json({
            message: `Capítulo ${ref} (${resolved.versionName}) salvo com sucesso!`,
            folderName,
            fileName,
        });
    } catch (error) {
        console.error(`Error scraping ${bookCode}.${chapterNum}:`, error.message);
        res.status(500).json({ error: `Erro ao processar ${bookCode}.${chapterNum}: ${error.message}` });
    }
});

// Endpoint para iniciar o scrape de toda a Bíblia
app.post('/scrape', (req, res) => {
    const { versionName, translationId: reqTranslationId, startAt = 0 } = req.body || {};

    if (scrapeState.running) {
        return res.status(409).json({
            error: `Já existe um scrape em andamento (${scrapeState.versionName}).`,
            status: scrapeState,
        });
    }

    const resolved = resolveTranslation(versionName, reqTranslationId);
    if (!resolved) {
        return res.status(400).json({ error: 'Versão da Bíblia inválida.' });
    }

    const startIndex = Number.isInteger(Number(startAt)) && Number(startAt) >= 0 && Number(startAt) < 66
        ? Number(startAt)
        : 0;

    // Executa em segundo plano
    scrapAll(resolved.versionName, startIndex, resolved.translationId).catch(err => {
        console.error('Erro inesperado no scrape:', err);
        scrapeState.running = false;
        scrapeState.lastMessage = `Erro inesperado: ${err.message}`;
    });

    res.status(202).json({
        message: `Scrape da versão ${versionName} iniciado.`,
        status: scrapeState,
    });
});

// Endpoint para consultar o progresso do scrape
app.get('/scrape/status', (req, res) => {
    res.json(scrapeState);
});

// Endpoint para cancelar o scrape em andamento
app.post('/scrape/stop', (req, res) => {
    if (!scrapeState.running) {
        return res.status(400).json({ error: 'Nenhum scrape em andamento.' });
    }
    scrapeState.cancelled = true;
    scrapeState.lastMessage = 'Cancelando após o capítulo atual...';
    res.json({ message: 'Cancelamento solicitado.', status: scrapeState });
});

// Endpoint para listar as pastas dentro de "processed"
app.get('/folders', (req, res) => {
    if (!fs.existsSync(processedPath)) {
        return res.json([]);
    }
    fs.readdir(processedPath, { withFileTypes: true }, (err, entries) => {
        if (err) {
            return res.status(500).json({ error: 'Erro ao ler a pasta' });
        }
        const folders = entries
            .filter(entry => entry.isDirectory())
            .map(folder => folder.name);
        res.json(folders);
    });
});

// Endpoint para listar os arquivos dentro de uma pasta específica
app.get('/files/:folderName', (req, res) => {
    const folderPath = path.join(processedPath, req.params.folderName);
    fs.readdir(folderPath, (err, files) => {
        if (err) {
            return res.status(500).json({ error: 'Erro ao ler os arquivos da pasta' });
        }
        const jsonFiles = files.filter(file => file.endsWith('.json'));
        res.json(jsonFiles);
    });
});

// Endpoint para carregar o conteúdo de um capítulo
app.get('/chapter/:folderName/:fileName', (req, res) => {
    const filePath = path.join(processedPath, req.params.folderName, req.params.fileName);
    fs.readFile(filePath, 'utf8', (err, data) => {
        if (err) {
            return res.status(500).json({ error: 'Erro ao ler o arquivo' });
        }
        res.json(JSON.parse(data));
    });
});

// Iniciar o servidor
app.listen(PORT, () => {
    console.log(`Servidor rodando em http://localhost:${PORT}`);
});