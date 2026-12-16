# かな配列の出典マニフェスト

各 JSON は、出典ファイルから、かな面として採用する面だけを抜き出した
固定スナップショットである。source manifest version 2では各Faceに2つの行列を持つ。

- `sourceRows`: 出典から転記したJISグリッド（13 / 12 / 12 / 11列）を、各行タブ区切り文字列で保持する。除外する値も消さない
- `rows`: keydistのANSI fixtureへ採用する行列。除外セルは空文字にする

`scripts/generate-kana-fixtures.ts` が `rows` の各行先頭から ANSI の
12 / 12 / 11 / 10 列を切り出して `test/fixtures/<layout-id>.json` を生成する。

`sourceRows` に値があり `rows` で空欄になったセルは、必ず `omissions` に同じ値と理由を持つ。
ANSI対象外の値も同じ規則で明示する。これにより omission の記載漏れ・不要指定・重複を
生成時に機械検出し、出典にある値が暗黙に消えることを防ぐ。

前置のtriggerと出力キーの後に打つ後置のtriggerを持つ3打の面は、`suffixTrigger`（キーの配列）で表す。
`mode` は `prefix`、`trigger` は前置のtriggerで、どちらも必須。`suffixTrigger` を持たない面は、生成する fixture にもこの欄を出さない。

格子の外のキー（`backquote`・`tab`・`caps-lock`）に出力を置く面は、`extraCells`（キーidから出力への写像）を持つ。
出典のJISの格子に置き場が無い値を、採用する値のまま持つので、`sourceRows` と `omissions` には載せない。持たない面は、生成する fixture にもこの欄を出さない。

出典の値を、別の出典（作者の追記など）に従って置き換えたセルは、manifestの `substitutions`（任意）に記録する。
各要素は、面の番号・行・列（`omissions` と同じ位置の表し方）、`value`（`sourceRows` の値）、`adopted`（`rows` の値）、`source`（根拠）を持つ。
`sourceRows` は出典の値のまま残し、`rows` に採用する値を置く。検査は、`sourceRows` の値と `value`、`rows` の値と `adopted` が一致すること、`adopted` と `value` が違うこと、`source` が空でないことを確かめる。
`sourceRows` と `rows` で値が違うセルは、`omissions` か `substitutions` のどちらかに記録が無いと失敗する。fixtureは `rows` の値だけを持つ。

面に入れない出典の行のうち、格子のキーの位置を持つ行は、`sourceRows` に転記して `omissions` に理由を書く。
Shiftを要する入力や2キーの入力のように位置を持たない行は、manifestの `unplacedRows`（任意。入力・出力・理由）に書く。
理由 `ime-default` は、作者の配列の設計ではなく、Google日本語入力の既定の表から残ったと読む行に使う。

## 英字配列の出典の写し（`format` を持つ manifest）

`format` を持つ JSON は、かな配列の manifest ではなく、作者が機械で読める形で配る英字配列の定義の写しである。
面と格子を持たないので、`scripts/generate-kana-fixtures.ts` の対象にしない（`isKanaManifestFile`）。fixture は生成しない。

- `format`: `keyflow-analyzer-layout`（作者の解析ツール Keyflow Analyzer の配列の定義の形に近い）
- `source`: `url`（配信先）・`repository`・`commit`（版を指すコミット）・`license`・`sha`（そのコミットの HTML の sha256）・`lastModified`（HTTP の Last-Modified）・`retrievedAt`（取得日）・`path`・`transform`（何を写し、何を写さないか）
- `definition`: 解析ツールの定義から値を変えずに写した欄
  - `L`・`R`: 左手・右手の格子。`null` は置き場の無い位置。セルは「単打で出す文字」のあとに、空白を挟んでレイヤーで出す入力を書く（`w ~` は単打が `w`、レイヤーが `~`）
  - `customRules`・`aliases`: ローマ字の綴りの拡張

突き合わせの unit test は `src/input/layouts/seoto-source.test.ts`。写しと配列の差（既知の不一致）は、test の中で理由と一緒に持つ。

## ファームウェアの同時押しの表の写し（`format`: `naginata-engine-chords`）

薙刀式私家版と時置式の出典は、ファームウェアのかなのエンジン（C）である。面の配列・拗音の行・外来音の表を、出力と押すキーの組の一覧に写す。
面と格子を持たないので、`scripts/generate-kana-fixtures.ts` の対象にしない。fixture は生成しない。

- `source`: `url`・`repository`・`commit`・`path`・`sha256`（そのコミットのファイルの sha256）・`transform`（何を写し、何を写さないか）
- `chords`: `output`（出力）・`keys`（必ず押すキー）・`oneOf`（どれか1つを足すシフトのキー。無ければ足さない）・`note`（押す順など、キーの組で表せない条件）

突き合わせの unit test は `src/input/layouts/naginata-private.test.ts` と `src/input/layouts/tokiokashiki.test.ts`。

## ファームウェアの順次打鍵の表の写し（`format`: `seqkana-tables`）

月夜見配列の出典は、ファームウェアの順次打鍵のかなのエンジン（C）である。表と裏の面、濁音・半濁音・小書きの変換表、拗音の い段、外来音の綴りの表を写し、ローマ字はかなに直す。
面と格子を持たないので、`scripts/generate-kana-fixtures.ts` の対象にしない。fixture は生成しない。

