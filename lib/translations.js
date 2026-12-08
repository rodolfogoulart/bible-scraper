"use strict";

const translationsData = require("./translations.json");

// Legacy curated maps kept for backwards compatibility with existing scripts
const LEGACY_ENGLISH = {
    AMP: 1588, AMPC: 8, ASV: 12, BOOKS: 31, BSB: 3034, CEB: 37, CEV: 392,
    CEVDCI: 303, CEVUK: 294, CJB: 1275, CPDV: 42, CSB: 1713, DARBY: 478,
    DRC1752: 55, EASY: 2079, ERV: 406, ESV: 59, FBV: 1932, FNVNT: 3633,
    GNBDC: 416, GNBDK: 431, GNBUK: 296, GNT: 68, GNTD: 69, GNV: 2163,
    GW: 70, GWC: 1047, HCSB: 72, ICB: 1359, JUB: 1077, KJV: 1, KJVAAE: 546,
    KJVAE: 547, LEB: 90, LSB: 3345, MEV: 1171, MP1650: 1365, MP1781: 3051,
    MSG: 97, NABRE: 463, NASB1995: 100, NASB2020: 2692, NCV: 105, NET: 107,
    NIRV: 110, NIV: 111, NIVUK: 113, NKJV: 114, NLT: 116, NMV: 2135,
    NRSV: 2015, NRSVUE: 3523, PEV: 2530, RAD: 2753, RSV: 2017, RSVCI: 3548,
    RV1885: 477, RV1895: 1922, TCENT: 3427, TEG: 3010, TLV: 314,
    TOJB2011: 130, TPT: 1849, TS2009: 316, WBMS: 2407, WEBBE: 1204,
    WEBUS: 206, WMB: 1209, WMBBE: 1207, YLT98: 821,
};

const LEGACY_PORTUGUESE = {
    A21: 2645, ARA: 1608, ARC: 212, BLT: 324, MZNVI: 4094, NAA: 1840,
    NBV_P: 1966, NTLH: 211, NVI: 129, NVT: 1930, TC60DO: 3658, TB: 277, VFL: 200,
};

const LEGACY_ESPANOL = {
    NTV: 127,
};

const LEGACY_GREEK_MODERN = {
    FHB_EL: 4929, FPB: 921, LMGNT: 3669, NTV: 423, SMY1859: 3420, TGV: 173, TGVD: 346,
};

const LEGACY_GREEK_KOINE = {
    BYZ04: 209, BYZ18: 3449, F35: 3130, GRCBRENT: 2053, NVST: 4286,
    SBLG: 156, TCGNT: 3428, THGNT: 2270, TR1624: 182, TR1894: 183,
};

const LEGACY_OTHER = {
    VULG: 823, ICL00D: 1196, NR06: 122,
};

const LANGUAGES = translationsData.languages || [];
const TRANSLATIONS_BY_LANGUAGE = {};
const TRANSLATIONS_BY_TAG = {};
const TRANSLATIONS_LIST = [];
const TRANSLATIONS_BY_ID = {};
const ALL_FROM_JSON = {};

for (const lang of LANGUAGES) {
    const langMap = {};
    for (const v of lang.versions || []) {
        const key = v.local_abbreviation || v.abbreviation || String(v.id);
        langMap[key] = v.id;
        if (v.abbreviation && !langMap[v.abbreviation]) {
            langMap[v.abbreviation] = v.id;
        }
        ALL_FROM_JSON[key] = v.id;

        const entry = {
            language: lang.name,
            languageLocalName: lang.local_name,
            languageTag: lang.language_tag,
            versionName: key,
            abbreviation: v.abbreviation || key,
            title: v.title || "",
            localTitle: v.local_title || v.title || "",
            translationId: v.id,
            audio: Boolean(v.audio),
            text: v.text !== false,
        };
        TRANSLATIONS_LIST.push(entry);
        TRANSLATIONS_BY_ID[v.id] = entry;
    }

    TRANSLATIONS_BY_LANGUAGE[lang.name] = langMap;
    TRANSLATIONS_BY_TAG[lang.language_tag] = langMap;
}

const TRANSLATIONS_ENGLISH = Object.assign({}, TRANSLATIONS_BY_TAG.eng || {}, LEGACY_ENGLISH);
const TRANSLATIONS_PORTUGUESE = Object.assign({}, TRANSLATIONS_BY_TAG.por || {}, LEGACY_PORTUGUESE);
const TRANSLATIONS_ESPANOL = Object.assign({}, TRANSLATIONS_BY_TAG.spa || {}, LEGACY_ESPANOL);
const TRANSLATIONS_GREEK_MODERN = Object.assign({}, TRANSLATIONS_BY_TAG.ell || {}, LEGACY_GREEK_MODERN);
const TRANSLATIONS_GREEK_KOINE = Object.assign({}, TRANSLATIONS_BY_TAG.grc || {}, LEGACY_GREEK_KOINE);
const TRANSLATIONS_OTHER = Object.assign({}, LEGACY_OTHER);

// Flat map of all translations (with curated maps taking precedence for familiar abbreviations)
const TRANSLATIONS = Object.assign(
    {},
    ALL_FROM_JSON,
    TRANSLATIONS_ENGLISH,
    TRANSLATIONS_OTHER,
    TRANSLATIONS_PORTUGUESE,
    TRANSLATIONS_ESPANOL,
    TRANSLATIONS_GREEK_MODERN,
    TRANSLATIONS_GREEK_KOINE
);

function findTranslation(versionName, translationId) {
    if (translationId !== undefined && translationId !== null && translationId !== "") {
        const numericId = Number(translationId);
        if (TRANSLATIONS_BY_ID[numericId]) {
            return TRANSLATIONS_BY_ID[numericId];
        }
    }
    if (versionName && Object.prototype.hasOwnProperty.call(TRANSLATIONS, versionName)) {
        const id = TRANSLATIONS[versionName];
        return (
            TRANSLATIONS_BY_ID[id] || {
                language: "Unknown",
                languageLocalName: "Unknown",
                languageTag: "",
                versionName,
                abbreviation: versionName,
                title: "",
                localTitle: "",
                translationId: id,
            }
        );
    }
    return null;
}

module.exports = {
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
    TRANSLATIONS_GREEK: TRANSLATIONS_GREEK_MODERN,
    TRANSLATIONS_OTHER,
    findTranslation,
};
