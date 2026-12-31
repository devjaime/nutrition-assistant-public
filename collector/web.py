"""Polite downloads: one request at a time per site, with a pause, and never working around a block."""
import gzip, json, re, time, urllib.request, urllib.error

AGENT = "nutrition-assistant-pilot/0.1"
PAUSE = 1.0  # Santa Isabel asks for Crawl-delay: 1; Jumbo gets the same
_last = {}


class Blocked(Exception):
    """The site refused the request. It is neither retried nor evaded."""


def fetch(url, body=None, attempts=3):
    """Retries only passing server failures (5xx, network cuts)."""
    for n in range(attempts):
        try:
            return _fetch(url, body)
        except (urllib.error.URLError, TimeoutError) as e:
            if n == attempts - 1 or (isinstance(e, urllib.error.HTTPError) and e.code < 500):
                raise
            time.sleep(5 * (n + 1))


def _fetch(url, body):
    host = url.split("/")[2]
    wait = _last.get(host, 0) + PAUSE - time.monotonic()
    if wait > 0:
        time.sleep(wait)
    data = json.dumps(body).encode() if body is not None else None
    headers = {"User-Agent": AGENT, "Accept-Encoding": "gzip"}
    if data:
        headers["Content-Type"] = "application/json"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data, headers), timeout=40) as r:
            raw = r.read()
            if r.headers.get("Content-Encoding") == "gzip":
                raw = gzip.decompress(raw)
            return raw.decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        if e.code in (401, 403, 429):
            raise Blocked(f"{e.code} {url}") from e
        raise
    finally:
        _last[host] = time.monotonic()


_PUSH = re.compile(r'self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)')


def page_data(html):
    """Text with the data the page embeds in its HTML."""
    return "".join(json.loads('"' + m + '"') for m in _PUSH.findall(html))


def objects(text, start):
    """Decodes every JSON object that begins with the text `start`."""
    dec, i = json.JSONDecoder(), 0
    while (i := text.find(start, i)) >= 0:
        try:
            obj, end = dec.raw_decode(text, i)
            yield obj
            i = end
        except json.JSONDecodeError:
            i += len(start)


def json_ld(html):
    for m in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S):
        try:
            d = json.loads(m)
        except json.JSONDecodeError:
            continue
        yield from d if isinstance(d, list) else [d]


def resolve(text, ref):
    """Follows a reference inside the page, such as "$159:props:products:0:categoryNames"."""
    if not (isinstance(ref, str) and re.match(r"^\$L?[0-9a-f]+(:|$)", ref)):
        return ref
    row, *path = ref[1:].lstrip("L").split(":")
    m = re.search(rf'(?<![0-9a-fL$:"]){row}:(?=[\[{{"])', text)
    if not m:
        return None
    try:
        v = json.JSONDecoder().raw_decode(text, m.end())[0]
        for step in path:
            v = resolve(text, v)
            if isinstance(v, list) and v[:1] == ["$"]:  # element: ["$", type, key, props]
                v = v[3] if step == "props" else v[{"type": 1, "key": 2}[step]]
            else:
                v = v[int(step)] if isinstance(v, list) else v[step]
        return resolve(text, v)
    except (KeyError, IndexError, ValueError, TypeError):
        return None
