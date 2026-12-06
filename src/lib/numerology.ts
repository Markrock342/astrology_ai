/**
 * เลขศาสตร์ (phone, plate and house numbers) and ทักษาปกรณ์ of a name, worked
 * out here so the model only interprets — it used to be left to guess sums
 * and letter groups, which it gets wrong.
 *
 * Sources (folk systems; schools differ, so the block names which is used):
 * - Digit → planet (0 has no planet) and pair labels: the common Thai
 *   numerology convention, e.g. berhora.com/numerology-basics and the pair
 *   list at 7dara.blogspot.com (2010). Labels here are our own short wording.
 * - Letter values 1–9: the table published at horo.khonkaenlink.info/name_leksat
 *   (consonants agree with dumex.co.th's table; vowels/tones differ slightly
 *   between schools).
 * - Letter → planet groups for ทักษาปกรณ์: the classical eight groups
 *   (vowels อาทิตย์, ก-ง จันทร์, จ-ญ อังคาร, ฎ-ณ พุธ, ด-น เสาร์, บ-ม พฤหัสบดี,
 *   ย-ว ราหู, ศ-ฮ ศุกร์).
 */

export const DIGIT_PLANET: Record<string, string> = {
  "0": "ไม่มีดาว (ศูนย์)",
  "1": "อาทิตย์", "2": "จันทร์", "3": "อังคาร", "4": "พุธ", "5": "พฤหัสบดี",
  "6": "ศุกร์", "7": "เสาร์", "8": "ราหู", "9": "เกตุ",
};

type Tone = "ดี" | "กลาง" | "ระวัง";
type PairInfo = { label: string; tone: Tone };

/** Unordered digit pair ("15" = "51") → label. */
const PAIRS: Record<string, PairInfo> = {
  "12": { label: "คู่มิตร ครอบครัว-หมู่คณะ", tone: "ดี" },
  "13": { label: "คู่ศัตรู ขยันแต่ร้อนแรง ปะทะง่าย", tone: "ระวัง" },
  "14": { label: "คู่สื่อสาร เจรจา ประชาสัมพันธ์", tone: "ดี" },
  "15": { label: "คู่มิตรใหญ่ ผู้ใหญ่อุปถัมภ์ เรียนรู้ไว", tone: "ดี" },
  "16": { label: "คู่สมพล เสน่ห์ มีหน้ามีตา", tone: "ดี" },
  "17": { label: "คู่ธาตุไฟ มีอำนาจแต่ต้องต่อสู้หนัก", tone: "กลาง" },
  "18": { label: "คู่เสื่อมเกียรติ ขัดลาภ ผิดหวังบ่อย", tone: "ระวัง" },
  "19": { label: "คู่เสริมบารมี", tone: "ดี" },
  "10": { label: "คู่ถูกโค่น เสียอำนาจ", tone: "ระวัง" },
  "23": { label: "คู่หวาดระแวง ใจร้อน เรื่องชู้สาว", tone: "ระวัง" },
  "24": { label: "คู่มิตรเจ้าเสน่ห์ ปฏิภาณดี", tone: "ดี" },
  "25": { label: "คู่ธาตุดิน คู่ครองเกื้อกูล", tone: "ดี" },
  "26": { label: "คู่สำราญ รักสบาย ฟุ้งเฟ้อ", tone: "กลาง" },
  "27": { label: "คู่พลัดพราก แตกหัก", tone: "ระวัง" },
  "28": { label: "คู่ผลประโยชน์ หลงเชื่อง่าย", tone: "ระวัง" },
  "29": { label: "คู่ยุ่งใจ จิตใจไม่นิ่ง", tone: "กลาง" },
  "20": { label: "คู่คิดนอกกรอบ แปรปรวน", tone: "ระวัง" },
  "34": { label: "คู่วาทะ วิชาการ แต่ปากร้าย", tone: "กลาง" },
  "35": { label: "คู่สมพล กล้าหาญ เฉียบขาด", tone: "ดี" },
  "36": { label: "คู่มิตร หนักเรื่องรักและอารมณ์", tone: "กลาง" },
  "37": { label: "คู่จองเวร ทรหด ลำบากยาว", tone: "ระวัง" },
  "38": { label: "คู่ธาตุลม เสี่ยง อบายมุข", tone: "ระวัง" },
  "39": { label: "คู่เสริมพลัง มุมานะ งานสำเร็จ", tone: "ดี" },
  "30": { label: "คู่คดีความ อุบัติเหตุ", tone: "ระวัง" },
  "45": { label: "คู่ปราชญ์ ปัญญาและคุณธรรม", tone: "ดี" },
  "46": { label: "คู่ธาตุน้ำ เสน่ห์ เจรจาดี", tone: "ดี" },
  "47": { label: "คู่สมพล โครงการใหญ่ แต่ถกเถียงแรง", tone: "กลาง" },
  "48": { label: "คู่ไหวพริบ เล่ห์เหลี่ยม", tone: "กลาง" },
  "49": { label: "คู่วาทศิลป์ พูดเก่ง", tone: "ดี" },
  "40": { label: "คู่ไร้สาระ พูดมากไม่เกิดผล", tone: "ระวัง" },
  "56": { label: "คู่โชคทรัพย์ การเงินดี", tone: "ดี" },
  "57": { label: "คู่ยืดเยื้อ ซ้ำซาก", tone: "กลาง" },
  "58": { label: "คู่โลกคู่ธรรม ค้าขาย เศรษฐกิจ", tone: "กลาง" },
  "59": { label: "คู่ลึกลับ สนใจเรื่องจิตวิญญาณ", tone: "ดี" },
  "50": { label: "คู่ครูวิเศษ สนใจศาสตร์ลึกลับ", tone: "กลาง" },
  "67": { label: "คู่ศัตรู ขมขื่น เสียเงินเสียรัก", tone: "ระวัง" },
  "68": { label: "คู่หลงระเริง โชคไม่คาดฝัน", tone: "กลาง" },
  "69": { label: "คู่วุ่นวาย เรื่องเงินและความรัก", tone: "ระวัง" },
  "60": { label: "คู่เสียทรัพย์ ระวังถูกโกง", tone: "ระวัง" },
  "78": { label: "คู่มิตรบาปเคราะห์ คบคนผิด", tone: "ระวัง" },
  "79": { label: "คู่อดทน ศรัทธา เก็บตัว", tone: "กลาง" },
  "70": { label: "คู่กรรม สันโดษ โรคเรื้อรัง", tone: "ระวัง" },
  "89": { label: "คู่ขัดลาภ งมงาย", tone: "ระวัง" },
  "80": { label: "คู่หลงผิด ยึดติด", tone: "ระวัง" },
  "90": { label: "คู่ใจเด็ด กล้าได้กล้าเสีย", tone: "กลาง" },
};

