"use strict";
const fs = require('fs');
const { join } = require('path');

const scrapeIt = require("scrape-it")

function extractBalancedJson(str, startIdx) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = startIdx; i < str.length; i++) {
        const ch = str[i];
        if (inString) {
            if (escaped) {
                escaped = false;
            } else if (ch === '\\') {
                escaped = true;
            } else if (ch === '"') {
                inString = false;
            }
        } else {
            if (ch === '"') {
                inString = true;
            } else if (ch === '{') {
                depth++;
            } else if (ch === '}') {
                depth--;
                if (depth === 0) {
                    return str.slice(startIdx, i + 1);
                }
            }
        }
    }
    return null;
}

function extractNextDataString($, html) {
    const legacyJson = $('script#__NEXT_DATA__').eq(0).text();
    if (legacyJson && legacyJson.trim() !== '') {
        return legacyJson;
    }

    if (!html) return '';

    const regex = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
    let match;
    let combined = '';
    while ((match = regex.exec(html)) !== null) {
        try {
            combined += JSON.parse('"' + match[1] + '"');
        } catch (_) {
            // ignore malformed chunk
        }
    }

    const ppKey = '"pageProps":{';
    const ppIdx = combined.indexOf(ppKey);
    if (ppIdx === -1) return '';

    const pagePropsJson = extractBalancedJson(combined, ppIdx + '"pageProps":'.length);
    if (!pagePropsJson) return '';

    try {
        const pageProps = JSON.parse(pagePropsJson);
        return JSON.stringify({ props: { pageProps } });
    } catch (_) {
        return '';
    }
}

function detectChapterClassPrefix($, ref) {
    if ($('[class*="ChapterContent_"]').length > 0) {
        return 'ChapterContent_';
    }

    const chapterEl = $(`[data-usfm="${ref}"]`).first();
    const candidates = [];
    if (chapterEl.length && chapterEl.attr('class')) {
        candidates.push(chapterEl.attr('class'));
    }
    const fallbackEl = $('[class*="_chapter"]').first();
    if (fallbackEl.length && fallbackEl.attr('class')) {
        candidates.push(fallbackEl.attr('class'));
    }

    for (const cls of candidates) {
        const match = cls.match(/(?:^|\s)([^\s]+_)chapter(?:\b|_)/);
        if (match) {
            return match[1];
        }
    }

    return 'ChapterContent_';
}

const JESUS_WORDS_SUFFIXES = new Set(['wj', 'wordsofchrist']);
const BOLD_SUFFIXES = new Set([
    's', 's1', 's2', 's3', 's4',
    'ms', 'ms1', 'ms2',
    'is', 'is1',
    'mt', 'mt1', 'mt2',
    'bd', 'bdit',
]);
const ITALIC_SUFFIXES = new Set([
    'r', 'sr', 'mr', 'rq',
    'd', 'sp',
    'it', 'bdit', 'add', 'qt', 'qs', 'tl',
]);

function extractStyleFlagsFromElement($, $el, prefix) {
    let isJesusWords = false;
    let isBold = false;
    let isItalic = false;
    let isInsideNote = false;

    const checkClassAttr = (classAttr, isParent) => {
        if (!classAttr) return;
        const tokens = classAttr.split(/\s+/);
        for (const token of tokens) {
            if (!token.startsWith(prefix)) continue;
            const suffix = token.slice(prefix.length).replace(/_.*$/, '');
            if (JESUS_WORDS_SUFFIXES.has(suffix)) isJesusWords = true;
            if (BOLD_SUFFIXES.has(suffix)) isBold = true;
            if (ITALIC_SUFFIXES.has(suffix)) isItalic = true;
            if (isParent && (suffix === 'body' || suffix === 'note')) isInsideNote = true;
        }
    };

    checkClassAttr($el.attr('class'), false);
    $el.parents().each((_, parent) => {
        checkClassAttr($(parent).attr('class'), true);
    });

    return { isJesusWords, isBold, isItalic, isInsideNote };
}

function normalizeChapterClasses(classAttr, prefix) {
    if (!classAttr || prefix === 'ChapterContent_') {
        return classAttr || '';
    }
    return classAttr
        .split(/\s+/)
        .map(token => {
            if (token.startsWith(prefix)) {
                const suffix = token.slice(prefix.length);
                return `ChapterContent_${suffix}_`;
            }
            return token;
        })
        .join(' ');
}

const {
    LANGUAGES,
    TRANSLATIONS,
    TRANSLATIONS_BY_LANGUAGE,
    TRANSLATIONS_BY_TAG,
    TRANSLATIONS_LIST,
    TRANSLATIONS_BY_ID,
    TRANSLATIONS_ENGLISH,
    TRANSLATIONS_PORTUGUESE,
    TRANSLATIONS_ESPANOL,
    TRANSLATIONS_GREEK_MODERN,
    TRANSLATIONS_GREEK_KOINE,
    TRANSLATIONS_GREEK,
    TRANSLATIONS_OTHER,
    findTranslation,
} = require("./translations");

