// Client-side mirror of the agent-vault-starter contract's validation.
// Catching rejections HERE means no credits are burned on doomed enclave calls.
// Mirrors: validate_record + parse_rules + serde deny_unknown_fields + enums (snake_case).

type Problems = string[];

const COUNTRY = (s: unknown): boolean => typeof s === "string" && s.length === 2 && /^[A-Z]{2}$/.test(s);
const U32_MAX = 4294967295;
const SAFE_I64 = 9007199254740991; // Number.MAX_SAFE_INTEGER — practical bound for i64 fields over JSON
const INT = (v: unknown): boolean => typeof v === "number" && Number.isInteger(v);
function daysInMonth(y: number, m: number): number {
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  if (m === 4 || m === 6 || m === 9 || m === 11) return 30;
  return 31;
}
// Exact mirror of the contract's parse_date: shape, numeric parts, real calendar (incl. leap years).
const DATE = (s: unknown): boolean => {
  if (typeof s !== "string" || s.length !== 10 || s[4] !== "-" || s[7] !== "-") return false;
  const y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), d = Number(s.slice(8, 10));
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (!(m >= 1 && m <= 12)) return false;
  return d >= 1 && d <= daysInMonth(y, m);
};
const NON_EMPTY = (s: unknown): boolean => typeof s === "string" && s.trim().length > 0;
const UINT = (v: unknown): boolean => typeof v === "number" && Number.isInteger(v) && v >= 0;

const ID_KINDS = ["passport", "national_id_card", "driving_licence"];
const KYC_STATUSES = ["verified", "pending", "rejected"];
const ACCOUNT_KINDS = ["current", "savings"];
const EMPLOYMENT_STATUSES = ["employed", "self_employed", "unemployed", "retired"];

export function validateCustomerRecord(record: unknown): Problems {
  const p: Problems = [];
  if (typeof record !== "object" || record === null || Array.isArray(record)) {
    return ["record must be a JSON object"];
  }
  const r = record as Record<string, unknown>;

  const REQUIRED = ["full_name", "date_of_birth", "nationality", "residential_address", "email", "phone", "national_id", "kyc", "account", "employment", "tax_residency"];
  const extra = Object.keys(r).filter((k) => !REQUIRED.includes(k));
  if (extra.length) p.push(`unknown field(s): ${extra.join(", ")} — the vault contract rejects extra fields`);
  for (const k of REQUIRED) if (!(k in r)) p.push(`missing required field: ${k}`);
  if (p.length) return p;

  for (const k of ["full_name", "email", "phone"] as const) {
    if (!NON_EMPTY(r[k])) p.push(`${k}: must not be empty`);
  }
  for (const [k, v] of [["nationality", r.nationality], ["tax_residency", r.tax_residency]] as const) {
    if (!COUNTRY(v)) p.push(`${k}: must be a two-letter ISO 3166 code, e.g. "GB"`);
  }
  // dates
  for (const [k, v] of [["date_of_birth", r.date_of_birth]] as const) {
    if (!DATE(v)) p.push(`${k}: must be a date in YYYY-MM-DD form`);
  }
  // residential_address
  const addr = r.residential_address as Record<string, unknown> | null;
  if (typeof addr !== "object" || addr === null) {
    p.push("residential_address: must be an object {line1, city, postcode, country, line2?}");
  } else {
    const allowedA = ["line1", "line2", "city", "postcode", "country"];
    const extraA = Object.keys(addr).filter((k) => !allowedA.includes(k));
    if (extraA.length) p.push(`residential_address: unknown field(s) ${extraA.join(", ")}`);
    for (const k of ["line1", "city", "postcode"] as const) if (typeof addr[k] !== "string") p.push(`residential_address.${k}: must be a string`);
    if (addr.line2 !== undefined && typeof addr.line2 !== "string") p.push("residential_address.line2: must be a string");
    if (!COUNTRY(addr.country)) p.push("residential_address.country: must be a two-letter ISO 3166 code");
  }
  // national_id
  const nid = r.national_id as Record<string, unknown> | null;
  if (typeof nid !== "object" || nid === null) {
    p.push("national_id: must be an object {type, number, issuing_country, expires_on}");
  } else {
    const allowedN = ["type", "number", "issuing_country", "expires_on"];
    const extraN = Object.keys(nid).filter((k) => !allowedN.includes(k));
    if (extraN.length) p.push(`national_id: unknown field(s) ${extraN.join(", ")}`);
    if (!ID_KINDS.includes(String(nid.type))) p.push(`national_id.type: must be one of ${ID_KINDS.join(", ")}`);
    if (!NON_EMPTY(nid.number)) p.push("national_id.number: must not be empty");
    if (!COUNTRY(nid.issuing_country)) p.push("national_id.issuing_country: must be a two-letter ISO 3166 code");
    if (!DATE(nid.expires_on)) p.push("national_id.expires_on: must be a date in YYYY-MM-DD form");
  }
  // kyc
  const kyc = r.kyc as Record<string, unknown> | null;
  if (typeof kyc !== "object" || kyc === null) {
    p.push("kyc: must be an object {status, verified_on?}");
  } else {
    const allowedK = ["status", "verified_on"];
    const extraK = Object.keys(kyc).filter((k) => !allowedK.includes(k));
    if (extraK.length) p.push(`kyc: unknown field(s) ${extraK.join(", ")}`);
    if (!KYC_STATUSES.includes(String(kyc.status))) p.push(`kyc.status: must be one of ${KYC_STATUSES.join(", ")}`);
    if (kyc.verified_on !== undefined && !DATE(kyc.verified_on)) p.push("kyc.verified_on: must be a date in YYYY-MM-DD form");
    if (kyc.status === "verified" && kyc.verified_on === undefined) p.push("kyc.verified_on: is required when kyc.status is verified");
  }
  // account
  const acc = r.account as Record<string, unknown> | null;
  if (typeof acc !== "object" || acc === null) {
    p.push("account: must be an object {iban, sort_code, account_number, type, currency, opened_on, balance_cents}");
  } else {
    const allowedAc = ["iban", "sort_code", "account_number", "type", "currency", "opened_on", "balance_cents"];
    const extraAc = Object.keys(acc).filter((k) => !allowedAc.includes(k));
    if (extraAc.length) p.push(`account: unknown field(s) ${extraAc.join(", ")}`);
    for (const k of ["iban", "sort_code", "account_number"] as const) if (!NON_EMPTY(acc[k])) p.push(`account.${k}: must not be empty`);
    if (!ACCOUNT_KINDS.includes(String(acc.type))) p.push(`account.type: must be one of ${ACCOUNT_KINDS.join(", ")}`);
    if (typeof acc.currency !== "string" || !/^[A-Z]{3}$/.test(acc.currency)) p.push("account.currency: must be a three-letter ISO 4217 code, e.g. GBP");
    if (!DATE(acc.opened_on)) p.push("account.opened_on: must be a date in YYYY-MM-DD form");
    if (!INT(acc.balance_cents) || Math.abs(Number(acc.balance_cents)) > SAFE_I64) p.push("account.balance_cents: must be an integer");
  }
  // employment
  const emp = r.employment as Record<string, unknown> | null;
  if (typeof emp !== "object" || emp === null) {
    p.push("employment: must be an object {status, employer?, monthly_net_income_cents}");
  } else {
    const allowedE = ["status", "employer", "monthly_net_income_cents"];
    const extraE = Object.keys(emp).filter((k) => !allowedE.includes(k));
    if (extraE.length) p.push(`employment: unknown field(s) ${extraE.join(", ")}`);
    if (!EMPLOYMENT_STATUSES.includes(String(emp.status))) p.push(`employment.status: must be one of ${EMPLOYMENT_STATUSES.join(", ")}`);
    if (emp.employer !== undefined && typeof emp.employer !== "string") p.push("employment.employer: must be a string");
    if (!UINT(emp.monthly_net_income_cents)) p.push("employment.monthly_net_income_cents: must be a non-negative integer");
  }
  return p;
}