export function pairInfo(a: string, b: string): PairInfo {
  if (a === b) return { label: `เลขเบิ้ล เน้นพลัง${DIGIT_PLANET[a]}`, tone: a === "0" ? "ระวัง" : "กลาง" };
  const key = [a, b].sort((x, y) => (x === "0" ? 1 : y === "0" ? -1 : Number(x) - Number(y))).join("");
  return PAIRS[key] ?? { label: "ไม่มีในตาราง", tone: "กลาง" };
}

export type NumberAnalysis = {
  digits: string;
  sum: number;
  sumPair: PairInfo | null;
  pairs: Array<{ pair: string; label: string; tone: Tone }>;
  kalakiniDigits: string[];
};

/** Digit sum, every adjacent pair, and the birth day's กาลกิณี digit if present. */
export function analyzeNumber(raw: string, kalakiniPlanetNum?: number | null): NumberAnalysis {
  const digits = toArabic(raw).replace(/\D/g, "");
  const sum = [...digits].reduce((s, d) => s + Number(d), 0);
  const sumDigits = String(sum);
  const pairs = [];
  for (let i = 0; i + 1 < digits.length; i++) {
    const info = pairInfo(digits[i]!, digits[i + 1]!);
    pairs.push({ pair: digits.slice(i, i + 2), ...info });
  }
  const kd = kalakiniPlanetNum ? String(kalakiniPlanetNum) : null;
  return {
    digits,
    sum,
    sumPair: sumDigits.length === 2 ? pairInfo(sumDigits[0]!, sumDigits[1]!) : null,
    pairs,
    kalakiniDigits: kd && digits.includes(kd) ? [kd] : [],
  };
}

const THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙";
function toArabic(s: string): string {
  return s.replace(/[๐-๙]/g, (c) => String(THAI_DIGITS.indexOf(c)));
}

// ---------------------------------------------------------------- names