// Bible book names each have a short code called a USFM code.
// These can be found here: https://ubsicap.github.io/usfm/identification/books.html
const booksAndUsfmShortcodes = {
    'Genesis': 'GEN',
    'Exodus': 'EXO',
    'Leviticus': 'LEV',
    'Numbers': 'NUM',
    'Deuteronomy': 'DEU',
    'Joshua': 'JOS',
    'Judges': 'JDG',
    'Ruth': 'RUT',
    '1 Samuel': '1SA',
    '2 Samuel': '2SA',
    '1 Kings': '1KI',
    '2 Kings': '2KI',
    '1 Chronicles': '1CH',
    '2 Chronicles': '2CH',
    'Ezra': 'EZR',
    'Nehemiah': 'NEH',
    'Esther': 'EST',
    'Job': 'JOB',
    'Psalms': 'PSA',
    'Proverbs': 'PRO',
    'Ecclesiastes': 'ECC',
    'Song of Solomon': 'SNG',
    'Isaiah': 'ISA',
    'Jeremiah': 'JER',
    'Lamentations': 'LAM',
    'Ezekiel': 'EZK',
    'Daniel': 'DAN',
    'Hosea': 'HOS',
    'Joel': 'JOL',
    'Amos': 'AMO',
    'Obadiah': 'OBA',
    'Jonah': 'JON',
    'Micah': 'MIC',
    'Nahum': 'NAM',
    'Habakkuk': 'HAB',
    'Zephaniah': 'ZEP',
    'Haggai': 'HAG',
    'Zechariah': 'ZEC',
    'Malachi': 'MAL',
    'Matthew': 'MAT',
    'Mark': 'MRK',
    'Luke': 'LUK',
    'John': 'JHN',
    'Acts': 'ACT',
    'Romans': 'ROM',
    '1 Corinthians': '1CO',
    '2 Corinthians': '2CO',
    'Galatians': 'GAL',
    'Ephesians': 'EPH',
    'Philippians': 'PHP',
    'Colossians': 'COL',
    '1 Thessalonians': '1TH',
    '2 Thessalonians': '2TH',
    '1 Timothy': '1TI',
    '2 Timothy': '2TI',
    'Titus': 'TIT',
    'Philemon': 'PHM',
    'Hebrews': 'HEB',
    'James': 'JAS',
    '1 Peter': '1PE',
    '2 Peter': '2PE',
    '1 John': '1JN',
    '2 John': '2JN',
    '3 John': '3JN',
    'Jude': 'JUD',
    'Revelation': 'REV'
}

// Deuterocanonical / Apocryphal USFM book codes from https://ubsicap.github.io/usfm/identification/books.html
const booksAndUsfmShortcodesForNonCanonical = {
    'Tobit': 'TOB',
    'Judith': 'JDT',
    'Esther Greek': 'ESG',
    'Wisdom of Solomon': 'WIS',
    'Sirach': 'SIR',
    'Baruch': 'BAR',
    'Letter of Jeremiah': 'LJE',
    'Song of the 3 Young Men': 'S3Y',
    'Susanna': 'SUS',
    'Bel and the Dragon': 'BEL',
    '1 Maccabees': '1MA',
    '2 Maccabees': '2MA',
    '3 Maccabees': '3MA',
    '4 Maccabees': '4MA',
    '1 Esdras': '1ES',
    '2 Esdras': '2ES',
    'Prayer of Manasseh': 'MAN',
    'Psalm 151': 'PS2',
    'Odae': 'ODA',
    'Psalms of Solomon': 'PSS',
    'Ezra Apocalypse': 'EZA',
    '5 Ezra': '5EZ',
    '6 Ezra': '6EZ',
    'Daniel Greek': 'DAG',
    'Psalms 152-155': 'PS3',
    '2 Baruch': '2BA',
    'Letter of Baruch': 'LBA',
    'Jubilees': 'JUB',
    'Enoch': 'ENO',
    '1 Meqabyan': '1MQ',
    '2 Meqabyan': '2MQ',
    '3 Meqabyan': '3MQ',
    'Reproof': 'REP',
    '4 Baruch': '4BA',
    'Laodiceans': 'LAO'
}

const booksChapterCount = {
    1: 50,
    2: 40,
    3: 27,
    4: 36,
    5: 34,
    6: 24,
    7: 21,
    8: 4,
    9: 31,
    10: 24,
    11: 22,
    12: 25,
    13: 29,
    14: 36,
    15: 10,
    16: 13,
    17: 10,
    18: 42,
    19: 150,
    20: 31,
    21: 12,
    22: 8,
    23: 66,
    24: 52,
    25: 5,
    26: 48,
    27: 12,
    28: 14,
    29: 3,
    30: 9,
    31: 1,
    32: 4,
    33: 7,
    34: 3,
    35: 3,
    36: 3,
    37: 2,
    38: 14,
    39: 4,
    40: 28,
    41: 16,
    42: 24,
    43: 21,
    44: 28,
    45: 16,
    46: 16,
    47: 13,
    48: 6,
    49: 6,
    50: 4,
    51: 4,
    52: 5,
    53: 3,
    54: 6,
    55: 4,
    56: 3,
    57: 1,
    58: 13,
    59: 5,
    60: 5,
    61: 3,
    62: 5,
    63: 1,
    64: 1,
    65: 1,
    66: 22,
}

