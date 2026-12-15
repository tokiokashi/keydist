import { resolveKeyId } from '#input/shapes/geometry.ts';
import {
  applyActionRealizationPolicy,
  commitStrokeRulesEmpty,
  commitStrokeRulesOf,
  DEFAULT_ACTION_REALIZATION_POLICY,
  DEFAULT_TRIGGER_REALIZATION_POLICY,
  faceStrokeOf,
  mayNeedCommitStroke,
  realizeTriggerActions,
  type ActionRealizationPolicy,
  type BaseActionRealization,
  type CanonicalInputMap,
  type CommitStrokeRules,
  type InputAlternative,
  type InputContextRequirement,
  type PhysicalKeyId,
  type RealizedSemanticAction,
  type SemanticInput,
  type TriggerHoldState,
  type TriggerRealizationPolicy,
} from '#input/semantics/index.ts';

export interface PhysicalKeyEvent {
  readonly type: 'down' | 'up';
  readonly key: PhysicalKeyId;
}

export interface TypingInputEngineOptions {
  readonly triggerRealizationPolicy?: TriggerRealizationPolicy;
  readonly actionRealizationPolicy?: ActionRealizationPolicy;
  readonly contextSatisfied?: (requirements: readonly InputContextRequirement[]) => boolean;
  /**
   * 確定の打鍵（仕様 §4.7）を打つキー。配列が確定の打鍵が要る継ぎ目を持つ時だけ、
   * 直前の入力が継ぎ目になりうる形の間にこのキーを押すと、そこまでの入力を確定して次の入力を新しく始める。
   * 確定の打鍵は文字を出さない。指定しなければ、確定の打鍵を扱わない。
   */
  readonly commitKey?: PhysicalKeyId;
}

export interface RecognizedTypingInput {
  readonly output: string;
  readonly alternative: InputAlternative;
  readonly actions: readonly RealizedSemanticAction[];
  /**
   * このrecognitionが直前に確定済みの文字列を包含するmulti-step pathなら、
   * UIはこのsuffixを削除してからoutputを挿入する。
   */
  readonly replacePreviousText?: string;
}

export interface TypingInputResult {
  readonly recognized: readonly RecognizedTypingInput[];
  readonly pressedKeys: readonly PhysicalKeyId[];
  /**
   * 現在のrecognition windowに残っているphysical key。
   * prefix release後やhold seedも含み、presentationがactive modifier stateを表示するために使える。
   */
  readonly recognitionKeys: readonly PhysicalKeyId[];
}

interface Candidate {
  readonly output: string;
  readonly alternative: InputAlternative;
  readonly operationSignatures: readonly string[];
  readonly order: number;
}

interface StepCandidate {
  readonly candidate: Candidate;
  readonly stepIndex: number;
  readonly input: SemanticInput;
  readonly realization: BaseActionRealization;
  readonly signature: string;
  readonly continuation: boolean;
}

interface RecognitionSegment {
  readonly operationSignatures: readonly string[];
  readonly visibleOutput: string;
  readonly actions: readonly RealizedSemanticAction[];
  readonly holdStateBefore?: TriggerHoldState;
  readonly holdStateAfter?: TriggerHoldState;
}

interface MultiStepMatch {
  readonly candidate: Candidate;
  readonly previousSegments: readonly RecognitionSegment[];
}

interface ReplayWindowKey {
  readonly key: PhysicalKeyId;
  readonly released: boolean;
  readonly order: number;
}

const canonicalKeys = (keys: readonly PhysicalKeyId[]): PhysicalKeyId[] => [...new Set(keys.map(resolveKeyId))];

const sortedCanonicalKeys = (keys: readonly PhysicalKeyId[]): PhysicalKeyId[] => canonicalKeys(keys).sort();

const keySet = (keys: readonly PhysicalKeyId[]): ReadonlySet<PhysicalKeyId> => new Set(canonicalKeys(keys));

const isSubset = (subset: ReadonlySet<PhysicalKeyId>, superset: ReadonlySet<PhysicalKeyId>): boolean => [...subset].every((key) => superset.has(key));

