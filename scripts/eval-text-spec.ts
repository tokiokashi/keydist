// 同梱する評価テキスト（src/input/text/corpus/）の原文と、そこから取る範囲。generate-eval-texts.tsが読む。
//
// 原文は取得元とsha256を固定する。青空文庫は作品のzip、Project Gutenbergは作品のテキスト、Wikipediaは記事ごとの本文。
// どの記事・作品から、評価に渡す字数でどれだけ取るかもここに置く。

/** 分野別のテキストの目安の字数（既定の条件で評価に渡す字数）。 */
export const CATEGORY_TARGET_EVAL_CHARS = 10000;

/** 分野を混ぜたテキストで、1つの出どころから取る塊の数。出どころを順に回って塊を並べる。 */
export const MIXED_CHUNKS_PER_SOURCE = 3;

/** 青空文庫の著作権が切れた作品。 */
export interface AozoraWork {
  /** `sampleId`。 */
  readonly id: string;
  /** 選択肢に出す分野の名前。 */
  readonly kind: string;
  readonly title: string;
  readonly author: string;
  /** 作者の没年。著作権の保護期間（没後70年）が切れていることの根拠として書く。 */
  readonly authorDeathYear: number;
  readonly cardUrl: string;
  readonly fileName: string;
  readonly url: string;
  readonly sha256: string;
  /** zipの中のテキスト。Shift_JIS */
  readonly entryName: string;
  /** 青空文庫のファイルの末尾にある底本・入力・校正の情報（要約）。 */
  readonly colophon: string;
}

export const AOZORA_WORKS: readonly AozoraWork[] = [
  {
    id: 'aozora-novel',
    kind: '小説',
    title: '人間失格',
    author: '太宰治',
    authorDeathYear: 1948,
    cardUrl: 'https://www.aozora.gr.jp/cards/000035/card301.html',
    fileName: '301_ruby_5915.zip',
    url: 'https://www.aozora.gr.jp/cards/000035/files/301_ruby_5915.zip',
    sha256: 'fb37d694f86687f9e84e26643804fa84b4346895f5f56a90dd8843a12e2bc9c8',
    entryName: 'ningen_shikkaku.txt',
    colophon: '底本：「人間失格」新潮文庫、新潮社、1952（昭和27）年10月30日発行、1985（昭和60）年1月30日100刷改版。入力：細渕真弓、校正：八巻美惠。',
  },
  {
    id: 'aozora-fairy-tale',
    kind: '童話',
    title: '銀河鉄道の夜',
    author: '宮沢賢治',
    authorDeathYear: 1933,
    cardUrl: 'https://www.aozora.gr.jp/cards/000081/card43737.html',
    fileName: '43737_ruby_19028.zip',
    url: 'https://www.aozora.gr.jp/cards/000081/files/43737_ruby_19028.zip',
    sha256: 'a1eede5175fe832269192e004d7893a06be8deb1c90e1683366a883c60e8a42a',
    entryName: 'gingatetsudono_yoru.txt',
    colophon:
      '底本：「銀河鉄道の夜」角川文庫、角川書店、1969（昭和44）年7月20日改版初版発行、1987（昭和62）年3月30日改版50版。入力：幸野素子、校正：土屋隆。',
  },
  {
    id: 'aozora-essay',
    kind: '随筆',
    title: '柿の種',
    author: '寺田寅彦',
    authorDeathYear: 1935,
    cardUrl: 'https://www.aozora.gr.jp/cards/000042/card1684.html',
    fileName: '1684_ruby_11273.zip',
    url: 'https://www.aozora.gr.jp/cards/000042/files/1684_ruby_11273.zip',
    sha256: 'ce6792f93e0b98a747b9dd452e4bdb8519b3439975bf68f06c9c605dae747c54',
    entryName: 'kakino_tane.txt',
    colophon: '底本：「柿の種」岩波文庫、岩波書店、1996（平成8）年4月16日第1刷発行、1997（平成9）年10月15日第9刷発行。入力：山口美佐、校正：田中敬三。',
  },
  {
    id: 'aozora-lecture',
    kind: '講演',
    title: '私の個人主義',
    author: '夏目漱石',
    authorDeathYear: 1916,
    cardUrl: 'https://www.aozora.gr.jp/cards/000148/card772.html',
    fileName: '772_ruby_33099.zip',
    url: 'https://www.aozora.gr.jp/cards/000148/files/772_ruby_33099.zip',
    sha256: '9508d8b1097dbb592d554c8c69f7891499582915f965a68e58b5541c085183e5',
    entryName: 'watashino_kojinshugi.txt',
    colophon: '底本：「ちくま日本文学全集　夏目漱石」筑摩書房、1992（平成4）年1月20日第1刷発行。入力：真先芳秋、校正：かとうかおり。',
  },
];