/**
 * BibleScraper
 *
 * Retrieves verses from bible.com, provided by YouVersion. Initializes the `BibleScraper` instance.
 *
 * @class
 * @name BibleScraper
 *
 * @param {Number} translationId - The translation id from bible.com.
 *
 * @example
 * const NLTBibleScraper = new BibleScraper(BibleScraper.TRANSLATIONS.NLT);
 * const reference = NLTBibleScraper.getBibleReference({
 *   book: BibleScraper.BOOKS.GENESIS,
 *   chapter: 1,
 *   verseNumStart: 1,
 *   verseNumEnd: 3
 * });
 * console.log(reference);
 * // Output: "GEN.1.1-3.116"
 *
 * const verseData = await NLTBibleScraper.verse(reference);
 * console.log(verseData);
 * // Output: { content: "In the beginning God created the heavens and the earth.", reference: "Genesis 1:1" }
 *
 * const chapterData = await NLTBibleScraper.chapter('GEN.1');
 * console.log(chapterData);
 * // Output: { verses: [ { content: "In the beginning God created the heavens and the earth.", reference: "Genesis 1:1" }, ... ] }
 */
module.exports = class BibleScraper {
    /**
     * Constructor for the class.
     *
     * @param {type} translationId - the ID of the Bible translation.
     *
     * @throws {Error} - if translationId is not provided.
     */
    constructor(translationId) {
        if (!translationId) {
            throw new Error('Bible translation ID is required and is available via `BibleScraper.TRANSLATIONS`.')
        }

        this.translation_id = translationId
    }

    /**
     * url
     * Returns the Bible url reference from bible.com.
     *
     * @param {String} reference The Bible reference to get the url for.
     * @returns {String} The reference url.
     */
    url(reference) {
        // TODO Validation
        return `https://www.bible.com/bible/${this.translation_id}/${reference}`
    }

    /**
     * Generates a bible reference based on the provided book, chapter, and verse range.
     *
     * @param {Object} params - The parameters object.
     * @param {string} params.book - The name of the book.
     * @param {number} params.chapter - The chapter number.
     * @param {number} [params.verseNumStart] - The starting verse number (optional).
     * @param {number} [params.verseNumEnd] - The ending verse number (optional).
     *
     * @return {string} The generated bible reference.
     */
    getBibleReference({ book, chapter, verseNumStart, verseNumEnd }) {
        if (!BibleScraper.BOOKS.includes(book)) {
            console.warn('Please provide a valid book name using the `BibleScraper.BOOKS` array.')
        }

        if (!chapter) {
            console.warn('Please provide a chapter number.')
        }

        let bibleReference = `${booksAndUsfmShortcodes[book]}.${chapter}`;

        if (verseNumStart && verseNumEnd) {
            bibleReference = `${bibleReference}.${verseNumStart}-${verseNumEnd}.${this.translation_id}`;
        } else if (verseNumStart && !verseNumEnd) {
            bibleReference = `${bibleReference}.${verseNumStart}.${this.translation_id}`;
        }

        return bibleReference
    }

    /**
     * verse
     * Fetches the verse.
     *
     * @param {String} ref The Bible.com verse reference.
     * @returns {Promise} A promise resolving the verse object.
     */
    async verse(ref) {
        const verse = {
            content: '',
            reference: '',
            version: '',
        }

        // This is a more robust way to get the verse. The old way
        // was fragile. If a className changed, then it'd break this
        // entire package. Bible.com is built using NextJS and on this
        // page the __NEXT_DATA__ provides us with all the verse data
        // we need. In the event that this method fails, there is a fallback
        // to the old way.
        const { $, body } = await scrapeIt(this.url(ref), {})
        const nextJSDataJson = extractNextDataString($, body)

        if (nextJSDataJson) {
            const nextJSData = JSON.parse(nextJSDataJson || '{}')
            const content = nextJSData.props?.pageProps?.verses?.[0]?.content
            const reference = nextJSData.props?.pageProps?.verses?.[0]?.reference?.human
            const version = nextJSData.props?.pageProps?.version?.local_abbreviation

            if (content && reference) {
                verse.version = version || ''
                verse.content = content
                verse.reference = version ? reference + ' ' + version : reference
                return verse
            }
        }

        // fallback to old way
        const { data } = await scrapeIt(this.url(ref), {
            content: {
                selector: "p.text-19",
                eq: 0
            },
            reference: {
                selector: "h2.mbe-2",
                eq: 0
            }
        })

        return data
    }

    /**
     * chapter
     * Fetches the chapter verses.
     *
     * @param {String} ref The Bible.com chapter reference.
     * @returns {Promise} A promise resolving the chapter object.
     */
    async chapter(ref) {
        const chapter = {
            verses: [{
                content: '',
                reference: '',
            }],
            version: '',
            reference: '',
            audioBibleUrl: '',
            copyright: '',
            audioBibleCopyright: '',
        }

        const { $, body } = await scrapeIt(this.url(ref), {})
        const prefix = detectChapterClassPrefix($, ref)
        const verses = []
        $(`span[data-usfm][class*="${prefix}verse"]`).each((_, el) => {
            verses.push({
                content: $(el).find(`span[class*="${prefix}content"]`).text(),
                reference: $(el).attr('data-usfm') || '',
            })
        })
        const data = {
            verses,
            nextJSDataString: extractNextDataString($, body),
        }

        let bibleReferenceWithoutVersion = '';
        if (data.nextJSDataString) {
            const nextJSData = JSON.parse(data.nextJSDataString || '{}')

            bibleReferenceWithoutVersion = nextJSData.props.pageProps.chapterInfo.reference.human
            let audioBibleUrl
            try {
                audioBibleUrl = nextJSData.props.pageProps.chapterInfo.audioChapterInfo[0].download_urls.format_mp3_32k;
            } catch (error) {
                audioBibleUrl = null
            }

            chapter.version = nextJSData.props.pageProps.versionData.local_abbreviation
            chapter.reference = bibleReferenceWithoutVersion + ' ' + chapter.version
            try {
                chapter.audioBibleUrl = audioBibleUrl.replace('//', 'https://');
            } catch (error) {
                chapter.audioBibleUrl = null
            }
            chapter.copyright = nextJSData.props.pageProps.chapterInfo.copyright.text
            try {
                chapter.audioBibleCopyright = nextJSData.props.pageProps.audioVersionInfo.copyright_short.text;
            } catch (error) {
                chapter.audioBibleCopyright = null
            }
        }

        const booksByUsfm = await this.getVersionBooks();
        const bookInfo = booksByUsfm[bookUsfm];
        if (bookInfo) {
            chapter.bookName = bookInfo.human || '';
            chapter.bookAbbreviation = bookInfo.abbreviation || '';
            chapter.bookLongName = bookInfo.human_long || '';
        }

        chapter.verses = (data.verses || []).reduce((acc, c) => {
            const latest = acc[acc.length - 1]

            if (latest && latest.reference === c.reference) {
                latest.content = (latest.content + " " + c.content).trim()
            } else {
                acc.push(c)
            }

            return acc
        }, [])

        // Adding a readable verse reference to each verse.
        chapter.verses.forEach((verse) => {
            const verseNum = verse.reference.split('.')[2]
            verse.reference = `${bibleReferenceWithoutVersion}:${verseNum}`
        })

        return chapter
    }

    /**
     * Fetches and caches the version's books metadata (localized names and abbreviations)
     * from bible.com's public version API.
     *
     * @returns {Promise<Object>} Map of USFM book code -> book metadata.
     */
    async getVersionBooks() {
        if (this._booksByUsfm) {
            return this._booksByUsfm;
        }

        const cacheFile = join('cache', `${this.translation_id}.version.json`);
        let versionJson = null;

        if (fs.existsSync(cacheFile)) {
            try {
                versionJson = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
            } catch (_) {
                versionJson = null;
            }
        }

        if (!versionJson) {
            try {
                const res = await fetch(`https://www.bible.com/api/bible/version/${this.translation_id}`);
                if (res.ok) {
                    versionJson = await res.json();
                    if (!fs.existsSync('cache')) {
                        fs.mkdirSync('cache', { recursive: true });
                    }
                    fs.writeFileSync(cacheFile, JSON.stringify(versionJson, null, 2));
                }
            } catch (error) {
                console.error(`Error fetching version metadata for ${this.translation_id}:`, error.message);
            }
        }

        const map = {};
        if (versionJson && Array.isArray(versionJson.books)) {
            for (const book of versionJson.books) {
                if (book.usfm) {
                    map[book.usfm] = book;
                }
            }
        }

        this._booksByUsfm = map;
        return map;
    }

    /**
     * chapter
     * Fetches the chapter verses and return the verse with title, notes and in their respective line
     *
     * @param {String} ref The Bible.com chapter reference.
     * @returns {Promise} A promise resolving the chapter object.
     */
    async chapterFormated(ref, showNotes = true, showTitles = true) {
        const bookUsfm = (ref || '').split('.')[0];
        const chapter = {
            verses: [{
                content: [
                    {
                        text: '',
                        //type can be 'v' to verse or 't' to title
                        type: '',
                        isParagraph: false,
                        newLine: true,
                        isJesusWords: false,
                        isBold: false,
                        isItalic: false,
                    }
                ],
                reference: '',
            }],
            notes: [
                //{
                //   id:0, 
                //   note: ''
                //}
            ],
            version: '',
            reference: '',
            bookName: '',
            bookAbbreviation: '',
            bookLongName: '',
            audioBibleUrl: '',
            copyright: '',
            audioBibleCopyright: '',
            hasJoinedVerse: false,
            versionTitle: '',
            publisher: '',
            language: {},
        }
        let fileName = join('cache', this.translation_id + '.' + ref + '.json');
        //checar se tem um arquivo com o mesmo nome e se tem o mesmo conteudo

        let fileData = '';
        let dataFile;
        let hasStyleCache = false;
        if (fs.existsSync(fileName)) {
            fileData = fs.readFileSync(fileName, 'utf8');
            dataFile = JSON.parse(fileData);
            hasStyleCache = typeof dataFile?.data?.verses?.[0]?.isInsideNote === 'boolean';
            if (hasStyleCache) {
                console.log('reading from disk'); // Output the file content
            }
        }

        // fileData != null && fileData.trim()!='' ? JSON.parse(fileData) :
        let data;
        let fetchedFresh = false;
        if (fileData && fileData.trim() !== '' && hasStyleCache) {
            data = dataFile.data;
        } else {
            try {
                const { $, body } = await scrapeIt(this.url(ref), {});
                const prefix = detectChapterClassPrefix($, ref);
                const verses = [];

                $(`[class*="${prefix}"]`).each((_, el) => {
                    const $el = $(el);
                    const styleFlags = extractStyleFlagsFromElement($, $el, prefix);
                    verses.push({
                        classes: normalizeChapterClasses($el.attr('class'), prefix),
                        reference: $el.attr('data-usfm') || '',
                        content: $el.text(),
                        verse: $el.find(`span[class*="${prefix}content"]`).text(),
                        isJesusWords: styleFlags.isJesusWords,
                        isBold: styleFlags.isBold,
                        isItalic: styleFlags.isItalic,
                        isInsideNote: styleFlags.isInsideNote,
                    });
                });

                const allHeadings = [];
                $(`span[class*="${prefix}heading"]`).each((_, el) => {
                    allHeadings.push({
                        content: $(el).text().trim(),
                    });
                });

                data = {
                    verses,
                    nextJSDataString: extractNextDataString($, body),
                    allHeadings,
                };
                fetchedFresh = true;
            } catch (err) {
                if (dataFile && dataFile.data) {
                    console.log('reading from disk (fallback)');
                    data = dataFile.data;
                } else {
                    throw err;
                }
            }
        }


        // console.log(data.verses[0].classes)

        let bibleReferenceWithoutVersion = '';
        if (data.nextJSDataString) {
            const nextJSData = JSON.parse(data.nextJSDataString || '{}')
            // let fileName = '['+nextJSData.props.pageProps.versionData.local_abbreviation +']'+ nextJSData.props.pageProps.usfm;

            if (fetchedFresh && data.verses.length > 0) {
                //save data to local for debug        
                if (!fs.existsSync('cache')) {
                    fs.mkdirSync('cache', { recursive: true });
                }
                fs.writeFileSync(fileName, JSON.stringify({ "data": data }, null, 2));
            }

            const pageProps = nextJSData.props?.pageProps || {};
            const chapterInfo = pageProps.chapterInfo || {};
            const versionData = pageProps.versionData || {};

            bibleReferenceWithoutVersion = chapterInfo.reference?.human || '';
            const audioBibleUrl = chapterInfo.audioChapterInfo?.[0]?.download_urls?.format_mp3_32k || null;

            chapter.language = versionData.language || {};
            chapter.publisher = versionData.publisher?.name || '';
            chapter.versionTitle = versionData.local_title || '';

            chapter.version = versionData.local_abbreviation || '';
            chapter.reference = (bibleReferenceWithoutVersion + ' ' + chapter.version).trim();
            chapter.audioBibleUrl = typeof audioBibleUrl === 'string'
                ? audioBibleUrl.replace('//', 'https://')
                : null;
            chapter.copyright = chapterInfo.copyright?.text || '';
            chapter.audioBibleCopyright = pageProps.audioVersionInfo?.copyright_short?.text || null;
        }

        const booksByUsfm = await this.getVersionBooks();
        const bookInfo = booksByUsfm[bookUsfm];
        if (bookInfo) {
            chapter.bookName = bookInfo.human || '';
            chapter.bookAbbreviation = bookInfo.abbreviation || '';
            chapter.bookLongName = bookInfo.human_long || '';
        }

        chapter.verses = [];
        var ref = '';
        var content = [];
        var isNote = false;
        var isHeading = false;
        var isDescriptiveTitle = false;
        var descriptiveTitleStarted = false;
        //to get the titles that are from the next verse, this happens because the title is in sequence and ref is not filled
        var contentTitles = [];
        var isNewVerse = false;
        var currentRef = '';
        //[isSpecialFormat] and [specialFormatLevel] for general porpuse when has some tags that do style and break the line
        //make sure to include the tags that break the line bellow
        var isSpecialFormat = false;
        var lastClasses = '';
        var noteId = 0;
        var footNotes = [];
        var note = '';
        var noteBodyRemaining = '';
        var newLine = false;
        var isParagraph = false;
        var tabs = 0;

        var onChapter = false;
        for (let i = 0; i < data.verses.length; i++) {
            //jump to the chapter
            if (onChapter == false) {
                if (data.verses[i].classes.includes('ChapterContent_chapter_')) {
                    onChapter = true;
                }
                continue;
            }
            var contentText = data.verses[i].content;

            //
            if (data.verses[i].classes.includes('ChapterContent_d_')) {
                isDescriptiveTitle = true;
                descriptiveTitleStarted = false;
            }
            if (data.verses[i].classes.includes('ChapterContent_p_')) {
                isDescriptiveTitle = false;
                isParagraph = true;
                //when Paragraph, set to new line
                newLine = true;
            }

            // if (data.verses[i].classes.includes('ChapterContent_q')) {
            // if (/ChapterContent_q\d+/.test(data.verses[i].classes)) {
            if (/ChapterContent_q[rcm]?(_|\d+)/.test(data.verses[i].classes)) {
                isDescriptiveTitle = false;
                newLine = true;
                // if (/ChapterContent_q\d+/.test(data.verses[i].classes)){
                //     tabs = data.verses[i].classes.split('_')[1].split('_')[0].replace('q', '');
                // }
                const match = data.verses[i].classes.match(/ChapterContent_q[rcm]?(\d+)/);
                if (match) {
                    tabs = match[1]; // O número extraído
                }
            }
            if (/ChapterContent_(li\d*|m|mi|nb|pc|cls|pi\d*|pm[ocr]?)_/.test(data.verses[i].classes)) {
                isDescriptiveTitle = false;
                newLine = true;
            }
            if (data.verses[i].classes.includes('ChapterContent_label_')) {
                if (isNote) {
                    //label # end the notes
                    if (contentText == "#") {
                        isNote = false;
                    }
                }
            }
            if (data.verses[i].classes.includes('ChapterContent_note_')) {
                //
                // if (isNote == true) {
                // note = note + contentText;
                // } else {
                note = note + ' ' + contentText;
                // }
                //
                isNote = true;
            }
            if (data.verses[i].classes.includes('ChapterContent_body_')) {
                noteBodyRemaining = contentText;
                continue;
            }
            if (data.verses[i].isInsideNote === true) {
                if (data.verses[i].classes.includes('ChapterContent_heading_') || data.verses[i].classes.includes('ChapterContent_content_')) {
                    continue;
                }
            } else if (data.verses[i].isInsideNote === undefined && noteBodyRemaining.trim() !== '' && (data.verses[i].classes.includes('ChapterContent_heading_') || data.verses[i].classes.includes('ChapterContent_content_'))) {
                const trimmed = contentText.trim();
                if (trimmed === '') {
                    continue;
                }
                const idxInBody = noteBodyRemaining.indexOf(trimmed);
                if (idxInBody !== -1) {
                    noteBodyRemaining = noteBodyRemaining.slice(idxInBody + trimmed.length);
                    continue;
                } else {
                    noteBodyRemaining = '';
                }
            }
            if (data.verses[i].classes.includes('ChapterContent_verse_')) {
                noteBodyRemaining = '';
                isSpecialFormat = false;
                isDescriptiveTitle = false;
                descriptiveTitleStarted = false;
                if (ref != data.verses[i].reference) {
                    if (ref != '') {
                        isNewVerse = true;
                        currentRef = ref;
                    }
                    if (data.verses[i].reference != '') {
                        ref = data.verses[i].reference;
                    }
                    newLine = false;

                }
                if (isNewVerse) {
                    if (note.trim() != '' && contentText.trim() != '#' && contentText.trim() != '') {
                        //
                        if (isNewVerse && content.length > 0) {
                            content.at(-1).text = content.at(-1).text + '[n' + noteId + ']';
                        } else {
                            contentText = '[n' + noteId + ']' + contentText;
                        }
                        note = note.replaceAll('  ', ' ');
                        note = note.replace('# ', '#');
                        footNotes.push({ id: '[n' + noteId + ']', note: note.replaceAll('  ', ' ').replace('# ', '#') });
                        noteId++;
                        note = '';
                    }
                }


            }
            if (showNotes) {
                if (data.verses[i].classes.includes('ChapterContent_content_')) {
                    if (note.trim() != '' && contentText.trim() != '#' && contentText.trim() != '') {
                        //
                        // if (isNewVerse){
                        // content.at(-1).text = content.at(-1).text + '[n' + noteId + ']';
                        // }else{
                        contentText = '[n' + noteId + ']' + contentText;
                        // }
                        note = note.replaceAll('  ', ' ');
                        note = note.replace('# ', '#');
                        footNotes.push({ id: '[n' + noteId + ']', note: note.replaceAll('  ', ' ').replace('# ', '#') });
                        noteId++;
                        note = '';
                    }
                }
            }
            //
            //if isSpecialFormat the verse is broke because they format the word separeted
            //ChapterContent_sc_ special format word upper
            //ChapterContent_bd_ special format bold
            //ChapterContent_it_ format for italic
            //ChapterContent_qt_ format for block italic
            //ChapterContent_nd_ format for word upper
            //ChapterContent_wj_ format for Jesus words (red)
            //ChapterContent_mr_ format for italic bold
            //ChapterContent_ms1_ format for bold upper
            if (data.verses[i].classes.includes('ChapterContent_sc_') || data.verses[i].classes.includes('ChapterContent_bd_')
                || data.verses[i].classes.includes('ChapterContent_it_') || data.verses[i].classes.includes('ChapterContent_qt_')
                || data.verses[i].classes.includes('ChapterContent_nd_') || data.verses[i].classes.includes('ChapterContent_wj_')
                || data.verses[i].classes.includes('ChapterContent_mr_') || data.verses[i].classes.includes('ChapterContent_ms1_')) {
                isSpecialFormat = true;
            }



            if (showTitles && data.verses[i].classes.includes('ChapterContent_heading_')) {
                isDescriptiveTitle = false;
                descriptiveTitleStarted = false;
                if (note.trim() != '' && contentText.trim() != '#' && contentText.trim() != '') {
                    //
                    if (content.length > 0) {
                        content.at(-1).text = content.at(-1).text + '[n' + noteId + ']';
                    } else {
                        contentText = '[n' + noteId + ']' + contentText;
                    }
                    note = note.replaceAll('  ', ' ');
                    note = note.replace('# ', '#');
                    footNotes.push({ id: '[n' + noteId + ']', note: note.replaceAll('  ', ' ').replace('# ', '#') });
                    noteId++;
                    note = '';
                }
                // console.log('title: ' + contentText)
                if (isNote && isHeading) {
                    console.log('is note and heading');
                    // content.at(-1).note = content.at(-1).note + contentText;
                } else {
                    if (contentText.trim() != '') {
                        const itemIsJesusWords = Boolean(data.verses[i].isJesusWords);
                        const itemIsBold = Boolean(data.verses[i].isBold);
                        const itemIsItalic = Boolean(data.verses[i].isItalic);
                        var concat = false;

                        if (content.length > 0) {
                            const prev = content.at(-1);
                            if (isSpecialFormat && prev.type == 't') {
                                concat = true;
                                if (lastClasses != data.verses[i].classes) {
                                    concat = false
                                }
                            }
                            if (
                                concat &&
                                (prev.isJesusWords !== itemIsJesusWords ||
                                    prev.isBold !== itemIsBold ||
                                    prev.isItalic !== itemIsItalic)
                            ) {
                                concat = false;
                            }
                        }

                        if (concat == true) {
                            content.at(-1).text = content.at(-1).text + contentText;
                        } else {
                            content.push({
                                text: contentText,
                                type: 't',
                                isParagraph: false,
                                newLine: true,
                                isJesusWords: itemIsJesusWords,
                                isBold: itemIsBold,
                                isItalic: itemIsItalic,
                            });
                        }
                    }

                }
                isHeading = true;
                //
            } else {

                if (data.verses[i].classes.includes('ChapterContent_content_')) {
                    //
                    var verseText = contentText;
                    if (verseText.trim() == '') {
                        continue;
                    }

                    // Descriptive title (e.g. Psalm superscription in ChapterContent_d_) or content before any verse ref
                    if (isDescriptiveTitle || ref === '') {
                        if (showTitles) {
                            const itemIsJesusWords = Boolean(data.verses[i].isJesusWords);
                            const itemIsBold = Boolean(data.verses[i].isBold);
                            const itemIsItalic = data.verses[i].isItalic !== undefined
                                ? Boolean(data.verses[i].isItalic)
                                : isDescriptiveTitle;

                            if (descriptiveTitleStarted && content.length > 0 && content.at(-1).type == 't') {
                                const prev = content.at(-1);
                                if (
                                    prev.isJesusWords === itemIsJesusWords &&
                                    prev.isBold === itemIsBold &&
                                    prev.isItalic === itemIsItalic
                                ) {
                                    prev.text = prev.text + verseText;
                                } else {
                                    content.push({
                                        text: verseText,
                                        type: 't',
                                        isParagraph: false,
                                        newLine: false,
                                        isJesusWords: itemIsJesusWords,
                                        isBold: itemIsBold,
                                        isItalic: itemIsItalic,
                                    });
                                }
                            } else {
                                content.push({
                                    text: verseText,
                                    type: 't',
                                    isParagraph: false,
                                    newLine: true,
                                    isJesusWords: itemIsJesusWords,
                                    isBold: itemIsBold,
                                    isItalic: itemIsItalic,
                                });
                                descriptiveTitleStarted = true;
                            }
                        }
                        isNote = false;
                        isHeading = true;
                        lastClasses = data.verses[i].classes;
                        continue;
                    }

                    isNote = false;
                    isHeading = false;
                    if (isNewVerse && content.length > 0) {
                        if (content.at(-1).type == 't') {
                            for (let index = content.length; index > 0; index--) {
                                if (content[index - 1].type == 'v') {
                                    break;
                                } else {
                                    contentTitles.push(content.pop());

                                }
                            }
                        }

                        //
                        chapter.verses.push({
                            content: content,
                            reference: currentRef
                        },);
                        isNewVerse = false;
                        //
                        content = [];
                        if (contentTitles.length > 0) {
                            contentTitles.reverse();
                            content = content.concat(contentTitles);
                            contentTitles = [];
                        }
                        isNote = false;
                    }
                    if (data.verses[i].reference != '') {
                        ref = data.verses[i].reference;
                    }


                    const itemIsJesusWords = Boolean(data.verses[i].isJesusWords);
                    const itemIsBold = Boolean(data.verses[i].isBold);
                    const itemIsItalic = Boolean(data.verses[i].isItalic);

                    if (content.length > 0) {
                        const prev = content.at(-1);
                        if (prev.type == 'v' && newLine == false) {
                            if (
                                prev.isJesusWords === itemIsJesusWords &&
                                prev.isBold === itemIsBold &&
                                prev.isItalic === itemIsItalic
                            ) {
                                prev.text = prev.text + verseText;
                            } else {
                                content.push({
                                    text: verseText,
                                    type: 'v',
                                    isParagraph: false,
                                    newLine: false,
                                    isJesusWords: itemIsJesusWords,
                                    isBold: itemIsBold,
                                    isItalic: itemIsItalic,
                                });
                            }
                        } else {
                            if (tabs > 0) {
                                for (let index = 0; index < tabs; index++) {
                                    verseText = '\t' + verseText;
                                }
                                tabs = 0;
                            }
                            content.push({
                                text: verseText,
                                type: 'v',
                                isParagraph: isParagraph,
                                newLine: true,
                                isJesusWords: itemIsJesusWords,
                                isBold: itemIsBold,
                                isItalic: itemIsItalic,
                            });
                            newLine = false;
                        }
                    } else {
                        if (tabs > 0) {
                            for (let index = 0; index < tabs; index++) {
                                verseText = '\t' + verseText;
                            }
                            tabs = 0;
                        }
                        content.push({
                            text: verseText,
                            type: 'v',
                            isParagraph: isParagraph,
                            newLine: true,
                            isJesusWords: itemIsJesusWords,
                            isBold: itemIsBold,
                            isItalic: itemIsItalic,
                        });
                        newLine = false;
                    }


                    //set False after the content is added
                    isParagraph = false;

                    // if (!isSpecialFormat || newLine == true) {
                    //     content.push({
                    //         text: verseText,
                    //         type: 'v',
                    //     });
                    // }
                    // else {
                    //     //when tag ChapterContent_sc_ the content is break in new line to add style, but here is not necessary to break the line
                    //     if (content.length > 0) {
                    //         if (content.at(-1).type == 'v' && newLine == false) {
                    //             content.at(-1).text = content.at(-1).text + verseText;
                    //         } else {
                    //             content.push({
                    //                 text: verseText,
                    //                 type: 'v',
                    //             });
                    //         }
                    //     } else {
                    //         content.push({
                    //             text: verseText,
                    //             type: 'v',
                    //         });
                    //     }
                    // }
                } else {
                    //notes, labels etc.
                }
            }
            lastClasses = data.verses[i].classes;

        }
        //to add the last verse        
        if (content.length > 0) {
            if (tabs > 0) {
                content.at(-1).text = '\t'.repeat(tabs) + content.at(-1).text;
                tabs = 0;
            }

            chapter.verses.push({
                content: content,
                reference: ref,
                isParagraph: isParagraph,
            },);
            content = [];
        }
        if (showNotes) {
            chapter.notes.push(footNotes);
        }

        // Adding a readable verse reference to each verse.
        chapter.verses.forEach((verse) => {
            const verseNum = verse.reference.split('+')[0].split('.')[2]
            const verseNumberEnd = (verse.reference.split('.').pop())
            verse.reference = `${bibleReferenceWithoutVersion}:${verseNum}`

            if (verseNumberEnd != verseNum && verseNumberEnd != '') {
                chapter.hasJoinedVerse = true;
                verse.reference = `${verse.reference}-${verseNumberEnd}`
            }
            // console.log('ref: ' + verse.reference)
        })

        return chapter
    }
}

