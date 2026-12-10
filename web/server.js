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

function extractNumericChapterList(book) {
    const chapters = (book.chapters || [])
        .filter(c => c.canonical !== false && /^\d+$/.test(String(c.human || '')))
        .map(c => parseInt(c.human, 10));
    if (chapters.length > 0) return chapters;
    return (book.chapters || [])
        .map(c => {
            const m = String(c.usfm || '').match(/\.(\d+)$/);
            return m ? parseInt(m[1], 10) : null;
        })
        .filter(n => Number.isInteger(n));
}

async function scrapAll(versionName, startAt = 0, explicitTranslationId = null, options = {}) {
    const { includeDeuterocanonical = false, deuterocanonicalOnly = false } = options;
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

    // Monta a fila de capítulos a processar
    const chapterQueue = [];
    if (!deuterocanonicalOnly) {
        for (let index = startAt; index < 66; index++) {
            const bookKey = bookKeys[index];
            const bookCode = BibleScraper.BOOKSWITHCODES[bookKey];
            const numberChapters = BibleScraper.BOOKSCHAPTERCOUNT[chapterCountKeys[index]];
            for (let chapter = 1; chapter <= numberChapters; chapter++) {
                chapterQueue.push({ bookCode, chapter });
            }
        }
    }

    if (includeDeuterocanonical || deuterocanonicalOnly) {
        const booksByUsfm = await version.getVersionBooks();
        const nonCanonicalSet = new Set(Object.values(BibleScraper.BOOKSWITHCODES_NON_CANONICAL || {}));
        const deuteroBooks = Object.values(booksByUsfm).filter(
            b => (b.canon && b.canon !== 'ot' && b.canon !== 'nt') || nonCanonicalSet.has(b.usfm)
        );
        for (const book of deuteroBooks) {
            const chapters = extractNumericChapterList(book);
            for (const chapter of chapters) {
                chapterQueue.push({ bookCode: book.usfm, chapter });
            }
        }
    }

    Object.assign(scrapeState, {
        running: true,
        cancelled: false,
        versionName,
        translationId,
        currentBook: null,
        currentChapter: null,
        completedChapters: 0,
        totalChapters: chapterQueue.length,
        skippedChapters: 0,
        errorCount: 0,
        lastMessage: `Iniciando scrape da versão ${versionName}...`,
        finishedAt: null,
    });

    let lastJson = '';

    try {
        for (const { bookCode, chapter } of chapterQueue) {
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

// Endpoint para listar os livros canônicos e quantidade de capítulos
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

// Endpoint para listar os livros não-canônicos / deuterocanônicos conhecidos (USFM)
app.get('/books/non-canonical', (req, res) => {
    const nonCanonicalMap = BibleScraper.BOOKSWITHCODES_NON_CANONICAL || {};
    const books = Object.entries(nonCanonicalMap).map(([name, code]) => ({
        name,
        code,
    }));
    res.json(books);
});

// Endpoint para inspecionar quais livros (canônicos e deuterocanônicos) existem em uma versão específica
app.get('/version/:translationId/books', async (req, res) => {
    const translationId = Number(req.params.translationId);
    if (!Number.isInteger(translationId) || translationId <= 0) {
        return res.status(400).json({ error: 'ID de versão inválido.' });
    }

    try {
        const scraper = new BibleScraper(translationId);
        const booksByUsfm = await scraper.getVersionBooks();
        const nonCanonicalSet = new Set(Object.values(BibleScraper.BOOKSWITHCODES_NON_CANONICAL || {}));

        const allBooks = Object.values(booksByUsfm).map(book => {
            const chapterNumbers = extractNumericChapterList(book);
            const isDeuterocanonical = (book.canon && book.canon !== 'ot' && book.canon !== 'nt') || nonCanonicalSet.has(book.usfm);
            return {
                code: book.usfm,
                name: book.human || book.usfm,
                abbreviation: book.abbreviation || book.usfm,
                canon: book.canon || (isDeuterocanonical ? 'ap' : 'ot'),
                chapters: chapterNumbers.length || (book.chapters || []).length,
                chapterNumbers,
                isDeuterocanonical,
            };
        });

        const canonical = allBooks.filter(b => !b.isDeuterocanonical);
        const deuterocanonical = allBooks.filter(b => b.isDeuterocanonical);

        res.json({
            translationId,
            totalBooks: allBooks.length,
            hasDeuterocanonical: deuterocanonical.length > 0,
            canonical,
            deuterocanonical,
        });
    } catch (error) {
        res.status(500).json({ error: `Erro ao consultar livros da versão ${translationId}: ${error.message}` });
    }
});

// Endpoint para fazer o scrape de um único capítulo (para testes)
app.post('/scrape/chapter', async (req, res) => {
    const { versionName, translationId: reqTranslationId, bookCode, chapter } = req.body || {};
    console.log('/scrape/chapter', { versionName, translationId: reqTranslationId, bookCode, chapter })

    const resolved = resolveTranslation(versionName, reqTranslationId);
    if (!resolved) {
        return res.status(400).json({ error: 'Versão da Bíblia inválida.' });
    }

    const chapterNum = Number(chapter);
    if (!Number.isInteger(chapterNum) || chapterNum < 1) {
        return res.status(400).json({ error: 'Capítulo inválido.' });
    }

    const bookKeys = Object.keys(BibleScraper.BOOKSWITHCODES);
    const chapterCountKeys = Object.keys(BibleScraper.BOOKSCHAPTERCOUNT);
    const canonicalIndex = bookKeys.findIndex(k => BibleScraper.BOOKSWITHCODES[k] === bookCode);
    const nonCanonicalCodes = new Set(Object.values(BibleScraper.BOOKSWITHCODES_NON_CANONICAL || {}));

    try {
        const translationId = resolved.translationId;
        const folderName = sanitizeFolderName(resolved.versionName);
        const version = new BibleScraper(translationId);

        if (canonicalIndex !== -1) {
            const maxChapters = BibleScraper.BOOKSCHAPTERCOUNT[chapterCountKeys[canonicalIndex]];
            if (chapterNum > maxChapters) {
                return res.status(400).json({ error: `Capítulo inválido. Informe um número entre 1 e ${maxChapters}.` });
            }
        } else {
            const booksByUsfm = await version.getVersionBooks();
            const versionBook = booksByUsfm[bookCode];
            if (!versionBook && !nonCanonicalCodes.has(bookCode)) {
                return res.status(400).json({ error: 'Livro inválido.' });
            }
            if (versionBook) {
                const validChapters = extractNumericChapterList(versionBook);
                if (validChapters.length > 0 && !validChapters.includes(chapterNum)) {
                    return res.status(400).json({
                        error: `Capítulo inválido para ${versionBook.human || bookCode}. Capítulos disponíveis: ${validChapters[0]} a ${validChapters[validChapters.length - 1]}.`,
                    });
                }
            }
        }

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
    const {
        versionName,
        translationId: reqTranslationId,
        startAt = 0,
        includeDeuterocanonical = false,
        deuterocanonicalOnly = false,
    } = req.body || {};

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
    scrapAll(resolved.versionName, startIndex, resolved.translationId, {
        includeDeuterocanonical: Boolean(includeDeuterocanonical),
        deuterocanonicalOnly: Boolean(deuterocanonicalOnly),
    }).catch(err => {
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