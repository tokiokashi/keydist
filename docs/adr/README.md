# 設計判断の記録（ADR）

設計判断を1判断1ファイルで残し、判断の理由と置き換えを後から追えるようにする。
今の定義は `spec/` と `docs/architecture.md` が正で、決めた経緯・却下した案・以前の姿はここに書く。

## ファイル名と番号

- ファイル名は `NNNN-<短い説明>.md`。`NNNN` は4桁の連番で、書いた順に振る。欠番を詰めず、番号を使い回さない
- 見出しは `# ADR-NNNN: <判断を言い切った題>`

## 各ファイルが持つ項目

見出しの直下に、番号・日付・状態を箇条書きで置く。その後に次の4節を、この順で置く。

| 項目 | 書くこと |
|---|---|
| 番号 | `ADR-NNNN` |
| 日付 | 判断が入ったコミットかPRの日付。履歴から読めない時は、読めない旨と、読める最初の日付を書く |
| 状態 | `提案` / `採用` / `置き換え済み（→ ADR-NNNN）` のどれか |
| 背景 | 判断が要った状況と、その時点で分かっていた事実 |
| 決定 | 何を決めたか。今の定義への参照（`spec/` の節・`docs/architecture.md` の節・コード）を添える |
| 却下した案 | 採らなかった案と、却下の理由。読み取れる範囲だけを書く。読み取れない時は、その旨を書く |
| 結果 | 決定の後に分かったこと・守るために置いた検査・残る制約 |

- 理由が読み取れない判断は、読み取れた範囲だけを書き、推測で補わない
- 数値を書く時は、条件と、実行して得た値だけを書く
- 判断に関わったissue・PRの番号は、背景か結果に書いてよい（コードコメントと `spec/` には書かない）

## 日付

このリポジトリの最初のコミット（2026-10-06）は、旧リポジトリの履歴を持たずに取り込んだ一括の追加である。それより前に決まった判断は、決めた日も当時の議論も読めない。日付欄には取り込みの日を書き、背景と却下した案は、コード・`docs/architecture.md`・`spec/` に書かれた内容だけにする。

## 判断を覆す時

- 新しいADRを書き、古いADRの状態を `置き換え済み（→ ADR-NNNN）` に直す。古いADRの本文は直さない
- 判断の一部だけを絞る・足す時は、古いADRの状態を `採用` のままにし、新しいADRの背景に古いADRの番号を書く
- 今の定義が変わる時は、`spec/` か `docs/architecture.md` を直す。経緯をそちらへ書き足さない

## 一覧