/** Wikipediaの記事。取得元のデータセットの1行で、本文は `sha256` で固定する。 */
export interface WikipediaArticle {
  readonly title: string;
  /** その言語版のページID。取得した行と照合する。 */
  readonly pageId: number;
  /** データセットの言語版の設定（`20231101.ja` など）の `train` の中での行の位置。 */
  readonly rowOffset: number;
  /** 取得した本文（UTF-8）のsha256。 */
  readonly sha256: string;
}

export interface WikipediaCategory {
  /** `sampleId`。 */
  readonly id: string;
  /** 選択肢に出す分野の名前。 */
  readonly name: string;
  /** 分野別のテキストは、記事を並べた順に、評価に渡す字数を均等に割って先頭から取る。分野を混ぜたテキストは、先頭の記事から順に、その続きを取る。 */
  readonly articles: readonly WikipediaArticle[];
}

/** Wikipediaの本文の取得元。言語版ごとに1つ。 */
export interface WikipediaSource {
  readonly dataset: string;
  readonly datasetUrl: string;
  /** 固定したデータセットの版（Hugging Faceのコミット）。 */
  readonly datasetRevision: string;
  readonly config: string;
  readonly rowsUrl: string;
  /** 取得した本文を置くディレクトリの名前（`.cache/` の下）。 */
  readonly cacheDir: string;
  /** 記事のページ。 */
  readonly articleUrl: (title: string) => string;
  /** 記事の履歴のページ。執筆者の一覧を辿れる。 */
  readonly historyUrl: (title: string) => string;
}

/** 記事のページのURL。英語版の記事名は、空白を `_` にした形がURLになる。 */
function wikipediaUrls(host: string): Pick<WikipediaSource, 'articleUrl' | 'historyUrl'> {
  const encode = (title: string): string => encodeURIComponent(title.replaceAll(' ', '_'));
  return {
    articleUrl: (title) => `https://${host}/wiki/${encode(title)}`,
    historyUrl: (title) => `https://${host}/w/index.php?title=${encode(title)}&action=history`,
  };
}

/**
 * Wikipedia日本語版の本文の取得元。Hugging Faceのデータセット `wikimedia/wikipedia` の `20231101.ja`。
 * 本文はdatasets-serverの `rows` から行の位置を指定して取り、タイトルとページIDを照合してからsha256を照合する。
 */
export const WIKIPEDIA_SOURCE: WikipediaSource = {
  dataset: 'wikimedia/wikipedia',
  datasetUrl: 'https://huggingface.co/datasets/wikimedia/wikipedia',
  datasetRevision: 'b04c8d1ceb2f5cd4588862100d08de323dccfbaa',
  config: '20231101.ja',
  rowsUrl: 'https://datasets-server.huggingface.co/rows',
  cacheDir: 'wikipedia',
  ...wikipediaUrls('ja.wikipedia.org'),
};

/** Wikipedia英語版の本文の取得元。日本語版と同じデータセットの同じ版の `20231101.en`。 */
export const WIKIPEDIA_EN_SOURCE: WikipediaSource = {
  ...WIKIPEDIA_SOURCE,
  config: '20231101.en',
  cacheDir: 'wikipedia-en',
  ...wikipediaUrls('en.wikipedia.org'),
};