const LETTER_VALUE: Record<string, number> = {};
for (const [value, chars] of [
  [1, "กดถทภาุำฤ่"],
  [2, "ขชงบปเแู้"],
  [3, "ฆตฑฒ๋"],
  [4, "คธญรษะิโั"],
  [5, "ฉฌณนมหฎฬฮึ"],
  [6, "จลวอใ"],
  [7, "ซศสีื๊"],
  [8, "ผฝพฟย็"],
  [9, "ฏฐไ์"],
] as const) for (const c of chars) LETTER_VALUE[c] = value;

/** ทักษาปกรณ์ letter groups, keyed by planet number. */
const LETTER_PLANET: Record<string, number> = {};
for (const [planet, chars] of [
  [1, "อะาิีึืุูเแโใไำัฤฦๅ็"],
  [2, "กขฃคฅฆง"],
  [3, "จฉชซฌญ"],
  [4, "ฎฏฐฑฒณ"],
  [7, "ดตถทธน"],
  [5, "บปผฝพฟภม"],
  [8, "ยรลว"],
  [6, "ศษสหฬฮ"],
] as const) for (const c of chars) LETTER_PLANET[c] = planet;

export type TaksaRole = { taksa: string; planetNum: number };

export type NameAnalysis = {
  name: string;
  sum: number;
  sumPair: PairInfo | null;
  firstLetter: { char: string; planet: string; role: string | null } | null;
  roles: Array<{ char: string; planet: string; role: string | null }>;
  kalakiniLetters: string[];
};

export function analyzeName(name: string, taksa: TaksaRole[] = []): NameAnalysis {
  const roleOf = new Map(taksa.map((t) => [t.planetNum, t.taksa]));
  const chars = [...name].filter((c) => /[ก-๛]/.test(c));
  const sum = chars.reduce((s, c) => s + (LETTER_VALUE[c] ?? 0), 0);
  const roles = chars
    .filter((c) => LETTER_PLANET[c] !== undefined)
    .map((c) => {
      const p = LETTER_PLANET[c]!;
      return { char: c, planet: DIGIT_PLANET[String(p)]!, role: roleOf.get(p) ?? null };
    });
  const kalakini = [...new Set(roles.filter((r) => r.role === "กาลกิณี").map((r) => r.char))];
  const s = String(sum);
  return {
    name,
    sum,
    sumPair: s.length === 2 ? pairInfo(s[0]!, s[1]!) : null,
    firstLetter: roles[0] ?? null,
    roles,
    kalakiniLetters: kalakini,
  };
}

// ---------------------------------------------------------------- detection

const NUMBER_INTENT = /เบอร์|เลขที่|ทะเบียน|เลขบัญชี|เลขมงคล|ผลรวม|เลขศาสตร์|บ้านเลข/;
const NAME_INTENT = /ดูดวงชื่อ|วิเคราะห์ชื่อ|ตั้งชื่อ|เปลี่ยนชื่อ|ชื่อมงคล|ชื่อ.{0,30}(?:ดีไหม|ดีมั้ย|ดีหรือ|มงคล|กาลกิณี|เป็นยังไง|เป็นไง)|นามสกุล|ทักษาปกรณ์|อักษรกาลกิณี/;
const FILLER_TAIL = /(?:ดีไหม|ดีมั้ย|ดีหรือเปล่า|ดีหรือไม่|ดีมั๊ย|มงคลไหม|มงคลมั้ย|เป็นยังไง|เป็นไง|ได้ไหม|หน่อย|ครับ|คับ|ค่ะ|คะ|จ้า|นะ|ของผม|ของฉัน|ของหนู|ของเรา|ไหม|มั้ย)+$/;
const FILLER_HEAD = /^(?:ว่า|คือ|ของ|ผม|ฉัน|หนู|ลูก|แฟน|ใหม่|เดิม|จริง|เล่น)*/;

/** Phone/plate/house numbers the user wrote, when the question is about them. */
export function extractNumbers(question: string): string[] {
  if (!NUMBER_INTENT.test(question)) return [];
  const runs = toArabic(question).match(/\+?\d[\d\s-]{1,14}\d/g) ?? [];
  return [...new Set(runs.map((r) => r.replace(/^\+?66/, "0").replace(/\D/g, "")).filter((d) => d.length >= 3 && d.length <= 12 && !/^(?:25|19|20)\d\d$/.test(d)))];
}

