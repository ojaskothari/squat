# Existing work on automated sit-to-stand (STS) / chair-stand analysis (video, phone, markerless pose, depth, IMU)

Scope note: about 16 search/fetch calls. Entries marked **[verified full text/abstract]** were read directly. Entries marked **[snippet only]** come from search-result summaries, so their details need checking before anyone cites the specific numbers. Nothing here was taken from memory without a source link.

## Q1. Which studies use a single smartphone video or markerless pose to time or analyze 5xSTS or 30s CST, and how accurate are they against a stopwatch or motion capture?

### Takeaway
The closest prior work to a "single phone, unsupervised, pose-based 5xSTS" tool is Stanford's Sit2Stand (Boswell et al., npj Digit Med 2023). It used OpenPose on home phone videos filmed at a requested 45° angle. Its total time agreed almost perfectly with motion capture (r = 0.997), but its trunk-angle agreement was only moderate (r = 0.58–0.70), and it reported correlation only, no ICC or MAE. Commercial tablet apps (Ameya MMC, Exer Scan) report ICC ≈ 0.93–0.995 for 30s/5xSTS scores and STS power. Both use a fixed, prescribed camera position, and the Ameya app depends on LiDAR.

### Cited findings

**Boswell, Kidziński, Hicks, Uhlrich, Falisse, Delp (2023). "Smartphone videos of the sit-to-stand test predict osteoarthritis and health outcomes in a nationwide study." npj Digital Medicine 6:32. DOI 10.1038/s41746-023-00775-1. [verified full text]** — [PMC9985590](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590/) / [PubMed 36871119](https://pubmed.ncbi.nlm.nih.gov/36871119/)
- Sensor and model: an untrained person filmed on a phone or tablet in portrait orientation. Pose came from OpenPose 2D (25 keypoints). Gaps under 1% of frames were linearly interpolated, and keypoints were filtered with a 6 Hz Butterworth low-pass filter.
- Camera: participants were asked to film at a 45° angle to capture combined sagittal and frontal views. Distance and height were not controlled. The authors say varying camera height probably affected the 2D projections.
- Setting and population: unsupervised, self-guided recording at home through a web app. 493 videos were submitted and 405 analyzed, from 35 US states (mean age 37.3 ± 17.8, 53% female). A subgroup of 106 participants was aged 50+. Lab validation used n = 11 healthy adults.
- Measures: total 5xSTS time, maximum trunk angle, and maximum trunk angular acceleration. Knee, hip, and ankle angles, velocities, and STS / stand-to-sit phase durations were also computed. These were averaged over the cycles, with no per-rep reporting and no asymmetry metric.
- Reference and accuracy, against 8-camera marker-based motion capture with OpenSim: STS time r = 0.997; maximum trunk angle vs lumbar flexion r = 0.583; trunk angle vs lumbar bending r = 0.702; trunk angular acceleration r = 0.556. **Only correlations were reported (no ICC, MAE, or Bland-Altman).**
- Quality handling: 84 of 489 videos were excluded. Reasons were planar camera angle (34), long pauses (29), subject too close, out of frame, or occluded (25), using arms (20), cushioned chair (2), and a skirt causing pose error (1). Videos with 3, 4, or 6 cycles were rescaled to 5. The person nearest the camera was tracked. These are post-hoc manual exclusions, not automatic quality flags.
- Outcome: the video-derived parameters were associated with osteoarthritis diagnosis, physical and mental health, BMI, age, and race/ethnicity.

**Bertrand, McNeely, Bates, Joy, Kanani, Ezeugwu, Tandon (2026). "Validation of a markerless motion capture app for automated scoring of sit-to-stand, TUG and SPPB tests in adults with chronic disease." PLOS Digital Health 5(1):e0001172. DOI 10.1371/journal.pdig.0001172. [verified full text, first 2/3]** — [PMC12773808](https://pmc.ncbi.nlm.nih.gov/articles/PMC12773808/)
- Sensor and model: Ameya MMC, a custom iOS app on an iPad Pro with LiDAR (RGB-D). Its skeletal tracker follows 34 3D landmarks at about 30 Hz. The pose model is not named.
- Camera: one tripod-mounted iPad about 2.5 m away, lens about 0.5 m high, at a "front-right" angle for both 30s-STS and 5xSTS. The angle is fixed and prescribed.
- Setting and population: clinical lab (University of Alberta). n = 228 community-dwelling adults with chronic disease (mean age 61.6 ± 11.9; 37% cancer, 25% cirrhosis).
- Measures: 30s-STS count and 5xSTS total time (plus TUG, gait speed, and balance stands). No phase or kinematic outputs were reported for STS.
- Reference: a certified exercise physiologist's scoring. Accuracy (ICC): 30s-STS 0.928 (0.895–0.949, n = 222); 5xSTS 0.995 (0.983–0.998, n = 213). **MAE and bias were not reported.**
- Quality and failure: 3.1% of all recordings were lost to technical problems (49/1,576), including 1.3% from poor tracking and 5 stand-count discrepancies on the 5xSTS. Per test, 5xSTS loss was 3.6% and 30s-STS loss was 0.9%. Camera-angle robustness was **not tested**. The authors are adapting the app for home use with a non-LiDAR 2D phone camera.

**Jeanfavre & Xiao (2026). "From Force Plates to AI: establishing validity and reliability of a 2D AI camera system for quantifying sit-to-stand power measurement." Int J Sports Phys Ther 21(4). DOI 10.26603/001c.158667. [verified article page]** — [IJSPT](https://ijspt.scholasticahq.com/article/158667-from-force-plates-to-ai-establishing-validity-and-reliability-of-a-2d-ai-camera-system-for-quantifying-sit-to-stand-power-measurement)
- Product: Exer Scan (Exer Labs, Denver) on an iPad. The pose model is not named.
- Camera: a single 2D sagittal-plane view, chair height 0.457 m, distance not reported.
- Population: n = 24 healthy adults aged 24–55, at an outpatient clinic.
- Measure: mean relative STS power (W/kg) in the 30s STS power test, plus rep counts.
- Reference: dual force plates plus a thigh IMU. Agreement was r = 0.945 and 0.934. Bias was +0.53 to +0.66 W/kg, with 95% limits of agreement from about −1.07 to +2.12 W/kg and significant proportional bias. AI test-retest ICC(3,1) was 0.942, with MDC95 of 19.8%.

**MediaPipe vs marker-based mocap for 5xSTS in degenerative lumbar disease (2025). [snippet only]** — [PMC12115460](https://pmc.ncbi.nlm.nih.gov/articles/PMC12115460/)
- Joint kinematics correlated r = 0.75–0.99 with the marker system. Performance varied by joint and axis. The authors chose MediaPipe because OpenPose needs more processing power. The setup and n were not extracted.

**Quantitative assessment of the 30-second STS test using computer vision for physical therapists (J NeuroEng Rehabil, 2026). DOI 10.1186/s12984-026-01970-3. [snippet only; full text blocked]** — [Springer](https://link.springer.com/article/10.1186/s12984-026-01970-3)
- Derives 30s-STS kinematics from smartphone video with 2D pose estimation. The snippet reports classification performance but no agreement with a gold standard. Authors, model, and n are unverified.

**Balsalobre-Fernández et al.: "Sit-to-Stand" iPhone app (video, manual frame selection) for time, velocity, and leg power. [snippet only]**
- iPhone app: valid and reliable for STS time, velocity, and power against a force plate (Gait & Posture, 2018) — [ScienceDirect S0966636217309852](https://www.sciencedirect.com/science/article/abs/pii/S0966636217309852)
- Android version: ICC > 0.90 vs the iOS app in community-dwelling older adults — [PubMed 37306926](https://pubmed.ncbi.nlm.nih.gov/37306926/)
- Portable-device comparison in n = 27 older adults: the linear position transducer and iPhone app were valid for STS velocity and power, but the IMU was not (velocity r = 0.72, power r = 0.61) — [Gait & Posture, S0966636219317679](https://www.sciencedirect.com/science/article/abs/pii/S0966636219317679)
- I believe this app needs the user to mark start and end frames manually rather than using pose estimation, but I did not confirm that in full text, so it is unverified.

**STS video-analysis app for diagnosing sarcopenia (JMIR, 2023). DOI 10.2196/47873. [snippet only]** — [PMC10746979](https://pmc.ncbi.nlm.nih.gov/articles/PMC10746979/)
- n = 686 Spanish community-dwelling older adults. The app showed "good diagnostic performance" for sarcopenia, and the authors call for independent validation. The exact AUC was not extracted.

**Smartphone app for temporal variables in the single STS among institutionalized older adults (Sensors, 2021). DOI 10.3390/s21062050. [snippet only]** — [PMC8000467](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8000467/)
- Measured stand-up time and total time. Judged valid and reliable against video. Single STS only, not 5x or 30s.

**Deep learning-based physical exercise assessment of older adults using single-camera videos (2026). [snippet only]** — [PMC13446582](https://pmc.ncbi.nlm.nih.gov/articles/PMC13446582/) / [PubMed 42560896](https://pubmed.ncbi.nlm.nih.gov/42560896/)
- Includes care-home residents. Recognizes sub-actions, including STS segmentation (evaluated with temporal-overlap metrics), and estimates joint-angle trajectories. The pose model was not confirmed.

**Real-time STS phase classification with a mobile assistive robot using MediaPipe 3D skeleton (IEEE, 2025). [snippet only]** — [IEEE 10833815](https://ieeexplore.ieee.org/abstract/document/10833815)
- Close-range camera mounted on a robotic walker. Validated against Vicon, with a 14-feature phase classifier.

**Open-source and prototype tools**
- "steadyscreen": a browser-based, "checkable" CDC 30s Chair Stand prototype (UnivaBio 2026). It explicitly says it is not a medical device. It is a GitHub repo, not peer-reviewed — [GitHub](https://github.com/adityaraut09/steadyscreen)
- "Sit-to-Stand Analysis in the Wild using Silhouettes for Longitudinal Health Monitoring": a privacy-preserving silhouette approach for home monitoring — [arXiv 1910.01370](https://arxiv.org/pdf/1910.01370) [snippet only]
- Novice visual rating vs a portable markerless system for STS in healthy adults (Healthcare/MDPI, 2026) — [MDPI](https://www.mdpi.com/2227-9032/14/11/1549/htm) [snippet only]
- A conference paper evaluating "stand2squatAI_biorig" and Stanford Sit2Stand (OpenPose) against stopwatch and manually timed video — [ACM DL 10.1145/3716554.3716622](https://dl.acm.org/doi/pdf/10.1145/3716554.3716622). The page returned HTTP 403, so the content is unverified.

### Inferences
- Total-time accuracy from markerless video is essentially solved in controlled settings (r ≈ 0.997; ICC ≈ 0.995). The open problems are kinematic accuracy (trunk r ≈ 0.6–0.7 in Sit2Stand), per-rep and phase timing validated against a reference, and robustness to uncontrolled camera placement.
- None of the verified studies reports per-rep or phase-duration error (MAE in ms) against motion capture or force plates for video-based STS. That is a clear opening.
- The commercial apps (Ameya, Exer Scan) do not name their pose models, which makes them hard to reproduce.

### Gaps
- I could not verify the full text of the JNER 2026 30s-STS paper or the ACM stand2squatAI paper.
- I did not find studies specifically using MoveNet, HRNet, or VIBE (3D human mesh) for 5xSTS or 30s CST timing. Such studies may exist but did not surface in about 16 calls.
- The diagnostic AUC from the JMIR 2023 sarcopenia app was not extracted.

## Q2. Which require a fixed camera position (side or front), and do any test robustness to camera angle?

### Takeaway
Every verified video STS study prescribes the camera position: 45° in Sit2Stand, front-right at 2.5 m in Ameya, sagittal in Exer Scan, and a fixed sensor in the Kinect studies. **None tested agreement as a function of camera angle for STS.** Sit2Stand actually excluded 34 videos for being shot at a "planar" angle. Viewpoint-robustness evidence exists only for gait and squat, and it shows sagittal views are more accurate for knee and hip angles.

### Cited findings
- Sit2Stand asked for a 45° view and excluded planar-angle videos (n = 34). The authors say camera height and position variability probably lowered accuracy, but they did not test it — [PMC9985590](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590/)
- Ameya used a fixed front-right view at about 2.5 m on a tripod and did not formally test angle robustness. Viewpoint problems were noted for other tests: the chair fell out of view in the Tandem stand, and LiDAR degraded beyond 5 m — [PMC12773808](https://pmc.ncbi.nlm.nih.gov/articles/PMC12773808/)
- Exer Scan used a single sagittal view — [IJSPT](https://ijspt.scholasticahq.com/article/158667-from-force-plates-to-ai-establishing-validity-and-reliability-of-a-2d-ai-camera-system-for-quantifying-sit-to-stand-power-measurement)
- In clinical gait, sagittal-view pose videos correlated better with mocap and had lower error than frontal-view videos — [PLOS Digit Health pdig.0000467](https://journals.plos.org/digitalhealth/article?id=10.1371%2Fjournal.pdig.0000467) [snippet only]
- In gait (n = 18), lateral views beat frontal views for sagittal kinematics, while frontal views were better for trunk symmetry — [arXiv 2509.17805](https://arxiv.org/abs/2509.17805) [snippet only]
- For monocular pose estimators, vertical error was much larger than horizontal error in the frontal plane — [Sci Rep s41598-025-22626-7](https://www.nature.com/articles/s41598-025-22626-7) [snippet only]
- In a squat with the camera rotated around the subject, the estimated knee angle changed substantially with viewpoint. The authors recommend sagittal recording — [arXiv 2608.24384](https://arxiv.org/pdf/2608.24384) [snippet only]. This is the most direct evidence that angle-dependence is a real failure mode for knee angles.
- A 2D frontal vs sagittal markerless comparison is also available — [PMC10635560](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10635560/) [snippet only]
- In a pediatric STS reconstruction, sagittal thigh-shank and trunk descriptors were more consistent than frontal ones, and the frontal trunk descriptor had a negative R² — [arXiv 2610.10055](https://arxiv.org/pdf/2610.10055) [snippet only; small sample]

### Inferences
- An analyzer that **explicitly validates timing and phase accuracy across a sweep of camera azimuths** (for example 0°, 45°, 90°) against a reference would be new for STS. So would one that uses view-invariant cues, such as hip height relative to knee height normalized by standing thigh length, instead of 2D joint angles.
- Because 2D knee angles are known to be viewpoint-sensitive (squat evidence), a timing method built on vertical hip displacement may well be more robust than angle thresholds. That is a hypothesis to test, not an established result.

### Gaps
- I found no STS-specific multi-angle robustness study. Absence after about 16 calls is not proof that none exists.

## Q3. Which were done at home or remotely, and which commercial or research apps exist?

### Takeaway
Unsupervised home video is rare. Sit2Stand (OpenPose, web upload, n = 405) is the main peer-reviewed example. Kinect home work (Ejupi 2015) predates smartphones-with-pose. Other home 30s CST systems use a separate sensor or phone IMU rather than the camera. Products found: Ameya MMC (iPad LiDAR; home version in development), Exer Scan (iPad), and the Balsalobre-Fernández "Sit-to-Stand" app (iOS/Android). No Apple or Google health feature that automatically scores STS was found.

### Cited findings
- Sit2Stand: unsupervised home recording from 35 US states — [PMC9985590](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590/)
- **Ejupi et al. (2015), Kinect-based 5xSTS, Gerontology 62(1):118. [snippet only]** — [PubMed 26021781](https://pubmed.ncbi.nlm.nih.gov/26021781/) / [Karger](https://karger.com/ger/article/62/1/118/148239/Kinect-Based-Five-Times-Sit-to-Stand-Test-for)
  - n = 94 community-dwelling older adults in the lab, and 20 also at home.
  - Fallers were slower on Kinect measures, with mean STS velocity the key discriminator (12-month retrospective falls).
  - Lab and home measures correlated at r = 0.704–0.832 (supervised) and r = 0.775–0.931 (unsupervised).
  - No classifier accuracy for this 5xSTS paper was found in the snippets.
- Thai Kinect 5xSTS test-retest study, n = 30 older adults: Kinect vs stopwatch ICC 0.944 (arms crossed) and 0.954 (arms free) — [Bull Chiang Mai Assoc Med Sci](https://he01.tci-thaijo.org/index.php/bulletinAMS/article/view/160305) [snippet only]
- Jo et al. (2026): a depth-camera automated fall-risk system in n = 39 community adults, compared with blinded physical therapists. Test-retest reliability was good to excellent. In adults 65+, automated 5xSTS time discriminated retrospective fall history with AUC = 0.892 (proof of concept) — [DOI 10.1177/09287329261445778](https://doi.org/10.1177/09287329261445778) [snippet only]
- NCT06519864: an Azure Kinect 5xSTS vs PT stopwatch validity trial. No published results were found — [ClinicalTrials.gov](https://clinicaltrials.gov/study/NCT06519864)
- Depth-sensor STS analysis in masters athletes, healthy older adults, and young adults — [PMC5872228](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5872228/) [snippet only]
- mmWave radar for STS analysis, compared with wearables and Kinect — [arXiv 2411.14656](https://arxiv.org/pdf/2411.14656) [snippet only]
- Automatic real-time 30s CST without supervision for community older adults, using a low-cost sensor plus an Android app (not the camera) — [PMC7650655](https://pmc.ncbi.nlm.nih.gov/articles/PMC7650655) [snippet only]
- A 4-week unsupervised home feasibility study of a phone-IMU app for STS and balance (n = 21, aged 60+). It focused on usability, not accuracy — [PMC12453571](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12453571/) [snippet only]
- Digitally instructed, self-reported 30s CST reliability — [ScienceDirect S2665913125000494](https://www.sciencedirect.com/science/article/pii/S2665913125000494) [snippet only]
- A Duke Aging Center protocol for a synchronous video-administered 30s STS (telehealth, human-scored) — [Duke PDF](https://agingcenter.duke.edu/sites/default/files/2026-05/30_second_sit_to_stand_test_synchronous_video_instructions_final.pdf) [snippet only]
- The FibroIA 2.0 trial protocol (NCT07674485) uses AI and computer vision telerehab, including a remote 30s STS — [protocol PDF](https://cdn.clinicaltrials.gov/large-docs/85/NCT07674485/Prot_SAP_ICF_001.pdf) [snippet only]

### Inferences
- A validated single-phone-camera, unsupervised, any-angle 5xSTS/30s-CST tool appears to be an unfilled niche. Ameya names it as future work, and Sit2Stand required a set angle and excluded off-angle videos.

### Gaps
- I did not search specifically for OneStep (gait app), Kemtai, Hinge/Sword, or Apple and Google health features. I found **no** evidence of an Apple or Google feature that scores STS, but I did not search for one directly.

## Q4. How do IMU and smartphone-in-pocket STS studies (power, velocity, phases) compare?

### Takeaway
Phone and IMU accelerometry gives accurate total and transition times (mean difference ≈ 0.04 s vs force plate and mocap) and moderate fall-risk classification (≈ 69%). Power and velocity from raw IMUs is less reliable than from linear transducers or video apps. IMU studies routinely report phase durations, which video studies mostly do not.

### Cited findings
- Smartphone accelerometry in adults aged 65–89: STS times agreed with force plate and motion system (mean difference 0.04 s) and correlated with isokinetic knee power (r = −0.93) — [J Aging Phys Act 30(1)](https://journals.humankinetics.com/view/journals/japa/30/1/article-p3.xml) [snippet only]
- IMU invalid for STS velocity and power vs a linear position transducer (r = 0.72 and 0.61) — [Gait & Posture](https://www.sciencedirect.com/science/article/abs/pii/S0966636219317679) [snippet only]
- A wearable 3D IMU estimating muscle power in 5xSTS in older adults. Phases were defined by 5% threshold crossings and the peak of trunk rotation — [PMC10220531](https://pmc.ncbi.nlm.nih.gov/articles/PMC10220531/) [snippet only]
- Smartphone accelerometer STS for sarcopenia and frailty (JMIR Form Res, 2026). It outperformed demographic and walking-speed models for sarcopenia, but temporal variables had **low reproducibility** — [DOI 10.2196/83805](https://doi.org/10.2196/83805) [snippet only]
- A single waist-mounted smartphone for 30s CST cycle metrics and rising-strategy detection reported 99% cycle-detection accuracy (Ann Biomed Eng, 2025) — [NTU repository](https://irep.ntu.ac.uk/id/eprint/54950) / [Aberystwyth](https://research.aber.ac.uk/en/publications/cycle-metrics-and-strategy-detection-for-automated-chair-sit-to-s/) [snippet only]
- Wearables on the STS test estimated balance impairment, cognitive decline, and falls risk with cross-validated accuracy of 81.96%, 72.71%, and 68.74% — [PMC10936403](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10936403/) [snippet only]
- A lower-back wearable STS/stand-to-sit algorithm in Parkinson's disease and older adults in a home-like setting. Accuracy was acceptable against video annotation, except in PD patients with dyskinesia — [PMC6104484](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6104484/) [snippet only]
- An IMU-based classifier of STS kinematics — [PMC9578638](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9578638/) [snippet only]
- An older-adult STS phase study found the rising and stabilization phases discriminate elderly from young adults — [PMC7161000](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7161000/) [snippet only]
- Fall-risk convention: 5xSTS ≥ 15 s indicates fall risk in community older adults, as cited in a trial protocol — [NCT06508892](https://clinicaltrials.gov/study/NCT06508892) [snippet only; secondary]

### Inferences
- A video tool that outputs per-rep rising, sitting, and pause phase durations, validated against IMU or force-plate phase boundaries, would bring video level with IMU studies on phase analysis. That is a credible point of difference from the existing video work, which reports total time only (Ameya) or cycle-averaged kinematics (Sit2Stand).

### Gaps
- The full-text phase-duration MAE values from the IMU validation studies were not extracted.

## Q5. Do any report measurement quality flags or uncertainty?

### Takeaway
None of the verified studies emits per-recording automatic quality flags or confidence intervals to the user. Quality is handled through post-hoc exclusion (Sit2Stand) or by counting tracking failures (Ameya, 1.3% poor tracking). Exer Scan reports SEM and MDC95 at the population level only.

### Cited findings
- Sit2Stand: 84 videos were excluded manually (angle, pauses, framing, arm use, clothing), and missing keypoints were interpolated. No automatic per-video confidence was reported — [PMC9985590](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590/)
- Ameya: data loss rates by cause and by test were reported (5xSTS 3.6%). No user-facing quality flag was described in the portion of the paper read — [PMC12773808](https://pmc.ncbi.nlm.nih.gov/articles/PMC12773808/)
- Exer Scan: SEM 7.13% and MDC95 19.8% for STS power. These are cohort-level uncertainty figures — [IJSPT](https://ijspt.scholasticahq.com/article/158667-from-force-plates-to-ai-establishing-validity-and-reliability-of-a-2d-ai-camera-system-for-quantifying-sit-to-stand-power-measurement)
- The steadyscreen prototype describes itself as "supervised, checkable," which suggests some built-in verification. It is not peer-reviewed and its mechanism was not inspected — [GitHub](https://github.com/adityaraut09/steadyscreen)
- An arXiv paper on evaluation protocols and validation for indoor healthcare-monitoring cameras may be relevant to quality-reporting standards — [arXiv 2606.25284](https://arxiv.org/pdf/2606.25284) [snippet only, not read]

### Inferences
- Automatic, per-recording quality flags would be a distinguishing feature. Examples are flags for camera angle, landmark visibility, chair or hip occlusion, arm use, rep-count consistency, and plausible thigh-length calibration, together with per-rep timing uncertainty. These directly mirror the manual exclusion reasons Sit2Stand needed.

### Gaps
- I did not read the remaining third of the Ameya paper (characters 100k–150k), so its discussion section may describe quality checks.
- I did not inspect the steadyscreen code.
