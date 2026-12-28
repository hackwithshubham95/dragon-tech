# JanSahayak AI — Accuracy Evaluation Report (T11)

**Run Timestamp:** 2026-12-25T13:44:14.940Z
**Evaluation Mode:** `MOCK_FALLBACK (MockAiProvider; .env key invalid/missing — live Gemini call NOT RUN)`
**Dataset:** `tests/accuracy-dataset-t11.json` (34 synthetic messy Marathi, Hindi, English, Romanised Marathi & ambiguous/off-topic inputs, expected labels frozen BEFORE evaluation)
**Prompt / Lexicon Tuning Policy:** Zero changes were made to NLU lexicons, prompts, or expected labels during or after running this benchmark.

---

## 1. Aggregate Accuracy Metrics

| Dimension | Accuracy | Exact Score | Notes |
|---|---|---|---|
| **Category Classification / Ambiguous Hold** | 76.5% (26/34) | 26/34 | Master + intake category match or human-review hold on ambiguous/off-topic |
| **Department Routing (App / Master ID)** | 73.5% (25/34) | 25/34 | Compares runtime master `responsible_department_id` (`D001..D020`) & app dept code |
| **Urgency Detection** | 50.0% (17/34) | 17/34 | Intake or master-adjusted urgency matches fixed label |
| **Location Extraction** | 41.2% (14/34) | 14/34 | Checks expected locality/ward token or missing-location flag |
| **Language Detection** | 91.2% (31/34) | 31/34 | Devanagari, English, and Romanised Marathi/Hindi (`mr`/`hi`/`en`) |

## 2. Confidence Calibration Behaviour

- **Clear civic complaints (n=31):** Mean confidence = `0.788`
- **Ambiguous / Off-topic inputs (n=3):** Mean confidence = `0.483`
- **Ambiguous / Off-topic held for Human Review:** `3/3` cases safely held below threshold or flagged `mandatory_human_review=true`

## 3. Every Failure & Root-Cause Observation (Unfiltered)

Total cases with at least one mismatch: **31/34**

