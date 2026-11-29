"""Rebuild release vocabulary from the versioned upstream archives. Python 3.10+."""
import bz2
from collections import Counter, defaultdict
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tarfile

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data/words"
CACHE = ROOT / "artifacts/words"
OUTPUT = ROOT / "src/games/words/lexicon.json"
PIN = "1e5b7d3a72f47a71da5d28686c1dd4b397178485"
ARCHIVE = DATA / "esdb-source.tar.gz"
CORPUS = DATA / "eng_sentences_CC0.tsv.bz2"

for path, digest in [(ARCHIVE, "aaecc7a54af576057e30b22a19b78bad011f2181f7e368ff3b736fbecbdfd4d0"),
                     (CORPUS, "c2e2edd063a31cbbc8e416a4858225e934bbb0afff485031821e59f230ccf1ca")]:
    if sha256(path.read_bytes()).hexdigest() != digest:
        sys.exit(f"Unexpected input digest for {path.name}")
upstream = CACHE / f"wordlist-{PIN}"
if not (upstream / "scowl.db").exists():
    CACHE.mkdir(parents=True, exist_ok=True)
    with tarfile.open(ARCHIVE) as archive:
        members = (member for member in archive if member.isfile() or member.isdir())
        archive.extractall(CACHE, members=members, filter="data")
    subprocess.run([sys.executable, "combine.py", "create-db", "scowl.db"], cwd=upstream, check=True)

editorial = {k: set(v.split()) for k, v in json.loads((DATA / "editorial.json").read_text()).items()}
corpus = Counter()
sentence_count = 0
with bz2.open(CORPUS, "rt", encoding="utf8") as sentences:
    for line in sentences:
        _, language, text, *_ = line.rstrip("\n").split("\t")
        if language == "eng":
            sentence_count += 1
            corpus.update(set(re.findall(r"(?<![a-z'])[a-z]{3,8}(?![a-z'])", text.lower())))

db = sqlite3.connect(upstream / "scowl.db")
blocked = set(editorial["exclude"])
blocked.update(row[0] for row in db.execute("""
    select distinct word from words join groups using (group_id)
    where usage_note like 'offensive%' or usage_note like 'vulgar%'
"""))
word_pattern = re.compile("[a-z]{3,8}")
us = set()
common_us = set()
standard_us = defaultdict(set)
corpus_lemmas = set()
accepted = set()
families = defaultdict(set)
for size, region, spelling, variant, word, lemma in db.execute("""
    select s.size, s.region, s.spelling, s.variant_level, s.word, l.word
    from scowl_ as s join words as l on s.lemma_id=l.word_id
    where size <= 70 and variant_level <= 3 and category = ''
        and pos_category = '' and base_pos not in ('abbr','pre','suf','wp','we','x','s')
        and length(s.word) between 3 and 8
"""):
    if not word_pattern.fullmatch(word) or word in blocked or lemma in blocked:
        continue
    accepted.add(word)
    families[word].add(lemma)
    if spelling in ("_", "A") and region in ("", "US"):
        if size <= 60 and variant <= 1:
            us.add(word)
        if variant == 0:
            if size <= 40:
                common_us.add(word)
            if size <= 50 and corpus[lemma] >= 3:
                corpus_lemmas.add(lemma)
            if size <= 50 or lemma in editorial["roundLemmas"]:
                standard_us[word].add(lemma)
promotes = editorial["promote"]
if promotes - us:
    sys.exit(f"Promotions outside the size-60 US pool: {sorted(promotes-us)}")
deal_words = sorted((w for w in us if (w in promotes or corpus[w] >= 12) and w not in editorial["bonusOnly"]),
                 key=lambda w: (-max(corpus[w], 80 if w in promotes else 0), w))
family = {w: min(families[w], key=lambda l: (len(l), l)) for w in deal_words}
signature = lambda w: "".join(sorted(w))
index = defaultdict(list)
for word in deal_words:
    index[signature(word)].append(word)
bank = {mode: {str(n): [] for n in range(5, 9)} for mode in ("Easy", "Standard", "Hard")}
for sig, full in sorted(index.items()):
    if not 5 <= len(sig) <= 8 or not any(w in promotes or corpus[w] >= 32 for w in full):
        continue
    subs = {''.join(sub) for n in range(3, len(sig)+1) for sub in combinations(sig, n)}
    options = [word for sub in subs for word in index.get(sub, [])]
    if len({len(w) for w in options}) < 3:
        continue
    total = len({family[w] for w in options})
    for mode, minimum in [("Easy", 5), ("Standard", 8), ("Hard", 12)]:
        if total >= minimum:
            bank[mode][str(len(sig))].append(sig)
versions = json.loads(OUTPUT.with_name("lexiconVersion.json").read_text())
extra_lemmas = editorial["roundLemmas"]
if unknown := extra_lemmas - {lemma for lemmas in standard_us.values() for lemma in lemmas}:
    sys.exit(f"Unknown round lemmas: {sorted(unknown)}")
if unknown := editorial["roundBonusOnly"] - accepted:
    sys.exit(f"Unknown bonus-only words: {sorted(unknown)}")
familiar_lemmas = common_us | set(deal_words) | corpus_lemmas | extra_lemmas
round_words = (set(deal_words) | {
    word for word, lemmas in standard_us.items()
    if (word in common_us or lemmas & familiar_lemmas)
    and (word not in editorial["bonusOnly"] or lemmas & extra_lemmas)
}) - editorial["roundBonusOnly"]
lex = {"version": versions["version"], "dealVersion": versions["dealVersion"],
       "target": " ".join(sorted(round_words)), "extra": " ".join(sorted(accepted - round_words)),
       "bank": {mode:{n:" ".join(racks) for n,racks in sizes.items()} for mode,sizes in bank.items()}}
OUTPUT.write_text(json.dumps(lex, separators=(",", ":"))+"\n")
print(f"{sentence_count} CC0 sentences; {len(round_words)} round words; {len(accepted)} accepted words")
for mode,sizes in bank.items():
    print(mode, {n:len(racks) for n,racks in sizes.items()})
print("lexicon sha256", sha256(OUTPUT.read_bytes()).hexdigest())