export const WIKIPEDIA_CATEGORIES: readonly WikipediaCategory[] = [
  {
    id: 'wiki-science',
    name: '自然科学',
    articles: [
      { title: '光合成', pageId: 1860132, rowOffset: 607304, sha256: '01842499086d70c33dc87b20fa30ae8e371779e9e6ca4336dd7709f0aed3e938' },
      { title: '火山', pageId: 7693, rowOffset: 4893, sha256: '544175445815dc9174fb31d68d98fd2750b4656099f4f23b10f58c1f6a203535' },
      { title: '太陽', pageId: 544666, rowOffset: 214502, sha256: '4d1c57acc238d55480c7cbb082e9e34a6e62cfd90880a0c42d05244c4f921dd1' },
      { title: '進化', pageId: 14415, rowOffset: 8664, sha256: '09d4c1236529c06d9e88801c8bbadade53f16fff69510f4ed5163465c8a20281' },
      { title: '気象', pageId: 15961, rowOffset: 9655, sha256: 'd941b1816707ef730a90227c8c3bba318b88640658ca073fac4af6e74cdeaa4d' },
    ],
  },
  {
    id: 'wiki-technology',
    name: '技術',
    articles: [
      { title: '自動車', pageId: 2700, rowOffset: 1742, sha256: '8d085bc697258df20bea358151dfd335ee7269480c0de82d5454062895eb4d7b' },
      { title: '鉄道', pageId: 537, rowOffset: 236, sha256: '0e1961ed6487930f0c513ff91d7fe3c2c3d5bb633a4dc3392b0b845d5de01ab4' },
      { title: '飛行機', pageId: 5553, rowOffset: 3548, sha256: 'ddf6a5d961785003ff3cc3f717d8c830143f432dd46c0ec5df5757eb3e6537c3' },
      { title: 'インターネット', pageId: 539319, rowOffset: 212696, sha256: '5f5dae148a10884bd601ec122402cbb07932cc416e88aa8000076303b414979c' },
      { title: '半導体', pageId: 3676, rowOffset: 2355, sha256: 'ce153ac4792e2c98fb53159d841e4e1992e885b5137bdcc0f0bf3358a9b230ef' },
    ],
  },
  {
    id: 'wiki-japan-history',
    name: '日本史',
    articles: [
      { title: '江戸時代', pageId: 2740, rowOffset: 1763, sha256: '2e44a4c40eb60bf282dade1786be1b71d9137207a1ebe5e007777836230e0ab7' },
      { title: '明治維新', pageId: 4516, rowOffset: 2873, sha256: 'd12f0751e35c36df4df38ed81c3da04b3a5e45f8876b1eb8da6817c0a16b2c2a' },
      { title: '織田信長', pageId: 5697, rowOffset: 3656, sha256: '29888a0fa429c8b5e11eba2e419b2479d2466941962ff4d43f8b29312ad0961d' },
      { title: '鎌倉幕府', pageId: 8466, rowOffset: 5382, sha256: 'd1a8afb2737723597567ce68a0b534418ba0279c13314030b663f95015f979fa' },
      { title: '縄文時代', pageId: 823031, rowOffset: 302520, sha256: 'a5490716cf991058f9cdfdec9819de70842c9cde574ac63edbf445247b6ed696' },
    ],
  },
  {
    id: 'wiki-world-history',
    name: '世界史',
    articles: [
      { title: 'ローマ帝国', pageId: 7800, rowOffset: 4960, sha256: '2e1ae7c2b9d898458e4b27b3172d34c47542951df2d07e0b11c8967cb564455c' },
      { title: 'フランス革命', pageId: 556062, rowOffset: 218163, sha256: '9d6c19aac5099314574b8847869e2bb8db4761b6620da609c9fa117ebadfdc49' },
      { title: '産業革命', pageId: 82790, rowOffset: 45367, sha256: '12584a41f755ab98c6ef5d2684a884a37824d6ac199bdaf0e2c3bf90718e6a11' },
      { title: '第一次世界大戦', pageId: 5331, rowOffset: 3438, sha256: 'f329ae5ddff204d16d5b906acbc289f6fb534a951fd35e38d5469f5e4c5026f9' },
      { title: '大航海時代', pageId: 25200, rowOffset: 15118, sha256: '0982cd91ad18def5bf55132e28bcbab87a62f42310f3263d65052f5f047e4f70' },
    ],
  },
  {
    id: 'wiki-philosophy',
    name: '哲学',
    articles: [
      { title: '哲学', pageId: 110, rowOffset: 47, sha256: '356c7c9555844ace594f7505577486cbf2ab42456c5b995be40c7d6fa82a7ec5' },
      { title: '倫理学', pageId: 50426, rowOffset: 28316, sha256: 'f68b7e21b0f949753aa1733337c5554b35807ff43f1ba91d14a302b992299863' },
      { title: '功利主義', pageId: 29270, rowOffset: 17594, sha256: '23bd17c41fdaf27bb292e8b71b7014cd5175fe1c4f2895adb6228dd0baedaac1' },
      { title: 'イマヌエル・カント', pageId: 7113, rowOffset: 4555, sha256: 'bc3601f8a45bf3c25a2f9ebff54e8a439bf05feb78ad353ffd677ac9f74a29a9' },
      { title: '実存主義', pageId: 63365, rowOffset: 34711, sha256: 'c7eba15df86b4c43e3acc041467e4cc14ce4c926e77e6c05b19c6952b5d9bf09' },
    ],
  },
  {
    id: 'wiki-religion',
    name: '宗教',
    articles: [
      { title: '仏教', pageId: 4182, rowOffset: 2643, sha256: '105566a24e9f6fe86be183e0287ac1cd4829404ded831a56b7c0153114c59be3' },
      { title: 'キリスト教', pageId: 2016, rowOffset: 1288, sha256: '8cd04a1d2ce0b4a26348d56b02032948316c0483d401f7396a6f789fd4ab9520' },
      { title: '神道', pageId: 2759, rowOffset: 1777, sha256: 'dc21d02788abac34bb3a7ece161a34465f0a576ea3c41a14d6881da0017bd2ab' },
      { title: 'イスラム教', pageId: 571982, rowOffset: 223237, sha256: '0d48040bd4509f252019d5902b8e896e7658190c473cf455b1cb7f3457ef1e91' },
      { title: '浄土真宗', pageId: 4650, rowOffset: 2957, sha256: 'e5d8e674d2a179a487fc34709923f84c4fedd6f27d7f8f761a5bd486030e9f93' },
    ],
  },
  {
    id: 'wiki-language-arts',
    name: '言語と芸術',
    articles: [
      { title: '日本語', pageId: 11, rowOffset: 2, sha256: 'afe2d2ccedad24ceaed9ee9895ad73c33d781460d10c6f6e339251b108c3aa91' },
      { title: '漢字', pageId: 2794, rowOffset: 1796, sha256: '80414270da2d1449175fa047c11c640df640928b3448cbae244c527c946ae761' },
      { title: '俳句', pageId: 301255, rowOffset: 131722, sha256: '3a8023a0f6e078a4b78863f5d948012183d03e651847d92067ce35ce130c487d' },
      { title: '浮世絵', pageId: 12688, rowOffset: 7571, sha256: 'e9e4bd36aea3c765666df3a1983704181cb774ee61088bebbc143bd54cc5f62c' },
      { title: '歌舞伎', pageId: 1167852, rowOffset: 411247, sha256: '562698a046f8f2ecbd1f84801461918890b937a56b25d7d0125c92b3b80f86c2' },
    ],
  },
  {
    id: 'wiki-social-science',
    name: '社会科学',
    articles: [
      { title: '経済学', pageId: 1110, rowOffset: 638, sha256: '6c1df2c0dc0319f98bcb0687decae871a02dd4341e7ce049ce427e742cacb0fa' },
      { title: '民主主義', pageId: 9997, rowOffset: 6174, sha256: 'e19f9df8b5a0b1bd9721488d33c803fbc7732df54356167963ad661c1c8ccc83' },
      { title: '憲法', pageId: 7056, rowOffset: 4528, sha256: '646ac173336d533d8cceb60b90732ac5f8eb7345e43d12f3422f72c9fcfc4aa1' },
      { title: '貨幣', pageId: 21302, rowOffset: 12727, sha256: '16de6a3f7bcf43714d5329736900ba01ef672c806b8e48180175bb4731ad8812' },
      { title: '国際連合', pageId: 2395, rowOffset: 1535, sha256: 'b2151c40a48a40365865d88da7d6a8caae6eb2bdbb1550cb35ffe837674ee16f' },
    ],
  },
  {
    id: 'wiki-life-culture',
    name: '生活と文化',
    articles: [
      { title: '寿司', pageId: 254373, rowOffset: 115487, sha256: '35a9f42a13bf3125d195dd0e48e4cb6eb277b34d4a9b0114348aeba3d081624c' },
      { title: '日本料理', pageId: 5388, rowOffset: 3471, sha256: '3688a9755efd84274b436886652254f45e0a1faf73477c6d305f1c61006b1572' },
      { title: '温泉', pageId: 6771, rowOffset: 4326, sha256: '25010eebf8bc27280052bc5984b50f88a93d76b8dcd77da2f8fb908e86abf85c' },
      { title: '相撲', pageId: 1530, rowOffset: 941, sha256: '42f90721bdd4da5819b8f37b5829d6f375a6dc1502f7fa609537a730dc9524d5' },
      { title: '茶道', pageId: 443919, rowOffset: 182114, sha256: 'ff47ef430ba3c185104453c69cde8656ba35f4ebf11c5b87b58a38a77c431566' },
    ],
  },
];