/**
 * The available books from bible.com.
 *
 * @name BibleScraper.BOOKS
 * @type {BOOKS<booksAndUsfmShortcodes>}
 * @readonly
 *
 */
module.exports.BOOKS = Object.keys(booksAndUsfmShortcodes);

/**
 * 
 * @name BibleScraper.BOOKSWITHCODES
 * @type {BOOKS{booksAndUsfmShortcodes}}
 * @readonly
 * 
 * 
 */
module.exports.BOOKSWITHCODES = booksAndUsfmShortcodes;

/**
 * The translation ID's from bible.com.
*
* @name BibleScraper.TRANSLATIONS
* @type {TRANSLATIONS}
* @readonly
*
*/
module.exports.TRANSLATIONS = TRANSLATIONS;

/**
 * The translation ID's from bible.com.
*
* @name BibleScraper.TRANSLATIONS
* @type {TRANSLATIONS_PORTUGUESE}
* @readonly
*
*/
module.exports.TRANSLATIONS_PORTUGUESE = TRANSLATIONS_PORTUGUESE;

/**
 * The translation ID's from bible.com.
*
* @name BibleScraper.TRANSLATIONS
* @type {TRANSLATIONS_ESPANOL}
* @readonly
*
*/
module.exports.TRANSLATIONS_ESPANOL = TRANSLATIONS_ESPANOL;

