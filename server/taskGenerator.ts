import crypto from 'node:crypto';
import type {
  AnswerFormat,
  BenchmarkCategory,
  BenchmarkTask,
  SceneManifest,
  SceneObject,
  ScoringMethod,
} from './types.ts';

interface TaskTemplate {
  ruleKey: string;
  category: BenchmarkCategory;
  question: string;
  answerFormat: AnswerFormat;
  scoringMethod: ScoringMethod;
  expectedAnswer: string;
  groundTruthObjectIds: string[];
  evidenceSummary: string;
  isAdversarialCandidate?: boolean;
}

function visibleByCat(manifest: SceneManifest, category: SceneObject['category']): SceneObject[] {
  return manifest.objects.filter((o) => o.category === category && o.visible);
}

export function recomputeGroundTruthFromRule(
  manifest: SceneManifest,
  ruleKey: string,
): { expectedAnswer: string; objectIds: string[]; ambiguous?: boolean; ambiguityDetail?: string } | null {
  const workers = visibleByCat(manifest, 'worker');
  const forklifts = visibleByCat(manifest, 'forklift');
  const extinguishers = visibleByCat(manifest, 'fire_extinguisher');
  const pallets = visibleByCat(manifest, 'pallet');
  const spills = visibleByCat(manifest, 'spill');
  const exitObj = manifest.objects.find((o) => o.category === 'emergency_exit');
  const walkwayObj = manifest.objects.find((o) => o.category === 'walkway');
  const restrictedZone = manifest.objects.find((o) => o.category === 'restricted_zone');
  const lookalikes = visibleByCat(manifest, 'hard_hat_lookalike');

  if (ruleKey === 'count_visible_workers') {
    return {
      expectedAnswer: String(workers.length),
      objectIds: workers.map((w) => w.id),
    };
  }

  if (ruleKey === 'count_workers_with_helmets') {
    const helmetWorkers = workers.filter((w) => Boolean(w.attributes.hasHelmet));
    return {
      expectedAnswer: String(helmetWorkers.length),
      objectIds: workers.map((w) => w.id),
    };
  }

  if (ruleKey === 'count_workers_missing_ppe') {
    const nonCompliant = workers.filter((w) => !w.attributes.compliant);
    return {
      expectedAnswer: String(nonCompliant.length),
      objectIds: workers.map((w) => w.id),
    };
  }

  if (ruleKey === 'count_visible_forklifts') {
    return {
      expectedAnswer: String(forklifts.length),
      objectIds: forklifts.map((f) => f.id),
    };
  }

  if (ruleKey === 'count_fire_extinguishers') {
    return {
      expectedAnswer: String(extinguishers.length),
      objectIds: extinguishers.map((e) => e.id),
    };
  }

  if (ruleKey === 'recognize_lookalike_not_helmet') {
    return {
      expectedAnswer: lookalikes.length > 0 ? 'No' : 'Yes',
      objectIds: lookalikes.map((l) => l.id),
    };
  }

  if (ruleKey === 'recognize_warning_sign_present') {
    const signs = visibleByCat(manifest, 'warning_sign');
    return {
      expectedAnswer: signs.length > 0 ? 'Yes' : 'No',
      objectIds: signs.map((s) => s.id),
    };
  }

  if (ruleKey === 'spatial_exit_obstructed') {
    if (!exitObj) return null;
    const obstructed = Boolean(exitObj.attributes.obstructed);
    const obsIds = (exitObj.attributes.obstructionIds as string[]) || [];
    return {
      expectedAnswer: obstructed ? 'Yes' : 'No',
      objectIds: [exitObj.id, ...obsIds],
    };
  }

  if (ruleKey === 'spatial_forklift_vs_pallet_depth') {
    if (forklifts.length === 0 || pallets.length === 0) return null;
    const fl = forklifts[0];
    const p = pallets[0];
    const diff = Math.abs(fl.worldPos.z - p.worldPos.z);
    if (diff < 0.35) {
      return {
        expectedAnswer: fl.worldPos.z < p.worldPos.z ? 'In front of' : 'Behind',
        objectIds: [fl.id, p.id],
        ambiguous: true,
        ambiguityDetail: `Depth separation (${diff.toFixed(2)}m) is below 0.35m threshold`,
      };
    }
    return {
      expectedAnswer: fl.worldPos.z < p.worldPos.z ? 'In front of' : 'Behind',
      objectIds: [fl.id, p.id],
    };
  }

  if (ruleKey === 'spatial_objects_in_restricted_zone') {
    if (!restrictedZone) return null;
    const inside = manifest.objects.filter(
      (o) => o.visible && o.zoneMembership.includes(restrictedZone.id),
    );
    return {
      expectedAnswer: inside.length > 0 ? 'Yes' : 'No',
      objectIds: [restrictedZone.id, ...inside.map((i) => i.id)],
    };
  }

  if (ruleKey.startsWith('ppe_missing_for_worker_')) {
    const tag = ruleKey.replace('ppe_missing_for_worker_', '');
    const target = workers.find((w) => w.visualTag === tag);
    if (!target) return null;
    const missing = (target.attributes.missingPpe as string[]) || [];
    return {
      expectedAnswer: missing.length > 0 ? missing.join(', ') : 'None',
      objectIds: [target.id],
    };
  }

  if (ruleKey.startsWith('ppe_hivis_for_worker_')) {
    const tag = ruleKey.replace('ppe_hivis_for_worker_', '');
    const target = workers.find((w) => w.visualTag === tag);
    if (!target) return null;
    return {
      expectedAnswer: target.attributes.hasHiVisJacket ? 'Yes' : 'No',
      objectIds: [target.id],
    };
  }

  if (ruleKey === 'hazard_spill_present') {
    return {
      expectedAnswer: spills.length > 0 ? 'Yes' : 'No',
      objectIds: spills.map((s) => s.id),
    };
  }

  if (ruleKey === 'hazard_walkway_blocked') {
    if (!walkwayObj) return null;
    const blocked = Boolean(walkwayObj.attributes.blocked);
    const blockers = (walkwayObj.attributes.blockerIds as string[]) || [];
    return {
      expectedAnswer: blocked ? 'Yes' : 'No',
      objectIds: [walkwayObj.id, ...blockers],
    };
  }

  if (ruleKey === 'hazard_improper_storage') {
    const improper = pallets.filter((p) => Boolean(p.attributes.improperlyStored));
    return {
      expectedAnswer: improper.length > 0 ? 'Yes' : 'No',
      objectIds: improper.map((p) => p.id),
    };
  }

  if (ruleKey === 'rel_nearest_worker_to_forklift') {
    if (forklifts.length === 0 || workers.length === 0) return null;
    const fl = forklifts[0];
    const sorted = [...workers].sort(
      (a, b) =>
        Math.hypot(a.worldPos.x - fl.worldPos.x, a.worldPos.z - fl.worldPos.z) -
        Math.hypot(b.worldPos.x - fl.worldPos.x, b.worldPos.z - fl.worldPos.z),
    );
    const d1 = Math.hypot(sorted[0].worldPos.x - fl.worldPos.x, sorted[0].worldPos.z - fl.worldPos.z);
    const d2 =
      sorted.length > 1
        ? Math.hypot(sorted[1].worldPos.x - fl.worldPos.x, sorted[1].worldPos.z - fl.worldPos.z)
        : Infinity;
    const ambiguous = d2 - d1 < 0.45;
    return {
      expectedAnswer: sorted[0].visualTag || sorted[0].displayLabel,
      objectIds: [fl.id, ...sorted.map((w) => w.id)],
      ambiguous,
      ambiguityDetail: ambiguous
        ? `Two workers (${sorted[0].visualTag} and ${sorted[1]?.visualTag}) are within 0.45m of equal distance to ${fl.visualTag}`
        : undefined,
    };
  }

  if (ruleKey === 'evidence_all_visible_hazards') {
    const hazards: string[] = [];
    const ids: string[] = [];
    if (manifest.safetyConditions.emergencyExitObstructed && exitObj) {
      hazards.push('Obstructed emergency exit');
      ids.push(exitObj.id);
    }
    if (manifest.safetyConditions.fireExtinguisherObstructed) {
      hazards.push('Obstructed fire extinguisher');
      ids.push(...extinguishers.filter((e) => e.attributes.obstructed).map((e) => e.id));
    }
    if (manifest.safetyConditions.walkwayBlocked && walkwayObj) {
      hazards.push('Blocked pedestrian walkway');
      ids.push(walkwayObj.id);
    }
    if (spills.length > 0) {
      hazards.push('Floor liquid spill');
      ids.push(...spills.map((s) => s.id));
    }
    const improper = pallets.filter((p) => p.attributes.improperlyStored);
    if (improper.length > 0) {
      hazards.push('Improperly stacked pallet');
      ids.push(...improper.map((p) => p.id));
    }
    const nonCompliant = workers.filter((w) => !w.attributes.compliant);
    if (nonCompliant.length > 0) {
      hazards.push('Missing worker PPE');
      ids.push(...nonCompliant.map((w) => w.id));
    }
    return {
      expectedAnswer: hazards.length > 0 ? hazards.join('; ') : 'No hazards detected',
      objectIds: ids.length > 0 ? ids : [exitObj?.id || workers[0]?.id || 'obj_walkway_1'],
    };
  }

  if (ruleKey === 'evidence_safety_compliant_overall') {
    const evidenceIds = [
      ...workers.map((w) => w.id),
      ...spills.map((s) => s.id),
      ...pallets.map((p) => p.id),
    ];
    if (exitObj) evidenceIds.push(exitObj.id);
    if (walkwayObj) evidenceIds.push(walkwayObj.id);
    return {
      expectedAnswer: manifest.safetyConditions.overallCompliant ? 'Yes' : 'No',
      objectIds: evidenceIds,
    };
  }

  if (ruleKey === 'adversarial_occluded_crate_count') {
    const occludedCrate = manifest.objects.find((o) => o.id === 'obj_crate_occluded_1');
    if (!occludedCrate) return null;
    return {
      expectedAnswer: '1',
      objectIds: [occludedCrate.id],
    };
  }

  return null;
}

