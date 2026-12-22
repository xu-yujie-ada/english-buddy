"""英语陪练在线应用：静态站点 + 轻量共享状态服务。
仅用 Python 标准库。监听 PORT，绑定 0.0.0.0。
共享数据存于 data/state.json（单端口沙箱内的本地文件）。
"""
import os
import json
import time
import threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(ROOT, "data")
STATE_FILE = os.path.join(DATA_DIR, "state.json")
LOCK = threading.RLock()


def empty_state():
    return {
        "version": 0,
        "updatedAt": "",
        "progress": None,
        "parent": None,
        "customCards": [],
        "events": [],
    }


def read_state():
    with LOCK:
        if not os.path.exists(STATE_FILE):
            return empty_state()
        try:
            with open(STATE_FILE, "r", encoding="utf8") as f:
                return json.load(f)
        except Exception:
            return empty_state()


def write_state(st):
    with LOCK:
        os.makedirs(DATA_DIR, exist_ok=True)
        tmp = STATE_FILE + ".tmp"
        with open(tmp, "w", encoding="utf8") as f:
            json.dump(st, f, ensure_ascii=False)
        os.replace(tmp, STATE_FILE)


def now():
    return time.strftime("%Y-%m-%d %H:%M:%S")


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def json_out(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except Exception:
            pass

    def do_GET(self):
        if self.path.startswith("/api/health"):
            return self.json_out({"ok": True, "version": read_state()["version"]})
        if self.path.startswith("/api/state"):
            return self.json_out(read_state())
        return super().do_GET()

    def do_POST(self):
        if not self.path.startswith("/api/state"):
            return self.json_out({"error": "not found"}, 404)
        try:
            n = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(n).decode("utf8"))
        except Exception:
            return self.json_out({"error": "bad body"}, 400)
        with LOCK:
            st = read_state()
            base = body.get("baseVersion")
            if base is not None and base < st["version"]:
                return self.json_out({"conflict": True, "state": st})
            for k in ("progress", "parent", "customCards"):
                if k not in body:
                    continue
                if k == "customCards":
                    # 增量内容按 id + 英文去重：客户端状态滞后时既不覆盖、也不产生重复卡
                    cur = st.get("customCards") or []
                    by_id = {c.get("id"): c for c in cur if c.get("id")}
                    by_en = {(c.get("en") or "").strip().lower(): c for c in cur if c.get("en")}
                    for c in (body[k] or []):
                        en = (c.get("en") or "").strip().lower()
                        if en and en in by_en:
                            old = by_en[en]
                            upd = dict(old)
                            upd.update(c)
                            upd["id"] = old["id"]
                            by_id[old["id"]] = upd
                        elif c.get("id"):
                            by_id[c["id"]] = c
                            if en:
                                by_en[en] = c
                    st[k] = list(by_id.values())
                else:
                    st[k] = body[k]
            ev = body.get("event")
            if ev:
                ev = dict(ev)
                ev["at"] = now()
                st["events"] = [ev] + st.get("events", [])
                st["events"] = st["events"][:20]
            st["version"] = st.get("version", 0) + 1
            st["updatedAt"] = now()
            write_state(st)
            return self.json_out({"ok": True, "version": st["version"], "state": st})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8766"))
    if not os.path.exists(STATE_FILE):
        write_state(empty_state())
    srv = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print("english-buddy serving on", port, flush=True)
    srv.serve_forever()