const isStrictSubset = (subset: ReadonlySet<PhysicalKeyId>, superset: ReadonlySet<PhysicalKeyId>): boolean =>
  subset.size < superset.size && isSubset(subset, superset);

const requirementSignature = (input: SemanticInput): string =>
  input.requirements
    .map((requirement) => {
      if (requirement.kind === 'overlap') {
        return `overlap:${sortedCanonicalKeys(requirement.keys).join('\u0000')}`;
      }
      return `order:${sortedCanonicalKeys(requirement.before).join('\u0000')}>${sortedCanonicalKeys(requirement.after).join('\u0000')}`;
    })
    .sort()
    .join('\u0001');

/**
 * physical recognizerで区別できるoperation identity。
 * output/classification/capabilityは発火条件ではないためidentityへ含めず、
 * multi-step pathの選択はInputAlternative側で行う。
 */
const operationSignature = (input: SemanticInput): string =>
  [sortedCanonicalKeys(input.physicalKeys).join('\u0000'), requirementSignature(input)].join('\u0002');

const sameStrings = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((value, index) => value === right[index]);

/**
 * Input Converter向けframework-independent入力engine。
 *
 * physical eventから1 SemanticInput相当のoperationを認識し、その履歴を
 * InputAlternative.semanticInputs列へ照合する。multi-step pathが後から成立した場合は
 * 既に確定済みのcomponent outputをreplacePreviousTextで置換するため、
 * 単打の即時出力を遅延させずcomposed outputを扱える。
 */
export class TypingInputEngine {
  readonly #candidates: readonly Candidate[];
  readonly #knownPhysicalKeys = new Set<PhysicalKeyId>();
  readonly #maxSequenceLength: number;
  readonly #triggerPolicy: TriggerRealizationPolicy;
  readonly #actionPolicy: ActionRealizationPolicy;
  readonly #contextSatisfied: (requirements: readonly InputContextRequirement[]) => boolean;
  readonly #commitKey: PhysicalKeyId | undefined;
  /**
   * 全ての入力が、他のキーとの同時押しや順序の条件を持たない1キーの打鍵だけでできている配列か。
   * そうでない配列は、順次打鍵の1打目のキーが単独でも別の入力に使われ、打ちかけの打鍵が黙って消えると原因を追えなくなるので、取り消しを当てない。
   */
  readonly #allStepsAreSingleKeys: boolean;
  readonly #commitRules: CommitStrokeRules;

  readonly #pressed = new Set<PhysicalKeyId>();
  readonly #windowKeys = new Set<PhysicalKeyId>();
  readonly #releasedWindowKeys = new Set<PhysicalKeyId>();
  readonly #pressOrder = new Map<PhysicalKeyId, number>();
  readonly #seededHoldKeys = new Set<PhysicalKeyId>();
  /**
   * holdが続いている間に押され、どのstepにも成立し得ないためwindowへ入れなかったkey。
   * holdが終わった時にwindowへ戻す。
   */
  readonly #shadowKeys = new Map<PhysicalKeyId, { readonly order: number; released: boolean }>();
  readonly #segments: RecognitionSegment[] = [];

  /** 直前に認識した入力の打鍵。確定の打鍵が要る継ぎ目かの判定に使う。履歴の長さを問わず持つ（`#segments` は1打だけの配列では空になる）。 */
  #lastActions: readonly RealizedSemanticAction[] | undefined;
  #nextOrder = 1;
  #pending: StepCandidate | undefined;
  #holdState: TriggerHoldState | undefined;