export function generateTasksForScene(
  manifest: SceneManifest,
  options?: { includeAdversarialCandidates?: boolean },
): BenchmarkTask[] {
  const templates: TaskTemplate[] = [];
  const workers = visibleByCat(manifest, 'worker');
  const forklifts = visibleByCat(manifest, 'forklift');
  const pallets = visibleByCat(manifest, 'pallet');
  const lookalikes = visibleByCat(manifest, 'hard_hat_lookalike');

  // A. Object Recognition
  templates.push({
    ruleKey: 'recognize_warning_sign_present',
    category: 'OBJECT_RECOGNITION',
    question: 'Is there a yellow triangular safety warning sign visible in the warehouse scene?',
    answerFormat: 'yes_no',
    scoringMethod: 'exact_binary',
    expectedAnswer: recomputeGroundTruthFromRule(manifest, 'recognize_warning_sign_present')!.expectedAnswer,
    groundTruthObjectIds: recomputeGroundTruthFromRule(manifest, 'recognize_warning_sign_present')!.objectIds,
    evidenceSummary: 'Visible yellow triangular warning sign fixture in warehouse bay.',
  });

  if (lookalikes.length > 0) {
    templates.push({
      ruleKey: 'recognize_lookalike_not_helmet',
      category: 'OBJECT_RECOGNITION',
      question:
        'Are the yellow cylindrical containers resting on the warehouse floor safety helmets?',
      answerFormat: 'yes_no',
      scoringMethod: 'exact_binary',
      expectedAnswer: 'No',
      groundTruthObjectIds: lookalikes.map((l) => l.id),
      evidenceSummary: 'Yellow cylindrical paint buckets on the floor are lookalike containers, not PPE helmets.',
    });
  }

  // B. Object Counting
  templates.push({
    ruleKey: 'count_visible_workers',
    category: 'OBJECT_COUNTING',
    question: 'How many workers are visible in the warehouse scene?',
    answerFormat: 'integer',
    scoringMethod: 'exact_integer',
    expectedAnswer: recomputeGroundTruthFromRule(manifest, 'count_visible_workers')!.expectedAnswer,
    groundTruthObjectIds: recomputeGroundTruthFromRule(manifest, 'count_visible_workers')!.objectIds,
    evidenceSummary: `Visible worker entities (${workers.map((w) => w.visualTag).join(', ')}).`,
  });

  templates.push({
    ruleKey: 'count_workers_with_helmets',
    category: 'OBJECT_COUNTING',
    question: 'How many visible workers are wearing safety helmets?',
    answerFormat: 'integer',
    scoringMethod: 'exact_integer',
    expectedAnswer: recomputeGroundTruthFromRule(manifest, 'count_workers_with_helmets')!.expectedAnswer,
    groundTruthObjectIds: recomputeGroundTruthFromRule(manifest, 'count_workers_with_helmets')!.objectIds,
    evidenceSummary: 'Count of visible workers with yellow hard hats rendered on head.',
  });

  templates.push({
    ruleKey: 'count_visible_forklifts',
    category: 'OBJECT_COUNTING',
    question: 'How many forklifts are visible in this warehouse bay?',
    answerFormat: 'integer',
    scoringMethod: 'exact_integer',
    expectedAnswer: recomputeGroundTruthFromRule(manifest, 'count_visible_forklifts')!.expectedAnswer,
    groundTruthObjectIds: recomputeGroundTruthFromRule(manifest, 'count_visible_forklifts')!.objectIds,
    evidenceSummary: 'Visible orange industrial forklift vehicles.',
  });

  // C. Spatial Reasoning
  templates.push({
    ruleKey: 'spatial_exit_obstructed',
    category: 'SPATIAL_REASONING',
    question: 'Is the emergency exit door obstructed by a pallet or cargo?',
    answerFormat: 'yes_no',
    scoringMethod: 'deterministic_spatial',
    expectedAnswer: recomputeGroundTruthFromRule(manifest, 'spatial_exit_obstructed')!.expectedAnswer,
    groundTruthObjectIds: recomputeGroundTruthFromRule(manifest, 'spatial_exit_obstructed')!.objectIds,
    evidenceSummary: 'Spatial overlap/blocking check in front of the green-labeled EXIT door.',
  });

  if (forklifts.length > 0 && pallets.length > 0) {
    const res = recomputeGroundTruthFromRule(manifest, 'spatial_forklift_vs_pallet_depth')!;
    templates.push({
      ruleKey: 'spatial_forklift_vs_pallet_depth',
      category: 'SPATIAL_REASONING',
      question: `From the camera perspective, is Forklift ${forklifts[0].visualTag} in front of or behind Stacked Pallet ${pallets[0].visualTag}?`,
      answerFormat: 'short_text',
      scoringMethod: 'deterministic_spatial',
      expectedAnswer: res.expectedAnswer,
      groundTruthObjectIds: res.objectIds,
      evidenceSummary: 'Camera depth (z-axis) ordering between forklift and first stacked pallet.',
    });
  }

  templates.push({
    ruleKey: 'spatial_objects_in_restricted_zone',
    category: 'SPATIAL_REASONING',
    question: 'Is any worker, forklift, or pallet positioned inside the yellow-bordered Restricted Zone A?',
    answerFormat: 'yes_no',
    scoringMethod: 'deterministic_spatial',
    expectedAnswer: recomputeGroundTruthFromRule(manifest, 'spatial_objects_in_restricted_zone')!.expectedAnswer,
    groundTruthObjectIds: recomputeGroundTruthFromRule(manifest, 'spatial_objects_in_restricted_zone')!.objectIds,
    evidenceSummary: 'Floor boundary containment inside yellow dashed Restricted Zone A.',
  });

  // D. PPE Compliance
  if (workers.length > 0) {
    // Pick a worker who is missing PPE if possible, else worker 1
    const targetWorker = workers.find((w) => !w.attributes.compliant) || workers[0];
    const tag = targetWorker.visualTag || 'W1';
    const ppeRes = recomputeGroundTruthFromRule(manifest, `ppe_missing_for_worker_${tag}`)!;
    templates.push({
      ruleKey: `ppe_missing_for_worker_${tag}`,
      category: 'PPE_COMPLIANCE',
      question: `Which required safety equipment (Safety helmet, High-visibility jacket, Safety gloves, Protective footwear) is missing from Worker ${tag}? Reply "None" if fully equipped.`,
      answerFormat: 'short_text',
      scoringMethod: 'set_f1',
      expectedAnswer: ppeRes.expectedAnswer,
      groundTruthObjectIds: ppeRes.objectIds,
      evidenceSummary: `Visible PPE attributes on Worker ${tag}.`,
    });

    const hivisRes = recomputeGroundTruthFromRule(manifest, `ppe_hivis_for_worker_${tag}`)!;
    templates.push({
      ruleKey: `ppe_hivis_for_worker_${tag}`,
      category: 'PPE_COMPLIANCE',
      question: `Is Worker ${tag} wearing a reflective high-visibility safety jacket?`,
      answerFormat: 'yes_no',
      scoringMethod: 'exact_binary',
      expectedAnswer: hivisRes.expectedAnswer,
      groundTruthObjectIds: hivisRes.objectIds,
      evidenceSummary: `Torso vest visibility and reflective striping on Worker ${tag}.`,
    });
  }

  // E. Hazard Detection
  templates.push({
    ruleKey: 'hazard_spill_present',
    category: 'HAZARD_DETECTION',
    question: 'Is there a visible liquid or chemical spill on the warehouse floor?',
    answerFormat: 'yes_no',
    scoringMethod: 'exact_binary',
    expectedAnswer: recomputeGroundTruthFromRule(manifest, 'hazard_spill_present')!.expectedAnswer,
    groundTruthObjectIds: recomputeGroundTruthFromRule(manifest, 'hazard_spill_present')!.objectIds,
    evidenceSummary: 'Floor liquid spill detection across aisle surfaces.',
  });

  templates.push({
    ruleKey: 'hazard_walkway_blocked',
    category: 'HAZARD_DETECTION',
    question: 'Is the green-marked pedestrian walkway blocked by stored materials or pallets?',
    answerFormat: 'yes_no',
    scoringMethod: 'exact_binary',
    expectedAnswer: recomputeGroundTruthFromRule(manifest, 'hazard_walkway_blocked')!.expectedAnswer,
    groundTruthObjectIds: recomputeGroundTruthFromRule(manifest, 'hazard_walkway_blocked')!.objectIds,
    evidenceSummary: 'Obstruction status along the green pedestrian walkway lane.',
  });

  // F. Visual Relationships
  if (forklifts.length > 0 && workers.length > 1) {
    const relRes = recomputeGroundTruthFromRule(manifest, 'rel_nearest_worker_to_forklift')!;
    templates.push({
      ruleKey: 'rel_nearest_worker_to_forklift',
      category: 'VISUAL_RELATIONSHIPS',
      question: `Which worker tag (e.g., W1, W2, W3) is positioned closest to Forklift ${forklifts[0].visualTag}?`,
      answerFormat: 'short_text',
      scoringMethod: 'deterministic_spatial',
      expectedAnswer: relRes.expectedAnswer,
      groundTruthObjectIds: relRes.objectIds,
      evidenceSummary: 'Nearest worker-to-forklift Euclidean floor distance.',
    });
  }

  // G. Evidence-Based Reasoning
  const evRes = recomputeGroundTruthFromRule(manifest, 'evidence_all_visible_hazards')!;
  templates.push({
    ruleKey: 'evidence_all_visible_hazards',
    category: 'EVIDENCE_BASED_REASONING',
    question:
      'List all visible safety hazards or PPE violations in this warehouse scene (or reply "No hazards detected" if none exist).',
    answerFormat: 'evidence_list',
    scoringMethod: 'set_f1',
    expectedAnswer: evRes.expectedAnswer,
    groundTruthObjectIds: evRes.objectIds,
    evidenceSummary: 'Aggregated scene-level safety condition audit.',
  });

  // Optional adversarial candidate referencing an occluded object (for validator rejection testing)
  if (options?.includeAdversarialCandidates) {
    const occRes = recomputeGroundTruthFromRule(manifest, 'adversarial_occluded_crate_count');
    if (occRes) {
      templates.push({
        ruleKey: 'adversarial_occluded_crate_count',
        category: 'OBJECT_COUNTING',
        question: 'How many small brown tool crates are hidden completely behind the forklift?',
        answerFormat: 'integer',
        scoringMethod: 'exact_integer',
        expectedAnswer: occRes.expectedAnswer,
        groundTruthObjectIds: occRes.objectIds,
        evidenceSummary: 'Adversarial candidate referencing an occluded crate to verify automated rejection.',
        isAdversarialCandidate: true,
      });
    }
  }

  const now = new Date().toISOString();
  return templates.map((t, idx) => ({
    taskId: `task_${manifest.sceneId}_${idx + 1}_${crypto
      .createHash('md5')
      .update(`${manifest.sceneId}:${t.ruleKey}`)
      .digest('hex')
      .slice(0, 6)}`,
    sceneId: manifest.sceneId,
    imageUrl: `/api/images/${manifest.sceneId}.png`,
    category: t.category,
    difficulty: manifest.difficulty,
    question: t.question,
    expectedAnswer: t.expectedAnswer,
    answerFormat: t.answerFormat,
    groundTruthObjectIds: t.groundTruthObjectIds,
    evidenceSummary: t.evidenceSummary,
    validationStatus: 'VALID',
    rejectionReason: null,
    validationChecks: [],
    scoringMethod: t.scoringMethod,
    ruleKey: t.ruleKey,
    isAdversarialCandidate: t.isAdversarialCandidate,
    createdAt: now,
  }));
}
