import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { BarChart, Bar, LineChart, Line, ComposedChart, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, PieChart, Pie, Cell } from "recharts";

// localStorage adapter (replaces Claude storage)
const storage = {
  async get(key) {
    const value = localStorage.getItem(key);
    if (value === null) throw new Error("Key not found");
    return { key, value };
  },
  async set(key, value) {
    localStorage.setItem(key, value);
    return { key, value };
  },
  async delete(key) {
    localStorage.removeItem(key);
    return { key, deleted: true };
  },
};

// ═══════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════
// ── 令和8年度（2026年度）年金額 ──
const FISCAL_YEAR = "令和8年度（2026年度）";
const BASIC_PENSION_FULL = 847300;   // 老齢基礎年金（満額）
const DISABILITY_1_BASIC = 1059125;  // 障害基礎年金1級
const CHILD_ADD_1_2 = 243800;        // 子の加算（1人目・2人目）
const CHILD_ADD_3 = 81300;           // 子の加算（3人目以降）
const SPOUSE_ADDITION = 243800;      // 配偶者加給年金
const WIDOW_MID_ADD = 635500;        // 中高齢寡婦加算
const DISABILITY_3_MIN = 635500;     // 障害厚生年金3級 最低保障額
const KOSEI_RATE = 5.481 / 1000;     // 報酬比例の概算乗率（簡易計算用）
const MIN_MONTHS = 300;              // 厚生年金の最低月数（短期特例）

const TODAY = new Date();
const THIS_YEAR = TODAY.getFullYear();

const HIGH_COST_MEDICAL = [
  { label: "年収約1,160万円超（ア）", min: 11600000, base: 252600, threshold: 842000, rate: 0.01, multi: 140100 },
  { label: "年収約770〜1,160万円（イ）", min: 7700000, base: 167400, threshold: 558000, rate: 0.01, multi: 93000 },
  { label: "年収約370〜770万円（ウ）", min: 3700000, base: 80100, threshold: 267000, rate: 0.01, multi: 44400 },
  { label: "年収〜約370万円（エ）", min: 1, base: 57600, threshold: 0, rate: 0, multi: 44400 },
  { label: "住民税非課税世帯（オ）", min: 0, base: 35400, threshold: 0, rate: 0, multi: 24600 },
];

const PREFECTURES = [
  { value: "tokyo", label: "東京都", factor: 1.15 },
  { value: "kanagawa", label: "神奈川県", factor: 1.10 },
  { value: "osaka", label: "大阪府", factor: 1.05 },
  { value: "aichi", label: "愛知県", factor: 1.03 },
  { value: "saitama", label: "埼玉県", factor: 1.05 },
  { value: "chiba", label: "千葉県", factor: 1.03 },
  { value: "hokkaido", label: "北海道", factor: 0.95 },
  { value: "fukuoka", label: "福岡県", factor: 0.97 },
  { value: "kumamoto", label: "熊本県", factor: 0.91 },
  { value: "miyazaki", label: "宮崎県", factor: 0.87 },
  { value: "kagoshima", label: "鹿児島県", factor: 0.88 },
  { value: "oita", label: "大分県", factor: 0.90 },
  { value: "saga", label: "佐賀県", factor: 0.87 },
  { value: "nagasaki", label: "長崎県", factor: 0.89 },
  { value: "hyogo", label: "兵庫県", factor: 1.02 },
  { value: "kyoto", label: "京都府", factor: 1.04 },
  { value: "other_metro", label: "その他（都市部）", factor: 1.0 },
  { value: "other_rural", label: "その他（地方）", factor: 0.90 },
];

const EDU_BASE = {
  public: { nursery: 22, kinder: 17, elem: 35, middle: 54, high: 51, uni: 243 },
  private: { nursery: 38, kinder: 31, elem: 166, middle: 144, high: 105, uni: 386 },
  labels: { nursery: "保育園", kinder: "幼稚園", elem: "小学校", middle: "中学校", high: "高校", uni: "大学" },
  years: { nursery: 3, kinder: 3, elem: 6, middle: 3, high: 3, uni: 4 },
};

const DISABILITY_EXAMPLES = {
  pension: [
    { grade: 1, examples: ["両眼の視力の合計が0.04以下", "両上肢の機能に著しい障害", "両下肢の機能に著しい障害", "座っていることができない程度の体幹機能障害", "精神の障害で常時介護を要する状態", "人工呼吸器を常時装着"] },
    { grade: 2, examples: ["両眼の視力の合計が0.05以上0.08以下", "一上肢の機能に著しい障害", "一下肢を足関節以上で欠損", "体幹機能に歩けない程度の障害", "精神の障害で日常生活が著しく制限される", "人工透析を受けている（一部）"] },
    { grade: 3, examples: ["両眼の視力が0.1以下", "一上肢の3大関節のうち2関節が動かない", "一下肢の3大関節のうち2関節が動かない", "脊柱の機能に著しい障害", "精神の障害で労働が著しく制限される"] },
  ],
  certificate: [
    { grade: "1級", examples: ["両眼の視力がそれぞれ0.01以下", "両上肢の機能を全廃", "両下肢の機能を全廃", "体幹機能障害により座位不可", "心臓機能障害1級（ペースメーカー植込み等）"] },
    { grade: "2級", examples: ["両眼の視力がそれぞれ0.02以上0.03以下", "両上肢のすべての指を欠く", "両下肢を大腿の1/2以上で欠く", "心臓機能障害（人工弁置換等）"] },
    { grade: "3級", examples: ["両眼の視力がそれぞれ0.04以上0.07以下", "一上肢の全廃", "一下肢の全廃", "音声・言語機能の著しい障害"] },
    { grade: "4級", examples: ["両眼の視力がそれぞれ0.08以上0.1以下", "一下肢を大腿の1/2以上で欠く", "音声・言語機能の著しい障害（喉頭摘出）", "心臓機能障害（CRT等）"] },
  ],
};

const fmt = (n) => Math.round(n).toLocaleString();
const fmtMan = (n) => `${Math.round(n / 10000)}万円`;
const calcAge = (y, m, d) => {
  if (!y) return 0;
  const bd = new Date(y, (m || 1) - 1, d || 1);
  let age = TODAY.getFullYear() - bd.getFullYear();
  if (TODAY < new Date(TODAY.getFullYear(), bd.getMonth(), bd.getDate())) age--;
  return Math.max(age, 0);
};
const childStage = (age) => {
  if (age < 0) return "未誕生";
  if (age < 3) return "🍼 乳幼児";
  if (age < 6) return "🌷 園児";
  if (age < 12) return "🎒 小学生";
  if (age < 15) return "📖 中学生";
  if (age < 18) return "🏫 高校生";
  if (age < 22) return "🎓 大学生";
  return "🧑 社会人";
};
const getChildAge = (ch) => ch.ageOnly ? (ch.ageManual || 0) : calcAge(ch.birthY, ch.birthM, ch.birthD);