- `source`: `url`・`repository`・`commit`・`path`・`sha256`（そのコミットのファイルの sha256）・`transform`（何を写し、何を写さないか）
- `front`・`back`: 表と裏の面。キーからかなへの写像で、前置のキーと `q` は持たない
- `dakuten`・`handakuten`: 清音から濁音・半濁音への写像
- `iRow`: 後に続く や・ゆ・よ・う・お を拗音にする い段のかな
- `small`: `l` `l` の後で小書きになるかな
- `onchokuLetters`: TK音直入力法の、キーの位置の文字。上段・中段・下段の各10キーの順
- `gairai`: 外来音の綴りとかな。`clusters` は2文字の子音の綴り、`vowelChords` は母音のコンボのキーの文字と綴り

突き合わせの unit test は `src/input/layouts/tsukuyomi.test.ts`。

## 順次打鍵の表の写し（`format`: `t-code-table`）

T-Codeの出典は、漢直Winの表のファイル（`t.tbl`）である。1打目のキーごとに、2打目の40キーの位置に並ぶ文字の表を持つ。
面と格子を持たないので、`scripts/generate-kana-fixtures.ts` の対象にしない。fixtureは生成しない。

- `source`: `url`（配布物）・`page`（配布ページ）・`package`（版と日付）・`path`・`zipSha256`・`sha256`（`t.tbl` のsha256）・`retrievedAt`・`license`（配布物の使用条件の文）・`transform`（何を写し、何を写さないか）
- `keys`: 1打目と2打目に使う40キー。表の欄はこの並びで、数字の段・上段・ホーム段・下段の各10キーが4つの行になる
- `tables`: `first`（1打目のキー）と `rows`（2打目の欄を4行に並べた文字列。`empty` は割り当てが無い欄）
- `functions`: 文字ではなく機能（交ぜ書き変換の呼び出しなど）を割り当てた欄。`first`・`second`・`code`（出典の `@` で始まる表記）。組み込みの配列には入れない

突き合わせのunit testは `src/input/layouts/tcode.test.ts`。

## 入れ子の順次打鍵の表の写し（`format`: `tut-code-table`）

TUT-Codeの出典は、T-Codeと同じ配布物の表のファイル（`tut.tbl`）である。1打の字と、次の打鍵の表を同じ欄の位置に持つ。
面と格子を持たないので、`scripts/generate-kana-fixtures.ts` の対象にしない。fixtureは生成しない。

- `source`: `url`・`page`・`package`・`path`・`zipSha256`・`sha256`（`tut.tbl` のsha256）・`retrievedAt`・`license`・`origin`（`bushu.txt` が書く `tut.tbl` の由来）・`transform`
- `keys`: 打鍵の表の40キー。表の欄はこの並びで、数字の段・上段・ホーム段・下段の各10キーが4つの行になる
- `root`: 1打目の表。表は `rows`（40キーの欄を4行に並べた文字列。`empty` は割り当てが無い欄と、次の打鍵の表がある欄）・`space`（41番目の欄。空白キーを打って出る字。無ければ持たない）・`next`（キー → そのキーを打った後の次の表。無ければ持たない）を持つ
- `functions`: 文字ではなく機能（交ぜ書き変換の呼び出しなど）を割り当てた欄。`path`（表の入れ子をたどる欄の番号の並び。0始まり）と `code`（出典の `@` で始まる表記）。組み込みの配列には入れない

突き合わせのunit testは `src/input/layouts/tut-code.test.ts`。

## KMonadの設定とXComposeの表の写し（`secca/`）

雪華の出典は、h3at2o/seccaのコミット `227517ae7c6b1c6268d68f5031b819d264a37031`（2025-12-04）のファイルを、変えずに写したものである。写したのは `config.kbd`（KMonadの設定）、`.XCompose`・`.XCompose.symbols`・`.XCompose.kanji`・`.XCompose.variant_of_kanji`・`.XCompose.set_of_kanji`・`.XCompose.proper_noun`（XComposeの表）、`LICENSE`（MIT License）、`README.md` である。
面と格子を持たないので、`scripts/generate-kana-fixtures.ts` の対象にしない。

`scripts/gen-secca-table.ts` が、この写しから `src/input/layouts/tables/secca.json` を作る。突き合わせのunit testは `test/secca-source.test.ts`（写しから作り直した表と組み込みの表の一致）と `src/input/layouts/secca.test.ts` である。

## Google日本語入力のローマ字テーブルの写し（`google-ime/`）

`google-ime/` には、組み込みの配列の出典のうち、Google日本語入力のローマ字テーブルのファイルを、バイト列を変えずに置く。
書き出したテーブルと出典のテーブルで同じ打ち方になる事を、`src/input/layouts/google-ime-romaji-table.test.ts` が確かめる。テストは、ファイルのsha256が配列のmanifestの `source.sha` と同じかも確かめる。

- `tsuki-ex.txt`: 月配列E-Xの `google-moon_ex-001us.txt`（`tsuki-ex.json` の出典）
- `tsukimisou-extract.txt`: 月見草エキス配列の `g20220908.txt`（`tsukimisou-extract.json` の出典）