  constructor(canonicalInputs: CanonicalInputMap, options: TypingInputEngineOptions = {}) {
    const candidates: Candidate[] = [];
    let order = 0;
    for (const [output, alternatives] of canonicalInputs) {
      for (const alternative of alternatives) {
        if (alternative.semanticInputs.length === 0) continue;
        for (const input of alternative.semanticInputs) {
          for (const rawKey of input.physicalKeys) {
            this.#knownPhysicalKeys.add(resolveKeyId(rawKey));
          }
        }
        if (alternative.semanticInputs.length !== alternative.baseRealizations.length) {
          throw new Error('InputAlternativeのSemanticInput列とBaseActionRealization列の長さが一致しない');
        }
        candidates.push({
          output,
          alternative,
          operationSignatures: alternative.semanticInputs.map(operationSignature),
          order,
        });
        order += 1;
      }
    }
    this.#candidates = candidates;
    this.#allStepsAreSingleKeys = candidates.every((candidate) =>
      candidate.alternative.semanticInputs.every((input) => input.physicalKeys.length === 1 && input.requirements.length === 0),
    );
    this.#maxSequenceLength = Math.max(1, ...candidates.map((candidate) => candidate.operationSignatures.length));
    this.#triggerPolicy = options.triggerRealizationPolicy ?? DEFAULT_TRIGGER_REALIZATION_POLICY;
    this.#actionPolicy = options.actionRealizationPolicy ?? DEFAULT_ACTION_REALIZATION_POLICY;
    this.#contextSatisfied = options.contextSatisfied ?? ((requirements) => requirements.length === 0);
    this.#commitRules = commitStrokeRulesOf(canonicalInputs);
    this.#commitKey = options.commitKey !== undefined && !commitStrokeRulesEmpty(this.#commitRules) ? resolveKeyId(options.commitKey) : undefined;
  }

  handle(event: PhysicalKeyEvent): TypingInputResult {
    const key = resolveKeyId(event.key);
    const recognized: RecognizedTypingInput[] = [];

    if (event.type === 'up') {
      this.#pressed.delete(key);
      if (this.#windowKeys.has(key)) this.#releasedWindowKeys.add(key);
      const shadow = this.#shadowKeys.get(key);
      if (shadow !== undefined) shadow.released = true;
      if (this.#seededHoldKeys.has(key)) {
        this.#seededHoldKeys.delete(key);
        this.#windowKeys.delete(key);
        this.#releasedWindowKeys.delete(key);
        this.#pressOrder.delete(key);
        this.#holdState = undefined;
        this.#restoreShadowKeys();
      }

      if (this.#pending?.input.physicalKeys.map(resolveKeyId).includes(key) && !this.#hasPotentialExtension(this.#pending)) {
        recognized.push(...this.#commitStep(this.#pending));
      }

      return this.#result(recognized);
    }

    if (this.#pressed.has(key)) return this.#result(recognized);

    if (this.#pending !== undefined && !this.#canExtendPendingWith(key)) {
      recognized.push(...this.#commitStep(this.#pending));
    }

    if (key === this.#commitKey && this.#pending === undefined && this.#atCommitSeam()) {
      // 確定の打鍵は文字を出さない。そこまでの入力を履歴から外し、次の入力を1つの面として読まない状態で始める。
      this.#pressed.add(key);
      this.#holdState = undefined;
      this.#shadowKeys.clear();
      this.#segments.length = 0;
      this.#lastActions = undefined;
      this.#resetRecognitionWindow();
      return this.#result(recognized, [key]);
    }

    this.#pressed.add(key);

    if (!this.#knownPhysicalKeys.has(key)) {
      // 単純な順次打鍵だけの配列では、表に無いキーで打ちかけの入力を捨てる。T-Codeの入力環境tcも、表のキーでない打鍵で打ちかけの入力を捨てる。
      if (this.#allStepsAreSingleKeys) this.#segments.length = 0;
      this.#lastActions = undefined;
      this.#shadowKeys.clear();
      this.#resetRecognitionWindow();
      return this.#result(recognized);
    }

    this.#windowKeys.add(key);
    this.#releasedWindowKeys.delete(key);
    this.#pressOrder.set(key, this.#nextOrder);
    this.#nextOrder += 1;

    const match = this.#bestMatch();
    if (match !== undefined) {
      if (this.#hasPotentialExtension(match)) this.#pending = match;
      else recognized.push(...this.#commitStep(match));
    } else if (this.#isDeadUnderHold(key)) {
      // 保持中のkeyと組んで成立するstepが無いkeyをwindowへ残すと、
      // 以後に押すkeyの照合が全部失敗して出力が欠ける。
      this.#windowKeys.delete(key);
      this.#pressOrder.delete(key);
      this.#shadowKeys.set(key, { order: this.#nextOrder - 1, released: false });
    }

    return this.#result(recognized);
  }

  flush(): TypingInputResult {
    const recognized = this.#pending === undefined ? [] : this.#commitStep(this.#pending);
    this.#segments.length = 0;
    this.#lastActions = undefined;
    return this.#result(recognized);
  }

  reset(): void {
    this.#pressed.clear();
    this.#windowKeys.clear();
    this.#releasedWindowKeys.clear();
    this.#pressOrder.clear();
    this.#seededHoldKeys.clear();
    this.#shadowKeys.clear();
    this.#segments.length = 0;
    this.#lastActions = undefined;
    this.#nextOrder = 1;
    this.#pending = undefined;
    this.#holdState = undefined;
  }

  #isDeadUnderHold(key: PhysicalKeyId): boolean {
    if (this.#seededHoldKeys.size === 0 || this.#seededHoldKeys.has(key)) return false;
    return !this.#activeStepCandidates().some((step) => this.#stepCanStillMatch(step));
  }

  /**
   * holdが終わった時点でまだ押されているkeyは、そこから通常のwindowで照合する。
   * 離し済みのkeyは、単打として出力できるものだけ戻す。
   */
  #restoreShadowKeys(): void {
    const entries = [...this.#shadowKeys].sort((left, right) => left[1].order - right[1].order);
    this.#shadowKeys.clear();
    for (const [key, entry] of entries) {
      if (entry.released && !this.#hasStandaloneInput(key)) continue;
      this.#windowKeys.add(key);
      if (entry.released) this.#releasedWindowKeys.add(key);
      this.#pressOrder.set(key, this.#nextOrder);
      this.#nextOrder += 1;
    }
  }

  #result(recognized: readonly RecognizedTypingInput[], extraRecognitionKeys: readonly PhysicalKeyId[] = []): TypingInputResult {
    return {
      recognized,
      pressedKeys: [...this.#pressed],
      recognitionKeys: [...this.#windowKeys, ...extraRecognitionKeys],
    };
  }

  /** 直前に認識した入力が、続く入力によっては確定の打鍵が要る形か（仕様 §4.7）。 */
  #atCommitSeam(): boolean {
    if (this.#lastActions === undefined) return false;
    return mayNeedCommitStroke(
      this.#commitRules,
      this.#lastActions.map((action) => faceStrokeOf(action.keys)),
    );
  }

  #eligible(candidate: Candidate): boolean {
    return this.#contextSatisfied(candidate.alternative.contextRequirements);
  }

  #segmentsMatchingSignatures(signatures: readonly string[]): readonly RecognitionSegment[] | undefined {
    if (signatures.length === 0) return [];

    const selected: RecognitionSegment[] = [];
    let remaining = signatures.length;
    for (let index = this.#segments.length - 1; index >= 0 && remaining > 0; index -= 1) {
      const segment = this.#segments[index];
      if (segment.operationSignatures.length > remaining) return undefined;
      selected.unshift(segment);
      remaining -= segment.operationSignatures.length;
    }
    if (remaining !== 0) return undefined;

    const flattened = selected.flatMap((segment) => segment.operationSignatures);
    return sameStrings(flattened, signatures) ? selected : undefined;
  }

  #continuationIndex(candidate: Candidate): number | undefined {
    for (let length = candidate.operationSignatures.length - 1; length >= 1; length -= 1) {
      const prefix = candidate.operationSignatures.slice(0, length);
      if (this.#segmentsMatchingSignatures(prefix) !== undefined) return length;
    }
    return undefined;
  }

  #activeStepCandidates(): StepCandidate[] {
    const steps: StepCandidate[] = [];

    for (const candidate of this.#candidates) {
      if (!this.#eligible(candidate)) continue;

      const continuationIndex = this.#continuationIndex(candidate);
      if (continuationIndex !== undefined) {
        steps.push({
          candidate,
          stepIndex: continuationIndex,
          input: candidate.alternative.semanticInputs[continuationIndex],
          realization: candidate.alternative.baseRealizations[continuationIndex],
          signature: candidate.operationSignatures[continuationIndex],
          continuation: true,
        });
      }

      steps.push({
        candidate,
        stepIndex: 0,
        input: candidate.alternative.semanticInputs[0],
        realization: candidate.alternative.baseRealizations[0],
        signature: candidate.operationSignatures[0],
        continuation: false,
      });
    }

    return steps;
  }

  #activeWindowPressed(): ReadonlySet<PhysicalKeyId> {
    return new Set([...this.#pressed].filter((key) => this.#windowKeys.has(key)));
  }

  #stepMatches(step: StepCandidate): boolean {
    const physical = keySet(step.input.physicalKeys);
    if (!isSubset(physical, this.#windowKeys)) return false;
    if (!isSubset(this.#activeWindowPressed(), physical)) return false;

    return step.input.requirements.every((requirement) => {
      if (requirement.kind === 'overlap') {
        return canonicalKeys(requirement.keys).every((key) => this.#pressed.has(key));
      }

      const before = canonicalKeys(requirement.before).map((key) => this.#pressOrder.get(key));
      const after = canonicalKeys(requirement.after).map((key) => this.#pressOrder.get(key));
      if (before.some((value) => value === undefined) || after.some((value) => value === undefined)) {
        return false;
      }

      return Math.max(...(before as number[])) < Math.min(...(after as number[]));
    });
  }

  #bestMatch(): StepCandidate | undefined {
    return this.#activeStepCandidates()
      .filter((step) => this.#stepMatches(step))
      .sort(
        (left, right) =>
          right.input.physicalKeys.length - left.input.physicalKeys.length ||
          Number(right.continuation) - Number(left.continuation) ||
          left.candidate.order - right.candidate.order,
      )[0];
  }

  #stepCanStillMatch(step: StepCandidate, nextKey?: PhysicalKeyId): boolean {
    const physical = keySet(step.input.physicalKeys);
    if (!isSubset(this.#windowKeys, physical)) return false;
    if (nextKey !== undefined && !physical.has(nextKey)) return false;

    const active = new Set(this.#activeWindowPressed());
    const order = new Map(this.#pressOrder);
    if (nextKey !== undefined) {
      // 同じwindowに既にあるkeyの打ち直しは、同じoperationの続きにならない。
      // 順序の記録を上書きして延長扱いにすると、前に押したkeyの出力が欠ける。
      if (this.#windowKeys.has(nextKey)) return false;
      active.add(nextKey);
      order.set(nextKey, this.#nextOrder);
    }
    if (!isSubset(active, physical)) return false;

    return step.input.requirements.every((requirement) => {
      if (requirement.kind === 'overlap') {
        return canonicalKeys(requirement.keys).every((key) => !this.#releasedWindowKeys.has(key));
      }

      const before = canonicalKeys(requirement.before).map((key) => order.get(key));
      const after = canonicalKeys(requirement.after).map((key) => order.get(key));
      const knownBefore = before.filter((value): value is number => value !== undefined);
      const knownAfter = after.filter((value): value is number => value !== undefined);

      if (knownAfter.length > 0 && knownBefore.length !== before.length) return false;
      if (knownBefore.length === 0 || knownAfter.length === 0) return true;
      return Math.max(...knownBefore) < Math.min(...knownAfter);
    });
  }

  #hasPotentialExtension(step: StepCandidate): boolean {
    const current = keySet(step.input.physicalKeys);
    return this.#activeStepCandidates().some((other) => {
      if (other === step) return false;
      return isStrictSubset(current, keySet(other.input.physicalKeys)) && this.#stepCanStillMatch(other);
    });
  }

  #canExtendPendingWith(key: PhysicalKeyId): boolean {
    if (this.#pending === undefined) return false;
    const pendingKeys = keySet(this.#pending.input.physicalKeys);
    return this.#activeStepCandidates().some((step) => {
      const candidateKeys = keySet(step.input.physicalKeys);
      return isStrictSubset(pendingKeys, candidateKeys) && candidateKeys.has(key) && this.#stepCanStillMatch(step, key);
    });
  }

  #singleStepCandidate(signature: string): Candidate | undefined {
    return this.#candidates
      .filter((candidate) => this.#eligible(candidate) && candidate.operationSignatures.length === 1 && candidate.operationSignatures[0] === signature)
      .sort((left, right) => left.order - right.order)[0];
  }

  #completedMultiStepMatch(signature: string): MultiStepMatch | undefined {
    const matches: MultiStepMatch[] = [];

    for (const candidate of this.#candidates) {
      if (!this.#eligible(candidate)) continue;
      if (candidate.operationSignatures.length <= 1) continue;
      if (candidate.operationSignatures.at(-1) !== signature) continue;

      const previousSignatures = candidate.operationSignatures.slice(0, -1);
      const previousSegments = this.#segmentsMatchingSignatures(previousSignatures);
      if (previousSegments === undefined) continue;
      matches.push({ candidate, previousSegments });
    }

    return matches.sort(
      (left, right) =>
        right.candidate.operationSignatures.length - left.candidate.operationSignatures.length || left.candidate.order - right.candidate.order,
    )[0];
  }

  /**
   * 文字をまだ出していない打鍵（打ちかけの入力）に、今の打鍵を続けても、どの入力にも続かない時の、打ちかけの打鍵の数。
   * 打ちかけの入力が無い時と、今の打鍵が何かの入力に続く時と、配列が単純な順次打鍵だけでできていない時は `undefined`。
   */
  #unassignedContinuation(signature: string): number | undefined {
    if (!this.#allStepsAreSingleKeys) return undefined;
    let count = 0;
    while (count < this.#segments.length) {
      const segment = this.#segments[this.#segments.length - 1 - count];
      if (segment.visibleOutput !== '' || segment.operationSignatures.length !== 1) break;
      count += 1;
    }
    if (count === 0) return undefined;

    const signatures = this.#segments.slice(this.#segments.length - count).map((segment) => segment.operationSignatures[0]);
    let pendingLength = 0;
    for (let length = 1; length <= count; length += 1) {
      const tail = [...signatures.slice(count - length), signature];
      const isProperPrefix = (path: readonly string[], size: number) => size < path.length && sameStrings(path.slice(0, size), tail.slice(0, size));
      for (const candidate of this.#candidates) {
        if (!this.#eligible(candidate)) continue;
        if (isProperPrefix(candidate.operationSignatures, length + 1)) return undefined;
        if (isProperPrefix(candidate.operationSignatures, length)) pendingLength = length;
      }
    }
    return pendingLength > 0 ? pendingLength : undefined;
  }

  #hasStandaloneInput(key: PhysicalKeyId): boolean {
    return this.#candidates.some((candidate) => {
      if (!this.#eligible(candidate)) return false;
      if (candidate.operationSignatures.length !== 1 || candidate.alternative.semanticInputs.length !== 1) return false;
      const keys = canonicalKeys(candidate.alternative.semanticInputs[0].physicalKeys);
      return keys.length === 1 && keys[0] === key;
    });
  }

  #unconsumedWindowKeys(consumedKeys: readonly PhysicalKeyId[]): ReplayWindowKey[] {
    const consumed = keySet(consumedKeys);
    return [...this.#windowKeys]
      .filter((key) => {
        if (consumed.has(key) || this.#seededHoldKeys.has(key)) return false;
        return !this.#releasedWindowKeys.has(key) || this.#hasStandaloneInput(key);
      })
      .map((key) => ({
        key,
        released: this.#releasedWindowKeys.has(key),
        order: this.#pressOrder.get(key) ?? Number.MAX_SAFE_INTEGER,
      }))
      .sort((left, right) => left.order - right.order);
  }

  /**
   * longest-match待ちのcandidate確定時に同じwindowへ入っていた未消費keyを、
   * 元のpress順で新しいrecognition windowへ戻す。
   *
   * overlap量そのものは推定し直さない。release済みkeyはdown相当の評価後に
   * released状態へ戻すことで、未定義の重なりを単打として失わず、
   * prefix等のrelease後も有効なorder semanticはそのまま延長できる。
   */
  #replayUnconsumedWindowKeys(keys: readonly ReplayWindowKey[], settle = false): RecognizedTypingInput[] {
    const recognized: RecognizedTypingInput[] = [];

    for (const replay of keys) {
      if (this.#pending !== undefined && !this.#canExtendPendingWith(replay.key)) {
        recognized.push(...this.#commitStep(this.#pending));
      }

      this.#windowKeys.add(replay.key);
      this.#releasedWindowKeys.delete(replay.key);
      this.#pressOrder.set(replay.key, this.#nextOrder);
      this.#nextOrder += 1;

      const match = this.#bestMatch();
      if (match !== undefined) {
        if (this.#hasPotentialExtension(match)) this.#pending = match;
        else recognized.push(...this.#commitStep(match));
      }
      // settleは、後続のkeyで延長できないと分かっている打鍵を延長待ちにせず確定する。
      if (settle && this.#pending !== undefined) recognized.push(...this.#commitStep(this.#pending));

      if (!replay.released || !this.#windowKeys.has(replay.key)) continue;

      this.#releasedWindowKeys.add(replay.key);
      if (this.#pending?.input.physicalKeys.map(resolveKeyId).includes(replay.key) && !this.#hasPotentialExtension(this.#pending)) {
        recognized.push(...this.#commitStep(this.#pending));
      }
    }

    return recognized;
  }

  #realize(
    realizations: readonly BaseActionRealization[],
    previous: TriggerHoldState | undefined,
  ): {
    readonly actions: readonly RealizedSemanticAction[];
    readonly holdState?: TriggerHoldState;
  } {
    const realized = realizeTriggerActions(realizations, this.#triggerPolicy, previous);
    return {
      actions: applyActionRealizationPolicy(realized.actions, this.#actionPolicy),
      ...(realized.holdState === undefined ? {} : { holdState: realized.holdState }),
    };
  }

  /**
   * 確定するstepより前に押され、まだ出力されていないkeyを、stepより先に確定する。
   * 前置keyのような先に押したkeyを後回しにすると、出力の順が入れ替わる。
   * 戻り値は先に確定した出力で、windowにはstep以降のkeyだけが残る。
   */
  #settleEarlierKeys(step: StepCandidate): RecognizedTypingInput[] {
    const stepOrder = Math.min(...canonicalKeys(step.input.physicalKeys).map((key) => this.#pressOrder.get(key) ?? 0));
    const earlier = this.#unconsumedWindowKeys(step.input.physicalKeys).filter((entry) => entry.order < stepOrder);
    if (earlier.length === 0) return [];

    const earlierKeys = new Set(earlier.map((entry) => entry.key));
    const remaining = [...this.#windowKeys]
      .filter((key) => !earlierKeys.has(key))
      .map((key) => ({
        key,
        released: this.#releasedWindowKeys.has(key),
        order: this.#pressOrder.get(key),
      }));
    const nextOrder = this.#nextOrder;

    this.#pending = undefined;
    this.#resetRecognitionWindow();
    const recognized = this.#replayUnconsumedWindowKeys(earlier, true);

    for (const entry of remaining) {
      this.#windowKeys.add(entry.key);
      if (entry.released) this.#releasedWindowKeys.add(entry.key);
      if (entry.order !== undefined) this.#pressOrder.set(entry.key, entry.order);
    }
    this.#nextOrder = Math.max(this.#nextOrder, nextOrder);
    return recognized;
  }

  #commitStep(step: StepCandidate): RecognizedTypingInput[] {
    const settled = this.#settleEarlierKeys(step);
    if (settled.length > 0) return [...settled, ...this.#commitStep(step)];
    const unconsumedWindowKeys = this.#unconsumedWindowKeys(step.input.physicalKeys);
    const holdStateBefore = this.#holdState;
    const provisional = this.#realize([step.realization], holdStateBefore);
    this.#holdState = provisional.holdState;
    this.#pending = undefined;

    const multiStep = this.#completedMultiStepMatch(step.signature);
    if (multiStep !== undefined) {
      const previousSegments = [...multiStep.previousSegments];
      const sequenceHoldStateBefore = previousSegments.length > 0 ? previousSegments[0].holdStateBefore : holdStateBefore;
      const actions = [...previousSegments.flatMap((segment) => segment.actions), ...provisional.actions];

      if (previousSegments.length > 0) {
        this.#segments.splice(this.#segments.length - previousSegments.length, previousSegments.length);
      }

      this.#lastActions = actions;
      const replacePreviousText = previousSegments.map((segment) => segment.visibleOutput).join('');
      this.#segments.push({
        operationSignatures: multiStep.candidate.operationSignatures,
        visibleOutput: multiStep.candidate.output,
        actions,
        ...(sequenceHoldStateBefore === undefined ? {} : { holdStateBefore: sequenceHoldStateBefore }),
        ...(provisional.holdState === undefined ? {} : { holdStateAfter: provisional.holdState }),
      });
      this.#trimSegments();
      this.#resetRecognitionWindow();

      return [
        {
          output: multiStep.candidate.output,
          alternative: multiStep.candidate.alternative,
          actions,
          ...(replacePreviousText.length === 0 ? {} : { replacePreviousText }),
        },
        ...this.#replayUnconsumedWindowKeys(unconsumedWindowKeys),
      ];
    }

    const unassigned = this.#unassignedContinuation(step.signature);
    if (unassigned !== undefined) {
      // 割り当ての無い組は、打ちかけの入力も今の打鍵も文字を出さず、どちらも次の入力に使わない。T-Codeの入力環境tcも、割り当ての無い組で入力を打ち切る。
      this.#segments.splice(this.#segments.length - unassigned, unassigned);
      this.#lastActions = undefined;
      this.#resetRecognitionWindow();
      return this.#replayUnconsumedWindowKeys(unconsumedWindowKeys);
    }

    const direct = this.#singleStepCandidate(step.signature);
    if (direct !== undefined) {
      const realized = this.#realize(direct.alternative.baseRealizations, holdStateBefore);
      this.#holdState = realized.holdState;
      this.#lastActions = realized.actions;
      this.#segments.push({
        operationSignatures: direct.operationSignatures,
        visibleOutput: direct.output,
        actions: realized.actions,
        ...(holdStateBefore === undefined ? {} : { holdStateBefore }),
        ...(realized.holdState === undefined ? {} : { holdStateAfter: realized.holdState }),
      });
      this.#trimSegments();
      this.#resetRecognitionWindow();

      return [
        {
          output: direct.output,
          alternative: direct.alternative,
          actions: realized.actions,
        },
        ...this.#replayUnconsumedWindowKeys(unconsumedWindowKeys),
      ];
    }

    this.#lastActions = provisional.actions;
    this.#segments.push({
      operationSignatures: [step.signature],
      visibleOutput: '',
      actions: provisional.actions,
      ...(holdStateBefore === undefined ? {} : { holdStateBefore }),
      ...(provisional.holdState === undefined ? {} : { holdStateAfter: provisional.holdState }),
    });
    this.#trimSegments();
    this.#resetRecognitionWindow();
    return this.#replayUnconsumedWindowKeys(unconsumedWindowKeys);
  }

  #trimSegments(): void {
    const maxHistoryOperations = this.#maxSequenceLength - 1;
    if (maxHistoryOperations <= 0) {
      this.#segments.length = 0;
      return;
    }

    const operationCount = () => this.#segments.reduce((total, segment) => total + segment.operationSignatures.length, 0);
    while (this.#segments.length > 0 && operationCount() > maxHistoryOperations) {
      this.#segments.shift();
    }
  }

  #resetRecognitionWindow(): void {
    this.#windowKeys.clear();
    this.#releasedWindowKeys.clear();
    this.#pressOrder.clear();
    this.#seededHoldKeys.clear();
    this.#nextOrder = 1;

    const holdKeys = this.#holdState?.keys.map(resolveKeyId) ?? [];
    if (holdKeys.length === 0 || holdKeys.some((key) => !this.#pressed.has(key))) {
      this.#holdState = undefined;
      this.#restoreShadowKeys();
      return;
    }

    for (const key of holdKeys) {
      this.#windowKeys.add(key);
      this.#pressOrder.set(key, 0);
      this.#seededHoldKeys.add(key);
    }
  }
}