/** 分野を混ぜたテキストの `sampleId` と名前。 */
export const MIXED_TEXT = { id: 'mixed', name: '混合（青空文庫4作品とWikipedia9分野）' } as const;

/**
 * Project Gutenbergの、著作権の保護期間が切れた英語の作品。作者は没後70年を過ぎ、翻訳でない原文に限る。
 * 本文は、テキストの `*** START OF` と `*** END OF` の行の間から取り、Project Gutenbergへの言及を含まない。
 */
export interface GutenbergWork {
  /** `sampleId`。 */
  readonly id: string;
  /** 選択肢に出す分野の名前。 */
  readonly kind: string;
  readonly title: string;
  readonly author: string;
  /** 作者の没年。著作権の保護期間（没後70年）が切れていることの根拠として書く。 */
  readonly authorDeathYear: number;
  /** 初めに刊行された年。 */
  readonly published: number;
  /** eBookの番号。 */
  readonly ebook: number;
  /** 取得したテキスト（UTF-8）のsha256。 */
  readonly sha256: string;
  /** 本文の始まりの行（前後の空白を除いた行の全体）と、その行が何回目に出た所から始めるか。目次と前書きを飛ばす。 */
  readonly start: { readonly line: string; readonly occurrence: number };
}

export const GUTENBERG_SOURCE = {
  /** 作品のテキストのURL。 */
  textUrl: (ebook: number): string => `https://www.gutenberg.org/cache/epub/${ebook}/pg${ebook}.txt`,
  /** 作品のページ。 */
  pageUrl: (ebook: number): string => `https://www.gutenberg.org/ebooks/${ebook}`,
} as const;

