
import fs from "node:fs";
import path from "node:path";
import AdmZip from "adm-zip";

const snapshotPath = path.resolve(
  process.argv[2] || "./snapshot.zip"
);

const outputDir = path.resolve("./database-backup");

if (!fs.existsSync(snapshotPath)) {
  throw new Error(`Snapshot not found: ${snapshotPath}`);
}

const zip = new AdmZip(snapshotPath);
const entries = zip.getEntries();

function parseJsonLines(content, tableName) {
  return content
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .map((line, index) => {
      try {
        return JSON.parse(line);
      } catch (error) {
        throw new Error(
          `Invalid JSON in ${tableName}, line ${index + 1}: ${error.message}`
        );
      }
    });
}

function csvEscape(value) {
  let text = "";

  if (value === null || value === undefined) {
    text = "";
  } else if (typeof value === "object") {
    text = JSON.stringify(value);
  } else {
    text = String(value);
  }

  return `"${text.replace(/"/g, '""')}"`;
}

function convertToCsv(documents) {
  if (documents.length === 0) {
    return "";
  }

  const headers = [
    ...new Set(
      documents.flatMap((document) =>
        Object.keys(document)
      )
    ),
  ];

  const rows = documents.map((document) =>
    headers
      .map((header) => csvEscape(document[header]))
      .join(",")
  );

  return [
    headers.map(csvEscape).join(","),
    ...rows,
  ].join("\n") + "\n";
}

// Parse everything before replacing the existing backup.
const tables = [];

for (const entry of entries) {
  if (entry.isDirectory) continue;

  const match = entry.entryName.match(
    /^([^/]+)\/documents\.jsonl$/
  );

  if (!match) continue;

  const tableName = match[1];

  if (!/^[a-zA-Z0-9_-]+$/.test(tableName)) {
    throw new Error(`Unexpected table name: ${tableName}`);
  }

  const content = entry.getData().toString("utf8");
  const documents = parseJsonLines(content, tableName);

  tables.push({ tableName, documents });
}

if (tables.length === 0) {
  throw new Error(
    "No table documents found in the Convex snapshot."
  );
}

// Replace generated backup files only after parsing succeeds.
fs.rmSync(outputDir, {
  recursive: true,
  force: true,
});

const jsonDir = path.join(outputDir, "json");
const csvDir = path.join(outputDir, "csv");

fs.mkdirSync(jsonDir, { recursive: true });
fs.mkdirSync(csvDir, { recursive: true });

let totalRecords = 0;

for (const { tableName, documents } of tables) {
  const jsonPath = path.join(
    jsonDir,
    `${tableName}.json`
  );

  const csvPath = path.join(
    csvDir,
    `${tableName}.csv`
  );

  fs.writeFileSync(
    jsonPath,
    JSON.stringify(documents, null, 2) + "\n",
    "utf8"
  );

  fs.writeFileSync(
    csvPath,
    convertToCsv(documents),
    "utf8"
  );

  totalRecords += documents.length;

  console.log(
    `✓ ${tableName}: ${documents.length} records`
  );
}

const report = [
  "# Convex Database Backup",
  "",
  `Export date: ${new Date().toISOString()}`,
  "",
  "## Tables",
  "",
  "| Table | Records |",
  "|---|---:|",
  ...tables.map(
    ({ tableName, documents }) =>
      `| ${tableName} | ${documents.length} |`
  ),
  "",
  `**Total tables:** ${tables.length}`,
  `**Total records:** ${totalRecords}`,
  "",
  "Formats: JSON and CSV",
  "",
  "Source: Convex database snapshot",
];

fs.writeFileSync(
  path.join(outputDir, "README.md"),
  report.join("\n") + "\n",
  "utf8"
);

console.log("\n--------------------------------");
console.log("CONVEX EXPORT COMPLETED");
console.log("--------------------------------");
console.log(`Tables: ${tables.length}`);
console.log(`Records: ${totalRecords}`);
console.log(`Output: ${outputDir}`);
