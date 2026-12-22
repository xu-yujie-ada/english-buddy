"""Parse the 英语 folder into the prototype's first content library.

Reads: PPTX / PDF / MP4 from the parent folder.
Writes: assets/library.json, assets/img/*.png, assets/video/*.mp4
Re-runnable: add new files to the folder, run again, library grows.
"""
import json, os, re, shutil, glob, sys
from datetime import datetime

try:
    import pymupdf as fitz
except ImportError:
    import fitz

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.dirname(ROOT)
ASSETS = os.path.join(ROOT, "assets")
IMG = os.path.join(ASSETS, "img")
VID = os.path.join(ASSETS, "video")
for d in (ASSETS, IMG, VID):
    os.makedirs(d, exist_ok=True)

ZH = {
    "igloo": "冰屋", "iguana": "鬣蜥", "insect": "昆虫", "ice cream": "冰淇淋",
    "ink": "墨水", "island": "小岛",
    "mom": "妈妈", "dad": "爸爸", "sister": "姐妹", "brother": "兄弟",
    "grandma": "奶奶", "grandpa": "爷爷", "aunt": "阿姨", "uncle": "叔叔",
    "bedroom": "卧室", "bathroom": "浴室", "kitchen": "厨房",
    "living room": "客厅", "dining room": "餐厅", "garden": "花园",
    "water": "水", "rivers": "河", "earth": "地球", "trees": "树",
    "scales": "鳞片", "feathers": "羽毛", "fur": "毛皮", "ears": "耳朵",
    "forest": "森林", "path": "小路", "elephant": "大象", "beaver": "海狸",
    "butterfly": "蝴蝶", "fish": "鱼", "snake": "蛇", "seagull": "海鸥",
    "penguin": "企鹅", "flamingo": "火烈鸟",
}
ZH_SENT = {
    "Water is all around us.": "水就在我们周围。",
    "I love the Earth.": "我爱地球。",
    "This elephant has big ears.": "这头大象有大耳朵。",
    "We see a new forest path.": "我们看见一条新的林间小路。",
}

NOISE = re.compile(
    r"www\.readinga-z\.com|LEVELED BOOK|Written by [A-Za-z ]+|"
    r"Level [A-Z]|Games4esl\.com|•|\b\d+\b", re.I)


def clean_sentences(text):
    t = NOISE.sub(" ", text)
    t = re.sub(r"\s+", " ", t)
    out = []
    for s in re.findall(r"[A-Z][A-Za-z ,'\-]+[.!?]", t):
        s = " ".join(s.split())
        if 8 <= len(s) <= 90 and s not in out:
            out.append(s)
    return out


def render_pages(doc, slug, skip=2, limit=8):
    paths = []
    for i in range(skip, min(len(doc), skip + limit)):
        p = os.path.join(IMG, "%s_p%02d.png" % (slug, i + 1))
        doc[i].get_pixmap(matrix=fitz.Matrix(1.35, 1.35)).save(p)
        paths.append((i + 1, "assets/img/" + os.path.basename(p)))
    return paths


cards, sources = [], []


def add(cid, theme, typ, en, **kw):
    c = {"id": cid, "theme": theme, "type": typ, "en": en}
    c.update(kw)
    cards.append(c)


def pptx_text(path):
    from pptx import Presentation
    prs = Presentation(path)
    return [sh.text for sl in prs.slides for sh in sl.shapes if sh.has_text_frame and sh.text.strip()]


# ---- 1. Letter Ii words (PPTX) ----
for f in glob.glob(os.path.join(SRC, "*Letter Ii*.pptx")):
    txt = pptx_text(f)
    words = ["igloo", "iguana", "insect", "ice cream", "ink", "island"]
    sources.append({"file": os.path.basename(f), "kind": "pptx", "theme": "letter-i"})
    for w in words:
        hint = ""
        for i, t in enumerate(txt):
            if t.strip().lower() == w.lower() and i + 1 < len(txt):
                hint = txt[i + 1].strip()
                break
        add("li-" + w.replace(" ", "-"), "letter-i", "word", w,
            zh=ZH.get(w, ""), hint=hint,
            source=os.path.basename(f))