export const GUTENBERG_WORKS: readonly GutenbergWork[] = [
  {
    id: 'gutenberg-novel',
    kind: '小説',
    title: 'The Adventures of Sherlock Holmes',
    author: 'Arthur Conan Doyle',
    authorDeathYear: 1930,
    published: 1892,
    ebook: 1661,
    sha256: '922e2a12ccb43a4c9544c260b2166c6ad2097aeb5957faeee113f173bb857cd0',
    start: { line: 'I. A SCANDAL IN BOHEMIA', occurrence: 1 },
  },
  {
    id: 'gutenberg-fairy-tale',
    kind: '童話',
    title: "Alice's Adventures in Wonderland",
    author: 'Lewis Carroll',
    authorDeathYear: 1898,
    published: 1865,
    ebook: 11,
    sha256: '01b38ea4c710a84bc18d0bd41271a5a1a92b94e97b2812f4dece97d4a694725e',
    start: { line: 'CHAPTER I.', occurrence: 1 },
  },
  {
    id: 'gutenberg-essay',
    kind: '随筆',
    title: 'Walden',
    author: 'Henry David Thoreau',
    authorDeathYear: 1862,
    published: 1854,
    ebook: 205,
    sha256: '2d9a76a2e3e8195c69430516ebd33c4d0757a53ad432ff6186b7b794e6fe99f9',
    start: { line: 'Economy', occurrence: 2 },
  },
  {
    id: 'gutenberg-lecture',
    kind: '講演',
    title: 'The Chemical History of a Candle',
    author: 'Michael Faraday',
    authorDeathYear: 1867,
    published: 1861,
    ebook: 14474,
    sha256: 'ee17c709443e87dd8d36e2f8d7065e54344bc5182e0dc856c08f058fbd9b013f',
    start: { line: 'LECTURE I.', occurrence: 2 },
  },
];