// ═══════════════════════════════════════
// RESPONSIVE
// ═══════════════════════════════════════
function useScreen() {
  const [w, setW] = useState(window.innerWidth);
  useEffect(() => { const f = () => setW(window.innerWidth); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  return { w, mob: w < 640, tab: w >= 640 && w < 1024, desk: w >= 1024, compact: w < 1024 };
}

// ═══════════════════════════════════════
// CALCULATIONS
// ═══════════════════════════════════════
function calcKosei(income, months) {
  const std = Math.min(Math.max(income / 12, 88000), 650000);
  return std * KOSEI_RATE * Math.max(months, MIN_MONTHS);
}

// 子の判定：18歳到達年度末（3月31日）基準
const isEligibleChild = (ch) => {
  const age = getChildAge(ch);
  const today = new Date();
  const fy = today.getMonth() < 3 ? today.getFullYear() - 1 : today.getFullYear(); // 年度判定
  const birthY = ch.ageOnly ? (TODAY.getFullYear() - (ch.ageManual || 0)) : (ch.birthY || TODAY.getFullYear());
  const turnsAge18InFY = fy - birthY >= 18;
  // 18歳年度末 ＝ 18歳になる年度の3月31日まで
  // 簡易判定: age < 18 または (age === 18 かつ today < その年度の3月31日)
  if (age < 18) return true;
  if (age === 18 && today.getMonth() < 3) return true; // 1-3月は前年度末まで
  return false;
};

function calcSurvivor(inp) {
  const { selfAge, income, spouseAge, children, empType, parentType, gender } = inp;
  const eligible = children.filter(c => isEligibleChild(c)).length;
  let basic = 0;
  if (eligible > 0) { basic = BASIC_PENSION_FULL; for (let i = 0; i < eligible; i++) basic += i < 2 ? CHILD_ADD_1_2 : CHILD_ADD_3; }

  let kosei = 0;
  let koseiEligible = false;
  if (empType !== "self") {
    kosei = calcKosei(income, Math.max((selfAge - 22) * 12, 0)) * 0.75;
    const hasSpouse = parentType === "couple";
    if (hasSpouse) {
      const survivorIsWife = gender === "male";
      const survivorIsHusband = gender === "female";
      if (survivorIsWife) {
        koseiEligible = true; // 妻は原則受給可能
      } else if (survivorIsHusband) {
        koseiEligible = spouseAge >= 55 || eligible > 0; // 夫は55歳以上 or 子あり
      }
    } else {
      // ひとり親 → 子が受給
      koseiEligible = eligible > 0;
    }
  }

  const hasSpouse = parentType === "couple";
  const survivorIsWife = hasSpouse && gender === "male";
  let widowAdd = 0;
  if (survivorIsWife && spouseAge >= 40 && spouseAge < 65 && eligible === 0 && empType !== "self" && koseiEligible) widowAdd = WIDOW_MID_ADD;
  const youngWidowLimit = survivorIsWife && spouseAge < 30 && eligible === 0;

  // 受給権がない場合はkoseiとwidowAddをtotalに含めない
  const effectiveKosei = koseiEligible ? kosei : 0;
  const total = basic + effectiveKosei + widowAdd;
  return { basic, kosei: effectiveKosei, koseiCalc: kosei, widowAdd, total, childCount: eligible, yearly: total, monthly: total / 12, youngWidowLimit, survivorIsWife, koseiEligible };
}

function calcDisability(inp) {
  const { selfAge, income, children, empType, parentType, spouseAge } = inp;
  const eligible = children.filter(c => isEligibleChild(c)).length;
  const hasSpouseUnder65 = parentType === "couple" && (spouseAge || 0) < 65;
  return [1, 2, 3].map(grade => {
    let basic = 0;
    if (grade <= 2) { basic = grade === 1 ? DISABILITY_1_BASIC : BASIC_PENSION_FULL; for (let i = 0; i < eligible; i++) basic += i < 2 ? CHILD_ADD_1_2 : CHILD_ADD_3; }
    let kosei = 0, spAdd = 0;
    if (empType !== "self") {
      const base = calcKosei(income, Math.max((selfAge - 22) * 12, 0));
      if (grade === 1) { kosei = base * 1.25; spAdd = hasSpouseUnder65 ? SPOUSE_ADDITION : 0; }
      else if (grade === 2) { kosei = base; spAdd = hasSpouseUnder65 ? SPOUSE_ADDITION : 0; }
      else kosei = Math.max(base, DISABILITY_3_MIN);
    }
    return { grade, basic, kosei, spAdd, total: basic + kosei + spAdd };
  });
}

function calcOldAge(inp) {
  const { income, empType, retireAge = 65, useNenkinTeikibin, nenkinBasic, nenkinKosei } = inp;
  if (useNenkinTeikibin && (nenkinBasic || nenkinKosei)) {
    const basic = nenkinBasic || 0;
    const kosei = nenkinKosei || 0;
    return { basic, kosei, total: basic + kosei, monthly: (basic + kosei) / 12, source: "teikibin" };
  }
  const wy = Math.max(retireAge - 22, 0);
  const basic = BASIC_PENSION_FULL * (Math.min(wy * 12, 480) / 480);
  let kosei = 0;
  if (empType !== "self") kosei = calcKosei(income, wy * 12);
  return { basic, kosei, total: basic + kosei, monthly: (basic + kosei) / 12, source: "estimate" };
}

function calcSicknessAllowance(income) {
  const stdMonthly = Math.min(Math.max(Math.round(income / 12 / 10000) * 10000, 58000), 1390000);
  const daily = Math.round(stdMonthly / 30 * 2 / 3);
  return { stdMonthly, daily, monthly: daily * 30, maxMonths: 18, totalMax: daily * 30 * 18 };
}

function calcHighMedical(income, medCost) {
  const tier = HIGH_COST_MEDICAL.find(t => income >= t.min);
  if (!tier) return { limit: 0, tier: "", selfPay: 0 };
  let limit = tier.base;
  if (tier.rate > 0 && medCost > tier.threshold) limit += (medCost - tier.threshold) * tier.rate;
  limit = Math.round(limit);
  const selfPay = Math.round(medCost * 0.3);
  return { limit, tier: tier.label, multi: tier.multi, selfPay, refund: Math.max(selfPay - limit, 0) };
}

// ── 手取り計算（税金・社会保険料控除） ──
function calcEmploymentDeduction(income) {
  // 給与所得控除（令和8年分・最低保障額74万円の特例適用）
  let deduction;
  if (income <= 1625000) deduction = 740000;
  else if (income <= 1800000) deduction = income * 0.4 - 100000;
  else if (income <= 3600000) deduction = income * 0.3 + 80000;
  else if (income <= 6600000) deduction = income * 0.2 + 440000;
  else if (income <= 8500000) deduction = income * 0.1 + 1100000;
  else deduction = 1950000;
  return Math.max(deduction, 740000); // 令和8年特例：最低保障74万円
}

function getBasicDeduction(totalIncome) {
  // 基礎控除（令和8年分・本則62万+特例加算）
  // R8/R9は時限措置で特例加算あり。合計所得489万以下=62万+42万=104万
  // 489万超〜655万以下は特例対象個人（19歳未満扶養親族あり等）のみ+5万=67万
  // 本ツールでは簡略化のため全員に67万を適用（多くの利用者が子育て世帯のため）
  if (totalIncome <= 4890000) return 1040000;   // 104万円（62万+特例42万）
  if (totalIncome <= 6550000) return 670000;    // 67万円（62万+特例5万・特例対象個人）
  if (totalIncome <= 23500000) return 620000;   // 62万円（本則のみ）
  if (totalIncome <= 24000000) return 480000;   // 段階的減額
  if (totalIncome <= 24500000) return 320000;
  if (totalIncome <= 25000000) return 160000;
  return 0;
}

function calcSocialInsurance(income, empType) {
  if (empType === "self") {
    const kokuhoRate = 0.10;
    const kokunenkin = 215040; // 令和8年度 月額17,920円×12
    return Math.round(income * kokuhoRate + kokunenkin);
  }
  const monthly = income / 12;
  const healthRate = 0.05;    // 健康保険料（被保険者負担分）概算5%
  const pensionRate = 0.0915; // 厚生年金（被保険者負担分）18.3%の半分
  const empInsRate = 0.005;   // 雇用保険料（令和8年度・一般事業・被保険者負担 5/1000）
  const health = Math.min(monthly, 1390000) * healthRate * 12;
  const pension = Math.min(monthly, 650000) * pensionRate * 12;
  const empIns = income * empInsRate;
  return Math.round(health + pension + empIns);
}

function calcIncomeTax(taxableIncome) {
  // 所得税の速算表
  if (taxableIncome <= 0) return 0;
  if (taxableIncome <= 1950000) return taxableIncome * 0.05;
  if (taxableIncome <= 3300000) return taxableIncome * 0.10 - 97500;
  if (taxableIncome <= 6950000) return taxableIncome * 0.20 - 427500;
  if (taxableIncome <= 9000000) return taxableIncome * 0.23 - 636000;
  if (taxableIncome <= 18000000) return taxableIncome * 0.33 - 1536000;
  if (taxableIncome <= 40000000) return taxableIncome * 0.40 - 2796000;
  return taxableIncome * 0.45 - 4796000;
}

function calcNetIncome(inp) {
  const income = inp.income || 0;
  const carAllowance = (inp.carAllowance || 0) * 12;
  const carTaxable = inp.carAllowanceTaxable === true;
  const rentalGross = inp.rentalIncome || 0;
  const rentalExpRate = (inp.rentalExpenseRate || 30) / 100;
  const rentalNet = Math.round(rentalGross * (1 - rentalExpRate));

  const salaryTotal = income + (carTaxable ? carAllowance : 0); // 課税の場合のみ給与に加算
  const totalGross = income + carAllowance + rentalGross; // 手取り計算は全額含む
  if (totalGross <= 0) return { net: 0, socialIns: 0, incomeTax: 0, residentTax: 0, deductions: {}, rate: 0, carAllowanceAnn: 0, rentalNet: 0 };

  // 1. 社会保険料（給与部分のみ対象、不動産所得は対象外）
  const socialIns = calcSocialInsurance(salaryTotal, inp.empType);

  // 2. 給与所得控除（給与+車両借上げに適用）
  const empDeduction = inp.empType === "self" ? 0 : calcEmploymentDeduction(salaryTotal);

  // 3. 所得金額（給与所得＋不動産所得）
  const salaryIncome = Math.max(salaryTotal - empDeduction, 0);
  const shotoku = salaryIncome + rentalNet;

  // 4. 所得控除の合計（令和8年分）
  const basicDeduction = getBasicDeduction(shotoku);
  let spouseDeduction = 0;
  if (inp.parentType === "couple") {
    const spInc = inp.spouseIncome || 0;
    // 令和8年分：配偶者の合計所得62万円以下（給与のみなら136万円以下）→配偶者控除38万
    // 配偶者特別控除は段階的に減少
    const spShotoku = spInc <= 1360000 ? Math.max(spInc - 740000, 0) : Math.max(spInc - calcEmploymentDeduction(spInc), 0);
    if (spShotoku <= 620000) spouseDeduction = 380000;       // 配偶者控除（所得62万以下）
    else if (spShotoku <= 950000) spouseDeduction = 360000;
    else if (spShotoku <= 1000000) spouseDeduction = 310000;
    else if (spShotoku <= 1050000) spouseDeduction = 260000;
    else if (spShotoku <= 1100000) spouseDeduction = 210000;
    else if (spShotoku <= 1150000) spouseDeduction = 160000;
    else if (spShotoku <= 1200000) spouseDeduction = 110000;
    else if (spShotoku <= 1250000) spouseDeduction = 60000;
    else if (spShotoku <= 1330000) spouseDeduction = 30000;
    // 本人の合計所得が900万超だと段階的に減額
    if (shotoku > 10000000) spouseDeduction = 0;
    else if (shotoku > 9500000) spouseDeduction = Math.round(spouseDeduction * 0.5);
    else if (shotoku > 9000000) spouseDeduction = Math.round(spouseDeduction * 0.67);
  }

  let dependentDeduction = 0;
  (inp.children || []).forEach(ch => {
    const age = getChildAge(ch);
    if (age >= 16 && age < 19) dependentDeduction += 380000;   // 一般扶養
    else if (age >= 19 && age < 23) dependentDeduction += 630000; // 特定扶養
    else if (age >= 23) dependentDeduction += 380000;
    // 16歳未満は扶養控除なし（児童手当の対象）
  });

  const ideco = inp.ideco || 0;
  const totalDeductions = socialIns + basicDeduction + spouseDeduction + dependentDeduction + (ideco * 12);

  // 5. 課税所得
  const taxableIncome = Math.max(shotoku - totalDeductions, 0);

  // 6. 所得税
  let incomeTax = Math.round(calcIncomeTax(taxableIncome) * 1.021);
  const housingCredit = inp.housingLoanCredit || 0;
  incomeTax = Math.max(incomeTax - housingCredit, 0);

  // 7. 住民税
  const residentTaxable = Math.max(shotoku - (socialIns + 430000 + spouseDeduction + dependentDeduction + (ideco * 12)), 0);
  let residentTax = Math.round(residentTaxable * 0.10 + 5000);
  const housingCreditRes = Math.min(housingCredit * 0.05, 97500);
  residentTax = Math.max(residentTax - housingCreditRes, 0);

  // 8. 手取り
  const totalTax = socialIns + incomeTax + residentTax;
  const net = totalGross - totalTax;

  return {
    net: Math.round(net),
    socialIns: Math.round(socialIns),
    incomeTax: Math.round(incomeTax),
    residentTax: Math.round(residentTax),
    totalTax: Math.round(totalTax),
    rate: Math.round(totalTax / totalGross * 100 * 10) / 10,
    carAllowanceAnn: carAllowance,
    rentalNet,
    totalGross,
    deductions: {
      empDeduction, basicDeduction, spouseDeduction, dependentDeduction,
      ideco: ideco * 12, socialIns,
    },
    taxableIncome: Math.round(taxableIncome),
  };
}

function calcEdu(children, pref) {
  const factor = PREFECTURES.find(p => p.value === pref)?.factor || 1.0;
  return children.map((ch, i) => {
    const p = ch.eduPath || "public";
    const costs = EDU_BASE[p];
    const stages = Object.keys(costs).map(k => ({ stage: EDU_BASE.labels[k], total: Math.round(costs[k] * 10000 * factor), years: EDU_BASE.years[k] }));
    return { idx: i, name: ch.name || `第${i + 1}子`, path: p, stages, grandTotal: stages.reduce((s, x) => s + x.total, 0), age: getChildAge(ch) };
  });
}

function calcCoverage(inp, survivor) {
  const { income, spouseIncome = 0, children, expenses, parentType, housingLoan, debts } = inp;
  const youngest = children.length > 0 ? Math.min(...children.map(c => getChildAge(c))) : 0;
  const years = children.length > 0 ? Math.max(22 - youngest, 0) : 0;

  const monthlyExp = Object.values(expenses).reduce((s, v) => s + (v || 0), 0);
  const afterLiving = monthlyExp * 0.7 * 12 * years;
  const totalEdu = calcEdu(children, inp.prefecture).reduce((s, c) => s + c.grandTotal, 0);
  const other = 5000000;

  let housingNeed = 0;
  if (housingLoan.hasDanshin) {
    housingNeed = 0; // 団信でローン消える
  } else {
    housingNeed = (housingLoan.monthly || 0) * 12 * Math.min(years, housingLoan.remainYears || 0);
  }

  const debtTotal = (debts || []).reduce((s, d) => s + ((d.monthly || 0) * 12 * (d.remainYears || 0)), 0);
  const totalExpense = afterLiving + totalEdu + other + housingNeed + debtTotal;

  const pensionYears = Math.min(years, children.length > 0 ? 18 - youngest : 0);
  const totalPension = survivor.yearly * Math.max(pensionYears, 0);
  const totalSpouse = parentType === "couple" ? spouseIncome * years : 0;
  const totalIncome = totalPension + totalSpouse;

  return {
    totalExpense, totalIncome, gap: Math.max(totalExpense - totalIncome, 0),
    breakdown: { living: afterLiving, edu: totalEdu, housing: housingNeed, debt: debtTotal, other },
    incomeBreakdown: { pension: totalPension, spouse: totalSpouse },
    years, hasDanshin: housingLoan.hasDanshin,
  };
}

// ── 退職金の税計算 ──
function calcRetirementTax(amount, serviceYears) {
  if (!amount || amount <= 0) return { net: 0, tax: 0, deduction: 0 };
  const yrs = Math.max(Math.ceil(serviceYears || 1), 1); // 1年未満の端数は切上げ
  const rawDeduction = yrs <= 20 ? 400000 * yrs : 8000000 + 700000 * (yrs - 20);
  const deduction = Math.max(rawDeduction, 800000); // 最低80万円保障
  const taxableRetirement = Math.max((amount - deduction) / 2, 0);
  const incomeTax = Math.round(calcIncomeTax(taxableRetirement) * 1.021);
  const residentTax = Math.round(taxableRetirement * 0.10);
  const tax = incomeTax + residentTax;
  return { net: amount - tax, tax, deduction: Math.round(deduction), taxableRetirement: Math.round(taxableRetirement) };
}

// ── 児童手当（2024年12月改正後） ──
function calcChildAllowanceYear(children, year) {
  let total = 0;
  const childCount = children.length;
  children.forEach((ch, idx) => {
    const age = getChildAge(ch) + year;
    if (age < 0 || age >= 18) return; // 高校生年代末まで
    const isThirdOrMore = idx >= 2;
    if (age < 3) {
      total += isThirdOrMore ? 30000 * 12 : 15000 * 12;
    } else {
      total += isThirdOrMore ? 30000 * 12 : 10000 * 12;
    }
  });
  return total;
}

// ── 介護費用の概算 ──
function calcCareCost(type) {
  // 厚労省「介護給付費等実態統計」等を参考にした月額概算
  const costs = {
    none: { label: "なし", monthly: 0 },
    home_light: { label: "在宅（軽度）", monthly: 50000 },
    home_heavy: { label: "在宅（重度）", monthly: 100000 },
    facility: { label: "施設入所", monthly: 150000 },
  };
  return costs[type] || costs.none;
}

// ── 相続税の概算 ──
function calcInheritanceTax(totalAssets, heirs) {
  const heirCount = Math.max(heirs || 1, 1);
  const basicDeduction = 30000000 + 6000000 * heirCount;
  const taxableBase = Math.max(totalAssets - basicDeduction, 0);
  if (taxableBase <= 0) return { tax: 0, basicDeduction, taxableBase: 0, effective: 0 };
  // 法定相続分で按分して速算
  const perHeir = taxableBase / heirCount;
  let taxPerHeir = 0;
  if (perHeir <= 10000000) taxPerHeir = perHeir * 0.10;
  else if (perHeir <= 30000000) taxPerHeir = perHeir * 0.15 - 500000;
  else if (perHeir <= 50000000) taxPerHeir = perHeir * 0.20 - 2000000;
  else if (perHeir <= 100000000) taxPerHeir = perHeir * 0.30 - 7000000;
  else if (perHeir <= 200000000) taxPerHeir = perHeir * 0.40 - 17000000;
  else if (perHeir <= 300000000) taxPerHeir = perHeir * 0.45 - 27000000;
  else if (perHeir <= 600000000) taxPerHeir = perHeir * 0.50 - 42000000;
  else taxPerHeir = perHeir * 0.55 - 72000000;
  const totalTax = Math.round(taxPerHeir * heirCount);
  return { tax: totalTax, basicDeduction, taxableBase, effective: Math.round(totalTax / totalAssets * 100 * 10) / 10 };
}

// ── NISA試算 ──
function calcNISA(monthlyInvest, years, rate, existingNisa = 0) {
  const annual = monthlyInvest * 12;
  const maxAnnual = 3600000; // 年間360万
  const lifetimeMax = 18000000; // 生涯1800万
  const effectiveAnnual = Math.min(annual, maxAnnual);
  const mr = rate / 100 / 12;
  let nisaBalance = existingNisa;
  let taxableBalance = 0;
  let totalInvested = existingNisa;
  const data = [];
  for (let y = 0; y <= years; y++) {
    if (y > 0) {
      const monthlyNisa = totalInvested + effectiveAnnual <= lifetimeMax ? effectiveAnnual / 12 : Math.max((lifetimeMax - totalInvested) / 12, 0);
      const monthlyTaxable = monthlyInvest - monthlyNisa;
      for (let m = 0; m < 12; m++) {
        nisaBalance = nisaBalance * (1 + mr) + monthlyNisa;
        taxableBalance = taxableBalance * (1 + mr) + Math.max(monthlyTaxable, 0);
      }
      totalInvested += effectiveAnnual;
    }
    const nisaGain = nisaBalance - Math.min(totalInvested, lifetimeMax);
    const taxableGain = taxableBalance - Math.max(totalInvested - lifetimeMax, 0);
    const taxSaved = Math.round(Math.max(nisaGain, 0) * 0.20315);
    data.push({ year: y, nisaBalance: Math.round(nisaBalance), taxableBalance: Math.round(taxableBalance), totalInvested: Math.round(totalInvested), taxSaved });
  }
  return { data, finalNisa: Math.round(nisaBalance), finalTaxable: Math.round(taxableBalance), totalTaxSaved: data.length > 0 ? data[data.length - 1].taxSaved : 0 };
}

function genCashFlow(inp) {
  const { selfAge, income, spouseIncome = 0, expenses, children, retireAge = 65, parentType,
          raiseRate = 0, bonusMonths = 0, savings = 0, spouseRetireAge = 60, lifeEvents = [] } = inp;
  const data = [];
  const baseAnnExp = Object.values(expenses).reduce((s, v) => s + (v || 0), 0) * 12;
  const annHousing = (inp.housingLoan.monthly || 0) * 12;
  const prefFactor = PREFECTURES.find(p => p.value === inp.prefecture)?.factor || 1.0;
  const spEmpType = inp.spouseEmpType || "employee";
  const spEffective = (spEmpType === "homemaker" || spEmpType === "part_no") ? "self" : spEmpType === "part" ? "employee" : spEmpType;

  let cumSavings = savings || 0;
  const spAge = inp.spouseAge || 0;

  for (let y = 0; y <= Math.min(90 - selfAge, 55); y++) {
    const ca = selfAge + y;
    const spCurrentAge = spAge + y;

    // 本人収入（昇給考慮）
    const growthFactor = Math.pow(1 + (raiseRate || 0) / 100, Math.min(y, Math.max(retireAge - selfAge, 0)));
    const baseIncome = ca < retireAge ? income * growthFactor : 0;
    const bonus = ca < retireAge ? (income * growthFactor / 12) * (bonusMonths || 0) : 0;
    const grossSelf = baseIncome + bonus;
    const carAnn = ca < retireAge ? (inp.carAllowance || 0) * 12 : 0;
    const carTaxable = inp.carAllowanceTaxable === true;

    // 不動産収入（退職後も継続）
    const rentalGross = inp.rentalIncome || 0;
    const rentalExpRate = (inp.rentalExpenseRate || 30) / 100;
    const rentalNet = Math.round(rentalGross * (1 - rentalExpRate));

    // 配偶者収入
    const spRetire = spouseRetireAge || 60;
    const spWorking = parentType === "couple" && spouseIncome > 0 && spCurrentAge < spRetire;
    const spGrowth = Math.pow(1 + (raiseRate || 0) / 100, Math.min(y, Math.max(spRetire - spAge, 0)));
    const grossSpouse = spWorking ? spouseIncome * spGrowth : 0;

    // 年金
    const selfPension = ca >= 65 ? calcOldAge(inp).total : 0;
    let spousePension = 0;
    if (parentType === "couple" && spCurrentAge >= 65) {
      if (inp.spouseUseNenkin && (inp.spouseNenkinBasic || inp.spouseNenkinKosei)) {
        spousePension = (inp.spouseNenkinBasic || 0) + (inp.spouseNenkinKosei || 0);
      } else {
        spousePension = calcOldAge({ income: spouseIncome, empType: spEffective, retireAge: spRetire }).total;
      }
    }

    // 手取り計算
    // 課税の場合: carAllowanceを給与に含めて計算 → calcNetIncomeのnetに含まれる
    // 非課税の場合: carAllowanceを給与に含めず → netに別途加算
    const taxableIncome = grossSelf + (carTaxable ? carAnn : 0);
    const selfNet = (taxableIncome > 0 || rentalGross > 0) ? calcNetIncome({ ...inp, income: taxableIncome, carAllowance: 0, rentalIncome: rentalGross, rentalExpenseRate: inp.rentalExpenseRate || 30 }).net : 0;
    const nonTaxableCar = carTaxable ? 0 : carAnn;
    const spouseNet = grossSpouse > 0 ? calcNetIncome({ ...inp, income: grossSpouse, empType: spEffective, ideco: 0, housingLoanCredit: 0, parentType: "single", children: [], carAllowance: 0, rentalIncome: 0 }).net : 0;
    const netWork = selfNet + nonTaxableCar + spouseNet;
    const netPension = selfPension + spousePension;

    // 児童手当
    const childAllowance = calcChildAllowanceYear(children, y);

    // 退職金（退職年齢時に一括）
    const retirementNet = (ca === retireAge && (inp.retirementBenefit || 0) > 0)
      ? calcRetirementTax(inp.retirementBenefit, Math.max(retireAge - 22, 0)).net : 0;

    const totalIncome = netWork + netPension + childAllowance + retirementNet;
    const grossTotal = grossSelf + carAnn + grossSpouse + rentalGross;

    // 支出（インフレ率考慮）
    const inflationRate = inp.inflationRate || 0;
    const inflationFactor = Math.pow(1 + inflationRate / 100, y);
    const livingFactor = ca >= retireAge ? 0.75 : 1.0;
    const annLiving = baseAnnExp * livingFactor * inflationFactor;

    // 介護費用（設定年齢以降）
    const careStartAge = inp.careStartAge || 80;
    const careCost = ca >= careStartAge ? (calcCareCost(inp.careType || "none").monthly * 12 * inflationFactor) : 0;

    let edu = 0;
    children.forEach(ch => {
      const a = getChildAge(ch) + y;
      const c = EDU_BASE[ch.eduPath || "public"];
      if (a >= 0 && a < 3) edu += c.nursery * 10000 * prefFactor / 3;
      else if (a >= 3 && a < 6) edu += c.kinder * 10000 * prefFactor / 3;
      else if (a >= 6 && a < 12) edu += c.elem * 10000 * prefFactor / 6;
      else if (a >= 12 && a < 15) edu += c.middle * 10000 * prefFactor / 3;
      else if (a >= 15 && a < 18) edu += c.high * 10000 * prefFactor / 3;
      else if (a >= 18 && a < 22) edu += c.uni * 10000 * prefFactor / 4;
    });

    const hLoan = y < (inp.housingLoan.remainYears || 0) ? annHousing : 0;

    // その他借入の年間返済額
    let debtPayments = 0;
    (inp.debts || []).forEach(d => {
      if ((d.monthly || 0) > 0 && y < (d.remainYears || 0)) {
        debtPayments += (d.monthly || 0) * 12;
      }
    });

    // ライフイベント支出
    const eventCost = lifeEvents.filter(e => e.age === ca).reduce((s, e) => s + (e.amount || 0), 0);
    const eventNames = lifeEvents.filter(e => e.age === ca).map(e => e.name).join("、");

    const totalExpense = annLiving + hLoan + debtPayments + edu + careCost + eventCost;
    const balance = totalIncome - totalExpense;
    cumSavings += balance;

    data.push({
      age: ca, year: THIS_YEAR + y,
      income: Math.round(totalIncome / 10000),
      grossIncome: Math.round(grossTotal / 10000),
      pension: Math.round((selfPension + spousePension) / 10000),
      expense: Math.round(totalExpense / 10000),
      living: Math.round(annLiving / 10000),
      edu: Math.round(edu / 10000),
      loan: Math.round((hLoan + debtPayments) / 10000),
      event: Math.round(eventCost / 10000),
      eventName: eventNames,
      balance: Math.round(balance / 10000),
      savings: Math.round(cumSavings / 10000),
    });
  }
  return data;
}

// ═══════════════════════════════════════
// STYLES
// ═══════════════════════════════════════
const C = { bg: "#0f172a", card: "#1e293b", border: "#334155", primary: "#38bdf8", secondary: "#a78bfa", accent: "#f472b6", success: "#34d399", warning: "#fbbf24", danger: "#f87171", text: "#f1f5f9", textMuted: "#94a3b8", textDim: "#64748b", inputBg: "#0f172a", info: "#0ea5e9" };
const CC = ["#38bdf8", "#a78bfa", "#f472b6", "#34d399", "#fbbf24", "#f87171"];
const cardS = { background: C.card, borderRadius: 12, padding: 16, border: `1px solid ${C.border}` };
const ttS = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, color: C.text, fontSize: 12 };
const infoBoxS = { padding: "10px 12px", borderRadius: 8, background: "rgba(14,165,233,0.08)", border: `1px solid rgba(14,165,233,0.2)`, fontSize: 11, color: C.info, lineHeight: 1.6, marginBottom: 14 };

// ═══════════════════════════════════════
// SHARED COMPONENTS
// ═══════════════════════════════════════
function Inp({ label, type = "text", value, onChange, suffix, options, min, max, step, placeholder, small }) {
  const s = { width: "100%", padding: small ? "7px 10px" : "9px 11px", borderRadius: 7, border: `1px solid ${C.border}`, background: C.inputBg, color: C.text, fontSize: small ? 12 : 13, outline: "none", boxSizing: "border-box" };
  return (
    <div style={{ marginBottom: small ? 8 : 10 }}>
      {label && <label style={{ display: "block", fontSize: 11, color: C.textMuted, marginBottom: 3, fontWeight: 500 }}>{label}</label>}
      <div style={{ position: "relative" }}>
        {options ? <select style={{ ...s, appearance: "none", cursor: "pointer" }} value={value} onChange={e => onChange(e.target.value)}>{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          : <input style={s} type={type} value={value} min={min} max={max} step={step} placeholder={placeholder} onChange={e => onChange(type === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value)} />}
        {suffix && <span style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", color: C.textDim, fontSize: 11 }}>{suffix}</span>}
      </div>
    </div>
  );
}

function Stat({ label, value, sub, color = C.primary, icon, compact }) {
  return (
    <div style={{ ...cardS, textAlign: "center", flex: 1, minWidth: compact ? 105 : 130, padding: compact ? 9 : 14 }}>
      {icon && <div style={{ fontSize: compact ? 15 : 18, marginBottom: 2 }}>{icon}</div>}
      <div style={{ fontSize: 10, color: C.textMuted, marginBottom: 2, fontWeight: 500 }}>{label}</div>
      <div style={{ fontSize: compact ? 15 : 18, fontWeight: 700, color }}>{value}</div>
      {sub && <div style={{ fontSize: 9, color: C.textDim, marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

function STable({ headers, rows, compact }) {
  return (
    <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", minWidth: compact ? 260 : "auto" }}>
        <thead><tr>{headers.map((h, i) => <th key={i} style={{ padding: compact ? "4px 5px" : "6px 9px", textAlign: i === 0 ? "left" : "right", fontSize: compact ? 10 : 11, color: C.textMuted, borderBottom: `1px solid ${C.border}`, fontWeight: 600, background: C.bg, whiteSpace: "nowrap" }}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((cells, ri) => <tr key={ri}>{cells.map((cell, ci) => <td key={ci} style={{ padding: compact ? "4px 5px" : "6px 9px", textAlign: ci === 0 ? "left" : "right", fontSize: compact ? 11 : 12, color: C.text, borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" }}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function Title({ children, icon }) {
  return <h3 style={{ fontSize: 14, fontWeight: 700, color: C.text, margin: "0 0 10px 0", display: "flex", alignItems: "center", gap: 7 }}>{icon && <span>{icon}</span>}{children}</h3>;
}

function InfoBox({ children }) { return <div style={infoBoxS}>ℹ️ {children}</div>; }
function WarnBox({ children }) { return <div style={{ ...infoBoxS, background: "rgba(251,191,36,0.08)", borderColor: "rgba(251,191,36,0.2)", color: C.warning }}>⚠ {children}</div>; }
function Divider() { return <div style={{ borderTop: `1px solid ${C.border}`, margin: "12px 0" }} />; }

// ═══════════════════════════════════════
// TABS
// ═══════════════════════════════════════
function SurvivorTab({ inp, sc }) {
  const r = useMemo(() => calcSurvivor(inp), [inp]);
  const pie = [r.basic > 0 && { name: "基礎", value: r.basic }, r.kosei > 0 && { name: "厚生", value: r.kosei }, r.widowAdd > 0 && { name: "寡婦", value: r.widowAdd }].filter(Boolean);

  // 受給期間の計算
  const duration = useMemo(() => {
    const childAges = inp.children.map(c => getChildAge(c)).filter(a => a < 18);
    const youngestAge = childAges.length > 0 ? Math.min(...childAges) : null;
    const oldestAge = childAges.length > 0 ? Math.max(...childAges) : null;
    const hasSpouse = inp.parentType === "couple";
    const spAge = inp.spouseAge || 0;

    const items = [];

    // 遺族基礎年金
    if (youngestAge !== null) {
      const yearsLeft = Math.max(18 - youngestAge, 0);
      const endNote = yearsLeft > 0 ? `末子が18歳年度末まで（残り約${yearsLeft}年）` : "末子が既に18歳以上のため対象外";
      items.push({ label: "遺族基礎年金", duration: endNote, amount: r.basic, color: C.primary, active: yearsLeft > 0 });
    } else {
      items.push({ label: "遺族基礎年金", duration: "18歳未満の子がいないため対象外", amount: 0, color: C.textDim, active: false });
    }

    // 子の加算
    if (childAges.length > 0) {
      const details = inp.children.map(c => {
        const age = getChildAge(c);
        const left = Math.max(18 - age, 0);
        return { name: c.name || "子", age, left, stage: childStage(age) };
      }).filter(c => c.age < 18);
      if (details.length > 0) {
        items.push({ label: "子の加算", duration: "各子が18歳年度末まで", children: details, color: C.secondary, active: true });
      }
    }

    // 遺族厚生年金
    if (inp.empType !== "self") {
      if (hasSpouse) {
        let koseiDuration = "";
        let koseiActive = true;
        if (r.youngWidowLimit) {
          koseiDuration = "30歳未満の子のない妻のため5年間の有期給付";
        } else if (r.survivorIsWife) {
          koseiDuration = "妻は原則生涯受給（再婚・65歳以後は老齢厚生年金との調整あり）";
        } else {
          // 夫が遺族の場合
          const childAgesUnder18 = inp.children.map(c => getChildAge(c)).filter(a => a < 18);
          if (spAge >= 55) {
            koseiDuration = "夫は55歳以上のため受給権あり（60歳から支給開始、65歳以後は老齢厚生年金との調整あり）";
          } else if (childAgesUnder18.length > 0) {
            const youngestChild = Math.min(...childAgesUnder18);
            const yearsLeft = Math.max(18 - youngestChild, 0);
            koseiDuration = `夫は55歳未満ですが、遺族基礎年金の受給権がある間（末子18歳年度末まで・残り約${yearsLeft}年）は遺族厚生年金も受給できます。その後は受給権を失います。`;
          } else {
            koseiDuration = "夫は55歳未満で子もいないため、遺族厚生年金の受給権はありません";
            koseiActive = false;
          }
        }
        items.push({ label: "遺族厚生年金", duration: koseiDuration, amount: r.kosei, color: C.success, active: koseiActive });
      } else if (youngestAge !== null) {
        const yearsLeft = Math.max(18 - youngestAge, 0);
        items.push({ label: "遺族厚生年金", duration: `末子が18歳年度末まで（残り約${yearsLeft}年）`, amount: r.kosei, color: C.success, active: yearsLeft > 0 });
      }
    }

    // 中高齢寡婦加算（妻のみ）
    if (r.widowAdd > 0 && r.survivorIsWife) {
      const start = Math.max(40, spAge);
      const yearsLeft = Math.max(65 - start, 0);
      items.push({ label: "中高齢寡婦加算", duration: `妻が40歳〜65歳まで（残り約${yearsLeft}年）。妻のみの制度です。`, amount: r.widowAdd, color: C.warning, active: true });
    }

    // 総受給見込額
    let totalEstimate = 0;
    if (youngestAge !== null && r.basic > 0) {
      totalEstimate += r.basic * Math.max(18 - youngestAge, 0);
    }
    if (inp.empType !== "self" && r.koseiEligible && r.kosei > 0) {
      if (hasSpouse) {
        if (r.youngWidowLimit) {
          totalEstimate += r.kosei * 5; // 30歳未満の子なし妻は5年
        } else if (r.survivorIsWife) {
          // 妻は原則生涯受給
          const spouseLifeYears = Math.max(85 - spAge, 0);
          totalEstimate += r.kosei * spouseLifeYears;
        } else if (spAge >= 55) {
          // 夫55歳以上は60歳から生涯受給
          const startAge = Math.max(spAge, 60);
          totalEstimate += r.kosei * Math.max(85 - startAge, 0);
        } else if (youngestAge !== null) {
          // 夫55歳未満＋子あり → 末子18歳まで
          totalEstimate += r.kosei * Math.max(18 - youngestAge, 0);
        }
      } else if (youngestAge !== null) {
        totalEstimate += r.kosei * Math.max(18 - youngestAge, 0);
      }
    }
    if (r.widowAdd > 0 && r.survivorIsWife) {
      totalEstimate += r.widowAdd * Math.max(65 - Math.max(40, spAge), 0);
    }

    return { items, totalEstimate };
  }, [inp, r]);

  return (<div>
    <Title icon="🛡️">遺族年金シミュレーション</Title>
    <InfoBox>被保険者が亡くなった場合に、遺族（配偶者や子）が受け取れる公的年金です（{FISCAL_YEAR}の額）。遺族基礎年金は18歳到達年度末までの子がいる場合に支給され、遺族厚生年金は厚生年金加入者の遺族に支給されます。{inp.parentType !== "couple" && "ひとり親の場合、お子様が直接受給者となります。"}</InfoBox>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
      <Stat label="年額" value={fmtMan(r.total)} icon="📅" compact={sc.compact} />
      <Stat label="月額" value={`${fmt(Math.round(r.monthly))}円`} color={C.success} icon="💰" compact={sc.compact} />
      <Stat label="対象の子" value={`${r.childCount}人`} color={C.secondary} icon="👶" compact={sc.compact} />
    </div>
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
      <div style={{ ...cardS, flex: 1, minWidth: 220 }}>
        <STable compact={sc.compact} headers={["項目", "年額"]} rows={[
          ["遺族基礎年金", `${fmt(r.basic)}円`],
          ...(inp.empType !== "self" ? [["遺族厚生年金", `${fmt(r.kosei)}円`]] : []),
          ...(r.widowAdd > 0 ? [["中高齢寡婦加算", `${fmt(r.widowAdd)}円`]] : []),
          [<strong>合計</strong>, <strong style={{ color: C.primary }}>{fmt(r.total)}円</strong>],
        ]} />
        {inp.empType === "self" && <WarnBox>自営業（国民年金のみ）の方は遺族厚生年金は受給対象外です</WarnBox>}
        {r.youngWidowLimit && <WarnBox>30歳未満で子のない妻の遺族厚生年金は5年間の有期給付です</WarnBox>}
        <div style={{ marginTop: 8, padding: 8, borderRadius: 6, background: C.bg, fontSize: 9, color: C.textDim, lineHeight: 1.6 }}>
          ※「子」には18歳到達年度末までの子のほか、20歳未満で障害等級1級・2級の子も含まれます。
          ※{FISCAL_YEAR}の年金額に基づく概算です。報酬比例部分は簡易計算（乗率{KOSEI_RATE * 1000}/1000）のため、実際の額とは異なります。
        </div>
      </div>
      {pie.length > 0 && <div style={{ flex: 1, minWidth: 170 }}><ResponsiveContainer width="100%" height={180}><PieChart><Pie data={pie} cx="50%" cy="50%" outerRadius={sc.mob ? 55 : 65} dataKey="value" label={({ name, percent }) => `${name}${(percent * 100).toFixed(0)}%`} fontSize={10}>{pie.map((_, i) => <Cell key={i} fill={CC[i]} />)}</Pie><Tooltip formatter={v => `${fmt(v)}円`} contentStyle={ttS} /></PieChart></ResponsiveContainer></div>}
    </div>

    {/* 受給期間セクション */}
    <div style={{ ...cardS, marginTop: 14 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 10 }}>📅 受給期間の目安</div>
      {duration.items.map((item, i) => (
        <div key={i} style={{ padding: "8px 10px", marginBottom: 6, borderRadius: 8, background: item.active ? C.bg : "transparent", border: `1px solid ${item.active ? C.border : "transparent"}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 2 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: item.active ? item.color : C.textDim }}>{item.label}</span>
            {item.amount > 0 && <span style={{ fontSize: 11, color: C.textMuted }}>年額 {fmt(item.amount)}円</span>}
          </div>
          <div style={{ fontSize: 11, color: item.active ? C.textMuted : C.textDim }}>{item.duration}</div>
          {item.children && (
            <div style={{ marginTop: 4, paddingLeft: 8 }}>
              {item.children.map((ch, j) => (
                <div key={j} style={{ fontSize: 10, color: C.textMuted, display: "flex", gap: 8, marginTop: 2 }}>
                  <span>{ch.name}（{ch.age}歳・{ch.stage}）</span>
                  <span style={{ color: C.primary }}>→ あと約{ch.left}年</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
      {duration.totalEstimate > 0 && (
        <div style={{ marginTop: 8, padding: "8px 10px", borderRadius: 8, background: "rgba(56,189,248,0.06)", border: `1px solid rgba(56,189,248,0.15)` }}>
          <div style={{ fontSize: 11, color: C.textMuted }}>受給総額の概算（現在の年金額が続いた場合）</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: C.primary, marginTop: 2 }}>{fmtMan(duration.totalEstimate)}</div>
          <div style={{ fontSize: 9, color: C.textDim, marginTop: 2 }}>※ 子の加算終了等による減額は簡易的に反映。配偶者は平均寿命85歳で試算。</div>
        </div>
      )}
    </div>
  </div>);
}

function DisabilityTab({ inp, sc }) {
  const g = useMemo(() => calcDisability(inp), [inp]);
  const [showEx, setShowEx] = useState(false);

  // 受給期間の計算
  const duration = useMemo(() => {
    const childAges = inp.children.map(c => getChildAge(c)).filter(a => a < 18);
    const youngestAge = childAges.length > 0 ? Math.min(...childAges) : null;
    const hasSpouse = inp.parentType === "couple";
    const spAge = inp.spouseAge || 0;
    const selfAge = inp.selfAge || 0;

    const items = [];

    // 障害基礎年金本体
    items.push({
      label: "障害基礎年金（1級・2級）",
      duration: "障害状態が続く限り受給（65歳以降は障害基礎年金＋老齢厚生年金など有利な組み合わせを選択可能）",
      note: "有期認定の場合は1〜5年ごとに診断書提出が必要",
      color: C.primary, active: true
    });

    // 障害厚生年金本体
    if (inp.empType !== "self") {
      items.push({
        label: "障害厚生年金（1〜3級）",
        duration: "障害状態が続く限り受給",
        note: "3級に該当しない場合でも障害手当金（一時金）の対象となる場合あり",
        color: C.success, active: true
      });
    }

    // 子の加算
    if (youngestAge !== null) {
      const yearsLeft = Math.max(18 - youngestAge, 0);
      const childDetails = inp.children.map(c => {
        const age = getChildAge(c);
        const left = Math.max(18 - age, 0);
        return { name: c.name || "子", age, left, stage: childStage(age) };
      }).filter(c => c.age < 18);

      items.push({
        label: "子の加算（1級・2級）",
        duration: `末子が18歳年度末まで（残り約${yearsLeft}年）`,
        children: childDetails,
        color: C.secondary, active: yearsLeft > 0
      });
    }

    // 配偶者加給年金（生計維持する65歳未満の配偶者がいる場合のみ）
    if (hasSpouse && inp.empType !== "self" && spAge < 65) {
      const yearsLeft = Math.max(65 - spAge, 0);
      items.push({
        label: "配偶者加給年金（1級・2級）",
        duration: `配偶者が65歳になるまで（残り約${yearsLeft}年）`,
        note: "生計維持する65歳未満の配偶者がいる場合に加算。65歳到達後は振替加算へ。独身の方には加算されません。",
        color: C.warning, active: yearsLeft > 0
      });
    }

    // 更新のタイミング目安
    const reviewNote = selfAge < 65
      ? `次回の障害状態確認は認定時に指定（永久認定の場合は不要）。65歳以降は障害基礎＋老齢厚生など有利な組み合わせを選択可能。`
      : `65歳以降は老齢年金との併給調整が適用されます（障害基礎年金＋老齢厚生年金等の組み合わせ可能）。`;

    return { items, reviewNote };
  }, [inp]);

  return (<div>
    <Title icon="🏥">障害年金シミュレーション</Title>
    <InfoBox>病気やケガで一定の障害状態になった場合に受け取れる年金です。障害基礎年金は1級・2級、障害厚生年金は1〜3級があります。初診日に加入していた制度によって受給できる年金が異なります。</InfoBox>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
      {g.map(x => <Stat key={x.grade} label={`${x.grade}級`} value={fmtMan(x.total)} sub={`月${fmt(Math.round(x.total / 12))}円`} color={x.grade === 1 ? C.danger : x.grade === 2 ? C.warning : C.success} compact={sc.compact} />)}
    </div>
    <div style={cardS}>
      <STable compact={sc.compact} headers={["項目", "1級", "2級", "3級"]} rows={[
        ["障害基礎年金", ...g.map(x => `${fmt(x.basic)}円`)],
        ...(inp.empType !== "self" ? [["障害厚生年金", ...g.map(x => `${fmt(x.kosei)}円`)], ["配偶者加給", ...g.map(x => `${fmt(x.spAdd)}円`)]] : []),
        [<strong>合計</strong>, ...g.map(x => <strong style={{ color: C.primary }}>{fmt(x.total)}円</strong>)],
      ]} />
      {inp.empType === "self" && <WarnBox>自営業は障害基礎年金（1級・2級）のみ対象。3級は厚生年金加入者のみ。</WarnBox>}
    </div>

    {/* 受給期間セクション */}
    <div style={{ ...cardS, marginTop: 14 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 10 }}>📅 受給期間・加算の目安</div>
      {duration.items.map((item, i) => (
        <div key={i} style={{ padding: "8px 10px", marginBottom: 6, borderRadius: 8, background: item.active ? C.bg : "transparent", border: `1px solid ${item.active ? C.border : "transparent"}` }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: item.active ? item.color : C.textDim, marginBottom: 2 }}>{item.label}</div>
          <div style={{ fontSize: 11, color: item.active ? C.textMuted : C.textDim }}>{item.duration}</div>
          {item.note && <div style={{ fontSize: 10, color: C.textDim, marginTop: 2 }}>💡 {item.note}</div>}
          {item.children && (
            <div style={{ marginTop: 4, paddingLeft: 8 }}>
              {item.children.map((ch, j) => (
                <div key={j} style={{ fontSize: 10, color: C.textMuted, display: "flex", gap: 8, marginTop: 2 }}>
                  <span>{ch.name}（{ch.age}歳・{ch.stage}）</span>
                  <span style={{ color: C.primary }}>→ あと約{ch.left}年</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
      <div style={{ marginTop: 6, padding: "6px 10px", borderRadius: 6, background: "rgba(56,189,248,0.06)", fontSize: 10, color: C.textMuted, lineHeight: 1.6 }}>
        ⏰ {duration.reviewNote}
      </div>
    </div>

    <div style={{ marginTop: 16 }}>
      <button onClick={() => setShowEx(!showEx)} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, color: C.primary, padding: "8px 14px", cursor: "pointer", fontSize: 12, fontWeight: 600, width: "100%" }}>
        {showEx ? "▲ 認定事例を閉じる" : "▼ 障害年金・障害者手帳の等級認定事例を見る"}
      </button>
      {showEx && (
        <div style={{ marginTop: 12 }}>
          <div style={cardS}>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 8 }}>障害年金の等級認定事例</div>
            {DISABILITY_EXAMPLES.pension.map(d => (
              <div key={d.grade} style={{ marginBottom: 10 }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: d.grade === 1 ? C.danger : d.grade === 2 ? C.warning : C.success, marginBottom: 4 }}>{d.grade}級</div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 11, color: C.textMuted, lineHeight: 1.8 }}>
                  {d.examples.map((e, i) => <li key={i}>{e}</li>)}
                </ul>
              </div>
            ))}
          </div>
          <div style={{ ...cardS, marginTop: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 8 }}>障害者手帳（身体）の等級事例</div>
            <div style={{ padding: "8px 10px", borderRadius: 8, background: "rgba(248,113,113,0.08)", border: "1px solid rgba(248,113,113,0.2)", fontSize: 11, color: C.danger, marginBottom: 10, lineHeight: 1.6 }}>
              ⚠ 障害年金の等級と障害者手帳の等級は<strong>別の制度・別の基準</strong>です。手帳の等級がそのまま年金の等級になるわけではありません（日本年金機構も明示）。
            </div>
            {DISABILITY_EXAMPLES.certificate.map(d => (
              <div key={d.grade} style={{ marginBottom: 10 }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: C.secondary, marginBottom: 4 }}>{d.grade}</div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 11, color: C.textMuted, lineHeight: 1.8 }}>
                  {d.examples.map((e, i) => <li key={i}>{e}</li>)}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  </div>);
}

function OldAgeTab({ inp, sc }) {
  const r = useMemo(() => calcOldAge(inp), [inp]);
  const estimated = useMemo(() => calcOldAge({ ...inp, useNenkinTeikibin: false }), [inp]);
  const comp = useMemo(() => [60, 65, 70, 75].map(ra => {
    const rate = ra < 65 ? 1 - (65 - ra) * 0.004 : ra > 65 ? 1 + (ra - 65) * 0.007 : 1;
    return { age: ra, yearly: Math.round(r.total * rate), monthly: Math.round(r.total * rate / 12), rate: Math.round(rate * 100) };
  }), [r]);
  const isTeikibin = r.source === "teikibin";
  return (<div>
    <Title icon="🏖️">老齢年金シミュレーション</Title>
    <InfoBox>
      65歳から受給できる公的年金です。
      {isTeikibin
        ? `ねんきん定期便の「${inp.nenkinType === "actual" ? "加入実績額" : "65歳見込額"}」を使用した金額です。繰上げ・繰下げ受給の比較にも反映されています。${inp.nenkinType === "actual" ? "※加入実績額のため、今後の加入分を含めた実際の受給額はこれより大きくなります。" : ""}`
        : `${FISCAL_YEAR}の年金額で年収と加入期間から概算しています。報酬比例部分は簡易計算のため実際とは異なります。より正確な金額は「ねんきん定期便」の情報を条件入力に入力してください。`}
    </InfoBox>

    {isTeikibin && (
      <div style={{ padding: "8px 12px", borderRadius: 8, background: "rgba(52,211,153,0.08)", border: "1px solid rgba(52,211,153,0.2)", fontSize: 11, color: C.success, marginBottom: 12 }}>
        📬 ねんきん定期便の「{inp.nenkinType === "actual" ? "加入実績額" : "65歳見込額"}」を使用中
      </div>
    )}

    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
      <Stat label="年額（65歳）" value={fmtMan(r.total)} icon="📅" compact={sc.compact} />
      <Stat label="月額" value={`${fmt(Math.round(r.monthly))}円`} color={C.success} icon="💰" compact={sc.compact} />
    </div>

    <div style={cardS}>
      <div style={{ fontSize: 11, fontWeight: 600, color: C.textMuted, marginBottom: 6 }}>年金内訳（65歳受給開始）</div>
      <STable compact={sc.compact} headers={["項目", isTeikibin ? "定期便の額" : "概算額"]} rows={[
        ["老齢基礎年金", `${fmt(r.basic)}円`],
        ...(r.kosei > 0 ? [["老齢厚生年金", `${fmt(r.kosei)}円`]] : []),
        [<strong>合計</strong>, <strong style={{ color: C.primary }}>{fmt(r.total)}円</strong>],
      ]} />
    </div>

    {isTeikibin && (
      <div style={{ ...cardS, marginTop: 12 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: C.textMuted, marginBottom: 6 }}>📊 概算値との比較</div>
        <STable compact={sc.compact} headers={["項目", "定期便", "概算", "差額"]} rows={[
          ["基礎年金", `${fmt(r.basic)}円`, `${fmt(estimated.basic)}円`,
            <span style={{ color: r.basic >= estimated.basic ? C.success : C.danger }}>{r.basic >= estimated.basic ? "+" : ""}{fmt(r.basic - estimated.basic)}円</span>],
          ["厚生年金", `${fmt(r.kosei)}円`, `${fmt(estimated.kosei)}円`,
            <span style={{ color: r.kosei >= estimated.kosei ? C.success : C.danger }}>{r.kosei >= estimated.kosei ? "+" : ""}{fmt(r.kosei - estimated.kosei)}円</span>],
          [<strong>合計</strong>, <strong>{fmt(r.total)}円</strong>, `${fmt(estimated.total)}円`,
            <strong style={{ color: r.total >= estimated.total ? C.success : C.danger }}>{r.total >= estimated.total ? "+" : ""}{fmt(r.total - estimated.total)}円</strong>],
        ]} />
      </div>
    )}

    <div style={{ ...cardS, marginTop: 12 }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: C.textMuted, marginBottom: 6 }}>受給開始年齢別の比較</div>
      <STable compact={sc.compact} headers={["開始", "支給率", "年額", "月額"]} rows={comp.map(c => [`${c.age}歳`, <span style={{ color: c.rate >= 100 ? C.success : C.warning }}>{c.rate}%</span>, `${fmt(c.yearly)}円`, `${fmt(c.monthly)}円`])} />
      <div style={{ marginTop: 8, padding: 8, borderRadius: 6, background: C.bg, fontSize: 10, color: C.textMuted }}>💡 繰上げ：1月あたり0.4%減額 ／ 繰下げ：1月あたり0.7%増額</div>
    </div>

    <div style={{ ...cardS, marginTop: 12 }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: C.textMuted, marginBottom: 6 }}>📊 損益分岐点（累計受給額の比較）</div>
      <InfoBox>何歳まで生きれば繰下げが得になるかを示すグラフです。線が交差する年齢が損益分岐点です。</InfoBox>
      {(() => {
        const breakEvenData = [];
        for (let age = 60; age <= 95; age++) {
          const row = { age };
          [60, 65, 70, 75].forEach(start => {
            const rt = start < 65 ? 1 - (65 - start) * 0.004 : start > 65 ? 1 + (start - 65) * 0.007 : 1;
            const annualPension = r.total * rt;
            row[`s${start}`] = age >= start ? Math.round((age - start) * annualPension / 10000) : 0;
          });
          breakEvenData.push(row);
        }
        return (
          <ResponsiveContainer width="100%" height={sc.mob ? 220 : 260}>
            <LineChart data={breakEvenData}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.border} />
              <XAxis dataKey="age" tick={{ fill: C.textMuted, fontSize: 9 }} label={{ value: "歳", position: "insideBottomRight", fill: C.textMuted, fontSize: 9 }} />
              <YAxis tick={{ fill: C.textMuted, fontSize: 9 }} unit="万" />
              <Tooltip contentStyle={ttS} formatter={v => `${v}万円`} />
              <Legend wrapperStyle={{ fontSize: 9 }} />
              <Line type="monotone" dataKey="s60" name="60歳開始" stroke={C.warning} strokeWidth={1.5} dot={false} />
              <Line type="monotone" dataKey="s65" name="65歳開始" stroke={C.primary} strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="s70" name="70歳開始" stroke={C.success} strokeWidth={1.5} dot={false} />
              <Line type="monotone" dataKey="s75" name="75歳開始" stroke={C.secondary} strokeWidth={1.5} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        );
      })()}
    </div>
  </div>);
}

function SicknessTab({ inp, sc }) {
  const r = useMemo(() => calcSicknessAllowance(inp.income), [inp.income]);
  return (<div>
    <Title icon="🤒">傷病手当金シミュレーション</Title>
    <InfoBox>健康保険の被保険者が病気やケガで連続3日以上仕事を休み、給与が支払われない場合に、4日目から最長18ヶ月間支給されます。支給額は標準報酬日額の2/3です。国民健康保険（自営業等）には原則この制度はありません。</InfoBox>
    {inp.empType === "self" ? (
      <WarnBox>自営業（国民健康保険）の方は傷病手当金の対象外です。所得補償保険等の民間保険をご検討ください。</WarnBox>
    ) : (
      <>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
          <Stat label="日額" value={`${fmt(r.daily)}円`} icon="📅" compact={sc.compact} />
          <Stat label="月額概算" value={`${fmt(r.monthly)}円`} color={C.success} icon="💰" compact={sc.compact} />
          <Stat label="最大受給額" value={fmtMan(r.totalMax)} sub="18ヶ月分" color={C.secondary} icon="📊" compact={sc.compact} />
        </div>
        <div style={cardS}>
          <STable compact={sc.compact} headers={["項目", "金額"]} rows={[
            ["標準報酬月額", `${fmt(r.stdMonthly)}円`],
            ["標準報酬日額", `${fmt(Math.round(r.stdMonthly / 30))}円`],
            ["支給日額（2/3）", `${fmt(r.daily)}円`],
            ["月額概算（30日）", `${fmt(r.monthly)}円`],
            ["最長支給期間", "18ヶ月（通算）"],
            [<strong>最大総受給額</strong>, <strong style={{ color: C.primary }}>{fmt(r.totalMax)}円</strong>],
          ]} />
          <div style={{ marginTop: 8, padding: 8, borderRadius: 6, background: C.bg, fontSize: 10, color: C.textMuted }}>
            💡 待期期間3日間は連続していれば有給・土日祝でも成立します。給与が支払われる期間は傷病手当金との差額支給となります。算定は直近12ヶ月の標準報酬月額の平均が基準です。
          </div>
        </div>
      </>
    )}
  </div>);
}

const BED_COST_BY_REGION = [
  { value: "tokyo", label: "東京都", individual: 10000, semi: 5000, four: 2500 },
  { value: "kanagawa", label: "神奈川県", individual: 8500, semi: 4000, four: 2000 },
  { value: "osaka", label: "大阪府", individual: 7500, semi: 3800, four: 1800 },
  { value: "aichi", label: "愛知県", individual: 7000, semi: 3500, four: 1500 },
  { value: "fukuoka", label: "福岡県", individual: 5500, semi: 2800, four: 1200 },
  { value: "hokkaido", label: "北海道", individual: 5000, semi: 2500, four: 1000 },
  { value: "miyazaki", label: "宮崎県", individual: 3500, semi: 2000, four: 800 },
  { value: "kagoshima", label: "鹿児島県", individual: 3800, semi: 2200, four: 900 },
  { value: "kumamoto", label: "熊本県", individual: 4000, semi: 2200, four: 1000 },
  { value: "other_metro", label: "その他（都市部）", individual: 6500, semi: 3200, four: 1500 },
  { value: "other_rural", label: "その他（地方）", individual: 4000, semi: 2000, four: 800 },
];

function MedicalTab({ inp, sc, setInp }) {
  const items = inp.medicalItems || [{ name: "診察・検査", cost: 300000 }, { name: "手術", cost: 500000 }, { name: "入院（14日間）", cost: 200000 }];
  const totalMed = items.reduce((s, it) => s + (it.cost || 0), 0);
  const r = useMemo(() => calcHighMedical(inp.income, totalMed), [inp.income, totalMed]);
  const addItem = () => setInp(p => ({ ...p, medicalItems: [...(p.medicalItems || []), { name: "", cost: 0 }] }));
  const removeItem = (i) => setInp(p => ({ ...p, medicalItems: (p.medicalItems || []).filter((_, j) => j !== i) }));
  const updateItem = (i, f, v) => setInp(p => { const n = [...(p.medicalItems || [])]; n[i] = { ...n[i], [f]: v }; return { ...p, medicalItems: n }; });

  // 対象外費用の試算
  const [bedRegion, setBedRegion] = useState(inp.prefecture === "miyazaki" ? "miyazaki" : inp.prefecture === "kagoshima" ? "kagoshima" : "other_rural");
  const [bedType, setBedType] = useState("four");
  const [stayDays, setStayDays] = useState(14);
  const bedData = BED_COST_BY_REGION.find(b => b.value === bedRegion) || BED_COST_BY_REGION[10];
  const bedDaily = bedType === "individual" ? bedData.individual : bedType === "semi" ? bedData.semi : bedData.four;

  const mealDaily = 1530; // 510円×3食（一般所得・令和7年4月改定）
  const dailyGoods = 500;  // 日用品・衣類等
  const docFee = 5000;     // 文書料（診断書等）

  const bedTotal = bedDaily * stayDays;
  const mealTotal = mealDaily * stayDays;
  const goodsTotal = dailyGoods * stayDays;
  const nonCoveredTotal = bedTotal + mealTotal + goodsTotal + docFee;

  return (<div>
    <Title icon="💊">高額療養費シミュレーション</Title>
    <InfoBox>1ヶ月の医療費が高額になった場合、自己負担限度額を超えた分が払い戻される制度です。事前に「限度額適用認定証」を取得すれば窓口での支払いを限度額までに抑えられます。</InfoBox>

    <div style={{ ...cardS, marginBottom: 14 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: C.text, marginBottom: 8 }}>医療費明細を入力</div>
      {items.map((it, i) => (
        <div key={i} style={{ display: "flex", gap: 6, marginBottom: 6, alignItems: "flex-end" }}>
          <div style={{ flex: 2 }}><Inp label={i === 0 ? "項目" : undefined} value={it.name} onChange={v => updateItem(i, "name", v)} placeholder="例: 手術" small /></div>
          <div style={{ flex: 1 }}><Inp label={i === 0 ? "10割金額" : undefined} type="number" value={it.cost} onChange={v => updateItem(i, "cost", v)} suffix="円" step={10000} small /></div>
          <button onClick={() => removeItem(i)} style={{ background: "none", border: "none", color: C.danger, cursor: "pointer", fontSize: 14, padding: "4px", marginBottom: 8 }}>✕</button>
        </div>
      ))}
      <button onClick={addItem} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, color: C.primary, padding: "5px 10px", cursor: "pointer", fontSize: 11, fontWeight: 600 }}>＋ 項目追加</button>
      <div style={{ marginTop: 8, fontSize: 12, color: C.text }}>医療費合計（10割）：<strong style={{ color: C.primary }}>{fmt(totalMed)}円</strong></div>
    </div>

    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
      <Stat label="3割負担額" value={`${fmt(r.selfPay)}円`} color={C.warning} icon="💳" compact={sc.compact} />
      <Stat label="自己負担限度額" value={`${fmt(r.limit)}円`} icon="🏷️" compact={sc.compact} />
      <Stat label="払戻し額" value={`${fmt(r.refund)}円`} color={C.success} icon="✨" compact={sc.compact} />
    </div>
    <div style={cardS}>
      <STable compact={sc.compact} headers={["区分", "限度額", "多数回"]} rows={HIGH_COST_MEDICAL.map((t, i) => {
        const on = inp.income >= t.min && (i === 0 || inp.income < HIGH_COST_MEDICAL[i - 1].min);
        return [<span style={{ color: on ? C.primary : C.text, fontWeight: on ? 700 : 400 }}>{on ? "▶ " : ""}{t.label}</span>, t.rate > 0 ? `${fmt(t.base)}円+1%` : `${fmt(t.base)}円`, `${fmt(t.multi)}円`];
      })} />
      <div style={{ marginTop: 8, padding: 8, borderRadius: 6, background: C.bg, fontSize: 10, color: C.textMuted, lineHeight: 1.6 }}>
        💡 多数回該当：直近12ヶ月で3回以上→4回目以降の限度額が適用<br/>
        ※ 上表は70歳未満・3割負担の場合です。6歳未満は2割、70〜74歳は原則2割（現役並み所得者3割）、75歳以上は原則1割（一定所得者2割、現役並み3割）と窓口負担が異なります。<br/>
        ※ 70歳以上は外来上限や世帯合算のルールが別途あります。
      </div>
    </div>

    {/* 高額療養費の対象外費用 */}
    <div style={{ ...cardS, marginTop: 14 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 8 }}>🏥 高額療養費の対象外となる費用（全額自己負担）</div>
      <InfoBox>以下の費用は高額療養費制度の対象外で、全額自己負担です。入院時の実際の出費はこれらを含めて考える必要があります。</InfoBox>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        <div style={{ flex: 1, minWidth: sc.mob ? "100%" : 120 }}>
          <Inp label="地域" value={bedRegion} onChange={setBedRegion} options={BED_COST_BY_REGION} small />
        </div>
        <div style={{ flex: 1, minWidth: sc.mob ? "48%" : 100 }}>
          <Inp label="病室タイプ" value={bedType} onChange={setBedType} options={[
            { value: "none", label: "大部屋（差額なし）" },
            { value: "four", label: "4人部屋" },
            { value: "semi", label: "2人部屋" },
            { value: "individual", label: "個室" },
          ]} small />
        </div>
        <div style={{ flex: 1, minWidth: sc.mob ? "48%" : 80 }}>
          <Inp label="入院日数" type="number" value={stayDays} onChange={setStayDays} suffix="日" min={1} max={180} small />
        </div>
      </div>

      <STable compact={sc.compact} headers={["項目", "単価/日", `${stayDays}日間`, "備考"]} rows={[
        [
          "差額ベッド代",
          bedType === "none" ? "0円" : `${fmt(bedDaily)}円`,
          bedType === "none" ? "0円" : <span style={{ color: C.warning }}>{fmt(bedTotal)}円</span>,
          bedType === "none" ? "大部屋は差額なし" : `${bedData.label}の${bedType === "individual" ? "個室" : bedType === "semi" ? "2人部屋" : "4人部屋"}平均`
        ],
        [
          "入院時食事代",
          `${fmt(mealDaily)}円`,
          `${fmt(mealTotal)}円`,
          "一般所得：510円/食×3食（令和7年4月〜）"
        ],
        [
          "日用品・衣類等",
          `${fmt(dailyGoods)}円`,
          `${fmt(goodsTotal)}円`,
          "パジャマ・タオル等"
        ],
        [
          "文書料（診断書等）",
          "—",
          `${fmt(docFee)}円`,
          "保険請求用等"
        ],
        [
          <strong>対象外費用 合計</strong>,
          "—",
          <strong style={{ color: C.danger }}>{fmt(bedType === "none" ? mealTotal + goodsTotal + docFee : nonCoveredTotal)}円</strong>,
          ""
        ],
      ]} />

      <Divider />
      <div style={{ fontSize: 12, fontWeight: 600, color: C.text, marginBottom: 6 }}>💰 入院時の実質負担額（概算）</div>
      {(() => {
        const actualMedical = Math.min(r.selfPay, r.limit); // 保険診療分の実負担
        const actualNonCov = bedType === "none" ? mealTotal + goodsTotal + docFee : nonCoveredTotal;
        const actualTotal = actualMedical + actualNonCov;
        return (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Stat label="保険診療分負担" value={`${fmt(actualMedical)}円`} icon="🏷️" compact={sc.compact} />
            <Stat label="対象外費用" value={`${fmt(actualNonCov)}円`} color={C.warning} icon="🏥" compact={sc.compact} />
            <Stat label="合計（実質負担）" value={`${fmt(actualTotal)}円`} color={C.danger} icon="📋" compact={sc.compact} />
          </div>
        );
      })()}

      <div style={{ marginTop: 10, padding: 8, borderRadius: 6, background: C.bg, fontSize: 9, color: C.textDim, lineHeight: 1.6 }}>
        ※ 差額ベッド代は地域・病院により大きく異なります。上記は厚生労働省「選定療養に係る報告状況」等を参考にした概算平均です。<br/>
        ※ 大部屋（6人部屋等）を選択すれば差額ベッド代は不要です。病院都合で個室になった場合も支払い不要なケースがあります。<br/>
        ※ 食事代は住民税非課税世帯は240円/食（90日超の長期入院は190円/食）、70歳以上の低所得者Ⅰは110円/食（据え置き）に減額されます（令和7年4月〜）。<br/>
        ※ 先進医療を受ける場合はさらに高額な自己負担が発生する可能性があります（数十万〜数百万円）。
      </div>
    </div>
  </div>);
}

function EducationTab({ inp, setInp, sc }) {
  const results = useMemo(() => calcEdu(inp.children, inp.prefecture), [inp.children, inp.prefecture]);
  const total = results.reduce((s, c) => s + c.grandTotal, 0);
  const toggle = (i, p) => setInp(prev => { const ch = [...prev.children]; ch[i] = { ...ch[i], eduPath: p }; return { ...prev, children: ch }; });
  const setPref = (v) => setInp(p => ({ ...p, prefecture: v }));
  const prefLabel = PREFECTURES.find(p => p.value === inp.prefecture)?.label || "";
  const chartData = Object.keys(EDU_BASE.labels).map(k => { const row = { stage: EDU_BASE.labels[k] }; results.forEach(c => { const st = c.stages.find(s => s.stage === EDU_BASE.labels[k]); if (st) row[c.name] = Math.round(st.total / 10000); }); return row; });

  if (!inp.children.length) return <div><Title icon="🎓">教育費</Title><div style={{ ...cardS, textAlign: "center", color: C.textMuted, padding: 28 }}>お子様を追加してください</div></div>;
  return (<div>
    <Title icon="🎓">教育費シミュレーション</Title>
    <InfoBox>幼稚園から大学までの教育費概算です。都道府県により費用は異なります（{prefLabel}の地域係数を適用中）。文部科学省「子供の学習費調査」等を基にした概算値です。</InfoBox>
    <div style={{ maxWidth: 260, marginBottom: 12 }}>
      <Inp label="都道府県" value={inp.prefecture} onChange={setPref} options={PREFECTURES} />
    </div>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
      {results.map((c, i) => (
        <div key={i} style={{ ...cardS, flex: 1, minWidth: sc.mob ? "100%" : 160 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>{c.name}</span>
            <span style={{ fontSize: 10, color: C.textMuted }}>{childStage(c.age)}</span>
          </div>
          <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
            {["public", "private"].map(p => <button key={p} onClick={() => toggle(i, p)} style={{ padding: "4px 10px", borderRadius: 6, border: "none", cursor: "pointer", fontWeight: 600, fontSize: 10, background: c.path === p ? C.primary : C.bg, color: c.path === p ? C.bg : C.textMuted }}>{p === "public" ? "公立" : "私立"}</button>)}
          </div>
          <div style={{ fontSize: 16, fontWeight: 700, color: C.primary }}>{fmtMan(c.grandTotal)}</div>
        </div>
      ))}
    </div>
    <Stat label="教育費合計" value={fmtMan(total)} color={C.accent} icon="📚" compact={sc.compact} />
    <div style={{ ...cardS, marginTop: 12 }}>
      <ResponsiveContainer width="100%" height={sc.mob ? 190 : 240}>
        <BarChart data={chartData}><CartesianGrid strokeDasharray="3 3" stroke={C.border} /><XAxis dataKey="stage" tick={{ fill: C.textMuted, fontSize: 10 }} /><YAxis tick={{ fill: C.textMuted, fontSize: 10 }} unit="万" /><Tooltip contentStyle={ttS} formatter={v => `${v}万円`} /><Legend wrapperStyle={{ fontSize: 10 }} />
          {results.map((c, i) => <Bar key={i} dataKey={c.name} fill={CC[i]} radius={[3, 3, 0, 0]} />)}</BarChart>
      </ResponsiveContainer>
    </div>
  </div>);
}

function CoverageTab({ inp, sc }) {
  const surv = useMemo(() => calcSurvivor(inp), [inp]);
  const cov = useMemo(() => calcCoverage(inp, surv), [inp, surv]);
  const pie = [{ name: "生活費", value: cov.breakdown.living }, { name: "教育費", value: cov.breakdown.edu }, { name: "住居ローン", value: cov.breakdown.housing }, { name: "借入金", value: cov.breakdown.debt }, { name: "その他", value: cov.breakdown.other }].filter(d => d.value > 0);
  return (<div>
    <Title icon="🔒">必要保障額シミュレーション</Title>
    <InfoBox>万一の場合に遺族に必要な資金（支出）から、遺族年金等の収入を差し引いた不足額が、生命保険で備えるべき目安額です。{cov.hasDanshin ? "団信加入のため住宅ローン残債は含まれていません。" : "団信未加入のため住宅ローン残債が支出に含まれます。"}</InfoBox>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
      <Stat label="必要保障額" value={fmtMan(cov.gap)} color={cov.gap > 0 ? C.danger : C.success} icon="⚡" compact={sc.compact} />
      <Stat label="総支出" value={fmtMan(cov.totalExpense)} color={C.warning} icon="📤" compact={sc.compact} />
      <Stat label="総収入" value={fmtMan(cov.totalIncome)} color={C.success} icon="📥" compact={sc.compact} />
    </div>
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
      <div style={{ ...cardS, flex: 1, minWidth: 220 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: C.textMuted, marginBottom: 6 }}>支出（{cov.years}年間）</div>
        <STable compact={sc.compact} headers={["項目", "金額"]} rows={[
          ["遺族生活費（70%）", fmtMan(cov.breakdown.living)],
          ["教育費", fmtMan(cov.breakdown.edu)],
          [cov.hasDanshin ? "住宅ローン（団信消滅）" : "住宅ローン残債", cov.hasDanshin ? "0円" : fmtMan(cov.breakdown.housing)],
          ...(cov.breakdown.debt > 0 ? [["その他借入金", fmtMan(cov.breakdown.debt)]] : []),
          ["葬儀・予備費", fmtMan(cov.breakdown.other)],
          [<strong>合計</strong>, <strong style={{ color: C.warning }}>{fmtMan(cov.totalExpense)}</strong>],
        ]} />
        <Divider />
        <div style={{ fontSize: 11, fontWeight: 600, color: C.textMuted, marginBottom: 6 }}>収入</div>
        <STable compact={sc.compact} headers={["項目", "金額"]} rows={[
          ["遺族年金", fmtMan(cov.incomeBreakdown.pension)],
          ...(inp.parentType === "couple" ? [["配偶者収入", fmtMan(cov.incomeBreakdown.spouse)]] : []),
          [<strong>合計</strong>, <strong style={{ color: C.success }}>{fmtMan(cov.totalIncome)}</strong>],
        ]} />
      </div>
      <div style={{ flex: 1, minWidth: 170 }}>
        <ResponsiveContainer width="100%" height={200}>
          <PieChart><Pie data={pie} cx="50%" cy="50%" outerRadius={sc.mob ? 50 : 65} dataKey="value" label={({ name, percent }) => `${name}${(percent * 100).toFixed(0)}%`} fontSize={9}>{pie.map((_, i) => <Cell key={i} fill={CC[i]} />)}</Pie><Tooltip formatter={v => fmtMan(v)} contentStyle={ttS} /></PieChart>
        </ResponsiveContainer>
      </div>
    </div>
  </div>);
}

function CashFlowTab({ inp, sc }) {
  const data = useMemo(() => genCashFlow(inp), [inp]);
  const h = sc.mob ? 210 : 260;

  const retireIdx = data.findIndex(d => d.age >= inp.retireAge);
  const minSavings = data.length > 0 ? Math.min(...data.map(d => d.savings)) : 0;
  const finalSavings = data.length > 0 ? data[data.length - 1].savings : 0;
  const dangerAge = data.find(d => d.savings < 0);
  const eventsInData = data.filter(d => d.event > 0);

  return (<div>
    <Title icon="📊">ライフプラン キャッシュフロー</Title>
    <InfoBox>
      万一がなく通常通り生活した場合のキャッシュフローです。昇給率{inp.raiseRate || 0}%、賞与{inp.bonusMonths || 0}ヶ月分で、社会保険料・所得税・住民税を個別に計算した手取りベースの試算です。退職後は生活費を現役時の75%として計算しています。
    </InfoBox>

    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
      <Stat label="現在の貯蓄" value={fmtMan((inp.savings || 0))} icon="🏦" compact={sc.compact} />
      <Stat label={`${data.length > 0 ? data[data.length - 1].age : "?"}歳時点`} value={`${finalSavings.toLocaleString()}万円`} color={finalSavings >= 0 ? C.success : C.danger} icon="🎯" compact={sc.compact} />
      <Stat label="最小残高" value={`${minSavings.toLocaleString()}万円`} color={minSavings >= 0 ? C.success : C.danger} icon={minSavings < 0 ? "⚠️" : "✅"} compact={sc.compact} />
    </div>

    {dangerAge && (
      <WarnBox>{dangerAge.age}歳で貯蓄残高がマイナスになる見込みです。支出の見直しや収入アップの検討をおすすめします。</WarnBox>
    )}

    <div style={{ ...cardS, marginBottom: 14 }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: C.textMuted, marginBottom: 8 }}>年間収支（万円・手取りベース）</div>
      <ResponsiveContainer width="100%" height={h}>
        <BarChart data={data}><CartesianGrid strokeDasharray="3 3" stroke={C.border} /><XAxis dataKey="age" tick={{ fill: C.textMuted, fontSize: 9 }} /><YAxis tick={{ fill: C.textMuted, fontSize: 9 }} unit="万" /><Tooltip contentStyle={ttS} formatter={(v, name) => [`${v}万円`, name]} /><Legend wrapperStyle={{ fontSize: 10 }} />
          <Bar dataKey="income" name="手取収入" fill={C.primary} radius={[2, 2, 0, 0]} /><Bar dataKey="expense" name="支出" fill={C.accent} radius={[2, 2, 0, 0]} /></BarChart>
      </ResponsiveContainer>
    </div>

    <div style={{ ...cardS, marginBottom: 14 }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: C.textMuted, marginBottom: 8 }}>貯蓄残高の推移（万円）</div>
      <ResponsiveContainer width="100%" height={sc.mob ? 200 : 240}>
        <ComposedChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke={C.border} />
          <XAxis dataKey="age" tick={{ fill: C.textMuted, fontSize: 9 }} />
          <YAxis tick={{ fill: C.textMuted, fontSize: 9 }} unit="万" />
          <Tooltip contentStyle={ttS} formatter={(v, name, props) => {
            const extra = props.payload.eventName ? ` [${props.payload.eventName}]` : "";
            return [`${v}万円${extra}`, name];
          }} />
          <Legend wrapperStyle={{ fontSize: 10 }} />
          <Bar dataKey="event" name="ライフイベント" fill={C.warning} radius={[2, 2, 0, 0]} />
          <Line type="monotone" dataKey="savings" name="貯蓄残高" stroke={C.success} strokeWidth={2} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>

    {eventsInData.length > 0 && (
      <div style={{ ...cardS, marginBottom: 14 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: C.textMuted, marginBottom: 6 }}>📌 ライフイベント</div>
        <STable compact={sc.compact} headers={["年齢", "イベント", "支出額", "貯蓄残高"]} rows={
          eventsInData.map(d => [
            `${d.age}歳`, d.eventName,
            <span style={{ color: C.warning }}>{d.event}万円</span>,
            <span style={{ color: d.savings >= 0 ? C.success : C.danger }}>{d.savings.toLocaleString()}万円</span>,
          ])
        } />
      </div>
    )}

    <div style={cardS}>
      <div style={{ fontSize: 11, fontWeight: 600, color: C.textMuted, marginBottom: 6 }}>📋 主要年齢時点のサマリー</div>
      <STable compact={sc.compact} headers={["年齢", "収入", "支出", "年間収支", "貯蓄残高"]} rows={
        data.filter(d => d.age === inp.selfAge || d.age % 5 === 0 || d.age === inp.retireAge || d.age === 65 || d.age === data[data.length - 1]?.age)
          .filter((d, i, arr) => arr.findIndex(x => x.age === d.age) === i)
          .map(d => [
            <span style={{ fontWeight: d.age === inp.retireAge ? 700 : 400, color: d.age === inp.retireAge ? C.warning : C.text }}>
              {d.age}歳{d.age === inp.retireAge ? "（退職）" : d.age === 65 ? "（年金開始）" : ""}
            </span>,
            `${d.income}万`,
            `${d.expense}万`,
            <span style={{ color: d.balance >= 0 ? C.success : C.danger }}>{d.balance >= 0 ? "+" : ""}{d.balance}万</span>,
            <span style={{ color: d.savings >= 0 ? C.success : C.danger, fontWeight: 600 }}>{d.savings.toLocaleString()}万</span>,
          ])
      } />
      <div style={{ marginTop: 8, padding: 8, borderRadius: 6, background: C.bg, fontSize: 10, color: C.textDim, lineHeight: 1.6 }}>
        💡 {FISCAL_YEAR}の制度に基づく手取り計算です。基礎控除（最大104万）・給与所得控除（最低保障74万）・配偶者控除（所得62万以下）・扶養控除・社会保険料控除・iDeCo控除・住宅ローン控除を反映。健康保険料率は全国平均5%で概算しています。
      </div>
    </div>
  </div>);
}

// ═══════════════════════════════════════
// SIDEBAR
// ═══════════════════════════════════════
function Sidebar({ inp, set, sc }) {
  const uf = (f, v) => set(p => ({ ...p, [f]: v }));
  const ue = (f, v) => set(p => ({ ...p, expenses: { ...p.expenses, [f]: v } }));
  const ul = (f, v) => set(p => ({ ...p, housingLoan: { ...p.housingLoan, [f]: v } }));
  const ac = () => set(p => ({ ...p, children: [...p.children, { name: `第${p.children.length + 1}子`, birthY: THIS_YEAR - 1, birthM: 1, birthD: 1, ageOnly: false, ageManual: "", eduPath: "public" }] }));
  const rc = i => set(p => ({ ...p, children: p.children.filter((_, j) => j !== i) }));
  const uc = (i, f, v) => set(p => { const c = [...p.children]; c[i] = { ...c[i], [f]: v }; return { ...p, children: c }; });
  const addDebt = () => set(p => ({ ...p, debts: [...(p.debts || []), { name: "", monthly: 0, remainYears: 0, inputMode: "years", endY: "", endM: "", endD: "", amount: 0 }] }));
  const rmDebt = i => set(p => ({ ...p, debts: (p.debts || []).filter((_, j) => j !== i) }));
  const udDebt = (i, f, v) => set(p => { const d = [...(p.debts || [])]; d[i] = { ...d[i], [f]: v }; return { ...p, debts: d }; });
  const addEvent = () => set(p => ({ ...p, lifeEvents: [...(p.lifeEvents || []), { name: "", age: 50, amount: 0 }] }));
  const rmEvent = i => set(p => ({ ...p, lifeEvents: (p.lifeEvents || []).filter((_, j) => j !== i) }));
  const udEvent = (i, f, v) => set(p => { const e = [...(p.lifeEvents || [])]; e[i] = { ...e[i], [f]: v }; return { ...p, lifeEvents: e }; });

  const isSingle = inp.parentType !== "couple";

  return (<div>
    <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 8 }}>世帯構成</div>
    <Inp label="世帯タイプ" value={inp.parentType} onChange={v => uf("parentType", v)} options={[{ value: "couple", label: "夫婦" }, { value: "singleMother", label: "シングルマザー" }, { value: "singleFather", label: "シングルファザー" }]} />

    <div style={{ fontSize: 12, fontWeight: 700, color: C.text, margin: "10px 0 6px" }}>ご本人</div>
    <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10, color: C.textMuted, cursor: "pointer", marginBottom: 6 }}>
      <input type="checkbox" checked={inp.ageOnly} onChange={e => uf("ageOnly", e.target.checked)} style={{ accentColor: C.primary }} />
      生年月日が不明（年齢で入力）
    </label>
    {inp.ageOnly ? (
      <Inp label="年齢" type="number" value={inp.ageManual} onChange={v => uf("ageManual", v)} suffix="歳" min={0} max={100} />
    ) : (
      <>
        <div style={{ display: "flex", gap: 4 }}>
          <div style={{ flex: 2 }}><Inp label="生年" type="number" value={inp.birthY} onChange={v => uf("birthY", v)} placeholder="1990" suffix="年" small /></div>
          <div style={{ flex: 1 }}><Inp label="月" type="number" value={inp.birthM} onChange={v => uf("birthM", v)} min={1} max={12} suffix="月" small /></div>
          <div style={{ flex: 1 }}><Inp label="日" type="number" value={inp.birthD} onChange={v => uf("birthD", v)} min={1} max={31} suffix="日" small /></div>
        </div>
      </>
    )}
    <div style={{ fontSize: 11, color: C.primary, fontWeight: 600, marginBottom: 6, padding: "3px 8px", background: "rgba(56,189,248,0.08)", borderRadius: 6, display: "inline-block" }}>
      現在 {inp.ageOnly ? (inp.ageManual || 0) : calcAge(inp.birthY, inp.birthM, inp.birthD)}歳
    </div>
    <Inp label="性別" value={inp.gender} onChange={v => uf("gender", v)} options={[{ value: "male", label: "男性" }, { value: "female", label: "女性" }]} />
    <Inp label="職業" value={inp.empType} onChange={v => uf("empType", v)} options={[{ value: "employee", label: "会社員" }, { value: "civil", label: "公務員" }, { value: "self", label: "自営業" }]} />
    <Inp label="年収（税込・給与）" type="number" value={inp.income} onChange={v => uf("income", v)} suffix="円" step={100000} />
    <Inp label="車両借上げ代（月額）" type="number" value={inp.carAllowance} onChange={v => uf("carAllowance", v)} suffix="円" step={5000} placeholder="0" />
    {(inp.carAllowance || 0) > 0 && (
      <div style={{ marginTop: -4, marginBottom: 8 }}>
        <div style={{ display: "flex", gap: 6, marginBottom: 3 }}>
          {[
            { val: false, label: "非課税", desc: "実費精算・通勤手当等" },
            { val: true, label: "課税", desc: "給与上乗せ扱い" },
          ].map(opt => (
            <label key={String(opt.val)} style={{ flex: 1, display: "flex", alignItems: "center", gap: 3, cursor: "pointer",
              padding: "3px 6px", borderRadius: 5, fontSize: 10,
              background: inp.carAllowanceTaxable === opt.val ? "rgba(56,189,248,0.1)" : "transparent",
              border: `1px solid ${inp.carAllowanceTaxable === opt.val ? C.primary : C.border}`,
              color: inp.carAllowanceTaxable === opt.val ? C.primary : C.textMuted }}>
              <input type="radio" name="carTax" checked={inp.carAllowanceTaxable === opt.val} onChange={() => uf("carAllowanceTaxable", opt.val)} style={{ accentColor: C.primary, margin: 0, width: 10, height: 10 }} />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
        <div style={{ fontSize: 9, color: C.textDim }}>
          {inp.carAllowanceTaxable ? "※ 給与所得に加算され、社会保険料・所得税・住民税の対象になります" : "※ 非課税のため税金・社会保険料の計算に含まれません（手取りにはそのまま加算）"}
        </div>
      </div>
    )}
    <Divider />
    <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 6 }}>その他収入</div>
    <Inp label="不動産収入（年間家賃・総額）" type="number" value={inp.rentalIncome} onChange={v => uf("rentalIncome", v)} suffix="円" step={100000} placeholder="0" />
    {(inp.rentalIncome || 0) > 0 && (
      <div>
        <Inp label="経費率" type="number" value={inp.rentalExpenseRate} onChange={v => uf("rentalExpenseRate", v)} suffix="%" step={5} min={0} max={90} small />
        <div style={{ fontSize: 9, color: C.textDim, marginBottom: 6 }}>
          経費控除後の所得：{fmt(Math.round((inp.rentalIncome || 0) * (1 - (inp.rentalExpenseRate || 30) / 100)))}円/年（管理費・修繕費・減価償却・ローン利息等を含む経費率）
        </div>
      </div>
    )}
    <Divider />
    <Inp label="定年" type="number" value={inp.retireAge} onChange={v => uf("retireAge", v)} suffix="歳" min={55} max={75} />
    <div style={{ display: "flex", gap: 6 }}>
      <div style={{ flex: 1 }}><Inp label="昇給率（年）" type="number" value={inp.raiseRate} onChange={v => uf("raiseRate", v)} suffix="%" step={0.5} min={0} max={10} small /></div>
      <div style={{ flex: 1 }}><Inp label="賞与（月数）" type="number" value={inp.bonusMonths} onChange={v => uf("bonusMonths", v)} suffix="ヶ月" step={0.5} min={0} max={12} small /></div>
    </div>
    <Inp label="退職金（見込額）" type="number" value={inp.retirementBenefit} onChange={v => uf("retirementBenefit", v)} suffix="円" step={1000000} placeholder="例：15000000" />
    {(inp.retirementBenefit || 0) > 0 && (() => {
      const rt = calcRetirementTax(inp.retirementBenefit, Math.max((inp.retireAge || 65) - 22, 0));
      return <div style={{ fontSize: 9, color: C.success, marginBottom: 4 }}>手取り概算：{fmt(rt.net)}円（税{fmt(rt.tax)}円、控除{fmt(rt.deduction)}円）</div>;
    })()}
    <Inp label="現在の貯蓄額" type="number" value={inp.savings} onChange={v => uf("savings", v)} suffix="円" step={100000} />
    <div style={{ display: "flex", gap: 6 }}>
      <div style={{ flex: 1 }}><Inp label="インフレ率（年）" type="number" value={inp.inflationRate} onChange={v => uf("inflationRate", v)} suffix="%" step={0.5} min={0} max={5} small /></div>
      <div style={{ flex: 1 }}>
        <Inp label="介護想定" value={inp.careType || "none"} onChange={v => uf("careType", v)} options={[
          { value: "none", label: "なし" }, { value: "home_light", label: "在宅（軽度）" },
          { value: "home_heavy", label: "在宅（重度）" }, { value: "facility", label: "施設入所" }
        ]} small />
      </div>
    </div>
    {(inp.careType && inp.careType !== "none") && (
      <Inp label="介護開始想定年齢" type="number" value={inp.careStartAge || 80} onChange={v => uf("careStartAge", v)} suffix="歳" min={60} max={95} small />
    )}

    <Divider />
    <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 6 }}>控除・節税</div>
    <div style={{ display: "flex", gap: 6 }}>
      <div style={{ flex: 1 }}><Inp label="iDeCo掛金（月額）" type="number" value={inp.ideco} onChange={v => uf("ideco", v)} suffix="円" step={1000} min={0} max={68000} small /></div>
      <div style={{ flex: 1 }}><Inp label="住宅ローン控除（年額）" type="number" value={inp.housingLoanCredit} onChange={v => uf("housingLoanCredit", v)} suffix="円" step={10000} small /></div>
    </div>

    {(() => {
      const nr = calcNetIncome(inp);
      return nr.net > 0 ? (
        <div style={{ background: C.bg, borderRadius: 8, padding: 8, marginTop: 4, marginBottom: 4 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: C.text, marginBottom: 6 }}>💰 手取り年収の概算</div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: C.textMuted, marginBottom: 1 }}>
            <span>給与収入</span><span>{fmt(inp.income)}円</span>
          </div>
          {nr.carAllowanceAnn > 0 && <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: C.textMuted, marginBottom: 1 }}>
            <span>　車両借上げ代{inp.carAllowanceTaxable ? "（課税）" : "（非課税）"}</span><span>+{fmt(nr.carAllowanceAnn)}円</span>
          </div>}
          {nr.rentalNet > 0 && <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: C.textMuted, marginBottom: 1 }}>
            <span>　不動産所得（経費控除後）</span><span>+{fmt(nr.rentalNet)}円</span>
          </div>}
          {(nr.carAllowanceAnn > 0 || nr.rentalNet > 0) && <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: C.text, marginBottom: 2 }}>
            <span>　総収入</span><span>{fmt(nr.totalGross)}円</span>
          </div>}
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: C.textDim, marginBottom: 1 }}>
            <span>　社会保険料</span><span>−{fmt(nr.socialIns)}円</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: C.textDim, marginBottom: 1 }}>
            <span>　所得税</span><span>−{fmt(nr.incomeTax)}円</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: C.textDim, marginBottom: 3 }}>
            <span>　住民税</span><span>−{fmt(nr.residentTax)}円</span>
          </div>
          <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 4, display: "flex", justifyContent: "space-between" }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: C.primary }}>手取り年収</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: C.primary }}>{fmt(nr.net)}円</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 2 }}>
            <span style={{ fontSize: 10, color: C.textDim }}>月額手取り</span>
            <span style={{ fontSize: 10, color: C.success }}>{fmt(Math.round(nr.net / 12))}円</span>
          </div>
          <div style={{ fontSize: 9, color: C.textDim, marginTop: 3 }}>控除率 {nr.rate}%（税金+社保）</div>
        </div>
      ) : null;
    })()}

    <Divider />
    <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 4 }}>年金情報</div>
    <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10, color: C.textMuted, cursor: "pointer", marginBottom: 6 }}>
      <input type="checkbox" checked={inp.useNenkinTeikibin} onChange={e => uf("useNenkinTeikibin", e.target.checked)} style={{ accentColor: C.primary }} />
      ねんきん定期便の情報を使用する
    </label>
    {inp.useNenkinTeikibin ? (
      <div style={{ background: C.bg, borderRadius: 8, padding: 8, marginBottom: 6 }}>
        <div style={{ fontSize: 10, color: C.info, marginBottom: 6, lineHeight: 1.5 }}>📬 入力する金額の種類を選んでください</div>
        <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          {[
            { val: "estimate", label: "65歳の見込額", desc: "50歳以上の方向け" },
            { val: "actual", label: "加入実績額", desc: "50歳未満の方向け" },
          ].map(opt => (
            <label key={opt.val} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 2, cursor: "pointer",
              padding: "6px 4px", borderRadius: 6, fontSize: 10, textAlign: "center",
              background: inp.nenkinType === opt.val ? "rgba(56,189,248,0.1)" : "transparent",
              border: `1px solid ${inp.nenkinType === opt.val ? C.primary : C.border}`,
              color: inp.nenkinType === opt.val ? C.primary : C.textMuted,
            }}>
              <input type="radio" name="nenkinType" value={opt.val} checked={inp.nenkinType === opt.val} onChange={() => uf("nenkinType", opt.val)} style={{ accentColor: C.primary, margin: 0 }} />
              <span style={{ fontWeight: 600 }}>{opt.label}</span>
              <span style={{ fontSize: 9, color: C.textDim }}>{opt.desc}</span>
            </label>
          ))}
        </div>
        {inp.nenkinType === "actual" && (
          <div style={{ padding: "6px 8px", borderRadius: 6, background: "rgba(251,191,36,0.08)", border: "1px solid rgba(251,191,36,0.15)", fontSize: 9, color: C.warning, marginBottom: 6, lineHeight: 1.5 }}>
            ⚠ 「加入実績額」は今後の加入分が含まれません。実際の受給額はこの金額より大きくなります。
          </div>
        )}
        <Inp label="老齢基礎年金（年額）" type="number" value={inp.nenkinBasic} onChange={v => uf("nenkinBasic", v)} suffix="円" step={1000} placeholder="例：780000" small />
        <Inp label="老齢厚生年金（年額）" type="number" value={inp.nenkinKosei} onChange={v => uf("nenkinKosei", v)} suffix="円" step={1000} placeholder="例：1200000" small />
        {(inp.nenkinBasic || inp.nenkinKosei) && (
          <div style={{ fontSize: 10, color: C.primary, fontWeight: 600 }}>
            合計：{fmt((inp.nenkinBasic || 0) + (inp.nenkinKosei || 0))}円/年（月額 {fmt(Math.round(((inp.nenkinBasic || 0) + (inp.nenkinKosei || 0)) / 12))}円）
          </div>
        )}
      </div>
    ) : (
      <div style={{ fontSize: 9, color: C.textDim, marginBottom: 4 }}>※ 未入力の場合は年収と加入期間から概算します</div>
    )}

    {!isSingle && <>
      <Divider />
      <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 6 }}>配偶者</div>
      <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10, color: C.textMuted, cursor: "pointer", marginBottom: 6 }}>
        <input type="checkbox" checked={inp.spouseAgeOnly} onChange={e => uf("spouseAgeOnly", e.target.checked)} style={{ accentColor: C.primary }} />
        生年月日が不明（年齢で入力）
      </label>
      {inp.spouseAgeOnly ? (
        <Inp label="年齢" type="number" value={inp.spouseAgeManual} onChange={v => uf("spouseAgeManual", v)} suffix="歳" min={0} max={100} />
      ) : (
        <div style={{ display: "flex", gap: 4 }}>
          <div style={{ flex: 2 }}><Inp label="生年" type="number" value={inp.spouseBirthY} onChange={v => uf("spouseBirthY", v)} suffix="年" small /></div>
          <div style={{ flex: 1 }}><Inp label="月" type="number" value={inp.spouseBirthM} onChange={v => uf("spouseBirthM", v)} min={1} max={12} suffix="月" small /></div>
          <div style={{ flex: 1 }}><Inp label="日" type="number" value={inp.spouseBirthD} onChange={v => uf("spouseBirthD", v)} min={1} max={31} suffix="日" small /></div>
        </div>
      )}
      <div style={{ fontSize: 11, color: C.primary, fontWeight: 600, marginBottom: 6, padding: "3px 8px", background: "rgba(56,189,248,0.08)", borderRadius: 6, display: "inline-block" }}>
        現在 {inp.spouseAgeOnly ? (inp.spouseAgeManual || 0) : calcAge(inp.spouseBirthY, inp.spouseBirthM, inp.spouseBirthD)}歳
      </div>
      <Inp label="年収" type="number" value={inp.spouseIncome} onChange={v => uf("spouseIncome", v)} suffix="円" step={100000} />
      <Inp label="職業" value={inp.spouseEmpType} onChange={v => uf("spouseEmpType", v)} options={[{ value: "employee", label: "会社員" }, { value: "civil", label: "公務員" }, { value: "part", label: "パート（厚生年金あり）" }, { value: "part_no", label: "パート（厚生年金なし）" }, { value: "self", label: "自営業" }, { value: "homemaker", label: "専業主婦(夫)" }]} />
      <Inp label="退職年齢" type="number" value={inp.spouseRetireAge} onChange={v => uf("spouseRetireAge", v)} suffix="歳" min={50} max={75} />
      <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10, color: C.textMuted, cursor: "pointer", marginBottom: 4 }}>
        <input type="checkbox" checked={inp.spouseUseNenkin} onChange={e => uf("spouseUseNenkin", e.target.checked)} style={{ accentColor: C.primary }} />
        配偶者の年金定期便を使用
      </label>
      {inp.spouseUseNenkin && (
        <div style={{ background: C.bg, borderRadius: 8, padding: 8, marginBottom: 4 }}>
          <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
            {[
              { val: "estimate", label: "見込額" },
              { val: "actual", label: "実績額" },
            ].map(opt => (
              <label key={opt.val} style={{ flex: 1, display: "flex", alignItems: "center", gap: 4, cursor: "pointer",
                padding: "4px 8px", borderRadius: 5, fontSize: 10,
                background: inp.spouseNenkinType === opt.val ? "rgba(56,189,248,0.1)" : "transparent",
                border: `1px solid ${inp.spouseNenkinType === opt.val ? C.primary : C.border}`,
                color: inp.spouseNenkinType === opt.val ? C.primary : C.textMuted,
              }}>
                <input type="radio" name="spNenkinType" value={opt.val} checked={inp.spouseNenkinType === opt.val} onChange={() => uf("spouseNenkinType", opt.val)} style={{ accentColor: C.primary, margin: 0 }} />
                {opt.label}
              </label>
            ))}
          </div>
          {inp.spouseNenkinType === "actual" && (
            <div style={{ fontSize: 9, color: C.warning, marginBottom: 4 }}>⚠ 実績額は今後の加入分が含まれません</div>
          )}
          <Inp label="老齢基礎年金（年額）" type="number" value={inp.spouseNenkinBasic} onChange={v => uf("spouseNenkinBasic", v)} suffix="円" step={1000} small />
          <Inp label="老齢厚生年金（年額）" type="number" value={inp.spouseNenkinKosei} onChange={v => uf("spouseNenkinKosei", v)} suffix="円" step={1000} small />
        </div>
      )}
    </>}

    <Divider />
    <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 6 }}>月額生活費（詳細）</div>
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      <div style={{ flex: 1, minWidth: "45%" }}><Inp label="住居費（家賃）" type="number" value={inp.expenses.rent} onChange={v => ue("rent", v)} suffix="円" step={5000} small /></div>
      <div style={{ flex: 1, minWidth: "45%" }}><Inp label="食費" type="number" value={inp.expenses.food} onChange={v => ue("food", v)} suffix="円" step={5000} small /></div>
      <div style={{ flex: 1, minWidth: "45%" }}><Inp label="光熱費" type="number" value={inp.expenses.utility} onChange={v => ue("utility", v)} suffix="円" step={1000} small /></div>
      <div style={{ flex: 1, minWidth: "45%" }}><Inp label="通信費" type="number" value={inp.expenses.comm} onChange={v => ue("comm", v)} suffix="円" step={1000} small /></div>
      <div style={{ flex: 1, minWidth: "45%" }}><Inp label="交通費" type="number" value={inp.expenses.transport} onChange={v => ue("transport", v)} suffix="円" step={1000} small /></div>
      <div style={{ flex: 1, minWidth: "45%" }}><Inp label="保険料" type="number" value={inp.expenses.insurance} onChange={v => ue("insurance", v)} suffix="円" step={1000} small /></div>
      <div style={{ flex: 1, minWidth: "45%" }}><Inp label="医療費" type="number" value={inp.expenses.medical} onChange={v => ue("medical", v)} suffix="円" step={1000} small /></div>
      <div style={{ flex: 1, minWidth: "45%" }}><Inp label="衣服費" type="number" value={inp.expenses.clothing} onChange={v => ue("clothing", v)} suffix="円" step={1000} small /></div>
      <div style={{ flex: 1, minWidth: "45%" }}><Inp label="娯楽費" type="number" value={inp.expenses.leisure} onChange={v => ue("leisure", v)} suffix="円" step={1000} small /></div>
      <div style={{ flex: 1, minWidth: "45%" }}><Inp label="日用品" type="number" value={inp.expenses.daily} onChange={v => ue("daily", v)} suffix="円" step={1000} small /></div>
      <div style={{ flex: 1, minWidth: "45%" }}><Inp label="その他" type="number" value={inp.expenses.other} onChange={v => ue("other", v)} suffix="円" step={1000} small /></div>
    </div>
    <div style={{ fontSize: 10, color: C.primary, marginBottom: 4 }}>合計：{fmt(Object.values(inp.expenses).reduce((s, v) => s + (v || 0), 0))}円/月</div>
    <div style={{ fontSize: 9, color: C.textDim }}>※ 持ち家の場合は住居費を0にし、住宅ローン欄に入力してください</div>

    <Divider />
    <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 6 }}>住宅ローン</div>
    <Inp label="月額返済額" type="number" value={inp.housingLoan.monthly} onChange={v => ul("monthly", v)} suffix="円" step={5000} />
    <div style={{ display: "flex", gap: 6, marginBottom: 4 }}>
      {["years", "date"].map(mode => (
        <label key={mode} style={{ flex: 1, display: "flex", alignItems: "center", gap: 4, cursor: "pointer", padding: "4px 8px", borderRadius: 5, fontSize: 10,
          background: (inp.housingLoan.inputMode || "years") === mode ? "rgba(56,189,248,0.1)" : "transparent",
          border: `1px solid ${(inp.housingLoan.inputMode || "years") === mode ? C.primary : C.border}`,
          color: (inp.housingLoan.inputMode || "years") === mode ? C.primary : C.textMuted }}>
          <input type="radio" name="hlMode" checked={(inp.housingLoan.inputMode || "years") === mode} onChange={() => ul("inputMode", mode)} style={{ accentColor: C.primary, margin: 0 }} />
          {mode === "years" ? "残年数で入力" : "完済予定日で入力"}
        </label>
      ))}
    </div>
    {(inp.housingLoan.inputMode || "years") === "years" ? (
      <Inp label="残年数" type="number" value={inp.housingLoan.remainYears} onChange={v => ul("remainYears", v)} suffix="年" min={0} max={40} />
    ) : (
      <div>
        <div style={{ display: "flex", gap: 4 }}>
          <div style={{ flex: 2 }}><Inp label="完済予定年" type="number" value={inp.housingLoan.endY} onChange={v => { const yr = v === "" ? "" : Number(v); set(p => ({ ...p, housingLoan: { ...p.housingLoan, endY: yr, remainYears: yr ? Math.max(0, yr - THIS_YEAR) : p.housingLoan.remainYears } })); }} suffix="年" placeholder={String(THIS_YEAR + 20)} small /></div>
          <div style={{ flex: 1 }}><Inp label="月" type="number" value={inp.housingLoan.endM} onChange={v => ul("endM", v)} min={1} max={12} suffix="月" small /></div>
          <div style={{ flex: 1 }}><Inp label="日" type="number" value={inp.housingLoan.endD} onChange={v => ul("endD", v)} min={1} max={31} suffix="日" small /></div>
        </div>
        {inp.housingLoan.endY && (
          <div style={{ fontSize: 10, color: C.primary, marginBottom: 4 }}>
            → 残り約{Math.max(0, Math.round(((new Date(inp.housingLoan.endY, (inp.housingLoan.endM || 1) - 1, inp.housingLoan.endD || 1)) - TODAY) / (365.25 * 24 * 60 * 60 * 1000) * 10) / 10)}年
          </div>
        )}
      </div>
    )}
    <div style={{ marginBottom: 10 }}>
      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: C.textMuted, cursor: "pointer" }}>
        <input type="checkbox" checked={inp.housingLoan.hasDanshin} onChange={e => ul("hasDanshin", e.target.checked)} style={{ accentColor: C.primary }} />
        団体信用生命保険（団信）に加入
      </label>
      <div style={{ fontSize: 10, color: C.textDim, marginTop: 2, paddingLeft: 22 }}>加入時は万一の際にローン残債が免除されます</div>
    </div>

    <Divider />
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
      <span style={{ fontSize: 12, fontWeight: 700, color: C.text }}>その他借入</span>
      <button onClick={addDebt} style={{ padding: "3px 8px", borderRadius: 5, border: "none", cursor: "pointer", fontWeight: 600, fontSize: 10, background: C.primary, color: C.bg }}>＋</button>
    </div>
    {(inp.debts || []).map((d, i) => (
      <div key={i} style={{ background: C.bg, borderRadius: 6, padding: 8, marginBottom: 6 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
          <span style={{ fontSize: 10, color: C.textMuted, fontWeight: 600 }}>借入 {i + 1}</span>
          <button onClick={() => rmDebt(i)} style={{ background: "none", border: "none", color: C.danger, cursor: "pointer", fontSize: 12 }}>✕</button>
        </div>
        <Inp label="名称" value={d.name || ""} onChange={v => udDebt(i, "name", v)} placeholder="例：車ローン、奨学金" small />
        <Inp label="月額返済額" type="number" value={d.monthly || ""} onChange={v => udDebt(i, "monthly", v)} suffix="円" step={1000} small />
        <div style={{ display: "flex", gap: 4, marginBottom: 2 }}>
          {["years", "date"].map(mode => (
            <label key={mode} style={{ flex: 1, display: "flex", alignItems: "center", gap: 3, cursor: "pointer", padding: "3px 6px", borderRadius: 4, fontSize: 9,
              background: (d.inputMode || "years") === mode ? "rgba(56,189,248,0.1)" : "transparent",
              border: `1px solid ${(d.inputMode || "years") === mode ? C.primary : C.border}`,
              color: (d.inputMode || "years") === mode ? C.primary : C.textMuted }}>
              <input type="radio" name={`debtMode${i}`} checked={(d.inputMode || "years") === mode} onChange={() => udDebt(i, "inputMode", mode)} style={{ accentColor: C.primary, margin: 0, width: 10, height: 10 }} />
              {mode === "years" ? "残年数" : "完済予定日"}
            </label>
          ))}
        </div>
        {(d.inputMode || "years") === "years" ? (
          <Inp label="残年数" type="number" value={d.remainYears || ""} onChange={v => udDebt(i, "remainYears", v)} suffix="年" min={0} max={40} small />
        ) : (
          <>
            <div style={{ display: "flex", gap: 4 }}>
              <div style={{ flex: 2 }}><Inp label="完済年" type="number" value={d.endY || ""} onChange={v => { const yr = v === "" ? "" : Number(v); set(p => { const dd = [...(p.debts || [])]; dd[i] = { ...dd[i], endY: yr, remainYears: yr ? Math.max(0, yr - THIS_YEAR) : dd[i].remainYears }; return { ...p, debts: dd }; }); }} suffix="年" small /></div>
              <div style={{ flex: 1 }}><Inp label="月" type="number" value={d.endM || ""} onChange={v => udDebt(i, "endM", v)} min={1} max={12} suffix="月" small /></div>
              <div style={{ flex: 1 }}><Inp label="日" type="number" value={d.endD || ""} onChange={v => udDebt(i, "endD", v)} min={1} max={31} suffix="日" small /></div>
            </div>
            {d.endY && <div style={{ fontSize: 9, color: C.primary }}>→ 残り約{Math.max(0, d.endY - THIS_YEAR)}年</div>}
          </>
        )}
        {d.monthly > 0 && d.remainYears > 0 && (
          <div style={{ fontSize: 9, color: C.textDim, marginTop: 2 }}>
            返済総額：約{fmt(d.monthly * 12 * d.remainYears)}円（残高概算）
          </div>
        )}
      </div>
    ))}

    <Divider />
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
      <span style={{ fontSize: 12, fontWeight: 700, color: C.text }}>ライフイベント</span>
      <button onClick={addEvent} style={{ padding: "3px 8px", borderRadius: 5, border: "none", cursor: "pointer", fontWeight: 600, fontSize: 10, background: C.primary, color: C.bg }}>＋</button>
    </div>
    <div style={{ fontSize: 10, color: C.textDim, marginBottom: 6 }}>車買替・リフォーム・旅行など大型支出をCFに反映</div>
    {(inp.lifeEvents || []).map((ev, i) => (
      <div key={i} style={{ background: C.bg, borderRadius: 6, padding: 6, marginBottom: 4 }}>
        <div style={{ display: "flex", gap: 4, alignItems: "flex-end" }}>
          <div style={{ flex: 2 }}><Inp value={ev.name} onChange={v => udEvent(i, "name", v)} placeholder="例：車買替" small /></div>
          <div style={{ flex: 1 }}><Inp label="" type="number" value={ev.age} onChange={v => udEvent(i, "age", v)} suffix="歳" min={20} max={90} small /></div>
          <div style={{ flex: 1.5 }}><Inp label="" type="number" value={ev.amount} onChange={v => udEvent(i, "amount", v)} suffix="円" step={100000} small /></div>
          <button onClick={() => rmEvent(i)} style={{ background: "none", border: "none", color: C.danger, cursor: "pointer", fontSize: 14, padding: "4px 2px", marginBottom: 8, flexShrink: 0 }}>✕</button>
        </div>
      </div>
    ))}

    <Divider />
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
      <span style={{ fontSize: 12, fontWeight: 700, color: C.text }}>お子様</span>
      <button onClick={ac} style={{ padding: "3px 8px", borderRadius: 5, border: "none", cursor: "pointer", fontWeight: 600, fontSize: 10, background: C.primary, color: C.bg }}>＋追加</button>
    </div>
    {inp.children.map((ch, i) => {
      const age = getChildAge(ch);
      return (
        <div key={i} style={{ background: C.bg, borderRadius: 8, padding: 8, marginBottom: 6, position: "relative" }}>
          <button onClick={() => rc(i)} style={{ position: "absolute", top: 3, right: 5, background: "none", border: "none", color: C.danger, cursor: "pointer", fontSize: 11 }}>✕</button>
          <div style={{ display: "flex", gap: 4, marginBottom: 4 }}>
            <div style={{ flex: 2 }}><Inp label={`第${i + 1}子 名前`} value={ch.name} onChange={v => uc(i, "name", v)} small /></div>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10, color: C.textMuted, cursor: "pointer", marginBottom: 4 }}>
            <input type="checkbox" checked={ch.ageOnly || false} onChange={e => uc(i, "ageOnly", e.target.checked)} style={{ accentColor: C.primary }} />
            生年月日不明
          </label>
          {ch.ageOnly ? (
            <Inp label="年齢" type="number" value={ch.ageManual || ""} onChange={v => uc(i, "ageManual", v)} suffix="歳" min={0} max={30} small />
          ) : (
            <div style={{ display: "flex", gap: 4 }}>
              <div style={{ flex: 2 }}><Inp label="生年" type="number" value={ch.birthY || ""} onChange={v => uc(i, "birthY", v)} suffix="年" small /></div>
              <div style={{ flex: 1 }}><Inp label="月" type="number" value={ch.birthM || ""} onChange={v => uc(i, "birthM", v)} min={1} max={12} suffix="月" small /></div>
              <div style={{ flex: 1 }}><Inp label="日" type="number" value={ch.birthD || ""} onChange={v => uc(i, "birthD", v)} min={1} max={31} suffix="日" small /></div>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 3, padding: "2px 6px", background: "rgba(56,189,248,0.06)", borderRadius: 5 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: C.primary }}>{age}歳</span>
            <span style={{ fontSize: 10, color: C.secondary, fontWeight: 500 }}>{childStage(age)}</span>
          </div>
        </div>
      );
    })}

    <div style={{ marginTop: 12, padding: 8, borderRadius: 6, background: C.bg, fontSize: 9, color: C.textDim, lineHeight: 1.5 }}>
      ※ {FISCAL_YEAR}の年金額に基づく概算値です。厚生年金の報酬比例部分は簡易計算（乗率5.481/1000の一律適用）のため、実際の額とは異なります。正確な額はねんきん定期便またはねんきんネットでご確認ください。
    </div>
  </div>);
}

// ═══════════════════════════════════════
// TAB: COMPOUND INTEREST
// ═══════════════════════════════════════
function CompoundTab({ sc, inp, setInp }) {
  const cv = inp.compound || {};
  const onSlide = useCallback((key, raw) => {
    const v = Number(raw);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => setInp(p => ({ ...p, compound: { ...p.compound, [key]: v } })));
  }, [setInp]);
  const rafRef = useRef(null);

  const target = cv.target || 2000;
  const pmt = cv.pmt || 30000;
  const rate = cv.rate || 5;
  const years = cv.years || 25;
  const months = years * 12;
  const targetYen = target * 10000;
  const mr = rate / 100 / 12;
  const fv = Math.round(mr === 0 ? pmt * months : pmt * ((Math.pow(1 + mr, months) - 1) / mr));
  const principal = pmt * months;
  const gain = fv - principal;
  const diff = fv - targetYen;

  const breakEven = useMemo(() => {
    const m = years * 12;
    for (let r = 0; r <= 150; r++) {
      const rr = r / 10;
      const mmr = rr / 100 / 12;
      const fvr = mmr === 0 ? pmt * m : pmt * ((Math.pow(1 + mmr, m) - 1) / mmr);
      if (fvr >= targetYen) return rr.toFixed(1) + "%";
    }
    return ">15%";
  }, [pmt, years, targetYen]);

  const chartData = useMemo(() => {
    const data = [];
    const step = Math.max(1, Math.ceil(years / 20));
    for (let y = 0; y <= years; y += step) {
      const n = y * 12;
      const fvY = mr === 0 ? pmt * n : pmt * ((Math.pow(1 + mr, n) - 1) / mr);
      const p = pmt * n;
      data.push({ label: y === 0 ? "開始" : `${y}年`, principal: Math.round(p / 10000), gain: Math.round((fvY - p) / 10000), target: Math.round(targetYen / 10000) });
    }
    if (data.length === 0 || data[data.length - 1].label !== `${years}年`) {
      data.push({ label: `${years}年`, principal: Math.round(principal / 10000), gain: Math.round(gain / 10000), target: Math.round(targetYen / 10000) });
    }
    return data;
  }, [pmt, rate, years, targetYen, mr, months, principal, gain]);

  const targetLabel = target >= 10000 ? `${(target / 10000).toFixed(0)}億円` : `${target.toLocaleString()}万円`;

  const sliderStyle = { width: "100%", cursor: "pointer", accentColor: C.primary, height: 20 };

  return (<div>
    <Title icon="💹">複利シミュレーション</Title>
    <InfoBox>毎月一定額を積み立てた場合の複利運用シミュレーションです。利回り一定・税金/手数料なしの簡易計算です。実際の運用成果は市場環境により変動し、元本割れの可能性もあります。</InfoBox>

    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
      <Stat label="最終積立額" value={fmtMan(fv)} icon="🏦" compact={sc.compact} />
      <Stat label="目標との差" value={diff >= 0 ? `+${fmtMan(Math.abs(diff))}` : `-${fmtMan(Math.abs(diff))}`} color={diff >= 0 ? C.success : C.danger} icon="🎯" compact={sc.compact} />
      <Stat label="総積立元本" value={fmtMan(principal)} color={C.secondary} icon="💵" compact={sc.compact} />
    </div>

    <div style={cardS}>
      {[
        { key: "target", label: "目標額", display: targetLabel, min: 100, max: 10000, step: 100 },
        { key: "pmt", label: "毎月の積立額", display: `¥${pmt.toLocaleString()}`, min: 5000, max: 200000, step: 1000 },
        { key: "rate", label: "年利率", display: `${rate.toFixed(1)}%`, min: 0, max: 15, step: 0.1 },
        { key: "years", label: "運用期間", display: `${years}年`, min: 1, max: 50, step: 1 },
      ].map(s => (
        <div key={s.key} style={{ marginBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
            <span style={{ fontSize: 12, color: C.textMuted }}>{s.label}</span>
            <span style={{ fontSize: 12, fontWeight: 600, color: C.text }}>{s.display}</span>
          </div>
          <input type="range" min={s.min} max={s.max} step={s.step} value={cv[s.key] || s.min}
            onInput={e => onSlide(s.key, e.target.value)}
            style={sliderStyle} />
        </div>
      ))}
      <div style={{ fontSize: 10, color: C.textMuted, marginTop: 2 }}>目標達成に必要な年利：<span style={{ color: C.primary, fontWeight: 600 }}>約{breakEven}</span></div>
    </div>

    <div style={{ ...cardS, marginTop: 14 }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: C.textMuted, marginBottom: 8 }}>積立推移（万円）</div>
      <ResponsiveContainer width="100%" height={sc.mob ? 220 : 280}>
        <ComposedChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" stroke={C.border} />
          <XAxis dataKey="label" tick={{ fill: C.textMuted, fontSize: 10 }} />
          <YAxis tick={{ fill: C.textMuted, fontSize: 10 }} unit="万" />
          <Tooltip contentStyle={ttS} formatter={v => `${v}万円`} />
          <Legend wrapperStyle={{ fontSize: 10 }} />
          <Bar dataKey="principal" name="積立元本" fill="#378ADD" stackId="stack" radius={[0, 0, 0, 0]} />
          <Bar dataKey="gain" name="複利の利益" fill="#1D9E75" stackId="stack" radius={[3, 3, 0, 0]} />
          <Line type="monotone" dataKey="target" name="目標額" stroke="#E24B4A" strokeWidth={2} strokeDasharray="6 4" dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>

    <div style={{ ...cardS, marginTop: 14 }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: C.textMuted, marginBottom: 8 }}>内訳</div>
      <STable compact={sc.compact} headers={["項目", "金額"]} rows={[
        ["毎月の積立", `¥${pmt.toLocaleString()}`],
        ["積立期間", `${years}年（${months}ヶ月）`],
        ["元本合計", `¥${principal.toLocaleString()}`],
        ["利益合計", <span style={{ color: C.success }}>¥{gain.toLocaleString()}</span>],
        [<strong>最終積立額</strong>, <strong style={{ color: C.primary }}>¥{fv.toLocaleString()}</strong>],
      ]} />
      <div style={{ marginTop: 8, padding: 8, borderRadius: 6, background: C.bg, fontSize: 10, color: C.textDim, lineHeight: 1.6 }}>
        ※ 毎月末積立・利回り一定・税金/手数料なしの簡易計算です。投資判断は必ずご自身の責任で行ってください。
      </div>
    </div>
  </div>);
}

// ═══════════════════════════════════════
// MAIN
// ═══════════════════════════════════════
// ── Tab: NISA ──
function NISATab({ sc, inp, setInp }) {
  const ns = inp.nisa || {};
  const un = (f, v) => setInp(p => ({ ...p, nisa: { ...p.nisa, [f]: v } }));
  const monthly = ns.monthly || 30000;
  const years = ns.years || 20;
  const rate = ns.rate || 5;
  const existing = ns.existing || 0;
  const result = useMemo(() => calcNISA(monthly, years, rate, existing), [monthly, years, rate, existing]);
  const chartData = useMemo(() => result.data.filter((_, i) => i % Math.max(1, Math.ceil(years / 20)) === 0 || i === result.data.length - 1).map(d => ({
    year: `${d.year}年`, nisa: Math.round(d.nisaBalance / 10000), taxable: Math.round(d.taxableBalance / 10000), invested: Math.round(d.totalInvested / 10000)
  })), [result, years]);
  const finalTotal = result.finalNisa + result.finalTaxable;

  return (<div>
    <Title icon="📈">NISA運用シミュレーション</Title>
    <InfoBox>新NISA制度（2024年〜）では年間360万円（つみたて120万＋成長240万）、生涯上限1,800万円まで非課税で運用できます。NISA枠を超えた分は課税口座（利益に20.315%課税）で運用する想定です。</InfoBox>
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
      <div style={{ flex: 1, minWidth: sc.mob ? "48%" : 100 }}><Inp label="月額積立" type="number" value={monthly} onChange={v => un("monthly", v)} suffix="円" step={5000} small /></div>
      <div style={{ flex: 1, minWidth: sc.mob ? "48%" : 80 }}><Inp label="運用年数" type="number" value={years} onChange={v => un("years", v)} suffix="年" min={1} max={40} small /></div>
      <div style={{ flex: 1, minWidth: sc.mob ? "48%" : 80 }}><Inp label="年利率" type="number" value={rate} onChange={v => un("rate", v)} suffix="%" step={0.5} min={0} max={15} small /></div>
      <div style={{ flex: 1, minWidth: sc.mob ? "48%" : 100 }}><Inp label="NISA既存残高" type="number" value={existing} onChange={v => un("existing", v)} suffix="円" step={100000} small /></div>
    </div>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
      <Stat label="NISA残高" value={fmtMan(result.finalNisa)} icon="🏦" color={C.success} compact={sc.compact} />
      <Stat label="課税口座残高" value={fmtMan(result.finalTaxable)} icon="💳" color={C.warning} compact={sc.compact} />
      <Stat label="非課税メリット" value={fmtMan(result.totalTaxSaved)} sub="節税額" icon="✨" color={C.primary} compact={sc.compact} />
    </div>
    <div style={cardS}>
      <ResponsiveContainer width="100%" height={sc.mob ? 220 : 260}>
        <ComposedChart data={chartData}><CartesianGrid strokeDasharray="3 3" stroke={C.border} /><XAxis dataKey="year" tick={{ fill: C.textMuted, fontSize: 9 }} /><YAxis tick={{ fill: C.textMuted, fontSize: 9 }} unit="万" /><Tooltip contentStyle={ttS} formatter={v => `${v}万円`} /><Legend wrapperStyle={{ fontSize: 9 }} />
          <Bar dataKey="invested" name="投資元本" fill={C.border} radius={[0,0,0,0]} />
          <Line type="monotone" dataKey="nisa" name="NISA残高" stroke={C.success} strokeWidth={2} dot={false} />
          {result.finalTaxable > 0 && <Line type="monotone" dataKey="taxable" name="課税口座" stroke={C.warning} strokeWidth={1.5} dot={false} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
    <div style={{ ...cardS, marginTop: 12 }}>
      <STable compact={sc.compact} headers={["項目", "金額"]} rows={[
        ["月額積立", `¥${monthly.toLocaleString()}`],
        ["NISA枠使用", `${Math.min(monthly * 12, 3600000).toLocaleString()}円/年`],
        ["NISA残高", `¥${result.finalNisa.toLocaleString()}`],
        ...(result.finalTaxable > 0 ? [["課税口座残高", `¥${result.finalTaxable.toLocaleString()}`]] : []),
        [<strong>合計残高</strong>, <strong style={{ color: C.primary }}>¥{finalTotal.toLocaleString()}</strong>],
        ["非課税で節約した税金", <span style={{ color: C.success }}>¥{result.totalTaxSaved.toLocaleString()}</span>],
      ]} />
    </div>
  </div>);
}

// ── Tab: Housing Compare ──
function HousingTab({ inp, sc, setInp }) {
  const hs = inp.housing || {};
  const uh = (f, v) => setInp(p => ({ ...p, housing: { ...p.housing, [f]: v } }));
  const price = hs.price || 35000000;
  const downPay = hs.downPay || 5000000;
  const loanRate = hs.loanRate || 1.5;
  const loanYears = hs.loanYears || 35;
  const maint = hs.maint || 15000;
  const propTax = hs.propTax || 120000;
  const rent = hs.rent != null ? hs.rent : (inp.expenses?.rent || 80000);
  const rentIncrease = hs.rentIncrease || 0.5;
  const compYears = hs.compYears || 35;
  const resaleRate = hs.resaleRate || 40;

  const loanAmount = price - downPay;
  const monthlyRate = loanRate / 100 / 12;
  const loanMonths = loanYears * 12;
  const monthlyPayment = monthlyRate > 0 ? Math.round(loanAmount * monthlyRate * Math.pow(1 + monthlyRate, loanMonths) / (Math.pow(1 + monthlyRate, loanMonths) - 1)) : Math.round(loanAmount / loanMonths);
  const totalLoanPayment = monthlyPayment * loanMonths;
  const totalInterest = totalLoanPayment - loanAmount;

  const chartData = useMemo(() => {
    const data = [];
    let buyCum = downPay; let rentCum = 0;
    for (let y = 0; y <= compYears; y++) {
      const annRent = rent * 12 * Math.pow(1 + rentIncrease / 100, y);
      if (y > 0) {
        rentCum += annRent;
        buyCum += (y <= loanYears ? monthlyPayment * 12 : 0) + maint * 12 + propTax;
      }
      data.push({ year: `${y}年`, buy: Math.round(buyCum / 10000), rent: Math.round(rentCum / 10000) });
    }
    return data;
  }, [compYears, rent, rentIncrease, downPay, monthlyPayment, loanYears, maint, propTax]);

  const resaleValue = Math.round(price * resaleRate / 100);
  const buyCost = downPay + totalLoanPayment + (maint * 12 + propTax) * compYears;
  const buyNet = buyCost - resaleValue;
  const rentCost = Array.from({ length: compYears }, (_, y) => rent * 12 * Math.pow(1 + rentIncrease / 100, y)).reduce((s, v) => s + v, 0);

  return (<div>
    <Title icon="🏠">住宅購入 vs 賃貸 比較</Title>
    <InfoBox>{compYears}年間の累計コストを比較します。購入には頭金・ローン返済・維持費・固定資産税が含まれ、売却想定額を差し引きます。賃貸には家賃の上昇率を反映しています。</InfoBox>
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 14 }}>
      <div style={{ ...cardS, flex: 1, minWidth: sc.mob ? "100%" : 200 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: C.primary, marginBottom: 6 }}>🏠 購入条件</div>
        <Inp label="物件価格" type="number" value={price} onChange={v => uh("price", v)} suffix="円" step={1000000} small />
        <Inp label="頭金" type="number" value={downPay} onChange={v => uh("downPay", v)} suffix="円" step={500000} small />
        <div style={{ display: "flex", gap: 4 }}>
          <div style={{ flex: 1 }}><Inp label="金利" type="number" value={loanRate} onChange={v => uh("loanRate", v)} suffix="%" step={0.1} small /></div>
          <div style={{ flex: 1 }}><Inp label="返済年数" type="number" value={loanYears} onChange={v => uh("loanYears", v)} suffix="年" small /></div>
        </div>
        <Inp label="管理・修繕費（月額）" type="number" value={maint} onChange={v => uh("maint", v)} suffix="円" step={1000} small />
        <Inp label="固定資産税（年額）" type="number" value={propTax} onChange={v => uh("propTax", v)} suffix="円" step={10000} small />
        <Inp label="売却想定（物件価格の%）" type="number" value={resaleRate} onChange={v => uh("resaleRate", v)} suffix="%" min={0} max={100} small />
        <div style={{ fontSize: 10, color: C.textMuted }}>月々返済：{fmt(monthlyPayment)}円 ／ 総利息：{fmtMan(totalInterest)}</div>
      </div>
      <div style={{ ...cardS, flex: 1, minWidth: sc.mob ? "100%" : 200 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: C.warning, marginBottom: 6 }}>🏢 賃貸条件</div>
        <Inp label="月額家賃" type="number" value={rent} onChange={v => uh("rent", v)} suffix="円" step={5000} small />
        <Inp label="年間上昇率" type="number" value={rentIncrease} onChange={v => uh("rentIncrease", v)} suffix="%" step={0.1} small />
        <Inp label="比較期間" type="number" value={compYears} onChange={v => uh("compYears", v)} suffix="年" min={5} max={50} small />
      </div>
    </div>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
      <Stat label={`購入（${compYears}年）`} value={fmtMan(buyNet)} sub={`売却${fmtMan(resaleValue)}差引後`} color={C.primary} icon="🏠" compact={sc.compact} />
      <Stat label={`賃貸（${compYears}年）`} value={fmtMan(Math.round(rentCost))} color={C.warning} icon="🏢" compact={sc.compact} />
      <Stat label="差額" value={fmtMan(Math.abs(Math.round(buyNet - rentCost)))} sub={buyNet < rentCost ? "購入が有利" : "賃貸が有利"} color={buyNet < rentCost ? C.success : C.danger} icon="⚖️" compact={sc.compact} />
    </div>
    <div style={cardS}>
      <div style={{ fontSize: 11, fontWeight: 600, color: C.textMuted, marginBottom: 8 }}>累計コスト推移（万円）</div>
      <ResponsiveContainer width="100%" height={sc.mob ? 220 : 260}>
        <LineChart data={chartData}><CartesianGrid strokeDasharray="3 3" stroke={C.border} /><XAxis dataKey="year" tick={{ fill: C.textMuted, fontSize: 9 }} /><YAxis tick={{ fill: C.textMuted, fontSize: 9 }} unit="万" /><Tooltip contentStyle={ttS} formatter={v => `${v}万円`} /><Legend wrapperStyle={{ fontSize: 9 }} />
          <Line type="monotone" dataKey="buy" name="購入" stroke={C.primary} strokeWidth={2} dot={false} />
          <Line type="monotone" dataKey="rent" name="賃貸" stroke={C.warning} strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  </div>);
}

// ── Tab: Inheritance Tax ──
function InheritanceTab({ inp, sc, setInp }) {
  const selfAge = inp.selfAge || 35;
  const ih = inp.inheritance || {};
  const ui = (f, v) => setInp(p => ({ ...p, inheritance: { ...p.inheritance, [f]: v } }));
  const assets = ih.assets || 0;
  const realEstate = ih.realEstate || 0;
  const lifeInsurance = ih.lifeInsurance || 0;
  const debtsTotal = ih.debtsTotal || 0;
  const heirs = (ih.heirs && ih.heirs > 0) ? ih.heirs : (inp.parentType === "couple" ? 1 + inp.children.length : Math.max(inp.children.length, 1));
  const totalAssets = assets + realEstate + lifeInsurance - debtsTotal;
  const insuranceDeduction = Math.min(lifeInsurance, 5000000 * heirs);
  const taxableAssets = totalAssets - insuranceDeduction;
  const result = useMemo(() => calcInheritanceTax(Math.max(taxableAssets, 0), heirs), [taxableAssets, heirs]);

  return (<div>
    <Title icon="🏛️">相続税概算シミュレーション</Title>
    <InfoBox>相続税の基礎控除は3,000万円＋600万円×法定相続人数です。この範囲内であれば非課税です。生命保険金には別途「500万円×法定相続人数」の非課税枠があります。</InfoBox>
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
      <div style={{ flex: 1, minWidth: sc.mob ? "100%" : 140 }}><Inp label="金融資産（預貯金・有価証券）" type="number" value={assets} onChange={v => ui("assets", v)} suffix="円" step={1000000} small /></div>
      <div style={{ flex: 1, minWidth: sc.mob ? "100%" : 140 }}><Inp label="不動産（評価額）" type="number" value={realEstate} onChange={v => ui("realEstate", v)} suffix="円" step={1000000} small /></div>
      <div style={{ flex: 1, minWidth: sc.mob ? "48%" : 120 }}><Inp label="生命保険金" type="number" value={lifeInsurance} onChange={v => ui("lifeInsurance", v)} suffix="円" step={1000000} small /></div>
      <div style={{ flex: 1, minWidth: sc.mob ? "48%" : 120 }}><Inp label="債務・葬儀費" type="number" value={debtsTotal} onChange={v => ui("debtsTotal", v)} suffix="円" step={1000000} small /></div>
      <div style={{ flex: 1, minWidth: sc.mob ? "48%" : 80 }}><Inp label="法定相続人数" type="number" value={heirs} onChange={v => ui("heirs", v)} suffix="人" min={1} max={10} small /></div>
    </div>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
      <Stat label="遺産総額" value={fmtMan(totalAssets)} icon="💎" compact={sc.compact} />
      <Stat label="基礎控除" value={fmtMan(result.basicDeduction)} color={C.success} icon="🛡️" compact={sc.compact} />
      <Stat label="相続税額" value={result.tax > 0 ? fmtMan(result.tax) : "非課税"} color={result.tax > 0 ? C.danger : C.success} icon={result.tax > 0 ? "💸" : "✅"} compact={sc.compact} />
    </div>
    <div style={cardS}>
      <STable compact={sc.compact} headers={["項目", "金額"]} rows={[
        ["金融資産", fmt(assets) + "円"],
        ["不動産", fmt(realEstate) + "円"],
        ["生命保険金", fmt(lifeInsurance) + "円"],
        ...(debtsTotal > 0 ? [["債務・葬儀費", `−${fmt(debtsTotal)}円`]] : []),
        [<strong>遺産総額</strong>, <strong>{fmt(totalAssets)}円</strong>],
        ["生命保険非課税枠", `−${fmt(insuranceDeduction)}円（500万×${heirs}人）`],
        ["基礎控除", `−${fmt(result.basicDeduction)}円（3000万+600万×${heirs}人）`],
        ["課税遺産総額", <span style={{ color: result.taxableBase > 0 ? C.warning : C.success }}>{fmt(result.taxableBase)}円</span>],
        [<strong>相続税額</strong>, <strong style={{ color: result.tax > 0 ? C.danger : C.success }}>{result.tax > 0 ? fmt(result.tax) + "円" : "非課税"}</strong>],
        ...(result.tax > 0 ? [["実効税率", `${result.effective}%`]] : []),
      ]} />
      {result.tax === 0 && <div style={{ marginTop: 8, padding: 8, borderRadius: 6, background: "rgba(52,211,153,0.08)", fontSize: 11, color: C.success }}>✅ 基礎控除の範囲内のため、相続税はかかりません。申告も不要です。</div>}
      {result.tax > 0 && <div style={{ marginTop: 8, padding: 8, borderRadius: 6, background: C.bg, fontSize: 10, color: C.textDim, lineHeight: 1.5 }}>
        💡 小規模宅地等の特例（居住用：評価額80%減額）や配偶者の税額軽減（1.6億円まで非課税）などの特例を適用すると、税額がさらに軽減される可能性があります。詳しくは税理士にご相談ください。
      </div>}
    </div>

    {/* 基礎控除の要件 */}
    <div style={{ ...cardS, marginTop: 14 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 10 }}>📋 基礎控除の要件と法定相続人の数え方</div>

      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: C.primary, marginBottom: 6 }}>基礎控除額の計算式</div>
        <div style={{ padding: "10px 12px", borderRadius: 8, background: C.bg, textAlign: "center", marginBottom: 6 }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: C.text }}>3,000万円 ＋ 600万円 × 法定相続人の数</span>
        </div>
        <div style={{ fontSize: 10, color: C.textMuted, lineHeight: 1.6 }}>
          遺産総額がこの基礎控除額以下であれば、相続税はかからず、原則として申告も不要です。
        </div>
      </div>

      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: C.primary, marginBottom: 6 }}>法定相続人の範囲と順位</div>
        <STable compact={sc.compact} headers={["順位", "対象者", "備考"]} rows={[
          ["常に", <strong>配偶者</strong>, "常に法定相続人（内縁は除く）"],
          ["第1順位", "子（実子・養子）", "子が死亡の場合は孫が代襲相続"],
          ["第2順位", "直系尊属（父母・祖父母）", "第1順位がいない場合のみ"],
          ["第3順位", "兄弟姉妹", "第1・第2順位がいない場合のみ"],
        ]} />
        <div style={{ fontSize: 9, color: C.textDim, marginTop: 4, lineHeight: 1.5 }}>
          ※ 上位の順位の相続人がいる場合、下位の順位は法定相続人になりません。
          例：子がいる場合、父母や兄弟姉妹は法定相続人に含まれません。
        </div>
      </div>

      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: C.primary, marginBottom: 6 }}>法定相続人の数え方（特例・注意点）</div>
        <div style={{ background: C.bg, borderRadius: 8, padding: 10, marginBottom: 6 }}>
          {[
            { label: "養子の人数制限", detail: "実子がいる場合は養子1人まで、実子がいない場合は養子2人まで法定相続人に算入", icon: "👶" },
            { label: "相続放棄した場合", detail: "相続放棄した人がいても、法定相続人の数は変わりません（放棄がなかったものとして数える）", icon: "🚫" },
            { label: "代襲相続", detail: "子が先に亡くなっている場合、その子の子（孫）が代わりに相続人になります", icon: "🔄" },
            { label: "胎児", detail: "相続開始時に胎児であった場合、すでに生まれたものとみなされ法定相続人に含まれます", icon: "🤰" },
            { label: "特別養子", detail: "特別養子縁組の養子は実子と同じ扱いとなり、養子の人数制限の対象外です", icon: "✅" },
          ].map((item, i) => (
            <div key={i} style={{ padding: "6px 0", borderBottom: i < 4 ? `1px solid ${C.border}` : "none" }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: C.text, marginBottom: 2 }}>{item.icon} {item.label}</div>
              <div style={{ fontSize: 10, color: C.textMuted, lineHeight: 1.5 }}>{item.detail}</div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ marginBottom: 8 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: C.primary, marginBottom: 6 }}>基礎控除額の早見表</div>
        <STable compact={sc.compact} headers={["法定相続人", "基礎控除額"]} rows={[
          ["1人", "3,600万円"],
          ["2人", "4,200万円"],
          ["3人", "4,800万円"],
          ["4人", "5,400万円"],
          ["5人", "6,000万円"],
        ]} />
      </div>

      <div style={{ padding: "8px 10px", borderRadius: 8, background: "rgba(56,189,248,0.06)", border: "1px solid rgba(56,189,248,0.15)", fontSize: 10, color: C.info, lineHeight: 1.6 }}>
        💡 <strong>現在の設定：</strong>法定相続人 {heirs}人 → 基礎控除額 <strong>{fmt(result.basicDeduction)}円</strong>
        {inp.parentType === "couple" && `（配偶者1人＋子${inp.children.length}人で算出）`}
        {inp.parentType !== "couple" && `（子${inp.children.length || 1}人で算出）`}
      </div>
    </div>
  </div>);
}

const TABS = [
  { id: "survivor", label: "遺族年金", icon: "🛡️", short: "遺族" },
  { id: "disability", label: "障害年金", icon: "🏥", short: "障害" },
  { id: "oldage", label: "老齢年金", icon: "🏖️", short: "老齢" },
  { id: "sickness", label: "傷病手当金", icon: "🤒", short: "傷病" },
  { id: "medical", label: "高額療養費", icon: "💊", short: "医療" },
  { id: "education", label: "教育費", icon: "🎓", short: "教育" },
  { id: "coverage", label: "必要保障額", icon: "🔒", short: "保障" },
  { id: "cashflow", label: "ライフプランCF", icon: "📊", short: "CF" },
  { id: "compound", label: "複利シミュレーション", icon: "💹", short: "複利" },
  { id: "nisa", label: "NISA運用", icon: "📈", short: "NISA" },
  { id: "housing", label: "住宅購入vs賃貸", icon: "🏠", short: "住宅" },
  { id: "inheritance", label: "相続税", icon: "🏛️", short: "相続" },
];

const DEFAULT_INP = {
  parentType: "couple",
  birthY: 1990, birthM: 4, birthD: 15, ageOnly: false, ageManual: "",
  gender: "male", empType: "employee",
  income: 5000000, carAllowance: 0, carAllowanceTaxable: false, rentalIncome: 0, rentalExpenseRate: 30, retireAge: 65,
  raiseRate: 1.5, bonusMonths: 4,
  savings: 3000000, retirementBenefit: 15000000,
  inflationRate: 1.0, careType: "none", careStartAge: 80,
  ideco: 0, housingLoanCredit: 0,
  useNenkinTeikibin: false, nenkinType: "estimate",
  nenkinBasic: "", nenkinKosei: "",
  spouseBirthY: 1992, spouseBirthM: 8, spouseBirthD: 20, spouseAgeOnly: false, spouseAgeManual: "",
  spouseIncome: 1500000, spouseRetireAge: 60, spouseEmpType: "employee",
  spouseUseNenkin: false, spouseNenkinBasic: "", spouseNenkinKosei: "", spouseNenkinType: "estimate",
  prefecture: "miyazaki",
  expenses: { food: 60000, rent: 65000, utility: 20000, comm: 12000, transport: 15000, insurance: 20000, medical: 5000, clothing: 10000, leisure: 20000, daily: 10000, other: 10000 },
  housingLoan: { monthly: 0, remainYears: 0, hasDanshin: false, inputMode: "years", endY: "", endM: "", endD: "" },
  debts: [],
  lifeEvents: [
    { name: "車買替", age: 40, amount: 3000000 },
    { name: "車買替", age: 50, amount: 3000000 },
    { name: "リフォーム", age: 55, amount: 5000000 },
  ],
  children: [
    { name: "第1子", birthY: THIS_YEAR - 5, birthM: 3, birthD: 10, ageOnly: false, ageManual: "", eduPath: "public" },
    { name: "第2子", birthY: THIS_YEAR - 2, birthM: 7, birthD: 1, ageOnly: false, ageManual: "", eduPath: "public" },
  ],
  // タブ別データ（自動保存対象）
  medicalItems: [{ name: "診察・検査", cost: 300000 }, { name: "手術", cost: 500000 }, { name: "入院（14日間）", cost: 200000 }],
  compound: { target: 2000, pmt: 30000, rate: 5, years: 25 },
  nisa: { monthly: 30000, years: 20, rate: 5, existing: 0 },
  housing: { price: 35000000, downPay: 5000000, loanRate: 1.5, loanYears: 35, maint: 15000, propTax: 120000, rent: 80000, rentIncrease: 0.5, compYears: 35, resaleRate: 40 },
  inheritance: { assets: 50000000, realEstate: 20000000, lifeInsurance: 10000000, debtsTotal: 0, heirs: -1 },
};

// ═══════════════════════════════════════
// CUSTOMER MANAGEMENT
// ═══════════════════════════════════════
function SimulatorMain({ customerId, customerName, onBack, sc }) {
  const [tab, setTab] = useState("survivor");
  const [drawer, setDrawer] = useState(false);
  const [inp, setInp] = useState(DEFAULT_INP);
  const [saveStatus, setSaveStatus] = useState("");
  const [loaded, setLoaded] = useState(false);
  const saveTimer = useRef(null);
  const storageKey = customerId ? `customer:${customerId}` : "lifeplan-data";

  useEffect(() => {
    setLoaded(false);
    (async () => {
      try {
        const result = await storage.get(storageKey);
        if (result && result.value) {
          const saved = JSON.parse(result.value);
          setInp({ ...DEFAULT_INP, ...saved });
          setSaveStatus("✅ データを復元しました");
          setTimeout(() => setSaveStatus(""), 3000);
        } else {
          setInp(DEFAULT_INP);
        }
      } catch (e) { setInp(DEFAULT_INP); }
      setLoaded(true);
    })();
  }, [customerId, storageKey]);

  useEffect(() => {
    if (!loaded) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        await storage.set(storageKey, JSON.stringify(inp));
        // 顧客リストの更新日時も更新
        if (customerId) {
          try {
            const listResult = await storage.get("customers-list");
            if (listResult && listResult.value) {
              const list = JSON.parse(listResult.value);
              const idx = list.findIndex(c => c.id === customerId);
              if (idx >= 0) { list[idx].updatedAt = new Date().toISOString(); await storage.set("customers-list", JSON.stringify(list)); }
            }
          } catch (e) {}
        }
        setSaveStatus("💾 自動保存済み");
        setTimeout(() => setSaveStatus(""), 2000);
      } catch (e) {}
    }, 1000);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, [inp, loaded, storageKey, customerId]);

  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [viewTarget, setViewTarget] = useState("self"); // "self" or "spouse"
  // ひとり親に変更した場合は世帯主に戻す
  useEffect(() => { if (inp.parentType !== "couple") setViewTarget("self"); }, [inp.parentType]);
  const resetData = async () => {
    setInp(DEFAULT_INP);
    try { await storage.delete(storageKey); } catch (e) {}
    setSaveStatus("🔄 リセットしました");
    setShowResetConfirm(false);
    setTimeout(() => setSaveStatus(""), 2000);
  };

  const derived = useMemo(() => ({
    ...inp,
    selfAge: inp.ageOnly ? (inp.ageManual || 0) : calcAge(inp.birthY, inp.birthM, inp.birthD),
    spouseAge: inp.spouseAgeOnly ? (inp.spouseAgeManual || 0) : calcAge(inp.spouseBirthY, inp.spouseBirthM, inp.spouseBirthD),
  }), [inp]);

  // 配偶者視点に切り替えたデータ
  const viewDerived = useMemo(() => {
    if (viewTarget !== "spouse" || inp.parentType !== "couple") return derived;
    return {
      ...inp,
      // 本人と配偶者を入れ替え
      income: inp.spouseIncome || 0,
      empType: inp.spouseEmpType || "employee",
      birthY: inp.spouseBirthY, birthM: inp.spouseBirthM, birthD: inp.spouseBirthD,
      ageOnly: inp.spouseAgeOnly, ageManual: inp.spouseAgeManual,
      retireAge: inp.spouseRetireAge || 60,
      gender: inp.gender === "male" ? "female" : "male",
      carAllowance: 0, carAllowanceTaxable: false,
      useNenkinTeikibin: inp.spouseUseNenkin,
      nenkinType: inp.spouseNenkinType || "estimate",
      nenkinBasic: inp.spouseNenkinBasic, nenkinKosei: inp.spouseNenkinKosei,
      // 配偶者側に元の世帯主情報を入れる
      spouseIncome: inp.income,
      spouseEmpType: inp.empType,
      spouseBirthY: inp.birthY, spouseBirthM: inp.birthM, spouseBirthD: inp.birthD,
      spouseAgeOnly: inp.ageOnly, spouseAgeManual: inp.ageManual,
      spouseRetireAge: inp.retireAge,
      spouseUseNenkin: inp.useNenkinTeikibin,
      spouseNenkinType: inp.nenkinType,
      spouseNenkinBasic: inp.nenkinBasic, spouseNenkinKosei: inp.nenkinKosei,
      // 年齢も入れ替え
      selfAge: inp.spouseAgeOnly ? (inp.spouseAgeManual || 0) : calcAge(inp.spouseBirthY, inp.spouseBirthM, inp.spouseBirthD),
      spouseAge: inp.ageOnly ? (inp.ageManual || 0) : calcAge(inp.birthY, inp.birthM, inp.birthD),
    };
  }, [viewTarget, inp, derived]);

  // 個人給付系タブは viewDerived、世帯全体系タブは derived を使用
  const isPersonalTab = ["survivor", "disability", "oldage", "sickness", "medical"].includes(tab);
  const activeInp = isPersonalTab ? viewDerived : derived;

  const content = useMemo(() => {
    const p = { inp: activeInp, sc, setInp };
    const pHousehold = { inp: derived, sc, setInp };
    return {
      survivor: <SurvivorTab {...p} />, disability: <DisabilityTab {...p} />, oldage: <OldAgeTab {...p} />,
      sickness: <SicknessTab {...p} />, medical: <MedicalTab {...p} />,
      education: <EducationTab {...pHousehold} />, coverage: <CoverageTab {...pHousehold} />,
      cashflow: <CashFlowTab {...pHousehold} />,
      compound: <CompoundTab sc={sc} inp={derived} setInp={setInp} />,
      nisa: <NISATab sc={sc} inp={derived} setInp={setInp} />,
      housing: <HousingTab {...pHousehold} setInp={setInp} />,
      inheritance: <InheritanceTab {...pHousehold} setInp={setInp} />,
    }[tab];
  }, [tab, activeInp, derived, sc]);

  return (
    <div style={{ fontFamily: "'Noto Sans JP','Hiragino Sans',sans-serif", background: C.bg, color: C.text, height: "100vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <div style={{ padding: sc.mob ? "9px 10px" : "11px 14px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", gap: 7, flexShrink: 0 }}>
        {onBack && <button onClick={onBack} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 7, color: C.text, padding: "6px 8px", cursor: "pointer", fontSize: 13, lineHeight: 1, flexShrink: 0 }}>←</button>}
        {sc.compact && <button onClick={() => setDrawer(true)} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 7, color: C.text, padding: "6px 8px", cursor: "pointer", fontSize: 14, lineHeight: 1 }}>☰</button>}
        <div style={{ width: 26, height: 26, borderRadius: 6, background: `linear-gradient(135deg, ${C.primary}, ${C.secondary})`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, flexShrink: 0 }}>📋</div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h1 style={{ margin: 0, fontSize: sc.mob ? 12 : 14, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{customerName || "ライフプランシミュレーター"}</h1>
          {!sc.mob && <p style={{ margin: 0, fontSize: 9, color: C.textDim }}>{customerName ? "ライフプランシミュレーション" : "年金・医療費・教育費・保障額を総合試算"}</p>}
        </div>
        {sc.compact && <button onClick={() => setDrawer(true)} style={{ background: C.primary, border: "none", borderRadius: 7, color: C.bg, padding: "5px 9px", cursor: "pointer", fontSize: 10, fontWeight: 700, flexShrink: 0 }}>条件入力</button>}
        {saveStatus && <span style={{ fontSize: 9, color: C.success, flexShrink: 0 }}>{saveStatus}</span>}
        {!sc.compact && <button onClick={() => setShowResetConfirm(true)} style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: 6, color: C.textDim, padding: "4px 8px", cursor: "pointer", fontSize: 9, flexShrink: 0, marginLeft: saveStatus ? 8 : 0 }}>リセット</button>}
      </div>

      <div style={{ display: "flex", flex: 1, overflow: "hidden", position: "relative" }}>
        {sc.desk && (
          <div style={{ width: 330, minWidth: 330, borderRight: `1px solid ${C.border}`, overflowY: "auto", padding: 14, background: C.card, display: "flex", flexDirection: "column" }}>
            <div style={{ flex: 1 }}><Sidebar inp={inp} set={setInp} sc={sc} /></div>
            <button onClick={() => setShowResetConfirm(true)} style={{ width: "100%", padding: 8, borderRadius: 7, border: `1px solid ${C.border}`, cursor: "pointer", fontWeight: 600, fontSize: 10, background: "transparent", color: C.textDim, marginTop: 8 }}>🔄 すべてリセット</button>
          </div>
        )}

        {sc.compact && drawer && (
          <div style={{ position: "absolute", inset: 0, zIndex: 100, display: "flex" }}>
            <div onClick={() => setDrawer(false)} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.55)", backdropFilter: "blur(2px)" }} />
            <div style={{ position: "relative", width: sc.mob ? "90%" : 350, maxWidth: "93%", background: C.card, overflowY: "auto", padding: 14, zIndex: 101, borderRight: `1px solid ${C.border}`, display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>条件入力</span>
                <button onClick={() => setDrawer(false)} style={{ background: "none", border: "none", color: C.textMuted, fontSize: 16, cursor: "pointer" }}>✕</button>
              </div>
              <div style={{ flex: 1, overflowY: "auto" }}><Sidebar inp={inp} set={setInp} sc={sc} /></div>
              <button onClick={() => setDrawer(false)} style={{ width: "100%", padding: 11, borderRadius: 9, border: "none", cursor: "pointer", fontWeight: 700, fontSize: 12, background: C.primary, color: C.bg, marginTop: 10, flexShrink: 0 }}>結果を見る</button>
              <button onClick={() => setShowResetConfirm(true)} style={{ width: "100%", padding: 8, borderRadius: 7, border: `1px solid ${C.border}`, cursor: "pointer", fontWeight: 600, fontSize: 10, background: "transparent", color: C.textDim, marginTop: 6, flexShrink: 0 }}>🔄 すべてリセット</button>
            </div>
          </div>
        )}

        <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", minWidth: 0 }}>
          <div style={{ display: "flex", gap: 1, padding: sc.mob ? "5px 4px 0" : "7px 12px 0", overflowX: "auto", borderBottom: `1px solid ${C.border}`, flexShrink: 0, WebkitOverflowScrolling: "touch" }}>
            {TABS.map(t => (
              <button key={t.id} onClick={() => setTab(t.id)} style={{
                padding: sc.mob ? "6px 5px" : "7px 10px", fontSize: sc.mob ? 9 : 10, fontWeight: 600,
                border: "none", cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0,
                background: tab === t.id ? C.card : "transparent", color: tab === t.id ? C.primary : C.textDim,
                borderRadius: "5px 5px 0 0", borderBottom: tab === t.id ? `2px solid ${C.primary}` : "2px solid transparent",
              }}><span style={{ marginRight: sc.mob ? 1 : 3 }}>{t.icon}</span>{sc.mob ? t.short : t.label}</button>
            ))}
          </div>
          {/* 世帯主/配偶者 切り替え */}
          {inp.parentType === "couple" && isPersonalTab && (
            <div style={{ display: "flex", alignItems: "center", gap: 6, padding: sc.mob ? "6px 8px" : "8px 14px", borderBottom: `1px solid ${C.border}`, flexShrink: 0, background: C.card }}>
              <span style={{ fontSize: 10, color: C.textDim, marginRight: 2 }}>対象者：</span>
              {[
                { key: "self", label: inp.gender === "male" ? "夫（世帯主）" : "妻（世帯主）" },
                { key: "spouse", label: inp.gender === "male" ? "妻（配偶者）" : "夫（配偶者）" },
              ].map(opt => (
                <button key={opt.key} onClick={() => setViewTarget(opt.key)} style={{
                  padding: sc.mob ? "4px 10px" : "5px 14px", borderRadius: 6, border: "none", cursor: "pointer",
                  fontWeight: 600, fontSize: sc.mob ? 10 : 11, transition: "all 0.15s",
                  background: viewTarget === opt.key ? C.primary : C.bg,
                  color: viewTarget === opt.key ? C.bg : C.textMuted,
                }}>{opt.label}</button>
              ))}
              {viewTarget === "spouse" && (
                <span style={{ fontSize: 9, color: C.info, marginLeft: 4 }}>配偶者の条件で試算中</span>
              )}
            </div>
          )}
          <div style={{ flex: 1, overflowY: "auto", padding: sc.mob ? 9 : sc.tab ? 14 : 20 }}>{content}</div>
        </div>
      </div>
      {/* リセット確認モーダル */}
      {showResetConfirm && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200 }}>
          <div style={{ background: C.card, borderRadius: 12, padding: 20, width: sc.mob ? "85%" : 340, border: `1px solid ${C.border}` }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 700, color: C.text, marginBottom: 8 }}>データのリセット</div>
            <div style={{ fontSize: 13, color: C.textMuted, marginBottom: 16 }}>すべての入力データを初期値に戻しますか？<br/>この操作は取り消せません。</div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button onClick={() => setShowResetConfirm(false)} style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted, cursor: "pointer", fontSize: 13 }}>キャンセル</button>
              <button onClick={resetData} style={{ padding: "8px 20px", borderRadius: 8, border: "none", background: C.danger, color: "#fff", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>リセットする</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════
// CUSTOMER LIST & APP WRAPPER
// ═══════════════════════════════════════
function CustomerList({ onSelect, onCreate, customers, onDelete, onDuplicate, sc }) {
  const [search, setSearch] = useState("");
  const filtered = customers.filter(c => !search || c.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <div style={{ fontFamily: "'Noto Sans JP','Hiragino Sans',sans-serif", background: C.bg, color: C.text, height: "100vh", display: "flex", flexDirection: "column" }}>
      <div style={{ padding: sc.mob ? "14px 12px" : "18px 20px", borderBottom: `1px solid ${C.border}` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: `linear-gradient(135deg, ${C.primary}, ${C.secondary})`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>📋</div>
          <div>
            <h1 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>ライフプランシミュレーター</h1>
            <p style={{ margin: 0, fontSize: 11, color: C.textDim }}>顧客ごとにライフプランを作成・管理</p>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <input style={{ flex: 1, padding: "10px 14px", borderRadius: 8, border: `1px solid ${C.border}`, background: C.inputBg, color: C.text, fontSize: 14, outline: "none" }} placeholder="顧客名で検索..." value={search} onChange={e => setSearch(e.target.value)} />
          <button onClick={onCreate} style={{ padding: "10px 18px", borderRadius: 8, border: "none", cursor: "pointer", fontWeight: 700, fontSize: 13, background: C.primary, color: C.bg, whiteSpace: "nowrap", flexShrink: 0 }}>＋ 新規作成</button>
        </div>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: sc.mob ? 12 : 20 }}>
        {filtered.length === 0 ? (
          <div style={{ textAlign: "center", padding: "60px 20px", color: C.textDim }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>📂</div>
            <div style={{ fontSize: 14, marginBottom: 6 }}>{customers.length === 0 ? "顧客データがありません" : "検索結果がありません"}</div>
            <div style={{ fontSize: 12 }}>{customers.length === 0 && "「＋ 新規作成」から最初の顧客を作成しましょう"}</div>
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: sc.mob ? "1fr" : sc.tab ? "1fr 1fr" : "1fr 1fr 1fr", gap: 10 }}>
            {filtered.map(c => (
              <div key={c.id} onClick={() => onSelect(c)} style={{ ...cardS, cursor: "pointer", transition: "border-color 0.2s", position: "relative" }}
                onMouseEnter={e => e.currentTarget.style.borderColor = C.primary}
                onMouseLeave={e => e.currentTarget.style.borderColor = C.border}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: C.text, marginBottom: 3 }}>{c.name}</div>
                    <div style={{ fontSize: 10, color: C.textDim }}>作成：{new Date(c.createdAt).toLocaleDateString("ja-JP")}</div>
                    <div style={{ fontSize: 10, color: C.textDim }}>更新：{new Date(c.updatedAt).toLocaleDateString("ja-JP", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" })}</div>
                  </div>
                  <div style={{ display: "flex", gap: 4 }} onClick={e => e.stopPropagation()}>
                    <button onClick={() => onDuplicate(c)} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 5, color: C.textMuted, padding: "3px 6px", cursor: "pointer", fontSize: 10 }} title="複製">📄</button>
                    <button onClick={() => onDelete(c)} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 5, color: C.danger, padding: "3px 6px", cursor: "pointer", fontSize: 10 }} title="削除">🗑</button>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {c.summary && Object.entries(c.summary).map(([k, v]) => (
                    <span key={k} style={{ fontSize: 9, padding: "2px 6px", borderRadius: 4, background: C.bg, color: C.textMuted }}>{k}：{v}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div style={{ padding: "10px 20px", borderTop: `1px solid ${C.border}`, fontSize: 10, color: C.textDim, textAlign: "center" }}>
        {customers.length}件の顧客データ
      </div>
    </div>
  );
}

export default function App() {
  const sc = useScreen();
  const [customers, setCustomers] = useState([]);
  const [activeCustomer, setActiveCustomer] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [dupTarget, setDupTarget] = useState(null);
  const [dupName, setDupName] = useState("");
  const [delTarget, setDelTarget] = useState(null);

  // 顧客リスト読み込み + 旧データの移行
  useEffect(() => {
    (async () => {
      try {
        const result = await storage.get("customers-list");
        if (result && result.value) {
          setCustomers(JSON.parse(result.value));
        } else {
          try {
            const oldData = await storage.get("lifeplan-data");
            if (oldData && oldData.value) {
              const id = "migrated_" + Date.now().toString(36);
              const now = new Date().toISOString();
              const migratedCustomer = { id, name: "マイプラン（移行データ）", createdAt: now, updatedAt: now, summary: {} };
              await storage.set(`customer:${id}`, oldData.value);
              await storage.set("customers-list", JSON.stringify([migratedCustomer]));
              setCustomers([migratedCustomer]);
            }
          } catch (e) {}
        }
      } catch (e) {}
      setLoaded(true);
    })();
  }, []);

  const saveList = async (list) => {
    setCustomers(list);
    try { await storage.set("customers-list", JSON.stringify(list)); } catch (e) {}
  };

  const createCustomer = async () => {
    if (!newName.trim()) return;
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const now = new Date().toISOString();
    const newCustomer = { id, name: newName.trim(), createdAt: now, updatedAt: now, summary: {} };
    const newList = [newCustomer, ...customers];
    await saveList(newList);
    setNewName("");
    setShowNewForm(false);
    setActiveCustomer(newCustomer);
  };

  const deleteCustomer = async () => {
    if (!delTarget) return;
    const newList = customers.filter(x => x.id !== delTarget.id);
    await saveList(newList);
    try { await storage.delete(`customer:${delTarget.id}`); } catch (e) {}
    setDelTarget(null);
  };

  const duplicateCustomer = async () => {
    if (!dupTarget || !dupName.trim()) return;
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const now = new Date().toISOString();
    const newCustomer = { id, name: dupName.trim(), createdAt: now, updatedAt: now, summary: dupTarget.summary || {} };
    try {
      const srcData = await storage.get(`customer:${dupTarget.id}`);
      if (srcData && srcData.value) await storage.set(`customer:${id}`, srcData.value);
    } catch (e) {}
    const newList = [newCustomer, ...customers];
    await saveList(newList);
    setDupTarget(null);
    setDupName("");
  };

  const handleBack = async () => {
    if (activeCustomer) {
      try {
        const result = await storage.get(`customer:${activeCustomer.id}`);
        if (result && result.value) {
          const data = JSON.parse(result.value);
          const summary = {};
          if (data.parentType === "couple") summary["世帯"] = "夫婦";
          else if (data.parentType === "singleMother") summary["世帯"] = "シングルマザー";
          else summary["世帯"] = "シングルファザー";
          if (data.income) summary["年収"] = `${Math.round(data.income / 10000)}万`;
          if (data.children?.length) summary["子"] = `${data.children.length}人`;
          const updated = customers.map(c => c.id === activeCustomer.id ? { ...c, summary, updatedAt: new Date().toISOString() } : c);
          await saveList(updated);
        }
      } catch (e) {}
    }
    setActiveCustomer(null);
  };

  if (!loaded) return <div style={{ background: C.bg, color: C.text, height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Noto Sans JP',sans-serif" }}>読み込み中...</div>;

  if (activeCustomer) {
    return <SimulatorMain customerId={activeCustomer.id} customerName={activeCustomer.name} onBack={handleBack} sc={sc} />;
  }

  // モーダルオーバーレイのスタイル
  const modalOverlay = { position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200 };
  const modalBox = { background: C.card, borderRadius: 12, padding: 20, width: sc.mob ? "90%" : 360, border: `1px solid ${C.border}` };

  return (
    <div style={{ fontFamily: "'Noto Sans JP','Hiragino Sans',sans-serif", background: C.bg, color: C.text, height: "100vh", display: "flex", flexDirection: "column", position: "relative" }}>
      <CustomerList onSelect={setActiveCustomer} onCreate={() => { setShowNewForm(true); setNewName(""); }} customers={customers} onDelete={c => setDelTarget(c)} onDuplicate={c => { setDupTarget(c); setDupName(`${c.name}（コピー）`); }} sc={sc} />

      {/* 新規作成モーダル */}
      {showNewForm && (
        <div style={modalOverlay} onClick={() => setShowNewForm(false)}>
          <div style={modalBox} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 700, color: C.text, marginBottom: 14 }}>新規顧客の作成</div>
            <input style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: `1px solid ${C.border}`, background: C.inputBg, color: C.text, fontSize: 14, outline: "none", boxSizing: "border-box", marginBottom: 14 }}
              placeholder="顧客名を入力" value={newName} onChange={e => setNewName(e.target.value)}
              onKeyDown={e => e.key === "Enter" && createCustomer()} autoFocus />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button onClick={() => setShowNewForm(false)} style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted, cursor: "pointer", fontSize: 13 }}>キャンセル</button>
              <button onClick={createCustomer} disabled={!newName.trim()} style={{ padding: "8px 20px", borderRadius: 8, border: "none", background: newName.trim() ? C.primary : C.border, color: newName.trim() ? C.bg : C.textDim, cursor: newName.trim() ? "pointer" : "default", fontSize: 13, fontWeight: 700 }}>作成</button>
            </div>
          </div>
        </div>
      )}

      {/* 削除確認モーダル */}
      {delTarget && (
        <div style={modalOverlay} onClick={() => setDelTarget(null)}>
          <div style={modalBox} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 700, color: C.text, marginBottom: 8 }}>顧客データの削除</div>
            <div style={{ fontSize: 13, color: C.textMuted, marginBottom: 16 }}>「{delTarget.name}」のデータを完全に削除しますか？<br/>この操作は取り消せません。</div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button onClick={() => setDelTarget(null)} style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted, cursor: "pointer", fontSize: 13 }}>キャンセル</button>
              <button onClick={deleteCustomer} style={{ padding: "8px 20px", borderRadius: 8, border: "none", background: C.danger, color: "#fff", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>削除する</button>
            </div>
          </div>
        </div>
      )}

      {/* 複製モーダル */}
      {dupTarget && (
        <div style={modalOverlay} onClick={() => setDupTarget(null)}>
          <div style={modalBox} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 700, color: C.text, marginBottom: 8 }}>顧客データの複製</div>
            <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 12 }}>「{dupTarget.name}」のデータをコピーして新規作成します</div>
            <input style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: `1px solid ${C.border}`, background: C.inputBg, color: C.text, fontSize: 14, outline: "none", boxSizing: "border-box", marginBottom: 14 }}
              placeholder="コピー先の顧客名" value={dupName} onChange={e => setDupName(e.target.value)}
              onKeyDown={e => e.key === "Enter" && duplicateCustomer()} autoFocus />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button onClick={() => setDupTarget(null)} style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted, cursor: "pointer", fontSize: 13 }}>キャンセル</button>
              <button onClick={duplicateCustomer} disabled={!dupName.trim()} style={{ padding: "8px 20px", borderRadius: 8, border: "none", background: dupName.trim() ? C.primary : C.border, color: dupName.trim() ? C.bg : C.textDim, cursor: dupName.trim() ? "pointer" : "default", fontSize: 13, fontWeight: 700 }}>複製する</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
