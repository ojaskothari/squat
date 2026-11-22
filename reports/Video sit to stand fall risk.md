# Phone video can beat the stopwatch chair-stand test

Nobody has yet published an automated, single-phone, any-angle chair-stand analyzer that has been validated in older adults. That makes it a realistic opening for a student project. Timing the whole test from video is already close to solved when the camera is placed carefully: Stanford's Sit2Stand matched motion capture almost perfectly on total 5xSTS time (r = 0.997), and a LiDAR iPad app matched a clinician at ICC 0.995 ([Boswell 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590/); [Bertrand 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC12773808/)). Three things are still missing. Every study fixed the camera position. None checked per-rep or phase timing against a reference. And none flagged bad recordings automatically. The clinical case for doing better than a stopwatch is strong, because stopwatch time is a weak fall predictor: the 5xSTS at 12 s or more has 59% sensitivity and 63% specificity ([Lusardi 2017](https://pmc.ncbi.nlm.nih.gov/articles/PMC5158094)). Rising velocity and power separate fallers and frail people better than total time does ([Shukla 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7711962)). The best first population is community-dwelling adults aged 65 and over, including pre-frail people. They can be recruited through senior centers without a hospital partner, have the most published cutoffs, and have already been tested safely at home. The recommended study is a pilot that does two things in the same sessions. First, it validates timing, phases and the clip-quality checks across a sweep of camera angles. Second, it tests whether video features such as rising velocity, per-rep slowing and trunk lean track frailty and fall history better than total time.

## How to read this report

Numbers in this report come from published papers, linked inline so you can check them. Where the research team only saw an abstract or search snippet, rather than the full paper, the report says so. A few common claims could not be verified and were left out on purpose. Treat anything marked "snippet only" as a lead to confirm before you cite it in your own paper.

Some terms used throughout:

- **5xSTS** (Five Times Sit-to-Stand): time to stand up and sit down five times, arms crossed. Lower is better.
- **30s-CST** (30-Second Chair Stand): number of full stands in 30 seconds. Higher is better.
- **ICC** (intraclass correlation): agreement between two measurements. Above 0.90 is generally considered excellent.
- **Bland-Altman limits of agreement**: the range within which a new method's error falls for 95% of people. Reviewers expect this, not just a correlation.
- **MAE / RMSE**: average error, in seconds or degrees.
- **AUC**: how well a score separates two groups. 0.5 is a coin flip and 1.0 is perfect.

## (1) What already exists: total time is solved, everything else is open

### The closest prior work

