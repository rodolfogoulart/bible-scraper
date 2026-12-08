"use strict";

const fs = require("fs");
const path = require("path");

const CONFIG_URL = "https://www.bible.com/api/bible/configuration";
const VERSIONS_URL = (tag) =>
    `https://www.bible.com/api/bible/versions?language_tag=${encodeURIComponent(tag)}&type=all`;

const OUTPUT_PATH = path.join(__dirname, "..", "lib", "translations.json");
const CONCURRENCY = 25;
const MAX_RETRIES = 3;

async function fetchJsonWithRetry(url, retries = MAX_RETRIES) {
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            const res = await fetch(url);
            if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
            }
            return await res.json();
        } catch (err) {
            if (attempt === retries) throw err;
            await new Promise((r) => setTimeout(r, 300 * attempt));
        }
    }
}

async function main() {
    console.log("Fetching languages configuration from bible.com...");
    const configJson = await fetchJsonWithRetry(CONFIG_URL);
    const defaultVersions = configJson?.response?.data?.default_versions || [];
    console.log(`Found ${defaultVersions.length} languages.`);

    const languages = [];
    let processed = 0;
    let totalVersions = 0;
    let failed = 0;

    async function processLanguage(lang) {
        try {
            const data = await fetchJsonWithRetry(VERSIONS_URL(lang.language_tag));
            const rawVersions = data?.response?.data?.versions || [];
            const versions = rawVersions
                .map((v) => ({
                    id: v.id,
                    abbreviation: v.abbreviation || v.local_abbreviation || String(v.id),
                    local_abbreviation: v.local_abbreviation || v.abbreviation || String(v.id),
                    title: v.title || "",
                    local_title: v.local_title || v.title || "",
                    audio: Boolean(v.audio),
                    text: v.text !== false,
                }))
                .sort((a, b) =>
                    a.local_abbreviation.localeCompare(b.local_abbreviation) || a.id - b.id
                );

            if (versions.length > 0) {
                languages.push({
                    language_tag: lang.language_tag,
                    iso_639_3: lang.iso_639_3 || null,
                    iso_639_1: lang.iso_639_1 || null,
                    name: (lang.name || lang.local_name || lang.language_tag).trim(),
                    local_name: (lang.local_name || lang.name || lang.language_tag).trim(),
                    versions,
                });
                totalVersions += versions.length;
            }
        } catch (err) {
            failed++;
            console.error(`Failed ${lang.language_tag} (${lang.name}): ${err.message}`);
        } finally {
            processed++;
            if (processed % 250 === 0 || processed === defaultVersions.length) {
                console.log(
                    `Progress: ${processed}/${defaultVersions.length} languages | ${totalVersions} versions | ${failed} failed`
                );
            }
        }
    }

    // Worker pool
    let cursor = 0;
    const workers = Array.from({ length: CONCURRENCY }, async () => {
        while (cursor < defaultVersions.length) {
            const idx = cursor++;
            await processLanguage(defaultVersions[idx]);
        }
    });

    await Promise.all(workers);

    languages.sort((a, b) =>
        a.name.localeCompare(b.name) || a.language_tag.localeCompare(b.language_tag)
    );

    const payload = {
        updatedAt: new Date().toISOString(),
        totals: {
            languages: languages.length,
            versions: totalVersions,
        },
        languages,
    };

    fs.writeFileSync(OUTPUT_PATH, JSON.stringify(payload, null, 2), "utf8");
    console.log(
        `Saved ${OUTPUT_PATH} (${languages.length} languages, ${totalVersions} versions, ${failed} failed).`
    );
}

main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
});
