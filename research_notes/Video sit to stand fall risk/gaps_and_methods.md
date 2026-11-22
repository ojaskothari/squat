# Gaps and Methods: Smartphone/Markerless Video Assessment of Sit-to-Stand (and Gait/TUG) at Home

Notes on sourcing: entries marked **[full text read]** were checked against the article text (via PMC). Entries marked **[abstract/snippet only]** come from search-result abstracts or excerpts, so treat their details as less certain. Preprints are labelled.

## Q1. Viewpoint dependence of 2D markerless joint angles and timing (camera angle robustness)

### Takeaway
2D pose-based joint angles depend strongly on viewpoint. Errors run about 4–7° in a clean sagittal lab view and about 15–30° RMSE at 45° oblique views, and occluded-side joints have roughly double the error spread. Timing measures, such as sit-to-stand (STS) duration and step time, are much more robust to viewpoint than angles. I found no study that sweeps camera angle systematically for sit-to-stand in older adults.

### Cited Findings
- **Wade et al. 2022 (PeerJ) scoping review:** Markerless temporospatial measures "generally appear to be equivalent" to marker-based ones, but "joint center locations and joint angles are not yet sufficiently accurate for clinical applications." Without a gold standard such as bi-planar videoradiography, the true accuracy is unknown. The authors also say open-source pose models were never designed for biomechanics and are trained on "inconsistently and inaccurately labelled" datasets. [abstract/snippet only] — [Wade et al. 2022, PeerJ 10:e12995](https://peerj.com/articles/12995)
- **Baldinger, Reimer & Senner 2025 (Sensors 25(3):799):** OpenPose 2D angles were compared with 12-camera Vicon during front lunges. n = 16 analyzed of 20 healthy adults; 4 were lost to technical problems. Four cameras sat at 45° oblique positions. [full text read] — [Baldinger et al. 2025, Sensors, doi:10.3390/s25030799](https://pmc.ncbi.nlm.nih.gov/articles/PMC11819822/)
  - Knee RMSE by view: 15.5° (back-right), 16.7° (back-left), 18.2° (front-right), 29.4° (front-left).
  - Hip RMSE by view: 15.2–25.3°.
  - Shoulder: no view gave acceptable estimates.
  - Mean absolute peak-angle deviation: 14–24° (13–24% excluding the shoulder).
  - Correlation r with Vicon ranged from 0.36 to 0.93.
  - Back views performed best and the front-left view worst. The large difference between mirror-image front views (FL vs FR) points to asymmetric occlusion as a driver.
  - The authors recommend validating each movement and camera setup before use.
  - **This is directly relevant to 45° front-diagonal setups:** a front-oblique view can give roughly 18–29° knee RMSE against 3D mocap.
- **Wade et al. 2023 (PLoS ONE), single-camera OpenPose:** In the sagittal plane, the SD of bias and limits of agreement for occluded-side (far) hip and knee angles were double those of the camera-side joints. [abstract/snippet only] — [PubMed 37943887](https://www.pubmed.gov/37943887/); [bioRxiv preprint](https://www.biorxiv.org/content/10.1101/2023.01.17.523930.full.pdf)
- **Stenum, Rossi & Roemmich 2021 (PLoS Comput Biol 17(4):e1008935):** Sagittal OpenPose was compared with 3D mocap in 31 healthy adults walking. [full text read] — [Stenum et al. 2021, PMC8099131](https://pmc.ncbi.nlm.nih.gov/articles/PMC8099131)
  - Mean absolute angle error: hip 4.0°, knee 5.6°, ankle 7.4°.
  - Step time error: about 0.02 s.
  - Step length error: about 0.049 m per step, with individual errors up to 0.204 m.
  - Error depended on where the person was in the frame: smallest at the image centre, largest at the edges for hip and ankle.
  - Left and right camera views differed by up to 0.282 m for individual steps because of perspective.
  - The authors expect non-perpendicular camera angles to affect results but did not test them.
  - About 20% of frames had false-positive person detections and about 5% had left/right limb swaps, which were corrected manually.
- **Boswell et al. 2023 (npj Digit Med), 45° oblique home STS video:** [full text read] — [Boswell et al. 2023, npj Digital Medicine, PMC9985590](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590)
  - STS time agreed almost perfectly with lab timing: r = 0.997.
  - Pose-derived trunk angle correlated only moderately with mocap lumbar flexion and bending: r = 0.583 and 0.702.
  - The authors state that differences in camera angle and height affected the 2D joint-angle projections.
- **Arm-length posture photos (older observer-based ergonomics work):** Keeping the viewing angle within about 40° of the sagittal plane was recommended. This is human-observer evidence, not pose-estimation evidence. [snippet only; could not confirm the exact citation] — [Taylor & Francis chapter](https://www.taylorfrancis.com/books/e/9781003072072/chapters/10.1201/9781003072072-118)
- **arXiv 2026 preprint on resistance-training technique (not peer reviewed):** With the squat posture held fixed and the camera rotated, the estimated knee angle "changed substantially." The authors attribute this to projection distortion and occlusion. [snippet only] — [arXiv 2608.24384](https://arxiv.org/pdf/2608.24384)

### Inferences
- Timing endpoints (5xSTS time, repetition phase durations) are viewpoint-robust. Absolute joint angles are not. A study that reports both, and separates "timing valid at any angle" from "angles valid only within X° of sagittal", would fill a real gap.
- Most evidence comes from gait or lunges in healthy young adults with OpenPose. Viewpoint-error curves (error vs yaw 0–90°, plus camera height and pitch) for STS or squat with MediaPipe/BlazePose appear to be missing.
- Viewpoint-invariant approaches look under-validated in home STS: ratio measures such as hip-height relative to standing thigh length, or 3D lifting from monocular video.

### Gaps
- I found no published error-vs-yaw sweep for sit-to-stand or squat with MediaPipe in older adults. Baldinger only tested 45° obliques; Stenum only tested sagittal.
- I did not verify per-angle numbers in Wade 2023 beyond the abstract's "double" claim.
- I found no study on camera-height or pitch effects on STS knee or hip angles.

## Q2. Home environment and unsupervised capture by older adults: failure rates and data-quality problems

### Takeaway
The best quantified data come from Boswell et al. 2023. In a fully self-guided national home STS study, about 17% of pose-processed videos were excluded for recording problems and another 0.8% failed pose estimation. The leading causes were wrong camera angle, framing or occlusion, and protocol deviations. Data specific to older adults on unsupervised setup failure are scarce.

### Cited Findings
- **Boswell et al. 2023: 493 self-guided home 5xSTS videos from 35 US states.** [full text read] — [PMC9985590](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590)
  - Setup: participants got a video plus written instructions and had an untrained helper record them. The phone was held vertically at 45°. Participants approved their own upload before submitting.
  - 4 videos failed pose estimation.
  - Of the remaining 489, 84 (about 17%) were excluded. Reasons were not mutually exclusive:
    - camera planar instead of 45°: 34
    - long pause between repetitions: 29
    - too close, out of frame, or body obstructed: 25
    - used arms to stand: 20
    - heavily cushioned chair: 2
    - skirt causing large pose error: 1
  - 405 videos were analysed.
  - Fewer than 1% of frames had missed detections, which were linearly interpolated.
  - In 32 videos only 3, 4 or 6 cycles were detected instead of 5, so cycle time was rescaled ×5.
  - Stated limitations: chair types and heights, foot and arm positions, and camera angle and height all varied. Pose estimation erred at the hips with loose clothing or higher BMI. Participants received no feedback or practice.
  - *Note: one search summary claimed staff trained participants. The full text says the study was self-guided with untrained recorders.*
- **Exclusions were judged manually after the fact, not flagged automatically at capture time.** [full text read] — [PMC9985590](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590)
- **Remote TUG and functional tests:** These are reliable when a trained assessor scores them over synchronous video. Reported values include intra-rater 0.98, inter-rater ICC 0.96, and agreement with in-person ICC 0.88 in older cancer survivors. One systematic review notes that remote and face-to-face results are not always comparable. [abstract/snippet only] — [PMC9232927](https://pmc.ncbi.nlm.nih.gov/articles/PMC9232927); [Test–retest reliability of remote home-based self-administered assessments, PMC11110522](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11110522/); [Remote assessment protocol in older cancer survivors, PMC7492978](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7492978/)
- **Practical asynchronous-video instructions for the TUG (Duke Aging Center):** Keep the whole body in view, use a tripod or prop the phone, and start recording before the test. These show the setup burden placed on users. — [Duke TUG asynchronous video instructions (PDF)](https://agingcenter.duke.edu/sites/default/files/2026-05/timed_up_and_go_asynchronous_video_instructions_final.pdf)
- **MediaPipe in chair-based exercise for older adults:** Output is described as prone to jitter, occlusion and lighting effects. [snippet only] — [Sensors 25(13):3907](https://mdpi.com/1424-8220/25/13/3907)
- **Earlier home STS work required a Kinect,** which limited adoption. [full text read, as cited in Boswell] — [PMC9985590](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590)

### Inferences
- A 15–20% unusable-clip rate is a realistic baseline for unsupervised home capture. Most causes (angle, framing, occlusion, arm use, pauses) could be detected automatically and fixed by re-recording in real time.
- Chair type (cushioned, low, armrests), clothing (skirts, loose trousers) and BMI are named error sources but have not been studied as factors.

### Gaps
- I found no study reporting failure rates specifically for older adults (65+ or frail) setting up the phone alone, without a helper. The Boswell sample covered a broad age range and allowed helpers.
- I found no quantitative data on lighting or clutter effects on STS pose accuracy at home.
- I found no quantified smartphone recording-failure rates for remote TUG; the literature focuses on reliability of scores, not capture failures.
- A 2026 preprint (Berry et al.) reportedly validated self-recorded 5xSTS on own phones in 34 adults over 60, with timing done offline by a researcher. I saw it only as a snippet and could not verify it.

## Q3. Measurement uncertainty, quality control, and automatic flagging of unreliable recordings

### Takeaway
Per-recording confidence and automatic rejection are recognised needs but are immature. Most pipelines are deterministic with ad hoc heuristics, and validated video-quality gates exist mainly for clinical gait scoring. Very recent preprints warn that confidence filtering can bias results.

### Cited Findings
- **Arumugam Jeeva et al. 2025 (Methods Protoc 8(4):71): automatic video-quality assessment for the Edinburgh Visual Gait Score, using MoveNet keypoints.** [full text read] — [doi:10.3390/mps8040071, PMC12286148](https://pmc.ncbi.nlm.nih.gov/articles/PMC12286148/)
  - The gate checks: multiple people, overlap, plane classification, zoom artifacts, zoom-free segments of at least 3 s, and minimum bounding box of 60×80 px.
  - Overall good vs "manual edit required" classifier: accuracy 0.95, sensitivity 0.96, specificity 0.95, MCC 0.91.
  - In the 44-video validation set, 24 videos (about 55%) needed manual editing.
  - The authors state: "Currently, a validated method for automatic video quality scoring is not available for gait-related videos."
- **Donahue et al. (EMBC 2026), calibrated uncertainty in markerless biomechanics:** The authors argue that calibrated uncertainty estimates are "essential for detecting and excluding instances of low-quality biomechanical reconstruction." Aggregate accuracy can mask systematic error in pathological gait or assistive-device users. Without calibrated uncertainty, teams fall back on "ad hoc heuristics for quality control." [abstract/snippet only; preprint] — [arXiv 2601.22412](https://arxiv.org/html/2601.22412v1)
- **Monte Carlo dropout preprint:** Uses MC dropout to estimate per-frame and per-joint predictive uncertainty as a QC tool. It notes that existing pipelines "provide no mechanism to flag unreliable frames or joints." [snippet only; preprint] — [arXiv 2603.26844](https://arxiv.org/html/2603.26844)
- **Confidence filtering in Parkinson's video gait:** Filtering low-confidence detections trades measurement error against "selection shift," so it can bias endpoints. [snippet only; preprint] — [arXiv 2610.39704](https://arxiv.org/pdf/2610.39704)
- **Pass/fail gate with re-record prompt for phone gait video (student REU presentation, preliminary):** — [FAU REU 2026](https://www.fau.edu/smart/reu/reu-2026/presentations/roger-tawfik)
- **Boswell 2023 QC was manual:** reviewer exclusion, interpolation of missed frames, and rescaling for wrong rep counts. [full text read] — [PMC9985590](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590)
- **Stenum 2021 needed manual correction** of false detections (about 20% of frames) and left/right swaps (about 5%). [full text read] — [PMC8099131](https://pmc.ncbi.nlm.nih.gov/articles/PMC8099131)

### Inferences
- **Clear study gap:** an STS/squat-specific automated quality gate validated against expert usable/unusable labels and against mocap error. It would check viewpoint estimate, framing, occlusion, chair and arm use, and rep-count sanity. The study should report how per-clip confidence relates to actual error (calibration), not just accuracy of the gate.
- Real-time capture feedback ("move phone back", "turn 45°") could cut the roughly 17% exclusion rate. Its effect on yield and accuracy is untested.
- Reporting should include the rejection rate and test whether rejection is biased by age, BMI, clothing or frailty, following the selection-shift concern.

### Gaps
- I found no commercial or academic STS tool that publicly reports a validated per-measurement confidence interval.
- The EMBC, MC-dropout and confidence-filtering items are preprints or abstracts that I could not verify in full.

## Q4. Pose-estimator accuracy on older adults and clinical populations

### Takeaway
Validation of pose estimators in older adults is thin, small and mostly sagittal. The best case is about 4–6° RMSE with a controlled sagittal tripod setup. No head-to-head MediaPipe vs OpenPose comparison in older clinical STS populations was found. Training datasets under-represent older and clinical bodies.

### Cited Findings
- **Hwang et al. 2026 (J Cachexia Sarcopenia Muscle 17(1):e70208):** Studied 129 community-dwelling adults aged 65+ (mean 71.8); 109 did a 30-s STS with 2D pose. A validation subgroup of n = 20 also had mocap and force plates. [full text read] — [doi:10.1002/jcsm.70208, PMC12834695](https://pmc.ncbi.nlm.nih.gov/articles/PMC12834695/)
  - Setup: proprietary stacked-hourglass-based model; iPad on a tripod, 3 m away, perpendicular to the sagittal plane, 0.8 m high, 800×600 px at 30 fps.
  - Joint-angle RMSE: knee 5.9°, trunk 4.0°.
  - Peak STS power: ICC 0.94, with bias +38 W.
  - Max and min knee and trunk flexion: ICC 0.83–0.89. Trunk flexion showed proportional bias.
  - Limitations: high-functioning sample (mean SPPB 11.5), small validation subgroup, height-only scaling.
  - No exclusion or failure rates were reported.
  - A correction was later published, which I did not review.
- **Experimental Gerontology 2021:** OpenPose-based STS force-velocity method in 109 community-dwelling adults aged 65–85. [snippet only] — [doi:10.1016/j.exger.2021.111595](https://www.doi.org/10.1016/J.EXGER.2021.111595)
- **Dual-camera MediaPipe STS in degenerative lumbar disease (Sensors 2025):** The authors used triangulation because single-camera depth accuracy was judged poor. [snippet only] — [Sensors 25(10):3122](https://mdpi.com/1424-8220/25/10/3122)
- **Chalmers 2026 MSc thesis, MediaPipe for single-leg stance, STS and mini-squat:** Accuracy should be read metric by metric, and larger validation is needed before clinical use. [snippet only; grey literature] — [Chalmers ODR](https://odr.chalmers.se/bitstreams/6e3607e0-8e8c-4f7f-b33e-c92bfab18210/download)
- **Training data:** Pose models were trained on general-purpose, inconsistently labelled datasets not designed for biomechanics. [abstract] — [Wade et al. 2022](https://peerj.com/articles/12995)
- **Stenum 2021** states that pathological gait needs separate validation because posture may affect keypoint tracking. [full text read] — [PMC8099131](https://pmc.ncbi.nlm.nih.gov/articles/PMC8099131)
- **Boswell 2023:** Hip keypoint errors occurred with loose clothing and higher BMI. [full text read] — [PMC9985590](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590)
- **Donahue et al.:** Aggregate metrics mask accuracy drops in pathological gait and assistive-device users. [snippet; preprint] — [arXiv 2601.22412](https://arxiv.org/html/2601.22412v1)

### Inferences
- Gap: MediaPipe/BlazePose validation in frail or pre-frail older adults (low SPPB, walking aids, kyphosis, obesity) during STS, recorded at home-like oblique angles. Validation should report subgroup errors (age, BMI, clothing, assistive device), not only pooled ICC.

### Gaps
- No direct MediaPipe vs OpenPose vs newer models (RTMPose, ViTPose, 3D lifters) comparison in older adults for STS was found.
- I did not fetch dedicated reviews of pose-estimation bias by age, skin tone or body habitus.

## Q5. Validation methodology standards (V3, COSMIN, Bland-Altman/ICC) and regulatory framing (FDA)

### Takeaway
V3 (Goldsack et al. 2020) requires three layered stages:
1. Verification: the sensor or sample-level data against specifications.
2. Analytical validation: the algorithm against the best available reference, in a defined population and protocol.
3. Clinical validation: the measure against a meaningful clinical state, in the intended context of use and setting.

V3 sets no universal thresholds; thresholds are fit-for-purpose. In the US, an STS or squat tool can stay a "general wellness" product only if it avoids disease or condition claims. Fall-risk or frailty claims would likely make it a device, although that is not stated explicitly in the sources read.

### Cited Findings
- **Goldsack et al. 2020, npj Digital Medicine 3:55, "V3."** [full text read] — [doi:10.1038/s41746-020-0260-4, PMC7156507](https://pmc.ncbi.nlm.nih.gov/articles/PMC7156507)
  - **Verification:** Bench testing of sample-level sensor output (accuracy, precision, consistency over time, uniformity across units) against pre-specified acceptance criteria. Owned by the hardware manufacturer.
  - **Analytical validation:** Tests the algorithm that converts sample-level data to metrics (e.g., gait velocity) in human subjects, with a defined protocol and population. It is owned by the algorithm developer. It requires:
    - a metric definition
    - a reference standard (the "most rigorous and quantitative available"; manual measures are a last resort; back-validating against older device generations compounds error)
    - a direct statistical comparison
    - GCP-level documentation
    - Thresholds may be pre-set from reference accuracy and clinical relevance; no single threshold is recommended.
  - **Clinical validation:** Shows the measure identifies, measures or predicts a meaningful clinical, functional or physical state in a defined context of use and population. It should check systematic bias. It is done after verification and analytical validation, in the environment of intended use. Sensitivity and specificity are interpreted per use (screening favours sensitivity, diagnosis favours specificity). Reusing analytical-validation data for clinical validation risks overestimating utility. Protocols and results should be published.
  - Hardware or software changes or new populations may require re-validation. Usability and user experience sit outside V3 but count toward fit-for-purpose.
  - The paper deliberately avoids the word "device" because of possible regulatory context.
- **Applying V3 to a phone-camera STS tool (inference from V3):**
  - Verification covers camera and frame rate plus pose keypoint output.
  - Analytical validation compares STS time and angles with mocap, force plates or stopwatch, in the target population, across home-like viewpoints.
  - Clinical validation links the measure to fall risk, frailty or strength outcomes, recorded at home.
- **FDA General Wellness: Policy for Low Risk Devices:** Nonbinding guidance. CDRH does not intend to examine low-risk general wellness products for device status. Wellness inclusion "does not establish that a product has been shown to be safe and/or effective." — [FDA guidance page](https://fda.gov/regulatory-information/search-fda-guidance-documents/general-wellness-policy-low-risk-devices); [FDA PDF](https://www.fda.gov/media/90652/download)
- **January 2026 revision (per DLA Piper analysis, 15 Jan 2026):** [law-firm secondary source] — [DLA Piper](https://www.dlapiper.com/en-br/insights/publications/2026/01/fda-updates-its-clinical-decision-support-and-general-wellness-guidances-key-points)
  - Issued direct-to-final and supersedes 2019.
  - Non-invasive physiologic estimates can be wellness "when such outputs are intended solely for wellness uses."
  - Wellness notifications may suggest seeing a clinician only if they:
    - name no disease or condition
    - do not call output "abnormal, pathological, or diagnostic"
    - give no clinical thresholds or treatment advice
    - involve no ongoing disease-management monitoring
  - Evidence of device intent includes disease or condition references, "medical or clinical grade" claims, and intended screening, diagnosis or monitoring of disease.
  - In the CDS guidance, software that "analyzes the image itself to generate clinical findings or measurements would remain a medical device."
- **Statistics used in this literature:**
  - ICC for reliability and agreement (Hwang 2026: ICC 0.83–0.94 vs mocap; remote TUG ICC 0.88–0.98).
  - Bland-Altman bias and limits of agreement (Hwang 2026; Wade 2023).
  - RMSE and MAE (Stenum 2021; Baldinger 2025).
  - Pearson r, which alone is weak evidence of agreement (Boswell 2023).
  - Sources: [PMC12834695](https://pmc.ncbi.nlm.nih.gov/articles/PMC12834695/); [PMC8099131](https://pmc.ncbi.nlm.nih.gov/articles/PMC8099131); [PMC11819822](https://pmc.ncbi.nlm.nih.gov/articles/PMC11819822/); [PMC9985590](https://pmc.ncbi.nlm.nih.gov/articles/PMC9985590)

### Inferences
- Reviewers will likely expect several things from a new study:
  - analytical validation against a lab reference (mocap or force plates) in the intended population, with Bland-Altman LoA and ICC(2,1 or A,1), not just r
  - test-retest reliability in the home setting, including MDC/SEM
  - pre-registered acceptance thresholds
  - subgroup error analysis
  - clinical validation on a separate dataset
- Correlation-only validation (e.g., r = 0.58–0.70 for trunk angle) is a weakness to improve on.
- Product framing: "squat or STS tempo and form feedback" fits wellness. "Fall-risk score" or "sarcopenia screening" likely moves into device territory, which needs regulatory review. *Uncertain:* none of the sources read addresses fall risk explicitly.

### Gaps
- **COSMIN:** I did not retrieve its checklist or standards in this session, so no COSMIN-specific requirements are cited here. A follow-up should pull the COSMIN Risk of Bias checklist (cosmin.nl) for reliability and measurement-error study design.
- I did not read the full January 2026 FDA guidance text, only a law-firm summary.
- I found no FDA-cleared smartphone video STS or fall-risk device to use as precedent.
- EU MDR/UK MHRA framing was not researched.

## Q6. Privacy and ethics of home video of older adults

### Takeaway
Privacy is the main barrier to video-based monitoring of older adults. Acceptance is higher when users feel in control and lower in private rooms or during intimate activities. Short, user-initiated test recordings processed with privacy-preserving methods (on-device pose, keypoints only) are a plausible mitigation, but this has not been specifically evaluated for home STS testing.

### Cited Findings
- **JMIR 2023 scoping review of video-based ambient assisted living:** Privacy was the major barrier, while security and medical safety were the main perceived benefits. The empirical acceptance studies were of "very low methodological quality." [abstract/snippet only] — [JMIR 2023;25:e45297](https://www.jmir.org/2023/1/e45297)
- **Maidhof et al. 2023, Frontiers in Public Health, "Eyes on privacy":** Acceptance depends on the activity filmed. The strongest barriers concerned intimate activities, and bedroom and bathroom were the least accepted rooms. [abstract/snippet only] — [doi:10.3389/fpubh.2023.1186944](https://www.frontiersin.org/articles/10.3389/fpubh.2023.1186944/full); [PMC10352951](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10352951/)
- **Older adults accept monitoring for safety and autonomy, especially when they feel in control.** [snippet only] — [PMC10352951](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10352951/)
- **FHNW qualitative study:** A video monitoring system with privacy-preserving filters was assessed with older adults and caregivers. [snippet only] — [FHNW](https://irf.fhnw.ch/bitstreams/601c2fb8-d56a-4732-b8d7-d5ca330cb575/download)
- **Markerless capture allows storing data and re-analysing it with updated algorithms.** This is useful scientifically, but it creates a tension with data minimisation if raw video is kept. [abstract] — [Wade et al. 2022](https://peerj.com/articles/12995)

### Inferences
- Design and study gap: compare acceptability and data yield for three options, namely on-device keypoint-only processing, uploading raw video, and blurred video. Also check whether discarding raw video harms QC or re-analysis, given that Boswell's exclusions relied on human review of the raw video.
- Bystanders, such as helpers recording or family in frame, and the capture of home interiors are ethics issues not addressed in the STS-specific papers read.

### Gaps
- I found no study on privacy attitudes specific to episodic, user-initiated functional-test videos, as opposed to continuous ambient monitoring.
- HIPAA/GDPR-specific analysis was not researched.
