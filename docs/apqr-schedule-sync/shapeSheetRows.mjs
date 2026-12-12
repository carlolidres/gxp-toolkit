// Finds the header row by the names Client and Product Code, joins Month and Year into Mon YYYY, and stops at a footer row with neither.

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_INDEX = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

function normHeader(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

function matchesAlias(header, aliases) {
  const text = normHeader(header);
  return aliases.some((alias) => {
    if (text === alias) return true;
    if (text.startsWith(`${alias} `) || text.endsWith(` ${alias}`)) return true;
    return alias.includes(" ") && text.includes(alias);
  });
}

const CLIENT_ALIASES = ["client", "client name"];
const CODE_ALIASES = ["product code"];

function looksLikeHeaderValues(values) {
  const texts = values.map((value) => normHeader(value));
  return texts.some((text) => matchesAlias(text, CLIENT_ALIASES))
    && texts.some((text) => matchesAlias(text, CODE_ALIASES));
}

function looksLikeHeaderKeys(keys) {
  return keys.some((key) => matchesAlias(key, CLIENT_ALIASES))
    && keys.some((key) => matchesAlias(key, CODE_ALIASES));
}

function monthIndex(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const word = text.toLowerCase().replace(/\./g, "");
  if (MONTH_INDEX[word]) return MONTH_INDEX[word];
  const num = /^(\d{1,2})$/.exec(text);
  if (num) {
    const month = Number(num[1]);
    return month >= 1 && month <= 12 ? month : null;
  }
  const leading = /^([A-Za-z]+)/.exec(text);
  if (leading && MONTH_INDEX[(leading[1] ?? "").toLowerCase()]) {
    return MONTH_INDEX[(leading[1] ?? "").toLowerCase()];
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) {
    const month = Number(iso[2]);
    return month >= 1 && month <= 12 ? month : null;
  }
  const dmy = /^(\d{1,2})[./\s-](\d{1,2})[./\s-](\d{4})$/.exec(text);
  if (dmy) {
    const month = Number(dmy[2]);
    return month >= 1 && month <= 12 ? month : null;
  }
  return null;
}

function yearNumber(value) {
  const found = /\b((?:19|20)\d{2})\b/.exec(String(value ?? "").trim());
  return found ? found[1] : null;
}

function formatMonYear(monthValue, yearValue) {
  const month = monthIndex(monthValue);
  const year = yearNumber(yearValue) ?? yearNumber(monthValue);
  if (!month || !year) return null;
  return `${MON[month - 1]} ${year}`;
}

function combineDraftingMonth(row) {
  const monthKey = Object.keys(row).find((key) => {
    const text = normHeader(key);
    return text === "month" || text === "drafting month";
  });
  const yearKey = Object.keys(row).find((key) => {
    const text = normHeader(key);
    return text === "year" || text === "drafting year";
  });
  if (!monthKey || !yearKey) return row;
  const label = formatMonYear(row[monthKey], row[yearKey]);
  if (!label) return row;
  const next = { ...row };
  const existing = Object.keys(next).find((key) => {
    const text = normHeader(key);
    return text === "drafting month apqr generation date"
      || text === "apqr generation date"
      || text === "apqr generation";
  });
  if (existing && String(next[existing] ?? "").trim()) return row;
  const targetKey = existing
    || (normHeader(monthKey) === "drafting month" ? monthKey : "Drafting Month/APQR Generation Date");
  next[targetKey] = label;
  if (monthKey !== targetKey) delete next[monthKey];
  if (yearKey !== targetKey) delete next[yearKey];
  return next;
}

function cellByAlias(row, aliases) {
  for (const [key, value] of Object.entries(row)) {
    if (matchesAlias(key, aliases) && String(value ?? "").trim()) return String(value).trim();
  }
  return "";
}

function isEchoHeader(cells) {
  const entries = Object.entries(cells).filter(([, value]) => String(value ?? "").trim());
  if (!looksLikeHeaderValues(entries.map(([, value]) => value))) return false;
  return entries.every(([key, value]) => normHeader(key) === normHeader(value));
}

export function shapeScheduleRows(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("The sheet returned no rows.");
  }
  const keyed = items.map((item, index) => {
    const json = item && item.json && typeof item.json === "object" ? item.json : {};
    const rawNumber = Number(json.row_number);
    const rowNumber = Number.isInteger(rawNumber) && rawNumber > 0 ? rawNumber : index + 1;
    const cells = {};
    for (const [key, value] of Object.entries(json)) {
      if (key === "row_number" || key === "rowNumber") continue;
      cells[key] = value;
    }
    return { rowNumber, cells };
  });
  const keys = Object.keys(keyed[0].cells);
  let headerIndex = -1;
  const nameByKey = {};
  if (looksLikeHeaderKeys(keys)) {
    for (const key of keys) nameByKey[key] = key;
    headerIndex = keyed.findIndex((row) => isEchoHeader(row.cells));
  } else {
    headerIndex = keyed.findIndex((row) => looksLikeHeaderValues(Object.values(row.cells)));
    if (headerIndex < 0) {
      throw new Error("The sheet header row was not found. Expected columns named Client and Product Code.");
    }
    const header = keyed[headerIndex];
    for (const [key, value] of Object.entries(header.cells)) {
      const name = String(value ?? "").trim();
      if (name) nameByKey[key] = name;
    }
  }
  const headerRowNumber = headerIndex >= 0
    ? keyed[headerIndex].rowNumber
    : Math.max(1, keyed[0].rowNumber - 1);
  const data = headerIndex >= 0 ? keyed.slice(headerIndex + 1) : keyed;
  const rows = [];
  let started = false;
  for (const row of data) {
    const named = {};
    for (const [key, value] of Object.entries(row.cells)) {
      const name = nameByKey[key];
      if (!name || value === null || value === undefined || value === "") continue;
      named[name] = typeof value === "number" ? String(value) : String(value).trim();
    }
    const combined = combineDraftingMonth(named);
    const client = cellByAlias(combined, CLIENT_ALIASES);
    const code = cellByAlias(combined, CODE_ALIASES);
    if (!client && !code) {
      if (started) break;
      continue;
    }
    started = true;
    rows.push({ row_number: row.rowNumber, ...combined });
  }
  return { header_rows: headerRowNumber, rows };
}