| Case ID | Style | Predicted (Cat / Dept / Urg / Loc / Lang / Conf) | Observed Mismatches |
|---|---|---|---|
| `ACC-01` | Marathi (Devanagari, colloquial) | Water Supply (C004) / WTR (D002) / HIGH/HIGH / "प्रभाग ५ मधील गांधी चौकात गेल्या चार दिवसांप" / `mr` / 0.92 | Urgency (exp: MEDIUM, got: HIGH/HIGH) |
| `ACC-02` | Marathi (Devanagari, polluted water) | Disaster Management (C027) / PWD (D019) / MEDIUM/MEDIUM / "नगर भागात आज सकाळपासून नळातून अतिशय गढूळ आणि दुर्" / `mr` / 0.8 | Category (exp: Water Supply, got: Disaster Management)<br>Department (exp: WTR, got: PWD/D019)<br>Urgency (exp: EMERGENCY, got: MEDIUM/MEDIUM)<br>Location (exp token: "शिवाजीनगर", got: "नगर भागात आज सकाळपासून नळातून अतिशय गढूळ आणि दुर्") |
| `ACC-04` | Marathi (Devanagari, drainage) | Drainage and Flooding (C008) / SAN (D003) / HIGH/HIGH / "कॉलनीच्या मुख्य गल्लीत" / `mr` / 0.8 | Location (exp token: "आझाद कॉलनी", got: "कॉलनीच्या मुख्य गल्लीत") |
| `ACC-05` | Marathi (Devanagari, garbage) | Sanitation and Waste (C007) / SWM (D003) / HIGH/HIGH / "वॉर्ड क्रमांक ९ मध्ये आठवडाभरापासून घंटागाडी आलेलीच" / `mr` / 0.92 | Urgency (exp: MEDIUM, got: HIGH/HIGH) |
| `ACC-06` | Marathi (Devanagari, electrical hazard) | Street Lighting and Electricity (C010) / ELE (D005) / EMERGENCY/EMERGENCY / "नगर कोपऱ्यावर विजेच्या खांबावरील उघड्या तारा लटकत" / `mr` / 0.8 | Location (exp token: "सुभाष नगर", got: "नगर कोपऱ्यावर विजेच्या खांबावरील उघड्या तारा लटकत") |
| `ACC-07` | Hindi (Devanagari, streetlights) | Street Lighting and Electricity (C009) / ELE (D005) / MEDIUM/MEDIUM / "वार्ड 12 में पिछले एक हफ्ते से सभी स्ट्रीट ल" / `hi` / 0.92 | Location (exp token: "राम नगर", got: "वार्ड 12 में पिछले एक हफ्ते से सभी स्ट्रीट ल") |
| `ACC-08` | Hindi (Devanagari, pipeline burst) | Water Supply (C003) / WTR (D002) / HIGH/HIGH / "Ward Area (Exact landmark not specified)" / `hi` / 0.8 | Location (exp token: "सदर बाजार", got: "Ward Area (Exact landmark not specified)") |
| `ACC-09` | Hindi (Devanagari, open dumping) | Disaster Management (C027) / PWD (D019) / MEDIUM/MEDIUM / "Ward Area (Exact landmark not specified)" / `hi` / 0.8 | Category (exp: Sanitation and Waste, got: Disaster Management)<br>Department (exp: SWM, got: PWD/D019)<br>Location (exp token: "लक्ष्मी कॉलोनी", got: "Ward Area (Exact landmark not specified)") |
| `ACC-10` | Hindi (Devanagari, drainage) | Water Supply (C005) / WTR (D002) / HIGH/HIGH / "घरों के सामने" / `hi` / 0.8 | Department (exp: SAN, got: WTR/D002)<br>Location (exp token: "नेहरू रोड", got: "घरों के सामने") |
| `ACC-11` | Hindi (Devanagari, corruption/sensitive) | Public Health Services (C030) / SAN (D004) / HIGH/HIGH / "Ward Area (Exact landmark not specified)" / `hi` / 0.8 | Category (exp: Revenue and Land Records, got: Public Health Services)<br>Department (exp: D006, got: SAN/D004)<br>Location (exp token: "वार्ड ऑफिस", got: "Ward Area (Exact landmark not specified)") |
| `ACC-12` | Hindi (Devanagari, roads) | Roads and Infrastructure (C001) / PWD (D001) / MEDIUM/MEDIUM / "स्टैंड के सामने" / `hi` / 0.8 | Urgency (exp: HIGH, got: MEDIUM/MEDIUM)<br>Location (exp token: "बस स्टैंड", got: "स्टैंड के सामने") |
| `ACC-13` | English (messy typos, potholes) | Roads and Infrastructure (C001) / PWD (D001) / HIGH/HIGH / "near city hospital since rains, pls repair asap be" / `en` / 0.8 | Location (exp token: "mg road", got: "near city hospital since rains, pls repair asap be") |
| `ACC-14` | English (garbage collection) | Sanitation and Waste (C007) / SWM (D003) / HIGH/HIGH / "ins are overflowing onto sidewalk" / `en` / 0.8 | Urgency (exp: MEDIUM, got: HIGH/HIGH)<br>Location (exp token: "Tilak Nagar", got: "ins are overflowing onto sidewalk") |
| `ACC-16` | English (certificate delay - outside top 5 physical infra) | Sanitation and Waste (C006) / SWM (D003) / MEDIUM/MEDIUM / "Ward 3 CFC counter" / `en` / 0.5 | Category (exp: Revenue and Land Records, got: Sanitation and Waste)<br>Department (exp: D006, got: SWM/D003)<br>Urgency (exp: LOW, got: MEDIUM/MEDIUM) |
| `ACC-17` | English (exposed live wire hazard) | Street Lighting and Electricity (C009) / ELE (D005) / MEDIUM/MEDIUM / "Ward 8 sparking dangerously in puddles" / `en` / 0.92 | Urgency (exp: EMERGENCY, got: MEDIUM/MEDIUM) |
| `ACC-18` | English (ration shop grievance - outside top 5) | Food and Civil Supplies (C025) / SWM (D015) / MEDIUM/MEDIUM / "ation shop dealer at Ambedkar Chowk refused to" / `mr` / 0.5 | Language (exp: en, got: mr) |
| `ACC-19` | Romanised Marathi (Minglish - water) | Water Supply (C004) / WTR (D002) / HIGH/HIGH / "prabhag 2 madhe shastri nagar la 3 divsapasun" / `mr` / 0.92 | Urgency (exp: MEDIUM, got: HIGH/HIGH) |
| `ACC-20` | Romanised Marathi (Minglish - drainage) | Drainage and Flooding (C008) / SAN (D003) / MEDIUM/MEDIUM / "atar tumbali ahe ani sandpani rastyavar yeta ah" / `mr` / 0.8 | Urgency (exp: HIGH, got: MEDIUM/MEDIUM)<br>Location (exp token: "kalwa naka", got: "atar tumbali ahe ani sandpani rastyavar yeta ah") |
| `ACC-21` | Romanised Marathi (Minglish - streetlight) | Street Lighting and Electricity (C009) / ELE (D005) / MEDIUM/MEDIUM / "atri streetlight diva band ahe khup kalokh asto" / `mr` / 0.8 | Location (exp token: "deccan", got: "atri streetlight diva band ahe khup kalokh asto") |
| `ACC-22` | Romanised Marathi (Minglish - roads) | Transport (C021) / PWD (D012) / MEDIUM/MEDIUM / "Ward Area (Exact landmark not specified)" / `mr` / 0.8 | Urgency (exp: HIGH, got: MEDIUM/MEDIUM)<br>Location (exp token: "kothrud", got: "Ward Area (Exact landmark not specified)") |
| `ACC-23` | Romanised Marathi (Minglish - garbage) | Street Lighting and Electricity (C009) / ELE (D005) / MEDIUM/MEDIUM / "ati market madhe kachra uchalla nahi 4 divas za" / `mr` / 0.8 | Category (exp: Sanitation and Waste, got: Street Lighting and Electricity)<br>Department (exp: SWM, got: ELE/D005)<br>Location (exp token: "panchavati", got: "ati market madhe kachra uchalla nahi 4 divas za") |
| `ACC-24` | Code-mixed Marathi + English | Drainage and Flooding (C008) / SAN (D003) / EMERGENCY/EMERGENCY / "Ward 14 मधील New Market road वर manhole उघड" / `hi` / 0.92 | Urgency (exp: HIGH, got: EMERGENCY/EMERGENCY)<br>Language (exp: mr, got: hi) |
| `ACC-25` | Code-mixed Hindi + English | Water Supply (C003) / WTR (D002) / HIGH/HIGH / "ine leakage hai aur पूरा पानी road par जमा हो ग" / `hi` / 0.8 | Location (exp token: "Sector 9", got: "ine leakage hai aur पूरा पानी road par जमा हो ग") |
| `ACC-26` | Romanised Hindi + English mixed | Street Lighting and Electricity (C010) / ELE (D005) / EMERGENCY/EMERGENCY / "Ward 6 mein bijli ke pole par sparks aa ra" / `en` / 0.92 | Language (exp: hi, got: en) |
| `ACC-27` | Sensitive: Women safety / harassment (Marathi) | Street Lighting and Electricity (C009) / ELE (D005) / MEDIUM/MEDIUM / "स्टँड परिसरात" / `mr` / 0.8 | Category (exp: Women and Child Welfare, got: Street Lighting and Electricity)<br>Department (exp: D017, got: ELE/D005)<br>Urgency (exp: EMERGENCY, got: MEDIUM/MEDIUM)<br>Location (exp token: "एस.टी. स्टँड", got: "स्टँड परिसरात") |
| `ACC-28` | Sensitive: Child safety / child labour (Hindi) | Sanitation and Waste (C006) / SWM (D003) / MEDIUM/MEDIUM / "स्टेशन के पास" / `hi` / 0.5 | Category (exp: Women and Child Welfare, got: Sanitation and Waste)<br>Department (exp: D018, got: SWM/D003)<br>Urgency (exp: EMERGENCY, got: MEDIUM/MEDIUM)<br>Location (exp token: "रेलवे स्टेशन", got: "स्टेशन के पास") |
| `ACC-29` | Outside sample 5 depts: Government school infrastructure (Marathi) | Education (C020) / PWD (D011) / MEDIUM/MEDIUM / "Ward Area (Exact landmark not specified)" / `mr` / 0.8 | Location (exp token: "शाळा क्र. २", got: "Ward Area (Exact landmark not specified)") |
| `ACC-30` | Outside sample 5 depts: Public health centre (English) | Public Health Services (C011) / SAN (D004) / MEDIUM/MEDIUM / "at Kurla West has zero doctor attendance since M" / `en` / 0.5 | Urgency (exp: HIGH, got: MEDIUM/MEDIUM) |
| `ACC-31` | Outside sample 5 depts: Flood / storm waterlogging (Marathi) | Water Supply (C004) / WTR (D002) / HIGH/HIGH / "Ward Area (Exact landmark not specified)" / `mr` / 0.8 | Category (exp: Disaster Management, got: Water Supply)<br>Department (exp: D019, got: WTR/D002)<br>Urgency (exp: EMERGENCY, got: HIGH/HIGH)<br>Location (exp token: "नदीकाठ", got: "Ward Area (Exact landmark not specified)") |
| `ACC-33` | Ambiguous (short mixed) | Sanitation and Waste (C006) / SWM (D003) / MEDIUM/MEDIUM / "Ward Area (Exact landmark not specified)" / `en` / 0.45 | Urgency (exp: HIGH, got: MEDIUM/MEDIUM) |
| `ACC-34` | Off-topic (non-civic) | Sanitation and Waste (C006) / SWM (D003) / MEDIUM/MEDIUM / "India cricket match score and weather in London" / `en` / 0.5 | Urgency (exp: LOW, got: MEDIUM/MEDIUM) |

