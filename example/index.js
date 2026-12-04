"use strict";

const { join } = require("path");
const BibleScraper = require("../lib");
const fs = require('fs');
// const BibleScraper = require("bible-scraper");

async function fetchVerse() {

    const ntlh = new BibleScraper(BibleScraper.TRANSLATIONS.NTLH)
    console.log(await ntlh.verse("GEN.6.9"))

    // Create a NVT instance
    const Nvt = new BibleScraper(BibleScraper.TRANSLATIONS.NVT)
    const verse = await Nvt.verse("SNG.1.4")
    console.log(verse)
    // => { content:
    //      'Caritas patiens est, benigna est. Caritas non æmulatur, non agit perperam, non inflatur',
    //     reference: 'ad Corinthios I 13:4 VULG' }

    // Create a NVT instance
    const kjv = new BibleScraper(BibleScraper.TRANSLATIONS.NVT)
    kjv.verse("SNG.1.4").then(console.log)
    // => { content:
    //     'Charity suffereth long, and is kind; charity envieth not; charity vaunteth not itself, is not puffed up',
    //    reference: '1 Corinthians 13:4 KJV' }

    // Create a NVT instance
    const niv = new BibleScraper(BibleScraper.TRANSLATIONS.NVT)
    console.log(await niv.chapter("SNG.1"))
    // => { verses:
    //    [ { content:
    //         'If I speak in the tongues of men or of angels, but do not have love, I am only a resounding gong or a clanging cymbal.',
    //        reference: '1CO.13.1' },
    //      { content:
    //         'If I have the gift of prophecy and can fathom all mysteries and all knowledge, and if I have a faith that can move mountains, but do not have love, I am nothing.',
    //        reference: '1CO.13.2' },
    //        ...
    //      { content:
    //         'And now these three remain: faith, hope and love. But the greatest of these is love.',
    //        reference: '1CO.13.13' } ] }


    const nivWithTitle = new BibleScraper(BibleScraper.TRANSLATIONS.NVT)
    console.log(await nivWithTitle.chapterFormated("SNG.1"))
    //

    console.log(await nivWithTitle.chapterFormated("ECC.2"))
}


async function scrapAll(translation, startAt = 0) {
    
    let versionName = Object.keys(BibleScraper.TRANSLATIONS).find(
        k => BibleScraper.TRANSLATIONS[k] === translation
    );


    const version = new BibleScraper(BibleScraper.TRANSLATIONS[versionName]);

    let pathProcessed = join('processed', versionName, version.translation_id.toString());

    if (!fs.existsSync(pathProcessed)) {
        fs.mkdirSync(pathProcessed, { recursive: true });        
        
    }

    let lastJson = '';

    for (let index = startAt; index < 66; index++) {
        const bookKey = Object.keys(BibleScraper.BOOKSWITHCODES)[index];

        const bookCode = BibleScraper.BOOKSWITHCODES[bookKey];

        const numberChapterKey = Object.keys(BibleScraper.BOOKSCHAPTERCOUNT)[index];
        const numberChapters = BibleScraper.BOOKSCHAPTERCOUNT[numberChapterKey];

        for (let chapter = 1; chapter <= numberChapters; chapter++) {
            try {
                const fileName = join(pathProcessed, `${bookCode}.${chapter}.json`);
                //
                if(fs.existsSync(fileName)) {
                    console.log(`File ${fileName} already exists. Skipping...`);
                    continue;
                }

                const result = await version.chapterFormated(`${bookCode}.${chapter}`);
                const json = JSON.stringify(result);
                lastJson = json;
                if (result.verses.length === 0) {
                    console.log(`Book: ${bookCode} Chapter: ${chapter} not found`);
                    continue;
                }
                
                fs.writeFileSync(fileName, json);
                console.log(`Saved: ${bookCode}.${chapter}.json`);
            } catch (error) {
                console.error(`Error processing ${bookCode}.${chapter}:`, error.message);
            }
        }
    }
    const parsedResult = JSON.parse(lastJson);
    let text = `This folder contains the processed files for the ${versionName} version.\n\n${parsedResult.publisher}\n\n${parsedResult.versionTitle}\n\n${JSON.stringify(parsedResult.language)}`;
    fs.writeFileSync(join(pathProcessed, 'README.txt'), text);

    console.log("All chapters processed successfully.");

}

// async function scrapAll() {
//     const version = new BibleScraper(BibleScraper.TRANSLATIONS.NTLH)
//     for (let index = 0; index < BibleScraper.BOOKSWITHCODES.length; index++) {
//         const bookCode = BibleScraper.BOOKSWITHCODES[index];
//         const numberChapters = BibleScraper.BOOKSCHAPTERCOUNT[index];

//         for (let chapter = 1; chapter <= numberChapters; chapter++) {
//             var result = await version.chapterFormated(`${bookCode}.${chapter}`)
//             var json = JSON.stringify(result);
//             if (result.verses.length == 0) {
//                 console.log(`Book: ${bookCode} Chapter: ${chapter} not found`)
//                 continue;
//             }
//             fs.writeFileSync(`${bookCode}.${chapter}.json`, json)
//         }

//     }


// fetchVerse();

let indexOldTestament = 0;
let indexNewTestament = 39;


// scrapAll(BibleScraper.TRANSLATIONS.NTV)
// scrapAll(BibleScraper.TRANSLATIONS_PORTUGUESE.MZNVI, indexNewTestament)
// scrapAll(BibleScraper.TRANSLATIONS_PORTUGUESE.ARC)
scrapAll(BibleScraper.TRANSLATIONS_GREEK.TGV, indexNewTestament)


