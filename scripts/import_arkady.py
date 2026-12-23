"""Install beautifulsoup4. Pipe stdout to psql -v ON_ERROR_STOP=1 over SSH."""
import base64
import hashlib
import json
import re
import sys
import zipfile
from bs4 import BeautifulSoup

CHANNEL = "ЖЖ | Записки Предпринимателя"
posts = {}
with zipfile.ZipFile(sys.argv[1]) as archive:
    for name in archive.namelist():
        if not re.search(r"(^|/)messages\d*\.html$", name):
            continue
        page = BeautifulSoup(archive.read(name).decode(), "html.parser")
        if page.select_one(".page_header").get_text(strip=True) != CHANNEL:
            raise ValueError("Unexpected channel")
        for entry in page.select(".message.default"):
            sender = entry.select_one(".from_name")
            if entry.select_one(".forwarded") or (sender and sender.get_text(strip=True) != CHANNEL):
                continue
            node = entry.select_one(":scope > .body > .text")
            if not node:
                continue
            for br in node.select("br"):
                br.replace_with("\n")
            text = node.get_text().strip()
            if not text or re.fullmatch(r"https?://\S+", text):
                continue
            first, _, rest = text.partition("\n")
            title, topic = (first.strip(), rest.strip()) if rest.strip() and len(first) <= 180 else ("", text)
            digest = hashlib.sha256(" ".join(text.casefold().split()).encode()).hexdigest()
            posts[digest] = dict(mid=int(entry["id"][7:]), title=title, topic=topic, digest=digest)
if not posts:
    raise ValueError("No matching posts")
print(len(posts), "unique posts", file=sys.stderr)
payload = base64.b64encode(json.dumps(list(posts.values()), ensure_ascii=False).encode()).decode()
print(f"""INSERT INTO "StyleArchive" (author,"messageId",title,topic,digest)
SELECT 'ARKADY',mid,title,topic,digest FROM jsonb_to_recordset(
convert_from(decode('{payload}','base64'),'UTF8')::jsonb)
AS t(mid integer,title text,topic text,digest text)
ON CONFLICT DO NOTHING;""")
