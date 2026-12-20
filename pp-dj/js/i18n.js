// Languages for the EXAM only (question-bank translations). The rest of the app stays in English.
// Questions/options come from each question's `tr` field; the few labels inside the exam window come from EXAM_UI below.
export const LANGS = [['en', 'English'], ['hi', 'हिन्दी'], ['gu', 'ગુજરાતી'], ['mr', 'मराठी'], ['ta', 'தமிழ்'], ['te', 'తెలుగు'], ['kn', 'ಕನ್ನಡ']];
export const langName = c => LANGS.find(l => l[0] === c)?.[1] || c;

const EXAM_UI = {
 "hi": {
  "Exam language": "परीक्षा की भाषा",
  "Submit answers": "उत्तर जमा करें",
  "Cancel": "रद्द करें",
  "Result": "परिणाम",
  "Passed 🎉": "उत्तीर्ण हुए 🎉",
  "Not passed": "उत्तीर्ण नहीं हुए",
  "Training completed.": "प्रशिक्षण पूर्ण हुआ।",
  "Maximum attempts reached – your Plant Admin has been informed.": "अधिकतम प्रयास पूरे हो गए – आपके प्लांट एडमिन को सूचित कर दिया गया है।",
  "You can attempt the reassessment.": "आप पुनर्परीक्षा दे सकते हैं।",
  "Some questions are unanswered. Submit anyway?": "कुछ प्रश्नों के उत्तर नहीं दिए गए हैं। फिर भी जमा करें?",
  "Pass mark: {p}%. Attempt {a}.": "उत्तीर्ण अंक: {p}%। प्रयास {a}।",
  "({n} mark)": "({n} अंक)"
 },
 "gu": {
  "Exam language": "પરીક્ષાની ભાષા",
  "Submit answers": "જવાબો સબમિટ કરો",
  "Cancel": "રદ કરો",
  "Result": "પરિણામ",
  "Passed 🎉": "પાસ થયા 🎉",
  "Not passed": "પાસ થયા નથી",
  "Training completed.": "તાલીમ પૂર્ણ થઈ.",
  "Maximum attempts reached – your Plant Admin has been informed.": "મહત્તમ પ્રયાસો પૂરા થયા – તમારા પ્લાન્ટ એડમિનને જાણ કરવામાં આવી છે.",
  "You can attempt the reassessment.": "તમે ફરી પરીક્ષા આપી શકો છો.",
  "Some questions are unanswered. Submit anyway?": "કેટલાક પ્રશ્નોના જવાબ આપ્યા નથી. તો પણ સબમિટ કરો?",
  "Pass mark: {p}%. Attempt {a}.": "પાસ ગુણ: {p}%. પ્રયાસ {a}.",
  "({n} mark)": "({n} ગુણ)"
 },
 "mr": {
  "Exam language": "परीक्षेची भाषा",
  "Submit answers": "उत्तरे सादर करा",
  "Cancel": "रद्द करा",
  "Result": "निकाल",
  "Passed 🎉": "उत्तीर्ण झालात 🎉",
  "Not passed": "उत्तीर्ण झाला नाहीत",
  "Training completed.": "प्रशिक्षण पूर्ण झाले.",
  "Maximum attempts reached – your Plant Admin has been informed.": "कमाल प्रयत्न पूर्ण झाले – तुमच्या प्लांट अॅडमिनला कळवले आहे.",
  "You can attempt the reassessment.": "तुम्ही पुनर्परीक्षा देऊ शकता.",
  "Some questions are unanswered. Submit anyway?": "काही प्रश्नांची उत्तरे दिलेली नाहीत. तरीही सादर करायचे?",
  "Pass mark: {p}%. Attempt {a}.": "उत्तीर्ण गुण: {p}%. प्रयत्न {a}.",
  "({n} mark)": "({n} गुण)"
 },
 "ta": {
  "Exam language": "தேர்வு மொழி",
  "Submit answers": "பதில்களைச் சமர்ப்பி",
  "Cancel": "ரத்து செய்",
  "Result": "முடிவு",
  "Passed 🎉": "தேர்ச்சி பெற்றீர்கள் 🎉",
  "Not passed": "தேர்ச்சி பெறவில்லை",
  "Training completed.": "பயிற்சி முடிந்தது.",
  "Maximum attempts reached – your Plant Admin has been informed.": "அதிகபட்ச முயற்சிகள் முடிந்தன – உங்கள் ஆலை நிர்வாகிக்குத் தெரிவிக்கப்பட்டது.",
  "You can attempt the reassessment.": "நீங்கள் மறுதேர்வு எழுதலாம்.",
  "Some questions are unanswered. Submit anyway?": "சில கேள்விகளுக்கு பதிலளிக்கவில்லை. இருந்தாலும் சமர்ப்பிக்கவா?",
  "Pass mark: {p}%. Attempt {a}.": "தேர்ச்சி மதிப்பெண்: {p}%. முயற்சி {a}.",
  "({n} mark)": "({n} மதிப்பெண்)"
 },
 "te": {
  "Exam language": "పరీక్ష భాష",
  "Submit answers": "సమాధానాలు సమర్పించండి",
  "Cancel": "రద్దు",
  "Result": "ఫలితం",
  "Passed 🎉": "ఉత్తీర్ణులయ్యారు 🎉",
  "Not passed": "ఉత్తీర్ణులు కాలేదు",
  "Training completed.": "శిక్షణ పూర్తయింది.",
  "Maximum attempts reached – your Plant Admin has been informed.": "గరిష్ట ప్రయత్నాలు పూర్తయ్యాయి – మీ ప్లాంట్ అడ్మిన్‌కు తెలియజేయబడింది.",
  "You can attempt the reassessment.": "మీరు తిరిగి పరీక్ష రాయవచ్చు.",
  "Some questions are unanswered. Submit anyway?": "కొన్ని ప్రశ్నలకు సమాధానం ఇవ్వలేదు. అయినా సమర్పించాలా?",
  "Pass mark: {p}%. Attempt {a}.": "ఉత్తీర్ణత మార్కు: {p}%. ప్రయత్నం {a}.",
  "({n} mark)": "({n} మార్కు)"
 },
 "kn": {
  "Exam language": "ಪರೀಕ್ಷೆಯ ಭಾಷೆ",
  "Submit answers": "ಉತ್ತರಗಳನ್ನು ಸಲ್ಲಿಸಿ",
  "Cancel": "ರದ್ದುಮಾಡಿ",
  "Result": "ಫಲಿತಾಂಶ",
  "Passed 🎉": "ಉತ್ತೀರ್ಣರಾದಿರಿ 🎉",
  "Not passed": "ಉತ್ತೀರ್ಣರಾಗಿಲ್ಲ",
  "Training completed.": "ತರಬೇತಿ ಪೂರ್ಣಗೊಂಡಿದೆ.",
  "Maximum attempts reached – your Plant Admin has been informed.": "ಗರಿಷ್ಠ ಪ್ರಯತ್ನಗಳು ಮುಗಿದಿವೆ – ನಿಮ್ಮ ಪ್ಲಾಂಟ್ ಅಡ್ಮಿನ್‌ಗೆ ತಿಳಿಸಲಾಗಿದೆ.",
  "You can attempt the reassessment.": "ನೀವು ಮರುಪರೀಕ್ಷೆ ಬರೆಯಬಹುದು.",
  "Some questions are unanswered. Submit anyway?": "ಕೆಲವು ಪ್ರಶ್ನೆಗಳಿಗೆ ಉತ್ತರಿಸಿಲ್ಲ. ಆದರೂ ಸಲ್ಲಿಸಬೇಕೇ?",
  "Pass mark: {p}%. Attempt {a}.": "ಉತ್ತೀರ್ಣ ಅಂಕ: {p}%. ಪ್ರಯತ್ನ {a}.",
  "({n} mark)": "({n} ಅಂಕ)"
 }
};

/** label in the exam language (English fallback), with {placeholders} filled */
export const tx = (lang, s, vars) => { const r = (lang !== 'en' && EXAM_UI[lang]?.[s]) || s; return vars ? r.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '') : r; };

/** each employee's own exam language is remembered on this device PER EMPLOYEE CODE – a shared plant tablet never carries one operator's choice over to the next */
const langKey = code => 'dojo_exam_lang_' + String(code || '').trim().toUpperCase();
export const examLang = code => { try { return (code && localStorage.getItem(langKey(code))) || 'en'; } catch { return 'en'; } };
export const setExamLang = (l, code) => { try { if (code) localStorage.setItem(langKey(code), l); } catch { } };