| 番号 | 判断 | 状態 |
|---|---|---|
| [0001](0001-setup-as-unit-of-computation.md) | 計算の単位をSetupにする | 採用 |
| [0002](0002-trace-as-product.md) | 生成物をTraceと呼び、段を分けて持つ | 採用 |
| [0003](0003-three-kinds-of-settings.md) | 条件をポリシー・解釈・解析設定の3種類に分ける | 採用 |
| [0004](0004-single-reader-settings-in-analyzer-options.md) | 今1つのAnalyzerだけが読む項目は解析設定に置く | 採用 |
| [0005](0005-input-method-derived-without-mode.md) | modeを廃止し、打ち方をテキストの言語と配列の種類から導く | 採用 |
| [0006](0006-analyzer-as-unit-of-feature.md) | 機能の単位をAnalyzerと呼ぶ | 採用 |
| [0007](0007-directories-by-pipeline-stage.md) | ディレクトリを流れの段で切り、依存を一方向にする | 採用 |
| [0008](0008-visualization-does-not-compute.md) | 可視化は計算せず、engineが抽出を実行する | 採用 |
| [0009](0009-worker-for-standalone-computation.md) | 単体ページの計算をWeb Workerで走らせる | 採用 |
| [0010](0010-conditions-travel-with-numbers.md) | 測定条件を数値に付随させ、比較の可否は裁定しない | 採用 |
| [0011](0011-keep-localstorage.md) | 資産の保存をlocalStorageのまま続ける | 採用 |
| [0012](0012-corpus-ngram-tables-without-layout.md) | コーパスのn-gramの表を、配列に依らない前処理と、走りごとの数え方で作る | 採用 |
| [0013](0013-context-length-by-permutation-test.md) | コーパスの文脈の長さを、距離を置いた2単位の相互情報量と、組の並べ替えとの比較で調べる | 採用 |
| [0014](0014-record-keystrokes-in-app.md) | 打鍵の記録はアプリの中で取り、外のツールの記録は読み込まない | 採用 |
| [0015](0015-keystroke-gaps-in-run-chart.md) | 打鍵の間隔をRun Chartの下に並べ、記録の選択は解析設定に置いて共有リンクに載せない | 採用 |
| [0016](0016-middle-shift-hand-by-neighbors.md) | 薙刀式私家版の中指シフトは、前後の打鍵と同じ指になる時に同じ手のキーで押す | 採用 |
| [0017](0017-kanji-direct-layouts-type-notation.md) | 漢直の配列は、表に漢字がある語を表記のまま打ち、評価に渡すテキストは読みのままにする | 採用 |
| [0018](0018-tcode-as-two-step-sequence.md) | T-Codeは各字を2打の順次打鍵で持ち、1打目を層のトリガーに数えない | 採用 |
| [0019](0019-tut-code-with-space-key-and-bundle-budget.md) | TUT-Codeは「Aモード」の表を使い、空白キーを2打目以降の右親指として持つ | 採用 |
| [0020](0020-kanji-direct-tables-as-separate-files.md) | 漢直の組み込みの配列の表を独立したファイルで配り、配列を使う時に取得する | 採用 |
| [0021](0021-secca-layout-from-kmonad-config.md) | 雪華はKMonadの設定を再現して作った1つの表で持ち、かなは同時押し、漢字と熟語は順次打鍵にする | 採用 |
| [0022](0022-unassigned-sequence-cancels-input.md) | 順次打鍵の割り当ての無い組は、打ちかけの入力も今の打鍵も取り消す | 採用 |
| [0023](0023-secca-tap-next-release-reduction.md) | 雪華の簡約で、保留中のtap-next-releaseがあるとき層を保つキーの離しを許さない | 採用 |
| [0024](0024-kanji-direct-table-identity.md) | 表から作った配列は識別子でキーに入れ、Workerへは表を送る | 採用 |
| [0025](0025-kanji-direct-build-yields.md) | 表から配列を作る処理は、途中で画面のスレッドへ処理を返しながら進める | 採用 |
| [0026](0026-ngram-table-entry-by-last-bunsetsu.md) | 表の項目は、ホームの状態から文脈を打ち、最後の文節の距離だけを数える | 採用 |
| [0027](0027-bunsetsu-lookahead-by-window-position.md) | 先読みを文節で数える位置と、かなの位置を別々に持つ | 採用 |
| [0028](0028-ngram-table-orders-up-to-sufficient.md) | 選べる表の次数を、統計が足りている最大の次数までにし、0次は常に選べる | 採用 |
| [0029](0029-ngram-table-quantities.md) | 表による解析が出す量は、総量・かなあたりの値と、割った分布・割らない分布の2通りにする | 採用 |
| [0030](0030-ngram-table-analyzer.md) | 表による解析を、固定の最小テキストで解決したSet Analyzerとして置き、表は主スレッドで取得してWorkerへ渡す | 採用 |
| [0031](0031-ngram-table-from-user-text.md) | 表による解析の表の元に、利用者のテキストを足し、表は計算用Workerの依頼で作る | 採用 |
| [0032](0032-ngram-table-current-analysis-side-by-side.md) | 表による解析の結果の表に、今の解析の値を、別の依頼で求めて並べる | 採用 |
| [0033](0033-corpus-candidates-by-maximal-repeats.md) | コーパスの文字列の候補を、かなの系列の極大な繰り返しとして、接尾辞配列で取り出す | 採用 |
| [0034](0034-tsukuyomi-stacked-prefix-as-sequences.md) | 月夜見配列の前置を重ねる打鍵と前置の後の同時押しは、打鍵列で持ち、前置のキーをトリガーに数えない | 置き換え済み（→ ADR-0035） |
| [0035](0035-prefixed-sequence-counts-prefix-as-trigger.md) | 前置を重ねる打鍵と前置の後の同時押しは、前置を持つ打鍵列で持ち、前置のキーをトリガーに数えて前置の並びの層に入れる | 採用 |
| [0036](0036-non-table-key-discards-pending-input.md) | 順次打鍵の打ちかけの入力は、表に無いキーを押すと捨てる | 採用 |
| [0037](0037-keep-held-shift-without-breaks.md) | 薙刀式私家版は、シフトを押し続ける時、押しているシフトのキーで打てる入力をそのキーで打つ。打鍵の区切りは持たない | 採用 |
| [0038](0038-right-hand-action-share-counts-each-hand.md) | 右手アクション率は、両手のアクションを左右に1回ずつ数え、手の集合はHand Rhythmのものを使う | 採用 |
| [0039](0039-right-key-share-skips-chorded-thumbs.md) | 右手キー率は、親指以外のキーと同時に押した親指の押下を数えない | 採用 |
| [0040](0040-english-corpus-keeps-case-and-punctuation.md) | 英語の同梱のテキストは、大文字と句読点を原文のまま残し、記号だけをASCIIの文字に直す | 採用 |
| [0041](0041-user-physical-shapes-by-duplicating-builtins.md) | 自作の物理配列は組み込みの複製として作り、キーの集合を変えずにuだけで編集する | 採用 |
| [0042](0042-google-ime-table-uses-key-sequences.md) | Google日本語入力のローマ字テーブルへの書き出しは、キーが送る文字の並びを規則の入力にする | 採用 |
| [0043](0043-structure-quantities-without-structural-sfb.md) | 打鍵の構造の量は、構造解析の結果の数と割り算だけで出し、構造上のSFBは独立の量にしない | 採用 |
| [0044](0044-text-set-prepared-by-host.md) | 複数のテキストを測るAnalyzerには、器が読みに直したテキストの組を渡し、抽出がテキストごとにTraceを頼む | 採用 |
| [0045](0045-measure-layout-draft-in-substituted-catalog.md) | 配列の編集画面の下書きは、計算の対象の種類に足さず、保存済みの配列と同じidで中身を差し替えたカタログで測る | 採用 |
| [0046](0046-trigger-columns-absent-without-trigger-strokes.md) | 切り替えのキーの参加率と同手率を比較表の列にし、切り替えのキーを使ったアクションが無い配列は値を持たない | 採用 |
| [0047](0047-duplicate-builtin-layouts-by-rebuild-comparison.md) | 組み込みの配列は、写した中身から組み立て直した配列が元と同じになる時だけ、自作の面の形の配列として複製する | 採用 |