/** Wikipedia英語版の分野。並びと記事の選び方は日本語版にそろえる。 */
export const WIKIPEDIA_EN_CATEGORIES: readonly WikipediaCategory[] = [
  {
    id: 'en-wiki-science',
    name: '自然科学',
    articles: [
      { title: 'Atom', pageId: 902, rowOffset: 167, sha256: 'cdda9f429b84c78a35bc1d93579f2306f8749247994a9658dd4482b6878e19ac' },
      { title: 'Black hole', pageId: 4650, rowOffset: 2042, sha256: '32f1ad5f98975c929b9c97209f6bcc90e81eeb6d9d4f42f0ecfe65c74d1a8610' },
      { title: 'Brain', pageId: 3717, rowOffset: 1558, sha256: '61f97a29a0b3d18fbc8d55a4f3fcaef368bbff9e7f55c4268c34264432cbbe3e' },
      { title: 'Bird', pageId: 3410, rowOffset: 1448, sha256: '035981c2838baced729a6bf08d50fa8b3e5606faef560aa1177d740fdd488c3a' },
      { title: 'Carbon dioxide', pageId: 5906, rowOffset: 2655, sha256: '370b015fed594884bf2862d4ce6082e272aee4356e9c7bedc6e7d0bf09896330' },
    ],
  },
  {
    id: 'en-wiki-technology',
    name: '技術',
    articles: [
      { title: 'Bicycle', pageId: 3973, rowOffset: 1677, sha256: '33aca6b4ca6525119bfd14bc53ea584b0d0d64fc992fd0bdfcd4de8d39476494' },
      { title: 'Concrete', pageId: 5371, rowOffset: 2367, sha256: '842a903e9ae0b1cac6016499e7f9a71f3a2392f96f1fa1c5096cffe31c765d7b' },
      { title: 'Canal', pageId: 5623, rowOffset: 2499, sha256: '1b80a4fcf3142c4f598755f9bae87ee548dbbcd5f07aa88fd365f09bd567e954' },
      { title: 'Computer network', pageId: 4122592, rowOffset: 12832, sha256: 'e0eee1103b511767805a6b9630883b1b0d5ef5e3cd20c6038b61df165e3ca999' },
      { title: 'Artificial intelligence', pageId: 1164, rowOffset: 278, sha256: 'c703afa8a77d4445d8d5c791468104de7072b28bbce9e627d1b809582685c864' },
    ],
  },
  {
    id: 'en-wiki-history',
    name: '歴史',
    articles: [
      { title: 'Ancient Egypt', pageId: 874, rowOffset: 148, sha256: '5f3b94d94fd1ff378c798963bef88707bf62d31708cb50e6920daf5dce256b7a' },
      { title: 'American Revolution', pageId: 1973, rowOffset: 748, sha256: '2ce6c028eb2859e7e9bac381ce93c698a22ca49f9f5d7c425227bae80c7e8d1f' },
      { title: 'Black Death', pageId: 4501, rowOffset: 1959, sha256: 'b55a0cd8d4afdfb45bc6afedf7c76f7573ab772684b5f3706d5ef19295ac72fc' },
      { title: 'British Empire', pageId: 4721, rowOffset: 2078, sha256: 'f21d3ef2003954731f7720da6e7ada3ae528dd4584e9a19926a91bbf07614b65' },
      { title: 'Crusades', pageId: 4412145, rowOffset: 52055, sha256: 'b1b0e6b87c82b97d586f4a31823ef444f45121b27ed23cf6ed1fe13e89e623df' },
    ],
  },
  {
    id: 'en-wiki-philosophy',
    name: '哲学',
    articles: [
      { title: 'Aristotle', pageId: 308, rowOffset: 6, sha256: 'c4da7a8a341ad6562a96a2c98ba86e0f1ebb5d8d7624ea697638d45ebef095ae' },
      { title: 'Aesthetics', pageId: 2130, rowOffset: 835, sha256: 'd8987d13661f5c08c904eca4f3135cff0bf490b4522995160b9f5aa11b20381e' },
      { title: 'Altruism', pageId: 336, rowOffset: 13, sha256: '5677dadf237e43cbba219c5b753201ef90574f7a44ae7734c0446b4c75ea237e' },
      { title: 'Consciousness', pageId: 5664, rowOffset: 2525, sha256: '975a12ef7f12a492b9896fd363e2c60bd3b321c67e4b02900f2f2a31f317c3c6' },
      { title: 'Baruch Spinoza', pageId: 3408, rowOffset: 1447, sha256: 'efa2778d926c3f95ab550f97ea267647d92a12b4ba09132a28104f3b9426626f' },
    ],
  },
  {
    id: 'en-wiki-religion',
    name: '宗教',
    articles: [
      { title: 'Christianity', pageId: 5211, rowOffset: 2292, sha256: '5e693729aa507882a6f7e107306280f84e4f4d83895218c819a57f2ce571c4c7' },
      { title: 'Confucianism', pageId: 5820, rowOffset: 2609, sha256: 'dfbf5554a85f80e24f28ee54696447ffb62c1db0029959c378223c3a4736b32f' },
      { title: 'Anglicanism', pageId: 1214, rowOffset: 312, sha256: 'ce408c7b5034c7eb6535880f54371224dd83e51d54f335f507f5f9d8bdff05bf' },
      { title: 'Afterlife', pageId: 1178, rowOffset: 289, sha256: '7bb5d68332f94e940ad0d549e216f32e3f03a1e6999443a08593676a7eda2d68' },
      { title: 'Animism', pageId: 1423, rowOffset: 410, sha256: 'c2217d25a52b5b7d665173f925179d35bb67955e419ac40e868cc99289428d99' },
    ],
  },
  {
    id: 'en-wiki-social-science',
    name: '社会科学',
    articles: [
      { title: 'Capitalism', pageId: 5416, rowOffset: 2395, sha256: '42ddd8280eda7d265cad96b9e70590013dcbeef3b126b1582cc43e73ec2ee189' },
      { title: 'Central bank', pageId: 5666, rowOffset: 2527, sha256: '0a1475c5ff6da7cebc137f5db0076096035c42005613fda9fbb9dd4c93527679' },
      { title: 'Copyright', pageId: 5278, rowOffset: 2323, sha256: 'd74e928fa8f4d02b0219209099b25c60bed5ab89389f1c9b308e23e0cd719cde' },
      { title: 'Common law', pageId: 5254, rowOffset: 2314, sha256: '0aea0fcea11ce0a8af586287bc6ee66276e5f8777c52e94eb0a55af32d3ddfbf' },
      { title: 'Anthropology', pageId: 569, rowOffset: 19, sha256: 'df4fa5a5cfd0fa31065bca89babd101eef4843e50ed79085c844a49c99e308e3' },
    ],
  },
  {
    id: 'en-wiki-language-arts',
    name: '言語と芸術',
    articles: [
      { title: 'Art', pageId: 752, rowOffset: 98, sha256: '0b5327a4667ffc5c379f1d2a5339542979ea025e3aad3af18d000db408ffb03f' },
      { title: 'Baroque', pageId: 3957, rowOffset: 1667, sha256: '3680295353f110309e419a31835409d6535b6021df862fdaf1838d6f5f4ea9c9' },
      { title: 'Blues', pageId: 3352, rowOffset: 1417, sha256: 'e1676ebe06dd1bd698b72cc7c4e5f3522e72536ff533bb86c35f1338b0849d18' },
      { title: 'Animation', pageId: 593, rowOffset: 26, sha256: '50d1afc2af7be1be4368e55951a5874ab91e107a1c278119242346cbb02c8647' },
      { title: 'Braille', pageId: 3933, rowOffset: 1656, sha256: 'a08b623b9577e39c35369eb1fa543250792e773bbe401a20896e7b0d87ca48f3' },
    ],
  },
  {
    id: 'en-wiki-life-culture',
    name: '生活と文化',
    articles: [
      { title: 'Beer', pageId: 3363, rowOffset: 1425, sha256: 'cf9afe736b0b90fcf3ce42567c5bf76fb97b0cec3b6ad4005aa16b6380971936' },
      { title: 'Chess', pageId: 5134, rowOffset: 2271, sha256: '6b43fdcd977727bb0c598b0edf7645ed55ea339889103920748c0d520efb9302' },
      { title: 'Baseball', pageId: 3850, rowOffset: 1630, sha256: '68f36b0edbe220a3d8b29582ddbc94c9fd0f1d1c0f42403b6c70f0f9e28f1f68' },
      { title: 'American cuisine', pageId: 2175, rowOffset: 858, sha256: '1501c4d03335eb66ed3bd4dbb1520b8c51da853c4bfe98d4cb6a43b05c0dda4c' },
      { title: 'Coffee preparation', pageId: 4604645, rowOffset: 77974, sha256: '7cd398b444a0d1a80c6c32ba8d01bd0d01e5fb59e6c2212b0bb4f2027b5b38d1' },
    ],
  },
];

/** 英語の、分野を混ぜたテキストの `sampleId` と名前。 */
export const MIXED_TEXT_EN = { id: 'en-mixed', name: '英文・混合（著作権の切れた4作品とWikipedia8分野）' } as const;