const KNOWN_RULES = new Set(["min_age", "residency_in", "nationality_in", "kyc_verified", "id_not_expired", "min_balance_cents", "min_monthly_income_cents", "account_open_min_months", "employed"]);
const BOOL_RULES = new Set(["kyc_verified", "id_not_expired", "employed"]);

export function validateRules(rules: unknown): Problems {
  const p: Problems = [];
  if (typeof rules !== "object" || rules === null || Array.isArray(rules)) {
    return ["rules must be a JSON object"];
  }
  const r = rules as Record<string, unknown>;
  for (const [k, v] of Object.entries(r)) {
    if (!KNOWN_RULES.has(k)) {
      p.push(`unknown rule '${k}' (supported: ${[...KNOWN_RULES].join(", ")})`);
      continue;
    }
    if (BOOL_RULES.has(k)) {
      if (v !== true) p.push(`'${k}' only accepts true — omit the rule instead of sending ${JSON.stringify(v)}`);
    } else if (k === "residency_in" || k === "nationality_in") {
      if (!Array.isArray(v) || v.length === 0 || v.some((x) => !COUNTRY(x))) {
        p.push(`'${k}' must be a non-empty array of two-letter ISO 3166 codes, e.g. ["GB", "IE"]`);
      }
    } else if (!INT(v) || (v as number) > (k === 'min_age' || k === 'account_open_min_months' ? U32_MAX : SAFE_I64) || (k !== 'min_balance_cents' && (v as number) < 0)) {
      p.push(`'${k}' must be a non-negative integer${k === "min_age" || k === "account_open_min_months" ? " (max 4294967295)" : ""}`);
    }
  }
  // The contract rejects a rules object where every rule is absent — that call would burn credits.
  if (p.length === 0 && Object.keys(r).length === 0) {
    p.push("ask at least one rule");
  }
  return p;
}