/** Names after "ชื่อ" / "นามสกุล" (or in quotes) when the question is about a name. */
export function extractNames(question: string): Array<{ kind: "ชื่อ" | "นามสกุล"; name: string }> {
  if (!NAME_INTENT.test(question)) return [];
  const found: Array<{ kind: "ชื่อ" | "นามสกุล"; name: string }> = [];
  const quoted = [...question.matchAll(/["“'‘«]([ก-๛\s]{2,40})["”'’»]/g)].map((m) => m[1]!.trim());
  const re = /(นามสกุล|ชื่อ(?!เสียง|เล่น))\s*(?:ว่า|คือ|:)?\s*([ก-๛]+)/g;
  for (const m of question.matchAll(re)) {
    const kind = m[1] === "นามสกุล" ? "นามสกุล" : "ชื่อ";
    const name = m[2]!.replace(FILLER_HEAD, "").replace(FILLER_TAIL, "").replace(/นามสกุล.*$/, "");
    if ([...name].length >= 2) found.push({ kind, name });
  }
  if (!found.length) for (const q of quoted) for (const part of q.split(/\s+/).slice(0, 2)) {
    found.push({ kind: found.length ? "นามสกุล" : "ชื่อ", name: part });
  }
  return found.slice(0, 4);
}

// ---------------------------------------------------------------- prompt

export function buildNumerologyPrompt(question: string, taksa: TaksaRole[], birthDay?: string | null): string | null {
  const numbers = extractNumbers(question);
  const names = extractNames(question);
  if (!numbers.length && !names.length) return null;
  const kalakiniPlanet = taksa.find((t) => t.taksa === "กาลกิณี")?.planetNum ?? null;
  const lines = [
    "[numerology] เลขศาสตร์และทักษาปกรณ์ที่ระบบคำนวณแล้ว (ศาสตร์ตัวเลข/ชื่อ ไม่ใช่ตำแหน่งดาวในดวง — ห้ามคิดผลรวมหรือจัดกลุ่มอักษรเอง)",
    birthDay ? `วันเกิดตามทักษา: ${birthDay}${kalakiniPlanet ? ` · ดาวกาลกิณี = ${DIGIT_PLANET[String(kalakiniPlanet)]} (เลข ${kalakiniPlanet})` : ""}` : "ไม่ทราบวันเกิดตามทักษา: ข้ามเรื่องกาลกิณี",
  ];
  for (const n of numbers) {
    const a = analyzeNumber(n, kalakiniPlanet);
    const good = a.pairs.filter((p) => p.tone === "ดี").map((p) => p.pair);
    const bad = a.pairs.filter((p) => p.tone === "ระวัง").map((p) => p.pair);
    lines.push(
      `เลข ${a.digits}: ผลรวม ${a.sum}${a.sumPair ? ` (${a.sumPair.label} · ${a.sumPair.tone})` : ""}`,
      `  คู่เลขเรียงกัน: ${a.pairs.map((p) => `${p.pair}=${p.label}(${p.tone})`).join(", ")}`,
      `  สรุปคู่: ดี ${good.length} · กลาง ${a.pairs.length - good.length - bad.length} · ระวัง ${bad.length}${bad.length ? ` (${[...new Set(bad)].join(" ")})` : ""}`,
      ...(a.digits.length >= 4 ? [`  4 ตัวท้าย ${a.digits.slice(-4)} (ตำราเบอร์มือถือให้น้ำหนักมากที่สุด)`] : []),
      a.kalakiniDigits.length ? `  มีเลขกาลกิณีของวันเกิด (${a.kalakiniDigits.join(",")})` : `  ไม่มีเลขกาลกิณีของวันเกิด`,
    );
  }
  for (const { kind, name } of names) {
    const a = analyzeName(name, taksa);
    lines.push(
      `${kind} "${a.name}": ผลรวมเลขศาสตร์ ${a.sum}${a.sumPair ? ` (${a.sumPair.label} · ${a.sumPair.tone})` : ""}`,
      `  ทักษาปกรณ์รายตัวอักษร: ${a.roles.map((r) => `${r.char}=${r.planet}${r.role ? `/${r.role}` : ""}`).join(" ")}`,
      a.firstLetter?.role ? `  อักษรนำ ${a.firstLetter.char} เป็น${a.firstLetter.role}` : "",
      a.kalakiniLetters.length ? `  มีอักษรกาลกิณี: ${a.kalakiniLetters.join(" ")}` : taksa.length ? "  ไม่มีอักษรกาลกิณี" : "",
    );
  }
  return lines.filter(Boolean).join("\n");
}