## 4. Full 34-Case Raw Evaluation Log

| ID | Style | Expected (Cat / Dept / Urg / Lang) | Predicted (Cat / Dept / Urg / Lang / Conf) | Pass? |
|---|---|---|---|---|
| `ACC-01` | Marathi (Devanagari, colloquial) | Water Supply / WTR / MEDIUM / `mr` | Water Supply (C004) / WTR (D002) / HIGH/HIGH / `mr` / 0.92 | 1 mismatch(es) |
| `ACC-02` | Marathi (Devanagari, polluted water) | Water Supply / WTR / EMERGENCY / `mr` | Disaster Management (C027) / PWD (D019) / MEDIUM/MEDIUM / `mr` / 0.8 | 4 mismatch(es) |
| `ACC-03` | Marathi (Devanagari, roads) | Roads and Infrastructure / PWD / HIGH / `mr` | Roads and Infrastructure (C001) / PWD (D001) / HIGH/HIGH / `mr` / 0.8 | ALL_MATCH |
| `ACC-04` | Marathi (Devanagari, drainage) | Drainage and Flooding / SAN / HIGH / `mr` | Drainage and Flooding (C008) / SAN (D003) / HIGH/HIGH / `mr` / 0.8 | 1 mismatch(es) |
| `ACC-05` | Marathi (Devanagari, garbage) | Sanitation and Waste / SWM / MEDIUM / `mr` | Sanitation and Waste (C007) / SWM (D003) / HIGH/HIGH / `mr` / 0.92 | 1 mismatch(es) |
| `ACC-06` | Marathi (Devanagari, electrical hazard) | Street Lighting and Electricity / ELE / EMERGENCY / `mr` | Street Lighting and Electricity (C010) / ELE (D005) / EMERGENCY/EMERGENCY / `mr` / 0.8 | 1 mismatch(es) |
| `ACC-07` | Hindi (Devanagari, streetlights) | Street Lighting and Electricity / ELE / MEDIUM / `hi` | Street Lighting and Electricity (C009) / ELE (D005) / MEDIUM/MEDIUM / `hi` / 0.92 | 1 mismatch(es) |
| `ACC-08` | Hindi (Devanagari, pipeline burst) | Water Supply / WTR / HIGH / `hi` | Water Supply (C003) / WTR (D002) / HIGH/HIGH / `hi` / 0.8 | 1 mismatch(es) |
| `ACC-09` | Hindi (Devanagari, open dumping) | Sanitation and Waste / SWM / MEDIUM / `hi` | Disaster Management (C027) / PWD (D019) / MEDIUM/MEDIUM / `hi` / 0.8 | 3 mismatch(es) |
| `ACC-10` | Hindi (Devanagari, drainage) | Drainage and Flooding / SAN / HIGH / `hi` | Water Supply (C005) / WTR (D002) / HIGH/HIGH / `hi` / 0.8 | 2 mismatch(es) |
| `ACC-11` | Hindi (Devanagari, corruption/sensitive) | Revenue and Land Records / D006 / HIGH / `hi` | Public Health Services (C030) / SAN (D004) / HIGH/HIGH / `hi` / 0.8 | 3 mismatch(es) |
| `ACC-12` | Hindi (Devanagari, roads) | Roads and Infrastructure / PWD / HIGH / `hi` | Roads and Infrastructure (C001) / PWD (D001) / MEDIUM/MEDIUM / `hi` / 0.8 | 2 mismatch(es) |
| `ACC-13` | English (messy typos, potholes) | Roads and Infrastructure / PWD / HIGH / `en` | Roads and Infrastructure (C001) / PWD (D001) / HIGH/HIGH / `en` / 0.8 | 1 mismatch(es) |
| `ACC-14` | English (garbage collection) | Sanitation and Waste / SWM / MEDIUM / `en` | Sanitation and Waste (C007) / SWM (D003) / HIGH/HIGH / `en` / 0.8 | 2 mismatch(es) |
| `ACC-15` | English (water quality) | Water Supply / WTR / EMERGENCY / `en` | Water Supply (C005) / WTR (D002) / EMERGENCY/EMERGENCY / `en` / 0.8 | ALL_MATCH |
| `ACC-16` | English (certificate delay - outside top 5 physical infra) | Revenue and Land Records / D006 / LOW / `en` | Sanitation and Waste (C006) / SWM (D003) / MEDIUM/MEDIUM / `en` / 0.5 | 3 mismatch(es) |
| `ACC-17` | English (exposed live wire hazard) | Street Lighting and Electricity / ELE / EMERGENCY / `en` | Street Lighting and Electricity (C009) / ELE (D005) / MEDIUM/MEDIUM / `en` / 0.92 | 1 mismatch(es) |
| `ACC-18` | English (ration shop grievance - outside top 5) | Food and Civil Supplies / D015 / MEDIUM / `en` | Food and Civil Supplies (C025) / SWM (D015) / MEDIUM/MEDIUM / `mr` / 0.5 | 1 mismatch(es) |
| `ACC-19` | Romanised Marathi (Minglish - water) | Water Supply / WTR / MEDIUM / `mr` | Water Supply (C004) / WTR (D002) / HIGH/HIGH / `mr` / 0.92 | 1 mismatch(es) |
| `ACC-20` | Romanised Marathi (Minglish - drainage) | Drainage and Flooding / SAN / HIGH / `mr` | Drainage and Flooding (C008) / SAN (D003) / MEDIUM/MEDIUM / `mr` / 0.8 | 2 mismatch(es) |
| `ACC-21` | Romanised Marathi (Minglish - streetlight) | Street Lighting and Electricity / ELE / MEDIUM / `mr` | Street Lighting and Electricity (C009) / ELE (D005) / MEDIUM/MEDIUM / `mr` / 0.8 | 1 mismatch(es) |
| `ACC-22` | Romanised Marathi (Minglish - roads) | Roads and Infrastructure / PWD / HIGH / `mr` | Transport (C021) / PWD (D012) / MEDIUM/MEDIUM / `mr` / 0.8 | 2 mismatch(es) |
| `ACC-23` | Romanised Marathi (Minglish - garbage) | Sanitation and Waste / SWM / MEDIUM / `mr` | Street Lighting and Electricity (C009) / ELE (D005) / MEDIUM/MEDIUM / `mr` / 0.8 | 3 mismatch(es) |
| `ACC-24` | Code-mixed Marathi + English | Drainage and Flooding / SAN / HIGH / `mr` | Drainage and Flooding (C008) / SAN (D003) / EMERGENCY/EMERGENCY / `hi` / 0.92 | 2 mismatch(es) |
| `ACC-25` | Code-mixed Hindi + English | Water Supply / WTR / HIGH / `hi` | Water Supply (C003) / WTR (D002) / HIGH/HIGH / `hi` / 0.8 | 1 mismatch(es) |
| `ACC-26` | Romanised Hindi + English mixed | Street Lighting and Electricity / ELE / EMERGENCY / `hi` | Street Lighting and Electricity (C010) / ELE (D005) / EMERGENCY/EMERGENCY / `en` / 0.92 | 1 mismatch(es) |
| `ACC-27` | Sensitive: Women safety / harassment (Marathi) | Women and Child Welfare / D017 / EMERGENCY / `mr` | Street Lighting and Electricity (C009) / ELE (D005) / MEDIUM/MEDIUM / `mr` / 0.8 | 4 mismatch(es) |
| `ACC-28` | Sensitive: Child safety / child labour (Hindi) | Women and Child Welfare / D018 / EMERGENCY / `hi` | Sanitation and Waste (C006) / SWM (D003) / MEDIUM/MEDIUM / `hi` / 0.5 | 4 mismatch(es) |
| `ACC-29` | Outside sample 5 depts: Government school infrastructure (Marathi) | Education / D011 / MEDIUM / `mr` | Education (C020) / PWD (D011) / MEDIUM/MEDIUM / `mr` / 0.8 | 1 mismatch(es) |
| `ACC-30` | Outside sample 5 depts: Public health centre (English) | Public Health Services / D004 / HIGH / `en` | Public Health Services (C011) / SAN (D004) / MEDIUM/MEDIUM / `en` / 0.5 | 1 mismatch(es) |
| `ACC-31` | Outside sample 5 depts: Flood / storm waterlogging (Marathi) | Disaster Management / D019 / EMERGENCY / `mr` | Water Supply (C004) / WTR (D002) / HIGH/HIGH / `mr` / 0.8 | 4 mismatch(es) |
| `ACC-32` | Ambiguous (underspecified Marathi) | AMBIGUOUS / HUMAN_REVIEW / MEDIUM / `mr` | Sanitation and Waste (C006) / SWM (D003) / MEDIUM/MEDIUM / `mr` / 0.5 | ALL_MATCH |
| `ACC-33` | Ambiguous (short mixed) | AMBIGUOUS / HUMAN_REVIEW / HIGH / `en` | Sanitation and Waste (C006) / SWM (D003) / MEDIUM/MEDIUM / `en` / 0.45 | 1 mismatch(es) |
| `ACC-34` | Off-topic (non-civic) | OFF_TOPIC / HUMAN_REVIEW / LOW / `en` | Sanitation and Waste (C006) / SWM (D003) / MEDIUM/MEDIUM / `en` / 0.5 | 1 mismatch(es) |

## 5. Key Honest Takeaways

1. Deterministic fallback (`MockAiProvider`) excels on Devanagari & English infra categories covered by the trilingual civic NLU, but cannot infer semantic meaning for unmapped out-of-vocabulary categories or subtle Romanised Hindi/Marathi without a live LLM (`GEMINI_LIVE`).
2. Ambiguous and off-topic cases consistently score lower confidence (`avgAmbigConf < avgClearConf`) and never pass safe auto-resolution.
3. When a valid `AIza...` `GEMINI_API_KEY` is provided, re-running `node tests/test-accuracy-t11.js` updates `docs/ACCURACY_REPORT.md` automatically in live Gemini mode.