# ---- 2. Rooms in the House (PPTX) ----
for f in glob.glob(os.path.join(SRC, "*ROOMS IN THE HOUSE*.pptx")):
    txt = pptx_text(f)
    sources.append({"file": os.path.basename(f), "kind": "pptx", "theme": "rooms"})
    for w in ["bedroom"]:
        add("room-" + w, "rooms", "word", w, zh=ZH.get(w, ""),
            hint="Where is Grandma? Grandma is in the bedroom.",
            source=os.path.basename(f))
    for s in ["Which room is this?", "This is the bedroom.", "Where Are You?", "I'm in the bedroom."]:
        add("room-s-" + re.sub(r"\W+", "-", s.lower()).strip("-"), "rooms", "sentence", s,
            zh="", source=os.path.basename(f))

# ---- 3. Family members flashcards (PDF) ----
for f in glob.glob(os.path.join(SRC, "*Family-Members*.pdf")):
    doc = fitz.open(f)
    raw = " ".join(p.get_text() for p in doc)
    words = [w for w in ["mom", "dad", "sister", "brother", "grandma", "grandpa", "aunt", "uncle"]
             if re.search(r"\b" + w + r"\b", raw, re.I)]
    sources.append({"file": os.path.basename(f), "kind": "pdf", "theme": "family"})
    pages = render_pages(doc, "family", skip=1, limit=4)
    for w in words:
        add("fam-" + w, "family", "word", w, zh=ZH.get(w, ""),
            image=pages[0][1] if pages else "", source=os.path.basename(f))

# ---- 4. Leveled books (PDF): sentences + page images ----
BOOKS = [
    ("10.Where Is Water", "water"), ("11.-I Love the Earth", "earth"),
    ("12.-Animal Coverings", "coverings"), ("13.-Animal Ears", "ears"),
    ("14.-The New Forest Path", "forest"),
]
for prefix, theme in BOOKS:
    matches = glob.glob(os.path.join(SRC, prefix + "*.pdf"))
    if not matches:
        continue
    f = matches[0]
    doc = fitz.open(f)
    sources.append({"file": os.path.basename(f), "kind": "pdf", "theme": theme})
    pages = render_pages(doc, theme, skip=2, limit=8)
    seen = set()
    for pno, img in pages:
        sents = clean_sentences(doc[pno - 1].get_text())
        if not sents:
            continue
        s = sents[0]
        if s in seen:
            continue
        seen.add(s)
        key = re.sub(r"\W+", "-", s.lower()).strip("-")[:40]
        add("bk-" + theme + "-" + key, theme, "sentence", s,
            zh=ZH_SENT.get(s, ""), image=img,
            hint=sents[1] if len(sents) > 1 else "",
            source=os.path.basename(f))

# ---- 5. Videos as listening / reward media ----
videos = []
for i, f in enumerate(sorted(glob.glob(os.path.join(SRC, "*.mp4")))):
    name = "v%02d.mp4" % (i + 1)
    dst = os.path.join(VID, name)
    if not os.path.exists(dst) or os.path.getsize(dst) != os.path.getsize(f):
        shutil.copy2(f, dst)
    videos.append({"name": name, "path": "assets/video/" + name,
                   "source": os.path.basename(f)})
    sources.append({"file": os.path.basename(f), "kind": "mp4", "theme": "listening"})

THEMES = [
    {"id": "letter-i", "name": "字母 Ii", "color": "blue"},
    {"id": "family", "name": "家人", "color": "pink"},
    {"id": "rooms", "name": "房间", "color": "amber"},
    {"id": "water", "name": "水在哪里", "color": "teal"},
    {"id": "earth", "name": "我爱地球", "color": "green"},
    {"id": "coverings", "name": "动物外衣", "color": "purple"},
    {"id": "ears", "name": "动物耳朵", "color": "coral"},
    {"id": "forest", "name": "森林小路", "color": "green"},
]

lib = {
    "version": 1,
    "generatedAt": datetime.now().isoformat(timespec="seconds"),
    "themes": THEMES,
    "cards": cards,
    "videos": videos,
    "sources": sources,
}
out = os.path.join(ASSETS, "library.json")
with open(out, "w", encoding="utf8") as fp:
    json.dump(lib, fp, ensure_ascii=False, indent=1)
with open(os.path.join(ASSETS, "library.js"), "w", encoding="utf8") as fp:
    fp.write("window.LIBRARY = " + json.dumps(lib, ensure_ascii=False) + ";\n")

print("cards:", len(cards), "sentences:", sum(1 for c in cards if c["type"] == "sentence"),
      "words:", sum(1 for c in cards if c["type"] == "word"))
print("images:", len(glob.glob(os.path.join(IMG, "*.png"))), "videos:", len(videos))
print("sources:", len(sources))
print("wrote:", out)