/**
 * The translation ID's from bible.com.
*
* @name BibleScraper.TRANSLATIONS
* @type {TRANSLATIONS_GREEK}
* @readonly
*
*/
module.exports.LANGUAGES = LANGUAGES;
module.exports.TRANSLATIONS_BY_LANGUAGE = TRANSLATIONS_BY_LANGUAGE;
module.exports.TRANSLATIONS_BY_TAG = TRANSLATIONS_BY_TAG;
module.exports.TRANSLATIONS_LIST = TRANSLATIONS_LIST;
module.exports.TRANSLATIONS_BY_ID = TRANSLATIONS_BY_ID;
module.exports.TRANSLATIONS_ENGLISH = TRANSLATIONS_ENGLISH;
module.exports.TRANSLATIONS_GREEK_MODERN = TRANSLATIONS_GREEK_MODERN;
module.exports.TRANSLATIONS_GREEK_KOINE = TRANSLATIONS_GREEK_KOINE;
module.exports.TRANSLATIONS_GREEK = TRANSLATIONS_GREEK;
module.exports.TRANSLATIONS_OTHER = TRANSLATIONS_OTHER;
module.exports.findTranslation = findTranslation;


module.exports.BOOK_NAMES = Object.keys(booksAndUsfmShortcodes)
module.exports.BOOKS_NON_CANONICAL = Object.keys(booksAndUsfmShortcodesForNonCanonical);
module.exports.BOOKSWITHCODES_NON_CANONICAL = booksAndUsfmShortcodesForNonCanonical;

/**
 * The number of chapter for the books
*
* @name BibleScraper.BOOKSCHAPTERCOUNT
* @type {BOOKSCHAPTERCOUNT}
* @readonly
*
*/
module.exports.BOOKSCHAPTERCOUNT = booksChapterCount;