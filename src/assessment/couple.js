'use strict';
const { DOMAINS, DOMAIN_ORDER } = require('./items');

const BAND_INDEX = { very_low: 0, low: 1, average: 2, high: 3, very_high: 4 };

// محاسبه هم‌خوانی تحلیلی زوج پیش از ازدواج (راهنمای مشاوره، نه تشخیص یا تضمین ازدواج!)
function analyzeCouple(res1, res2, p1Name = 'نفر اول', p2Name = 'نفر دوم') {
  const d1Map = new Map(res1.domains.map((d) => [d.code, d]));
  const d2Map = new Map(res2.domains.map((d) => [d.code, d]));
  const f1Map = new Map(res1.facets.map((f) => [f.code, f]));
  const f2Map = new Map(res2.facets.map((f) => [f.code, f]));

  const weights = { N: 0.24, A: 0.24, C: 0.20, E: 0.16, O: 0.16 };

  const domainComparisons = DOMAIN_ORDER.map((code) => {
    const d1 = d1Map.get(code);
    const d2 = d2Map.get(code);
    const def = DOMAINS[code];
    const b1 = BAND_INDEX[d1.bandKey];
    const b2 = BAND_INDEX[d2.bandKey];
    const absDiff = Math.abs(d1.score - d2.score);
    const bandDiff = Math.abs(b1 - b2);
    const pctDiff = Math.round((absDiff / def.maxScore) * 100);

    // نمره هم‌خوانی ۱..۱۰۰ بر اساس منطق روان‌شناسی روابط زوجی (نه صرفاً تفاوت مطلق!)
    let harmony = Math.max(20, Math.round(100 - (absDiff / 70) * 60));
    let status = 'aligned';
    let statusLabel = 'هم‌خوانی خوب';
    let note = '';

    if (code === 'N') {
      if (b1 >= 3 && b2 >= 3) {
        harmony = Math.min(harmony, b1 === 4 && b2 === 4 ? 32 : 45);
        status = 'risk';
        statusLabel = 'نیازمند مهارت تنظیم هیجان مشترک';
        note = 'هر دو نفر حساسیت هیجانی بالایی دارند؛ در تعارض‌ها احتمال تشدید تنش و سوءبرداشت دوطرفه وجود دارد.';
      } else if (b1 <= 1 && b2 <= 1) {
        harmony = Math.max(harmony, 90);
        status = 'aligned';
        statusLabel = 'نقطه قوت: آرامش و ثبات مشترک';
        note = 'هر دو در مدیریت فشارهای زندگی خونسرد و پایدارند و می‌توانند تکیه‌گاه آرامش یکدیگر باشند.';
      } else if (bandDiff >= 3) {
        harmony = Math.min(harmony, 55);
        status = 'gap';
        statusLabel = 'تفاوت زیاد در حساسیت هیجانی';
        note = 'ممکن است یک نفر احساس نگرانی شدیدی داشته باشد و نفر دیگر موضوع را کم‌اهمیت ببیند؛ آموزش همدلی ضروری است.';
      } else if (bandDiff === 2) {
        status = 'complement';
        statusLabel = 'تکمیل‌کننده با نیاز به گفت‌وگو';
        note = 'تفاوت متعادل در سطح واکنش هیجانی؛ فرد آرام‌تر می‌تواند به تعدیل اضطراب کمک کند به شرط آنکه احساسات طرف مقابل تأیید شود.';
      } else {
        note = 'واکنش هیجانی و سطح تحمل استرس هر دو در محدوده نزدیک و هم‌راستاست.';
      }
    } else if (code === 'A') {
      if (b1 <= 1 && b2 <= 1) {
        harmony = Math.min(harmony, 36);
        status = 'risk';
        statusLabel = 'ریسک تشدید تعارض';
        note = 'هر دو رویکرد صریح/رقابتی دارند؛ در بحث‌ها احتمال لج‌بازی یا سختی در کوتاه‌آمدن افزایش می‌یابد.';
      } else if (b1 >= 3 && b2 >= 3) {
        harmony = Math.max(harmony, 92);
        status = 'aligned';
        statusLabel = 'نقطه قوت: همدلی و سازگاری بالا';
        note = 'هر دو به همکاری، احترام متقابل و آرامش رابطه اهمیت می‌دهند؛ زمینه بسیار خوبی برای حل مسالمت‌آمیز تعارض وجود دارد.';
      } else if (bandDiff >= 2) {
        status = 'gap';
        statusLabel = 'تفاوت در سبک حل تعارض';
        note = 'ممکن است فرد سازگارتر احساس کند همیشه کوتاه می‌آید؛ توافق بر سر مرزبندی منصفانه و احترام متقابل مهم است.';
      } else {
        note = 'سطح همکاری، اعتماد و نوع‌دوستی در هر دو نزدیک است.';
      }
    } else if (code === 'C') {
      if (b1 >= 3 && b2 >= 3) {
        harmony = Math.max(harmony, 88);
        status = 'aligned';
        statusLabel = 'نقطه قوت: تعهد و نظم مشترک';
        note = 'هر دو در برنامه‌ریزی، انجام تعهدات مالی/خانه و پیگیری اهداف زندگی مشترک هم‌سوی قابل اتکایی دارند.';
      } else if (b1 <= 1 && b2 <= 1) {
        harmony = Math.min(harmony, 58);
        status = 'complement';
        statusLabel = 'نیاز به ساختار و تقسیم وظایف';
        note = 'هر دو انعطاف‌پذیر و کم‌قید به برنامه سخت‌گیرانه‌اند؛ ممکن است در مدیریت امور مالی یا زمان‌بندی دچار غافلگیری شوید.';
      } else if (bandDiff >= 2) {
        harmony = Math.min(harmony, 52);
        status = 'gap';
        statusLabel = 'تفاوت در نظم و برنامه‌ریزی';
        note = 'یکی از رایج‌ترین منابع اصطکاک در ازدواج؛ گفت‌وگو درباره نظم خانه، مدیریت مالی و مهلت‌های انجام کار ضروری است.';
      } else {
        note = 'الگوی مسئولیت‌پذیری و برنامه‌ریزی روزمره دو نفر هم‌راستاست.';
      }
    } else if (code === 'E') {
      if (bandDiff >= 3) {
        harmony = Math.min(harmony, 48);
        status = 'gap';
        statusLabel = 'تضاد انرژی اجتماعی';
        note = 'یک نفر به تعامل و مهمانی‌های بیشتر و نفر دیگر به خلوت و سکوت نیاز دارد؛ نیاز به برنامه توافقی برای زمان مشترک و فردی.';
      } else if (bandDiff === 2) {
        status = 'complement';
        statusLabel = 'تکمیل‌کننده اجتماعی';
        note = 'تفاوت متعادل در برون‌گرایی؛ در صورت احترام به نیازهای هر دو طرف می‌تواند پویایی ایجاد کند.';
      } else {
        note = 'نیاز به ارتباطات اجتماعی، سطح انرژی و تفریحات دو نفر هماهنگ است.';
      }
    } else if (code === 'O') {
      if (bandDiff >= 3) {
        harmony = Math.min(harmony, 50);
        status = 'gap';
        statusLabel = 'تفاوت دیدگاه و سبک زندگی';
        note = 'تفاوت چشمگیر بین سنت‌گرایی و نوگرایی می‌تواند بر تربیت فرزند، سبک تفریح و تصمیم‌های ارزشی اثر بگذارد.';
      } else if (bandDiff === 2) {
        status = 'complement';
        statusLabel = 'تنوع فکری متعادل';
        note = 'تفاوت ملایم می‌تواند تعادل خوبی بین خلاقیت و عمل‌گرایی در خانواده بسازد.';
      } else {
        note = 'در میزان گشودگی به تجربه‌ها، ارزش‌ها و علائق فکری هم‌سویی خوبی دارید.';
      }
    }

    return {
      code,
      name: def.name,
      short: def.short,
      color: def.color,
      maxScore: def.maxScore,
      p1Score: d1.score,
      p2Score: d2.score,
      p1Pct: Math.round((d1.score / def.maxScore) * 100),
      p2Pct: Math.round((d2.score / def.maxScore) * 100),
      p1Band: d1.bandLabel,
      p2Band: d2.bandLabel,
      p1BandKey: d1.bandKey,
      p2BandKey: d2.bandKey,
      absDiff,
      pctDiff,
      signedDiff: d1.score - d2.score,
      higher: d1.score === d2.score ? 'tie' : (d1.score > d2.score ? 'p1' : 'p2'),
      harmony,
      status,
      statusLabel,
      note,
      weight: weights[code],
    };
  });

  const facetComparisons = res1.facets.map((f1) => {
    const f2 = f2Map.get(f1.code);
    const absDiff = Math.abs(f1.score - f2.score);
    const domDef = DOMAINS[f1.domain];
    return {
      code: f1.code,
      domain: f1.domain,
      domainName: domDef ? domDef.name : f1.domain,
      domainColor: domDef ? domDef.color : '#64748b',
      name: f1.name,
      short: f1.short,
      p1Score: f1.score,
      p2Score: f2.score,
      p1Band: f1.bandLabel,
      p2Band: f2.bandLabel,
      absDiff,
      signedDiff: f1.score - f2.score,
      higher: f1.score === f2.score ? 'tie' : (f1.score > f2.score ? 'p1' : 'p2'),
      status: absDiff <= 5 ? 'aligned' : (absDiff <= 10 ? 'moderate' : 'gap'),
    };
  });

  const overallScore = Math.round(
    domainComparisons.reduce((sum, d) => sum + d.harmony * d.weight, 0)
  );
  const overallLabel = overallScore >= 80
    ? 'هم‌خوانی بسیار بالا'
    : overallScore >= 65
      ? 'هم‌خوانی خوب (مکمل)'
      : overallScore >= 50
        ? 'متعادل — نیازمند گفت‌وگوی هدفمند'
        : 'شکاف‌های مهم — نیازمند مشاوره تخصصی عمیق‌تر';

  const strengths = domainComparisons.filter((d) => d.status === 'aligned');
  const risks = domainComparisons.filter((d) => d.status === 'risk' || d.status === 'gap');
  const closestFacets = facetComparisons.slice().sort((a, b) => a.absDiff - b.absDiff).slice(0, 6);
  const widestFacets = facetComparisons.slice().sort((a, b) => b.absDiff - a.absDiff).slice(0, 6);

  // پرسش‌های تخصصی پیشنهادی برای جلسه مشاوره پیش از ازدواج
  const counselingQuestions = [];
  for (const d of risks) {
    if (d.code === 'N') {
      counselingQuestions.push('وقتی هر دو تحت فشار یا استرس هستید، چگونه می‌توانید قبل از بالا گرفتن بحث یک وقفه آرامش‌بخش تعریف کنید؟');
    } else if (d.code === 'A') {
      counselingQuestions.push('در اختلاف‌نظرهای مهم، خط قرمزهای احترام متقابل و روش مصالحه مورد قبول هر دوی شما چیست؟');
    } else if (d.code === 'C') {
      counselingQuestions.push('توقعات شما درباره نظم خانه، پس‌انداز و تقسیم وظایف مالی و اجرایی چگونه هماهنگ خواهد شد؟');
    } else if (d.code === 'E') {
      counselingQuestions.push('در طول هفته چقدر زمان برای معاشرت با خانواده/دوستان و چقدر زمان برای خلوت فردی نیاز دارید؟');
    } else if (d.code === 'O') {
      counselingQuestions.push('دیدگاه هر یک درباره سنت‌ها، سبک زندگی، ارزش‌های تربیتی و پذیرش تغییرات جدید چیست؟');
    }
  }
  const topFacetGap = widestFacets[0];
  if (topFacetGap && topFacetGap.absDiff >= 8) {
    counselingQuestions.push(`در «${topFacetGap.name}» بیشترین اختلاف (${topFacetGap.absDiff} امتیاز) مشاهده شد؛ این تفاوت در زندگی روزمره چگونه خود را نشان می‌دهد؟`);
  }
  if (!counselingQuestions.length) {
    counselingQuestions.push('با وجود هم‌خوانی بالا، توافق بر سر نحوه مدیریت تعارض، امور مالی، روابط با خانواده‌ها و فرزندآوری را مرور کنید.');
  }

  const validityAlert = res1.validity.status !== 'valid' || res2.validity.status !== 'valid';

  return {
    version: '1.0',
    generatedAt: new Date().toISOString(),
    p1Name,
    p2Name,
    overallScore,
    overallLabel,
    validityAlert,
    p1Validity: res1.validity.status,
    p2Validity: res2.validity.status,
    domains: domainComparisons,
    facets: facetComparisons,
    strengths,
    risks,
    closestFacets,
    widestFacets,
    counselingQuestions,
    disclaimer: 'این گزارش تطبیقی صرفاً ابزار کمکی برای گفت‌وگو در جلسه مشاوره پیش از ازدواج است و به‌تنهایی پیش‌بینی‌کننده قطعی موفقیت یا شکست ازدواج نیست.',
  };
}

module.exports = { analyzeCouple };