**Sit2Stand (Stanford, Boswell et al. 2023)** is the nearest thing to your project ([npj Digital Medicine, PMC9985590](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590/); [PubMed 36871119](https://pubmed.ncbi.nlm.nih.gov/36871119/); DOI 10.1038/s41746-023-00775-1).

- People filmed themselves at home with a phone, in portrait orientation, at a requested 45° angle. This is the same front-diagonal setup your squat analyzer uses.
- Pose came from OpenPose. 405 videos from 35 US states were analyzed. Participants were mostly younger adults (mean age 37), with 106 aged 50 or older.
- Total 5xSTS time agreed with lab motion capture at **r = 0.997**. Trunk angle agreed only moderately, at **r = 0.58 to 0.70**. The lab check used just 11 healthy adults.
- **Only correlations were reported.** There were no ICC, error in seconds, or Bland-Altman values, and outputs were averaged over the five reps rather than reported per rep.
- About **17% of usable-looking videos were thrown out by hand**. The reasons were wrong camera angle (34), long pauses (29), framing or occlusion (25), using arms (20), cushioned chairs (2) and a skirt (1). The exclusions were made by a person after the fact, not automatically.
- Even so, a larger maximum trunk angle was linked to osteoarthritis after adjusting for age, sex, BMI and STS time, while STS time itself was not. That is early evidence that **movement quality carries information that time does not**.

### Commercial and lab tools

| Tool | Camera | Who was tested | Accuracy | Limits |
|---|---|---|---|---|
| Ameya MMC ([Bertrand 2026, PLOS Digit Health](https://pmc.ncbi.nlm.nih.gov/articles/PMC12773808/)) | iPad Pro with LiDAR depth, tripod, front-right at about 2.5 m | 228 adults with chronic disease, mean age 62 | ICC 0.995 (5xSTS), 0.928 (30s-STS) vs exercise physiologist | Fixed angle; depth sensor; no phase or kinematic outputs; no error in seconds reported; 3.6% of 5xSTS tests lost |
| Exer Scan ([Jeanfavre & Xiao 2026, IJSPT](https://ijspt.scholasticahq.com/article/158667-from-force-plates-to-ai-establishing-validity-and-reliability-of-a-2d-ai-camera-system-for-quantifying-sit-to-stand-power-measurement)) | iPad, side view | 24 healthy adults aged 24 to 55 | STS power r = 0.93 to 0.95 vs force plates; bias about +0.5 W/kg | Young sample; side view only; pose model not named |
| Hwang 2026 ([J Cachexia Sarcopenia Muscle, PMC12834695](https://pmc.ncbi.nlm.nih.gov/articles/PMC12834695/)) | iPad on tripod, exact side view, 3 m | 109 adults aged 65+, 20 with mocap | Knee RMSE 5.9°, trunk 4.0°; peak power ICC 0.94 | High-functioning sample; strictly controlled camera |
| Kinect 5xSTS ([Ejupi 2015, PubMed 26021781](https://pubmed.ncbi.nlm.nih.gov/26021781/)) | Depth camera | 94 older adults; 20 also at home | Lab vs home r = 0.70 to 0.93 | Needs a Kinect |
| Depth-camera fall-risk system ([Jo 2026, DOI 10.1177/09287329261445778](https://doi.org/10.1177/09287329261445778)) | Depth camera | 39 adults | Automated 5xSTS time separated past fallers aged 65+ at AUC 0.89 | Small proof of concept; snippet only |
| "Sit-to-Stand" app, Balsalobre-Fernández ([Gait & Posture 2018](https://www.sciencedirect.com/science/article/abs/pii/S0966636217309852); [Android version, PubMed 37306926](https://pubmed.ncbi.nlm.nih.gov/37306926/)) | iPhone video | Older adults | Valid for time, velocity and power vs force plate | Appears to need manual frame marking (unconfirmed) |

Smaller or unverified items also exist: a MediaPipe vs marker-based comparison during 5xSTS in lumbar disease ([PMC12115460](https://pmc.ncbi.nlm.nih.gov/articles/PMC12115460/), joint correlations r = 0.75 to 0.99, snippet only); a 2026 computer-vision 30s-STS paper for physical therapists ([J NeuroEng Rehabil, DOI 10.1186/s12984-026-01970-3](https://link.springer.com/article/10.1186/s12984-026-01970-3), full text not read); a Spanish sarcopenia-diagnosis app tested in 686 older adults ([JMIR 2023, PMC10746979](https://pmc.ncbi.nlm.nih.gov/articles/PMC10746979/), AUC not extracted); and an open-source 30s chair-stand prototype that is not peer reviewed ([steadyscreen on GitHub](https://github.com/adityaraut09/steadyscreen)). The research team found no Apple or Google health feature that scores sit-to-stand, but did not search for one directly.

### Wearable sensors already report phases, video mostly does not

Studies using a phone in a pocket or an IMU (motion sensor) routinely report rise and sit phases. Phone accelerometry matched force-plate STS times to within about **0.04 s** in adults aged 65 to 89 ([J Aging Phys Act](https://journals.humankinetics.com/view/journals/japa/30/1/article-p3.xml), snippet only). A waist-worn phone detected 30s-CST cycles with 99% accuracy ([Ann Biomed Eng 2025, NTU repository](https://irep.ntu.ac.uk/id/eprint/54950), snippet only). Wearable STS features predicted fall risk with about **69% cross-validated accuracy** ([PMC10936403](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10936403/), snippet only). One caution: a smartphone-accelerometer sarcopenia study found its timing variables had **low reproducibility** ([JMIR Form Res 2026, DOI 10.2196/83805](https://doi.org/10.2196/83805), snippet only). Phase features need their own reliability testing.

### What this adds up to

- **Total time from video is solved under controlled conditions.** A paper that only shows "our app times 5xSTS accurately" will not be new.
- **No verified study reports per-rep or phase-duration error** for video sit-to-stand against a reference.
- **Every study prescribed the camera position, and none tested accuracy across camera angles.** Sit2Stand discarded off-angle videos instead.
- **No study gives the user automatic quality flags or per-measurement uncertainty.** Quality control was manual exclusion (Sit2Stand) or a count of tracking failures (Ameya).

These three gaps are exactly what your squat analyzer already does: angle-robust measurement, per-rep phase timing, and automatic clip checks.

## (2) The clinical evidence: standard tests, weak predictors, better features

### The tests are reliable but only modestly predict falls

Both tests are highly repeatable. The 5xSTS has a pooled test-retest **ICC of 0.937** ([Biology 2021 meta-analysis, PMC8228261](https://pmc.ncbi.nlm.nih.gov/articles/PMC8228261/)). The 30s-CST is reported at about 0.89 ([Jones 1999, PubMed 10380242](https://pubmed.ncbi.nlm.nih.gov/10380242/); figure via [PMC9539496](https://pmc.ncbi.nlm.nih.gov/articles/PMC9539496/)).

As fall predictors, though, they are weak:

- **5xSTS at 12 s or more**, pooled from 3 prospective studies (n = 3,319): sensitivity 59%, specificity 63%, positive likelihood ratio 1.6. A positive test raises the chance of falling to about 41%. A negative test lowers it to about 20% ([Lusardi 2017, J Geriatr Phys Ther](https://pmc.ncbi.nlm.nih.gov/articles/PMC5158094)). The pooled "12 s" estimate quietly mixes in studies that used 15 s.
- **30s-CST under 15 stands**: sensitivity 65%, specificity 84%, but from a single small retrospective study, which the review did not count as strong evidence ([Lusardi 2017](https://pmc.ncbi.nlm.nih.gov/articles/PMC5158094)).
- Across 7,805 people, fallers took on average only **1.9 s longer** on the 5xSTS, and study results varied widely (I² = 87%) ([BMC Geriatrics 2022 umbrella review](https://bmcgeriatr.biomedcentral.com/articles/10.1186/s12877-022-03271-5/tables/11), snippet level).
- The **2022 World Falls Guidelines** recommend gait speed (under 0.8 m/s) for fall-risk stratification. They list the chair stand only as a strength screen, not a stratification test ([Montero-Odasso 2022, Age Ageing, PMC9523684](https://pmc.ncbi.nlm.nih.gov/articles/PMC9523684/)).

In plain terms, the stopwatch number barely shifts a clinician's estimate. That is the scientific opening: a single total time blends strength, balance, strategy and fatigue, and video can pull them apart.

Slower chair rises are also linked to higher death rates in older adults ([Cooper 2010, BMJ, PubMed 20829298](https://pubmed.ncbi.nlm.nih.gov/20829298/)). Check the exact pooled chair-rise hazard ratio in the full text before quoting it.

### Cutoffs you will need

| Use | Test | Cutoff | Source |
|---|---|---|---|
| Fall risk, needs further assessment | 5xSTS | 12 s or more | [Lusardi 2017](https://pmc.ncbi.nlm.nih.gov/articles/PMC5158094); [SRALAB](https://www.sralab.org/rehabilitation-measures/five-times-sit-stand-test) |
| Recurrent falls | 5xSTS | over 15 s | [SRALAB (Buatois 2010)](https://www.sralab.org/rehabilitation-measures/five-times-sit-stand-test) |
| Probable sarcopenia (Europe, EWGSOP2) | 5 rises | over 15 s | [Cruz-Jentoft 2019, DOI 10.1093/ageing/afy169](https://doi.org/10.1093/ageing/afy169) |
| Low strength (Asia, AWGS) | 5 rises | 12 s or more | [PMC9219260](https://pmc.ncbi.nlm.nih.gov/articles/PMC9219260/table/tbl2) |
| Fall risk in Parkinson's | 5xSTS | over 16 s (AUC 0.77) | [SRALAB (Duncan 2011)](https://www.sralab.org/rehabilitation-measures/five-times-sit-stand-test) |
| Fall risk (CDC STEADI) | 30s-CST | below average for age and sex (table below) | [STEADI form](https://www.nj.gov/humanservices/doas/forms/STEADI-Assessment-30Sec-508.pdf) |

CDC STEADI "below average" 30s-CST scores, which CDC treats as indicating fall risk ([STEADI form](https://www.nj.gov/humanservices/doas/forms/STEADI-Assessment-30Sec-508.pdf); [CDC STEADI](https://www.cdc.gov/steadi)):

| Age | Men | Women |
|---|---|---|
| 60 to 64 | under 14 | under 12 |
| 65 to 69 | under 12 | under 11 |
| 70 to 74 | under 12 | under 10 |
| 75 to 79 | under 11 | under 10 |
| 80 to 84 | under 10 | under 9 |
| 85 to 89 | under 8 | under 8 |
| 90 to 94 | under 7 | under 4 |

STEADI protocol details matter for automated scoring. It uses a 17-inch armless chair with arms crossed on the chest. Using the arms ends the test with a score of 0. A stand more than halfway up at 30 s counts ([STEADI form](https://www.nj.gov/humanservices/doas/forms/STEADI-Assessment-30Sec-508.pdf)). Your analyzer will need to detect arm use and partial stands.

Cutoffs are not harmonized. A 2020 study found a 12.5 s cutoff gave different sarcopenia prevalence than 15 s ([PMC7958601](https://pmc.ncbi.nlm.nih.gov/articles/PMC7958601)). Report results against several thresholds rather than picking one.

### Features beyond total time: power and velocity lead

The strongest evidence that richer features help comes from a systematic review of instrumented sit-to-stand: 12 studies and 1,701 people aged 60 and over ([Shukla 2020, Bioengineering, PMC7711962](https://pmc.ncbi.nlm.nih.gov/articles/PMC7711962)). Its effect sizes comparing fallers with non-fallers (Cohen's d, where larger means better separation) were:

| Feature | Fallers vs non-fallers (d) |
|---|---|
| Total time | 0.42 |
| Sit-to-stand (rising) phase time | 0.38 |
| Stand-to-sit (lowering) phase time | 0.03, no difference |
| Force / power | **0.56** |
| Velocity | **0.56** |

For frailty, phase time, velocity and power all stepped down clearly from robust to pre-frail to frail. Frailty classifiers using instrumented features reached a pooled **AUC of 0.83**, against about 53% accuracy for cycle count alone. The review rated all evidence as low certainty and called for standard phase definitions ([Shukla 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7711962)).

Two findings matter for a timing tool built for the 2-2-1 squat tempo. **Only the rising phase separated fallers. The lowering phase did not.** Your eccentric/pause/concentric split maps naturally onto this, but the concentric (rising) phase is the one to emphasize for fall risk.

Other supporting evidence:

- **Velocity from a camera:** in the Kinect 5xSTS, mean rising velocity separated past fallers from non-fallers ([Ejupi 2015](https://pubmed.ncbi.nlm.nih.gov/26021781/)). This is the most direct precedent for camera-derived features.
- **Beyond duration:** sensor-measured velocity, acceleration, power and jerk predicted serious falls beyond test duration ([EPFL Infoscience](https://infoscience.epfl.ch/record/288654?ln=en); effect sizes not retrieved).
- **Power from a simple equation:** the Alcazar equation estimates STS power from body mass, height, chair height and 5-rep time. It correlated with leg-press power at r = 0.72 ([Alcazar 2018, PubMed 30179662](https://pubmed.ncbi.nlm.nih.gov/30179662/)) and agreed with a body-worn sensor at ICC 0.902 ([Meulemans 2023](https://doaj.org/article/90ff0ecb46554adb9eac4be615a8e380)). Check the exact formula in the original paper before you implement it.
- **Published relative-power cutoffs** (5-rep, W/kg, men / women): 2.5 / 1.9 for frailty, 2.6 / 2.1 for mobility limitation, 2.0 / 1.6 for recurrent falls or fractures ([Garcia-Aguirre 2025, PMC11718219](https://pmc.ncbi.nlm.nih.gov/articles/PMC11718219/); [Baltasar-Fernandez 2021, Sci Rep](https://www.doi.org/10.1038/s41598-021-98871-3)). For the 30s-CST, low relative power gave AUC 0.73 (men) and 0.78 (women) for frailty, and was independently associated with disability ([Garcia-Aguirre 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC11718219/)).
- **Fatigue within the test:** during the 30s-STS, power fell, trunk flexion rose and rising got slower as the test went on ([PMC11280504](https://pmc.ncbi.nlm.nih.gov/articles/PMC11280504), snippet only).
- **Trunk-lean strategy:** weaker older adults used more trunk flexion and faster trunk swing, which fits a compensatory momentum strategy ([PMC5948784](https://pmc.ncbi.nlm.nih.gov/articles/PMC5948784), snippet only).

Your pipeline can add something the equation cannot. The Alcazar equation assumes a fixed rise distance and averages over all five reps. Video can measure **actual per-rep vertical hip velocity**, normalized by the standing thigh length your analyzer already measures.

### What nobody has shown yet

- No large prospective study shows how much richer features improve fall prediction over stopwatch time (for example, the gain in AUC).
- There is almost no quantitative evidence on **rep-to-rep variability, left-right asymmetry, or failing to complete** as fall predictors in older adults.

## (3) Which population to study: start with community-dwelling older adults

### Candidate populations compared

| Population | Clinical case | Existing STS cutoffs | Video features that add value | Feasibility for a student |
|---|---|---|---|---|
| **Community-dwelling adults 65+, including pre-frail** | Largest burden: over 1 in 4 fall each year, over 38,000 US deaths in 2021 ([CDC](https://www.cdc.gov/falls/data-research/facts-stats/index.html); [CDC data](https://www.cdc.gov/falls/data/)) | Many: 12 s, 15 s, EWGSOP2, STEADI norms | Rising velocity, power, fatigue, trunk lean | **High.** Senior centers and exercise classes; remote testing shown safe |
| Self-reported knee OA | Trunk lean already linked to OA in home video ([Boswell 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590)) | 30s-CST is in the OARSI core set ([PMC7409575](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7409575/)); no knee-OA MCID found | Trunk lean, kinematic asymmetry | **High to moderate.** Self-report is enough |
| Parkinson's disease | Fall cutoff over 16 s; APTA recommends 5xSTS ([core set CPG](https://www.feinberg.northwestern.edu/sites/pthms/docs/a-core-set-of-outcome-measures-for-adults-with-neurologic-conditions-undergoing-rehabilitation-a-clinical-practice-guideline.pdf)) | Yes | Hesitation, slowness, variability | **Moderate.** Support or boxing groups; higher fall risk; medication on/off adds noise |
| Post-stroke | Paretic leg carries about 41.5% less load during STS ([Frontiers Neurol 2025](https://www.frontiersin.org/journals/neurology/articles/10.3389/fneur.2025.1494133/full)) | 12 s separates from healthy; no fall cutoff | Asymmetry, which is the key feature | **Low.** Needs a clinical partner |
| Knee/hip replacement rehab | Loading asymmetry persists and predicts function ([PubMed 35706119](https://www.pubmed.gov/35706119/)) | Few | Asymmetry | **Low.** Post-op restrictions; PT clinic needed |
| COPD | 5STS MCID 1.7 s ([PubMed 23783372 mirror](https://pesquisa.bvsalud.org/ses/resource/pt/mdl-23783372)) | Yes | Fatigue across reps | **Low.** Oxygen drops; usual test is the 1-min STS, an exertion test |
| Dialysis, heart failure, cancer | Emerging; chair stand predicted death in dialysis but weakly (AUC 0.55) ([PMC9119466](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9119466/)) | Weak | Unclear | **Very low.** Medically fragile |

### Recommendation

Study **community-dwelling adults aged 65 and over who can stand from a chair without help**, deliberately including people across the range from robust to pre-frail. The reasons:

- **Clinical need is largest.** CDC reports more than 1 in 4 older adults fall each year, with about 4.5 million ED visits a year ([CDC Facts and Stats](https://www.cdc.gov/falls/data-research/facts-stats/index.html)). The age-adjusted fall death rate rose from 64.7 to 78.4 per 100,000 between 2018 and 2024 ([CDC](https://www.cdc.gov/falls/data-research/index.html)).
- **The tests are already embedded in practice.** STEADI, EWGSOP2 and published norms give you established reference standards to compare against.
- **Remote testing has been shown safe in this group.** In pre-frail and frail adults aged 65+, videoconference 5xSTS agreed with in-person testing at ICC 0.84 to 0.94, with no adverse events ([Perkin 2025, Aging Clin Exp Res, PMC12753708](https://pmc.ncbi.nlm.nih.gov/articles/PMC12753708/)). A self-guided video 30s-STS in a large cohort had 62% participation and r = 0.97 between self-report and video ([Rees-Punia 2021, PLoS One, PMC8604329](https://pmc.ncbi.nlm.nih.gov/articles/PMC8604329/)).
- **It is the gap.** Automated phone-video scoring has been validated only in healthy or general-population adults, not in older or frail people.

A **self-reported knee OA subgroup** is a cheap optional add-on, because trunk lean is already a known video signal there. Parkinson's is a good second study once the method is proven. Stroke and joint replacement need a hospital partner and are not a good first project.

### Practical feasibility for a high-school student

- **Ethics approval:** you will need an adult mentor or principal investigator and an IRB, or your science fair's Scientific Review Committee for human-subjects work. Check the ISEF human-participants rules directly. The research team did not verify the specific rules.
- **Safety:** use a sturdy armless chair against a wall, have a spotter, and exclude anyone who cannot stand without help. The Perkin study's pre-test safety screening is a model to copy ([PMC12753708](https://pmc.ncbi.nlm.nih.gov/articles/PMC12753708/)).
- **Recruitment:** senior centers, YMCA or SilverSneakers-style classes, and family networks. Sit2Stand recruited through fliers and social media with a $30 gift card ([Boswell 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590)).
- **Selection bias:** in the cohort study, people who uploaded videos were older, more active and less obese than non-completers ([Rees-Punia 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8604329/)). Senior-center volunteers will skew healthy, so make a deliberate effort to include pre-frail participants.
- **Privacy:** video of older adults at home is the main acceptance barrier for camera monitoring ([JMIR 2023 scoping review](https://www.jmir.org/2023/1/e45297)). Acceptance is higher when people feel in control ([Maidhof 2023, PMC10352951](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10352951/)). Short, user-started recordings and keeping only keypoints are reasonable mitigations, but they have not been tested specifically for this use.

## (4) Five open gaps a new study could fill

### Gap 1: no camera-angle sweep for sit-to-stand

No published study measures STS timing or angle error as a function of camera angle. Evidence from other movements shows the problem is real.

- In front lunges, OpenPose knee error against Vicon was **15.5° to 29.4° RMSE at 45° oblique views**. The front-left view was worst, which points to one-sided occlusion ([Baldinger 2025, Sensors, PMC11819822](https://pmc.ncbi.nlm.nih.gov/articles/PMC11819822/)). That is a warning for the 45° front-diagonal setup.
- From an exact side view, errors drop to about 4 to 6° ([Stenum 2021, PMC8099131](https://pmc.ncbi.nlm.nih.gov/articles/PMC8099131); [Hwang 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC12834695/)).
- Far-side (occluded) hip and knee angles have about double the error spread ([Wade 2023, PubMed 37943887](https://www.pubmed.gov/37943887/)).
- Timing is much more robust than angles. Step time error was about 0.02 s ([Stenum 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8099131)), and STS total time agreed at r = 0.997 from 45° ([Boswell 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590)).

**The testable hypothesis:** timing and phase measures built on hip height relative to knee height, normalized by standing thigh length (your current approach), stay accurate across camera angles, while raw 2D knee angles do not. A paper that maps "timing valid at any angle, angles valid only within X° of side-on" would be new and useful.

### Gap 2: no reference-checked per-rep phase timing from video

Video studies report total time (Ameya) or averages over reps (Sit2Stand). None reports per-rep rising, pause and lowering durations with an error in milliseconds against a reference. IMU studies already report phases, so video lags behind here.

### Gap 3: no validated automatic quality gate for sit-to-stand

- Unsupervised home capture loses about **17% of videos**, nearly all for reasons software could detect ([Boswell 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590)).
- The only validated video quality gate found is for gait scoring: accuracy 0.95 against expert labels. Its authors state that no validated automatic quality method exists for gait video ([Arumugam Jeeva 2025, PMC12286148](https://pmc.ncbi.nlm.nih.gov/articles/PMC12286148/)).
- Preprints argue that calibrated uncertainty is essential for excluding bad reconstructions ([Donahue, arXiv 2601.22412](https://arxiv.org/html/2601.22412v1)). They also warn that filtering out low-confidence data can bias results ([arXiv 2610.39704](https://arxiv.org/pdf/2610.39704)).

Your clip checks and per-rep uncertainty flags could be validated in two ways. First, do they agree with expert usable/unusable labels? Second, do flagged reps actually have larger error (calibration)? You should also check whether rejection falls unevenly by age, BMI, clothing or frailty.

### Gap 4: pose accuracy in frail and older bodies is barely tested

The best older-adult validation (Hwang 2026) used a high-functioning sample (mean SPPB 11.5 out of 12), only 20 people with motion capture, and a strictly controlled side camera ([PMC12834695](https://pmc.ncbi.nlm.nih.gov/articles/PMC12834695/)). Hip keypoints fail with loose clothing and higher BMI ([Boswell 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590)). Pose models are trained on general datasets not built for biomechanics ([Wade 2022, PeerJ](https://peerj.com/articles/12995)). No MediaPipe validation in pre-frail older adults during STS at home-like angles was found.

### Gap 5: features beyond time have not been tested from phone video

Instrumented studies show velocity and power beat time (d 0.56 vs 0.42) ([Shukla 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7711962)). Nobody has shown this from single-phone video with per-rep velocity, fatigue slope, trunk lean and variability, against frailty or fall history.

## (5) Recommended study: one session, two questions, three phones

### Working title

"Camera-angle-robust smartphone video analysis of the 5xSTS and 30s-CST in community-dwelling older adults: per-rep timing accuracy, automatic quality flags, and association with frailty and fall history."

### Design: a cross-sectional pilot with built-in validation

This follows the V3 framework, which is the standard reviewers use for digital measures. It moves from verification to **analytical validation** (does the algorithm measure what it claims, against a reference?) to **clinical validation** (does the measure relate to a meaningful health state?) ([Goldsack 2020, npj Digit Med, PMC7156507](https://pmc.ncbi.nlm.nih.gov/articles/PMC7156507)). A high-school project can do strong analytical validation and early clinical validation.

**Participants:** adults aged 65 and over from senior centers and community exercise classes, able to rise from a chair without help, spread from robust to pre-frail. A few dozen participants is a realistic target for a validation pilot. This is a judgment, not a sourced figure; ask your mentor to run a proper sample-size calculation.

**Recording setup, per session:**

- Three phones recording at the same time, at **0° (side), 45°, and 90° (front)**. If possible, add a second camera height to test pitch.
- A trained rater with a stopwatch, following the standard protocol.
- A reference for phase timing. The best option is a university biomechanics lab with motion capture or force plates, so it is worth emailing local university labs. The practical fallback is frame-by-frame manual annotation of a high-frame-rate side video by two independent raters, which also gives inter-rater agreement. V3 calls manual references a last resort ([Goldsack 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7156507)), so state this as a limitation. A cheap IMU or phone strapped to the thigh or trunk is a useful middle option.
- Each person does the 5xSTS and the 30s-CST, and repeats the 5xSTS on a second day (ideally at home, filmed by a family member) to measure test-retest reliability.

**Clinical measures to collect:**

- Fall history over the past 12 months (number of falls, injurious falls), using STEADI questions.
- A frailty score, such as the FRAIL scale or the Fried phenotype if grip strength and gait speed are measurable.
- Gait speed (the World Guidelines' preferred measure), grip strength if a dynamometer is available, and body mass and height for power estimates.

### Question A: analytical validation

| Measure | Compare against | Statistics |
|---|---|---|
| 5xSTS total time, 30s-CST count | Stopwatch rater | ICC(2,1), Bland-Altman bias and limits, MAE |
| Per-rep rise, pause, lower durations | Reference phase boundaries | MAE in ms, Bland-Altman, broken down by camera angle |
| Hip and knee angles | Mocap, or side-view annotation | RMSE by camera angle |
| Clip-quality flags | Two experts' usable/unusable labels | Sensitivity, specificity, plus whether flagged reps have larger error |
| Home vs lab repeat | Same person, second day | ICC, SEM, minimal detectable change |

Fix your acceptance thresholds before analyzing the data, and report errors by subgroup (age, BMI, clothing, frailty). Do not rely only on correlation. Sit2Stand's correlation-only reporting is a weakness you can improve on ([Boswell 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590)).

### Question B: early clinical validation

Compute these video features per person:

- Total time and count, plus several cutoffs (12 s, 15 s, STEADI age/sex norms).
- Mean and peak rising velocity per rep, from hip height normalized by thigh length.
- Relative STS power, from the Alcazar equation and from measured per-rep velocity.
- Fatigue slope: how rising time or velocity changes across reps.
- Rep-to-rep variability.
- Peak trunk lean.

Then test whether these separate fallers from non-fallers and frail from non-frail better than total time does. Report AUC with confidence intervals and frame it as exploratory. With a small sample and past falls only, you cannot claim prediction. Use separate data, or at least cross-validation, so you do not reuse the validation data and inflate the results, which V3 explicitly warns against ([Goldsack 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7156507)).

### What makes this publishable

- **Novel:** the first camera-angle sweep for STS, the first reference-checked per-rep phase timing from phone video, and the first validated STS quality gate.
- **Clinically grounded:** it tests features the literature says should beat the stopwatch.
- **Honest scope:** a pilot that generates hypotheses and a method other groups can use in larger prospective studies.

Realistic outlets include digital-health and gerontology journals that have published this kind of work, such as npj Digital Medicine, PLOS Digital Health, JMIR Aging or JMIR Formative Research, Sensors, and Gait and Posture. Releasing your code openly helps here, because the commercial tools do not even name their pose models.

### Risks and trade-offs to plan for

- **Healthy-volunteer bias:** without pre-frail participants, the clinical comparisons will have little power. Recruit with that in mind.
- **Retrospective falls are weak evidence.** Past falls can reflect old injuries. A follow-up phone call at 6 to 12 months for new falls would strengthen the work, if time allows.
- **The 45° angle may hurt knee angles.** Baldinger's numbers suggest angles from front-oblique views could be off by 15 to 30°. Lead with timing and height-based features, and treat angles as secondary.
- **Regulation of any future product:** under FDA wellness guidance, tempo and form feedback is low risk. Claims like "fall-risk score" or "sarcopenia screening" probably move a product into medical-device territory ([FDA General Wellness guidance](https://fda.gov/regulatory-information/search-fda-guidance-documents/general-wellness-policy-low-risk-devices); [DLA Piper summary of the 2026 update](https://www.dlapiper.com/en-br/insights/publications/2026/01/fda-updates-its-clinical-decision-support-and-general-wellness-guidances-key-points)). This does not block research, but word any public app carefully.
- **Privacy:** process on the device where possible and keep keypoints rather than raw video, unless participants consent to video storage for quality review. Sit2Stand's exclusions depended on humans watching raw video ([Boswell 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590)), so decide this deliberately.

## Conclusion

The field has quietly moved past the question "can a phone time a chair stand?" Under good conditions it can, nearly perfectly. The open questions are about trust and information. Can a measurement taken by an untrained person, at whatever angle they happened to film, be trusted rep by rep, and does the tool know when it cannot be trusted? Does the shape of each rise reveal what the stopwatch misses? Your existing analyzer already answers half of the first question in engineering terms. The research contribution is to prove it against a reference, in the people who need it.

The single most valuable result would be a clean error-versus-camera-angle curve showing that height-based timing holds steady while joint angles drift. It is cheap to produce, nobody has published it for sit-to-stand, and it would show why your design choices matter. If the velocity and fatigue features also separate frail from robust participants better than total time, you have the pilot data that justifies a larger prospective fall study. That study could run with a clinical partner, while you stay the person who built and validated the measurement.
